import { projectAuthorityRecord } from '../src/main/trellis-coordinator-policy.js'; // NEW
/** Encrypted channel, source transport and exact-outcome recovery. */ // CHANGE
import test from "node:test"; // CHANGE
import assert from "node:assert/strict"; // CHANGE
import fs from "node:fs/promises"; // CHANGE
import path from "node:path"; // CHANGE
import { SYNC_PROTOCOL, canonical, digest, inspectDiagram, signRecord } from "../src/main/trellis-share-protocol.js"; // CHANGE
import { createCommunityTransport } from "../src/main/trellis-community-transport.js"; // CHANGE
import { createExchangeOrigin } from "../src/main/trellis-exchange-origin.js"; // CHANGE
import { verifySeedChannelPolicy } from "../src/main/trellis-exchange-channel-policy.js"; // CHANGE
import { createExchangeChannelClient } from "../src/main/trellis-exchange-channel-client.js"; // CHANGE
import { createExchangeRegistrations } from "../src/main/trellis-exchange-registration.js"; // CHANGE
import { verifyExchangeAuthorityResponse } from "../src/main/trellis-exchange-evidence.js"; // CHANGE
import { writeAtomic, writeImmutable } from "../src/main/trellis-syncthing-service.js"; // CHANGE
import { E, fixture, correctStock, channelFixture, sourcePortFixture, withSourcePolling, runtimeFixture } from './helpers/exchange-integration.mjs'; // CHANGE

test('origin heads drain encrypted messages and activity into bounded pages and synchronize monotonic identity read progress', async t => { // NEW
    const f = await fixture(t, { gift: true }); // NEW
    const message = (index, actor = 'alice') => f.origin.commit('trade', 'private-message-' + index, digest('private-message-' + index), current => { const state = E.apply(current.state, { id: 'private-message-' + index, kind: 'message', target: 'trade', at: index + 10, data: { text: 'PRIVATE COORDINATION ' + index } }, { identityId: actor, can: garden => E.sameGarden(garden, f.gardens[actor].garden) }); return { ...current, state }; }); // NEW
    for (let index = 1; index <= 65; index++) await message(index); // NEW
    const current = await f.origin.read(); assert.equal(current.history.thread.count, 65); assert.equal(current.history.activity.count, 67); assert.deepEqual(current.state.threads.trade, []); assert.deepEqual(current.state.events, []); assert.deepEqual(current.state.operations, {}); // NEW
    const accepted = await f.alice.store.snapshot(); assert.equal(JSON.stringify(accepted).includes('PRIVATE COORDINATION'), false); // NEW
    const page = await f.origin.readHistory('thread', { identityId: 'alice', limit: 7 }); assert.deepEqual(page.entries.map(row => row.sequence), [65, 64, 63, 62, 61, 60, 59]); assert.equal(page.unread, 65); // NEW
    const older = await f.origin.readHistory('thread', { identityId: 'alice', limit: 7, after: page.next }); assert.equal(older.entries[0].sequence, 58); // NEW
    assert.deepEqual(await f.origin.markRead('thread', { identityId: 'alice', through: page.through }, 'alice-read-latest'), { readThrough: 65, unread: 0 }); // NEW
    assert.deepEqual(await f.origin.markRead('thread', { identityId: 'alice', through: older.through }, 'alice-old-device-read'), { readThrough: 65, unread: 0 }); // NEW
    await assert.rejects(f.origin.markRead('thread', { identityId: 'bob', through: page.through }, 'borrow-alice-cursor'), /another identity/); // NEW
    await assert.rejects(f.origin.markRead('thread', { identityId: 'alice', through: older.through }, 'alice-read-latest'), /ID.*different|ID.*reused/); // NEW
    f.alice.restart(); assert.equal((await f.origin.readHistory('thread', { identityId: 'alice', limit: 1 })).unread, 0); assert.equal((await f.origin.readHistory('thread', { identityId: 'bob', limit: 1 })).unread, 65); // NEW
    await f.origin.commit('trade', 'private-message-65', digest('private-message-65'), () => { throw new Error('An exact accepted message must not be regenerated.'); }); // NEW
    assert.equal((await f.origin.read()).history.thread.count, 65); await message(66, 'bob'); assert.equal((await f.origin.readHistory('thread', { identityId: 'alice', limit: 1 })).unread, 1); // NEW
    const stableOlder = await f.origin.readHistory('thread', { identityId: 'alice', limit: 7, after: page.next }); assert.deepEqual(stableOlder.entries, older.entries); // NEW
    f.permittedHistory.delete('alice'); await assert.rejects(f.origin.readHistory('thread', { identityId: 'alice', limit: 1 }), /Current private/); // NEW
    await assert.rejects(f.origin.markRead('thread', { identityId: 'alice', through: page.through }, 'revoked-read-progress'), /Current private/); // NEW
}); // NEW

test('terminal origin heads leave current checkpoints while permitted messages and read progress continue through the accepted archive root', async t => { // NEW
    const f = await fixture(t, { gift: true }); // NEW
    await assert.rejects(f.origin.commit('trade', 'archive-active', digest('archive-active'), current => ({ ...current, archived: true })), /Only terminal/); // NEW
    await f.origin.commit('trade', 'cancel-and-archive', digest('cancel-and-archive'), current => { const state = E.apply(current.state, { id: 'cancel-and-archive', kind: 'trade.cancel', target: 'trade', at: 10, data: {} }, { identityId: 'alice', can: garden => E.sameGarden(garden, f.alice.garden), releaseVerified: () => true }); return { ...current, state, archived: true }; }); // NEW
    await f.alice.store.checkpoint(); f.alice.restart(); const state = await f.alice.store.snapshot(); assert.equal(state.exchangeRecords.trade, undefined); assert.match(state.exchangeArchiveRoot, /^[a-f0-9]{64}$/); // NEW
    const parsed = inspectDiagram(state.xml), module = parsed.cells.find(cell => cell.id === 'garden'); module.node.parentNode.removeChild(module.node); // NEW
    await f.alice.store.action('remove-origin-module', f.alice.userId, { kind: 'open-view', explicitRefresh: true }); // NEW
    const removed = await f.alice.store.action('remove-origin-module', f.alice.userId, { kind: 'save', baseXml: state.xml, xml: parsed.document.serialize(), explicitRefresh: true }); assert.equal(removed.ok, true, removed.reason); // NEW
    await f.origin.commit('trade', 'terminal-private-message', digest('terminal-private-message'), current => { const state = E.apply(current.state, { id: 'terminal-private-message', kind: 'message', target: 'trade', at: 11, data: { text: 'Private coordination after cancellation.' } }, { identityId: 'bob', can: garden => E.sameGarden(garden, f.bob.garden) }); return { ...current, state }; }); // NEW
    const page = await f.origin.readHistory('thread', { identityId: 'bob', limit: 10 }); assert.equal(page.entries.length, 1); assert.equal((await f.origin.read()).trade.status, 'cancelled'); // NEW
    await f.origin.markRead('thread', { identityId: 'bob', through: page.through }, 'terminal-read-progress'); assert.equal((await f.origin.readHistory('thread', { identityId: 'bob', limit: 10 })).unread, 0); // NEW
    assert.equal((await f.alice.store.snapshot()).exchangeRecords.trade, undefined); f.permittedHistory.delete('bob'); await assert.rejects(f.origin.readHistory('thread', { identityId: 'bob' }), /Current private/); // NEW
}); // NEW

