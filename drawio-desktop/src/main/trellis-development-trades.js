/** Local parties and conversations. Only a confirmed transfer can call the owner inventory service. */
import { randomUUID } from 'node:crypto';
import { digest, canonical } from './trellis-share-protocol.js';
import { gardenRef, referencesFor, projectsOf, directoryProjects, requireThat } from './trellis-development-gardens.js';
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Exchange_Core.js';
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Seed_Matching_Core.js';

const X = globalThis.TrellisExchangeCore, S = globalThis.TrellisSeedsCore;
const ref = ({ cropRef, varietyRef = '' }) => ({ cropRef, varietyRef });
const terms = t => digest(canonical([t.id, t.lines, t.price || null]));
const accepted = { state: 'accepted' };
const privateId = () => 'dev-trade-' + randomUUID();
export const trades = state => Object.values(state.exchange.trades);
export const deliveries = (state, projectId) => globalThis.TrellisSeedMatchingCore.commitments(trades(state), projectId, state.identityId);
export function held(state, diagramId, item, except) {
    let count = 0;
    for (const t of trades(state)) if (['accepted', 'handing-over', 'paused'].includes(t.status)) {
        t.lines.forEach((line, i) => {
            if (line.from.diagramId === diagramId && S.key(line) === S.key(item) && !t.handovers.includes(i) &&
                !(except?.id === t.id && except.line === i)) count += line.seeds;
        });
    }
    return count;
}

export function listings(state, communityId) {
    const rows = [];
    for (const p of directoryProjects(state, communityId)) {
        let byCrop;
        if (p.workspace) {
            const availability = S.planningStatus(p.workspace.seeds, p.workspace.plans, referencesFor(state, p));
            if (!availability.protectionKnown) continue;
            byCrop = new Map(availability.availability.map(row => [S.key(row), row]));
        }
        for (const ad of p.ads) {
            const { id, type, name, terms, index } = ad;
            let seeds = ad.seeds;
            if (byCrop) {
                const balance = byCrop.get(S.key(ad));
                if (!balance) continue;
                const free = balance.available - held(state, p.diagramId, ad);
                seeds = type === 'want' ? balance.shortage : Math.min(free, 20 + (index % 5) * 15);
            }
            if (seeds <= 0) continue;
            const description = type === 'want' ? 'Looking for seed for our next planting at ' + p.name + '.' :
                ['Hand sorted after the last harvest.', 'Open-pollinated seed, stored cool and dry.', 'Extra seed from our spring order.', 'Saved from our best plants.'][index % 4];
            rows.push({ id, type, name, ...ref(ad), seeds, owner: p.grower.id, garden: gardenRef(p, index % p.gardens.length),
                sourceName: p.name, description: description + ' · ' + p.grower.name, area: p.farm.area,
                ...(type === 'offer' ? { terms, fulfillment: p.farm } : {}) });
        }
    }
    for (const ad of [...Object.values(state.exchange.offers), ...Object.values(state.exchange.wants)]) {
        if (!ad.visible || ad.communityId !== communityId) continue;
        const p = state.projects.find(row => row.diagramId === ad.garden.diagramId);
        rows.push({ ...ad, ...(p && ad.type === 'offer' ? { fulfillment: p.farm } : {}) });
    }
    return rows.map(row => ({ ...row, communityId, listingDigest: digest(JSON.stringify(row)) }));
}

