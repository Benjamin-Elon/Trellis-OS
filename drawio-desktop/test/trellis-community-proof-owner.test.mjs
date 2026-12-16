/** Exercise the pending contract inside an isolated test process before production activation. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import crypto from 'node:crypto'; // NEW

await import('../drawio/src/main/webapp/js/trellis-sync-contract.js'); // NEW
assert.equal(globalThis.TrellisSyncContract.garden, 6); assert.equal(globalThis.TrellisSyncContract.community, 3); // CHANGE: exercise activated defaults without a test contract override.
const { createCommunityCurrentState } = await import('../src/main/trellis-community-current-state.js'); // NEW
const { signRecord, digest, canonical, SYNC_PROTOCOL } = await import('../src/main/trellis-share-protocol.js'); // CHANGE
const { createCommunityCoordinator } = await import('../src/main/trellis-community-coordinator.js'); // NEW
const { writeAtomic, writeImmutable } = await import('../src/main/trellis-file-persistence.js'); // NEW
const { verifyCommunityFact } = await import('../src/main/trellis-community-proof-index.js'); // NEW
const { readCommunityProof } = await import('../src/main/trellis-community-proof-reader.js'); // NEW
const { applyBackupPolicy, prepareBackupPolicyEvidence } = await import('../src/main/trellis-backup-policy.js'); // NEW
const { createProofRepository } = await import('../src/main/trellis-proof-repository.js'); // NEW
const { storeProjectAuthority } = await import('../src/main/trellis-project-proof-authority.js'); // NEW

async function fixture(t, { secondDevice = false, referencedProject = true, displayImages } = {}) { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-community-proof-owner-')); // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-community-proof-owner-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const pair = crypto.generateKeyPairSync('ed25519'), keys = { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }, member = { deviceId: 'device', userId: 'user', publicKey: keys.publicKey }; // NEW
    const secondPair = crypto.generateKeyPairSync('ed25519'), secondKeys = { publicKey: secondPair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: secondPair.privateKey }, devices = [member, ...(secondDevice ? [{ deviceId: 'second', userId: 'user', publicKey: secondKeys.publicKey }] : [])]; // NEW
    const anchor = { shareId: 'garden', diagramId: 'diagram', genesisCoordinatorPublicKey: keys.publicKey }, authority = signRecord({ version: 1, kind: 'project-authority', shareId: 'garden', diagramId: 'diagram', deviceId: 'device', parent: { epoch: 'initial-device', sequence: 0, hash: '0'.repeat(64) }, checkpointId: '1'.repeat(64), membershipVersion: 1, members: devices, candidates: [] }, keys.privateKey); // CHANGE
    const projectSource = createProofRepository({ directory: path.join(root, 'project-origin'), scope: { kind: 'project', id: 'garden' }, writeImmutable }), coordination = referencedProject ? await storeProjectAuthority(projectSource, authority) : { authority, ancestry: [] }; // NEW
    const projectImages = displayImages ? await (await import('../src/main/trellis-project-images.js')).publicProjectImages(displayImages, projectSource) : null; // NEW
    const evidence = signRecord({ ...(projectImages ? { projectImages } : {}), schema: 3, kind: 'garden-evidence', descriptor: { shareId: 'garden', diagramId: 'diagram', membershipVersion: 1, coordinatorPublicKey: keys.publicKey }, revision: 1, coordination, members: [{ identityId: 'identity', userId: 'user', admin: true, devices }], binding: { communityId: 'community', generation: 'generation' }, name: 'Garden' }, keys.privateKey); // CHANGE
    const homeLocation = { kind: 'city', cityId: 'city', name: 'City', region: 'Region', country: 'Country' }; // NEW
    const command = (id, kind, data, clock, parents) => signRecord({ schema: 3, contractRevision: SYNC_PROTOCOL.contractRevision, id, communityId: 'community', authorDeviceId: 'device', actorIdentityId: 'identity', clock, parents, kind, data: { ...(['create', 'details'].includes(kind) ? { homeLocation } : {}), ...data } }, keys.privateKey); // CHANGE
    const genesis = command('genesis', 'create', { name: 'Community', description: '', evidence, anchor }, 1, []), genesisHash = digest(canonical(genesis)); // NEW
    const options = { communityId: 'community', genesisHash, coordinatorDeviceId: 'device', coordinatorPublicKey: keys.publicKey, deviceId: 'device', keys, directory: root, profile: path.join(root, 'private'), writeAtomic, writeImmutable, capabilities: { communities: true, handoff: true, takeover: true } }; // CHANGE
    if (referencedProject) { options.proofs = createProofRepository({ directory: path.join(root, '.trellis', 'proofs'), scope: { kind: 'community', id: 'community' }, writeImmutable, authorizeOrigin: async ({ ref }) => ref.scope.kind === 'project' && ref.scope.id === 'garden' }); await options.proofs.retain(coordination.ref, projectSource); } // NEW
    const create = () => createCommunityCurrentState(options), store = create(); await store.initialize(genesis); return { root, options, store, create, command, secondKeys, projectSource, entry: { id: 'community', genesis, genesisHash } }; // CHANGE
} // NEW

test('the existing community head signs compact collection roots and survives checkpoint restart', async t => { // NEW
    const f = await fixture(t), head = await f.store.proofHead(); // NEW
    const checkpoint = JSON.parse(await fs.readFile(path.join(f.root, 'current-v3', 'checkpoints', head.head.payload.checkpointId + '.json'), 'utf8')); // NEW
    assert.equal(checkpoint.payload.state.version, 1); assert.ok(checkpoint.payload.state.collections.evidence.root); assert.equal(checkpoint.payload.state.evidence, undefined); // NEW
    const before = await f.store.read(); await f.store.accept(f.command('details', 'details', { name: 'Changed', description: '' }, before.state.clock + 1, before.state.heads)); // NEW
    await f.store.checkpoint(); const restarted = f.create(), state = await restarted.read(); assert.equal(state.state.community.name, 'Changed'); // NEW
    const current = await restarted.proofHead(); assert.equal(current.head.payload.sequence, state.sequence); assert.equal(current.snapshot.value.payload.sequence, state.sequence); // NEW
    const page = await restarted.proofPage('gardens', { limit: 1 }); assert.equal(page.page.records[0].value.value.anchor.diagramId, 'diagram'); // NEW
}); // NEW

test('project evidence selections retain only authenticated paths under the existing accepted head', async t => { // NEW
    const f = await fixture(t), ref = await f.store.proofFacts({ members: ['identity', 'absent'], gardens: ['diagram'] }), manifest = await f.store.proofRepository.readRecord(ref); // NEW
    assert.equal(manifest.value.kind, 'community-evidence-selection'); assert.ok(manifest.dependencies.length > 0); // NEW
    const snapshot = await f.store.proofRepository.readRecord(manifest.value.snapshotRef); // NEW
    for (const request of manifest.value.requests) { // NEW
        const record = request.ref ? await f.store.proofRepository.readRecord(request.ref) : null, nodes = []; // NEW
        for (const node of request.nodes) nodes.push(JSON.parse((await f.store.proofRepository.readBytes(node)).toString('utf8'))); // NEW
        const result = verifyCommunityFact(snapshot.value.payload.state, { ...request, record, nodes }); // NEW
        assert.equal(result.status, request.key === 'absent' ? 'absent' : 'present'); // NEW
    } // NEW
    assert.ok(manifest.dependencies.every(dependency => dependency.kind !== 'image')); // NEW
}); // NEW

test('the receiver independently verifies only declared facts against the pinned genesis authority', async t => { // NEW
    const f = await fixture(t), ref = await f.store.proofFacts({ members: ['identity', 'absent'], gardens: ['diagram'] }); // NEW
    const selected = await readCommunityProof(ref, f.entry, { repository: f.store.proofRepository }); // NEW
    assert.equal(selected.has('members', 'identity'), true); assert.equal(selected.has('members', 'absent'), false); // NEW
    assert.equal(selected.require('gardens', 'diagram').anchor.shareId, 'garden'); // NEW
    assert.throws(() => selected.has('members', 'unloaded'), { code: 'PROOF_PENDING' }); // NEW
    await assert.rejects(readCommunityProof(ref, { ...f.entry, genesisHash: 'f'.repeat(64) }, { repository: f.store.proofRepository }), { code: 'INVALID_PROOF' }); // NEW
    const manifest = await f.store.proofRepository.readRecord(ref), unrelated = await f.store.proofRepository.putRecord({ unrelated: true }); // NEW
    const excessive = await f.store.proofRepository.putRecord(manifest.value, [...manifest.dependencies, unrelated]); // NEW
    await assert.rejects(readCommunityProof(excessive, f.entry, { repository: f.store.proofRepository }), { code: 'INVALID_PROOF' }); // NEW
}); // NEW

test('operation-specific exports include the current coordinator source witness without the full directory', async t => { // NEW
    const f = await fixture(t), ref = await f.store.exportEvidence({ shareId: 'garden', diagramId: 'diagram', identityIds: ['identity'] }); // NEW
    const selected = await readCommunityProof(ref, f.entry, { repository: f.store.proofRepository }); // NEW
    assert.equal(selected.require('gardenShares', 'garden'), 'diagram'); assert.equal(selected.candidate('device').deviceId, 'device'); // NEW
    assert.equal(selected.has('members', 'identity'), true); // NEW
    await assert.rejects(f.store.exportEvidence({ shareId: 'garden', diagramId: 'other' }), { code: 'PROOF_SCOPE' }); // NEW
}); // NEW

test('backup policy retains a compact reference and rejects missing prepared facts', async t => { // NEW
    const f = await fixture(t), keys = f.options.keys, ref = await f.store.exportEvidence({ shareId: 'garden', diagramId: 'diagram' }); // NEW
    const repository = createProofRepository({ directory: path.join(f.root, 'project-proofs'), scope: { kind: 'project', id: 'garden' }, writeImmutable, authorizeOrigin: async ({ ref }) => ref.scope.kind === 'community' && ref.scope.id === f.entry.id }); // NEW
    await repository.retain(ref, f.store.proofRepository); // NEW
    const users = JSON.stringify({ usersEnabled: true, users: [{ id: 'user', admin: true }] }).replaceAll('"', '&quot;'), xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + users + '"><mxCell parent="0"/></object></root></mxGraphModel>'; // NEW
    const canvas = { protocolVersion: 6, shareId: 'garden', diagramId: 'diagram', coordinatorDeviceId: 'device', coordinatorPublicKey: keys.publicKey, genesisCoordinatorPublicKey: keys.publicKey, members: [{ deviceId: 'device', userId: 'user', publicKey: keys.publicKey }] }; // NEW
    const previous = { xml, backupConsents: [], community: { binding: { communityId: 'community', generation: 'generation' } } }; // NEW
    const approval = signRecord({ version: 1, kind: 'backup-approval', shareId: 'garden', diagramId: 'diagram', deviceId: 'device', communityId: f.entry.id, generation: f.entry.genesisHash, bindingGeneration: 'generation', role: 'community-coordinator', enabled: true, revision: 1 }, keys.privateKey); // NEW
    const acceptance = signRecord({ version: 1, kind: 'backup-acceptance', revision: 1, approvalHash: digest(canonical(approval)), deviceId: 'device', enabled: true }, keys.privateKey), proposal = { kind: 'backup-policy', deviceId: 'device', backup: { approval, acceptance, entry: f.entry, communityProof: ref } }; // NEW
    assert.throws(() => applyBackupPolicy(previous, proposal, canvas), { code: 'PROOF_PENDING' }); // NEW
    const next = await repository.run(async () => { await prepareBackupPolicyEvidence(previous, proposal, repository); return applyBackupPolicy(previous, proposal, canvas); }); // NEW
    assert.equal(next.backupConsents[0].eligible, true); assert.deepEqual(next.backupConsents[0].communityProof, ref); // NEW
    assert.ok(Buffer.byteLength(canonical(next.backupConsents[0].communityProof)) < 512); // NEW
    assert.throws(() => applyBackupPolicy(previous, proposal, canvas), { code: 'PROOF_PENDING' }); // NEW: an earlier operation's verification cannot authorize a later operation.
}); // NEW

test('an interrupted compact head publication recovers the exact durable community decision', async t => { // NEW
    const f = await fixture(t); let failed = false; // NEW
    f.options.writeAtomic = async (filename, value, options) => { if (!failed && filename.endsWith(path.join('heads', 'device.json'))) { failed = true; throw Object.assign(new Error('interrupted head'), { code: 'EIO' }); } return writeAtomic(filename, value, options); }; // NEW
    const store = f.create(), before = await store.read(), command = f.command('interrupted', 'details', { name: 'Recovered', description: '' }, before.state.clock + 1, before.state.heads); // NEW
    await assert.rejects(store.accept(command), { code: 'EIO' }); // NEW
    assert.equal(JSON.parse(await fs.readFile(path.join(f.root, 'current-v3', 'heads', 'device.json'), 'utf8')).payload.sequence, 0); // NEW
    const receipt = await store.accept(command), current = await store.proofHead(); assert.equal(receipt.sequence, 1); assert.equal(current.head.payload.sequence, 1); // NEW
    assert.equal(current.snapshot.value.payload.state.metadata.community.name, 'Recovered'); assert.deepEqual(await store.accept(command), receipt); // NEW
}); // NEW

test('failed snapshot dependency publication never advances a compact head and retries without duplicate acceptance', async t => { // NEW
    const f = await fixture(t); let failed = false; // NEW
    f.options.writeImmutable = async (filename, value, options) => { if (!failed && typeof value === 'string' && value.includes('"kind":"community-state-proof"')) { failed = true; throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); } return writeImmutable(filename, value, options); }; // NEW
    f.options.proofs = createProofRepository({ directory: path.join(f.root, '.trellis/proofs'), scope: { kind: 'community', id: 'community' }, writeImmutable: f.options.writeImmutable, authorizeOrigin: async ({ ref }) => ref.scope.kind === 'project' && ref.scope.id === 'garden' }); // NEW
    const store = f.create(), before = await store.read(), command = f.command('dependency-retry', 'details', { name: 'Retried', description: '' }, before.state.clock + 1, before.state.heads); // NEW
    await assert.rejects(store.accept(command), { code: 'ENOSPC' }); // NEW
    const oldHead = JSON.parse(await fs.readFile(path.join(f.root, 'current-v3', 'heads', 'device.json'), 'utf8')); assert.equal(oldHead.payload.sequence, 0); // NEW
    assert.equal((await store.accept(command)).sequence, 1); assert.equal((await store.read()).sequence, 1); // NEW
    const selected = await store.proofHead(); assert.equal(selected.snapshot.value.payload.sequence, 1); assert.equal(selected.snapshot.value.payload.state.metadata.community.name, 'Retried'); // NEW
}); // NEW

test('compact handoff preserves request identity and verifies successor authority from the pinned genesis after restart', async t => { // NEW
    const f = await fixture(t, { secondDevice: true }), original = await f.store.read(), command = f.command('before-handoff', 'details', { name: 'Before handoff', description: '' }, original.state.clock + 1, original.state.heads); // NEW
    const receipt = await f.store.accept(command), secondOptions = { ...f.options, deviceId: 'second', keys: f.secondKeys, profile: path.join(f.root, 'second-private') }; // NEW
    const successor = createCommunityCurrentState(secondOptions); await successor.initialize(f.entry.genesis); // NEW
    const readiness = await successor.coordinatorReadiness(), position = await f.store.coordinationPosition(); // NEW
    const transition = signRecord({ version: 1, kind: 'coordinator-transition', shareId: 'community', diagramId: 'community', parent: readiness.payload.parent, checkpointId: position.checkpointId, successorDeviceId: 'second', successorPublicKey: f.secondKeys.publicKey, rank: 4, mode: 'planned', authorDeviceId: 'device', readiness }, f.options.keys.privateKey); // NEW
    await f.store.beginCoordinatorHandoff(transition); await successor.adoptCoordinator(transition); await f.store.adoptCoordinator(transition); // NEW
    const restarted = createCommunityCurrentState(secondOptions), after = await restarted.read(); assert.equal(after.sequence, receipt.sequence); // NEW
    assert.deepEqual(await restarted.accept(command), receipt); assert.deepEqual(await restarted.receipt(command.payload.id), receipt); // NEW
    const ref = await restarted.exportEvidence({ shareId: 'garden', diagramId: 'diagram' }); // CHANGE
    await assert.rejects(readCommunityProof(ref, f.entry, { repository: restarted.proofRepository, requiredEpochs: ['initial-device'], maximumSteps: 1 }), { code: 'PROOF_PENDING' }); // NEW
    const resumed = createCommunityCurrentState(secondOptions), selected = await readCommunityProof(ref, f.entry, { repository: resumed.proofRepository, requiredEpochs: ['initial-device'], maximumSteps: 1 }); // NEW
    assert.equal(selected.role.deviceId, 'second'); assert.equal(selected.role.parents[0].epoch, 'initial-device'); // NEW
    assert.equal(selected.role.parents[0].sequence, receipt.sequence); assert.equal(selected.role.parents[0].hash, receipt.hash); // NEW
    const privatePosition = JSON.parse(await fs.readFile(path.join(secondOptions.profile, 'community-coordinator-positions', 'community.json'), 'utf8')); // NEW
    assert.equal(privatePosition.payload.ancestry, undefined); assert.equal(privatePosition.payload.ancestryRef.kind, 'record'); // NEW
    const manifest = await restarted.proofRepository.readRecord(ref); assert.equal(manifest.value.ancestryRef.kind, 'record'); assert.ok(!JSON.stringify(manifest.value).includes('parentEvidence"')); // NEW
}); // NEW

test('compact competing epochs retain losing signed commands as idempotent reviews and reconcile after restart', async t => { // NEW
    const f = await fixture(t, { secondDevice: true }), secondOptions = { ...f.options, deviceId: 'second', keys: f.secondKeys, profile: path.join(f.root, 'second-private') }, losing = createCommunityCurrentState(secondOptions); // NEW
    await losing.initialize(f.entry.genesis); // NEW
    async function takeover(store, deviceId, keys) { // NEW
        const readiness = await store.coordinatorReadiness(), position = await store.coordinationPosition({ candidateIds: [deviceId] }); // NEW
        return signRecord({ version: 1, kind: 'coordinator-transition', shareId: 'community', diagramId: 'community', parent: readiness.payload.parent, checkpointId: position.checkpointId, successorDeviceId: deviceId, successorPublicKey: keys.publicKey, rank: 4, mode: 'takeover', authorDeviceId: deviceId, readiness, parentEvidenceRef: position.communityProofRef }, keys.privateKey); // NEW
    } // NEW
    const winner = await takeover(f.store, 'device', f.options.keys), loser = await takeover(losing, 'second', f.secondKeys); // NEW
    await f.store.adoptCoordinator(winner); await losing.adoptCoordinator(loser); // NEW
    const before = await losing.read(), original = f.command('losing-command', 'details', { name: 'Losing name', description: '' }, before.state.clock + 1, before.state.heads); // NEW
    await losing.accept(original); const outcome = await f.store.processReconciliation(loser, { remaining: 32 }); // NEW
    assert.equal(outcome.conflicts.length, 1); assert.equal((await f.store.read()).state.community.name, 'Community'); // NEW
    const review = (await f.store.read()).state.reviews[0]; assert.deepEqual(review.command, original); // NEW
    assert.equal((await f.store.processReconciliation(loser, { remaining: 32 })).conflicts.length, 0); // NEW
    const restarted = createCommunityCurrentState(secondOptions); await restarted.initialize(f.entry.genesis); // NEW
    assert.equal((await restarted.reconcileCoordinator(winner)).adopted, true); assert.deepEqual((await restarted.read()).state.reviews[0].command, original); // NEW
    const branches = await fs.readdir(path.join(secondOptions.profile, 'community-branches', 'community')); assert.ok(branches.length > 0); // NEW
    const decision = JSON.parse(await fs.readFile(path.join(f.root, 'current-v3', 'epochs', 'epoch-' + digest(canonical(winner)), 'decisions', '000000000001.json'), 'utf8')); // NEW
    assert.equal(decision.payload.record.payload.data.source.proof.kind, 'record'); // NEW
}); // NEW

test('the real directory coordinator uses current paths and preserves unsupported registrations without blocking current ones', async t => { // NEW
    const f = await fixture(t), oldGenesis = signRecord({ ...f.entry.genesis.payload, communityId: 'unsupported', contractRevision: 0 }, f.options.keys.privateKey), old = { id: 'unsupported', genesis: oldGenesis, genesisHash: digest(canonical(oldGenesis)) }; // NEW
    const registryFile = path.join(f.options.profile, 'community-coordinators.json'); // NEW
    await writeAtomic(registryFile, JSON.stringify(signRecord({ kind: 'community-coordinator-registry', deviceId: 'device', entries: [old] }, f.options.keys.privateKey))); // NEW
    const coordinator = createCommunityCoordinator({ profile: f.options.profile, dataRoot: path.join(f.root, 'coordinator-data'), deviceId: () => 'device', keys: () => f.options.keys, writeAtomic, writeImmutable, capabilities: f.options.capabilities, projectProofSource: shareId => shareId === 'garden' ? f.projectSource : null }); // CHANGE
    const current = await coordinator.current({ entry: f.entry, operation: 'read' }); assert.equal(current.state.community.id, 'community'); // NEW
    const proof = await coordinator.current({ entry: f.entry, operation: 'proof', selection: { shareId: 'garden', diagramId: 'diagram' } }); // NEW
    assert.equal((await coordinator.readProof(f.entry, proof)).garden('garden', 'diagram').anchor.diagramId, 'diagram'); // NEW
    const errors = await coordinator.refresh(); assert.ok(errors.some(error => error.communityId === old.id && error.code === 'SYNC_CONTRACT_UNSUPPORTED')); // NEW
    await assert.rejects(coordinator.current({ entry: old, operation: 'read' }), { code: 'SYNC_CONTRACT_UNSUPPORTED' }); // NEW
    const saved = JSON.parse(await fs.readFile(registryFile, 'utf8')); assert.equal(saved.payload.entries.length, 2); assert.deepEqual(saved.payload.entries[0], old); // NEW
    await fs.stat(path.join(f.root, 'coordinator-data', 'community', 'current-v3', 'heads', 'device.json')); // NEW
}); // NEW

test('referenced project authority follows only required origins through real community publication and a receiving project replica', async t => { // NEW
    const f = await fixture(t, { referencedProject: true }), coordinator = createCommunityCoordinator({ profile: f.options.profile, dataRoot: path.join(f.root, 'coordinator-data'), deviceId: () => 'device', keys: () => f.options.keys, writeAtomic, writeImmutable, capabilities: f.options.capabilities, projectProofSource: shareId => shareId === 'garden' ? f.projectSource : null }); // NEW
    const proof = await coordinator.current({ entry: f.entry, operation: 'proof', selection: { shareId: 'garden', diagramId: 'diagram' } }), selected = await coordinator.readProof(f.entry, proof); // NEW
    assert.equal(selected.candidate('device').deviceId, 'device'); assert.equal(selected.requiredOrigins.length, 1); // NEW
    const unrelated = await f.projectSource.putRecord({ privateUnrelatedSource: true }); // NEW
    const receiving = createProofRepository({ directory: path.join(f.root, 'receiving'), scope: { kind: 'project', id: 'receiver' }, writeImmutable, authorizeOrigin: async ({ ref, purpose }) => purpose === 'read' || ref.scope.kind === 'community' }); // NEW
    await assert.rejects(coordinator.retainProof(f.entry, proof, { retainProof: (ref, source) => receiving.retain(ref, source) }), { code: 'PROOF_SCOPE' }); // CHANGE: a declared foreign dependency alone grants no access.
    const allowed = new Set(selected.requiredOrigins.map(ref => canonical(ref.scope))); // NEW
    await coordinator.retainProof(f.entry, proof, { retainProof: (ref, source) => receiving.retain(ref, source, { authorizeDependency: dependency => allowed.has(canonical(dependency.scope)) && ['record', 'index'].includes(dependency.kind) }) }); // CHANGE
    const verified = await readCommunityProof(proof, f.entry, { repository: receiving }); assert.equal(verified.candidate('device').deviceId, 'device'); // NEW
    await assert.rejects(receiving.readRecord(unrelated), { code: 'PROOF_PENDING' }); // NEW
}); // NEW

/** Exercise the real owner/controller path, rather than calling the generic signer directly. */ // NEW
test('directory owner records fresh live authorization and audits missing original sources as pending', async t => { // NEW
    const f = await fixture(t, { referencedProject: true }), dataRoot = path.join(f.root, 'live-directory'), coordinator = createCommunityCoordinator({ profile: f.options.profile, dataRoot, deviceId: () => 'device', keys: () => f.options.keys, writeAtomic, writeImmutable, capabilities: f.options.capabilities, projectProofSource: shareId => shareId === 'garden' ? f.projectSource : null }); // NEW
    const selection = { shareId: 'garden', diagramId: 'diagram', identityIds: ['identity'] }, result = await coordinator.current({ entry: f.entry, operation: 'authorizedProof', selection }); // NEW
    assert.equal(result.status, 'live-trusted'); assert.deepEqual(result.authorization.response.payload.summary.proof, result.proof); assert.equal(result.authorization.response.payload.requesterDeviceId, 'device'); // NEW
    const audit = await coordinator.current({ entry: f.entry, operation: 'auditProof', selection, authorization: result.authorization }); assert.equal(audit.status, 'independently-verified'); // NEW
    const repository = await coordinator.proofRepositoryFor(f.entry), manifest = await repository.readRecord(result.proof), missing = manifest.value.snapshotRef, filename = path.join(dataRoot, 'community', '.trellis', 'proofs', missing.scope.kind, missing.scope.id, missing.kind, missing.hash + '.json'), bytes = await fs.readFile(filename); await fs.unlink(filename); // NEW
    const pending = await coordinator.current({ entry: f.entry, operation: 'auditProof', selection, authorization: result.authorization }); assert.equal(pending.status, 'pending'); // NEW
    await fs.writeFile(filename, bytes); assert.equal((await coordinator.current({ entry: f.entry, operation: 'auditProof', selection, authorization: result.authorization })).status, 'independently-verified'); // NEW
    await fs.writeFile(filename, '{}'); const invalid = await coordinator.current({ entry: f.entry, operation: 'auditProof', selection, authorization: result.authorization }); assert.equal(invalid.status, 'invalid'); // NEW
    await fs.writeFile(filename, bytes); await assert.rejects(coordinator.readProof(f.entry, result.proof, { authorization: result.authorization }), { code: 'PROOF_CONTRADICTION' }); // NEW: restored bytes do not silently clear a recorded audit contradiction.
    assert.deepEqual((await coordinator.current({ entry: f.entry, operation: 'snapshot' })).state.community.name, 'Community'); assert.deepEqual(result.authorization.sources, [result.proof]); // CHANGE: accepted records and original audit sources remain intact.
}); // NEW