test('accepted private delivery binds exact outcomes and device cursors in the existing encrypted owner through restart and retransmission', async t => { // NEW
    const f = await fixture(t, { gift: true }), request = { id: 'member-message', identityId: 'bob', requestHash: digest('immutable signed member message') }, stream = { authorDeviceId: f.bob.deviceId, sequence: 1, previous: null, hash: digest('signed stream slot one') }; // NEW
    let applied = 0; const change = async current => { // NEW
        applied++; const state = E.apply(current.state, { id: request.id, kind: 'message', target: 'trade', at: 30, data: { text: 'PRIVATE CHANNEL MESSAGE' } }, { identityId: 'bob', can: garden => E.sameGarden(garden, f.bob.garden) }); // NEW
        return { next: { ...current, state }, response: await f.alice.transport.seal({ operationId: request.id, state: 'accepted', text: 'PRIVATE CHANNEL RESULT' }, [await f.bob.transport.endpoint()], 'exchange-channel-trade') }; // NEW
    }; // NEW
    const accepted = await f.origin.acceptChannel(request, stream, change), sequence = (await f.alice.store.snapshot()).sequence; // NEW
    assert.equal(applied, 1); assert.equal((await f.bob.transport.open(accepted.response, 'exchange-channel-trade')).text, 'PRIVATE CHANNEL RESULT'); assert.equal(await f.alice.transport.open(accepted.response, 'exchange-channel-trade'), null); // NEW
    assert.deepEqual(await f.origin.channelCursor(f.bob.deviceId), { sequence: 1, hash: stream.hash }); assert.equal(await f.origin.channelOutcome('alice', request.id), null); // NEW
    await f.alice.store.checkpoint(); f.alice.restart(); // NEW
    assert.deepEqual(await f.origin.acceptChannel(request, stream, () => { throw Error('An accepted command must not be regenerated.'); }), accepted); assert.equal((await f.alice.store.snapshot()).sequence, sequence); // NEW
    const repeated = { ...stream, sequence: 2, previous: stream.hash, hash: digest('signed duplicate slot two') }; // NEW
    assert.deepEqual(await f.origin.acceptChannel(request, repeated, () => { throw Error('Retransmission must retain its original encrypted reply.'); }), accepted); // NEW
    assert.equal((await f.origin.read()).history.thread.count, 1); assert.deepEqual(await f.origin.channelCursor(f.bob.deviceId), { sequence: 2, hash: repeated.hash }); // NEW
    const collision = { ...repeated, sequence: 3, previous: repeated.hash, hash: digest('changed logical request') }; // NEW
    await assert.rejects(f.origin.acceptChannel({ ...request, requestHash: digest('changed member message') }, collision, change), /reused/); assert.equal(applied, 1); // NEW
    await assert.rejects(f.origin.acceptChannel({ ...request, id: 'gap' }, { ...collision, sequence: 4 }, change), /predecessor/); // NEW
    const stored = JSON.stringify(await f.alice.store.snapshot()); assert.equal(stored.includes('PRIVATE CHANNEL'), false); assert.equal(stored.includes('channelRoot'), false); // NEW
    assert.match((await f.origin.read()).channelRoot, /^[a-f0-9]{64}$/); // NEW
}); // NEW

test('private delivery rechecks member access before acceptance, after encryption and before exact retry delivery', async t => { // NEW
    const f = await fixture(t, { gift: true }), request = { id: 'private-access-change', identityId: 'bob', requestHash: digest('access-bound message') }, stream = { authorDeviceId: f.bob.deviceId, sequence: 1, previous: null, hash: digest('access-bound stream') }; // NEW
    const before = (await f.alice.store.snapshot()).sequence; let prepared = 0; // NEW
    const change = async current => { prepared++; const response = await f.alice.transport.seal({ accepted: true }, [await f.bob.transport.endpoint()], 'exchange-channel-trade'); return { next: current, response }; }; // NEW
    f.permittedHistory.delete('bob'); await assert.rejects(f.origin.acceptChannel(request, stream, change), /Current private/); assert.equal(prepared, 0); // NEW
    f.permittedHistory.add('bob'); await assert.rejects(f.origin.acceptChannel(request, stream, async current => { const value = await change(current); f.permittedHistory.delete('bob'); return value; }), /Current private/); // NEW
    assert.equal((await f.alice.store.snapshot()).sequence, before); assert.deepEqual(await f.origin.channelCursor(f.bob.deviceId), { sequence: 0, hash: null }); assert.equal(await f.origin.channelOutcome('bob', request.id), null); // NEW
    f.permittedHistory.add('bob'); await f.origin.acceptChannel(request, stream, change); const acceptedSequence = (await f.alice.store.snapshot()).sequence; f.permittedHistory.delete('bob'); // NEW
    await assert.rejects(f.origin.acceptChannel(request, stream, change), /Current private/); assert.equal((await f.alice.store.snapshot()).sequence, acceptedSequence); // NEW
    const closed = createExchangeOrigin({ canvas: f.alice.canvas, store: f.alice.store, transport: f.alice.transport, writeImmutable, gardenEvidence: f.alice.evidence, isOnline: () => true }); // NEW
    await assert.rejects(closed.acceptChannel('trade', request, stream, change), /Current private/); // NEW
}); // NEW

