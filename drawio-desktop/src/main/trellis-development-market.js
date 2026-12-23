/** UI-facing local records only. Native replication, notifications and authority lookups keep their original services. */
import { existsSync, mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { digest, inspectDiagram } from './trellis-share-protocol.js';
import { projectPreviewModel } from './trellis-project-preview.js';
import { createGardens, addPublicGardens, metadata, projectXml, saveProject, projectsOf, directoryProjects, requireThat } from './trellis-development-gardens.js';
import { seedTrades, linkInventory, trades, activity, deliveries, listings, readAgreement, tradeCommand } from './trellis-development-trades.js';
import { inventoryList, stock, procurement, cataloguePage, supplyAction, linkedProcurement, linkedSupplyAction, withCommitments } from './trellis-development-supplies.js';
import { seedShares, shareAdapter, shareActivity, shareAction, preview } from './trellis-development-shares.js';
import { seedEvents, eventAction, conversationAction } from './trellis-development-events.js';
import { seedContributions, contributions } from './trellis-development-contributions.js';

const F = globalThis.TrellisFulfillmentCore;
const workflows = { seedDiscovery: true, seedTrading: true, seedRequests: true, privateCoordination: true, activity: true, csa: true };
const localId = id => typeof id === 'string' && /^dev-(community|plot|grower|trade|season|enquiry|ad|offer|event|supply)-/.test(id);

export function populate(identityId, now = Date.now()) {
    const state = createGardens(identityId, now);
    seedTrades(state);
    seedShares(state);
    seedEvents(state);
    seedContributions(state);
    state.revision = 1;
    return state;
}

function libraryCommunities(state, scope) {
    const gardens = scope === 'accessible' ? projectsOf : directoryProjects;
    return state.communities.map(c => {
        // The directory keeps coordinates on homeCity, separate from the community label.
        const { name, region, country } = c.homeLocation;
        const homeLocation = { kind: 'city', cityId: c.id + '-city', name, region, country };
        return { ...c, homeLocation, homeCity: { ...c.homeLocation, cityId: homeLocation.cityId },
            gardens: gardens(state, c.id).map(p => ({ ...metadata(state, p), communityName: c.name })) };
    });
}

function requestAccess(state, { communityId, diagramId, preset = 'gardener', note = '' }) {
    const garden = state.publicGardens?.find(p => p.diagramId === diagramId && p.communityId === communityId);
    requireThat(garden, 'Choose an unjoined garden in this community.');
    requireThat(['visitor', 'gardener', 'coordinator'].includes(preset) && typeof note === 'string' && note.length <= 4000,
        'Choose a role and enter a note of up to 4,000 characters.');
    let request = state.accessRequests.find(row => row.diagramId === diagramId);
    if (!request) {
        request = { id: 'dev-access-' + randomUUID(), communityId, diagramId, gardenName: garden.name,
            requesterIdentityId: state.identityId, requesterName: 'You', preset, note, status: 'pending', canDecide: false, scopes: [] };
        state.accessRequests.push(request);
    }
    return { ok: true, id: request.id, status: request.status };
}

function merge(base, extra, keys) {
    const result = { ...base };
    for (const key of keys) result[key] = [...(base[key] || []), ...extra[key]];
    return result;
}

function compatible(session, input) {
    return (!input.expectedIdentityId || input.expectedIdentityId === session.identityId) &&
        (!input.identityId || input.identityId === session.identityId) &&
        (input.expectedGeneration == null || input.expectedGeneration === session.generation) &&
        (input.generation == null || input.generation === session.generation);
}

async function exchangeRequest(ctx, method, input, live, onDirectory) {
    const { state, session, exchange, csa } = ctx, { communityId, agreementId, operation } = input;
    const me = state.identityId, local = ctx.hasCommunity(communityId);
    const trade = id => id && Object.hasOwn(state.exchange.trades, id);
    const season = id => state.seasons.some(s => s.id === id);
    const known = id => id && Object.hasOwn(state.operations, id);
    const available = { identityId: me, available: true, online: true, authenticated: true, authorized: true, implemented: true, qualified: true, supported: true, workflows };
    if (method === 'status') {
        if (communityId && !local || operation?.target && !trade(operation.target) && !season(operation.target) && !local) return live();
        const { currency } = await ctx.library.getCurrencyPreference();
        return { ...available, currency: currency || 'USD' };
    }
    if (method === 'list' && !agreementId) {
        if (!communityId) {
            const base = await live();
            const agreements = trades(state).map(t => ({ id: t.id, name: t.name, garden: t.partyGardens[me][0] }));
            return { ...merge(base, { agreements, communities: state.communities }, ['communities', 'agreements']), ...available };
        }
        if (!local) return live();
        const rows = ctx.directory(communityId), start = input.cursor?.offset || 0;
        requireThat(!input.cursor || input.cursor.revision === state.revision && input.cursor.communityId === communityId, 'Listings changed. Refresh to review the latest stock.');
        const page = rows.slice(start, start + 30), next = start + 30 < rows.length ? { communityId, revision: state.revision, offset: start + 30 } : null;
        return { ...available, preferences: state.preferences, next, discovery: { offers: page.filter(r => r.type === 'offer'), wants: page.filter(r => r.type === 'want'), programs: [] } };
    }
    if (method === 'inbox') {
        let base;
        try { base = await live(); }
        catch (error) {
            ctx.check();
            if (error.code === 'EXCHANGE_INVALID_CURSOR') throw error;
            base = { rows: [], complete: false, unread: 0 };
        }
        const rows = [...trades(state).map(t => activity(state, t)), ...shareActivity(state)].filter(r => !!r.closed === (input.filter === 'closed'));
        return { ...base, revision: [base.revision, state.revision].join('/'), unread: (base.unread || 0) + rows.reduce((n,r) => n + r.unread, 0),
            rows: input.after ? base.rows : [...rows, ...base.rows].sort((a,b) => b.at - a.at) };
    }
    if (method === 'operationStatus' && known(input.operationId)) return state.operations[input.operationId].result;
    if (agreementId && trade(agreementId) && method !== 'operationStatus') return readAgreement(state, method, input);
    if (method === 'seedMatches') return exchange.seedMatches(input, ctx);
    if (method === 'csaMatches') return exchange.csaMatches(input, onDirectory, shareAdapter(ctx, csa));
    if (method === 'csaList') return shareAdapter(ctx, csa).list(input);
    if (method === 'csaRead' && season(input.seasonId)) return shareAction(ctx, method, input);
    if (method === 'setup') {
        const base = await live();
        return { ...base, preferences: state.preferences, ...(input.receivingOnly ? {} : { projects: [...base.projects, ...inventoryList(state).inventories] }) };
    }
    if (method === 'settings') {
        if (input.preferences) {
            state.preferences = F.preferences(input.preferences);
            return { preferences: state.preferences };
        }
        const p = ctx.project(input.projectId);
        if (!p) return live();
        if (input.farm) {
            requireThat(input.farm.revision === p.farm.revision + 1, 'Farm settings changed. Review the latest version.');
            p.farm = F.policy(input.farm);
            p.address = input.address;
        }
        return { farm: p.farm, admin: true, address: p.address };
    }
    if (method === 'shippingQuote' && local) {
        if (input.send) (state.quotes ||= []).push(input);
        return input.send ? { sent: true } : { pending: true };
    }
    if (method === 'command') {
        if (input.kind.startsWith('csa.') && (local || season(input.target))) return shareAction(ctx, method, input);
        if (local || trade(input.target)) {
            try { return await tradeCommand(ctx, input); }
            catch (error) {
                // The renderer retains an uncertain submission for retry. Validation errors are definitive.
                if (/^(offer|want)\./.test(input.kind)) error.code ||= 'EXCHANGE_INVALID_LISTING';
                if (input.kind === 'trade.propose') return { state: 'rejected', reason: error.message };
                throw error;
            }
        }
    }
    if (local || trade(agreementId) || season(input.seasonId)) return { state: 'unknown' };
    // A fictional project must never be offered to the live coordinator, even after reset.
    requireThat(![communityId, agreementId, input.target, input.seasonId, input.data?.garden?.diagramId, input.garden?.diagramId].some(localId), 'Choose a community and garden available for this transaction.');
    return live();
}

async function dispatch(ctx, action, method, input, live, onDirectory) {
    const { state } = ctx;
    const p = ctx.project(input.diagramId || input.garden?.diagramId || input.projectId);
    const local = ctx.hasCommunity(input.communityId);
    if (action === 'trellisGardenCommunities' && method === 'requestAccess' && (local || localId(input.diagramId))) {
        return requestAccess(state, input);
    }
    // A directory entry is never an editor, stock, matching or publishing source.
    for (const id of [input.diagramId, input.projectId, input.garden?.diagramId, input.data?.garden?.diagramId]) {
        if (typeof id === 'string' && id.startsWith('dev-plot-')) requireThat(ctx.hasProject(id), 'This garden is not joined.');
    }
    switch (action) {
    case 'trellisGardenCommunities':
        if (method === 'browse') return ctx.communitiesService.browse(input, libraryCommunities(state));
        if (method === 'list' && !input.collection) return merge(await live(), { communities: libraryCommunities(state, input.scope) }, ['communities']);
        if (method === 'listRequests' && state.accessRequests?.length) return merge(await live(), { requests: state.accessRequests }, ['requests']);
        if (method === 'decideAccess') requireThat(!String(input.requestId).startsWith('dev-access-'), 'Only the grower can decide this request.');
        break;
    case 'trellisGardenLibrary':
        if (method === 'list') {
            const extra = state.projects.filter(p => (!input.diagramId || input.diagramId === p.diagramId) && (!input.diagramIds || input.diagramIds.includes(p.diagramId)));
            const generatedOnly = input.diagramIds?.length && input.diagramIds.every(localId);
            const base = p || generatedOnly ? {} : await live();
            return merge(base, { gardens: extra.map(p => metadata(state, p)) }, ['gardens']);
        }
        if (p && method === 'prepareOpen') {
            const localProject = { identityId: state.identityId, revision: p.revision, documentRevision: p.documentRevision, workspace: JSON.stringify(p.workspace) };
            if (!input.workspaceOnly) Object.assign(localProject, { name: p.name + '.drawio', data: projectXml(state, p) });
            return { ok: true, diagramId: p.diagramId, localProject };
        }
        if (p && method === 'saveLocalProject') return saveProject(p, input);
        if (p && method === 'preview') return { ok: true, model: projectPreviewModel(inspectDiagram(projectXml(state, p)), state.identityId) };
        break;
    case 'trellisInventories':
        if (method === 'list') return merge(await live(), inventoryList(state), ['gardens', 'inventories']);
        if (method === 'procurementCatalogues' && local) return cataloguePage(state, input);
        if (p && method === 'csaPreview') return preview(p, input);
        if (p) return supplyAction(ctx, method, p, input);
        if (input.garden && ctx.link(input.garden.diagramId)) {
            if (method === 'read') return ctx.readStock(input.garden);
            if (method === 'procurementRead') return ctx.procurement(input);
            if (method === 'procurementCommand') return linkedSupplyAction(ctx, ctx.link(input.garden.diagramId), input, live);
        }
        break;
    case 'trellisExchange':
        return exchangeRequest(ctx, method, input, live, onDirectory);
    case 'trellisEvents':
        if (method === 'status') {
            const projects = state.projects.filter(p => p.grower.id === state.identityId).map(p => ({ id: p.diagramId, name: p.name }));
            return merge(await live(), { projects, resourceProjects: projects, communities: state.communities }, ['projects', 'resourceProjects', 'communities']);
        }
        if (p || local || ctx.hasProject(input.reference?.projectId)) return eventAction(ctx, method, input);
        break;
    case 'trellisMemberHub':
        if (input.conversationId && localId(input.conversationId)) return conversationAction(ctx, method, input);
        if (method === 'inbox' && !input.after && !input.archived) {
            const base = await live();
            const rows = state.conversations.filter(c => !input.groupKey || c.groupKey === input.groupKey)
                .map(c => ({ ...c, id: c.conversationId, kind: 'conversation', latest: c.messages.at(-1)?.text || '', unread: 0 }));
            return { ...base, rows: [...rows, ...base.rows] };
        }
        break;
    case 'trellisContributions':
        return contributions(state, method, input);
    }
    requireThat(!local && !p && ![input.groupKey, input.diagramId, input.communityId, input.projectId, input.garden?.diagramId].some(localId), 'This action requires a registered project.');
    return live();
}

function mutates(action, method, input) {
    if (action === 'trellisGardenCommunities') return method === 'requestAccess';
    if (action === 'trellisMemberHub') return ['send', 'markRead', 'setMuted', 'renameConversation'].includes(method) || !!input.change;
    return ['command', 'saveLocalProject', 'saveSeeds', 'savePlan', 'saveEquipment', 'procurementCommand', 'procurementPublish',
        'ackActivity', 'markRead', 'contact', 'announce'].includes(method) || method === 'settings' && (input.preferences || input.farm) ||
        method === 'recovery' && (input.clear || input.draft) || method === 'shippingQuote' && input.send;
}

/** One serialized writer covers editor saves, local actions and the durable intent before a real stock change. */
export function createDevelopmentMarket({ Database, root, mode, identities, inventory, library, exchange, csa, communitiesService, changed = () => {} }) {
    let queue = Promise.resolve(), db, active, current, setup = ['populate', 'reset'].includes(mode) ? mode : null, cache = new Map();
    const close = () => { db?.close(); db = current = active = null; cache.clear(); };
    const save = () => {
        current.revision++;
        db.prepare('INSERT OR REPLACE INTO marketplace(id, body) VALUES (1, ?)').run(JSON.stringify(current));
        cache.clear();
    };
    async function handle(session, args, live, onDirectory) {
        const { identityId, generation } = session;
        const check = () => {
            const login = identities.session();
            requireThat(login?.identityId === identityId && login.generation === generation, 'Your identity changed. Reopen this view.');
        };
        check();
        const payload = args.payload || {};
        requireThat(compatible(session, args.action === 'trellisMemberHub' ? { ...payload, identityId: undefined } : payload), 'Reopen this view with the active identity.');
        if (active?.identityId !== identityId || active.generation !== generation) {
            close();
            const file = path.join(root, digest(identityId) + '.sqlite');
            if (!setup && !existsSync(file)) return live();
            await identities.requireReadySession();
            check();
            mkdirSync(root, { recursive: true });
            db = new Database(file);
            db.exec('CREATE TABLE IF NOT EXISTS marketplace (id INTEGER PRIMARY KEY, body TEXT NOT NULL)');
            const stored = db.prepare('SELECT body FROM marketplace WHERE id=1').get();
            if (stored) current = JSON.parse(stored.body);
            requireThat(!current || current.identityId === identityId, 'Reopen the original account.');
            if (setup === 'reset' && current?.effects.some(e => !e.applied)) {
                setup = null;
                throw Error('Resolve the pending inventory transfer before resetting Exchange.');
            }
            const fresh = !current || setup === 'reset';
            if (fresh) current = populate(identityId);
            const upgraded = !fresh && setup === 'populate' && addPublicGardens(current);
            const linked = await linkInventory(current, inventory, check);
            check();
            if (fresh || upgraded || linked) save();
            active = session;
            setup = null;
        }
        const state = current, { action, method } = args, input = payload;
        const project = id => state.projects.find(p => p.diagramId === id);
        const ctx = { state, session, inventory, library, exchange, csa, communitiesService, check, save, project,
            hasProject: id => !!project(id), hasCommunity: id => state.communities.some(c => c.id === id),
            communities: state.communities, preferences: state.preferences, deliveries: id => deliveries(state, id),
            async readStock(garden) {
                const p = project(garden.diagramId);
                requireThat(p || !localId(garden.diagramId), 'This garden is not joined.');
                return p ? stock(state, p, garden) : withCommitments(state, garden.diagramId, await inventory.read({ garden }));
            },
            link: id => state.linked.find(row => row.garden.diagramId === id),
            procurement(input, activity) {
                const p = project(input.garden.diagramId);
                requireThat(p || !localId(input.garden.diagramId), 'This garden is not joined.');
                return p ? procurement(state, p, input) : linkedProcurement(ctx, ctx.link(input.garden.diagramId), input, activity);
            },
            directory(id) { if (!cache.has(id)) cache.set(id, listings(state, id)); return cache.get(id); } };
        const changing = mutates(action, method, input), id = input.operationId || input.command?.id;
        if (changing && id && Object.hasOwn(state.operations, id)) {
            const prior = state.operations[id];
            requireThat(prior.key === digest(JSON.stringify([action, method, input])), 'The original action changed. Refresh before trying again.');
            return prior.result;
        }
        if (method === 'operationStatus' && id && Object.hasOwn(state.operations, id)) return state.operations[id].result;
        let native = false;
        const result = await dispatch(ctx, action, method, input, () => { native = true; return live(); }, onDirectory);
        check();
        if (changing && !native) {
            if (id) state.operations[id] = { key: digest(JSON.stringify([action, method, input])), result };
            save();
            if (method !== 'messageDraft') changed();
        }
        return result;
    }
    function request(args, live, onDirectory) {
        const session = identities.session();
        if (!session || !active && !setup && !existsSync(path.join(root, digest(session.identityId) + '.sqlite'))) return live();
        const task = queue.then(() => handle({ ...session }, args, live, onDirectory));
        queue = task.catch(() => { close(); });
        return task;
    }
    return { request, close };
}
