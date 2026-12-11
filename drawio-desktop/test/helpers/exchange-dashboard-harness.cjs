const fs = require('node:fs'); // NEW
const path = require('node:path'); // NEW
const { parse } = require('@babel/parser'); // NEW
/** Execute the production toolbar construction and lifecycle without unrelated garden metrics or startup navigation. */ // NEW
function exchangeDashboardSource() { // NEW
    const source = fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Dashboard.js'), 'utf8'); // NEW
    const statements = parse(source).program.body[0].expression.arguments[0].body.body; // NEW
    const names = ['createToolbarButton', 'createYearButton', 'createWorkspaceSegment', 'attachTaskWorkspaceBadge', 'createWorkspaceSwitcher', 'createTaskBoardSelect', 'isToolbarNativeControl', 'stopToolbarNativeControlEvent', 'ensureViewportToolbar', 'hideViewportToolbar', 'closeGardenPicker', 'closeDashboardDropdowns', 'renderGardenPickerPopover', 'matchingGardensForPicker', 'sortGardensForPicker', 'uniqueGardenList', 'refreshViewportToolbarForSelection', 'closeCanvasOptionsForNavigation']; // CHANGE: exercise real dropdown coordination and owner cleanup.
    names.push('cellId', 'applyWorkspaceSegmentState', 'renderWorkspaceSwitcher', 'refreshSharingCount'); // CHANGE: exercise the actual compact sync indicator alongside the toolbar.
    names.push('cancelStaleShareAttempt', 'handleDashboardSessionChanged'); // NEW: navigation and cleanup also retire pending Share attempts.
    const functions = names.map(name => { const node = statements.find(node => node.type === 'FunctionDeclaration' && node.id.name === name); if (!node) throw new Error('Missing production toolbar function: ' + name); return source.slice(node.start, node.end); }); // NEW
    const destroyStart = source.indexOf('    const destroyDashboardGraph = graph.destroy;'), destroyEnd = source.indexOf('    window.addEventListener', destroyStart); // NEW
    if (destroyStart < 0 || destroyEnd < 0) throw new Error('Missing production dashboard disposal.'); // NEW
    return `(function () { // NEW
        const ui = window.ui, graph = ui.editor.graph, BTN_SIZE = 22, BTN_GAP = 6, GRAPH_OVERLAY_Z = { CONTROL: 10020, CONTROL_TOP: 10030 }; // CHANGE
        let viewportToolbar = null, activeToolbarModule = null, dashboardDisposed = false, toolbarRefreshTimer = null, canvasToolbarObserver = null, canvasViewControls = null; // NEW
        let pendingShareAttempt = null, startupFocusTimer = null; // CHANGE: mirror toolbar state shared with the extracted navigation and disposal handlers.
        let gardenPickerOpen = false, gardenPickerSearchText = '', gardenPickerPage = 0, lastToolbarContext = { candidates: [] }; const GARDEN_PICKER_NO_CITY = 'No city'; // NEW
        const ensureViewportToolbarHost = () => document.getElementById('dashboard-host') || document.body; // NEW
        function refreshCanvasViewControls() {} function scheduleViewportToolbarRefresh() {} // CHANGE
        function handleCanvasPreferenceStorage() {} function closeCanvasViewOptions() {} // CHANGE
        function scheduleOverlayReposition() {} function handlePlanButtonFlashRequested() {} function handleDashboardDiagramOpened() {} // CHANGE: omitted metrics/startup subsystems have no resources in this toolbar-only fixture.
        const IRRIGATION_MODE_CHANGED_EVENT = 'trellisIrrigationModeChanged', PLAN_BUTTON_FLASH_EVENT = 'usl:yearPlanButtonFlashRequested'; // CHANGE
        const planButtonFlashTimersByModuleId = new Map(), pendingPlanButtonFlashByModuleId = new Map(), viewportToolbarHost = null, model = { removeListener() {} }; // CHANGE
        graph.getSelectionModel ||= () => null; // CHANGE: native selection disposal is covered by plugin-disposal-native.
        function dashboardDiagramIsOpen() { return true; } function resolveDashboardToolbarContext() { return lastToolbarContext; } // NEW
        function saveResolvedGardenSelection() {} function renderViewportToolbar() {} function renderBlankViewportToolbar() {} // NEW
        ${functions.join('\n')}
        ${source.slice(destroyStart, destroyEnd)}
        window.exchangeDashboard = { // NEW
            mount() { const toolbar = ensureViewportToolbar(); toolbar.wrap.style.display = 'block'; return toolbar; }, // NEW
            setGarden(garden) { activeToolbarModule = garden; }, hide: hideViewportToolbar, destroy: () => graph.destroy(), navigate: closeCanvasOptionsForNavigation, refreshSync: refreshSharingCount, // CHANGE
            refreshGarden(garden) { lastToolbarContext = { moduleCell: garden, candidates: [] }; refreshViewportToolbarForSelection(); }, // CHANGE
            renderWorkspace(workspace, summary) { renderWorkspaceSwitcher(viewportToolbar, workspace, summary); } // CHANGE: expose the production renderer at the fixture boundary.
        }; // NEW
    })();`; // NEW
} // NEW
module.exports = { exchangeDashboardSource }; // NEW
