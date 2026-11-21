/** Real mxGraph integration for portable garden creation, drafts and owner review. */ // NEW
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { createReferenceDatabaseService } from '../src/main/trellis-reference-database.js';
const require = createRequire(import.meta.url), { loadPlantTilerMxGraph } = require('./helpers/plant-tiler-mxgraph-harness.cjs');
const webapp = new URL('../drawio/src/main/webapp/', import.meta.url), database = fileURLToPath(new URL('../trellis_database/Trellis_database.sqlite', import.meta.url));
class Sqlite {
    constructor(filename, options = {}) { this.db = new DatabaseSync(filename, { readOnly: options.readonly }); }
    prepare(sql) { const statement = this.db.prepare(sql), params = values => Array.isArray(values[0]) ? values[0] : values; return { readonly: /^\s*(SELECT|PRAGMA)\b/i.test(sql), all: (...values) => statement.all(...params(values)), get: (...values) => statement.get(...params(values)), run: (...values) => statement.run(...params(values)) }; }
    exec(sql) { return this.db.exec(sql); } close() { this.db.close(); }
    transaction(fn) { return () => { this.exec('BEGIN'); try { const result = fn(); this.exec('COMMIT'); return result; } catch (error) { this.exec('ROLLBACK'); throw error; } }; }
}
function fixture(t, storage) { // CHANGE
    const h = loadPlantTilerMxGraph(), w = h.window, model = h.graph.getModel(), errors = [], dialogs = [];
    const service = createReferenceDatabaseService({ Database: Sqlite, readDefaults: () => new Sqlite(database, { readonly: true }) });
    const user = { id: 'owner', admin: false }, policy = { attrs: { owner: 'trellis_owner_user_id' }, isEnabled: () => true, isAdmin: () => user.admin, getCurrentUser: () => user, effectiveCapabilitiesForCell: () => user.id === 'viewer' ? [] : ['create_plantings'], getDiagramKey: () => 'diagram', canManagePlanting: () => true, canCreatePlanting: () => true }; // CHANGE
    h.graph.__trellisUsers = policy; w.Trellis = { users: policy };
    if (storage) w.TrellisReferenceDrafts = storage; // NEW
    w.dbBridge = { resolvePath() { throw new Error('Unexpected local database access.'); }, open() { throw new Error('Unexpected local database access.'); } };
    w.trellisReferenceDatabase = { request: async (method, payload) => JSON.parse(JSON.stringify(await service.request(1, method, JSON.parse(JSON.stringify(payload || {}))))) }; // CHANGE: emulate Electron IPC's plain structured row objects rather than node:sqlite's null prototypes.
    h.ui.editor.addListener = () => {}; h.ui.setStatus = message => { h.status = message; }; h.ui.handleError = error => { errors.push(error); };
    h.ui.showDialog = (panel, _width, _height, _modal, _closable, onClose) => { w.document.body.appendChild(panel); dialogs.push({ panel, onClose }); h.ui.dialog = { container: panel }; };
    h.ui.hideDialog = () => { const dialog = dialogs.pop(); if (dialog) { dialog.panel.remove(); dialog.onClose?.(); } h.ui.dialog = dialogs.length ? { container: dialogs.at(-1).panel } : null; };
    function load(relative) { w.eval(fs.readFileSync(new URL(relative, webapp), 'utf8')); }
    load('js/trellis-reference-core.js'); load('plugins/garden_planner_plugins/Garden_References.js');
    const C = w.TrellisReferenceCore, api = h.graph.__trellisReferences;
    function attrs(cell, values) { const node = cell.value?.nodeType === 1 ? cell.value.cloneNode(true) : w.mxUtils.createXmlDocument().createElement('object'); Object.entries(values).forEach(([key, value]) => node.setAttribute(key, value)); model.setValue(cell, node); }
    function garden(id, label = id) { const node = w.mxUtils.createXmlDocument().createElement('object'); Object.entries({ garden_module: '1', label, garden_name: label, trellis_owner_user_id: 'owner', trellis_reference_pending: '1' }).forEach(([key, value]) => node.setAttribute(key, value)); return h.graph.insertVertex(null, id, node, 0, 0, 2000, 2000, 'swimlane;module=1;'); }
    async function initialize(cell) { const prepared = await api.initialize(cell), cities = C.project(prepared.store).tables.Cities, city = cities.find(city => city.timezone) || cities[0]; prepared.finalize(city.city_id); model.beginUpdate(); try { prepared.apply(); attrs(cell, { city_id: city.city_id, city_name: city.city_name, unit_system: 'metric', default_bed_width_cm: '120', default_bed_length_cm: '300' }); } finally { model.endUpdate(); } return city; }
    t.after(() => { service.closeOwner(1); h.close(); });
    return { ...h, w, model, user, api, C, errors, dialogs, load, attrs, garden, initialize };
}
const tick = () => new Promise(resolve => setTimeout(resolve, 10));
async function until(predicate) { for (let attempt = 0; attempt < 400; attempt++) { if (predicate()) return; await tick(); } throw new Error('Timed out waiting for the reference UI.'); }
function changed(C, store, patch) { const [entity] = Object.entries(store.bindings).find(([, value]) => value.table === 'Plants'), revision = store.revisions[store.manifests[store.current].heads[entity]]; return C.publish(store, [C.revision(entity, revision.kind, { ...revision.data, ...patch }, false, { source: 'manual-test' })]); }

/** Open actual allocation setup with deterministic accepted data and native mxGraph ancestry. */ // CHANGE
async function allocationSetupFixture(t, { variety = false, missingMethod = false, missingGrowth = false, revalidateDraft, editDefaults = false } = {}) { // CHANGE
    const h = fixture(t), garden = h.garden('allocation-setup'); await h.initialize(garden); // CHANGE
    const original = h.api.read(garden), snapshot = h.C.project(original), plant = snapshot.tables.Plants[0]; // CHANGE
    const plantId = plant.plant_id; // CHANGE: first-time setup also supports a previously removed stage set.
    Object.assign(plant, { annual: 1, biennial: 0, perennial: 0, lifespan_years: 1, days_maturity: 30, gdd_to_maturity: null, days_germ: 5, days_transplant: 0, harvest_window_days: 7, default_planting_method: 'direct_sow.field', default_planting_method_category: 'direct_sow', tbase_c: 5, tmin_c: 0, topt_low_c: 15, topt_high_c: 25, tmax_c: 40, yield_per_plant_kg: 1, spacing_cm: 30 }); // CHANGE
    if (missingMethod) plant.default_planting_method = null; // CHANGE
    snapshot.tables.PlantTaskTemplates = snapshot.tables.PlantTaskTemplates.filter(row => row.plant_id !== plantId); // CHANGE
    if (missingGrowth) snapshot.tables.PlantGrowthStages = snapshot.tables.PlantGrowthStages.filter(row => row.plant_id !== plantId); // CHANGE
    if (!snapshot.tables.PlantAllowedMethodCategories.some(row => row.plant_id === plantId && row.method_category_id === 'direct_sow')) snapshot.tables.PlantAllowedMethodCategories.push({ plant_id: plantId, method_category_id: 'direct_sow' }); // CHANGE
    const city = snapshot.tables.Cities.find(row => String(row.city_id) === garden.getAttribute('city_id')); city.last_spring_frost_doy = 1; // CHANGE
    for (let month = 1; month <= 12; month++) { city['avg_monthly_high_c' + month] = 22; city['avg_monthly_low_c' + month] = 18; } // CHANGE
    const selectedVariety = variety ? snapshot.tables.PlantVarieties.find(row => row.plant_id === plantId) : null; // CHANGE
    if (variety) assert.ok(selectedVariety, 'seed plant must have a variety'); // CHANGE
    if (selectedVariety) { selectedVariety.overrides_json = JSON.stringify({ spacing_cm: 17, notes: 'keep variety override' }); snapshot.tables.VarietyTaskTemplates = snapshot.tables.VarietyTaskTemplates.filter(row => row.variety_id !== selectedVariety.variety_id); } // CHANGE
    const configured = h.C.capture(snapshot, original), proposal = h.api.submit(garden, garden, original, configured); h.api.commit(await h.api.preview(garden, proposal.id, proposal.changes.filter(item => !item.dependency).map(item => item.entityId))); // CHANGE
    for (const name of ['Garden_Scheduler_Shared_Core.js', 'Garden_Scheduler_Annual_Core.js', 'Garden_Scheduler_Perennial_Core.js', 'Garden_Scheduler_Dialog.js']) h.load('plugins/garden_planner_plugins/' + name); // CHANGE
    const scheduler = h.w.USL.scheduler.forGarden(garden), resolution = await scheduler.resolvePlantForPlanCrop({ plantId, varietyId: selectedVariety?.variety_id, growthStageKey: 'mature' }); assert.ok(resolution.ok, resolution.reason); // CHANGE
    const bed = h.graph.insertVertex(garden, 'allocation-bed', '', 30, 30, 300, 120, ''); h.attrs(bed, { garden_bed: '1', label: 'Bed 1' }); // CHANGE
    const draft = { moduleCell: garden, bed, city, allocationYear: 2030, crop: { id: 'crop', plantId: String(plantId), varietyId: selectedVariety ? String(selectedVariety.variety_id) : '', label: plant.plant_name, method: 'direct_sow.field', growthStageKey: 'mature', referenceManifestId: h.api.read(garden).current }, plantResolution: resolution, actionStartISO: '2030-04-01', targetDemandStartISO: '2030-05-01', targetDemandEndISO: '2030-05-08' }; // CHANGE
    draft.lifecycle = await scheduler.proposeLifecycle({ plant: resolution.plant, city, primaryDateISO: draft.actionStartISO, methodId: 'direct_sow.field', methodCategoryId: 'direct_sow', seasonStartYear: 2030 }); assert.ok(draft.lifecycle.ok, draft.lifecycle.reason); // CHANGE
    const status = await scheduler.resolveAllocationDefaultStatus(draft); assert.ok(status.missing.includes('tasks')); // CHANGE
    const pending = scheduler.openAllocationScheduleDialog(h.ui, draft, { previewOnly: true, defaultStatus: status, requiredDefaults: status.missing, focusMissingDefault: 'tasks', revalidateDraft, editDefaults }); // CHANGE
    await until(() => h.dialogs.some(dialog => dialog.panel.classList.contains('usl-scheduler-dialog'))); // CHANGE
    const panel = h.dialogs.at(-1).panel, button = label => [...panel.querySelectorAll('button')].find(button => button.textContent === label); // CHANGE
    if (editDefaults) await until(() => panel.getAttribute('data-allocation-defaults-ready') === '1'); // CHANGE
    return { ...h, garden, scheduler, draft, pending, panel, button, plantId, selectedVariety }; // CHANGE
} // CHANGE