test('a lost accepted private reply recovers its exact ciphertext and cursor without repeating domain work', async t => { // NEW
    const f = await fixture(t, { gift: true }), request = { id: 'lost-private-reply', identityId: 'bob', requestHash: digest('lost private reply') }, stream = { authorDeviceId: f.bob.deviceId, sequence: 1, previous: null, hash: digest('lost reply stream') }; // NEW
    const original = f.alice.store.commitExchange; let lost = true, response; // NEW
    f.alice.store.commitExchange = async (...args) => { const accepted = await original(...args); if (lost) { lost = false; throw Error('Connection lost after private acceptance.'); } return accepted; }; // NEW
    await assert.rejects(f.origin.acceptChannel(request, stream, async current => { response = await f.alice.transport.seal({ private: 'Exact accepted response' }, [await f.bob.transport.endpoint()], 'exchange-channel-trade'); return { next: current, response }; }), /Connection lost/); // NEW
    f.alice.restart(); const sequence = (await f.alice.store.snapshot()).sequence, outcome = await f.origin.acceptChannel(request, stream, () => { throw Error('Lost reply re-executed'); }); // NEW
    assert.deepEqual(outcome.response, response); assert.deepEqual(await f.origin.channelCursor(f.bob.deviceId), { sequence: 1, hash: stream.hash }); assert.equal((await f.alice.store.snapshot()).sequence, sequence); // NEW
}); // NEW

test('private channel owner connects signed current representatives to encrypted accepted messages and peer acknowledgements', async t => { // NEW
    const f = await channelFixture(t), owner = f.createOwner(), queued = await f.enqueue('delivery-one'); // NEW
    assert.deepEqual(await owner.process(), []); assert.equal(f.executions(), 1); assert.equal((await f.peer.outcome(queued.submission)).status, 'accepted'); // NEW
    const response = await f.reply(queued.submission); assert.deepEqual(await f.bob.transport.open(response, 'exchange-channel-trade'), { operationId: 'member-delivery-one', state: 'accepted' }); // NEW
    assert.equal(await f.alice.transport.open(response, 'exchange-channel-trade'), null); assert.equal((await f.origin.read()).history.thread.count, 1); // NEW
    const slots = await fs.readFile(path.join(f.directory, '.trellis', 'collaboration-v6', 'submissions', 'streams', f.bob.deviceId, '000000000001.json'), 'utf8'); // NEW
    assert.equal(slots.includes('PRIVATE MEMBER TEXT'), false); assert.equal(JSON.stringify(await f.alice.store.snapshot()).includes('PRIVATE MEMBER TEXT'), false); // NEW
    await f.enqueue('delivery-two', undefined, { intent: queued.intent }); assert.deepEqual(await owner.process(), []); assert.equal(f.executions(), 1); assert.equal((await f.origin.read()).history.thread.count, 1); // NEW
}); // NEW

test('private owner repairs a reply and acknowledgement interrupted after acceptance without repeating execution', async t => { // NEW
    const f = await channelFixture(t), queued = await f.enqueue('interrupted-publication'); let failed = false; // NEW
    const owner = f.createOwner({ onPublish: async files => { if (!failed && files.some(filename => filename.includes(path.sep + 'replies' + path.sep))) { failed = true; throw Error('Reply publication interrupted'); } } }); // NEW
    assert.equal((await owner.process())[0].reason, 'Reply publication interrupted'); assert.equal(await f.peer.outcome(queued.submission), null); const original = await f.reply(queued.submission); // NEW
    f.alice.restart(); const restarted = f.createOwner({ profile: path.join(f.root, 'new-channel-owner') }); // NEW
    assert.deepEqual(await restarted.process(), []); assert.equal(f.executions(), 1); assert.deepEqual(await f.reply(queued.submission), original); assert.equal((await f.peer.outcome(queued.submission)).status, 'accepted'); // NEW
}); // NEW

test('rejection-only private streams retain accepted floors and restart reads only the final covered slot', async t => { // NEW
    const f = await channelFixture(t), owner = f.createOwner(); let last; // NEW
    for (let index = 1; index <= 40; index++) last = await f.enqueue('wrong-user-' + index, undefined, { userId: 'another-identity' }); // NEW
    assert.deepEqual(await owner.process(), []); assert.deepEqual(await owner.process(), []); assert.equal(f.executions(), 0); assert.equal((await f.peer.outcome(last.submission)).status, 'rejected'); // NEW
    assert.equal((await f.getOrigin().channelCursor('trade', f.bob.deviceId)).sequence, 40); f.alice.restart(); // NEW
    const open = fs.open, seen = []; t.mock.method(fs, 'open', async (filename, ...args) => { // NEW
        if (String(filename).includes(path.join('submissions', 'streams', f.bob.deviceId))) { const sequence = Number(path.basename(filename, '.json')); seen.push(sequence); if (sequence < 40) throw Error('Lifetime stream replay is forbidden.'); } return open.call(fs, filename, ...args); // NEW
    }); // NEW
    assert.deepEqual(await f.createOwner({ profile: path.join(f.root, 'rejection-owner-restart') }).process(), []); assert.deepEqual(seen, [40]); assert.equal(f.executions(), 0); // NEW
}); // NEW

test('internal commands and invalid domain requests have durable distinct encrypted outcomes while storage failure remains pending', async t => { // NEW
    const f = await channelFixture(t), forbidden = await f.enqueue('internal-command', { id: 'forbidden', kind: 'trade.commit', target: 'trade', data: {} }), invalid = await f.enqueue('bad-message', { id: 'bad-message', kind: 'message', target: 'trade', data: { text: '' } }); // NEW
    assert.deepEqual(await f.createOwner().process(), []); assert.equal((await f.peer.outcome(forbidden.submission)).status, 'rejected'); // NEW
    assert.equal((await f.peer.outcome(invalid.submission)).status, 'accepted'); assert.equal((await f.bob.transport.open(await f.reply(invalid.submission), 'exchange-channel-trade')).state, 'rejected'); // NEW
    const pending = await f.enqueue('storage-dependent'); const broken = f.createOwner({ execute: async () => { throw Object.assign(new Error('Private dependency is arriving.'), { code: 'ENOENT' }); } }); // NEW
    assert.equal((await broken.process())[0].code, 'ENOENT'); assert.equal(await f.peer.outcome(pending.submission), null); assert.equal((await f.getOrigin().channelCursor('trade', f.bob.deviceId)).sequence, 2); // NEW
    assert.deepEqual(await f.createOwner().process(), []); assert.equal((await f.peer.outcome(pending.submission)).status, 'accepted'); // NEW
}); // NEW

