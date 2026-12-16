# TrellisOS internal readiness audit

**Decision — Not ready for internal sign-off.** The frozen December 14–15, 2026 candidate assigns part of a newly scheduled harvest to the wrong year. Nine community scenarios stopped while downloading the entry garden. The build also includes an unsupported desktop runtime and a parser version covered by published security advisories. No P0 finding was confirmed. Passing local tests cannot rule out failures under disconnection or device loss.

This is an audit of one Windows working copy. It preserves the [earlier product audit](product-risk-audit.md). Application code, stored garden formats, release configuration and checked-in tests were left unchanged. The audit used synthetic data and local services. A passed simulation is evidence for its own scenario.

### Remediation sequence

| Order | Owner and work | Evidence required to close |
| --- | --- | --- |
| 1 | Collaboration and desktop teams · SYNC-01, GEO-01 | First download, signed membership, peer acceptance and hosted takeover converge. Complete all 20 geographic, 10 Field and 3 peer repetitions without an unconfirmed shutdown. |
| 2 | Planning team · AG-01 | The December fixture yields 8 kg in the original year and zero in January. A successor can start on the exclusive end date. Check historical files separately. |
| 3 | Runtime and packaging teams · DEP-01, PKG-01 | Supported runtime, patched parser, native rebuild, tested updates and verified installer contents. Start this work alongside the first two items. |
| 4 | Persistence and interaction teams · PERF-01 | Complete five-sample measurements on fresh and 10,000-edit gardens. All limits pass and no unexpected history reads occur. |
| 5 | Desktop and test teams · TEST-01, TEST-02, UI-01 | Current fixture contracts, deterministic readiness and recovery, correct layout, keyboard navigation and cleanup. Preserve failures until reproduced or explained. |
| 6 | Product and release teams · UX-01, DOC-01, ENV-01 | Complete assistive technology, clean-profile, historical-project, physical-device and package checks. Repeat the full suite and combined audit on the next frozen candidate. |

P0 denotes immediate harm such as confirmed irreversible loss or unauthorized disclosure. P1 blocks readiness through material impact or missing critical evidence. P2 requires follow-up for recoverable errors, usability or test reliability. P3 is reserved for minor maintenance. A P1 verification gap identifies an unproven guarantee, not a confirmed loss.

## Coverage of the 24 priorities

“Passed” covers the local checks named in the row. “Failed” records a mismatch against a requirement or acceptance check. “Blocked” identifies a missing prerequisite. “Inconclusive” indicates mixed or insufficient evidence. A failed test can be a problem in the fixture. It does not automatically establish a product defect.