for (const variety of [false, true]) test(`explicit defaults editor saves edited ${variety ? 'variety' : 'plant'} timing in a new reference version without creating`, async t => { // CHANGE
    const h = await allocationSetupFixture(t, { variety, editDefaults: true }), before = h.api.read(h.garden), beforeCells = Object.keys(h.model.cells).sort(), decisions = h.api.messages(h.garden).decisions.length; // CHANGE
    await h.api.putDraft(h.garden, before, changed(h.C, before, { spacing_cm: 123 })); // CHANGE
    const harvest = [...h.panel.querySelectorAll('input')].find(input => input.closest('.usl-scheduler-row')?.textContent.includes('Harvest window')), save = h.button('Save plant defaults'); // CHANGE
    assert.equal(save.disabled, true); harvest.value = '14'; harvest.dispatchEvent(new h.w.Event('input', { bubbles: true })); await until(() => !save.disabled); save.click(); // CHANGE
    await until(() => !h.panel.isConnected || /Scheduling error/.test(h.panel.textContent)); assert.equal(h.panel.isConnected, false, h.panel.textContent); // CHANGE
    const result = await h.pending, current = h.api.read(h.garden), tables = h.C.project(current).tables; // CHANGE
    assert.equal(result.defaultsSaved, true); assert.equal(result.action, 'preview'); assert.notEqual(current.current, before.current); assert.equal(result.draft.crop.referenceManifestId, current.current); // CHANGE
    assert.equal(h.api.messages(h.garden).decisions.length, decisions + 1); assert.deepEqual(Object.keys(h.model.cells).sort(), beforeCells); // CHANGE
    assert.equal(tables.VarietyTaskTemplates.filter(row => row.variety_id === h.selectedVariety?.variety_id).length, 0); // CHANGE
    assert.equal(tables.PlantTaskTemplates.filter(row => row.plant_id === h.plantId).length, 0); // CHANGE
    if (variety) { // CHANGE
        const overrides = JSON.parse(tables.PlantVarieties.find(row => row.variety_id === h.selectedVariety.variety_id).overrides_json); // CHANGE
        assert.deepEqual(overrides, { spacing_cm: 17, notes: 'keep variety override', harvest_window_days: 14 }); assert.equal(tables.Plants.find(row => row.plant_id === h.plantId).harvest_window_days, 7); // CHANGE
    } else assert.equal(tables.Plants.find(row => row.plant_id === h.plantId).harvest_window_days, 14); // CHANGE
    assert.equal(h.C.project(h.api.getDraft(h.garden).candidate).tables.Plants.find(row => row.plant_id === h.plantId).spacing_cm, 123); // CHANGE
    assert.equal(JSON.stringify(h.draft.crop.referenceManifestId), JSON.stringify(before.current)); assert.equal(result.draft.commitAllocationDefaults, undefined); // CHANGE
}); // CHANGE

test('explicit variety task edits save their complete template without copying lifecycle inheritance', async t => { // CHANGE
    const h = await allocationSetupFixture(t, { variety: true, editDefaults: true }), before = h.C.project(h.api.read(h.garden)).tables, cells = Object.keys(h.model.cells).sort(); // CHANGE
    h.w.confirm = () => true; h.button('Tasks').click(); await until(() => h.button('Delete')); // CHANGE
    h.button('Delete').click(); await until(() => !h.button('Save plant defaults').disabled); h.button('Save plant defaults').click(); // CHANGE
    await until(() => !h.panel.isConnected || /Scheduling error/.test(h.panel.textContent)); assert.equal(h.panel.isConnected, false, h.panel.textContent); // CHANGE
    const result = await h.pending, after = h.C.project(h.api.read(h.garden)).tables, row = after.VarietyTaskTemplates.find(row => row.variety_id === h.selectedVariety.variety_id); // CHANGE
    assert.ok(row); assert.equal(JSON.parse(row.template_json).rules.length, h.draft.lifecycle.taskTemplate.rules.length - 1); // CHANGE
    assert.equal(after.PlantVarieties.find(row => row.variety_id === h.selectedVariety.variety_id).overrides_json, before.PlantVarieties.find(row => row.variety_id === h.selectedVariety.variety_id).overrides_json); // CHANGE
    assert.equal(after.Plants.find(row => row.plant_id === h.plantId).harvest_window_days, 7); assert.equal(result.defaultsSaved, true); // CHANGE
    assert.deepEqual(Object.keys(h.model.cells).sort(), cells); // CHANGE
}); // CHANGE

test('explicit defaults return a saved result with a failed refreshed fit and no planting creation', async t => { // CHANGE
    let failFit = false; // CHANGE
    const h = await allocationSetupFixture(t, { editDefaults: true, revalidateDraft: async draft => ({ ...draft, ok: !failFit, reason: failFit ? 'Saved defaults no longer fit this bed' : '' }) }), decisions = h.api.messages(h.garden).decisions.length, cells = Object.keys(h.model.cells).sort(); // CHANGE
    const harvest = [...h.panel.querySelectorAll('input')].find(input => input.closest('.usl-scheduler-row')?.textContent.includes('Harvest window')); // CHANGE
    harvest.value = '14'; harvest.dispatchEvent(new h.w.Event('input', { bubbles: true })); await until(() => !h.button('Save plant defaults').disabled); // CHANGE
    failFit = true; h.button('Save plant defaults').click(); await until(() => !h.panel.isConnected || /Scheduling error/.test(h.panel.textContent)); assert.equal(h.panel.isConnected, false, h.panel.textContent); // CHANGE
    const result = await h.pending; assert.equal(result.defaultsSaved, true); assert.equal(result.draft.ok, false); assert.match(result.draft.reason, /no longer fit/); // CHANGE
    assert.equal(h.api.messages(h.garden).decisions.length, decisions + 1); assert.equal(h.C.project(h.api.read(h.garden)).tables.Plants.find(row => row.plant_id === h.plantId).harvest_window_days, 14); // CHANGE
    assert.deepEqual(Object.keys(h.model.cells).sort(), cells); // CHANGE
}); // CHANGE

