const assert = require('node:assert/strict'); // NEW
const path = require('node:path'); // NEW
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // NEW
const test = require('node:test'); // NEW

test('native task-card clicks toggle without confusing first selection or drags', { timeout: 60000 + 100000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = await runElectronFixture([path.join(__dirname, 'helpers/task-card-toggle-electron.cjs')], { env, timeout: 55000 }); // NEW
    assert.equal(result.error, undefined, result.stderr || result.stdout); // NEW
    assert.equal(result.status, 0, result.stderr || result.stdout); // NEW
    assert.match(result.stdout, /Native task card selection, toggling, refresh and drag checks passed/); // NEW
}); // NEW
