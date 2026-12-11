/** Native-history regressions cover retained skips, dependency purposes and production role transfers. */ // CHANGE
const test = require('node:test'), assert = require('node:assert/strict'), fixture = require('./helpers/session-history-fixture.cjs'); // CHANGE

test('unrelated additions and renamed ancestors survive independent Undo and Redo', t => { // CHANGE
    const h = fixture(t), group = h.create('group'), card = h.create('card', {}, group); h.undo.clear(); // CHANGE
    h.patch(card, { label: 'Edited' }); h.remote(() => { h.create('unrelated'); h.patch(group, { label: 'Renamed group' }); }); // CHANGE
    assert.equal(h.undo.undo(), true); assert.equal(card.getAttribute('label'), 'card'); // CHANGE
    assert.equal(h.undo.redo(), true); assert.equal(card.getAttribute('label'), 'Edited'); // CHANGE
    assert.ok(h.model.getCell('unrelated')); assert.equal(group.getAttribute('label'), 'Renamed group'); // CHANGE
}); // CHANGE

test('ancestor geometry remains a dependency of a spatial command', t => { // CHANGE
    const h = fixture(t), group = h.create('group'), card = h.create('card', {}, group); h.undo.clear(); // CHANGE
    h.model.setGeometry(card, new h.w.mxGeometry(70, 50, 100, 60)); // CHANGE
    h.remote(() => h.model.setGeometry(group, new h.w.mxGeometry(200, 30, 100, 60))); // CHANGE
    const xml = h.ui.getFileData(); assert.equal(h.undo.undo(), false); assert.equal(h.ui.getFileData(), xml); // CHANGE
    const diagnostic = h.graph.__trellisSessionHistory.diagnostics(); assert.equal(diagnostic.lastFailure.key, JSON.stringify(['', 'group'])); assert.ok(diagnostic.lastFailure.properties.includes('geometry')); // CHANGE
}); // CHANGE

test('retry preserves the active Redo branch and creates a reversible opposite action', t => { // CHANGE
    const h = fixture(t), a = h.create('a'), b = h.create('b'), c = h.create('c'), history = h.graph.__trellisSessionHistory; h.undo.clear(); // CHANGE
    h.patch(a, { label: 'A' }); h.patch(b, { label: 'B' }); h.patch(c, { label: 'C' }); assert.equal(h.undo.undo(), true); // CHANGE
    h.remote(() => h.patch(b, { label: 'Peer' })); assert.equal(h.undo.undo(), false); assert.equal(h.undo.undo(), false); // CHANGE
    const [item] = history.listSkipped(), active = h.undo.history.slice(), cursor = h.undo.indexOfNextAdd; // CHANGE
    assert.equal(history.retrySkipped(item.id), false); assert.deepEqual(h.undo.history, active); assert.equal(h.undo.indexOfNextAdd, cursor); // CHANGE
    h.remote(() => h.patch(b, { label: 'B' })); assert.equal(history.retrySkipped(item.id), true); assert.equal(b.getAttribute('label'), 'b'); // CHANGE
    assert.equal(history.listSkipped().length, 0); assert.equal(h.undo.redo(), true); assert.equal(b.getAttribute('label'), 'B'); // CHANGE
    assert.equal(h.undo.redo(), true); assert.equal(c.getAttribute('label'), 'C'); // CHANGE
}); // CHANGE

test('blocked Redo can be skipped and explicitly retried after later actions', t => { // CHANGE
    const h = fixture(t), a = h.create('a'), b = h.create('b'), history = h.graph.__trellisSessionHistory; h.undo.clear(); // CHANGE
    h.patch(a, { label: 'A' }); h.patch(b, { label: 'B' }); assert.equal(h.undo.undo(), true); assert.equal(h.undo.undo(), true); // CHANGE
    h.remote(() => h.patch(a, { label: 'Peer' })); assert.equal(h.undo.redo(), false); assert.equal(h.undo.redo(), false); // CHANGE
    const [item] = history.listSkipped(); assert.equal(item.direction, 'redo'); assert.equal(h.undo.redo(), true); // CHANGE
    h.remote(() => h.patch(a, { label: 'a' })); assert.equal(history.retrySkipped(item.id), true); assert.equal(a.getAttribute('label'), 'A'); // CHANGE
    assert.equal(h.undo.undo(), true); assert.equal(a.getAttribute('label'), 'a'); assert.equal(b.getAttribute('label'), 'B'); // CHANGE
}); // CHANGE

test('temporary holds and outages can be retained, survive edits, and retry after access returns', async t => { // CHANGE
    for (const failure of [{ ok: false, code: 'EDITING_BUSY', reason: 'Held by another editor' }, { ok: false, unavailable: true, reason: 'Coordinator unavailable' }]) { // CHANGE
        const h = fixture(t), a = h.create('a'), b = h.create('b'), history = h.graph.__trellisSessionHistory; h.undo.clear(); h.patch(a, { label: 'A' }); h.managed(async () => failure); // CHANGE
        assert.equal(await h.undo.undo(), false); assert.equal(await h.undo.undo(), false); const [item] = history.listSkipped(); // CHANGE
        h.patch(b, { label: 'B' }); assert.equal(history.listSkipped()[0].id, item.id); // CHANGE
        h.managed(async () => ({ ok: true })); assert.equal(await history.retrySkipped(item.id), true); assert.equal(a.getAttribute('label'), 'a'); // CHANGE
        assert.equal(await h.undo.redo(), true); assert.equal(a.getAttribute('label'), 'A'); // CHANGE
    } // CHANGE
}); // CHANGE

