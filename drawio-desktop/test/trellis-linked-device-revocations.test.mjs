/** Device cleanup has the original garden membership boundary and exposes no private identity metadata. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import crypto from 'node:crypto'; // NEW
import { inspectDiagram } from '../src/main/trellis-share-protocol.js'; // NEW
import { linkedIdentityRevocations, linkedDeviceRetirement, linkedDeviceRevoked, retireLinkedMembers } from '../src/main/trellis-linked-device-revocations.js'; // NEW
const key = () => crypto.generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }); // NEW

function fixture() { // NEW
    const members = [{ deviceId: 'owner-device', userId: 'owner', publicKey: key() }, ...['first', 'second'].map(deviceId => ({ deviceId, userId: 'delegate', publicKey: key() }))]; // NEW
    const users = { usersEnabled: true, users: [{ id: 'owner', admin: true, portableIdentityId: 'owner-identity' }, { id: 'delegate', portableIdentityId: 'delegate-identity' }] }, attributes = value => JSON.stringify(value).replaceAll('"', '&quot;'); // NEW
    const parsed = inspectDiagram('<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + attributes(users) + '"><mxCell parent="0"/></object><object id="garden" garden_module="1" trellis_owner_user_id="owner" trellis_access_grants_json="' + attributes([{ userId: 'delegate', preset: 'gardener', capabilities: ['manage_seed_exchange'] }]) + '"><mxCell parent="1"/></object></root></mxGraphModel>'); // CHANGE
    const canvas = { coordinatorDeviceId: 'owner-device', members, retiredMembers: [] }, revocation = { deviceId: 'second', publicKey: members[2].publicKey, revocationId: 'identity-revocation' }; // NEW
    return { canvas, parsed, revocation, request: { deviceId: 'first', actorUserId: 'delegate', identityId: 'delegate-identity', revocations: [revocation] } }; // NEW
} // NEW

test('a current non-administrator garden representative may retire its own account device without removing anyone else', () => { // NEW
    const f = fixture(), result = linkedDeviceRetirement(f.canvas, f.parsed, f.request, Date.now()); // NEW
    assert.deepEqual(result.members.map(member => member.deviceId), ['owner-device', 'first']); assert.equal(result.revocations[0].identityId, 'delegate-identity'); assert.equal(result.revocations[0].userId, 'delegate'); assert.equal(f.canvas.members.length, 3); // NEW
}); // NEW

test('retirement rejects borrowed accounts, keys, unapproved devices, private metadata and coordinator removal', () => { // NEW
    const f = fixture(), retire = request => linkedDeviceRetirement(f.canvas, f.parsed, request, Date.now()); // NEW
    assert.throws(() => retire({ ...f.request, identityId: 'owner-identity' }), /current approved/); // NEW
    assert.throws(() => retire({ ...f.request, deviceId: 'unapproved' }), /current approved/); // NEW
    assert.throws(() => retire({ ...f.request, revocations: [{ ...f.revocation, publicKey: key() }] }), /another account/); // NEW
    assert.throws(() => retire({ ...f.request, revocations: [{ ...f.revocation, deviceId: 'owner-device', publicKey: f.canvas.members[0].publicKey }] }), /another account/); // NEW
    assert.throws(() => retire({ ...f.request, revocations: [{ ...f.revocation, credential: 'PRIVATE VERIFIER' }] }), /Only public/); // NEW
    assert.throws(() => retire({ ...f.request, revocations: [f.revocation, f.revocation] }), /distinct/); // NEW
    assert.throws(() => linkedDeviceRetirement({ ...f.canvas, coordinatorDeviceId: 'second' }, f.parsed, f.request, Date.now()), { code: 'COORDINATOR_HANDOFF_REQUIRED' }); // NEW
}); // NEW

test('revocation fences enrollment that has not arrived and retains the existing accepted cutoff across restart and duplicate maintenance', () => { // NEW
    const f = fixture(), request = { ...f.request, revocations: [{ deviceId: 'not-yet-enrolled', publicKey: key(), revocationId: 'earlier-revocation' }] }, retirement = linkedDeviceRetirement(f.canvas, f.parsed, request, Date.now()); // NEW
    assert.deepEqual(retirement.members, f.canvas.members); const position = { epoch: 'accepted-epoch', sequence: 42 }; // NEW
    const retiredMembers = retireLinkedMembers([], retirement.revocations, position, 100); // NEW
    assert.equal(linkedDeviceRevoked({ retiredMembers: JSON.parse(JSON.stringify(retiredMembers)) }, 'not-yet-enrolled', 'delegate', 'delegate-identity'), true); // NEW
    assert.equal(linkedDeviceRevoked({ retiredMembers }, 'not-yet-enrolled', 'owner', 'owner-identity'), false); // NEW
    assert.equal(retiredMembers[0].acceptedThrough, 42); assert.equal(retiredMembers[0].epoch, position.epoch); // NEW
    assert.deepEqual(retireLinkedMembers(retiredMembers, retirement.revocations, { epoch: 'newer', sequence: 100 }, 200), retiredMembers); // NEW
}); // NEW

test('identity projection contains only explicit accepted removal references and no credentials or personal history', () => { // NEW
    const publicKey = key(), device = { id: 'personal-second', syncthingId: 'sharing-second', sharingPublicKey: publicKey, publicKey: { privateMarker: 'PRIVATE IDENTITY FIELD' } }; // NEW
    const identity = { revoked: [device.id], records: [{ payload: { kind: 'genesis', device: { id: 'first' }, credential: 'PRIVATE VERIFIER' } }, { payload: { kind: 'add-device', device } }, { payload: { kind: 'remove-device', id: 'revoke-z', deviceId: device.id } }, { payload: { kind: 'remove-device', id: 'revoke-a', deviceId: device.id } }], pending: [{ payload: { kind: 'remove-device', id: 'not-accepted', deviceId: 'first' } }] }; // NEW
    const result = linkedIdentityRevocations(identity); assert.deepEqual(result, [{ deviceId: 'sharing-second', publicKey, revocationId: 'revoke-a' }]); assert.equal(JSON.stringify(result).includes('PRIVATE'), false); // NEW
    assert.deepEqual(linkedIdentityRevocations({ ...identity, revoked: [] }), []); // NEW
}); // NEW
