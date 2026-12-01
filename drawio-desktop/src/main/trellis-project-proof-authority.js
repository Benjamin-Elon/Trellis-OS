/** Project succession uses immutable frames and bounded, device-authenticated forward verification. */ // NEW
import { canonical, digest } from './trellis-share-protocol.js'; // NEW
import { verifyProjectAuthorityChain, verifyCoordinatorTransition } from './trellis-coordinator-policy.js'; // NEW
import { createProofDirectory } from './trellis-proof-directory.js'; // NEW
import { readExchangeArchiveIndex, changeExchangeArchiveProof } from './trellis-exchange-archive.js'; // CHANGE
import { currentProofRepository, cacheProjectAuthority } from './trellis-proof-repository.js'; // NEW
import { proofBudget, checkProofBudget, proofError, validateProofRef } from './trellis-proof-store.js'; // NEW

const same = (a, b) => canonical(a) === canonical(b), transient = new WeakMap(); // NEW
async function load(repository, key) { return repository.verification ? repository.verification.load(key) : transient.get(repository)?.get(canonical(key)) || null; } // NEW
async function save(repository, key, value) { // NEW
    if (repository.verification) return repository.verification.save(key, value); // NEW
    let cache = transient.get(repository); if (!cache) { cache = new Map(); transient.set(repository, cache); } const id = canonical(key); cache.delete(id); cache.set(id, structuredClone(value)); if (cache.size > 32) cache.delete(cache.keys().next().value); // NEW
} // NEW
function sourceAnchor(anchor) { // NEW
    return { shareId: anchor.shareId, diagramId: anchor.diagramId, genesisCoordinatorPublicKey: anchor.genesisCoordinatorPublicKey || anchor.coordinatorPublicKey }; // NEW
} // NEW
function checkRecord(record, expected, scope) { // NEW
    if (record.value?.version !== 1 || record.value.kind !== expected) throw proofError('INVALID_PROOF', 'Invalid project authority object.'); // NEW
    for (const ref of record.dependencies) validateProofRef(ref, scope); return record.value; // NEW
} // NEW
function frame(record, index, scope) { // NEW
    const value = checkRecord(record, 'project-authority-frame', scope); // NEW
    if (value.index !== index || Object.keys(value).some(key => !['version', 'kind', 'index', 'previousRef', 'authorityRef', 'transition'].includes(key))) throw proofError('INVALID_PROOF', 'Invalid project succession frame.'); // NEW
    validateProofRef(value.authorityRef, scope); if (value.authorityRef.kind !== 'record') throw proofError('INVALID_PROOF', 'Invalid predecessor authority reference.'); // NEW
    if (value.previousRef) { validateProofRef(value.previousRef, scope); if (value.previousRef.kind !== 'record') throw proofError('INVALID_PROOF', 'Invalid preceding project frame.'); } // CHANGE
    if (value.transition?.payload?.projectAuthority?.version !== 2) throw proofError('INVALID_PROOF', 'Project succession requires its original referenced predecessor proof.'); // NEW
    validateProofRef(value.transition.payload.projectAuthority.ref, scope); if (value.transition.payload.projectAuthority.ref.kind !== 'record') throw proofError('INVALID_PROOF', 'Invalid original project authority proof.'); // CHANGE
    if (!same(record.dependencies, [value.authorityRef, ...(value.previousRef ? [value.previousRef] : []), value.transition.payload.projectAuthority.ref])) throw proofError('INVALID_PROOF', 'Project succession has unrelated dependencies.'); return value; // CHANGE
} // NEW
/** Called by the existing accepted-state owner after verifying the exact predecessor transition. */ // NEW
export async function appendProjectAuthority(repository, previousRef, authority, transition, budget = proofBudget()) { // NEW
    let previous = { count: 0, root: null, tipRef: null }; // NEW
    if (previousRef) previous = checkRecord(await repository.readRecord(previousRef, budget), 'project-authority-index', repository.scope); // NEW
    const authorityRef = await repository.putRecord(authority, [], { budget }); // NEW
    if (transition?.payload?.projectAuthority?.version !== 2) throw proofError('INVALID_PROOF', 'Project transition omitted its referenced predecessor.'); // NEW
    const ref = await repository.putRecord({ version: 1, kind: 'project-authority-frame', index: previous.count, previousRef: previous.tipRef, authorityRef, transition }, [authorityRef, ...(previous.tipRef ? [previous.tipRef] : []), transition.payload.projectAuthority.ref], { budget }); // CHANGE
    const root = (await createProofDirectory(repository.own).prepare(previous.root, String(previous.count), ref, budget)).root; // NEW
    return repository.putRecord({ version: 1, kind: 'project-authority-index', count: previous.count + 1, root, tipRef: ref }, [root, ref], { budget }); // NEW
} // NEW
export async function storeProjectAuthority(repository, authority, ancestryRef = null, budget = proofBudget()) { // NEW
    const authorityRef = await repository.putRecord(authority, [], { budget }); // NEW
    const ref = await repository.putRecord({ version: 1, kind: 'project-authority-proof', authorityRef, ancestryRef }, [authorityRef, ...(ancestryRef ? [ancestryRef] : [])], { budget }); // NEW
    return { version: 2, ref }; // NEW
} // NEW
/** Resolve one current attestation and only the succession links needed to establish its signer. */ // NEW
export async function readProjectAuthority(evidence, anchor, { repository = currentProofRepository(), budget = proofBudget(), maximumSteps = 32, requiredEpochs = [] } = {}) { // NEW
    const pinned = sourceAnchor(anchor), scope = { kind: 'project', id: pinned.shareId }; // NEW
    if (evidence?.version !== 2 || Object.keys(evidence).some(key => !['version', 'ref'].includes(key)) || !Number.isSafeInteger(maximumSteps) || maximumSteps < 1 || maximumSteps > 128 || !Array.isArray(requiredEpochs) || requiredEpochs.length > 100) throw proofError('INVALID_PROOF', 'Unsupported project authority reference.'); // NEW
    validateProofRef(evidence.ref, scope); if (evidence.ref.kind !== 'record') throw proofError('INVALID_PROOF', 'Expected a bounded project authority manifest.'); const manifest = await repository.readRecord(evidence.ref, budget), value = checkRecord(manifest, 'project-authority-proof', scope); // CHANGE
    if (Object.keys(value).some(key => !['version', 'kind', 'authorityRef', 'ancestryRef'].includes(key)) || !same(manifest.dependencies, [value.authorityRef, ...(value.ancestryRef ? [value.ancestryRef] : [])])) throw proofError('INVALID_PROOF', 'Invalid project authority manifest dependencies.'); // NEW
    validateProofRef(value.authorityRef, scope); if (value.authorityRef.kind !== 'record') throw proofError('INVALID_PROOF', 'Expected bounded project authority metadata.'); const record = await repository.readRecord(value.authorityRef, budget); // CHANGE
    if (record.dependencies.length) throw proofError('INVALID_PROOF', 'Current project authority cannot import unrelated dependencies.'); // NEW
    let role, descriptor, steps = 0; // NEW
    if (value.ancestryRef) { // NEW
        validateProofRef(value.ancestryRef, scope); if (value.ancestryRef.kind !== 'record') throw proofError('INVALID_PROOF', 'Expected a project succession descriptor.'); const ancestry = await repository.readRecord(value.ancestryRef, budget); descriptor = checkRecord(ancestry, 'project-authority-index', scope); // CHANGE
        if (!Number.isSafeInteger(descriptor.count) || descriptor.count < 1 || Object.keys(descriptor).some(key => !['version', 'kind', 'count', 'root', 'tipRef'].includes(key))) throw proofError('INVALID_PROOF', 'Invalid project succession index.'); // NEW
        validateProofRef(descriptor.root, scope); validateProofRef(descriptor.tipRef, scope); // NEW
        if (descriptor.root.kind !== 'index' || descriptor.tipRef.kind !== 'record' || !same(ancestry.dependencies, [descriptor.root, descriptor.tipRef])) throw proofError('INVALID_PROOF', 'Invalid project succession addresses.'); // NEW
        const key = { kind: 'project-authority', scope, genesisHash: digest(canonical(pinned)), tip: descriptor.tipRef.hash }; // NEW
        let progress = await load(repository, key); // CHANGE
        if (!progress && descriptor.count > 1) { const tip = frame(await repository.readRecord(descriptor.tipRef, budget), descriptor.count - 1, scope), prior = tip.previousRef ? await load(repository, { ...key, tip: tip.previousRef.hash }) : null; if (prior?.next === descriptor.count - 1 && same(prior.previousRef, tip.previousRef)) progress = prior; } // NEW: a verified immutable prefix makes ordinary successive handoffs constant work.
        if (progress?.next && !progress.rootHash) progress = null; // NEW: verification caches are disposable; accepted history is never rewritten.
        if (!progress) progress = { next: 0, previousRef: null, role: null, rootHash: null }; // CHANGE
        const readIndex = async hash => JSON.parse((await repository.readBytes(await repository.describe(scope, 'index', hash), budget)).toString('utf8')); // NEW
        async function at(index) { // NEW
            const found = await readExchangeArchiveIndex(descriptor.root.hash, String(index), readIndex); // CHANGE
            if (!found.value) throw proofError('PROOF_CONTRADICTION', 'Project succession omitted a required frame.'); return repository.describe(scope, 'record', found.value); // NEW
        } // NEW
        if (!same(await at(descriptor.count - 1), descriptor.tipRef) || progress.next && !same(await at(progress.next - 1), progress.previousRef)) throw proofError('PROOF_CONTRADICTION', 'Project succession changed its verified prefix.'); // NEW
        while (progress.next < descriptor.count && steps++ < maximumSteps) { // NEW
            checkProofBudget(budget); const ref = await at(progress.next), link = frame(await repository.readRecord(ref, budget), progress.next, scope); // NEW
            if (!same(link.previousRef, progress.previousRef)) throw proofError('PROOF_CONTRADICTION', 'Project succession frame diverged from its predecessor.'); // NEW
            const parent = await repository.readRecord(link.authorityRef, budget); if (parent.dependencies.length) throw proofError('INVALID_PROOF', 'Predecessor authority has unrelated dependencies.'); // NEW
            const original = await repository.readRecord(link.transition.payload.projectAuthority.ref, budget), originalValue = checkRecord(original, 'project-authority-proof', scope); // NEW
            if (!same(originalValue.authorityRef, link.authorityRef) || !same(original.dependencies, [originalValue.authorityRef, ...(originalValue.ancestryRef ? [originalValue.ancestryRef] : [])])) throw proofError('PROOF_CONTRADICTION', 'Project transition substituted its original predecessor proof.'); // NEW
            if (originalValue.ancestryRef) { const predecessorIndex = checkRecord(await repository.readRecord(originalValue.ancestryRef, budget), 'project-authority-index', scope); if (predecessorIndex.count !== progress.next || !same(predecessorIndex.tipRef, progress.previousRef) || predecessorIndex.root.hash !== progress.rootHash) throw proofError('PROOF_CONTRADICTION', 'Project transition changed its predecessor ancestry.'); } else if (progress.next) throw proofError('PROOF_CONTRADICTION', 'Project transition dropped its predecessor ancestry.'); // CHANGE
            const accepted = verifyProjectAuthorityChain({ authority: parent.value, ancestry: [] }, pinned, progress.role); // NEW
            const transition = verifyCoordinatorTransition(link.transition, { canvas: { ...pinned, coordinatorDeviceId: accepted.coordinatorDeviceId, coordinatorPublicKey: accepted.coordinatorPublicKey, members: accepted.members }, state: { epoch: accepted.epoch, sequence: accepted.parent.sequence, headHash: accepted.parent.hash, coordinationSnapshot: accepted.coordinationSnapshot }, checkpointId: accepted.checkpointId, eligibleCandidates: accepted.candidates, requiredExtensions: accepted.requiredExtensions || {} }); // NEW
            const route = await readExchangeArchiveIndex(progress.rootHash, String(progress.next), readIndex), rootHash = changeExchangeArchiveProof(progress.rootHash, String(progress.next), ref.hash, route.proof).root; // NEW
            progress = { next: progress.next + 1, previousRef: ref, rootHash, role: { deviceId: transition.deviceId, publicKey: transition.publicKey, epoch: transition.epoch, floor: transition.parent.sequence, boundaryHash: digest(canonical(link.transition)), retiredMembers: accepted.retiredMembers.filter(member => member.identityRevocation) } }; // CHANGE
            if (ref.hash !== descriptor.tipRef.hash) await save(repository, { ...key, tip: ref.hash }, progress); // NEW: each authenticated canonical prefix is reusable when an original historical source is requested.
            await save(repository, key, progress); // NEW
        } // NEW
        if (progress.next < descriptor.count) throw proofError('PROOF_PENDING', 'Project succession verification is pending another bounded step.'); if (progress.rootHash !== descriptor.root.hash) throw proofError('PROOF_CONTRADICTION', 'Project succession index changed its canonical verified prefix.'); role = progress.role; // CHANGE
    } // NEW
    const authority = verifyProjectAuthorityChain({ authority: record.value, ancestry: [] }, pinned, role), parents = []; // NEW
    if (requiredEpochs.length && descriptor) { // NEW
        const wanted = [...new Set(requiredEpochs)].filter(epoch => epoch !== authority.epoch), query = digest(canonical([descriptor.tipRef, wanted])), key = { kind: 'project-authority-parents', scope, genesisHash: digest(canonical(pinned)), tip: descriptor.tipRef.hash, query }; // NEW
        let audit = await load(repository, key); if (!audit) audit = { cursor: descriptor.tipRef, index: descriptor.count - 1, remaining: wanted, parents: [] }; // NEW
        while (audit.cursor && audit.remaining.length && steps++ < maximumSteps) { // NEW
            const link = frame(await repository.readRecord(audit.cursor, budget), audit.index, scope), parent = (await repository.readRecord(link.authorityRef, budget)).value.payload; // NEW
            if (audit.remaining.includes(parent.parent.epoch)) { // CHANGE
                const predecessor = link.previousRef ? frame(await repository.readRecord(link.previousRef, budget), audit.index - 1, scope) : null; // NEW
                const coordinatorPublicKey = predecessor ? predecessor.transition.payload.successorPublicKey : pinned.genesisCoordinatorPublicKey; // NEW
                audit.parents.push({ ...parent, coordinatorPublicKey }); audit.remaining = audit.remaining.filter(epoch => epoch !== parent.parent.epoch); // NEW
            } // NEW
            audit.cursor = link.previousRef; audit.index--; await save(repository, key, audit); // NEW
        } // NEW
        if (audit.remaining.length && audit.cursor) throw proofError('PROOF_PENDING', 'Project source-position audit is pending another bounded step.'); parents.push(...audit.parents); // NEW
    } // NEW
    const verified = Object.freeze({ authority, record: record.value, ancestryRef: value.ancestryRef, parents, requiredEpochs: [...new Set(requiredEpochs)] }); checkProofBudget(budget); cacheProjectAuthority(repository, evidence, pinned, verified); return verified; // CHANGE
} // NEW
/** Inspect one accepted ancestor epoch during explicit reconciliation; never enumerate historical decisions. */ // NEW
export async function findProjectAuthorityFrame(repository, ancestryRef, epoch, anchor, { maximumSteps = 32, budget = proofBudget() } = {}) { // NEW
    if (!ancestryRef) return null; const scope = { kind: 'project', id: anchor.shareId }, ancestry = await repository.readRecord(ancestryRef, budget), descriptor = checkRecord(ancestry, 'project-authority-index', scope); // NEW
    const query = digest(canonical([ancestryRef, epoch])), key = { kind: 'project-authority-frame', scope, genesisHash: digest(canonical(sourceAnchor(anchor))), tip: descriptor.tipRef.hash, query }; // NEW
    let progress = await load(repository, key); if (!progress) progress = { cursor: descriptor.tipRef, index: descriptor.count - 1, result: null }; // NEW
    for (let step = 0; progress.cursor && step < maximumSteps; step++) { // NEW
        checkProofBudget(budget); const ref = progress.cursor, link = frame(await repository.readRecord(ref, budget), progress.index, scope); // NEW
        if (link.transition.payload.parent.epoch === epoch) { progress.result = { ref, frame: link }; progress.cursor = null; } else { progress.cursor = link.previousRef; progress.index--; } await save(repository, key, progress); // NEW
    } // NEW
    if (progress.cursor) throw proofError('PROOF_PENDING', 'Project branch lookup is pending another bounded step.'); return progress.result; // NEW
} // NEW

