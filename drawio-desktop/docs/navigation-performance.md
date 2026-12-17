# Trellis navigation performance

## Browse-only Map and Aerial

The desktop benchmark runs the production editor and its plugins in a disposable Electron profile. MapLibre and the software fallback each use both layers. The scene contains one focused garden with 20 beds and 200 plant tiles, then 100 beds and 1,000 tiles. The map draws the garden and beds while the plant tiles stay in Diagram. Zooming leaves the current view open. The user switches views explicitly.

Run `node test/helpers/navigation-benchmark.cjs geo-manual --maps` from `drawio-desktop`. The trace summary and frame intervals are in `.test-artifacts/navigation/geo-manual.json`. Each row pools three ten-second trials after a two-second warm-up. Input includes horizontal, vertical and diagonal panning, reversals, and two Ctrl-wheel zoom-out bursts. Callback rate is the interval count divided by total sampled time. The p95 uses the nearest rank across all intervals in that row. Long intervals are counted across all three trials.

| Renderer | Layer | Beds | Callbacks/s | p95 ms | Intervals >50 ms | Longest ms |
|---|---|---:|---:|---:|---:|---:|
| MapLibre | Map | 20 | 92.3 | 27.7 | 5 | 180.6 |
| MapLibre | Aerial | 20 | 99.5 | 20.8 | 8 | 173.7 |
| Software | Map | 20 | 115.5 | 13.9 | 2 | 111.1 |
| Software | Aerial | 20 | 111.6 | 13.9 | 3 | 104.2 |
| MapLibre | Map | 100 | 131.4 | 13.9 | 1 | 76.7 |
| MapLibre | Aerial | 100 | 131.4 | 13.9 | 2 | 76.3 |
| Software | Map | 100 | 133.0 | 13.9 | 1 | 83.2 |
| Software | Aerial | 100 | 133.0 | 13.9 | 0 | 27.8 |

All 24 measured trials recorded zero graph changes and zero graph validations. The harness also checked the undo history length, undo position, selection, active file, document generation and user at both ends of each trial.

Every trial averaged over 60 callbacks/s. Six of the eight configurations met the p95 target below 16.7 ms. The 20-bed MapLibre scenes missed it in both layers. Across all configurations, 22 intervals exceeded 50 ms. Only software Aerial with 100 beds met all three timing targets in this run. The 20-bed trials overlapped with other Electron tests, so the higher rates in the larger scenes should not be interpreted as a benefit of adding beds.

The hidden Electron window records animation callbacks under profiling. The numbers include host scheduling delays and other concurrent activity. They do not establish sustained displayed FPS or identify which long intervals navigation caused. Earlier browse-only runs with automatic transitions also showed occasional long frames. The measurements above use the manual switch. The earlier editable comparisons below use a different geographic rendering path.

### Coincident markers

An isolated Node run placed 240 entries at the same point on an 800 × 600 viewport. The grid returned one marker with all 240 entries. Across 1,000 timed calls after 100 warm-ups, median layout was 0.026 ms and p95 was 0.045 ms. The timer covered `TrellisMapHierarchy.layout` alone. It excluded projection, DOM updates, list opening and tile rendering. The interaction tests separately open and search groups of 100 and 250 entries.

## Historical Diagram and editable map measurements

Measured on December 16, 2026 with the production editor and garden plugins in a disposable local Electron profile.

### Results

| Scene | Original callbacks/s | Final callbacks/s | Original p95 ms | Final p95 ms | Final >50 ms |
|---|---:|---:|---:|---:|---:|
| Empty Diagram | 134.01 | 142.34 | 13.9 | 7 | 3 |
| Diagram 20 | 5.67 | 142.94 | 444.4 | 7 | 0 |
| Diagram 100 | 0.34 | 139.24 | 4187.7 | 7 | 7 |
| Map 20 | 2.36 | 124.48 | 507.1 | 13.9 | 8 |
| Aerial 20 | 2.56 | 118.29 | 500 | 13.9 | 22 |

The original scroll handler regenerated labels for every bed, with a graph refresh per bed. The original 20-bed Diagram averaged **573 bed refreshes per trial**. Removing this work reduced the 95th-percentile frame interval from **444.4 ms to 83.3 ms**. Skipping repeated overlay work reduced it to **7 ms**. All subsequent runs recorded zero bed refreshes. The final 20-bed Diagram had no intervals above 50 ms during the mixed wheel trials.