test('revocation between acceptance and delivery suppresses new replies and later recovery reuses the accepted result', async t => { // NEW
    const f = await channelFixture(t), queued = await f.enqueue('late-revocation'), raw = f.getOrigin(), accept = raw.acceptChannel; let revoke = true; // NEW
    raw.acceptChannel = async (...args) => { const result = await accept(...args); if (revoke) { revoke = false; f.permittedHistory.delete('bob'); } return result; }; // NEW
    assert.equal((await f.createOwner().process())[0].code, 'EXCHANGE_ACCESS_UNAVAILABLE'); assert.equal(await f.peer.outcome(queued.submission), null); // NEW
    await assert.rejects(f.reply(queued.submission), { code: 'ENOENT' }); assert.equal(f.executions(), 1); // NEW
    f.permittedHistory.add('bob'); f.alice.restart(); assert.deepEqual(await f.createOwner({ profile: path.join(f.root, 'reauthorized-owner') }).process(), []); assert.equal(f.executions(), 1); assert.equal((await f.peer.outcome(queued.submission)).status, 'accepted'); // NEW
}); // NEW

test('an unaccepted delivery for a departed encryption recipient can advance while its unchanged signed intent is redelivered to the current owner', async t => { // NEW
    const f = await channelFixture(t), stale = await f.enqueue('old-recipient', undefined, { recipient: await f.bob.transport.endpoint() }); // NEW
    assert.deepEqual(await f.createOwner().process(), []); assert.equal((await f.peer.outcome(stale.submission)).status, 'rejected'); assert.equal(f.executions(), 0); // NEW
    const redelivered = await f.enqueue('new-recipient', undefined, { intent: stale.intent }); assert.deepEqual(await f.createOwner().process(), []); // NEW
    assert.equal((await f.peer.outcome(redelivered.submission)).status, 'accepted'); assert.equal(f.executions(), 1); assert.equal((await f.bob.transport.open(await f.reply(redelivered.submission), 'exchange-channel-trade')).operationId, 'member-old-recipient'); // NEW
}); // NEW

test('fresh authorized operation lookup resolves earlier acceptance after the requesting encryption key changes', async t => { // NEW
    const f = await channelFixture(t), first = await f.enqueue('prior-endpoint'); assert.deepEqual(await f.createOwner().process(), []); const original = await f.reply(first.submission); // NEW
    f.bob.transport = createCommunityTransport({ profile: path.join(f.root, 'replacement-bob-crypto'), userDataPath: f.root, initialize: async () => {}, deviceId: () => f.bob.deviceId, keys: () => f.bob.keys, writeAtomic, writeImmutable }); // NEW
    await assert.rejects(f.bob.transport.open(original, 'exchange-channel-trade')); // NEW
    const lookup = await f.enqueue('lookup-prior', { id: 'lookup-prior', kind: 'lookupOperation', target: 'trade', data: { operationId: 'member-prior-endpoint' } }); // NEW
    assert.deepEqual(await f.createOwner().process(), []); const value = await f.bob.transport.open(await f.reply(lookup.submission), 'exchange-channel-trade'); // NEW
    assert.deepEqual(value.lookup, { operationId: 'member-prior-endpoint', state: 'accepted', intentDigest: digest(canonical(first.intent)), result: { operationId: 'member-prior-endpoint', state: 'accepted' } }); assert.equal(f.executions(), 1); // NEW
    const absent = await f.enqueue('lookup-absent', { id: 'lookup-absent', kind: 'lookupOperation', target: 'trade', data: { operationId: 'never-submitted' } }); // NEW
    assert.deepEqual(await f.createOwner().process(), []); assert.equal((await f.bob.transport.open(await f.reply(absent.submission), 'exchange-channel-trade')).lookup.state, 'unknown'); // NEW
}); // NEW

test('channel cancellation during reply encryption prevents late acceptance and preserves the original pending intent', async t => { // NEW
    const f = await channelFixture(t), queued = await f.enqueue('cancel-during-encryption'); let started, resume; // NEW
    const reached = new Promise(resolve => { started = resolve; }), paused = new Promise(resolve => { resume = resolve; }); // NEW
    const transport = { ...f.alice.transport, seal: async (...args) => { started(); await paused; return f.alice.transport.seal(...args); } }, owner = f.createOwner({ transport }); // NEW
    const processing = owner.process(); await reached; owner.cancel(); resume(); await assert.rejects(processing, { code: 'EXCHANGE_ACCESS_UNAVAILABLE' }); // NEW
    assert.equal(await f.peer.outcome(queued.submission), null); assert.equal((await f.getOrigin().channelCursor('trade', f.bob.deviceId)).sequence, 0); assert.equal((await f.origin.read()).history.thread.count, 0); // NEW
    assert.deepEqual(await f.createOwner().process(), []); assert.equal((await f.peer.outcome(queued.submission)).status, 'accepted'); assert.equal((await f.origin.read()).history.thread.count, 1); // NEW
}); // NEW

test('signed malformed ciphertext, encryption keys and operation IDs reject durably without blocking the next authorized message', async t => { // NEW
    const f = await channelFixture(t), damaged = await f.enqueue('bad-ciphertext', undefined, { messagePayload: payload => { const body = Buffer.from(payload.body.data, 'base64'); body[0] ^= 1; payload.body.data = body.toString('base64'); return payload; } }); // NEW
    const missingKey = await f.enqueue('missing-ephemeral-key', undefined, { messagePayload: payload => { delete payload.envelopes[0].exchangeKey.x; return payload; } }); // NEW
    const badReplyKey = await f.enqueue('bad-requester-reply-key', undefined, { messagePayload: payload => { payload.sender = signRecord({ ...payload.sender.payload, exchangeKey: { ...payload.sender.payload.exchangeKey, x: 'bad' } }, f.bob.keys.privateKey); return payload; } }); // NEW
    const invalidId = await f.enqueue('invalid-inner-id', { id: '../invalid', kind: 'message', target: 'trade', data: { text: 'Forbidden identity' } }), valid = await f.enqueue('valid-after-invalid'); // NEW
    assert.deepEqual(await f.createOwner().process(), []); // NEW
    for (const queued of [damaged, missingKey, badReplyKey, invalidId]) { const outcome = await f.peer.outcome(queued.submission); assert.equal(outcome.status, 'rejected'); assert.equal(outcome.code, 'EXCHANGE_MEMBER_REJECTED'); assert.equal(outcome.reason, undefined); } // NEW
    assert.equal((await f.peer.outcome(valid.submission)).status, 'accepted'); assert.equal(f.executions(), 1); assert.equal((await f.getOrigin().channelCursor('trade', f.bob.deviceId)).sequence, 5); // NEW
}); // NEW

