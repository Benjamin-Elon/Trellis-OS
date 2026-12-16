# Contextual Quickstart content contract <!-- CHANGE -->

Quickstart serves people new to Trellis who understand basic gardening. A standalone guide must explain a non-obvious decision, dependency, consequence or difficult workflow. Button-label paraphrases, generic reminders to review/save, descriptions of Quickstart's own behavior and tutorial-credit instructions do not meet that threshold. <!-- CHANGE -->

The browser exposes **29 task guides and the Management navigation hub**, reduced from 57 standalone entries. Seven categories remain. The References manager and its standalone topic are retired; retained draft and approval controls live in editors and Messages. Native workflows retain editing, validation, permissions and save boundaries. <!-- CHANGE -->

Task-aware Quickstart retains these teaching explanations and semantic groups. Completion policies distinguish fresh field interaction, confirmed navigation and native operation success from explanation-only consequences. Explanatory groups do not require destructive actions or fictitious real-world activity. Automatic guidance and Help → Quickstart replace question-mark launchers. <!-- CHANGE -->

## Retained guides <!-- CHANGE -->

Each row defines the task and the uncertainty its guidance must resolve. Stable identifiers remain when the task survives. <!-- CHANGE -->

| Identifier | User task | Uncertainty resolved |
|---|---|---|
| `settings` | Configure garden and project | Shared city, future bed defaults, existing geometry and separate city-save boundaries. |
| `irrigation` | Connect a bed to a source | Configuration dependencies and connection warnings versus optional hydraulic analysis. |
| `irrigation-source` | Configure water supply | Compatible connector/size, available flow/pressure and connected-source locks. |
| `irrigation-bed` | Configure irrigated rows | Orientation, spacing, inlet/row parts and immediate field-save behavior. |
| `plan` | Save a year plan | Garden/year scope, growing assumptions, packages, dated demand and Plan Check. |
| `allocation` | Create a planting from demand | Saved positive demand, required defaults, available space and preview versus commit. |
| `scheduler` | Save a planting schedule | Method/recipe compatibility, dates/capacity, generated tasks and preview versus save. |
| `succession` | Inspect occupancy | Selection-relative visibility and navigation without changing dates. |
| `manual-succession` | Create a successor | Annual/date prerequisites, shared footprint and possible next-year timing. |
| `planting-overlay` | Inspect and adjust a planting | Task views, spacing drafts and turnover eligibility. |
| `recipes` | Reuse a task schedule | Compatibility, imported dependencies and snapshots retained by existing plantings. |
| `team` | Link roles and teams | Responsibility labels versus effective direct, inherited and team permissions. |
| `tasks` | Manage linked and recurring work | Date-filter visibility, generated fields and occurrence versus series consequences. |
| `equipment` | Define planning tools | Capabilities and planning assumptions versus owned stock and advisory suggestions. |
| `accounts` | Approve another computer | Active identity, pairing approval and separate project/synchronization status. |
| `access` | Join an invited project | Sender/project identity, pending approval and confirmed access before opening. |
| `people` | Share project areas | Recipient/device distinction, editing scope versus confidentiality and delivery versus approval. |
| `community` | Share a garden with a community | Admission review and community membership versus project access. |
| `sync` | Diagnose missing remote work | Local save, approved computers, pending operations and peer/coordinator recovery. |
| `messages` | Communicate and review requests | Project/community audience, shared/private participants, uncertain edits and workflow-specific review. |
| `exchange-overview` | Request seeds | Public terms, accepted quantities, agreement next actions and actual handover. Title: Request seeds. |
| `csa-overview` | Subscribe and collect | Pickup arrangements, pending enrollment and participant versus producer controls. |
| `inventory` | Update owner stock | Owner workspace, stock units, protected/reserved quantities and confirmed saves. |
| `exchange` | Manage owner trades | Owner authority, public offers, accepted terms, physical handover and pending operations. |
| `csa` | Manage a season | Saved plans, dated capacity, non-reserving pending requests and specific pickups. |
| `seed-listing` | Publish a seed offer | Source stock, public/private details, whole quantities, currency and pending publication. |
| `csa-publication` | Publish a season | Saved dated capacity, timezone/windows, share multipliers, prices and final commitments. |
| `management` | Navigate responsibilities | Project/community rank, area access and business ownership remain distinct. Navigation hub. |
| `manage-access` | Change effective access | Direct/inherited/team grants, pending requests and administration versus ownership. |
| `manage-community` | Administer a community | Directory/admissions versus permissions within gardens and effects of detachment. |

## Removed and consolidated entries <!-- CHANGE -->

Remove standalone Crop selection (`crop-picker`), User Preferences (`preferences`), Personal profile (`profile`), Details and comments (`details`), View options (`view`), API keys (`api-keys`), Updates (`updates`), Local database tools (`database`), Edit task card (`task-card`), Task instructions (`task-guide`), Request access (`access-request`) and Modules and organization (`module`). Garden projects (`projects`), History and changes (`history`), Structures (`structures`), Roadmaps (`roadmap`) and Beds and layout (`layout`) are also retired. Equipment planning remains available. Retired topics receive neither browser entries nor automatic standalone entry points. <!-- CHANGE -->

