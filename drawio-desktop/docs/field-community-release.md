# Trellis Field community release checks

The first milestone requires an encrypted message to travel from an actual Android installation through the configured service to an authorized coordinator and back. A successful local build or desktop simulation alone cannot satisfy it. <!-- NEW -->

## Automated checks

Run from the Windows desktop checkout with the Android and desktop dependencies installed. Set `JAVA_HOME` to a JDK 21 installation and `ANDROID_HOME` to the SDK containing platform-tools, Android Platform 36 and Build Tools 35.0.0. Build the Android debug target first to prepare the pinned Go toolchain. The local-only flag overrides the desktop broker setting and verification requires an empty broker address.

```powershell
Set-Location android-companion
node scripts/build-android.mjs --local-only
node scripts/test-native-engine-policy.mjs
Set-Location ..
node scripts/test-community-release.mjs --usb-build
node scripts/test-community-release.mjs
node scripts/test-community-release.mjs --hosted
node scripts/test-community-release.mjs --backup
```

- The desktop suite retains per-suite logs, checkout revision and a dirty file list under `.test-artifacts/community-release`. Review failures and skips. The phone protocol test invokes the compiled host Go signer and uses a loopback broker, real proof verifier, desktop cryptographic transport, gateway and message archive. It substitutes phone storage and the Android bridge. <!-- CHANGE -->
- The default suite runs the hidden Electron browser fixture, geographic navigation checks and signed offline edits. Field processing also exercises the production renderer with encrypted phone packets while the owner is signed out.
- Run the two takeover commands sequentially. Each writes a separate report. The hosted command requires two passing scenarios with real loopback Syncthing peers, scoped consent, a remote project save and encrypted delivery through a never-listed community. The backup command requires both transport checks and both device-only replica variants. It simulates transport by delivering protocol files. Each variant must return authority to the original administrator, detach the departing replica, resist reattachment and preserve the local garden file. A timeout, cancellation, missing test or skip fails the check.
- The inquiry test uses a local HTTP broker, a verified offer, a phone participant and a desktop publisher. It opens an empty thread, withdraws the listing, checkpoints the directory and tests encrypted photo retrieval, attention counts and notification routing. Notification delivery uses a test adapter. Verify OS permission prompts and actual notification taps separately.
- The APK verifier compares all bundled web assets and both ARM64 binaries. Pass `--pilot` to the build script only with a provisioned signing identity. The pilot requires `TRELLIS_BROKER_URL` as an HTTPS origin without a trailing slash, plus `TRELLIS_ANDROID_KEYSTORE`, `TRELLIS_ANDROID_STORE_PASSWORD`, `TRELLIS_ANDROID_KEY_ALIAS`, `TRELLIS_ANDROID_KEY_PASSWORD`, `TRELLIS_ANDROID_VERSION_CODE`, `TRELLIS_ANDROID_VERSION_NAME` and `TRELLIS_ANDROID_CERT_SHA256`. The certificate fingerprint is 64 hexadecimal characters. Provide secrets through the build environment. Keep the key outside the checkout. <!-- NEW -->
- A configured origin still requires a live service check. Record the artifact hash, matching coordinator and service revisions, and test outcomes. Never record a private key, passphrase, authorization token, membership proof or real message contents in the report. <!-- NEW -->

The `--usb-build` check compiles both qualification APKs, verifies the staged and packaged inputs, and creates a disposable loopback certificate. It runs without a phone and cannot pass a physical gate. The USB runs below generate fresh certificates and rebuild for their assigned ports.

## Single-phone USB check

The local recovery registry is opt-in. Use `TRELLIS_LOCAL_RECOVERY=1` for a disposable local broker with an isolated data directory. The registry generates a signing key at first start. Preserve that key and its authorization records together. Never copy them into build reports or restore a stale registry to work around a failed check. Profile exports an encrypted file through the system picker. A new enrollment consumes one recovery authorization. This initial path requires a single Android device. After recovery, export a new backup. A previous file cannot be used again. <!-- NEW -->

The USB fixture deliberately interrupts the first message upload and acknowledgment separately. It opens a new controller and IndexedDB connection after each failure. Expect five POSTs and five DELETEs for hosted coordination. Desktop coordination expects twelve POSTs including two photo uploads, and ten DELETEs. It also exercises an encrypted test backup across uninstall and reinstall of the disposable package. Never run cleanup against the regular Field package. A passing run must include the fresh-install result in its log to count for recovery.

Build the debug target above to refresh packaged inputs. From `drawio-desktop`, use an authorized ARM64 phone with USB debugging. Leave the phone unlocked during instrumentation. Select its serial explicitly from `adb devices -l` in the current PowerShell session. <!-- NEW -->

```powershell
$env:TRELLIS_USB_SERIAL = Read-Host 'ADB serial'
try {
    node scripts/test-community-release.mjs --usb
    if ($LASTEXITCODE) { throw 'USB qualification failed' }
    node scripts/test-community-release.mjs --usb-hosted
    if ($LASTEXITCODE) { throw 'Hosted USB qualification failed' } # NEW
} finally {
    Remove-Item Env:TRELLIS_USB_SERIAL
}
```

