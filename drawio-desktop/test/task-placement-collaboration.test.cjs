const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { source } = require('./helpers/fixture-source.cjs');
const { loadPlantTilerMxGraph } = require('./helpers/plant-tiler-mxgraph-harness.cjs');
const { diffObjects, applyChanges } = require('../src/main/trellis-collaboration-protocol.js');

const webapp = path.resolve(__dirname, '../drawio/src/main/webapp');
// Use draw.io's actual manager. Plain mxGraph doesn't run stack layout on BEFORE_UNDO.
const initLayout = source(path.join(webapp, 'js/grapheditor/Graph.js'))
    .match(/^Graph\.prototype\.initLayoutManager = (function\(\)[\s\S]*?^\});/m)[1];
const taskManager = source(path.join(webapp, 'plugins/garden_planner_plugins/Garden_Task_Manager.js'));
const stack = 'swimlane;startSize=40;childLayout=stackLayout;stackBorder=20;stackSpacing=20;resizeParent=0;horizontalStack=0;';
const id = key => JSON.parse(key)[1];
const taskIds = keys => keys.map(id).filter(key => key.startsWith('task-')).sort();

async function fixture(t, mode, count = 5, saved) {
    const h = loadPlantTilerMxGraph(), { graph, window: w, ui, undoManager } = h;
    t.after(() => h.close());
    const model = graph.model;
    graph.getCompositeParent = cell => cell;
    ui.handleError = error => { throw error; };
    const value = attrs => {
        const node = w.mxUtils.createXmlDocument().createElement('object');
        for (const [name, text] of Object.entries(attrs)) node.setAttribute(name, text);
        return node;
    };
    if (saved) {
        const doc = w.mxUtils.parseXml(saved);
        new w.mxCodec(doc).decode(doc.documentElement, model);
    } else {
        const board = graph.insertVertex(null, 'board', value({ board_key: 'KANBAN_BOARD', label: 'Tasks' }),
            0, 0, 2200, 760, 'swimlane;startSize=28;');
        for (const key of ['TODO_STAGED', 'TODO', 'DOING', 'DONE', 'WEEK_MON', 'WEEK_TUE']) {
            graph.insertVertex(board, key, value({ lane_key: key, status: key, label: key }), 10, 28, 220,
                key === 'TODO_STAGED' ? Math.max(680, 60 + count * 100) : 680, key.startsWith('WEEK_') ? 'swimlane;' : stack);
        }
        for (let i = 0; i < count; i++) {
            graph.insertVertex(model.getCell('TODO_STAGED'), 'task-' + i, value({
                kanban_card: 1, title: 'Task ' + i, label: 'Task ' + i, workflow_state: 'STAGED', manual_staged: 1
            }), 20, 60 + i * 100, 180, 80, 'rounded=1;');
        }
    }
    w.eval('(' + initLayout + ')').call(graph);
    w.TrellisLocalView.install(ui);
    w.eval(taskManager);
    const xml = ui.getFileData = () => w.mxUtils.getXml(ui.getXmlFileData());
    const turn = () => new Promise(resolve => w.setTimeout(resolve, 15));
    const cell = key => model.getCell(key);
    const views = graph.__trellisTaskManager.views;
    views.patch(cell('board'), { task_view_mode: mode });
    await turn();
    const edits = [];
    model.addListener(w.mxEvent.CHANGE, (_, event) => {
        if (!graph.__trellisLocalViewChanging) edits.push(event.getProperty('edit'));
    });
    async function move(indices, lane, dy = 0) {
        const before = xml(), expected = indices.map(i => 'task-' + i).sort();
        undoManager.clear();
        edits.length = 0;
        graph.moveCells(expected.map(cell), 290, dy, false, cell(lane));
        await turn();
        assert.equal(undoManager.history.length, 1);
        const touched = new Set();
        for (const edit of edits) for (const change of edit.changes) {
            const target = change.cell || change.child;
            if (target) touched.add(target.id);
        }
        assert.deepEqual([...touched].sort(), expected, 'native edit and pending badge targets');
        const after = xml(), delta = diffObjects(before, after);
        assert.deepEqual(taskIds(delta.changes.map(change => change.key)), expected, 'saved task changes');
        assert.deepEqual(taskIds(delta.targets), expected, 'collaboration holds');
        assert.equal(diffObjects(applyChanges(before, delta.changes), after).changes.length, 0);
        return { before, after, delta };
    }
    return { ...h, cell, move, xml, views, value, turn };
}

