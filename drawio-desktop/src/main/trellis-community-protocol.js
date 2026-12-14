import { validateProofRef } from './trellis-proof-store.js'; // NEW
import { COMMUNITY_MEMBERSHIP_KINDS, applyCommunityMembership, effectiveCommunityMembers, explicitCommunityDevice, communityAdmissionPolicy } from './trellis-community-membership.js'; // NEW
/** Signed community directories. Garden coordinators attest access; community roles never grant it. */ // NEW
import { SYNC_PROTOCOL, canonical, digest, safeId, verifyRecord } from './trellis-share-protocol.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-project-location.js'; // NEW
import { images } from './trellis-project-images.js'; // NEW
import { cityRecord } from './trellis-project-summary.js'; // NEW
import { verifyProjectAuthority, projectAuthorityRecord } from './trellis-coordinator-policy.js'; // CHANGE
import { applyExchangeAdvertisement, exchangeScope } from './trellis-exchange-discovery.js'; // CHANGE
import { applyExchangeReference } from './trellis-exchange-directory.js'; // NEW
import { requireExchangeAuthorityProgress } from './trellis-exchange-evidence.js'; // CHANGE
import { readProjectAuthority } from './trellis-project-proof-authority.js'; // NEW
import { copyProjectAuthorityHandle, cacheProjectAuthority, preparedProjectAuthority } from './trellis-proof-repository.js'; // NEW

export const communityHomeLocation = value => globalThis.TrellisProjectLocation.homeLocation(value); // NEW
export const COMMUNITY_VERSION = SYNC_PROTOCOL.community; // NEW
export const COMMUNITY_PRESETS = Object.freeze({ visitor: [], gardener: ['create_plantings', 'manage_own_plantings', 'move_tasks', 'edit_task_details'], coordinator: ['create_plantings', 'manage_own_plantings', 'move_tasks', 'edit_task_details', 'manage_scope_content', 'manage_access'] }); // NEW
export const communityHash = record => digest(canonical(record)); // NEW
/** Community records carry one explicitly published point, never private anchors or bounds. */ // NEW
export function communityMapPreview(point) {
    if (point === null) return null;
    const {lat,lng,visibility} = point || {};
    if (!['approximate','exact'].includes(visibility) || !Number.isFinite(lat) || !Number.isFinite(lng) ||
        Math.abs(lat)>85.1 || Math.abs(lng)>180 || Object.keys(point).length!==3) throw Error('Invalid map preview.');
    if (visibility==='approximate' && [lat,lng].some(v=>Math.round(v*10)/10!==v)) throw Error('Round approximate map positions before sharing.');
    return {lat,lng,visibility};
}
export function communityText(value, maximum, required = false) { // NEW
    if (typeof value !== 'string' || value.length > maximum || required && !value.trim()) throw new Error('Enter valid community details.'); // NEW
    return value.trim(); // NEW
} // NEW

