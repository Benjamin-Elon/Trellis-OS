/** Exercise the shipped renderer and native patcher against the actual signed journal. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path');
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs');
test('native explicit refresh preserves unseen content, scopes patches, and rolls back failed checkpoints', { timeout: 100000 + 100000 }, async () => {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const result = await runElectronFixture([path.join(__dirname, 'helpers/explicit-refresh-electron.cjs')], { env, timeout: 95000 });
    assert.equal(result.error, undefined, result.stderr); assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
    assert.match(result.stdout, /"ok":true/);
});
