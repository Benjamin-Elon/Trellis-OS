# Trellis plugin audit verification and repairs

Status: 55 verified findings repaired; DATE-1 remains blocked by historical date-convention evidence. Final focused validation: 2257 passed, one original-snapshot-confirmed Quickstart wording failure; overlay/structure checks: 95/95. Full-suite failures and native verification gaps remain recorded below. <!-- NEW -->

Base revision: `db2b7a651f9f3b5e6f79638756d33bb7a75064e6`, including existing uncommitted changes. Pre-repair source/test snapshots and SHA-256 hashes are retained under `.test-artifacts/trellis-audit/baseline/`. Logs live under `.test-artifacts/trellis-audit/`. No existing changes may be reset. <!-- NEW -->

`pending` means the original audit diagnosis still requires reproduction. Only `verified` findings authorize production changes; final dispositions are `fixed`, `already fixed`, `not a defect`, or `blocked by missing evidence`. References below are original audit anchors; repair entries record current symbols and evidence. <!-- NEW -->

| ID | Priority | Original finding / source anchor | Required trigger and verification | Disposition |
|---|---|---|---|---|
| MAP-1 | P1 | Created_Change_Map: applyMapBatched | User edit between >300-cell batches; native mxGraphModel transaction/undo boundaries | fixed |
| MAP-2 | P2 | Created_Change_Map: clearMap | Disable while work is queued; drain frames/timers | fixed |
| MAP-3 | P2 | Created_Change_Map: scope transition / clearMap | Narrow scope then clear restores every marked cell | fixed |
| MAP-4 | P2 | Created_Change_Map: refreshHistoryRevisions | Resolve page requests in reverse order | fixed |
| MAP-5 | P2 | Created_Change_Map: original-style readers | Explicitly empty original style must survive apply/clear | fixed |
| PLAN-1 | P1 | Year_Planner:8228 replaces year before draft save | Reject deferred save; retain old year and dirty data | fixed |
| PLAN-2 | P1 | Year_Planner:7299 baseline uses newer live draft | Edit during deferred save; later edits stay dirty | fixed |
| PLAN-3 | P1 | Year_Planner: commitCurrent / requestClose unsafe save-close continuation | Edit or replace session during deferred draft/committed save; retained edits and active session survive | fixed |
| INV-1 | P2 | Trellis_Inventories:58 locks after loading await | Concurrent run and close before activation | fixed |
| INV-2 | P2 | Trellis_Inventories:130 stale graph snapshot after save | Graph-backed save, reopen, subsequent save | fixed |
| BUY-1 | P2 | Trellis_Procurement:96,190 clears newer drafts | Edit catalogue/starter stock during deferred save | fixed |
| RECIPE-1 | P2 | Garden_Task_Recipes:279 mutable delete target | Confirm A after selecting B | fixed |
| EVENT-1 | P2 | Trellis_Events:95 controls stay disabled after rejection | Pending → rejected → review → retain draft | fixed |
| STORE-1 | P2 | Trellis_Details_Comments:303 unguarded storage deletion | Storage removal throws; recovery and close remain coherent | fixed |
| STORE-2 | P2 | electron:198 backup filename collision | Two backups in same second preserve both originals | fixed |
| CSV-1 | P2 | Garden_Dashboard:645 formula-capable text export | Untrusted crop/module names in CSV | fixed |
| ASYNC-1 | P2 | Garden_Task_Manager:9156 stale delayed task event | Change root/page/actor before timer fires | fixed |
| ASYNC-2 | P2 | Modules_Standalone:1974 picker override survives cancel | Cancel image picker then insert unrelated image | fixed |
| ASYNC-3 | P2 | Planting_Group:3355 uncaught queued settings failure | Reject reference setup; visible error and no unhandled rejection | fixed |
| ASYNC-4 | P2 | Allocate_Planner:2780 uncaught request failure | Reject owner hydration in event handler | fixed |
| ASYNC-5 | P2 | Garden_Scheduler_Dialog:20508 caches released context | Release reference scope, reopen same garden/context key | fixed |
| GEO-1 | P2 | Planting_Group_Parenting_Controls:48 stale view geometry | Native move event before view validation | fixed |
| NAV-1 | P2 | Bed_Succession_Navigator:1668 nested occupancy omitted | Direct-child and sibling groups produce equivalent occupancy | fixed |
| NAV-2 | P2 | Bed_Succession_Navigator:806 style cache not invalidated | Native cached style after visibility toggle | fixed |
| NAV-3 | P2 | Bed_Succession_Navigator:1341 DOM ordering lost | Refresh/validate after bringing active planting forward | fixed |
| NAV-4 | P2 | Bed_Succession_Navigator:2688 old cluster cleanup overwrites new state | Merge/split clusters containing the same cells | fixed |
| DATE-1 | P2 | Navigator:1058 and Planner_Core:1845 inclusive scheduler end | Scheduler → persisted annual attributes → both readers; establish legacy convention | blocked by missing evidence |
| MENU-1 | P2 | Trellis_Context_Menu:43 shared dispatcher state | Two editors; repeat installation on one handler | fixed |
| LIFE-1 | P2 | Navigator:2428,2698 retired controls retained | Cluster retirement and actual editor disposal; count DOM/listeners | fixed |
| LIFE-2 | P2 | Task_Manager:9057,9163 global listeners | Real disposal; no callbacks on retired editor | fixed |
| LIFE-3 | P2 | Modules:4507 unreachable cluster cleanup | Real disposal and subscription counts | fixed |
| LIFE-4 | P2 | Planting_Group:12490 overlay subscriptions | Real disposal; distinguish existing controller cleanup | fixed |
| LIFE-5 | P2 | Vertex_Linking:2441 incomplete teardown | Year/preferences/history subscriptions and timers | fixed |
| LIFE-6 | P2 | Dashboard:2516 incomplete teardown | Resize/sharing/read/flash callbacks and timers | fixed |
| LIFE-7 | P2 | Deep_Click_Through:27 partial teardown | Refresh timer, resize listener and handles/callouts | fixed |
| LIFE-8 | P2 | Garden_Beds:1357 ineffective destroy listener | Drag listeners and queued refresh after real disposal | fixed |
| LIFE-9 | P2 | Scheduler_Dialog:20105,20144,19686 global bridges | Actual disposal; listener counts and cross-editor effects | fixed |
| LIFE-10 | P2 | Irrigation_Planner:7799,13784 missing host cleanup | Active mode, drag/history listeners and timers | fixed |
| LIFE-11 | P2 | Trellis_Users:5360,5713 incomplete unsubscribe | Identity and clipboard lifetime | fixed |
| LIFE-12 | P2 | Roadmap_Manager:1871 preferences cleanup | Actual graph/editor disposal, subscriber counts | fixed |
| LIFE-13 | P2 | Trellis_Syncthing:1691,2044,2060 incomplete cleanup | Collaboration interval and native status subscription | fixed |
| LIFE-14 | P2 | Trellis_API_Keys:134 ignored unsubscribe | Settings/editor lifecycle and native subscription counts | fixed |
| LIFE-15 | P2 | Object_Details:455 unreachable cleanup | Real host disposal closes editor and listeners | fixed |
| LIFE-16 | P2 | Quickstart:1447,1487 unreachable/partial cleanup | DOM/global listeners and timers after real disposal | fixed |
| LIFE-17 | P2 | References:6,533 contexts retained | Editor disposal releases SQL scopes and global listeners | fixed |
| A11Y-1 | P2 | Navigator:1308 etc. image-only controls | Keyboard reachability, activation and accessible names | fixed |
| A11Y-2 | P2 | Garden_Equipment:1687 custom modal | Focus entry/containment/return, dialog semantics | fixed |
| DOC-1 | P3 | Navigator:3 obsolete clustering description, unused helpers | Compare current spatial behavior/tests; prove no callers before removal | fixed |
| DOC-2 | P3 | Garden_Scale:5 obsolete inherited-unit description | Compare personal preference resolution and unused ancestor lookup | fixed |
| DOC-3 | P3 | Irrigation:4046 retired staged path tested | Map production command exports; move useful assertions before removal | fixed |
| CSV-2 | P3 | Procurement_Core:201 malformed post-quote CSV accepted | Quoted field followed by nonseparator; real multiline and duplicate-import tests | fixed |
| HOST-1 | P2 | Personal preferences:276,367,552 unreachable owner cleanup | Native destruction cancels Garden View and editor-application subscriptions/timers | fixed |
| HOST-2 | P2 | Local view:340,345,346 retained identity/preferences | Native destruction removes owner callback and subscription | fixed |
| HOST-3 | P2 | Edit context:318 retained callback and stale async commit | Native destruction during deferred preparation preserves serialized model | fixed |
| HOST-4 | P2 | Settings:18 unreachable performance unsubscribe | Native destruction calls actual unsubscribe once | fixed |
| DOC-4 | P3 | Module creation unit/native tests compare enumerable geometry defaults | Native clone has equal geometry and encoded XML but unequal JSON | fixed |

