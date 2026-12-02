# Events & courses <!-- NEW -->

Open **Exchange → Events & courses**. Browse shows published activities from your communities; Manage uses projects where your current account and device have owner or administrator access. Local preparation is available independently of seed-trading or CSA qualification. <!-- NEW -->

## Teaching workflow <!-- NEW -->

1. In Manage, select a project and create a reusable course. Add ordered sessions with titles, brief formatted notes, images, and website, email or Trellis resource links. Save the shared course draft explicitly. <!-- NEW -->
2. Choose **Schedule offering**, enter a date and time for every session, and set the venue, timezone, instructors, whole-course price and capacity. One participant list covers the entire offering. <!-- NEW -->
3. Save, review and publish the offering. Community browsers can read its complete session outline, images and links. Registration is arranged with the organiser through Messages; the organiser maintains the private participant list. <!-- NEW -->
4. Edit the reusable course when the teaching material changes. Existing offerings retain their snapshots. **Review update → Apply revision to draft** shows the revised material and retains matching session dates and the offering roster. New sessions need explicit dates. Publish changes separately when ready. <!-- NEW -->

Duplicate a course to create a teaching variant. Duplication creates fresh course and session identities and copies the outline, images and resource links. It omits offerings, dates, participants and announcements. Linked Trellis destinations remain shared resources; their current permissions still apply. Archive courses that should no longer be scheduled. <!-- NEW -->

## Community events <!-- NEW -->

Create a standalone workshop, talk, garden tour, open day, working bee or other event. Choose drop-in or registration required. Repeating events support weekly, fortnightly and monthly ordinal-weekday schedules with a finite final date, including across New Year. Preview the generated dates before saving. Each series has one browse card; date filters match the relevant occurrence. <!-- NEW -->

After publication, the repeat pattern and occurrence identities remain fixed. Edit an individual occurrence's date, time, venue or cancellation, or apply time, venue and cancellation changes to the selected and remaining future occurrences. Create another series for a different repeating pattern. Published past dates retain their schedule and timezone. Registered participants stay attached to their original occurrence when it is rescheduled or cancelled. <!-- NEW -->

## Publication, privacy and recovery <!-- NEW -->

Draft courses, unpublished activity changes and participant names/contact details are encrypted for current project managers. Published activity details and non-identifying availability counts enter the community catalogue. Rosters contain names and optional contact details; there are no attendance, headcount or payment records. Reducing capacity below registrations, deleting a registered occurrence or hiding an existing roster by switching to drop-in is rejected. <!-- NEW -->

Publication can open an optional **Announce in chat** preview. Choose the source project's shared chat or its associated community's shared chat, edit the text and choose **Send announcement**. Closing the preview sends nothing. Publication and messaging have separate durable operations; retries retain their original identity and do not rewrite earlier announcements. Published major changes can be announced in the same way. <!-- NEW -->

Saved changes use the existing native coordinator delivery queue. Pending submissions retain their original values; use **Check outcome** or **Retry original change**. Manage also shows queued delivery after reopening. Unfinished editor work has protected local recovery, and conflicting team edits require explicit review before replacing the latest saved version. Account lock clears the private workspace. <!-- NEW -->

Trellis links check current native access before opening an existing project, page, object or published event. They never grant access or download a project automatically. Material already published to a community remains visible in that community's replicated catalogue; withdrawal removes the current listing but cannot erase copies already received. <!-- NEW -->

## Implementation and boundaries <!-- NEW -->

The independent `events` project namespace reuses signed journal records, encrypted media, permission checks, immutable indexes, coordinator replay/checkpoints and the durable outbox. Ordinary journals retain their existing content and unread behavior. Discovery reads bounded summary pages; full teaching material is opened separately. Public replicas exclude private roots, key grants and roster bodies. Successor coordinators must advertise `eventsCourses: 1`. <!-- NEW -->

The native facade is `trellisEvents`; its main-frame IPC allowlist exposes domain commands rather than filesystem access. Shared deterministic rules are in `Trellis_Events_Core.js`; `trellis-events-service.js` owns authority and orchestration, and `Trellis_Events.js` mounts within the existing Exchange. Current bounds include 64 sessions, 64 total images per saved course, 10 images per session, 512 generated occurrences, 500 participants per roster and a bounded serialized outline. Oversized records are rejected before submission. <!-- NEW -->

This version is for adult/community education and manual registration. Public websites, booking forms, checkout, payment tracking and automatic messages are deferred. Synchronization still requires the normal project/community setup and compatible participant builds. <!-- NEW -->

Tests: `node --test test/trellis-events-*.test.*`. The suite covers pure scheduling rules, real signatures/encryption, private/public separation, snapshot revisions, recurrence identity, retry/restart, actual project coordinator checkpoints and the shipped UI. Hidden Electron checks use disposable native services and fixture discovery/chat destinations; screenshots are written to `.test-artifacts/events/`. These checks do not replace a multi-device release qualification run. <!-- NEW -->
