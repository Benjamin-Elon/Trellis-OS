# Equipment and workload planning

Equipment is configured once per garden, then matched to actual task types and plan context. The equipment editor opens on a tool, shows its unfinished planned tasks, and keeps suitability, time rules, maintenance, costs, and notes in disclosures. Task types are edited under **Planning settings**.

## User workflow

Choose **My tools → + Add tool** to search the [illustrated catalogue](equipment-catalogue.md), filter by work category and tool type, preview a tool or add several tools to the wishlist. Choose a picture for a custom tool with **Choose illustration**. In shared projects, **Save**, **Save & Close** and **Commit changes** check every tool against your gardens’ accepted definitions. From project inventory, choose the destination garden if you own several. A single eligible garden is selected automatically.

New tools and edits to shared definitions appear together with any affected tasks or capabilities. Choose **Review details** to inspect changes, **Back to editing** to keep the draft, or **Approve & save** to accept the batch and save your inventory. **Review definitions** remains available for a separate Garden references review.

Ownership, availability, quantity, costs, storage and personal notes stay private. Changing those fields or removing a tool from inventory needs no approval. Removing a tool keeps its definition available for later use. If a save fails after approval, keep the editor open and retry **Save**. Trellis checks what was accepted before asking for approval again.

Quantity defaults to one for older tools. Each entry represents identical units with one status, storage location and service history. Use **Tool actions → Duplicate** when units need separate dates or locations. Maintenance time, cost and replacement price are per unit. The overview scales annual maintenance and replacement reserves by quantity. A year-based interval of six months (0.5 years) counts twice a year. Next service uses whole calendar months from the last maintenance date, clamping to the end of shorter months. Season, task and hours-used intervals have no inferred date. Quantity has no effect on reservations, crew requirements or work time.

**Planned tasks** compares the currently selected tools with adding this tool. The preview shows the individual estimate against no tools and the effect of combining tools, including setup, cleanup and stacking rules. Only positive additional savings count in the summary. Estimates that require a crew, skill or other check appear separately. Tools already selected do not contribute new savings. Open the task card to apply a change.

Choose a built-in preset or **Custom tool**, set its availability, select task types under **Helps with**, and adjust time assumptions. New additions start on the wishlist; adding a definition never claims ownership. Existing inventory and ownership are preserved.

**People required to operate this tool** groups **Minimum** and **Maximum** side by side. Both accept whole numbers of at least one; raising the minimum raises the maximum when necessary. Maximum describes supported tool operators, so additional people assigned to the task remain allowed.

A selected task offers a **Task type** dropdown and an equipment dropdown with checkboxes. **Suggested tools** are advisory. **Apply tools** saves an explicit set and changes the field to **Selected tools**. **No tools** saves an empty set; **Use suggestions** removes the explicit set without automatically applying recommended savings. An overridden task type offers **Use source task type**.

Recurring tasks ask whether to apply task-type or tool changes to **This occurrence** or **Series**. Series edits change the current planting’s saved rule and unfinished occurrences. They preserve other occurrence overrides and completed tasks, and do not modify shared recipes. Source-rule edits require a unique reciprocal planting link and permission to edit the source and affected tasks.

## Planning settings

Planning settings has four visible destinations: **Task types**, **Tool time rules**, **Maintenance & costs**, and **Warnings**. Task types use one form for details, work time, setup/cleanup, and Advanced settings. The list can be searched by name or category. The equipment overview starts collapsed while planning. <!-- CHANGE -->

Each work-time row combines a configured measurement unit, its independent time estimate, and a default-unit choice. **Display time in** switches the form between minutes and hours without changing stored precision or acquiring an editing hold. Stored durations remain hours. A blank rate is omitted from `baseHoursPerUnit` and means **Not estimated yet**; an explicit zero remains a valid estimate. Rendering must never insert zero rates into the draft. Setup and cleanup are added once per task. <!-- CHANGE -->

**Remove from choices** removes the unit from `allowedQuantityBases` while retaining its saved rate for existing tasks. Retained rates appear under Advanced and are restored when their unit is added again. Choose another default before removing the default unit; at least one configured unit remains. Unknown imported unit keys are preserved. **Add missing built-in task types** merges missing definitions without overwriting existing values. <!-- CHANGE -->

The reports remain read-only. Tool time rules and maintenance show current dialog settings and link to the corresponding tool editor section. Warnings use saved plan/reference settings and can open the affected task. Navigation and report actions retain shared Commit/Discard/Stay handling; expanding a section, searching, and changing display units do not require a transition. Read-only snapshots permit browsing and export while disabling catalog changes. <!-- CHANGE -->

## Matching and estimates

**Helps with** is the authoritative matching list. Available matching tools with verified requirements rank before conditional tools, followed by total estimated time and stable name/ID ordering. Unavailable tools and unmet requirements appear separately as opportunities. Existing unsuitable or missing selections remain visible. Crop preferences, bed preferences, and capabilities do not participate in active matching or warnings.

