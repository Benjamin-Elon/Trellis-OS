/** Private, signed journal acknowledgements; snapshots merge without erasing another device's reads. */ // NEW
import path from 'node:path'; // NEW
import { canonical, digest } from './trellis-share-protocol.js'; // NEW
import { listBounded, readJson, parseJson, LIMITS } from './trellis-input-policy.js'; // NEW
import { writeAtomic } from './trellis-file-persistence.js'; // NEW
import { journalScopeKey, journalError } from './trellis-journal.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-identity-protocol.js'; // NEW

/** Publication ordinals are stable across edits and withdrawal; ranges keep sequential reads compact. */ // NEW
export function journalReadRanges(ranges) { // NEW
    if (!Array.isArray(ranges) || ranges.length > 20000) throw journalError('Journal read progress exceeds its storage limit.'); // NEW
    const sorted = ranges.map(range => { // NEW
        if (!Array.isArray(range) || range.length !== 2 || !range.every(Number.isSafeInteger) || range[0] < 1 || range[1] < range[0]) throw journalError('Invalid journal read progress.'); // NEW
        return [...range]; // NEW
    }).sort((a, b) => a[0] - b[0]), result = []; // NEW
    for (const range of sorted) { const last = result.at(-1); if (last && range[0] <= last[1] + 1) last[1] = Math.max(last[1], range[1]); else result.push(range); } // NEW
    return result; // NEW
} // NEW

export function journalPostUnread(progress, ordinal) { // NEW
    return !!progress && Number.isSafeInteger(ordinal) && ordinal > progress.baseline && !progress.ranges.some(([first, last]) => ordinal >= first && ordinal <= last); // NEW
} // NEW

/** Compare compact published/read ranges without expanding long journals into individual ordinals. */ // NEW
export function journalRangesUnread(progress, published) { // NEW
    if (!progress) return false; let index = 0; // NEW
    for (const [first, last] of published) { // NEW
        let next = Math.max(first, progress.baseline + 1); // NEW
        while (next <= last && index < progress.ranges.length) { // NEW
            const read = progress.ranges[index]; if (read[1] < next) { index++; continue; } if (read[0] > next) return true; next = read[1] + 1; if (read[1] <= last) index++; // NEW
        } // NEW
        if (next <= last) return true; // NEW
    } // NEW
    return false; // NEW
} // NEW

/** Only native journal services supply scopes and ordinals; renderer input never selects storage paths. */ // NEW
export function createJournalReadStore({ identities, assertActive = () => {} }) { // NEW
    let queue = Promise.resolve(); // NEW
    const current = captured => { // NEW
        assertActive(); const session = identities.session(); // NEW
        if (session?.identityId !== captured.identityId || session.generation !== captured.generation) throw journalError('Your account changed. Reopen the journal.', 'JOURNAL_IDENTITY_CHANGED'); // NEW
    }; // NEW
    async function optional(filename, budget) { return readJson(filename, LIMITS.metadata, budget).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); } // NEW
    async function persist(filename, value, captured) { const raw = canonical(value); parseJson(raw, LIMITS.metadata); current(captured); await writeAtomic(filename, raw, { beforeCommit: () => current(captured) }); } // NEW
    function merge(left, right) { // NEW
        if (!right || !Number.isSafeInteger(right.baseline) || right.baseline < 0) throw journalError('Invalid journal history baseline.'); // NEW
        return { baseline: left ? Math.min(left.baseline, right.baseline) : right.baseline, ranges: journalReadRanges([...(left?.ranges || []), ...journalReadRanges(right.ranges)]) }; // NEW
    } // NEW
    /** Historical identity heads preserve valid acknowledgements after a device is subsequently revoked. */ // NEW
    async function verify(record, identity, scopeKey) { // NEW
        const data = record?.payload, protocol = globalThis.TrellisIdentityProtocol; // NEW
        if (data?.schema !== 1 || data.kind !== 'journal-read-state' || data.identityId !== identity.identityId || data.scopeKey !== scopeKey || !Array.isArray(data.identityHeads) || !data.identityHeads.length) throw journalError('Invalid journal read signature.'); // NEW
        const records = new Map(identity.records.map(record => [record.payload.id, record])), lineage = new Map(); // NEW
        function collect(id) { const event = records.get(id); if (!event) throw journalError('Journal read history is still synchronizing.', 'JOURNAL_PENDING'); if (lineage.has(id)) return; lineage.set(id, event); for (const parent of event.payload.parents) collect(parent); } // NEW
        data.identityHeads.forEach(collect); // NEW
        const trust = await protocol.reduceEvents([...lineage.values()], identity.identityId), device = trust.devices.find(device => device.id === data.author); // NEW
        if (!device || !await protocol.verify(record, device.publicKey)) throw journalError('Invalid journal read signature.'); // NEW
        return data.progress; // NEW
    } // NEW
    async function update(captured, scope, { baseline, ordinals = [], ranges = [] } = {}) { // NEW
        current(captured); const scopeKey = journalScopeKey(scope), identity = await identities.state(captured.identityId); current(captured); // NEW
        const directory = path.join(identities.metadataRoot(captured.identityId), 'journal-read-state', scopeKey), pendingFile = path.join(identities.identityRoot(captured.identityId), 'journal-read-pending', scopeKey + '.json'); // NEW
        const names = await listBounded(directory).catch(error => { if (error.code === 'ENOENT') return []; throw error; }), budget = { used: 0, maximum: LIMITS.replay }; // NEW
        let progress = null; // NEW
        for (const name of names.filter(name => name.endsWith('.json'))) { const record = await readJson(path.join(directory, name), LIMITS.metadata, budget); progress = merge(progress, await verify(record, identity, scopeKey)); } // NEW
        const pending = await optional(pendingFile, budget); if (pending) progress = merge(progress, pending); // NEW
        const previous = canonical(progress); // NEW
        if (!progress && baseline !== undefined) progress = merge(null, { baseline, ranges: [] }); // NEW
        if (!progress) return null; // NEW
        progress = merge(progress, { baseline: progress.baseline, ranges: journalReadRanges([...ranges, ...ordinals.map(ordinal => [ordinal, ordinal])]) }); // NEW
        if (pending || canonical(progress) !== previous) { // NEW
            await persist(pendingFile, progress, captured); // NEW: durable recovery precedes signing and metadata synchronization.
            const record = await identities.signAction('journal-read-state', { scopeKey, progress }); current(captured); // NEW
            if (record.payload.identityId !== captured.identityId) throw journalError('Your account changed.', 'JOURNAL_IDENTITY_CHANGED'); // NEW
            await persist(path.join(directory, digest(record.payload.author) + '.json'), record, captured); // NEW
            await persist(pendingFile, null, captured); // NEW: a failed cleanup safely replays this monotonic acknowledgement.
        } // NEW
        current(captured); return progress; // NEW
    } // NEW
    return { update(captured, scope, change) { const result = queue.then(() => update(captured, scope, change)); queue = result.catch(() => {}); return result; } }; // NEW
} // NEW