test('new failures and local edits require a fresh warning; reset releases retained entries', async t => { // CHANGE
    const h = fixture(t), a = h.create('a'), b = h.create('b'), history = h.graph.__trellisSessionHistory; h.undo.clear(); h.patch(a, { label: 'A' }); // CHANGE
    let reason = 'Held'; h.managed(async () => ({ ok: false, code: 'EDITING_BUSY', reason })); // CHANGE
    await h.undo.undo(); reason = 'Offline'; await h.undo.undo(); assert.equal(history.listSkipped().length, 0); // CHANGE
    h.patch(b, { label: 'B' }); await h.undo.undo(); assert.equal(history.listSkipped().length, 0); await h.undo.undo(); assert.equal(history.listSkipped().length, 1); // CHANGE
    const diagnostics = JSON.stringify(history.diagnostics()); assert.ok(!diagnostics.includes('outerHTML')); assert.equal(history.diagnostics().firstFailure.reason, 'Held'); // CHANGE
    h.undo.clear(); assert.equal(history.listSkipped().length, 0); assert.equal(history.diagnostics().firstFailure, null); // CHANGE
}); // CHANGE

test('a cleared hold is rechecked on the second press instead of being skipped', async t => { // CHANGE
    const h = fixture(t), a = h.create('a'); h.undo.clear(); h.patch(a, { label: 'A' }); // CHANGE
    h.managed(async () => ({ ok: false, code: 'EDITING_BUSY', reason: 'Held' })); await h.undo.undo(); // CHANGE
    h.managed(async () => ({ ok: true })); assert.equal(await h.undo.undo(), true); assert.equal(h.graph.__trellisSessionHistory.listSkipped().length, 0); // CHANGE
}); // CHANGE

test('repeat events cannot confirm either Undo or Redo skips or start another check', async t => { // CHANGE
    for (const direction of ['undo', 'redo']) { // CHANGE
        const h = fixture(t), a = h.create('a'); h.undo.clear(); h.patch(a, { label: 'A' }); if (direction === 'redo') h.undo.undo(); // CHANGE
        let calls = 0; h.managed(async () => { calls++; return { ok: false, code: 'EDITING_BUSY', reason: 'Held' }; }); // CHANGE
        await h.undo[direction](); assert.equal(await h.undo[direction]({ repeat: true }), false); assert.equal(calls, 1); assert.equal(h.graph.__trellisSessionHistory.listSkipped().length, 0); // CHANGE
        await h.undo[direction](); assert.equal(calls, 2); assert.equal(h.graph.__trellisSessionHistory.listSkipped().length, 1); // CHANGE
    } // CHANGE
}); // CHANGE

test('replacing a document during skipped retry cannot restore the previous document history', async t => { // CHANGE
    const h = fixture(t), a = h.create('a'), history = h.graph.__trellisSessionHistory; h.undo.clear(); h.patch(a, { label: 'A' }); // CHANGE
    h.managed(async () => ({ ok: false, unavailable: true, reason: 'Offline' })); await h.undo.undo(); await h.undo.undo(); const [item] = history.listSkipped(); // CHANGE
    let finish; h.managed(() => new Promise(resolve => { finish = resolve; })); const retry = history.retrySkipped(item.id); h.replaceFile(); finish({ ok: true }); // CHANGE
    assert.equal(await retry, false); assert.equal(h.undo.history.length, 0); assert.equal(history.listSkipped().length, 0); // CHANGE
}); // CHANGE

test('a newer edit during skipped retry keeps its history after the stale preflight is canceled', async t => { // CHANGE
    const h = fixture(t), a = h.create('a'), b = h.create('b'), history = h.graph.__trellisSessionHistory; h.undo.clear(); h.patch(a, { label: 'A' }); // CHANGE
    h.managed(async () => ({ ok: false, unavailable: true, reason: 'Offline' })); await h.undo.undo(); await h.undo.undo(); const [item] = history.listSkipped(); // CHANGE
    let finish; h.managed(() => new Promise(resolve => { finish = resolve; })); const retry = history.retrySkipped(item.id); h.patch(b, { label: 'B' }); finish({ ok: true }); // CHANGE
    assert.equal(await retry, false); assert.equal(history.listSkipped().length, 1); assert.equal(h.undo.history.length, 1); assert.equal(h.undo.indexOfNextAdd, 1); // CHANGE
    h.managed(async () => ({ ok: true })); assert.equal(await h.undo.undo(), true); assert.equal(b.getAttribute('label'), 'b'); assert.equal(a.getAttribute('label'), 'A'); // CHANGE
}); // CHANGE

