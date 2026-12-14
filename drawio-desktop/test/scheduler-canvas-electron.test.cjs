const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

test('open Schedule Planting while a new bed awaits the background save', { timeout: 180000 }, () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/scheduler-canvas-electron.cjs'), '--pending-bed'], { env, windowsHide: true, encoding: 'utf8', timeout: 160000 }); // NEW
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); // NEW
    assert.match(result.stdout, /PENDING_BED_SCHEDULER_OK/); // NEW
}); // NEW

test('occupancy clearance follows native headers, panel layout and manual navigation', { timeout: 180000 }, () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/scheduler-canvas-electron.cjs'), '--occupancy-clearance'], { env, windowsHide: true, encoding: 'utf8', timeout: 160000 }); // CHANGE
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); // CHANGE
    assert.match(result.stdout, /SCHEDULER_CANVAS_CLEARANCE_OK/); // CHANGE
}); // CHANGE

test('canvas scheduling fits real Chromium controls at desktop and narrow widths in both themes', { timeout: 180000 }, () => {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/scheduler-canvas-electron.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 160000 });
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /SCHEDULER_CANVAS_ELECTRON_OK/);
});
