const test = require('node:test');
const assert = require('node:assert/strict');
const session = require('./helpers/session-history-fixture.cjs');

function fixture(t) {
    const h = session(t);
    const { w, ui, graph, model, load, undo } = h;
    ui.currentPage = { getId: () => 'diagram' };
    load('js/trellis-local-view.js');
    const view = w.TrellisLocalView.install(ui);
    graph.isTableCell = () => false;
    graph.getCompositeParent = cell => cell;
    graph.getCurrentCellStyle = cell => graph.getCellStyle(cell);
    load('plugins/garden_planner_plugins/Modules_Standalone.js');
    const module = (id, x, parent) => graph.insertVertex(parent, id, h.value({label: id}), x, 100, 200, 150, 'swimlane;module=1');
    const a = module('a', 100), b = module('b', 500);
    const position = cell => graph.view.getState(cell).origin.x;
    undo.clear();
    return { ...h, view, layout: view.moduleLayout, module, a, b, position };
}

test('one private move includes displaced neighbors and leaves graph data and collaboration untouched', t => {
    const { a, b, w, model, graph, ui, undo, managed, position, layout } = fixture(t);
    const child = graph.insertVertex(a, 'child', 'C', 40, 50, 40, 25);
    undo.clear();
    let checks = 0, changes = 0;
    managed(() => { checks++; });
    graph.__trellisSharing.waitForHistorySave = () => { checks++; return Promise.resolve(); };
    model.addListener(w.mxEvent.CHANGE, () => changes++);
    const xml = ui.getFileData(), start = position(child), neighbor = position(b);
    graph.moveCells([a], 250, 0);
    assert.equal(position(a), 350);
    assert.ok(position(b) > neighbor);
    assert.equal(position(child), start + 250);
    assert.equal(undo.history.length, 1);
    assert.equal(ui.getFileData(), xml);
    assert.equal(graph.getExportVariables().__trellisModuleLayout.diagram.length, 2);
    for (let i = 0; i < 3; i++) {
        assert.equal(undo.undo(), true);
        assert.deepEqual([position(a), position(b)], [100, neighbor]);
        assert.equal(undo.redo(), true);
        assert.equal(position(a), 350);
    }
    graph.setSelectionCell(a);
    assert.equal(layout.reset(), true);
    assert.equal(graph.getSelectionCell(), a);
    assert.equal(layout.hasOffsets(), false);
    assert.deepEqual([position(a), position(b)], [100, neighbor]);
    undo.undo();
    assert.equal(position(a), 350);
    assert.ok(position(b) > neighbor);
    assert.equal(changes, 0);
    assert.equal(checks, 0);
    assert.equal(ui.getFileData(), xml);
});

test('layout and checked content entries share one chronological history and redo branch', t => {
    const h = fixture(t);
    const { a, b, graph, position, undo } = h;
    const task = h.create('task', {}, a), neighbor = position(b);
    undo.clear();
    graph.moveCells([a, b], 50, 0);
    h.patch(task, {label: 'Edited'});
    graph.moveCells([b], 50, 0);
    assert.equal(undo.history.length, 3);
    assert.equal(undo.undo(), true);
    assert.deepEqual([position(a), position(b)], [150, neighbor + 50]);
    assert.equal(undo.undo(), true);
    assert.equal(task.getAttribute('label'), 'task');
    undo.undo();
    assert.deepEqual([position(a), position(b)], [100, neighbor]);
    undo.redo(); undo.redo();
    assert.equal(task.getAttribute('label'), 'Edited');
    graph.moveCells([a], 12, 0);
    assert.equal(undo.canRedo(), false);
    assert.equal(position(a), 162);
});

test('offsets are page-local, survive reopening, and compose with refreshed geometry exactly once', t => {
    const { a, graph, w, ui, model, view, position, replaceFile, remote } = fixture(t);
    graph.moveCells([a], 60, 15);
    const key = w.TrellisPreferences.install(ui).bucket('module-layout').key('offsets');
    assert.deepEqual(JSON.parse(w.localStorage.getItem(key)), [['a', 60, 15]]);
    replaceFile();
    assert.equal(position(a), 160);
    function page(id) {
        ui.currentPage = { getId: () => id };
        ui.editor.fireEvent(new w.mxEventObject('pageSelected'));
    }
    page('other');
    assert.equal(position(a), 100);
    page('diagram');
    assert.equal(position(a), 160);
    remote(() => view.apply(() => {
        const geo = a.geometry.clone();
        geo.x = 140;
        model.setGeometry(a, geo);
    }));
    view.restore(); view.restore();
    assert.equal(position(a), 200);
    assert.equal(a.geometry.x, 140);
    graph.foldCells(true, false, [a]);
    graph.moveCells([a], 20, 0);
    graph.foldCells(false, false, [a]);
    assert.equal(position(a), 220);
});

test('a viewer can arrange a module without gaining edit access or inheriting the admin layout', t => {
    const identity = require('./helpers/project-identity-fixture.cjs');
    const { a, graph, ui, users, position, undo } = fixture(t);
    identity.addMember(users, 'Viewer', false);
    graph.moveCells([a], 40, 0);
    assert.equal(position(a), 140);
    assert.equal(identity.signIn(users, 'Viewer').ok, true);
    assert.equal(position(a), 100);
    assert.equal(users.canEditCell(a), false);
    const xml = ui.getFileData();
    assert.equal(graph.isCellMovable(a), true);
    graph.moveCells([a], 20, 0);
    assert.equal(position(a), 120);
    assert.equal(undo.undo(), true);
    assert.equal(position(a), 100);
    assert.equal(undo.redo(), true);
    assert.equal(position(a), 120);
    assert.equal(users.canEditCell(a), false);
    assert.equal(ui.getFileData(), xml);
    assert.equal(identity.signIn(users, 'Alice').ok, true);
    assert.equal(position(a), 140);
    assert.equal(undo.history.length, 0);
});

test('artwork and editable XML preserve their respective positions after a shared resize', t => {
    const { a, graph, model, w, position, ui, undo } = fixture(t);
    graph.moveCells([a], 70, 25);
    const resized = a.geometry.clone();
    resized.width += 25;
    model.setGeometry(a, resized);
    assert.equal(position(a), 170);
    const xml = ui.getFileData(), parsed = w.mxUtils.parseXml(xml);
    const detached = new w.mxCodec(parsed).decode(parsed.documentElement);
    const cell = detached.getCell(a.id);
    assert.equal(cell.geometry.x, 100);
    assert.equal(cell.geometry.width, 225);
    const projection = graph.getExportVariables().__trellisModuleLayout;
    w.TrellisLocalView.applyModuleLayout({ getModel: () => detached }, projection, 'diagram');
    assert.deepEqual([cell.geometry.x, cell.geometry.y, cell.geometry.width], [170, 125, 225]);
    assert.equal(ui.getFileData(), xml);
    assert.equal(undo.undo(), true);
    assert.equal(a.geometry.width, 200);
    assert.equal(position(a), 170);
    assert.equal(undo.undo(), true);
    assert.equal(position(a), 100);
});

test('nested moves remain authored and removed modules cannot be restored by private history', t => {
    const { a, b, module, ui, graph, model, remote, undo } = fixture(t);
    const nested = module('nested', 10, a);
    const before = ui.getFileData();
    graph.moveCells([nested], 5, 0);
    assert.notEqual(ui.getFileData(), before);
    graph.moveCells([b], 20, 0);
    remote(() => model.remove(b));
    const after = ui.getFileData();
    assert.equal(undo.undo(), false);
    assert.equal(model.getCell('b'), undefined);
    assert.equal(ui.getFileData(), after);
});
