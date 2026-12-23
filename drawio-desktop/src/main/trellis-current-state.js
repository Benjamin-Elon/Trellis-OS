import { projectVersion } from './trellis-project-ownership.js';
import { verifiedCommunityView } from './trellis-community-proof-reader.js'; // NEW
import { prepareProofInput, proofInputReferences } from './trellis-proof-input.js'; // NEW
/** Protocol 6 current-state persistence. Ordinary operations never enumerate an archive. */ // CHANGE
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import fs from 'node:fs/promises'; // NEW
import { readJson, LIMITS } from './trellis-input-policy.js'; // NEW
import { SYNC_PROTOCOL, canonical, digest, signRecord, verifyRecord, safeId, makeId, inspectDiagram, withDiagramInspectionCache } from './trellis-share-protocol.js'; // NEW
import { applyChanges, diffObjects, objects, authorityFor, invitationPolicyAction, rosterChangeAllowed, HOLD_MS, HANDOFF_MS, REQUEST_GRACE_MS, PRESENCE_MS } from './trellis-collaboration-protocol.js'; // CHANGE
import { validatePermissionChanges, permissionSnapshot, permissions } from './trellis-permission-policy.js'; // NEW
import { applyFieldTransaction, validateFieldState } from './trellis-field-transaction.js'; // NEW
import { validateProjectNameChange } from './trellis-project-naming.js'; // NEW
import { analyzeDocument, prioritizeAnalysis } from './trellis-analysis-worker.js'; // NEW: bounded verification keeps cold reconstruction off the main thread.
import { readBounded, parseJson } from './trellis-input-policy.js'; // NEW: large signed envelopes are parsed by the verification worker.
import { withReferenceResolver } from './trellis-reference-snapshots.js'; // NEW: public evidence uses the existing project-scoped resolution boundary.
import { createPeerSubmissions } from './trellis-peer-submissions.js'; // NEW
import { coordinatorCandidates, coordinatorReadiness, verifyCoordinatorTransition, projectAuthority, verifyProjectAuthority, compareCoordinatorTransitions, requiredCoordinatorExtensions, projectAuthorityRecord, projectAuthorityParent } from './trellis-coordinator-policy.js'; // CHANGE
import { applyCommunityProjectCommand } from './trellis-community-project.js'; // CHANGE
import { reconciliationChildren, reconcileDecisionPages, reconciliationId, reconciliationProposal } from './trellis-reconciliation.js'; // CHANGE
import { applyProjectDeparture } from './trellis-project-departure.js'; // CHANGE
import { applyCommunityAccess } from './trellis-community-access.js'; // CHANGE
import { applyBackupPolicy, prepareBackupPolicyEvidence, cloneBackupConsents } from './trellis-backup-policy.js'; // CHANGE
import { createProofRepository } from './trellis-proof-repository.js'; // NEW: proof dependencies share this existing accepted-state owner.
import { createProofVerificationCache } from './trellis-proof-verification-cache.js'; // NEW
import { appendProjectAuthority, storeProjectAuthority, readProjectAuthority, findProjectAuthorityFrame, projectAuthorityFork, projectAuthorityFrameAt } from './trellis-project-proof-authority.js'; // CHANGE
import { createProofDirectory } from './trellis-proof-directory.js'; // NEW
import { proofBudget, checkProofBudget, proofError } from './trellis-proof-store.js'; // NEW
import { applyInventoryCommand, applyInventoryMaintenance } from './trellis-inventory-commands.js'; // CHANGE
import { applyJournalRecord, validateJournalState, createJournalArchive, projectJournalScope, projectJournalManagers } from './trellis-journal.js'; // NEW
import { applyEventsRecord, validateEventsState, createEventsArchive, eventsJournalState } from './trellis-events.js'; // NEW
import { applyExchangeRecord } from './trellis-exchange-records.js'; // NEW
import { applyMemberMessageRecord, createMemberMessageArchive, memberPrincipals, validateMemberMessageState, memberProjectGroup } from './trellis-member-messages.js'; // NEW
import { directoryMembershipTransition, validateDirectoryMemberships } from './trellis-member-directory.js'; // NEW
import { seedRequestApprovalId, seedRequestDeliveryId } from './trellis-seed-request.js'; // CHANGE
import { applyExchangeSubmission, completeExchangeSubmission, validateExchangeSubmissionWire, withdrawExchangeSubmission } from './trellis-exchange-submissions.js'; // NEW
import { validateWorkspaceIntent, validateOwnerBindings, applyWorkspaceEffects } from './trellis-owner-workspace.js'; // CHANGE
import { captureReview, prepareReviewDecision, finishReviewDecision, validateReviewState } from './trellis-change-reviews.js'; // NEW: the same pure review rules run during acceptance and signed-tail replay.

import { applyCoordinationCommand, validateCoordinationState, coordinationAfterTransition } from './trellis-coordination-state.js'; // NEW

export const CURRENT_PROTOCOL = SYNC_PROTOCOL.garden; // NEW
export const CHECKPOINT_INTERVAL = 30; // NEW
export const CHECKPOINT_BYTES = 4 * 1024 * 1024; // NEW: expensive short tails also receive a restart checkpoint.
const sameActor = (left, right) => left.deviceId === right.deviceId && left.sessionId === right.sessionId && left.userId === right.userId; // NEW
const overlaps = (left, right) => left === '*' || right === '*' || left === right; // NEW

/** Invitation holds remain valid only while their exact account-acceptance change is authorized. */ // NEW
function holdAuthorized(state, hold, time, context) { // CHANGE: one immutable policy is shared across the expiry pass.
    if (authorityFor(state.xml, hold.key, hold.userId, context) > 0) return true; // CHANGE
    if (!hold.usersPolicyAction || !hold.policyChanges) return false; // NEW
    try { return invitationPolicyAction(state.xml, applyChanges(state.xml, hold.policyChanges), hold.userId, time, [hold.key]); } catch (_) { return false; } // NEW
} // NEW

/** Reserve a released object for its highest-authority eligible waiter, preserving accepted queue order. */ // NEW
function reserveReleased(state, holds, time, context = { at: time }) { // CHANGE: actor/time checks remain live while parsing is reused.
    const reservations = state.reservations.filter(item => item.until > time && authorityFor(state.xml, item.key, item.userId, context) > 0); // CHANGE
    for (const hold of holds) { // NEW
        const endedAt = Math.min(hold.expiresAt ?? time, time); // NEW
        if (endedAt + HANDOFF_MS <= time) continue; // NEW
        const candidates = (hold.requesters || []).filter(item => authorityFor(state.xml, hold.key, item.userId, context) > 0); // CHANGE
        candidates.sort((a, b) => authorityFor(state.xml, hold.key, b.userId, context) - authorityFor(state.xml, hold.key, a.userId, context)); // CHANGE
        if (candidates.length) reservations.push({ key: hold.key, ...candidates[0], previousSession: hold.sessionId, until: endedAt + HANDOFF_MS }); // NEW
    } // NEW
    return reservations; // NEW
} // NEW

/** Expiry projects current holds forward; historical claims cannot overturn accepted changes. */ // NEW
function expireState(state, time, context) { // CHANGE: one evaluation shares parsed policy across recursive save stages.
    const holds = [], released = []; // CHANGE: this context never survives a state or clock change.
    for (const hold of state.holds) ((hold.expiresAt === null || hold.expiresAt > time) && holdAuthorized(state, hold, time, context) ? holds : released).push(hold); // CHANGE
    return { ...state, holds, presence: state.presence.filter(item => item.at + PRESENCE_MS > time), reservations: reserveReleased(state, released, time, context) }; // CHANGE
} // NEW

/** Public expiry never retains policy across calls or clock changes. */ // NEW
export function expireCurrentState(state, time) { return expireState(state, time, { at: time }); } // NEW

/** Validate a single transaction against accepted content, retaining every domain check. */ // NEW
export function validateCurrentEdit(state, proposal, context = { at: proposal.at }) { // NEW
    const proposed = applyChanges(state.xml, proposal.changes); // NEW
    if (state.ownerWorkspaceProtocol >= 2 && /(?:trellis_seeds_json|equipment_inventory_json|plan_year_json|plan_year_drafts_json|trellis_owner_workspaces_json)=/.test(proposed)) throw new Error('Owner inventory and plans must use private accepted workspace records.'); // CHANGE: a graph save cannot republish decrypted owner data.
    const bootstrap = state.holds.some(hold => proposal.claimIds?.includes(hold.claimId) && hold.usersPolicyAction) && invitationPolicyAction(state.xml, proposed, proposal.userId, proposal.at, proposal.targets); // NEW
    if (!Array.isArray(proposal.targets) || !proposal.targets.length || proposal.targets.some(key => !state.holds.some(hold => hold.key === key && sameActor(hold, proposal) && proposal.claimIds?.includes(hold.claimId)) || !bootstrap && authorityFor(state.xml, key, proposal.userId, context) < 1)) throw new Error('The editing hold expired or another editor has priority.'); // NEW
    if (diffObjects(state.xml, proposed).targets.some(key => !proposal.targets.includes(key))) throw new Error('The group edit did not acquire every dependent object.'); // NEW
    const decision = validatePermissionChanges(state.xml, proposed, proposal.userId, proposal.at, { legacyInventoryAuthority: context.legacyInventoryAuthority === true, reviewStructural: context.reviewReversal === true && proposal.changes.some(change => change.key === '*') }); // CHANGE: only verified review commands can remove reversed page containers; all content-domain checks remain mandatory.
    if (!decision.allowed) throw new Error(decision.reason);
    if (proposal.personalProfileProtocol !== undefined && (proposal.personalProfileProtocol !== 1 || !permissions.selfProfilePublication(permissionSnapshot(inspectDiagram(state.xml)), permissionSnapshot(inspectDiagram(proposed)), proposal.userId, proposal.at))) throw new Error('Invalid shared personal-profile publication.'); // NEW // NEW
    validateProjectNameChange(state.xml, proposed, proposal.userId); // NEW
    const before = inspectDiagram(state.xml).store, after = inspectDiagram(proposed).store; // NEW
    if (canonical(before) !== canonical(after) && !rosterChangeAllowed(before, after, proposal.userId, state.xml, proposal.at)) throw new Error('The roster change is not an authorized invitation or account action.'); // NEW
    return proposed; // NEW
} // NEW

/** Apply exactly one authorized coordinator decision without consulting prior journal records. */ // NEW
function applyEvent(previous, proposal, context) { // CHANGE
    if (!proposal || !['claim', 'release', 'request', 'view', 'activity', 'edit', 'save', 'change-review', 'community-command', 'inventory-command', 'exchange-submission', 'exchange-submission-complete', 'workspace-command', 'workspace-maintenance'].includes(proposal.kind) || typeof proposal.userId !== 'string' || !proposal.userId || !Number.isFinite(proposal.at)) throw new Error('Invalid current-state proposal.'); // CHANGE: review commands are authenticated current-state events.
    safeId(proposal.id); safeId(proposal.sessionId); safeId(proposal.deviceId); // NEW
    if (proposal.kind === 'change-review') { // NEW: clients select verified evidence; they never supply an inverse patch.
        const state = expireState(previous, proposal.at, context), prepared = prepareReviewDecision(state, proposal); // NEW
        const next = prepared.changes?.length ? applyEvent(state, { ...proposal, kind: 'save', changes: prepared.changes, targets: prepared.targets }, { ...context, reviewReversal: true }) : state; // NEW
        return finishReviewDecision(state, next, proposal, prepared); // NEW
    } // NEW
    if (previous.ownerWorkspaceProtocol >= 2 && proposal.kind === 'inventory-command') throw new Error('Use the private owner-workspace stock command.'); // CHANGE: the former public garden path cannot publish private seed terms or balances.
    if (proposal.kind === 'workspace-maintenance') { // CHANGE
        const maintenance = proposal.maintenance; // CHANGE
        if (proposal.deviceId !== context.canvas.coordinatorDeviceId || proposal.userId !== 'coordination' || !maintenance) throw new Error('Only the current coordinator may maintain private owner accounts.'); // CHANGE
        if (maintenance.kind === 'amendment' && (Object.hasOwn(maintenance, 'plan') || !/^[a-f0-9]{64}$/.test(maintenance.planDigest || '') || !maintenance.planEnvelope)) throw new Error('Accepted amendment maintenance requires a private source plan.'); // CHANGE
        return previous; // CHANGE
    } // CHANGE
    if (proposal.kind === 'workspace-command') { // CHANGE
        const principal = validateWorkspaceIntent(previous, proposal, context.canvas); // CHANGE
        if (proposal.workspace.withdrawal) return withdrawExchangeSubmission(previous, proposal, principal); // CHANGE
        if (proposal.submission && proposal.id !== seedRequestApprovalId(proposal.submission.agreementId)) throw new Error('Private intake changed its owner approval identity.'); // CHANGE
        const accepted = proposal.submission ? applyExchangeSubmission(previous, { ...proposal, id: seedRequestDeliveryId(proposal.submission.agreementId) }, context.canvas) : previous; // CHANGE
        return { ...accepted, ownerWorkspaceProtocol: previous.ownerWorkspaceProtocol || 2, ...(proposal.submission ? { seedRequestProtocol: 1 } : {}) }; // CHANGE
    } // CHANGE
    if (proposal.kind === 'inventory-command') return applyInventoryCommand(previous, proposal, context.canvas, context.legacyInventoryAuthority); // CHANGE
    if (proposal.kind === 'exchange-submission-complete') return completeExchangeSubmission(previous, proposal, context.canvas); // CHANGE
    if (proposal.kind === 'exchange-submission') return applyExchangeSubmission(previous, proposal, context.canvas); // NEW
    if (proposal.kind === 'community-command') return applyCommunityProjectCommand(previous, proposal); // CHANGE: domain validation is shared by live acceptance and bounded-tail verification.
    if (proposal.targets && (!Array.isArray(proposal.targets) || proposal.targets.some(key => { // NEW
        if (key === '*') return false; // NEW
        try { const pair = JSON.parse(key); return !Array.isArray(pair) || pair.length !== 2 || pair.some(part => typeof part !== 'string') || !pair[1]; } catch (_) { return true; } // NEW
    }))) throw new Error('Invalid proposal targets.'); // NEW
    if (proposal.kind === 'save') { // NEW: transient holds, validation, and release form one indivisible accepted decision.
        const claimed = applyEvent(previous, { ...proposal, kind: 'claim', holdPolicy: 'request', policyChanges: proposal.changes }, context); // NEW
        const edited = applyEvent(claimed, { ...proposal, kind: 'edit', claimIds: [proposal.id] }, context); // NEW
        return applyEvent(edited, { ...proposal, kind: 'release' }, context); // NEW
    } // NEW
    let state = expireState(previous, proposal.at, context); // NEW
    if (proposal.kind === 'claim') { // NEW
        const targets = proposal.targets || []; // NEW
        const bootstrap = proposal.usersPolicyAction && proposal.policyChanges && invitationPolicyAction(state.xml, applyChanges(state.xml, proposal.policyChanges), proposal.userId, proposal.at, targets); // NEW
        if (!targets.length || targets.some(key => !bootstrap && authorityFor(state.xml, key, proposal.userId, context) < 1 || state.holds.some(hold => overlaps(hold.key, key) && !sameActor(hold, proposal)) || state.reservations.some(item => overlaps(item.key, key) && !sameActor(item, proposal)))) throw new Error('Another editing hold has priority, or access changed.'); // CHANGE
        const holds = state.holds.filter(hold => !targets.includes(hold.key)); // NEW
        for (const key of targets) { // CHANGE
            const previous = state.holds.find(hold => hold.key === key && sameActor(hold, proposal)); // NEW
            const expiry = proposal.holdPolicy === 'request' ? null : proposal.at + HOLD_MS; // NEW
            holds.push({ key, claimId: proposal.id, deviceId: proposal.deviceId, sessionId: proposal.sessionId, userId: proposal.userId, activeAt: proposal.at, expiresAt: previous?.requested ? Math.min(previous.expiresAt, expiry ?? Infinity) : expiry, ...(bootstrap ? { usersPolicyAction: true, policyChanges: proposal.policyChanges } : {}), ...(previous?.requested ? { requested: true } : {}), requesters: previous?.requesters || [] }); // NEW
        } // NEW
        state = { ...state, holds, reservations: state.reservations.filter(item => !targets.some(key => overlaps(item.key, key))) }; // CHANGE
    } else if (proposal.kind === 'release') { // NEW
        const released = state.holds.filter(hold => sameActor(hold, proposal) && (!proposal.targets || proposal.targets.includes(hold.key))); // NEW
        state = { ...state, holds: state.holds.filter(hold => !released.includes(hold)).map(hold => ({ ...hold, requesters: hold.requesters.filter(item => !sameActor(item, proposal)) })), reservations: reserveReleased(state, released, proposal.at, context).filter(item => !sameActor(item, proposal)), presence: state.presence.filter(item => !sameActor(item, proposal)) }; // CHANGE
    } else if (proposal.kind === 'request') { // NEW
        state = { ...state, holds: state.holds.map(hold => { // NEW
            if (!proposal.claimIds?.includes(hold.claimId) || sameActor(hold, proposal)) return hold; // NEW
            if (authorityFor(state.xml, hold.key, proposal.userId, context) < 1) throw new Error('You cannot request editing access to this object.'); // NEW
            const requesters = hold.requesters.some(item => sameActor(item, proposal)) ? hold.requesters : [...hold.requesters, { deviceId: proposal.deviceId, sessionId: proposal.sessionId, userId: proposal.userId }]; // NEW
            return { ...hold, requested: true, requesters, expiresAt: Math.min(hold.expiresAt ?? Infinity, proposal.at + REQUEST_GRACE_MS) }; // NEW
        }) }; // NEW
    } else if (proposal.kind === 'view') { // NEW
        state = { ...state, presence: [...state.presence.filter(item => !sameActor(item, proposal)), proposal] }; // NEW
    } else if (proposal.kind === 'activity') { // NEW
        state = { ...state, holds: state.holds.map(hold => sameActor(hold, proposal) && proposal.claimIds?.includes(hold.claimId) ? { ...hold, activeAt: proposal.at, expiresAt: hold.expiresAt === null ? null : hold.requested ? Math.min(hold.expiresAt, proposal.at + HOLD_MS) : proposal.at + HOLD_MS } : hold) }; // CHANGE: activity cannot postpone a requested handoff.
    } else if (proposal.kind === 'edit') { // NEW
        const xml = validateCurrentEdit(state, proposal, context), index = objects(xml), attribution = { ...state.attribution }, objectVersions = { ...state.objectVersions }; // CHANGE
        for (const key of Object.keys(objectVersions)) if (!index.has(key)) delete objectVersions[key]; // NEW: deleted-object versions never accumulate with lifetime edits.
        if (proposal.changes.some(change => change.key === '*')) { for (const key of Object.keys(attribution)) delete attribution[key]; } // NEW
        for (const key of proposal.changes.some(change => change.key === '*') ? index.keys() : proposal.changes.map(change => change.key)) { // NEW
            if (index.has(key)) attribution[key] = { id: proposal.id, kind: 'edit', userId: proposal.userId, deviceId: proposal.deviceId, at: proposal.authoredAt ?? proposal.at, key, hash: index.get(key).hash, targets: proposal.targets }; // CHANGE: coordinator acceptance time controls permission checks without rewriting author time.
            else delete attribution[key]; // NEW: resident attribution is bounded by current objects, never lifetime deletions.
            if (index.has(key)) objectVersions[key] = { version: (state.sequence || 0) + 1, hash: index.get(key).hash }; // NEW
        } // NEW
        state = captureReview(state, { ...state, xml, ...(proposal.personalProfileProtocol === 1 ? { personalProfileProtocol: 1 } : {}), ...(proposal.ownerInventoryProtocol === 1 && /(?:trellis_seeds_json|equipment_inventory_json)=/.test(xml) ? { ownerInventoryProtocol: 1 } : {}), attribution, objectVersions, lastEditId: proposal.id }, proposal, context.reviewReversal === true); // CHANGE: new accepted edits retain exact, independently reviewable evidence.
    } else throw new Error('Unsupported protocol 6 transaction.'); // CHANGE
    return expireState(state, proposal.at, context); // CHANGE: policy revocation ends holds at the accepted policy change, never at a later observer's clock.
} // NEW

