/** Signed, encrypted chat records. Coordinators validate headers and never need private message text. */ // NEW
import path from 'node:path'; // NEW
import { canonical, digest, safeId, verifyRecord, inspectDiagram, hasCanvasAccess } from './trellis-share-protocol.js'; // NEW
import { communityDevices } from './trellis-coordinator-policy.js'; // NEW
import { createExchangeArchive, verifyExchangeArchiveProof, changeExchangeArchiveProof } from './trellis-exchange-archive.js'; // NEW
import { LIMITS, textLimit } from './trellis-input-policy.js'; // NEW

export const MEMBER_EDIT_MS = 300000, MEMBER_PAGE_SIZE = 30; // NEW
export const MEMBER_EDIT_HEARTBEAT_MS = 5000, MEMBER_EDIT_LEASE_MS = 30000; // CHANGE
const sessionAction = action => ['begin-edit', 'renew-edit', 'end-edit'].includes(action); // CHANGE
/** Expired leases resume at their expiry, even before a maintenance record is written. */ // CHANGE
export const memberEditDeadline = message => message.editSession ? message.editSession.expiresAt + message.editSession.remainingMs : message.editUntil; // CHANGE
/** Reject unsupported or malformed chat checkpoint state before accepting portable authority. */ // NEW
export function validateMemberMessageState(state) { // NEW
    const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
    if (state?.memberMessagingProtocol !== undefined && (![1, 2, 3, 4].includes(state.memberMessagingProtocol) || !hash(state.memberMessagesRoot) || !Array.isArray(state.memberConversations) || state.memberConversations.some(id => !hash(id)) || new Set(state.memberConversations).size !== state.memberConversations.length)) reject('Invalid member messaging checkpoint.'); // CHANGE
    for (const [id, epoch] of [...Object.entries(state?.memberMessageMemberships || {}), ...Object.entries(state?.memberMessageDeviceMemberships || {})]) { safeId(id); if (!Number.isSafeInteger(epoch) || epoch < 0) reject('Invalid message membership epoch.'); }
} // NEW
export const memberProjectGroup = canvas => ({ kind: 'project', id: canvas.diagramId, anchor: canonical([canvas.shareId, canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey]) }); // NEW
const reject = message => { throw Object.assign(new Error(message), { code: 'MEMBER_MESSAGE_REJECTED' }); }; // NEW
export function memberGroupKey(group) { // NEW
    if (!group || !['project', 'community', 'offer-inquiry'].includes(group.kind) || typeof group.anchor !== 'string' || !group.anchor) reject('Invalid message group.'); // CHANGE
    safeId(group.id); return digest(canonical([group.kind, group.id, group.anchor]));
} // NEW
export function memberConversationId(group, participants = null) { // NEW
    if (participants !== null && (!Array.isArray(participants) || participants.length < 2 || participants.length > 128 || new Set(participants).size !== participants.length)) reject('Choose between two and 128 distinct participants.');
    participants?.forEach(safeId); return digest(canonical([memberGroupKey(group), participants === null ? 'shared' : [...participants].sort()]));
} // NEW
export function memberText(value) { // NEW
    if (typeof value !== 'string' || !value.trim()) reject('Enter a message.');
    textLimit(value, Math.min(LIMITS.text || 32768, 32768)); return value;
} // NEW
export const memberKeys = { conversation: id => 'conversation-' + id, message: id => 'message-' + digest(id), ordinal: (id, number) => 'ordinal-' + digest(canonical([id, number])), operation: id => 'operation-' + digest(id) }; // NEW
export const memberIntentHash = p => digest(canonical({ action: p.action, conversationId: p.conversationId, messageId: p.messageId, identityId: p.identityId, participants: p.participants, expectedVersion: p.expectedVersion ?? null, body: p.envelope?.payload?.body || null, ...(p.version === 2 ? { version: 2, sessionId: p.sessionId || null, windowId: p.windowId || null, authorDeviceId: p.authorDeviceId } : {}), ...(p.version === 4 ? { attachments: p.attachments } : {}), ...(p.version >= 3 ? { version: p.version, nameBody: p.nameEnvelope?.payload?.body || null, expectedNameVersion: p.expectedNameVersion ?? null } : {}) })); // CHANGE
/** Names are plain, bounded text inside the participants' encrypted envelope; empty clears a name. */ // NEW
export function memberConversationName(value) { // NEW
    if (typeof value !== 'string' || value.length > 120 || /[\u0000-\u001f\u007f]/.test(value)) reject('Use a conversation name of up to 120 characters on one line.'); // NEW
    return value.trim(); // NEW
} // NEW

