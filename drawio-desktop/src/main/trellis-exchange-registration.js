import { proofBudget } from './trellis-proof-store.js'; // NEW
import { prepareProofInput } from './trellis-proof-input.js'; // NEW
import { readCommunityProof } from './trellis-community-proof-reader.js'; // NEW
import { communityFactsFromSelected } from './trellis-community-facts.js'; // NEW
import { projectAuthorityRecord } from './trellis-coordinator-policy.js'; // NEW
/** Accepted encrypted channel registrations survive community departure and restore private routing after restart. */ // NEW
import { canonical, digest, safeId, verifyRecord } from './trellis-share-protocol.js'; // NEW
import path from 'node:path'; // NEW
import { verifyGardenEvidence, prepareGardenEvidence, cloneGardenEvidence } from './trellis-community-protocol.js'; // NEW
import { verifyCommunityAuthority } from './trellis-community-current-state.js'; // NEW
import { exchangeAgreementScope } from './trellis-exchange-channel-policy.js'; // NEW
import { requireExchangeAuthorityProgress, verifyExchangeCoordinatorEndpoint } from './trellis-exchange-evidence.js'; // NEW
import { createExchangeVault } from './trellis-exchange-vault.js'; // NEW
import { validateExchangeRoute } from './trellis-exchange-routing.js'; // NEW
import { createExchangeArchive } from './trellis-exchange-archive.js'; // NEW
const requireThat = (condition, message) => { if (!condition) throw new Error(message); }; // NEW
const same = (left, right) => canonical(left) === canonical(right); // NEW
export const exchangeRegistrationId = id => 'channel-' + digest(safeId(id)); // NEW

/** Only routing and verified source policies are retained here; agreement terms live in the originating encrypted domain head. */ // NEW
export function validateExchangeRegistration(value) { // NEW
    requireThat(value?.version === 1 && Object.keys(value).every(key => ['version', 'agreement', 'sources', 'communityId', 'referenceHash', 'communityProof', 'communityEntry', 'authorization'].includes(key)), 'Invalid private channel registration.'); // NEW
    const scope = exchangeAgreementScope(value.agreement); safeId(value.communityId); // NEW
    requireThat(Object.keys(value.agreement).every(key => ['id', 'originAnchor', 'originGarden', 'gardens'].includes(key)), 'Only private channel routing belongs in a registration.'); // NEW
    requireThat(/^[a-f0-9]{64}$/.test(value.referenceHash) && Array.isArray(value.sources) && value.sources.length === scope.sources.length, 'Pin the accepted public channel reference and its private source evidence.'); // NEW
    value.sources.forEach((source, index) => { // NEW
        requireThat(source && Object.keys(source).every(key => ['anchor', 'evidence', 'coordinatorEndpoint'].includes(key)) && same(source.anchor, scope.sources[index].anchor), 'Private channel sources changed their pinned order or identity.'); // NEW
        const proof = verifyGardenEvidence(source.evidence, source.anchor); verifyExchangeCoordinatorEndpoint(source.coordinatorEndpoint, proof); // NEW
    }); // NEW
    return scope; // NEW
} // NEW

/** Copy native registration metadata while preserving only previously verified source authority handles. */ // NEW
export function cloneExchangeRegistration(value) { // NEW
    return { ...structuredClone(value), sources: value.sources.map(source => ({ ...structuredClone(source), evidence: cloneGardenEvidence(source.evidence) })) }; // NEW
} // NEW

