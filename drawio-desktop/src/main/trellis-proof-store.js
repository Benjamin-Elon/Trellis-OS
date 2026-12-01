/** Immutable evidence storage. References are scoped content addresses, never filenames or URLs. */ // CHANGE
import path from 'node:path'; // NEW
import fs from 'node:fs/promises'; // NEW
import { canonical, digest, safeId } from './trellis-share-protocol.js'; // NEW
import { readBounded, parseJson, LIMITS, policy } from './trellis-input-policy.js'; // NEW

export const PROOF_VERSION = 1; // NEW
const kinds = new Set(['record', 'history', 'index', 'image', 'manifest']); // CHANGE
const hashPattern = /^[a-f0-9]{64}$/; // NEW
export const proofError = (code, message) => Object.assign(new Error(message), { code }); // NEW
export const proofPending = ref => Object.assign(proofError('PROOF_PENDING', 'Required proof content is still arriving or unavailable.'), ref ? { ref: structuredClone(ref) } : {}); // CHANGE: request/retry callers retain the exact missing dependency identity. // NEW

/** A scope is pinned by the caller's authorized project/community, not by received content. */ // NEW
export function proofScope(scope) { // NEW
    if (!scope || !['project', 'community'].includes(scope.kind) || Object.keys(scope).some(key => !['kind', 'id'].includes(key))) throw proofError('INVALID_PROOF', 'Invalid proof scope.'); // NEW
    return { kind: scope.kind, id: safeId(scope.id) }; // NEW
} // NEW

/** Validate the complete reference before constructing any filesystem path. */ // NEW
export function validateProofRef(ref, scope) { // NEW
    if (!ref || ref.version !== PROOF_VERSION || !kinds.has(ref.kind) || !hashPattern.test(ref.hash) || !Number.isSafeInteger(ref.bytes) || ref.bytes < 1 || Object.keys(ref).some(key => !['version', 'scope', 'kind', 'hash', 'bytes'].includes(key))) throw proofError('INVALID_PROOF', 'Invalid proof reference.'); // NEW
    const pinned = proofScope(scope), actual = proofScope(ref.scope); // NEW
    if (canonical(pinned) !== canonical(actual)) throw proofError('PROOF_SCOPE', 'Proof belongs to a different authority scope.'); // NEW
    const maximum = ref.kind === 'index' ? 16384 : ref.kind === 'image' ? LIMITS.raster : ref.kind === 'history' ? LIMITS.record : LIMITS.metadata; // CHANGE: retained signed receipts preserve the existing single-record limit, without raising metadata or document limits.
    if (ref.bytes > maximum) throw proofError('INPUT_LIMIT', 'Proof object exceeds its byte limit.'); // NEW
    return ref; // NEW
} // NEW

/** Each operation owns its budget; resumable callers start a new bounded step explicitly. */ // NEW
export function proofBudget({ signal, maximum = LIMITS.replay, timeoutMs = LIMITS.timeout } = {}) { // NEW
    if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > LIMITS.replay || !Number.isFinite(timeoutMs) || timeoutMs < 1 || timeoutMs > LIMITS.timeout) throw proofError('INPUT_LIMIT', 'Invalid proof verification budget.'); // NEW
    return { used: 0, maximum, signal, deadline: performance.now() + timeoutMs }; // NEW
} // NEW
export function checkProofBudget(budget) { // NEW
    if (budget?.signal?.aborted) throw proofError('ABORT_ERR', 'Proof verification was canceled.'); // NEW
    if (budget && performance.now() >= budget.deadline) throw proofError('REPLAY_TIMEOUT', 'Proof verification step exceeded its deadline.'); // NEW
} // NEW