/** Derive principals from accepted project/community state, including native approved device keys. */ // NEW
export function memberPrincipals(state, canvas, kind) { // NEW
    if (kind === 'community') {
        const directory = state.state || state, devices = communityDevices(directory);
        const people = new Map();
        for (const garden of directory.gardens) { const proof = directory.evidence.get(garden.anchor.shareId); if (proof?.payload?.binding?.communityId !== directory.community.id || proof.payload.binding.generation !== garden.bindingGeneration) continue; for (const person of proof.payload.members || []) { // CHANGE: detached or stale garden evidence cannot provide names or devices.
            if (!directory.members.has(person.identityId)) continue;
            const entry = people.get(person.identityId) || { id: person.identityId, name: person.name || person.identityId, membershipEpoch: directory.memberMessageMemberships?.[person.identityId] || 0, devices: [] }; // CHANGE
            for (const device of person.devices || []) if (devices.some(approved => approved.deviceId === device.deviceId && approved.publicKey === device.publicKey) && !entry.devices.some(approved => approved.deviceId === device.deviceId)) entry.devices.push({ ...device, membershipEpoch: directory.memberMessageDeviceMemberships?.[device.deviceId] || 0 }); // CHANGE
            people.set(entry.id, entry);
        } } // CHANGE
        for (const [id, member] of Object.entries(directory.explicitMembers || {})) if (directory.members.has(id)) { // NEW
            const entry = people.get(id) || { id, name: member.name || member.username || id, membershipEpoch: directory.memberMessageMemberships?.[id] || 0, devices: [] }; // NEW
            for (const device of member.devices) if (devices.some(approved => approved.deviceId === device.deviceId && approved.publicKey === device.publicKey) && !entry.devices.some(approved => approved.deviceId === device.deviceId)) entry.devices.push({ ...device, membershipEpoch: directory.memberMessageDeviceMemberships?.[device.deviceId] || 0 }); // NEW
            people.set(id, entry); // NEW
        } // NEW
        return [...people.values()]; // CHANGE
    }
    const document = inspectDiagram(state.xml);
    return (document.store.users || []).filter(user => !user.disabled && user.portableIdentityId && hasCanvasAccess(document, user.id)).map(user => ({ id: user.portableIdentityId, name: user.name || user.portableIdentityId, admin: !!user.admin, devices: canvas.members.filter(device => device.userId === user.id).map(device => ({ deviceId: device.deviceId, publicKey: device.publicKey, membershipEpoch: (canvas.retiredMembers || []).filter(retired => retired.deviceId === device.deviceId).length })) })); // CHANGE
} // NEW

/** Verify an immutable author intent against the currently accepted roster. */ // NEW
export function verifyMemberIntent(record, group, members) { // NEW
    const p = record?.payload;
    if (p?.kind !== 'member-message-intent' || ![1, 2, 3, 4].includes(p.version) || p.groupKey !== memberGroupKey(group) || !['send', 'edit', 'delete', ...(p.version === 2 ? ['begin-edit', 'renew-edit', 'end-edit'] : []), ...(p.version === 3 ? ['rename'] : [])].includes(p.action) || p.version === 3 && !['send', 'rename'].includes(p.action)) reject('Invalid message intent.'); // CHANGE
    if (p.version === 2 && (sessionAction(p.action) || p.action === 'edit')) { safeId(p.sessionId); safeId(p.windowId); if (!Number.isSafeInteger(p.expectedVersion) || p.expectedVersion < 1) reject('Invalid edit content version.'); } // CHANGE
    if (p.action === 'begin-edit' && p.sessionId !== p.operationId) reject('An edit session must use its unique begin operation ID.'); // CHANGE: an ended generation cannot be recreated by a different begin operation.
    for (const name of ['operationId', 'messageId', 'identityId', 'authorDeviceId', 'conversationId']) safeId(p[name]);
    const person = members.find(member => member.id === p.identityId), device = person?.devices.find(entry => entry.deviceId === p.authorDeviceId);
    if (!device || !verifyRecord(record, device.publicKey)) reject('Current member and approved device access are required.');
    if ((p.membershipEpoch || 0) !== (group.kind === 'community' ? person.membershipEpoch || 0 : device.membershipEpoch || 0) || group.kind === 'community' && (p.deviceMembershipEpoch || 0) !== (device.membershipEpoch || 0)) reject('Membership ended after this message was submitted.'); // NEW: old queued intents cannot revive after rejoining.
    if (p.conversationId !== memberConversationId(group, p.participants)) reject('The conversation audience changed.');
    if (group.kind === 'offer-inquiry' && (members.length !== 2 || !p.participants || p.participants.length !== 2 || // NEW
        !members.every(member => p.participants.includes(member.id)) || p.nameEnvelope || p.action === 'rename')) reject('The inquiry audience is fixed.');
    if (p.participants && (!p.participants.includes(person.id) || p.action === 'send' && p.newConversation && p.participants.some(id => !members.some(member => member.id === id)))) reject('Choose current members for a private conversation.');
    if (['send', 'edit'].includes(p.action) && (!p.envelope?.payload?.body?.data || p.envelope.payload.channelId !== 'member-chat-' + p.conversationId || !verifyRecord(p.envelope, device.publicKey))) reject('The encrypted message is invalid.'); // CHANGE
    const eligibleDevices = new Set(members.filter(member => !p.participants || p.participants.includes(member.id)).flatMap(member => member.devices.map(entry => entry.deviceId))); // NEW
    if (p.nameEnvelope || p.action === 'rename') { // NEW
        if (p.version < 3 || !p.participants || !['send', 'rename'].includes(p.action) || !p.nameEnvelope?.payload?.body?.data || p.nameEnvelope.payload.channelId !== 'member-name-' + p.conversationId || !verifyRecord(p.nameEnvelope, device.publicKey) || (p.nameEnvelope.payload.envelopes || []).some(wrap => !eligibleDevices.has(wrap.deviceId))) reject('Invalid private conversation name.'); // NEW // CHANGE
    } // NEW
    if (['send', 'edit'].includes(p.action) && (p.envelope.payload.envelopes || []).some(wrap => !eligibleDevices.has(wrap.deviceId))) reject('Message recipients changed. Reconnect before delivery.'); // CHANGE
    if (Buffer.byteLength(canonical(record)) > LIMITS.record) reject('The message exceeds its delivery limit.');
    return p;
} // NEW

