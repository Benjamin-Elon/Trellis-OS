/** Run native input verification without using the installed application's profile. */ // NEW
const test = require('node:test'); // NEW
const assert = require('node:assert/strict'); // NEW
const path = require('node:path'); // NEW
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // NEW

test('native label typing survives background refresh with focus and caret intact', { timeout: 60000 + 100000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const { code, stdout, stderr } = await runElectronFixture([path.join(__dirname, 'helpers/cell-label-editing-electron.cjs')], { env, timeout: 45000 });
    const output = stdout, errors = stderr;
    assert.equal(code, 0, errors + output); assert.match(output, /LABEL_EDITING_RESULT:.*"ok":true/, errors + output); // NEW
        console.log(output.trim()); // NEW: expose the run-specific screenshots for visual verification. // NEW
}); // NEW
