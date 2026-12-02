/** Verify content-addressed succession forward from the pinned genesis in resumable bounded steps. */ // NEW
import { canonical, digest } from './trellis-share-protocol.js'; // NEW
import { communityCoordinator } from './trellis-community-protocol.js'; // NEW
import { verifyCoordinatorTransition } from './trellis-coordinator-policy.js'; // NEW
import { readExchangeArchiveIndex, changeExchangeArchiveProof } from './trellis-exchange-archive.js'; // NEW
import { createProofDirectory } from './trellis-proof-directory.js'; // NEW
import { checkProofBudget, proofError, validateProofRef } from './trellis-proof-store.js'; // NEW

const same = (a, b) => canonical(a) === canonical(b), memory = new WeakMap(); // NEW
const scopeFor = entry => ({ kind: 'community', id: entry.id }); // NEW
function initial(entry) { // NEW
    const coordinator = communityCoordinator(entry); // NEW
    return { scope: scopeFor(entry), deviceId: coordinator.deviceId, publicKey: coordinator.publicKey, epoch: 'initial-' + coordinator.deviceId, floor: 0, boundaryHash: entry.genesisHash }; // CHANGE
} // NEW
async function load(repository, key) { // NEW
    if (repository.verification) return repository.verification.load(key); // NEW
    return memory.get(repository)?.get(canonical(key)) || null; // NEW
} // NEW
async function save(repository, key, value) { // NEW
    if (repository.verification) return repository.verification.save(key, value); // NEW
    let cache = memory.get(repository); if (!cache) { cache = new Map(); memory.set(repository, cache); } // NEW
    const id = canonical(key); cache.delete(id); cache.set(id, structuredClone(value)); if (cache.size > 32) cache.delete(cache.keys().next().value); // NEW
} // NEW
function checkFloor(position, role) { // NEW
    if (position.epoch !== role.epoch || position.sequence < role.floor || position.sequence === role.floor && role.boundaryHash && position.hash !== role.boundaryHash) throw proofError('PROOF_CONTRADICTION', 'Coordinator evidence regressed from its accepted succession boundary.'); // NEW
} // NEW
function frameValue(record, scope, index) { // NEW
    const f = record.value; // NEW
    if (f?.version !== 1 || f.kind !== 'community-authority-frame' || f.index !== index || Object.keys(f).some(key => !['version', 'kind', 'index', 'previousRef', 'parentEvidenceRef', 'transition'].includes(key))) throw proofError('INVALID_PROOF', 'Invalid community succession frame.'); // NEW
    validateProofRef(f.parentEvidenceRef, scope); if (f.parentEvidenceRef.kind !== 'record') throw proofError('INVALID_PROOF', 'Invalid predecessor evidence reference.'); // NEW
    if (f.previousRef !== null) { validateProofRef(f.previousRef, scope); if (f.previousRef.kind !== 'record') throw proofError('INVALID_PROOF', 'Invalid previous succession reference.'); } // NEW
    if (!same(record.dependencies, [f.parentEvidenceRef, ...(f.previousRef ? [f.previousRef] : [])])) throw proofError('INVALID_PROOF', 'Succession frame did not retain exactly its predecessor and original evidence.'); // CHANGE
    return f; // NEW
} // NEW

/** The accepted-state owner supplies the already verified transition and exact predecessor selection. */ // NEW
export async function appendCommunityAuthority(repository, previousRef, parentEvidenceRef, transition, genesisHash, budget) { // NEW
    let previous = { count: 0, root: null, tipRef: null }; // NEW
    if (previousRef) { validateProofRef(previousRef, repository.scope); previous = (await repository.readRecord(previousRef, budget)).value; } // NEW
    const frame = await repository.putRecord({ version: 1, kind: 'community-authority-frame', index: previous.count, previousRef: previous.tipRef, parentEvidenceRef, transition }, [parentEvidenceRef, ...(previous.tipRef ? [previous.tipRef] : [])], { budget }); // CHANGE
    const root = (await createProofDirectory(repository.own).prepare(previous.root, String(previous.count), frame, budget)).root; // NEW
    return repository.putRecord({ version: 1, kind: 'community-authority-index', genesisHash, count: previous.count + 1, root, tipRef: frame }, [root, frame], { budget }); // CHANGE
} // NEW

