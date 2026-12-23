/** Reference approval is independent of general administrator/editor ranks. */ // NEW
import '../../drawio/src/main/webapp/js/trellis-reference-core.js';
import '../../drawio/src/main/webapp/js/trellis-permission-core.js'; // CHANGE
import { inspectDiagram, activeAccessTeams } from './trellis-share-protocol.js';
const C = globalThis.TrellisReferenceCore;
const attrs = cell => Object.fromEntries(Array.from(cell.node.attributes || []).map(item => [item.name, item.value])); // NEW
const geometry = cell => { const node = cell.node.getElementsByTagName('mxGeometry')[0]; return node ? ['x', 'y', 'width', 'height'].map(key => node.getAttribute(key)) : []; }; // NEW
function under(cell, garden) { const seen = new Set(); for (let current = cell; current && !seen.has(current); current = current.page.get(current.parentId)) { if (current === garden) return true; seen.add(current); } return false; } // NEW
function validateConsumers(before, after, garden, nextGarden, decisions, at) { // NEW
    const accepted = decisions.filter(item => item.status === 'accepted'); if (!accepted.length) return; // NEW
    const defaultsOnly = accepted.every(item => item.kind === 'save-defaults'); // CHANGE
    const ids = accepted.flatMap(item => item.plantingIds || []), selected = new Set(ids); if (selected.size !== ids.length) throw new Error('A planting was selected more than once.'); // NEW
    const oldStore = C.resolveReference(garden.node.getAttribute(C.ATTR)), nextStore = C.resolveReference(nextGarden.node.getAttribute(C.ATTR)); // CHANGE: signed pointers resolve through the project's verified snapshot owner.
    const nextPage = after.cells.filter(item => item.node.ownerDocument === nextGarden.node.ownerDocument); // NEW
    const children = before.cells.filter(cell => cell !== garden && under(cell, garden)); // NEW
    for (const cell of children) { // NEW
        const values = attrs(cell), pin = values[C.PIN]; if (!pin || !values.plant_id) continue; // NEW
        const matches = nextPage.filter(next => next.id === cell.id); // CHANGE
        if (defaultsOnly) { // CHANGE: a document save can also include independently authorized planting or task edits.
            if (matches.some(next => next.node.getAttribute(C.PIN) !== pin)) throw new Error('Saving defaults cannot change an existing planting pin.');
            continue;
        } // CHANGE
        if (matches.length !== 1) throw new Error('Reference acceptance cannot remove an existing planting.'); const next = matches[0]; // NEW
        if (!selected.has(cell.id)) { // NEW
            if (!C.equal(values, attrs(next)) || !C.equal(geometry(cell), geometry(next))) throw new Error('Acceptance changed an unselected planting.'); // CHANGE
            const linkedTasks = (state, source) => state.cells.filter(item => item.node.ownerDocument === source.node.ownerDocument && String(item.node.getAttribute('linkedTo') || '').split(',').map(id => id.trim()).includes(cell.id)).map(item => [item.id, attrs(item)]).sort((a, b) => a[0].localeCompare(b[0])); // NEW
            if (!C.equal(linkedTasks(before, cell), linkedTasks(after, next))) throw new Error('Acceptance changed an unselected planting task.'); // NEW
            continue; // NEW
        } // NEW
        selected.delete(cell.id); // NEW
        const tasks = before.cells.filter(item => item.node.ownerDocument === cell.node.ownerDocument && String(item.node.getAttribute('linkedTo') || '').split(',').map(id => id.trim()).includes(cell.id)).map(attrs); // NEW
        for (const store of [oldStore, nextStore]) { const manifest = store === oldStore ? pin : store.current, city = C.rowByKey(store, manifest, 'Cities', { city_id: values.city_id || garden.node.getAttribute('city_id') }), status = C.canRecalculate(values, tasks, C.localToday(city?.timezone, new Date(at))); if (!status.ok) throw new Error('A selected planting has started or cannot be safely recalculated: ' + status.reason); } // NEW
        if (next.node.getAttribute(C.PIN) !== nextStore.current || !C.equal(geometry(cell), geometry(next))) throw new Error('Selected reference updates must pin the reviewed manifest and preserve their occupied rectangle.'); // NEW
    } // NEW
    if (selected.size) throw new Error('A selected planting is missing its prior reference pin.'); // NEW
} // NEW
function referenceGrants(state, cell, actor) { // CHANGE
    const cells = Object.create(null); // CHANGE: share the renderer's preset and derived-grant semantics.
    for (let current = cell; current && !cells[current.id]; current = current.page.get(current.parentId)) {
        cells[current.id] = { key: current.id, parent: current.parentId || null, attributes: attrs(current) };
    }
    return globalThis.TrellisPermissionCore.directCapabilities({ cells, memberships: { [actor]: [...activeAccessTeams(state, actor)] } }, actor, cell.id); // CHANGE
} // CHANGE
export function referenceEditor(state, cell, actor) {
    const user = state.store.users?.find(user => user.id === actor && !user.disabled); if (!user) return false;
    if (user.admin || C.defaultAccess(false, referenceGrants(state, cell, actor)).create) return true; // CHANGE
    const seen = new Set(); // CHANGE
    for (let current = cell; current && !seen.has(current); current = current.page.get(current.parentId)) { // CHANGE
        if (current.node.getAttribute('trellis_owner_user_id') === actor) return true;
        seen.add(current);
    } // CHANGE
    return false;
}
function states(state, standalonePageId = '') { // CHANGE: first-save wrapping changes representation, not the garden's identity or authority.
    const result = new Map();
    for (const page of state.document.pages) for (const cell of state.cells.filter(cell => cell.node.ownerDocument === page.doc)) result.set(JSON.stringify([page.container?.getAttribute('id') || standalonePageId, cell.id]), cell); // CHANGE
    return result;
}
function data(cell) { return { references: cell?.node.getAttribute(C.ATTR) || '', proposals: cell?.node.getAttribute(C.PROPOSALS) || '', catalogs: Object.fromEntries(C.CATALOGS.map(name => [name, cell?.node.getAttribute(name) || ''])) }; }
export function validateReferenceChanges(beforeXml, afterXml, actor, at = Date.now(), authority = null) { // CHANGE
    if (![C.ATTR, C.PROPOSALS, ...C.GARDEN_DEFAULT_ATTRIBUTES, 'garden_module', 'trellis_garden_module', 'module_type', '<mxfile'].some(name => beforeXml.includes(name) || afterXml.includes(name))) return; // CHANGE: compressed pages must be decoded before checking their garden format.
    const before = inspectDiagram(beforeXml), after = inspectDiagram(afterXml); // CHANGE
    const firstPageId = before.document.pages.length === 1 && !before.document.pages[0].container && after.document.pages.length === 1 ? after.document.pages[0].container?.getAttribute('id') || '' : ''; // CHANGE: never match across an existing page or a multi-page document.
    const old = states(before, firstPageId); // CHANGE
    for (const cell of after.cells) if (cell.node.getAttribute('garden_module') === '1' || cell.node.getAttribute('trellis_garden_module') === '1' || cell.node.getAttribute('module_type') === 'garden') C.requireGarden(cell.node, true); // CHANGE: old garden formats cannot be published through collaboration or direct transactions.
    for (const [key, cell] of states(after)) {
        const previous = old.get(key), original = data(previous), next = data(cell);
        const owner = previous?.node.getAttribute('trellis_owner_user_id') || cell.node.getAttribute('trellis_owner_user_id'); // CHANGE
        const user = before.store.users?.find(user => user.id === actor && !user.disabled); // CHANGE
        const currentAccount = authority?.store.users?.find(account => account.id === actor && !account.disabled); // CHANGE
        const currentCell = authority && (authority.cells[key] || authority.cells[JSON.stringify(['', cell.id])]); // CHANGE
        const defaults = authority && previous ? C.defaultAccess(!authority.store.usersEnabled || !!currentAccount && (authority.store.projectOwnership === 1 ? currentAccount.admin : currentCell?.attributes.trellis_owner_user_id === actor),
            currentAccount && currentCell ? globalThis.TrellisPermissionCore.directCapabilities(authority, actor, currentCell.key) : []) :
            C.defaultAccess(!before.store.usersEnabled || !!user && (before.store.projectOwnership === 1 ? user.admin : owner === actor), user && previous ? referenceGrants(before, previous, actor) : []); // CHANGE: shared preflight must respect revocation in the current policy.
        for (const name of C.GARDEN_DEFAULT_ATTRIBUTES.filter(name => !next.references || !C.CATALOGS.includes(name))) { // CHANGE
            const prior = previous?.node.getAttribute(name), value = cell.node.getAttribute(name);
            if ((prior || '') !== (value || '')) {
                if (!['garden_module', 'trellis_garden_module'].some(key => cell.node.getAttribute(key) === '1') && cell.node.getAttribute('module_type') !== 'garden') throw new Error('Garden defaults must belong to a garden.');
                C.validateGardenDefaultAttributes(name, prior, value, defaults);
            }
        } // CHANGE
        if (original.references === next.references && original.proposals === next.proposals && C.CATALOGS.every(name => original.catalogs[name] === next.catalogs[name])) continue; // CHANGE: ordinary edits do not canonicalize large unchanged snapshots.
        if (!original.references && !next.references && !original.proposals && !next.proposals) continue;
        C.validateTransition(original, next, { actor, owner: !!user && (before.store.projectOwnership === 1 ? user.admin : owner === actor), editor: referenceEditor(before, previous || cell, actor), defaults, initializing: !previous || previous.node.getAttribute('trellis_reference_pending') === '1', gardenId: cell.id }); // CHANGE
        if (previous && original.references && next.references) { const a = JSON.parse(original.proposals || '{"decisions":[]}'), b = JSON.parse(next.proposals || '{"decisions":[]}'); validateConsumers(before, after, previous, cell, b.decisions.filter(item => !a.decisions.some(old => old.id === item.id)), at); } // NEW
    }
}
