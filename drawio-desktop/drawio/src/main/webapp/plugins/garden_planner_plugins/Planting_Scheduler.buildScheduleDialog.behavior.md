# `buildScheduleDialog()` Behavior Contract

## Purpose

This document freezes the observable behavior of `buildScheduleDialog()` while
the scheduler is split into a dialog entrypoint plus pure scheduling cores. It
describes the current behavior rather than an intended replacement design.

Source under characterization:

- `Garden_Scheduler_Dialog.js`
- `Garden_Scheduler_Shared_Core.js`
- `Garden_Scheduler_Annual_Core.js`
- `Garden_Scheduler_Perennial_Core.js`
- `buildScheduleDialog()` remains owned by the dialog entrypoint.
- `openScheduleDialog()` remains the public `window.USL.scheduler` entrypoint.

The split is intended to preserve dialog behavior. The shared, annual, and
perennial core modules own pure scheduling calculations only; database models,
dialog DOM, task editing, graph writes, and runtime event bridges remain in
`Garden_Scheduler_Dialog.js`.

## Assumptions

- DOM controls are the immediate source of truth for editable values.
- `formState` is a mutable working snapshot and also stores derived values.
- Closure variables hold state that is absent from `formState`.
- Event handlers may overlap because several async flows are launched without
  awaiting completion.
- Existing overlap and stale-write behavior are part of the current behavior
  surface until an explicit concurrency change is approved.
- The calculation contract below supersedes the original split-only calculation assumptions. <!-- CHANGE -->

## Crop selector sections <!-- CHANGE -->

- Scheduler and crop/variety editor pickers group choices into Year Plan (initially expanded), Not planned — already in garden, and Not planned — not in garden (initially collapsed). Saved drafts take precedence over published plans, including empty drafts. Crops combine their varieties; variety lists require exact portable crop/variety identities. Presence counts valid saved occupancy overlapping the selected calendar year across all owner gardens in this project. Empty groups are omitted. <!-- CHANGE -->
- Expansion is an identity-scoped local preference, remembered independently for scheduler crops, scheduler varieties, editor crops, and editor varieties. It survives reopening without changing garden XML or undo history; old lifecycle expansion choices remain separate. Signed-out and unresolved identities stay in memory; failed writes retain session choices. <!-- CHANGE -->
- Editors inherit the launching scheduler or Year Plan year, otherwise the current year, and display their planning context. Variety sources appear as row labels; base selection and creation actions remain visible above groups. Unavailable planning data produces flat choices with an explanation. Pickers refresh on opening, selected-year changes, and relevant live model or owner-plan changes. Set Plant and Year Plan pickers retain their own grouping. <!-- CHANGE -->
- Searching temporarily opens matching sections, shows matching counts, and disables collapse. Clearing search restores saved expansion; search never writes expansion preferences. Lifecycle filters and suitability refreshes retain section choices, selection, and keyboard focus where the focused item remains available. The synthetic Current selection group remains visible when the lifecycle filter excludes its crop. <!-- CHANGE -->
- Toggling a section never selects a crop. Selecting a crop retains the existing selection and popup-closing flow. Escape from anywhere in the popup closes it, stops propagation to the scheduler, and returns focus to the picker trigger. <!-- CHANGE -->

## Calculation contract <!-- CHANGE -->

Annual and biennial harvest scheduling requires a finite, positive GDD budget.
Reference days to maturity remain editable metadata and support perennial
establishment visuals; they never replace missing heat or determine annual
harvest dates. A grown-for stage multiplies the total GDD budget by its ratio.
Accumulation still begins on the stored sowing/start date and includes that day.
Harvest ends remain exclusive, including zero-day windows. <!-- CHANGE -->

One resolved assessment supplies annual windows, selected-date diagnostics,
previews, proposals, and Save. It includes crop and variety overrides, stage,
method, nursery lead, harvest duration, yield threshold, bed conditions, city,
selected climate source, calibration, forecasts, and diagnostic policies.
Emergency GDD scaling remains capped at 2x and always produces a warning. It
cannot bypass required climate, hard diagnostic blocks, lethal cold, scan
limits, or milestone order. Overwinter crops can accumulate spring heat after
their first winter while remaining subject to lethal-cold survival. <!-- CHANGE -->

Each continuous eligible window has one selector entry and green/yellow
segments. Green means no active risk warnings; yellow means one or more
scheduling warnings. Informational notices do not change risk color. Hard
failures split windows; one- and two-day opportunities remain visible.
Tooltips and accessible labels explain each segment. Missing data blocks a
diagnostic configured as required. <!-- CHANGE -->

New defaults prefer current or future green segments, then yellow segments
with their reasons; ended opportunities follow upcoming opportunities.
Manual and persisted selections remain editable and are preserved unless the
user explicitly replaces them. Hemisphere labels and inferred frost gates
use the city's latitude; frost-free southern seasons wrap January. <!-- CHANGE -->

On a committed lead edit or calculation-context change, nursery leads move
to the nearest valid integer for the selected stage and visible transplant
date. The transplant date stays fixed and the sowing date moves. The editor
shows the valid bounds and explains an adjustment. If no lead works, it
explains the failure and blocks calculation. A lead adjustment creates a
planting-specific draft override; reference crop/variety data stay unchanged.
Preview and Save await current lead normalization. Allocation and Year Plan
date/method locks retain their existing behavior. <!-- CHANGE -->

Opening and cancelling never rewrite saved dates. Legacy days-only plantings
remain openable; missing GDD blocks recalculation and Save with an actionable
error. Existing schedule dates change only through a valid Save. <!-- CHANGE -->

Weather normals retain city fallback values where a selected table has no
valid record. Forecasts contribute only within their configured horizon and
weight. GDD calibration uses complete, unblended baseline years and never
uses forecasts in its denominator. Bed effects apply once after baseline
calibration. Annual diagnostic totals describe the selected year; horizon
totals are reported separately. Inferred frost and cooling gates use the
selected normal source. <!-- CHANGE -->

## External Inputs

### Garden city inheritance <!-- CHANGE -->

- Schedule entrypoints resolve the city from the containing garden's current settings, using its stable ID or a unique legacy name. Missing, unknown, or ambiguous cities require correction in Garden Settings; the crop's saved city is never a fallback. <!-- CHANGE -->
- City is inherited from Garden Settings without a visible City row. Its disabled internal control retains the resolved calculation state. Allocation dialogs retain their existing fixed garden context. <!-- CHANGE -->
- A saved schedule whose calculation city differs shows: “The garden’s city has changed. This preview uses [city]. Save to update this schedule.” Stable IDs take precedence over names when comparing cities. <!-- CHANGE -->
- Opening recalculates previews with the current garden city while retaining the saved planting date, including dates outside the new climate's feasible windows. Existing validation explains infeasible dates. <!-- CHANGE -->
- Opening, cancelling, closing, and validation failures do not write city attributes or dates. A successful save records the city and calculated dates together through the existing schedule transaction. The saved city records the last calculation and is not an override. <!-- CHANGE -->
- Changing Garden Settings does not recalculate existing schedules in bulk; each schedule adopts the current city when next edited and saved. <!-- CHANGE -->

`buildScheduleDialog(ui, cell, plants, cities, onSubmit, options)` receives:

