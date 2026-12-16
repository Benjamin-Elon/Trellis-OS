# Occupancy scheduling

## Creating a planting from an existing footprint

Before, After, Add Companion and New Planting each create a separate planting. They reuse the location, frame, rotation, layout alignment, offsets and access rules. Reviewed layout changes take precedence. The scheduler recalculates spacing, plant count and available positions for the selected crop.

Before and After record the source planting and the gap between crops. Companions and independent plantings use their own schedules without a turnover relationship. Choose the new crop's recipe or use the garden and planting method defaults. Each planting has its own tasks, assignments, completion history and seed use. The original planting keeps its comments, notes and allocation history.

If task creation or linking fails, the scheduler rolls back the new planting and keeps the editor open for correction. A separate project save failure can leave local changes visible in Occupancy. Check the save status before closing the project.

## Focused editing workspace

Opening a scheduling action docks the editor and Occupancy below the garden toolbar. Both panels stay fixed as the live preview moves. Scheduling hides unrelated floating controls and prevents geometry edits. The editor opens on the left, grows from 380 to 520 CSS pixels and keeps the tabs and footer visible while the form scrolls. Occupancy uses the full remaining width. It sizes to the initial rows up to 32% of the available height, then scrolls internally. Only displayed content reserves space above the preview.

Below 824 CSS pixels, Occupancy, the editor and the garden stack vertically at the same width. Occupancy uses about 22% of the available height and the editor uses 40%. The side switch hides until the canvas widens. Changing sides or resizing preserves zoom relative to the new fitted view.

### Timeline popovers

In sow and transplant date editors, edit the month and day. The year follows Occupancy, or **Season start year** in a standalone dialog. Apply any date edits you want to keep before changing the year. Changing the year closes the popover and shifts the last applied date.

Use ↑ and ↓ to adjust the selected month or day. Use ← and → to move between them. Press ← on the month to go back one day or → on the day to go forward one day. The calendar and arrows stop at January 1 and December 31. Calculated dates, including indoor sowing and harvest, can still fall in other years.

Date and harvest editors and the season picker open 8 CSS pixels below Occupancy, centered on the selected marker or band where possible. At widths of 824 CSS pixels and above they float over the garden preview. Below 736 CSS pixels they can cover part of the planting editor. Long editors scroll internally.

From 736 through 823 CSS pixels, the editor or picker takes a 300-pixel column opposite the selected marker, leaving at least 380 pixels for Occupancy. The popover stays on that side while previewing date changes. Closing it restores the timeline width. The planting editor and garden preview keep their positions and zoom.

Hover and keyboard tips always appear below Occupancy so exploring the timeline leaves the date scale in place. Standalone dialogs keep their original placement.

### Preview navigation

A new planting starts with the bed centered. Editing, Before, After and companion actions center the source planting and leave space for both ends of its bed. An unbedded planting uses its cluster. Spacing frames the draft footprint and waits for spacing edits to settle before adjusting the view.

- Use the mouse wheel, pinch or zoom commands to zoom around the subject. The fitted view is the minimum zoom.
- Drag or use the arrow keys in the preview to inspect clipped edges. The preview prevents movement along any axis that already fits. Zooming back out recenters the subject.
- Use Reset View or Home in the preview to restore the fitted view. Clicking the background leaves the selection intact.
- Map and Aerial follow the same focus rules. Temporary camera movements do not change the saved map view.

The camera animates over 500 ms when entering and leaving the workspace. Reduced motion skips the animation. Save and Cancel restore the original browsing camera. Save selects the saved planting and keeps the edited year. Cancel and Discard restore the original selection and year when available.

## Scheduling controls

On the canvas, Schedule opens with Crop, Growing method and collapsed Advanced. The city and bed conditions are inherited. Edit conditions on the bed itself. Standalone dialogs retain their summary and controls.

Outside editing, the Occupancy year selector browses seasons. During editing it shifts the draft's sow or transplant date and both perennial lifespan dates by the year difference. February 29 becomes February 28 in a non-leap year. Transplant lead times and task offsets stay fixed. The scheduler recalculates climate-dependent harvests and flags infeasible dates without moving them to a recommended window. Cancel restores the browsing year.

A new scheduling issue opens the sow (S) or transplant (T) editor. The list follows date previews. Closing the editor leaves a yellow triangle for advisories or a red triangle for blocking errors. Hover or focus the marker for details. A dismissed issue stays closed until it clears and returns or another issue appears. If there is no usable start marker, Occupancy shows the issue below the timeline.

