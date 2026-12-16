/** NEW: real broker, signed desktop requests, persisted encrypted outbox and controlled mail sink. */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createExchangeBroker, createExchangeHttpServer } from '../src/main/trellis-exchange-broker.js';
import { createHostedMail, createMailHttpServer } from '../src/main/trellis-hosted-mail.js';
import { createInviteMail } from '../src/main/trellis-invite-mail.js';
import { createInvitationExchanges } from '../src/main/trellis-invitation-exchanges.js';
import { address, binding, permit } from '../src/main/trellis-mail-protocol.js';
import { signRecord, encodeBlock, SYNC_PROTOCOL } from '../src/main/trellis-share-protocol.js';

const I = globalThis.TrellisIdentityProtocol;
async function identity() {
    const personal = await I.keyPair(), pair = crypto.generateKeyPairSync('ed25519');
    const sharingPublicKey = pair.publicKey.export({ type: 'spki', format: 'pem' });
    const device = { id: 'alice-pc', name: 'Office', kind: 'desktop', publicKey: personal.publicKey, sharingPublicKey, syncthingId: 'transport' };
    const genesis = await I.sign({ schema: 1, id: 'genesis', identityId: 'alice', kind: 'genesis', author: device.id,
        parents: [], publicAuthority: 1, privateEventHash: 'a'.repeat(64), username: 'Alice', credential: { public: true }, device }, personal.privateKey);
    const proof = { version: 2, identityId: 'alice', genesisHash: await I.fingerprint(genesis.payload), records: [genesis] };
    const sign = async payload => signRecord({ ...payload, authorDeviceId: 'transport' }, pair.privateKey);
    const session = { identityId: 'alice', generation: 1 };
    const identities = { session: () => ({ ...session }), publicAuthority: async () => proof, requireReadySession: async () => {},
        getProfile: async () => ({ profile: { email: '' } }), transport: async () => ({ communities: { sign } }) };
    return { identities, sign, session, proof, personal };
}
async function fixture(t) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-mail-'));
    const broker = await createExchangeBroker({ root: path.join(root, 'broker') }), api = createExchangeHttpServer({ broker });
    const f = { ...await identity(), sent: [], time: Date.now() };
    const mail = createMailHttpServer({ request: (...args) => f.host.request(...args) });
    const [exchange] = api.listeners('request');
    api.removeListener('request', exchange);
    api.on('request', (req, res) => req.url.startsWith('/v1/mail/') ? mail.emit('request', req, res) : exchange(req, res));
    await new Promise(resolve => api.listen(0, '127.0.0.1', resolve));
    const origin = 'http://127.0.0.1:' + api.address().port;
    const options = { origin, allowLoopback: true, key: crypto.randomBytes(32), root: path.join(root, 'mail'),
        from: 'trellis@example.org', now: () => f.time, deliver: async message => {
            f.sent.push(message);
            if (f.atSubmission) await f.atSubmission();
            if (f.failure) throw f.failure;
        } };
    f.restart = async () => { await f.host?.stop(); f.host = await createHostedMail(options); };
    await f.restart();
    t.after(async () => {
        await f.host.stop(); await f.exchanges.stop();
        await new Promise(resolve => api.close(resolve));
        await broker.stop(); await fs.rm(root, { recursive: true, force: true });
    });
    const invite = { protocolVersion: SYNC_PROTOCOL.garden, shareId: 'share', diagramId: 'garden', deviceId: Array(8).fill('AAAAAAA').join('-'),
        coordinatorPublicKey: 'key', folderId: SYNC_PROTOCOL.gardenFolder('share', SYNC_PROTOCOL.garden), filename: 'Garden.drawio',
        email: 'recipient@example.org', inviteId: 'invite', pendingUserId: 'pending', code: 'code', expiresAt: Date.now() + 86400000, membershipVersion: 1 };
    f.exchanges = createInvitationExchanges({ root: path.join(root, 'links'), identities: f.identities, baseUrl: origin,
        allowLoopback: true, protect: async v => v, unprotect: async v => v, readProjectInvitation: async () => {
            if (f.revoked) throw Error('Project access withdrawn.');
            return encodeBlock('INVITE', invite);
        }, communities: { async membership(input) {
            if (f.revoked) throw Error('Member removed.');
            if (input.operation === 'review-mail') return { ok: true };
            return { ok: true, invitation: { kind: 'community-invitation', entry: { id: 'community', genesisHash: 'a'.repeat(64) },
                invitationId: 'personal', invitationSecret: 'private', expiresAt: Date.now() + 86400000 } };
        } } });
    f.native = createInviteMail({ identities: f.identities, baseUrl: origin, allowLoopback: true, reviewMail: f.exchanges.reviewMail });
    f.exchange = await f.exchanges.createProject({}, 1);
    f.origin = origin;
    f.storage = path.join(options.root, 'outbox.bin');
    f.bytes = () => fs.readFile(path.join(options.root, 'outbox.bin'));
    f.call = async (action, input) => f.host.request(await f.sign({ at: f.time, version: 1, kind: 'invitation-mail', action, input, identityProof: f.proof }));
    f.verify = async (email = 'alice@example.org') => {
        const { challengeId } = await f.native.begin(1, { email, session: { ...f.session } });
        await f.host.tick();
        const code = f.sent.at(-1).text.match(/\d{6}/)[0];
        f.sender = await f.native.confirm(1, { challengeId, code, session: { ...f.session } });
        return f.sender;
    };
    f.prepare = () => f.native.prepare(1, { session: { ...f.session }, id: f.exchange.id, version: f.sender.version, to: 'override@example.org' });
    return f;
}

