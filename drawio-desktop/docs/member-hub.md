# Member hub

Home and Garden library share a combined **Member hub · username** menu with Messages, permitted Manage access, user settings, password changes, device approval/management, and Log out. Messages and Manage access open their existing destinations directly; their top-level Back action returns to the originating menu. Conversation Back stays inside Messages. Close and Escape restore focus to the menu trigger. The editor retains its compact hub with Account & devices, Messages, permitted Manage access, and Sign out. All access actions reuse the existing permission checks. <!-- CHANGE -->

The combined trigger and Messages action share the existing attention count, including while the menu is closed. Complete zero counts have no badge; incomplete counts show `N+` or `…` and accessible explanatory text. Pending garden invitations remain separate beside the splash controls. Background attention and permission updates preserve active account forms and their focus. <!-- CHANGE -->

Outside primary clicks dismiss the hub in compact and expanded modes wherever an outside target is available; the expanded layout still fills the window. The hub's owned help guide counts as inside. Clean outside clicks continue to their target without restoring trigger focus. Unfinished work consumes the gesture and opens one confirmation before Close, Escape, Back, trigger toggling, or navigation away. Profiles offer **Save / Continue editing / Discard**; composers and inline corrections offer **Keep draft / Continue editing / Discard**. Keeping message text never sends it and suppresses repeat prompts until it changes again. Failed profile saves retain the form. Submitted messages with uncertain outcomes can be retained but cannot be discarded as if canceled. Lock, identity changes, and destruction immediately clear private drafts and confirmations. Draft retention is limited to the current renderer session. <!-- CHANGE -->

The controller's `hide()` resolves to whether dismissal completed, and `open()` resolves to whether opening completed; account-menu handoffs await dismissal and respect cancellation. The profile settings mount accepts an optional `onController` callback exposing `isDirty()`, `isSaving()`, and awaitable `save()` while retaining its existing cleanup-function return. <!-- CHANGE -->

The renderer exposes `subscribeSummary(ui, listener)`, which immediately delivers the cached summary (or `null`), publishes updates and identity resets, and returns an unsubscribe function. Account hosts unsubscribe on disposal. `attentionLabel(summary)` shares badge formatting with the editor. The optional `open` option `onBack` returns from the inbox or management root to a caller-owned menu; callbacks and anchors are scoped to that opening. No native API, storage format, or polling loop is added. <!-- CHANGE -->

Messages combines project/community conversations with access requests, responses, reference proposals, and Exchange/CSA activity. Workflow actions open their original screens and keep those screens' permission checks. Attention counts count each actionable item or unread conversation once. A muted conversation remains visibly unread inside Messages but contributes no badge or desktop alert. Unavailable sources produce an incomplete count.

## Conversation behavior

- Compact chat replaces the inbox contents. Expand opens a workspace with group navigation, conversations, and the selected conversation. Both views share session drafts and reading position.
- Shared conversations include all current members, including Visitors. New members receive earlier shared history when an eligible participant supplies the encrypted history key.
- Private conversations have a fixed, canonical participant set within one project/community. Coordinators and administrators receive ciphertext but cannot read private text unless they participate.
- Departure freezes the identity's last received archive. It is read-only. Remaining private participants can continue; rejoining restores the full conversation, including messages sent during absence.
- Only text and HTTP(S) links are rendered. Readers see the current version, an Edited marker, or Message deleted. Earlier encrypted versions stay internal.
- Authors initially have five minutes from the coordinator's confirmed send time to begin an edit. Edit replaces the message body with an inline textarea and replaces Edit/Delete with Save edit/Cancel edit. The bottom composer stays independent. <!-- CHANGE -->
- Opening an editor requires coordinator confirmation and pauses its remaining time, including while idle. A confirmed save starts another five minutes; repeated saves or an open connected editor can keep a message editable indefinitely. Cancel or Escape discards that edit draft and resumes the remaining countdown. <!-- CHANGE -->
- One editor is visible per window and only one window/device can edit a particular message. Switching messages retains drafts but resumes the previous message's countdown. Closing Messages or leaving its conversation releases the pause. Authors may still delete while they retain membership. <!-- CHANGE -->
- Enter inserts a newline; Ctrl/Cmd+Enter saves. Saving waits for coordinator acceptance. Uncertain saves retain their original operation and text for Confirm edit; cancellation is disabled until that outcome is resolved. <!-- CHANGE -->

## Ownership and storage

`trellis-member-messages.js` validates signed author intents and deterministic archive mutations. Project and community coordinators accept these through their existing signed current-state streams. The `memberMessaging: 1` capability gates coordinator succession once messages exist. Version-two edit-session records additionally require `memberEditing: 2` on successors. Historical version-one records retain their original fixed deadlines; opening the new UI does not extend them. <!-- CHANGE --> Content-addressed encrypted heads reuse the Exchange archive index; pages read at most thirty ordinals.

`trellis-member-hub-service.js` aggregates those sources and owns device-protected submitted work. Send persists an authorized operation before background delivery. Locking does not cancel submitted work. Completed operations leave the active queue and retain protected point-addressable receipts. A membership epoch prevents an old queued intent from reviving after departure and rejoin.

The identity's metadata contains signed read/mute preferences and ciphertext mirrors. History-key requests target only current conversation participants or the same identity's approved paired devices. Plaintext drafts stay in renderer memory and are cleared on lock or identity change. Optional generic desktop chat alerts default off and never contain message text.

Edit sessions use the same signed request/receipt and archive proofs as content. Begin, renew, and end bind the author, approved device, native originating window, membership epochs, and content version. A version-two begin must be accepted before the renderer opens an editor; older coordinators cannot grant a pause. Lease updates preserve content versions, original timestamps, unread state, and desktop-alert activity. Five-second renewals persist a 30-second lease. Closing or cancelling releases it; disconnection or a crash resumes time at the last lease expiry even without a maintenance record. Checkpoints and coordinator handoff retain the accepted lease state. <!-- CHANGE -->

## Failure modes and limits

- Starting and confirming edits requires coordinator contact. After lease loss, local text remains available and Save edit must acquire a fresh session before submitting. Stale content, deletion, or changed access prevents overwriting; lock or identity change clears renderer drafts. Durable renewals add archive traffic only while an editor is active. <!-- CHANGE -->
- Delivery and history keys depend on the existing synchronized folders and an eligible participant being online. The UI keeps queued/sending states and shows history that is still arriving. It never treats an uncertain send as safe to replay with a new ID.
- Losing access before confirmation can leave a delivery outcome uncertain until accepted evidence is available again. A recipient cannot receive messages accepted after their frozen archive cutoff while departed.
- Existing downloads or screenshots cannot be revoked. Delete changes the current reader projection; it does not erase previously received copies or internal encrypted history.
- The sending and receiving devices enforce plaintext limits; a coordinator intentionally cannot inspect private text. A malformed encrypted body stays unavailable without breaking the rest of the conversation.
- Read positions and mute preferences merge across approved devices. Desktop-alert preferences are local to the computer. A fresh opt-in or identity session establishes a baseline instead of announcing backlog.
- Older application versions must be upgraded before they can take over a coordinator containing the messaging domain. No production account data is migrated by opening the new UI.

## Validation

The member-message tests exercise real encryption, private audience isolation, idempotent retries, author-only changes, deadlines, and frozen roots. Service tests cover protected restart/lock delivery, departure/rejoin, paired-device history, and read/mute synchronization. Coordinator tests cover project restart/checkpoints and portable community evidence. Browser tests exercise compact/expanded/narrow layouts, drafts, safe text rendering, identity fences, and preservation of the unsaved editor.
