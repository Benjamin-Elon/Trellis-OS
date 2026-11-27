const assert = require('node:assert/strict'); // CHANGE
const path = require('node:path'); // CHANGE
const { spawnSync } = require('node:child_process'); // CHANGE
const test = require('node:test'); // CHANGE

test('task panels fit desktop, narrow and short windows in both themes and support pointer resizing', { timeout: 100000 }, () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/scheduler-task-panels-electron.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 95000 }); // CHANGE
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); assert.match(result.stdout, /TASK_PANELS_ELECTRON_OK:/); // CHANGE
}); // CHANGE
