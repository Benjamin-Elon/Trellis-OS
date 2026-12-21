# Local test suites

## Presentation stability

Default discovery runs ordinary files first, followed by the seven heavy files below, then native and runtime groups. Each heavy file runs serially in its own Node process so its file deadline cannot cancel another suite. The report retains the individual raw streams as `raw/heavy-<suite>.ndjson`. An explicit timeout or shard keeps the heavy group together under the caller's flags. Explicit paths still use the selected lane. <!-- NEW -->

The initial measurements used Node 22.20.0 and three serial, uninstrumented runs per file. The budget in `scripts/test-report-runner.mjs` is twice the median file duration rounded up to whole minutes, with a four-minute minimum. Review any increase against new serial runs with matching test names and outcomes. Never use instrumented runtimes to set limits. The scheduler and collaboration deadlines and the 220-second folded-neighbor limit remain independent. <!-- NEW -->

| Suite | File seconds across three samples | Median seconds | Budget minutes | Tests per sample |
|---|---|---:|---:|---:|
| Signed history store | 88.4 / 94.5 / 105.5 | 94.5 | 4 | 19 |
| Offline recovery | 88.4 / 98.6 / 90.7 | 90.7 | 4 | 3 |
| Companion layouts | 97.5 / 117.4 / 103.4 | 103.4 | 4 | 57 |
| Timeline timing | 110.6 / 91.6 / 113.2 | 110.6 | 4 | 59 |
| Managed scheduling | 209.5 / 217.5 / 239.1 | 217.5 | 8 | 15 |
| Module creation | 297.4 / 270.2 / 412.4 | 297.4 | 10 | 36 |
| Irrigation | 266.0 / 306.0 / 279.9 | 279.9 | 10 | 222 |

All 21 initial runs completed without cancellations or skips. Large host clock gaps affected the original timeline (300.6 / 690.6 / 546.8 seconds) and managed (724.9 / 468.1 / 435.0 seconds) series. The table uses three subsequent serial measurements for those two files, including the two qualification campaigns. The campaigns ran with provisional limits of 19 and 16 minutes respectively. The final limits exclude the interrupted series. The Visitor and BedOnly tests consistently received a task-board denial while expecting the planting denial first. Both failures are retained. Compare runs on a quiet host before interpreting wall-time changes as application improvements. <!-- NEW -->

To investigate one file, set `TRELLIS_TEST_PROFILE=1` for the diagnostic child only, then run `node --require ./test/helpers/presentation-resources.cjs --cpu-prof --cpu-prof-interval=10000 --cpu-prof-dir=.test-artifacts --test --test-concurrency=1 --test-reporter=tap test/trellis-session-history-store.test.mjs`. Substitute the target file. The worker reports CPU time, peak resident memory and event-loop delay. The existing fixture profiler records setup, scenario work including assertions, and teardown. Independently timed fixtures can overlap. The irrigation phase records cover two connector scenarios. A delay histogram cannot measure a synchronous block before its first tick. <!-- NEW -->

| Diagnostic worker | Peak MiB | CPU seconds | Max sampled delay, seconds | Setup / scenario / cleanup, seconds |
|---|---:|---:|---:|---:|
| Signed history store | 684 | 95.6 | 10.77 | 78.76 / 200.17 / 0.37 |
| Offline recovery | 795 | 64.8 | 13.43 | 76.44 / 55.59 / 0.09 |
| Companion layouts | 979 | 63.6 | 7.46 | 16.75 / 53.03 / 0.09 |
| Timeline timing | 723 | 140.9 | 12.02 | 186.75 / 206.64 / 0.37 |
| Managed scheduling | 1372 | 263.7 | 19.56 | 339.78 / 110.52 / 1.10 |
| Module creation | 1443 | 188.6 | 6.85 | 7.46 / 140.26 / 0.16 |
| Irrigation | 710 | 114.6 | 0.03 | 0.08 / 2.40 / 0.002 |

Graph validation and canonical task rendering remain substantial costs. Timeline profiles include repeated schedule-date and degree-day calculations. Irrigation samples frequently enter catalog normalization and sorting. The fixtures reuse immutable code while each test owns its runtime objects. The diagnostic companion run hit the five-second waiting limit for Redo during a pending bed search. Keep this separate from the fractional-centering fixture, which verifies both the 0.2 cm and 8.5 cm offsets. <!-- NEW -->

