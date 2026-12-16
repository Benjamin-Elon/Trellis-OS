const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // CHANGE
test('scheduler recovery notice supports native keyboard restoration and fits desktop and narrow windows', { timeout: 90000 + 100000 }, async () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const result = await runElectronFixture([path.join(__dirname, 'helpers/scheduler-recovery-electron.cjs')], { env, timeout: 80000 }); // CHANGE
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); assert.match(result.stdout, /SCHEDULER_RECOVERY_ELECTRON_OK/); // CHANGE
}); // CHANGE
