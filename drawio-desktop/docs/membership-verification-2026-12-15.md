# Trellis Desktop membership and publication verification

15 December 2026 · Windows x64 · TrellisOS 2.7.0

## Scope

The tested desktop source is Git revision `6a555ca757975bfd8ba6cf07a63d3263f856032a` plus the 13 changes listed with SHA-256 digests in [the verification record](membership-verification-2026-12-15.json). The manifest covers 6,407 files and hashes to `cbef6398430b51101d1fe3e6911674db34ab804dd0a84416ed87d80081225ab4`. All qualifying runs used this snapshot. Concurrent edits continued in the checkout, including map networking, download defaults and mail integration. This result does not qualify those edits. The tested regional downloads require project opt-in.

## What failed and what changed

* A notification about a read task could cancel unrelated verification. The original trace showed an active operation canceled during a save after that notification. The transferred implementation separates task reads, preferences and profile changes from sign-out and identity replacement. Session and document checks reject stale completions. A save waits up to five seconds for membership readiness, checks the original edit, and reconciles a pending proposal against accepted receipts. The five-second timeout, single continuation, newer edit, identity switch and protected recovery paths have regression coverage.
* Garden insertion routing could change the default parent used by unrelated dialogs and lose the document key. The transferred fix routes garden insertions locally. Map refreshes preserve the camera and selection across harmless notifications. Native storage waits for the current verified document and rejects obsolete contexts.
* An additional failure appeared in geographic attempt 6 after local viewport restoration. A native storage request was followed 112 ms later by cancellation of verification operation 94 during quit. Shutdown now closes admission to map authorization and allows pending native reads up to 1.5 seconds to drain before stopping the transport. Download and picker lifetimes do not extend the drain.
* After a paused restart a peer whose only channel was directory metadata could stay paused indefinitely. Enabled metadata channels now resume approved devices while respecting suspension. The test peers use one authenticated QUIC connection per pair over loopback, stable ports, and no discovery or relays.
* A removed device could miss the final membership revision when its project folder closed. A coordinator can now send a signed, one-way denial to that device over a separate pairwise metadata folder. Verification checks the recipient, project, pinned coordinator, epoch and a strictly newer membership version. It cannot confer access. The optional pending delivery field and new message are a compatibility change. A client missing a coordinator transition must establish the new authority separately. Older clients do not process these messages.
* Confirmed revocation drops editing and map access and removes downloaded imagery, credits and regional download settings. User-imported archives stay on disk and remain subject to access checks. A disconnected device can show the last verified point until it learns of a change. See [offline publication and recovery](membership-and-map-recovery.md).

## Acceptance evidence

| Check | Result | Elapsed test time |
|---|---:|---:|
| Focused membership, sharing, geographic, offline and native checks | 486 passed, no skips or cancellations | 313.8 s |
| Independent peer rehearsal | 1 passed | 308.3 s |
| Production geographic smoke | 20 consecutive passes | 1,035.1 s |
| Full home and field workflow | 10 consecutive passes | 1,912.9 s |
| Four-peer publication and revocation | 3 consecutive passes | 557.6 s |
| Entire regression suite | 6,314 passed, 50 failed, 40 skipped, 0 cancelled | 3,389.1 s |

The production groups ran sequentially before packaging. The geographic series finished before a later field failure. The field series restarted from zero. No failed attempt counts toward a passing series. The test driver can wait between launches for CPU and memory headroom. It leaves in-test deadlines and failure detection unchanged. Earlier failures included a renderer ResizeObserver error, startup and settings timeouts, an interrupted run during host sleep, and peer convergence or shutdown failures. The JSON record preserves attempt order, timestamps, durations, output hashes and filtered failure traces. The preparatory peer runs on the first snapshot do not count toward acceptance.

