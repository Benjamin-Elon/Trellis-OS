const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require('node:vm'); // CHANGE

const PLUGIN_PATH = path.join(
    __dirname,
    "..",
    "drawio",
    "src",
    "main",
    "webapp",
    "plugins",
    "garden_planner_plugins",
    "Vertex_Linking_Standalone.js"
);

function readSource() {
    return fs.readFileSync(PLUGIN_PATH, 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(PLUGIN_PATH), 'Planting_Group.js'), 'utf8'); // CHANGE: inspect migrated owner and linking integration.
}

function sourceBetween(source, startMarker, endMarker) {
    const startIndex = source.indexOf(startMarker);
    assert.notEqual(startIndex, -1, "Missing start marker: " + startMarker);
    const endIndex = source.indexOf(endMarker, startIndex);
    assert.notEqual(endIndex, -1, "Missing end marker: " + endMarker);
    return source.slice(startIndex, endIndex);
}

/** Exercise scheduling controls on the shipped graph and overlay; only permission replies and dialog opening are controlled. */ // CHANGE
function schedulingOverlayFixture(t) { // CHANGE
    const h = require('./helpers/plant-tiler-mxgraph-harness.cjs').loadPlantTilerMxGraph(); t.after(() => h.close()); // CHANGE
    const state = { permission: { allowed: true }, opened: [] }; // CHANGE
    h.window.Trellis = { ...h.window.Trellis, users: { isEnabled: () => true, getCurrentUser: () => ({ id: 'editor' }), getPermissionDecision: () => state.permission } }; // CHANGE
    h.window.USL.scheduler = { openScheduleDialog: async (_ui, cell) => state.opened.push({ cell, mode: 'edit' }), openDerivedScheduleDialog: async (_ui, cell, options) => state.opened.push({ cell, mode: options.mode }) }; // CHANGE
    const value = h.window.mxUtils.createXmlDocument().createElement('object'); // CHANGE
    for (const [key, text] of Object.entries({ tiler_group: '1', plant_name: 'Radish', sow_date: '2026-08-27', harvest_end: '2026-10-18' })) value.setAttribute(key, text); // CHANGE
    const group = h.graph.insertVertex(h.moduleCell, 'scheduled', value, 100, 100, 100, 100); h.graph.setSelectionCell(group); // CHANGE
    const render = () => h.graph.__trellisPlantingGroup.overlay.showScheduleOnly(group); render(); // CHANGE
    const button = label => { const node = [...h.window.document.querySelectorAll('button')].find(node => node.textContent === label); assert.ok(node, 'Missing scheduling action: ' + label); return node; }; // CHANGE
    return { ...h, state, group, render, button }; // CHANGE
} // CHANGE

