/** Share the production toolbar builders and renderers across DOM and Chromium checks. */ // CHANGE
const fs = require('node:fs'), path = require('node:path'), { parse } = require('@babel/parser'); // CHANGE
const { exchangeDashboardSource } = require('./exchange-dashboard-harness.cjs'); // CHANGE
function contextualDashboardSource() { // CHANGE
    const text = fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Dashboard.js'), 'utf8'); // CHANGE
    const declarations = parse(text).program.body[0].expression.arguments[0].body.body; // CHANGE
    const names = ['refreshToolbarHelp', 'setToolbarControlVisible', 'setGardenActionControlsDisabled', 'setYearActionControlsDisabled', 'renderToolbarAvailability', 'renderBlankViewportToolbar', 'renderViewportToolbar', 'setButtonDisabled', 'trellisUsersApi', 'selectedCellsForShare', 'shareSelectionState']; // CHANGE
    const functions = names.map(name => { const node = declarations.find(node => node.type === 'FunctionDeclaration' && node.id.name === name); if (!node) throw new Error('Missing dashboard renderer: ' + name); return text.slice(node.start, node.end); }); // CHANGE
    const allocationTitle = declarations.find(node => node.type === 'VariableDeclaration' && node.declarations.some(declaration => declaration.id.name === 'ALLOCATE_NO_PLAN_TITLE')); // CHANGE: include the production renderer's tooltip constant.
    functions.unshift(text.slice(allocationTitle.start, allocationTitle.end)); // CHANGE
    const placeholder = 'function renderViewportToolbar() {} function renderBlankViewportToolbar() {}'; // CHANGE
    const original = exchangeDashboardSource(); if (!original.includes(placeholder)) throw new Error('Toolbar fixture boundary changed.'); // CHANGE
    return original.replace(placeholder, functions.join('\n') + ` // CHANGE
        let workspace = 'garden'; const WORKSPACE_DISABLED_TITLE = 'Return to Garden workspace before using garden tools.'; // CHANGE: shared toolbar fixture owns the pending flash map.
        function gardenLabel(cell) { return cell.name || 'Fixture garden'; } function getToolbarYear() { return 2026; } function getModuleCurrentYear() { return 2026; } function getActiveWorkspaceForSelection() { return workspace; } // CHANGE
        function taskManagerApi() { return { setActiveDashboardContext() {}, listBoardsForGarden: () => window.contextualBoards || [], unseenCreatedSummaryForGarden: () => ({ hidden: true, total: 0, boards: [] }) }; } // CHANGE
        function selectedTaskBoardIdForGarden(_garden, boards) { return boards[0]?.id || ''; } function selectedTaskBoardIdForSelection() { return ''; } // CHANGE
        function getCellAttr(cell, name, fallback) { return cell.value?.getAttribute?.(name) || cell[name] || fallback; } function taskBoardOptionLabel(summary) { return summary.name; } // CHANGE
        function messagesButtonLabel() { return 'Messages'; } function activeIrrigationModuleMatches() { return false; } function applyToolbarActiveButtonState() {} // CHANGE
        function allocationPlanStatus() { return { enabled: window.contextualPlanReady !== false, title: window.contextualPlanReady === false ? 'Create a year plan before allocating.' : 'Allocate the current plan' }; } // CHANGE
        function positionViewportToolbar(entry) { entry.wrap.style.width = 'calc(100% - 16px)'; entry.wrap.style.left = '8px'; } // CHANGE
        function openGardenWorkspace(_garden, mode) { window.exchangeDashboard.render(mode); } function openToolbarTaskBoard() { window.exchangeDashboard.render('tasks'); } // CHANGE
    `).replace('window.exchangeDashboard = {', `window.exchangeDashboard = { // CHANGE
        render(mode) { workspace = mode; const garden = { id: 'garden', name: 'Fixture garden' }; activeToolbarModule = mode === 'blank' ? null : garden; if (mode === 'blank') renderBlankViewportToolbar({ candidates: [] }); else renderViewportToolbar(garden); return viewportToolbar; }, // CHANGE
    `); // CHANGE
} // CHANGE
module.exports = { contextualDashboardSource }; // CHANGE
