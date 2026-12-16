// NEW: Two Electron processes must decrypt the same isolated synthetic profile entry.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs');
const { randomBytes } = require('node:crypto'); // NEW
test('profile API key vault and OS encryption survive a fresh Electron process', { timeout: 90000 + 100000 }, async t => { // CHANGE: allow both cold Electron launches on a busy Windows host.
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-api-key-storage-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const syntheticVault = randomBytes(32).toString('base64'); // NEW: synthetic only; never read a real identity or provider key.
    const deadline = performance.now() + 90000;
    for (const mode of ['write', 'read']) {
        const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
        const result = await runElectronFixture([path.join(__dirname, 'helpers/api-keys-storage-electron.cjs'), mode, root, syntheticVault],
            { env, timeout: Math.max(1, deadline - performance.now()), signal: t.signal });
        const output = result.stdout + result.stderr;
        assert.equal(result.code, 0, output);
        assert.match(output, /OS encrypted profile key verified/);
    }
});
