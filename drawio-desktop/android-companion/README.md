# Trellis Android field companion

My work separates the daily scheduled agenda from unscheduled tasks within their planning windows, with compact rows, read-only breaks, quick completion, and full task details. Authorized providers maintain field work automatically. See [daily field work](../docs/field-work-view.md) and [automatic setup and field synchronization](../docs/automatic-setup-and-field-sync.md) for behavior, authority boundaries and qualification requirements. <!-- CHANGE -->

The companion includes object-linked observations, photos, an Alerts tab and optional follow-up tasks. Drafts and rejected reports remain recoverable on the phone; desktop acceptance uses existing task/comment permissions. See [mobile observations](../docs/mobile-observations.md) for behavior, compatibility and focused checks. <!-- NEW -->

This is a locally bundled Capacitor app with its own native Syncthing process. No separately installed synchronization app, Trellis account server, or remote web application is required. The current physical-device build supports ARM64 Android 8 (API 26) and later. x86 emulator and 32-bit ARM packages are not included.

Build from this directory with `npm ci`, then `npm run build:android`. Set `ANDROID_HOME` and `JAVA_HOME` if Android Studio is not in the default Windows locations. The build downloads and checks Go 1.26.2 and Syncthing 2.1.6, keeps tools under `.tool-cache`, compiles the engine into `jniLibs/arm64-v8a/libsyncthing.so`, copies the shared desktop protocols, and runs Gradle. The resulting debug APK is `android/app/build/outputs/apk/debug/app-debug.apk`.

The Android network interface dependency requires the linker setting documented by [anet](https://github.com/wlynxg/anet). This engine uses Syncthing's `noassets` build because application content and administration are provided locally by Trellis. The original [Syncthing source](https://github.com/syncthing/syncthing/tree/v2.1.6), license, and bundled dependency notices remain available for review. Store publication is deferred.

Run `npm test` for transactional offline-store tests. Run the desktop `trellis-field-protocol.test.mjs` and `trellis-field-service.test.mjs` for shared ordering, validation, permissions, and durable acknowledgments.

After an Android debug build, run `npm run test:native-engines` to check its compiled native engine ownership methods using disposable Java children. It verifies two isolated identities, immediate pause and shutdown while startup holds its lock, preserved state on resume, and duplicate-resume prevention. This host test requires the Android SDK and Java runtime; it does not exercise Android network callbacks or a physical phone. <!-- NEW -->

Wi-Fi-only enforcement belongs to the native foreground service and continues when the web view is suspended or logged out. Cached packages remain readable and unlocked edits can be signed into the local outbox while transport waits for Wi-Fi. Returning to Wi-Fi resumes engines owned by the running service; reopening the app recovers after Android ends the service. Saved edits remain pending until desktop sends a durable acknowledgment. <!-- NEW -->

On restart and subsequent synchronization attempts, the app restores the other installed identities' transports from their verified public approval records. Their vaults and field libraries remain locked, while previously signed native outbox files can resume delivery. A removed device or invalid trust anchor cannot restore that identity, and failure in one background identity does not stop the selected identity. <!-- NEW -->

Each incoming poll, field-library write, signed update, and local operation counter retains the identity that initiated it. Logout or identity switching prevents a late response from updating the newly selected library or signing with its credentials. Already saved edits and signed native outbox files remain with their original identity. <!-- NEW -->

## Physical-device acceptance

1. Enable USB debugging on an ARM64 phone and connect it. Confirm `adb devices` lists it as authorized.
2. Install the debug APK with `adb install -r android/app/build/outputs/apk/debug/app-debug.apk` and launch Trellis Field.
3. On desktop, create or unlock an identity and create or import a managed garden. Link the diagram user only through successful diagram login or invitation acceptance. Assign tasks to that user's role cards.
4. On the signed-in desktop, start connecting a device. In Trellis Field, scan its QR code with the bundled scanner and grant camera permission when requested. Use separate networks for this check. <!-- CHANGE -->
5. Match the confirmation code and device name on desktop, then approve once. Confirm automatic sign-in and remembered access after restart. Interrupt and retry delivery; it must not create a second identity or replace another installed device. <!-- CHANGE -->
6. Keep the managed garden closed. Confirm Android receives My work, schedules and permitted garden previews automatically. Repeat with the personal desktop signed out and an authorized coordinator available. Saved accepted edits refresh the projection; unsaved editor drafts remain local. <!-- CHANGE -->
7. Turn airplane mode on. Set one task to DONE and change another annotation. Confirm edits are saved locally. Restart the app, log in offline, and confirm both edits remain.
8. Turn airplane mode off with the project closed. Confirm an authorized provider prepares the operations through the production task commands and the current coordinator durably commits the results. Confirm Android reports actual applied/rejected/superseded results automatically. Repeat across coordinator handoff and provider interruption. <!-- CHANGE -->
9. Confirm DONE uses the phone's local completion day and retains desktop planned dates. Repeat with changed task permissions and a deleted/recreated task. Old identities must not update a replacement object.
10. Select a task and choose Show planting groups. Confirm the whole permitted garden matches the desktop diagram and only the linked planting groups are highlighted. Pan and zoom, inspect beds and plants, and check exported details. Tasks with missing or inaccessible planting groups remain listed with Location unavailable. <!-- CHANGE -->
11. Repeat with Wi-Fi only enabled, application restart during transfer, duplicate package delivery, and logout. Native transfers can continue after logout for already signed outbox records; identity administration and new task editing stay locked.

Android can suspend background work or time out a foreground data-sync service. Resume on application startup without promising continuous background synchronization. File transfer alone is never desktop acknowledgment. <!-- CHANGE -->

Earlier Moto G Power checks covered the former setup/transfer flow, offline edits and garden preview interaction. They do not qualify the new broker, scanner, automatic sign-in or coordinator fallback. Repeat this entire acceptance procedure with the matching unpublished desktop, Android and hosted candidate. See `../test/identity-field-implementation-status.md` for the historical test record. <!-- CHANGE -->

The temporary Stay awake while charging setting was restored after physical testing. Airplane mode was disabled and Wi-Fi restored after the offline test. Temporary ADB forwarding was removed. <!-- CHANGE -->
