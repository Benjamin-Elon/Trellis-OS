/** Integration boundaries missed when testing the history manager in isolation. */ // NEW
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const fixture = require('./helpers/session-history-fixture.cjs');
const identity = require('./helpers/project-identity-fixture.cjs');
const { createSchedulerCanvasFixture } = require('./helpers/scheduler-canvas-fixture.cjs');

/** A managed window has a signed policy even when the new native insertion has no accepted key. */ // NEW
test('audit: pending native insertion needs creation evidence and waits for a save already in flight', async t => { // NEW
    const h = fixture(t), guard = h.w.TrellisSessionHistory, actor = h.users.getCurrentUser().id;
    const diagramId = h.users.getDiagramKey({ create: true });
    const garden = h.create('garden', { garden_module: 1, trellis_owner_user_id: actor });
    const accepted = () => {
        const snapshot = guard.permissionSnapshot(guard.capture(h.ui.getFileData()));
        return { ...snapshot, diagramId, cells: new Map(Object.entries(snapshot.cells)) };
    };
    h.graph.__trellisSharedPolicy = accepted();
    h.undo.clear();
    h.model.beginUpdate();
    let group;
    try {
        group = h.create('pending', { tiler_group: 1, trellis_owner_user_id: actor }, garden);
        h.create('circle', { plant_tiler: 1 }, group);
    } finally { h.model.endUpdate(); }
    const edit = h.undo.history[0], history = h.graph.__trellisSessionHistory;
    let checks = 0;
    h.managed(async () => { checks++; return { ok: true }; });
    const sharing = h.graph.__trellisSharing;
    sharing.permissionChanges = () => [];
    assert.equal(await h.undo.undo(), false);
    assert.equal(history.diagnostics().lastFailure.check, 'PERMISSION_DENIED');
    assert.equal(checks, 0);
    sharing.permissionChanges = () => edit.undone ? [] : edit.changes;
    assert.equal(await h.undo.undo(), true, JSON.stringify(history.diagnostics()));
    assert.equal(h.model.getCell('pending'), undefined);
    assert.equal(await h.undo.redo(), true);
    let finish;
    sharing.waitForHistorySave = () => new Promise(resolve => { finish = resolve; });
    const request = h.undo.undo();
    assert.equal(checks, 2);
    h.graph.__trellisSharedPolicy = accepted();
    sharing.permissionChanges = () => [];
    finish();
    assert.equal(await request, true);
    assert.equal(h.model.getCell('circle'), undefined);
    assert.equal(checks, 3);
});

test('audit: first failure survives a changed retry and is visible in History without private values', async t => { // NEW
    const h = fixture(t), cell = h.create('card', { kanban_card: 1 }), history = h.graph.__trellisSessionHistory;
    h.undo.clear();
    h.patch(cell, { label: 'Private draft' });
    h.managed(async () => ({ ok: false, reason: 'Held', code: 'EDITING_BUSY', key: '["","card"]' }));
    assert.equal(await h.undo.undo(), false);
    assert.match(h.notices.at(-1), /task card/);
    assert.equal(await h.undo.undo(), false);
    const [item] = history.listSkipped();
    h.remote(() => h.patch(cell, { label: 'Private peer text' }));
    assert.equal(await history.retrySkipped(item.id), false);
    const [latest] = history.listSkipped();
    assert.equal(latest.check, 'CONFLICT');
    assert.equal(latest.original.check, 'EDITING_BUSY');
    assert.doesNotMatch(JSON.stringify(latest), /Private|mxGraphModel/);
    h.ui.actions.get('trellisChangeMapHistory').funct();
    const details = h.w.document.querySelector('[data-trellis-skipped-actions] details');
    assert.match(details.textContent, /EDITING_BUSY/);
    assert.match(details.textContent, /CONFLICT/);
    assert.doesNotMatch(details.textContent, /Private/);
});

