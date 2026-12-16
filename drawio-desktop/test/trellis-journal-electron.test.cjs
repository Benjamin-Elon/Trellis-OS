/** A disposable hidden Chromium window exercises the actual preload and native journal IPC. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // NEW
test('journal reader, shared composer, publication, community images and narrow layouts work in Chromium', { timeout: 180000 + 100000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const { code, stdout, stderr } = await runElectronFixture([path.join(__dirname, 'helpers/journal-electron.cjs')], { env, timeout: 80000 });
    const output = stdout + stderr;
    try { assert.equal(code, 0, output); assert.match(output, /JOURNAL_ELECTRON_OK/); } finally { const match = output.match(/JOURNAL_PROFILE ("[^\r\n]+")/); if (match && code !== null) { const profile = JSON.parse(match[1]), os = require('node:os'); assert.equal(path.dirname(profile), path.resolve(os.tmpdir())); assert.ok(path.basename(profile).startsWith('trellis-journal-electron-')); await require('node:fs/promises').rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } } // NEW
}); // NEW