test('first verification, signed review, restart, durable delivery and sender change', async t => {
    const f = await fixture(t);
    assert.equal((await f.native.status()).suggestion, '');
    await f.verify();
    await f.restart();
    assert.equal((await f.native.status()).email, 'alice@example.org');
    const review = await f.prepare();
    assert.equal(review.to, 'recipient@example.org');
    assert.equal(review.from, 'trellis@example.org');
    assert.equal(review.replyTo, 'alice@example.org');
    assert.ok(review.text.includes(f.exchange.link));
    assert.equal(f.sent.length, 1);
    await assert.rejects(f.native.send(2, review), /Review/);
    const receipt = await f.native.send(1, review);
    assert.equal(receipt.state, 'queued');
    assert.equal((await f.bytes()).includes('alice@example.org'), false);
    await f.restart();
    await Promise.all([f.host.tick(), f.host.tick()]);
    assert.equal(f.sent.length, 2);
    assert.equal((await f.native.status()).deliveries[0].state, 'submitted');
    const next = await f.prepare();
    await f.verify('new@example.org');
    await assert.rejects(f.native.send(1, next), /changed/);
});

test('guest links, changed recipients, session changes and revoked projects cannot authorize mail', async t => {
    const f = await fixture(t);
    await f.verify();
    const guest = globalThis.TrellisExchangeProtocol.parseLink(f.exchange.link, f.origin);
    await assert.rejects(permit(f.origin, guest.id, guest.capability, { action: 'authorize', binding: 'a'.repeat(64) }), /authorization/);
    const review = await f.prepare();
    f.revoked = true;
    await assert.rejects(f.native.send(1, review), /withdrawn/);
    f.session.generation++;
    await assert.rejects(f.native.send(1, review), /identity changed/);
    assert.equal(f.sent.length, 1);
    assert.throws(() => address('a@example.org\r\nBcc: b@example.org'));
});

test('an exact retry returns one receipt, altered inputs fail, broker revocation stops queued mail', async t => {
    const f = await fixture(t);
    await f.verify();
    const { operationId, ...message } = await f.prepare();
    const review = { operationId, message, link: f.exchange.link, kind: f.exchange.kind, version: f.sender.version };
    const { token } = await f.exchanges.reviewMail(f.exchange.id, 1, f.session, binding(f.proof, review));
    const changed = structuredClone(review);
    changed.message.to = 'wrong@example.org';
    await assert.rejects(f.call('send', { review: changed, token }), /authorization/);
    const receipt = await f.call('send', { review, token });
    assert.deepEqual(await f.call('send', { review, token }), receipt);
    await assert.rejects(f.call('send', { review: changed, token }), /already used/);
    await f.exchanges.revoke({ id: f.exchange.id });
    await f.host.tick();
    assert.equal((await f.native.status()).deliveries[0].state, 'failed');
    assert.equal(f.sent.length, 1);
});

