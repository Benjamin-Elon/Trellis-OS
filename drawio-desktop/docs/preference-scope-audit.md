# Trellis preference scope audit <!-- NEW -->

Trellis has nine groups of scope mismatches under the agreed ownership policy. The most consequential are garden year navigation and task-board presentation: both write personal viewing choices into document content. Other mismatches come from installation-wide stores, incomplete context keys, and project membership IDs being used where a portable identity is required. Accepted garden definitions, project climate, personal profiles, and device notification choices already have appropriate ownership boundaries. <!-- NEW -->

Audit date: **2026-11-26, UTC−08**. Evidence is from the current working checkout, including its pre-existing edits, rather than a clean release build. Base commit: `dad84425bc13c31dff61ba3e73f602e77f017e91`. This audit adds documentation and disposable evidence only; it does not repair application code or change public APIs. <!-- NEW -->

## Ownership policy <!-- NEW -->

| Scope | Meaning and default policy |
| --- | --- |
| **P — Portable user** | Follows an authenticated identity to its approved devices: profile, reference city, account acknowledgements, and message read/mute choices. <!-- NEW --> |
| **U — User on this device** | Local to one Trellis identity in one app/browser profile: theme, guidance, narration, filters, navigation, performance, display units, and convenience defaults. <!-- NEW --> |
| **D — Device** | Governs this installation or OS account: installed plugins, process startup, update policy, native window placement, and external-resource policy. “Device” here means this installation/profile, not every OS account on the physical computer. <!-- NEW --> |
| **S — Shared project or garden** | Defines accepted work: physical dimensions and scale, climate, calculation rules, task assignments, accepted catalogs, and authored diagram content. <!-- NEW --> |

Document, page, garden, board, object, and year identify the subject within a scope; they do not replace the user identity. A project membership ID is not a portable identity: [Users explicitly maps memberships to the active portable identity][users]. For a supported authenticated user, global personal controls must resolve the native identity even when no project membership is active. Truly signed-out use gets a separate anonymous bucket; unresolved identity stays transient. <!-- NEW -->

The governing distinction is **ownership plus effect**, rather than storage technology. A value in SQLite can be a creation source, a private draft, or a projection of accepted shared definitions. A value called “default” can either be a personal creation convenience or an authoritative calculation rule. Moving every default to personal storage would break reproducibility. <!-- NEW -->

## Prioritized findings <!-- NEW -->

“Confirmed” below means a traced active read/write path; runtime probes are identified separately. P1 means correct the shared-content boundary first. P2 means an ordinary scope or ownership defect. Recommendations about units and convenience defaults apply the policy selected for this audit. <!-- NEW -->

