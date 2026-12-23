/** Coordinator eligibility and health are independent of human editing permissions and wall clocks. */ // NEW
import { canonical, digest, inspectDiagram, safeId, signRecord, verifyRecord, SYNC_PROTOCOL, hasCanvasAccess } from './trellis-share-protocol.js'; // CHANGE
import { permissionSnapshot, permissions } from './trellis-permission-policy.js'; // NEW
import { preparedProjectAuthority, preparedProjectAuthorityRecord, preparedProjectAuthorityView } from './trellis-proof-repository.js'; // CHANGE

import { rankCoordinationCandidates, coordinationSnapshotHash } from './trellis-coordination-state.js'; // NEW
import { hostedCandidate, hostingScope } from './trellis-hosting-policy.js'; // NEW

import '../../drawio/src/main/webapp/js/trellis-authority-rules.js'; // NEW
const authorityRules = globalThis.TrellisAuthorityRules.create({ canonical, digest, safeId, verifyRecord, requiredCoordinatorExtensions, coordinatorCandidates, coordinationSnapshotHash }); // NEW

export const TAKEOVER_DELAY_MS = 60000; // NEW
export const QUIT_HANDOFF_MS = 30000; // NEW
export const COORDINATION_VERSION = 1; // NEW
/** Authenticate automatic association-bound backup approval against the accepted coordinator lineage. */ // CHANGE
export function automaticBackupApproval(approval, canvas) { // CHANGE
    const p = approval?.payload; // CHANGE
    if (p?.automatic !== true || p.role !== 'community-coordinator' || p.enabled !== true || !p.bindingGeneration) return false; // CHANGE
    if (p.projectAuthority) { try { const verified = preparedProjectAuthority(p.projectAuthority, canvas).authority; return verified.coordinatorDeviceId === p.deviceId && verifyRecord(approval, verified.coordinatorPublicKey); } catch (error) { if (error.code === 'PROOF_PENDING') return false; throw error; } } // NEW: historical approval uses its independently pinned immutable signer proof.
    const signers = [{ deviceId: canvas.coordinatorDeviceId, publicKey: canvas.coordinatorPublicKey }, ...(canvas.coordinatorHistory || []), ...((canvas.coordinatorAncestry || []).length ? [{ deviceId: canvas.coordinatorAncestry[0].authority.payload.deviceId, publicKey: canvas.genesisCoordinatorPublicKey }] : []), ...(canvas.coordinatorAncestry || []).map(frame => ({ deviceId: frame.transition.payload.successorDeviceId, publicKey: frame.transition.payload.successorPublicKey }))]; // CHANGE
    return signers.some(signer => signer.deviceId === p.deviceId && signer.publicKey && verifyRecord(approval, signer.publicKey)); // CHANGE
} // CHANGE