The native Diagram scroll path already let the browser move the drawing. Batching custom wheel input made little difference there. On the geographic views, the biggest change came from using the scrollable graph host to follow the map at constant scale. Map averaged **2 graph validations per trial** and Aerial **6**, down from **566 and 608**. The remaining validations matched actual scale changes in those final trials.

**Limits of the result.** The 20-bed Diagram met the callback-rate, p95 and stall targets for the measured panning workload. No wheel-driven zoom previews reached the graph in those final Diagram trials. The separate zoom experiment below exposed a hitch during scale commits. Map, Aerial and dense Diagram still had intervals above 50 ms. Empty Diagram improved on throughput and p95 but went from zero long intervals to three, so a blanket no-regression claim would be premature. The hidden window measures renderer callbacks. Confirm displayed frame rate on a physical trackpad and display before treating 60 displayed FPS as verified.

## How the trials ran

- Windows 10.0.26300, Intel Core i5-13420H, 12 logical processors, 16 GiB RAM, Electron 38.7.0. The harness used a 1360 × 860 hidden window, software rendering, background throttling disabled and the production plugin loader. The callback ceiling was about 144 Hz. The machine also had other activity, so small differences between phases may reflect scheduling.
- Empty Diagram, a garden with 20 beds and 200 plant tiles in Diagram, Map and Aerial, and a 100-bed Diagram with 1,000 tiles. The harness checked rendered counts before timing. The 20-bed geographic scenes began focused on the editable garden.
- Each scene in each phase received one two-second warm-up followed by three ten-second sequences. Each sequence included two seconds each of horizontal and vertical input, three seconds of diagonal strokes with deceleration and reversals, then two Ctrl-wheel bursts around an off-center point. The geographic bursts zoomed out to avoid switching views. These are mixed trials. Each gesture type shares the same timing window.
- Input was sent using Electron's native wheel injection. Chromium can combine packets or deliver them late. The preview, scale and scroll counts below indicate how much input reached the graph. The original dense renderer was blocked for seconds at a time. Its ten-second input windows spanned 14–15.5 seconds of animation timestamps, and collecting a trace could take longer still.
- One dense run crossed the product's automatic Diagram-to-map threshold. The comparison uses separate unanchored dense fixtures in every phase. The original dense run hit the earlier time limit. Its replacement used a reconstruction of the original bed renderer including the existing overlay changes. Intermediate dense runs used saved renderer scripts in private app copies. We excluded a replay that loaded live scripts, incomplete runs and runs that switched views. This was a working checkout with concurrent edits, so the comparison is approximate.
- Each stage includes the previous changes. “Bed labels” removes per-bed graph refreshes on navigation. “Overlays” skips work for controls that scroll with the graph. “Wheel batching” accumulates custom pan input between frames. “Map alignment” adds same-scale alignment via scroll offsets and defers camera writes until 200 ms of inactivity. A final change shares the placement frame between active hover controls and the irrigation HUD. Those controls were inactive in these trials.

## Frame pacing and graph work

Callbacks per second and p95 use the pooled animation-frame intervals across all three trials. Long intervals, estimated missed intervals and Chromium trace drops are totals. Missed intervals are estimated by rounding each interval to the nearest number of 60 Hz periods and subtracting one, with a minimum of zero. Chromium reported no `DroppedFrame` events in the hidden runs even during obvious stalls. Use the interval data to judge pacing. Refreshes and validations are means per trial. Graph refreshes include bed refreshes.

