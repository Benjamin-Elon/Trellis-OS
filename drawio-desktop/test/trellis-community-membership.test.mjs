/** Independent admission uses real identity and transport signatures, without a source garden. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import crypto from 'node:crypto'; // NEW
import { applyCommunityMembership, verifyCommunityIdentity, effectiveCommunityMembers, assertCommunityDeviceRemoval, communityAdmissionResult } from '../src/main/trellis-community-membership.js'; // CHANGE
import { canonical, digest, signRecord } from '../src/main/trellis-share-protocol.js'; // NEW
import { communityDevices } from '../src/main/trellis-coordinator-policy.js'; // NEW
import { memberPrincipals } from '../src/main/trellis-member-messages.js'; // NEW
const identity = globalThis.TrellisIdentityProtocol; // NEW
function transport(id) { const pair = crypto.generateKeyPairSync('ed25519'); return { deviceId: id, publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) }; } // NEW
async function person(id) { // NEW
    const keys = await identity.keyPair(), desktop = transport('desktop-' + id); // NEW
    const genesis = await identity.sign({ schema: 1, id: 'genesis-' + id, identityId: id, kind: 'genesis', parents: [], author: 'identity-device-' + id, device: { id: 'identity-device-' + id, publicKey: keys.publicKey, sharingPublicKey: desktop.publicKey, syncthingId: desktop.deviceId, kind: 'desktop' }, username: id, publicAuthority: 1, privateEventHash: 'a'.repeat(64), credential: { public: true } }, keys.privateKey); // NEW
    return { keys, desktop, proof: { version: 2, identityId: id, genesisHash: digest(identity.canonical(genesis.payload)), records: [genesis] } }; // NEW
} // NEW
const initial = admission => ({ community: { id: 'community', admissionPolicy: { admission, inviters: 'administrators' } }, members: new Set(['admin']), administrators: ['admin'], gardens: [], evidence: new Map() }); // NEW
const coordinator = transport('coordinator'); // NEW

test('coordinator relays a newly approved phone only for the current pinned or cross-signed member', async () => { // NEW
    const alice = await person('alice'), initialProof = alice.proof;
    const admitted = apply(initial('open'), command('member-request', { request: request(alice) }));
    const mobile = transport('android'), exchange = await identity.keyPair('ECDH'), phone = await identity.keyPair();
    const device = { id: 'phone', syncthingId: mobile.deviceId, sharingPublicKey: mobile.publicKey,
        publicKey: phone.publicKey, kind: 'android', fieldExchangeKey: exchange.publicKey };
    const addition = await identity.sign({ schema: 1, id: 'enroll', kind: 'add-device', identityId: 'alice', parents: ['genesis-alice'],
        author: 'identity-device-alice', device, publicAuthority: 1, privateEventHash: 'b'.repeat(64) }, alice.keys.privateKey);
    const proof = { ...initialProof, records: [...initialProof.records, addition] };
    const refresh = value => command('member-refresh', { request: request({ desktop: mobile, proof: value }, { purpose: 'device-refresh' }) });
    const updated = apply(admitted, refresh(proof));
    assert.equal(updated.explicitMembers.alice.devices.length, 2);
    assert.throws(() => apply(initial('open'), refresh(proof)), /admitted/);
    assert.throws(() => apply(admitted, command('member-request', refresh(proof).payload.data)), /cannot request/);
    const removed = apply(admitted, command('member-remove', { identityId: 'alice' }, 'admin'), true);
    assert.throws(() => apply(removed, refresh(proof)), /reinstate/);
    const derived = { ...initial('approval'), members: new Set(['admin', 'alice']), memberDevices: [{ ...alice.desktop, identityId: 'alice' }] };
    assert.throws(() => apply(derived, refresh(proof)), /cross-signed/);
    const attestation = signRecord({ version: 1, kind: 'identity-authority', authorDeviceId: alice.desktop.deviceId,
        identityId: 'alice', genesisHash: proof.genesisHash }, alice.desktop.privateKey);
    const paired = apply(derived, refresh({ ...proof, attestations: [attestation] }));
    assert.equal(paired.explicitMembers.alice.derivedOnly, true);
    assert.equal(effectiveCommunityMembers(paired, ['alice']).has('alice'), true);
    assert.equal(effectiveCommunityMembers(paired, []).has('alice'), false);
});
function command(kind, data, actor = null) { return signRecord({ id: crypto.randomUUID(), kind, actorIdentityId: actor, authorDeviceId: actor ? 'admin-device' : coordinator.deviceId, data }, coordinator.privateKey); } // NEW
function request(person, extra = {}) { return signRecord({ version: 1, id: crypto.randomUUID(), kind: 'community-member-request', communityId: 'community', communityAnchor: 'anchor', identityProof: person.proof, authorDeviceId: person.desktop.deviceId, ...extra }, person.desktop.privateKey); } // NEW
const apply = (state, record, admin = false) => { const next = { ...state, ...applyCommunityMembership(state, record, { isAdmin: admin, signedMember: admin, coordinator: { ...coordinator, acceptedAt: record.payload.data.at ?? record.payload.data.issuedAt ?? 100 }, genesisHash: 'anchor' }) }; next.members = effectiveCommunityMembers(next, ['admin']); return next; }; // NEW

test('open admission creates a full community principal without granting any project membership', async () => { // NEW
    const alice = await person('alice'), state = apply(initial('open'), command('member-request', { at: 100, request: request(alice) })); // NEW
    assert.equal(state.members.has('alice'), true); assert.equal(state.gardens.length, 0); // NEW
    assert.deepEqual(communityDevices(state).map(device => device.userId), ['alice']); // NEW
    assert.equal(memberPrincipals(state, null, 'community')[0].id, 'alice'); // NEW
}); // NEW
test('request admission requires approval without an invitation and phones cannot replace an administrator computer', async () => { // NEW
    const alice = await person('alice'), exchange = await identity.keyPair('ECDH'), original = alice.proof.records[0];
    const genesis = await identity.sign({ ...original.payload, device: { ...original.payload.device, kind: 'android', fieldExchangeKey: exchange.publicKey } }, alice.keys.privateKey);
    alice.proof = { ...alice.proof, genesisHash: digest(identity.canonical(genesis.payload)), records: [genesis] };
    const signed = request(alice); let state = apply(initial('request'), command('member-request', { at: 100, request: signed }));
    assert.equal(state.members.has('alice'), false); assert.equal(!!state.communityMemberRequests[signed.payload.id], true);
    state = apply(state, command('member-approve', { at: 101, requestId: signed.payload.id }, 'admin'), true);
    assert.equal(state.members.has('alice'), true); assert.equal(communityDevices(state)[0].mobile, true);
    assert.throws(() => assertCommunityDeviceRemoval({ ...state, administrators: ['admin', 'alice'] }, 'admin', [], communityDevices(state)), /last administrator computer/);
}); // NEW

test('approval policy queues an invited identity and consumption follows durable admission', async () => { // NEW
    const alice = await person('alice'), token = 'private invitation secret'; let state = initial('approval'); // NEW
    const invite = command('member-invite', { secretHash: digest(token), issuedAt: 1, expiresAt: 1000 }, 'admin'); // NEW
    state = apply(state, invite, true); const signed = request(alice, { invitationId: invite.payload.id, invitationSecret: token }); // NEW
    state = apply(state, command('member-request', { at: 100, request: signed })); // NEW
    assert.equal(state.members.has('alice'), false); assert.equal(state.communityInvitations[invite.payload.id].consumedBy, null); // NEW
    state = apply(state, command('member-approve', { at: 101, requestId: signed.payload.id }, 'admin'), true); // NEW
    assert.equal(state.members.has('alice'), true); assert.equal(state.communityInvitations[invite.payload.id].consumedBy, 'alice'); // NEW
    const bob = await person('bob'); assert.throws(() => apply(state, command('member-request', { at: 102, request: request(bob, { invitationId: invite.payload.id, invitationSecret: token }) })), /consumed/); // NEW
}); // NEW
test('administrative removal overrides project membership and public joining until reinstatement', async () => { // NEW
    const alice = await person('alice'); let state = apply(initial('open'), command('member-request', { at: 100, request: request(alice) })); // NEW
    state = apply(state, command('member-remove', { identityId: 'alice' }, 'admin'), true); // NEW
    assert.equal(effectiveCommunityMembers(state, ['admin', 'alice']).has('alice'), false); // NEW
    assert.throws(() => apply(state, command('member-request', { at: 101, request: request(alice) })), /reinstate/); // NEW
    state = apply(state, command('member-reinstate', { identityId: 'alice' }, 'admin'), true); assert.equal(state.members.has('alice'), true); // NEW
    assert.throws(() => apply(state, command('member-remove', { identityId: 'admin' }, 'admin'), true), /last administrator/); // NEW
}); // NEW
test('current policy, invitation expiry, identity signatures and community generation are authoritative', async () => { // NEW
    const alice = await person('alice'), state = initial('open'), signed = request(alice); // NEW
    signed.payload.identityProof.records[0].payload.username = 'forged'; assert.throws(() => verifyCommunityIdentity(signed.payload.identityProof), /signature/); // NEW
    const bob = await person('bob'); assert.throws(() => apply(state, command('member-request', { at: 1, request: request(bob, { communityAnchor: 'replacement' }) })), /Invalid community/); // NEW
    assert.throws(() => apply(initial('invitation'), command('member-request', { at: 1, request: request(bob) })), /valid community invitation/); // NEW
}); // NEW
test('an existing project identity requires a transport cross-signature before adding a new independent device', async () => { // NEW
    const original = await person('alice'), counterfeit = await person('alice'), state = { ...initial('open'), memberDevices: [{ identityId: 'alice', ...original.desktop }] }; // NEW
    assert.throws(() => apply(state, command('member-request', { at: 100, request: request(counterfeit) })), /cross-signed/); // NEW
    original.proof.attestations = [signRecord({ version: 1, kind: 'identity-authority', identityId: 'alice', genesisHash: original.proof.genesisHash, authorDeviceId: original.desktop.deviceId }, original.desktop.privateKey)]; // NEW
    const admitted = apply(state, command('member-request', { at: 100, request: request(original) })); assert.equal(admitted.members.has('alice'), true); // NEW
    const forged = structuredClone(counterfeit.proof); forged.attestations = original.proof.attestations; assert.throws(() => verifyCommunityIdentity(forged), /transport authority binding/); // NEW
}); // NEW
test('voluntary device removal preserves at least one eligible administrator computer', () => { // NEW
    const state = initial('approval'), devices = [{ userId: 'admin', deviceId: 'last-computer' }]; // NEW
    assert.throws(() => assertCommunityDeviceRemoval(state, 'admin', ['phone'], devices), /last administrator computer/); // NEW
    assert.doesNotThrow(() => assertCommunityDeviceRemoval(state, 'admin', ['last-computer'], devices)); // NEW
    assert.doesNotThrow(() => assertCommunityDeviceRemoval({ ...state, administrators: ['admin', 'successor'] }, 'admin', [], [...devices, { userId: 'successor', deviceId: 'other-computer' }])); // NEW
}); // NEW
test('expired and consumed invitations do not permanently exhaust the live admission index', () => { // NEW
    const state = { ...initial('approval'), communityInvitations: Object.fromEntries(Array.from({ length: 512 }, (_, index) => ['old-' + index, { expiresAt: 100, consumedBy: index % 2 ? 'former-recipient' : null }])) }; // NEW
    const next = apply(state, command('member-invite', { secretHash: digest('fresh'), issuedAt: 101, expiresAt: 1000 }, 'admin'), true); assert.equal(Object.keys(next.communityInvitations).length, 1); // NEW
}); // NEW
test('automatic result delivery waits for durable admission and rejects a conflicting identity root', async () => { // NEW
    const alice = await person('alice'), signed = request(alice), admitted = apply(initial('open'), command('member-request', { at: 100, request: signed })); // NEW
    assert.equal(communityAdmissionResult(admitted, signed, null, null), 'pending'); assert.equal(communityAdmissionResult(admitted, signed, {}, null), 'admitted'); // NEW
    assert.equal(communityAdmissionResult({ ...admitted, pending: [] }, signed, {}, null), 'admitted'); // NEW
    assert.equal(communityAdmissionResult({ ...admitted, pending: [signed] }, signed, {}, null), 'pending');
    assert.equal(communityAdmissionResult({ ...admitted, pending: true }, signed, {}, null), 'pending');
    assert.equal(communityAdmissionResult(admitted, signed, null, { outcome: { status: 'rejected' } }), 'denied'); // NEW
    const counterfeit = await person('alice'); assert.equal(communityAdmissionResult(admitted, request(counterfeit), {}, null), 'denied'); // NEW
}); // NEW
test('invitation admission and member-created invitations follow both independent policies at commit', async () => { // NEW
    const alice = await person('alice'), policy = { admission: 'invitation', inviters: 'members' }; let state = { ...initial('invitation'), community: { id: 'community', admissionPolicy: policy } }; // NEW
    const invite = command('member-invite', { issuedAt: 1, expiresAt: 1000, secretHash: digest('secret') }, 'admin'); state = apply(state, invite, true); state = apply(state, command('member-request', { at: 100, request: request(alice, { invitationId: invite.payload.id, invitationSecret: 'secret' }) })); assert.equal(state.members.has('alice'), true); // NEW
    const memberInvite = command('member-invite', { issuedAt: 101, expiresAt: 1000, secretHash: digest('member-secret') }, 'alice'), options = { isAdmin: false, signedMember: true, coordinator: { acceptedAt: 101 }, genesisHash: 'anchor' }; // NEW
    assert.ok(applyCommunityMembership(state, memberInvite, options).communityInvitations[memberInvite.payload.id]); // NEW
    assert.throws(() => applyCommunityMembership({ ...state, community: { ...state.community, admissionPolicy: { ...policy, inviters: 'administrators' } } }, memberInvite, options), /cannot issue/); // NEW
    const departed = apply(state, command('member-leave', { identityId: 'alice' }, 'alice'), true); assert.equal(departed.members.has('alice'), false); const reopened = { ...departed, community: { ...departed.community, admissionPolicy: { admission: 'open', inviters: 'administrators' } } }; assert.equal(apply(reopened, command('member-request', { at: 102, request: request(alice) })).members.has('alice'), true); // NEW
}); // NEW
