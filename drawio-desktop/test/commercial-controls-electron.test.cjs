/** Native focus and timing checks use an isolated profile and deterministic editing claims. */ // CHANGE
const test = require('node:test'); // CHANGE
const assert = require('node:assert/strict'); // CHANGE
const path = require('node:path'); // CHANGE
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // CHANGE

test('Commercial controls preserve planner drafts and render in both themes in Chromium', { timeout: 90000 + 100000 }, async () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const { code, stdout, stderr } = await runElectronFixture([path.join(__dirname, 'helpers/commercial-controls-electron.cjs')], { env, timeout: 80000 });
    const output = stdout + stderr;
    assert.equal(code, 0, output); assert.match(output, /YEAR_PLAN_NATIVE:commercial passed/); // CHANGE // CHANGE
}); // CHANGE
