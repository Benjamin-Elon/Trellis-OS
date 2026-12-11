/** Phone pairing polls both mailbox directions, retains the exact response receipt, and resumes after interruption. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import '../../drawio/src/main/webapp/js/trellis-identity-protocol.js'; // NEW
import { createPhoneConnections } from '../www/field-connections.js'; // NEW
import { createDeviceConnections } from '../../src/main/trellis-device-connections.js'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
const I = globalThis.TrellisIdentityProtocol; // NEW
test('phone pairing skips its own messages and resumes the same installed device and receipt after a lost reply', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-phone-connection-')), origin = 'https://broker.test', messages = [], store = new Map(); let failReceipt = true, installs = 0, receipts = 0, scanned; // NEW
    const requestFetch = async (url, init) => { // NEW
        const parsed = new URL(url); let result; // NEW
        if (init.method === 'POST' && parsed.pathname === '/v1/exchanges') result = { id: 'exchange', kind: 'pairing', expiresAt: Date.now() + 300000, owner: 'a'.repeat(43), guest: 'b'.repeat(43) }; // NEW
        else if (init.method === 'POST') { const value = JSON.parse(init.body), previous = messages.find(message => message.id === value.id); if (previous) assert.equal(I.canonical(previous.envelope), I.canonical(value.envelope)); else messages.push({ ...value, sequence: messages.length + 1 }); if (value.id.startsWith('connected-') && failReceipt) { failReceipt = false; throw Error('Lost HTTP response'); } result = { ok: true }; } // NEW
        else result = { messages: messages.filter(message => message.sequence > Number(parsed.searchParams.get('after') || 0)), cursor: messages.length }; // NEW
        return new Response(JSON.stringify(result), { status: 200 }); // NEW
    }; // NEW
    const phoneKeys = await I.keyPair(), request = await I.sign({ schema: 1, kind: 'identity-request', requestId: 'phone-request', automatic: true, device: { id: 'phone', publicKey: phoneKeys.publicKey, name: 'Phone', kind: 'android' }, expiresAt: Date.now() + 300000 }, phoneKeys.privateKey); // NEW
    const active = { identityId: 'identity', deviceId: 'desktop', generation: 1 }, identities = { session: () => active, requireSession: async () => {}, approvePairRequest: async ({ request }) => ({ setup: { payload: { schema: 1, kind: 'identity-setup', requestId: request.payload.requestId, targetDeviceId: 'phone', identityId: 'identity' } } }) }; // NEW
    const author = createDeviceConnections({ root, identities, baseUrl: origin, fetch: requestFetch, protect: value => value, unprotect: value => value }); // NEW
    t.after(async () => { await author.stop(); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const first = await author.begin({ role: 'author' }); scanned = first.link; // NEW
    const options = { db: { get: key => store.get(key), put: (key, value) => { store.set(key, value); } }, fetch: requestFetch, async nativeCall(method, value) { if (method === 'connectionService') return { origin }; if (method === 'scanConnection') return { text: scanned }; if (method === 'protectPending') return value; if (method === 'unprotectPending') return value; throw Error('Unexpected native call'); }, createRequest: async () => request, async installSetup() { installs++; }, async receipt(requestId) { receipts++; return I.sign({ schema: 1, kind: 'device-connected', requestId, identityId: 'identity', author: 'phone' }, phoneKeys.privateKey); }, onProgress() {} }; // NEW
    let phone = createPhoneConnections(options); await phone.scan(); await phone.poll(); const review = await author.poll(first); assert.equal(review.phase, 'review'); // NEW
    await author.approve({ id: first.id, code: review.code }); await assert.rejects(phone.poll(), /Lost HTTP response/); // NEW
    assert.equal(installs, 1); assert.equal(receipts, 1); phone = createPhoneConnections(options); await phone.poll(); // NEW
    assert.equal(installs, 1); assert.equal(receipts, 1); assert.equal((await author.poll(first)).phase, 'complete'); // NEW
    assert.equal(JSON.stringify(messages).includes('identity-setup'), false); assert.equal(JSON.stringify(messages).includes('privateKey'), false); // NEW
}); // NEW
