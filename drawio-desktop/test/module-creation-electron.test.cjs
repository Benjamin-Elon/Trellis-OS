/** Full-application module creation in test-owned profiles; no installed user data is opened. */ // CHANGE
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { runProductionFixture } = require('./helpers/electron-shutdown.cjs'); // CHANGE
test('native private admin creation preserves peers and permissions through signed saves', { timeout: 270000 }, async () => { // CHANGE
    const result = await runProductionFixture(path.join(__dirname, 'helpers/module-clusters-production-electron.cjs'), {}, 170000, ['--creation-regression']);
    const output = result.stdout + result.stderr;
    assert.equal(result.code, 0, output);
    assert.match(output, /PRODUCTION_CLEANUP:.*"code":0,"ownedChildrenAlive":0/);
    assert.match(output, /Native module creation permissions, placement, saves and rejection passed/); // CHANGE
}); // CHANGE
