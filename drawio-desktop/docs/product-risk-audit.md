# TrellisOS product risk audit

## Decision

Keep release qualification open. The December 14, 2026 Windows audit found and corrected a crop-area error and a project-library navigation problem. The focused checks did not reproduce silent loss of an accepted edit or duplicate stock effects. They cannot establish that every workflow is safe.

The starting revision was `6a555ca757975bfd8ba6cf07a63d3263f856032a` with 35 modified or untracked files under the desktop project. Further edits, including changes to licensing, identity and onboarding, arrived during testing. The results below describe separate runs on Node 24.24.0. A clean run of every campaign on one candidate remains outstanding.

## Evidence and repairs

| Campaign | Initial usable result | Follow-up evidence |
| --- | --- | --- |
| A · Data safety | 622 of 623 passed | The obsolete setup-file test failed. All 35 identity gate cases passed after switching the test to the current connection flow. |
| B · Correctness | 476 of 478 passed | The two seed receipt tests failed before the intended interruption. The corrected rerun passed 24 checks, including both sides of 11 receipt writes. |
| C · Workflows | 170 of 171 passed with the optional listing benchmark enabled | The browser lost scroll position. All three file-opening tests passed after the fix. The separate library UI run passed 270 tests. |
| D · Usability | 294 of 294 passed after the task-button correction | The audit runner also confirmed unchanged source inputs during this campaign. |
| E · Engineering | 226 of 226 passed after adding runner tests | The source manifest stayed stable during the run. Checks cover report integrity, release preparation, Linux qualification logic, packaging and updates. |
| N · Native desktop | 8 of 8 passed | Covered dirty-state recovery, protected document rendering and export, permissions, reopening and three saved schedule undo/redo scenarios. |

The geometry, dashboard and audit-runner regression group passed 78 checks. Five targeted irrigation checks also passed. A final focused rerun passed all seven cases for crop totals, button styling, cold and warm listing, journal reads, Chromium login, enrollment and interrupted handoff. The groups overlap with subsequent runs. Do not add the counts or treat them as a full-suite result.

Earlier sandbox runs blocked filesystem links required for immutable publication and some Electron launches. The table uses normal host access for those checks. The native file-opening fixture also aborted during startup on intermediate attempts. Its passing run retained the original timeouts.

### Confirmed findings

| Priority | Finding and impact | Resolution and regression |
| --- | --- | --- |
| P1 | A 180 × 90 cm fitted group with 18 plants produced 1.8048 m² in the dashboard calculation instead of 1.62 m². The outer frame contains padding and a size-dependent title. | Use the tiler's measured footprint, matching equipment planning. Check crop and total areas expanded and collapsed. Keep the previous estimate when the footprint is unavailable. No diagram is rescaled or rewritten. |
| P1 | Two Exchange crash tests stopped at missing proof data before the recipient could accept 20 seeds. This left a gap in recovery evidence. | Stage the sender's referenced project records, including the earlier permit, in the recipient's own proof store. Keep production validation intact. Verify 100 → 80 at the source, 100 → 120 at the recipient and no second effect on retry. |
| P2 | The project list moved from 180 to about 223 CSS pixels on a failed Browse action. | Disable Chromium scroll anchoring on the library scroller that already manages its position. Verify the same document, pages, search, position and keyboard focus through errors and cancellation. |
| P2 | The identity test expected a retired setup-file picker. The live gate mounts a connection request. | Exercise cancellation failure, retry, link removal, returning to login and resuming a completed request through the actual connection UI. |
| P2 | The library benchmark observed only protocol 3 record reads. It could miss current per-epoch reads through file handles. | Count both file reads and opens under versioned records and epochs. Require one listed garden and no history reads on cold, warm and post-rename runs. |
| P2 | The README sent developers to the wrong package directory and described a release command that can push commits and tags as a build step. | Separate local setup and testing from release preparation. |
| P3 | The bed-task action used a hard-coded button style. | Apply the shared add-button treatment and preserve form submission. The button inventory check passed. |

### One garden across failures

The new peer regression computes a schedule from 30 growing degree days at 10 per day starting February 28, 2024. The first harvest is March 1 and the exclusive end is March 8. It maps the dates into a test diagram and submits the crop edit and an independent plot rename from the same base. The owner disables the crop editor before a second edit arrives. After a deliberately failed successor head write, a fresh store must enter the new epoch with exactly three accepted changes, the original crop, the correct dates, the account restriction and the accepted receipt. The rejected edit must have no accepted receipt.

