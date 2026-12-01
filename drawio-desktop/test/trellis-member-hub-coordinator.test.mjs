import { readCommunityProof } from '../src/main/trellis-community-proof-reader.js'; // NEW
import { verifyProofDirectoryPage } from '../src/main/trellis-proof-directory.js'; // NEW
/** Message acceptance uses the production project/community state owners, not a parallel chat authority. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import path from 'node:path'; // NEW
import { fixture } from './helpers/exchange-integration.mjs'; // NEW
import { createMemberMessageArchive, memberProjectGroup, memberGroupKey, memberConversationId, memberPrincipals } from '../src/main/trellis-member-messages.js'; // NEW
import { writeImmutable } from '../src/main/trellis-syncthing-service.js'; // NEW
import { signRecord, digest, canonical } from '../src/main/trellis-share-protocol.js'; // NEW
import { requiredCoordinatorExtensions } from '../src/main/trellis-coordinator-policy.js'; // NEW

test('production project acceptance checkpoints and replays message roots with required successor support', async t => { // NEW
    const f = await fixture(t, { ownerIntake: true }), a = f.alice, group = memberProjectGroup(a.canvas), id = memberConversationId(group), archive = createMemberMessageArchive({ directory: path.join(a.canvas.folderPath, '.trellis', 'member-messages'), writeImmutable });
    const envelope = await a.transport.seal({ text: 'Accepted project message' }, [await a.transport.endpoint()], 'member-chat-' + id);
    const intent = await a.transport.sign({ kind: 'member-message-intent', version: 1, operationId: 'project-message', groupKey: memberGroupKey(group), conversationId: id, participants: null, identityId: 'alice', authorDeviceId: a.deviceId, messageId: 'first-message', action: 'send', envelope });
    await a.store.commitMemberMessage('member-delivery-project', previous => archive.prepare(previous, intent, group, memberPrincipals(previous, a.canvas, 'project'), Date.now()), () => {});
    const state = await a.store.read(); assert.equal(state.memberMessagingProtocol, 1); assert.equal(requiredCoordinatorExtensions(state, a.canvas).memberMessaging, 1); assert.equal(state.memberDirectoryProtocol, 1); assert.equal(requiredCoordinatorExtensions(state, a.canvas).memberDirectory, 1); // CHANGE
    await a.store.checkpoint(); a.restart(); const reopened = await a.store.read(); assert.equal(reopened.memberMessagesRoot, state.memberMessagesRoot); assert.deepEqual(reopened.memberDirectoryMemberships, state.memberDirectoryMemberships); // CHANGE
    assert.equal((await archive.page(reopened.memberMessagesRoot, id)).messages.length, 1);
    const editFields = { version: 2, sessionId: 'project-pause', windowId: 'project-window', expectedVersion: 1 }; // CHANGE
    const pause = await a.transport.sign({ ...intent.payload, ...editFields, action: 'begin-edit', operationId: 'project-pause' }); // CHANGE
    await a.store.commitMemberMessage('member-delivery-pause', previous => archive.prepare(previous, pause, group, memberPrincipals(previous, a.canvas, 'project'), Date.now()), () => {}); // CHANGE
    const paused = await a.store.read(); assert.equal(paused.memberMessagingProtocol, 2); assert.equal(requiredCoordinatorExtensions(paused, a.canvas).memberEditing, 2); // CHANGE
    await a.store.checkpoint(); a.restart(); const restored = (await archive.page((await a.store.read()).memberMessagesRoot, id)).messages[0]; // CHANGE
    assert.equal(restored.editSession.id, editFields.sessionId); assert.equal(restored.version, 1); // CHANGE
    const renew = await a.transport.sign({ ...pause.payload, action: 'renew-edit', operationId: 'project-renew' }); // CHANGE
    await a.store.commitMemberMessage('member-delivery-renew', previous => archive.prepare(previous, renew, group, memberPrincipals(previous, a.canvas, 'project'), Date.now()), () => {}); // CHANGE
    const correction = await a.transport.seal({ text: 'Confirmed project correction' }, [await a.transport.endpoint()], 'member-chat-' + id); // CHANGE
    const save = await a.transport.sign({ ...pause.payload, action: 'edit', operationId: 'project-edit-save', envelope: correction }); // CHANGE
    await a.store.commitMemberMessage('member-delivery-edit', previous => archive.prepare(previous, save, group, memberPrincipals(previous, a.canvas, 'project'), Date.now()), () => {}); // CHANGE
    const saved = (await archive.page((await a.store.read()).memberMessagesRoot, id)).messages[0]; assert.equal(saved.editSession, undefined); assert.ok(saved.editUntil > restored.editUntil); // CHANGE
}); // NEW

test('community proofs retain private names and continuous membership dates through rename and checkpoint', async t => { // NEW
    const f = await fixture(t, { ownerIntake: true }), group = { kind: 'community', id: f.entry.id, anchor: f.entry.genesisHash }, participants = ['alice', 'bob'], id = memberConversationId(group, participants), archive = createMemberMessageArchive({ directory: path.join(f.root, 'community', 'member-messages'), writeImmutable }); // NEW
    const endpoints = await Promise.all([f.alice.transport.endpoint(), f.bob.transport.endpoint()]), envelope = await f.bob.transport.seal({ text: 'Private message' }, endpoints, 'member-chat-' + id), nameEnvelope = await f.bob.transport.seal({ name: 'Seed swap' }, endpoints, 'member-name-' + id); // NEW
    async function accept(intent, operationId) { const before = (await f.directory.read()).state, memberMessage = await archive.prepare(before, intent, group, memberPrincipals(before, null, 'community'), Date.now()); await f.directory.accept(signRecord({ schema: 3, id: operationId, kind: 'member-message-record', communityId: group.id, clock: before.clock + 1, parents: before.heads, authorDeviceId: f.alice.deviceId, actorIdentityId: null, evidenceHashes: [], data: {}, memberMessage }, f.alice.keys.privateKey)); } // NEW
    const fields = { kind: 'member-message-intent', version: 3, operationId: 'named-private', groupKey: memberGroupKey(group), conversationId: id, participants, identityId: 'bob', authorDeviceId: f.bob.deviceId, messageId: 'private-message', action: 'send', envelope, nameEnvelope }; await accept(await f.bob.transport.sign(fields), 'private-name-delivery'); // NEW
    const before = (await f.directory.read()).state; assert.equal(requiredCoordinatorExtensions({ state: before }, {}).memberNames, 3); // NEW
    const changedName = await f.alice.transport.seal({ name: 'Spring seeds' }, endpoints, 'member-name-' + id); await accept(await f.alice.transport.sign({ ...fields, operationId: 'renamed-private', identityId: 'alice', authorDeviceId: f.alice.deviceId, messageId: 'rename-marker', action: 'rename', nameEnvelope: changedName, expectedNameVersion: 1 }), 'private-rename-delivery'); // NEW
    await f.directory.checkpoint(); const selected = await readCommunityProof(await f.directory.exportEvidence(), f.entry, { repository: f.directory.proofRepository }), restored = selected.snapshot.payload.state.metadata, memberships = await f.directory.proofPage('memberDirectoryMemberships'); // CHANGE
    const entries = await verifyProofDirectoryPage(memberships.page, selected.snapshot.payload.state.collections.memberDirectoryMemberships.root, { kind: 'community', id: f.entry.id }); // NEW
    const retained = Object.fromEntries(await Promise.all(entries.map(async entry => [entry.key, (await f.directory.proofRepository.readRecord(entry.ref)).value.value]))); assert.deepEqual(retained, before.memberDirectoryMemberships); const page = await archive.page(restored.memberMessagesRoot, id); assert.equal(page.head.name.version, 2); assert.equal(page.head.version, 1); assert.equal((await f.bob.transport.open(page.head.name.envelope, 'member-name-' + id)).name, 'Spring seeds'); // NEW
}); // NEW

test('production community acceptance includes encrypted message roots in portable verified evidence', async t => { // NEW
    const f = await fixture(t, { ownerIntake: true }), group = { kind: 'community', id: f.entry.id, anchor: f.entry.genesisHash }, id = memberConversationId(group), before = (await f.directory.read()).state;
    const archive = createMemberMessageArchive({ directory: path.join(f.root, 'community', 'member-messages'), writeImmutable });
    const envelope = await f.bob.transport.seal({ text: 'Accepted community message' }, [await f.alice.transport.endpoint(), await f.bob.transport.endpoint()], 'member-chat-' + id);
    const intent = await f.bob.transport.sign({ kind: 'member-message-intent', version: 1, operationId: 'community-message', groupKey: memberGroupKey(group), conversationId: id, participants: null, identityId: 'bob', authorDeviceId: f.bob.deviceId, messageId: 'first-message', action: 'send', envelope });
    const memberMessage = await archive.prepare(before, intent, group, memberPrincipals(before, null, 'community'), Date.now());
    const record = signRecord({ schema: 3, id: 'member-delivery-community', kind: 'member-message-record', communityId: group.id, clock: before.clock + 1, parents: before.heads, authorDeviceId: f.alice.deviceId, actorIdentityId: null, evidenceHashes: [], data: {}, memberMessage }, f.alice.keys.privateKey); // CHANGE: sign current community records.
    await f.directory.accept(record); const accepted = (await f.directory.read()).state;
    const verified = await readCommunityProof(await f.directory.exportEvidence(), f.entry, { repository: f.directory.proofRepository }); assert.equal(verified.snapshot.payload.state.metadata.memberMessagesRoot, accepted.memberMessagesRoot);
    assert.equal(requiredCoordinatorExtensions({ state: accepted }, {}).memberMessaging, 1);
    const proof = await f.alice.evidence(), refresh = f.communityRecord(f.alice, 'evidence-refresh', {}, accepted); // NEW
    await f.directory.accept(signRecord({ ...refresh.payload, evidenceHashes: [digest(canonical(proof))] }, f.alice.keys.privateKey), [proof]); // NEW
    assert.equal((await f.directory.read()).state.memberMessagesRoot, accepted.memberMessagesRoot, 'directory edits retain chat state'); // NEW
    await f.directory.checkpoint(); assert.equal((await readCommunityProof(await f.directory.exportEvidence(), f.entry, { repository: f.directory.proofRepository })).snapshot.payload.state.metadata.memberMessagesRoot, accepted.memberMessagesRoot); // NEW
    const pause = await f.bob.transport.sign({ ...intent.payload, version: 2, action: 'begin-edit', operationId: 'community-pause', sessionId: 'community-pause', windowId: 'community-window', expectedVersion: 1 }); // CHANGE
    const current = (await f.directory.read()).state, leaseRecord = await archive.prepare(current, pause, group, memberPrincipals(current, null, 'community'), Date.now()); // CHANGE
    await f.directory.accept(signRecord({ ...record.payload, id: 'member-delivery-community-pause', clock: current.clock + 1, parents: current.heads, memberMessage: leaseRecord }, f.alice.keys.privateKey)); // CHANGE
    await f.directory.checkpoint(); const leaseProof = (await readCommunityProof(await f.directory.exportEvidence(), f.entry, { repository: f.directory.proofRepository })).snapshot.payload.state.metadata; // CHANGE
    assert.equal(leaseProof.memberMessagingProtocol, 2); assert.equal(requiredCoordinatorExtensions({ state: leaseProof }, {}).memberEditing, 2); // CHANGE
    const leased = await archive.page(leaseProof.memberMessagesRoot, id); assert.equal(leased.messages[0].editSession.id, 'community-pause'); assert.equal(leased.head.version, 1); // CHANGE
}); // NEW
