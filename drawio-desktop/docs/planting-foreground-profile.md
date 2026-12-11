# Foreground planting profiler <!-- NEW -->

This diagnostic runs the production Electron editor and complete plugin set in a disposable local project. It measures native planting rendering with the image cache disabled. It changes neither production rendering defaults nor user projects. <!-- NEW -->

## Current status <!-- NEW -->

The profiling harness is implemented and its automated checks pass. Final foreground captures are deferred at the user's request. No accepted profiling campaign or geometry/label/paint percentages are available yet. Development pilots are retained under `.test-artifacts/planting-foreground/pilot-*`; they are debugging evidence, not benchmark results. The last pilot reached native idle, hover and pan validation, then stalled during zoom and was stopped cooperatively. Cleanup confirmed zero owned child processes remained. <!-- CHANGE -->

The final implementation still needs a successful live pilot covering all interactions and actual diagnostic recording before the full five-fixture campaign can qualify. In particular, verify zoom completion, selection, both drag paths, label-edit completion, real trace markers and focus-loss recovery in a quiet foreground session. Use a fresh output directory: the implementation changed after the development pilots, so their source fingerprints cannot be resumed as the final revision. The CLI requires a successful pilot before starting the full campaign. <!-- NEW -->

The automated suite covers exclusive/recursive timing, renderer observer restoration, cancellation of suspended preparation, trace clipping and preview/commit partitioning, CPU self-time reduction, retained-sample validation, suspended-frame interruption, destroyed-window cleanup, execution-override rejection, ownership-file failure, shared process shutdown and source integrity. Run `node --test test/planting-foreground-profile.test.cjs test/planting-foreground-lifecycle.test.cjs test/electron-shutdown.test.cjs test/responsiveness-sources.test.cjs`. <!-- NEW -->

## Run and resume <!-- NEW -->

From `drawio-desktop`, run `node scripts/profile-planting-foreground.cjs --pilot` to qualify the instrumentation and real input path. Run `node scripts/profile-planting-foreground.cjs` for the pilot followed by the full campaign. An optional `--output=.test-artifacts/planting-foreground/<name>` chooses a new artifact directory. Resume with `--resume=.test-artifacts/planting-foreground/<name>`; include `--pilot` when resuming a pilot campaign. Source bytes, configuration, viewport and DPR must match. <!-- NEW -->

Leave the profiling window visible and focused. Focus loss discards the interrupted phase, releases held input, and waits up to five minutes without stealing focus. Return focus to continue. A focus pause, timeout, missing samples, changed source or failed cleanup cannot qualify as a successful capture. `active-fixture.json` records the exact owned child and its cooperative stop file; writing that file requests shutdown of that disposable process. <!-- NEW -->

The host must allow Electron to launch its ordinary renderer and GPU child processes. The profiler does not compensate for a restricted execution environment by disabling GPU acceleration, renderer sandboxing, frame pacing or background throttling. It records the graphics feature status, Electron/Chromium versions, processor, viewport and DPR. <!-- NEW -->

## Protocol <!-- NEW -->

The five fixtures are 25, 100 and 250 detailed groups, 250 mixed groups and 250 summary groups. They preserve the prior experiment's spacing, dimensions and circle budgets: 375, 600, 500, 250 and zero circles respectively. The normal current-season filter, module navigation, planting tiler and permission checks remain active. Labels, boundaries, controls, summaries, native states and artwork remain live. <!-- NEW -->

Each fixture runs an uninstrumented control, a diagnostic pass, then another uninstrumented control. Each pass contains idle, hover, pan, zoom, selection, planting drag, occupied-bed drag and annotation-label edit completion. The full campaign uses four warmups and 30 samples per interaction phase; idle is a separate ten-second observation. Controls provide 60 samples per interaction. Diagnostic latency stays separate so observer overhead is visible. A pilot uses two samples, no warmups and a 250 ms idle window. <!-- NEW -->

Input is delivered through Electron `sendInputEvent` and the native editor. Text entry and target preparation occur before the edit-completion sample. Middle-button panning and left-button dragging include eight animation-frame-paced preview moves and native mouse-up commit, with separate preview and commit timing and trace windows. Occupied-bed movement must carry every fixture planting without resizing it. Preparation, authenticated garden creation, reference-data initialization and the existing native save-and-release boundary are excluded from measured interaction windows. <!-- CHANGE -->

## Attribution and artifacts <!-- NEW -->

Diagnostic method observers partition nested elapsed time into geometry validation, plant labels, group titles, summary labels, other labels and drawing updates. Recursive/nested observers subtract child observer intervals, so their exclusive totals do not double-count one another. Observers are gated to marked samples and restored after each diagnostic phase. Installing them must leave XML, dirty state and Undo history unchanged. <!-- NEW -->

Chromium tracing separately records style, layout, prepaint, paint, raster, composition, JavaScript tasks and garbage collection. Engine intervals are clipped to the marked input windows and partitioned per thread. Threads run concurrently: their times must not be added into one wall-clock percentage. Method elapsed time can include synchronous browser work and must not be added to engine time. Renderer and main-process CPU profiles identify sampled self time, including idle and runtime work; those profiles span the phase and include gaps between samples. <!-- NEW -->

Every fixture JSON retains raw latency and complete animation-frame intervals, exclusive timers, counts, source hash, environment, rejected captures and trace metadata. Diagnostic phases also retain raw Chromium traces and renderer/main `.cpuprofile` files. Recorders stop before report parsing. `summary.json` keeps before/after controls separate and reports diagnostic overhead, frame distributions and preview/commit latency. Campaign provenance fingerprints source files and native configuration; accepted full campaigns retain verified source copies. A changed working checkout invalidates the campaign. <!-- CHANGE -->

## Interpretation and limits <!-- NEW -->

- Two animation frames provide an input-to-settled-frame proxy, not a hardware presentation timestamp. Input dispatch, IPC, application callbacks and frame scheduling contribute to it. <!-- NEW -->
- Observer overhead, CPU sampling and tracing can change diagnostic timing. Compare it with both controls; do not pool its latency samples with them. <!-- NEW -->
- A method's elapsed time is not pure CPU time. Geometry validation may call label rendering or force synchronous browser layout; nested application observers and browser traces answer different questions. <!-- NEW -->
- The complete application also performs permission validation, collaboration bookkeeping, controller traversal, reference validation and garbage collection. CPU profiles retain these costs rather than attributing them to circles or labels by elimination. <!-- NEW -->
- Only the visible region is painted although native states exist for the complete fixture. Summary controls and different group counts can have different visible artwork densities. <!-- NEW -->
- Native setup can be expensive and is excluded. Pilot-only setup CPU snapshots diagnose fixture construction and are not interaction benchmark results. <!-- NEW -->
- A source mismatch, focus interruption, missing geometry effect, cache activation, trace overflow or failed owned-process cleanup invalidates the affected evidence. <!-- NEW -->

## Implementation map <!-- NEW -->

`scripts/profile-planting-foreground.cjs` owns campaign configuration, source checks, child execution, checkpoints and aggregation. `test/helpers/planting-foreground-profile.cjs` owns focus, native input, recording and teardown. `planting-foreground-renderer.js` owns native fixture preparation and reversible method observers. `planting-foreground-metrics.cjs` owns exclusive accounting and trace/CPU reduction. The opt-in branch in `module-clusters-production-electron.cjs` reuses isolated production startup; `electron-shutdown.cjs` supplies exact-child ownership and bounded shutdown. Added and changed code is marked with end-of-line comments. <!-- NEW -->
