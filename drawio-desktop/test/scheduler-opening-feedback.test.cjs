const test = require('node:test'), assert = require('node:assert/strict'); // CHANGE
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'); // CHANGE
const { loadSchedulerHooks, makePlant, makeCity } = require('./helpers/garden-scheduler-harness.cjs'); // CHANGE
const { loadPlantTilerMxGraph } = require('./helpers/plant-tiler-mxgraph-harness.cjs'); // CHANGE
const { installNativeCatalogFixture } = require('./helpers/native-catalog-fixture.cjs'); // CHANGE

/** Exercise production guide registration and transition handling against a valid, in-memory garden. */ // CHANGE
function fixture(t, { onQuery, decide } = {}) { // CHANGE
    const h = loadPlantTilerMxGraph(); let plant, city; const shown = [], dialogs = [], queries = [], statuses = []; // CHANGE
    const method = { method_id: 'direct_sow.field', method_category_id: 'direct_sow', method_name: 'Field direct sow', tasks_required_json: '{}' }; // CHANGE
    const bridge = { resolvePath: async () => ({ dbPath: 'opening-fixture' }), open: async () => ({ dbId: 'opening-fixture' }), close: async () => ({}), exec: async () => ({}), // CHANGE
        async query(_id, sql) { // CHANGE
            queries.push(sql); await onQuery?.(sql); // CHANGE
            const rows = /FROM\s+Plants\b/i.test(sql) ? [plant] : /FROM\s+Cities\b/i.test(sql) ? [city] : /FROM\s+PlantAllowedMethodCategories\b/i.test(sql) ? [{ method_category_id: 'direct_sow', method_category_name: 'Direct sow' }] : /FROM\s+PlantingMethods\b/i.test(sql) ? [method] : []; // CHANGE
            return { rows }; // CHANGE
        } }; // CHANGE
    const api = loadSchedulerHooks({ graph: h.graph, dbBridge: bridge, globals: { mxCellAttributeChange: h.window.mxCellAttributeChange, mxGeometry: h.window.mxGeometry } }); // CHANGE
    const host = api.__testWindow, document = host.document, window = document.defaultView; // CHANGE
    plant = makePlant(api, { plant_id: 1, abbr: 'TEST', gdd_to_maturity: 150, default_planting_method: method.method_id, default_planting_method_category: method.method_category_id }); // CHANGE
    city = Object.assign(makeCity(api), { city_id: 1, latitude: 45 }); // CHANGE
    h.moduleCell.setAttribute('city_id', '1'); h.moduleCell.setAttribute('city_name', city.city_name); // CHANGE
    const references = installNativeCatalogFixture({ window: host }, h.graph, h.moduleCell); references.gardenFor = () => h.moduleCell; // CHANGE
    const bed = h.bed(300, 300); bed.setAttribute('plant_id', '1'); host.USL.tiler = h.tiler; // CHANGE
    h.ui.showDialog = (node, width, height, modal, closable, onClose) => { // CHANGE
        const container = document.createElement('div'); container.appendChild(node); document.body.appendChild(container); // CHANGE
        const dialog = { container, node, width, height, modal, closable, onClose }; shown.push(dialog); dialogs.push(dialog); h.ui.dialog = dialog; // CHANGE
    }; // CHANGE
    h.ui.hideDialog = () => { // CHANGE
        if (!h.ui.dialog || h.ui.dialog.onClose?.() === false) return false; // CHANGE
        dialogs.pop().container.remove(); h.ui.dialog = dialogs.at(-1) || null; return true; // CHANGE
    }; // CHANGE
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-editing-holds.js'), 'utf8'), { window }); // CHANGE
    const transitions = window.TrellisEditingHolds.create(h.ui, { isCollaborative: () => false, status: message => statuses.push(message), ...(decide ? { decide } : {}) }); // CHANGE
    h.graph.__trellisSharing = { transitionEditor: operation => transitions.transition(operation) }; // CHANGE
    h.undoManager.clear(); // CHANGE
    t.after(() => { // CHANGE: notify the editor before removing DOM so background previews observe closure.
        while (h.ui.dialog && h.ui.hideDialog() !== false) { /* Drain this fixture's dialog stack. */ } // CHANGE
        for (const dialog of dialogs) dialog.container.remove(); transitions.reset(); window.close(); h.close(); // CHANGE
    }); // CHANGE
    return { ...h, host, bed, shown, queries, statuses, transitions, scheduler: host.USL.scheduler, panel: () => h.ui.dialog?.node }; // CHANGE
} // CHANGE

