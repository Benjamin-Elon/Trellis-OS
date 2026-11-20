/** Encrypted member intake is accepted by the existing garden transaction owner, without publishing private proposal terms. */ // NEW
import { canonical, digest, safeId, inspectDiagram, hasCanvasAccess, verifyRecord, SYNC_PROTOCOL } from './trellis-share-protocol.js'; // NEW
import { permissions, permissionSnapshot } from './trellis-permission-policy.js'; // NEW
import crypto from 'node:crypto'; // NEW
import { LIMITS } from './trellis-input-policy.js'; // NEW
const requireThat = (condition, message) => { if (!condition) throw new Error(message); }; // NEW
const fields = ['agreementId', 'garden', 'intentHash', 'envelope']; // NEW

/** A completed intake leaves only its exact receipt and the accepted encrypted agreement. */ // CHANGE
export function completeExchangeSubmission(previous, proposal, canvas) { // CHANGE
    requireThat(proposal.deviceId === canvas.coordinatorDeviceId && proposal.userId === 'coordination', 'Only the current coordinator can complete private intake.'); // CHANGE
    const deliveryId = safeId(proposal.deliveryId), submission = previous.exchangeSubmissions?.[deliveryId]; // CHANGE
    const registration = submission && previous.exchangeRecords?.['channel-' + digest(submission.agreementId)]; // CHANGE
    requireThat(submission && registration?.route?.agreementId === submission.agreementId && previous.exchangeRecords?.[submission.agreementId]?.type === 'trade', 'The accepted agreement and channel are required to complete private intake.'); // CHANGE
    const exchangeSubmissions = { ...previous.exchangeSubmissions }; delete exchangeSubmissions[deliveryId]; // CHANGE
    return { ...previous, exchangeSubmissions }; // CHANGE
} // CHANGE

/** A local withdrawal can win only before the serialized origin creates the agreement. */ // CHANGE
export function withdrawExchangeSubmission(previous, proposal, principal) { // CHANGE
    const withdrawal = proposal.workspace.withdrawal; // CHANGE
    requireThat(withdrawal && Object.keys(withdrawal).length === 1, 'Choose the exact pending seed request.'); // CHANGE
    const deliveryId = safeId(withdrawal.deliveryId), pending = previous.exchangeSubmissions?.[deliveryId]; // CHANGE
    requireThat(pending && pending.principalIdentityId === principal.scope.ownerIdentityId && pending.principalUserId === principal.user.id, 'Only the receiving owner may withdraw its locally accepted request.'); // CHANGE
    requireThat(!previous.exchangeRecords?.[pending.agreementId], 'This request has started private delivery. Resolve its delivery and cancel the agreement.'); // CHANGE
    const exchangeSubmissions = { ...previous.exchangeSubmissions }; delete exchangeSubmissions[deliveryId]; // CHANGE
    return { ...previous, seedRequestWithdrawalProtocol: 1, exchangeSubmissions }; // CHANGE
} // CHANGE

/** Validate opaque wire data separately from present authority, so checkpoints retain already accepted submissions after revocation. */ // NEW
export function validateExchangeSubmissionWire(submission, shareId) { // NEW
    safeId(submission?.agreementId); requireThat(/^[a-f0-9]{64}$/.test(submission.intentHash), 'Invalid private intent digest.'); // NEW
    const envelope = submission.envelope, p = envelope?.payload, sender = p?.sender?.payload; // NEW
    requireThat(p?.schema === SYNC_PROTOCOL.community && p.kind === 'private-community-message' && p.channelId === 'exchange-submission-' + shareId && Object.keys(p).every(key => ['schema', 'kind', 'id', 'channelId', 'sender', 'envelopes', 'body'].includes(key)) && sender?.schema === SYNC_PROTOCOL.community && sender.kind === 'community-endpoint' && Object.keys(sender).every(key => ['schema', 'kind', 'deviceId', 'publicKey', 'exchangeKey'].includes(key)) && verifyRecord(p.sender, sender.publicKey) && verifyRecord(envelope, sender.publicKey), 'Invalid signed encrypted proposal envelope.'); // NEW
    safeId(p.id); safeId(sender.deviceId); // NEW
    const exchangeKey = key => { try { return key?.kty === 'EC' && key.crv === 'P-256' && Object.keys(key).every(field => ['kty', 'crv', 'x', 'y', 'ext', 'key_ops'].includes(field)) && crypto.createPublicKey({ key, format: 'jwk' }).asymmetricKeyDetails?.namedCurve === 'prime256v1'; } catch (_) { return false; } }; // NEW
    const encrypted = value => value && Object.keys(value).every(key => ['iv', 'data'].includes(key)) && typeof value.iv === 'string' && Buffer.from(value.iv, 'base64').length === 12 && Buffer.from(value.iv, 'base64').toString('base64') === value.iv && typeof value.data === 'string' && value.data.length <= Math.ceil(LIMITS.metadata * 4 / 3) + 24 && Buffer.from(value.data, 'base64').length >= 16 && Buffer.from(value.data, 'base64').toString('base64') === value.data; // NEW
    requireThat(exchangeKey(sender.exchangeKey) && encrypted(p.body) && Array.isArray(p.envelopes) && p.envelopes.length > 0 && p.envelopes.length <= 512 && new Set(p.envelopes.map(row => row.deviceId)).size === p.envelopes.length, 'Invalid encrypted proposal body or recipients.'); // NEW
    for (const row of p.envelopes) { safeId(row.deviceId); requireThat(Object.keys(row).every(key => ['deviceId', 'exchangeKey', 'envelope'].includes(key)) && exchangeKey(row.exchangeKey) && encrypted(row.envelope), 'Invalid encrypted proposal recipient.'); } // NEW
    return sender; // NEW
} // NEW

