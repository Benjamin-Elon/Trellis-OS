# Trellis Application Icons

The application identity assets are generated from these canonical RGBA sources:

- `build/branding/trellis-mark-small.png` contains Negative Space T for all generated app-icon outputs.
- `build/branding/trellis-mark-full.png` is retained as a historical source and is not used for generated app icons.
- `build/branding/trellis-wordmark-text.png` for the `TrellisOS` wordmark. <!-- CHANGE: TrellisOS branding. -->

TrellisOS uses a single-line wordmark with no space before OS and consistent letter weight. The green T sources and palette stay unchanged. Builder configurations explicitly retain the legacy executable and application-bundle basenames; package identity, repository/update URLs, AppX identity, and the pinned `draw.io` user-data directory also remain compatibility identifiers. JSON configuration files cannot contain end-of-line change comments. <!-- CHANGE: document the public rename and compatibility pins. -->

`drawio/src/main/webapp/images/window-icon.png` and
`drawio/src/main/webapp/images/header-icon.png` are 256 px high-DPI sources
generated from Negative Space T for Electron title-bar, taskbar, and in-app
header placements.

The active icon source intentionally includes its green rounded-square background.
They are center-cropped to square, pixels with alpha values from 0 through 8
are cleared, and the result is resized to 1024 px before derivatives are built.
Platform containers are transparent so the old Diagram T yellow does not show
behind the active green mark.

Compact transparent identity outputs from 16 through 48 px use the full canvas
without generator-added margins. Larger transparent outputs retain a 5% margin
on every edge, expressed as a 90% artwork fill ratio. The forced high-DPI header
and window icons use full-canvas compact treatment. Platform-native macOS,
AppX, maskable PWA, wide-tile, wordmark, and embedded-arrow compositions retain
their larger safe areas and deliberate internal spacing.

Install the pinned Pillow dependency with:

```powershell
python -m pip install -r requirements-icons.txt
```

Regenerate all checked-in desktop, AppX, web, PWA, favicon, wordmark, and
compatibility SVG assets with:

```powershell
npm run assets:icons
```

Verify that generated assets and service-worker revisions match the masters
without rewriting files with:

```powershell
npm run assets:icons:check
```

The generator rejects undersized or excessively non-square sources, visible
magenta-key pixels, maskable safe-area violations, and incorrect platform
container colors. Review `build/branding/trellis-icon-contact-sheet.png` after
changing a source. Semantic command icons, diagram-library symbols, and
third-party logos are intentionally outside this generator's scope.

The TrellisOS rename updates JSON product metadata, AppX labels, diagram association labels, and web manifest text without adding invalid JSON comments. Linux deb installations follow the product name at `/opt/TrellisOS`; executable names and fixed AppImage paths remain compatibility identifiers. <!-- CHANGE: document comment-free metadata edits and the derived Linux installation path. -->

The canonical wordmark was edited with the built-in imagegen tool, using the existing master as the edit target and requesting a transparent background. Prompt (the old spelling is described rather than repeated here): <!-- CHANGE: record wordmark provenance. -->

Use case: text-localization. Edit target: the supplied existing transparent raster wordmark. Change its text from the previous spaced spelling to exactly "TrellisOS" (T-r-e-l-l-i-s-O-S), removing the word space between the s and O and using normal adjacent-letter spacing. Preserve the existing bold sans-serif glyph shapes, baseline, consistent letter weight, dark warm brown fill with subtle existing shading and thin dark outline. This is a minimal brand spelling correction, not a redesign. Keep a single line, generous transparent surrounding padding, and clean high-resolution edges. Do not add any symbol, green T icon, slogan, decoration, or background. The image must have real transparent alpha. The only visible content is the exact single word "TrellisOS". Preserve the overall aspect ratio and composition as closely as possible. <!-- CHANGE: document the image edit prompt and visual invariants. -->
