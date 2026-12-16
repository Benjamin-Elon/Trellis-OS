/** Isolate the native controls from the full application's startup and unrelated navigation checks. */ // NEW
const test = require('node:test'); // NEW
const assert = require('node:assert/strict'); // NEW
const path = require('node:path'); // NEW
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // NEW
test('native planner date-source controls retry and track planting edits while keeping captured cities', { timeout: 110000 + 100000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const { code, stdout, stderr } = await runElectronFixture([path.join(__dirname, 'helpers/planner-location-electron.cjs')], { env, timeout: 100000, live: true });
    const output = stdout + stderr;
    assert.equal(code, 0, output); assert.match(output, /PLANNER_LOCATION_NATIVE passed/u); // NEW
}); // NEW
