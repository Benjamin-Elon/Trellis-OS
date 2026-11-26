/** Extract bounded visual cells for a garden thumbnail, without exporting roster or workspace metadata. */ // NEW
import { XMLSerializer } from '@xmldom/xmldom'; // NEW
import { hasCanvasAccess } from './trellis-share-protocol.js'; // NEW

/** Labels remain plain text and images stay local to built-in assets or embedded bitmap data. */ // NEW
function previewStyle(style) { // NEW
    return String(style || '').split(';').filter(part => !/^(?:image|indicatorImage)=/i.test(part) || /^(?:image|indicatorImage)=(?:data:image\/(?:png|jpeg|gif|webp);base64,|(?:img|stencils)\/)/i.test(part)).join(';'); // NEW
} // NEW

/** Choose the first readable garden module; ordinary diagrams fall back to their first readable page. */ // NEW
export function projectPreviewModel(state, identityId, workerId) { // NEW
    if (state.cells.length > 10000) return null; // NEW: preview work stays bounded even for files dominated by non-garden workspaces.
    const user = (state.store.users || []).find(user => !user.disabled && user.portableIdentityId === identityId && (!workerId || user.id === workerId)); // NEW
    if ((workerId || state.store.usersEnabled) && !user) return null; // NEW
    const access = new Map(), accessAttributes = ['trellis_owner_user_id', 'trellis_access_open', 'trellis_access_user_ids_json', 'trellis_access_grants_json']; // NEW
    const readable = cell => { // CHANGE: siblings with inherited permissions reuse one access check and team projection.
        if (!state.store.usersEnabled && !workerId || user?.admin) return true; if (!user) return false; // NEW
        const seen = new Set(); let scope = cell; // NEW
        while (scope && !seen.has(scope.id) && !accessAttributes.some(name => scope.node.hasAttribute(name))) { seen.add(scope.id); scope = scope.page.get(scope.parentId); } // NEW
        if (!scope || seen.has(scope.id)) return false; // NEW
        if (!access.has(scope) && access.size < 128) access.set(scope, hasCanvasAccess(state, user.id, Date.now(), [scope])); // NEW
        return access.get(scope) === true; // NEW
    }; // NEW
    const garden = state.cells.find(cell => cell.node.getAttribute('garden_module') === '1' && readable(cell)); // NEW
    const page = garden?.node.ownerDocument || state.document.pages.find(page => state.cells.some(cell => cell.node.ownerDocument === page.doc && cell.parentId && readable(cell)))?.doc; // NEW
    if (!page) return null; // NEW
    const withinGarden = cell => { const seen = new Set(); for (let ancestor = cell; ancestor && !seen.has(ancestor.id); ancestor = ancestor.page.get(ancestor.parentId)) { if (ancestor === garden) return true; seen.add(ancestor.id); } return false; }; // NEW
    const cells = state.cells.filter(cell => cell.node.ownerDocument === page && readable(cell) && (!garden || withinGarden(cell))); // NEW
    if (!cells.length || cells.length > 2500) return null; // NEW: oversized plans fall back instead of blocking library rendering.
    const included = new Set(cells), ancestors = new Set(); // NEW
    for (const cell of cells) { const seen = new Set(); for (let parent = cell.page.get(cell.parentId); parent && !seen.has(parent.id); parent = parent.page.get(parent.parentId)) { seen.add(parent.id); if (!included.has(parent)) ancestors.add(parent); } } // NEW
    const model = page.implementation.createDocument(null, 'mxGraphModel', null), root = model.createElement('root'); model.documentElement.appendChild(root); // NEW
    const visibleIds = new Set([...cells, ...ancestors].map(cell => cell.id)); // NEW
    for (const cell of state.cells.filter(cell => cell.node.ownerDocument === page && (included.has(cell) || ancestors.has(cell)))) { // NEW
        const source = cell.node.nodeName === 'mxCell' ? cell.node : cell.node.getElementsByTagName('mxCell')[0], visual = model.createElement('mxCell'); // NEW
        for (const name of ['id', 'parent', 'vertex', 'edge', 'visible', 'collapsed', 'connectable']) if (source.hasAttribute(name)) visual.setAttribute(name, source.getAttribute(name)); // NEW
        visual.setAttribute('id', cell.id); // NEW
        if (included.has(cell)) { // NEW
            visual.setAttribute('value', String(cell.node.getAttribute('label') || source.getAttribute('value') || '').replace(/<[^>]*>/g, '').slice(0, 300)); // NEW
            visual.setAttribute('style', previewStyle(source.getAttribute('style')) + ';html=0;'); // NEW
            for (const name of ['source', 'target']) if (visibleIds.has(source.getAttribute(name))) visual.setAttribute(name, source.getAttribute(name)); // NEW
        } else visual.setAttribute('visible', '1'); // NEW: structural ancestors keep descendants renderable and carry no private labels.
        for (const child of Array.from(source.childNodes)) if (child.nodeName === 'mxGeometry') visual.appendChild(model.importNode(child, true)); // NEW
        root.appendChild(visual); // NEW
    } // NEW
    const xml = new XMLSerializer().serializeToString(model); return Buffer.byteLength(xml) <= 1000000 ? xml : null; // NEW
} // NEW
