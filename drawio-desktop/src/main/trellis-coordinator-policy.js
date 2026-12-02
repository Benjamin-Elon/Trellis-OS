/** Coordinator eligibility and health are independent of human editing permissions and wall clocks. */ // NEW
import { canonical, digest, inspectDiagram, safeId, signRecord, verifyRecord, SYNC_PROTOCOL, hasCanvasAccess } from './trellis-share-protocol.js'; // CHANGE
import { permissionSnapshot, permissions } from './trellis-permission-policy.js'; // NEW
import { preparedProjectAuthority, preparedProjectAuthorityRecord, preparedProjectAuthorityView } from './trellis-proof-repository.js'; // CHANGE

import { rankCoordinationCandidates, coordinationSnapshotHash } from './trellis-coordination-state.js'; // NEW
import { hostedCandidate, hostingScope } from './trellis-hosting-policy.js'; // NEW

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
        let rank = appointed.has(user.id) ? 2 : 0; // CHANGE
        if (gardens.some(garden => garden.attributes.trellis_owner_user_id === user.id)) rank = 3; // CHANGE
        if (user.admin) rank = 4;
        if (!rank && state.coordination?.approvals?.[member.deviceId]?.userId === user.id) rank = 2; // NEW // CHANGE
        if (rank) candidates.push({ ...member, rank, ...(state.coordination ? { source: 'project', roles: [user.admin ? 'Project admin' : gardens.some(garden => garden.attributes.trellis_owner_user_id === user.id) ? 'Garden owner' : appointed.has(user.id) ? 'Appointed coordinator' : 'Admin-approved backup'] } : {}) }); // NEW
    } // NEW
    for (const consent of backupConsents) { if (consent.eligible === false) continue; try { const candidate = verifyBackupConsent(consent, canvas, xml); if (!candidates.some(item => item.deviceId === candidate.deviceId)) candidates.push({ ...candidate, ...(state.coordination ? { source: 'community', roles: ['Community backup'] } : {}) }); } catch (_) { /* Revoked administrator approval removes backup eligibility without blocking other candidates. */ } } // CHANGE
    const host = hostedCandidate(state.coordination?.hosting, hostingScope(canvas), state.coordination?.at || 0); // NEW
    if (host && !candidates.some(candidate => candidate.deviceId === host.deviceId)) candidates.push(host); // NEW
    candidates.sort((a, b) => b.rank - a.rank || (a.deviceId < b.deviceId ? -1 : a.deviceId > b.deviceId ? 1 : 0)); // CHANGE
    return rankCoordinationCandidates(candidates, state, state.coordination?.at); // NEW // NEW
} // NEW
/** Community directory attestation belongs only to devices of current human administrators. */ // CHANGE
export function communityCoordinatorCandidates(canvas, state) { // CHANGE
    const candidates = canvas.members.filter(member => state.administrators.includes(member.userId)).map(member => ({ ...member, rank: 4, ...(state.coordination ? { source: 'project' } : {}) })).sort((a, b) => a.deviceId < b.deviceId ? -1 : a.deviceId > b.deviceId ? 1 : 0); // CHANGE
    const scope = state.coordination?.hosting?.offer.payload.scope, host = scope && hostedCandidate(state.coordination.hosting, { kind: 'community', id: state.community.id, anchor: canvas.genesisHash || scope.anchor }, state.coordination.at); // NEW
    if (host) candidates.push(host); return rankCoordinationCandidates(candidates, state, state.coordination?.at); // NEW
} // CHANGE
/** Derive device bindings from the directory's accepted garden evidence, checking cross-garden ambiguity. */ // CHANGE
export function communityDevices(state) { // CHANGE
    const members = new Map(); // CHANGE
    const active = state.gardens.flatMap(garden => { const proof = state.evidence.get(garden.anchor.shareId); return proof && !proof.payload.deleted && proof.payload.binding?.communityId === state.community?.id && proof.payload.binding.generation === garden.bindingGeneration ? [{ proof, garden }] : []; }); // CHANGE: detached source records cannot keep devices authorized through another garden's membership.
    for (const { proof } of active) for (const member of proof.payload.members) if (state.members.has(member.identityId)) for (const device of member.devices) { // CHANGE
        const previous = members.get(device.deviceId); // CHANGE
        if (previous && (previous.publicKey !== device.publicKey || previous.userId !== member.identityId)) throw new Error('Community device has conflicting identity bindings.'); // CHANGE
        members.set(device.deviceId, { deviceId: device.deviceId, userId: member.identityId, publicKey: device.publicKey }); // CHANGE
    } // CHANGE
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
    return { ...((state.coordination || state.state?.coordination) ? { coordinationPolicy: 1 } : {}), ...((state.coordination?.hosting || state.state?.coordination?.hosting) ? { hostedCoordination: 1 } : {}), ...(Object.values(state.exchangeRecords || {}).some(head => head.procurement || head.csa?.availability) || Object.values(state.state?.exchangeListings || {}).some(row => row.type === 'catalogue' || row.cropAvailability !== undefined) ? { procurement: 1 } : {}), ...((state.memberDirectoryProtocol || state.state?.memberDirectoryProtocol) ? { memberDirectory: 1 } : {}), ...(Math.max(state.memberMessagingProtocol || 0, state.state?.memberMessagingProtocol || 0) >= 3 ? { memberNames: 3 } : {}), ...(state.changeReviews?.version === 1 ? { changeReviews: 1 } : {}), ...((state.journalProtocol || state.state?.journalProtocol) ? { journals: 1 } : {}), ...((state.eventsProtocol || state.state?.eventsProtocol || [...((state.state?.evidence || state.evidence) instanceof Map ? (state.state?.evidence || state.evidence).values() : [])].some(record => record.payload?.events?.journalPublishedRoot)) ? { eventsCourses: 1 } : {}), ...(state.personalProfileProtocol === 1 ? { personalProfiles: 1 } : {}), ...(Math.max(state.memberMessagingProtocol || 0, state.state?.memberMessagingProtocol || 0) >= 2 ? { memberEditing: 2 } : {}), ...((state.memberMessagingProtocol || state.state?.memberMessagingProtocol || Object.keys(state.memberMessageMemberships || state.state?.memberMessageMemberships || {}).length || Object.keys(state.memberMessageDeviceMemberships || state.state?.memberMessageDeviceMemberships || {}).length) ? { memberMessaging: 1 } : {}), ...(state.csaSeasonProtocol === 1 ? { csaSeasons: 2 } : {}), ...(state.csaCalendarProtocol === 1 ? { csaCalendar: 1 } : {}), ...(state.ownerSettlementProtocol === 1 ? { ownerSettlements: 1 } : {}), ...(state.ownerAccountingProtocol === 1 ? { ownerAccounting: 1 } : {}), ...(state.seedRequestProtocol === 1 ? { seedRequests: 1, seedRequestRecovery: 1 } : {}), ...(state.seedRequestWithdrawalProtocol === 1 ? { seedRequestWithdrawal: 1 } : {}), ...(state.ownerWorkspaceProtocol === 2 ? { ownerWorkspaces: 2 } : {}), ...(state.exchangeVault?.keyFormat === 2 ? { boundedExchange: 1 } : {}), ...(state.ownerInventoryProtocol || state.backupConsents?.some(policy => policy.approval.payload.automatic === true) ? { ownerInventories: 1 } : {}), ...(state.exchangeSubmissionProtocol ? { exchangeInbox: state.exchangeSubmissionProtocol } : {}), ...(state.state?.exchangeDirectoryProtocol ? { exchangeDirectory: state.state.exchangeDirectoryProtocol } : {}), ...(state.inventoryProtocol ? { inventory: state.inventoryProtocol } : {}), ...(state.exchangeProtocol ? { privateCoordination: state.exchangeProtocol } : {}), ...(state.state?.exchangeDiscoveryProtocol ? { exchangeDiscovery: state.state.exchangeDiscoveryProtocol } : {}), ...(canvas?.retiredMembers?.some(member => member.identityRevocation) ? { deviceRevocation: 1 } : {}) }; // CHANGE
} // NEW
/** Construct a successor's readiness proof after it has independently verified the exact predecessor checkpoint. */ // NEW
export function coordinatorReadiness(canvas, state, checkpointId, successor, privateKey, extensions = SYNC_PROTOCOL.coordinatorExtensions) { // CHANGE
    return signRecord({ version: COORDINATION_VERSION, kind: 'coordinator-ready', shareId: canvas.shareId, diagramId: canvas.diagramId, parent: position(state), checkpointId, deviceId: successor.deviceId, publicKey: successor.publicKey, extensions: { ...extensions } }, privateKey); // CHANGE
} // NEW
/** Verify an epoch transition only against externally verified predecessor state, never its own claimed authority. */ // NEW
export function verifyCoordinatorTransition(record, { canvas, state, checkpointId, backupConsents = [], eligibleCandidates, requiredExtensions = requiredCoordinatorExtensions(state, canvas) }) { // CHANGE
    const p = record?.payload, candidates = eligibleCandidates || coordinatorCandidates(canvas, state.xml, state.backupConsents || backupConsents, state), successor = candidates.find(candidate => candidate.deviceId === p?.successorDeviceId); // CHANGE: eligibility belongs to the verified predecessor, including its then-current backup consent.
    if (!p || p.version !== COORDINATION_VERSION || p.kind !== 'coordinator-transition' || p.shareId !== canvas.shareId || p.diagramId !== canvas.diagramId || canonical(p.parent) !== canonical(position(state)) || p.checkpointId !== checkpointId || !successor || p.successorPublicKey !== successor.publicKey || p.rank !== successor.rank || !['planned', 'takeover'].includes(p.mode)) throw new Error('Invalid coordinator transition scope, parent or eligibility.'); // NEW
    if (p.authority && (!verifyRecord(p.authority, canvas.coordinatorPublicKey) || p.authority.payload.kind !== 'project-authority' || p.authority.payload.shareId !== canvas.shareId || p.authority.payload.diagramId !== canvas.diagramId || canonical(p.authority.payload.parent) !== canonical(p.parent) || p.authority.payload.checkpointId !== checkpointId)) throw new Error('Invalid predecessor authority attestation.'); // CHANGE
    if (successor.successionOrder !== undefined && (p.successionOrder !== successor.successionOrder || p.coordinationSnapshot !== (state.coordination ? coordinationSnapshotHash(state) : state.coordinationSnapshot || p.authority?.payload?.coordinationSnapshot))) throw new Error('Invalid accepted coordination ranking snapshot.'); // NEW
    if (p.withdraw && (p.mode !== 'planned' || requiredExtensions.coordinationPolicy !== 1)) throw new Error('Invalid voluntary coordinator withdrawal.'); // NEW
    const readiness = p.readiness?.payload; // NEW
    if (readiness?.kind !== 'coordinator-ready' || readiness.version !== COORDINATION_VERSION || readiness.shareId !== canvas.shareId || readiness.diagramId !== canvas.diagramId || canonical(readiness.parent) !== canonical(p.parent) || readiness.checkpointId !== checkpointId || readiness.deviceId !== successor.deviceId || readiness.publicKey !== successor.publicKey || !verifyRecord(p.readiness, successor.publicKey)) throw new Error('The successor has not verified this handoff checkpoint.'); // NEW
    if (readiness.extensions !== undefined && (!readiness.extensions || typeof readiness.extensions !== 'object' || Array.isArray(readiness.extensions) || Object.values(readiness.extensions).some(version => !Number.isSafeInteger(version) || version < 1))) throw new Error('Invalid coordinator extension readiness.'); // NEW
    if (Object.entries(requiredExtensions).some(([name, version]) => !readiness.extensions || !Object.hasOwn(readiness.extensions, name) || readiness.extensions[name] !== version)) throw new Error('The successor does not support this project’s required coordinator extensions.'); // CHANGE
    const signer = p.mode === 'planned' ? canvas.coordinatorPublicKey : successor.publicKey; // NEW
    if (p.authorDeviceId !== (p.mode === 'planned' ? canvas.coordinatorDeviceId : successor.deviceId) || !verifyRecord(record, signer)) throw new Error('Invalid coordinator transition authorization.'); // NEW
    return { epoch: 'epoch-' + digest(canonical(record)), deviceId: successor.deviceId, publicKey: successor.publicKey, rank: successor.rank, ...(successor.successionOrder === undefined ? {} : { successionOrder: successor.successionOrder }), parent: p.parent, record }; // NEW
} // NEW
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
export function verifyProjectAuthorityChain(evidence, anchor, trustedStart) { // CHANGE
    let publicKey = trustedStart?.publicKey || anchor.genesisCoordinatorPublicKey || anchor.coordinatorPublicKey, deviceId = trustedStart?.deviceId || null, epoch = trustedStart?.epoch || null, floor = trustedStart?.floor || 0, boundaryHash = trustedStart?.boundaryHash || null; const retirementFences = new Map((trustedStart?.retiredMembers || []).filter(member => member.identityRevocation).map(member => [canonical([member.deviceId, member.userId, member.identityRevocation.identityId]), member])); // CHANGE
    const verifyAuthority = record => { // CHANGE
        const p = record?.payload; // CHANGE
        if (p?.version !== COORDINATION_VERSION || p.kind !== 'project-authority' || p.shareId !== anchor.shareId || p.diagramId !== anchor.diagramId || !verifyRecord(record, publicKey) || !Number.isSafeInteger(p.parent?.sequence) || p.parent.sequence < 0 || !/^[a-f0-9]{64}$/.test(p.parent.hash) || !/^[a-f0-9]{64}$/.test(p.checkpointId) || !Number.isSafeInteger(p.membershipVersion) || p.membershipVersion < 0 || !Array.isArray(p.members) || !Array.isArray(p.candidates)) throw new Error('Invalid project authority attestation.'); // CHANGE
        if (p.requiredExtensions !== undefined && (!p.requiredExtensions || typeof p.requiredExtensions !== 'object' || Array.isArray(p.requiredExtensions) || Object.values(p.requiredExtensions).some(version => !Number.isSafeInteger(version) || version < 1))) throw new Error('Invalid required coordinator extensions.'); // NEW
        safeId(p.deviceId); safeId(p.parent.epoch); // CHANGE
        if (deviceId === null) { deviceId = p.deviceId; epoch = 'initial-' + deviceId; } // CHANGE
        if (p.deviceId !== deviceId || p.parent.epoch !== epoch || new Set(p.members.map(member => member.deviceId)).size !== p.members.length || new Set(p.candidates.map(member => member.deviceId)).size !== p.candidates.length) throw new Error('Project authority epoch or device bindings diverged.'); // CHANGE
        if (p.parent.sequence < floor || p.parent.sequence === floor && boundaryHash && p.parent.hash !== boundaryHash) throw new Error('Project authority regressed from its predecessor transition.'); // CHANGE
        for (const member of [...p.members, ...p.candidates]) { safeId(member.deviceId); if (typeof member.publicKey !== 'string' || !member.publicKey) throw new Error('Invalid authority device key.'); } // CHANGE
        const retiredMembers = p.retiredMembers || []; if (!Array.isArray(retiredMembers)) throw new Error('Invalid retired device authority.'); // NEW
        for (const member of retiredMembers) { // NEW
            safeId(member.deviceId); safeId(member.userId); safeId(member.epoch); // NEW
            if (typeof member.publicKey !== 'string' || !member.publicKey || !Number.isSafeInteger(member.acceptedThrough) || member.acceptedThrough < 0) throw new Error('Invalid retired device cutoff.'); // NEW
            if (member.identityRevocation) { // NEW
                safeId(member.identityRevocation.identityId); safeId(member.identityRevocation.revocationId); // NEW
                if (Object.keys(member.identityRevocation).some(key => !['identityId', 'revocationId'].includes(key)) || p.requiredExtensions?.deviceRevocation !== 1 || p.members.some(current => current.deviceId === member.deviceId && current.userId === member.userId)) throw new Error('Linked-device retirement requires enforcing coordinator support and excludes re-enrollment.'); // NEW
            } // NEW
        } // NEW
        for (const fence of retirementFences.values()) if (!retiredMembers.some(member => canonical(member) === canonical(fence))) throw new Error('Project authority dropped an accepted linked-device retirement.'); // NEW
        for (const member of retiredMembers.filter(member => member.identityRevocation)) retirementFences.set(canonical([member.deviceId, member.userId, member.identityRevocation.identityId]), member); // NEW
        for (const candidate of p.candidates) if (![1, 2, 3, 4].includes(candidate.rank) || candidate.rank > 1 && !p.members.some(member => member.deviceId === candidate.deviceId && member.publicKey === candidate.publicKey)) throw new Error('Invalid attested coordinator eligibility.'); // CHANGE
        return p; // CHANGE
    }; // CHANGE
    if (!evidence || !Array.isArray(evidence.ancestry)) throw new Error('Missing project authority ancestry.'); // CHANGE
    for (const frame of evidence.ancestry) { // CHANGE
        const p = verifyAuthority(frame.authority), canvas = { ...anchor, coordinatorDeviceId: deviceId, coordinatorPublicKey: publicKey, members: p.members }, state = { epoch, sequence: p.parent.sequence, headHash: p.parent.hash, coordinationSnapshot: p.coordinationSnapshot }; // CHANGE // CHANGE
        const transition = verifyCoordinatorTransition(frame.transition, { canvas, state, checkpointId: p.checkpointId, eligibleCandidates: p.candidates, requiredExtensions: p.requiredExtensions || {} }); // CHANGE
        epoch = transition.epoch; deviceId = transition.deviceId; publicKey = transition.publicKey; floor = transition.parent.sequence; boundaryHash = digest(canonical(frame.transition)); // CHANGE
    } // CHANGE
    const authority = verifyAuthority(evidence.authority); return { ...authority, retiredMembers: structuredClone(authority.retiredMembers || []), coordinatorDeviceId: deviceId, coordinatorPublicKey: publicKey, epoch }; // CHANGE
} // CHANGE
