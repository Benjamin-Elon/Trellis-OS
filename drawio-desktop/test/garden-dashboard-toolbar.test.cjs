const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm"); // NEW
const { parse } = require("@babel/parser"); // NEW: extract production declarations without duplicating their implementation.
const { JSDOM } = require('jsdom'); // NEW
const { exchangeDashboardSource } = require('./helpers/exchange-dashboard-harness.cjs'); // NEW

const PROJECT_ROOT = path.join(__dirname, "..");
const DASHBOARD_PATH = path.join(PROJECT_ROOT, "drawio", "src", "main", "webapp", "plugins", "garden_planner_plugins", "Garden_Dashboard.js");

test('Sync keeps its label and indicator mounted while accessible status and popover actions change', t => { // NEW
    const dom = new JSDOM('<!doctype html><div id="dashboard-host"></div>', { runScripts: 'outside-only', url: 'https://trellis.test/' }); t.after(() => dom.window.close()); const { window } = dom; // CHANGE
    window.ui = { editor: { graph: { destroy() {}, removeListener() {} }, removeListener() {} } }; window.mxEvent = { addListener: (node, type, callback) => node.addEventListener(type, callback) }; // NEW
    let summary = { tone: 'white', statusText: 'Working locally' }, opened = null, closed = 0, activations = 0; // NEW
    window.Trellis = { sharing: { getSyncSummary: () => summary, toggleSyncPopover(anchor) { opened = anchor; activations++; }, closeSyncPopover() { closed++; } } }; // NEW
    window.eval(exchangeDashboardSource()); const toolbar = window.exchangeDashboard.mount(), button = toolbar.syncBtn, dot = button.querySelector('[data-sync-dot]'); // NEW
    for (const [tone, statusText] of [['green', 'Syncing normally'], ['yellow', 'Sync paused'], ['red', 'Local save failed'], ['white', 'Working locally']]) { // NEW
        summary = { tone, statusText }; window.exchangeDashboard.refreshSync(); assert.equal(button.textContent, 'Sync'); assert.equal(button.querySelector('[data-sync-dot]'), dot); assert.equal(dot.dataset.syncDot, tone); assert.equal(button.getAttribute('aria-label'), 'Sync: ' + statusText); // NEW
    } // NEW
    button.click(); assert.equal(opened, button); assert.equal(button.getAttribute('aria-haspopup'), 'dialog'); window.exchangeDashboard.hide(); assert.ok(closed > 0); // NEW
    for (const key of ['Enter', ' ']) { const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }); button.dispatchEvent(event); assert.equal(event.defaultPrevented, true); } assert.equal(activations, 3); // NEW
}); // NEW

test('workspace navigation uses shared joined segments and retains the inline Tasks notification', t => { // CHANGE
    const dom = new JSDOM('<!doctype html><div id="dashboard-host"></div>', { runScripts: 'outside-only', url: 'https://trellis.test/' }); t.after(() => dom.window.close()); // CHANGE
    const { window } = dom; window.Draw = { loadPlugin() {} }; window.ui = { editor: { graph: { destroy() {}, removeListener() {} }, removeListener() {} } }; // CHANGE
    window.mxEvent = { addListener: (node, event, handler) => node.addEventListener(event, handler), consume(event) { event.preventDefault(); event.stopPropagation(); } }; // CHANGE
    window.eval(require('./helpers/fixture-source.cjs').pluginRuntime());
    window.eval(fs.readFileSync(path.join(PROJECT_ROOT, 'drawio/src/main/webapp/js/trellis-personal-preferences.js'), 'utf8')); // NEW
    window.eval(fs.readFileSync(path.join(PROJECT_ROOT, 'drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8')); // CHANGE
    window.eval(exchangeDashboardSource()); const toolbar = window.exchangeDashboard.mount(), group = toolbar.workspaceWrap, segments = [...group.querySelectorAll('button')], badge = toolbar.workspaceTasksBtn.__trellisTaskBadge; // CHANGE
    assert.ok(group.classList.contains('trellis-mode-toggle')); assert.equal(group.getAttribute('role'), 'group'); assert.equal(group.getAttribute('aria-label'), 'Workspace'); // CHANGE
    assert.deepEqual(segments.map(button => button.dataset.workspace), ['garden', 'tasks', 'team', 'roadmap']); assert.equal(badge.parentElement, toolbar.workspaceTasksBtn); // CHANGE
    assert.equal(badge.style.position, ''); assert.equal(badge.style.right, ''); assert.equal(badge.style.top, ''); assert.equal(toolbar.workspaceTasksBtn.style.display, 'inline-flex'); // CHANGE
    for (const active of ['garden', 'tasks', 'team', 'roadmap']) { // CHANGE
        window.exchangeDashboard.renderWorkspace(active, { total: 3, hidden: false }); // CHANGE
        for (const button of segments) { // CHANGE
            assert.equal(button.dataset.trellisButtonVariant, 'mode'); assert.ok(button.classList.contains('trellis-button-mode')); assert.equal(button.getAttribute('aria-pressed'), String(button.dataset.workspace === active)); // CHANGE
            assert.equal(button.classList.contains('trellis-button-active'), button.dataset.workspace === active); assert.equal(parseFloat(button.style.borderWidth) || 0, 0); assert.equal(parseFloat(button.style.borderRadius), 0); assert.equal(button.style.marginLeft, ''); // CHANGE
        } // CHANGE
        assert.equal(badge.style.display, ''); assert.equal(badge.textContent, '3'); assert.equal(badge.getAttribute('aria-label'), '3 unseen new tasks'); // CHANGE
    } // CHANGE
    for (const summary of [{ total: 0 }, { total: 9, hidden: true }, null]) { window.exchangeDashboard.renderWorkspace('garden', summary); assert.equal(badge.style.display, 'none'); } // CHANGE
    window.exchangeDashboard.renderWorkspace('tasks', { total: 1234567 }); assert.equal(badge.textContent, '1234567'); assert.equal(badge.parentElement, toolbar.workspaceTasksBtn); // CHANGE
    window.exchangeDashboard.renderWorkspace('tasks', { total: 1 }); assert.equal(badge.getAttribute('aria-label'), '1 unseen new task'); // CHANGE
}); // CHANGE

test('Task recipes toolbar action opens the library for the current garden', async t => { // CHANGE
    const dom = new JSDOM('<!doctype html><body><div id="dashboard-host"></div></body>', { runScripts: 'outside-only', url: 'https://trellis.test/' }); t.after(() => dom.window.close()); // CHANGE
    const { window } = dom, opened = []; window.Draw = { loadPlugin() {} }; window.ui = { editor: { graph: { destroy() {}, removeListener() {} }, removeListener() {} } }; // CHANGE
    window.mxEvent = { addListener: (node, event, handler) => node.addEventListener(event, handler), consume(event) { event.preventDefault(); event.stopPropagation(); } }; // CHANGE
    window.USL = { scheduler: { recipeLibrary: { open: async (ui, garden) => { opened.push({ ui, garden }); } } } }; window.eval(exchangeDashboardSource()); const toolbar = window.exchangeDashboard.mount(), first = { id: 'first' }, second = { id: 'second' }; // CHANGE
    window.exchangeDashboard.setGarden(first); toolbar.recipesBtn.click(); await new Promise(resolve => setTimeout(resolve, 0)); window.exchangeDashboard.setGarden(second); toolbar.recipesBtn.click(); await new Promise(resolve => setTimeout(resolve, 0)); // CHANGE
    assert.deepEqual(opened.map(entry => entry.garden.id), ['first', 'second']); assert.ok(opened.every(entry => entry.ui === window.ui)); // CHANGE
}); // CHANGE

test('garden and inventory dropdowns coordinate toggles, focus, and owner lifecycles', async t => { // NEW
    const dom = new JSDOM('<!doctype html><body><div id="dashboard-host"></div><input id="outside"></body>', { runScripts: 'outside-only', url: 'https://trellis.test/' }); t.after(() => dom.window.close()); // CHANGE
    const { window } = dom, document = window.document; // NEW
    window.Draw = { loadPlugin() {} }; window.ui = { editor: { graph: { destroy() {}, removeListener() {} }, removeListener() {} } }; // NEW
    window.mxEvent = { addListener: (node, event, handler) => node.addEventListener(event, handler), consume(event) { event.preventDefault(); event.stopPropagation(); } }; // NEW
    window.eval(require('./helpers/fixture-source.cjs').pluginRuntime());
    window.eval(fs.readFileSync(path.join(PROJECT_ROOT, 'drawio/src/main/webapp/js/trellis-personal-preferences.js'), 'utf8')); // NEW
    for (const name of ['Trellis_UI_Cleanup.js', 'Trellis_Inventories.js']) window.eval(fs.readFileSync(path.join(PROJECT_ROOT, 'drawio/src/main/webapp/plugins/garden_planner_plugins', name), 'utf8')); // NEW
    window.eval(exchangeDashboardSource()); const toolbar = window.exchangeDashboard.mount(), garden = { id: 'first' }; window.exchangeDashboard.setGarden(garden); // NEW
    const picker = toolbar.gardenPickerBtn, inventory = toolbar.equipmentBtn, outside = document.querySelector('#outside'), settle = () => new Promise(resolve => setTimeout(resolve, 0)); // NEW
    picker.click(); await settle(); assert.ok(toolbar.gardenPickerPopover); assert.equal(picker.getAttribute('aria-expanded'), 'true'); // NEW
    inventory.click(); assert.equal(toolbar.gardenPickerPopover, null); assert.equal(document.querySelectorAll('[role=menu]').length, 1); // NEW
    inventory.click(); assert.equal(document.querySelector('[role=menu]'), null); // NEW
    inventory.click(); picker.click(); assert.equal(document.querySelector('[role=menu]'), null); assert.ok(toolbar.gardenPickerPopover); // NEW
    const child = document.createElement('span'); picker.append(child); child.dispatchEvent(new window.Event('pointerdown', { bubbles: true })); picker.focus(); assert.ok(toolbar.gardenPickerPopover); child.click(); // NEW
    assert.equal(toolbar.gardenPickerPopover, null); assert.equal(picker.getAttribute('aria-expanded'), 'false'); await settle(); assert.equal(document.activeElement, picker); // NEW
    picker.click(); await settle(); const oldSearch = document.activeElement; oldSearch.value = 'missing'; oldSearch.dispatchEvent(new window.Event('input', { bubbles: true })); await settle(); // NEW
    assert.ok(toolbar.gardenPickerPopover.contains(document.activeElement)); outside.focus(); assert.equal(toolbar.gardenPickerPopover, null); assert.equal(document.activeElement, outside); // NEW
    picker.click(); outside.dispatchEvent(new window.Event('pointerdown', { bubbles: true })); outside.focus(); await settle(); assert.equal(toolbar.gardenPickerPopover, null); assert.equal(document.activeElement, outside); // NEW
    picker.click(); await settle(); let escaped = false; const graphShortcut = () => { escaped = true; }; document.addEventListener('keydown', graphShortcut); // NEW
    const escape = new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }); document.activeElement.dispatchEvent(escape); document.removeEventListener('keydown', graphShortcut); // NEW
    assert.equal(escape.defaultPrevented, true); assert.equal(escaped, false); assert.equal(document.activeElement, picker); assert.equal(toolbar.gardenPickerPopover, null); // NEW
    for (const close of [() => window.exchangeDashboard.navigate(), () => window.exchangeDashboard.refreshGarden({ id: 'next' }), () => window.exchangeDashboard.hide(), () => window.exchangeDashboard.destroy()]) { // NEW
        window.exchangeDashboard.mount(); window.exchangeDashboard.setGarden(garden); inventory.click(); assert.ok(document.querySelector('[role=menu]')); close(); assert.equal(document.querySelector('[role=menu]'), null); // NEW
        picker.click(); assert.ok(toolbar.gardenPickerPopover); close(); await settle(); assert.equal(toolbar.gardenPickerPopover, null); assert.equal(toolbar.gardenPickerCleanup, null); // NEW
    } // NEW
}); // NEW

