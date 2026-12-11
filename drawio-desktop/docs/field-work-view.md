# Daily field work

My work opens on today for one selected garden file. Scheduled and Unscheduled share a Sunday–Saturday day selector, text search, planting-group filter, and optional Hide completed control. Completed tasks retain their original positions; details provide reopening controls. <!-- NEW -->

Scheduled uses the assigned workday, independently of the planning window and actual completion day. Tasks follow their exported times, with read-only break rows and Time not set for closed or unresolved schedules. Earlier unfinished is a collapsed group anchored to actual today, excluding the selected day's own agenda to avoid duplicate rows. <!-- NEW -->

Unscheduled means no assigned workday. Inclusive planning windows place tasks in Within planning window, Past planning window, Undated, or Upcoming. A single supplied boundary is a one-day window; malformed or reversed windows appear under Undated. Within-window work sorts by ending date, starting date, and title. The other groups remain expandable, including when empty. Search covers titles, instructions, annotations, and accessible planting-group labels. <!-- NEW -->

List rows provide quick completion; full instructions, progress controls, short notes, observations, location actions, and save outcomes live on a task detail screen. Back and returning from Garden or Alerts preserve list navigation and scroll. State stays in memory per identity/diagram/worker and is cleared on logout. New sessions open on today. No phone scheduling or reordering commands are added. <!-- NEW -->

## Export contract

Field-work schema 1 gains an optional `agendaVersion: 1`. New task snapshots contain `planningStartDay`, `planningEndDay`, `assignedDay`, and nullable `schedule`, while retaining legacy `plannedDay` and `plannedEnd` fields. Planning values may be empty strings; absent assignment is null. <!-- NEW -->

A schedule contains `boardId`, `boardLabel`, `order`, `closed`, and paired nullable `startMinute`/`durationMinutes`. A closed day has no clock times. A package-level `breaks` array contains the same schedule metadata plus stable `id`, `title`, and `assignedDay`; breaks never become editable task operations. Minute values may extend past midnight, which the UI labels explicitly. <!-- NEW -->

`graph.__trellisTaskManager.fieldScheduleForTasks(taskCells)` projects authored day schedules using existing date-scoped order, duration, break, and working-hour rules. It includes completed tasks on their original assigned day. All tasks reserve their slots before the worker's entries are selected. The field runtime reads within the existing canonical-view boundary, independently of the visible desktop week. It exports readable breaks only for board/day agendas containing assigned work, and substitutes a generic label for an unreadable board. Projection does not author geometry, dates, order, view preferences, or Undo steps. <!-- NEW -->

Older packages remain readable as a planning-date task list with a refresh notice; the phone does not infer assigned workdays from the legacy overloaded `plannedDay`. Republish field work from the updated desktop to enable the new agenda. Older companions can ignore the additive metadata. <!-- NEW -->

## Offline behavior and verification

Progress, annotation, observations, permissions, signed outbox records, and durable desktop acknowledgments use the existing mechanisms. Quick completion prevents duplicate taps and retains the linked-alert resolution prompt. Pending rows and save failures remain visible; unavailable-task outcomes remain reachable above filtered lists. Completion uses the phone's current local day even while viewing a different date. <!-- NEW -->

Run the field protocol, agenda-export, service, location, and preview-copy tests in `test/`, the Task Manager overlay tests, and `npm test` in `android-companion`. `node node_modules/electron/cli.js test/helpers/field-work-electron.cjs` exercises the shipped work screens using an isolated identity, real signatures/storage, and fixture transport. It writes screenshots and its check report to `.test-artifacts/field-work/`. The existing observation and field-garden-preview helpers separately verify alert flows, maps, Wi-Fi-blocked editing, and identity isolation. <!-- NEW -->

Build with `npm run build:android` in `android-companion`. The APK is `android/app/build/outputs/apk/debug/app-debug.apk`. Browser checks do not establish physical Android lifecycle, camera/gallery, or peer-transfer behavior; use the companion README's device acceptance steps for those checks. <!-- NEW -->
