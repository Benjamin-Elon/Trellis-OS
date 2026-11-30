// NEW: Two Electron processes must decrypt the same isolated synthetic profile entry.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto'); // NEW
test('profile API key vault and OS encryption survive a fresh Electron process', { timeout: 90000 }, async t => { // CHANGE: allow both cold Electron launches on a busy Windows host.
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-api-key-storage-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const syntheticVault = randomBytes(32).toString('base64'); // NEW: synthetic only; never read a real identity or provider key.
    for (const mode of ['write', 'read']) {
        const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
        const result = await new Promise((resolve, reject) => {
            const child = spawn(require('electron'), [path.join(__dirname, 'helpers/api-keys-storage-electron.cjs'), mode, root, syntheticVault], { env, windowsHide: true, signal: t.signal }); // CHANGE: both isolated processes unlock the same synthetic vault.
            let output = '';
            child.stdout.on('data', data => { output += data; }); child.stderr.on('data', data => { output += data; });
            child.once('error', error => { t.diagnostic(output); reject(error); }); child.once('close', code => resolve({ code, output })); // CHANGE: drain owned output before profile cleanup.
        });
        assert.equal(result.code, 0, result.output);
        assert.match(result.output, /OS encrypted profile key verified/);
    }
});