function source() {
    return fs.readFileSync(DASHBOARD_PATH, "utf8");
}
test('Grand Exchange toolbar resolves current garden, dismisses on hide, and disposes pending activation with its graph', async t => { // NEW
    const dom = new JSDOM('<!doctype html><body><div id="dashboard-host"></div></body>', { runScripts: 'outside-only', url: 'https://trellis.test/' }); t.after(() => dom.window.close()); // CHANGE
    const { window } = dom, listeners = new Set(); let qualified = false, finish; // NEW
    window.Draw = { loadPlugin() {} }; window.ui = { editor: { graph: { destroy() {}, removeListener() {} }, removeListener() {} } }; // NEW
    window.mxEvent = { addListener: (node, event, handler) => node.addEventListener(event, handler), consume(event) { event.preventDefault(); event.stopPropagation(); } }; // NEW
    window.trellisIdentity = { getSession: async () => ({ identityId: 'alice' }), onStatus(fn) { listeners.add(fn); return () => listeners.delete(fn); }, onLocked() {} }; // NEW
    window.trellisExchange = { status: async () => finish === null ? new Promise(resolve => { finish = resolve; }) : { qualified, reason: 'Exchange is not ready.' } }; // NEW
    window.eval(require('./helpers/fixture-source.cjs').pluginRuntime());
    window.eval(fs.readFileSync(path.join(PROJECT_ROOT, 'drawio/src/main/webapp/js/trellis-personal-preferences.js'), 'utf8')); // NEW
    for (const name of ['Trellis_UI_Cleanup.js', 'Trellis_Inventories.js']) window.eval(fs.readFileSync(path.join(PROJECT_ROOT, 'drawio/src/main/webapp/plugins/garden_planner_plugins', name), 'utf8')); // NEW
    const permanentListeners = new Set(listeners); assert.equal(permanentListeners.size, 2); // NEW: the window-lifetime draft identity guardian survives graph disposal.
    const original = window.TrellisInventories, optionReads = []; window.TrellisInventories = { ...original, bindExchangeButton(button, getOptions) { return original.bindExchangeButton(button, () => { const options = getOptions(); optionReads.push(options); return options; }); } }; // CHANGE: tooltip reads are not Exchange openings.
    window.eval(exchangeDashboardSource()); const toolbar = window.exchangeDashboard.mount(), button = [...toolbar.wrap.querySelectorAll('button')].find(node => node.textContent === 'The Grand Exchange'); // NEW
    button.getClientRects = () => toolbar.wrap.style.display === 'none' ? [] : [{}]; await toolbar.exchangeControl.refresh(); button.focus(); assert.match(window.document.querySelector('[role="tooltip"]').textContent, /not ready/); // NEW
    window.exchangeDashboard.hide(); assert.equal(window.document.querySelector('[role="tooltip"]'), null); window.exchangeDashboard.mount(); qualified = true; await toolbar.exchangeControl.refresh(); // NEW
    window.exchangeDashboard.setGarden({ id: 'earlier' }); const activationStart = optionReads.length; finish = null; button.click(); await new Promise(resolve => setTimeout(resolve, 0)); window.exchangeDashboard.setGarden({ id: 'current' }); // CHANGE
    assert.equal(optionReads.length, activationStart); finish({ qualified: true }); await new Promise(resolve => setTimeout(resolve, 0)); assert.equal(optionReads.length, activationStart + 1); assert.equal(optionReads.at(-1).garden.id, 'current'); assert.ok(window.document.querySelector('[role="dialog"]')); // CHANGE: inspect only this activation's options after its asynchronous readiness check.
    [...window.document.querySelectorAll('[role="dialog"] button')].find(node => node.textContent === 'Close').click(); finish = null; button.click(); await new Promise(resolve => setTimeout(resolve, 0)); // NEW
    // Closing the graph while its entry check is pending cannot open a detached Exchange. // NEW
    const readsBeforeDisposal = optionReads.length; window.exchangeDashboard.destroy(); finish({ qualified: true }); await new Promise(resolve => setTimeout(resolve, 0)); assert.equal(window.document.querySelector('[role="dialog"]'), null); assert.equal(optionReads.length, readsBeforeDisposal); assert.deepEqual(listeners, permanentListeners); // CHANGE
}); // NEW

// Execute production context/search functions against a replaceable current-page model. // NEW
function dashboardContextHarness() {
    const text = source();
    const declarations = parse(text).program.body[0].expression.arguments[0].body.body;
    const names = [
        "getStyleSafe", "isModule", "isGardenModule", "isTaskModule", "isTeamModule", "isRoadmapModule",
        "getCellAttr", "getDescendants", "findGardenModuleAncestor", "findTaskModuleAncestor",
        "findTeamModuleAncestor", "findRoadmapModuleAncestor", "cellId", "plainTextLabel", "gardenLabel",
        "allModelCells", "collectGardenModules", "linkIdSet", "linkedGardenModulesForCompanion",
        "resolvedGardenCandidatesForCell", "selectedCellsForDashboard", "uniqueGardenList", "sortGardensForPicker",
        "resolveDashboardToolbarContext", "selectedGardenModuleForToolbar", "getSelectedWorkspaceForCell",
        "getActiveWorkspaceForSelection", "matchingGardensForPicker", "dashboardDiagramIsOpen",
        "refreshViewportToolbarForSelection", "trellisUsersApi", "selectedCellsForShare", "shareSelectionState",
        "resolveGardenDataExportModule", "exportGardenData", "getToolbarYear", "getModuleCurrentYear", // NEW
        "getAttrYear", "isValidYear", "toInt", "buildDashboardCsvSingleTable", "csvEscape",
        "computeModuleMetrics", "unitsToAreaM2", "getCropKey", "findPlanCropForTiler",
        "isTilerGroup", "toNum", "germAdjustedSeeds", "hasCitySet",
        "shouldRenderTilerGroup", "isPerennialTilerGroup", "harvestEndUtcYear", "getFirstNonEmptyAttr", "parseIsoDateToUtcMs"
    ];
    const functions = names.map(function (name) {
        const node = declarations.find(item => item.type === "FunctionDeclaration" && item.id.name === name);
        assert.ok(node, "Missing production function: " + name);
        return text.slice(node.start, node.end);
    });
    const model = {
        cells: {},
        root: { children: [] },
        getRoot() { return this.root; },
        getCell(id) { return this.cells[id] || null; },
        getParent(cell) { return cell.parent || null; },
        getChildCount(cell) { return (cell.children || []).length; },
        getChildAt(cell, index) { return cell.children[index]; }
    };
    const unexpectedMutation = () => assert.fail("Default resolution must preserve selection and viewport");
    const graph = {
        selection: [],
        getModel() { return model; },
        getSelectionCells() { return this.selection; },
        view: { scale: 0.75, translate: { x: 14, y: 28 } },
        container: { scrollLeft: 35, scrollTop: 60 },
        setSelectionCell: unexpectedMutation,
        fitWindow: unexpectedMutation,
        zoomTo: unexpectedMutation,
        scrollCellToVisible: unexpectedMutation
    };
    const renders = [];
    const shareSelections = [];
    const context = {
        graph, model, document: {}, GARDEN_PICKER_NO_CITY: "No city",
        dashboardDisposed: false, MODULE_CURRENT_YEAR_ATTR: "current_year", // NEW
        ui: { getCurrentFile() { return {}; } },
        ensureViewportToolbar() { return context.toolbar; }, // NEW
        toolbar: { leftControls: { style: {} }, returnButton: { style: {} }, availabilityNote: {} },
        window: { TrellisPreferences: { gardenView: () => ({ getYear: garden => Number(garden.attrs.fixturePersonalYear || 2026) }) }, Trellis: { users: { getEligibleShareScopes(cells) {
            shareSelections.push(cells);
            return { ok: cells.length > 0, reason: cells.length ? "" : "Select a scope" };
        } } } },
        renderViewportToolbar(moduleCell) { renders.push(moduleCell); },
        renderBlankViewportToolbar() { context.activeToolbarModule = null; renders.push(null); },
        hideViewportToolbar() { renders.push(null); },
        closeDashboardDropdowns() {}, // NEW: this harness tests context resolution separately from DOM lifecycles.
        saveResolvedGardenSelection() {},
        toolbarRefreshTimer: null, lastToolbarContext: null, activeToolbarModule: null
    };
    vm.runInNewContext(require('./helpers/fixture-source.cjs').pluginRuntime(), context);
    vm.runInNewContext(functions.join("\n"), context, { filename: DASHBOARD_PATH });
    return {
        context, graph, model, renders, shareSelections,
        showPage(...cells) {
            model.cells = Object.fromEntries(cells.map(cell => [cell.id, cell]));
            model.root = { children: cells.filter(cell => !cell.parent) };
            graph.selection = [];
        }
    };
} // NEW

// Cells keep attributes mutable so conversion and undo can be checked without replacing production logic. // NEW
function dashboardCell(id, attrs = {}, parent = null) {
    const cell = {
        id, attrs, parent, children: [], style: "module=1;",
        getAttribute(key) { return this.attrs[key]; }
    };
    if (parent) parent.children.push(cell);
    return cell;
} // NEW

test('the Dashboard shows a scheduled annual in January only if harvest continues into January', () => {
    const { context } = dashboardContextHarness();
    const crop = dashboardCell('annual', { tiler_group: '1', season_start_year: '2026', harvest_end: '2027-01-01' });
    assert.equal(context.shouldRenderTilerGroup(crop, 2026), true);
    assert.equal(context.shouldRenderTilerGroup(crop, 2027), false);
    crop.attrs.harvest_end = '2027-01-02';
    assert.equal(context.shouldRenderTilerGroup(crop, 2027), true);
    crop.attrs.harvest_end = '2027-01-01';
    crop.attrs.perennial = '1';
    assert.equal(context.shouldRenderTilerGroup(crop, 2027), true);
});

test('crop totals exclude the label and padding on a fitted 180 × 90 cm planting', () => {
    const { loadFittedPlantingGeometry } = require('./helpers/fitted-planting-harness.cjs');
    const tiler = loadFittedPlantingGeometry();
    const { context, model } = dashboardContextHarness();
    const garden = dashboardCell('garden', { label: 'Reference garden' });
    const proposal = tiler.proposePlantingGeometry({
        bedCell: { id: 'bed', rotation: 0, getGeometry: () => ({ x: 0, y: 0, width: 180, height: 90 }) },
        spacingXCm: 30, spacingYCm: 30, vegDiameterCm: 30, allowedOverhangPct: 0,
        fillAvailableBed: true, overlapPolicy: 'warn', entryISO: '2027-04-01', harvestEndISO: '2027-07-01'
    });
    const group = tiler.createPlantingFromProposal({ moduleCell: garden, proposal });
    Object.assign(group.attrs, { tiler_group: '1', plant_name: 'Lettuce' });
    garden.children.push(group);
    model.getGeometry = cell => cell.getGeometry();
    context.window.USL = { plantingGroup: tiler };
    Object.assign(context, { UNITS_PER_CM: 1, GROUP_LABEL_BAND_PX: 21,
        shouldRenderTilerGroup: () => true, getPlanYearObject: () => null });
    for (const collapsed of ['0', '1']) {
        group.attrs.lod_collapsed = collapsed;
        const result = context.computeModuleMetrics(garden, 2027);
        assert.equal(result.totalActualPlants, 18);
        assert.equal(result.rows[0].area_m2, 1.62);
        assert.equal(result.totalAreaM2, 1.62);
    }
});

function viewportToolbarSource() {
    const text = source();
    const start = text.indexOf("// -------------------- Viewport toolbar (active dashboard UI)");
    const end = text.indexOf("// -------------------- View/model event wiring", start);
    assert.notEqual(start, -1, "Missing viewport toolbar section");
    assert.notEqual(end, -1, "Missing viewport toolbar boundary");
    return text.slice(start, end);
}

test('dashboard CSV neutralizes formula-capable text while preserving numeric values', () => { // NEW
    const { context } = dashboardContextHarness(); // NEW
    for (const value of ['=1+1', ' +SUM(A1)', '@SUM(A1)', '-1+2', '\t=1']) assert.ok(context.csvEscape(value).startsWith("'"), value); // NEW
    assert.equal(context.csvEscape(-12), '-12'); assert.equal(context.csvEscape('ordinary name'), 'ordinary name'); // NEW
}); // NEW

