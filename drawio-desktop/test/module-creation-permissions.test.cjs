const identityFixture = require('./helpers/project-identity-fixture.cjs'); // CHANGE: select authenticated identities in permission fixtures.
/** Real mxGraph factories, user guards and sharing orchestration; only IPC timing is controlled. */ // CHANGE
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'); // CHANGE
const { webcrypto } = require('node:crypto'); // CHANGE
const webapp = path.resolve(__dirname, '../drawio/src/main/webapp'); // CHANGE
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); }; // CHANGE
async function fixture(t, quietClock) { // CHANGE
    const profileReady = require('./helpers/fixture-profile.mjs').profileSetup(t, 'module-creation'); // NEW
    const h = require('./helpers/object-details-harness.cjs')(t), w = h.w, { graph, ui } = h, load = name => w.eval(require('./helpers/fixture-source.cjs').source(path.join(webapp, name))); // CHANGE
    ui.actions.addAction = () => ({}); ui.editor.setStatus = () => {}; ui.hideDialog = () => {}; ui.alert = () => {}; ui.watchFile = async () => {}; // CHANGE
    ui.editor.setGraphXml = node => graph.model.setRoot(new w.mxCodec(node.ownerDocument).decode(node).getRoot()); // CHANGE: production Users wraps the editor decode boundary during file loads.
    Object.defineProperty(w, 'crypto', { value: webcrypto }); // CHANGE
    for (const name of ['js/trellis-reference-core.js', 'js/trellis-object-transactions.js', 'js/trellis-edit-context.js', 'js/trellis-sync-contract.js', 'js/trellis-incoming-changes.js', 'js/trellis-background-saving.js', 'js/trellis-editing-holds.js', 'plugins/garden_planner_plugins/Trellis_Users.js']) load(name); // CHANGE
    identityFixture.register(w.Trellis.users, w, graph); // CHANGE
    if (quietClock) { const create = w.TrellisBackgroundSaving.create; w.TrellisBackgroundSaving = { ...w.TrellisBackgroundSaving, create(options) { const controller = create({ ...options, ...quietClock.options }); quietClock.activity = () => controller.activity(); return controller; } }; } // CHANGE: control only quiet waits; native model/selection/permission events remain real.
    const users = w.Trellis.users; assert.equal(identityFixture.seedProject(users, 'Admin').ok, true); const diagramId = users.getDiagramKey({ create: true }); // CHANGE: persist the document identity before taking the accepted fixture snapshot.
    const { applyChanges } = await import('../src/main/trellis-collaboration-protocol.js'); // CHANGE: reconstruct native protocol-5 object transactions in the IPC fixture.
    const { inspectDiagram } = await import('../src/main/trellis-share-protocol.js'), { permissionSnapshot } = await import('../src/main/trellis-permission-policy.js'); // CHANGE
    let acceptedXml = ui.getFileData(), revision = 1, activityRevision = 0, onActivity, onStatus, gate = null, pendingSave = null, failure = false, published = [], saveState = 'saved'; const held = new Map(), errors = [], replies = [], activityCalls = [], recoveryCalls = []; // CHANGE: observe the real factory's activity and complete recovery snapshots.
    w.addEventListener('error', event => errors.push(event.error?.stack || event.message)); // CHANGE
    const file = { data: acceptedXml, fileObject: { path: 'C:/test/private.drawio' }, modified: false, isModified() { return this.modified; }, setModified(value) { this.modified = value; }, clearAutosave() {}, contentChanged() {}, saveDraft() {}, fileSaved(_data, _descriptor, done) { done(); }, save() { throw new Error('Managed creation must not use a native fallback save.'); } }; // CHANGE
    ui.getCurrentFile = () => file; ui.setFileData = xml => { const document = w.mxUtils.parseXml(xml); ui.editor.setGraphXml(document.documentElement); }; // CHANGE
    w.electron = { request(_input, done) { done({ mtimeMs: 1 }); } }; // CHANGE
    const info = { managed: true, protocolVersion: 6, shareId: 'private', diagramId, diagramPath: file.fileObject.path }; // CHANGE
    const activity = extra => ({ sessionId: 'local', actorUserId: users.getCurrentUser()?.id, observationRevision: ++activityRevision, holds: [...held.values()], presence: [], reservations: [], pendingChanges: published.length ? [{ sessionId: 'local', userId: users.getCurrentUser()?.id, online: true, saveState, targets: published }] : [], ...extra }); // CHANGE
    const policy = () => { const snapshot = permissionSnapshot(inspectDiagram(acceptedXml)); return { store: snapshot.store, cells: Object.values(snapshot.cells), teams: {} }; }; // CHANGE
    const contentState = () => ({ ...activity(), policyRevision: revision, policy: policy(), hash: 'accepted-' + revision }); // CHANGE
    const bridge = w.trellisShare = { // CHANGE
        async setContext() {}, async getStatus() { return { canvases: [{ ...info, state: 'upToDate' }] }; }, async getSyncthingShareInfo() { return info; }, onStatus(fn) { onStatus = fn; }, onActivity(fn) { onActivity = fn; }, // CHANGE
        async importHistory() { return { entries: [] }; }, async recoveryAction(input) { recoveryCalls.push(input); return { ok: true, drafts: [] }; }, async saveRecoveryCopy() { return { recoveryPath: 'private recovery' }; }, // CHANGE
        async activityAction(input) { activityCalls.push(input); if (input.kind === 'claim') for (const key of input.targets || []) held.set(key, { key, claimId: key, sessionId: 'local', expiresAt: Date.now() + 30000 }); if (input.kind === 'release') for (const key of input.targets || [...held.keys()]) held.delete(key); if (input.kind === 'publish') { published = input.pending; saveState = input.saveState; } return { ok: true, collaboration: activity() }; }, // CHANGE
        async collaborationAction(input) { // CHANGE
            if (input.kind === 'save') { // CHANGE
                if (failure) throw new Error('Temporary save failure'); acceptedXml = input.transaction ? applyChanges(acceptedXml, input.transaction.changes) : input.xml; revision++; const response = { ok: true, xml: acceptedXml, collaboration: contentState() }; replies.push(response); // CHANGE
                if (gate) { pendingSave = response; await gate.promise; } return response; // CHANGE
            } // CHANGE
            return { ok: true, xml: acceptedXml, groups: [], collaboration: contentState() }; // CHANGE
        } // CHANGE
    }; // CHANGE
    load('plugins/garden_planner_plugins/Trellis_Syncthing.js'); await settle(); // CHANGE
    for (const name of ['Garden_Roadmap_Core.js', 'Garden_Roadmap_Manager.js', 'Garden_Task_Manager.js', 'Modules_Standalone.js']) load('plugins/garden_planner_plugins/' + name); // CHANGE
    assert.equal(identityFixture.signIn(users, 'Admin').ok, true); await settle(); assert.equal(users.isAdmin(), true); // CHANGE: authenticate against the opened file, rather than the fixture's pre-file bootstrap context.
    graph.model.addListener(w.mxEvent.CHANGE, (_sender, event) => { const edit = event.getProperty('edit'); if (!edit?.__trellisUsersRejected && !graph.__trellisSharingApplying) file.modified = true; }); // CHANGE
    const save = () => new Promise((resolve, reject) => file.save(false, resolve, error => reject(new Error(error?.message || String(error))))); // CHANGE
    profileReady(); // NEW
    return { ...h, users, file, bridge, errors, replies, activityCalls, recoveryCalls, held, save, settle, key: cell => JSON.stringify([ui.currentPage?.getId?.() || '', String(cell.id)]), badges: () => [...w.document.querySelectorAll('[data-object-key]')].map(node => ({ key: node.dataset.objectKey, text: node.textContent })), observe(extra) { onActivity({ ...info, collaboration: activity(extra) }); }, create: (type, point = { x: 1000, y: 1000 }) => graph.__trellisModules.createModuleAtPoint(point, type), heartbeat() { onActivity({ ...info, collaboration: activity() }); }, status(state) { onStatus([{ ...info, state: 'upToDate', collaboration: state }]); }, blockSave() { let release; gate = { promise: new Promise(resolve => { release = resolve; }) }; return () => { release(); gate = null; }; }, getPendingSave: () => pendingSave, failSave(value) { failure = value; }, policy }; // CHANGE
} // CHANGE
test('a linked garden move and its history never request editor holds or publish changes', async t => {
    const h = await fixture(t);
    const garden = h.create('garden');
    await settle(); await h.save(); await settle();
    const { graph, undo, ui } = h;
    const roots = graph.__trellisModules.clusters.getCluster(garden).roots;
    assert.ok(roots.length >= 3);
    const xml = ui.getFileData(), calls = h.activityCalls.length, saves = h.replies.length;
    const badges = h.badges(), holds = [...h.held.keys()];
    const x = graph.view.getState(garden).origin.x;
    undo.clear();
    graph.moveCells(roots, 80, 20);
    await settle();
    assert.equal(undo.history.length, 1);
    assert.equal(graph.view.getState(garden).origin.x, x + 80);
    undo.undo(); await settle();
    assert.equal(graph.view.getState(garden).origin.x, x);
    undo.redo(); await settle();
    assert.equal(graph.view.getState(garden).origin.x, x + 80);
    assert.equal(ui.getFileData(), xml);
    assert.equal(h.file.isModified(), false);
    assert.equal(h.replies.length, saves);
    assert.deepEqual(h.activityCalls.slice(calls).filter(call => call.kind === 'claim'), []);
    assert.deepEqual([...h.held.keys()], holds);
    assert.deepEqual(h.badges(), badges);
    assert.deepEqual(h.errors, []);
});

