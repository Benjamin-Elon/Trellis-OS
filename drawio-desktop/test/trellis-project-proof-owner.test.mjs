/** Exercise the full new project contract with the real owner and real verification worker. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import crypto from 'node:crypto'; // NEW
await import('../drawio/src/main/webapp/js/trellis-sync-contract.js'); // NEW
const active = globalThis.TrellisSyncContract; // NEW
assert.equal(globalThis.TrellisSyncContract.garden, 6); assert.equal(globalThis.TrellisSyncContract.community, 3); // CHANGE: exercise activated defaults without a test contract override.
const { createCurrentStateStore } = await import('../src/main/trellis-current-state.js'); // NEW
const { readProjectAuthority } = await import('../src/main/trellis-project-proof-authority.js'); // NEW
const { signRecord, canonical, digest, SYNC_PROTOCOL } = await import('../src/main/trellis-share-protocol.js'); // NEW
const { writeAtomic, writeImmutable } = await import('../src/main/trellis-file-persistence.js'); // NEW
const key = () => { const pair = crypto.generateKeyPairSync('ed25519'); return { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }; }; // NEW

test('protocol 6 project receipts and referenced coordinator ancestry survive real-worker handoff and restart', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-project-proof-owner-')); // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-project-proof-owner-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const pairs = { A: key(), B: key() }, folderPath = path.join(root, 'project'), members = Object.entries(pairs).map(([deviceId, pair]) => ({ deviceId, publicKey: pair.publicKey, userId: 'owner' + deviceId })); // NEW
    const base = { protocolVersion: 6, shareId: 'garden', diagramId: 'diagram', folderPath, coordinatorDeviceId: 'A', coordinatorPublicKey: pairs.A.publicKey, genesisCoordinatorPublicKey: pairs.A.publicKey, members, membershipVersion: 1 }; // NEW
    const create = deviceId => createCurrentStateStore({ canvas: structuredClone(base), deviceId, keys: pairs[deviceId], profile: path.join(root, deviceId), writeAtomic, writeImmutable, capabilities: SYNC_PROTOCOL.capabilities }); // NEW
    const users = JSON.stringify({ usersEnabled: true, users: [{ id: 'ownerA', admin: true }, { id: 'ownerB', admin: true }] }).replaceAll('"', '&quot;'), xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + users + '"><mxCell parent="0"/></object></root></mxGraphModel>'; // NEW
    const a = create('A'); await a.initialize(xml); const actor = { userId: 'ownerA', sessionId: 'original' }, request = { id: 'retry-original', targets: [] }, original = await a.append(actor, 'view', request), receipt = await a.signedReceipt(request.id); // NEW
    const b = create('B'), readiness = await b.readyForCoordinator(), position = await a.coordinationPosition(); // NEW
    assert.equal(position.projectAuthority.version, 2); // NEW
    const transition = signRecord({ version: 1, kind: 'coordinator-transition', shareId: 'garden', diagramId: 'diagram', parent: readiness.payload.parent, checkpointId: position.checkpointId, successorDeviceId: 'B', successorPublicKey: pairs.B.publicKey, rank: 4, mode: 'planned', authorDeviceId: 'A', readiness, projectAuthority: position.projectAuthority }, pairs.A.privateKey); // NEW
    await a.beginCoordinatorHandoff(transition); await b.adoptCoordinator(transition); await a.adoptCoordinator(transition); // NEW
    assert.deepEqual(await a.append(actor, 'view', request), original); const restarted = create('B'); assert.deepEqual(await restarted.signedReceipt(request.id), receipt); // NEW
    const evidence = await restarted.coordinationEvidence(), verified = await readProjectAuthority(evidence, base, { repository: restarted.proofRepository, requiredEpochs: ['initial-A'] }); // NEW
    assert.equal(verified.authority.coordinatorDeviceId, 'B'); assert.equal(verified.parents[0].parent.sequence, 1); // NEW
    const saved = JSON.parse(await fs.readFile(path.join(root, 'B', 'coordinator-positions', 'garden', 'B.json'), 'utf8')); // NEW
    assert.equal(saved.payload.coordinator.coordinatorAncestry, undefined); assert.equal(saved.payload.coordinator.coordinatorAncestryRef.kind, 'record'); assert.deepEqual(saved.payload.coordinator.coordinatorHistory, []); // NEW
    const head = JSON.parse(await fs.readFile(path.join(folderPath, '.trellis', 'collaboration-v6', 'heads', 'epoch-' + digest(canonical(transition)), 'B.json'), 'utf8')); // NEW
    assert.equal(head.payload.authorityId, undefined); assert.equal(head.payload.authorityProofRef.kind, 'record'); assert.equal(head.payload.receiptRoot.kind, 'index'); // NEW
}); // NEW

/** Later advertisements must retain the ordering of the first fork, in either arrival order. */ // NEW
test('protocol 6 selects the first winning sibling through descendant advertisements and resumes losing-chain recovery', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-project-proof-owner-')); // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-project-proof-owner-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const pairs = { A: key(), B: key(), C: key() }, folderPath = path.join(root, 'project'), members = Object.entries(pairs).map(([deviceId, pair]) => ({ deviceId, publicKey: pair.publicKey, userId: 'owner' + deviceId })); // NEW
    const base = { protocolVersion: 6, shareId: 'garden', diagramId: 'diagram', folderPath, coordinatorDeviceId: 'A', coordinatorPublicKey: pairs.A.publicKey, genesisCoordinatorPublicKey: pairs.A.publicKey, members, membershipVersion: 1 }; // NEW
    const create = (deviceId, profile = deviceId) => createCurrentStateStore({ canvas: structuredClone(base), deviceId, keys: pairs[deviceId], profile: path.join(root, profile), writeAtomic, writeImmutable, capabilities: SYNC_PROTOCOL.capabilities }); // NEW
    const users = JSON.stringify({ usersEnabled: true, users: Object.keys(pairs).map(id => ({ id: 'owner' + id, admin: true })) }).replaceAll('"', '&quot;'), xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + users + '"><mxCell parent="0"/></object></root></mxGraphModel>'; // NEW
    const a = create('A'), b = create('B'), c = create('C'); await a.initialize(xml); // NEW
    async function transition(owner, target, author) { const readiness = await target.readyForCoordinator(), position = await owner.coordinationPosition(); return signRecord({ version: 1, kind: 'coordinator-transition', shareId: 'garden', diagramId: 'diagram', parent: readiness.payload.parent, checkpointId: position.checkpointId, successorDeviceId: readiness.payload.deviceId, successorPublicKey: pairs[readiness.payload.deviceId].publicKey, rank: 4, mode: 'planned', authorDeviceId: author, readiness, projectAuthority: position.projectAuthority }, pairs[author].privateKey); } // NEW
    const ab = await transition(a, b, 'A'), ac = await transition(a, c, 'A'); await b.adoptCoordinator(ab); await c.adoptCoordinator(ac); // NEW
    const aOnC = create('A', 'A-on-C'); await aOnC.adoptCoordinator(ac); const ca = await transition(c, aOnC, 'C'); await aOnC.adoptCoordinator(ca); await c.adoptCoordinator(ca); // NEW
    assert.equal((await b.reconcileCoordinator(ca)).adopted, false); // NEW
    const recovered = await b.processReconciliation(ca, { remaining: 1 }); assert.deepEqual(recovered, { accepted: [], conflicts: [] }); // NEW
    assert.deepEqual(await b.processReconciliation(ca, { remaining: 8 }), recovered); // NEW
    const winner = await c.reconcileCoordinator(ab); assert.equal(winner.adopted, true); assert.equal((await c.read()).epoch, 'epoch-' + digest(canonical(ab))); // NEW
    const page = await b.archivePage({ epoch: 'initial-A' }); assert.equal(page.epoch, 'initial-A'); assert.ok(page.periods.some(item => item.current)); // NEW
    const restarted = create('B'); assert.deepEqual(await restarted.processReconciliation(ca, { remaining: 8 }), recovered); // NEW
}); // NEW