function blankViewportToolbarSource() {
    const text = viewportToolbarSource();
    const start = text.indexOf("function renderBlankViewportToolbar(context)");
    const end = text.indexOf("function renderViewportToolbar(moduleCell)", start);
    assert.notEqual(start, -1, "Missing blank viewport toolbar renderer");
    assert.notEqual(end, -1, "Missing active viewport toolbar renderer");
    return text.slice(start, end);
}

function activeViewportToolbarSource() {
    const text = viewportToolbarSource();
    const start = text.indexOf("function renderViewportToolbar(moduleCell)");
    const end = text.indexOf("function hideViewportToolbar()", start);
    assert.notEqual(start, -1, "Missing active viewport toolbar renderer");
    assert.notEqual(end, -1, "Missing toolbar hide function");
    return text.slice(start, end);
}

test("sole garden remains active for empty, unrelated, descendant, and mixed selections", () => {
    const { context, graph, showPage } = dashboardContextHarness();
    const garden = dashboardCell("garden", { garden_module: "1" });
    const bed = dashboardCell("bed", {}, garden);
    const unrelated = dashboardCell("unrelated");
    showPage(garden, bed, unrelated);
    for (const selection of [[], [unrelated], [garden], [bed], [bed, unrelated]]) {
        graph.selection = selection;
        const resolved = context.resolveDashboardToolbarContext();
        assert.equal(resolved.moduleCell, garden);
        assert.deepEqual(Array.from(resolved.allGardens), [garden]);
        assert.equal(context.selectedGardenModuleForToolbar(), garden);
    }
}); // NEW

test("only companions associated with the active garden determine its workspace", () => {
    const { context, graph, showPage } = dashboardContextHarness();
    const garden = dashboardCell("garden", { garden_module: "1" });
    for (const [attribute, linkAttribute, workspace] of [
        ["task_module", "trellis_garden_module_id", "tasks"],
        ["team_module", "linkedTo", "team"],
        ["roadmap_module", "roadmap_garden_module_id", "roadmap"]
    ]) {
        const linked = dashboardCell("linked", { [attribute]: "1", [linkAttribute]: garden.id });
        const child = dashboardCell("child", {}, linked);
        const unlinked = dashboardCell("unlinked", { [attribute]: "1", linkedTo: "missing-garden" });
        const unlinkedChild = dashboardCell("unlinked-child", {}, unlinked);
        showPage(garden, linked, child, unlinked, unlinkedChild);
        for (const selection of [[linked], [child], [child, unlinkedChild]]) {
            graph.selection = selection;
            assert.equal(context.resolveDashboardToolbarContext().moduleCell, garden);
            assert.equal(context.getActiveWorkspaceForSelection(garden), workspace);
        }
        for (const selection of [[], [unlinked], [unlinkedChild], [garden, unlinked]]) {
            graph.selection = selection;
            assert.equal(context.getActiveWorkspaceForSelection(garden) || "garden", "garden");
        }
        graph.selection = [garden, child];
        assert.equal(context.getActiveWorkspaceForSelection(garden), null, "Mixed workspaces retain the Garden fallback");
    }
}); // NEW

test("zero and multiple gardens preserve selection and ambiguity rules", () => {
    const { context, graph, showPage } = dashboardContextHarness();
    const unrelated = dashboardCell("unrelated");
    showPage(unrelated);
    assert.equal(context.resolveDashboardToolbarContext().moduleCell, null);
    assert.equal(context.resolveDashboardToolbarContext().candidates.length, 0);

    const first = dashboardCell("first", { garden_module: "1" });
    const second = dashboardCell("second", { garden_module: "1" });
    const child = dashboardCell("child", {}, first);
    const linked = dashboardCell("linked", { task_module: "1", linkedTo: "first" });
    const ambiguous = dashboardCell("ambiguous", { team_module: "1", linkedTo: "first,second" });
    showPage(first, second, child, linked, ambiguous, unrelated);
    for (const [selection, expected, reason] of [
        [[], null, "none"], [[unrelated], null, "unrelated"],
        [[first], first, "selected"], [[child], first, "selected"],
        [[linked], first, "selected"], [[ambiguous], null, "ambiguous"],
        [[first, second], null, "mixed"], [[first, unrelated], null, "unrelated"]
    ]) {
        graph.selection = selection;
        const resolved = context.resolveDashboardToolbarContext();
        assert.equal(resolved.moduleCell, expected);
        assert.equal(resolved.reason, reason);
        assert.equal(resolved.allGardens.length, 2);
    }
}); // NEW

test('drawing pages offer a renamed workspace shortcut and restore controls on return', () => { // NEW
    const { context, showPage } = dashboardContextHarness(); // NEW
    const first = { getName: () => 'Allotments' }; // NEW
    context.ui.pages = [first, {}]; // NEW
    context.window.TrellisContentPolicy = { isWorkspace: ui => ui.currentPage === first }; // NEW
    context.ui.currentPage = context.ui.pages[1]; // NEW
    showPage(); // NEW
    context.refreshViewportToolbarForSelection(); // NEW
    assert.equal(context.toolbar.leftControls.style.display, 'none'); // NEW
    assert.equal(context.toolbar.returnButton.textContent, 'Go to Allotments'); // NEW
    first.getName = () => 'Kitchen garden'; // NEW
    context.refreshViewportToolbarForSelection(); // NEW
    assert.equal(context.toolbar.returnButton.textContent, 'Go to Kitchen garden'); // NEW
    context.ui.currentPage = first; // NEW
    context.refreshViewportToolbarForSelection(); // NEW
    assert.equal(context.toolbar.returnButton.style.display, 'none'); // NEW
    assert.equal(context.toolbar.leftControls.style.display, 'flex'); // NEW
}); // NEW

test("default context follows garden count, conversion, undo, and current-page changes", () => {
    const { context, graph, model, renders, showPage } = dashboardContextHarness();
    const first = dashboardCell("first", { garden_module: "1" });
    const second = dashboardCell("second", { garden_module: "1" });
    const unrelated = dashboardCell("unrelated");
    showPage(first, unrelated);
    graph.selection = [unrelated];
    context.refreshViewportToolbarForSelection();
    model.cells.second = second;
    context.refreshViewportToolbarForSelection();
    delete model.cells.second;
    context.refreshViewportToolbarForSelection();
    delete first.attrs.garden_module;
    context.refreshViewportToolbarForSelection();
    first.attrs.garden_module = "1";
    context.refreshViewportToolbarForSelection();
    assert.deepEqual(renders, [first, null, first, null, first]);

    showPage(second);
    context.refreshViewportToolbarForSelection();
    assert.equal(context.activeToolbarModule, second);
    showPage();
    context.refreshViewportToolbarForSelection();
    assert.equal(context.activeToolbarModule, null);
    showPage(first);
    delete model.cells; // NEW: exercise the production root-traversal fallback too.
    context.refreshViewportToolbarForSelection();
    assert.equal(context.activeToolbarModule, first);
}); // NEW

test("default activation preserves selection, viewport, and selection-based share eligibility", () => {
    const { context, graph, renders, shareSelections, showPage } = dashboardContextHarness();
    const garden = dashboardCell("garden", { garden_module: "1" });
    const unrelated = dashboardCell("unrelated");
    showPage(garden, unrelated);
    const viewBefore = JSON.stringify(graph.view);
    const scrollBefore = JSON.stringify(graph.container);
    for (const selection of [[], [unrelated]]) {
        graph.selection = selection;
        context.refreshViewportToolbarForSelection();
        assert.equal(context.activeToolbarModule, garden);
        assert.equal(graph.selection, selection);
        assert.equal(context.shareSelectionState().ok, selection.length > 0);
        assert.equal(shareSelections.at(-1), selection, "Share receives only the actual selection");
    }
    assert.deepEqual(renders, [garden, garden]);
    assert.equal(JSON.stringify(graph.view), viewBefore);
    assert.equal(JSON.stringify(graph.container), scrollBefore);
    context.ui.getCurrentFile = () => null;
    context.refreshViewportToolbarForSelection();
    assert.equal(renders.at(-1), null, "No toolbar without an open diagram");
}); // NEW

test("picker searches garden names only, sorts alphabetically and retains duplicate names", () => { // CHANGE
    const { context } = dashboardContextHarness(); // CHANGE
    const kitchen = dashboardCell("kitchen", { garden_module: "1", label: "<b>Kitchen Garden</b>", city_name: "Seattle" }); // CHANGE
    const duplicate = dashboardCell("duplicate", { garden_module: "1", label: "Kitchen Garden", city_name: "Boston" }); // CHANGE
    const north = dashboardCell("north", { garden_module: "1", label: "Kitchen North", city_name: "Seattle" }); // CHANGE
    const roof = dashboardCell("roof", { garden_module: "1", label: "Rooftop", city_name: "Seattle" }); // CHANGE
    const gardens = [roof, north, kitchen, duplicate]; // CHANGE
    const matches = query => Array.from(context.matchingGardensForPicker(gardens, query), cell => cell.id); // CHANGE
    assert.deepEqual(matches(""), ["kitchen", "duplicate", "north", "roof"]); // CHANGE
    assert.deepEqual(matches("  GARden  kitCHen "), ["kitchen", "duplicate"]); // CHANGE
    assert.deepEqual(matches("north kit"), ["north"]); // CHANGE
    assert.deepEqual(matches("Seattle"), []); assert.deepEqual(matches("Boston"), []); // CHANGE
    assert.equal(context.matchingGardensForPicker([], "garden").length, 0); // CHANGE
}); // CHANGE

test("garden dashboard toolbar is mounted to the graph viewport and sized from the viewport", () => {
    const text = viewportToolbarSource();
    const fullSource = source();
    assert.match(text, /wrap\.className = "trellis-garden-dashboard-toolbar"/);
    assert.doesNotMatch(fullSource, /trellis-dashboard-map-return|Return to (?:Map|Aerial)/);
    assert.match(fullSource, /trellis-graph-control-layer/);
    assert.match(text, /function getViewportToolbarContainer\(\)/);
    assert.match(text, /return graph && graph\.container;/);
    assert.match(text, /host\.appendChild\(wrap\);/);
    assert.match(text, /wrap\.style\.position = "fixed";/);
    assert.match(text, /const host = getViewportToolbarContainer\(\);/);
    assert.match(text, /function viewportToolbarWidth\(host\)/);
    assert.match(text, /host\.getBoundingClientRect/);
    assert.match(text, /if \(rect && rect\.width\) return rect\.width;/);
    assert.match(text, /entry\.wrap\.style\.left = Math\.round\(rect\.left \|\| 0\) \+ "px";/);
    assert.match(text, /entry\.wrap\.style\.top = Math\.round\(rect\.top \|\| 0\) \+ "px";/);
    assert.match(text, /entry\.wrap\.style\.width = Math\.max\(0, Math\.round\(viewportToolbarWidth\(host\)\)\) \+ "px";/);
    const widthFunction = parse(fullSource).program.body[0].expression.arguments[0].body.body.find(node => node.type === 'FunctionDeclaration' && node.id.name === 'viewportToolbarWidth'); // NEW
    assert.doesNotMatch(fullSource.slice(widthFunction.start, widthFunction.end), /innerWidth/); // CHANGE: the independent view-options popover is bounded by the window.
});

test("garden dashboard toolbar width follows a narrowed graph container rect", () => {
    const graph = {
        container: {
            clientWidth: 1600,
            getBoundingClientRect() { return { left: 88, top: 124, width: 916, height: 700 }; }
        }
    };
    const entry = { wrap: { style: {} } };
    function getViewportToolbarContainer() { return graph && graph.container; }
    function viewportToolbarWidth(host) {
        if (!host) return 0;
        const rect = host.getBoundingClientRect ? host.getBoundingClientRect() : null;
        if (rect && rect.width) return rect.width;
        return host.clientWidth || 0;
    }
    function positionViewportToolbar(target) {
        const host = getViewportToolbarContainer();
        if (!target || !host) return;
        const rect = host.getBoundingClientRect ? host.getBoundingClientRect() : { left: 0, top: 0 };
        target.wrap.style.left = Math.round(rect.left || 0) + "px";
        target.wrap.style.top = Math.round(rect.top || 0) + "px";
        target.wrap.style.width = Math.max(0, Math.round(viewportToolbarWidth(host))) + "px";
    }
    positionViewportToolbar(entry);
    assert.equal(entry.wrap.style.left, "88px");
    assert.equal(entry.wrap.style.top, "124px");
    assert.equal(entry.wrap.style.width, "916px");
});

