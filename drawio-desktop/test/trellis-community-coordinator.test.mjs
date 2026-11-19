/** Device-only coordination exercises signed streams independently of a personal session or retained journal. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import crypto from 'node:crypto'; // NEW
import { signRecord } from '../src/main/trellis-share-protocol.js'; // NEW
import { communityHash } from '../src/main/trellis-community-protocol.js'; // NEW
import { createCommunityCoordinator } from '../src/main/trellis-community-coordinator.js'; // NEW
import { writeAtomic, writeImmutable } from '../src/main/trellis-syncthing-service.js'; // NEW
import { verifyCommunityEvidence } from '../src/main/trellis-community-current-state.js'; // CHANGE
import { applyCommunityProjectCommand } from '../src/main/trellis-community-project.js'; // CHANGE
import { applyBackupPolicy } from '../src/main/trellis-backup-policy.js'; // CHANGE
import { coordinatorCandidates } from '../src/main/trellis-coordinator-policy.js'; // CHANGE

async function fixture(t, deviceIds = ['alice', 'bob']) { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-community-devices-')); // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-community-devices-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const devices = deviceIds.map(deviceId => { const pair = crypto.generateKeyPairSync('ed25519'); return { deviceId, userId: deviceId + '-user', identityId: deviceId + '-identity', keys: { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey } }; }); // CHANGE
    const [alice, bob] = devices, members = devices.map(d => ({ deviceId: d.deviceId, userId: d.userId, publicKey: d.keys.publicKey })); // NEW
    const authority = signRecord({ version: 1, kind: 'project-authority', shareId: 'garden', diagramId: 'diagram', deviceId: alice.deviceId, parent: { epoch: 'initial-' + alice.deviceId, sequence: 0, hash: '0'.repeat(64) }, checkpointId: '1'.repeat(64), membershipVersion: 1, members, candidates: [] }, alice.keys.privateKey); // CHANGE
    const anchor = { shareId: 'garden', diagramId: 'diagram', genesisCoordinatorPublicKey: alice.keys.publicKey }; // NEW
    const proof = signRecord({ schema: 2, kind: 'garden-evidence', descriptor: { shareId: 'garden', diagramId: 'diagram', membershipVersion: 1, coordinatorPublicKey: alice.keys.publicKey }, revision: 1, coordination: { authority, ancestry: [] }, members: devices.map((d, i) => ({ identityId: d.identityId, userId: d.userId, admin: true, devices: [members[i]] })), binding: { communityId: 'community', generation: 'generation' }, name: 'Garden' }, alice.keys.privateKey); // CHANGE
    const record = (device, id, kind, data, state) => signRecord({ schema: 2, contractRevision: 2, id, communityId: 'community', authorDeviceId: device.deviceId, actorIdentityId: device.identityId, clock: state ? state.clock + 1 : 1, parents: state?.heads || [], kind, data }, device.keys.privateKey); // NEW
    const genesis = record(alice, 'genesis', 'create', { name: 'Community', description: '', evidence: proof, anchor }), entry = { id: 'community', genesis, genesisHash: communityHash(genesis) }; // NEW
    const create = (device, extra = {}) => createCommunityCoordinator({ profile: path.join(root, device.deviceId), dataRoot: path.join(root, 'transport'), deviceId: () => device.deviceId, keys: () => device.keys, writeAtomic, writeImmutable, capabilities: { communities: true }, ...extra }); // NEW
    const owner = create(alice), peer = create(bob); await owner.current({ entry, operation: 'read' }); await peer.current({ entry, operation: 'read' }); // NEW
    const read = coordinator => coordinator.current({ entry, operation: 'read' }); // NEW
    async function submit(command, coordinator = peer, processor = owner) { // NEW
        let complete = false; const pending = coordinator.current({ entry, operation: 'submit', record: command }); pending.finally(() => { complete = true; }).catch(() => {}); // NEW
        const deadline = performance.now() + 3000; // NEW
        while (!complete && performance.now() < deadline) { await processor.refresh(); await new Promise(resolve => setTimeout(resolve, 10)); } // NEW
        if (!complete) coordinator.cancel(); return pending; // NEW
    } // NEW
    return { root, alice, bob, carol: devices[2], proof, entry, create, record, owner, peer, read, submit }; // CHANGE
} // NEW
test('remote community decisions survive restart and retry through device streams without personal credentials', async t => { // NEW
    const f = await fixture(t), before = await f.read(f.peer); // NEW
    const record = f.record(f.bob, 'description', 'garden-description', { diagramId: 'diagram', description: 'From another device' }, before.state); // NEW
    const receipt = await f.submit(record); assert.equal(receipt.sequence, 1); assert.equal((await f.read(f.owner)).state.gardens[0].description, 'From another device'); // NEW
    const restarted = f.create(f.bob); assert.deepEqual(await f.submit(record, restarted), receipt); assert.equal((await f.read(f.owner)).sequence, 1); // NEW
    const changed = f.record(f.bob, 'description', 'garden-description', { diagramId: 'diagram', description: 'ID collision' }, before.state); // NEW
    await assert.rejects(f.submit(changed, restarted), /reused/); // NEW
}); // NEW
test('remote stale bases and revoked community authority produce terminal outcomes without blocking other streams', async t => { // NEW
    const f = await fixture(t), before = await f.read(f.peer); // NEW
    const unauthorized = f.record(f.bob, 'unauthorized', 'details', { name: 'Stolen', description: '' }, before.state); // NEW
    await assert.rejects(f.submit(unauthorized), /administrator/); // NEW
    const accepted = f.record(f.alice, 'owner-edit', 'details', { name: 'Current', description: '' }, before.state); await f.owner.current({ entry: f.entry, operation: 'submit', record: accepted }); // NEW
    const stale = f.record(f.bob, 'stale', 'garden-description', { diagramId: 'diagram', description: 'Stale' }, before.state); // NEW
    await assert.rejects(f.submit(stale), /changed while/); // NEW
    const now = await f.read(f.peer), valid = f.record(f.bob, 'valid', 'garden-description', { diagramId: 'diagram', description: 'Current base' }, now.state); // NEW
    assert.equal((await f.submit(valid)).sequence, 2); assert.deepEqual((await f.read(f.owner)).diagnostics, []); // NEW
}); // NEW
test('community registration remains pinned and ordinary device refresh never reads retained journal files', async t => { // NEW
    const f = await fixture(t), directory = path.join(f.root, 'transport/community/records'); await fs.mkdir(directory, { recursive: true }); await fs.writeFile(path.join(directory, 'invalid.json'), '{'); // NEW
    assert.deepEqual(await f.owner.refresh(), []); assert.equal((await f.read(f.owner)).sequence, 0); // NEW
    const forged = structuredClone(f.entry); forged.genesis.payload.data.name = 'Other'; forged.genesisHash = communityHash(forged.genesis); // NEW
    await assert.rejects(f.owner.current({ entry: forged, operation: 'read' }), /Create a community|trust anchor/); // NEW
    f.owner.cancel(); assert.deepEqual(await f.owner.refresh(), []); assert.equal((await f.read(f.owner)).state.community.name, 'Community'); // NEW
}); // NEW
test('device evidence refresh continues after the creator loses personal community membership', async t => { // NEW
    const f = await fixture(t); // NEW
    const proof = revision => signRecord({ ...f.proof.payload, revision, members: f.proof.payload.members.filter(member => member.identityId !== f.alice.identityId) }, f.alice.keys.privateKey); // NEW
    for (const revision of [2, 3]) { // NEW
        await f.owner.current({ entry: f.entry, operation: 'evidence', proof: proof(revision) }); // NEW
        const refreshed = await f.read(f.owner); assert.equal(refreshed.state.evidence.get('garden').payload.revision, revision); // NEW
        assert.deepEqual(refreshed.state.administrators, [f.bob.identityId]); // NEW
    } // NEW
}); // NEW
test('accepted administrator replacement hands directory authority to the eligible device and verifies portable ancestry', async t => { // CHANGE
    const f = await fixture(t), capabilities = { communities: true, handoff: true, takeover: true }, owner = f.create(f.alice, { capabilities }), successor = f.create(f.bob, { capabilities }); // CHANGE
    const initial = await f.read(owner), command = f.record(f.alice, 'replace-admin', 'administrators', { identityIds: [f.bob.identityId] }, initial.state); // CHANGE
    await owner.current({ entry: f.entry, operation: 'submit', record: command }); // CHANGE
    await f.read(owner); await f.read(successor); await f.read(owner); await f.read(successor); await f.read(owner); // CHANGE
    const proof = await successor.current({ entry: f.entry, operation: 'proof' }); assert.equal(proof.head.payload.deviceId, f.bob.deviceId); assert.equal(proof.ancestry.length, 1); // CHANGE
    assert.deepEqual(verifyCommunityEvidence(proof, f.entry).administrators, [f.bob.identityId]); // CHANGE
    const changed = structuredClone(proof); changed.ancestry[0].transition.payload.rank = 3; assert.throws(() => verifyCommunityEvidence(changed, f.entry), /eligibility/); // CHANGE
    const current = await f.read(successor), edit = f.record(f.bob, 'new-directory-owner', 'details', { name: 'Successor directory', description: '' }, current.state); // CHANGE
    await successor.current({ entry: f.entry, operation: 'submit', record: edit }); // CHANGE
    const restarted = f.create(f.bob, { capabilities }); assert.equal((await f.read(restarted)).state.community.name, 'Successor directory'); // CHANGE
    assert.equal((await f.read(owner)).state.community.name, 'Successor directory'); // CHANGE
}); // CHANGE
test('an eligible community administrator may take over only after sixty seconds of verified silence', async t => { // CHANGE
    const f = await fixture(t); let time = 0; const capabilities = { communities: true, handoff: true, takeover: true }; // CHANGE
    const before = await f.read(f.owner); await f.owner.current({ entry: f.entry, operation: 'submit', record: f.record(f.alice, 'add-admin', 'administrators', { identityIds: [f.alice.identityId, f.bob.identityId] }, before.state) }); // CHANGE
    const successor = f.create(f.bob, { capabilities, monotonic: () => time }); await f.read(successor); // CHANGE
    time = 59999; await f.read(successor); assert.equal((await successor.current({ entry: f.entry, operation: 'proof' })).head.payload.deviceId, f.alice.deviceId); // CHANGE
    time = 60000; await f.read(successor); assert.equal((await successor.current({ entry: f.entry, operation: 'proof' })).head.payload.deviceId, f.bob.deviceId); // CHANGE
}); // CHANGE
test('competing directory takeovers preserve the losing signed directory and select the stable device ID', async t => { // CHANGE
    const f = await fixture(t, ['alice', 'bob', 'carol']), capabilities = { communities: true, handoff: true, takeover: true }; // CHANGE
    let time = 0; // CHANGE
    const before = await f.read(f.owner); // CHANGE
    const adminIds = [f.alice, f.bob, f.carol].map(device => device.identityId); // CHANGE
    await f.owner.current({ entry: f.entry, operation: 'submit', record: f.record(f.alice, 'all-admins', 'administrators', { identityIds: adminIds }, before.state) }); // CHANGE
    const bobData = path.join(f.root, 'bob-transport'), carolData = path.join(f.root, 'carol-transport'); // CHANGE
    await fs.cp(path.join(f.root, 'transport'), bobData, { recursive: true }); // CHANGE
    await fs.cp(path.join(f.root, 'transport'), carolData, { recursive: true }); // CHANGE
    const bob = f.create(f.bob, { capabilities, dataRoot: bobData, monotonic: () => time }); // CHANGE
    const carolOptions = { capabilities, dataRoot: carolData, monotonic: () => time }, carol = f.create(f.carol, carolOptions); // CHANGE
    await f.read(bob); await f.read(carol); // CHANGE
    time = 60000; await f.read(bob); const losing = await f.read(carol); // CHANGE
    const original = f.record(f.carol, 'losing-details', 'details', { name: 'Partition edit', description: '' }, losing.state); // CHANGE
    await carol.current({ entry: f.entry, operation: 'submit', record: original }); // CHANGE
    const bobProof = await bob.current({ entry: f.entry, operation: 'proof' }); // CHANGE
    assert.equal(bobProof.head.payload.deviceId, f.bob.deviceId); // CHANGE
    await fs.cp(bobData, carolData, { recursive: true }); // CHANGE
    const checkpoint = path.join(carolData, 'community', 'current-v2', 'checkpoints', bobProof.head.payload.checkpointId + '.json'); // CHANGE
    await fs.rename(checkpoint, checkpoint + '.withheld'); // CHANGE
    assert.equal((await f.read(carol)).state.community.name, 'Partition edit'); // CHANGE
    await fs.rename(checkpoint + '.withheld', checkpoint); // CHANGE
    assert.equal((await f.read(carol)).state.community.name, 'Community'); // CHANGE
    const restarted = f.create(f.carol, carolOptions); // CHANGE
    assert.deepEqual(await restarted.current({ entry: f.entry, operation: 'proof' }), bobProof); // CHANGE
    const branches = path.join(f.root, 'carol', 'community-branches', f.entry.id); // CHANGE
    const proofs = await Promise.all((await fs.readdir(branches)).map(async name => JSON.parse(await fs.readFile(path.join(branches, name), 'utf8')).payload.proof)); // CHANGE
    const preserved = proofs.find(proof => proof.head.payload.deviceId === f.carol.deviceId); // CHANGE
    assert.equal(verifyCommunityEvidence(preserved, f.entry).community.name, 'Partition edit'); // CHANGE
    assert.deepEqual(preserved.decisions.at(-1).payload.record, original); // CHANGE
    await fs.cp(carolData, bobData, { recursive: true }); // CHANGE
    await f.read(bob); // CHANGE
    let queue = await bob.current({ entry: f.entry, operation: 'reviews', identityId: f.bob.identityId }); // CHANGE
    assert.equal(queue.entries.length, 1); assert.deepEqual(queue.entries[0].command, original); // CHANGE
    assert.equal((await f.read(bob)).state.community.name, 'Community'); // CHANGE
    const alice = f.create(f.alice, { capabilities, dataRoot: bobData, monotonic: () => time }); // CHANGE
    await f.read(alice); assert.equal((await alice.current({ entry: f.entry, operation: 'reviews', identityId: f.alice.identityId })).entries.length, 1); // CHANGE
    await bob.current({ entry: f.entry, operation: 'handoff', targetDeviceId: f.alice.deviceId }); // CHANGE
    for (let step = 0; step < 4; step++) { await f.read(alice); await f.read(bob); } // CHANGE
    assert.equal((await alice.current({ entry: f.entry, operation: 'proof' })).head.payload.deviceId, f.alice.deviceId); // CHANGE
    assert.equal((await alice.current({ entry: f.entry, operation: 'reviews', identityId: f.alice.identityId })).entries.length, 1); // CHANGE
    const reviewId = queue.entries[0].id, snapshot = await f.read(bob); // CHANGE
    const redo = signRecord({ ...f.record(f.bob, 'review-redo', 'details', { name: 'Reviewed edit', description: '' }, snapshot.state).payload, reviewId }, f.bob.keys.privateKey); // CHANGE
    const dismiss = f.record(f.alice, 'concurrent-dismiss', 'review-dismiss', { reviewId }, snapshot.state); // CHANGE
    await f.submit(redo, bob, alice); // CHANGE
    await assert.rejects(alice.current({ entry: f.entry, operation: 'submit', record: dismiss }), /changed while|already resolved/); // CHANGE
    await f.read(bob); queue = await bob.current({ entry: f.entry, operation: 'reviews', identityId: f.bob.identityId }); assert.equal(queue.entries.length, 0); // CHANGE
    const refreshedProof = await bob.current({ entry: f.entry, operation: 'proof' }); assert.equal(verifyCommunityEvidence(refreshedProof, f.entry).community.name, 'Reviewed edit'); // CHANGE
    await f.read(alice); assert.equal((await alice.current({ entry: f.entry, operation: 'reviews', identityId: f.alice.identityId })).entries.length, 0); // CHANGE
    await assert.rejects(alice.current({ entry: f.entry, operation: 'reviews', identityId: f.bob.identityId }), /administrator/); // CHANGE
    const latest = await f.read(alice); // CHANGE
    await alice.current({ entry: f.entry, operation: 'submit', record: f.record(f.alice, 'revoke-reviewer', 'administrators', { identityIds: [f.alice.identityId] }, latest.state) }); // CHANGE
    await assert.rejects(bob.current({ entry: f.entry, operation: 'reviews', identityId: f.bob.identityId }), /administrator/); // CHANGE
}); // CHANGE
test('accepted project backup requires role-bound consent and rejects replay of withdrawn consent', async t => { // CHANGE
    const f = await fixture(t), capabilities = { communities: true, backup: true }, directory = f.create(f.alice, { capabilities }); // CHANGE
    const approval = signRecord({ version: 1, kind: 'backup-approval', shareId: 'garden', diagramId: 'diagram', deviceId: f.bob.deviceId, communityId: f.entry.id, generation: f.entry.genesisHash, role: 'community-coordinator', enabled: true }, f.bob.keys.privateKey); // CHANGE
    const canvas = { protocolVersion: 5, shareId: 'garden', diagramId: 'diagram', coordinatorDeviceId: f.bob.deviceId, coordinatorPublicKey: f.bob.keys.publicKey, members: [{ deviceId: f.bob.deviceId, publicKey: f.bob.keys.publicKey, userId: f.bob.userId }] }; // CHANGE
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="{&quot;usersEnabled&quot;:true,&quot;users&quot;:[{&quot;id&quot;:&quot;bob-user&quot;,&quot;admin&quot;:true}]}"><mxCell parent="0"/></object></root></mxGraphModel>'; // CHANGE
    const consent = await directory.current({ entry: f.entry, operation: 'backupConsent', approval, enabled: true }), backup = { approval, acceptance: consent.consent, entry: f.entry, communityProof: consent.communityProof }; // CHANGE
    const accept = (state, policy) => applyBackupPolicy(state, { kind: 'backup-policy', deviceId: f.bob.deviceId, backup: policy }, canvas); // CHANGE
    const accepted = accept({ xml }, backup); assert.equal(accepted.backupConsents[0].eligible, true); assert.deepEqual(coordinatorCandidates(canvas, xml, accepted.backupConsents).map(candidate => [candidate.deviceId, candidate.rank]), [[f.bob.deviceId, 4], [f.alice.deviceId, 1]]); // CHANGE
    assert.equal(accepted.xml, xml); assert.equal(canvas.members.some(member => member.deviceId === f.alice.deviceId), false); // CHANGE: backup coordination adds no personal account or editing permission.
    const withdrawal = await directory.current({ entry: f.entry, operation: 'backupConsent', approval, enabled: false }), revoked = accept(accepted, { ...backup, acceptance: withdrawal.consent }); assert.equal(revoked.backupConsents[0].eligible, false); // CHANGE
    assert.throws(() => accept(revoked, backup), /consent regressed/); // CHANGE
    const projectWithdrawal = signRecord({ ...approval.payload, enabled: false, revision: 1 }, f.bob.keys.privateKey); // CHANGE
    const projectRevoked = accept(accepted, { ...backup, approval: projectWithdrawal, acceptance: null }); // CHANGE
    assert.deepEqual(projectRevoked.backupConsents[0], { approval: projectWithdrawal, acceptance: null, eligible: false }); // CHANGE
    assert.throws(() => accept(projectRevoked, backup), /approval regressed/); // CHANGE: a retained signed approval cannot reestablish eligibility after administrator revocation.
    const forged = { ...backup, acceptance: signRecord(consent.consent.payload, f.bob.keys.privateKey) }; assert.throws(() => accept({ xml }, forged), /current directory coordinator/); // CHANGE
    const disabled = xml.replace('&quot;admin&quot;:true', '&quot;admin&quot;:false'); assert.throws(() => accept({ xml: disabled }, backup), /administrator/); // CHANGE
}); // CHANGE

test('accepted unbind retires backup authority and stale consent cannot revive reattachment', async t => { // CHANGE
    const f = await fixture(t), directory = f.create(f.alice, { capabilities: { communities: true, backup: true } }); // CHANGE
    const approval = signRecord({ version: 1, kind: 'backup-approval', shareId: 'garden', diagramId: 'diagram', deviceId: f.bob.deviceId, communityId: f.entry.id, generation: f.entry.genesisHash, bindingGeneration: 'generation', role: 'community-coordinator', enabled: true, revision: 1 }, f.bob.keys.privateKey); // CHANGE
    const canvas = { shareId: 'garden', diagramId: 'diagram', genesisCoordinatorPublicKey: f.alice.keys.publicKey, coordinatorDeviceId: f.bob.deviceId, members: [{ deviceId: f.bob.deviceId, publicKey: f.bob.keys.publicKey, userId: f.bob.userId }] }; // CHANGE
    const users = JSON.stringify({ usersEnabled: true, users: [{ id: f.bob.userId, portableIdentityId: f.bob.identityId, admin: true }] }).replaceAll('&', '&amp;').replaceAll('"', '&quot;'); // CHANGE
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + users + '"><mxCell parent="0"/></object></root></mxGraphModel>'; // CHANGE
    const result = await directory.current({ entry: f.entry, operation: 'backupConsent', approval, enabled: true }), backup = { approval, acceptance: result.consent, entry: f.entry, communityProof: result.communityProof }; // CHANGE
    const initial = { xml, community: { binding: { communityId: 'community', generation: 'generation' }, bootstrap: null } }; // CHANGE
    const accepted = applyBackupPolicy(initial, { kind: 'backup-policy', deviceId: f.bob.deviceId, backup }, canvas); assert.equal(accepted.backupConsents[0].eligible, true); // CHANGE
    const change = (previous, kind, generation) => { // CHANGE
        const payload = { schema: 2, id: kind + '-' + generation, kind, shareId: 'garden', diagramId: 'diagram', authorDeviceId: f.bob.deviceId, actorIdentityId: f.bob.identityId, baseCommunity: communityHash(previous.community), data: { communityId: 'community', generation } }; // CHANGE
        return applyCommunityProjectCommand(previous, { kind: 'community-command', id: payload.id, shareId: 'garden', diagramId: 'diagram', deviceId: f.bob.deviceId, userId: f.bob.userId, at: Date.now(), command: signRecord(payload, f.bob.keys.privateKey) }); // CHANGE
    }; // CHANGE
    const detached = change(accepted, 'unbind', 'detached-generation'); assert.equal(detached.backupConsents[0].eligible, false); assert.equal(detached.backupConsents[0].detached, true); // CHANGE
    const reattached = change(detached, 'bind', 'new-generation'); // CHANGE
    assert.throws(() => applyBackupPolicy(reattached, { kind: 'backup-policy', deviceId: f.bob.deviceId, backup }, canvas), /ended when.*detached/); // CHANGE
    const freshApproval = signRecord({ ...approval.payload, bindingGeneration: 'new-generation', revision: 2 }, f.bob.keys.privateKey); // CHANGE
    assert.throws(() => applyBackupPolicy(reattached, { kind: 'backup-policy', deviceId: f.bob.deviceId, backup: { ...backup, approval: freshApproval, acceptance: null } }, canvas), /admitted garden association/); // CHANGE
    const before = await f.read(f.owner), detachRecord = f.record(f.alice, 'directory-detach', 'detach', { diagramId: 'diagram' }, before.state); // CHANGE
    await f.owner.current({ entry: f.entry, operation: 'submit', record: detachRecord }); // CHANGE
    const detachedProof = await f.owner.current({ entry: f.entry, operation: 'proof' }); // CHANGE
    const retired = applyBackupPolicy(accepted, { kind: 'backup-policy', deviceId: f.bob.deviceId, backup: { ...backup, acceptance: null, communityProof: detachedProof, detached: true } }, canvas); // CHANGE
    assert.equal(retired.backupConsents[0].eligible, false); assert.equal(retired.backupConsents[0].detached, true); // CHANGE
    assert.throws(() => applyBackupPolicy(accepted, { kind: 'backup-policy', deviceId: f.bob.deviceId, backup: { ...backup, acceptance: null, detached: true } }, canvas), /current garden association/); // CHANGE
}); // CHANGE

test('directory reconciliation routes losing descendant commands into shared review before and after restart', async t => { // CHANGE
    const f = await fixture(t, ['alice', 'bob', 'carol']), capabilities = { communities: true, handoff: true, takeover: true }; let time = 0; // CHANGE
    const before = await f.read(f.owner); await f.owner.current({ entry: f.entry, operation: 'submit', record: f.record(f.alice, 'directory-admins', 'administrators', { identityIds: [f.alice.identityId, f.bob.identityId, f.carol.identityId] }, before.state) }); // CHANGE
    const bobData = path.join(f.root, 'winning'), carolData = path.join(f.root, 'losing'); // CHANGE
    await fs.cp(path.join(f.root, 'transport'), bobData, { recursive: true }); await fs.cp(path.join(f.root, 'transport'), carolData, { recursive: true }); // CHANGE
    const headPath = path.join(carolData, 'community/current-v2/heads/alice.json'), oldHead = JSON.parse(await fs.readFile(headPath, 'utf8')), oldCheckpoint = JSON.parse(await fs.readFile(path.join(carolData, 'community/current-v2/checkpoints', oldHead.payload.checkpointId + '.json'), 'utf8')); // CHANGE
    const alternate = signRecord({ ...oldCheckpoint.payload, peerCursors: [{ authorDeviceId: f.carol.deviceId, sequence: 0, hash: null }] }, f.alice.keys.privateKey), alternateId = communityHash(alternate); // CHANGE
    await writeImmutable(path.join(carolData, 'community/current-v2/checkpoints', alternateId + '.json'), alternate); await writeAtomic(headPath, JSON.stringify(signRecord({ ...oldHead.payload, checkpointId: alternateId }, f.alice.keys.privateKey))); // CHANGE
    const bobOptions = { capabilities, dataRoot: bobData, monotonic: () => time }, losingOptions = { capabilities, dataRoot: carolData, monotonic: () => time }; // CHANGE
    const bob = f.create(f.bob, bobOptions), carol = f.create(f.carol, losingOptions); await f.read(bob); await f.read(carol); time = 60000; await f.read(bob); // CHANGE
    const parent = await f.read(carol); await carol.current({ entry: f.entry, operation: 'submit', record: f.record(f.carol, 'ancestor-command', 'details', { name: 'Losing ancestor', description: '' }, parent.state) }); // CHANGE
    const alice = f.create(f.alice, losingOptions); await f.read(alice); // CHANGE
    await carol.current({ entry: f.entry, operation: 'handoff', targetDeviceId: f.alice.deviceId }); // CHANGE
    for (let step = 0; step < 4; step++) { await f.read(alice); await f.read(carol); } // CHANGE
    const child = await f.read(alice); await alice.current({ entry: f.entry, operation: 'submit', record: f.record(f.alice, 'descendant-command', 'garden-description', { diagramId: 'diagram', description: 'Losing descendant' }, child.state) }); // CHANGE
    await fs.cp(carolData, bobData, { recursive: true }); // CHANGE
    for (let step = 0; step < 3; step++) await f.read(bob); // CHANGE
    const queue = await bob.current({ entry: f.entry, operation: 'reviews', identityId: f.bob.identityId }); // CHANGE
    assert.deepEqual(queue.entries.map(review => review.sourceId).sort(), ['ancestor-command', 'descendant-command']); // CHANGE
    assert.equal((await f.read(bob)).state.community.name, 'Community'); // CHANGE
    const restarted = f.create(f.bob, bobOptions); await f.read(restarted); // CHANGE
    assert.deepEqual(await restarted.current({ entry: f.entry, operation: 'reviews', identityId: f.bob.identityId }), queue); // CHANGE
}); // CHANGE
