# Membership checks and geographic recovery

## Saving

A preference change or task read can refresh identity information without ending a project verification. A sign-out or a new identity ends the old session. A document switch drops that window's old editing context.

During a membership recheck, Save waits up to five seconds. The pending request can continue only while the user, project, document generation and captured edit still match. If the check expires or the edit changes, review the preserved draft and use **Retry save**. Trellis can use the original proposal identifier and accepted receipt to reconcile an interrupted submission. A confirmed loss of access follows protected recovery.

## What a disconnected member can see

The map and Explore can show a previously verified publication with its last sync time. The signed directory limits what is retained to the approved precision. Approximate and exact publication are independent choices. Retained entries cannot authorise editing or regional downloads. A disconnected computer can keep showing an earlier pin until it receives the signed change. Removing a pin cannot erase information remotely from an unreachable device.

After a successful check the new directory replaces the previous projection. A failed or incomplete check preserves the last verified projection. A signed loss of access or withdrawal supersedes a previous grant. Detaching and rejoining a project changes the binding generation and requires new owner consent.

## Delivery of a project removal

An administrator may lose project access while the computer is disconnected. Removing the device from the project folder immediately can prevent it from receiving the final membership record through that folder. Trellis therefore sends a signed denial over a separate Syncthing metadata folder for the coordinator and that device. Each direction uses a different folder. The message names the project, coordinator epoch, recipient and membership version. It contains no roster, diagram or location.

The recipient checks the signature against its pinned coordinator, checks the project and recipient, and requires a version later than both its local membership and its admission. A pending invitation cannot be revoked using an earlier admission's message. This channel can only withdraw access. It cannot create a membership. The project registration can hold unsent denials until the local transport has queued them. Existing profiles can acquire the optional field without rewriting their project geometry.

The sender and recipient need compatible desktop builds and a working transport. A recipient missing a coordinator transition cannot trust the new signer until it has independently established that authority. Devices on older builds do not consume the new denial channel. No software can guarantee immediate delivery during disconnection.

After a verified removal, the desktop cancels work for that replica, stops regional downloads and clears downloaded tiles, credits and project download preferences. User-supplied map archives are retained on disk. Storage requests still require current project access.

## Checking a release

Use `node scripts/qualify-membership.mjs geographic field peers` from the desktop project with its native dependencies and pinned Syncthing bundle installed. The runner stops at the first failed check. It records each attempt in a timestamped `.test-artifacts/membership` directory. When running against a frozen copy, set `TRELLIS_QUALIFICATION_MANIFEST` to an absolute JSON file containing the source revision, changed paths and a table of SHA-256 hashes keyed by project-relative paths. The runner checks the manifest before starting.

The four peers use disposable profiles and authenticated QUIC connections over loopback. Public discovery and relays are disabled in that fixture. The map assertions use production controllers with a deterministic camera. Separate Electron checks exercise the real map engine. The fixture uses synthetic imagery so the tests do not send garden locations to external providers. This test does not qualify physical networks or Android.
