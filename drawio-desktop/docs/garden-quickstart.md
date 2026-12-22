# Garden Quickstart <!-- NEW -->

Quickstart shows one **Next up** tip beneath the garden dashboard controls or the heading of the active workflow. Open **Help → Quickstart** for the current topic or the help browser. Hosts without a Help menu use **Extras**. With a project open, choose **Start / Resume full walkthrough** in the browser for the creator or invitee journey. You can open Help even after hiding tips or completing a guide.

## Working from Map or Aerial

Click or tap a blank area to open the module menu. For a new garden, adjust the proposed pin in Explore and choose **Create Garden**. Use **Cancel** to leave the project unchanged. A new garden includes its own Tasks, Team and Roadmap.

Open those workspaces from the dashboard. Trellis temporarily shows Diagram. Choose **Garden** to return to the garden on the map. In a standalone module, zoom out until the page content fits and choose **Switch to Map** or **Switch to Aerial** in the lower-right corner to restore your previous map position.

## Automatic tips

After you save the starter garden, the dashboard suggests adding a bed, planning crops, then allocating a planting. Each suggestion follows the saved garden and year. A plan needs positive demand before allocation is suggested. Once a planting has been allocated for that year, the dashboard tip disappears.

Opening a supported workflow moves guidance into that workflow. A nested dialog such as the crop picker gets its own tip while open. Closing it restores the parent’s step and whether **Details** was open. The guide leaves keyboard focus, drafts and the current tab alone.

Choose **Details** to read the existing explanation and see the step count. If you have enabled read-aloud, expanding the tip starts narration. **Show fields** reveals and highlights the relevant controls. Collapse **Details** to clear the highlight and stop narration.

**Back** and **Next** let you review instructions. Use **Next** or **Done** to finish an explanation. Typing and moving between fields keep the current instruction in place. Completed, valid field groups and confirmed actions earn progress. Navigating past an action never marks it complete. After all applicable tasks are complete, the automatic tip disappears. You can still open the topic manually and use **Restart section**.

**Hide tips** turns off automatic guidance immediately across projects for the current user on this device. Restore it in **Settings → User Preferences → Help → Show Quickstart automatically**. The **Don’t show automatically again** checkbox in manual guides controls the same preference. Hiding tips preserves progress and the separate narration preference. Signed-out progress belongs to the current session.

### Native integration contract <!-- CHANGE -->

The catalog declares each group's `completion` as explanation, fields, inspection or successful action. Native controls retain their semantic registrations. Canvas integrations use `registerSurface(host, sectionResolver, contextResolver)` without adding controls. Native operations capture `captureTask(action)` before work and call `completeTask(token)` only after confirmed success, before tearing down their form. Captures reject stale identities, visits and record bindings. Existing Planner and sharing capture APIs carry the same scoped task capabilities. <!-- CHANGE -->

Native view adapters can supply `validateGroup(group, context)` and `isStepApplicable(group, context)` beside their existing view-only reveal methods. Quickstart never substitutes a click for an accepted native operation, changes field values, or creates domain changes to earn tutorial credit. <!-- CHANGE -->

## Task view and help browser <!-- NEW -->

**Browse help** temporarily replaces the task body with seven categories: **Set up your garden**, **Plan your growing**, **Teams, tasks, and organization**, **Projects and sharing**, **Exchange and CSA**, **Tools and support**, and **Management**. Only one category expands at a time, with every available topic listed directly within it. There is no search or nested topic menu. Browsing from a task expands its category and marks the current topic. Opening the browser directly starts with every category collapsed. The return control stays visible above the scrolling list. Browsing pauses narration and clears field highlights without changing drafts, contextual positions, or walkthrough progress. Business topics share a category while retaining their original authority checks. <!-- NEW -->

The walkthrough task shows its current stage and compact **Stage X of Y** progress before the instruction. **Walkthrough details** contains the complete checklist and journey/garden/year settings on the canvas; a required garden selector remains visible in the task. **More options** contains narration controls, contextual **Restart section**, and the walkthrough's supplementary Retry action. Recovery Retry remains visible when the instruction calls for it. **Guide complete** appears after every applicable task is complete and the sequence reaches its end. Instruction navigation stays in a sticky footer. Browser and disclosure state last only for the current guide session; learning progress uses the personal v2 store and native success capabilities described above. <!-- NEW -->