test('Quickstart binds the current recipe controls through the real editor transition', async t => { // CHANGE
    const f = fixture(t), before = f.bed.value.outerHTML; // CHANGE
    await f.scheduler.openBedScheduleDialog(f.ui, f.bed); // CHANGE
    const panel = f.panel(); assert.ok(panel.querySelector('.usl-crop-combobox select'), panel.textContent); // CHANGE
    Array.from(panel.querySelectorAll('button')).find(button => button.textContent === 'Tasks').click(); // CHANGE
    const targets = Array.from(panel.querySelectorAll('[data-quickstart-controls~="schedule-recipe"]')); // CHANGE
    assert.equal(targets.length, 2); assert.ok(targets.some(node => node.classList.contains('usl-recipe-combo'))); // CHANGE
    assert.ok(targets.some(node => node.tagName === 'BUTTON' && node.getAttribute('aria-label') === 'Import recipes…')); // CHANGE: the contextual import action retains its Quickstart target under the current label.
    assert.equal(f.bed.value.outerHTML, before); assert.equal(f.undoManager.history.length, 0); assert.deepEqual(f.statuses, []); // CHANGE
}); // CHANGE

test('query failures remain in the loading shell through the real transition, and Close permits reopening', async t => { // CHANGE
    let fail = true; const f = fixture(t, { onQuery: sql => { if (fail && /FROM\s+Plants\b/i.test(sql)) throw new Error('Reference connection lost'); } }); // CHANGE
    await Promise.all([f.scheduler.openBedScheduleDialog(f.ui, f.bed), f.scheduler.openBedScheduleDialog(f.ui, f.bed)]); // CHANGE
    const shell = f.panel(); assert.equal(f.shown.length, 1); assert.equal(shell.getAttribute('aria-busy'), 'false'); assert.match(shell.textContent, /Reference connection lost/); // CHANGE
    assert.deepEqual(f.statuses, [], 'the transition helper must not swallow initialization errors into its status bar'); // CHANGE
    assert.ok(Array.from(shell.querySelectorAll('button')).some(button => button.textContent === 'Retry')); // CHANGE
    Array.from(shell.querySelectorAll('button')).find(button => button.textContent === 'Close').click(); assert.equal(shell.isConnected, false); // CHANGE
    fail = false; await f.scheduler.openBedScheduleDialog(f.ui, f.bed); assert.ok(f.panel().querySelector('.usl-crop-combobox select')); // CHANGE
}); // CHANGE

test('a late Quickstart failure retains the original message and Retry completes once', async t => { // CHANGE
    const f = fixture(t), catalog = f.host.TrellisQuickstartCatalog, before = f.bed.value.outerHTML; // CHANGE
    f.host.TrellisQuickstartCatalog = { ...catalog, bindControls() { throw new ReferenceError('Injected Quickstart binding failure'); } }; // CHANGE
    await f.scheduler.openBedScheduleDialog(f.ui, f.bed); // CHANGE
    const shell = f.panel(); assert.match(shell.textContent, /Injected Quickstart binding failure/); assert.equal(shell.getAttribute('aria-busy'), 'false'); assert.deepEqual(f.statuses, []); // CHANGE
    f.host.TrellisQuickstartCatalog = catalog; Array.from(shell.querySelectorAll('button')).find(button => button.textContent === 'Retry').click(); // CHANGE
    await f.scheduler.openBedScheduleDialog(f.ui, f.bed); // CHANGE
    assert.equal(shell.isConnected, false); assert.equal(f.shown.length, 2); assert.ok(f.panel().querySelector('.usl-crop-combobox select')); // CHANGE
    assert.equal(f.bed.value.outerHTML, before); assert.equal(f.undoManager.history.length, 0); // CHANGE
}); // CHANGE

test('Stay cancels opening without an error or reference queries and preserves the other draft', async t => { // CHANGE
    const f = fixture(t, { decide: async () => 'stay' }); let draft = 'saved'; // CHANGE
    f.transitions.register({ kind: 'details', targets: ['other-editor'], capture: () => ({ draft }), restore() {} }); draft = 'unsaved'; // CHANGE
    await f.scheduler.openBedScheduleDialog(f.ui, f.bed); // CHANGE
    assert.equal(f.ui.dialog, null); assert.equal(f.queries.length, 0); assert.deepEqual(f.statuses, []); assert.equal(draft, 'unsaved'); // CHANGE
}); // CHANGE