test('existing private channel commands continue after both source gardens leave their community', async t => { // NEW
    const f = await channelFixture(t); for (const source of Object.values(f.gardens)) await source.associate('unbind', { communityId: 'community' }); // NEW
    const queued = await f.enqueue('after-community-departure'); assert.deepEqual(await f.createOwner().process(), []); assert.equal((await f.peer.outcome(queued.submission)).status, 'accepted'); assert.equal(f.executions(), 1); // NEW
}); // NEW

test('changed logical operation IDs reject durably while later independent private commands continue', async t => { // NEW
    const f = await channelFixture(t), first = await f.enqueue('immutable-first'), owner = f.createOwner(); assert.deepEqual(await owner.process(), []); // NEW
    const collision = await f.enqueue('immutable-collision', { ...first.intent.payload.operation, data: { text: 'Changed immutable terms' } }), later = await f.enqueue('independent-later'); // NEW
    assert.deepEqual(await owner.process(), []); assert.equal((await f.peer.outcome(collision.submission)).status, 'rejected'); assert.equal((await f.peer.outcome(later.submission)).status, 'accepted'); assert.equal(f.executions(), 2); // NEW
}); // NEW

test('a signed outer ID collision after generic rejection has a distinct accepted cursor and cannot block later slots', async t => { // NEW
    const f = await channelFixture(t), first = await f.enqueue('reused-delivery', undefined, { userId: 'another-person' }), owner = f.createOwner(); assert.deepEqual(await owner.process(), []); // NEW
    const base = path.join(f.directory, '.trellis', 'collaboration-v6', 'submissions'), original = JSON.parse(await fs.readFile(path.join(base, 'streams', f.bob.deviceId, '000000000001.json'))); // NEW
    const proposal = signRecord({ ...original.payload.proposal.payload, userId: 'bob' }, f.bob.keys.privateKey), slot = signRecord({ ...original.payload, sequence: 2, previous: digest(canonical(original)), proposal }, f.bob.keys.privateKey); // NEW
    await writeImmutable(path.join(base, 'streams', f.bob.deviceId, '000000000002.json'), slot); // NEW
    await writeAtomic(path.join(base, 'heads', f.bob.deviceId + '.json'), JSON.stringify(signRecord({ schema: 6, shareId: f.canvas.shareId, diagramId: f.canvas.diagramId, contractRevision: SYNC_PROTOCOL.contractRevision, compatibility: SYNC_PROTOCOL.compatibility, kind: 'peer-head', deviceId: f.bob.deviceId, sequence: 2, hash: digest(canonical(slot)) }, f.bob.keys.privateKey))); // NEW
    assert.deepEqual(await owner.process(), []); assert.equal((await f.peer.outcome(slot.payload)).code, 'PROPOSAL_ID_COLLISION'); assert.equal((await f.getOrigin().channelCursor('trade', f.bob.deviceId)).sequence, 2); assert.equal(f.executions(), 0); // NEW
}); // NEW

test('source responses keep one active head, retain exact archives and repair interrupted publication without a new effect', async t => { // CHANGE
    const f = await sourcePortFixture(t), head = path.join(f.directory, 'source-reply-heads', f.bob.anchor.shareId + '.json'); // CHANGE
    let interrupted = false, remembered = 0; const server = f.createPort(f.bob, { rememberOriginAuthority: async () => { remembered++; }, writeAtomic: async (filename, content) => { if (filename === head && !interrupted) { interrupted = true; throw new Error('Interrupted reply head publication'); } return writeAtomic(filename, content); } }); // CHANGE
    await withSourcePolling(server, async () => { for (let n = 0; n < 12; n++) await f.client.authority(f.bob.anchor); }); // CHANGE
    assert.equal(interrupted, true); assert.deepEqual(await fs.readdir(path.dirname(head)), [f.bob.anchor.shareId + '.json']); // CHANGE
    assert.equal((await fs.readdir(path.join(f.directory, 'source-reply-archive', f.bob.anchor.shareId))).length, 12); // CHANGE
    const original = await fs.readFile(head, 'utf8'), before = (await f.bob.store.snapshot()).sequence, checks = remembered; // CHANGE
    await server.process(); await server.process(); assert.equal(remembered, checks, 'idle polls reuse only the exact verified request and reply bytes'); // CHANGE
    await fs.writeFile(head, JSON.stringify({ payload: { id: 'changed-head' } })); // CHANGE
    await server.process(); assert.equal(await fs.readFile(head, 'utf8'), original); assert.equal(remembered, checks + 1); // CHANGE
    await fs.unlink(head); await server.process(); assert.equal(await fs.readFile(head, 'utf8'), original); assert.equal(remembered, checks + 2); // CHANGE
    await fs.unlink(head); // CHANGE
    assert.deepEqual(await f.createPort(f.bob).process(), []); assert.equal(await fs.readFile(head, 'utf8'), original); assert.equal((await f.bob.store.snapshot()).sequence, before); // CHANGE
    await assert.rejects(fs.stat(path.join(f.directory, 'source-replies')), { code: 'ENOENT' }); // CHANGE
}); // CHANGE

test('a participant cannot issue internal source commands with another garden coordinator proof and offline calls do not wait for reconnect', async t => { // NEW
    const f = await sourcePortFixture(t); // NEW
    await assert.rejects(f.server.authority(f.alice.anchor), /current originating coordinator/); // NEW
    f.online(false); await assert.rejects(f.client.authority(f.bob.anchor), { code: 'EXCHANGE_OFFLINE' }); f.online(true); // NEW
    await assert.rejects(fs.stat(path.join(f.directory, 'source-requests', f.bob.anchor.shareId + '.json')), { code: 'ENOENT' }); // NEW
}); // NEW

