# Shared permission policy <!-- NEW -->

Users and collaboration replay share `js/trellis-permission-core.js`. The core accepts plain immutable snapshots, an actor ID and an explicit evaluation time. It performs no graph mutation, XML parsing, session lookup, storage access or clock reads. Browser and XML adapters own those responsibilities. <!-- NEW -->

## Project ownership

New garden projects have one or more **Project Owners**. Owners manage membership and all gardens, plans, purchases, inventories, Exchange and farm shares. In People & Access, promote an existing member with **Make Project Owner**. Removing ownership leaves any separately granted access intact. At least one active owner must remain. A suspended owner can have ownership removed before reactivation.

If the device hosting synchronization belongs to the person stepping down, keep it connected while another eligible device finishes syncing. Trellis waits for that device to confirm it can open the current project before it accepts the role change. If the change is declined, connect the other device and retry after it catches up.

A **Coordinator** manages content and access in assigned areas. A **Gardener** can cultivate permitted plots and work on eligible tasks. A **Visitor** can view the project. Planting ownership, authorship, the signer of each action and personal financial records stay individual. Community administration is separate.

The accepted roster carries `projectOwnership: 1` and the signed project state uses `ownerWorkspaceProtocol: 3`. The existing `admin` bit identifies Project Owners for this model. The protocol is fixed at creation. New writers declare the ownership version in their signed proposals. Projects created under earlier protocols retain separate administrators, garden owners and private accounts. Opening or sharing one leaves its model intact.

## Interfaces and authority <!-- NEW -->

- `snapshot({store, cells, memberships?, provisionalUsers?})` copies and freezes its inputs. Cells have page-qualified keys, parent keys, attributes and structural facts. Membership is calculated once from active role cards and active teams unless supplied by the trusted accepted-policy adapter. <!-- NEW -->
- `authorize(snapshot, actor, action, key, at)` returns `{allowed, reason}` for an existing Users action. `effectiveCapabilities` exposes the same ownership, preset and inheritance rules. Unknown actions and malformed policy fail closed. <!-- NEW -->
- `authorizePendingCreation(before, after, actor, action, key, at, options)` handles native preflight for objects absent from both prior content and accepted policy. It validates their actual pending creation chain against prior parent authority. Proposed ownership or grants cannot provide that authority; final whole-transaction and publication checks still apply. Graph adapters reconstruct the prior tree, including descendants inserted as one cloned subtree. A standalone graph's first page wrapper preserves logical object identity. <!-- NEW -->
- `validateTransition(before, after, actor, at, options)` validates every actual effect using prior authority. Its optional domain validators handle comments and independently validated reference fields. A proposed grant cannot authorize another effect in its own transaction. <!-- NEW -->
- `authority(snapshot, actor, key, at)` provides coordination priority only. A positive rank does not authorize a content change. <!-- NEW -->

The sharing adapter exposes the existing unsaved native edit list to this reconstruction. A creation can span subsequent commands before its first save completes; guards validate the combined actual proposal against accepted prior policy. Published, undone and rejected edits cease providing pending-creation facts. Revocation still applies immediately, including to unpublished objects. <!-- NEW -->

Scheduling a pending planting requires both valid native creation evidence and the normal `managePlanting` decision. Only validated new ancestry is projected onto accepted policy; proposed grants, account changes, memberships and edits to existing ancestors cannot supply management authority. Edit/Set schedule, Add Companion and Add Turnover therefore do not require an intervening project save. Their tooltips use the same read-only `getPermissionDecision(action, cell)` result as direct scheduler entry points, with existing date and annual-turnover restrictions preserved. Failed or outstanding saves retain creation evidence; Undo removes it and Redo restores it. <!-- CHANGE -->

Shared windows read accepted policy independently of their represented content. Freshness, activity reservations, graph locking and document availability remain operational checks outside the core. Existing Users methods compose these checks without changing their public interfaces. Activity uses the latest verified snapshot without reading XML or awaiting journal replay on its fast path. <!-- NEW -->

Team grants apply through current active membership. Stored `derived` per-user grant copies remain available to existing consumers but never independently grant permissions. Archived teams and inactive roles cannot retain access through stale copies. <!-- NEW -->

## Team membership and role cards <!-- CHANGE -->

`analyzeMembershipTransition(before, after, actor, at, {policy?})` is the pure membership preview and authorization boundary. It returns `{allowed, reason, memberships, accessChanges, automatic?}`. It resolves a card's garden through its actual team companion, checks role metadata against that relationship, and rejects duplicate user/garden associations across active and archived cards. Actual proposal fields are projected onto current accepted policy, so undisplayed grants and concurrently created cards participate in the decision; derived-mirror normalization cannot overwrite newer human grants in that projection. Team identities are unique, and secondary memberships cannot cross team modules. Whole-transition validation uses the same analysis, including publication, replay and restored proposals. No legacy repair or migration is provided. <!-- CHANGE -->

Membership changes require a project administrator or garden-wide access management in the prior policy. Non-admins must also manage access in every affected permission scope. Ordinary content editing, the card's ownership and permissions newly acquired by the proposal do not provide membership authority. Standalone teams require an administrator when Users are enabled. Proven invitation-generated cards remain part of their authorized acceptance operation. <!-- CHANGE -->

