/** Botanical artwork is presentation data. No graph objects or provider credentials live here. */
(function (root) {
    'use strict';
    const roles = ['seedling', 'growing', 'harvest', 'thumbnail'];
    const catalog = new Set(root.TrellisCropCatalog || []);
    const normalize = name => String(name || '').trim().toLowerCase().replace(/\s+/g, '-');
    const images = new Map();
    function source(name, role, custom) {
        if (!roles.includes(role)) return '';
        if (custom && /^assets\/[a-f0-9]{16}\.webp$/.test(custom[role])) return custom[role];
        const key = normalize(name);
        return catalog.has(key) ? 'img/crops/' + key + '-' + role + '.webp' : '';
    }
    // A SQLite ID is only meaningful within this garden's pinned manifest.
    const lookups = new WeakMap();
    function lookup(store, plantId, pin = store?.current) {
        const manifest = store?.manifests?.[pin];
        if (!manifest || !plantId) return;
        let table = lookups.get(manifest);
        if (!table) {
            table = new Map();
            for (const [entity, id] of Object.entries(manifest.heads)) {
                const rev = store.revisions[id];
                if (rev?.artwork && rev.kind === 'table:Plants') table.set(String(store.bindings[entity].key.plant_id), rev.artwork);
            }
            lookups.set(manifest, table);
        }
        return table.get(String(plantId));
    }
    function forPlant(graph, plantId, cell) {
        if (!plantId) return;
        const refs = graph?.__trellisReferences;
        try {
            const garden = refs?.gardenFor(cell) || refs?.activeGarden();
            if (!garden) return;
            const store = refs.read(garden);
            return lookup(store, plantId, cell?.getAttribute?.('trellis_reference_pin') || store.current);
        } catch { return undefined; }
    }
    function stage(state) {
        switch (state?.stage) {
            case 'planned': case 'seed': return 'seedling';
            case 'established': case 'complete': case 'harvest': return 'harvest';
            case 'establishing': case 'growing':
                return (state.readinessFraction ?? state.overallPercentage / 100) < 1 / 3 ? 'seedling' : 'growing';
            default: return 'growing';
        }
    }
    // Each distinct source is decoded once. A pending or invalid image never hides a circle.
    function ready(path, refresh) {
        if (!path || !root.Image) return '';
        const url = path.startsWith('assets/') && root.TrellisContentPolicy ? root.TrellisContentPolicy.imageSource(path) : path;
        if (!url) return '';
        let item = images.get(url);
        if (!item) {
            const image = new root.Image();
            item = { image, waiters: new Set(), ok: false };
            images.set(url, item);
            image.onload = () => {
                item.ok = true;
                for (const next of item.waiters) next();
                item.waiters = null;
            };
            image.onerror = () => { item.waiters = null; root.setTimeout(() => images.delete(url), 15000); };
            image.src = url;
        }
        if (refresh) item.waiters?.add(refresh);
        return item.ok ? url : '';
    }
    function thumbnail(parent, name, custom) {
        const src = source(name, 'thumbnail', custom);
        if (!src || !parent?.ownerDocument) return;
        const img = parent.ownerDocument.createElement('img');
        img.alt = ''; img.width = img.height = 22;
        img.className = 'trellis-crop-thumbnail';
        img.style.cssText = 'vertical-align:middle;object-fit:contain;margin-right:5px;flex:none;pointer-events:none';
        img.onerror = () => img.remove();
        img.src = src;
        parent.insertBefore(img, parent.firstChild);
    }
    root.TrellisCropArt = Object.freeze({ roles, source, stage, ready, thumbnail, forPlant, lookup, defaultEnabled: true });
})(globalThis);
