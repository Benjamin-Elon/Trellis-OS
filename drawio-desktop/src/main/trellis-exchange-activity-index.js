/** Main-process index of verified summaries. Paging never waits for transport or archive reads. */ // NEW
import { randomUUID } from 'node:crypto'; // NEW
import { canonical } from './trellis-share-protocol.js'; // NEW
const compare = (a, b) => Number(!!b.action) - Number(!!a.action) || b.at - a.at || a.id.localeCompare(b.id, 'en'); // NEW
const scopeKey = session => canonical([session.identityId, session.generation]); // NEW

export function createExchangeActivityIndex({ now = Date.now } = {}) { // NEW
    let scope, entries = new Map(), partial = true, signature, orderedEntries = [], ordered = [], revision; const tokens = new Map(); // NEW
    function ensure(session) { // NEW
        const key = scopeKey(session); if (scope === key) return; // NEW
        scope = key; entries.clear(); orderedEntries = []; ordered = []; partial = true; signature = undefined; tokens.clear(); // NEW
    } // NEW
    function rebuild() { // NEW
        const verified = []; let complete = !partial; // NEW
        for (const entry of orderedEntries) { // NEW
            let authorized = false, paused = false; try { authorized = entry.authorized(); paused = entry.isPaused?.() === true; } catch (_) { authorized = false; /* Permission or source state could not be verified. */ } // CHANGE
            if (!authorized || !paused && entry.expires <= now()) { complete = false; continue; } // CHANGE: intentional pauses suspend freshness checks, never access checks.
            verified.push(entry.row); // NEW
        } // NEW
        const next = canonical([complete, verified]); // NEW
        if (next !== signature) { signature = next; revision = randomUUID(); tokens.clear(); } // NEW
        ordered = verified; return { unread: verified.reduce((count, row) => count + Number(row.unread > 0), 0), complete }; // NEW
    } // NEW
    function replace(session, next, complete) { // NEW
        ensure(session); const before = signature; entries = next; orderedEntries = [...entries.values()].sort((a, b) => compare(a.row, b.row)); partial = !complete; rebuild(); return before !== signature; // NEW
    } // NEW
    function page(session, { after, limit = 30, filter = 'inbox', focus } = {}) { // NEW
        ensure(session); const summary = rebuild(); let offset = 0; // NEW
        if (after) { const cursor = tokens.get(after); if (!cursor || cursor.filter !== filter || cursor.expires <= now()) throw Object.assign(new Error('Activity changed. Refresh to see the latest agreements.'), { code: 'EXCHANGE_INVALID_CURSOR' }); offset = cursor.offset; } // NEW
        const selected = ordered.filter(row => filter === 'closed' ? row.closed && !row.unread : !row.closed || row.unread > 0); // CHANGE
        if (!after && focus) { const index = selected.findIndex(row => row.id === focus); if (index >= 0) offset = Math.floor(index / limit) * limit; } // NEW
        const rows = selected.slice(offset, offset + limit); // NEW
        let next = null; // NEW
        if (offset + rows.length < selected.length) { // NEW
            next = randomUUID(); if (tokens.size >= 128) tokens.delete(tokens.keys().next().value); // NEW
            tokens.set(next, { filter, offset: offset + rows.length, expires: now() + 300000 }); // NEW
        } // NEW
        return { ...summary, revision, rows: rows.map(({ actionVersion, messageVersion, ...row }) => structuredClone(row)), next }; // NEW
    } // NEW
    return { replace, page, snapshot(session) { ensure(session); rebuild(); return ordered; }, previous(session) { ensure(session); return entries; } }; // NEW
} // NEW

/** Reset the baseline on identity change, opt-in and application startup. */ // NEW
export function createExchangeAlertTracker({ now = Date.now } = {}) { // NEW
    let scope, seen = new Map(), started = false, baselineAt = 0; // NEW
    return { arrivals(session, enabled, rows, complete = true) { // NEW
        const key = scopeKey(session); // NEW
        if (!enabled || key !== scope) { scope = key; seen.clear(); started = false; baselineAt = 0; } // NEW
        if (!enabled) return []; // NEW
        const changed = []; // NEW
        for (const row of rows) { // NEW
            const previous = seen.get(row.id); // NEW
            const newMessage = row.unread > 0 && row.messageVersion > (previous?.messageVersion || 0); // NEW
            const newAction = row.actionVersion && row.actionVersion !== previous?.actionVersion; // NEW
            if (started && (previous || row.at > baselineAt) && (newMessage || newAction)) changed.push(row.id); // NEW
            seen.set(row.id, { messageVersion: row.messageVersion, actionVersion: row.actionVersion }); // NEW
        } // NEW
        if (!started && (complete || rows.length)) { started = true; baselineAt = now(); } // NEW
        return changed; // NEW
    } }; // NEW
} // NEW
