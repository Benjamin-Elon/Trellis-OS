# Experimental planting SVG/PNG artwork cache <!-- CHANGE -->

The PNG extension and fresh three-format comparison are documented in [planting bitmap comparison](planting-bitmap-comparison.md). The recorded results below remain the historical SVG-only experiment. <!-- NEW -->

The prototype is **disabled by default**. It changes only live rendering. Selection rules, planting data, native geometry states, labels, LOD preferences, circle budgets, and the fixed safety cap remain authoritative.

## Internal comparison switch

Given the active editor's graph:

~~~js
graph.__trellisPlantingGroup.imageCache.setFormat('png');  // NEW: Explicit bitmap experiment; internal default is 'svg'.
graph.__trellisPlantingGroup.imageCache.setEnabled(true);  // Enable for investigation.
graph.__trellisPlantingGroup.imageCache.setEnabled(false); // Restore native rendering.
graph.__trellisPlantingGroup.imageCache.snapshot();        // Inspect local counters.
await graph.__trellisPlantingGroup.imageCache.whenIdle();  // Wait for capture work.
~~~

This is an internal graph-local experiment, not a saved preference or supported external plugin API. Each new editor graph starts disabled. An explicitly enabled graph keeps that investigation mode across file/page changes, without saving it in the document or preferences.

## Rendering contract

Compatible inactive plantings display their native circle artwork through one mxImageShape containing a validated SVG or PNG image. The original shape objects and their geometry states remain available; their drawing nodes are detached from the active pane. Native text, controls, overlays, group frames and titles remain live. The renderer continues updating geometry and native labels while suppressing individual circle painting. <!-- CHANGE -->

Selecting a planting or one of its circles restores its native circle nodes synchronously. The existing deep-clickthrough code continues choosing real cells; the image has no pointer events and never becomes a model object. Ready images can temporarily represent selected plantings during native whole-planting and bed previews. Existing preview code still owns membership, model commits, label visibility and cancellation.

Forced artwork updates also invalidate a selected planting's dormant preview image. A later drag falls back to native artwork until a new valid image exists, rather than showing an old growth estimate or outline preference.

Capture clones native artwork rather than calling the export painter. That distinction preserves displayed growth estimates: the existing export painter intentionally uses the saved mature footprint. Captured theme colors are resolved to concrete values before image-policy validation.

A cache occupies the original first-circle drawing slot. Plantings with mixed child types, unsupported artwork, or overlapping circle/label bounds stay native because a single circle image could change interleaved stacking. HTML LOD summaries also stay native. Existing image-policy limits apply; an additional 32 MiB budget bounds serialized cache URIs, not total browser or retained-shape memory.

## Invalidation and cleanup

Native redraws and model changes invalidate affected groups. Pure planting translation reuses the image relative to the group's screen origin. Scale and rotation refresh scale-sensitive growth artwork; plant labels remain native during these transitions. The UI's darkModeChanged event invalidates resolved colors even when native artwork changes solely through CSS. Image replacement is scheduled one group at a time, and original drawing stays available until validation and decoding finish.

Revision and document-generation checks discard obsolete results. Decode failure, policy rejection or unsupported stacking leaves native artwork visible. File/page replacement, removed states, disabling and graph destruction release images and scheduled/decode work. Native SVG export can temporarily restore live drawing; clipboard/model encoding never includes cache metadata.

The controller is scoped inside the existing planting plugin and is disposed before the graph's existing growth/native cleanup. Instance hooks restore only themselves, preserving hooks installed by other plugins. Drill-down roots stay native. Late preview callbacks tolerate disposed images, and in-flight decode handlers/timeouts are canceled during teardown.

The internal failures counter counts rejected capture/decode attempts, including intentional compatibility fallback cases. It is separate from regression-test failures.

## Repeatable checks

Run from the drawio-desktop checkout:

~~~powershell
node --test test/planting-image-cache-electron.test.cjs
node --test test/deep-click-through.test.cjs test/planting-local-view.test.cjs test/planting-budget-gestures.test.cjs test/planting-group-lifecycle.test.cjs
~~~

The Chromium verification writes native/cached screenshots and an export preview under test-results. It checks selection and drag equivalence, live labels, cache fallback, growth, LOD, native SVG export, clipboard children, model notifications, XML, Undo/Redo, deletion and cleanup. Detached PNG/PDF export renderers are checked for the current local planting projection. These checks do not assert that printing a PDF through the operating system completes.

