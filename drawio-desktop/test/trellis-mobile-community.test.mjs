/** Real cryptography exercises portable envelopes, public projection and the durable opaque carrier. */ // NEW
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { canonical, digest, signRecord, verifyRecord } from '../src/main/trellis-share-protocol.js';
import { memberConversationId, memberGroupKey } from '../src/main/trellis-member-messages.js';
import { createPublicCatalog } from '../src/main/trellis-public-catalog.js';
import { verifyCommunityRecord } from '../android-companion/www/field-community.js';
import { navigationState } from '../android-companion/www/field-navigation.js';
const identity = globalThis.TrellisIdentityProtocol, wire = globalThis.TrellisMobileCommunity;
async function device(id) {
    const keys = crypto.generateKeyPairSync('ed25519'), exchange = await identity.keyPair('ECDH'), publicKey = keys.publicKey.export({ type: 'spki', format: 'pem' });
    const sign = payload => signRecord({ ...payload, authorDeviceId: id }, keys.privateKey);
    return { id, keys, exchange, sign, endpoint: await wire.endpoint({ deviceId: id, publicKey, exchangeKey: exchange.publicKey, schema: 3 }, sign) };
}

test('one navigation keeps work local and hides Work for identities without packages', () => {
    assert.deepEqual(navigationState('work', 'garden', false), { destination: 'communities', workTab: 'garden', destinations: ['communities', 'messages', 'exchange'] });
    assert.deepEqual(navigationState('messages', 'invalid', true), { destination: 'messages', workTab: 'work', destinations: ['communities', 'messages', 'exchange', 'work'] });
});
test('phone and desktop conversation hashes and transport signatures agree', async () => {
    const group = { kind: 'community', id: 'community', anchor: 'genesis' }, participants = ['alice', 'bob'];
    const result = await wire.conversation(group, participants);
    assert.equal(result.groupKey, memberGroupKey(group)); assert.equal(result.conversationId, memberConversationId(group, participants));
    const alice = await device('alice'); assert.equal(await verifyCommunityRecord(alice.endpoint, alice.endpoint.payload.publicKey), true);
    const forged = structuredClone(alice.endpoint); forged.payload.exchangeKey.x = 'forged'; assert.equal(await verifyCommunityRecord(forged, alice.endpoint.payload.publicKey), false);
});
test('participant envelopes reject tampering and exclude a different device', async () => {
    const [alice, bob, outsider] = await Promise.all(['alice', 'bob', 'outsider'].map(device));
    const sealed = await wire.seal({ text: 'Private message' }, [alice.endpoint, bob.endpoint], 'member-chat-test', alice.endpoint, alice.sign, 3);
    assert.equal(verifyRecord(sealed, alice.endpoint.payload.publicKey), true);
    assert.deepEqual(await wire.open(sealed, 'member-chat-test', bob.id, bob.exchange.privateKey, verifyCommunityRecord), { text: 'Private message' });
    assert.equal(await wire.open(sealed, 'member-chat-test', outsider.id, outsider.exchange.privateKey, verifyCommunityRecord), null);
    const forged = structuredClone(sealed); forged.payload.body.data = forged.payload.body.data.slice(0, -4) + 'AAAA';
    await assert.rejects(wire.open(forged, 'member-chat-test', bob.id, bob.exchange.privateKey, verifyCommunityRecord), /Invalid private/);
});
test('photo manifests authenticate separate encrypted content and permit photo-only bodies', async () => {
    const photo = { dataUrl: 'data:image/jpeg;base64,YQ==', thumbnail: 'data:image/jpeg;base64,Yg==' }, output = await wire.photoAssets([photo], 'member-chat-test');
    assert.equal(output.assets.length, 2); assert.equal(canonical(output.assets).includes(photo.dataUrl), false);
    const body = wire.messageBody({ text: '', photos: output.manifests }); assert.equal(body.version, 2);
    assert.equal(await wire.openPhoto(body.photos[0].dataUrl, output.assets[0].value), photo.dataUrl);
    await assert.rejects(wire.openPhoto(body.photos[0].dataUrl, output.assets[1].value), /differs/);
    assert.throws(() => wire.messageBody({ text: '' }), /Add text/);
});
test('public projection excludes arbitrary private fields and rejects invalid coordinates', () => {
    const source = { id: 'community', type: 'community', title: 'Community', description: 'Welcome', city: 'City', revision: 1, listed: true, members: ['secret'], address: 'private', license: { email: 'secret' } };
    const publicEntry = wire.publicEntry(source); assert.equal('members' in publicEntry, false); assert.equal('address' in publicEntry, false); assert.equal('license' in publicEntry, false);
    assert.throws(() => wire.publicEntry({ ...source, latitude: 100, longitude: 0 }), /coordinates/);
});
test('public catalog pins accepted revisions, separates capabilities and preserves exact retries', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-public-catalog-')); t.after(() => fs.rm(root, { recursive: true, force: true }));
    const [owner, phone] = await Promise.all(['owner', 'phone'].map(device));
    const entry = { id: 'community', type: 'community', title: 'Community', city: 'City', revision: 1, listed: true };
    const catalog = createPublicCatalog({ root, authorizePublication: async input => { if (input.proof !== 'accepted') throw Error('Proof required'); return { entry: input.entry, anchor: 'genesis', route: owner.endpoint }; } });
    await assert.rejects(catalog.publish({ publicationId: entry.id, entry }), /Proof required/);
    const published = await catalog.publish({ publicationId: entry.id, entry, proof: 'accepted' });
    assert.equal((await catalog.search({ query: 'city' })).rows.length, 1);
    const request = phone.sign({ kind: 'mobile-community-request', id: 'request', scopeId: entry.id, deviceId: phone.id, replyEndpoint: phone.endpoint, envelope: { encrypted: true } });
    const submitted = await catalog.submit(entry.id, request); assert.deepEqual(await catalog.submit(entry.id, request), submitted);
    await assert.rejects(catalog.pending(entry.id, submitted.reply), /Coordinator authorization/);
    assert.equal((await catalog.pending(entry.id, published.capability)).rows.length, 1);
    await assert.rejects(catalog.result(entry.id, 'request', published.capability), /Reply authorization/);
    const response = owner.sign({ kind: 'response', id: 'request', encrypted: true });
    await catalog.respond(entry.id, published.capability, 'request', response); assert.deepEqual((await catalog.result(entry.id, 'request', submitted.reply)).response, response);
    await assert.rejects(catalog.publish({ publicationId: entry.id, entry: { ...entry, title: 'Fork' }, proof: 'accepted' }), /regressed or diverged/);
    await catalog.publish({ publicationId: entry.id, entry: { ...entry, revision: 2, listed: false }, proof: 'accepted', capability: published.capability });
    assert.equal((await catalog.search()).rows.length, 0); await assert.rejects(catalog.detail(entry.id), /unavailable/); // CHANGE
    assert.equal((await catalog.submit(entry.id, phone.sign({ ...request.payload, id: 'new-request' }))).requestId, 'new-request'); // NEW: existing pinned community routes keep delivering after directory unlisting.
    assert.deepEqual((await catalog.result(entry.id, 'request', submitted.reply)).response, response);
    await catalog.acknowledge(entry.id, 'request', submitted.reply); await catalog.acknowledge(entry.id, 'request', submitted.reply); assert.equal((await catalog.pending(entry.id, published.capability)).rows.length, 1); // CHANGE
}); // NEW
