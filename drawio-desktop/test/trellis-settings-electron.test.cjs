/** Render shipped Settings forms in real Chromium with an isolated database/account fixture. */ // CHANGE
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { spawnSync } = require('node:child_process'); // NEW
test('tabbed Settings fits the desktop viewport and validates hidden fields in Chromium', { timeout: 110000 }, () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/trellis-settings-electron.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 100000 }); // CHANGE
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); // NEW
    assert.match(result.stdout, /TABBED_SETTINGS:passed/); // CHANGE
    assert.match(result.stdout, /FIRST_SAVE_FEEDBACK:passed/); // NEW: distinguish controlled native UI coverage from real synchronization/production timing qualification.
}); // NEW