/** Search an already accepted chain by epoch without retaining its ancestry in a renderer or growing array. */ // NEW
export async function findCommunityAuthorityFrame(repository, ancestryRef, epoch, { genesisHash, budget, maximumSteps = 32 } = {}) { // NEW
    if (!ancestryRef) return null; validateProofRef(ancestryRef, repository.scope); // NEW
    const descriptor = (await repository.readRecord(ancestryRef, budget)).value, query = digest(canonical([ancestryRef, epoch])); // NEW
    if (descriptor.kind !== 'community-authority-index' || descriptor.genesisHash !== genesisHash) throw proofError('INVALID_PROOF', 'Invalid accepted succession index.'); // NEW
    const key = { kind: 'community-authority-frame', scope: repository.scope, genesisHash, query }; // CHANGE: independent branch lookups must not overwrite another pending continuation.
    let progress = await load(repository, key); // NEW
    if (!progress || progress.query !== query) progress = { query, cursor: descriptor.tipRef, index: descriptor.count - 1, result: null }; // NEW
    for (let step = 0; progress.cursor && step < maximumSteps; step++) { // NEW
        checkProofBudget(budget); const ref = progress.cursor, frame = frameValue(await repository.readRecord(ref, budget), repository.scope, progress.index); // NEW
        if (frame.transition.payload.parent.epoch === epoch) { progress.result = { ref, frame }; progress.cursor = null; } // NEW
        else { progress.cursor = frame.previousRef; progress.index--; } // NEW
        await save(repository, key, progress); // NEW
    } // NEW
    if (progress.cursor) throw proofError('PROOF_PENDING', 'Coordinator branch lookup is pending another bounded step.'); // NEW
    return progress.result; // NEW
} // NEW

