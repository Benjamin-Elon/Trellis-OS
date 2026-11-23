# Task recipes

Open **Task recipes** from the garden toolbar, or **Manage recipes** beside the scheduler’s recipe picker. The library belongs to the current garden. Each recipe describes a complete task schedule for one crop; a crop can have several recipes for different growing techniques or feeding schedules. <!-- CHANGE -->

**This garden** supports creating, editing, duplicating and deleting recipes. New recipes start with the crop’s assigned default recipe for the selected method and mature stage, falling back to built-in method tasks. Duplicating retains the schedule and allows adapting it to a different crop. Editing a saved recipe keeps its crop fixed. <!-- CHANGE -->

The editor shares the scheduler’s task-rule form: instructions, task type, equipment, stage-relative start/end timing and recurrence. A recipe must have a name, crop, compatible methods and grown-for stages, and at least one valid task. Its rules must work with every selected planting method. No planting dates are required. <!-- CHANGE -->

Saves are explicit. Leaving an edited recipe offers **Discard changes** and **Cancel**; saving is a separate explicit action. Conflicting saves, deleted recipes, permission changes and unavailable definitions retain the draft and explain why saving stopped. Recipe changes affect future uses; existing plantings and tasks retain their snapshots. <!-- CHANGE -->

## Defaults and scheduler actions

Defaults belong to each garden and reference a saved recipe for one **crop + planting method + grown-for stage**. Varieties inherit their crop default unless explicitly overridden. Clearing a variety assignment restores inheritance; clearing a crop assignment restores built-in method tasks. A sole compatible recipe is never selected automatically. <!-- CHANGE -->

The scheduler keeps its recipe dropdown visible and marks the effective default. **Edit recipe…** opens the selected recipe directly; **Manage recipes…** opens the library. After editing built-in or unassociated tasks, **Save as recipe** creates a named schedule. After editing a named recipe, **Update recipe** changes it for future uses, while **Save as new recipe** preserves the original. Reverting the task edits hides the save actions. Switching recipes or opening the editor with unsaved task changes offers **Discard changes** and **Cancel**. <!-- CHANGE -->

**Set as default recipe** requires saved, compatible task rules. With a variety selected, choose that variety only or all varieties of its crop; crop-wide changes retain existing variety overrides. The library also lists each crop's assignments and provides explicit replacement and clearing controls. Foreign recipes must first be copied into this garden. <!-- CHANGE -->

Recipe and assignment actions save immediately, independently of **Create/Save planting**. Cancelling the planting dialog retains those explicit saves. Existing plantings keep their task snapshots. Before deleting a recipe or removing compatibility used by defaults, clear or reassign the affected defaults. Loading failures remain errors with retry. <!-- CHANGE -->

Legacy plant/variety task-template rows remain in reference history but no longer supply or receive new task defaults. There is no automatic conversion. Existing named recipes remain available, and new plantings use built-in tasks until a default is assigned or a recipe is selected explicitly. Lifecycle and spacing defaults retain their separate behavior. <!-- CHANGE -->

## Copying between gardens

**Other gardens** browses readable gardens in the open project, including other pages, without switching pages. Recipes there are read-only. **Copy to this garden** opens a dependency review before writing anything. <!-- CHANGE -->

Shared portable identities are reused automatically. Other crop, method, stage, task-type, equipment and capability definitions require an explicit destination match or an approved import. Matching names or numeric IDs do not establish identity. Existing inventory balances stay in the destination; imported equipment definitions do not bring stock balances or operational history. <!-- CHANGE -->

Garden reference projects retain their existing authority model: copying with existing definitions uses recipe-create permission; importing definitions outside the narrow defaults-save policy requires the receiving garden owner. Imports and the copied recipe commit together as an owner reference decision. All gardens must carry their own reference definitions; the shared-database garden format and its recipe-copy adapter have been removed. <!-- CHANGE -->

## Implementation and future updates

`USL.scheduler.recipeLibrary.open(ui, garden)` is the shared entry point. The library UI loads on demand; the scheduler owns validation and domain writes. Saves use the existing scoped reference-save transaction, concurrency checks and graph history. Runtime garden operations never fall back to the machine-wide defaults database. <!-- CHANGE -->

Selecting a named recipe records `task_recipe_source_json` on the planting alongside its independently editable `task_template_json`. The versioned source includes project/page/garden, recipe identity, source revision and a deep copy of the original applied template. Allocation refits retain this provenance. Existing plantings are never linked by guessing from names or crop IDs. <!-- CHANGE -->

Phase two will separately design and implement reviewed updates to existing unfinished planting tasks. Phase one provides no propagation action and never changes completed work. <!-- CHANGE -->

## Verification

Focused coverage lives in the scheduler, dashboard, reference-core and native reference UI tests. `node --test test/task-recipes-electron.test.cjs` additionally exercises the production dialog and shared task editor in hidden Chromium, checks layout, and verifies undo and XML save/reopen. Its screenshot is written to `test-results/task-recipes/dialog-desktop.png`. <!-- CHANGE -->
