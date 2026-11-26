/** Detached recovery must survive new controls and compare scheduling dependencies without mutation. */ // CHANGE
const test = require('node:test'), assert = require('node:assert/strict'); // CHANGE
const { createSchedulerSummaryFixture, waitFor } = require('./helpers/scheduler-summary-fixture.cjs'); // CHANGE
test('scheduler recovery reconstructs unfinished task instructions and recipe fields in fresh controls', async t => { // CHANGE
    const f = createSchedulerSummaryFixture(t); await f.open(); f.button('Tasks').click(); await waitFor(() => f.button('Add Task')); f.button('Add Task').click(); // CHANGE
    await waitFor(() => f.getDialog().querySelector('[aria-label="Task instructions"]')); const oldInstructions = f.getDialog().querySelector('[aria-label="Task instructions"]'); oldInstructions.value = 'Unfinished instructions to recover'; f.dispatch(oldInstructions, 'input'); // CHANGE
    const recipe = f.getDialog().querySelector('input[aria-label="Save these tasks as a new recipe"]'); recipe.checked = true; f.dispatch(recipe, 'change'); const name = f.getDialog().querySelector('[aria-label="Recipe name"]'); name.value = 'Recovered recipe'; f.dispatch(name, 'input'); // CHANGE
    const draft = JSON.parse(JSON.stringify(f.schedulerConfig.recovery.capture())), before = f.snapshot(); f.ui.hideDialog(); await f.open(); await f.schedulerConfig.recovery.restore(draft); // CHANGE
    const instructions = f.getDialog().querySelector('[aria-label="Task instructions"]'); assert.notEqual(instructions, oldInstructions); assert.equal(instructions.value, 'Unfinished instructions to recover'); assert.equal(f.getDialog().querySelector('[aria-label="Recipe name"]').value, 'Recovered recipe'); assert.equal(f.schedulerConfig.recovery.capture().recipeCreating, true); assert.equal(f.snapshot(), before); // CHANGE
    assert.equal(f.schedulerEditor.dirty(), true); // CHANGE
}); // CHANGE
test('recovery fingerprints ignore attribution and unrelated objects but detect bed and occupancy changes', async t => { // CHANGE
    const f = createSchedulerSummaryFixture(t); await f.open(); const recovery = f.schedulerConfig.recovery, draft = recovery.capture(), fingerprint = () => recovery.fingerprint(f.snapshot(), draft, recovery.descriptor); // CHANGE
    const baseline = fingerprint(), original = f.snapshot(); assert.equal(f.snapshot(), original, 'fingerprinting never changes the graph'); // CHANGE
    f.crop.setAttribute('trellis_actor_name', 'Different attribution'); assert.equal(fingerprint(), baseline); // CHANGE
    f.planting('unrelated', { sow_date: '2026-10-01', harvest_end: '2027-01-01' }, 1000, 1000); assert.equal(fingerprint(), baseline, 'another bed or an uncontained planting is unrelated'); // CHANGE
    f.planting('nonoverlapping', { sow_date: '2099-01-01', harvest_end: '2099-02-01' }, 220, 220); assert.equal(fingerprint(), baseline, 'out-of-window occupants do not affect restoration'); // CHANGE
    const overlap = f.planting('new-overlap', { sow_date: '2026-10-18', harvest_end: '2026-11-18' }, 230, 230); assert.notEqual(fingerprint(), baseline, 'new overlapping membership is a dependency'); // CHANGE
    f.graph.removeCells([overlap]); assert.equal(fingerprint(), baseline); f.bed.setAttribute('soil_type', 'clay'); assert.notEqual(fingerprint(), baseline); // CHANGE
}); // CHANGE
test('reference recovery checks used row content and retirement while ignoring another crop definition', async t => { // CHANGE
    const f = createSchedulerSummaryFixture(t), C = f.api.__testWindow.TrellisReferenceCore; // CHANGE
    const schema = { Plants: { columns: [{ name: 'plant_id', type: 'INTEGER', notnull: 0, dflt_value: null, pk: 1 }, { name: 'plant_name', type: 'TEXT', notnull: 0, dflt_value: null, pk: 0 }], pk: ['plant_id'], foreignKeys: [] } }; // CHANGE
    let store = C.capture({ schema, tables: { Plants: [{ plant_id: 1, plant_name: 'Radish' }, { plant_id: 99, plant_name: 'Unrelated crop' }] } }); f.moduleCell.setAttribute(C.ATTR, JSON.stringify(store)); await f.open(); // CHANGE
    const adapter = f.schedulerConfig.recovery, draft = adapter.capture(), fingerprint = () => adapter.fingerprint(f.snapshot(), draft, adapter.descriptor), baseline = fingerprint(); // CHANGE
    function publish(id, patch, retired = false) { const entity = Object.entries(store.bindings).find(([, binding]) => Number(binding.key.plant_id) === id)[0], previous = store.revisions[store.manifests[store.current].heads[entity]]; store = C.publish(store, [C.revision(entity, previous.kind, { ...previous.data, ...patch }, retired, { source: 'recovery-test' })]); f.moduleCell.setAttribute(C.ATTR, JSON.stringify(store)); } // CHANGE
    publish(99, { plant_name: 'Unrelated renamed' }); assert.equal(fingerprint(), baseline); // CHANGE
    store = C.putCatalog(store, 'task_recipe_library_json', { version: 1, items: [{ id: 'unused', name: 'Another crop recipe', plantId: 99, methodIds: [], growthStageKeys: ['mature'], template: { version: 2, rules: [] } }] }); f.moduleCell.setAttribute(C.ATTR, JSON.stringify(store)); assert.equal(fingerprint(), baseline); // CHANGE
    publish(1, {}, true); assert.notEqual(fingerprint(), baseline); // CHANGE
}); // CHANGE
test('semantic restoration preserves an unfinished blank date rather than substituting a recalculated default', async t => { // CHANGE
    const f = createSchedulerSummaryFixture(t); await f.open(); const draft = f.schedulerConfig.recovery.capture(); draft.schedule.values.start = ''; f.ui.hideDialog(); await f.open(); await f.schedulerConfig.recovery.restore(draft); // CHANGE
    assert.equal(f.schedulerConfig.recovery.capture().schedule.values.start, ''); assert.equal(f.schedulerEditor.dirty(), true); // CHANGE
}); // CHANGE
test('a cancelled recovery opening cannot register or display an editor after its context changes', async t => { // CHANGE
    const f = createSchedulerSummaryFixture(t), bridge = f.api.__testWindow.dbBridge, query = bridge.query; let release, started, current = true; // CHANGE
    const entered = new Promise(resolve => { started = resolve; }), gate = new Promise(resolve => { release = resolve; }); // CHANGE
    bridge.query = async (...args) => { if (/FROM\s+Plants\b/i.test(args[1])) { started(); await gate; } return query(...args); }; // CHANGE
    const opening = f.scheduler.openScheduleDialog(f.ui, f.crop, { recoveryIsCurrent: () => current }); await entered; current = false; release(); await opening; // CHANGE
    assert.equal(f.schedulerEditor, undefined); assert.equal(f.api.__testWindow.document.querySelector('.usl-scheduler-dialog'), null); // CHANGE
}); // CHANGE
