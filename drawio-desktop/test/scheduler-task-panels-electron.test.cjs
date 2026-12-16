const assert = require('node:assert/strict'); // CHANGE
const path = require('node:path'); // CHANGE
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // CHANGE
const test = require('node:test'); // CHANGE

test('task panels fit desktop, narrow and short windows in both themes and support pointer resizing', { timeout: 100000 + 100000 }, async () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const result = await runElectronFixture([path.join(__dirname, 'helpers/scheduler-task-panels-electron.cjs')], { env, timeout: 95000 }); // CHANGE
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); assert.match(result.stdout, /TASK_PANELS_ELECTRON_OK:/); // CHANGE
}); // CHANGE