for (const variety of [false, true]) test(`allocation accepts scoped ${variety ? 'variety' : 'plant'} defaults and named recipe while preserving unrelated drafts`, async t => { // CHANGE
    let failFit = !variety; // CHANGE
    const h = await allocationSetupFixture(t, { variety, revalidateDraft: async draft => ({ ...draft, ok: !failFit, reason: failFit ? 'Injected saved-default bed-fit failure' : '' }) }), oldPin = h.draft.crop.referenceManifestId, savedCrop = JSON.stringify(h.draft.crop); // CHANGE
    const baseline = h.api.read(h.garden); await h.api.putDraft(h.garden, baseline, changed(h.C, baseline, { spacing_cm: 123 })); // CHANGE
    const timeline = [...h.panel.querySelectorAll('[data-trellis-surface="section"]')].find(section => section.textContent.includes('Generated task timeline')); await until(() => timeline.textContent.includes('task occurrences shown')); // CHANGE
    h.button('Edit').click(); await until(() => h.panel.querySelector('[aria-label="Task instructions"]')); assert.doesNotMatch(h.panel.textContent, /Unable to open task editor/); // CHANGE
    const editor = h.panel.querySelector('[aria-label="Task instructions"]').closest('[data-trellis-surface="inset"]').parentElement; [...editor.querySelectorAll('button')].find(button => button.textContent === 'Cancel').click(); // CHANGE
    const saveRecipe = [...h.panel.querySelectorAll('.usl-scheduler-row')].find(row => row.textContent === 'Save task recipe').querySelector('input'); saveRecipe.checked = true; saveRecipe.dispatchEvent(new h.w.Event('change')); // CHANGE
    const name = h.panel.querySelector('input[placeholder="Recipe name"]'); name.value = "Benny's kale"; name.dispatchEvent(new h.w.Event('input')); // CHANGE
    const forGarden = h.w.USL.scheduler.forGarden; // CHANGE
    const priorDecisions = h.api.messages(h.garden).decisions.length; // CHANGE
    h.w.TrellisEditContext.install(h.ui); // CHANGE
    h.load('js/trellis-editing-holds.js'); // CHANGE
    const editors = h.w.TrellisEditingHolds.create(h.ui, { isCollaborative: () => false, status() {}, release: async () => {} }); // CHANGE
    t.after(() => editors.reset()); // CHANGE
    const pageId = h.ui.currentPage?.getId?.() || ''; // CHANGE
    const bedKey = JSON.stringify([pageId, h.draft.bed.id]); // CHANGE
    const bedForm = h.w.document.createElement('section'); // CHANGE
    const bedName = h.w.document.createElement('input'); // CHANGE
    bedName.value = 'Bed 1'; // CHANGE
    bedForm.append(bedName); // CHANGE
    h.w.document.body.append(bedForm); // CHANGE
    const bedEditor = editors.registerForm({ title: 'Bed conditions', element: bedForm, targets: [bedKey] }); // CHANGE
    bedName.value = 'Unfinished Bed 1 draft'; // CHANGE
    bedName.dispatchEvent(new h.w.Event('input', { bubbles: true })); // CHANGE
    h.graph.__trellisSharing = { automationHolds: () => editors.activeTargets().map(key => ({ key, local: true, active: true })) }; // CHANGE
    assert.ok(bedEditor.dirty()); // CHANGE
    const cellIds = Object.keys(h.model.cells).sort(); // CHANGE
    h.button('Save defaults & preview').click(); // CHANGE
    if (!variety) { // CHANGE
        await until(() => /Injected saved-default bed-fit failure|Save failed:/.test(h.panel.textContent) && !h.button('Save defaults & preview').disabled); // CHANGE
        assert.match(h.panel.textContent, /Defaults saved, but the preview could not be updated/); // CHANGE
        assert.equal((await forGarden(h.garden).resolveAllocationDefaultStatus(h.draft)).complete, true); // CHANGE
        assert.equal(forGarden(h.garden).taskGuide.readRecipes(h.garden).filter(recipe => recipe.name === name.value).length, 1); // CHANGE
        failFit = false; h.button('Save defaults & preview').click(); // CHANGE
    } // CHANGE
    await until(() => !h.panel.isConnected || h.panel.textContent.includes('Save failed:')); assert.ok(!h.panel.isConnected, h.panel.textContent); // CHANGE
    const result = await h.pending; assert.equal(result.action, 'preview'); assert.notEqual(result.draft.crop.referenceManifestId, oldPin); assert.equal(JSON.stringify(h.draft.crop), savedCrop); // CHANGE
    assert.equal(h.panel.querySelector('[data-allocation-reference-review]'), null); // CHANGE
    assert.equal(h.api.messages(h.garden).decisions.length, priorDecisions + 1); // CHANGE
    assert.equal(h.api.messages(h.garden).decisions.at(-1).kind, 'save-defaults'); // CHANGE
    assert.ok(h.api.messages(h.garden).requests.at(-1).changes.every(item => item.candidate.data.spacing_cm !== 123)); // CHANGE
    const current = h.w.USL.scheduler.forGarden(h.garden); assert.equal((await current.resolveAllocationDefaultStatus(result.draft)).complete, true); // CHANGE
    const accepted = h.C.project(h.api.read(h.garden)); assert.notEqual(accepted.tables.Plants.find(row => row.plant_id === h.plantId).spacing_cm, 123); assert.equal(h.C.project(h.api.getDraft(h.garden).candidate).tables.Plants.find(row => row.plant_id === h.plantId).spacing_cm, 123); // CHANGE
    assert.equal(current.taskGuide.readRecipes(h.garden).filter(recipe => recipe.name === "Benny's kale").length, 1); // CHANGE
    assert.deepEqual(Array.from(editors.activeTargets()), [bedKey]); // CHANGE
    assert.ok(bedEditor.dirty()); // CHANGE
    assert.ok(bedForm.isConnected); // CHANGE
    assert.equal(bedName.value, 'Unfinished Bed 1 draft'); // CHANGE
    assert.deepEqual(Object.keys(h.model.cells).sort(), cellIds); // CHANGE
    if (variety) assert.equal(JSON.parse(accepted.tables.PlantVarieties.find(row => row.variety_id === h.selectedVariety.variety_id).overrides_json).notes, 'keep variety override'); // CHANGE
    assert.equal(h.errors.length, 0, h.errors.map(error => error.message).join('; ')); // CHANGE
}); // CHANGE

test('garden and project holds block allocation defaults until released', async t => { // CHANGE
    const h = await allocationSetupFixture(t); // CHANGE
    h.w.TrellisEditContext.install(h.ui); // CHANGE
    const pageId = h.ui.currentPage?.getId?.() || ''; // CHANGE
    const gardenKey = JSON.stringify([pageId, h.garden.id]); // CHANGE
    const decisionsBefore = h.api.messages(h.garden).decisions.length; // CHANGE
    const manifestBefore = h.api.read(h.garden).current; // CHANGE
    const saveRecipe = [...h.panel.querySelectorAll('.usl-scheduler-row')].find(row => row.textContent === 'Save task recipe').querySelector('input'); // CHANGE
    saveRecipe.checked = true; // CHANGE
    saveRecipe.dispatchEvent(new h.w.Event('change')); // CHANGE
    const name = h.panel.querySelector('input[placeholder="Recipe name"]'); // CHANGE
    name.value = 'Kale with editing holds'; // CHANGE
    name.dispatchEvent(new h.w.Event('input')); // CHANGE
    let hold, blocked; // CHANGE
    h.graph.__trellisSharing = { automationHolds: () => hold ? [hold] : [], showBlockedEdit: error => { blocked = error; } }; // CHANGE
    const submit = h.button('Save defaults & preview'); // CHANGE
    for (const conflict of [ // CHANGE
        { key: gardenKey, local: true, active: true }, // CHANGE
        { key: gardenKey, local: false, name: 'Collaborator' }, // CHANGE
        { key: '*', local: false, name: 'Collaborator' } // CHANGE
    ]) { // CHANGE
        hold = conflict; // CHANGE
        blocked = null; // CHANGE
        submit.click(); // CHANGE
        await until(() => !h.panel.isConnected || (!submit.disabled && blocked)); // CHANGE
        assert.ok(h.panel.isConnected, 'A conflicting hold must keep the scheduler open'); // CHANGE
        assert.equal(blocked.code, 'TRELLIS_EDIT_BLOCKED'); // CHANGE
        assert.deepEqual(Array.from(blocked.targets), [hold.key]); // CHANGE
        assert.match(h.panel.textContent, /Save failed: Changes were blocked/); // CHANGE
        assert.equal(name.value, 'Kale with editing holds'); // CHANGE
        assert.ok(saveRecipe.checked); // CHANGE
        assert.equal(h.api.read(h.garden).current, manifestBefore); // CHANGE
        assert.equal(h.api.messages(h.garden).decisions.length, decisionsBefore); // CHANGE
    } // CHANGE
    hold = null; // CHANGE
    submit.click(); // CHANGE
    await until(() => !h.panel.isConnected || (!submit.disabled && h.panel.textContent.includes('Save failed:'))); // CHANGE
    assert.ok(!h.panel.isConnected, h.panel.textContent); // CHANGE
    assert.equal((await h.pending).action, 'preview'); // CHANGE
    assert.equal(h.api.messages(h.garden).decisions.length, decisionsBefore + 1); // CHANGE
    const current = h.w.USL.scheduler.forGarden(h.garden); // CHANGE
    assert.equal(current.taskGuide.readRecipes(h.garden).filter(recipe => recipe.name === 'Kale with editing holds').length, 1); // CHANGE
    assert.equal((await current.resolveAllocationDefaultStatus(h.draft)).complete, true); // CHANGE
}); // CHANGE

test('an editor can fill a missing allocation task default without creating a planting', async t => { // CHANGE
    const h = await allocationSetupFixture(t); h.button('Cancel').click(); await h.pending; h.user.id = 'editor'; // CHANGE
    const scheduler = h.w.USL.scheduler.forGarden(h.garden), status = await scheduler.resolveAllocationDefaultStatus(h.draft), before = h.model.getChildCount(h.garden); // CHANGE
    const pending = scheduler.openAllocationScheduleDialog(h.ui, h.draft, { previewOnly: true, defaultStatus: status, requiredDefaults: status.missing, focusMissingDefault: 'tasks' }); await until(() => h.dialogs.length); // CHANGE
    const panel = h.dialogs.at(-1).panel, button = label => [...panel.querySelectorAll('button')].find(button => button.textContent === label); button('Save defaults & preview').click(); // CHANGE
    await until(() => !panel.isConnected || panel.textContent.includes('Save failed:')); assert.ok(!panel.isConnected, panel.textContent); // CHANGE
    assert.equal((await pending).action, 'preview'); assert.equal(h.model.getChildCount(h.garden), before); // CHANGE
    assert.equal((await h.w.USL.scheduler.forGarden(h.garden).resolveAllocationDefaultStatus(h.draft)).complete, true); // CHANGE
    assert.equal(h.api.messages(h.garden).decisions.at(-1).actor, 'editor'); // CHANGE
    const pin = h.api.read(h.garden).current; // CHANGE
    h.user.id = 'owner';
    await h.api.saveDefaults(h.garden, async scope => { // CHANGE
        const { dbId } = await scope.bridge.open('', { readOnly: false });
        try { await scope.bridge.exec(dbId, 'DELETE FROM PlantTaskTemplates WHERE plant_id = ? AND method_id = ?', [h.plantId, 'direct_sow.field']); }
        finally { await scope.bridge.close(dbId); }
    });
    const latest = h.w.USL.scheduler.forGarden(h.garden);
    const missing = await latest.resolveAllocationDefaultStatus(h.draft);
    assert.ok(missing.missing.includes('tasks'));
    const pinned = h.w.USL.scheduler.forGarden(h.api.consumerCell(h.garden, pin));
    assert.ok((await pinned.resolveAllocationDefaultStatus(h.draft)).complete);
    h.user.id = 'editor';
    const restore = h.w.USL.scheduler.forGarden(h.garden).openAllocationScheduleDialog(h.ui, h.draft, { previewOnly: true, defaultStatus: missing, requiredDefaults: missing.missing, focusMissingDefault: 'tasks' }); // CHANGE
    await until(() => h.dialogs.length);
    const restoredPanel = h.dialogs.at(-1).panel;
    [...restoredPanel.querySelectorAll('button')].find(button => button.textContent === 'Save defaults & preview').click();
    await until(() => !restoredPanel.isConnected || restoredPanel.textContent.includes('Save failed:'));
    assert.ok(!restoredPanel.isConnected, restoredPanel.textContent);
    assert.equal((await restore).action, 'preview');
}); // CHANGE