## Other test suites

Occupancy scheduling coverage is documented in [Occupancy scheduling](canvas-scheduling.md). Run `node --test --test-concurrency=1 test/scheduler-canvas.test.cjs` for shared browsing/editor behavior, native transactions/history handoffs, cancellation, permission revalidation, recovery and camera checks. Run `node --test test/scheduler-canvas-electron.test.cjs` separately for Chromium bounds, shared-axis/Today boundaries, scrolling, native text undo and inline controls at desktop, 760 px and 480 px widths in Parchment/Midnight, including browser zoom. Screenshots, DOM and measurements remain under `.test-artifacts/scheduler-canvas/<pid>/`. Both fixtures reuse the production scheduler and spacing renderer. <!-- CHANGE -->

Robustness regressions cover atomic native saves/backups, exact journal retry after uncertain acceptance, journal/message immutable publication, independent bounded shutdown, and resumable isolated outbox scans. See [Robustness boundaries](robustness-boundaries.md). Run `node --test --test-concurrency=1 test/trellis-sync-persistence.test.mjs test/trellis-native-file-writer.test.mjs test/trellis-publication-crash.test.mjs test/trellis-service-work.test.mjs test/trellis-activity-v3.test.mjs test/trellis-journal.test.mjs test/trellis-journal-coordinators.test.mjs test/trellis-journal-ui.test.cjs test/trellis-journal-stop-queue.test.mjs test/trellis-journal-diagnostics.test.cjs test/trellis-journal-outbox-budget.test.mjs test/trellis-member-hub-service.test.mjs test/trellis-close-renderer.test.cjs test/trellis-lifecycle.test.mjs` for focused failure-path coverage. Run `test/trellis-native-save-electron.test.cjs` and `test/trellis-lifecycle-electron.test.cjs` serially for disposable-profile native checks. Existing deadlines and native cleanup assertions remain required. <!-- CHANGE -->

Required-profile coverage uses the identity, identity-gate, personal-profile and profile-sync suites. `test/trellis-personal-profile-electron.test.cjs` also renders the real signup gate and settings editor at desktop and narrow sizes and 150% browser zoom, checks shared crop geometry and native pointer gestures, and retains screenshots under `.test-artifacts/profile-setup/<pid>/`. It checks that failed saves retain nickname and photo drafts. <!-- NEW -->

Document-reset coverage in the Users, renderer collaboration and close-renderer suites verifies that native root disposal skips roster authorization, membership review, attribution and edit publication while invalidating captured state. The `native garden close and reopen` case in `test/trellis-lifecycle-electron.test.cjs` persists two minimal one-administrator garden projects through the production library, reopens twice and switches projects in a disposable profile; it requires nine guarded clears, empty retired models and Undo history, unchanged saved files, and zero reset-related rejections or authored collaboration requests. It isolates lifecycle handling from the separate initial-Settings and module-creation workflows. Run that case serially with `node --test --test-concurrency=1 --test-name-pattern="native garden close and reopen" test/trellis-lifecycle-electron.test.cjs`. After editing native lifecycle source, use `node scripts/update-document-reset-runtime.mjs` to mirror only the two reset guards into the shipped bundles. <!-- NEW -->

Native roster-reset preparation explicitly joins project-license initialization and its accepted save before taking the clean baseline. The intermittent setup dirty state was traced to `trellis_project_license_json` and its attribution; no dirty flag is forced off. Preparation rejects unrelated mutations, and measured close/reopen cycles still allow no authored claims, saves or saved-file changes. Bounded diagnostics retain change types, attribute names, document generations and dirty-transition stacks under `.test-artifacts/document-reset-native/`, without document values or credentials. Verification requires three consecutive fresh-profile runs, serially, with separate reports and no automatic replacement of failures. <!-- NEW -->

The remaining-failures verification completed with 715 passing tests, zero failures and the same six opt-in skips in `.test-artifacts/remaining-failures-full.log`. Final native reports `.test-artifacts/remaining-failures-native-final-1.log` through `-3.log` record three consecutive passes with nine guarded clears and zero rejections/authored requests each. An earlier native failure is retained in `.test-artifacts/remaining-failures-native-1.log`: second-project creation exceeded its operation bound while the first project was already open. The fixture now creates both inputs before opening and migration, retaining all original operation/shutdown deadlines and cleanup assertions. Project-license metadata is verified as version 2 in the saved file before the measured baseline. <!-- NEW -->

