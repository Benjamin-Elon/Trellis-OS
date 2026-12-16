/** Two-party inquiry authority. No directory member, garden or agreement is created by these decisions. */ // NEW
import { canonical, digest, safeId, verifyRecord } from './trellis-share-protocol.js';
import { verifyCommunityIdentity } from './trellis-community-membership.js';
import { memberPrincipals } from './trellis-member-messages.js';
import path from 'node:path'; // NEW

const reject = message => { throw Error(message); };
const outcome = Object.freeze({ introduce: 'pending', accept: 'accepted', decline: 'declined', block: 'blocked' });
export const inquiryId = (communityId, offerId, requester, publisher) =>
    digest(canonical(['offer-inquiry', communityId, offerId, requester, publisher]));

/** Offers can be withdrawn, replaced or transferred. Never transfer a previous publisher's thread. */
export function inquiryOffer(state, offerId, publisher) {
    const preview = state.publications?.[digest(canonical([state.community.id, offerId]))];
    const source = state.exchangeListings?.[offerId];
    if (state.archived || !preview?.listed || preview.offerId !== offerId || preview.publisherIdentityId !== publisher ||
        !source || source.visible === false || (source.owner || source.operator) !== publisher || !state.members.has(publisher)) return null;
    return preview;
}

/** Bind an authenticated request to an approved transport key, including a phone's approved ECDH key. */
export function inquiryActor(proof, endpoint, previous) {
    const binding = verifyCommunityIdentity(proof, previous);
    const p = endpoint?.payload;
    const device = binding.devices.find(row => row.deviceId === p?.deviceId && row.publicKey === p.publicKey);
    if (!device || p.kind !== 'community-endpoint' || !verifyRecord(endpoint, device.publicKey)) reject('Unapproved inquiry device.');
    const source = binding.records.find(row => row.payload.device?.id === device.identityDeviceId)?.payload.device;
    if (device.mobile && (!source || canonical(source.fieldExchangeKey) !== canonical(p.exchangeKey))) reject('Inquiry encryption key changed.');
    return binding;
}

function publisherDevice(state, publisher, endpoint) {
    const p = endpoint?.payload;
    const person = memberPrincipals(state, null, 'community').find(row => row.id === publisher);
    if (!person?.devices.some(row => row.deviceId === p?.deviceId && row.publicKey === p.publicKey) ||
        p.kind !== 'community-endpoint' || !verifyRecord(endpoint, p.publicKey)) reject('Publisher device unavailable.');
}

/** The coordinator can verify scope and recipients. Only the two participants can read the introduction. */
function validateIntro(p, thread) {
    const body = p.introduction?.payload, author = p.endpoint.payload;
    const devices = [author.deviceId, p.publisherEndpoint.payload.deviceId].sort();
    if (devices[0] === devices[1] || !Number.isInteger(p.textLength) || p.textLength < 1 || p.textLength > 1000 ||
        body?.kind !== 'private-community-message' || body.channelId !== 'inquiry-' + thread + '-' + p.id ||
        !body.body?.data || !Array.isArray(body.envelopes) || canonical(body.envelopes.map(row => row.deviceId).sort()) !== canonical(devices) ||
        canonical(body.sender) !== canonical(p.endpoint) || !verifyRecord(p.introduction, author.publicKey)) reject('Invalid encrypted introduction.');
}

