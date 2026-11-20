/** Hidden Chromium exercises the CSA owner and subscriber screens. */ // NEW
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
test('CSA owner publication and subscriber controls preserve privacy and interrupted drafts in Chromium', { timeout: 125000 }, () => {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/csa-electron.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 120000 });
    assert.equal(result.error, undefined, result.stderr || result.stdout);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /CSA_UI_RESULT:/);
});
