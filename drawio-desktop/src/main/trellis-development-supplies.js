import { randomUUID } from 'node:crypto';
import { ownerScope, projectXml, referencesFor, requireThat } from './trellis-development-gardens.js';
import { held, deliveries, transferStock } from './trellis-development-trades.js';
import { purchasingFacts } from './trellis-procurement-projection.js';
import { createSupplierMatching } from './trellis-supplier-matching.js';

const S = globalThis.TrellisSeedsCore, W = globalThis.TrellisOwnerWorkspaceCore;
const P = globalThis.TrellisProcurementCore, M = globalThis.TrellisSeedMatchingCore;

export function inventoryList(state) {
    const gardens = [], inventories = [];
    for (const p of state.projects) {
        const own = p.grower.id === state.identityId;
        inventories.push({ diagramId: p.diagramId, name: p.name + ' / ' + p.grower.name, ownerIdentityId: p.grower.id, location: p.farm.center });
        for (const garden of p.gardens) gardens.push({ ...garden, diagramId: p.diagramId, name: p.name + ' / ' + garden.name,
            canTrade: own, selfCreated: own, canManageCsa: own, canPublishCsa: own });
    }
    return { gardens, inventories };
}

export function withCommitments(state, diagramId, status) {
    for (const row of status.availability) {
        const reserved = held(state, diagramId, row);
        if (!reserved) continue;
        row.reserved += reserved;
        if (status.protectionKnown) {
            row.shortage += Math.max(0, reserved - row.available);
            row.available = Math.max(0, row.available - reserved);
        }
    }
    return status;
}

export function stock(state, p, garden) {
    const w = p.workspace, refs = referencesFor(state, p);
    const index = garden.gardenId ? p.gardens.findIndex(g => g.gardenId === garden.gardenId && g.pageId === garden.pageId) : 0;
    requireThat(index >= 0, 'Choose a current garden in this project.');
    const own = p.grower.id === state.identityId;
    const status = withCommitments(state, p.diagramId, S.planningStatus(w.seeds, w.plans, refs));
    return { ...w, garden, revision: p.revision, owner: ownerScope(p), references: refs[index] || refs[0], workspaceReferences: refs, farm: p.farm,
        ...status, canEdit: true, canTrade: own, canPublishCsa: own, canManageCsa: own, equipmentGardens: p.gardens };
}

export function procurement(state, p, input, delivery = {}) {
    const { year } = input, workspace = p.workspace, data = workspace.procurement;
    const facts = purchasingFacts(projectXml(state, p), workspace, year);
    const names = Object.fromEntries(facts.materials.filter(m => m.section === 'plants').map(m => [M.key(m), m.name]));
    const seedRows = M.annual({ workspace, year, references: referencesFor(state, p), names, requirements: facts.requirements,
        earlier: facts.earlierSeeds, future: facts.futureSeeds, deliveries: deliveries(state, p.diagramId) });
    M.purchasing(seedRows, facts.requirements);
    for (const row of seedRows) if (row.entered) facts.stock[JSON.stringify(['seeds', row.cropRef, row.varietyRef])] = row.free;
    const catalogues = state.catalogues.filter(c => data.adopted.some(a => a.id === c.id));
    const shared = { catalogues, defaults: data.defaults }, farms = new Map();
    for (const cat of [...catalogues, ...data.catalogues]) farms.set(cat.id, state.projects.find(other => other.diagramId === cat.projectId)?.farm);
    Object.assign(delivery, { farms, preferences: state.preferences, unverified: new Set() });
    const bom = P.bom(data, facts.requirements, catalogues, facts.stock, shared.defaults, delivery);
    M.applyOrders(seedRows, bom);
    return { owner: ownerScope(p), revision: p.revision, state: data, ...facts, shared, farm: p.farm, bom, seedRows, needs: [] };
}