Shutdown fixtures explicitly declare optional device-connection, invitation-exchange and field-renderer owners, plus the loading-window registry used by final-exit hooks. Parameterized cases verify successful, rejected and stalled service stops without relaxing transport independence, tray disposal or aggregate-error assertions. Renderer sharing tests assert delegation to the current Home, invitation inbox and identity connection UI; `test/trellis-onboarding-ui.test.cjs` exercises the real link controls with service doubles for pending invitations, approval focus, cancellation, clipboard fallback and identity loss. Manual invitation blocks and the retired approval textarea are not the current renderer contract. <!-- NEW -->

`npm test` discovers the top-level `test/*.test.cjs` and `test/*.test.mjs` files. Ordinary files use Node's normal parallel execution. The seven graph and catalog integration suites run serially next, followed by Electron files with file concurrency one, including the mixed splash-dialog, trellis-file-opening and trellis-identity-gate files that launch native windows despite their older names. Daemon integration, save stress, physical crash recovery and the large community directory integration file run last with file concurrency one. Lanes are awaited in order, and failures in one lane do not prevent later lanes from running. This gives crash workers and the directory performance assertions an isolated resource window while retaining their operation deadlines. <!-- CHANGE -->

Explicit Node paths, globs and filters are forwarded intact and run in a single serial lane. For example: `npm run test:plugins -- --test-name-pattern="spacing" ./test/regular-spacing-preview.test.cjs`. A filter without explicit paths applies to default discovery. Reports combine lane summaries without losing earlier failures, process errors, skipped tests or missing reporter output. <!-- CHANGE -->

Structured reports preserve native and transported Error messages, stacks and nested causes, including circular cause chains. Duration reports sort the measured times; integration tests verify the recorded values rather than assuming that a nominally quick fixture must remain faster under system load. <!-- CHANGE -->

Each Node lane retains its original reporter stream in `raw/<lane>.ndjson` under the chosen report directory. A malformed or missing stream records a lane reporting error, fails the run, and still allows later lanes to execute. Earlier test results remain in the combined report; an incomplete stream is never treated as passing evidence. <!-- CHANGE -->

`npm run test:full` enables all opt-in local tests and then runs Python seed tests, Android host JavaScript tests, Android JVM tests, the compiled native-engine ownership harness, and the production Home smoke. Use `npm run test:full -- --out-dir .test-artifacts/acceptance` to choose the report directory. Each suite has its own log and exit status; Node test counts are never combined with Python counts or native scenario counts. <!-- CHANGE -->

The full command requires Node dependencies, Python and its existing seed dependencies, the bundled Syncthing binary, an Android SDK and JDK, and the cached Gradle dependencies. `JAVA_HOME`, `ANDROID_HOME` and `PYTHON` may select local tools. JVM tests run offline against the existing project Gradle cache with tasks forced to execute; their build supplies the classes used by the ownership harness. No physical Android device or store deployment is involved. <!-- CHANGE -->

`summary.json` and `summary.md` record the independent suite results. `source-before.json` and `source-after.json` hash tracked and untracked implementation/configuration inputs, excluding generated dependencies, builds and results. Changed inputs invalidate an otherwise passing run and produce a nonzero exit. This detects concurrent editing but cannot prevent it or identify which version an individual test observed. <!-- CHANGE -->

Native tests use temporary profiles and owned child handles. Shutdown diagnostics include phase timestamps, process IDs, generation, kill acceptance and observed exit/close. A successful kill request alone is never a successful shutdown. Runtime cleanup attempts every service, retains profiles after an unconfirmed exit, and retries transient Windows deletion locks only after confirmed shutdown. Preserved profiles and their paths are evidence for investigation. <!-- CHANGE -->

Paired lifecycle checks wait for physical retirement after both Trash commands before requesting permanent deletion. A failed move may already have fenced the local project, so retry authorization checks the file's actual location. A successful retry must preserve the retained file and report it accurately; neither the purge guard nor the move journal's collision and fingerprint checks are relaxed. <!-- CHANGE -->

Serial lanes coordinate one invocation only; simultaneous test commands or other applications can still compete for native resources. A passing rerun does not establish the unique cause of an earlier intermittent failure. Tests keep their operation deadlines and failures; there are no new quarantines or skips. <!-- CHANGE -->

