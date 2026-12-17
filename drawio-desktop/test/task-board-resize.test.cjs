const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { source } = require('./helpers/fixture-source.cjs');
const { loadPlantTilerMxGraph } = require('./helpers/plant-tiler-mxgraph-harness.cjs');

function fixture(t, parent = 'WEEK_WED', user = 'alice', planning = false) {
    const h = loadPlantTilerMxGraph(), { graph, window: w, ui, undoManager: undo } = h;
    t.after(h.close);
    w.Trellis.users = { getCurrentUser: () => ({ id: user, portableIdentityId: user }), getDiagramKey: () => 'doc' };
    ui.currentPage = { getId: () => 'page', root: graph.model.root };
    ui.pages = [ui.currentPage];
    graph.setGridEnabled(false);
    const insert = (container, id, attrs, width, height) => {
        const value = w.mxUtils.createXmlDocument().createElement('object');
        for (const [key, text] of Object.entries(attrs)) value.setAttribute(key, text);
        return graph.insertVertex(container, id, value, 10, 0, width, height);
    };
    const board = insert(null, 'board', { board_key: 'KANBAN_BOARD', board_role: 'main', label: 'Tasks' }, 2200, 760);
    for (const key of ['TODO_STAGED', 'TODO', 'WEEK_WED', 'WEEK_THU', 'WEEK_TUE']) insert(board, key, { lane_key: key, status: key, label: key }, 240, 680);
    const card = insert(graph.model.getCell(parent), 'task', {
        kanban_card: '1', workflow_state: 'TODO', assigned_day: '2026-11-25', start: '2026-11-25', end: '2026-11-25',
        title: 'Water', label: 'Water', schedule_duration_minutes: '60'
    }, 180, 80);
    let planting, later;
    if (planning) {
        const garden = h.moduleCell;
        w.eval(source(path.resolve(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Equipment.js')));
        require('./helpers/native-catalog-fixture.cjs').installNativeCatalogFixture({ window: w }, graph, garden);
        graph.__trellisEquipment.writeTaskTypeRegistry(garden, [{
            id: 'water', name: 'Water', defaultQuantityBasis: 'plants', allowedQuantityBases: ['plants', 'tasks', 'm2'],
            baseHoursPerUnit: { plants: 0.01, tasks: 0.5, m2: 0.25 }, defaultSetupTimeHours: 0.15, defaultCleanupTimeHours: 0.1
        }]);
        graph.__trellisEquipment.writeEquipmentInventory(garden, [{
            id: 'hose', name: 'Hose', status: 'owned', relevantTaskTypes: ['water'], skillLevelRequired: 'none',
            efficiencyEffects: [{ taskTypeId: 'water', multiplier: 0.5 }], setupTimeHours: 0.25
        }]);
        planting = insert(garden, 'planting', { tiler_group: '1', plant_count_actual: '100', linkedTo: 'task' }, 100, 100);
        card.value.setAttribute('linkedTo', planting.id);
        card.value.setAttribute('task_type_id', 'water');
        card.value.setAttribute('schedule_order', '0');
        card.value.setAttribute('schedule_order_day', '2026-11-25');
        later = insert(card.parent, 'later', { kanban_card: '1', workflow_state: 'TODO', assigned_day: '2026-11-25',
            schedule_order: '1', schedule_order_day: '2026-11-25', title: 'Next', schedule_duration_minutes: '30' }, 180, 40);
    }
    w.eval(source(path.resolve(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Task_Manager.js')));
    const manager = graph.__trellisTaskManager, views = manager.views;
    views.patch(board, { task_view_mode: 'WEEK', task_selected_week_start: '2026-11-22' });
    const xml = () => w.mxUtils.getXml(ui.getXmlFileData());
    const duration = () => card.getAttribute('schedule_duration_minutes');
    assert.equal(card.parent.id, 'WEEK_WED');
    undo.clear();
    function drag(index, dx, dy, beforeRelease, cell = card) {
        graph.view.validate();
        const state = graph.view.getState(cell), handler = graph.createHandler(state);
        const x = state.x + state.width * (index === 4 || index === 7 ? 1 : 0.5);
        const y = state.y + state.height * (index === 1 ? 0 : index === 4 ? 0.5 : 1);
        const event = type => {
            const me = new w.mxMouseEvent(new w.MouseEvent(type, { clientX: x + dx, clientY: y + dy }), state);
            me.graphX = x + dx;
            me.graphY = y + dy;
            return me;
        };
        try {
            handler.start(x, y, index);
            handler.mouseMove(graph, event('mousemove'));
            beforeRelease?.(handler);
            handler.mouseUp(graph, event('mouseup'));
        } finally { handler.destroy(); }
        assert.equal(graph.model.updateLevel, 0);
    }
    function change(cell, attrs) {
        const node = cell.value.cloneNode(true);
        for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
        graph.model.setValue(cell, node);
    }
    return { ...h, undo, board, card, views, manager, duration, drag, xml, planting, later, change };
}

test('Week hint previews the snapped booking at zoom, and cancellation leaves no manual rate', t => {
    const { window: w, graph, drag, card, duration, undo } = fixture(t);
    w.mxVertexHandler.prototype.updateHint = function () {
        this.hint = w.document.createElement('div');
        this.hint.textContent = '200 x 140';
    };
    graph.view.setScale(1.5);
    drag(6, 0, 92, handler => {
        assert.equal(handler.hint.querySelector('strong').textContent, '8:00 AM – 9:45 AM');
        assert.equal(handler.hint.lastChild.textContent, '1h 45m');
        assert.equal(duration(), '60');
        handler.reset();
    });
    assert.equal(card.getAttribute('schedule_duration_baseline_json'), undefined);
    assert.equal(undo.history.length, 0);
    drag(4, -30, 0, handler => assert.equal(handler.hint.textContent, '200 x 140'));
    drag(1, 0, 90, handler => assert.equal(handler.hint.lastChild.textContent, '15m'));
    assert.equal(duration(), '15');
    drag(7, -30, 90, handler => assert.equal(handler.hint.lastChild.textContent, '1h'));
    assert.equal(duration(), '60');
});

test('a planting edit scales work once, shifts the next booking and shares one undo with the new count', t => {
    const { planting, change, card, later, drag, duration, undo, manager, xml } = fixture(t, 'WEEK_WED', 'alice', true);
    assert.equal(duration(), '60', 'keep the legacy booking until the quantity changes');
    change(planting, { plant_count_actual: '200' });
    assert.equal(duration(), '135');
    change(planting, { plant_count_actual: '100' });
    assert.equal(duration(), '75');
    drag(6, 0, -20);
    const baseline = card.getAttribute('schedule_duration_baseline_json');
    assert.equal(JSON.parse(baseline).fixed, 15);
    const original = xml();
    undo.clear();
    change(planting, { plant_count_actual: '50' });
    assert.equal(duration(), '45');
    assert.equal(later.getAttribute('schedule_start_minute'), '525');
    assert.equal(undo.history.length, 1);
    undo.undo();
    assert.equal(xml(), original);
    undo.redo();
    change(planting, { plant_count_actual: '200' });
    assert.equal(duration(), '105');
    assert.equal(card.geometry.height, 140);
    assert.equal(card.getAttribute('schedule_duration_baseline_json'), baseline);
    const agenda = manager.fieldScheduleForTasks([card, later]);
    assert.equal(agenda.tasks.get(card).durationMinutes, 105);
    assert.equal(agenda.tasks.get(later).startMinute, 585);
});

test('explicit quantities override planting size and a new tool replaces the manual rate', async t => {
    const { planting, change, card, drag, duration, undo, manager } = fixture(t, 'WEEK_WED', 'alice', true);
    drag(6, 0, 80);
    const baseline = card.getAttribute('schedule_duration_baseline_json');
    await manager.applyTaskPlanningChange(card, { quantityBasis: 'plants', quantityValue: 200 });
    assert.equal(duration(), '225');
    change(planting, { plant_count_actual: '20' });
    assert.equal(duration(), '225');
    undo.clear();
    await manager.applyTaskPlanningChange(card, { equipmentIds: ['hose'] });
    assert.equal(duration(), '90');
    assert.equal(card.getAttribute('schedule_duration_baseline_json'), undefined);
    assert.equal(undo.history.length, 1);
    undo.undo();
    assert.equal(card.getAttribute('schedule_duration_baseline_json'), baseline);
    assert.equal(duration(), '225');
    undo.redo();
    assert.equal(duration(), '90');
});

test('automatic bookings use current estimates, fall back when unavailable and respect per-task quantities', async t => {
    const { planting, change, card, duration, manager, graph, drag } = fixture(t, 'WEEK_WED', 'alice', true);
    const unbooked = card.value.cloneNode(true);
    unbooked.removeAttribute('schedule_duration_minutes');
    graph.model.setValue(card, unbooked);
    assert.equal(duration(), '75');
    await manager.applyTaskPlanningChange(card, { quantityBasis: 'tasks', quantityValue: 1 });
    assert.equal(duration(), '45');
    drag(6, 0, 60);
    change(planting, { plant_count_actual: '1000' });
    assert.equal(duration(), '90');
    change(card, { task_type_id: 'unknown' });
    assert.equal(duration(), '60');
    assert.equal(card.getAttribute('schedule_duration_baseline_json'), undefined);
});

test('saved manual rates survive reload and rescheduling, and stay with their own occurrence', t => {
    const { planting, change, card, drag, xml, graph, window: w, manager } = fixture(t, 'WEEK_WED', 'alice', true);
    drag(6, 0, 80);
    const doc = w.mxUtils.parseXml(xml());
    graph.__trellisLocalView.apply(() => new w.mxCodec(doc).decode(doc.documentElement, graph.model));
    const saved = graph.model.getCell(card.id);
    const baseline = saved.getAttribute('schedule_duration_baseline_json');
    assert.equal(JSON.parse(baseline).minutes, 120);
    graph.moveCells([saved], 0, 0, false, graph.model.getCell('WEEK_TUE'));
    assert.equal(saved.getAttribute('assigned_day'), '2026-11-24');
    change(graph.model.getCell(planting.id), { plant_count_actual: '200' });
    assert.equal(saved.getAttribute('schedule_duration_minutes'), '225');
    const other = graph.model.getCell('later');
    change(other, { linkedTo: planting.id, task_type_id: 'water', schedule_duration_minutes: '120',
        schedule_duration_baseline_json: baseline });
    assert.equal(manager.fieldScheduleForTasks([other]).tasks.get(other).durationMinutes, 135);
});

test('area changes use the planting footprint and a second resize replaces the original rate', t => {
    const { window: w, planting, change, card, drag, duration, graph } = fixture(t, 'WEEK_WED', 'alice', true);
    w.USL.plantingGroup.readPlantingFootprint = source => source.geometry;
    w.USL.plantingGroup.graphUnitsToCm = length => length;
    change(card, { task_quantity_basis: 'm2' });
    assert.equal(duration(), '30');
    drag(6, 0, 40);
    const resize = width => {
        const geometry = planting.geometry.clone();
        geometry.width = width;
        graph.model.setGeometry(planting, geometry);
    };
    resize(200);
    assert.equal(duration(), '105');
    drag(6, 0, -40);
    assert.equal(JSON.parse(card.getAttribute('schedule_duration_baseline_json')).quantity, 2);
    resize(400);
    assert.equal(duration(), '135');
});

test('changed efficiency and complexity invalidate the rate while completed tasks stay fixed', async t => {
    const { planting, change, card, drag, duration, graph, manager, moduleCell } = fixture(t, 'WEEK_WED', 'alice', true);
    await manager.applyTaskPlanningChange(card, { equipmentIds: ['hose'] });
    drag(6, 0, 80);
    assert.equal(duration(), '120');
    const equipment = graph.__trellisEquipment;
    const tools = equipment.readEquipmentInventory(moduleCell);
    tools[0].efficiencyEffects[0].multiplier = 0.75;
    equipment.writeEquipmentInventory(moduleCell, tools);
    assert.equal(duration(), '75');
    assert.equal(card.getAttribute('schedule_duration_baseline_json'), undefined);
    drag(6, 0, 60);
    change(card, { task_complexity: 'simple' });
    assert.equal(duration(), '60');
    assert.equal(card.getAttribute('schedule_duration_baseline_json'), undefined);
    change(card, { workflow_state: 'DONE', completed: '1' });
    change(planting, { plant_count_actual: '400' });
    assert.equal(card.getAttribute('schedule_duration_minutes'), '60');
});

for (const parent of ['WEEK_WED', 'TODO_STAGED', 'TODO']) {
    test('native Week resize uses the displayed lane when stored under ' + parent, t => {
        const { drag, card, duration, undo, xml } = fixture(t, parent);
        const before = xml();
        drag(6, 0, 80);
        assert.equal(duration(), '120');
        assert.equal(card.geometry.height, 160);
        assert.equal(card.value.getAttribute('task_full_card_height'), null);
        assert.equal(undo.history.length, 1);
        undo.undo();
        assert.equal(xml(), before);
        undo.redo();
        assert.equal(duration(), '120');
        drag(6, 0, -80);
        assert.equal(duration(), '60');
    });
}

test('corner width and duration are one edit, side and top handles change just one dimension', async t => {
    const { drag, board, card, duration, undo, xml, graph } = fixture(t, 'TODO_STAGED');
    const original = xml();
    drag(7, -50, 80);
    assert.equal(duration(), '120');
    assert.equal(card.geometry.width, 150);
    assert.equal(undo.history.length, 1);
    await new Promise(resolve => setTimeout(resolve, 25));
    undo.undo();
    assert.equal(xml(), original);
    undo.redo();
    drag(4, -30, 0);
    assert.equal(card.geometry.width, 120);
    assert.equal(duration(), '120');
    drag(1, 0, 80);
    assert.equal(duration(), '60');
    assert.equal(JSON.parse(board.getAttribute('task_day_lane_widths_json')).widths.WEEK_WED, 140);
    assert.equal(undo.history.length, 3);
    const clone = graph.cloneCells([board])[0];
    assert.equal(clone.getAttribute('task_day_lane_widths_json'), board.getAttribute('task_day_lane_widths_json'));
    assert.equal(clone.getAttribute('task_view_mode'), undefined);
});

test('a stale, cancelled, unchanged, pending or locked resize cannot change the schedule', t => {
    const { drag, card, board, undo, views, graph, xml, manager } = fixture(t);
    const original = xml();
    drag(6, 0, 0);
    drag(6, 0, 80, handler => handler.reset());
    drag(6, 0, 80, () => views.patch(board, { task_view_mode: 'FULL' }));
    views.patch(board, { task_view_mode: 'WEEK' });
    graph.__trellisSharing = { isPendingCell: cell => cell === board };
    drag(7, -50, 80);
    delete graph.__trellisSharing;
    const locked = graph.isCellLocked;
    graph.isCellLocked = cell => cell === card;
    graph.resizeCell(card, { ...card.geometry, height: 160 });
    graph.isCellLocked = locked;
    graph.setEnabled(false);
    assert.equal(manager.layout.setLaneVisible(board, 'WEEK_THU', false), false);
    views.patch(board, { task_selected_week_start: '2026-11-29' });
    assert.equal(views.read(board).task_selected_week_start, '2026-11-29');
    assert.equal(xml(), original);
    assert.equal(undo.history.length, 0);
});

test('collaboration deltas transfer shared layout and Undo between two independent task views', t => {
    const { diffObjects, applyChanges } = require('../src/main/trellis-collaboration-protocol.js');
    const a = fixture(t), b = fixture(t, 'WEEK_WED', 'bob');
    const peer = b.graph.model;
    b.views.patch(b.board, { task_view_mode: 'FULL', task_selected_week_start: '2026-11-29' });
    const original = a.xml();
    assert.deepEqual(diffObjects(original, b.xml()).changes, []);
    let submitted = original, received = b.xml();
    function sync() {
        const next = a.xml(), delta = diffObjects(submitted, next);
        assert.ok(delta.changes.length && !delta.changes.some(change => change.key === '*'));
        received = applyChanges(received, delta.changes);
        submitted = next;
        const doc = b.window.mxUtils.parseXml(received);
        b.graph.__trellisLocalView.apply(() => new b.window.mxCodec(doc).decode(doc.documentElement, peer));
        assert.deepEqual(diffObjects(next, b.xml()).changes, []);
    }
    a.drag(7, -50, 80);
    sync();
    const current = () => peer.getCell('task'), board = () => peer.getCell('board');
    assert.equal(current().getAttribute('schedule_duration_minutes'), '120');
    assert.equal(b.views.read(board()).task_view_mode, 'FULL');
    assert.equal(b.views.read(board()).task_selected_week_start, '2026-11-29');
    assert.equal(current().geometry.height, 80);
    a.manager.layout.setLaneVisible(a.board, 'WEEK_THU', false);
    sync();
    b.views.patch(board(), { task_view_mode: 'WEEK', task_selected_week_start: '2026-11-22' });
    assert.equal(current().geometry.width, 150);
    assert.equal(current().geometry.height, 160);
    assert.equal(peer.isVisible(peer.getCell('WEEK_THU')), false);
    a.undo.undo();
    sync();
    assert.equal(peer.isVisible(peer.getCell('WEEK_THU')), true);
    a.undo.undo();
    sync();
    assert.equal(current().geometry.height, 80);
    assert.equal(current().geometry.width, 200);
    a.graph.moveCells([a.card], 0, 0, false, a.graph.model.getCell('WEEK_TUE'));
    sync();
    assert.equal(current().getAttribute('assigned_day'), '2026-11-24');
    assert.equal(current().parent.id, 'WEEK_TUE');
    a.undo.undo();
    sync();
    assert.equal(current().parent.id, 'WEEK_WED');
    assert.deepEqual(diffObjects(original, a.xml()).changes, []);
});

test('a rejected corner edit rolls back both dimensions and keeps the next gesture usable', t => {
    const { graph, card, drag, duration, undo, xml } = fixture(t);
    const before = xml(), model = graph.model, setValue = model.setValue;
    model.setValue = function (cell, value) {
        if (cell === card && value.getAttribute('schedule_duration_minutes') === '120') throw new Error('Rejected duration');
        return setValue.apply(this, arguments);
    };
    try { assert.throws(() => drag(7, -40, 80), /Rejected duration/); }
    finally { model.setValue = setValue; }
    assert.equal(model.updateLevel, 0);
    assert.equal(xml(), before);
    assert.equal(undo.history.length, 0);
    drag(6, 0, 80);
    assert.equal(duration(), '120');
    assert.equal(undo.history.length, 1);
});

test('document sizing takes precedence over old private settings and survives paging and reflow', t => {
    const { graph, window: w, ui, views, board, card, drag, duration, xml, undo } = fixture(t);
    const privateCard = w.TrellisPreferences.install(ui).bucket('task-view', ['board', 'task'], { cell: card, windowLocal: true });
    privateCard.patch({ task_full_card_height: 240 });
    views.patch(board, { task_view_mode: 'FULL' });
    assert.equal(card.geometry.height, 80);
    drag(6, 0, 80);
    assert.equal(card.getAttribute('task_full_card_height'), '160');
    assert.equal(duration(), '60');
    const saved = xml();
    graph.resizeCell(board, { ...board.geometry, height: 200 });
    assert.equal(card.getAttribute('task_full_card_height'), '160');
    undo.undo();
    assert.equal(xml(), saved);
    views.patch(board, { task_view_mode: 'WEEK' });
    assert.equal(card.geometry.height, 80);
    views.patch(board, { task_view_mode: 'FULL' });
    assert.equal(card.geometry.height, 160);
    assert.equal(privateCard.read('task_full_card_height'), 240);
    assert.equal(xml(), saved);
});

test('a module corner resize persists shared minimum dimensions and respects peer margins', t => {
    const { graph, window: w, undo, xml } = fixture(t);
    const node = w.mxUtils.createXmlDocument().createElement('object');
    node.setAttribute('task_module', '1');
    const module = graph.insertVertex(null, 'module', node, 3000, 250, 300, 300);
    let checkedMargins = 0;
    graph.__trellisModules = { enforceModuleExternalMargins(cells) {
        assert.equal(cells[0], module);
        checkedMargins++;
    } };
    const before = xml();
    undo.clear();
    graph.resizeCell(module, { ...module.geometry, width: 420, height: 500 });
    assert.equal(module.geometry.width, 420);
    assert.equal(module.geometry.height, 500);
    assert.ok(checkedMargins > 0);
    assert.match(xml(), /task_module_width="420"/);
    assert.match(xml(), /task_module_height="500"/);
    assert.equal(undo.history.length, 1);
    undo.undo();
    assert.equal(xml(), before);
});
