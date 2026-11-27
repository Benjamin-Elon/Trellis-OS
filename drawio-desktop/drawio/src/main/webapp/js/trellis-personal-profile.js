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
        if (result.website) { // CHANGE
            try { // NEW
                const explicit = /^https?:\/\//i.test(result.website), url = new root.URL(explicit ? result.website : 'https://' + result.website); // NEW: validation must not rewrite the saved website text.
                if (/[\s\\\u0000-\u001f\u007f]/.test(result.website) || !['https:', 'http:'].includes(url.protocol) || !url.hostname || !explicit && (url.username || url.password || !url.hostname.includes('.') || url.hostname.startsWith('.') || url.hostname.includes('..') || result.website.startsWith('//'))) throw new Error(); // NEW
            } catch (_) { throw new Error('Enter a valid website, such as example.com, or leave it blank.'); } // CHANGE
        } // NEW
        result.avatar = avatar(value.avatar, project); // NEW
        return result; // NEW
    } // NEW
    const avatarSources = new Map(); // NEW: rendering caches only public thumbnails and masks, never editing sources.
    function avatarKey(value) { const record = avatar(value, true); return record ? record.shape + '|' + record.dataUrl : ''; } // NEW
    /** One image representation is used by forms, role cards, task assignees and exports. */ // NEW
    function avatarImageSource(value) { // NEW
        const record = avatar(value, true); if (!record) return ''; const key = avatarKey(record); // NEW
        if (avatarSources.has(key)) return avatarSources.get(key); // NEW
        const clip = record.shape === 'circle' ? '<circle cx="48" cy="48" r="48"/>' : record.shape === 'hexagon' ? '<polygon points="24,0 72,0 96,48 72,96 24,96 0,48"/>' : '<rect width="96" height="96" rx="' + (record.shape === 'rounded' ? 96 * 12 / 58 : 0) + '"/>'; // NEW
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="96" height="96" viewBox="0 0 96 96"><defs><clipPath id="photo">' + clip + '</clipPath></defs><image width="96" height="96" clip-path="url(#photo)" xlink:href="' + record.dataUrl + '"/></svg>', source = 'data:image/svg+xml,' + encodeURIComponent(svg); // NEW
        if (avatarSources.size >= 32) avatarSources.delete(avatarSources.keys().next().value); avatarSources.set(key, source); return source; // NEW
    } // NEW
    /** Revisions use the identity metadata ordering; null represents an identity with no saved profile. */ // NEW
    function revision(value) { // NEW
        if (value == null) return null; // NEW
        if (!Number.isFinite(value.time) || value.time < 0 || typeof value.recordId !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(value.recordId) || Object.keys(value).some(key => !['time', 'recordId'].includes(key))) throw new Error('Invalid profile revision.'); // NEW
        return { time: value.time, recordId: value.recordId }; // NEW
    } // NEW
    function compareRevisions(a, b) { a = revision(a); b = revision(b); return a && b ? a.time - b.time || a.recordId.localeCompare(b.recordId) : a ? 1 : b ? -1 : 0; } // NEW
    const fields = Object.freeze({ role_name: 'displayName', role_about_me: 'aboutMe', role_email: 'email', role_phone: 'phone', role_website: 'website' }); // NEW
    const label = value => String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/\n/g, '<br>'); // NEW
    function plainLabel(value) { // NEW
        return String(value || '').replace(/<br\s*\/?\s*>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&(?:amp|lt|gt|quot|apos|nbsp|#39|#\d+|#x[\da-f]+);/gi, entity => { // NEW
            const named = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&nbsp;': '\u00a0', '&#39;': "'" }; if (named[entity]) return named[entity]; // NEW
            const number = entity[2].toLowerCase() === 'x' ? parseInt(entity.slice(3), 16) : parseInt(entity.slice(2), 10); return number <= 0x10ffff ? String.fromCodePoint(number) : ''; // NEW
        }).trim(); // NEW
    } // NEW
    /** Plain-text personal values have identical encoding in the renderer and native publication path. */ // NEW
    function roleSummary(name, title) { // NEW
        return '<div style="box-sizing:border-box;width:100%;height:100%;padding:6px 8px 5px 0;text-align:left;font-family:Arial,sans-serif;overflow:hidden;line-height:1.15;">' // NEW
            + '<div style="font-size:12px;font-weight:700;color:var(--trellis-surface-ink,#1F2937);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + label(name || 'Unnamed person') + '</div>' // NEW
            + '<div style="font-size:10px;color:var(--trellis-surface-muted,#4B5563);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;">' + label(title || 'Unspecified role') + '</div></div>'; // NEW
    } // NEW
    root.TrellisPersonalProfile = Object.freeze({ limits, fields, label, plainLabel, roleSummary, revision, compareRevisions, normalize, avatarKey, avatarImageSource, snapshot: value => normalize(value, true) }); // CHANGE
})(typeof window === 'undefined' ? globalThis : window); // NEW
