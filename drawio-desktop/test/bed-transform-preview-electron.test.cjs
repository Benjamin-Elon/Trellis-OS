const assert = require('node:assert/strict'); // CHANGE
const path = require('node:path'); // CHANGE
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // CHANGE
const test = require('node:test'); // CHANGE

/** Exercise the real Chromium renderer for bed preview omission, commit, and diagram history. */ // CHANGE
test('Electron bed previews omit circles and restore upright labels on rotation commit', { timeout: 125000 + 100000 }, async () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const result = await runElectronFixture([path.join(__dirname, 'helpers/bed-transform-preview-electron.cjs')], { env, timeout: 120000 }); // CHANGE
    assert.equal(result.error, undefined, result.stderr || result.stdout); // CHANGE
    assert.equal(result.status, 0, result.stderr || result.stdout); // CHANGE
    assert.match(result.stdout, /Chromium preview\/commit and drag checks passed/); // CHANGE
}); // CHANGE