/** Verify every coordinator transition from the project's pinned genesis key. */ // NEW
export async function prepareGardenEvidence(record, anchor, options = {}) { // CHANGE
    const authorities = [record?.payload?.coordination, record?.payload?.backupApproval?.payload?.projectAuthority]; // NEW
    for (const authority of authorities) { // NEW: current source and original automatic approval use the same pinned verifier and bounded cache.
        if (authority?.version !== 2) continue; let prepared = false; // CHANGE
        if (!options.requiredEpochs?.length && !options.requireOriginalSources) { // CHANGE
            try { verifyProjectAuthority(authority, anchor); cacheProjectAuthority(options.repository, authority, anchor, preparedProjectAuthority(authority, anchor)); prepared = true; } // CHANGE
            catch (error) { if (error.code !== 'PROOF_PENDING') throw error; } // CHANGE
        } // CHANGE
        if (!prepared) await readProjectAuthority(authority, anchor, options); // CHANGE
    } // CHANGE
    return verifyGardenEvidence(record, anchor); // NEW
} // CHANGE
/** Copy native source evidence without expanding references or dropping an already verified attestation handle. */ // NEW
export function cloneGardenEvidence(record) { // NEW
    const cloned = structuredClone(record); if (record?.payload?.coordination?.version === 2) copyProjectAuthorityHandle(record.payload.coordination, cloned.payload.coordination); const approval = record?.payload?.backupApproval?.payload?.projectAuthority; if (approval) copyProjectAuthorityHandle(approval, cloned.payload.backupApproval.payload.projectAuthority); return cloned; // CHANGE
} // NEW
export function verifyGardenEvidence(record, anchor) { // NEW
    const p = record?.payload, descriptor = p?.descriptor; // NEW
    if (p?.schema !== COMMUNITY_VERSION || p.kind !== 'garden-evidence' || !descriptor || descriptor.shareId !== anchor.shareId || descriptor.diagramId !== anchor.diagramId || !Number.isSafeInteger(p.revision) || p.revision < 1 || !Array.isArray(p.members)) throw new Error('Invalid garden eligibility evidence.'); // NEW
    if (SYNC_PROTOCOL.garden >= 6 && p.coordination?.version !== 2) throw Object.assign(new Error('Embedded project ancestry is unsupported. Use a scoped project authority reference.'), { code: 'UNSUPPORTED_PROOF_FORMAT' }); // NEW
    safeId(descriptor.shareId); safeId(descriptor.diagramId); // NEW
    if (p.coordinatorEndpointRef) { validateProofRef(p.coordinatorEndpointRef, { kind: 'project', id: descriptor.shareId }); if (p.coordinatorEndpointRef.kind !== 'record') throw new Error('Invalid project contact reference.'); } // NEW
    if (p.privateAuthority !== undefined && p.privateAuthority !== true) throw new Error('Unsupported private garden authority evidence.'); // NEW
    const { coordinatorPublicKey: key, membershipVersion: version, members } = verifyProjectAuthority(p.coordination, anchor); // CHANGE: live directory authority requires the current epoch contract.
    if (!version || descriptor.membershipVersion !== version || descriptor.coordinatorPublicKey !== key || !verifyRecord(record, key)) throw new Error('Garden evidence is not signed by its coordinator.'); // NEW
    if (p.journal !== undefined && (p.journal.journalProtocol !== 1 || p.journal.journalPublishedRoot !== null && !/^[a-f0-9]{64}$/.test(p.journal.journalPublishedRoot) || !Number.isSafeInteger(p.journal.journalPublishedCount) || p.journal.journalPublishedCount < 0 || Object.keys(p.journal).some(key => !['journalProtocol', 'journalPublishedRoot', 'journalPublishedCount'].includes(key)))) throw new Error('Invalid public journal reference.'); // NEW
    if (p.events !== undefined && (p.events.journalProtocol !== 1 || p.events.journalPublishedRoot !== null && !/^[a-f0-9]{64}$/.test(p.events.journalPublishedRoot) || !Number.isSafeInteger(p.events.journalPublishedCount) || p.events.journalPublishedCount < 0 || Object.keys(p.events).some(key => !['journalProtocol', 'journalPublishedRoot', 'journalPublishedCount'].includes(key)))) throw new Error('Invalid public events reference.'); // NEW: private events/roster roots cannot enter discovery.
    if (p.projectImages?.version === 2 && [p.projectImages.full, p.projectImages.thumbnail].filter(Boolean).some(photo => photo.ref?.scope?.id !== descriptor.shareId)) throw new Error('Project image has a different source scope.'); // NEW
    if (p.projectImages != null && canonical(images.display(p.projectImages)) !== canonical(p.projectImages)) throw new Error('Invalid public project images.'); // NEW: originals and unknown fields cannot enter discovery evidence.
    if (p.mapPreviews !== undefined && (!Array.isArray(p.mapPreviews) || p.mapPreviews.length > (p.gardenModuleCount||0) ||
        p.mapPreviews.some(point=>!communityMapPreview(point)))) throw Error('Invalid published garden locations.'); // NEW
    if (p.plantingCount !== undefined && (!Number.isSafeInteger(p.plantingCount) || p.plantingCount < 0)) throw new Error('Invalid garden planting count.'); // NEW
    const identities = new Set(), approvedDevices = new Set(members.map(device => canonical([device.deviceId, device.publicKey, device.userId]))); // CHANGE: verify each roster once instead of rescanning it for every device.
    if (p.userCount !== undefined && (!Number.isSafeInteger(p.userCount) || p.userCount < p.members.length)) throw new Error('Invalid garden member count.'); // NEW
    if (p.moduleCities !== undefined && (!Array.isArray(p.moduleCities) || !Number.isSafeInteger(p.gardenModuleCount) || p.gardenModuleCount < p.moduleCities.length || typeof p.locationsComplete !== 'boolean' || p.locationsComplete !== (p.moduleCities.length === p.gardenModuleCount) || p.moduleCities.some(city => !cityRecord(city)?.cityId))) throw new Error('Invalid garden location summary.'); // NEW
    for (const member of p.members) { // NEW
        safeId(member.identityId); safeId(member.userId); // NEW
        if (identities.has(member.identityId) || !Array.isArray(member.devices)) throw new Error('Duplicate or invalid garden identity.'); // NEW
        identities.add(member.identityId); // NEW
        for (const device of member.devices) if (!approvedDevices.has(canonical([device.deviceId, device.publicKey, member.userId]))) throw new Error('Unapproved garden device in eligibility evidence.'); // NEW
    } // NEW
    if (p.exchangeScopes !== undefined) { // NEW
        if (!Array.isArray(p.exchangeScopes) || new Set(p.exchangeScopes.map(scope => canonical([scope.identityId, scope.pageId || '', scope.gardenId]))).size !== p.exchangeScopes.length || p.exchangeScopes.some(scope => !identities.has(scope.identityId) || typeof scope.gardenId !== 'string' || !scope.gardenId || typeof (scope.pageId || '') !== 'string' || !Array.isArray(scope.capabilities) || scope.capabilities.some(capability => !['manage_seed_exchange', 'manage_csa', 'publish_csa'].includes(capability)))) throw new Error('Invalid garden Exchange authority evidence.'); // NEW
    } // NEW
    return p; // NEW
} // NEW

