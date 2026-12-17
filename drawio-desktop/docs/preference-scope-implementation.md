# Preference scope implementation

This implements the nine groups in [the audit](preference-scope-audit.md). There are no migrations, legacy preference reads, adoption prompts, or compatibility adapters. Existing authored data remains authoritative. Task board sizing and lane visibility are shared project settings. Existing personal layout records are ignored and left untouched. A missing shared value uses the standard default. Opening a document does not migrate its attributes. <!-- NEW -->

## Personal module layout

In Diagram, drag a top-level module by its header or move handle, or nudge the selection with the arrow keys. Your arrangement is private to this device, identity, document and page. **View options → Reset module layout** restores the project's positions on this page while preserving folding, selection and zoom. Ctrl+Z also reverses a reset.

The `module-layout` preference stores translations in diagram units by module ID. The graph view applies each translation at the module root, so children follow without changing their saved coordinates. An incoming resize or position change updates the base under the personal translation. Missing identities or document keys use session storage only. The initial layout comes from the project. No migration is needed.

Only translations of top-level modules qualify. Creation, deletion, resizing, reparenting, nested moves and independently moved content still use normal project permissions and history. Geographic placement is independent of Diagram layout.

## Ownership and state contracts

`js/trellis-personal-preferences.js` resolves portable identity independently of project membership. Local keys use the fresh `trellis.personal.v1:` namespace and separately address fields and subjects. Contextual keys contain the document, page, feature, and garden/board/module/cell identifiers. Identity-less roots have session-only identities; filenames and titles never identify preference owners. Captured owners and session generations reject stale saves. Native picker, managed-adoption and naming callbacks also check their captured owner before updating personal recent files. <!-- NEW -->

General preferences refresh on identity and matching storage changes. Navigation and layout use an opening snapshot: active windows remain independent, while another opening reads the latest deliberate saved fields. Storage failures preserve usable session views; strict Garden drafts retain failed fields for retry. Reset removes the current person's local preferences, including native spellcheck and garden-folder choices, without clearing credentials, recovery records, drafts, accepted content, or portable metadata. <!-- NEW -->

## Implemented groups

| Group | Implementation |
| --- | --- |
| F01 — Garden year | A local garden-view controller supplies Dashboard, Planner/Allocate entry points, planting creation, Quickstart, tasks, and links. It defaults to the calendar year. Visibility is a query; authored visibility is preserved. Planting creation captures its authored season. The existing `yearFilterChanged` payload is retained. |
| F02 — Task views | Full/Week mode, selected dates, lane paging, recurring-task expansion and search stay personal. The board stores lane visibility by mode, widths by lane, Full lane height and board height by week. Each card stores its own Full height, and task modules store their requested dimensions. Scheduled height comes from shared duration. Workflow, dates, assignments, ordering, breaks and working hours remain shared. Saves and clones use the complete unpaged Full arrangement. Visual exports use the current view. |
| F03 — Portable identity | Night mode, links, and authorship display use authenticated portable identity across projects and Home. Authorship itself remains shared. |
| F04 — Missing users | Planner disclosures, scheduler lifecycle filters, planting lanes, and irrigation categories now have explicit user scope. |
| F05 — Missing context | Planner state, remembered boards, irrigation compact views, Roadmap views, and local folds include document/page and feature subjects. Remembered selections are validated. Roadmap scales, structure side-length annotations, and display fields use the common owner/context controller with separate addresses, and its generic document fallback is removed. Pending gestures, repairs, and owner-bound forms are fenced on context changes. |
| F06 — Inherited settings | Inherited personal settings and native recent paths are user/device state. Plugins and operator/installation policy remain installation-owned. Native spellcheck and the projects folder use session-checked operations. Authenticated startup reconciles personal preferences in place. Optional resource failures cannot retain the login gate. The application shell/system language remain fixed; personal values stay stored and inactive. |
| F07 — Page aids | Grid, spacing, guides, tooltips, connection controls, and fold-control visibility are personal. Their actions no longer dirty the file, and serializers omit them. Paper dimensions, print scale, backgrounds, artwork, math, and document font requirements remain shared. |
| F08 — Units/drafts | One user/device display-unit choice defaults to Metric. Garden settings separate shared settings from staged personal bed/path defaults. Unit changes preserve physical quantities and unfinished input. Personal-only OK works without shared claims in read-only gardens. Both partial-save directions retain the failed section and retry only that section. Templates exclude personal creation defaults and units. Generated bed labels use read-only personal formatting; editable labels remain canonical and visual exports capture the presentation separately. |
| F09 — Task acknowledgements | Session-checked native operations read/advance document/page/board/year or unscheduled cutoffs in signed private synchronized identity metadata. Approved-device signatures are verified and cutoffs merge by maximum. Viewing captures its timestamp before persistence. A local pending journal survives failed writes and restart. No diagram rights or XML writes are involved. |