/** Backup consent is scoped to this project, community generation and exact receiving device key. */ // NEW
export function verifyBackupConsent(consent, canvas, xml) { // NEW
    if (consent?.role?.source === 'hosted') throw new Error('Hosted community authority does not authorize project replication.'); // NEW
    const approval = consent?.approval, acceptance = consent?.acceptance, p = approval?.payload, a = acceptance?.payload; // NEW
    const admin = canvas.members.find(member => member.deviceId === p?.deviceId), parsed = inspectDiagram(xml); // NEW
    if (!p || p.kind !== 'backup-approval' || p.version !== COORDINATION_VERSION || p.shareId !== canvas.shareId || p.diagramId !== canvas.diagramId || !(automaticBackupApproval(approval, canvas) || parsed.store.users?.some(user => user.id === admin?.userId && user.admin && !user.disabled) && verifyRecord(approval, admin.publicKey))) throw new Error('Project-administrator approval is required for community backup.'); // NEW
    safeId(p.communityId); safeId(p.generation); // CHANGE
    const selected = p.role === 'community-coordinator' ? consent.role : { deviceId: p.backupDeviceId, publicKey: p.backupPublicKey }; safeId(selected?.deviceId); // CHANGE: accepted role evidence follows directory succession, while each receiving device must consent.
    if (typeof selected.publicKey !== 'string' || p.enabled !== true || a?.kind !== 'backup-acceptance' || a.version !== COORDINATION_VERSION || a.approvalHash !== digest(canonical(approval)) || a.enabled !== true && p.role === 'community-coordinator' || a.deviceId !== selected.deviceId || !verifyRecord(acceptance, selected.publicKey)) throw new Error('The selected community coordinator must consent to backup.'); // CHANGE
    return { deviceId: selected.deviceId, publicKey: selected.publicKey, communityId: p.communityId, generation: p.generation, rank: 1 }; // CHANGE
} // NEW
/** Accepted backup participation permits replication before the device can attest readiness for succession. */ // NEW
export function backupReplicationPeers(canvas, state) { // NEW
    const peers = new Map(); // NEW
    for (const consent of state.backupConsents || []) { // NEW
        if (!consent.eligible || consent.detached) continue; // NEW
        try { const peer = verifyBackupConsent(consent, canvas, state.xml); peers.set(peer.deviceId, peer); } catch (_) { /* Revoked or malformed participation never configures project transport. */ } // NEW
    } const host = hostedCandidate(state.coordination?.hosting, hostingScope(canvas), state.coordination?.at || 0); if (host) peers.set(host.deviceId, host); return [...peers.values()]; // CHANGE
} // NEW
/** Eligibility uses accepted personal grants on whole gardens, independently of editing authority. */ // CHANGE
export function coordinatorCandidates(canvas, xml, backupConsents = [], state = { coordination: canvas.coordinationState, backupConsents }) { // NEW
    const parsed = inspectDiagram(xml), snapshot = permissionSnapshot(parsed), gardens = Object.values(snapshot.cells).filter(permissions.wholeGarden); // CHANGE
    const appointed = new Set(gardens.flatMap(permissions.coordinationGrantees)); // CHANGE
    const candidates = []; // NEW
    for (const member of canvas.members) { // NEW
        const user = parsed.store.users?.find(user => user.id === member.userId && !user.disabled); if (!user || state.coordination && !hasCanvasAccess(parsed, user.id, state.coordination.at)) continue; // CHANGE // NEW
        // Running the private project journal grants access to its vault. An area grant
        // alone can never authorize a device for that role on a project-owned garden.
        if (parsed.store.projectOwnership === 1 && !user.admin) continue;
        let rank = appointed.has(user.id) ? 2 : 0; // CHANGE
        if (gardens.some(garden => garden.attributes.trellis_owner_user_id === user.id)) rank = 3; // CHANGE
        if (user.admin) rank = 4;
        if (!rank && state.coordination?.approvals?.[member.deviceId]?.userId === user.id) rank = 2; // NEW // CHANGE
        if (rank) candidates.push({ ...member, rank, ...(state.coordination ? { source: 'project', roles: [user.admin ? (parsed.store.projectOwnership === 1 ? 'Project Owner' : 'Project admin') : gardens.some(garden => garden.attributes.trellis_owner_user_id === user.id) ? 'Garden owner' : appointed.has(user.id) ? 'Appointed coordinator' : 'Admin-approved backup'] } : {}) }); // NEW
    } // NEW
    for (const consent of backupConsents) { if (consent.eligible === false) continue; try { const candidate = verifyBackupConsent(consent, canvas, xml); if (!candidates.some(item => item.deviceId === candidate.deviceId)) candidates.push({ ...candidate, ...(state.coordination ? { source: 'community', roles: ['Community backup'] } : {}) }); } catch (_) { /* Revoked administrator approval removes backup eligibility without blocking other candidates. */ } } // CHANGE
    const host = hostedCandidate(state.coordination?.hosting, hostingScope(canvas), state.coordination?.at || 0); // NEW
    if (host && !candidates.some(candidate => candidate.deviceId === host.deviceId)) candidates.push(host); // NEW
    candidates.sort((a, b) => b.rank - a.rank || (a.deviceId < b.deviceId ? -1 : a.deviceId > b.deviceId ? 1 : 0)); // CHANGE
    return rankCoordinationCandidates(candidates, state, state.coordination?.at); // NEW // NEW
} // NEW
/** Community directory attestation belongs only to devices of current human administrators. */ // CHANGE
export function communityCoordinatorCandidates(canvas, state) { // CHANGE
    const candidates = canvas.members.filter(member => !member.mobile && state.administrators.includes(member.userId)).map(member => ({ ...member, rank: 4, ...(state.coordination ? { source: 'project' } : {}) })).sort((a, b) => a.deviceId < b.deviceId ? -1 : a.deviceId > b.deviceId ? 1 : 0); // CHANGE: phone participation never makes a phone a coordinator.
    const scope = state.coordination?.hosting?.offer.payload.scope, host = scope && hostedCandidate(state.coordination.hosting, { kind: 'community', id: state.community.id, anchor: canvas.genesisHash || scope.anchor }, state.coordination.at); // NEW
    if (host) candidates.push(host); return rankCoordinationCandidates(candidates, state, state.coordination?.at); // NEW
} // CHANGE
/** Derive device bindings from the directory's accepted garden evidence, checking cross-garden ambiguity. */ // CHANGE
export function communityDevices(state) { // CHANGE
    const members = new Map(); // CHANGE
    const active = state.gardens.flatMap(garden => { const proof = state.evidence.get(garden.anchor.shareId); return proof && !proof.payload.deleted && proof.payload.binding?.communityId === state.community?.id && proof.payload.binding.generation === garden.bindingGeneration ? [{ proof, garden }] : []; }); // CHANGE: detached source records cannot keep devices authorized through another garden's membership.
    for (const { proof } of active) for (const member of proof.payload.members) if (state.members.has(member.identityId)) for (const device of member.devices) { // CHANGE
        const explicit = Object.hasOwn(state.explicitMembers || {}, member.identityId) ? state.explicitMembers[member.identityId] : null; // NEW
        if (explicit && !explicit.devices.some(approved => approved.deviceId === device.deviceId && approved.publicKey === device.publicKey)) continue; // NEW
        const previous = members.get(device.deviceId); // CHANGE
        if (previous && (previous.publicKey !== device.publicKey || previous.userId !== member.identityId)) throw new Error('Community device has conflicting identity bindings.'); // CHANGE
        members.set(device.deviceId, { deviceId: device.deviceId, userId: member.identityId, publicKey: device.publicKey }); // CHANGE
    } // CHANGE
    for (const [identityId, member] of Object.entries(state.explicitMembers || {})) if (state.members.has(identityId)) for (const device of member.devices) { // NEW
        const previous = members.get(device.deviceId); // NEW
        if (previous && (previous.publicKey !== device.publicKey || previous.userId !== identityId)) throw new Error('Community device has conflicting identity bindings.'); // NEW
        members.set(device.deviceId, { deviceId: device.deviceId, userId: identityId, publicKey: device.publicKey, ...(device.mobile ? { mobile: true } : {}) }); // CHANGE
    } // NEW
    for (const { proof, garden } of active) { // CHANGE: project coordinators and accepted successors relay routing as systems, without receiving personal community roles.
        const p = proof.payload; // CHANGE
        if (!garden || p.binding?.communityId !== state.community?.id || p.binding.generation !== garden.bindingGeneration || p.deleted) continue; // NEW
        const authority = projectAuthorityRecord(p.coordination).payload, candidates = [...authority.candidates, { deviceId: authority.deviceId, publicKey: p.descriptor.coordinatorPublicKey }]; // NEW
        for (const device of candidates) { const previous = members.get(device.deviceId); if (previous && previous.publicKey !== device.publicKey) throw new Error('Community coordinator has conflicting device keys.'); if (!previous) members.set(device.deviceId, { deviceId: device.deviceId, publicKey: device.publicKey, userId: 'coordination' }); } // NEW
    } // NEW
    const hosted = state.coordination?.hosting, scope = hosted?.offer.payload.scope; // NEW
    const host = scope && hostedCandidate(hosted, { kind: 'community', id: state.community.id, anchor: scope.anchor }, state.coordination.at); // NEW
    if (host) { if (members.has(host.deviceId)) throw new Error('Hosted identity conflicts with a member computer.'); members.set(host.deviceId, { ...host, userId: 'coordination' }); } // NEW
    return [...members.values()]; // CHANGE
} // CHANGE