/** Missing images use the same publication/retry channel without becoming required authorization dependencies. */ // NEW
test('community display assets require current membership and arrive on demand without blocking proof reads', async t => { // NEW
    const fixtures = (await import('./helpers/project-images.cjs')).default, f = await fixture(t, { referencedProject: true, displayImages: { version: 1, full: fixtures.fullImage, thumbnail: fixtures.thumbnailImage } }); let sourceAvailable = false, elapsed = 0; const announcements = []; // CHANGE
    const coordinator = createCommunityCoordinator({ profile: f.options.profile, dataRoot: path.join(f.root, 'asset-directory'), monotonic: () => elapsed, announceFiles: async (_, files) => announcements.push(...files), deviceId: () => 'device', keys: () => f.options.keys, writeAtomic, writeImmutable, capabilities: f.options.capabilities, projectProofSource: shareId => sourceAvailable && shareId === 'garden' ? f.projectSource : null }); // NEW
    await coordinator.stageRegistration(f.entry, f.projectSource); const photo = f.entry.genesis.payload.data.evidence.payload.projectImages.full, input = { entry: f.entry, operation: 'image', identityId: 'identity', diagramId: 'diagram', slot: 'full', ref: photo.ref }; // NEW
    await assert.rejects(coordinator.current({ ...input, identityId: 'outsider' }), { code: 'PROOF_SCOPE' }); // NEW
    assert.equal((await coordinator.current(input)).pending, true); const proof = await coordinator.current({ entry: f.entry, operation: 'proof', selection: { shareId: 'garden' } }); assert.equal((await coordinator.readProof(f.entry, proof)).garden('garden').anchor.diagramId, 'diagram'); // NEW
    const requestFile = path.join(f.root, 'asset-directory', 'community', 'current-v3', 'asset-requests', 'device.json');
    const firstRequest = await fs.readFile(requestFile, 'utf8');
    announcements.length = 0;
    elapsed = 400;
    assert.equal((await coordinator.current(input)).pending, true);
    assert.equal(await fs.readFile(requestFile, 'utf8'), firstRequest);
    assert.equal(announcements.includes(requestFile), false);
    await assert.rejects(coordinator.current({ ...input, identityId: 'outsider' }), { code: 'PROOF_SCOPE' });
    elapsed = 10001;
    assert.equal((await coordinator.current(input)).pending, true);
    assert.notEqual(JSON.parse(await fs.readFile(requestFile, 'utf8')).payload.images[0].nonce, JSON.parse(firstRequest).payload.images[0].nonce);
    assert.equal(announcements.includes(requestFile), true);
    sourceAvailable = true; await coordinator.refresh(); const delivered = await coordinator.current(input); assert.equal(delivered.dataUrl, fixtures.fullImage.dataUrl); // NEW
    const request = JSON.parse(await fs.readFile(requestFile, 'utf8')); request.payload.images[0].nonce = 'fresh-retry'; await writeAtomic(requestFile, canonical(signRecord(request.payload, f.options.keys.privateKey))); // NEW
    announcements.length = 0; await coordinator.refresh(); assert.ok(announcements.some(filename => filename.endsWith(photo.ref.hash + '.bin'))); // CHANGE: authorized retries reannounce bytes already retained before the latest request.
    announcements.length = 0; await coordinator.refresh(); assert.equal(announcements.some(filename => filename.endsWith(photo.ref.hash + '.bin')), false); // NEW: handled requests never trigger ongoing media I/O.
    await assert.rejects(coordinator.current({ ...input, ref: { ...photo.ref, hash: 'a'.repeat(64) } }), { code: 'PROOF_SCOPE' }); // NEW
}); // NEW