| Priority and subject | Result | Evidence and remaining check |
| --- | --- | --- |
| 1 · Data integrity | Passed | Atomic replacement, failed backup, interrupted head publication, retry, stale saves, crashes and retained receipts were exercised. Physical power loss remains outside the fixture. |
| 2 · Permissions | Passed | Role, team and ownership changes, disabled peers, native policy, stale claims and access loss during review passed. Retest the same transitions across disconnected machines. |
| 3 · Synchronization | Failed | Local handoff, competing edits, interrupted acceptance and long-offline followers passed. Nine entry-garden downloads and three peer readiness checks did not converge. See SYNC-01. |
| 4 · Privacy and security | Inconclusive | Identity-scoped offline views, proof minimization, protected rendering and export passed. Verify live location withdrawal and review DEP-01. |
| 5 · Identity recovery | Inconclusive | Remembered login, cancellation, revocation and paired enrollment passed locally. Replace a device from a fresh installation with the current terms and verify loss of old access. |
| 6 · Agricultural calculations | Failed | Heat, leap-day, southern frost, stage, climate and yield inputs passed individually. AG-01 changes annual supply. |
| 7 · Geometry and quantities | Inconclusive | All eight bed states matched. Compare irrigation lengths, equipment quantities and purchase exports against a physical reference garden. |
| 8 · Cross-module consistency | Failed | Scheduler and lifecycle proposal agree. Navigator and Year Planner include the exclusive end. See AG-01. |
| 9 · Inventory and Exchange | Passed | The 20-seed transfer from 100 each settled at 80 and 120. Replaying the receipt did not change stock. Seed debit, receipt and CSA collection passed before and after each tested write. Independent network settlement remains unverified. |
| 10 · Historical compatibility | Blocked | Legacy plan fields, variety resolution and root-map migration were exercised. No representative historical gardens with independently known date intent were available. Obtain redacted examples of each convention before migration. |
| 11 · Undo and history | Inconclusive | Both original and isolated native passes reached two of three successful cases. The failure moved from the single-task case to the folded neighbor. Both aborted while loading plugins. |
| 12 · Growing season | Inconclusive | Stage checks covered demand, planting, sowing, harvest, stock, collection and restart. The cross-year quantity check failed. A continuous season through a physical phone and next-year rollover remains open. |
| 13 · Performance | Failed | Fresh checkpoint and pointer feedback exceeded the limits. Peer acceptance was unmeasurable. See PERF-01. |
| 14 · Onboarding | Inconclusive | Chromium login, identity gate, help progression and library recovery were exercised. DOC-01 is a first-use obstacle. Measure independent completion on a clean install. |
| 15 · Mobile reliability | Blocked | All 10 local Field repetitions passed on retry. Complete the [two-phone release walkthrough](field-community-release.md) with backgrounding, upload interruption, photos, offline work and reinstall recovery. |
| 16 · Interface consistency | Failed | An Exchange menu missed its position target. Settings, task panels and object controls need native investigation. See UI-01. |
| 17 · Accessibility | Inconclusive | Focus return, keyboard containment and submission, accessible names, narrow login and reduced motion were checked. Complete screen-reader, contrast, magnification, touch and keyboard-only end-to-end checks. |
| 18 · Architecture | Failed | Duplicate date logic produces a measurable error. Establish one calendar contract before broader restructuring. |
| 19 · Test quality | Failed | The annual boundary escaped the focused suite. Two native runs failed in different startup cases. A test expecting a backup label can finish before the observed UI state is established. |
| 20 · Supply chain | Failed | Direct version ranges match. The desktop runtime and parser need remediation. See DEP-01. |
| 21 · Install and update | Blocked | Configuration, preparation and update-link tests do not establish signed installer behavior. Test clean install, upgrade, interrupted update, rollback, uninstall and retained user data on Windows x64/ARM64, Linux and both macOS architectures. |
| 22 · Licensing | Inconclusive | Configured notices and terms were inspected. Reconcile actual shipped files, map credits, artwork and narration with the [licensing review](licensing-review.md). Independent rights review remains open. |
| 23 · Documentation | Failed | Fresh settings and protocol instructions conflict with implementation. See DOC-01. |
| 24 · Feature overlap | Inconclusive | The Scheduler creates dates, Navigator checks occupancy, Dashboard summarizes plantings and Year Planner projects supply. Keep the different views. Unify the definitions, then observe how users trace one crop across them. |

## Findings in remediation order

### SYNC-01 · P1 · Garden download and readiness repeatedly fail

The full runtime run reported nine failures at **Entry garden download** in `trellis-garden-communities-runtime.test.mjs`. Three peer tests stopped at replica and editing readiness. Both hosted pilot cases failed in the standalone and full runs while waiting for project consent or directory proofs. As a result, later trade, takeover and backup assertions in those cases cannot be treated as evaluated. The common stopping points are well established. A shared production cause has not been proven.

**Reproduce and isolate.** With the pinned Syncthing service and separate disposable profiles, set `TRELLIS_SYNCTHING_RUNTIME_TEST=1` and run the communities, peer and hosted pilot runtime test files one at a time. Start with one invitation, approval and initial download. Record when each replica receives the membership, required evidence, document and editing permission. Locate the first absent transition before investigating downstream actions. Check automatic retries, duplicate acceptance, signed-out delivery, handoff and cleanup against the same deadlines. Confirm a clean local run, then test on independent networks.

### AG-01 · P1 · A seven-day harvest can spill into the wrong year

