/** A project-wide reference includes the page, even for a single-page diagram.
 * The tuple order and empty default page are part of persisted trade IDs.
 * Callers validate authority and required fields separately. */
import { canonical } from './trellis-share-protocol.js';

export function gardenKey(garden) {
    return canonical([garden?.diagramId, garden?.pageId || '', garden?.gardenId]);
}

export function sameGarden(left, right) {
    return left?.diagramId === right?.diagramId && (left?.pageId || '') === (right?.pageId || '') &&
        left?.gardenId === right?.gardenId;
}
