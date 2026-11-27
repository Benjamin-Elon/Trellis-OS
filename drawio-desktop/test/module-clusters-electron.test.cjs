const assert = require('node:assert/strict'); // NEW
const path = require('node:path'); // NEW
const { spawnSync } = require('node:child_process'); // NEW
const test = require('node:test'); // NEW

test('garden-name selector updates, truncates and preserves native picker interactions across themes', { timeout: 90000 }, () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/module-clusters-electron.cjs'), '--selector'], { env, windowsHide: true, encoding: 'utf8', timeout: 85000 }); // NEW
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); assert.match(result.stdout, /GARDEN_SELECTOR_RESULT:/); // NEW
}); // NEW

/** Exercise the production plugins and native renderer in an isolated Chromium session. */ // NEW
test('module clusters bound expansion, garden navigation, neighborhoods and complete saves', { timeout: 180000 }, () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/module-clusters-electron.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 175000 }); // NEW
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // NEW
    assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); // NEW
    assert.match(result.stdout, /Nearest neighborhoods, overlap, bounded rendering, stable panning and complete saves passed/); // NEW
}); // NEW
