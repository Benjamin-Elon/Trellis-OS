/** Real encrypted records exercise acceptance, authorization, bounded paging, and immutable retries. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import { signRecord } from '../src/main/trellis-share-protocol.js'; // NEW
import { createCommunityTransport } from '../src/main/trellis-community-transport.js'; // NEW
import { writeAtomic, writeImmutable } from '../src/main/trellis-syncthing-service.js'; // NEW
import { createMemberMessageArchive, memberConversationId, memberGroupKey, applyMemberMessageRecord, verifyMemberIntent, memberEditDeadline, validateMemberMessageState, MEMBER_EDIT_MS, MEMBER_EDIT_LEASE_MS } from '../src/main/trellis-member-messages.js'; // CHANGE

async function fixture(t) { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-member-messages-'));
    t.after(() => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-member-messages-')); return fs.rm(root, { recursive: true, force: true }); });
    const users = [];
    for (const id of ['alice', 'bob', 'admin']) {
        const pair = crypto.generateKeyPairSync('ed25519'), keys = { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey };
        const transport = createCommunityTransport({ profile: path.join(root, id), userDataPath: root, deviceId: () => id, keys: () => keys, initialize: async () => {}, writeAtomic, writeImmutable });
        users.push({ id, name: id, devices: [{ deviceId: id, publicKey: keys.publicKey }], keys, transport, endpoint: await transport.endpoint() });
    }
    const group = { kind: 'project', id: 'garden', anchor: 'pinned-genesis' }, participants = ['alice', 'bob'], conversationId = memberConversationId(group, participants);
    const archive = createMemberMessageArchive({ directory: path.join(root, 'messages'), writeImmutable }); let state = {}, now = 10000;
    async function intent(action, messageId, text, author = users[0], extra = {}) {
        const envelope = ['send', 'edit'].includes(action) ? await author.transport.seal({ text }, users.slice(0, 2).map(user => user.endpoint), 'member-chat-' + conversationId) : undefined; // CHANGE
        return signRecord({ kind: 'member-message-intent', version: 1, operationId: action === 'begin-edit' ? extra.sessionId : crypto.randomUUID(), groupKey: memberGroupKey(group), conversationId, participants, identityId: author.id, authorDeviceId: author.id, action, messageId, ...(envelope ? { envelope } : {}), ...extra }, author.keys.privateKey);
    }
    async function accept(record) { const prepared = await archive.prepare(state, record, group, users, now); if (!prepared.duplicate) state = applyMemberMessageRecord(state, prepared, group, users, now); return prepared; }
    return { users, group, participants, conversationId, archive, intent, accept, state: () => state, time: value => { now = value; } };
} // NEW

/** Lease-only records must preserve content activity and remain deterministic across replay. */ // CHANGE
test('version two pauses, renews, releases, and resets only after an accepted edit', async t => {
    const f = await fixture(t); await f.accept(await f.intent('send', 'leased', 'Original'));
    const original = (await f.archive.page(f.state().memberMessagesRoot, f.conversationId)).messages[0];
    const fields = { version: 2, sessionId: 'lease-one', windowId: 'window-one', expectedVersion: original.version };
    f.time(20000); const start = await f.intent('begin-edit', 'leased', undefined, f.users[0], fields); await f.accept(start);
    const paused = await f.archive.page(f.state().memberMessagesRoot, f.conversationId), conversation = paused.head;
    assert.equal(paused.messages[0].editSession.remainingMs, original.editUntil - 20000);
    assert.equal(paused.messages[0].version, original.version); assert.equal(conversation.version, original.version); assert.equal(conversation.at, 10000);
    assert.equal(f.state().memberMessagingProtocol, 2); validateMemberMessageState(f.state());
    f.time(40000); await f.accept(await f.intent('renew-edit', 'leased', undefined, f.users[0], fields));
    const renewed = await f.archive.page(f.state().memberMessagesRoot, f.conversationId);
    assert.deepEqual(renewed.head, conversation); assert.equal(renewed.messages[0].editSession.expiresAt, 40000 + MEMBER_EDIT_LEASE_MS);
    f.time(50000); await f.accept(await f.intent('end-edit', 'leased', undefined, f.users[0], fields));
    const resumed = (await f.archive.page(f.state().memberMessagesRoot, f.conversationId)).messages[0];
    assert.equal(resumed.editUntil, 50000 + original.editUntil - 20000); assert.equal(resumed.editSession, undefined);
    f.time(60000); const next = { ...fields, sessionId: 'lease-two' }; await f.accept(await f.intent('begin-edit', 'leased', undefined, f.users[0], next));
    f.time(65000); const save = await f.intent('edit', 'leased', 'Corrected', f.users[0], next); await f.accept(save);
    const saved = (await f.archive.page(f.state().memberMessagesRoot, f.conversationId)).messages[0];
    assert.equal(saved.editUntil, 65000 + MEMBER_EDIT_MS); assert.equal(saved.acceptedAt, original.acceptedAt); assert.equal(saved.editSession, undefined);
    f.time(66000); assert.ok((await f.accept(save)).duplicate); assert.equal((await f.archive.page(f.state().memberMessagesRoot, f.conversationId)).messages[0].editUntil, saved.editUntil);
    await assert.rejects(f.accept(await f.intent('edit', 'leased', 'Bypass session', f.users[0], { expectedVersion: saved.version })), /editing window/);
}); // CHANGE

