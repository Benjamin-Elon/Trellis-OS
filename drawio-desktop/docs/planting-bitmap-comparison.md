# Planting bitmap cache comparison <!-- NEW -->

Caching remains disabled by default. SVG remains the internal default format; PNG must be selected explicitly. The prototype changes circle artwork only. Labels, group titles, summaries, native geometry/shape objects, selection and drag targeting, circle budgets and LOD rules retain their existing behavior. <!-- NEW -->

The fresh comparison shows no consistent interaction-latency winner. PNG reduces embedder heap versus SVG by about 29–45% in the isolated memory probes, but renderer-private memory changes by approximately **+3%, −2%, and −10%** at 25, 100, and 250 detailed groups. PNG renderer-private memory remains about **28–43% above native**. Keep automatic caching off pending review; these observations support examining the memory tradeoff rather than assuming a responsiveness improvement. <!-- NEW -->

## Implementation <!-- NEW -->

The focused controller in `Planting_Group.js` reuses its validated native SVG artwork capture. PNG mode reserves estimated RGBA storage before allocating a canvas, decodes the snapshot, draws it onto a transparent canvas and encodes lossless PNG. The cache entry retains the PNG URI and existing metadata; the temporary source image, handlers and canvas backing store are released on success, failure or cancellation. Replacements become visible only after decoding and revision/context checks. <!-- NEW -->

Capture bounds already include diagram zoom. PNG bounds are snapped outward to physical pixels, then their CSS dimensions are multiplied by device-pixel ratio exactly once. PNG caches reset when display density changes. Zoom and appearance invalidation, one-group-per-frame scheduling, native shape restoration and preview ownership follow the existing SVG experiment. No scheduling optimization is included in this comparison. <!-- NEW -->

The existing 32 MiB encoded-URI budget remains. A separate 32 MiB estimate covers resident and reserved PNG pixels at four bytes per pixel. An individually oversized bitmap is proportionally downsampled to fit; existing entries are not globally resized. Admission evicts unpinned entries using the existing policy. If preview-held entries prevent admission, native artwork remains visible and the capture retries when previews release their holds. These estimates do not impose a renderer-process memory ceiling. <!-- NEW -->

~~~js
const cache = graph.__trellisPlantingGroup.imageCache; // NEW
cache.setFormat('png'); // NEW: 'svg' remains the internal default.
cache.setEnabled(true); // NEW
await cache.whenIdle(); // NEW
cache.snapshot(); // NEW: requested/effective density, dimensions, downsampling, bytes, coverage and eviction counters.
cache.setEnabled(false); // NEW: restore native rendering.
~~~

Changing format cancels pending work and resets caches without changing model data. All controller and integration changes use end-of-line `NEW`/`CHANGE` markers. The shared renderer harness accepts explicit native/SVG/PNG modes; the driver fingerprints every loaded script and both measurement helpers. <!-- NEW -->

Changed code and review locations: <!-- NEW -->

| File | Responsibility |
| --- | --- |
| [Planting_Group.js](../drawio/src/main/webapp/plugins/garden_planner_plugins/Planting_Group.js) | PNG capture/rasterization, reservations, format transitions, density invalidation, diagnostics and cleanup. |
| [Benchmark renderer](../test/helpers/planting-image-benchmark-renderer.js) | Explicit variants with unchanged shared fixtures and workloads. |
| [Benchmark driver](../test/helpers/planting-image-benchmark.cjs) | Six-run order, fingerprints, validated resume, isolated memory workers and verification entry point. |
| [Behavioral verifier](../test/helpers/planting-image-verification-renderer.js) | Both formats, decoded PNG pixels, pressure/downsampling, cancellation and native behavior. |
| [Format tests](../test/planting-image-cache-electron.test.cjs) | SVG/PNG at DPR 1 and 2. |
| [Resume regression](../test/planting-image-benchmark-resume.test.cjs) | Completed-run retention and incompatible/incomplete checkpoint rejection. |
| [Cache overview](planting-image-cache.md) | Current switches and reproduction commands; historical SVG results remain separate. |

## Validation <!-- NEW -->

