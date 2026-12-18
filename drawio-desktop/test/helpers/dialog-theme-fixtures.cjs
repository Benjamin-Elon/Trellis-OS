/** Build production forms with deterministic data for Chromium palette and contrast checks. */ // NEW
const fs = require('node:fs'); // NEW
const path = require('node:path'); // NEW
const vm = require('node:vm'); // NEW
const assert = require('node:assert/strict'); // NEW
const { assertButtonContract } = require('./button-contract.cjs'); // CHANGE
const { loadSchedulerHooks, makePlant, makeCity } = require('./garden-scheduler-harness.cjs'); // NEW
const detailsHarness = require('./object-details-harness.cjs'); // NEW
const webapp = path.resolve(__dirname, '../../drawio/src/main/webapp'); // NEW

/** Reuse the complete scheduler builder and its existing in-memory reference-data boundary. */ // NEW
async function schedulerSnapshot(shared, output) { // NEW
    let plant, city, dialog, onClose; // NEW
    const method = { method_id: 'direct_sow.field', method_category_id: 'direct_sow', method_name: 'Field direct sow', tasks_required_json: '{"sow":true,"prep":true}' }; // NEW
    const fixtureGraph = {}; // CHANGE: the production plugin and UI share the same graph boundary.
    const api = loadSchedulerHooks({ graph: fixtureGraph, dbBridge: { resolvePath: async () => ({ dbPath: 'theme-fixture' }), open: async () => ({ dbId: 'theme-fixture' }), close: async () => ({}), exec: async () => ({}), query: async (_id, sql) => { // CHANGE
        let rows = []; // NEW
        if (/FROM\s+Plants\b/i.test(sql)) rows = [plant]; // NEW
        else if (/FROM\s+Cities\b/i.test(sql)) rows = [city]; // NEW
        else if (/FROM\s+PlantAllowedMethodCategories\b/i.test(sql)) rows = [{ plant_id: 1, method_category_id: 'direct_sow', method_category_name: 'Direct sow' }]; // NEW
        else if (/FROM\s+PlantingMethods\b/i.test(sql)) rows = [method]; // NEW
        else if (/FROM\s+PlantVarieties\b/i.test(sql)) rows = [{ plant_id: 1, variety_id: 7, variety_name: 'Butterhead', overrides_json: '{}' }]; // NEW
        return { rows }; // NEW
    } } }); // NEW
    plant = makePlant(api, { plant_name: 'Lettuce', default_planting_method: method.method_id, default_planting_method_category: 'direct_sow', spacing_cm: 30 }); city = makeCity(api); city.city_id = 1; // NEW
    const w = api.__testWindow, doc = w.document; // NEW
    vm.runInNewContext(shared, { window: w, document: doc, Draw: { loadPlugin() {} } }); // NEW
    vm.runInNewContext(fs.readFileSync(path.join(webapp, 'js/trellis-reference-core.js'), 'utf8'), { window: w }); let referenceId = 0; const references = w.TrellisReferenceCore.capture({ schema: {}, tables: {} }, null, {}, () => 'theme-reference-' + ++referenceId); // CHANGE: optional recipe catalogs live in a real native garden store.
    const garden = { id: 'module', getAttribute: key => key === w.TrellisReferenceCore.ATTR ? JSON.stringify(references) : key === 'garden_module' ? '1' : null }, bed = { id: 'bed', parent: garden, getAttribute: key => key === 'garden_bed' ? '1' : null, getGeometry: () => ({ x: 0, y: 0, width: 200, height: 100 }) }, root = { children: [] }; // CHANGE
    const graph = Object.assign(fixtureGraph, { getModel: () => ({ getParent: cell => cell?.parent, getRoot: () => root, getCell: () => null, getChildCount: () => 0, getChildAt: () => null }), getSelectionCell: () => bed, __trellisBedSuccessionNavigator: { getSelectedClusterOccupancy: () => ({ items: [] }) } }); // CHANGE
    graph.__trellisReferences = { gardenFor: () => garden, activeGarden: () => garden, read: () => references, catalog: (_garden, key) => w.TrellisReferenceCore.catalog(references, key) }; // CHANGE
    const ui = { editor: { graph }, showDialog(node, _width, _height, _modal, _closable, close) { dialog = node; onClose = close; doc.body.append(node); }, hideDialog() { dialog?.remove(); onClose?.(); } }; // NEW
    const draft = { allocationYear: 2026, moduleCell: garden, bed, bedProfile: null, city, crop: { plantId: '1', varietyId: '7', label: 'Lettuce — Butterhead', method: method.method_id }, plantResolution: { ok: true, plant, plantId: '1', varietyId: '7', varietyName: 'Butterhead' }, actionStartISO: '2026-04-01', targetDemandStartISO: '2026-05-01', targetDemandEndISO: '2026-05-08' }; // NEW
    try { // NEW
        const pending = api.openAllocationScheduleDialog(ui, draft, { previewOnly: true, defaultStatus: { complete: true, missing: [] } }); // NEW
        for (let attempt = 0; !dialog && attempt < 300; attempt++) await new Promise(resolve => setTimeout(resolve, 20)); // NEW
        assert.ok(dialog, 'production Scheduler dialog opens'); assertButtonContract(dialog); // CHANGE
        fs.writeFileSync(path.join(output, 'scheduler.html'), '<!doctype html>' + doc.documentElement.outerHTML); // NEW
        ui.hideDialog(); await pending; // NEW
    } finally { doc.defaultView.close(); } // NEW
} // NEW

