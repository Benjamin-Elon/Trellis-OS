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
