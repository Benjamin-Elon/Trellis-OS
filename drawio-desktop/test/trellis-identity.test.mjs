import { testHomeCity, testLicense } from './helpers/home-city.mjs'; // CHANGE
// NEW: Device-targeted setup, credential changes, branch resolution, and isolation.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto'; // NEW: test encryption is injected; these tests never access real OS credentials.
import vm from 'node:vm'; // NEW
import { createIdentityService } from '../src/main/trellis-identity-service.js';
import { createDeviceConnections } from '../src/main/trellis-device-connections.js'; // NEW
import { createExchangeBroker, createExchangeHttpServer } from '../src/main/trellis-exchange-broker.js'; // NEW
import { createJournalReadStore, journalPostUnread } from '../src/main/trellis-journal-read-state.js'; // NEW
const p = globalThis.TrellisIdentityProtocol;

test('Field reconciles signed desktop metadata, rejects tampering and writes compatible profile updates', async t => { // NEW
    const { signedMetadata, savePhoneProfile } = await import('../android-companion/www/field-identity.js');
    const a = await fixture(t, 'mobile-metadata');
    await a.service.create({ username: 'Alice', password: 'first-password', homeCityId: testHomeCity.cityId, license: testLicense });
    const { identityId } = a.service.session();
    await a.service.saveProfile({ ...a.service.session(), profile: { displayName: 'Alice A' } });
    const state = await a.service.state(identityId), records = [];
    for (const folder of ['reference-city', 'licenses', 'profiles']) {
        const directory = path.join(a.service.metadataRoot(identityId), folder);
        for (const file of await fs.readdir(directory)) records.push({ relative: folder + '/' + file, value: JSON.parse(await fs.readFile(path.join(directory, file), 'utf8')) });
    }
    const snapshots = await signedMetadata(state, records);
    assert.equal(snapshots.profile.payload.profile.displayName, 'Alice A');
    assert.equal(snapshots.homeCity.payload.city.cityId, testHomeCity.cityId);
    assert.equal(snapshots.license.payload.kind, 'license-acceptance');
    assert.deepEqual(await signedMetadata(state, records.reverse(), snapshots), {});
    const forged = structuredClone(records); forged[0].value.payload.time++;
    await assert.rejects(signedMetadata(state, forged), /signature/);
    const { phoneParticipant } = await import('./helpers/phone-participant.mjs');
    const { account, session } = await phoneParticipant('https://example.invalid');
    const writes = [];
    const details = { account, credentials: session.credentials, profile: { displayName: 'New name' }, city: { ...testHomeCity, cityId: 'second-home' },
        nativeCall: (method, data) => { assert.equal(method, 'writeRecord'); writes.push({ relative: data.relative, value: JSON.parse(data.text) }); } };
    await assert.rejects(savePhoneProfile({ ...details, active: () => false }), /identity changed/);
    assert.equal(writes.length, 0);
    await savePhoneProfile({ ...details, active: () => true });
    assert.equal(writes.length, 2);
    const updates = await signedMetadata(await p.reduceEvents(account.events, account.identityId), writes, account);
    assert.equal(updates.profile.payload.profile.displayName, 'New name');
    assert.equal(updates.homeCity.payload.city.cityId, 'second-home');
});

test('Android pairing signs one device, resumes the same encrypted setup and transfers only current directory pins', async t => { // NEW
    const { phonePairRequest } = await import('../android-companion/www/field-identity.js');
    const a = await fixture(t, 'paired-phone', { communityContexts: async id => ['private', 'archived', 'removed'].map(name => ({
        entry: { id: name, genesisHash: 'ab'.repeat(32), genesis: 'private proof' }, name,
        state: { archived: name === 'archived', members: new Set(name === 'removed' ? [] : [id]) }
    })) });
    await a.service.create({ username: 'Alice', password: 'first-password', homeCityId: testHomeCity.cityId, license: testLicense });
    const db = new Map();
    const request = await phonePairRequest({ db: { put: (key, row) => db.set(key, row) }, nativeCall(method, input) {
        if (method === 'createRequest') return { requestId: 'phone-request', syncthingId: 'phone-transport' };
        if (method === 'communityCrypto') {
            assert.equal(input.operation, 'stage');
            return { publicKey: 'phone-public', envelope: 'wrapped-private-key' };
        }
        assert.equal(method, 'protectPending');
        return input.text;
    } });
    const approval = { request, automatic: true, ...a.service.session() };
    const { setup } = await a.service.approvePairRequest(approval);
    assert.deepEqual((await a.service.approvePairRequest(approval)).setup, setup);
    const secrets = JSON.parse(db.get('request:phone-request').protectedKeys);
    assert.equal(JSON.stringify(request).includes(secrets.pendingKey), false);
    assert.equal(JSON.stringify(setup).includes('private proof'), false);
    const shared = await p.sharedKey(secrets.exchange, setup.payload.exchangeKey);
    const content = await p.open(setup.payload.envelope, shared, 'phone-request:' + request.payload.device.id);
    assert.deepEqual(content.communityPins, [{ id: 'private', name: 'private', genesisHash: 'ab'.repeat(32) }]);
    const authority = await p.reduceEvents(content.authorityRecords, setup.payload.identityId);
    assert.deepEqual(authority.devices.filter(d => d.syncthingId === 'phone-transport'), [request.payload.device]);
});

test('public device authority follows pairing and credential changes without exporting password envelopes', async t => { // NEW
    const a = await fixture(t, 'public-authority'), b = await fixture(t, 'public-authority-peer'); // NEW
    const created = await a.service.create({ username: 'Alice', password: 'first-password', homeCityId: testHomeCity.cityId, license: testLicense }); // NEW
    const first = await a.service.publicAuthority(); assert.equal(first.version, 2); // NEW
    assert.deepEqual(first.records[0].payload.credential, { public: true }); // NEW
    const { request } = await b.service.createPairRequest({ automatic: true }), { setup } = await a.service.approvePairRequest({ request, automatic: true, ...a.service.session() }); // NEW
    await b.service.importSetup({ setup, automatic: true }); const paired = await b.service.publicAuthority(); // NEW
    assert.equal(paired.genesisHash, first.genesisHash); assert.equal(paired.records.length, 2); // NEW
    await a.service.changePassword({ currentPassword: 'first-password', password: 'new-password' }); // NEW
    const changed = await a.service.publicAuthority(); assert.equal(changed.genesisHash, first.genesisHash); // NEW
    assert.equal(changed.records.some(record => record.payload.kind === 'password'), true); // NEW
    const text = JSON.stringify(changed); for (const privateField of ['PBKDF2', 'vaultKey', 'iterations', 'envelope', 'PRIVATE KEY']) assert.equal(text.includes(privateField), false); // NEW
    const reduced = await p.reduceEvents(changed.records, created.session.identityId); assert.equal(reduced.devices.length, 2); // NEW
}); // NEW

test('automatic enrollment is session-approved, remembered and fenced after revocation', async t => { // NEW
    const a = await fixture(t, 'automatic-author'), b = await fixture(t, 'automatic-requester'); // NEW
    await a.service.create({ username: 'Alice', password: 'first-password', homeCityId: testHomeCity.cityId, license: testLicense }); // NEW
    const { request } = await b.service.createPairRequest({ automatic: true }); // NEW
    await assert.rejects(a.service.approvePairRequest({ request }), /current connection session/); // NEW
    const input = { request, automatic: true, ...a.service.session() }, { setup } = await a.service.approvePairRequest(input); // NEW
    assert.equal(JSON.stringify(setup).includes('vaultKey'), false); // NEW
    const installed = await b.service.importSetup({ setup, automatic: true }); assert.equal(installed.session.username, 'Alice'); // NEW
    const restarted = b.restart(); await restarted.initialize(); assert.equal(restarted.session().identityId, installed.identityId); // NEW
    await a.service.removeDevice({ deviceId: installed.session.deviceId }); // NEW
    await assert.rejects(a.service.approvePairRequest(input), /revoked/); // NEW
    await syncEvents(a, b, installed.identityId); await restarted.refresh(); assert.equal(restarted.session(), null); // NEW
}); // NEW

test('broker pairing supports either initiating device and keeps enrollment keys out of public progress', async t => { // NEW
    for (const initialRole of ['author', 'requester']) { // NEW
        const a = await fixture(t, 'broker-author-' + initialRole), b = await fixture(t, 'broker-requester-' + initialRole); // NEW
        await a.service.create({ username: 'Alice', password: 'first-password', homeCityId: testHomeCity.cityId, license: testLicense }); // NEW
        const brokerRoot = path.join(a.root, 'isolated-broker'), broker = await createExchangeBroker({ root: brokerRoot }), server = createExchangeHttpServer({ broker }); // NEW
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); // NEW
        try { // NEW
            const baseUrl = 'http://127.0.0.1:' + server.address().port, service = f => createDeviceConnections({ root: path.join(f.root, 'connections'), identities: f.service, baseUrl, allowLoopback: true, protect: f.protectSession, unprotect: f.unprotectSession }); // NEW
            const author = service(a), requester = service(b), first = await (initialRole === 'author' ? author : requester).begin({ role: initialRole }); // NEW
            await (initialRole === 'author' ? requester : author).connect({ link: first.link }); // NEW
            if (initialRole === 'requester') await requester.poll(first); // NEW
            const review = await author.poll(first), waiting = await requester.poll(first); // NEW
            assert.equal(review.phase, 'review'); assert.equal(review.code, waiting.code); assert.equal(JSON.stringify(review).includes('privateKey'), false); // NEW
            await assert.rejects(author.approve({ id: first.id, code: 'incorrect' }), /matching code/); // NEW
            await author.approve({ id: first.id, code: review.code }); // NEW
            assert.equal((await requester.poll(first)).phase, 'complete'); assert.equal(b.service.session().username, 'Alice'); // NEW
            assert.equal((await author.poll(first)).phase, 'complete'); // NEW
        } finally { await new Promise(resolve => server.close(resolve)); await broker.stop(); } // NEW
    } // NEW
}); // NEW