export function evidenceSigner(evidence, record, admin = false) { // NEW
    const p = record?.payload; // NEW
    const member = evidence?.payload?.members.find(m => m.identityId === p?.actorIdentityId && (!admin || m.admin)); // NEW
    const device = member?.devices.find(d => d.deviceId === p.authorDeviceId); // NEW
    return device && verifyRecord(record, device.publicKey) ? member : null; // NEW
} // NEW

/** Causal order is independent of arrival order and local wall clocks. */ // NEW
export function orderedCommunityRecords(records) { // NEW
    const unique = new Map(), rejected = [], ordered = [], done = new Set(); // NEW
    for (const record of records) { // NEW
        const p = record?.payload; // NEW
        try { // NEW
            safeId(p.id); safeId(p.communityId); // NEW
            if (p.schema !== COMMUNITY_VERSION || !Number.isSafeInteger(p.clock) || p.clock < 1 || !Array.isArray(p.parents) || p.parents.some(id => typeof id !== 'string') || unique.has(p.id) && canonical(unique.get(p.id)) !== canonical(record)) throw new Error('Invalid community record.'); // NEW
            unique.set(p.id, record); // NEW
        } catch (error) { rejected.push({ id: p?.id, reason: error.message }); } // NEW
    } // NEW
    const pending = [...unique.values()].sort((a, b) => a.payload.clock - b.payload.clock || compareIds(a.payload.id, b.payload.id)); // NEW
    for (const record of pending) { // NEW
        const p = record.payload; // NEW
        if (p.parents.every(id => done.has(id) && unique.get(id).payload.clock < p.clock)) { ordered.push(record); done.add(p.id); } // NEW
    } // NEW
    return { ordered, pending: pending.filter(r => !done.has(r.payload.id)), rejected }; // NEW
} // NEW
export function compareIds(a, b) { return a < b ? -1 : a > b ? 1 : 0; } // NEW