test("garden dashboard toolbar follows garden module and descendant selection", () => {
    const text = viewportToolbarSource();
    const fullSource = source();
    assert.match(text, /function resolveDashboardToolbarContext\(\)/);
    assert.match(text, /function selectedGardenModuleForToolbar\(\)/);
    assert.match(text, /graph\.getSelectionCells/);
    assert.match(text, /const moduleCell = isGardenModule\(cell\) \? cell : findGardenModuleAncestor\(graph, cell\);/);
    assert.match(text, /if \(!context\.moduleCell\) \{ renderBlankViewportToolbar\(context\); return; \}/);
    assert.match(fullSource, /graph\.getSelectionModel\(\)\.addListener\(mxEvent\.CHANGE, scheduleViewportToolbarRefresh\);/);
});

test("garden dashboard blank toolbar leaves module-scoped flash lookup to active render", () => {
    const blankText = blankViewportToolbarSource();
    const activeText = activeViewportToolbarSource();
    assert.doesNotMatch(blankText, /\bmoduleCell\b/); // CHANGE: root/unrelated selection has no active module.
    assert.doesNotMatch(blankText, /pendingPlanButtonFlashByModuleId/); // CHANGE: pending flashes are handled only when a module is active.
    assert.doesNotMatch(blankText, /flashPlanButton/); // CHANGE: blank toolbar cannot flash a module-specific plan button.
    assert.match(activeText, /const moduleId = cellId\(moduleCell\);/); // CHANGE
    assert.match(activeText, /pendingPlanButtonFlashByModuleId\.get\(moduleId\)/); // CHANGE
    assert.match(activeText, /flashPlanButton\(entry, moduleId, pendingFlash\.durationMs\)/); // CHANGE
});

test("garden dashboard toolbar controls use module scoped plugin contracts", () => {
    const text = viewportToolbarSource();
    assert.match(text, /window\.dispatchEvent\(new CustomEvent\(PLAN_YEAR_EVENT, \{ detail: \{ moduleCellId: cellId\(activeToolbarModule\), year \} \}\)\)/);
    assert.match(text, /window\.dispatchEvent\(new CustomEvent\(ALLOCATE_PLAN_EVENT, \{ detail: \{ moduleCellId: cellId\(activeToolbarModule\), year \} \}\)\)/);
    assert.doesNotMatch(text, /dashCellId/);
    assert.match(text, /TrellisInventories\?\.showMenu\(equipmentBtn, \{ ui, garden: activeToolbarModule \}\)/); // CHANGE
    assert.match(text, /plannerApi\.openIrrigationMode\(moduleCell, \{ preserveViewport: true \}\);/);
});

test("garden dashboard toolbar exposes share only for eligible selected scopes", () => {
    const text = viewportToolbarSource();
    assert.match(text, /const shareBtn = createToolbarButton\("Share", "Invite someone to selected modules, task boards, or garden beds", "open"\);/); // CHANGE
    assert.match(text, /rightActions\.appendChild\(shareBtn\);/);
    assert.match(text, /shareBtn\.addEventListener\("click", function \(\) \{ openShareGardenCanvasDialog\(\); \}\);/);
    assert.match(text, /function shareSelectionState\(\)/);
    assert.match(text, /users\.getEligibleShareScopes\(cells\)/); // CHANGE
    assert.match(text, /setButtonDisabled\(entry\.shareBtn, !shareState\.ok, shareState\.ok \? "Invite someone to selected areas" : shareState\.reason\);/); // CHANGE
    assert.match(text, /function openProjectSetupForShare\(\)/); // CHANGE: native project setup owns initial membership.
    assert.match(text, /window\.TrellisGardenHome\?\.showProjects\(ui\)/); // CHANGE
    assert.match(text, /Your Trellis identity needs active project membership before sharing\./); // CHANGE
    assert.match(text, /Syncthing sharing is unavailable in this Trellis build\./);
});

/** Exercise the production Share action with separate live and accepted scope state. */ // NEW
function shareActionHarness() { // NEW
    const dashboard = source(); // NEW
    const selectionStart = dashboard.indexOf('    function trellisUsersApi()'); // NEW
    const selectionEnd = dashboard.indexOf('    function incomingMessagesCount', selectionStart); // NEW
    const shareStart = dashboard.indexOf('    let pendingShareAttempt ='); // NEW
    const shareEnd = dashboard.indexOf('    /** Dismiss the personal view popover', shareStart); // NEW
    assert.ok(selectionStart >= 0 && selectionEnd > selectionStart && shareStart >= 0 && shareEnd > shareStart); // NEW
    const bed = { id: 'bed-1' }; // NEW
    const state = { // NEW
        current: { fileObject: { path: 'Garden.drawio' }, isModified: () => state.modified }, // NEW
        managed: true, modified: true, user: 'alice', selection: [bed], cells: new Map([[bed.id, bed]]), accepted: new Set(), inviteAllowed: true, // NEW
        dialogs: [], alerts: [], permissions: [], saves: 0, setups: 0 // NEW
    }; // NEW
    const shareInfo = { ok: true, managed: true }; // NEW
    const users = { // NEW
        isEnabled: () => true, isLoggedIn: () => !!state.user, getCurrentUser: () => ({ id: state.user }), // NEW
        getEligibleShareScopes: cells => ({ ok: !!cells.length, scopes: cells }), // NEW
        canInviteScopes(ids, options) { // NEW
            const scopes = Array.from(ids, id => state.cells.get(id)); // NEW
            state.permissions.push({ ids: Array.from(ids), firstShare: !!options?.firstShare }); // NEW
            if (scopes.some(cell => !cell || state.managed && !state.accepted.has(cell.id))) { // NEW
                return { ok: false, reason: 'One or more selected areas are no longer available.' }; // NEW
            } // NEW
            if (!state.inviteAllowed) return { ok: false, reason: 'You no longer have access to invite people to this area.' }; // NEW
            return { ok: true, scopes, roles: ['visitor'] }; // NEW
        } // NEW
    }; // NEW
    const sharing = { // NEW
        async whenDocumentReady() {}, // NEW
        async settleObjectEdits() { state.saves++; await state.onSave?.(); }, // NEW
        async ensureManaged() { state.setups++; await state.onSetup?.(); return shareInfo; } // NEW
    }; // NEW
    const ui = { // NEW
        getCurrentFile: () => state.current, currentPage: { getId: () => 'first' }, // NEW
        actions: { addAction(name, run) { assert.equal(name, 'trellisShareGardenProject'); state.share = run; return {}; } } // NEW
    }; // NEW
    const context = { // NEW
        ui, dashboardDisposed: false, graph: { getSelectionCells: () => state.selection }, // NEW
        window: { Trellis: { users, sharing }, trellisShare: { // NEW
            async getSyncthingShareInfo() { return { ok: true, managed: state.managed }; }, openEmailDraft() {} // NEW
        } }, // NEW
        openShareInviteDialog: scopes => state.dialogs.push(scopes), alertShareStatus: reason => state.alerts.push(reason) // NEW
    }; // NEW
    vm.runInNewContext(dashboard.slice(selectionStart, selectionEnd) + dashboard.slice(shareStart, shareEnd), context, { filename: DASHBOARD_PATH }); // NEW
    return Object.assign(state, { ui, cancelStaleShareAttempt: context.cancelStaleShareAttempt }); // NEW
} // NEW

test('Share waits for the new bed save and invites to the original selection once', async () => { // NEW
    const h = shareActionHarness(), saveStarted = Promise.withResolvers(), save = Promise.withResolvers(); // NEW
    h.onSave = () => { saveStarted.resolve(); return save.promise; }; // NEW
    const attempt = h.share(); // NEW
    await Promise.race([saveStarted.promise, attempt]); // NEW
    assert.equal(h.saves, 1); // NEW
    assert.deepEqual(h.permissions, []); // NEW
    assert.deepEqual(h.dialogs, []); // NEW
    h.selection = [{ id: 'another-bed' }]; // NEW
    const repeat = h.share(); // NEW
    const savedBed = { id: 'bed-1', label: 'North bed' }; // NEW
    h.cells.set(savedBed.id, savedBed); h.accepted.add(savedBed.id); // NEW
    save.resolve(); await Promise.all([attempt, repeat]); // NEW
    assert.equal(h.saves, 1); // NEW
    assert.equal(h.setups, 1); // NEW
    assert.deepEqual(h.dialogs, [[savedBed]]); // NEW
    assert.deepEqual(h.alerts, []); // NEW
}); // NEW

test('Share reports a save failure and allows a fresh attempt', async () => { // NEW
    const h = shareActionHarness(); // NEW
    h.onSave = () => { throw new Error('Disk full'); }; // NEW
    await h.share(); // NEW
    assert.deepEqual(h.alerts, ['Disk full']); // NEW
    assert.deepEqual(h.permissions, []); // NEW
    assert.equal(h.setups, 0); // NEW
    h.onSave = () => h.accepted.add('bed-1'); // NEW
    await h.share(); // NEW
    assert.equal(h.saves, 2); // NEW
    assert.equal(h.dialogs.length, 1); // NEW
}); // NEW

for (const [change, switchContext] of [ // NEW
    ['document', h => { h.current = { ...h.current }; }], // NEW
    ['page', h => { h.ui.currentPage = { getId: () => 'second' }; }], // NEW
    ['user', h => { h.user = 'bob'; }] // NEW
]) test(`Share stops if the ${change} changes during a save`, async () => { // NEW
    const h = shareActionHarness(); // NEW
    h.onSave = () => { switchContext(h); h.accepted.add('bed-1'); }; // NEW
    await h.share(); // NEW
    assert.deepEqual(h.permissions, []); // NEW
    assert.deepEqual(h.alerts, []); // NEW
    assert.deepEqual(h.dialogs, []); // NEW
}); // NEW

test('Share stays cancelled after navigating away and back during a save', async () => { // NEW
    const h = shareActionHarness(); // NEW
    h.onSave = () => { // NEW
        const page = h.ui.currentPage; // NEW
        h.ui.currentPage = { getId: () => 'second' }; // NEW
        h.cancelStaleShareAttempt(); // NEW
        h.ui.currentPage = page; h.accepted.add('bed-1'); // NEW
    }; // NEW
    await h.share(); // NEW
    assert.deepEqual(h.permissions, []); // NEW
    assert.deepEqual(h.dialogs, []); // NEW
}); // NEW

test('Share rejects a selected bed removed during the save', async () => { // NEW
    const h = shareActionHarness(); // NEW
    h.onSave = () => h.cells.delete('bed-1'); // NEW
    await h.share(); // NEW
    assert.deepEqual(h.alerts, ['One or more selected areas are no longer available.']); // NEW
    assert.deepEqual(h.dialogs, []); // NEW
}); // NEW

test('Share uses the permission decision after the save', async () => { // NEW
    const h = shareActionHarness(); // NEW
    h.accepted.add('bed-1'); // NEW
    h.onSave = () => { h.inviteAllowed = false; }; // NEW
    await h.share(); // NEW
    assert.deepEqual(h.alerts, ['You no longer have access to invite people to this area.']); // NEW
    assert.deepEqual(h.dialogs, []); // NEW
}); // NEW

test('Share opens from a clean managed project without an extra save', async () => { // NEW
    const h = shareActionHarness(); // NEW
    h.modified = false; h.accepted.add('bed-1'); // NEW
    await h.share(); // NEW
    assert.equal(h.saves, 0); // NEW
    assert.equal(h.dialogs.length, 1); // NEW
}); // NEW

test('Share waits for existing first-share setup to save an unnamed garden', async () => { // NEW
    const h = shareActionHarness(), setupStarted = Promise.withResolvers(), setup = Promise.withResolvers(); // NEW
    h.managed = false; h.current.fileObject = null; // NEW
    h.onSetup = async () => { // NEW
        setupStarted.resolve(); await setup.promise; // NEW
        h.managed = true; h.accepted.add('bed-1'); // NEW
    }; // NEW
    const attempt = h.share(); // NEW
    await Promise.race([setupStarted.promise, attempt]); // NEW
    assert.equal(h.setups, 1); // NEW
    assert.deepEqual(h.permissions, [{ ids: ['bed-1'], firstShare: true }]); // NEW
    assert.deepEqual(h.dialogs, []); // NEW
    setup.resolve(); await attempt; // NEW
    assert.equal(h.saves, 0); // NEW
    assert.equal(h.dialogs.length, 1); // NEW
}); // NEW