Scheduler summary and timeline visual helpers write generated captures beneath `.test-artifacts`, with a process-specific directory unless the caller supplies an output location. Generated screenshots should not overwrite tracked visual inputs during a source-stability check. <!-- CHANGE -->

Fixture setup follows current input contracts. Public community records contain a chosen city identifier and public place names; coordinates remain in the city catalog. Native catalog renderers initialize a new garden through `Garden_References` and the isolated production reference database service, then accept fixture definition changes before construction consumes them. Lightweight SQL model fixtures explicitly supply their captured catalog view; they do not add a production SQLite fallback. <!-- CHANGE -->

The receipt/history regression keeps mobile operation acknowledgments through Undo and Redo. An ancestry-only dependency may receive unrelated labels, layer children or field acknowledgment bookkeeping without invalidating an independent task command. Spatial commands still depend on ancestor geometry; restored objects and relevant linked dependencies retain strict checks. Current access policy is revalidated. An entry that changed the metadata object itself cannot use an ancestry exception to reverse its receipt ledger. Blocked entries warn, then recheck and retain a single skipped action on the second deliberate press. See [guarded session history](guarded-session-history.md) for retry behavior, diagnostics, coordinator evidence and the role-card regressions. <!-- CHANGE -->

The collaboration regression also covers a model-event batch with no net shared content change, such as an edit followed immediately by Undo or a viewport-only change. A supplied unchanged document succeeds without acquiring holds or writing journal records; a target-only claim with no selected object still fails. This prevents asynchronous claim rejection from undoing an already completed local command batch. <!-- CHANGE -->

Field previews render permitted garden content from a canonical, disposable graph, independent of local folds, city visibility and zoom. Task/team subtrees and denied content stay out of its model; connectors with denied endpoints are excluded. Rendering preserves field identities and releases the graph/host on failure. Generated light/dark colors are resolved to light colors before the existing passive-SVG validation; unsupported SVG content fails explicitly rather than publishing an “Image unavailable” placeholder. The package schema is unchanged. <!-- CHANGE -->

Crash-recovery sweeps report every discovered durable boundary as its own before/after subtest. A worker retains its thirty-second operation deadline; each boundary separately bounds the crash, retry, verification and profile restore. Cancellation stops the owned worker, and a failed boundary stops that sweep before another restore or retry. A worker watchdog firing is a failure even if a fault marker was already written. <!-- CHANGE -->

When other work must continue in the checkout, acceptance may run from an isolated source copy inside the workspace. Record the original input hashes, copied files and any shared installed dependencies or build caches. Apply repair patches to the checkout and test copy, then stop changing the test copy for the full run. Its before/after manifest must match; those results describe the recorded copy, not later concurrent edits to the original checkout. <!-- CHANGE -->

Native Settings checks run immediate and delayed city loading in independent profiles with the same per-run deadline. First-opening checks retain cold-then-warm creation in one profile, while injected failure/retry owns a separate profile and the same deadline. Neither split relaxes the native input, duplicate prevention, history, persistence or owned-resource cleanup assertions. <!-- CHANGE -->

Pending membership keeps the graph disabled even when a later native load or indexing callback requests editing. The garden loader owns pending presentation; membership restoration alone releases the access block, subject to the file's existing read-only state. <!-- CHANGE -->

Guided joining verifies the invited portable account before waiting for member-only editing availability. The provisional actor must still pass native policy, the protected account claim, coordinator readiness and the durable save before library registration. Ordinary editing receives no bootstrap exception. <!-- CHANGE -->

An automatic editing touch may still be awaiting validation when a successful save completes its generation. A clean completed editor retires that background status error. Explicit acquisition still rejects obsolete generations, and dirty or active editors still report acquisition failures. <!-- CHANGE -->

Phone progress commands record linked planting completion values and styles in the same native transaction as the task. The existing derived-presentation scope checks planting editor holds before applying the decoration; background reconciliation remains outside history. Undo restores authored styling without weakening dependency fingerprints or discarding durable phone receipts. <!-- CHANGE -->

Field previews flatten rich labels through the existing HTML-to-text converter in their isolated render graph. Live labels remain unchanged, and the passive SVG validator continues rejecting embedded HTML and active content. <!-- CHANGE -->

