/** Project images share the accepted document metadata and administrator boundary. */ // NEW
import './trellis-input-policy.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-project-images.js'; // NEW
import { inspectDiagram, activeAdmin, canonical, digest } from './trellis-share-protocol.js'; // NEW
export const images = globalThis.TrellisProjectImages; // NEW
const metadata = cell => cell.node.hasAttribute('trellis_users_diagram_id') || cell.node.hasAttribute('trellis_history_id'); // NEW
/** Read one bounded canonical record from the inspected document identity layer. */ // NEW
export function projectImages(state) { // NEW
    const cells = state.cells.filter(cell => cell.node.hasAttribute(images.ATTR)); // NEW
    if (cells.length > 1 || cells.some(cell => !metadata(cell))) throw new Error('Project images must belong to one document identity metadata record.'); // NEW
    return cells.length ? images.normalize(globalThis.TrellisContentPolicy.json(cells[0].node.getAttribute(images.ATTR))) : null; // CHANGE: reject oversized JSON before parsing originals.
} // NEW
export const imageVersion = value => digest(canonical(value || null)); // NEW
/** Public authorization records carry only immutable raster references; document crop originals stay in accepted document metadata. */ // NEW
export async function publicProjectImages(value, repository) { // NEW
    const display = images.display(value); if (!display || display.version === 2) return display; // NEW
    async function store(photo, target) { // NEW
        if (!photo) return null; const bytes = Buffer.from(photo.dataUrl.slice(photo.dataUrl.indexOf(',') + 1), 'base64'), ref = await repository.put('image', bytes); // NEW
        return { version: '2', ref, mimeType: 'image/png', shape: photo.shape, updatedAt: photo.updatedAt, width: target === 'full' ? 640 : 96, height: target === 'full' ? 360 : photo.shape === 'landscape' ? 54 : 96 }; // NEW
    } return { version: 2, full: await store(display.full, 'full'), thumbnail: await store(display.thumbnail, 'thumbnail') }; // NEW
} // NEW
/** Replace only image metadata; the caller's normal accepted save owns all other content. */ // NEW
export function withProjectImages(xml, value) { // NEW
    const state = inspectDiagram(xml), normalized = images.normalize(value), cell = state.cells.find(cell => cell.node.hasAttribute(images.ATTR)) || state.cells.find(metadata); // NEW
    if (!cell) throw new Error('Project identity metadata is missing.'); // NEW
    if (!normalized) throw new Error('A full project image is required.'); // NEW
    cell.node.setAttribute(images.ATTR, JSON.stringify(normalized)); return state.document.serialize(); // NEW
} // NEW
/** Check raw placement as well as content, including metadata deletion in ordinary saves. */ // NEW
export function validateProjectImagesChange(before, after, actor, authority = before) { // NEW
    const standalonePage = after.document.pages.length === 1 ? after.document.pages[0].container?.getAttribute('id') || '' : ''; // NEW: ordinary first-save wrapping keeps its metadata identity.
    const values = state => state.document.pages.flatMap(page => state.cells.filter(cell => cell.node.ownerDocument === page.doc && cell.node.hasAttribute(images.ATTR)).map(cell => [page.container?.getAttribute('id') || standalonePage, cell.id, cell.node.getAttribute(images.ATTR)])); // CHANGE: identical cell IDs on different pages cannot conceal a move.
    const previous = projectImages(before), next = projectImages(after); // NEW
    if (canonical(values(before)) !== canonical(values(after)) && !activeAdmin(authority, actor)) throw new Error('Only an active project administrator can change project images.'); // NEW
    if (previous?.full && !next?.full) throw new Error('Replace the full project image instead of removing it.'); // NEW
} // NEW
