import { canonical } from './trellis-share-protocol.js'; // NEW
import { verifyCommunityIdentity } from './trellis-community-membership.js'; // NEW
import { verifiedCommunityView } from './trellis-community-proof-reader.js'; // NEW
/** Domain decisions request explicit authenticated facts; an omitted fact is never an empty directory. */ // NEW
import { verifyCommunityAuthority } from './trellis-community-current-state.js'; // NEW
import { proofError } from './trellis-proof-store.js'; // NEW

export function communityFactsFromSelected(view, entry) { return facts({ selected: verifiedCommunityView(view, entry) }); } // NEW: serialized input cannot impersonate a verified native view.
export function communityProofFacts(proof, entry) { return facts(verifyCommunityAuthority(proof, entry)); } // CHANGE
function facts(verified) { // NEW
    const selected = verified.selected, state = verified.state; // NEW
    const metadata = selected ? selected.snapshot.payload.state.metadata : state; // NEW
    const get = (field, key) => selected ? selected.has(field, key) ? selected.require(field, key) : null : field === 'evidence' ? state.evidence.get(key) || null : state[field]?.[key] || null; // NEW
    return Object.freeze({ // NEW
        verified, metadata, // NEW
        member: id => selected ? selected.has('members', id) : state.members.has(id), // NEW
        device: id => { // NEW
            if (!selected) throw proofError('SYNC_CONTRACT_UNSUPPORTED', 'Indexed community device facts are required.'); // NEW
            const device = get('transportDevices', id); if (!device) return null; // NEW
            if (device.witness?.membershipIdentityId) { // NEW
                const membership = get('explicitMembers', device.witness.membershipIdentityId), binding = membership && verifyCommunityIdentity(membership); // NEW
                if (!binding || binding.identityId !== device.identityId || !binding.devices.some(memberDevice => memberDevice.deviceId === id && memberDevice.publicKey === device.publicKey)) throw proofError('PROOF_CONTRADICTION', 'Device routing contradicts its explicit identity membership.'); // NEW
                return device; // NEW
            } // NEW
            const anchor = device.witness?.anchor, source = get('evidence', anchor?.shareId), admitted = get('gardens', anchor?.diagramId), detached = get('detachments', anchor?.diagramId); // NEW
            const garden = admitted || detached, member = source?.payload?.members.find(row => row.identityId === device.identityId); // NEW
            if (!garden || canonical(garden.anchor) !== canonical(anchor) || source.payload.deleted || !member?.devices.some(row => row.deviceId === id && row.publicKey === device.publicKey)) throw proofError('PROOF_CONTRADICTION', 'Device routing contradicts its retained source evidence.'); // NEW
            return device; // NEW
        }, // NEW
        garden: (shareId, diagramId) => selected ? selected.garden(shareId, diagramId) : state.gardens.find(row => row.anchor.shareId === shareId && (!diagramId || row.anchor.diagramId === diagramId)) || null, // NEW
        gardenDiagram: diagramId => selected ? get('gardens', diagramId) : state.gardens.find(row => row.anchor.diagramId === diagramId) || null, // NEW
        evidence: shareId => { const evidence = get('evidence', shareId); if (!evidence) throw proofError('PROOF_ABSENT', 'The selected source garden evidence is absent.'); return evidence; }, // NEW
        listing: id => get('exchangeListings', id), // NEW
        reference: id => get('exchangeReferences', id) // NEW
    }); // NEW
} // NEW
