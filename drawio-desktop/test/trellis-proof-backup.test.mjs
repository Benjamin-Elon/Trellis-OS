/** Stream round trips include retained history and reject partial or substituted packages. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import crypto from 'node:crypto'; // NEW
import { createProofStore } from '../src/main/trellis-proof-store.js'; // NEW
import { exportProofBackup, restoreProofBackup } from '../src/main/trellis-proof-backup.js'; // NEW
import { signRecord, verifyRecord, canonical } from '../src/main/trellis-share-protocol.js'; // NEW

async function fixture(t) { // NEW
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-proof-backup-')); // NEW
    t.after(async () => { assert.equal(path.dirname(parent), path.resolve(os.tmpdir())); assert.ok(path.basename(parent).startsWith('trellis-proof-backup-')); await fs.rm(parent, { recursive: true, force: true }); }); // NEW
    const scope = { kind: 'project', id: 'garden' }, pair = crypto.generateKeyPairSync('ed25519'); // NEW
    const writeImmutable = async (filename, value) => { await fs.mkdir(path.dirname(filename), { recursive: true }); await fs.writeFile(filename, value, { flag: 'wx' }); }; // NEW
    const store = createProofStore({ directory: path.join(parent, 'source'), scope, writeImmutable }); // NEW
    const old = await store.putRecord({ history: 'old' }), latest = await store.putRecord(signRecord({ scope, previous: old }, pair.privateKey), [old]); // NEW
    const verifyRoots = async (roots, store) => { assert.equal(roots.length, 1); assert.ok(verifyRecord((await store.readRecord(roots[0])).value, pair.publicKey)); }; // NEW
    return { parent, scope, store, old, latest, verifyRoots, destination: path.join(parent, 'restored'), roots: [latest] }; // NEW
} // NEW
async function collect(iterable) { const chunks = []; for await (const chunk of iterable) chunks.push(chunk); return Buffer.concat(chunks); } // NEW
async function* chunks(bytes) { for (let offset = 0; offset < bytes.length; offset += 19) yield bytes.subarray(offset, offset + 19); } // NEW

test('streamed restore preserves original signatures and historical proof bytes', async t => { // NEW
    const f = await fixture(t), bytes = await collect(exportProofBackup(f)); // NEW
    const restored = await restoreProofBackup({ ...f, input: chunks(bytes) }); // NEW
    assert.equal(restored.objects, 2); // NEW
    const store = createProofStore({ directory: restored.directory, scope: f.scope }); // NEW
    await f.verifyRoots(restored.roots, store); assert.deepEqual((await store.readRecord(f.old)).value, { history: 'old' }); // NEW
    assert.equal((await store.readBytes(f.latest)).toString(), (await f.store.readBytes(f.latest)).toString()); // NEW
}); // NEW

test('truncated, modified and wrong-scope streams never publish a destination', async t => { // NEW
    const f = await fixture(t), bytes = await collect(exportProofBackup(f)); // NEW
    const completeLine = bytes.lastIndexOf(Buffer.from('{"count"')); // NEW
    assert.ok(completeLine > 0); // NEW
    await assert.rejects(restoreProofBackup({ ...f, input: chunks(bytes.subarray(0, completeLine)) }), { code: 'PROOF_INCOMPLETE' }); // NEW
    await assert.rejects(fs.stat(f.destination), { code: 'ENOENT' }); // NEW
    const lines = bytes.toString().trim().split('\n').map(JSON.parse); lines[1].ref.hash = 'f'.repeat(64); // NEW
    await assert.rejects(restoreProofBackup({ ...f, input: chunks(Buffer.from(lines.map(canonical).join('\n') + '\n')) }), { code: 'PROOF_HASH' }); // NEW
    await assert.rejects(restoreProofBackup({ ...f, scope: { kind: 'community', id: 'garden' }, input: chunks(bytes) }), { code: 'INVALID_PROOF' }); // NEW
    assert.deepEqual((await fs.readdir(f.parent)).filter(name => name.startsWith('.trellis-proof-restore-')), []); // NEW
}); // NEW

test('restore requires signed-root verification and never replaces an existing project', async t => { // NEW
    const f = await fixture(t), bytes = await collect(exportProofBackup(f)); // NEW
    await assert.rejects(restoreProofBackup({ ...f, verifyRoots: undefined, input: chunks(bytes) }), { code: 'INVALID_PROOF' }); // NEW
    await assert.rejects(restoreProofBackup({ ...f, verifyRoots: async () => { throw new Error('signature mismatch'); }, input: chunks(bytes) }), /signature mismatch/); // NEW
    await fs.mkdir(f.destination); await fs.writeFile(path.join(f.destination, 'keep'), 'original'); // NEW
    await assert.rejects(restoreProofBackup({ ...f, input: chunks(bytes) }), { code: 'PROOF_DESTINATION_EXISTS' }); // NEW
    assert.equal(await fs.readFile(path.join(f.destination, 'keep'), 'utf8'), 'original'); // NEW
}); // NEW

test('missing original sources block a complete backup and traversal addresses are rejected', async t => { // NEW
    const f = await fixture(t); await fs.unlink(f.store.location(f.old)); // NEW
    await assert.rejects(collect(exportProofBackup(f)), { code: 'PROOF_PENDING' }); // NEW
    const header = canonical({ format: 'trellis-proof-backup', version: 2, storage: 'store', scope: f.scope, roots: [f.latest] }); // NEW
    const object = canonical({ kind: 'object', ref: { ...f.old, hash: '../../escape' } }); // NEW
    await assert.rejects(restoreProofBackup({ ...f, input: chunks(Buffer.from(header + '\n' + object + '\n')) }), { code: 'INVALID_PROOF' }); // NEW
    await assert.rejects(fs.stat(path.join(f.parent, 'escape')), { code: 'ENOENT' }); // NEW
}); // NEW

/** Existing 128 MiB signed history objects remain valid while every transport frame stays small. */ // NEW
test('a history object larger than the raster limit streams through bounded chunks and staged restore', async t => { // NEW
    const f = await fixture(t), history = await f.store.putRecord({ retained: 'x'.repeat(33 * 1024 * 1024) }, [], { kind: 'history' }); let maximumChunk = 0; // NEW
    async function* stream() { for await (const chunk of exportProofBackup(f)) { maximumChunk = Math.max(maximumChunk, chunk.length); yield chunk; } } // NEW
    const restored = await restoreProofBackup({ ...f, input: stream() }), store = createProofStore({ directory: restored.directory, scope: f.scope }); assert.equal(restored.objects, 3); assert.ok(maximumChunk < 512 * 1024); assert.equal((await store.readRecord(history)).value.retained.length, 33 * 1024 * 1024); // NEW
}); // NEW

/** Unexpected on-disk entries remain diagnostic evidence and cannot produce a complete portable package. */ // NEW
test('an unexpected retained entry blocks completion and identifies its namespace without rewriting evidence', async t => { // NEW
    const f = await fixture(t), filename = path.join(path.dirname(f.store.location(f.latest)), 'unaddressed.json'), original = 'retained diagnostic bytes', emitted = []; // NEW
    await fs.writeFile(filename, original); // NEW
    await assert.rejects(async () => { for await (const chunk of exportProofBackup(f)) emitted.push(JSON.parse(chunk.toString())); }, { code: 'INVALID_PROOF', namespace: 'record', entry: 'unaddressed.json' }); // NEW
    assert.equal(emitted.some(frame => frame.kind === 'complete'), false); // NEW
    assert.equal(await fs.readFile(filename, 'utf8'), original); await f.verifyRoots(f.roots, f.store); // NEW
}); // NEW
