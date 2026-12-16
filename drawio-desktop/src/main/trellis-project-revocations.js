/** A removed device cannot receive a final membership file through its closed project folder.
 * Send only a signed denial over a private, one-way metadata channel for this device pair.
 * No roster, project data or location is shared. This channel can never grant access.
 */
import path from 'node:path';
import { canonical, digest, signRecord, verifyRecord } from './trellis-share-protocol.js';
import { readJson } from './trellis-input-policy.js';
import { writeAtomic } from './trellis-file-persistence.js';

function scope(canvas, target) {
    return { kind:'project-revocation-v1', shareId:canvas.shareId, diagramId:canvas.diagramId,
        coordinator:canvas.coordinatorDeviceId, epoch:canvas.coordinatorEpoch || null, target };
}

export function signRevocation(canvas, target, version, privateKey) {
    return signRecord({...scope(canvas,target),version},privateKey);
}

export function confirmsRevocation(canvas, target, record) {
    const version=record?.payload?.version;
    if (!Number.isSafeInteger(version) || version <= Math.max(canvas.membershipVersion || 0,canvas.joinMembershipVersion || 0) ||
        canvas.pending || canvas.backupOnly || canvas.departureRequestId || canvas.coordinatorDeviceId===target) return false;
    try {
        return canonical(record.payload)===canonical({...scope(canvas,target),version}) &&
            verifyRecord(record,canvas.coordinatorPublicKey);
    } catch { return false; }
}

export function createRevocationDelivery({profile,channels,localDevice}) {
    async function channel(sender,target,shareId) {
        const id=digest(canonical(['project-revocation-v1',sender,target]));
        const directory=path.join(profile,'revocations',id);
        const outgoing=sender===localDevice();
        const result=await channels.configure({kind:'revocation',id,directory,
            devices:[outgoing ? target : sender],outgoing});
        return {file:path.join(directory,digest(shareId)+'.json'),queued:result.queued};
    }
    return {
        async send(record) {
            const {coordinator,target,shareId}=record.payload;
            if (coordinator!==localDevice()) throw Error('Invalid revocation sender.');
            const {file,queued}=await channel(coordinator,target,shareId);
            await writeAtomic(file,JSON.stringify(record));
            if (queued) await channels.configureAll();
        },
        async received(canvas) {
            const target=localDevice();
            if (!target || canvas.coordinatorDeviceId===target || canvas.pending || canvas.backupOnly ||
                !canvas.members?.some(member=>member.deviceId===target)) return false;
            const {file}=await channel(canvas.coordinatorDeviceId,target,canvas.shareId);
            const record=await readJson(file,8192).catch(error=>{
                if (error.code!=='ENOENT') throw error;
                return null;
            });
            return confirmsRevocation(canvas,target,record);
        }
    };
}
