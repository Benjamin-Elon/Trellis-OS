# Dialog appearance

## UI language <!-- CHANGE -->

Lead with a short outcome and, when needed, one next action. Remove explanations of storage, transport and internal processing unless they help the person choose a setting or recover from a problem. Keep the status in one place; tooltips should explain an unavailable action or a consequence rather than repeat its label. Accessible names and help must use the same action names as visible controls. <!-- CHANGE -->

Saved on this device, waiting to send, delivered, awaiting confirmation, confirmed and rejected are different states. Copy must reflect the actual state without changing retry, approval or draft-retention rules. Preserve essential privacy, access, deletion and unsaved-work consequences. Specialist fields may retain necessary scientific terms and units with a familiar label. <!-- CHANGE -->

Use `js/trellis-ui-messages.js` at presentation boundaries for known technical failures. It retains actionable validation messages, unwraps Electron transport prefixes and uses the owning action's concise failure text for implementation errors. It never changes the underlying error, error code or operation status. Desktop and the Android bundle load this same module; no diagnostic-details panel or telemetry is added. <!-- CHANGE -->

Display minimum expected yield as a percentage of normal yield. Calculations, collaboration snapshots and detached recovery drafts retain their fractional representation, including blank unfinished fields and legacy recovery data. The audit register and validation checklist live in [UI language audit](ui-language-audit.md). <!-- CHANGE -->

Trellis dialogs and floating panels use Warm Parchment by default. **View options → Night mode** switches them to Midnight immediately, including forms already open. Layouts and drafts remain mounted. <!-- NEW -->

The splash and project library always use Warm Parchment, including their account, licensing, creation, join, rename, confirmation, and inventory/Exchange flows. Their background artwork continues to use the splash artwork setting. These fixed scopes use `data-trellis-surface-theme="parchment"` on content and native shells. Nested shared surfaces inherit that exception when the user's Night mode choice changes. <!-- NEW -->

Reusable inventory and Exchange entry points accept `surfaceTheme: 'parchment'` for a fixed library opening. Pass the option through garden selection, detached explanations, and equipment editors. Each opening owns its scope, so an editor opening can follow the user's saved theme. The startup stylesheet defines `--trellis-parchment-*` tokens before plugins initialize, and shared dialog styles reuse the same palette. <!-- NEW -->

The preference is saved in this app/browser profile separately for each current Trellis user ID, with an independent signed-out choice. It applies across projects using that same ID. It does not follow the operating-system theme or travel with shared diagrams. Missing or invalid preferences use Parchment; blocked storage retains the choice in memory for the window. <!-- NEW -->

| Role | Parchment | Midnight |
| --- | --- | --- |
| Canvas | `#FAF7F0` | `#202729` <!-- CHANGE --> |
| Surface | `#FFFDFA` | `#2A3335` |
| Header | `#F2ECE2` | `#354244` <!-- CHANGE --> |
| Inset | `#FAF7F0` | `#253033` <!-- CHANGE --> |
| Border | `#E2D9CC` | `#506063` <!-- CHANGE --> |
| Text | `#3D352C` | `#EDF3F1` |
| Muted text | `#6B6054` | `#B9C6C3` |

Blue open actions, green add actions, red close/destructive actions, and success/warning indicators retain their meanings. Night mode uses lighter semantic text and stronger control boundaries. Solid green and red actions retain white text. Editor chrome, native editor dialogs, drawings, and chart-series colors keep their existing appearance. <!-- NEW -->

Owned UI opts in with `trellis-surfaces`; `data-trellis-surface` selects canvas, group, section, header, inset, or entry. A native `.geDialog` shell participates only when it contains opted-in Trellis content. Detached popovers must opt in separately. Use shared variables with existing-color fallbacks in local styles, and avoid hardcoded light colors or editor-theme overrides inside opted-in UI. <!-- CHANGE -->

Parchment uses one opaque ivory canvas across main dialog chrome, tab strips and structural groups. `group` has no enclosing border, radius or shadow; faint `header` bands, existing spacing and dividers establish hierarchy. `section` remains a distinct lighter card with a thin border and rounded corners, without a section shadow. Parchment `inset` groups share the canvas and have no enclosing border or radius. Floating menus and dialog shells retain their own shadows and opaque backgrounds. Midnight retains its existing card shadows, inset borders, radii, tab fill and darker inset headings. <!-- NEW -->

The shared variables `--trellis-surface-section-shadow`, `--trellis-surface-inset-border`, `--trellis-surface-inset-radius`, `--trellis-surface-inset-header`, `--trellis-surface-chrome`, and `--trellis-surface-tabs` resolve appearance by theme without changing component layout or the existing theme APIs. Main chrome uses `surface-chrome`; group and table headings use `surface-header`. Essential controls continue using the stronger control-border token rather than the lighter decorative border. <!-- NEW -->