/** Compare independently verified immutable branches by their first different frame, using logarithmic index paths. */ // NEW
export async function projectAuthorityFork(repository, acceptedRef, sourceRef, budget = proofBudget()) { // NEW
    const scope = repository.scope; // NEW
    async function descriptor(ref) { return ref ? checkRecord(await repository.readRecord(ref, budget), 'project-authority-index', scope) : { count: 0, root: null }; } // NEW
    const accepted = await descriptor(acceptedRef), source = await descriptor(sourceRef); // NEW
    async function at(index, branch) { // NEW
        const readIndex = async hash => JSON.parse((await repository.readBytes(await repository.describe(scope, 'index', hash), budget)).toString('utf8')); // NEW
        const found = await readExchangeArchiveIndex(branch.root.hash, String(index), readIndex); // NEW
        if (!found.value) throw proofError('PROOF_CONTRADICTION', 'Project branch omitted an authenticated frame.'); // NEW
        const ref = await repository.describe(scope, 'record', found.value); return { ref, frame: frame(await repository.readRecord(ref, budget), index, scope) }; // NEW
    } // NEW
    let low = 0, high = Math.min(accepted.count, source.count); // NEW
    while (low < high) { const middle = Math.floor((low + high) / 2); if ((await at(middle, accepted)).ref.hash === (await at(middle, source)).ref.hash) low = middle + 1; else high = middle; } // NEW
    return { index: low, acceptedCount: accepted.count, sourceCount: source.count, accepted: low < accepted.count ? await at(low, accepted) : null, source: low < source.count ? await at(low, source) : null }; // NEW
} // NEW

/** Explicit recovery reads one authenticated branch entry; callers must first verify the branch from its pinned anchor. */ // NEW
export async function projectAuthorityFrameAt(repository, ancestryRef, index, budget = proofBudget()) { // NEW
    const scope = repository.scope, descriptor = checkRecord(await repository.readRecord(ancestryRef, budget), 'project-authority-index', scope); // NEW
    if (!Number.isSafeInteger(index) || index < 0 || index >= descriptor.count) throw proofError('INVALID_PROOF', 'Invalid project branch position.'); // NEW
    const found = await createProofDirectory(repository.own).lookup(descriptor.root, String(index), budget); // NEW
    if (!found.ref) throw proofError('PROOF_CONTRADICTION', 'Project branch omitted an authenticated frame.'); return { ref: found.ref, frame: frame(await repository.readRecord(found.ref, budget), index, scope) }; // NEW
} // NEW
