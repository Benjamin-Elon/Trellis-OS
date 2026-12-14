# Full-renderer planting comparison: 1,000 plants <!-- CHANGE -->

The comparison runs the production Electron entry and complete plugin set against a disposable private project. It compares native circle drawing, SVG artwork caching and transparent PNG artwork caching. Production defaults remain unchanged; caches are enabled only inside their experimental process. <!-- CHANGE -->

## Protocol <!-- CHANGE -->

The single detailed fixture contains **250 planting groups with four native plant circles each**: exactly 1,000 plant-circle states and no summaries. The native tiler creates the geometry at the existing 30 cm spacing. Normal LOD rules, the current-season filter, circle limits and image budgets remain authoritative. Labels, titles, boundaries, controls and native geometry stay live. <!-- CHANGE -->

The scene fits the usable canvas with an **80 CSS-pixel gutter**, excluding the ordinary floating dashboard. Every action uses this fitted scale. Pan and drag movements alternate by 48 × 24 CSS pixels; wheel zoom moves out and back. Target preparation checks the existing native hit result and rejects obscured targets or resize controls. It never substitutes a selection policy or zooms closer to make an action work. All 1,000 circle bounds must remain inside the usable viewport after every sample. <!-- CHANGE -->

Qualification first exercises native → SVG → PNG in one disposable full-app session, using two uninstrumented and two diagnostic samples per action. It must verify native outcomes, actual traces and CPU profiles, all eligible groups cached after preparation, individually live labels, and cache switching with unchanged XML, dirty state, Undo history and model-event count. A failed qualification prevents scored runs. <!-- CHANGE -->

After qualification, freeze and verify the source revision. Launch a fresh disposable full-app process for each format in the fixed order **native → SVG → PNG**. Each format has one scored round, with four warmups and **30 uninstrumented samples per action**, plus ten seconds of idle observation. Actions are hover, pan, zoom, selection, planting drag, occupied-bed drag and annotation-label edit completion. Afterwards, collect four unscored diagnostic samples per action and two seconds of diagnostic idle. There are no repeated before/after control rounds. <!-- CHANGE -->

Measure cache preparation separately from scored latency, retaining capture, rasterization and activation work. Warm once before each action block; do not wait for cache rebuilding between its samples. Natural coverage changes from zoom, selection and preview ownership are recorded. A selected group can become native according to the existing controller; whole-group and occupied-bed previews retain existing cache behavior. <!-- CHANGE -->

## Run and resume <!-- CHANGE -->

From `drawio-desktop`, run `node scripts/profile-planting-foreground.cjs` for qualification followed by the three scored formats. Use `--output=.test-artifacts/planting-foreground/<name>` for a new named campaign. `--pilot` runs qualification only. Resume with `--resume=<same-directory>` and the same `--pilot` choice. Protocol version 2 rejects old three-pass/native-only checkpoints. <!-- CHANGE -->

Leave the profiling window visible and focused, with other tests and source edits paused. The harness preserves GPU rendering, sandboxing, frame pacing and background throttling. It rejects execution overrides, source changes, changed viewport/DPR, missing samples and incomplete cleanup. Focus loss during an action releases input, rejects that capture and pauses up to five minutes without stealing focus. Suspended renderer promises cannot complete a replacement capture. <!-- CHANGE -->

Each campaign records source/configuration hashes and actual renderer settings. Accepted scored campaigns retain verified source copies; execution uses the working checkout and fails closed if its bytes change. `active-fixture.json` identifies the exact owned child and cooperative stop file. Cleanup waits for confirmed process closure and never terminates an application by process name. <!-- CHANGE -->

## Measurements and artifacts <!-- CHANGE -->

Fixture JSON files preserve every raw sample, camera, coverage snapshot, drawing-node/state count, cache statistic, preparation cost and rejected capture. PNG metadata includes requested/effective density, raster dimensions, estimated decoded pixels, downsampling and evictions. Those cache estimates are not a total renderer-memory measurement. Qualification retains native/SVG/PNG overview screenshots and numerical pixel differences; visual inspection must account for expected raster antialiasing at the fitted scale. <!-- CHANGE -->

Diagnostic samples use nested exclusive timers for geometry validation, plant labels, group titles, summary/other labels and drawing updates. Chromium traces separately partition style, layout, prepaint, paint, raster, composition, JavaScript and garbage collection per thread. Preview and commit have separate windows. Native input, two animation frames and outcome checks provide settled-frame latency, not a hardware presentation timestamp. <!-- CHANGE -->

Recorders stop before trace parsing and report generation. Renderer CPU summaries and browser-engine totals are clipped to sample windows, excluding expensive coverage checks between samples. Main-process CPU profiles span the diagnostic phase and include orchestration and inter-sample gaps; raw profiles remain available for inspection. Method elapsed time overlaps browser work, and threads run concurrently: these totals must not be added into one wall-clock percentage. <!-- CHANGE -->

`summary.json` separates the scored latency/frame distributions from the short diagnostic attribution. Raw Chromium traces and renderer/main `.cpuprofile` files are retained. A trace-buffer overflow, missing markers or missing attribution cannot qualify. <!-- CHANGE -->

## Verification and interpretation <!-- CHANGE -->

Automated checks cover the new per-format sample protocol, rejection of old checkpoints, missing coverage, accidental instrumentation of scored samples, exclusive/recursive timing, clipped CPU/trace windows, observer restoration, cancellation, focus interruption, destroyed-window cleanup, trace overflow, ownership-file failure and source integrity. Run `node --test test/planting-foreground-profile.test.cjs test/planting-foreground-lifecycle.test.cjs test/electron-shutdown.test.cjs test/responsiveness-sources.test.cjs`. Existing SVG/PNG regressions run with `node --test test/planting-image-cache-electron.test.cjs`; they cover DPR 1/2, pixels, interaction, downsampling, cancellation, persistence, clipboard and exports. <!-- CHANGE -->

One scored round per format provides limited protection against order, thermal and machine-load effects. Thirty samples within one process do not measure between-run variability. The experiment can show differences at 1,000 plants, but does not identify a crossover point or justify automatic activation. Four circles per cached group also leave relatively little artwork over which to amortize each image. Geometry, live labels, application controllers and collaboration bookkeeping remain potential bottlenecks. Report cache preparation, quality reductions and missing coverage alongside responsiveness. <!-- CHANGE -->

Implementation lives in `scripts/profile-planting-foreground.cjs` and the `test/helpers/planting-foreground-*` modules. The production fixture supplies normal isolated startup and owned shutdown. Changes are marked with end-of-line comments. No public API, saved style or document-format change is required. <!-- CHANGE -->