test('journal progress merges paired-device reads and earliest baselines without trusting device clocks', async t => { // NEW
    const a = await fixture(t, 'journal-owner'), b = await fixture(t, 'journal-peer'); // NEW
    const created = await a.service.create({ username: 'Alice', password: 'first-password', homeCityId: testHomeCity.cityId, license: testLicense }); // NEW
    await pair(a, b); await b.service.unlock({ identityId: created.session.identityId, password: 'first-password' }); await syncEvents(a, b, created.session.identityId); // NEW
    const scope = { kind: 'project', id: 'garden', anchor: 'original-garden' }, first = createJournalReadStore({ identities: a.service }), second = createJournalReadStore({ identities: b.service }); // NEW
    await first.update(a.service.session(), scope, { baseline: 2, ordinals: [4] }); await second.update(b.service.session(), scope, { baseline: 8, ordinals: [9] }); // NEW
    const source = path.join(a.service.metadataRoot(created.session.identityId), 'journal-read-state'), target = path.join(b.service.metadataRoot(created.session.identityId), 'journal-read-state'); // NEW
    await fs.cp(source, target, { recursive: true }); await fs.cp(target, source, { recursive: true }); // NEW
    const merged = await first.update(a.service.session(), scope); assert.equal(merged.baseline, 2); // NEW
    assert.equal(journalPostUnread(merged, 3), true); assert.equal(journalPostUnread(merged, 4), false); assert.equal(journalPostUnread(merged, 9), false); // NEW
    assert.deepEqual(await second.update(b.service.session(), scope), merged); // NEW
    await a.service.removeDevice({ deviceId: b.service.session().deviceId }); assert.deepEqual(await first.update(a.service.session(), scope), merged); // NEW: later revocation preserves previously signed reads.
    assert.equal(await first.update(a.service.session(), { ...scope, anchor: 'replacement-garden' }), null); // NEW
    const obsolete = a.service.session(); await a.service.lock(); await a.service.unlock({ identityId: created.session.identityId, password: 'first-password' }); // NEW
    await assert.rejects(first.update(obsolete, scope, { ordinals: [3] }), /account changed/); // NEW
    const [directory] = await fs.readdir(source), [filename] = await fs.readdir(path.join(source, directory)), file = path.join(source, directory, filename), record = JSON.parse(await fs.readFile(file, 'utf8')); // NEW
    record.payload.progress.baseline = 1000; await fs.writeFile(file, JSON.stringify(record)); await assert.rejects(first.update(a.service.session(), scope), /signature/); // NEW
}); // NEW

test('journal acknowledgement failures retain durable progress for retry after restart', async t => { // NEW
    const f = await fixture(t, 'journal-recovery'), created = await f.service.create({ username: 'Alice', password: 'first-password', homeCityId: testHomeCity.cityId, license: testLicense, keepLoggedIn: true }); // NEW
    const scope = { kind: 'community', id: 'community', anchor: 'trusted-community' }, directory = path.join(f.service.metadataRoot(created.session.identityId), 'journal-read-state'); // NEW
    const store = createJournalReadStore({ identities: f.service }); await store.update(f.service.session(), scope, { baseline: 2 }); // NEW
    const rename = fs.rename; let fail = true; t.mock.method(fs, 'rename', async (from, to) => { if (fail && to.startsWith(directory + path.sep)) throw Object.assign(Error('Injected storage failure'), { code: 'ENOSPC' }); return rename(from, to); }); // NEW
    await assert.rejects(store.update(f.service.session(), scope, { ordinals: [3] })); fail = false; // NEW
    const restarted = f.restart(); await restarted.initialize(); const restored = await createJournalReadStore({ identities: restarted }).update(restarted.session(), scope); // NEW
    assert.equal(restored.baseline, 2); assert.equal(journalPostUnread(restored, 3), false); assert.equal(journalPostUnread(restored, 4), true); // NEW
}); // NEW

test('personal profiles are signed, paired, isolated and bound to the current login', async t => { // CHANGE
    const a = await fixture(t, 'profile'), b = await fixture(t, 'profile-peer'); // NEW
    const created = await a.service.create({ username: 'Alice', password: 'first-password', homeCityId: testHomeCity.cityId, license: testLicense }), auth = created.session; // NEW
    assert.deepEqual(await a.service.getProfile(auth), { profile: null, revision: null }); // CHANGE
    const photo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='; // NEW
    const profile = globalThis.TrellisPersonalProfile.normalize({ displayName: 'Alice Gardener', aboutMe: 'I grow food.\nI teach.', email: 'contact@example.test', phone: '+1 555 0100', website: 'garden.example.test/path?q=soil#beds', avatar: { version: '1', dataUrl: photo, editing: { sourceDataUrl: photo, shape: 'hexagon', centerX: 0.5, centerY: 0.5, zoom: 1 } } }); // CHANGE: signed storage and device pairing preserve the scheme-free website.
    await a.service.saveProfile({ ...auth, profile }); // NEW
    assert.deepEqual((await a.service.getProfile(auth)).profile, profile); // NEW
    await assert.rejects(a.service.saveProfile({ ...auth, generation: -1, profile }), /identity changed/); // NEW
    const connected = await pair(a, b); await b.service.unlock({ identityId: connected.identityId, password: 'first-password' }); // NEW
    assert.deepEqual((await b.service.getProfile(b.service.session())).profile, profile); // NEW
    await a.service.lock(); await assert.rejects(a.service.saveProfile({ ...auth, profile }), /Log in/); // NEW
    const bob = await a.service.create({ username: 'Bob', password: 'bob-password', homeCityId: testHomeCity.cityId, license: testLicense }); // NEW
    assert.deepEqual(await a.service.getProfile(bob.session), { profile: null, revision: null }); // CHANGE
    await assert.rejects(a.service.getProfile(auth), /identity changed/); // NEW
    await a.service.lock(); await a.service.unlock({ identityId: auth.identityId, password: 'first-password' }); // NEW
    await assert.rejects(a.service.saveProfile({ ...auth, profile }), /identity changed/); // NEW
    const directory = path.join(a.service.metadataRoot(auth.identityId), 'profiles'), [filename] = await fs.readdir(directory), record = JSON.parse(await fs.readFile(path.join(directory, filename), 'utf8')); // NEW
    record.payload.profile.phone = 'forged'; await fs.writeFile(path.join(directory, filename), JSON.stringify(record)); // NEW
    await assert.rejects(a.service.getProfile(a.service.session()), /signature/); // NEW
}); // NEW

test('profile save failure preserves the previous value and retry never creates another identity', async t => { // NEW
    const f = await fixture(t, 'profile-retry'), created = await f.service.create({ username: 'Alice', password: 'first-password', homeCityId: testHomeCity.cityId, license: testLicense }); // NEW
    const directory = path.join(f.service.metadataRoot(created.session.identityId), 'profiles'); await fs.writeFile(directory, 'injected unavailable directory'); // NEW
    await assert.rejects(f.service.saveProfile({ ...created.session, profile: { displayName: 'Alice', aboutMe: 'Hello' } })); // CHANGE
    await fs.unlink(directory); await f.service.saveProfile({ ...created.session, profile: { displayName: 'Alice', aboutMe: 'Hello' } }); // CHANGE
    assert.equal((await f.service.getProfile(created.session)).profile.aboutMe, 'Hello'); assert.equal((await f.service.list()).identities.length, 1); // NEW
    const logout = f.service.lock(), obsolete = f.service.saveProfile({ ...created.session, profile: { aboutMe: 'Obsolete' } }); await logout; await assert.rejects(obsolete, /Log in/); // NEW
}); // NEW

