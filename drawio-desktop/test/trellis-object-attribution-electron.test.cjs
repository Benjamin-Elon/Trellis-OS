/** Run native overlay checks in an isolated Electron profile. // NEW */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs');
/** Run the same painted-layout checks with either plugin installed first. */ // NEW
async function checkStackedAttribution(order) { // NEW
    const env = { ...process.env, TRELLIS_TEST_OVERLAY_ORDER: order }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const { code, stdout, stderr } = await runElectronFixture([path.join(__dirname, 'helpers/object-attribution-electron.cjs')], { env, timeout: 115000 + 100000 });
    const output = stdout + stderr;
    assert.equal(code, 0, output); assert.match(output, /Native object attribution checks passed/);
} // NEW
for (const order of ['attribution-first', 'dimensions-first']) { // NEW: exercise both listener and plugin initialization orders.
    test('native stacked attribution follows hover/selection without modifying the diagram (' + order + ')', { timeout: 120000 }, () => checkStackedAttribution(order)); // CHANGE
} // NEW
