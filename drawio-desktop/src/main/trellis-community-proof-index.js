import { projectAuthorityRecord, automaticBackupApproval } from './trellis-coordinator-policy.js'; // NEW
/** Community checkpoint collections are authenticated independently; consumers select facts or pages. */ // NEW
import { canonical, digest, safeId, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { proofBudget, checkProofBudget, proofError, validateProofRef } from './trellis-proof-store.js'; // NEW
import { createProofDirectory } from './trellis-proof-directory.js'; // NEW
import { verifyExchangeArchiveProof } from './trellis-exchange-archive.js'; // NEW
import { communityDevices, communityCoordinatorCandidates } from './trellis-coordinator-policy.js'; // NEW

const specs = Object.freeze({ offerInquiries: 'object', publications: 'object', evidence: 'map', explicitMembers: 'object', communityBlocks: 'object', communityDepartures: 'object', communityInvitations: 'object', communityMemberRequests: 'object', members: 'set', gardens: 'array', admissions: 'array', detachments: 'array', administrators: 'set-array', reviews: 'array', exchangeListings: 'object', exchangeReferences: 'object', memberMessageMemberships: 'object', memberMessageDeviceMemberships: 'object', memberDirectoryMemberships: 'object', memberConversations: 'set-array', coordinatorCandidates: 'object', gardenShares: 'object', gardenSummaries: 'object', backupOffers: 'object', transportDevices: 'object' }); // NEW // CHANGE
const derived = new Set(['coordinatorCandidates', 'gardenShares', 'gardenSummaries', 'backupOffers', 'transportDevices']); // NEW
const same = (a, b) => canonical(a) === canonical(b); // NEW
function itemKey(field, value, index) { // NEW
    if (field === 'gardens' || field === 'detachments') return safeId(value.anchor?.diagramId); // NEW
    if (field === 'admissions') return safeId(value.record?.payload?.id); // NEW
    if (field === 'reviews') return safeId(value.id); // NEW
    return safeId(typeof value === 'string' ? value : String(index)); // NEW
} // NEW
function collectionEntries(field, value) { // NEW
    const shape = specs[field]; // NEW
    if (shape === 'map') return [...value]; // NEW
    if (shape === 'object') return Object.entries(value); // NEW
    if (shape === 'set' || shape === 'set-array') return [...value].map(id => [safeId(id), id]); // NEW
    return value.map((item, index) => [itemKey(field, item, index), item]); // NEW
} // NEW
function emptyCollection(shape, entries) { // NEW
    if (shape === 'map') return new Map(entries); // NEW
    if (shape === 'set') return new Set(entries.map(([, value]) => value)); // NEW
    if (shape === 'object') return Object.fromEntries(entries); // NEW
    return entries.map(([, value]) => value); // NEW
} // NEW

/** The existing community owner captures roots; this module has no mutable head, queue or signing key. */ // NEW
export function createCommunityProofIndex(repository, { owner = false } = {}) { // NEW
    const store = repository.own, directory = createProofDirectory(store); // NEW
    const retained = new Set(owner ? ['evidence', 'exchangeReferences'] : []), prepared = new WeakMap(), removals = new WeakMap(); // NEW
    let priorHashes = {}, priorSnapshot = null; // NEW: retain bounded identifiers/hashes, never a second copy of evidence payloads.
    async function capture(state, { budget = proofBudget(), commit = true, removed = removals.get(state) || {} } = {}) {
        removals.set(state, removed); // NEW: later head/checkpoint captures of this accepted state preserve its explicit removals. // NEW
        const metadata = {}, collections = {}, nextHashes = {}; // NEW
        const gardenShares = Object.fromEntries(state.gardens.map(garden => [garden.anchor.shareId, garden.anchor.diagramId])), coordinatorCandidates = {}, gardenSummaries = {}, backupOffers = {}, transportDevices = {}; // CHANGE
        for (const garden of state.gardens) { const proof = state.evidence.get(garden.anchor.shareId), p = proof?.payload; if (!p || p.deleted || p.binding?.communityId !== state.community.id || p.binding.generation !== garden.bindingGeneration) continue; const authority = projectAuthorityRecord(p.coordination).payload; gardenSummaries[garden.anchor.diagramId] = { ...(p.projectOwnership === 1 ? { projectOwnership: 1 } : {}), diagramId: garden.anchor.diagramId, shareId: garden.anchor.shareId, name: p.name || garden.name, description: garden.description || '', bindingGeneration: garden.bindingGeneration, sourceHash: digest(canonical(proof)), position: authority.parent, membershipVersion: p.descriptor.membershipVersion, members: p.members.map(member => ({ identityId: member.identityId, admin: !!member.admin, devices: member.devices.map(device => ({ deviceId: device.deviceId })) })), userCount: p.userCount ?? p.members.length, moduleCities: p.moduleCities || [], gardenModuleCount: p.gardenModuleCount ?? null, locationsComplete: p.locationsComplete === true, projectImages: p.projectImages?.version === 2 ? p.projectImages : null }; } // NEW: only lightweight display metadata enters the browsing index, never source evidence or image bytes. // NEW
        for (const garden of state.gardens) { // NEW: only accepted association-scoped metadata enters backup browsing pages.
            const proof = state.evidence.get(garden.anchor.shareId)?.payload, approval = proof?.backupApproval, p = approval?.payload; // NEW
            if (proof?.deleted || proof?.binding?.communityId !== state.community.id || proof.binding.generation !== garden.bindingGeneration || p?.kind !== 'backup-approval' || p.enabled !== true || p.role !== 'community-coordinator' || p.shareId !== garden.anchor.shareId || p.diagramId !== garden.anchor.diagramId || p.communityId !== state.community.id || p.bindingGeneration !== garden.bindingGeneration) continue; // NEW
            const admin = proof.members.find(member => member.admin && member.devices.some(device => device.deviceId === p.deviceId && verifyRecord(approval, device.publicKey))), authority = projectAuthorityRecord(proof.coordination).payload; // NEW
            if (admin || automaticBackupApproval(approval, { ...garden.anchor, coordinatorDeviceId: authority.deviceId, coordinatorPublicKey: proof.descriptor.coordinatorPublicKey })) backupOffers[garden.anchor.shareId] = { approval, descriptor: proof.descriptor, requesterIdentityId: admin?.identityId || null }; // NEW
        } // NEW
        /** Detached source roles still authenticate existing obligations; current membership is checked separately. */ // NEW
        for (const garden of [...state.gardens, ...(state.detachments || [])]) { // NEW
            const proof = state.evidence.get(garden.anchor.shareId)?.payload; if (!proof || proof.deleted) continue; // NEW
            for (const member of proof.members) for (const device of member.devices) { // NEW
                const previous = transportDevices[device.deviceId]; // NEW
                if (previous && (previous.identityId !== member.identityId || previous.publicKey !== device.publicKey)) throw proofError('PROOF_CONTRADICTION', 'Community transport devices have conflicting source bindings.'); // NEW
                transportDevices[device.deviceId] ||= { deviceId: device.deviceId, publicKey: device.publicKey, identityId: member.identityId, witness: { anchor: garden.anchor } }; // NEW
            } // NEW
        } // NEW
        for (const [identityId, membership] of Object.entries(state.explicitMembers || {})) for (const device of membership.devices) { // NEW
            const previous = transportDevices[device.deviceId]; if (previous && (previous.identityId !== identityId || previous.publicKey !== device.publicKey)) throw proofError('PROOF_CONTRADICTION', 'Community membership has conflicting device bindings.'); // NEW
            transportDevices[device.deviceId] = { deviceId: device.deviceId, publicKey: device.publicKey, identityId, witness: { membershipIdentityId: identityId } }; // NEW
        } // NEW
        const witnesses = new Map(); // NEW
        for (const garden of state.gardens) { const proof = state.evidence.get(garden.anchor.shareId), p = proof?.payload; if (p?.binding?.communityId !== state.community.id || p.binding.generation !== garden.bindingGeneration) continue; for (const member of p.members) for (const device of member.devices) { const key = canonical([device.deviceId, device.publicKey, member.identityId]); if (!witnesses.has(key)) witnesses.set(key, { evidenceKey: garden.anchor.shareId, anchor: garden.anchor }); } } // NEW: retained detached evidence cannot lend a current device its old source witness.
        for (const [identityId, membership] of Object.entries(state.explicitMembers || {})) if (state.members.has(identityId)) for (const device of membership.devices) witnesses.set(canonical([device.deviceId, device.publicKey, identityId]), { membershipIdentityId: identityId }); // NEW
        for (const candidate of communityCoordinatorCandidates({ members: communityDevices(state) }, state)) { // CHANGE
            if (candidate.source === 'hosted') { coordinatorCandidates[candidate.deviceId] = candidate; continue; } // NEW
            const witness = witnesses.get(canonical([candidate.deviceId, candidate.publicKey, candidate.userId])); if (!witness) throw proofError('INVALID_PROOF', 'Coordinator eligibility lacks its active retained source anchor.'); // NEW
            coordinatorCandidates[candidate.deviceId] = { ...candidate, witness }; // CHANGE
        } // CHANGE
        for (const [field, value] of Object.entries({ ...(owner ? Object.fromEntries(Object.entries(specs).map(([field, shape]) => [field, emptyCollection(shape, [])])) : {}), ...state, gardenShares, coordinatorCandidates, gardenSummaries, backupOffers, transportDevices })) { // NEW
            checkProofBudget(budget); // NEW
            if (!Object.hasOwn(specs, field)) { metadata[field] = value; continue; } // NEW
            const entries = collectionEntries(field, value), previous = priorHashes[field] || new Map(), hashes = new Map(); // CHANGE
            if (!priorHashes[field] && !retained.has(field) && priorSnapshot?.collections[field]?.root) { let cursor = null; do { const selected = await directory.page(priorSnapshot.collections[field].root, { cursor, limit: 30 }, budget); for (const item of selected.entries) previous.set(item.key, null); cursor = selected.next; } while (cursor); } // NEW: a reloaded snapshot still removes omitted active keys without loading historical values. // NEW
            let root = priorSnapshot?.collections[field]?.root || null, count = retained.has(field) ? priorSnapshot?.collections[field]?.count || 0 : entries.length; // NEW
            const batch = []; // NEW: keys are unique within a collection, so pending inserts cannot affect another key's existence.
            for (let index = 0; index < entries.length; index++) { // NEW
                const [key, item] = entries[index], leaf = { field, key, value: item, ...(['array', 'set-array'].includes(specs[field]) ? { order: index } : {}) }, hash = digest(canonical(leaf)); // NEW
                safeId(key); if (hashes.has(key)) throw proofError('INVALID_PROOF', 'Duplicate community collection identity.'); hashes.set(key, hash); // NEW
                if (previous.get(key) === hash) continue; // NEW
                if (retained.has(field) && !(await directory.lookup(root, key, budget)).ref) count++; // NEW
                batch.push([key, await store.putRecord(leaf, [], { budget })]); // CHANGE
                if (batch.length === 128) root = await directory.prepareBatch(root, batch.splice(0), budget);
            } // NEW
            if (batch.length) root = await directory.prepareBatch(root, batch, budget); // NEW: deletions below see the final inserted root.
            for (const key of previous.keys()) if (!retained.has(field) && !hashes.has(key)) root = (await directory.prepare(root, key, null, budget)).root; // NEW
            for (const key of removed[field] || []) { // NEW
                safeId(key); if (hashes.has(key)) throw proofError('INVALID_PROOF', 'A collection update both removes and replaces the same fact.'); // NEW
                if (retained.has(field) && (await directory.lookup(root, key, budget)).ref) { root = (await directory.prepare(root, key, null, budget)).root; count--; } // NEW
            } // NEW
            nextHashes[field] = hashes; // NEW
            collections[field] = { shape: specs[field], root, count }; // NEW
        } // NEW
        const snapshot = { version: 1, scope: store.scope, metadata, collections }; // NEW
        prepared.set(snapshot, nextHashes); if (commit) adopt(snapshot); return snapshot; // NEW
    } // NEW
    function adopt(snapshot) { // NEW
        validate(snapshot); priorHashes = prepared.get(snapshot) || (priorSnapshot && same(priorSnapshot, snapshot) ? priorHashes : {}); priorSnapshot = structuredClone(snapshot); // NEW
    } // NEW
    function validate(snapshot) { // NEW
        if (snapshot?.version !== 1 || !same(snapshot.scope, store.scope) || !snapshot.metadata || !snapshot.collections || Object.keys(snapshot).some(key => !['version', 'scope', 'metadata', 'collections'].includes(key))) throw proofError('INVALID_PROOF', 'Invalid compact community snapshot.'); // NEW
        for (const [field, collection] of Object.entries(snapshot.collections)) { // NEW
            if (!Object.hasOwn(specs, field) || collection.shape !== specs[field] || !Number.isSafeInteger(collection.count) || collection.count < 0) throw proofError('INVALID_PROOF', 'Invalid community collection descriptor.'); // NEW
            if (collection.root !== null) { validateProofRef(collection.root, store.scope); if (collection.root.kind !== 'index') throw proofError('INVALID_PROOF', 'Invalid community collection root.'); } // NEW
            if ((collection.root === null) !== (collection.count === 0)) throw proofError('INVALID_PROOF', 'Community collection count differs from its root.'); // NEW
        } // NEW
        if (Object.keys(snapshot.metadata).some(field => Object.hasOwn(specs, field))) throw proofError('INVALID_PROOF', 'Community collections cannot bypass authenticated roots.'); // NEW
    } // NEW
    async function fact(snapshot, field, key, budget = proofBudget()) { // NEW
        validate(snapshot); safeId(key); const collection = snapshot.collections[field]; // NEW
        if (!collection) throw proofError('INVALID_PROOF', 'Unknown community proof collection.'); // NEW
        const selected = await directory.lookup(collection.root, key, budget), record = selected.ref ? await store.readRecord(selected.ref, budget) : null; // NEW
        if (record && (record.dependencies.length || record.value.field !== field || record.value.key !== key)) throw proofError('INVALID_PROOF', 'Community fact has unrelated dependencies or belongs to another collection.'); // CHANGE
        return { field, key, ref: selected.ref, record, nodes: selected.nodes }; // NEW
    } // NEW
    async function page(snapshot, field, options, budget = proofBudget()) { // NEW
        validate(snapshot); const collection = snapshot.collections[field]; if (!collection) throw proofError('INVALID_PROOF', 'Unknown community proof collection.'); // NEW
        const selected = await directory.page(collection.root, options, budget), records = []; // NEW
        for (const { key, ref } of selected.entries) { const record = await store.readRecord(ref, budget); if (record.dependencies.length || record.value.field !== field || record.value.key !== key) throw proofError('INVALID_PROOF', 'Community fact has unrelated dependencies or belongs to another collection.'); records.push(record); } // CHANGE
        return { ...selected, records, count: collection.count }; // NEW
    } // NEW
    /** Selection keys are explicit: omitted collections never imply absence or an empty result. */ // NEW
    async function select(snapshot, selection, budget = proofBudget()) { // NEW
        validate(snapshot); const facts = []; // NEW
        for (const [field, keys] of Object.entries(selection)) { // NEW
            if (!Object.hasOwn(specs, field) || !Array.isArray(keys) || keys.length > 100) throw proofError('INVALID_PROOF', 'Invalid community proof selection.'); // NEW
            for (const key of new Set(keys)) { if (facts.length >= 100) throw proofError('INPUT_LIMIT', 'Community proof selection exceeds its fact limit.'); facts.push(await fact(snapshot, field, key, budget)); } // NEW
        } // NEW
        return { version: 1, snapshotHash: digest(canonical(snapshot)), facts }; // NEW
    } // NEW
    /** Used only by the existing state reducer owner, never by public proof or browsing APIs. */ // NEW
    async function restore(snapshot, budget = proofBudget()) { // NEW
        validate(snapshot); const state = structuredClone(snapshot.metadata), hashes = {}; // NEW
        for (const [field, collection] of Object.entries(snapshot.collections)) { // NEW
            if (retained.has(field)) { state[field] = emptyCollection(collection.shape, []); hashes[field] = new Map(); continue; } // NEW: history remains indexed; the owner loads only selected original records.
            const records = []; let cursor = null; // NEW
            do { // NEW
                const selected = derived.has(field) && owner ? await directory.page(collection.root, { cursor, limit: 30 }, budget) : await page(snapshot, field, { cursor, limit: 30 }, budget); // NEW
                if (derived.has(field) && owner) records.push(...selected.entries.map(({ key }) => ({ value: { key }, hash: null }))); else records.push(...selected.records); cursor = selected.next; // NEW
            } while (cursor); // NEW // NEW
            if (['array', 'set-array'].includes(collection.shape)) records.sort((a, b) => a.value.order - b.value.order); // NEW
            const entries = records.map(record => [record.value.key, record.value.value]); // NEW
            if (entries.length !== collection.count) throw proofError('INVALID_PROOF', 'Community collection is incomplete.'); // NEW
            hashes[field] = new Map(records.map(record => [record.value.key, record.hash === null ? null : digest(canonical(record.value))])); // NEW
            if (!derived.has(field)) state[field] = emptyCollection(collection.shape, entries); // CHANGE: derived lookup indexes never become independent domain authority.
        } // NEW
        if (owner && snapshot.collections.evidence) { // NEW
            for (const garden of [...state.gardens, ...(state.detachments || [])]) { const selected = await fact(snapshot, 'evidence', garden.anchor.shareId, budget); if (selected.record) state.evidence.set(garden.anchor.shareId, selected.record.value.value); } // NEW
        } // NEW
        prepared.set(snapshot, hashes); adopt(snapshot); return state; // NEW // NEW
    } // NEW
    return Object.freeze({ capture, restore, fact, page, select, validate, adopt, snapshot: () => priorSnapshot }); // NEW
} // NEW

/** Authenticate presence or absence against an already signature-verified snapshot root. */ // NEW
export function verifyCommunityFact(snapshot, fact) { // NEW
    const collection = snapshot?.collections?.[fact?.field]; // NEW
    if (!collection || !Object.hasOwn(specs, fact.field)) throw proofError('INVALID_PROOF', 'Unknown community fact collection.'); // NEW
    if (collection.root !== null) { validateProofRef(collection.root, snapshot.scope); if (collection.root.kind !== 'index') throw proofError('INVALID_PROOF', 'Invalid community fact root.'); } // NEW
    const expected = verifyExchangeArchiveProof(collection.root?.hash || null, fact.key, fact.nodes); // NEW
    if (expected === null) { if (fact.ref !== null || fact.record !== null) throw proofError('INVALID_PROOF', 'False community absence evidence.'); return { status: 'absent' }; } // NEW
    validateProofRef(fact.ref, snapshot.scope); // NEW
    const raw = canonical(fact.record); // NEW
    if (fact.ref.kind !== 'record' || fact.ref.hash !== expected || digest(raw) !== expected || Buffer.byteLength(raw) !== fact.ref.bytes || !same(fact.record.scope, snapshot.scope) || fact.record.version !== 1 || !Array.isArray(fact.record.dependencies) || fact.record.dependencies.length || fact.record.value?.field !== fact.field || fact.record.value.key !== fact.key) throw proofError('INVALID_PROOF', 'Community fact differs from its authenticated root or imports unrelated dependencies.'); // CHANGE
    return { status: 'present', value: fact.record.value.value }; // NEW
} // NEW

/** Sparse facts remain explicit verified lookups; absent/unloaded are different states. */ // NEW
export function verifyCommunitySelection(snapshot, selection) { // NEW
    if (selection?.version !== 1 || selection.snapshotHash !== digest(canonical(snapshot)) || !Array.isArray(selection.facts) || selection.facts.length > 100) throw proofError('INVALID_PROOF', 'Invalid community selection snapshot.'); // NEW
    const facts = new Map(); // NEW
    for (const fact of selection.facts) { // NEW
        const key = canonical([fact.field, fact.key]); if (facts.has(key)) throw proofError('INVALID_PROOF', 'Duplicate community selection fact.'); // NEW
        facts.set(key, verifyCommunityFact(snapshot, fact)); // NEW
    } // NEW
    return Object.freeze({ metadata: structuredClone(snapshot.metadata), // NEW
        get(field, key) { const selected = facts.get(canonical([field, key])); if (!selected) throw proofError('PROOF_PENDING', 'Required community fact was not loaded.'); return structuredClone(selected); } // NEW
    }); // NEW
} // NEW