function stage(state, local, other, item, direction, status, seeds, message, sold = false) {
    const me = state.identityId, peer = other.grower.id, foreign = gardenRef(other);
    const id = privateId(), outgoing = direction === 'give', handed = ['handing-over', 'completed'].includes(status);
    const at = state.created - (Object.keys(state.exchange.trades).length + 1) * 3600000;
    const line = { ...ref(item), name: item.name, seeds, from: outgoing ? local : foreign, to: outgoing ? foreign : local };
    const parties = [me, peer];
    const trade = { id, communityId: other.communityId, name: other.name, parties, partyGardens: { [me]: [local], [peer]: [foreign] },
        lines: [line], status, approvals: status === 'delivered' ? [peer] : parties, handovers: handed ? [0] : [],
        receipts: status === 'completed' ? [0] : [], unread: 1, at, pickup: other.address };
    if (sold) {
        trade.price = { amount: 7.5, currency: 'USD' };
        trade.listingQuotes = [{ name: item.name, advertisedSeeds: seeds, terms: { kind: 'sale', price: trade.price } }];
    }
    state.exchange.trades[id] = trade;
    state.exchange.threads[id] = [{ id: randomUUID(), at, actor: peer, actorName: other.grower.name, text: message }];
    state.exchange.events.push({ id: randomUUID(), recordId: id, message, at });
    return trade;
}
export function seedTrades(state) {
    state.exchange = X.empty();
    state.operations = {};
    state.effects = [];
    state.linked = [];
    for (const community of state.communities) {
        const [p, ...others] = projectsOf(state, community.id), local = gardenRef(p);
        local.name = p.name + ' / ' + local.name;
        stage(state, local, others[0], p.ads[4], 'give', 'delivered', 15, 'Would you be happy to bring these to the Saturday market?');
        stage(state, local, others[1], p.ads[5], 'give', 'accepted', 20, 'See you by the greenhouse at ten.');
        stage(state, local, others[2], p.ads[0], 'receive', 'handing-over', 20, 'I left the envelope with the garden steward.');
        stage(state, local, others[3], p.ads[6], 'give', 'completed', 25, 'Thank you, the packet arrived this morning.', true);
        stage(state, local, others[4], p.ads[1], 'receive', 'cancelled', 10, 'Sorry, my last packet was already spoken for.');
        const swap = stage(state, local, others[5], p.ads[2], 'receive', 'handing-over', 10, 'I can collect your half of the swap next week.');
        swap.lines.push({ ...ref(p.ads[7]), name: p.ads[7].name, seeds: 10, from: local, to: gardenRef(others[5]) });
    }
}

// Read accepted references once per existing project. Never infer compatibility from a crop's display name.
export async function linkInventory(state, inventory, check) {
    const directory = await inventory.list();
    check();
    let changed = false;
    for (const garden of directory.gardens.filter(g => g.canTrade)) {
        if (state.linked.some(row => row.garden.diagramId === garden.diagramId)) continue;
        let current;
        try { current = await inventory.read({ garden }); }
        catch { check(); continue; } // Unavailable gardens can be linked on the next login.
        check();
        if (!current.canEdit || !current.canTrade || !current.protectionKnown) continue;
        const stores = [current.workspaceReferences || current.references].flat().filter(Boolean).map(r =>
            r.version === 2 ? globalThis.TrellisReferenceCore.resolveReference(r) : r);
        const named = row => {
            const def = id => stores.map(r => r.revisions?.[r.manifests?.[r.current]?.heads[id]]?.data).find(Boolean);
            return { ...ref(row), name: [def(row.cropRef)?.plant_name || def(row.cropRef)?.name, def(row.varietyRef)?.variety_name].filter(Boolean).join(' · ') || 'Garden seed' };
        };
        const crop = current.availability.find(row => row.shortage) || current.availability[0] ||
            stores.flatMap(r => Object.keys(r.manifests[r.current].heads).filter(key => r.bindings[key]?.table === 'Plants').map(cropRef => ({ cropRef })))[0];
        if (!crop) continue;
        const [community] = state.communities, [, supplier, buyer, requester] = projectsOf(state, community.id);
        const local = { diagramId: garden.diagramId, pageId: garden.pageId || '', gardenId: garden.gardenId, name: garden.name };
        const item = named(crop);
        stage(state, local, supplier, item, 'receive', 'handing-over', 20, 'Your packet is ready at the seed library.');
        const spare = current.availability.find(row => row.available > 0);
        if (spare) {
            stage(state, local, buyer, named(spare), 'give', 'accepted', Math.min(15, spare.available), 'I will collect these at the next swap.');
            if (spare.available > 15) stage(state, local, requester, named(spare), 'give', 'delivered', Math.min(10, spare.available - 15), 'Can you spare a few for my next sowing?');
        }
        const compatible = [crop, ...current.availability.filter(r => r !== crop && r.shortage)].slice(0, 8);
        for (const row of compatible) {
            const id = 'dev-offer-' + randomUUID();
            state.exchange.offers[id] = { ...named(row), id, type: 'offer', visible: true, owner: supplier.grower.id,
                communityId: community.id, garden: gardenRef(supplier), sourceName: supplier.name, seeds: 50, area: supplier.farm.area,
                description: 'Community seed library · ' + supplier.name, terms: { kind: 'sale', price: { amount: 0 } } };
        }
        // Offer packets against this account's own portable references, even when its varieties differ.
        const P = globalThis.TrellisProcurementCore;
        const catalogue = P.catalogue({ id: 'dev-supply-' + randomUUID(), communityId: community.id, section: 'seeds',
            name: supplier.name + ' · Seed library', supplier: supplier.name, owner: supplier.grower.id, projectId: supplier.diagramId,
            scope: 'community', currency: 'USD', revision: 1, items: compatible.map((row, i) => ({
                id: 'packet-' + i, name: named(row).name, ref: row.cropRef, varietyRef: row.varietyRef || '', sku: 'P-' + (101 + i),
                unit: 'seed', packQuantity: 25, price: 3.5
            })) });
        state.catalogues.push(catalogue);
        const data = P.empty();
        data.adopted.push(catalogue);
        data.orders.push({ id: 'dev-order-' + randomUUID(), supplier: supplier.name, currency: 'USD', status: 'ordered',
            reference: 'Seed library collection', lines: [{ id: 'packet', product: catalogue.items[0], quantity: 2, allocations: [],
                catalogueId: catalogue.id, section: 'seeds', received: 0 }] });
        state.linked.push({ garden: local, data: P.normalize(data), revision: randomUUID() });
        changed = true;
    }
    return changed;
}