The format verification runs separately for SVG/PNG at DPR 1 and 2, including fractional zoom and live label sizing. PNG appearance checks inspect decoded pixels instead of searching SVG text. Additional pressure checks cover proportional downsampling, reserved storage, pinned deferral/retry, eviction, canvas release and encoder failure. Both formats exercise existing clickthrough/modifiers/gaps/marquee/overlap/locked targeting, programmatic selection, native and bed previews, growth/theme changes, format cancellation, deletion/page changes, XML/Undo/Redo, clipboard and native exports. <!-- NEW -->

The resume regression verifies the six-arm order, retaining a complete fixture without remeasurement, rejecting changed source/order/sampling/fixture/renderer/DPR configuration without overwriting the checkpoint, and repeating a fixture with missing raw samples. The existing 127 planting/geometry/preview/growth/clickthrough regressions remain part of validation. <!-- NEW -->

All **132 targeted tests passed** (127 existing regressions plus four format/DPR cases and the resume regression). The extra DPR 1.25 runs also passed: 45 behavioral checks for SVG and 55 for PNG, including native PNG/PDF export-renderer checks. Screenshot differences remained within the existing native-comparison thresholds. These runs verify native export rendering rather than completion of an operating-system print job. <!-- NEW -->

The extra DPR 1.25 check exposed a verification-harness rounding assumption: Chromium's emulated DPR 1 was reported as `1.0000000149011612`. The later verification branch accepts a difference below `1e-6` and checks raster density against the actual browser value. Production source and all timing/memory measurement code remain unchanged. The [source provenance](../../output/planting-image-threeway-provenance.json) verifies that distinction and records both driver hashes; the [later verifier](../../output/planting-image-validated-verifier.cjs) is archived separately from the frozen measurement package. <!-- NEW -->

~~~powershell
node --test --test-concurrency=1 test/planting-image-cache-electron.test.cjs test/planting-image-benchmark-resume.test.cjs
~~~

## Measurement protocol <!-- NEW -->

Correctness changes precede the source freeze. The measured package archives all nine loaded application scripts and both timing helpers with SHA-256 fingerprints. Each of the nine fixtures (25/100/250 groups, detailed/mixed/summary) runs native → SVG → PNG → PNG → SVG → native, with 30 raw samples per phase per run, yielding 60 per variant/metric. Existing renderer settings, circle limits and workloads are retained. <!-- NEW -->

The fixture sizes contain 375/600/500 circles in detailed mode, 180/300/250 in mixed mode, and none in summary mode. Summary-only rows are controls: no image artwork is cached, so PNG-versus-SVG differences expose noise and renderer history; enabled-versus-native differences can also include controller overhead. No extra circle removal is used to improve timings. <!-- NEW -->

The hidden software-rendered Chromium host disables frame-rate limiting and background throttling. Frame intervals are comparative diagnostics on this machine, not a foreground production-shell or hardware-accelerated guarantee. Selection includes two animation frames. Dragging measures movement commits; real preview behavior is checked separately. Cold readiness includes asynchronous preparation while native drawing remains visible. `captureMs` includes decode waits; `rasterMs` records synchronous drawing/encoding work. <!-- NEW -->

Timing and memory probes run separately. Memory launches a fresh isolated Electron process for every format and detailed fixture, completes one interaction cycle, then requests GC and records precise V8 used heap, embedder heap, backing storage and renderer-process memory. This avoids carrying SVG image resources into a later PNG measurement. Each memory cell is one observation, not a statistical distribution or a long-session ceiling. <!-- NEW -->

A time-bound interruption after a large wall-clock jump preserved six complete fixtures. Resume retained those fixtures after validating configuration and restarted the incomplete 250-group detailed fixture in a fresh renderer profile. The [interrupted checkpoint](../../output/planting-image-threeway-interrupted.json) preserves its four partial runs; they are excluded from the final pooled results. The report records the profile boundary. Compare variants within each fixture; absolute times across profiles can also reflect renderer history. A temporary process-scoped sleep blocker was used during the resumed work. <!-- NEW -->

The frozen planting source SHA-256 is `d165b78d4bc9c3b3d6902979532e4cd9cdd840e1e755991fc3df839dcbf3e12d`. The [frozen package manifest](../../output/planting-image-png-frozen/manifest.json) also records all dependencies and validation coverage. Measurement uses Electron 38.7.0 / Chromium 140.0.7339.249 on the Intel Core i3-1115G4 machine at DPR 1.25. Correctness is additionally checked at DPR 1 and 2. <!-- NEW -->

