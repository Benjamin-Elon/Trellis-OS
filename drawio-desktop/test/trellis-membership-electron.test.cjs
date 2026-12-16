/** Run the production graph, command context and membership guard in a test-owned renderer. */ // CHANGE
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // CHANGE
test('native membership review, clipboard restrictions, uniqueness and history are atomic', { timeout: 90000 + 100000 }, async () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const { code, stdout, stderr } = await runElectronFixture([path.join(__dirname, 'helpers/trellis-membership-electron.cjs')], { env, timeout: 80000 });
    const output = stdout + stderr;
    assert.equal(code, 0, output); assert.match(output, /membership safeguards passed/); // CHANGE
}); // CHANGE