test('application private runtime restores accepted registrations and exchanges encrypted messages after restart and community departure', async t => { // NEW
    const f = await runtimeFixture(t), first = await f.enqueue('runtime-first'); // NEW
    assert.equal((await f.settle(first)).status, 'accepted'); assert.equal((await f.origin.read()).history.thread.count, 1); // NEW
    assert.ok(f.routes.every(route => route.kind === 'exchange' && route.devices.includes(f.alice.deviceId) && route.devices.includes(f.bob.deviceId))); // NEW
    for (const source of Object.values(f.gardens)) { assert.equal((await source.store.snapshot()).xml.includes('PRIVATE runtime message'), false); await source.associate('unbind', { communityId: 'community' }); } // NEW
    await f.restart(); const second = await f.enqueue('runtime-after-departure'); assert.equal((await f.settle(second)).status, 'accepted'); // NEW
    assert.equal((await f.origin.read()).history.thread.count, 2); // NEW
    const before = (await f.alice.store.snapshot()).sequence; await f.restart(); await f.settle(second); assert.equal((await f.origin.read()).history.thread.count, 2); assert.equal((await f.alice.store.snapshot()).sequence, before); // NEW
}); // NEW

test('private policy reads disclose current agreement scope only to the freshly authenticated requesting endpoint and reuse exact encrypted outcomes', async t => { // NEW
    const f = await channelFixture(t), endpoint = await f.bob.transport.endpoint(), wrapper = signRecord({ schema: 6, shareId: f.canvas.shareId, diagramId: f.canvas.diagramId, id: 'private-policy-read', deviceId: f.bob.deviceId, userId: 'bob', sessionId: 'exchange', kind: 'exchange-policy-read', nonce: 'member-policy-challenge', replyEndpoint: endpoint }, f.bob.keys.privateKey); // NEW
    const submission = await f.peer.enqueue(wrapper), owner = f.createOwner(); assert.deepEqual(await owner.process(), []); // NEW
    const ciphertext = await f.reply(submission), response = await f.bob.transport.open(ciphertext, 'exchange-channel-trade'); // NEW
    assert.deepEqual(response.agreement, f.agreement); assert.equal(response.state, 'accepted'); assert.equal(verifySeedChannelPolicy(await f.preparePolicy(response.policy), response.agreement, 'member-policy-challenge').members.some(member => member.identityId === 'bob'), true); // NEW
    assert.equal(await f.alice.transport.open(ciphertext, 'exchange-channel-trade'), null); assert.equal(f.executions(), 0); assert.equal((await f.origin.read()).history.thread.count, 0); // NEW
    const sequence = (await f.alice.store.snapshot()).sequence; await f.peer.enqueue(wrapper); await f.createOwner().process(); assert.deepEqual(await f.reply(submission), ciphertext); assert.equal((await f.alice.store.snapshot()).sequence, sequence); // NEW
    const badKey = signRecord({ ...endpoint.payload, exchangeKey: { ...endpoint.payload.exchangeKey, d: 'private-key-field' } }, f.bob.keys.privateKey), bad = await f.peer.enqueue(signRecord({ ...wrapper.payload, id: 'invalid-policy-endpoint', replyEndpoint: badKey }, f.bob.keys.privateKey)); // NEW
    await f.createOwner().process(); assert.equal((await f.peer.outcome(bad)).status, 'rejected'); // NEW
}); // NEW

test('accepted channel registration rejects substituted bootstraps, creation through maintenance and rollback of witnessed originating positions', async t => { // NEW
    const f = await runtimeFixture(t), registrations = createExchangeRegistrations({ canvas: f.bob.canvas, store: f.bob.store, transport: f.bob.transport, isOnline: () => true }), original = (await registrations.read('trade'))[0]; // NEW
    const acceptedSequence = (await f.bob.store.snapshot()).sequence, beforeDirectory = (await f.directory.read()).state; // NEW
    await f.directory.accept(f.communityRecord(f.alice, 'details', { name: 'Updated directory', description: '', homeLocation: beforeDirectory.community.homeLocation }, beforeDirectory)); // NEW
    const freshProof = await f.directory.exportEvidence(); // NEW
    await registrations.acceptReference({ ...f.input, proof: freshProof, retainProof: target => target.retainProof(freshProof, f.directory.proofRepository, Object.values(f.gardens).map(source => ({ scope: { kind: 'project', id: source.canvas.shareId } }))) }); // NEW
    assert.equal((await f.bob.store.snapshot()).sequence, acceptedSequence); assert.deepEqual((await registrations.read('trade'))[0].communityProof, original.communityProof); // NEW: newer discovery evidence never rewrites the accepted operation's provenance.
    const changed = structuredClone(f.input.bootstrap); changed.payload.body.data = Buffer.from('unaccepted ciphertext').toString('base64'); // NEW
    await assert.rejects(registrations.acceptReference({ ...f.input, bootstrap: changed }), /accepted community directory/); // NEW
    await assert.rejects(registrations.update({ ...original, agreement: { ...original.agreement, id: 'not-registered' } }), /accepted community reference/); // NEW
    const submitted = await f.enqueue('witness-origin-progress'); assert.equal((await f.settle(submitted)).status, 'accepted'); // NEW
    const witnessed = structuredClone((await registrations.read('trade'))[0]), authority = await f.alice.store.exchangeAuthority(), originIndex = witnessed.sources.findIndex(source => source.anchor.shareId === f.alice.anchor.shareId); // CHANGE
    await f.bob.store.retainProof(authority.evidence.payload.coordination.ref, f.alice.store.proofRepository, [{ scope: { kind: 'project', id: f.alice.canvas.shareId } }]); // NEW
    witnessed.sources[originIndex] = { anchor: f.alice.anchor, evidence: authority.evidence, coordinatorEndpoint: await f.alice.transport.endpoint() }; await registrations.update(witnessed); // CHANGE: record an explicit trusted result; ordinary messages no longer challenge every remote source.
    const current = (await registrations.read('trade'))[0], priorOrigin = original.sources.find(source => source.anchor.shareId === f.alice.anchor.shareId), currentOrigin = current.sources.find(source => source.anchor.shareId === f.alice.anchor.shareId); // NEW
    assert.ok(projectAuthorityRecord(currentOrigin.evidence.payload.coordination).payload.parent.sequence > projectAuthorityRecord(priorOrigin.evidence.payload.coordination).payload.parent.sequence); // NEW
    await assert.rejects(registrations.update(original), /regressed|unrelated coordinator branch/); // NEW
}); // NEW