export function activity(state, t) {
    const me = state.identityId, mine = garden => t.partyGardens[me].some(g => X.sameGarden(g, garden));
    const closed = ['completed', 'cancelled', 'closed-partial'].includes(t.status);
    const account = t.partyGardens[me][0], project = state.projects.find(p => p.diagramId === account.diagramId);
    const name = project ? project.name : account.name;
    const row = { type: 'trade', id: t.id, garden: [t.name, name].filter(Boolean).join(' · '), at: t.at, unread: t.unread, through: state.exchange.threads[t.id].length,
        update: t.lines.map(line => line.name).join(' · '), closed, status: closed ? t.status : 'Waiting for the other grower.' };
    if (t.status === 'delivered' && !t.approvals.includes(me)) return { ...row, action: 'trade.accept', status: 'Review the seed request.' };
    const incoming = t.lines.findIndex((l, i) => mine(l.to) && t.handovers.includes(i) && !t.receipts.includes(i));
    if (incoming >= 0) return { ...row, line: incoming, action: 'trade.receive', status: 'Confirm receipt of seeds.' };
    const outgoing = t.lines.findIndex((l, i) => mine(l.from) && !t.handovers.includes(i));
    if (outgoing >= 0 && ['accepted', 'handing-over'].includes(t.status) && !t.closure) return { ...row, line: outgoing, action: 'trade.handover', status: 'Record handover to the grower.' };
    return row;
}

export function readAgreement(state, method, input) {
    const t = state.exchange.trades[input.agreementId];
    requireThat(t, 'Reopen this seed agreement.');
    const row = activity(state, t);
    if (method === 'list') return { trades: [{ ...t, termsDigest: terms(t) }], activity: row };
    if (method === 'thread') return { entries: state.exchange.threads[t.id].map((entry, i) => ({ ...entry, sequence: i + 1 })), through: row.through, next: null };
    if (method === 'activityHistory') return { entries: state.exchange.events.filter(e => e.recordId === t.id).reverse(), next: null };
    requireThat(['ackActivity', 'markRead'].includes(method), 'Unknown agreement action.');
    t.unread = method === 'ackActivity' && !input.through ? 1 : Math.max(0, row.through - input.through);
    return { ...accepted, unread: t.unread };
}

