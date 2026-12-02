/** The real project owner and analysis worker replay selected community evidence without a full bundle. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import crypto from 'node:crypto'; // NEW
import { SYNC_PROTOCOL, canonical, digest, signRecord } from '../src/main/trellis-share-protocol.js'; // NEW
import { storeProjectAuthority } from '../src/main/trellis-project-proof-authority.js'; // NEW
import { prepareGardenEvidence, applyCommunityDecision } from '../src/main/trellis-community-protocol.js'; // NEW
import { createProofRepository } from '../src/main/trellis-proof-repository.js'; // NEW
import { createCommunityProofIndex } from '../src/main/trellis-community-proof-index.js'; // NEW
import { appendCommunityAuthority } from '../src/main/trellis-community-proof-authority.js'; // NEW
import { createProofVerificationCache } from '../src/main/trellis-proof-verification-cache.js'; // NEW
import { createCurrentStateStore } from '../src/main/trellis-current-state.js'; // NEW
import { readCommunityProof } from '../src/main/trellis-community-proof-reader.js'; // NEW
import { writeAtomic, writeImmutable } from '../src/main/trellis-file-persistence.js'; // NEW

async function fixture(t, { succession = 0, invalidSuccession = false } = {}) { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-proof-replay-')); // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-proof-replay-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const pair = crypto.generateKeyPairSync('ed25519'), keys = { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }, device = { deviceId: 'device', userId: 'user', publicKey: keys.publicKey }; // NEW
    const anchor = { shareId: 'garden', diagramId: 'diagram', genesisCoordinatorPublicKey: keys.publicKey }; // NEW
    const authority = signRecord({ version: 1, kind: 'project-authority', shareId: 'garden', diagramId: 'diagram', deviceId: 'device', parent: { epoch: 'initial-device', sequence: 0, hash: '0'.repeat(64) }, checkpointId: '1'.repeat(64), membershipVersion: 1, members: [device], candidates: [] }, keys.privateKey); // NEW
    const projectSource = createProofRepository({ directory: path.join(root, 'project-origin'), scope: { kind: 'project', id: 'garden' }, writeImmutable }), coordination = await storeProjectAuthority(projectSource, authority); // NEW
    const evidence = signRecord({ schema: SYNC_PROTOCOL.community, kind: 'garden-evidence', descriptor: { shareId: 'garden', diagramId: 'diagram', membershipVersion: 1, coordinatorPublicKey: keys.publicKey }, revision: 1, coordination, members: [{ identityId: 'identity', userId: 'user', admin: true, devices: [device] }], binding: { communityId: 'community', generation: 'association' }, name: 'Garden' }, keys.privateKey); // NEW
    const genesis = signRecord({ schema: SYNC_PROTOCOL.community, id: 'genesis', communityId: 'community', authorDeviceId: 'device', actorIdentityId: 'identity', clock: 1, parents: [], contractRevision: SYNC_PROTOCOL.contractRevision, kind: 'create', data: { name: 'Community', description: '', homeLocation: { kind: 'city', cityId: 'city', name: 'City', region: 'Region', country: 'Country' }, evidence, anchor } }, keys.privateKey); // NEW
    const entry = { id: 'community', genesis, genesisHash: digest(canonical(genesis)) }, source = createProofRepository({ directory: path.join(root, 'source'), scope: { kind: 'community', id: entry.id }, writeImmutable, authorizeOrigin: async ({ ref }) => ref.scope.kind === 'project' && ref.scope.id === anchor.shareId });
    await source.retain(coordination.ref, projectSource); await prepareGardenEvidence(evidence, anchor, { repository: source }); // NEW // NEW
    const index = createCommunityProofIndex(source), state = await index.capture(applyCommunityDecision(null, genesis, entry.genesisHash)); // NEW
    const checkpointId = '2'.repeat(64), snapshot = signRecord({ schema: SYNC_PROTOCOL.community, communityId: entry.id, epoch: 'initial-device', kind: 'community-state-proof', deviceId: 'device', sequence: 0, hash: entry.genesisHash, checkpointId, genesisHash: entry.genesisHash, state }, keys.privateKey), snapshotRef = await source.putRecord(snapshot); // NEW
    const head = signRecord({ schema: SYNC_PROTOCOL.community, communityId: entry.id, epoch: 'initial-device', kind: 'community-head', deviceId: 'device', sequence: 0, hash: entry.genesisHash, checkpointId, checkpointSequence: 0, proofRef: snapshotRef }, keys.privateKey); // NEW
    const selected = await index.select(state, { gardenShares: ['garden'], gardens: ['diagram'], evidence: ['garden'], members: ['identity'], administrators: ['identity'], coordinatorCandidates: ['device'] }), dependencies = new Map([[snapshotRef.hash, snapshotRef], [coordination.ref.hash, coordination.ref]]), requests = []; // NEW
    for (const fact of selected.facts) { // NEW
        const nodes = []; for (const node of fact.nodes) { const ref = await source.put('index', node); nodes.push(ref); dependencies.set(ref.hash, ref); } // NEW
        if (fact.ref) dependencies.set(fact.ref.hash, fact.ref); requests.push({ field: fact.field, key: fact.key, ref: fact.ref, nodes }); // NEW
    } // NEW
    let communityProof = await source.putRecord({ version: 1, kind: 'community-evidence-selection', genesisHash: entry.genesisHash, head, snapshotRef, requests }, [...dependencies.values()]), ancestryRef = null, currentHead = head; // CHANGE
    for (let index = 0; index < succession; index++) { // NEW
        const parent = { epoch: currentHead.payload.epoch, sequence: currentHead.payload.sequence, hash: currentHead.payload.hash }; // NEW
        const readiness = signRecord({ version: 1, kind: 'coordinator-ready', shareId: entry.id, diagramId: entry.id, parent, checkpointId, deviceId: 'device', publicKey: keys.publicKey, extensions: {} }, keys.privateKey); // NEW
        const transition = signRecord({ version: 1, kind: 'coordinator-transition', shareId: entry.id, diagramId: entry.id, parent, checkpointId, successorDeviceId: 'device', successorPublicKey: keys.publicKey, rank: 4, mode: 'takeover', authorDeviceId: 'device', readiness }, invalidSuccession ? crypto.generateKeyPairSync('ed25519').privateKey : keys.privateKey); // NEW
        ancestryRef = await appendCommunityAuthority(source, ancestryRef, communityProof, transition, entry.genesisHash); // NEW
        const epoch = 'epoch-' + digest(canonical(transition)), hash = digest(canonical(transition)), nextSnapshot = signRecord({ ...snapshot.payload, epoch, hash, ancestryRef }, keys.privateKey), nextSnapshotRef = await source.putRecord(nextSnapshot); // NEW
        currentHead = signRecord({ ...head.payload, epoch, hash, proofRef: nextSnapshotRef }, keys.privateKey); // NEW
        communityProof = await source.putRecord({ version: 1, kind: 'community-evidence-selection', genesisHash: entry.genesisHash, head: currentHead, snapshotRef: nextSnapshotRef, requests, ancestryRef }, [nextSnapshotRef, ancestryRef, ...[...dependencies.values()].filter(ref => ref.hash !== snapshotRef.hash)]); // NEW
    } // NEW
    const folderPath = path.join(root, 'project'), canvas = { protocolVersion: SYNC_PROTOCOL.garden, shareId: 'garden', diagramId: 'diagram', folderPath, coordinatorDeviceId: 'device', coordinatorPublicKey: keys.publicKey, genesisCoordinatorPublicKey: keys.publicKey, membershipVersion: 1, members: [device] }; // NEW
    const verificationDirectory = path.join(root, 'verification'), cache = createProofVerificationCache({ directory: verificationDirectory, keys, writeAtomic }), verification = { load: cache.load, save: cache.save }; // CHANGE
    const proofs = createProofRepository({ directory: path.join(folderPath, '.trellis', 'proofs'), scope: { kind: 'project', id: 'garden' }, writeImmutable, verification, authorizeOrigin: async ({ ref }) => ref.scope.kind === 'community' && ref.scope.id === entry.id }); // CHANGE
    await proofs.retain(communityProof, source); const timings = []; // NEW
    const options = { canvas, deviceId: 'device', keys, profile: path.join(root, 'private'), proofs, writeAtomic, writeImmutable, onTiming: sample => timings.push(sample) }, create = () => createCurrentStateStore(options), initial = create(); // NEW
    const users = JSON.stringify({ usersEnabled: true, users: [{ id: 'user', name: 'User', admin: true }] }).replaceAll('"', '&quot;'), xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + users + '"><mxCell parent="0"/></object></root></mxGraphModel>'; // NEW
    await initial.initialize(xml); // NEW
    // Seed an accepted association in the signed fixture checkpoint; native creation remains a separate acceptance gate. // NEW
    const currentRoot = path.join(folderPath, '.trellis', 'collaboration-v' + SYNC_PROTOCOL.garden), headFile = path.join(currentRoot, 'heads', 'device.json'), projectHead = JSON.parse(await fs.readFile(headFile, 'utf8')), cp = JSON.parse(await fs.readFile(path.join(currentRoot, 'checkpoints', projectHead.payload.checkpointId + '.json'), 'utf8')); // NEW
    cp.payload.state.community = { binding: { communityId: entry.id, generation: 'association' }, bootstrap: { payload: { data: { entry } } } }; // NEW
    const saved = signRecord(cp.payload, keys.privateKey), id = digest(canonical(saved)); await writeImmutable(path.join(currentRoot, 'checkpoints', id + '.json'), saved); // NEW
    const projectAuthority = signRecord({ ...(await proofs.readRecord((await proofs.readRecord(projectHead.payload.authorityProofRef)).value.authorityRef)).value.payload, checkpointId: id }, keys.privateKey), authorityRef = await storeProjectAuthority(proofs, projectAuthority); // NEW
    await writeAtomic(headFile, JSON.stringify(signRecord({ ...projectHead.payload, checkpointId: id, authorityProofRef: authorityRef.ref }, keys.privateKey))); // CHANGE
    const approval = signRecord({ version: 1, kind: 'backup-approval', shareId: 'garden', diagramId: 'diagram', deviceId: 'device', communityId: entry.id, generation: entry.genesisHash, bindingGeneration: 'association', role: 'community-coordinator', enabled: true, revision: 1 }, keys.privateKey); // NEW
    const acceptance = signRecord({ version: 1, kind: 'backup-acceptance', revision: 1, approvalHash: digest(canonical(approval)), deviceId: 'device', enabled: true }, keys.privateKey), intent = { selection: { shareId: 'garden', diagramId: 'diagram' } }, authorization = { version: 1, mode: 'independently-verified', sources: [communityProof], evidenceRoot: communityProof, operation: 'community-facts', intentHash: digest(canonical(intent)), position: { epoch: currentHead.payload.epoch, sequence: currentHead.payload.sequence, hash: currentHead.payload.hash }, intent }, backup = { approval, acceptance, entry, communityProof, authorization }; // CHANGE: worker replay resolves recorded authorization status through the read-only owner bridge.
    return { root, folderPath, proofs, source, create, timings, backup, headFile, requests, verificationDirectory, ancestryRef, verification, options }; // CHANGE
} // NEW

test('accepted backup references survive a real verification-worker replay', async t => { // NEW
    const f = await fixture(t), store = f.create(); await store.updateBackup(f.backup); f.timings.length = 0; // NEW
    const restarted = f.create(), state = await restarted.read(); // NEW
    assert.equal(state.backupConsents[0].eligible, true); assert.deepEqual(state.backupConsents[0].communityProof, f.backup.communityProof); // NEW
    assert.ok(f.timings.some(sample => sample.phase === 'verification-proof'), 'the real worker requested selected proof bytes from its owner'); // NEW
    const head = JSON.parse(await fs.readFile(f.headFile, 'utf8')), record = JSON.parse(await fs.readFile(path.join(f.folderPath, '.trellis', 'collaboration-v' + SYNC_PROTOCOL.garden, 'epochs', head.payload.epoch, '000000000001.json'), 'utf8')); // NEW
    assert.equal(record.payload.proposal.payload.backup.communityProof.hash, f.backup.communityProof.hash); assert.ok(Buffer.byteLength(canonical(record)) < 16000); // NEW
}); // NEW

test('head-before-dependency replay stays pending and retries the same accepted proposal after arrival', async t => { // NEW
    const f = await fixture(t), store = f.create(); await store.updateBackup(f.backup); // NEW
    const selected = f.requests.find(request => request.field === 'gardenShares').ref, filename = path.join(f.folderPath, '.trellis', 'proofs', 'community', 'community', 'record', selected.hash + '.json'), bytes = await fs.readFile(filename), before = await fs.readFile(f.headFile); // NEW
    await fs.unlink(filename); const restarted = f.create(); await assert.rejects(restarted.read(), { code: 'PROOF_PENDING' }); // NEW
    assert.deepEqual(await fs.readFile(f.headFile), before); await writeImmutable(filename, bytes, { canonicalText: true }); // NEW
    assert.equal((await restarted.read()).backupConsents[0].eligible, true); assert.deepEqual(await fs.readFile(f.headFile), before); // NEW
}); // NEW

test('the real worker independently resolves succession indexes and persists its verified role progress', async t => { // NEW
    const f = await fixture(t, { succession: 2 }); await f.create().updateBackup(f.backup); // NEW
    for (const name of await fs.readdir(f.verificationDirectory)) { const filename = path.join(f.verificationDirectory, name); assert.equal(path.dirname(filename), f.verificationDirectory); await fs.unlink(filename); } // NEW
    f.timings.length = 0; const state = await f.create().read(); assert.equal(state.backupConsents[0].eligible, true); // NEW
    assert.ok(f.timings.filter(sample => sample.phase === 'verification-proof').length > 12); // NEW
    const saved = []; for (const name of await fs.readdir(f.verificationDirectory)) saved.push(JSON.parse(await fs.readFile(path.join(f.verificationDirectory, name), 'utf8'))); // NEW
    assert.ok(saved.some(record => record.payload.key.kind === 'community-authority' && record.payload.value.next === 2)); // NEW
}); // NEW

test('a content-valid succession graph with an invalid transition signature cannot authorize backup', async t => { // NEW
    const f = await fixture(t, { succession: 1, invalidSuccession: true }), before = await fs.readFile(f.headFile); // NEW
    await assert.rejects(f.create().updateBackup(f.backup), /Invalid coordinator transition authorization/); // NEW
    assert.deepEqual(await fs.readFile(f.headFile), before); // NEW
}); // NEW

test('ten thousand retained proof objects exceeding 128 MiB do not increase ordinary project-worker evidence reads', async t => { // NEW
    const f = await fixture(t); await f.create().updateBackup(f.backup); f.timings.length = 0; await f.create().read(); // NEW
    const baseline = f.timings.filter(sample => sample.phase === 'verification-proof').length; assert.ok(baseline > 0); // NEW
    const payload = 'h'.repeat(14 * 1024); let bytes = 0; // NEW
    for (let offset = 0; offset < 10000; offset += 32) { // NEW
        const records = await Promise.all(Array.from({ length: Math.min(32, 10000 - offset) }, (_, index) => f.proofs.putRecord({ kind: 'retained-proof-history', sequence: offset + index, payload }))); // NEW
        for (const ref of records) { assert.ok(ref.bytes < 16 * 1024); bytes += ref.bytes; } // NEW
    } // NEW
    assert.ok(bytes > 128 * 1024 * 1024); f.timings.length = 0; const state = await f.create().read(); // NEW
    assert.equal(state.backupConsents[0].eligible, true); assert.equal(f.timings.filter(sample => sample.phase === 'verification-proof').length, baseline); // NEW
}); // NEW

test('canceling a worker drains its in-flight private proof write before releasing the owner', { timeout: 60000 }, async t => { // CHANGE
    const f = await fixture(t, { succession: 1 }); await f.create().updateBackup(f.backup); // NEW
    for (const name of await fs.readdir(f.verificationDirectory)) await fs.unlink(path.join(f.verificationDirectory, name)); // NEW
    let entered, release, exited, saved = false, settled = false; // NEW
    const writing = new Promise(resolve => { entered = resolve; }), unblock = new Promise(resolve => { release = resolve; }), workerExit = new Promise(resolve => { exited = resolve; }), save = f.verification.save; // NEW
    f.verification.save = async (key, value) => { entered(); await unblock; await save(key, value); saved = true; }; // NEW
    f.options.onTiming = sample => { if (sample.phase === 'verification-worker-exit') exited(sample); }; // NEW
    const store = f.create(), reading = store.read().finally(() => { settled = true; }); void reading.catch(() => {}); // NEW
    try { await writing; store.cancelVerification(); const exit = await workerExit; await new Promise(resolve => setImmediate(resolve)); assert.ok(exit.pendingProofWrites > 0); assert.equal(settled, false); assert.equal(saved, false); } finally { release(); } // CHANGE
    await assert.rejects(reading, { code: 'ABORT_ERR' }); assert.equal(saved, true); // CHANGE
}); // NEW

/** Workers inspect the owning project's audit fence without signing or rewriting any diagnostics. */ // NEW
test('recorded audit contradictions block worker reuse and preserve the accepted head', async t => { // NEW
    const f = await fixture(t); await f.create().updateBackup(f.backup); const before = await fs.readFile(f.headFile); // NEW
    await f.verification.save({ kind: 'community-proof-audit', scope: f.proofs.scope, authorizationHash: digest(canonical(f.backup.authorization)) }, { status: 'invalid', code: 'PROOF_CONTRADICTION', authorization: f.backup.authorization }); // NEW
    await assert.rejects(f.create().read(), { code: 'PROOF_CONTRADICTION' }); assert.deepEqual(await fs.readFile(f.headFile), before); // NEW
}); // NEW