The runner retains the output with the revision and APK hash under `.test-artifacts/community-release`. It builds a separate qualification package and trusts a per-run authority only for its loopback HTTPS endpoint. The default transport uses ADB reverse. It refuses to replace existing test packages. It removes its two packages and port mapping on exit. If USB is disconnected during cleanup, inspect the remaining test packages and reverse mappings before retrying. Leave the regular Field installation untouched.

If Windows TLS inspection replaces the loopback certificate, set `$env:TRELLIS_USB_STREAM = '1'` before the commands and remove it afterwards with `Remove-Item Env:TRELLIS_USB_STREAM`. This option needs Android's Toybox `nc` command. The instrumentation process binds two ephemeral device loopback ports and relays the original TLS stream over USB. Base64 framing preserves binary records on Windows ADB clients that translate newlines and treat byte 0x1a as end-of-file. The desktop HTTPS server reads the stream directly without opening a host port. This mode keeps certificate and hostname validation enabled. It does not test a public HTTPS endpoint.

Both runs require three instrumented tests covering native signing, interrupted enrollment and encrypted messaging. The desktop case checks open admission, a roster, a phone message decrypted on desktop, a distinct desktop reply, phone history decryption and independent retries of upload and acknowledgment. Field normalizes a synthetic WebView image using the observation controls’ JPEG converter, sends an image-only message, downloads an independently encrypted desktop reply and compares both decrypted objects byte for byte. This does not exercise system camera or gallery permissions. The test transfers only its own encrypted backup to memory and reinstalls the disposable package to verify fresh credentials, old device revocation and preservation of the identity anchor. The hosted case stops the source desktop, advances the local election clock, waits for worker takeover, then supplies a never-listed community anchor to the phone. A second participant in the host test decrypts the unique phone message and the worker cannot decrypt it. The host test also exercises leaving, rejoining and removing another test device. The phone uses HTTPS over USB while the isolated worker talks to a loopback broker. Independent networks, a second physical phone, optical scanning and production services need separate evidence. <!-- CHANGE -->

## Physical Android acceptance

Run `node scripts/test-community-release.mjs --usb-hosted` with the same USB serial set to exercise the independent hosted path. The test replicates a never-listed directory to a separate local Syncthing worker, stops the source, advances its election clock and waits for verified takeover. It supplies the disposable directory anchor directly to the phone. The Android client checks that public discovery is empty, joins, sends and reads encrypted history. A second software participant must decrypt that exact message and the hosted worker must fail to decrypt it. The phone uses HTTPS through ADB reverse. The isolated local worker uses loopback HTTP. This check covers neither optical scanning nor separate physical networks. <!-- NEW -->

The broker expires unanswered and answered requests after seven days, hides previews after 24 hours without renewal, and sweeps temporary encrypted objects after 30 days. Each community has room for 512 retained requests and 64 MiB of mail with headroom for responses. Exercise outage recovery with the same signed operation ID and verify a single accepted result. The hosted and Android runs write separate reports under `.test-artifacts/community-release`. <!-- NEW -->

Use two dedicated ARM64 test phones with separate disposable identities. Use the same controlled HTTPS origin in Field and desktop. Confirm the broker is serving the community API, then verify both phones are listed as authorized devices by `adb devices -l`. <!-- NEW -->

1. Run the isolated single-phone checks above on each authorized test phone in turn using JDK 21. Keep the reports for each device. The signing test generates a disposable key, signs slash-containing canonical bytes, and checks that a changed payload is rejected.
2. Create a disposable community on a signed-in coordinator, explicitly list it, and enable public requests. On the first phone create an identity, find the community by city and request membership. Confirm pending status, deny it and verify the phone shows a decline. Request again, approve and refresh membership. Verify no project permissions were added. <!-- NEW -->
3. Pair the second phone to another identity. Join and refresh on both phones so each advertises its encryption endpoint. Send unique test text in the shared conversation and a direct conversation. Confirm reception on the intended devices and no direct-message entry for a third nonparticipant. Reply and verify decryption on the first phone. Compare operation identifiers and accepted counts with coordinator evidence. <!-- NEW -->
4. Interrupt the network during submission and after acceptance. Restart the app, reconnect and verify exactly one accepted message, progress of unrelated requests and survival of subsequent draft text. Exercise Wi-Fi-only mode, background suspension, logout and identity switching. <!-- NEW -->
5. Delete the message on desktop. Verify a refreshed page contains only the deletion marker. Remove membership while a refresh is pending and confirm the phone stops showing the roster and message controls. Confirm source withdrawal and loss of publishing authority remove the listing from a different phone's fresh search. Archive the community and check discovery again. <!-- NEW -->
6. Before distribution, complete the remaining plan gates for recovery, invitations, hosted takeover, photos, notifications, offer inquiries, genuine field assignment delivery, old-client upgrades and rollback. Use the exact signed pilot candidate for release acceptance. A missing device, missing report, failed check or unimplemented workflow keeps distribution closed. <!-- NEW -->
