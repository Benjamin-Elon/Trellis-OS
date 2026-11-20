/** Real production setup, offline expiry, automatic recovery and first-save regression. */ // NEW
const assert = require('node:assert/strict'); // NEW
const path = require('node:path'); // NEW
const { spawnSync } = require('node:child_process'); // NEW
const test = require('node:test'); // NEW
test('unfinished starter settings recover automatically before their first save', { timeout: 155000 }, () => { // NEW
    const env = { ...process.env, TRELLIS_SETTINGS_RECOVERY: '1' }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/garden-settings-focus-electron.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 150000 }); // NEW
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); assert.match(result.stdout, /GARDEN_EDITOR_RECOVERY:passed/); // NEW
}); // NEW
test('reopening an unfinished starter offers its private entries and restores one original creation group', { timeout: 155000 }, () => { // NEW
    const env = { ...process.env, TRELLIS_SETTINGS_RECOVERY: '1', TRELLIS_SETTINGS_RECOVERY_REOPEN: '1' }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/garden-settings-focus-electron.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 150000 }); // NEW
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); assert.match(result.stdout, /GARDEN_EDITOR_RECOVERY:passed/); // NEW
}); // NEW