test('member policy client uses accepted routing and exact original peer deliveries across reopening and rejects offline or changed sessions', async t => { // NEW
    const f = await runtimeFixture(t), route = Object.values((await f.bob.store.snapshot()).exchangeRecords).find(head => head.type === 'channel').route; let active = true; // NEW
    const parameters = { route, sourceAnchor: f.bob.anchor, directory: f.channelDirectory, profile: path.join(f.root, 'runtime-member'), deviceId: f.bob.deviceId, keys: f.bob.keys, session: { identityId: 'bob' }, assertSession: () => { if (!active) throw new Error('Your identity changed.'); }, transport: f.bob.transport, isOnline: () => f.online.bob, writeAtomic, writeImmutable }; // NEW
    const client = createExchangeChannelClient(parameters); assert.deepEqual(await client.beginPolicy('client-policy-read'), { operationId: 'client-policy-read', state: 'submitted' }); // NEW
    const original = await f.peer.restore('client-policy-read'); assert.equal((await f.settle(original.submission)).status, 'accepted'); // NEW
    assert.deepEqual((await client.policyResult('client-policy-read')).agreement, f.agreement); // CHANGE // NEW
    const reopened = createExchangeChannelClient(parameters); await reopened.beginPolicy('client-policy-read'); assert.deepEqual(await f.peer.restore('client-policy-read'), original); assert.equal((await reopened.policyResult('client-policy-read')).state, 'accepted'); // NEW
    f.online.bob = false; await assert.rejects(async () => reopened.beginPolicy('not-an-offline-queue'), { code: 'EXCHANGE_OFFLINE' }); f.online.bob = true; assert.equal(await f.peer.restore('not-an-offline-queue'), null); // NEW
    active = false; await assert.rejects(async () => reopened.policyResult('client-policy-read'), /identity changed/); active = true; // NEW
    let entered, release; const reached = new Promise(resolve => { entered = resolve; }), blocked = new Promise(resolve => { release = resolve; }), endpoint = f.bob.transport.endpoint; // NEW
    const cancelled = createExchangeChannelClient({ ...parameters, transport: { ...f.bob.transport, endpoint: async () => { entered(); await blocked; return endpoint(); } } }); // NEW
    const pending = cancelled.beginPolicy('cancelled-before-delivery'); await reached; cancelled.cancel(); release(); await assert.rejects(pending, { code: 'EXCHANGE_OFFLINE' }); assert.equal(await f.peer.restore('cancelled-before-delivery'), null); // NEW
}); // NEW

/** A bounded scan during request publication must leave a separate window for the exact reply. */ // CHANGE
test('private policy reply can be read after a slow publication scan', async t => { // CHANGE
    const f = await runtimeFixture(t), route = Object.values((await f.bob.store.snapshot()).exchangeRecords).find(head => head.type === 'channel').route; // CHANGE
    let elapsed = 0; // CHANGE
    const client = createExchangeChannelClient({ // CHANGE
        route, sourceAnchor: f.bob.anchor, directory: f.channelDirectory, profile: path.join(f.root, 'runtime-member'), deviceId: f.bob.deviceId, keys: f.bob.keys, // CHANGE
        session: { identityId: 'bob' }, assertSession: () => {}, transport: f.bob.transport, isOnline: () => f.online.bob, writeAtomic, writeImmutable, // CHANGE
        monotonic: () => elapsed, timeoutMs: 10000, // CHANGE
        onPublish: async files => { // CHANGE
            const slot = JSON.parse(await fs.readFile(files[0], 'utf8')).payload; // CHANGE
            if (slot.proposal.payload.kind === 'exchange-policy-read') elapsed += 10000; // CHANGE: simulate time spent in a scan before observing any reply.
            await f.settle(slot); // CHANGE
        } // CHANGE
    }); // CHANGE
    f.cleanup(() => { client.cancel(); return client.drain(); }); // CHANGE
    await client.beginMember({ id: 'after-slow-scan', kind: 'message', target: 'trade', data: { text: 'The original policy reply arrived.' } }, 'after-slow-scan-delivery'); // CHANGE
    assert.equal((await client.memberResult('after-slow-scan-delivery')).state, 'accepted'); // CHANGE
    assert.equal(elapsed, 10000); // CHANGE
}); // CHANGE

test('member client sends private messages, captures bounded thread reads, synchronizes read progress and resolves exact outcomes through the application runtime', async t => { // NEW
    const f = await runtimeFixture(t), route = Object.values((await f.bob.store.snapshot()).exchangeRecords).find(head => head.type === 'channel').route; // NEW
    const client = createExchangeChannelClient({ route, sourceAnchor: f.bob.anchor, directory: f.channelDirectory, profile: path.join(f.root, 'runtime-member'), deviceId: f.bob.deviceId, keys: f.bob.keys, session: { identityId: 'bob' }, assertSession: () => {}, transport: f.bob.transport, isOnline: () => f.online.bob, writeAtomic, writeImmutable }); // NEW
    f.cleanup(() => { client.cancel(); return client.drain(); }); // CHANGE
    async function command(id, kind, data = {}) { await client.beginMember({ id, kind, target: 'trade', data }, 'delivery-' + id); await f.settle((await f.peer.restore('delivery-' + id)).submission); return client.memberResult('delivery-' + id); } // NEW
    assert.equal((await command('client-message', 'message', { text: 'Private member-client message' })).state, 'accepted'); // NEW
    const first = await command('client-thread-page', 'readThread', { limit: 1 }); assert.equal(first.page.entries[0].text, 'Private member-client message'); assert.ok(first.page.through); // NEW
    await command('client-next-message', 'message', { text: 'A later private message' }); // NEW
    assert.deepEqual(await command('client-thread-page', 'readThread', { limit: 1 }), first, 'an exact retry retains its captured history head'); // NEW
    const read = await command('client-read-progress', 'markRead', { history: 'thread', through: first.page.through }); assert.equal(read.readProgress.readThrough, 1); assert.equal(read.readProgress.unread, 1); // NEW
    const invalid = await command('invalid-member-cursor', 'readThread', { after: 'not-a-signed-page' }); assert.equal(invalid.state, 'rejected'); assert.equal(invalid.code, 'EXCHANGE_INVALID_CURSOR'); // NEW
    const current = await command('client-agreement-read', 'readAgreement'); assert.equal(current.agreement.id, 'trade'); assert.equal(JSON.stringify(current).includes('mxGraphModel'), false); // NEW
    const exact = await command('client-exact-outcome', 'lookupOperation', { operationId: 'client-message' }); assert.equal(exact.lookup.state, 'accepted'); assert.equal(exact.lookup.result.operationId, 'client-message'); assert.match(exact.lookup.intentDigest, /^[a-f0-9]{64}$/); assert.equal(exact.agreement, undefined); // CHANGE
    const unknown = await command('client-missing-outcome', 'lookupOperation', { operationId: 'not-yet-submitted' }); // CHANGE
    assert.deepEqual(unknown.lookup, { operationId: 'not-yet-submitted', state: 'unknown' }); assert.deepEqual(unknown.agreement, current.agreement); // CHANGE
    for (const field of ['localApprovals', 'sourceCoverage', 'transferEvidence', 'receiptEvidence', 'amendmentWork']) assert.equal(Object.hasOwn(unknown.agreement, field), false); // CHANGE
    await assert.rejects(client.beginMember({ id: 'client-message', kind: 'message', target: 'trade', data: { text: 'Changed contents' } }, 'delivery-client-message'), /different contents/); // NEW
}); // NEW