## Management and access notices <!-- NEW -->

**Management** appears in the walkthrough checklist when responsibilities are confirmed. Its branches reflect accepted project permissions, verified community administration and private owner-workspace authority. Project access guidance covers accounts, direct/inherited/team grants and incoming requests; community guidance covers administrators, admissions and directory reviews; business guidance covers inventories, seed listings/agreements and CSA enrollment/pickups. Project admin or coordinator rank does not confer business ownership, and garden ownership remains fixed. A person's private inventory remains theirs when no owned garden remains. Native services authorize every operation independently of the guide. <!-- NEW -->

Existing managers establish a silent device-local baseline. Later received authority expansions produce one grouped nonmodal notice with **Show me how** and **Dismiss**, independently of the automatic Quickstart preference and walkthrough completion. Native invitation acceptance can introduce management on a first visit, but only after the account and permissions appear in accepted policy. New self-created scopes and descendants already covered by authority do not produce notices. Retaining narrower access after administrator demotion is not an expansion. <!-- NEW -->

Detection continues while the guide is closed. Project reads use accepted permission facts; community and inventory catalog reads run on relevant service invalidations or explicit management refresh, rather than on field edits. Incomplete reads preserve the confirmed baseline. Confirmed revocation removes obsolete notice targets and restricted guidance. Notices wait for blocking dialogs and do not take focus. Acknowledgements and baselines are local to each identity/device; another device starts independently. <!-- NEW -->

Inventory listings expose independent `canTrade`, `canManageCsa` and `canPublishCsa` decisions, plus per-project `authorityProjects` completeness and `catalogComplete`. Business baselines follow those project boundaries: an unavailable download preserves its previous baseline, while a successfully read project with no current authority confirms a loss. Ordinary standalone pages also retain independent project-access baselines when no project-wide accepted policy is available. <!-- NEW -->

## Journeys

Creators configure a garden, add one bed, optionally connect one irrigated bed, save a self-use or sales year plan with positive demand, allocate an annual planting, create and explore its succession, and optionally share. Plan and Allocate recommend an annual example because the later **Add Turnover** action requires an annual source with complete occupancy dates. User/device sharing and community sharing retain independent **Skip for now** choices. Inviting a user or preparing another computer's invitation completes the user/device item; recipient approval can remain pending. Community creation or a submitted admission request completes the community item without waiting for approval. <!-- CHANGE -->

The required succession lesson follows **Allocate** and uses the allocated planting's native **Add Turnover** action. Review crop, method, timing, tasks, Preview and Save in the existing scheduler. An existing saved turnover qualifies when its source belongs to this garden and planning year, it follows the source's occupancy, and both share a bed footprint according to the native geometry readers. The successor may continue into the next year. Drafts, previews, companions and unrelated plantings do not qualify. Missing dates, unavailable crops/capacity, read-only access and unsuitable sources retain explicit native recovery rather than silently editing the plan. <!-- NEW -->

Saving the succession starts the viewing exercise: activate each available **Cards**, **Schedule** and **Spacing** view, then select both the source and successor through their **Occupancy** rows. Cards is required only when native linked tasks make it available. The lesson explains dates, the Today marker, active versus dimmed plantings, and Previous/Next navigation. It explains spacing Apply/Cancel without requiring an edit. Actual native activations supply the evidence; Next, contextual review, automatic tab changes, ordinary canvas selection and unrelated pairs do not. Removing the saved pair makes practical completion incomplete again; restoring it can restore completion. <!-- NEW -->

Invitees join and open a project, then locate its garden, year plan, and plantings. Quickstart follows the native invitation across project opening and waits for confirmed access. Selecting the garden and opening its saved plan advance those stages. Invitees acknowledge plantings and content they cannot open. <!-- CHANGE --> Collaboration, comments, assignments, and editing coordination tutorials are outside this version.

