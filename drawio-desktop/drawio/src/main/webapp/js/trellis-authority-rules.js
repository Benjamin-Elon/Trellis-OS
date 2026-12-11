/** The same coordinator authority rules run in native verification and the restricted field companion. */ // NEW
(function(root) { // NEW
    'use strict'; // NEW
    function create({ canonical, digest, safeId, verifyRecord, requiredCoordinatorExtensions, coordinatorCandidates, coordinationSnapshotHash }) { // NEW
        const COORDINATION_VERSION = 1, position = state => ({ epoch: state.epoch, sequence: state.sequence, hash: state.headHash }); // NEW
function verifyCoordinatorTransition(record, { canvas, state, checkpointId, backupConsents = [], eligibleCandidates, requiredExtensions = requiredCoordinatorExtensions(state, canvas) }) { // CHANGE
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
}
function verifyProjectAuthorityChain(evidence, anchor, trustedStart) { // CHANGE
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
}
        return Object.freeze({ verifyCoordinatorTransition, verifyProjectAuthorityChain }); // NEW
    } // NEW
    root.TrellisAuthorityRules = Object.freeze({ create }); // NEW
})(globalThis); // NEW
