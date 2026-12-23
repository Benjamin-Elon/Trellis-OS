/** Derive seed usage inside accepted collaboration saves, including field/Android imports. */ // NEW
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Seeds_Core.js'; // NEW
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Owner_Workspace_Core.js'; // CHANGE
import { inspectDiagram, canonical } from './trellis-share-protocol.js'; // NEW
const S = globalThis.TrellisSeedsCore; // NEW
const attr = (cell, name) => cell?.node.getAttribute(name) || ''; // NEW
const isGarden = cell => attr(cell, 'garden_module') === '1' || attr(cell, 'trellis_garden_module') === '1'; // NEW
function key(state, cell) { return JSON.stringify([state.document.pages.find(page => page.doc === cell.node.ownerDocument)?.container?.getAttribute('id') || '', cell.id]); } // NEW
function facts(state) { // NEW
    return Object.fromEntries(state.cells.map(cell => { const cellKey = key(state, cell), pageId = JSON.parse(cellKey)[0]; return [cellKey, { key: cellKey, id: cell.id, pageId, parent: cell.parentId ? JSON.stringify([pageId, cell.parentId]) : null, attributes: Object.fromEntries(Array.from(cell.node.attributes).map(attr => [attr.name, attr.value])) }]; })); // NEW
} // NEW
function inventoryPairs(beforeXml, afterXml) { // NEW
    if (!beforeXml.includes(S.ATTR) && !afterXml.includes(S.ATTR)) return null; // NEW
    const before = inspectDiagram(beforeXml), after = inspectDiagram(afterXml), index = new Map(before.cells.filter(isGarden).map(cell => [key(before, cell), cell])); // NEW
    const pairs = [], cells = facts(after); // NEW
    for (const cell of after.cells.filter(isGarden)) { // NEW
        const previousCell = index.get(key(after, cell)), oldRaw = attr(previousCell, S.ATTR), raw = attr(cell, S.ATTR); // NEW
        if (!oldRaw && !raw) continue; // NEW
        if (!raw) throw new Error('Seed accounting history cannot be removed from an existing garden.'); // NEW
        const previous = oldRaw ? S.normalize(oldRaw) : null, proposed = S.normalize(raw); // NEW
        const tasks = S.sowings(cells, key(after, cell)); // NEW
        const accounting = { plans: JSON.parse(attr(cell, 'plan_year_json') || '{}'), references: JSON.parse(attr(cell, 'trellis_references_json') || 'null') }; // NEW
        pairs.push({ key: key(after, cell), cell, previous, proposed, tasks, accounting }); // CHANGE
    } // NEW
    return { before, after, pairs }; // NEW
} // NEW
/** Derived garden and task changes are diffed and held as one signed transaction. */ // NEW
export function prepareSeedTransaction(beforeXml, afterXml) { // NEW
    const transaction = inventoryPairs(beforeXml, afterXml); if (!transaction) return afterXml; // NEW
    let changed = false; // NEW
    for (const { cell, previous, proposed, tasks, accounting } of transaction.pairs) { // CHANGE
        const next = S.prepare(previous, proposed, tasks, accounting); // CHANGE
        if (canonical(next) !== canonical(proposed)) { cell.node.setAttribute(S.ATTR, JSON.stringify(next)); changed = true; } // NEW
    } // NEW
    return changed ? transaction.after.document.serialize() : afterXml; // NEW
} // NEW
/** The general content permission never authorizes forged usage effects or reservations. */ // NEW
export function validateSeedTransaction(beforeXml, afterXml) { // NEW
    const transaction = inventoryPairs(beforeXml, afterXml), automatic = new Set(); // NEW
    if (!transaction) return automatic; // NEW
    for (const { key, previous, proposed, tasks, accounting } of transaction.pairs) if (S.validate(previous, proposed, tasks, accounting)) automatic.add(key); // CHANGE
    return automatic; // NEW
} // NEW

/** A copied garden baselines its already completed copied tasks before any new work can occur. */ // NEW
export function initializeCopiedSeedInventories(xml) { // NEW
    if (!xml.includes(S.ATTR) && !xml.includes('trellis_owner_workspaces_json')) return xml; // CHANGE
    const state = inspectDiagram(xml), cells = facts(state); // NEW
    for (const cell of state.cells) { // CHANGE
        const raw = attr(cell, 'trellis_owner_workspaces_json'); if (!raw) continue; // CHANGE
        const workspace = globalThis.TrellisOwnerWorkspaceCore.normalize(raw); workspace.seeds = S.reset(workspace.seeds); workspace.equipment.items = []; delete workspace.historyRoot; delete workspace.supplies; // CHANGE: copied plans retain designs, never stock, owned equipment, commitments or transfer evidence.
        const procurement = workspace.procurement, core = globalThis.TrellisProcurementCore; // NEW
        workspace.procurement = { ...procurement, catalogues: [], adopted: [...new Map(procurement.adopted.concat(procurement.catalogues).map(row => [row.id, row])).values()], history: [], orders: [], starters: core.empty().starters, irrigation: core.empty().irrigation }; // NEW: copied catalogue definitions are retained as snapshots; purchasing activity and starter balances are private operational data.
        cell.node.setAttribute('trellis_owner_workspaces_json', JSON.stringify(workspace)); // CHANGE
    } // CHANGE
    for (const cell of state.cells.filter(isGarden)) { // NEW
        const raw = attr(cell, S.ATTR); if (!raw) continue; // NEW
        const initialized = S.initialize({ ...S.normalize(raw), initialized: false }, S.sowings(cells, key(state, cell))); // NEW
        cell.node.setAttribute(S.ATTR, JSON.stringify(initialized)); // NEW
    } // NEW
    return state.document.serialize(); // NEW
} // NEW

/** Detect actual inventory changes, including derived sowing effects, without treating ordinary garden edits as stock writes. */ // CHANGE
export function inventoryChanged(beforeXml, afterXml) { // CHANGE
    if (beforeXml === afterXml || !['trellis_seeds_json', 'equipment_inventory_json'].some(name => beforeXml.includes(name) || afterXml.includes(name))) return false; // CHANGE
    const before = inspectDiagram(beforeXml), after = inspectDiagram(afterXml), previous = new Map(before.cells.map(cell => [key(before, cell), cell])); // CHANGE
    for (const cell of after.cells) { // CHANGE
        const old = previous.get(key(after, cell)); previous.delete(key(after, cell)); // CHANGE
        if (['trellis_seeds_json', 'equipment_inventory_json'].some(name => attr(old, name) !== attr(cell, name))) return true; // CHANGE
    } // CHANGE
    return [...previous.values()].some(cell => attr(cell, 'trellis_seeds_json') || attr(cell, 'equipment_inventory_json')); // CHANGE
} // CHANGE
