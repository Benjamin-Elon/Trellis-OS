/** Saved native geometry, real planting views and real Occupancy rows must agree with guide completion. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'); // NEW
const { loadPlantTilerMxGraph } = require('./helpers/plant-tiler-mxgraph-harness.cjs'); // NEW
const { loadSchedulerHooks, makeInputs, makePlant } = require('./helpers/garden-scheduler-harness.cjs'); // NEW
const webapp = path.join(__dirname, '../drawio/src/main/webapp'); // NEW
const tick = () => new Promise(resolve => setTimeout(resolve, 80)); // NEW

/** Commit through the scheduler's production transaction and tiler factories, including the native turnover relationship. */ // NEW
async function fixture(t, { cards = false, deferSuccessor = false } = {}) { // CHANGE
    const h = loadPlantTilerMxGraph(), w = h.window; let api; t.after(() => { try { h.graph.__trellisQuickstart?.dispose(); } finally { h.close(); api?.__testWindow.document.defaultView.close(); } }); // CHANGE
    w.eval(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Modules_Standalone.js'), 'utf8')); // NEW
    api = loadSchedulerHooks({ graph: h.graph, globals: { mxCellAttributeChange: w.mxCellAttributeChange, mxGeometry: w.mxGeometry } }); // CHANGE
    api.__testWindow.USL.tiler = h.tiler; api.__testWindow.USL.tasks = { applySchedulerTaskReplacement() {} }; // NEW
    const inputs = makeInputs(api, { plant: makePlant(api, { plant_name: 'Radish', spacing_cm: 30 }) }), result = api.computeScheduleResult(inputs), bed = h.bed(150, 300); // NEW
    const creation = await api.prepareBedScheduleCreation(h.ui, bed, inputs, result); // NEW
    const source = await api.applyScheduleToGraph(h.ui, bed, inputs, { result, taskTemplate: { version: 2, rules: [] }, createTargetCell: creation.createTargetCell }); // NEW
    assert.ok(source?.id, 'Native scheduler returns its committed planting'); // NEW
    const year = Number(source.getAttribute('season_start_year')); // NEW
    for (const [key, value] of Object.entries({ allocation_source: 'year_plan', allocation_year: year, allocation_plan_crop_id: 'crop' })) source.setAttribute(key, String(value)); // NEW
    const nextDate = new Date(source.getAttribute('harvest_end') + 'T00:00:00Z'); nextDate.setUTCDate(nextDate.getUTCDate() + 1); // NEW
    const nextInputs = makeInputs(api, { plant: makePlant(api, { plant_id: 2, plant_name: 'Carrot', spacing_cm: 30 }), startISO: nextDate.toISOString().slice(0, 10) }), nextResult = api.computeScheduleResult(nextInputs); // NEW
    const saveSuccessor = (options = {}) => api.applyScheduleToGraph(h.ui, source, nextInputs, { result: nextResult, taskTemplate: { version: 2, rules: [] }, preserveTargetGeometry: true, createTargetCell: () => h.tiler.createSiblingTilerGroupFromSource(h.graph, source, { inTransaction: true, select: false, attributes: { derived_mode: 'turnover', derived_source_group_id: source.id } }), ...options }); // CHANGE
    const successor = deferSuccessor ? null : await saveSuccessor(); // NEW
    if (successor) { assert.equal(successor.value.hasAttribute('allocation_source'), false); assert.equal(successor.value.hasAttribute('allocation_plan_crop_id'), false); } // CHANGE
    if (cards) { // NEW: supply the existing linking adapter's real task cells while exercising the production overlay renderer.
        const value = w.mxUtils.createXmlDocument().createElement('object'); value.setAttribute('kanban_card', '1'); value.setAttribute('label', 'Inspect crop'); // NEW
        const boardValue = w.mxUtils.createXmlDocument().createElement('object'); boardValue.setAttribute('board_key', 'KANBAN_BOARD'); const board = h.graph.insertVertex(h.moduleCell, 'linked-board', boardValue, 700, 100, 250, 300); // CHANGE
        const task = h.graph.insertVertex(board, 'linked-task', value, 10, 30, 120, 70); // CHANGE: native task cards belong to an actual board.
        h.graph.__trellisPlantingLinking = { normalizeSelection: cell => cell, getContext: cell => ({ cards: cell === source ? [task] : [], linkLabels: new Map() }) }; // NEW
    } // NEW
    for (const [key, value] of Object.entries({ city_id: '1', unit_system: 'metric', default_bed_width_cm: '80', default_bed_length_cm: '300', current_year: year })) h.moduleCell.setAttribute(key, String(value)); // NEW
    const currentFile = { getTitle: () => 'Native succession' }; h.ui.getCurrentFile = () => currentFile; h.ui.addListener = () => {}; h.ui.menus = { get: () => null }; // CHANGE: native save guards compare the active file by identity.
    h.graph.__trellisUsers = { getCurrentUser: () => ({ id: 'native', portableIdentityId: 'native' }), isLoggedIn: () => true, canEditCell: () => true }; // NEW
    for (const name of ['trellis-quickstart-catalog.js', 'trellis-narration-catalog.js', 'trellis-narration.js']) w.eval(fs.readFileSync(path.join(webapp, 'js', name), 'utf8')); // CHANGE
    w.eval(fs.readFileSync(path.join(webapp,'plugins/garden_planner_plugins/Garden_Scheduler_Canvas.js'),'utf8')); // NEW
    api.__testWindow.TrellisSchedulerCanvas = w.TrellisSchedulerCanvas; // NEW: mount the shared Occupancy renderer in the graph's own document.
    w.USL.scheduler = api.__testWindow.USL.scheduler; // NEW
    w.eval(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Bed_Succession_Navigator.js'), 'utf8')); // NEW
    w.eval(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Garden_Quickstart.js'), 'utf8')); // NEW
    const quickstart = h.graph.__trellisQuickstart; quickstart.setPreferences({ automatic: false }); // CHANGE: isolate native succession evidence from automatic section takeover.
    h.graph.setSelectionCell(source); quickstart.show(); await tick(); // NEW
    const details = w.document.querySelector('[data-quickstart-disclosure="walkthrough-details"]'); details.open = true; w.document.querySelector('[data-quickstart-focus="manual-succession"]').click(); await tick(); // NEW
    return { ...h, api, source, successor, saveSuccessor, quickstart, xml: () => w.mxUtils.getXml(new w.mxCodec().encode(h.graph.model)) }; // CHANGE
} // NEW

test('native scheduler saves, overlay activation and Occupancy row navigation complete the same succession pair', { timeout: 30000 }, async t => { // CHANGE
    const h = await fixture(t), w = h.window, before = h.xml(); h.undoManager.clear(); // NEW
    assert.equal(h.quickstart.getState().completion['manual-succession'], false); // NEW
    assert.ok(h.graph.__trellisBedSuccessionNavigator.sharesPlantingFootprint(h.source, h.successor)); // NEW
    for (const view of ['schedule', 'spacing']) { const button = h.graph.__trellisPlantingGroup.overlay.registry.get(h.graph.getSelectionCell().id)?.panel.querySelector('[data-planting-view="' + view + '"]'); assert.ok(button, view); button.click(); await tick(); } // CHANGE
    for (const cell of h.graph.getSelectionCell() === h.source ? [h.successor,h.source] : [h.source,h.successor]) { const row = [...w.document.querySelectorAll('[data-occupancy-navigator-row]')].find(node => node.dataset.occupancyNavigatorRow === cell.id); assert.ok(row, cell.id); row.click(); await tick(); assert.equal(h.graph.getSelectionCell(), cell); } // NEW
    assert.equal(h.quickstart.getState().completion['manual-succession'], true);
    // Completion reads the current selection. The guide advances to People on its next scheduled render.
    for (let i = 0; i < 10 && h.quickstart.getState().progress.stage === 'manual-succession'; i++) await tick();
    assert.equal(h.quickstart.getState().progress.stage, 'people');
    assert.equal(h.xml(), before); assert.equal(h.undoManager.canUndo(), false, 'Viewing creates no authored undo edit'); // NEW
    h.graph.removeCells([h.successor]); await tick(); assert.equal(h.quickstart.getState().completion['manual-succession'], false); // NEW
    h.undoManager.undo(); await tick(); assert.equal(h.quickstart.getState().completion['manual-succession'], true); // NEW
    h.undoManager.redo(); await tick(); assert.equal(h.quickstart.getState().completion['manual-succession'], false); h.undoManager.undo(); await tick(); assert.equal(h.quickstart.getState().completion['manual-succession'], true); // NEW: native history always revalidates the saved pair.
}); // NEW

test('Preferences and profile retain inline guidance and private drafts without standalone help or diagram edits', { timeout: 30000 }, async t => { // CHANGE
    const h = await fixture(t), w = h.window; h.quickstart.close(); const before = h.xml(); // NEW
    w.trellisIdentity = { getSession: async () => ({ identityId: 'native', generation: 1 }), getStartupState: async () => ({ session: { identityId: 'native', generation: 1, username: 'native' } }), getProfile: async () => ({ profile: { displayName: 'Native profile' } }), onStatus: () => () => {} }; // CHANGE: name selection uses the authenticated startup state.
    for (const name of ['trellis-personal-profile.js', 'trellis-profile-ui.js']) w.eval(fs.readFileSync(path.join(webapp, 'js', name), 'utf8')); // NEW
    const shell = w.TrellisSettings.create(h.ui, { garden: h.moduleCell }); w.document.body.append(shell.div); shell.activate('preferences'); t.after(() => { shell.dispose(); shell.div.remove(); }); await tick(); // NEW
    const preferences = shell.panels.preferences; h.quickstart.show({ section: 'preferences', context: { ownerElement: preferences } }); await tick(); // NEW
    assert.equal(w.document.querySelector('.trellis-quickstart-card'), null); assert.equal(preferences.querySelector('[data-trellis-quickstart-help]'), null); assert.match(preferences.textContent, /save immediately/); // CHANGE
    const input = preferences.querySelector('[data-profile-field="displayName"]'); assert.ok(input); input.value = 'Unsaved personal draft'; // NEW
    const profile = preferences.querySelector('[data-quickstart-section="profile"]'); h.quickstart.show({ section: 'profile', context: { ownerElement: profile } }); await tick(); // NEW
    assert.equal(w.document.querySelector('.trellis-quickstart-card'), null); assert.equal(profile.querySelector('[data-trellis-quickstart-help]'), null); assert.match(profile.textContent, /shared with all linked projects/); assert.equal(input.value, 'Unsaved personal draft'); assert.equal(h.xml(), before); // CHANGE
    assert.equal(h.quickstart.getState().completion['manual-succession'], false); // NEW
}); // NEW

test('native Tasks availability is required and default rendering does not count as activation', { timeout: 30000 }, async t => { // CHANGE: name the visible tab.
    const h = await fixture(t, { cards: true }), w = h.window; assert.equal(h.quickstart.getState().completion['manual-succession'], false); // NEW
    h.graph.setSelectionCell(h.source); h.graph.__trellisPlantingGroup.overlay.syncSelection(); await tick(); // NEW: creating a successor may leave its schedule-only overlay selected.
    assert.match(w.document.querySelector('.trellis-quickstart-card [aria-live]').textContent, /Choose Tasks/); // CHANGE: guidance uses the visible tab label.
    for (const view of ['cards', 'schedule', 'spacing']) { const button = h.graph.__trellisPlantingGroup.overlay.registry.get(h.graph.getSelectionCell().id)?.panel.querySelector('[data-planting-view="' + view + '"]'); assert.ok(button, view); button.click(); await tick(); } // CHANGE
    for (const cell of h.graph.getSelectionCell() === h.source ? [h.successor,h.source] : [h.source,h.successor]) { const row = [...w.document.querySelectorAll('[data-occupancy-navigator-row]')].find(node => node.dataset.occupancyNavigatorRow === cell.id); row.click(); await tick(); } // NEW
    assert.equal(h.quickstart.getState().completion['manual-succession'], true); // NEW
}); // NEW

test('replaced native controls cannot report actions and Occupancy accepts keyboard navigation', { timeout: 30000 }, async t => { // NEW
    const h = await fixture(t), w = h.window, reports = [], report = h.quickstart.recordPlantingAction; // NEW
    h.quickstart.recordPlantingAction = (...args) => { reports.push(args[0]); return report(...args); }; // NEW
    const panel = h.graph.__trellisPlantingGroup.overlay.registry.get(h.graph.getSelectionCell().id).panel, oldButton = panel.querySelector('[data-planting-view="schedule"]'), oldRow = w.document.querySelector('[data-occupancy-navigator-row].selected'); // NEW
    panel.querySelector('[data-planting-view="spacing"]').click(); await tick(); assert.equal(oldButton.isConnected, false); oldRow.remove(); // CHANGE: a persistent second rail need not rebuild with the selected overlay; simulate its later owner disposal independently.
    reports.length = 0; oldButton.click(); oldRow.click(); assert.deepEqual(reports, []); // NEW
    const row = w.document.querySelector('[data-occupancy-navigator-row]'), planting = h.graph.model.getCell(row.dataset.occupancyNavigatorRow); assert.equal(row.tabIndex, 0); row.focus(); row.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); await tick(); // CHANGE
    assert.equal(h.graph.getSelectionCell(), planting); assert.deepEqual(reports, ['occupancy-select']); assert.equal(w.document.activeElement.dataset.occupancyNavigatorRow, planting.id); // CHANGE
}); // NEW

test('cancelled and failed native turnover saves leave no qualifying successor and permit retry', { timeout: 30000 }, async t => { // NEW
    const h = await fixture(t, { deferSuccessor: true }), before = h.xml(); h.undoManager.clear(); // NEW
    const successors = () => Object.values(h.graph.model.cells).filter(cell => cell.getAttribute?.('derived_source_group_id') === h.source.id); // NEW
    await assert.rejects(h.saveSuccessor({ isCurrent: () => false }), /changed|current/); await tick(); assert.equal(successors().length, 0); assert.equal(h.xml(), before); // NEW
    h.api.__testWindow.USL.tasks.applySchedulerTaskReplacement = () => { throw new Error('Turnover save rejected'); }; // NEW
    await assert.rejects(h.saveSuccessor(), /Turnover save rejected/); await tick(); assert.equal(successors().length, 0); assert.equal(h.quickstart.getState().completion['manual-succession'], false); assert.equal(h.undoManager.canUndo(), false); // NEW
    h.api.__testWindow.USL.tasks.applySchedulerTaskReplacement = () => {}; const successor = await h.saveSuccessor(); await tick(); // NEW
    assert.equal(successors().length, 1); assert.equal(successor.getAttribute('derived_mode'), 'turnover'); assert.equal(h.quickstart.getState().completion['manual-succession'], false); // NEW
}); // NEW