The checklist displays its garden and planning year. Changing them explicitly preserves separate field positions, optional skips, orientation acknowledgements, and successful sharing actions. Existing committed work counts. Native undo/redo can make a practical milestone incomplete again. Draft year plans and planting previews do not count.

## Guidance and recovery

Native irrigation forms group source identity and connectors, flow and pressure, bed layout, and inlet setup. The native bed validator supplies additional required corrections. Bed number edits retain their existing blur/Enter save behavior. Person invitations group recipient and access choices, including applicable coordination and area review. Community forms group community identity and garden details. Invitee requests group invitation details and optional sender email, followed by approval-copy and email actions while waiting. **Back/Next** navigate these tasks without submitting them. <!-- NEW -->

Each native form exposes `data-quickstart-form` and semantic control targets. The companion remains owned by the enclosing workflow. Hidden controls and disabled editors are excluded from editable field highlights. Stable group IDs persist per form in the existing garden/year preferences, and old irrigation positions migrate to the source, bed, or connection task. Native validation and successful submissions determine stage completion. <!-- NEW -->

Settings groups the optional template, Garden-tab identity, Project-tab city, Garden-tab units/bed defaults, and confirmation. Project settings explain the shared city and project-use declaration, and the separate City-editor Save versus Settings OK/Cancel boundaries. User Preferences explains immediate personal switches and the separate profile/reference-city saves. Personal-profile help covers private details and reviewed project snapshots; Messages help covers the consolidated inbox and conversations. Allocate groups week and crop, bed and required defaults, and preview and creation. Related controls are highlighted together. Existing values can be kept; garden dimensions are edited on the canvas. <!-- CHANGE -->

Year Planner moves through **Year and crops**, **Growing details**, **Harvest window**, **Crop packages**, **Demand setup**, **Demand values and dates**, **Review**, and **Save**. Set up a package unit on the selected crop’s **Packages** tab before choosing **Add demand** in Self Sufficiency or a sales channel. Choose the package and select **Apply changes**. Once the channel has lines, **Manage packages** opens the same picker. Subsequent demand guidance follows one matching line for the selected crop and route. **Show fields** reveals the native group without editing values. **Back/Next** control group navigation, including after a picker is applied or cancelled. A committed plan with positive demand completes the stage. <!-- CHANGE -->

**Plan Check** shows the minimum extra plants, the first week with a shortage, the share of demand covered and projected waste. The minimum rounds each crop’s shortage up to whole plants. **Allocate** checks when those plants would produce and when the harvest would expire, so it can recommend more plants or rule out a planting that arrives too late. The chart projects harvest from scheduled plantings. Demand filters change the allocation totals, while available harvest and expiry remain shared across channels.

**Save** makes the plan available to Allocate for the year and gardens shown in the planner. **Save draft** keeps unfinished work separate. Allocate and the garden CSV use the last saved plan. **Discard draft** restores that plan if one exists. **Reset** deletes the saved plan for the selected year across the indicated gardens. Templates saved in a shared diagram can expose household quantities, prices and notes to people with access to that diagram.

The guide resumes at the first unfinished stage for the chosen garden and year. A completed stage advances automatically. If its workflow stays open, the guide points to the native exit before showing the next action. Optional skips advance immediately. Select a completed stage in the checklist to review it, then choose **Resume walkthrough**. Undo updates the checklist and leaves the current task in place while its prerequisites still hold. <!-- NEW -->

The header button toggles **Collapse / Expand**, exposes its expanded state to assistive technology, and keeps the move handle available. The main Year Planner companion defaults to the viewport's bottom left with a 16px inset unless the user has saved a planner position. Automatic positioning follows card/viewport size changes and avoids all highlighted targets without overwriting the preferred position. Crop and package pickers retain their independent placement rules. Other workflow companions retain the placement described below. <!-- NEW -->

**Read instructions aloud** is available throughout the active guide, initially off and saved per user on this device. It reads the current instruction when enabled and each subsequent step or guidance context once. Routine refreshes and field edits do not repeat it. **Read again** replays the current instruction. Unchecking, collapsing, closing, or changing context stops current speech; expanding reads the current instruction again when enabled. The app plays bundled recordings using the shared offline narration catalog. If a clip fails, it attempts system speech, and written guidance remains available. New guided workflows introduce their purpose together with their first action. <!-- NEW -->