test('leases exclude other windows and devices, expire exactly, and cannot be revived', async t => {
    const f = await fixture(t); await f.accept(await f.intent('send', 'leased', 'Original'));
    const fields = { version: 2, sessionId: 'lease-one', windowId: 'window-one', expectedVersion: 1 };
    f.time(20000); await f.accept(await f.intent('begin-edit', 'leased', undefined, f.users[0], fields));
    f.time(21000);
    await assert.rejects(f.accept(await f.intent('begin-edit', 'leased', undefined, f.users[0], { ...fields, sessionId: 'other', windowId: 'window-two' })), /elsewhere/);
    await assert.rejects(f.accept(await f.intent('renew-edit', 'leased', undefined, f.users[0], { ...fields, windowId: 'window-two' })), /session changed/);
    await assert.rejects(f.accept(await f.intent('begin-edit', 'leased', undefined, f.users[1], { ...fields, sessionId: 'other' })), /author/);
    const paired = { ...f.users[0], devices: f.users[0].devices }; paired.devices.push({ deviceId: 'alice-phone', publicKey: f.users[1].keys.publicKey });
    const foreign = await f.intent('renew-edit', 'leased', undefined, f.users[1], { ...fields, identityId: 'alice', authorDeviceId: 'alice-phone' });
    await assert.rejects(f.accept(foreign), /session changed/);
    f.time(50000);
    await assert.rejects(f.accept(await f.intent('renew-edit', 'leased', undefined, f.users[0], fields)), /session expired/);
    await assert.rejects(f.accept(await f.intent('edit', 'leased', 'Too late', f.users[0], fields)), /session expired/);
    const expired = (await f.archive.page(f.state().memberMessagesRoot, f.conversationId)).messages[0];
    assert.equal(memberEditDeadline(expired), 50000 + 290000);
    await assert.rejects(f.accept(await f.intent('begin-edit', 'leased', undefined, f.users[0], { ...fields, operationId: 'revive-expired' })), /unique begin/); // CHANGE
    await f.accept(await f.intent('begin-edit', 'leased', undefined, f.users[0], { ...fields, sessionId: 'replacement' }));
    await assert.rejects(f.accept(await f.intent('end-edit', 'leased', undefined, f.users[0], fields)), /session changed/);
    f.time(80000 + 290000);
    await assert.rejects(f.accept(await f.intent('begin-edit', 'leased', undefined, f.users[0], { ...fields, sessionId: 'expired-window' })), /editing window/);
}); // CHANGE

