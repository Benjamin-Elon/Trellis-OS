# Dialog appearance

Trellis dialogs and floating panels use Warm Parchment by default. **View options → Night mode** switches them to Midnight immediately, including forms already open. Layouts and drafts remain mounted. <!-- NEW -->

The splash and project library always use Warm Parchment, including their account, licensing, creation, join, rename, confirmation, and inventory/Exchange flows. Their background artwork continues to use the splash artwork setting. These fixed scopes use `data-trellis-surface-theme="parchment"` on content and native shells. Nested shared surfaces inherit that exception when the user's Night mode choice changes. <!-- NEW -->

Reusable inventory and Exchange entry points accept `surfaceTheme: 'parchment'` for a fixed library opening. Pass the option through garden selection, detached explanations, and equipment editors. Each opening owns its scope, so an editor opening can follow the user's saved theme. The startup stylesheet defines `--trellis-parchment-*` tokens before plugins initialize, and shared dialog styles reuse the same palette. <!-- NEW -->

The preference is saved in this app/browser profile separately for each current Trellis user ID, with an independent signed-out choice. It applies across projects using that same ID. It does not follow the operating-system theme or travel with shared diagrams. Missing or invalid preferences use Parchment; blocked storage retains the choice in memory for the window. <!-- NEW -->

| Role | Parchment | Midnight |
| --- | --- | --- |
| Canvas | `#F6F2EA` | `#202729` |
| Surface | `#FFFDFA` | `#2A3335` |
| Header | `#ECE4D7` | `#354244` |
| Inset | `#F2ECE2` | `#253033` |
| Border | `#D7CBBA` | `#506063` |
| Text | `#3D352C` | `#EDF3F1` |
| Muted text | `#6B6054` | `#B9C6C3` |

Blue open actions, green add actions, red close/destructive actions, and success/warning indicators retain their meanings. Night mode uses lighter semantic text and stronger control boundaries. Solid green and red actions retain white text. Editor chrome, native editor dialogs, drawings, and chart-series colors keep their existing appearance. <!-- NEW -->

Owned UI opts in with `trellis-surfaces`; its existing `data-trellis-surface` roles select canvas, section, header, inset, and entry fills. A native `.geDialog` shell participates only when it contains opted-in Trellis content. Detached popovers must opt in separately. Use shared variables with existing-color fallbacks in local styles, and avoid hardcoded light colors or editor-theme overrides inside opted-in UI. <!-- NEW -->

`Trellis.ui.dialogTheme.getNightMode()` reads the active user's boolean choice. `setNightMode(boolean)` applies and remembers it. `registerDocument(document)` supports independent owner documents through `ensureSurfaceStyles(document)`. The controller sets `data-trellis-dialog-theme="parchment|midnight"` on each registered document and emits `trellisDialogThemeChanged` with `detail.nightMode` when the active scope or choice changes. Installation and listeners are window singletons. <!-- NEW -->

User session/store/readiness events reload the appropriate scope. Storage events synchronize matching preferences between windows. Keys use `trellis.dialogNightMode.v1:user:<id>` or `trellis.dialogNightMode.v1:shared`; neither theme changes nor preference writes touch the model, dirty state, or undo history. <!-- NEW -->

Validation covers per-user restoration, unavailable storage, keyboard/focus behavior, model preservation, and Chromium captures with text/control contrast checks. Render artifacts are written under `.test-artifacts/layered-surfaces/` by `node --test test/trellis-surfaces-electron.test.cjs`. <!-- NEW -->

## Button contract

All Trellis-owned action buttons use `Trellis.ui.applyButtonStyle(button, variant, options)` or an existing builder that calls it. Choose the variant at the action owner; do not classify new actions by their display text. Keep the resulting `trellis-button` classes and `data-trellis-button-variant` when adding component classes. Local CSS owns layout and must not replace semantic colors, hover, focus, or disabled states. Native draw.io controls are outside this contract. <!-- CHANGE -->

