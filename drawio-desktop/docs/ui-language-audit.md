# UI language audit <!-- CHANGE -->

This pass covers Trellis desktop, Android, administration, and inherited draw.io controls exposed through Trellis customizations. It changes presentation, not permissions, delivery rules, scientific calculations, shared protocols, or saved-data schemas. <!-- CHANGE -->

| Phase | Reviewed screens | Presentation changes | Validation status |
| --- | --- | --- | --- |
| 1 | Exchange, inventory, journal, mobile messages/work, sharing, quit | Short pending/retry messages; sharing computers instead of coordination mechanics; readable error summaries; distinct local/delivered/confirmed states | 205 checks passed; final 60-check cross-feature run passed |
| 2 | Scheduler, Year Plan, task planning, purchasing, irrigation | Percent yield control; Plan checks; task/repeating-schedule scope; inventory-update confirmation; irrigation parts/connection wording | 572 cases exercised; six old-label assertions updated and rechecked successfully; all 245 final scheduler/climate checks passed |
| 3 | History, invitations, setup, administration | Remove storage mechanics; shorten troubleshooting and sharing configuration explanations | 694 cases exercised; four old-label/help assertions updated and rechecked successfully |
| 4 | Remaining screens, help and accessible labels | Consistent guidance, scientific units retained, matching offline narration and readable unexpected errors | 153 component checks passed; 60 final behavior checks passed; five native rendering/playback checks passed; independent Quickstart failures recorded below |

## Reviewed wording <!-- CHANGE -->

| Surface | Before | After / decision |
| --- | --- | --- |
| Exchange recovery | Durable outcome, operation ID, unchanged payload | Check status before retrying; send the same change again |
| Inventory offline edits | Provisional until coordinator contact is restored | Inventory changes are saved here, awaiting confirmation |
| Mobile membership | Delivered · waiting for coordinator | Delivered · confirmation pending |
| Mobile messages | Waiting for coordinator acceptance | Saved on this phone · confirmation pending |
| Journal conflict | Review latest revision | Review latest version |
| Journal pending action | Repeated queued status in the footer | One status and Close · Keep trying |
| Sharing | Current coordinator / backup coordinators | Computer supporting sharing / backup computers |
| Sharing consent | Users metadata; scopes | People, files and new saved versions; editing permissions do not hide content |
| Scheduler Advanced | Minimum yield multiplier: 0.5 | Minimum yield (% of normal): 50 |
| Crop reference settings | GDD to maturity | Warmth needed to mature (GDD); retain the scientific unit |
| Advanced climate settings | Repeated effective values, database table/column names and day-of-year explanations | Actual values stay in their controls; frost dates, estimated-date warnings and weather availability use brief notices; Earlier/Typical/Later labels retain the stored p10/p50/p90 values |
| Year Plan | Diagnostics; method metadata | Plan checks; planting methods |
| Task planning | This occurrence / Series | This task / Repeating schedule; preserve the existing series scope |
| Purchasing | Reconcile delivery | Record receipt adds the delivered quantity to project stock. Correct receipt reverses a safe overstatement. |
| Irrigation | BOM, irrigation tree, hydraulic checks | Parts, irrigation section, flow and pressure |

## Acceptance checks <!-- CHANGE -->

- Preserve forms, keyboard focus, operation IDs and exact retry contents through offline and uncertain outcomes. Accepted, delivered, pending, rejected and conflict states must remain distinct. <!-- CHANGE -->
- Keep access removal, privacy/visibility, destructive-action and unsaved-work consequences explicit. Do not add a technical-details disclosure. <!-- CHANGE -->
- Exercise yield percentages 0, 29, 50 and 100; old fractional recovery; blank inputs; collaboration restoration; allocation locks. The engine and both recovery formats remain fractional. <!-- CHANGE -->
- Check the affected desktop and Android DOM flows, keyboard access, narrow layouts and Parchment/Midnight rendering. Keep diagnostics class names, backend state names and stable integration hooks. <!-- CHANGE -->
- Existing source- and behavior-specific tests remain the primary checks. Exact labels in interaction tests follow the reviewed replacements; command, identity, persistence and authority assertions stay intact. <!-- CHANGE -->

## Coverage notes <!-- CHANGE -->

The final targeted scan retains GDD in scientific settings and the named Coordinator permission role. These identify real units and permissions; they are not explanations of internal mechanics. Quickstart descriptions and the matching narration now use the same approachable language. Seven missing or revised transcripts were recorded with the installed offline model; existing recordings remain untouched and available for text reversions. <!-- CHANGE -->

Native checks cover scheduler summaries and bed flows, expanded yield settings, purchasing, CSA availability and shared surfaces at desktop/narrow sizes in Parchment and Midnight. The final scheduler capture contains 50 rendering cases, including 10 with Advanced expanded, at widths 480, 760 and 1200 plus short/zoomed layouts. Container-responsive climate rows and a flexible column minimum remove horizontal clipping while retaining the same controls. Recorded narration decoding and packaged playback passed. The standalone contextual Quickstart menu-visibility test and the native Quickstart read-aloud fixture fail at the same assertions with this task's relevant tooltip/text changes reversed in memory. These independent failures are not counted as passing checks. Diagnostics are in `.test-artifacts/ui-language-quickstart-baseline.log` and `.test-artifacts/ui-language-native-baseline.log`. <!-- CHANGE -->

Validation logs are stored in `.test-artifacts/ui-language-phase1-final.log`, `ui-language-phase2.log` and `ui-language-phase2-recheck.log`, `ui-language-phase3.log` and `ui-language-phase3-recheck.log`, `ui-language-phase4.log`, `ui-language-final-behavior.log`, `ui-language-climate-complete.log`, `ui-language-visual.log`, and `ui-language-yield-visual-responsive-final.log`. Counts include overlapping regression suites, not unique tests. The full repository suite was not run. <!-- CHANGE -->