test('concurrent signed profile snapshots converge by the existing time and id ordering', async t => { // NEW
    const a = await fixture(t, 'profile-concurrent'), b = await fixture(t, 'profile-concurrent-peer'); // NEW
    const created = await a.service.create({ username: 'Alice', password: 'first-password', homeCityId: testHomeCity.cityId, license: testLicense }); // NEW
    await pair(a, b); await b.service.unlock({ identityId: created.session.identityId, password: 'first-password' }); await syncEvents(a, b, created.session.identityId); // NEW
    await Promise.all([a.service.saveProfile({ ...a.service.session(), profile: { displayName: 'Alice', aboutMe: 'First device' } }), b.service.saveProfile({ ...b.service.session(), profile: { displayName: 'Alice', aboutMe: 'Second device' } })]); // CHANGE
    const first = path.join(a.service.metadataRoot(created.session.identityId), 'profiles'), second = path.join(b.service.metadataRoot(created.session.identityId), 'profiles'); // NEW
    for (const name of await fs.readdir(first)) await fs.copyFile(path.join(first, name), path.join(second, name)); // NEW
    for (const name of await fs.readdir(second)) await fs.copyFile(path.join(second, name), path.join(first, name)); // NEW
    assert.deepEqual(await a.service.getProfile(a.service.session()), await b.service.getProfile(b.service.session())); // NEW
}); // NEW
test('personal acceptance follows its identity across pairing and cannot authorize a different person', async t => { // NEW
    const a = await fixture(t, 'personal-license'), b = await fixture(t, 'personal-license-peer'); // NEW
    const personal = { version: '3', termsVersion: '3', declaration: 'ordinary', name: 'Alice', email: 'alice@example.test', signature: 'Alice', oathCompletedAt: '2026-11-25T00:00:00Z' }; // NEW
    const alice = await a.service.create({ username: 'Alice', password: 'first-password', homeCityId: testHomeCity.cityId, license: personal }); // NEW
    const connected = await pair(a, b); await b.service.unlock({ identityId: connected.identityId, password: 'first-password' }); assert.deepEqual((await b.service.getStartupState()).license, personal); // NEW
    await a.service.lock(); assert.deepEqual(await a.service.getStartupState(), { session: null, licenseStatus: 'required', license: null }); // NEW
    await a.service.create({ username: 'Bob', password: 'bob-password', homeCityId: testHomeCity.cityId, license: testLicense }); // NEW
    assert.deepEqual((await a.service.getStartupState()).license, testLicense); await assert.rejects(a.service.acceptLicense({ ...alice.session, license: personal }), /identity changed/); // NEW
    await a.service.lock(); await a.service.unlock({ identityId: alice.session.identityId, password: 'first-password' }); assert.deepEqual((await a.service.getStartupState()).license, personal); // NEW
}); // NEW
test('startup requires signed identity licensing, not a device profile acknowledgement', async t => { // NEW
    const f = await fixture(t, 'license'); // NEW
    assert.deepEqual(await f.service.getStartupState(), { session: null, licenseStatus: 'required', license: null }); // NEW
    await assert.rejects(f.service.create({ username: 'Alice', password: 'first-password', homeCityId: testHomeCity.cityId }), /license and oath/); // NEW
    assert.equal((await f.service.list()).identities.length, 0); // NEW
    const created = await f.service.create({ username: 'Alice', password: 'first-password', homeCityId: testHomeCity.cityId, license: testLicense, keepLoggedIn: true }); // NEW
    assert.equal((await f.service.getStartupState()).licenseStatus, 'accepted'); await f.service.saveProfile({ ...created.session, profile: { displayName: 'Alice' } }); assert.deepEqual(await f.service.requireReadySession(), created.session); // CHANGE
    const restarted = f.restart(); await restarted.initialize(); assert.deepEqual((await restarted.getStartupState()).license, testLicense); // NEW
    const directory = path.resolve(f.service.metadataRoot(created.session.identityId), 'licenses'); assert.ok(directory.startsWith(path.resolve(f.root) + path.sep)); await fs.rm(directory, { recursive: true }); // NEW: simulate an existing identity created before identity-linked licensing.
    assert.equal((await f.service.getStartupState()).licenseStatus, 'required'); await assert.rejects(f.service.requireReadySession(), /license/); // NEW
    await assert.rejects(f.service.acceptLicense({ ...created.session, generation: -1, license: testLicense }), /identity changed/); // NEW
    await f.service.acceptLicense({ ...created.session, license: testLicense }); assert.deepEqual((await f.service.getStartupState()).license, testLicense); // NEW
    const [name] = await fs.readdir(directory), filename = path.join(directory, name), record = JSON.parse(await fs.readFile(filename, 'utf8')); record.payload.license.name = 'Forged'; await fs.writeFile(filename, JSON.stringify(record)); // NEW
    await assert.rejects(f.service.getStartupState(), /signature/); await assert.rejects(f.service.requireReadySession(), /signature/); // NEW
}); // NEW

test('paired setup carries licensing, and old packages require acceptance after authentication', async t => { // NEW
    const a = await fixture(t, 'license-owner'), b = await fixture(t, 'license-peer'), c = await fixture(t, 'old-license-peer'); // NEW
    const created = await a.service.create({ username: 'Alice', password: 'first-password', homeCityId: testHomeCity.cityId, license: testLicense }); // NEW
    const connected = await pair(a, b); await b.service.unlock({ identityId: connected.identityId, password: 'first-password' }); assert.deepEqual((await b.service.getStartupState()).license, testLicense); // NEW
    const directory = path.resolve(a.service.metadataRoot(created.session.identityId), 'licenses'); assert.ok(directory.startsWith(path.resolve(a.root) + path.sep)); await fs.rm(directory, { recursive: true }); // NEW
    const older = await pair(a, c); await c.service.unlock({ identityId: older.identityId, password: 'first-password' }); assert.equal((await c.service.getStartupState()).licenseStatus, 'required'); // NEW
    await c.service.acceptLicense({ ...c.service.session(), license: testLicense }); assert.equal((await c.service.getStartupState()).licenseStatus, 'accepted'); // NEW
}); // NEW

test('committed creation retains its licensed identity when transport setup fails', async t => { // NEW
    const f = await fixture(t, 'license-transport', { transportFactory: async () => ({ getTransportIdentity: async () => ({ deviceId: 'transport', publicKey: 'test' }), configureIdentityMetadata: async () => { throw new Error('Injected offline transport'); } }) }); // NEW
    const created = await f.service.create({ username: 'Alice', password: 'first-password', homeCityId: testHomeCity.cityId, license: testLicense }); // NEW
    assert.match(created.persistenceWarning, /identity was created.*offline transport/); assert.equal((await f.service.getStartupState()).licenseStatus, 'accepted'); assert.equal((await f.service.list()).identities.length, 1); // NEW
}); // NEW
async function fixture(t, name, overrides = {}) { // CHANGE: restart services against the same isolated profile and protection provider.
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-identity-' + name + '-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const storageKey = randomBytes(32); // NEW
    const options = { root, listCities: async () => [testHomeCity], transportFactory: async identityId => ({ getTransportIdentity: async () => ({ deviceId: name + '-' + identityId, publicKey: 'test-transport-public' }), configureIdentityMetadata: async () => ({ ok: true }), stop: async () => {} }), adoptTransport: async () => {}, protectPending: text => Buffer.from(text).toString('base64'), unprotectPending: text => Buffer.from(text, 'base64').toString(), ...overrides }; // CHANGE: transport fixtures also support revocation shutdown.
    options.protectSession ??= text => { const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', storageKey, iv); const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]); return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64'); }; // NEW
    options.unprotectSession ??= text => { const data = Buffer.from(text, 'base64'), decipher = createDecipheriv('aes-256-gcm', storageKey, data.subarray(0, 12)); decipher.setAuthTag(data.subarray(12, 28)); return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8'); }; // NEW
    const restart = overrides => createIdentityService({ listCities: async () => [testHomeCity], ...options, ...overrides }); // NEW
    return { root, service: restart(), restart, protectSession: options.protectSession, unprotectSession: options.unprotectSession }; // CHANGE: fixtures may rewrap tampered synthetic vault envelopes without accessing real OS storage.
}
async function syncEvents(from, to, identityId) {
    const source = path.join(from.service.metadataRoot(identityId), 'events');
    await fs.mkdir(path.join(to.service.metadataRoot(identityId), 'events'), { recursive: true });
    for (const name of await fs.readdir(source)) await fs.copyFile(path.join(source, name), path.join(to.service.metadataRoot(identityId), 'events', name));
}
async function pair(a, b) {
    const { request } = await b.service.createPairRequest({ deviceName: 'Second device' });
    const { setup } = await a.service.approvePairRequest({ request });
    const result = await b.service.importSetup({ setup, password: 'first-password' });
    return { request, setup, identityId: result.identityId };
}

test('new identity profile setup survives restart and pairing until a signed name is saved', async t => { // NEW
    const a = await fixture(t, 'required-profile'), b = await fixture(t, 'required-profile-peer'), created = await a.service.create({ username: 'Alice', password: 'first-password', homeCityId: testHomeCity.cityId, license: testLicense, keepLoggedIn: true }); // NEW
    assert.equal((await a.service.state(created.session.identityId)).genesis.payload.profileSetupVersion, 1); assert.equal((await a.service.getStartupState()).profileRequired, true); await assert.rejects(a.service.requireReadySession(), /personal profile/); // NEW
    await assert.rejects(a.service.saveProfile({ ...created.session, profile: { displayName: '   ' } }), /display name/); await assert.rejects(a.service.saveProfile({ ...created.session, profile: { displayName: 'x'.repeat(121) } }), /length/); // NEW
    const restarted = a.restart(); await restarted.initialize(); assert.equal((await restarted.getStartupState()).profileRequired, true); await assert.rejects(restarted.requireReadySession(), /personal profile/); // NEW
    await pair(a, b); await b.service.unlock({ identityId: created.session.identityId, password: 'first-password' }); assert.equal((await b.service.getStartupState()).profileRequired, true); await assert.rejects(b.service.requireReadySession(), /personal profile/); // NEW
    await restarted.saveProfile({ ...restarted.session(), profile: { displayName: 'Alice' } }); assert.equal((await restarted.getStartupState()).profileRequired, false); assert.deepEqual(await restarted.requireReadySession(), restarted.session()); // NEW
    const c = await fixture(t, 'completed-profile-peer'); await pair({ service: restarted }, c); await c.service.unlock({ identityId: created.session.identityId, password: 'first-password' }); assert.equal((await c.service.getStartupState()).profileRequired, false); assert.equal((await c.service.getProfile(c.service.session())).profile.displayName, 'Alice'); // NEW
    const again = a.restart(); await again.initialize(); assert.equal((await again.getStartupState()).profileRequired, false); await assert.rejects(again.saveProfile({ ...again.session(), profile: {} }), /display name/); // NEW
    const directory = path.join(again.metadataRoot(created.session.identityId), 'profiles'), [filename] = await fs.readdir(directory), record = JSON.parse(await fs.readFile(path.join(directory, filename), 'utf8')); record.payload.profile.displayName = 'Forged'; await fs.writeFile(path.join(directory, filename), JSON.stringify(record)); await assert.rejects(again.getStartupState(), /signature/); await assert.rejects(again.requireReadySession(), /signature/); // NEW
}); // NEW

