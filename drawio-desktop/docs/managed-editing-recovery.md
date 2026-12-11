# Managed garden editing and discard on access loss

Form graph mutations now share an application/rendering/rollback owner described
in [Editor commits](editor-commits.md). Reusable defaults have a separate outcome
and retry; successful Apply still means a local diagram commit. <!-- CHANGE -->

Managed gardens save after 20 seconds without a graph edit or relevant text entry.
Private text entry resets the quiet timer without marking the graph dirty or
starting a graph save. Manual Save bypasses the timer. Heartbeats remain on a
five-second cadence. Garden editor drafts are never checkpointed to disk. Scheduler drafts may be restored in memory after confirmed offline expiry, as described below. Ordinary local draw.io files keep their existing scheduling. <!-- CHANGE -->
<!-- CHANGE: document the managed editing lifecycle and its internal contracts. -->

An edit ends on successful object-level Save/Apply, explicit discard, label completion,
or leaving a details editor and its formatting toolbar. Merely opening a clean panel
or selecting its object does not pin an editing hold. Starting another object edit or
switching an editable section with uncommitted changes asks **Commit changes**,
**Discard changes**, or **Stay here**. Commit reuses the domain Save/Apply command
without closing the panel. Validation failure leaves its section and entries intact.
Discard restores the latest committed baseline; earlier commits remain undoable.
<!-- CHANGE: make editor intent independent of selection and persistence. -->

A successful object commit applies to the diagram and uses the same 20-second quiet
queue. The panel may remain open for viewing, but no longer counts as an active draft.
The local editing hold remains available for persistence and is released after a save
covering those changes succeeds, even when that object remains selected. Another local
edit can use the pending hold; other sessions continue to respect it. Project Save,
Ctrl+S, and explicit Save & release bypass the quiet delay. Clean cancellation releases
without a diagram save. <!-- CHANGE -->

Release checks the document generation, actor, original claim, live editor ownership,
and whether the captured content is still current. An older save or delayed close
cannot release a resumed edit or a replacement claim. Failed saves retain pending
changes and protection for retry. Hold-only release failure is reported separately
from a content-save failure. Selection and ancestor membership do not keep completed
editing sessions alive. <!-- CHANGE -->

Automation distinguishes active local editors from local holds retained only for
persistence. Its `active` field is always boolean; pending persistence does not block
another edit in the same session, while active unrelated drafts and other sessions
remain protected. A blocked scheduler Save retains its entries and names the blocker
as plain text. Resolve the conflict and click Save again; the scheduler recalculates
against current state and does not queue a separate Retry action. Nested planting
creation reports the same blocker rather than an invalid-target error. The shared
edit context's optional synchronous `onBlocked(holds)` callback runs before queuing;
throwing reports the captured blocker without mutation or deferral. Other callers
retain their existing deferred return and Retry behavior. <!-- CHANGE -->

Scheduler companion-default preparation protects the target, explicitly linked
layout members, and companions in the relevant bed with overlapping occupancy
dates. It reuses the layout relationship calculation for both holds and stale-state
checks. A companion in another bed or outside the proposed dates does not block
Save or invalidate its asynchronous preparation. Bed-first creation retains its
live bed separately from the serializable geometry proposal, preventing its nested
preflight from falling back to the whole garden. Real conflicts on generated tasks
and applicable layout members still reject the entire commit. <!-- CHANGE -->

## Ownership observations

Clicking an object activity badge toggles its details open or closed; clicking another badge switches directly to that object's details. Hovering or focusing a badge does not open details. The expanded panel uses Trellis top-control layer `10030`, above ordinary controls and Quickstart at `10020`, below editor dialogs at `2000000000`. It retains its existing outside-click dismissal, Escape handling, and focus restoration. <!-- CHANGE -->

Object badges, their pinned activity dialogs, and the Sharing overview describe pending
changes, viewing, and editing ownership independently. Pending-only status describes reported work without private recovery links. Status alone never authorizes editing or restoration. Details update automatically without changing graph content. <!-- CHANGE -->

