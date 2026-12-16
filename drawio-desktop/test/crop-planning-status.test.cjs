const test = require('node:test'); // CHANGE
const assert = require('node:assert/strict'); // CHANGE
const fs = require('node:fs'); // CHANGE
const path = require('node:path'); // CHANGE
const vm = require('node:vm'); // CHANGE
const { loadSchedulerHooks } = require('./helpers/garden-scheduler-harness.cjs'); // CHANGE
const { createSchedulerOverlapFixture, waitFor } = require('./helpers/scheduler-overlap-fixture.cjs'); // CHANGE

/** Small native-reference records distinguish portable identity from catalog-local numeric IDs. */ // CHANGE
function references(prefix = 'shared', offset = 0) { // CHANGE
    const bindings = {}, heads = {}; // CHANGE
    for (let id = 1; id <= 4; id++) { bindings[prefix + '-crop-' + id] = { table: 'Plants', key: { plant_id: id + offset } }; heads[prefix + '-crop-' + id] = 'revision'; } // CHANGE
    for (let id = 11; id <= 13; id++) { bindings[prefix + '-variety-' + id] = { table: 'PlantVarieties', key: { variety_id: id + offset } }; heads[prefix + '-variety-' + id] = 'revision'; } // CHANGE
    return { version: 1, current: 'manifest', bindings, manifests: { manifest: { heads } } }; // CHANGE
} // CHANGE
function cell(attributes = {}, children = []) { const node = { children, getAttribute: name => attributes[name] ?? null }; children.forEach(child => { child.parent = node; }); return node; } // CHANGE
function planting(plantId, varietyId, start = '2026-01-01', end = '2026-12-31', extra = {}) { return cell({ tiler_group: '1', plant_id: String(plantId), variety_id: varietyId ? String(varietyId) : '', sow_date: start, harvest_end: end, ...extra }); } // CHANGE
function fixture(t) { // CHANGE
    const store = references(), garden = cell({ garden_module: '1', trellis_references_json: JSON.stringify(store) }); // CHANGE
    const hooks = loadSchedulerHooks({ t, referenceScope: { store, garden } }), root = hooks.__testWindow; // CHANGE
    const data = { plans: { 2026: { crops: [{ cropRef: 'shared-crop-1', varietyRef: 'shared-variety-11' }] } }, drafts: {}, gardens: [garden] }; // CHANGE
    root.TrellisOwnerWorkspace = { readPlanningContext: async () => data }; // CHANGE
    return { hooks, root, store, garden, data }; // CHANGE
} // CHANGE
const values = groups => Object.fromEntries(groups.map(group => [group.key, Array.from(group.options, item => item.value)])); // CHANGE

test('timing ranks within planning sections and Year Plan priority only breaks equal fits', async t => {
    const { makePlant, makeCity } = require('./helpers/garden-scheduler-harness.cjs');
    const f = fixture(t), { hooks, garden } = f;
    const crop = (plant_id, plant_name) => makePlant(hooks, { plant_id, plant_name, annual: 0, perennial: 1, lifespan_years: 2 });
    const crops = [crop(1, 'Zebra'), crop(2, 'Apricot'), crop(3, 'Basil'), crop(4, 'Carrot')];
    const context = { city: makeCity(hooks), moduleCell: garden, year: 2026 };
    const derived = { mode: 'turnover', direction: 'after', sourceOccupancy: { startISO: '2026-04-01', endISO: '2026-08-01' },
        candidatePlants: crops, metadataByPlantId: new Map() };
    await hooks.chooseDerivedCrop(derived, context);
    assert.equal(derived.selectedPlant.plant_id, 1);
    assert.equal(derived.defaultPrimaryStartISO, '2026-08-01');
    garden.children.push(planting(4, 12));
    crops[0].lifespan_years = crops[1].lifespan_years = null;
    await hooks.chooseDerivedCrop(derived, context);
    assert.equal(derived.selectedPlant.plant_id, 3);
    const planning = await hooks.readCropPlanningContext(garden, 2026);
    const options = hooks.makeCropPickerOptions(crops, derived.initialScores);
    const sections = hooks.buildPlanningStatusGroups(hooks.buildGroupedCropOptions(options), planning);
    assert.deepEqual(values(sections), { planned: ['1'], present: ['4'], other: ['3', '2'] });
});

