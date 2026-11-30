/** Integration tests cover signed heads, exact retries, crash recovery and bounded current-state reads. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import crypto from 'node:crypto'; // NEW
import { createProofStore } from '../src/main/trellis-proof-store.js'; // NEW
import { createProofState } from '../src/main/trellis-proof-state.js'; // NEW
import { createProofAuthority } from '../src/main/trellis-proof-authority.js'; // NEW
import { canonical } from '../src/main/trellis-share-protocol.js'; // NEW
import { verifyProofDirectoryPage } from '../src/main/trellis-proof-directory.js'; // NEW

async function fixture(t) { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-proof-state-')); // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-proof-state-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const scope = { kind: 'project', id: 'garden' }, pair = crypto.generateKeyPairSync('ed25519'), keys = { privateKey: pair.privateKey, publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }) }; // NEW
    let failHead = false, accepting = true, reads = 0; const publications = []; // NEW
    const writeImmutable = async (filename, value, options = {}) => { await fs.mkdir(path.dirname(filename), { recursive: true }); await fs.writeFile(filename, options.canonicalText ? value : JSON.stringify(value), { flag: 'wx' }); }; // NEW
    const writeAtomic = async (filename, value) => { // NEW
        if (failHead && path.basename(filename) === 'head.json') { failHead = false; throw Object.assign(new Error('head failure'), { code: 'EIO' }); } // NEW
        await fs.mkdir(path.dirname(filename), { recursive: true }); const temporary = filename + '.tmp'; await fs.writeFile(temporary, value); await fs.rename(temporary, filename); // NEW
    }; // NEW
    const rawStore = createProofStore({ directory: path.join(root, 'proofs'), scope, writeImmutable, onPublish: async files => publications.push(...files) }); // NEW
    const store = { ...rawStore, readRecord: async (...args) => { reads++; return rawStore.readRecord(...args); } }; // NEW
    const source = await store.putRecord({ allowed: true }), anchor = { epoch: 'initial-device', sequence: 0, hash: 'a'.repeat(64) }; // NEW
    const verifyRole = async () => ({ scope, deviceId: 'device', publicKey: keys.publicKey, epoch: anchor.epoch }); // NEW
    const authority = createProofAuthority({ scope, requesterDeviceId: 'device', verifyRole, readPosition: async () => anchor, verifySources: async ({ sources }) => { assert.deepEqual((await store.readRecord(sources[0])).value, { allowed: true }); return { summary: { allowed: true } }; } }); // NEW
    const options = { store, privateDirectory: path.join(root, 'private'), deviceId: 'device', keys, verifyRole, currentRole: verifyRole, authorizeCommand: request => authority.authorize({ operation: request.operation, intent: request, fallback: { sources: [source], evidenceRoot: source, position: anchor } }), validateCommand: async request => { assert.equal(request.operation, 'update'); }, assertAccepting: async () => { if (!accepting) throw Object.assign(new Error('offline'), { code: 'COORDINATOR_UNAVAILABLE' }); }, writeAtomic, writeImmutable, onPublish: async files => publications.push(...files) }; // NEW
    return { root, store, source, scope, options, create: () => createProofState(options), publications, failHead: () => { failHead = true; }, setAccepting: value => { accepting = value; }, reads: () => reads, clearReads: () => { reads = 0; } }; // NEW
} // NEW
const command = (id, key, ref) => ({ id, operation: 'update', changes: [{ key, ref }] }); // NEW

test('compact signed heads point to authenticated entries and retain source authorization', async t => { // NEW
    const f = await fixture(t), state = f.create(), value = await f.store.putRecord({ name: 'bed' }), request = command('first', 'bed', value); // NEW
    const receipt = await state.accept(request), head = await state.read(); // NEW
    assert.equal(head.payload.position.hash, receipt.payload.commit.hash); assert.ok(Buffer.byteLength(canonical(head)) < 2048); // NEW
    const response = await state.page({ limit: 5 }); assert.deepEqual(await verifyProofDirectoryPage(response.page, head.payload.root, f.scope), [{ key: 'bed', ref: value }]); // NEW
    const commit = await f.store.readRecord(head.payload.commit), audit = await f.store.readRecord(commit.value.payload.authorization); // NEW
    assert.equal(audit.value.mode, 'independently-verified'); assert.deepEqual(audit.dependencies, [f.source]); // NEW
    assert.deepEqual(await state.accept(request), receipt); // NEW
    await assert.rejects(state.accept(command('first', 'other', value)), { code: 'PROOF_REQUEST_COLLISION' }); // NEW
    assert.equal(f.publications.at(-1), path.join(f.store.directory, 'head.json')); // NEW
}); // NEW

test('interrupted publication recovers before another command and never reports an orphan as accepted', async t => { // NEW
    const f = await fixture(t), state = f.create(), ref = await f.store.putRecord({ value: 1 }); f.failHead(); // NEW
    await assert.rejects(state.accept(command('first', 'one', ref)), { code: 'EIO' }); // NEW
    const restarted = f.create(), second = await restarted.accept(command('second', 'two', ref)); // NEW
    assert.equal(second.payload.position.sequence, 1); // NEW
    assert.equal((await restarted.accept(command('first', 'one', ref))).payload.position.sequence, 0); // NEW
    assert.deepEqual((await restarted.lookup('one')).ref, ref); assert.deepEqual((await restarted.lookup('two')).ref, ref); // NEW
}); // NEW

test('coordinator availability gates writes and signed rollback remains rejected after restart', async t => { // NEW
    const f = await fixture(t), state = f.create(), ref = await f.store.putRecord({ value: 1 }); // NEW
    await state.accept(command('first', 'one', ref)); const original = await fs.readFile(path.join(f.store.directory, 'head.json')); // NEW
    f.setAccepting(false); await assert.rejects(state.accept(command('offline', 'two', ref)), { code: 'COORDINATOR_UNAVAILABLE' }); // NEW
    f.setAccepting(true); await state.accept(command('second', 'two', ref)); // NEW
    await fs.writeFile(path.join(f.store.directory, 'head.json'), original); // NEW
    await assert.rejects(f.create().read(), { code: 'PROOF_ROLLBACK' }); // NEW
}); // NEW

test('ordinary reads do not traverse retained commits as history grows', async t => { // NEW
    const f = await fixture(t), state = f.create(), ref = await f.store.putRecord({ value: 1 }); // NEW
    for (let index = 0; index < 35; index++) await state.accept(command('request-' + index, 'current', ref)); // NEW
    f.clearReads(); const head = await f.create().read(); // NEW
    assert.equal(head.payload.position.sequence, 34); assert.equal(f.reads(), 1); // NEW
    const commit = (await f.store.readRecord(head.payload.commit)).value.payload; // NEW
    assert.ok(commit.previous); assert.equal(commit.request.id, 'request-34'); // NEW
}); // NEW

test('caller snapshot mutations and missing heads cannot reset the private rollback floor', async t => { // NEW
    const f = await fixture(t), state = f.create(), ref = await f.store.putRecord({ value: 1 }); // NEW
    await state.accept(command('first', 'one', ref)); const original = await fs.readFile(path.join(f.store.directory, 'head.json')); // NEW
    await state.accept(command('second', 'two', ref)); const snapshot = await state.read(); snapshot.payload.position.sequence = 0; // NEW
    await fs.writeFile(path.join(f.store.directory, 'head.json'), original); // NEW
    await assert.rejects(state.read(), { code: 'PROOF_ROLLBACK' }); // NEW
    await fs.unlink(path.join(f.store.directory, 'head.json')); // NEW
    await assert.rejects(f.create().accept(command('third', 'three', ref)), { code: 'PROOF_PENDING' }); // NEW
}); // NEW
