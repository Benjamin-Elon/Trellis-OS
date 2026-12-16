const test = require('node:test'); // NEW
const assert = require('node:assert/strict'); // NEW
const path = require('node:path'); // NEW
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // NEW
test('native editing notices support handoff, editor discard and verified saved-version loading', { timeout: 180000 + 100000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const { code, stdout, stderr } = await runElectronFixture([path.join(__dirname, 'helpers/hold-countdown-electron.cjs')], { env, timeout: 170000 });
    const output = stdout + stderr;
    assert.equal(code, 0, output); assert.match(output, /Native hold countdown checks passed/); // NEW
}); // NEW