test('failed allocation default saves publish nothing and retry as one action', async t => { // CHANGE
    const h = await allocationSetupFixture(t, { missingMethod: true, missingGrowth: true }), request = h.w.trellisReferenceDatabase.request, writes = []; let fail = true; // CHANGE
    h.w.trellisReferenceDatabase.request = async (method, payload) => { // CHANGE
        if (method === 'exec') { writes.push(payload.sql); if (fail && /INSERT INTO PlantTaskTemplates/.test(payload.sql)) throw new Error('Injected task storage failure'); } // CHANGE
        return request(method, payload); // CHANGE
    }; // CHANGE
    h.button('Save defaults & preview').click(); await until(() => h.panel.textContent.includes('Injected task storage failure') && !h.button('Save defaults & preview').disabled); // CHANGE
    assert.equal(h.panel.querySelector('[data-allocation-reference-review]'), null); assert.equal(h.api.getDraft(h.garden), undefined); // CHANGE
    assert.ok((await h.scheduler.resolveAllocationDefaultStatus(h.draft)).missing.includes('method')); // CHANGE
    const methodWrites = writes.filter(sql => /UPDATE Plants/.test(sql)).length; assert.equal(methodWrites, 1); // CHANGE
    fail = false; h.button('Save defaults & preview').click(); await until(() => !h.panel.isConnected || h.panel.textContent.includes('Save failed:')); assert.ok(!h.panel.isConnected, h.panel.textContent); // CHANGE
    assert.ok(writes.some(sql => /UPDATE PlantGrowthStages/.test(sql))); // CHANGE: a removed stage keeps its existing identity when restored.
    assert.equal((await h.w.USL.scheduler.forGarden(h.garden).resolveAllocationDefaultStatus(h.draft)).complete, true); // CHANGE
    assert.equal((await h.pending).action, 'preview'); // CHANGE
}); // CHANGE

test('concurrent first recipe saves reuse a matching value and reject a different value', async t => { // CHANGE
    const h = fixture(t), garden = h.garden('concurrent-defaults'); await h.initialize(garden);
    h.user.id = 'editor';
    const kind = 'task_recipe_library_json', initial = h.api.catalog(garden, kind);
    const plantId = h.C.project(h.api.read(garden)).tables.Plants[0].plant_id;
    const recipe = { id: 'first-recipe', name: 'New garden recipe', plantId, template: { version: 2, rules: [] } };
    let release, started;
    const gate = new Promise(resolve => { release = resolve; }), ready = new Promise(resolve => { started = resolve; });
    const first = h.api.saveDefaults(garden, async scope => {
        scope.saveCatalog(kind, { ...initial, items: [...initial.items, recipe] }); started(); await gate;
    });
    await ready;
    const matching = h.api.saveDefaults(garden, scope => scope.saveCatalog(kind, { ...initial, items: [...initial.items, { ...recipe, id: 'matching-recipe' }] }));
    const conflict = h.api.saveDefaults(garden, async scope => {
        scope.saveCatalog(kind, { ...initial, items: [...initial.items, { ...recipe, id: 'conflicting-recipe', template: { version: 2, rules: [{ id: 'other' }] } }] });
        await gate;
    });
    await matching; release();
    await Promise.all([first, assert.rejects(conflict, /saved a different default/)]);
    assert.equal(h.api.catalog(garden, kind).items.filter(item => item.name === recipe.name).length, 1);
    assert.equal(h.api.messages(garden).decisions.filter(decision => decision.kind === 'save-defaults').length, 1);
    const before = h.api.read(garden).current;
    await assert.rejects(h.api.saveDefaults(garden, scope => {
        scope.saveCatalog(kind, { ...initial, items: [...initial.items, { ...recipe, name: 'Cannot save after a switch' }] });
        h.user.id = 'viewer';
    }), /garden or active user changed/);
    assert.equal(h.api.read(garden).current, before);
}); // CHANGE

test('native user guards permit scoped default saves and enforce current garden authority', async t => { // CHANGE
    const h = fixture(t), garden = h.garden('native-defaults'); await h.initialize(garden);
    h.load('js/trellis-permission-core.js');
    h.load('plugins/garden_planner_plugins/Trellis_Users.js');
    const users = h.w.Trellis.users, owner = users.enableUsers('Owner', '1111').user;
    const editor = users.createUser('Editor', '2222', false).user;
    const manager = users.createUser('Manager', '3333', false).user;
    users.createUser('Administrator', '4444', true); // CHANGE
    users.setOwner(garden, owner.id);
    users.setScopeGrant(garden, { userId: editor.id, preset: 'gardener' });
    users.setScopeGrant(garden, { userId: manager.id, preset: 'coordinator' });
    const diagramId = users.getDiagramKey({ create: true }); // CHANGE
    const kind = 'task_recipe_library_json';
    const saveRecipe = name => h.api.saveDefaults(garden, scope => {
        const library = h.C.catalog(scope.store, kind);
        scope.saveCatalog(kind, { ...library, items: [...library.items, { id: name, name, plantId: 1, template: { version: 2, rules: [] } }] });
    });
    assert.equal(users.login('Editor', '2222').ok, true);
    await saveRecipe('Editor recipe');
    const original = h.api.read(garden).current;
    const plantId = h.C.project(h.api.read(garden)).tables.Plants[0].plant_id; // CHANGE
    const replace = () => h.api.saveDefaults(garden, async scope => { // CHANGE
        const library = h.C.catalog(scope.store, kind);
        scope.saveCatalog(kind, { ...library, items: library.items.map(item => item.id === 'Editor recipe' ? { ...item, name: 'Updated recipe' } : item) });
        const { dbId } = await scope.bridge.open('', { readOnly: false }); // CHANGE
        try { await scope.bridge.exec(dbId, 'UPDATE Plants SET spacing_cm = ? WHERE plant_id = ?', [32, plantId]); }
        finally { await scope.bridge.close(dbId); }
    });
    await assert.rejects(replace(), /replace an existing default/);
    assert.equal(h.api.read(garden).current, original);
    assert.equal(users.login('Manager', '3333').ok, true);
    await replace();
    assert.equal(h.api.catalog(garden, kind).items.find(item => item.id === 'Editor recipe').name, 'Updated recipe');
    assert.equal(h.C.project(h.api.read(garden)).tables.Plants.find(row => row.plant_id === plantId).spacing_cm, 32); // CHANGE
    const { inspectDiagram } = await import('../src/main/trellis-share-protocol.js'); // CHANGE
    const { permissionSnapshot } = await import('../src/main/trellis-permission-policy.js');
    const xml = h.w.mxUtils.getXml(new h.w.mxCodec().encode(h.model));
    const policy = permissionSnapshot(inspectDiagram(xml));
    const installPolicy = (grants, ownerId = owner.id) => { // CHANGE
        const cells = Object.values(policy.cells).map(cell => cell.id === garden.id ? { ...cell, attributes: { ...cell.attributes, trellis_owner_user_id: ownerId, trellis_access_grants_json: JSON.stringify(grants) } } : cell); // CHANGE
        h.graph.__trellisSharedPolicy = { ...policy, diagramId, teams: {}, cells: new Map(cells.map(cell => [cell.key, cell])) }; // CHANGE
    };
    const grants = JSON.parse(garden.getAttribute('trellis_access_grants_json'));
    installPolicy(grants);
    const request = h.w.trellisReferenceDatabase.request, beforeRevocation = h.api.read(garden).current;
    h.w.trellisReferenceDatabase.request = async (method, payload) => {
        const result = await request(method, payload);
        if (method === 'validate') { // CHANGE
            installPolicy(grants.map(grant => grant.userId === manager.id ? { ...grant, preset: 'gardener' } : grant));
            assert.equal(users.directCapabilitiesForCell(garden, manager.id).has('manage_scope_content'), false); // CHANGE
        }
        return result;
    };
    await assert.rejects(h.api.saveDefaults(garden, scope => {
        const library = h.C.catalog(scope.store, kind);
        scope.saveCatalog(kind, { ...library, items: library.items.map(item => item.id === 'Editor recipe' ? { ...item, name: 'Revoked replacement' } : item) });
    }), /garden or active user changed|permission/);
    assert.equal(h.api.read(garden).current, beforeRevocation);
    h.w.trellisReferenceDatabase.request = request;
    delete h.graph.__trellisSharedPolicy;
    assert.equal(users.login('Administrator', '4444').ok, true);
    await assert.rejects(saveRecipe('Administrator recipe'), /permission/);
    assert.equal(users.login('Owner', '1111').ok, true);
    installPolicy(grants, manager.id); // CHANGE: ownership can advance before the displayed garden refreshes.
    await assert.rejects(saveRecipe('Former owner recipe'), /permission/);
    delete h.graph.__trellisSharedPolicy;
    users.setScopeGrant(garden, { userId: editor.id, preset: 'visitor' });
    assert.equal(users.login('Editor', '2222').ok, true);
    await assert.rejects(saveRecipe('Viewer recipe'), /permission|active user changed/);
    assert.equal(h.api.messages(garden).decisions.filter(item => item.kind === 'save-defaults').length, 2);
}); // CHANGE