## Deferred potential risks

No speculative production changes: Navigator pairwise geometry cost; Tidy label matching; module picker stale-context callbacks; annual backward-GDD termination without a boundary; browser update request deadlines; invite-code entropy/verifier design; Allocate delayed opening; Roadmap custom-hit contract; Structures delayed opening; whole-unit allocation cost; malformed/extreme imported accounting and Planner dates; distributed recovery/security verification beyond the confirmed defects. <!-- NEW -->

## Verification and repair entries

Entries are appended after each focused check with commands, outcomes, failure evidence, current source references, compatibility decisions and remaining gaps. <!-- NEW -->

### Map transactions and history — MAP-1 through MAP-5

- Baseline: `node --test test/created-change-map-history.test.cjs`, 39 passed (`map-baseline.log`). Reproducers use the bundled native mxGraphModel, native undo edits, controlled debounce/frame queues and reversed bridge replies. MAP-1 through MAP-4 failed before their fixes (`map-repro.log`); fixture contract errors were corrected before attributing the failures to production. <!-- NEW -->
- Fix: synchronous per-batch transactions/flags; cancelled work invalidated before restoration; restore all marked cells and retire old scopes; reject stale page results/errors. Removed/replaced cell objects are skipped by queued batches. No persisted format changed. <!-- NEW -->
- MAP-5 was discovered during verification: generic string reads collapse an empty original style into absence. Separate reproduction failed after the other four fixes (`map-empty-repro.log`). Original-style reads now preserve empty strings; existing null-style sentinel remains supported. <!-- NEW -->
- Result: 44/44 passed (`map-fixed.log`). Native transaction depth is zero between frames; a user edit is independent and undoable/redoable. These checks exercise the shipped model implementation but not Electron pixels. <!-- NEW -->