**Confirmed in the production calculation functions.** Eight annual plants at 1 kg each start harvest on December 25. The Scheduler ends the seven-day window at January 1, exclusive. Year Planner assigns **7 kg to the first year and 1 kg to the next**. Navigator treats a January 1 successor as overlapping. The combined yield still totals 8 kg, so a total-only check misses both planning errors.

| Sowing date | Scheduler window, end excluded | Expected kg by year | Planner kg by year |
| --- | --- | --- | --- |
| Feb 28, 2024 | Mar 1 to Mar 8 | 8 / 0 | 8 / 0 |
| Dec 23, 2026 | Dec 25 to Jan 1 | 8 / 0 | 7 / 1 |
| Dec 27, 2026 | Dec 29 to Jan 5 | 3.429 / 4.571 | 3 / 5 |
| Apr 1, 2027 | Apr 15 to Apr 29 | 8 / 0 | 8 / 0 |

Use the annual direct-sow fixture at 13–17 °C with a base of 5 °C, no germination delay, 30 growing degree days and a seven-day window. The April control uses 150 degree days and 14 days. Give each lifecycle proposal eight plants, then read each year through `DiagramPlanReader.buildActualHarvestSeriesByCropKey`. Compare the weekly sum against 8 kg multiplied by the fraction of harvest days inside that calendar year. Start a successor on the end date. All four boundary pairs overlapped in Navigator. UTC, New York and Sydney produced identical results. These checks used in-memory cells, production planner and scheduler functions and extracted Navigator functions.

