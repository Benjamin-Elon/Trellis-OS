const identityFixture = require('./helpers/project-identity-fixture.cjs'); // CHANGE: select authenticated identities in permission fixtures.
/** Undo/Redo checks execute against native mxGraph changes and the production permission core. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fixture = require('./helpers/session-history-fixture.cjs'); // NEW

test('field runtime clocks round-trip consecutive progress and annotation commands through native history', async t => { // CHANGE
    const h = fixture(t), task = h.create('task', { kanban_card: '1', workflow_state: 'TODO' }); h.undo.clear(); // CHANGE
    h.w.trellisField = {}; h.w.trellisIdentity = { getSession: async () => ({ identityId: 'history-fixture', deviceId: 'desktop' }), onStatus() {} }; // CHANGE: transport alone is mocked; field tracking, native changes, history and permissions are production code.
    h.load('js/trellis-field-protocol.js'); h.load('js/trellis-field-runtime.js'); h.w.TrellisFieldRuntime.install(h.ui); await Promise.resolve(); // CHANGE
    h.patch(task, { workflow_state: 'DONE', completed: '2026-11-26' }); h.advance(); h.patch(task, { card_note: 'Check soil' }); // CHANGE
    const version = () => JSON.parse(task.getAttribute('trellis_field_versions_json')); const edited = version(); // CHANGE
    assert.equal(h.undo.history.length, 2); assert.equal(h.undo.undo(), true); assert.equal(task.getAttribute('card_note') || '', ''); // CHANGE
    assert.ok(version().annotation.counter > edited.annotation.counter); assert.equal(h.undo.undo(), true); assert.equal(task.getAttribute('workflow_state'), 'TODO'); // CHANGE
    assert.ok(version().progress.counter > edited.progress.counter); assert.equal(h.undo.redo(), true); assert.equal(task.getAttribute('workflow_state'), 'DONE'); // CHANGE
    assert.equal(h.undo.redo(), true); assert.equal(task.getAttribute('card_note'), 'Check soil'); assert.deepEqual(h.notices, []); // CHANGE
}); // CHANGE

test('local field clocks preserve native Undo and Redo while remote clocks remain conflicts', t => { // CHANGE
    const h = fixture(t), name = 'trellis_field_versions_json', version = counter => ({ time: counter, deviceId: 'desktop', counter }); // CHANGE
    const a = { progress: version(1) }, b = { progress: version(2) }, c = { progress: version(3) }; // CHANGE
    const cell = h.create('task', { [name]: JSON.stringify(a) }); h.undo.clear(); h.patch(cell, { label: 'Phone progress', [name]: JSON.stringify(b) }); // CHANGE
    assert.equal(h.undo.undo(), true); // CHANGE
    h.remote(() => h.patch(cell, { [name]: JSON.stringify(c) })); h.graph.__trellisSessionHistory.rebaseFieldVersions(cell, ['progress'], b, a, c); // CHANGE: the producer reports the exact clocks observed in its native reversal.
    assert.equal(h.undo.redo(), true); assert.equal(cell.getAttribute('label'), 'Phone progress'); // CHANGE
    const remote = { progress: { time: 9, deviceId: 'phone', counter: 9 }, annotation: version(4) }; h.remote(() => h.patch(cell, { [name]: JSON.stringify(remote) })); // CHANGE
    h.graph.__trellisSessionHistory.rebaseFieldVersions(cell, ['annotation'], {}, {}, { annotation: version(4) }); // CHANGE
    assert.equal(h.undo.undo(), false, 'an unrelated local annotation clock cannot bless incoming progress'); assert.equal(cell.getAttribute('label'), 'Phone progress'); // CHANGE
    assert.match(h.notices.at(-1), /changed/); // CHANGE
}); // CHANGE

test('edit, saved boundary, Undo/save and Redo/save retain historical attribution', async t => {
    const h = fixture(t), cell = h.create('object'), actor = h.users.getCurrentUser().id; h.undo.clear(); // NEW
    const original = cell.value.outerHTML, baseline = h.ui.getFileData(); h.advance(); h.patch(cell, { label: 'Saved edit' }); const edited = cell.value.outerHTML, saved = h.ui.getFileData(); // NEW
    const { validatePermissionChanges } = await import('../src/main/trellis-permission-policy.js'); // NEW
    assert.equal(validatePermissionChanges(baseline, saved, actor, Date.now()).allowed, true); // NEW
    assert.equal(h.undo.undo(), true); assert.equal(cell.value.outerHTML, original); // NEW
    const undone = h.ui.getFileData(); assert.equal(validatePermissionChanges(saved, undone, actor, Date.now()).allowed, true); // NEW
    assert.equal(h.undo.redo(), true); assert.equal(cell.value.outerHTML, edited); assert.equal(validatePermissionChanges(undone, h.ui.getFileData(), actor, Date.now()).allowed, true); // NEW
});

test('historical absent, former-user and changed-role attribution survives an authorized reversal', t => {
    const h = fixture(t), cell = h.create('object'); // NEW
    h.remote(() => h.patch(cell, { createdByUserId: null, lastEditedByUserId: 'former-user', trellis_actor_name: 'Former User', trellis_actor_role: 'regular', lastEditedAt: '1700000000000' })); // NEW
    const historical = cell.value.outerHTML; h.undo.clear(); h.patch(cell, { label: 'Current edit' }); // NEW
    assert.equal(h.undo.undo(), true); assert.equal(cell.value.outerHTML, historical); // NEW
});

test('field acknowledgments survive Undo and Redo without retiring an independent task command', t => { // CHANGE
    const h = fixture(t), task = h.create('task'), metadata = h.graph.getDefaultParent(); h.undo.clear(); h.patch(task, { label: 'Phone update' }); // CHANGE
    const receipts = JSON.stringify([{ id: 'phone:1', status: 'applied' }]); h.remote(() => h.patch(metadata, { trellis_field_acknowledgments_json: receipts })); // CHANGE
    assert.equal(h.undo.undo(), true); assert.equal(task.getAttribute('label'), 'task'); assert.equal(metadata.getAttribute('trellis_field_acknowledgments_json'), receipts); // CHANGE
    assert.equal(h.undo.redo(), true); assert.equal(task.getAttribute('label'), 'Phone update'); assert.equal(metadata.getAttribute('trellis_field_acknowledgments_json'), receipts); // CHANGE
    h.remote(() => h.patch(metadata, { label: 'Changed ancestor', trellis_field_acknowledgments_json: '[]' })); assert.equal(h.undo.undo(), true); assert.equal(task.getAttribute('label'), 'task'); assert.equal(metadata.getAttribute('label'), 'Changed ancestor'); // CHANGE: ancestry-only labels do not invalidate an independent value reversal.
}); // CHANGE

test('an acknowledgment change still conflicts when history owns the metadata object itself', t => { // CHANGE
    const h = fixture(t), metadata = h.graph.getDefaultParent(); h.undo.clear(); h.patch(metadata, { label: 'Local metadata edit' }); // CHANGE
    const receipts = JSON.stringify([{ id: 'phone:2', status: 'applied' }]); h.remote(() => h.patch(metadata, { trellis_field_acknowledgments_json: receipts })); // CHANGE
    assert.equal(h.undo.undo(), false); assert.equal(metadata.getAttribute('label'), 'Local metadata edit'); assert.equal(metadata.getAttribute('trellis_field_acknowledgments_json'), receipts); // CHANGE: the dependency exception cannot reverse a receipt ledger.
}); // CHANGE

test('conflicted entries warn, then skip one entry and stop before the next action', t => { // CHANGE
    const h = fixture(t), first = h.create('first'), second = h.create('second'); h.undo.clear(); // CHANGE
    h.patch(first, { label: 'First edit' }); h.patch(second, { label: 'Second edit' }); h.remote(() => h.patch(second, { label: 'Peer' })); // CHANGE
    const xml = h.ui.getFileData(); // CHANGE
    assert.equal(h.undo.undo(), false); assert.equal(h.undo.history.length, 2); assert.equal(h.ui.getFileData(), xml); // CHANGE
    assert.equal(h.undo.undo(), false); assert.equal(h.undo.history.length, 1); assert.equal(h.ui.getFileData(), xml); // CHANGE
    assert.equal(h.graph.__trellisSessionHistory.listSkipped().length, 1); // CHANGE
    assert.equal(h.undo.undo(), true); assert.equal(first.getAttribute('label'), 'first'); assert.equal(second.getAttribute('label'), 'Peer'); // CHANGE
    assert.equal(h.undo.redo(), true); assert.equal(first.getAttribute('label'), 'First edit'); // CHANGE
}); // CHANGE

test('an all-conflicted history remains retained without mutation or accidental Redo', t => { // CHANGE
    const h = fixture(t), cell = h.create('object'); h.undo.clear(); h.patch(cell, { label: 'Local' }); h.remote(() => h.patch(cell, { label: 'Peer' })); const xml = h.ui.getFileData(); // CHANGE
    assert.equal(h.undo.undo(), false); assert.equal(h.undo.canUndo(), true); // CHANGE
    assert.equal(h.undo.undo(), false); assert.equal(h.undo.canUndo(), false); assert.equal(h.undo.canRedo(), false); // CHANGE
    assert.equal(h.ui.getFileData(), xml); assert.equal(h.graph.__trellisSessionHistory.listSkipped().length, 1); // CHANGE
}); // CHANGE

test('remote patches do not enter or trim the local Redo stack', t => {
    const h = fixture(t), a = h.create('a'), b = h.create('b'); h.undo.clear(); h.patch(a, { label: 'Local' }); h.undo.undo(); // NEW
    const entry = h.undo.history[0]; h.remote(() => h.patch(b, { label: 'Peer' })); // NEW
    assert.equal(h.undo.history.length, 1); assert.equal(h.undo.history[0], entry); assert.equal(h.undo.redo(), true); // NEW
    assert.equal(a.getAttribute('label'), 'Local'); assert.equal(b.getAttribute('label'), 'Peer'); // NEW
});

test('delete/restore vertices, incident edges and subtrees is one atomic native entry', t => {
    const h = fixture(t), group = h.create('group'), a = h.create('a', {}, group), b = h.create('b'), edge = h.graph.insertEdge(h.graph.getDefaultParent(), 'edge', h.value({ label: 'edge' }), a, b); h.undo.clear(); // NEW
    h.graph.removeCells([group]); assert.equal(h.model.getCell('a'), undefined); assert.equal(h.model.getCell('edge'), undefined); // NEW
    assert.equal(h.undo.undo(), true); assert.equal(h.model.getCell('a'), a); assert.equal(h.model.getCell('edge'), edge); assert.equal(edge.source, a); // NEW
    assert.equal(h.undo.redo(), true); assert.equal(h.model.getCell('group'), undefined); assert.equal(h.model.getCell('edge'), undefined); // NEW
});

test('new dependent edges and changed subtree children block the entire entry', t => {
    const h = fixture(t), group = h.create('group'), a = h.create('a', {}, group), b = h.create('b'); h.undo.clear(); h.model.setGeometry(group, new h.w.mxGeometry(40, 40, 200, 200)); // NEW
    h.remote(() => h.graph.insertEdge(h.graph.getDefaultParent(), 'peer-edge', h.value({ label: 'edge' }), a, b)); const before = h.ui.getFileData(); // NEW
    assert.equal(h.undo.undo(), false); assert.equal(h.ui.getFileData(), before); // NEW
});

test('reparenting and sibling order round-trip through detached previews', t => {
    const h = fixture(t), left = h.create('left'), right = h.create('right'), a = h.create('a', {}, left), b = h.create('b', {}, left); h.undo.clear(); // NEW
    h.model.add(right, a); assert.equal(h.undo.undo(), true); assert.equal(a.parent, left); assert.equal(left.children[0], a); // NEW
    assert.equal(h.undo.redo(), true); assert.equal(a.parent, right); h.undo.clear(); // NEW
    h.model.add(left, b, 0); h.undo.undo(); // NEW
    assert.equal(b.parent, left); // NEW
});

test('user switch, logout and document replacement reset native session history', t => {
    const h = fixture(t), cell = h.create('object'); identityFixture.addMember(h.users, 'Bob', true); h.undo.clear(); h.patch(cell, { label: 'Alice edit' }); // NEW
    identityFixture.signIn(h.users, 'Bob'); assert.equal(h.undo.history.length, 0); h.patch(cell, { label: 'Bob edit' }); h.replaceFile(); assert.equal(h.undo.history.length, 0); // NEW
    h.patch(cell, { label: 'Another Bob edit' }); h.users.clearSession(); assert.equal(h.undo.history.length, 0); // NEW
});

test('unavailable preflight preserves the stack and repeated shortcuts share no live mutation', async t => {
    const h = fixture(t), cell = h.create('object'); h.undo.clear(); h.patch(cell, { label: 'Edited' }); let finish, calls = 0; // NEW
    h.managed(() => { calls++; return new Promise(resolve => { finish = resolve; }); }); // NEW
    const operation = h.undo.undo(); assert.equal(h.undo.undo(), false); assert.equal(h.undo.canUndo(), false); assert.equal(cell.getAttribute('label'), 'Edited'); // NEW
    finish({ ok: false, unavailable: true, reason: 'Coordinator unavailable' }); assert.equal(await operation, false); // NEW
    assert.equal(calls, 1); assert.equal(h.undo.canUndo(), true); assert.equal(h.undo.history.length, 1); assert.equal(cell.getAttribute('label'), 'Edited'); // NEW
});

test('late preflight replies cannot mutate after edits, user switches or document replacement', async t => {
    for (const change of ['edit', 'user', 'document']) {
        const h = fixture(t), cell = h.create('object'); identityFixture.addMember(h.users, 'Bob', true); h.undo.clear(); h.patch(cell, { label: 'Edited' }); let finish; // NEW
        h.managed(() => new Promise(resolve => { finish = resolve; })); const operation = h.undo.undo(); // NEW
        if (change === 'edit') h.patch(cell, { label: 'Newer local content' }); else if (change === 'user') identityFixture.signIn(h.users, 'Bob'); else h.replaceFile(); // NEW
        const before = h.ui.getFileData(); finish({ ok: true }); assert.equal(await operation, false); assert.equal(h.ui.getFileData(), before); // NEW
    }
});

test('confirmed permission denial retains an entry without applying its preview', async t => {
    const h = fixture(t), cell = h.create('object'); h.undo.clear(); h.patch(cell, { label: 'Edited' }); const before = h.ui.getFileData(); // NEW
    h.managed(async () => ({ ok: false, code: 'PERMISSION_DENIED', reason: 'Access was removed' })); // NEW
    assert.equal(await h.undo.undo(), false); assert.equal(h.ui.getFileData(), before); assert.equal(h.undo.history.length, 1); assert.match(h.notices.at(-1), /Access was removed/); // CHANGE // NEW
});

test('insignificant entries cannot bypass checks on the following significant action', t => {
    const h = fixture(t), first = h.create('first'), second = h.create('second'); h.undo.clear(); // NEW
    h.patch(first, { label: 'First edit' }); h.patch(second, { label: 'Second edit' }); h.undo.history.at(-1).significant = false; // NEW
    h.remote(() => h.patch(first, { label: 'Peer content' })); // NEW
    h.undo.undo(); assert.equal(second.getAttribute('label'), 'second'); assert.equal(first.getAttribute('label'), 'Peer content'); assert.equal(h.undo.history.length, 2); // CHANGE // NEW
    assert.equal(h.undo.redo(), false); assert.equal(second.getAttribute('label'), 'Second edit'); assert.equal(first.getAttribute('label'), 'Peer content'); // NEW: a purely insignificant group has no significant result, matching the native traversal.
});

test('unsupported native commands are retained without executing their inverse', t => {
    const h = fixture(t), cell = h.create('object'); h.undo.clear(); let calls = 0; // NEW
    const command = { cell, execute() { calls++; const node = cell.value.cloneNode(true); node.setAttribute('label', calls === 1 ? 'Custom' : 'Unsafe inverse'); cell.value = node; } }; // NEW
    h.model.execute(command); const before = h.ui.getFileData(); assert.equal(h.undo.undo(), false); assert.equal(calls, 1); assert.equal(h.ui.getFileData(), before); // NEW
    assert.equal(h.graph.__trellisSessionHistory.diagnostics().lastFailure.check, 'UNSUPPORTED_COMMAND'); // NEW
});

test('same-ID native replacements cannot execute changes against detached old cells', t => {
    const h = fixture(t), cell = h.create('object'); h.undo.clear(); h.patch(cell, { label: 'Edited' }); const xml = h.ui.getFileData(); // NEW
    h.remote(() => { const doc = h.w.mxUtils.parseXml(xml); new h.w.mxCodec(doc).decode(doc.documentElement, h.model); }); // NEW
    const replacement = h.model.getCell('object'); assert.notEqual(replacement, cell); assert.equal(h.undo.undo(), false); assert.equal(replacement.getAttribute('label'), 'Edited'); // NEW
});

test('native observer failures compensate the whole entry and retain its history position', t => {
    const h = fixture(t), cell = h.create('object'); h.undo.clear(); h.patch(cell, { label: 'Edited' }); const before = h.ui.getFileData(); let once = true; // NEW
    h.model.addListener(h.w.mxEvent.CHANGE, (_s, event) => { if (once && event.getProperty('edit').undone) { once = false; throw new Error('Rendering observer failed'); } }); // NEW
    assert.equal(h.undo.undo(), false); assert.equal(h.ui.getFileData(), before); assert.equal(h.undo.indexOfNextAdd, 1); assert.equal(h.undo.history[0].undone, false); // NEW
    assert.match(h.notices.at(-1), /original state was restored/); // CHANGE
    assert.equal(h.graph.__trellisSessionHistory.diagnostics().lastFailure.check, 'EXECUTION_FAILED'); // NEW
    assert.doesNotMatch(JSON.stringify(h.graph.__trellisSessionHistory.diagnostics()), /Rendering observer/); // NEW
    assert.equal(h.undo.undo(), true); // NEW
});

test('failed compensation uses the existing capture quarantine until document replacement', t => {
    const h = fixture(t), cell = h.create('object'); h.undo.clear(); h.patch(cell, { label: 'Edited' }); // NEW
    h.model.addListener(h.w.mxEvent.CHANGE, (_s, event) => { if (event.getProperty('edit').undone) throw new Error('Observer failed'); }); h.graph.refresh = () => { throw new Error('Rendering cannot recover'); }; // NEW
    assert.equal(h.undo.undo(), false); // NEW
    assert.equal(h.graph.__trellisSessionHistory.diagnostics().lastFailure.check, 'RECOVERY_QUARANTINE'); // NEW
    assert.throws(() => h.graph.__trellisEditContext.assertCapturable(), /recovery failed/); assert.equal(h.undo.undo(), false); // CHANGE
    h.replaceFile(); assert.doesNotThrow(() => h.graph.__trellisEditContext.assertCapturable()); // NEW
});
