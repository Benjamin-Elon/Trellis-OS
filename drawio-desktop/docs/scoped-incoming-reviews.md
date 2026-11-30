# Scoped incoming reviews and audited rejection

Incoming changes are already accepted shared content. Review decides whether an update needs attention and whether authorized owners/admins keep or reverse it; it does not delay publication.

## Authority and local freshness

Project administrators review the entire project. Owners review owned scopes. Managers/coordinators and gardeners review their assigned scopes, including inherited and active team grants. Other scopes and the viewer's own accepted changes update automatically.

Owners/admins can finalize shared Keep decisions. Managers/gardeners can refresh their own remembered views without finalizing the shared review. Cross-owner transactions and page/project structure require an administrator. Coordination rank does not confer moderation authority.

The native patch/acknowledgement path applies automatic updates. It retains unrelated unsaved content, selection, and undo, skips active editing targets, and rolls back failed acknowledgements. An already-current shared review does not make an object stale. The sharing API distinguishes stale `getPendingChanges()` from all `getReviewGroups()`.

## Accepted evidence and decisions

`trellis-change-reviews.js` derives evidence during acceptance of explicitly versioned new graph edits. Evidence contains original transaction IDs, authors, scope ancestry, object/child fingerprints, exact ordinary-content inverse patches, and dependencies. Historical records are not backfilled. Protected account, access, ownership-transfer, and business changes retain no generic inverse payload.

The signed `change-review` command accepts a fixed transaction selection, fresh preview token, action, optional reason, and stable batch identity. It never accepts caller-supplied inverse XML or authorization. The same reducer validates live coordinator acceptance and signed-tail replay. Commit checks current authority, affected versions, reservations, and holds again; remote activity checks derive targets from accepted evidence as well.

An edit by a different author supersedes earlier pending edits on overlapping logical objects/dependencies. No field-level merge is attempted. Consecutive pending edits by the same author can unwind newest first. A superseded earlier edit is a separate skip and does not prevent reversal of a later eligible edit by that author.

The coordinator first registers the complete actor/batch intent as a signed decision, then gives each independent group its own immutable receipt. Identical retries recover accepted outcomes, including after a checkpoint/restart; changing the intent under the same operation ID is rejected even for disjoint selections. Terminal records discard preimages, retain receipt identity, and only auto-finalize the exact accepted state. A later edit invalidates prior finalization even when content eventually returns to an identical hash.

Ordinary permission/domain validation still applies to inverse edits. The narrow page-container exception permits an active administrator to remove mechanical containers of a fully removed page during an audited structural reversal. It does not permit arbitrary root/layer editing or bypass validation of page content.

## Notifications and user actions

Rejection previews distinguish eligible and skipped groups. Owners/admins can reject a group or preview all currently unreviewed changes from an author. Reasons are optional. Uncertain UI retries retain the original operation ID and reason.

Successful inverse decisions create a durable, deduplicated notification for each original editor. Batch groups merge into one summary per editor. The existing Messages workflow inbox shows the reviewer, affected items, time, and reason, or **No reason provided**. It routes into the project review surface and acknowledges a versioned notice only for its recipient. Skipped/failed groups do not generate rejection notices.

Desktop message alerts use the existing opt-in setting and current identity/access checks. One desktop alert is emitted per editor/batch; later partial results update the same unread inbox summary. Offline editors discover durable notices when their authorized project state reconnects.

## Compatibility and validation

Synchronization contract revision **3** requires matching participant builds. Accepted review state also requires the `changeReviews: 1` coordinator extension for succession. Older content remains refreshable; generic rejection is unavailable without complete captured evidence.

Regression coverage includes role/team scope, deleted/restored content, new dependencies, same-author chains, intervening authors, protected transactions, structural reversals, stale previews, shared Keep, exact retry receipts, author notifications, active-edit deferral, patch rollback, and Chromium normal/narrow layouts. The native fixture captures rejection previews and the editor's notification under `.test-artifacts/explicit-refresh/`.
