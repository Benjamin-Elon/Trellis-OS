/** Link delivery uses real HTTPS-protocol clients, encryption and identity signatures; accepted directory policy remains authoritative. */ // NEW
import test from 'node:test'; // NEW
import { communityDirectoryDevices } from '../src/main/trellis-coordinator-policy.js';
import assert from 'node:assert/strict'; // NEW
import crypto from 'node:crypto'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import { createExchangeBroker, createExchangeHttpServer } from '../src/main/trellis-exchange-broker.js'; // NEW
import { createInvitationExchanges } from '../src/main/trellis-invitation-exchanges.js'; // NEW
import { applyCommunityMembership, effectiveCommunityMembers } from '../src/main/trellis-community-membership.js'; // NEW
import { canonical, digest, signRecord } from '../src/main/trellis-share-protocol.js'; // NEW
const I = globalThis.TrellisIdentityProtocol; // NEW
async function person(id) { // NEW
    const personal = await I.keyPair(), pair = crypto.generateKeyPairSync('ed25519'), publicKey = pair.publicKey.export({ type: 'spki', format: 'pem' }), deviceId = 'transport-' + id; // NEW
    const genesis = await I.sign({ schema: 1, id: 'genesis-' + id, identityId: id, kind: 'genesis', author: 'personal-' + id, parents: [], publicAuthority: 1, privateEventHash: 'a'.repeat(64), username: id, credential: { public: true }, device: { id: 'personal-' + id, publicKey: personal.publicKey, sharingPublicKey: publicKey, syncthingId: deviceId, kind: 'desktop', name: id + ' computer' } }, personal.privateKey); // NEW
    const proof = { version: 2, identityId: id, genesisHash: await I.fingerprint(genesis.payload), records: [genesis] }, session = { identityId: id, generation: 1, username: id }, sign = async value => signRecord({ ...value, authorDeviceId: deviceId }, pair.privateKey); // NEW
    return { proof, sign, identities: { requireReadySession: async () => {}, session: () => session, publicAuthority: async () => proof, transport: async () => ({ communities: { sign } }) } }; // NEW
} // NEW
test('community approval survives service restart and revoked links invalidate copied pending requests', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-invitation-')), broker = await createExchangeBroker({ root: path.join(root, 'broker') }), server = createExchangeHttpServer({ broker }); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); // NEW
    const baseUrl = 'http://127.0.0.1:' + server.address().port, admin = await person('admin'), alice = await person('alice'), services = []; // NEW
    t.after(async () => { for (const service of services) await service.stop(); await new Promise(resolve => server.close(resolve)); await broker.stop(); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const genesis = await admin.sign({ kind: 'community-genesis' }), entry = { id: 'community', genesis, genesisHash: digest(canonical(genesis)) }; // NEW
    let state = { community: { id: 'community', admissionPolicy: { admission: 'approval', inviters: 'administrators' } }, members: new Set(['admin']), administrators: ['admin'], gardens: [], evidence: new Map() }; // NEW
    async function apply(kind, data, id = crypto.randomUUID()) { const record = await admin.sign({ id, kind, actorIdentityId: 'admin', data }); state = { ...state, ...applyCommunityMembership(state, record, { isAdmin: true, signedMember: true, coordinator: { acceptedAt: Date.now() }, genesisHash: entry.genesisHash }) }; state.members = effectiveCommunityMembers(state, ['admin']); } // NEW
    const delivered = new Set(); const communities = { // CHANGE
        async membership(input) { if (input.operation === 'revoke') { await apply('member-revoke-invite', { invitationId: input.invitationId }); return { ok: true }; } const invitationId = crypto.randomUUID(), invitationSecret = crypto.randomBytes(32).toString('base64url'), expiresAt = Date.now() + 7 * 86400000; await apply('member-invite', { secretHash: digest(invitationSecret), issuedAt: Date.now(), expiresAt }, invitationId); const acceptedId = Object.keys(state.communityInvitations).at(-1); return { invitation: { version: 1, kind: 'community-invitation', entry, invitationId: acceptedId, invitationSecret, expiresAt } }; }, // NEW
        async deliverMembershipRequest(input) { const id = digest(canonical(input.request)); if (!delivered.has(id)) { await apply('member-request', { request: input.request, at: Date.now() }); delivered.add(id); } return { state: state.members.has(input.request.payload.identityProof.identityId) ? 'admitted' : 'pending', entry }; } // CHANGE: model the domain service's stable durable submission ID rather than replaying accepted mutations.
    }; // NEW
    let installationAttempts = 0; function service(person, extra = {}) { const value = createInvitationExchanges({ root: path.join(root, person === admin ? 'owner' : person.proof.identityId), baseUrl, allowLoopback: true, identities: person.identities, communities: { ...communities, async createMembershipRequest({ invitation }) { return person.sign({ version: 1, id: crypto.randomUUID(), kind: 'community-member-request', communityId: entry.id, communityAnchor: entry.genesisHash, identityProof: person.proof, invitationId: invitation.invitationId, invitationSecret: invitation.invitationSecret }); }, async installMembership({ entry: installed }) { assert.equal(installed.genesisHash, entry.genesisHash); if (++installationAttempts === 1) return { state: 'waiting' }; return { state: state.members.has(person.proof.identityId) ? 'joined' : 'pending' }; } }, protect: async value => Buffer.from(value).toString('base64'), unprotect: async value => Buffer.from(value, 'base64').toString(), ...extra }); services.push(value); return value; } // NEW
    let owner = service(admin), recipient = service(alice); const invite = await owner.createCommunity({ communityId: entry.id }); // NEW
    assert.equal((await recipient.preview({ link: invite.link })).label.length > 0, true); await recipient.accept({ link: invite.link }); await owner.poll({ id: invite.id }); // NEW
    assert.equal((await recipient.poll({ id: invite.id })).phase, 'pending'); assert.equal(state.members.has('alice'), false); // NEW
    const requestId = Object.keys(state.communityMemberRequests)[0]; await apply('member-approve', { requestId, at: Date.now() }); // NEW
    await owner.stop(); await recipient.stop(); owner = service(admin); recipient = service(alice); await owner.poll({ id: invite.id }); assert.equal((await recipient.poll({ id: invite.id })).phase, 'admitted'); assert.equal((await recipient.poll({ id: invite.id })).phase, 'joined'); // CHANGE: delayed directory installation retries without another request or admission. // NEW
    const bob = await person('bob'), forwarded = service(bob), another = await owner.createCommunity({ communityId: entry.id }); await forwarded.accept({ link: another.link }); await owner.poll({ id: another.id }); // NEW
    const copiedRequest = Object.keys(state.communityMemberRequests)[0]; assert.ok(copiedRequest); await owner.revoke({ id: another.id }); // NEW
    await assert.rejects(apply('member-approve', { requestId: copiedRequest, at: Date.now() }), /revoked/); assert.equal(state.members.has('bob'), false); // NEW
    await assert.rejects(recipient.preview({ link: another.link }), error => error.status === 410); // NEW
}); // NEW

test('independent member computers replicate the directory without granting garden or phone transport', () => {
    const state = {
        members: new Set(['visitor']), gardens: [],
        explicitMembers: {
            visitor: { devices: [{ deviceId: 'desktop' }, { deviceId: 'phone', mobile: true }] },
            former: { devices: [{ deviceId: 'removed' }] }
        }
    };
    assert.deepEqual(communityDirectoryDevices(state), ['desktop']);
    state.members.delete('visitor');
    assert.deepEqual(communityDirectoryDevices(state), []);
    state.members.add('visitor');
    state.explicitMembers.visitor.devices = [{ deviceId: 'replacement' }];
    assert.deepEqual(communityDirectoryDevices(state), ['replacement']);
    assert.deepEqual(state.gardens, []);
});
