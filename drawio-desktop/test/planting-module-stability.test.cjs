/** Exercise the real deferred module listener alongside the personal planting journal. */ // NEW
const test = require('node:test');
const assert = require('node:assert/strict');
const editor = require('./helpers/session-history-fixture.cjs');

async function fixture(t) {
    const h = editor(t), { w, graph, model, ui, undo } = h;
    ui.getXmlFileData = () => new w.mxCodec().encode(model);
    ui.getFileData = () => w.mxUtils.getXml(ui.getXmlFileData());
    for (const name of ['local-view', 'popup', 'settings']) h.load('js/trellis-' + name + '.js');
    h.load('plugins/garden_planner_plugins/Modules_Standalone.js');
    const groups = [0, 1].map(i => graph.insertVertex(null, 'neighbor-' + i, h.value({
        tiler_group: 1, plant_abbr: 'RAD', plant_name: 'Radish', spacing_cm: 30, bed_auto_fit: 0
    }), 350 + i * 150, 200, 90, 90, 'verticalAlign=top;'));
    h.load('plugins/garden_planner_plugins/Planting_Group.js');
    const activity = { summaries: 0, transactions: 0 };
    graph.addListener(w.mxEvent.CELLS_ADDED, (_, event) => {
        for (const cell of event.getProperty('cells')) if (cell.getAttribute?.('lod_summary') === '1') activity.summaries++;
    });
    model.addListener(w.mxEvent.BEGIN_UPDATE, () => activity.transactions++);
    async function turns(count) {
        for (let i = 0; i < count; i++) await new Promise(resolve => w.setTimeout(resolve, 0));
    }
    await turns(3);
    undo.clear();
    return { ...h, groups, activity, turns };
}

test('personal folds settle with modules installed and stay independent of canonical reads', async t => {
    const { w, graph, groups, ui, undo, activity, turns } = await fixture(t);
    const before = ui.getFileData();
    for (const [index, expand] of [[0, false], [1, false], [1, true], [1, false], [1, true]]) {
        assert.ok(w.USL.tiler.setPlantingGroupDetail(groups[index], expand).ok);
        assert.equal(ui.getFileData(), before);
        assert.equal(ui.getFileData(), before);
        await turns(2);
        const settled = { ...activity };
        await turns(6);
        assert.deepEqual(activity, settled);
        assert.equal(groups[0].getAttribute('lod_collapsed'), '1');
        assert.equal(groups[index].getAttribute('lod_collapsed') === '1', !expand);
        assert.ok(!graph.__trellisLocalViewChanging);
    }
    assert.ok(activity.summaries > 0);
    assert.equal(undo.history.length, 0);
});

test('after a fold, deferred parenting observes the paste offset and ignores removed cells', async t => {
    const { w, graph, model, groups, value, turns } = await fixture(t);
    assert.ok(w.USL.tiler.setPlantingGroupDetail(groups[0], false).ok);
    const container = graph.insertVertex(null, 'box', value({ label: 'Box' }), 900, 100, 500, 500, 'module=1;');
    await turns(2);
    const pasted = graph.insertVertex(null, 'paste', value({ label: 'Paste' }), 0, 0, 50, 50);
    const geo = pasted.geometry.clone();
    geo.x = container.geometry.x + 180;
    geo.y = container.geometry.y + 180;
    model.setGeometry(pasted, geo);
    const removed = graph.insertVertex(null, 'gone', value({}), geo.x, geo.y, 30, 30);
    model.remove(removed);
    await turns(3);
    assert.equal(pasted.parent?.id, container.id);
    assert.ok(!model.getCell('gone'));
    assert.equal(groups[0].getAttribute('lod_collapsed'), '1');
});
