/** Hidden Chromium acceptance for the production recipe library, rule editor and mxGraph history. */ // CHANGE
const assert = require('node:assert/strict'); // CHANGE
const path = require('node:path'); // CHANGE
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // CHANGE
const test = require('node:test'); // CHANGE
test('Task recipes supports desktop editing, undo and XML save/reopen in Electron', { timeout: 125000 + 100000 }, async () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const result = await runElectronFixture([path.join(__dirname, 'helpers/task-recipes-electron.cjs')], { env, timeout: 120000 }); // CHANGE
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); assert.match(result.stdout, /RECIPES_RESULT:/); // CHANGE
}); // CHANGE