test('creation captures climate and verified definitions without copying garden balances or children', async t => { // CHANGE
    const h = fixture(t), source = h.garden('source', 'Source Garden'); await h.initialize(source);
    let base = h.api.read(source), candidate = h.C.putCatalog(base, 'equipment_inventory_json', { version: 1, items: [{ id: 'tractor', name: 'Tractor', status: 'owned', purchaseDate: '2026-01-01' }] });
    const proposal = h.api.submit(source, source, base, candidate); const preview = await h.api.preview(source, proposal.id, proposal.changes.map(item => item.entityId)); h.api.commit(preview);
    const bed = h.graph.insertVertex(source, null, 'Existing bed', 20, 80, 200, 200, '');
    h.attrs(source, { equipment_inventory_json: JSON.stringify({ version: 1, items: [{ id: 'tractor', name: 'Tractor', status: 'owned', purchaseDate: '2026-01-01' }] }) });
    const target = h.garden('target'), snapshot = h.api.snapshot(source), prepared = await h.api.initialize(target, snapshot); prepared.finalize(source.getAttribute('city_id'));
    h.model.beginUpdate(); try { prepared.apply(); } finally { h.model.endUpdate(); }
    assert.equal(h.model.getChildCount(target), 0); assert.equal(h.model.getParent(bed), source);
    assert.equal(h.api.catalog(target, 'equipment_inventory_json').items[0].status, undefined); assert.ok(target.getAttribute('equipment_inventory_json') == null); // CHANGE: definitions carry no equipment ownership; the owner workspace remains separate.
    assert.equal(h.api.catalog(target, 'equipment_inventory_json').items[0].purchaseDate, undefined);
    assert.equal(target.getAttribute('trellis_owner_user_id'), 'owner'); assert.ok(target.getAttribute(h.C.PROPOSALS) == null); // CHANGE
    const store = h.api.read(target); assert.equal(Object.keys(store.manifests).length, 1);
    assert.ok(h.C.project(store).tables.CityWeatherMonthly.every(row => String(row.city_id) === source.getAttribute('city_id')));
});
test('SQL editor writes stay in an unsent draft and reopening a context preserves the same portable identities', async t => {
    const h = fixture(t), garden = h.garden('draft'); await h.initialize(garden); const before = garden.getAttribute(h.C.ATTR), base = h.api.read(garden), entity = Object.entries(base.bindings).find(([, row]) => row.table === 'Plants')[0], plantId = base.bindings[entity].key.plant_id;
    const context = h.api.sqlContext(garden, { editable: true }), opened = await context.bridge.open('', { readOnly: false });
    await context.bridge.exec(opened.dbId, 'UPDATE Plants SET spacing_cm=? WHERE plant_id=?', [41, plantId]);
    await context.bridge.exec(opened.dbId, 'UPDATE Plants SET spacing_cm=? WHERE plant_id=?', [42, plantId]);
    await context.bridge.close(opened.dbId); await context.release();
    assert.equal(garden.getAttribute(h.C.ATTR), before); assert.equal(h.api.messages(garden).requests.length, 0);
    const draft = h.api.getDraft(garden); assert.equal(h.C.rowByKey(draft.candidate, draft.candidate.current, 'Plants', { plant_id: plantId }).spacing_cm, 42); // CHANGE
    const request = h.api.submit(garden, garden, draft.base, draft.candidate, 'Reviewed spacing');
    const preview = await h.api.preview(garden, request.id, request.changes.filter(item => !item.dependency).map(item => item.entityId)); h.api.commit(preview);
    assert.equal(h.C.rowByKey(h.api.read(garden), h.api.read(garden).current, 'Plants', { plant_id: plantId }).spacing_cm, 42);
});
test('owners review partial proposals, stale previews fail, and administrators without ownership cannot accept', async t => {
    const h = fixture(t), garden = h.garden('review'); await h.initialize(garden); const base = h.api.read(garden), candidate = changed(h.C, base, { spacing_cm: 145 }), request = h.api.submit(garden, garden, base, candidate); // CHANGE
    const selected = request.changes.filter(item => !item.dependency).map(item => item.entityId), preview = await h.api.preview(garden, request.id, selected);
    h.user.id = 'admin'; h.user.admin = true; assert.throws(() => h.api.commit(preview), /owner/); await assert.rejects(h.api.preview(garden, request.id, selected), /owner/);
    h.user.id = 'owner'; h.user.admin = false;
    const another = h.api.submit(garden, garden, base, changed(h.C, base, { spacing_cm: 146 })); assert.throws(() => h.api.commit(preview), /changed/); // CHANGE
    h.api.reject(garden, another.id, another.changes.filter(item => !item.dependency).map(item => item.entityId));
    const refreshed = await h.api.preview(garden, request.id, selected); h.api.commit(refreshed); await assert.rejects(h.api.preview(garden, request.id, selected), /already/);
    assert.equal(h.api.messages(garden).decisions.length, 2);
});
test('creation dropdown copies reviewed settings and an empty garden through the production settings dialog', async t => {
    const h = fixture(t), source = h.garden('source-settings', 'Settings source'); await h.initialize(source);
    h.attrs(source, { default_path_wheelbarrow_width_cm: '123', default_path_wheelbarrow_enabled: '1', plant_circle_max_per_planting: '55', plant_circle_max_total: '250' });
    const target = h.garden('new-settings', 'New garden');
    h.graph.fireEvent(new h.w.mxEventObject('usl:gardenModuleNeedsSettings', 'cell', target));
    await until(() => h.dialogs.some(dialog => dialog.panel.textContent.includes('Start from:')));
    const panel = h.dialogs.at(-1).panel, select = [...panel.querySelectorAll('select')].find(select => [...select.options].some(option => option.textContent === 'Settings source'));
    assert.ok(select); select.value = [...select.options].find(option => option.textContent === 'Settings source').value; select.dispatchEvent(new h.w.Event('change'));
    await until(() => panel.querySelector('input[data-plant-circle-limit="plant_circle_max_per_planting"]')?.value === '55');
    [...panel.querySelectorAll('button')].find(button => button.textContent === 'OK').click(); await tick();
    assert.equal(target.getAttribute('trellis_reference_pending'), '0'); assert.equal(target.getAttribute('city_id'), source.getAttribute('city_id'));
    assert.equal(target.getAttribute('default_bed_width_cm'), '120'); assert.equal(target.getAttribute('plant_circle_max_per_planting'), '55'); assert.equal(h.model.getChildCount(target), 0);
    assert.equal(target.geometry.width, 360); assert.equal(target.geometry.height, 720); // CHANGE: source geometry is ignored in favor of the metric preset.
});

/** Exercise sizing through the production dialog and native undo manager, including pre-setup resizing. */ // CHANGE
for (const units of ['metric', 'imperial']) test(`first settings save uses the final ${units} preset in one undoable edit`, async t => { // CHANGE
    const h = fixture(t), target = h.garden('first-size-' + units), before = target.geometry.clone(); // CHANGE
    const initialize = h.api.initialize; let rejectApply = units === 'metric'; // CHANGE
    h.api.initialize = async (...args) => { // CHANGE
        const prepared = await initialize(...args), apply = prepared.apply; // CHANGE
        prepared.apply = () => { apply(); if (rejectApply) { rejectApply = false; throw new Error('Injected initialization failure'); } }; // CHANGE
        return prepared; // CHANGE
    }; // CHANGE
    h.graph.fireEvent(new h.w.mxEventObject('usl:gardenModuleNeedsSettings', 'cell', target)); // CHANGE
    await until(() => h.dialogs.some(dialog => dialog.panel.dataset.quickstartSurface === 'settings')); // CHANGE
    const panel = h.dialogs.at(-1).panel, field = id => panel.querySelector(`[data-trellis-quickstart="settings-${id}"]`); // CHANGE
    assert.equal(field('width'), null); assert.equal(field('length'), null); // CHANGE
    assert.ok(field('bed-width')); assert.ok(field('bed-length')); // CHANGE
    assert.ok(field('city').value); // CHANGE: the existing picker selects its first available city.
    field('save').click(); await tick(); // CHANGE
    assert.match(panel.textContent, /Units are required/); // CHANGE
    assert.equal(target.geometry.width, before.width); assert.equal(target.geometry.height, before.height); // CHANGE
    for (const nextUnits of [units === 'metric' ? 'imperial' : 'metric', units]) { field('units').value = nextUnits; field('units').dispatchEvent(new h.w.Event('change')); } // CHANGE
    const bedWidth = field('bed-width').value; field('bed-width').value = '0'; field('save').click(); await tick(); // CHANGE
    assert.match(panel.textContent, /Default bed width and length must be positive/); assert.equal(target.geometry.width, before.width); // CHANGE
    field('bed-width').value = bedWidth; h.undoManager.clear(); // CHANGE
    if (units === 'metric') { // CHANGE: failures after sizing and reference writes must roll both back.
        field('save').click(); await until(() => panel.textContent.includes('Injected initialization failure')); // CHANGE
        assert.equal(target.geometry.width, before.width); assert.equal(target.geometry.height, before.height); // CHANGE
        assert.equal(target.getAttribute('trellis_reference_pending'), '1'); assert.equal(h.undoManager.history.length, 0); // CHANGE
    } // CHANGE
    field('save').click(); // CHANGE
    await until(() => target.getAttribute('trellis_reference_pending') === '0' && !panel.isConnected); // CHANGE
    const expected = units === 'metric' ? [360, 720] : [329.184, 658.368]; // CHANGE
    assert.ok(Math.abs(target.geometry.width - expected[0]) < 1e-8); assert.ok(Math.abs(target.geometry.height - expected[1]) < 1e-8); // CHANGE
    assert.equal(h.undoManager.history.length, 1); h.undoManager.undo(); // CHANGE
    assert.equal(target.getAttribute('trellis_reference_pending'), '1'); assert.equal(target.value.hasAttribute('unit_system'), false); // CHANGE
    assert.equal(target.geometry.width, before.width); assert.equal(target.geometry.height, before.height); // CHANGE
    h.undoManager.redo(); assert.equal(target.getAttribute('unit_system'), units); assert.ok(Math.abs(target.geometry.width - expected[0]) < 1e-8); // CHANGE
}); // CHANGE

