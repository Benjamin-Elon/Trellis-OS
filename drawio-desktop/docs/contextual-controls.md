# Contextual controls <!-- CHANGE -->

Trellis hides controls unrelated to the current workspace. Relevant actions with unmet prerequisites remain visible, disabled, and accompanied by a readable reason. Action handlers check current authority and prerequisites again before changing data. <!-- CHANGE -->

## Dashboard <!-- CHANGE -->

- Plan, Inventories, Irrigation, Allocate, and Task recipes appear in Garden only. <!-- CHANGE -->
- Year navigation appears in Garden and Tasks. The task-board chooser appears in Tasks when the garden has multiple boards. <!-- CHANGE -->
- Share follows eligible selected scopes and accepted invitation authority across workspaces. The first-share setup path remains available when Users must be enabled. Unsaved scopes retain the existing save-before-inviting flow. <!-- CHANGE -->
- Garden and workspace navigation, Sync, Exchange, view options, and Member hub keep their independent availability rules. Access Messages remains available across linked workspaces in builds without Member hub. <!-- CHANGE -->
- A hidden inventory launcher closes its popover. If a disappearing control had focus, focus moves to remaining navigation; focus outside the toolbar stays outside. <!-- CHANGE -->

## Editing and prerequisites <!-- CHANGE -->

- Rebuilt editor menus preserve native action visibility, enabled state, shortcuts, and checkmarks. Empty groups are omitted. Known disabled reasons are shown beside the action; unsupported diagnostics use a current-state explanation. <!-- CHANGE -->
- Primary and link commands authorize the entire write set, including unselected partners affected by unlinking. A denied, locked, missing, or stale target prevents the entire command before history starts. Reading a primary flag never edits the diagram. <!-- CHANGE -->
- Annual plans use the current owner workspace's `canEdit` state and accepted ownership. Canvas read-only status does not by itself prevent an authorized owner's private plan edits. The legacy diagram-storage route retains canvas permission checks. Other owners' private plans are not exposed. <!-- CHANGE -->
- Same-account access loss freezes plan mutations while retaining the mounted draft for inspection and export. Closing a dirty read-only plan requires an explicit discard. Account/document changes invalidate its callbacks; the existing editing-hold recovery flow remains separate. <!-- CHANGE -->
- Project Duplicate requires a downloaded project. Recipe Duplicate requires creation permission and an idle editor, matching New recipe. <!-- CHANGE -->
- Accept preview requires a successful, conflict-free preview of the current reference selection. Selection, mapping, resolution, model, or authority changes invalidate it; late preview results cannot restore an invalidated acceptance action. <!-- CHANGE -->

## Verification <!-- CHANGE -->

Focused coverage lives in the menu, dashboard, project, recipe, reference, and year-planner suites. `test/contextual-linking.test.cjs` exercises transactions and undo against real mxGraph objects. `test/contextual-controls-electron.test.cjs` checks keyboard activation, focus transitions, and narrow layouts in an isolated hidden browser. Its screenshots are written under `.test-artifacts/contextual-controls/`. <!-- CHANGE -->