### Annual planner verification — PLAN-1 and PLAN-2

- Baseline: `node --test test/year-planner-dom.test.cjs test/year-planner.test.cjs`, 229/229 passed (`planner-baseline.log`). Controlled repository promises reproduce premature year replacement and a later live draft incorrectly becoming the accepted baseline (`planner-repro.log`, `planner-baseline-repro.log`). <!-- NEW -->
- Current repair preserves synchronous repository callers, captures submitted year/snapshot, rejects stale acknowledgements, and serializes year navigation. Failed persistence or newer edits keep the old working year mounted. The result below records completed validation. <!-- NEW -->

### Verified repair results

- PLAN-1/2: 232/232 model/DOM tests passed (`planner-fixed.log`), including failed persistence, edits during save, retry and synchronous compatibility. This completes the initial verification gate; PLAN-3 below covers the additional close callers. <!-- NEW -->
- INV-1/2: both focused tests failed before changes (`inventory-repro.log`); 41/41 passed after (`inventory-fixed.log`). Graph-backed comparison snapshots now advance after acceptance; detached-provider tests remain green. <!-- NEW -->
- BUY-1: catalogue and starter reproducers failed independently (`procurement-repro.log`, `starter-repro.log`); 19/19 procurement core/UI tests passed (`procurement-fixed.log`). Immutable submissions and equality checks retain newer drafts. <!-- NEW -->
- RECIPE-1/EVENT-1: controlled selection and pending/rejected-outcome tests failed (`recipe-events-repro.log`); 19/19 methods/Events UI tests passed (`recipe-events-fixed.log`). Retired confirmations are inert; conflict review redraws without changing the retained draft baseline. <!-- NEW -->
- STORE-1/2 and CSV-1: 83 existing details/database/dashboard baseline tests passed; comment baseline is separately logged (`comments-baseline.log`). All three reproductions failed (`persistence-repro.log`); 108/108 passed after (`persistence-fixed.log`). Native database functions execute against real disposable files with a frozen clock. Backups use a UUID plus exclusive creation, and rollback uses only a backup created by this attempt. Comment discard reports storage removal failure without interrupting host cleanup; Dashboard uses the procurement formula-prefix rule without changing numeric values or adding a loading dependency. <!-- NEW -->
- MENU-1: 14/14 baseline menu/procurement checks; a two-editor test failed before repair (`menu-csv-repro.log`). Factory/UI/contributor state is now handler-specific, preserving install/register pairs and pre-install defaults. CSV-2: post-quote trailing text reproduced (`csv-quote-repro.log`); parser rejects it. Investigation established that multiline names are intentionally rejected by domain validation; tests now state that contract and check duplicate imports at catalogue save. Combined result 15/15 (`menu-csv-fixed.log`). <!-- NEW -->

### Async ownership — ASYNC-1 through ASYNC-5

- Five-file baseline: 498 passed (`async-baseline.log`). Independent failed cases cover page/root/actor/source replacement, cancelled image selection, rejected queued Settings setup and allocation-owner hydration, and a cached scheduler view whose reference scope was released. Reproducer logs: `async-task-picker-repro.log`, `picker-repro.log`, `async-context-repro.log`. <!-- NEW -->
- Task Manager revalidates the captured document/source; browser role images use the host image dialog callback instead of temporarily replacing graph insertion. Settings and Allocate catch failures at their owning event boundary. Scheduler cache reuse now invokes the reference scope guard. Native image picking remains supported. <!-- NEW -->
- Result: 506/506 async checks (`async-fixed.log`); two focused real-reference tests passed (`scheduler-scope-fixed.log`). The existing reference suite baseline passed 64/64 (`references-baseline.log`). No schema or dependency changed. <!-- NEW -->

### Native parenting and succession — GEO-1, NAV-1 through NAV-4, LIFE-1, A11Y-1

- Parenting baseline 4/4. A native move transaction reproduced stale view bounds (110 instead of 130) only after correcting a missing draw.io color hook in the fixture. Model geometry now owns ordinary vertex bounds during the transaction; relative geometry retains its existing view fallback. Native undo/redo passes, 5/5 (`parenting-repro.log`, `parenting-fixed.log`). A provisional diagnosis made with the incomplete fixture was reverted before this reproduction. <!-- NEW -->
- Navigator baseline 54/54. Native SVG/model tests independently failed for nested occupancy, cached visibility styles, selected-object stacking after validation, cluster replacement and retained controls, actual destruction, and keyboard activation. Logs: `navigator-native-repro.log`, `navigator-cluster-repro.log`, `navigator-cleanup-repro.log`. <!-- NEW -->
- Repairs use common model coordinates, style-cache invalidation, a post-validation DOM-order projection, retirement before replacement, owned listener removal, cancellation and graph destruction. Image controls retain their existing names and gain keyboard semantics. Authored geometry, child ordering and saved styles remain unchanged. 61/61 passed (`navigator-fixed.log`); a subsequent parent-switch test passed without further production changes (`navigator-parent-repro.log`). Documentation/cleanup integration now passes 93/93 (`docs-native-fixed.log`). <!-- NEW -->

