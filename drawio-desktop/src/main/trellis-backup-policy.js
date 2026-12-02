import { verifyCommunityProofAuthorization } from './trellis-community-proof-authorization.js'; // NEW
/** Backup policy belongs to accepted project state; directory proof updates never confer editing rights. */ // NEW
import { canonical, digest, inspectDiagram, verifyRecord, safeId } from './trellis-share-protocol.js'; // NEW
import { verifyCommunityAuthority } from './trellis-community-current-state.js'; // NEW
import { communityCoordinatorCandidates, communityDevices, verifyBackupConsent, automaticBackupApproval } from './trellis-coordinator-policy.js'; // NEW
import { preparedCommunityProof, copyProjectAuthorityHandle } from './trellis-proof-repository.js'; // NEW
import { readCommunityProof } from './trellis-community-proof-reader.js'; // NEW

/** Copy current consent metadata without copying the project or losing verified original signer handles. */ // NEW
export function cloneBackupConsents(consents = []) { // NEW
    const cloned = structuredClone(consents); // NEW
    for (let index = 0; index < consents.length; index++) { const source = consents[index].approval?.payload?.projectAuthority, target = cloned[index].approval?.payload?.projectAuthority; if (source && target) copyProjectAuthorityHandle(source, target); } // NEW
    return cloned; // NEW
} // NEW

/** Load only the submitted policy and its prior accepted floor before entering the pure reducer. */ // NEW
export async function prepareBackupPolicyEvidence(previous, proposal, repository) { // NEW
    if (proposal.kind !== 'backup-policy') return; const update = proposal.backup, communityId = update?.approval?.payload?.communityId; // NEW
    const existing = (previous.backupConsents || []).find(policy => policy.approval.payload.communityId === communityId); // NEW
    let priorEpoch; // NEW
    for (const [proof, entry, authorization] of [[existing?.communityProof, existing?.entry, existing?.authorization], [update?.communityProof, update?.entry || existing?.entry, update?.authorization]]) { // CHANGE
        if (proof?.kind === 'record' && proof.scope?.kind === 'community') { if (!entry) throw new Error('Backup proof has no pinned community entry.'); const selected = await readCommunityProof(proof, entry, { repository, requiredEpochs: priorEpoch ? [priorEpoch] : [], authorization }); priorEpoch = selected.position.epoch; } // CHANGE
    } // NEW
} // NEW

/** A sparse proof answers the exact project lookup; unloaded facts never become absence. */ // NEW
function backupDirectory(proof, entry, canvas) { // NEW
    if (proof?.kind !== 'record' || proof.scope?.kind !== 'community') return verifyCommunityAuthority(proof, entry); // NEW
    const selected = preparedCommunityProof(proof, entry), garden = selected.garden(canvas.shareId, canvas.diagramId); // NEW
    return { selected, state: { gardens: garden ? [garden] : [] }, coordinator: { deviceId: selected.role.deviceId, publicKey: selected.role.publicKey }, epoch: selected.position.epoch, head: selected.position }; // NEW
} // NEW