Field clock reconciliation updates history only for the exact progress or annotation clocks observed by an authorized local mutation. Incoming operations never use that path; unmatched remote clocks still invalidate a reversal. Native Undo selection does not refresh dashboard seen timestamps, and badge signatures stay outside native cells so their runtime cache cannot enter XML. <!-- CHANGE -->

The source audit includes required binary fixtures and branding assets. The root build directory holds tracked icon masters and packaging inputs; nested build directories remain generated outputs. Frozen validation copies must include those root build inputs before acceptance begins. <!-- CHANGE -->

A WeakMap owns runtime badge signatures independently of native cells. New cache values never enter XML, and older serialized properties remain unchanged through rendering and saving, including on read-only objects. The native regression exercises actual task commands and preserves authored custom data with the same field name. <!-- CHANGE -->

The bed/Dill fixture retires its disposable startup document through the real file lifecycle before opening the benchmark. Its ten-minute work deadline remains unchanged; cooperative shutdown and bounded failure-state capture have a separate cleanup budget. Forced exits and unconfirmed child retirement fail the check. <!-- CHANGE -->

The bed/Dill opening request is polled through its existing ninety-second readiness boundary. A renderer Promise that never settles cannot suppress failure-state diagnostics or defer owned cleanup until the global work deadline. <!-- CHANGE -->

Guided account claims use the existing native content-validation route even when the activity fast path is available. Actor synchronization and the protected claim precede member-editing readiness, and rejected claims retain the unsaved transition for retry. <!-- CHANGE -->

Private runtime submissions may retry only EXCHANGE_OFFLINE with submissionStatus not-submitted, preserving the captured operation and delivery IDs within the existing ninety-second bound. Uncertain or rejected operations are never retried by that fixture. Vault startup retains its existing operation bound and reports public readiness state after failure; unconfirmed cleanup remains a failure. <!-- CHANGE -->

Native backup readiness and detachment checks reuse the fixture's coalesced directory maintenance while observing accepted state. They do not run both devices' full maintenance and polling passes serially inside a fifteen-second observation. Convergence deadlines and backup, revocation, and retained-file assertions remain unchanged. <!-- CHANGE -->

The mocked automatic-backup takeover and departure scenario has an explicit three-minute test bound. An unresolved handoff fails that case instead of indefinitely blocking the later runtime and independent suites. <!-- CHANGE -->

Manual backup delivery waits for confirmed transport withdrawal within thirty seconds rather than assuming six delivery rounds complete the handoff. The authority, retained-file, and late-resume assertions still run after convergence. <!-- CHANGE -->

Native history fingerprints reuse the renderer's complete field-clock normalization. Equivalent JSON key order does not invent a dependency mismatch; changed accepted clock values still conflict. Signed collaboration object hashes retain their existing protocol representation. <!-- CHANGE -->

Guided joining owns an identity-proof token independently of background membership reads. Matching session updates preserve that token; logout, identity-generation changes, and document replacement cancel it permanently. The native join check still requires approval, durable account saving, one collaborator, and identity-based reopening. <!-- CHANGE -->

If native rollback removes the local account transition while shared policy still contains a pending invitation, retry reconstructs that transition under a fresh matching identity proof. An intact draft keeps its original account. Guided claims and their managed saves both carry the protected policy intent; native validation still checks the complete invitation change. The join fixture may use one explicit Retry action for pending coordinator acceptance within its existing deadline, while permission errors and repeated pending outcomes still fail. Set `TRELLIS_JOIN_DIAGNOSTICS=1` with `TRELLIS_JOIN_RETAIN_PROFILE=1` to retain exact claim/save evidence in disposable fixture profiles. <!-- CHANGE -->

Frozen validation includes ignored Cordova Gradle sources and the Android companion's separate installed Node dependencies. The source audit hashes the desktop npm configuration and the desktop, companion and narration lockfiles. Generated scheduler and planner screenshots use per-process artifact directories rather than rewriting source-tree PNGs. <!-- CHANGE -->

Mocked departure after reconnection waits up to thirty seconds for the existing request's acknowledgment. Offline successors remain ineligible and pending departures retain local files. Sharing-service handoff timing tests run in the serial runtime lane so ordinary test concurrency does not consume their protocol freshness windows. <!-- CHANGE -->