| Scene | Through phase | Callbacks/s | p95 ms | >50 ms | Missed 60 Hz intervals | Trace drops | Bed refreshes | Graph refreshes | Validations |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Empty Diagram | Original | 134.0 | 13.9 | 0 | 3 | 0 | 0 | 0 | 2 |
| Empty Diagram | Bed labels | 135.1 | 13.8 | 0 | 0 | 0 | 0 | 0 | 2 |
| Empty Diagram | Overlays | 107.6 | 27.7 | 45 | 316 | 0 | 0 | 0 | 1.3 |
| Empty Diagram | Wheel batching | 143.8 | 7 | 0 | 0 | 0 | 0 | 0 | 2 |
| Empty Diagram | Map alignment | 142.3 | 7 | 3 | 15 | 0 | 0 | 0 | 2 |
| Diagram 20 | Original | 5.7 | 444.4 | 94 | 1724 | 0 | 573.3 | 573.3 | 574 |
| Diagram 20 | Bed labels | 42.1 | 83.3 | 135 | 986 | 0 | 0 | 0 | 0 |
| Diagram 20 | Overlays | 143.6 | 7 | 1 | 2 | 0 | 0 | 0 | 0 |
| Diagram 20 | Wheel batching | 143.5 | 7 | 1 | 3 | 0 | 0 | 0 | 0 |
| Diagram 20 | Map alignment | 142.9 | 7 | 0 | 5 | 0 | 0 | 0 | 0 |
| Diagram 100 | Original | 0.34 | 4187.7 | 15 | 2639 | 0 | 600 | 600 | 600 |
| Diagram 100 | Bed labels | 4.5 | 930.5 | 65 | 1954 | 0 | 0 | 0 | 0 |
| Diagram 100 | Overlays | 86.4 | 20.8 | 5 | 51 | 0 | 0 | 0 | 0 |
| Diagram 100 | Wheel batching | 118.5 | 13.9 | 2 | 135 | 0 | 0 | 0 | 0.7 |
| Diagram 100 | Map alignment | 139.2 | 7 | 7 | 36 | 0 | 0 | 0 | 0 |
| Map 20 | Original | 2.4 | 507.1 | 78 | 1904 | 0 | 540 | 540 | 566 |
| Map 20 | Bed labels | 5.3 | 243.1 | 163 | 1700 | 0 | 0 | 0 | 54.3 |
| Map 20 | Overlays | 6.5 | 250 | 196 | 1657 | 0 | 0 | 0 | 65.3 |
| Map 20 | Wheel batching | 11.6 | 125 | 335 | 1482 | 0 | 0 | 0 | 111.7 |
| Map 20 | Map alignment | 124.5 | 13.9 | 8 | 59 | 0 | 0 | 0 | 2 |
| Aerial 20 | Original | 2.6 | 500 | 84 | 1888 | 0 | 580 | 580 | 608 |
| Aerial 20 | Bed labels | 16.1 | 201.4 | 145 | 1491 | 0 | 0 | 0.3 | 51 |
| Aerial 20 | Overlays | 9.4 | 145.9 | 284 | 1561 | 0 | 0 | 0 | 94.7 |
| Aerial 20 | Wheel batching | 67.6 | 83.3 | 179 | 857 | 0 | 0 | 0 | 59.7 |
| Aerial 20 | Map alignment | 118.3 | 13.9 | 22 | 149 | 0 | 0 | 0 | 6 |

## Renderer cost

The first five numeric columns are mean milliseconds per trial. JS is the sum of Chromium `FunctionCall` events. Plugin samples estimate time from the CPU profile, counting each sample once at the nearest Trellis or garden-plugin caller. Style, layout and paint are Chromium `UpdateLayoutTree`, `Layout` and `Paint` events. These measurements overlap, include some tracing overhead and should not be added together. Overlay writes are observed `style` or `transform` mutations on tagged controls, guides and map pins. Writes and scroll events are means per trial. Preview events and actual graph scale changes are totals across the three trials.

The 20-bed Diagram spent about 10,931 ms per original trial in plugin samples, 6,836 ms after the bed-label fix and 140 ms after the overlay changes. In the final trials it spent about 135 ms. The dense scene showed very few callbacks in the original renderer. A low absolute stall count can mean the renderer spent most of the input window blocked. The original dense trials recorded just five intervals each. Some intermediate geographic trials also received a different number of zoom events. The strongest evidence for the improvement is the combination of faster intervals, lower plugin time and zero bed refreshes.

