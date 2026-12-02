/** Explicit live-trust and independent-audit paths. Availability is never inferred from roster presence. */ // NEW
import { canonical, digest, makeId, signRecord, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { proofScope, validateProofRef, proofError } from './trellis-proof-store.js'; // NEW

const pendingCodes = new Set(['PROOF_PENDING', 'PROOF_BUSY', 'PROOF_POSITION_CHANGED', 'PEER_DEPENDENCY_PENDING', 'ENOENT', 'ENOSPC', 'EDQUOT', 'EIO', 'EACCES', 'EPERM', 'EMFILE', 'ENFILE', 'EBUSY', 'ABORT_ERR', 'REPLAY_LIMIT', 'REPLAY_TIMEOUT']); // NEW
const unavailableCodes = new Set(['COORDINATOR_UNAVAILABLE', 'COORDINATOR_HANDOFF_PENDING', 'PROOF_COORDINATOR_TIMEOUT']); // NEW
const same = (a, b) => canonical(a) === canonical(b); // NEW
const resultError = error => ({ status: pendingCodes.has(error.code) ? 'pending' : 'invalid', code: error.code || 'INVALID_PROOF', reason: error.code === 'PROOF_POSITION_CHANGED' ? 'The directory changed. Request a fresh authorization.' : pendingCodes.has(error.code) ? 'Required proof evidence is unavailable or verification is incomplete.' : 'Proof authorization failed verification.' }); // NEW
function position(value) { // NEW
    if (!value || typeof value.epoch !== 'string' || !Number.isSafeInteger(value.sequence) || value.sequence < 0 || !/^[a-f0-9]{64}$/.test(value.hash) || Object.keys(value).some(key => !['epoch', 'sequence', 'hash'].includes(key))) throw proofError('INVALID_PROOF', 'Invalid proof position.'); // NEW
    return value; // NEW
} // NEW
function sourceRefs(refs, scope) { // NEW
    if (!Array.isArray(refs) || !refs.length || refs.length > 100) throw proofError('INVALID_PROOF', 'Expected bounded original proof references.'); // NEW
    for (const ref of refs) { validateProofRef(ref, scope); if (ref.kind !== 'record') throw proofError('INVALID_PROOF', 'Original sources must be proof records.'); } // NEW
    return refs; // NEW
} // NEW
function evidenceRoot(ref, scope) { // NEW
    validateProofRef(ref, scope); // NEW
    if (!['record', 'index'].includes(ref.kind)) throw proofError('INVALID_PROOF', 'Evidence roots must identify authorization content.'); // NEW
} // NEW

/** Issue on the coordinator's serialized owner; verifyRole must use the pinned trust anchor. */ // NEW
export async function signProofSummary(request, { scope, deviceId, keys, verifyRole, readPosition, summarize }) { // NEW
    const pinned = proofScope(scope); validateChallenge(request, pinned); // NEW
    const captured = structuredClone(position(await readPosition())), role = await verifyRole(captured); // NEW
    if (!same(role.scope, pinned) || role.deviceId !== deviceId || role.publicKey !== keys.publicKey || role.epoch !== captured.epoch) throw proofError('COORDINATOR_UNAVAILABLE', 'Current authority is required to summarize this scope.'); // NEW
    const supplied = await summarize(request.operation, request.intentHash, captured); // NEW
    sourceRefs(supplied.sources, pinned); evidenceRoot(supplied.evidenceRoot, pinned); // NEW
    if (!same(captured, await readPosition())) throw proofError('PROOF_POSITION_CHANGED', 'Coordinator state changed while preparing the summary.'); // NEW
    return signRecord({ version: 1, kind: 'proof-summary', ...request, coordinatorDeviceId: deviceId, position: captured, evidenceRoot: supplied.evidenceRoot, sources: supplied.sources, summary: supplied.summary }, keys.privateKey); // NEW
} // NEW
function validateChallenge(request, scope) { // NEW
    if (!request || request.version !== 1 || !same(proofScope(request.scope), scope) || typeof request.nonce !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(request.nonce) || typeof request.requesterDeviceId !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(request.requesterDeviceId) || typeof request.operation !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(request.operation) || !/^[a-f0-9]{64}$/.test(request.intentHash) || Object.keys(request).some(key => !['version', 'scope', 'nonce', 'requesterDeviceId', 'operation', 'intentHash'].includes(key))) throw proofError('INVALID_PROOF', 'Invalid proof summary challenge.'); // NEW
} // NEW

/** Instances belong to one authorized caller/scope; no renderer-provided coordinator keys are trusted. */ // NEW
export function createProofAuthority({ scope, requesterDeviceId, verifyRole, verifyHistoricalRole = verifyRole, verifySources, readPosition, readEvidenceRoot, monotonic = () => performance.now(), timeoutMs = 10000 }) { // CHANGE
    const pinned = proofScope(scope), outstanding = new Map(); // NEW
    if (!Number.isFinite(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) throw proofError('INVALID_PROOF', 'Invalid live proof deadline.'); // NEW
    function challenge(operation, intent) { // NEW
        const now = monotonic(); for (const [nonce, entry] of outstanding) if (now >= entry.deadline) outstanding.delete(nonce); // NEW
        if (outstanding.size >= 128) throw proofError('PROOF_BUSY', 'Too many pending live proof requests.'); // NEW
        const request = { version: 1, scope: pinned, nonce: makeId(), requesterDeviceId, operation, intentHash: digest(canonical(intent)) }; // NEW
        validateChallenge(request, pinned); outstanding.set(request.nonce, { request: structuredClone(request), deadline: now + timeoutMs }); return request; // NEW
    } // NEW
    async function verifyLive(response, request) { // NEW
        response = structuredClone(response); request = structuredClone(request); // NEW
        const issued = outstanding.get(request.nonce); outstanding.delete(request.nonce); // NEW
        if (!issued || !same(issued.request, request) || monotonic() >= issued.deadline) throw proofError('PROOF_REPLAY', 'Live proof challenge is expired or already consumed.'); // NEW
        const payload = response?.payload; // NEW
        if (!payload || payload.kind !== 'proof-summary' || Object.keys(payload).some(key => !['version', 'kind', 'scope', 'nonce', 'requesterDeviceId', 'operation', 'intentHash', 'coordinatorDeviceId', 'position', 'evidenceRoot', 'sources', 'summary'].includes(key))) throw proofError('INVALID_PROOF', 'Invalid signed proof summary.'); // NEW
        const reflected = Object.fromEntries(Object.keys(request).map(key => [key, payload[key]])); // NEW
        if (!same(reflected, request)) throw proofError('PROOF_SCOPE', 'Summary does not answer this exact operation.'); // NEW
        const accepted = position(payload.position), role = await verifyRole(accepted); // NEW
        if (!same(role.scope, pinned) || role.deviceId !== payload.coordinatorDeviceId || role.epoch !== accepted.epoch || !verifyRecord(response, role.publicKey)) throw proofError('INVALID_PROOF', 'Summary signer lacks current authority.'); // NEW
        sourceRefs(payload.sources, pinned); evidenceRoot(payload.evidenceRoot, pinned); // NEW
        if (monotonic() >= issued.deadline || !same(accepted, await readPosition()) || readEvidenceRoot && !same(payload.evidenceRoot, await readEvidenceRoot())) throw proofError('PROOF_POSITION_CHANGED', 'Coordinator position or evidence root changed before authorization.'); // CHANGE
        return { status: 'live-trusted', summary: payload.summary, authorization: { version: 1, mode: 'live-trusted', response, sources: payload.sources, evidenceRoot: payload.evidenceRoot, operation: request.operation, intentHash: request.intentHash, position: accepted } }; // NEW
    } // NEW
    async function independent({ sources, evidenceRoot, expectedSummary, operation, intentHash, position: accepted }) { // NEW
        sourceRefs(sources, pinned); validateProofRef(evidenceRoot, pinned); position(accepted); // NEW
        if (!['record', 'index'].includes(evidenceRoot.kind)) throw proofError('INVALID_PROOF', 'Evidence roots must identify authorization content.'); // NEW
        const verified = await verifySources({ sources, evidenceRoot, operation, intentHash, position: accepted }); // NEW
        if (expectedSummary !== undefined && !same(verified.summary, expectedSummary)) throw proofError('PROOF_CONTRADICTION', 'Original evidence contradicts the accepted summary.'); // NEW
        return { status: 'independently-verified', summary: verified.summary, authorization: { version: 1, mode: 'independently-verified', sources, evidenceRoot, operation, intentHash, position: accepted } }; // NEW
    } // NEW
    /** Only transport unavailability permits fallback. Cryptographic failures remain invalid. */ // NEW
    async function authorize({ operation, intent, fetchSummary, fallback }) { // NEW
        intent = structuredClone(intent); fallback = fallback === undefined ? undefined : structuredClone(fallback); // NEW
        let request; // NEW
        try { // NEW
            if (fetchSummary) { // NEW
                request = challenge(operation, intent); let timer; const cancellation = new AbortController(); // NEW
                try { // NEW
                    const response = await Promise.race([Promise.resolve().then(() => fetchSummary(request, { signal: cancellation.signal })), new Promise((_, reject) => { timer = setTimeout(() => reject(proofError('PROOF_COORDINATOR_TIMEOUT', 'Coordinator response timed out.')), timeoutMs); })]); // NEW
                    return await verifyLive(response, request); // NEW
                } catch (error) { if (!unavailableCodes.has(error.code)) throw error; } finally { clearTimeout(timer); cancellation.abort(); outstanding.delete(request.nonce); } // NEW
            } // NEW
            if (!fallback) throw proofError('PROOF_PENDING', 'Original proof evidence is required.'); // NEW
            const result = await independent({ ...fallback, operation, intentHash: digest(canonical(intent)) }); // NEW
            if (!same(result.authorization.position, await readPosition()) || readEvidenceRoot && !same(result.authorization.evidenceRoot, await readEvidenceRoot())) throw proofError('PROOF_POSITION_CHANGED', 'Accepted position or evidence root changed during source verification.'); // CHANGE
            return result; // NEW
        } catch (error) { return resultError(error); } // NEW
    } // NEW
    /** Historical audit always checks original sources, including actions accepted through live trust. */ // NEW
    async function audit(authorization) { // NEW
        try { // NEW
            authorization = structuredClone(authorization); // NEW
            if (authorization?.version !== 1 || !['live-trusted', 'independently-verified'].includes(authorization.mode)) throw proofError('INVALID_PROOF', 'Invalid recorded proof authorization.'); // NEW
            let expectedSummary; // NEW
            if (authorization.mode === 'live-trusted') { // NEW
                const payload = authorization.response?.payload, role = await verifyHistoricalRole(position(authorization.position)); // NEW
                if (!payload || payload.kind !== 'proof-summary' || !same(payload.scope, pinned) || !same(role.scope, pinned) || payload.coordinatorDeviceId !== role.deviceId || role.epoch !== authorization.position.epoch || !verifyRecord(authorization.response, role.publicKey) || !same(payload.sources, authorization.sources) || !same(payload.evidenceRoot, authorization.evidenceRoot) || !same(payload.position, authorization.position) || payload.operation !== authorization.operation || payload.intentHash !== authorization.intentHash) throw proofError('INVALID_PROOF', 'Recorded live authorization was substituted.'); // NEW
                expectedSummary = payload.summary; // NEW
            } // NEW
            return await independent({ ...authorization, expectedSummary }); // NEW
        } catch (error) { return resultError(error); } // NEW
    } // NEW
    return Object.freeze({ authorize, audit, challenge, verifyLive }); // NEW
} // NEW
