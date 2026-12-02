/** Recorded directory authorization never grants project permissions; reducers retain their existing human signatures and role checks. */ // NEW
import { canonical, digest, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { preparedCommunityProof } from './trellis-proof-repository.js'; // NEW
import { proofError } from './trellis-proof-store.js'; // NEW

export function verifyCommunityProofAuthorization(authorization, ref, entry, intent, selected = preparedCommunityProof(ref, entry)) { // NEW
    const same = (a, b) => canonical(a) === canonical(b); // NEW
    if (!intent || typeof intent !== 'object' || authorization?.version !== 1 || !['live-trusted', 'independently-verified'].includes(authorization.mode) || authorization.operation !== 'community-facts' || authorization.intentHash !== digest(canonical(intent)) || !same(authorization.sources, [ref]) || !same(authorization.evidenceRoot, ref) || !same(authorization.position, selected.position)) throw proofError('INVALID_PROOF', 'Recorded directory authorization changed its exact intent or original sources.'); // NEW
    if (authorization.mode === 'live-trusted') { // NEW
        const response = authorization.response, p = response?.payload; // NEW
        if (p?.kind !== 'proof-summary' || p.version !== 1 || !same(p.scope, ref.scope) || p.coordinatorDeviceId !== selected.role.deviceId || !verifyRecord(response, selected.role.publicKey) || !same(p.position, authorization.position) || !same(p.sources, authorization.sources) || !same(p.evidenceRoot, ref) || !same(p.summary, { proof: ref }) || p.operation !== authorization.operation || p.intentHash !== authorization.intentHash) throw proofError('INVALID_PROOF', 'Recorded live summary differs from its pinned directory authority.'); // NEW
    } return selected; // NEW
} // NEW
