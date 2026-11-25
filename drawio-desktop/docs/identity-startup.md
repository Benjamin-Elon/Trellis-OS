# Identity login and licensing <!-- NEW -->

Trellis Desktop requires an authenticated identity with a completed v2 license before Home, recovery drafts, the project library, or a garden editor becomes available. Login works offline; the existing **Keep me logged in on this device** option remains checked by default. A valid remembered session and license proceed automatically. This is an application login requirement; project permissions and ordinary file ownership rules are unchanged. <!-- NEW -->

The startup gate offers **Log in**, **Create identity**, **Connect existing identity**, and **Quit Trellis**. Escape and background clicks cannot dismiss it. An empty device explains how to create or connect an identity instead of displaying an unusable login form. Keyboard focus stays inside the gate. <!-- NEW -->

**Create identity** reuses the introduction, license selection, narration and oath. Acceptance is staged in memory before username, password, confirmation, and the required home city are entered. The final submission validates and saves the license before publishing the identity/session. Cancellation creates no identity. Failed submissions retain the form for retry; duplicate submission is blocked. A synchronization-start failure after creation reports that the identity already exists rather than requesting another creation. <!-- NEW -->

Existing identities authenticate first and complete licensing once. The previous profile-wide license can prefill details but never bypasses the oath. **Connect existing identity** uses the existing exported device request and approved setup package. Current packages carry the independently signed license; older packages remain importable and require acceptance after authentication. Home shows the active identity's license. **Change license** preserves the previous accepted record until a replacement is saved; cancellation leaves it intact. <!-- NEW -->

If Trellis is opened with a garden file while logged out, the first request waits for authentication and licensing and then runs the ordinary opening/access/recovery checks exactly once. Further requests receive the existing busy notice. No project content or recovery contents are loaded before readiness. Opening failures preserve existing behavior. <!-- NEW -->

Voluntary logout uses the native Save / Discard / Cancel handshake for managed and ordinary projects. Save failures and cancellation retain the session. Successful logout clears remembered credentials, closes the current document, and returns to the startup gate. Password changes received from another device and device revocation force logout: unsaved work and the active ordinary recovery draft are discarded, pending operations are invalidated, and editing is blocked immediately. Unrelated recovery drafts are untouched. Failed cleanup keeps the gate locked with a retry action. Offline devices discover remote credential changes when synchronization resumes. <!-- NEW -->

## Bridge and storage <!-- NEW -->

- `trellisIdentity.getStartupState()` returns `{ session, licenseStatus: 'required' | 'accepted', license }`. Logged-out responses contain no license details. Verification/read failures reject the request and leave startup blocked with retry. <!-- NEW -->
- `trellisIdentity.create({...existingFields, license})` requires a complete normalized v2 license record. Existing credential storage and public session fields remain unchanged. <!-- NEW -->
- `trellisIdentity.acceptLicense({ identityId, generation, license })` binds acceptance to the current authenticated session and notifies identity status subscribers after the durable write. <!-- NEW -->
- Identity status events optionally include `reason: 'logout' | 'password-changed' | 'device-revoked'`; the gate explains forced session loss and the deliberate discard of unsaved work. <!-- NEW -->
- Main-process `requireReadySession()` validates authentication and licensing before project library operations and generic project file/draft IPC. The city catalog remains available during identity setup. <!-- NEW -->

License records live separately under identity `metadata/licenses`, preserving the existing identity-event protocol and Android event-reader compatibility. Each record contains a signed `license-acceptance` payload with identity/device identifiers, causal identity heads, timestamp, and the existing license fields. Verification checks the pinned identity history and signing device's membership at those heads. Selection follows the existing profile-metadata ordering by timestamp then record ID; local replacements advance past the previously observed timestamp. Pairing includes the selected signed record, and subsequent records use the existing identity metadata transport. License details are synchronized to connected identity devices, not published in garden documents. <!-- NEW -->

## Verification <!-- NEW -->

Focused coverage includes `trellis-identity-gate.test.cjs`, the identity service suite, source/bundled splash tests, startup opening/defaults tests, and existing Home/library/Users regressions. The opt-in `TRELLIS_IDENTITY_LOGIN_ELECTRON_TEST=1` test uses three real Electron processes with an isolated profile to verify onboarding, remembered-session restart, logout, and deferred file opening. It saves wide/narrow production captures under `.test-artifacts/identity-login`. <!-- NEW -->
