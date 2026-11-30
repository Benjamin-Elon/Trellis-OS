/** Exact publication hints for accepted project records and their newly written encrypted dependencies. */ // NEW
import path from 'node:path'; // NEW
const archivePath = relative => /^\.trellis\/(?:exchange-archive|journals)\/(?:heads|index|pages|keys|media)\/[a-f0-9]{64}\.json$/.test(relative); // CHANGE // NEW

export function createProjectPublication({ canvases, available, hasRemoteReplica, writeImmutable, scan }) { // NEW
    const pending = new Map(); // NEW
    const active = canvas => available() && !canvas.paused && !canvas.revoked && !canvas.localRemoved && !canvas.projectRetired && !canvas.projectFenced && hasRemoteReplica(canvas); // NEW
    function relativePath(canvas, filename) { // NEW
        const relative = path.relative(canvas.folderPath, filename).replaceAll('\\', '/'); // NEW
        return !path.isAbsolute(relative) && !relative.split('/').includes('..') ? relative : ''; // NEW
    } // NEW
    function publishable(canvas, relative) { // NEW
        const prefixes = canvas.protocolVersion === 2 ? ['current-v2/', '.trellis/collaboration-v2/'] : ['.trellis/collaboration-v5/']; // NEW
        return relative.endsWith('.json') && prefixes.some(prefix => relative.startsWith(prefix)) || canvas.protocolVersion !== 2 && archivePath(relative); // NEW
    } // NEW
    /** Keep immutable bytes/options unchanged; failed writes never become publication hints. */ // NEW
    async function write(filename, ...args) { // NEW
        const result = await writeImmutable(filename, ...args); // NEW
        if (!available()) return result; // NEW
        for (const canvas of canvases()) { // NEW
            const relative = relativePath(canvas, filename); if (!archivePath(relative) || !active(canvas)) continue; // NEW
            if (!pending.has(canvas.shareId)) pending.set(canvas.shareId, new Set()); // NEW
            pending.get(canvas.shareId).add(relative); break; // NEW
        } // NEW
        return result; // NEW
    } // NEW
    /** Coalesce dependencies at accepted-head publication. Watchers remain the fallback if a scan fails. */ // NEW
    async function announce(canvas, filenames) { // NEW
        if (!active(canvas)) { pending.delete(canvas.shareId); return; } // NEW
        const dependencies = pending.get(canvas.shareId), paths = new Set([...(dependencies || []), ...filenames.map(filename => relativePath(canvas, filename))].filter(relative => publishable(canvas, relative))); // NEW
        await Promise.allSettled([...paths].map(relative => scan(canvas, relative))); // NEW
        for (const relative of paths) dependencies?.delete(relative); // NEW
        if (dependencies && !dependencies.size && pending.get(canvas.shareId) === dependencies) pending.delete(canvas.shareId); // NEW
    } // NEW
    return { write, announce }; // NEW
} // NEW