function prepareRequest(state, input, rows) {
    const { garden, offers, barter = [], fulfillment, wantId } = input.data;
    requireThat(offers?.length && new Set(offers.map(r => r.id)).size === offers.length, 'Choose distinct seed offers.');
    const picks = offers.map(o => {
        const row = rows.find(r => r.id === o.id && r.type === 'offer');
        requireThat(row && row.listingDigest === o.listingDigest && row.seeds >= o.seeds && row.owner !== state.identityId, 'The listing changed. Review the quantity and price.');
        return row;
    });
    const [first] = picks, peer = first.owner;
    requireThat(picks.every(r => r.owner === peer && r.garden.diagramId === first.garden.diagramId && r.terms.kind === first.terms.kind), 'Choose one supplier and one type of terms.');
    requireThat((first.terms.kind === 'barter') === (barter.length > 0), 'Include outgoing seeds only for swaps.');
    const lines = picks.map((r,i) => ({ ...ref(r), name: r.name, seeds: offers[i].seeds, from: r.garden, to: garden }));
    for (const item of barter) lines.push({ ...ref(item), seeds: item.seeds, from: garden, to: first.garden, name: 'Swap seeds' });
    const data = { id: privateId(), name: first.sourceName || first.name, communityId: input.communityId, at: Date.now(), unread: 0,
        parties: [state.identityId, peer], partyGardens: { [state.identityId]: [garden], [peer]: picks.map(r => r.garden) },
        lines, listingQuotes: picks.map(row => ({ ...row, advertisedSeeds: row.seeds })), fulfillment, wantId };
    if (first.terms.kind === 'sale') data.price = X.seedOrderPrice(picks.map((listing,i) => ({ listing, seeds: offers[i].seeds })));
    return data;
}

export async function transferStock(ctx, { key, tradeId, lineIndex, garden, item, delta, expectedRevision }) {
    const { state, inventory, session, check, save } = ctx;
    let effect = state.effects.find(e => e.key === key);
    if (effect?.applied) {
        requireThat(S.key(effect.item) === S.key(item), 'This receipt is already recorded against another variety.');
        return;
    }
    const p = state.projects.find(p => p.diagramId === garden.diagramId);
    requireThat(p || !garden.diagramId.startsWith('dev-plot-'), 'This garden is not joined.');
    if (!effect) {
        const current = p ? { ...S.planningStatus(p.workspace.seeds, p.workspace.plans, referencesFor(state, p)), seeds: p.workspace.seeds,
            references: referencesFor(state, p), revision: p.revision, canEdit: p.grower.id === state.identityId, canTrade: true } : await inventory.read({ garden });
        check();
        requireThat(current.canEdit && current.canTrade, 'The garden owner must confirm this transfer.');
        S.validateDefinitions([item], current.workspaceReferences || current.references);
        const row = current.availability.find(r => S.key(r) === S.key(item));
        if (expectedRevision != null) requireThat(current.revision === expectedRevision, 'The inventory changed. Review this receipt again.');
        if (delta < 0) requireThat(current.protectionKnown && row && row.available - held(state, garden.diagramId, item, { id: tradeId, line: lineIndex }) >= -delta, 'Not enough unreserved stock after protecting garden plans.');
        effect = { key, tradeId, garden, item, delta, before: row?.seeds || 0, baseRevision: current.revision, operationId: 'stock-' + randomUUID() };
        state.effects.push(effect);
        if (!p) save(); // A crash after the native write must replay exactly the reviewed command.
    }
    requireThat(effect.delta === delta && S.key(effect.item) === S.key(item), 'Retry the original receiving variety.');
    if (p) {
        p.workspace = globalThis.TrellisOwnerWorkspaceCore.edit(p.workspace, { kind: 'procurement', action: 'stock.set', data: { section: 'seeds', unit: 'seed', ref: item.cropRef, varietyRef: item.varietyRef, quantity: effect.before + effect.delta } }, referencesFor(state, p));
        p.revision = randomUUID();
    } else {
        try {
            check();
            const result = await inventory.transferSeeds(effect, session);
            requireThat(result?.state === 'accepted', 'Waiting for the stock update. Retry this transfer.');
        } catch (error) {
            if (['OWNER_WORKSPACE_CONFLICT', 'OWNER_WORKSPACE_REJECTED', 'PEER_REJECTED'].includes(error.code)) {
                state.effects = state.effects.filter(e => e.key !== key);
                save();
            }
            throw error;
        }
    }
    effect.applied = Date.now();
}