The scheduler declares an exclusive end in `Garden_Scheduler_Shared_Core.js:10`. The attribute patch in `Garden_Scheduler_Dialog.js:18053` carries the date without a convention marker. `Trellis_Planner_Core.js` adds a day in both proration and year overlap. `Bed_Succession_Navigator.js:1034` includes both endpoints. This extends the previous [DATE-1 investigation](trellis-plugin-audit-actions.md#compatibility-gate--date-1) to newly proposed plantings.

**Correction and retest.** Agree on an explicit convention for new annual records and review format compatibility. Use it for occupancy, yield, exports and task dates. Preserve unmarked historical dates until representative files establish their meaning. Repeat this matrix through Save, close, reopen, undo and redo. Check weekly totals as well as annual totals.

### DEP-01 · P1 · Desktop runtime and XML dependency need updates

The frozen installation uses Electron 38.7.0. [Electron’s release schedule](https://releases.electronjs.org/schedule) lists March 10, 2026 as the end of support for 38. The direct XML dependency is pinned to `@xmldom/xmldom` 0.8.11, within the affected ranges in two maintainer notices for [memory use](https://github.com/xmldom/xmldom/security/advisories/GHSA-965w-775f-mr7g) and [processing time](https://github.com/xmldom/xmldom/security/advisories/GHSA-8344-3jmq-59r6). Both identify 0.8.15 as patched on that line. These are confirmed version matches. Application-specific exposure was not established.

**Correction and retest.** Select a supported Electron release, rebuild native modules, update the parser to a maintained patched version and regenerate the dependency lock in a separate change. Verify native saves, protected content, XML import and export, signed collaboration records, updates and startup on each packaged target. Review the entire dependency graph against current advisory data before distribution.

### GEO-01 · P1 verification gap · Map and membership qualification is incomplete

The first geographic run stopped at local viewport restoration after switching from Map to Diagram. Cleanup exceeded its bound. The last recorded step does not establish which operation failed. Separate Field runs passed eight times. Attempt nine timed out in the signed-out provider test. The first four-peer attempt exceeded its bound while creating the first identity. The latter two attempts spanned roughly 5.3 and 6.5 hours of host clock time. Neither supplies usable timing evidence or demonstrates a privacy breach.

The full suite later completed a four-peer geographic run in 258 seconds. It exercised exact consent, replacement of a retained offline pin after withdrawal, approximate republication, administrator withdrawal, revoked access and community departure. This materially improves the evidence over the earlier runs without establishing three uninterrupted repetitions.

On repeat, 17 geographic attempts passed, including viewport restoration. Attempt 18 stopped at onboarding after a Syncthing HTTP 500 response. No owned children remained at that check. The independent peer rerun passed once. Its second attempt passed the community-departure assertion but could not confirm all daemon shutdowns. The fixture preserved its temporary profile. A subsequent host process check found no Syncthing process referencing that specific profile. That later observation does not retroactively qualify shutdown.

The final independent Field retry completed all 10 repetitions on the same manifest. The geographic and peer gates remain open. Repeat `node scripts/qualify-membership.mjs geographic field peers` on an uninterrupted host with the original deadlines. Require 20 geographic, 10 Field and 3 four-peer passes and confirmed cleanup. Check retained offline locations, signed withdrawal, exact-to-approximate changes, identity switches, replay of old consent and fresh approval after rejoining. Repeat across independently networked computers and an offline phone. A withdrawn pin must disappear after verified synchronization. Copies already shared can persist offline.

### TEST-01 · P2 · Native history and backup listing were intermittent

One native single-task history case aborted during plugin loading before Undo. The two-task and folded-neighbor cases passed. The workflow group also missed “First backup” on the first page in `trellis-garden-home.test.cjs:3087`. The controller defers loading with a timer. The test advances five immediate callbacks. In 20 disposable repeats the first entry was present at that point and the second page, proof, cursor and final button state were correct. The ordering of callbacks is a hypothesis. No lost backup was demonstrated.

On isolated rerun, the single-task and two-task cases passed. The folded-neighbor case aborted during plugin loading. None of these startup aborts demonstrates a failure of Undo itself. Retain both original failures. Log the startup cancellation reason and wait for the actual first-page response within the existing test deadline. Verify both pages and rejection of stale responses after leaving the view. Recheck all three saved-schedule scenarios without increasing deadlines.

### PERF-01 · P1 verification gap · Two measured limits failed

The protocol 6 benchmarks ran sequentially, separate from the full suite. For each operation the runner averages the three slowest of five observations. This is one Windows host under variable load. Reproduce on an idle machine before attributing the delays to a particular implementation or claiming a regression.

| Operation | Measured mean | Limit | Outcome |
| --- | ---: | ---: | --- |
| Bed then dill, pointer feedback | 669.7 ms | 100 ms | Failed |
| Fresh shared manual save | 4,173.4 ms | 5,000 ms | Passed |
| Fresh shared autosave | 4,665.6 ms | 5,000 ms | Passed |
| Fresh overlapping saves | 4,917.0 ms | 5,000 ms | Passed |
| Fresh checkpoint | 5,782.7 ms | 5,000 ms | Failed |
| Fresh peer acceptance and coordinator work | No valid sample set | 10,000 / 5,000 ms | Did not converge |

Pointer samples were 1,284.8, 278.6, 256.7, 445.7 and 264.3 ms. The target and focus checks passed. Even the fastest sample exceeded the limit. Trace the input handler through layout and paint, and time checkpoint serialization and publication separately. The formal save runners stopped on fresh workloads before qualifying the 10,000-edit workloads. Rerun `benchmark-saving-redesign-interactions.cjs`, `benchmark-coordinator-saves.cjs` and `benchmark-peer-saves.cjs` from the scripts directory with the same thresholds and no overlapping work.

**Separate 10,000-edit diagnostics.** Both workload helpers were run directly against their captured benchmark sources with unchanged deadlines. The coordinator watchdog expired during setup after the last progress marker of 8,000 accepted edits. The peer helper stopped because local membership differed from its signed publication. Both retained the same candidate hash. Neither reached a valid sample set. Compare member registration and signed state before seeding the next run. Time preparation separately from interactive saves. Keep both failed results in the record.

### UI-01 · P2 · Exchange placement and native interactions

The inventory menu in the Chromium button fixture opened 24.2 px below its anchor against a 4 px expectation. The request and handover test raised a renderer error before it established whether uncertain operations survived. Both also failed in the broader native run. The separate Exchange workspace layout test passed. Reproduce with the same transformed library, inspect the rendered menu and anchor at each zoom, and capture the renderer exception before assuming a transaction defect. Require keyboard navigation and a single successful settlement on retry.

Two further attempts to create a garden through license renewal stopped in the automation when a requested click target was undefined. The fresh-identity case passed. Capture the displayed renewal step and available controls at each transition, then check garden reopening before renewal, after renewal and after restarting. These failures do not establish that an existing garden was lost.

### TEST-02 · P2 · Environment and stale test expectations obscure genuine failures

Five checks that invoke `python` directly failed with the interpreter missing from their child process path. The seeded yield, two icon, NASA comparison and crop template checks passed when the installed Python 3.12.16 directory was included in that process path. Use one interpreter selection across the test runner and its children.

Four garden creation checks still expect 360 × 720 or 329.184 × 658.368 units. At one unit per centimetre the declared presets of 4 × 8 m and 12 × 24 ft require 400 × 800 and 365.76 × 731.52. One project-use check expects retired approval wording. All five original cases failed again in isolation. Disposable comparisons using the current dimensions and displayed license guidance passed 5/5. They retained the underlying transaction and undo assertions. These diagnostics do not supersede the original failures. Separately, the tray fixture evaluates an extracted shutdown function without its `mobileGatewayService` binding. The production main process declares the binding. Exercise the complete resource owners in the fixture.

The stale starter-settings check also failed twice. It observed zero context releases where one was expected after graph destruction. Track context creation, registration of cleanup and disposal on the real opening path. Confirm any created context is released exactly once without completing an obsolete form. The fixture alone does not establish a production leak.

Two runtime gates failed before exercising the advertised behavior. The native proof test asserts contract revision 5 while the candidate declares 6. The coordination test appends to a log in a missing directory before creating its three peers. Review the contract expectation against the supported protocol and create the diagnostic directory in fixture setup. Verify that signed proof restore and failed-successor replacement actually run.

### UX-01 · P2 · Remembered sign-in defaults to on

The narrow login capture and `trellis-garden-home.js:2981` agree. Accepting the default on a shared school computer can leave the identity available to the next person using the same operating-system account. The setting is intentional and visible. This is a shared-device usability risk. No login bypass was observed. Offer a shared-device choice or make persistence opt-in. Verify first use, restart, sign-out and switching identities.

### DOC-01 · P2 · Setup and qualification guidance has drifted

The root README directs new users to install built-in plugins. The desktop already supplies a default plugin set for fresh or empty settings. Custom selections have separate handling. [Collaboration release instructions](collaboration-release.md) describe garden 5 and community 2. The active contract is garden 6 and community 3. Link new users to Home and Quickstart, preserve instructions for restoring custom configurations, and label historical qualification records clearly. Rehearse the revised instructions with a fresh profile and a previously registered project.

### PKG-01 · P2 · Internal reports are inside package file rules

All eight builder configurations include `docs/**/*`, along with the upstream license and the three Trellis terms files. They explicitly exclude `.test-artifacts`. Future packages using these rules could include this report. Keep sensitive evidence outside documentation, select the guides to distribute and inspect a built file list against that decision. This is a configuration finding. No installed artifact was inspected.

## Evidence and limits

The base was `6a555ca757975bfd8ba6cf07a63d3263f856032a`, including 185 modified or untracked desktop paths. The isolated copy contained 6,455 hashed inputs including bundled service files. The separate website submodule was excluded. The source and copy matched at capture. Desktop dependencies were shared with the checkout. The Windows run used Node 24.24.0 and Electron 38.7.0. The desktop input manifest SHA-256 is `38ec742804086b8537e8fd17800fb3701db63bda8b293c85f8884914bf003416`.

**Final comparison.** All 6,455 captured inputs and the Electron executable were unchanged in the audit copy. At verification time 68 captured files differed in the live checkout, including membership, map, transport, identity and startup code or tests. These results describe the preserved snapshot. Recheck those areas against a new manifest before applying the findings to a later build. The counts exclude files newly added to the live checkout after capture. No changes to the live product were made by this audit.

Local evidence lives under `.test-artifacts/comprehensive-audit/`. See `manifest.json`, `capture.json`, `runs.jsonl`, `inventory.json`, `reconcile-*.json` and `backups.json`. The copy under `c/drawio-desktop` contains per-run reports in its own `.test-artifacts`. Use the [local test procedure](test-suite.md) for prerequisites. Do not publish raw logs or profiles.

| Campaign | First pass / fail | Combined rerun pass / fail | Skips | Source comparison |
| --- | ---: | ---: | ---: | --- |
| A · Data safety | 627 / 0 | 627 / 0 | 0 | Stable |
| N · Native desktop | 7 / 1 | 5 / 3 | 0 | Stable |
| B · Correctness | 577 / 0 | 577 / 0 | 0 | Stable |
| C · Workflows | 447 / 1 | 447 / 1 | 0 | Stable |
| D · Usability | 305 / 0 | 305 / 0 | 0 | Stable |
| E · Engineering | 226 / 0 | 226 / 0 | 0 | Stable |

Do not add these counts or pool reruns. The focused groups overlap with the general suite. All 577 focused correctness checks passed despite AG-01. The combined run of `node scripts/audit-product.mjs` failed at the same backup label assertion and three missing click targets during native startup. The latter affected unfinished-garden recovery and the one- and two-task history scenarios before their main assertions. The folded-neighbor case passed.

### Full local suite

The installed Node runtime invoked `scripts/test-full-suite.mjs` directly. It is the entry point for `npm run test:full`. The source comparison was stable. The full run failed.

| Suite | Result |
| --- | --- |
| Node, 434 files | 6,422 passed, 72 failed, 8 skipped, 0 cancelled, 0 pending. Failures spanned 44 files. |
| Python seed | 127 passed |
| Android host JavaScript | 11 passed after the pinned test dependency was supplied |
| Android JVM | Blocked. The configured Java executable was absent. |
| Native engine ownership | Blocked. Compiled Android plugin classes were absent. |
| Production Home | Passed, including linked login, creation, opening and confirmed cleanup |

The Node failures comprise 12 ordinary, 33 native and 27 runtime checks. All seven heavy groups passed, including 222 irrigation checks. The eight skips were AppImage integration, packaged Field and six local hosting checks covering HTTPS and runtime behavior. Run the [Linux package procedure](../scripts/qualify-linux-package.cjs), [controlled hosting procedure](hosted-coordination.md) and [physical Field procedure](field-community-release.md) with the required artifacts. The raw per-case index is `acceptance/node/latest.json` inside the copy’s test artifacts.

The native failures include fold controls, settings focus, storage context, clipped object controls, planting artwork, keyboard input, task-panel layout, login, renewal, reopening, lifecycle, tray and appearance. The map export test independently passed SVG, PNG and PDF checks. Investigate common startup and automation errors before treating every failed downstream assertion as a distinct defect. In particular, the native draft recovery and invitation-opening cases remain unverified. Reproduce both with a disposable unsaved document, assert the original survives cancel and compare the accepted document after reopen. The local `node-exceptions.json` indexes the 72 failures and eight skips by test file, line, name and triage group.

The long-history library check counted four history reads against a target of zero in the full suite. The focused listing test had passed. Repeat cold, warm and post-rename listing alone and correlate each read with the library request or background work before attributing it to foreground listing.

Additional runs covered 83/85 stock and Exchange checks, 299/299 supplemental irrigation, licensing, invitation, map, permission, history and identity checks, and 32/33 hosted mail, SMTP, renewal and startup checks. The latter failure was in renewal. `node scripts/prepare-terms.mjs --check` passed. The first phone run lacked the Go signer and the Android storage test dependency. Broker pairing also reported a fetch failure. The four Android storage checks passed after supplying only the locked `fake-indexeddb` 6.2.4 package in the disposable copy and verifying SHA-512. The pinned Go 1.26.2 distribution was later verified against its published SHA-256 and unpacked exclusively into that copy.

The repeat of `node scripts/test-community-release.mjs` compiled the signer and passed the mobile, community, identity, messaging, transport and Field groups. The native signature tests printed success, then Windows prevented cleanup of a temporary executable. The wrapper returned failure. An isolated repeat of the same Go tests exited successfully. The original release run remains failed. Android host checks and a Windows signer cannot verify the physical bridge or on-device storage.

### Independent reference beds

Each bed used square spacing, matching plant diameter and no overhang. Count is the product of the two whole spacing counts. Area is length times width in centimetres divided by 10,000. All four matched the dashboard row and total in both expanded and collapsed states.

| Fixture | Bed in cm | Spacing in cm | Plants | Area in m² |
| --- | ---: | ---: | ---: | ---: |
| Home | 180 × 90 | 30 | 18 | 1.62 |
| Market | 1,200 × 120 | 30 | 160 | 14.40 |
| Community | 240 × 120 | 20 | 72 | 2.88 |
| Stress | 3,000 × 150 | 15 | 2,000 | 45.00 |

These synthetic beds are separate from the history workload. They establish geometry and counts. They do not establish all downstream purchases or the original intent of older files. [Scale documentation](geographic-canvas.md) specifies that 90 units now mean 90 cm. For unchanged geometry previously interpreted as 1 m per 90 units, the area factor is 0.9², or 81%.

### Workflow observations

These five walkthroughs combine fixture behavior, source review and inspection of captured screens. They are not observations of recruited participants.

| Perspective | Path and observation | Validation still needed |
| --- | --- | --- |
| Home gardener | Login → Home → Quickstart → bed → first schedule. The narrow capture kept login, account creation and Quit visible, with a scrollable identity panel. The README adds a redundant installation step. | Record time and requests for help up to first save and reopen. |
| Market gardener | Year Planner → allocation → fitted planting → seed requirement → harvest → CSA collection. The counts and stock checks passed. The boundary crop incorrectly supplied January. | Compare purchase quantities, weekly availability and the next year's opening balance in a single saved project. |
| Community administrator | Invite → change role → publish location → withdraw → view backups. The map capture showed Explore and the control to return to Diagram. Return zoom and refreshed consent still require verification. | Disconnect a member during withdrawal and rejoin after a coordinator handoff. |
| Field worker | Receive task → offline edit → retry → acknowledgment. The local provider path passed all 10 repetitions on retry. | Test physical background suspension, a photo transfer and a replacement device. |
| School coordinator | Create identity → share project → change accounts. The checked sign-in preference is easy to retain on a shared device. | Test two real participants on one computer and review the sign-out guidance. |

### Engineering inventory

The 52 garden plugins include a 21,694-line scheduler dialog, 13,804-line irrigation planner and 12,568-line planting module. Size is a maintenance indicator. AG-01 supplies a concrete reason to extract shared date handling. Keep geometry calculations shared across the Dashboard, equipment and irrigation paths. Preserve the existing permission and save boundaries when splitting UI work.

The desktop installation contained 474 package locations and 461 distinct name/version pairs. All 24 direct dependencies, including development tools, matched their declared ranges. All inspected package manifests declared license metadata. The Yarn lock had 506 version entries and 506 integrity entries. All 99 non-root Android lock entries carried integrity data. Counts alone do not verify provenance. The three local Syncthing 2.1.6 binaries for Windows x64 and Linux x64/ARM64 matched their respective bundled SHA-256 manifests and included authors and license notices. The advisory review was selective.

### ENV-01 · Outstanding evidence

Provision a compatible JDK, Android SDK, Android build inputs and Gradle cache, then build the debug app in an isolated checkout. Run the JVM and native engine policy suites followed by physical delivery and replacement-device recovery. Use a controlled HTTPS service for cross-network Field and hosted failover. Test the same artifact hashes on each supported desktop platform. Collect old plans with known measurement and harvest conventions, obtain independent licensing review and observe real participants using assistive technology. Keep these outcomes separate from local simulation results.