The diagram has a movable, collapsible card. Use the move handle beside **Quickstart**, styled like module drag handles. Drag it or focus it and use arrow keys. Release saves the bounded position for the current user. Escape, window blur, or interruption cancels a drag and restores its starting position. Routine refreshes preserve manual placement; a new guidance target may move the card to avoid covering that control. <!-- NEW --> Within every workflow, including nested pickers, the card remains a 310px-wide draggable companion. It starts 12px to the dialog's right, or to its left when needed. If neither side fits, it floats over the dialog and avoids the highlighted control where possible. Its header stays visible while the guidance scrolls. Manual positions are saved per workflow and local user as offsets from the full dialog frame, so the companion follows dialog movement. Nested pickers have independent positions; closing them restores the parent workflow, and closing dialogs restores the canvas position. Target avoidance and viewport clamping do not overwrite preferred workflow offsets. Width shrinks only to fit the viewport. **Back/Next** advance explanations without writing field values or bypassing native validation. <!-- CHANGE -->

The creator walkthrough’s layout stage remains available without a standalone Beds and layout topic. It always checks the intended garden selection. Without it, the guide highlights the garden and says **Select [garden name] to show its layout controls**. It does not silently select another garden. Missing settings, hidden or disabled controls, active modes, read-only access, delayed controls, and unavailable features have explicit prerequisite or retry instructions.

The irrigation step highlights **Enter Irrigation Design Mode** on the selected garden. **Inventories → Irrigation** opens the parts catalogue. The irrigation milestone reads committed connectivity from a water source to a bed in the selected garden. **Analysis** is available for an optional hydraulic check after the connection. <!-- CHANGE -->

For invitations, select the areas to include. Quickstart highlights the editor’s **Member Hub** button, then **Share selected areas** inside it. On builds without Member Hub, use **Project → Sharing & Sync → Share selected areas**. The guide keeps **Add another device** available for computer setup.

## Integration contract

The manually opened Quickstart card uses the standard Trellis control layer (`10020`), below top controls (`10030`) and editor dialogs (`2000000000`). Shared workspace drag handles for beds, modules, lanes, and Roadmap containers also use the control layer; their graph host precedes the body-level Quickstart card in DOM order, so overlapping handles remain behind it even when recreated. Workflow companions render directly under `document.body`, escaping transformed and clipped dialog contents. They share their owner's outer stacking layer and follow it in DOM order, remaining above the owner and below newer blocking dialogs. Recognized nested pickers take logical ownership of the same card; returning to the diagram restores the floating control layer. `getCompanion(ownerElement)` returns the active card for its owning workflow or enclosing dialog, allowing existing focus traps to include its controls without admitting the underlying editor. Escape during dragging cancels the gesture before dialog dismissal handlers run. <!-- CHANGE -->

`Garden_Quickstart.js` installs `graph.__trellisQuickstart` and `Trellis.quickstart`. Its small integration API is `show()`, `close()`, `refresh()`, `capture()`, `record(stage, capture)`, `getCompanion(ownerElement)`, and `getState()`. Only successful user/device and community actions use `record`; practical garden milestones are read from the model and the saved Year Planner repository. Captures bind asynchronous results to the current identity, diagram, page, garden, year context generation, and are rejected after a context change. <!-- CHANGE -->

`show({ section, context, launcher })` opens a standalone contextual section while preserving the full walkthrough. Retained named topics work without a project; an unnamed `show()` without a project leaves the current interaction unchanged. `context` may supply `projectId`, `pageId`, `gardenId`, `year`, `objectId`, `communityId`, `agreementId`, a human-readable `label`, and `ownerElement`. Use `registerSurface(host, sectionResolver, contextResolver)` to register a dynamic workflow. The controller exposes `scriptUrl` for checking the loaded desktop plugin. Starting Electron again can focus an existing process. Save work and fully quit the app before checking a changed plugin in a fresh process.

