# Workspace appearance

**Night mode** switches Trellis panels and the draw.io workspace together, including the canvas, header, toolbars, menus, and context menus. Use the existing canvas View options or **Settings → User Preferences → Appearance**. The choice is personal; operating-system and legacy draw.io theme preferences do not override it. Light mode remains the default. <!-- NEW -->

Appearance settings show compact **Light canvas color** and **Midnight canvas color** buttons with the current swatch and hex value. Each opens the shared color popover: draw.io's picker, a hex input, Balanced Spectrum presets underneath, and **Reset to default**. Presets appear in two rows of six: White, Sage, Mint, Sky, Lavender, Peach; then Midnight, Forest, Teal, Navy, Plum, Clay. Both themes offer the same palette. White (`#ffffff`) and Midnight (`#202729`) remain the defaults, and previously chosen custom colors are retained. Changes apply immediately, including when no editable garden is selected; closing Settings with Cancel does not undo them. <!-- CHANGE -->

The popover stays open while choosing presets, adjusting a custom color, or resetting. Only one theme's picker is open at a time; editing a color never changes Night mode. Escape and the close button return focus to the trigger. Outside interaction, scrolling Settings, changing tabs, or closing Settings dismisses the popover. Partial or invalid hex input remains editable without changing the saved color. <!-- NEW -->

Personal canvas colors apply when the diagram has no explicit background color. Saved background colors and background images remain intact. The workspace color is a viewing preference, separate from the diagram's existing Background Color control in the Format panel. <!-- NEW -->

Black, white, and default artwork colors adapt for readability against the canvas and shape fills. Explicit colored artwork, alpha, and photos retain their colors. Black and white fills remain distinct. Images with mixed brightness can still require deliberate label placement or an authored label background. <!-- NEW -->

## Implementation contract

`Trellis.ui.dialogTheme` remains the appearance controller. Its existing `getNightMode()`, `setNightMode(boolean)`, and `registerDocument(document)` interfaces remain compatible. It also exposes `getCanvasColor('light' | 'midnight')`, `setCanvasColor(theme, '#rrggbb')`, and `resetCanvasColor(theme)`. Colors use opaque six-digit sRGB hex values; malformed stored colors fall back to the theme default. <!-- NEW -->

The personal `appearance` bucket owns `night`, `canvasLight`, and `canvasMidnight`. Existing identity, device persistence, reset, storage-event, and session-only fallback behavior apply. `trellisDialogThemeChanged` retains `detail.nightMode` and adds `detail.canvasColors`. Notifications describe effective changes, not repeated writes of the same value. <!-- NEW -->

`Trellis_UI_Cleanup.js` installs one workspace adapter per editor graph. Native dark-mode classes and CSS variables own editor chrome. Live shape canvas factories and rendered label DOM own neutral adaptation; saved styles, label values, and the diagram's `adaptiveColors` property are untouched. The in-place editor uses a separate presentation stylesheet so adapted colors cannot enter editable HTML. Graph destruction removes adapter listeners and restores instance methods. <!-- NEW -->

Native output builders use the original diagram appearance. Default SVG/raster output is light, and explicit export appearance selections still work. Personal canvas colors, live label styling, and neutral adaptation are excluded from output. Scoped native output calls restore the previous appearance query in `finally`, without toggling the visible workspace. <!-- NEW -->

## Verification

Run `node --test test/trellis-dialog-theme.test.cjs test/trellis-settings.test.cjs test/personal-preferences.test.cjs test/trellis-live-preferences.test.cjs test/trellis-ui-cleanup.test.cjs`, then `node --test test/trellis-workspace-appearance-electron.test.cjs test/trellis-ui-cleanup-renderer.test.cjs`, followed by `npm run test:plugins`. <!-- NEW -->

The isolated appearance renderer fixture captures light and Midnight canvases, an open menu, Settings and its color popover at normal/enlarged scales, a narrow-window edge case, and native print HTML under `.test-artifacts/workspace-appearance/`. It exercises the real native picker, keyboard activation, Escape, scrolling, and dismissal, along with XML, Undo history, modified state, selection, viewport, native SVG/PNG output, clipboard artwork, saved SVG previews, native PDF export requests, matching print HTML, and unchanged HTML-label editing. It uses a disposable Electron profile and an inert clipboard boundary; it never opens the user's running editor or writes to the system clipboard. Binary PDF printing depends on the host print engine and is not part of this fixture. <!-- CHANGE -->
