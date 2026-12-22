/** Real cryptography exercises portable envelopes, public projection and the durable opaque carrier. */ // NEW
import test from 'node:test';
import { messageJpeg } from './helpers/message-photo.mjs'; // NEW
import '../drawio/src/main/webapp/js/trellis-identity-protocol.js'; // NEW: match Field's script order before loading encrypted storage.
import { compactPhotos } from '../android-companion/www/field-community-store.js'; // NEW

test('photo storage evicts downloaded ciphertext before offline drafts and pending or failed sends', () => { // NEW
    const data = { photoCache: {}, drafts: { 'photos:thread': [{ dataUrl: { hash: 'draft' }, thumbnail: { hash: 'preview' } }] },
        requests: { send: { body: {}, photoHashes: ['send'] }, failed: { failedEnvelope: {}, photoHashes: ['failed'] } } };
    for (const hash of ['draft','preview','send','failed','download']) data.photoCache[hash] = { size: 16 * 1024 * 1024, at: 0 };
    compactPhotos(data);
    assert.deepEqual(Object.keys(data.photoCache), ['draft','preview','send','failed']);
    assert.throws(() => compactPhotos(data, [{ hash: 'new', value: { data: 'ciphertext' } }]), /full/);
});
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import '../drawio/src/main/webapp/js/trellis-content-policy.js'; // NEW
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { canonical, digest, signRecord, verifyRecord } from '../src/main/trellis-share-protocol.js';
import { memberConversationId, memberGroupKey } from '../src/main/trellis-member-messages.js';
import { createPublicCatalog } from '../src/main/trellis-public-catalog.js';
import { publicationClaim } from '../src/main/trellis-public-proof.js'; // NEW
import { publicationLocation } from '../src/main/trellis-garden-community-service.js'; // NEW
import { mobileOffers } from '../src/main/trellis-mobile-gateway.js'; // NEW
import { verifyCommunityRecord, createCommunityClient, mergePreferences } from '../android-companion/www/field-community.js'; // CHANGE
import { navigationState } from '../android-companion/www/field-navigation.js';
import { browseOffers } from '../android-companion/www/field-community-ui.js'; // NEW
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
test('mobile offers label free seeds, paid lots and swaps distinctly',()=>{
    const terms=[{kind:'sale',price:{amount:0}},{kind:'sale',price:{amount:4,currency:'USD'}},{kind:'barter'}];
    const exchangeListings=terms.map((terms,i)=>({type:'offer',id:'offer'+i,terms}));
    const rows=mobileOffers({community:{id:'home'},exchangeListings});
    assert.deepEqual(rows.map(row=>row.terms),['Free','4 USD','Swap']);
});
test('mobile offers omit hidden CSA programs and private pickup details', () => { // NEW
    const program = { type: 'program', name: 'Autumn', operator: 'publisher', pickupDates: [{ address: 'restricted' }] };
    const offers = mobileOffers({ community: { id: 'home' }, exchangeListings: {
        live: { ...program, id: 'live', visible: true }, hidden: { ...program, id: 'hidden', visible: false }
    } });
    assert.deepEqual(offers.map(row => row.offerId), ['live']);
    assert.equal(JSON.stringify(offers).includes('restricted'), false);
});
test('member results replace matching public previews before category, city and distance filtering', () => { // NEW
    const home = { latitude: 40, longitude: -105 };
    const row = { communityId: 'local', type: 'seed', id: 'a', offerId: 'a', title: 'Carrots', city: 'North City', cityId: 'near' };
    const communities = { local: { status: 'joined', context: { member: true }, offers: [row] } };
    const previews = [{ ...row, title: 'Old title', distanceKm: 600 }, { ...row, type: 'wanted', communityId: 'distant', distanceKm: 10 }];
    const all = browseOffers(communities, previews, {}, home, new Map([['near', home]]));
    assert.equal(all.length, 2); assert.equal(all[0].distanceKm, 0); assert.equal(all[0].title, 'Carrots');
    assert.equal(browseOffers(communities, previews, { type: 'seed', city: 'north', communityId: 'local' }, home).length, 1);
    assert.equal(browseOffers(communities, previews, { query: 'old' }, home).length, 0);
    communities.local.status = 'removed';
    assert.equal(browseOffers(communities, previews, { type: 'seed' }, home)[0].title, 'Old title');
});
test('signed per-device preferences merge monotonically, reject tampering and retry failed native writes', async () => { // NEW
    const { phoneParticipant } = await import('./helpers/phone-participant.mjs');
    const { client, session, db, nativeCall } = await phoneParticipant('https://example.invalid');
    const authority = await identity.reduceEvents(session.account.events, session.account.identityId);
    const id = 'a'.repeat(64);
    await client.preference('read', id, 8); await client.preference('muted', id, true);
    await assert.rejects(client.syncPreferences([], authority), /Unexpected native/);
    const records = [];
    const restarted = createCommunityClient({ db, session: () => session, nativeCall(method, input) {
        if (method !== 'writeMemberPreferences') return nativeCall(method, input);
        records.push({ relative: 'member-preferences/phone-device.json', value: JSON.parse(input.text) });
    } });
    await restarted.syncPreferences([], authority);
    assert.equal(records[0].value.payload.read[id], 8);
    assert.equal(await verifyCommunityRecord(records[0].value, authority.devices[0].sharingPublicKey), true);
    const fresh = createCommunityClient({ db: { get: () => null, put: () => {} }, session: () => session, nativeCall });
    const forged = structuredClone(records); forged[0].value.payload.read[id] = 90;
    await fresh.syncPreferences(forged, authority);
    await fresh.syncPreferences(records, { ...authority, devices: [] });
    assert.deepEqual((await fresh.view()).read, {});
    await fresh.syncPreferences(records, authority);
    const local = await fresh.view();
    assert.equal(local.read[id], 8); assert.equal(local.muted[id], true);
    mergePreferences(local, { clock: 1, read: { [id]: 1 }, muteVersions: { [id]: { clock: 1, value: false, deviceId: 'z' } } });
    assert.equal(local.read[id], 8); assert.equal(local.muted[id], false);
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
    const jpeg = messageJpeg; // CHANGE
    const photo = { dataUrl: jpeg, thumbnail: jpeg }, output = await wire.photoAssets([photo], 'member-chat-test');
    await assert.rejects(wire.photoAssets([{ ...photo, dataUrl: 'data:image/jpeg;base64,YQ==' }], 'member-chat-test'), /photo/);
    await assert.rejects(wire.photoAssets([photo, photo, photo, photo], 'member-chat-test'), /three/);
    for (const [name, size] of [['thumbnail', 131072], ['dataUrl', 2097152]]) {
        const oversized = Buffer.alloc(size + 1);
        Buffer.from(jpeg.split(',')[1], 'base64').copy(oversized);
        oversized.set([255,217], size - 1);
        await assert.rejects(wire.photoAssets([{ ...photo, [name]: 'data:image/jpeg;base64,' + oversized.toString('base64') }], 'member-chat-test'), /photo/);
    }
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
    const cities = [{ city_id: 1, city_name: 'North City', latitude: 42, longitude: -105 }, { city_id: 2, city_name: 'South City', latitude: 39, longitude: -105 }]; // CHANGE
    const entry = { id: 'community', type: 'community', title: 'Community', ...publicationLocation(cities, '1'), revision: 1, listed: true };
    assert.throws(() => publicationLocation(cities, 'unlisted'), /catalog home city/);
    let now = Date.now(); // NEW: check replay and expiry without waiting on the clock.
    const reopen = () => createPublicCatalog({ root, now: () => now, authorizePublication: async input => { if (input.proof !== 'accepted') throw Error('Proof required'); return { entry: input.entry, anchor: 'genesis', route: owner.endpoint }; } });
    let catalog = reopen();
    async function claim(entry, capability, signer = owner) {
        const { challenge } = await catalog.publish({ kind: 'mobile-publication-challenge', publicationId: entry.id });
        const request = { publicationId: entry.id, entry, proof: 'accepted', route: owner.endpoint, challenge, capabilityHash: digest(capability) };
        return { ...request, ownership: signer.sign(publicationClaim(request)) };
    }
    await assert.rejects(catalog.publish({ publicationId: entry.id, entry }), /Proof required/);
    const published = { capability: crypto.randomBytes(32).toString('base64url') }; // CHANGE
    await assert.rejects(catalog.publish({ publicationId: entry.id, entry, proof: 'accepted' }), { status: 426 });
    await assert.rejects(catalog.publish(await claim(entry, published.capability, phone)), /ownership signature/);
    const expired = await claim(entry, published.capability);
    now += 120001;
    await assert.rejects(catalog.publish(expired), /fresh coordinator challenge/);
    const first = await claim(entry, published.capability);
    await assert.rejects(catalog.publish({ ...first, capabilityHash: digest('substitution') }), /ownership signature/);
    const competing = await claim(entry, 'different');
    assert.equal('capability' in await catalog.publish(first), false);
    await assert.rejects(catalog.publish(first), /fresh coordinator challenge/);
    await assert.rejects(catalog.publish(competing), /fresh coordinator challenge/);
    const interrupted = await claim(entry, 'different');
    await catalog.drain();
    catalog = reopen();
    await assert.rejects(catalog.publish(interrupted), /fresh coordinator challenge/);
    assert.deepEqual(await catalog.pending(entry.id, published.capability), { rows: [] });
    assert.equal((await catalog.search({ query: 'city' })).rows.length, 1);
    const nearby = { ...entry, ...publicationLocation(cities, '2'), id: 'near', title: 'Zucchini' }; // NEW
    const near = { capability: crypto.randomBytes(32).toString('base64url') }; // CHANGE
    await catalog.publish(await claim(nearby, near.capability));
    const found = await catalog.search({ latitude: 39, longitude: -105 });
    assert.equal(found.rows[0].id, nearby.id); assert.equal(found.rows[0].distanceKm, 0);
    assert.ok(found.rows[1].distanceKm > 300);
    assert.deepEqual((await catalog.search({ city: 'south', limit: 1 })).rows.map(row => row.id), ['near']); // NEW
    assert.equal((await catalog.search({ communityId: 'community', city: 'north' })).total, 1);
    await assert.rejects(catalog.search({ latitude: 100, longitude: 30 }), { status: 400 });
    await catalog.publish(await claim({ ...nearby, listed: false, revision: 2 }, 'rotated')); // CHANGE
    await assert.rejects(catalog.pending(nearby.id, near.capability), /Coordinator authorization/);
    assert.deepEqual(await catalog.pending(nearby.id, 'rotated'), { rows: [] });
    const request = phone.sign({ kind: 'mobile-community-request', id: 'request', scopeId: entry.id, deviceId: phone.id, replyEndpoint: phone.endpoint, envelope: { encrypted: true } });
    const submitted = await catalog.submit(entry.id, request); assert.deepEqual(await catalog.submit(entry.id, request), submitted);
    await assert.rejects(catalog.pending(entry.id, submitted.reply), /Coordinator authorization/);
    assert.equal((await catalog.pending(entry.id, published.capability)).rows.length, 1);
    await assert.rejects(catalog.result(entry.id, 'request', published.capability), /Reply authorization/);
    const response = owner.sign({ kind: 'response', id: 'request', encrypted: true });
    await catalog.respond(entry.id, published.capability, 'request', response); assert.deepEqual((await catalog.result(entry.id, 'request', submitted.reply)).response, response);
    await assert.rejects(catalog.publish({ publicationId: entry.id, entry: { ...entry, title: 'Fork' }, proof: 'accepted' }), /regressed or diverged/);
    await catalog.publish(await claim({ ...entry, revision: 2, listed: false }, published.capability)); // CHANGE
    assert.equal((await catalog.search()).rows.length, 0); await assert.rejects(catalog.detail(entry.id), /unavailable/); // CHANGE
    assert.equal((await catalog.submit(entry.id, phone.sign({ ...request.payload, id: 'new-request' }))).requestId, 'new-request'); // NEW: existing pinned community routes keep delivering after directory unlisting.
    assert.deepEqual((await catalog.result(entry.id, 'request', submitted.reply)).response, response);
    await catalog.acknowledge(entry.id, 'request', submitted.reply); await catalog.acknowledge(entry.id, 'request', submitted.reply); assert.equal((await catalog.pending(entry.id, published.capability)).rows.length, 1); // CHANGE
    const blob = { data: 'ciphertext', iv: 'iv' }, hash = digest(canonical(blob)); // NEW: expired objects release quota even when their community is idle.
    now = Date.now();
    await catalog.putBlob(entry.id, hash, blob, published.capability);
    await assert.rejects(catalog.blob(entry.id, hash), { status: 403 }); // NEW
    await assert.rejects(catalog.blob(entry.id, hash, submitted.reply), { status: 403 });
    assert.deepEqual(await catalog.blob(entry.id, hash, published.capability), blob);
    const upload = await catalog.putBlob(entry.id, hash, { authorize: 'upload' }, published.capability); // NEW
    const download = await catalog.putBlob(entry.id, hash, { authorize: 'download' }, published.capability); // NEW
    await assert.rejects(catalog.blob(entry.id, hash, upload.token), { status: 403 });
    await assert.rejects(catalog.blob(entry.id, 'a'.repeat(64), download.token), { status: 403 });
    await assert.rejects(catalog.putBlob(entry.id, hash, blob, download.token), { status: 403 });
    await assert.rejects(catalog.putBlob(entry.id, hash, { authorize: 'download' }, upload.token), { status: 403 });
    assert.deepEqual(await catalog.blob(entry.id, hash, download.token), blob);
    const again = await catalog.submit(entry.id, request);
    await catalog.respond(entry.id, published.capability, 'request', response);
    now += 31 * 86400000;
    await catalog.sweep();
    await assert.rejects(catalog.result(entry.id, 'request', again.reply), { status: 410 });
    assert.deepEqual((await catalog.pending(entry.id, published.capability)).rows, []);
    await assert.rejects(catalog.blob(entry.id, hash, published.capability), { status: 404 }); // CHANGE
    assert.notEqual((await catalog.submit(entry.id, request)).reply, again.reply);
}); // NEW

