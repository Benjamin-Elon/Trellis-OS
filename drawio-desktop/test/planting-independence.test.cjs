const test = require('node:test');
const assert = require('node:assert/strict');
const { fixture, before, verify } = require('./helpers/planting-independence.cjs');
const { makeInputs, makeRepeatRule } = require('./helpers/garden-scheduler-harness.cjs');

async function schedule(f, source, mode, date, plant = f.plants[0], indoor = false) {
    const inputs = makeInputs(f.api, { plant, city: f.city, startISO: date,
        ...(indoor ? { methodCategoryId: 'transplant', methodId: 'transplant.indoor', planningMode: 'transplant_indoor' } : {}) });
    const rule = makeRepeatRule({ id: indoor ? 'start' : 'sow', title: 'Sow {plant}', repeatMode: 'none' });
    return f.api.applyScheduleToGraph(f.ui, source, inputs, {
        result: f.api.computeScheduleResult(inputs), taskTemplate: { version: 2, rules: [rule] },
        preserveTargetGeometry: true,
        createTargetCell: () => f.tiler.createSiblingTilerGroupFromSource(f.graph, source, {
            inTransaction: true, select: false, source: 'scheduler-' + mode,
            attributes: mode === 'turnover' ? { derived_mode: mode, derived_target_plant_id: plant.plant_id } : {}
        })
    });
}

test('Before uses the new crop recipe and saves independent links through undo, redo and seed validation', async t => {
    const { prepareSeedTransaction, validateSeedTransaction } = await import('../src/main/trellis-seed-effects.js');
    const f = fixture(t);
    const initial = f.snapshot(), target = await before(f);
    for (const name of ['unknown_future_field', 'trellis_comments_json', 'trellis_details_html', 'task_template_json',
        'task_recipe_source_json', 'allocation_year', 'createdByUserId']) assert.equal(target.value.hasAttribute(name), false, name);
    assert.equal(target.getAttribute('trellis_owner_user_id'), 'gardener');
    assert.equal(target.getAttribute('trellis_access_open'), '0');
    assert.ok(Number(target.getAttribute('plant_count')) > 0 && Number(target.getAttribute('plant_count')) < 999);
    assert.notEqual(target.getAttribute('disabled_plants'), '[[0,0]]');
    assert.ok(f.cards(target).every(card => !card.getAttribute('task_assignee_role_ids_json')));
    const saved = prepareSeedTransaction(initial, f.snapshot());
    validateSeedTransaction(initial, saved);
    const id = target.id;
    f.history('undo');
    assert.equal(f.occupancy().length, 1);
    assert.ok(!f.graph.model.getCell(id));
    f.history('redo');
    verify(f, id);
});

test('After crosses the season boundary and keeps authored offsets while using fresh crop spacing', async t => {
    const f = fixture(t);
    f.crop.setAttribute('harvest_end', '2027-01-04');
    f.crop.setAttribute('spacing_cm', '42');
    f.crop.setAttribute('layout_offset_x_cm', '2');
    f.crop.setAttribute('layout_offset_y_cm', '3');
    await f.openMode();
    f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="after"]').click();
    await f.waitFor(() => f.editor() && !f.owner().getSession().loading);
    const session = f.owner().getSession();
    assert.equal(session.preview.seasonYear, 2027);
    const row = session.layout.rows.find(item => item.proposed);
    assert.equal(row.offsetXCm, 2);
    assert.equal(row.offsetYCm, 3);
    f.button('Save', f.editor()).click();
    await f.waitFor(() => !f.editor() || f.editor().textContent.includes('Scheduling error:'));
    assert.ok(!f.editor(), f.editor()?.textContent.slice(-300));
    const next = f.occupancy().find(group => group.id !== f.crop.id);
    assert.equal(next.getAttribute('season_start_year'), '2027');
    assert.equal(next.getAttribute('layout_offset_x_cm'), '2');
    assert.equal(next.getAttribute('layout_offset_y_cm'), '3');
    assert.equal(next.getAttribute('spacing_x_cm'), '30');
    assert.equal(next.getAttribute('derived_source_group_id'), f.crop.id);
    assert.ok(f.original.every(card => card.getAttribute('linkedTo') === f.crop.id));
});

