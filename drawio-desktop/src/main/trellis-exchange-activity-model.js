import { canonical, digest, safeId, verifyRecord } from './trellis-share-protocol.js'; // NEW

const terminal = new Set(['completed', 'cancelled', 'closed-partial', 'declined', 'ended']); // NEW
const gardenKey = garden => canonical([garden.diagramId, garden.pageId || '', garden.gardenId]); // NEW
const owns = (gardens, garden) => garden && gardens.some(local => gardenKey(local) === gardenKey(garden)); // NEW
const initial = () => ({ incoming: 0, messages: 0, read: 0, reminder: 0, cleared: 0, at: 0, update: '' }); // NEW

/** Accumulate just the current recipient summary before history deltas are archived. */ // NEW
export function foldActivity(previous, state, id) { // NEW
    const next = structuredClone(previous || {}), thread = new Map((state.threads?.[id] || []).map(entry => [entry.id, entry])); // NEW
    for (const event of state.events || []) { // NEW
        if (event.recordId !== id) continue; // NEW
        const message = thread.get(event.id), actor = message?.actor || event.actor; // NEW
        for (const identity of event.recipients || []) { // NEW
            const row = next[identity] ||= initial(); // NEW
            row.at = Math.max(row.at, event.at); row.update = event.message; // NEW
            if (actor !== identity) { row.incoming++; if (message) row.messages++; } // NEW
        } // NEW
    } // NEW
    return next; // NEW
} // NEW

/** Resolve the next review or physical step from accepted terms and this member's current gardens. */ // NEW
export function tradeActivityStatus(trade, identityId, gardens) { // NEW
    const sides = (trade.parties || []).filter(id => id === identityId || trade.partyGardens?.[id]?.some(garden => owns(gardens, garden))); // NEW
    const due = approved => sides.some(id => !approved?.includes(id)); // NEW
    if (terminal.has(trade.status)) return trade.sourceSettlementPending ? { status: 'Waiting for source gardens to release remaining reservations.' } : { status: 'Agreement closed.' }; // NEW
    if (trade.handoverIntent) return { status: 'Waiting for the source garden to confirm handover.' }; // NEW
    if (trade.status === 'paused') return { status: trade.pauseReason || 'Waiting for verified stock and current garden authority.' }; // NEW
    if (trade.amendmentWork || trade.amendmentStage) return { status: 'Waiting for the affected gardens to validate changed quantities.' }; // NEW
    if (trade.amendment && due(trade.amendment.approvals)) return { status: 'Proposed quantities are ready for your review.', action: 'trade.amend.accept' }; // NEW
    if (trade.amendment) return { status: 'Waiting for the other owner to review proposed quantities.' }; // NEW
    if (trade.closure && due(trade.closure.approvals)) return { status: 'A proposal to close the remaining obligations needs your review.', action: 'trade.close.accept' }; // NEW
    if (trade.closure) return { status: 'Waiting for the other owner or source gardens to finish closure.' }; // NEW
    if (['proposed', 'delivered', 'awaiting-approval', 'awaiting-validation'].includes(trade.status)) { // NEW
        if (due(trade.acceptedBy || trade.approvals)) return { status: 'Review and approve the proposed seed terms.', action: 'trade.accept' }; // NEW
        return { status: 'Waiting for the other owner or source stock validation.' }; // NEW
    } // NEW
    if (['accepted', 'handing-over'].includes(trade.status)) { // NEW
        for (const [index, line] of (trade.lines || []).entries()) { // NEW
            if (trade.receipts?.includes(index)) continue; // NEW
            if (trade.handovers?.includes(index)) { if (owns(gardens, line.to)) return { status: 'Confirm receipt of the seeds.', action: 'trade.receive', line: index }; } // NEW
            else if (owns(gardens, line.from)) return { status: 'Confirm handover of the agreed seed line.', action: 'trade.handover', line: index }; // NEW
        } // NEW
        return { status: 'Waiting for the other owner to hand over or receive seeds.' }; // NEW
    } // NEW
    return { status: 'Waiting for agreement confirmation.' }; // NEW
} // NEW

export function activitySummary(snapshot, identityId, gardens) { // NEW
    const trade = snapshot.trade, progress = Object.hasOwn(snapshot.activity || {}, identityId) ? snapshot.activity[identityId] : initial(); // NEW
    const status = tradeActivityStatus({ ...trade, sourceSettlementPending: terminal.has(trade.status) && !snapshot.archived }, identityId, gardens); // NEW
    return { id: trade.id, type: 'trade', closed: terminal.has(trade.status) && snapshot.archived, at: progress.at, update: progress.update, unread: Math.max(progress.incoming - progress.read, Number(progress.reminder > progress.cleared)), messageVersion: progress.messages, actionVersion: status.action ? digest(canonical([status.action, status.line ?? null, trade.amendment?.id ?? null, trade.closure?.id ?? null, trade.lines])) : '', ...status }; // NEW
} // NEW

/** Signed cutoffs prevent a renderer from acknowledging unseen activity or clearing a newer reminder. */ // NEW
export async function activityCutoff(snapshot, identityId, transport) { // NEW
    const row = Object.hasOwn(snapshot.activity || {}, identityId) ? snapshot.activity[identityId] : initial(); // NEW
    const record = await transport.sign({ kind: 'exchange-activity-cutoff', id: snapshot.trade.id, identityId, epoch: snapshot.position.epoch, incoming: row.incoming, reminder: row.reminder, thread: snapshot.history?.thread?.count || 0, activity: snapshot.history?.activity?.count || 0 }); // NEW
    return Buffer.from(canonical(record)).toString('base64url'); // NEW
} // NEW

export function applyActivityRead(snapshot, identityId, through, publicKey) { // NEW
    safeId(identityId); snapshot.activity ||= {}; const row = snapshot.activity[identityId] ||= initial(); // NEW
    if (through === undefined) { row.reminder++; return; } // NEW
    const invalid = () => Object.assign(new Error('Reopen the agreement to verify its current read position.'), { code: 'EXCHANGE_COMMAND_REJECTED' }); // NEW
    let record; try { record = JSON.parse(Buffer.from(through, 'base64url').toString('utf8')); } catch (_) { throw invalid(); } // NEW
    const p = record?.payload; // NEW
    if (!verifyRecord(record, publicKey) || p.kind !== 'exchange-activity-cutoff' || p.id !== snapshot.trade.id || p.identityId !== identityId || p.epoch !== snapshot.position.epoch || !Number.isSafeInteger(p.incoming) || p.incoming < 0 || p.incoming > row.incoming || !Number.isSafeInteger(p.reminder) || p.reminder < 0 || p.reminder > row.reminder) throw invalid(); // NEW
    for (const kind of ['thread', 'activity']) { // NEW
        if (!Number.isSafeInteger(p[kind]) || p[kind] < 0 || p[kind] > (snapshot.history?.[kind]?.count || 0)) throw invalid(); // NEW
    } // NEW
    row.read = Math.max(row.read, p.incoming); row.cleared = Math.max(row.cleared, p.reminder); // CHANGE
    snapshot.readCursors ||= {}; const histories = snapshot.readCursors[identityId] ||= {}; // NEW
    for (const kind of ['thread', 'activity']) histories[kind] = Math.max(histories[kind] || 0, p[kind]); // NEW // NEW
} // NEW
