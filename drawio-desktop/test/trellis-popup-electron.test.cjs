const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { spawnSync } = require('node:child_process'); // NEW
test('audited production popup controls remain bounded and clickable in native Chromium', { timeout: 220000 }, () => { // CHANGE: allow the expanded first-frame library matrix to finish before the outer deadline.
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/popup-placement-electron.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 210000 }); // CHANGE
    assert.equal(result.error, undefined, result.stdout + result.stderr); assert.equal(result.status, 0, result.stdout + result.stderr); assert.match(result.stdout, /POPUP_PLACEMENT:passed/); // NEW
}); // NEW