/** No eager graph hydration, archive enumeration, or automatic collection occurs on reads. */ // NEW
export function createProofStore({ directory, scope, writeImmutable, loadBytes, describeRef, allowForeignDependencies = false, onPublish = async () => {} }) { // CHANGE
    const pinned = Object.freeze(proofScope(scope)), root = path.resolve(directory); // NEW
    const location = ref => { validateProofRef(ref, pinned); return path.join(root, ref.kind, ref.hash + (ref.kind === 'image' ? '.bin' : '.json')); }; // NEW
    async function readBytes(ref, budget = proofBudget()) { // NEW
        checkProofBudget(budget); const filename = location(ref); // NEW
        let bytes; // NEW
        if (loadBytes) { // NEW: verification workers request bytes from the authorized main-process owner rather than opening files.
            const supplied = await loadBytes(ref); if (supplied === undefined || supplied === null) throw proofPending(ref); // NEW
            bytes = Buffer.from(supplied); budget.used += bytes.length; checkProofBudget(budget); // NEW
            if (budget.used > budget.maximum) throw proofError('REPLAY_LIMIT', 'Proof dependencies exceed their combined byte limit.'); // NEW
            if (bytes.length !== ref.bytes || digest(bytes) !== ref.hash) throw proofError('PROOF_HASH', 'Proof content failed hash verification.'); // NEW
            return bytes; // NEW
        } // NEW
        try { // NEW
            const stat = await fs.lstat(filename); // NEW
            if (!stat.isFile() || stat.isSymbolicLink()) throw proofError('INVALID_PROOF', 'Proof content must be an ordinary file.'); // NEW
            const real = await fs.realpath(filename); // NEW
            if (path.relative(root, real).split(path.sep).includes('..') || path.isAbsolute(path.relative(root, real))) throw proofError('PROOF_SCOPE', 'Proof content escaped its storage scope.'); // NEW
            bytes = await readBounded(filename, ref.bytes, null, budget); // NEW
        } catch (error) { if (error.code === 'ENOENT') throw proofPending(ref); throw error; } // NEW
        checkProofBudget(budget); // NEW
        if (bytes.length !== ref.bytes || digest(bytes) !== ref.hash) throw proofError('PROOF_HASH', 'Proof content failed hash verification.'); // NEW
        return bytes; // NEW
    } // NEW
    async function read(ref, budget) { // NEW
        if (ref?.kind === 'image') throw proofError('INVALID_PROOF', 'Use a verified image read for image content.'); // NEW
        const raw = (await readBytes(ref, budget)).toString('utf8'), value = parseJson(raw, ref.bytes); // NEW
        if (canonical(value) !== raw) throw proofError('INVALID_PROOF', 'Proof content is not canonically encoded.'); // NEW
        return value; // NEW
    } // NEW
    async function put(kind, value, options = {}) { // NEW
        const bytes = kind === 'image' ? Buffer.from(value) : Buffer.from(canonical(value)), ref = { version: PROOF_VERSION, scope: pinned, kind, hash: digest(bytes), bytes: bytes.length }; // NEW
        const filename = location(ref); checkProofBudget(options.budget); // NEW
        if (kind === 'image') policy.rasterInfo(bytes); // NEW: evidence media must satisfy the existing raster/pixel policy before publication.
        else parseJson(bytes.toString('utf8'), ref.bytes); // NEW: reject undefined/sparse values which JavaScript can otherwise encode as invalid canonical JSON.
        if (!writeImmutable) throw proofError('PROOF_READ_ONLY', 'This proof store cannot publish content.'); // NEW
        try { // NEW
            await fs.access(filename); // NEW
            const existing = await readBytes(ref, options.budget); // NEW
            if (!existing.equals(bytes)) throw proofError('PROOF_HASH', 'Immutable proof content differs at its address.'); // NEW
        } catch (error) { // NEW
            if (error.code !== 'ENOENT') throw error; // NEW
            try { await writeImmutable(filename, kind === 'image' ? bytes : bytes.toString('utf8'), { canonicalText: true, beforeCommit: () => checkProofBudget(options.budget) }); } // CHANGE: an obsolete/canceled proof step cannot publish after a slow flush.
            catch (failure) { if (failure.code !== 'EEXIST') throw failure; await readBytes(ref, options.budget); } // NEW
        } // NEW
        checkProofBudget(options.budget); await onPublish([filename]); return Object.freeze({ ...ref, scope: { ...pinned } }); // NEW
    } // NEW
    /** Records make their dependency closure explicit; consumers select which edges to resolve. */ // NEW
    async function putRecord(value, dependencies = [], options) { // NEW
        for (const ref of dependencies) validateProofRef(ref, allowForeignDependencies ? ref.scope : pinned); // CHANGE: declarations never authorize reading another origin; the owning repository decides each access.
        const kind = options?.kind || 'record'; if (!['record', 'history'].includes(kind)) throw proofError('INVALID_PROOF', 'Invalid proof record kind.'); // NEW
        return put(kind, { version: PROOF_VERSION, scope: pinned, dependencies, value }, options); // CHANGE
    } // NEW
    async function readRecord(ref, budget) { // NEW
        if (!['record', 'history'].includes(ref?.kind)) throw proofError('INVALID_PROOF', 'Expected a proof record.'); // CHANGE
        const record = await read(ref, budget); // NEW
        if (record?.version !== PROOF_VERSION || canonical(proofScope(record.scope)) !== canonical(pinned) || !Array.isArray(record.dependencies) || !Object.hasOwn(record, 'value') || Object.keys(record).some(key => !['version', 'scope', 'dependencies', 'value'].includes(key))) throw proofError('INVALID_PROOF', 'Invalid proof record.'); // NEW
        for (const dependency of record.dependencies) validateProofRef(dependency, allowForeignDependencies ? dependency.scope : pinned); // CHANGE
        return record; // NEW
    } // NEW
    /** Index edges carry hashes; recover bounded sizes locally without trusting directory listings. */ // NEW
    async function describe(kind, hash) { // NEW
        const candidate = { version: PROOF_VERSION, scope: pinned, kind, hash, bytes: 1 }, filename = location(candidate); // NEW
        if (describeRef) { const ref = validateProofRef(await describeRef(pinned, kind, hash), pinned); if (ref.kind !== kind || ref.hash !== hash) throw proofError('PROOF_HASH', 'Proof description differs from its requested address.'); return ref; } // NEW: workers obtain bounded descriptions from the same authorized owner as dependency bytes.
        let stat; try { stat = await fs.lstat(filename); } catch (error) { if (error.code === 'ENOENT') throw proofPending(); throw error; } // NEW
        if (!stat.isFile() || stat.isSymbolicLink()) throw proofError('INVALID_PROOF', 'Proof content must be an ordinary file.'); // NEW
        return validateProofRef({ ...candidate, bytes: stat.size }, pinned); // NEW
    } // NEW
    async function readImage(ref, budget) { // NEW
        if (ref?.kind !== 'image') throw proofError('INVALID_PROOF', 'Expected a proof image.'); // NEW
        const bytes = await readBytes(ref, budget), info = policy.rasterInfo(bytes); return { bytes, ...info }; // NEW
    } // NEW
    return Object.freeze({ scope: pinned, directory: root, location, describe, put, read, putRecord, readRecord, readBytes, readImage }); // NEW
} // NEW