Run from `drawio-desktop` with `ELECTRON_RUN_AS_NODE` unset; keep the timing and memory commands sequential: <!-- NEW -->

~~~powershell
& .\node_modules\electron\dist\electron.exe ../output/planting-image-png-frozen/test/helpers/planting-image-benchmark.cjs --mode=compare --samples=30 --output=../output/planting-image-threeway-comparison.json # NEW
& .\node_modules\electron\dist\electron.exe ../output/planting-image-png-frozen/test/helpers/planting-image-benchmark.cjs --mode=memory --counts=25,100,250 --kinds=detail --output=../output/planting-image-threeway-memory.json # NEW
node ../output/summarize-planting-threeway.cjs # NEW
~~~

<!-- BEGIN GENERATED THREEWAY RESULTS -->
## Recorded three-format results <!-- NEW -->

Values below are **native / SVG / PNG**, with 60 samples per variant and metric. Latency tables use pooled p95 milliseconds; raw p50/p95/max, per-run p95s and samples remain available in the linked artifacts. Results include the recorded resume boundary. <!-- NEW -->

| Groups | Contents | Circles | Drawing nodes N / S / P | States | Pan p95 | Zoom p95 | Selection p95 |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 25 | detail | 375 | 2082 / 1382 / 1382 | 403 | 155.0 / 128.1 / 143.8 | 163.0 / 198.9 / 182.0 | 177.6 / 195.4 / 196.3 |
| 25 | mixed | 180 | 1224 / 888 / 888 | 221 | 109.2 / 88.8 / 86.0 | 95.4 / 107.5 / 114.0 | 109.0 / 123.4 / 132.5 |
| 25 | summary | 0 | 432 / 432 / 432 | 53 | 39.5 / 39.3 / 38.2 | 39.2 / 44.1 / 38.4 | 52.9 / 55.6 / 52.0 |
| 100 | detail | 600 | 3807 / 2807 / 2807 | 703 | 337.9 / 278.2 / 308.9 | 339.2 / 348.3 / 373.7 | 341.7 / 361.7 / 336.4 |
| 100 | mixed | 300 | 2757 / 2257 / 2257 | 453 | 239.8 / 275.5 / 236.1 | 285.4 / 285.4 / 290.9 | 242.8 / 257.4 / 276.8 |
| 100 | summary | 0 | 1707 / 1707 / 1707 | 203 | 135.2 / 154.4 / 158.9 | 178.5 / 315.4 / 236.9 | 131.6 / 164.7 / 172.9 |
| 250 | detail | 500 | 4507 / 4007 / 4007 | 753 | 1548.4 / 544.3 / 2517.0 | 455.4 / 2262.4 / 2054.2 | 714.9 / 717.5 / 541.3 |
| 250 | mixed | 250 | 4382 / 4132 / 4132 | 628 | 499.5 / 773.3 / 804.5 | 479.3 / 466.2 / 832.6 | 457.4 / 781.1 / 696.9 |
| 250 | summary | 0 | 4257 / 4257 / 4257 | 503 | 436.0 / 451.4 / 450.3 | 386.8 / 387.3 / 442.3 | 459.6 / 425.7 / 443.9 |

### Preparation and coverage <!-- NEW -->

Cold readiness is a controller-cold interval, including two frames; browser asset caches may already be warm. Native artwork stays visible during preparation. All measured compatible detailed groups were cached; failures, evictions and downsampling counts are listed below rather than inferred from latency. <!-- NEW -->

| Groups | Contents | SVG ready s | PNG ready s | SVG / PNG encoded MiB | PNG pixel MiB | Cached S / P | Failures S / P | Evictions S / P | Downsampled S / P |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 25 | detail | 0.31–0.39 | 0.42–0.54 | 0.126 / 0.069–0.070 | 0.923 | 25 / 25 | 0 / 0 | 0 / 0 | 0 / 0 |
| 25 | mixed | 0.12–0.14 | 0.16–0.18 | 0.060 / 0.033 | 0.443 | 12 / 12 | 0 / 0 | 0 / 0 | 0 / 0 |
| 100 | detail | 1.52–1.57 | 1.63–2.06 | 0.218 / 0.254 | 1.373 | 100 / 100 | 0 / 0 | 0 / 0 | 0 / 0 |
| 100 | mixed | 0.69–0.79 | 0.69–0.80 | 0.109 / 0.127 | 0.687 | 50 / 50 | 0 / 0 | 0 / 0 | 0 / 0 |
| 250 | detail | 4.69–5.86 | 5.32–5.77 | 0.230 / 0.295 | 0.961 | 250 / 250 | 0 / 0 | 0 / 0 | 0 / 0 |
| 250 | mixed | 2.25–3.27 | 2.96–4.32 | 0.115 / 0.149 | 0.481 | 125 / 125 | 0 / 0 | 0 / 0 | 0 / 0 |

