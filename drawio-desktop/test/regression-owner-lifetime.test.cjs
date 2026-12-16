/** Activate lazy resources before exercising actual native graph destruction. */
const test = require('node:test'), assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'), path = require('node:path'); // NEW
const { loadPlantTilerMxGraph } = require('./helpers/plant-tiler-mxgraph-harness.cjs'); // NEW
const plugins = path.resolve(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins'); // NEW
const load = (w, name) => w.eval(fs.readFileSync(path.join(plugins, name), 'utf8')); // NEW

test('nested occupancy keeps its direct parent when a smaller sibling bed overlaps', t => { // NEW
    const h = loadPlantTilerMxGraph(); t.after(() => h.close()); const w = h.window, bed = h.bed(200, 300); // NEW
    const value = w.mxUtils.createXmlDocument().createElement('object'); // NEW
    for (const [key, text] of Object.entries({ tiler_group: '1', plant_name: 'Crop', plant_count: '1', sow_date: '2026-04-01', harvest_end: '2026-05-01' })) value.setAttribute(key, text); // NEW
    const group = h.graph.insertVertex(bed, 'nested-overlap', value, 10, 10, 40, 40); // NEW
    w.requestAnimationFrame = () => 1; w.cancelAnimationFrame = () => {}; // NEW
    load(w, 'Bed_Succession_Navigator.js'); const api = h.graph.__trellisBedSuccessionNavigator; // NEW
    const read = () => api.getSelectedBedOccupancy(group); // NEW
    assert.equal(read().bedId, bed.id); const sibling = h.bed(100, 100); // NEW
    assert.equal(read().bedId, bed.id); assert.deepEqual(Array.from(read().items, item => item.cellId), [group.id]); // NEW
    h.undoManager.undo(); assert.equal(read().bedId, bed.id); h.undoManager.redo(); assert.equal(read().bedId, bed.id); // NEW
    const geo = sibling.geometry.clone(); geo.x = 700; h.graph.model.setGeometry(sibling, geo); assert.equal(read().bedId, bed.id); // NEW
}); // NEW

test('queued Garden Settings cannot report through a destroyed owner', async t => { // NEW
    const h = loadPlantTilerMxGraph(); t.after(() => h.close()); const jobs = new Map(), errors = []; let sequence = 10000; // NEW
    const timeout = h.window.setTimeout.bind(h.window), clear = h.window.clearTimeout.bind(h.window); // NEW
    h.window.setTimeout = (fn, ms, ...args) => ms === 0 ? (jobs.set(++sequence, () => fn(...args)), sequence) : timeout(fn, ms, ...args); // NEW
    h.window.clearTimeout = id => { if (!jobs.delete(id)) clear(id); }; h.ui.handleError = error => errors.push(error.message); // NEW
    h.graph.fireEvent(new h.window.mxEventObject('usl:gardenModuleNeedsSettings', 'cell', h.moduleCell)); // NEW
    const callbacks = [...jobs.values()]; assert.ok(callbacks.length); h.graph.destroy(); // NEW
    for (const callback of callbacks) await callback(); await new Promise(resolve => setImmediate(resolve)); // NEW
    assert.deepEqual(errors, []); assert.equal(jobs.size, 0); // NEW
}); // NEW

test('lazy Scheduler preference controllers release callbacks and identity subscriptions', t => { // NEW
    const h = loadPlantTilerMxGraph(); t.after(() => h.close()); const w = h.window, live = [], identity = new Set(); // NEW
    const add = w.addEventListener, remove = w.removeEventListener; // NEW
    w.addEventListener = function (name, handler, ...args) { live.push({ name, handler }); return add.call(this, name, handler, ...args); }; // NEW
    w.removeEventListener = function (name, handler, ...args) { const i = live.findIndex(item => item.name === name && item.handler === handler); if (i >= 0) live.splice(i, 1); return remove.call(this, name, handler, ...args); }; // NEW
    w.trellisIdentity = { getSession: async () => null, onStatus(handler) { identity.add(handler); return () => identity.delete(handler); } }; // NEW
    w.__TRELLIS_PLANTING_SCHEDULER_TEST__ = true; // NEW
    for (const name of ['Garden_Scheduler_Shared_Core.js', 'Garden_Scheduler_Annual_Core.js', 'Garden_Scheduler_Perennial_Core.js', 'Garden_Scheduler_Dialog.js']) load(w, name); // NEW
    const hooks = w.__TRELLIS_PLANTING_SCHEDULER_TEST_HOOKS__, beforeEditor = new Set(h.ui.editor.eventListeners || []); let delivered = 0; // NEW
    const crops = hooks.installCropSectionPreferences(), tasks = hooks.installTaskPanelPreferences(); crops.subscribe(() => delivered++); tasks.subscribe(() => delivered++); // NEW
    assert.equal(hooks.installCropSectionPreferences(), crops); assert.equal(hooks.installTaskPanelPreferences(), tasks); // NEW: repeated initialization reuses each owner-local controller.
    const editorHandlers = (h.ui.editor.eventListeners || []).filter(value => typeof value === 'function' && !beforeEditor.has(value)); assert.equal(editorHandlers.length, 2); // NEW
    assert.equal(identity.size, 2); h.graph.destroy(); w.dispatchEvent(new w.Event('trellisUsersSessionChanged')); // NEW
    assert.ok(editorHandlers.every(handler => !(h.ui.editor.eventListeners || []).includes(handler))); // NEW
    assert.deepEqual(live.map(item => item.name), []); assert.equal(identity.size, 0); assert.equal(delivered, 0); // NEW
    assert.throws(() => hooks.installCropSectionPreferences(), /closed|destroy/i); // NEW
    assert.throws(() => hooks.installTaskPanelPreferences(), /closed|destroy/i); // NEW
}); // NEW

test('Equipment disposal removes the modal focus trap without restoring retired focus', t => { // NEW
    const h = loadPlantTilerMxGraph(); t.after(() => h.close()); const w = h.window, listeners = new Set(); // NEW
    const add = w.document.addEventListener, remove = w.document.removeEventListener; // NEW
    w.document.addEventListener = function (name, fn, ...args) { if (name === 'focusin') listeners.add(fn); return add.call(this, name, fn, ...args); }; // NEW
    w.document.removeEventListener = function (name, fn, ...args) { if (name === 'focusin') listeners.delete(fn); return remove.call(this, name, fn, ...args); }; // NEW
    h.ui.menus = { get: () => null }; load(w, 'Garden_Equipment.js'); // NEW
    h.graph.__trellisEquipment.openDialog(h.moduleCell, { detached: true, snapshot: { canEdit: true, equipment: { items: [] }, taskTypes: { items: [] }, capabilities: { items: [] } } }); // NEW
    assert.equal(listeners.size, 1); h.graph.destroy(); // NEW
    assert.equal(listeners.size, 0); assert.equal(w.document.querySelector('.trellis-eq-overlay'), null); // NEW
    const outside = w.document.createElement('button'); w.document.body.append(outside); outside.focus(); assert.equal(w.document.activeElement, outside); // NEW
}); // NEW

test('Settings opening that already awaits loading cannot resume after destruction', async t => { // NEW
    const h = loadPlantTilerMxGraph(); t.after(() => h.close()); const errors = [], jobs = []; let release, entered; // NEW
    const ready = new Promise(resolve => { release = resolve; }), started = new Promise(resolve => { entered = resolve; }); // NEW
    h.window.TrellisLoading = { begin() { entered(); return { ready, finish: async () => {} }; } }; h.ui.handleError = error => errors.push(error.message); // NEW
    const timeout = h.window.setTimeout.bind(h.window); h.window.setTimeout = (fn, ms, ...args) => ms === 0 ? (jobs.push(() => fn(...args)), jobs.length) : timeout(fn, ms, ...args); // NEW
    h.graph.fireEvent(new h.window.mxEventObject('usl:gardenModuleNeedsSettings', 'cell', h.moduleCell)); // NEW
    const opening = jobs.shift()(); await started; h.graph.destroy(); release(); await opening; assert.deepEqual(errors, []); // NEW
}); // NEW

test('disposing one Scheduler leaves another editor in the same window subscribed', t => { // NEW
    const h = loadPlantTilerMxGraph(); t.after(() => h.close()); const w = h.window, subscribers = new Set(), registrations = []; // NEW
    w.__TRELLIS_PLANTING_SCHEDULER_TEST__ = true; w.trellisIdentity = { getSession: async () => null, onStatus(fn) { subscribers.add(fn); return () => subscribers.delete(fn); } }; // NEW
    const originalDraw = w.Draw; w.Draw = { loadPlugin(fn) { registrations.push(fn); } }; // NEW
    for (const name of ['Garden_Scheduler_Shared_Core.js', 'Garden_Scheduler_Annual_Core.js', 'Garden_Scheduler_Perennial_Core.js', 'Garden_Scheduler_Dialog.js']) load(w, name); // NEW
    w.Draw = originalDraw; registrations[0](h.ui); const first = w.__TRELLIS_PLANTING_SCHEDULER_TEST_HOOKS__; // NEW
    first.installCropSectionPreferences(); first.installTaskPanelPreferences(); // NEW
    const otherGraph = new w.mxGraph(w.document.createElement('div')); t.after(() => otherGraph.destroy()); // NEW
    const otherUi = require('./helpers/preview-history-ui.cjs').createPreviewHistoryUi(w, otherGraph, new w.mxUndoManager()); // NEW
    Object.setPrototypeOf(otherUi.editor, w.mxEventSource.prototype); registrations[0](otherUi); const second = w.__TRELLIS_PLANTING_SCHEDULER_TEST_HOOKS__; // NEW
    let delivered = 0; second.installCropSectionPreferences().subscribe(() => delivered++); second.installTaskPanelPreferences().subscribe(() => delivered++); // NEW
    assert.equal(subscribers.size, 4); h.graph.destroy(); h.graph.destroy(); assert.equal(subscribers.size, 2); // NEW
    w.dispatchEvent(new w.Event('trellisUsersSessionChanged')); assert.equal(delivered, 2); otherGraph.destroy(); assert.equal(subscribers.size, 0); // NEW
}); // NEW

for (const rejects of [false, true]) test('Settings reference completion is silent after disposal; rejects: ' + rejects, async t => { // NEW
    const h = loadPlantTilerMxGraph(); t.after(() => h.close()); const w = h.window, messages = [], jobs = []; let settle, entered; // NEW
    const started = new Promise(resolve => { entered = resolve; }), pending = new Promise((resolve, reject) => { settle = rejects ? reject : resolve; }); // NEW
    h.moduleCell.value.setAttribute('trellis_reference_pending', '1'); // NEW
    w.TrellisProjectLocation = { readCatalog: () => null, read: () => null, prepareCatalog: () => { throw Error('obsolete catalog preparation'); } }; // NEW
    w.TrellisReferenceCore = { capture: () => { throw Error('obsolete capture'); } }; // NEW
    h.graph.__trellisReferences = { initialize: async () => null, sqlContext: () => ({ store: null, release: async () => {} }), request: () => { entered(); return pending; } }; // NEW
    w.mxUtils.alert = message => messages.push(message); h.ui.handleError = error => messages.push(error.message); // NEW
    const timeout = w.setTimeout.bind(w); w.setTimeout = (fn, ms, ...args) => ms === 0 ? (jobs.push(() => fn(...args)), jobs.length) : timeout(fn, ms, ...args); // NEW
    h.graph.fireEvent(new w.mxEventObject('usl:gardenModuleNeedsSettings', 'cell', h.moduleCell)); // NEW
    const opening = jobs.shift()(); await started; h.graph.destroy(); settle(rejects ? Error('late defaults failure') : { snapshot: {} }); await opening; // NEW
    assert.deepEqual(messages, []); assert.equal(w.document.querySelector('[role="dialog"]'), null); // NEW
}); // NEW

test('rotated overlapping beds retain nested ownership in Scheduler turnover checks and standalone fallback', t => { // NEW
    const h = loadPlantTilerMxGraph(); t.after(() => h.close()); const w = h.window, bed = h.bed(200, 300, 30), values = []; // NEW
    for (const id of ['source', 'blocking']) { const v = w.mxUtils.createXmlDocument().createElement('object'); for (const [key, text] of Object.entries({ tiler_group: '1', plant_name: 'Crop', plant_count: '1', sow_date: '2026-04-01', harvest_end: '2026-05-01' })) v.setAttribute(key, text); values.push(h.graph.insertVertex(bed, id, v, 10, 10, 40, 40)); } // NEW
    const sibling = h.bed(100, 100, 30); w.requestAnimationFrame = () => 1; w.cancelAnimationFrame = () => {}; load(w, 'Bed_Succession_Navigator.js'); // NEW
    w.__TRELLIS_PLANTING_SCHEDULER_TEST__ = true; for (const name of ['Garden_Scheduler_Shared_Core.js', 'Garden_Scheduler_Annual_Core.js', 'Garden_Scheduler_Perennial_Core.js', 'Garden_Scheduler_Dialog.js']) load(w, name); // NEW
    const hooks = w.__TRELLIS_PLANTING_SCHEDULER_TEST_HOOKS__, fits = () => hooks.turnoverComputedWindowFitsSourceCluster(values[0], { startISO: '2026-04-10', endISO: '2026-04-20' }, h.graph); // NEW
    assert.equal(fits(), false); const resolver = h.graph.__trellisBedTransforms; delete h.graph.__trellisBedTransforms; assert.equal(fits(), false); h.graph.__trellisBedTransforms = resolver; // NEW
    h.graph.model.remove(sibling); assert.equal(fits(), false); h.graph.model.remove(values[1]); assert.equal(fits(), true); h.undoManager.undo(); assert.equal(fits(), false); // NEW
}); // NEW

test('stale starter Settings release prepared contexts and hand off cancellation', async t => { // NEW
    const h = loadPlantTilerMxGraph(); t.after(() => h.close()); const w = h.window, messages = []; let release, entered, releases = 0; // NEW
    const pending = new Promise(resolve => { release = resolve; }), started = new Promise(resolve => { entered = resolve; }); h.moduleCell.value.setAttribute('trellis_reference_pending', '1'); // NEW
    w.TrellisProjectLocation = { readCatalog: () => null, read: () => null }; w.TrellisReferenceCore = {}; w.mxUtils.alert = message => messages.push(message); // NEW
    h.graph.__trellisReferences = { initialize: async () => null, sqlContext: () => ({ store: null, release: async () => { releases++; } }), request: () => { entered(); return pending; } }; // NEW
    const opening = h.graph.__trellisStarterSettings.open(h.moduleCell, { isCurrent: () => true, assertCurrent() {} }, completed => messages.push(completed)); // NEW
    await started; h.graph.destroy(); release({ snapshot: {} }); await opening; assert.equal(releases, 1); assert.deepEqual(messages, [false]); // NEW
}); // NEW

test('disposed Settings settle the production starter initializer handoff as cancelled', async t => { // NEW
    const h = loadPlantTilerMxGraph(); t.after(() => h.close()); let release, entered, finish, result = 'pending'; // NEW
    const ready = new Promise(resolve => { release = resolve; }), started = new Promise(resolve => { entered = resolve; }), completed = new Promise(resolve => { finish = resolve; }); // NEW
    h.window.TrellisLoading = { begin() { entered(); return { ready, finish: async () => {} }; } }; // NEW
    const preparing = h.graph.__trellisStarterSettings.open(h.moduleCell, { isCurrent: () => true, assertCurrent() {} }, finish); // NEW
    const initialization = preparing.then(() => completed).then(value => { result = value; }); // NEW: initializeStarter awaits preparation and then this close result (trellis-garden-home.js).
    await started; h.graph.destroy(); release(); await preparing; for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve)); // NEW
    assert.equal(result, false); await initialization; // NEW
}); // NEW
