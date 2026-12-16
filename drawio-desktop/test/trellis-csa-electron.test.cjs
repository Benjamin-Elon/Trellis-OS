/** Hidden Chromium exercises the CSA owner and subscriber screens. */ // NEW
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs');
test('CSA owner publication and subscriber controls preserve privacy and interrupted drafts in Chromium', { timeout: 125000 + 100000 }, async () => {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const result = await runElectronFixture([path.join(__dirname, 'helpers/csa-electron.cjs')], { env, timeout: 120000 });
    assert.equal(result.error, undefined, result.stderr || result.stdout);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /CSA_UI_RESULT:/);
});