test('historical signed identities without a setup marker remain ready without a profile', async t => { // NEW
    const f = await fixture(t, 'legacy-profile'), created = await f.service.create({ username: 'Legacy Alice', password: 'first-password', homeCityId: testHomeCity.cityId, license: testLicense }), identityId = created.session.identityId, state = await f.service.state(identityId); // NEW
    const vaultKey = await p.unlockPassword(state.genesis.payload.credential, 'first-password', identityId + ':' + state.genesis.payload.id), device = JSON.parse(await fs.readFile(path.join(f.root, identityId, 'device.json'), 'utf8')); // NEW
    const privateKey = await p.open(device.vault, vaultKey, identityId + ':' + device.deviceId), payload = { ...state.genesis.payload }; delete payload.profileSetupVersion; vaultKey.fill(0); // NEW: construct a valid historical fixture using only its synthetic password and signer.
    const genesis = await p.sign(payload, privateKey); await f.service.lock(); await fs.writeFile(path.join(f.service.metadataRoot(identityId), 'events', payload.id + '.json'), JSON.stringify(genesis)); // NEW
    const indexPath = path.join(f.root, 'identities.json'), index = JSON.parse(await fs.readFile(indexPath, 'utf8')); index[0].genesisHash = await p.fingerprint(genesis); await fs.writeFile(indexPath, JSON.stringify(index)); // NEW
    const legacy = f.restart(); await legacy.unlock({ identityId, password: 'first-password' }); assert.equal((await legacy.getStartupState()).profileRequired, false); assert.deepEqual(await legacy.requireReadySession(), legacy.session()); assert.equal((await legacy.getProfile(legacy.session())).profile, null); // NEW
}); // NEW
test('creation and targeted setup protect credentials and are resumable', async t => {
    const a = await fixture(t, 'a'), b = await fixture(t, 'b'), wrong = await fixture(t, 'wrong');
    const created = await a.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Alice', password: 'first-password' }); // CHANGE: identities require a catalog home city.
    const { request, setup, identityId } = await pair(a, b);
    assert.equal(identityId, created.session.identityId);
    assert.equal(JSON.stringify(setup).includes('first-password'), false);
    assert.equal(JSON.stringify(await fs.readFile(path.join(a.root, identityId, 'device.json'), 'utf8')).includes('"d"'), false);
    assert.deepEqual((await a.service.approvePairRequest({ request })).setup, setup);
    assert.equal((await b.service.importSetup({ setup, password: 'irrelevant' })).alreadyImported, true);
    await assert.rejects(wrong.service.importSetup({ setup, password: 'first-password' }));
    await b.service.unlock({ identityId, password: 'first-password' });
    assert.notEqual(a.service.session().deviceId, b.service.session().deviceId);
    assert.equal(b.service.session().username, 'Alice');
    await b.service.lock(); // CHANGE: credential removal is asynchronous.
    await assert.rejects(b.service.changePassword({ currentPassword: 'first-password', password: 'x' }), /Log in/);
});
test('concurrent passwords retain branches and resolve with authenticated new credential', async t => {
    const a = await fixture(t, 'a'), b = await fixture(t, 'b');
    await a.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Alice', password: 'first-password' }); // CHANGE: identities require a catalog home city.
    const { identityId } = await pair(a, b);
    await b.service.unlock({ identityId, password: 'first-password' });
    await a.service.changePassword({ currentPassword: 'first-password', password: 'a-password' });
    await b.service.changePassword({ currentPassword: 'first-password', password: 'b-password' });
    await syncEvents(a, b, identityId); await syncEvents(b, a, identityId);
    assert.equal((await a.service.state(identityId)).passwordHeads.length, 2);
    await assert.rejects(a.service.requireSession(true), /password changed/); // NEW: received concurrent changes invalidate the old authentication.
    await a.service.unlock({ identityId, password: 'a-password' }); // NEW: authenticate a current branch before resolving the conflict.
    await assert.rejects(a.service.changePassword({ currentPassword: 'a-password', password: 'merged' }), /Confirm/);
    await a.service.changePassword({ currentPassword: 'b-password', password: 'merged', resolveConflict: true });
    await syncEvents(a, b, identityId);
    await b.service.lock(); // CHANGE
    await assert.rejects(b.service.unlock({ identityId, password: 'b-password' }), /Incorrect/);
    await b.service.unlock({ identityId, password: 'merged' });
    assert.equal(b.service.session().passwordConflict, false);
});
test('multiple identities remain separate and revoked devices cannot unlock', async t => {
    const a = await fixture(t, 'a'), b = await fixture(t, 'b');
    const first = await a.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Alice', password: 'first-password' }); // CHANGE: identities require a catalog home city.
    const { identityId } = await pair(a, b);
    const deviceId = (await b.service.state(identityId)).devices.find(d => d.name === 'Second device').id;
    await a.service.removeDevice({ deviceId });
    await syncEvents(a, b, identityId);
    await assert.rejects(b.service.unlock({ identityId, password: 'first-password' }), /removed/);
    await a.service.lock(); // CHANGE
    const second = await a.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Bob', password: 'bob-password' }); // CHANGE: identities require a catalog home city.
    assert.notEqual(first.session.identityId, second.session.identityId);
    assert.equal((await a.service.list()).identities.length, 2);
    await assert.rejects(a.service.unlock({ identityId, password: 'first-password' }), /Log out/);
});
test('signed event tampering and wrong encryption contexts fail closed', async () => {
    const signer = await p.keyPair();
    const record = await p.sign({ a: 1 }, signer.privateKey);
    assert.equal(await p.verify(record, signer.publicKey), true);
    record.payload.a = 2;
    assert.equal(await p.verify(record, signer.publicKey), false);
    const key = crypto.getRandomValues(new Uint8Array(32));
    const envelope = await p.seal({ data: 'secret' }, key, 'identity:a');
    await assert.rejects(p.open(envelope, key, 'identity:b'));
});

test('remembered creation and unlock restore across service restart without exposing secrets', async t => { // NEW
    const f = await fixture(t, 'remember'), filename = path.join(f.root, 'remembered-session.json'); // NEW
    const made = await f.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Alice', password: 'first-password', keepLoggedIn: true }); // NEW
    const text = await fs.readFile(filename, 'utf8'); // NEW
    assert.equal(text.includes('first-password'), false); assert.equal(text.includes('vaultKey'), false); assert.equal(text.includes('privateKey'), false); // NEW
    assert.deepEqual(Object.keys(made.session).sort(), ['deviceId', 'generation', 'identityId', 'passwordConflict', 'username']); assert.ok(Number.isSafeInteger(made.session.generation)); // CHANGE: the public login generation invalidates browsing snapshots and carries no credentials.
    const restarted = f.restart(); await restarted.initialize(); // NEW
    assert.deepEqual(restarted.session(), made.session); // NEW
    await restarted.lock(); assert.equal(restarted.session(), null); // NEW
    await assert.rejects(fs.readFile(filename), { code: 'ENOENT' }); // NEW
    assert.equal((await f.restart().list()).session, null); // NEW
    await restarted.unlock({ identityId: made.session.identityId, password: 'first-password', keepLoggedIn: true }); // NEW
    assert.deepEqual((await f.restart().list()).session, made.session); // NEW
}); // NEW

test('omitted and unchecked persistence remain temporary and erase previous remembered access', async t => { // NEW
    const f = await fixture(t, 'temporary'); // NEW
    const made = await f.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Alice', password: 'first-password' }); // NEW
    assert.equal((await f.restart().list()).session, null); // NEW
    await f.service.unlock({ identityId: made.session.identityId, password: 'first-password', keepLoggedIn: true }); // NEW
    await assert.rejects(f.service.unlock({ identityId: made.session.identityId, password: 'wrong', keepLoggedIn: false }), /Incorrect/); // NEW
    assert.equal((await f.restart().list()).session.identityId, made.session.identityId); // NEW: a failed login must not alter the preference.
    await f.service.unlock({ identityId: made.session.identityId, password: 'first-password', keepLoggedIn: false }); // NEW
    assert.equal((await f.restart().list()).session, null); // NEW
    await f.service.unlock({ identityId: made.session.identityId, password: 'first-password', keepLoggedIn: true }); // NEW
    await f.service.unlock({ identityId: made.session.identityId, password: 'first-password' }); // NEW
    assert.equal((await f.restart().list()).session, null); // NEW
}); // NEW

test('logout precedes identity switching and serializes concurrent authentication', async t => { // NEW
    const f = await fixture(t, 'switch'); // NEW
    const alice = await f.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Alice', password: 'first-password', keepLoggedIn: true }); // NEW
    await f.service.lock(); // NEW
    const bob = await f.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Bob', password: 'bob-password', keepLoggedIn: true }); // NEW
    await assert.rejects(f.service.unlock({ identityId: alice.session.identityId, password: 'first-password' }), /Log out/); // NEW
    const logout = f.service.lock(), login = f.service.unlock({ identityId: alice.session.identityId, password: 'first-password', keepLoggedIn: true }); // NEW
    await Promise.all([logout, login]); // NEW
    assert.equal((await f.restart().list()).session.identityId, alice.session.identityId); // NEW
    assert.notEqual(f.service.session().identityId, bob.session.identityId); // NEW
    const authenticating = f.service.unlock({ identityId: alice.session.identityId, password: 'first-password', keepLoggedIn: true }), ending = f.service.lock(); // NEW
    await Promise.all([authenticating, ending]); assert.equal(f.service.session(), null); // NEW
    assert.equal((await f.restart().list()).session, null); // NEW
}); // NEW

