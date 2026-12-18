import { validateProofRef } from './trellis-proof-store.js'; // NEW
import { SYNC_PROTOCOL, canonical, safeId, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { images } from './trellis-project-images.js'; // NEW
import { cityRecord } from './trellis-project-summary.js'; // NEW
import { verifyProjectAuthority } from './trellis-coordinator-policy.js'; // CHANGE
import { readProjectAuthority } from './trellis-project-proof-authority.js'; // NEW
import { copyProjectAuthorityHandle, cacheProjectAuthority, preparedProjectAuthority } from './trellis-proof-repository.js'; // NEW

/** Community records carry one explicitly published point, never private anchors or bounds. */ // NEW
export function communityMapPreview(point) {
    if (point === null) return null;
    const {lat,lng,visibility} = point || {};
    if (!['approximate','exact'].includes(visibility) || !Number.isFinite(lat) || !Number.isFinite(lng) ||
        Math.abs(lat)>85.1 || Math.abs(lng)>180 || Object.keys(point).length!==3) throw Error('Invalid map preview.');
    if (visibility==='approximate' && [lat,lng].some(v=>Math.round(v*10)/10!==v)) throw Error('Round approximate map positions before sharing.');
    return {lat,lng,visibility};
}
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
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Fulfillment_Core.js';
export function verifyGardenEvidence(record, anchor) {
    if (record?.payload?.fulfillment !== undefined) globalThis.TrellisFulfillmentCore.policy(record.payload.fulfillment); // NEW
    const p = record?.payload, descriptor = p?.descriptor; // NEW
    if (p?.schema !== SYNC_PROTOCOL.community || p.kind !== 'garden-evidence' || !descriptor || descriptor.shareId !== anchor.shareId || descriptor.diagramId !== anchor.diagramId || !Number.isSafeInteger(p.revision) || p.revision < 1 || !Array.isArray(p.members)) throw new Error('Invalid garden eligibility evidence.'); // NEW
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
