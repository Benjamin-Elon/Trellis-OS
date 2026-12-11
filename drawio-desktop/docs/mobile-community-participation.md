# Mobile community participation — implementation status

This checkout implements the first working portion of the community-focused Field app. The broader approved plan is not complete. <!-- NEW -->

## Implemented

- One bottom navigation: Communities, Messages, Exchange, and Work. Work appears only when the selected identity has field packages. My work, Garden and Alerts remain local Work tabs; Account and sync are in Profile. Returning field workers retain their Work destination. Logout invalidates pending screen rendering and clears in-memory credentials. <!-- NEW -->
- Phone-only identity creation, with portable P-256 identity records, a password-protected vault, approved Android device encryption/signing keys, signed personal acceptance, mandatory home city, and display name. The city catalog, license text, authored oath transcript and oath audio are bundled offline. Native setup resumes from retained bootstrap records after interruption. Existing desktop pairing remains available. <!-- NEW -->
- Explicit desktop consent for public community and publisher-owned seed/wanted/CSA previews. Consent is an accepted community command. Public catalog publication verifies selected accepted proof facts, the original community anchor, coordinator authority, revisions and source ownership. Search responses omit private proof records, rosters, addresses and personal acceptance metadata. Existing admission policies remain unchanged until an administrator changes them. <!-- NEW -->
- Public discovery by text/city, open admission, and invitation-free requests that require administrator approval. Phone participants never qualify as coordinator or as the last administrator computer. New coordinator capability requirements protect mobile membership and public publication state. <!-- NEW -->
- Community and existing private conversations, new direct text conversations, protected drafts and a durable signed request queue. The coordinator validates membership, device keys, audiences and original message intents using the existing message archive. Requests and replies use participant encryption; the catalog carries ciphertext and grants no membership. Removing a community from discovery leaves its previously pinned participant route usable. <!-- NEW -->
- Drafts, cached private data and requests are protected by the identity vault and the Android keystore. Stable request ciphertext is retained before delivery. Completed replies survive a lost acknowledgment and acknowledgments are idempotent. Native HTTP stays on the configured HTTPS origin and does not follow redirects. <!-- NEW -->

## Remaining before the complete plan is ready

- Recovery export/import that enrolls a fresh device and independently checks current revocations. A native encrypted-key backup primitive exists, but no recovery workflow is exposed. <!-- NEW -->
- Community invitation QR/public-link acceptance on Android, private/unlisted community bootstrap, and automatic import of existing joined communities during pairing. The current phone scanner is still for device pairing. <!-- NEW -->
- Message photos on both platforms, text editing/deletion controls, private group creation/naming, pagination, synchronized read/mute state, Android opt-in notifications, and complete history-grant recovery. Portable encrypted photo-manifest helpers are implemented and tested; photo messaging is not exposed. <!-- NEW -->
- Exchange browsing of all member-visible offers, public offer inquiry acceptance/decline/block and its separate two-person permission scope. The current Exchange screen searches publisher-opted public previews and initiates no transactions. <!-- NEW -->
- Equivalent hosted-coordinator gateway ownership and background service integration. The working gateway is currently owned by the signed-in desktop coordinator. Personal desktop independence is not yet established. <!-- NEW -->
- Deployment qualification: catalog limits/expiry and abuse handling, coordinator handoff/rerouting, public source freshness, physical Android lifecycle, separate-network delivery and the matching deployed HTTPS service. No production service was changed or published in this work. <!-- NEW -->

The connection origin is read from `exchange_broker_url` in the existing public configuration, or `TRELLIS_BROKER_URL`. An empty origin leaves network participation unavailable; a local debug APK is not a configured production release. <!-- NEW -->

## Verification

The real-proof integration test creates a phone identity, publishes verified discovery data, joins, sends an encrypted text message through the coordinator adapter, reads it back and restores an encrypted draft. The community state/index/owner suites cover 44 passing scenarios. Membership, identity, catalog, transport signature and coordinator contract checks also pass. <!-- NEW -->

The production Electron Field harness verifies the four destinations, the three-destination participant layout without packages, Profile, logout, 320/360/412/768-width layouts and the existing work interactions. Screenshots and its report are in `.test-artifacts/field-work/`. Its received-work fixtures exercise the offline package store; automatic field cryptographic transport is covered by separate tests. <!-- NEW -->

The native Go signer tests and compiled native-engine ownership checks pass. The Android ARM64 debug APK builds successfully; sandboxed Gradle attempts encountered cache ACL failures and the successful build used the approved unrestricted build command. All 30 bundled web assets and the native signer match the current source/build inputs, as recorded in `.test-artifacts/community-mobile/apk-verification.json`. A physical phone and production HTTPS deployment have not been used to qualify this implementation. <!-- CHANGE -->
