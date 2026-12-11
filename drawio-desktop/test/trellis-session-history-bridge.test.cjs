/** Exercise the production sharing preflight callback with native snapshots and observed claim generations. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), fixture = require('./helpers/session-history-fixture.cjs'); // NEW
const source = fs.readFileSync(path.resolve(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Syncthing.js'), 'utf8'); // NEW
const callback = source.match(/    window\.Trellis\.sharing\.preflightHistory = async function \(proposal\) \{[\s\S]*?^    \};[^\r\n]*/m)?.[0]; // NEW
assert.ok(callback, 'Production history preflight callback is present'); // NEW
function setup(t, response) {
    const h = fixture(t), cell = h.create('object'), key = '["","object"]', calls = []; h.undo.clear(); const baseline = h.ui.getFileData(); h.patch(cell, { label: 'Edited' }); // NEW
    const w = h.w; Object.assign(w, { ui: h.ui, file: () => h.ui.getCurrentFile(), contextGeneration: 0, context: () => ({ userId: h.users.getCurrentUser()?.id || '' }), coordinationAvailable: () => true, localSessionId: 'session', acquisitionPromise: Promise.resolve(), discardQueue: Promise.resolve(), saveFence: Promise.resolve(), collaborationBaseline: baseline, collaboration: { holds: [] } }); // NEW
    w.Trellis.sharing = {}; w.coordinate = async input => { // NEW
        calls.push(input); const provided = await response?.(input, calls, h); if (provided) return provided; // NEW
        if (input.kind === 'claim') w.collaboration.holds.push({ key, sessionId: 'session', claimId: 'new-claim', expiresAt: null }); // NEW
        if (input.kind === 'release') w.collaboration.holds = w.collaboration.holds.filter(hold => !input.claimIds.includes(hold.claimId)); // NEW
        return { ok: true, targets: [key] }; // NEW
    }; // NEW
    w.eval(callback); h.managed(w.Trellis.sharing.preflightHistory); // NEW
    return { h, cell, key, calls }; // NEW
}
test('managed Undo acquires holds between two production preflights and retains normal save timing', async t => {
    const { h, cell, calls } = setup(t); assert.equal(await h.undo.undo(), true); assert.equal(cell.getAttribute('label'), 'object'); // NEW
    assert.deepEqual(calls.map(call => call.kind), ['history-preflight', 'claim', 'history-preflight']); assert.ok(calls[0].expectedObjects['["","object"]']); assert.equal(calls.some(call => call.kind === 'save'), false); // NEW
});
test('a failed post-acquisition check releases only newly acquired claims', async t => {
    const { h, cell, calls } = setup(t, (input, calls) => input.kind === 'history-preflight' && calls.filter(call => call.kind === 'history-preflight').length === 2 ? { ok: false, code: 'CONFLICT', reason: 'Newer accepted content' } : null); // NEW
    h.w.collaboration.holds.push({ key: '["","other"]', sessionId: 'session', claimId: 'existing-claim', expiresAt: null }); // NEW
    assert.equal(await h.undo.undo(), false); assert.equal(cell.getAttribute('label'), 'Edited'); assert.equal(h.undo.history.length, 1); // CHANGE: failed checks retain the entry until an explicit skip.
    assert.equal(calls.at(-1).kind, 'release'); assert.deepEqual(Array.from(calls.at(-1).claimIds), ['new-claim']); assert.equal(h.w.collaboration.holds[0].claimId, 'existing-claim'); // NEW
});
test('unavailable coordinator checks preserve history without acquiring holds', async t => {
    const { h, cell, calls } = setup(t); h.w.coordinationAvailable = () => false; // NEW
    assert.equal(await h.undo.undo(), false); assert.equal(cell.getAttribute('label'), 'Edited'); assert.equal(h.undo.canUndo(), true); assert.equal(calls.length, 0); // NEW
});
test('replaced or expired claims cannot apply a checked reversal', async t => {
    const { h, cell, calls } = setup(t, (input, calls, h) => { if (input.kind === 'history-preflight' && calls.length === 3) h.w.collaboration.holds[0].expiresAt = 1; }); // NEW
    assert.equal(await h.undo.undo(), false); assert.equal(cell.getAttribute('label'), 'Edited'); assert.equal(h.undo.canUndo(), true); assert.equal(calls.at(-1).kind, 'release'); // NEW
});
test('transport failure after acquisition releases unused holds and leaves the entry retryable', async t => {
    const { h, cell, calls } = setup(t, (input, calls) => { if (input.kind === 'history-preflight' && calls.length === 3) throw new Error('Coordinator disconnected'); }); // NEW
    assert.equal(await h.undo.undo(), false); assert.equal(cell.getAttribute('label'), 'Edited'); assert.equal(h.undo.canUndo(), true); assert.equal(calls.at(-1).kind, 'release'); // NEW
});

test('preflight waits for an in-flight save and checks against its resulting accepted baseline', async t => {
    const { h, cell, calls } = setup(t); let finish; h.w.saveFence = new Promise(resolve => { finish = resolve; }); // NEW
    const operation = h.undo.undo(); await Promise.resolve(); assert.equal(calls.length, 0); // NEW
    h.w.collaborationBaseline = h.ui.getFileData(); finish(); assert.equal(await operation, true); assert.equal(calls[0].baseXml.includes('Edited'), true); assert.equal(cell.getAttribute('label'), 'object'); // NEW
});

test('production preflight negotiates purpose evidence only with an advertising coordinator', async t => { // CHANGE
    const { h, calls } = setup(t, input => input.kind === 'history-preflight' ? { ok: true, historyEvidenceVersion: 2, targets: ['["","object"]'] } : null); // CHANGE
    assert.equal(await h.undo.undo(), true); // CHANGE
    const checks = calls.filter(call => call.kind === 'history-preflight'); assert.equal(checks.length, 3); // CHANGE
    assert.equal(checks[0].evidenceVersion, undefined, 'the capability probe retains legacy strict evidence'); // CHANGE
    assert.equal(checks[1].evidenceVersion, 2); assert.equal(checks[1].requirements['["","1"]'], 'ancestor'); // CHANGE
    assert.equal(checks[1].expectedObjects['["","1"]'], h.w.TrellisSessionHistory.evidence(h.w.TrellisSessionHistory.capture(h.w.collaborationBaseline).objects.get('["","1"]'), 'ancestor')); // CHANGE
}); // CHANGE
