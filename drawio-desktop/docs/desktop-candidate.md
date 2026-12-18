# TrellisOS 2.8.0-rc.2 desktop qualification

This branch is for trusted testers. A passing CI job alone does not authorize distribution.
Keep installer bytes out of public Actions artifacts. Only summaries and diagnostic evidence belong there.

## Release decision

Record the exact Git SHA, tool versions, binary hashes, OS and architecture. Rebuild after any change and only combine results from the same commit. Retain every original failure until a full rerun resolves it.

1. Use a fresh checkout with Node 22, Yarn Classic 1.22.22, Python with the icon requirements, and the Android development environment used by the full suite. Run the commands below from `drawio-desktop`.
2. Run the full suite on a quiet machine. Review `summary.json`, `node/latest.json` and raw events. Require stable source hashes, zero failures, cancellations and TODOs. Document every skipped external prerequisite. Run the packaged Field worker check against the actual Windows executable. Broker and hosting tests require their own controlled environments.
3. Require all six campaigns to pass with complete evidence. The candidate workflow runs them separately on Windows. Also require the focused and invitation jobs on Ubuntu 24.04 and 26.04.
4. Inspect each exact package, verify installation and normal-user startup, save, reopen, invitation handling, clean exit, reinstall and removal with user files intact. For portable builds, use the same file twice in a disposable environment. Validate the actual installer on the intended OS even after an unpacked smoke passes.
5. Hold packages with unverified architecture, setup failures, unsafe permission or recovery behavior, or unexplained intermittent failures. A shared data integrity or authorization defect blocks every affected package.

```sh
yarn install --frozen-lockfile --ignore-scripts --non-interactive
node node_modules/electron/install.js
node scripts/prepare-syncthing.mjs
npm ci --prefix android-companion --ignore-scripts
npm run test:full -- --out-dir .test-artifacts/qualification
node scripts/audit-product.mjs
```

For unattended Windows runs, set `TRELLIS_PHASE5_HIDDEN=1` before running the suite. The supported production fixtures use Chromium offscreen rendering and emulate focus. Record this choice in the report and check foreground window behavior separately. Set `TRELLIS_PACKAGED_FIELD_EXE` to the verified candidate executable to include the packaged worker tests.

Use separate source directories for tests and packaging. Do not change the source tree while electron-builder reads it. Use the workflow's explicit architecture and format with `--publish never`. For Windows use the lockfile's Node-API SQLite binary and verify its hash in the installed resources. Never run `release:prepare` or the publishing scripts for this round.

## Platform checks

- Windows x64 covers NSIS and MSI. Windows ARM64 covers NSIS and portable. Confirm the unsigned publisher warning, shortcuts, tray and protocol association in a disposable VM. Qualify fresh installs only. Use synthetic data and leave existing profiles untouched.
- Ubuntu covers AppImage and DEB on both architectures for 24.04 and 26.04. Each CI result only covers the hash it exercised. Include the matching integration archive and its README with an AppImage. Require administrator setup, normal user launch, and the original system sandbox policy. Never advise disabling the sandbox.
- RPM jobs inspect package contents only. On a disposable Fedora 44 desktop of matching architecture, copy the RPM and its inspection manifest into a separate input directory. Use the same commit, Node 22, a real tray, unlocked keyring and an isolated non-root desktop account with sudo. Set `RUNNER_TEMP` to a fresh user-owned temporary directory, `GITHUB_SHA` to the checked-out commit, and `XDG_CONFIG_HOME` to the account's configuration directory. Run `node scripts/qualify-linux-package.cjs rpm INPUT_DIRECTORY .test-artifacts/fedora-runtime`. Verify install, launch, MIME handling, save/reopen, reinstall and removal. Run with SELinux enforcing.
- macOS Intel and Apple silicon: no publisher certificate or notarization. Keep local ad-hoc signatures where needed for Apple silicon and bundled executables. Use a browser download of each exact package and record any warnings and the first launch result with normal security settings. Mac updates are manual via the Releases link.

No platform requires publisher signing for this release. Publish the SHA-256 digest of each artifact, verify its archive and warn about unknown publishers and unnotarized Mac downloads. A warning alone is expected; failure to install or launch normally blocks the release. Do not turn off operating system protections.

The stable draft workflow downloads all 14 desktop packages and the AppImage integration bundle and attaches SHA256SUMS. Require a successful checksums job after the last build or asset replacement, then independently compare the files tested on each OS with that manifest. Do not publish a draft with missing, stale or mismatching checksums.

## Cross-device walkthrough

Use independent disposable accounts on separate computers. Create a garden with a scaled bed, plantings and a schedule. Compare dates, area and exported quantities. Switch Map and Diagram modes and verify saved placement after reopening. Edit from both machines, disconnect during submission, revoke a role, transfer authority, reconnect and compare documents, permissions and signed receipts. Confirm rejected edits have no stock effect and accepted transfers settle once. Withdraw an exact location and verify the shared view updates after synchronization. Switch identities and verify private caches remain separate. Test recovery from an interrupted save and a backup. Exercise seller contributions using synthetic records only.

## Tester handoff after approval

Share only the approved package and SHA-256 through a restricted channel. Use a spare machine or VM and copies of gardens. The RC shares legacy application paths with existing installations. Keep original data backed up and isolated. Do not bypass system security warnings. Automatic update discovery is disabled. Report the version, package hash, OS and architecture, reproduction steps, expected and observed behavior, and whether reopening changes the result. Remove private data, invitation codes and precise locations from evidence.
