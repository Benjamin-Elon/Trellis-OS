# Guarded Undo and Redo <!-- CHANGE -->

Undo and Redo retain native graph changes and validate the proposed reversal before touching the live diagram. The first blocked request warns without advancing history. A second deliberate request rechecks that same action; if it is still blocked for the same reason, it moves to **History → Skipped actions - current session** and stops. A further request attempts the next active action. Holding the shortcut or pressing it during outstanding checks does not confirm a skip. <!-- CHANGE -->

Skipped actions include conflicts, permission denials, unsupported commands, temporary editing holds and unavailable checks. They remain available through saves and ordinary edits. **Retry undo** or **Retry redo** in the History panel explicitly checks one retained action again. Success places its opposite reversal in normal history; failure keeps the action and updates its reason. Retried entries do not trim unrelated Redo entries. A canceled asynchronous retry removes only its temporary insertion, preserving newer edits. <!-- CHANGE -->

Skipped actions are in-memory session history, separate from persistent revisions. They clear with history reset, document replacement, logout or user switch. There is no automatic replay or promise that a retained action will become safe. Retained native commands and snapshots consume memory until reset. <!-- CHANGE -->

## Dependency evidence <!-- CHANGE -->

Restored objects retain strict complete-value and affected-child-order checks. Linked dependencies remain conservative. Ancestors needed only for containment are checked for existence and parent relationships; spatial actions additionally check ancestor geometry. This permits an independent card edit to undo after an unrelated layer addition or ancestor rename while preserving changes outside the action. It does not merge individual fields into native whole-value replacements. Current permission policy is always revalidated. <!-- CHANGE -->

The renderer and coordinator share dependency-purpose derivation and version-2 evidence. The coordinator independently derives minimum requirements and rejects missing or weakened purposes. The sharing bridge first performs a legacy preflight and switches evidence only when the coordinator advertises version 2; older coordinators retain strict behavior. Holds, save fences, post-acquisition rechecks and ordinary save validation remain required. <!-- CHANGE -->

## Role-card regression and diagnostics <!-- CHANGE -->

A populated expanded role card with a linked roadmap and a team grant reproduced two failures: profile layout ran after native change notification and created a separate edit; an undefined `mxEvent.PASTE` registered a wildcard listener, causing moves to enter paste timestamp deduplication. Summary/layout finalization now runs in `BEFORE_UNDO`, while the original native edit is open. Import timestamp deduplication is reversible, and the paste listener uses an explicit event name. Role-label writes clone their XML value so native changes retain the pre-edit image. <!-- CHANGE -->

Regression coverage transfers the populated card, captures save-boundary XML, undoes the transfer and preceding title edit, then redoes both. The complete pre-transfer role image, including attribution timestamps, must be restored. This reproduces history corruption related to the reported incident; it does not establish that every possible source of the original structural-permission warning has been eliminated. <!-- CHANGE -->

For development diagnostics, `graph.__trellisSessionHistory.diagnostics()` returns the first and latest rejection separately. Records contain session action ID, action, direction, object IDs, failed check, page-qualified object key and differing property names. Routine diagnostics contain neither raw XML nor profile values. `listSkipped()` returns detached display records; `retrySkipped(id)` performs the guarded retry. The graph emits `trellisSessionHistoryChanged` for panel updates. <!-- CHANGE -->

## Validation <!-- CHANGE -->

Run `node --test test/trellis-session-history.test.cjs test/trellis-session-history-reliability.test.cjs test/trellis-session-history-store.test.mjs test/trellis-session-history-bridge.test.cjs test/trellis-session-history-electron.test.cjs`. The Chromium fixture exercises real toolbar actions, keyboard Undo/Redo, autorepeat and the Skipped actions Retry control. Related regressions are `test/modules-standalone.test.cjs`, `test/created-change-map-history.test.cjs` and `test/trellis-object-attribution.test.cjs`. <!-- CHANGE -->
