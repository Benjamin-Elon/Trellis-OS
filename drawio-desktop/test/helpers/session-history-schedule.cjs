/** Real scheduler, Users, graph and signed store. Transport and editing holds are tested independently. */ // NEW
const assert = require('node:assert/strict');
const editor = require('./session-history-fixture.cjs');
const { loadSchedulerHooks, makePlant, makeInputs } = require('./garden-scheduler-harness.cjs');

/** Compare authored properties and ordered children, independent of XML serialization. */
function compare(guard, expected, actual) {
    const left = guard.capture(expected), right = guard.capture(actual);
    assert.equal(left.envelope, right.envelope);
    const keys = new Set([...left.objects.keys(), ...right.objects.keys()]);
    assert.deepEqual([...keys].filter(key => guard.fingerprint(left.objects.get(key)) !== guard.fingerprint(right.objects.get(key))), []);
}

module.exports = async function exercise(t, signedStore, titles, { foldedNeighbor = false, unpublished = false } = {}) { // CHANGE
    const profileReady = require('./fixture-profile.mjs').profileSetup(t, 'signed-schedule'); // NEW
    const h = editor(t), { w, graph, model, ui, undo } = h;
    ui.getXmlFileData = () => new w.mxCodec().encode(model);
    ui.getFileData = () => w.mxUtils.getXml(ui.getXmlFileData());
    for (const name of ['local-view', 'popup', 'settings']) h.load('js/trellis-' + name + '.js');
    for (const name of ['Garden_Task_Manager', 'Garden_Roadmap_Core', 'Garden_Roadmap_Manager', 'Modules_Standalone']) {
        h.load('plugins/garden_planner_plugins/' + name + '.js');
    }
    // The fixture supplies an initialized catalog in place of the garden settings wizard.
    const garden = graph.__trellisModules.createModuleAtPoint({ x: 1000, y: 1000 }, 'garden');
    const bed = graph.insertVertex(garden, 'bed', h.value({ garden_bed: 1, label: 'Bed' }), 200, 200, 85, 110, 'dashed=1;');
    await new Promise(resolve => w.setTimeout(resolve, 80));
    const core = w.TrellisReferenceCore, guard = w.TrellisSessionHistory;
    const catalog = core.putCatalogBatch(core.newStore({}), Object.fromEntries(core.CATALOGS.map(key => [key, { version: 1, items: [] }])));
    garden.value.removeAttribute('trellis_reference_pending');
    garden.setAttribute('trellis_references_json', JSON.stringify(catalog));
    h.load('plugins/garden_planner_plugins/Garden_References.js'); // CHANGE: include native reference pinning and permission checks.
    const actor = h.users.getCurrentUser().id;
    // Seed one unrelated planting as part of the original project, before the local view is applied.
    const neighbor = foldedNeighbor && graph.insertVertex(garden, 'neighbor', h.value({
        tiler_group: 1, plant_abbr: 'RAD', plant_name: 'Radish', spacing_cm: 30, bed_auto_fit: 0,
        trellis_reference_pin: catalog.current, trellis_owner_user_id: actor
    }), 350, 200, 90, 90, 'verticalAlign=top;');
    const f = await signedStore(t, {}, ui.getFileData(), actor); // CHANGE
    garden.setAttribute('trellis_references_json', JSON.stringify(core.registerSnapshot(catalog)));
    h.load('plugins/garden_planner_plugins/Planting_Group.js'); // CHANGE: attach the settings listener after fixture setup, as on opening a configured garden.
    let baseline = (await f.store.snapshot()).xml;
    const action = input => f.store.action(1, actor, input);
    async function save() {
        const xml = ui.getFileData();
        const response = await action({ kind: 'save', baseXml: baseline, xml });
        assert.ok(response.ok, response.reason);
        baseline = (await f.store.snapshot()).xml;
        compare(guard, xml, baseline);
    }
    const checks = [];
    const api = loadSchedulerHooks({ t, graph, globals: { mxCellAttributeChange: w.mxCellAttributeChange, mxGeometry: w.mxGeometry } });
    Object.assign(api.__testWindow.USL, { tiler: w.USL.tiler, tasks: w.USL.tasks });
    const inputs = makeInputs(api, { plant: makePlant(api, { plant_name: 'Basil', abbr: 'BAS', spacing_cm: 30 }) });
    const result = api.computeScheduleResult(inputs);
    if (neighbor) {
        const fold = w.USL.tiler.setPlantingGroupDetail(neighbor, false);
        assert.ok(fold.ok, fold.reason);
        assert.equal(neighbor.getAttribute('lod_collapsed'), '1');
    }
    const creation = await api.prepareBedScheduleCreation(ui, bed, inputs, result);
    const taskTemplate = { version: 2, rules: titles.map((title, index) => ({
        id: 'task' + index, title, startAnchorStage: 'SOW', startOffsetDays: index, endMode: 'fixed_days', durationDays: 0
    })) };
    undo.clear();
    const before = ui.getFileData();
    compare(guard, baseline, before);
    let recorded;
    const observe = () => { recorded = ui.getFileData(); }; // CHANGE: compare full order, geometry and values.
    undo.addListener(w.mxEvent.ADD, observe);
    profileReady(); // NEW
    const group = await api.applyScheduleToGraph(ui, bed, inputs, {
        result, taskTemplate, createTargetCell: creation.createTargetCell, applyCompanionSetDefaults: true
    });
    const tasks = group.getAttribute('linkedTo').split(',').map(id => model.getCell(id));
    undo.removeListener(observe);
    assert.equal(tasks.length, titles.length);
    assert.ok(tasks.every(cell => cell.getAttribute('kanban_card') === '1'));
    const lane = tasks[0].parent;
    assert.ok(tasks.every(card => card.parent === lane));
    // Drain the queued module parenting and ensuing task presentation callbacks.
    for (let turn = 0; turn < 3; turn++) await new Promise(resolve => w.setTimeout(resolve, 0));
    assert.equal(undo.history.length, 1);
    if (!unpublished) await save(); // CHANGE
    const planted = unpublished ? ui.getFileData() : baseline; // CHANGE
    compare(guard, recorded, planted); // NEW: no deferred layout may invalidate the recorded edit.
    compare(guard, planted, ui.getFileData()); // NEW: canonical reads must be idempotent.
    h.managed(async proposal => {
        checks.push(proposal.direction);
        const accepted = guard.capture(baseline).objects;
        const expectedObjects = Object.fromEntries(proposal.keys.map(key => [key, guard.evidence(accepted.get(key), proposal.requirements[key])]));
        return action({ ...proposal, kind: 'history-preflight', evidenceVersion: 2, baseXml: baseline, expectedObjects });
    });
    if (unpublished) { // NEW: use accepted authority and the actual pending native commands.
        const policy = guard.permissionSnapshot(guard.capture(baseline)), edit = undo.history[0]; // NEW
        graph.__trellisSharedPolicy = { ...policy, diagramId: h.users.getDiagramKey(), cells: new Map(Object.entries(policy.cells)) }; // NEW
        graph.__trellisSharing.permissionChanges = () => edit.undone ? [] : edit.changes; // NEW
    } // NEW
    for (const [direction, target] of [['undo', before], ['redo', planted]]) {
        const applied = await undo[direction]();
        const failure = graph.__trellisSessionHistory.diagnostics().firstFailure;
        assert.equal(applied, true, JSON.stringify(failure));
        compare(guard, target, ui.getFileData());
        if (neighbor) assert.equal(model.getCell(neighbor.id).getAttribute('lod_collapsed'), '1');
        if (!unpublished || direction === 'redo') await save(); // CHANGE
    }
    assert.deepEqual(checks, ['undo', 'redo']);
    compare(guard, planted, (await f.create().snapshot()).xml);
};
