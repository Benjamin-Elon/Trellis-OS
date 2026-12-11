# Loading while minimized <!-- NEW -->

Explicit loading temporarily disables Electron background throttling for its editor window. Independent operations hold independent leases; waiting for user input releases that operation's lease, and the final running operation restores the window's original setting. Routine synchronization and autosave retain their existing policies. <!-- NEW -->

## Ownership and interfaces <!-- NEW -->

The native controller starts bootstrap ownership before page loading, validates the current main frame, and issues document-specific capabilities through the isolated preload. Navigation, failed loading, renderer loss, window destruction and approved shutdown retire ownership. The identity gate adopts bootstrap ownership even if installed before the renderer coordinator. <!-- NEW -->

`TrellisLoading.begin(kind, {owner, signal})` returns a handle with `ready`, `pauseForInput`, `resume`, `finish` and `ended`. Owners await activation before work; completion uses `finally`. DOM removal, explicit cancellation and abort signals also release ownership. Generation Cancel releases its lease before a late provider reply. `run` supplies the same lifecycle for a complete async operation. <!-- NEW -->

`yieldForProgress({signal})` allows two display frames while visible, with a 50 ms fallback. Native minimization/hiding switches an already queued wait to a task yield. It cancels losing timers and frames and rejects aborted waits. Native window state is authoritative because disabling throttling changes the browser's visibility reporting. Without a native bridge, bounded yielding still works subject to browser scheduling. <!-- NEW -->

`requireInput(owner, prompt)` and `clearInput(owner)` own generic attention notifications without exposing document data. A minimized pending prompt notifies once, including when minimization happens later. Retry, dismissal and replacement retire the notification. A stale notification cannot restore a different document or ended prompt. OS rejection leaves the in-app prompt intact. Existing operation deadlines remain unchanged. <!-- NEW -->

An older main process may remain alive while a renderer reload picks up newer source files. If `trellisLoading` has no registered handler, the preload reports unsupported scheduling and startup continues. Full-speed native scheduling becomes available after fully quitting and reopening Trellis. Invalid senders and retired capabilities still reject. <!-- NEW -->

For diagnostics, `await trellisLoading.request('state')` returns native visibility, running count and safe operation kind/age/waiting metadata; it contains no document contents or prompt values. <!-- NEW -->

## Loading audit <!-- NEW -->

| Area | Loading ownership and scheduling | <!-- NEW -->
| --- | --- | <!-- NEW -->
| Startup, authentication and profile | Bootstrap, credential/discovery reads, login submissions and profile preparation; pause at login, terms and required-profile input. | <!-- NEW -->
| Garden opening, creation and initial save | Existing opening owner covers checking, reading, validation, preparation and persistence. Existing required Settings and recovery transitions pause ownership. | <!-- NEW -->
| Project library | Paged and ordinary reads, location metadata, image hydration and admission reads own scoped work. | <!-- NEW -->
| Garden Settings and Year Planner | Settings preparation, city context, owner-workspace hydration and crop/method/growth-stage loading use scoped work. | <!-- NEW -->
| Scheduler | Loading shell, calculation boundaries, picker ranking, recomputation, task previews and reference compilation own scopes. Editor-transition decisions pause only the scheduler opening. | <!-- NEW -->
| Crop suitability queue | Task scheduling replaces idle callbacks. Each batch retains ownership through calculation and publication; adjacent batches overlap leases. | <!-- NEW -->
| City and crop generation | Lookup, preparation, generation and retry scopes attach to their panels and release on cancellation, invalidation and disposal. | <!-- NEW -->
| Feature views | Member hub, journal, profile, Events, Exchange, inventory actions, procurement and guide preparation use existing foreground operation boundaries. | <!-- NEW -->
| Project access and editing decisions | Access attempts release ownership on settlement; access errors, editor decisions and author-change prompts retain generic attention ownership. | <!-- NEW -->
| Deferred shapes and field worker | Palette batching owns its preparation lifetime; headless field preparation uses bounded yielding rather than awaiting frames. | <!-- NEW -->

Popup placement, viewport restoration, badge-paint diagnostics, splash image reveal, live garden previews and change-map visual animation retain animation frames: these callbacks do not resolve the audited loading promises. No collaboration protocol, persisted document schema or user preference was added. <!-- NEW -->

## Verification and limits <!-- NEW -->

Deterministic tests cover missing frames, hiding before/between frames, fallback cleanup, aborts, overlapping and paused operations, owner removal, late activation/disposal, native capability validation, failed notifications and stale clicks. Startup tests cover late coordinator installation and the missing-handler compatibility case from a reloaded renderer. <!-- NEW -->

The native fixture uses a disposable profile and actual Windows minimization, retains default background throttling, and runs the shipped preload and loading functions. It first demonstrates the legacy frame wait stalling, then asserts scheduler, garden stages, suitability batches and generation complete **before** restoring the window. It also checks unsupported-handler fallback and minimized bootstrap. The fixture uses the repository's software-rendering/unsandboxed test setup; production sandbox settings are unchanged. <!-- NEW -->

Passing checks during implementation: 594 feature tests; 50 focused opening/loading tests; 85 generation and scheduler tests plus two provider-cancellation regressions; coordinator/preload tests; and the managed scheduler regression with real quiet-save delays. Native checks are run separately from large DOM suites to avoid desktop/rendering contention. Detailed logs are in ignored `test-results/minimized-loading-*.log`. <!-- NEW -->

Known verification limits: the isolated connection-import test omits the current `TrellisConnections` dependency and still fails; its product flow was not rewritten. The full production smoke cannot launch its sandboxed renderer in this environment (Windows process exit `-1073741515`). With test-only software-rendering/no-sandbox launch flags, it passes startup, authentication and starter creation/save, then fails later when collaboration verification is canceled during refresh. That full smoke is not reported as passing. <!-- NEW -->

Full-speed loading temporarily increases renderer CPU/GPU use. It does not bound network, disk or synchronous computation time. An operation without an existing deadline can retain scheduling until it finishes, is canceled, or its document/window is retired. OS notification delivery is best effort; no new universal timeout or completion notification was introduced. <!-- NEW -->