Viewing badges show only confirmed, fresh sessions. Stored viewing records remain
hidden on opening until a verified advancing heartbeat arrives. Thirty seconds
without progression removes viewing from badges, open details and the Sharing
overview through the existing activity maintenance timer and notifications. Stale
editing targets never become historical viewing records. Reconnection restores
viewing after fresh progression; duplicate snapshots and status reads cannot renew
it. Editing-hold startup grace and pending-work/recovery notices remain independent.
<!-- CHANGE: automatically retire stale viewing without discarding unfinished work. -->

Explicit session closure and window cleanup retire pending activity notices without
declaring unfinished work saved or deleting obsolete draft files. Historical signed
closed-session notices are excluded when read. Missing heartbeats retire ownership
after thirty seconds, while pending-work notices can remain visible until their originating session retires.
No existing activity files require migration. <!-- CHANGE -->

Pending-work notices report the originating session and last known save state without linking to draft recovery. Details update automatically without changing the diagram. <!-- CHANGE -->

The activity service assigns every IPC snapshot a process-wide increasing
`observationRevision`. Status notifications sample current activity instead of
reusing the transport's cached ownership projection. Action replies and activity
events carry the same ordering metadata, session identity, and originating actor.
These fields are observations made by this process, not signed peer records or
durable commit claims; the sharing protocol version is unchanged.

The renderer adopts activity through one function. It rejects older observations
and observations for another actor or session. Suspected hold loss is confirmed
with `activityAction({ kind: 'snapshot', expectedUserId, shareId })`; this read does
not renew a lease. A failed confirmation reports unconfirmed status and does not
authorize rollback. Duplicate checks share their pending claim-specific operation.
Intentional releases suppress loss only for the claims actually being released.

Snapshot `losses` distinguish changed access, requested handoff expiry, offline
session expiry (`SESSION_OFFLINE`), and concurrent-editor priority. A verified access revocation invalidates affected editor generations and discards their unfinished entries. <!-- CHANGE -->
Graph reconciliation still waits for confirmation and any accepted in-flight save.
After reconciliation, the renderer releases the exact ended claim IDs, including
when the only changes were private form fields. It does not route terminal cleanup
through the ordinary live-hold release filter. Duplicate notifications share cleanup;
failed release blocks reacquisition and uses the existing discard retry. A rejected
in-flight save performs its own cleanup before the outer notification finishes,
without waiting for itself or releasing a replacement generation. <!-- CHANGE -->
The displayed handoff countdown uses its request deadline. Presence becomes
disconnected or unconfirmed after thirty seconds without fresh progression, and its
editing holds end automatically. Receipt time is monotonic; duplicate and reordered
snapshots cannot refresh it. Stored unconfirmed sessions receive at most thirty
seconds of startup grace. Connected sessions retain ownership while typing is idle.
<!-- CHANGE: heartbeat expiry releases abandoned ownership independently of requested handoff. -->

## Scheduler and year plan recovery <!-- CHANGE -->

Confirmed `SESSION_OFFLINE` or `HANDOFF_EXPIRED` closes the affected scheduler or year
plan and retains unfinished values only in the current project/author session. The
top status area offers **Resume editing** and a small, labeled discard control after
rollback and terminal-claim release finish. The most recently interrupted edit comes
first; resolving it reveals the next waiting edit. The action reopens through the
normal editor entry point, acquires a fresh hold, and never saves automatically.
Routine status rendering preserves recovery controls alongside actionable errors. <!-- CHANGE -->

Recovery compares both the displayed source and verified accepted content with the
draft's original dependencies: target content, bed conditions/geometry, project
location, relevant definitions/defaults, linked tasks/layout members, and overlapping
bed occupancy. Attribution and unrelated objects do not invalidate recovery. The
check repeats after opening and restoring controls. Changed dependencies, deleted
objects, or revoked access explain why the previous edit cannot resume. Changed data
offers **Open current version**, using the normal incoming review flow before opening
a fresh editor. Deleted objects and removed access offer dismissal. Another editor's
hold or unavailable verification retains the candidate for retry. <!-- CHANGE -->

Year plan recovery captures the working plan, semantic raw field values, selected
crop, tabs, and current year. It compares the affected persisted year, relevant
definitions and sowings against verified accepted data. Private owner-backed plans
also read the authenticated owner store; unchanged diagram XML is insufficient.
Restoration keeps the fresh editor's saved baseline, so recovered entries stay dirty.
Switching years checkpoints the new destination and cannot redirect an old draft. <!-- CHANGE -->