export function cataloguePage(state, input) {
    const rows = state.catalogues.filter(c => c.communityId === input.communityId && (!input.id || c.id === input.id));
    const start = Number(input.cursor || 0), catalogues = rows.slice(start, start + 5);
    return { catalogues, next: start + 5 < rows.length ? String(start + 5) : null,
        farms: Object.fromEntries(catalogues.map(c => [c.id, state.projects.find(p => p.diagramId === c.projectId)?.farm])) };
}

function write(p, state, input, command) {
    requireThat(input.baseRevision === p.revision, 'Stock or plans changed. Reopen the inventory to review the latest values.');
    if (command.kind === 'procurement' && !['order.receive', 'order.correctReceipt', 'stock.set'].includes(command.action)) p.workspace.procurement = P.edit(p.workspace.procurement, command, ownerScope(p));
    else p.workspace = W.edit(p.workspace, command, referencesFor(state, p));
    p.revision = randomUUID();
    return { state: 'accepted', revision: p.revision };
}


// Generated supplier records stay local. Project facts and permissions are read afresh from the real garden.
export async function linkedProcurement(ctx, link, input, activity) {
    const { inventory, exchange, session, state } = ctx;
    if (!link) return inventory.procurementRead(input, activity);
    if (!activity) {
        const existing = await exchange.seedTrades(session, link.garden.diagramId);
        activity = { ...existing, deliveries: [...existing.deliveries, ...deliveries(state, link.garden.diagramId)] };
    }
    return inventory.procurementRead(input, activity, undefined, (data, shared, farms) => {
        data.adopted.push(...link.data.adopted);
        data.orders.push(...link.data.orders);
        Object.assign(data.mappings, link.data.mappings);
        Object.assign(data.overrides, link.data.overrides);
        if (link.selected) shared.defaults = link.data.defaults;
        for (const cat of state.catalogues) if (link.data.adopted.some(c => c.id === cat.id)) {
            shared.catalogues.push(cat);
            farms.set(cat.id, ctx.project(cat.projectId)?.farm);
        }
    });
}

export async function linkedSupplyAction(ctx, link, input, live) {
    const { action, data, baseRevision } = input, { state } = ctx;
    const order = link.data.orders.find(r => r.id === data.id);
    const localId = id => state.catalogues.some(c => c.id === id);
    const pending = state.effects.find(e => !e.applied && e.garden.diagramId === link.garden.diagramId && !e.tradeId);
    const key = JSON.stringify([link.revision, action, data.id, data.lineId, data.received]);
    requireThat(!pending || pending.key === key, 'Retry the pending seed delivery before changing another order.');
    let change;
    if (action === 'catalogue.adopt' && localId(data.id)) {
        change = { catalogue: reviewedCatalogue(state, input) };
    } else if (action === 'catalogue.select' && (link.selected || link.data.overrides[data.gardenKey] || Object.values(data.selections).flat().some(localId))) {
        change = { selections: data.selections, gardenKey: data.gardenKey };
    } else if (action === 'mapping.set' && (link.data.mappings[data.key] || localId(data.mapping?.catalogueId))) {
        change = data;
    } else if (action === 'order.create' || order) {
        if (action === 'order.receive' || action === 'order.correctReceipt') {
            const line = order.lines.find(l => l.id === data.lineId);
            requireThat(line?.section === 'seeds', 'Choose a seed order for this garden.');
            const { delta } = P.receiptChange(order, line, data.received, action === 'order.correctReceipt');
            if (delta) {
                await transferStock(ctx, { key, garden: link.garden, expectedRevision: baseRevision, delta,
                    item: { cropRef: line.product.ref, varietyRef: line.product.varietyRef || '' } });
                line.received = data.received;
                order.status = 'ordered';
                link.revision = randomUUID();
            }
            return { state: 'accepted' };
        }
        if (action === 'order.update') change = data;
    } else {
        // A selected supplier filter is irrelevant to native inventory edits.
        return live();
    }
    const current = await linkedProcurement(ctx, link, input);
    requireThat(current.revision === baseRevision, 'Stock or plans changed. Refresh the order.');
    if (action === 'order.create') {
        const rows = current.bom.purchases.filter(r => data.purchaseIds.includes(r.id));
        if (!rows.some(r => localId(r.catalogueId))) return live();
        requireThat(rows.every(r => localId(r.catalogueId) && r.section === 'seeds'), 'Choose seed packets from one supplier.');
        change = orderDraft(current, input);
    }
    requireThat(change, 'Choose a supplier or order action.');
    link.data = P.edit(link.data, { action, data: change }, current.owner);
    if (action === 'catalogue.select' && !data.gardenKey) link.selected = true;
    link.revision = randomUUID();
    return { state: 'accepted' };
}

