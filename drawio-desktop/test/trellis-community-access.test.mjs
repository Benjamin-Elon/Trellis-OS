/** Request account resolution follows signature/scope verification in applyCommunityAccess. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import { communityRequestAccount } from '../src/main/trellis-community-access.js'; // NEW
import { eligibleCommunityRequestSource } from '../src/main/trellis-garden-community-service.js'; // NEW
const request = { actorIdentityId: 'bob', data: { workerId: 'proposed-worker', name: 'Bob' } }; // NEW

test('administrator recovery reuses the unique account and preserves owner-workspace and agreement bindings', () => { // NEW
    const user = { id: 'original-worker', portableIdentityId: 'bob', name: 'Original Bob', disabled: true, admin: false }, state = { store: { users: [user], invites: [] }, agreements: [{ ownerUserId: 'original-worker', ownerIdentityId: 'bob' }] }; // NEW
    assert.throws(() => communityRequestAccount(state, request, { admin: true }, 10), /Review and reactivate/); user.disabled = false; // CHANGE: access requests consume an explicitly reviewed reactivation instead of silently lifting suspension.
    const recovered = communityRequestAccount(state, request, { admin: true }, 10); assert.equal(recovered, user); assert.equal(recovered.id, 'original-worker'); assert.equal(recovered.disabled, false); assert.equal(state.store.users.length, 1); assert.equal(state.agreements[0].ownerUserId, recovered.id); assert.equal(recovered.admin, false); // NEW
}); // NEW

test('scoped access managers cannot re-enable suspended accounts', () => { // NEW
    const user = { id: 'original-worker', portableIdentityId: 'bob', disabled: true }, state = { store: { users: [user] } }; // NEW
    assert.throws(() => communityRequestAccount(state, request, { admin: false }, 10), /Only a project administrator/); assert.equal(user.disabled, true); assert.equal(state.store.users.length, 1); // NEW
}); // NEW

test('recovery preserves pending invitation checks and new requests create one non-admin account', () => { // NEW
    const user = { id: 'original-worker', portableIdentityId: 'bob', disabled: true }, state = { store: { users: [user], invites: [{ status: 'pending', pendingUserId: user.id }] } }; // NEW
    assert.throws(() => communityRequestAccount(state, request, { admin: true }, 10), /pending project invitation/); assert.equal(user.disabled, true); // NEW
    const fresh = { store: { users: [], invites: [] } }, created = communityRequestAccount(fresh, request, { admin: false }, 10); assert.equal(created.id, request.data.workerId); assert.equal(created.admin, false); assert.equal(communityRequestAccount(fresh, request, { admin: false }, 20), created); assert.equal(fresh.store.users.length, 1); // NEW
}); // NEW

test('paired request submission chooses a currently approved source garden and excludes detached or stale bindings', () => { // NEW
    const device = { deviceId: 'current-device', publicKey: 'current-key' }, proof = (generation, devices) => ({ payload: { binding: { communityId: 'community', generation }, members: [{ identityId: 'bob', devices }] } }); // NEW
    const other = proof('first', [{ deviceId: 'other-device', publicKey: 'other-key' }]), eligible = proof('second', [device]), detached = proof('detached', [device]); // NEW
    const current = { members: new Set(['bob']), community: { id: 'community' }, gardens: [{ anchor: { shareId: 'first' }, bindingGeneration: 'first' }, { anchor: { shareId: 'second' }, bindingGeneration: 'second' }], evidence: new Map([['detached', detached], ['first', other], ['second', eligible]]) }; // NEW
    assert.equal(eligibleCommunityRequestSource(current, 'bob', device), eligible); eligible.payload.binding.generation = 'old-binding'; assert.equal(eligibleCommunityRequestSource(current, 'bob', device), null); // NEW
    assert.equal(eligibleCommunityRequestSource(current, 'another-identity', device), null); assert.equal(eligibleCommunityRequestSource(current, 'bob', { ...device, publicKey: 'wrong-key' }), null); // NEW
}); // NEW


test('access requests retain reviewed contact omissions and preserve an existing approved profile', () => { // NEW
    const profile = globalThis.TrellisPersonalProfile.snapshot({ displayName: 'Garden Bob', email: '', phone: '555', aboutMe: 'Volunteer' }), incoming = { ...request, data: { ...request.data, projectProfile: profile } }, state = { store: { users: [], invites: [] } }; // NEW
    const created = communityRequestAccount(state, incoming, { admin: false }, 10); assert.deepEqual(created.projectProfile, profile); assert.equal(created.email, undefined); // NEW
    communityRequestAccount(state, { ...incoming, data: { ...incoming.data, projectProfile: globalThis.TrellisPersonalProfile.snapshot({ phone: 'Other' }) } }, { admin: false }, 20); assert.deepEqual(created.projectProfile, profile); // NEW
    const oldMember = { id: 'old', name: 'Old Bob', portableIdentityId: 'bob' }, existing = { store: { users: [oldMember], invites: [] } }; communityRequestAccount(existing, incoming, { admin: false }, 10); assert.deepEqual(oldMember.projectProfile, profile); assert.equal(oldMember.name, 'Old Bob'); // NEW
}); // NEW