Each of the three qualifying peer runs completed 34 phases with six clean service shutdowns. Four independent identities used separate credentials, files, caches and real Syncthing processes. The owner published approximate and exact points and moved a published garden. The administrator could withdraw and could neither publish nor move the published anchor. The community-only reader saw the approved precision. The outside identity received no project directory. The fixture also exercised offline restart, withdrawal, replay of superseded signed evidence, detachment, fresh consent after rejoining, handoff in both directions, administrator revocation with cached imagery, and loss of directory access on community departure.

The fixture compares signed evidence, the accepted community state, the native directory and production map controllers in a DOM harness with a deterministic camera. A separate Electron test exercised MapLibre with two rotations and measured zero CSS-pixel alignment error in that test. The offline restart recreates the transport and directory service. It does not reboot Windows. Physical networks, multiple computers and Android remain unqualified. Synthetic imagery avoids disclosing a real garden to providers.

## Regression comparison

The broad suite was **not green**. It contained no unexpected membership rejection, verification cancellation, duplicate-save message or missing-acknowledgement message. Its failures remain in the original count.

| Initial failures | Comparison and follow-up |
|---:|---|
| 4 | Two checks needed the repository-level release workflows outside the copied desktop tree. Two needed Python with Pillow. All four passed with those dependencies present. |
| 42 | The same cases also failed on an independent copy of the original Git revision. This includes outdated UI selectors, scale and label expectations, role fixtures, tray shutdown mocks, proof recovery and the native proof test's hard-coded contract revision. Some native helpers raised renderer exceptions. A shared failure is not evidence that the underlying feature works. |
| 4 | Cold and warm project initialization, library layout, popup selection and backup with a published profile passed in isolation on the original revision and three times each on the frozen source. The initial symptoms were a coordinator wait, an unavailable button, a dashboard choice assertion and a directory administrator readiness rejection. Their causes were not conclusively isolated. |

The test-only follow-up on the frozen application used revised scale, warmth-label, Quickstart, scheduler and shutdown fixtures. It passed 125 of 126 checks. The first shutdown mock omitted the loading-window registry. After that correction, all ten tray cycles passed. These separate runs do not replace full-suite results. Changes made concurrently to scheduler permissions in the working tree are outside this qualification.

## Windows candidates

Both x64 installers were built locally with Electron 38.7.0 and electron-builder 26.5.0. The builder used the installed Electron distribution and matching native SQLite binding. Yarn Classic 1.22.22 was installed only in the isolated tool directory. The Windows tooling archive matched the builder's pinned SHA-512 checksum. The local extraction excluded non-Windows tooling. The MSI used the unpacked app from the EXE build and uncompressed cabinets.

| Artifact | Bytes | SHA-256 |
|---|---:|---|
| TrellisOS-2.7.0-windows-installer.exe | 244,274,790 | `ecbecd393dae479eb50f0f5fb9da4b408355935a26a1adfb148b57ed6347de8d` |
| TrellisOS-2.7.0.msi | 728,690,688 | `c678c5b581fd8a3dc50d50e687c76746d8f2563c3382305f8f8027c3e6de11df` |

The archive check verified all 11,074 entries including 199 unpacked files, compared 5,510 original files against the source manifest, and checked the bundled Syncthing binary. Independent extraction from both installers produced the same ASAR SHA-256 digest, `fdb52facf84a42d3238e4e247513ed63dbfe0ea7c9cecee4b222b4dda3eef83c`.

The packaged executable passed startup and the geographic smoke in 80.56 seconds. An isolated test host loaded a hash-verified copy of the production archive with disposable application, session and document paths. Test hooks prevented OS login and protocol registration changes. The run covered project creation, verified membership, editing, native toolbar zoom, Map/Aerial selection and local viewport restoration. It exited cleanly with zero owned children. A separate process check found no remaining test processes for the three isolated source directories.

**Distribution status** is local candidate only. Neither installer has an Authenticode signature. No installer wizard was run and no build was published. The full suite and the four intermittent cases warrant follow-up before a general release. The artifacts and tested change set are in the local `dist/membership-release` directory.


A separate final check on the active checkout passed all 52 tests in the revocation, metadata channel and renderer shutdown suites in 10.92 seconds. It did not repeat the production series against the concurrent source edits.