### Lifecycle and accessible Equipment — LIFE-2 through LIFE-17, A11Y-2

- Seven-plugin baseline 412/412 (`lifecycle-baseline.log`). Each native graph-destruction reproducer failed before its respective repair (`lifecycle-native-repro.log`, `lifecycle-more-repro.log`). Measurements count actual window/document registrations, preference subscriptions and native identity unsubscriptions, with shared host owners initialized before measuring plugin ownership. Native mxGraph.destroy does not emit mxWindow's DESTROY event. <!-- NEW -->
- Modules, Planting Group, Vertex Linking, Deep Click-Through, Beds, Task Manager, Scheduler and Users now release their reported resources at graph destruction. Existing Dashboard and Roadmap disposer lists now include their missing resources. Quickstart invokes its existing disposer and removes static DOM handlers. API Keys supports both native graph and UI destroyFunctions boundaries. Idempotent disposal preserves existing document-switch handling; no synthetic global destroy event was introduced. <!-- NEW -->
- Syncthing reproduces two retained native subscriptions and a live collaboration timer. Destruction now unsubscribes, cancels ticks/background saving, removes owner listeners and blocks already queued ticks (`remaining-lifecycle-repro.log`). References releases captured scopes and refuses new scopes after actual destruction (`references-disposal-fixed.log`); release retains the existing context diagnostic. <!-- NEW -->
- Object Details separately reproduced an unflushed draft and mounted editor after native destruction (`details-disposal-repro.log`). Its existing flush/remove/dispose function now runs before the graph is destroyed. <!-- NEW -->
- Equipment independently lacked dialog semantics and keyboard containment (`equipment-focus-repro.log`). Focus now enters the modal, cycles across enabled visible controls, respects nested host dialogs, supports Escape through the existing dirty-draft decision, and returns to its opener. No editor or persistence contract changed. <!-- NEW -->
- Results: 13/13 native disposal checks, including document listeners and active Irrigation mode (`lifecycle-document-active.log`); 123/123 details/dashboard/linking/native integration (`lifecycle-integration.log`); 186/186 Syncthing/Equipment (`remaining-lifecycle-fixed.log`); focused References disposal passed. The larger Task/Users/Quickstart/API/Scheduler/Irrigation integration passed 840/841 (`lifecycle-final-integration.log`). The remaining Quickstart assertion about a submitted request remaining pending was present before these lifecycle changes. Two fixture errors caused by newly extracted cleanup dependencies were corrected, not classified as product defects. <!-- NEW -->
- Limits: these native-model/SVG tests do not establish Chromium focus painting. Full-suite native lanes and applicable opt-in checks are recorded separately below. Shared host preference, local-view, edit-context and Settings resources were isolated from plugin-specific counts and then independently reproduced and repaired as HOST-1 through HOST-4 below. <!-- NEW -->

### Compatibility gate — DATE-1

- Confirmed inconsistency: annual scheduler results label harvestEnd as exclusive; persisted annual harvest_end stores that date. Navigator compares endpoints inclusively and Planner distributes inclusive dates. `planting-scheduler-reliability` already asserts the exclusive result contract. Current persistence omits harvestEndSemantics, and equivalent unmarked values can also be authored/imported as inclusive dates. <!-- NEW -->
- Disposition: blocked by missing evidence for unmarked historical records. A safe global normalization requires either reliable provenance identifying each historical convention or an explicitly approved new persisted convention marker for future saves. This plan prohibits public format changes and automatic historical subtraction. No dates were changed. Potential user impact remains a one-day occupancy/yield discrepancy at an annual boundary. <!-- NEW -->

### Documentation and retired internals — DOC-1 through DOC-3

- Navigator's header now describes spatial clustering and separate temporal occupancy. Repository-wide identifier searches found no callers or test hooks for five removed private helpers. Three private overlap constants had no reads. Active occupancy, selection and undo-support paths remain. <!-- NEW -->
- Garden Scale uses personal display units; removed only the unused local ancestor lookup. Its exposed ancestor helper remains available to tests/compatibility callers. Relevant native overlay/structure baseline and final tests pass. <!-- NEW -->
- Irrigation commitStagedPath had one private test-hook caller and recursive self-calls, with no production caller. Before removal, the replacement active-pipe lifecycle test passed, verifying restyling and retention of details/comments (`irrigation-active-coverage.log`). Removed that retired function, its two private-only helpers and unused style constant; stagePath and commitBedTemplate retain production callers and were preserved. Original irrigation baseline 220/220 (`irrigation-baseline.log`). <!-- NEW -->

### Current repair coordinates

References below are refreshed against the final working content at the base revision above. The full original bytes are in the baseline directory; the digest identifies current content independently of unrelated Git changes. <!-- NEW -->