test('three successive turnovers, a companion and an independent planting preserve completed seed use', async t => {
    const { prepareSeedTransaction, validateSeedTransaction } = await import('../src/main/trellis-seed-effects.js');
    const f = fixture(t);
    f.crop.setAttribute('sow_date', '2026-01-02');
    f.crop.setAttribute('harvest_end', '2026-02-08');
    f.crop.setAttribute('plant_count', '6');
    f.crop.setStyle('rotation=15;opacity=22;');
    const initial = f.snapshot();
    f.original[1].setAttribute('workflow_state', 'DONE');
    f.original[1].setAttribute('completed', '2026-01-02');
    const inventory = xml => JSON.parse(f.window.mxUtils.parseXml(xml).querySelector('[trellis_seeds_json]').getAttribute('trellis_seeds_json'));
    const accepted = prepareSeedTransaction(initial, f.snapshot());
    const stock = inventory(accepted);
    assert.equal(stock.items[0].seeds, 4994);
    f.moduleCell.setAttribute('trellis_seeds_json', JSON.stringify(stock));
    const sourceLinks = f.crop.getAttribute('linkedTo');
    let source = f.crop;
    for (const date of ['2026-03-01', '2026-05-01', '2026-07-01']) {
        const next = await schedule(f, source, 'turnover', date);
        assert.equal(next.getAttribute('derived_source_group_id'), source.id);
        assert.match(next.getStyle(), /rotation=15/);
        assert.doesNotMatch(next.getStyle(), /opacity=22/);
        assert.equal(next.getAttribute('layout_alignment'), 'center');
        assert.equal(f.cards(next).length, 1);
        assert.equal(f.cards(next)[0].getAttribute('linkedTo'), next.id);
        assert.equal(f.cards(next)[0].getAttribute('scheduler_task_key'), f.original[1].getAttribute('scheduler_task_key'));
        assert.ok(!f.cards(next)[0].getAttribute('completed'));
        source = next;
    }
    f.plants[1].days_transplant = 10;
    for (const mode of ['companion', 'planting']) {
        const next = await schedule(f, source, mode, '2026-09-01', f.plants[1], true);
        assert.ok(!next.getAttribute('derived_source_group_id'));
        assert.ok(!next.getAttribute('derived_mode'));
        assert.equal(f.cards(next)[0].getAttribute('task_type_id'), 'seedling_starting');
        assert.equal(f.cards(next)[0].getAttribute('linkedTo'), next.id);
    }
    assert.equal(f.crop.getAttribute('linkedTo'), sourceLinks);
    assert.equal(f.original[1].getAttribute('task_assignee_role_ids_json'), '["person"]');
    assert.ok(f.original.every(card => card.getAttribute('linkedTo') === f.crop.id));
    const saved = prepareSeedTransaction(accepted, f.snapshot());
    validateSeedTransaction(accepted, saved);
    assert.deepEqual(inventory(saved), stock);
});

test('a bad link rolls back companion creation and leaves the editor open for a successful retry', async t => {
    const { prepareSeedTransaction, validateSeedTransaction } = await import('../src/main/trellis-seed-effects.js');
    const f = fixture(t);
    await f.openMode();
    f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="companion"]').click();
    await f.waitFor(() => f.editor() && !f.owner().getSession().loading);
    const snapshot = f.snapshot(), editor = f.editor();
    f.undoManager.clear();
    const proto = f.window.Element.prototype, original = proto.setAttribute;
    // Inject a second source at the exact point where the task manager links the card.
    let corrupted = false;
    proto.setAttribute = function (name, value) {
        if (!corrupted && name === 'linkedTo' && this.getAttribute('kanban_card') === '1' && value !== f.crop.id) {
            corrupted = true;
            value += ',' + f.crop.id;
        }
        return original.call(this, name, value);
    };
    try {
        f.button('Save', editor).click();
        await f.waitFor(() => !f.editor() || editor.textContent.includes('linked exclusively'));
    } finally { proto.setAttribute = original; }
    assert.equal(corrupted, true);
    assert.equal(f.editor(), editor);
    assert.equal(f.snapshot(), snapshot);
    assert.equal(f.occupancy().length, 1);
    assert.equal(f.undoManager.canUndo(), false);
    f.button('Save', editor).click();
    await f.waitFor(() => !f.editor());
    assert.equal(f.occupancy().length, 2);
    const companion = f.occupancy().find(group => group.id !== f.crop.id);
    assert.equal(companion.getAttribute('plant_name'), 'Basil');
    assert.ok(!companion.getAttribute('derived_mode'));
    assert.ok(f.cards(companion).some(card => card.getAttribute('task_type_id') === 'direct_sowing'));
    assert.ok(f.cards(companion).every(card => card.getAttribute('linkedTo') === companion.id));
    assert.ok(f.original.every(card => card.getAttribute('linkedTo') === f.crop.id));
    validateSeedTransaction(snapshot, prepareSeedTransaction(snapshot, f.snapshot()));
});
