import { readCommunityProof } from './trellis-community-proof-reader.js'; // NEW
import { proofBudget } from './trellis-proof-store.js'; // NEW
import { createProofRepository } from './trellis-proof-repository.js'; // NEW
import { prepareGardenEvidence, cloneGardenEvidence } from './trellis-community-protocol.js'; // NEW
import { prepareProofInput } from './trellis-proof-input.js'; // NEW
/** Live source requests travel in the agreement's encrypted metadata folder; garden owners remain the sole effect authority. */ // NEW
import path from 'node:path'; // NEW
import { readJson, LIMITS } from './trellis-input-policy.js'; // NEW
import { canonical, digest, makeId, safeId, SYNC_PROTOCOL, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { verifyGardenEvidence } from './trellis-community-protocol.js'; // NEW
import { verifyExchangeAuthorityResponse, verifyExchangeCoordinatorEndpoint, requireExchangeAuthorityProgress } from './trellis-exchange-evidence.js'; // NEW
const sameGarden = (left, right) => left?.diagramId === right?.diagramId && (left?.pageId || '') === (right?.pageId || '') && left?.gardenId === right?.gardenId; // NEW
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); }; // NEW
const optional = filename => readJson(filename, LIMITS.record).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW

/** Registration supplies verified agreement scopes and bootstrap evidence. This interface is never exposed through preload. */ // NEW
export function createExchangeSourcePort({ agreement, directory, transport, localSource = async () => null, originEvidence, sourceEvidence, rememberOriginAuthority = async () => {}, writeAtomic, writeImmutable, onPublish = async () => {}, isOnline = () => false, timeoutMs = 10000, monotonic = () => performance.now(), proofRepository, retainProof, communityId, communityEntry }) { // NEW
    const scope = structuredClone(agreement), projects = new Map(scope.gardens.map(source => [source.anchor.shareId, source.anchor])); // NEW
    const channelId = 'exchange-source-' + digest(safeId(scope.id)), selectedProofs = new Map(), queues = new Map(), pending = new Map(), served = new Map(); let generation = 0, processQueue = Promise.resolve(); // NEW
    const proofReplica = proofRepository && createProofRepository({ directory: path.join(directory, '.trellis', 'proofs'), scope: { kind: 'project', id: scope.originAnchor.shareId }, writeImmutable, verification: proofRepository.verification, onPublish, authorizeOrigin: async ({ ref, purpose }) => ['record', 'index'].includes(ref.kind) && (ref.scope.kind === 'project' && (purpose === 'read' || projects.has(ref.scope.id)) || ref.scope.kind === 'community' && ref.scope.id === communityId) }); // NEW
    function roots(value) { // NEW
        const pending = [value], seen = new Set(), refs = new Map(); // NEW
        while (pending.length) { const item = pending.pop(); if (!item || typeof item !== 'object' || seen.has(item)) continue; seen.add(item); if (seen.size > 65536) fail('INPUT_LIMIT', 'Source proof metadata exceeds its bounded step.'); if (item.version === 2 && item.ref?.scope?.kind === 'project') refs.set(canonical(item.ref), item.ref); if (item.kind === 'record' && item.scope?.kind === 'community') refs.set(canonical(item), item); pending.push(...Object.values(item)); } return [...refs.values()]; // NEW
    } // NEW
    /** Pinned community proofs may require founder/succession witnesses outside the trade's own source projects. */ // NEW
    async function proofOrigins(refs, source, budget) { // NEW
        const origins = new Map([...projects.keys()].map(id => [id, { scope: { kind: 'project', id } }])), witnesses = []; // NEW
        for (const ref of refs) if (ref.scope.kind === 'community') { // NEW
            if (!communityEntry || ref.scope.id !== communityEntry.id) fail('PROOF_SCOPE', 'Source receipt has no pinned community anchor.'); // NEW
            const verified = await readCommunityProof(ref, communityEntry, { repository: source, budget }); witnesses.push({ proof: verified, entry: communityEntry }); for (const origin of verified.requiredOrigins) if (origin.scope.kind === 'project') origins.set(origin.scope.id, { scope: origin.scope }); // NEW
        } // NEW
        return [...origins.values(), ...witnesses]; // CHANGE
    } // NEW
    /** Only graphs selected by accepted source anchors and independently verified community witnesses enter this private channel. */ // CHANGE
    async function publishProofs(value, source = proofRepository) { // CHANGE
        if (!proofReplica || !source) return; const refs = roots(value), budget = proofBudget(), origins = await proofOrigins(refs, source, budget); // NEW
        const allowed = ref => ['record', 'index'].includes(ref.kind) && ref.scope.kind === 'project' && origins.some(origin => origin.scope && canonical(origin.scope) === canonical(ref.scope)); // NEW
        for (const ref of refs) { const witnessed = origins.some(origin => origin.proof && canonical(origin.proof.ref) === canonical(ref)); await proofReplica.retain(ref, source, { budget, authorizeRoot: allowed, authorizeDependency: dependency => allowed(dependency) || witnessed && dependency.scope.kind === 'project' && ['record', 'index'].includes(dependency.kind) }); } // CHANGE: a verified community graph includes its original succession witnesses, even after their gardens depart.
    } // NEW
    async function prepare(value, anchor) { // NEW
        if (!proofReplica) return; const refs = roots(value); // NEW
        for (const ref of refs) { try { await proofReplica.readRecord(ref); } catch (error) { if (!['ENOENT', 'PROOF_PENDING'].includes(error.code)) throw error; await publishProofs(value); break; } } // NEW
        const budget = proofBudget(), origins = await proofOrigins(refs, proofReplica, budget); // NEW
        await proofReplica.run(() => prepareProofInput(value, { repository: proofReplica, canvas: anchor, entries: communityEntry ? [communityEntry] : [], budget })); // CHANGE
        if (retainProof) for (const ref of refs) await retainProof(ref, proofReplica, origins, budget); // CHANGE: only verified scoped witnesses accompany the existing receiving owner's retention grant.
    } // NEW
    /** Same-process projects retain evidence through their own owners just like remote recipients. */ // NEW
    async function stageLocalRequest(value, provider) { // NEW
        if (!proofReplica || !provider.proofRepository || provider.proofRepository === proofRepository) return; // NEW
        if (!provider.retainProof) fail('PROOF_SCOPE', 'The local source has no authorized evidence-retention owner.'); // NEW
        await publishProofs(value); const refs = roots(value), budget = proofBudget(), origins = await proofOrigins(refs, proofReplica, budget); // NEW
        for (const ref of refs) await provider.retainProof(ref, proofReplica, origins, budget); // NEW
    } // NEW
    function available(expected) { if (expected !== generation || isOnline() !== true) fail('EXCHANGE_OFFLINE', 'The agreement source transport is unavailable.'); } // NEW
    const headFile = shareId => path.join(directory, 'source-requests', safeId(shareId) + '.json'); // NEW
    const replyFile = (shareId, id) => path.join(directory, 'source-replies', safeId(shareId), safeId(id) + '.json'); // NEW
    const replyHead = shareId => path.join(directory, 'source-reply-heads', safeId(shareId) + '.json'); // CHANGE: one active response per source; original signed responses remain explicit exact-ID archives.
    const archivedReply = (shareId, id) => path.join(directory, 'source-reply-archive', safeId(shareId), safeId(id) + '.json'); // CHANGE
    async function responseFor(shareId, id) { // CHANGE
        const head = await optional(replyHead(shareId)); if (head?.payload?.id === id) return head; // CHANGE
        return await optional(archivedReply(shareId, id)) || await optional(replyFile(shareId, id)); // CHANGE: retained legacy responses are read by exact ID, never scanned or rewritten.
    } // CHANGE
    async function publishResponse(request, response, expected) { // CHANGE
        const p = request.payload, filename = p.replyMode === 'head' ? replyHead(p.shareId) : replyFile(p.shareId, p.id); // CHANGE
        const archived = p.replyMode === 'head' ? archivedReply(p.shareId, p.id) : filename; // CHANGE
        available(expected); await writeImmutable(archived, response); available(expected); // CHANGE
        if (p.replyMode === 'head' && canonical(await optional(filename)) !== canonical(response)) { await writeAtomic(filename, JSON.stringify(response)); available(expected); } // CHANGE
        await onPublish([...new Set([archived, filename])]); // CHANGE
        if (p.replyMode === 'head') served.set(p.shareId, { requestHash: digest(canonical(request)), responseHash: digest(canonical(response)) }); // CHANGE: one verified published pair per source bounds idle replay work.
    } // CHANGE
    function binding(input) { // NEW
        const source = scope.gardens.find(source => canonical(source.anchor) === canonical(input.anchor) && sameGarden(source.garden, input.garden)); // NEW
        if (!source) fail('EXCHANGE_SOURCE_INVALID', 'The source does not belong to this registered agreement.'); return source; // NEW
    } // NEW
    async function initial(anchor) { // NEW
        const candidate = selectedProofs.get(anchor.shareId) || await sourceEvidence(anchor), record = candidate?.evidence || candidate; await prepare(record, anchor); verifyGardenEvidence(record, anchor); return record; // NEW
    } // NEW
    function select(anchor, record) { // NEW
        requireExchangeAuthorityProgress(selectedProofs.get(anchor.shareId), record, anchor); selectedProofs.set(anchor.shareId, cloneGardenEvidence(record)); // NEW
    } // NEW
    async function decodeReply(reply, request, source, expected) { // NEW
        await prepare(reply?.payload?.authority, source.anchor); // NEW
        const p = reply?.payload, authority = p && verifyExchangeAuthorityResponse(p.authority, { anchor: source.anchor, nonce: request.payload.id }); // NEW
        const endpoint = authority && verifyExchangeCoordinatorEndpoint(authority.coordinatorEndpoint, authority.evidence.payload); // NEW
        if (p?.schema !== 1 || p.kind !== 'exchange-source-response' || p.contractRevision !== SYNC_PROTOCOL.contractRevision || p.id !== request.payload.id || p.agreementId !== scope.id || p.shareId !== source.anchor.shareId || p.requestHash !== digest(canonical(request)) || p.authorDeviceId !== endpoint?.deviceId || !verifyRecord(reply, endpoint.publicKey) || canonical(p.message?.payload?.sender) !== canonical(authority.coordinatorEndpoint)) fail('EXCHANGE_SOURCE_INVALID', 'Invalid source reply scope or signature.'); // NEW
        const floor = await initial(source.anchor); // CHANGE
        try { requireExchangeAuthorityProgress(floor, authority.evidence, source.anchor); } // CHANGE
        catch (error) { throw Object.assign(error, { code: 'EXCHANGE_SOURCE_STALE_REPLY' }); } // CHANGE: the signed reply may predate the accepted authority after restart.
        const result = await transport.open(p.message, channelId); await prepare(result, source.anchor); available(expected); // NEW
        if (!result || Object.keys(result).some(key => key !== 'result')) fail('EXCHANGE_SOURCE_INVALID', 'Invalid private source reply.'); // NEW
        select(source.anchor, authority.evidence); endpoints.set(source.anchor.shareId, authority.coordinatorEndpoint); return { result: result.result, authority }; // NEW
    } // NEW
    async function deliver(source, operation, expected, retries = 1) { // NEW
        available(expected); const proof = await initial(source.anchor), endpoint = await sourceEndpoint(source.anchor, proof); // NEW
        const ownEvidence = await originEvidence(), own = await transport.endpoint(); available(expected); // NEW
        const origin = requireExchangeAuthorityProgress(selectedProofs.get(scope.originAnchor.shareId), ownEvidence, scope.originAnchor); // NEW
        verifyExchangeCoordinatorEndpoint(own, origin); select(scope.originAnchor, ownEvidence); // NEW
        // Reuse an unresolved signed request: replacing its nonce can outrun a delayed native reply indefinitely. // CHANGE
        let request = pending.get(source.anchor.shareId), priorOperation, priorGarden; // CHANGE
        if (!request) { // CHANGE
            const saved = await optional(headFile(source.anchor.shareId)); // CHANGE
            if (saved?.payload?.authorDeviceId === own.payload.deviceId && verifyRecord(saved, own.payload.publicKey) && !await responseFor(source.anchor.shareId, saved.payload.id)) { // CHANGE
                const opened = await transport.open(saved.payload.message, channelId); // CHANGE
                if (opened) { request = saved; priorOperation = opened.operation; priorGarden = opened.garden; } // CHANGE
            } // CHANGE
        } else { const opened = await transport.open(request.payload.message, channelId); priorOperation = opened?.operation; priorGarden = opened?.garden; } // CHANGE
        if (!request) { // CHANGE
            const id = makeId(), recipients = [endpoint, ...(endpoint.payload.deviceId === own.payload.deviceId ? [] : [own])]; // CHANGE
            const message = await transport.seal({ garden: source.garden, operation }, recipients, channelId); available(expected); // CHANGE
            request = await transport.sign({ schema: 1, kind: 'exchange-source-request', replyMode: 'head', id, agreementId: scope.id, shareId: source.anchor.shareId, originEvidence: ownEvidence, message }); // CHANGE
            priorOperation = operation; priorGarden = source.garden; // CHANGE
        } // CHANGE
        const id = request.payload.id; pending.set(source.anchor.shareId, request); // CHANGE
        available(expected); await publishProofs({ originEvidence: request.payload.originEvidence, operation: priorOperation }); await writeAtomic(headFile(source.anchor.shareId), JSON.stringify(request)); available(expected); await onPublish([headFile(source.anchor.shareId)]); // CHANGE
        const deadline = monotonic() + timeoutMs; // NEW
        while (monotonic() < deadline) { // NEW
            available(expected); const reply = await responseFor(source.anchor.shareId, id); // CHANGE
            if (reply) { // NEW
                let decoded; // CHANGE
                try { decoded = await decodeReply(reply, request, source, expected); } // CHANGE
                catch (error) { if (error.code !== 'EXCHANGE_SOURCE_STALE_REPLY') throw error; } // CHANGE
                pending.delete(source.anchor.shareId); // CHANGE
                if (decoded && decoded.result?.state !== 'retarget') { // CHANGE
                    if (!sameGarden(priorGarden, source.garden) || canonical(priorOperation) !== canonical(operation)) return deliver(source, operation, expected, retries); // CHANGE
                    return operation.kind === 'authority' ? decoded.authority : decoded.result; // CHANGE
                } // CHANGE
                if (!retries) fail('EXCHANGE_OFFLINE', 'The selected source coordinator is changing.'); // CHANGE
                if (operation.kind === 'command') { // CHANGE
                    const outcome = await deliver(source, { kind: 'lookup', operationId: operation.operationId, termsDigest: operation.termsDigest }, expected, 0); // CHANGE
                    if (outcome.state !== 'unknown') return outcome; // CHANGE: the old proof cannot resolve a write under current authority.
                } // CHANGE
                return deliver(source, operation, expected, retries - 1); // CHANGE
            } // NEW
            await new Promise(resolve => setTimeout(resolve, 50)); // NEW
        } // NEW
        fail(operation.kind === 'command' ? 'EXCHANGE_SOURCE_UNCERTAIN' : 'EXCHANGE_OFFLINE', 'The source response is unavailable; its operation ID remains unchanged.'); // NEW
    } // NEW
    /** Cached verified endpoints are replaced only by a nonce-bound source response or a newer verified registration. */ // NEW
    async function sourceEndpoint(anchor, proof) { // NEW
        const saved = endpoints.get(anchor.shareId); if (saved) { try { verifyExchangeCoordinatorEndpoint(saved, proof.payload); return saved; } catch (_) { /* A verified successor requires its own endpoint. */ } } // NEW
        const candidate = await sourceEvidence(anchor, { endpoint: true }); // NEW
        const endpoint = candidate?.coordinatorEndpoint; // NEW
        if (endpoint) { requireExchangeAuthorityProgress(proof, candidate.evidence, anchor); verifyExchangeCoordinatorEndpoint(endpoint, candidate.evidence.payload); select(anchor, candidate.evidence); return endpoint; } // NEW
        fail('EXCHANGE_OFFLINE', 'The source coordinator has not published an authenticated encryption endpoint.'); // NEW
    } // NEW
    const endpoints = new Map(); // NEW
    function validateOperation(operation) { // NEW
        if (!operation || !['authority', 'inspect', 'lookup', 'command'].includes(operation.kind)) fail('EXCHANGE_SOURCE_INVALID', 'Unsupported source operation.'); // NEW
        const fields = { authority: ['kind'], inspect: ['kind', 'termsDigest', 'approvalId'], lookup: ['kind', 'termsDigest', 'operationId'], command: ['kind', 'termsDigest', 'operationId', 'command'] }[operation.kind]; // NEW
        if (Object.keys(operation).some(key => !fields.includes(key)) || operation.kind !== 'authority' && !/^[a-f0-9]{64}$/.test(operation.termsDigest)) fail('EXCHANGE_SOURCE_INVALID', 'Invalid source operation fields.'); // NEW
        try { if (operation.kind === 'inspect') safeId(operation.approvalId); if (['lookup', 'command'].includes(operation.kind)) safeId(operation.operationId); } catch (_) { fail('EXCHANGE_SOURCE_INVALID', 'Choose the exact source approval or operation ID.'); } // NEW
        if (operation.kind === 'command' && (!operation.command || !['prepare', 'release', 'handover', 'amendment', 'settle'].includes(operation.command.kind) || operation.command.agreementId !== scope.id || operation.command.termsDigest !== operation.termsDigest)) fail('EXCHANGE_SOURCE_INVALID', 'Invalid internal source command.'); // NEW
    } // NEW
    async function request(input, operation) { // NEW
        const expected = generation; available(expected); const source = binding(input), captured = structuredClone(operation), prior = queues.get(source.anchor.shareId) || Promise.resolve(); // NEW
        validateOperation(captured); // NEW
        const result = prior.then(async () => { // NEW
            available(expected); const provider = await localSource(source.anchor); // NEW
            if (provider) { // NEW: same-process sources use their accepted owner directly, without waiting for another polling pass.
                const ownEvidence = await originEvidence(), own = await transport.endpoint(), origin = requireExchangeAuthorityProgress(await initial(scope.originAnchor), ownEvidence, scope.originAnchor); // NEW
                verifyExchangeCoordinatorEndpoint(own, origin); const nonce = makeId(), record = await provider.authority(nonce); // NEW
                const authority = verifyExchangeAuthorityResponse(record, { anchor: source.anchor, nonce }); requireExchangeAuthorityProgress(await initial(source.anchor), authority.evidence, source.anchor); // NEW
                await stageLocalRequest({ ownEvidence, operation: captured }, provider); // NEW
                available(expected);
                select(source.anchor, authority.evidence);
                const result = captured.kind === 'authority' ? authority : await provider.operate(source.garden, captured);
                available(expected);
                // A command can advance its own source while the agreement is processing other
                // gardens. Bind the result to the post-command position just like a remote reply.
                let current = authority;
                if (captured.kind === 'command') {
                    const challenge = makeId();
                    current = verifyExchangeAuthorityResponse(await provider.authority(challenge), { anchor: source.anchor, nonce: challenge });
                    requireExchangeAuthorityProgress(authority.evidence, current.evidence, source.anchor);
                }
                await publishProofs({ authority: current, result }, provider.proofRepository || proofRepository);
                await prepare({ authority: current, result }, source.anchor);
                available(expected);
                select(source.anchor, current.evidence);
                return result;
            } // NEW
            return deliver(source, captured, expected); // NEW
        }); queues.set(source.anchor.shareId, result.catch(() => {})); return result; // NEW
    } // NEW
    async function reply(request, provider, result, expected) { // NEW
        const p = request.payload; await prepare(p.originEvidence, scope.originAnchor); const proof = verifyGardenEvidence(p.originEvidence, scope.originAnchor), recipient = p.message.payload.sender; // NEW
        verifyExchangeCoordinatorEndpoint(recipient, proof); // NEW
        const authority = await provider.authority(p.id), source = verifyExchangeAuthorityResponse(authority, { anchor: projects.get(p.shareId), nonce: p.id }); // NEW
        const message = await transport.seal({ result }, [recipient], channelId); available(expected); // NEW
        await publishProofs({ authority, result }, provider.proofRepository || proofRepository); // NEW
        const response = await transport.sign({ schema: 1, kind: 'exchange-source-response', id: p.id, agreementId: scope.id, shareId: p.shareId, requestHash: digest(canonical(request)), authority, message }); // NEW
        await publishResponse(request, response, expected); // CHANGE
        endpoints.set(p.shareId, source.coordinatorEndpoint); // NEW
    } // NEW
    async function serve(anchor, provider, expected) { // NEW
        const request = await optional(headFile(anchor.shareId)); if (!request) return; const p = request.payload, cachedPair = served.get(anchor.shareId); // CHANGE
        if (cachedPair?.requestHash === digest(canonical(request))) { // CHANGE
            const response = await optional(replyHead(anchor.shareId)); // CHANGE
            if (response && digest(canonical(response)) === cachedPair.responseHash) return; // CHANGE: identical verified bytes need no authority writes or repeated signature work.
        } // CHANGE
        if (p?.schema !== 1 || p.kind !== 'exchange-source-request' || p.contractRevision !== SYNC_PROTOCOL.contractRevision || p.agreementId !== scope.id || p.shareId !== anchor.shareId) fail('EXCHANGE_SOURCE_INVALID', 'Invalid agreement source request.'); safeId(p.id); // NEW
        await prepare(p.originEvidence, scope.originAnchor); // NEW
        const origin = requireExchangeAuthorityProgress(await initial(scope.originAnchor), p.originEvidence, scope.originAnchor), recipient = p.message?.payload?.sender; // NEW
        const signer = verifyExchangeCoordinatorEndpoint(recipient, origin); // NEW
        if (p.authorDeviceId !== signer.deviceId || !verifyRecord(request, signer.publicKey) || !verifyRecord(p.message, signer.publicKey) || p.message.payload.channelId !== channelId) fail('EXCHANGE_SOURCE_INVALID', 'Only the selected originating coordinator may request source effects.'); // NEW
        await rememberOriginAuthority({ sourceAnchor: anchor, anchor: scope.originAnchor, evidence: p.originEvidence, coordinatorEndpoint: recipient }); // NEW: source restart must not restore an older originating epoch after acknowledging a successor.
        select(scope.originAnchor, p.originEvidence); available(expected); // NEW
        if (p.replyMode !== undefined && p.replyMode !== 'head') fail('EXCHANGE_SOURCE_INVALID', 'Unsupported source response mode.'); // CHANGE
        const cached = await responseFor(anchor.shareId, p.id); // CHANGE
        if (cached) { // NEW
            await prepare(cached.payload?.authority, anchor); const current = verifyExchangeAuthorityResponse(cached.payload?.authority, { anchor, nonce: p.id }), endpoint = current.coordinatorEndpoint.payload; // NEW
            if (cached.payload.requestHash !== digest(canonical(request)) || cached.payload.agreementId !== scope.id || cached.payload.id !== p.id || cached.payload.shareId !== anchor.shareId || cached.payload.authorDeviceId !== endpoint.deviceId || !verifyRecord(cached, endpoint.publicKey)) fail('EXCHANGE_SOURCE_INVALID', 'Source request ID or cached reply was changed.'); // CHANGE
            if (p.replyMode === 'head') await publishResponse(request, cached, expected); return; // CHANGE: restore the exact verified reply if its mutable delivery head disappeared or changed.
        } // NEW
        let opened; try { opened = await transport.open(p.message, channelId); } catch (error) { if (!['OperationError', 'DataError'].includes(error.name)) throw error; return reply(request, provider, { state: 'retarget' }, expected); } available(expected); // NEW: a valid immutable request may still target the predecessor's encryption key.
        if (!opened) return reply(request, provider, { state: 'retarget' }, expected); // NEW
        if (Object.keys(opened).some(key => !['garden', 'operation'].includes(key))) fail('EXCHANGE_SOURCE_INVALID', 'Invalid private source request.'); // NEW
        await prepare(opened, anchor); // NEW
        const selected = binding({ anchor, garden: opened.garden }), operation = opened.operation; // NEW
        validateOperation(operation); // NEW
        const result = operation.kind === 'authority' ? { state: 'current' } : await provider.operate(selected.garden, operation); available(expected); // NEW
        return reply(request, provider, result, expected); // NEW
    } // NEW
    async function process(expected) { // NEW
        available(expected); const diagnostics = []; // NEW
        for (const anchor of projects.values()) { try { const provider = await localSource(anchor); if (provider) await serve(anchor, provider, expected); } catch (error) { diagnostics.push({ shareId: anchor.shareId, code: error.code || 'EXCHANGE_SOURCE_UNAVAILABLE', reason: error.message }); } } // NEW
        available(expected); return diagnostics; // NEW
    } // NEW
    return { publishEvidence: publishProofs, prepareEvidence: prepare, request, authority: anchor => { const source = scope.gardens.find(source => canonical(source.anchor) === canonical(anchor)); if (!source) throw new Error('Unknown agreement source.'); return request(source, { kind: 'authority' }); }, process: () => { const expected = generation, result = processQueue.then(() => process(expected)); processQueue = result.catch(() => {}); return result; }, cancel() { generation++; } }; // NEW
} // NEW