| Finding | Priority | Current mismatch | Evidence |
| --- | --- | --- | --- |
| **F01 Garden year navigation** | P1 | A personal year filter writes shared garden attributes and planting visibility; the same attribute also supplies new-planting defaults. | Full Dashboard/mxGraph probe plus [year writes][dashboard-year], [visibility][dashboard-visibility], [creation consumer][plant-year]. <!-- NEW --> |
| **F02 Task-board presentation** | P1 | Mode, selected period, lane visibility, paging, and repeat disclosure live in diagram XML. Suppressing Undo does not make them personal. | Complete Task Manager UI probe plus [view commands][task-view], [paging][task-paging], [repeat expansion][task-repeat]. <!-- NEW --> |
| **F03 Global personal controls use membership IDs** | P2 | Night mode, Show links, and Show authorship fragment one user's choices across projects; Home/theme can share one bucket between different authenticated identities. | Theme probes plus [theme][theme], [links][links], [authorship][authorship], [identity mapping][users]. <!-- NEW --> |
| **F04 Personal settings lack a user scope** | P2 | Year Planner navigation, scheduler lifecycle filter, planting-overlay lanes, and irrigation categories share settings between users. | Shipped-function probes plus [Year Planner][year-view], [filter][scheduler-filter], [lanes][plant-lanes], [categories][irrigation-category]. <!-- NEW --> |
| **F05 Context keys omit document or page** | P2 | Remembered task board and irrigation compact views can collide when contexts reuse membership/module IDs. Year Planner also omits these dimensions. | Key/persistence probes plus [board memory][dashboard-board], [compact views][irrigation-compact], [Year Planner][year-view]. <!-- NEW --> |
| **F06 Inherited personal settings are installation-wide** | P2 | Editor preferences, recent files, directories, and spellcheck are shared between Trellis users of the same app profile. | [Settings store][mx-settings], [settings consumers][mx-install], [recent files][recent], [directories][directories], [main-process options][electron-options]. <!-- NEW --> |
| **F07 Inherited view controls enter shared files** | P2 | Grid, guides, tooltips, connection controls, and fold-control visibility are serialized with the page. | Actual page-serializer probe plus [serializer][page-save], [actions][native-actions]. <!-- NEW --> |
| **F08 Display units and creation conveniences are shared** | P2 | Garden `unit_system`, preferred new-bed dimensions, and path snap presets are shared with collaborators and copied into templates. | [Settings write][garden-settings], [bed/path defaults][garden-defaults], [formatting][scale], [temperature conversion][bed-units], [template settings][reference-settings]. <!-- NEW --> |
| **F09 Personal task read acknowledgements enter shared files** | P2 | `task_seen_created_json` stores each viewer's acknowledgement in the shared board, rather than that identity's private metadata. | [Read/write path][task-seen]; compare [Member hub's portable read/mute records][member-preferences]. <!-- NEW --> |

### F01 Garden year navigation changes authored state <!-- NEW -->

**Trigger and consequence.** Click Previous year or Next year, or open Plan through the dashboard. `setToolbarYear` writes `current_year`; `applyYearVisibilityToModule` writes it again, sets `year_hidden`, and uses `model.setVisible` for plantings. A complete shipped Dashboard/mxGraph probe confirmed that Next year changes both `current_year` and canonical model XML. These are viewing actions, but they can enter saves and diagram history. The static path also shows that `getCurrentGardenYear` reads this shared attribute when initializing plantings. Another person's retained browsing year can therefore become a creation default. This last cross-user creation sequence was traced, not exercised between live peers. <!-- NEW -->

**Smallest safe correction.** Store selected year in U scoped by document/page/garden, defaulting to the current calendar year. Preserve the dashboard's `yearFilterChanged` event and its `{moduleCellId, year}` shape. Route Dashboard, Planner, Allocate, Task Manager, Succession, and new-planting year reads through the same local accessor. Capture an authored `season_start_year` only when creating or explicitly editing a planting. Project commercial-mode history and existing planting dates remain shared domain data. <!-- NEW -->

Use a local view projection for year visibility and `year_hidden`; do not replace real authored hidden state or serialize filter-generated visibility. Reuse the [local-view canonical/display boundary][local-canonical], extending its projection handling where necessary. Changing only the storage key leaves the model writes in place and is insufficient. <!-- NEW -->

**Acceptance.** Two identities on the same document select different years and retain them after reopening. Arrow navigation and opening Plan leave canonical XML, dirty state, Undo/history, attribution, and collaboration writes unchanged. Creating a planting captures the creating user's selected year. Current-view artwork may reflect the selected year, while saved/editable data retains all authored plantings. <!-- NEW -->

### F02 Task-board views are mixed with task data <!-- NEW -->

**Trigger and consequence.** Switch Full/Week, navigate the selected week/day, hide a lane, page a lane, or expand repeating tasks. Active paths write `task_view_mode`, `task_selected_day`, `task_selected_week_start`, `task_visible_lane_keys_json`, `task_page_anchor_card_id`, and `repeat_expanded` into XML values. The full Task Manager UI probe confirmed mode changes in board XML. `runKanbanViewNoUndo` trims Undo entries; it neither restores canonical XML nor journals all presentation mutations. Repeat expansion uses an ordinary model-value edit. <!-- NEW -->

**Smallest safe correction.** Introduce a local task-board view controller for U + document/page/board, with lane paging keyed by lane and repeat disclosure keyed by the existing series identity. Keep existing command entry points and make their readers/setters use this controller. Preserve session-only selected-backlog membership as personal state; it is already stored separately in memory. <!-- NEW -->

Extend the existing view-projection mechanics to retain authored parentage, visibility, geometry, styles, and values while rendering Week/paged arrangements. Preserve authored scheduling fields: `assigned_day`, workflow state, start/end, `schedule_order`, duration, breaks, work-hour rules, assignees, and deliberate diagram positions/sizes. `task_full_card_height`, lane width/height maps, and board height maps are currently authored sizing inputs; retain those inputs as shared content and isolate only their automatic view-dependent projections. A broad “move all task attributes locally” change would corrupt real scheduling. <!-- NEW -->

**Acceptance.** Each user can browse the same board independently, including in a read-only project. View changes cause no canonical edit or edit hold. Scheduling a card remains a shared, authorized, undoable action with unchanged day order and duration. Save, clone, refresh, Undo/Redo, repeat navigation, and editable export preserve authored state; visual export uses an explicit captured presentation. <!-- NEW -->

### F03 Global personal controls need portable identity resolution <!-- NEW -->

**Trigger and consequence.** The same identity has membership A in one project and membership B in another. Theme, link visibility, and authorship visibility use `user.id`, so the identity receives different preferences. Conversely, two projects that retain the same membership ID share a global key even if their identity linkage differs. At Home, theme's `shared` fallback does not consult the authenticated native identity. Probes confirmed both theme fragmentation and the shared fallback; links/authorship use the same deficient identity pattern by inspection. <!-- NEW -->

**Correction.** Resolve the active native portable identity before reading or writing these global U controls. Use proven `portableIdentityId` only as a fallback; a genuinely legacy account must include its document identity. Do not key global controls by project membership alone. Reuse the session readiness, generation guards, and identity subscription pattern already present in [performance preferences][performance] and [scheduler disclosures][scheduler-sections]. Retain existing getter/setter APIs and defaults. <!-- NEW -->

**Acceptance.** The same identity keeps its settings across projects on this device; another identity starts independently; authenticated Home, a project with no membership, signed-out use, and delayed identity discovery cannot alias each other. User changes and matching storage events repaint mounted controls without modifying drafts or the diagram. <!-- NEW -->

### F04 Singleton keys share personal choices between users <!-- NEW -->

| Control and current key | Confirmed behavior | Target scope |
| --- | --- | --- |
| Year Planner `trellis.yearPlanner.collapse.v1:<module>:<year>` | Stores tab, section disclosure, demand/self-sufficiency disclosure, and picker expansion without actor/document/page. | U + document/page/garden/year. <!-- NEW --> |
| Scheduler `trellis.scheduler.cropLifecycleFilter` | Crop and template picker callers reuse the same filter for everyone. | U, across projects on this device. <!-- NEW --> |
| Planting task overlay `trellis.vertexLinker.taskOverlay.collapsedLanes.v1` | Keys entries by lane key/label; a one-time loaded Map also survives user changes within that plugin instance. | U + document/page/source planting/lane. <!-- NEW --> |
| Irrigation `trellis.irrigation.connectionCombobox.collapsed.v1` | Group/category entries such as `partPicker:pipe` have no actor. | U + picker kind/category; no garden scope for this general picker preference. <!-- NEW --> |

**Correction.** Replace these keys with explicitly scoped namespaces and reload the matching state on identity/context changes. Keep each controller's existing defaults; Year Planner remains on crop setup, the scheduler filter defaults to all, and disclosures retain their existing default behavior. Retain failed writes in a cache scoped to the same actor/context. Capture the owner when opening a view; an old view must not submit state as a new user. <!-- NEW -->

**Acceptance.** Repeat the four probe scenarios with two users; also use two documents/pages with identical IDs and two plantings with the same lane label. Test open dialogs during a user switch, corrupt storage, unavailable storage, and storage updates from a second window. <!-- NEW -->

### F05 Contextual preferences require complete subject identities <!-- NEW -->

**Trigger and consequence.** Dashboard task-board memory keys contain only user ID and module ID. Irrigation BOM/catalog compact maps contain only user ID and module ID. If documents or pages reuse those IDs, one context adopts another's selection/compact view. This is a conditional collision, not a claim that normally generated IDs collide frequently. Copies, imported pages, and hand-authored fixtures supply the relevant cases. Probes confirmed that the keys cannot distinguish the contexts. <!-- NEW -->

**Correction.** Add document/page/garden or module identity, as applicable, after resolving U. For irrigation, preserve the current per-module granularity. Reuse non-creating document identity reads. If a document has no stable identity, keep preferences under a root-object session key rather than persisting under `document`, `session`, a title, or an empty ID. Reject stale selected board IDs using the current garden's eligible boards. <!-- NEW -->

Review [Roadmap's literal document fallback][roadmap-view] and performance's legacy `session` fallback at the same time. Normal supported Roadmaps have a generated `roadmap_document_key`; current portable performance sessions have a native identity. Their fallback exposure is an edge case, rather than another reproduced supported-workflow defect. [Last-garden memory][dashboard-garden] already includes document/page/user, but its save path requests `getDiagramKey({create:true})`; viewing should never create shared identity metadata merely to remember selection. <!-- NEW -->

**Acceptance.** Equal cell IDs across documents/pages remain independent. Rename preserves stable-document preferences; a newly identified duplicate starts independently. A raw file copy retaining the same document identity cannot be distinguished without an explicit document duplication operation—do not infer a new document merely from a pathname. Unsaved documents remain isolated in memory and viewing never dirties them. <!-- NEW -->

### F06 Split inherited installation settings by owner <!-- NEW -->

**Trigger and consequence.** User A changes an inherited editor option or opens/saves a file, then user B uses the same Trellis app profile. Both use `.drawio-config`, `.recent`, and directory keys, plus the global Electron spellcheck value. User B adopts A's choices and can see A's retained filenames/directories. This is a preference/history disclosure; it is not evidence that project authorization can be bypassed. <!-- NEW -->

**Correction.** Split the editor settings object by field ownership rather than moving the complete object. Keep installed plugin/configuration policy in D; store personal fields listed below in U. Scope recent-file lists and import/open/save/export/plugin-picker/role-image directories by user on this device. Make the local garden-projects folder a U path choice; filesystem access and project membership remain separate checks. Spellcheck becomes U and is applied to the active window/session. Keep update policy, backup policy, external Google Fonts permission, and OS startup in D. <!-- NEW -->

Bind settings readiness to native identity at startup; personal preferences must not first be applied or persisted through another user's global defaults. Options requiring reload, such as language/editor UI, retain their reload requirement. Reset personal preferences affects the current user only; installation/plugin configuration gets a separate explicit reset. Existing configuration JSON editing remains an installation operation and must not become a path to another user's personal bucket. <!-- NEW -->

**Acceptance.** Two users retain independent editor preferences, recent files, and paths across restart. Plugin loading and update/startup policy work before login. User reset leaves other users, credentials, recovery data, and device configuration intact. Multiwindow saves do not merge fields from another actor or overwrite a newer complete settings object with a stale one. <!-- NEW -->

### F07 Separate inherited editor aids from page artwork <!-- NEW -->

**Trigger and consequence.** Toggle guides, tooltips, connection arrows/points, grid visibility/snap spacing, or fold-control visibility, then save/reopen/share the page. Normal `saveViewState` writes `grid`, `gridSize`, `guides`, `tooltips`, `connect`, `arrows`, and `fold`. The isolated production serializer probe confirms these writes. Some export paths pass `ignoreTransient=true`; normal page serialization does not. <!-- NEW -->

**Correction.** Put these editing aids in U + document/page, with U defaults for a new page. Apply them after authored page state loads and on user changes, without model edits. Keep authored paper size, print scale, background/image, math rendering, adaptive artwork colors, and document font requirements shared. Keep page/paper visibility shared for now because current print/export behavior uses it to select artwork layout; splitting a future editor-only paper preview requires a separate explicit export setting. Grid artwork requested in a visual export must come from the export request/presentation snapshot rather than embedded editable XML. <!-- NEW -->

**Acceptance.** Users of the same file retain independent aids. Personal toggles work in a viewer and leave XML/Undo/history unchanged. Page setup and visual exports preserve the existing shared paper/scale/background semantics. Verify ordinary save, multipage save, duplicate-page, native export, and embedded editable XML paths. <!-- NEW -->

### F08 Separate display units and creation choices from physical meaning <!-- NEW -->

**Trigger and consequence.** One collaborator changes Garden Settings units or default bed/path presets. All collaborators receive those values, and template settings copy them. `unit_system` is also read by scale labels, margin input, bed temperature conversion, and irrigation dimensions. Existing coordinates and explicit `*_cm` values have canonical physical units, but the same unit choice selects different fallback new-bed/path sizes. Simply making the current string local without separating those fallbacks can change newly authored dimensions. <!-- NEW -->

**Correction.** Add one U display-unit choice used by all formatting/input-conversion consumers. Move `default_bed_width_cm`, `default_bed_length_cm`, and `default_path_<preset>_{width_cm,enabled}` into U + document/page/garden creation/snap preferences. Keep actual garden/bed/path dimensions, physical scale, module margin, soil/climate values, and saved planting/task calculation inputs shared. Templates copy accepted definitions and physical layout inputs, excluding the creator's personal display and convenience preferences. New objects capture the creating user's explicit canonical dimensions on commit. <!-- NEW -->

The task-type “default quantity basis,” work rates, climate defaults, crop method/spacing/yield defaults, and recipe assignments remain S: they select calculation rules. Equipment's “Display time in” selector already uses dialog state rather than rewriting its canonical hour values; do not confuse that selector with the shared calculation basis. <!-- NEW -->

**Acceptance.** Metric and imperial users see the same physical object; changing display units never edits XML or changes calculations. New-bed creation uses that user's scoped presets, then persists actual dimensions. Templates contain no personal preference records. Explicit calculation-default edits still use the existing proposal/acceptance boundary and affect only intended future consumers. <!-- NEW -->

### F09 Keep task read acknowledgements private to the user <!-- NEW -->

**Trigger and consequence.** Viewing a board/year calls `markBoardYearViewed`, which writes timestamps for that viewer into `task_seen_created_json` on the board. Entries are separated by project user ID when Users is enabled, so this does not mean all users share one read cutoff. The mismatch is the shared document destination: personal acknowledgement mutates collaborative content and travels with the board. <!-- NEW -->

**Correction.** Store these as P read acknowledgements in the current identity's private synchronized metadata, scoped by document/page/board/year. Reuse the signed, per-device record and monotonic merge pattern already used for Member hub reads. Merge cutoffs by maximum per subject; include unscheduled items as an explicit subject. Keep native notification delivery permission in U. Provide a main-process read/advance interface guarded by expected identity and session generation; renderer board viewing must not write a graph attribute. <!-- NEW -->

**Acceptance.** Reading on one approved device updates that user's cutoff on another device; another user remains unread. Marking read never changes XML, dirty state, Undo/history, attribution, or object permissions. Older concurrent cutoffs cannot erase newer acknowledgements, and arrivals after the captured cutoff remain unread. Offline storage failure retains a visible pending acknowledgement without reporting it as durably saved. <!-- NEW -->

## Inventory of active persisted choices <!-- NEW -->

Rows group values that share one owner, storage mechanism, and consumer boundary. Each row identifies its purpose, effective current scope, and recommended destination. Auxiliary recovery/caches and dormant stores follow separately. “Keep” means the ownership boundary is appropriate, not that every failure mode has native acceptance coverage. <!-- NEW -->

### Trellis interface preferences <!-- NEW -->

| Setting and purpose | Current storage and effective scope | Recommended scope and disposition |
| --- | --- | --- |
| Circle budgets and maximum expanded groups | `trellis.performance.v1:<identity>`; native identity, signed-out, or document-qualified legacy account; local browser storage. [Controller][performance]. | U across projects; keep. No shared circle-limit authority. <!-- NEW --> |
| Help visibility, Quickstart suppression, read-aloud, collapsed guide | `trellis.quickstart.v1:<identity>`; portable identity or document-qualified local account, signed-out bucket. [Controller][quickstart]. | U; keep. Narration opt-in stays local. <!-- NEW --> |
| Walkthrough completion/journey, contextual progress, management acknowledgement, guide position/offsets | Same Quickstart record, with contextual project/page/garden/year and workflow subjects. | U; keep; these are device-local guidance state, not proof of domain completion/authority. <!-- NEW --> |
| Scheduler crop-section expansion | `trellis.scheduler.cropSections.v1:<identity>`; global U for portable users, document-qualified legacy account, transient unresolved/signed-out state. [Controller][scheduler-sections]. | U; keep. <!-- NEW --> |
| Scheduler task-panel divider ratio | `trellis.scheduler.taskPanelRatio.v1:<identity>` with the same boundaries. [Controller][scheduler-panel]. | U; keep. <!-- NEW --> |
| Scheduler crop lifecycle filter | `trellis.scheduler.cropLifecycleFilter`; installation-wide. [Callers/read/write][scheduler-filter]. | U; F04. <!-- NEW --> |
| Night mode | `trellis.dialogNightMode.v1:user:<membership-id>` or `shared`. [Controller][theme]. | U keyed by portable identity; F03. <!-- NEW --> |
| Selection-link connector visibility | `trellis.showLinks.v1:<JSON user-id>` or anonymous. [Controller][links]. | U keyed by portable identity; F03. <!-- NEW --> |
| Authorship badge visibility | `trellis.objectAttribution:<membership-id>` or anonymous. [Controller][authorship]. | U keyed by portable identity; F03. Actual authorship remains S. <!-- NEW --> |
| Current-growth previews | `trellis.currentGrowth.v1:<JSON actor,diagram,page,garden>`; off by default, with session object fallback without diagram identity. Legacy harvest-outline keys are unused. [Controller][growth]. | U + document/page/garden; current contextual isolation is appropriate. <!-- CHANGE --> |
| Structure side-length labels | `trellis.structureSideLengths.v1:<JSON actor,diagram,page>`; root-object session fallback. [Controller][structure-lengths]. | U + document/page; keep current granularity. <!-- NEW --> |
| Native container folding | `trellis.local-folds.v1:<JSON document,user>`; entries keyed by page/cell. [Controller][local-key]. | U + document/page/cell; keep canonical/display separation. <!-- NEW --> |
| Planting circle/summary folding | `trellis.local-planting-folds.v1:<JSON document,user>`; page/cell entries, canonical planting projection. [Controller][plant-fold]. | U + document/page/planting; keep. Authored manual circle positions remain S. <!-- NEW --> |
| Object details visibility, size, placement side | `trellis.details.view.v1:<JSON diagram,page,user,cell>`; root-object session fallback. [Controller][details]. | U + document/page/object; keep. Details text/comments remain S; unfinished text is a private draft. <!-- NEW --> |
| Roadmap perspective, columns/scales/multiplier, cost/goal-marker visibility and pricing checkpoint | `trellis.roadmap.view.v2:<diagram,page,user,board>`; generated board document key fallback. [Controller][roadmap-view], [fields][roadmap-fields]. | U + document/page/board; keep. Eliminate literal `document` fallback persistence for identity-less malformed contexts. <!-- NEW --> |
| Year Planner tab/section/row/picker expansion | `trellis.yearPlanner.collapse.v1:<module>:<year>`. [Controller][year-view]. | U + document/page/garden/year; F04/F05. Add-crop tree is intentionally session-only. <!-- NEW --> |
| Planting task-overlay lane disclosure | Global `trellis.vertexLinker.taskOverlay.collapsedLanes.v1`; lane label/key entries. [Controller][plant-lanes]. | U + document/page/planting/lane; F04. <!-- NEW --> |
| Irrigation BOM compact view | Global `trellis.irrigation.bomDialog.compactView.v1` map; entries `user:module`. [Controller][irrigation-bom]. | U + document/page/module; F05. <!-- NEW --> |
| Irrigation catalog compact view | Global `trellis.irrigation.catalogManager.compactView.v1` map; entries `user:module`. [Controller][irrigation-compact]. | U + document/page/module; F05. <!-- NEW --> |
| Irrigation connection/part category disclosures | Global `trellis.irrigation.connectionCombobox.collapsed.v1`; picker/group/category entries. [Controller][irrigation-category]. | U + picker kind/category; F04. <!-- NEW --> |
| Last selected garden | `trellis.gardenDashboard.lastGarden.v1:<diagram>:<page>:<user>`; shared by module navigation and dashboard. [Dashboard][dashboard-garden], [Modules][module-garden]. | U + document/page; keep context, use non-creating reads and transient fallback. <!-- NEW --> |
| Last task board for a garden workspace | `trellis.gardenDashboard.workspaceTaskBoard.v1:<user>:<module>`. [Controller][dashboard-board]. | U + document/page/garden; F05. <!-- NEW --> |
| Projects list/card layout | `trellis.gardenProjects.layout.v1.<identity>` or signed-out. [Controller][home-layout]. | U; keep. <!-- NEW --> |
| Projects navigation tab/community | `trellis.gardenProjects.navigation.v2.<identity>`; reads old tab key as fallback. [Controller][home-navigation]. | U; keep scope. No new compatibility path is needed in remediation. <!-- NEW --> |
| Project detail disclosures | `trellis.gardenProjects.folds.v1.identity:<identity>` or signed-out; search overrides are temporary. [Controller][home-folds]. | U + group; keep. <!-- NEW --> |
| Garden browsing year and year-filter visibility | Garden `current_year`, descendant `year_hidden`, planting visible flags in model. [Controller][dashboard-visibility]. | U + document/page/garden with personal projection; F01. <!-- NEW --> |
| Task-board mode, period, lane visibility, page anchors, repeats | Board/lane/card XML attributes; no per-user layer. [Commands][task-view], [paging][task-paging], [repeat][task-repeat]. | U + document/page/board/lane/series as applicable; F02. <!-- NEW --> |
| New-task seen cutoffs | Board `task_seen_created_json`, map keyed by viewer/year. [Read/write][task-seen]. | P + document/page/board/year; F09. <!-- NEW --> |
| Garden display units | Garden `unit_system`, read by formatting and input conversion. [Settings][garden-settings], [scale][scale], [bed climate UI][bed-units]. | U, across projects; F08. <!-- NEW --> |
| Preferred new-bed dimensions and path snap presets | Garden `default_bed_{width,length}_cm`, `default_path_<preset>_{width_cm,enabled}`. [Readers][garden-defaults]. | U + document/page/garden; F08. Committed dimensions remain S. <!-- NEW --> |

### Identity and native-device choices <!-- NEW -->

| Setting and purpose | Current storage and effective scope | Recommended scope and disposition |
| --- | --- | --- |
| Personal display/contact profile, photo, crop/shape | Signed identity `metadata/profiles` records; paired devices and linked project profile snapshots. [Service][profile], [avatar routing][profile-avatar]. | P; keep. Public project snapshots are deliberately S. The older local avatar path is not the active native profile authority. <!-- NEW --> |
| Personal reference city | Signed identity `metadata/reference-city` records. [Library][reference-city]. | P; keep. It selects nearby-project discovery, not project growing climate. <!-- NEW --> |
| Terms acceptance, username/password/device approvals | Signed identity metadata and authenticated identity events. [Identity service][identity]. | P account/legal/authentication state, not UI preferences; keep separate from project commercial classification. <!-- NEW --> |
| Keep me logged in | Encrypted installation-local `remembered-session.json`; one remembered active identity. [Service][remember-login]. | U credential policy for this device, with one active-session slot; keep. It must not follow identity metadata to another device. <!-- NEW --> |
| OpenAI/FDC keys | Encrypted `<identity>/api-keys/<provider>.json`, outside synchronized metadata. [Store][api-keys]. | U credentials; keep. Source inspection uses no credential values. <!-- NEW --> |
| Gmail connection for sending reviewed invitations | Protected `<identity>/gmail.json`, outside synchronized identity metadata. [Service][invite-mail]. | U credential/connection; keep. <!-- NEW --> |
| Member hub desktop notifications | Protected local outbox state has `owners[identity].desktop`, default false. [Controller][member-state]. | U; keep; read/mute choices use a different portable path. <!-- NEW --> |
| Member conversation read/mute choices | Signed identity `metadata/member-preferences/<device>.json`, merged across approved devices. [Records][member-preferences]. | P + conversation; keep. Per-device record files do not imply device-only semantics. <!-- NEW --> |
| Grand Exchange desktop notifications | Dedicated `trellis-exchange-notifications` Electron store, key derived from identity ID, default false. [Controller][exchange-notifications], [store construction][exchange-store]. | U; keep. Alert baselines and session checks are delivery state. <!-- NEW --> |
| Background sharing pause, per-project local replicas/offline choices | Identity-specific local transport registry/profile and local-source metadata. [Pause][sync-pause], [local sources][local-source]. | U + project/identity; keep local operational scope. Signed backup/seed consents remain explicit device participation facts. <!-- NEW --> |
| Start sharing at OS login | OS-account startup registration for this installed executable. [Policy][startup]. | D; keep. One user's logout must not delete another configured transport's installation startup policy. <!-- NEW --> |
| Local garden-projects folder | Electron `trellis.localGardenProjectsFolder`, one installation-wide root. [Construction][local-folder]. | U path preference; F06. Actual files are authored content, with their own access checks. <!-- NEW --> |
| Spellcheck | Electron `enableSpellCheck`, global runtime value/store. [Read][electron-options], [write][electron-option-writes]. | U; F06. <!-- NEW --> |
| Store backup copies | Electron `enableStoreBkp`, global runtime value/store. [Options][electron-options]. | D backup policy; keep. This governs preservation of local files, not shared planning calculations. <!-- NEW --> |
| External Google Fonts access | Electron `isGoogleFontsEnabled`, global runtime value/store. [Options][electron-options]. | D external-resource policy; keep. Referenced fonts in an authored document remain S. <!-- NEW --> |
| Update checks | Electron `dontCheckUpdates`, installation-wide. [Update policy][updates]. | D; keep. <!-- NEW --> |
| Native window bounds/maximized/fullscreen | Electron `lastWinSize`, installation-wide. [Window persistence][window]. | D; keep as native device/monitor placement. In-editor panel layout is U. <!-- NEW --> |
| AI generation model and reasoning effort | `trellis_seed.config.json`, read by main-process crop/city generation. [Consumers][generation-config]. | D operator configuration; keep. Generated crop/climate records become S only through their normal explicit acceptance. <!-- NEW --> |

### Inherited drawio choices <!-- NEW -->

All settings fields below currently share [the `.drawio-config` object][mx-settings] (or the selected editor-theme/configuration namespace). That namespace is not tied to Trellis login. Fields are split below because they must not all move together. <!-- NEW -->

| Setting fields or store and purpose | Current effective scope | Recommended scope and disposition |
| --- | --- | --- |
| `language`, `ui`, `darkMode`, `highContrast`, `sketchMode` | D editor appearance/language; startup and runtime consumers in [EditorUi][mx-appearance]. | U; F06. Preserve existing restart requirements. <!-- NEW --> |
| `formatWidth`, `compactMode`, `pages`, `pagesVisible`, `sidebarTitles`, `search`, `isRulerOn` | D panel/tab/palette/ruler presentation. [Installation][mx-install], [page tabs][page-tabs]. | U; F06. `pagesVisible` controls editor page navigation, distinct from authored paper setup. <!-- NEW --> |
| `gridColor`, `darkGridColor`, `enableAnimations` | D drawing-aid appearance and UI animation. [Consumers][mx-install]. | U; F06. <!-- NEW --> |
| `recentColors`, `customFonts`, `libraries`, `customLibraries` | D authoring convenience/history and loaded personal libraries. [Fields][mx-settings], [live consumers][mx-install]. | U; F06. Fonts/library content actually embedded or referenced by an authored diagram remain S. <!-- NEW --> |
| `createTarget`, `resizeImages`, `defaultEdgeLength`, `unit` | D creation/input conveniences. [Fields][mx-settings], [advanced defaults][mx-advanced]. | U; F06. The actual resulting edges/image dimensions remain S. <!-- NEW --> |
| `pageFormat` | D default paper format for new documents; existing pages store their own dimensions. [Default][mx-settings], [page serializer][page-save]. | U creation default; F06. Existing page size/print scale remains S. <!-- NEW --> |
| `showStartScreen`, `autosave`, `autosaveDelay`, `draftSaveDelay`, dismissal `close<id>` fields | D workflow/recovery timing and notice history. [Defaults][mx-settings], [advanced reads][mx-advanced], [dismissals][mx-dismissals]. | U; F06. A draft's recovery ownership is a separate matter. <!-- NEW --> |
| `plugins`, `.configuration` or selected configuration namespace | D installed extensions and operator configuration. [Fields][mx-settings], [configuration/reset][mx-reset]. | D; keep. Do not make required plugins disappear at logout or user switch. <!-- NEW --> |
| `.recent` and type-suffixed recent lists | D filenames, paths and open history. [Read/write][recent]. | U; F06. Filter entries for current reachability/authorization when displayed. <!-- NEW --> |
| `.lastOpenDir`, `.lastSaveDir`, `.lastImpDir`, `.lastExpDir`, `.lastPluginDir`, `.trellisRoleImageDir` | D native dialog starting directories. [Native file dialogs][directories], [export dialog][export-directory], [role-image picker][role-directory]. | U; F06. Absolute paths never belong in portable metadata. <!-- NEW --> |
| `grid`, `gridSize`, `guides`, `tooltips`, `connect`, `arrows`, `fold` | S page XML/view-state fields. [Serializer][page-save], [actions][native-actions]. | U + document/page; F07. <!-- NEW --> |
| Paper size/scale, page layout visibility, background/image, math, shadows, adaptive artwork colors, external font requirements | S authored page state. [Serializer][page-save]. | S; keep current artwork/print behavior. <!-- NEW --> |

### Shared configuration and accepted domain data <!-- NEW -->

These are the main reverse-direction checks: data that would be unsafe to leave solely in one user's local defaults or move into personal preferences. <!-- NEW -->

| Shared information and purpose | Current authority and local-source distinction | Disposition |
| --- | --- | --- |
| Garden names, actual dimensions, module margin, authored beds/paths/structures | Model attributes, geometry and styles; physical conversions use canonical units. [Settings][garden-settings], [scale][scale]. | S; keep. Separate only the viewing/creation choices in F08. <!-- NEW --> |
| Project growing location, captured climate/version, city catalog | Project metadata and captured planting/reference contexts. Personal reference city has its own identity records. [Settings behavior][settings-doc], [project location][project-location]. | S; keep. A local personal city must never activate project climate implicitly. <!-- NEW --> |
| Commercial/noncommercial mode, year-effective history, organisation | Administrator-controlled project metadata; separate from each person's signed acceptance. [Contract][settings-doc]. | S; keep. <!-- NEW --> |
| Plants, varieties, growth stages, cities/weather, recipes, task types, equipment/irrigation catalogs | Accepted immutable reference store embedded in the diagram; read-only materialized SQL views. [Initialization][reference-init], [database boundary][reference-db]. | S; keep. No confirmed accepted-definition authority trapped in the local SQLite defaults database. <!-- NEW --> |
| Crop method/spacing/yield/lifecycle defaults, climate rules, recipe assignments | Garden reference catalogs/proposals; consumers retain captured versions. [Reference save boundary][reference-save], [default writers][scheduler-defaults]. | S calculation rules; keep. These are not personal “remember my last form value” settings. <!-- NEW --> |
| Year plans, demand, household targets, packages, CSA/sales configuration | Plan persistence/owner workspace; serializes domain state. [Persistence][plan-save], [serializer][plan-strip]. | S or the existing owner-workspace draft authority; keep. `cropFilterId` is stripped and is not a shared preference defect. <!-- NEW --> |
| Tasks, assignees, progress, actual work, assigned day, schedule duration/order, work-hour rules, breaks | Task domain attributes and authorized command/transaction paths. [Attributes][task-attributes], [commands][task-view]. | S; keep. Separate task presentation with F02. <!-- NEW --> |
| Roadmap deadlines, dependencies, costs/prices and linked tasks | Authored graph domain data; personal roadmap scale/cost visibility uses a separate projection. [Projection][roadmap-canonical]. | S; keep. A “show cost” checkbox does not own the cost values. <!-- NEW --> |
| Ownership, memberships, grants, signed invitations, inventory and exchange agreement/fulfillment state | Existing document/private-channel/domain authority, not local UI preference records. [Users][users], [exchange operation tracking][inventory-tracking]. | Preserve existing authority; no preference-scope move. <!-- NEW --> |
| Local SQLite creation catalog and database restore selection | Installation-local database supplies a creation snapshot; accepted views cannot write that file. [Default source][sqlite-defaults], [projection service][reference-db]. | D source catalog is appropriate. Creation must capture definitions into S before operational use. <!-- NEW --> |

## Recovery caches and inactive paths <!-- NEW -->

| State inspected | Classification and audit conclusion |
| --- | --- |
| IndexedDB `trellis-reference-drafts` | Private unsent drafts keyed by diagram/page/garden/actor; context and permission checks reject stale work. Correct U + subject recovery boundary, not a catalog mirror. [Key/guards][reference-drafts], [store][draft-store]. <!-- NEW --> |
| `trellis.details` comment drafts and pending actions | Private unfinished content uses the details subject identity and per-owner guards. Shared committed comments remain on their objects. Keep draft recovery separate from view reset. [Draft handling][comment-drafts]. <!-- NEW --> |
| Exchange public/trade/message operation trackers | Local operation IDs track already submitted requests and retries; they are not settings. Do not delete them on preference reset or change their owner merely to unify keys. [Tracking][inventory-tracking]. <!-- NEW --> |
| Projects snapshot cache | `trellis.gardenProjects.snapshot.v1.<identity>`; bounded identity-local display cache. Correct local scope; cached membership data is not current authorization. [Cache][home-cache]. <!-- NEW --> |
| Drawio document drafts/storage files | Recoverable authored work, not preferences. Existing draft ownership/close/recovery policies remain separate. [Draft classification][draft-policy], [storage abstraction][storage-files]. <!-- NEW --> |
| Field counters, debug switches | `trellis.field.counter:<device>:<window-source>`, `trellis_users_debug`, `trellis_bed_fit_debug`, and Allocate diagnostics are local operational/debug state. D is appropriate; no user-facing preference finding. [Counter][field-counter], [diagnostics][allocate-review]. <!-- NEW --> |
| Allocate review suppression | `trellis.allocate.reviewSuppressed.<plant>\|<variety>\|<method>` helpers lack user/context, but `isReviewSuppressed` and `setReviewSuppressed` have no active call sites in the current file. Dormant potential defect, excluded from confirmed findings. [Helpers][allocate-review]. <!-- NEW --> |
| Old splash avatar keys | Local `trellis.splash.avatar.v1[:identity:<id>]` remains in fallback/migration helpers. Native profile UI routes identity avatars through the signed profile adapter. Do not report all avatars as device-only based on the older key. [Routing][profile-avatar], [fallback][splash-avatar]. <!-- NEW --> |
| Old local license wizard record | Identity-aware wizard reads the supplied identity license before its older local-storage fallback. Personal acceptance is not an installation-wide preference in the supported native path. [Branch][license-fallback]. <!-- NEW --> |
| Settings version, `configVersion`, `isNew`, open counters and plugin startup markers | Schema/startup bookkeeping rather than personal choices. Retain appropriate installation/schema bookkeeping; obsolete `lastAlert`/`scratchpadSeen` fields are deleted by the parser. [Defaults/parser][mx-settings]. <!-- NEW --> |
| Cloud-provider tokens and provider picker caches | Inherited draw.io connector authentication/cache state, not Trellis preferences. No account connection or token contents were read. Supported native Trellis credentials use the explicit identity stores above. A separate provider-identity integration would need its own authentication scope review. <!-- NEW --> |
| Session-only controls | Equipment time display, searches, temporary help disclosures, selected task backlog, zoom/scroll, and hidden-tag filters are held in dialog/page memory where traced; absence of durable persistence is not itself a wrong shared scope. Reset or sign-out must still retire stale in-memory owners. [Equipment display][equipment-units], [backlog][task-backlog], [page state][page-view]. <!-- NEW --> |

## Remediation sequence and interfaces <!-- NEW -->

1. **Create one non-mutating identity/context resolver.** Reuse the proven native-session readiness and generation handling from performance/scheduler controllers. A proposed `TrellisPreferenceScope.install(ui)` supplies `get()` and `subscribe(listener)`. Its snapshot contains `ready`, actor identity, session generation, stable document/page IDs when available, and a session-root identity when persistence is unsafe. It must not create diagram metadata, infer identity from a display name/email, or grant permissions. Use it for scope construction; keep feature validation and behavior in existing controllers. <!-- NEW -->
2. **Repair shared-content writes first.** Implement F01/F02 with the existing canonical/display projection machinery, plus F07 page-state handling. Add feature-specific view controllers rather than a generic settings framework. Keep the current external Dashboard events and feature getter/setter entry points. Prove save/export/refresh invariants before changing defaults or menus. <!-- NEW -->
3. **Repair personal keys and lifecycle.** Apply F03–F05 to existing controllers. Global keys use portable identity; contextual keys append stable subject IDs. Retire the old keys from reads and writes. Use default values for the new namespaces. No migration, dual reads, compatibility adapters, adoption prompts, or bulk deletion of unrelated storage. <!-- NEW -->
4. **Split inherited settings and units.** Implement F06/F08 by explicit field allowlists and existing conversion helpers. Main-process personal reads/writes validate expected identity and session generation; native windows apply the matching user's spellcheck/options. Keep process policies in D and calculation data in S. Update templates and Settings labels to identify personal versus shared effects. <!-- NEW -->
5. **Move task acknowledgements to identity metadata.** For F09 add a bounded main-process API with conceptual operations `readTaskViews({expectedIdentityId, generation, documentId, pageId, boardId})` and `advanceTaskView({...subject, year, through})`. Reuse the identity signing/merge mechanism; return only that identity's records. Keep activity/notification settings independent. <!-- NEW -->
6. **Document and verify each boundary.** Update settings, view-control, identity/profile and task documentation to match actual ownership. Some older prose still describes membership-ID scope or device-local avatars; current native behavior and this policy take precedence. Deliver fixes in the groups above so projection changes, key corrections and account metadata can be reviewed independently. <!-- NEW -->

The proposed resolver is justified by repeated identity readiness, native subscriptions, file/page context and cache invalidation across several controllers. A generic preference schema/registry or a new portability subsystem is unnecessary for this remediation. An alternative of keeping every browser/Electron value device-wide would be simpler but retains cross-user leakage; synchronizing all preferences would incorrectly carry hardware limits, paths and layouts between devices. <!-- NEW -->

## Verification and limitations <!-- NEW -->

### Completed checks <!-- NEW -->

- **313 existing tests passed**, with zero failures, skips or cancellations, across Settings, performance, Quickstart, canvas controls, native folding, planting-local views, API keys, Year Planner, object details, identity service, Member hub service, and Exchange inbox. The identity and Member hub suites include paired-device profile/read/mute behavior using isolated service fixtures. [TAP evidence][focused-evidence]. <!-- NEW -->
- **11 audit probes passed.** Eight verify key/owner defects using shipped functions extracted by AST boundaries; two execute complete Task Manager and Dashboard controllers in existing isolated hosts; one executes the actual inherited page serializer. No installed user profile was loaded. The Task Manager host uses a model fixture; the Dashboard host uses shipped mxGraph. [Probe source][probe-source], [results][probe-results], [log][probe-log]. <!-- NEW -->
- A broader six-file domain/view run exposed **four reference-editor failures** before it stopped progressing and was interrupted. Each recorded failure attempted `.click` on an unavailable control in optional recipe/default workflows. This run is incomplete and is not counted as a passing regression campaign. [TAP evidence][domain-evidence]. The bounded reproduction outcome is recorded below. <!-- NEW -->
- An isolated repeat of those four reference-editor cases finished in **11.17 seconds with all four failures reproduced**, no skips or cancellations, under a 60-second file bound. The errors occur at test lines 396, 420 (plant and variety cases), and 470; asynchronous DOM cleanup errors were also reported after two failures. An earlier 10-second bound timed out and is not used as reproduction evidence. [Repeat results][reference-failures]. <!-- NEW -->

Run these commands from `C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop` to reproduce the definitive checks. The audit probe is a disposable script under `.cache`; it extracts the current shipped declarations and uses the existing test hosts. <!-- NEW -->

```powershell
node --test --test-concurrency=2 --test-reporter=tap test/trellis-settings.test.cjs test/trellis-performance.test.cjs test/garden-quickstart.test.cjs test/canvas-view-controls.test.cjs test/trellis-local-view.test.cjs test/planting-local-view.test.cjs test/trellis-api-keys.test.cjs test/year-planner.test.cjs test/object-details.test.cjs test/trellis-member-hub-service.test.mjs test/trellis-exchange-inbox.test.mjs test/trellis-identity.test.mjs # NEW
node .cache/preference-scope-audit/probe.cjs # NEW
node --test --test-timeout=60000 --test-concurrency=1 --test-name-pattern="optional new recipes save with plant defaults|allocation accepts scoped (plant|variety) defaults|garden and project holds block optional recipe saves" test/trellis-references-ui.test.mjs # NEW
```

### Outstanding verification <!-- NEW -->

- Packaged Electron behavior, native OS notification delivery, a complete live multi-peer campaign, and physical-device portability were not run for this documentation-only audit. DOM/model and service fixtures do not establish native visual or release acceptance. Existing passing tests also assert some current membership-ID and shared-task-attribute behavior; those assertions must change when implementing the agreed scopes. <!-- NEW -->
- The four reference-editor failures and incomplete broader run limit confidence in optional calculation-default UI flows. They do not negate the traced accepted-reference ownership boundary. No application/test-source repair or baseline comparison was performed, so these failures are not labeled pre-existing or caused by a preference change. <!-- NEW -->
- The report inventory covers active persisted choice families in the Trellis plugins, Trellis renderer/main modules and inherited editor settings/page persistence. It classifies known support/recovery/inactive paths separately; it is not an audit of every optional third-party draw.io plugin or cloud-provider account. <!-- NEW -->

### Required acceptance matrix for fixes <!-- NEW -->

| Scenario | Required result |
| --- | --- |
| Same identity in two projects with different memberships | Global U choices match on this device; contextual choices match only their intended subject. <!-- NEW --> |
| Two users, Home with no membership, signed-out, delayed identity | Independent buckets; pending identity never writes into another resolved owner. Late saves from an old generation are rejected. <!-- NEW --> |
| Same IDs on different documents/pages; unsaved roots; renamed/copied projects | Contexts remain isolated; stable rename retains preferences; identity-less views stay transient; a true duplicate gets a new document identity through the existing duplication workflow. <!-- NEW --> |
| Multiple windows and concurrent edits | Matching U controls receive storage invalidation; in-memory caches reload. Concurrent record writes do not silently lose unrelated fields. Closing one window does not clear another user's state. <!-- NEW --> |
| Corrupt/unavailable storage and restart | Validate fields independently; apply defaults or scoped session values; surface a failed durable save where the controller promises persistence. Do not transfer a failed-write cache to another actor. <!-- NEW --> |
| Read-only and ordinary editing | View actions require no write permission/hold and produce no XML, dirty, history, Undo, attribution or collaboration edit. Authored changes retain their existing permission and transaction checks. <!-- NEW --> |
| Save, clone, duplicate, refresh, Undo/Redo, restore | Canonical authored content is invariant under viewing, and personal projection is reapplied after real authored changes. Deliberate geometry edits remain authored. <!-- NEW --> |
| Image/PDF/current-view export versus editable payload | Artwork captures the intended local view; saved files and embedded editable XML contain authored content. Other users' presentation is never baked into shared state. <!-- NEW --> |
| Second approved device | P profile/reference-city/read/mute state follows identity; U settings, credentials, paths, hardware budgets and native notification permissions do not. Revoke/login changes fence stale reads/writes. <!-- NEW --> |
| Personal reset versus installation reset | Current user's preference reset excludes other users, credentials, drafts, operation IDs, accepted data and device policies. Device/configuration reset is a distinct explicit operation. <!-- NEW --> |

### Weaknesses failure modes and edge cases <!-- NEW -->

- **IDs are necessary but not sufficient.** Reusing a document identity in an external file copy can intentionally retain subject keys. Random IDs reduce accidental collisions but cannot substitute for omitted document/page dimensions. <!-- NEW -->
- **Presentation can change more than attributes.** Task/year views mutate visibility, parentage, geometry and styles. A key-only fix or Undo suppression leaves shared artifacts. Projection rollback, serialization, clone and exception paths must all use the same authored base. <!-- NEW -->
- **Defaults can carry calculation meaning.** Display units, creation dimensions, work quantity bases and climate rules look similar in Settings. Tests must compare physical/calculated outputs before and after a preference change, rather than merely checking a local-storage key. <!-- NEW -->
- **Caches and live forms can outlive their owner.** Home disclosures/layout, Roadmap view cache, details, and singleton lane state do not all subscribe to cross-window changes equally. Make invalidation explicit, capture owners for deferred writes, and retire stale windows/forms on identity/context change. <!-- NEW -->
- **Personal state does not establish authority.** Guide completion, notification opt-in, cached project lists, read cutoffs and last-selected IDs cannot grant project access or substitute for accepted plans/reference pins. <!-- NEW -->
- **No compatibility is intentional.** Corrected namespaces begin at defaults; old records are not attributed to the first user who opens them. This causes preference resets but avoids guessing their owners. It does not authorize deleting recovery data or altering existing accepted domain values. <!-- NEW -->

<!-- NEW: Source links and final verification metadata are generated against the audited checkout below. -->

[users]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Users.js:713>
[dashboard-year]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Dashboard.js:812>
[dashboard-visibility]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Dashboard.js:629>
[plant-year]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Planting_Group.js:688>
[local-canonical]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/trellis-local-view.js:267>
[task-view]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Task_Manager.js:5786>
[task-paging]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Task_Manager.js:3225>
[task-repeat]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Task_Manager.js:5724>
[performance]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/trellis-settings.js:9>
[quickstart]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Quickstart.js:86>
[scheduler-sections]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Scheduler_Dialog.js:2563>
[scheduler-panel]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Scheduler_Dialog.js:5404>
[scheduler-filter]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Scheduler_Dialog.js:2635>
[scheduler-defaults]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Scheduler_Dialog.js:13181>
[theme]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_UI_Cleanup.js:117>
[links]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Vertex_Linking_Standalone.js:838>
[authorship]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/trellis-object-attribution.js:18>
<!-- CHANGE: reference the current-growth preference controller. -->
[growth]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Planting_Group.js:12241>
[structure-lengths]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Structures.js:22>
[local-key]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/trellis-local-view.js:193>
[plant-fold]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Planting_Group.js:11997>
[details]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Object_Details.js:47>
[roadmap-view]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Roadmap_Manager.js:300>
[roadmap-fields]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Roadmap_Core.js:63>
[roadmap-canonical]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Roadmap_Manager.js:350>
[year-view]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Year_Planner.js:270>
[plant-lanes]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Planting_Group.js:9356>
[irrigation-bom]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Irrigation_Planner.js:5587>
[irrigation-compact]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Irrigation_Planner.js:6235>
[irrigation-category]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Irrigation_Planner.js:9292>
[dashboard-garden]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Dashboard.js:1013>
[dashboard-board]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Dashboard.js:1066>
[module-garden]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Modules_Standalone.js:4175>
[home-layout]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/trellis-garden-home.js:643>
[home-navigation]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/trellis-garden-home.js:633>
[home-folds]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/trellis-garden-home.js:560>
[home-cache]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/trellis-garden-home.js:1271>
[profile]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/src/main/trellis-identity-service.js:127>
[profile-avatar]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/trellis-profile-ui.js:120>
[splash-avatar]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/trellis-splash.js:684>
[reference-city]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/src/main/trellis-garden-library-service.js:104>
[identity]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/src/main/trellis-identity-service.js:40>
[remember-login]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/src/main/trellis-identity-service.js:183>
[api-keys]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/src/main/trellis-api-key-store.js:8>
[invite-mail]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/src/main/trellis-invite-mail.js:33>
[member-state]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/src/main/trellis-member-hub-service.js:56>
[member-preferences]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/src/main/trellis-member-hub-service.js:79>
[exchange-notifications]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/src/main/trellis-exchange-notifications.js:8>
[exchange-store]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/src/main/electron.js:2918>
[sync-pause]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/src/main/trellis-syncthing-service.js:1496>
[local-source]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/src/main/trellis-garden-library-service.js:83>
[startup]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/src/main/trellis-sharing-tray.js:16>
[local-folder]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/src/main/electron.js:2889>
[electron-options]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/src/main/electron.js:466>
[electron-option-writes]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/src/main/electron.js:1202>
[updates]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/src/main/electron.js:1373>
[window]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/src/main/electron.js:628>
[generation-config]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/src/main/electron.js:88>
[mx-settings]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/diagramly/Settings.js:372>
[mx-install]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/diagramly/EditorUi.js:14077>
[mx-appearance]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/diagramly/EditorUi.js:12153>
[mx-advanced]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/diagramly/App.js:1171>
[mx-dismissals]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/diagramly/EditorUi.js:4851>
[mx-reset]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/diagramly/Menus.js:1077>
[recent]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/diagramly/App.js:2472>
[directories]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/diagramly/ElectronApp.js:1258>
[export-directory]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/diagramly/ElectronApp.js:2392>
[role-directory]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Modules_Standalone.js:1694>
[page-tabs]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/diagramly/Pages.js:330>
[page-save]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/diagramly/Pages.js:753>
[native-actions]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/grapheditor/Actions.js:1068>
[page-view]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/diagramly/Pages.js:822>
[garden-settings]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Planting_Group.js:2467>
[garden-defaults]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Planting_Group.js:1621>
[scale]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Scale.js:105>
[bed-units]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Beds.js:649>
[reference-settings]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_References.js:250>
[reference-init]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_References.js:263>
[reference-db]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/src/main/trellis-reference-database.js:70>
[reference-save]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_References.js:148>
[sqlite-defaults]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/src/main/electron.js:68>
[project-location]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/trellis-project-location.js:102>
[settings-doc]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/docs/settings.md>
[plan-save]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Year_Planner.js:744>
[plan-strip]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Planner_Core.js:1152>
[task-attributes]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Task_Manager.js:24>
[task-seen]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Task_Manager.js:5482>
[inventory-tracking]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Inventories.js:852>
[reference-drafts]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_References.js:67>
[draft-store]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/trellis-reference-drafts.js:7>
[comment-drafts]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Details_Comments.js:30>
[draft-policy]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/src/main/trellis-draft-policy.js:5>
[storage-files]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/diagramly/EditorUi.js:615>
[field-counter]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/trellis-field-runtime.js:26>
[allocate-review]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Allocate_Planner.js:221>
[license-fallback]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/js/diagramly/Dialogs.js:548>
[equipment-units]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Equipment.js:2356>
[task-backlog]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Task_Manager.js:2886>
[focused-evidence]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/.cache/preference-scope-audit/focused.tap>
[probe-source]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/.cache/preference-scope-audit/probe.cjs>
[probe-results]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/.cache/preference-scope-audit/probes.json>
[probe-log]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/.cache/preference-scope-audit/probes.log>
[domain-evidence]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/.cache/preference-scope-audit/domain-and-view.tap>
[reference-failures]: <C:/Users/user/Desktop/Trellis for Drawio/drawio-desktop/.cache/preference-scope-audit/reference-failures-60s.tap>