| Input | Current use |
| --- | --- |
| `ui` | Dialog display, graph access, dialog close |
| `cell` | Existing selection, season, and task-template attributes; save target |
| `plants` | Initial plant selector options |
| `cities` | City selector options |
| `onSubmit` | Currently unused |
| `options.selectedPlant` | Preferred initial plant |
| `options.earliestFeasibleSowDate` | Initial sow date and earliest display |
| `options.lastHarvestDate` | Initial season and harvest end |
| `options.startNote` | Initial sow-date guidance |
| `options.initialCityName` | Resolved current garden city | <!-- CHANGE -->
| `options.hasPersistedSchedule` | Records whether a valid stored start exists |
| `options.initialWindowFeasible` | Initializes explicit annual feasibility state |

The caller computes the initial feasibility dates before opening the dialog. A
stored sow date and stored harvest end can override those initial values.

## Rendered Structure

### Opening feedback <!-- CHANGE -->

- Planting, bed, and derived scheduler entrypoints immediately show a modal loading shell at the scheduler's normal dimensions, before reference restoration or calculation begins. <!-- CHANGE -->
- The shell displays “Loading scheduler…” and an indeterminate spinner, respects reduced motion, and remains open until initialization finishes. Repeated opening requests share the current attempt. <!-- CHANGE -->
- The initialized form replaces the shell after the initial task preview settles. Empty derived results replace it with the existing empty-state dialog. A cancelled editor transition dismisses it. <!-- CHANGE -->
- Loading failures stay in the shell with the original error message, Retry, and Close, including initialization errors raised inside the editor-transition callback. Genuine transition cancellation still dismisses the shell. Retry starts another attempt; Close releases the opening session. <!-- CHANGE -->
- With Quickstart enabled, the recipe guide targets the current recipe selector and Import recipes action. Quickstart registration does not change their native behavior. <!-- CHANGE -->
- Cold crop scoring yields between calculations so the loading shell can repaint. The default crop, planting window, saved dates, and graph transaction behavior remain unchanged. <!-- CHANGE -->

The dialog uses two tabs.

### Schedule tab

1. Standalone dialogs keep the Schedule summary with Plant / variety, City, Feasibility, Bed and Season start year in that order. Bed and the editable year sit beside Feasibility, which receives the most width. Fields wrap within narrow dialogs. On the canvas, Schedule starts at Crop and inherits the city and bed conditions. Occupancy owns the only year control. While editing it moves the primary date and perennial lifespan endpoints by the year difference, clamps leap day to February 28 when needed and recalculates harvests without changing transplant leads or task offsets.
   - Existing and newly introduced scheduling issues open the primary S or T popover once per occurrence. Another open interaction delays automatic opening. Preview changes update the list without committing the draft. A yellow advisory or red blocking triangle and accessible description remain on the marker until resolved. Occupancy shows the messages directly if the marker is unavailable.
2. Inline error bar and garden-city change notice <!-- CHANGE -->
   - In standalone dialogs, the Bed button uses the bed plugin's displayed name, including its canonical Garden Bed fallback. An absent bed omits the field. Its popover shows known sun, drainage, soil texture, wind and season-extension values; unknown/missing values and calculation defaults are omitted, while explicit `none` is shown. An empty record shows “No bed conditions recorded.” Internal bed IDs are never displayed. <!-- CHANGE -->
   - The compact Bed button uses neutral text and an outline, adapting to night mode. Hover or keyboard focus previews its nonmodal information without moving focus; pointer travel into the popup keeps it open, with a 150 ms transit allowance. Click/tap or native Enter/Space pins it; a second activation, Close, Escape, outside interaction or focus leaving dismisses it. Dismissal does not immediately reopen it from returned focus or a stationary pointer. Tab reaches Close and Edit in sequence and leaves without a focus trap. <!-- CHANGE -->
   - The bed popup uses the shared `TrellisPopup` top layer, anchored below the Bed button with above placement when needed and clamped to the scheduler/viewport intersection. Transformed dialog wrappers, scrolling and zoom must not displace it or change the outer dialog's dimensions or scroll position. Closing the popup or scheduler retires presentation listeners, observers and pending preview timers. <!-- CHANGE -->
   - Edit bed conditions opens the existing editor above the retained scheduler. Save applies to the bed immediately and refreshes feasibility, harvest, timeline, crop suitability and task previews without saving the schedule or replacing its selected primary date, editable task rules, tab or scroll position. Cancel and window close return without applying unapplied bed edits. Saved bed changes remain if the scheduler is subsequently cancelled. Allocation and Plant defaults popovers are view only. <!-- CHANGE -->
   - Nested editor registration retains the parent draft and hold while acquiring the bed's own access. Global saves process children first and await the scheduler refresh. Closing or invalidating the parent invalidates its child. Failed refreshes retain the draft and must succeed on retry before Preview or Save proceeds. <!-- CHANGE -->
3. Crop
   - Plant selector, add action, edit action
   - Variety selector, add action, edit action
   - Variety status
   - Lifespan end below variety information, visible and editable only for perennials; this remains the end date for the current planting. <!-- CHANGE -->
4. Growing method: planting method and grown-for stage; the year and bed no longer appear here. <!-- CHANGE -->
5. Timeline; the separate Feasibility card is removed, while the summary's Feasibility status remains. <!-- CHANGE -->
   - Existing Sowing season / Transplant season selector directly below the heading, including its window dates and allocation lock; it stays mounted outside the chart container during redraws. <!-- CHANGE -->
   - Earliest and latest labels
   - Selected-date marker
   - Validity status
   - The single timeline keeps the standard Occupancy height. Its milestone buttons open the timing editors. When an invalid transplant schedule has no T marker, Edit transplant timing opens the same popup until T returns.
   - The existing rail from sowing to first harvest has a persistent blue highlight at 50% opacity, with fully opaque “N days from sowing” below the span, including nursery time. Hovering or focusing HS raises the fill and continuation indicators to 100% opacity; Escape, popovers, and interaction cleanup restore 50% without hiding the interval or label. The label stays within the chart. Clipped intervals show continuation arrows and the full duration; same-day intervals show a tick and zero days. Missing, reversed, or wholly off-axis intervals show no overlay. The overlay ignores pointer events. <!-- CHANGE -->
   - S opens sow-date editing for direct sowing, or read-only calculated sow details for nursery transplants. T opens transplant-date editing, combined with lead days for indoor starts and cuttings. HS shows predicted first harvest and a signed start offset for the first matching task, if present. HE edits the harvest window and shows both dates. Hover/focus shows the milestone, full date, relevant duration, and available click action. Harvest popovers retain matching task-rule shortcuts; nursery transplant tasks remain in the Tasks tab. Task shortcuts and selectable task rows open the permanent task editor and focus its first enabled field. Split mode reveals the selected row and editor within their own scroll regions; stacked mode reveals the editor in the scheduler body. Add Task also reveals its editor; recovery preserves its existing scroll behavior. Delayed reveals are cancelled when the editor changes, navigation occurs, or the dialog closes. <!-- CHANGE -->
   - Planting date editors show editable month and day segments and a read-only year from Occupancy or the standalone Season start year control. The calendar and one-day arrows stay within that year. Up/down changes the selected month or day. Left/right moves between segments or across counter digits, then steps one day at the outside edges. Harvest counters use horizontal buttons. Zero is valid for the harvest window. <!-- CHANGE -->
   - Valid timing edits preview live. A task offset moves the task date only, preserving the first-harvest prediction. Apply stages a change for Save. Cancel, Escape, outside dismissal and leaving the tab discard the preview. Switching controls or opening a linked task with changes offers Apply, Discard or Keep editing. Restore previews the scheduler opening values for the current crop, variety, stage, method, year and task recipe. <!-- CHANGE -->