test('draft overrides published plan, including empty drafts, and crop versus variety membership is exact', async t => { // CHANGE
    const f = fixture(t); // CHANGE
    f.garden.children.push(planting(2, 12), planting(1, 12)); // CHANGE
    let context = await f.hooks.readCropPlanningContext(f.garden, 2026); // CHANGE
    const crops = [1, 2, 3].map(id => ({ value: String(id), label: ['Kale', 'Basil', 'Tomato'][id - 1], lifecycle: 'annual' })); // CHANGE
    const groups = () => f.hooks.buildPlanningStatusGroups(f.hooks.buildGroupedCropOptions(crops), context); // CHANGE
    assert.deepEqual(values(groups()), { planned: ['1'], present: ['2'], other: ['3'] }); // CHANGE
    const varieties = [{ variety_id: 11, variety_name: 'Planned' }, { variety_id: 12, variety_name: 'Present' }, { variety_id: 13, variety_name: 'Other' }]; // CHANGE
    const varietyGroups = f.hooks.buildPlanningStatusGroups(f.hooks.buildVarietyPickerGroups(varieties, { includeNew: true }), context, { plantId: 1, varieties: true }); // CHANGE
    assert.deepEqual(values(varietyGroups), { selection: ['', '__NEW__'], planned: ['11'], present: ['12'], other: ['13'] }); // CHANGE
    assert.ok(varietyGroups.slice(1).every(group => group.options.every(option => option.sourceLabel === 'Your variety'))); // CHANGE
    f.data.drafts[2026] = { plan: { crops: [{ cropRef: 'shared-crop-3' }] } }; // CHANGE
    context = await f.hooks.readCropPlanningContext(f.garden, 2026); assert.match(context.notice, /saved draft/); // CHANGE
    assert.deepEqual(values(groups()), { planned: ['3'], present: ['2', '1'] }); // CHANGE
    f.data.drafts[2026] = { plan: { crops: [] } }; context = await f.hooks.readCropPlanningContext(f.garden, 2026); // CHANGE
    assert.equal(context.plannedCrops.size, 0); assert.equal(context.available, true); // CHANGE
}); // CHANGE

test('presence spans owner gardens with portable references, inclusive year boundaries and perennial lifespans', async t => { // CHANGE
    const f = fixture(t), translated = references('shared', 100), unrelated = references('different'); // CHANGE
    f.data.gardens.push(cell({ garden_module: '1', trellis_references_json: JSON.stringify(translated) }, [planting(102, 112, '2025-10-01', '2026-01-01')])); // CHANGE
    f.data.gardens.push(cell({ garden_module: '1', trellis_references_json: JSON.stringify(unrelated) }, [planting(3, 13)])); // CHANGE
    f.garden.children.push(planting(4, null, '', '', { perennial: '1', lifespan_start: '2024-01-01', lifespan_end: '2028-12-31' }), planting(3, null, '2024-01-01', '2025-12-31'), planting(3, null, '2027-01-01', '2027-12-31'), planting(3, null, '', ''), planting(3, null, '2026-08-01', '2026-01-01')); // CHANGE
    const context = await f.hooks.readCropPlanningContext(f.garden, 2026); // CHANGE
    assert.equal(context.available, true); assert.equal(context.presentCrops.has('shared-crop-2'), true); assert.equal(context.presentCrops.has('shared-crop-4'), true); // CHANGE
    assert.equal(context.presentCrops.has('shared-crop-3'), false); assert.equal(context.presentCrops.has('different-crop-3'), true); // CHANGE
    assert.equal(context.presentVarieties.has(JSON.stringify(['shared-crop-2', 'shared-variety-12'])), true); // CHANGE
}); // CHANGE

