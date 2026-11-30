/** Real native publication under storage faults; source/backup bytes are the assertions. */ // CHANGE
import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import os from 'node:os'; // CHANGE
import path from 'node:path'; // CHANGE
import { spawnSync } from 'node:child_process'; // CHANGE
import { createNativeFileWriter } from '../src/main/trellis-native-file-writer.js'; // CHANGE

async function fixture(t, options = {}) { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-native-publication-')); // CHANGE
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-native-publication-')); await fs.rm(root, { recursive: true, force: true }); }); // CHANGE
    const filename = path.join(root, 'Garden.drawio'), backup = path.join(root, '.$Garden.drawio.bkp'); // CHANGE
    await fs.writeFile(filename, 'previous document'); await fs.writeFile(backup, 'older backup'); // CHANGE
    const writer = createNativeFileWriter(options), original = await fs.stat(filename); // CHANGE
    return { root, filename, backup, writer, original, save: (data = 'new document', overwrite = false) => writer.save({ path: filename, encoding: 'utf8' }, data, original, overwrite) }; // CHANGE
} // CHANGE

for (const stage of ['backup-write', 'backup-flush', 'backup-rename', 'primary-write', 'primary-flush', 'primary-rename']) test(stage + ' failure preserves a complete document and backup and permits retry', async t => { // CHANGE
    const f = await fixture(t), target = stage.startsWith('backup') ? f.backup : f.filename, code = stage.endsWith('rename') ? 'EIO' : 'ENOSPC'; // CHANGE
    const write = fs.writeFile, rename = fs.rename; // CHANGE
    const failWrite = t.mock.method(fs, 'writeFile', async (filename, data, options) => { // CHANGE
        if (String(filename).startsWith(target + '.')) { await write(filename, stage.endsWith('flush') ? data : data.subarray(0, 4), options); throw Object.assign(new Error('Injected storage failure'), { code }); } // CHANGE
        return write(filename, data, options); // CHANGE
    }); // CHANGE
    if (stage.endsWith('rename')) { failWrite.mock.restore(); t.mock.method(fs, 'rename', async (source, destination) => { if (destination === target) throw Object.assign(new Error('Injected replacement failure'), { code }); return rename(source, destination); }); } // CHANGE
    await assert.rejects(f.save(), { code }); // CHANGE
    assert.equal(await fs.readFile(f.filename, 'utf8'), 'previous document'); // CHANGE
    assert.equal(await fs.readFile(f.backup, 'utf8'), stage.startsWith('backup') ? 'older backup' : 'previous document'); // CHANGE
    t.mock.restoreAll(); await f.save(); assert.equal(await fs.readFile(f.filename, 'utf8'), 'new document'); // CHANGE
}); // CHANGE

test('explicit overwrite still requires its enabled backup, while disabled backups are untouched', async t => { // CHANGE
    const f = await fixture(t); await f.save('overwritten', true); assert.equal(await fs.readFile(f.backup, 'utf8'), 'previous document'); // CHANGE
    const noBackup = createNativeFileWriter({ backupsEnabled: () => false }); await noBackup.save({ path: f.filename }, 'without backup', await fs.stat(f.filename), false); // CHANGE
    assert.equal(await fs.readFile(f.backup, 'utf8'), 'previous document'); // CHANGE
}); // CHANGE

test('an interrupted new save publishes no destination and does not create missing parent directories', async t => { // CHANGE
    const f = await fixture(t), destination = path.join(f.root, 'new.drawio'), write = fs.writeFile; // CHANGE
    t.mock.method(fs, 'writeFile', async (filename, data, options) => { if (String(filename).startsWith(destination + '.')) { await write(filename, data.subarray(0, 2), options); throw Object.assign(new Error('Interrupted'), { code: 'EIO' }); } return write(filename, data, options); }); // CHANGE
    await assert.rejects(f.writer.write(destination, 'new'), { code: 'EIO' }); await assert.rejects(fs.stat(destination), { code: 'ENOENT' }); // CHANGE
    await assert.rejects(f.writer.write(path.join(f.root, 'missing', 'new.drawio'), 'new'), { code: 'ENOENT' }); // CHANGE
    await assert.rejects(fs.stat(path.join(f.root, 'missing')), { code: 'ENOENT' }); // CHANGE
}); // CHANGE

test('binary and Unicode payloads retain their bytes and file permissions', async t => { // CHANGE
    const f = await fixture(t), bytes = Buffer.from([0, 255, 128, 13, 10, 65]); // CHANGE
    await f.writer.write(f.filename, bytes.toString('binary'), 'binary'); assert.deepEqual(await fs.readFile(f.filename), bytes); // CHANGE
    const before = await fs.stat(f.filename); await f.writer.write(f.filename, '🌱 冬', 'utf8'); // CHANGE
    assert.equal(await fs.readFile(f.filename, 'utf8'), '🌱 冬'); assert.equal((await fs.stat(f.filename)).mode & 0o777, before.mode & 0o777); // CHANGE
}); // CHANGE

test('new document and export creation retain the native permission mask', async t => { // CHANGE
    const f = await fixture(t), write = fs.writeFile, modes = []; // CHANGE
    t.mock.method(process, 'umask', () => 0o077); // CHANGE
    t.mock.method(fs, 'writeFile', async (filename, data, options) => { modes.push(options.mode); return write(filename, data, options); }); // CHANGE
    await f.writer.save({ path: path.join(f.root, 'new.drawio') }, 'new document', null, false); // CHANGE
    await f.writer.write(path.join(f.root, 'export.svg'), '<svg/>'); assert.deepEqual(modes, [0o600, 0o600]); // CHANGE
}); // CHANGE