/** Build the four deterministic heads once for preparation and verified replay. */ // NEW
function messageHeads(p, old, before, members, at) { // NEW
    if (p.action === 'rename') { // NEW
        const conversation = { ...before, name: { envelope: p.nameEnvelope, author: p.identityId, at, version: (before.name?.version || 0) + 1 } }; // NEW
        const outcome = { type: 'member-operation', id: p.operationId, author: p.identityId, conversationId: p.conversationId, messageId: p.messageId, acceptedAt: at, requestHash: memberIntentHash(p), envelope: p.nameEnvelope }; // NEW
        return [[memberKeys.conversation(p.conversationId), conversation], [memberKeys.operation(p.operationId), outcome]]; // NEW
    } // NEW
    if (sessionAction(p.action)) { // CHANGE: leases update archive state without creating content activity.
        const message = { ...old }, lease = old.editSession;
        if (p.action === 'begin-edit') message.editSession = { id: p.sessionId, deviceId: p.authorDeviceId, windowId: p.windowId, expectedVersion: old.version, membershipEpoch: p.membershipEpoch || 0, deviceMembershipEpoch: p.deviceMembershipEpoch || 0, remainingMs: memberEditDeadline(old) - at, expiresAt: at + MEMBER_EDIT_LEASE_MS }; // CHANGE
        else if (p.action === 'renew-edit') message.editSession = { ...lease, expiresAt: at + MEMBER_EDIT_LEASE_MS };
        else { message.editUntil = Math.min(at, lease.expiresAt) + lease.remainingMs; delete message.editSession; }
        const outcome = { type: 'member-operation', id: p.operationId, author: p.identityId, conversationId: p.conversationId, messageId: p.messageId, acceptedAt: at, requestHash: memberIntentHash(p), editSession: message.editSession || null, editUntil: message.editUntil, envelope: old.envelope }; // CHANGE: retain encrypted-head archive invariants for lease receipts.
        return [[memberKeys.conversation(p.conversationId), before], [memberKeys.message(p.messageId), message], [memberKeys.ordinal(p.conversationId, old.ordinal), message], [memberKeys.operation(p.operationId), outcome]];
    } // CHANGE
    const version = (before?.version || 0) + 1, ordinal = old?.ordinal || (before?.count || 0) + 1;
    const message = { type: 'member-message', ...(p.attachments ? { attachments: p.attachments } : {}), id: p.messageId, conversationId: p.conversationId, author: p.identityId, ordinal, version, acceptedAt: old?.acceptedAt ?? at, editUntil: p.version === 2 && p.action === 'edit' ? at + MEMBER_EDIT_MS : old ? memberEditDeadline(old) : at + MEMBER_EDIT_MS, deleted: p.action === 'delete', edited: p.action === 'edit' || !!old?.edited, envelope: p.action === 'delete' ? old?.envelope : p.envelope }; // CHANGE
    const incoming = { ...(before?.incoming || {}) };
    if (p.action !== 'delete') for (const member of members) if (member.id !== p.identityId && (!p.participants || p.participants.includes(member.id))) incoming[member.id] = version;
    const activity = { ...(before?.activity || {}) }; if (p.action !== 'delete') activity[p.identityId] = version; // NEW
    const recentChanges = [...(before?.recentChanges || []), { id: p.messageId, version }].slice(-MEMBER_PAGE_SIZE); // NEW
    const name = before?.name || (p.nameEnvelope ? { envelope: p.nameEnvelope, author: p.identityId, at, version: 1 } : null); // NEW
    const conversation = { type: 'member-conversation', id: p.conversationId, participants: p.participants, count: Math.max(before?.count || 0, ordinal), version, incoming, activity, recentChanges, at: at, envelope: message.envelope, ...(name ? { name } : {}) }; // CHANGE
    const outcome = { type: 'member-operation', id: p.operationId, author: p.identityId, conversationId: p.conversationId, messageId: p.messageId, acceptedAt: at, requestHash: memberIntentHash(p), envelope: message.envelope }; // CHANGE
    return [[memberKeys.conversation(p.conversationId), conversation], [memberKeys.message(p.messageId), message], [memberKeys.ordinal(p.conversationId, ordinal), message], [memberKeys.operation(p.operationId), outcome]];
} // NEW

