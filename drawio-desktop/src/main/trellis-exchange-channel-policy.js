import { projectAuthorityRecord } from './trellis-coordinator-policy.js'; // NEW
/** Current seed-agreement access derives from pinned garden authority, independently of community membership. */ // NEW
import { SYNC_PROTOCOL, canonical, digest, safeId, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { verifyGardenEvidence, cloneGardenEvidence } from './trellis-community-protocol.js'; // NEW
import { verifyExchangeCoordinatorEndpoint } from './trellis-exchange-evidence.js'; // NEW
const requireThat = (condition, message) => { if (!condition) throw Object.assign(new Error(message), { code: 'EXCHANGE_ACCESS_UNAVAILABLE' }); }; // NEW
const same = (left, right) => canonical(left) === canonical(right); // NEW
const gardenKey = garden => canonical([garden.diagramId, garden.pageId || '', garden.gardenId]); // NEW

/** Only accepted private agreement metadata may supply these anchors; renderer input cannot pin a coordinator. */ // NEW
export function exchangeAgreementScope(agreement) { // NEW
    safeId(agreement?.id); // NEW
    requireThat(Array.isArray(agreement.gardens) && agreement.gardens.length > 0 && agreement.gardens.length <= 128, 'Choose the accepted agreement gardens.'); // NEW
    const projects = new Map(), gardens = new Set(); // NEW
    for (const source of agreement.gardens) { // NEW
        const anchor = source?.anchor, garden = source?.garden; // NEW
        safeId(anchor?.shareId); safeId(anchor?.diagramId); // NEW
        requireThat(garden && Object.keys(garden).every(key => ['diagramId', 'pageId', 'gardenId'].includes(key)) && typeof garden.gardenId === 'string' && garden.gardenId.length > 0 && garden.gardenId.length <= 1000 && typeof (garden.pageId || '') === 'string' && (garden.pageId || '').length <= 1000, 'Invalid accepted garden or page reference.'); // NEW
        requireThat(typeof anchor.genesisCoordinatorPublicKey === 'string' && anchor.genesisCoordinatorPublicKey.length > 0 && garden.diagramId === anchor.diagramId, 'Invalid accepted agreement garden anchor.'); // NEW
        const selected = { shareId: anchor.shareId, diagramId: anchor.diagramId, genesisCoordinatorPublicKey: anchor.genesisCoordinatorPublicKey }; // NEW
        requireThat(!projects.has(anchor.shareId) || same(projects.get(anchor.shareId).anchor, selected), 'An agreement cannot change a pinned project anchor.'); // NEW
        requireThat(![...projects.values()].some(project => project.anchor.diagramId === anchor.diagramId && project.anchor.shareId !== anchor.shareId), 'An agreement diagram has conflicting project identities.'); // NEW
        const ref = { diagramId: garden.diagramId, pageId: garden.pageId || '', gardenId: garden.gardenId }, key = gardenKey(ref); // NEW
        requireThat(!gardens.has(key), 'An agreement contains duplicate garden scopes.'); gardens.add(key); // NEW
        if (!projects.has(anchor.shareId)) projects.set(anchor.shareId, { anchor: selected, gardens: [] }); projects.get(anchor.shareId).gardens.push(ref); // NEW
    } // NEW
    const origin = projects.get(agreement.originAnchor?.shareId); // NEW
    requireThat(origin && agreement.originGarden && same(origin.anchor, agreement.originAnchor) && origin.gardens.some(garden => gardenKey(garden) === gardenKey(agreement.originGarden)), 'The accepted originating garden must belong to the agreement.'); // NEW
    const sources = [...projects.values()].sort((left, right) => left.anchor.shareId.localeCompare(right.anchor.shareId, 'en')); // NEW
    for (const source of sources) source.gardens.sort((left, right) => gardenKey(left).localeCompare(gardenKey(right), 'en')); // NEW
    return { sources, origin, digest: digest(canonical({ id: agreement.id, originAnchor: origin.anchor, originGarden: agreement.originGarden, sources })) }; // NEW
} // NEW

/** Reconstruct people and devices from verified capabilities; neither community roles nor a coordinator role grants human access. */ // NEW
export function seedChannelMembers(sources, proofs) { // CHANGE
    const devices = new Map(), identities = new Map(); // NEW
    for (let index = 0; index < sources.length; index++) { // NEW
        const source = sources[index], proof = proofs[index]; // NEW
        for (const member of proof.members) { // NEW
            const gardens = source.gardens.filter(garden => !proof.deleted && proof.exchangeScopes?.some(scope => scope.identityId === member.identityId && (scope.pageId || '') === garden.pageId && scope.gardenId === garden.gardenId && scope.capabilities.includes('manage_seed_exchange'))); // NEW
            for (const device of member.devices) { // NEW
                const prior = identities.get(device.deviceId); // NEW
                requireThat(!prior || prior.identityId === member.identityId && prior.publicKey === device.publicKey, 'Agreement gardens disagree about a device identity or signing key.'); // NEW
                identities.set(device.deviceId, { identityId: member.identityId, publicKey: device.publicKey }); // NEW
                if (!gardens.length) continue; // NEW
                const entry = devices.get(device.deviceId) || { deviceId: device.deviceId, identityId: member.identityId, publicKey: device.publicKey, gardens: [] }; // NEW
                entry.gardens.push(...structuredClone(gardens)); devices.set(device.deviceId, entry); // NEW
            } // NEW
        } // NEW
    } // NEW
    return [...devices.values()].sort((left, right) => left.deviceId.localeCompare(right.deviceId, 'en')); // NEW
} // NEW

/** The fresh origin signature binds all current source challenges and the endpoint to one caller nonce. */ // NEW
export function verifySeedChannelPolicy(record, agreement, nonce) { // NEW
    safeId(nonce); const scope = exchangeAgreementScope(agreement), value = record?.payload; // NEW
    requireThat(value?.schema === 1 && value.kind === 'seed-channel-policy' && value.contractRevision === SYNC_PROTOCOL.contractRevision && value.agreementId === agreement.id && value.scopeDigest === scope.digest && value.nonce === nonce && Array.isArray(value.sources) && value.sources.length === scope.sources.length, 'Invalid or stale private agreement access response.'); // NEW
    const proofs = value.sources.map((source, index) => { // NEW
        requireThat(same(source.anchor, scope.sources[index].anchor), 'Private agreement authority changed its pinned source.'); // NEW
        const proof = verifyGardenEvidence(source.evidence, source.anchor); // NEW
        requireThat(same(source.position, projectAuthorityRecord(proof.coordination).payload.parent), 'Source authority does not match its challenged accepted position.'); // NEW
        return proof; // NEW
    }); // NEW
    const origin = proofs[scope.sources.indexOf(scope.origin)], endpoint = verifyExchangeCoordinatorEndpoint(value.coordinatorEndpoint, origin); // CHANGE
    requireThat(value.authorDeviceId === endpoint.deviceId && verifyRecord(record, endpoint.publicKey), 'The current originating coordinator must sign private agreement access.'); // NEW
    return { agreementId: agreement.id, scopeDigest: scope.digest, members: seedChannelMembers(scope.sources, proofs), coordinator: { deviceId: endpoint.deviceId, publicKey: endpoint.publicKey, endpoint: structuredClone(value.coordinatorEndpoint) }, sources: value.sources.map(source => ({ ...structuredClone(source), evidence: cloneGardenEvidence(source.evidence) })) }; // CHANGE
} // NEW

/** Main-process authority callbacks perform live authenticated challenges, never reads of cached renderer evidence. */ // NEW
export function createSeedChannelPolicy({ agreement, authority, acceptedSource, transport, isOnline = () => false }) { // NEW
    const accepted = structuredClone(agreement), scope = exchangeAgreementScope(accepted); // NEW
    const available = () => { requireThat(isOnline() === true, 'Current agreement garden authorities are unavailable.'); }; // NEW
    async function read(nonce) { // NEW
        safeId(nonce); available(); const sources = []; let coordinatorEndpoint; // NEW
        // Fetch the origin last, so its fresh signature follows the other garden challenges. // NEW
        for (const source of [...scope.sources.filter(source => source !== scope.origin), scope.origin]) { // NEW
            const current = await (acceptedSource || authority)(structuredClone(source.anchor)); available(); // CHANGE: production reads trust accepted source results; strict live challenges remain available for legacy recovery. // NEW
            const proof = verifyGardenEvidence(current?.evidence, source.anchor); // NEW
            requireThat(same(projectAuthorityRecord(proof.coordination).payload.parent, current.position), 'Source authority does not match its challenged accepted position.'); // NEW
            sources.push({ anchor: source.anchor, evidence: current.evidence, position: current.position }); // NEW
            if (source === scope.origin) coordinatorEndpoint = current.coordinatorEndpoint; // NEW
        } // NEW
        sources.sort((left, right) => left.anchor.shareId.localeCompare(right.anchor.shareId, 'en')); // NEW
        const endpoint = await transport.endpoint(); available(); // NEW
        requireThat(same(endpoint, coordinatorEndpoint), 'Only the current originating endpoint may publish private agreement access.'); // NEW
        const record = await transport.sign({ schema: 1, kind: 'seed-channel-policy', agreementId: accepted.id, scopeDigest: scope.digest, nonce, sources, coordinatorEndpoint }); // NEW
        available(); verifySeedChannelPolicy(record, accepted, nonce); return record; // NEW
    } // NEW
    return { read }; // NEW
} // NEW