/** Directory rendering consumes summary pages and point detail reads, without expanding an authorization proof into a directory. */ // NEW
test('global browse joins authenticated community summaries with catalog metadata and fetches only the selected project details', async t => { // NEW
    const f = await fixture(t, { referencedProject: true }), coordinator = createCommunityCoordinator({ profile: f.options.profile, dataRoot: path.join(f.root, 'browse-directory'), deviceId: () => 'device', keys: () => f.options.keys, writeAtomic, writeImmutable, capabilities: f.options.capabilities, projectProofSource: shareId => shareId === 'garden' ? f.projectSource : null }), { DatabaseSync } = await import('node:sqlite'), { createGardenCommunityService } = await import('../src/main/trellis-garden-community-service.js'); // NEW
    const session = { identityId: 'identity', generation: 1 }, details = [], library = { verifiedRecords: async (_identity, directory) => directory.endsWith('community-registrations') ? [{ payload: { kind: 'community-registration', entry: f.entry } }] : [], directoryMetadata: async () => ({ rows: [{ diagramId: 'diagram', shareId: 'garden', name: 'Garden', classification: 'shared', moduleCities: [] }] }), list: async input => { details.push(input.diagramIds); return { gardens: [{ diagramId: 'diagram', shareId: 'garden', name: 'Garden', available: true }], errors: [] }; }, getReferenceCity: async () => null }; // NEW
    const service = createGardenCommunityService({ Database: DatabaseSync, identities: { session: () => session, requireSession: async () => {}, identityRoot: () => path.join(f.root, 'identity'), metadataRoot: () => path.join(f.root, 'identity', 'metadata'), transport: async () => ({ communities: coordinator, memberConnections: () => ({ available: false }) }) }, library, capabilities: f.options.capabilities }); // NEW
    let page; try { page = await service.browse({ view: 'all', search: 'garden' }); } finally { service.close(); } assert.equal(page.status, 'ready'); assert.equal(page.total, 1); assert.equal(page.gardens.length, 1); assert.deepEqual(details, [['diagram']]); assert.equal(page.gardens[0].available, true); assert.equal(page.communities[0].gardenCount, 1); assert.equal(page.gardens[0].coordination, undefined); assert.equal(page.gardens[0].members, undefined); // NEW
}); // NEW

