/** Exercise cold scheduling in the production shell, including its automatic canvas translation. */ // CHANGE
const assert = require('node:assert/strict'), path = require('node:path'), test = require('node:test'); // CHANGE
const { runProductionFixture } = require('./helpers/electron-shutdown.cjs'); // CHANGE

test('first crop fits the production viewport before and after scheduler initialization', { timeout: 300000 }, async () => { // CHANGE
    const result = await runProductionFixture(path.join(__dirname, 'helpers/module-clusters-production-electron.cjs'), {}, 200000, ['--scheduler-viewport-regression']); // CHANGE
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // CHANGE
    assert.equal(result.code, 0, diagnostics); assert.equal(result.forced, false, diagnostics); assert.equal(result.timedOut, false, diagnostics); // CHANGE
    assert.match(result.stdout, /SCHEDULER_VIEWPORT_PRODUCTION_OK/); // CHANGE
    assert.match(result.stdout, /PRODUCTION_CLEANUP:.*"code":0,"ownedChildrenAlive":0/); // CHANGE
}); // CHANGE
