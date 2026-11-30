/** Settings preference orchestration must not create authored document changes. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'); // NEW
const { loadPlantTilerMxGraph } = require('./helpers/plant-tiler-mxgraph-harness.cjs'); // NEW
const tick = () => new Promise(resolve => setTimeout(resolve, 10)); // NEW
function fixture(t) { // NEW
    const h = loadPlantTilerMxGraph(), w = h.window; t.after(() => h.close()); let night = false, help = true, narration = false, suppressed = false, current = { identityId: 'alice', generation: 1 }, reference = { cityId: '1', name: 'Town', country: 'Canada', region: 'BC' }; // NEW
    const statuses = new Set(), saved = [], dialogs = []; // NEW
    w.Trellis = { ui: { dialogTheme: { getNightMode: () => night, setNightMode(value) { night = value; } }, applyButtonStyle(button, variant) { button.dataset.trellisButtonVariant = variant; } } }; // NEW
    h.graph.__trellisQuickstart = { getShowHelp: () => help, setShowHelp(value) { help = value; }, getPreferences: () => ({ readAloud: narration, suppressed }), setPreferences(value) { if ('readAloud' in value) narration = value.readAloud; if ('suppressed' in value) suppressed = value.suppressed; } }; // NEW
    w.trellisIdentity = { getSession: async () => current, onStatus(listener) { statuses.add(listener); return () => statuses.delete(listener); } }; // NEW
    w.trellisGardenLibrary = { cities: async () => ({ cities: [reference] }), getReferenceCity: async () => ({ city: reference }), setReferenceCity: async value => { saved.push(value); return { city: reference }; } }; // NEW
    w.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-garden-home.js'), 'utf8')); // NEW
    h.ui.showDialog = node => { w.document.body.append(node); dialogs.push(node); }; h.ui.hideDialog = () => dialogs.pop()?.remove(); h.ui.getCurrentFile = () => null; // NEW
    return { ...h, w, saved, dialogs, state: () => ({ night, help, narration, suppressed }), switchIdentity(value) { current = value; for (const listener of statuses) listener({ session: value }); } }; // NEW
} // NEW
test('User Preferences works without a project and immediate choices survive Cancel without graph edits', async t => { // NEW
    const h = fixture(t), before = h.w.mxUtils.getXml(new h.w.mxCodec().encode(h.graph.model)); h.undoManager.clear(); // NEW
    await h.w.TrellisSettings.open(h.ui, { tab: 'preferences' }); await tick(); const dialog = h.dialogs.at(-1); // NEW
    assert.equal(dialog.dataset.settingsTab, 'preferences'); assert.deepEqual([...dialog.querySelectorAll('[role=tab]')].map(tab => tab.disabled), [true, true, false]); // NEW
    assert.equal(dialog.querySelector('[aria-label="Display units"]'), null); // CHANGE: the unit selector is available from Garden settings.
    const check = label => [...dialog.querySelectorAll('label')].find(node => node.textContent === label).querySelector('input'); // NEW
    for (const [label, value] of [['Night mode', true], ['Show contextual help', false], ['Hide Quickstart offers', true], ['Read guidance aloud', true]]) { const input = check(label); input.checked = value; input.dispatchEvent(new h.w.Event('change')); } // NEW
    assert.deepEqual(h.state(), { night: true, help: false, narration: true, suppressed: true }); assert.match(dialog.textContent, /Cancel does not undo them/); // NEW
    [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Save reference city').click(); await tick(); assert.deepEqual(JSON.parse(JSON.stringify(h.saved)), [{ cityId: '1' }]); // NEW
    [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Cancel').click(); assert.deepEqual(h.state(), { night: true, help: false, narration: true, suppressed: true }); // NEW
    assert.equal(h.w.mxUtils.getXml(new h.w.mxCodec().encode(h.graph.model)), before); assert.equal(h.undoManager.canUndo(), false); // NEW
}); // NEW
test('User Preferences rejects a reference-city save from a superseded identity', async t => { // NEW
    const h = fixture(t); await h.w.TrellisSettings.open(h.ui, { tab: 'preferences' }); await tick(); const dialog = h.dialogs.at(-1), save = [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Save reference city'); // NEW
    h.switchIdentity(null); save.click(); await tick(); assert.equal(h.saved.length, 0); assert.match(dialog.textContent, /Log in/); // NEW
}); // NEW
test('Settings tabs support arrow keys and keep native draft controls mounted', t => { // NEW
    const h = fixture(t), shell = h.w.TrellisSettings.create(h.ui, { garden: h.moduleCell }), input = h.w.document.createElement('input'); input.value = 'Draft'; shell.panels.garden.append(input); h.w.document.body.append(shell.div); // NEW
    shell.activate('project'); const tabs = shell.div.querySelectorAll('[role=tab]'); tabs[0].dispatchEvent(new h.w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); // NEW
    assert.equal(shell.tab, 'garden'); assert.equal(h.w.document.activeElement, tabs[1]); assert.equal(input.value, 'Draft'); assert.equal(input.isConnected, true); // NEW
    tabs[1].dispatchEvent(new h.w.KeyboardEvent('keydown', { key: 'Home', bubbles: true })); assert.equal(shell.tab, 'project'); assert.equal(shell.panels.garden.hidden, true); shell.dispose(); // NEW
}); // NEW
test('Performance controls save immediately, reject invalid input and survive Cancel without document changes', async t => { // NEW
    const h = fixture(t), before = h.w.mxUtils.getXml(h.ui.getXmlFileData()); h.undoManager.clear(); // NEW
    await h.w.TrellisSettings.open(h.ui, { tab: 'preferences' }); await tick(); const dialog = h.dialogs.at(-1); // NEW
    const input = dialog.querySelector('[data-performance-setting=total]'), groups = dialog.querySelector('[data-performance-setting=expandedGroups]'); // NEW
    assert.equal(input.value, '1000'); assert.equal(groups.value, '2'); assert.equal(groups.max, '10'); // NEW
    input.value = '250'; input.dispatchEvent(new h.w.Event('change')); assert.equal(h.w.TrellisPerformance.install(h.ui).get().total, 250); // NEW
    groups.value = '11'; groups.dispatchEvent(new h.w.Event('change')); assert.equal(groups.getAttribute('aria-invalid'), 'true'); assert.equal(h.w.TrellisPerformance.install(h.ui).get().expandedGroups, 2); // NEW
    [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Cancel').click(); // NEW
    assert.equal(h.w.TrellisPerformance.install(h.ui).get().total, 250); assert.equal(h.w.mxUtils.getXml(h.ui.getXmlFileData()), before); assert.equal(h.undoManager.canUndo(), false); // NEW
    const updates = [], performance = h.w.TrellisPerformance.install(h.ui), unsubscribe = performance.subscribe(value => updates.push(value.total)); h.w.TrellisPreferences.resetCurrent(); unsubscribe(); assert.equal(performance.get().total, 1000); assert.deepEqual(updates, [1000]); assert.equal(h.w.mxUtils.getXml(h.ui.getXmlFileData()), before); assert.equal(h.undoManager.canUndo(), false); // NEW: reset updates the existing performance controller without broadcasting an identity switch.
}); // NEW
