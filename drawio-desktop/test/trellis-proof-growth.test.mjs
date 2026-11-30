/** Cross the former single-record ceiling while every operation reads a bounded selection. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import { createProofStore } from '../src/main/trellis-proof-store.js'; // NEW
import { createProofDirectory, verifyProofDirectoryPage } from '../src/main/trellis-proof-directory.js'; // NEW
import { exportProofBackup, restoreProofBackup } from '../src/main/trellis-proof-backup.js'; // NEW
import { LIMITS } from '../src/main/trellis-input-policy.js'; // NEW

test('more than 128 MiB of retained evidence stays pageable and streams into a verified restore', { timeout: 120000 }, async t => { // NEW
    const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-proof-growth-')); // NEW
    t.after(async () => { assert.equal(path.dirname(parent), path.resolve(os.tmpdir())); assert.ok(path.basename(parent).startsWith('trellis-proof-growth-')); await fs.rm(parent, { recursive: true, force: true }); }); // NEW
    const scope = { kind: 'community', id: 'large-community' }, writeImmutable = async (filename, value) => { await fs.mkdir(path.dirname(filename), { recursive: true }); await fs.writeFile(filename, value, { flag: 'wx' }); }; // NEW
    const store = createProofStore({ directory: path.join(parent, 'source'), scope, writeImmutable }); // NEW
    const directory = createProofDirectory(store), text = 'x'.repeat(4 * 1024 * 1024); let root = null, total = 0; // NEW
    for (let index = 0; index < 34; index++) { // NEW
        const ref = await store.putRecord({ index, text }); total += ref.bytes; // NEW
        assert.ok(ref.bytes < LIMITS.metadata); root = (await directory.prepare(root, 'garden-' + index, ref)).root; // NEW
    } // NEW
    assert.ok(total > LIMITS.record); // NEW
    const page = await directory.page(root, { limit: 2 }); assert.equal((await verifyProofDirectoryPage(page, root, scope)).length, 2); // NEW
    assert.ok(Buffer.byteLength(JSON.stringify(page)) < 16384); // NEW
    const capture = await store.putRecord({ root, kind: 'test-capture' }, [root]); // NEW
    const verifyRoots = async (roots, source) => { // NEW
        assert.deepEqual(roots, [capture]); const saved = await source.readRecord(capture); assert.deepEqual(saved.value.root, root); // NEW
        // Production owners additionally verify their signed project/community root here. // NEW
        const selected = createProofDirectory(source); assert.equal((await selected.page(root, { limit: 2 })).entries.length, 2); // NEW
    }; // NEW
    const input = exportProofBackup({ store, roots: [capture], verifyRoots }); // NEW
    const restored = await restoreProofBackup({ input, destination: path.join(parent, 'restored'), scope, verifyRoots }); // NEW
    assert.ok(restored.objects >= 35); // NEW
    const receiver = createProofStore({ directory: restored.directory, scope }), selected = await createProofDirectory(receiver).lookup(root, 'garden-33'); // NEW
    assert.equal((await receiver.readRecord(selected.ref)).value.index, 33); // NEW
}); // NEW