## Benchmark

Run the Electron helper directly, with ELECTRON_RUN_AS_NODE unset:

~~~powershell
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
& .\node_modules\electron\dist\electron.exe test/helpers/planting-image-benchmark.cjs --mode=compare --samples=30 --output=../output/planting-image-threeway-comparison.json # CHANGE
~~~

Options include --counts=25,100,250 and --kinds=detail,mixed,summary. The current default comparison uses all nine combinations and executes native/SVG/PNG/PNG/SVG/native. Each run begins with a cold cache, then measures continuous pan and zoom, selection, combined navigation, movement commits and metadata edits. Raw samples, p50/p95/max, cold preparation time, drawing-node counts, native-state counts, heap observations, and per-run capture/activation counters are saved to JSON. <!-- CHANGE -->

A baseline-only run uses --mode=baseline. --plugin-source=PATH can load a preserved native source snapshot without reverting the working checkout. Reports record the planting source SHA-256, Electron/Chromium versions and renderer configuration.

Completed runs are checkpointed with complete=false until the requested matrix finishes. If interrupted, add --resume=1 with the same output, samples, fixtures, runtime, renderer configuration, DPR and source fingerprints. Completed six-run fixtures with matching raw sample counts are retained; a partially measured fixture is repeated. Resuming uses a fresh isolated renderer profile and records that boundary in the report. <!-- CHANGE -->

These fixtures use the real planting plugin, growth controller, local view, settings and deep-clickthrough code, with an isolated mxGraph host that honors draw.io's per-cell HTML-label styles. They retain the default limits: 200 circles per planting and 1,000 total. The 25/100/250-group fixtures contain 375/600/500 detailed circles before mixed/summary choices.

The benchmark uses a hidden Chromium software renderer, with frame-rate limiting disabled. Its timings are comparative diagnostics for this machine, not a hardware-independent responsiveness guarantee or a complete production-shell benchmark. Selection-to-paint includes two animation frames. Movement measures native movement commits; gesture correctness is covered separately.

No fixed speedup threshold has been chosen. Review the measured improvements, regressions, cold work and memory before deciding whether to enable the prototype automatically.

For a separate short memory probe, use --mode=memory --counts=25,100,250 --kinds=detail --output=../output/planting-image-threeway-memory.json. The current driver launches a fresh Electron process for each native/SVG/PNG format and fixture, then requests V8 garbage collection and precise heap usage through the renderer's debugging interface, plus Electron renderer-process memory. It is separate from timing runs so the debugger/GC instrumentation does not distort those comparisons. The single-sample timing fields in this report are not responsiveness evidence. <!-- CHANGE -->


## Recorded benchmark results

The prototype remains disabled by default. All nine timing fixtures completed with native/cached/cached/native runs and 30 samples per run: 60 samples per mode for each metric below. Values are pooled p95 milliseconds, written as native / SVG; lower is better. These are isolated software-renderer measurements, not production-shell or hardware-accelerated guarantees.

| Groups | Contents | Circles | Drawing nodes native / SVG | Pan p95 | Zoom p95 | Selection p95 | SVG ready interval (s) |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 25 | detail | 375 | 2082 / 1382 | 166.7 / 124.9 | 159.3 / 1151.8 | 186.1 / 185.5 | 0.32 - 0.34 |
| 25 | mixed | 180 | 1224 / 888 | 727.5 / 78.4 | 91.8 / 109.0 | 100.4 / 130.5 | 0.13 - 0.13 |
| 25 | summary | 0 | 432 / 432 | 269.2 / 43.7 | 209.9 / 45.0 | 305.9 / 227.0 | 0.01 - 0.01 |
| 100 | detail | 600 | 3807 / 2807 | 435.5 / 294.7 | 415.8 / 330.5 | 392.3 / 392.8 | 1.63 - 1.63 |
| 100 | mixed | 300 | 2757 / 2257 | 251.8 / 223.2 | 258.4 / 260.2 | 258.4 / 283.4 | 0.54 - 0.68 |
| 100 | summary | 0 | 1707 / 1707 | 194.0 / 183.9 | 252.9 / 183.3 | 170.9 / 170.6 | 0.03 - 0.03 |
| 250 | detail | 500 | 4507 / 4007 | 587.7 / 546.9 | 595.8 / 481.1 | 595.8 / 645.0 | 4.17 - 6.11 |
| 250 | mixed | 250 | 4382 / 4132 | 481.0 / 536.0 | 504.5 / 573.1 | 547.9 / 536.2 | 2.03 - 2.69 |
| 250 | summary | 0 | 4257 / 4257 | 368.0 / 409.8 | 368.1 / 352.0 | 407.3 / 398.2 | 0.07 - 0.08 |