/** Load the exact replay interceptor without the unrelated irrigation UI. */
function installIrrigation(h) {
    const source = fs.readFileSync(path.resolve(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Irrigation_Planner.js'), 'utf8');
    const installer = source.match(/    function installIrrigationUndoRedoReplayGuard\(\) \{[\s\S]*?^    \}/m);
    assert.ok(installer, 'Review the fixture if irrigation interception changes');
    h.w.Function('graph', 'ui', 'let irrigationUndoRedoReplayDepth = 0;\n' + installer[0] + '\ninstallIrrigationUndoRedoReplayGuard();')(h.graph, h.ui);
}

for (const direction of ['undo', 'redo']) {
    test('audit: irrigation must preserve keyboard repeat on ' + direction, t => {
        const h = fixture(t), cell = h.create('plant', { tiler_group: 1 });
        installIrrigation(h);
        h.undo.clear();
        h.patch(cell, { label: 'My planting' });
        if (direction === 'redo') assert.equal(h.undo.undo(), true);
        h.remote(() => h.patch(cell, { label: 'Another editor' }));
        const history = h.graph.__trellisSessionHistory, before = h.ui.getFileData();
        assert.equal(h.undo[direction]({ repeat: false }), false);
        assert.equal(history.diagnostics().lastFailure.check, 'CONFLICT');
        assert.equal(history.listSkipped().length, 0);
        assert.equal(h.undo[direction]({ repeat: true }), false);
        assert.equal(h.ui.getFileData(), before);
        assert.equal(history.listSkipped().length, 0);
    });

    test('audit: scheduler forwards the event and waits for managed ' + direction, async t => {
        const f = createSchedulerCanvasFixture(t);
        await f.openMode();
        f.graph.container.querySelector('[data-planting-id="radish"] [data-scheduling-action="edit"]').click();
        await f.waitFor(() => f.editor() && !f.owner().getSession().loading);
        const event = { repeat: false }, seen = [];
        let release;
        const pending = new Promise(resolve => { release = resolve; });
        f.undoManager[direction] = input => { seen.push(input); return pending; };
        let completed = false;
        const result = Promise.resolve(f.ui.actions.get(direction).funct(event)).then(() => { completed = true; });
        await f.waitFor(() => seen.length === 1);
        await new Promise(resolve => setImmediate(resolve));
        const early = completed;
        release(true);
        await result;
        assert.equal(seen.length, 1);
        assert.deepEqual({ event: seen[0], early }, { event, early: false });
    });
}

/** A generated move between differently authorized teams has a manual inverse. */
test('audit: guarded Undo must request membership review before moving a member', async t => {
    const h = fixture(t), alice = h.users.getCurrentUser(), bob = identity.addMember(h.users, 'Bob', false).user;
    const garden = h.create('garden', { garden_module: 1, module: 1, trellis_owner_user_id: alice.id });
    const people = h.create('people', { team_module: 1, module: 1, trellis_garden_module_id: garden.id, trellis_owner_user_id: alice.id });
    const section = id => h.create(id, { trellis_team_section: 1, trellis_team_id: id }, people);
    const a = section('a'), b = section('b');
    h.patch(garden, { trellis_team_module_id: people.id, trellis_access_grants_json: JSON.stringify([
        { subjectType: 'team', teamId: a.id, preset: 'visitor' }, { subjectType: 'team', teamId: b.id, preset: 'coordinator' }
    ]) });
    const context = h.graph.__trellisEditContext;
    const role = context.scope('generated-content', () => h.graph.insertVertex(a, 'role', h.value({
        trellis_role_user_id: bob.id, trellis_role_garden_module_id: garden.id, trellis_role_team_module_id: people.id
    }), 10, 10, 40, 30, 'role_card=1;'));
    const preview = () => h.w.document.querySelector('[data-trellis-membership-preview]');
    await new Promise(resolve => h.w.setTimeout(resolve, 30));
    assert.ok(h.model.getCell(role.id) === role);
    const guard = h.w.TrellisSessionHistory;
    const snapshot = () => guard.permissionSnapshot(guard.capture(h.ui.getFileData()));
    const original = snapshot();
    h.undo.clear();
    context.scope('generated-content', () => h.graph.moveCells([role], 0, 0, false, b));
    assert.ok(role.parent === b && !preview());
    const review = h.w.TrellisPermissionCore.analyzeMembershipTransition(snapshot(), original, alice.id, Date.now());
    assert.ok(review.allowed && !review.automatic && review.accessChanges.length, 'The inverse changes effective access');
    assert.equal(h.undo.history.length, 1);
    const cursor = h.undo.indexOfNextAdd;
    let checks = 0; // NEW
    h.managed(async () => { checks++; return { ok: true }; }); // NEW: review must finish before preflight acquires holds.
    const pending = h.undo.undo(); // CHANGE
    assert.equal(h.graph.__trellisSessionHistory.progress().stage, 'review');
    assert.ok(preview() && role.parent === b && h.undo.indexOfNextAdd === cursor, 'Review must precede the change');
    const choose = label => [...preview().querySelectorAll('button')].find(button => button.textContent === label).click(); // NEW
    choose('Cancel'); // NEW
    assert.equal(await pending, false); // NEW
    assert.equal(h.graph.__trellisSessionHistory.progress(), null);
    assert.equal(checks, 0); // NEW
    assert.ok(role.parent === b && h.undo.indexOfNextAdd === cursor); // NEW
    const inverse = h.undo.undo();
    h.remote(() => h.create('unrelated-during-review'));
    choose('Apply change'); // NEW
    assert.equal(await inverse, true);
    assert.ok(h.model.getCell('unrelated-during-review'));
    assert.ok(role.parent === a && h.undo.indexOfNextAdd === cursor - 1); // NEW
    const redo = h.undo.redo(); // NEW
    choose('Apply change'); // NEW
    assert.equal(await redo, true); // NEW
    assert.equal(checks, 2); // NEW
    assert.ok(role.parent === b && h.undo.indexOfNextAdd === cursor); // NEW
});