test('cancelling first setup leaves the garden geometry and pending initialization intact', async t => { // CHANGE
    const h = fixture(t), target = h.garden('cancel-size'), before = target.geometry; // CHANGE
    h.graph.fireEvent(new h.w.mxEventObject('usl:gardenModuleNeedsSettings', 'cell', target)); // CHANGE
    await until(() => h.dialogs.some(dialog => dialog.panel.dataset.quickstartSurface === 'settings')); // CHANGE
    const panel = h.dialogs.at(-1).panel, units = panel.querySelector('[data-trellis-quickstart="settings-units"]'); // CHANGE
    units.value = 'imperial'; units.dispatchEvent(new h.w.Event('change')); // CHANGE
    [...panel.querySelectorAll('button')].find(button => button.textContent === 'Cancel').click(); // CHANGE
    assert.equal(target.geometry, before); assert.equal(target.getAttribute('trellis_reference_pending'), '1'); // CHANGE
}); // CHANGE

for (const legacy of [false, true]) test(`editing ${legacy ? 'legacy' : 'initialized'} settings preserves exact geometry when units change`, async t => { // CHANGE
    const h = fixture(t), target = h.garden('existing-size'); await h.initialize(target); // CHANGE
    if (legacy) { const value = target.value.cloneNode(true); value.removeAttribute('trellis_reference_pending'); h.model.setValue(target, value); } // CHANGE
    const geometry = target.geometry.clone(); geometry.width = 713.123456789; geometry.height = 823.987654321; h.model.setGeometry(target, geometry); // CHANGE
    h.graph.setSelectionCell(target); h.graph.__plantTilerRefreshGardenModuleOverlay(); // CHANGE
    await until(() => [...h.w.document.querySelectorAll('button')].some(button => button.textContent === 'Edit Garden Settings')); // CHANGE
    [...h.w.document.querySelectorAll('button')].find(button => button.textContent === 'Edit Garden Settings').click(); // CHANGE
    await until(() => h.dialogs.some(dialog => dialog.panel.dataset.quickstartSurface === 'settings')); // CHANGE
    const panel = h.dialogs.at(-1).panel, units = panel.querySelector('[data-trellis-quickstart="settings-units"]'); // CHANGE
    assert.equal(panel.querySelector('[data-trellis-quickstart="settings-width"]'), null); // CHANGE
    units.value = 'imperial'; units.dispatchEvent(new h.w.Event('change')); panel.querySelector('[data-trellis-quickstart="settings-save"]').click(); // CHANGE
    await until(() => !panel.isConnected); assert.equal(target.geometry, geometry); assert.equal(target.getAttribute('unit_system'), 'imperial'); // CHANGE
}); // CHANGE

test('template creation without source geometry uses the final selected unit preset', async t => { // CHANGE
    const h = fixture(t), source = h.garden('source-without-size', 'No source size'); await h.initialize(source); // CHANGE
    h.attrs(source, { plant_circle_max_per_planting: '55' }); // CHANGE
    const snapshot = h.api.snapshot(source); delete snapshot.settings.geometry; h.api.templates = async () => [snapshot]; // CHANGE
    const target = h.garden('template-size'); h.graph.fireEvent(new h.w.mxEventObject('usl:gardenModuleNeedsSettings', 'cell', target)); // CHANGE
    await until(() => h.dialogs.some(dialog => dialog.panel.dataset.quickstartSurface === 'settings')); // CHANGE
    const panel = h.dialogs.at(-1).panel, select = panel.querySelector('[data-trellis-quickstart="settings-source"]'); // CHANGE
    select.value = select.options[1].value; select.dispatchEvent(new h.w.Event('change')); // CHANGE
    await until(() => panel.querySelector('[data-trellis-quickstart="settings-bed-width"]').value === '1.2'); // CHANGE
    const units = panel.querySelector('[data-trellis-quickstart="settings-units"]'); units.value = 'imperial'; units.dispatchEvent(new h.w.Event('change')); // CHANGE
    panel.querySelector('[data-trellis-quickstart="settings-save"]').click(); await until(() => !panel.isConnected); // CHANGE
    assert.ok(Math.abs(target.geometry.width - 329.184) < 1e-8); assert.ok(Math.abs(target.geometry.height - 658.368) < 1e-8); // CHANGE
    assert.equal(target.getAttribute('city_id'), source.getAttribute('city_id')); assert.equal(target.getAttribute('plant_circle_max_per_planting'), '55'); // CHANGE
}); // CHANGE
test('scoped scheduler reads the embedded data after the active garden changes, with no local SQLite fallback', async t => {
    const h = fixture(t), garden = h.garden('schedule'); await h.initialize(garden);
    for (const name of ['Garden_Scheduler_Shared_Core.js', 'Garden_Scheduler_Annual_Core.js', 'Garden_Scheduler_Perennial_Core.js', 'Garden_Scheduler_Dialog.js']) h.load('plugins/garden_planner_plugins/' + name);
    const scheduler = h.w.USL.scheduler.forGarden(garden), options = await scheduler.listPlantOptions(); assert.ok(options.length > 0);
    const other = h.garden('other'); await h.initialize(other); h.graph.setSelectionCell(other);
    assert.equal((await scheduler.listPlantOptions())[0].id, options[0].id);
    const source = h.api.read(garden), entity = Object.entries(source.bindings).find(([, binding]) => binding.table === 'Plants')[0], original = source.revisions[source.manifests[source.current].heads[entity]];
    const candidate = h.C.publish(source, [h.C.revision(entity, original.kind, { ...original.data, plant_name: 'Embedded-only name' }, false)]), request = h.api.submit(garden, garden, source, candidate);
    h.api.commit(await h.api.preview(garden, request.id, request.changes.filter(item => !item.dependency).map(item => item.entityId)));
    assert.ok((await h.w.USL.scheduler.forGarden(garden).listPlantOptions()).some(option => option.name === 'Embedded-only name'));
    assert.ok(!(await scheduler.listPlantOptions()).some(option => option.name === 'Embedded-only name'), 'an existing view remains pinned');
});

test('private unsent work survives reopening and stays isolated from another active user', async t => { // NEW
    const records = new Map(), storage = { read: async key => structuredClone(records.get(key)), write: async (key, value) => { records.set(key, structuredClone(value)); }, remove: async key => { records.delete(key); } }; // NEW
    const h = fixture(t, storage), garden = h.garden('persistent-draft'); await h.initialize(garden); // NEW
    const base = h.api.read(garden), candidate = changed(h.C, base, { spacing_cm: 123 }); await h.api.putDraft(garden, base, candidate); await h.api.flushDrafts(); h.api.drafts.clear(); // NEW
    h.user.id = 'other'; assert.equal(await h.api.restoreDraft(garden), null); assert.equal(h.api.getDraft(garden), undefined); // NEW
    h.user.id = 'owner'; await h.api.restoreDraft(garden); assert.equal(h.api.getDraft(garden).candidate.current, candidate.current); // NEW
    const context = h.api.sqlContext(garden), opened = await context.bridge.open('', { readOnly: true }), binding = Object.entries(base.bindings).find(([, value]) => value.table === 'Plants')[1]; // NEW
    const rows = (await context.bridge.query(opened.dbId, 'SELECT spacing_cm FROM Plants WHERE plant_id=?', [binding.key.plant_id])).rows; // NEW
    assert.notEqual(rows[0].spacing_cm, 123); await context.bridge.close(opened.dbId); await context.release(); // NEW
}); // NEW

