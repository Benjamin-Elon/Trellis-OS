/** Exercise persistent library restoration, native layout and cached opening in isolated Chromium. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'); // NEW
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // NEW
test('Chromium restores cached library rows and handles revocation before live listing finishes', { timeout: 150000 + 100000 }, async () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const { code, stdout, stderr } = await runElectronFixture([path.join(__dirname, 'helpers/garden-dialog-electron.cjs')], { env, timeout: 140000 });
    const output = stdout + stderr;
    assert.equal(code, 0, output); assert.match(output, /LIBRARY_CACHE_RENDER_OK/); assert.match(output, /LIBRARY_STATUS_DOTS_OK/); assert.match(output, /LIBRARY_ACCESS_REMOVAL_OK/); // CHANGE
}); // NEW
