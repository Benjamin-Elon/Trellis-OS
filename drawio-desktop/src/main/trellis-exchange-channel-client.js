import { proofBudget } from './trellis-proof-store.js'; // NEW
import { createProofRepository } from './trellis-proof-repository.js'; // NEW
import { createProofVerificationCache } from './trellis-proof-verification-cache.js'; // NEW
import { prepareGardenEvidence } from './trellis-community-protocol.js'; // NEW
/** Authenticated member requests reuse the existing durable signed peer stream; no new offline or replay queue is introduced. */ // NEW
import path from 'node:path'; // NEW
import { canonical, digest, makeId, safeId, signRecord, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { createPeerSubmissions } from './trellis-peer-submissions.js'; // NEW
import { readJson, LIMITS } from './trellis-input-policy.js'; // NEW
import { validateExchangeRoute } from './trellis-exchange-routing.js'; // NEW
import { verifySeedChannelPolicy } from './trellis-exchange-channel-policy.js'; // NEW
import { prepareProofInput, proofInputReferences } from './trellis-proof-input.js';
import { requireExchangePositionProgress, verifyExchangeGardenReceipt } from './trellis-exchange-evidence.js'; // NEW
export const PRIVATE_DELIVERY_TIMEOUT_MS = 30000; // CHANGE: allow bounded native metadata replication before returning pending.
const same = (left, right) => canonical(left) === canonical(right); // NEW
const sameGarden = (left, right) => left?.diagramId === right?.diagramId && (left?.pageId || '') === (right?.pageId || '') && left?.gardenId === right?.gardenId; // NEW

/** Main supplies its current authenticated session and source-accepted route. Renderer payloads cannot choose either. */ // NEW
export function createExchangeChannelClient({ route, sourceAnchor, directory, profile, deviceId, keys, session, assertSession, transport, isOnline = () => false, writeAtomic, writeImmutable, onPublish = async () => {}, timeoutMs = PRIVATE_DELIVERY_TIMEOUT_MS, prepareEvidence, retainProof, monotonic = () => performance.now() }) { // NEW
    const accepted = structuredClone(route), endpoint = validateExchangeRoute(accepted), channelId = 'exchange-channel-' + accepted.agreementId; // NEW
    const canvas = { protocolVersion: 6, shareId: 'exchange-' + digest(accepted.agreementId), diagramId: accepted.originAnchor.diagramId, folderPath: directory, coordinatorDeviceId: endpoint.deviceId, coordinatorPublicKey: endpoint.publicKey, coordinatorEpoch: accepted.originPosition.epoch, members: [{ deviceId, publicKey: keys.publicKey, userId: session.identityId }] }; // NEW
    let generation = 0, closed = false, queue = Promise.resolve(); // NEW
    const available = () => { assertSession(); if (closed || isOnline() !== true) throw Object.assign(new Error('Connect the agreement authorities before submitting a private request.'), { code: 'EXCHANGE_OFFLINE' }); }; // NEW
    let policyProjects = new Set(), verifiedAgreement; // NEW
    const proofReader = createProofRepository({ directory: path.join(directory, '.trellis/proofs'), scope: { kind: 'project', id: sourceAnchor.shareId }, verification: createProofVerificationCache({ directory: path.join(profile, 'proof-verification/project', sourceAnchor.shareId), keys, writeAtomic, assertActive: available }), authorizeOrigin: async ({ ref, purpose }) => purpose === 'read' && ref.scope.kind === 'project' && policyProjects.has(ref.scope.id) }); // NEW: an authenticated route reads only its own agreement replica, never sibling projects.
    const peers = createPeerSubmissions({ canvas, profile, deviceId, keys, writeAtomic, writeImmutable, onPublish, assertActive: available }); // NEW
    function run(operation) { // NEW
        available(); const expected = generation, result = queue.then(async () => { available(); if (expected !== generation) throw new Error('The private request was cancelled.'); return operation(); }); queue = result.catch(() => {}); return result; // NEW
    } // NEW
    function wrapper(id, fields) { return signRecord({ schema: 6, shareId: canvas.shareId, diagramId: canvas.diagramId, id, deviceId, userId: session.identityId, sessionId: 'exchange', ...fields }, keys.privateKey); } // NEW
    async function beginPolicy(id) { // NEW
        safeId(id); const existing = await peers.restore(id); // NEW
        if (existing) { if (existing.submission.proposal.payload.kind !== 'exchange-policy-read' || existing.submission.proposal.payload.userId !== session.identityId) throw new Error('Private read ID was reused for another command.'); return { operationId: id, state: 'submitted' }; } // NEW
        const replyEndpoint = await transport.endpoint(); available(); await peers.enqueue(wrapper(id, { kind: 'exchange-policy-read', nonce: makeId(), replyEndpoint })); available(); // NEW
        return { operationId: id, state: 'submitted' }; // NEW
    } // NEW
    /** A reply is addressable by the original signed stream hash; its accepted acknowledgement alone carries no private contents. */ // NEW
    async function reply(id) { // NEW
        const original = await peers.restore(safeId(id)); if (!original) return { state: 'unknown' }; const outcome = await peers.outcome(original.submission); available(); // NEW
        if (!outcome) return { state: 'pending' }; if (outcome.status !== 'accepted') return { state: 'rejected', code: outcome.code || 'EXCHANGE_MEMBER_REJECTED' }; // NEW
        const filename = path.join(directory, 'replies', safeId(deviceId), digest(canonical([original.submission.sequence, original.hash])) + '.json'); // NEW
        const encrypted = await readJson(filename, LIMITS.record).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); if (!encrypted) return { state: 'pending' }; // NEW
        if (encrypted.payload?.sender?.payload?.deviceId !== canvas.coordinatorDeviceId || encrypted.payload.sender.payload.publicKey !== canvas.coordinatorPublicKey) throw new Error('The private reply is not from the selected originating coordinator.'); // NEW
        const response = await transport.open(encrypted, channelId); available(); if (!response) throw new Error('The accepted private reply targets a different encryption key.'); // NEW
        return { state: 'accepted', response, request: original.submission.proposal.payload }; // NEW
    } // NEW
    async function policyResult(id) { // NEW
        const result = await reply(id); if (result.state !== 'accepted') return result; const { response, request } = result; // NEW
        if (request.kind !== 'exchange-policy-read' || response.state !== 'accepted' || response.agreement?.id !== accepted.agreementId || !same(response.agreement.originAnchor, accepted.originAnchor) || !sameGarden(response.agreement.originGarden, accepted.originGarden) || !accepted.localGardens.every(garden => response.agreement.gardens.some(source => same(source.anchor, sourceAnchor) && sameGarden(source.garden, garden)))) throw new Error('The private policy changed its source-accepted agreement identity.'); // NEW
        if (prepareEvidence) await prepareEvidence(response); else { const sources = response.policy?.payload?.sources; if (!Array.isArray(sources) || sources.length > 128) throw new Error('Invalid private source evidence selection.'); policyProjects = new Set(response.agreement.gardens.map(source => source.anchor.shareId)); const budget = proofBudget(); for (const source of sources) await prepareGardenEvidence(source.evidence, source.anchor, { repository: proofReader, budget, requiredEpochs: source.anchor.shareId === accepted.originAnchor.shareId ? [accepted.originPosition.epoch] : [] }); } available(); // CHANGE // NEW
        const selected = verifySeedChannelPolicy(response.policy, response.agreement, request.nonce), origin = selected.sources.find(source => same(source.anchor, accepted.originAnchor)); requireExchangePositionProgress(accepted.originPosition, origin.evidence, accepted.originAnchor); // NEW
        if (!selected.members.some(member => member.deviceId === deviceId && member.publicKey === keys.publicKey && member.identityId === session.identityId)) throw new Error('The authenticated identity no longer has private agreement access.'); // NEW
        available();
        verifiedAgreement = response.agreement;
        return { state: 'accepted', agreement: response.agreement, policy: response.policy }; // NEW
    } // NEW
    /** Only a new nonce-bound policy read may authorize preparation of a new member delivery. */ // NEW
    async function freshPolicy() { // NEW
        const id = 'policy-' + makeId(); // CHANGE
        await beginPolicy(id); // CHANGE: publishing the slot can wait on a bounded Syncthing scan.
        const deadline = monotonic() + timeoutMs; // CHANGE: give the accepted reply its own delivery window.
        while (monotonic() < deadline) { const current = await policyResult(id); available(); if (current.state === 'accepted') return current; if (current.state === 'rejected') throw Object.assign(new Error('Current private agreement access was rejected.'), { code: 'EXCHANGE_ACCESS_UNAVAILABLE' }); await new Promise(resolve => setTimeout(resolve, 50)); } // NEW
        throw Object.assign(new Error('The private authority read is incomplete; no new member command was submitted.'), { code: 'EXCHANGE_OFFLINE', submissionStatus: 'not-submitted' }); // NEW
    } // NEW
    async function originalIntent(original) { // NEW
        const p = original.submission.proposal.payload; if (p.kind !== 'exchange-member' || p.userId !== session.identityId) throw new Error('Private delivery ID was reused for another request.'); // NEW
        let value; try { value = await transport.open(p.message, channelId); } // CHANGE
        catch (error) { if (!['OperationError', 'DataError'].includes(error.name)) throw error; throw Object.assign(new Error('Resolve the original private operation by exact ID before retrying with a replacement encryption key.'), { code: 'EXCHANGE_OUTCOME_REQUIRED' }); } // NEW
        available(); // NEW
        if (!value?.intent || !verifyRecord(value.intent, keys.publicKey)) throw Object.assign(new Error('Resolve the original private operation by exact ID before retrying with a replacement encryption key.'), { code: 'EXCHANGE_OUTCOME_REQUIRED' }); // NEW
        return value.intent; // NEW
    } // NEW
    /** The original peer index owns randomized encryption. Reopening never constructs a replacement command under the same delivery ID. */ // NEW
    async function beginMember(operation, deliveryId) { // NEW
        safeId(deliveryId); safeId(operation?.id); if (operation.target !== accepted.agreementId || Object.keys(operation).some(key => !['id', 'kind', 'target', 'data'].includes(key)) || !operation.data || Array.isArray(operation.data) || typeof operation.data !== 'object') throw new Error('Invalid private member operation.'); // NEW
        const original = await peers.restore(deliveryId); // NEW
        if (original) { const prior = await originalIntent(original); if (!same(prior.payload.operation, operation)) throw new Error('Private operation ID was reused with different contents.'); return { operationId: operation.id, deliveryId, state: 'submitted' }; } // NEW
        const current = await freshPolicy(), selected = verifySeedChannelPolicy(current.policy, current.agreement, current.policy.payload.nonce), intent = await transport.sign({ schema: 1, kind: 'exchange-member-intent', actorIdentityId: session.identityId, agreementId: accepted.agreementId, operation: structuredClone(operation) }); // NEW
        const own = await transport.endpoint(), recipients = [selected.coordinator.endpoint]; if (own.payload.deviceId !== selected.coordinator.deviceId) recipients.push(own); // NEW
        const message = await transport.seal({ intent }, recipients, channelId); available(); // CHANGE
        try { await peers.enqueue(wrapper(deliveryId, { kind: 'exchange-member', message })); available(); } // NEW
        catch (error) { throw Object.assign(new Error('The private delivery outcome is uncertain. Resolve the original operation ID before retrying.', { cause: error }), { code: 'EXCHANGE_UNCERTAIN' }); } // NEW: any failure after durable publication begins retains the original operation rather than becoming a new offline intent.
        return { operationId: operation.id, deliveryId, state: 'submitted' }; // NEW
    } // NEW
    /** Keep the verified handover's authority graph with the receiving inventory.
     * A channel-local proof alone cannot be read by a workspace reducer. */
    async function retainTransfer(certificate) {
        if (!verifiedAgreement) await freshPolicy();
        const descriptor = certificate?.gardenEvidence?.payload?.descriptor;
        const source = verifiedAgreement.gardens.find(row => row.anchor.shareId === descriptor?.shareId);
        if (!source) throw new Error('The transfer source is outside this agreement.');
        const budget = proofBudget();
        await proofReader.run(async () => {
            await prepareProofInput(certificate, { repository: proofReader, canvas: source.anchor, budget });
            const { proposal } = verifyExchangeGardenReceipt(certificate, source.anchor);
            const command = proposal.maintenance;
            if (command?.kind !== 'handover' || command.agreementId !== accepted.agreementId)
                throw new Error('The source receipt does not authorize this agreement handover.');
        });
        const origins = [...policyProjects].map(id => ({ scope: { kind: 'project', id } }));
        for (const ref of proofInputReferences(certificate)) {
            if (ref.scope.kind !== 'project' || !policyProjects.has(ref.scope.id) || !['record', 'index'].includes(ref.kind))
                throw new Error('The transfer proof is outside this agreement.');
            available();
            await retainProof(ref, proofReader, origins, budget);
        }
        available();
    }
    async function memberResult(deliveryId) { // NEW
        const result = await reply(deliveryId); if (result.state !== 'accepted') return result; const original = await peers.restore(deliveryId), intent = await originalIntent(original); // NEW
        if (result.response.operationId !== intent.payload.operation.id || !['accepted', 'awaiting-validation', 'rejected'].includes(result.response.state)) throw new Error('The private outcome changed its original member operation.'); // NEW
        if (retainProof && intent.payload.operation.kind === 'readTransfer' && result.response.state === 'accepted')
            await retainTransfer(result.response.transfer?.certificate);
        return result.response; // NEW
    } // NEW
    return { beginPolicy: id => run(() => beginPolicy(id)), policyResult: id => run(() => policyResult(id)), beginMember: (operation, deliveryId) => { const captured = structuredClone(operation); return run(() => beginMember(captured, deliveryId)); }, memberResult: id => run(() => memberResult(id)), cancel() { closed = true; generation++; }, drain: () => queue }; // NEW
} // NEW