6. Perennials retain the Planting date field because their timeline is hidden. For other crops, warnings, overlap and companion guidance, and allocation lifecycle controls appear beneath the timeline.
7. Timing controls remain mounted in a hidden host for existing calculations, save, and recovery. The separate Harvest card and visible transplant Override checkbox are removed. <!-- CHANGE -->
8. Advanced (collapsed by default): minimum yield multiplier first, followed by Climate model and existing advanced actions, including Explain Sowing Range for non-perennials. Yield defaults, limits, calculation/recovery behavior, and allocation locking are unchanged. <!-- CHANGE -->
9. Preview, Save, and Cancel actions <!-- CHANGE -->

### Tasks tab

1. Tasks for this planting and current method <!-- CHANGE -->
2. Compact Starting recipe selector above the full-width timeline, with a Customized for this planting badge <!-- CHANGE -->
3. Timeline filters and preview, independent of task-rule editing <!-- CHANGE -->
4. Task rules on the left, with Add Task, restore missing built-in tasks, and selectable two-line summaries. The selected row has a blue border and background; row buttons support Enter/Space and expose their selected state. Edit and Delete buttons are removed from the list. <!-- CHANGE -->
5. A permanent editor on the right initially says “Select a task to edit, or add a task.” Existing fields and validation are reused. Apply task stages the rule, refreshes the list/timeline, and leaves the same editor open and clean; the dialog Save commits the planting. Cancel discards the editor draft and clears selection. Delete appears only in an existing task's editor, with one combined confirmation for built-in tasks and/or unfinished changes; additions have no visible Delete action. Selection follows rule identity, including after list refresh or rule removal. <!-- CHANGE -->
6. Unchecked Save these tasks as a new recipe, revealing only a name field; current crop, method and grown-for stage supply compatibility <!-- CHANGE -->
7. Import recipes… below a divider outside dropdown search results; it opens the existing manager and saves independently <!-- CHANGE -->
8. Exactly one newly imported compatible recipe is used after protecting customized tasks and drafts; multiple imports retain the selection <!-- CHANGE -->
9. At workspace widths of at least 900 px and scheduler-body heights of at least 420 px, the task list and editor scroll independently beneath the full-width recipe selector and timeline. Panel headings/actions and the main footer stay visible; the timeline is capped at one-third of body height and scrolls internally. The draggable divider defaults to one-third list width, with 260 px list and 480 px editor minimums. Arrow keys adjust the divider; Home/End select its limits. Its ratio is remembered locally per portable user/device, using the established project/user fallback for legacy identities. Unresolved/signed-out preferences remain session-only. Resizing clamps the rendered ratio without overwriting the saved preference; pointer cancellation or identity changes do not save unfinished drags. Narrow or short windows stack the list above the editor with one outer scrollbar. Retained form DOM preserves unfinished input through tab changes and resizing. Save-as-recipe controls remain beneath both panels. <!-- CHANGE -->
10. Switching tasks or choosing Add Task with an unfinished edit offers Save and switch, Discard and switch, and Keep editing. Invalid input or failed validation retains the current editor; clicking the selected task does not rebuild it. Recipe replacement keeps its existing discard confirmation, and main Save still requires applying or cancelling the unfinished task edit. Asynchronous rendering/validation cannot replace a newer editor or silently apply subsequently changed input. <!-- CHANGE -->

### Mode-dependent rendering

For perennial plants:

- "Sow date" becomes "Planting date".
- "Season end date" becomes "Lifespan end".
- Feasibility-window rows are hidden.
- Timeline is hidden.
- Harvest rows are hidden.
- Explain Sowing Range is hidden.
- Lifespan end is editable.

For non-perennial plants:

- Annual labels and sections are shown.
- Season end is disabled.

### Timeline timing editors <!-- CHANGE -->

- Hovering over T or focusing it shows the transplant date and applicable lead. Click, Enter or Space opens the editor. Escape cancels and restores focus to T or the recovery button.
- The transplant popup shows the valid lead ranges for the selected date, including gaps. Automatic adjustments and blocking notices remain visible on the timeline.
- For indoor seedlings the popup shows sowing and germination dates, germination duration and days from germination to transplant. Valid edits update the breakdown. Invalid edits hide the breakdown. Cancel restores the applied schedule.
- In Maturity & Timing, indoor plant and variety defaults show seedling development as the transplant lead minus days to germination. Checked variety overrides replace the corresponding base values. The result is read-only and displays Unavailable for missing or invalid intervals. No extra value is saved.

- The direct-sow date editor contains a segmented date, calendar, Restore, Cancel and Apply. The combined transplant editor contains transplant date, lead days, applicable lead-default controls, validation errors when needed, and Cancel/Apply. Purchased/outdoor transplants have a date-only editor. Allocation dates remain read-only. Harvest-window editing retains its whole-day input, default controls and matching task shortcut. A small Use crop default action appears only for a planting-specific transplant lead. The preview shows the first and last harvest dates alongside the configured window. <!-- CHANGE -->
- Marker tooltips show the milestone name, date including year, and relevant duration: transplant lead, days from sowing, or configured harvest window. Interactive triggers include their actual click action; locked timing editors advertise viewing settings. Accessible marker names match their tooltips. Missing values show Unavailable. Preview-only sowing warnings, nearby-planting context, and boundary tooltips retain their existing content. <!-- CHANGE -->
- Transplant Apply validates against the existing assessment without changing the entered number. Invalid input shows its reason and actual valid ranges, including gaps, and disables Apply. The proposed transplant date and lead are assessed together. Lead-only changes preserve the transplant date and move sowing; changing both applies the pair atomically. Date-only changes preserve inherited lead status. No date is saved as a crop default. Use crop default resumes inheritance only when the inherited value is valid. <!-- CHANGE -->
- Harvest editing accepts non-negative whole days, including zero, and retains the matching task-rule action. First-harvest details show the full date and days from sowing. A matching task adds an offset counter, resulting task date and Edit task rule shortcut. Days to first harvest stays calculated from sowing, including nursery time. <!-- CHANGE -->
- Apply updates the canonical draft through existing recalculation and task refresh. Cancel, Escape, close, outside pointer interaction, and context changes discard unapplied input. Live redraws reacquire the marker and preserve the active input. Keyboard users return to the trigger or its replacement summary after closing or applying. Popovers are clamped to the dialog and viewport. <!-- CHANGE -->
- Timeline popovers anchor to their corresponding S, T, HS, or HE marker even when opened from a summary. The opening control remains the focus-return target. A missing marker falls back to the opening summary. Stable lifecycle-stage attributes identify markers independently of their labels and task dots. <!-- CHANGE -->
- The preferred bottom-right corner is 8px above and left of the marker's top-left corner, with no automatic side flipping. Containment takes precedence at edges: clamp to the visible dialog/viewport intersection with an 8px inset and allow internal scrolling for oversized content. <!-- CHANGE -->
- Timeline popovers are absolutely positioned in the scheduler root's local coordinate system so draw.io's translated dialog wrapper cannot displace viewport-based measurements. Validation updates, popover/root size observers, scrolling, and viewport resizing remeasure their position; closing disconnects observers and listeners, including queued stale callbacks. Other shared popover callers retain their existing placement. <!-- CHANGE -->
- The transplant checkbox explicitly says “Also save lead days as default”; dates are never included. The unchecked default checkbox targets the selected variety, or the base plant without a variety. Apply stages only the selected field; main Save commits the planting before attempting optional defaults through existing permission, concurrency, reference, and retry paths. Scheduler cancellation writes no optional timing default. <!-- CHANGE -->
- Applied timing defaults are included in draft recovery and allocation previews, with allocation writes deferred until planting creation. Crop/variety changes clear pending intent. Other edits retain existing automatic lead adjustment; automatic adjustments remain planting-specific and clear pending transplant-default intent. <!-- CHANGE -->
- The configured harvest duration is stored as the planting's harvest_window_days attribute and restored when reopening, including zero and windows shortened by growing conditions. Legacy plantings without the attribute continue to initialize from their crop default. <!-- CHANGE -->
- Allocation lifecycle locks, perennial visibility, and the dedicated defaults editor's existing Save semantics remain in effect. <!-- CHANGE -->

