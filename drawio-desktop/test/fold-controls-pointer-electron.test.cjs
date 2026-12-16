/** Native input must finish a fold click before planting-budget refreshes rebuild its SVG target. */ // NEW
const assert = require('node:assert/strict'); // NEW
const path = require('node:path'); // NEW
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // NEW
const test = require('node:test'); // NEW

for (const order of ['planting-first','linker-first']) test('fold controls survive native gestures with '+order, { timeout: 120000 + 100000 }, async () => { // NEW
    const env = { ...process.env }; // NEW
    delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = await runElectronFixture([path.join(__dirname, 'helpers/fold-controls-pointer-electron.cjs'), '--'+order], { env, timeout: 110000 }); // NEW
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // NEW
    assert.equal(result.error, undefined, diagnostics); // NEW
    assert.equal(result.status, 0, diagnostics); // NEW
    assert.match(result.stdout, /Native fold gestures, budget lifecycle, and drag checks passed/); // NEW
}); // NEW
