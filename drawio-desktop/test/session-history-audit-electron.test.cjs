/** Full editor, temporary identity and private signed project. */ // NEW
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { runProductionFixture } = require('./helpers/electron-shutdown.cjs');

test('private garden and bed reverse independently before and after publication', { timeout: 450000 }, async () => {
    const result = await runProductionFixture(path.join(__dirname, 'helpers/module-clusters-production-electron.cjs'),
        { TRELLIS_PHASE5_HIDDEN: '1', TRELLIS_FIXTURE_LIVE_OUTPUT: '1', GOMAXPROCS: '2' }, 345000, ['--history-audit', '--garden-history']);
    const output = result.stdout + result.stderr;
    assert.equal(result.code, 0, output);
    assert.ok(!result.forced && !result.timedOut, output);
    assert.match(output, /GARDEN_HISTORY_OK/);
    assert.match(output, /PRODUCTION_CLEANUP:.*"code":0,"ownedChildrenAlive":0/);
});

for (const [count, folded] of [[1, false], [2, false], [2, true]]) test('administrator can undo and redo a saved bed schedule through private project reopening with task count ' + count + (folded ? ' and a folded neighbor' : ''), { timeout: 450000 }, async t => { // CHANGE
    const args = ['--history-audit'];
    if (folded) args.push('--folded-neighbor'); // NEW
    if (count === 1) args.push('--single-task');
    const result = await runProductionFixture(path.join(__dirname, 'helpers/module-clusters-production-electron.cjs'),
        { TRELLIS_PHASE5_HIDDEN: '1', TRELLIS_FIXTURE_LIVE_OUTPUT: '1', GOMAXPROCS: '2' }, 345000, args);
    const output = result.stdout + result.stderr;
    assert.equal(result.code, 0, output);
    assert.ok(!result.forced && !result.timedOut, output);
    assert.match(result.stdout, /PRODUCTION_CLEANUP:.*"code":0,"ownedChildrenAlive":0/);
    assert.match(result.stdout, /HISTORY_REOPEN_OK/);
});