test('hard-link aliases retain the prior revision when the selected path is atomically replaced', async t => { // CHANGE
    const f = await fixture(t), alias = path.join(f.root, 'alias.drawio'); await fs.link(f.filename, alias); await f.save(); // CHANGE
    assert.equal(await fs.readFile(f.filename, 'utf8'), 'new document'); assert.equal(await fs.readFile(alias, 'utf8'), 'previous document'); // CHANGE
}); // CHANGE

test('directory symbolic links resolve to the authorized target without replacing the alias', async t => { // CHANGE
    const f = await fixture(t), aliasDirectory = path.join(f.root, 'alias'), actualDirectory = path.join(f.root, 'actual'); // CHANGE
    await fs.mkdir(actualDirectory); const target = path.join(actualDirectory, 'Linked.drawio'); await fs.writeFile(target, 'linked original'); // CHANGE
    await fs.symlink(actualDirectory, aliasDirectory, process.platform === 'win32' ? 'junction' : 'dir'); // CHANGE
    const checked = [], writer = createNativeFileWriter({ assertAllowed: async filename => { checked.push(filename); } }); // CHANGE
    await writer.save({ path: path.join(aliasDirectory, 'Linked.drawio') }, 'linked replacement', await fs.stat(target), false); // CHANGE
    assert.equal(await fs.readFile(target, 'utf8'), 'linked replacement'); assert.equal((await fs.lstat(aliasDirectory)).isSymbolicLink(), true); assert.ok(checked.includes(target)); // CHANGE
}); // CHANGE

test('hidden Windows backups can be atomically updated and hidden again', async t => { // CHANGE
    const f = await fixture(t, { hideBackup: filename => { if (process.platform === 'win32') assert.equal(spawnSync('attrib', ['+h', filename], { windowsHide: true }).status, 0); } }); // CHANGE
    if (process.platform === 'win32') assert.equal(spawnSync('attrib', ['+h', f.backup], { windowsHide: true }).status, 0); // CHANGE
    await f.save(); assert.equal(await fs.readFile(f.backup, 'utf8'), 'previous document'); // CHANGE
}); // CHANGE

test('cosmetic backup hiding failure reports a warning without discarding a successful save', async t => { // CHANGE
    const warnings = [], f = await fixture(t, { hideBackup: () => { throw Object.assign(Error('Hiding unavailable'), { code: 'EPERM' }); }, onWarning: error => warnings.push(error.code) }); // CHANGE
    await f.save(); assert.deepEqual(warnings, ['EPERM']); assert.equal(await fs.readFile(f.filename, 'utf8'), 'new document'); assert.equal(await fs.readFile(f.backup, 'utf8'), 'previous document'); // CHANGE
}); // CHANGE

test('authorization withdrawn during staging prevents publication and leaves the source usable', async t => { // CHANGE
    let allowed = true; const f = await fixture(t, { backupsEnabled: () => false, assertAllowed: async () => { if (!allowed) throw Object.assign(Error('Write retired'), { code: 'ABORT_ERR' }); } }), write = fs.writeFile; // CHANGE
    t.mock.method(fs, 'writeFile', async (...args) => { await write(...args); allowed = false; }); // CHANGE
    await assert.rejects(f.save(), { code: 'ABORT_ERR' }); assert.equal(await fs.readFile(f.filename, 'utf8'), 'previous document'); // CHANGE
}); // CHANGE

test('concurrent windows cannot both save against the same original revision', async t => { // CHANGE
    const f = await fixture(t), stat = fs.stat; // CHANGE
    t.mock.method(fs, 'stat', async (...args) => { const value = await stat(...args); if (args[0] === f.filename) value.mtimeMs = f.original.mtimeMs; return value; }); // CHANGE: force the timestamp collision observed with fast consecutive Windows replacements.
    const results = await Promise.allSettled([f.save('first'), f.save('second')]); // CHANGE
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1); assert.equal(results.find(result => result.status === 'rejected').reason.message, 'conflict'); // CHANGE
    assert.equal(await fs.readFile(f.backup, 'utf8'), 'previous document'); // CHANGE
}); // CHANGE

test('a destination changed during staging is rejected before publication', async t => { // CHANGE
    const f = await fixture(t, { backupsEnabled: () => false }), write = fs.writeFile; // CHANGE
    t.mock.method(fs, 'writeFile', async (filename, data, options) => { await write(filename, data, options); if (String(filename).startsWith(f.filename + '.')) await write(f.filename, 'external change'); }); // CHANGE
    await assert.rejects(f.save(), /conflict/); assert.equal(await fs.readFile(f.filename, 'utf8'), 'external change'); // CHANGE
}); // CHANGE

test('staged-byte verification is limited to three attempts and never publishes bad bytes', async t => { // CHANGE
    const f = await fixture(t, { backupsEnabled: () => false }), write = fs.writeFile; let attempts = 0; // CHANGE
    t.mock.method(fs, 'writeFile', async (filename, data, options) => { if (String(filename).startsWith(f.filename + '.')) { attempts++; return write(filename, 'dishonest bytes', options); } return write(filename, data, options); }); // CHANGE
    await assert.rejects(f.save(), { code: 'NATIVE_SAVE_VERIFY' }); assert.equal(attempts, 3); assert.equal(await fs.readFile(f.filename, 'utf8'), 'previous document'); // CHANGE
}); // CHANGE
