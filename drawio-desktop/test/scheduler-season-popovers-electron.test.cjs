const assert = require('node:assert/strict'); // CHANGE
const test = require('node:test'); // CHANGE
const path = require('node:path'); // CHANGE
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // CHANGE

test('season popovers use live Chromium hover, pointer and keyboard handlers with production placement', { timeout: 120000 + 100000 }, async () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const result = await runElectronFixture([path.join(__dirname, 'helpers/scheduler-season-popovers-electron.cjs')], { env, timeout: 115000 }); // CHANGE
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); assert.match(result.stdout, /SEASON_POPOVERS_ELECTRON_OK:/); // CHANGE
}); // CHANGE