for (const mode of ['FULL', 'WEEK']) {
    test(mode + ' drop closes the gap without editing or claiming siblings', async t => {
        const { graph, cell, move, xml, undoManager, views } = await fixture(t, mode);
        const destination = mode === 'FULL' ? 'TODO' : 'WEEK_MON';
        assert.equal(graph.layoutManager.getLayout(cell('TODO_STAGED')), null);
        graph.__trellisSharing = { automationHolds: () => [{ key: JSON.stringify(['', 'task-2']), local: false }] };
        const { before, after, delta } = await move([1], destination);
        assert.deepEqual(delta.changes.map(change => id(change.key)), ['task-1']);
        assert.equal(cell('task-1').parent.id, destination);
        assert.deepEqual([0, 2, 3, 4].map(i => cell('task-' + i).geometry.y), [60, 160, 260, 360]);
        const peer = before.replace('title="Task 2"', 'title="Peer edit"');
        assert.match(applyChanges(peer, delta.changes), /title="Peer edit"/);
        undoManager.undo();
        assert.equal(xml(), before);
        undoManager.redo();
        assert.equal(xml(), after);
        views.patch(cell('board'), { task_view_mode: mode === 'FULL' ? 'WEEK' : 'FULL' });
        assert.equal(xml(), after);
        const reopened = await fixture(t, mode, 0, after);
        assert.equal(reopened.cell('task-1').parent.id, destination);
        assert.deepEqual(diffObjects(after, reopened.xml()).changes, []);
    });

    test(mode + ' first, last and multiple cards in a paged list leave untouched tasks clean', async t => {
        const { move } = await fixture(t, mode, 12);
        await move([0, 11], mode === 'FULL' ? 'TODO' : 'WEEK_MON');
        await move([3], mode === 'FULL' ? 'DOING' : 'WEEK_TUE');
    });
}

test('Full workflow moves reuse free space and preserve other stacks', async t => {
    const { graph, move, cell } = await fixture(t, 'FULL');
    await move([0, 1, 2], 'TODO');
    await move([1], 'DOING');
    await move([1], 'DONE');
    await move([3], 'TODO');
    const unrelated = graph.insertVertex(null, 'other', 'Other', 0, 0, 220, 680, stack);
    assert.ok(graph.layoutManager.getLayout(unrelated));
    assert.equal(cell('task-2').geometry.y, 160);
});

test('a growing destination lane does not claim existing tasks', async t => {
    const { move } = await fixture(t, 'FULL', 10);
    await move([0, 1, 2, 3, 4, 5], 'TODO');
    const { before, after, delta } = await move([6], 'TODO');
    const lane = delta.changes.find(change => id(change.key) === 'TODO');
    assert.ok(lane);
    // A resize on its own and a real container move still protect descendants.
    const resized = applyChanges(before, [lane]);
    assert.ok(taskIds(diffObjects(before, resized).targets).includes('task-0'));
    const moved = applyChanges(before, delta.changes.map(change => change === lane ?
        { ...lane, xml: lane.xml.replace(/ x="[0-9]+"/, ' x="9999"') } : change));
    assert.ok(taskIds(diffObjects(before, moved).targets).includes('task-0'));
    assert.deepEqual(taskIds(diffObjects(after, before).targets), ['task-6']);
});

test('deliberate weekday reorder retains shared order without editing staged tasks', async t => {
    const { graph, cell, xml, move, turn, undoManager } = await fixture(t, 'WEEK');
    await move([0, 1, 2], 'WEEK_MON');
    const before = xml();
    undoManager.clear();
    graph.moveCells([cell('task-2')], 0, -240, false, null);
    await turn();
    assert.equal(cell('task-2').getAttribute('schedule_order'), '0');
    assert.equal(cell('task-0').getAttribute('schedule_order'), '1');
    assert.equal(cell('task-1').getAttribute('schedule_order'), '2');
    assert.deepEqual(taskIds(diffObjects(before, xml()).targets), ['task-0', 'task-1', 'task-2']);
    assert.equal(undoManager.history.length, 1);
    undoManager.undo();
    assert.deepEqual(diffObjects(before, xml()).changes, []);
});

test('new cards cannot displace a saved neighbor, even when inserted first', async t => {
    const { graph, cell, value, xml, move, turn } = await fixture(t, 'FULL');
    await move([1], 'TODO');
    const before = xml();
    const card = graph.insertVertex(cell('TODO_STAGED'), 'task-new', value({
        kanban_card: 1, label: 'A', title: 'A', workflow_state: 'STAGED', manual_staged: 1
    }), 20, 215, 180, 80, 'rounded=1;');
    await turn();
    const delta = diffObjects(before, xml());
    assert.deepEqual(delta.changes.map(change => id(change.key)), [card.id]);
    // A newly created task claims its existing parent until it has been saved.
    assert.deepEqual(taskIds(delta.targets), []);
    assert.ok(delta.targets.some(key => id(key) === 'TODO_STAGED'));
    assert.match(delta.changes[0].xml, /y="160"/);
});