test('OS protection and credential-file write failures allow a temporary session with a notice', async t => { // NEW
    const f = await fixture(t, 'unavailable', { protectSession() { throw new Error('OS protection unavailable'); } }); // NEW
    const made = await f.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Alice', password: 'first-password', keepLoggedIn: true }); // NEW
    assert.equal(made.persistenceWarning, 'You’re logged in, but Trellis couldn’t keep you logged in. Enter your password next time.'); // NEW
    assert.equal(f.service.session().username, 'Alice'); assert.equal((await f.restart().list()).session, null); // NEW
    const filename = path.join(f.root, 'remembered-session.json'); // NEW
    const writing = f.restart({ protectSession: () => 'test-protected-credential' }); // NEW
    const rename = t.mock.method(fs, 'rename', async () => { throw new Error('Disk write failed'); }); // NEW: atomic commit failure leaves no previous credential behind.
    const result = await writing.unlock({ identityId: made.session.identityId, password: 'first-password', keepLoggedIn: true }); // NEW
    rename.mock.restore(); // NEW
    assert.equal(result.persistenceWarning, made.persistenceWarning); assert.equal(writing.session().username, 'Alice'); // NEW
    await assert.rejects(fs.stat(filename), { code: 'ENOENT' }); // NEW
}); // NEW

test('logout deletion failure is reported and cannot claim that remembered access was removed', async t => { // NEW
    const f = await fixture(t, 'delete'), filename = path.join(f.root, 'remembered-session.json'); // NEW
    await f.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Alice', password: 'first-password', keepLoggedIn: true }); // NEW
    const record = await fs.readFile(filename); await fs.rm(filename); await fs.mkdir(filename); await fs.writeFile(path.join(filename, 'blocked'), 'fixture'); // NEW: a nonempty directory reliably rejects nonrecursive credential removal.
    await assert.rejects(f.service.lock()); assert.equal(f.service.session().username, 'Alice'); // NEW
    await fs.rm(path.join(filename, 'blocked')); await fs.rmdir(filename); await fs.writeFile(filename, record); // NEW
    assert.equal((await f.restart().list()).session.username, 'Alice'); // NEW
    await f.service.lock(); assert.equal((await f.restart().list()).session, null); // NEW
}); // NEW

test('corrupt, unavailable, stale and mismatched credentials fail closed during restoration', async t => { // NEW
    const f = await fixture(t, 'corrupt'), filename = path.join(f.root, 'remembered-session.json'); // NEW
    const made = await f.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Alice', password: 'first-password', keepLoggedIn: true }); // NEW
    const record = await fs.readFile(filename, 'utf8'); // NEW
    const unavailable = f.restart({ unprotectSession() { throw new Error('Cannot decrypt on this OS account'); } }); // NEW
    assert.equal((await unavailable.list()).session, null); await assert.rejects(fs.stat(filename), { code: 'ENOENT' }); // NEW
    for (const invalid of ['{', JSON.stringify({ schema: 99, secrets: 'x' }), JSON.stringify({ schema: 1, secrets: 'corrupt-ciphertext' })]) { // NEW
        await fs.writeFile(filename, invalid); assert.equal((await f.restart().list()).session, null); await assert.rejects(fs.stat(filename), { code: 'ENOENT' }); // NEW
    } // NEW
    const envelope = JSON.parse(record); // NEW
    const saved = JSON.parse(f.unprotectSession(envelope.secrets)); // NEW
    for (const mutation of [{ schema: 99 }, { vaultKey: 'short' }, { passwordHeads: ['stale-password'] }, { identityId: '../outside' }, { deviceId: 'another-device' }]) { // NEW
        const mutating = f.restart({ unprotectSession: () => JSON.stringify({ ...saved, ...mutation }) }); // NEW: exercise decrypted record validation independently of ciphertext authentication.
        await fs.writeFile(filename, record); assert.equal((await mutating.list()).session, null); // NEW
    } // NEW
    await fs.writeFile(filename, record); // NEW
    const devicePath = path.join(f.root, made.session.identityId, 'device.json'), device = JSON.parse(await fs.readFile(devicePath)); // NEW
    await fs.writeFile(devicePath, JSON.stringify({ ...device, deviceId: 'another-device' })); // NEW
    assert.equal((await f.restart().list()).session, null); // NEW
    const wrongSigner = await p.keyPair(), vaultKey = Buffer.from(saved.vaultKey, 'base64'); // NEW
    await fs.writeFile(devicePath, JSON.stringify({ ...device, vault: await p.seal(wrongSigner.privateKey, vaultKey, saved.identityId + ':' + saved.deviceId) })); await fs.writeFile(filename, record); // NEW
    assert.equal((await f.restart().list()).session, null); vaultKey.fill(0); // NEW: a decryptable vault must also match the approved device public key.
    await fs.rm(devicePath); await fs.writeFile(filename, record); assert.equal((await f.restart().list()).session, null); // NEW
    await assert.rejects(fs.stat(filename), { code: 'ENOENT' }); // NEW: missing device credentials invalidate the saved record.
    await fs.writeFile(devicePath, JSON.stringify(device)); await fs.writeFile(filename, record); // NEW
    const indexPath = path.join(f.root, 'identities.json'), index = JSON.parse(await fs.readFile(indexPath)); index[0].genesisHash = 'changed'; await fs.writeFile(indexPath, JSON.stringify(index)); // NEW
    assert.equal((await f.restart().list()).session, null); // NEW
    assert.equal(envelope.schema, 1); // NEW
}); // NEW

test('initialization waits for OS restoration exactly once across concurrent queries', async t => { // NEW
    const f = await fixture(t, 'initialize'); const made = await f.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Alice', password: 'first-password', keepLoggedIn: true }); // NEW
    let resume, entered, calls = 0; // NEW
    const gate = new Promise(resolve => { resume = resolve; }), ready = new Promise(resolve => { entered = resolve; }); // NEW
    const restarted = f.restart({ unprotectSession: async text => { calls++; entered(); await gate; return f.unprotectSession(text); } }); // NEW
    const listing = restarted.list(), initializing = restarted.initialize(); await ready; // NEW
    assert.equal(restarted.session(), null); assert.equal(calls, 1); resume(); // NEW
    await initializing; assert.deepEqual((await listing).session, made.session); assert.equal(calls, 1); // NEW
}); // NEW

test('local password changes retain the preference and remote changes revoke remembered and active sessions', async t => { // NEW
    const a = await fixture(t, 'password-a'), b = await fixture(t, 'password-b'); // NEW
    await a.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Alice', password: 'first-password', keepLoggedIn: true }); // NEW
    const { identityId } = await pair(a, b); // NEW
    await b.service.unlock({ identityId, password: 'first-password', keepLoggedIn: true }); // NEW
    const oldB = await fs.readFile(path.join(b.root, 'remembered-session.json')); // NEW
    await a.service.changePassword({ currentPassword: 'first-password', password: 'new-password' }); // NEW
    assert.equal((await a.restart().list()).session.username, 'Alice'); // NEW
    await syncEvents(a, b, identityId); await b.service.refresh(); // NEW
    assert.equal(b.service.session(), null); assert.equal((await b.restart().list()).session, null); // NEW
    await fs.writeFile(path.join(b.root, 'remembered-session.json'), oldB); assert.equal((await b.restart().list()).session, null); // NEW: stale records also fail before background refresh.
    await b.service.unlock({ identityId, password: 'new-password', keepLoggedIn: true }); // NEW
    await b.service.changePassword({ currentPassword: 'new-password', password: 'b-password' }); // NEW
    await syncEvents(b, a, identityId); await assert.rejects(a.service.requireSession(), /password changed/); // NEW
    assert.equal(a.service.session(), null); // NEW
    await a.service.unlock({ identityId, password: 'b-password', keepLoggedIn: false }); // NEW
    await a.service.changePassword({ currentPassword: 'b-password', password: 'temporary-password' }); // NEW
    assert.equal((await a.restart().list()).session, null); // NEW: changing a temporary session's password must not enable persistence.
}); // NEW

test('received and self device removal erase persistence while ordinary pairing preserves it', async t => { // NEW
    const a = await fixture(t, 'revoke-a'), b = await fixture(t, 'revoke-b'); // NEW
    await a.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Alice', password: 'first-password', keepLoggedIn: true }); // NEW
    const { identityId } = await pair(a, b); // NEW
    assert.equal((await a.restart().list()).session.username, 'Alice'); // NEW
    await b.service.unlock({ identityId, password: 'first-password', keepLoggedIn: true }); // NEW
    const oldB = await fs.readFile(path.join(b.root, 'remembered-session.json')); // NEW
    await a.service.removeDevice({ deviceId: b.service.session().deviceId }); await syncEvents(a, b, identityId); // NEW
    await b.service.refresh(); assert.equal(b.service.session(), null); // NEW
    await fs.writeFile(path.join(b.root, 'remembered-session.json'), oldB); assert.equal((await b.restart().list()).session, null); // NEW
    const c = await fixture(t, 'revoke-c'); await pair(a, c); // NEW
    await a.service.removeDevice({ deviceId: a.service.session().deviceId }); assert.equal(a.service.session(), null); // NEW
    assert.equal((await a.restart().list()).session, null); // NEW
}); // NEW

test('main-process protection rejects unavailable encryption and the Linux plaintext backend', async () => { // NEW
    const source = await fs.readFile(new URL('../src/main/electron.js', import.meta.url), 'utf8'); // NEW
    const start = source.indexOf('function assertRememberedIdentityProtection()'), end = source.indexOf('async function getIdentityService()', start); // NEW
    assert.ok(start >= 0 && end > start); // NEW
    const check = (platform, available, backend) => vm.runInNewContext(source.slice(start, end) + '\nassertRememberedIdentityProtection();', { process: { platform }, safeStorage: { isEncryptionAvailable: () => available, getSelectedStorageBackend: () => backend } }); // NEW: exercise the actual production guard without booting Electron.
    assert.throws(() => check('win32', false), /unavailable/); assert.throws(() => check('linux', true, 'basic_text'), /unavailable/); // NEW
    assert.doesNotThrow(() => check('win32', true)); assert.doesNotThrow(() => check('linux', true, 'gnome_libsecret')); // NEW
}); // NEW

