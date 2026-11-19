/** Eligibility and transition proofs derive from independently accepted state, never self-declared ranks. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import crypto from 'node:crypto'; // NEW
import { coordinatorCandidates, createCoordinatorHealth, chooseCoordinator, coordinatorReadiness, verifyCoordinatorTransition, verifyBackupConsent, compareCoordinatorTransitions, projectAuthority, verifyProjectAuthority } from '../src/main/trellis-coordinator-policy.js'; // CHANGE
import { signRecord, canonical, digest, inspectDiagram } from '../src/main/trellis-share-protocol.js'; // CHANGE

function fixture() { // NEW
    const pairs = Object.fromEntries(['A', 'B', 'C', 'D', 'E'].map(id => { const pair = crypto.generateKeyPairSync('ed25519'); return [id, { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }]; })); // NEW
    const canvas = { shareId: 'garden', diagramId: 'diagram', coordinatorDeviceId: 'A', coordinatorPublicKey: pairs.A.publicKey, members: ['A', 'B', 'C', 'D'].map(deviceId => ({ deviceId, userId: deviceId, publicKey: pairs[deviceId].publicKey })) }; // NEW
    const escape = value => JSON.stringify(value).replaceAll('"', '&quot;'); // NEW
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + escape({ usersEnabled: true, users: [{ id: 'A', admin: true }, { id: 'B' }, { id: 'C' }, { id: 'D' }] }) + '"><mxCell parent="0"/></object><object id="g" garden_module="1" trellis_owner_user_id="B" trellis_access_grants_json="' + escape([{ userId: 'C', preset: 'gardener', capabilities: ['coordinate_collaboration'] }]) + '"><mxCell vertex="1" parent="1"/></object></root></mxGraphModel>'; // NEW
    const state = { xml, epoch: 'initial-A', sequence: 5, headHash: 'a'.repeat(64) }, checkpointId = 'b'.repeat(64); // NEW
    const transition = (successorDeviceId, mode = 'planned') => { const successor = canvas.members.find(member => member.deviceId === successorDeviceId), rank = coordinatorCandidates(canvas, xml).find(member => member.deviceId === successorDeviceId).rank; return signRecord({ version: 1, kind: 'coordinator-transition', shareId: canvas.shareId, diagramId: canvas.diagramId, parent: { epoch: state.epoch, sequence: state.sequence, hash: state.headHash }, checkpointId, successorDeviceId, successorPublicKey: successor.publicKey, rank, mode, authorDeviceId: mode === 'planned' ? 'A' : successorDeviceId, readiness: coordinatorReadiness(canvas, state, checkpointId, successor, pairs[successorDeviceId].privateKey) }, pairs[mode === 'planned' ? 'A' : successorDeviceId].privateKey); }; // NEW
    return { canvas, state, pairs, checkpointId, transition }; // NEW
} // NEW
test('any-garden owner and explicitly appointed gardener qualify without promoting a visitor or changing edit permissions', () => { // NEW
    const f = fixture(); assert.deepEqual(coordinatorCandidates(f.canvas, f.state.xml).map(value => [value.deviceId, value.rank]), [['A', 4], ['B', 3], ['C', 2]]); // NEW
    assert.equal(chooseCoordinator(coordinatorCandidates(f.canvas, f.state.xml), 'C', true, new Set(['A', 'B', 'C'])).deviceId, 'C'); // NEW
    assert.equal(chooseCoordinator(coordinatorCandidates(f.canvas, f.state.xml), 'D', true, new Set(['B', 'C'])).deviceId, 'B'); // NEW
}); // NEW
test('takeover uses sixty seconds of local monotonic silence and only matching responses renew health', () => { // NEW
    let time = 0; const health = createCoordinatorHealth({ monotonic: () => time }); health.select('A'); // NEW
    time = 59999; assert.equal(health.canTakeOver(), false); health.response('B'); time = 60000; assert.equal(health.canTakeOver(), true); // NEW
    health.response('A'); assert.equal(health.canTakeOver(), false); time += 60000; assert.equal(health.canTakeOver(), true); // NEW
    health.select('B'); assert.equal(health.unavailableFor(), 0); // NEW
}); // NEW

test('only approved personal garden grants qualify through access roles', () => { // CHANGE
    const f = fixture(), parsed = inspectDiagram(f.state.xml), garden = parsed.cells.find(cell => cell.id === 'g').node; // CHANGE
    const set = grants => { garden.setAttribute('trellis_access_grants_json', JSON.stringify(grants)); return parsed.document.serialize(); }; // CHANGE
    const ordinary = set([{ userId: 'C', preset: 'gardener' }, { userId: 'D', preset: 'coordinator', derived: true }, { subjectType: 'team', teamId: 'team', preset: 'coordinator' }]); // CHANGE
    assert.deepEqual(coordinatorCandidates(f.canvas, ordinary).map(entry => entry.deviceId), ['A', 'B']); // CHANGE
    const teamMember = ordinary.replace('</root>', '<object id="team" trellis_team_section="1" trellis_team_id="team"><mxCell vertex="1" parent="1"/></object><object id="team-role" trellis_role_user_id="D"><mxCell vertex="1" parent="team" style="role_card=1;"/></object></root>'); // CHANGE
    assert.deepEqual(coordinatorCandidates(f.canvas, teamMember).map(entry => entry.deviceId), ['A', 'B']); // CHANGE
    const appointed = set([{ userId: 'C', preset: 'coordinator' }, { userId: 'D', preset: 'gardener', capabilities: ['coordinate_collaboration'] }]); // CHANGE
    assert.deepEqual(coordinatorCandidates(f.canvas, appointed).map(entry => [entry.deviceId, entry.rank]), [['A', 4], ['B', 3], ['C', 2], ['D', 2]]); // CHANGE
    const bedOnly = ordinary.replace('</root>', '<object id="bed" garden_bed="1" trellis_access_grants_json="[{&quot;userId&quot;:&quot;D&quot;,&quot;preset&quot;:&quot;coordinator&quot;}]"><mxCell vertex="1" parent="g"/></object></root>'); // CHANGE
    assert.deepEqual(coordinatorCandidates(f.canvas, bedOnly).map(entry => entry.deviceId), ['A', 'B']); // CHANGE
    assert.equal(chooseCoordinator(coordinatorCandidates(f.canvas, ordinary), 'C', true, new Set(['C'])), null); // CHANGE: withdrawing an opt-in can leave no successor.
    assert.equal(coordinatorCandidates({ ...f.canvas, members: f.canvas.members.filter(entry => entry.deviceId !== 'C') }, appointed).some(entry => entry.deviceId === 'C'), false); // CHANGE
}); // CHANGE
test('planned and exceptional transitions require the verified parent and successor readiness', () => { // NEW
    const f = fixture(); // CHANGE
    for (const mode of ['planned', 'takeover']) { // CHANGE
        assert.equal(verifyCoordinatorTransition(f.transition('B', mode), f).deviceId, 'B'); // CHANGE
        const optedIn = f.transition('C', mode); // CHANGE
        assert.equal(verifyCoordinatorTransition(optedIn, f).deviceId, 'C'); // CHANGE
        const revoked = { ...f.state, xml: f.state.xml.replace('coordinate_collaboration', 'withdrawn') }; // CHANGE
        assert.throws(() => verifyCoordinatorTransition(optedIn, { ...f, state: revoked }), /eligibility/); // CHANGE
    } // CHANGE
    assert.throws(() => verifyCoordinatorTransition(f.transition('B'), { ...f, state: { ...f.state, sequence: 4 } }), /parent/); // NEW
    assert.throws(() => verifyCoordinatorTransition(f.transition('B'), { ...f, checkpointId: 'c'.repeat(64) }), /parent/); // NEW
    const forged = structuredClone(f.transition('B').payload); forged.rank = 4; assert.throws(() => verifyCoordinatorTransition(signRecord(forged, f.pairs.A.privateKey), f), /eligibility/); // NEW
    forged.rank = 3; forged.readiness = coordinatorReadiness(f.canvas, f.state, f.checkpointId, f.canvas.members[1], f.pairs.C.privateKey); // NEW
    assert.throws(() => verifyCoordinatorTransition(signRecord(forged, f.pairs.A.privateKey), f), /verified/); // NEW
}); // NEW
test('competing sibling transitions use role then stable identifiers, independent of arrival order', () => { // NEW
    const f = fixture(), owner = verifyCoordinatorTransition(f.transition('B', 'takeover'), f), gardener = verifyCoordinatorTransition(f.transition('C', 'takeover'), f); // NEW
    assert.equal([gardener, owner].sort(compareCoordinatorTransitions)[0].deviceId, 'B'); assert.equal([owner, gardener].sort(compareCoordinatorTransitions)[0].deviceId, 'B'); // NEW
    assert.throws(() => compareCoordinatorTransitions(owner, { ...gardener, parent: { ...gardener.parent, sequence: 6 } }), /same verified parent/); // NEW
}); // NEW
test('community backup requires mutual, project-scoped consent bound to the receiving device key', () => { // NEW
    const f = fixture(), approval = signRecord({ version: 1, kind: 'backup-approval', shareId: 'garden', diagramId: 'diagram', deviceId: 'A', communityId: 'community', generation: 'generation', backupDeviceId: 'E', backupPublicKey: f.pairs.E.publicKey, enabled: true }, f.pairs.A.privateKey); // NEW
    const acceptance = signRecord({ version: 1, kind: 'backup-acceptance', approvalHash: digest(canonical(approval)), deviceId: 'E' }, f.pairs.E.privateKey); // NEW
    assert.equal(verifyBackupConsent({ approval, acceptance }, f.canvas, f.state.xml).rank, 1); // NEW
    assert.throws(() => verifyBackupConsent({ approval }, f.canvas, f.state.xml), /consent/); // NEW
    assert.throws(() => verifyBackupConsent({ approval, acceptance }, { ...f.canvas, shareId: 'other' }, f.state.xml), /approval/); // NEW
    assert.throws(() => verifyBackupConsent({ approval, acceptance: signRecord(acceptance.payload, f.pairs.B.privateKey) }, f.canvas, f.state.xml), /consent/); // NEW
}); // NEW
test('compact authority refuses rollback and replacement of the successor boundary hash', () => { // CHANGE
    const f = fixture(), transition = f.transition('B'), verified = verifyCoordinatorTransition(transition, f), authority = projectAuthority(f.canvas, f.state, f.checkpointId, 'A', f.pairs.A.privateKey); // CHANGE
    const canvas = { ...f.canvas, coordinatorDeviceId: 'B', coordinatorPublicKey: f.pairs.B.publicKey }, state = { ...f.state, epoch: verified.epoch, headHash: digest(canonical(transition)) }; // CHANGE
    const evidence = next => ({ ancestry: [{ authority, transition }], authority: projectAuthority(canvas, next, f.checkpointId, 'B', f.pairs.B.privateKey) }); // CHANGE
    assert.equal(verifyProjectAuthority(evidence(state), f.canvas).epoch, verified.epoch); // CHANGE
    assert.throws(() => verifyProjectAuthority(evidence({ ...state, sequence: state.sequence - 1 }), f.canvas), /regressed/); // CHANGE
    assert.throws(() => verifyProjectAuthority(evidence({ ...state, headHash: 'd'.repeat(64) }), f.canvas), /regressed/); // CHANGE
}); // CHANGE

test('unchanged coordinator challenges produce one stable signed response', async t => { // CHANGE
    const fs = await import('node:fs/promises'), os = await import('node:os'), path = await import('node:path'); // CHANGE
    const { createCoordinatorController } = await import('../src/main/trellis-coordinator-controller.js'); // CHANGE
    const { writeAtomic, writeImmutable } = await import('../src/main/trellis-syncthing-service.js'); // CHANGE
    const f = fixture(), folder = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-stable-response-')); f.canvas.folderPath = folder; // CHANGE
    t.after(async () => { assert.equal(path.dirname(folder), path.resolve(os.tmpdir())); await fs.rm(folder, { recursive: true, force: true }); }); // CHANGE
    const root = path.join(folder, '.trellis/collaboration-v5/coordination'), challenge = nonce => signRecord({ version: 1, shareId: f.canvas.shareId, diagramId: f.canvas.diagramId, kind: 'coordinator-challenge', deviceId: 'B', epoch: f.state.epoch, nonce }, f.pairs.B.privateKey); // CHANGE
    await writeAtomic(path.join(root, 'challenges/B.json'), JSON.stringify(challenge('one'))); let responses = 0; // CHANGE
    const controller = createCoordinatorController({ canvas: f.canvas, deviceId: 'A', keys: f.pairs.A, store: { snapshot: async () => f.state, coordinationPosition: async () => ({ checkpointId: f.checkpointId }) }, writeImmutable, writeAtomic: async (file, data) => { if (file === path.join(root, 'responses/B.json')) responses++; await writeAtomic(file, data); } }); // CHANGE
    await controller.tick(); await controller.tick(); assert.equal(responses, 1); // CHANGE
    await writeAtomic(path.join(root, 'challenges/B.json'), JSON.stringify(challenge('two'))); await controller.tick(); assert.equal(responses, 2); // CHANGE
}); // CHANGE
