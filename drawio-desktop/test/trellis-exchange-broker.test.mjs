/** Exercise the public ciphertext boundary and durable recovery without installed profiles. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import { createExchangeBroker, createExchangeHttpServer } from '../src/main/trellis-exchange-broker.js'; // NEW
import '../drawio/src/main/webapp/js/trellis-identity-protocol.js'; // NEW
import '../drawio/src/main/webapp/js/trellis-exchange-protocol.js'; // NEW
const p = globalThis.TrellisIdentityProtocol, exchange = globalThis.TrellisExchangeProtocol; // NEW

test('the HTTP rate limiter advertises the remaining window and resumes at the boundary', async t => { // NEW
    let clock = 58200;
    const server = createExchangeHttpServer({ broker: {}, requestsPerMinute: 1, now: () => clock });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const get = () => fetch('http://127.0.0.1:' + server.address().port + '/unknown');
    assert.equal((await get()).status, 404);
    const limited = await get();
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get('Retry-After'), '2');
    assert.equal((await limited.json()).retryAfter, 2);
    clock = 60000;
    assert.equal((await get()).status, 404);
});

test('ciphertext mailboxes survive restart, reject capability confusion and preserve message identity', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-broker-')); let now = 1000; // NEW
    let broker = await createExchangeBroker({ root, now: () => now }); t.after(async () => { await broker.stop(); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const session = await broker.create({ kind: 'pairing' }), first = { id: 'request', envelope: { iv: 'ciphertext', data: 'encrypted-only' } }; // NEW
    await assert.rejects(broker.read(session.id, session.owner + 'x'), { status: 403 }); // NEW
    await broker.publish(session.id, session.guest, first); // NEW
    assert.equal((await broker.read(session.id, session.guest)).messages.length, 0); // NEW
    assert.equal((await broker.publish(session.id, session.guest, first)).duplicate, true); // NEW
    await assert.rejects(broker.publish(session.id, session.guest, { ...first, envelope: { data: 'different' } }), { status: 409 }); // NEW
    await broker.stop(); broker = await createExchangeBroker({ root, now: () => now }); // NEW
    assert.deepEqual((await broker.read(session.id, session.owner)).messages.map(message => message.envelope), [first.envelope]); // NEW
    await assert.rejects(broker.revoke(session.id, session.guest), { status: 403 }); // NEW
    now = session.expiresAt; await assert.rejects(broker.read(session.id, session.owner), { status: 410 }); // NEW
}); // NEW

test('HTTP exchange carries device-targeted encrypted content and connection fragments stay out of requests', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-broker-http-')), broker = await createExchangeBroker({ root }); // NEW
    const server = createExchangeHttpServer({ broker }); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); // NEW
    t.after(async () => { await new Promise(resolve => server.close(resolve)); await broker.stop(); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const origin = 'http://127.0.0.1:' + server.address().port, client = exchange.client(origin, { allowLoopback: true }), session = await client.create('pairing'); // NEW
    const author = await p.keyPair('ECDH'), phone = await p.keyPair('ECDH'), other = await p.keyPair('ECDH'), url = exchange.link(session, origin, author.publicKey, 'request'); // NEW
    assert.equal(exchange.parseLink(url, origin).capability, session.guest); // NEW
    assert.throws(() => exchange.parseLink(url, 'https://different.example'), /another connection service/); // NEW
    const context = session.id + ':phone', envelope = await exchange.seal({ request: 'private device request' }, phone.privateKey, author.publicKey, context); // NEW
    await client.publish(session.id, session.guest, { id: 'phone', envelope }); // NEW
    const received = (await client.read(session.id, session.owner)).messages[0].envelope; // NEW
    assert.deepEqual(await exchange.open(received, author.privateKey, phone.publicKey, context), { request: 'private device request' }); // NEW
    await assert.rejects(exchange.open(received, other.privateKey, phone.publicKey, context)); // NEW
    await assert.rejects(exchange.open(received, author.privateKey, phone.publicKey, context + ':other')); // NEW
    const page = await fetch(url); assert.equal(page.headers.get('referrer-policy'), 'no-referrer'); assert.equal((await page.text()).includes(session.guest), false); // NEW
    await client.revoke(session.id, session.owner); await assert.rejects(client.read(session.id, session.guest), { status: 410 }); // NEW
}); // NEW

test('expiry, active-scope quotas and per-message bounds apply before durable publication', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-broker-limits-')), broker = await createExchangeBroker({ root, maxExchanges: 1, maxMessageBytes: 100 }); // NEW
    t.after(async () => { await broker.stop(); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    await assert.rejects(broker.create({ kind: 'pairing', expiresIn: 300001 }), { status: 400 }); // NEW
    const session = await broker.create({ kind: 'pairing' }); // NEW
    await assert.rejects(broker.create({ kind: 'pairing' }), { status: 429 }); // NEW
    await assert.rejects(broker.publish(session.id, session.guest, { id: 'big', envelope: { data: 'x'.repeat(100) } }), { status: 413 }); // NEW
    assert.equal((await broker.read(session.id, session.owner)).cursor, 0); // NEW
}); // NEW