test('repeated owner reads retain native role handles after leaving the scoped verifier', async t => { // NEW
    const f = await fixture(t), { communityDevices } = await import('../src/main/trellis-coordinator-policy.js'); // NEW
    for (let i = 0; i < 2; i++) { const selected = await f.store.read(); assert.equal(communityDevices(selected.state)[0].deviceId, 'device'); assert.throws(() => communityDevices(structuredClone(selected.state)), { code: 'PROOF_PENDING' }); } // NEW
}); // NEW

/** A valid live summary may defer non-role sources; it cannot manufacture project permission handles. */ // NEW
test('live directory facts defer unrelated source verification and keep original evidence pending for audit', async t => { // NEW
    const f = await fixture(t), { createCommunityProofIndex } = await import('../src/main/trellis-community-proof-index.js'), { readProjectAuthority } = await import('../src/main/trellis-project-proof-authority.js'), { createProofAuthority, signProofSummary } = await import('../src/main/trellis-proof-authority.js'), { verifyGardenEvidence } = await import('../src/main/trellis-community-protocol.js'); // NEW
    const repository = createProofRepository({ directory: f.store.proofRepository.directory, scope: { kind: 'community', id: 'community' }, writeImmutable, authorizeOrigin: async ({ ref }) => ref.scope.kind === 'project' && ['garden', 'second-garden'].includes(ref.scope.id) }); // NEW
    const origin = createProofRepository({ directory: path.join(f.root, 'second-origin'), scope: { kind: 'project', id: 'second-garden' }, writeImmutable }), anchor = { shareId: 'second-garden', diagramId: 'second-diagram', genesisCoordinatorPublicKey: f.options.keys.publicKey }; // NEW
    const original = f.entry.genesis.payload.data.evidence, firstAuthority = (await f.projectSource.readRecord((await f.projectSource.readRecord(original.payload.coordination.ref)).value.authorityRef)).value; // NEW
    const authority = signRecord({ ...firstAuthority.payload, shareId: anchor.shareId, diagramId: anchor.diagramId }, f.options.keys.privateKey), coordination = await storeProjectAuthority(origin, authority); await readProjectAuthority(coordination, anchor, { repository: origin }); // NEW
    const evidence = signRecord({ ...original.payload, descriptor: { ...original.payload.descriptor, shareId: anchor.shareId, diagramId: anchor.diagramId }, coordination, members: [], binding: { communityId: 'community', generation: 'second-binding' } }, f.options.keys.privateKey); // NEW
    const state = (await f.store.read()).state; state.gardens.push({ anchor, bindingGeneration: 'second-binding', order: 1 }); state.evidence.set(anchor.shareId, evidence); // NEW
    const index = createCommunityProofIndex(repository), compact = await index.capture(state), prior = await f.store.proofHead(), snapshot = signRecord({ ...prior.snapshot.value.payload, state: compact }, f.options.keys.privateKey), snapshotRef = await repository.putRecord(snapshot); // NEW
    const head = signRecord({ ...prior.head.payload, proofRef: snapshotRef }, f.options.keys.privateKey), chosen = await index.select(compact, { gardenShares: ['garden', anchor.shareId], gardens: ['diagram', anchor.diagramId], evidence: ['garden', anchor.shareId], members: ['identity'], administrators: ['identity'], coordinatorCandidates: ['device'] }); // NEW
    const dependencies = new Map([[canonical(snapshotRef), snapshotRef], [canonical(original.payload.coordination.ref), original.payload.coordination.ref], [canonical(coordination.ref), coordination.ref]]), requests = []; // NEW
    for (const fact of chosen.facts) { const nodes = []; for (const node of fact.nodes) { const ref = await repository.own.describe('index', digest(canonical(node))); nodes.push(ref); dependencies.set(canonical(ref), ref); } if (fact.ref) dependencies.set(canonical(fact.ref), fact.ref); requests.push({ field: fact.field, key: fact.key, ref: fact.ref, nodes }); } // NEW
    const ref = await repository.putRecord({ version: 1, kind: 'community-evidence-selection', genesisHash: f.entry.genesisHash, head, snapshotRef, requests }, [...dependencies.values()]), position = { epoch: head.payload.epoch, sequence: head.payload.sequence, hash: head.payload.hash }, intent = { selection: { diagramIds: [anchor.diagramId] } }; // NEW
    const role = async () => (await readCommunityProof(ref, f.entry, { repository, roleOnly: true })).role; // NEW
    const authorizer = createProofAuthority({ scope: repository.scope, requesterDeviceId: 'requester', verifyRole: role, readPosition: async () => position, readEvidenceRoot: async () => ref, verifySources: async () => { await readCommunityProof(ref, f.entry, { repository }); return { summary: { proof: ref } }; } }); // NEW
    const result = await authorizer.authorize({ operation: 'community-facts', intent, fetchSummary: request => signProofSummary(request, { scope: repository.scope, deviceId: 'device', keys: f.options.keys, verifyRole: role, readPosition: async () => position, summarize: async () => ({ evidenceRoot: ref, sources: [ref], summary: { proof: ref } }) }) }); // NEW
    assert.equal(result.status, 'live-trusted'); const authorization = { ...result.authorization, intent }; // NEW
    const selected = await readCommunityProof(ref, f.entry, { repository, authorization }); assert.equal(selected.garden(anchor.shareId).anchor.diagramId, anchor.diagramId); // NEW
    assert.throws(() => verifyGardenEvidence(selected.require('evidence', anchor.shareId), anchor), { code: 'PROOF_PENDING' }); // NEW: directory authority never supplies garden editing authority.
    assert.equal((await authorizer.audit(authorization)).status, 'pending'); assert.deepEqual(authorization.sources, [ref]); // NEW
    await repository.retain(coordination.ref, origin); assert.equal((await authorizer.audit(authorization)).status, 'independently-verified'); // NEW
    await assert.rejects(readCommunityProof(ref, f.entry, { repository, authorization: { ...authorization, intent: { selection: {} } } }), { code: 'INVALID_PROOF' }); // NEW
}); // NEW