test('delivery quotas reserve mail capacity and stale previews disappear independently of membership', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-delivery-budget-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    let now = 500;
    const owner = await device('owner'), phone = await device('phone');
    const entry = { id: 'scope', type: 'community', title: 'Brief', listed: true, revision: 1 };
    const catalog = createPublicCatalog({ root, now: () => now, maxRequests: 1, requestTtl: 500, previewTtl: 100,
        scopeBytes: 16, authorizePublication: async () => ({ entry, anchor: 'anchor', route: owner.endpoint }) });
    const { challenge } = await catalog.publish({ kind: 'mobile-publication-challenge', publicationId: entry.id });
    const input = { challenge, publicationId: entry.id, proof: 'verified', route: owner.endpoint, capabilityHash: digest('owner') };
    await catalog.publish({ ...input, ownership: owner.sign(publicationClaim(input)) });
    const message = id => phone.sign({ kind: 'mobile-community-request', id, scopeId: entry.id, deviceId: phone.id,
        replyEndpoint: phone.endpoint, envelope: { encrypted: true } });
    const blob = { data: 'encrypted', iv: 'nonce' };
    await assert.rejects(catalog.putBlob(entry.id, digest(canonical(blob)), blob, 'owner'), { status: 429 });
    await catalog.submit(entry.id, message('a'));
    now += 101;
    assert.deepEqual((await catalog.search()).rows, []);
    await assert.rejects(catalog.detail(entry.id), { status: 404 });
    await assert.rejects(catalog.submit(entry.id, message('b')), { status: 429 });
    now += 500;
    assert.equal((await catalog.submit(entry.id, message('b'))).requestId, 'b');
});

