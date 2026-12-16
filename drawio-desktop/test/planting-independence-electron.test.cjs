const test = require('node:test');
const assert = require('node:assert/strict');
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs');

test('Brussels sprouts turnover persists independent tasks and occupancy across desktop windows', async () => {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const result = await runElectronFixture([require.resolve('./helpers/planting-independence-electron.cjs')], { env, timeout: 110000 });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /TURNOVER_REOPEN_OK/);
});
