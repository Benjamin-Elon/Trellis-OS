/** Typed request sources preserve original garden evidence or an independently verified admitted identity. */ // NEW
import { canonical, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { evidenceSigner, verifyGardenEvidence } from './trellis-community-protocol.js'; // NEW
import { verifyCommunityIdentity } from './trellis-community-membership.js'; // NEW
export const independentRequestSource = source => source?.payload?.kind === 'community-membership-source'; // NEW
export function verifyRequestSource(source, anchor, communityId) { // NEW
    if (!independentRequestSource(source)) { const data = verifyGardenEvidence(source, anchor); if (data.binding?.communityId !== communityId) throw Error('Request source belongs to another community.'); return data; } // NEW
    const data = source.payload, binding = verifyCommunityIdentity(data.identityProof); // NEW
    if (data.communityId !== communityId || canonical(data.members) !== canonical([{ identityId: binding.identityId, devices: binding.devices }])) throw Error('Request devices differ from the signed identity proof.'); // NEW
    return data; // NEW
} // NEW
export function requestSourceSigner(source, record) { // NEW
    if (!independentRequestSource(source)) return evidenceSigner(source, record); // NEW
    const data = verifyRequestSource(source, null, record?.payload?.communityId), member = data.members.find(member => member.identityId === record?.payload?.actorIdentityId), device = member?.devices.find(device => device.deviceId === record.payload.authorDeviceId); // NEW
    return device && verifyRecord(record, device.publicKey) ? member : null; // NEW
} // NEW
