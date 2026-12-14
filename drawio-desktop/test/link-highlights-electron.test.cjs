/** Full-production regression: valid native clicks, retained outlines, and confirmed fixture shutdown. */ // CHANGE
const assert = require('node:assert/strict'), path = require('node:path'), test = require('node:test'); // CHANGE
const { runProductionFixture } = require('./helpers/electron-shutdown.cjs'); // CHANGE

test('linked outlines survive native selection and redraw while garden controls toggle', { timeout: 240000 }, async () => { // CHANGE
    const result = await runProductionFixture(path.join(__dirname, 'helpers/module-clusters-production-electron.cjs'), {}, 140000, ['--link-highlights-regression']); // CHANGE
    const diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // CHANGE
    assert.equal(result.code, 0, diagnostics); assert.equal(result.forced, false, diagnostics); assert.equal(result.timedOut, false, diagnostics); // CHANGE
    assert.match(result.stdout, /Native link highlight redraw checks passed/); // CHANGE
    assert.match(result.stdout, /PRODUCTION_CLEANUP:.*"code":0,"ownedChildrenAlive":0/); // CHANGE
}); // CHANGE
