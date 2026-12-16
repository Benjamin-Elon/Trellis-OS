/** Isolate native trusted-input verification from the installed editor and user profiles. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // NEW
test('new garden status stays summarized and editing labels require genuine native input', { timeout: 90000 + 100000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const { code, stdout, stderr } = await runElectronFixture([path.join(__dirname, 'helpers/garden-creation-status-electron.cjs')], { env, timeout: 85000 });
    const output = stdout + stderr;
    assert.equal(code, 0, output); assert.match(output, /Native garden creation status and trusted-input checks passed/); // NEW
}); // NEW