/** Status reads have a separate immutable boundary from coordinator heartbeat and replication work. */ // NEW
test('backup metadata pages remain readable while community maintenance is blocked', { timeout: 20000 }, async t => { // NEW
    const f = await fixture(t); let block = false, entered, release, timer; const waiting = new Promise(resolve => { entered = resolve; }), gate = new Promise(resolve => { release = resolve; }); // NEW
    const coordinator = createCommunityCoordinator({ profile: f.options.profile, dataRoot: path.join(f.root, 'backup-pages'), deviceId: () => 'device', keys: () => f.options.keys, writeImmutable, writeAtomic: async (file, value, options) => { if (block && file.endsWith('availability.json')) { entered(); await gate; } return writeAtomic(file, value, options); }, capabilities: f.options.capabilities, projectProofSource: shareId => shareId === 'garden' ? f.projectSource : null }); // NEW
    await coordinator.current({ entry: f.entry, operation: 'snapshot' }); block = true; const maintenance = coordinator.refresh(); // NEW
    try { await waiting; const page = await Promise.race([coordinator.current({ entry: f.entry, operation: 'collectionPage', field: 'backupOffers', identityId: 'identity' }), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Backup status was queued behind unrelated maintenance.')), 5000); })]); assert.equal(page.member, true); assert.deepEqual(page.page.records, []); } // NEW
    finally { clearTimeout(timer); release(); await maintenance; coordinator.cancel(); } // NEW
}); // NEW

/** A stable signed acknowledgement must remain discoverable without another document edit. */ // NEW
test('backup consent retries publish exact paths without rewriting unchanged status', async t => { // NEW
    const f = await fixture(t), writes = [], announced = [], coordinator = createCommunityCoordinator({ profile: f.options.profile, dataRoot: path.join(f.root, 'consent-publication'), deviceId: () => 'device', keys: () => f.options.keys, writeImmutable, writeAtomic: async (file, value, options) => { if (file.includes('backup-consents')) writes.push(file); return writeAtomic(file, value, options); }, announceFiles: async (_, files) => announced.push(...files), capabilities: { ...f.options.capabilities, backup: true }, projectProofSource: shareId => shareId === 'garden' ? f.projectSource : null }); // NEW
    const approval = signRecord({ version: 1, kind: 'backup-approval', shareId: 'garden', diagramId: 'diagram', deviceId: 'device', communityId: f.entry.id, generation: f.entry.genesisHash, role: 'community-coordinator', enabled: true }, f.options.keys.privateKey), input = { entry: f.entry, operation: 'backupConsent', approval, enabled: true }; // NEW
    const first = await coordinator.current(input); assert.equal(writes.length, 2); writes.length = 0; announced.length = 0; // NEW
    const retry = await coordinator.current(input); assert.deepEqual(retry.consent, first.consent); assert.deepEqual(writes, []); assert.ok(announced.some(file => file.includes('current-v3') && file.endsWith(digest(canonical(approval)) + '.json'))); // NEW
    const withdrawn = await coordinator.current({ ...input, enabled: false }); assert.equal(withdrawn.consent.payload.revision, first.consent.payload.revision + 1); assert.equal(writes.length, 2); coordinator.cancel(); // NEW
}); // NEW

/** Routing pages carry hashes and device hints; exact source facts alone authorize a delivery. */ // NEW
test('indexed device routes resolve exact source witnesses and prove absent devices without display assets', async t => { // NEW
    const f = await fixture(t, { secondDevice: true }), { communityFactsFromSelected } = await import('../src/main/trellis-community-facts.js'); // NEW
    const page = await f.store.proofPage('transportDevices', { limit: 1 }); assert.equal(page.page.records.length, 1); assert.ok(page.page.next); // NEW
    const next = await f.store.proofPage('transportDevices', { cursor: page.page.next, limit: 1 }); assert.equal(next.page.records.length, 1); assert.equal(next.page.next, null); // NEW
    const ref = await f.store.exportEvidence({ deviceIds: ['second', 'missing'] }), selected = await readCommunityProof(ref, f.entry, { repository: f.store.proofRepository }), facts = communityFactsFromSelected(selected, f.entry); // NEW
    assert.equal(facts.device('second').identityId, 'identity'); assert.equal(facts.member('identity'), true); assert.equal(facts.device('missing'), null); // NEW
    const retained = await f.store.proofRepository.readRecord(ref); assert.ok(retained.dependencies.every(dependency => dependency.kind !== 'image')); // NEW
    assert.throws(() => facts.device('unloaded'), { code: 'PROOF_PENDING' }); // NEW
    const snapshot = (await f.store.proofHead()).snapshot.value.payload.state, index = (await import('../src/main/trellis-community-proof-index.js')).createCommunityProofIndex(f.store.proofRepository), fact = await index.fact(snapshot, 'transportDevices', 'second'); // NEW
    fact.record.value.value.publicKey = 'forged'; assert.throws(() => verifyCommunityFact(snapshot, fact), { code: 'INVALID_PROOF' }); // NEW
}); // NEW
