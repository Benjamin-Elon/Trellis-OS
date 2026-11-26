/** Shared personal-profile validation. Project snapshots omit the private photo editing source. */ // NEW
(function (root) { // NEW
    'use strict'; // NEW
    const limits = Object.freeze({ displayName: 120, aboutMe: 2000, email: 254, phone: 100, website: 2048 }); // NEW
    function text(value, key) { // NEW
        if (value == null) return ''; // NEW
        if (typeof value !== 'string' || value.length > limits[key]) throw new Error(key + ' exceeds its supported length.'); // NEW
        if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) throw new Error(key + ' contains unsupported control characters.'); // NEW: shared text must remain valid in diagram XML.
        return value.trim(); // NEW
    } // NEW
    function image(value, maximum) { // NEW
        if (typeof value !== 'string' || value.length > maximum || !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(value)) throw new Error('Choose a supported photo within the image size limit.'); // NEW
        return value; // NEW
    } // NEW
    /** Keep the existing crop representation; only the rendered thumbnail leaves the identity. */ // NEW
    function avatar(value, project) { // NEW
        if (value == null) return null; // NEW
        if (value.version != '1') throw new Error('Unsupported photo record.'); // NEW
        const result = { version: '1', dataUrl: image(value.dataUrl, 256 * 1024), mimeType: 'image/png', updatedAt: String(value.updatedAt || '').slice(0, 40) }; // NEW
        if (value.editing) { // NEW
            const e = value.editing; // NEW
            if (!['circle', 'rounded', 'square', 'hexagon'].includes(e.shape) || !['centerX', 'centerY', 'zoom'].every(key => Number.isFinite(e[key])) || e.zoom < 1 || e.zoom > 4 || e.centerX < 0 || e.centerX > 1 || e.centerY < 0 || e.centerY > 1) throw new Error('Invalid photo crop.'); // NEW
            result.shape = e.shape; // NEW
            if (!project) result.editing = { sourceDataUrl: image(e.sourceDataUrl, 6 * 1024 * 1024), shape: e.shape, centerX: e.centerX, centerY: e.centerY, zoom: e.zoom }; // NEW
        } else result.shape = ['circle', 'rounded', 'square', 'hexagon'].includes(value.shape) ? value.shape : 'rounded'; // NEW
        return result; // NEW
    } // NEW
    function normalize(value = {}, project = false) { // NEW
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid personal profile.'); // NEW
        const result = {}; // NEW
        for (const key of Object.keys(limits)) result[key] = text(value[key], key); // NEW
        if (result.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result.email)) throw new Error('Enter a valid contact email or leave it blank.'); // NEW
        if (result.website) { try { const url = new root.URL(result.website); if (!['https:', 'http:'].includes(url.protocol)) throw new Error(); } catch (_) { throw new Error('Enter a website beginning with https:// or http://.'); } } // CHANGE
        result.avatar = avatar(value.avatar, project); // NEW
        return result; // NEW
    } // NEW
    root.TrellisPersonalProfile = Object.freeze({ limits, normalize, snapshot: value => normalize(value, true) }); // NEW
})(typeof window === 'undefined' ? globalThis : window); // NEW
