/** Real production setup, offline expiry, automatic recovery and first-save regression. */ // NEW
const assert = require('node:assert/strict'); // NEW
const path = require('node:path'); // NEW
const { runProductionFixture, PARENT_SHUTDOWN_MS, OUTER_MARGIN_MS } = require('./helpers/electron-shutdown.cjs'); // CHANGE
const test = require('node:test'); // NEW
test('reopening an unfinished garden ignores obsolete drafts and starts fresh settings', { timeout: 140000 + PARENT_SHUTDOWN_MS + 2 * OUTER_MARGIN_MS }, async () => { // CHANGE
    const env = { ...process.env, TRELLIS_SETTINGS_DISCARD: '1' }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const result = await runProductionFixture(path.join(__dirname, 'helpers/garden-settings-focus-electron.cjs'), env, 140000); // CHANGE
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); assert.equal(result.forced || result.timedOut || !!result.signal, false, diagnostics); assert.equal(result.code, 0, diagnostics); assert.match(result.stdout, /GARDEN_EDITOR_DISCARD:passed/); // CHANGE
}); // CHANGE