/** Computers receiving the directory are distinct from the bootstrap addresses
 * published inside garden files. Phones use the participant gateway. */
export function communityDirectoryDevices(state) {
    return communityDevices(state)
        .filter(device => !device.mobile && (state.members.has(device.userId) || device.source === 'hosted'))
        .map(device => device.deviceId);
}
/** Call response only after validating a response to a fresh challenge from the pinned coordinator. */ // NEW
export function createCoordinatorHealth({ monotonic = () => performance.now() } = {}) { // NEW
    let coordinator = null, observedAt = monotonic(); // NEW
    return { // NEW
        select(deviceId) { if (coordinator !== deviceId) { coordinator = deviceId; observedAt = monotonic(); } }, // NEW
        response(deviceId) { if (deviceId === coordinator) observedAt = monotonic(); }, // NEW
        unavailableFor() { return Math.max(0, monotonic() - observedAt); }, // NEW
        canTakeOver() { return monotonic() - observedAt >= TAKEOVER_DELAY_MS; } // NEW
    }; // NEW
} // NEW
/** A healthy incumbent remains preferred; connectivity observations alone are not health evidence. */ // NEW
export function chooseCoordinator(candidates, incumbent, healthy, available) { // NEW
    if (healthy && candidates.some(candidate => candidate.deviceId === incumbent)) return candidates.find(candidate => candidate.deviceId === incumbent); // NEW
    return candidates.find(candidate => candidate.deviceId !== incumbent && available.has(candidate.deviceId)) || null; // CHANGE: a nonresponsive incumbent cannot block an otherwise ready successor. // NEW
} // NEW
const position = state => ({ epoch: state.epoch, sequence: state.sequence, hash: state.headHash }); // NEW
/** Domain use is durable project state, independent of whichever client currently attempts succession. */ // NEW
export function requiredCoordinatorExtensions(state, canvas) { // CHANGE
    const fulfillment = state.exchangeRecords?.['farm-settings'] || Object.values(state.state?.exchangeListings || {}).some(row=>row.fulfillment) || [...((state.state?.evidence || state.evidence) instanceof Map ? (state.state?.evidence || state.evidence).values() : [])].some(row=>row?.payload?.fulfillment);
    return { communityMembership: 1, fieldProcessing: 1, ...(fulfillment ? { fulfillment: 1 } : {}), ...((state.offerInquiryProtocol || state.state?.offerInquiryProtocol) ? { offerInquiries: 1 } : {}), ...(Math.max(state.memberMessagingProtocol || 0, state.state?.memberMessagingProtocol || 0) >= 4 || state.inquiryAttachmentProtocol || state.state?.inquiryAttachmentProtocol ? { messageAttachments: 1 } : {}), ...(Object.values(state.explicitMembers || state.state?.explicitMembers || {}).some(member => member.devices?.some(device => device.mobile)) ? { mobileParticipation: 1, mobileCoordination: 1 } : {}), ...(Object.keys(state.publications || state.state?.publications || {}).length ? { publicDiscovery: 1 } : {}), ...((state.coordination || state.state?.coordination) ? { coordinationPolicy: 1 } : {}), ...((state.coordination?.hosting || state.state?.coordination?.hosting) ? { hostedCoordination: 1 } : {}), ...(Object.values(state.exchangeRecords || {}).some(head => head.procurement || head.csa?.availability) || Object.values(state.state?.exchangeListings || {}).some(row => row.type === 'catalogue' || row.cropAvailability !== undefined) ? { procurement: 2 } : {}), ...((state.memberDirectoryProtocol || state.state?.memberDirectoryProtocol) ? { memberDirectory: 1 } : {}), ...(Math.max(state.memberMessagingProtocol || 0, state.state?.memberMessagingProtocol || 0) >= 3 ? { memberNames: 3 } : {}), ...(state.changeReviews?.version === 1 ? { changeReviews: 1 } : {}), ...((state.journalProtocol || state.state?.journalProtocol) ? { journals: 1 } : {}), ...((state.eventsProtocol || state.state?.eventsProtocol || [...((state.state?.evidence || state.evidence) instanceof Map ? (state.state?.evidence || state.evidence).values() : [])].some(record => record.payload?.events?.journalPublishedRoot)) ? { eventsCourses: 1 } : {}), ...(state.personalProfileProtocol === 1 ? { personalProfiles: 1 } : {}), ...(Math.max(state.memberMessagingProtocol || 0, state.state?.memberMessagingProtocol || 0) >= 2 ? { memberEditing: 2 } : {}), ...((state.memberMessagingProtocol || state.state?.memberMessagingProtocol || Object.keys(state.memberMessageMemberships || state.state?.memberMessageMemberships || {}).length || Object.keys(state.memberMessageDeviceMemberships || state.state?.memberMessageDeviceMemberships || {}).length) ? { memberMessaging: 1 } : {}), ...(state.csaSeasonProtocol === 1 ? { csaSeasons: 2 } : {}), ...(state.csaCalendarProtocol === 1 ? { csaCalendar: 1 } : {}), ...(state.ownerSettlementProtocol === 1 ? { ownerSettlements: 1 } : {}), ...(state.ownerAccountingProtocol === 1 ? { ownerAccounting: 1 } : {}), ...(state.seedRequestProtocol === 1 ? { seedRequests: 1, seedRequestRecovery: 1 } : {}), ...(state.seedRequestWithdrawalProtocol === 1 ? { seedRequestWithdrawal: 1 } : {}), ...(state.ownerWorkspaceProtocol >= 2 ? { ownerWorkspaces: 2 } : {}), ...(state.ownerWorkspaceProtocol === 3 ? { projectOwnership: 1 } : {}), ...(state.exchangeVault?.keyFormat === 2 ? { boundedExchange: 1 } : {}), ...(state.ownerInventoryProtocol || state.backupConsents?.some(policy => policy.approval.payload.automatic === true) ? { ownerInventories: 1 } : {}), ...(state.exchangeSubmissionProtocol ? { exchangeInbox: state.exchangeSubmissionProtocol } : {}), ...(state.state?.exchangeDirectoryProtocol ? { exchangeDirectory: state.state.exchangeDirectoryProtocol } : {}), ...(state.inventoryProtocol ? { inventory: state.inventoryProtocol } : {}), ...(state.exchangeProtocol ? { privateCoordination: state.exchangeProtocol } : {}), ...(state.state?.exchangeDiscoveryProtocol ? { exchangeDiscovery: state.state.exchangeDiscoveryProtocol } : {}), ...(canvas?.retiredMembers?.some(member => member.identityRevocation) ? { deviceRevocation: 1 } : {}) }; // CHANGE
} // NEW
/** Construct a successor's readiness proof after it has independently verified the exact predecessor checkpoint. */ // NEW
export function coordinatorReadiness(canvas, state, checkpointId, successor, privateKey, extensions = SYNC_PROTOCOL.coordinatorExtensions) { // CHANGE
    return signRecord({ version: COORDINATION_VERSION, kind: 'coordinator-ready', shareId: canvas.shareId, diagramId: canvas.diagramId, parent: position(state), checkpointId, deviceId: successor.deviceId, publicKey: successor.publicKey, extensions: { ...extensions } }, privateKey); // CHANGE
} // NEW
/** Verify an epoch transition only against externally verified predecessor state, never its own claimed authority. */ // NEW
export function verifyCoordinatorTransition(...args) { return authorityRules.verifyCoordinatorTransition(...args); } // CHANGE: one shared authority reducer. // NEW
/** Stable sibling ordering does not use edit counts, arrival order or timestamps. Descendants are selected recursively. */ // NEW
export function compareCoordinatorTransitions(left, right) { // NEW
    if (canonical(left.parent) !== canonical(right.parent)) throw new Error('Compare transitions from the same verified parent.'); // NEW
    return (left.successionOrder !== undefined && right.successionOrder !== undefined ? left.successionOrder - right.successionOrder : right.rank - left.rank) || (left.deviceId < right.deviceId ? -1 : left.deviceId > right.deviceId ? 1 : left.epoch < right.epoch ? -1 : left.epoch > right.epoch ? 1 : 0); // NEW
} // NEW
/** Compact state attestation carries no project XML; its signer is an already trusted checkpoint attestor. */ // CHANGE
export function projectAuthority(canvas, state, checkpointId, deviceId, privateKey) { // CHANGE
    return signRecord({ version: COORDINATION_VERSION, kind: 'project-authority', shareId: canvas.shareId, diagramId: canvas.diagramId, deviceId, parent: position(state), checkpointId, requiredExtensions: requiredCoordinatorExtensions(state, canvas), membershipVersion: canvas.membershipVersion || 0, members: canvas.members, retiredMembers: canvas.retiredMembers || [], ...(state.coordination ? { coordinationSnapshot: coordinationSnapshotHash(state) } : {}), candidates: coordinatorCandidates(canvas, state.xml, state.backupConsents || canvas.backupConsents || [], state) }, privateKey); // CHANGE
} // CHANGE
/** Verify successive eligibility attestations from the original trust anchor, without replaying project archives. */ // CHANGE
export function verifyProjectAuthority(evidence, anchor) { // CHANGE
    if (evidence?.version === 2) return preparedProjectAuthority(evidence, anchor).authority; // NEW
    return verifyProjectAuthorityChain(evidence, anchor); // NEW
} // NEW
/** Return one current signed attestation; never expand its succession graph. */ // NEW
export function projectAuthorityRecord(evidence) { return evidence?.version === 2 ? preparedProjectAuthorityRecord(evidence) : evidence?.authority; } // NEW
/** Historical operations request an exact epoch; absence of its loaded proof is pending rather than revocation. */ // NEW
export function projectAuthorityParent(evidence, epoch) { // NEW
    const current = projectAuthorityRecord(evidence)?.payload; if (current?.parent.epoch === epoch) return current; // NEW
    if (evidence?.version !== 2) return evidence.ancestry.map(frame => frame.authority.payload).find(parent => parent.parent.epoch === epoch); // NEW
    const view = preparedProjectAuthorityView(evidence), parent = view.parents.find(parent => parent.parent.epoch === epoch); // CHANGE
    if (!parent) throw Object.assign(new Error(view.requiredEpochs.includes(epoch) ? 'Historical project authority belongs to a different branch.' : 'Required historical project authority has not been resolved.'), { code: view.requiredEpochs.includes(epoch) ? 'PROOF_CONTRADICTION' : 'PROOF_PENDING' }); return parent; // CHANGE
} // NEW
/** The asynchronous verifier alone supplies a previously pinned and verified continuation role. */ // NEW
export function verifyProjectAuthorityChain(...args) { return authorityRules.verifyProjectAuthorityChain(...args); } // CHANGE: one shared authority reducer. // CHANGE
