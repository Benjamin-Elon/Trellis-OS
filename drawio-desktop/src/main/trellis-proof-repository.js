/** Owner-controlled replicas preserve origin addresses without making a hash an access grant. */ // NEW
import path from 'node:path'; // NEW
import { AsyncLocalStorage } from 'node:async_hooks'; // NEW
import { canonical, digest } from './trellis-share-protocol.js'; // NEW
import { parseJson } from './trellis-input-policy.js'; // NEW
import { createProofStore, proofScope, validateProofRef, proofBudget, checkProofBudget, proofError } from './trellis-proof-store.js'; // NEW

const contexts = new AsyncLocalStorage(), projectHandles = new WeakMap(); // CHANGE
const sameScope = (left, right) => canonical(left) === canonical(right); // NEW
/** Workers and domain owners establish their own repository; none is inferred from incoming data. */ // NEW
export function withProofRepository(repository, operation) { return contexts.getStore()?.repository === repository ? operation() : contexts.run({ repository, prepared: new Map() }, operation); } // CHANGE: nested calls in one existing owner transaction share scoped facts; unrelated requests establish a fresh context.
export function currentProofRepository() { const context = contexts.getStore(); if (!context) throw proofError('PROOF_PENDING', 'No authorized proof repository is available.'); return context.repository; } // CHANGE
const preparedKey = (ref, entry) => canonical([ref.scope, ref.hash, entry.id, entry.genesisHash]); // NEW
/** Only an already verified result from this operation's repository enters the synchronous reducer boundary. */ // NEW
export function cacheCommunityProof(repository, ref, entry, verified) { const context = contexts.getStore(); if (context && context.repository === repository) context.prepared.set(preparedKey(ref, entry), verified); } // NEW
export function preparedCommunityProof(ref, entry) { // NEW
    validateProofRef(ref, { kind: 'community', id: entry.id }); // NEW
    const verified = contexts.getStore()?.prepared.get(preparedKey(ref, entry)); // NEW
    if (!verified) throw proofError('PROOF_PENDING', 'Required community proof has not been verified for this operation.'); return verified; // NEW
} // NEW
const projectKey = (evidence, anchor) => canonical(['project-authority', evidence.ref, anchor.shareId, anchor.diagramId, anchor.genesisCoordinatorPublicKey || anchor.coordinatorPublicKey]); // NEW
/** Freeze only the selected current attestation and requested historical facts, never hydrate a succession graph. */ // NEW
function freezeAuthority(value) { // NEW
    const pending = [value], seen = new Set(); while (pending.length) { const selected = pending.pop(); if (!selected || typeof selected !== 'object' || seen.has(selected)) continue; seen.add(selected); pending.push(...Object.values(selected)); Object.freeze(selected); } return value; // NEW
} // NEW
/** Authorized native evidence objects carry immutable verification handles; serialization deliberately drops the handle. */ // CHANGE
export function cacheProjectAuthority(repository, evidence, anchor, verified) { // NEW
    freezeAuthority(verified); projectHandles.set(evidence, { key: projectKey(evidence, anchor), ref: canonical(evidence.ref), verified }); // NEW: no hash-addressed global cache can reveal another owner's evidence.
    const context = contexts.getStore(); if (!context || context.repository !== repository) return; // NEW
    context.prepared.set(projectKey(evidence, anchor), verified); context.prepared.set('project-record:' + evidence.ref.hash, verified.record); context.prepared.set('project-view:' + evidence.ref.hash, verified); // CHANGE
} // NEW
export function preparedProjectAuthority(evidence, anchor) { // NEW
    validateProofRef(evidence?.ref, { kind: 'project', id: anchor.shareId }); const key = projectKey(evidence, anchor), handle = projectHandles.get(evidence), verified = contexts.getStore()?.prepared.get(key) || (handle?.key === key ? handle.verified : null); // CHANGE
    if (!verified) throw proofError('PROOF_PENDING', 'Required project succession has not been verified for this operation.'); return verified; // NEW
} // NEW
export function preparedProjectAuthorityRecord(evidence) { // NEW
    validateProofRef(evidence?.ref, evidence?.ref?.scope); const handle = projectHandles.get(evidence), record = contexts.getStore()?.prepared.get('project-record:' + evidence.ref.hash) || (handle?.ref === canonical(evidence.ref) ? handle.verified.record : null); // CHANGE
    if (!record) throw proofError('PROOF_PENDING', 'Required project authority record has not been resolved.'); return record; // NEW
} // NEW
export function preparedProjectAuthorityView(evidence) { // NEW
    validateProofRef(evidence?.ref, evidence?.ref?.scope); const handle = projectHandles.get(evidence), view = contexts.getStore()?.prepared.get('project-view:' + evidence.ref.hash) || (handle?.ref === canonical(evidence.ref) ? handle.verified : null); // CHANGE
    if (!view) throw proofError('PROOF_PENDING', 'Required project authority facts have not been resolved.'); return view; // NEW
} // NEW
/** Native copies may carry the same verified immutable object; transport/worker serialization does not call this function. */ // NEW
export function copyProjectAuthorityHandle(source, target) { // NEW
    const handle = projectHandles.get(source); if (handle && handle.ref === canonical(source.ref) && handle.ref === canonical(target?.ref)) projectHandles.set(target, handle); // NEW
} // NEW