test('self-revocation clears access even if the transport cannot publish its new membership', async t => { // NEW
    let failing = false; // NEW
    const a = await fixture(t, 'self-failure', { transportFactory: async identityId => ({ getTransportIdentity: async () => ({ deviceId: 'transport-' + identityId, publicKey: 'test-public' }), configureIdentityMetadata: async () => { if (failing) throw new Error('Transport unavailable'); return { ok: true }; } }) }); // NEW
    const b = await fixture(t, 'self-peer'); await a.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Alice', password: 'first-password', keepLoggedIn: true }); await pair(a, b); // NEW
    const deviceId = a.service.session().deviceId; failing = true; // NEW
    await assert.rejects(a.service.removeDevice({ deviceId }), /Transport unavailable/); // NEW
    assert.equal(a.service.session(), null); assert.equal((await a.restart().list()).session, null); // NEW
    await assert.rejects(fs.stat(path.join(a.root, 'remembered-session.json')), { code: 'ENOENT' }); // NEW
}); // NEW

test('API keys require sign-in and isolate profiles without exposing values', async t => { // NEW
    const a = await fixture(t, 'api-keys');
    await assert.rejects(a.service.apiKeys('status'), /Log in/);
    const alice = await a.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Alice', password: 'first-password' }); // CHANGE: identities require a catalog home city.
    const initial = await a.service.apiKeys('status');
    const saved = await a.service.apiKeys('save', { provider: 'openai', value: 'synthetic-alice-api-key', sessionToken: initial.sessionToken, identityId: 'attacker-supplied-profile' });
    assert.equal(await a.service.cityDataKey(a.service.session()), 'synthetic-alice-api-key'); // NEW: only the main-process service can consume the current profile's key.
    await assert.rejects(a.service.cityDataKey({ ...a.service.session(), generation: -1 }), /profile changed/); // NEW
    assert.equal(saved.identityId, alice.session.identityId);
    assert.equal(saved.providers.openai, 'configured');
    assert.equal(JSON.stringify(saved).includes('synthetic-alice-api-key'), false);
    const disk = await fs.readFile(path.join(a.root, saved.identityId, 'api-keys/openai.json'), 'utf8');
    assert.equal(disk.includes('synthetic-alice-api-key'), false);
    const envelope = JSON.parse(disk), inner = await a.unprotectSession(envelope.encrypted); // NEW
    assert.equal(envelope.schema, 2); assert.equal(inner.includes('synthetic-alice-api-key'), false); // NEW: OS decryption alone never reveals the provider key.
    const vaultEnvelope = JSON.parse(inner); assert.equal(typeof vaultEnvelope.data, 'string'); // NEW
    await assert.rejects(p.open(vaultEnvelope, randomBytes(32), JSON.stringify(['trellis-api-key', 2, saved.identityId, 'openai']))); // NEW: OS access without the correct identity vault cannot decrypt it.
    const peer = await fixture(t, 'api-key-pairing'); // NEW: device setup transfers identity records, never local provider credentials.
    const paired = await pair(a, peer);
    assert.equal(JSON.stringify(paired.setup).includes('api-keys'), false);
    await peer.service.unlock({ identityId: paired.identityId, password: 'first-password' });
    assert.equal((await peer.service.apiKeys('status')).providers.openai, 'missing');
    await assert.rejects(a.service.apiKeys('read', {}), /Unsupported/);
    await assert.rejects(a.service.apiKeys('save', { provider: '../../escape', value: 'bad', sessionToken: saved.sessionToken }), /Unsupported/);
    await assert.rejects(a.service.apiKeys('save', { provider: 'openai', value: '   ', sessionToken: saved.sessionToken }), /nonblank/);
    await a.service.lock();
    await a.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Bob', password: 'bob-password' }); // CHANGE: identities require a catalog home city.
    assert.equal((await a.service.apiKeys('status')).providers.openai, 'missing');
    await assert.rejects(a.service.apiKeys('remove', { provider: 'openai', sessionToken: saved.sessionToken }), /session changed/);
    await a.service.lock();
    const restarted = a.restart();
    await restarted.unlock({ identityId: alice.session.identityId, password: 'first-password' });
    const restored = await restarted.apiKeys('status');
    assert.equal(restored.providers.openai, 'configured');
    await assert.rejects(restarted.apiKeys('remove', { provider: 'openai', sessionToken: saved.sessionToken }), /session changed/);
    assert.equal((await restarted.apiKeys('remove', { provider: 'openai', sessionToken: restored.sessionToken })).providers.openai, 'missing');
});

test('profile API-key filesystem failures leave the previous encrypted entry intact', async t => { // NEW
    const a = await fixture(t, 'api-keys-disk-failure');
    const created = await a.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Alice', password: 'first-password' }); // CHANGE: identities require a catalog home city.
    const status = await a.service.apiKeys('status');
    await a.service.apiKeys('save', { provider: 'openai', value: 'synthetic-disk-key', sessionToken: status.sessionToken });
    const filename = path.join(a.root, created.session.identityId, 'api-keys/openai.json');
    const before = await fs.readFile(filename, 'utf8');
    const rename = fs.rename;
    fs.rename = async (source, target) => { if (target === filename) throw new Error('simulated disk error'); return rename(source, target); };
    try { await assert.rejects(a.service.apiKeys('save', { provider: 'openai', value: 'synthetic-replacement', sessionToken: status.sessionToken }), /previous key was preserved/); }
    finally { fs.rename = rename; }
    assert.equal(await fs.readFile(filename, 'utf8'), before);
    assert.deepEqual(await fs.readdir(path.dirname(filename)), ['openai.json']);
});

test('queued logout and profile changes reject stale API-key writes', async t => { // NEW
    const a = await fixture(t, 'api-keys-race');
    await a.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Alice', password: 'first-password' }); // CHANGE: identities require a catalog home city.
    const status = await a.service.apiKeys('status');
    const lock = a.service.lock();
    const create = a.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Bob', password: 'bob-password' }); // CHANGE: identities require a catalog home city.
    const stale = a.service.apiKeys('save', { provider: 'fdc', value: 'synthetic-stale-key', sessionToken: status.sessionToken });
    await lock; await create;
    await assert.rejects(stale, /session changed/);
    assert.equal((await a.service.apiKeys('status')).providers.fdc, 'missing');
});

test('encryption failures preserve previously saved profile keys', async t => { // NEW
    const a = await fixture(t, 'api-keys-failure');
    const created = await a.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Alice', password: 'first-password' }); // CHANGE: identities require a catalog home city.
    const initial = await a.service.apiKeys('status');
    await a.service.apiKeys('save', { provider: 'fdc', value: 'synthetic-original-key', sessionToken: initial.sessionToken });
    const filename = path.join(a.root, created.session.identityId, 'api-keys/fdc.json');
    const before = await fs.readFile(filename, 'utf8');
    const restarted = a.restart({ protectSession: () => { throw new Error('synthetic-sensitive-native-error'); } });
    await restarted.unlock({ identityId: created.session.identityId, password: 'first-password' });
    const status = await restarted.apiKeys('status');
    await assert.rejects(restarted.apiKeys('save', { provider: 'fdc', value: 'synthetic-replacement', sessionToken: status.sessionToken }), /previous key was preserved/);
    assert.equal(await fs.readFile(filename, 'utf8'), before);
    assert.equal((await restarted.apiKeys('status')).providers.fdc, 'configured');
});

/** A save must verify its full round trip without damaging a previously readable entry. */ // NEW
test('API-key verification and decryption failures preserve the previous encrypted entry', async t => { // NEW
    const f = await fixture(t, 'api-key-verification'); // NEW
    const created = await f.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Alice', password: 'first-password', keepLoggedIn: true }); // NEW
    const initial = await f.service.apiKeys('status'); await f.service.apiKeys('save', { provider: 'openai', value: 'synthetic-original-key', sessionToken: initial.sessionToken }); // NEW
    const filename = path.join(f.root, created.session.identityId, 'api-keys/openai.json'), before = await fs.readFile(filename, 'utf8'); // NEW
    const remembered = JSON.parse(await fs.readFile(path.join(f.root, 'remembered-session.json'), 'utf8')); // NEW
    const vaultKey = Buffer.from(JSON.parse(await f.unprotectSession(remembered.secrets)).vaultKey, 'base64'); t.after(() => vaultKey.fill(0)); // NEW: only the isolated fixture's synthetic vault is inspected.
    const context = JSON.stringify(['trellis-api-key', 2, created.session.identityId, 'openai']); // NEW
    const mismatched = await f.protectSession(JSON.stringify(await p.seal('synthetic-wrong-value', vaultKey, context))); // NEW
    const wrongRoundTrip = f.restart({ protectSession: () => mismatched }); // NEW
    await wrongRoundTrip.unlock({ identityId: created.session.identityId, password: 'first-password' }); // NEW
    const status = await wrongRoundTrip.apiKeys('status'); // NEW
    await assert.rejects(wrongRoundTrip.apiKeys('save', { provider: 'openai', value: 'synthetic-replacement-key', sessionToken: status.sessionToken }), { message: 'Secure API key storage is unavailable; the previous key was preserved.' }); // NEW
    assert.equal(await fs.readFile(filename, 'utf8'), before); // NEW
    let unavailable = false; // NEW
    const decryption = f.restart({ unprotectSession(value) { if (unavailable) throw new Error('synthetic-sensitive-native-error'); return f.unprotectSession(value); } }); // NEW
    await decryption.unlock({ identityId: created.session.identityId, password: 'first-password' }); // NEW
    const current = await decryption.apiKeys('status'); unavailable = true; // NEW
    assert.equal((await decryption.apiKeys('status')).providers.openai, 'storage-error'); // NEW
    await assert.rejects(decryption.apiKeys('save', { provider: 'openai', value: 'synthetic-replacement-key', sessionToken: current.sessionToken }), { message: 'Secure API key storage is unavailable; the previous key was preserved.' }); // NEW
    unavailable = false; assert.equal(await decryption.cityDataKey(decryption.session()), 'synthetic-original-key'); // NEW
    assert.equal(await fs.readFile(filename, 'utf8'), before); assert.deepEqual(await fs.readdir(path.dirname(filename)), ['openai.json']); // NEW
}); // NEW