function reviewedCatalogue(state, { data, communityId }) {
    const cat = state.catalogues.find(c => c.id === data.id && c.revision === data.revision && (!communityId || c.communityId === communityId));
    requireThat(cat && !cat.withdrawn, 'Review the current supplier catalogue.');
    return cat;
}
function orderDraft(current, { data, baseRevision }) {
    const rows = current.bom.purchases.filter(row => data.purchaseIds.includes(row.id));
    requireThat(rows.length && rows.length === data.purchaseIds.length && rows.every(r => r.project === rows[0].project && r.supplier === rows[0].supplier && r.currency === rows[0].currency), 'Review the order and its supplier.');
    const { supplier, currency, project } = rows[0];
    return { id: data.id, baseRevision, supplier, currency, project, fulfillment: data.fulfillment,
        lines: rows.map((r, i) => ({ id: 'line-' + i, catalogueId: r.catalogueId, product: r.product, section: r.section, quantity: r.packs, allocations: r.allocations })) };
}

export async function supplyAction(ctx, method, p, input) {
    const { state, library, check, session } = ctx;
    if (method === 'read') return stock(state, p, input.garden);
    if (method === 'procurementRead') return procurement(state, p, input);
    if (method === 'saveSeeds') return write(p, state, input, { kind: 'seeds.save', items: input.items });
    if (method === 'saveEquipment') return write(p, state, input, { kind: 'equipment.save', equipment: input.catalogs.equipment_inventory_json,
        taskTypes: input.catalogs.task_type_registry_json, capabilities: input.catalogs.equipment_capability_registry_json });
    if (method === 'savePlan') {
        requireThat(['plan.publish','plan.draft','plan.discard','plan.remove','seeds.allocate'].includes(input.kind), 'Choose a plan action.');
        return write(p, state, input, { kind: input.kind, year: input.year, data: input.data, plan: input.plan });
    }
    if (method === 'procurementPublish') {
        const cat = p.workspace.procurement.catalogues.find(c => c.id === input.id);
        requireThat(cat && ctx.hasCommunity(input.communityId), 'Choose a community and a saved catalogue.');
        state.catalogues = state.catalogues.filter(c => c.id !== cat.id || c.communityId !== input.communityId);
        state.catalogues.push({ ...cat, communityId: input.communityId, withdrawn: cat.withdrawn || cat.scope !== 'community' });
        return { state: 'accepted' };
    }
    if (method === 'procurementMatches' || input.action === 'orders.match') {
        const service = createSupplierMatching({ session: () => session, assertSession: check, library,
            read: (args, _, delivery) => procurement(state, p, args, delivery),
            communities: { list: () => ({ communities: state.communities }) }, page: args => cataloguePage(state, args),
            writeWorkspace: (args, cmd) => write(p, state, args, cmd) });
        return method === 'procurementMatches' ? service.procurementMatches(input) : service.createDrafts(input);
    }
    requireThat(method === 'procurementCommand', 'This garden action is unavailable.');
    let data = input.data;
    if (input.action === 'catalogue.adopt') {
        data = { catalogue: reviewedCatalogue(state, input) };
    } else if (input.action === 'order.create') {
        data = orderDraft(procurement(state, p, input), input);
    }
    return write(p, state, input, { kind: 'procurement', action: input.action, data });
}