/** Source-selected indexes only navigate the chain; verified frame links and signatures establish authority. */ // NEW
export async function verifyCommunityProofRole(entry, position, { manifest, repository, budget, readProof, requiredEpochs = [], maximumSteps = 32 }) { // NEW
    if (!Number.isSafeInteger(maximumSteps) || maximumSteps < 1 || maximumSteps > 128 || !Array.isArray(requiredEpochs) || requiredEpochs.length > 100) throw proofError('INPUT_LIMIT', 'Invalid succession verification step.'); // NEW
    const base = initial(entry), scope = scopeFor(entry), ancestryRef = manifest.ancestryRef || null; // NEW
    if (!ancestryRef) { if (position.epoch !== base.epoch) throw proofError('PROOF_PENDING', 'Required coordinator succession evidence is missing.'); checkFloor(position, base); return { ...base, parents: [] }; } // CHANGE
    validateProofRef(ancestryRef, scope); if (ancestryRef.kind !== 'record') throw proofError('INVALID_PROOF', 'Invalid community succession index reference.'); // NEW
    const ancestry = await repository.readRecord(ancestryRef, budget), descriptor = ancestry.value; // CHANGE
    if (descriptor?.version !== 1 || descriptor.kind !== 'community-authority-index' || descriptor.genesisHash !== entry.genesisHash || !Number.isSafeInteger(descriptor.count) || descriptor.count < 1 || Object.keys(descriptor).some(key => !['version', 'kind', 'genesisHash', 'count', 'root', 'tipRef'].includes(key))) throw proofError('INVALID_PROOF', 'Invalid community succession index.'); // NEW
    validateProofRef(descriptor.root, scope); validateProofRef(descriptor.tipRef, scope); // NEW
    if (descriptor.root.kind !== 'index' || descriptor.tipRef.kind !== 'record') throw proofError('INVALID_PROOF', 'Invalid community succession index addresses.'); // NEW
    if (!same(ancestry.dependencies, [descriptor.root, descriptor.tipRef])) throw proofError('INVALID_PROOF', 'Succession index has unrelated or missing retained dependencies.'); // NEW
    async function at(index) { // NEW
        const selected = await readExchangeArchiveIndex(descriptor.root.hash, String(index), async hash => JSON.parse((await repository.readBytes(await repository.describe(scope, 'index', hash), budget)).toString('utf8'))); // NEW
        if (!selected.value) throw proofError('PROOF_CONTRADICTION', 'Succession index omitted a required frame.'); // NEW
        return repository.describe(scope, 'record', selected.value); // NEW
    } // NEW
    if (!same(await at(descriptor.count - 1), descriptor.tipRef)) throw proofError('PROOF_CONTRADICTION', 'Succession tip differs from its indexed frame.'); // NEW
    const key = { kind: 'community-authority', scope, genesisHash: entry.genesisHash, tip: descriptor.tipRef.hash }; // CHANGE: historical and current verification can resume independently.
    let progress = await load(repository, key); // NEW
    if (!progress && descriptor.count > 1) { const tip = frameValue(await repository.readRecord(descriptor.tipRef, budget), scope, descriptor.count - 1), previous = tip.previousRef ? await load(repository, { ...key, tip: tip.previousRef.hash }) : null; if (previous?.next === descriptor.count - 1 && same(previous.previousRef, tip.previousRef)) progress = previous; } // NEW
    if (progress?.next && !progress.rootHash) progress = null; // NEW
    if (!progress || progress.version !== 1 || !Number.isSafeInteger(progress.next) || progress.next < 0 || progress.next > descriptor.count || progress.next && !same(await at(progress.next - 1), progress.previousRef)) progress = { version: 1, next: 0, previousRef: null, rootHash: null, role: base }; // NEW
    let steps = 0; // NEW
    while (progress.next < descriptor.count && steps++ < maximumSteps) { // NEW
        checkProofBudget(budget); const ref = await at(progress.next), frame = frameValue(await repository.readRecord(ref, budget), scope, progress.next); // NEW
        if (!same(frame.previousRef, progress.previousRef)) throw proofError('PROOF_CONTRADICTION', 'Succession frame does not extend the verified predecessor.'); // NEW
        const predecessor = await readProof(frame.parentEvidenceRef, entry, { repository, budget, verifyRole: async () => progress.role }); // NEW
        const parentIndex = predecessor.snapshot.payload.ancestryRef ? (await repository.readRecord(predecessor.snapshot.payload.ancestryRef, budget)).value : null; // NEW
        if (progress.next ? !parentIndex || parentIndex.count !== progress.next || !same(parentIndex.tipRef, progress.previousRef) || parentIndex.root.hash !== progress.rootHash : parentIndex !== null) throw proofError('PROOF_CONTRADICTION', 'Community succession changed its canonical predecessor.'); // NEW
        checkFloor(predecessor.position, progress.role); const candidate = predecessor.candidate(frame.transition?.payload?.successorDeviceId); // NEW
        const transition = verifyCoordinatorTransition(frame.transition, { canvas: { shareId: entry.id, diagramId: entry.id, coordinatorDeviceId: progress.role.deviceId, coordinatorPublicKey: progress.role.publicKey }, state: { epoch: progress.role.epoch, sequence: predecessor.position.sequence, headHash: predecessor.position.hash, coordination: predecessor.snapshot.payload.state.metadata.coordination }, checkpointId: predecessor.head.payload.checkpointId, eligibleCandidates: candidate ? [candidate] : [], requiredExtensions: predecessor.snapshot.payload.requiredExtensions || {} }); // NEW
        const readIndex = async hash => JSON.parse((await repository.readBytes(await repository.describe(scope, 'index', hash), budget)).toString('utf8')), route = await readExchangeArchiveIndex(progress.rootHash, String(progress.next), readIndex), rootHash = changeExchangeArchiveProof(progress.rootHash, String(progress.next), ref.hash, route.proof).root; // NEW
        progress = { version: 1, next: progress.next + 1, previousRef: ref, rootHash, role: { scope, deviceId: transition.deviceId, publicKey: transition.publicKey, epoch: transition.epoch, floor: transition.parent.sequence, boundaryHash: digest(canonical(frame.transition)) } }; // NEW
        await save(repository, key, progress); // NEW: only complete, independently verified frames advance durable progress.
    } // NEW
    if (progress.next < descriptor.count) throw proofError('PROOF_PENDING', 'Coordinator succession verification is pending another bounded step.'); // NEW
    if (progress.rootHash !== descriptor.root.hash) throw proofError('PROOF_CONTRADICTION', 'Community succession changed its canonical verified prefix.'); // NEW
    if (!same(progress.previousRef, descriptor.tipRef)) throw proofError('PROOF_CONTRADICTION', 'Verified succession does not reach the declared tip.'); // NEW
    checkFloor(position, progress.role); // NEW
    const wanted = [...new Set(requiredEpochs)].filter(epoch => epoch !== progress.role.epoch), parents = []; // NEW
    const auditKey = { kind: 'community-authority-parents', scope, genesisHash: entry.genesisHash, tip: descriptor.tipRef.hash }, query = digest(canonical([descriptor.tipRef, wanted])); // CHANGE
    let audit = wanted.length ? await load(repository, auditKey) : null; // NEW
    if (!audit || audit.query !== query) audit = { query, cursor: descriptor.tipRef, index: descriptor.count - 1, remaining: wanted, parents: [] }; // NEW
    while (audit.remaining.length && audit.cursor && steps++ < maximumSteps) { // NEW
        checkProofBudget(budget); const frame = frameValue(await repository.readRecord(audit.cursor, budget), scope, audit.index), parent = frame.transition.payload.parent; // NEW
        if (audit.remaining.includes(parent.epoch)) { audit.parents.push(parent); audit.remaining = audit.remaining.filter(epoch => epoch !== parent.epoch); } // NEW
        audit.cursor = frame.previousRef; audit.index--; await save(repository, auditKey, audit); // NEW
    } // NEW
    if (audit.remaining.length && audit.cursor) throw proofError('PROOF_PENDING', 'Coordinator ancestry audit is pending another bounded step.'); // NEW
    parents.push(...audit.parents); return { ...progress.role, ancestryRef, parents }; // NEW
} // NEW