| Detailed groups | Capture/decode wall s SVG / PNG | Synchronous PNG raster s | Native restoration s SVG / PNG |
| ---: | ---: | ---: | ---: |
| 25 | 15.45–15.79 / 22.94–24.18 | 2.19–2.28 | 1.84–1.89 / 1.77–1.88 |
| 100 | 62.84–63.27 / 74.52–76.75 | 4.55–4.58 | 2.69–2.75 / 2.67–2.68 |
| 250 | 197.67–249.83 / 290.65–304.75 | 10.60–11.62 | 2.53–2.61 / 2.48–2.87 |

PNG requested density: 1.25; effective density: 1.25. Retained raster dimensions range from 48–129 pixels wide and 21–75 pixels high. The benchmark required no downsampling; separate pressure regressions exercised reduced density and native fallback. Preparation totals cover the whole run, including repeated rebuilds, and are not continuous UI stalls or CPU totals. <!-- NEW -->

### Secondary workloads <!-- NEW -->

| Groups | Contents | Combined navigation p95 | Synchronous validation p95 | Movement commit p95 | Metadata edit p95 |
| ---: | --- | ---: | ---: | ---: | ---: |
| 25 | detail | 162.3 / 204.8 / 246.2 | 142.3 / 155.6 / 197.5 | 166.2 / 189.5 / 276.6 | 188.4 / 198.7 / 197.6 |
| 25 | mixed | 98.7 / 140.6 / 152.5 | 84.3 / 112.8 / 118.9 | 148.0 / 114.3 / 121.8 | 119.2 / 113.8 / 124.3 |
| 25 | summary | 40.5 / 39.8 / 50.6 | 29.9 / 34.3 / 37.0 | 51.0 / 58.7 / 50.6 | 51.7 / 46.4 / 61.3 |
| 100 | detail | 313.3 / 474.3 / 440.5 | 262.4 / 382.4 / 336.1 | 442.1 / 759.5 / 1039.7 | 346.7 / 410.7 / 368.5 |
| 100 | mixed | 233.6 / 263.7 / 352.9 | 190.1 / 204.0 / 284.7 | 575.1 / 485.3 / 856.8 | 242.7 / 256.9 / 302.9 |
| 100 | summary | 138.3 / 169.0 / 170.2 | 108.4 / 128.0 / 128.8 | 258.3 / 295.3 / 461.9 | 159.7 / 187.8 / 165.3 |
| 250 | detail | 519.1 / 658.6 / 752.6 | 443.2 / 491.3 / 454.9 | 666.8 / 828.1 / 645.8 | 637.5 / 752.1 / 561.8 |
| 250 | mixed | 432.1 / 741.0 / 838.7 | 353.3 / 557.1 / 626.9 | 512.8 / 707.1 / 1352.5 | 480.6 / 682.5 / 740.6 |
| 250 | summary | 399.5 / 356.6 / 398.2 | 300.2 / 292.7 / 307.9 | 498.3 / 481.3 / 482.9 | 393.3 / 384.5 / 388.8 |

### Fresh-process memory observations <!-- NEW -->

MiB, **native / SVG / PNG**, after GC. Each cell is one isolated observation; process figures cover the renderer rather than the entire application. Backing storage is reported separately and should not be added blindly to other heap categories. <!-- NEW -->

| Groups | V8 used heap | Embedder heap | Backing storage | Renderer private | Renderer working set |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 25 | 7.90 / 8.53 / 8.69 | 8.80 / 11.49 / 8.12 | 4.51 / 4.51 / 4.73 | 87.48 / 108.47 / 112.21 | 152.79 / 156.58 / 177.19 |
| 100 | 10.06 / 10.66 / 10.61 | 16.36 / 23.87 / 15.38 | 4.51 / 4.51 / 4.93 | 146.51 / 215.12 / 210.15 | 207.92 / 286.82 / 281.71 |
| 250 | 10.42 / 11.06 / 11.17 | 19.44 / 35.55 / 19.66 | 4.51 / 4.75 / 4.72 | 180.59 / 273.26 / 245.82 | 247.71 / 326.73 / 302.19 |