| Former entry | Destination |
|---|---|
| Garden overview (`garden`) | Creator layout walkthrough; planning-year scope beside the year control. |
| Project settings (`project-settings`) | Settings; city consequences remain beside city controls. |
| Exchange activity (`activity`) | Participant and owner agreement workflows. |
| Crop packages (`package-picker`) | Year planning package guidance. |
| Invitee orientation (`orientation`, `view-plan`, `view-plantings`) | Existing view-only journey prompts, with no copied authoring groups. |
| Invitation delivery (`share-delivery`) | People and sharing. |
| Add another computer (`sync-device`) | Accounts and devices; recovery stays in Sync. |

Preferences already explains immediate saving and personal reference city; profile already explains propagation and retries; database restore and API keys already explain consequences inline. Task editing now explains date shifting, instruction editing explains inheritance, comments explain shared content versus private drafts, and access requests explain pending approval beside their controls. Module deletion retains its existing cluster explanation. <!-- CHANGE -->

## Integration and compatibility <!-- CHANGE -->

`standalone` defaults to true. Crop and package pickers, invitation delivery and device pairing borrow their parent guide. Direct named requests for those internal topics leave the current interaction unchanged. Help → Quickstart resolves the active form or its owning session, then falls back to Browse help with or without an open project.

Native ownership markers identify the active workflow. Rebuilding a heading never adds a help button. The dashboard resolves Team and Tasks dynamically. A dashboard without an active topic lets the native workflow underneath it receive help. An irrigation HUD can transfer ownership only within the same live session and record.

The full walkthrough and contextual guidance use the same form policies. Progress is personal to the identity on this device. A stored completion is reconsidered when a role, form or route exposes an unlearned task. Changing a tab preserves a pending operation. Changing the identity, native visit or record invalidates it.

## Native evidence

- Planner tracks the selected crop, current demand route and actual Apply result. Allocation accepts a confirmed bed selection and a committed planting.
- Irrigation compares connected beds before and after a user operation. A pre-existing connection cannot satisfy an unrelated edit.
- Settings uses the native city picker and dimension parser. Scheduler review uses the confirmed Tasks tab transition. Preview and Save have independent success signals.
- Inventory obtains the guide independently of its storage adapter. CSA source inspection requires a successful preview for the same garden and year.
- Project invitation review follows the native dialog. Waiting, rejection and failed operations earn no acceptance credit. Native Occupancy selection and overlay activation retain separate evidence for the full succession exercise.

Displayed/spoken text uses the existing exact-text catalogs. Normal narration generation reuses identical recordings, adds missing recordings and retains historical assets. No audio cleanup or voice change is part of this work. <!-- CHANGE -->

## Validation <!-- CHANGE -->

Controller regressions cover absent launchers/browser entries, rejected opens preserving focus and browser state, reused panels, all four internal child handoffs, participant help without owner permissions, obsolete contextual progress and journey-only invitee stages. Existing owner/draft, authority, narration, companion and succession checks remain applicable. <!-- CHANGE -->

Native Electron checks exercise pointer/keyboard interaction, desktop/narrow screenshots, nested ownership, dismissal and retained graph/draft state. Automated narration checks verify exact-text coverage, decoding and playback; listening review remains necessary for pronunciation and naturalness before release. <!-- CHANGE -->

The preceding pruning pass passed all 136 combined Quickstart/controller and native-succession checks, 56 inline-editor owner checks and all eight Electron scenarios across the final runs and focused reruns. The broader owner/narration run passed 696 of 697 checks initially; its task-tools dropdown assertion passed isolated reruns both with and without the added inline note. Desktop and narrow screenshots were visually reviewed. <!-- NEW -->

Narration generation added 135 recordings while retaining historical assets. That pass’s asset check reused all 254 then-current exact transcripts and decoded all 578 bundled MP3s; loose and ASAR playback plus native guide playback/fallback passed. <!-- NEW -->

The further four-guide removal passed 139 Quickstart controller checks, all 260 Projects library checks and six native Electron companion scenarios. Desktop and narrow help-browser screenshots were reviewed. Coverage checks for that pass found recordings for all 242 then-remaining exact transcripts; all 578 historical recordings were retained without generating new audio. <!-- NEW -->

Removing contextual Beds and layout passed all 195 controller/dashboard checks and six native Electron companion scenarios. Shared-toolbar Garden → Team → Tasks → Garden transitions, creator layout recovery/completion and allocation’s Guide layout route were verified. Desktop and narrow browser screenshots were reviewed. All 239 remaining narration transcripts retain recordings among the existing 578 assets; no new audio was generated. <!-- NEW -->