/** Exercise the real occupancy button and the native planting/task transaction against the same unpublished garden. */ // NEW
test('schedule from an unpublished bed and garden without a project save', async t => { // NEW
    const h = await fixture(t, { options: { now: () => 0 } }), { graph, ui, w, users } = h; // CHANGE: keep autosave in its quiet period even on slow runners.
    const garden = h.create('garden'); await settle(); graph.setExtendParents(false); // NEW
    function insert(attrs) { // NEW
        const value = w.mxUtils.createXmlDocument().createElement('object'); // NEW
        for (const [key, text] of Object.entries(attrs)) value.setAttribute(key, text); // NEW
        return graph.insertVertex(garden, null, value, 200, 200, 100, 200, ''); // NEW
    } // NEW
    for (const name of ['Bed_Succession_Navigator', 'Garden_Scheduler_Canvas']) w.eval(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins', name + '.js'), 'utf8')); // NEW
    const canvas = w.TrellisSchedulerCanvas.install(ui), bed = insert({ garden_bed: '1', label: 'Bed 1' }); await settle(); // NEW
    graph.setSelectionCell(bed); canvas.show(bed, { year: 2026 }); // NEW
    const button = () => [...graph.container.querySelectorAll('button')].find(item => item.textContent === 'Schedule Planting'); // NEW
    assert.equal(button().disabled, false, button().title); // NEW
    assert.equal(users.canCreatePlanting(garden), true); assert.equal(users.canManagePlanting(bed), false); // NEW
    h.undo.clear(); const model = graph.model; let group; // NEW
    model.beginUpdate(); // NEW
    try { // NEW
        group = insert({ tiler_group: '1', trellis_owner_user_id: users.getCurrentUser().id, plant_name: 'Radish', sow_date: '2026-08-27', harvest_end: '2026-10-18' }); // NEW
        w.USL.tasks.applySchedulerTaskReplacement({ mode: 'replace', targetGroupId: group.id, tasks: [{ title: 'Sow Radish', startISO: '2026-08-27', endISO: '2026-09-01', scheduler_task_key: 'sow::0' }] }, { insideUpdate: true }); // NEW
    } finally { model.endUpdate(); } // NEW
    await settle(); assert.equal(model.getCell(group.id), group); assert.equal(h.replies.length, 0); // NEW
    const taskId = group.getAttribute('linkedTo'); assert.equal(model.getCell(taskId)?.getAttribute('start'), '2026-08-27'); // NEW
    h.undo.undo(); await settle(); assert.equal(model.getCell(group.id), undefined); assert.equal(model.getCell(taskId), undefined); // NEW
    h.undo.redo(); await settle(); assert.equal(model.getCell(group.id), group); assert.ok(model.getCell(taskId)); // NEW
    h.failSave(true); await assert.rejects(h.save(), /Temporary save failure/); assert.equal(users.getBedSchedulingDecision(bed).allowed, true); // NEW
    h.failSave(false); const release = h.blockSave(), saving = h.save(); await settle(); // NEW
    try { const decision = users.getBedSchedulingDecision(bed); assert.equal(decision.allowed, true, decision.reason); } finally { release(); } // NEW
    await saving; await settle(); assert.equal(users.getBedSchedulingDecision(bed).allowed, true); // NEW
    const second = insert({ garden_bed: '1', label: 'Bed 2' }); await settle(); // NEW
    assert.equal(users.getBedSchedulingDecision(second).allowed, true); graph.removeCells([second]); await settle(); // NEW
    assert.equal(users.getBedSchedulingDecision(second).allowed, false); assert.deepEqual(h.errors, []); // NEW
}); // NEW
/** Scheduling commands must retain real native creation proof through Undo, failed saves and delayed acceptance. */ // CHANGE
for (const role of ['Admin', 'Coordinator']) test(role + ' can reschedule an unpublished planting through save retries', async t => { // CHANGE
    const h = await fixture(t); let garden = h.create('garden'); await settle(); await h.save(); // CHANGE: the parent authority is accepted; only the planting under test remains unpublished.
    if (role === 'Coordinator') { // CHANGE
        const user = identityFixture.addMember(h.users, role, false).user; // CHANGE
        await settle(); await h.save(); // CHANGE: scope grants resolve recipients from accepted project membership.
        const grant = h.users.setScopeGrant(garden, { userId: user.id, preset: 'coordinator' }); assert.equal(grant.ok, true, grant.reason); await settle(); await h.save(); // CHANGE
        await h.users.clearSession(); assert.equal(identityFixture.signIn(h.users, role).ok, true); await settle(); // CHANGE
        garden = h.graph.model.getCell(garden.id); assert.ok(garden, 'account changes may reload the accepted model; use its canonical garden'); // CHANGE
    } // CHANGE
    const initialSaves = h.replies.length, value = h.w.mxUtils.createXmlDocument().createElement('object'); // CHANGE
    assert.equal(h.users.canCreatePlanting(garden), true, h.users.getPermissionDecision('createPlanting', garden).reason); // CHANGE
    for (const [key, text] of Object.entries({ tiler_group: '1', trellis_owner_user_id: h.users.getCurrentUser().id, plant_name: 'Radish', sow_date: '2026-08-27', harvest_end: '2026-10-18' })) value.setAttribute(key, text); // CHANGE: match the planting factory's owned initialization.
    h.graph.setExtendParents(false); // CHANGE: keep incidental container sizing outside the scheduling transaction.
    h.undo.clear(); const group = h.graph.insertVertex(garden, null, value, 100, 100, 120, 100, 'tiler_group=1;'); await settle(); // CHANGE
    assert.equal(h.graph.model.getCell(group.id), group, 'the native creation must be accepted: ' + h.w.document.querySelector('.trellis-users-rejected-edit-popover')?.textContent); // CHANGE
    assert.equal(h.users.canManagePlanting(group), true, h.users.getPermissionDecision('managePlanting', group).reason); assert.equal(h.users.getPermissionDecision('managePlanting', group).allowed, true); // CHANGE
    assert.equal(h.graph.__trellisSharedPolicy.cells.has(h.key(group)), false, 'the planting must still be absent from accepted policy'); // CHANGE
    h.undo.undo(); await settle(); assert.equal(h.graph.model.getCell(group.id), undefined); // CHANGE
    assert.equal(h.users.canManagePlanting(group), false, 'an undone insertion cannot authorize scheduling'); // CHANGE
    h.undo.redo(); await settle(); assert.equal(h.users.canManagePlanting(group), true); // CHANGE
    const model = h.graph.model; model.beginUpdate(); // CHANGE
    try { // CHANGE
        model.execute(new h.w.mxCellAttributeChange(group, 'sow_date', '2026-08-30')); // CHANGE
        if (role === 'Admin') h.w.USL.tasks.applySchedulerTaskReplacement({ mode: 'replace', targetGroupId: group.id, tasks: [{ title: 'Sow Radish', startISO: '2026-08-30', endISO: '2026-09-06', scheduler_task_key: 'sow::0' }] }, { insideUpdate: true }); // CHANGE: include the production task manager in the administrator lifecycle; gardener dialog submission is covered separately.
    } finally { model.endUpdate(); } await settle(); // CHANGE
    const taskIds = String(group.getAttribute('linkedTo') || '').split(',').filter(Boolean); assert.equal(taskIds.length, role === 'Admin' ? 1 : 0); // CHANGE
    if (role === 'Admin') assert.equal(h.graph.model.getCell(taskIds[0]).getAttribute('start'), '2026-08-30'); // CHANGE
    assert.equal(group.getAttribute('sow_date'), '2026-08-30', h.w.document.querySelector('.trellis-users-rejected-edit-popover')?.textContent); // CHANGE
    assert.equal(h.replies.length, initialSaves, 'scheduling must not force an intervening project save'); // CHANGE
    h.failSave(true); await assert.rejects(h.save(), /Temporary save failure/); assert.equal(h.users.canManagePlanting(group), true); // CHANGE
    h.failSave(false); const release = h.blockSave(), pending = h.save(); await settle(); assert.ok(h.getPendingSave()); // CHANGE
    model.execute(new h.w.mxCellAttributeChange(group, 'harvest_end', '2026-10-20')); await settle(); // CHANGE
    assert.equal(h.users.canManagePlanting(group), true, 'later scheduling edits remain authorized while the captured save is outstanding'); // CHANGE
    release(); await pending; await settle(); await h.save(); // CHANGE
    const document = h.w.mxUtils.parseXml(h.file.data), decoded = new h.w.mxCodec(document).decode(document.documentElement); // CHANGE
    assert.equal(decoded.getCell(group.id).getAttribute('sow_date'), '2026-08-30'); assert.equal(decoded.getCell(group.id).getAttribute('harvest_end'), '2026-10-20'); // CHANGE
    if (role === 'Admin') assert.equal(decoded.getCell(taskIds[0]).getAttribute('start'), '2026-08-30'); // CHANGE
    assert.equal(h.users.canManagePlanting(group), true); assert.deepEqual(h.errors, []); // CHANGE
}); // CHANGE

test('automatic project setup and role reconciliation preserve the admin card without membership review', async t => { // CHANGE
    const h = await fixture(t), { graph, users, w } = h, admin = users.getCurrentUser(); // CHANGE
    const garden = graph.__trellisEditContext.scope('generated-content', () => graph.__trellisModules.createModuleAtPoint({ x: 30, y: 40 }, 'garden', { starterAdminId: admin.id })); // CHANGE
    await settle(); assert.ok(garden && graph.model.getCell(garden.id) === garden); // CHANGE
    const preview = () => w.document.querySelector('[data-trellis-membership-preview]'), role = users._test.getUserGardenRoleCard(admin.id, garden)?.cell; // CHANGE
    assert.equal(preview(), null); assert.ok(role); assert.equal(role.getAttribute(users.attrs.roleUser), admin.id); assert.equal(users.canEditCell(garden), true); // CHANGE
    await h.save(); await settle(); // CHANGE: ordinary grant reconciliation runs after the new project has its accepted creation policy.
    const granted = users.setScopeGrant(garden, { userId: admin.id, preset: 'coordinator' }); assert.equal(granted.ok, true, granted.reason); // CHANGE
    users._test.ensureGardenRoleCardsForUser(admin.id); await settle(); assert.equal(preview(), null); assert.equal(users._test.getUserGardenRoleCard(admin.id, garden)?.cell, role); // CHANGE
    await h.save(); assert.equal(preview(), null); assert.equal(users._test.getUserGardenRoleCard(admin.id, garden)?.cell, role); assert.deepEqual(h.errors, []); // CHANGE
}); // CHANGE

test('task badge rendering keeps new caches out of XML and preserves legacy cell data', async t => { // CHANGE
    const h = await fixture(t), graph = h.graph, model = graph.getModel(); // CHANGE
    const create = id => { const value = h.w.mxUtils.createXmlDocument().createElement('object'); for (const [key, text] of Object.entries({ kanban_card: '1', title: id, workflow_state: 'TODO' })) value.setAttribute(key, text); return graph.insertVertex(graph.getDefaultParent(), id, value, 20, 30, 160, 60); }; // CHANGE
    const fresh = create('fresh-badge'), legacy = create('legacy-badge'); // CHANGE
    Object.defineProperty(legacy, '__trellisTaskBadgeSignature', { value: 'Saved legacy data', writable: true, configurable: true, enumerable: true }); graph.__trellisLocalView.apply(() => legacy.value.setAttribute('__trellisTaskBadgeSignature', 'Authored custom data')); // CHANGE: accepted fixture data enters the authored boundary. // CHANGE
    for (const card of [fresh, legacy]) assert.equal(h.w.Trellis.taskCommands.commitCardPatch(card, { card_note: 'New note' }, { reflow: false }), true); // CHANGE
    const document = h.w.mxUtils.parseXml(h.ui.getFileData()), objects = Array.from(document.getElementsByTagName('object')), object = id => objects.find(node => node.getAttribute('id') === id); // CHANGE
    assert.equal(object(fresh.id).getElementsByTagName('mxCell')[0].hasAttribute('__trellisTaskBadgeSignature'), false, 'new rendering caches must stay outside native XML'); // CHANGE
    assert.equal(object(legacy.id).getElementsByTagName('mxCell')[0].getAttribute('__trellisTaskBadgeSignature'), 'Saved legacy data', 'rendering must not rewrite older serialized properties'); // CHANGE
    const restored = new h.w.mxCodec(document).decode(document.documentElement).getCell(legacy.id); // CHANGE
    assert.equal(restored.value.getAttribute('__trellisTaskBadgeSignature'), 'Authored custom data'); assert.ok(object(legacy.id).getAttribute('label').includes('New note')); // CHANGE: rendered labels are derived; authored card values need not contain presentation. // CHANGE
}); // CHANGE

test('all module factories retain admin authorization across pending edits and an older save response', async t => { // CHANGE
    const h = await fixture(t), existing = []; // CHANGE
    for (const type of ['regular', 'team', 'task', 'roadmap', 'garden']) { // CHANGE
        const bounds = h.graph.__trellisLocalView.canonical(() => new Map(existing.map(cell => [cell.id, h.w.mxUtils.getXml(new h.w.mxCodec().encode(cell.geometry))]))), cell = h.create(type); assert.ok(cell && h.graph.model.getCell(cell.id) === cell, type); await settle(); // CHANGE
        h.graph.__trellisLocalView.canonical(() => { for (const peer of existing) assert.equal(h.w.mxUtils.getXml(new h.w.mxCodec().encode(peer.geometry)), bounds.get(peer.id), 'creation cannot rearrange authored module geometry'); }); existing.push(...h.graph.getModel().getChildren(h.graph.getDefaultParent()).filter(item => !existing.includes(item))); // CHANGE
        assert.equal(h.users.canEditCell(cell), true, 'an unsaved module remains editable'); // CHANGE
    } // CHANGE
    const release = h.blockSave(), saved = h.save(); await settle(); assert.ok(h.getPendingSave()); h.heartbeat(); // CHANGE
    const newer = h.create('regular', { x: 1000, y: 1000 }); await settle(); assert.ok(newer); assert.ok(h.w.Trellis.sharing.permissionChanges().some(change => (change.cell || change.child) === newer), 'the pending save must retain later creation proof'); release(); await saved; await settle(); // CHANGE
    assert.ok(h.graph.__trellisSharedPolicy.cells.has(JSON.stringify(['', existing[0].id]))); assert.equal(h.users.canEditCell(existing[0]), true); assert.equal(h.users.canEditCell(newer), true); // CHANGE
    assert.ok(h.graph.__trellisSharedPolicy.cells.has(JSON.stringify(['', newer.id])) || h.w.Trellis.sharing.permissionChanges().some(change => (change.cell || change.child) === newer), 'later creation is either covered by a follow-up save policy or still has pending proof'); // CHANGE
    await h.save(); assert.equal(h.users.canEditCell(newer), true); assert.equal(h.w.Trellis.sharing.permissionChanges().length, 0); assert.deepEqual(h.errors, []); // CHANGE
}); // CHANGE
test('selection and label completion keep automatic saves behind the shared quiet period, and manual Save bypasses it', async t => { // CHANGE
    let now = 0, sequence = 0; const waits = new Map(), clock = { options: { now: () => now, setTimeout(fn, delay) { waits.set(++sequence, { fn, at: now + delay }); return sequence; }, clearTimeout(id) { waits.delete(id); } } }; // CHANGE
    const advance = async duration => { now += duration; for (const [id, timer] of [...waits]) if (timer.at <= now) { waits.delete(id); timer.fn(); } await settle(); }; // CHANGE
    const h = await fixture(t, clock), first = h.create('regular'); await settle(); h.graph.fireEvent(new h.w.mxEventObject('editingStarted')); h.graph.fireEvent(new h.w.mxEventObject('editingStopped')); h.graph.clearSelection(); await settle(); // CHANGE
    assert.equal(h.replies.length, 0, 'selection handoff must not save immediately'); await advance(19999); assert.equal(h.replies.length, 0); clock.activity(); await advance(19999); assert.equal(h.replies.length, 0, 'typing postpones a queued selection save'); // CHANGE
    h.graph.setSelectionCell(first); await advance(1); assert.equal(h.replies.length, 1, 'save begins at twenty seconds after activity'); // CHANGE
    const second = h.create('team'); await settle(); h.graph.clearSelection(); await settle(); assert.equal(h.replies.length, 1); await h.save(); assert.equal(h.replies.length, 2, 'manual Save flushes the automatic batch'); assert.equal(h.users.canEditCell(second), true); assert.deepEqual(h.errors, []); // CHANGE
}); // CHANGE
test('failed saves retain creation proof and successful retries install accepted policy', async t => { // CHANGE
    const h = await fixture(t), cell = h.create('team'); await settle(); h.failSave(true); await assert.rejects(h.save(), /Temporary save failure/); assert.equal(h.users.canEditCell(cell), true); assert.ok(h.w.Trellis.sharing.permissionChanges().length); // CHANGE
    h.failSave(false); await h.save(); assert.equal(h.users.canEditCell(cell), true); assert.equal(h.w.Trellis.sharing.permissionChanges().length, 0); // CHANGE
}); // CHANGE
test('disposing a text-only editor against a clean graph releases its hold without saving', async t => { // CHANGE
    const h = await fixture(t), cell = h.create('regular'); await settle(); await h.save(); h.graph.clearSelection(); await settle(); const saved = h.replies.length; // CHANGE
    const editor = h.w.Trellis.sharing.registerEditor({ kind: 'planting', targets: [JSON.stringify(['', cell.id])], capture: () => ({ text: 'Unapplied private text' }), save: () => false, discard() {} }); await editor.acquire(); editor.dispose(true); await settle(); // CHANGE
    assert.equal(h.file.isModified(), false); assert.equal(h.replies.length, saved, 'private draft disposal must not schedule a graph save'); assert.deepEqual(h.errors, []); // CHANGE
}); // CHANGE
test('Undo removes pending creations and Redo restores their authorization before publication', async t => { // CHANGE
    const h = await fixture(t), cell = h.create('regular'); await settle(); const id = cell.id; assert.equal(h.users.canEditCell(cell), true); // CHANGE
    h.undo.undo(); await settle(); assert.equal(h.graph.model.getCell(id), undefined); assert.equal(h.w.Trellis.sharing.permissionChanges().some(change => change.child === cell), false); // CHANGE
    h.undo.redo(); await settle(); assert.equal(h.graph.model.getCell(id), cell); assert.equal(h.users.canEditCell(cell), true); await h.save(); assert.equal(h.users.canEditCell(cell), true); // CHANGE
}); // CHANGE
test('non-admin creation uses prior parent authority and cannot acquire a protected existing module', async t => { // CHANGE
    const h = await fixture(t), old = h.create('team', { x: 0, y: 0 }); await settle(); await h.save(); const editor = identityFixture.addMember(h.users, 'Editor', false).user; await settle(); await h.save(); // CHANGE
    await h.users.clearSession(); assert.equal((await identityFixture.signIn(h.users, 'Editor')).ok, true); await settle(); assert.equal(h.users.canEditCell(old), false); const previous = JSON.stringify(old.geometry); // CHANGE
    const created = h.create('regular', { x: 0, y: 0 }); await settle(); assert.ok(created); assert.equal(h.users.canEditCell(created), true); assert.equal(JSON.stringify(old.geometry), previous); // CHANGE
    const value = old.value.cloneNode(true); value.setAttribute('trellis_owner_user_id', editor.id); value.setAttribute('label', 'Unauthorized takeover'); h.graph.model.setValue(old, value); await settle(); // CHANGE
    assert.notEqual(old.getAttribute('trellis_owner_user_id'), editor.id); assert.notEqual(old.getAttribute('label'), 'Unauthorized takeover'); assert.equal(h.users.canEditCell(created), true); // CHANGE
}); // CHANGE
test('starter propagates the rollback reason while manual creation retains its own refusal UI', async t => {
    const h = await fixture(t), { graph, users } = h;
    const before = h.ui.getFileData(), admin = users.getCurrentUser();
    const original = graph.__trellisRoadmapManager.runModelCommand;
    graph.__trellisRoadmapManager.runModelCommand = (run, options) => {
        const reason = 'The project is read-only during a coordinator change.';
        options.onRejected({ __trellisUsersRejectedReason: reason });
        throw new Error(reason);
    };
    try {
        assert.throws(() => graph.__trellisModules.createModuleAtPoint({ x: 30, y: 40 }, 'garden', { starterAdminId: admin.id }), /read-only during a coordinator change/);
        assert.equal(h.create('garden'), null);
        assert.equal(h.ui.getFileData(), before);
    } finally { graph.__trellisRoadmapManager.runModelCommand = original; }
});

test('rejected creation rolls back complete starter content and leaves valid native notifications', async t => { // CHANGE
    const h = await fixture(t); await h.users.clearSession(); await settle(); const before = h.ui.getFileData(), root = h.graph.getDefaultParent(), count = h.graph.model.getChildCount(root); // CHANGE
    assert.equal(h.create('garden'), null, 'refused UI creation returns no module without a second uncaught error'); await settle(); // CHANGE
    assert.equal(h.graph.model.getChildCount(root), count); assert.equal(h.ui.getFileData(), before); assert.deepEqual(h.errors, []); // CHANGE
}); // CHANGE

test('a non-admin creates a configured garden in a shared project without changing the project city', async t => {
    const h = await fixture(t), {w, graph, ui, users} = h;
    for (const script of ['js/trellis-spatial.js', 'js/trellis-project-location.js', 'js/trellis-location-editor.js',
        'js/trellis-garden-picker.js', 'js/trellis-settings.js', 'plugins/garden_planner_plugins/Garden_References.js',
        'plugins/garden_planner_plugins/Planting_Group.js'])
        w.eval(fs.readFileSync(path.join(webapp,script),'utf8'));
    const L = w.TrellisProjectLocation, C = w.TrellisReferenceCore;
    const snapshot = {schema:{Cities:{pk:['city_id'], foreignKeys:[],
        columns:['city_id','city_name','latitude','longitude'].map((name,i) =>
            ({name, type:['INTEGER','TEXT','REAL','REAL'][i], notnull:0, dflt_value:null, pk:i ? 0 : 1}))}},
        tables:{Cities:[{city_id:1, city_name:'Langley', latitude:49, longitude:-122}]}};
    w.trellisReferenceDatabase = {request:async method => method === 'defaults' ? {snapshot} : {}};
    L.write(ui, L.capture(1, C.capture(snapshot)));
    await settle(); await h.save();
    const editor = identityFixture.addMember(users,'Editor',false).user;
    await settle(); await h.save();
    await users.clearSession();
    assert.equal((await identityFixture.signIn(users,'Editor')).ok,true);
    await settle();
    const original = JSON.stringify(L.read(ui));
    let panel, close;
    ui.showDialog = (node, width, height, modal, closable, done) => {
        panel = node; close = done;
        w.document.body.appendChild(node);
    };
    ui.hideDialog = () => { panel.remove(); close(); };
    ui.handleError = err => h.errors.push(err.message);
    graph.__trellisSettings.createGarden({x:100,y:150});
    await settle();
    assert.ok(panel, h.errors.join(' '));
    panel.querySelector('[data-setup-next]').click();
    [...panel.querySelectorAll('button')].find(b => b.textContent === 'Create Garden').click();
    await settle();
    assert.equal(panel.isConnected,false,panel.querySelector('.trellis-settings-error').textContent || h.errors.join(' '));
    const garden = graph.getSelectionCell();
    assert.equal(garden.getAttribute('trellis_owner_user_id'),editor.id);
    assert.equal(garden.getAttribute('trellis_reference_pending'),'0');
    assert.ok(graph.__trellisReferences.owner(garden));
    await h.save(); await settle();
    const saved = w.mxUtils.parseXml(h.file.data);
    for (const id of [garden.id, ...['trellis_team_module_id','trellis_task_module_id','roadmap_module_id'].map(key => garden.getAttribute(key))])
        assert.equal(saved.querySelector('[id="' + id + '"]').getAttribute('trellis_owner_user_id'),editor.id);
    assert.equal(JSON.stringify(L.read(ui)),original);
    assert.deepEqual(h.errors,[]);
});

test('map placement keeps the anchor and the whole garden together through history and persistence', async t => {
    const h = await fixture(t), {w, graph, undo} = h;
    for (const name of ['trellis-spatial', 'trellis-project-location']) w.eval(fs.readFileSync(path.join(webapp,'js',name+'.js'),'utf8'));
    const key = w.TrellisSpatial.key, details = w.TrellisProjectLocation.GARDEN;
    const location = { [key]: JSON.stringify({v:1,lat:42,lng:-73,bearing:15}), [details]: JSON.stringify({useProject:false,approximate:false,local:false,address:null}) };
    const create = values => graph.__trellisModules.createModuleAtPoint({x:100,y:100}, 'garden', {location:values});
    const before = h.ui.getFileData();
    assert.throws(()=>create({...location,[key]:'{}'}),/valid garden location/);
    assert.equal(h.ui.getFileData(),before);
    undo.clear();
    const garden = create(location);
    await settle();
    const ids = [garden.id, ...['trellis_team_module_id','trellis_task_module_id','roadmap_module_id'].map(attr=>garden.getAttribute(attr))];
    assert.equal(new Set(ids).size,4);
    assert.ok(ids.every(id=>graph.model.getCell(id)));
    const edit = undo.history.find(item=>item.__trellisGardenCreation);
    edit.undo(); await settle();
    assert.ok(ids.every(id=>!graph.model.getCell(id)));
    edit.redo(); await settle();
    assert.ok(ids.every(id=>graph.model.getCell(id)));
    await h.save(); await settle();
    const saved = w.mxUtils.parseXml(h.file.data);
    const restored = new w.mxCodec(saved).decode(saved.documentElement).getCell(garden.id);
    assert.equal(restored.getAttribute(key),location[key]);
    assert.equal(restored.getAttribute(details),location[details]);
    assert.deepEqual(h.errors,[]);
});

test('real garden creation publishes one summary, claims only the garden, and saves every generated object without draft writes', async t => { // NEW
    const h = await fixture(t); h.activityCalls.length = 0; const edits = []; // NEW
    h.graph.model.addListener(h.w.mxEvent.CHANGE, (_sender, event) => edits.push(event.getProperty('edit'))); // NEW
    const garden = h.create('garden'); // NEW
    assert.deepEqual(h.badges().map(badge => badge.key), [h.key(garden)], 'synchronous pending rendering is already grouped'); // NEW
    await settle(); // NEW
    assert.deepEqual([...new Set(h.activityCalls.filter(call => call.kind === 'claim').flatMap(call => Array.from(call.targets)))], [h.key(garden)]); // NEW
    assert.deepEqual(h.badges().map(badge => badge.key), [h.key(garden)]); // NEW
    assert.ok(h.badges().every(badge => !badge.text.includes('editing'))); // NEW
    assert.deepEqual(Array.from(h.activityCalls.filter(call => call.kind === 'publish').at(-1).pending), [h.key(garden)]); // NEW
    const creation = edits.find(edit => edit.__trellisGardenCreation), descriptor = creation.__trellisGardenCreation; // NEW
    assert.ok(descriptor.cells.some(cell => cell.getAttribute('roadmap_type') === 'board')); // NEW
    assert.ok(descriptor.cells.some(cell => /role_name=1/.test(cell.style || ''))); // NEW
    assert.equal(Object.prototype.propertyIsEnumerable.call(creation, '__trellisGardenCreation'), false); // NEW
    for (const change of creation.changes.filter(change => !change.__trellisUsersActorStamp && (change.cell || change.child)?.id !== garden.id)) assert.notEqual(h.graph.__trellisEditContext.kindOf(change), 'manual'); // NEW
    assert.equal(h.file.__trellisCheckpoint, undefined); assert.deepEqual(h.recoveryCalls, []); // CHANGE
    await h.save(); const saved = h.replies.at(-1).xml; // CHANGE
    for (const cell of descriptor.cells) assert.ok(saved.includes('id="' + cell.id + '"'), 'save includes ' + cell.id); // CHANGE
    assert.ok(!saved.includes('__trellisGardenCreation')); // CHANGE
    assert.deepEqual(h.errors, []); // NEW
}); // NEW

test('real manual edits leave the initial summary per object, and Undo restores untouched visibility', async t => { // NEW
    const h = await fixture(t), garden = h.create('garden'); await settle(); // NEW
    const team = h.graph.model.getCell(garden.getAttribute('trellis_team_module_id')); // NEW
    const section = h.graph.model.getChildren(team).find(cell => cell.getAttribute('trellis_team_unassigned') !== '1'); // NEW
    h.undo.clear(); h.graph.labelChanged(section, 'My team'); await settle(); // NEW
    assert.ok(h.badges().some(badge => badge.key === h.key(section) && badge.text.includes('editing'))); // NEW
    assert.deepEqual(h.badges().map(badge => badge.key).sort(), [h.key(garden), h.key(section)].sort()); // NEW
    h.undo.undo(); await settle(); // NEW
    assert.deepEqual(h.badges().map(badge => badge.key), [h.key(garden)]); // NEW
    assert.ok(h.badges().every(badge => !badge.text.includes('editing'))); // NEW
    h.undo.redo(); await settle(); assert.ok(h.badges().some(badge => badge.key === h.key(section) && badge.text.includes('editing'))); // NEW
}); // NEW

test('creation failure exposes per-object errors, successful save retires aggregation, and reopening does not infer groups', async t => { // NEW
    const h = await fixture(t), garden = h.create('garden'); await settle(); // NEW
    h.failSave(true); await assert.rejects(h.save(), /Temporary save failure/); await settle(); // NEW
    assert.ok(h.badges().filter(badge => badge.text.includes('save failed')).length > 1); // NEW
    assert.ok(h.activityCalls.filter(call => call.kind === 'publish').at(-1).pending.length > 1); // NEW
    h.failSave(false); const action = h.bridge.collaborationAction; // NEW
    h.bridge.collaborationAction = input => input.kind === 'save' ? Promise.resolve({ ok: false, code: 'CONFLICT', reason: 'Test conflict', review: { groups: [] } }) : action(input); // NEW
    await assert.rejects(h.save(), /Test conflict/); await settle(); // NEW
    assert.ok(h.badges().filter(badge => badge.text.includes('conflict')).length > 1); // NEW
    h.bridge.collaborationAction = action; await h.save(); await settle(); // NEW
    assert.equal(h.badges().length, 0, 'saved startup content does not reveal an untouched initial hold'); // NEW
    const task = h.graph.model.getCell(garden.getAttribute('trellis_task_module_id')); // NEW
    h.graph.__trellisEditContext.scope('generated-content', () => { const value = task.value.cloneNode(true); value.setAttribute('label', 'Later automatic update'); h.graph.model.setValue(task, value); }); await settle(); // NEW
    assert.ok(h.badges().some(badge => badge.key === h.key(task) && badge.text.includes('changed'))); // NEW
    await h.save(); h.ui.editor.fireEvent(new h.w.mxEventObject('fileLoaded')); await settle(); // NEW
    h.observe({ holds: [{ key: h.key(garden), sessionId: 'local', name: 'Admin', claimId: 'reopened', expiresAt: Date.now() + 30000 }] }); // NEW
    assert.ok(h.badges().some(badge => badge.key === h.key(garden) && badge.text.includes('editing')), 'XML markers alone cannot reconstruct session suppression'); // NEW
}); // NEW

test('an older save cannot retire a newer garden summary or clear newer generated content', async t => { // NEW
    let timerId = 0; const quietWaits = new Map(), clock = { options: { now: () => 0, setTimeout(fn, delay) { quietWaits.set(++timerId, { fn, delay }); return timerId; }, clearTimeout(id) { quietWaits.delete(id); } } }; // CHANGE: hold only the autosave quiet clock while ordering two manual saves.
    const h = await fixture(t, clock), first = h.create('garden'); await settle(); // CHANGE
    const release = h.blockSave(), saved = h.save(); await settle(); // NEW
    const second = h.create('garden', { x: 6000, y: 6000 }); await settle(); // NEW
    const task = h.graph.model.getCell(first.getAttribute('trellis_task_module_id')); // NEW
    h.graph.__trellisEditContext.scope('generated-content', () => { const value = task.value.cloneNode(true); value.setAttribute('label', 'Generated after capture'); h.graph.model.setValue(task, value); }); await settle(); // NEW
    release(); await saved; await settle(); // NEW
    assert.equal(h.file.isModified(), true); // NEW
    assert.ok(h.badges().some(badge => badge.key === h.key(second) && badge.text.includes('pending project save'))); // NEW
    assert.ok(h.badges().some(badge => badge.key === h.key(task) && badge.text.includes('pending project save'))); // NEW
    const pending = Array.from(h.activityCalls.filter(call => call.kind === 'publish').at(-1).pending); // NEW
    assert.ok(pending.includes(h.key(second))); assert.ok(pending.includes(h.key(task))); // NEW
    const secondTeam = h.graph.model.getCell(second.getAttribute('trellis_team_module_id')); assert.ok(!pending.includes(h.key(secondTeam))); // NEW
    await h.save(); await settle(); assert.equal(h.file.isModified(), false); assert.equal(h.graph.model.getCell(task.id).getAttribute('label'), 'Generated after capture'); assert.ok(h.graph.model.getCell(second.id)); // CHANGE: the later save must persist both edits after the older response.
}); // NEW

test('creation Undo/Redo, peer activity and requested handoffs preserve their distinct visibility', async t => { // NEW
    const h = await fixture(t), garden = h.create('garden'); await settle(); // NEW
    h.undo.undo(); await settle(); assert.equal(h.badges().length, 0); // NEW
    h.undo.redo(); await settle(); assert.deepEqual(h.badges().map(badge => badge.key), [h.key(garden)]); // NEW
    const team = h.graph.model.getCell(garden.getAttribute('trellis_team_module_id')); // NEW
    h.observe({ holds: [...h.held.values(), { key: h.key(team), sessionId: 'peer', name: 'Peer', claimId: 'peer-team', expiresAt: Date.now() + 30000 }] }); // NEW
    assert.ok(h.badges().some(badge => badge.key === h.key(team) && badge.text.includes('Peer · editing'))); // NEW
    h.observe({ holds: [...h.held.values()].map(hold => ({ ...hold, requested: true, name: 'Admin' })) }); // NEW
    assert.ok(h.badges().some(badge => badge.key === h.key(garden) && badge.text.includes('Admin · editing'))); // NEW
}); // NEW

test('automatically seeded garden creation has a summary without manual holds', async t => { // NEW
    const h = await fixture(t); h.activityCalls.length = 0; // NEW
    const garden = h.graph.__trellisEditContext.scope('generated-content', () => h.create('garden')); await settle(); // NEW
    assert.equal(h.activityCalls.some(call => call.kind === 'claim'), false); // NEW
    assert.deepEqual(h.badges().map(badge => badge.key), [h.key(garden)]); // NEW
}); // NEW

test('creation visibility cannot cross an author switch on the same open diagram', async t => { // NEW
    const h = await fixture(t), garden = h.create('garden'); await settle(); await h.save(); // NEW
    assert.equal(identityFixture.addMember(h.users, 'Next admin', true).ok, true); await h.save(); // NEW
    await h.users.clearSession(); assert.equal((await identityFixture.signIn(h.users, 'Next admin')).ok, true); await settle(); // NEW
    h.observe({ holds: [{ key: h.key(garden), sessionId: 'local', name: 'Next admin', claimId: 'next-author', expiresAt: Date.now() + 30000 }] }); // NEW
    assert.ok(h.badges().some(badge => badge.key === h.key(garden) && badge.text.includes('Next admin · editing'))); // NEW
}); // NEW

test('a creation accepted while locally undone stays saved when redone after completion', async t => { // NEW
    const h = await fixture(t), garden = h.create('garden'); await settle(); // NEW
    const creation = h.undo.history.find(edit => edit.__trellisGardenCreation), task = h.graph.model.getCell(garden.getAttribute('trellis_task_module_id')); // NEW
    const release = h.blockSave(), saved = h.save(); await settle(); creation.undo(); await settle(); // NEW
    release(); await saved; await settle(); creation.redo(); await settle(); // NEW
    h.graph.__trellisEditContext.scope('generated-content', () => { const value = task.value.cloneNode(true); value.setAttribute('label', 'After accepted creation'); h.graph.model.setValue(task, value); }); await settle(); // NEW
    assert.ok(h.badges().some(badge => badge.key === h.key(task) && badge.text.includes('pending project save'))); // NEW
}); // NEW

test('completed selected objects release after persistence while clean panels remain open', async t => { // CHANGE
    const h = await fixture(t), cell = h.create('regular'); await settle(); await h.save(); // CHANGE
    const editor = h.w.Trellis.sharing.registerEditor({ kind: 'planting', targets: [h.key(cell)], capture: () => ({ text: 'view' }), save: () => true, restore() {}, discard() {} }); // CHANGE
    await editor.acquire(); h.graph.setSelectionCell(cell); const value = cell.value.cloneNode(true); value.setAttribute('label', 'Completed edit'); h.graph.model.setValue(cell, value); await settle(); // CHANGE
    void editor.complete(); await h.save(); await settle(); // CHANGE
    assert.equal(h.graph.getSelectionCell(), cell); assert.equal(editor.active(), true); assert.equal(h.held.has(h.key(cell)), false); // CHANGE
}); // CHANGE

test('newer editing during an older save retains its hold and failed persistence remains retryable', async t => { // CHANGE
    const h = await fixture(t), cell = h.create('regular'); await settle(); await h.save(); // CHANGE
    const editor = h.w.Trellis.sharing.registerEditor({ kind: 'planting', targets: [h.key(cell)], capture: () => ({ text: 'draft' }), save: () => true, restore() {}, discard() {} }); // CHANGE
    await editor.acquire(); const value = cell.value.cloneNode(true); value.setAttribute('label', 'First edit'); h.graph.model.setValue(cell, value); await settle(); // CHANGE
    void editor.complete(); const releaseSave = h.blockSave(), saving = h.save(); await settle(); await editor.acquire(); releaseSave(); await saving; await settle(); // CHANGE
    assert.equal(h.held.has(h.key(cell)), true, 'an older save cannot release the resumed editor'); // CHANGE
    const next = cell.value.cloneNode(true); next.setAttribute('label', 'Later edit'); h.graph.model.setValue(cell, next); await settle(); h.failSave(true); void editor.complete(); await assert.rejects(h.save(), /Temporary save failure/); assert.equal(h.held.has(h.key(cell)), true); // CHANGE
    h.failSave(false); await h.save(); await settle(); assert.equal(h.held.has(h.key(cell)), false, JSON.stringify({ holds: h.w.Trellis.sharing.automationHolds(), modified: h.file.isModified(), editorDirty: editor.dirty(), calls: h.activityCalls.slice(-8) })); // CHANGE
}); // CHANGE

/** Deferred initialization belongs to its original model, page, author and exact module. */ // CHANGE
for (const stale of ['none', 'undo', 'document', 'page', 'actor', 'deleted']) test('deferred task initialization rejects stale ' + stale + ' ownership', async t => { // CHANGE
    const h = await fixture(t), model = h.graph.model; let task; // CHANGE: load an empty task module so the deferred initialization assertions cannot pass on an already-created board.
    model.beginUpdate(); try { task = h.create('regular'); const value = task.value.cloneNode(true); value.setAttribute('task_module', '1'); model.setValue(task, value); } finally { model.endUpdate(); } await settle(); // CHANGE
    assert.equal((model.getChildren(task) || []).some(cell => !!cell.getAttribute('board_key')), false); // CHANGE
    const timers = [], schedule = h.w.setTimeout; h.w.setTimeout = (callback, delay, ...args) => delay === 0 ? timers.push(() => callback(...args)) : schedule(callback, delay, ...args); // CHANGE
    h.graph.fireEvent(new h.w.mxEventObject('usl:taskModuleReady', 'taskModule', task, 'createMainBoard', true)); h.w.setTimeout = schedule; assert.ok(timers.length); // CHANGE
    if (stale === 'undo') h.undo.undo(); // CHANGE
    if (stale === 'document') { // CHANGE: replace the current file before decoding, then deliver the editor's file-load event.
        const replacement = { ...h.file, fileObject: { path: 'C:/test/replacement.drawio' }, data: '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>', modified: false }; // CHANGE
        h.ui.getCurrentFile = () => replacement; h.bridge.getSyncthingShareInfo = async () => ({ managed: false }); h.ui.setFileData(replacement.data); h.ui.editor.fireEvent(new h.w.mxEventObject('fileLoaded')); await settle(); assert.equal(h.graph.model.contains(task), false, 'the file-load boundary must actually replace the original model'); // CHANGE
    } // CHANGE
    if (stale === 'page') h.ui.currentPage = {}; // CHANGE
    if (stale === 'actor') h.users.clearSession(); // CHANGE
    if (stale === 'deleted') h.graph.model.remove(task); // CHANGE
    const before = h.ui.getFileData(); for (const callback of timers) callback(); await settle(); // CHANGE
    if (stale === 'none') assert.ok(h.graph.model.getChildren(task).some(cell => !!cell.getAttribute('board_key')), 'initialization finishes without another click or save'); // CHANGE
    else assert.equal(h.ui.getFileData(), before, 'an obsolete callback cannot change the replacement view'); // CHANGE
    assert.deepEqual(h.errors, []); // CHANGE
}); // CHANGE

/** Hold arrival cannot reclassify generated board work or absorb unrelated manual edits. */ // CHANGE
for (const denied of [false, true]) test('task initialization joins a delayed ' + (denied ? 'denied' : 'accepted') + ' creation claim', async t => { // CHANGE
    const h = await fixture(t), unrelated = h.create('regular'); await settle(); await h.save(); // CHANGE
    const request = h.bridge.activityAction; let release; const blocked = new Promise(resolve => { release = resolve; }); // CHANGE
    h.bridge.activityAction = async input => { if (input.kind === 'claim') { await blocked; if (denied) return { ok: false, reason: 'Controlled claim denial' }; } return request(input); }; // CHANGE
    const garden = h.create('garden'); await settle(); const task = h.graph.model.getCell(garden.getAttribute('trellis_task_module_id')); // CHANGE
    assert.ok(h.graph.model.getChildren(task).some(cell => !!cell.getAttribute('board_key')), 'board finishes while the creation claim is pending'); // CHANGE
    const before = unrelated.value.cloneNode(true).outerHTML; h.graph.labelChanged(unrelated, 'Unrelated manual edit'); await settle(); assert.equal(unrelated.value.outerHTML, before, 'pending generation does not authorize unrelated manual edits'); // CHANGE
    release(); await h.w.Trellis.sharing.whenEditingReady(); await settle(); // CHANGE
    assert.equal(h.graph.model.getCell(garden.id) === garden, !denied); assert.equal(h.graph.model.getCell(task.id) === task, !denied); // CHANGE
    if (!denied) { await h.save(); h.undo.undo(); h.undo.redo(); assert.equal(h.graph.model.getCell(task.id), task); } // CHANGE
    assert.deepEqual(h.errors, []); // CHANGE
}); // CHANGE

test('task transactions inherit generated provenance and preserve an explicit manual override', async t => { // CHANGE
    const h = await fixture(t), task = h.create('task'); await settle(); await h.save(); // CHANGE
    const source = fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Garden_Task_Manager.js'), 'utf8'), start = source.indexOf('    function createTaskTransactionRunner('), end = source.indexOf('    const taskTransactions =', start); // CHANGE
    const create = new h.w.Function('graph', 'ui', source.slice(start, end) + '; return createTaskTransactionRunner;')(h.graph, h.ui), runner = create({ model: h.graph.model }), context = h.graph.__trellisEditContext, changes = []; // CHANGE
    h.graph.model.addListener(h.w.mxEvent.CHANGE, (_sender, event) => changes.push(...event.getProperty('edit').changes.filter(change => change.constructor.name === 'mxStyleChange'))); // CHANGE
    const change = suffix => h.graph.model.setStyle(task, task.style + ';fixture=' + suffix); // CHANGE
    context.scope('generated-content', () => runner.runModelUpdate(() => change('inherited'))); // CHANGE
    context.scope('generated-content', () => runner.runModelUpdate({ kind: 'manual' }, () => change('explicit'))); // CHANGE
    runner.runModelUpdate(() => change('default')); // CHANGE
    assert.deepEqual(changes.map(change => context.kindOf(change)), ['generated-content', 'manual', 'manual']); assert.deepEqual(h.errors, []); // CHANGE
}); // CHANGE

test('new connector initialization retains prior absence across attribution and terminal changes', async t => { // CHANGE
    const h = await fixture(t), garden = h.create('garden'); await settle(); await h.save(); // CHANGE
    const left = h.graph.insertVertex(garden, null, 'Left', 10, 10, 20, 20), right = h.graph.insertVertex(garden, null, 'Right', 100, 10, 20, 20); await settle(); await h.save(); // CHANGE
    const edge = h.graph.__trellisEditContext.apply({ cells: [garden] }, () => { const edge = new h.w.mxCell('Private endpoint connector', new h.w.mxGeometry()); edge.id = 'new-edge'; edge.setEdge(true); h.users.stampCreatedOwner(edge); edge.setTerminal(left, true); edge.setTerminal(right, false); h.graph.addCell(edge, garden); h.graph.model.setStyle(edge, 'edgeStyle=orthogonalEdgeStyle;'); return edge; }); // CHANGE
    await settle(); assert.equal(h.graph.model.getCell(edge.id), edge); assert.equal(edge.source, left); assert.equal(edge.target, right); await h.save(); assert.deepEqual(h.errors, []); // CHANGE
}); // CHANGE

for (const stale of ['undo', 'document', 'actor']) test('late creation claim cannot revive work after ' + stale, async t => { // CHANGE
    const h = await fixture(t), initial = h.ui.getFileData(), request = h.bridge.activityAction; let release; const pending = new Promise(resolve => { release = resolve; }); // CHANGE
    h.bridge.activityAction = async input => { if (input.kind === 'claim') await pending; return request(input); }; // CHANGE
    const garden = h.create('garden'); await settle(); // CHANGE
    if (stale === 'undo') h.undo.undo(); if (stale === 'document') h.ui.setFileData(initial); if (stale === 'actor') h.users.clearSession(); await settle(); // CHANGE
    const before = h.ui.getFileData(); release(); await settle(); await settle(); // CHANGE
    assert.equal(h.ui.getFileData(), before, 'late activity cannot change the current document or author'); // CHANGE
    if (stale !== 'actor') assert.equal(h.graph.model.getCell(garden.id), undefined); assert.deepEqual(h.errors, []); // CHANGE
}); // CHANGE

test('field task batches use one native commit, retain receipts across Undo and compensate failed commands', async t => { // CHANGE
    const h = await fixture(t), taskModule = h.create('task'); await settle(); const { board } = h.graph.__trellisTaskManager.ensureMainBoardInTaskModule(taskModule); await settle(); await h.save(); // CHANGE
    const task = h.graph.__trellisTaskManager.createRoadmapTaskInBoard(board, { title: 'Field update', startISO: '2026-10-01', endISO: '2026-10-01', workflowState: 'TODO', assigneeRoleIds: [] }); await settle(); await h.save(); // CHANGE
    const source = fs.readFileSync(path.join(webapp, 'js/trellis-field-runtime.js'), 'utf8'), start = source.indexOf('        function editMetadata('), end = source.indexOf('        /** Clone identity', start); // CHANGE
    const edit = new h.w.Function('ui', 'graph', 'model', 'let applying = false;' + source.slice(start, end) + '; return editMetadata;')(h.ui, h.graph, h.graph.model); h.undo.clear(); // CHANGE
    edit(() => h.w.Trellis.taskCommands.commitCardPatch(task, { workflow_state: 'DONE', completed: '2026-09-30' }, { reflow: true }), true); // CHANGE
    assert.equal(task.getAttribute('workflow_state'), 'DONE'); assert.equal(h.undo.history.length, 1); // CHANGE
    edit(() => h.graph.model.execute(new h.w.mxCellAttributeChange(h.graph.getDefaultParent(), 'trellis_field_acknowledgments_json', '["receipt"]'))); // CHANGE
    h.undo.undo(); assert.equal(task.getAttribute('workflow_state'), 'TODO'); assert.equal(h.graph.getDefaultParent().getAttribute('trellis_field_acknowledgments_json'), '["receipt"]'); assert.equal(h.undo.canRedo(), true); h.undo.redo(); assert.equal(task.getAttribute('workflow_state'), 'DONE'); // CHANGE
    assert.throws(() => edit(() => { h.w.Trellis.taskCommands.commitCardPatch(task, { card_note: 'Must roll back' }, { reflow: false }); throw new Error('Controlled command failure'); }, true), /Controlled command failure/); // CHANGE
    assert.notEqual(task.getAttribute('card_note'), 'Must roll back'); assert.equal(h.graph.__trellisFieldMetadataChange, false); assert.equal(h.graph.model.updateLevel, 0); assert.deepEqual(h.errors, []); // CHANGE
}); // CHANGE
