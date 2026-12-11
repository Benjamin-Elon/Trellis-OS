/** Export only the verified public succession frames needed by the field companion; never include a project replica. */ // NEW
import { readProjectAuthority } from './trellis-project-proof-authority.js'; // NEW
import { proofBudget } from './trellis-proof-store.js'; // NEW
export async function fieldAuthorityPin(evidence, anchor, repository) { // NEW
    const { authority } = await readProjectAuthority(evidence, anchor, { repository, maximumSteps: 128 }); // NEW
    return { version: 1, role: { publicKey: authority.coordinatorPublicKey, deviceId: authority.coordinatorDeviceId, epoch: authority.epoch, floor: authority.parent.sequence, boundaryHash: authority.parent.hash, retiredMembers: authority.retiredMembers } }; // NEW
} // NEW
export async function fieldAuthority(evidence, anchor, repository, pin = null) { // CHANGE
    const budget = proofBudget(), verified = await readProjectAuthority(evidence, anchor, { repository, budget, maximumSteps: 128, requiredEpochs: pin ? [pin.role.epoch] : [] }); // CHANGE
    const ancestry = [], descriptor = verified.ancestryRef && (await repository.readRecord(verified.ancestryRef, budget)).value; // NEW
    let ref = descriptor?.tipRef; // NEW
    const parent = pin && (verified.authority.epoch === pin.role.epoch ? verified.authority : verified.parents.find(parent => parent.parent.epoch === pin.role.epoch)); // NEW
    if (pin && (!parent || parent.coordinatorPublicKey !== pin.role.publicKey || parent.deviceId !== pin.role.deviceId || parent.parent.sequence < pin.role.floor || parent.parent.sequence === pin.role.floor && parent.parent.hash !== pin.role.boundaryHash)) throw Error('The field authority pin is not in the accepted project lineage.'); // NEW
    while (ref && (!pin || verified.authority.epoch !== pin.role.epoch)) { const frame = (await repository.readRecord(ref, budget)).value, authority = (await repository.readRecord(frame.authorityRef, budget)).value; ancestry.unshift({ authority, transition: frame.transition }); if (pin && authority.payload.parent.epoch === pin.role.epoch) break; ref = frame.previousRef; if (ancestry.length >= 256 && ref) throw Error('Field succession is pending a refreshed identity-authorized project pin.'); } // CHANGE
    return { version: 1, authority: verified.record, ancestry }; // NEW
} // NEW