The native interface additions are `trellisIdentity.devicePreferences` and `trellisIdentity.taskReadState`, plus a read-only startup session snapshot and sanitized device-preference events. Ownership is derived from and checked against the authenticated main-process session. No preference registry or new shared domain schema was introduced. <!-- NEW -->

## Production synchronization

`scripts/update-preferences-runtime.mjs` synchronizes the inherited boundaries into `app.min.js` and `integrate.min.js` using source anchors. It checks anchors, parses the result, verifies that no concurrent edit arrived, and atomically replaces each bundle. Desktop-specific `ElectronApp.js` remains a separately loaded source file. The output cleanup also handles unopened compressed pages, removing retired preference attributes and page aids while preserving authored paper, dimensions, and schedules. It does not edit the source page or import any retired preference. <!-- NEW -->

## Validation

Focused native-mxGraph coverage verifies personal year/view changes, actual visual resizing, shared duration/date/order gestures, Undo restoration, read-only personal changes, export projection isolation, independently addressed fields, and page-aid serialization/dirty behavior. Garden dialog coverage verifies Cancel, exact conversions, read-only permission separation, and both partial-save/retry directions. Native identity-service coverage verifies paired-device cutoff merging, signatures, stale sessions, restart recovery, and local-only native preferences. <!-- NEW -->

Focused results are recorded separately; the counts below are suite totals, not a combined repository total. <!-- NEW -->

| Check | Result | Evidence |
| --- | --- | --- |
| Garden year and complete task controller with shipped mxGraph | 156 passed | `.cache/preferences-priority-final.tap` |
| Unopened compressed pages through the inherited serializer | 1 passed | `.cache/preferences-unopened-pages.tap` |
| Garden drafts, units, snapping and annotation fixtures | 102 passed | `.cache/preferences-garden-final.tap` |
| Bed controls and personal generated labels | 39 passed; native-model label/export acceptance also passed | `.cache/preferences-bed-labels.tap`, `.cache/preferences-controller-complete.tap` |
| Portable owners, inherited paths, irrigation, performance and view controls | 57 passed | `.cache/preferences-owners-complete.tap` |
| Complete Roadmap controller | 111 passed | `.cache/preferences-roadmap-complete.tap` |
| Module layout and native image-directory fixtures | 127 passed | `.cache/preferences-modules-fixtures.tap` |
| Native preference/read-state service and corrupt local storage | 6 passed plus 1 corrupt-storage check | `.cache/preferences-native-storage-final.tap`, `.cache/preferences-corrupt-native-verified.tap` |
| Owner-bound task drafts and stale asynchronous saves | 3 passed | `.cache/preferences-task-owner-drafts-final.tap` |
| Scheduler regression | 609 passed with 3 obsolete source/scope assertions; all 3 repaired assertions passed separately | `.cache/preferences-scheduler-final.tap`, `.cache/preferences-scheduler-obsolete-verified.tap` |
| Final identity/startup, repeated loading and preference recovery | 26 passed | `.cache/preferences-singleton-final.tap` |
| Delayed managed adoption and recent-file ownership | 2 passed | `.cache/preferences-recent-owner-fence-2.tap` |
| Native naming callbacks before commit and after file watching | 2 passed | `.cache/preferences-naming-owner-fence.tap` |
| Local-folder changes require the authenticated owner | 1 passed | `.cache/preferences-local-folder-session.tap` |
| Source and shipped bundle synchronization | Both bundles synchronized; browser-script parsing passed | `.cache/preferences-runtime-final.log`, `.cache/preferences-bundle-syntax.log` |

The final recorded acceptance run is `test-results/preference-acceptance-rnt8mC`: **195 controller/projection checks passed and 3 Garden draft checks passed**. The controller/projection implementation inputs stayed unchanged, but the repository-wide source manifest detected a concurrent edit to `test/trellis-garden-communities-runtime.test.mjs`. The workflow therefore correctly marks the snapshot invalidated; it is not a clean full-checkout certification. <!-- NEW -->

The repository regression workflow is recorded under `test-results/preference-scope-YzbzeY`, including source manifests and separate suite logs. Sources changed during the run as failures were repaired, and other workspace changes were present. This run cannot certify one stable final checkout; its results and the later focused repairs must be read separately. The initial full-run totals and native follow-up results are recorded below. <!-- NEW -->

## Repository regression outcome

The complete workflow finished with failures and **118 changed source inputs**. Its Node report records **4,769 passed and 511 failed** across the mixed-source run. Many failures occurred before the fixture dependency/scope repairs documented above; these historical totals must not be represented as a fresh post-fix pass or as 511 confirmed preference defects. The complete failure inventory is retained in `test-results/preference-scope-YzbzeY/node/latest.md` and the adjacent JSON/raw event reports. <!-- NEW -->

| Suite | Recorded result |
| --- | --- |
| Node | 4,769 passed, 511 failed; mixed sources and later focused repairs |
| Python | 127 tests, 1 error: Windows Credential Manager rejected the synthetic credential round trip with error 1312 |
| Android host | 3 passed |
| Android JVM | Build failed with `AccessDeniedException` in the Gradle transformed-JAR cache |
| Android native ownership | Java compilation could not resolve `TrellisSyncPlugin`; ownership assertions did not execute |
| Production Home | Renderer launch failed with GPU process exit `-1073741515`; owned child cleanup reported zero survivors |

