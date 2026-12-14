import { signProofSummary } from './trellis-proof-authority.js'; // NEW
import { explicitCommunityDevice } from './trellis-community-membership.js'; // NEW
import { projectAuthorityRecord } from './trellis-coordinator-policy.js'; // NEW
import { validateCoordinationState } from './trellis-coordination-state.js'; // NEW
import { applyCommunityCoordination } from './trellis-community-coordination.js'; // NEW
/** Community protocol 2 current state: signed checkpoint plus at most thirty decisions, without journal enumeration. */ // NEW
import { reconciliationChildren, reconcileDecisionPages } from './trellis-reconciliation.js'; // CHANGE
import { applyMemberMessageRecord, createMemberMessageArchive, memberPrincipals, validateMemberMessageState } from './trellis-member-messages.js'; // NEW
import { decideInquiry, inquiryScope } from './trellis-offer-inquiries.js'; // CHANGE
import { applyJournalRecord, validateJournalState, createJournalArchive, communityJournalManagers } from './trellis-journal.js'; // NEW
import { directoryMembershipTransition, validateDirectoryMemberships } from './trellis-member-directory.js'; // NEW
import path from 'node:path'; // NEW
import { createProofRepository, preparedCommunityProof } from './trellis-proof-repository.js'; // CHANGE
import { createCommunityProofIndex } from './trellis-community-proof-index.js'; // NEW
import { createProofDirectory } from './trellis-proof-directory.js'; // NEW
import { createProofVerificationCache } from './trellis-proof-verification-cache.js'; // NEW
import { appendCommunityAuthority, findCommunityAuthorityFrame, communityAuthorityFork } from './trellis-community-proof-authority.js'; // CHANGE
import { readCommunityProof } from './trellis-community-proof-reader.js'; // NEW
import { readJson, LIMITS } from './trellis-input-policy.js'; // NEW
import { proofBudget, proofError, validateProofRef } from './trellis-proof-store.js'; // CHANGE
import { SYNC_PROTOCOL, canonical, digest, safeId, signRecord, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { applyCommunityDecision, communityHash, communityCoordinator, evidenceSigner, communityHomeLocation, prepareGardenEvidence } from './trellis-community-protocol.js'; // CHANGE
import { communityDevices, communityCoordinatorCandidates, coordinatorReadiness, verifyCoordinatorTransition, compareCoordinatorTransitions, requiredCoordinatorExtensions } from './trellis-coordinator-policy.js'; // CHANGE

const encode = value => ({ ...value, evidence: SYNC_PROTOCOL.community >= 3 ? [...value.evidence].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0) : [...value.evidence], members: SYNC_PROTOCOL.community >= 3 ? [...value.members].sort() : [...value.members] }); // CHANGE: current-format state hashing is independent of physical index traversal order.
const decode = value => ({ ...value, evidence: new Map(value.evidence), members: new Set(value.members) }); // NEW
/** Verify portable bounded directory evidence against a previously trusted registration. */ // NEW
function verifyBundle(proof, entry, coordinator, epoch) { // CHANGE: an already verified predecessor supplies the signer.
    const verify = (record, kind) => { const p = record?.payload; if (p?.schema !== SYNC_PROTOCOL.community || p.communityId !== entry.id || p.epoch !== epoch || p.kind !== kind || !verifyRecord(record, coordinator.publicKey)) throw new Error('Invalid community evidence scope or signature.'); return p; }; // CHANGE
    if (proof?.version !== 2 || proof.genesisHash !== entry.genesisHash || !Array.isArray(proof.decisions)) throw new Error('Unsupported community current-state evidence.'); // NEW
    const head = verify(proof.head, 'community-head'), cp = verify(proof.checkpoint, 'community-checkpoint'); // NEW
    if (cp.state?.exchangeDiscoveryProtocol !== undefined && cp.state.exchangeDiscoveryProtocol !== 1) throw new Error('Unsupported Exchange discovery protocol.'); // NEW
    if (cp.state?.exchangeDirectoryProtocol !== undefined && cp.state.exchangeDirectoryProtocol !== 1) throw new Error('Unsupported private Exchange routing protocol.'); // NEW validateMemberMessageState(cp.state); // CHANGE
    if (!Number.isSafeInteger(head.sequence) || !Number.isSafeInteger(head.checkpointSequence) || head.checkpointSequence < 0 || head.sequence < head.checkpointSequence || head.sequence - head.checkpointSequence > 30 || proof.decisions.length !== head.sequence - head.checkpointSequence || cp.sequence !== head.checkpointSequence || cp.genesisHash !== entry.genesisHash || communityHash(proof.checkpoint) !== head.checkpointId || cp.state?.community?.id !== entry.id || !Array.isArray(cp.state.evidence) || !Array.isArray(cp.state.members) || cp.state.accepted?.length !== 0) throw new Error('Invalid bounded community checkpoint evidence.'); // NEW
    communityHomeLocation(cp.state.community.homeLocation); // NEW: checkpoints obey the same required geography contract as live decisions.
    validateJournalState(cp.state); validateMemberMessageState(cp.state); validateDirectoryMemberships(cp.state); // CHANGE
    let state = decode(cp.state), hash = cp.hash, sequence = cp.sequence; // NEW
    for (const record of proof.decisions) { const p = verify(record, 'community-decision'); if (p.sequence !== sequence + 1 || p.previous !== hash || p.record?.payload?.communityId !== entry.id) throw new Error('Invalid community evidence predecessor.'); state = directoryMembershipTransition(state, applyDirectoryDecision(state, p.record, entry.genesisHash, p.evidence || [], { ...coordinator, acceptedAt: p.acceptedAt }), p.acceptedAt, 'community', p.memberDirectoryProtocol); if (digest(canonical(encode(state))) !== p.stateHash) throw new Error('Community evidence state hash mismatch.'); sequence = p.sequence; hash = communityHash(record); } // CHANGE: device-only relays retain their verified directory authority during portable verification.
    if (sequence !== head.sequence || hash !== head.hash) throw new Error('Community evidence head mismatch.'); return { state, head }; // CHANGE
} // NEW
/** Current personal authority is checked on every review read and resolution. */ // CHANGE
export function canReviewDirectory(state, identityId, authorDeviceId) { // CHANGE
    return state.administrators.includes(identityId) && state.members.has(identityId) && (!!explicitCommunityDevice(state, identityId, authorDeviceId) || state.gardens.some(garden => { // CHANGE
        const proof = state.evidence.get(garden.anchor.shareId)?.payload; // CHANGE
        return proof?.binding?.communityId === state.community.id && proof.binding.generation === garden.bindingGeneration && proof.members.some(member => member.identityId === identityId && member.devices.some(device => device.deviceId === authorDeviceId)); // CHANGE
    })); // CHANGE
} // CHANGE
/** Review state is verified by the same reducer for live decisions, restart and portable evidence. */ // CHANGE
export function applyDirectoryDecision(previous, record, genesisHash, evidence = [], coordinator = null) { // CHANGE
    const p = record.payload, reviews = previous?.reviews || []; // CHANGE
    if (p.kind === 'coordination') return applyCommunityCoordination(previous, record, genesisHash, coordinator); // NEW
    if (p.kind === 'journal-record') { // NEW
        if (!previous || previous.archived || p.actorIdentityId !== null || p.authorDeviceId !== coordinator?.deviceId || !verifyRecord(record, coordinator.publicKey) || p.communityId !== previous.community.id || p.clock !== previous.clock + 1 || canonical(p.parents) !== canonical(previous.heads)) throw new Error('Invalid community journal authority.'); // NEW
        return { ...applyJournalRecord(previous, p.journalRecord, { kind: 'community', id: p.communityId, anchor: genesisHash }, communityJournalManagers(previous)), clock: p.clock, heads: [p.id] }; // NEW
    } // NEW
    if (p.kind === 'member-message-record' || p.kind === 'offer-inquiry-record') { // CHANGE: both use the elected coordinator's signed position.
        if (!previous || previous.archived || p.actorIdentityId !== null || p.authorDeviceId !== coordinator?.deviceId || !verifyRecord(record, coordinator.publicKey) || p.communityId !== previous.community.id || p.clock !== previous.clock + 1 || canonical(p.parents) !== canonical(previous.heads)) throw new Error('Invalid community message authority.');
        if (p.kind === 'offer-inquiry-record') { // NEW
            const result = decideInquiry(previous, genesisHash, p.inquiry);
            if (result.duplicate) throw Error('Duplicate inquiry decision.');
            return { ...result.state, clock: p.clock, heads: [p.id] };
        }
        if (p.inquiryId) { // NEW: only accepted, two-party message proofs advance this independent root.
            const scope = inquiryScope(previous, genesisHash, p.inquiryId, '.');
            const archive = applyMemberMessageRecord(scope.state, p.memberMessage, scope.group, scope.members);
            const row = { ...previous.offerInquiries[p.inquiryId], archive };
            return { ...previous, offerInquiries: { ...previous.offerInquiries, [p.inquiryId]: row },
                ...(archive.memberMessagingProtocol === 4 ? { inquiryAttachmentProtocol: 1 } : {}), clock: p.clock, heads: [p.id] };
        }
        const group = { kind: 'community', id: p.communityId, anchor: genesisHash };
        return { ...applyMemberMessageRecord(previous, p.memberMessage, group, memberPrincipals(previous, null, 'community')), clock: p.clock, heads: [p.id] };
    } // NEW
    if (!['review-import', 'review-dismiss'].includes(p.kind)) { // CHANGE
        if (p.reviewId) { // CHANGE
            const review = reviews.find(review => review.id === p.reviewId), original = review?.command.payload; // CHANGE
            if (!review || p.kind !== original.kind || ['diagramId', 'admissionId'].some(key => original.data[key] !== p.data?.[key]) || p.kind === 'admission' && original.data.anchor.diagramId !== p.data?.anchor?.diagramId) throw new Error('Redo must address the original directory action and target.'); // CHANGE
        } // CHANGE
        if (p.reviewId && (!canReviewDirectory(previous, p.actorIdentityId, p.authorDeviceId) || !reviews.some(review => review.id === p.reviewId) || !previous.gardens.some(garden => evidenceSigner(previous.evidence.get(garden.anchor.shareId), record)))) throw new Error('Current directory administrator access and an open review are required.'); // CHANGE
        const next = applyCommunityDecision(previous, record, genesisHash, evidence, coordinator); // CHANGE
        if (previous?.coordination) next.coordination = structuredClone(previous.coordination); // NEW
        if (previous?.offerInquiryProtocol) Object.assign(next, { offerInquiryProtocol: 1, offerInquiries: previous.offerInquiries }); // NEW: source withdrawals cannot erase accepted threads.
        if (previous?.inquiryAttachmentProtocol) next.inquiryAttachmentProtocol = 1; // NEW
        if (previous?.journalProtocol) Object.assign(next, { journalProtocol: previous.journalProtocol, journalRoot: previous.journalRoot, journalPublishedRoot: previous.journalPublishedRoot, journalCount: previous.journalCount, journalPublishedCount: previous.journalPublishedCount }); // NEW
        if (previous?.memberMessagingProtocol) Object.assign(next, { memberMessagingProtocol: previous.memberMessagingProtocol, memberMessagesRoot: previous.memberMessagesRoot, memberConversations: previous.memberConversations }); // NEW: directory edits retain the accepted chat domain.
        const epochs = { ...(previous?.memberMessageMemberships || {}) }; // NEW
        for (const id of previous?.members || []) if (!next.members.has(id)) epochs[id] = (epochs[id] || 0) + 1; // NEW
        if (Object.keys(epochs).length) next.memberMessageMemberships = epochs; // NEW
        const deviceEpochs = { ...(previous?.memberMessageDeviceMemberships || {}) }, nextDevices = communityDevices(next); // NEW
        for (const device of previous ? communityDevices(previous) : []) if (!nextDevices.some(nextDevice => nextDevice.deviceId === device.deviceId && nextDevice.publicKey === device.publicKey)) deviceEpochs[device.deviceId] = (deviceEpochs[device.deviceId] || 0) + 1; // NEW
        if (Object.keys(deviceEpochs).length) next.memberMessageDeviceMemberships = deviceEpochs; // NEW
        return reviews.length ? { ...next, reviews: reviews.filter(review => review.id !== p.reviewId) } : next; // CHANGE
    } // CHANGE
    if (!previous || p.communityId !== previous.community.id || p.clock !== previous.clock + 1 || canonical([...p.parents].sort()) !== canonical([...previous.heads].sort())) throw new Error('The community changed while this proposal was pending.'); // CHANGE
    let nextReviews; // CHANGE
    if (p.kind === 'review-import') { // CHANGE
        const source = p.data?.source, decision = source?.decision?.payload, original = decision?.record; // CHANGE
        if (p.actorIdentityId !== null || p.authorDeviceId !== coordinator?.deviceId || !verifyRecord(record, coordinator.publicKey)) throw new Error('Only the directory coordinator may import verified losing commands.'); // CHANGE
        const authority = verifyCommunityAuthority(source?.proof, source?.entry); // CHANGE
        if (source.entry.id !== p.communityId || source.entry.genesisHash !== genesisHash || decision?.kind !== 'community-decision' || decision.schema !== SYNC_PROTOCOL.community || decision.communityId !== p.communityId || decision.epoch !== authority.epoch || decision.deviceId !== authority.coordinator.deviceId || !Number.isSafeInteger(decision.sequence) || decision.sequence < 1 || decision.sequence > authority.head.sequence || !verifyRecord(source.decision, authority.coordinator.publicKey) || original?.payload?.communityId !== p.communityId || p.id !== 'review-' + communityHash(original)) throw new Error('Invalid divergent directory command provenance.'); // CHANGE
        if (reviews.some(review => review.id === p.id)) return previous; // CHANGE
        const review = { id: p.id, sourceId: original.payload.id, command: original, sourceEpoch: decision.epoch, sourceHash: communityHash(source.decision) }; // CHANGE
        nextReviews = [...reviews, review]; // CHANGE
    } else { // CHANGE
        if (!canReviewDirectory(previous, p.actorIdentityId, p.authorDeviceId) || !previous.gardens.some(garden => evidenceSigner(previous.evidence.get(garden.anchor.shareId), record))) throw new Error('Current directory administrator access is required.'); // CHANGE
        safeId(p.data?.reviewId); if (!reviews.some(review => review.id === p.data.reviewId)) throw new Error('This directory review was already resolved.'); // CHANGE
        nextReviews = reviews.filter(review => review.id !== p.data.reviewId); // CHANGE
    } // CHANGE
    return { ...previous, reviews: nextReviews, clock: p.clock, heads: [p.id] }; // CHANGE
} // CHANGE

