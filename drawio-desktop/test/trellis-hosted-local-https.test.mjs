/** Exercise the actual Compose proxy/broker, never a test-only HTTP or certificate-verification bypass. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import https from 'node:https';
import { spawn } from 'node:child_process'; // NEW
import '../drawio/src/main/webapp/js/trellis-identity-protocol.js'; // NEW
import '../drawio/src/main/webapp/js/trellis-exchange-protocol.js'; // NEW
const I = globalThis.TrellisIdentityProtocol, X = globalThis.TrellisExchangeProtocol, origin = process.env.TRELLIS_LOCAL_BROKER_URL, external = { skip: !origin, timeout: 90000 }; // NEW
test('HTTPS broker preserves encrypted message identity, rejects capability confusion and revokes links', external, async () => { // NEW
    assert.equal(new URL(origin).protocol, 'https:'); const client = X.client(origin), mailbox = await client.create('pairing'), a = await I.keyPair('ECDH'), b = await I.keyPair('ECDH'), other = await I.keyPair('ECDH'); // NEW
    const link = X.link(mailbox, origin, a.publicKey, 'request'), parsed = X.parseLink(link, origin); assert.equal(parsed.capability, mailbox.guest); assert.throws(() => X.parseLink(link, 'https://another.example'), /another connection service/); // NEW
    const envelope = await X.seal({ request: 'Synthetic local enrollment' }, b.privateKey, a.publicKey, mailbox.id), message = { id: 'tls-enrollment', envelope }; // NEW
    await client.publish(mailbox.id, mailbox.guest, message); assert.equal((await client.publish(mailbox.id, mailbox.guest, message)).duplicate, true); // NEW
    await assert.rejects(client.publish(mailbox.id, mailbox.guest, { ...message, envelope: { data: 'different' } }), error => error.status === 409); // NEW
    await assert.rejects(client.read(mailbox.id, 'a'.repeat(43)), error => error.status === 403); // NEW
    const received = (await client.read(mailbox.id, mailbox.owner)).messages[0].envelope; assert.deepEqual(await X.open(received, a.privateKey, b.publicKey, mailbox.id), { request: 'Synthetic local enrollment' }); await assert.rejects(X.open(received, other.privateKey, b.publicKey, mailbox.id)); // NEW
    const page = await fetch(link); assert.equal(page.status, 200); assert.equal(page.headers.get('referrer-policy'), 'no-referrer'); assert.equal((await page.text()).includes(mailbox.guest), false); // NEW
    await client.revoke(mailbox.id, mailbox.owner); await assert.rejects(client.read(mailbox.id, mailbox.guest), error => error.status === 410); // NEW
}); // NEW
test('untrusted TLS cannot reach the broker and oversized requests are rejected', external, async () => { // NEW
    const env = { ...process.env }; delete env.NODE_EXTRA_CA_CERTS; delete env.NODE_TLS_REJECT_UNAUTHORIZED; delete env.NODE_OPTIONS; // NEW
    const result = await new Promise((resolve, reject) => { const child = spawn(process.execPath, ['--input-type=module', '-e', 'try { await fetch(process.argv[1]); process.exitCode=1; } catch(error) { if (!/CERT|SELF_SIGNED|ISSUER|UNABLE_TO_VERIFY_LEAF_SIGNATURE/.test(error.cause?.code || "")) process.exitCode=2; }', origin + '/connect'], { env }); child.on('error', reject); child.on('exit', resolve); }); assert.equal(result, 0, 'The request must fail specifically because the CA is untrusted.'); // NEW
    // Exercise both the broker's 16 MiB message bound and the proxy's 24 MiB body bound.
    const client = X.client(origin), mailbox = await client.create('pairing');
    await assert.rejects(client.publish(mailbox.id, mailbox.guest, {
        id: 'oversize', envelope: { data: 'x'.repeat(18 * 1024 * 1024) }
    }), error => error.status === 413);
    const status = await new Promise((resolve, reject) => {
        const request = https.request(origin + '/v1/exchanges', { method: 'POST',
            headers: { 'Content-Length': 24 * 1024 * 1024 + 1, Expect: '100-continue' }
        }, response => { response.resume(); resolve(response.statusCode); request.end(); });
        request.on('continue', () => request.destroy(Error('Proxy accepted an oversized request body.')));
        request.on('error', reject);
        request.flushHeaders();
    });
    assert.equal(status, 413);
}); // NEW
test('expired exchanges and client request limits are enforced through the TLS proxy', external, async () => { // NEW
    const response = await fetch(origin + '/v1/exchanges', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'pairing', expiresIn: 1000 }) }); assert.equal(response.status, 201); const mailbox = await response.json(); // NEW
    await new Promise(resolve => setTimeout(resolve, 1200)); const expired = await fetch(origin + '/v1/exchanges/' + mailbox.id, { headers: { Authorization: 'Bearer ' + mailbox.owner } }); assert.equal(expired.status, 410); // NEW
    let limited = false; for (let index = 0; index < 130; index++) { const response = await fetch(origin + '/v1/exchanges/limit-probe'); await response.arrayBuffer(); if (response.status === 429) { limited = true; break; } } assert.equal(limited, true); // NEW
}); // NEW