/** Replay only authorized changes. Invalid parents cannot lend authority to their children. */ // NEW
export function reduceCommunity(records, genesisHash, evidenceRecords = [], seed = null, deviceAuthority = null) { // CHANGE: only the verified directory owner may relay evidence without a personal identity.
    if (seed?.exchangeDiscoveryProtocol !== undefined && seed.exchangeDiscoveryProtocol !== 1) throw new Error('Unsupported Exchange discovery protocol.'); // NEW
    if (seed?.exchangeDirectoryProtocol !== undefined && seed.exchangeDirectoryProtocol !== 1) throw new Error('Unsupported private Exchange routing protocol.'); // NEW
    const sorted = seed ? { ordered: records, rejected: [], pending: [] } : orderedCommunityRecords(records); // NEW
    const accepted = [], rejected = [...sorted.rejected], evidence = new Map(seed?.evidence || []), gardens = new Map((seed?.gardens || []).map(garden => [garden.anchor.diagramId, structuredClone(garden)])), admissions = new Map((seed?.admissions || []).filter(admission => admission.status === 'pending').map(admission => [admission.record.payload.id, copyAdmission(admission)])), proofIndex = new Map(evidenceRecords.map(r => [communityHash(r), r])); // CHANGE
    if (seed?.community) communityHomeLocation(seed.community.homeLocation); // NEW
    let community = seed?.community ? structuredClone(seed.community) : null, administrators = [...(seed?.administrators || [])], automaticSuccessor = null; // CHANGE
    let membership = { ...Object.fromEntries(['explicitMembers', 'communityBlocks', 'communityDepartures', 'communityInvitations', 'communityMemberRequests'].map(key => [key, structuredClone(seed?.[key] || {})])), ...(seed?.publications ? { publications: structuredClone(seed.publications) } : {}) }; // CHANGE: publication consent is an accepted indexed collection. // NEW
    const predecessorHeads = new Set(seed?.heads || []); // NEW
    let exchangeListings = structuredClone(seed?.exchangeListings || {}); // NEW
    let exchangeReferences = structuredClone(seed?.exchangeReferences || {}); // NEW
    const detachments = new Map((seed?.detachments || []).map(item => [item.anchor.diagramId, structuredClone(item)])); // NEW: only unapplied garden-side detach work survives in current metadata.
    const installEvidence = (record, anchor) => { // NEW
        const previous = evidence.get(anchor.shareId); // NEW
        if (previous === record) return; // NEW
        verifyGardenEvidence(record, anchor); // CHANGE
        if (record.payload.privateAuthority === true) throw new Error('A scoped private authority proof cannot replace the public community roster.'); // NEW
        if (previous && projectAuthorityRecord(previous.payload.coordination).payload.parent.epoch !== projectAuthorityRecord(record.payload.coordination).payload.parent.epoch) { // CHANGE
            try { requireExchangeAuthorityProgress(previous, record, anchor); } // CHANGE: verified succession can retain the exact sequence/revision, so an unrelated hash order cannot choose its incumbent.
            catch (error) { // CHANGE
                try { requireExchangeAuthorityProgress(record, previous, anchor); } catch (_) { throw error; } // CHANGE: retain the known epoch when a delayed ancestor arrives; reject unrelated or regressed authority.
                return; // CHANGE
            } // CHANGE
            evidence.set(anchor.shareId, record); return; // CHANGE
        } // CHANGE
        if (!previous || record.payload.revision > previous.payload.revision || record.payload.revision === previous.payload.revision && compareIds(communityHash(record), communityHash(previous)) > 0) evidence.set(anchor.shareId, record); // NEW
    }; // NEW
    const refreshEvidence = () => { for (const garden of gardens.values()) for (const record of evidenceRecords.filter(r => r?.payload?.descriptor?.shareId === garden.anchor.shareId)) { try { installEvidence(record, garden.anchor); } catch (_) { /* Invalid evidence cannot change eligibility. */ } } }; // NEW
    const associated = (garden, proof) => proof?.binding?.communityId === community?.id && proof.binding.generation === garden.bindingGeneration; // NEW
    const memberIdentities = () => effectiveCommunityMembers(membership, [...gardens.values()].filter(g => associated(g, evidence.get(g.anchor.shareId)?.payload)).flatMap(g => evidence.get(g.anchor.shareId)?.payload.members.map(m => m.identityId) || [])); // CHANGE
    const hasIdentityDevice = identityId => Object.hasOwn(membership.explicitMembers, identityId) ? membership.explicitMembers[identityId].devices.length > 0 : [...gardens.values()].some(garden => { const proof = evidence.get(garden.anchor.shareId)?.payload; return associated(garden, proof) && proof.members.some(member => member.identityId === identityId && member.devices.length > 0); }); // NEW
    function eligibleAdministrators() { // NEW
        const members = memberIdentities(), eligible = administrators.filter(id => members.has(id) && hasIdentityDevice(id)); // CHANGE
        if (eligible.length) return eligible; // NEW
        const candidates = [...gardens.values()].sort((a, b) => a.order - b.order || compareIds(a.anchor.diagramId, b.anchor.diagramId)); // NEW
        for (const garden of candidates) { // NEW
            const proof = evidence.get(garden.anchor.shareId)?.payload; // NEW
            if (!associated(garden, proof)) continue; // CHANGE
            const ids = proof.members.filter(m => m.admin && members.has(m.identityId) && hasIdentityDevice(m.identityId)).map(m => m.identityId).sort(compareIds); // CHANGE
            if (ids.length) { automaticSuccessor = ids[0]; return [ids[0]]; } // NEW
        } // NEW
        return []; // NEW
    } // NEW
    function signedMember(record, admin = false) { // NEW
        const identityId = record.payload.actorIdentityId, currentMembers = memberIdentities(); // NEW
        if (!currentMembers.has(identityId)) return false; // NEW
        const explicit = explicitCommunityDevice({ ...membership, members: currentMembers }, identityId, record.payload.authorDeviceId); // NEW
        if (Object.hasOwn(membership.explicitMembers, identityId)) return !!explicit && (!admin || eligibleAdministrators().includes(identityId)) && verifyRecord(record, explicit.publicKey); // NEW: a refreshed identity revocation also fences stale garden device evidence.
        return [...gardens.values()].some(g => { // NEW
            const proof = evidence.get(g.anchor.shareId); // NEW
            if (!associated(g, proof?.payload) || !evidenceSigner(proof, record, admin)) return false; // CHANGE
            let latest = proof; // NEW
            for (const candidate of evidenceRecords.filter(r => r?.payload?.descriptor?.shareId === g.anchor.shareId && r.payload.revision > latest.payload.revision)) { try { verifyGardenEvidence(candidate, g.anchor); latest = candidate; } catch (_) { /* Ignore untrusted revocations. */ } } // NEW
            if (associated(g, latest.payload) && latest.payload.members.some(m => m.identityId === record.payload.actorIdentityId && m.devices.some(d => d.deviceId === record.payload.authorDeviceId))) return true; // CHANGE
            const cutoff = latest.payload.retiredSigners?.find(r => r.communityId === community.id && r.identityId === record.payload.actorIdentityId && r.deviceId === record.payload.authorDeviceId); // NEW
            return !!cutoff?.recordIds.includes(record.payload.id); // CHANGE
        }); // NEW
    } // NEW
    for (const record of sorted.ordered) { // NEW
        const p = record.payload; let d = p.data || {}; // NEW
        try { // NEW
            if (seed && (records.length !== 1 || p.clock !== seed.clock + 1 || canonical([...p.parents].sort(compareIds)) !== canonical([...predecessorHeads].sort(compareIds)))) throw new Error('The community changed while this proposal was pending.'); // NEW
            if (p.parents.some(id => !predecessorHeads.has(id) && !accepted.some(r => r.payload.id === id))) throw new Error('Community predecessor was rejected.'); // CHANGE
            if (!community) { // NEW
                if (p.kind !== 'create' || p.parents.length || communityHash(record) !== genesisHash) throw new Error('Community genesis does not match its garden invitation.'); // NEW
                const proof = verifyGardenEvidence(d.evidence, d.anchor); // NEW
                if (proof.privateAuthority === true || proof.binding?.communityId !== p.communityId || !evidenceSigner(d.evidence, record, true)) throw new Error('Create a community with a full public proof for a garden you administer.'); // CHANGE
                community = { id: p.communityId, hostingRequested: d.hostingEnabled !== false, name: communityText(d.name, 120, true), description: communityText(d.description || '', 1000), homeLocation: communityHomeLocation(d.homeLocation), admissionPolicy: communityAdmissionPolicy() }; // CHANGE
                administrators = [p.actorIdentityId]; installEvidence(d.evidence, d.anchor); // NEW
                gardens.set(d.anchor.diagramId, { anchor: d.anchor, bindingGeneration: proof.binding.generation, name: typeof proof.name === 'string' ? proof.name : 'Garden project', description: d.gardenDescription || '', order: p.clock }); // CHANGE: minimal valid proofs must not sign undefined fields that disappear when a checkpoint is persisted.
            } else { // NEW
                if (p.communityId !== community.id) throw new Error('Community identifier mismatch.'); // NEW
                const memberBeforeEvidence = [...gardens.values()].some(garden => { const proof = evidence.get(garden.anchor.shareId); return associated(garden, proof?.payload) && evidenceSigner(proof, record); }); // CHANGE: a previously verified device may relay authoritative revocation evidence even when it removes its own membership.
                const cleanupRelay = (p.evidenceHashes || []).length > 0 && (p.evidenceHashes || []).every(hash => { const proof = proofIndex.get(hash), detached = [...detachments.values()].find(item => item.anchor.shareId === proof?.payload?.descriptor?.shareId); return detached && evidenceSigner(evidence.get(detached.anchor.shareId), record); }); // NEW: after the last garden detaches, its previously approved device may finish only that already-authorized cleanup.
                for (const hash of p.evidenceHashes || []) { const proof = proofIndex.get(hash), garden = [...gardens.values(), ...detachments.values()].find(g => g.anchor.shareId === proof?.payload?.descriptor?.shareId); if (!proof || !garden) throw new Error('Missing community eligibility predecessor.'); installEvidence(proof, garden.anchor); } // CHANGE
                const admins = eligibleAdministrators(), isAdmin = admins.includes(p.actorIdentityId) && signedMember(record); // NEW
                if (COMMUNITY_MEMBERSHIP_KINDS.includes(p.kind)) { // NEW
                    if (![...gardens.values()].some(garden => associated(garden, evidence.get(garden.anchor.shareId)?.payload))) throw Error('This community is archived.'); // NEW
                    const memberDevices = [...gardens.values()].flatMap(garden => (evidence.get(garden.anchor.shareId)?.payload.members || []).flatMap(member => member.devices.map(device => ({ ...device, identityId: member.identityId })))); // NEW
                    const next = applyCommunityMembership({ ...membership, community, exchangeListings, memberDevices, members: memberIdentities(), administrators: admins, memberMessageMemberships: seed?.memberMessageMemberships }, record, { isAdmin, signedMember: signedMember(record), coordinator: deviceAuthority, genesisHash }); // CHANGE: verify departures against the same accepted membership generation as chat.
                    if (next.community) { community = next.community; delete next.community; } membership = next; // NEW
                } else if (p.kind === 'evidence-refresh') { // CHANGE
                    const directoryRelay = p.actorIdentityId === null && p.authorDeviceId === deviceAuthority?.deviceId && verifyRecord(record, deviceAuthority?.publicKey); // CHANGE: authority is supplied by the checkpoint verifier, never the incoming record.
                    if (!memberBeforeEvidence && !cleanupRelay && !directoryRelay || !Array.isArray(p.evidenceHashes) || !p.evidenceHashes.length || Object.keys(d).length) throw new Error('Only verified member devices may relay current garden evidence.'); // CHANGE
                } else if (p.kind === 'admission') { // CHANGE
                    verifyGardenEvidence(d.evidence, d.anchor); // NEW
                    if (d.evidence.payload.privateAuthority === true || d.evidence.payload.binding?.communityId !== community.id || !evidenceSigner(d.evidence, record, true)) throw new Error('Garden administrator approval with full public evidence is required.'); // CHANGE
                    if (gardens.has(d.anchor.diagramId) || [...admissions.values()].some(a => a.status === 'pending' && a.record.payload.data.anchor.diagramId === d.anchor.diagramId)) throw new Error('This garden already has an association or pending admission.'); // NEW
                    admissions.set(p.id, { record, status: 'pending' }); // NEW
                } else if (p.kind === 'admit' || p.kind === 'deny-admission') { // NEW
                    const admission = admissions.get(d.admissionId); // NEW
                    if (!isAdmin || !admission || admission.status !== 'pending') throw new Error('Community administrator approval is required.'); // NEW
                    admission.status = p.kind === 'admit' ? 'approved' : 'denied'; // NEW
                    if (p.kind === 'deny-admission') { const source = admission.record.payload.data; detachments.set(source.anchor.diagramId, { anchor: source.anchor, generation: source.evidence.payload.binding.generation }); } // NEW
                    if (p.kind === 'admit') { // NEW
                        const source = admission.record.payload.data; installEvidence(source.evidence, source.anchor); // NEW
                        gardens.set(source.anchor.diagramId, { anchor: source.anchor, bindingGeneration: source.evidence.payload.binding.generation, name: typeof source.evidence.payload.name === 'string' ? source.evidence.payload.name : 'Garden project', description: communityText(source.description || '', 1000), order: p.clock }); // CHANGE
                    } // NEW
                } else if (p.kind === 'detach') { // NEW
                    const garden = gardens.get(d.diagramId); // NEW
                    const pending = [...admissions.values()].find(a => a.status === 'pending' && a.record.payload.data.anchor.diagramId === d.diagramId); // NEW
                    if (!garden && pending && evidenceSigner(pending.record.payload.data.evidence, record, true)) { pending.status = 'withdrawn'; const source = pending.record.payload.data; detachments.set(source.anchor.diagramId, { anchor: source.anchor, generation: source.evidence.payload.binding.generation }); } // CHANGE
                    else { if (!garden || !isAdmin && !evidenceSigner(evidence.get(garden.anchor.shareId), record, true)) throw new Error('A garden or community administrator must detach this garden.'); detachments.set(d.diagramId, { anchor: garden.anchor, generation: garden.bindingGeneration }); gardens.delete(d.diagramId); } // CHANGE
                } else if (p.kind === 'details') { // NEW
                    if (!isAdmin) throw new Error('Community administrator access is required.'); // NEW
                    community.name = communityText(d.name, 120, true); community.description = communityText(d.description || '', 1000); community.homeLocation = communityHomeLocation(d.homeLocation); // CHANGE // NEW
                } else if (p.kind === 'administrators') { // NEW
                    const members = memberIdentities(); // NEW
                    if (d.changes !== undefined) { if (!Array.isArray(d.changes) || d.changes.length > 30 || new Set(d.changes.map(row => row?.identityId)).size !== d.changes.length || d.changes.some(row => !row || Object.keys(row).some(key => !['identityId', 'enabled'].includes(key)) || typeof row.enabled !== 'boolean' || !members.has(row.identityId))) throw new Error('Choose distinct current member administrator changes.'); const next = new Set(administrators); for (const row of d.changes) { if (row.enabled) next.add(row.identityId); else next.delete(row.identityId); } d = { ...d, identityIds: [...next] }; } // NEW
                    if (!isAdmin || !Array.isArray(d.identityIds) || !d.identityIds.length || d.identityIds.some(id => !members.has(id) || !hasIdentityDevice(id))) throw new Error('Choose current community members with an approved administrator computer.'); // CHANGE
                    administrators = [...new Set(d.identityIds)].sort(compareIds); // NEW
                } else if (p.kind === 'exchange-agreement') { // NEW
                    exchangeReferences = applyExchangeReference(exchangeReferences, d, record, [...gardens.values()], evidence); // NEW
                } else if (p.kind === 'exchange-listing') { // NEW
                    if (!(p.actorIdentityId === null && d.type === 'program') && !signedMember(record)) throw new Error('Current community membership is required for Exchange publication.'); // CHANGE // NEW
                    exchangeListings = applyExchangeAdvertisement(exchangeListings, d, record, [...gardens.values()], evidence); // NEW
                } else if (p.kind === 'garden-description') { // NEW
                    const garden = gardens.get(d.diagramId); // NEW
                    if (!garden || !evidenceSigner(evidence.get(garden.anchor.shareId), record, true)) throw new Error('Garden administrator access is required.'); // NEW
                    const preview = 'mapPreview' in d ? communityMapPreview(d.mapPreview) : undefined; // NEW
                    garden.description = communityText(d.description || '', 1000); // CHANGE
                    if (preview !== undefined) garden.mapPreview = preview; // NEW
                } else throw new Error('Unsupported community operation.'); // NEW
            } // NEW
            accepted.push(record); // NEW
        } catch (error) { if (['PROOF_PENDING', 'PROOF_POSITION_CHANGED', 'REPLAY_TIMEOUT', 'REPLAY_LIMIT'].includes(error.code)) throw error; rejected.push({ id: p.id, reason: error.message }); } // CHANGE: missing evidence never burns a durable request identity. // NEW
    } // NEW
    refreshEvidence(); // NEW
    for (const [id, item] of detachments) { const proof = evidence.get(item.anchor.shareId)?.payload; if (proof && (proof.deleted || proof.binding?.communityId !== community?.id || proof.binding?.generation !== item.generation)) detachments.delete(id); } // NEW
    if (seed) { const retained = new Set([...gardens.values(), ...detachments.values()].map(item => item.anchor.shareId).concat([...admissions.values()].filter(item => item.status === 'pending').map(item => item.record.payload.data.anchor.shareId))); for (const id of evidence.keys()) if (!retained.has(id)) evidence.delete(id); } // NEW: completed detachments do not accumulate lifetime evidence tombstones.
    const members = memberIdentities(), effectiveAdmins = eligibleAdministrators(); // NEW
    const activeGardens = [...gardens.values()].filter(g => { const p = evidence.get(g.anchor.shareId)?.payload; return !p?.deleted && associated(g, p); }); // CHANGE
    exchangeListings = Object.fromEntries(Object.entries(exchangeListings).filter(([, listing]) => { // NEW: revoked source scopes and departed gardens cannot leave active advertisements behind.
        const garden = activeGardens.find(garden => garden.anchor.diagramId === listing.garden.diagramId), proof = garden && evidence.get(garden.anchor.shareId)?.payload; // NEW
        const capability = listing.type === 'program' ? 'publish_csa' : 'manage_seed_exchange'; // NEW
        return !!proof && (listing.type !== 'program' || proof.members.some(member => member.identityId === listing.operator)) && (proof.exchangeScopes || []).some(scope => scope.gardenId === listing.garden.gardenId && (scope.pageId || '') === (listing.garden.pageId || '') && scope.capabilities.includes(capability) && proof.members.some(member => member.identityId === scope.identityId && member.devices.length)); // NEW
    })); // NEW
    // Reusing a listing ID or restoring a publisher's role must never reactivate an old opt-in. // NEW
    for (const preview of Object.values(membership.publications || {})) {
        if (!preview.listed) continue;
        let valid = activeGardens.length > 0;
        if (preview.offerId) {
            const source = exchangeListings[preview.offerId], publisher = preview.publisherIdentityId;
            const garden = source && activeGardens.find(item => item.anchor.diagramId === source.garden.diagramId);
            const proof = garden && evidence.get(garden.anchor.shareId);
            const capability = source?.type === 'program' ? 'publish_csa' : 'manage_seed_exchange';
            valid = !!proof && source.visible !== false && (source.owner || source.operator) === publisher &&
                members.has(publisher) && exchangeScope(proof, publisher, source.garden, capability) &&
                proof.payload.members.some(person => person.identityId === publisher && person.devices.length);
        }
        if (!valid) membership.publications[preview.id] = { ...preview, listed: false, revision: preview.revision + 1 };
    }
    const referenced = new Set(accepted.flatMap(r => r.payload.parents)); // NEW
    exchangeReferences = Object.fromEntries(Object.entries(exchangeReferences).filter(([, reference]) => activeGardens.some(garden => canonical(garden.anchor) === canonical(reference.originAnchor)))); // NEW: departure removes public discovery routing; private registrations retain agreement access.
    return { community, ...membership, ...(seed?.exchangeDirectoryProtocol || accepted.some(record => record.payload.kind === 'exchange-agreement') ? { exchangeDirectoryProtocol: 1, exchangeReferences } : {}), exchangeListings, ...(seed?.exchangeDiscoveryProtocol || accepted.some(record => record.payload.kind === 'exchange-listing') ? { exchangeDiscoveryProtocol: 1 } : {}), gardens: activeGardens, admissions: [...admissions.values()], detachments: [...detachments.values()], evidence, members, administrators: effectiveAdmins, automaticSuccessor, archived: !!community && !activeGardens.length, accepted, heads: [...predecessorHeads].filter(id => !referenced.has(id)).concat(accepted.filter(r => !referenced.has(r.payload.id)).map(r => r.payload.id)), clock: accepted.reduce((n, r) => Math.max(n, r.payload.clock), seed?.clock || 0), rejected, pending: sorted.pending }; // CHANGE
} // NEW
/** Preserve only a native verification handle while copying a pending original signed admission. */ // NEW
function copyAdmission(admission) { // NEW
    const copied = structuredClone(admission); copied.record.payload.data.evidence = cloneGardenEvidence(admission.record.payload.data.evidence); return copied; // NEW
} // NEW
/** One authorized community event retains domain checks without retaining accepted historical records. */ // NEW
export function applyCommunityDecision(previous, record, genesisHash, evidenceRecords = [], deviceAuthority = null) { // CHANGE
    const seed = previous && { ...structuredClone(previous), evidence: new Map([...previous.evidence].map(([key, value]) => [key, cloneGardenEvidence(value)])), admissions: previous.admissions.map(copyAdmission), accepted: [], rejected: [], pending: [] }; // CHANGE

    const next = reduceCommunity([record], genesisHash, evidenceRecords, seed, deviceAuthority); // CHANGE
    if (next.rejected.length || next.pending.length || next.accepted.length !== 1) throw new Error(next.rejected[0]?.reason || 'Community dependencies are unavailable.'); // NEW
    return { ...next, accepted: [], rejected: [], pending: [], admissions: next.admissions.filter(admission => admission.status === 'pending') }; // NEW
} // NEW
/** Resolve the original directory attestor from the externally trusted genesis, not from an incoming checkpoint. */ // NEW
export function communityCoordinator(entry) { // NEW
    if (communityHash(entry.genesis) !== entry.genesisHash || entry.genesis.payload.communityId !== entry.id) throw new Error('Invalid community genesis identity.'); // NEW
    applyCommunityDecision(null, entry.genesis, entry.genesisHash); // NEW
    const creator = evidenceSigner(entry.genesis.payload.data.evidence, entry.genesis, true), device = creator?.devices.find(device => device.deviceId === entry.genesis.payload.authorDeviceId); // NEW
    if (!device) throw new Error('Invalid community coordinator attestation.'); return device; // NEW
} // NEW
