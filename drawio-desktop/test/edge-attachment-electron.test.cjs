/** Exercise native Chromium drag input in a separate hidden application profile. */ // NEW
const test = require('node:test'); // NEW
const assert = require('node:assert/strict'); // NEW
const path = require('node:path'); // NEW
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // NEW

test('native edge gestures preserve attachments and render loose edges with module filtering', { timeout: 120000 + 100000 }, async () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const { code, stdout, stderr } = await runElectronFixture([path.join(__dirname, 'helpers/edge-attachment-electron.cjs')], { env, timeout: 105000 });
    const output = stdout, errors = stderr;
    assert.equal(code, 0, errors + output); assert.match(output, /EDGE_ATTACHMENT_RESULT:.*"ok":true/, errors + output); console.log(output.trim()); // NEW // NEW
}); // NEW