test("lane overlay headers do not use browser title tooltips", () => {
    const source = readSource();
    const headerSource = sourceBetween(source, "function createLaneHeader", "function renderCardView");

    assert.doesNotMatch(headerSource, /setAttribute\('title'|\.title\s*=/);
    assert.match(headerSource, /toggle\.textContent = collapsed \? '\+' : '-'/);
    assert.match(headerSource, /setLaneGroupCollapsed\(group, !isLaneGroupCollapsed\(group\)\)/);
});

test("planting overlay has Cards, Schedule, and Spacing modes", () => {
    const source = readSource();

    assert.match(source, /const MODE_SPACING = 'spacing';/); // CHANGE: physical layout controls moved into the diagram overlay.
    assert.match(source, /createModeButton\(entry, 'Cards', MODE_CARDS\)/);
    assert.match(source, /createModeButton\(entry, 'Schedule', MODE_SCHEDULE\)/);
    assert.match(source, /createModeButton\(entry, 'Spacing', MODE_SPACING\)/);
    assert.match(source, /activeMode = mode === MODE_SPACING \? MODE_SPACING : \(mode === MODE_SCHEDULE \? MODE_SCHEDULE : MODE_CARDS\)/);
});

test("team permission mode suppresses only the planting schedule panel controls", () => {
    const source = readSource();
    const overlaySource = sourceBetween(source, "const taskScheduleOverlay = (function ()", "// Primary flag persistence");
    const selectionSource = sourceBetween(source, "graph.getSelectionModel().addListener(mxEvent.CHANGE", "// -------------------- Context Menu Hook");

    assert.match(overlaySource, /function isTeamPermissionModeActiveForTaskScheduleOverlay\(\)/);
    assert.match(overlaySource, /function show\(source, cards, linkLabels\) \{[\s\S]*clear\(\);[\s\S]*if \(isTeamPermissionModeActiveForTaskScheduleOverlay\(\)\) return;/);
    assert.match(overlaySource, /function showScheduleOnly\(source\) \{[\s\S]*clear\(\);[\s\S]*if \(isTeamPermissionModeActiveForTaskScheduleOverlay\(\)\) return;/);
    assert.match(overlaySource, /function refresh\(\) \{[\s\S]*if \(isTeamPermissionModeActiveForTaskScheduleOverlay\(\)\) \{ clear\(\); return; \}/);
    assert.match(source, /trellisTeamPermissionModeChanged', syncSelection/); // CHANGE: permission lifecycle belongs to the planting owner.
    assert.match(source, /linkOverlays\.refreshAll\(\);[\s\S]*taskScheduleOverlay\.refresh\(\);/);
}); // NEW

test("schedule-only planting overlays expose Spacing without linked tasks", () => {
    const source = readSource();

    assert.match(source, /function createScheduleOnlyHeader\(entry\)[\s\S]*createModeButton\(entry, 'Schedule', MODE_SCHEDULE, effectiveMode\)/);
    assert.match(source, /function createScheduleOnlyHeader\(entry\)[\s\S]*createModeButton\(entry, 'Spacing', MODE_SPACING, effectiveMode\)/); // CHANGE: schedule-only overlays can still edit diagram spacing.
    assert.match(source, /if \(activeMode === MODE_SPACING\) \{[\s\S]*renderSpacingView\(entry, body\);[\s\S]*\}/);
});

test("spacing editor isolates each plant in a fixed-width row and labels inactive rows", () => {
    const source = readSource();
    const editorSource = sourceBetween(source, "function renderSpacingEditor", "function renderSpacingView");

    assert.match(source, /const SPACING_ROW_GRID_COLUMNS = 'minmax\(72px,1fr\) repeat\(5,minmax\(36px,46px\)\) 24px';/); // CHANGE: percentage joins the four centimeter fields within the fixed overlay width.
    assert.match(source, /function createSpacingGridRow\(className\)[\s\S]*row\.style\.gridTemplateColumns = SPACING_ROW_GRID_COLUMNS;[\s\S]*return row;/); // CHANGE: each plant owns one grid row.
    assert.match(editorSource, /const rowsWrap = document\.createElement\('div'\);/);
    assert.match(editorSource, /const headerRow = createSpacingGridRow\('manual-link-spacing-header'\);/);
    assert.match(editorSource, /const rowEl = createSpacingGridRow\('manual-link-spacing-row'\);/);
    assert.match(editorSource, /rowsWrap\.appendChild\(rowEl\);/);
    assert.match(editorSource, /marker\.textContent = 'Inactive';/); // CHANGE: visible but disabled rows must explain why they are not editable.
    assert.match(source, /input\.step = '1';/); // CHANGE: spacing tab number fields use native 1cm spinner intervals without changing decimal parsing.
    assert.match(source, /input\.style\.width = '100%';/);
    assert.match(source, /select\.style\.width = '100%';/);
    assert.match(editorSource, /rowEl\.appendChild\(labelCell\);[\s\S]*\[spacingX, spacingY, offsetX, offsetY\]\.forEach\(input => rowEl\.appendChild\(input\)\);[\s\S]*rowEl\.appendChild\(revert\);/); // CHANGE: plant fields cannot flow into another plant row.
    assert.doesNotMatch(editorSource, /rowEl\.appendChild\(template\);/); // CHANGE: companion templates are not part of spacing rows.
    assert.doesNotMatch(editorSource, /minmax\(80px,1fr\) 84px 64px 64px 64px 64px 50px/);
});

test("spacing editor preserves active-window preview and reserved revert gating", () => {
    const source = readSource();
    const editorSource = sourceBetween(source, "function renderSpacingEditor", "function renderSpacingView");

    assert.match(source, /function spacingIdleStatus\(rows\)[\s\S]*Only active-window rows preview and apply\./); // CHANGE: inactive rows remain context, not targets.
    assert.match(editorSource, /const changed = rowStates\.filter\(state => state\.row\.enabled !== false && spacingRowChanged\(state\)\);/);
    assert.match(editorSource, /revert\.textContent = '↺';/); // CHANGE: compact row action uses a revert symbol.
    assert.match(editorSource, /revert\.setAttribute\('aria-label', 'Restore plant defaults'\);/);
    assert.match(editorSource, /revert\.title = 'Restore plant defaults';/);
    assert.match(editorSource, /revert\.style\.visibility = 'hidden';/); // CHANGE: the revert cell stays in layout even when hidden.
    assert.match(editorSource, /state\.revert\.style\.visibility = showRevert \? 'visible' : 'hidden';/);
    assert.match(editorSource, /state\.revert\.style\.pointerEvents = showRevert \? 'auto' : 'none';/);
    assert.doesNotMatch(editorSource, /reset\.style\.display = 'none'|state\.reset\.style\.display/); // CHANGE: row actions must not remove a grid slot.
    const feedback = vm.createContext({ status: { style: {} } }); vm.runInContext(sourceBetween(editorSource, 'function setStatus(', "setStatus(idleStatus,"), feedback); // CHANGE
    feedback.setStatus('Only active-window rows preview and apply.', 'warning'); assert.match(feedback.status.textContent, /Only active-window/); assert.match(feedback.status.style.color, /var\(--trellis-warning,/); // CHANGE
    feedback.setStatus('Spacing must be positive.', 'error'); assert.equal(feedback.status.textContent, 'Spacing must be positive.'); assert.match(feedback.status.style.color, /var\(--trellis-red,/); // CHANGE: feedback switches meaning without depending on an inline assignment's spelling.
    assert.match(editorSource, /const bedScopedPreview = context && context\.scope === 'bed' && draft\.some\(row => row\.bedId\);/); // CHANGE: rotated beds preview as a full bed unit at their current angle.
    assert.match(editorSource, /previewOnly: includeBedContext && !isChanged/); // CHANGE: unchanged bed rows are drawn without becoming apply targets.
    assert.match(editorSource, /previewBedContext: includeBedContext/); // CHANGE: bed-scoped spacing includes context without overriding rotation.
    assert.match(editorSource, /tools\.buildSpacingPreviewModel\(graph, previewRows\);/); // CHANGE: preview model can use the read-only tiler API.
    assert.match(editorSource, /refreshDraftState\(\); \/\/ CHANGE: preserve and redraw valid spacing drafts across view refreshes\./);
});

test("spacing preview renders DOM-only draft planting group copies", () => {
    const source = readSource();
    const previewSource = sourceBetween(source, "const spacingPreviewState", "function spacingNumberInput");

    assert.match(previewSource, /const spacingPreviewState = \{ host: null, hidden: \[\], chromeCells: \[\] \}/); // CHANGE: no model preview cells.
    assert.match(previewSource, /plantingPreview\.render\('spacing'/); // CHANGE: both workflows share the renderer.
    assert.match(previewSource, /if \(projectedBed\) hideSpacingPreviewCell\(model\.getCell\(projectedBed\.cellId\)\)/); // CHANGE: hide the real bed only once its display coordinates are resolved.
    assert.match(previewSource, /hideSpacingPreviewCell\(model\.getCell/); // CHANGE: spacing preview replaces the bed visually, not just its plantings.
    assert.match(source, /manual-link-spacing-preview-bed-frame/); // CHANGE: bed context remains visible while the real bed is hidden.
    assert.match(previewSource, /visibleRows\.forEach\(row => hideSpacingPreviewCell/); // CHANGE: unavailable anchors retain their real shapes.
    assert.match(previewSource, /node\.style\.opacity = '0';/); // CHANGE: real group is visually hidden without model visibility changes.
    assert.match(previewSource, /setSpacingPreviewSelectionChromeVisible\(cell, false\);/);
    assert.match(previewSource, /setSpacingPreviewSelectionChromeVisible\(cell, true\)/);
    assert.match(source, /border: '2px solid ' \+/); // CHANGE
    const dots = [], host = { appendChild(node) { dots.push(node); } }, drawing = vm.createContext({ document: { createElement: () => ({ style: {} }) }, modelRectToViewRect: rect => ({ ...rect, scale: 2 }) }); // CHANGE
    vm.runInContext(sourceBetween(source, 'function appendCircle(', "        /** Removes only this owner's DOM."), drawing); // CHANGE
    for (const tone of ['normal', 'warning']) drawing.appendCircle(host, { x: 20, y: 30, r: 3, label: 'L' }, tone); // CHANGE
    assert.equal(dots[0].className, 'manual-link-spacing-preview-plant'); assert.equal(dots[0].textContent, 'L'); assert.equal(dots[0].style.width, '12px'); assert.equal(dots[0].style.pointerEvents, 'none'); assert.match(dots[0].style.background, /var\(--trellis-surface-base,/); assert.notEqual(dots[0].style.border, dots[1].style.border); // CHANGE: draft circles remain noninteractive and warnings stay distinct while fill follows the theme.
    assert.match(source, /circle\.textContent = dot\.label \|\| '';/);
    assert.match(source, /pointerEvents: 'none'/); // CHANGE
    assert.match(source, /pointerEvents: 'none'/); // CHANGE
    assert.doesNotMatch(previewSource, /model\.setVisible|graph\.addCell|graph\.addCells|graph\.removeCells|new mxCell/);
    assert.doesNotMatch(previewSource, /fadeSpacingPreviewCell/);
});

test("spacing drafts survive view refresh but clear on affected graph edits", () => {
    const source = readSource();
    const overlaySource = sourceBetween(source, "const taskScheduleOverlay = (function ()", "// Primary flag persistence");

    assert.match(overlaySource, /spacingDraftByCellId: new Map\(\)/);
    assert.match(overlaySource, /function writeStoredSpacingDrafts\(entry, rowStates\)/);
    assert.match(overlaySource, /function clearSpacingDraftsForChanges\(changes\)/);
    assert.match(overlaySource, /spacingDraftTouchesCell\(entry, changeCellForSpacingDraft\(change\)\)/);
    assert.match(overlaySource, /clearSpacingPreview\(\); \/\/ CHANGE: affected undo\/redo\/model edits restore real groups immediately\./);
    assert.match(source, /taskScheduleOverlay\.clearSpacingDraftsForChanges\(edit && edit\.changes\);/);
});

test("selected planting overlay clamps to cluster top instead of measuring occupancy navigator bounds", () => {
    const source = readSource();
    const boundsSource = sourceBetween(source, "function getClusterBoundsForPanel", "function positionPanel");
    const positionSource = sourceBetween(source, "function positionPanel", "function itemCenterFromRow");
    const styleSource = sourceBetween(source, "function applyPanelStyle", "function makeTextSpan");

    assert.match(boundsSource, /context\.overlayAnchorBounds \|\| context\.clusterBounds/); // CHANGE: overlay placement has a dedicated-anchor fallback before source bounds.
    assert.match(styleSource, /panel\.style\.width = 'max-content';/); // CHANGE: compact planting overlays size to rendered content.
    assert.match(styleSource, /function dynamicPanelWidth\(panel\)/);
    assert.match(positionSource, /const sourceBounds = getClusterBoundsForPanel\(source\);/);
    assert.match(positionSource, /const panelWidth = dynamicPanelWidth\(entry\.panel\);/);
    assert.match(positionSource, /const left = sourceBounds\.x - PANEL_GAP - PANEL_SIDE_OFFSET - panelWidth;/);
    assert.match(positionSource, /const centeredTop = sourceBounds\.y \+ sourceBounds\.h \/ 2 - panelHeight \/ 2;/);
    assert.match(positionSource, /const top = centeredTop < sourceBounds\.y \? sourceBounds\.y : centeredTop;/);
    assert.doesNotMatch(boundsSource, /getOccupancyNavigatorBoundsForPanel|rectsOverlap|occupancyNavigatorBounds/); // CHANGE: avoid render-order-sensitive Occupancy DOM measurement.
});

test('schedule actions show actual permission reasons and revalidate before opening', t => { // CHANGE
    const h = schedulingOverlayFixture(t), labels = ['Edit schedule', 'Add Companion', 'Add Turnover']; // CHANGE
    for (const label of labels) { // CHANGE
        h.state.permission = { allowed: true }; h.render(); const button = h.button(label); assert.equal(button.disabled, false); // CHANGE
        h.state.permission = { allowed: false, reason: 'Log in as an active project user.' }; button.click(); // CHANGE
        assert.equal(h.state.opened.length, 0, label + ' must reject stale permission'); // CHANGE
        assert.equal(h.button(label).disabled, true); assert.equal(h.button(label).title, h.state.permission.reason); // CHANGE
    } // CHANGE
    h.state.permission = { allowed: false, reason: 'This garden reference is unavailable.' }; h.render(); // CHANGE
    for (const label of labels) assert.equal(h.button(label).title, h.state.permission.reason); // CHANGE
    h.state.permission = { allowed: false, reason: 'This action is not permitted.' }; h.render(); // CHANGE
    for (const label of labels) assert.equal(h.button(label).title, 'You do not have permission to schedule this planting group.'); // CHANGE
    h.window.Trellis.users = { isEnabled: () => true, canManagePlanting: () => false }; h.render(); // CHANGE
    assert.equal(h.button('Edit schedule').title, 'You do not have permission to schedule this planting group.'); // CHANGE
    h.window.Trellis.users.canManagePlanting = () => true; h.render(); h.button('Edit schedule').click(); // CHANGE
    assert.equal(h.state.opened[0].cell, h.group); assert.equal(h.state.opened[0].mode, 'edit'); // CHANGE
}); // CHANGE

test("schedule action button label uses ordinary schedule wording for all plantings", () => {
    const source = readSource();
    const helperSource = sourceBetween(source, "function scheduleActionButtonLabelFor", "function createScheduleActionButton");
    const buttonSource = sourceBetween(source, "function createScheduleActionButton", "function createSetPlantActionButton");
    assert.match(helperSource, /return hasTilerSchedule\(source\) \? 'Edit schedule' : 'Set schedule';/);
    assert.doesNotMatch(source, /function existingCompanionSourceCell/);
    assert.doesNotMatch(source, /Edit companion/);
    assert.doesNotMatch(source, /Opens companion scheduling for this derived companion\./);
    assert.match(buttonSource, /button\.textContent = scheduleActionButtonLabelFor\(source\);/);
});

test("occupancy uses navigator API with selected-group fallback", () => {
    const source = readSource();

    assert.match(source, /graph\.__trellisBedSuccessionNavigator\.getSelectedClusterOccupancy/);
    assert.match(source, /const result = api\.getSelectedClusterOccupancy\(source\);/);
    assert.match(source, /return fallbackOccupancyForSource\(source\);/);
});

test("occupancy interval prefers transplant date, then sow date, and requires harvest end", () => {
    const source = readSource();

    assert.match(source, /parseTaskOverlayDate\(getAttr\(cell, 'transplant_date'\)\) \|\| parseTaskOverlayDate\(getAttr\(cell, 'sow_date'\)\)/);
    assert.match(source, /parseTaskOverlayDate\(getAttr\(cell, 'harvest_end'\)\)/);
    assert.match(source, /parseTaskOverlayDate\(getAttr\(cell, 'lifespan_start'\)\)/);
    assert.match(source, /parseTaskOverlayDate\(getAttr\(cell, 'lifespan_end'\)\)/);
    assert.match(source, /if \(!start \|\| !end \|\| end\.dayNumber < start\.dayNumber\) return \{ startISO: null, endISO: null \};/);
    assert.match(source, /renderOccupancyUnscheduledSection\(entry, body, unscheduledItems\);/);
});

test('derived schedule actions explain dates, annual turnover and unavailable plugins', t => { // CHANGE
    const h = schedulingOverlayFixture(t); // CHANGE
    h.group.setAttribute('harvest_end', ''); h.render(); // CHANGE
    for (const label of ['Add Companion', 'Add Turnover']) { assert.equal(h.button(label).disabled, true); assert.equal(h.button(label).title, 'Source occupancy dates are required.'); } // CHANGE
    h.group.setAttribute('perennial', '1'); h.group.setAttribute('lifespan_start', '2026-08-27'); h.group.setAttribute('lifespan_end', '2028-10-18'); h.render(); // CHANGE
    assert.equal(h.button('Add Companion').disabled, false); assert.equal(h.button('Add Turnover').disabled, true); // CHANGE
    assert.equal(h.button('Add Turnover').title, 'Turnover is available only for annual source groups.'); // CHANGE
    h.button('Add Companion').click(); assert.equal(h.state.opened[0].mode, 'companion'); // CHANGE
    h.group.setAttribute('perennial', '0'); h.group.setAttribute('lifespan_start', ''); h.group.setAttribute('harvest_end', '2026-10-18'); h.render(); // CHANGE
    const turnover = h.button('Add Turnover'); h.group.setAttribute('harvest_end', ''); turnover.click(); // CHANGE
    assert.equal(h.state.opened.length, 1, 'dates must be revalidated after rendering'); // CHANGE
    h.group.setAttribute('harvest_end', '2026-10-18'); h.render(); h.button('Add Turnover').click(); assert.equal(h.state.opened[1].mode, 'turnover'); // CHANGE
    const scheduler = h.window.USL.scheduler; h.window.USL.scheduler = {}; h.render(); // CHANGE
    for (const label of ['Edit schedule', 'Add Companion', 'Add Turnover']) { assert.equal(h.button(label).disabled, true); assert.equal(h.button(label).title, 'Scheduler plugin is unavailable.'); } // CHANGE
    h.group.setAttribute('sow_date', ''); h.render(); assert.equal(h.button('Set schedule').disabled, true); // CHANGE
    h.window.USL.scheduler = scheduler; h.render(); assert.equal(h.button('Set schedule').disabled, false); // CHANGE
    const setSchedule = h.button('Set schedule'); h.window.USL.scheduler = {}; setSchedule.click(); // CHANGE
    assert.equal(h.state.opened.length, 2, 'plugin availability must also be rechecked after rendering'); assert.equal(h.button('Set schedule').title, 'Scheduler plugin is unavailable.'); // CHANGE
}); // CHANGE

test("occupancy relationship badges expose only explicit turnover gaps by tooltip", () => {
    const source = readSource();
    const badgeSource = sourceBetween(source, "function renderOccupancyRelationshipBadges", "function renderOccupancyRow");
    assert.doesNotMatch(badgeSource, /rel\.mode === 'companion'/);
    assert.doesNotMatch(badgeSource, /makeRelationshipBadge\('companion /);
    assert.match(badgeSource, /rel\.gapDays !== '' \? rel\.gapDays \+ 'd gap' : 'turnover'/);
    assert.match(badgeSource, /return 'Turnover relationship: ' \+ gap \+ '\.';/);
    assert.doesNotMatch(badgeSource, /makeRelationshipBadge\(gap, '#92400e'\)/);
    const rowSource = sourceBetween(source, "function renderOccupancyRow", "function renderScheduleRow");
    assert.match(rowSource, /const relationshipTooltip = renderOccupancyRelationshipBadges\(entry, labelCell, item, range\);/);
    assert.match(rowSource, /row\.title = relationshipTooltip;/);
    assert.match(rowSource, /track\.title = relationshipTooltip;/);
});

test("occupancy rows select and reveal their planting group", () => {
    const source = readSource();

    assert.match(source, /function makeOccupancyRow\(entry, item\)[\s\S]*const cell = item && item\.cellId \? model\.getCell\(item\.cellId\) : null;/);
    assert.match(source, /if \(cell && model\.isVertex\(cell\)\) navigateOverlayCell\(cell\);/);
});

test("role-card multi-selection dispatches to the multi-role link renderer", () => {
    const source = readSource();
    const refreshSource = sourceBetween(source, "function refreshCurrentHighlight", "function assignStandardLinkLabelOffsets");
    const selectionSource = sourceBetween(source, "graph.getSelectionModel().addListener(mxEvent.CHANGE", "// -------------------- Context Menu Hook");

    assert.match(source, /function isRoleCard\(cell\) \{[\s\S]*role_card=1/);
    assert.match(refreshSource, /const selected = selectedLinkableVertices\(\);/);
    assert.match(refreshSource, /if \(selected\.length === 1\) \{[\s\S]*highlightLinked\(cell\);/);
    assert.match(refreshSource, /if \(selected\.every\(isRoleCard\)\) \{[\s\S]*highlightLinkedRoleCards\(selected\);/);
    assert.match(selectionSource, /refreshCurrentHighlight\(\);/);
});

test("selection visual refresh event rebuilds link and schedule overlays", () => { // CHANGE
    const h = require('./helpers/plant-tiler-mxgraph-harness.cjs').loadPlantTilerMxGraph(); // CHANGE
    try { // CHANGE
        let refreshed = 0; h.graph.__trellisPlantingGroup.overlay.detailControl.refresh = () => refreshed++; // CHANGE
        h.graph.fireEvent(new h.window.mxEventObject('trellisSelectionVisualsRefresh')); // CHANGE
        assert.equal(refreshed, 1); // CHANGE: exercise dispatch to the installed controller instead of matching its registration syntax.
    } finally { h.close(); } // CHANGE
}); // CHANGE

test("multi-selected role cards draw links without opening task overlays", () => {
    const source = readSource();
    const multiRoleSource = sourceBetween(source, "function highlightLinkedRoleCards", "function highlightLinked(cell)");

    assert.match(multiRoleSource, /clearAllHighlights\(\);/);
    assert.doesNotMatch(multiRoleSource, /pruneBrokenLinks|beginUpdate|endUpdate/); // CHANGE: highlighting must stay visual.
    assert.match(multiRoleSource, /highlight\(cell, selIsPrimary \? YELLOW : ORDINARY_LINK_OVERLAY_COLOR\);/); // CHANGE: ordinary multi-role outlines are blue.
    assert.match(multiRoleSource, /if \(targets\.length === 0\) continue;/); // CHANGE
    assert.match(multiRoleSource, /\? YELLOW : ORDINARY_LINK_OVERLAY_COLOR/); // CHANGE: ordinary multi-role connector lines are blue, not red.
    assert.match(multiRoleSource, /visibleLinkOverlayRecords\.push\(\{ source: cell, other, exitHint, edgeColor, label, labelOffset: \{ x: 0, y: 0 \} \}\);/);
    assert.match(multiRoleSource, /linkOverlays\.setLinkOverlay\(record\.source, record\.other, record\.exitHint, record\.edgeColor, record\.label, record\.labelOffset\);/);
    assert.doesNotMatch(multiRoleSource, /taskScheduleOverlay\.show/);
    assert.doesNotMatch(multiRoleSource, /taskScheduleOverlay\.showScheduleOnly/);
});

test("linked task navigation delegates hidden-card paging to the task manager", () => {
    const source = readSource();
    const revealSource = sourceBetween(source, "function revealKanbanCardForNavigation", "// Works for arbitrarily nested children");

    assert.match(revealSource, /const pagingApi = graph\.__trellisTaskPagingApi;/);
    assert.match(revealSource, /pagingApi\.revealCard\(card\)/);
    assert.doesNotMatch(revealSource, /setCellAttrUndoable\(lane, 'page_index'/);
    assert.doesNotMatch(source, /function getLanePageSizeForReveal/);
});

test("plant-tiler sibling task highlights use blue with ordinary blue outlines", () => {
    const source = readSource();
    const cardSiblingSource = sourceBetween(source, "function collectSameBoardLinkedKanbanCards", "function collectLinkedTaskCardSiblingIdsForTiler");
    const tilerSiblingSource = sourceBetween(source, "function collectLinkedTaskCardSiblingIdsForTiler", "function collectLinkedKanbanCardsForSource");
    const directHighlightSource = sourceBetween(source, "const sameBoardLinkedCards = collectSameBoardLinkedKanbanCards", "// If link touches a Kanban task card");
    const edgeColorSource = sourceBetween(source, "const linkedTargetHighlight = selectedTilerTaskSiblingIds.has(other.id)", "const label = getRawTextLabel ? getRawTextLabel(other) : '';");

    assert.match(source, /const SAME_CROP_HIGHLIGHT = '#2563eb';/);
    assert.match(source, /const ORDINARY_LINK_OVERLAY_COLOR = '#2563eb';/); // CHANGE: ordinary connectors and vertex outlines share blue.
    assert.match(cardSiblingSource, /if \(!isTilerGroup\(source\)\) continue;/);
    assert.match(tilerSiblingSource, /if \(!isTilerGroup\(selectedTiler\)\) return new Set\(\);/);
    assert.match(tilerSiblingSource, /if \(!isKanbanCard\(target\)\) continue;/);
    assert.match(tilerSiblingSource, /if \(!findKanbanBoardAncestor\(target\)\) continue;/);
    assert.match(tilerSiblingSource, /if \(cards\.length < 2\) return new Set\(\);/);
    assert.match(directHighlightSource, /const selectedTilerTaskSiblingIds = collectLinkedTaskCardSiblingIdsForTiler\(cell, targets\);/);
    assert.match(directHighlightSource, /const linkedTargetHighlight = selectedTilerTaskSiblingIds\.has\(other\.id\) \? SAME_CROP_HIGHLIGHT : ORDINARY_LINK_OVERLAY_COLOR;/); // CHANGE: ordinary direct target outlines are blue.
    assert.match(directHighlightSource, /highlight\(other, otherIsPrimary \? YELLOW : linkedTargetHighlight\);/);
    assert.match(edgeColorSource, /\? YELLOW : ORDINARY_LINK_OVERLAY_COLOR/); // CHANGE: ordinary connector line matches ordinary blue outline.
    assert.match(source, /for \(const otherCard of sameBoardLinkedCards\)[\s\S]*highlight\(otherCard, otherIsPrimary \? YELLOW : SAME_CROP_HIGHLIGHT, 1\.5\);/);
});

test("standard link overlays use the native editor overlay pane", () => { // CHANGE
    const source = readSource();
    const linkOverlaySource = sourceBetween(source, "const linkOverlays = (function () {", "function formatLinkOverlayBadgeLabel");

    assert.match(linkOverlaySource, /function getOverlayPane\(\) \{[\s\S]*const view = graph\.getView && graph\.getView\(\);[\s\S]*return view && view\.getOverlayPane \? view\.getOverlayPane\(\) : null;/);
    assert.doesNotMatch(linkOverlaySource, /ensureGraphOverlaySvgLayer\('connection'\)/);
});

test("standard link overlays and ordinary outlines use blue fallback color with half-width link strokes", () => {
    const source = readSource();
    const polylineSource = sourceBetween(source, "function createOrUpdatePolyline(entry)", "function setLinkOverlay(a, b, exitHint, color, label, labelOffset)");
    const setOverlaySource = sourceBetween(source, "function setLinkOverlay(a, b, exitHint, color, label, labelOffset)", "function clearAll()");

    assert.match(source, /const ORDINARY_LINK_OVERLAY_COLOR = '#2563eb';/); // CHANGE: ordinary connector overlays no longer fall back to error red.
    assert.match(source, /const STANDARD_LINK_OVERLAY_STROKE_WIDTH = 1\.5;/); // CHANGE: standard connector overlays are half the old 3px width.
    assert.match(polylineSource, /const stroke = entry\.color \|\| ORDINARY_LINK_OVERLAY_COLOR;/);
    assert.match(polylineSource, /new mxPolyline\(pts, stroke, STANDARD_LINK_OVERLAY_STROKE_WIDTH\)/);
    assert.match(setOverlaySource, /color: color \|\| ORDINARY_LINK_OVERLAY_COLOR/);
    assert.match(setOverlaySource, /entry\.color = color \|\| ORDINARY_LINK_OVERLAY_COLOR;/);
    assert.match(source, /target\.style\.stroke = color \|\| ORDINARY_LINK_OVERLAY_COLOR;/); // CHANGE: vertex highlight outlines now match ordinary link blue.
    assert.doesNotMatch(source, /const RED = '#ff0000';/); // CHANGE: ordinary outline red is no longer part of link highlighting.
});

test("standard link overlays skip reciprocal roadmap object dependencies", () => { // NEW
    const source = readSource();
    const roadmapPredicateSource = sourceBetween(source, "function isRoadmapObjectCell", "function findDashboardCellInModule");
    const roleCardHighlightSource = sourceBetween(source, "function highlightLinkedRoleCards", "function highlightLinked(cell)");
    const singleHighlightSource = sourceBetween(source, "function highlightLinked(cell)", "// -------------------- Ctrl Click Handling");

    assert.match(roadmapPredicateSource, /function shouldSuppressStandardRoadmapDependencyOverlay\(source, target\)/); // NEW
    assert.match(roadmapPredicateSource, /!graph\.__trellisRoadmapManager/); // NEW
    assert.match(roadmapPredicateSource, /isRoadmapObjectCell\(source\)[\s\S]*isRoadmapObjectCell\(target\)/); // NEW
    assert.match(roadmapPredicateSource, /findRoadmapModuleAncestor\(source\)[\s\S]*findRoadmapModuleAncestor\(target\)/); // NEW
    assert.match(roadmapPredicateSource, /getLinkSet\(source\)\.has\(target\.id\)[\s\S]*getLinkSet\(target\)\.has\(source\.id\)/); // NEW
    assert.match(roleCardHighlightSource, /shouldShowEdgeInternal\(cell, other\) && !shouldSuppressStandardRoadmapDependencyOverlay\(cell, other\)/); // NEW
    assert.match(singleHighlightSource, /shouldShow && !shouldSuppressStandardRoadmapDependencyOverlay\(cell, other\)/); // NEW
});

test("standard link overlays navigate on plain left click without a vertex shift fallback", () => {
    const source = readSource();
    const labelClickSource = sourceBetween(source, "txt.node.__manualLinkMeta = {", "entry.labelElt = txt;");
    const lineClickSource = sourceBetween(source, "poly.node.__manualLinkMeta = {", "entry.poly = poly;");

    assert.match(labelClickSource, /mxEvent\.addListener\(txt\.node, 'mousedown', function \(evt\) \{[\s\S]*const isLeft = \(evt\.button === 0\);[\s\S]*if \(isLeft\) \{[\s\S]*navigateOverlayLink\(/);
    assert.match(lineClickSource, /mxEvent\.addListener\(poly\.node, 'mousedown', function \(evt\) \{[\s\S]*const isLeft = \(evt\.button === 0\);[\s\S]*if \(isLeft\) \{[\s\S]*navigateOverlayLink\(/);
    assert.doesNotMatch(labelClickSource, /isShift|isShiftDown/);
    assert.doesNotMatch(lineClickSource, /isShift|isShiftDown/);
    assert.doesNotMatch(source, /tryNavigateSingleLinkedSelection|getValidLinkedVertices/);
    assert.doesNotMatch(source, /Shift\+Click cycles between linked vertices/);
});

test("task overlay guide lines keep the custom connection layer", () => {
    const source = readSource();
    const taskOverlaySource = sourceBetween(source, "const taskScheduleOverlay = (function () {", "function getPanelHost");

    assert.match(taskOverlaySource, /ensureGraphOverlaySvgLayer\('connection'\)/);
});

test("selected linked vertices draw direct connections even when task overlay is active", () => {
    const source = readSource();
    const drawDecisionSource = sourceBetween(source, "// Decide visibility using internal lane-based policy", "for (const otherCard of sameBoardLinkedCards)");

    assert.match(drawDecisionSource, /const shouldShow = shouldShowEdgeInternal\(cell, other, repeatLinkVisibility\);/); // CHANGE: connector decisions use the board's repeat selection
    assert.match(drawDecisionSource, /if \(shouldShow && !shouldSuppressStandardRoadmapDependencyOverlay\(cell, other\)\) \{/); // CHANGE
    assert.match(drawDecisionSource, /linkOverlays\.setLinkOverlay\(/);
    assert.doesNotMatch(drawDecisionSource, /!taskOverlayActive/);
});

test("standard link endpoints use a five pixel center offset", () => {
    const source = readSource();
    const helperSource = sourceBetween(source, "function avoidStandardLinkEndpointCenterT", "function anchorStandardLinkEndpointOnSide");
    const computePointsSource = sourceBetween(source, "function computePointsFor(entry)", "// Create or update text label");

    assert.match(source, /const LINK_ENDPOINT_CENTER_OFFSET_PX = 5;/);
    assert.match(helperSource, /LINK_ENDPOINT_CENTER_OFFSET_PX/);
    assert.match(helperSource, /Math\.abs\(clampedT - 0\.5\)/);
    assert.match(computePointsSource, /anchorStandardLinkEndpointOnSide\(srcC, hint\.side, hint\.t, 4\)/);
    assert.match(computePointsSource, /anchorStandardLinkEndpointOnSide\(dstC, trgSide, 0\.5, 4\)/);
    assert.doesNotMatch(computePointsSource, /anchorOnSide\(dstC, trgSide, 0\.5\)/);
});

test("standard link labels stagger visible same-side labels by fifteen pixels", () => {
    const source = readSource();
    const labelSource = sourceBetween(source, "function createOrUpdateLabel(entry, pts)", "function createOrUpdatePolyline(entry)");
    const setOverlaySource = sourceBetween(source, "function setLinkOverlay(a, b, exitHint, color, label, labelOffset)", "function clearAll()");
    const staggerSource = sourceBetween(source, "function assignStandardLinkLabelOffsets(records)", "// Config: whether a Primary vertex should be highlighted even without links");
    const drawSource = sourceBetween(source, "const exitMap = computeExitParamsForOrigin(cell, targets);", "for (const otherCard of sameBoardLinkedCards)");

    assert.match(source, /const LINK_LABEL_STAGGER_PX = 15;/);
    assert.match(staggerSource, /const groups = \{ left: \[\], right: \[\], top: \[\], bottom: \[\] \};/);
    assert.match(staggerSource, /const offsetPx = i \* LINK_LABEL_STAGGER_PX;/);
    assert.match(staggerSource, /\? \{ x: 0, y: offsetPx \}/);
    assert.match(staggerSource, /: \{ x: offsetPx, y: 0 \};/);
    assert.match(drawSource, /const visibleLinkOverlayRecords = \[\];/);
    assert.match(drawSource, /visibleLinkOverlayRecords\.push\(\{ other, exitHint, edgeColor, label, labelOffset: \{ x: 0, y: 0 \} \}\);/);
    assert.match(drawSource, /assignStandardLinkLabelOffsets\(visibleLinkOverlayRecords\);/);
    assert.match(drawSource, /cell, record\.other, record\.exitHint, record\.edgeColor, record\.label, record\.labelOffset/);
    assert.match(setOverlaySource, /labelOffset: normalizeLabelOffset\(labelOffset\)/);
    assert.match(setOverlaySource, /entry\.labelOffset = normalizeLabelOffset\(labelOffset\);/);
    assert.match(labelSource, /const labelOffset = normalizeLabelOffset\(entry\.labelOffset\);/);
    assert.match(labelSource, /entry\.labelElt\.bounds\.x = labelX;/);
    assert.match(labelSource, /entry\.labelElt\.bounds\.y = labelY;/);
    assert.match(labelSource, /new mxRectangle\(labelX, labelY, 1, 1\)/);
});

test("task overlay guide lines keep centered anchors", () => {
    const source = readSource();
    const taskLineSource = sourceBetween(source, "function createOrUpdateLine(entry, cardId, row)", "function refreshLines(entry)");

    assert.match(taskLineSource, /anchorOnSide\(itemC, sideToward\(itemC, dstC\), 0\.5\)/);
    assert.match(taskLineSource, /anchorOnSide\(dstC, sideToward\(dstC, itemC\), 0\.5\)/);
    assert.doesNotMatch(taskLineSource, /anchorStandardLinkEndpointOnSide/);
});