UI photos use `TrellisSplashEnhancements.decoratePhotoFrame(host, options)` and the shared `--trellis-photo-outline` / `--trellis-photo-shadow` tokens. Outlines follow the existing visible shape at one CSS pixel: softened black (`rgba(0,0,0,.30)`) in Parchment and softened white (`rgba(255,255,255,.25)`) in Midnight. Full-size garden/community photos receive `0 2px 6px rgba(0,0,0,.08)` shadows on their unclipped frame; thumbnail slots stay flat, including full-image fallbacks. Cropping retains the outline but suppresses the shadow. Empty/error/initials states retain their existing appearance, and warning borders take precedence. Decorations do not receive input, change crop dimensions, enter stored image bytes, or affect diagram/export image sources. Fixed Parchment scopes retain Parchment photo tokens during Night mode changes. <!-- NEW -->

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

## Bounded floating controls <!-- NEW -->

`js/trellis-popup.js` loads before Settings and Home. `TrellisPopup.create({ element, owner, anchor, boundary, placement, requestClose })` owns presentation only and returns `open()`, `hide()`, `reposition()`, and `dispose()`. Anchors and boundaries accept DOM elements or callbacks returning viewport CSS-pixel rectangles. Graph callers use `TrellisPopup.graphAnchor(graph, cells)` rather than passing model coordinates. <!-- NEW -->

Native manual popovers keep their existing DOM ancestry and theme while escaping ancestor clipping. Placement stays inside the boundary/viewport intersection with an eight-pixel gutter, flips when necessary, and expands into the owning area when neither side has usable space. Popup contents scroll independently. Keep fixed dialog headers and footers outside the supplied boundary. A visible toolbar trigger can sit outside that content boundary; its actual clipping ancestors determine trigger visibility. <!-- NEW -->

Placement accepts `bottom-start`, `top-start`, `bottom-center`, `top-center`, `bottom-end`, and `top-end`; end alignment keeps the menu's right edge at the trigger's right edge before boundary clamping. Library row Actions use `bottom-end` with a preferred width of 240px and a boundary above the fixed footer. Their disclosure contents start concealed, become measurable but invisible during opening, and are revealed only after placement succeeds. The same controller follows scrolling/resizing and hides offscreen anchors; returning the row does not reopen it. Row retirement and library closure dispose presentation, including controllers belonging to cached hidden rows. <!-- NEW -->

During graph panning, the existing overlay suppression rules keep open migrated popups and their ancestor layers laid out while hiding ordinary sibling controls. Editable popups listen to the graph’s pan events and consult its gesture policy so movement does not trigger a dirty-editor prompt. <!-- NEW -->

Only open popups observe movement, content resizing, and owner removal. Existing graph refresh handlers call `reposition()` for pan/zoom changes. Escape dismisses the innermost popup; scrolling inside it does not dismiss it. Feature owners handle `anchor-hidden`, `outside`, `escape`, `modal`, and `owner-lost` close requests and dispose the controller when their surface retires. Inline identity-onboarding catalogs and previously correct popovers retain their existing mechanics. <!-- NEW -->

`TrellisPopup.editor` adapts assignment/cost drafts to the existing object-form editing guard. Automatic movement or a newly opened modal hides the popup without discarding its mounted draft. Deliberate dismissal uses Commit changes / Discard changes / Stay here. Apply uses the original domain command, and Cancel explicitly disposes the draft. Selection transitions resolve the guard before changing selection. Stay and failed Commit reopen the same controls; changing document, identity, authority, or the underlying object prevents stale restoration or commit. Draft retention is in memory only. <!-- NEW -->

The editor adapter receives `ui`, `element`, `popup`, `title`, `cells`, and feature-owned `capture()`, `restore(snapshot)`, `save()`, `valid()`, and `discard(reason)` hooks. A failed `save()` returns `false` and reports its error through the existing feature/guard status path. Optional `reveal()` brings the anchor back into view for Stay; `returnFocus()` focuses the launcher after Escape. Route the controller's close requests to `editor.requestClose(reason, event)`, use `editor.commit()` for Apply, and dispose both handles when retiring the feature, including while hidden. Presentation disposal removes its subscriptions and popover attribute; the feature removes its own DOM. <!-- NEW -->

`test/trellis-popup.test.cjs` exercises geometry and the real editing guard. `test/trellis-popup-electron.test.cjs` verifies production popup markup in Chromium at normal, short, narrow, and zoomed sizes, including top-layer hit testing and reachable actions. Component suites retain responsibility for domain commands and graph/undo invariants. <!-- NEW -->

Library Actions first-frame tests temporarily gate the native disclosure's `toggle` delivery in the fixture and sample frames from before the trusted click. No menu may be visible before placement, and every visible opening frame must already be a stable native popover. The same assertions run in the production library fixture; the isolated popup matrix supplies software-rendered coverage when the full application's renderer cannot launch on the host. <!-- NEW -->