/** A serialized view cannot manufacture the native graph grant used by accepted private channels. */ // NEW
test('only an independently verified native community view grants its exact retained graph', async t => { // NEW
    const f = await fixture(t), origin = f.create(), xml = (await origin.read()).xml; // NEW
    const canvas = { ...f.options.canvas, shareId: 'receiver', diagramId: 'receiver-diagram', folderPath: path.join(f.root, 'receiver') }; // NEW
    const receiver = createCurrentStateStore({ ...f.options, canvas, proofs: undefined, profile: path.join(f.root, 'receiver-private') }); await receiver.initialize(xml); // NEW
    const verified = await readCommunityProof(f.backup.communityProof, f.backup.entry, { repository: f.source }); // NEW
    await assert.rejects(receiver.retainProof(f.backup.communityProof, f.source, [{ proof: { ref: verified.ref, position: verified.position, role: verified.role }, entry: f.backup.entry }]), /verified|native|resolved/i); // NEW
    await assert.rejects(receiver.retainProof(f.backup.communityProof, f.source), { code: 'PROOF_SCOPE' }); // NEW
    const before = (await receiver.read()).sequence; await receiver.retainProof(f.backup.communityProof, f.source, [{ proof: verified, entry: f.backup.entry }]); // NEW
    assert.equal((await receiver.proofRepository.readRecord(f.backup.communityProof)).value.kind, 'community-evidence-selection'); assert.equal((await receiver.read()).sequence, before); // NEW
}); // NEW
