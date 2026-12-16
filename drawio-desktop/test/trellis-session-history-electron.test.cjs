/** Exercise native editor actions and keyboard dispatch in an isolated Chromium window. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // NEW
test('native history actions and shortcuts share the checked session manager', { timeout: 60000 + 100000 }, async () => {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const { code, stdout, stderr } = await runElectronFixture([path.join(__dirname, 'helpers/session-history-electron.cjs')], { env, timeout: 50000 });
    const output = stdout + stderr;
    assert.equal(code, 0, output); assert.match(output, /Session history Chromium checks passed/); // NEW
});