Recovery captures semantic fields, including unfinished task instructions, recipe
choices and companion layout; it never retains old control nodes. Restored fields
remain dirty until explicit Save. Editing a fresh form, explicit draft discard, a
successful superseding commit, project reload/close, or author change clears the
retained candidate. Explicit handoff saves before release. Access loss and concurrent
editor rejection do not retain drafts.
There are no recovery files, restart restoration, automatic merges, or automatic
submissions. <!-- CHANGE -->

Desktop operational diagnostics distinguish delayed heartbeat timers, stalled or
failed activity publication, and completed terminal cleanup. They contain bounded
event names, durations and loss codes, without draft values or object identities.
The heartbeat remains five seconds and offline expiry remains thirty seconds.
<!-- CHANGE -->

Signed activity snapshots retain a distinct claim generation for each acquisition.
Unrequested holds expose `expiresAt: null`; requested holds expose the five-minute
deadline measured from the request's original timestamp. Duplicate requests and
heartbeats cannot extend it; thirty-second offline expiry may end it sooner. Another window of the
same user may request release; the holding session cannot request its own release.
Release publications carry the observed `claimIds`; the service ignores an old
generation's release if a replacement acquisition now owns that target.
<!-- CHANGE: request-driven ownership uses the existing activity channel and protocol. -->

Offline expiry is terminal for a specific claim generation. Authorized devices add
immutable requests with `kind: "offline-expiry"` and `cancelledAt: null` to separate
signed maintenance snapshots in the existing activity directory. They take effect
immediately on receipt, independently of cross-device wall-clock differences, and
never appear as human viewing/editing sessions. Maintenance does not refresh the
holder's heartbeat. Failed witness writes remain retryable and block acquisition
until terminal evidence is durable. Restart and delayed owner heartbeats cannot
restore an expired generation. Confirmed loss discards unfinished entries and rolls back affected unsaved actions before a fresh edit can begin.
<!-- CHANGE: reuse signed requests and the existing loss/recovery boundary. -->

An explicit requester exit records cancellation timestamps in its signed snapshot.
Cancellation before that request's deadline withdraws it; cancellation at or after
the deadline retains terminal expiry evidence. Other requesters keep their original
deadlines. A missed heartbeat never cancels a request. Expired editors must release
their old generation before acquiring a fresh one, and delayed heartbeats cannot
restore it. Activity-service shutdown flushes pending window-exit publications.
Offline-expiry evidence is never cancelled by requester closure; shutdown also
flushes its maintenance snapshots. <!-- CHANGE -->

Network partitions can permit overlapping local work until release information
arrives. Sleep and stalled heartbeats can end a hold even when its editor still has
private work. Delayed delivery may leave less than five minutes of visible handoff
warning, and cross-device clock differences affect requested handoff deadlines.
Offline detection uses local monotonic receipt time. Existing content validation
and dependency-aware discard handle rejected work. All collaborating devices are assumed
to run the updated build; no migration or compatibility gate is introduced.
<!-- CHANGE: document the limits of advisory ownership. -->

## Editor contract

`Trellis.sharing.registerEditor(config)` accepts the existing domain capture/save/
discard callbacks plus:

- `element`: the editor element, or a function returning an element created later.
- `freeze(reason)`: invalidate pending domain work and block programmatic writes
  without closing the original editor or clearing its fields.

The returned handle exposes `frozen()`, `active()`, `acquire()`, `touch()`, and
`dispose()`, plus these lifecycle operations: <!-- CHANGE -->

- `checkpoint()` captures a clean baseline after initial rendering or a successful section transition.
- `dirty()` reports domain changes; `isDirty()` on the registration can supply an existing domain check.
- `commit({ closeAfter: false })` acquires access, calls the domain `save` callback, and completes only on success.
- `complete()` ends active editing, captures the committed baseline, and queues safe release through persistence.
- `transition(operation)` resolves the section's draft before invoking navigation. The window-wide `transitionEditor(operation)` also resolves a different editor.
- `restore(baseline)` on the registration restores a discarded draft without undoing earlier commits.