/** Validate authorship and leases before writing heads and again when replaying accepted proofs. */ // CHANGE
function validateMessageChange(p, old, acceptedAt, protocol, before) { // CHANGE
    // Only a new send can introduce encrypted objects. Keys stay inside the participant envelope. // NEW
    if (p.version === 4) { // NEW
        const hashes = p.attachments; // NEW
        if (p.action !== 'send' || !Array.isArray(hashes) || ![2, 4, 6].includes(hashes.length) || // NEW
            new Set(hashes).size !== hashes.length || hashes.some(hash => typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash))) reject('Invalid message attachment addresses.'); // NEW
    } else if (p.attachments !== undefined && p.action !== 'edit') reject('Unexpected attachments.'); // NEW
    if (p.action === 'edit' && canonical(p.attachments ?? null) !== canonical(old?.attachments ?? null)) reject('Send replacement photos in another message.'); // NEW
    if (p.action === 'rename') { // NEW
        if (!before?.participants || !before.participants.includes(p.identityId) || p.expectedNameVersion !== (before.name?.version || 0)) reject('The conversation name changed. Refresh before renaming.'); // NEW
        return; // NEW
    } // NEW
    if (p.nameEnvelope && before) reject('Rename the existing conversation explicitly.'); // NEW
    if (old && (p.action === 'send' || old.conversationId !== p.conversationId || old.author !== p.identityId || old.deleted)) reject('Only the author can change an available message.'); // CHANGE
    if (!old && p.action !== 'send') reject('The original message is unavailable.'); // CHANGE
    if (p.action === 'begin-edit') { // CHANGE
        if (p.expectedVersion !== old.version || acceptedAt >= memberEditDeadline(old)) reject('The five-minute editing window expired or the message changed.'); // CHANGE
        if (old.editSession?.expiresAt > acceptedAt) reject('This message is being edited elsewhere.');
        if (old.editSession?.id === p.sessionId) reject('The editing session expired. Open a fresh editor.');
    } else if (sessionAction(p.action) || p.action === 'edit' && p.version === 2) { // CHANGE
        const lease = old.editSession;
        if (!lease || lease.id !== p.sessionId || lease.deviceId !== p.authorDeviceId || lease.windowId !== p.windowId || lease.expectedVersion !== old.version || p.expectedVersion !== old.version || lease.membershipEpoch !== (p.membershipEpoch || 0) || lease.deviceMembershipEpoch !== (p.deviceMembershipEpoch || 0)) reject('The editing session changed. Open a fresh editor.'); // CHANGE
        if (p.action !== 'end-edit' && acceptedAt >= lease.expiresAt) reject('The editing session expired. Open a fresh editor.'); // CHANGE
    } else if (p.action === 'edit' && (protocol >= 2 || acceptedAt >= old.editUntil || p.expectedVersion !== old.version)) reject('The five-minute editing window expired or the message changed.'); // CHANGE
} // CHANGE

