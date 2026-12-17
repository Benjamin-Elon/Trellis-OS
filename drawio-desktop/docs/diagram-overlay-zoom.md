# Diagram overlay zoom

During fast zoom, draw.io scales the drawing pane around the pointer and commits the graph scale later. The HTML controls outside that pane need the same temporary projection. Trellis keeps custom guides in a sibling SVG group below native handles so draw.io can still fade its native overlay during preview.

## Adding an overlay

Use the graph's `__trellisOverlayViewport` instance. Register when creating an overlay and again when its content, size or anchor changes. Reusing a node replaces its previous registration.

- `pin(node, x, y)` keeps a control's screen dimensions and offset from a committed view point. Pass `true` as the fourth argument for a point measured from rendered DOM during preview. Convert client rectangles to graph-container coordinates first.
- `box(node, x, y, width, height, padding)` projects committed bounds with optional fixed screen padding. `geometry(node, x, y)` transforms an external group. Leave native draw-pane children to draw.io.
- `track(node, (project, ratio, scale) => …)` handles mixed geometry. Cache numeric coordinates and sizes outside the callback. Project the panel and card individually and add any fixed row offsets after projection.
- `follow(node, renderedBounds, place)` retains the Task Manager interface. Pass `true` as a fourth argument only for a control that needs screen-edge clearance or popup repositioning on scroll. Graph-local nodes already scroll with their parent. `fromModel` and `fromView` convert model coordinates and committed view coordinates to live bounds.
- Use `requestPosition(place)` for an active HUD or a group of controls that needs a screen-edge check after its anchors move. Pass the same function on each event so a burst schedules one adjustment. Check that the control is still active when the function runs.
- `guide` and `highlight` are for Trellis-owned paths and highlights only. Keep native selection, resize and edit handles in their original panes.
- Call `forget(node)` when repurposing a node. Detached nodes are pruned on registration and camera updates. Graph destruction cancels pending work and removes listeners and the guide layer.

Keep menus, docked panels and application controls outside this system. The viewport schedules work on demand and coalesces preview events. A committed scale or translation flushes before paint.

Use model and selection events for content updates. A scroll alone should leave labels, plant artwork, badges, and focused editors intact. Keep any hover dismissal or viewport clearance calculations specific to the controls that require them.

## Verification

Run from `drawio-desktop` with the project's Electron dependencies installed.

```sh
node --test test/diagram-overlay-viewport.test.cjs test/task-overlay-zoom-electron.test.cjs test/irrigation-creation-preview-electron.test.cjs test/vertex-linking-occupancy-overlay.test.cjs
node test/helpers/diagram-overlay-benchmark.cjs
node test/helpers/diagram-overlay-benchmark.cjs --uncapped
```

Screenshots and raw benchmark rows are written under `.test-artifacts/diagram-overlay-zoom/`. Both benchmark arms use the same compiled editor, generated gardens and task viewport. The baseline keeps additional controls and guides stationary, reproducing their old preview behavior. The comparison isolates live positioning costs. It does not measure opening a saved garden or running planting and irrigation calculations.

Each scene uses two 48-frame runs per arm in alternating order after warm-up. The fixture times animation callbacks scheduled by zoom and collects Chromium trace events for style, layout, paint and dropped frames. It also counts missed 60 Hz intervals from animation timestamps. Times below are mean milliseconds per frame on a Windows software-rendered Electron run at 60 Hz. Each pair shows stationary / live.

| Badges + guides | JS | Style | Layout | Paint | FPS |
| --- | --- | --- | --- | --- | --- |
| 12 + 5 | 0.04 / 0.15 | 0.14 / 0.27 | 0.30 / 0.45 | 0.19 / 0.32 | 60 / 60 |
| 80 + 24 | 0.05 / 0.37 | 0.18 / 0.73 | 0.41 / 0.60 | 0.41 / 0.71 | 60 / 60 |
| 300 + 90 | 0.04 / 0.86 | 0.22 / 2.15 | 0.49 / 1.19 | 0.94 / 2.26 | 60 / 60 |

No trace drops or missed intervals were observed in this paced run. The separate uncapped software-rendered stress test averaged 170 / 103 fps in the dense scene, exceeding the 10% throughput regression target. Style and paint cost more than positioning JavaScript. Results depend on the renderer, display cadence and scene composition.