test('selected future planting updates share the acceptance transaction and task failures roll the whole transaction back', async t => { // NEW
    const h = fixture(t), garden = h.garden('recalculation'); await h.initialize(garden); // NEW
    for (const name of ['Garden_Scheduler_Shared_Core.js', 'Garden_Scheduler_Annual_Core.js', 'Garden_Scheduler_Perennial_Core.js', 'Garden_Scheduler_Dialog.js']) h.load('plugins/garden_planner_plugins/' + name); // NEW
    const base = h.api.read(garden), [entity, binding] = Object.entries(base.bindings).find(([, value]) => value.table === 'Plants'); // NEW
    const planting = h.graph.insertVertex(garden, 'future', '', 100, 100, 350, 300, 'tiler_group=1;'); // NEW
    const attrs = { tiler_group: '1', plant_id: binding.key.plant_id, city_id: garden.getAttribute('city_id'), sow_date: '2099-06-15', season_start_year: '2099', method_id: 'direct_sow.field', method_category_id: 'direct_sow', [h.C.PIN]: base.current, spacing_cm: '30', spacing_x_cm: '30', spacing_y_cm: '30', plant_abbr: 'TEST' }; h.attrs(planting, attrs); // CHANGE
    const neighbor = h.graph.insertVertex(garden, 'neighbor', '', 500, 100, 350, 300, 'tiler_group=1;'); h.attrs(neighbor, attrs); const neighborText = neighbor.value.outerHTML, rectangle = [planting.geometry.x, planting.geometry.y, planting.geometry.width, planting.geometry.height]; // NEW
    const candidate = changed(h.C, base, { annual: 1, biennial: 0, perennial: 0, lifespan_years: 1, days_maturity: 30, gdd_to_maturity: null, days_germ: 5, days_transplant: 0, harvest_window_days: 7, tbase_c: 5, tmin_c: 0, topt_low_c: 15, topt_high_c: 25, tmax_c: 40, spacing_cm: 60, spacing_x_cm: 60, spacing_y_cm: 60, yield_per_plant_kg: 2 }); // NEW
    const request = h.api.submit(garden, garden, base, candidate), selected = request.changes.filter(item => !item.dependency).map(item => item.entityId); let fail = true, taskCalls = 0; // NEW
    h.w.USL.tasks = { applySchedulerTaskReplacement(command, options) { taskCalls++; assert.equal(command.plantName, h.C.project(candidate).tables.Plants.find(row => row.plant_id === binding.key.plant_id).plant_name); assert.equal(command.varietyName, ''); assert.equal(options.insideUpdate, true); assert.equal(options.focusCreated, false); if (fail) throw new Error('Injected task reconciliation failure'); } }; // CHANGE: compiled names reach both the failing and retried transaction without a live scheduler context.
    const preview = await h.api.preview(garden, request.id, selected, {}, {}, [planting.id]); assert.equal(preview.recalculations.length, 1); // NEW
    const gardenText = garden.value.outerHTML, plantingText = planting.value.outerHTML; assert.throws(() => h.api.commit(preview), /Injected task/); // NEW
    assert.equal(garden.value.outerHTML, gardenText); assert.equal(planting.value.outerHTML, plantingText); assert.equal(neighbor.value.outerHTML, neighborText); // NEW
    fail = false; h.api.commit(preview); assert.equal(taskCalls, 2); assert.equal(planting.getAttribute(h.C.PIN), h.api.read(garden).current); assert.equal(planting.getAttribute('spacing_cm'), '60'); assert.equal(neighbor.getAttribute(h.C.PIN), base.current); // NEW
    assert.deepEqual([planting.geometry.x, planting.geometry.y, planting.geometry.width, planting.geometry.height], rectangle); assert.equal(neighbor.value.outerHTML, neighborText); // NEW
    h.attrs(neighbor, { actual_yield_kg: '1' }); await assert.rejects(h.api.preview(garden, request.id, selected, {}, {}, [neighbor.id]), /already/); // NEW
    assert.equal(h.C.rowByKey(h.api.read(garden), base.current, 'Plants', binding.key).plant_id, binding.key.plant_id); assert.ok(entity); // NEW
}); // NEW

test('production equipment defaults capture their dependencies and existing irrigation parts retain saved costs', async t => { // NEW
    const h = fixture(t); for (const name of ['Garden_Equipment.js', 'Garden_Irrigation_Planner.js']) h.load('plugins/garden_planner_plugins/' + name); // NEW
    const garden = h.garden('physical-catalogs'); await h.initialize(garden); const base = h.api.read(garden), equipment = h.api.catalog(garden, 'equipment_inventory_json'); // NEW
    assert.ok(equipment.items.length); assert.ok(equipment.items.every(item => item.status === undefined)); assert.ok(h.api.catalog(garden, 'equipment_capability_registry_json').items.length); // NEW
    const catalog = h.api.catalog(garden, 'irrigation_catalog_json'), part = catalog.items.find(item => item.category !== 'pipe_tubing' && Number(item.cost || item.unitCost) > 0); assert.ok(part); // NEW
    const component = h.graph.insertVertex(garden, 'saved-part', '', 50, 50, 150, 34, ''); h.attrs(component, { irrigation_component: '1', irrigation_catalog_part_id: part.id, [h.C.PIN]: base.current }); // NEW
    const changed = h.C.clone(catalog); changed.items.find(item => item.id === part.id).cost = 999; changed.items.find(item => item.id === part.id).unitCost = 999; // NEW
    const candidate = h.C.putCatalog(base, 'irrigation_catalog_json', changed), request = h.api.submit(garden, garden, base, candidate); h.api.commit(await h.api.preview(garden, request.id, request.changes.filter(item => !item.dependency).map(item => item.entityId))); // NEW
    const cost = h.graph.__trellisIrrigationPlanner.__test.partCostForReport(garden, h.api.catalog(garden, 'irrigation_catalog_json'), { partIds: [part.id], componentCellIds: [component.id] }, part.id); // NEW
    assert.equal(cost, Number(part.cost || part.unitCost)); assert.equal(h.api.catalog(garden, 'irrigation_catalog_json').items.find(item => item.id === part.id).cost, 999); // NEW
}); // NEW

test('the send dialog targets another cached page without selecting it and marks that page for serialization', async t => { // NEW
    const h = fixture(t), source = h.garden('page-source'); await h.initialize(source); const sourcePage = { id: 'source-page', root: h.model.getRoot() }, targetPage = { id: 'target-page', root: new h.w.mxGraphModel().getRoot(), getName: () => 'Other page' }; // NEW
    h.ui.currentPage = sourcePage; h.ui.pages = [sourcePage, targetPage]; const target = new h.w.mxCell(); target.id = 'page-target'; h.attrs(target, { garden_module: '1', label: 'Other garden', trellis_owner_user_id: 'owner', [h.C.ATTR]: source.getAttribute(h.C.ATTR) }); targetPage.root.children[0].insert(target); // NEW
    const base = h.api.read(source); await h.api.putDraft(source, base, changed(h.C, base, { spacing_cm: 123 })); h.api.show(source); const panel = h.dialogs.at(-1).panel, recipients = panel.querySelector('select[aria-label="Receiving gardens"]'); // NEW
    for (const option of recipients.options) option.selected = option.textContent.includes('Other garden'); [...panel.querySelectorAll('button')].find(button => button.textContent === 'Send proposal to selected gardens').click(); // NEW
    await until(() => !!target.getAttribute(h.C.PROPOSALS)); assert.equal(h.ui.currentPage, sourcePage); assert.equal(targetPage.needsUpdate, true); assert.equal(h.api.messages(target).requests[0].target.pageId, 'target-page'); assert.equal(h.api.messages(source).requests.length, 0); // NEW
}); // NEW

/** Verified policy updates for the same user must not invalidate a city's in-flight reference handle. */ // NEW
test('same-user policy revalidation retains captured reference views while actor changes release them', async t => { // NEW
    const h = fixture(t), garden = h.garden('reference-lifecycle'); await h.initialize(garden); const context = h.api.sqlContext(garden), { dbId } = await context.bridge.open('', { readOnly: true }); // NEW
    h.w.dispatchEvent(new h.w.CustomEvent('trellisUsersSessionChanged')); const result = await context.bridge.query(dbId, 'SELECT * FROM Cities ORDER BY city_name', []); assert.ok(result.rows.length); // NEW
    h.attrs(garden, { trellis_owner_user_id: 'new-owner' }); h.w.dispatchEvent(new h.w.CustomEvent('trellisUsersSessionChanged')); await assert.rejects(context.bridge.query(dbId, 'SELECT * FROM Cities', []), /garden or active user changed/); // CHANGE: same-actor scope revocation still closes read handles.
    h.attrs(garden, { trellis_owner_user_id: 'owner' }); const next = h.api.sqlContext(garden), opened = await next.bridge.open('', { readOnly: true }); h.user.id = 'viewer'; h.w.dispatchEvent(new h.w.CustomEvent('trellisUsersSessionChanged')); await assert.rejects(next.bridge.query(opened.dbId, 'SELECT * FROM Cities', []), /garden or active user changed/); // NEW
}); // NEW


test('equipment recommendations keep accepted consumer pins isolated from private drafts and later acceptance', async t => { // NEW
    const h = fixture(t); h.load('plugins/garden_planner_plugins/Garden_Equipment.js'); // NEW
    const garden = h.garden('equipment-pins'); await h.initialize(garden); // NEW
    const equipment = h.graph.__trellisEquipment, base = h.api.read(garden), inventory = equipment.readEquipmentInventory(garden); // NEW
    const pruners = inventory.find(item => item.id === 'eq_bypass_pruners'); assert.ok(pruners); // NEW
    pruners.status = 'owned'; h.attrs(garden, { equipment_inventory_json: JSON.stringify({ version: 1, items: inventory }) }); // CHANGE: supply this historical operational fixture explicitly; definition publication cannot create an owned tool.
    const source = h.graph.insertVertex(garden, 'pinned-source', '', 0, 0, 100, 100, ''); // NEW
    h.attrs(source, { tiler_group: '1', plant_id: '1', plant_count: '20', [h.C.PIN]: base.current }); // NEW
    const task = h.graph.insertVertex(garden, 'pinned-task', '', 0, 0, 100, 50, ''); // NEW
    h.attrs(task, { task_type_id: 'pruning', linkedTo: source.id, task_quantity_basis: 'plants', task_quantity_value: '20', task_equipment_ids: JSON.stringify([pruners.id]), task_estimated_hours: '8' }); // NEW
    const before = equipment.recommendForTask(task, garden).estimate.estimatedHours; // NEW
    const edited = equipment.readEquipmentInventory(garden); edited.find(item => item.id === pruners.id).efficiencyEffects[0].multiplier = 0.4; // NEW
    equipment.writeEquipmentInventory(garden, edited); // NEW
    assert.equal(equipment.recommendForTask(task, garden).estimate.estimatedHours, before); // NEW
    const draft = h.api.getDraft(garden); assert.ok(draft); // NEW
    const preview = equipment.recommendForTask(task, garden, { inventory: h.api.catalog(garden, 'equipment_inventory_json', { draft: true }).items, draftPreview: true }); // NEW
    assert.ok(preview.estimate.estimatedHours < before); assert.equal(task.getAttribute('task_estimated_hours'), '8'); // NEW
    const request = h.api.submit(garden, garden, draft.base, draft.candidate); // NEW
    h.api.commit(await h.api.preview(garden, request.id, request.changes.filter(item => !item.dependency).map(item => item.entityId))); // NEW
    assert.equal(equipment.recommendForTask(task, garden).estimate.estimatedHours, before); // NEW
    const currentTask = h.graph.insertVertex(garden, 'current-task', '', 0, 0, 100, 50, ''); // NEW
    h.attrs(currentTask, { task_type_id: 'pruning', task_quantity_basis: 'plants', task_quantity_value: '20', task_equipment_ids: JSON.stringify([pruners.id]) }); // NEW
    assert.ok(equipment.recommendForTask(currentTask, garden).estimate.estimatedHours < before); // NEW
}); // NEW

