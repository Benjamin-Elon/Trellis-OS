# Session Undo/Redo and restored attribution

Native Undo/Redo belongs to the current user in the open editor window. Switching
users, logging out, loading another document, or restoring a History revision resets
the native stack. Closing and reopening a project does not restore that stack.
Persistent History remains a separate, explicit snapshot-restoration workflow.
<!-- NEW: distinguish session commands from persistent project history. -->

Each recorded native entry retains its initiating user, document generation, and
detached before/after images of affected objects and dependencies. Checks include
ordered child membership, descendants, incident edges, parents, and linked objects.
Undo expects the recorded post-state; Redo expects the pre-state. Unsupported or
unverifiable entries are skipped without executing their inverse.
<!-- NEW: snapshots describe authored XML, including historical attribution. -->

A confirmed conflict, another author, or denied permission removes the whole entry
from this session's stack. A status notice explains the skipped entries, and the
same request continues to the next eligible entry. Removed entries cannot reappear
through Redo. Only one check runs at a time; delayed replies cannot apply after
local edits or a document/user change.
<!-- NEW: retain native significant-entry grouping while checking every entry. -->

Managed projects acquire editing holds and use the read-only `history-preflight`
collaboration action before changing the graph. The request includes the accepted
baseline, current local XML, proposed reversal, dependency keys, and expected
accepted fingerprints. The coordinator derives dependencies independently, checks
accepted object versions and current permissions, and reports required hold targets.
The renderer repeats the check after acquisition and verifies the same claims just
before native application. Unavailable checks preserve the stack for a later retry.
<!-- NEW: this preflight is not permission to bypass normal save validation. -->

Preflight waits for in-flight saves to establish their accepted baseline. Canceled
previews release only newly acquired claims. If native application fails, completed
changes are compensated and verified against the original snapshot. Failed recovery
uses the existing capture quarantine until a saved document is reopened.
<!-- NEW: native history shares existing save/rollback boundaries. -->

Successful reversals use the normal autosave/manual Save schedule. A later concurrent
change can still cause saving to fail; save-time permission, conflict, and hold
checks remain authoritative. Object-level checks are deliberately conservative:
they can skip actions that a field-level merge might permit.
<!-- NEW: preflight cannot eliminate later network or concurrency changes. -->

Object badge fields (`lastEditedByUserId`, `trellis_actor_name`, and
`trellis_actor_role`) describe historical diagram state. Undo/Redo and History
restore preserve earlier or missing values, including former users and historical
roles. Ordinary edits continue to stamp the active user. Badge values grant no
permissions and are not authenticated proof of who saved a change. Signed action
records identify that user; ownership, task authorship, and comment rules continue
to use their existing permissions.
<!-- NEW: restoring attribution must not fail because it differs from the saving user. -->

All collaborating computers should update together. This change adds no project
file migration or signed-protocol format change; older builds may reject restored
badge metadata. No project data or persistent History is automatically repaired.
<!-- NEW: retain existing files and make the mixed-version limitation explicit. -->