test('authorized field-clock reconciliation includes skipped entries without blessing unrelated remote clocks', t => { // CHANGE
    const h = fixture(t), name = 'trellis_field_versions_json', version = counter => ({ time: counter, deviceId: 'desktop', counter }); // CHANGE
    const a = { progress: version(1) }, b = { progress: version(2) }, c = { progress: version(3) }, cell = h.create('task', { [name]: JSON.stringify(a) }), history = h.graph.__trellisSessionHistory; // CHANGE
    h.undo.clear(); h.patch(cell, { label: 'Edited', [name]: JSON.stringify(b) }); assert.equal(h.undo.undo(), true); // CHANGE
    h.remote(() => h.patch(cell, { [name]: JSON.stringify(c) })); h.undo.redo(); h.undo.redo(); const [item] = history.listSkipped(); // CHANGE
    history.rebaseFieldVersions(cell, ['progress'], b, a, c); assert.equal(history.retrySkipped(item.id), true); // CHANGE
    const remote = { progress: { time: 99, deviceId: 'phone', counter: 99 } }; h.remote(() => h.patch(cell, { [name]: JSON.stringify(remote) })); h.undo.undo(); h.undo.undo(); // CHANGE
    const [blocked] = history.listSkipped(); history.rebaseFieldVersions(cell, ['annotation'], {}, {}, {}); assert.equal(history.retrySkipped(blocked.id), false); // CHANGE
}); // CHANGE

test('production role transfers with expanded profiles, links and team grants undo across save boundaries', async t => { // CHANGE
    const h = fixture(t); h.load('js/trellis-personal-profile.js'); h.load('plugins/garden_planner_plugins/Modules_Standalone.js'); // CHANGE
    const api = h.graph.__trellisModules, actor = h.users.getCurrentUser().id; // CHANGE
    const team = h.graph.insertVertex(h.graph.getDefaultParent(), 'team', h.value({ label: 'Team', team_module: '1' }), 0, 0, 600, 1400, 'swimlane;module=1;startSize=30;'); // CHANGE
    const a = api.createTeamSection(team, 'A'), b = api.createTeamSection(team, 'B'), role = api.createRoleCard(a, 40, 90); // CHANGE
    h.model.beginUpdate(); try { api.applyRoleProfile(role, { displayName: 'Alice', aboutMe: 'Garden coordinator', email: 'alice@example.test', phone: '555', website: 'https://example.test' }, false); } finally { h.model.endUpdate(); } // CHANGE
    const board = h.graph.insertVertex(h.graph.getDefaultParent(), 'roadmap', h.value({ label: 'Main roadmap', roadmap_module: '1' }), 800, 0, 500, 600, 'swimlane;module=1;'); // CHANGE
    assert.equal(h.users.setUserRoleCard(actor, role).ok, true); // CHANGE
    assert.equal(h.users.setTeamScopeGrant(board, a, 'coordinator').ok, true); // CHANGE
    api.addReciprocalLink(role, board); h.graph.insertEdge(h.graph.getDefaultParent(), 'navigation', h.value({ label: 'Main roadmap' }), role, board); // CHANGE
    await new Promise(resolve => h.w.setTimeout(resolve, 10)); h.undo.clear(); h.notices.length = 0; // CHANGE
    const title = role.children.find(cell => /(?:^|;)role_title=1(?:;|$)/.test(cell.style)); h.patch(title, { label: 'Project Admin' }); // CHANGE
    const savedBefore = h.ui.getFileData(), count = h.undo.history.length, priorParent = role.parent; // CHANGE
    h.graph.moveCells([role], b.geometry.x - a.geometry.x, b.geometry.y - a.geometry.y, false, b); // CHANGE
    await new Promise(resolve => h.w.setTimeout(resolve, 10)); assert.equal(role.parent, b); assert.equal(h.undo.history.length, count + 1, 'transfer and required layout/grant updates form one native entry'); // CHANGE
    const savedAfter = h.ui.getFileData(); assert.notEqual(savedBefore, savedAfter); // CHANGE
    assert.equal(h.undo.undo(), true, JSON.stringify(h.graph.__trellisSessionHistory.diagnostics())); assert.equal(role.parent, priorParent); // CHANGE
    const priorRole = h.w.TrellisSessionHistory.capture(savedBefore).objects.get(JSON.stringify(['', role.id])), currentRole = h.w.TrellisSessionHistory.capture(h.ui.getFileData()).objects.get(JSON.stringify(['', role.id])); // CHANGE
    assert.equal(currentRole.hash, priorRole.hash, 'Undo must restore the complete pre-transfer role image, including timestamps'); // CHANGE
    assert.equal(h.undo.undo(), true, JSON.stringify(h.graph.__trellisSessionHistory.diagnostics())); assert.equal(title.getAttribute('label') || '', ''); // CHANGE
    assert.equal(h.undo.redo(), true); assert.equal(h.undo.redo(), true); assert.equal(role.parent, b); assert.equal(h.graph.__trellisSessionHistory.listSkipped().length, 0); // CHANGE
}); // CHANGE
