/** Shared project name and city policy; personal suffixes never enter the document. */ // NEW
import '../../drawio/src/main/webapp/js/trellis-project-naming.js';
import '../../drawio/src/main/webapp/js/trellis-project-location.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-project-license.js'; // NEW: share declaration validation with Garden Settings.
import '../../drawio/src/main/webapp/js/trellis-reference-core.js'; // NEW // NEW
import { inspectDiagram, activeAdmin, canonical } from './trellis-share-protocol.js'; // NEW
import { validateProjectImagesChange } from './trellis-project-images.js'; // NEW
export const naming = globalThis.TrellisProjectNaming; // NEW
const metadata = cell => cell.node.hasAttribute('trellis_users_diagram_id') || cell.node.hasAttribute('trellis_history_id'); // NEW
export function projectName(state) { // NEW
    const named = state.cells.filter(cell => cell.node.hasAttribute(naming.PROJECT_NAME_ATTR)); // NEW
    if (named.some(cell => !metadata(cell))) throw new Error('Project name must belong to document identity metadata.'); // NEW
    const names = named.map(cell => naming.projectName(cell.node.getAttribute(naming.PROJECT_NAME_ATTR))); // NEW
    if (names.some(name => name !== names[0])) throw new Error('Garden project pages contain conflicting project names.'); // CHANGE: project terminology.
    return names[0] || ''; // NEW
} // NEW
export function withProjectName(xml, name) { // NEW
    const state = inspectDiagram(xml), value = naming.projectName(name); // NEW
    const cells = state.cells.filter(metadata); // NEW
    if (!cells.length) throw new Error('Project identity metadata is missing.'); // NEW
    for (const cell of cells) cell.node.setAttribute(naming.PROJECT_NAME_ATTR, value); // NEW
    return state.document.serialize(); // NEW
} // NEW
/** Check before owner/grant and invitation exceptions: only a saved active admin qualifies. */ // NEW
export function validateProjectNameChange(beforeXml, afterXml, actor, authorityXml = beforeXml) { // CHANGE
    const before = inspectDiagram(beforeXml), after = inspectDiagram(afterXml); // NEW
    validateProjectImagesChange(before, after, actor, inspectDiagram(authorityXml)); // NEW: applies to ordinary saves and remote accepted changes too.
    const standalonePage = after.document.pages.length === 1 ? after.document.pages[0].container?.getAttribute('id') || '' : ''; // NEW: ordinary first-save wrapping preserves the same metadata identity.
    const licenses = state => state.document.pages.flatMap(page => state.cells.filter(cell => cell.node.ownerDocument === page.doc && cell.node.hasAttribute(globalThis.TrellisProjectLicense.ATTR)).map(cell => [page.container?.getAttribute('id') || standalonePage, cell.id, cell.node.getAttribute(globalThis.TrellisProjectLicense.ATTR)])); // CHANGE: identical cell IDs on different pages cannot conceal a move.
    if (canonical(licenses(before)) !== canonical(licenses(after)) && !activeAdmin(inspectDiagram(authorityXml), actor)) throw new Error('Only an active project administrator can change project use.'); // NEW
    globalThis.TrellisProjectLicense.validateChange(globalThis.TrellisProjectLicense.fromCells(before.cells, cell => cell.node), globalThis.TrellisProjectLicense.fromCells(after.cells, cell => cell.node)); // CHANGE: accepted metadata edits must also preserve historical commercial modes.
    const catalogAttr = globalThis.TrellisProjectLocation.CATALOG, catalogValues = state => state.document.pages.flatMap(page => state.cells.filter(cell => cell.node.ownerDocument === page.doc && cell.node.hasAttribute(catalogAttr)).map(cell => [page.container?.getAttribute('id') || standalonePage, cell.id, cell.node.getAttribute(catalogAttr)])); // NEW
    if (canonical(catalogValues(before)) !== canonical(catalogValues(after)) && !activeAdmin(inspectDiagram(authorityXml), actor)) throw new Error('Only an active project administrator can edit project city data.'); // NEW
    const catalogs = after.cells.filter(cell => cell.node.hasAttribute(catalogAttr)); // NEW
    if (catalogs.length > 1 || catalogs.some(cell => !metadata(cell))) throw new Error('Project city data must belong to one document identity metadata record.'); // NEW
    for (const cell of catalogs) globalThis.TrellisReferenceCore.validate(JSON.parse(cell.node.getAttribute(catalogAttr))); // NEW
    const values = state => state.document.pages.map(page => state.cells.filter(cell => cell.node.ownerDocument === page.doc && cell.node.hasAttribute(naming.PROJECT_NAME_ATTR)).map(cell => [cell.id, cell.node.getAttribute(naming.PROJECT_NAME_ATTR)])); // NEW
    if (canonical(values(before)) !== canonical(values(after)) && !activeAdmin(inspectDiagram(authorityXml), actor)) throw new Error('Only an active project administrator can change the shared project name.'); // CHANGE
    const locationValues = state => state.cells.filter(cell => cell.node.hasAttribute(globalThis.TrellisProjectLocation.ATTR)).map(cell => [cell.key || cell.id, cell.node.getAttribute(globalThis.TrellisProjectLocation.ATTR)]); // NEW
    if (canonical(locationValues(before)) !== canonical(locationValues(after)) && !activeAdmin(inspectDiagram(authorityXml), actor)) throw new Error('Only an active project administrator can change the project city.'); // NEW
    const locations = after.cells.filter(cell => cell.node.hasAttribute(globalThis.TrellisProjectLocation.ATTR)); // NEW
    if (locations.length > 1 || locations.some(cell => !metadata(cell))) throw new Error('Project city must belong to one document identity metadata record.'); // NEW
    for (const cell of locations) globalThis.TrellisProjectLocation.validate(JSON.parse(cell.node.getAttribute(globalThis.TrellisProjectLocation.ATTR))); // NEW
    const previousLocation = before.cells.find(cell => cell.node.hasAttribute(globalThis.TrellisProjectLocation.ATTR)); // NEW
    if (previousLocation && locations.length) { // NEW
        const previous = JSON.parse(previousLocation.node.getAttribute(globalThis.TrellisProjectLocation.ATTR)), next = JSON.parse(locations[0].node.getAttribute(globalThis.TrellisProjectLocation.ATTR)); // NEW
        for (const [id, snapshot] of Object.entries(previous.snapshots || {})) if (!globalThis.TrellisReferenceCore.equal(snapshot, next.snapshots[id])) throw new Error('A captured project city snapshot cannot be removed or rewritten.'); // NEW
    } // NEW
    projectName(after); // NEW
} // NEW
