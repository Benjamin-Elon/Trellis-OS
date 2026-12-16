/** Full-application folding in test-owned profiles; no installed user data is opened. */ // CHANGE
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { runProductionFixture } = require('./helpers/electron-shutdown.cjs'); // CHANGE
test('full production startup preserves native fold controls and dragging', { timeout: 270000 }, async () => { // CHANGE
    const result = await runProductionFixture(path.join(__dirname, 'helpers/module-clusters-production-electron.cjs'), { TRELLIS_FIXTURE_LIVE_OUTPUT: '1' }, 170000, ['--fold-controls-regression']);
    const output = result.stdout + result.stderr;
    assert.equal(result.code, 0, output);
    assert.match(output, /PRODUCTION_CLEANUP:.*"code":0,"ownedChildrenAlive":0/);
    assert.match(output, /Full-production native folding and dragging passed/); // CHANGE
}); // CHANGE
