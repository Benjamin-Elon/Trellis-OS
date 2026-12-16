const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // CHANGE
test('native pointer drags keep plant circles inside their owning group', { timeout: 125000 + 100000 }, async () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const result = await runElectronFixture([path.join(__dirname, 'helpers/planting-circle-containment-electron.cjs')], { env, timeout: 120000 }); // CHANGE
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); assert.match(result.stdout, /CIRCLE_CONTAINMENT_RESULT:/); // CHANGE
    assert.match(result.stdout, /CIRCLE_PREVIEW_RESULT:/); // CHANGE
}); // CHANGE
