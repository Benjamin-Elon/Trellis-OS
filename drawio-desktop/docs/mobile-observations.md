# Mobile observations and alert follow-up

Trellis Field provides an **Alerts** tab and object/task observation actions. Text, up to three normalized photos, or both become one flagged comment in the existing object details panel. Generated plant visuals use their stable planting group. Desktop descriptions remain separate from observations. <!-- NEW -->

Authorized project users can report on readable objects without general editing rights. Existing comment moderation, deletion retention, task creation, assignment and deletion rules remain authoritative. Mobile capabilities are advisory; desktop rechecks each action against current authority. <!-- NEW -->

**Create task** is available on desktop and mobile alerts. Its form asks for a title, eligible board, optional assignment and optional due date. One alert supports one linked task; duplicate requests reuse that task. Completing it offers alert resolution. Resolving, unflagging or deleting an alert offers task removal, with keeping the task selected by default. Requested actions have independent outcomes, so one rejected action does not erase another accepted change. <!-- NEW -->

Observation and task-form drafts persist locally by identity and diagram. A submitted observation stays pending until a desktop save and acknowledgment. Rejected reports retain their text and photos on the phone and offer editing/resubmission or explicit discard. Transport availability alone never means acceptance. <!-- NEW -->

Comment schema 3 embeds normalized JPEG attachments in editable diagram data, preserving portable saves. Legacy schemas remain readable and are upgraded only when necessary; older desktop versions cannot edit schema-3 discussion. Existing discussion exclusions from PNG/SVG/PDF/print remain in place. Deploy updated desktop support before using the new companion. <!-- NEW -->

Field task schema 1 retains progress and annotation operations and adds typed alert commands. Signed comment pages and content-addressed photo records travel separately from task packages. Cached media is signed for the current approved device; revoked-device records cannot replace authorized snapshots. Stable field object IDs and alert IDs define task links; copied tasks clear their source association. <!-- NEW -->

Photo inputs use the shared journal normalization: PNG/JPEG/WebP under 20 MiB, re-encoded to JPEG with a maximum 2,048-pixel edge and 2 MiB payload, plus a maximum 480-pixel/128 KiB thumbnail. Each observation permits three photos and a 4,000-character note. Existing diagram and transfer limits apply; failed saves preserve local work. Embedded photos increase document size. <!-- NEW -->

Focused verification: run the observation/transfer, field protocol/service/location, object alert/comment/details, permission and Task Manager tests in `test/`, plus `npm test` in `android-companion`. `node node_modules/electron/cli.js test/helpers/observations-electron.cjs` exercises the shipped mobile UI in hidden Chromium with real signatures and fixture transport. Screenshots and its disclosed results are written to `.test-artifacts/observations/`. The existing field-garden preview helper separately checks view alignment, offline editing and identity isolation. <!-- NEW -->

Build with `npm run build:android` from `android-companion`. The debug APK is produced under `android/app/build/outputs/apk/debug/`. Browser fixtures do not establish Android camera/gallery behavior, lifecycle suspension or physical peer delivery; follow the physical-device checks in the companion README with a disposable identity and garden. <!-- NEW -->
