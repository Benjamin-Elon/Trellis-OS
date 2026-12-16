/** Exact publication hints for accepted project records and their newly written encrypted dependencies. */ // NEW
import path from 'node:path'; // NEW
import { SYNC_PROTOCOL } from './trellis-share-protocol.js'; // NEW
const archivePath = relative => /^\.trellis\/(?:exchange-archive|journals)\/(?:heads|index|pages|keys|media)\/[a-f0-9]{64}\.json$/.test(relative); // CHANGE // NEW
const proofPath = relative => /^\.trellis\/proofs\/(?:project|community)\/[A-Za-z0-9_-]{1,160}\/(?:(?:record|history|index|manifest)\/[a-f0-9]{64}\.json|image\/[a-f0-9]{64}\.bin)$/.test(relative); // CHANGE: publish only addressed objects in owned proof storage.

export function createProjectPublication({ canvases, available, hasRemoteReplica, writeImmutable, scan, scanBatch }) { // NEW
    const pending = new Map(), drains = new Map(), restart = new Set(), maximumHints = 4096; let revision = 0; // NEW
    const active = canvas => available() && !canvas.paused && !canvas.revoked && !canvas.localRemoved && !canvas.projectRetired && !canvas.projectFenced && hasRemoteReplica(canvas); // NEW
    function relativePath(canvas, filename) { // NEW
        const relative = path.relative(canvas.folderPath, filename).replaceAll('\\', '/'); // NEW
        return !path.isAbsolute(relative) && !relative.split('/').includes('..') ? relative : ''; // NEW
    } // NEW
    function publishable(canvas, relative) { // NEW
        const community = canvas.protocolVersion === SYNC_PROTOCOL.community, version = community ? SYNC_PROTOCOL.community : SYNC_PROTOCOL.garden; // CHANGE
        if (!community && (relative === '.trellis/garden-community/evidence.json' || relative === '.trellis/garden-community/bootstrap.json')) return true;
        const prefixes = community ? ['current-v' + version + '/', '.trellis/collaboration-v' + version + '/'] : ['.trellis/collaboration-v' + version + '/']; // CHANGE
        return relative.endsWith('.json') && prefixes.some(prefix => relative.startsWith(prefix)) || !community && archivePath(relative) || proofPath(relative); // CHANGE
    } // NEW
    /** One bounded queue serves immutable dependencies and explicit head announcements. */ // NEW
    async function queuePath(canvas, relative) { // NEW
        let paths = pending.get(canvas.shareId); // NEW
        if (!paths?.has(relative) && paths?.size >= maximumHints) { // NEW
            await announce(canvas, []); paths = pending.get(canvas.shareId); // NEW: a successful drain may remove the old map entirely.
            if (paths?.size >= maximumHints) throw Object.assign(new Error('Publication is waiting for transport scan requests to resume.'), { code: 'PEER_DEPENDENCY_PENDING' }); // NEW
        } // NEW
        if (!paths) { paths = new Map(); pending.set(canvas.shareId, paths); } paths.set(relative, ++revision); // NEW
    } // NEW
    /** Keep immutable bytes/options unchanged; failed writes never become publication hints. */ // NEW
    async function write(filename, ...args) { // NEW
        const result = await writeImmutable(filename, ...args); // NEW
        if (!available()) return result; // NEW
        for (const canvas of canvases()) { // NEW
            const relative = relativePath(canvas, filename); if (!(archivePath(relative) || proofPath(relative)) || !active(canvas)) continue; // CHANGE
            await queuePath(canvas, relative); break; // CHANGE: durable bytes survive transport backpressure for an exact retry.
        } // NEW
        return result; // NEW
    } // NEW
    /** Coalesce dependencies at accepted-head publication. Watchers remain the fallback if a scan fails. */ // NEW
    async function announce(canvas, filenames, { wait = true } = {}) { // CHANGE
        if (!active(canvas)) { pending.delete(canvas.shareId); return; } // NEW
        for (const filename of filenames) { const relative = relativePath(canvas, filename); if (publishable(canvas, relative)) await queuePath(canvas, relative); } // CHANGE
        if (!drains.has(canvas.shareId)) { // NEW
            const task = drain(canvas).finally(() => { // CHANGE
                if (drains.get(canvas.shareId) !== task) return; drains.delete(canvas.shareId); // NEW
                if (restart.delete(canvas.shareId) && pending.get(canvas.shareId)?.size) void announce(canvas, [], { wait: false }).catch(() => {}); // NEW: a new head arriving during a scan gets its own delivery attempt.
            }); drains.set(canvas.shareId, task); task.catch(() => {}); // CHANGE
        } else if (filenames.length) restart.add(canvas.shareId); // CHANGE
        if (wait) { const current = drains.get(canvas.shareId); await current; const next = drains.get(canvas.shareId); if (next && next !== current) await next; } // NEW: native acceptance only enqueues durable watcher hints; tests and explicit drains may await delivery requests.
    } // CHANGE
    async function drain(canvas) { // NEW
        const paths = pending.get(canvas.shareId); if (!paths) return; // NEW
        const versions = new Map(paths), selected = [...versions.keys()], heads = selected.filter(relative => /\/heads\//.test(relative)), dependencies = selected.filter(relative => !heads.includes(relative)); // NEW
        for (const group of [dependencies, heads]) for (let offset = 0; offset < group.length && active(canvas); offset += 16) { // NEW
            const batch = group.slice(offset, offset + 16), results = scanBatch ? await scanBatch(canvas, batch).then(() => batch.map(() => ({ status: 'fulfilled' })), reason => batch.map(() => ({ status: 'rejected', reason }))) : await Promise.allSettled(batch.map(relative => scan(canvas, relative))); // CHANGE
             for (let index = 0; index < batch.length; index++) if (results[index].status === 'fulfilled' && paths.get(batch[index]) === versions.get(batch[index])) paths.delete(batch[index]); if (group === dependencies && results.some(result => result.status === 'rejected')) return; // CHANGE: retain the referring head hint until its dependency scan can be requested successfully.
        } // NEW
        if (!paths.size && pending.get(canvas.shareId) === paths) pending.delete(canvas.shareId); // NEW
    } // NEW
    return { write, announce }; // NEW
} // NEW