## State Inventory

### Editable state mirrored between DOM and `formState`

| State | DOM control | `formState` key |
| --- | --- | --- |
| Plant | `plantSel` | `plantId` |
| Variety | `varietySel` | `varietyId` |
| City | `citySel` | `cityName` |
| Method category | `methodCategorySel` | `methodCategoryId` |
| Method | `methodSel` | `methodId` |
| First sow/planting date | `startInput` | `startISO` |
| Season/lifespan end | `seasonEndInput` | `seasonEndISO` |
| Season start year | `seasonYearInput` | `seasonStartYear` |
| Harvest window | `harvestWindowInput` | `harvestWindowDays` |
| Minimum yield | `minYieldMultInput` | `minYieldMultiplier` |

`syncStateFromControls()` copies all listed controls into `formState`.

`syncControlsFromState()` has selective `start`, `end`, and `harvest` writes. It
does not fully synchronize every editable control.

### Derived schedule state in `formState`

| Key | Writer |
| --- | --- |
| `sowingSeasons` | `recomputeAnchors()` |
| `activeSowingSeasonId` | `recomputeAnchors()` and the window selector |
| `firstHarvestISO` | Anchor reset, perennial flow, schedule recomputation |
| `lastHarvestISO` | Anchor calculation, perennial flow, schedule recomputation |
| `lastScheduleEndISO` | Perennial flow or schedule recomputation |
| `lastHarvestSource` | Initialized as `auto`; perennial recomputation sets `user` |

### Closure-owned domain state

| State | Responsibility |
| --- | --- |
| `plantsLocal` | Current plant option records |
| `selPlant` | Selected base plant |
| `effectivePlant` | Base plant merged with selected variety overrides |
| `mode` | Current perennial flag |
| `currentVarieties` | Varieties loaded for the selected base plant |
| `currentAllowedMethodCategories` | Allowed categories for the selected plant |
| `currentMethods` | Methods loaded for the selected category |

### Closure-owned interaction state

| State | Responsibility |
| --- | --- |
| `hasPersistedSchedule` | Identifies a valid graph-loaded start until an automatic replacement |
| `userEditedStartThisSession` | Identifies an explicit start edit in the open dialog |
| `taskTemplate` | Current normalized task template |
| `taskRules` | Editable task rules |
| `taskTemplateSource` | Cell, plant, method, none, or unknown |
| `taskDirty` | Indicates an edited task-rule override |
| `taskRecipeBaseline` | Applied recipe rules used to identify content changes | <!-- CHANGE -->
| `taskNavigationBaseline` | Rules restored when local edits are explicitly discarded | <!-- CHANGE -->

## Initialization Sequence

The current order is significant:

1. Copy the supplied plant list.
2. Build the Schedule tab sections and plant selector.
3. Resolve the initial plant.
4. Load method categories and methods for the base plant.
5. Build date, season, harvest, and task controls.
6. Create `formState`.
7. Load varieties and validate the stored variety.
8. Resolve `effectivePlant`.
9. Reload method categories and methods using current preferences/defaults.
10. Build and append schedule rows.
11. Register event handlers.
12. Build Preview, Save, and Cancel actions.
13. Run `recomputeAll('cityChanged')`.
14. Apply mode rendering, date bounds, and timeline rendering.
15. Resolve the initial task template.
16. Build the Tasks tab.
17. Render the initial task list.
18. Show the dialog.

The initial schedule recomputation occurs before the Tasks tab DOM and
`refreshTaskTemplateFromSelection()` dependencies are fully initialized.

## Update Policies

`recomputeAll(reason)` currently defines the schedule policy:

| Reason | Anchor call | Start overwrite | End overwrite | Schedule recompute |
| --- | --- | --- | --- | --- |
| `plantChanged` | `recomputeAnchors(true, true)` | Yes | Yes | Yes |
| `varietyChanged` | `recomputeAnchors(true, true)` | Yes | Yes | Yes |
| `yearChanged` | `recomputeAnchors(true, true)` | Yes | Yes | Yes |
| `cityChanged` | `recomputeAnchors(false, false)` | Only when sow is clean | No | Yes |
| `methodChanged` | `recomputeAnchors(false, false)` | Only when sow is clean | No | Yes |
| `startChanged` | `recomputeAnchors(false, false)` | No after dirty flag | No | Yes |
| `hwChanged` | `recomputeAnchors(false, false)` | Only when sow is clean | No | Yes |

After a recognized non-perennial reason, `recomputeAll()` renders start, end,
harvest, bounds, note, and timeline.

For perennials, `recomputeAll()`:

1. Computes lifespan end from the planting date and lifespan years.
2. Writes the end into the DOM and `formState`.
3. Clears first harvest.
4. Keeps harvest values null and uses lifespan end only as the schedule end.
5. Updates harvest display, bounds, and timeline.
6. Returns before the reason switch.

## Event Flow Matrix

The order below is the current call order.

### Plant selection change

1. Resolve the selected base plant from `plantsLocal`.
2. Set `selPlant`, plant label, `mode`, and `formState.plantId`.
3. Load varieties, select the base plant, and clear `varietyId`.
4. Resolve `effectivePlant`.
5. Load allowed method categories.
6. Load methods for the selected category.
7. Copy selected method values into `formState`.
8. Reset harvest window to the effective plant default.
9. Synchronize controls into `formState`.
10. Apply perennial or non-perennial mode mutation.
11. Run `recomputeAll('plantChanged')`.
12. Refresh the task template.

### Variety selection change

1. Update variety button state.
2. Synchronize controls into `formState`.
3. Resolve `effectivePlant`.
4. Reload allowed method categories.
5. Reload methods.
6. Reset harvest window to the effective plant default.
7. Run `recomputeAll('varietyChanged')`.
8. Refresh the task template.

### Method category change

1. Synchronize controls into `formState`.
2. Reload methods for the category.
3. Synchronize controls again.
4. Run `recomputeAll('methodChanged')`.
5. Refresh the task template.
6. Render the Tasks header.

### Method change

1. Synchronize controls into `formState`.
2. Run `recomputeAll('methodChanged')`.
3. Refresh the task template.
4. Render the Tasks header.

### City change

The city control is now read-only; this flow remains an internal initialization path rather than a user-editable location override. <!-- CHANGE -->

1. Launch an async wrapper.
2. Run `recomputeAll('cityChanged')`.

The event listener itself does not return the wrapper promise.

### Season year input

Standalone dialogs launch `recomputeAll('yearChanged')` asynchronously. Outside editing, Occupancy browses the year without modifying a planting.