test('community invitations honor current authority and retry only definite temporary refusals', async t => {
    const f = await fixture(t);
    await f.verify();
    f.exchange = await f.exchanges.createCommunity({ communityId: 'community' });
    const review = await f.prepare();
    assert.equal(review.to, 'override@example.org');
    f.revoked = true;
    await assert.rejects(f.native.send(1, review), /removed/);
    f.revoked = false;
    await f.native.send(1, review);
    f.failure = { responseCode: 450 };
    await f.host.tick();
    await f.host.tick();
    assert.equal(f.sent.length, 2);
    f.time += 61000;
    f.failure = Error('connection lost');
    await f.host.tick();
    await f.restart();
    await f.host.tick();
    assert.equal(f.sent.length, 3);
    assert.equal((await f.native.status()).deliveries[0].state, 'unconfirmed');
});

test('challenge cooldown, five failed attempts and expiry survive restart', async t => {
    const f = await fixture(t);
    const email = 'alice@example.org', first = await f.call('begin', { email });
    await assert.rejects(f.call('begin', { email }), /60 seconds/);
    for (let i = 0; i < 5; ++i) await assert.rejects(f.call('confirm', { challengeId: first.challengeId, code: 'wrong' }), /code/);
    await f.restart();
    await assert.rejects(f.call('confirm', { challengeId: first.challengeId, code: '123456' }), /new verification/);
    f.time += 61000;
    const second = await f.call('begin', { email });
    f.time += 600001;
    await assert.rejects(f.call('confirm', { challengeId: second.challengeId, code: '123456' }), /new verification/);
});

test('a second approved desktop reuses verification and revocation blocks both replay and queued delivery', async t => {
    const f = await fixture(t);
    await f.verify();
    await f.native.send(1, await f.prepare());
    const second = await I.keyPair(), pair = crypto.generateKeyPairSync('ed25519');
    const device = { id: 'second', name: 'Home', kind: 'desktop', publicKey: second.publicKey, syncthingId: 'second-pc',
        sharingPublicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }) };
    const enroll = await I.sign({ schema: 1, id: 'enroll', identityId: 'alice', kind: 'add-device', author: 'alice-pc', device,
        parents: ['genesis'], publicAuthority: 1, privateEventHash: 'b'.repeat(64) }, f.personal.privateKey);
    const remove = await I.sign({ schema: 1, id: 'remove', identityId: 'alice', kind: 'remove-device', author: 'second', deviceId: 'alice-pc',
        parents: ['enroll'], publicAuthority: 1, privateEventHash: 'c'.repeat(64) }, second.privateKey);
    const status = records => f.host.request(signRecord({ at: f.time, kind: 'invitation-mail', version: 1, action: 'status',
        identityProof: { ...f.proof, records: [...f.proof.records, ...records] }, authorDeviceId: 'second-pc' }, pair.privateKey));
    assert.equal((await status([enroll])).email, 'alice@example.org');
    await status([enroll, remove]);
    await f.restart();
    await assert.rejects(f.native.status(), /approved desktop/);
    await f.host.tick();
    assert.equal((await status([enroll])).deliveries[0].state, 'failed');
    assert.equal(f.sent.length, 1);
});

test('recovery from a crash after SMTP submission never sends the same message twice', async t => {
    const f = await fixture(t);
    await f.verify();
    await f.native.send(1, await f.prepare());
    let durable;
    f.atSubmission = async () => { durable = await f.bytes(); };
    await f.host.tick();
    await f.host.stop();
    f.host = null;
    await fs.writeFile(f.storage, durable);
    await f.restart();
    await f.host.tick();
    assert.equal((await f.native.status()).deliveries[0].state, 'unconfirmed');
    assert.equal(f.sent.length, 2);
});