Positive useful-scale bounds and minimum crew are checked against known plan facts. Zero bounds are unrestricted. Crew counts use distinct valid task assignees; no assignments remain unknown. Extra assignees do not violate the maximum supported operator count. Skill requirements remain conditions because operator skills are not currently structured in the plan.

New time rules can target only linked task types. Removing a link keeps its time rules saved but inactive; relinking restores their use. Task types describe broad jobs: harvesting tools can help with cutting or transport without claiming that the selected set covers every part of the task.

Explicit task quantities take precedence, including zero. Otherwise the resolver can derive one occurrence, actual plant count, planting area using the tiler’s canonical scale, or one identified bed. Unsupported quantities, such as unrecorded row length or harvest weight per occurrence, remain unknown. **Set job quantity** supplies an optional value and supported unit.

Only saved selected tools affect workload estimates. The best non-stackable rule is combined with explicitly stackable rules using the existing multiplier limits. Each usable selected tool contributes setup and cleanup once, including tools without an efficiency rule. Crew count never divides the estimate. Unmet availability, crew, and scale requirements are explained.

Saving a task type, tool set, or quantity updates the estimate. When no estimate can be calculated, the planning panel retains the previous hours with an explanation. Week view uses a 60-minute fallback for a new booking without a usable estimate.

## Week view and task duration

Drag the top, bottom, or a corner of a scheduled card to preview its time range and duration. The start comes from the tasks above it. The duration snaps to the nearest 15 minutes with a 15-minute minimum. Dragging a side changes only the lane width.

A manual resize applies to that occurrence, even after moving it to another day. When the quantity changes, Trellis scales the work portion from the original resize and adds setup and cleanup once. For example, a 60-minute booking for 100 plants with 15 minutes of overhead becomes 105 minutes for 200 plants. Changing the unit, task type, complexity, selected tools, or effective time rules replaces the manual adjustment with a fresh estimate. Older bookings retain their saved duration until an input changes.

Saving a change to the planting or task updates unfinished bookings that depend on it. Later cards shift within the same day in their existing order, with the usual warning for work past closing time. Completed tasks and breaks keep their durations. Undo restores the edit and its scheduling changes together. Field agendas use the same calculation.

## Persistence and API

- A manual Week resize stores `schedule_duration_baseline_json` on the task. It records the task identity, quantity and unit, booked minutes, fixed minutes, and the estimation inputs used to recognize changes. The estimator returns `fixedHours` alongside `workHours` and `estimatedHours`.

- `relevantTaskTypes` stores direct **Helps with** links. Equipment definitions with `taskTypeLinksVersion: 1` treat that list as authoritative, including an explicit empty list.
- The internal `normalizePlanningEquipment(record, taskTypes)` compatibility helper converts unmarked definitions in memory by combining existing links, time-rule types, and historical capability matches against the same scoped registry. It does not write the graph. Explicit saves and imports persist the links and marker through the existing reference-acceptance flow.
- Historical crop, bed, and capability data round-trip in saved definitions and import/export. Capability catalog decoding and exported legacy capability helpers remain for existing consumers, but active planning does not call them. `preferenceMatches` remains zero in recommendation results for shape compatibility.
- `task_type_id` is the effective task type. `task_equipment_ids` stores effective tool IDs as a JSON array; readers also accept legacy comma-separated IDs.
- `task_planning_override_json` stores optional `taskTypeId` and `equipmentIds` fields. Missing fields inherit the source rule; `equipmentIds: null` requests suggestions; `equipmentIds: []` explicitly selects no tools. Resetting a type removes its occurrence override.
- Source rules use optional `taskTypeId` and `equipmentIds` fields. Canonical rule IDs remain stable when their type is overridden. Equipment references in reusable recipes use portable catalog dependencies.
- The equipment API exposes read-only `resolvePlanningContext`, `recommendForTask`, `estimatePlanningSelection`, and `listPlanningTasks` methods. `recommendForTask` returns context, ranked available candidates, opportunities, selections, and an estimate with conditions. The public `estimateTaskHours` helper also uses explicit selections.
- The task manager exposes `applyTaskPlanningChange(card, patch, scope)`, where scope is `occurrence` or `series`. Patches accept a task type, tool set, or task quantity. `taskTypeId: null` resets inheritance. Commands validate and prepare detached values before one undoable transaction.

Accepted consumer pins remain authoritative. The equipment editor labels its live matching list as a preview of current editor settings; private reference drafts never write task hours. Task navigation protects unsaved editor changes. Current permissions and the signed replay policy classify the new task fields as task details, without granting source-planting authority.

## Verification

Equipment, task overlays, scheduler reconciliation, permissions, and reference tests cover legacy conversion, explicit empty task links, inactive rules, operator ranges, ranking, missing context, multiple tools, series scope, regeneration, consumer pins, and real mxGraph undo/redo. `garden-equipment-electron.test.cjs` exercises the production editor and task overlay in hidden Chromium, checks keyboard disclosure and checkbox behaviour, focus retention, grouped operator controls and compact layout, and writes screenshots to `.test-artifacts/equipment-planning/`.