The join fixture updates only changed loopback addresses through Syncthing's [scoped device PATCH endpoint](https://docs.syncthing.net/rest/config.html). A race regression verifies that concurrent production folder updates and other device settings survive discovery. Cold native settings and managed saving/access readiness use the host's existing production-readiness wait, within the unchanged overall work deadline; short keyboard-feedback checks keep their own bound. <!-- CHANGE -->


## Project registry separation <!-- NEW -->

Run `node --test test/trellis-project-registry.test.mjs test/trellis-project-trash.test.mjs` for compact-index persistence, interrupted/concurrent updates, policy exclusion, per-project failures, and purge isolation. The focused Syncthing/library tests include cold index-only listing and display-only descriptors. `test/helpers/project-creation-diagnostic.mjs` is a manually invoked, bounded real-transport startup diagnostic using a disposable profile. It does not establish a production creation pass. See [phase-1 findings](project-data-separation-investigation.md) for current broader-suite and native-runtime limitations. <!-- NEW -->

## Live personal preferences <!-- CHANGE -->

Run `node --test test/trellis-live-preferences.test.cjs test/personal-preferences.test.cjs test/trellis-preload-document-requests.test.cjs test/trellis-identity-gate.test.cjs test/trellis-close-renderer.test.cjs test/trellis-startup-defaults.test.cjs test/trellis-settings.test.cjs` for explicit field policies, normalization, inactive-value preservation, ownership, coalescing, synchronous persistence suppression, stale optional loads, partial failure/Retry, unchanged forms and viewport, reset, ordinary gate opening and generic retired-document response isolation. <!-- CHANGE -->

Run `node --test test/trellis-live-preferences-electron.test.cjs` for the production main process, preload, shipped runtime and navigation guard in a disposable profile. The fixture exercises zero preference-driven navigation, login with saved width/libraries, pending-file resumption, blocked arbitrary renderer navigation, unfinished label editing, deferred layout, XML/Undo preservation, missing-library recovery, profile updates and live reset. It requires zero owned children before removing its exact temporary profile. Run `TRELLIS_IDENTITY_LOGIN_ELECTRON_TEST=1` with `test/trellis-identity-login-electron.test.cjs` for remembered restoration and logout across three real processes. These checks use no real identities or projects. <!-- CHANGE -->

For an explicitly scoped authentication/document run when investigating the separately failing account visual matrix, also set `TRELLIS_LOGIN_FUNCTIONAL_ONLY=1`. This skips only account-layout captures/assertions; the default run retains them and its failures must still be reported. <!-- NEW -->

## Focused runtime profiling <!-- NEW -->

`npm run test:exchange:profile` retains the existing four-file campaign. Add `-- --file trellis-exchange-preparation.test.mjs --test-name-pattern "^independent accepted garden stores prepare barter"` to measure one explicit file and its matching scenarios. The same Node selection runs in three uninstrumented samples and one CPU diagnostic; empty selections, failures and source changes cannot establish a passing comparison. These development subsets do not replace complete-suite validation. <!-- NEW -->

Generic top-level test files, including the unchanged history benchmark and irrigation cases, can use the same profiler. Exchange fixtures, native community workflows and the selected irrigation/history cases emit optional disjoint setup/scenario/cleanup phases. Each sample records host memory and processor availability; CPU idle samples are not storage-wait measurements. <!-- NEW -->

Managed scheduler fixtures own their secondary DOM and default native timers. Injected clocks retain caller ownership. Irrigation cleanup cancels actual Node timer handles as well as queued synthetic callbacks. Native fixture shutdown waits for real child closure even after an exit event; an unconfirmed close retains the control directory and remains a failure. `TRELLIS_TEST_PROFILE=1` additionally records parent-observed live-preferences renderer readiness and deadline lateness without changing work or shutdown deadlines. Renderer readiness and its final failure diagnostic share the existing two-second observation budget; unfinished main-frame loading does not enqueue JavaScript evaluations. <!-- NEW -->

The optional diagnostic for `object-details-electron.test.cjs`, selected with `--test-name-pattern "^extra-info dimensions survive manipulation with the real browser ResizeObserver$"`, emits `ELECTRON_STARTUP_PROFILE` metadata for process entry, module/app readiness and fresh renderer/graph setup. These native rendering fixture phases do not represent shipped production-main startup, and fresh renderer construction is not all shareable launch overhead. <!-- NEW -->
