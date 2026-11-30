/** Native rendering catches menu collisions and keyboard order that DOM-only fixtures cannot measure. */ // NEW
const assert = require('node:assert/strict'), path = require('node:path'), { spawnSync } = require('node:child_process'), test = require('node:test'); // NEW
test('storage readout renders and remains accessible in Chromium with either plugin load order', { timeout: 75000 }, () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/history-storage-electron.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 70000 }); // NEW
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); // NEW
    assert.match(result.stdout, /HISTORY_STORAGE_CHROMIUM_OK/); // NEW
}); // NEW
