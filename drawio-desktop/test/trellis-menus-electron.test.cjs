/** Verify menu rendering, connector gestures and content transfer with the shipped Graph in Chromium. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // NEW
const fs = require('node:fs'), os = require('node:os'); // CHANGE
test('Trellis menus preserve native connectors and diagram content import in Electron', { timeout: 100000 + 100000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = await runElectronFixture([path.join(__dirname, 'helpers/trellis-menus-electron.cjs')], { env, timeout: 90000 }); // NEW
    const diagnostics = [result.stdout, result.stderr, result.error?.message].filter(Boolean).join('\n'); // NEW
    const profile = result.stdout?.match(/TRELLIS_MENUS_PROFILE: (.+)/)?.[1].trim(); // CHANGE
    if (profile && result.status != null) { // CHANGE
        const resolved = path.resolve(profile); assert.equal(path.dirname(resolved), path.resolve(os.tmpdir())); assert.ok(path.basename(resolved).startsWith('trellis-menu-test-')); // CHANGE
        fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); // CHANGE: delete only the validated, test-owned profile after Electron exits.
    } // CHANGE
    assert.equal(result.status, 0, diagnostics); assert.match(result.stdout, /TRELLIS_MENUS:passed/); // NEW
}); // NEW