The multi-season picker puts its selector beneath the label and uses up to 400 CSS pixels within the plot. In Tasks, the calendar shares a responsive label column with its bars and skips overlapping tick captions. Start, End anchor and Cutoff anchor wrap the milestone onto a separate line when space is limited. <!-- CHANGE -->

## Browsing and editing

One interactive Occupancy surface serves browsing and editing. Selecting an empty bed, a single planting, a populated bed or an unbedded planting cluster shows it without changing authored XML or graph editing availability. While browsing, Occupancy stays 16 CSS px above the higher of the painted bed/header and visible planting panel. Selection, growing content or window resizing can pan the view downward just enough to keep Occupancy visible, preserving zoom and horizontal position. Manual navigation never triggers a corrective pan; Occupancy can clip above the viewport while retaining its clearance. All authored plantings in the bed supply its context, including groups hidden by the foreground filter. <!-- CHANGE -->

An empty displayed season shows Schedule Planting inside Occupancy. Populated rows expose Before on the left, After on the right, and Edit/Add companion at the crop's midpoint. Short and clipped spans keep their true dates while controls spread within the plot. Bed and planting controls contain no duplicate scheduling buttons. <!-- CHANGE -->

While browsing, only the selected planting shows these four controls. Hovering another row moves the controls there and keeps the selected planting highlighted. Leaving the rows restores the selected planting's controls. With only the bed selected, the controls disappear when the pointer leaves. Keyboard focus takes priority while navigating a row or its buttons. In the docked scheduler, selected, hovered and focused rows can show controls together. Touch layouts show controls on all eligible rows.

Schedule, Tasks and Spacing share one draft. Loading cancellation, errors and recovery stay inside the workspace.

The active crop's native lifecycle chart replaces its ordinary occupancy track in the same row and plotting column. New plantings use one provisional row while retaining their source. Occupancy owns the date scale and one dashed Today line; embedded charts omit their season caption, endpoint labels, extra scale and Today marker. Sowing bands, season selection, timing popovers, task indicators and task-rule links remain available. Perennials retain their lifespan bar and form controls because the native scheduler intentionally has no perennial chart. Invalid chart models retain an occupancy fallback. <!-- CHANGE -->

Successful Save applies the planting, generated tasks and reviewed layouts in one native transaction and Undo entry. Each editor captures a fresh browsing view. Optional reference-default failures retain the committed target and independent retry controls; retries never create the planting twice. <!-- CHANGE -->

Undo/Redo uses the native Edit menu and shortcuts; text-field undo stays native. Leaving a changed draft, choosing another crop or invoking graph history offers Save, Discard or Keep editing. The interaction owner stays valid until the requested continuation can run after Save closes the old editor. Current management permission, target identity, dates and asynchronous ownership are rechecked before opening or committing. <!-- CHANGE -->

Cross-year annual occupancy extends the common axis. Perennials keep true lifespan dates while their bars are clipped to it. Before/after suggestions use the true source endpoint and retain all lifecycle choices; annual predecessors use computed heat accumulation. Unbedded clusters use their footprint and generic conditions without claiming bed capacity. <!-- CHANGE -->

### Choosing a crop

The crop picker keeps the Year Plan and garden sections. Within each section it lists crops that fit first, followed by crops with growing warnings, timing conflicts, no feasible date or insufficient data. New and Edit use the planting date and season year. Companion uses the recommended offset from the selected crop and favors beneficial relationships among equally suitable dates.

Before, After and Companion open with the best candidate across sections. Year Plan crops win timing ties. A background refresh keeps your selection. Changing crop settings recalculates automatic turnover dates until you choose a date, season or year yourself.

**Before** finds the latest bed entry that finishes by the selected planting's start. **After** finds the earliest entry from its end through the following year. An end date releases the space that day. The search uses the proposed crop's harvest duration and planting method, including any nursery lead. Other plantings remain visible in Occupancy without shifting this suggestion.

If no turnover fits, the scheduler shows the smallest available overlap and asks for confirmation on Save. If it cannot calculate a valid schedule, it explains the problem and lets you choose a date or another crop. Negative companion ratings and turnover overlap share one confirmation. Changes to the compared dates or relationships invalidate it. Allocate keeps its automatic placement policy.

`Garden_Scheduler_Canvas.js` owns the shared view and temporary editing presentation. `Garden_Scheduler_Dialog.js` exposes `showOccupancy(ui, target)` without editable reference acquisition and retains `openSchedulingMode(ui, target, options)` as an immediate editor entry using the existing action/year options. The navigator supplies bed/cluster context and selection refreshes; the planting owner supplies the existing spacing editor and preview renderer. Recovery, frozen access, file/page retirement and scoped preview disposal retain their existing owners. <!-- CHANGE -->