`recordPlantingAction(action, capture, {plantingId, view})` accepts native `overlay-view` and `occupancy-select` notifications. Captures include the source and successor IDs as well as the existing identity/document/page/garden/year generation. Only the active required lesson accepts action evidence. Native view availability comes from the planting overlay; bed membership and shared footprint come from the tiler and succession navigator. Manually created siblings drop inherited `allocation_*` provenance before applying explicitly supplied attributes. <!-- NEW -->

Replaced overlay controls and detached Occupancy rows ignore their former callbacks. Occupancy rows expose keyboard focus, selected state and Enter/Space activation through the same native selection callback; focus follows the replacement row after selection. These viewing actions do not create diagram edits or undo entries. <!-- NEW -->

The shared catalog owns workflow and group IDs, brief inline prompts, ordering, transcript references and semantic target names. `bindControls({ targetName: elementOrElements })` annotates native controls without reading field values or changing behavior; a control can participate in several groups. `data-quickstart-form` identifies a native form, `data-quickstart-tab` selects its subsection, and `data-quickstart-row` scopes repeated record fields. Dynamic Planner and validator targets remain resolved in the controller against explicit state and context. Shared resolvers receive contextual state or established journey state from their caller. <!-- NEW -->

The graph owns the registration observer and native service subscriptions; `dispose()` releases them and fences late results on destruction. Native popovers admit their owned companion without closing the form, and the Exchange shell includes it in keyboard containment. Native joining tracks first-visit authority independently of an active walkthrough and fences completion by invitation request ID. <!-- NEW -->

Inline Project/Preferences tabs and profile sections retain `data-quickstart-inline="1"` and native ownership markers without standalone topics or launchers. They do not take over their enclosing Settings guide. Reused Member hub hosts retain the original topic binding and show recovery if their declared section changes. <!-- NEW -->

`js/trellis-quickstart-catalog.js` loads before narration and the plugin. Native workflow owners call `TrellisQuickstartCatalog.bindSurface(panel, section, context, header)` or reuse existing `data-quickstart-surface` / `data-quickstart-form` markers. The catalog’s `standalone` flag defaults to true. Crop/package pickers, invitation delivery and device pairing are internal definitions only: active parent guides can follow them, while direct named opens reject them without changing the current interaction. Retired native ownership markers remain valid without help. The registration observer detects visits and class-based visibility changes while ignoring Quickstart’s own highlights. Nested forms inherit their parent context. The guide never infers authority from button labels or reads credential values. `Trellis.users.getManagementSummary()` projects the current accepted permission snapshot without writing model or tutorial data. <!-- NEW -->

Workflow controls use `data-trellis-quickstart` semantic identifiers. Workflow containers use `data-quickstart-surface` with garden/year context where relevant. Year Planner fields reuse their existing `data-year-plan-field` and demand-line identifiers. The guide observes active surfaces while open and disconnects when closed. It never stores tutorial metadata in diagram XML or shared libraries.

Year Planner exposes the bound garden, year, session, and crop on its workflow card. The guide uses the view-only `__trellisQuickstartView` to reveal a group. Native commit notifications refresh the guide after a successful save. Picker actions keep the current group. Garden Projects uses the Quickstart join handoff methods to carry the active invitee guide to the destination after a native open and confirm access after native completion. <!-- CHANGE -->

Projects accepts an optional named highlight request:

```js
TrellisGardenHome.showProjects(ui, {
    highlight: 'community-sharing',
    diagramId: currentDiagramId,
    communityPath: 'existing' // Or 'create'; omit to offer the choice.
});
```

Requests reuse an already-open Projects dialog. A targeted descriptor read refreshes the current project's eligibility without broad background refreshes. Both community forms preselect that project. If its descriptor is still unavailable, the form retains a disabled placeholder and prevents submitting a different newly created garden. Existing field drafts and focus survive highlight changes. Highlight intent clears on closure and account changes. A guide-triggered community handoff first uses the existing managed-sharing preparation, retaining its native confirmations.

## Persistence and verification

`positions.planGroup`, `positions.settingsGroup`, and `positions.allocationGroup` store stable group identifiers in the existing per-garden/year progress bindings. <!-- CHANGE --> Legacy numeric `positions.plan` values migrate on first use, accounting for inserted sales-channel steps. `readAloud` is a device-local, identity-scoped preference. Recently focused demand-line IDs live only in the active guide session. <!-- NEW -->