/** Apply at the current signed directory position. Concurrent submissions must pass this check again on replay. */
export function decideInquiry(state, anchor, record) {
    const p = record?.payload;
    if (!p || p.version !== 1 || p.kind !== 'offer-inquiry' || !Object.hasOwn(outcome, p.action) ||
        p.communityId !== state.community.id || p.anchor !== anchor || p.requester === p.publisher ||
        p.authorDeviceId !== p.endpoint?.payload?.deviceId || !verifyRecord(record, p.endpoint?.payload?.publicKey)) reject('Invalid signed inquiry.');
    for (const id of [p.id, p.requester, p.publisher, p.offerId]) safeId(id);
    const id = inquiryId(p.communityId, p.offerId, p.requester, p.publisher);
    const rows = state.offerInquiries || {}, old = rows[id], hash = digest(canonical(record));
    const receipt = old?.receipts?.find(row => row.id === p.id);
    if (receipt) {
        if (receipt.hash !== hash) reject('Inquiry operation ID was reused.');
        return { state, receipt, duplicate: true };
    }
    if (state.archived || old?.status === 'blocked') reject('Inquiry unavailable.');
    const offer = inquiryOffer(state, p.offerId, p.publisher);
    let next;
    if (p.action === 'introduce') {
        if (!offer || p.revision !== offer.revision) reject('This public offer changed or was withdrawn.');
        if (old && old.status !== 'declined') reject('An inquiry already exists for this offer.');
        if (Object.values(rows).some(row => row.publisher === p.publisher && row.requester === p.requester && row.status === 'blocked')) reject('Inquiry unavailable.');
        const binding = inquiryActor(p.identityProof, p.endpoint, old?.binding);
        if (binding.identityId !== p.requester) reject('Invalid requester identity.');
        publisherDevice(state, p.publisher, p.publisherEndpoint);
        validateIntro(p, id);
        next = { id, offerId: p.offerId, publisher: p.publisher, requester: p.requester, revision: offer.revision,
            requestId: p.id, binding, requesterEndpoint: p.endpoint, publisherEndpoint: p.publisherEndpoint, introduction: p.introduction };
        if (!endpointsCurrent(state, next)) reject('Inquiry device was removed.');
    } else {
        if (old?.status !== 'pending' || p.requestId !== old.requestId) reject('This inquiry is no longer pending.');
        publisherDevice(state, old.publisher, p.endpoint);
        if (canonical(p.endpoint) !== canonical(old.publisherEndpoint)) reject('Use the addressed publisher device.');
        if (p.action === 'accept' && (!offer || offer.revision !== old.revision)) reject('This public offer changed or was withdrawn.');
        if (p.action === 'accept' && !endpointsCurrent(state, old)) reject('Inquiry device was removed.');
        next = { ...old };
        if (p.action !== 'accept') delete next.introduction;
    }
    const accepted = { id: p.id, hash, thread: id, status: outcome[p.action] };
    next.status = accepted.status;
    next.receipts = [...(old?.receipts || []), accepted];
    return { state: { ...state, offerInquiryProtocol: 1, offerInquiries: { ...rows, [id]: next } }, receipt: accepted };
}

// Membership and inquiry access are independent, but a newer identity record
// can revoke an addressed device even after its owner leaves the community.
function endpointsCurrent(state, row) {
    return [[row.requester, row.requesterEndpoint], [row.publisher, row.publisherEndpoint]].every(([id, endpoint]) => {
        const approved = state.explicitMembers?.[id]?.devices;
        return !approved || approved.some(device => device.deviceId === endpoint.payload.deviceId && device.publicKey === endpoint.payload.publicKey);
    });
}

/** Do not include public identity histories or other people's requests in any participant response. */
export function inquiryInbox(state, actor, endpoint) {
    const result = [];
    if (state.archived) return result;
    for (const row of Object.values(state.offerInquiries || {})) {
        const requester = actor === row.requester, publisher = actor === row.publisher;
        if (!requester && !publisher) continue;
        if (canonical(endpoint) !== canonical(requester ? row.requesterEndpoint : row.publisherEndpoint)) continue;
        if (!endpointsCurrent(state, row)) continue;
        const { id, requestId, status, offerId, introduction } = row;
        const offer = inquiryOffer(state, offerId, row.publisher);
        result.push({ id, requestId, status, offerId, requester: row.requester, publisher: row.publisher,
            available: !!offer && offer.revision === row.revision, ...(introduction ? { introduction } : {}),
            ...(status === 'accepted' ? { endpoints: [row.requesterEndpoint, row.publisherEndpoint] } : {}) });
    }
    return result;
}

/** Independent roots prevent a participant from crossing into the shared community archive. */ // NEW
export function inquiryScope(state, anchor, thread, directory) {
    const row = state.offerInquiries?.[thread];
    if (!/^[a-f0-9]{64}$/.test(thread) || row?.status !== 'accepted' || row.id !== thread || state.archived) reject('Inquiry conversation unavailable.');
    const participants = [row.requester, row.publisher].sort();
    if (!endpointsCurrent(state, row)) reject('Inquiry device was removed.');
    const members = [row.requesterEndpoint, row.publisherEndpoint].map((endpoint, index) => {
        const { deviceId, publicKey } = endpoint.payload, id = index ? row.publisher : row.requester;
        return { id, devices: [{ deviceId, publicKey, endpoint }] };
    });
    return { group: { kind: 'offer-inquiry', id: thread, anchor }, members, participants,
        directory: path.join(directory, 'inquiries', thread), state: row.archive || {} };
}