test('a live editor can save beyond the original deadline while renewals preserve the pause', async t => {
    const f = await fixture(t); await f.accept(await f.intent('send', 'leased', 'Original'));
    const fields = { version: 2, sessionId: 'late-edit', windowId: 'window', expectedVersion: 1 };
    f.time(309000); await f.accept(await f.intent('begin-edit', 'leased', undefined, f.users[0], fields));
    f.time(330000); await f.accept(await f.intent('renew-edit', 'leased', undefined, f.users[0], fields));
    f.time(350000); await f.accept(await f.intent('edit', 'leased', 'Saved after original deadline', f.users[0], fields));
    const message = (await f.archive.page(f.state().memberMessagesRoot, f.conversationId)).messages[0]; assert.equal(message.editUntil, 650000);
}); // CHANGE

test('private messages exclude the nonparticipant coordinator and survive exact retry', async t => { // NEW
    const f = await fixture(t), record = await f.intent('send', 'message-one', 'Only the named people');
    await f.accept(record); assert.ok((await f.accept(record)).duplicate);
    const page = await f.archive.page(f.state().memberMessagesRoot, f.conversationId);
    assert.equal(page.messages.length, 1);
    assert.equal((await f.users[1].transport.open(page.messages[0].envelope, 'member-chat-' + f.conversationId)).text, 'Only the named people');
    assert.equal(await f.users[2].transport.open(page.messages[0].envelope, 'member-chat-' + f.conversationId), null);
    assert.equal(memberConversationId(f.group, ['bob', 'alice']), f.conversationId);
    assert.notEqual(memberConversationId({ ...f.group, anchor: 'other-genesis' }, f.participants), f.conversationId);
}); // NEW

test('edits expire at five minutes, never extend the deadline, and deletion remains available', async t => { // NEW
    const f = await fixture(t); await f.accept(await f.intent('send', 'message-one', 'Original'));
    f.time(10000 + MEMBER_EDIT_MS - 1);
    await f.accept(await f.intent('edit', 'message-one', 'Corrected', f.users[0], { expectedVersion: 1 }));
    let page = await f.archive.page(f.state().memberMessagesRoot, f.conversationId);
    assert.equal(page.messages[0].editUntil, 10000 + MEMBER_EDIT_MS);
    f.time(10000 + MEMBER_EDIT_MS);
    await assert.rejects(f.accept(await f.intent('edit', 'message-one', 'Too late', f.users[0], { expectedVersion: 2 })), /five-minute/);
    await assert.rejects(f.accept(await f.intent('delete', 'message-one', '', f.users[1])), /author/);
    await f.accept(await f.intent('delete', 'message-one', ''));
    page = await f.archive.page(f.state().memberMessagesRoot, f.conversationId); assert.equal(page.messages[0].deleted, true);
}); // NEW

test('accepted membership, audience, archive position, and stale revisions are enforced', async t => { // NEW
    const f = await fixture(t), record = await f.intent('send', 'message-one', 'Original');
    const prepared = await f.accept(record);
    assert.throws(() => applyMemberMessageRecord({}, prepared, f.group, [f.users[1]]), /member/);
    assert.throws(() => applyMemberMessageRecord({}, { ...prepared, afterRoot: 'tampered' }, f.group, f.users), /root/);
    await assert.rejects(f.accept(await f.intent('edit', 'message-one', 'Stale', f.users[0], { expectedVersion: 0 })), /changed/);
    assert.throws(() => memberConversationId(f.group, ['alice', 'alice']), /distinct/);
    const snapshot = f.state(); await f.accept(await f.intent('send', 'message-two', 'New arrival', f.users[1]));
    assert.equal((await f.archive.page(snapshot.memberMessagesRoot, f.conversationId)).messages.length, 1, 'an old accepted root remains a departure snapshot');
    assert.equal((await f.archive.page(f.state().memberMessagesRoot, f.conversationId)).messages.length, 2);
}); // NEW

