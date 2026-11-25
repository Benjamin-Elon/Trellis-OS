const assert = require('node:assert/strict'); // NEW
const path = require('node:path'); // NEW
const { spawnSync } = require('node:child_process'); // NEW
const test = require('node:test'); // NEW

function verifyChromiumOverlays(args, expectedOutput) { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/overlay-manipulation-electron.cjs'), ...args], { env, windowsHide: true, encoding: 'utf8', timeout: 85000 }); // CHANGE
    assert.equal(result.error, undefined, result.stderr || result.stdout); // NEW
    assert.equal(result.status, 0, result.stderr || result.stdout); // NEW
    assert.match(result.stdout, expectedOutput); // CHANGE
} // CHANGE

test('Chromium shared button states and planting view keyboard activation follow the contract', { timeout: 90000 }, () => { // CHANGE
    verifyChromiumOverlays(['--button-contract'], /Chromium button contract and overlay keyboard checks passed/); // CHANGE
}); // CHANGE

test('Chromium overlays stop intercepting drops and restore without losing drafts', { timeout: 90000 }, () => { // NEW
    verifyChromiumOverlays([], /Chromium overlay visibility.*restoration checks passed/); // CHANGE
}); // NEW

test('Chromium bed selector hover keeps both rows and the drag handle reachable', { timeout: 90000 }, () => { // NEW
    verifyChromiumOverlays(['--bed-selector-hover'], /Chromium bed selector hover and click checks passed/); // NEW
}); // NEW

test('Chromium bed controls honor Shift and Ctrl and reveal the exact selection', { timeout: 90000 }, () => { // NEW
    verifyChromiumOverlays(['--bed-selector-modifiers'], /Chromium bed selector modifier checks passed/); // NEW
}); // NEW
