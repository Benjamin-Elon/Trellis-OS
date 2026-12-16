/** Native permission regressions run in an isolated test-owned Electron process. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // NEW
test('native permissions and the invite panel follow signed saves and rollback', { timeout: 90000 + 100000 }, async () => { // CHANGE: allow time for both signed journals and native UI checks.
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const { code, stdout, stderr } = await runElectronFixture([path.join(__dirname, 'helpers/trellis-permissions-electron.cjs')], { env, timeout: 80000 });
    const output = stdout + stderr;
    assert.equal(code, 0, output); assert.match(output, /"ok":true/); // NEW
}); // NEW
