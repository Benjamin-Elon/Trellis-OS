const assert = require('node:assert/strict'); // NEW
const path = require('node:path'); // NEW
const { runProductionFixture, PARENT_SHUTDOWN_MS, OUTER_MARGIN_MS } = require('./helpers/electron-shutdown.cjs'); // CHANGE
const test = require('node:test'); // NEW
// NEW: exercise the real main process, preload, editor and companion plugins in one isolated profile.
for (const delayedCities of [false, true]) test('garden creation settings retain native input through companion initialization with ' + (delayedCities ? 'delayed' : 'immediate') + ' city loading', { timeout: 140000 + PARENT_SHUTDOWN_MS + 2 * OUTER_MARGIN_MS }, async () => { // CHANGE
    const env = { ...process.env, TRELLIS_SETTINGS_DELAYED_CITIES: delayedCities ? '1' : '0' }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = await runProductionFixture(path.join(__dirname, 'helpers/garden-settings-focus-electron.cjs'), env, 140000); // CHANGE
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // CHANGE: stderr must not hide the renderer state captured on stdout.
    assert.equal(result.forced || result.timedOut || !!result.signal, false, diagnostics); // CHANGE
    assert.equal(result.code, 0, diagnostics); // CHANGE
    assert.match(result.stdout, /GARDEN_SETTINGS_FOCUS:passed/); // NEW
    assert.match(result.stdout, /GARDEN_SETTINGS_CLEANUP: \{"code":0,"ownedChildrenAlive":0\}/); // CHANGE: successful assertions must also finish normal owned-resource cleanup.
}); // NEW
