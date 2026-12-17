const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs');

test('task overlays track the native zoom preview, committed zoom and pinch', { timeout: 160000 }, async t => {
    const result = await runElectronFixture([path.join(__dirname, 'helpers/task-overlay-zoom-electron.cjs')], { timeout: 60000 });
    assert.equal(result.error, undefined, result.stderr || result.stdout);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /Task overlay zoom passed/);
    assert.match(result.stdout, /Diagram overlay zoom passed/);
    t.diagnostic(result.stdout.trim());
});