export function applyBackupPolicy(previous, proposal, canvas) { // NEW
    const update = proposal.backup, approval = update?.approval, p = approval?.payload, existing = (previous.backupConsents || []).find(consent => consent.approval.payload.communityId === p?.communityId), parsed = inspectDiagram(previous.xml); // NEW
    if (proposal.kind !== 'backup-policy' || !p || p.version !== 1 || p.kind !== 'backup-approval' || p.shareId !== canvas.shareId || p.diagramId !== canvas.diagramId || p.role !== 'community-coordinator') throw new Error('Invalid project backup approval scope.'); // NEW
    safeId(p.communityId); safeId(p.generation); // NEW
    if (update.detached === true) { // CHANGE: a verified detachment retires accepted approval even after its human signer loses authority.
        if (!existing || canonical(existing.approval) !== canonical(approval) || proposal.deviceId !== canvas.coordinatorDeviceId) throw new Error('Only the current coordinator may retire an accepted backup association.'); // CHANGE
        if (update.authorization) verifyCommunityProofAuthorization(update.authorization, update.communityProof, existing.entry, update.authorization.intent); // NEW
        const directory = backupDirectory(update.communityProof, existing.entry, canvas), binding = previous.community?.binding; // CHANGE
        verifyDirectoryProgress(existing, directory, update.communityProof, canvas); // CHANGE
        const associated = binding?.communityId === p.communityId && (p.bindingGeneration === undefined || binding.generation === p.bindingGeneration); // CHANGE
        const admitted = directory.state.gardens.some(garden => garden.anchor.shareId === canvas.shareId && garden.anchor.diagramId === canvas.diagramId && (p.bindingGeneration === undefined || garden.bindingGeneration === p.bindingGeneration)); // CHANGE
        if (associated && admitted || update.acceptance) throw new Error('A current garden association cannot be retired as detached.'); // CHANGE
        return { ...previous, backupConsents: previous.backupConsents.map(policy => policy === existing ? { ...policy, communityProof: update.communityProof, authorization: update.authorization, acceptance: null, eligible: false, detached: true } : policy) }; // CHANGE
    } // CHANGE
    const admin = canvas.members.find(member => member.deviceId === p.deviceId && parsed.store.users?.some(user => user.id === member.userId && user.admin && !user.disabled)); // NEW
    if (!(automaticBackupApproval(approval, canvas) || admin && verifyRecord(approval, admin.publicKey))) throw new Error('Current project-administrator approval is required for backup.'); // NEW
    if (p.automatic === true && canonical(existing?.approval) !== canonical(approval) && (proposal.deviceId !== canvas.coordinatorDeviceId || p.deviceId !== canvas.coordinatorDeviceId)) throw new Error('Only the current coordinator may establish automatic community backup.'); // CHANGE
    const revision = p.revision ?? 0, priorRevision = existing?.approval.payload.revision ?? 0; // CHANGE: previously accepted development data starts at revision zero.
    const sameApproval = existing && canonical(existing.approval) === canonical(approval); // CHANGE
    if (!Number.isSafeInteger(revision) || revision < 0 || existing && !sameApproval && (revision !== priorRevision + 1 || proposal.deviceId !== p.deviceId)) throw new Error('Backup approval regressed, diverged or lacks its administrator relay.'); // CHANGE
    const policies = (previous.backupConsents || []).filter(consent => consent.approval.payload.communityId !== p.communityId); // NEW
    const binding = previous.community?.binding; // CHANGE
    if (p.bindingGeneration !== undefined) safeId(p.bindingGeneration); // CHANGE
    const associated = binding?.communityId === p.communityId && binding.generation === p.bindingGeneration; // CHANGE
    if (!sameApproval && p.bindingGeneration !== undefined && !associated) throw new Error('Backup approval belongs to a different garden association.'); // CHANGE
    if (existing?.detached && sameApproval) throw new Error('The backup approval ended when the garden detached.'); // CHANGE
    if (p.enabled === false) { // CHANGE
        if (proposal.deviceId !== p.deviceId) throw new Error('Invalid backup revocation relay.'); // CHANGE
        return { ...previous, backupConsents: [...policies, { approval, acceptance: null, eligible: false }] }; // CHANGE: retain the signed revocation as the approval floor across restart.
    } // CHANGE
    if (p.enabled !== true || update.entry?.id !== p.communityId || update.entry.genesisHash !== p.generation) throw new Error('Backup approval does not identify the trusted directory generation.'); // NEW
    if (update.authorization) { if (update.authorization.intent?.selection?.shareId !== canvas.shareId || update.authorization.intent.selection.diagramId !== canvas.diagramId) throw new Error('Directory authorization has a different project scope.'); verifyCommunityProofAuthorization(update.authorization, update.communityProof, update.entry, update.authorization.intent); } // NEW
    const directory = backupDirectory(update.communityProof, update.entry, canvas); // CHANGE
    const receiving = directory.selected ? directory.selected.candidate(directory.coordinator.deviceId) : communityCoordinatorCandidates({ members: communityDevices(directory.state) }, directory.state).find(device => device.deviceId === directory.coordinator.deviceId && device.publicKey === directory.coordinator.publicKey); // CHANGE
    const eligible = !!receiving && receiving.source !== 'hosted'; // NEW // CHANGE
    if (sameApproval) verifyDirectoryProgress(existing, directory, update.communityProof, canvas); // CHANGE
    const admitted = directory.state.gardens.some(garden => garden.anchor.shareId === canvas.shareId && garden.anchor.diagramId === canvas.diagramId && garden.anchor.genesisCoordinatorPublicKey === (canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey) && garden.bindingGeneration === p.bindingGeneration); // CHANGE
    if (p.bindingGeneration !== undefined && (!associated || !admitted)) { // CHANGE
        if (!sameApproval || update.acceptance || proposal.deviceId !== canvas.coordinatorDeviceId) throw new Error('Backup requires a current admitted garden association.'); // CHANGE
        return { ...previous, backupConsents: [...policies, { ...existing, communityProof: update.communityProof, acceptance: null, eligible: false, detached: true }] }; // CHANGE
    } // CHANGE
    const consent = { approval, acceptance: update.acceptance, entry: update.entry, communityProof: update.communityProof, ...(update.authorization ? { authorization: update.authorization } : {}), role: { ...directory.coordinator, epoch: directory.epoch, ...(receiving?.source ? { source: receiving.source } : {}) }, eligible: false }; // NEW
    const acceptance = update.acceptance?.payload; // NEW
    if (existing?.role?.deviceId === directory.coordinator.deviceId && sameApproval && existing.acceptance && update.acceptance && (acceptance?.revision < existing.acceptance.payload.revision || acceptance?.revision === existing.acceptance.payload.revision && canonical(existing.acceptance) !== canonical(update.acceptance))) throw new Error('Backup consent regressed or diverged.'); // CHANGE
    if (acceptance?.kind === 'backup-acceptance' && acceptance.version === 1 && Number.isSafeInteger(acceptance.revision) && acceptance.revision > 0 && acceptance.approvalHash === digest(canonical(approval)) && acceptance.deviceId === directory.coordinator.deviceId && verifyRecord(update.acceptance, directory.coordinator.publicKey) && typeof acceptance.enabled === 'boolean') { // CHANGE
        if (acceptance.enabled && eligible) { verifyBackupConsent(consent, canvas, previous.xml); consent.eligible = true; } // NEW
    } else if (update.acceptance) throw new Error('Backup consent does not belong to the current directory coordinator.'); // NEW
    policies.push(consent); return { ...previous, backupConsents: policies }; // NEW
} // NEW

/** A replacement consent or detachment must extend the last accepted directory proof. */ // CHANGE
function verifyDirectoryProgress(existing, directory, proof, canvas) { // CHANGE
    const old = backupDirectory(existing.communityProof, existing.entry, canvas); // CHANGE
    const parents = directory.selected ? directory.selected.role.parents || [] : (proof.ancestry || []).map(frame => frame.transition.payload.parent); // NEW
    if (old.epoch === directory.epoch ? directory.head.sequence < old.head.sequence || directory.head.sequence === old.head.sequence && directory.head.hash !== old.head.hash : !parents.some(parent => parent.epoch === old.epoch && (parent.sequence > old.head.sequence || parent.sequence === old.head.sequence && parent.hash === old.head.hash))) throw new Error('Backup directory evidence regressed or diverged.'); // CHANGE
} // CHANGE
