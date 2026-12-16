/** Shipped runtime and plugins run in a hidden native window with isolated, controlled IPC. */ // CHANGE
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // CHANGE
test('native editor transitions and planting rejection are recoverable', { timeout: 180000 + 100000 }, async () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const { code, stdout, stderr } = await runElectronFixture([path.join(__dirname, 'helpers/editing-lifecycle-electron.cjs')], { env, timeout: 170000, live: true });
    const output = stdout + stderr;
    assert.equal(code, 0, output); assert.match(output, /Native editing lifecycle, planting rejection and retry passed/); // CHANGE
}); // CHANGE
