const test = require('node:test'); // CHANGE
const assert = require('node:assert/strict'); // CHANGE
const path = require('node:path'); // CHANGE
const { spawnSync } = require('node:child_process'); // CHANGE

test('scheduler and editor crop/variety status sections support native keyboard input in both themes', { timeout: 240000 }, () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/scheduler-crop-sections-electron.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 210000 }); // CHANGE
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); // CHANGE
    assert.match(result.stdout, /CROP_SECTIONS_ELECTRON_OK/); // CHANGE
}); // CHANGE