test('status grouping preserves lifecycle exceptions, selection actions and flat fallback when private data is unavailable', async t => { // CHANGE
    const f = fixture(t); f.root.TrellisOwnerWorkspace.readPlanningContext = async () => { throw new Error('not authorized'); }; // CHANGE
    const context = await f.hooks.readCropPlanningContext(f.garden, 2026); assert.equal(context.available, false); assert.match(context.notice, /unavailable/); // CHANGE
    const options = [{ value: '1', label: 'Kale', lifecycle: 'annual' }, { value: '2', label: 'Basil', lifecycle: 'perennial' }]; // CHANGE
    const groups = f.hooks.buildPlanningStatusGroups(f.hooks.buildGroupedCropOptions(options, { filter: 'perennial', selectedValue: '1' }), context); // CHANGE
    assert.deepEqual(Array.from(groups.flatMap(group => group.options), option => option.value), ['1', '2']); assert.ok(groups.every(group => group.flat)); // CHANGE
}); // CHANGE

test('unresolvable planned identities use the explicit flat fallback instead of calling the crop unplanned', async t => { // CHANGE
    const f = fixture(t); f.data.drafts[2026] = { plan: { crops: [{ plantId: 999 }] } }; // CHANGE
    const context = await f.hooks.readCropPlanningContext(f.garden, 2026); // CHANGE
    assert.equal(context.available, false); assert.match(context.notice, /unavailable/); // CHANGE
}); // CHANGE

test('all four status preferences are independent, identity scoped and searchable without overwriting expansion', async t => { // CHANGE
    const f = fixture(t), storage = new Map(); f.root.localStorage = { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) }; // CHANGE
    f.root.trellisIdentity = { getSession: async () => ({ identityId: 'alice' }) }; // CHANGE
    const keys = ['scheduler-crops', 'scheduler-varieties', 'editor-crops', 'editor-varieties'], preferences = keys.map(key => f.hooks.installCropSectionPreferences(key)); await Promise.resolve(); // CHANGE
    assert.ok(preferences.every(preference => preference.get().planned === true && preference.get().other === false)); // CHANGE
    preferences[0].set('planned', false); preferences[0].set('other', true); // CHANGE
    assert.equal(preferences[1].get().planned, true); assert.equal(preferences[1].get().other, false); // CHANGE
    assert.equal(storage.has('trellis.cropStatusSections.v1:scheduler-crops:identity:alice'), true); // CHANGE
    const select = f.root.document.createElement('select'), combo = f.hooks.createSchedulerCropCombobox(select, { sectionExpansion: preferences[1] }); f.root.document.body.appendChild(combo.root); // CHANGE
    const groups = [{ key: 'planned', label: 'Year Plan', options: [{ value: '1', label: 'Kale' }] }, { key: 'other', label: 'Not planned — not in garden', options: [{ value: '2', label: 'Basil' }] }]; // CHANGE
    f.hooks.renderGroupedCropOptions(select, groups, '1'); combo.refresh(groups, '1'); combo.root.querySelector('button').click(); // CHANGE
    const panel = f.root.document.querySelector('.usl-crop-combobox-panel'), input = panel.querySelector('input'); // CHANGE
    assert.equal(panel.querySelectorAll('[role=option]').length, 1); input.value = 'Basil'; input.dispatchEvent(new f.root.document.defaultView.Event('input')); // CHANGE
    assert.equal(panel.querySelector('[data-crop-section=other]').getAttribute('aria-expanded'), 'true'); assert.equal(preferences[1].get().other, false); // CHANGE
    input.value = ''; input.dispatchEvent(new f.root.document.defaultView.Event('input')); assert.equal(panel.querySelector('[data-crop-section=other]').getAttribute('aria-expanded'), 'false'); // CHANGE
}); // CHANGE