/** Walk signed eligibility and readiness from genesis before trusting a successor's checkpoint. */ // CHANGE
export function verifyCommunityAuthority(proof, entry) { // CHANGE
    if (proof?.kind === 'record' && proof.scope?.kind === 'community') { const selected = preparedCommunityProof(proof, entry); return { selected, head: selected.head.payload, coordinator: { deviceId: selected.role.deviceId, publicKey: selected.role.publicKey }, epoch: selected.position.epoch }; } // NEW: selected facts never masquerade as a complete directory state.
    if (SYNC_PROTOCOL.community >= 3) throw proofError('UNSUPPORTED_PROOF_FORMAT', 'Embedded community proofs are unsupported. Use scoped proof references and explicit facts.'); // NEW
    let coordinator = communityCoordinator(entry), epoch = 'initial-' + coordinator.deviceId, floor = 0, boundaryHash = null; // CHANGE
    const checkFloor = verified => { if (verified.head.sequence < floor || verified.head.sequence === floor && boundaryHash && verified.head.hash !== boundaryHash) throw new Error('Community authority regressed from its predecessor transition.'); }; // CHANGE
    for (const frame of proof?.ancestry || []) { // CHANGE
        const verified = verifyBundle(frame.parentEvidence, entry, coordinator, epoch), canvas = { shareId: entry.id, diagramId: entry.id, coordinatorDeviceId: coordinator.deviceId, coordinatorPublicKey: coordinator.publicKey, members: communityDevices(verified.state) }; // CHANGE
        checkFloor(verified); // CHANGE
        const state = { state: verified.state, epoch, sequence: verified.head.sequence, headHash: verified.head.hash }; // CHANGE
        const transition = verifyCoordinatorTransition(frame.transition, { canvas, state, checkpointId: verified.head.checkpointId, eligibleCandidates: communityCoordinatorCandidates(canvas, verified.state) }); // CHANGE
        epoch = transition.epoch; coordinator = { deviceId: transition.deviceId, publicKey: transition.publicKey }; floor = transition.parent.sequence; boundaryHash = communityHash(frame.transition); // CHANGE
    } // CHANGE
    const current = verifyBundle(proof, entry, coordinator, epoch); checkFloor(current); return { ...current, coordinator, epoch }; // CHANGE
} // CHANGE
export function verifyCommunityEvidence(proof, entry) { if (SYNC_PROTOCOL.community >= 3) throw proofError('UNSUPPORTED_PROOF_FORMAT', 'Complete community proof expansion is unsupported. Request explicit facts or authenticated pages.'); return verifyCommunityAuthority(proof, entry).state; } // CHANGE: existing domain consumers retain the current-state interface.
/** The caller pins the coordinator from verified registration evidence; checkpoints cannot appoint their own signer. */ // NEW
export function createCommunityCurrentState({ communityId, genesisHash, coordinatorDeviceId, coordinatorPublicKey, deviceId, keys, directory, profile, writeAtomic, writeImmutable, proofs: suppliedProofs, capabilities = SYNC_PROTOCOL.capabilities, assertActive = () => {}, beforeAccept = () => {}, canvas = { shareId: communityId, diagramId: communityId, coordinatorDeviceId, coordinatorPublicKey }, peerCursors = async () => [], inheritCursors = async () => {}, onPublish = async () => {} }) { // CHANGE
    safeId(communityId); const root = path.join(directory, 'current-v' + SYNC_PROTOCOL.community), positionFile = path.join(profile, 'community-positions', communityId + '.json'), adoptionFile = path.join(profile, 'community-coordinator-positions', communityId + '.json'); // CHANGE
    const proofs = suppliedProofs || createProofRepository({ directory: path.join(directory, '.trellis', 'proofs'), scope: { kind: 'community', id: communityId }, writeImmutable, onPublish, verification: createProofVerificationCache({ directory: path.join(profile, 'proof-verification', 'community', communityId), keys, writeAtomic, assertActive }) }); // CHANGE
    canvas.genesisHash = genesisHash; canvas.hostingScope = { kind: 'community', id: communityId, anchor: genesisHash }; // NEW
    const proofIndex = createCommunityProofIndex(proofs, { owner: true }); // NEW: the existing owner signs the collection roots.
    const receiptIndex = createProofDirectory(proofs.own); // NEW
    let epoch = 'initial-' + coordinatorDeviceId, ancestry = [], ancestryRef = null, receiptRoot = null, adoption = null, restored = false; // CHANGE
    const epochRoot = selected => selected.startsWith('initial-') ? root : path.join(root, 'epochs', safeId(selected)); // CHANGE
    const headFile = () => path.join(epochRoot(epoch), 'heads', safeId(coordinatorDeviceId) + '.json'); // CHANGE
    let acceptedSnapshot = null; // NEW
    let current = null, head = null, position = null, loaded = false, transitionProofId = null, queue = Promise.resolve(); // NEW
    const run = operation => { const next = queue.then(() => proofs.run(async () => { assertActive(); await restore(); try { return await operation(); } catch (error) { if (acceptedSnapshot) proofIndex.adopt(acceptedSnapshot); throw error; } })); queue = next.catch(() => {}); return next; }; // CHANGE: one accepted-state queue owns proof preparation and publication.
    /** Immutable point reads use the verified epoch without waiting behind full reducer maintenance. */ // NEW
    function inspect(operation) { // NEW
        if (!restored || !loaded || !current) return run(operation); // NEW
        return proofs.run(async () => { assertActive(); const result = await operation(); assertActive(); return result; }); // NEW
    } // NEW
    const atomic = async (filename, record) => { assertActive(); await writeAtomic(filename, JSON.stringify(record)); assertActive(); if (filename.startsWith(root + path.sep)) await onPublish([filename]); }; // NEW: cancellation fences publication after any in-flight filesystem operation completes.
    const scoped = fields => ({ schema: SYNC_PROTOCOL.community, communityId, epoch, ...fields }); // CHANGE
    const optional = filename => readJson(filename, LIMITS.record).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
    const decisionFile = (sequence, selected = epoch) => path.join(epochRoot(selected), 'decisions', String(sequence).padStart(12, '0') + '.json'); // CHANGE
    const receiptFile = (id, selected = epoch) => path.join(epochRoot(selected), 'receipts', safeId(id) + '.json'); // CHANGE
    function requireCapability() { if (capabilities.communities !== true) throw Object.assign(new Error('Incremental communities are not available until collaboration qualification is complete.'), { code: 'SYNC_CAPABILITY_UNAVAILABLE' }); } // NEW
    function verify(envelope, kind, publicKey = coordinatorPublicKey) { // NEW
        const p = envelope?.payload; if (p?.schema !== SYNC_PROTOCOL.community || p.communityId !== communityId || p.kind !== kind || !verifyRecord(envelope, publicKey)) throw new Error('Invalid community current-state signature or scope.'); return p; // NEW
    } // NEW
    async function immutable(filename, record) { // NEW
        assertActive(); try { await writeImmutable(filename, record); } catch (error) { if (error.code !== 'EEXIST' || canonical(await readJson(filename, LIMITS.record)) !== canonical(record)) throw error; } assertActive(); if (filename.startsWith(root + path.sep)) await onPublish([filename]); // CHANGE
    } // NEW
    const signed = fields => signRecord(scoped(fields), keys.privateKey); // NEW
    async function publishHead(next, acceptedState = current?.state) { // CHANGE
        let captured; // NEW // CHANGE: one signed accepted head selects its proof snapshot as well as its bounded replay checkpoint.
        if (SYNC_PROTOCOL.community >= 3) { // NEW
            const state = captured = await proofIndex.capture(acceptedState, { commit: false }), snapshot = signed({ kind: 'community-state-proof', deviceId, sequence: next.sequence, hash: next.hash, checkpointId: next.checkpointId, genesisHash, ancestryRef, receiptRoot, requiredExtensions: requiredCoordinatorExtensions({ state: acceptedState }, canvas), state }); // CHANGE
            const proofRef = await proofs.putRecord(snapshot); next = { ...next, proofRef, receiptRoot }; // CHANGE
        } // NEW
        await atomic(headFile(), signed({ kind: 'community-head', deviceId, ...next })); head = next; // CHANGE
        if (SYNC_PROTOCOL.community >= 3) { proofIndex.adopt(captured); acceptedSnapshot = captured; } // NEW // CHANGE
    } // NEW
    async function checkPosition(value) { // NEW
        if (!loaded) { const saved = await optional(positionFile); if (saved) position = verify(saved, 'community-position', keys.publicKey); loaded = true; } // NEW
        if (position && position.epoch !== epoch && adoption?.parent.epoch === position.epoch && position.sequence <= adoption.parent.sequence && (position.sequence !== adoption.parent.sequence || position.hash === adoption.parent.hash)) return; // CHANGE: only a verified, privately recorded transition can advance epochs.
        if (position && adoption?.reconciliationFrom && canonical({ epoch: position.epoch, sequence: position.sequence, hash: position.hash }) === canonical(adoption.reconciliationFrom) && adoption.epoch === epoch && value.sequence >= adoption.parent.sequence) return; // CHANGE: a preserved competing branch can move only from its exact private position.
        if (position && position.epoch !== epoch) throw new Error('Community accepted epoch regressed or diverged.'); // CHANGE
        if (position && (value.sequence < position.sequence || value.sequence === position.sequence && value.hash !== position.hash)) throw new Error('Community accepted position regressed or diverged.'); // NEW
    } // NEW
    async function remember(value) { // NEW
        await checkPosition(value); // NEW
        if (position?.epoch === epoch && position.sequence === value.sequence && position.hash === value.hash) return; // CHANGE
        await atomic(positionFile, signed({ kind: 'community-position', deviceId, epoch, sequence: value.sequence, hash: value.hash })); position = { epoch, sequence: value.sequence, hash: value.hash }; // CHANGE
    } // NEW
    async function receipt(id) { // NEW
        if (SYNC_PROTOCOL.community >= 3) { // NEW
            safeId(id); if (!head) { const incoming = verify(await readJson(headFile(), LIMITS.metadata), 'community-head'); await checkPosition(incoming); receiptRoot = incoming.receiptRoot || null; } // NEW
            const found = await receiptIndex.lookup(receiptRoot, id); if (!found.ref) return null; // NEW
            const leaf = (await proofs.readRecord(found.ref)).value, record = leaf?.record, p = verify(record, 'community-receipt', leaf?.publicKey); // NEW
            if (p.id !== id || !Number.isSafeInteger(p.sequence) || p.sequence < 1 || !/^[a-f0-9]{64}$/.test(p.requestHash) || p.record?.payload?.id !== id || communityHash(p.record) !== p.requestHash) throw proofError('INVALID_PROOF', 'Invalid indexed community receipt.'); // NEW
            return p; // NEW
        } // NEW
        let record = await optional(receiptFile(id)), signer = coordinatorPublicKey; // CHANGE
        for (const frame of [...ancestry].reverse()) { // CHANGE
            if (record) break; const candidate = await optional(receiptFile(id, frame.transition.payload.parent.epoch)); // CHANGE
            if (candidate) { if (candidate.payload?.sequence > frame.transition.payload.parent.sequence) continue; record = candidate; signer = frame.parentEvidence.head.payload.deviceId === coordinatorDeviceId ? coordinatorPublicKey : frame.coordinator.publicKey; } // CHANGE
        } // CHANGE
        if (!record) return null; const p = verify(record, 'community-receipt', signer); // CHANGE
        if (p.id !== id || !Number.isSafeInteger(p.sequence) || p.sequence < 1 || typeof p.requestHash !== 'string' || p.record && (p.record.payload?.id !== id || communityHash(p.record) !== p.requestHash)) throw new Error('Invalid community receipt.'); return p; // CHANGE
    } // NEW
    async function recordReceipt(record) { // NEW
        const p = record.payload, previous = await optional(receiptFile(p.record.payload.id)); // CHANGE
        if (previous) { // NEW: interrupted older candidates may already have written the original compact receipt.
            const receipt = verify(previous, 'community-receipt', keys.publicKey); // NEW
            if (receipt.id !== p.record.payload.id || receipt.sequence !== p.sequence || receipt.hash !== communityHash(record) || receipt.requestHash !== communityHash(p.record)) throw new Error('Community receipt diverged from its accepted decision.'); // NEW
            if (SYNC_PROTOCOL.community >= 3) await indexReceipt(previous); return; // CHANGE
        } // NEW
        const receipt = signed({ kind: 'community-receipt', deviceId, id: p.record.payload.id, sequence: p.sequence, hash: communityHash(record), requestHash: communityHash(p.record), record: p.record }); // CHANGE
        await immutable(receiptFile(p.record.payload.id), receipt); if (SYNC_PROTOCOL.community >= 3) await indexReceipt(receipt); // CHANGE
    } // NEW
    /** An authenticated current receipt index avoids scanning predecessor epochs on request retries. */ // NEW
    async function indexReceipt(record) { // NEW
        const ref = await proofs.putRecord({ record, publicKey: keys.publicKey }); receiptRoot = (await receiptIndex.prepare(receiptRoot, record.payload.id, ref)).root; // NEW
    } // NEW
    async function checkpoint() { // NEW
        if (deviceId !== coordinatorDeviceId) throw new Error('Only the community coordinator may checkpoint.'); // NEW
        const checkpointState = SYNC_PROTOCOL.community >= 3 ? await proofIndex.capture(current.state, { commit: false }) : encode(current.state); // NEW
        const record = signed({ kind: 'community-checkpoint', deviceId, sequence: current.sequence, hash: current.hash, state: checkpointState, genesisHash, peerCursors: await peerCursors(), ...(SYNC_PROTOCOL.community >= 3 ? { ancestryRef, receiptRoot } : {}) }); // CHANGE
        const id = communityHash(record); await immutable(path.join(root, 'checkpoints', id + '.json'), record); // NEW
        await publishHead({ sequence: current.sequence, hash: current.hash, checkpointId: id, checkpointSequence: current.sequence }); // NEW
    } // NEW
    async function prepareCommand(record, previous = current?.state, evidence = []) { // CHANGE
        const sourceEvidence = record?.payload?.data?.evidence, anchor = record?.payload?.data?.anchor, budget = proofBudget(); // CHANGE
        if (SYNC_PROTOCOL.community >= 3 && previous && proofIndex.snapshot()) { // NEW
            previous = { ...previous, evidence: new Map(previous.evidence), exchangeReferences: { ...previous.exchangeReferences } }; // NEW
            const shareId = anchor?.shareId || sourceEvidence?.payload?.descriptor?.shareId, referenceId = record?.payload?.data?.reference?.id; // NEW
            if (shareId && !previous.evidence.has(shareId)) { const selected = await proofIndex.fact(proofIndex.snapshot(), 'evidence', shareId, budget); if (selected.record) previous.evidence.set(shareId, selected.record.value.value); } // NEW
            if (referenceId) { const selected = await proofIndex.fact(proofIndex.snapshot(), 'exchangeReferences', referenceId, budget); if (selected.record) previous.exchangeReferences[referenceId] = selected.record.value.value; } // NEW
        } // NEW // NEW
        if (sourceEvidence?.payload?.coordination?.version === 2 && anchor) await prepareGardenEvidence(sourceEvidence, anchor, { repository: proofs, budget }); // NEW
        for (const proof of evidence) { const garden = [...(previous?.gardens || []), ...(previous?.detachments || [])].find(garden => garden.anchor.shareId === proof?.payload?.descriptor?.shareId); if (garden && proof.payload.coordination?.version === 2) { const prior = previous?.evidence.get(garden.anchor.shareId), epoch = prior && projectAuthorityRecord(prior.payload.coordination).payload.parent.epoch; await prepareGardenEvidence(proof, garden.anchor, { repository: proofs, budget, requiredEpochs: epoch ? [epoch] : [] }); } } // NEW
        const admission = previous?.admissions?.find(row => row.record.payload.id === record?.payload?.data?.admissionId || record?.payload?.kind === 'detach' && row.record.payload.data.anchor.diagramId === record.payload.data.diagramId), submitted = admission?.record.payload.data; // NEW
        if (submitted?.evidence?.payload?.coordination?.version === 2) { // CHANGE
            // On re-admission the detached predecessor may only be present as an indexed record.
            // Prepare its signed authority before installEvidence compares coordinator epochs.
            const prior = previous.evidence.get(submitted.anchor.shareId);
            if (prior?.payload?.coordination?.version === 2)
                await prepareGardenEvidence(prior, submitted.anchor, { repository: proofs, budget });
            const epoch = prior && projectAuthorityRecord(prior.payload.coordination)?.payload.parent.epoch;
            await prepareGardenEvidence(submitted.evidence, submitted.anchor, { repository: proofs, budget, requiredEpochs: epoch ? [epoch] : [] });
        }
        const source = record?.payload?.kind === 'review-import' ? record.payload.data?.source : null; // NEW
        if (source?.proof?.kind === 'record') await readCommunityProof(source.proof, source.entry, { repository: proofs, budget }); // CHANGE
        return previous; // NEW // NEW
    } // NEW
    async function apply(record, previous) { // CHANGE
        const p = verify(record, 'community-decision'); // NEW
        if (p.sequence !== previous.sequence + 1 || p.previous !== previous.hash || p.record?.payload?.communityId !== communityId) throw new Error('Invalid community decision predecessor.'); // NEW
        const prepared = await prepareCommand(p.record, previous.state, p.evidence || []); // CHANGE
        const state = directoryMembershipTransition(prepared, applyDirectoryDecision(prepared, p.record, genesisHash, p.evidence || [], { deviceId: coordinatorDeviceId, publicKey: coordinatorPublicKey, acceptedAt: p.acceptedAt }), p.acceptedAt, 'community', p.memberDirectoryProtocol); // CHANGE // CHANGE
        const captured = SYNC_PROTOCOL.community >= 3 ? await proofIndex.capture(state, { commit: false, removed: { exchangeReferences: Object.keys(prepared.exchangeReferences || {}).filter(id => !Object.hasOwn(state.exchangeReferences || {}, id)) } }) : encode(state); // NEW
        if (digest(canonical(captured)) !== p.stateHash) throw new Error('Community accepted state hash mismatch.'); // CHANGE
        if (SYNC_PROTOCOL.community >= 3) proofIndex.adopt(captured); // NEW // NEW
        return { state, sequence: p.sequence, hash: communityHash(record) }; // NEW
    } // NEW
    async function read() { // NEW
        requireCapability(); const incoming = verify(await readJson(headFile(), LIMITS.metadata), 'community-head'); // NEW
        if (incoming.epoch !== epoch || incoming.deviceId !== coordinatorDeviceId) throw new Error('The community coordinator epoch has not been authorized.'); // CHANGE
        if (!Number.isSafeInteger(incoming.sequence) || incoming.sequence < 0 || !Number.isSafeInteger(incoming.checkpointSequence) || incoming.checkpointSequence < 0 || incoming.checkpointSequence > incoming.sequence || incoming.sequence - incoming.checkpointSequence > 30 || !/^[a-f0-9]{64}$/.test(incoming.checkpointId)) throw new Error('Invalid community checkpoint position.'); // NEW
        await checkPosition(incoming); // NEW: reject a signed rollback before looking for recoverable orphan decisions.
        if (SYNC_PROTOCOL.community >= 3) receiptRoot = incoming.receiptRoot || null; // NEW
        if (current && (incoming.sequence < current.sequence || incoming.sequence === current.sequence && incoming.hash !== current.hash)) throw new Error('Community head regressed or diverged.'); // NEW
        let next = current; // NEW
        if (!next || incoming.checkpointSequence > next.sequence) { // NEW
            const record = await readJson(path.join(root, 'checkpoints', incoming.checkpointId + '.json'), LIMITS.record), cp = verify(record, 'community-checkpoint'); // NEW
            if (communityHash(record) !== incoming.checkpointId || cp.genesisHash !== genesisHash || cp.sequence !== incoming.checkpointSequence || cp.epoch !== epoch) throw proofError('INVALID_PROOF', 'Community checkpoint header differs from its accepted head.'); // NEW: reject mismatched headers before loading collection paths.
            const savedState = SYNC_PROTOCOL.community >= 3 ? await proofIndex.restore(cp.state) : decode(cp.state); // NEW
            await prepareActiveEvidence(savedState); // NEW
            if (savedState.exchangeDiscoveryProtocol !== undefined && savedState.exchangeDiscoveryProtocol !== 1) throw new Error('Unsupported Exchange discovery protocol.'); // CHANGE
            if (savedState.exchangeDirectoryProtocol !== undefined && savedState.exchangeDirectoryProtocol !== 1) throw new Error('Unsupported private Exchange routing protocol.'); // CHANGE
            if (communityHash(record) !== incoming.checkpointId || cp.genesisHash !== genesisHash || cp.sequence !== incoming.checkpointSequence || savedState.community?.id !== communityId || !(savedState.evidence instanceof Map) || !(savedState.members instanceof Set) || savedState.accepted?.length !== 0) throw new Error('Invalid community checkpoint.'); // CHANGE
            validateCoordinationState(savedState, canvas); validateJournalState(savedState); validateMemberMessageState(savedState); validateDirectoryMemberships(savedState); // CHANGE
            communityHomeLocation(savedState.community.homeLocation); // CHANGE
            next = { state: savedState, sequence: cp.sequence, hash: cp.hash }; // CHANGE
        } // NEW
        while (next.sequence < incoming.sequence) next = await apply(await readJson(decisionFile(next.sequence + 1), LIMITS.record), next); // CHANGE
        if (next.hash !== incoming.hash) throw new Error('Community accepted head hash mismatch.'); // NEW
        if (deviceId === coordinatorDeviceId && incoming.sequence - incoming.checkpointSequence < 30) { // NEW
            const orphan = await optional(decisionFile(next.sequence + 1)); // NEW
            if (orphan) { next = await apply(orphan, next); await recordReceipt(orphan); await publishHead({ ...incoming, sequence: next.sequence, hash: next.hash }, next.state); } else head = incoming; // CHANGE
        } else head = incoming; // NEW
        await prepareActiveEvidence(next.state); await remember(next); // CHANGE
        if (SYNC_PROTOCOL.community >= 3) { acceptedSnapshot = (await proofs.readRecord(head.proofRef)).value.payload.state; proofIndex.adopt(acceptedSnapshot); const active = new Set([...next.state.gardens, ...(next.state.detachments || [])].map(garden => garden.anchor.shareId)); next.state = { ...next.state, evidence: new Map([...next.state.evidence].filter(([id]) => active.has(id))), exchangeReferences: {} }; } // NEW
        current = next; const returned = structuredClone(next); if (SYNC_PROTOCOL.community >= 3) { delete returned.state.exchangeReferences; returned.state.indexedCollections = { exchangeReferences: acceptedSnapshot.collections.exchangeReferences, evidence: acceptedSnapshot.collections.evidence }; } await prepareActiveEvidence(returned.state); // CHANGE
        return { ...returned, epoch, ...(SYNC_PROTOCOL.community >= 3 ? { ancestryRef } : { ancestry: structuredClone(canvas.coordinatorAncestry || []) }) }; // CHANGE
    } // NEW
    /** Existing reducer owners resolve their active contributors; paged proof APIs never call this full-state path. */ // NEW
    async function prepareActiveEvidence(selected) { // NEW
        const budget = proofBudget(); // NEW
        for (const garden of [...selected.gardens, ...(selected.detachments || [])]) { const proof = selected.evidence.get(garden.anchor.shareId); if (proof?.payload?.coordination?.version === 2) await prepareGardenEvidence(proof, garden.anchor, { repository: proofs, budget }); } // CHANGE
    } // NEW
    async function initialize(genesis, evidence = []) { // NEW
        requireCapability(); if (genesis.payload.communityId !== communityId || communityHash(genesis) !== genesisHash) throw new Error('Invalid community initialization authority.'); // CHANGE
        canvas.genesis = genesis; // CHANGE: retain the externally supplied trust anchor for branch verification.
        await prepareCommand(genesis); // NEW
        if (await optional(headFile())) return read(); // CHANGE: restored followers read their verified successor instead of recreating genesis.
        if (deviceId !== coordinatorDeviceId) throw new Error('Invalid community initialization authority.'); // CHANGE
        current = { state: directoryMembershipTransition(null, applyCommunityDecision(null, genesis, genesisHash, evidence), Date.now(), 'community', 1), sequence: 0, hash: genesisHash }; // CHANGE // NEW
        await checkpoint(); await remember(current); return structuredClone(current); // NEW
    } // NEW
    async function accept(record, evidence = []) { // NEW
        requireCapability(); if (deviceId !== coordinatorDeviceId) throw new Error('Only the community coordinator may accept proposals.'); // NEW
        await read(); beforeAccept(current.state); safeId(record?.payload?.id); const prior = await receipt(record.payload.id); // NEW
        if (prior) { if (prior.requestHash !== communityHash(record)) throw new Error('Community proposal ID was reused with different contents.'); return prior; } // NEW
        const fence = await optional(path.join(profile, 'community-handoffs', communityId + '.json')); // CHANGE
        if (fence && verify(fence, 'community-handoff', keys.publicKey).epoch === epoch) throw Object.assign(new Error('Community handoff is awaiting successor publication.'), { code: 'COORDINATOR_HANDOFF_PENDING' }); // CHANGE
        if (record.payload.kind !== 'evidence-refresh' && (capabilities.handoff || capabilities.takeover) && !candidates().some(candidate => candidate.deviceId === deviceId)) throw Object.assign(new Error('No eligible directory coordinator is available; the proposal remains preserved.'), { code: 'COORDINATOR_UNAVAILABLE' }); // CHANGE
        if (current.sequence - head.checkpointSequence >= 30) await checkpoint(); // NEW
        const prepared = await prepareCommand(record, current.state, evidence); // CHANGE
        const acceptedAt = Date.now(), state = directoryMembershipTransition(prepared, applyDirectoryDecision(prepared, record, genesisHash, evidence, { deviceId: coordinatorDeviceId, publicKey: coordinatorPublicKey, acceptedAt }), acceptedAt, 'community', 1); // CHANGE // CHANGE
        const decision = signed({ kind: 'community-decision', deviceId, acceptedAt, memberDirectoryProtocol: 1, sequence: current.sequence + 1, previous: current.hash, record, evidence, stateHash: digest(canonical(SYNC_PROTOCOL.community >= 3 ? await proofIndex.capture(state, { commit: false, removed: { exchangeReferences: Object.keys(prepared.exchangeReferences || {}).filter(id => !Object.hasOwn(state.exchangeReferences || {}, id)) } }) : encode(state))) }); // CHANGE
        await immutable(decisionFile(decision.payload.sequence), decision); await recordReceipt(decision); // NEW
        const next = { state, sequence: decision.payload.sequence, hash: communityHash(decision) }; await publishHead({ ...head, sequence: next.sequence, hash: next.hash }, state); // CHANGE
        await remember(next); current = next; return receipt(record.payload.id); // NEW
    } // NEW
    async function exportEvidence(selection) { // CHANGE
        if (SYNC_PROTOCOL.community >= 3) return projectEvidence(selection || {}); // NEW
        await read(); const signedHead = await readJson(headFile(), LIMITS.metadata), incoming = verify(signedHead, 'community-head'); // NEW
        return { ...await loadBundle(signedHead, incoming), ancestry: structuredClone(ancestry) }; // CHANGE: each prior bounded bundle proves its successor's accepted eligibility.
    } // CHANGE
    /** Nonce-bound directory summaries attest only directory facts, never project editing rights. */ // NEW
    async function proofSummary(request, intent) { // NEW
        if (request.operation !== 'community-facts' || digest(canonical(intent)) !== request.intentHash || !intent || Object.keys(intent).some(key => key !== 'selection')) throw proofError('INVALID_PROOF', 'Invalid directory summary intent.'); // NEW
        const position = async () => { const selected = await proofHead(), p = selected.head.payload; return { epoch: p.epoch, sequence: p.sequence, hash: p.hash }; }; // NEW
        return signProofSummary(request, { scope: { kind: 'community', id: communityId }, deviceId, keys, readPosition: position, verifyRole: async accepted => ({ scope: { kind: 'community', id: communityId }, deviceId: coordinatorDeviceId, publicKey: coordinatorPublicKey, epoch: accepted.epoch }), summarize: async () => { const selected = await proofHead(), eligible = await proofIndex.fact(selected.state, 'coordinatorCandidates', deviceId); if (!eligible.record || coordinatorDeviceId !== deviceId) throw proofError('COORDINATOR_UNAVAILABLE', 'The directory coordinator is unavailable here.'); const proof = await projectEvidence(intent.selection); return { sources: [proof], evidenceRoot: proof, summary: { proof } }; } }); // NEW
    } // NEW
    /** Read only the signed current head and its compact snapshot, without hydrating the reducer state. */ // NEW
    async function proofHead() { // NEW
        if (SYNC_PROTOCOL.community < 3) throw proofError('UNSUPPORTED_PROOF_FORMAT', 'Compact community proofs require the current community format.'); // NEW
        const signedHead = await readJson(headFile(), LIMITS.metadata), incoming = verify(signedHead, 'community-head'); // NEW
        if (incoming.epoch !== epoch || incoming.deviceId !== coordinatorDeviceId) throw proofError('INVALID_PROOF', 'Community proof head has an unverified coordinator.'); // NEW
        await checkPosition(incoming); const snapshot = await proofs.readRecord(incoming.proofRef), p = verify(snapshot.value, 'community-state-proof'); // NEW
        if (p.epoch !== incoming.epoch || p.sequence !== incoming.sequence || p.hash !== incoming.hash || p.checkpointId !== incoming.checkpointId || p.genesisHash !== genesisHash) throw proofError('INVALID_PROOF', 'Community proof snapshot differs from its accepted head.'); // NEW
        proofIndex.validate(p.state); return { head: signedHead, snapshot, state: p.state }; // NEW
    } // NEW
    async function proofFacts(selection, selected) { // CHANGE
        selected ||= await proofHead(); const facts = await proofIndex.select(selected.state, selection), dependencies = new Map([[selected.head.payload.proofRef.hash, selected.head.payload.proofRef]]); // CHANGE
        const requests = []; // NEW
        for (const fact of facts.facts) { // NEW
            const nodes = []; // NEW
            for (const node of fact.nodes) { const ref = await proofs.own.describe('index', digest(canonical(node))); nodes.push(ref); dependencies.set(ref.hash, ref); } // NEW
            if (fact.ref) dependencies.set(fact.ref.hash, fact.ref); requests.push({ field: fact.field, key: fact.key, ref: fact.ref, nodes }); // NEW
            const source = fact.field === 'evidence' ? fact.record?.value?.value : null; if (source?.payload?.coordination?.version === 2) { const origin = source.payload.coordination.ref; dependencies.set(canonical(origin), origin); const approval = source.payload.backupApproval?.payload?.projectAuthority?.ref; if (approval) dependencies.set(canonical(approval), approval); } // CHANGE
        } // NEW
        const founder = canvas.genesis?.payload?.data?.evidence; if (founder?.payload?.coordination?.version === 2) { const origin = founder.payload.coordination.ref; dependencies.set(canonical(origin), origin); } // NEW
        const selectedAncestry = selected.snapshot.value.payload.ancestryRef || null; if (selectedAncestry) dependencies.set(selectedAncestry.hash, selectedAncestry); // CHANGE
        const value = { version: 1, kind: 'community-evidence-selection', genesisHash, head: selected.head, snapshotRef: selected.head.payload.proofRef, requests, ...(selectedAncestry ? { ancestryRef: selectedAncestry } : {}) }; // CHANGE
        return proofs.putRecord(value, [...dependencies.values()]); // NEW: only selected paths/leaves are dependencies, never entire community caches.
    } // NEW
    /** Select only this operation's garden, identities and routing claims plus the coordinator witness. */ // NEW
    async function projectEvidence({ shareId, diagramId, identityIds = [], referenceIds = [], listingIds = [], publicationIds = [], candidateIds = [], diagramIds = [], summaryIds = [], deviceIds = [] } = {}) { // CHANGE
        const selected = await proofHead(), selection = {}, add = (field, key) => { safeId(key); if (!selection[field]) selection[field] = []; if (!selection[field].includes(key)) selection[field].push(key); }; // NEW
        if (shareId) { // NEW
            add('gardenShares', shareId); const alias = await proofIndex.fact(selected.state, 'gardenShares', shareId); // NEW
            if (alias.record) { const actual = alias.record.value.value; if (diagramId && diagramId !== actual) throw proofError('PROOF_SCOPE', 'Garden evidence has a different diagram identity.'); diagramId = actual; } // NEW
            add('evidence', shareId); // NEW
        } // NEW
        for (const selectedDiagram of new Set([diagramId, ...diagramIds].filter(Boolean))) { // CHANGE
            add('gardens', selectedDiagram); const garden = await proofIndex.fact(selected.state, 'gardens', selectedDiagram); // NEW
            if (garden.record) { const actual = garden.record.value.value.anchor.shareId; if (shareId && selectedDiagram === diagramId && shareId !== actual) throw proofError('PROOF_SCOPE', 'Garden evidence has a different sharing identity.'); add('evidence', actual); add('gardenShares', actual); } // NEW
        } // NEW
        for (const id of new Set([coordinatorDeviceId, ...candidateIds])) { // NEW
            add('coordinatorCandidates', id); const candidate = await proofIndex.fact(selected.state, 'coordinatorCandidates', id); // CHANGE
            if (candidate.record?.value.value.source === 'hosted') continue; // NEW: scoped hosted authority is retained in signed metadata, without a human witness.
            if (candidate.record) { const p = candidate.record.value.value; add('members', p.userId); add('administrators', p.userId); if (p.witness.membershipIdentityId) add('explicitMembers', p.witness.membershipIdentityId); else { add('evidence', p.witness.evidenceKey); add('gardens', p.witness.anchor.diagramId); add('gardenShares', p.witness.evidenceKey); } } // CHANGE
        } // NEW
        for (const id of deviceIds) { // NEW
            add('transportDevices', id); const selectedDevice = await proofIndex.fact(selected.state, 'transportDevices', id); // NEW
            if (!selectedDevice.record) continue; const device = selectedDevice.record.value.value, anchor = device.witness.anchor; // NEW
            if (device.witness.membershipIdentityId) { add('members', device.identityId); add('explicitMembers', device.witness.membershipIdentityId); continue; } // NEW
            add('members', device.identityId); add('evidence', anchor.shareId); add('gardenShares', anchor.shareId); add('gardens', anchor.diagramId); add('detachments', anchor.diagramId); // NEW
        } // NEW
        for (const id of identityIds) { add('members', id); add('administrators', id); add('explicitMembers', id); } // CHANGE
        for (const id of referenceIds) add('exchangeReferences', id); // NEW
        for (const id of publicationIds) add('publications', id); // NEW
        for (const id of listingIds) add('exchangeListings', id); for (const id of summaryIds) add('gardenSummaries', id); // NEW
        return proofFacts(selection, selected); // CHANGE: all requested facts belong to the same captured signed root.
    } // NEW
    async function proofPage(field, options) { // NEW
        const selected = await proofHead(); return { head: selected.head, snapshot: selected.snapshot, page: await proofIndex.page(selected.state, field, options, proofBudget()) }; // NEW
    } // NEW
    async function loadBundle(signedHead, incoming) { // CHANGE
        if (!Number.isSafeInteger(incoming.sequence) || !Number.isSafeInteger(incoming.checkpointSequence) || incoming.checkpointSequence < 0 || incoming.checkpointSequence > incoming.sequence || incoming.sequence - incoming.checkpointSequence > 30 || !/^[a-f0-9]{64}$/.test(incoming.checkpointId)) throw new Error('Invalid community checkpoint position.'); // CHANGE
        const budget = { used: 0, maximum: LIMITS.replay }; // CHANGE
        const checkpoint = await readJson(path.join(root, 'checkpoints', incoming.checkpointId + '.json'), LIMITS.record, budget), decisions = []; // CHANGE
        for (let sequence = incoming.checkpointSequence + 1; sequence <= incoming.sequence; sequence++) decisions.push(await readJson(decisionFile(sequence, incoming.epoch), LIMITS.record, budget)); // CHANGE
        return { version: 2, genesisHash, head: signedHead, checkpoint, decisions }; // CHANGE
    } // NEW
    /** Restore device-signed adoption intent before exposing a new coordinator or publishing its head. */ // CHANGE
    async function restore() { // CHANGE
        if (restored) return; const saved = await optional(adoptionFile); // CHANGE
        if (saved) { // CHANGE
            const p = verify(saved, 'community-coordinator-position', keys.publicKey); // CHANGE
            if (p.deviceId !== deviceId || p.genesisHash !== genesisHash) throw new Error('Invalid private community authority position.'); // CHANGE
            if (SYNC_PROTOCOL.community >= 3) { // NEW
                validateProofRef(p.ancestryRef, proofs.scope); if (p.ancestryRef.kind !== 'record') throw proofError('INVALID_PROOF', 'Invalid private succession index.'); // NEW
                ancestryRef = p.ancestryRef; receiptRoot = p.receiptRoot || null; // NEW
            } else if (!Array.isArray(p.ancestry) || !p.ancestry.length) throw new Error('Invalid private community authority ancestry.'); // CHANGE
            adoption = p; ancestry = p.ancestry || []; coordinatorDeviceId = p.coordinator.deviceId; coordinatorPublicKey = p.coordinator.publicKey; epoch = p.epoch; Object.assign(canvas, { coordinatorDeviceId, coordinatorPublicKey, coordinatorEpoch: epoch, ...(SYNC_PROTOCOL.community >= 3 ? { coordinatorAncestryRef: ancestryRef } : { coordinatorHistory: p.history, coordinatorAncestry: ancestry }) }); // CHANGE
            await inheritCursors(p.peerCursors || []); // CHANGE
            if (p.pending && deviceId === coordinatorDeviceId && !await optional(headFile())) { current = { ...p.pending, state: SYNC_PROTOCOL.community >= 3 ? await proofIndex.restore(p.pending.state) : decode(p.pending.state) }; await prepareActiveEvidence(current.state); await checkpoint(); current = null; head = null; } // CHANGE: restart completes only a locally prepared successor snapshot.
        } // CHANGE
        restored = true; // CHANGE
    } // CHANGE
    const coordinationState = () => ({ state: current.state, coordination: current.state.coordination, epoch, sequence: current.sequence, headHash: current.hash }); // CHANGE
    const candidates = () => communityCoordinatorCandidates({ ...canvas, members: communityDevices(current.state) }, current.state); // CHANGE
    const verifyTransition = record => verifyCoordinatorTransition(record, { canvas, state: coordinationState(), checkpointId: head.checkpointId, eligibleCandidates: candidates() }); // CHANGE
    async function readiness() { // CHANGE
        await read(); beforeAccept(current.state); const candidate = candidates().find(member => member.deviceId === deviceId); // CHANGE
        if (!candidate) throw new Error('Only a current community administrator device may coordinate.');
        if (current.state.journalProtocol) { const archive = createJournalArchive({ directory: path.join(directory, 'journals'), writeImmutable }); await archive.assertRoot(current.state.journalRoot); await archive.assertRoot(current.state.journalPublishedRoot); } // NEW
        if (current.state.memberMessagingProtocol) await createMemberMessageArchive({ directory: path.join(directory, 'member-messages'), writeImmutable }).assertRoot(current.state.memberMessagesRoot); // NEW // CHANGE
        return coordinatorReadiness(canvas, coordinationState(), head.checkpointId, candidate, keys.privateKey); // CHANGE
    } // CHANGE
    async function beginHandoff(record) { // CHANGE
        if (!capabilities.handoff || coordinatorDeviceId !== deviceId || record?.payload?.mode !== 'planned') throw new Error('Invalid community handoff authority.'); // CHANGE
        await read(); verifyTransition(record); await atomic(path.join(profile, 'community-handoffs', communityId + '.json'), signed({ kind: 'community-handoff', deviceId, transition: record })); // CHANGE
    } // CHANGE
    async function adopt(record) { // CHANGE
        if (record?.payload?.mode === 'planned' ? !capabilities.handoff : !capabilities.takeover) throw new Error('Community transitions are unavailable.'); // CHANGE
        await read(); const transition = verifyTransition(record); // CHANGE
        if (SYNC_PROTOCOL.community >= 3) return commitCompactAdoption(transition, record.payload.parentEvidenceRef || await projectEvidence({ candidateIds: [transition.deviceId] })); // CHANGE
        const { ancestry: prefix, ...parentEvidence } = await exportEvidence(); // CHANGE
        return commitAdoption(transition, { parentEvidence, coordinator: { deviceId: coordinatorDeviceId, publicKey: coordinatorPublicKey }, prefix }, false); // CHANGE
    } // CHANGE
    /** Persist a compact adoption intent before the successor publishes its existing accepted head. */ // NEW
    async function commitCompactAdoption(transition, parentEvidenceRef, { reconciling = false } = {}) { // CHANGE
        const parent = transition.parent, entry = { id: communityId, genesisHash, genesis: canvas.genesis }; // NEW
        const predecessor = await readCommunityProof(parentEvidenceRef, entry, { repository: proofs, ...(!reconciling ? { verifyRole: async () => ({ scope: proofs.scope, deviceId: coordinatorDeviceId, publicKey: coordinatorPublicKey, epoch }) } : {}) }); // CHANGE
        if (canonical(predecessor.position) !== canonical(parent)) throw proofError('PROOF_CONTRADICTION', 'Handoff source position changed.'); // NEW
        const parentManifest = await proofs.readRecord(parentEvidenceRef), prefixRef = parentManifest.value.ancestryRef || null; // NEW
        if (!reconciling && canonical(prefixRef) !== canonical(ancestryRef)) throw proofError('PROOF_CONTRADICTION', 'Handoff changed the accepted predecessor ancestry.'); // NEW
        const nextAncestry = await appendCommunityAuthority(proofs, prefixRef, parentEvidenceRef, transition.record, genesisHash, proofBudget()); // CHANGE
        const cp = verify(await readJson(path.join(root, 'checkpoints', predecessor.head.payload.checkpointId + '.json'), LIMITS.record), 'community-checkpoint', predecessor.role.publicKey); // CHANGE
        let nextReceiptRoot = receiptRoot; // NEW
        if (reconciling || deviceId !== transition.deviceId) { // CHANGE
            const signedHead = await readJson(path.join(epochRoot(transition.epoch), 'heads', safeId(transition.deviceId) + '.json'), LIMITS.metadata), next = verify(signedHead, 'community-head', transition.publicKey); // NEW
            const snapshot = await proofs.readRecord(next.proofRef), p = verify(snapshot.value, 'community-state-proof', transition.publicKey); // NEW
            if (next.epoch !== transition.epoch || next.deviceId !== transition.deviceId || next.checkpointSequence < parent.sequence || next.sequence === parent.sequence && next.hash !== communityHash(transition.record) || p.epoch !== next.epoch || p.sequence !== next.sequence || p.hash !== next.hash || p.checkpointId !== next.checkpointId || canonical(p.ancestryRef) !== canonical(nextAncestry)) throw proofError('PROOF_CONTRADICTION', 'Successor head does not extend the verified handoff.'); // NEW
            proofIndex.validate(p.state); nextReceiptRoot = next.receiptRoot || null; // CHANGE
        } // NEW
        const preserved = reconciling ? await proofFacts({}) : parentEvidenceRef; // NEW
        await immutable(path.join(profile, 'community-branches', communityId, preserved.hash + '.json'), signed({ kind: 'preserved-community-branch', deviceId, proof: preserved })); // CHANGE
        await immutable(path.join(root, 'transitions', transition.epoch + '.json'), transition.record); // NEW
        const pending = !reconciling && deviceId === transition.deviceId ? { pending: { ...current, hash: communityHash(transition.record), state: await proofIndex.capture(current.state) } } : {}; // CHANGE
        const reconciliation = reconciling ? { reconciliationFrom: { epoch, sequence: current.sequence, hash: current.hash } } : {}; // NEW
        const saved = signed({ kind: 'community-coordinator-position', deviceId, genesisHash, epoch: transition.epoch, parent, coordinator: { deviceId: transition.deviceId, publicKey: transition.publicKey }, peerCursors: cp.peerCursors || [], ancestryRef: nextAncestry, receiptRoot: nextReceiptRoot, ...pending, ...reconciliation }); // CHANGE
        await atomic(adoptionFile, saved); restored = false; current = null; head = null; await restore(); return read(); // NEW
    } // NEW
    /** Verify a branch's own predecessor bundle; equal accepted positions can have different covering checkpoints. */ // CHANGE
    async function divergentTransition(record, index) { // CHANGE
        const known = ancestry[index], expectedPrefix = ancestry.slice(0, index); // CHANGE
        let proof = { ...known.parentEvidence, ancestry: expectedPrefix }; // CHANGE
        if (canonical(record) !== canonical(known.transition)) { // CHANGE
            if (record.payload.parentEvidenceId) { // CHANGE
                if (!/^[a-f0-9]{64}$/.test(record.payload.parentEvidenceId)) throw new Error('Invalid directory predecessor evidence identity.'); // CHANGE
                proof = await readJson(path.join(root, 'transition-evidence', record.payload.parentEvidenceId + '.json'), LIMITS.record); // CHANGE
                if (digest(canonical(proof)) !== record.payload.parentEvidenceId) throw new Error('Directory predecessor evidence hash mismatch.'); // CHANGE
            } else if (record.payload.parentEvidence) proof = record.payload.parentEvidence; // CHANGE
        } // CHANGE
        const verified = verifyCommunityAuthority(proof, { id: communityId, genesisHash, genesis: canvas.genesis }); // CHANGE
        if (canonical((proof.ancestry || []).map(frame => communityHash(frame.transition))) !== canonical(expectedPrefix.map(frame => communityHash(frame.transition))) || canonical(record.payload.parent) !== canonical({ epoch: verified.epoch, sequence: verified.head.sequence, hash: verified.head.hash })) throw new Error('Directory transition does not extend the verified predecessor ancestry.'); // CHANGE
        const parentCanvas = { ...canvas, coordinatorDeviceId: verified.coordinator.deviceId, coordinatorPublicKey: verified.coordinator.publicKey }, context = { canvas: parentCanvas, state: { state: verified.state, epoch: verified.epoch, sequence: verified.head.sequence, headHash: verified.head.hash }, checkpointId: verified.head.checkpointId, eligibleCandidates: communityCoordinatorCandidates(parentCanvas, verified.state) }; // CHANGE
        const { ancestry: prefix, ...parentEvidence } = proof; // CHANGE
        return { transition: verifyCoordinatorTransition(record, context), parentEvidence, coordinator: { deviceId: verified.coordinator.deviceId, publicKey: verified.coordinator.publicKey }, prefix }; // CHANGE
    } // CHANGE
    /** Verify siblings against the same accepted predecessor. Directory commands remain recoverable with their original signatures. */ // CHANGE
    async function reconcileCoordinator(record) { // CHANGE
        if (!capabilities.takeover) throw new Error('Community reconciliation is unavailable.'); // CHANGE
        await read(); // CHANGE
        if (SYNC_PROTOCOL.community >= 3) { // NEW
            const branch = await compactSibling(record); if (!branch || compareCoordinatorTransitions(branch.source, branch.incumbent) >= 0) return { adopted: false, epoch }; // NEW
            await commitCompactAdoption(branch.source, branch.source.record.payload.parentEvidenceRef, { reconciling: true }); return { adopted: true, epoch }; // NEW
        } // NEW
        const index = ancestry.findIndex(frame => canonical(frame.transition.payload.parent) === canonical(record?.payload?.parent)); // CHANGE
        if (index < 0 || canonical(ancestry[index].transition) === canonical(record)) return { adopted: false, epoch }; // CHANGE
        const source = await divergentTransition(record, index), incumbent = await divergentTransition(ancestry[index].transition, index); // CHANGE
        if (compareCoordinatorTransitions(source.transition, incumbent.transition) >= 0) return { adopted: false, epoch }; // CHANGE
        await commitAdoption(source.transition, source, true); // CHANGE
        return { adopted: true, epoch }; // CHANGE
    } // CHANGE
    /** Preserve and review all verified commands on a losing epoch before visiting its descendants. */ // CHANGE
    async function processReconciliation(record, budget = { remaining: 32 }) { // CHANGE
        if (!capabilities.takeover || coordinatorDeviceId !== deviceId) return { accepted: [], conflicts: [] }; // CHANGE
        if (SYNC_PROTOCOL.community >= 3) { // NEW
            await read(); const branch = await compactSibling(record), result = { accepted: [], conflicts: [] }; if (!branch) return result; // NEW
            if (compareCoordinatorTransitions(branch.incumbent, branch.source) >= 0) throw new Error('Review only a verified losing directory sibling.'); // NEW
            await reconcileCompactBranch(branch.source, budget, result); return result; // NEW
        } // NEW
        await read(); const index = ancestry.findIndex(frame => canonical(frame.transition.payload.parent) === canonical(record?.payload?.parent)); // CHANGE
        if (index < 0 || canonical(ancestry[index].transition) === canonical(record)) return { accepted: [], conflicts: [] }; // CHANGE
        const source = await divergentTransition(record, index), winner = await divergentTransition(ancestry[index].transition, index); // CHANGE
        if (compareCoordinatorTransitions(winner.transition, source.transition) >= 0) throw new Error('Review only a verified losing directory sibling.'); // CHANGE
        const result = { accepted: [], conflicts: [] }; // CHANGE
        await reconcileBranch(source.transition, source.prefix, source.parentEvidence, source.coordinator, budget, result); // CHANGE
        return result; // CHANGE
    } // CHANGE
    /** A competing advertisement must independently prove the same accepted predecessor and eligible successor. */ // NEW
    async function compactTransition(record) { // NEW
        const entry = { id: communityId, genesisHash, genesis: canvas.genesis }, proof = await readCommunityProof(record?.payload?.parentEvidenceRef, entry, { repository: proofs }); // NEW
        if (canonical(proof.position) !== canonical(record.payload.parent)) throw proofError('PROOF_CONTRADICTION', 'Competing transition changed its source position.'); // NEW
        const candidate = proof.candidate(record.payload.successorDeviceId); // NEW
        return verifyCoordinatorTransition(record, { canvas: { shareId: communityId, diagramId: communityId, coordinatorDeviceId: proof.role.deviceId, coordinatorPublicKey: proof.role.publicKey }, state: { epoch: proof.position.epoch, sequence: proof.position.sequence, headHash: proof.position.hash, coordination: proof.snapshot.payload.state.metadata.coordination }, checkpointId: proof.head.payload.checkpointId, eligibleCandidates: candidate ? [candidate] : [], requiredExtensions: proof.snapshot.payload.requiredExtensions || {} }); // NEW
    } // NEW
    async function compactSibling(record) { // CHANGE
        const budget = proofBudget(); await compactTransition(record); // NEW: authenticate the advertised branch before comparing its navigation index.
        const parent = (await proofs.readRecord(record.payload.parentEvidenceRef, budget)).value; // NEW
        const sourceRef = await appendCommunityAuthority(proofs, parent.ancestryRef || null, record.payload.parentEvidenceRef, record, genesisHash, budget); // NEW
        const fork = await communityAuthorityFork(proofs, ancestryRef, sourceRef, genesisHash, budget); // NEW
        if (!fork.accepted || !fork.source) return null; // NEW
        const source = await compactTransition(fork.source.frame.transition), incumbent = await compactTransition(fork.accepted.frame.transition); // CHANGE
        if (canonical(source.parent) !== canonical(incumbent.parent)) throw proofError('PROOF_CONTRADICTION', 'Competing transition has a different accepted predecessor.'); // CHANGE
        return { source, incumbent }; // CHANGE
    } // CHANGE
    /** Recover losing signed commands through the existing bounded reconciliation journal. */ // NEW
    async function reconcileCompactBranch(transition, budget, result) { // NEW
        if (!budget.remaining) return; const entry = { id: communityId, genesisHash, genesis: canvas.genesis }; // NEW
        const signedHead = await readJson(path.join(epochRoot(transition.epoch), 'heads', safeId(transition.deviceId) + '.json'), LIMITS.metadata), incoming = verify(signedHead, 'community-head', transition.publicKey); // NEW
        const snapshot = await proofs.readRecord(incoming.proofRef), p = verify(snapshot.value, 'community-state-proof', transition.publicKey); // NEW
        if (incoming.epoch !== transition.epoch || incoming.deviceId !== transition.deviceId || incoming.checkpointSequence < transition.parent.sequence || p.epoch !== incoming.epoch || p.sequence !== incoming.sequence || p.hash !== incoming.hash || p.checkpointId !== incoming.checkpointId || p.genesisHash !== genesisHash) throw proofError('PROOF_CONTRADICTION', 'Invalid losing directory head.'); // NEW
        const proofRef = await proofFacts({}, { head: signedHead, snapshot, state: p.state }), verified = await readCommunityProof(proofRef, entry, { repository: proofs }); // NEW
        const complete = await reconcileDecisionPages({ // NEW
            file: path.join(profile, 'directory-reconciliation', communityId, transition.epoch + '.json'), keys, writeAtomic, budget, // NEW
            scope: { communityId, epoch: transition.epoch, deviceId }, start: { sequence: transition.parent.sequence, hash: communityHash(transition.record) }, end: { sequence: incoming.sequence, hash: incoming.hash }, // NEW
            readDecision: async sequence => { // NEW
                const record = await readJson(decisionFile(sequence, transition.epoch), LIMITS.record), value = verify(record, 'community-decision', transition.publicKey); // NEW
                if (value.epoch !== transition.epoch || value.deviceId !== transition.deviceId || value.sequence !== sequence || value.record?.payload?.communityId !== communityId) throw proofError('INVALID_PROOF', 'Invalid losing directory decision.'); return record; // NEW
            }, // NEW
            apply: async decision => { // NEW
                const original = decision.payload.record; if (['evidence-refresh', 'review-import', 'review-dismiss'].includes(original.payload.kind)) return; // NEW
                const prior = await receipt(original.payload.id), id = 'review-' + communityHash(original); if (prior?.requestHash === communityHash(original) || await receipt(id)) return; // NEW
                const record = signRecord({ schema: SYNC_PROTOCOL.community, communityId, id, kind: 'review-import', actorIdentityId: null, authorDeviceId: deviceId, clock: current.state.clock + 1, parents: current.state.heads, data: { source: { entry, decision, proof: proofRef } } }, keys.privateKey); // NEW
                await accept(record); result.conflicts.push({ id, sourceId: original.payload.id }); // NEW
            } // NEW
        }); // NEW
        if (!complete || !budget.remaining) return; // NEW
        for (const child of await reconciliationChildren(path.join(directory, '.trellis', 'collaboration-v' + SYNC_PROTOCOL.community, 'coordination'), transition.epoch)) { // NEW
            if (!budget.remaining) break; const successor = await compactTransition(child); // NEW
            if (successor.parent.epoch !== verified.position.epoch || successor.parent.sequence > incoming.sequence) throw proofError('PROOF_CONTRADICTION', 'Losing descendant does not extend its verified branch.'); // NEW
            await reconcileCompactBranch(successor, budget, result); // NEW
        } // NEW
    } // NEW
    async function reconcileBranch(transition, prefix, parentEvidence, predecessor, budget, result) { // CHANGE
        if (!budget.remaining) return; // CHANGE
        const signedHead = await readJson(path.join(epochRoot(transition.epoch), 'heads', safeId(transition.deviceId) + '.json'), LIMITS.metadata); // CHANGE
        const incoming = verify(signedHead, 'community-head', transition.publicKey); // CHANGE
        if (incoming.epoch !== transition.epoch || incoming.deviceId !== transition.deviceId || incoming.checkpointSequence < transition.parent.sequence) throw new Error('Invalid divergent directory head.'); // CHANGE
        const sourceAncestry = [...prefix, { transition: transition.record, parentEvidence, coordinator: predecessor }], entry = { id: communityId, genesisHash, genesis: canvas.genesis }; // CHANGE
        const proof = { ...await loadBundle(signedHead, incoming), ancestry: sourceAncestry }; // CHANGE
        const authority = verifyCommunityAuthority(proof, entry); // CHANGE
        const complete = await reconcileDecisionPages({ // CHANGE
            file: path.join(profile, 'directory-reconciliation', safeId(communityId), safeId(transition.epoch) + '.json'), keys, writeAtomic, budget, // CHANGE
            scope: { communityId, epoch: transition.epoch, deviceId }, start: { sequence: transition.parent.sequence, hash: communityHash(transition.record) }, end: { sequence: incoming.sequence, hash: incoming.hash }, // CHANGE
            readDecision: async sequence => { // CHANGE
                const decision = await readJson(decisionFile(sequence, transition.epoch), LIMITS.record), p = verify(decision, 'community-decision', transition.publicKey); // CHANGE
                if (p.epoch !== transition.epoch || p.deviceId !== transition.deviceId || p.sequence !== sequence || p.record?.payload?.communityId !== communityId) throw new Error('Invalid divergent directory decision.'); // CHANGE
                return decision; // CHANGE
            }, // CHANGE
            apply: async decision => { // CHANGE
                const original = decision.payload.record, kind = original.payload.kind; // CHANGE
                if (['evidence-refresh', 'review-import', 'review-dismiss'].includes(kind)) return; // CHANGE
                const prior = await receipt(original.payload.id), id = 'review-' + communityHash(original); // CHANGE
                if (prior?.requestHash === communityHash(original) || await receipt(id)) return; // CHANGE
                const record = signRecord({ schema: SYNC_PROTOCOL.community, communityId, id, kind: 'review-import', actorIdentityId: null, authorDeviceId: deviceId, clock: current.state.clock + 1, parents: current.state.heads, data: { source: { entry, decision, proof } } }, keys.privateKey); // CHANGE
                await accept(record); result.conflicts.push({ id, sourceId: original.payload.id }); // CHANGE
            } // CHANGE
        }); // CHANGE
        if (!complete || !budget.remaining) return; // CHANGE
        for (const child of await reconciliationChildren(path.join(directory, '.trellis', 'collaboration-v2', 'coordination'), transition.epoch)) { // CHANGE
            if (!budget.remaining) break; // CHANGE
            const parent = child.payload.parent; let childProof = child.payload.parentEvidence || proof, successor, childAuthority; // CHANGE
            if (child.payload.parentEvidenceId) { // CHANGE
                if (!/^[a-f0-9]{64}$/.test(child.payload.parentEvidenceId)) continue; // CHANGE
                childProof = await readJson(path.join(root, 'transition-evidence', child.payload.parentEvidenceId + '.json'), LIMITS.record); // CHANGE
                if (digest(canonical(childProof)) !== child.payload.parentEvidenceId) throw new Error('Directory transition evidence hash mismatch.'); // CHANGE
            } // CHANGE
            try { // CHANGE
                if (canonical((childProof.ancestry || []).map(frame => communityHash(frame.transition))) !== canonical(sourceAncestry.map(frame => communityHash(frame.transition)))) throw new Error('Directory child has a different ancestry.'); // CHANGE
                childAuthority = verifyCommunityAuthority(childProof, entry); // CHANGE
                if (canonical(parent) !== canonical({ epoch: childAuthority.epoch, sequence: childAuthority.head.sequence, hash: childAuthority.head.hash }) || parent.sequence > incoming.sequence) throw new Error('Directory child does not extend this verified branch.'); // CHANGE
                successor = verifyCoordinatorTransition(child, { canvas: { ...canvas, coordinatorDeviceId: transition.deviceId, coordinatorPublicKey: transition.publicKey }, state: { state: childAuthority.state, epoch: parent.epoch, sequence: parent.sequence, headHash: parent.hash }, checkpointId: childAuthority.head.checkpointId, eligibleCandidates: communityCoordinatorCandidates(canvas, childAuthority.state) }); // CHANGE
            } catch (error) { continue; } // CHANGE
            const { ancestry: childPrefix, ...childParentEvidence } = childProof; // CHANGE
            await reconcileBranch(successor, childPrefix, childParentEvidence, authority.coordinator, budget, result); // CHANGE
        } // CHANGE
    } // CHANGE
    /** Keep transition advertisements compact while retaining exact signed predecessor bundles. */ // CHANGE
    async function coordinationPosition(selection = {}) { // CHANGE
        if (SYNC_PROTOCOL.community >= 3) { await read(); return { epoch, sequence: current.sequence, hash: current.hash, checkpointId: head.checkpointId, communityProofRef: await projectEvidence(selection) }; } // CHANGE
        await read(); const proof = await exportEvidence(), id = digest(canonical(proof)); // CHANGE
        if (transitionProofId !== id) { await immutable(path.join(root, 'transition-evidence', id + '.json'), proof); transitionProofId = id; } // CHANGE
        return { epoch, sequence: current.sequence, hash: current.hash, checkpointId: head.checkpointId, communityProofId: id }; // CHANGE
    } // CHANGE
    async function commitAdoption(transition, { parentEvidence, coordinator, prefix }, reconciling) { // CHANGE
        const { record, parent } = transition, cp = verify(parentEvidence.checkpoint, 'community-checkpoint', coordinator.publicKey); // CHANGE
        const successorHead = path.join(epochRoot(transition.epoch), 'heads', safeId(transition.deviceId) + '.json'); // CHANGE
        if (reconciling || deviceId !== transition.deviceId) { // CHANGE
            const signedHead = await readJson(successorHead, LIMITS.metadata), next = verify(signedHead, 'community-head', transition.publicKey); // CHANGE
            if (next.epoch !== transition.epoch || next.deviceId !== transition.deviceId || next.checkpointSequence < parent.sequence || next.sequence === parent.sequence && next.hash !== communityHash(record)) throw new Error('Invalid successor community checkpoint position.'); // CHANGE
            verifyBundle(await loadBundle(signedHead, next), { id: communityId, genesisHash }, transition, transition.epoch); // CHANGE
        } // CHANGE
        const preserved = reconciling ? await exportEvidence() : { ...parentEvidence, ancestry }; // CHANGE
        await immutable(path.join(profile, 'community-branches', communityId, communityHash(preserved) + '.json'), signed({ kind: 'preserved-community-branch', deviceId, proof: preserved })); // CHANGE
        await immutable(path.join(root, 'transitions', transition.epoch + '.json'), record); // CHANGE
        const history = [...(canvas.coordinatorHistory || []).slice(0, prefix.length), { ...coordinator, epoch: parent.epoch, sequence: parent.sequence, peerCursors: cp.peerCursors || [] }]; // CHANGE
        const pending = !reconciling && deviceId === transition.deviceId ? { pending: { ...current, hash: communityHash(record), state: SYNC_PROTOCOL.community >= 3 ? await proofIndex.capture(current.state) : encode(current.state) } } : {}; // CHANGE
        const reconciliation = reconciling ? { reconciliationFrom: { epoch, sequence: current.sequence, hash: current.hash } } : {}; // CHANGE
        const saved = signed({ kind: 'community-coordinator-position', deviceId, genesisHash, epoch: transition.epoch, parent, coordinator: { deviceId: transition.deviceId, publicKey: transition.publicKey }, history, peerCursors: cp.peerCursors || [], ancestry: [...prefix, { transition: record, parentEvidence, coordinator }], ...pending, ...reconciliation }); // CHANGE
        await atomic(adoptionFile, saved); restored = false; current = null; head = null; await restore(); return read(); // CHANGE
    } // CHANGE
    return { validate: (record, evidence = []) => run(async () => { await read(); const previous = await prepareCommand(record, current.state, evidence); applyDirectoryDecision(previous, record, genesisHash, evidence, { deviceId: coordinatorDeviceId, publicKey: coordinatorPublicKey, acceptedAt: Date.now() }); }), proofSummary: (request, intent) => inspect(() => proofSummary(request, intent)), proofRepository: proofs, proofHead: () => inspect(proofHead), proofFacts: selection => inspect(() => proofFacts(selection)), proofPage: (field, options) => inspect(() => proofPage(field, options)), processReconciliation: (record, budget) => run(() => processReconciliation(structuredClone(record), budget)), initialize: (genesis, evidence) => run(() => initialize(genesis, evidence)), read: () => run(read), snapshot: () => run(async () => { await read(); return structuredClone(coordinationState()); }), coordinationPosition: selection => run(() => coordinationPosition(selection)), coordinatorReadiness: () => run(readiness), beginCoordinatorHandoff: record => run(() => beginHandoff(structuredClone(record))), adoptCoordinator: record => run(() => adopt(structuredClone(record))), reconcileCoordinator: record => run(() => reconcileCoordinator(structuredClone(record))), exportEvidence: selection => inspect(() => exportEvidence(selection)), accept: (record, evidence) => { const proposal = structuredClone(record), proofs = structuredClone(evidence); return run(() => accept(proposal, proofs)); }, checkpoint: () => run(async () => { await read(); await checkpoint(); }), receipt: id => run(() => receipt(id)) }; // CHANGE
} // NEW