test('source request timeout and restart reuse the unresolved ciphertext before accepting its exact reply', async t => { // CHANGE
    const f = await sourcePortFixture(t), source = f.agreement.gardens.find(row => row.anchor.shareId === f.bob.anchor.shareId); // CHANGE
    const filename = path.join(f.directory, 'source-requests', f.bob.anchor.shareId + '.json'), operation = { kind: 'lookup', termsDigest: f.termsDigest, operationId: 'delayed-exact-outcome' }; // CHANGE
    await assert.rejects(f.createPort(f.alice, { timeoutMs: 60 }).request(source, operation), { code: 'EXCHANGE_OFFLINE' }); // CHANGE
    const original = await fs.readFile(filename, 'utf8'), restarted = f.createPort(f.alice); // CHANGE
    const result = await withSourcePolling(f.server, () => restarted.request(source, operation)); // CHANGE
    assert.equal(result.state, 'unknown'); assert.equal(await fs.readFile(filename, 'utf8'), original); // CHANGE
}); // CHANGE

test('delayed cached source reply recovers after the authority floor advances', async t => { // CHANGE
    const f = await sourcePortFixture(t), source = f.agreement.gardens.find(row => row.anchor.shareId === f.bob.anchor.shareId), operation = { kind: 'lookup', termsDigest: f.termsDigest, operationId: 'late-cache' }; // CHANGE
    const filename = path.join(f.directory, 'source-requests', f.bob.anchor.shareId + '.json'); // CHANGE
    await assert.rejects(f.createPort(f.alice, { timeoutMs: 60 }).request(source, operation), { code: 'EXCHANGE_OFFLINE' }); // CHANGE
    const original = JSON.parse(await fs.readFile(filename, 'utf8')); // CHANGE
    let entered, release; const writing = new Promise(resolve => { entered = resolve; }), blocked = new Promise(resolve => { release = resolve; }); // CHANGE
    const server = f.createPort(f.bob, { writeImmutable: async (file, value, options) => { if (file.includes('source-reply-archive')) { entered(); await blocked; } return writeImmutable(file, value, options); } }); // CHANGE
    const serving = server.process(); // CHANGE
    try { // CHANGE
        await Promise.race([writing, serving.then(items => { throw Error('The stale reply did not reach publication: ' + JSON.stringify(items)); })]); // CHANGE
        await correctStock(f.bob, 90, 'after-cached-source-response'); // CHANGE
        const nonce = 'newer-source-floor'; f.proofs.set(f.bob.anchor.shareId, verifyExchangeAuthorityResponse(await f.bob.transport.exchangeAuthority({ shareId: f.bob.anchor.shareId, nonce }), { anchor: f.bob.anchor, nonce })); await server.publishEvidence(f.proofs.get(f.bob.anchor.shareId)); // CHANGE: the newer accepted floor includes its original immutable authority closure. // CHANGE
        const publications = []; // CHANGE
        const restarted = f.createPort(f.alice, { onPublish: async () => { // CHANGE
            const request = JSON.parse(await fs.readFile(filename, 'utf8')); publications.push(request); // CHANGE
            if (publications.length === 1) { release(); assert.deepEqual(await serving, []); } // CHANGE: publish the held reply before the restarted client reads it.
            else assert.deepEqual(await server.process(), []); // CHANGE: deliver the fresh reply without a host scheduling dependency.
        } }); // CHANGE
        assert.equal((await restarted.request(source, operation)).state, 'unknown'); // CHANGE
        assert.equal(publications.length, 2); assert.deepEqual(publications[0], original); // CHANGE
        assert.notEqual(publications[1].payload.id, original.payload.id); // CHANGE
        const opened = await f.bob.transport.open(publications[1].payload.message, 'exchange-source-' + digest(f.agreement.id)); // CHANGE
        assert.deepEqual(opened, { garden: source.garden, operation }); // CHANGE
    } finally { release(); await serving; } // CHANGE
}); // CHANGE

test('same-process source calls retain fresh evidence in each owning project without sibling-cache fallback', async t => { // NEW
    const f = await sourcePortFixture(t), at = Date.now(), hour = Math.floor(at / 3600000) * 3600000; // NEW
    for (const source of [f.alice, f.bob]) await source.store.acceptUptimeReport(signRecord({ version: 1, kind: 'coordination-uptime', shareId: source.canvas.shareId, diagramId: source.canvas.diagramId, deviceId: source.deviceId, sequence: 1, at, buckets: [{ hour, up: Math.min(1000, at - hour), covered: Math.min(1000, at - hour) }] }, source.keys.privateKey)); // NEW
    const origin = (await f.alice.store.exchangeAuthority()).evidence, before = await Promise.all([f.alice.store.snapshot(), f.bob.store.snapshot()]); // NEW
    await assert.rejects(f.bob.store.proofRepository.readRecord(origin.payload.coordination.ref), { code: 'PROOF_PENDING' }); // NEW
    const provider = { proofRepository: f.bob.store.proofRepository, retainProof: (ref, source, origins, budget) => f.bob.store.retainProof(ref, source, origins, budget), authority: nonce => f.bob.transport.exchangeAuthority({ shareId: f.bob.canvas.shareId, nonce }), operate() { throw new Error('An authority request cannot apply stock effects.'); } }; // NEW
    const port = f.createPort(f.alice, { localSource: async anchor => anchor.shareId === f.bob.canvas.shareId ? provider : null }); // NEW
    const result = await port.authority(f.bob.anchor); // NEW
    await f.bob.store.proofRepository.readRecord(origin.payload.coordination.ref); await f.alice.store.proofRepository.readRecord(result.evidence.payload.coordination.ref); // NEW
    assert.deepEqual((await Promise.all([f.alice.store.snapshot(), f.bob.store.snapshot()])).map(state => state.sequence), before.map(state => state.sequence)); // NEW
}); // NEW