test('a full page of unanswerable operations cannot starve later deliveries', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-fair-mail-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const owner = await device('owner');
    const entry = { id: 'fair', type: 'community', title: 'Fair', listed: true, revision: 1 };
    const catalog = createPublicCatalog({ root, authorizePublication: async () => ({ entry, anchor: 'anchor', route: owner.endpoint }) });
    const { challenge } = await catalog.publish({ kind: 'mobile-publication-challenge', publicationId: entry.id });
    const input = { challenge, publicationId: entry.id, proof: 'verified', route: owner.endpoint, capabilityHash: digest('owner') };
    await catalog.publish({ ...input, ownership: owner.sign(publicationClaim(input)) });
    for (const name of ['one','two','three']) {
        const phone = await device(name);
        for (let i = 0; i < 12; i++) await catalog.submit(entry.id, phone.sign({ kind: 'mobile-community-request',
            id: name + '-' + i, scopeId: entry.id, deviceId: phone.id, replyEndpoint: phone.endpoint, envelope: { encrypted: true } }));
    }
    const first = await catalog.pending(entry.id, 'owner'), second = await catalog.pending(entry.id, 'owner');
    assert.equal(first.rows.length, 32);
    assert.equal(new Set([...first.rows, ...second.rows].map(row => row.payload.id)).size, 36);
});
