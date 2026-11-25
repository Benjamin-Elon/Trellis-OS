/** Layout checks run against production browser code in hidden Chromium. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { spawnSync } = require('node:child_process'); // NEW
test('Member hub renders compact, expanded, and narrow views without losing drafts', { timeout: 90000 }, () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/member-hub-electron.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 85000 });
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); assert.match(result.stdout, /MEMBER_HUB_UI_RESULT:/);
}); // NEW