/** Main-only registration accepts a bootstrap selected by a verified current community directory, never renderer-supplied trust. */ // NEW
export function createExchangeRegistrations({ canvas, store, transport, isOnline = () => false }) { // NEW
    const vault = createExchangeVault({ canvas, transport }), archive = createExchangeArchive({ directory: path.join(canvas.folderPath, '.trellis', 'exchange-archive') }); // CHANGE: registration only reads bounded absence proofs; it never writes or removes an archived identity.
    const available = () => { if (isOnline() !== true || canvas.paused || canvas.revoked || canvas.pending || canvas.localRemoved || canvas.projectRetired || canvas.projectFenced) throw Object.assign(new Error('The private channel registration authority is unavailable.'), { code: 'EXCHANGE_OFFLINE' }); }; // NEW
    async function selectedCoordinator() { available(); const own = await transport.endpoint(); requireThat(own.payload.deviceId === canvas.coordinatorDeviceId && own.payload.publicKey === canvas.coordinatorPublicKey, 'Only the selected source coordinator may retain private channel routing.'); available(); } // NEW
    async function ensureKeys() { // NEW
        const snapshot = await store.snapshot(); if (snapshot.exchangeVault) return; // NEW
        const recipients = await transport.submissionRecipients({ shareId: canvas.shareId }), requestHash = digest(canonical({ kind: 'channel-vault', shareId: canvas.shareId, recipients })); // NEW
        await store.commitExchange('exchange-channel-keys-' + requestHash, requestHash, previous => vault.prepare(previous, recipients, requestHash), available); // NEW
    } // NEW
    async function prepareSources(value) { // NEW
        if (value.sources.some(source => source.evidence?.payload?.coordination?.version === 2)) await store.proofRepository.run(() => prepareProofInput({ sources: value.sources }, { repository: store.proofRepository, canvas })); // NEW
    } // NEW
    async function persist(value, operationId, allowCreate = false) { // NEW
        await prepareSources(value); // NEW
        const scope = validateExchangeRegistration(value), local = scope.sources.find(source => source.anchor.shareId === canvas.shareId && source.anchor.diagramId === canvas.diagramId && source.anchor.genesisCoordinatorPublicKey === (canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey)); // NEW
        requireThat(local, 'The private agreement does not include this source project.'); await selectedCoordinator(); await ensureKeys(); // NEW
        const id = exchangeRegistrationId(value.agreement.id), requestHash = digest(canonical(value)); // NEW
        return store.commitExchange(operationId, requestHash, async previous => { // NEW
            const prior = previous.exchangeRecords?.[id], ring = await vault.load(previous); requireThat(prior || allowCreate, 'New channel routing requires an accepted community reference.'); // NEW
            if (prior) { // NEW
                const original = await vault.openAcceptedHead(prior, digest(canonical(prior)), ring); await prepareSources(original); const budget = proofBudget(); // CHANGE
                for (const source of value.sources) { const previous = original.sources.find(row => same(row.anchor, source.anchor)); if (previous && source.evidence.payload.coordination?.version === 2) await prepareGardenEvidence(source.evidence, source.anchor, { repository: store.proofRepository, budget, requiredEpochs: [projectAuthorityRecord(previous.evidence.payload.coordination).payload.parent.epoch] }); } // NEW // NEW
                requireThat(prior.type === 'channel' && same(original.agreement, value.agreement) && original.communityId === value.communityId && original.referenceHash === value.referenceHash && same(original.communityProof || null, value.communityProof || null) && same(original.communityEntry || null, value.communityEntry || null), 'An accepted private channel cannot change its agreement or bootstrap provenance.'); // NEW
                value.sources.forEach((source, index) => requireExchangeAuthorityProgress(original.sources[index].evidence, source.evidence, source.anchor)); // NEW
            } // NEW
            const origin = value.sources.find(source => source.anchor.shareId === value.agreement.originAnchor.shareId), authority = projectAuthorityRecord(origin.evidence.payload.coordination).payload; // NEW
            const route = { agreementId: value.agreement.id, originAnchor: value.agreement.originAnchor, originGarden: value.agreement.originGarden, originPosition: { ...authority.parent, deviceId: authority.deviceId }, coordinatorEndpoint: origin.coordinatorEndpoint, localGardens: local.gardens }; validateExchangeRoute(route); // NEW
            let archiveChange; // NEW
            if (previous.exchangeArchiveRoot) { const selected = await archive.lookup(previous.exchangeArchiveRoot, id); requireThat(selected.value === null, 'Archived private routing cannot be recreated by maintenance.'); archiveChange = { beforeRoot: previous.exchangeArchiveRoot, afterRoot: previous.exchangeArchiveRoot, proof: selected.proof, archived: false }; } // NEW
            return { id, type: 'channel', route, garden: prior?.garden || local.gardens[0], revision: (prior?.revision || 0) + 1, previousDigest: digest(canonical(prior || null)), requestHash, preparedPosition: { epoch: previous.epoch, sequence: previous.sequence, hash: previous.headHash }, ...(archiveChange ? { archiveChange } : {}), ...await vault.sealHead(value, id, ring) }; // CHANGE
        }, available); // NEW
    } // NEW
    async function acceptReference({ entry, proof, referenceId, bootstrap, retainProof }) { // NEW
        await selectedCoordinator(); if (retainProof) await retainProof(store); const selected = proof?.kind === 'record' ? await readCommunityProof(proof, entry, { repository: store.proofRepository }) : null; // NEW
        const directory = selected ? communityFactsFromSelected(selected, entry) : null, legacy = selected ? null : verifyCommunityAuthority(proof, entry).state, reference = selected ? directory.reference(safeId(referenceId)) : legacy.exchangeReferences?.[safeId(referenceId)]; // NEW
        requireThat(!(directory?.metadata || legacy).archived && reference?.type === 'trade' && digest(canonical(bootstrap)) === reference.bootstrapHash, 'The encrypted bootstrap is not selected by the accepted community directory.'); // NEW
        const snapshot = await store.snapshot(), binding = snapshot.community?.binding; // NEW
        requireThat(binding?.communityId === entry.id && (selected ? (() => { const source = directory.garden(canvas.shareId, canvas.diagramId); return source && source.anchor.genesisCoordinatorPublicKey === (canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey) && source.bindingGeneration === binding.generation; })() : legacy.gardens.some(source => source.anchor.shareId === canvas.shareId && source.anchor.diagramId === canvas.diagramId && source.anchor.genesisCoordinatorPublicKey === (canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey) && source.bindingGeneration === binding.generation)), 'New private channels require a current admitted source garden.'); // NEW
        const opened = await transport.open(bootstrap, 'exchange-bootstrap-' + reference.id); // NEW
        requireThat(opened && Object.keys(opened).every(key => ['agreement', 'sources'].includes(key)), 'The bootstrap contains unsupported private routing.'); // NEW
        const value = { version: 1, ...opened, communityId: entry.id, referenceHash: digest(canonical(reference)), ...(selected ? { communityProof: proof, communityEntry: entry } : {}) }; // CHANGE
        if (retainProof) await retainProof(store, value.sources); await prepareSources(value); const scope = validateExchangeRegistration(value); // NEW
        requireThat(value.agreement.id === reference.id && same(value.agreement.originAnchor, reference.originAnchor) && same(value.agreement.originGarden, reference.originGarden), 'Private bootstrap changed its accepted originating identity.'); // NEW
        const origin = value.sources.find(source => source.anchor.shareId === scope.origin.anchor.shareId), endpoint = origin.coordinatorEndpoint; // NEW
        requireThat(same(bootstrap.payload.sender, endpoint) && verifyRecord(bootstrap, endpoint.payload.publicKey), 'Only the verified originating coordinator may initialize private routing.'); // NEW
        const prior = snapshot.exchangeRecords?.[exchangeRegistrationId(reference.id)]; // NEW
        if (prior) { // NEW: repeated discovery keeps the originally accepted authorization and request hash.
            const original = await vault.openAcceptedHead(prior, digest(canonical(prior)), await vault.load(snapshot)); // NEW
            requireThat(prior.type === 'channel' && original.referenceHash === value.referenceHash && same(original.agreement, value.agreement) && original.communityId === value.communityId, 'The accepted registration has different bootstrap provenance.'); // NEW
            value.communityProof = original.communityProof; value.communityEntry = original.communityEntry; // NEW
        } // NEW
        return persist(value, 'exchange-register-' + digest(canonical([canvas.shareId, reference.id, reference.bootstrapHash])), true); // CHANGE
    } // NEW
    async function read(agreementId) { // NEW
        await selectedCoordinator(); const snapshot = await store.snapshot(), heads = agreementId ? [snapshot.exchangeRecords?.[exchangeRegistrationId(agreementId)]].filter(Boolean) : Object.values(snapshot.exchangeRecords || {}).filter(head => head.type === 'channel'); // NEW
        if (!heads.length) return []; const ring = await vault.load(snapshot), result = []; // NEW
        for (const head of heads) { const value = await vault.openAcceptedHead(head, digest(canonical(head)), ring); await prepareSources(value); validateExchangeRegistration(value); requireThat(head.type === 'channel' && head.id === exchangeRegistrationId(value.agreement.id), 'The accepted channel registration changed its agreement identity.'); result.push(value); } // NEW
        available(); return result; // NEW
    } // NEW
    return { acceptReference, read, update: async value => { const captured = structuredClone(value); return persist(captured, 'exchange-route-' + digest(canonical(captured))); } }; // NEW
} // NEW
