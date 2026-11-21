const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { spawnSync } = require('node:child_process'); // NEW
/** Layout evidence comes from hidden Chromium; accounting remains covered by existing production-service tests. */ // NEW
test('Exchange workspace renders desktop and narrow views with shared themes and preserved editor state', { timeout: 90000 }, () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/exchange-workspace-electron.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 85000 }); // NEW
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); assert.match(result.stdout, /EXCHANGE_WORKSPACE_RESULT:/); // NEW
}); // NEW