/** Real mxGraph controllers provide the floating details panel and Task Manager hours form. */ // NEW
async function panelSnapshots(t, shared, output) { // NEW
    const h = detailsHarness(t, { overlayVisibility: true }), w = h.w, doc = w.document; // NEW
    vm.runInNewContext(shared, { window: w, document: doc, Draw: { loadPlugin() {} } }); // NEW
    const cell = h.vertex('theme-details', '<p>Review the planting plan and record observations here.</p>'); // NEW
    h.graph.setSelectionCell(cell); h.controller.refresh(); await h.tick(); // NEW
    assert.ok(h.input(cell)); fs.writeFileSync(path.join(output, 'object-details.html'), '<!doctype html>' + doc.documentElement.outerHTML); // NEW
    h.controller.destroy(); // NEW
    const actions = new Map(); h.ui.actions = { get: key => actions.get(key), addAction(key, funct) { const action = { funct }; actions.set(key, action); return action; } }; // NEW
    h.ui.showDialog = (node, width, height) => { const shell = doc.createElement('div'); shell.className = 'geDialog'; shell.style.cssText = 'position:fixed;left:24px;top:24px;padding:12px;width:' + width + 'px;height:' + height + 'px;overflow:auto'; shell.append(node); doc.body.append(shell); h.ui.dialog = { container: shell }; }; // NEW
    h.ui.hideDialog = () => h.ui.dialog?.container.remove(); // NEW
    w.eval(require('./fixture-source.cjs').pluginRuntime());
    w.eval(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Garden_Task_Manager.js'), 'utf8')); // NEW
    const module = h.vertex('theme-tasks', null, { task_module: '1', label: 'Garden tasks' }); // NEW
    const result = h.graph.__trellisTaskManager.ensureMainBoardInTaskModule(module), board = result?.board || result; // NEW
    assert.ok(board?.id, 'production task board exists'); h.graph.setSelectionCell(board); await h.tick(); // NEW
    const edit = [...doc.querySelectorAll('.trellis-task-board-header-controls button')].find(button => button.textContent === 'Edit Hours'); // NEW
    assert.ok(edit, 'production task-board hours action exists'); edit.click(); // NEW
    assert.ok(doc.querySelector('.trellis-task-hours-dialog')); fs.writeFileSync(path.join(output, 'task-manager.html'), '<!doctype html>' + doc.documentElement.outerHTML); h.ui.hideDialog(); // NEW
    for (const file of ['js/trellis-reference-core.js', 'plugins/garden_planner_plugins/Trellis_Allocation_Core.js', 'plugins/garden_planner_plugins/Trellis_Seeds_Core.js', 'plugins/garden_planner_plugins/Trellis_Inventories.js']) w.eval(fs.readFileSync(path.join(webapp, file), 'utf8')); // NEW
    let counter = 0; const references = w.TrellisReferenceCore.capture({ schema: { Plants: { columns: [{ name: 'plant_id', type: 'INTEGER', pk: 1 }, { name: 'plant_name', type: 'TEXT', pk: 0 }], pk: ['plant_id'], foreignKeys: [] } }, tables: { Plants: [{ plant_id: 1, plant_name: 'Tomato' }] } }, null, {}, () => 'theme-ref-' + ++counter), cropRef = Object.keys(references.bindings)[0]; // NEW
    w.trellisInventories = { list: async () => ({ gardens: [{ diagramId: 'theme', pageId: 'page', gardenId: 'garden', name: 'Kitchen garden' }] }), read: async () => ({ seeds: w.TrellisSeedsCore.normalize({ version: 1, initialized: true, items: [{ cropRef, seeds: 100 }] }), references, plans: {}, canEdit: true }) }; // NEW
    await w.TrellisInventories.openSeeds(); assert.ok(doc.querySelector('[role=dialog]')); fs.writeFileSync(path.join(output, 'inventories.html'), '<!doctype html>' + doc.documentElement.outerHTML); // NEW
} // NEW

module.exports = { schedulerSnapshot, panelSnapshots }; // NEW