/** The stable vault survives password rewrapping and remembered-session restoration. */ // NEW
test('API keys survive remembered login and password changes without rewriting ciphertext', async t => { // NEW
    const f = await fixture(t, 'api-key-lifecycle'); // NEW
    const created = await f.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Alice', password: 'first-password', keepLoggedIn: true }); // NEW
    const status = await f.service.apiKeys('status'), files = new Map(); // NEW
    for (const provider of ['openai', 'fdc']) { // NEW
        await f.service.apiKeys('save', { provider, value: 'synthetic-' + provider, sessionToken: status.sessionToken }); // NEW
        const filename = path.join(f.root, created.session.identityId, 'api-keys', provider + '.json'); files.set(filename, await fs.readFile(filename, 'utf8')); // NEW
    } // NEW
    const restored = f.restart(); await restored.initialize(); // NEW
    assert.equal(restored.session().identityId, created.session.identityId); // NEW
    assert.equal(await restored.cityDataKey(restored.session()), 'synthetic-openai'); // NEW
    assert.equal(await restored.cropDataKey(restored.session(), 'fdc'), 'synthetic-fdc'); // NEW
    await restored.changePassword({ currentPassword: 'first-password', password: 'second-password' }); // NEW
    const afterChange = f.restart(); await afterChange.initialize(); // NEW
    assert.equal(afterChange.session().identityId, created.session.identityId); // NEW
    for (const provider of ['openai', 'fdc']) assert.equal(await afterChange.cropDataKey(afterChange.session(), provider), 'synthetic-' + provider); // NEW
    const previous = afterChange.session(); await afterChange.lock(); // NEW
    await assert.rejects(afterChange.cityDataKey(previous), /Log in/); await assert.rejects(afterChange.cropDataKey(previous, 'fdc'), /Log in/); // NEW
    const manual = f.restart(); await manual.initialize(); assert.equal(manual.session(), null); // NEW
    await assert.rejects(manual.unlock({ identityId: created.session.identityId, password: 'first-password' }), /Incorrect password/); // NEW
    await manual.unlock({ identityId: created.session.identityId, password: 'second-password' }); // NEW
    for (const provider of ['openai', 'fdc']) assert.equal(await manual.cropDataKey(manual.session(), provider), 'synthetic-' + provider); // NEW
    for (const [filename, before] of files) assert.equal(await fs.readFile(filename, 'utf8'), before); // NEW
}); // NEW

/** Outer file labels are attacker-editable; AES-GCM must authenticate the original owner and provider. */ // NEW
test('API-key ciphertext cannot be reassigned by editing identity and provider labels', async t => { // NEW
    const f = await fixture(t, 'api-key-context'); // NEW
    const alice = await f.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Alice', password: 'first-password' }); // NEW
    const status = await f.service.apiKeys('status'); await f.service.apiKeys('save', { provider: 'openai', value: 'synthetic-context-key', sessionToken: status.sessionToken }); // NEW
    const directory = path.join(f.root, alice.session.identityId, 'api-keys'), envelope = JSON.parse(await fs.readFile(path.join(directory, 'openai.json'), 'utf8')); // NEW
    await fs.writeFile(path.join(directory, 'fdc.json'), JSON.stringify({ ...envelope, provider: 'fdc' })); // NEW
    assert.equal((await f.service.apiKeys('status')).providers.fdc, 'storage-error'); // NEW
    await assert.rejects(f.service.cropDataKey(f.service.session(), 'fdc'), /could not be decrypted/); // NEW
    assert.equal(await f.service.cityDataKey(f.service.session()), 'synthetic-context-key'); // NEW
    const session = f.service.session(); await f.service.lock(); // NEW
    const bob = await f.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Bob', password: 'bob-password' }); // NEW
    const bobDirectory = path.join(f.root, bob.session.identityId, 'api-keys'); await fs.mkdir(bobDirectory, { recursive: true }); // NEW
    await fs.writeFile(path.join(bobDirectory, 'openai.json'), JSON.stringify({ ...envelope, identityId: bob.session.identityId })); // NEW
    assert.equal((await f.service.apiKeys('status')).providers.openai, 'storage-error'); // NEW
    await assert.rejects(f.service.cityDataKey(session), /profile changed/); // NEW
    await assert.rejects(f.service.cityDataKey(f.service.session()), /could not be decrypted/); // NEW
}); // NEW

/** Unsupported formats and corrupted inner/outer ciphertext stay recoverable through replace/remove. */ // NEW
test('API keys reject legacy, malformed and tampered entries without modifying them', async t => { // NEW
    const f = await fixture(t, 'api-key-formats'); // NEW
    const created = await f.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Alice', password: 'first-password' }); // NEW
    const status = await f.service.apiKeys('status'); await f.service.apiKeys('save', { provider: 'openai', value: 'synthetic-format-key', sessionToken: status.sessionToken }); // NEW
    const filename = path.join(f.root, created.session.identityId, 'api-keys/openai.json'), envelope = JSON.parse(await fs.readFile(filename, 'utf8')); // NEW
    const inner = JSON.parse(await f.unprotectSession(envelope.encrypted)); inner.data = (inner.data[0] === 'A' ? 'B' : 'A') + inner.data.slice(1); // NEW
    const invalid = [ // NEW
        '{', 'null', // NEW
        JSON.stringify({ ...envelope, schema: 1, encrypted: await f.protectSession('synthetic-legacy-key') }), // NEW
        JSON.stringify({ ...envelope, schema: 99 }), // NEW
        JSON.stringify({ ...envelope, identityId: 'other' }), // NEW
        JSON.stringify({ ...envelope, provider: 'fdc' }), // NEW
        JSON.stringify({ ...envelope, encrypted: 'invalid-os-ciphertext' }), // NEW
        JSON.stringify({ ...envelope, encrypted: await f.protectSession(JSON.stringify(inner)) }), // NEW
        JSON.stringify({ ...envelope, encrypted: await f.protectSession(JSON.stringify('synthetic-unsealed-key')) }) // NEW
    ]; // NEW
    for (const raw of invalid) { // NEW
        await fs.writeFile(filename, raw); const result = await f.service.apiKeys('status'); // NEW
        assert.deepEqual(result.providers, { openai: 'storage-error', fdc: 'missing' }); // NEW
        assert.doesNotMatch(JSON.stringify(result), /synthetic-.*key/); // NEW
        await assert.rejects(f.service.cityDataKey(f.service.session()), { message: 'Stored API key could not be decrypted; remove and replace it.' }); // NEW
        assert.equal(await fs.readFile(filename, 'utf8'), raw); // NEW
        await f.service.apiKeys('save', { provider: 'openai', value: 'synthetic-replacement-key', sessionToken: status.sessionToken }); // NEW
        assert.equal(await f.service.cityDataKey(f.service.session()), 'synthetic-replacement-key'); // NEW
        await fs.writeFile(filename, raw); await f.service.apiKeys('remove', { provider: 'openai', sessionToken: status.sessionToken }); // NEW
        assert.equal((await f.service.apiKeys('status')).providers.openai, 'missing'); // NEW
    } // NEW
}); // NEW

/** A revoked device loses provider access even though the encrypted local files still exist. */ // NEW
test('device self-revocation prevents decryption of saved API keys', async t => { // NEW
    const f = await fixture(t, 'api-key-revocation'); // NEW
    await f.service.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Alice', password: 'first-password', keepLoggedIn: true }); // NEW
    const peer = await fixture(t, 'api-key-revocation-peer'); await pair(f, peer); // NEW: revocation requires another approved device to remain.
    const status = await f.service.apiKeys('status'); await f.service.apiKeys('save', { provider: 'fdc', value: 'synthetic-revoked-key', sessionToken: status.sessionToken }); // NEW
    const session = f.service.session(); await f.service.removeDevice({ deviceId: session.deviceId }); // NEW
    await assert.rejects(f.service.apiKeys('status'), /Log in/); await assert.rejects(f.service.cropDataKey(session, 'fdc'), /Log in/); // NEW
    assert.equal((await f.restart().list()).session, null); // NEW
}); // NEW

/** Missing geography cannot allocate an account or publish a logged-in session. */ // NEW
test('identity creation requires a catalog home city before transport or registry writes', async t => { // NEW
    let transports = 0; const f = await fixture(t, 'home-required', { transportFactory: async () => { transports++; throw Error('should not start'); } }); // NEW
    for (const homeCityId of [undefined, '', 'missing']) await assert.rejects(f.service.create({ license: testLicense, username: 'Alice', password: 'first-password', homeCityId }), /home city/); // NEW
    assert.equal(transports, 0); assert.equal(f.service.session(), null); assert.deepEqual((await f.service.list()).identities, []); // NEW
}); // NEW

