const assert = require('node:assert/strict'); // CHANGE
const test = require('node:test'); // CHANGE
const path = require('node:path'); // CHANGE
const { spawnSync } = require('node:child_process'); // CHANGE

test('season popovers use live Chromium hover, pointer and keyboard handlers with production placement', { timeout: 120000 }, () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/scheduler-season-popovers-electron.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 115000 }); // CHANGE
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); assert.match(result.stdout, /SEASON_POPOVERS_ELECTRON_OK:/); // CHANGE
}); // CHANGE
