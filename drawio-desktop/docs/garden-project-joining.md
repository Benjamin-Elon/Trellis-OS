# Joining garden projects <!-- NEW -->

Home offers **Join a garden project** beside Create and Open. It opens the join guide inside Garden Projects. The **Join a garden project** commands use the same guide when the desktop join bridge is available; their legacy dialog remains the fallback. <!-- CHANGE -->

Open the invitation link on your computer. If Trellis is missing, install it and reopen the link. Review the project, continue with your own Trellis identity and wait for the signed request to be approved. The sender reviews the requesting identity and device. The application delivers the request and result automatically. Preparing the invitation releases saved unpinned editing holds. Pinned edits remain protected. <!-- CHANGE -->

**Pending invitations** stays separate from project membership and ignores project search/distance filters. Waiting for approval, downloading, ready, expiration, and revocation have distinct states. Home shows the pending count. Transport events update progress without reloading the project browser's metadata snapshots or navigating automatically. **Open project** validates the downloaded file through the existing native opening lifecycle before completing access and registration. <!-- NEW -->

New collaborators accept invitations into identity-bound project memberships in one Users store mutation. No project credential is generated. A pending membership remains available while its atomic save reaches accepted native policy; revocation or an identity-session change ends that provisional access. The sharing controller acquires the existing account-change hold and saves before library registration. Existing members must match their saved Trellis identity binding. Unlinked accounts cannot claim an identity, and existing bindings cannot be reassigned. <!-- CHANGE -->

## Main-process interfaces <!-- NEW -->

`trellisGardenJoin` exposes `preview`, `start`, `list`, `resume`, `prepare`, and `complete`. Authenticated operations accept the expected identity and session generation. `prepare` supplies invitation completion inputs only to the window watching the verified ready project. `complete` verifies saved account linkage, reuses library import, and acknowledges completion idempotently. Public listings contain neither invitation codes nor encrypted credentials. <!-- NEW -->

`TrellisGardenHome.showProjects(ui, { focus: 'join' })` opens the guide, and `Trellis.users.finishIdentityJoin(...)` reuses invitation validation and authenticated identity membership. The sharing service's internal `resumeJoin` rebuilds the same approval reply from saved invitation metadata; it does not grant approval or create duplicate registrations. New invitation blocks add optional sender-email metadata without a protocol-version change. <!-- NEW -->

## Invitation delivery <!-- CHANGE -->

Choose **Email invitation**, **Copy link** or **Show QR code**. Trellis offers your profile email as an optional suggestion and verifies your reply address once. Review the message and choose **Send invitation**. The hosted service delivers it from a Trellis mailbox. See [Hosted invitation email](invitation-mail.md) for setup, limits and delivery status. <!-- CHANGE -->

## Recovery and compatibility <!-- NEW -->

Submitted progress is journaled in `local-joins` under the owning identity's device-local profile before transport registration. It never enters synchronized catalogs. Invitation blocks are protected with the desktop's existing operating-system credential protection. The full email is not persisted. When protection is unavailable, transport progress still persists, but completion secrets remain session-only and a restart notice asks the recipient to paste the invitation again. Completion removes the retained secrets. <!-- NEW -->

Reopening or repasting resumes the same request. Transport registration is saved before its folder is created and remains pending if configuration or shutdown interrupts joining. Unrelated existing folders are never adopted or overwritten. Failed saving or library registration remains retryable; accepted account changes are retained in the open document during a retry. A completed request cannot bypass current transport revocation or saved account linkage. Expired unaccepted invitations require renewal. Project authentication uses Trellis identities exclusively. PIN-based accounts and initial identity-claim workflows are unsupported. <!-- NEW -->

A fresh invitation may replace an unapproved request for the same project and email while preserving its pinned trust anchor and folder. The earlier journal shows that it was superseded. Already approved accounts require their existing account or additional-device workflow. Visitor invitations qualify for computer approval through their read access even though they have no editing capabilities. <!-- NEW -->

Run focused coverage with `node --test test/trellis-garden-join.test.mjs test/trellis-garden-home.test.cjs test/trellis-users.test.cjs test/trellis-syncthing.test.mjs test/trellis-collaboration.test.mjs`. Set `TRELLIS_GARDEN_JOIN_ELECTRON_TEST=1` to run `test/trellis-garden-join-electron.test.cjs` against two production apps and bundled native synchronization engines, using isolated temporary profiles. <!-- NEW -->