| Finding | Current file:line | Current SHA-256 prefix |
|---|---|---|
| MAP-1, MAP-2, MAP-3, MAP-5 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Created_Change_Map.js:1381` | `b62a823b27a00698` |
| MAP-4 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Created_Change_Map.js:2313` | `b62a823b27a00698` |
| PLAN-1, PLAN-2, PLAN-3 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Year_Planner.js:7303` | `fab07a0ea6c42c33` |
| INV-1, INV-2 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Inventories.js:134` | `3bc7b0f1470ca100` |
| BUY-1 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Procurement.js:96` | `e63daf7d1c3d3e50` |
| RECIPE-1 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Task_Recipes.js:134` | `2f9ce75112e14f9c` |
| EVENT-1 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Events.js:219` | `64b4ac83abb3d188` |
| STORE-1 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Details_Comments.js:303` | `5046a619ee083d60` |
| CSV-1 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Dashboard.js:645` | `da288dc84d39bae5` |
| ASYNC-1, LIFE-2 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Task_Manager.js:1877` | `9aad575d69114fc3` |
| ASYNC-2, LIFE-3 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Modules_Standalone.js:4` | `30874fd7ed5eaa1e` |
| ASYNC-3, LIFE-4 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Planting_Group.js:122` | `a672d12f140e54d9` |
| ASYNC-4 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Allocate_Planner.js:2786` | `6f99cfff6dad1e82` |
| ASYNC-5, LIFE-9 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Scheduler_Dialog.js:171` | `729439617ae104f7` |
| GEO-1 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Planting_Group_Parenting_Controls.js:47` | `a7b8afb29d58aa82` |
| NAV-1..4, LIFE-1, A11Y-1, DOC-1 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Bed_Succession_Navigator.js:2877` | `421a076d32aba031` |
| MENU-1 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Context_Menu.js:13` | `c7a3efb0edbf2834` |
| LIFE-5 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Vertex_Linking_Standalone.js:1582` | `0de173ce9be3d4e6` |
| LIFE-6 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Dashboard.js:2518` | `da288dc84d39bae5` |
| LIFE-7 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Deep_Click_Through.js:26` | `f17c0f897fafa1a3` |
| LIFE-8 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Beds.js:1359` | `7eb0ff73d9c89fef` |
| LIFE-10, DOC-3 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Irrigation_Planner.js:13710` | `02eb404941807ef5` |
| LIFE-11 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Users.js:13` | `d6f2b00af0a9bf58` |
| LIFE-12 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Roadmap_Manager.js:1871` | `1d29a8e5b06d6580` |
| LIFE-13 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Syncthing.js:12` | `398391e13a8d11a9` |
| LIFE-14 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_API_Keys.js:134` | `0eecaae0ddab5f46` |
| LIFE-15 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Object_Details.js:455` | `e1bfe758b34fff60` |
| LIFE-16 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Quickstart.js:1447` | `98a7e04236f32587` |
| LIFE-17 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_References.js:6` | `7e9db6ba5ad0a1db` |
| A11Y-2 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Equipment.js:1689` | `f69cf00f7befb493` |
| DOC-2 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Scale.js:105` | `0c1917b7b90e332f` |
| CSV-2 | `drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Procurement_Core.js:198` | `74401aa781d5fcea` |
| STORE-2 | `src/main/electron.js:219` | `90b3ed4d0cde7285` |

### Git introduction chronology

Earliest addition reached with `git log --follow --diff-filter=A`, ordered by commit time. This establishes the historical tie-break order separately from risk priority. <!-- NEW -->

| Plugin | Introduced | Commit |
|---|---|---|
| Bed_Succession_Navigator.js | 2025-12-26 | `17f5599` |
| Created_Change_Map.js | 2025-12-26 | `17f5599` |
| Garden_Scheduler_Dialog.js | 2025-12-26 | `17f5599` |
| Garden_Task_Manager.js | 2025-12-26 | `17f5599` |
| Modules_Standalone.js | 2025-12-26 | `17f5599` |
| Planting_Group.js | 2025-12-26 | `17f5599` |
| Planting_Group_Parenting_Controls.js | 2025-12-26 | `17f5599` |
| Vertex_Linking_Standalone.js | 2025-12-26 | `17f5599` |
| Garden_Dashboard.js | 2026-01-11 | `8b5e727` |
| Year_Planner.js | 2026-01-25 | `5e45bd0` |
| Garden_Scale.js | 2026-02-13 | `f14bd7e` |
| Deep_Click_Through.js | 2026-06-16 | `55b7af8` |
| Trellis_Context_Menu.js | 2026-06-16 | `9e407fe` |
| Garden_Beds.js | 2026-06-16 | `1fd2362` |
| Garden_Equipment.js | 2026-06-22 | `4f5353f` |
| Garden_Irrigation_Planner.js | 2026-07-02 | `8c8b610` |
| Trellis_Users.js | 2026-07-19 | `bc6ded2` |
| Allocate_Planner.js | 2026-08-10 | `ee39de5` |
| Garden_Roadmap_Manager.js | 2026-09-06 | `6c99449` |
| Trellis_Syncthing.js | 2026-10-11 | `3204c2a` |
| Trellis_API_Keys.js | 2026-10-18 | `6d0771b` |
| Trellis_Details_Comments.js | 2026-10-18 | `6d0771b` |
| Trellis_Object_Details.js | 2026-10-18 | `6d0771b` |
| Garden_Quickstart.js | 2026-10-23 | `50b8165` |
| Garden_References.js | 2026-10-23 | `50b8165` |
| Trellis_Inventories.js | 2026-11-02 | `6ef5848` |
| Garden_Task_Recipes.js | 2026-11-23 | `678509f` |
| Trellis_Events.js | 2026-12-02 | `db2b7a6` |
| Trellis_Procurement.js | 2026-12-02 | `db2b7a6` |
| Trellis_Procurement_Core.js | 2026-12-02 | `db2b7a6` |

### Final caller and timer checks

- BUY-1 follow-up: Withdraw/Restore catalogue used a second unconditional draft reset. A deferred acceptance test independently reproduced erased later typing (`procurement-withdraw-repro.log`). That action now reuses the existing guarded save function and retains its dirty draft if acceptance fails. Procurement core/UI pass 20/20 (`procurement-final.log`). <!-- NEW -->
- RECIPE-1 follow-up: navigation into imports left a deletion confirmation mounted. The initial test raced prompt creation; its provisional production edit was reverted, the fixture was corrected to await the actual prompt, and unchanged production then failed the visibility assertion (`recipe-navigation-repro.log`). Empty-editor rendering now dismisses the same captured confirmation. Recipe methods/defaults and Events pass 25/25 (`recipe-events-final.log`). <!-- NEW -->
- LIFE-6 follow-up: a controlled timer queue reproduced Dashboard startup focus surviving native destruction (`dashboard-focus-repro.log`). The existing owner now cancels that timer and rejects a callback already dequeued during disposal. Native disposal and all Dashboard checks pass 69/69 (`dashboard-disposal-final.log`). <!-- NEW -->
- One stale overlay test asserted the exact listener-registration spelling. It is replaced with native event delivery that verifies hiding during Irrigation and restoring controls afterwards; focused regression passed (`overlay-regression-fixed.log`). The initial full-suite stream retains that old assertion's failure; its focused rerun records the correction separately. <!-- NEW -->
- Final verification: 35 changed production JavaScript files passed `node --check` (`final-syntax.json`). No embedded shared browser host code was changed; plugin scripts continue to load from App.pluginRegistry in js/diagramly/App.js. Native production-loader checks are part of the full-suite native lane. <!-- NEW -->

### Baseline/unrelated failures identified during full validation

- Quickstart pending-request wording: exact failure reproduced with the original Garden_Quickstart snapshot (`quickstart-original-confirm.log`). <!-- NEW -->
- Module factory geometry comparison: JSON gains mxGeometry default properties while x/y/width/height remain identical. Exact failure reproduced using all original plugin snapshots (`module-admin-original-confirm.log`). The initial run did not reach this test's broader authorization assertions. DOC-4 below corrects the assertion and records successful unit/native reruns. <!-- NEW -->
- Shutdown tests: original electron.js snapshot reproduces 15 failures out of 43 tests (`shutdown-original-confirm.log`), including the harness's missing mobileGatewayService binding. These failures are independent of recovery backup naming. <!-- NEW -->
- Scheduler task reveal: the original scheduler plugin snapshot reproduces the same "scheduler action should settle" timeout (`scheduler-reveal-original-confirm.log`). Full original-file verification is logged separately; no passing coverage is inferred for these paths. <!-- NEW -->

### Deferred risk verification gaps

These are the audit's potential-risk categories, not demonstrated defects or completed fixes. Their original hypotheses remain retained; the measurements below are the missing evidence required before a change. <!-- NEW -->

| Potential risk | Verification gap / next evidence |
|---|---|
| Navigator pairwise clustering cost | Representative large-diagram timing and a measured user-visible bottleneck; current native correctness tests are not a performance benchmark. |
| Tidy matching by labels | An actual reachable label collision that selects the wrong object, including caller identity guards. |
| Module picker stale context | A production callback crossing a document/actor boundary; role-image cancellation has a separate confirmed regression and repair. |
| Annual backward-GDD termination | A reachable input with no valid climate/search boundary; invalid or extreme hypothetical inputs remain unproven. |
| Browser update request deadline | A controlled stalled production request, actual caller cancellation and expected retry contract. |
| Invite-code entropy/verifier design | Threat model and actual native verifier implementation, rather than inference from renderer-side strings. |
| Allocate / Structures delayed opening | A native context switch delivered at the owning asynchronous boundary; no new cancellation framework is justified without it. |
| Roadmap custom-hit contract | Native event ordering with callers expecting the stock hit-test signature. |
| Whole-unit allocation cost | Realistic workload profiling and demonstrated accounting/performance impact. |
| Extreme/malformed imported accounting and Planner dates | Accepted import validation, persisted samples and domain compatibility requirements. |
| Distributed recovery and security | Multi-peer failure/restart evidence; renderer unit results do not establish distributed guarantees. |

No deferred risk is counted as a repaired finding. Harvest convention DATE-1 is separately blocked by missing provenance, not silently moved into this backlog. <!-- NEW -->

### Shared host verification gate — HOST-1 through HOST-4 (P2)

- Captured these previously untouched runtime files before repair in `baseline/host-owner-manifest.json`; their source is not embedded in app.min.js or integrate.min.js and index.html loads all four directly. Existing preference/local-view baseline: 50/50 (`shared-host-baseline.log`). <!-- NEW -->
- HOST-1: personal preferences retain the base publisher subscription, Garden View subscription/timer and editor-application subscriptions after native graph destruction. HOST-2: local-view retains its window identity callback and preference subscription. HOST-3: edit-context retains its window identity callback. HOST-4: Settings performance retains its preference subscription. <!-- NEW -->
- Disposition before editing: verified. Two native reproducers retain two global callbacks and four independently measured projection subscriptions (`shared-host-repro.log`). These can retain retired editors and deliver callbacks after destruction. Smallest repair: invoke the existing per-owner disposal at native graph destruction, keep legacy destroy-event support where already present, and remove the named callbacks/subscriptions. No new global lifecycle event or persisted format is needed. Validation results follow below. <!-- NEW -->

### Shared host repair results

- The four shared owners now dispose through native graph destruction. Existing legacy destroy-event support remains where it existed. Preference projection timers and application jobs are cancelled, callback/subscription references are removed, and performance listener state is released. These are local owner hooks, without a new lifecycle framework. <!-- NEW -->
- HOST-3 also demonstrated a deferred commit returning applied after its native graph had been destroyed (`host-stale-edit-repro.log`). The existing commit guard now regards disposed ownership as stale. The regression checks both the stale result and unchanged serialized XML, rather than only a displayed error. <!-- NEW -->
- 99/99 shared-host/plugin/native integration checks passed (`shared-host-integration.log`). After the additional stale-commit fence, preference/local-view and all three shared-host regressions passed 53/53 (`shared-host-final.log`). The initial absent-attribute assertion was corrected to compare actual serialized XML; no production change was made to satisfy a mock default. <!-- NEW -->
- The original set has 49 repaired findings, plus four shared-host repairs, the additional planner-close repair and one test-accuracy repair: 55 repaired, one compatibility block (DATE-1). Shipped bundle regeneration is unnecessary: all four runtime scripts are external index.html script dependencies, and matching implementation bodies are absent from app.min.js and integrate.min.js. Production-loader Electron results are recorded with full validation below. <!-- NEW -->

| Finding | Current shared runtime:line | Current SHA-256 prefix |
|---|---|---|
| HOST-1 | `drawio/src/main/webapp/js/trellis-personal-preferences.js:277` | `c7d961f0b8442e56` |
| HOST-2 | `drawio/src/main/webapp/js/trellis-local-view.js:349` | `7d4832624a79af07` |
| HOST-3 | `drawio/src/main/webapp/js/trellis-edit-context.js:75` | `44f73ee6ef5e0b85` |
| HOST-4 | `drawio/src/main/webapp/js/trellis-settings.js:19` | `68512bc5393959ca` |

### Additional test accuracy gate — DOC-4 (P3)

- The module-creation unit and native helpers compare JSON.stringify of live geometry, which includes enumerable defaults materialized by mxGraph cloning. The native proof (`geometry-assertion-proof.log`) reports JSON inequality, native geometry equality and identical persisted XML. The original unit failure also preserves the same x/y/width/height and only adds default properties. <!-- NEW -->
- Disposition before editing: verified misleading assertion. The smallest fix compares encoded geometry while using the existing canonical projection boundary, preserving actual authored-placement and permission/save checks. Original failure logs remain intact. Unit validation passes 33/33 (`module-creation-accuracy-fixed.log`), reaching the permission, stale-claim and atomic-save checks. The isolated native module-creation check also passes (`isolated-native-final.log`). No production movement algorithm is changed. <!-- NEW -->

### Planner close continuation gate — PLAN-3 (P1)

- Current source and all draft-save callers were rechecked after the earlier snapshot/year repairs. Deferred Save draft & Close independently reproduced both closing over newer unsaved entries and closing a replacement session (`planner-close-repro.log`). The tests delay the existing repository boundary and retain production modal/serialization orchestration. <!-- NEW -->
- Disposition before editing: verified. Reuse the current dirty baseline and planner context/session checks at draft-close completion, capture the submitted year, and keep newer edits mounted. Ordinary Close should consume the same returned save promise instead of owning a separate unsafe continuation. No format or API changes are necessary. <!-- NEW -->

- PLAN-3 owner-adapter follow-up: traced Trellis_Owner_Workspace.js:75–119 to its async save queue, snapshot fields, readAttribute and authority checks. A contract-matching deferred adapter uses the unchanged production PlanRepository serializers. Ordinary draft Close now passes; committed Save & Close independently failed both newer-entry retention and replacement-session ownership (`planner-owner-close-repro.log`). Its completion now revalidates session/context/year before changing baselines or reopening Allocate, and uses the same guarded close boundary. <!-- NEW -->

### Final planner-close repair results — PLAN-3

- Both draft Save & Close and ordinary Close now await their existing persistence boundary and close only if the captured session/context/year still owns the result and the accepted baseline covers all current edits. Committed Save & Close uses the same check; a stale acceptance cannot close a replacement editor or reopen Allocate. Current boundary: Year_Planner.js:7321, callers at 7343, 7362 and 7384. Database release remains at its existing caller boundary. <!-- NEW -->
- The contract-matching deferred owner adapter exercises actual production plan/draft serializers. Reproducer failures are preserved in planner-close-repro.log and planner-owner-close-repro.log. Final model/DOM validation passes 237/237 (planner-final.log), including rejection, newer entries, replacement sessions and synchronous callers. The isolated production Electron Year Planner check passes after this repair (isolated-native-final.log). No public contract or persisted format changed. <!-- NEW -->

### Final full-suite validation

The complete unfiltered npm test ran all three repository lanes. It was started before the late PLAN-3 and DOC-4 repairs, so their final tests are reported separately. Original results, skips and failure streams remain unchanged in test-results/latest.json, test-results/latest.md and test-results/raw/*.ndjson; full-suite-failures.json is a compact index. <!-- NEW -->

| Lane | Tests | Passed | Failed | Skipped |
|---|---:|---:|---:|---:|
| Ordinary | 5694 | 5660 | 29 | 5 |
| Native | 220 | 193 | 25 | 2 |
| Runtime | 209 | 171 | 7 | 31 |
| Total | 6123 | 6024 | 61 | 38 |

No cancellations or TODO results were reported. This is a failed full-suite run, not a green acceptance claim. No passing result is inferred for skipped tests. <!-- NEW -->

- Ordinary failures independently reproduced against captured original content: Quickstart pending-request wording; five Scheduler reveal timeouts; fifteen shutdown harness failures involving mobileGatewayService; and the raw module-geometry assertion. Logs: quickstart-original-confirm.log, scheduler-timing-original-confirm.log, shutdown-original-confirm.log and module-admin-original-confirm.log. The geometry assertion is now corrected by DOC-4. A separate obsolete overlay listener-source assertion is now a native behavioral event-delivery check (overlay-regression-fixed.log). <!-- NEW -->
- Six other ordinary failures occur in untouched community access, owner trading, preload mocks and field-processing/worker paths. Their failures are retained, but an untouched file alone does not establish the original whole-checkout result. No full pre-repair suite was captured. <!-- NEW -->
- Native failures include Chromium GPU/DLL startup errors, unavailable login/setup controls, clipped Object Details click targets, a missing collaboration textarea, and fixtures that cannot reach their loaded editor. These prevent verification of the intended later workflows; they are not passes. The full native failure index is native-failures-final.json. Original/current isolated comparisons reproduce the same Object Details click failure and collaboration null-focus failure before their export/edit workflows (native-comparison.json and its four logs). Other native failures lack an original/current comparison. <!-- NEW -->
- Runtime failures: four community transport/member/proof cases, two process-crash seed-receipt recovery cases, and the native proof test process. Their full errors are retained in runtime-failures-final.json. No fix to these untouched subsystems was inferred from plugin audit findings, and no claim of distributed recovery coverage is made. <!-- NEW -->
- Passing native coverage includes production plugin loading, module folding/dragging, parenting, Equipment keyboard selection, Task Guide undo/save/reopen, recipe XML/undo, previews, purchasing, Quickstart keyboard/cancellation and explicit/timer/window Quit profile release. The complete real-reference UI file passes 66/66, including scheduler scope reuse and actual graph disposal. These results do not establish the failed or skipped scenarios. <!-- NEW -->

### Isolated native and opt-in checks

- After the full suite and runtime owners stopped, module-creation-electron.test.cjs and year-planner-electron.test.cjs ran serially in their disposable profiles: 2/2 passed (isolated-native-final.log). A previous module rerun stopped at coordinator readiness; that failed log remains module-creation-native-final.log. <!-- NEW -->
- The opt-in login lifecycle check was invoked separately with TRELLIS_IDENTITY_LOGIN_ELECTRON_TEST=1 and TRELLIS_LOGIN_FUNCTIONAL_ONLY=1. It failed before loading the UI because Chromium's GPU process exited with -1073741515 and reported unusable GPU, despite the fixture's existing disableHardwareAcceleration call (opt-in-login.log). Login restart/logout/draft behavior remains unverified by this run. The account visual matrix was excluded by the functional-only mode and is not claimed as tested. <!-- NEW -->
- All 35 changed production JavaScript files pass node --check. final-change-manifest.json records captured original/current hashes; final-syntax.json records the syntax result. Shared runtime scripts are external index.html dependencies; dynamically loaded plugin implementations are served through the production loader. No bundled implementation required regeneration. <!-- NEW -->

| Additional finding | Current file:line |
|---|---|
| PLAN-3 | drawio/src/main/webapp/plugins/garden_planner_plugins/Year_Planner.js:7321 |
| DOC-4 | test/module-creation-permissions.test.cjs:74; test/helpers/module-creation-production.cjs:6 |

### Final focused acceptance results

- Final npm test with 42 explicit subsystem files ran serially after all source repairs: 2258 tests, 2257 passed, one failed, zero skipped/cancelled. The failure is the same Quickstart invitation wording assertion independently reproduced with the original source; the actual text now directs users through automatically delivered access requests. No Quickstart invitation wording was changed during these repairs. Full details are retained in final-focused.log and final-focused/latest.json. <!-- NEW -->
- All added regression tests in this run passed, including PLAN-3 draft/committed save-close retention, stale sessions, native model disposal, shared-host stale commits, failed persistence and CSV handling. This does not turn the unrelated failure into a pass. <!-- NEW -->
- Final npm test overlay/structure supplement: 95/95 passed, zero skips/cancellations (final-overlays.log and final-overlays/latest.json). This reruns the corrected behavioral overlay assertion, Garden Scale integration and production structure interactions. <!-- NEW -->
- Repair dispositions: 55 fixed, one blocked by missing evidence, no pending production edits. Potential risks remain in their separate backlog. Existing unrelated working-tree changes and original evidence were preserved; no dependency or persisted data-format changes were introduced. Native login behavior, failed native workflows and distributed crash/recovery failures remain explicit validation limits. <!-- NEW -->
