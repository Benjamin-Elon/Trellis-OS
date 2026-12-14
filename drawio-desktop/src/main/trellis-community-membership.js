/** Explicit membership augments garden evidence; community roles never confer project permissions. */ // NEW
import crypto from 'node:crypto'; // NEW
import { canonical, digest, safeId, verifyRecord } from './trellis-share-protocol.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-identity-protocol.js'; // NEW
const identity = globalThis.TrellisIdentityProtocol; // NEW
import '../../drawio/src/main/webapp/js/trellis-mobile-community.js'; // NEW
const get = (map, id) => map && Object.hasOwn(map, id) ? map[id] : null; // NEW
const without = (map, id) => Object.fromEntries(Object.entries(map || {}).filter(([key]) => key !== id)); // NEW
export const COMMUNITY_MEMBERSHIP_KINDS = Object.freeze(['member-policy', 'member-publication', 'member-invite', 'member-revoke-invite', 'member-request', 'member-approve', 'member-deny', 'member-remove', 'member-reinstate', 'member-leave', 'member-refresh']); // CHANGE

/** Use the exact portable identity reducer with native P-256 verification, including causal revocation rules. */ // NEW
export function verifyCommunityIdentity(proof, previous) { // NEW
    if (proof?.version !== 2 || !Array.isArray(proof.records) || !proof.records.length || proof.records.length > 4096) throw Error('Invalid community identity proof.'); // CHANGE
    for (const record of proof.records) { const event = record.payload; if (event?.publicAuthority !== 1 || identity.canonical(event) !== identity.canonical(identity.authorityPayload(record, event.privateEventHash)) || !/^[a-f0-9]{64}$/.test(event.privateEventHash || '') || event.kind === 'genesis' && canonical(event.credential) !== canonical({ public: true }) || event.kind !== 'genesis' && Object.hasOwn(event, 'credential') || event.device?.publicKey?.d || event.device?.fieldExchangeKey?.d || /PRIVATE KEY/.test(event.device?.sharingPublicKey || '')) throw Error('Only public device authority may enter a community proof.'); } // CHANGE
    safeId(proof.identityId); // NEW
    if (previous && (previous.identityId !== proof.identityId || previous.genesisHash !== proof.genesisHash)) throw Error('Community member identity anchor changed.'); // NEW
    const byId = new Map(); for (const record of [...(previous?.records || []), ...proof.records]) { const old = byId.get(record.payload.id); if (old && identity.canonical(old.payload) !== identity.canonical(record.payload)) throw Error('Conflicting public identity event.'); if (!old) byId.set(record.payload.id, record); } const records = [...byId.values()]; // CHANGE
    const state = identity.reduceEventsWithVerifier(records, proof.identityId, (record, publicKey) => { // NEW
        try { return crypto.verify('sha256', Buffer.from(identity.canonical(record.payload)), { key: crypto.createPublicKey({ key: publicKey, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(record.signature, 'base64')); } catch (_) { return false; } // NEW
    }); // NEW
    if (state.pending.length || digest(identity.canonical(state.genesis.payload)) !== proof.genesisHash) throw Error('Community identity history is incomplete or has a different anchor.'); // CHANGE
    const devices = state.devices.filter(device => device.sharingPublicKey).map(device => { // CHANGE: approved phone participants use the same transport signature format.
        safeId(device.syncthingId); if (crypto.createPublicKey(device.sharingPublicKey).asymmetricKeyType !== 'ed25519') throw Error('Invalid community device signing key.'); // NEW
        if (device.kind === 'android' && !device.fieldExchangeKey) throw Error('A phone community device requires its approved encryption key.'); // NEW
        return { deviceId: device.syncthingId, publicKey: device.sharingPublicKey, identityDeviceId: device.id, ...(device.kind === 'android' ? { mobile: true } : {}) }; // CHANGE
    }); // NEW
    if (!devices.length || new Set(devices.map(device => device.deviceId)).size !== devices.length) throw Error('Community identity has no distinct approved signing devices.'); // CHANGE
    const historical = state.records.map(record => record.payload.device).filter(device => device?.sharingPublicKey), attestations = [...new Map([...(previous?.attestations || []), ...(proof.attestations || [])].map(record => [digest(canonical(record)), record])).values()], attestedDevices = []; // NEW
    if (attestations.length > 512) throw Error('Identity authority binding capacity exceeded.'); // NEW
    for (const record of attestations) { const p = record.payload, device = historical.find(device => device.syncthingId === p?.authorDeviceId); if (p?.version !== 1 || p.kind !== 'identity-authority' || p.identityId !== proof.identityId || p.genesisHash !== proof.genesisHash || !device || !verifyRecord(record, device.sharingPublicKey)) throw Error('Identity transport authority binding is invalid.'); attestedDevices.push({ deviceId: device.syncthingId, publicKey: device.sharingPublicKey }); } // NEW
    return { identityId: proof.identityId, genesisHash: proof.genesisHash, records: state.records, devices, username: state.username, attestations, attestedDevices }; // CHANGE
} // NEW

export function communityAdmissionPolicy(value = {}) { // NEW
    const admission = value.admission || 'approval', inviters = value.inviters || 'administrators'; // NEW
    if (!['approval', 'request', 'invitation', 'open'].includes(admission) || !['administrators', 'members'].includes(inviters) || Object.keys(value).some(key => !['admission', 'inviters'].includes(key))) throw Error('Invalid community admission policy.'); // CHANGE
    return { admission, inviters }; // NEW
} // NEW
export function explicitCommunityDevice(state, identityId, deviceId) { // NEW
    if (!state.members.has(identityId)) return null; // NEW
    return get(state.explicitMembers, identityId)?.devices.find(device => device.deviceId === deviceId) || null; // NEW
} // NEW
export function effectiveCommunityMembers(state, derived) { // NEW
    const independent = Object.keys(state.explicitMembers || {}).filter(id => !state.explicitMembers[id].derivedOnly); // CHANGE: a transport refresh cannot convert garden access into permanent membership.
    return new Set([...derived, ...independent].filter(id => !get(state.communityBlocks, id) && !get(state.communityDepartures, id)));
} // NEW
/** A voluntary identity-device removal must leave a currently eligible human administrator. */ // NEW
export function assertCommunityDeviceRemoval(state, identityId, remainingDeviceIds, devices) { // NEW
    if (state.archived || !state.administrators.includes(identityId)) return; // NEW
    const remaining = new Set(remainingDeviceIds); // NEW
    if (!devices.some(device => !device.mobile && state.administrators.includes(device.userId) && (device.userId !== identityId || remaining.has(device.deviceId)))) throw Error('Appoint another community administrator before removing its last administrator computer.'); // CHANGE
} // NEW
/** A delivered request is pending until its original durable outcome exists; an ID alone never proves admission. */ // NEW
export function communityAdmissionResult(current, request, accepted, submission) { // NEW
    if (['rejected', 'conflict'].includes(submission?.outcome?.status)) return 'denied'; // NEW
    const pending = Array.isArray(current.pending) ? current.pending.length > 0 : !!current.pending; // CHANGE: verified reducer state contains an empty array.
    if (!accepted || pending || current.communityMemberRequests?.[request.payload.id]) return 'pending';
    const proof = request.payload.identityProof, member = current.explicitMembers?.[proof.identityId]; // NEW
    return !current.archived && current.members.has(proof.identityId) && member?.genesisHash === proof.genesisHash && member.devices.some(device => device.deviceId === request.payload.authorDeviceId) ? 'admitted' : 'denied'; // NEW
} // NEW

/** Validate every branch before returning new collections; rejected commands cannot partly mutate admission state. */ // NEW
export function applyCommunityMembership(state, record, { isAdmin, signedMember, coordinator, genesisHash }) { // NEW
    const p = record.payload, d = p.data || {}, policy = communityAdmissionPolicy(state.community.admissionPolicy); // NEW
    const acceptedAt = coordinator?.acceptedAt; if (!Number.isSafeInteger(acceptedAt)) throw Error('Membership acceptance requires an authoritative timestamp.'); // NEW
    const system = p.actorIdentityId === null && p.authorDeviceId === coordinator?.deviceId && verifyRecord(record, coordinator.publicKey); // NEW
    const next = { explicitMembers: state.explicitMembers || {}, communityBlocks: state.communityBlocks || {}, communityDepartures: state.communityDepartures || {}, communityInvitations: state.communityInvitations || {}, communityMemberRequests: state.communityMemberRequests || {}, ...(state.publications ? { publications: state.publications } : {}) }; // CHANGE // NEW
    if (p.kind === 'member-policy') { // NEW
        if (!isAdmin) throw Error('Community administrator access is required.'); // NEW
        return { ...next, community: { ...state.community, admissionPolicy: communityAdmissionPolicy(d.policy) } }; // NEW
    } // NEW
    if (p.kind === 'member-publication') { // NEW
        const source = d.offerId ? state.exchangeListings?.[d.offerId] : null;
        if (d.offerId ? !signedMember || !source || (source.owner || source.operator) !== p.actorIdentityId : !isAdmin) throw Error('Only the current community administrator or offer publisher can authorize a public preview.');
        const type = source ? ({ offer: 'seed', want: 'wanted', program: 'csa' })[source.type] : 'community';
        if (!type) throw Error('This Exchange listing does not support public previews.');
        const publicationId = source ? digest(canonical([state.community.id, source.id])) : state.community.id, previous = state.publications?.[publicationId]; // CHANGE: accepted proof selections use the existing safe identifier format.
        const entry = globalThis.TrellisMobileCommunity.publicEntry({ ...d.entry, id: publicationId, communityId: state.community.id, type, listed: d.listed === true, revision: (previous?.revision || 0) + 1, ...(source ? { offerId: source.id, publisherIdentityId: p.actorIdentityId } : { title: state.community.name, description: state.community.description, admission: policy.admission }) });
        return { ...next, publications: { ...(state.publications || {}), [publicationId]: entry } };
    } // NEW
    if (p.kind === 'member-invite') { // NEW
        if (!signedMember || !isAdmin && policy.inviters !== 'members') throw Error('You cannot issue community invitations.'); // NEW
        if (!Number.isSafeInteger(d.expiresAt) || !Number.isSafeInteger(d.issuedAt) || d.expiresAt <= acceptedAt || d.expiresAt > acceptedAt + 7 * 86400000 || !/^[a-f0-9]{64}$/.test(d.secretHash)) throw Error('Invalid community invitation.'); // NEW
        const invitations = Object.fromEntries(Object.entries(next.communityInvitations).filter(([, invite]) => invite.expiresAt > acceptedAt && !invite.revoked && !invite.consumedBy)); // NEW: accepted history retains terminal decisions; the live admission index cannot fill forever.
        if (Object.keys(invitations).length >= 512) throw Error('Community invitation capacity reached.'); // CHANGE
        const requests = Object.fromEntries(Object.entries(next.communityMemberRequests).filter(([, item]) => !item.request.payload.invitationId || Object.hasOwn(invitations, item.request.payload.invitationId))); // NEW
        return { ...next, communityMemberRequests: requests, communityInvitations: { ...invitations, [p.id]: { id: p.id, inviterIdentityId: p.actorIdentityId, expiresAt: d.expiresAt, secretHash: d.secretHash, revoked: false, consumedBy: null } } }; // CHANGE
    } // NEW
    if (p.kind === 'member-revoke-invite') { // NEW
        const invitation = get(next.communityInvitations, safeId(d.invitationId)); // NEW
        if (!invitation || !isAdmin && !(signedMember && invitation.inviterIdentityId === p.actorIdentityId)) throw Error('Invitation owner or administrator access is required.'); // NEW
        return { ...next, communityInvitations: { ...next.communityInvitations, [invitation.id]: { ...invitation, revoked: true } } }; // NEW
    } // NEW
    if (['member-remove', 'member-reinstate', 'member-leave'].includes(p.kind)) { // NEW
        const target = safeId(d.identityId); // NEW
        if (p.kind === 'member-leave' && system) { // NEW: a coordinator may relay only the current participant's signed departure.
            const r = d.request?.payload, device = explicitCommunityDevice(state, target, r?.authorDeviceId);
            if (!device?.mobile || r.version !== 1 || r.kind !== 'community-departure' || r.communityId !== state.community.id ||
                r.communityAnchor !== genesisHash || r.identityId !== target || r.membershipEpoch !== (state.memberMessageMemberships?.[target] || 0) ||
                !verifyRecord(d.request, device.publicKey)) throw Error('A signed departure from the current membership is required.');
            safeId(r.id);
        } else if (p.kind === 'member-leave' ? !signedMember || target !== p.actorIdentityId : !isAdmin) throw Error('Community membership authority is required.'); // CHANGE
        if (p.kind !== 'member-reinstate' && state.administrators.includes(target) && !state.administrators.some(id => id !== target && state.members.has(id))) throw Error('Appoint another community administrator before removing the last administrator.'); // NEW
        return p.kind === 'member-remove' ? { ...next, communityBlocks: { ...next.communityBlocks, [target]: true } } : p.kind === 'member-reinstate' ? { ...next, communityBlocks: without(next.communityBlocks, target), communityDepartures: without(next.communityDepartures, target) } : { ...next, communityDepartures: { ...next.communityDepartures, [target]: true } }; // NEW
    } // NEW
    if (p.kind === 'member-deny') { // NEW
        if (!isAdmin || !get(next.communityMemberRequests, d.requestId)) throw Error('An administrator and a pending membership request are required.'); // NEW
        return { ...next, communityMemberRequests: without(next.communityMemberRequests, d.requestId) }; // NEW
    } // NEW
    if (!['member-request', 'member-approve', 'member-refresh'].includes(p.kind)) throw Error('Unsupported community membership operation.'); // NEW
    const request = p.kind === 'member-approve' ? get(next.communityMemberRequests, d.requestId)?.request : d.request, r = request?.payload; // NEW
    if (r?.version !== 1 || r.kind !== 'community-member-request' || r.communityId !== state.community.id || r.communityAnchor !== genesisHash || typeof r.id !== 'string') throw Error('Invalid community membership request.'); // NEW
    safeId(r.id); // NEW
    const binding = verifyCommunityIdentity(r.identityProof, get(next.explicitMembers, r.identityProof?.identityId)), device = binding.devices.find(item => item.deviceId === r.authorDeviceId); // NEW
    const known = (state.memberDevices || []).filter(device => device.identityId === binding.identityId); // NEW
    if (!get(next.explicitMembers, binding.identityId) && known.length && !known.some(device => binding.attestedDevices.some(attested => attested.deviceId === device.deviceId && attested.publicKey === device.publicKey))) throw Error('The identity proof is not cross-signed by an existing approved project device.'); // NEW
    if (!device || !verifyRecord(request, device.publicKey)) throw Error('Membership request does not belong to an approved identity device.'); // NEW
    if (get(next.communityBlocks, binding.identityId)) throw Error('An administrator must reinstate this community member.'); // NEW
    if (p.kind === 'member-refresh') { // NEW
        const previous = get(next.explicitMembers, binding.identityId);
        const direct = p.actorIdentityId === binding.identityId && p.authorDeviceId === r.authorDeviceId && verifyRecord(record, device.publicKey);
        const relayed = system && r.purpose === 'device-refresh' && device.mobile && (previous || known.length); // NEW: only an approved phone can request a relay against a pinned member or cross-signed project device.
        if (!state.members.has(binding.identityId) || !direct && !relayed) throw Error('Only the admitted identity may refresh its devices.');
        const derivedOnly = previous?.derivedOnly || !previous && relayed;
        if (state.administrators.includes(binding.identityId) && !binding.devices.some(device => !device.mobile)) throw Error('Keep an approved administrator computer.'); // NEW
        return { ...next, explicitMembers: { ...next.explicitMembers, [binding.identityId]: { version: 2, ...binding, ...(derivedOnly ? { derivedOnly: true } : {}) } } };
    } // NEW
    if (r.purpose) throw Error('A device refresh cannot request community admission.'); // NEW
    if (p.kind === 'member-approve' ? !isAdmin : !system && !signedMember) throw Error('Current community admission authority is required.'); // NEW: an existing member may relay a signed outsider request but cannot bypass policy.
    let invitation; // NEW
    if (r.invitationId) { // NEW
        invitation = get(next.communityInvitations, r.invitationId); // NEW
        if (!invitation || invitation.revoked || invitation.expiresAt <= acceptedAt || invitation.secretHash !== digest(r.invitationSecret || '') || invitation.consumedBy && (invitation.consumedBy !== binding.identityId || invitation.consumedRequestId !== r.id || get(next.communityDepartures, binding.identityId)) || !state.members.has(invitation.inviterIdentityId) || policy.inviters === 'administrators' && !state.administrators.includes(invitation.inviterIdentityId)) throw Error('Community invitation is expired, revoked, consumed or no longer authorized.'); // CHANGE
    } else if (!['open', 'request'].includes(policy.admission)) throw Error('A valid community invitation is required.'); // CHANGE: listing opt-in does not weaken invitation-only communities.
    const approve = p.kind === 'member-approve' || policy.admission === 'open' || policy.admission === 'invitation' && !!invitation; // NEW
    if (!approve) { // NEW
        const previous = get(next.communityMemberRequests, r.id); if (previous && canonical(previous.request) !== canonical(request)) throw Error('Membership request identifier was reused.'); // NEW
        if (Object.keys(next.communityMemberRequests).length >= 512 && !get(next.communityMemberRequests, r.id)) throw Error('Community membership request capacity reached.'); // NEW
        return { ...next, communityMemberRequests: { ...next.communityMemberRequests, [r.id]: { request } } }; // NEW
    } // NEW
    return { ...next, explicitMembers: { ...next.explicitMembers, [binding.identityId]: { version: 2, ...binding } }, communityDepartures: without(next.communityDepartures, binding.identityId), communityMemberRequests: without(next.communityMemberRequests, r.id), ...(invitation ? { communityInvitations: { ...next.communityInvitations, [invitation.id]: { ...invitation, consumedBy: binding.identityId, consumedRequestId: r.id } } } : {}) }; // CHANGE
} // NEW