During canvas editing the Occupancy field and arrows use `changeCanvasYear` on the current draft. A complete year shifts the visible primary date and any perennial end date by the year difference. February 29 becomes February 28 when necessary. `recomputeAll('canvasYear')` refreshes the climate and harvest for the shifted date. A missing season or invalid transplant lead produces feedback and leaves the user's values intact. Only the latest year request can finish publishing the draft. Save waits for that calculation, and Cancel returns to the browsing year.

### First sow/planting date input

1. Set `userEditedStartThisSession`.
2. Synchronize controls into `formState`.
3. For perennials, recompute lifespan end and update the note.
4. For non-perennials, launch `recomputeAll('startChanged')`.

The non-perennial recomputation promise is not awaited by the handler.

### Season/lifespan end input

1. Synchronize controls into `formState`.

### Harvest window input

1. Synchronize controls into `formState`.
2. Run `recomputeAll('hwChanged')`.
3. Refresh the task template.

### Minimum yield input

1. Synchronize controls into `formState`.
2. Recompute the schedule-derived harvest dates.

### Plant add

1. Open the plant editor in add mode.
2. Reload plant options.
3. Select the saved plant.
4. Dispatch a synthetic plant `change` event.

The synthetic event's async listener is not awaited by `dispatchEvent()`.

### Plant edit

1. Synchronize controls into `formState`.
2. Open the plant editor.
3. Call `afterPlantOrVarietySaved()`.
4. Reload plants and select the preferred plant.
5. Dispatch a synthetic plant `change` event.
6. Continue independently by synchronizing state.
7. Reload and select the preferred variety.
8. Resolve the effective plant.
9. Reload method categories and methods.
10. Run `recomputeAll('plantChanged')`.
11. Refresh the task template.

Steps 5 and 6 begin overlapping update chains.

### Variety add/edit

1. Synchronize controls into `formState`.
2. Open the plant editor in variety mode.
3. Reload variety options and select the saved variety.
4. Synchronize controls.
5. Resolve the effective plant.
6. Reload method categories and methods.
7. Run `recomputeAll('varietyChanged')`.
8. Refresh the task template.

### Task template refresh

1. Synchronize controls into `formState`.
2. Render the Tasks header.
3. Stop when the cell has an override or `taskDirty` is true.
4. Resolve the template for current plant and method.
5. Replace template source and task rules.
6. Clear the task editor.
7. Render the task list and header.

### Preview

1. Synchronize controls into `formState`.
2. Build `ScheduleInputs`.
3. Compute schedule rows.
4. Show an inline error when no rows exist.
5. Otherwise render the preview table.

### Save

1. Synchronize controls into `formState`.
2. Build `ScheduleInputs`.
3. Normalize current task rules into a version 2 template.
4. Compute and validate the schedule before mutation.
5. Derive cell task-template persistence intent.
6. Apply the graph mutation in an mxGraph model transaction.
7. Apply the primary planting/default changes, then create an optional new recipe through guarded retryable storage; manager imports remain independent. <!-- CHANGE -->
8. Roll back the graph edit when later schedule persistence fails. <!-- CHANGE -->
9. Emit tasks for the saved plan.
10. Close the dialog.

### Cancel

1. Close the dialog.

No graph or task-template persistence occurs.

## Schedule Computation Side Effects

`recomputeAnchors()`:

- Loads effective plant and city data.
- Computes the climate feasibility window.
- Writes feasibility and auto-harvest values into `formState`.
- May overwrite start and season end according to policy flags.
- Writes feasibility, date, harvest, note, and bounds DOM.
- Catches errors and writes the inline error bar.

`recomputeLastHarvestFromSchedule()`:

- Rebuilds schedule inputs from current state.
- Computes a single planting schedule.
- Writes first harvest, last schedule end, and last harvest.
- Writes harvest DOM.
- Logs and suppresses computation errors.

## Save Mutation Surface

The graph save path can mutate:

- `task_template_json`
- `season_start_year`
- `gdd_to_maturity`
- `days_maturity`
- `variety_id`
- `variety_name`
- `start_cooling_threshold_c`
- `label`
- `plant_id`
- `plant_name`
- `plant_abbr`
- `city_name`
- `method_category_id`
- `method_id`
- `tbase_c`
- `sow_date`
- `germ_date`
- `transplant_date`
- `maturity_date`
- `harvest_start`
- `harvest_end`
- `lifespan_start`
- `lifespan_end`
- `plant_yield`
- `yield_unit`
- plant-spacing attributes written by `applyPlantSpacingToGroup()`

Additional save effects:

- Retiles and refreshes the group.
- Does not save or delete legacy plant/variety task-template rows. <!-- CHANGE -->
- Dispatches the `tasksCreated` window event.
- Snapshots every attribute in the schedule patch and restores the snapshot when
  graph mutation, schedule persistence, or task emission fails. <!-- CHANGE -->
- Retiles only after persistence and task emission succeed.

## Known Concurrency Surface

There is currently no request token, cancellation, queue, or stale-result check.
The following operations can overlap:

- Rapid plant, variety, city, method, year, date, and harvest-window changes.
- Synthetic plant change plus the remaining `afterPlantOrVarietySaved()` flow.
- Schedule recomputation plus task-template resolution.
- Multiple task-template resolutions from rapid method changes.

Potential stale commits include:

- `effectivePlant`
- variety options
- method category and method options
- feasibility dates
- harvest dates
- task template source and rules
- rendered headers and timelines

These are documented current risks. Phase 1 does not intentionally preserve a
specific stale-write result because completion order depends on asynchronous
latency.

## Refactor Invariants

Unless a behavior change is separately approved:

1. Preserve the event-specific start/end overwrite policies.
2. Preserve perennial label, visibility, date, and disabled-state behavior.
3. Preserve plant and variety default selection behavior.
4. Preserve method preference and fallback ordering.
5. Preserve persisted-start and session-edit intent as separate state.
6. Preserve cell-template precedence over named variety/crop defaults and built-in method tasks. <!-- CHANGE -->
7. Preserve dirty task rules across selection refreshes.
8. Preserve preview validation and error messages.
9. Preserve validation-before-graph-mutation behavior.
10. Preserve graph rollback when schedule persistence fails. <!-- CHANGE -->
11. Preserve the saved attribute set and `tasksCreated` event.
12. Preserve no-mutation Cancel behavior.

## Phase 2 Implementation

Phase 2 partitions state without changing event orchestration:

- `dialogState.selection`
- `dialogState.scheduleInputs`
- `dialogState.scheduleDerived`
- `dialogState.taskEditor`
- `dialogState.async`

The existing flat `formState` contract remains as a compatibility facade over
the first three partitions. Existing scheduler helpers therefore retain their
input shape while state ownership becomes explicit.

DOM synchronization is divided into:

- `syncSelectionStateFromDom()`
- `syncScheduleInputStateFromDom()`
- `syncStateFromDom()`
- `renderScheduleInputDates()`
- `renderFeasibilityWindow()`
- `renderHarvestResults()`
- `renderModeSections()`
- `renderStartDateBounds()`
- `renderDaysToFirstHarvest()`
- `renderStartNote()`
- `renderTimeline()`
- `syncDomFromState()`

`dialogState.async.updateVersion` is reserved for the next orchestration phase.
It is intentionally unused in Phase 2 so async behavior remains unchanged.

## Phase 3 Implementation

Phase 3 introduces `runUpdateFlow(reason, options)` as the single owner of
selection-driven and schedule-driven update chains.

The orchestrated reasons are:

