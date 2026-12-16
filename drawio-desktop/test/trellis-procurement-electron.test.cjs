const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // NEW
test('purchasing and CSA availability render in hidden Chromium across desktop, narrow and Midnight layouts', { timeout: 120000 + 100000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = await runElectronFixture([path.join(__dirname, 'helpers/procurement-electron.cjs')], { env, timeout: 110000 }); // NEW
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); assert.match(result.stdout, /PROCUREMENT_UI_RESULT:/); // NEW
}); // NEW

