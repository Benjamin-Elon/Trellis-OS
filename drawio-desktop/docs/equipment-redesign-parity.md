# Equipment feature parity

The baseline is the Equipment & Workload Planning dialog before the redesign. The redesigned dialog opens on **My tools**. The new library uses the same 65 illustrated presets and 49 specific job types. The original equipment, task type, unit, category and effect definitions remain the source of truth.

## Control and workflow checklist

| Checked | Existing capability | Redesigned location and behavior |
| --- | --- | --- |
| ✓ | Garden name, item count, owned count, maintenance hours and cost, yearly replacement reserve | Compact garden summary and expandable **Overview**. Counts distinguish entries from owned units. |
| ✓ | Search inventory by name, category, status or related task | **My tools → Inventory**. Rows show art, name, quantity, status, category and task summary. Search also includes location. Availability filters include overdue maintenance under **Needs attention**. |
| ✓ | Name, status, primary category and illustration | Selected tool header and first fields. **Choose illustration** searches packaged art and **Use category icon** restores the fallback. |
| ✓ | Add preset, add custom equipment, duplicate, delete | **+ Add tool**, **Custom tool** and the selected tool’s **•••** menu. Each new record has an independent identity. Existing entries link back from the preview. |
| ✓ | Browse by name, synonym, job, work category and classification | **Equipment library** search, independent work and tool filters, grouped rows and **Clear filters**. Read-only users enter via **Browse equipment**. |
| ✓ | Select across filters and add several wishlist tools | Row checkboxes and footer **Add to wishlist** count. Selecting the row itself opens a single preview with four explicit ownership choices. **Add another** stages the entry and keeps the filters. |
| ✓ | Offer missing preset task types and dependencies | On addition, confirm missing types before changing the draft. Existing edited task definitions survive. |
| ✓ | Direct task associations, grouped choices, group toggles and search | **Helps with → Edit tasks** in the library and editor. Previously linked rules stay stored when unlinked and can be reactivated. |
| ✓ | Matching unfinished tasks, warnings, time estimates, show more and open task | **Planned tasks**. Individual estimates remain visible. Additional savings compare with current selections and keep conditional results separate. Links use guarded navigation. |
| ✓ | Skill level, minimum and maximum operators, useful job sizes and units | **Fit for the job**. Operator range still describes equipment use and permits extra helpers. |
| ✓ | Setup, cleanup, rule task, multiplier, scale bounds, units, stacking, notes, add and delete effect | **Time estimates**. The **Tool time rules** report links back. Inactive rules keep their saved values. |
| ✓ | Storage instructions and general notes | **Storage & notes** retains both fields alongside the new storage location. Quantity is beside status. |
| ✓ | Service interval and basis, service hours and cost, purchase and rental cost, replacement cost, lifespan, purchase and replacement dates and override | **Maintenance & costs** in the editor. Last maintenance date drives the next date for whole calendar months. Time and costs are per unit. Overview and the planning report account for quantity. |
| ✓ | Task search, create, delete, restore missing types, rename ID, category, notes, complexity | **Planning settings → Task types**, including **Advanced**. |
| ✓ | Default and allowed units, add and remove choices, retained rates, blank vs zero work, minutes and hours, setup and cleanup | **Task types → Work time**. Rates retain stored precision. Research-based packing times retain their source. Edited rates are user-defined. |
| ✓ | Read-only reports and task warnings | **Planning settings → Tool time rules / Maintenance & costs / Warnings**. Reports use editor values. Warnings use saved plan references. |
| ✓ | Import, export and merge missing built-ins without overwriting edits | Footer **More actions**. Legacy IDs, explicit empty links, preferences, capabilities and inactive rules survive round trips. |
| ✓ | Owner checks, read-only browsing and export, shared approval and private inventory | **Review definitions** where applicable and **Reference changes** in garden. Stock details are excluded from reusable definitions. Accepted IDs are reused when returning to a reviewed preset. |
| ✓ | Save, save and close, cancel, validation, failed saves and guarded navigation | Footer and existing draft transitions. The library stages additions. Saving the inventory remains explicit. |
| ✓ | Task cards, explicit choices, suggestions, no tools, recurring occurrences and series, workload APIs | Existing task card and scheduler paths. Previewing never writes selections. Quantity does not multiply productivity, alter crew size or reserve equipment. |
| ✓ | Parchment, Midnight, narrow windows, keyboard, Quickstart and narration | Existing theme tokens, focus containment, native controls, list/detail back buttons and Escape. Existing tour anchors, completion actions and recordings remain in use. |

## Verification

- Baseline run of `test/garden-equipment.test.cjs` and both equipment Electron tests. Before and after captures are in the workspace under `output/equipment-review/`.
- The updated equipment tests exercise every real preset and an in-memory 130-tool catalogue. They cover asset integrity, task links, bulk and single additions, restoration, owner fields, import, calendar intervals, multiple units and preview isolation.
- The hidden Electron fixture decodes all 65 illustrations, checks the controls under the pointer at desktop and narrow widths, and records inventory, library, service, planned tasks, reports and task-card states. Compare with `output/equipment-mockups-v2/`. The implemented library keeps both the bulk wishlist action and the single-tool action in the footer. Narrow windows show one pane at a time.
- Owner workspace tests exercise private save, restart, stale revision and retry behavior. Reference, inventory, Quickstart, task and narration suites cover the surrounding integrations. Fixtures use sample gardens and do not modify personal garden files.

### Review results

The baseline passed 52 equipment tests and two hidden Electron checks. The final equipment, Quickstart and narration playback run passed all 240 tests. Both Electron checks passed with the redesigned editor, including library field visibility at 540 and 390 pixels. The preset and job definition block matches the pre-redesign file. The 130-tool test doubles the real catalogue in memory only.

The broader recording audit found one unrelated missing clip for the garden-location setup prompt. All equipment transcripts have bundled recordings. The owner, reference and task tests used fixtures. No personal garden files were opened for testing.

See [Equipment and workload planning](equipment-planning.md) and [Illustrated equipment catalogue](equipment-catalogue.md) for the user workflows.
