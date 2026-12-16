/** Public discovery authorizes accepted publication facts through the existing scoped proof verifier. */ // NEW
import path from 'node:path';
import { canonical, digest, verifyRecord } from './trellis-share-protocol.js';
import { createProofRepository } from './trellis-proof-repository.js';
import { readCommunityProof } from './trellis-community-proof-reader.js';
import { communityFactsFromSelected } from './trellis-community-facts.js';
import { prepareProofInput, proofInputReferences } from './trellis-proof-input.js';
import { proofBudget } from './trellis-proof-store.js';

/** A public endpoint signature alone cannot authorize a new mail reader. Bind its private-key proof to one write. */ // NEW
export function deliveryId(communityId, anchor) { // NEW: derive a private mailbox from the pinned community, independent of consent.
    return 'delivery-' + digest(canonical([communityId, anchor]));
}
export function publicationClaim({ publicationId, proof, route, challenge, capabilityHash, delivery = false }) {
    return { kind: delivery ? 'mobile-delivery-owner' : 'mobile-publication-owner', version: 1, publicationId,
        ...(delivery ? { routeHash: digest(canonical(route)) } : {}), // NEW: let phones check a signed address without fetching private proof facts.
        commitment: digest(canonical([proof, route, challenge, capabilityHash])) };
}

/** Export only explicitly referenced verification dependencies; never enumerate a community or project archive. */ // NEW
export async function exportPublicProof(proof, entry, repository) {
    const pending = [proof, ...proofInputReferences(entry)], seen = new Set(), objects = []; let bytes = 0;
    while (pending.length) {
        const ref = pending.pop(), key = canonical(ref); if (seen.has(key)) continue; seen.add(key);
        if (seen.size > 2048) throw Error('Publication proof exceeds its object limit.');
        const raw = await repository.readBytes(ref); bytes += raw.length; if (bytes > 16 * 1024 * 1024) throw Error('Publication proof exceeds its byte limit.');
        objects.push({ ref, data: raw.toString('base64') });
        if (ref.kind !== 'image') for (const child of proofInputReferences(JSON.parse(raw.toString('utf8')))) if (canonical(child) !== key) pending.push(child);
    }
    return { proof, objects };
}

export function createPublicProofVerifier({ directory }) {
    return async (input, previous = null) => {
        const { entry, proof, objects, publicationId, route } = input || {};
        if (!entry?.id || typeof entry.genesisHash !== 'string' || !Array.isArray(objects) || objects.length > 2048 || !publicationId) throw Error('A verified publication proof is required.');
        const map = new Map(), descriptions = new Map(); let size = 0;
        for (const item of objects) {
            const raw = Buffer.from(item.data || '', 'base64'); size += raw.length;
            if (size > 16 * 1024 * 1024 || raw.length !== item.ref?.bytes || digest(raw) !== item.ref.hash) throw Error('Publication verification bytes differ from their addresses.');
            map.set(canonical(item.ref), raw); descriptions.set(canonical([item.ref.scope, item.ref.kind, item.ref.hash]), item.ref);
        }
        const repository = createProofRepository({ directory: path.join(directory, digest(entry.id)), scope: { kind: 'community', id: entry.id },
            loadBytes: async ref => { const raw = map.get(canonical(ref)); if (!raw) throw Object.assign(Error('Publication proof is incomplete.'), { code: 'PROOF_PENDING' }); return raw; },
            describeRef: async (scope, kind, hash) => { const ref = descriptions.get(canonical([scope, kind, hash])); if (!ref) throw Object.assign(Error('Publication dependency is unavailable.'), { code: 'PROOF_PENDING' }); return ref; },
            authorizeOrigin: async ({ purpose }) => purpose === 'read' });
        return repository.run(async () => {
            await prepareProofInput({ entry, proof }, { repository, entries: [entry], budget: proofBudget() });
            const selected = await readCommunityProof(proof, entry, { repository, requiredEpochs: previous?.position ? [previous.position.epoch] : [] }), facts = communityFactsFromSelected(selected, entry), metadata = facts.metadata;
            if (!route?.payload || route.payload.deviceId !== selected.role.deviceId || route.payload.publicKey !== selected.role.publicKey || !verifyRecord(route, selected.role.publicKey)) throw Error('Publication routing is not the accepted coordinator.');
            if (previous?.position?.epoch === selected.position.epoch && (selected.position.sequence < previous.position.sequence || selected.position.sequence === previous.position.sequence && selected.position.hash !== previous.position.hash)) throw Error('Public discovery authority regressed or diverged.');
            if (input.delivery === true) { // NEW: require the same verified role even when no public publication has ever existed.
                if (publicationId !== deliveryId(entry.id, entry.genesisHash)) throw Error('Incorrect community delivery address.');
                return { delivery: true, archived: !!metadata.archived, anchor: entry.genesisHash, route, position: selected.position,
                    entry: { id: publicationId, communityId: entry.id, revision: Math.max(1, metadata.clock || 1) } };
            }
            const consent = selected.require('publications', publicationId);
            if (!consent) throw Error('This public preview has not been approved.');
            let listed = consent.listed && !metadata.archived;
            if (consent.type !== 'community') {
                // A verified absence withdraws the preview. An incomplete selection still fails verification. // CHANGE
                const offer = selected.has('exchangeListings', consent.offerId) ? selected.require('exchangeListings', consent.offerId) : null;
                listed = listed && !!offer && offer.visible !== false && (offer.owner || offer.operator) === consent.publisherIdentityId && facts.member(consent.publisherIdentityId); // CHANGE
            }
            const publicEntry = { ...consent, listed, revision: Math.max(1, metadata.clock || consent.revision), ...(consent.type === 'community' ? { title: metadata.community.name, description: metadata.community.description, admission: metadata.community.admissionPolicy?.admission || 'approval' } : {}) };
            // The directory clock orders withdrawals. Only publisher consent versions an inquiry.
            return { entry: publicEntry, ...(consent.offerId ? { offerRevision: consent.revision } : {}),
                anchor: entry.genesisHash, bootstrap: { id: entry.id, genesisHash: entry.genesisHash }, route, position: selected.position };
        });
    };
} // NEW