/** Pure acceptance validation shared by live commits, checkpoint replay, and community proofs. */ // NEW
export function applyMemberMessageRecord(previous, messageRecord, group, members, acceptedAt = messageRecord?.at) { // NEW
    const r = messageRecord, p = verifyMemberIntent(r?.intent, group, members);
    if (!Number.isFinite(r.at) || !Number.isFinite(acceptedAt) || r.at > acceptedAt || r.version !== p.version || r.beforeRoot !== (previous.memberMessagesRoot || null) || !Array.isArray(r.changes) || r.changes.length !== (p.action === 'rename' ? 2 : 4)) reject('Invalid message acceptance position.'); // CHANGE
    const old = r.previousMessage, before = r.previousConversation;
    if (!before && p.participants?.some(id => !members.some(member => member.id === id))) reject('Choose current members for a private conversation.'); // NEW
    const originalRoot = r.beforeRoot;
    const prior = (key, head, proof) => { const address = verifyExchangeArchiveProof(originalRoot, key, proof); if (address !== (head ? digest(canonical(head)) : null)) reject('Message history changed. Refresh the conversation.'); };
    prior(memberKeys.conversation(p.conversationId), before, r.conversationProof);
    prior(memberKeys.message(p.messageId), old, r.messageProof);
    if (verifyExchangeArchiveProof(originalRoot, memberKeys.operation(p.operationId), r.operationProof)) reject('This operation was already accepted.');
    validateMessageChange(p, old, acceptedAt, previous.memberMessagingProtocol, before); // CHANGE
    const expected = messageHeads(p, old, before, members, r.at); // CHANGE
    let root = originalRoot;
    for (let index = 0; index < expected.length; index++) {
        const change = r.changes[index], [key, head] = expected[index], address = digest(canonical(head));
        if (change.key !== key || change.value !== address) reject('Invalid message index update.');
        root = changeExchangeArchiveProof(root, key, address, change.proof).root;
    }
    if (root !== r.afterRoot) reject('Invalid accepted message root.');
    return { ...previous, memberMessagingProtocol: Math.max(previous.memberMessagingProtocol || 1, p.version), memberMessagesRoot: root, memberConversations: [...new Set([...(previous.memberConversations || []), p.conversationId])] }; // CHANGE
} // NEW

/** Point-indexed encrypted storage: a foreground page never enumerates lifetime message files. */ // NEW
export function createMemberMessageArchive({ directory, writeImmutable }) { // NEW
    const archive = createExchangeArchive({ directory: path.join(directory, 'archive'), writeImmutable });
    // A newly accepted thread has no message root until its first signed send.
    async function lookup(root = null, key) { const found = await archive.lookup(root, key); return { ...found, head: found.value ? await archive.readHead(found.value) : null }; }
    async function prepare(previous, intent, group, members, at) {
        const p = verifyMemberIntent(intent, group, members), root = previous.memberMessagesRoot || null;
        const [conversation, message, operation] = await Promise.all([lookup(root, memberKeys.conversation(p.conversationId)), lookup(root, memberKeys.message(p.messageId)), lookup(root, memberKeys.operation(p.operationId))]);
        if (operation.head) { if (operation.head.requestHash !== memberIntentHash(p)) reject('Message operation ID was reused with different contents.'); return { duplicate: operation.head }; } // CHANGE
        const record = { version: p.version, at, intent, beforeRoot: root, previousConversation: conversation.head, previousMessage: message.head, conversationProof: conversation.proof, messageProof: message.proof, operationProof: operation.proof, changes: [] }; // CHANGE
        validateMessageChange(p, message.head, at, previous.memberMessagingProtocol, conversation.head); // CHANGE
        let currentRoot = root; // CHANGE
        for (const [key, value] of messageHeads(p, message.head, conversation.head, members, at)) { // CHANGE
            const address = await archive.storeHead(value), change = await archive.prepare(currentRoot, key, address);
            record.changes.push({ key, value: address, proof: change.proof }); currentRoot = change.afterRoot;
        }
        record.afterRoot = currentRoot; applyMemberMessageRecord(previous, record, group, members, at); return record;
    }
    async function page(root, conversationId, before, limit = MEMBER_PAGE_SIZE) {
        const { head } = await lookup(root, memberKeys.conversation(conversationId)); if (!head) return { head: null, messages: [], next: null };
        const end = before == null ? head.count : Number(before); if (!Number.isSafeInteger(end) || end < 0 || end > head.count) reject('Invalid conversation page.');
        const start = Math.max(1, end - Math.min(MEMBER_PAGE_SIZE, limit) + 1), messages = [];
        for (let number = start; number <= end; number++) { const item = await lookup(root, memberKeys.ordinal(conversationId, number)); if (!item.head) reject('Message history is still arriving.'); messages.push(item.head); }
        return { head, messages, next: start > 1 ? start - 1 : null };
    }
    return { lookup, prepare, page, assertRoot: archive.assertRoot };
} // NEW