- `plantChanged`
- `varietyChanged`
- `methodCategoryChanged`
- `methodChanged`
- `cityChanged`
- `yearChanged`
- `startChanged`
- `seasonEndChanged`
- `hwChanged`
- `minYieldChanged`

Plant and variety add/edit actions invoke the orchestrator directly. The
schedule dialog no longer uses synthetic plant `change` events to start async
work.

The existing `recomputeAll(reason)` policy remains in place beneath the
orchestrator. Step-object conversion belongs to Phase 4.

### Async update protection

Each `runUpdateFlow()` call increments `dialogState.async.updateVersion` and
receives an `isCurrent()` guard. Async loaders fetch into local variables and
check the guard before committing:

- effective plant
- variety options
- method-category options
- method options
- feasibility results
- schedule-derived harvest results
- task-template results

The Tasks-tab refresh snapshots the current version. It does not increment the
version, so opening the tab does not cancel an active schedule update.

Race behavior therefore changes intentionally: stale async results are ignored
instead of overwriting a more recent user selection.

## Phase 4 Implementation

Phase 4 replaces reason branches with explicit named steps.

`UPDATE_FLOWS` maps each reason to an ordered sequence:

| Reason | Steps after `readDomState` |
| --- | --- |
| `plantChanged` | Prepare plant selection, compute replacing anchors, refresh tasks |
| `varietyChanged` | Prepare variety selection, compute replacing anchors, refresh tasks |
| `methodCategoryChanged` | Reload methods, compute preserving anchors, refresh tasks, render task header |
| `methodChanged` | Compute preserving anchors, refresh tasks, render task header |
| `cityChanged` | Compute preserving anchors |
| `yearChanged` | Compute replacing anchors |
| `startChanged` | Prepare start date, compute preserving anchors |
| `seasonEndChanged` | No additional step |
| `hwChanged` | Compute preserving anchors, refresh tasks |
| `minYieldChanged` | Compute harvest only |

The named step vocabulary is:

- `readDomState`
- `preparePlantSelection`
- `prepareVarietySelection`
- `reloadMethodsForCategory`
- `prepareStartDate`
- `computeReplacingAnchors`
- `computePreservingAnchors`
- `computeHarvestOnly`
- `refreshTaskTemplate`
- `renderTaskHeader`

`executeUpdateSteps()` runs the flow sequentially and stops when a step fails,
becomes stale, or explicitly completes the flow. Perennial start-date handling
uses explicit early completion.

The former `recomputeAll(reason)` switch has been removed.
`recomputeScheduleWithAnchorPolicy()` now receives the start/end overwrite
policy directly.

## Phase 5 Implementation

Phase 5 groups the established steps and private helpers behind five
closure-local controllers:

### `plantVarietyController`

Owns:

- Plant-selection preparation
- Variety-selection preparation
- Effective plant resolution
- Variety loading and button state
- Annual/perennial mode application and rendering

### `methodController`

Owns:

- Allowed method-category loading
- Method loading for a category
- Method-category selection preparation

### `anchorWindowController`

Owns:

- Start-date preparation
- Feasibility-anchor recomputation
- Feasibility-window, date-bound, and start-note rendering

### `harvestTimelineController`

Owns:

- Full schedule recomputation
- Harvest-only recomputation
- Harvest-result, days-to-harvest, and timeline rendering

### `taskTemplateController`

Owns:

- Task-template refresh for the current selection
- Task header rendering
- Task-rule list rendering

The controllers remain inside `buildScheduleDialog()` so they can use the
existing closure state without introducing broad dependency objects. Low-level
functions remain private implementation details. Initialization and update-step
handlers consume controller methods.

This phase does not split controllers into separate files. A file-level split
would require explicit interfaces for DOM references, model services, state,
and rendering, increasing the behavioral surface during this refactor.

## Phase 6 Implementation

Phase 6 applies version and lifecycle guards at the centralized async
boundaries.

### Update-flow protection

Every `runUpdateFlow()` invocation owns an update version. A step may commit
state or DOM changes only while:

- Its update version is still current.
- The schedule dialog is active.
- The mounted dialog root remains connected.

A newer update invalidates every older update flow.

### Named operation protection

Independent async actions use per-operation versions:

- Plant editor
- Variety editor
- Feasibility explanation
- Preview
- Save
- Restore built-in tasks
- Task editor
- Task-rule save
- Reset tasks
- Tasks-tab loading

Starting another operation with the same name invalidates the previous
continuation. Selection-dependent operations also capture the current update
version, so a plant, variety, method, city, year, or schedule change invalidates
their pending result.

### Dialog lifecycle

Save and Cancel close the dialog through `closeScheduleDialog()`, which
invalidates all pending work before calling `ui.hideDialog()`.

A `MutationObserver` also detects removal performed outside those controls.
This covers replacement by another editor dialog and other host-driven closes.
The observer is disconnected when the dialog becomes inactive.

### Save isolation

Save now:

- Rejects duplicate clicks while a save is running.
- Captures plant, method, task-template, and override intent in a snapshot.
- Uses the snapshot inside deferred persistence callbacks.
- Stops before graph mutation if its selection or dialog lifecycle becomes
  stale.

Once graph mutation begins, the existing graph transaction and database
rollback behavior remains responsible for atomicity.

### Intentional race behavior

Stale results are ignored instead of overwriting newer state. This applies to
editor returns, schedule updates, previews, explanations, task-template loads,
and task-rule validation.

The underlying model operations are not physically canceled. They may finish
in the background, but their stale results cannot update the dialog.

## Phase 7 Implementation

Phase 7 extracts save and apply responsibilities from the Save button callback.

### Dialog orchestration

`runSaveFlow()` remains inside `buildScheduleDialog()` and owns only
dialog-specific behavior:

- Reject duplicate saves.
- Start the guarded `save` operation.
- Disable and restore the Save button.
- Synchronize DOM values into state.
- Build the schedule context.
- Present errors while the dialog operation remains current.
- Close the dialog after a successful application.

### Save snapshot

`createScheduleSaveSnapshot()` captures the persistence inputs before graph
mutation:

- Plant ID
- Method ID
- Selected recipe identity and captured source revision <!-- CHANGE -->
- Normalized task template
- Cell-level task-template override value

Later persistence reads only this snapshot. It does not read mutable dialog
state.

### Default persistence

Recipe and default-assignment actions save immediately through the scoped reference transaction. The planting footer saves its independent task snapshot and source provenance; it never saves or deletes reusable task defaults. <!-- CHANGE -->

Default assignments resolve by variety, crop, then built-in method tasks for the exact method and grown-for stage. Old plant/variety task-template rows are retained only as history. A sole existing compatible recipe is not selected automatically. Exactly one recipe newly imported during a manager session is used after protecting the planting draft. <!-- CHANGE -->

The recipe library manages assignment replacement and clearing. Deletion or compatibility changes must first resolve affected assignments. Switching recipes with local task edits or a new-recipe draft offers Discard changes and Cancel. Import recipes… opens the manager import tab, retains scheduler drafts, and reports distinct surviving imported IDs. One compatible import offers Use imported recipe or Keep current tasks when replacement needs confirmation; multiple imports retain the selection. Imports survive scheduler cancellation. See the task-recipes documentation for the action and inheritance contract. <!-- CHANGE -->

### Schedule application

`applyScheduleSave()`:

1. Computes and validates the complete schedule.
2. Rechecks the Phase 6 operation token before graph mutation.
3. Calls `applyScheduleToGraph()` with the computed result and snapshot.
4. Supplies default persistence through `afterGraphUpdate`.

