/** A returned project device reply is bound to the requesting person's signed portable identity. */ // NEW
import { decodeBlock, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { verifyCommunityIdentity } from './trellis-community-membership.js'; // NEW
export function verifyInvitationRequester(record, exchangeId) { // NEW
    const data = record?.payload; // NEW
    if (data?.kind !== 'invitation-request' || data.version !== 1 || exchangeId && data.exchangeId !== exchangeId) throw Error('Invalid invitation request.'); // NEW
    const binding = verifyCommunityIdentity(data.identityProof), device = binding.devices.find(device => device.deviceId === data.authorDeviceId); // NEW
    if (!device || !verifyRecord(record, device.publicKey)) throw Error('Invitation request identity is not verified.'); // NEW
    if (data.reply) { const reply = decodeBlock('REPLY', data.reply); if (reply.deviceId !== device.deviceId || reply.publicKey !== device.publicKey) throw Error('Project approval reply belongs to a different identity device.'); } // NEW
    else { const member = data.membershipRequest?.payload; if (member?.identityProof?.identityId !== binding.identityId || member.identityProof.genesisHash !== binding.genesisHash || member.authorDeviceId !== device.deviceId || !verifyRecord(data.membershipRequest, device.publicKey)) throw Error('Community membership request belongs to another identity.'); } // NEW
    return { identityId: binding.identityId, genesisHash: binding.genesisHash, attestedDevices: binding.attestedDevices, name: binding.username, device: device.deviceId }; // CHANGE
} // NEW