Device-local preferences use the `quickstart-v2` personal preference bucket. `position` retains canvas coordinates; `workflowPositions` stores `{x,y}` offsets keyed by semantic workflow name, with `dialog` shared by untagged dialogs. Invalid offsets fall back to automatic placement. Portable identity IDs persist across diagrams on this device. Legacy diagram users are namespaced by diagram to avoid aliasing unrelated local accounts; signed-out use has a separate preference scope. Corrupt or unavailable storage does not prevent using the guide, and persistence failures are explained in the card. <!-- CHANGE -->

`showHelp` defaults to true. `sections` stores format-2 contextual review positions and stable group IDs under section/context/form/tab keys. Prototype numeric positions are replaced without migration. `management` stores confirmed source baselines and pending exact authority keys. Existing journey preferences retain their format. Matching storage events update other windows; failed writes retain identity-scoped session memory. Contextual prose participates in the existing exact-text narration catalog and bundled recording generator. <!-- CHANGE -->

`viewed.succession` holds view and Occupancy evidence keyed by the exact source/successor pair inside the existing garden/year binding. Source and successor selectors preserve explicit choices when several saved allocations or turnovers are available. Corrupt evidence defaults to incomplete; stale captures and contextual review cannot grant credit. No legacy-progress migration is introduced. See [the topic audit](quickstart-audit.md) for coverage and the focused validation boundaries. <!-- NEW -->

Focused tests:

```powershell
node --test test/garden-quickstart.test.cjs test/quickstart-drag-electron.test.cjs test/trellis-garden-home.test.cjs test/trellis-startup-defaults.test.cjs
node --test test/quickstart-succession-native.test.cjs test/scheduler-form-simplification.test.cjs test/scheduler-creation-save.test.cjs # NEW
```

Also run `node --test test/year-planner.test.cjs test/year-planner-dom.test.cjs test/year-planner-holds.test.cjs` for native action notifications, view-only field revealing, and existing commit/draft behavior. Run `node --test test/narration-electron.test.cjs` to verify that bundled Quickstart clips play to completion under the desktop media policy. Playback diagnostics are saved in `.test-artifacts/quickstart-speech-electron.json`. Controlled DOM tests cover replay, cancellation, refresh deduplication, and speech fallback independently of installed voices. See [offline narration](narration.md) for exact-text clip reuse and local generation. <!-- CHANGE -->

The focused Electron check uses native mouse and keyboard input with the real graph and Quickstart plugin, verifying movement, refresh stability, cancellation, dialog-relative movement, nested-picker ownership, Escape priority, persistent header access, position restoration, narrow windows, and unchanged graph contents and selection. It writes `.test-artifacts/quickstart-drag-electron.png`. <!-- NEW -->

Run the editor workflow regression check from the `drawio-desktop` directory in PowerShell. The Electron harness uses a temporary profile and a test project.

```powershell
$env:TRELLIS_QUICKSTART_SMOKE = '1'
$env:TRELLIS_QUICKSTART_SURFACES = '1'
$env:TRELLIS_PHASE5_HIDDEN = '1'
try {
    node scripts/run-production-smoke.cjs
} finally {
    Remove-Item Env:TRELLIS_QUICKSTART_SMOKE, Env:TRELLIS_QUICKSTART_SURFACES, Env:TRELLIS_PHASE5_HIDDEN
}
```

The check records the plugin URL and screenshots in `.test-artifacts/garden-home-production/<process-id>`. It opens the irrigation catalogue and Task recipes, then opens Share selected areas and cancels the invitation. In Settings, Irrigation Design Mode and Year Planner, it checks for one guide and zero legacy help buttons. It verifies that the dashboard leaves the irrigation controls and guide visible and that Help → Quickstart stays with the crop picker until it closes.

If an older question-mark button appears, save your work and fully quit the desktop app before running `npm start` in the intended checkout. A second launch can focus the existing window. Compare the running editor’s `graph.__trellisQuickstart.scriptUrl` with the local plugin path. Startup normalizes duplicate and outdated paths while respecting a previously disabled plugin.