Database persistence therefore still occurs after graph mutation succeeds.
`applyScheduleToGraph()` retains responsibility for rolling back the graph edit
when the deferred database operation fails.

### Boundaries and residual risk

Detailed graph mutation, cell attribute writes, and task emission remain in
`applyScheduleToGraph()`. Splitting that transaction during this phase would
increase rollback risk and expand the behavioral surface.

Once graph mutation starts, cancellation remains intentionally disabled. The
transaction completes or follows its existing rollback path.

## Architecture Consolidation

This section supersedes the transitional Phase 2 through Phase 7 ownership
descriptions where they conflict with the final implementation.

### Canonical state

`dialogState` is the sole dialog-state owner:

- `selection` owns plant, variety, city, method category, and method IDs.
- `scheduleInputs` owns editable schedule constraints and dirty intent.
- `scheduleDerived` owns computed feasibility and harvest values.
- `taskEditor` is passed exclusively to the task subsystem.
- `async` owns update versions and save locking.

The flat `formState` compatibility facade has been removed.
`buildScheduleContextFromState()` receives `selection` and `scheduleInputs`
explicitly.

### Control planes

Every mutation-producing dialog event enters one of four paths:

- Schedule and selection events call `runUpdateFlow(reason)`.
- Task actions enter the task subsystem's private `runTaskFlow(reason)`.
- Save calls `createScheduleSaveCoordinator().coordinate()`.
- Cancel and successful save call `closeScheduleDialog()`.

Tab switching, focus restoration, and task-editor field visibility remain
view-only interactions.

### Subsystems

`createPlantVarietySubsystem()` owns:

- Plant and variety lists
- Selected and effective plant references
- Plant/variety editor return handling
- Plant and variety reconciliation
- Mode derivation
- Plant/variety selector rendering

Method reconciliation remains an injected callback because methods are a
downstream dependency of the selected effective plant.

`createTaskSubsystem()` owns:

- Task-template initialization and selection refresh
- Task state and dirty/reset/delete intent
- Header and list rendering
- Inline editor construction and validation
- Add, edit, delete, reset, and restore command flows
- Task contribution to the schedule-save snapshot

Its public surface is `root`, `refreshFromSelection()`, `render()`, and
`getSaveSnapshot()`.

### Prepare, compute, and render

Update flows use explicit responsibilities:

- `prepare*` functions read or reconcile input state.
- `compute*` functions update derived state.
- `renderSelectionMode()` updates selectors, labels, mode, and defaults.
- `renderWindowState()` updates dates, bounds, feasibility values, and notes.
- `renderHarvestTimeline()` updates harvest results and timeline status.
- The task subsystem's `render()` updates its header, list, and requested
  editor cleanup.

Async plant, variety, and method loaders commit state only. Their selector DOM
updates occur in `renderSelectionMode()`.

### Async guards

`createAsyncGuardRegistry()` supplies every asynchronous flow with the same
guard interface:

```text
guard.isCurrent()
```

The registry supports update-version guards, named operation scopes, and
global invalidation on close. Async continuations check their guard after
awaited work and before committing state or DOM.

### Save coordination

`createScheduleSaveCoordinator()` owns:

- Duplicate-save locking
- DOM-to-state synchronization
- Schedule-context construction and validation
- Task snapshot collection
- Graph application
- Independent manager imports and deferred optional new-recipe saves <!-- CHANGE -->
- Error presentation
- Successful dialog close

The Save button delegates directly to `coordinate()`.

Recipe/default actions use their own reference transactions. Schedule persistence failures
use the explicit attribute snapshot restoration path. <!-- CHANGE --> Once graph mutation
begins, the operation completes or compensates rather than being canceled.

## Reliability Contracts

### Auto-window results

A new ordinary planting without a specified crop chooses its crop and active season <!-- CHANGE -->
before opening: prefer a window open today, otherwise the earliest upcoming start, <!-- CHANGE -->
otherwise the latest ended window. Crop names break ties alphabetically. Comparisons <!-- CHANGE -->
use displayed planting dates, including transplant lead time, in the selected year's <!-- CHANGE -->
computed windows. If no window is available, retain the original first-crop fallback. <!-- CHANGE -->
Existing crops, allocation drafts, and companion/turnover defaults are preserved; <!-- CHANGE -->
year changes and background ranking retain the current crop selection. <!-- CHANGE -->

`computeAutoStartEndWindowForward()` returns:

- `feasible: true` with concrete feasibility and harvest dates.
- `feasible: false` with every derived date set to `null`.
- `harvestEndSemantics: "exclusive"` in both cases.

The dialog renders `No feasible window.` for an infeasible annual auto-window. It
does not place scan-start or scan-end fallback dates into editable schedule
state. A persisted or session-edited start remains visible for correction, and
Preview/Save validate the selected date directly. Sowing seasons are guidance
and defaults, not a hard save boundary. Thermal schedule problems can surface as
runtime warnings when the selected date passes the non-thermal gates; those
warnings are recomputed when inputs change and are not persisted as cell
attributes.
The Schedule summary renders those runtime warnings as de-duplicated bullet
points in the Feasibility tile, once per distinct diagnostic. The inline sow-date note and timeline do not repeat these warnings or the selected-date classification. Distinct contextual notes, errors and empty states remain available. <!-- CHANGE -->
Warnings use brief sentences: “Too little warmth before frost; dates approximate.” and “Yield: 34% of normal (minimum: 50%).” Warmth warnings identify the actual limiting deadline, including lethal cold, crop temperature limits and the planning horizon. Unknown warning types retain their existing wording. <!-- CHANGE -->
Summary warnings are readable text without buttons, tooltips or a Details disclosure. Full diagnostic messages and metadata remain unchanged in memory; technical explanations and calculation multipliers are omitted from the panel and window popovers. De-duplication uses original messages so distinct diagnostics with identical concise text remain separate. <!-- CHANGE -->

### Harvest end

Annual `harvestEnd` is an exclusive boundary. A seven-day window beginning
May 1 ends May 8, representing `[May 1, May 8)`. A zero-day window has equal
start and end dates.

### Lifecycle result shapes

Schedule computation returns a discriminated result:

- `kind: "annual"` includes maturity and harvest stages.
- `kind: "perennial"` includes `lifespanStartISO` and `lifespanEndISO`.

Perennial timelines retain only the planting date. Germination, transplant,
maturity, and harvest values are null. Perennial persistence writes
`sow_date`, `lifespan_start`, and `lifespan_end` while clearing annual stage
attributes. Annual persistence clears stale lifespan attributes.

### Compact lifecycle timeline

Sowing windows use the original rounded chart capsule: green fill `#bbf7d0`, <!-- CHANGE -->
a continuous 1 px green outline `#86efac`, `999px` radius, and `0.78` opacity. <!-- CHANGE -->
Warning segments use pastel yellow `#fef08a` inside that same outline. These <!-- CHANGE -->
chart colours stay fixed in Parchment and Night mode under the shared appearance <!-- CHANGE -->
contract's chart-series exception; general UI success/warning tokens do not supply <!-- CHANGE -->
their fills. The grey next-year continuation retains `#e5e7eb` with a dashed <!-- CHANGE -->
`#9ca3af` border. Risk fills live inside the current-year capsule and cannot cover <!-- CHANGE -->
its outline or the continuation. Narrow windows remain clipped to rounded ends. <!-- CHANGE -->
The risk legend, warning tooltips, accessible labels, and inset keyboard-focus <!-- CHANGE -->
outline provide information beyond colour. This styling does not change dates, <!-- CHANGE -->
feasibility, risk classification, or selection behaviour. <!-- CHANGE -->

