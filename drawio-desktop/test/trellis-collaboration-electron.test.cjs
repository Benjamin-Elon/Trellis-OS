/** Exercise native inputs and mxGraph without opening the user's installed profile. */ // NEW
const test = require('node:test'); // NEW
const assert = require('node:assert/strict'); // NEW
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // NEW
const path = require('node:path'); // NEW
test('collaboration forms isolate native inputs and graph saves preserve editing lifecycle', { timeout: 60000 + 100000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const { code, stdout, stderr } = await runElectronFixture([path.join(__dirname, 'helpers/trellis-collaboration-electron.cjs')], { env, timeout: 45000 });
    const output = stdout, errors = stderr;
    assert.equal(code, 0, errors + output); assert.match(output, /"ok":true/, errors + output); // NEW // NEW
}); // NEW
