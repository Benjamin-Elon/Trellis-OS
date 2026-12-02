const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { spawnSync } = require('node:child_process'); // NEW
test('purchasing and CSA availability render in hidden Chromium across desktop, narrow and Midnight layouts', { timeout: 120000 }, () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/procurement-electron.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 110000 }); // NEW
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); assert.match(result.stdout, /PROCUREMENT_UI_RESULT:/); // NEW
}); // NEW

