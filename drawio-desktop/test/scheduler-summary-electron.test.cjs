const test = require('node:test'); // CHANGE
const assert = require('node:assert/strict'); // CHANGE
const path = require('node:path'); // CHANGE
const { spawnSync } = require('node:child_process'); // CHANGE

test('scheduler summary and nested bed flow render without overflow in Electron', { timeout: 180000 }, () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/scheduler-summary-electron.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 150000 }); // CHANGE
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); // CHANGE
    assert.match(result.stdout, /SCHEDULER_SUMMARY_ELECTRON_OK/); // CHANGE
}); // CHANGE
