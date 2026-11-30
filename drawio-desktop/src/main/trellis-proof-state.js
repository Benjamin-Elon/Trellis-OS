/** Compact signed proof state: atomic heads, persistent authenticated directories, and retained history. */ // NEW
import path from 'node:path'; // NEW
import fs from 'node:fs/promises'; // NEW
import { canonical, digest, safeId, signRecord, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { readJson, LIMITS } from './trellis-input-policy.js'; // NEW
import { createProofDirectory } from './trellis-proof-directory.js'; // NEW
import { proofBudget, proofError, validateProofRef } from './trellis-proof-store.js'; // NEW

const same = (a, b) => canonical(a) === canonical(b); // NEW
/** Domain owners supply authority/command validation; this store never grants project or community rights. */ // NEW
export function createProofState({ store, privateDirectory, deviceId, keys, verifyRole, currentRole, authorizeCommand, validateCommand, assertAccepting, writeAtomic, writeImmutable, onPublish = async () => {} }) { // NEW
    if (!privateDirectory || typeof currentRole !== 'function' || typeof authorizeCommand !== 'function' || typeof validateCommand !== 'function' || typeof verifyRole !== 'function' || typeof assertAccepting !== 'function') throw proofError('INVALID_PROOF', 'Proof state requires its domain authorization owner.'); // NEW
    const directory = createProofDirectory(store), headFile = path.join(store.directory, 'head.json'), pendingFile = path.join(privateDirectory, 'proof-intents', store.scope.kind, store.scope.id, safeId(deviceId) + '.json'); // NEW
    const receiptFile = id => path.join(privateDirectory, 'proof-receipts', store.scope.kind, store.scope.id, safeId(id) + '.json'); // NEW
    const positionFile = path.join(privateDirectory, 'proof-positions', store.scope.kind, store.scope.id, safeId(deviceId) + '.json'); // NEW
    let queue = Promise.resolve(), observed = null, positionLoaded = false; // NEW
    const run = operation => { const task = queue.then(operation); queue = task.catch(() => {}); return task; }; // NEW
    const optional = filename => readJson(filename, LIMITS.metadata).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
    async function verifyHead(head) { // NEW
        const p = head?.payload; // NEW
        if (p?.version !== 1 || p.kind !== 'proof-head' || !same(p.scope, store.scope) || !p.position || !Number.isSafeInteger(p.position.sequence) || p.position.sequence < 0 || !/^[a-f0-9]{64}$/.test(p.position.hash)) throw proofError('INVALID_PROOF', 'Unsupported or invalid signed proof head.'); // NEW
        validateProofRef(p.commit, store.scope); if (p.commit.kind !== 'record' || p.position.hash !== p.commit.hash) throw proofError('INVALID_PROOF', 'Proof position does not identify its commit.'); // NEW
        if (p.root !== null) { validateProofRef(p.root, store.scope); if (p.root.kind !== 'index') throw proofError('INVALID_PROOF', 'Invalid proof directory root.'); } // NEW
        const role = await verifyRole(p.position, observed?.position); // NEW
        if (!same(role.scope, store.scope) || role.epoch !== p.position.epoch || role.deviceId !== p.coordinatorDeviceId || !verifyRecord(head, role.publicKey)) throw proofError('INVALID_PROOF', 'Proof head lacks verified coordinator authority.'); // NEW
        if (observed && observed.position.epoch !== p.position.epoch && role.extendsObserved !== true) throw proofError('PROOF_ROLLBACK', 'Proof epoch does not extend the previously accepted authority.'); // NEW
        if (observed && observed.position.epoch === p.position.epoch && (p.position.sequence < observed.position.sequence || p.position.sequence === observed.position.sequence && p.position.hash !== observed.position.hash)) throw proofError('PROOF_ROLLBACK', 'Proof head regressed or diverged.'); // NEW
        const commit = await store.readRecord(p.commit), value = commit.value, command = value?.payload; // NEW
        if (command?.version !== 1 || command.kind !== 'proof-commit' || !same(command.scope, store.scope) || command.epoch !== p.position.epoch || command.sequence !== p.position.sequence || !same(command.root, p.root) || command.coordinatorDeviceId !== role.deviceId || !verifyRecord(value, role.publicKey)) throw proofError('INVALID_PROOF', 'Proof commit differs from its signed head.'); // NEW
        return p; // NEW
    } // NEW
    async function recover() { // NEW
        const intent = await optional(pendingFile); if (!intent) return; // NEW
        if (!verifyRecord(intent, keys.publicKey) || intent.payload.kind !== 'proof-publication-intent' || !same(intent.payload.scope, store.scope)) throw proofError('INVALID_PROOF', 'Invalid private proof publication intent.'); // NEW
        const saved = intent.payload, current = await optional(headFile); await verifyHead(saved.head); // NEW
        if (!same(current, saved.head)) { // NEW
            if (digest(canonical(current)) !== saved.beforeHash) throw proofError('PROOF_POSITION_CHANGED', 'Interrupted proof publication diverged from its captured head.'); // NEW
            await assertAccepting(saved.head.payload.position); const active = await currentRole(saved.head.payload.position); // NEW
            if (active.deviceId !== saved.head.payload.coordinatorDeviceId || active.epoch !== saved.head.payload.position.epoch || !same(active.scope, store.scope) || active.publicKey !== keys.publicKey) throw proofError('COORDINATOR_UNAVAILABLE', 'Interrupted publication no longer has current coordinator authority.'); // NEW
            await writeAtomic(headFile, canonical(saved.head)); // NEW
        } // NEW
        try { await writeImmutable(receiptFile(saved.receipt.payload.id), canonical(saved.receipt), { canonicalText: true }); } // NEW
        catch (error) { if (error.code !== 'EEXIST' || !same(await optional(receiptFile(saved.receipt.payload.id)), saved.receipt)) throw error; } // NEW
        await onPublish([headFile]); await fs.unlink(pendingFile); // NEW
    } // NEW
    async function read() { // NEW
        if (!positionLoaded) { // NEW
            const saved = await optional(positionFile); // NEW
            if (saved && (!verifyRecord(saved, keys.publicKey) || saved.payload.kind !== 'proof-observed-position' || !same(saved.payload.scope, store.scope))) throw proofError('INVALID_PROOF', 'Invalid private proof position.'); // NEW
            observed = saved?.payload || null; positionLoaded = true; // NEW
        } // NEW
        await recover(); const head = await optional(headFile); // NEW
        if (!head) { if (observed) throw proofError('PROOF_PENDING', 'Previously observed proof state is unavailable.'); return null; } // NEW
        const p = await verifyHead(head); // NEW
        if (!observed || !same(observed.position, p.position)) await writeAtomic(positionFile, canonical(signRecord({ kind: 'proof-observed-position', scope: store.scope, position: p.position }, keys.privateKey))); // NEW
        observed = structuredClone(p); return head; // NEW
    } // NEW
    async function accept(request) { // NEW
        safeId(request?.id); const head = await read(), before = head?.payload || null; // NEW
        const previous = await optional(receiptFile(request.id)), requestHash = digest(canonical(request)); // NEW
        if (previous) { // NEW
            const role = await verifyRole(previous.payload.position); // NEW
            if (!verifyRecord(previous, role.publicKey) || !same(role.scope, store.scope) || previous.payload.version !== 1 || previous.payload.kind !== 'proof-receipt' || previous.payload.coordinatorDeviceId !== role.deviceId || !same(previous.payload.scope, store.scope) || previous.payload.requestHash !== requestHash) throw proofError('PROOF_REQUEST_COLLISION', 'Proof request ID was reused with different contents.'); // NEW
            if (!before || before.position.epoch === previous.payload.position.epoch && (previous.payload.position.sequence > before.position.sequence || previous.payload.position.sequence === before.position.sequence && previous.payload.position.hash !== before.position.hash)) throw proofError('PROOF_PENDING', 'Proof receipt is not covered by the accepted head.'); // NEW
            return previous; // NEW
        } // NEW
        await assertAccepting(before?.position || null); // NEW
        const role = structuredClone(await currentRole(before?.position || null)); // NEW
        if (!same(role.scope, store.scope) || role.deviceId !== deviceId || role.publicKey !== keys.publicKey) throw proofError('COORDINATOR_UNAVAILABLE', 'Only the verified coordinator may accept proof changes.'); // NEW
        const authorization = await authorizeCommand(request, before); // NEW
        if (!authorization || !['live-trusted', 'independently-verified'].includes(authorization.status)) throw proofError(authorization?.code || 'PROOF_PENDING', 'Verified proof authorization is required.'); // NEW
        if (authorization.authorization?.intentHash !== requestHash || authorization.authorization?.operation !== request.operation) throw proofError('INVALID_PROOF', 'Authorization does not bind this exact command.'); // NEW
        await validateCommand(request, authorization, before); // NEW
        if (!Array.isArray(request.changes) || request.changes.length > 100) throw proofError('INPUT_LIMIT', 'Proof command exceeds its change limit.'); // NEW
        const budget = proofBudget(), dependencies = [], selectedSources = authorization.authorization.sources || []; let root = before?.root || null; // NEW
        for (const change of request.changes) { const prepared = await directory.prepare(root, change.key, change.ref, budget); root = prepared.root; if (change.ref) dependencies.push(change.ref); } // NEW
        for (const ref of selectedSources) { validateProofRef(ref, store.scope); dependencies.push(ref); } // NEW
        const audit = await store.putRecord(authorization.authorization, selectedSources); dependencies.push(audit); // NEW
        if (root) dependencies.push(root); if (before) dependencies.push(before.commit); // NEW
        const sequence = before ? before.position.sequence + 1 : 0, commit = signRecord({ version: 1, kind: 'proof-commit', scope: store.scope, coordinatorDeviceId: deviceId, epoch: role.epoch, sequence, previous: before?.commit || null, root, request, authorization: audit }, keys.privateKey); // NEW
        const ref = await store.putRecord(commit, dependencies), position = { epoch: role.epoch, sequence, hash: ref.hash }; // NEW
        const next = signRecord({ version: 1, kind: 'proof-head', scope: store.scope, coordinatorDeviceId: deviceId, position, root, commit: ref }, keys.privateKey); // NEW
        const receipt = signRecord({ version: 1, kind: 'proof-receipt', scope: store.scope, coordinatorDeviceId: deviceId, id: request.id, requestHash, position, commit: ref }, keys.privateKey); // NEW
        await assertAccepting(before?.position || null); // NEW
        if (!same(await optional(headFile), head)) throw proofError('PROOF_POSITION_CHANGED', 'Proof state changed before publication.'); // NEW
        const latestRole = await currentRole(before?.position || null); // NEW
        if (!same(latestRole, role)) throw proofError('PROOF_POSITION_CHANGED', 'Coordinator authority changed before publication.'); // NEW
        const intent = signRecord({ kind: 'proof-publication-intent', scope: store.scope, beforeHash: digest(canonical(head)), head: next, receipt }, keys.privateKey); // NEW
        await writeAtomic(pendingFile, canonical(intent)); await read(); return receipt; // NEW
    } // NEW
    return Object.freeze({ // NEW
        read: () => run(read), // NEW
        accept: request => { const captured = structuredClone(request); return run(() => accept(captured)); }, // NEW
        page: options => run(async () => { const head = await read(); if (!head) throw proofError('PROOF_PENDING', 'Proof state has not arrived.'); return { head, page: await directory.page(head.payload.root, options) }; }), // NEW
        lookup: key => run(async () => { const head = await read(); if (!head) throw proofError('PROOF_PENDING', 'Proof state has not arrived.'); return { head, ...await directory.lookup(head.payload.root, key) }; }) // NEW
    }); // NEW
} // NEW