| Scene | Through phase | JS callbacks | Plugin samples | Style | Layout | Paint | Overlay writes | Scroll events | Preview events | Scale changes |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Empty Diagram | Original | 1930.5 | 1506.5 | 583.0 | 6.6 | 264.7 | 0 | 885 | 18 | 6 |
| Empty Diagram | Bed labels | 1828.3 | 1467.7 | 556.7 | 6.6 | 259.8 | 0 | 890 | 18 | 6 |
| Empty Diagram | Overlays | 261.7 | 82.0 | 17.8 | 5.5 | 254.7 | 0 | 708.7 | 12 | 4 |
| Empty Diagram | Wheel batching | 205.2 | 54.9 | 14.0 | 5.3 | 216.7 | 0 | 928 | 18 | 6 |
| Empty Diagram | Map alignment | 198.6 | 61.9 | 15.2 | 5.8 | 209.1 | 0 | 924.7 | 18 | 6 |
| Diagram 20 | Original | 10948.2 | 10931.2 | 1614.2 | 352.0 | 125.4 | 993.7 | 33.3 | 2 | 2 |
| Diagram 20 | Bed labels | 6927.1 | 6835.7 | 509.3 | 159.2 | 208.6 | 2045.7 | 99 | 6 | 0 |
| Diagram 20 | Overlays | 242.6 | 139.7 | 21.8 | 9.3 | 233.6 | 0 | 522.3 | 0 | 0 |
| Diagram 20 | Wheel batching | 193.9 | 114.8 | 17.2 | 6.9 | 168.1 | 0 | 497.3 | 0 | 0 |
| Diagram 20 | Map alignment | 195.9 | 135.4 | 18.3 | 8.0 | 162.7 | 0 | 496 | 0 | 0 |
| Diagram 100 | Original | 31919.2 | 31935.6 | 3318.0 | 1109.4 | 62.1 | 500 | 6 | 0 | 0 |
| Diagram 100 | Bed labels | 12116.7 | 13030.4 | 150.9 | 43.2 | 42.6 | 2633.3 | 22.7 | 6 | 0 |
| Diagram 100 | Overlays | 121.6 | 312.3 | 9.6 | 5.1 | 58.0 | 0 | 51.3 | 0 | 0 |
| Diagram 100 | Wheel batching | 825.2 | 947.0 | 43.6 | 58.4 | 74.5 | 600 | 79.3 | 6 | 2 |
| Diagram 100 | Map alignment | 173.7 | 319.8 | 19.4 | 31.5 | 94.6 | 333.3 | 120 | 6 | 0 |
| Map 20 | Original | 11559.6 | 11546.2 | 1322.7 | 195.5 | 93.5 | 1140 | 0 | 0 | 0 |
| Map 20 | Bed labels | 9470.3 | 9437.0 | 670.2 | 174.6 | 194.4 | 2736.7 | 0 | 0 | 0 |
| Map 20 | Overlays | 9022.5 | 8932.6 | 730.2 | 205.4 | 211.0 | 1838.3 | 0 | 0 | 6 |
| Map 20 | Wheel batching | 8462.3 | 8276.6 | 712.9 | 196.0 | 220.1 | 2945.3 | 0 | 0 | 0 |
| Map 20 | Map alignment | 674.7 | 490.6 | 40.8 | 11.9 | 105.8 | 136.3 | 119.3 | 0 | 6 |
| Aerial 20 | Original | 11364.2 | 11306.3 | 1336.0 | 199.4 | 96.4 | 1226 | 0 | 0 | 0 |
| Aerial 20 | Bed labels | 8692.3 | 8599.5 | 628.3 | 175.9 | 201.4 | 3682.3 | 24.7 | 5 | 4 |
| Aerial 20 | Overlays | 8600.1 | 8458.6 | 748.2 | 196.8 | 223.1 | 2887.3 | 0 | 0 | 0 |
| Aerial 20 | Wheel batching | 4919.1 | 4777.5 | 445.5 | 131.2 | 130.7 | 1554 | 0 | 0 | 12 |
| Aerial 20 | Map alignment | 1156.1 | 983.4 | 74.7 | 23.1 | 186.1 | 368.7 | 110 | 0 | 18 |

## Zoom in isolation

These supplemental Diagram probes run outside the timed wheel trials. Each direction sends six `lazyZoom` preview requests on successive animation frames, then asks draw.io to settle the scale. The columns show the largest frame interval in each window, plus the number of actual scale commits in the second window. The probe was added during the wheel-batching phase and included in dense replays. Each direction is one diagnostic sample.

In the final 20-bed probe, the six preview events required no validation. Settling required one validation per direction, with longest intervals of **124.9 ms in** and **111.2 ms out**. One preview window also saw a 69.5 ms interval. In the final dense zoom-in, draw.io committed during the preview window, which explains the validation and the 680.5 ms frame in that column. The original dense renderer never reached the requested scale inside the probe. A zero in its commit count means the zoom failed to settle.

