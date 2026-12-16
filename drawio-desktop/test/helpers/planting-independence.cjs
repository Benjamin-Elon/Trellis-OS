const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createSchedulerCanvasFixture } = require('./scheduler-canvas-fixture.cjs');

// Also used by the hidden Electron check. Keep all four production plugins on the same graph.
function fixture(t, window) {
    const f = createSchedulerCanvasFixture(t, {
        window, directTasks: { prep: true, sow: true, thin: true },
        cropAttrs: {
            plant_name: 'Brussels Sprouts', plant_count: '999', disabled_plants: '[[0,0]]',
            task_template_json: '{"version":2,"rules":[]}', task_recipe_source_json: '{"recipeId":"old"}',
            trellis_comments_json: '[]', trellis_details_html: 'Source only', allocation_year: '2026',
            createdByUserId: 'old', trellis_owner_user_id: 'gardener', trellis_access_open: '0',
            unknown_future_field: 'old', layout_alignment: 'center'
        }
    });
    const { graph, window: w, moduleCell, crop } = f;
    graph.removeCells([f.basil]);
    f.plants[0].plant_name = 'Brussels Sprouts';
    w.TrellisContextMenu ||= { install() {}, register() {} };
    for (const plugin of ['Vertex_Linking_Standalone', 'Garden_Roadmap_Core', 'Garden_Roadmap_Manager', 'Garden_Task_Manager', 'Modules_Standalone', 'Trellis_Seeds_Core']) {
        w.eval(fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/plugins/garden_planner_plugins', plugin + '.js'), 'utf8'));
    }
    f.root.USL.tasks = w.USL.tasks;
    const value = w.mxUtils.createXmlDocument().createElement('object');
    value.setAttribute('task_module', '1');
    value.setAttribute('trellis_garden_module_id', moduleCell.id);
    graph.insertVertex(null, 'tasks', value, 2100, 0, 1000, 1000);
    moduleCell.setAttribute('trellis_task_module_id', 'tasks');
    const refs = { current: 'v', manifests: { v: { heads: {} } }, bindings: {} };
    const items = f.plants.map(({ plant_id }) => {
        const cropRef = 'crop-' + plant_id;
        refs.manifests.v.heads[cropRef] = 'head';
        refs.bindings[cropRef] = { table: 'Plants', key: { plant_id } };
        return { cropRef, seeds: 5000 };
    });
    moduleCell.setAttribute('trellis_references_json', JSON.stringify(refs));
    moduleCell.setAttribute('trellis_seeds_json', JSON.stringify(w.TrellisSeedsCore.normalize({ version: 1, initialized: true, items })));
    const tasks = ['Prep bed', 'Sow', 'Thin / check'].map((verb, index) => ({
        title: verb + ' - Brussels Sprouts', startISO: '2026-10-17', endISO: '2026-10-18',
        scheduler_task_key: ['prep', 'sow', 'thin'][index] + '::0::0', task_type_id: index === 1 ? 'direct_sowing' : 'general'
    }));
    w.USL.tasks.applySchedulerTaskReplacement({ mode: 'replace', targetGroupId: crop.id, tasks });
    const cards = group => (group.getAttribute('linkedTo') || '').split(',').filter(Boolean).map(id => graph.model.getCell(id));
    const original = cards(crop);
    assert.equal(original.length, 3);
    original[1].setAttribute('task_assignee_role_ids_json', '["person"]');
    const occupancy = () => graph.__trellisBedSuccessionNavigator.getSchedulingOccupancy(graph.model.getCell(f.bed.id)).cells;
    f.undoManager.clear();
    return { ...f, cards, original, occupancy };
}

async function before(f) {
    await f.openMode();
    f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="before"]').click();
    await f.waitFor(() => f.editor() && !f.owner().getSession().loading);
    const picker = f.editor().querySelector('.usl-crop-combobox select');
    picker.value = '5';
    f.dispatch(picker, 'change');
    await f.waitFor(() => f.owner().getSession().preview?.result?.rows?.[0]?.plant === 'Carrot');
    f.button('Save', f.editor()).click();
    await f.waitFor(() => !f.editor() || f.editor().textContent.includes('Scheduling error:'));
    if (f.editor()) throw new Error(f.editor().textContent.split('Scheduling error:').pop().slice(0, 300));
    const target = f.occupancy().find(cell => cell.getAttribute('derived_mode') === 'turnover');
    assert.ok(target);
    assert.equal(target.getAttribute('derived_source_group_id'), f.crop.id);
    assert.equal(target.getAttribute('harvest_end'), f.crop.getAttribute('sow_date'));
    verify(f, target.id);
    return target;
}

function verify(f, id) {
    const group = f.graph.model.getCell(id), source = f.graph.model.getCell(f.crop.id);
    assert.equal(source.getAttribute('plant_name'), 'Brussels Sprouts');
    assert.equal(group.getAttribute('plant_name'), 'Carrot');
    assert.equal(f.occupancy().length, 2);
    // The same check runs immediately, after redo and after a native save/reopen.
    assert.equal(group.getAttribute('harvest_end'), source.getAttribute('sow_date'));
    const rows = f.graph.__trellisBedSuccessionNavigator.getSelectedClusterOccupancy(source).items;
    assert.equal(rows.find(item => item.cellId === id)?.active, false, 'the previous harvest has released the bed');
    for (const item of [source, group]) {
        const cards = f.cards(item);
        assert.equal(cards.filter(card => card.getAttribute('task_type_id') === 'direct_sowing').length, 1);
        for (const card of cards) assert.equal(card.getAttribute('linkedTo'), item.id);
    }
}
module.exports = { fixture, before, verify };