export async function tradeCommand(ctx, input) {
    const { state } = ctx, me = state.identityId, { kind, target } = input, id = input.operationId || randomUUID();
    const op = { id, kind, at: Date.now(), target, data: structuredClone(input.data || {}) };
    const t = state.exchange.trades[target];
    const pending = t && state.effects.find(e => e.tradeId === t.id && !e.applied);
    if (pending && kind !== 'message') {
        requireThat(pending.key === [state.generation, t.id, kind, op.data.line].join('/'),
            'Retry the pending stock transfer before changing this agreement.');
    }
    const controls = { identityId: me, member: true, canRepresent: (_, party) => party === me,
        can: garden => t ? t.partyGardens[me].some(g => X.sameGarden(g, garden)) : X.sameGarden(garden, input.data?.garden) };
    if (kind === 'trade.propose' || /^(offer|want)\.publish$/.test(kind)) {
        const garden = op.data.garden;
        const source = await ctx.readStock(garden);
        requireThat(source.canTrade, 'Choose a garden you can trade from.');
        if (kind === 'trade.propose') op.data = prepareRequest(state, input, ctx.directory(input.communityId));
        else {
            S.validateDefinitions([op.data], source.workspaceReferences || source.references);
            if (kind === 'offer.publish') requireThat(source.protectionKnown && source.availability.some(a => S.key(a) === S.key(op.data) && a.available >= op.data.seeds), 'Choose available seed stock.');
            if (kind === 'offer.publish' && X.seedTermsKind(op.data.terms) === 'sale') requireThat(op.data.currencyConfirmed === true, 'Confirm the advertised currency.');
            delete op.data.currencyConfirmed;
            op.data.communityId = input.communityId;
            op.data.type = kind.split('.')[0];
        }
    } else if (/^(offer|want)\.withdraw$/.test(kind)) {
        const ad = ctx.directory(input.communityId).find(r => r.id === target && r.owner === me);
        requireThat(ad, 'Choose one of your listings.');
        const p = state.projects.find(p => p.ads.some(a => a.id === target));
        if (p) { p.ads = p.ads.filter(a => a.id !== target); return accepted; }
        controls.can = garden => X.sameGarden(garden, ad.garden);
    } else {
        requireThat(t && ['message','trade.accept','trade.cancel','trade.handover','trade.receive','trade.amend','trade.amend.accept','trade.amend.decline','trade.amend.withdraw','trade.close.propose','trade.close.accept'].includes(kind), 'Reopen your agreement.');
        if (['trade.accept','trade.cancel','trade.handover','trade.receive'].includes(kind)) requireThat(op.data.termsDigest === terms(t), 'Review the current terms.');
        if (kind === 'trade.accept') {
            for (const line of t.lines.filter(l => controls.can(l.from))) {
                const stock = await ctx.readStock(line.from);
                requireThat(stock.canTrade && stock.protectionKnown && stock.availability.some(r => S.key(r) === S.key(line) && r.available >= line.seeds), 'Review your available stock before approving.');
            }
        }
    }
    // Validate a prospective transition on a copy. Publish it only after the stock write succeeds.
    const transferAction = ['trade.handover', 'trade.receive'].includes(kind);
    if (transferAction) requireThat(Number.isSafeInteger(op.data.line) && op.data.line >= 0, 'Choose a valid trade line.');
    controls.inventoryReceiptVerified = () => transferAction;
    let next = X.apply(state.exchange, op, controls);
    if (kind === 'trade.accept' && t.parties.every(p => next.trades[t.id].approvals.includes(p))) {
        next = X.apply(next, { ...op, id: randomUUID(), kind: 'trade.commit' }, { ...controls, reservationsVerified: () => true });
    }
    if (transferAction) {
        const lineIndex = op.data.line, line = t.lines[lineIndex], receiving = kind === 'trade.receive';
        await transferStock(ctx, { key: [state.generation, t.id, kind, lineIndex].join('/'), tradeId: t.id, lineIndex,
            garden: receiving ? line.to : line.from, item: ref(receiving ? op.data : line), delta: receiving ? line.seeds : -line.seeds });
    }
    state.exchange = next;
    if (t) next.trades[t.id].at = op.at;
    return kind === 'trade.propose' ? { state: 'delivered', agreementId: op.data.id } : accepted;
}