test('a submitted intent from an earlier membership cannot revive after leave and rejoin', async t => { // NEW
    const f = await fixture(t), queued = await f.intent('send', 'before-rejoin', 'Old queued intent'); f.users[0].devices[0].membershipEpoch = 1;
    await assert.rejects(f.accept(queued), /Membership ended/);
    await f.accept(await f.intent('send', 'after-rejoin', 'New authorized intent', f.users[0], { membershipEpoch: 1 }));
    assert.equal((await f.archive.page(f.state().memberMessagesRoot, f.conversationId)).messages.length, 1);
}); // NEW

test('reapproving a community device cannot revive that device\'s earlier queued intent', async t => { // NEW
    const f = await fixture(t), group = { ...f.group, kind: 'community' }, original = await f.intent('send', 'old-device-message', 'Queued before device removal');
    const intent = signRecord({ ...original.payload, groupKey: memberGroupKey(group), conversationId: memberConversationId(group, f.participants) }, f.users[0].keys.privateKey);
    f.users[0].devices[0].membershipEpoch = 1;
    assert.throws(() => verifyMemberIntent(intent, group, f.users), /Membership ended/);
}); // NEW

test('private names are encrypted, participant-renamable, versioned, and preserve content activity', async t => { // NEW
    const f = await fixture(t), recipients = await Promise.all(f.users.slice(0, 2).map(user => user.transport.endpoint())); // NEW
    const nameEnvelope = await f.users[0].transport.seal({ name: 'Seed swap planning' }, recipients, 'member-name-' + f.conversationId); // NEW
    await f.accept(await f.intent('send', 'named-message', 'Hello', f.users[0], { version: 3, nameEnvelope })); // NEW
    const initial = await f.archive.page(f.state().memberMessagesRoot, f.conversationId), frozen = f.state(); // NEW
    assert.equal(initial.head.name.version, 1); assert.equal((await f.users[1].transport.open(initial.head.name.envelope, 'member-name-' + f.conversationId)).name, 'Seed swap planning'); assert.equal(await f.users[2].transport.open(initial.head.name.envelope, 'member-name-' + f.conversationId), null); assert.doesNotMatch(JSON.stringify(initial.head), /Seed swap planning/); // NEW
    const renamed = await f.users[1].transport.seal({ name: 'Spring seeds' }, recipients, 'member-name-' + f.conversationId), intent = await f.intent('rename', 'rename-marker', undefined, f.users[1], { version: 3, nameEnvelope: renamed, expectedNameVersion: 1 }); // NEW
    f.time(20000); await f.accept(intent); assert.ok((await f.accept(intent)).duplicate); const after = await f.archive.page(f.state().memberMessagesRoot, f.conversationId); // NEW
    for (const key of ['count', 'version', 'incoming', 'activity', 'at', 'recentChanges']) assert.deepEqual(after.head[key], initial.head[key], key); // NEW
    assert.equal(after.head.name.author, 'bob'); assert.equal(after.head.name.version, 2); assert.deepEqual(after.messages, initial.messages); assert.equal((await f.archive.page(frozen.memberMessagesRoot, f.conversationId)).head.name.version, 1); // NEW
    await assert.rejects(f.accept(await f.intent('rename', 'stale-rename', undefined, f.users[0], { version: 3, nameEnvelope, expectedNameVersion: 1 })), /name changed/); // NEW
    await assert.rejects(f.accept(await f.intent('rename', 'forbidden-rename', undefined, f.users[2], { version: 3, nameEnvelope, expectedNameVersion: 2 })), /audience|participants|name|current members/); // NEW
    const clear = await f.users[0].transport.seal({ name: '' }, recipients, 'member-name-' + f.conversationId); await f.accept(await f.intent('rename', 'clear-name', undefined, f.users[0], { version: 3, nameEnvelope: clear, expectedNameVersion: 2 })); assert.equal((await f.users[1].transport.open((await f.archive.page(f.state().memberMessagesRoot, f.conversationId)).head.name.envelope, 'member-name-' + f.conversationId)).name, ''); // NEW
}); // NEW