Native edits derive team mirrors before notification, then hold and reverse access-changing proposals before dirtying the file or recording Undo history. One modal shows team changes and effective permissions by person and scope, including Visitor/None; alternative grants that preserve access do not trigger a prompt. Acceptance checks the current document, actor, represented content and accepted policy before one atomic commit. Cancellation preserves the model and Undo/Redo history. Manual Undo/Redo and named history restoration use the same review; accepted remote application does not prompt recipients. <!-- CHANGE -->

Graph Copy, Cut, Paste, Duplicate and clone dragging reject the whole operation when a role card is present, including nested cards and incoming clipboard XML. These checks run before clipboard writes, paste counters or model mutations. Text editing retains its normal clipboard behavior. Generated and restored cards reuse the existing user/garden card; user linking rejects a second association instead of silently unlinking another card. <!-- CHANGE -->

## Validation and commands <!-- NEW -->

Native transactions, local publication, journal replay, conflict-resolution submissions and history restores use the shared policy. Validation checks the actual combined changes to ownership, access, content and structure. Internal-change flags do not exempt a transaction. Narrow generated planting presentation, role synchronization and roadmap navigation effects require their corresponding authorized source operation. Generated presentation cannot change endpoints, model types or hidden XML payloads. <!-- NEW -->

Permission-related setters clone XML before writing through the existing model transaction. This preserves genuine prior values for validation and undo. Invitation acceptance captures its proven actor and combines account and generated-role changes in one transaction. The existing authentication and invitation-delivery workflows remain in place. <!-- NEW -->

Invitation listing accepts an optional evaluation time and derives expiry without writing; filtering and projection use the same captured time. Persistent expiry and grant cleanup occur only during an authorized invitation command. Queries cannot cause permission changes or journal records. <!-- NEW -->

The comment validator is shared with Extra Info. Native commands enforce recent command timestamps; durable publication allows older authored timestamps because offline or continuous editing can delay saving. Future timestamps, impersonation, forbidden rewrites and retention violations remain rejected. Reference approval remains a separate mandatory domain validation, including for administrators. <!-- NEW -->

A save containing an unauthorized effect returns `PERMISSION_DENIED`, retains the complete proposal in private recovery and publishes no authorized subset. This check precedes independent conflict-group selection. Existing conflict review, activity coordination and private checkpoint queues remain separate. <!-- NEW -->

This development change updates protocol 3 semantics in place. Existing development journals are disposable, all collaborating builds must be updated, and no history migration or mixed-build compatibility is provided. <!-- NEW -->

## Team workspace

Select a team, a role or a combination within one Team workspace. Choose **Set Permissions** in the selection controls or the context menu. Selecting the workspace itself opens the full picker. The **Show team summaries** checkbox toggles temporary counts and membership labels while the selection controls are visible. These annotations never enter project XML. Zoom and pan reposition the controls. Escape dismisses them.

The editor separates each direct grant from the linked person's effective access. **None** removes the direct grant at that area. Other grants, parent areas, ownership and administrator access can still apply. Select a preset to review changes to the selected people and teams. For multiple areas, check the areas and use the controls above the tree. The review includes effective access changes, unchanged members and any garden role archival or restoration. Apply commits the batch in one edit. A change to the document or accepted policy invalidates a pending review. When a garden synchronizes individual grants to companion modules, the review names those modules and applies the synchronized grants once.

**Manage Members** searches the roster, including vacant and archived cards. **Manage Teams** links an existing user and manages secondary memberships. Move a card on the canvas to change its primary team. **Invite to garden** opens the existing Share workflow. Once the invitation is accepted, use the resulting role card to organize team membership. **Restore** reviews the previous garden preset before restoring an archived role.

**View Tasks** lists open work for the selected roles and teams, including secondary memberships. Shared tasks appear once in the total and once for each assigned role. The displayed date uses the assigned day, then the end date, then the start date. Undated tasks are unscheduled. In the Week assignment picker, **Add team** selects the team's current eligible roles without clearing other selections. Apply saves ordinary role IDs. Later team changes do not rewrite previous assignments. Warnings about completing work use the normal task movement decision and never grant access.

## Verification <!-- NEW -->

`trellis-permissions.test.mjs` shares fixtures between browser and main cores and exercises real replay. It covers user categories, ownership, task sources, inactive teams, stale derived grants, bundled changes, model-only attributes, nested XML values, scope boundaries, last-admin protection, comment restrictions on existing and newly created objects, delayed saves, generated children and input immutability. <!-- NEW -->

The native permission fixture uses production Graph and Users code with a signed collaboration store. It verifies native rejection, internal-flag rejection, permitted saves, forged-publication rejection, recovery retention, conflict-resolution rejection and permission revocation while the displayed XML remains stale. Existing real-model tests cover invitation-generated roles and coordinator role creation, archival and restoration. <!-- NEW -->

Run focused checks with `node --test test/trellis-permissions.test.mjs test/trellis-permissions-electron.test.cjs test/trellis-membership-electron.test.cjs test/trellis-users.test.cjs test/trellis-collaboration.test.mjs test/created-change-map-history.test.cjs`. The membership fixture covers real native transactions, guarded Undo/Redo and named-history review, root replacement, current-policy revocation, secondary teams, nested clipboard operations, the native invisible clipboard proxy and ordinary text copying. Activity/background-saving tests separately verify that stalled replay cannot postpone status or private recovery. <!-- CHANGE -->