`registerObjectForm(config)` adapts known object-bound forms to the same baseline and
completion contract. Its capture excludes credentials, hidden fields, and file inputs.
New code supplies domain `capture`/`restore` callbacks where controls alone cannot
represent unsaved editor entries. These baselines are session-local and never persisted as recovery drafts. <!-- CHANGE -->

## Access loss and failures <!-- CHANGE -->

A fresh authoritative observation must confirm editing ownership or permission loss. A failed status read only reports unconfirmed status. Confirmed loss immediately invalidates affected editor handles, cancels native label submission, and resets or closes affected forms. Except for scheduler and year plan offline/handoff expiry described above, no draft is retained and no resume/copy/recovery actions are offered. <!-- CHANGE -->

Graph rollback uses `discard-holds` with the existing dependency/action closure. It waits for in-flight saves to settle, so already accepted work leaves the rollback set. Unrelated changes remain pending; discarded actions are removed from Undo/Redo. Late callbacks cannot publish as a discarded generation. <!-- CHANGE -->

A rollback failure blocks editing and saving, with Retry discard or Open latest saved version. Failed compensation still uses capture quarantine and read-only controls, but creates no editor snapshots. Replacing with the saved version uses the normal verified file lifecycle; failure retains quarantine. <!-- CHANGE -->

## No persisted garden drafts <!-- CHANGE -->

The former disk-backed private draft store, `recoveryAction`, persisted recovery adapters, startup chooser, and recovery-copy controls are removed. The scheduler/year plan adapters described above retain only current-session values. Garden-native draft writes and discovery are suppressed before loading or timers run. Existing files under `drafts-v3` and native sidecars remain on disk, unused. Ordinary draw.io documents retain native recovery. Reference persistence, remembered saved views, save-proposal staging, and project/coordinator repair remain separate and operational. <!-- CHANGE -->

Intentional author changes resolve active editor entries, then require Save changes, Discard changes, or Cancel while the outgoing author is still active. Save failure or cancellation prevents the switch. Forced revocation discards affected work. Deliberate close and logout retain the existing exit protections. <!-- CHANGE -->

## Validation

Regression coverage includes long idle periods, disconnected ownership, restart,
request cancellation and terminal expiry, distinct acquisition generations,
reordered status and claim replies, heartbeat races,
failed confirmation, intentional release, accepted saves, author teardown, discard races, native draft suppression, quarantine, and the
20-second quiet boundary. The native hold-countdown fixture also exercises trusted
Chromium input, search exclusions, copying, disabled Apply, Save shortcuts, and
preserved alert rendering.
<!-- CHANGE: cover request-driven expiry alongside existing loss recovery. -->

Use the existing garden-save-performance fixture for a roughly 2 MiB document.
Its scheduling wait is reported separately from save execution. The `--badges`
diagnostic measures activity and input/paint latency without requiring a content
acceptance. A longer quiet period reduces interruptions; it does not remove the
cost of document capture or persistence after a save starts. Crashes can lose all unfinished work since the last successful project save.

## Planting transaction rejection

Bed-first planting creation and generated tasks share one native transaction. A
permission rejection reports its recorded reason and preserves the scheduler entries;
a subsequent attempt recomputes creation against the live model. Native rollback
compensates generated tasks and board layout as well as the planting, removes the
failed Undo entry, and releases claims on IDs created and removed by that attempt. Task initialization
includes native lane reordering, checked through prior parent authority. It does not
confer task-movement permissions on existing objects. Reconstructing the before-state
must not restore newly inserted descendants while reversing an ancestor reorder.
<!-- CHANGE -->

Scheduler preflight checks the planting, linked tasks, affected main/linked boards,
and parent geometry explicitly. Pending local persistence alone is not an unfinished
editor conflict. Genuine conflicts identify the object and session rather than
suggesting another user must exist. <!-- CHANGE -->

## Actions on editing notices <!-- CHANGE -->

Blocked saves retain current-session conflict review, blocker details, release requests, and scoped access requests. Confirmed ownership loss discards affected unfinished work and reports that outcome. Internal transaction/repair copies have no draft-restoration UI. <!-- CHANGE -->