/** One repository belongs to one project/community and has no access to sibling stores. */ // NEW
export function createProofRepository({ directory, scope, writeImmutable, loadBytes, describeRef, verification, onPublish, authorizeOrigin = async () => false }) { // CHANGE
    const owner = proofScope(scope), destinationId = digest(path.resolve(directory)), stores = new Map(); // CHANGE // NEW
    function originStore(origin) { // NEW
        const pinned = proofScope(origin), key = canonical(pinned); // NEW
        if (!stores.has(key)) stores.set(key, createProofStore({ directory: path.join(directory, pinned.kind, pinned.id), scope: pinned, writeImmutable, loadBytes, describeRef, allowForeignDependencies: true, onPublish })); // CHANGE
        return stores.get(key); // NEW
    } // NEW
    async function authorized(ref, purpose) { // NEW
        validateProofRef(ref, ref?.scope); // NEW
        if (canonical(ref.scope) !== canonical(owner) && await authorizeOrigin({ owner, ref, purpose }) !== true) throw proofError('PROOF_SCOPE', 'This owner cannot access the requested origin evidence.'); // NEW
        return originStore(ref.scope); // NEW
    } // NEW
    const own = originStore(owner); // NEW
    /** Reads only local replicas. Missing replicas never fall through into another project's cache. */ // NEW
    async function readRecord(ref, budget) { return (await authorized(ref, 'read')).readRecord(ref, budget); } // NEW
    async function readBytes(ref, budget) { return (await authorized(ref, 'read')).readBytes(ref, budget); } // NEW
    async function readImage(ref, budget) { return (await authorized(ref, 'image')).readImage(ref, budget); } // NEW
    const transfers = new Map(); // NEW: fallback for small in-memory repositories; production supplies device-authenticated private progress.
    async function progressRead(key) { return verification ? verification.load(key) : transfers.get(canonical(key)) || null; } // NEW
    async function progressWrite(key, value) { if (verification) await verification.save(key, value); else { const id = canonical(key); if (!transfers.has(id) && transfers.size >= 4096) throw proofError('REPLAY_LIMIT', 'Large proof transfers require device-authenticated private continuation storage.'); transfers.set(id, structuredClone(value)); } } // CHANGE
    /** Retain a dependency closure in bounded steps; private linked work pages avoid a growing recursive stack. */ // CHANGE
    async function retain(ref, source, { budget = proofBudget(), signal, maximumObjects = 256, authorizeDependency = async () => false, authorizeRoot = async () => false } = {}) { // CHANGE
        let rootGranted = false; try { await authorized(ref, 'retain'); } catch (error) { if (error.code !== 'PROOF_SCOPE' || await authorizeRoot(ref) !== true) throw error; rootGranted = true; } // CHANGE: only an explicit native domain grant may retain a foreign root.
        if (!Number.isSafeInteger(maximumObjects) || maximumObjects < 1 || maximumObjects > 1000) throw proofError('INPUT_LIMIT', 'Invalid proof retention step size.'); // NEW
        const key = { kind: 'proof-retention', owner, destinationId, ref }, pageKey = hash => ({ kind: 'proof-retention-page', owner, destinationId, hash }); // NEW
        const closureKey = job => ({ kind: 'proof-closure', owner, destinationId, ref: job.ref, followIndex: job.ref.kind === 'index' && job.followIndex }); // NEW
        async function push(jobs, next) { // NEW
            for (let end = jobs.length; end > 0; end -= 64) { // NEW
                const page = { version: 1, jobs: jobs.slice(Math.max(0, end - 64), end), next }, hash = digest(canonical(page)); // NEW
                await progressWrite(pageKey(hash), page); next = hash; // NEW
            } // NEW
            return next; // NEW
        } // NEW
        let progress = await progressRead(key); // NEW
        if (!progress) { progress = { version: 1, cursor: await push([{ ref, followIndex: true, finalize: false }], null) }; await progressWrite(key, progress); } // NEW
        const retained = []; // NEW
        async function publish(selected, destination, raw, value) { // NEW
            const stored = await destination.put(selected.kind, selected.kind === 'image' ? raw : value, { budget }); // NEW
            if (canonical(stored) !== canonical(selected)) throw proofError('PROOF_HASH', 'Retained origin content changed its address.'); retained.push(stored); // NEW
        } // NEW
        for (let step = 0; progress.cursor && step < maximumObjects; step++) { // NEW
            checkProofBudget(budget); if (signal?.aborted) throw proofError('ABORT_ERR', 'Proof retention was canceled.'); // NEW
            const page = await progressRead(pageKey(progress.cursor)); // NEW
            if (page?.version !== 1 || !Array.isArray(page.jobs) || !page.jobs.length || page.jobs.length > 64 || digest(canonical(page)) !== progress.cursor) throw proofError('INVALID_PROOF', 'Invalid private proof retention continuation.'); // NEW
            const [job, ...remaining] = page.jobs, selected = job.ref; let destination; // CHANGE
            try { destination = rootGranted && sameScope(selected.scope, ref.scope) ? originStore(selected.scope) : await authorized(selected, 'retain'); } catch (error) { if (error.code !== 'PROOF_SCOPE' || sameScope(selected.scope, ref.scope) || await authorizeDependency(selected, ref) !== true) throw error; destination = originStore(selected.scope); } // CHANGE: a native grant covers only this root's origin; other dependencies require their own domain grant.
            let next = await push(remaining, page.next); // NEW
            if (job.finalize) { // CHANGE
                const raw = await source.readBytes(selected, budget); // NEW
                if (raw.length !== selected.bytes || digest(raw) !== selected.hash) throw proofError('PROOF_HASH', 'Origin proof changed before dependency publication completed.'); // NEW
                await publish(selected, destination, raw, selected.kind === 'image' ? undefined : parseJson(raw.toString('utf8'), selected.bytes)); // NEW
                await progressWrite(closureKey(job), { version: 1, complete: true }); // NEW
            } // NEW
            else if (!(await progressRead(closureKey(job)))?.complete) { // NEW
                const raw = await source.readBytes(selected, budget); // NEW
                if (raw.length !== selected.bytes || digest(raw) !== selected.hash) throw proofError('PROOF_HASH', 'Origin proof differs from its requested address.'); // NEW
                let value, dependencies = []; // NEW
                if (selected.kind !== 'image') { // NEW
                    value = parseJson(raw.toString('utf8'), selected.bytes); // NEW
                    if (canonical(value) !== raw.toString('utf8')) throw proofError('INVALID_PROOF', 'Origin proof encoding is not canonical.'); // NEW
                    if (selected.kind === 'record' || selected.kind === 'history') { // CHANGE
                        if (value.version !== 1 || canonical(value.scope) !== canonical(selected.scope) || !Array.isArray(value.dependencies) || !Object.hasOwn(value, 'value')) throw proofError('INVALID_PROOF', 'Invalid origin proof record.'); // NEW
                        dependencies = value.dependencies; for (const dependency of dependencies) validateProofRef(dependency, dependency.scope); // CHANGE
                    } else if (selected.kind === 'index') { // NEW
                        const kind = value.kind === 'bucket' ? 'record' : value.kind === 'branch' ? 'index' : null, entries = kind === 'record' ? value.entries : value.children; // NEW
                        if (value.version !== 1 || !kind || !Array.isArray(entries) || entries.length > 32) throw proofError('INVALID_PROOF', 'Invalid origin index dependencies.'); // NEW
                        if (job.followIndex && (kind === 'index' || job.followIndex === true)) for (const [, hash] of entries) dependencies.push(await source.describe(selected.scope, kind, hash)); // CHANGE: ancestry navigation never imports arbitrary bucket records.
                    } // NEW
                } // NEW
                const selectedPaths = selected.kind === 'record' && value.value?.kind === 'community-evidence-selection', authorityIndex = selected.kind === 'record' && ['community-authority-index', 'project-authority-index'].includes(value.value?.kind); // CHANGE
                const jobs = dependencies.map(dependency => ({ ref: dependency, followIndex: dependency.kind === 'index' && selectedPaths ? false : dependency.kind === 'index' && authorityIndex ? 'nodes' : job.followIndex, finalize: false })); // CHANGE
                if (jobs.length) { jobs.push({ ...job, finalize: true }); next = await push(jobs, next); } // CHANGE
                else { await publish(selected, destination, raw, value); await progressWrite(closureKey(job), { version: 1, complete: true }); } // NEW: even interrupted transfers publish dependencies before their referring record.
            } // NEW
            checkProofBudget(budget); if (signal?.aborted) throw proofError('ABORT_ERR', 'Proof retention was canceled.'); // NEW
            progress = { version: 1, cursor: next }; await progressWrite(key, progress); // NEW: dependency publication may be interrupted; acceptance awaits an empty, authenticated work list.
        } // NEW
        if (progress.cursor) throw proofError('PROOF_PENDING', 'Proof dependency retention is pending another bounded step.'); // NEW
        checkProofBudget(budget); return retained; // CHANGE
    } // CHANGE
    async function describe(origin, kind, hash) { // NEW
        const ref = await originStore(origin).describe(kind, hash); await authorized(ref, 'read'); return ref; // NEW
    } // NEW
    const api = Object.freeze({ scope: owner, own, verification, readRecord, readBytes, readImage, describe, retain, directory: path.resolve(directory), // CHANGE
        putRecord: own.putRecord, put: own.put, // NEW
        run: operation => withProofRepository(api, operation) // NEW
    }); // NEW
    return api; // NEW
} // NEW