test('read-only owner planning context traverses pages, excludes other owners and never opens editable state', async () => { // CHANGE
    const a = cell({ garden_module: '1', trellis_owner_user_id: 'alice' }), b = cell({ garden_module: '1', trellis_owner_user_id: 'alice' }), c = cell({ garden_module: '1', trellis_owner_user_id: 'bob' }); // CHANGE
    a.id = b.id = c.id = 'garden'; const rootA = cell({}, [a]), rootB = cell({}, [b, c]); // CHANGE
    const first = { root: rootA, getId: () => 'first' }, second = { root: rootB, getId: () => 'second' }, file = {}, reads = []; // CHANGE
    const graph = { getModel: () => ({ getRoot: () => rootA }), __trellisUsers: { getCurrentUser: () => ({ id: 'alice' }) }, __trellisSharing: { getInfo: () => ({ managed: true }), context: () => ({ diagramId: 'diagram', documentGeneration: 1 }) } }; // CHANGE
    const ui = { editor: { graph }, pages: [first, second], currentPage: first, getCurrentFile: () => file }; // CHANGE
    const root = { trellisInventories: { read: async value => { reads.push(value); return { plans: { 2026: { crops: [] } }, drafts: {} }; } } }; // CHANGE
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Owner_Workspace.js'), 'utf8'), root); // CHANGE
    const result = await root.TrellisOwnerWorkspace.readPlanningContext(ui, b); // CHANGE
    assert.deepEqual(Array.from(result.gardens), [a, b]); assert.equal(reads[0].garden.pageId, 'second'); assert.equal(graph.__trellisOwnerWorkspace, undefined); // CHANGE
    await assert.rejects(root.TrellisOwnerWorkspace.readPlanningContext(ui, c), /unavailable/); // CHANGE
}); // CHANGE

test('production editor inherits its year and mounts both status pickers without changing garden XML', { timeout: 30000 }, async t => { // CHANGE
    const f = createSchedulerOverlapFixture(t), root = f.api.__testWindow; // CHANGE
    f.api.__referenceScope.definitionEditor = true; // CHANGE
    root.TrellisOwnerWorkspace = { readPlanningContext: async () => ({ plans: {}, drafts: { 2027: { plan: { crops: [] } } }, gardens: [f.moduleCell] }) }; // CHANGE
    const before = f.snapshot(), pending = f.scheduler.openPlantEditorDialog(f.ui, { mode: 'edit', plantId: 1, pickerContext: { garden: f.moduleCell, year: 2027 } }); // CHANGE
    let openingError; pending.catch(error => { openingError = error; }); // CHANGE
    await waitFor(() => openingError || f.getDialog()?.querySelector('.usl-plant-editor-combobox')); // CHANGE
    if (openingError) throw openingError; // CHANGE
    f.ui.dialog = { container: f.getDialog() }; // CHANGE: mirror the native active-dialog cancel boundary.
    assert.match(f.getDialog().textContent, /2027.*saved draft/); // CHANGE
    for (const trigger of f.getDialog().querySelectorAll('.usl-plant-editor-combobox > button')) { // CHANGE
        trigger.click(); await waitFor(() => root.document.querySelector('.usl-crop-combobox-panel')); // CHANGE
        assert.match(root.document.querySelector('.usl-crop-combobox-panel').textContent, /2027.*saved draft/); trigger.click(); // CHANGE
    } // CHANGE
    assert.equal(f.snapshot(), before); f.button('Cancel').click(); await pending; // CHANGE
}); // CHANGE

test('open pickers refresh on owner plan changes and release subscriptions when closed', async t => { // CHANGE
    const f = fixture(t); let reads = 0; // CHANGE
    const select = f.root.document.createElement('select'), groups = [{ key: 'planned', label: 'Year Plan', options: [{ value: '1', label: 'Kale' }] }]; // CHANGE
    const combo = f.hooks.createSchedulerCropCombobox(select, { sectionExpansion: f.hooks.installCropSectionPreferences('scheduler-crops'), beforeOpen: async () => { reads++; } }); // CHANGE
    f.root.document.body.appendChild(combo.root); f.hooks.renderGroupedCropOptions(select, groups, '1'); combo.refresh(groups, '1'); // CHANGE
    const trigger = combo.root.querySelector('button'); trigger.click(); await waitFor(() => f.root.document.querySelector('.usl-crop-combobox-panel')); // CHANGE
    f.root.dispatchEvent(new f.root.document.defaultView.Event('trellisOwnerPlanningChanged')); await waitFor(() => reads === 2); // CHANGE
    trigger.click(); f.root.dispatchEvent(new f.root.document.defaultView.Event('trellisOwnerPlanningChanged')); await Promise.resolve(); assert.equal(reads, 2); // CHANGE
}); // CHANGE