| Variant | Meaning |
| --- | --- |
| `open` | Open a workflow, navigate, select a destination, or load more content |
| `add` | Create, save, send, restore, approve, or commit a change |
| `close` | Close, dismiss, cancel editing, or sign out without deleting content |
| `danger` | Delete, discard, withdraw, cancel an agreement/queued message, or otherwise remove committed or retained content |
| `neutral` | Utilities, editing controls, refresh/retry, copying, and notification preferences |
| `mode` | One choice in an overlay's mutually exclusive view selector |

`compact: true` uses the shared compact spacing. Existing filled green actions retain `filled: true`. Shared semantic colors follow the owning surface's palette. Do not add a local “primary” color that changes a Save action to blue or a destructive action to an outline. <!-- CHANGE -->

Overlay view switches use a `trellis-mode-toggle` container with `role="group"` and a descriptive `aria-label`. Its native buttons use `mode`, `compact: true`, `active`, and matching `aria-pressed`. Planting Group's Cards/Schedule/Spacing is the reference; Irrigation Build/Analysis, Allocation Occupancy/Spacing, Object Details sections, and Task Manager Full/Week share the container. Long selectors scroll horizontally while preserving unbroken labels and inset focus. Action owners retain draft guards, graph-event isolation, persistence, and availability. Pointer and native Enter/Space activation must invoke one action; clicking the selected view is a no-op. Non-overlay tablists retain their existing tab semantics and arrow-key navigation. <!-- CHANGE -->

The Garden/Tasks/Team/Roadmap workspace switch uses the same joined container and teal selected state while retaining its existing workspace navigation and companion creation. Tasks shows its unseen-new-task count as a red notification immediately to the right of its label, inside the segment. The badge hides at zero or when the summary is hidden; larger counts expand inside the segment and scroll with it. <!-- CHANGE -->

### Specialized control shapes

Use `data-trellis-button-exception` only on a specific control whose job requires special geometry. An ordinary Save, Close, Delete, or navigation action cannot be exempted merely because it has local styling. The allowed exceptions are: <!-- CHANGE -->

| Exception | Audited controls and reason |
| --- | --- |
| `picker` | Dashboard garden rows, crop/city/part pickers, and recipe combo labels retain full-width rows and form-field geometry |
| `disclosure` | Tree arrows, grouped picker headings, diagnostics sections, and permission groups retain their hierarchy and compact expansion controls |
| `chart` | Allocation chart columns/planting labels, scheduler milestone markers, and Year Planner legends retain chart geometry and series colors |
| `status` | Allocation bed summaries, irrigation connection/port badges, and crop diagnostic dots retain domain status colors |
| `avatar` | Task assignee portraits/overflow/collapse controls and splash avatar controls retain image and badge geometry |
| `drag-handle` | Workspace, Quickstart, and editing-countdown handles retain small move targets and drag cursors |
| `help` | Context help and diagnostics icons retain their compact icon shape |
| `tab` | Year Planner workspace tabs retain their tablist shape, selected state, and keyboard behavior |

Exceptions still require meaningful accessible names, visible keyboard focus, and correct disabled behavior. Their existing status or chart colors are not action colors. Overlay lifecycle/state editing controls are domain actions, not view selectors. <!-- CHANGE -->

### Coverage and verification

`test/trellis-button-contract.test.cjs` inventories explicit button factories across every garden plugin and `js/trellis-*.js`, requiring shared styling or a documented exception; it also catches new construction sites in lazy builders. Runtime assertions in production Member hub, Scheduler, Year Planner/picker, and surface fixtures verify the actual classes and variants after rebuilding controls. Member hub and the shared Electron surface fixture check Parchment/Midnight rendering; existing Home/Exchange fixtures cover fixed-Parchment flows. Component suites cover interactions and persistence. <!-- CHANGE -->

Run `node --test test/trellis-button-contract.test.cjs test/trellis-ui-cleanup.test.cjs test/trellis-member-hub-ui.test.cjs` for construction/helper checks, the affected component suites for behavior, `node --test test/trellis-surfaces-electron.test.cjs test/trellis-member-hub-electron.test.cjs` for production rendering, and `npm run test:plugins` for the regression suite. A passing construction inventory alone does not establish CSS precedence or keyboard behavior. <!-- CHANGE -->