/** Scope parsed policy to exactly one accepted event; XML changes invalidate authorityFor's existing context. */ // NEW
export function applyCurrentEvent(previous, proposal, canvas, legacyInventoryAuthority = false) { // CHANGE
    if (proposal.kind === 'field-transaction') return applyFieldTransaction(previous, proposal, canvas); // NEW
    const next = applyEvent(previous, proposal, { at: proposal?.at, canvas, legacyInventoryAuthority }); // NEW
    return next.xml !== previous.xml && !['save', 'edit', 'change-review'].includes(proposal.kind) ? captureReview(previous, next, { ...proposal, changeReviewProtocol: 0 }) : next; // NEW: other accepted graph-changing domains also invalidate old finalization and pending provenance.
} // NEW

/** Present only active claims and current object attribution to existing review code. */ // NEW
export function currentSnapshot(state, time) { // NEW
    const projected = structuredClone(expireCurrentState(state, time)), grouped = new Map(); // CHANGE: callers cannot mutate resident accepted evidence.
    if (state.backupConsents) projected.backupConsents = cloneBackupConsents(state.backupConsents); // CHANGE: native copies preserve only already verified immutable approval roles.
    for (const item of Object.values(projected.attribution)) { // NEW
        if (!grouped.has(item.id)) grouped.set(item.id, { id: item.id, kind: 'edit', userId: item.userId, deviceId: item.deviceId, at: item.at, targets: item.targets, changes: [] }); // NEW
        grouped.get(item.id).changes.push({ key: item.key, hash: item.hash }); // NEW
    } // NEW
    const edits = [...grouped.values()], claims = new Map(); // NEW
    for (const hold of projected.holds) { // NEW
        if (!claims.has(hold.claimId)) claims.set(hold.claimId, { ...hold, id: hold.claimId, kind: 'claim', targets: [] }); // NEW
        claims.get(hold.claimId).targets.push(hold.key); // NEW
    } // NEW
    return { ...projected, records: [...edits, ...claims.values(), ...projected.presence], accepted: [...new Set([...edits.map(item => item.id), ...(projected.lastEditId ? [projected.lastEditId] : [])])], rejected: [], pending: [], errors: [] }; // NEW
} // NEW

/** Trust the pinned coordinator's attestation, while rejecting malformed or inconsistent snapshots. */ // NEW
export function validateCurrentCheckpoint(saved, incoming, genesisHash, canvas) { // NEW
    const value = saved.state, hash = candidate => typeof candidate === 'string' && /^[a-f0-9]{64}$/.test(candidate); // NEW
    if (saved.kind !== 'checkpoint' || saved.deviceId !== canvas.coordinatorDeviceId || value?.sequence !== incoming.checkpointSequence || value.epoch !== incoming.epoch || value.snapshotHash !== genesisHash || !hash(value.headHash) || !Number.isSafeInteger(saved.membershipVersion) || saved.membershipVersion < 0 || !Array.isArray(saved.members) || new Set(saved.members.map(member => member?.deviceId)).size !== saved.members.length) throw new Error('Invalid checkpoint position or membership.'); // NEW
    if (value.sequence === incoming.sequence && value.headHash !== incoming.hash) throw new Error('Invalid checkpoint head hash.'); // NEW
    if (['personalProfileProtocol', 'ownerInventoryProtocol', 'inventoryProtocol', 'exchangeProtocol', 'exchangeSubmissionProtocol', 'seedRequestProtocol', 'seedRequestWithdrawalProtocol', 'csaCalendarProtocol', 'csaSeasonProtocol'].some(name => value[name] !== undefined && value[name] !== 1) || value.ownerWorkspaceProtocol !== undefined && ![2, 3].includes(value.ownerWorkspaceProtocol)) throw new Error('Unsupported checkpoint coordinator extension.'); // CHANGE
    if (projectVersion(inspectDiagram(value.xml).store) !== (value.ownerWorkspaceProtocol === 3 ? 3 : undefined))
        throw new Error('Project ownership does not match its checkpoint.');
    validateCoordinationState(value, canvas); // NEW
    validateJournalState(value); validateEventsState(value); // CHANGE
    validateMemberMessageState(value); validateDirectoryMemberships(value); // CHANGE
    validateReviewState(value); validateFieldState(value); // CHANGE: cold checkpoints retain and validate field-device revocations.
    if (value.exchangeArchiveRoot !== undefined && (value.exchangeProtocol !== 1 || !hash(value.exchangeArchiveRoot))) throw new Error('Invalid encrypted Exchange archive root.'); // NEW
    if (value.sequence === 0 && digest(value.xml) !== genesisHash) throw new Error('Invalid checkpoint initial content.'); // NEW
    const index = objects(value.xml), map = candidate => candidate && typeof candidate === 'object' && !Array.isArray(candidate); // NEW
    if (value.exchangeSubmissions !== undefined) { // NEW
        if (value.exchangeSubmissionProtocol !== 1 || !map(value.exchangeSubmissions)) throw new Error('Invalid encrypted Exchange intake checkpoint.'); // NEW
        const counts = new Map(); // NEW
        for (const [id, row] of Object.entries(value.exchangeSubmissions)) { // NEW
            safeId(id); if (!row || row.deliveryId !== id || Object.keys(row).some(key => !['agreementId', 'garden', 'intentHash', 'envelope', 'deliveryId', 'principalUserId', 'principalIdentityId', 'deviceId', 'acceptedPosition'].includes(key)) || typeof row.principalUserId !== 'string' || !row.principalUserId || typeof row.principalIdentityId !== 'string' || !row.principalIdentityId || row.garden?.diagramId !== canvas.diagramId || !Number.isSafeInteger(row.acceptedPosition?.sequence) || row.acceptedPosition.sequence < 1 || row.acceptedPosition.sequence > value.sequence) throw new Error('Invalid accepted private proposal checkpoint.'); // NEW
            safeId(row.acceptedPosition.epoch); const sender = validateExchangeSubmissionWire(row, canvas.shareId); if (sender.deviceId !== row.deviceId) throw new Error('Private proposal checkpoint changed its signing device.'); // NEW
            counts.set(row.deviceId, (counts.get(row.deviceId) || 0) + 1); if (counts.get(row.deviceId) > 100) throw new Error('Private proposal checkpoint exceeds its active intake limit.'); // NEW
        } // NEW
    } // NEW
    if (!map(value.attribution) || !map(value.objectVersions) || Object.keys(value.objectVersions).length !== index.size || !['holds', 'presence', 'reservations'].every(key => Array.isArray(value[key]))) throw new Error('Invalid checkpoint current state.'); // NEW
    for (const [key, object] of index) { const version = value.objectVersions[key]; if (!version || !Number.isSafeInteger(version.version) || version.version < 0 || version.version > value.sequence || version.hash !== object.hash) throw new Error('Invalid checkpoint object version.'); } // NEW
    for (const [key, item] of Object.entries(value.attribution)) { if (!index.has(key) || item.key !== key || item.hash !== index.get(key).hash || item.kind !== 'edit' || typeof item.userId !== 'string' || !Number.isFinite(item.at)) throw new Error('Invalid checkpoint attribution.'); safeId(item.id); safeId(item.deviceId); } // NEW
    function actor(item) { // NEW
        if (!item || typeof item.userId !== 'string' || !item.userId) throw new Error('Invalid checkpoint actor.'); // NEW
        safeId(item.deviceId); safeId(item.sessionId); // NEW
    } // NEW
    for (const hold of value.holds) { // CHANGE
        let prospective = false; // CHANGE
        if (hold && hold.key !== '*' && !index.has(hold.key) && hold.usersPolicyAction && Array.isArray(hold.policyChanges)) { // CHANGE
            try { const proposed = applyChanges(value.xml, hold.policyChanges); prospective = invitationPolicyAction(value.xml, proposed, hold.userId, hold.activeAt, [hold.key]) && objects(proposed).has(hold.key); } catch (_) { /* CHANGE: an invalid account transition cannot authorize a prospective object. */ } // CHANGE
        } // CHANGE
        if (!hold || hold.key !== '*' && !index.has(hold.key) && !prospective || !Number.isFinite(hold.activeAt) || hold.expiresAt !== null && !Number.isFinite(hold.expiresAt) || !Array.isArray(hold.requesters)) throw new Error('Invalid checkpoint editing hold.'); // CHANGE
        actor(hold); safeId(hold.claimId); // NEW
        for (const requester of hold.requesters) actor(requester); // NEW
    } // NEW
    for (const member of saved.members) { // CHANGE
        safeId(member.deviceId); // NEW
        if (typeof member.userId !== 'string' || typeof member.publicKey !== 'string' || !member.publicKey) throw new Error('Invalid checkpoint member.'); // CHANGE
        try { crypto.createPublicKey(member.publicKey); } catch (_) { throw new Error('Invalid checkpoint member key.'); } // NEW
    } // NEW
    for (const item of value.presence) { // CHANGE
        actor(item); safeId(item.id); // NEW
        if (item.kind !== 'view' || !Number.isFinite(item.at)) throw new Error('Invalid checkpoint presence.'); // CHANGE
    } // NEW
    for (const item of value.reservations) { // CHANGE
        actor(item); // NEW
        if (item.key !== '*' && !index.has(item.key) || !Number.isFinite(item.until)) throw new Error('Invalid checkpoint reservation.'); // CHANGE
    } // NEW
    return value; // NEW: caller publishes resident state only after all checks succeed.
} // NEW

/** Verify one immutable checkpoint/tail bundle using the same reducers as live acceptance. No writes or private keys. */ // NEW
async function verifyEvidence(input, loadReference, onProgress, references) { // CHANGE
    const { canvas, incoming, deviceId } = input, protocol = canvas.protocolVersion || CURRENT_PROTOCOL; // NEW
    if (protocol !== CURRENT_PROTOCOL) throw new Error('Unsupported garden storage protocol. Only protocol 6 is supported.'); // CHANGE
    const verify = (envelope, key) => { const value = envelope?.payload; if (value?.schema !== protocol || value.shareId !== canvas.shareId || value.diagramId !== canvas.diagramId || !verifyRecord(envelope, key)) throw new Error('Invalid protocol 6 scope or signature.'); return value; }; // CHANGE
    const decode = raw => typeof raw === 'string' ? parseJson(raw, LIMITS.record) : raw; // NEW
    const attemptedReferences = new Set(), core = globalThis.TrellisReferenceCore; // CHANGE
    async function hydrate(xml) { // NEW
        if (!core || !xml.includes(core.ATTR)) return; // NEW
        for (const cell of inspectDiagram(xml).cells) { // NEW
            const raw = cell.node.getAttribute(core.ATTR); if (!raw) continue; const pointer = JSON.parse(raw); // NEW
            if (!core.externalReference(pointer) || attemptedReferences.has(pointer.digest)) continue; // CHANGE
            attemptedReferences.add(pointer.digest); // NEW: missing definitions affect their own garden, not unrelated edits. // NEW
            const text = await loadReference(pointer.digest).catch(() => undefined); // CHANGE: domain validation still rejects edits that require unavailable definitions. // NEW
            if (text === undefined) continue; // NEW
            const value = parseJson(text, LIMITS.diagram); // NEW
            if (digest(text) !== pointer.digest || core.canonical(value) !== text) throw new Error('Reference snapshot failed content verification.'); // NEW
            references.set(pointer.digest, core.freeze(core.validate(value))); // NEW
        } // NEW
    } // NEW
    const total = (input.checkpoint ? 1 : 0) + input.commits.length + (input.orphan ? 1 : 0); let completed = 0; // CHANGE
    const report = () => { try { onProgress({ phase: 'verification-progress', completed, total }); } catch (_) {} }; report(); // CHANGE
    let next = input.state; // NEW
    if (next) await hydrate(next.xml); // NEW: a tail with inventory-only commands still needs the captured state's compact reference definitions.
    if (input.checkpoint) { // NEW
        const genesis = decode(input.genesis); verify(genesis, canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey); // NEW
        if (genesis.payload.kind !== 'genesis' || digest(genesis.payload.xml) !== genesis.payload.hash) throw new Error('The project snapshot could not be verified.'); // NEW
        const envelope = decode(input.checkpoint); // NEW
        if (digest(canonical(envelope)) !== incoming.checkpointId) throw new Error('The checkpoint failed verification.'); // NEW
        const saved = verify(envelope, canvas.coordinatorPublicKey); await hydrate(saved.state.xml); // NEW
        if (projectVersion(inspectDiagram(genesis.payload.xml).store) !== (saved.state.ownerWorkspaceProtocol === 3 ? 3 : undefined))
            throw new Error('A checkpoint cannot change project ownership.');
        next = validateCurrentCheckpoint(saved, incoming, genesis.payload.hash, canvas); completed++; report(); // CHANGE
    } // NEW
    const apply = async (raw, sequence) => { // NEW
        const started = performance.now(); // NEW
        const envelope = decode(raw), decision = verify(envelope, canvas.coordinatorPublicKey); // NEW
        if (decision.kind !== 'commit' || decision.epoch !== next.epoch || decision.sequence !== sequence || decision.previous !== next.headHash || !Number.isFinite(decision.acceptedAt)) throw new Error('Missing or invalid accepted predecessor.'); // NEW
        const author = decision.proposal?.payload?.deviceId, key = author === canvas.coordinatorDeviceId ? canvas.coordinatorPublicKey : author === deviceId ? input.publicKey : canvas.members.find(member => member.deviceId === author)?.publicKey || canvas.retiredMembers?.find(member => member.deviceId === author && member.epoch === next.epoch && member.acceptedThrough >= sequence)?.publicKey; // CHANGE
        const signedProposal = verify(decision.proposal, key); await prepareProofInput(signedProposal, { canvas, previous: next }); if (signedProposal.kind === 'reconciliation' && signedProposal.source?.authority?.version === 2) await readProjectAuthority(signedProposal.source.authority, canvas); const proposal = signedProposal.kind === 'reconciliation' ? reconciliationProposal(signedProposal, canvas) : signedProposal; // CHANGE
        if (proposal.kind === 'community-command' && !verifyRecord(proposal.command, key)) throw new Error('Invalid original garden association signature.'); // CHANGE
        if (proposal.changes) await hydrate(applyChanges(next.xml, proposal.changes)); // NEW
        await prepareBackupPolicyEvidence(next, proposal); // NEW: selected evidence is verified before the pure reducer runs, including worker replay.
        const base = proposal.kind === 'journal-record' ? (proposal.journalRecord.intent?.payload?.scope?.domain === 'events' ? applyEventsRecord(next, proposal.journalRecord, canvas) : applyJournalRecord(next, proposal.journalRecord, projectJournalScope(canvas), projectJournalManagers(next, canvas))) : proposal.kind === 'inventory-maintenance' ? applyInventoryMaintenance(next, { ...proposal, at: decision.acceptedAt }, canvas, proposal.ownerInventoryProtocol !== 1) : proposal.kind === 'member-message-record' ? applyMemberMessageRecord(next, proposal.memberMessage, memberProjectGroup(canvas), memberPrincipals(next, canvas, 'project'), decision.acceptedAt) : proposal.kind === 'exchange-record' ? applyExchangeRecord(next, proposal, canvas) : proposal.kind === 'project-departure' ? applyProjectDeparture(next, { ...proposal, at: decision.acceptedAt }, canvas) : proposal.kind === 'community-access' ? applyCommunityAccess(next, { ...proposal, at: decision.acceptedAt }, canvas) : proposal.kind === 'backup-policy' ? applyBackupPolicy(next, { ...proposal, at: decision.acceptedAt }, canvas) : proposal.kind === 'coordination-command' ? applyCoordinationCommand(next, { ...proposal, at: decision.acceptedAt }, canvas) : applyCurrentEvent(next, { ...proposal, at: decision.acceptedAt, authoredAt: proposal.at }, canvas, proposal.ownerInventoryProtocol !== 1); // CHANGE: course/event roots have their own deterministic replay.
        const changed = directoryMembershipTransition(next, applyWorkspaceEffects(next, base, proposal, decision.workspaceEffects, canvas, decision.acceptedAt), decision.acceptedAt, 'project', decision.memberDirectoryProtocol); // CHANGE: replay attested membership dates alongside the accepted effects.
        if (digest(changed.xml) !== decision.contentHash) throw new Error('Accepted content hash mismatch.'); // NEW
        next = { ...changed, sequence, headHash: digest(canonical(envelope)) }; // NEW
        onProgress({ phase: 'verification-commit', sequence, durationMs: performance.now() - started }); completed++; report(); // CHANGE
        return envelope; // NEW
    }; // NEW
    for (const raw of input.commits) await apply(raw, next.sequence + 1); // NEW
    if (next.sequence !== incoming.sequence || next.headHash !== incoming.hash) throw new Error('Accepted head hash mismatch.'); // NEW
    const orphan = input.orphan ? await apply(input.orphan, next.sequence + 1) : null; // NEW
    return { state: next, orphan }; // NEW
} // NEW