The Schedule tab Timeline section renders annual and biennial schedules only.
Perennial schedules keep the Timeline section hidden because the perennial core
does not compute germination, transplant, maturity, or harvest milestones.

The compact timeline uses the full lifecycle scan range for the selected season
year and crop lifecycle. It shows all feasible sowing seasons as background
bands, a subtle Today marker when today falls inside the range, and visible
milestones for sowing, transplant when applicable, first harvest, and harvest
end. The x-axis shows quarterly month labels and a separate year row below the
rail. Germination and maturity remain available in the exact-date details text
and marker tooltips so crowded compact layouts do not drop stage dates.

Milestone labels are stacked into a bounded number of rows. This keeps the
right-column Timeline section stable for short crops and dense milestone dates,
but close dates can still be visually compressed on the season-scale track. The
details text is the exact-date fallback.

### Nearby planting timing and crop compatibility <!-- CHANGE -->

The date field and the **Nearby plantings** list share the current computed <!-- CHANGE -->
occupancy window: transplant/bed entry when present, otherwise sowing, through harvest <!-- CHANGE -->
end or perennial lifespan end. Edit schedule and derived scheduling use the navigator's <!-- CHANGE -->
spatial overlap cluster; Allocate uses its selected bed's occupancy. Editing excludes <!-- CHANGE -->
the target planting, while creating a companion or turnover retains its source. <!-- CHANGE -->

Annual dialogs combine each planting's start difference or neighboring gap, overlap <!-- CHANGE -->
compatibility and relevant date into one wrapping row. For example: “Kale · starts <!-- CHANGE -->
238d later · compatibility unknown · harvest ends Sep 17.” Every overlap stays visible <!-- CHANGE -->
and validation checks every overlapping planting. Touching occupancy <!-- CHANGE -->
dates count as overlap. Invalid calendar dates and reversed ranges are ignored. <!-- CHANGE -->

Compatibility uses current database relationships for the selected crop IDs, refreshed <!-- CHANGE -->
on opening, crop changes, and Save. Obsolete asynchronous crop lookups cannot replace <!-- CHANGE -->
the current selection's ratings. Finite negative ratings block Save before mutation; <!-- CHANGE -->
finite zero/positive ratings are companions. Missing, unreadable, or unrated pairs <!-- CHANGE -->
show **Compatibility unknown** and permit Save. Saved companion/turnover metadata is <!-- CHANGE -->
context only and never supplies the compatibility rating. <!-- CHANGE -->

The nearby rows include all overlaps and the nearest preceding and following <!-- CHANGE -->
non-overlapping plantings, deduplicated by planting ID. A crop starting before the <!-- CHANGE -->
current occupancy start shows **Harvest end**; a crop starting on or after it shows <!-- CHANGE -->
**Occupancy start**. Earlier perennial neighbors show **Occupancy/lifespan end**. <!-- CHANGE -->
Each entry names the crop, timing and actual date; compatibility appears only for <!-- CHANGE -->
overlaps. Separate contextual date lanes and markers are omitted. Dates in a different <!-- CHANGE -->
year from the selected season retain their year; context does not extend the axis. <!-- CHANGE -->
Rows use stable chronological ordering, disambiguate crop varieties, and wrap within <!-- CHANGE -->
the dialog's scrolling body. Allocation recommendation details remain separate. The <!-- CHANGE -->
timeline remains hidden when the selected crop itself is perennial. <!-- CHANGE -->

Clicking the sow milestone retains its existing date-field focus behavior. <!-- CHANGE -->
For methods with nursery lead days, T opens the combined transplant editor. HS opens first-harvest details; HE <!-- CHANGE -->
opens the harvest-window editor. Matching task rules still produce task dots. <!-- CHANGE -->
Harvest popovers offer Edit task rule, which opens the first matching rule in <!-- CHANGE -->
the same deterministic display order used by the task list. Transplant rules <!-- CHANGE -->
remain accessible through the Tasks tab. Generated occurrences are not edited <!-- CHANGE -->
directly from the timeline. <!-- CHANGE -->
Marker spacing settles neighboring clusters together so expanded clusters do <!-- CHANGE -->
not obscure one another, while retaining the existing rail and dates. <!-- CHANGE -->
Task-dot state is recomputed after the task preview refresh so generated
occurrence dates influence the same deterministic display order.

### Identifier normalization

`normId()` trims and lowercases method-category and method identifiers. DB
rows, lookup inputs, defaults, selector values, task-template keys, graph
attributes, and schedule inputs use the normalized form. Case-insensitive SQL
lookups prefer an already-lowercase row when invalid case-only duplicates
exist.

### Graph compensation

Save builds one explicit attribute patch and snapshots the prior presence and
value of every patched attribute. Failures during graph mutation, deferred DB
persistence, or task emission restore that snapshot in a new graph-model
transaction. Attributes that were originally absent are removed rather than
restored as empty strings.

Retiling occurs only after required persistence and task emission succeed.
Compensation cannot undo a committed DB write or side effects already performed
by external task-event listeners.


## Completed-proposal creation and growth labels <!-- CHANGE -->

Bed-first saves and Allocate create a planting directly from its completed proposal,
including crop identity, geometry, spacing, offsets, disabled slots, and fit intent.
The factory generates the initial circles or LOD summary once; it does not create
or auto-fit a temporary default planting. Selection is deferred until the caller
has finished creating its planting and tasks. Creation notifications ignore groups
that have been removed or replaced. <!-- CHANGE -->

All scheduler submissions acquire the same save lock before asynchronous work.
Closing the dialog invalidates pending submissions before graph mutation. A failed
new-target/task transaction is reversed before publication to Undo history; later
save compensation removes a newly created target rather than leaving it in the
diagram. Companion defaults regenerate a layout only when its spacing or offsets
actually change. <!-- CHANGE -->

Deferred module parenting processes only cells still registered in the model and
excludes generated planting circles and summaries from generic auto-parenting.
It cannot resurrect deleted children after retiling, rollback, or Undo. Existing
saved stray circles are not automatically removed. <!-- CHANGE -->

Live plant-circle labels retain their native harvest size inside SVG/HTML redraw, with an 8 CSS-pixel on-screen minimum at low zoom. Growth estimates affect only the optional blue dashed outline; selection, LOD expansion and preview cleanup keep labels stable. Model font styles and exports retain the native harvest-sized label. Preview visibility remains owned by the preview. <!-- CHANGE -->

### Sowing-window explanations <!-- CHANGE -->

- The timeline label is **Season**. The color legend and native band tooltips are removed. Hover or keyboard focus on each green segment shows Valid sowing window with that exact segment’s start/end in sowing-date coordinates, including nursery time. Yellow segments show Sowing window — warnings, their own range and concise warnings from that segment, independently of the selected-date estimate. Grey continuation shows its preview range and the year-switch explanation. <!-- CHANGE -->
- Clicking a window pins its explanation without changing any dates. Enter/Space activates the focused segment; Escape, outside interaction or timeline/context replacement dismisses it. Pointer travel into the explanation keeps it open. The existing warning-popover lifecycle is shared; window popovers use above-left placement, dialog/viewport clamping, internal scrolling and size-observer cleanup. <!-- CHANGE -->
