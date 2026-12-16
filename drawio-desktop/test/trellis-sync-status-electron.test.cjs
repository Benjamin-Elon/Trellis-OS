const test = require('node:test'), assert = require('node:assert/strict'); // NEW
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // NEW
const path = require('node:path'); // NEW

test('Sync native controls preserve geometry, keyboard focus, theme contrast, and collaboration handoff', { timeout: 60000 + 100000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const { code, stdout, stderr } = await runElectronFixture([path.join(__dirname, 'helpers/trellis-sync-status-electron.cjs')], { env, timeout: 45000 });
    const output = stdout + stderr;
    assert.equal(code, 0, output); assert.match(output, /"ok":true/, output); // NEW // NEW
}); // NEW
