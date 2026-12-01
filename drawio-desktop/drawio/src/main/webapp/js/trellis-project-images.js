/** Shared project photo records; editing sources never enter display summaries. */ // NEW
(function (root) { // NEW
    'use strict'; // NEW
    const ATTR = 'trellis_project_images_json', shapes = ['circle', 'rounded', 'square', 'hexagon', 'landscape']; // CHANGE
    /** Validate actual raster headers before accepting a bounded embedded photo. */ // NEW
    function bitmap(value, maximum, dimensions) { // NEW
        if (typeof value !== 'string' || value.length > maximum || !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(value)) throw new Error('Choose a supported image within the photo size limit.'); // NEW
        const encoded = value.slice(value.indexOf(',') + 1), bytes = root.Buffer ? root.Buffer.from(encoded, 'base64') : Uint8Array.from(root.atob(encoded), char => char.charCodeAt(0)); // NEW
        const info = root.TrellisContentPolicy.rasterInfo(bytes); // NEW
        if (dimensions ? info.width !== dimensions[0] || info.height !== dimensions[1] || info.mime !== 'image/png' : Math.max(info.width, info.height) > 1024) throw new Error('The project image has unsupported dimensions.'); // NEW
        return value; // NEW
    } // NEW
    function photo(value, target, display = false) { // NEW
        if (value == null) return null; // NEW
        if (value.version !== '1') throw new Error('Unsupported project photo record.'); // NEW
        const shape = target === 'full' ? 'square' : value.editing?.shape || value.shape || 'rounded'; // NEW
        if (!shapes.includes(shape)) throw new Error('Unsupported thumbnail shape.'); // NEW
        const result = { version: '1', dataUrl: bitmap(value.dataUrl, target === 'full' ? 2 * 1024 * 1024 : 256 * 1024, target === 'full' ? [640, 360] : shape === 'landscape' ? [96, 54] : [96, 96]), mimeType: 'image/png', shape, updatedAt: String(value.updatedAt || '').slice(0, 40) }; // CHANGE: exported dimensions agree with each thumbnail format.
        if (!display) { // NEW
            const e = value.editing; // NEW
            if (!e || !['centerX', 'centerY', 'zoom'].every(key => Number.isFinite(e[key])) || e.centerX < 0 || e.centerX > 1 || e.centerY < 0 || e.centerY > 1 || e.zoom < 1 || e.zoom > 4) throw new Error('Invalid project photo crop.'); // NEW
            result.editing = { sourceDataUrl: bitmap(e.sourceDataUrl, 6 * 1024 * 1024), centerX: e.centerX, centerY: e.centerY, zoom: e.zoom, shape }; // NEW
        } // NEW
        return result; // NEW
    } // NEW
    function normalize(value, display = false) { // NEW
        if (value == null) return null; // NEW
        if (value.version !== 1 || !value.full) throw new Error('A full project image is required.'); // NEW
        const result = { version: 1, full: photo(value.full, 'full', display), thumbnail: photo(value.thumbnail, 'thumbnail', display) }; // CHANGE
        root.TrellisContentPolicy.textLimit(JSON.stringify(result), root.TrellisContentPolicy.LIMITS.metadata - 1024); // NEW: two originals must still fit the existing metadata record budget.
        return result; // NEW
    } // NEW
    /** References are display metadata; the native authorized asset reader validates actual image bytes. */ // NEW
    function referenced(value) { // NEW
        if (value?.version !== 2 || !value.full || Object.keys(value).some(key => !['version', 'full', 'thumbnail'].includes(key))) throw new Error('Unsupported public project image references.'); // NEW
        function item(photo, target) { // NEW
            if (photo === null && target === 'thumbnail') return null; const ref = photo?.ref; // NEW
            if (photo?.version !== '2' || photo.mimeType !== 'image/png' || !shapes.includes(photo.shape) || typeof photo.updatedAt !== 'string' || photo.updatedAt.length > 40 || photo.width !== (target === 'full' ? 640 : 96) || photo.height !== (target === 'full' ? 360 : photo.shape === 'landscape' ? 54 : 96) || target === 'full' && photo.shape !== 'square' || Object.keys(photo).some(key => !['version', 'ref', 'mimeType', 'shape', 'updatedAt', 'width', 'height'].includes(key))) throw new Error('Invalid public project image metadata.'); // NEW
            if (ref?.version !== 1 || ref.kind !== 'image' || ref.scope?.kind !== 'project' || typeof ref.scope.id !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(ref.scope.id) || Object.keys(ref.scope).some(key => !['kind', 'id'].includes(key)) || !/^[a-f0-9]{64}$/.test(ref.hash) || !Number.isSafeInteger(ref.bytes) || ref.bytes < 1 || ref.bytes > root.TrellisContentPolicy.LIMITS.raster || Object.keys(ref).some(key => !['version', 'scope', 'kind', 'hash', 'bytes'].includes(key))) throw new Error('Invalid public project image address.'); // NEW
            return { ...photo, ref: { ...ref, scope: { ...ref.scope } } }; // NEW
        } return { version: 2, full: item(value.full, 'full'), thumbnail: item(value.thumbnail, 'thumbnail') }; // NEW
    } // NEW
    root.TrellisProjectImages = Object.freeze({ ATTR, photo, normalize, display: value => value?.version === 2 ? referenced(value) : normalize(value, true) }); // NEW
})(typeof window === 'undefined' ? globalThis : window); // NEW