The historical Node failures include missing isolated-fixture dependencies and obsolete shared-preference assertions (repaired in focused checks), the four reference-editor baseline failures, other allocation/community/narration/credential/workflow failures, native renderer/PDF failures, and the community-runtime file hitting the configured ten-minute limit. Unchanged unrelated workflows were not rewritten to hide these results. The four recipe/default-editor baseline cases remain separately identified in the original audit and reference UI logs. <!-- NEW -->

## Native UI follow-up

The dedicated follow-up ran serially after the full workflow with the updated dependencies. Settings and Year Planner passed; the latter exercises both local and managed projects. The task-card probe initially clicked outside its viewport after the renderer correctly laid out every lane. Its fixture now uses a board with the TODO lane visible, and the native click/toggle/refresh/drag regression passes. The object-details/export file exceeded the three-minute follow-up limit; native PDF printing remains unverified, with an earlier full-run probe reporting `Printing failed`. <!-- NEW -->

| Native check | Result | Evidence |
| --- | --- | --- |
| Settings layout, controls and hidden-field validation | Passed | `.cache/preferences-native-final.tap` |
| Year Plan navigation and Save in local and managed projects | Passed | `.cache/preferences-native-final.tap` |
| Task-card selection, toggling, refresh and dragging | Passed after fixture correction | `.cache/preferences-native-task-verified.tap` |
| Desktop export/printing | Follow-up timeout; initial full run reported printing failure | `.cache/preferences-native-final.tap`, full Node report |
| Production startup | Blocked by renderer/GPU launch failure | `test-results/preference-scope-YzbzeY/production-home.log` |

The final implementation-source hash inventory is `test-results/preference-final-sources.json`. Source syntax checks passed in native and browser script contexts, and the final `git diff --check` completed without errors. <!-- NEW -->

## Limits and failure modes

- Native production smoke previously failed before application initialization with a renderer/GPU launch failure (`-1073741515`). This does not verify production UI startup or PDF/image export rendering. The shipped model/controller checks verify the projection boundary independently. <!-- NEW -->
- Four existing optional recipe/default-editor fixtures fail on a missing button (`undefined.click`); they are the recorded reference-editor baseline. They are separate from the preference changes. Slow-run highlight-timer failures are also recorded separately when present. <!-- NEW -->
- The task presentation adapter snapshots the current model to cover native direct assignments. This favors correctness and reuse, but large documents can incur rendering/memory costs. Repeated unchanged badge refreshes reuse the existing cache. <!-- NEW -->
- Shared XML and local preferences are separate durable destinations. Section-specific success/error state is intentional; Cancel cannot roll back a section already saved. <!-- NEW -->
- Export checks cover the isolated rendering-model projection and canonical embedded XML. The inherited unopened-page save path is verified for both compressed and uncompressed output. Native visual output and operating-system interaction require the production smoke or dedicated native checks before they can be claimed as verified. <!-- NEW -->

## Live editor field policy <!-- NEW -->

The single `TrellisPreferences.applyEditorPreferences(ui, expectedOwner)` coordinator owns desired and successful values for each editor/identity generation. `editorPolicy` is the authoritative classification; unknown stored fields remain preserved and inactive. Rendering restoration is scoped to synchronous setter calls, with no persistence suppression held over asynchronous work. Reset publishes a preference event rather than pretending that the identity changed. Window-local controllers and unfinished forms retain their existing ownership boundaries. <!-- NEW -->

| Policy | Fields and behavior |
| --- | --- |
| Live presentation | Dark/system mode, contrast, exact formatting-panel width, compact layout, panel visibility, ruler visibility, grid colors, animations, recent colors, palettes and connection defaults. Existing setters batch layout at the retained canvas origin. |
| Optional resources | Custom libraries and fonts load independently, retain successful resources and saved failed choices, and fence delayed commits by owner/application generation. Failed fields expose Retry in the status area and User Preferences. |
| Future defaults | Paper format, native drawing/import defaults, new-object sketch style and edge length affect subsequent content/actions. They do not rewrite current authored dimensions, geometry or styles. |
| Operational/startup | Ordinary autosave flags/delay affect subsequent file scheduling without canceling in-flight writes or changing managed-project policy. Start-screen choices affect the next normal startup. |
| Fixed or inactive | Personal full `ui` shell and `language` stay stored and inactive; installation/operator shell, system language and plugin policy retain authority. Metadata and unknown personal fields do not apply. |

Layout callbacks stop when a new canvas interaction starts or ownership changes. A failed same-owner adapter retains its previous working value where available; new owners receive safe defaults instead of inheriting the previous person's presentation. Optional failures cannot retain the authentication/license gate. These protections do not fix creation timeouts or background XML costs. <!-- NEW -->