For further zoom work, profile the single settled native graph validation with a visible accelerated window. Keep the overlay and input tests in place while separating text measurement, SVG redraw and planting-detail work.

| Through phase | Beds | Direction | Scale | Preview events | Preview max ms | Preview validations | Commits | Commit max ms | Commit validations | Total bed refreshes |
|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| Original | 100 | In | 0.5 → 0.5 | 6 | 5478.9 | 800 | 0 | 5736 | 300 | 1100 |
| Original | 100 | Out | 0.5 → 0.5 | 6 | 5354 | 800 | 0 | 5562.3 | 300 | 1100 |
| Bed labels | 100 | In | 0.5 → 0.5 | 6 | 743.1 | 0 | 0 | 854.1 | 0 | 0 |
| Bed labels | 100 | Out | 0.5 → 0.5 | 6 | 923.5 | 0 | 0 | 882 | 0 | 0 |
| Overlays | 100 | In | 0.5 → 0.6 | 6 | 27.9 | 0 | 1 | 805.4 | 1 | 0 |
| Overlays | 100 | Out | 0.6 → 0.5 | 6 | 20.8 | 0 | 1 | 993.1 | 1 | 0 |
| Wheel batching | 0 | In | 0.8 → 1 | 6 | 7.1 | 0 | 1 | 7 | 1 | 0 |
| Wheel batching | 0 | Out | 1 → 0.8 | 6 | 7 | 0 | 1 | 7 | 1 | 0 |
| Wheel batching | 20 | In | 0.8 → 1 | 6 | 13.9 | 0 | 1 | 138.9 | 1 | 0 |
| Wheel batching | 20 | Out | 1 → 0.8 | 6 | 69.4 | 0 | 1 | 111 | 1 | 0 |
| Wheel batching | 100 | In | 0.5 → 0.6 | 6 | 41.6 | 0 | 1 | 833.2 | 1 | 0 |
| Wheel batching | 100 | Out | 0.6 → 0.5 | 6 | 27.8 | 0 | 1 | 826.3 | 1 | 0 |
| Map alignment | 0 | In | 0.8 → 1 | 6 | 7 | 0 | 1 | 7 | 1 | 0 |
| Map alignment | 0 | Out | 1 → 0.8 | 6 | 7.1 | 0 | 1 | 7 | 1 | 0 |
| Map alignment | 20 | In | 0.8 → 1 | 6 | 13.9 | 0 | 1 | 124.9 | 1 | 0 |
| Map alignment | 20 | Out | 1 → 0.8 | 6 | 69.5 | 0 | 1 | 111.2 | 1 | 0 |
| Map alignment | 100 | In | 0.5 → 0.6 | 6 | 680.5 | 1 | 0 | 7 | 0 | 0 |
| Map alignment | 100 | Out | 0.6 → 0.5 | 6 | 20.8 | 0 | 1 | 652.7 | 1 | 0 |

## Reproduction and checks

Run from `drawio-desktop` with the project's dependencies installed. The first command runs the regular and dense cases sequentially in separate profiles. The second runs a short smoke test. Only use the full run for comparisons.

```powershell
node test/helpers/navigation-benchmark.cjs current
node test/helpers/navigation-benchmark.cjs smoke --smoke --skip-dense
```

Raw data is written to `.test-artifacts/navigation/<label>.json`, `<label>-dense.json` and per-scene zoom files. Use `--skip-dense` or `--dense-only` for a subset. In a dense-only run the label is used as given. To replay a local script snapshot, put the relevant garden plugin and `trellis-*.js` files, including `Garden_Beds.js`, in `.test-artifacts/navigation/<snapshot>-sources/` and set `NAV_SOURCES` to that snapshot name. Other files still come from the current checkout.

The harness rejects unexpected graph edits, changes of view, and changes in the selected cells, undo position, active file, user or collaboration generation. The latter guards were added during the investigation. The benchmark checks local editing state, with no live remote peer. The geographic and overlay integration tests separately exercise bearing changes, page switches, offline tiles, camera saves, previews, committed zoom, pinch, control visibility and unfinished edits. The geographic Electron bearing probes measured zero pixels of error in both sample positions. The tests cover representative anchors, with no continuous pixel measurement of every overlay.
