/** Real filesystem tests for scoped immutable proof storage and authenticated pages. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import { createProofStore, proofBudget } from '../src/main/trellis-proof-store.js'; // NEW
import { createProofDirectory, verifyProofDirectoryPage } from '../src/main/trellis-proof-directory.js'; // NEW

async function fixture(t, overrides = {}) { // NEW
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-proof-')); // NEW
    t.after(async () => { assert.equal(path.dirname(directory), path.resolve(os.tmpdir())); assert.ok(path.basename(directory).startsWith('trellis-proof-')); await fs.rm(directory, { recursive: true, force: true }); }); // NEW
    const writes = [], publications = [], scope = { kind: 'project', id: 'garden' }; // NEW
    const writeImmutable = async (filename, value) => { await fs.mkdir(path.dirname(filename), { recursive: true }); await fs.writeFile(filename, value, { flag: 'wx' }); writes.push(filename); }; // NEW
    const store = createProofStore({ directory, scope, writeImmutable, onPublish: async names => publications.push(...names), ...overrides }); // NEW
    return { directory, scope, store, writes, publications, writeImmutable }; // NEW
} // NEW

test('canonical proofs deduplicate, preserve bytes, and publish dependencies explicitly', async t => { // NEW
    const f = await fixture(t), first = await f.store.putRecord({ b: 2, a: 1 }), second = await f.store.putRecord({ a: 1, b: 2 }); // NEW
    assert.deepEqual(first, second); assert.equal(f.writes.length, 1); // NEW
    assert.deepEqual((await f.store.readRecord(first)).value, { a: 1, b: 2 }); // NEW
    const dependent = await f.store.putRecord({ proof: first }, [first]); // NEW
    assert.deepEqual((await f.store.readRecord(dependent)).dependencies, [first]); // NEW
    assert.equal(f.writes.length, 2); assert.equal(f.publications.at(-1), f.store.location(dependent)); // NEW
    assert.notEqual((await f.store.putRecord({ a: 2 })).hash, first.hash); // NEW
}); // NEW

test('scope substitution, malformed paths, missing content and corrupt immutable objects fail closed', async t => { // NEW
    const f = await fixture(t), ref = await f.store.putRecord({ secret: 'local' }); // NEW
    await assert.rejects(f.store.readRecord({ ...ref, scope: { kind: 'community', id: 'garden' } }), { code: 'PROOF_SCOPE' }); // NEW
    await assert.rejects(f.store.readRecord({ ...ref, hash: '../escape' }), { code: 'INVALID_PROOF' }); // NEW
    await assert.rejects(f.store.readRecord({ ...ref, hash: 'f'.repeat(64) }), { code: 'PROOF_PENDING' }); // NEW
    await fs.writeFile(f.store.location(ref), 'x'.repeat(ref.bytes)); // NEW
    await assert.rejects(f.store.readRecord(ref), { code: 'PROOF_HASH' }); // NEW
    await assert.rejects(f.store.putRecord({ secret: 'local' }), { code: 'PROOF_HASH' }); // NEW
}); // NEW

test('byte budgets, cancellation and size validation apply before proof use', async t => { // NEW
    const f = await fixture(t), ref = await f.store.putRecord({ data: 'x'.repeat(4096) }); // NEW
    await assert.rejects(f.store.readRecord(ref, proofBudget({ maximum: 100 })), { code: 'REPLAY_LIMIT' }); // NEW
    const controller = new AbortController(); controller.abort(); // NEW
    await assert.rejects(f.store.readRecord(ref, proofBudget({ signal: controller.signal })), { code: 'ABORT_ERR' }); // NEW
    await assert.rejects(f.store.put('index', { text: 'x'.repeat(16384) }), { code: 'INPUT_LIMIT' }); // NEW
    await assert.rejects(f.store.putRecord({ missing: undefined }), { code: 'INVALID_JSON' }); // NEW
}); // NEW

test('failed writes do not publish and identical concurrent puts converge', async t => { // NEW
    const f = await fixture(t), refs = await Promise.all(Array.from({ length: 8 }, () => f.store.putRecord({ same: true }))); // NEW
    assert.ok(refs.every(ref => ref.hash === refs[0].hash)); assert.equal(f.writes.length, 1); // NEW
    const broken = createProofStore({ directory: path.join(f.directory, 'broken'), scope: f.scope, writeImmutable: async () => { throw Object.assign(new Error('full'), { code: 'ENOSPC' }); }, onPublish: async () => assert.fail('failed writes cannot publish') }); // NEW
    await assert.rejects(broken.putRecord({ value: 1 }), { code: 'ENOSPC' }); // NEW
}); // NEW

test('display images are separate, hash verified, and missing media does not affect an authorization record', async t => { // NEW
    const f = await fixture(t), png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aO9sAAAAASUVORK5CYII=', 'base64'); // NEW
    const image = await f.store.put('image', png), evidence = await f.store.putRecord({ allow: true, image }); // NEW
    assert.equal((await f.store.readImage(image)).mime, 'image/png'); // NEW
    assert.deepEqual(await f.store.put('image', png), image); // NEW
    await fs.unlink(f.store.location(image)); // NEW
    assert.equal((await f.store.readRecord(evidence)).value.allow, true); // NEW
    await assert.rejects(f.store.readImage(image), { code: 'PROOF_PENDING' }); // NEW
    await assert.rejects(f.store.put('image', Buffer.from('not an image'))); // NEW
}); // NEW

test('directory pages prove completeness and remain bound to one root', async t => { // NEW
    const f = await fixture(t), directory = createProofDirectory(f.store); let root = null; // NEW
    for (let index = 0; index < 85; index++) { const ref = await f.store.putRecord({ index }); root = (await directory.prepare(root, 'item-' + index, ref)).root; } // NEW
    const keys = new Set(); let cursor = null, first; // NEW
    do { // NEW
        const page = await directory.page(root, { cursor, limit: 7 }); first ||= page; // NEW
        const verified = await verifyProofDirectoryPage(page, root, f.scope); // NEW
        for (const { key, ref } of verified) { assert.ok(!keys.has(key)); keys.add(key); assert.equal((await f.store.readRecord(ref)).value.index, Number(key.slice(5))); } // NEW
        cursor = page.next; // NEW
    } while (cursor); // NEW
    assert.equal(keys.size, 85); // NEW
    const changed = structuredClone(first); changed.entries.pop(); // NEW
    await assert.rejects(verifyProofDirectoryPage(changed, root, f.scope), { code: 'INVALID_PROOF' }); // NEW
    const next = (await directory.prepare(root, 'extra', await f.store.putRecord({ extra: true }))).root; // NEW
    await assert.rejects(directory.page(next, { cursor: first.next }), { code: 'PROOF_ROOT_CHANGED' }); // NEW
    const lookup = await directory.lookup(root, 'item-44'); assert.equal((await f.store.readRecord(lookup.ref)).value.index, 44); // NEW
    assert.equal((await directory.lookup(root, 'absent')).ref, null); // NEW
}); // NEW
