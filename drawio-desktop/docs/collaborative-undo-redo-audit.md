# Collaborative Undo and Redo audit

13 December 2026 · Desktop Trellis · Original audit and follow-up verification <!-- CHANGE -->

## Personal Diagram moves

A module translation used to produce a structural XML difference at history preflight. The coordinator correctly reserved the module's descendants and linked dependencies for that difference. Diagram layout now changes only a personal view offset. One significant entry in the native undo manager captures each gesture, including any neighbors displaced for spacing. A reset is one entry too.

The local view registers these entries by object identity. Session history recognizes them before waiting for a save or requesting coordinator checks. They emit no model changes and cannot mark project objects as edited. Normal document entries continue through the full existing checks. Session history clears on user or file replacement. The saved layout preference persists independently.

Regression coverage includes `personal-module-layout.test.cjs`, the linked Garden scenario in `module-creation-permissions.test.cjs` and the Electron header and handle fixture.

## Folded-neighbor follow-up · 14 December 2026

The local fold renderer inserts a summary cell while the personal presentation journal is active. The module paste listener queued a repair for that insertion. The repair opened two model updates, even for an ineligible summary. Restoring the fold after each update inserted a fresh summary and scheduled the next repair. Filtering removed cells alone could never stop the newest live summary. <!-- NEW -->

In the isolated reproduction, cumulative summary insertions grew from 3 to 15 across seven idle turns. The saved document and history remained unchanged. The signed scenario was still rebuilding after 452 seconds. Ignoring local-view additions synchronously in the module listener let the original scenario pass in 23.4 seconds. The delayed path still checks cell identity and processes authored additions after the paste offset. No proof budget, permission check or conflict fingerprint changed. <!-- NEW -->

