/** Bounded data-only analysis; reconstruction has one slot and never owns files or signing keys. */ // CHANGE
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'; // CHANGE
await import('../../drawio/src/main/webapp/js/trellis-sync-contract.js'); // NEW
if (!isMainThread) { // NEW: workers use the exact active contract selected by their trusted owner, before loading any domain codec.
    const contract = workerData.contract; // NEW
    if (!contract || !Number.isSafeInteger(contract.garden) || !Number.isSafeInteger(contract.community) || !Number.isSafeInteger(contract.contractRevision) || contract.supportedGardens?.length !== 1 || contract.supportedGardens[0] !== contract.garden) throw new Error('Invalid owner verification contract.'); // NEW
    globalThis.TrellisSyncContract = globalThis.TrellisSyncContract.forWorker(contract); // CHANGE
} // NEW
const { canonical, digest, safeId, SYNC_PROTOCOL } = await import('./trellis-share-protocol.js'); // CHANGE
const { diffObjects } = await import('./trellis-collaboration-protocol.js'); // CHANGE
const { replayCacheBudget, saveCache } = await import('./trellis-save-cache.js'); // CHANGE: retain the existing shared replay-cache budget.
const { LIMITS } = await import('./trellis-input-policy.js'); // CHANGE
const { validateProofRef, proofError } = await import('./trellis-proof-store.js'); // CHANGE
await import('../../drawio/src/main/webapp/js/trellis-reference-core.js'); // CHANGE
const pending = []; let active = 0, reconstructing = 0; const MAX_ACTIVE = 2, MAX_PENDING = 16; // CHANGE
const aborted = () => Object.assign(new Error('Garden verification was canceled. Files and drafts were preserved.'), { code: 'ABORT_ERR' }); // CHANGE
/** Release a running slot only after exit, including timeout and cancellation. */ // CHANGE
function drain() { // CHANGE
    while (active < MAX_ACTIVE) { // CHANGE
        pending.sort((left, right) => Number(left.options.priority === 'background') - Number(right.options.priority === 'background')); // NEW
        const index = pending.findIndex(job => job.operation !== 'current-state' || reconstructing === 0); // CHANGE
        if (index < 0) return; // CHANGE
        const job = pending.splice(index, 1)[0]; if (job.options.signal?.aborted) { job.finish(aborted()); continue; } // CHANGE
        active++; if (job.operation === 'current-state') reconstructing++; // CHANGE
        let worker, result, failure; const cacheOwner = new SharedArrayBuffer(4), proofProgressJobs = new Set(); // CHANGE
        try { worker = new Worker(new URL(import.meta.url), { workerData: { operation: job.operation, input: job.input, contract: Object.fromEntries(Object.entries(SYNC_PROTOCOL).filter(([, value]) => typeof value !== 'function')), proofProgress: !!job.options.proofVerification, cacheBudget: replayCacheBudget, cacheOwner }, execArgv: [], resourceLimits: { maxOldGenerationSizeMb: job.operation === 'current-state' ? LIMITS.heap : 192 } }); } // CHANGE
        catch (error) { active--; if (job.operation === 'current-state') reconstructing--; job.finish(error); continue; } // CHANGE
        job.cancel = () => { failure = aborted(); void worker.terminate(); }; // CHANGE
        const timeout = setTimeout(() => { failure = Object.assign(new Error('Garden verification exceeded its processing deadline. Files and drafts were preserved.'), { code: 'REPLAY_TIMEOUT' }); void worker.terminate(); }, Math.max(1, Math.min(LIMITS.timeout, job.options.timeoutMs || LIMITS.timeout))); // CHANGE
        worker.on('message', message => { // CHANGE
            if (message.progress) { try { job.options.onProgress?.(message.progress); } catch (_) {} } // NEW: diagnostics never change verification.
            else if (message.reference) { // CHANGE
                Promise.resolve().then(() => { if (!/^[a-f0-9]{64}$/.test(message.reference)) throw new Error('Invalid reference snapshot address.'); return job.options.loadReference?.(message.reference); }).then(raw => { if (!failure) worker.postMessage({ reference: message.reference, raw }); }, error => { if (!failure) worker.postMessage({ reference: message.reference, error: error.message }); }); // CHANGE
            } else if (message.proofDescribeRequest) { // NEW
                const { id, scope, kind, hash } = message.proofDescribeRequest; // NEW
                Promise.resolve().then(() => { // NEW
                    validateProofRef({ version: 1, scope, kind, hash, bytes: 1 }, scope); // NEW
                    if (!Number.isSafeInteger(id) || id < 1 || id > LIMITS.records || !['index', 'record'].includes(kind) || !job.options.describeProof) throw proofError('PROOF_PENDING', 'An authorized proof description loader is required.'); // NEW
                    return job.options.describeProof(scope, kind, hash); // NEW
                }).then(ref => { if (!failure) worker.postMessage({ proofDescribeResponse: { id, ref } }); }, error => { if (!failure) worker.postMessage({ proofDescribeResponse: { id, error: error.message, code: error.code } }); }); // NEW
            } else if (message.proofProgressRequest) { // NEW
                const { id, operation, key, value } = message.proofProgressRequest; // NEW
                const progressJob = Promise.resolve().then(() => { // CHANGE
                    const domain = key?.kind?.startsWith('project-') ? 'project' : 'community'; // NEW
                    const audit = key?.kind === 'community-proof-audit', validKey = audit ? operation === 'load' && key.scope?.kind === 'project' && key.scope.id === job.input.canvas?.shareId && /^[a-f0-9]{64}$/.test(key.authorizationHash) && Object.keys(key).every(name => ['kind', 'scope', 'authorizationHash'].includes(name)) : ['community-authority', 'community-authority-parents', 'project-authority', 'project-authority-parents'].includes(key?.kind) && key.scope?.kind === domain && /^[a-f0-9]{64}$/.test(key.genesisHash) && /^[a-f0-9]{64}$/.test(key.tip) && (key.query === undefined || /^[a-f0-9]{64}$/.test(key.query)) && Object.keys(key).every(name => ['kind', 'scope', 'genesisHash', 'tip', 'query'].includes(name)); // NEW: workers may inspect only their owning project's audit status and can never clear it.
                    if (!Number.isSafeInteger(id) || id < 1 || id > LIMITS.records || !['load', 'save'].includes(operation) || !validKey || Buffer.byteLength(canonical(value ?? null)) > LIMITS.metadata) throw proofError('INVALID_PROOF', 'Invalid verifier progress request.'); // CHANGE
                    safeId(key.scope.id); if (!job.options.proofVerification) return null; // NEW
                    return operation === 'load' ? job.options.proofVerification.load(key) : job.options.proofVerification.save(key, value); // NEW
                }).then(value => { if (!failure) worker.postMessage({ proofProgressResponse: { id, value } }); }, error => { if (!failure) worker.postMessage({ proofProgressResponse: { id, error: error.message, code: error.code } }); }); // NEW
                proofProgressJobs.add(progressJob); void progressJob.then(() => proofProgressJobs.delete(progressJob), error => { failure ||= error; proofProgressJobs.delete(progressJob); }); // CHANGE: retirement drains cache work without leaving an unhandled rejected cleanup promise.
            } else if (message.proofRequest) { // NEW
                const { id, ref } = message.proofRequest; // NEW
                Promise.resolve().then(() => { validateProofRef(ref, ref.scope); if (!Number.isSafeInteger(id) || id < 1 || id > LIMITS.records || ref.kind === 'image' || !job.options.loadProof) throw proofError('PROOF_PENDING', 'An authorized proof dependency loader is required.'); return job.options.loadProof(ref); }).then(raw => { if (!failure) { try { job.options.onProgress?.({ phase: 'verification-proof', kind: ref.kind, bytes: ref.bytes }); } catch (_) {} worker.postMessage({ proofResponse: { id, raw } }); } }, error => { if (!failure) worker.postMessage({ proofResponse: { id, error: error.message, code: error.code } }); }); // CHANGE: payload-free proof observations cannot fail verification.
            } else if (message.error) failure = Object.assign(new Error(message.error), { code: message.code }); else result = message.result; // CHANGE
        }); // CHANGE
        worker.once('error', error => { failure = error; }); // CHANGE
        worker.once('exit', async code => { clearTimeout(timeout); try { job.options.onProgress?.({ phase: 'verification-worker-exit', pendingProofWrites: proofProgressJobs.size }); } catch (_) {} await Promise.allSettled([...proofProgressJobs]); Atomics.sub(new Int32Array(replayCacheBudget), 0, Atomics.exchange(new Int32Array(cacheOwner), 0, 0)); active--; if (job.operation === 'current-state') reconstructing--; job.finish(failure || (code || result === undefined ? new Error('Document analysis stopped before returning a result.') : null), result); drain(); }); // CHANGE: even forced exit drains private writes before releasing the owner and reconstruction slot.
    } // CHANGE
} // CHANGE
/** User opening requests precede queued maintenance; duplicate work is coalesced by the project owner. */ // CHANGE
export function analyzeDocument(operation, input, options = {}) { // CHANGE
    if (options.signal?.aborted) return Promise.reject(aborted()); // CHANGE
    if (pending.length >= MAX_PENDING) return Promise.reject(new Error('Document analysis is busy. Your draft is retained; retry after the active operations finish.')); // CHANGE
    return new Promise((resolve, reject) => { // CHANGE
        const job = { operation, input, options, cancel: null, finish(error, result) { options.signal?.removeEventListener('abort', cancel); error ? reject(error) : resolve(result); } }; // CHANGE
        const cancel = () => { const index = pending.indexOf(job); if (index >= 0) { pending.splice(index, 1); job.finish(aborted()); drain(); } else job.cancel?.(); }; // CHANGE
        options.signal?.addEventListener('abort', cancel, { once: true }); // CHANGE
        if (options.priority === 'background') pending.push(job); else { const index = pending.findIndex(item => item.options.priority === 'background'); pending.splice(index < 0 ? pending.length : index, 0, job); } // CHANGE
        drain(); // CHANGE
    }); // CHANGE
} // CHANGE
/** Promote a selected garden without duplicating its queued reconstruction. */ // NEW
export function prioritizeAnalysis(signal) { for (const job of pending) if (job.options.signal === signal) job.options.priority = 'user'; } // NEW
if (!isMainThread) { // CHANGE
    const requests = new Map(), proofRequests = new Map(), progressRequests = new Map(), describeRequests = new Map(); let proofRequestId = 0; // CHANGE
    parentPort.on('message', message => { // CHANGE
        if (message.proofDescribeResponse) { const response = message.proofDescribeResponse, request = describeRequests.get(response.id); if (request) { describeRequests.delete(response.id); response.error ? request.reject(Object.assign(new Error(response.error), { code: response.code })) : request.resolve(response.ref); } return; } // NEW
        if (message.proofProgressResponse) { const response = message.proofProgressResponse, request = progressRequests.get(response.id); if (request) { progressRequests.delete(response.id); response.error ? request.reject(Object.assign(new Error(response.error), { code: response.code })) : request.resolve(response.value); } return; } // NEW
        if (message.proofResponse) { const response = message.proofResponse, request = proofRequests.get(response.id); if (request) { proofRequests.delete(response.id); response.error ? request.reject(Object.assign(new Error(response.error), { code: response.code })) : request.resolve(response.raw); } return; } // NEW
        const request = requests.get(message.reference); if (request) { requests.delete(message.reference); message.error ? request.reject(new Error(message.error)) : request.resolve(message.raw); } // CHANGE
    }); // CHANGE
    void (async () => { // CHANGE: finish module initialization before loading the shared reducer.
    try { // CHANGE
        let result; // CHANGE
        if (workerData.operation === 'reference') { globalThis.TrellisReferenceCore.validate(workerData.input); result = digest(globalThis.TrellisReferenceCore.canonical(workerData.input)); } // CHANGE
        else if (workerData.operation === 'diff') result = diffObjects(workerData.input.before, workerData.input.after); // CHANGE
        else if (workerData.operation === 'current-state') { // CHANGE
            const { verifyCurrentEvidence } = await import('./trellis-current-state.js'); // CHANGE
            const loadProof = ref => new Promise((resolve, reject) => { const id = ++proofRequestId; if (id > LIMITS.records) { reject(proofError('REPLAY_LIMIT', 'Proof verification exceeds its dependency count limit.')); return; } proofRequests.set(id, { resolve, reject }); parentPort.postMessage({ proofRequest: { id, ref } }); }); // NEW
            const progressRequest = (operation, key, value) => new Promise((resolve, reject) => { const id = ++proofRequestId; if (id > LIMITS.records) { reject(proofError('REPLAY_LIMIT', 'Proof verification exceeds its progress request limit.')); return; } progressRequests.set(id, { resolve, reject }); parentPort.postMessage({ proofProgressRequest: { id, operation, key, value } }); }); // NEW
            const proofVerification = workerData.proofProgress ? { load: key => progressRequest('load', key), save: (key, value) => progressRequest('save', key, value) } : undefined; // CHANGE
            const describeProof = (scope, kind, hash) => new Promise((resolve, reject) => { const id = ++proofRequestId; if (id > LIMITS.records) { reject(proofError('REPLAY_LIMIT', 'Proof verification exceeds its description count limit.')); return; } describeRequests.set(id, { resolve, reject }); parentPort.postMessage({ proofDescribeRequest: { id, scope, kind, hash } }); }); // NEW
            result = await verifyCurrentEvidence(workerData.input, hash => new Promise((resolve, reject) => { requests.set(hash, { resolve, reject }); parentPort.postMessage({ reference: hash }); }), progress => parentPort.postMessage({ progress }), { loadProof, describeProof, proofVerification }); // CHANGE
        } else throw new Error('Unsupported document analysis.'); // CHANGE
        parentPort.postMessage({ result }); // CHANGE
    } catch (error) { parentPort.postMessage({ error: error.message, code: error.code }); } finally { saveCache.clear(); parentPort.close(); } // CHANGE
    })(); // NEW
} // CHANGE
