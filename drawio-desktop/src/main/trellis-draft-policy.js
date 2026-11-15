/** Classify document recovery independently of sharing readiness or the active author. */ // CHANGE
import path from 'node:path'; // CHANGE
import { inspectDiagram } from './trellis-share-protocol.js'; // CHANGE

export function gardenDraftsDisabled({ filename, xml, canvases = [] }) { // CHANGE
    const key = value => typeof value === 'string' && (process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value)); // CHANGE
    if (filename && canvases.some(canvas => [canvas.path, canvas.diagramPath, ...(canvas.previousPaths || [])].some(value => value && key(value) === key(filename)))) return true; // CHANGE
    if (!xml) return false; // CHANGE
    try { // CHANGE: decode compressed pages through the existing bounded diagram reader.
        return inspectDiagram(xml).cells.some(({ node }) => node.hasAttribute('trellis_project_name') || node.hasAttribute('trellis_references_json') || node.getAttribute('garden_module') === '1'); // CHANGE
    } catch (_) { return false; } // CHANGE: an unreadable original can still have an ordinary draw.io recovery draft.
} // CHANGE