The ready interval includes enabling, completing background capture/decode work and two animation frames. Original native contents stay visible until replacements are ready; this interval is not a continuous UI freeze. Capture counters include asynchronous decode wall time, not just CPU time. Conservative scale invalidation and one-group-per-frame preparation generate considerable background work during repeated zoom cycles.

Drawing-node reductions are repeatable: about 34%, 26%, and 11% in the 25-, 100-, and 250-group detailed fixtures, with unchanged native state counts. Navigation gains vary by workload. The 100-group detailed fixture improved pan and zoom, while the 250-group mixed fixture regressed in both. Selection did not improve consistently, and movement commits were often slower. The summary-only control uses no image caches yet shows substantial timing swings; small differences and some large outliers therefore cannot be attributed confidently to caching.

### Separate memory probe

This validated-code probe uses one native and one SVG observation per detailed fixture, after explicit garbage collection. It is observational and includes the renderer's asset/cache history; it does not establish a per-image allocation limit or a long-session memory bound. MiB below are precise CDP heap byte counts divided by 1,048,576. Renderer private-memory changes use Electron's process metrics.

| Groups | V8 used heap MiB native / SVG | CDP embedder heap MiB native / SVG | Renderer private memory change |
| ---: | ---: | ---: | ---: |
| 25 | 7.90 / 8.54 | 8.79 / 11.29 | +20.8% |
| 100 | 10.61 / 10.77 | 16.17 / 23.96 | +13.4% |
| 250 | 11.22 / 11.53 | 19.93 / 35.64 | +49.6% |

The ordinary performance.memory counter was too coarse to expose these differences. Retaining native shapes plus independent SVG image documents has a measurable memory cost; the 250-group probe increased private renderer memory by about 50%. The 32 MiB serialized-URI budget does not bound decoded SVG or renderer memory.

### Validation, provenance and decision

All 128 targeted tests passed, including 42 checks in the new Chromium verification. Native/cached screenshot comparison changed about 0.10% of pixels, with mean channel difference 0.022 on a 0-255 scale. PNG/PDF renderer checks retain the expected circles and summaries without cache metadata.

Timing source SHA-256: `dce48f00aef33682393f6c1abc4775f35379acafc90161e4f05d890d12e2928d`. Validated source SHA-256: `81dc3388280a69b826cc32c99f748e5f188ae0cdd2861dc726dfe8c8dbfe49bf`. Both exact sources are archived with the output artifacts. The later dark-mode and dormant-growth freshness fixes are covered by final regression checks and the separate memory probe; the full timing matrix records the earlier frozen source. No timing results have been relabeled as measurements of a different source revision.

Unrelated Garden Settings loading scopes arrived in the shared file after validation and were preserved. The cache controller and all five image-cache integration lines were checked against the validated snapshot and remain identical. The source-provenance artifact records the workspace fingerprint separately from the measured and validated fingerprints.

The first six completed timing fixtures were retained after a time-bound interruption. The remaining three were measured in a fresh isolated renderer profile with the same frozen source and runtime settings; the report records that resumption. Compare modes within each fixture rather than treating absolute times across profiles as a scaling model.

Keep the prototype experimental. The node reduction and some warm-navigation gains justify further investigation, but inconsistent interaction latency, background rebuild work, memory growth and noisy no-image controls do not justify automatic activation or removing LOD. A next experiment should refine scale invalidation/batching and measure the full foreground production application before changing defaults.

Artifacts: [raw timing samples](../../output/planting-image-comparison.json), [aggregated results](../../output/planting-image-summary.json), [memory probe](../../output/planting-image-memory.json), [initial native baseline](../../output/planting-image-baseline.json), [measured source](../../output/planting-image-measured-source.js), [validated source](../../output/planting-image-validated-source.js), [source provenance](../../output/planting-image-source-provenance.json), and [test log](../../output/planting-image-tests.tap).