test('legacy task-type links convert without writes and accepted empty links do not change pinned consumers', async t => { // NEW
    const h = fixture(t); h.load('plugins/garden_planner_plugins/Garden_Equipment.js'); // NEW
    const garden = h.garden('legacy-equipment-links'); await h.initialize(garden); const equipment = h.graph.__trellisEquipment; // NEW
    const base = h.api.read(garden), definitions = h.C.catalog(base, 'equipment_inventory_json'); // NEW
    definitions.items.forEach(item => { delete item.taskTypeLinksVersion; if (item.id === 'eq_bypass_pruners') item.relevantTaskTypes = []; }); // NEW
    const legacy = h.C.putCatalog(base, 'equipment_inventory_json', definitions), request = h.api.submit(garden, garden, base, legacy); // NEW
    h.api.commit(await h.api.preview(garden, request.id, request.changes.filter(item => !item.dependency).map(item => item.entityId))); // NEW
    const pin = h.api.read(garden).current, source = h.graph.insertVertex(garden, 'legacy-pin-source', '', 0, 0, 100, 100, ''); // NEW
    h.attrs(source, { tiler_group: '1', plant_count: '20', [h.C.PIN]: pin }); // NEW
    const task = h.graph.insertVertex(garden, 'legacy-pin-task', '', 0, 0, 100, 50, ''); // NEW
    h.attrs(task, { linkedTo: source.id, task_type_id: 'pruning', task_quantity_basis: 'plants', task_quantity_value: '20', task_equipment_ids: '["eq_bypass_pruners"]', task_estimated_hours: '8' }); // NEW
    const acceptedBefore = garden.value.outerHTML, storedTask = task.value.outerHTML; // NEW
    const recommendation = equipment.recommendForTask(task, garden); // NEW
    assert.ok(recommendation.candidates.some(item => item.equipment.id === 'eq_bypass_pruners')); // NEW
    assert.equal(recommendation.context.inventory.find(item => item.id === 'eq_bypass_pruners').taskTypeLinksVersion, 1); // NEW
    assert.equal(garden.value.outerHTML, acceptedBefore); assert.equal(task.value.outerHTML, storedTask); // NEW
    const edited = equipment.readEquipmentInventory(garden); edited.find(item => item.id === 'eq_bypass_pruners').relevantTaskTypes = []; equipment.writeEquipmentInventory(garden, edited); // NEW
    const draft = h.api.getDraft(garden); assert.ok(draft); // NEW
    const preview = equipment.recommendForTask(task, garden, { inventory: h.api.catalog(garden, 'equipment_inventory_json', { draft: true }).items, draftPreview: true }); // NEW
    assert.equal(preview.candidates.some(item => item.equipment.id === 'eq_bypass_pruners'), false); assert.equal(preview.selected[0].relevant, false); // NEW
    assert.ok(equipment.recommendForTask(task, garden).candidates.some(item => item.equipment.id === 'eq_bypass_pruners')); // NEW
    const update = h.api.submit(garden, garden, draft.base, draft.candidate); // NEW
    h.api.commit(await h.api.preview(garden, update.id, update.changes.filter(item => !item.dependency).map(item => item.entityId))); // NEW
    assert.ok(equipment.recommendForTask(task, garden).candidates.some(item => item.equipment.id === 'eq_bypass_pruners')); // NEW
    const current = h.graph.insertVertex(garden, 'empty-links-task', '', 0, 0, 100, 50, ''); h.attrs(current, { task_type_id: 'pruning' }); // NEW
    assert.equal(equipment.recommendForTask(current, garden).candidates.some(item => item.equipment.id === 'eq_bypass_pruners'), false); // NEW
    assert.equal(task.getAttribute('task_estimated_hours'), '8'); // NEW
    const raw = h.C.catalog(h.api.read(garden), 'equipment_inventory_json', pin).items.find(item => item.id === 'eq_bypass_pruners'); // NEW
    assert.equal(raw.taskTypeLinksVersion, undefined); assert.equal(raw.relevantTaskTypes.length, 0); // NEW
}); // NEW

test('real task series planning changes use one undoable model edit and leave schedule bookings intact', async t => { // NEW
    const h = fixture(t); // NEW
    for (const name of ['Garden_Equipment.js', 'Garden_Scheduler_Shared_Core.js', 'Garden_Scheduler_Annual_Core.js', 'Garden_Scheduler_Perennial_Core.js', 'Garden_Scheduler_Dialog.js']) h.load('plugins/garden_planner_plugins/' + name); // NEW
    const garden = h.garden('planning-undo'); await h.initialize(garden); // NEW
    const source = h.graph.insertVertex(garden, 'planning-undo-source', '', 0, 0, 100, 100, ''); // NEW
    h.attrs(source, { tiler_group: '1', plant_id: '1', plant_count: '20', [h.C.PIN]: h.api.read(garden).current, task_template_json: JSON.stringify({ version: 2, rules: [{ id: 'sow', title: 'Sow', startAnchorStage: 'SOW', repeatMode: 'interval' }] }) }); // NEW
    const taskModule = h.graph.insertVertex(null, 'planning-task-module', '', 0, 0, 1000, 1000, ''); h.attrs(taskModule, { task_module: '1' }); // NEW
    const board = h.graph.insertVertex(taskModule, 'planning-board', '', 0, 0, 700, 400, ''); h.attrs(board, { board_key: 'MAIN_KANBAN_BOARD', task_view_mode: 'FULL' }); // NEW
    const lane = h.graph.insertVertex(board, 'planning-lane', '', 0, 0, 200, 300, ''); h.attrs(lane, { lane_key: 'TODO', status: 'TODO' }); // NEW
    const tasks = [0, 1].map(index => { // NEW
        const task = h.graph.insertVertex(lane, 'planning-card-' + index, '', 0, 0, 160, 80, ''); // NEW
        h.attrs(task, { kanban_card: '1', title: 'Sow', linkedTo: source.id, scheduler_rule_id: 'sow', scheduler_task_key: 'sow::' + index, task_type_id: 'direct_sowing', task_planning_override_json: '{}', task_quantity_basis: 'plants', task_quantity_value: '20', start: '2030-04-01', end: '2030-04-02', schedule_start_minute: '480', schedule_duration_minutes: '90' }); // NEW
        return task; // NEW
    }); // NEW
    h.attrs(source, { linkedTo: tasks.map(task => task.id).join(',') }); // NEW
    h.graph.__trellisModules = { findExistingCompanionTask: cell => cell === garden ? taskModule : null }; // NEW
    h.load('plugins/garden_planner_plugins/Garden_Task_Manager.js'); // NEW
    await new Promise(resolve => setTimeout(resolve, 30)); // NEW: settle initial board repair before measuring the planning command.
    h.undoManager.clear(); // NEW
    const bookings = tasks.map(task => ({ parent: task.parent, x: task.geometry.x, y: task.geometry.y, width: task.geometry.width, height: task.geometry.height, start: task.getAttribute('schedule_start_minute'), duration: task.getAttribute('schedule_duration_minutes') })); // NEW
    const before = source.getAttribute('task_template_json'); // NEW
    await h.graph.__trellisTaskManager.applyTaskPlanningChange(tasks[0], { taskTypeId: 'pruning', equipmentIds: [] }, 'series'); // NEW
    await new Promise(resolve => setTimeout(resolve, 30)); // NEW: metadata changes must not queue a later schedule repair.
    tasks.forEach((task, index) => assert.deepEqual({ parent: task.parent, x: task.geometry.x, y: task.geometry.y, width: task.geometry.width, height: task.geometry.height, start: task.getAttribute('schedule_start_minute'), duration: task.getAttribute('schedule_duration_minutes') }, bookings[index])); // NEW
    assert.equal(JSON.parse(source.getAttribute('task_template_json')).rules[0].taskTypeId, 'pruning'); // NEW
    assert.ok(tasks.every(task => task.getAttribute('task_type_id') === 'pruning')); // NEW
    for (const task of tasks) assert.equal(task.getAttribute('start'), '2030-04-01'); // NEW
    h.undoManager.undo(); assert.equal(source.getAttribute('task_template_json'), before); assert.ok(tasks.every(task => task.getAttribute('task_type_id') === 'direct_sowing')); // NEW
    h.undoManager.redo(); assert.ok(tasks.every(task => task.getAttribute('task_type_id') === 'pruning')); // NEW
}); // NEW
