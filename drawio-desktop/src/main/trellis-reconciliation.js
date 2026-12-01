/** Reconciliation verifies provenance separately from normal domain validation and acceptance. */ // NEW
import path from 'node:path'; // CHANGE
import { readJson, LIMITS, listBounded } from './trellis-input-policy.js'; // CHANGE
import { canonical, digest, safeId, signRecord, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { verifyProjectAuthority } from './trellis-coordinator-policy.js'; // NEW

/** One source identity selects its existing accepted receipt; retained signatures detect changed contents. */ // NEW
export const reconciliationId = proposal => 'reconciliation-' + digest(canonical([proposal.payload.shareId, proposal.payload.diagramId, proposal.payload.deviceId, proposal.payload.id])); // CHANGE
/** A device attestor may relay a signed edit; it cannot become that edit's personal author. */ // NEW
export function reconciliationProposal(wrapper, canvas) { // NEW
    const source = wrapper.source, decision = source?.decision?.payload, original = decision?.proposal?.payload; // NEW
    const authority = verifyProjectAuthority(source?.authority, { shareId: canvas.shareId, diagramId: canvas.diagramId, genesisCoordinatorPublicKey: canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey }); // NEW
    const member = canvas.members.find(member => member.deviceId === original?.deviceId && member.userId === original?.userId); // NEW
    if (wrapper.kind !== 'reconciliation' || wrapper.deviceId !== canvas.coordinatorDeviceId || wrapper.shareId !== canvas.shareId || wrapper.diagramId !== canvas.diagramId || decision?.kind !== 'commit' || decision.schema !== canvas.protocolVersion || decision.shareId !== canvas.shareId || decision.diagramId !== canvas.diagramId || decision.epoch !== authority.epoch || !Number.isSafeInteger(decision.sequence) || decision.sequence < 1 || decision.sequence > authority.parent.sequence || !verifyRecord(source.decision, authority.coordinatorPublicKey)) throw new Error('Invalid reconciliation coordinator provenance.'); // NEW
    if (!member || !Number.isFinite(original.at) || !Number.isFinite(decision.acceptedAt) || !Number.isFinite(wrapper.at) || original.kind !== 'save' || original.shareId !== canvas.shareId || original.diagramId !== canvas.diagramId || original.schema !== canvas.protocolVersion || wrapper.id !== reconciliationId(decision.proposal) || !verifyRecord(decision.proposal, member.publicKey)) throw new Error('Reconciliation requires the original signed edit and currently approved author.'); // CHANGE
    safeId(original.id); // NEW
    return { ...original, id: wrapper.id, reconciliationSource: original.id, at: wrapper.at, authoredAt: original.at }; // NEW
} // NEW

/** Read only a known parent's bounded advertisements. Each caller verifies authority before following an edge. */ // CHANGE
export async function reconciliationChildren(root, epoch) { // CHANGE
    const directory = path.join(root, 'children', safeId(epoch)); // CHANGE
    const names = await listBounded(directory).catch(error => { if (error.code === 'ENOENT') return []; throw error; }); // CHANGE
    const records = []; // CHANGE
    for (const name of names.sort()) { // CHANGE
        if (!/^[a-zA-Z0-9_.-]{1,180}\.json$/.test(name)) continue; // CHANGE
        try { // CHANGE
            const record = await readJson(path.join(directory, name), LIMITS.metadata); // CHANGE
            if (record.payload?.parent?.epoch === epoch && record.payload.authorDeviceId + '.json' === name) records.push(record); // CHANGE
        } catch (error) { if (['EIO', 'ENOSPC', 'EACCES', 'EPERM', 'ABORT_ERR'].includes(error.code)) throw error; } // CHANGE
    } // CHANGE
    return records; // CHANGE
} // CHANGE

/**
 * Authenticate historical pages backwards from a verified head before publishing anything from them.
 * Signed local anchors allow bounded forward processing and resume at the last durable result.
 */ // CHANGE
export async function reconcileDecisionPages({ file, keys, writeAtomic, scope, start, end, budget, readDecision, apply }) { // CHANGE
    const pageSize = 16; // CHANGE
    const seal = fields => JSON.stringify(signRecord({ ...scope, ...fields }, keys.privateKey)); // CHANGE
    async function load(filename, kind) { // CHANGE
        const record = await readJson(filename, LIMITS.metadata).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // CHANGE
        if (!record) return null; // CHANGE
        const p = record.payload; // CHANGE
        if (!verifyRecord(record, keys.publicKey) || p.kind !== kind || Object.keys(scope).some(key => p[key] !== scope[key])) throw new Error('Invalid private reconciliation progress.'); // CHANGE
        return p; // CHANGE
    } // CHANGE
    const save = value => writeAtomic(file, seal(value)); // CHANGE
    let cursor = await load(file, 'reconciliation-progress'); // CHANGE
    if (!cursor) cursor = { kind: 'reconciliation-progress', sequence: start.sequence, hash: start.hash }; // CHANGE
    if (end.sequence < cursor.sequence || end.sequence === cursor.sequence && end.hash !== cursor.hash || cursor.target && (end.sequence < cursor.target.sequence || end.sequence === cursor.target.sequence && end.hash !== cursor.target.hash)) throw new Error('Divergent branch regressed from its private position.'); // CHANGE
    if (end.sequence === cursor.sequence) return true; // CHANGE
    if (!cursor.target) { // CHANGE
        cursor = { ...cursor, base: cursor.sequence, target: end, verifySequence: end.sequence, verifyHash: end.hash }; await save(cursor); // CHANGE
    } // CHANGE
    const anchorPath = sequence => file + '.pages/' + cursor.base + '-' + cursor.target.sequence + '-' + cursor.target.hash + '-' + sequence + '.json'; // CHANGE
    while (cursor.verifySequence > cursor.base && budget.remaining) { // CHANGE
        const sequence = cursor.verifySequence, hash = cursor.verifyHash, decision = await readDecision(sequence); budget.remaining--; // CHANGE
        if (digest(canonical(decision)) !== hash || !/^[a-f0-9]{64}$/.test(decision.payload.previous)) throw new Error('Invalid divergent decision chain.'); // CHANGE
        if (sequence === cursor.target.sequence || (sequence - cursor.base) % pageSize === 0) await writeAtomic(anchorPath(sequence), seal({ kind: 'reconciliation-page', sequence, hash })); // CHANGE
        cursor.verifySequence--; cursor.verifyHash = decision.payload.previous; // CHANGE
        if (cursor.verifySequence === cursor.base && cursor.verifyHash !== cursor.hash) throw new Error('Divergent decisions do not extend the verified branch.'); // CHANGE
        await save(cursor); // CHANGE
    } // CHANGE
    if (cursor.verifySequence !== cursor.base) return false; // CHANGE
    while (cursor.sequence < cursor.target.sequence) { // CHANGE
        const stop = Math.min(cursor.target.sequence, cursor.base + (Math.floor((cursor.sequence - cursor.base) / pageSize) + 1) * pageSize); // CHANGE
        if (stop - cursor.sequence > budget.remaining) return false; // CHANGE
        const anchor = await load(anchorPath(stop), 'reconciliation-page'), page = []; let hash = cursor.hash; // CHANGE
        for (let sequence = cursor.sequence + 1; sequence <= stop; sequence++) { // CHANGE
            const decision = await readDecision(sequence); budget.remaining--; // CHANGE
            if (decision.payload.previous !== hash) throw new Error('Divergent decision changed after verification.'); // CHANGE
            hash = digest(canonical(decision)); page.push({ sequence, hash, decision }); // CHANGE
        } // CHANGE
        if (anchor?.sequence !== stop || anchor.hash !== hash) throw new Error('Divergent page does not match its verified anchor.'); // CHANGE
        for (const item of page) { // CHANGE
            await apply(item.decision); cursor.sequence = item.sequence; cursor.hash = item.hash; // CHANGE
            await save(cursor); // CHANGE
        } // CHANGE
    } // CHANGE
    await save({ kind: cursor.kind, sequence: cursor.sequence, hash: cursor.hash }); // CHANGE
    return cursor.sequence === end.sequence; // CHANGE
} // CHANGE
