/** NEW: Disposable, hidden Electron verification of actual Events UI layouts. */
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { spawnSync } = require('node:child_process');
test('Events UI renders desktop, narrow and Midnight with private roster and separate announcement', { timeout: 120000 }, () => {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/events-electron.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 110000 });
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); assert.match(result.stdout, /EVENTS_UI_RESULT:/);
});
