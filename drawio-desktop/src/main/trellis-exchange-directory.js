import { projectAuthorityRecord } from './trellis-coordinator-policy.js'; // NEW
/** Public agreement routing contains no participants, negotiated terms, pickup details or conversation content. */ // NEW
import { canonical, safeId, verifyRecord } from './trellis-share-protocol.js'; // NEW
const sameGarden = (left, right) => left?.diagramId === right?.diagramId && (left?.pageId || '') === (right?.pageId || '') && left?.gardenId === right?.gardenId; // NEW
const requireThat = (condition, message) => { if (!condition) throw new Error(message); }; // NEW

/** Only the selected originating garden coordinator may advertise or retire its already accepted private channel. */ // NEW
export function applyExchangeReference(references, input, record, gardens, evidence) { // NEW
    const reference = input?.reference, p = record.payload; safeId(reference?.id); // NEW
    requireThat(Object.keys(input).every(key => ['reference', 'withdraw'].includes(key)) && (input.withdraw === undefined || typeof input.withdraw === 'boolean'), 'Only public agreement routing may be published.'); // NEW
    requireThat(Object.keys(reference).every(key => ['id', 'type', 'originAnchor', 'originGarden', 'bootstrapHash', 'generation', 'listingId'].includes(key)) && ['trade', 'enrollment'].includes(reference.type) && /^[a-f0-9]{64}$/.test(reference.bootstrapHash) && Number.isSafeInteger(reference.generation) && reference.generation > 0, 'Invalid public agreement reference.'); // NEW
    if (reference.listingId !== undefined) safeId(reference.listingId); // NEW
    const garden = reference.originGarden, anchor = reference.originAnchor; // NEW
    requireThat(garden && Object.keys(garden).every(key => ['diagramId', 'pageId', 'gardenId'].includes(key)) && typeof garden.gardenId === 'string' && garden.gardenId.length > 0 && garden.gardenId.length <= 1024 && typeof (garden.pageId || '') === 'string' && (garden.pageId || '').length <= 1024, 'Choose the originating agreement garden.'); // NEW
    safeId(anchor?.shareId); safeId(anchor?.diagramId); // NEW
    requireThat(Object.keys(anchor).every(key => ['shareId', 'diagramId', 'genesisCoordinatorPublicKey'].includes(key)) && typeof anchor.genesisCoordinatorPublicKey === 'string' && anchor.genesisCoordinatorPublicKey && garden.diagramId === anchor.diagramId, 'Pin the original agreement coordinator ancestry.'); // NEW
    const source = gardens.find(source => canonical(source.anchor) === canonical(anchor)), proof = source && evidence.get(anchor.shareId)?.payload; // NEW
    const coordinator = projectAuthorityRecord(proof?.coordination)?.payload; // NEW
    requireThat(proof && !proof.deleted && proof.binding?.communityId === p.communityId && proof.binding.generation === source.bindingGeneration && p.actorIdentityId === null && p.authorDeviceId === coordinator.deviceId && verifyRecord(record, proof.descriptor.coordinatorPublicKey), 'The current originating garden coordinator must publish agreement routing.'); // NEW
    const capabilities = reference.type === 'trade' ? ['manage_seed_exchange'] : ['manage_csa', 'publish_csa']; // NEW
    requireThat(proof.exchangeScopes?.some(scope => scope.gardenId === garden.gardenId && (scope.pageId || '') === (garden.pageId || '') && capabilities.some(capability => scope.capabilities.includes(capability)) && proof.members.some(member => member.identityId === scope.identityId && member.devices.length > 0)), 'The originating garden has no current agreement authority.'); // NEW
    const next = structuredClone(references || {}), prior = next[reference.id]; // NEW
    if (prior) { // NEW
        requireThat(prior.type === reference.type && canonical(prior.originAnchor) === canonical(anchor) && sameGarden(prior.originGarden, garden) && prior.listingId === reference.listingId && reference.generation >= prior.generation, 'An agreement reference cannot change its originating identity or regress key delivery.'); // NEW
        requireThat(reference.generation !== prior.generation || prior.bootstrapHash === reference.bootstrapHash, 'One bootstrap generation cannot change its immutable ciphertext.'); // NEW
    } // NEW
    if (input.withdraw) { requireThat(prior, 'The agreement reference is already unavailable.'); delete next[reference.id]; } // NEW
    else next[reference.id] = structuredClone(reference); // NEW
    return next; // NEW
} // NEW
