/** Render shipped Settings forms in real Chromium with an isolated database/account fixture. */ // CHANGE
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { spawnSync } = require('node:child_process'); // NEW
test('tabbed Settings fits the desktop viewport and validates hidden fields in Chromium', { timeout: 170000 }, () => { // CHANGE: include the added ordinary-save, cancellation, Retry and stale-document scenarios.
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/trellis-settings-electron.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 160000 }); // CHANGE: bound the expanded native regression including Electron shutdown.
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); // NEW
    assert.match(result.stdout, /TABBED_SETTINGS:passed/); // CHANGE
    assert.match(result.stdout, /FIRST_SAVE_FEEDBACK:passed/); // NEW: distinguish controlled native UI coverage from real synchronization/production timing qualification.
    assert.match(result.stdout, /SETTINGS_SAVE_FEEDBACK:passed/); // NEW
}); // NEW
