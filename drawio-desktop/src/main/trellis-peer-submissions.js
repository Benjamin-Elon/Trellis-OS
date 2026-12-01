/** Signed per-device streams. Owners serialize calls; polling reads only advertised, unprocessed slots. */ // NEW
import path from 'node:path'; // NEW
import { readJson, LIMITS } from './trellis-input-policy.js'; // NEW
import { SYNC_PROTOCOL, canonical, digest, safeId, signRecord, verifyRecord } from './trellis-share-protocol.js'; // CHANGE

const empty = () => ({ sequence: 0, hash: null }); // NEW
const hashPattern = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value); // NEW
/** Transport neither supplies authority nor applies XML; the accepted-state owner does both. */ // NEW
export function createPeerSubmissions({ canvas, deviceId, keys, profile, writeAtomic, writeImmutable, onPublish = async () => {}, assertActive = () => {}, resolveHistoricalOutcome }) { // NEW
    const schema = canvas.protocolVersion || 6, root = path.join(canvas.folderPath, '.trellis', 'collaboration-v' + schema, 'submissions'); // CHANGE
    const privateRoot = path.join(profile, 'peer-submissions', safeId(canvas.shareId), safeId(deviceId)); // NEW
    const scope = value => value?.schema === schema && value.shareId === canvas.shareId && value.diagramId === canvas.diagramId; // NEW
    const scoped = fields => ({ schema, shareId: canvas.shareId, diagramId: canvas.diagramId, contractRevision: SYNC_PROTOCOL.contractRevision, ...fields }); // CHANGE
    const streamFile = (author, sequence) => path.join(root, 'streams', safeId(author), String(sequence).padStart(12, '0') + '.json'); // NEW
    const headFile = author => path.join(root, 'heads', safeId(author) + '.json'); // NEW
    const currentEpoch = () => canvas.coordinatorEpoch || 'initial-' + canvas.coordinatorDeviceId; // CHANGE
    const outcomeFile = (author, sequence, epoch = currentEpoch()) => path.join(root, 'outcomes', safeId(epoch), safeId(author), String(sequence).padStart(12, '0') + '.json'); // CHANGE: outcomes from sibling coordinators never collide.
    const terminalFile = (author, id, epoch = currentEpoch()) => path.join(root, 'terminals', safeId(epoch), safeId(author), safeId(id) + '.json'); // CHANGE
    const cursorFile = author => path.join(privateRoot, 'cursors', safeId(currentEpoch()), safeId(author) + '.json'); // CHANGE: abandoned branch cursors cannot suppress work on the selected epoch.
    const optional = filename => readJson(filename, LIMITS.record).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
    function verify(envelope, publicKey, kind) { // NEW
        const value = envelope?.payload; // NEW
        if (!scope(value) || value.kind !== kind || !publicKey || !verifyRecord(envelope, publicKey)) throw new Error('Invalid peer stream scope or signature.'); // NEW
        if (value.contractRevision !== SYNC_PROTOCOL.contractRevision || kind === 'peer-head' && canonical(value.compatibility) !== canonical(SYNC_PROTOCOL.compatibility)) throw new Error('Unsupported participant collaboration contract.'); // CHANGE: no legacy replay fallback.
        return value; // NEW
    } // NEW
    function position(value) { // NEW
        if (!value || !Number.isSafeInteger(value.sequence) || value.sequence < 0 || (value.sequence === 0 ? value.hash !== null : !hashPattern(value.hash))) throw new Error('Invalid peer stream position.'); // NEW
        return value; // NEW
    } // NEW
    async function immutable(filename, value) { // NEW
        assertActive(); // NEW
        try { await writeImmutable(filename, value); } catch (error) { if (error.code !== 'EEXIST' || canonical(await readJson(filename, LIMITS.record)) !== canonical(value)) throw error; } // NEW
        assertActive(); // NEW
    } // NEW
    const writePrivate = (filename, fields) => { assertActive(); return writeAtomic(filename, JSON.stringify(signRecord(scoped(fields), keys.privateKey))); }; // NEW
    /** Finish an interrupted publication before allocating another slot; no directory search is needed. */ // NEW
    async function recoverOutgoing() { // NEW
        const filename = path.join(privateRoot, 'outgoing.json'), saved = await optional(filename); // NEW
        const value = saved ? verify(saved, keys.publicKey, 'peer-outgoing') : { ...empty(), deviceId }; // NEW
        if (value.deviceId !== deviceId) throw new Error('Invalid private peer stream owner.'); position(value); // NEW
        if (!value.pending) return value; // NEW
        const record = value.pending, p = verify(record, keys.publicKey, 'peer-submission'); // NEW
        if (p.deviceId !== deviceId || p.sequence !== value.sequence + 1 || p.previous !== value.hash) throw new Error('Invalid pending peer publication.'); // NEW
        await immutable(path.join(privateRoot, 'ids', safeId(p.proposal.payload.id) + '.json'), record); // NEW: repair the exact-ID index even when publication was interrupted before indexing.
        await immutable(streamFile(deviceId, p.sequence), record); // NEW
        const next = { deviceId, sequence: p.sequence, hash: digest(canonical(record)) }; // NEW
        assertActive(); await writeAtomic(headFile(deviceId), JSON.stringify(signRecord(scoped({ kind: 'peer-head', compatibility: SYNC_PROTOCOL.compatibility, ...next }), keys.privateKey))); // CHANGE
        await writePrivate(filename, { kind: 'peer-outgoing', ...next }); await onPublish([streamFile(deviceId, p.sequence), headFile(deviceId)]); return next; // CHANGE: announce only this newly durable slot and head. // NEW
    } // NEW
    async function enqueue(proposal) { // NEW
        const p = proposal?.payload; // NEW
        if (!scope(p) || p.deviceId !== deviceId || !verifyRecord(proposal, keys.publicKey)) throw new Error('Invalid local peer proposal.'); // NEW
        safeId(p.id); const previous = await recoverOutgoing(), filename = path.join(privateRoot, 'ids', p.id + '.json'), existing = await optional(filename); // NEW
        if (existing) { // NEW
            const saved = verify(existing, keys.publicKey, 'peer-submission'); // NEW
            if (saved.deviceId !== deviceId || canonical(saved.proposal) !== canonical(proposal)) throw new Error('Proposal ID was reused with different contents (' + p.kind + ': ' + p.id + ').'); // NEW
            if (saved.sequence > previous.sequence) throw new Error('Peer publication is missing its private position.'); // NEW
            return saved; // NEW
        } // NEW
        const record = signRecord(scoped({ kind: 'peer-submission', deviceId, sequence: previous.sequence + 1, previous: previous.hash, proposal }), keys.privateKey); // NEW
        await writePrivate(path.join(privateRoot, 'outgoing.json'), { kind: 'peer-outgoing', deviceId, sequence: previous.sequence, hash: previous.hash, pending: record }); // NEW
        await recoverOutgoing(); return record.payload; // NEW
    } // NEW
    /** Outcomes are coordinator attestations; accepted outcomes must also resolve an ordinary durable receipt. */ // NEW
    async function outcome(submission) { // NEW
        let envelope = await optional(outcomeFile(deviceId, submission.sequence)), signer = canvas.coordinatorPublicKey, coordinator = canvas.coordinatorDeviceId, epoch = currentEpoch(); // CHANGE
        for (const previous of [...(canvas.coordinatorHistory || [])].reverse()) { // CHANGE
            if (envelope) break; if (submission.sequence > (previous.peerCursors?.find(cursor => cursor.authorDeviceId === deviceId)?.sequence || 0)) continue; // CHANGE: an abandoned branch cannot supply terminal results beyond the accepted cursor cutoff.
            envelope = await optional(outcomeFile(deviceId, submission.sequence, previous.epoch)); if (envelope) { signer = previous.publicKey; coordinator = previous.deviceId; epoch = previous.epoch; } // CHANGE
        } // CHANGE
        if (!envelope && resolveHistoricalOutcome) { const previous = await resolveHistoricalOutcome(submission); if (previous) { envelope = previous.envelope; signer = previous.publicKey; coordinator = previous.deviceId; epoch = previous.epoch; } } // NEW: project owners resolve only the required accepted succession paths.
        if (!envelope) return null; const value = verify(envelope, signer, 'peer-outcome'); // CHANGE
        if (value.epoch !== epoch || value.deviceId !== coordinator || value.authorDeviceId !== deviceId || value.sequence !== submission.sequence || value.proposalId !== submission.proposal.payload.id || value.payloadHash !== digest(canonical(submission.proposal)) || !['accepted', 'rejected', 'conflict'].includes(value.status)) throw new Error('Invalid peer acceptance outcome.'); // CHANGE
        return value; // NEW
    } // NEW
    /** Checkpoints cover one cursor per current device, including the incumbent's earlier follower stream. */ // NEW
    async function cursorSnapshot() { // NEW
        const cursors = []; // NEW
        for (const member of canvas.members) { // NEW
            const saved = await optional(cursorFile(member.deviceId)), p = saved && position(verify(saved, keys.publicKey, 'peer-cursor')); // NEW
            if (p && (p.deviceId !== deviceId || p.authorDeviceId !== member.deviceId)) throw new Error('Invalid private peer cursor owner.'); // NEW
            cursors.push({ authorDeviceId: member.deviceId, sequence: p?.sequence || 0, hash: p?.hash || null }); // NEW
        } // NEW
        return cursors; // NEW
    } // NEW
    /** Import only cursors covered by a predecessor checkpoint verified by the accepted-state owner. */ // NEW
    async function inheritCursors(cursors) { // NEW
        if (!Array.isArray(cursors) || new Set(cursors.map(cursor => cursor?.authorDeviceId)).size !== cursors.length) throw new Error('Invalid checkpoint peer cursors.'); // NEW
        for (const cursor of cursors) { // NEW
            position(cursor); if (!canvas.members.some(member => member.deviceId === cursor.authorDeviceId)) continue; // NEW
            const existing = await optional(cursorFile(cursor.authorDeviceId)); // NEW
            if (existing) { const previous = position(verify(existing, keys.publicKey, 'peer-cursor')); if (previous.sequence === cursor.sequence && previous.hash !== cursor.hash) throw new Error('The inherited peer cursor diverges from its private position.'); if (previous.sequence >= cursor.sequence) continue; } // NEW: restoring an adoption record must never regress later processing.
            await writePrivate(cursorFile(cursor.authorDeviceId), { kind: 'peer-cursor', deviceId, ...cursor }); // NEW
        } // NEW
    } // NEW
    /** Process at most 32 new slots per approved device per pass, retaining immutable rejection evidence. */ // NEW
    async function process(accept, { includeLocal = false, onTerminal = async () => {} } = {}) { // CHANGE
        if (deviceId !== canvas.coordinatorDeviceId) throw new Error('Only the coordinator may process peer proposals.'); // NEW
        const diagnostics = []; // NEW
        for (const member of canvas.members.filter(member => includeLocal || member.deviceId !== deviceId)) { // CHANGE
            try { // NEW
                const advertised = await optional(headFile(member.deviceId)); if (!advertised) continue; // NEW
                const remote = position(verify(advertised, member.publicKey, 'peer-head')); // NEW
                if (remote.deviceId !== member.deviceId) throw new Error('Peer head owner mismatch.'); // NEW
                const stored = await optional(cursorFile(member.deviceId)); // CHANGE
                let cursor = stored ? position(verify(stored, keys.publicKey, 'peer-cursor')) : empty(); // NEW
                if (stored && cursor.authorDeviceId !== member.deviceId || remote.sequence < cursor.sequence || remote.sequence === cursor.sequence && remote.hash !== cursor.hash) throw new Error('Peer stream regressed or diverged.'); // NEW
                for (let count = 0; cursor.sequence < remote.sequence && count < 32; count++) { // NEW
                    const sequence = cursor.sequence + 1, record = await optional(streamFile(member.deviceId, sequence)); if (!record) break; // NEW
                    const p = verify(record, member.publicKey, 'peer-submission'); // NEW
                    if (p.deviceId !== member.deviceId || p.sequence !== sequence || p.previous !== cursor.hash || sequence === remote.sequence && digest(canonical(record)) !== remote.hash) throw new Error('Invalid peer stream predecessor.'); // NEW
                    const proposal = p.proposal?.payload; // NEW
                    if (!scope(proposal) || proposal.deviceId !== member.deviceId || !verifyRecord(p.proposal, member.publicKey)) throw new Error('Peer proposal does not belong to its approved author.'); // NEW
                    safeId(proposal.id); // NEW
                    const priorOutcome = await optional(outcomeFile(member.deviceId, sequence)), terminal = await optional(terminalFile(member.deviceId, proposal.id)); // CHANGE
                    let result; // NEW
                    if (priorOutcome) { // NEW: an outcome published before a cursor-write failure is final, including a rejection.
                        const prior = verify(priorOutcome, keys.publicKey, 'peer-outcome'); // NEW
                        if (prior.epoch !== currentEpoch() || prior.deviceId !== deviceId || prior.authorDeviceId !== member.deviceId || prior.sequence !== sequence || prior.proposalId !== proposal.id || prior.payloadHash !== digest(canonical(p.proposal))) throw new Error('Invalid retained peer outcome.'); // CHANGE
                        result = { status: prior.status, ...(prior.code ? { code: prior.code } : {}), ...(prior.reason ? { reason: prior.reason } : {}) }; // NEW
                    } else if (terminal) { // NEW: terminal proposal identities remain final across stream retransmission and coordinator changes.
                        const prior = verify(terminal, keys.publicKey, 'peer-outcome'); // CHANGE: predecessor cursor floors already suppress covered slots; terminals belong only to this epoch.
                        if (prior.epoch !== currentEpoch() || prior.deviceId !== deviceId || prior.authorDeviceId !== member.deviceId || prior.proposalId !== proposal.id) throw new Error('Invalid retained peer terminal identity.'); // CHANGE
                        result = prior.payloadHash === digest(canonical(p.proposal)) ? { status: prior.status, ...(prior.code ? { code: prior.code } : {}), ...(prior.reason ? { reason: prior.reason } : {}) } : { status: 'rejected', code: 'PROPOSAL_ID_COLLISION', reason: 'Proposal ID was reused with different contents.' }; // NEW
                    } else if (proposal.userId !== member.userId) result = { status: 'rejected', code: 'PEER_REJECTED', reason: 'The signed proposal does not belong to this device’s approved user.' }; // CHANGE: a valid device signature permits durable rejection, never borrowing another user or blocking its later slots.
                    else result = await accept(p.proposal, { authorDeviceId: member.deviceId, sequence, previous: p.previous, hash: digest(canonical(record)) }); // CHANGE: the owner may accept this verified cursor with its private state; storage/dependency failures leave the slot pending.
                    if (!result || !['accepted', 'rejected', 'conflict'].includes(result.status)) throw new Error('Invalid coordinator outcome.'); // NEW
                    await onTerminal(p.proposal, { authorDeviceId: member.deviceId, sequence, previous: p.previous, hash: digest(canonical(record)) }, structuredClone(result)); // NEW: private owners accept rejection-only cursor floors before publication; failures preserve the pending slot.
                    const outcome = signRecord(scoped({ kind: 'peer-outcome', epoch: currentEpoch(), deviceId, authorDeviceId: member.deviceId, sequence, proposalId: proposal.id, payloadHash: digest(canonical(p.proposal)), ...result }), keys.privateKey); // CHANGE
                    if (!terminal) await immutable(terminalFile(member.deviceId, proposal.id), priorOutcome || outcome); // NEW
                    await immutable(outcomeFile(member.deviceId, sequence), priorOutcome || outcome); // CHANGE
                    await onPublish([terminalFile(member.deviceId, proposal.id), outcomeFile(member.deviceId, sequence)]); // CHANGE: expedite the exact durable acknowledgement files.
                    cursor = { sequence, hash: digest(canonical(record)) }; // NEW
                    await writePrivate(cursorFile(member.deviceId), { kind: 'peer-cursor', deviceId, authorDeviceId: member.deviceId, ...cursor }); // CHANGE
                } // NEW
            } catch (error) { diagnostics.push({ deviceId: member.deviceId, code: error.code || 'PEER_STREAM_INVALID', reason: error.message }); } // NEW: one damaged or delayed stream cannot stop other approved peers.
        } // NEW
        return diagnostics; // NEW
    } // NEW
    /** Explicitly browse a bounded page of this device's submissions; normal polling never uses this archive API. */ // NEW
    async function page({ id, before, limit = 30 } = {}) { // CHANGE
        if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 || before !== undefined && (!Number.isSafeInteger(before) || before < 1)) throw new Error('Invalid submission archive page.'); // NEW
        if (id !== undefined) { // NEW
            const indexed = await optional(path.join(privateRoot, 'ids', safeId(id) + '.json')); if (!indexed) return { entries: [], nextBefore: null }; // NEW
            const p = verify(indexed, keys.publicKey, 'peer-submission'); if (p.deviceId !== deviceId || p.proposal?.payload?.id !== id) throw new Error('Submission index identity mismatch.'); // NEW
            return { entries: [{ sequence: p.sequence, proposal: p.proposal, outcome: await outcome(p) }], nextBefore: null }; // NEW: pending status lookup stays independent of later saves and archive availability.
        } // NEW
        const advertised = await optional(headFile(deviceId)); if (!advertised) return { entries: [], nextBefore: null }; // NEW
        const head = position(verify(advertised, keys.publicKey, 'peer-head')); if (head.deviceId !== deviceId) throw new Error('Submission archive owner mismatch.'); // NEW
        const entries = []; let sequence = Math.min(head.sequence, before === undefined ? head.sequence : before - 1), expected = sequence === head.sequence ? head.hash : null; // NEW
        for (let count = 0; sequence > 0 && count < limit; count++, sequence--) { // NEW
            const envelope = await optional(streamFile(deviceId, sequence)); if (!envelope) { entries.push({ sequence, unavailable: true }); expected = null; continue; } // NEW
            const p = verify(envelope, keys.publicKey, 'peer-submission'); if (p.sequence !== sequence || p.deviceId !== deviceId || expected && digest(canonical(envelope)) !== expected) throw new Error('Submission archive chain mismatch.'); // NEW
            entries.push({ sequence, proposal: p.proposal, outcome: await outcome(p) }); expected = p.previous; // NEW
        } // NEW
        return { entries, nextBefore: sequence > 0 ? sequence + 1 : null }; // NEW
    } // NEW
    /** Recover one original signed delivery before rebuilding randomized ciphertext or inspecting its coordinator outcome. */ // NEW
    async function restore(id) { // NEW
        safeId(id); assertActive(); const position = await recoverOutgoing(), record = await optional(path.join(privateRoot, 'ids', id + '.json')); if (!record) return null; // NEW
        const submission = verify(record, keys.publicKey, 'peer-submission'); if (submission.deviceId !== deviceId || submission.proposal?.payload?.id !== id || submission.sequence > position.sequence || !verifyRecord(submission.proposal, keys.publicKey)) throw new Error('Invalid original local peer delivery.'); // NEW
        assertActive(); return { submission, hash: digest(canonical(record)) }; // NEW
    } // NEW
    return { restore, enqueue, outcome, process, cursorSnapshot, inheritCursors, page }; // CHANGE
} // NEW
