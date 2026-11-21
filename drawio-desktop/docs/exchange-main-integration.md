# Exchange integration into local main

The integration combines the Exchange implementation with main's current editor, appearance, allocation, equipment, invitation and saving behavior. It is a local integration candidate; packaging, installation, distribution and exact-candidate release qualification remain separate. <!-- NEW -->

## Preserved inputs

- Main's changes are preserved in checkpoint `02644e8f2b714010b95c3a519afd6ff32d270f84`. <!-- NEW -->
- Exchange's implementation is preserved in checkpoint `0ec8a145e09774b731618b71793d47fbf85685f4`. Its branch, registered checkout, patch backups and original evidence remain available. <!-- NEW -->
- Commit `979340b` removes the local worktree index entry and ignores `/.worktrees/`; it does not remove the checkout. <!-- NEW -->

## Integration decisions

The original Exchange branch predates changes copied into its working directory. Conflict review therefore uses the preserved `.exchange-baseline.patch` and recorded baseline files to distinguish Exchange additions from later main fixes. The local resolution ledger records the baseline hash and disposition for each input path. <!-- NEW -->

Garden projects, including local-only gardens, reopen from saved content. Persistent unfinished-editor adapters, disk checkpoints and restoration controls remain removed. Main's in-memory editor snapshots still support discard within the current session. Native draw.io recovery and durable recovery of submitted Exchange, stock and CSA operations retain their existing boundaries. <!-- CHANGE -->

Sharing retains main's contract revision 2 and its personal coordinator eligibility and invitation rules, together with Exchange's signed coordinator extension requirements. Fresh disposable shares are used for integration tests. Older profiles remain on disk; no migration or compatibility bypass is introduced. <!-- NEW -->

Owner workspaces provide private inventory and annual-plan data through the existing authenticated services. Current dialog appearance, allocation/default editing, asynchronous document/author fencing and invitation revocation cleanup remain intact. Source loaders and shipped bundles include the corresponding dependencies. <!-- NEW -->

The completed Exchange UI work is included after the user authorized waiting for its final state. Exchange uses a full-window workspace with Seed Library, CSA and Activity navigation, subscriber calendars and producer pickup controls. Unfinished forms remain scoped to the current logged-in session; identity locking clears private forms. Existing submitted-operation recovery, authorization, accounting and editor appearance remain in place. The earlier validation run invalidated by concurrent UI edits is retained separately from the new source freeze. <!-- CHANGE -->

CSA publication retries until the directory acknowledges the current coordinator endpoint as well as the offer revision; a stale or incomplete route cannot suppress retries after handoff. Existing projection naming compares exact Windows file IDs to preserve unrelated files when a target name collides. Both repairs have focused regression coverage. <!-- CHANGE -->

Public garden authority follows verified coordinator ancestry before comparing revisions or hashes. A successor can retain the handoff sequence and revision without losing to an incumbent's hash; delayed ancestor proofs cannot restore the incumbent, and unrelated coordinator branches remain rejected by the existing authority-progress verifier. Checkpoint and portable-evidence replay preserve that selection. <!-- CHANGE -->

## Validation record

The local [merge audit pointer](../.test-artifacts/exchange-merge/latest.json) identifies the starting-state manifests, checkpoint records, resolution ledger and frozen-source validation reports. Reports distinguish desktop Node, hidden Electron, native workflows and production startup, including failures, reruns, exclusions and daemon cleanup. The final merge commit is gated on successful selected checks and unchanged tested sources. <!-- NEW -->

The gate enumerates all applicable desktop Node and hidden Electron files using the existing suite selector, plus seven affected native files. Complete broad cohorts and subsequent complete-file or exact-scenario reruns remain separate in the ledger. A dependency audit checks reused results against later repairs; dynamic runtime and browser dependencies also receive an explicit review. An isolated passing rerun does not establish the cause of an earlier timeout or create a timing qualification. <!-- CHANGE -->

Historical Phase 2–5 acceptance belongs to the retained Exchange candidate. Its coordinator timing exception remains an explicit user acceptance of failed/incomplete measurements, rather than a new measured pass. Raw reports are preserved in the retained checkout and referenced separately from integration evidence. Formal benchmarks, complete acceptance campaigns, foreground-focus qualification and real Windows toast testing are not repeated by this merge. <!-- NEW -->
