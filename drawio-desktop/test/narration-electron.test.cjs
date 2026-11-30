/** Real Chromium decoding/playback complements controlled lifecycle tests. */ // NEW
const test = require('node:test'); // NEW
const assert = require('node:assert/strict'); // NEW
const path = require('node:path'); // NEW
const { spawnSync } = require('node:child_process'); // NEW
// Chromium's in-process test stream exercises decoding and completion without the host audio service. // NEW
const audioArgs = ['--disable-features=AudioServiceOutOfProcess', '--disable-audio-output']; // NEW
test('bundled narration plays walkthrough and contextual prompts and the ASAR oath under the desktop policy', { timeout: 305000 }, () => { // CHANGE: revised contextual recordings and packaged playback share a bounded Windows budget.
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = spawnSync(require('electron'), [...audioArgs, path.join(__dirname, 'helpers/narration-electron.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 300000 }); // CHANGE: retain a finite whole-run bound for six completed recordings.
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // NEW
    assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); assert.match(result.stdout, /Offline narration checks passed/); // NEW
}); // NEW

test('native Quickstart controls play bundled narration and fall back only when a clip fails', { timeout: 110000 }, () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = spawnSync(require('electron'), [...audioArgs, path.join(__dirname, 'helpers/quickstart-drag-electron.cjs'), '--narration-policy'], { env, windowsHide: true, encoding: 'utf8', timeout: 105000 }); // CHANGE
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // NEW
    assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); // NEW
    assert.match(result.stdout, /Native Quickstart narration policy checks passed/); // NEW
}); // NEW
