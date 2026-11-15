/** Real production setup, offline expiry, automatic recovery and first-save regression. */ // NEW
const assert = require('node:assert/strict'); // NEW
const path = require('node:path'); // NEW
const { spawnSync } = require('node:child_process'); // NEW
const test = require('node:test'); // NEW
test('reopening an unfinished garden ignores obsolete drafts and starts fresh settings', { timeout: 155000 }, () => { // CHANGE
    const env = { ...process.env, TRELLIS_SETTINGS_DISCARD: '1' }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/garden-settings-focus-electron.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 150000 }); // CHANGE
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); assert.match(result.stdout, /GARDEN_EDITOR_DISCARD:passed/); // CHANGE
}); // CHANGE
