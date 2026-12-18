/** Exercise the actual production publication primitive, including partial writes and competing writers. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import { writeImmutable, writeAtomic } from '../src/main/trellis-syncthing-service.js'; // NEW

async function recordPath(t) { // NEW
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-record-publication-')); // NEW
    t.after(async () => { assert.equal(path.dirname(directory), path.resolve(os.tmpdir())); assert.ok(path.basename(directory).startsWith('trellis-record-publication-')); await fs.rm(directory, { recursive: true, force: true }); }); // NEW
    return path.join(directory, 'accepted.json'); // NEW
} // NEW

test('immutable encoding, permission and publication options retain exact idempotent bytes', async t => { // CHANGE
    const filename = await recordPath(t), text = '🌱 冬', options = { canonicalText: true, encoding: 'utf16le', createParents: false, mode: 0o600, beforeCommit: async staged => assert.deepEqual(await fs.readFile(staged), Buffer.from(text, 'utf16le')) }; // CHANGE
    await writeImmutable(filename, text, options); await writeImmutable(filename, text, options); // CHANGE
    assert.deepEqual(await fs.readFile(filename), Buffer.from(text, 'utf16le')); // CHANGE
    await assert.rejects(writeImmutable(filename, text, { ...options, encoding: 'utf8', beforeCommit: () => {} }), { code: 'EEXIST' }); // CHANGE
    await assert.rejects(writeImmutable(path.join(path.dirname(filename), 'missing', 'record.json'), text, options), { code: 'ENOENT' }); // CHANGE
}); // CHANGE

test('an interrupted immutable write never publishes a truncated record and can be retried', async t => { // NEW
    const filename = await recordPath(t), original = fs.writeFile; // NEW
    fs.writeFile = async function (temporary, data, options) { if (temporary.startsWith(filename + '.')) { await original(temporary, data.slice(0, 4), options); throw Object.assign(new Error('Interrupted temporary write'), { code: 'EIO' }); } return original(temporary, data, options); }; // NEW
    try { await assert.rejects(writeImmutable(filename, { accepted: true }), /Interrupted temporary write/); } finally { fs.writeFile = original; } // NEW
    await assert.rejects(fs.stat(filename), { code: 'ENOENT' }); // NEW
    assert.deepEqual(await fs.readdir(path.dirname(filename)), []); // NEW
    await writeImmutable(filename, { accepted: true }); // NEW
    assert.deepEqual(JSON.parse(await fs.readFile(filename, 'utf8')), { accepted: true }); // NEW
}); // NEW

test('immutable retries are idempotent and conflicting writers cannot replace the accepted record', async t => { // NEW
    const filename = await recordPath(t); // NEW
    await Promise.all(Array.from({ length: 8 }, () => writeImmutable(filename, { accepted: 'original' }))); // NEW
    await assert.rejects(writeImmutable(filename, { accepted: 'conflict' }), { code: 'EEXIST' }); // NEW
    assert.deepEqual(JSON.parse(await fs.readFile(filename, 'utf8')), { accepted: 'original' }); // NEW
    assert.deepEqual(await fs.readdir(path.dirname(filename)), ['accepted.json']); // NEW
}); // NEW

test('a failed immutable publication preserves the existing record and removes its temporary file', async t => { // NEW
    const filename = await recordPath(t), original = fs.link; // NEW
    await writeImmutable(filename, { accepted: 'original' }); // NEW
    fs.link = async function (source, target) { if (target === filename) throw Object.assign(new Error('Publication unavailable'), { code: 'EPERM' }); return original(source, target); }; // NEW
    try { await assert.rejects(writeImmutable(filename, { accepted: 'replacement' }), /Publication unavailable/); } finally { fs.link = original; } // NEW
    assert.deepEqual(JSON.parse(await fs.readFile(filename, 'utf8')), { accepted: 'original' }); // NEW
    assert.deepEqual(await fs.readdir(path.dirname(filename)), ['accepted.json']); // NEW
}); // NEW

test('Windows atomic replacement retains one flushed payload through a longer transient destination lock', { timeout: 5000 }, async t => { // NEW
    const filename = await recordPath(t); await fs.writeFile(filename, 'previous');
    const rename = fs.rename, write = fs.writeFile, attempts = []; let writes = 0;
    t.mock.method(fs, 'writeFile', async (target, data, options) => { if (String(target).startsWith(filename + '.')) { writes++; assert.equal(data, 'replacement'); assert.equal(options.flush, true); } return write(target, data, options); });
    t.mock.method(fs, 'rename', async (source, target) => {
        if (target === filename) { attempts.push(source); if (attempts.length <= 5) throw Object.assign(new Error('Destination is temporarily busy'), { code: 'EPERM' }); }
        return rename(source, target);
    });
    if (process.platform === 'win32') { await writeAtomic(filename, 'replacement'); assert.equal(await fs.readFile(filename, 'utf8'), 'replacement'); assert.ok(attempts.length > 5); }
    else { await assert.rejects(writeAtomic(filename, 'replacement'), { code: 'EPERM' }); assert.equal(await fs.readFile(filename, 'utf8'), 'previous'); assert.equal(attempts.length, 1); }
    assert.equal(writes, 1); assert.equal(new Set(attempts).size, 1); assert.deepEqual(await fs.readdir(path.dirname(filename)), ['accepted.json']);
});

test('permanent atomic replacement failure is bounded and preserves the previous file', { timeout: 5000 }, async t => { // NEW
    const filename = await recordPath(t); await fs.writeFile(filename, 'previous'); const attempts = [], rename = fs.rename;
    t.mock.method(fs, 'rename', async (source, target) => { if (target === filename) { attempts.push(source); throw Object.assign(new Error('Destination remains busy'), { code: 'EBUSY' }); } return rename(source, target); });
    await assert.rejects(writeAtomic(filename, 'replacement'), { code: 'EBUSY' });
    assert.ok(attempts.length > 0 && attempts.length < 20); assert.equal(new Set(attempts).size, 1);
    assert.equal(await fs.readFile(filename, 'utf8'), 'previous'); assert.deepEqual(await fs.readdir(path.dirname(filename)), ['accepted.json']);
});

test('exclusive creation rejects identical content and a cancelled replacement leaves no staging file', async t => {
    const filename = await recordPath(t), record = { id: 'garden' };
    await writeImmutable(filename, record);
    await assert.rejects(writeImmutable(filename, record, { allowIdentical: false }), { code: 'EEXIST' });
    await assert.rejects(writeAtomic(filename, 'new', {
        beforeCommit: () => { throw Error('Session changed'); }
    }), /Session changed/);
    assert.deepEqual(JSON.parse(await fs.readFile(filename, 'utf8')), record);
    assert.deepEqual(await fs.readdir(path.dirname(filename)), [path.basename(filename)]);
});
