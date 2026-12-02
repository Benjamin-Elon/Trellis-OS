/** Authority, ranking and lifecycle boundaries for the hosted coordination pilot. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import { applyCoordinationCommand, validateCoordinationState, rankCoordinationCandidates } from '../src/main/trellis-coordination-state.js'; // NEW
import { coordinatorCandidates, backupReplicationPeers, verifyBackupConsent } from '../src/main/trellis-coordinator-policy.js'; // CHANGE
import { hostingScope, hostingCoverage, verifyHosting, updateHosting, HOSTING_GRACE_MS, HOSTING_RETENTION_MS } from '../src/main/trellis-hosting-policy.js'; // NEW
import { hostingFixture, hostingKeys } from './helpers/hosting-fixture.mjs'; // NEW

const at = Date.UTC(2026, 11, 1), DAY = 86400000; // NEW
function fixture() { // NEW
    const A = hostingKeys(), B = hostingKeys(), users = { usersEnabled: true, users: [{ id: 'A', name: 'Alice', admin: true }, { id: 'B', name: 'Bob' }] }; // NEW
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + JSON.stringify(users).replaceAll('"', '&quot;') + '"><mxCell parent="0"/></object><object id="g" garden_module="1" trellis_owner_user_id="B"><mxCell vertex="1" parent="1"/></object></root></mxGraphModel>'; // NEW
    const canvas = { shareId: 'project', diagramId: 'diagram', coordinatorDeviceId: 'A', coordinatorPublicKey: A.publicKey, genesisCoordinatorPublicKey: A.publicKey, members: [{ deviceId: 'A', userId: 'A', publicKey: A.publicKey }, { deviceId: 'B', userId: 'B', publicKey: B.publicKey }] }; // NEW
    const offer = hostingFixture(hostingScope(canvas), { at }); // NEW
    const command = (state, user, fields, timestamp = at) => applyCoordinationCommand(state, { id: 'intent', userId: user, deviceId: user, at: timestamp, coordination: fields }, canvas); // NEW
    return { state: { xml }, canvas, ...offer, command }; // NEW
} // NEW
test('hosted offers require exact project genesis, scope, operator signature and receiving worker consent', () => { // NEW
    const f = fixture(), scope = hostingScope(f.canvas); verifyHosting(f.hosting, scope); // NEW
    assert.throws(() => verifyHosting(f.hosting, { ...scope, id: 'other' }), /scope-bound/); // NEW
    assert.throws(() => verifyHosting(f.hosting, { ...scope, anchor: hostingKeys().publicKey }), /scope-bound/); // NEW
    const forged = structuredClone(f.hosting); forged.offer.payload.paidThrough += DAY; assert.throws(() => verifyHosting(forged, scope), /scope-bound/); // NEW
    const missing = structuredClone(f.hosting); missing.acceptance.signature = 'AA=='; assert.throws(() => verifyHosting(missing, scope), /accepted/); // NEW
}); // NEW
test('only an administrator may admit hosting; consent never creates an editing member or changes XML', () => { // NEW
    const f = fixture(), command = { operation: 'hosting', revision: 0, hosting: f.hosting }; // NEW
    assert.throws(() => f.command(f.state, 'B', command), /administrator/); // NEW
    const state = f.command(f.state, 'A', command); assert.equal(state.xml, f.state.xml); assert.equal(f.canvas.members.length, 2); // NEW
    assert.equal(state.coordination.hosting.approvedBy, 'A'); validateCoordinationState(state, f.canvas); // NEW
    assert.ok(coordinatorCandidates(f.canvas, state.xml, [], state).some(item => item.source === 'hosted' && item.rank === 1)); // NEW
    assert.throws(() => f.command(state, 'A', command), /revision/); // NEW
}); // NEW
test('disabling selection preserves replication, while accepted hosting withdrawal removes the replica', () => { // NEW
    const f = fixture(), state = f.command(f.state, 'A', { operation: 'hosting', revision: 0, hosting: f.hosting }); // NEW
    const disabled = f.command(state, 'A', { operation: 'policy', revision: 1, policy: { community: false, hosted: false, preset: 'availability' } }); // NEW
    assert.equal(coordinatorCandidates(f.canvas, disabled.xml, [], disabled).some(item => item.source === 'hosted'), false); // NEW
    assert.equal(backupReplicationPeers(f.canvas, disabled).length, 1); // NEW
    const withdrawn = f.command(disabled, 'A', { operation: 'hosting', revision: 2, hosting: { enabled: false } }); // NEW
    assert.equal(backupReplicationPeers(f.canvas, withdrawn).length, 0); assert.equal(hostingCoverage(withdrawn.coordination.hosting, at).state, 'retained'); // NEW
}); // NEW
test('fourteen-day grace and the separate thirty-day retention boundary are exact', () => { // NEW
    const f = fixture(), end = f.hosting.offer.payload.paidThrough; // NEW
    assert.equal(hostingCoverage(f.hosting, end - 1).state, 'active'); assert.equal(hostingCoverage(f.hosting, end).state, 'grace'); // NEW
    assert.equal(hostingCoverage(f.hosting, end + HOSTING_GRACE_MS - 1).accepting, true); // NEW
    assert.equal(hostingCoverage(f.hosting, end + HOSTING_GRACE_MS).state, 'retained'); // NEW
    assert.equal(hostingCoverage(f.hosting, end + HOSTING_GRACE_MS + HOSTING_RETENTION_MS).state, 'expired'); // NEW
    const community = hostingFixture({ kind: 'community', id: 'community', anchor: 'genesis' }, { at }); // NEW
    assert.equal(hostingCoverage(community.hosting, at + 500 * DAY).accepting, true); // NEW
}); // NEW
test('coverage renewal cannot regress or silently replace an approved service or worker', () => { // NEW
    const f = fixture(), scope = hostingScope(f.canvas), renewed = hostingFixture(scope, { at, paidThrough: at + 3 * DAY, revision: 2, operator: f.operator, worker: f.worker }); // NEW
    assert.equal(updateHosting(f.hosting, renewed.hosting, scope, at, true).offer.payload.revision, 2); // NEW
    assert.throws(() => updateHosting(renewed.hosting, f.hosting, scope, at, true), /regressed/); // NEW
    const changed = hostingFixture(scope, { at, revision: 3, operator: f.operator }); assert.throws(() => updateHosting(f.hosting, changed.hosting, scope, at, true), /authority/); // NEW
}); // NEW
test('source preferences rank hosting with other nonpreferred sources instead of treating it as project-owned', () => { // NEW
    const state = { coordination: { at, policyRevision: 1, policy: { community: true, hosted: true, preset: 'project-first' }, reports: {} } }; // NEW
    const rows = [{ deviceId: 'A', source: 'hosted' }, { deviceId: 'B', source: 'community' }, { deviceId: 'C', source: 'project' }]; // NEW
    assert.deepEqual(rankCoordinationCandidates(rows, state).map(item => item.deviceId), ['C', 'A', 'B']); // NEW
    state.coordination.policy.preset = 'community-first'; assert.deepEqual(rankCoordinationCandidates(rows, state).map(item => item.deviceId), ['B', 'A', 'C']); // NEW
    state.coordination.policy.preset = 'availability'; assert.deepEqual(rankCoordinationCandidates(rows, state).map(item => item.deviceId), ['A', 'B', 'C']); // NEW
}); // NEW

test('active hosted withdrawal is fenced in the accepted reducer, not only the renderer', () => { // NEW
    const f = fixture(), state = f.command(f.state, 'A', { operation: 'hosting', revision: 0, hosting: f.hosting }); f.canvas.coordinatorDeviceId = f.hosting.offer.payload.deviceId; f.canvas.coordinatorPublicKey = f.worker.publicKey; // NEW
    assert.throws(() => f.command(state, 'A', { operation: 'hosting', revision: 1, hosting: { enabled: false } }), /Hand off/); // NEW
    assert.throws(() => f.command(state, 'A', { operation: 'policy', revision: 1, policy: { community: false, hosted: false, preset: 'availability' } }), /Hand off/); // NEW
}); // NEW

test('a directory-hosting role cannot be reused as generic community project-backup consent', () => { // NEW
    const f = fixture(); assert.throws(() => verifyBackupConsent({ role: { deviceId: 'hosted-worker', publicKey: f.worker.publicKey, source: 'hosted' } }, f.canvas, f.state.xml), /does not authorize project replication/); // NEW
}); // NEW
