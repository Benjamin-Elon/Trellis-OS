/** Shared owner disposal must release native subscriptions rather than relying on mxWindow events. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'); // NEW
const { loadPlantTilerMxGraph } = require('./helpers/plant-tiler-mxgraph-harness.cjs'); // NEW

test('shared local-view and edit-context owners remove window callbacks on native destruction', t => { // NEW
    const listeners = []; // NEW
    const h = loadPlantTilerMxGraph({ beforePlugin({ window }) { // NEW
        const add = window.addEventListener, remove = window.removeEventListener; // NEW
        window.addEventListener = function (name, callback, options) { listeners.push({ name, callback }); return add.apply(this, arguments); }; // NEW
        window.removeEventListener = function (name, callback, options) { const index = listeners.findIndex(entry => entry.name === name && entry.callback === callback); if (index >= 0) listeners.splice(index, 1); return remove.apply(this, arguments); }; // NEW
    } }); t.after(() => h.close()); // NEW
    h.graph.destroy(); assert.deepEqual(listeners.map(entry => entry.name), []); // NEW
}); // NEW

test('shared preference projections and performance owners unsubscribe independently', t => { // NEW
    const subscriptions = new Set(); let prefs, notifications = 0; // NEW
    const h = loadPlantTilerMxGraph({ beforePlugin({ window, ui, graph }) { // NEW
        prefs = window.TrellisPreferences.install(ui); const subscribe = prefs.subscribe; // NEW
        prefs.subscribe = function (callback) { const off = subscribe.apply(this, arguments); subscriptions.add(callback); return () => { subscriptions.delete(callback); off(); }; }; // NEW
        window.TrellisPreferences.gardenView(ui); window.TrellisLocalView.install(ui); window.TrellisPerformance.install(ui); // NEW
        ui.diagramContainer = graph.container; window.TrellisPreferences.subscribeEditorPreferences(ui, () => {}); // NEW
    } }); t.after(() => h.close()); // NEW
    const notification = () => notifications++; prefs.subscribe(notification); h.graph.destroy(); // NEW
    // A caller subscription belongs to the base preference owner; projection subscriptions have their own unsubscribe contracts. // NEW
    const projectionCallbacks = [...subscriptions].filter(callback => callback !== notification); // NEW
    assert.deepEqual(projectionCallbacks.map(String), []); // NEW
    h.window.TrellisPreferences.global().bucket('disposal-verification', [], { global: true }).patch({ value: 1 }); // NEW
    assert.equal(notifications, 0, 'a retired preference owner must not receive window-wide publication'); // NEW
}); // NEW

test('an asynchronous edit prepared before native destruction cannot write to its retired model', async t => { // NEW
    const h = loadPlantTilerMxGraph(); t.after(() => h.close()); let release, prepared; const original = h.window.mxUtils.getXml(h.moduleCell.value); // NEW
    const gate = new Promise(resolve => { release = resolve; }), entered = new Promise(resolve => { prepared = resolve; }); // NEW
    const pending = h.graph.__trellisEditContext.commit({ id: 'retired-editor', cells: [h.moduleCell], prepare: async () => { // NEW
        prepared(); await gate; return { apply() { const value = h.moduleCell.value.cloneNode(true); value.setAttribute('retired_write', '1'); h.graph.model.setValue(h.moduleCell, value); } }; // NEW
    } }); await entered; h.graph.destroy(); release(); const result = await pending; // NEW
    assert.equal(result.status, 'stale'); assert.equal(h.window.mxUtils.getXml(h.moduleCell.value), original); // NEW
}); // NEW
