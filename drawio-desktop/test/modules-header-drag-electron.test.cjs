const assert = require('node:assert/strict'); // NEW
const path = require('node:path'); // NEW
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // NEW
const test = require('node:test'); // NEW

/** Run header and handle gestures in Chromium using the production mxGraph handler. */ // NEW
test('native module header drags preserve collapse state and deletion targets', { timeout: 90000 + 100000 }, async () => { // NEW
    const env = { ...process.env }; // NEW
    delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = await runElectronFixture([path.join(__dirname, 'helpers/modules-header-drag-electron.cjs')], { env, timeout: 85000 }); // NEW
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // NEW
    assert.equal(result.error, undefined, diagnostics); // NEW
    assert.equal(result.status, 0, diagnostics); // NEW
    assert.match(result.stdout, /Native module header, handle, and cleanup checks passed/); // NEW
}); // NEW
