const test = require('node:test'); // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const path = require('node:path'); // NEW
const { loadPlantTilerMxGraph } = require('./helpers/plant-tiler-mxgraph-harness.cjs'); // NEW
const plugins = path.resolve(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins'); // NEW

/** Count actual window registrations and live preference subscriptions, without replacing delivery. */ // NEW
function track(window, ui) { // NEW
    window.TrellisLocalView.install(ui); window.TrellisEditContext.install(ui); window.TrellisPreferences.gardenView(ui); // NEW: initialize shared host owners before measuring plugin-specific resources.
    window.TrellisPerformance.install(ui); // NEW: shared Settings owner is measured separately from the planting plugin.
    window.document.querySelectorAll(':hover,:active'); window.document.body.matches(':hover'); // NEW: prime jsdom's lazy pseudo-class instrumentation.
    window.getComputedStyle(window.document.body); // NEW: initialize jsdom's selector listeners before counting plugin resources.
    const listeners = [], subscriptions = new Set(); // NEW
    const capture = options => typeof options === 'boolean' ? options : !!options?.capture; // NEW
    for (const target of [window, window.document]) { // NEW
        const add = target.addEventListener, remove = target.removeEventListener; // NEW
        target.addEventListener = function (name, callback, options) { // NEW
            if (!listeners.some(item => item.target === target && item.name === name && item.callback === callback && item.capture === capture(options))) listeners.push({ target, name, callback, capture: capture(options) }); // NEW
            return add.apply(this, arguments); // NEW
        }; // NEW
        target.removeEventListener = function (name, callback, options) { // NEW
            const index = listeners.findIndex(item => item.target === target && item.name === name && item.callback === callback && item.capture === capture(options)); // NEW
            if (index >= 0) listeners.splice(index, 1); return remove.apply(this, arguments); // NEW
        }; // NEW
    } // NEW
    const prefs = window.TrellisPreferences.install(ui), subscribe = prefs.subscribe; // NEW
    prefs.subscribe = function (callback) { const off = subscribe.apply(this, arguments); subscriptions.add(callback); return () => { subscriptions.delete(callback); off(); }; }; // NEW
    return { listeners, subscriptions }; // NEW
} // NEW

for (const name of ['Planting_Group.js', 'Modules_Standalone.js', 'Vertex_Linking_Standalone.js', 'Deep_Click_Through.js', 'Garden_Beds.js', 'Garden_Dashboard.js', 'Garden_Roadmap_Manager.js', 'Garden_Task_Manager.js', 'Trellis_Users.js', 'Garden_Quickstart.js', 'Garden_Scheduler_Dialog.js', 'Garden_Irrigation_Planner.js', 'Trellis_API_Keys.js']) { // NEW
    test(name + ' releases window listeners and preference subscribers on native graph destruction', t => { // NEW
        let resources; // NEW
        const h = loadPlantTilerMxGraph(name === 'Planting_Group.js' ? { beforePlugin({ window, ui }) { resources = track(window, ui); } } : {}); // NEW
        t.after(() => h.close()); // NEW
        const { window, graph, ui } = h; // NEW
        ui.menus = { get: () => null }; ui.showDialog = () => {}; ui.destroyFunctions = []; // NEW: host ownership hooks, with actual native graph teardown below.
        const identity = new Set(); window.trellisIdentity = { getSession: async () => null, onStatus(callback) { const entry = { kind: 'status', callback }; identity.add(entry); return () => identity.delete(entry); }, onLocked(callback) { const entry = { kind: 'locked', callback }; identity.add(entry); return () => identity.delete(entry); } }; // NEW
        window.trellisApiKeys = { status: async () => ({ providers: { openai: 'missing', fdc: 'missing' } }) }; // NEW
        window.TrellisPreferences.install(ui).context(); const sharedIdentity = new Set(identity); // NEW: the window's shared identity adapter is outside an individual plugin's lifetime.
        if (name !== 'Planting_Group.js') { // NEW
            if (name === 'Garden_Roadmap_Manager.js') window.eval(fs.readFileSync(path.join(plugins, 'Garden_Roadmap_Core.js'), 'utf8')); // NEW
            if (name === 'Trellis_Users.js') window.eval(fs.readFileSync(path.join(plugins, '../../js/trellis-permission-core.js'), 'utf8')); // NEW
            if (name === 'Garden_Quickstart.js') for (const dependency of ['trellis-narration-catalog.js', 'trellis-quickstart-catalog.js']) window.eval(fs.readFileSync(path.join(plugins, '../../js', dependency), 'utf8')); // NEW
            if (name === 'Garden_Quickstart.js') window.TrellisNarration = { stop() {} }; // NEW: speech service boundary; disposal still uses the production guide controller.
            if (name === 'Garden_Irrigation_Planner.js') require('./helpers/native-catalog-fixture.cjs').installNativeCatalogFixture({ window }, graph, h.moduleCell); // NEW: explicit catalogue adapter; SQL scope disposal is tested with the real service separately.
            resources = track(window, ui); window.eval(fs.readFileSync(path.join(plugins, name), 'utf8')); // NEW
        } // NEW
        if (name === 'Garden_Irrigation_Planner.js') graph.__trellisIrrigationPlanner.openIrrigationMode(h.moduleCell, { preserveViewport: true }); // NEW: actual mode disposal must remove active drag listeners too.
        assert.ok(resources.listeners.length || resources.subscriptions.size || identity.size, 'fixture reached resource installation'); // NEW
        graph.destroy(); // NEW: deliberately do not fire the unrelated mxWindow DESTROY event or invoke exposed test disposers.
        assert.deepEqual(resources.listeners.map(item => item.name), [], 'retired editor retains window/document listeners'); // NEW
        assert.equal(resources.subscriptions.size, 0, 'retired editor retains preference subscriptions: ' + [...resources.subscriptions].map(String).join('\n')); // NEW
        assert.deepEqual([...identity].filter(entry => !sharedIdentity.has(entry)).map(entry => entry.kind + ': ' + String(entry.callback)), [], 'retired editor retains native identity subscriptions'); // NEW
    }); // NEW
} // NEW

test('Dashboard cancels startup focus queued before native graph disposal', t => { // NEW
    const h = loadPlantTilerMxGraph(), { window, graph, ui } = h; t.after(() => h.close()); // NEW
    const pending = new Map(); let sequence = 10000; window.setTimeout = (callback, delay) => (pending.set(++sequence, { callback, delay }), sequence); window.clearTimeout = id => pending.delete(id); // NEW
    ui.getCurrentFile = () => ({}); ui.menus = { get: () => null }; window.eval(fs.readFileSync(path.join(plugins, 'Garden_Dashboard.js'), 'utf8')); // NEW
    assert.ok([...pending.values()].some(timer => timer.callback.name === 'runStartupGardenFocusOnce')); graph.destroy(); // NEW
    assert.equal([...pending.values()].filter(timer => timer.callback.name === 'runStartupGardenFocusOnce').length, 0); // NEW
}); // NEW