### Screenshot checks <!-- NEW -->

| Format | DPR | Behavioral checks | Changed pixel fraction | Mean channel difference (0–255) |
| --- | ---: | ---: | ---: | ---: |
| SVG | 1 | 45 | 0.001014 | 0.018894 |
| SVG | 1.25 | 45 | 0.001005 | 0.021924 |
| SVG | 2 | 45 | 0.000760 | 0.012087 |
| PNG | 1 | 55 | 0.000000 | 0.002414 |
| PNG | 1.25 | 55 | 0.000204 | 0.006261 |
| PNG | 2 | 55 | 0.000116 | 0.002161 |

Artifacts: [raw timing](../../output/planting-image-threeway-comparison.json), [raw isolated memory](../../output/planting-image-threeway-memory.json), [validated summary](../../output/planting-image-threeway-summary.json), [all latency distributions CSV](../../output/planting-image-threeway-latency.csv), [source provenance](../../output/planting-image-threeway-provenance.json), [existing regression log](../../output/planting-bitmap-regressions.tap), [pre-freeze format/resume log](../../output/planting-bitmap-format-and-resume.tap), and [final format/resume log](../../output/planting-bitmap-format-and-resume-final.tap). <!-- NEW -->
<!-- END GENERATED THREEWAY RESULTS -->

## Tradeoffs and failure modes <!-- NEW -->

Both cache formats reduce drawing nodes identically: roughly 34%, 26%, and 11% for 25/100/250 detailed groups. Native state counts remain identical. PNG gives no additional main-diagram node reduction. Every compatible measured group was cached without failures, evictions or downsampling. <!-- NEW -->

Some pan workloads improve, but zoom and selection do not improve consistently. For example, at 100 detailed groups PNG pan p95 is 308.9 ms versus native 337.9 ms and SVG 278.2 ms; PNG zoom is 373.7 ms versus native 339.2 ms and SVG 348.3 ms. At 250 mixed groups PNG pan/zoom p95 reaches 804.5/832.6 ms versus native 499.5/479.3 ms. Large detailed runs also contain multi-second tail spikes. Summary-only controls show variation despite creating no cached images, so neither small differences nor isolated outliers establish a stable production benefit. All samples are retained. <!-- NEW -->

PNG usually adds preparation cost: detailed cold readiness is 0.42–0.54 s, 1.63–2.06 s and 5.32–5.77 s at 25/100/250 groups, compared with SVG's 0.31–0.39 s, 1.52–1.57 s and 4.69–5.86 s. The largest ranges overlap. Encoded cost varies: PNG URIs are smaller at the 25-group warm timing endpoints, larger at 100/250 groups, and larger in all three one-cycle memory probes. Those endpoints use different zoom/workload states. Memory and preparation outcomes therefore need separate review. <!-- NEW -->

PNG removes an SVG image document from each retained cache and may lower painting or document overhead, but adds decode/raster/encode work before activation. It uses resolution-dependent pixels, including transparent areas. Thin edges and harvest outlines can soften after downsampling or subsequent transforms; live labels stay individually rendered. Geometry validation, labels and model traversal remain unchanged. PNG and SVG produce the same main-diagram node reduction. <!-- NEW -->

Temporary SVG resources can still contribute browser memory even after JavaScript references are released. Pixel accounting cannot cover every browser allocation or duplicate decoded backing store. Native fallback preserves correctness under policy rejection, unsupported stacking, resource pressure or stale work. Large/overlapping labels and mixed child artwork retain the existing conservative native fallback. <!-- NEW -->

Renderer-process memory is narrower than the whole Electron process tree and graphics resources. Neither the logical pixel budget nor the renderer-only probe guarantees a total application memory ceiling. <!-- NEW -->

The fixtures repeat Radish artwork. Browser image sharing may affect memory observations; this comparison does not establish memory behavior for every mixture of unique appearances. The isolated host checks native model notifications and serialization, rather than exercising a real remote collaboration session or an operating-system print dialog. <!-- NEW -->

No default activation or performance threshold is assumed. Review complete timing, resource, coverage and visual results before choosing further work. <!-- NEW -->
