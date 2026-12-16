const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs');

test('browsing Occupancy shows one set of actions while preserving selection and scheduler controls', { timeout: 120000 + 100000 }, async () => {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const result = await runElectronFixture([path.join(__dirname, 'helpers/scheduler-canvas-electron.cjs'), '--row-actions'], { env, timeout: 110000 });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /SCHEDULER_ROW_ACTIONS_OK/);
});

test('scheduler receives native input over the graph with map gestures active', { timeout: 120000 + 100000 }, async () => {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const result = await runElectronFixture([path.join(__dirname, 'helpers/scheduler-canvas-electron.cjs'), '--input'], { env, timeout: 110000 });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /SCHEDULER_INPUT_OK/);
});

test('open Schedule Planting while a new bed awaits the background save', { timeout: 180000 + 100000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = await runElectronFixture([path.join(__dirname, 'helpers/scheduler-canvas-electron.cjs'), '--pending-bed'], { env, timeout: 160000 }); // NEW
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); // NEW
    assert.match(result.stdout, /PENDING_BED_SCHEDULER_OK/); // NEW
}); // NEW

test('occupancy clearance follows native headers, panel layout and manual navigation', { timeout: 180000 + 100000 }, async () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const result = await runElectronFixture([path.join(__dirname, 'helpers/scheduler-canvas-electron.cjs'), '--occupancy-clearance'], { env, timeout: 160000 }); // CHANGE
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); // CHANGE
    assert.match(result.stdout, /SCHEDULER_CANVAS_CLEARANCE_OK/); // CHANGE
}); // CHANGE

test('focused workspace holds its panels and constrains real mouse and pinch input', { timeout: 120000 + 100000 }, async () => {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const result = await runElectronFixture([path.join(__dirname,'helpers/scheduler-canvas-electron.cjs'),'--workspace'], { env, timeout: 110000 });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /SCHEDULER_WORKSPACE_OK/);
});

test('canvas scheduling fits real Chromium controls at desktop and narrow widths in both themes', { timeout: 180000 + 100000 }, async () => {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const result = await runElectronFixture([path.join(__dirname, 'helpers/scheduler-canvas-electron.cjs')], { env, timeout: 160000 });
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /SCHEDULER_CANVAS_ELECTRON_OK/);
});