/** Verified branch prefixes share canonical frame addresses; binary search finds the first differing succession. */ // NEW
export async function communityAuthorityFork(repository, acceptedRef, sourceRef, genesisHash, budget) { // NEW
    async function descriptor(ref) { // NEW
        if (!ref) return { count: 0, root: null }; const record = await repository.readRecord(ref, budget), value = record.value; // NEW
        if (value.kind !== 'community-authority-index' || value.genesisHash !== genesisHash || !Number.isSafeInteger(value.count) || value.count < 1) throw proofError('INVALID_PROOF', 'Invalid community branch index.'); return value; // NEW
    } // NEW
    const accepted = await descriptor(acceptedRef), source = await descriptor(sourceRef), directory = createProofDirectory(repository.own); // NEW
    async function at(index, branch) { // NEW
        const found = await directory.lookup(branch.root, String(index), budget); if (!found.ref) throw proofError('PROOF_CONTRADICTION', 'Community branch omitted an authenticated frame.'); // NEW
        return { ref: found.ref, frame: frameValue(await repository.readRecord(found.ref, budget), repository.scope, index) }; // NEW
    } // NEW
    let low = 0, high = Math.min(accepted.count, source.count); // NEW
    while (low < high) { const middle = Math.floor((low + high) / 2); if ((await at(middle, accepted)).ref.hash === (await at(middle, source)).ref.hash) low = middle + 1; else high = middle; } // NEW
    return { accepted: low < accepted.count ? await at(low, accepted) : null, source: low < source.count ? await at(low, source) : null }; // NEW
} // NEW