test('home-city persistence failure leaves creation retryable without registering an incomplete identity', async t => { // NEW
    const f = await fixture(t, 'home-write'), rename = fs.rename; // NEW
    const mock = t.mock.method(fs, 'rename', async (source, target) => { if (target.includes('reference-city')) throw Error('Home city disk failure'); return rename(source, target); }); // NEW
    await assert.rejects(f.service.create({ license: testLicense, username: 'Alice', password: 'first-password', homeCityId: testHomeCity.cityId }), /Home city disk failure/); // NEW
    assert.equal(f.service.session(), null); assert.deepEqual((await f.service.list()).identities, []); mock.mock.restore(); // NEW
    const created = await f.service.create({ license: testLicense, username: 'Alice', password: 'first-password', homeCityId: testHomeCity.cityId }); // NEW
    const names = await fs.readdir(path.join(f.service.metadataRoot(created.session.identityId), 'reference-city')); assert.equal(names.length, 1); // NEW
    const record = JSON.parse(await fs.readFile(path.join(f.service.metadataRoot(created.session.identityId), 'reference-city', names[0]), 'utf8')); assert.deepEqual(record.payload.city, testHomeCity); // NEW
}); // NEW

test('paired setup includes the signed home city before the metadata transport synchronizes', async t => { // NEW
    const a = await fixture(t, 'home-owner'), b = await fixture(t, 'home-peer'); await a.service.create({ license: testLicense, username: 'Alice', password: 'first-password', homeCityId: testHomeCity.cityId }); // NEW
    const { identityId } = await pair(a, b), folder = path.join(b.service.metadataRoot(identityId), 'reference-city'), files = await fs.readdir(folder); // NEW
    assert.equal(files.length, 1); const record = JSON.parse(await fs.readFile(path.join(folder, files[0]), 'utf8')); assert.deepEqual(record.payload.city, testHomeCity); // NEW
    assert.equal(await p.verify(record, (await b.service.state(identityId)).genesis.payload.device.publicKey), true); // NEW
}); // NEW

/** Private task read state converges monotonically using approved-device signatures. */ // NEW
test('task acknowledgements merge across paired devices and fence obsolete sessions', async t => { // NEW
    const a=await fixture(t,'task-reads'), b=await fixture(t,'task-reads-peer'); const created=await a.service.create({username:'Alice',password:'first-password',homeCityId:testHomeCity.cityId,license:testLicense}); // NEW
    await pair(a,b); await b.service.unlock({identityId:created.session.identityId,password:'first-password'}); await syncEvents(a,b,created.session.identityId); // NEW
    const subject=JSON.stringify(['document','page','board','2026']), unscheduled=JSON.stringify(['document','page','board','unscheduled']); // NEW
    await a.service.taskReadState({...a.service.session(),subject,through:100}); await b.service.taskReadState({...b.service.session(),subject,through:200}); await b.service.taskReadState({...b.service.session(),subject:unscheduled,through:150}); // NEW
    const first=path.join(a.service.metadataRoot(created.session.identityId),'task-read-state'), second=path.join(b.service.metadataRoot(created.session.identityId),'task-read-state'); // NEW
    for (const name of await fs.readdir(first)) await fs.copyFile(path.join(first,name),path.join(second,name)); for (const name of await fs.readdir(second)) await fs.copyFile(path.join(second,name),path.join(first,name)); // NEW
    assert.deepEqual((await a.service.taskReadState(a.service.session())).cutoffs,(await b.service.taskReadState(b.service.session())).cutoffs); assert.equal((await a.service.taskReadState({...a.service.session(),subject,through:50})).cutoffs[subject],200); // NEW
    const old=a.service.session(); await a.service.lock(); await a.service.unlock({identityId:old.identityId,password:'first-password'}); await assert.rejects(a.service.taskReadState({...old,subject,through:300}),/identity changed/); // NEW
    const name=(await fs.readdir(second))[0], record=JSON.parse(await fs.readFile(path.join(second,name),'utf8')); record.payload.cutoffs[subject]=999; await fs.writeFile(path.join(second,name),JSON.stringify(record)); await assert.rejects(b.service.taskReadState(b.service.session()),/Invalid task acknowledgement/); // NEW
}); // NEW

test('failed task acknowledgements recover the captured cutoff after restart', async t => { // NEW
    const f=await fixture(t,'task-read-retry'), created=await f.service.create({username:'Alice',password:'first-password',homeCityId:testHomeCity.cityId,license:testLicense,keepLoggedIn:true}); const directory=path.join(f.service.metadataRoot(created.session.identityId),'task-read-state'), subject=JSON.stringify(['document','page','board','2026']); // NEW
    await fs.writeFile(directory,'unavailable'); await assert.rejects(f.service.taskReadState({...f.service.session(),subject,through:123})); await fs.unlink(directory); const restarted=f.restart(); await restarted.initialize(); assert.equal((await restarted.taskReadState(restarted.session())).cutoffs[subject],123); // NEW
}); // NEW

test('native device preferences are isolated and absent from paired metadata', async t => { // NEW
    const a=await fixture(t,'native-preferences'), b=await fixture(t,'native-peer'); const alice=await a.service.create({username:'Alice',password:'first-password',homeCityId:testHomeCity.cityId,license:testLicense}); // NEW
    await a.service.devicePreferences({...alice.session,patch:{spellcheck:true,localGardenProjectsFolder:path.join(a.root,'gardens')}}); await pair(a,b); await b.service.unlock({identityId:alice.session.identityId,password:'first-password'}); assert.deepEqual(await b.service.devicePreferences(b.service.session()),{}); // NEW
    await a.service.lock(); const bob=await a.service.create({username:'Bob',password:'bob-password',homeCityId:testHomeCity.cityId,license:testLicense}); assert.deepEqual(await a.service.devicePreferences(bob.session),{}); await assert.rejects(a.service.devicePreferences({...alice.session,patch:{spellcheck:false}}),/identity changed/); // NEW
    await a.service.lock(); await a.service.unlock({identityId:alice.session.identityId,password:'first-password'}); assert.equal((await a.service.devicePreferences(a.service.session())).spellcheck,true); await a.service.devicePreferences({...a.service.session(),reset:true}); assert.deepEqual(await a.service.devicePreferences(a.service.session()),{}); assert.ok((await a.service.getStartupState()).license); // NEW
}); // NEW

/** A corrupt current-namespace preference file is read as defaults without migration edits. */ // NEW
test('corrupt native preferences use defaults without changing credentials or rewriting the file', async t => { // NEW
    const a=await fixture(t,'corrupt-native-preferences'), created=await a.service.create({username:'Alice',password:'first-password',homeCityId:testHomeCity.cityId,license:testLicense}); const file=path.join(a.service.identityRoot(created.session.identityId),'device-preferences.json'); await fs.writeFile(file,'{corrupt'); // NEW
    assert.deepEqual(await a.service.devicePreferences(created.session),{}); assert.equal(await fs.readFile(file,'utf8'),'{corrupt'); assert.equal(a.service.session().identityId,created.session.identityId); await a.service.devicePreferences({...created.session,patch:{spellcheck:true}}); assert.equal((await a.service.devicePreferences(created.session)).spellcheck,true); // NEW
}); // NEW

test('superseded signatures require fresh acceptance without replacing the identity or its history', async t => {
    const f = await fixture(t, 'terms-upgrade');
    const { session } = await f.service.create({ username: 'Returning user', password: 'first-password', homeCityId: testHomeCity.cityId, license: testLicense });
    const { identityId } = session, state = await f.service.state(identityId);
    const key = await p.unlockPassword(state.genesis.payload.credential, 'first-password', identityId + ':' + state.genesis.payload.id);
    const device = JSON.parse(await fs.readFile(path.join(f.root, identityId, 'device.json'), 'utf8'));
    const signer = await p.open(device.vault, key, identityId + ':' + device.deviceId);
    key.fill(0);
    const directory = path.join(f.service.metadataRoot(identityId), 'licenses');
    const filename = path.join(directory, (await fs.readdir(directory))[0]);
    const { payload } = JSON.parse(await fs.readFile(filename, 'utf8'));
    const previous = { ...testLicense, termsVersion: '2' };
    delete previous.declaration;
    const oldRecord = await p.sign({ ...payload, license: previous }, signer);
    await fs.writeFile(filename, JSON.stringify(oldRecord));
    const { hasCurrentLicense } = await import('../android-companion/www/field-identity.js');
    assert.equal(await hasCurrentLicense(state, { license: oldRecord }), false);
    assert.equal((await f.service.getStartupState()).licenseStatus, 'required');
    await assert.rejects(f.service.requireReadySession(), /license/);
    for (const license of [previous, { ...testLicense, version: '2' }, { ...testLicense, declaration: 'public-pending' }, { ...testLicense, declaration: undefined }]) {
        await assert.rejects(f.service.acceptLicense({ ...session, license }), /license/);
    }
    const current = { ...testLicense, declaration: 'public-authorized' };
    await f.service.acceptLicense({ ...session, license: current });
    assert.deepEqual((await f.service.getStartupState()).license, current);
    assert.deepEqual(JSON.parse(await fs.readFile(filename, 'utf8')), oldRecord);
    const records = await fs.readdir(directory);
    assert.equal(records.length, 2);
    const latest = JSON.parse(await fs.readFile(path.join(directory, records.find(name => name !== path.basename(filename))), 'utf8'));
    assert.equal(await hasCurrentLicense(state, { license: latest }), true);
    latest.payload.license.declaration = 'ordinary';
    await assert.rejects(hasCurrentLicense(state, { license: latest }), /signature/);
});
