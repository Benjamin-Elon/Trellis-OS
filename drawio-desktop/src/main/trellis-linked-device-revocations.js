/** Identity device removal uses the existing garden membership owner, never a separate device journal. */ // NEW
import crypto from 'node:crypto'; // NEW
import { safeId, hasCanvasAccess } from './trellis-share-protocol.js'; // NEW
const requireThat = (condition, message) => { if (!condition) throw new Error(message); }; // NEW

/** Only accepted identity events are projected; credentials, vaults and the personal event history are never relayed. */ // NEW
export function linkedIdentityRevocations(identity) { // NEW
    const removed = new Set(identity.revoked), devices = new Map(identity.records.filter(record => ['genesis', 'add-device'].includes(record.payload.kind)).map(record => [record.payload.device.id, record.payload.device])); // NEW
    const targets = new Map(); // NEW
    for (const record of identity.records) { // NEW
        const value = record.payload, device = devices.get(value.deviceId); // NEW
        if (value.kind !== 'remove-device' || !removed.has(value.deviceId) || !device?.syncthingId || !device.sharingPublicKey) continue; // NEW
        const row = { deviceId: device.syncthingId, publicKey: device.sharingPublicKey, revocationId: value.id }, previous = targets.get(row.deviceId); // NEW
        if (!previous || row.revocationId < previous.revocationId) targets.set(row.deviceId, row); // NEW
    } // NEW
    return [...targets.values()].sort((left, right) => left.deviceId < right.deviceId ? -1 : 1); // NEW
} // NEW

/** A source remembers removal even if it overtakes enrollment; old TLS identities cannot regain access under another key. */ // NEW
export function linkedDeviceRevoked(canvas, deviceId, userId, identityId) { // NEW
    return !!identityId && (canvas.retiredMembers || []).some(member => member.deviceId === deviceId && member.userId === userId && member.identityRevocation?.identityId === identityId); // NEW
} // NEW

/** An approved current device may retire only its own linked account's credentials, without borrowing administrator powers. */ // NEW
export function linkedDeviceRetirement(canvas, parsed, request, at) { // NEW
    const author = canvas.members.find(member => member.deviceId === request.deviceId && member.userId === request.actorUserId), user = parsed.store.users?.find(user => user.id === request.actorUserId && user.portableIdentityId === request.identityId && !user.disabled); // NEW
    requireThat(author && user && hasCanvasAccess(parsed, user.id, at), 'Retiring linked devices requires this account\'s current approved garden device.'); // NEW
    safeId(request.identityId); // NEW
    requireThat(Array.isArray(request.revocations) && request.revocations.length > 0 && request.revocations.length <= 128 && new Set(request.revocations.map(row => row?.deviceId)).size === request.revocations.length, 'Retire a bounded set of distinct linked devices.'); // NEW
    const revocations = request.revocations.map(row => { // NEW
        requireThat(row && Object.keys(row).every(key => ['deviceId', 'publicKey', 'revocationId'].includes(key)), 'Only public revoked-device references belong in membership maintenance.'); // NEW
        safeId(row.deviceId); safeId(row.revocationId); crypto.createPublicKey(row.publicKey); // NEW
        const existing = canvas.members.find(member => member.deviceId === row.deviceId); // NEW
        requireThat(!existing || existing.userId === user.id && existing.publicKey === row.publicKey, 'A linked-device revocation cannot remove or rebind another account\'s device.'); // NEW
        if (row.deviceId === canvas.coordinatorDeviceId) throw Object.assign(new Error('Hand off coordination before retiring its linked device.'), { code: 'COORDINATOR_HANDOFF_REQUIRED' }); // NEW
        return { ...structuredClone(row), userId: user.id, identityId: user.portableIdentityId }; // NEW
    }); // NEW
    const removed = new Set(revocations.map(row => row.deviceId)); // NEW
    return { members: canvas.members.filter(member => !removed.has(member.deviceId)), revocations }; // NEW
} // NEW

/** Keep accepted source cutoffs and permanent linked-device fences in the existing signed membership record. */ // NEW
export function retireLinkedMembers(retiredMembers, revocations, position, at) { // NEW
    const result = structuredClone(retiredMembers); // NEW
    for (const row of revocations || []) { // NEW
        if (linkedDeviceRevoked({ retiredMembers: result }, row.deviceId, row.userId, row.identityId)) continue; // NEW
        result.push({ deviceId: row.deviceId, userId: row.userId, publicKey: row.publicKey, epoch: position.epoch, acceptedThrough: position.sequence, retiredAt: at, identityRevocation: { identityId: row.identityId, revocationId: row.revocationId } }); // NEW
    } // NEW
    return result; // NEW
} // NEW