The signed test now runs by default with a 220-second limit. The focused module test counts both summary insertions and model updates during idle turns. The task presentation fixture measured two board refreshes, 31 lane refreshes and 34 validations before batching, then one board refresh, zero lane refreshes and two validations. See [test qualification](test-suite.md#presentation-stability) for the separate suite measurements. These observations identify a rendering loop but cannot establish the cause of every historical proof timeout or the original private session warning. <!-- NEW -->

**Integrated qualification.** Two serial campaigns each ran 1,028 tests across 21 files. Both completed the 1,024 Node checks with 1,022 passes and the same two pre-existing denial-message failures. No file timed out. The initial Electron results differed between campaigns. One seed save encountered unavailable coordination. The second campaign passed the folded case but failed two other cases before scheduling. The fixture now joins login and license initialization and waits for verified coordination before settling setup writes. It still fails on refused saves or leaked processes. A subsequent standalone run passed all four Electron cases, including the folded two-task round trip in 62.3 seconds. All three production project runs reported zero surviving owned children. <!-- NEW -->

### Qualification evidence

| Run on 14 December | Passed | Failed | Skipped or cancelled | Notes |
|---|---:|---:|---:|---|
| Full campaign 1 | 1,025 | 3 | 0 | Visitor, BedOnly and folded fixture setup |
| Full campaign 2 | 1,024 | 4 | 0 | Visitor, BedOnly and two ordinary fixture setup failures. Folded case passed |
| Isolated Electron after setup changes | 4 | 0 | 0 | All private projects reopened |
| Final budget and Electron checks | 88 | 2 | 0 | Visitor and BedOnly only. All four Electron tests passed again |

The final run covered the runner, both recalibrated scheduler files and the two Electron files. Managed scheduling took 263.3 seconds under an eight-minute limit. Timeline timing took 129.7 seconds under a four-minute limit. The folded Electron scenario took 59.6 seconds. No application deadline changed. These are separate runs, not a combined green result. <!-- NEW -->

The Visitor and BedOnly assertions in `test/scheduler-managed-editing.test.cjs` expect a planting-permission denial. The actual first refusal concerns permission to create generated tasks on the garden board. Keep both authorization checks. Decide the intended ordering of competing messages in the permissions workstream. An earlier diagnostic-only timeout in the companion Redo case did not reproduce in either full campaign. The companion DOM fixture also logs that the optional canvas scheduler loader is unavailable. It does not establish native canvas behavior. <!-- NEW -->

Local evidence is under `.test-artifacts/presentation-stability/`. The three report directories are `campaign-1`, `campaign-2` and `campaign-final`, each with a Markdown report, JSON and raw reporter events. Baseline and diagnostic summaries are in `measure.ndjson` and `profile.ndjson`. Early desktop attempts are retained, including startup stalls, a temporary-library lock, one failed child cleanup, the initially undated neighbor and coordinator readiness failures. None count as successful retries. <!-- NEW -->

### Community bed permission follow-up

The two managed scheduling assertions above had different resolutions. Visitor
now receives the planting refusal before the task-board check. A Gardener grant
on an individual bed now permits scheduling there, including task creation.
The managed test checks save, Undo, save, Redo, save and a manual bed task.
The peer submissions test exercises two signed gardeners, rejects neighboring
planting and task edits, and checks the reopened state. See
[Community garden plots](syncthing-integration.md#community-garden-plots).

## Original remediation follow-up · 13 December 2026

The findings below describe the original failures. The working tree now includes fixes for H1–H5 and D1. The original private session remains unidentified. No file migration or protocol change is required. <!-- NEW -->

| Area | Change and verification |
| --- | --- |
| H5 | Generated cards enter native history in Full-view order within their own lane and batch. Existing siblings retain their positions. The signed-store tests compare publication, repeated canonical reads and accepted content with one, two and four tasks. Both private desktop scenarios completed Undo, save, Redo, save and reopening. The one-task scenario needed an isolated retry after the coordinator did not respond. |
| H1 | The renderer waits for an outstanding save and checks the native pending edit. The coordinator derives absent keys independently and validates creation against accepted authority. Unsaved scheduling with two generated tasks passed Undo and Redo before publication. Substituting a different owner or lacking parent authority is denied. |
| H2 and H3 | Both shortcut directions retain the event and completion result. Repeats cannot confirm a skip. Scheduler refresh follows the guarded result. Irrigation observes the execution phase, including compensation. |
| H4 | Review uses detached states before coordination. Tests verify Cancel, Apply, Redo and the number of preflight requests. |
| D1 | History shows expandable first and latest failure details. Recording, execution and failed compensation have distinct checks. Tests ensure the UI omits private labels and observer exception text. |

**Qualification.** The focused native history, reliability, bridge and audit run passed 48 checks. Two native test windows authenticated as the same project member used separate sessions on one signed coordinator. A change to another object survived the inverse. A competing write to the target blocked it without moving the cursor. This test uses in-process coordination. The desktop tests exercise real IPC in a private project. Neither test simulates two independent devices over a network. <!-- NEW -->

**Separate triage.** The expanded 56-file run reported 1,520 passes, zero assertion failures and seven file timeouts at 240 seconds. The affected files covered companion layouts, irrigation, module creation, managed scheduling, offline recovery, timeline timing and the signed history store. Canceled files leave unexecuted checks. The existing Electron batch passed six checks and failed planting preview and collaboration forms. A filtered comparison on a copy of the pre-change sources passed 15 checks, reproduced the Visitor and BedOnly failures, and reproduced the original two-task conflict. The other historical failures remain unclassified or intermittent. <!-- NEW -->

**Isolated reruns.** The signed-store file passed 18 tests with no TODOs. Its only skipped case was the optional folded-neighbor investigation. A focused rerun across six larger files reported seven passes with the module and managed scheduling files timing out. On both the original and updated source copies the planting preview passed when rerun, and the collaboration form expected “Coordination settings” where the UI offered “Sharing settings”. The latter is a pre-existing expectation mismatch. <!-- NEW -->

The managed scheduling case that commits planting and tasks together before the first garden save passed when run alone. The separate folded-neighbor probe exceeded its 220-second process deadline without a history rejection diagnostic. The 14 December follow-up above supersedes that result. <!-- CHANGE -->

## Original audit decision summary

**A local task reorder can block Undo of a saved planting.** An authenticated project administrator scheduled a planting from a bed in an isolated private project. The full desktop editor and the signed-store test independently reproduced the first rejection with two generated tasks. The editor attributed the failure to a changed dependency. No peer edited the project. The original skip alone cannot identify which check failed in the reporter's session. <!-- CHANGE -->

| Priority | ID | Evidence | Impact |
| --- | --- | --- | --- |
| P0 | H5 | Confirmed after save in Electron and in the signed store | Task lane order drifts after the history entry is recorded, blocking the entire planting inverse |
| P0 investigation | S1 | Private desktop workflow reproduced, original session unavailable | Match the original warning or task combination before attributing that specific skip |
| P1 | H4 | Reproduced with actual effective access changes | Manual history can change team access without showing the review |
| P1 | H1 | Reproduced in coordinator preflight | Even an administrator cannot cancel a valid unpublished creation |
| P1 | H2 | Reproduced for both directions | Holding a shortcut can move a blocked action out of the active stack |
| P1 | H3 | Reproduced for both directions | Scheduler drops the event and returns before the checked operation completes |
| P2 investigation | D1 | Static analysis | Several different recording failures produce the same session warning |
| P2 fixture caution | F1 | Paired model experiments | Serializing a personal layout can manufacture a geometry conflict |

Priorities distinguish investigation urgency from proof. H1 explains a pending creation denial. H2 can turn a blocked request into an unexpected skip. No personal project, identity, or production code was changed.

## H5 · A saved planting conflicts with its own generated task order

**Reproduction.** [The signed scheduling fixture](../test/helpers/session-history-schedule.cjs) creates a garden, bed and Basil planting with two generated tasks. The titles sort in the opposite order from their dates. Both cards land in the same staged task lane. The test captures the native ADD event and compares canonical XML against the project that the coordinator actually signed. There is one user, one history entry and no incoming edit. No synthetic remote mutation or artificial conflict is required.

| Observation in a repeated run | Staged lane 10, in order |
| --- | --- |
| History publication and immediate canonical read | 71 Check (April 2), 70 Sow (April 1) |
| After queued work settles | 70 Sow (April 1), 71 Check (April 2) |
| Signed save and live graph | 70 Sow, 71 Check |
| First Undo | Local CONFLICT on lane 10, differing property children |

**Failure mechanism.** [Garden_Task_Manager.js](../drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Task_Manager.js) sorts cards by a lane-specific key and title in `sortLaneCards`, then reinserts them with `model.add`. Task presentation also records and restores child lists in `taskDisplayChanges`. Temporary instrumentation observed queued module parenting via `sanitizeModuleParents` ending an update, then local-view restoration, board reflow and card sorting. The restoration trace requested Check first. The later canonical result exposed the opposite order. The trace establishes the affected boundary, but does not isolate a single assignment responsible for the final order. The drift existed before the save.

The lane's own hash stays equal and the child IDs are identical as a set. [The session guard](../drawio/src/main/webapp/js/trellis-session-history.js) deliberately fingerprints ordered children. Its `preparePreview` therefore rejects the recorded post-state before any coordinator call, permission decision or hold acquisition. The planting, circles and task cards remain together. A second matching rejection parks the action. Repeating the same check after saving cannot repair the stale snapshot.

**Recommended correction.** First decide order at the existing task replacement boundary. For a derived display sort, retain authored sibling order throughout canonical encoding and replay the view through the existing local presentation journal. If an order is required for persistence, perform that reorder synchronously within the scheduler's original model transaction before history publication. Trace the list immediately before and after suspension, canonical task rendering, restoration and deferred parenting to select the responsible producer. Verify that repeated serialization is idempotent. Avoid rewriting recorded history after a delay, sorting all fingerprints, skipping affected children or treating same-author changes as trusted. Each could erase real peer work or replay a native change against the wrong sibling position.

**Acceptance.** Require the same ordered canonical children at publication, after the deferred callbacks, in the accepted project and after Redo. Reverse and save the whole schedule without affecting existing tasks. Redo, save and reopen with no duplicate children. Check one card, two titles with opposite chronological order, equal dates, existing tasks, personal paging and a genuine later peer reorder. The peer case must still block. No protocol change is needed for a producer-side correction.

## S1 · Saved planting investigation

**Additional desktop evidence.** The repeat run compared geometry and attribute names as well as ordered children. The lane's geometry did not change. Both task cards changed geometry, with no differences in their object attributes. This was observed using the editor's file data and coordinator XML. A correction must stabilize both order and card geometry. Correcting only the first rejected key may expose another conflict. F1 below concerns a separate raw serialization experiment. <!-- NEW -->

**First full-editor rejection.** The private desktop test created planting 60, sixteen circles and task cards 77 and 78 in one Create object entry. IDs here omit the run's random prefix. Lane 9 had children [78, 77] at publication and [77, 78] both live and at the coordinator after save. The two task fingerprints also changed. The file was clean, editing available and the observed policy revision was 4. The status listed a hold on planting 60. Undo returned false, leaving the cursor at 1 of 1 and the revision and reported hold unchanged. Both diagnostics named CONFLICT on lane 9, property children. The editor displayed “Cannot undo: an affected object or dependency changed Press undo again to skip this action and keep it in History.” A single request was sufficient to see the cause. No second request was issued. <!-- NEW -->

Use the isolated private project in [the desktop regression](../test/session-history-audit-electron.test.cjs). Its [renderer scenario](../test/helpers/session-history-production.cjs) drives the scheduler's bed creation and Apply commands with deterministic crop inputs, a fitted bed, generated circles and two task rules. The host loads the normal plugins before enabling the scheduler test surface. It calls the native manager directly so that preview cancellation and individual shortcut wrappers can be tested separately. It does not simulate entering every field in the dialog.

1. Verify administrator, managed format, and coordinator readiness. Save the garden and bed. Clear test history only after setup.
2. Capture authored XML immediately before creation, at native ADD, after project save and from the accepted coordinator snapshot. Compare page-qualified object fingerprints and ordered child IDs. ADD is a public observation of publication, not access to the private history WeakMap.
3. Request one Undo. Record the first and last failure, cursor, entry count, observed policy revision and hold keys. Require one complete inverse, including generated tasks, reciprocal links, circles, geometry, and existing objects. Save again.
4. Redo once and compare the authored graph and accepted snapshot to the original planting. Save, close, and reopen through the library. Require the same planting, children and task IDs and an empty session stack.

For a failed run, branch on the earliest evidence. Do not diagnose a later skip or a toolbar status as the original failure.

| Evidence | Next investigation and correction boundary |
| --- | --- |
| No entry, SESSION, or more than one ADD | Inspect first model execution, actor tags, unsupported changes, before/after capture and listener-generated edits. Join required writes to the originating edit before publication. |
| IDENTITY or ENVELOPE | Compare active page, command list, native cell identity, file generation and page structure. Avoid replacing live native cells on an equivalent save. Never retarget commands by ID alone. |
| Local CONFLICT or NEW_DEPENDENCY | Inspect the named property and cell at ADD versus the current authored view. Identify the producer of a delayed write or new link. Preserve actual remote writes and changed child order. |
| PERMISSION_DENIED | Compare current, accepted and proposed permission snapshots, including task and seed side effects. Check policy adoption separately from the save status. Apply H1 only when a missing unpublished object is proven. |
| HISTORY_EVIDENCE or coordinator CONFLICT | Compare accepted keys and purpose-specific evidence across both checks. Inspect compact save reconstruction, pins, field clocks and ordering. A genuine changed dependency must still block. |
| CHECK_UNAVAILABLE, EDITING_BUSY, ACCESS_CHANGED or cancellation | Record save fence, claim generations, release timing and both coordinator responses. Check current actor and file again before replay. Never treat an unavailable coordinator as approval. |

The one-task desktop control passed creation, signed save, Undo, save, Redo, save and reopening with the original IDs. No fingerprint changed between publication and save. Undo restored the pre-creation graph at cursor 0. Redo returned to cursor 1 with the complete schedule. The two-task failure stops before its first inverse, so that case still needs the remaining round trip after remediation. <!-- CHANGE -->

Repeat the desktop baseline with personal board preferences, an immediate reversal, a paused save and a delayed hold release. The bridge uses controlled promises for timing tests. For a real second editor, change an unrelated object, then a linked task, then revoke authority. Only the independent change should survive a successful reversal. To match the original incident, compare the first diagnostic or repeat with the original task template on a disposable garden. <!-- NEW -->

## Confirmed findings and remediation

### Source checkpoints

Locations refer to the audited working tree. Use the named functions when line numbers shift. <!-- NEW -->

| Finding | First places to inspect |
| --- | --- |
| H5 | [Deferred parenting](../drawio/src/main/webapp/plugins/garden_planner_plugins/Modules_Standalone.js#L2326), [presentation restoration](../drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Task_Manager.js#L1790), [lane sort](../drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Task_Manager.js#L3094), [lane rendering](../drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Task_Manager.js#L4551) and [preview validation](../drawio/src/main/webapp/js/trellis-session-history.js#L218) |
| H4 | [Membership hook](../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Users.js#L5506) installed at line 5553, followed by [guard installation](../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Users.js#L5719) |
| H1 | [Renderer checks](../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Users.js#L5719), [preflight dispatch](../src/main/trellis-collaboration-store.js#L227) and [deletion decision](../drawio/src/main/webapp/js/trellis-permission-core.js#L821) |
| H2 | [Irrigation manager wrapper](../drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Irrigation_Planner.js#L419) |
| H3 | [Scheduler history navigation](../drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Scheduler_Canvas.js#L510) |

### H4 · Manual membership review is bypassed

**Reproduce.** In [the audit tests](../test/session-history-audit.test.cjs), generate a move between visitor and coordinator teams. The permission core independently confirms that the inverse is allowed, nonautomatic, and changes effective access. Undo immediately reparents the role. The membership review should appear while the role, history cursor and grants remain unchanged.

**Cause.** In [Trellis_Users.js](../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Users.js), `installMembershipGuard` wraps the manager before `TrellisSessionHistory.install`. The enabled session manager replaces those handlers and calls the native edit directly. The standalone membership Electron fixture loads the permission core without guarded history. It cannot detect this combination. This demonstrates missing user confirmation. It does not demonstrate that an unauthorized actor can pass permission validation.

**Fix.** Add an optional review step to the guarded path using the detached candidate and the existing membership analysis and review UI. Retain the original fallback for hosts without guarded history. Require confirmation for manual Undo, Redo and Retry when the inverse changes effective access. Never run live commands just to preview the proposal. Rebuild the candidate after confirmation, compare the access-change fingerprint, and repeat authorization and hold checks. Cancel stale reviews without moving history. Avoid waiting on a human while holding new claims.

**Verify.** Cover Apply, Cancel, changed grants during the prompt, lost access, logout, Retry, and generated moves with no effective access change. Applying once should produce one cursor movement. Automatic setup and ordinary role text edits must remain prompt-free.

### H1 · An unpublished creation is treated as a deletion of an unknown object

**Reproduce.** [The signed-store regression](../test/trellis-session-history-store.test.mjs) initializes a garden with content-addressed definitions. With the same actor, planting, circle and proposed inverse, preflight returns `PERMISSION_DENIED` and “You cannot delete this object.” for the planting. The creation then passes a signed save and the same reversal passes preflight.

**Cause.** [The history adapter](../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Users.js) and [coordinator](../src/main/trellis-collaboration-store.js) validate current-to-proposed changes against accepted authority. In [the permission core](../drawio/src/main/webapp/js/trellis-permission-core.js), deletion calls `can('delete', key)` and authorization rejects an absent key before administrator privileges are evaluated. Ordinary local creation checks already use pending native changes. The history path does not supply equivalent proof. The renderer can also deny a proposal before the sharing bridge waits on a save fence.

**Fix.** Use the existing pending creation evidence to distinguish cancellation from deletion. For managed history, settle an outstanding save before deciding which authority snapshot applies. Verify the native creation belongs to this actor, file and entry. Independently validate the affected creation against accepted parent authority in the coordinator, using verified base, current and proposed states. Permit only the proven pending subtree and its validated generated effects to disappear. Validate every accepted object affected by the inverse normally. If the base advances, rebuild the proposal. Keep ordinary saving authoritative. Do not accept an ownership attribute, a renderer flag or a self-granted capability as proof.

**Weaknesses and verification.** A blanket allowance for absent keys would confuse a remote deletion, stale proposal or unrelated pending work with a local cancellation. Cover missing or changed parents, recreated IDs, unrelated drafts, generated tasks and circles, revoked access, failures during save, and Redo before or after publication. Require no intervening forced save. Test against legacy coordinators without weakening their checks.

### H2 · Irrigation discards repeat evidence globally

**Reproduce.** Create a local edit and induce a conflict. Issue the first Undo or Redo with `repeat: false`, then the same request with `repeat: true`. The graph is unchanged but the skipped count rises from zero to one. The audit loads the production replay interceptor into the real session fixture. A planting is sufficient. Irrigation mode need not be open.

**Cause.** [Garden_Irrigation_Planner.js](../drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Irrigation_Planner.js) installs `installIrrigationUndoRedoReplayGuard` after the users plugin. Both wrappers call their bound predecessors with zero arguments. The session manager cannot distinguish repeat from confirmation. The synchronous finally block also releases the replay flag before an asynchronous reversal settles. The latter is a timing risk, not evidence of a second authored edit.

**Fix.** Forward the event, receiver, and result through both directions. Bind replay suppression to actual native replay, including compensation and Retry, without suppressing unrelated actions throughout a network wait. Preserve synchronous fallback behavior. Verify a held shortcut never skips, a distinct second press still rechecks and parks only one action, exceptions reset replay state, and a pending check cannot start a second replay.

### H3 · Scheduler navigation loses the request and finishes early

**Reproduce.** Open a saved planting in canvas scheduling and dispatch a native history action with the manager result held behind a promise. For both directions, the manager receives undefined and the canvas action finishes before the promise is released. The test uses actual canvas and editor action dispatch with a controlled manager result.

**Cause.** [Garden_Scheduler_Canvas.js](../drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Scheduler_Canvas.js) passes just the direction to `history`, invokes the captured action without an event, and renders occupancy immediately. [Actions.js](../drawio/src/main/webapp/js/grapheditor/Actions.js) and [EditorUi.js](../drawio/src/main/webapp/js/grapheditor/EditorUi.js) forward ordinary events but discard the manager return value. Simply adding await at the canvas call site would still finish too soon.

**Fix.** Preserve the event through the complete chain, filter repeats before draft resolution, and propagate the existing synchronous or promise result. Await completion, recheck the current editor/target generation, and refresh occupancy from the resulting graph. Preserve text editing, preview dismissal and Save/Discard/Keep editing choices. Verify rejection, cancellation, editor closure during a pending check, toolbar actions with no event, and a second deliberate request. A refresh based on a retired editor must never reopen its draft.

## Remaining risks and intentional boundaries

**D1 · Recording diagnostics.** [Session history](../drawio/src/main/webapp/js/trellis-session-history.js) captures the first model execution and stores a detached entry on publication. Unsupported native commands, missing start snapshots, empty diffs, changed envelopes, mixed authors and capture exceptions can all leave a native edit without an entry. The first Undo check groups missing evidence with SESSION. An author warning therefore cannot establish that anyone else made the edit. Retain a reason code in a WeakMap at the failed recording branch, attach it to the existing diagnostics, and preserve the first reason on skip. Never log XML, personal field values, or raw exceptions. Test unsupported commands, a failed snapshot and a real identity change independently.

**F1 · View projection.** An in-memory experiment using direct mxCodec serialization saw Garden Tasks geometry change after task layout. Repeating through the editor's canonical XML boundary allowed Undo and Redo. Use the wrapped getXmlFileData path for tests with personal views. Keep geometry checks on authored values. A raw-model discrepancy alone is insufficient evidence of a production defect.

| Boundary | What the audit checked | Required invariant or remaining risk |
| --- | --- | --- |
| Session and dispatch | Menu/toolbar and keyboard use editor actions. Label editing uses native text history. Planting previews intercept pending drafts. Scheduler adds navigation. The irrigation interceptor is global. | First dismiss an active preview without advancing graph history. Preserve event and result across every interceptor. Explicit Retry enters the session manager internally. |
| Recording and grouping | Before-image, native change allowlist, actor stamps, generation, page and object references. Significant entries may follow insignificant ones. | A failed entry cannot silently walk on to an older action. Test a following rejection after an insignificant entry separately from one atomic compound edit. |
| Dependencies | Full restored values and ordered children, links, descendants and incident edges. Ancestor evidence uses containment plus geometry for spatial changes. | New dependencies and same-ID replacements must block. A parent write can cover many descendants. Do not weaken this based on a visual comparison. |
| Authority | The renderer and coordinator check current authority independently. Historical badges describe previous content. | Ownership and creator stamps cannot override revoked authority. H1 and H4 need distinct corrections. |
| Collaboration | [Sharing bridge](../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Syncthing.js) waits for save/acquisition/discard fences, negotiates evidence, acquires targets, then rechecks and validates the claim generations. | Test a late release of an already held claim against fresh acquisition. A canceled read should release only its new claims. Timeouts and offline checks must leave the graph intact. |
| Application | Native commands execute only after checks. On an observer exception, completed changes replay in reverse and the result is verified. | A failure before completion may leave the failing command partially mutated. Unverifiable recovery must quarantine capture. Never advance the cursor on compensation. |
| Retry and reset | A second identical deliberate failure parks one entry. Retry temporarily inserts it at the cursor. Ordinary saves retain it. | Preserve unrelated Redo and newer edits. Clear on logout, identity/document switch and revision restore. Page switches invalidate pending confirmation. |
| Refresh and review | Incoming patches run under remote flags. Shared review reversal uses accepted review evidence and an independent signed transaction. [Persistent restore](../drawio/src/main/webapp/plugins/garden_planner_plugins/Created_Change_Map.js) replaces document state and resets native history. | Neither shared review nor snapshot restore is an alternate way to replay a failed session command. Keep remote content out of local Redo and revalidate any future inverse. |

## Coverage by command family

The following map distinguishes direct guarded tests from neighboring tests that cover a command or approval boundary in isolation. A model round trip alone cannot establish managed behavior.

| Family | Exercised or inspected | Additional qualification before shipping a fix |
| --- | --- | --- |
| Bed, schedule and layout | Real planting factory and task replacement, signed creation preflight, scheduler creation, canvas and companion tests | Personal detail preferences, existing overlapping planting and a delayed save/release on the private desktop route |
| Tasks | Generated cards and links, clock rebasing, progress, native replacement, personal board rendering | Assignment and movement through a real shared board during another editor's refresh |
| Modules and objects | Garden starter cluster, native bed insertion, child ordering, subtree deletion, links, geometry, irrigation interceptor | Structure and equipment factory Undo after real publication, including inventory-dependent effects |
| Roles and access | Guarded role transfer with team grants, H4, separate membership clipboard and invitation tests | Apply and Cancel with a real managed reviewer, changed grants during a pending reversal |
| References and derived values | Content-addressed garden definitions, signed snapshots, attribution and field clocks. Seed reconciliation and reference permission adapters inspected | Inventory, seed consumption and reference change Undo against an independently accepted remote revision |
| Clipboard and compound changes | Standalone membership clipboard restrictions, reparenting, sibling order, incident edges, same-ID replacement and rollback | End-to-end mixed paste and cross-page commands with unavailable or unsupported entries |

## Reproducing the checks

Run from the desktop package directory. H1–H5 and the folded-neighbor case now use mandatory assertions. TODO counts in the original verification record refer to the pre-fix audit only. <!-- CHANGE -->

```powershell
node --test --test-concurrency=1 --test-name-pattern="audit:" test/session-history-audit.test.cjs test/trellis-session-history-store.test.mjs test/trellis-session-history-bridge.test.cjs
node --test test/session-history-audit-electron.test.cjs
node --test test/trellis-session-history.test.cjs test/trellis-session-history-reliability.test.cjs test/trellis-session-history-bridge.test.cjs test/trellis-session-history-store.test.mjs test/scheduler-creation-save.test.cjs
node --test --test-concurrency=1 test/trellis-membership-electron.test.cjs test/trellis-permissions-electron.test.cjs test/scheduler-canvas-electron.test.cjs test/trellis-session-history-electron.test.cjs test/planting-preview-electron.test.cjs test/trellis-collaboration-electron.test.cjs
$files = Get-ChildItem test -File | Where-Object {
    $_.Name -match '^(trellis-(session-history|collaboration|permissions|local-view|users|object-attribution)|module-creation-permissions|scheduler-|planting-|fitted-planting|garden-irrigation-planner|garden-scheduler-dialog|created-change-map-history|modules-standalone|companion-layout-preview|personal-preferences|task-manager-overlays)' -and
    $_.Name -match '\.test\.[cm]js$' -and $_.Name -notmatch 'electron|session-history-audit'
}
node --test --test-concurrency=2 --test-reporter=tap $files.FullName
```

## Verification record

**Neighboring planting.** The signed-store case folds an existing radish before scheduling basil. Early probes exceeded the proof deadline while reading authority or recording a receipt. The isolated idle test now detects the rendering loop directly. The two integrated campaigns completed the signed case in 13.6 and 15.8 seconds. The desktop fixture supplies the neighbor's season year because normal dashboard filtering hides undated annuals. <!-- CHANGE -->

```powershell
node --test test/planting-module-stability.test.cjs
node --test --test-timeout=220000 --test-name-pattern="neighboring planting" test/trellis-session-history-store.test.mjs
node --test --test-name-pattern="folded neighbor" test/session-history-audit-electron.test.cjs
```


| Run | Result |
| --- | --- |
| Initial session history, reliability, bridge, store and scheduler creation suites | 63 passed before adding the regressions. |
| 55-file Node run | 1,844 reported, 1,833 passed, 9 failed, 2 TODO (H1 and H5), zero canceled or skipped. One failed worker was terminated, so these totals exclude any tests it never reached. This run preceded the folded-neighbor case. |
| New private-project Electron regression | One passed through reopening. One TODO reproduced H5, verified the unchanged document and cursor, and stopped at the first rejection. Both final runs exited cleanly with zero owned children. Earlier attempts encountered sharing startup or shutdown timeouts and a missing test garden scope. The corrected fixture uses its own garden's definitions. |
| Focused audit command | 9 cases. The two passing controls cover the one-task signed round trip through restart and a delayed release followed by successful retry. Seven TODO assertions reproduced H1, H2 in both directions, H3 in both directions, H4 and H5. |
| Complete bridge suite with the new delayed-release case | 8 passed, including the in-flight save fence, post-claim conflict, expiry, coordinator unavailability, transport error and evidence negotiation. |
| Targeted command-family run | 26 runner results passed, including linking, equipment drafts, structure creation and edits, inventory and sowing effects. The name filter also reported two file-level results with no matching named test. Those do not establish incoming-change or reference snapshot coverage. |
| Existing Electron suites | Membership, signed permissions and both canvas checks passed. The native session shortcut test timed out in the batch and passed on an isolated retry. The planting preview failed its on-screen bounds check. The collaboration form expected “Coordination settings” where the fixture exposed “Sharing settings”. Neither failure diagnosed the planting rejection. |

The signed scheduling fixture uses a private temporary store and a real native editor model with the production Users, references, task, module, local-view and planting code. It supplies deterministic catalog inputs and calls versioned coordinator preflight directly. Its restart assertion verifies a new coordinator instance reading the signed state. It does not exercise IPC, claim acquisition, a live peer, or a native application restart. Those distinctions matter when interpreting H5.

**Other failures observed during the 55-file run.** Two allocation tests timed out waiting for state to settle. The module creation permission worker stalled and was terminated. A planting benchmark resume assertion and a local-view control-position assertion failed. Managed scheduling failed the Gardener and Coordinator flows with a Trellis permission rejection. Visitor and BedOnly produced a board task permission error that did not satisfy the expected assertion. These results need separate triage. They do not show that a saved administrator edit lacked authorship. The run used the working tree with existing changes and other test processes running, so it cannot establish when any unrelated failure was introduced.

**Release gate.** Fix H5 at the producer boundary and H4 in the guarded review path first. Pair H2 with H3 so the event and result remain intact across the full dispatch chain. Address H1 on both validation sides. Run the failing signatures again without TODO, then the normal signed-save, history, task, planting and desktop suites. Verify the original private-project behavior and a two-editor conflict before closing S1.
