/** Native focus and timing checks use an isolated profile and deterministic editing claims. */ // CHANGE
const test = require('node:test'); // CHANGE
const assert = require('node:assert/strict'); // CHANGE
const path = require('node:path'); // CHANGE
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // CHANGE

test('Year Plan navigation and Save work in local and managed native windows', { timeout: 90000 + 100000 }, async () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const { code, stdout, stderr } = await runElectronFixture([path.join(__dirname, 'helpers/year-planner-electron.cjs')], { env, timeout: 80000 });
    const output = stdout + stderr;
    assert.match(output, /YEAR_PLAN_NATIVE:blank to Allocate passed/);
    assert.equal(code, 0, output); assert.match(output, /YEAR_PLAN_NATIVE:local passed/); assert.match(output, /YEAR_PLAN_NATIVE:managed passed/); // CHANGE // CHANGE
}); // CHANGE
