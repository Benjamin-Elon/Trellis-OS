# Task recipes

Open **Task recipes** from the garden toolbar, or **Add recipes…** at the bottom of the scheduler’s recipe dropdown. The library belongs to the current garden. Each recipe describes a complete task schedule for one crop; a crop can have several recipes for different growing techniques or feeding schedules. <!-- CHANGE -->

**This Garden** supports creating, editing, duplicating and deleting recipes. New recipes start with the crop’s assigned default recipe for the selected method and mature stage, falling back to built-in method tasks. Duplicating retains the schedule and allows adapting it to a different crop. Editing a saved recipe keeps its crop fixed. <!-- CHANGE -->

The editor shares the scheduler’s task-rule form: instructions, task type, equipment, stage-relative start/end timing and recurrence. A recipe must have a name, crop, compatible methods and grown-for stages, and at least one valid task. Its rules must work with every selected planting method. No planting dates are required. <!-- CHANGE -->

Saves are explicit. Leaving an edited recipe offers **Discard changes** and **Cancel**; saving is a separate explicit action. Conflicting saves, deleted recipes, permission changes and unavailable definitions retain the draft and explain why saving stopped. Recipe changes affect future uses; existing plantings and tasks retain their snapshots. <!-- CHANGE -->

## Defaults and scheduler actions

Defaults belong to each garden and reference a saved recipe for one **crop + planting method + grown-for stage**. Varieties inherit their crop default unless explicitly overridden. Clearing a variety assignment restores inheritance; clearing a crop assignment restores built-in method tasks. A sole compatible recipe is never selected automatically. <!-- CHANGE -->

The Tasks tab keeps the timeline, task list and inline task editor in its left workspace, with one recipe sidebar on the right. The panes scroll independently on desktop. Below 940px of tab-container width, the sidebar moves above the workspace and the tab uses one scrollbar; the footer stays visible. Resizing and changing tabs retain the same controls and drafts. <!-- CHANGE -->

The combined searchable selector displays the recipe name. Its pencil edits the selected local recipe name in place: Enter or blur trims and accepts the draft name, Escape restores it, and blank names show an inline error. These edits do not save or submit the planting. Compatibility is editable alongside the name; the current method and grown-for stage remain required. **Update recipe** appears when normalized rules or metadata differ, and disappears when those edits are reverted. **Save as new recipe** uses the same name editor with explicit save/cancel actions; cancel retains task edits and restores the preceding metadata draft. Built-in or unassociated tasks offer **Save as recipe** after task changes. <!-- CHANGE -->

The dropdown contains compatible recipes from all readable gardens in this project, including other pages, grouped by garden with the current garden first. Search includes garden names and recipe metadata and temporarily expands matching groups; clearing search restores their previous expansion. Another garden’s recipe supplies an independent planting snapshot and remains read-only here. **Save a copy in this garden…** is available even before editing it. Missing or ambiguous portable dependencies require import review instead of appearing as compatible recipes. <!-- CHANGE -->

Switching recipes with unsaved task or metadata edits offers **Discard changes** and **Cancel**. **Add recipes…** opens the manager’s **import recipes** tab and preserves the scheduler’s selection, task editor and metadata draft on return. Importing never applies a recipe or changes a default automatically. The separate Edit/Manage links, lower save section, standalone name field, reset button and hidden delete controls have been removed. **Restore missing built-in tasks** remains beside Add Task. <!-- CHANGE -->