This exercises signed stores and independent device profiles sharing a disposable filesystem. It does not drive the scheduler's Save button or simulate separate physical networks. The native history tests independently exercise saved bed schedules through reopening.

## Remaining audit work in priority order

| Ranks | Coverage and next acceptance check |
| --- | --- |
| 1–3 · Saving, permissions and synchronization | Crash publication, multi-window conflicts, stale proposals and coordinator handoff were exercised. Repeat the reference garden with independently networked desktops and an offline phone. Disconnect during submission, revoke a role and transfer authority. Compare the recovered documents, permissions and receipts after reconnecting. |
| 4–5 · Privacy and identity | The renderer, map directory, identity and revocation suites cover scoped cases. Verify a withdrawn exact pin disappears from the active map after verified synchronization, and switching identities never reveals the previous cache. Explain that already shared copies and offline views can retain prior positions. Verify device replacement on the current license and enrollment flow. |
| 6–7 · Calculations and consistency | Recheck the reference planting against equipment quantities, irrigation, planning, occupancy, tasks and generated exports. A 90-unit edge now means 90 cm. Preserve the [documented scale behavior](geographic-canvas.md) when reviewing existing plans. |
| 8–9 · History and compatibility | Native saved schedule undo/redo passed. [DATE-1](trellis-plugin-audit-actions.md#compatibility-gate--date-1) remains unresolved for unmarked annual dates. Obtain representative historical files and verify occupancy and yield across the year boundary before changing interpretation. Do not automatically subtract a day. |
| 10 · Inventory and Exchange | Stock recovery, CSA and owner authority were exercised locally. Repeat settlement across independent devices and verify that each recipient can fetch the required proof data over transport before acceptance. |
| 11–13 · Performance, workflows and lifecycle | The history sample reported 95% payload savings. The listing benchmark observed zero history reads after 20 renames. Concurrent runs make these unsuitable as timing baselines. Measure on a quiet candidate, run the 10,000-decision workload and trace a full gardening season through shutdown and restart. |
| 14–16 · Usability, Field and accessibility | Automated UI checks cover focus, control states, onboarding and offline edits. Complete the [physical Android checklist](field-community-release.md), keyboard-only and screen-reader walkthroughs, large text and narrow-window checks. Record where a new user needs assistance. |
| 17–18 · Architecture and test credibility | The scheduler dialog exceeded 21,000 lines and the irrigation planner exceeded 13,000. The area discrepancy demonstrates a concrete cost of duplicating geometry logic. Prioritize shared calculation boundaries and independently calculated fixtures. Review skipped paths and full-suite failures on frozen inputs. |
| 19–20 · Packaging and licensing | All 23 direct desktop dependency versions inspected satisfied the declared ranges and had license metadata. The Syncthing preparation script stages notices. Check actual installer contents, signed updates and rollback on supported platforms. Reconcile current license declarations, map credits and third-party notices with shipped files before distribution. This pass did not assess legal compliance or current dependency advisories. |
| 21–22 · Documentation and overlap | Reconcile historical protocol 5 release guidance with the current garden 6 and community 3 contract. Trace how users find the same crop through the scheduler, dashboard and Year Planner. Keep distinct views where they serve different tasks and share the calculation behind each figure. |

## Reproduce

The six groups select 123 test files. From `drawio-desktop` with the development dependencies installed, use a host supporting hard links and Electron. Each command writes to a unique directory under `.test-artifacts/product-risk/`.

```powershell
node scripts/audit-product.mjs A
node scripts/audit-product.mjs B C
node scripts/audit-product.mjs D E N
```

Omit the letters for all six groups in sequence. Campaign C enables the project-dialog benchmark. Some A, C and D files also launch Electron. For the focused handoff and irrigation checks use

```powershell
node --test --test-name-pattern="one garden retains" test/trellis-peer-submissions.test.mjs
node --test --test-name-pattern="bed template BOM quantities|bed recipe BOM|Hazen-Williams pressure loss" test/garden-irrigation-planner.test.cjs
```

Inspect `before.json`, each campaign's `latest.md`, `latest.json` and raw event stream, then `summary.json`. The command exits unsuccessfully for failed or missing suites, empty files, skips, cancellations, pending tests and detected input changes. It compares the project source manifest and desktop `package-lock.json` at the start and end. It does not freeze the working tree, detect temporary edits that were reverted during a run or hash installed binaries. Keep raw logs local. Record the candidate revision, artifact hashes, environment, observed result and regression for each release finding. Use the [full test procedure](test-suite.md) separately before release.
