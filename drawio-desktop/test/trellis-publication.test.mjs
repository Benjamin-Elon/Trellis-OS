/** Scanner-lock cleanup must preserve immutable publication and distinguish sharing violations from other I/O failures. */ // CHANGE
import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import os from 'node:os'; // CHANGE
import path from 'node:path'; // CHANGE
import { writeAtomic, writeImmutable } from '../src/main/trellis-syncthing-service.js'; // CHANGE
for (const immutable of [false, true]) test((immutable ? 'immutable' : 'atomic') + ' publication retries transient Windows scanner cleanup locks', async t => { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-publication-')); t.after(() => fs.rm(root, { recursive: true, force: true })); // CHANGE
    const original = fs.rm, filename = path.join(root, 'record.json'); let attempts = 0; // CHANGE
    t.mock.method(fs, 'rm', async (selected, options) => { if (selected.startsWith(filename + '.') && ++attempts <= 2 && process.platform === 'win32') throw Object.assign(new Error('Scanner holds temporary file'), { code: 'EBUSY' }); return original(selected, options); }); // CHANGE
    if (immutable) await writeImmutable(filename, { accepted: true }); else await writeAtomic(filename, '{"accepted":true}'); // CHANGE
    assert.deepEqual(JSON.parse(await fs.readFile(filename, 'utf8')), { accepted: true }); assert.equal(attempts, process.platform === 'win32' ? 3 : 1); assert.deepEqual(await fs.readdir(root), ['record.json']); // CHANGE
}); // CHANGE
test('exhausted cleanup preserves the published immutable record and an exact retry cannot replace it', async t => { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-publication-')); t.after(() => fs.rm(root, { recursive: true, force: true })); // CHANGE
    const original = fs.rm, filename = path.join(root, 'record.json'); let attempts = 0; // CHANGE
    const mocked = t.mock.method(fs, 'rm', async (selected, options) => { if (selected.startsWith(filename + '.')) { attempts++; throw Object.assign(new Error('Persistent scanner lock'), { code: 'EBUSY' }); } return original(selected, options); }); // CHANGE
    await assert.rejects(writeImmutable(filename, { accepted: true }), { code: 'EBUSY' }); assert.equal(attempts, process.platform === 'win32' ? 5 : 1); mocked.mock.restore(); // CHANGE
    await writeImmutable(filename, { accepted: true }); await assert.rejects(writeImmutable(filename, { accepted: false }), { code: 'EEXIST' }); assert.deepEqual(JSON.parse(await fs.readFile(filename, 'utf8')), { accepted: true }); // CHANGE
}); // CHANGE
test('unrelated cleanup I/O failures are propagated immediately', async t => { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-publication-')); t.after(() => fs.rm(root, { recursive: true, force: true })); // CHANGE
    const original = fs.rm, filename = path.join(root, 'record.json'); let attempts = 0; // CHANGE
    t.mock.method(fs, 'rm', async (selected, options) => { if (selected.startsWith(filename + '.')) { attempts++; throw Object.assign(new Error('I/O failure'), { code: 'EIO' }); } return original(selected, options); }); // CHANGE
    await assert.rejects(writeImmutable(filename, { accepted: true }), { code: 'EIO' }); assert.equal(attempts, 1); // CHANGE
}); // CHANGE
