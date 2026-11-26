const identityFixture = require('./helpers/project-identity-fixture.cjs'); // CHANGE: select authenticated identities in permission fixtures.
/** Undo/Redo checks execute against native mxGraph changes and the production permission core. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fixture = require('./helpers/session-history-fixture.cjs'); // NEW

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

test('conflicted entries are retired and the next independent entry is undone with notice', t => {
    const h = fixture(t), first = h.create('first'), second = h.create('second'); h.undo.clear(); // NEW
    h.patch(first, { label: 'First edit' }); h.patch(second, { label: 'Second edit' }); // NEW
    h.remote(() => h.patch(second, { label: 'New peer content' })); // NEW
    assert.equal(h.undo.undo(), true); assert.equal(first.getAttribute('label'), 'first'); assert.equal(second.getAttribute('label'), 'New peer content'); // NEW
    assert.equal(h.undo.history.length, 1); assert.match(h.notices.at(-1), /Skipped 1.*changed/); // NEW
    assert.equal(h.undo.redo(), true); assert.equal(first.getAttribute('label'), 'First edit'); assert.equal(h.undo.canRedo(), false); // NEW
});

test('all-conflicted entries are removed without mutation or an accidental Redo', t => {
    const h = fixture(t), cell = h.create('object'); h.undo.clear(); h.patch(cell, { label: 'Local' }); h.remote(() => h.patch(cell, { label: 'Peer' })); const before = h.ui.getFileData(); // NEW
    assert.equal(h.undo.undo(), false); assert.equal(h.ui.getFileData(), before); assert.equal(h.undo.canUndo(), false); assert.equal(h.undo.canRedo(), false); // NEW
});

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

test('confirmed permission denial retires an entry without applying its preview', async t => {
    const h = fixture(t), cell = h.create('object'); h.undo.clear(); h.patch(cell, { label: 'Edited' }); const before = h.ui.getFileData(); // NEW
    h.managed(async () => ({ ok: false, code: 'PERMISSION_DENIED', reason: 'Access was removed' })); // NEW
    assert.equal(await h.undo.undo(), false); assert.equal(h.ui.getFileData(), before); assert.equal(h.undo.history.length, 0); assert.match(h.notices.at(-1), /Access was removed/); // NEW
});

test('insignificant entries cannot bypass checks on the following significant action', t => {
    const h = fixture(t), first = h.create('first'), second = h.create('second'); h.undo.clear(); // NEW
    h.patch(first, { label: 'First edit' }); h.patch(second, { label: 'Second edit' }); h.undo.history.at(-1).significant = false; // NEW
    h.remote(() => h.patch(first, { label: 'Peer content' })); // NEW
    h.undo.undo(); assert.equal(second.getAttribute('label'), 'second'); assert.equal(first.getAttribute('label'), 'Peer content'); assert.equal(h.undo.history.length, 1); // NEW
    assert.equal(h.undo.redo(), false); assert.equal(second.getAttribute('label'), 'Second edit'); assert.equal(first.getAttribute('label'), 'Peer content'); // NEW: a purely insignificant group has no significant result, matching the native traversal.
});

test('unsupported native commands are retired without executing their inverse', t => {
    const h = fixture(t), cell = h.create('object'); h.undo.clear(); let calls = 0; // NEW
    const command = { cell, execute() { calls++; const node = cell.value.cloneNode(true); node.setAttribute('label', calls === 1 ? 'Custom' : 'Unsafe inverse'); cell.value = node; } }; // NEW
    h.model.execute(command); const before = h.ui.getFileData(); assert.equal(h.undo.undo(), false); assert.equal(calls, 1); assert.equal(h.ui.getFileData(), before); // NEW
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
    assert.match(h.notices.at(-1), /original state was restored/); assert.equal(h.undo.undo(), true); // NEW
});

test('failed compensation uses the existing capture quarantine until document replacement', t => {
    const h = fixture(t), cell = h.create('object'); h.undo.clear(); h.patch(cell, { label: 'Edited' }); // NEW
    h.model.addListener(h.w.mxEvent.CHANGE, (_s, event) => { if (event.getProperty('edit').undone) throw new Error('Observer failed'); }); h.graph.refresh = () => { throw new Error('Rendering cannot recover'); }; // NEW
    assert.equal(h.undo.undo(), false); assert.throws(() => h.graph.__trellisEditContext.assertCapturable(), /recovery failed/); assert.equal(h.undo.undo(), false); // NEW
    h.replaceFile(); assert.doesNotThrow(() => h.graph.__trellisEditContext.assertCapturable()); // NEW
});