/** Keep document reuse local to one evidence bundle; never cache authority across operations. */ // NEW
export function verifyCurrentEvidence(input, loadReference = async () => undefined, onProgress = () => {}, { loadProof, describeProof, proofVerification } = {}) { // CHANGE
    const references = new Map(), operation = () => withReferenceResolver(hash => references.get(hash), () => withDiagramInspectionCache(() => verifyEvidence(input, loadReference, onProgress, references))); // NEW
    if (!loadProof) return operation(); // NEW
    const proofs = createProofRepository({ directory: 'worker-proofs', scope: { kind: 'project', id: input.canvas.shareId }, loadBytes: loadProof, describeRef: describeProof, verification: proofVerification, authorizeOrigin: async ({ ref, purpose }) => purpose === 'read' && ['community', 'project'].includes(ref.scope.kind) }); // CHANGE
    return proofs.run(operation); // NEW
} // NEW

/** Signed checkpoint plus a bounded tail is the restart boundary; archives are write-only here. */ // NEW
export function createCurrentStateStore({ canvas, deviceId, keys, profile, writeAtomic, writeImmutable, references, proofs: suppliedProofs, capabilities = SYNC_PROTOCOL.capabilities, validateRemote = async () => {}, prepareWorkspaceEffects = async () => undefined, beforeAccept = () => {}, acceptMembership, beforeCoordinatorReady, onPublish = async () => {}, now = Date.now, onTiming = () => {} }) { // CHANGE: proof storage participates in the existing serialized decision owner.
    if (typeof profile !== 'string' || !profile) throw new Error('Private coordinator storage is required.'); // NEW
    const CURRENT_PROTOCOL = canvas.protocolVersion || SYNC_PROTOCOL.garden; if (!SYNC_PROTOCOL.supportedGardens.includes(CURRENT_PROTOCOL)) throw new Error('Unsupported garden storage protocol. Only protocol 6 is supported.'); // CHANGE: one engine, scoped wire codecs.
    const directory = path.join(canvas.folderPath, '.trellis', 'collaboration-v' + CURRENT_PROTOCOL); // CHANGE
    const proofs = suppliedProofs || createProofRepository({ directory: path.join(canvas.folderPath, '.trellis', 'proofs'), scope: { kind: 'project', id: canvas.shareId }, writeImmutable, onPublish: async filenames => { for (const filename of filenames) unpublishedFiles.add(filename); }, verification: createProofVerificationCache({ directory: path.join(profile, 'proof-verification', 'project', canvas.shareId), keys, writeAtomic, assertActive: () => assertActive(activeGeneration) }), authorizeOrigin: async ({ ref, purpose }) => purpose === 'read' && ['community', 'project'].includes(ref.scope.kind) || purpose === 'retain' && ref.scope.kind === 'community' && state?.community?.binding?.communityId === ref.scope.id }); // CHANGE
    let state = null, head = null, checkpointDue = false, needsRecovery = false, queue = Promise.resolve(); // CHANGE
    const receiptIndex = createProofDirectory(proofs.own); let receiptRoot = null; // NEW: request identity survives succession without scanning predecessor epochs.
    let acceptedTailBytes = 0, checkpointBase = -1, checkpointTask = null, verificationGeneration = 0, activeGeneration = 0, controller = new AbortController(); // CHANGE
    const assertActive = generation => { if (generation !== verificationGeneration || controller.signal.aborted) throw Object.assign(new Error('Garden verification was canceled. Files were preserved.'), { code: 'ABORT_ERR' }); }; // NEW
    function cancelVerification() { controller.abort(); verificationGeneration++; controller = new AbortController(); } // NEW: obsolete workers cannot publish or advance the accepted position.
    const serialized = operation => { const generation = verificationGeneration; const next = queue.then(() => { assertActive(generation); activeGeneration = generation; return proofs.run(() => references ? references.run(operation) : operation()); }); queue = next.catch(() => {}); return next; }; // CHANGE: proof/reference authority belongs to this project across asynchronous validation.
    const publicKey = (id, acceptedPosition) => id === deviceId ? keys.publicKey : id === canvas.coordinatorDeviceId ? canvas.coordinatorPublicKey : canvas.members.find(member => member.deviceId === id)?.publicKey || (acceptedPosition && (canvas.coordinatorHistory?.find(member => member.deviceId === id && member.epoch === acceptedPosition.epoch && member.sequence >= acceptedPosition.sequence)?.publicKey || canvas.retiredMembers?.find(member => member.deviceId === id && member.epoch === acceptedPosition.epoch && member.acceptedThrough >= acceptedPosition.sequence)?.publicKey)); // CHANGE: device-only coordinator relays retain epoch-scoped verification without personal editing rights.
    const coordinatorHead = (id, epoch) => epoch && epoch !== 'initial-' + id ? path.join(directory, 'heads', safeId(epoch), safeId(id) + '.json') : path.join(directory, 'heads', safeId(id) + '.json'); // CHANGE: the genesis head has one fixed owner; every subsequent epoch has its own namespace.
    const headFile = () => coordinatorHead(canvas.coordinatorDeviceId, canvas.coordinatorEpoch); // CHANGE
    const recordFile = (epoch, sequence) => path.join(directory, 'epochs', safeId(epoch), String(sequence).padStart(12, '0') + '.json'); // NEW
    const receiptFile = (id, epoch) => path.join(directory, 'receipts', safeId(epoch), safeId(id) + '.json'); // CHANGE: sibling branches cannot publish competing receipts into the same immutable file.
    const pendingFile = id => path.join(profile, 'pending-proposals', safeId(canvas.shareId), safeId(id) + '.json'); // NEW: private signed pending intent survives a crash before durable acceptance.
    const positionFile = path.join(profile, 'accepted-positions', safeId(canvas.shareId), safeId(deviceId) + '.json'); let positionLoaded = false, position = null; // NEW
    const requestHash = proposal => digest(canonical(Object.fromEntries(Object.entries(proposal).filter(([key]) => !['at', 'sessionId', 'ownerInventoryProtocol'].includes(key))))); // CHANGE: reopening a local window may change its generated session/clock; the full signed payload and original session remain immutable in pending intent and receipts.
    const scope = payload => payload?.schema === CURRENT_PROTOCOL && payload.shareId === canvas.shareId && payload.diagramId === canvas.diagramId; // NEW
    const peers = createPeerSubmissions({ canvas, deviceId, keys, profile, writeAtomic, writeImmutable, onPublish, assertActive: () => assertActive(activeGeneration), resolveHistoricalOutcome }); // CHANGE
    const adoptionFile = path.join(profile, 'coordinator-positions', safeId(canvas.shareId), safeId(deviceId) + '.json'); let adoptionLoaded = false, adoption = null; // NEW
    const handoffFile = path.join(profile, 'coordinator-handoffs', safeId(canvas.shareId), safeId(deviceId) + '.json'); let handoffLoaded = false, handoffIntent = null; // NEW
    /** Restore only this device's signed, previously verified transition; shared files cannot change its trust anchor. */ // NEW
    async function restoreCoordinator() { // NEW
        if (adoptionLoaded) return; // NEW
        const envelope = await readJson(adoptionFile, LIMITS.record).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
        if (envelope) { // NEW
            const saved = verify(envelope, keys.publicKey); // NEW
            if (saved.kind !== 'coordinator-position' || saved.deviceId !== deviceId || !saved.coordinator || typeof saved.coordinator.coordinatorPublicKey !== 'string' || !/^epoch-[a-f0-9]{64}$/.test(saved.coordinator.coordinatorEpoch)) throw new Error('Invalid private coordinator position.'); // NEW
            adoption = saved; Object.assign(canvas, saved.coordinator); // NEW
            if (CURRENT_PROTOCOL >= 6) receiptRoot = saved.receiptRoot || null; // NEW
            if (saved.peerCursors) await peers.inheritCursors(saved.peerCursors); // NEW: successor restart retains the checkpoint-covered submission floor.
            if (saved.pendingState && canvas.coordinatorDeviceId === deviceId) { // NEW: complete a locally attested handoff interrupted before successor head publication.
                const existing = await readJson(headFile(), LIMITS.metadata).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
                if (!existing) { // NEW
                    if (saved.pendingState.epoch !== canvas.coordinatorEpoch || saved.pendingState.sequence !== saved.parent.sequence) throw new Error('Invalid pending coordinator checkpoint.'); // NEW
                    state = saved.pendingState; head = { deviceId, epoch: state.epoch, sequence: state.sequence, hash: state.headHash }; // NEW
                    await checkpoint(false); state = null; head = null; // NEW
                } else if (!verifyRecord(existing, keys.publicKey) || existing.payload.epoch !== canvas.coordinatorEpoch || existing.payload.sequence < saved.parent.sequence) throw new Error('The successor head regressed or diverged.'); // NEW
            } // NEW
        } // NEW
        adoptionLoaded = true; // NEW
    } // NEW
    function verify(envelope, key) { // NEW
        if (!scope(envelope?.payload) || !verifyRecord(envelope, key)) throw new Error('Invalid protocol 6 scope or signature.'); // CHANGE
        return envelope.payload; // NEW
    } // NEW
    /** A private signed high-water mark prevents rollback across process restarts. */ // NEW
    async function checkPosition(incoming) { // NEW
        if (!positionLoaded) { // NEW
            const envelope = await readJson(positionFile, LIMITS.metadata).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
            if (envelope) { const saved = verify(envelope, keys.publicKey); if (saved.kind !== 'verified-position' || saved.deviceId !== deviceId || !Number.isSafeInteger(saved.sequence) || saved.sequence < 0 || typeof saved.hash !== 'string' || !/^[a-f0-9]{64}$/.test(saved.hash)) throw new Error('Invalid private accepted position.'); position = saved; } // NEW
            positionLoaded = true; // NEW
        } // NEW
        if (position && position.epoch !== incoming.epoch && adoption?.parent.epoch === position.epoch && adoption.coordinator.coordinatorEpoch === incoming.epoch && position.sequence <= adoption.parent.sequence && (position.sequence !== adoption.parent.sequence || position.hash === adoption.parent.hash) && incoming.sequence >= adoption.parent.sequence) return; // NEW: an independently verified transition may advance the private epoch without weakening its predecessor floor.
        if (position && adoption?.reconciliationFrom && canonical({ epoch: position.epoch, sequence: position.sequence, hash: position.hash }) === canonical(adoption.reconciliationFrom) && adoption.coordinator.coordinatorEpoch === incoming.epoch && incoming.sequence >= adoption.parent.sequence) return; // CHANGE: explicit reconciliation preserves the old exact private floor before selecting a verified competing branch.
        if (position && (position.epoch !== incoming.epoch || incoming.sequence < position.sequence || incoming.sequence === position.sequence && incoming.hash !== position.hash)) throw new Error('Coordinator head regressed or diverged from the private accepted position.'); // NEW
    } // NEW
    async function rememberPosition(value) { // NEW
        assertActive(activeGeneration); // NEW
        if (position?.epoch === value.epoch && position.sequence === value.sequence && position.hash === value.headHash) return; // NEW
        const next = { schema: CURRENT_PROTOCOL, shareId: canvas.shareId, diagramId: canvas.diagramId, kind: 'verified-position', deviceId, epoch: value.epoch, sequence: value.sequence, hash: value.headHash }; // NEW
        await writeAtomic(positionFile, JSON.stringify(signRecord(next, keys.privateKey))); position = next; positionLoaded = true; // NEW
    } // NEW
    const unpublishedFiles = new Set(); // CHANGE: exact durable paths accumulated since the last head publication.
    async function immutable(filename, envelope) { // NEW
        assertActive(activeGeneration); // NEW
        try { await writeImmutable(filename, envelope); } catch (error) { // NEW
            if (error.code !== 'EEXIST' || canonical(await readJson(filename, LIMITS.record)) !== canonical(envelope)) throw error; // NEW
        } // NEW
        assertActive(activeGeneration); unpublishedFiles.add(filename); // CHANGE: retain exact paths for retryable transport announcement.
    } // NEW
    async function publishHead(next, acceptedState = state) { // CHANGE
        assertActive(activeGeneration); // NEW
        const authority = projectAuthority(canvas, acceptedState, next.checkpointId, deviceId, keys.privateKey), authorityId = digest(canonical(authority)); // CHANGE
        if (CURRENT_PROTOCOL >= 6) { const proof = await storeProjectAuthority(proofs, authority, canvas.coordinatorAncestryRef || null); next = { ...next, authorityProofRef: proof.ref, receiptRoot }; delete next.authorityId; } // NEW
        else { await immutable(path.join(directory, 'authority', authorityId + '.json'), authority); next = { ...next, authorityId }; } // CHANGE
        await writeAtomic(headFile(), JSON.stringify(signRecord({ schema: CURRENT_PROTOCOL, shareId: canvas.shareId, diagramId: canvas.diagramId, ...next }, keys.privateKey))); // NEW
        assertActive(activeGeneration); // NEW
        head = next; const files = [...unpublishedFiles, headFile()]; await onPublish(files); for (const filename of files) unpublishedFiles.delete(filename); // CHANGE: transport scans never enumerate covered archives.
    } // NEW
    /** A receipt is recoverable from its exact durable decision before acknowledgement. */ // NEW
    async function recordReceipt(envelope) { // NEW
        const decision = envelope.payload, proposal = decision.proposal; // NEW
        const payload = { schema: CURRENT_PROTOCOL, shareId: canvas.shareId, diagramId: canvas.diagramId, kind: 'receipt', deviceId, id: proposal.payload.id, requestHash: requestHash(proposal.payload), payloadHash: digest(canonical(proposal.payload)), epoch: decision.epoch, sequence: decision.sequence, acceptedAt: decision.acceptedAt, commitHash: digest(canonical(envelope)), proposal, result: { accepted: true } }; // CHANGE
        const receipt = signRecord(payload, keys.privateKey); // NEW
        if (CURRENT_PROTOCOL >= 6) { // NEW
            const receiptRef = await proofs.putRecord(receipt, proofInputReferences(proposal), { kind: 'history' }), proposalPublicKey = publicKey(proposal.payload.deviceId, payload); // NEW
            const leaf = await proofs.putRecord({ receiptRef, publicKey: keys.publicKey, proposalPublicKey }, [receiptRef]); receiptRoot = (await receiptIndex.prepare(receiptRoot, payload.id, leaf)).root; // CHANGE
        } else await immutable(receiptFile(payload.id, payload.epoch), receipt); // CHANGE
    } // NEW
    /** Resolve one accepted proposal without reading its historical decision or replaying it. */ // NEW
    async function receipt(id) { // NEW
        if (!state || needsRecovery) await read(); // NEW
        if (CURRENT_PROTOCOL >= 6) { // NEW
            const found = await receiptIndex.lookup(receiptRoot, safeId(id)); if (!found.ref) return null; // NEW
            const leaf = (await proofs.readRecord(found.ref)).value, envelope = (await proofs.readRecord(leaf.receiptRef)).value, value = verify(envelope, leaf.publicKey), proposal = value.proposal?.payload; // NEW
            if (value.kind !== 'receipt' || value.id !== id || !Number.isSafeInteger(value.sequence) || value.sequence < 1 || value.sequence > state.sequence || !scope(proposal) || proposal.id !== id || value.requestHash !== requestHash(proposal) || value.payloadHash !== digest(canonical(proposal)) || !verifyRecord(value.proposal, leaf.proposalPublicKey)) throw new Error('Invalid indexed proposal receipt.'); return value; // NEW
        } // NEW
        let envelope = null; // CHANGE
        for (const epoch of [state.epoch, ...(canvas.coordinatorHistory || []).map(item => item.epoch).reverse()]) { // CHANGE: consult only exact IDs on the verified authoritative lineage.
            envelope = await readJson(receiptFile(id, epoch), LIMITS.record).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // CHANGE
            if (envelope) { if (envelope.payload?.epoch !== epoch) throw new Error('Proposal receipt epoch mismatch.'); break; } // CHANGE
        } // CHANGE
        if (!envelope) return null; // NEW
        const receiptSigner = envelope?.payload?.deviceId === canvas.coordinatorDeviceId ? canvas.coordinatorPublicKey : canvas.coordinatorHistory?.find(item => item.deviceId === envelope?.payload?.deviceId && item.epoch === envelope.payload.epoch)?.publicKey; // NEW
        const value = verify(envelope, receiptSigner), proposal = value.proposal?.payload; // CHANGE: previously accepted exact-ID receipts survive an authorized coordinator transition.
        if (deviceId !== canvas.coordinatorDeviceId && value.epoch === state.epoch && Number.isSafeInteger(value.sequence) && value.sequence > state.sequence) return null; // NEW: Syncthing can deliver a signed receipt before its accepted head and bounded tail.
        if (value.kind !== 'receipt' || value.id !== id || !receiptSigner || value.epoch !== state.epoch && !canvas.coordinatorHistory?.some(item => item.deviceId === value.deviceId && item.epoch === value.epoch && item.sequence >= value.sequence) || !Number.isSafeInteger(value.sequence) || value.sequence < 1 || value.sequence > state.sequence || !scope(proposal) || proposal.id !== id || value.requestHash !== requestHash(proposal) || value.payloadHash !== digest(canonical(proposal)) || !verifyRecord(value.proposal, publicKey(proposal.deviceId, value))) throw new Error('Invalid proposal receipt.'); // CHANGE
        return value; // NEW
    } // NEW
    /** Reuse the exact original author signature when an unaccepted save is retried. */ // NEW
    async function prepareProposal(request) { // NEW
        if (!['save', 'change-review', 'membership', 'community-command', 'reconciliation', 'project-departure', 'community-access', 'backup-policy', 'inventory-command', 'inventory-maintenance', 'exchange-record', 'member-message-record', 'journal-record', 'field-transaction', 'exchange-submission', 'workspace-command', 'workspace-maintenance'].includes(request.kind)) return signRecord(request, keys.privateKey); // CHANGE: durable logical commands retain their original signatures across retries and crashes.
        const pending = await readJson(pendingFile(request.id), LIMITS.record).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
        if (pending) { // NEW
            const previous = verify(pending, keys.publicKey); // NEW
            const comparable = request.kind === 'membership' ? { ...request, version: previous.version } : request; // NEW: an identical retry keeps its original membership base after that request changes the roster.
            if (requestHash(previous) !== requestHash(comparable)) throw new Error('Proposal ID was reused with different contents (' + request.kind + ': ' + request.id + ').'); // CHANGE: the logical operation identifies a durable retry collision without exposing its private content.
            return pending; // NEW
        } // NEW
        const proposal = signRecord(request, keys.privateKey); // NEW
        await immutable(pendingFile(request.id), proposal); return proposal; // NEW
    } // NEW
    /** Internal callers retry the exact already-signed intent, including randomized ciphertext. */ // NEW
    async function pendingProposal(id) { // NEW
        const record = await readJson(pendingFile(id), LIMITS.record).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
        if (!record) return null; const p = verify(record, keys.publicKey); // NEW
        if (p.id !== id || p.deviceId !== deviceId) throw new Error('Invalid pending proposal identity.'); // NEW
        return record; // NEW
    } // NEW
    /** Validate time-sensitive rules at the coordinator's accepted time, retaining signed author attribution. */ // NEW
    async function applyDecision(previous, proposal, acceptedAt) { // CHANGE
        await prepareProofInput(proposal, { repository: proofs, canvas, previous }); // NEW
        if (proposal.kind === 'reconciliation' && proposal.source?.authority?.version === 2) await readProjectAuthority(proposal.source.authority, canvas, { repository: proofs }); // NEW
        await prepareBackupPolicyEvidence(previous, proposal, proofs); // NEW
        if (!Number.isFinite(acceptedAt)) throw new Error('Invalid coordinator acceptance time.'); // NEW
        if (proposal.kind === 'journal-record') return proposal.journalRecord.intent?.payload?.scope?.domain === 'events' ? applyEventsRecord(previous, proposal.journalRecord, canvas) : applyJournalRecord(previous, proposal.journalRecord, projectJournalScope(canvas), projectJournalManagers(previous, canvas)); // CHANGE
        if (proposal.kind === 'member-message-record') return applyMemberMessageRecord(previous, proposal.memberMessage, memberProjectGroup(canvas), memberPrincipals(previous, canvas, 'project'), acceptedAt); // NEW
        if (previous.ownerWorkspaceProtocol >= 2 && proposal.kind === 'inventory-maintenance') throw new Error('Use private owner-workspace maintenance.'); // CHANGE
        if (proposal.kind === 'inventory-maintenance') return applyInventoryMaintenance(previous, { ...proposal, at: acceptedAt }, canvas); // NEW
        if (proposal.kind === 'exchange-record') return applyExchangeRecord(previous, proposal, canvas); // NEW
        if (proposal.kind === 'project-departure') return applyProjectDeparture(previous, { ...proposal, at: acceptedAt }, canvas); // CHANGE
        if (proposal.kind === 'community-access') return applyCommunityAccess(previous, { ...proposal, at: acceptedAt }, canvas); // CHANGE
        if (proposal.kind === 'backup-policy') return applyBackupPolicy(previous, { ...proposal, at: acceptedAt }, canvas);
        if (proposal.kind === 'coordination-command') return applyCoordinationCommand(previous, { ...proposal, at: acceptedAt }, canvas); // NEW // CHANGE
        const effective = proposal.kind === 'reconciliation' ? reconciliationProposal(proposal, canvas) : proposal; // CHANGE
        const changed = applyCurrentEvent(previous, { ...effective, at: acceptedAt, authoredAt: effective.authoredAt ?? effective.at }, canvas); // CHANGE
        if (previous.ownerWorkspaceProtocol >= 2 && changed.xml !== previous.xml) validateOwnerBindings(previous, changed); // CHANGE: current edits and reconciliations preserve owner identities without changing historical replay.
        return changed; // CHANGE
    } // NEW
    /** A synchronous definitive rejection keeps an immutable outcome outside the active proposal queue. */ // CHANGE
    async function rejectSeedRequest(id, error) { // CHANGE
        if (await receipt(id)) return; // CHANGE
        const proposal = await pendingProposal(id); if (!proposal?.payload?.submission || proposal.payload.kind !== 'workspace-command') return; // CHANGE
        const outcome = signRecord({ schema: CURRENT_PROTOCOL, kind: 'rejected-seed-request', id, shareId: canvas.shareId, diagramId: canvas.diagramId, proposal, code: error.code, reason: error.message }, keys.privateKey); // CHANGE
        const filename = path.join(profile, 'seed-request-outcomes', canvas.shareId, safeId(id) + '.json'); // CHANGE
        await immutable(filename, outcome); await fs.rm(pendingFile(id), { force: true }); // CHANGE
    } // CHANGE
    async function rejectedSeedRequest(id) { // CHANGE
        const filename = path.join(profile, 'seed-request-outcomes', canvas.shareId, safeId(id) + '.json'); // CHANGE
        const record = await readJson(filename, LIMITS.record).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // CHANGE
        if (!record) return null; // CHANGE
        const value = verify(record, keys.publicKey); // CHANGE
        if (value.id !== id || value.shareId !== canvas.shareId || value.kind !== 'rejected-seed-request' || value.proposal?.payload?.id !== id || !verifyRecord(value.proposal, keys.publicKey)) throw new Error('Invalid exact rejected seed request.'); // CHANGE
        return value; // CHANGE
    } // CHANGE
    async function acknowledge(id) { // NEW
        const accepted = await receipt(id); // NEW
        if (!accepted) throw new Error('Cannot acknowledge an unaccepted proposal.'); // NEW
        await fs.rm(pendingFile(id), { force: true }); // NEW: failed acknowledgement remains directly retryable through the receipt.
    } // NEW
    async function checkpoint(refresh = true) { // CHANGE
        const started = performance.now(); // NEW
        if (canvas.coordinatorDeviceId !== deviceId) throw new Error('Only the approved coordinator may publish a checkpoint.'); // NEW
        if (refresh || !state) await read(); // CHANGE: a public checkpoint must cover the current accepted head, including decisions received since the last local operation.
        const peerCursors = capabilities.peerProposals ? await peers.cursorSnapshot() : undefined; // NEW
        const payload = { schema: CURRENT_PROTOCOL, shareId: canvas.shareId, diagramId: canvas.diagramId, kind: 'checkpoint', deviceId, state, members: canvas.members, membershipVersion: canvas.membershipVersion || 0, ...(peerCursors ? { peerCursors } : {}), ...(CURRENT_PROTOCOL >= 6 ? { receiptRoot } : {}) }; // CHANGE
        const envelope = signRecord(payload, keys.privateKey), checkpointId = digest(canonical(envelope)); // NEW
        await immutable(path.join(directory, 'checkpoints', checkpointId + '.json'), envelope); // NEW
        await publishHead({ ...head, checkpointId, checkpointSequence: state.sequence, ...(peerCursors ? { peerCursorHash: digest(canonical(peerCursors)) } : {}) }); // CHANGE
        checkpointDue = false; acceptedTailBytes = 0; checkpointBase = state.sequence; // CHANGE
        onTiming({ phase: 'checkpoint', durationMs: performance.now() - started, sequence: state.sequence, replayCount: 0, historicalRecordsRead: 0 }); // CHANGE
    } // NEW
    async function initialize(xml) { // NEW
        if (canvas.coordinatorDeviceId !== deviceId) throw new Error('Only the approved coordinator may create the project snapshot.'); // NEW
        const index = objects(xml); // CHANGE
        const genesis = signRecord({ schema: CURRENT_PROTOCOL, shareId: canvas.shareId, diagramId: canvas.diagramId, kind: 'genesis', deviceId, xml, hash: digest(xml) }, keys.privateKey); // NEW
        const existing = await readJson(path.join(directory, 'genesis.json'), LIMITS.record).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
        if (existing) { // NEW
            if (canonical(existing) !== canonical(genesis)) throw new Error('The project already has a different initial snapshot.'); // NEW
            return read(); // NEW: repeated setup must never reset an accepted position.
        } // NEW
        await immutable(path.join(directory, 'genesis.json'), genesis); // NEW
        const version = projectVersion(inspectDiagram(xml).store);
        state = { xml, ...(version ? { ownerWorkspaceProtocol: version } : {}), sequence: 0, epoch: 'initial-' + safeId(deviceId), headHash: digest(canonical(genesis)), snapshotHash: digest(xml), attribution: {}, objectVersions: Object.fromEntries([...index].map(([key, object]) => [key, { version: 0, hash: object.hash }])), holds: [], presence: [], reservations: [] }; // CHANGE
        head = { deviceId, epoch: state.epoch, sequence: 0, hash: state.headHash }; // NEW
        await checkpoint(false); // CHANGE: initialization has not published its first head yet.
        await rememberPosition(state); // NEW
        return currentSnapshot(state, now()); // NEW
    } // NEW
    /** Coalesce soft-budget snapshots; an accepted save is never reported failed by later maintenance. */ // CHANGE
    function scheduleCheckpoint() { // CHANGE
        if (checkpointTask || acceptedTailBytes < CHECKPOINT_BYTES || canvas.coordinatorDeviceId !== deviceId) return; // CHANGE
        const generation = verificationGeneration; // CHANGE
        checkpointTask = new Promise(resolve => setImmediate(resolve)).then(() => serialized(async () => { // CHANGE
            assertActive(generation); if (acceptedTailBytes >= CHECKPOINT_BYTES && !canvas.localRemoved && !canvas.projectRetired && !canvas.projectFenced && !canvas.revoked) await checkpoint(); // CHANGE
        })).catch(error => { onTiming({ phase: 'checkpoint-error', code: error.code || 'CHECKPOINT_FAILED', retryable: true }); }).finally(() => { checkpointTask = null; }); // CHANGE
    } // CHANGE
    /** Read small heads on the owner; all large evidence and domain replay are verified in a bounded worker. */ // CHANGE
    async function read(options = {}) { // CHANGE
        await restoreCoordinator(); // NEW
        const started = performance.now(), generation = verificationGeneration; let applied = 0, batch = 0; // CHANGE
        for (;;) { // CHANGE
            assertActive(generation); batch++; // CHANGE
            onTiming({ phase: 'verification-progress', batch, message: batch > 1 ? 'Checking additional changes…' : 'Checking current garden state…' }); // CHANGE
            const envelope = await readJson(headFile(), LIMITS.metadata), incoming = verify(envelope, canvas.coordinatorPublicKey); // CHANGE
            if (incoming.epoch !== (canvas.coordinatorEpoch || 'initial-' + safeId(canvas.coordinatorDeviceId))) throw new Error('The coordinator epoch has not been authorized.'); // CHANGE
            if (incoming.deviceId !== canvas.coordinatorDeviceId || !Number.isSafeInteger(incoming.sequence) || incoming.sequence < 0 || !Number.isSafeInteger(incoming.checkpointSequence) || incoming.checkpointSequence < 0 || incoming.checkpointSequence > incoming.sequence || incoming.sequence - incoming.checkpointSequence > CHECKPOINT_INTERVAL || !/^[a-f0-9]{64}$/.test(incoming.checkpointId)) throw new Error('Invalid current-state head.'); // CHANGE
            await checkPosition(incoming); assertActive(generation); // CHANGE
            if (CURRENT_PROTOCOL >= 6) { // NEW
                const verified = await verifyAuthorityHead(incoming, canvas.coordinatorAncestryRef), authority = verified.authority; // NEW
                const ahead = authority.membershipVersion < (canvas.membershipVersion || 0); // NEW
                if (ahead) { // NEW
                    if (canvas.coordinatorDeviceId !== deviceId) throw Object.assign(new Error('Waiting for the accepted head matching the received membership position.'), { code: 'PROOF_PENDING' }); // NEW
                    const publication = await readJson(path.join(canvas.folderPath, '.trellis', 'membership', String(canvas.membershipVersion).padStart(12, '0') + '.json'), LIMITS.record), published = publication.payload; // CHANGE
                    if (!verifyRecord(publication, canvas.coordinatorPublicKey) || published.shareId !== canvas.shareId || published.diagramId !== canvas.diagramId || published.coordinatorDeviceId !== canvas.coordinatorDeviceId) throw new Error('Invalid local membership scope or signature.'); // NEW // NEW
                    if (published.version !== canvas.membershipVersion || canonical(published.members) !== canonical(canvas.members) || canonical(published.retiredMembers || []) !== canonical(canvas.retiredMembers || [])) throw Object.assign(new Error('Local membership differs from its signed publication.'), { code: 'PROOF_CONTRADICTION' }); // NEW: only the existing local membership transaction may precede its next content head.
                } else { // NEW
                    if ((canvas.retiredMembers || []).filter(member => member.identityRevocation).some(fence => !authority.retiredMembers.some(member => canonical(member) === canonical(fence)))) throw Object.assign(new Error('Project head dropped an accepted device revocation.'), { code: 'PROOF_CONTRADICTION' }); // NEW
                    if (authority.membershipVersion === canvas.membershipVersion && canonical(authority.members) !== canonical(canvas.members)) throw Object.assign(new Error('Project authority contradicts the accepted membership roster.'), { code: 'PROOF_CONTRADICTION' }); // NEW
                    canvas.members = structuredClone(authority.members); canvas.retiredMembers = structuredClone(authority.retiredMembers); canvas.membershipVersion = authority.membershipVersion; // NEW
                } if (canvas.coordinatorAncestryRef === undefined) canvas.coordinatorAncestryRef = verified.ancestryRef; // NEW

            } // NEW
            if (CURRENT_PROTOCOL >= 6) receiptRoot = incoming.receiptRoot || null; // NEW
            if (state && (incoming.epoch !== state.epoch || incoming.sequence < state.sequence || incoming.sequence === state.sequence && incoming.hash !== state.headHash)) throw Object.assign(new Error('Coordinator head regressed or diverged: ' + canonical({ shareId: canvas.shareId, incoming: { epoch: incoming.epoch, sequence: incoming.sequence, hash: incoming.hash }, accepted: { epoch: state.epoch, sequence: state.sequence, hash: state.headHash } })), { code: 'PROOF_ROLLBACK' }); // CHANGE // CHANGE
            const cold = !state || incoming.checkpointSequence > state.sequence, first = cold ? incoming.checkpointSequence : state.sequence; // CHANGE
            const budget = { used: 0, maximum: LIMITS.replay }, raw = filename => readBounded(filename, LIMITS.record, 'utf8', budget); // CHANGE
            const genesis = cold ? await raw(path.join(directory, 'genesis.json')) : null; // CHANGE
            const checkpointEnvelope = cold ? await raw(path.join(directory, 'checkpoints', incoming.checkpointId + '.json')) : null; // CHANGE
            const commits = []; for (let sequence = first + 1; sequence <= incoming.sequence; sequence++) { assertActive(generation); commits.push(await raw(recordFile(incoming.epoch, sequence))); } // CHANGE
            const orphan = canvas.coordinatorDeviceId === deviceId && incoming.sequence - incoming.checkpointSequence < CHECKPOINT_INTERVAL ? await raw(recordFile(incoming.epoch, incoming.sequence + 1)).catch(error => { if (error.code === 'ENOENT') return null; throw error; }) : null; // CHANGE
            let result = { state, orphan: null }; // CHANGE
            if (cold || commits.length || orphan) { // CHANGE
                const publicCanvas = structuredClone({ protocolVersion: CURRENT_PROTOCOL, shareId: canvas.shareId, diagramId: canvas.diagramId, coordinatorDeviceId: canvas.coordinatorDeviceId, coordinatorPublicKey: canvas.coordinatorPublicKey, genesisCoordinatorPublicKey: canvas.genesisCoordinatorPublicKey, members: canvas.members, retiredMembers: canvas.retiredMembers, coordinatorHistory: canvas.coordinatorHistory }), authority = canonical(publicCanvas), startingState = state; // CHANGE
                result = await analyzeDocument('current-state', { canvas: publicCanvas, deviceId, publicKey: keys.publicKey, incoming, state: cold ? null : state, genesis, checkpoint: checkpointEnvelope, commits, orphan }, { signal: controller.signal, priority: options.priority, loadReference: hash => references?.readForVerification?.(hash), loadProof: ref => proofs.readBytes(ref), describeProof: (scope, kind, hash) => proofs.describe(scope, kind, hash), proofVerification: proofs.verification, onProgress: sample => onTiming({ ...sample, batch, ...(sample.phase === 'verification-progress' ? { message: batch > 1 ? 'Checking additional changes…' : 'Verifying garden…' } : {}) }) }); // CHANGE
                assertActive(generation); // CHANGE
                if (state !== startingState || authority !== canonical({ ...publicCanvas, protocolVersion: canvas.protocolVersion || SYNC_PROTOCOL.garden, shareId: canvas.shareId, diagramId: canvas.diagramId, coordinatorDeviceId: canvas.coordinatorDeviceId, coordinatorPublicKey: canvas.coordinatorPublicKey, genesisCoordinatorPublicKey: canvas.genesisCoordinatorPublicKey, members: canvas.members, retiredMembers: canvas.retiredMembers, coordinatorHistory: canvas.coordinatorHistory })) throw Object.assign(new Error('Garden authority changed during verification. Retry checking this garden.'), { code: 'STALE_VERIFICATION' }); // NEW
            } // CHANGE
            const observed = verify(await readJson(headFile(), LIMITS.metadata), canvas.coordinatorPublicKey); assertActive(generation); // CHANGE
            if (checkpointBase !== incoming.checkpointSequence) { // CHANGE
                acceptedTailBytes = 0; for (let sequence = incoming.checkpointSequence + 1; sequence <= first; sequence++) acceptedTailBytes += Buffer.byteLength(await raw(recordFile(incoming.epoch, sequence))); // CHANGE
                checkpointBase = incoming.checkpointSequence; // CHANGE
            } // CHANGE
            acceptedTailBytes += commits.reduce((total, text) => total + Buffer.byteLength(text), 0); // CHANGE
            assertActive(generation); state = result.state; applied += commits.length; head = incoming; // CHANGE
            if (observed.epoch !== incoming.epoch || observed.sequence !== incoming.sequence || observed.hash !== incoming.hash || observed.checkpointId !== incoming.checkpointId) { // CHANGE
                if (result.orphan) { state = null; checkpointBase = -1; acceptedTailBytes = 0; } // CHANGE
                continue; // CHANGE
            } // CHANGE
            if (result.orphan) { // CHANGE
                try { await recordReceipt(result.orphan); assertActive(generation); await publishHead({ ...head, sequence: state.sequence, hash: state.headHash }); } // CHANGE
                catch (error) { state = null; head = null; checkpointBase = -1; acceptedTailBytes = 0; needsRecovery = true; throw error; } // NEW: unpublished orphan state cannot poison the next signed-head read after a dependency failure.
                applied++; acceptedTailBytes += Buffer.byteLength(orphan); // CHANGE
            } // CHANGE
            checkpointDue = state.sequence - head.checkpointSequence >= CHECKPOINT_INTERVAL; // CHANGE
            await prepareProofInput((state.backupConsents || []).map(policy => policy.approval?.payload?.projectAuthority).filter(Boolean), { repository: proofs, canvas }); // NEW: bounded current approvals regain native handles after worker or disk serialization.
            await rememberPosition(state); canvas.backupConsents = cloneBackupConsents(state.backupConsents); canvas.coordinationState = structuredClone(state.coordination); assertActive(generation); needsRecovery = false; // CHANGE: orchestration consumes accepted backup policy only.
            onTiming({ phase: 'read', durationMs: performance.now() - started, replayCount: 0, historicalRecordsRead: 0, commitsApplied: applied, checkpointSequence: head.checkpointSequence, acceptedTailBytes }); // CHANGE
            scheduleCheckpoint(); return currentSnapshot(state, now()); // CHANGE
        } // CHANGE
    } // CHANGE
    async function assertAccepting(proposal) { // NEW
        await beforeAccept(proposal); // CHANGE: draining a planned handoff stops domain writes while checkpoint verification continues.
        if (canvas.backupOnly && canvas.backupDeclined) throw Object.assign(new Error('Backup consent was withdrawn. Coordination remains read-only until handoff completes.'), { code: 'COORDINATOR_UNAVAILABLE' }); // CHANGE
        if (!handoffLoaded) { const saved = await readJson(handoffFile, LIMITS.record).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); if (saved) handoffIntent = verify(saved, keys.publicKey); handoffLoaded = true; } // NEW
        if (canvas.coordinatorDeviceId === deviceId && handoffIntent?.parent?.epoch === state.epoch) throw Object.assign(new Error('Waiting for the successor to complete coordinator handoff. Work remains preserved.'), { code: 'COORDINATOR_HANDOFF_PENDING' }); // NEW: signing a planned transition fences further old-epoch acceptance, including after restart.
        if ((capabilities.handoff || capabilities.takeover) && !coordinatorCandidates(canvas, state.xml, state.backupConsents || [], state).some(candidate => candidate.deviceId === deviceId)) throw Object.assign(new Error('This device is no longer eligible to coordinate the project. Work remains preserved until a successor is available.'), { code: 'COORDINATOR_UNAVAILABLE' }); // CHANGE: eligibility also fences device and membership acceptance.
    } // NEW
    async function append(actor, kind, fields = {}) { // NEW
        if (!state || needsRecovery) await read(); // CHANGE
        if (canvas.coordinatorDeviceId !== deviceId && !capabilities.peerProposals) throw Object.assign(new Error('Waiting for the coordinator to accept this proposal.'), { code: 'COORDINATOR_REQUIRED' }); // CHANGE
        const request = { ...fields, ...(state.ownerWorkspaceProtocol === 3 ? { projectOwnership: 1 } : {}), schema: CURRENT_PROTOCOL, shareId: canvas.shareId, diagramId: canvas.diagramId, id: fields.id || makeId(), deviceId, userId: actor.userId, sessionId: actor.sessionId, kind, at: now(), ...(['save', 'edit', 'inventory-command', 'inventory-maintenance'].includes(kind) ? { ownerInventoryProtocol: 1 } : {}), ...(['save', 'edit'].includes(kind) ? { changeReviewProtocol: 1 } : {}) }; // CHANGE: authenticated new edits opt into evidence capture; historical edits remain unchanged.
        const accepted = await receipt(request.id); // CHANGE
        if (accepted) { // CHANGE
            if (accepted.requestHash !== requestHash(request)) throw new Error('Proposal ID was reused with different contents (' + request.kind + ': ' + request.id + ').'); // CHANGE
            return accepted.proposal.payload; // CHANGE: retries return the original acceptance time and position.
        } // NEW
        const proposal = await prepareProposal(request); actor.assertActive?.(); // CHANGE
        if (canvas.coordinatorDeviceId !== deviceId) return await submitPeer(proposal, actor); // NEW
        return await acceptProposal(proposal, actor); // NEW
    } // NEW
    /** One acceptance path preserves the original author signature for local and remote submissions. */ // NEW
    async function acceptProposal(proposal, actor = {}) { // NEW
        if (!state || needsRecovery) await read(); // NEW
        if (canvas.coordinatorDeviceId !== deviceId) throw new Error('Only the coordinator may accept a proposal.'); // NEW
        const accepted = await receipt(proposal.payload.id); // NEW
        if (accepted) { if (canonical(accepted.proposal) !== canonical(proposal)) throw new Error('Proposal ID was reused with different contents (' + proposal.payload.kind + ': ' + proposal.payload.id + ').'); return accepted.proposal.payload; } // CHANGE: exact replay is already accepted; peer delivery timing is recorded by the submitter.
        if (state.ownerWorkspaceProtocol === 3 && proposal.payload.projectOwnership !== 1)
            throw new Error('Update Trellis before modifying a project with shared ownership.');
        await assertAccepting(proposal.payload); // CHANGE: a planned handoff fences both local and remote acceptance.
        if (['save', 'edit'].includes(proposal.payload.kind) && proposal.payload.changeReviewProtocol !== 1) throw new Error('Update Trellis before submitting changes without review evidence.'); // NEW: peer authors cannot silently bypass new capture by omitting the extension.
        if (checkpointDue) await checkpoint(); // NEW
        const acceptedAt = now(); // NEW
        const validationStarted = performance.now(); // NEW
        if (references && proposal.payload.changes) await references.hydrate(applyChanges(state.xml, proposal.payload.changes)); // CHANGE
        actor.assertActive?.(); // NEW: a private proposal or dependency write cannot preserve an obsolete document/author context through acceptance.
        const base = await applyDecision(state, proposal.payload, acceptedAt), workspaceEffects = await prepareWorkspaceEffects(state, base, proposal.payload, acceptedAt); actor.assertActive?.(); // CHANGE
        const next = directoryMembershipTransition(state, applyWorkspaceEffects(state, base, proposal.payload, workspaceEffects, canvas, acceptedAt), acceptedAt, 'project', 1), sequence = state.sequence + 1; // CHANGE
        onTiming({ phase: 'validation', durationMs: performance.now() - validationStarted, kind: proposal.payload.kind, sequence }); // CHANGE
        const durableStarted = performance.now(); // NEW
        const envelope = signRecord({ schema: CURRENT_PROTOCOL, shareId: canvas.shareId, diagramId: canvas.diagramId, kind: 'commit', epoch: state.epoch, sequence, previous: state.headHash, acceptedAt, memberDirectoryProtocol: 1, proposal, ...(workspaceEffects === undefined ? {} : { workspaceEffects }), contentHash: digest(next.xml) }, keys.privateKey); // CHANGE
        needsRecovery = true; // NEW
        await immutable(recordFile(state.epoch, sequence), envelope); // NEW
        await recordReceipt(envelope); // NEW
        const updated = { ...next, sequence, headHash: digest(canonical(envelope)) }; // NEW
        await publishHead({ ...head, sequence, hash: updated.headHash }, updated); // CHANGE
        await rememberPosition(updated); // NEW
        state = updated; canvas.backupConsents = cloneBackupConsents(state.backupConsents); canvas.coordinationState = structuredClone(state.coordination); checkpointDue = sequence - head.checkpointSequence >= CHECKPOINT_INTERVAL; needsRecovery = false; // CHANGE
        acceptedTailBytes += Buffer.byteLength(JSON.stringify(envelope)); scheduleCheckpoint(); // NEW
        onTiming({ phase: 'acceptance', durationMs: performance.now() - durableStarted, sequence, replayCount: 0, historicalRecordsRead: 0 }); // CHANGE
        return proposal.payload; // NEW
    } // NEW
    /** Wait only for a bounded delivery interval; private intent survives timeout and process restart. */ // NEW
    async function submitPeer(proposal, actor) { // NEW
        const started = performance.now(), submission = await peers.enqueue(proposal), deadline = performance.now() + 30000; let observedOutcome = false; // CHANGE
        onTiming({ phase: 'peer published', proposalId: proposal.payload.id, durationMs: performance.now() - started }); // CHANGE // NEW
        while (performance.now() < deadline) { // NEW
            assertActive(activeGeneration); actor.assertActive?.(); // NEW
            const outcome = await peers.outcome(submission); // NEW
            if (outcome && !observedOutcome) { observedOutcome = true; onTiming({ phase: 'peer outcome', proposalId: proposal.payload.id, durationMs: performance.now() - started }); } // CHANGE
            if (outcome && outcome.status !== 'accepted') throw Object.assign(new Error(outcome.reason || 'The coordinator rejected this proposal.'), { code: outcome.code || 'PEER_REJECTED' }); // NEW
            let accepted; // CHANGE
            try { await read(); accepted = await receipt(proposal.payload.id); } // CHANGE
            catch (error) { if (!['ENOENT', 'PEER_DEPENDENCY_PENDING', 'PROOF_PENDING'].includes(error.code)) throw error; } // CHANGE: referenced authority and receipts may arrive after their signed head; retry the original submission within its existing deadline.
            if (accepted) { if (canonical(accepted.proposal) !== canonical(proposal)) throw new Error('Peer receipt does not match the submitted proposal.'); onTiming({ phase: 'peer accepted', proposalId: proposal.payload.id, durationMs: performance.now() - started }); return accepted.proposal.payload; } // CHANGE
            await new Promise(resolve => setTimeout(resolve, 100)); // NEW: real transport polling never changes domain or performance clocks.
        } // NEW
        throw Object.assign(new Error('Awaiting coordinator acceptance. The signed proposal and local draft remain preserved; retry uses the same request.'), { code: 'PEER_PENDING' }); // NEW
    } // NEW
    /** Read only new peer slots; reject domain failures durably, leaving dependencies and I/O retryable. */ // NEW
    async function submitMembership(actor, fields) { // NEW
        if (!capabilities.peerProposals) throw Object.assign(new Error('Peer membership delivery awaits qualification.'), { code: 'SYNC_CAPABILITY_UNAVAILABLE' }); // NEW
        await read(); const member = canvas.members.find(member => member.deviceId === deviceId); if (!member) throw new Error('This device is not an approved project member.'); // NEW
        const request = { ...fields, ...(state.ownerWorkspaceProtocol === 3 ? { projectOwnership: 1 } : {}), schema: CURRENT_PROTOCOL, shareId: canvas.shareId, diagramId: canvas.diagramId, id: fields.id || makeId(), kind: 'membership', deviceId, userId: member.userId, actorUserId: actor.userId, sessionId: actor.sessionId, at: now() }; // NEW
        const proposal = await prepareProposal(request); actor.assertActive?.(); const submission = await peers.enqueue(proposal); // NEW
        if (canvas.coordinatorDeviceId === deviceId) await processPeers(); // NEW
        return { requestId: request.id, status: (await peers.outcome(submission))?.status || 'pending' }; // NEW
    } // NEW
    /** Association intents use the same durable stream and accepted-state reducer as content. */ // CHANGE
    async function submitCommunityCommand(actor, command) { // CHANGE
        if (!capabilities.communities || !capabilities.peerProposals) throw Object.assign(new Error('Community delivery awaits collaboration qualification.'), { code: 'SYNC_CAPABILITY_UNAVAILABLE' }); // CHANGE
        await read(); const member = canvas.members.find(member => member.deviceId === deviceId); // CHANGE
        if (!member || member.userId !== actor.userId || command?.payload?.authorDeviceId !== deviceId || !verifyRecord(command, keys.publicKey)) throw new Error('Garden command author does not match this approved device.'); // CHANGE
        const proposal = await prepareProposal({ ...(state.ownerWorkspaceProtocol === 3 ? { projectOwnership: 1 } : {}), schema: CURRENT_PROTOCOL, shareId: canvas.shareId, diagramId: canvas.diagramId, id: command.payload.id, deviceId, userId: actor.userId, sessionId: actor.sessionId, at: now(), kind: 'community-command', command }); // CHANGE
        const submission = await peers.enqueue(proposal); if (canvas.coordinatorDeviceId === deviceId) await processPeers(); // CHANGE
        return { requestId: proposal.payload.id, status: (await peers.outcome(submission))?.status || 'pending' }; // CHANGE
    } // CHANGE
    async function processPeers() { // NEW
        if (!capabilities.peerProposals || canvas.coordinatorDeviceId !== deviceId) return []; // NEW
        await read(); // NEW
        if (head.peerCursorHash !== digest(canonical(await peers.cursorSnapshot()))) await checkpoint(false); // NEW: repair a prior cursor checkpoint failure before accepting another batch.
        const diagnostics = await peers.process(async proposal => { // CHANGE
            onTiming({ phase: 'peer received', proposalId: proposal.payload.id }); // CHANGE
            const member = canvas.members.find(member => member.deviceId === proposal.payload.deviceId); // NEW
            if (!member || member.userId !== proposal.payload.userId || !verifyRecord(proposal, member.publicKey)) throw new Error('The peer is no longer an approved author.'); // NEW
            if (proposal.payload.kind === 'membership') { // NEW
                if (state.ownerWorkspaceProtocol === 3 && proposal.payload.projectOwnership !== 1)
                    throw new Error('Update Trellis before modifying a project with shared ownership.');
                await assertAccepting(proposal.payload); if (!acceptMembership) return { status: 'rejected', code: 'UNSUPPORTED_MEMBERSHIP', reason: 'Membership requests are unavailable.' }; // NEW
                await checkpoint(false); return acceptMembership(proposal, currentSnapshot(state, now())); // NEW: current permissions, accepted position and cursor publication share the serialized state owner.
            } // NEW
            const prior = await receipt(proposal.payload.id); // NEW
            if (prior) { if (canonical(prior.proposal) !== canonical(proposal)) return { status: 'rejected', code: 'PROPOSAL_ID_COLLISION', reason: 'Proposal ID was reused with different contents.' }; return { status: 'accepted' }; } // NEW
            try { // NEW: validate before writing; a storage exception must never become a final rejection.
                if (proposal.payload.kind === 'backup-policy' && (proposal.payload.backup?.approval?.payload?.deviceId !== member.deviceId || !proposal.payload.backup.approval.payload.bindingGeneration || proposal.payload.backup.acceptance !== null)) throw new Error('Only the administrator’s association-bound backup approval can be submitted by a peer.'); // CHANGE
                if (proposal.payload.kind === 'community-command' && !verifyRecord(proposal.payload.command, member.publicKey)) throw new Error('Invalid original garden association signature.'); // CHANGE
                if (references && proposal.payload.changes) { // NEW
                    const proposed = applyChanges(state.xml, proposal.payload.changes), before = await references.hydrate(state.xml), after = await references.hydrate(proposed); // CHANGE
                    const unavailable = new Set([...Object.keys(before.unavailable), ...Object.keys(after.unavailable)]); // NEW
                    if (unavailable.size) { // NEW
                        const indexes = [objects(state.xml), objects(proposed)]; // NEW
                        for (const change of proposal.payload.changes) { // NEW
                            let missing = change.key === '*'; // NEW
                            for (const index of indexes) for (let cell = index.get(change.key); cell; cell = index.get(JSON.stringify([cell.pageId, cell.parent]))) if (unavailable.has(cell.id)) missing = true; // NEW
                            if (missing) throw Object.assign(new Error('Waiting for reference definitions before validating this garden proposal.'), { code: 'PEER_DEPENDENCY_PENDING' }); // NEW
                        } // NEW
                    } // NEW
                } // NEW
                await validateRemote(proposal.payload, currentSnapshot(state, now())); // NEW
                await applyDecision(state, proposal.payload, now()); // CHANGE
            } catch (error) { // NEW
                if (['PROOF_PENDING', 'PROOF_POSITION_CHANGED', 'PEER_DEPENDENCY_PENDING', 'EXCHANGE_ARCHIVE_PENDING', 'EXCHANGE_KEYS_UNAVAILABLE', 'EDITING_BUSY', 'ENOENT', 'EIO', 'ENOSPC', 'ABORT_ERR'].includes(error.code)) throw error; // CHANGE: accepted archive and key dependencies remain pending without burning the immutable proposal ID.
                const conflict = /changed while|predecessor|base mismatch/i.test(error.message); // NEW
                return { status: conflict ? 'conflict' : 'rejected', code: conflict ? 'CONFLICT' : 'PEER_REJECTED', reason: error.message }; // NEW
            } // NEW
            try { await acceptProposal(proposal); return { status: 'accepted' }; } // CHANGE
            catch (error) { // CHANGE
                if (needsRecovery || !['OWNER_WORKSPACE_REJECTED', 'OWNER_WORKSPACE_CONFLICT', 'EXCHANGE_WANTED_CAPACITY', 'EXCHANGE_COMMAND_REJECTED'].includes(error.code)) throw error; // CHANGE: an uncertain durable write never becomes a rejection.
                const conflict = error.code === 'OWNER_WORKSPACE_CONFLICT'; return { status: conflict ? 'conflict' : 'rejected', code: conflict ? 'CONFLICT' : error.code === 'EXCHANGE_WANTED_CAPACITY' ? error.code : 'PEER_REJECTED', reason: conflict ? 'The owner workspace changed. Keep the draft and reconcile the current account.' : 'The private owner command was rejected. Keep your draft and review the current workspace.' }; // CHANGE: public peer bookkeeping must not disclose private stock or plan details.
            } // CHANGE
        }, { includeLocal: true }); // CHANGE: locally initiated membership commands use the same stream, authorization and restart mechanics.
        if (head.peerCursorHash !== digest(canonical(await peers.cursorSnapshot()))) await checkpoint(false); // NEW: even rejection-only streams receive a bounded handoff checkpoint.
        for (const diagnostic of diagnostics) onTiming({ phase: 'peer deferred', code: diagnostic.code }); // CHANGE: bounded metadata identifies retryable delivery and editing failures.
        return diagnostics; // NEW
    } // NEW
    let outcomeFloor = null; // NEW: one verified checkpoint cursor set, never an ancestry snapshot.
    /** Recover an old terminal result through accepted succession without expanding ancestry or replaying peer slots. */ // NEW
    async function resolveHistoricalOutcome(submission) { // NEW
        if (!state) await read(); const ancestryRef = canvas.coordinatorAncestryRef; if (!ancestryRef) return null; // NEW
        const budget = proofBudget({ signal: controller.signal }); // NEW
        if (!outcomeFloor || outcomeFloor.checkpointId !== head.checkpointId) { // NEW
            const checkpoint = await readJson(path.join(directory, 'checkpoints', head.checkpointId + '.json'), LIMITS.record, budget); // NEW
            if (digest(canonical(checkpoint)) !== head.checkpointId || !verifyRecord(checkpoint, canvas.coordinatorPublicKey) || checkpoint.payload.state.epoch !== state.epoch) throw proofError('INVALID_PROOF', 'Historical outcome cursor checkpoint failed verification.'); // NEW
            outcomeFloor = { checkpointId: head.checkpointId, cursors: checkpoint.payload.peerCursors || [] }; // NEW
        } // NEW
        if (submission.sequence > (outcomeFloor.cursors.find(cursor => cursor.authorDeviceId === deviceId)?.sequence || 0)) return null; // NEW: new requests never traverse retained history.
        const key = { kind: 'project-peer-outcome', scope: proofs.scope, ancestryRef, authorDeviceId: deviceId, sequence: submission.sequence, proposalHash: digest(canonical(submission.proposal)) }, descriptor = (await proofs.readRecord(ancestryRef, budget)).value; // NEW
        const progress = await proofs.verification.load(key) || { index: descriptor.count - 1 }; // NEW
        const filename = epoch => path.join(directory, 'submissions/outcomes', safeId(epoch), safeId(deviceId), String(submission.sequence).padStart(12, '0') + '.json'); // NEW
        if (progress.found) { const envelope = await readJson(filename(progress.found.epoch), LIMITS.record, budget); checkProofBudget(budget); return { ...progress.found, envelope }; } // NEW
        for (let steps = 0; progress.index >= 0 && steps < 4; steps++) { // NEW
            checkProofBudget(budget); const frame = await projectAuthorityFrameAt(proofs, ancestryRef, progress.index, budget), parent = await transitionParent(frame.frame.transition, undefined, budget); // NEW
            if (submission.sequence <= (parent.peerCursors.find(cursor => cursor.authorDeviceId === deviceId)?.sequence || 0)) { // NEW
                const epoch = parent.parentState.epoch, envelope = await readJson(filename(epoch), LIMITS.record, budget).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
                if (envelope) { const found = { epoch, deviceId: parent.parentCanvas.coordinatorDeviceId, publicKey: parent.parentCanvas.coordinatorPublicKey }; checkProofBudget(budget); await proofs.verification.save(key, { index: progress.index, found }); return { ...found, envelope }; } // NEW
            } // NEW
            progress.index--; await proofs.verification.save(key, progress); // NEW
        } // NEW
        if (progress.index < 0) await proofs.verification.save(key, { index: descriptor.count - 1 }); // NEW: a transport retry must reconsider dependencies which were missing during the previous pass.
        throw proofError('PROOF_PENDING', 'The original peer outcome awaits another bounded evidence step or transport delivery.'); // NEW
    } // NEW
    /** Handoff readiness covers the latest signed checkpoint and exact accepted position. */ // NEW
    async function readyForCoordinator() { // NEW
        if (!capabilities.handoff && !capabilities.takeover) throw new Error('Coordinator transitions are not available.'); // NEW
        await read(); // NEW
        if (head.checkpointSequence !== state.sequence && !capabilities.takeover) throw new Error('Wait for a checkpoint covering the complete accepted head.'); // CHANGE: exceptional replacement may use an independently verified bounded tail after a crash.
        const candidate = coordinatorCandidates(canvas, state.xml, canvas.backupConsents || [], state).find(candidate => candidate.deviceId === deviceId); // CHANGE
        if (!candidate) throw new Error('This device is not eligible to coordinate the project.'); // NEW
        if (Object.entries(requiredCoordinatorExtensions(state, canvas)).some(([name, version]) => !Object.hasOwn(SYNC_PROTOCOL.coordinatorExtensions, name) || SYNC_PROTOCOL.coordinatorExtensions[name] !== version)) throw new Error('This coordinator does not implement the project’s required domain extensions.'); // CHANGE
        if (state.journalProtocol) { const archive = createJournalArchive({ directory: path.join(canvas.folderPath, '.trellis', 'journals'), writeImmutable }); await archive.assertRoot(state.journalRoot); await archive.assertRoot(state.journalPublishedRoot); } // NEW
        if (state.eventsProtocol) { const archive = createEventsArchive({ directory: path.join(canvas.folderPath, '.trellis', 'events'), writeImmutable }), roots = eventsJournalState(state); await archive.assertRoot(roots.journalRoot); await archive.assertRoot(roots.journalPublishedRoot); } // NEW
        if (state.memberMessagingProtocol) await createMemberMessageArchive({ directory: path.join(canvas.folderPath, '.trellis', 'member-messages'), writeImmutable }).assertRoot(state.memberMessagesRoot); // NEW
        if (state.exchangeProtocol) { // NEW: a version claim cannot replace possession of the accepted private keys.
            if (typeof beforeCoordinatorReady !== 'function') throw new Error('Private Exchange coordinator key readiness is unavailable.'); // NEW
            await beforeCoordinatorReady({ ...state, exchangeProtocol: state.exchangeProtocol, seedRequestProtocol: state.seedRequestProtocol, exchangeSubmissions: structuredClone(state.exchangeSubmissions || {}), exchangeVault: structuredClone(state.exchangeVault), exchangeRecords: structuredClone(state.exchangeRecords || {}), exchangeArchiveRoot: state.exchangeArchiveRoot, exchangeKeyIds: [...new Set(Object.values(state.exchangeRecords || {}).map(head => head.vaultKeyId).filter(Boolean))] }); // CHANGE
        } // NEW
        if (!state.exchangeProtocol && typeof beforeCoordinatorReady === 'function') await beforeCoordinatorReady(state); // NEW: hosted consent and coverage also gate readiness without private Exchange state.
        return coordinatorReadiness(canvas, state, head.checkpointId, candidate, keys.privateKey); // NEW
    } // NEW
    /** A signed advertisement alone is insufficient to advance private trust. */ // CHANGE
    async function verifySuccessor(nextCanvas, transition) { // CHANGE
        const incoming = verify(await readJson(coordinatorHead(transition.deviceId, transition.epoch), LIMITS.metadata), transition.publicKey); // CHANGE
        if (CURRENT_PROTOCOL >= 6) await verifyAuthorityHead(incoming, nextCanvas.coordinatorAncestryRef); // NEW
        const floor = transition.parent.sequence; // CHANGE
        if (incoming.deviceId !== transition.deviceId || incoming.epoch !== transition.epoch || !Number.isSafeInteger(incoming.sequence) || !Number.isSafeInteger(incoming.checkpointSequence) || incoming.checkpointSequence < floor || incoming.checkpointSequence > incoming.sequence || incoming.sequence - incoming.checkpointSequence > CHECKPOINT_INTERVAL || !/^[a-f0-9]{64}$/.test(incoming.checkpointId) || incoming.sequence === floor && incoming.hash !== digest(canonical(transition.record))) throw new Error('Invalid successor checkpoint position.'); // CHANGE
        const budget = { used: 0, maximum: LIMITS.replay }, raw = filename => readBounded(filename, LIMITS.record, 'utf8', budget); // CHANGE
        const genesis = await raw(path.join(directory, 'genesis.json')), checkpoint = await raw(path.join(directory, 'checkpoints', incoming.checkpointId + '.json')), commits = []; // CHANGE
        for (let sequence = incoming.checkpointSequence + 1; sequence <= incoming.sequence; sequence++) commits.push(await raw(recordFile(incoming.epoch, sequence))); // CHANGE
        await analyzeDocument('current-state', { canvas: { ...canvas, ...nextCanvas }, deviceId, publicKey: keys.publicKey, incoming, genesis, checkpoint, commits }, { signal: controller.signal, loadReference: hash => references?.readForVerification?.(hash), loadProof: ref => proofs.readBytes(ref), describeProof: (scope, kind, hash) => proofs.describe(scope, kind, hash), proofVerification: proofs.verification, onProgress: onTiming }); // CHANGE
        assertActive(activeGeneration); return incoming; // CHANGE
    } // CHANGE
    /** A signed head cannot choose its own role; its exact attestation is pinned to the accepted succession. */ // NEW
    async function verifyAuthorityHead(incoming, expectedAncestry) { // NEW
        const verified = await readProjectAuthority({ version: 2, ref: incoming.authorityProofRef }, canvas, { repository: proofs, budget: proofBudget({ signal: controller.signal }) }), authority = verified.authority; // NEW
        if (authority.coordinatorDeviceId !== incoming.deviceId || canonical(authority.parent) !== canonical({ epoch: incoming.epoch, sequence: incoming.sequence, hash: incoming.hash }) || authority.checkpointId !== incoming.checkpointId || expectedAncestry !== undefined && canonical(verified.ancestryRef) !== canonical(expectedAncestry || null)) throw new Error('Project head differs from its pinned authority proof.'); return verified; // NEW
    } // NEW
    /** Transition records are verified against the old state before publishing a successor head or advancing trust. */ // NEW
    async function adoptCoordinator(record) { // NEW
        if (record?.payload?.mode === 'planned' ? !capabilities.handoff : !capabilities.takeover) throw new Error('Coordinator transitions are not available.'); // NEW
        await read(); const parentState = state, previousCanvas = { coordinatorDeviceId: canvas.coordinatorDeviceId, coordinatorPublicKey: canvas.coordinatorPublicKey, coordinatorEpoch: canvas.coordinatorEpoch, genesisCoordinatorPublicKey: canvas.genesisCoordinatorPublicKey }; // NEW
        const transition = verifyCoordinatorTransition(record, { canvas, state, checkpointId: head.checkpointId, backupConsents: canvas.backupConsents || [] }); // NEW
        const checkpointEnvelope = await readJson(path.join(directory, 'checkpoints', head.checkpointId + '.json'), LIMITS.record); // NEW
        if (digest(canonical(checkpointEnvelope)) !== head.checkpointId) throw new Error('The handoff checkpoint failed content verification.'); // NEW
        const checkpointPayload = verify(checkpointEnvelope, canvas.coordinatorPublicKey), peerCursors = checkpointPayload.peerCursors || []; // NEW
        await immutable(path.join(profile, 'divergent-branches', safeId(canvas.shareId), digest(canonical(record)) + '.json'), signRecord({ schema: CURRENT_PROTOCOL, shareId: canvas.shareId, diagramId: canvas.diagramId, kind: 'preserved-branch', deviceId, state: parentState, head, coordinator: previousCanvas, transition: record }, keys.privateKey)); // NEW
        await immutable(path.join(directory, 'transitions', transition.epoch + '.json'), record); // NEW
        const succession = CURRENT_PROTOCOL >= 6 ? { coordinatorAncestryRef: await appendProjectAuthority(proofs, canvas.coordinatorAncestryRef || null, await authorityRecord(), record) } : { coordinatorAncestry: [...(canvas.coordinatorAncestry || []), { transition: record, authority: await authorityRecord() }] }; // CHANGE
        const nextCanvas = { coordinatorDeviceId: transition.deviceId, coordinatorPublicKey: transition.publicKey, coordinatorEpoch: transition.epoch, genesisCoordinatorPublicKey: canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey, genesisCoordinatorDeviceId: canvas.genesisCoordinatorDeviceId || canvas.coordinatorDeviceId, ...succession, coordinatorHistory: CURRENT_PROTOCOL >= 6 ? [] : [...(canvas.coordinatorHistory || []), { deviceId: canvas.coordinatorDeviceId, publicKey: canvas.coordinatorPublicKey, epoch: state.epoch, sequence: state.sequence, peerCursors }] }; // CHANGE
        if (deviceId !== transition.deviceId) await verifySuccessor(nextCanvas, transition); // CHANGE: incomplete replication cannot move the private accepted position.
        const saved = { schema: CURRENT_PROTOCOL, shareId: canvas.shareId, diagramId: canvas.diagramId, kind: 'coordinator-position', deviceId, parent: { epoch: parentState.epoch, sequence: parentState.sequence, hash: parentState.headHash }, coordinator: nextCanvas, transition: record, peerCursors, ...(CURRENT_PROTOCOL >= 6 ? { receiptRoot } : {}), ...(deviceId === transition.deviceId ? { pendingState: { ...coordinationAfterTransition(parentState, record), epoch: transition.epoch, headHash: digest(canonical(record)) } } : {}) }; // CHANGE
        await writeAtomic(adoptionFile, JSON.stringify(signRecord(saved, keys.privateKey))); adoptionLoaded = false; await restoreCoordinator(); // CHANGE: signed write-ahead intent makes successor publication restartable.
        state = null; head = null; checkpointBase = -1; acceptedTailBytes = 0; needsRecovery = false; // NEW
        return await read(); // NEW
    } // NEW
    /** Durable fencing precedes publication of the predecessor's planned transition. */ // NEW
    async function beginCoordinatorHandoff(record) { // NEW
        if (!capabilities.handoff || canvas.coordinatorDeviceId !== deviceId || record?.payload?.mode !== 'planned') throw new Error('Only the current coordinator may begin a planned handoff.'); // NEW
        await read(); const verified = verifyCoordinatorTransition(record, { canvas, state, checkpointId: head.checkpointId, backupConsents: canvas.backupConsents || [] }); // NEW
        const saved = { schema: CURRENT_PROTOCOL, shareId: canvas.shareId, diagramId: canvas.diagramId, kind: 'pending-coordinator-handoff', deviceId, parent: verified.parent, transition: record }; // NEW
        await writeAtomic(handoffFile, JSON.stringify(signRecord(saved, keys.privateKey))); handoffIntent = saved; handoffLoaded = true; return structuredClone(saved); // NEW
    } // NEW
    /** Read one predecessor checkpoint and bounded tail during explicit epoch reconciliation only. */ // CHANGE
    async function transitionParent(record, prefix, budget) { // CHANGE
        const selected = CURRENT_PROTOCOL >= 6 ? await readProjectAuthority(record.payload?.projectAuthority, canvas, { repository: proofs, ...(budget ? { budget } : {}) }) : null; // NEW
        const authority = selected?.authority || verifyProjectAuthority({ ancestry: prefix, authority: record.payload?.authority }, { shareId: canvas.shareId, diagramId: canvas.diagramId, genesisCoordinatorPublicKey: canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey }); // CHANGE
        const parent = record.payload.parent, parentCanvas = { ...canvas, genesisCoordinatorPublicKey: canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey, genesisCoordinatorDeviceId: canvas.genesisCoordinatorDeviceId || canvas.coordinatorDeviceId, coordinatorDeviceId: authority.coordinatorDeviceId, coordinatorPublicKey: authority.coordinatorPublicKey, coordinatorEpoch: authority.epoch, members: authority.members, ...(selected ? { coordinatorAncestryRef: selected.ancestryRef, coordinatorHistory: [], retiredMembers: authority.retiredMembers, membershipVersion: authority.membershipVersion } : {}) }; // CHANGE
        if (canonical(authority.parent) !== canonical(parent) || record.payload.checkpointId !== authority.checkpointId) throw new Error('Transition authority does not cover its predecessor.'); // CHANGE
        const checkpointEnvelope = await readJson(path.join(directory, 'checkpoints', authority.checkpointId + '.json'), LIMITS.record, budget), cp = checkpointEnvelope.payload; // CHANGE
        if (!Number.isSafeInteger(cp?.state?.sequence) || cp.state.sequence > parent.sequence || parent.sequence - cp.state.sequence > CHECKPOINT_INTERVAL) throw new Error('Transition predecessor exceeds its bounded tail.'); // CHANGE
        const incoming = { ...parent, deviceId: authority.coordinatorDeviceId, checkpointId: authority.checkpointId, checkpointSequence: cp.state.sequence }, commits = []; // CHANGE
        for (let sequence = cp.state.sequence + 1; sequence <= parent.sequence; sequence++) commits.push(await readJson(recordFile(parent.epoch, sequence), LIMITS.record, budget)); // CHANGE
        const verified = await verifyCurrentEvidence({ canvas: parentCanvas, incoming, deviceId, publicKey: keys.publicKey, genesis: await readJson(path.join(directory, 'genesis.json'), LIMITS.record, budget), checkpoint: checkpointEnvelope, commits }, hash => references?.readForVerification?.(hash), undefined, budget ? { loadProof: ref => proofs.readBytes(ref, budget), describeProof: (scope, kind, hash) => proofs.describe(scope, kind, hash), proofVerification: proofs.verification } : {}); // CHANGE
        const transition = verifyCoordinatorTransition(record, { canvas: parentCanvas, state: verified.state, checkpointId: authority.checkpointId, backupConsents: canvas.backupConsents || [] }); // CHANGE
        return { transition, parentCanvas, parentState: verified.state, parentHead: incoming, peerCursors: cp.peerCursors || [], ...(selected ? { ancestryRef: selected.ancestryRef, authorityRecord: selected.record } : {}) }; // CHANGE
    } // CHANGE
    /** Select a descendant or higher-priority sibling without allowing ordinary rollback to bypass private positions. */ // CHANGE
    async function reconcileCoordinator(record) { // CHANGE
        if (!capabilities.takeover) throw new Error('Coordinator reconciliation is unavailable.'); // CHANGE
        if (CURRENT_PROTOCOL >= 6) return reconcileReferencedCoordinator(record); // NEW
        await read(); const frames = canvas.coordinatorAncestry || [], parentEpoch = record?.payload?.parent?.epoch; // CHANGE
        const index = state.epoch === parentEpoch ? frames.length : frames.findIndex(frame => frame.transition.payload.parent.epoch === parentEpoch); // CHANGE
        if (index < 0) throw new Error('Transition is outside the verified coordinator ancestry.'); // CHANGE
        const prefix = frames.slice(0, index), evidence = await transitionParent(record, prefix), { transition, parentCanvas, parentState, parentHead, peerCursors } = evidence; // CHANGE
        if (index < frames.length) { // CHANGE
            const incumbent = await transitionParent(frames[index].transition, prefix); // CHANGE
            if (transition.epoch === incumbent.transition.epoch || compareCoordinatorTransitions(transition, incumbent.transition) >= 0) return { adopted: false, epoch: state.epoch }; // CHANGE: descendants of the selected sibling remain authoritative.
        } // CHANGE
        const history = (canvas.coordinatorHistory || []).slice(0, index); history.push({ deviceId: parentCanvas.coordinatorDeviceId, publicKey: parentCanvas.coordinatorPublicKey, epoch: parentEpoch, sequence: parentState.sequence, peerCursors }); // CHANGE
        const nextCanvas = { coordinatorDeviceId: transition.deviceId, coordinatorPublicKey: transition.publicKey, coordinatorEpoch: transition.epoch, genesisCoordinatorPublicKey: canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey, coordinatorAncestry: [...prefix, { transition: record, authority: record.payload.authority }], coordinatorHistory: history, members: parentCanvas.members }; // CHANGE
        await verifySuccessor(nextCanvas, transition); // CHANGE: reconciliation also waits for verified successor data before moving private trust.
        const preserved = signRecord({ schema: CURRENT_PROTOCOL, shareId: canvas.shareId, diagramId: canvas.diagramId, kind: 'reconciliation-branch', deviceId, state, head, canvas: { coordinatorDeviceId: canvas.coordinatorDeviceId, coordinatorPublicKey: canvas.coordinatorPublicKey, coordinatorEpoch: canvas.coordinatorEpoch, coordinatorAncestry: frames, coordinatorHistory: canvas.coordinatorHistory || [] }, authority: { ancestry: frames, authority: await authorityRecord() } }, keys.privateKey); // CHANGE
        const branchId = digest(canonical(preserved)); await immutable(path.join(profile, 'divergent-branches', safeId(canvas.shareId), branchId + '.json'), preserved); // CHANGE
        await immutable(path.join(directory, 'transitions', transition.epoch + '.json'), record); // CHANGE
        const saved = { schema: CURRENT_PROTOCOL, shareId: canvas.shareId, diagramId: canvas.diagramId, kind: 'coordinator-position', deviceId, parent: transition.parent, coordinator: nextCanvas, transition: record, peerCursors, reconciliationFrom: { epoch: state.epoch, sequence: state.sequence, hash: state.headHash }, branchId }; // CHANGE
        await writeAtomic(adoptionFile, JSON.stringify(signRecord(saved, keys.privateKey))); adoptionLoaded = false; await restoreCoordinator(); state = null; head = null; checkpointBase = -1; acceptedTailBytes = 0; needsRecovery = false; await read(); // CHANGE
        return { adopted: true, epoch: state.epoch, branchId }; // CHANGE
    } // CHANGE
    /** Verify the entire advertised role path before comparing its first divergent, independently verified transition. */ // NEW
    async function referencedBranch(record) { // NEW
        const evidence = await transitionParent(record), ancestryRef = await appendProjectAuthority(proofs, evidence.ancestryRef, evidence.authorityRecord, record); // NEW
        const fork = await projectAuthorityFork(proofs, canvas.coordinatorAncestryRef, ancestryRef); // NEW
        const source = fork.source ? await transitionParent(fork.source.frame.transition) : null, incumbent = fork.accepted ? await transitionParent(fork.accepted.frame.transition) : null; // NEW
        if (source && incumbent && canonical(source.transition.parent) !== canonical(incumbent.transition.parent)) throw new Error('Project branches have contradictory accepted predecessors.'); // NEW
        return { evidence, ancestryRef, fork, source, incumbent }; // NEW
    } // NEW
    /** Descendant advertisements cannot hide a higher-priority sibling at an older fork. */ // NEW
    async function reconcileReferencedCoordinator(record) { // NEW
        await read(); const branch = await referencedBranch(record), { evidence, ancestryRef, fork, source, incumbent } = branch; // NEW
        if (!source || incumbent && compareCoordinatorTransitions(source.transition, incumbent.transition) >= 0) return { adopted: false, epoch: state.epoch }; // NEW
        const { transition, parentCanvas, peerCursors } = evidence; // NEW
        const nextCanvas = { coordinatorDeviceId: transition.deviceId, coordinatorPublicKey: transition.publicKey, coordinatorEpoch: transition.epoch, genesisCoordinatorPublicKey: canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey, genesisCoordinatorDeviceId: canvas.genesisCoordinatorDeviceId || canvas.coordinatorDeviceId, coordinatorAncestryRef: ancestryRef, coordinatorHistory: [], members: parentCanvas.members, retiredMembers: parentCanvas.retiredMembers, membershipVersion: parentCanvas.membershipVersion }; // NEW
        if (transition.deviceId === deviceId && parentCanvas.coordinatorDeviceId !== deviceId && record.payload.mode === 'planned' && !await readJson(coordinatorHead(deviceId, transition.epoch), LIMITS.metadata).catch(error => { if (error.code === 'ENOENT') return null; throw error; })) { // NEW
            if (canonical(transition.parent) !== canonical({ epoch: state.epoch, sequence: state.sequence, hash: state.headHash }) && evidence.ancestryRef) { // NEW
                const descriptor = (await proofs.readRecord(evidence.ancestryRef)).value, predecessor = await projectAuthorityFrameAt(proofs, evidence.ancestryRef, descriptor.count - 1); // NEW
                await reconcileReferencedCoordinator(predecessor.frame.transition); // NEW: the distinct predecessor adds one bounded step and preserves the displaced branch before acceptance.
            } // NEW
            const adopted = await adoptCoordinator(record); return { adopted: true, epoch: adopted.epoch }; // NEW: reuse durable pending-state publication rather than waiting for our own unpublished successor head.
        } // NEW
        const incoming = await verifySuccessor(nextCanvas, transition), preserved = signRecord({ schema: CURRENT_PROTOCOL, shareId: canvas.shareId, diagramId: canvas.diagramId, kind: 'reconciliation-branch', deviceId, state, head, authority: { version: 2, ref: head.authorityProofRef } }, keys.privateKey), branchId = digest(canonical(preserved)); // NEW
        await immutable(path.join(profile, 'divergent-branches', safeId(canvas.shareId), branchId + '.json'), preserved); await immutable(path.join(directory, 'transitions', transition.epoch + '.json'), record); // NEW
        const saved = { schema: CURRENT_PROTOCOL, shareId: canvas.shareId, diagramId: canvas.diagramId, kind: 'coordinator-position', deviceId, parent: transition.parent, coordinator: nextCanvas, transition: record, peerCursors, receiptRoot: incoming.receiptRoot || null, reconciliationFrom: { epoch: state.epoch, sequence: state.sequence, hash: state.headHash }, branchId }; // NEW
        await writeAtomic(adoptionFile, JSON.stringify(signRecord(saved, keys.privateKey))); adoptionLoaded = false; await restoreCoordinator(); state = null; head = null; checkpointBase = -1; acceptedTailBytes = 0; needsRecovery = false; await read(); return { adopted: true, epoch: state.epoch, branchId }; // NEW
    } // NEW
    /** A private cursor resumes explicit losing-chain recovery across restarts without an expanded ancestry array. */ // NEW
    async function processReferencedReconciliation(record, budget) { // NEW
        const branch = await referencedBranch(record), result = { accepted: [], conflicts: [] }; // NEW
        if (!branch.source || !branch.incumbent) return result; // NEW
        if (compareCoordinatorTransitions(branch.incumbent.transition, branch.source.transition) >= 0) throw new Error('Reconcile only a verified losing project branch.'); // NEW
        const key = { kind: 'project-reconciliation-chain', scope: proofs.scope, accepted: canvas.coordinatorAncestryRef.hash, source: branch.ancestryRef.hash }, progress = await proofs.verification.load(key) || { next: branch.fork.index }; // NEW
        while (budget.remaining && progress.next < branch.fork.sourceCount) { // NEW
            const entry = await projectAuthorityFrameAt(proofs, branch.ancestryRef, progress.next), evidence = await transitionParent(entry.frame.transition); // NEW
            if (!await reconcileBranch(entry.frame.transition, [], evidence, budget, result, { referenced: true })) break; // NEW
            progress.next++; await proofs.verification.save(key, progress); // NEW
        } // NEW
        if (progress.next === branch.fork.sourceCount) { progress.next--; await proofs.verification.save(key, progress); } return result; // NEW: the advertised tip can accept later decisions; original request IDs remain stable.
    } // NEW
    /** Incremental reconciliation reads at most thirty-two newly accepted losing-branch decisions per pass. */ // CHANGE
    async function processReconciliation(record, budget = { remaining: 32 }) { // CHANGE
        if (!capabilities.takeover || canvas.coordinatorDeviceId !== deviceId) return { accepted: [], conflicts: [] }; // CHANGE
        await read(); if (CURRENT_PROTOCOL >= 6) return processReferencedReconciliation(record, budget); const frames = canvas.coordinatorAncestry || [], index = frames.findIndex(frame => canonical(frame.transition.payload.parent) === canonical(record?.payload?.parent)); // CHANGE
        if (index < 0 || canonical(frames[index].transition) === canonical(record)) return { accepted: [], conflicts: [] }; // CHANGE
        const prefix = frames.slice(0, index), losing = await transitionParent(record, prefix), winner = await transitionParent(frames[index].transition, prefix); // CHANGE
        if (compareCoordinatorTransitions(winner.transition, losing.transition) >= 0) throw new Error('Reconcile only a losing sibling into the deterministically selected branch.'); // CHANGE
        const result = { accepted: [], conflicts: [] }; // CHANGE
        await reconcileBranch(record, prefix, losing, budget, result); // CHANGE
        return result; // CHANGE
    } // CHANGE
    /** Visit a losing epoch before its children using each transition's own signed predecessor. */ // CHANGE
    async function reconcileBranch(record, prefix, losing, budget, result, { referenced = false } = {}) { // CHANGE
        if (!budget.remaining) return false; budget.remaining--; // CHANGE: empty epochs also consume bounded recovery work.
        const sourceCanvas = { ...canvas, coordinatorDeviceId: losing.transition.deviceId, coordinatorPublicKey: losing.transition.publicKey, coordinatorEpoch: losing.transition.epoch, members: losing.parentCanvas.members }, incomingRecord = await readJson(coordinatorHead(losing.transition.deviceId, losing.transition.epoch), LIMITS.metadata), incoming = incomingRecord.payload; // CHANGE
        if (!verifyRecord(incomingRecord, losing.transition.publicKey) || incoming.epoch !== losing.transition.epoch || !Number.isSafeInteger(incoming.sequence) || incoming.sequence < losing.parentState.sequence || !Number.isSafeInteger(incoming.checkpointSequence) || incoming.checkpointSequence < losing.parentState.sequence || incoming.sequence - incoming.checkpointSequence > CHECKPOINT_INTERVAL || CURRENT_PROTOCOL < 6 && !/^[a-f0-9]{64}$/.test(incoming.authorityId) || !/^[a-f0-9]{64}$/.test(incoming.checkpointId)) throw new Error('Invalid divergent coordinator head.'); // CHANGE
        const authorityRecord = CURRENT_PROTOCOL < 6 ? await readJson(path.join(directory, 'authority', incoming.authorityId + '.json'), LIMITS.record) : null, sourceAuthority = CURRENT_PROTOCOL >= 6 ? { version: 2, ref: incoming.authorityProofRef } : { ancestry: [...prefix, { transition: record, authority: record.payload.authority }], authority: authorityRecord }; // CHANGE
        if (CURRENT_PROTOCOL >= 6) { const expected = await appendProjectAuthority(proofs, losing.ancestryRef, losing.authorityRecord, record); await verifyAuthorityHead(incoming, expected); sourceCanvas.coordinatorAncestryRef = expected; sourceCanvas.retiredMembers = losing.parentCanvas.retiredMembers; sourceCanvas.membershipVersion = losing.parentCanvas.membershipVersion; } // NEW // CHANGE
        const attestation = verifyProjectAuthority(sourceAuthority, { shareId: canvas.shareId, diagramId: canvas.diagramId, genesisCoordinatorPublicKey: canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey }); // CHANGE
        if (CURRENT_PROTOCOL < 6 && digest(canonical(authorityRecord)) !== incoming.authorityId || canonical(attestation.parent) !== canonical({ epoch: incoming.epoch, sequence: incoming.sequence, hash: incoming.hash }) || attestation.checkpointId !== incoming.checkpointId) throw new Error('Divergent authority does not cover its advertised head.'); // CHANGE
        sourceCanvas.members = attestation.members; const checkpointEnvelope = await readJson(path.join(directory, 'checkpoints', incoming.checkpointId + '.json'), LIMITS.record), commits = []; // CHANGE
        for (let sequence = incoming.checkpointSequence + 1; sequence <= incoming.sequence; sequence++) commits.push(await readJson(recordFile(incoming.epoch, sequence), LIMITS.record)); // CHANGE
        const verified = await verifyCurrentEvidence({ canvas: sourceCanvas, incoming, deviceId, publicKey: keys.publicKey, genesis: await readJson(path.join(directory, 'genesis.json'), LIMITS.record), checkpoint: checkpointEnvelope, commits }, hash => references?.readForVerification?.(hash)); // CHANGE
        const branchHash = digest(canonical(incomingRecord)); await immutable(path.join(profile, 'divergent-branches', safeId(canvas.shareId), branchHash + '.json'), signRecord({ schema: CURRENT_PROTOCOL, shareId: canvas.shareId, diagramId: canvas.diagramId, kind: 'preserved-remote-branch', deviceId, head: incomingRecord, checkpoint: checkpointEnvelope, commits, state: verified.state, authority: sourceAuthority }, keys.privateKey)); // CHANGE
        const complete = await reconcileDecisionPages({ // CHANGE
            file: path.join(profile, 'reconciliation-cursors-v2', safeId(canvas.shareId), safeId(incoming.epoch) + '.json'), keys, writeAtomic, budget, // CHANGE
            scope: { shareId: canvas.shareId, diagramId: canvas.diagramId, epoch: incoming.epoch, deviceId }, // CHANGE
            start: { sequence: losing.parentState.sequence, hash: digest(canonical(record)) }, end: { sequence: incoming.sequence, hash: incoming.hash }, // CHANGE
            readDecision: async sequence => { // CHANGE
                const decision = await readJson(recordFile(incoming.epoch, sequence), LIMITS.record); // CHANGE
                if (decision.payload?.kind !== 'commit' || decision.payload.epoch !== incoming.epoch || decision.payload.sequence !== sequence || !scope(decision.payload) || !verifyRecord(decision, losing.transition.publicKey)) throw new Error('Invalid divergent decision.'); // CHANGE
                return decision; // CHANGE
            }, // CHANGE
            apply: async decision => { // CHANGE
                if (decision.payload.proposal?.payload?.kind !== 'save') return; // CHANGE
                const next = await reconcileSources([{ decision, authority: sourceAuthority }]); // CHANGE
                result.accepted.push(...next.accepted); result.conflicts.push(...next.conflicts); // CHANGE
            } // CHANGE
        }); // CHANGE
        if (referenced) return complete; if (!complete || !budget.remaining) return false; // CHANGE
        for (const child of await reconciliationChildren(path.join(directory, 'coordination'), incoming.epoch)) { // CHANGE
            if (!budget.remaining) break; // CHANGE
            const childPrefix = sourceAuthority.ancestry; // CHANGE
            let verifiedChild; // CHANGE
            try { verifiedChild = await transitionParent(child, childPrefix); } // CHANGE
            catch (error) { if (['EIO', 'ENOSPC', 'EACCES', 'EPERM', 'ABORT_ERR'].includes(error.code)) throw error; continue; } // CHANGE
            await reconcileBranch(child, childPrefix, verifiedChild, budget, result); // CHANGE
        } // CHANGE
    } // CHANGE
    /** Resolve the compact attestation of the currently verified head, without reading archive history. */ // CHANGE
    async function authorityRecord() { // CHANGE
        if (CURRENT_PROTOCOL >= 6) { // NEW
            const manifest = await proofs.readRecord(head?.authorityProofRef), record = (await proofs.readRecord(manifest.value.authorityRef)).value; // NEW
            if (manifest.value.kind !== 'project-authority-proof' || !verifyRecord(record, canvas.coordinatorPublicKey) || canonical(record.payload.parent) !== canonical({ epoch: state.epoch, sequence: state.sequence, hash: state.headHash }) || record.payload.checkpointId !== head.checkpointId || canonical(manifest.value.ancestryRef) !== canonical(canvas.coordinatorAncestryRef || null)) throw new Error('Current referenced authority does not match its accepted position.'); return record; // NEW
        } // NEW
        if (!head?.authorityId || !/^[a-f0-9]{64}$/.test(head.authorityId)) throw new Error('Missing current coordinator authority attestation.'); // CHANGE
        const record = await readJson(path.join(directory, 'authority', head.authorityId + '.json'), LIMITS.record); // CHANGE
        if (digest(canonical(record)) !== head.authorityId || !verifyRecord(record, canvas.coordinatorPublicKey) || canonical(record.payload.parent) !== canonical({ epoch: state.epoch, sequence: state.sequence, hash: state.headHash }) || record.payload.checkpointId !== head.checkpointId) throw new Error('Current authority attestation does not match its accepted position.'); // CHANGE
        return record; // CHANGE
    } // CHANGE
    /** Explicit reconciliation may read divergent history; ordinary saves never call this path. */ // CHANGE
    async function reconcileSources(sources) { // CHANGE
        if (!capabilities.takeover || !capabilities.peerProposals || canvas.coordinatorDeviceId !== deviceId) throw new Error('Reconciliation requires the qualified coordinator path.'); // CHANGE
        if (!Array.isArray(sources) || sources.length > 32) throw new Error('Reconcile at most thirty-two source edits per batch.'); // CHANGE
        await read(); await assertAccepting(); const accepted = [], conflicts = []; // CHANGE
        for (const source of sources) { // CHANGE
            const original = source?.decision?.payload?.proposal, p = original?.payload; safeId(p?.id); safeId(p?.deviceId); // CHANGE
            const id = reconciliationId(original), sourceHash = digest(canonical(original)); // CHANGE
            const indexed = epoch => path.join(directory, 'reconciliation-index', safeId(epoch), safeId(p.deviceId), p.id + '.json'); // CHANGE
            let mutationStarted = false, indexedCurrent = false; // CHANGE
            try { // CHANGE
                for (const epoch of [state.epoch, ...(canvas.coordinatorHistory || []).map(item => item.epoch)]) { // CHANGE: exact lookup preserves identity through coordinator restarts and handoffs.
                    const record = await readJson(indexed(epoch), LIMITS.metadata).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); if (!record) continue; // CHANGE
                    const value = verify(record, publicKey(record.payload?.deviceId, { epoch, sequence: record.payload?.sequence })); // CHANGE
                    if (value.kind !== 'reconciliation-index' || value.epoch !== epoch || value.sourceDeviceId !== p.deviceId || value.sourceId !== p.id || value.sourceHash !== sourceHash || value.id !== id) throw new Error('A source proposal ID was reused with different reconciliation content.'); // CHANGE
                    if (epoch === state.epoch) indexedCurrent = true; // CHANGE
                } // CHANGE
                if (CURRENT_PROTOCOL >= 6) { // NEW
                    await readProjectAuthority(source.authority, canvas, { repository: proofs }); // NEW
                    // The stable reconciliation ID uses the existing receipt index; its original signed source is compared below. // CHANGE
                } // NEW
                const prior = await receipt(p.id), existing = await receipt(id); // CHANGE
                if (prior) { if (canonical(prior.proposal) !== canonical(original)) throw new Error('A source proposal ID was reused on the accepted branch.'); accepted.push({ sourceId: p.id, id: p.id, duplicate: true }); continue; } // CHANGE
                if (existing) { if (canonical(existing.proposal.payload.source?.decision?.payload?.proposal) !== canonical(original)) throw new Error('Reconciliation receipt does not match its source.'); accepted.push({ sourceId: p.id, id, duplicate: true }); continue; } // CHANGE
                const reviewFile = path.join(profile, 'reconciliation-reviews', safeId(canvas.shareId), id + '.json'), review = await readJson(reviewFile, LIMITS.record).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // CHANGE
                if (review) { if (!verifyRecord(review, keys.publicKey) || canonical(review.payload.source?.decision?.payload?.proposal) !== canonical(original)) throw new Error('Invalid retained reconciliation review.'); conflicts.push({ sourceId: p.id, id, code: 'CONFLICT', reason: review.payload.reason }); continue; } // CHANGE: an overlap stays in human review even if later edits happen to restore its old base.
                const pending = await readJson(pendingFile(id), LIMITS.record).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // CHANGE
                const wrapper = pending || await prepareProposal({ ...(state.ownerWorkspaceProtocol === 3 ? { projectOwnership: 1 } : {}), schema: CURRENT_PROTOCOL, shareId: canvas.shareId, diagramId: canvas.diagramId, id, deviceId, userId: 'coordination', sessionId: 'reconciliation', kind: 'reconciliation', at: now(), source }); // CHANGE
                if (pending && (!verifyRecord(pending, keys.publicKey) || canonical(pending.payload.source?.decision?.payload?.proposal) !== canonical(original))) throw new Error('Invalid preserved reconciliation intent.'); // CHANGE
                const effective = reconciliationProposal(wrapper.payload, canvas); // CHANGE
                if (references) { const proposed = applyChanges(state.xml, effective.changes), hydrated = await references.hydrate(proposed); if (Object.keys(hydrated.unavailable).length) throw Object.assign(new Error('Reconciliation awaits complete reference definitions.'), { code: 'PEER_DEPENDENCY_PENDING' }); } // CHANGE
                await validateRemote(effective, currentSnapshot(state, now())); await applyDecision(state, wrapper.payload, now()); // CHANGE: unchanged bases, present dependencies and current domain authority are mandatory.
                mutationStarted = true; // CHANGE: every failure from durable publication remains retryable, including unclassified adapter errors.
                if (!indexedCurrent) await immutable(indexed(state.epoch), signRecord({ schema: CURRENT_PROTOCOL, shareId: canvas.shareId, diagramId: canvas.diagramId, kind: 'reconciliation-index', deviceId, epoch: state.epoch, sequence: state.sequence, sourceDeviceId: p.deviceId, sourceId: p.id, sourceHash, id }, keys.privateKey)); // CHANGE
                await acceptProposal(wrapper); accepted.push({ sourceId: p.id, id }); // CHANGE
            } catch (error) { // CHANGE
                if (mutationStarted || ['ENOENT', 'EIO', 'ENOSPC', 'EACCES', 'EPERM', 'ABORT_ERR', 'PROOF_PENDING', 'PROOF_POSITION_CHANGED', 'PEER_DEPENDENCY_PENDING', 'EDITING_BUSY'].includes(error.code)) throw error; // CHANGE: missing data and storage failures preserve intent for retry.
                const review = { sourceId: p.id, id, code: 'CONFLICT', reason: error.message }; // CHANGE
                await writeAtomic(path.join(profile, 'reconciliation-reviews', safeId(canvas.shareId), id + '.json'), JSON.stringify(signRecord({ ...review, source }, keys.privateKey))); conflicts.push(review); // CHANGE
            } // CHANGE
        } // CHANGE
        return { accepted, conflicts }; // CHANGE
    } // CHANGE
    /** Historical browsing resolves one epoch and one page of period metadata, independently of retained decisions. */ // NEW
    async function referencedArchivePage({ epoch = state.epoch, before, limit, periodCursor }) { // NEW
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Choose an archive page size between one and one hundred.'); // NEW
        const descriptor = canvas.coordinatorAncestryRef ? (await proofs.readRecord(canvas.coordinatorAncestryRef)).value : null; // NEW
        const selected = epoch === state.epoch ? null : await findProjectAuthorityFrame(proofs, canvas.coordinatorAncestryRef, epoch, canvas); // NEW
        if (epoch !== state.epoch && !selected) throw new Error('Unknown coordinator epoch.'); // NEW
        const preceding = selected ? selected.frame.index - 1 : (descriptor?.count || 0) - 1, previous = preceding >= 0 ? await projectAuthorityFrameAt(proofs, canvas.coordinatorAncestryRef, preceding) : null; // NEW
        const base = previous?.frame.transition.payload.parent.sequence || 0, proof = { version: 2, ref: head.authorityProofRef }, verified = await readProjectAuthority(proof, canvas, { repository: proofs, requiredEpochs: [epoch] }); // NEW
        const authority = epoch === state.epoch ? { ...verified.record.payload, coordinatorPublicKey: verified.authority.coordinatorPublicKey } : verified.parents.find(item => item.parent.epoch === epoch), last = authority.parent.sequence, start = before === undefined ? last : before; // NEW
        if (!Number.isSafeInteger(start) || start < base || start > last) throw new Error('Invalid archive position.'); // NEW
        const page = await receiptIndex.page(descriptor?.root || null, { cursor: periodCursor, limit: 30 }), periods = []; // NEW
        for (const entry of page.entries) { const frame = (await proofs.readRecord(entry.ref)).value, parent = (await proofs.readRecord(frame.authorityRef)).value.payload; periods.push({ epoch: parent.parent.epoch, deviceId: parent.deviceId, current: false }); } // NEW
        periods.push({ epoch: state.epoch, deviceId: canvas.coordinatorDeviceId, current: true }); const records = []; let sequence = start; // NEW
        while (sequence > base && records.length < limit) { // NEW
            const envelope = await readJson(recordFile(epoch, sequence), LIMITS.record).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
            if (!envelope) return { epoch, periods, periodNext: page.next, records, next: sequence - 1 > base ? sequence - 1 : null, unavailable: sequence }; // NEW
            const value = verify(envelope, authority.coordinatorPublicKey); if (value.kind !== 'commit' || value.epoch !== epoch || value.sequence !== sequence) throw new Error('Invalid archive decision.'); // NEW
            const submitted = value.proposal.payload, original = submitted.kind === 'reconciliation' ? submitted.source.decision.payload.proposal.payload : submitted; // NEW
            records.push({ epoch, sequence, id: submitted.id, ...(submitted.kind === 'reconciliation' ? { sourceId: original.id, reconciledBy: submitted.deviceId } : {}), userId: original.userId, deviceId: original.deviceId, kind: original.kind, at: original.at, acceptedAt: value.acceptedAt, hash: digest(canonical(envelope)) }); sequence--; // NEW
        } return { epoch, periods, periodNext: page.next, records, next: sequence > base ? sequence : null }; // NEW
    } // NEW
    /** Explicit archive browsing uses exact record paths and never participates in acceptance or ordinary refresh. */ // NEW
    async function archivePage({ epoch, before, limit = 100, periodCursor = null } = {}) { // NEW
        await read(); if (CURRENT_PROTOCOL >= 6) return referencedArchivePage({ epoch, before, limit, periodCursor }); const history = (canvas.coordinatorHistory || []).filter(item => item.epoch), selected = epoch || state.epoch, historical = history.find(item => item.epoch === selected); // CHANGE
        if (selected !== state.epoch && !historical) throw new Error('Unknown coordinator epoch.'); // NEW
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Choose an archive page size between one and one hundred.'); // NEW
        const index = selected === state.epoch ? history.length : history.indexOf(historical), base = history[index - 1]?.sequence || 0; // NEW: global sequence numbers do not imply records exist in every coordinator period.
        const last = selected === state.epoch ? state.sequence : historical.sequence, start = before === undefined ? last : before; // NEW
        if (!Number.isSafeInteger(start) || start < base || start > last) throw new Error('Invalid archive position.'); // CHANGE
        const periods = [...history.map(item => ({ epoch: item.epoch, deviceId: item.deviceId, current: false })), { epoch: state.epoch, deviceId: canvas.coordinatorDeviceId, current: true }]; // NEW
        const signer = selected === state.epoch ? canvas.coordinatorPublicKey : historical.publicKey, records = []; // NEW
        let sequence = start; // NEW
        while (sequence > base && records.length < limit) { // CHANGE
            const envelope = await readJson(recordFile(selected, sequence), LIMITS.record).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
            if (!envelope) return { epoch: selected, periods, records, next: sequence - 1 > base ? sequence - 1 : null, unavailable: sequence }; // CHANGE: absent archives stay absent; browsing never falls back to rebuilding history.
            const value = verify(envelope, signer); // NEW
            if (value.kind !== 'commit' || value.epoch !== selected || value.sequence !== sequence) throw new Error('Invalid archive decision.'); // NEW
            const submitted = value.proposal.payload, original = submitted.kind === 'reconciliation' ? submitted.source?.decision?.payload?.proposal?.payload : submitted; // CHANGE
            records.push({ epoch: selected, sequence, id: submitted.id, ...(submitted.kind === 'reconciliation' ? { sourceId: original.id, reconciledBy: submitted.deviceId } : {}), userId: original.userId, deviceId: original.deviceId, kind: original.kind, at: original.at, acceptedAt: value.acceptedAt, hash: digest(canonical(envelope)) }); sequence--; // CHANGE: archive attribution remains with the original signed author.
        } // NEW
        return { epoch: selected, periods, records, next: sequence > base ? sequence : null }; // CHANGE
    } // NEW
    /** An unchanged accepted advertisement is a point lookup, not another fork reconstruction. */ // NEW
    async function isAcceptedCoordinatorTransition(record) { // NEW
        if (CURRENT_PROTOCOL < 6 || !canvas.coordinatorAncestryRef) return false; // NEW
        const descriptor = (await proofs.readRecord(canvas.coordinatorAncestryRef)).value, tip = (await proofs.readRecord(descriptor.tipRef)).value; // NEW
        if (canonical(tip.transition) === canonical(record)) return true; // NEW
        const known = await findProjectAuthorityFrame(proofs, canvas.coordinatorAncestryRef, record?.payload?.parent?.epoch, canvas); return !!known && canonical(known.frame.transition) === canonical(record); // NEW
    } // NEW
    /** Background reconciliation visits one root-bound page of parent advertisements per pass. */ // NEW
    async function reconciliationParentsPage(options = {}) { // NEW
        if (!canvas.coordinatorAncestryRef) return { parents: [], next: null }; // NEW
        const descriptor = (await proofs.readRecord(canvas.coordinatorAncestryRef)).value; let page; // NEW
        try { page = await receiptIndex.page(descriptor.root, { cursor: options.cursor || null, limit: 8 }); } catch (error) { if (error.code !== 'PROOF_ROOT_CHANGED') throw error; page = await receiptIndex.page(descriptor.root, { limit: 8 }); } // NEW
        const parents = []; for (const entry of page.entries) parents.push((await proofs.readRecord(entry.ref)).value.transition.payload.parent.epoch); return { parents, next: page.next }; // NEW
    } // NEW
    /** Native verified community roots authorize their declared witness graph, including historical succession origins. */ // NEW
    async function retainProof(ref, source, origins = [], budget = proofBudget({ signal: controller.signal })) { // NEW
        if (!state) await read(); budget.signal ||= controller.signal; const allowed = new Set(); let witnessed = false; // NEW
        for (const origin of origins) { // NEW
            if (origin.scope) allowed.add(canonical(origin.scope)); // NEW
            if (origin.proof && origin.entry) { const verified = verifiedCommunityView(origin.proof, origin.entry); if (canonical(verified.ref) === canonical(ref)) witnessed = true; } // NEW
        } // NEW
        const project = selected => selected.scope.kind === 'project' && ['record', 'index'].includes(selected.kind); // NEW
        return proofs.retain(ref, source, { budget, signal: controller.signal, authorizeRoot: selected => project(selected) && allowed.has(canonical(selected.scope)) || witnessed && canonical(selected) === canonical(ref), authorizeDependency: dependency => project(dependency) && (allowed.has(canonical(dependency.scope)) || witnessed) }); // NEW: the grant covers only this verified immutable graph in the owning replica, never sibling storage or editing rights.
    } // NEW
    return { isAcceptedCoordinatorTransition: record => serialized(() => isAcceptedCoordinatorTransition(record)), reconciliationParentsPage: options => serialized(() => reconciliationParentsPage(options)), proofRepository: proofs, retainProof: (ref, source, origins = [], budget) => serialized(() => retainProof(ref, source, origins, budget)), rejectSeedRequest: (id, error) => serialized(() => rejectSeedRequest(id, error)), rejectedSeedRequest: id => serialized(() => rejectedSeedRequest(id)), pendingProposal: id => serialized(() => pendingProposal(id)), updateBackup: (backup, userId = 'coordination') => { const captured = structuredClone(backup); return serialized(() => append({ userId, sessionId: 'backup-policy' }, 'backup-policy', { id: 'backup-' + digest(canonical(captured)), backup: captured })); }, signedReceipt: id => serialized(async () => { const accepted = await receipt(id); if (!accepted) return null; if (CURRENT_PROTOCOL >= 6) { const found = await receiptIndex.lookup(receiptRoot, id), leaf = (await proofs.readRecord(found.ref)).value; return (await proofs.readRecord(leaf.receiptRef)).value; } const record = await readJson(receiptFile(id, accepted.epoch), LIMITS.record); const signer = accepted.epoch === state.epoch ? canvas.coordinatorPublicKey : canvas.coordinatorHistory?.find(item => item.epoch === accepted.epoch && item.deviceId === accepted.deviceId)?.publicKey; if (canonical(verify(record, signer)) !== canonical(accepted)) throw new Error('Accepted receipt changed while exporting its evidence.'); return record; }), applyAccess: grant => { const captured = structuredClone(grant); return serialized(() => append({ userId: 'coordination', sessionId: 'community-access' }, 'community-access', { id: 'community-access-' + safeId(captured.request.payload.id), grant: captured })); }, applyDeparture: (departure, stage) => { const captured = structuredClone(departure); return serialized(() => append({ userId: 'coordination', sessionId: 'project-departure' }, 'project-departure', { id: 'departure-' + safeId(captured.payload.id) + '-' + stage, departure: captured, stage })); }, processReconciliation: (record, budget) => { const captured = structuredClone(record); return serialized(() => processReconciliation(captured, budget)); }, reconcileCoordinator: record => { const captured = structuredClone(record); return serialized(() => reconcileCoordinator(captured)); }, reconcileSources: sources => { const captured = structuredClone(sources); return serialized(() => reconcileSources(captured)); }, submitCommunityCommand: (actor, command) => { const captured = structuredClone(command); return serialized(() => submitCommunityCommand(actor, captured)); }, coordinationEvidence: () => serialized(async () => { await read(); const prior = await authorityRecord(); if (canvas.coordinatorDeviceId === deviceId && (prior.payload.membershipVersion !== (canvas.membershipVersion || 0) || canonical(prior.payload.members) !== canonical(canvas.members) || canonical(prior.payload.retiredMembers || []) !== canonical(canvas.retiredMembers || []) || canonical(prior.payload.requiredExtensions || {}) !== canonical(requiredCoordinatorExtensions(state, canvas)))) await checkpoint(false); if (CURRENT_PROTOCOL >= 6) { const evidence = await storeProjectAuthority(proofs, await authorityRecord(), canvas.coordinatorAncestryRef || null); await readProjectAuthority(evidence, canvas, { repository: proofs }); return evidence; } return { ancestry: structuredClone(canvas.coordinatorAncestry || []), authority: await authorityRecord() }; }), initialize: xml => serialized(() => initialize(xml)), read: options => serialized(() => read(options)), coordinationPosition: () => serialized(async () => { await read(); return { epoch: state.epoch, sequence: state.sequence, hash: state.headHash, checkpointId: head.checkpointId, ...(CURRENT_PROTOCOL >= 6 ? { projectAuthority: await storeProjectAuthority(proofs, await authorityRecord(), canvas.coordinatorAncestryRef || null) } : { authority: await authorityRecord() }) }; }), archivePage: options => serialized(() => archivePage(options)), submissionPage: options => serialized(() => peers.page(options)), submitMembership: (actor, fields) => { const captured = structuredClone(fields); return serialized(() => submitMembership(actor, captured)); }, readyForCoordinator: () => serialized(readyForCoordinator), beginCoordinatorHandoff: record => { const captured = structuredClone(record); return serialized(() => beginCoordinatorHandoff(captured)); }, adoptCoordinator: record => { const captured = structuredClone(record); return serialized(() => adoptCoordinator(captured)); }, processPeers: () => serialized(processPeers), cancelVerification, prioritizeVerification: () => prioritizeAnalysis(controller.signal), maintenance: () => checkpointTask || Promise.resolve(), receipt: id => serialized(() => receipt(id)), acknowledge: id => serialized(() => acknowledge(id)), append: (actor, kind, fields) => serialized(() => append(actor, kind, fields)), checkpoint: () => serialized(checkpoint), directory }; // CHANGE
} // NEW
