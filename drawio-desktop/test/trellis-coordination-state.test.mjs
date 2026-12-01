/** Coordination changes exercise real signatures, accepted state, history and restart boundaries. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import crypto from 'node:crypto'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import { applyCoordinationCommand, coordinationAfterTransition, coordinationPolicy, coordinationSnapshotHash, uptimeSummary, validateCoordinationState, validateUptimeReport, rankCoordinationCandidates } from '../src/main/trellis-coordination-state.js'; // NEW
import { coordinatorCandidates, coordinatorReadiness, verifyCoordinatorTransition, compareCoordinatorTransitions, projectAuthority, verifyProjectAuthority } from '../src/main/trellis-coordinator-policy.js'; // NEW
import { createCoordinationUptime } from '../src/main/trellis-coordination-uptime.js'; // NEW
import { createCollaborationStore } from '../src/main/trellis-collaboration-store.js'; // NEW
import { signRecord, digest, canonical, SYNC_PROTOCOL } from '../src/main/trellis-share-protocol.js'; // NEW

const HOUR = 3600000, DAY = 24 * HOUR, at = Date.UTC(2026, 10, 30, 12); // NEW
function fixture() { // NEW
    const keys = Object.fromEntries(['A', 'B', 'C', 'D'].map(id => { const pair = crypto.generateKeyPairSync('ed25519'); return [id, { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }]; })); // NEW
    const users = [{ id: 'A', name: 'Alice', admin: true }, { id: 'B', name: 'Bob' }, { id: 'C', name: 'Carla' }, { id: 'D', name: 'Dev' }]; // NEW
    const escape = value => JSON.stringify(value).replaceAll('"', '&quot;'); // NEW
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + escape({ usersEnabled: true, users }) + '"><mxCell parent="0"/></object><object id="g" garden_module="1" trellis_owner_user_id="B" trellis_access_grants_json="' + escape([{ userId: 'C', preset: 'gardener', capabilities: ['coordinate_collaboration'] }, { userId: 'D', preset: 'visitor' }]) + '"><mxCell vertex="1" parent="1"/></object></root></mxGraphModel>'; // NEW
    const canvas = { protocolVersion: SYNC_PROTOCOL.garden, shareId: 'garden', diagramId: 'diagram', coordinatorDeviceId: 'A', coordinatorPublicKey: keys.A.publicKey, members: Object.entries(keys).map(([id, pair]) => ({ deviceId: id, userId: id, publicKey: pair.publicKey })) }; // NEW
    let sequence = 0; // NEW
    const command = (state, userId, operation, fields = {}) => applyCoordinationCommand(state, { id: 'operation-' + ++sequence, deviceId: userId, userId, at, coordination: { operation, ...fields } }, canvas); // NEW
    const report = (id, percent, days = 8, sequence = 1) => signRecord({ version: 1, kind: 'coordination-uptime', shareId: canvas.shareId, diagramId: canvas.diagramId, deviceId: id, sequence, at, buckets: Array.from({ length: days * 24 }, (_, i) => ({ hour: at - (days * 24 - i) * HOUR, up: Math.round(HOUR * percent / 100), covered: HOUR })) }, keys[id].privateKey); // NEW
    return { keys, canvas, users, state: { xml, epoch: 'initial-A', sequence: 5, headHash: 'a'.repeat(64) }, command, report }; // NEW
} // NEW
async function temporary(t) { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-coordination-')); // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-coordination-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const writeAtomic = async (filename, text) => { await fs.mkdir(path.dirname(filename), { recursive: true }); await fs.writeFile(filename + '.tmp', text); await fs.rename(filename + '.tmp', filename); }; // NEW
    const writeImmutable = async (filename, value, options = {}) => { await fs.mkdir(path.dirname(filename), { recursive: true }); await fs.writeFile(filename, options.canonicalText ? value : JSON.stringify(value), { flag: 'wx' }); }; // NEW
    return { root, writeAtomic, writeImmutable }; // NEW
} // NEW

test('device requests need project-admin approval and never change the document or editing permissions', () => { // NEW
    const f = fixture(), requested = f.command(f.state, 'D', 'request'); // NEW
    assert.equal(requested.xml, f.state.xml); assert.equal(requested.coordination.requests.D.status, 'pending'); // NEW
    assert.equal(coordinatorCandidates(f.canvas, requested.xml, [], requested).some(item => item.deviceId === 'D'), false); // NEW
    assert.throws(() => f.command(requested, 'B', 'approve', { deviceId: 'D', requestId: requested.coordination.requests.D.id }), /Only project admins/); // NEW
    const approved = f.command(requested, 'A', 'approve', { deviceId: 'D', requestId: requested.coordination.requests.D.id }); // NEW
    assert.equal(approved.xml, f.state.xml); assert.equal(coordinatorCandidates(f.canvas, approved.xml, [], approved).some(item => item.deviceId === 'D'), true); // NEW
    assert.throws(() => f.command(approved, 'A', 'deny', { deviceId: 'D', requestId: requested.coordination.requests.D.id }), /no longer current/); // NEW
    assert.throws(() => f.command(requested, 'D', 'request', { deviceId: 'B' }), /this computer/); // NEW
}); // NEW

test('source policy rejects unsupported hosting, unauthorized edits, stale drafts and invalid presets', () => { // NEW
    const f = fixture(), policy = { community: false, hosted: false, preset: 'availability' }; // NEW
    assert.throws(() => f.command(f.state, 'B', 'policy', { policy, revision: 0 }), /Only project admins/); // NEW
    assert.throws(() => f.command(f.state, 'A', 'policy', { policy: { ...policy, hosted: true }, revision: 0 }), /Hosted backup/); // NEW
    const saved = f.command(f.state, 'A', 'policy', { policy, revision: 0 }); // NEW
    assert.equal(saved.coordination.policyRevision, 1); assert.equal(saved.xml, f.state.xml); // NEW
    assert.throws(() => f.command(saved, 'A', 'policy', { policy, revision: 0 }), /changed/); // NEW
    assert.throws(() => f.command(saved, 'A', 'policy', { policy: { ...policy, preset: 'community-first' }, revision: 1 }), /Invalid coordination policy/); // NEW
}); // NEW

test('signed uptime rejects tampering, omitted history, regressive reports and impossible durations', () => { // NEW
    const f = fixture(), original = f.report('B', 98); // NEW
    validateUptimeReport(original, f.canvas, f.keys.B.publicKey, at); // NEW
    assert.throws(() => validateUptimeReport(original, f.canvas, f.keys.C.publicKey, at), /Invalid signed/); // NEW
    const state = f.command(f.state, 'B', 'report', { report: original }); // NEW
    const bad = signRecord({ ...original.payload, sequence: 2, buckets: [{ hour: at - HOUR, up: HOUR + 1, covered: HOUR }] }, f.keys.B.privateKey); // NEW
    assert.throws(() => f.command(state, 'B', 'report', { report: bad }), /Invalid uptime interval/); // NEW
    const omitted = signRecord({ ...original.payload, sequence: 2, buckets: original.payload.buckets.slice(1) }, f.keys.B.privateKey); // NEW
    assert.throws(() => f.command(state, 'B', 'report', { report: omitted }), /omit/); // NEW
    assert.throws(() => f.command(state, 'B', 'report', { report: f.report('B', 97, 8, 2) }), /rewritten/); // NEW
    assert.throws(() => f.command(state, 'C', 'report', { report: original }), /Invalid signed|another computer/); // NEW
    validateCoordinationState(state, f.canvas); // NEW
    const corrupt = structuredClone(state); corrupt.coordination.withdrawn.C = 'yes'; assert.throws(() => validateCoordinationState(corrupt, f.canvas), /withdrawal/); // NEW
}); // NEW

test('established availability outranks roles and provisional perfect uptime; snapshots freeze the order', () => { // NEW
    const f = fixture(); let state = f.command(f.state, 'A', 'report', { report: f.report('A', 80) }); // NEW
    state = f.command(state, 'B', 'report', { report: f.report('B', 98) }); state = f.command(state, 'C', 'report', { report: f.report('C', 100, 2) }); // NEW
    const rows = coordinatorCandidates(f.canvas, state.xml, [], state); assert.deepEqual(rows.map(item => item.deviceId), ['B', 'A', 'C']); // NEW
    assert.equal(rows[0].uptime.provisional, false); assert.equal(rows[2].uptime.provisional, true); // NEW
    assert.deepEqual(rankCoordinationCandidates(rows, state, at + 90 * DAY).map(item => item.deviceId), ['B', 'A', 'C']); // NEW
    assert.equal(uptimeSummary(f.report('B', 98), at + 40 * DAY).percent, null); // NEW
    assert.equal(coordinationSnapshotHash(state), coordinationSnapshotHash(structuredClone(state))); // NEW
}); // NEW

test('category presets order enabled sources and withdrawal excludes every authorization route', () => { // NEW
    const f = fixture(); let state = f.command(f.state, 'A', 'policy', { revision: 0, policy: { community: true, hosted: false, preset: 'community-first' } }); // NEW
    const rows = [{ deviceId: 'B', source: 'project' }, { deviceId: 'C', source: 'community' }]; // NEW
    assert.deepEqual(rankCoordinationCandidates(rows, state, at).map(item => item.deviceId), ['C', 'B']); // NEW
    state = f.command(state, 'C', 'withdraw'); assert.deepEqual(rankCoordinationCandidates(rows, state, at).map(item => item.deviceId), ['B']); // NEW
    state = f.command(state, 'C', 'volunteer'); assert.deepEqual(rankCoordinationCandidates(rows, state, at).map(item => item.deviceId), ['C', 'B']); // NEW
    assert.throws(() => f.command(state, 'A', 'withdraw'), /Hand off/); // NEW
}); // NEW

test('policy-aware transitions bind the shared ranking and persist successful voluntary withdrawal', () => { // NEW
    const f = fixture(); let state = f.command(f.state, 'A', 'report', { report: f.report('A', 80) }); state = f.command(state, 'B', 'report', { report: f.report('B', 98) }); // NEW
    const candidate = coordinatorCandidates(f.canvas, state.xml, [], state).find(item => item.deviceId === 'B'), checkpointId = 'b'.repeat(64); // NEW
    const payload = { version: 1, kind: 'coordinator-transition', shareId: f.canvas.shareId, diagramId: f.canvas.diagramId, parent: { epoch: state.epoch, sequence: state.sequence, hash: state.headHash }, checkpointId, successorDeviceId: 'B', successorPublicKey: f.keys.B.publicKey, rank: candidate.rank, successionOrder: candidate.successionOrder, coordinationSnapshot: coordinationSnapshotHash(state), mode: 'planned', authorDeviceId: 'A', withdraw: true, readiness: coordinatorReadiness(f.canvas, state, checkpointId, candidate, f.keys.B.privateKey) }; // NEW
    const record = signRecord(payload, f.keys.A.privateKey), transition = verifyCoordinatorTransition(record, { canvas: f.canvas, state, checkpointId }); // NEW
    assert.equal(transition.successionOrder, 0); const after = coordinationAfterTransition(state, record); assert.equal(after.coordination.withdrawn.A, true); // NEW
    assert.throws(() => verifyCoordinatorTransition(signRecord({ ...payload, successionOrder: 8 }, f.keys.A.privateKey), { canvas: f.canvas, state, checkpointId }), /ranking/); // NEW
    const other = { ...transition, deviceId: 'C', rank: 4, successionOrder: 1 }; assert.equal([other, transition].sort(compareCoordinatorTransitions)[0].deviceId, 'B'); // NEW
    const authority = projectAuthority(f.canvas, state, checkpointId, 'A', f.keys.A.privateKey); // NEW
    const nextCanvas = { ...f.canvas, coordinatorDeviceId: 'B', coordinatorPublicKey: f.keys.B.publicKey }, next = { ...after, epoch: transition.epoch, headHash: digest(canonical(record)) }; // NEW
    const evidence = { ancestry: [{ authority, transition: record }], authority: projectAuthority(nextCanvas, next, checkpointId, 'B', f.keys.B.privateKey) }; // NEW
    assert.equal(verifyProjectAuthority(evidence, f.canvas).coordinatorDeviceId, 'B'); // NEW
}); // NEW

test('local journal accounts restarts and sleep without inventing uptime or clock-jump coverage', async t => { // NEW
    const io = await temporary(t), f = fixture(); let wall = at, mono = 0; // NEW
    const parameters = { profile: io.root, deviceId: 'A', keys: f.keys.A, writeAtomic: io.writeAtomic, now: () => wall, monotonic: () => mono }; // NEW
    const first = createCoordinationUptime(parameters); await first.tick(); wall += 60000; mono += 60000; await first.tick(); // NEW
    const report = await first.report(f.canvas); assert.equal(uptimeSummary(report, wall).up, 60000); // NEW
    wall += HOUR; const restarted = createCoordinationUptime(parameters); await restarted.tick(); const downtime = await restarted.report(f.canvas); // NEW
    assert.equal(uptimeSummary(downtime, wall).covered, HOUR + 60000); assert.equal(uptimeSummary(downtime, wall).up, 60000); // NEW
    wall += 60000; mono += 60000; await restarted.tick(); const beforeJump = await restarted.report(f.canvas); // NEW
    wall += DAY; mono += 60000; const jumped = await restarted.report(f.canvas); assert.equal(uptimeSummary(jumped, wall).covered, uptimeSummary(beforeJump, wall).covered); // NEW
    assert.ok(jumped.payload.sequence > report.payload.sequence); validateUptimeReport(jumped, f.canvas, f.keys.A.publicKey, wall); // NEW
}); // NEW

test('accepted coordination metadata survives checkpoint restart and exact retry without editing XML', async t => { // NEW
    const io = await temporary(t), f = fixture(); Object.assign(f.canvas, { folderPath: io.root, diagramPath: path.join(io.root, 'Garden.drawio') }); // NEW
    const parameters = { canvas: f.canvas, keys: f.keys.A, deviceId: 'A', profile: path.join(io.root, 'private'), writeAtomic: io.writeAtomic, writeImmutable: io.writeImmutable, now: () => at }; // NEW
    const store = createCollaborationStore(parameters); await store.initialize(f.state.xml); // NEW
    const action = { kind: 'coordination-command', operationId: 'policy-once', command: { operation: 'policy', policy: { community: false, hosted: false, preset: 'project-first' }, revision: 0 } }; // NEW
    await store.action(1, 'A', action); await store.action(1, 'A', action); await store.acceptUptimeReport(f.report('B', 98)); await store.checkpoint(); // NEW
    const state = await store.snapshot(); assert.equal(state.coordination.policyRevision, 1); assert.equal(state.xml, f.state.xml); // NEW
    const restarted = createCollaborationStore(parameters), recovered = await restarted.snapshot(); // NEW
    assert.deepEqual(recovered.coordination, state.coordination); assert.equal(coordinationPolicy(recovered).preset, 'project-first'); // NEW
}); // NEW
