/** Coordinator eligibility and health are independent of human editing permissions and wall clocks. */ // NEW
import { canonical, digest, inspectDiagram, safeId, signRecord, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { permissionSnapshot, permissions } from './trellis-permission-policy.js'; // NEW

export const TAKEOVER_DELAY_MS = 60000; // NEW
export const QUIT_HANDOFF_MS = 30000; // NEW
export const COORDINATION_VERSION = 1; // NEW
/** Backup consent is scoped to this project, community generation and exact receiving device key. */ // NEW
export function verifyBackupConsent(consent, canvas, xml) { // NEW
    const approval = consent?.approval, acceptance = consent?.acceptance, p = approval?.payload, a = acceptance?.payload; // NEW
    const admin = canvas.members.find(member => member.deviceId === p?.deviceId), parsed = inspectDiagram(xml); // NEW
    if (!p || p.kind !== 'backup-approval' || p.version !== COORDINATION_VERSION || p.shareId !== canvas.shareId || p.diagramId !== canvas.diagramId || !parsed.store.users?.some(user => user.id === admin?.userId && user.admin && !user.disabled) || !verifyRecord(approval, admin.publicKey)) throw new Error('Project-administrator approval is required for community backup.'); // NEW
    safeId(p.communityId); safeId(p.generation); // CHANGE
    const selected = p.role === 'community-coordinator' ? consent.role : { deviceId: p.backupDeviceId, publicKey: p.backupPublicKey }; safeId(selected?.deviceId); // CHANGE: accepted role evidence follows directory succession, while each receiving device must consent.
    if (typeof selected.publicKey !== 'string' || p.enabled !== true || a?.kind !== 'backup-acceptance' || a.version !== COORDINATION_VERSION || a.approvalHash !== digest(canonical(approval)) || a.enabled !== true && p.role === 'community-coordinator' || a.deviceId !== selected.deviceId || !verifyRecord(acceptance, selected.publicKey)) throw new Error('The selected community coordinator must consent to backup.'); // CHANGE
    return { deviceId: selected.deviceId, publicKey: selected.publicKey, communityId: p.communityId, generation: p.generation, rank: 1 }; // CHANGE
} // NEW
/** Owners and gardeners of any garden may attest project state, without acquiring broader editing rights. */ // NEW
export function coordinatorCandidates(canvas, xml, backupConsents = []) { // NEW
    const parsed = inspectDiagram(xml), snapshot = permissionSnapshot(parsed), gardens = Object.values(snapshot.cells).filter(cell => cell.attributes.garden_module === '1'); // NEW
    const candidates = []; // NEW
    for (const member of canvas.members) { // NEW
        const user = parsed.store.users?.find(user => user.id === member.userId && !user.disabled); if (!user) continue; // NEW
        let rank = user.admin ? 4 : 0; // NEW
        for (const garden of gardens) { // NEW
            if (garden.attributes.trellis_owner_user_id === user.id) rank = Math.max(rank, 3); // NEW
            else if (permissions.directCapabilities(snapshot, user.id, garden.key).some(capability => ['create_plantings', 'manage_own_plantings', 'move_tasks', 'edit_task_details'].includes(capability))) rank = Math.max(rank, 2); // NEW
        } // NEW
        if (rank) candidates.push({ ...member, rank }); // NEW
    } // NEW
    for (const consent of backupConsents) { if (consent.eligible === false) continue; try { const candidate = verifyBackupConsent(consent, canvas, xml); if (!candidates.some(item => item.deviceId === candidate.deviceId)) candidates.push(candidate); } catch (_) { /* Revoked administrator approval removes backup eligibility without blocking other candidates. */ } } // CHANGE
    return candidates.sort((a, b) => b.rank - a.rank || (a.deviceId < b.deviceId ? -1 : a.deviceId > b.deviceId ? 1 : 0)); // NEW
} // NEW
/** Community directory attestation belongs only to devices of current human administrators. */ // CHANGE
export function communityCoordinatorCandidates(canvas, state) { // CHANGE
    return canvas.members.filter(member => state.administrators.includes(member.userId)).map(member => ({ ...member, rank: 4 })).sort((a, b) => a.deviceId < b.deviceId ? -1 : a.deviceId > b.deviceId ? 1 : 0); // CHANGE
} // CHANGE
/** Derive device bindings from the directory's accepted garden evidence, checking cross-garden ambiguity. */ // CHANGE
export function communityDevices(state) { // CHANGE
    const members = new Map(); // CHANGE
    for (const proof of state.evidence.values()) for (const member of proof.payload.members) if (state.members.has(member.identityId)) for (const device of member.devices) { // CHANGE
        const previous = members.get(device.deviceId); // CHANGE
        if (previous && (previous.publicKey !== device.publicKey || previous.userId !== member.identityId)) throw new Error('Community device has conflicting identity bindings.'); // CHANGE
        members.set(device.deviceId, { deviceId: device.deviceId, userId: member.identityId, publicKey: device.publicKey }); // CHANGE
    } // CHANGE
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
    return candidates.find(candidate => available.has(candidate.deviceId)) || null; // NEW
} // NEW
const position = state => ({ epoch: state.epoch, sequence: state.sequence, hash: state.headHash }); // NEW
/** Construct a successor's readiness proof after it has independently verified the exact predecessor checkpoint. */ // NEW
export function coordinatorReadiness(canvas, state, checkpointId, successor, privateKey) { // NEW
    return signRecord({ version: COORDINATION_VERSION, kind: 'coordinator-ready', shareId: canvas.shareId, diagramId: canvas.diagramId, parent: position(state), checkpointId, deviceId: successor.deviceId, publicKey: successor.publicKey }, privateKey); // NEW
} // NEW
/** Verify an epoch transition only against externally verified predecessor state, never its own claimed authority. */ // NEW
export function verifyCoordinatorTransition(record, { canvas, state, checkpointId, backupConsents = [], eligibleCandidates }) { // CHANGE
    const p = record?.payload, candidates = eligibleCandidates || coordinatorCandidates(canvas, state.xml, state.backupConsents || backupConsents), successor = candidates.find(candidate => candidate.deviceId === p?.successorDeviceId); // CHANGE: eligibility belongs to the verified predecessor, including its then-current backup consent.
    if (!p || p.version !== COORDINATION_VERSION || p.kind !== 'coordinator-transition' || p.shareId !== canvas.shareId || p.diagramId !== canvas.diagramId || canonical(p.parent) !== canonical(position(state)) || p.checkpointId !== checkpointId || !successor || p.successorPublicKey !== successor.publicKey || p.rank !== successor.rank || !['planned', 'takeover'].includes(p.mode)) throw new Error('Invalid coordinator transition scope, parent or eligibility.'); // NEW
    if (p.authority && (!verifyRecord(p.authority, canvas.coordinatorPublicKey) || p.authority.payload.kind !== 'project-authority' || p.authority.payload.shareId !== canvas.shareId || p.authority.payload.diagramId !== canvas.diagramId || canonical(p.authority.payload.parent) !== canonical(p.parent) || p.authority.payload.checkpointId !== checkpointId)) throw new Error('Invalid predecessor authority attestation.'); // CHANGE
    const readiness = p.readiness?.payload; // NEW
    if (readiness?.kind !== 'coordinator-ready' || readiness.version !== COORDINATION_VERSION || readiness.shareId !== canvas.shareId || readiness.diagramId !== canvas.diagramId || canonical(readiness.parent) !== canonical(p.parent) || readiness.checkpointId !== checkpointId || readiness.deviceId !== successor.deviceId || readiness.publicKey !== successor.publicKey || !verifyRecord(p.readiness, successor.publicKey)) throw new Error('The successor has not verified this handoff checkpoint.'); // NEW
    const signer = p.mode === 'planned' ? canvas.coordinatorPublicKey : successor.publicKey; // NEW
    if (p.authorDeviceId !== (p.mode === 'planned' ? canvas.coordinatorDeviceId : successor.deviceId) || !verifyRecord(record, signer)) throw new Error('Invalid coordinator transition authorization.'); // NEW
    return { epoch: 'epoch-' + digest(canonical(record)), deviceId: successor.deviceId, publicKey: successor.publicKey, rank: successor.rank, parent: p.parent, record }; // NEW
} // NEW
/** Stable sibling ordering does not use edit counts, arrival order or timestamps. Descendants are selected recursively. */ // NEW
export function compareCoordinatorTransitions(left, right) { // NEW
    if (canonical(left.parent) !== canonical(right.parent)) throw new Error('Compare transitions from the same verified parent.'); // NEW
    return right.rank - left.rank || (left.deviceId < right.deviceId ? -1 : left.deviceId > right.deviceId ? 1 : left.epoch < right.epoch ? -1 : left.epoch > right.epoch ? 1 : 0); // NEW
} // NEW
/** Compact state attestation carries no project XML; its signer is an already trusted checkpoint attestor. */ // CHANGE
export function projectAuthority(canvas, state, checkpointId, deviceId, privateKey) { // CHANGE
    return signRecord({ version: COORDINATION_VERSION, kind: 'project-authority', shareId: canvas.shareId, diagramId: canvas.diagramId, deviceId, parent: position(state), checkpointId, membershipVersion: canvas.membershipVersion || 0, members: canvas.members, candidates: coordinatorCandidates(canvas, state.xml, state.backupConsents || canvas.backupConsents || []) }, privateKey); // CHANGE
} // CHANGE
/** Verify successive eligibility attestations from the original trust anchor, without replaying project archives. */ // CHANGE
export function verifyProjectAuthority(evidence, anchor) { // CHANGE
    let publicKey = anchor.genesisCoordinatorPublicKey || anchor.coordinatorPublicKey, deviceId = null, epoch = null, floor = 0, boundaryHash = null; // CHANGE
    const verifyAuthority = record => { // CHANGE
        const p = record?.payload; // CHANGE
        if (p?.version !== COORDINATION_VERSION || p.kind !== 'project-authority' || p.shareId !== anchor.shareId || p.diagramId !== anchor.diagramId || !verifyRecord(record, publicKey) || !Number.isSafeInteger(p.parent?.sequence) || p.parent.sequence < 0 || !/^[a-f0-9]{64}$/.test(p.parent.hash) || !/^[a-f0-9]{64}$/.test(p.checkpointId) || !Number.isSafeInteger(p.membershipVersion) || p.membershipVersion < 0 || !Array.isArray(p.members) || !Array.isArray(p.candidates)) throw new Error('Invalid project authority attestation.'); // CHANGE
        safeId(p.deviceId); safeId(p.parent.epoch); // CHANGE
        if (deviceId === null) { deviceId = p.deviceId; epoch = 'initial-' + deviceId; } // CHANGE
        if (p.deviceId !== deviceId || p.parent.epoch !== epoch || new Set(p.members.map(member => member.deviceId)).size !== p.members.length || new Set(p.candidates.map(member => member.deviceId)).size !== p.candidates.length) throw new Error('Project authority epoch or device bindings diverged.'); // CHANGE
        if (p.parent.sequence < floor || p.parent.sequence === floor && boundaryHash && p.parent.hash !== boundaryHash) throw new Error('Project authority regressed from its predecessor transition.'); // CHANGE
        for (const member of [...p.members, ...p.candidates]) { safeId(member.deviceId); if (typeof member.publicKey !== 'string' || !member.publicKey) throw new Error('Invalid authority device key.'); } // CHANGE
        for (const candidate of p.candidates) if (![1, 2, 3, 4].includes(candidate.rank) || candidate.rank > 1 && !p.members.some(member => member.deviceId === candidate.deviceId && member.publicKey === candidate.publicKey)) throw new Error('Invalid attested coordinator eligibility.'); // CHANGE
        return p; // CHANGE
    }; // CHANGE
    if (!evidence || !Array.isArray(evidence.ancestry)) throw new Error('Missing project authority ancestry.'); // CHANGE
    for (const frame of evidence.ancestry) { // CHANGE
        const p = verifyAuthority(frame.authority), canvas = { ...anchor, coordinatorDeviceId: deviceId, coordinatorPublicKey: publicKey, members: p.members }, state = { epoch, sequence: p.parent.sequence, headHash: p.parent.hash }; // CHANGE
        const transition = verifyCoordinatorTransition(frame.transition, { canvas, state, checkpointId: p.checkpointId, eligibleCandidates: p.candidates }); // CHANGE
        epoch = transition.epoch; deviceId = transition.deviceId; publicKey = transition.publicKey; floor = transition.parent.sequence; boundaryHash = digest(canonical(frame.transition)); // CHANGE
    } // CHANGE
    const authority = verifyAuthority(evidence.authority); return { ...authority, coordinatorDeviceId: deviceId, coordinatorPublicKey: publicKey, epoch }; // CHANGE
} // CHANGE