test("garden dashboard toolbar groups tools left and project actions right", () => { // CHANGE
    const text = viewportToolbarSource();
    assert.match(text, /leftControls\.className = "trellis-garden-dashboard-toolbar-left"/);
    assert.match(text, /rightActions\.className = "trellis-garden-dashboard-toolbar-right"/);
    assert.match(text, /leftControls\.appendChild\(gardenPickerWrap\);[\s\S]*leftControls\.appendChild\(createGardenBtn\);[\s\S]*leftControls\.appendChild\(workspaceWrap\);[\s\S]*leftControls\.appendChild\(taskBoardSelect\);[\s\S]*yearControls\.append\(prev, yearLabel, next\);[\s\S]*leftControls\.appendChild\(yearControls\);[\s\S]*leftControls\.appendChild\(planBtn\);[\s\S]*leftControls\.appendChild\(allocateBtn\);[\s\S]*leftControls\.appendChild\(irrigationBtn\);[\s\S]*leftControls\.appendChild\(equipmentBtn\);/); // CHANGE: the garden selector is the first control, without a duplicate name label.
    assert.doesNotMatch(text, /\bgardenName\b|trellis-garden-dashboard-active-garden/); // NEW
    assert.doesNotMatch(text, /leftControls\.appendChild\(roadmapBtn\)/); // NEW
    assert.match(text, /rightActions\.appendChild\(messagesBtn\);[\s\S]*rightActions\.appendChild\(shareBtn\);[\s\S]*rightActions\.appendChild\(syncBtn\);/); // CHANGE
    assert.match(text, /controls\.appendChild\(leftControls\);[\s\S]*controls\.appendChild\(rightActions\);/);
});

test("garden dashboard toolbar disables Allocate until the selected year has saved crops", () => {
    const fullSource = source();
    const text = viewportToolbarSource();
    assert.match(fullSource, /const ALLOCATE_NO_PLAN_TITLE = "Create a year plan before allocating\.";[\s\S]*const ALLOCATE_DRAFT_PLAN_TITLE = "Finish and save the year plan draft before allocating\.";[\s\S]*const ALLOCATE_EMPTY_PLAN_TITLE = "Add at least one crop to the year plan before allocating\.";/);
    assert.match(fullSource, /function allocationPlanStatus\(moduleCell, year\)/);
    assert.match(fullSource, /const planObj = getPlanYearObject\(moduleCell, year\);/);
    assert.match(fullSource, /getPlanYearDraftObject\(moduleCell, year\)/);
    assert.match(fullSource, /const crops = Array\.isArray\(planObj\.crops\) \? planObj\.crops : \[\];/);
    assert.match(fullSource, /crops\.length[\s\S]*\{ enabled: true, title: "Allocate the current plan" \}/);
    assert.match(text, /const allocateStatus = allocationPlanStatus\(moduleCell, year\);/);
    assert.match(text, /setButtonDisabled\(entry\.allocateBtn, gardenToolsDisabled \|\| !allocateStatus\.enabled, gardenToolsDisabled \? WORKSPACE_DISABLED_TITLE : allocateStatus\.title\);/);

    function getCellAttr(cell, key, fallbackValue) {
        return cell && cell.attrs && Object.prototype.hasOwnProperty.call(cell.attrs, key) ? cell.attrs[key] : fallbackValue;
    }
    function safeJsonParse(value, fallbackValue) {
        try { return JSON.parse(String(value || "")); } catch (_) { return fallbackValue; }
    }
    function getPlanYearObject(moduleCell, year) {
        const raw = getCellAttr(moduleCell, "plan_year_json", "");
        if (!raw) return null;
        const root = safeJsonParse(raw, null);
        if (!root || typeof root !== "object") return null;
        const obj = root[String(year)];
        return obj && typeof obj === "object" ? obj : null;
    }
    function getPlanYearDraftObject(moduleCell, year) {
        const raw = getCellAttr(moduleCell, "plan_year_drafts_json", "");
        if (!raw) return null;
        const root = safeJsonParse(raw, null);
        if (!root || typeof root !== "object") return null;
        const obj = root[String(year)];
        return obj && typeof obj === "object" ? obj : null;
    }
    function allocationPlanStatus(moduleCell, year) {
        const planObj = getPlanYearObject(moduleCell, year);
        if (!planObj && getPlanYearDraftObject(moduleCell, year)) return { enabled: false, title: "Finish and save the year plan draft before allocating." };
        if (!planObj) return { enabled: false, title: "Create a year plan before allocating." };
        const crops = Array.isArray(planObj.crops) ? planObj.crops : [];
        return crops.length
            ? { enabled: true, title: "Allocate the current plan" }
            : { enabled: false, title: "Add at least one crop to the year plan before allocating." };
    }

    assert.deepEqual(allocationPlanStatus({ attrs: {} }, 2026), { enabled: false, title: "Create a year plan before allocating." });
    assert.deepEqual(allocationPlanStatus({ attrs: { plan_year_drafts_json: JSON.stringify({ 2026: { plan: { crops: [{}] } } }) } }, 2026), { enabled: false, title: "Finish and save the year plan draft before allocating." });
    assert.deepEqual(allocationPlanStatus({ attrs: { plan_year_json: JSON.stringify({ 2026: { crops: [] } }) } }, 2026), { enabled: false, title: "Add at least one crop to the year plan before allocating." });
    assert.deepEqual(allocationPlanStatus({ attrs: { plan_year_json: JSON.stringify({ 2026: { crops: [{}] } }) } }, 2026), { enabled: true, title: "Allocate the current plan" });
    assert.deepEqual(allocationPlanStatus({ attrs: { plan_year_json: JSON.stringify({ 2026: { crops: [{}] } }), plan_year_drafts_json: JSON.stringify({ 2026: { plan: { crops: [{}] } } }) } }, 2026), { enabled: true, title: "Allocate the current plan" });
    assert.deepEqual(allocationPlanStatus({ attrs: { plan_year_json: JSON.stringify({ 2025: { crops: [{}] } }) } }, 2026), { enabled: false, title: "Create a year plan before allocating." });
});

test("garden dashboard blank state keeps controls visible and exposes searchable garden picker", () => {
    const text = viewportToolbarSource();
    assert.match(text, /function renderBlankViewportToolbar\(context\)/);
    assert.match(text, /entry\.gardenPickerName\.textContent = "Select garden…";/); // CHANGE
    assert.match(text, /setGardenActionControlsDisabled\(entry, true\);/);
    assert.match(text, /entry\.workspaceWrap\.style\.display = "none";/);
    assert.match(text, /const gardenPickerWrap = document\.createElement\("div"\);/);
    assert.match(text, /gardenPickerWrap\.className = "trellis-garden-dashboard-picker";/);
    assert.match(text, /const gardenPickerBtn = createToolbarButton\("", "Select a garden", "open"\);/); // CHANGE
    assert.match(text, /const search = document\.createElement\("input"\);[\s\S]*search\.type = "search";[\s\S]*search\.className = "trellis-garden-dashboard-garden-search";/);
    assert.match(text, /search\.placeholder = "Search gardens";/); // CHANGE
    assert.match(text, /search\.setAttribute\("aria-label", "Search gardens"\);/); // NEW
});

test("garden dashboard waits for an opened diagram before rendering toolbar", () => {
    const text = viewportToolbarSource();
    const fullSource = source();
    assert.match(text, /function dashboardDiagramIsOpen\(\)/);
    assert.match(text, /ui\.getCurrentFile\(\)/);
    assert.match(text, /if \(!dashboardDiagramIsOpen\(\)\) \{ hideViewportToolbar\(\); return; \}/);
    assert.match(text, /function handleDashboardDiagramOpened\(\)/);
    assert.match(text, /startupGardenFocusDone = false;/);
    assert.match(fullSource, /ui\.editor\.addListener\("fileLoaded", handleDashboardDiagramOpened\);/);
});

