# Menus and drawing controls

Trellis uses **Project · Edit · View · Settings · Help**. Frequent garden-planning commands stay directly visible; occasional commands live in named submenus. The existing workspace toolbar and panel-opening controls remain independent. <!-- NEW -->

| Menu | Direct commands | Groups |
| --- | --- | --- |
| Project | Garden Projects…, Save; Trellis Home | Export & Print; Sharing & Sync; File Tools | <!-- CHANGE -->
| Edit | Undo, Redo; Cut, Copy, Paste; Duplicate, Delete | Find & Select; Arrange; Insert; Text & Links; Advanced Editing |
| View | Zoom In, Zoom Out, Fit Diagram, Fullscreen; Grid | Page Display; Interface Zoom |
| Settings | Settings… | Extensions & Libraries; Advanced Settings; Maintenance |
| Help | Quickstart, Keyboard Shortcuts, Updates & Links, About | Developer Tools |

**Garden Projects…** is the single menu entry for creating, opening, and joining projects. Existing keyboard shortcuts remain. Settings opens the shared dialog at **User Preferences**. Fit Diagram retains native fitting behavior, including its selection/page rules. Interface Zoom affects the application rather than the canvas. <!-- NEW -->

**Member Hub** retains the `trellisUsers` action in **Project → Sharing & Sync**. In builds without Member Hub, the same submenu provides **Messages** and **Share selected areas** directly. **Trellis Home** is separated at the bottom of Project and uses the existing save-and-return workflow. Equipment remains in Inventories after the retirement of Garden Resources. The References manager and its JSON import/export and retirement controls are removed. Editors and Member Hub Messages host remaining reference draft and approval actions. See [Garden reference workflows](garden-references.md). <!-- CHANGE -->

**Project → Export & Print → Print** includes standard/custom paper size and orientation. Confirming Print saves only these personal defaults across projects for the same identity on this device. Cancelling the Trellis dialog discards edits; cancelling the later system print dialog retains confirmed defaults. Crop disables paper setup and leaves defaults unchanged. PDF export is unaffected. Diagram paper, background and grid editing remain in the existing editor controls; the separate Page Setup menu entry is retired. <!-- CHANGE -->

**User Preferences → Appearance** controls Night mode for the whole workspace and offers separate personal light/Midnight canvas colors. Saved diagram backgrounds retain precedence, and appearance changes do not edit the diagram or its exports. See [Workspace appearance](workspace-appearance.md). <!-- NEW -->

## First-page workspace

The first page of every document opened in Trellis is the workspace. Rename it freely. It stays first and cannot be duplicated or deleted. Normal opens start here, while explicit links can open a drawing page. Add any number of gardens, modules and planning objects to the workspace. <!-- NEW -->

Use the other pages for drawings, images, links, comments and object details. **Go to [workspace name]** returns to the workspace even with page tabs hidden. Drawing pages can be renamed, duplicated, reordered after the workspace or deleted. Project permissions still apply. <!-- NEW -->

Trellis rejects a mixed paste or import as a whole if any planning object would land on a drawing page. Multi-page imports can append new pages even when the workspace is selected. A file containing planning objects on a later page cannot be opened. Trellis reports the page and object type without moving or removing content. <!-- NEW -->

When adding planning objects, register their identifying flags or typed attributes in `TrellisContentPolicy.workspaceKind` and cover native cells, compressed XML and plain XML. General-purpose metadata such as ownership, links or comments does not identify a planning object. <!-- NEW -->

**Project → File Tools → Import Diagram or Image…** inserts content into the open document using the existing importer. Diagram objects can also be copied and pasted. Destination permissions and role-card restrictions still apply. Multi-page import retains its native page handling and Undo behavior. This is content transfer, not whole-project migration: ownership, linked resources, and complete Trellis gardens need separate validation. <!-- NEW -->

The menu bar omits Close, Exit, native Synchronize, standalone-project conversion, draw.io Help, and panel-opening commands. Native window controls, Synchronize's underlying action/shortcut, and separate panel-opening workflows remain available. Internal library registration remains available to approved joining and other existing services; no replacement conversion UI is introduced. <!-- NEW -->

Guides, rulers, hover connection arrows, and connection-point markers are hidden and cannot be restored by obsolete preferences or retired toggle shortcuts. Grid retains its personal setting and shortcut. Connection and constraint handling remain active: users can create connectors and reconnect their endpoints. These presentation rules never edit diagram XML or create Undo steps. <!-- NEW -->

## Implementation contract

`Trellis_UI_Cleanup.js` owns the command catalog and ordering. Its optional `additional` marker places unclassified commands before Project's final Trellis Home command; other menus append the fallback. Existing action and menu identifiers remain stable. Actions resolve when menus open, and callbacks recheck current availability. Disabled commands use compact rows with accessible descriptions and hover explanations. <!-- CHANGE -->

Menu composition retains legacy contributor chains, including contributors loaded after cleanup. Recognized commands appear only in their catalog destination; explicitly removed commands cannot leak into fallback groups. Unclassified commands appear in **Additional Commands**, including unclassified children flattened out of retired raw-label groups. Temporary collection interception is synchronous, restored in `finally`, and limited to the popup being built. An optional contributor failure is reported without discarding curated commands. <!-- CHANGE -->

The menu bar retains its original Menu objects and native rebuild listeners. Product labels are local to the editor instance; account/status controls are retained. The shared drawing-control adapter is called after native startup and during personal preference restoration. It hides marker rendering without disabling the native connection handler and covers lazily created reconnection handlers. <!-- NEW -->

The cleanup plugin and personal-preference/library scripts load as standalone files in production. Changes confined to these files do not require regenerating `app.min.js` or `integrate.min.js`. <!-- NEW -->

Print controls use the existing page-format helper with optional strict validation, custom orientation, and dialog-local display units. Canvas callers retain their existing shared unit behavior. The `print` personal preference bucket stores `pageFormat: {width, height}`; its captured owner prevents writes after identity changes. Print passes an optional job-only `args.pageFormat` into Electron's existing paper-width/height fields without editing graph attributes, XML or Undo history. Print-dialog, sizing and page-format helper changes are synchronized into both shipped bundles by `node scripts/update-preferences-runtime.mjs`; base methods and final overrides are distinguished by their signatures. <!-- CHANGE -->

## Verification

Run `node --test test/trellis-ui-cleanup.test.cjs test/personal-preferences.test.cjs test/trellis-live-preferences.test.cjs test/trellis-garden-home.test.cjs` for placement, extension ordering, retired settings, and library regressions. Run `node --test test/trellis-menus-electron.test.cjs test/trellis-membership-electron.test.cjs` for native rendering, connector creation/reconnection, content import, multi-page Undo/Redo, and permission/clipboard restrictions. Then run `npm run test:plugins`. <!-- NEW -->

Run `node --test test/trellis-print.test.cjs test/trellis-member-hub-ui.test.cjs test/trellis-references-ui.test.mjs` for paper persistence/cancellation, retained reference workflows, identity boundaries and review permissions. The Electron menu fixture also checks the actual print request dimensions and multi-page XML while intercepting the request before a system printer is opened. Its Print screenshot is `print-dialog.png`. <!-- CHANGE -->

The menu renderer fixture writes its screenshots under `.test-artifacts/menu-cleanup/`. It uses an isolated temporary Electron profile and never opens the user's running editor. <!-- NEW -->
