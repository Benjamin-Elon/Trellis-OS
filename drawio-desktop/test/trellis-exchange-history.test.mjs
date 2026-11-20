/** Bounded history uses the production encrypted metadata format and current authorization checks. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import { signRecord, verifyRecord, digest } from '../src/main/trellis-share-protocol.js'; // NEW
import { writeAtomic, writeImmutable } from '../src/main/trellis-syncthing-service.js'; // NEW
import { createCommunityTransport } from '../src/main/trellis-community-transport.js'; // NEW
import { createExchangeArchive } from '../src/main/trellis-exchange-archive.js'; // NEW
import { createExchangeHistory } from '../src/main/trellis-exchange-history.js'; // NEW

async function fixture(t) { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-exchange-history-')); // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-exchange-history-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const pair = crypto.generateKeyPairSync('ed25519'), keys = { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }; // NEW
    const transport = createCommunityTransport({ profile: path.join(root, 'private'), userDataPath: root, deviceId: () => 'coordinator', keys: () => keys, initialize: async () => {}, writeAtomic, writeImmutable }); // NEW
    const endpoint = await transport.endpoint(), archive = createExchangeArchive({ directory: path.join(root, 'archive'), writeImmutable }); let permitted = true, opened = 0, revokeOnOpen = false; // NEW
    const options = { archive, seal: (value, channel) => transport.seal(value, [endpoint], channel), async open(value, channel) { opened++; const result = await transport.open(value, channel); if (revokeOnOpen) permitted = false; return result; }, sign: payload => signRecord(payload, keys.privateKey), verify: record => verifyRecord(record, keys.publicKey), authorize: async scope => permitted && ['alice', 'bob'].includes(scope.identityId) }; // NEW
    const history = createExchangeHistory(options), pointer = { version: 1, stream: digest('private thread'), head: null, count: 0 }; // NEW
    return { root, archive, history, pointer, options, get opened() { return opened; }, revoke() { permitted = false; }, revokeDuringRead() { revokeOnOpen = true; } }; // NEW
} // NEW
const scope = { identityId: 'alice', epoch: 'epoch-a' }; // NEW
const rows = (first, last) => Array.from({ length: last - first + 1 }, (_, index) => ({ id: 'message-' + (first + index), message: 'Confidential message ' + (first + index) })); // NEW

test('threads page in stable reverse order, keep read positions identity-scoped, and retain snapshots across later appends', async t => { // NEW
    const f = await fixture(t), pointer = await f.history.append(f.pointer, rows(1, 65)); // NEW
    assert.equal(pointer.count, 65); assert.deepEqual((await f.history.read(f.pointer, scope)).entries, [], 'unaccepted new pages cannot change the selected pointer'); // NEW
    const first = await f.history.read(pointer, { ...scope, limit: 7 }); assert.deepEqual(first.entries.map(row => row.sequence), [65, 64, 63, 62, 61, 60, 59]); assert.ok(first.next.length <= 1000); // NEW
    assert.equal(await f.history.readPosition(pointer, { ...scope, through: first.through }), 65); // NEW
    const all = [...first.entries]; let cursor = first.next; // NEW
    while (cursor) { const page = await f.history.read(pointer, { ...scope, after: cursor, limit: 13 }); all.push(...page.entries); cursor = page.next; } // NEW
    assert.deepEqual(all.map(row => row.sequence), Array.from({ length: 65 }, (_, index) => 65 - index)); assert.equal(new Set(all.map(row => row.id)).size, 65); // NEW
    const small = await f.history.read(pointer, { ...scope, limit: 2 }), revised = await f.history.append(pointer, rows(66, 67)); // NEW
    const continued = await f.history.read(revised, { ...scope, after: small.next, limit: 3 }); assert.deepEqual(continued.entries.map(row => row.sequence), [63, 62, 61]); // NEW
    assert.deepEqual((await f.history.read(revised, { ...scope, limit: 2 })).entries.map(row => row.sequence), [67, 66]); // NEW
    const restarted = createExchangeHistory(f.options); assert.deepEqual((await restarted.read(pointer, { ...scope, limit: 2 })).entries.map(row => row.sequence), [65, 64]); // NEW
    for (const filename of await fs.readdir(path.join(f.root, 'archive', 'pages'))) assert.equal((await fs.readFile(path.join(f.root, 'archive', 'pages', filename), 'utf8')).includes('Confidential message'), false); // NEW
}); // NEW

test('history cursors reject identity changes, other streams, coordinator changes, tampering and renderer-authored read progress', async t => { // NEW
    const f = await fixture(t), pointer = await f.history.append(f.pointer, rows(1, 10)), page = await f.history.read(pointer, { ...scope, limit: 2 }); // NEW
    await assert.rejects(f.history.read(pointer, { ...scope, identityId: 'bob', after: page.next }), /another identity/); // NEW
    await assert.rejects(f.history.read(pointer, { ...scope, epoch: 'epoch-b', after: page.next }), /coordinator epoch/); // NEW
    await assert.rejects(f.history.read({ ...pointer, stream: digest('unrelated thread') }, { ...scope, after: page.next }), /stream/); // NEW
    const changed = JSON.parse(Buffer.from(page.next, 'base64url').toString('utf8')); changed.payload.offset = 0; // NEW
    await assert.rejects(f.history.read(pointer, { ...scope, after: Buffer.from(JSON.stringify(changed)).toString('base64url') }), /cursor belongs/); // NEW
    await assert.rejects(f.history.readPosition(pointer, { ...scope, identityId: 'bob', through: page.through }), /another identity/); // NEW
    await assert.rejects(f.history.readPosition(pointer, { ...scope, through: '10' }), /JSON|cursor|Unexpected/); // NEW
    await assert.rejects(f.history.read(pointer, { ...scope, after: 'a'.repeat(1001) }), /Invalid Exchange cursor/); // NEW
}); // NEW

test('revocation during decryption closes the read before returning private content and missing pages remain visibly incomplete', async t => { // NEW
    const f = await fixture(t), pointer = await f.history.append(f.pointer, rows(1, 35)); f.revokeDuringRead(); // NEW
    await assert.rejects(f.history.read(pointer, scope), /Current private Exchange history access/); assert.equal(f.opened, 1); // NEW
    await assert.rejects(f.history.read(pointer, scope), /Current private Exchange history access/); assert.equal(f.opened, 1, 'revoked access cannot decrypt another page'); // NEW
    const fresh = await fixture(t), selected = await fresh.history.append(fresh.pointer, rows(1, 2)); // NEW
    await fs.unlink(path.join(fresh.root, 'archive', 'pages', selected.head + '.json')); await assert.rejects(fresh.history.read(selected, scope), { code: 'EXCHANGE_ARCHIVE_PENDING' }); // NEW
}); // NEW

test('history reads and appends touch bounded pages without replaying their lifetime messages', async t => { // NEW
    const f = await fixture(t); let pointer = f.pointer; // NEW
    for (let first = 1; first <= 1000; first += 100) pointer = await f.history.append(pointer, rows(first, first + 99)); // NEW
    const before = f.opened, page = await f.history.read(pointer, { ...scope, limit: 5 }); assert.equal(page.entries[0].sequence, 1000); assert.equal(f.opened - before, 1); // NEW
    const beforeAppend = f.opened; pointer = await f.history.append(pointer, rows(1001, 1001)); assert.ok(f.opened - beforeAppend <= 1); // NEW
    assert.equal(pointer.count, 1001); await assert.rejects(f.history.append(pointer, [{ id: 'forged', sequence: 9000 }]), /Invalid encrypted Exchange history/); // NEW
}); // NEW