test("garden dashboard picker has no city controls or grouping", () => { // CHANGE
    const text = viewportToolbarSource(); // CHANGE
    assert.match(text, /function matchingGardensForPicker\(gardens, searchText\)/); // CHANGE
    assert.doesNotMatch(text, /trellis-garden-dashboard-city-select|trellis-garden-dashboard-picker-city|clusters\.getCity\(/); // CHANGE
    assert.match(text, /gardenLabel\(left\)\.localeCompare\(gardenLabel\(right\)\)/); // CHANGE
}); // CHANGE

test("garden dashboard picker selection and no-garden create path select and zoom gardens", () => {
    const text = viewportToolbarSource();
    const fullSource = source();
    assert.match(text, /function selectAndZoomToGarden\(moduleCell\)/);
    assert.match(text, /graph\.setSelectionCell\(moduleCell\)/);
    assert.match(text, /function cellBoundsInModel\(cell\)/);
    assert.match(text, /graph\.view && graph\.view\.getState \? graph\.view\.getState\(cell\) : null/);
    assert.match(text, /x: Number\(state\.x\) \/ scale - \(Number\(translate\.x\) \|\| 0\)/);
    assert.match(text, /parentGeo = model\.getGeometry \? model\.getGeometry\(parent\) : null/);
    assert.match(text, /function zoomGardenToViewport\(moduleCell\)/);
    assert.match(text, /const bounds = cellBoundsInModel\(moduleCell\);/);
    assert.doesNotMatch(text, /model\.getGeometry\(moduleCell\)/);
    assert.match(text, /graph\.fitWindow\(bounds, 48\);/);
    assert.doesNotMatch(text, /scrollRectToVisible\(bounds\)/);
    assert.match(text, /if \(!graph\.__trellisGeographic\?\.active\(\) && graph\.view && Number\(graph\.view\.scale\) > 1 && graph\.zoomTo\) graph\.zoomTo\(1\);/);
    assert.match(text, /if \(graph\.scrollCellToVisible\) graph\.scrollCellToVisible\(moduleCell, true\);/);
    assert.match(fullSource, /const DEFAULT_MODULE_WIDTH = 160;/);
    assert.match(fullSource, /const DEFAULT_MODULE_HEIGHT = 100;/);
    assert.match(text, /function visibleViewportGardenInsertPoint\(\)/);
    assert.match(text, /if \(graph\.getCenterInsertPoint\) return graph\.getCenterInsertPoint\(moduleBounds\);/);
    assert.match(text, /- moduleBounds\.width \/ 2/);
    assert.match(text, /- moduleBounds\.height \/ 2/);
    const calls = [];
    const graph = {__trellisSettings:{createGarden:point => calls.push(point)}};
    const create = new Function('graph','visibleViewportGardenInsertPoint',
        text.slice(text.indexOf('function createGardenFromDashboard()'),text.indexOf('function runStartupGardenFocusOnce()')) +
        'return createGardenFromDashboard;')(graph, () => ({x:35,y:50}));
    create();
    graph.__trellisGeographic = {active:()=>true, createModule:type=>calls.push(type)};
    create();
    assert.deepEqual(calls,[{x:35,y:50},'garden']);
    assert.match(text, /entry\.createGardenBtn\.style\.display = candidates\.length \? "none" : "inline-block";/);
    assert.ok(text.includes('createToolbarButton("Create a new garden", "Create a garden with companion team, task, and roadmap workspaces.", "add")')); // NEW
    assert.ok(text.includes('setButtonDisabled(entry.createGardenBtn, false, "Create a garden with companion team, task, and roadmap workspaces.")')); // NEW: refreshing the toolbar must preserve the creation tooltip.
});

test("garden dashboard startup focuses sole garden only once", () => {
    const text = viewportToolbarSource();
    const fullSource = source();
    assert.match(text, /let startupGardenFocusDone = false;/);
    assert.match(text, /function runStartupGardenFocusOnce\(\)/);
    assert.match(text, /if \(startupGardenFocusDone\) return;/);
    assert.match(text, /const context = resolveDashboardToolbarContext\(\);[\s\S]*if \(context\.moduleCell\) \{[\s\S]*selectAndZoomToGarden\(context\.moduleCell\);[\s\S]*return;[\s\S]*\}/);
    assert.match(text, /const remembered = rememberedGardenModuleForStartup\(\);[\s\S]*if \(remembered\) \{[\s\S]*selectAndZoomToGarden\(remembered\);[\s\S]*return;[\s\S]*\}/);
    assert.match(text, /if \(gardens\.length !== 1\) return;/);
    assert.match(text, /selectAndZoomToGarden\(gardens\[0\]\);/);
    assert.match(fullSource, /scheduleStartupGardenFocus\(\);/);
});

test("garden dashboard persists the last selected garden by diagram page and user", () => {
    const text = viewportToolbarSource();
    const fullSource = source();
    assert.match(fullSource, /const LAST_GARDEN_STORAGE_PREFIX = "trellis\.gardenDashboard\.lastGarden\.v1";/);
    assert.match(text, /const lastGardenSelectionByPreferenceKey = new Map\(\);/);
    assert.match(text, /function currentDashboardPageKey\(\)/);
    assert.match(text, /const page = ui && ui\.currentPage;/);
    assert.match(text, /typeof page\.getId === "function" \? page\.getId\(\) : \(page && page\.id\)/);
    assert.match(text, /function diagramPreferenceKey\(create\)/);
    assert.match(text, /typeof users\.getDiagramKey !== "function"/);
    assert.match(text, /users\.getDiagramKey\(\{ create: !!create \}\)/);
    assert.match(text, /function lastGardenPreferenceKey\(create\)/);
    assert.match(text, /LAST_GARDEN_STORAGE_PREFIX \+ ":" \+ diagramKey \+ ":" \+ currentDashboardPageKey\(\) \+ ":" \+ workspaceUserScopeKey\(\)/);
    assert.match(text, /return current && current\.id \? "user:" \+ current\.id : "shared";/);
    assert.match(text, /function loadRememberedGardenId\(\)/);
    assert.match(text, /function saveRememberedGardenId\(moduleCell\)/);
    assert.match(text, /function clearRememberedGardenId\(\)/);
});

test("garden dashboard updates last garden memory only for unambiguous garden contexts", () => {
    const text = viewportToolbarSource();
    assert.match(text, /function saveResolvedGardenSelection\(context\)/);
    assert.match(text, /if \(context && context\.moduleCell\) saveRememberedGardenId\(context\.moduleCell\);/);
    assert.match(text, /const context = resolveDashboardToolbarContext\(\);[\s\S]*if \(!context\.moduleCell\) \{ renderBlankViewportToolbar\(context\); return; \}[\s\S]*saveResolvedGardenSelection\(context\);/);
    assert.match(text, /function resolveDashboardToolbarContext\(\)/);
    assert.match(text, /if \(ambiguous\.length\) \{[\s\S]*return \{ moduleCell: null, candidates: sortGardensForPicker\(filtered\), allGardens, reason: "ambiguous" \};/);
    assert.match(text, /if \(unique\.length === 1\) return \{ moduleCell: unique\[0\], candidates: allGardens, allGardens, reason: "selected" \};/);
    assert.match(text, /return \{ moduleCell: null, candidates: allGardens, allGardens, reason: "mixed" \};/);
});

test("garden dashboard startup uses selected remembered then sole-garden fallback", () => {
    const text = viewportToolbarSource();
    assert.match(text, /function rememberedGardenModuleForStartup\(\)/);
    assert.match(text, /const id = loadRememberedGardenId\(\);/);
    assert.match(text, /const moduleCell = model\.getCell\(id\);/);
    assert.match(text, /if \(moduleCell && isGardenModule\(moduleCell\)\) return moduleCell;/);
    assert.match(text, /clearRememberedGardenId\(\);[\s\S]*return null;/);
    assert.match(text, /function runStartupGardenFocusOnce\(\)/);
    assert.match(text, /const context = resolveDashboardToolbarContext\(\);[\s\S]*selectAndZoomToGarden\(context\.moduleCell\);[\s\S]*const remembered = rememberedGardenModuleForStartup\(\);[\s\S]*selectAndZoomToGarden\(remembered\);[\s\S]*const gardens = collectGardenModules\(\);[\s\S]*selectAndZoomToGarden\(gardens\[0\]\);/);
});

test("garden dashboard last garden restore runs only on file open, not page switch", () => {
    const fullSource = source();
    assert.match(fullSource, /ui\.editor\.addListener\("fileLoaded", handleDashboardDiagramOpened\);/);
    assert.doesNotMatch(fullSource, /addListener\("pageSelected", handleDashboardDiagramOpened\)/);
    assert.doesNotMatch(fullSource, /addListener\("pageSelected", scheduleStartupGardenFocus\)/);
});

test("garden dashboard resolves linked and ambiguous module contexts", () => {
    const text = viewportToolbarSource();
    assert.match(text, /function linkedGardenModulesForCompanion\(moduleCell\)/);
    assert.match(text, /const typedGardenId = getCellAttr\(moduleCell, "trellis_garden_module_id", ""\) \|\| getCellAttr\(moduleCell, "roadmap_garden_module_id", ""\);/); // CHANGE
    assert.match(text, /const taskModule = isTaskModule\(cell\) \? cell : findTaskModuleAncestor\(graph, cell\);[\s\S]*if \(taskModule\) return linkedGardenModulesForCompanion\(taskModule\);/);
    assert.match(text, /const teamModule = isTeamModule\(cell\) \? cell : findTeamModuleAncestor\(graph, cell\);[\s\S]*if \(teamModule\) return linkedGardenModulesForCompanion\(teamModule\);/);
    assert.match(text, /const roadmapModule = isRoadmapModule\(cell\) \? cell : findRoadmapModuleAncestor\(graph, cell\);[\s\S]*if \(roadmapModule\) return linkedGardenModulesForCompanion\(roadmapModule\);/); // NEW
    assert.match(text, /if \(ambiguous\.length\) \{[\s\S]*return \{ moduleCell: null, candidates: sortGardensForPicker\(filtered\), allGardens, reason: "ambiguous" \};/);
    assert.match(text, /if \(unique\.length === 1\) return \{ moduleCell: unique\[0\], candidates: allGardens, allGardens, reason: "selected" \};/);
    assert.match(text, /return \{ moduleCell: null, candidates: allGardens, allGardens, reason: "mixed" \};/);
});

test("garden dashboard applies selected year to linked task module cards", () => {
    const text = source();
    assert.match(text, /function collectLinkedTaskBoardCards\(moduleCell\)/);
    assert.match(text, /api\.listBoardsForGarden\(moduleCell\)/);
    assert.match(text, /getDescendants\(board\)\.forEach\(function \(cell\)/);
    assert.match(text, /if \(!isKanbanCard\(cell\) \|\| \(id && seen\.has\(id\)\)\) return;/);
    assert.match(text, /TrellisPreferences\.gardenView\(ui\)\.setFilter/); // CHANGE
    assert.match(text, /!shouldRenderTaskCard\(cell, year\)/); // CHANGE
    assert.match(text, /notifyYearFilterChanged\(moduleCell, selectedYear\)/); // CHANGE
    assert.doesNotMatch(text.slice(text.indexOf('function applyYearVisibility'), text.indexOf('function applyYearVisibility')+1400), /setYearHidden|setVisible/); // CHANGE
});

test("garden dashboard derives active workspace from selection", () => {
    const text = viewportToolbarSource();
    assert.match(text, /function getActiveWorkspaceForSelection\(moduleCell\)/); // CHANGE
    assert.match(text, /function getSelectedWorkspaceForCell\(cell\)/);
    assert.match(text, /if \(isGardenModule\(cell\) \|\| findGardenModuleAncestor\(graph, cell\)\) return "garden";/);
    assert.match(text, /if \(isTaskModule\(cell\) \|\| findTaskModuleAncestor\(graph, cell\)\) return "tasks";/);
    assert.match(text, /if \(isTeamModule\(cell\) \|\| findTeamModuleAncestor\(graph, cell\)\) return "team";/);
    assert.match(text, /if \(isRoadmapModule\(cell\) \|\| findRoadmapModuleAncestor\(graph, cell\)\) return "roadmap";/); // NEW
    assert.match(text, /return workspaces\.size === 1 \? Array\.from\(workspaces\)\[0\] : null;/);
    assert.match(text, /applyWorkspaceSegmentState\(entry\.workspaceGardenBtn, activeWorkspace === "garden", false\);/);
    assert.match(text, /applyWorkspaceSegmentState\(entry\.workspaceTasksBtn, activeWorkspace === "tasks", false\);/);
    assert.match(text, /applyWorkspaceSegmentState\(entry\.workspaceTeamBtn, activeWorkspace === "team", false\);/);
    assert.match(text, /applyWorkspaceSegmentState\(entry\.workspaceRoadmapBtn, activeWorkspace === "roadmap", false\);/); // NEW
});

test("garden workspace switcher repairs companions and pulses destinations", () => {
    const text = viewportToolbarSource();
    assert.match(text, /function ensureWorkspaceTaskModule\(moduleCell\)/);
    assert.match(text, /modules\.ensureGardenTaskModule\(moduleCell, \{ createMainBoard: true \}\)/);
    assert.match(text, /function ensureWorkspaceTeamModule\(moduleCell\)/);
    assert.match(text, /modules\.ensureGardenTeamModule\(moduleCell\)/);
    assert.match(text, /const roadmap = api\.openRoadmapForGarden\(moduleCell\);/); // NEW
    assert.match(text, /function pulseWorkspaceDestination\(cell\)/);
    assert.match(text, /trellis-garden-workspace-destination-pulse/);
    assert.match(text, /setTimeout\(function \(\) \{ pulseWorkspaceDestination\(openedBoard \|\| taskModule\); \}, 0\);/);
    assert.match(text, /setTimeout\(function \(\) \{ pulseWorkspaceDestination\(teamModule\); \}, 0\);/);
    assert.match(text, /setTimeout\(function \(\) \{ pulseWorkspaceDestination\(roadmap\); \}, 0\);/); // NEW
    assert.doesNotMatch(text, /model\.add\(.*trellis-garden-workspace-destination-pulse/);
});

test("garden dashboard hides garden tools outside Garden workspace", () => { // CHANGE
    const text = viewportToolbarSource();
    const fullSource = source();
    assert.match(fullSource, /const WORKSPACE_DISABLED_TITLE = "Return to Garden workspace before using garden tools\.";/);
    assert.match(text, /const gardenToolsDisabled = !!graph\.__trellisGeographic\?\.active\(\) \|\| activeWorkspace === "tasks" \|\| activeWorkspace === "team" \|\| activeWorkspace === "roadmap";/); // CHANGE
    assert.match(text, /const yearControlsDisabled = !!graph\.__trellisGeographic\?\.active\(\) \|\| activeWorkspace === "team" \|\| activeWorkspace === "roadmap";/); // CHANGE
    assert.match(text, /setGardenActionControlsDisabled\(entry, gardenToolsDisabled, gardenToolsDisabled \? WORKSPACE_DISABLED_TITLE : ""\);/);
    assert.match(text, /setYearActionControlsDisabled\(entry, yearControlsDisabled, yearControlsDisabled \? WORKSPACE_DISABLED_TITLE : ""\);/);
    assert.match(text, /\[entry\.planBtn, entry\.equipmentBtn, entry\.irrigationBtn, entry\.recipesBtn, entry\.allocateBtn\]/); // CHANGE
    assert.match(text, /\[entry\.prev, entry\.next\]\.forEach/);
    assert.match(text, /setYearActionControlsDisabled\(entry, true\);/);
    assert.doesNotMatch(text, /entry\.workspaceGardenBtn[\s\S]{0,120}setButtonDisabled/);
    assert.match(text, /const showTaskBoardSelect = activeWorkspace === "tasks" && taskBoards\.length > 1;/);
    assert.match(text, /entry\.taskBoardSelect\.disabled = !taskApi \|\| !showTaskBoardSelect;/);
    assert.match(text, /entry\.taskBoardSelect\.style\.display = showTaskBoardSelect \? "" : "none";/);
});

test("garden dashboard toolbar exposes Garden Workspace Switcher with task badge and selector", () => {
    const text = viewportToolbarSource();
    const fullSource = source();
    assert.match(text, /const workspaceSwitcher = createWorkspaceSwitcher\(\);/);
    assert.match(text, /const workspaceGardenBtn = workspaceSwitcher\.gardenBtn;/);
    assert.match(text, /const workspaceTasksBtn = workspaceSwitcher\.tasksBtn;/);
    assert.match(text, /const workspaceTeamBtn = workspaceSwitcher\.teamBtn;/);
    assert.match(text, /const workspaceRoadmapBtn = workspaceSwitcher\.roadmapBtn;/); // NEW
    assert.match(text, /const taskBoardSelect = createTaskBoardSelect\(\);/);
    assert.match(fullSource, /select\.title = "Task Boards";/);
    assert.match(fullSource, /select\.setAttribute\("aria-label", "Task Boards"\);/);
    assert.match(fullSource, /select\.addEventListener\(type, stopToolbarNativeControlEvent\);/); // NEW
    assert.match(fullSource, /function isToolbarNativeControl\(target\)/); // NEW
    assert.match(text, /if \(isToolbarNativeControl\(evt && evt\.target\)\) \{ stopToolbarNativeControlEvent\(evt\); return; \} mxEvent\.consume\(evt\);/); // NEW
    assert.match(fullSource, /function createWorkspaceSwitcher\(\)/);
    assert.match(fullSource, /trellis-garden-workspace-switcher/);
    assert.match(fullSource, /const roadmapBtn = createWorkspaceSegment\("Roadmap", "roadmap"\);/); // NEW
    assert.match(fullSource, /return \{ wrap, gardenBtn, tasksBtn, teamBtn, roadmapBtn \};/); // NEW
    assert.match(fullSource, /trellis-garden-workspace-task-badge/);
    assert.doesNotMatch(fullSource, /function createTaskBoardButton\(\)/);
    assert.doesNotMatch(fullSource, /trellis-task-board-toolbar-badge/);
    assert.doesNotMatch(fullSource, /createToolbarButton\("Main Roadmap"/); // NEW
    assert.match(fullSource, /function taskBoardOptionLabel\(boardSummary\)/);
    assert.match(fullSource, /return String\(boardSummary && boardSummary\.name \|\| "Kanban"\);/);
    assert.match(fullSource, /const TASK_BOARD_KEY = "KANBAN_BOARD";/);
    assert.match(fullSource, /const LEGACY_TASK_BOARD_KEY = "MAIN_KANBAN_BOARD";/);
    assert.match(fullSource, /function selectedTaskBoardIdForSelection\(\)/);
    assert.match(fullSource, /findTaskBoardAncestor\(cell\)/);
    assert.doesNotMatch(fullSource, /count \? " \(" \+ count \+ "\)" : ""/);
    assert.doesNotMatch(fullSource, /years\.length \? " " \+ years\.join\(", "\) : ""/);
    assert.match(text, /workspaceGardenBtn\.addEventListener\("click", function \(\) \{ openGardenWorkspace\(activeToolbarModule, "garden"\); \}\);/);
    assert.match(text, /workspaceTasksBtn\.addEventListener\("click", function \(\) \{ openToolbarTaskBoard\(activeToolbarModule, taskBoardSelect\.value\); \}\);/);
    assert.match(text, /workspaceTeamBtn\.addEventListener\("click", function \(\) \{ openGardenWorkspace\(activeToolbarModule, "team"\); \}\);/);
    assert.match(text, /workspaceRoadmapBtn\.addEventListener\("click", function \(\) \{ openGardenWorkspace\(activeToolbarModule, "roadmap"\); \}\);/); // NEW
    assert.match(text, /taskBoardSelect\.addEventListener\("change", function \(\) \{ if \(activeToolbarModule && taskBoardSelect\.value\) \{ saveRememberedTaskBoardId\(activeToolbarModule, taskBoardSelect\.value\); openToolbarTaskBoard\(activeToolbarModule, taskBoardSelect\.value\); \} \}\);/);
    assert.match(text, /const showTaskBoardSelect = activeWorkspace === "tasks" && taskBoards\.length > 1;/);
    assert.match(text, /entry\.taskBoardSelect\.style\.display = showTaskBoardSelect \? "" : "none";/);
    assert.match(text, /entry\.taskBoardSelect\.disabled = !taskApi \|\| !showTaskBoardSelect;/);
    assert.match(text, /entry\.taskBoardSelect\.title = "Task Boards";/);
});

test("garden dashboard toolbar uses task manager API for boards and unseen counts", () => {
    const text = viewportToolbarSource();
    const fullSource = source();
    assert.match(fullSource, /function taskManagerApi\(\)/);
    assert.match(fullSource, /const requestedBoardId = boardId \|\| selectedTaskBoardIdForGarden\(moduleCell, taskBoards, ""\);/);
    assert.match(fullSource, /const openedBoard = api\.openBoardForGarden\(moduleCell, requestedBoardId, year\);/);
    assert.match(text, /taskApi\.setActiveDashboardContext\(moduleCell, year\);/);
    assert.match(text, /taskApi\.listBoardsForGarden\(moduleCell\)/);
    assert.match(text, /taskApi\.unseenCreatedSummaryForGarden\(moduleCell\)/);
    assert.match(text, /renderWorkspaceSwitcher\(entry, activeWorkspace, taskSummary\);/);
    assert.match(text, /badge\.style\.display = badgeTotal > 0 \? "" : "none";/);
    assert.match(fullSource, /window\.addEventListener\("trellisTaskBoardSeenStateChanged", scheduleViewportToolbarRefresh\);/);
});

test("garden dashboard toolbar persists the selected task board in local user storage", () => {
    const text = viewportToolbarSource();
    const fullSource = source();
    assert.match(text, /const taskBoardSelectionByPreferenceKey = new Map\(\);/);
    assert.match(fullSource, /const WORKSPACE_TASK_BOARD_STORAGE_PREFIX = "trellis\.gardenDashboard\.workspaceTaskBoard\.v1";/);
    assert.match(text, /function workspaceUserScopeKey\(\)/);
    assert.match(text, /return current && current\.id \? "user:" \+ current\.id : "shared";/);
    assert.match(text, /function loadRememberedTaskBoardId\(moduleCell\)/);
    assert.match(text, /function saveRememberedTaskBoardId\(moduleCell, boardId\)/);
    assert.match(text, /if \(requestedBoardId\) saveRememberedTaskBoardId\(moduleCell, requestedBoardId\);/);
    assert.match(text, /if \(openedBoardId\) saveRememberedTaskBoardId\(moduleCell, openedBoardId\);/);
    assert.match(text, /const preferredBoardId = selectedTaskBoardIdForGarden\(moduleCell, taskBoards, entry\.taskBoardSelect\.value, selectedTaskBoardIdForSelection\(\)\);/);
    assert.match(text, /if \(taskBoardIdInList\(boards, selectedBoardId\)\) return String\(selectedBoardId \|\| ""\);/);
    assert.match(text, /if \(id && id === preferredBoardId\) selectedBoardId = id;/);
    assert.match(text, /if \(selectedBoardId\) entry\.taskBoardSelect\.value = selectedBoardId;/);
});

test("garden dashboard selected task board resolver is strict across selected cells", () => {
    const TASK_BOARD_KEY = "KANBAN_BOARD";
    const LEGACY_TASK_BOARD_KEY = "MAIN_KANBAN_BOARD";
    const root = { id: "root" };
    const boardA = { id: "board-a", attrs: { board_key: TASK_BOARD_KEY }, parent: root };
    const boardB = { id: "board-b", attrs: { board_key: TASK_BOARD_KEY }, parent: root };
    const legacyBoard = { id: "legacy-board", attrs: { board_key: LEGACY_TASK_BOARD_KEY }, parent: root };
    const laneA = { id: "lane-a", parent: boardA };
    const cardA = { id: "card-a", parent: laneA };
    const taskModule = { id: "task-module", attrs: { task_module: "1" }, parent: root };

    function getCellAttr(cell, key, def = "") {
        return cell && cell.attrs && Object.prototype.hasOwnProperty.call(cell.attrs, key) ? cell.attrs[key] : def;
    }
    function cellId(cell) {
        return cell && cell.id || "";
    }
    function isTaskBoard(cell) {
        const key = getCellAttr(cell, "board_key", "");
        return key === TASK_BOARD_KEY || key === LEGACY_TASK_BOARD_KEY;
    }
    function findTaskBoardAncestor(cell) {
        let cur = cell;
        while (cur) {
            if (isTaskBoard(cur)) return cur;
            cur = cur.parent || null;
        }
        return null;
    }
    function selectedTaskBoardIdForSelection(selected) {
        if (!selected.length) return "";
        let selectedBoardId = "";
        for (const cell of selected) {
            const board = findTaskBoardAncestor(cell);
            const id = cellId(board);
            if (!id) return "";
            if (selectedBoardId && selectedBoardId !== id) return "";
            selectedBoardId = id;
        }
        return selectedBoardId;
    }

    assert.equal(selectedTaskBoardIdForSelection([boardA]), "board-a");
    assert.equal(selectedTaskBoardIdForSelection([cardA]), "board-a");
    assert.equal(selectedTaskBoardIdForSelection([laneA, cardA]), "board-a");
    assert.equal(selectedTaskBoardIdForSelection([legacyBoard]), "legacy-board");
    assert.equal(selectedTaskBoardIdForSelection([cardA, boardB]), "");
    assert.equal(selectedTaskBoardIdForSelection([taskModule]), "");
    assert.equal(selectedTaskBoardIdForSelection([cardA, taskModule]), "");
});

test("garden dashboard toolbar marks Irrigation active with existing blue", t => { // CHANGE
    const text = viewportToolbarSource();
    const fullSource = source();
    assert.match(fullSource, /const IRRIGATION_MODE_CHANGED_EVENT = "trellisIrrigationModeChanged";/);
    assert.match(fullSource, /const IRRIGATION_ACTIVE_BACKGROUND = "#eff6ff";/);
    assert.match(fullSource, /const IRRIGATION_ACTIVE_TEXT = "#1e3a8a";/);
    assert.match(text, /function activeIrrigationModuleMatches\(moduleCell\)/);
    assert.match(text, /plannerApi\.isIrrigationModeActive\(moduleCell\)/);
    assert.match(text, /function applyToolbarActiveButtonState\(btn, active\)/);
    const declarations = parse(fullSource).program.body[0].expression.arguments[0].body.body, node = declarations.find(item => item.type === 'FunctionDeclaration' && item.id.name === 'applyToolbarActiveButtonState'); // CHANGE
    const dom = new JSDOM('<button></button>'); t.after(() => dom.window.close()); const button = dom.window.document.querySelector('button'), styled = []; // CHANGE
    const apply = vm.runInNewContext('(' + fullSource.slice(node.start, node.end) + ')', { BTN_SIZE: 22, IRRIGATION_ACTIVE_BACKGROUND: '#eff6ff', IRRIGATION_ACTIVE_TEXT: '#1e3a8a', window: { Trellis: { ui: { applyButtonStyle(_button, variant, options) { styled.push({ variant, active: options.active }); } } } } }); // CHANGE
    apply(button, true); assert.equal(button.getAttribute('aria-pressed'), 'true'); assert.equal(button.style.background, 'rgb(239, 246, 255)'); assert.equal(button.style.color, 'rgb(30, 58, 138)'); assert.equal(button.style.fontWeight, '700'); // CHANGE
    apply(button, false); assert.equal(button.getAttribute('aria-pressed'), 'false'); assert.equal(button.style.fontWeight, ''); assert.match(button.style.background, /var\(--trellis-surface-base,/); assert.match(button.style.borderColor, /var\(--trellis-blue-border,/); // CHANGE
    assert.deepEqual(styled, [{ variant: 'open', active: true }, { variant: 'open', active: false }]); // CHANGE: test shared styling and toggle semantics rather than source spelling.
    assert.match(text, /applyToolbarActiveButtonState\(entry\.irrigationBtn, activeIrrigationModuleMatches\(moduleCell\)\);/);
    assert.match(fullSource, /window\.addEventListener\(IRRIGATION_MODE_CHANGED_EVENT, scheduleViewportToolbarRefresh\);/);
});

test("garden dashboard irrigation buttons close active irrigation mode", () => {
    const text = viewportToolbarSource();
    const fullSource = source();
    assert.match(text, /function toggleIrrigationPlannerForModule\(moduleCell\)/);
    assert.match(text, /plannerApi\.isIrrigationModeActive\(moduleCell\)[\s\S]*plannerApi\.closeIrrigationMode\(\);[\s\S]*return;/);
    assert.match(text, /irrigationBtn\.addEventListener\("click", function \(\) \{ toggleIrrigationPlannerForModule\(activeToolbarModule\); \}\);/);
    assert.doesNotMatch(fullSource, /toggleIrrigationPlannerForDashboard/);
});

test("garden dashboard messages button calls users API for active module and prompts auth", () => {
    const text = viewportToolbarSource();
    assert.match(text, /const messagesBtn = createToolbarButton\("Messages", "Review access requests", "open"\);/);
    assert.match(text, /users\.incomingAccessRequestCount\(\{ scopeCell: moduleCell \}\)/);
    assert.match(text, /users\.unreadAccessMessageCount\(\{ scopeCell: moduleCell \}\)/);
    assert.match(text, /return incoming \+ unread;/);
    assert.match(text, /messagesBtn\.addEventListener\("click", function \(\) \{ openToolbarMessagesDialog\(activeToolbarModule\); \}\);/);
    assert.match(text, /users\.openMessagesDialog\(\{ scopeCell: moduleCell \}\);/);
    assert.match(source(), /window\.addEventListener\("trellisUsersStoreChanged", scheduleViewportToolbarRefresh\);/);
    assert.match(text, /users\.showAccessUnavailable\(\);/); // CHANGE: identity-bound project access replaces legacy username authentication.
    assert.match(text, /entry\.messagesBtn\.textContent = messagesButtonLabel\(moduleCell\);/);
});

test("rendered garden toolbar omits the retired table and relocated export", t => { // CHANGE
    const dom = new JSDOM('<!doctype html><body><div id="dashboard-host"></div></body>', { runScripts: "outside-only", url: 'https://trellis.test/' }); // CHANGE
    t.after(() => dom.window.close());
    const { window } = dom;
    window.ui = { editor: { graph: { destroy() {} } } };
    window.mxEvent = { addListener: (node, event, handler) => node.addEventListener(event, handler) };
    window.eval(exchangeDashboardSource());
    const { wrap, rightActions } = window.exchangeDashboard.mount();
    const labels = [...wrap.querySelectorAll("button")].map(button => button.textContent.trim());
    assert.equal(labels.some(label => ["Export", "Export Garden Data", "Table", "Hide Table"].includes(label)), false);
    assert.equal(wrap.querySelector(".trellis-garden-dashboard-table"), null);
    assert.deepEqual([...rightActions.children].map(button => button.textContent.trim()), ["Messages", "Share", "Sync"]); // CHANGE: synchronization detail is no longer part of the visible button label.
});

test("garden data export resolves the current garden and year at activation", () => { // NEW
    const { context, graph, showPage } = dashboardContextHarness();
    const first = dashboardCell("first", { garden_module: "1", label: "First Garden", current_year: "2026" });
    const second = dashboardCell("second", { garden_module: "1", label: "Second Garden", current_year: "2027" });
    const linked = dashboardCell("linked", { task_module: "1", linkedTo: first.id });
    const exported = [];
    context.computeModuleMetrics = (garden, year) => ({ moduleName: garden.attrs.label, rows: [{ crop: garden.id + year }] });
    context.downloadCsv = (name, csv) => exported.push({ name, csv });
    showPage(first, second, linked);

    for (const selection of [[], [first, second], [linked]]) {
        graph.selection = selection;
        assert.equal(context.resolveGardenDataExportModule(), null);
        context.exportGardenData();
    }
    assert.equal(exported.length, 0);

    graph.selection = [first];
    assert.equal(context.resolveGardenDataExportModule(), first);
    graph.selection = [second];
    second.attrs.fixturePersonalYear = "2028"; // CHANGE
    context.exportGardenData();
    assert.equal(exported.length, 1);
    assert.equal(exported[0].name, "Second_Garden_2028_dashboard.csv");
    assert.match(exported[0].csv, /Selected year,2028/);
    assert.match(exported[0].csv, /second2028/);

    context.ui.getCurrentFile = () => null;
    context.exportGardenData();
    assert.equal(exported.length, 1);
});

test("legacy dashboard cell code is removed from the viewport dashboard plugin", () => {
    const text = source();
    assert.doesNotMatch(text, /function createDashboardCell/);
    assert.doesNotMatch(text, /function attachExistingDashboards/);
    assert.doesNotMatch(text, /function recomputeAndRenderDashboard/);
    assert.doesNotMatch(text, /function collectTouchedDashboards/);
    assert.doesNotMatch(text, /garden_dashboard/);
    assert.doesNotMatch(text, /DASH_ATTR/);
    assert.doesNotMatch(text, /overlayByDashId/);
});

/** Render the actual toolbar through every workspace rather than asserting the old disabling source. */ // CHANGE
test('contextual dashboard hides irrelevant tools, keeps sharing and messages, and preserves focus', t => { // CHANGE
    const { contextualDashboardSource } = require('./helpers/contextual-dashboard-fixture.cjs'), dom = new JSDOM('<!doctype html><input id="outside"><div id="dashboard-host"></div>', { runScripts: 'outside-only', url: 'https://trellis.test/' }); t.after(() => dom.window.close()); // CHANGE
    let selection = [{ id: 'selected' }]; // CHANGE: exercise empty selection without replacing the production selection reader.
    const w = dom.window; w.Draw = { loadPlugin() {} }; w.ui = { editor: { graph: { destroy() {}, removeListener() {}, getSelectionCells: () => selection } }, removeListener() {}, getCurrentFile: () => ({ isModified: () => false }) }; // CHANGE
    w.mxEvent = { addListener: (node, type, handler) => node.addEventListener(type, handler), consume(event) { event.preventDefault(); event.stopPropagation(); } }; // CHANGE
    w.eval(require('./helpers/fixture-source.cjs').pluginRuntime());
    w.eval(fs.readFileSync(path.join(PROJECT_ROOT, 'drawio/src/main/webapp/js/trellis-personal-preferences.js'), 'utf8')); // NEW
    w.eval(fs.readFileSync(path.join(PROJECT_ROOT, 'drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8')); // CHANGE
    let eligible = true, allowed = true, enabled = true, open = false, closed = 0; // CHANGE
    w.Trellis.users = { isEnabled: () => enabled, isLoggedIn: () => true, getEligibleShareScopes: cells => cells.length ? { ok: eligible, reason: 'Select only module(s), task board(s), or garden bed(s).' } : { ok: false, reason: 'Select at least one module, task board, or garden bed to share.' }, canInviteScopes: () => ({ ok: allowed, reason: 'Invitation access denied.' }) }; w.Trellis.sharing = { getInfo: () => ({ managed: true }) }; // CHANGE: distinguish empty and invalid selections in tooltip updates.
    w.TrellisInventories = { bindExchangeButton: () => ({ dismiss() {}, dispose() {} }), showMenu() { open = true; }, closeMenu() { if (open) { open = false; closed++; } } }; w.contextualBoards = [{ id: 'one', label: 'One' }, { id: 'two', label: 'Two' }]; // CHANGE
    w.eval(contextualDashboardSource()); const toolbar = w.exchangeDashboard.mount(), tools = [toolbar.planBtn, toolbar.equipmentBtn, toolbar.irrigationBtn, toolbar.recipesBtn, toolbar.allocateBtn]; // CHANGE
    for (const mode of ['garden', 'garden', 'tasks', 'team', 'tasks', 'roadmap', 'garden', 'blank', 'tasks', 'garden']) { // CHANGE: cover refreshes and restoration after every hidden workspace.
        w.exchangeDashboard.render(mode); const yearVisible = ['garden', 'tasks'].includes(mode); // CHANGE
        assert.equal(toolbar.yearLabel.style.display, yearVisible ? 'flex' : 'none', 'year layout in ' + mode); // CHANGE
        assert.equal(toolbar.yearLabel.style.alignItems, 'center'); assert.equal(toolbar.yearLabel.style.justifyContent, 'center'); // CHANGE
        assert.equal(toolbar.prev.style.display, yearVisible ? '' : 'none'); assert.equal(toolbar.next.style.display, yearVisible ? '' : 'none'); // CHANGE: navigation buttons retain the default display behaviour.
    } // CHANGE
    for (const mode of ['garden', 'tasks', 'team', 'roadmap']) { // CHANGE
        w.exchangeDashboard.render(mode); for (const button of tools) assert.equal(button.style.display === 'none', mode !== 'garden', button.textContent + ':' + mode); // CHANGE
        assert.equal(toolbar.prev.style.display === 'none', !['garden', 'tasks'].includes(mode)); assert.equal(toolbar.yearLabel.style.display === 'none', !['garden', 'tasks'].includes(mode)); // CHANGE
        assert.equal(toolbar.shareBtn.disabled, false); assert.equal(toolbar.messagesBtn.disabled, false); assert.equal(toolbar.taskBoardSelect.style.display === 'none', mode !== 'tasks'); // CHANGE
    } // CHANGE
    w.exchangeDashboard.render('garden'); toolbar.equipmentBtn.click(); assert.equal(open, true); toolbar.planBtn.focus(); w.exchangeDashboard.render('tasks'); assert.equal(open, false); assert.equal(closed, 1); assert.notEqual(w.document.activeElement, toolbar.planBtn); // CHANGE
    const outside = w.document.getElementById('outside'); outside.focus(); w.exchangeDashboard.render('garden'); w.exchangeDashboard.render('team'); assert.equal(w.document.activeElement, outside); // CHANGE
    w.exchangeDashboard.render('garden'); toolbar.planBtn.focus(); w.exchangeDashboard.render('blank'); assert.equal(w.document.activeElement, toolbar.createGardenBtn); assert.equal(toolbar.prev.style.display, 'none'); assert.equal(toolbar.shareBtn.disabled, false); // CHANGE
    allowed = false; w.exchangeDashboard.render('tasks'); assert.equal(toolbar.shareBtn.disabled, true); assert.equal(toolbar.shareBtn.title, 'Invitation access denied.'); assert.equal(toolbar.availabilityNote.textContent, ''); assert.equal(toolbar.availabilityNote.hidden, true); // CHANGE: a blocked Share contributes only its tooltip.
    enabled = false; w.exchangeDashboard.render('tasks'); assert.equal(toolbar.shareBtn.disabled, false, 'first-share setup remains reachable'); assert.equal(toolbar.shareBtn.title, 'Invite someone to selected areas'); // CHANGE: replace stale permission explanations when Share becomes available.
    for (const mode of ['tasks', 'blank']) { // CHANGE: both render paths preserve tooltip reasons without duplicating Share inline.
        selection = []; w.exchangeDashboard.render(mode); assert.equal(toolbar.shareBtn.disabled, true); assert.equal(toolbar.shareBtn.title, 'Select at least one module, task board, or garden bed to share.'); // CHANGE
        assert.doesNotMatch(toolbar.availabilityNote.textContent, /Share:|Select at least one/); // CHANGE
        selection = [{ id: 'invalid' }]; eligible = false; w.exchangeDashboard.render(mode); assert.equal(toolbar.shareBtn.disabled, true); assert.equal(toolbar.shareBtn.title, 'Select only module(s), task board(s), or garden bed(s).'); // CHANGE
        assert.doesNotMatch(toolbar.availabilityNote.textContent, /Share:|Select only/); assert.equal(toolbar.availabilityNote.hidden, mode !== 'blank'); // CHANGE
        if (mode === 'blank') assert.equal(toolbar.availabilityNote.textContent, 'Messages: Select a garden to review access messages.'); // CHANGE: other controls retain their inline explanations.
    } // CHANGE
    eligible = true; allowed = true; enabled = true; selection = [{ id: 'selected' }]; w.exchangeDashboard.render('garden'); assert.equal(toolbar.shareBtn.disabled, false); assert.equal(toolbar.shareBtn.title, 'Invite someone to selected areas'); assert.equal(toolbar.availabilityNote.hidden, true); // CHANGE: restore the normal tooltip after invalid selection clears.
}); // CHANGE