/** Bounded-tail verification may use a retired signer only within its already accepted cutoff. */ // NEW
function approvedAuthor(previous, proposal, canvas) { // NEW
    return canvas.members.find(member => member.deviceId === proposal.deviceId && member.userId === proposal.userId) || canvas.retiredMembers?.find(member => member.deviceId === proposal.deviceId && member.userId === proposal.userId && member.epoch === previous.epoch && member.acceptedThrough >= previous.sequence + 1); // NEW
} // NEW

/** The member signs ciphertext and logical intent hash; the coordinator derives identity and current garden permissions. */ // NEW
export function applyExchangeSubmission(previous, proposal, canvas) { // NEW
    const submission = proposal.submission; safeId(submission?.agreementId); // NEW
    requireThat(submission && Object.keys(submission).every(key => fields.includes(key)) && /^[a-f0-9]{64}$/.test(submission.intentHash), 'Invalid encrypted Exchange submission.'); // NEW
    const garden = submission.garden; // NEW
    requireThat(garden?.diagramId === canvas.diagramId && Object.keys(garden).every(key => ['diagramId', 'pageId', 'gardenId'].includes(key)) && typeof garden.gardenId === 'string' && garden.gardenId.length > 0 && garden.gardenId.length <= 1024 && typeof (garden.pageId || '') === 'string' && (garden.pageId || '').length <= 1024, 'Choose the exact proposing garden.'); // NEW
    const parsed = inspectDiagram(previous.xml), policy = permissionSnapshot(parsed), user = parsed.store.users?.find(user => user.id === proposal.userId && user.portableIdentityId && !user.disabled), author = approvedAuthor(previous, proposal, canvas); // NEW
    requireThat(user && author && hasCanvasAccess(parsed, user.id, proposal.at) && permissions.authorize(policy, user.id, 'manage_seed_exchange', canonical([garden.pageId || '', garden.gardenId]), proposal.at).allowed, 'Current seed-trading authority and an approved proposing device are required.'); // NEW
    const sender = validateExchangeSubmissionWire(submission, canvas.shareId); // NEW
    requireThat(sender.deviceId === proposal.deviceId && sender.publicKey === author.publicKey, 'The encrypted submission does not belong to its original approved author.'); // NEW
    requireThat(submission.envelope.payload.envelopes.some(row => row.deviceId === canvas.coordinatorDeviceId), 'Deliver the private proposal to the selected garden coordinator.'); // NEW
    const submissions = { ...(previous.exchangeSubmissions || {}) }; // CHANGE
    requireThat(!Object.hasOwn(submissions, proposal.id), 'Private intake already has an accepted identity.'); // NEW
    requireThat(Object.values(submissions).filter(row => row.deviceId === proposal.deviceId).length < 100, 'Complete or withdraw earlier private proposals before sending more.'); // NEW
    submissions[proposal.id] = { ...structuredClone(submission), deliveryId: proposal.id, principalUserId: user.id, principalIdentityId: user.portableIdentityId, deviceId: proposal.deviceId, acceptedPosition: { epoch: previous.epoch, sequence: previous.sequence + 1 } }; // NEW
    return { ...previous, exchangeSubmissionProtocol: 1, exchangeSubmissions: submissions }; // NEW
} // NEW
