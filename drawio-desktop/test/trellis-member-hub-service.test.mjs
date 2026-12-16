/** Two native profiles share encrypted files; UI locking must not stop previously authorized delivery. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import { createMemberHubService } from '../src/main/trellis-member-hub-service.js'; // NEW
import { messageJpeg } from './helpers/message-photo.mjs'; // NEW
import { phoneParticipant } from './helpers/phone-participant.mjs'; // NEW
import { decideInquiry, inquiryScope } from '../src/main/trellis-offer-inquiries.js'; // NEW
import { canonical, digest } from '../src/main/trellis-share-protocol.js'; // NEW

test('desktop publisher reads a signed phone introduction and accepts only a two-person conversation', async t => { // NEW
    const f = await fixture(t), [alice] = f.profiles; f.online();
    const phone = await phoneParticipant('http://127.0.0.1', null, () => { throw Error('Offline'); });
    const entry = { id: 'community', genesisHash: 'anchor' }, group = { kind: 'community', id: entry.id, anchor: entry.genesisHash };
    const offerId = 'offer', publication = digest(canonical([entry.id, offerId])), preview = { listed: true, id: publication,
        communityId: entry.id, offerId, revision: 1, publisherIdentityId: 'alice' };
    const endpoint = await alice.native.communities.endpoint(), members = f.roster().slice(0, 1);
    const listing = { entry: preview, anchor: group.anchor }, target = { endpoint, revision: 1 };
    await assert.rejects(phone.client.inquire(listing, 'introduce', target, '   '), /Introduce/);
    const requestId = await phone.client.inquire(listing, 'introduce', target, 'I grow tomatoes.');
    const intent = (await phone.client.view()).requests[requestId].body.input.intent;
    const source = { community: entry, gardens: [], members: new Set(['alice']), explicitMembers: { alice: members[0] },
        publications: { [publication]: preview }, exchangeListings: { offer: { owner: 'alice' } } };
    let state = decideInquiry(source, group.anchor, intent).state;
    const directory = path.join(f.root, 'inquiry-community');
    const context = () => ({ directory, entry, group, members, state, owner: true, available: true, name: 'Community',
        coordinator: endpoint.payload, daemon: alice.native, inquire: async record => {
            const result = decideInquiry(state, group.anchor, record); state = result.state; return result.receipt;
        }, commit: async (intent, id) => {
            const scope = inquiryScope(state, group.anchor, id, directory);
            const archive = createMemberMessageArchive({ directory: scope.directory, writeImmutable });
            const prepared = await archive.prepare(scope.state, intent, scope.group, scope.members, Date.now());
            if (!prepared.duplicate) state.offerInquiries[id].archive = applyMemberMessageRecord(scope.state, prepared, scope.group, scope.members);
            return { state };
        } });
    alice.native.communities.current = async () => context();
    alice.options.communities.memberContexts = async () => [context()];
    const open = alice.native.communities.open;
    alice.native.communities.open = async () => { throw Error('Unreadable introduction'); };
    const unreadable = (await alice.service.inbox({ refresh: true })).rows.find(row => row.kind === 'offer-inquiry');
    assert.equal(unreadable.readable, false);
    await assert.rejects(alice.service.answerInquiry({ ...unreadable, action: 'accept' }), /inquiry changed/);
    alice.native.communities.open = open;
    const pending = (await alice.service.inbox({ refresh: true })).rows.filter(row => row.kind === 'offer-inquiry');
    assert.equal(pending.length, 1); assert.equal(pending[0].detail, 'I grow tomatoes.');
    assert.deepEqual(await alice.service.answerInquiry({ ...pending[0], action: 'accept' }), { state: 'accepted' });
    const rows = (await alice.service.inbox({ refresh: true })).rows;
    assert.equal(rows.some(row => row.kind === 'offer-inquiry'), false);
    const thread = rows.find(row => row.label === 'Offer inquiry');
    assert.deepEqual(thread.participants, ['alice', phone.account.identityId].sort());
    await alice.service.send({ groupKey: thread.groupKey, conversationId: thread.id, participants: thread.participants, text: 'Hello from desktop.' });
    await alice.service.poll(); await alice.service.poll();
    const scope = inquiryScope(state, group.anchor, pending[0].id, directory);
    const page = await createMemberMessageArchive({ directory: scope.directory, writeImmutable }).page(scope.state.memberMessagesRoot, thread.id);
    assert.equal((await phone.client.decrypt(page.messages[0].envelope)).text, 'Hello from desktop.');
    assert.equal(state.members.has(phone.account.identityId), false);
});

test('desktop drafts survive restart with encrypted photos, reject stale writers and clear only the queued revision', async t => {
    const f = await fixture(t), [alice, bob] = f.profiles;
    await alice.service.summary(); await bob.service.summary();
    const args = { groupKey: f.groupKey, conversationId: memberConversationId(f.group), participants: null };
    const photos = [{ dataUrl: messageJpeg, thumbnail: messageJpeg }];
    const text = 'Private desktop caption';
    const draft = change => alice.service.messageDraft({ ...args, change });
    const first = await draft({ expected: null, text: '', photos });
    const second = await draft({ expected: first.revision, text });
    await assert.rejects(draft({ expected: first.revision, text: '', photos: [] }), /changed in another window/);
    await assert.rejects(draft({ expected: second.revision, text, photos: [{ dataUrl: 'invalid' }] }), /Normalize/);
    const dir = path.join(alice.options.directory, 'drafts');
    const files = async () => (await fs.readdir(dir, { recursive: true })).filter(name => name.endsWith('.json'));
    assert.equal((await files()).length, 3);
    for (const name of await files()) {
        const bytes = await fs.readFile(path.join(dir, name), 'utf8');
        assert.ok(!bytes.includes(text) && !bytes.includes(messageJpeg));
    }
    await alice.service.stop(); alice.service = createMemberHubService(alice.options);
    assert.deepEqual(await draft(), { ...second, text, photos });
    assert.equal(await bob.service.messageDraft(args), null);
    await assert.rejects(alice.service.messageDraft({ ...args, expectedIdentityId: 'bob' }), /identity changed/);
    const submit = revision => alice.service.send({ ...args, text, photos, operationId: revision, draftRevision: revision });
    const third = await draft({ expected: second.revision, text: text + '!' });
    f.online();
    await submit(second.revision);
    assert.equal((await draft()).text, text + '!');
    await draft({ expected: third.revision, text: '', photos: [] });
    assert.equal(await draft(), null);
    assert.equal((await files()).length, 0);
    const last = await draft({ expected: null, text, photos });
    await submit(last.revision);
    assert.equal((await files()).length, 0);
    assert.equal(await draft(), null);
    // Leave the committed draft on disk to reproduce death before the cleanup call.
    const interrupted = await draft({ expected: null, text, photos });
    await alice.service.send({ ...args, text, photos, operationId: interrupted.revision });
    assert.equal((await files()).length, 3);
    await alice.service.stop(); alice.service = createMemberHubService(alice.options);
    assert.equal(await draft(), null);
    assert.equal((await files()).length, 0);
});

test('desktop photo-only messages preserve both encrypted objects during text edits and deny deleted downloads', async t => { // NEW
    const f = await fixture(t), [alice, bob] = f.profiles; f.online(); await alice.service.summary(); await bob.service.summary();
    const args = { groupKey: f.groupKey, conversationId: memberConversationId(f.group), participants: null };
    const send = { ...args, operationId: 'send-photo', text: '', photos: [{ dataUrl: messageJpeg, thumbnail: messageJpeg }] };
    await alice.service.send(send);
    for (let i = 0; i < 3; i++) { await alice.service.poll(); await bob.service.poll(); }
    await alice.service.send(send);
    const page = await bob.service.conversation(args), [message] = page.messages;
    assert.equal(page.messages.length, 1); assert.equal(message.photoCount, 1);
    const photo = thumbnail => bob.service.conversation({ ...args, photo: { id: message.id, index: 0, thumbnail } });
    assert.equal((await photo(true)).dataUrl, messageJpeg);
    const target = { ...args, messageId: message.id, expectedVersion: message.version };
    const lease = await alice.service.beginEdit({ ...target, operationId: 'edit-photo' }, 'photo-window');
    await alice.service.edit({ ...target, sessionId: lease.sessionId, operationId: 'save-photo', text: 'Added a caption.' }, 'photo-window');
    await bob.service.poll(); assert.equal((await photo(false)).dataUrl, messageJpeg);
    await alice.service.remove({ ...args, messageId: message.id, operationId: 'delete-photo' });
    await alice.service.poll(); await bob.service.poll();
    await assert.rejects(photo(false), /unavailable/);
});

test('encrypted event references reach recipients, survive text edits and retry without duplicate messages', async t => { // NEW
    const f = await fixture(t), [alice, bob] = f.profiles; f.online(); await alice.service.summary(); await bob.service.summary();
    const args = { groupKey: f.groupKey, conversationId: memberConversationId(f.group), participants: null }; // CHANGE
    const references = [{ label: 'View event', reference: { kind: 'event', projectId: 'diagram', eventId: 'course-offering' } }], input = { ...args, operationId: 'linked-announcement', text: 'Join our garden course.', references };
    await alice.service.send(input); for (let i = 0; i < 3; i++) { await alice.service.poll(); await bob.service.poll(); }
    const page = await bob.service.conversation(args); assert.deepEqual(page.messages[0].references, references);
    await alice.service.send(input); await alice.service.poll(); assert.equal((await alice.service.conversation(args)).messages.length, 1);
    const target = { ...args, messageId: page.messages[0].id, expectedVersion: page.messages[0].version }, lease = await alice.service.beginEdit({ ...target, operationId: 'linked-edit' }, 'event-window');
    await alice.service.edit({ ...target, sessionId: lease.sessionId, operationId: 'linked-edit-save', text: 'Updated course details.' }, 'event-window');
    await bob.service.poll(); assert.deepEqual((await bob.service.conversation(args)).messages[0].references, references);
}); // NEW

test('project backup requests appear once for admins and disappear after a decision or device removal', async t => { // NEW
    const f = await fixture(t), [alice, bob, admin] = f.profiles; f.online(); // NEW
    const users = { usersEnabled: true, users: [{ id: 'a', name: 'Alice', portableIdentityId: 'alice' }, { id: 'b', name: 'Bob', portableIdentityId: 'bob' }, { id: 'admin', name: 'Admin', portableIdentityId: 'admin', admin: true }] }; // NEW
    f.setXml('<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + JSON.stringify(users).replaceAll('"', '&quot;') + '"><mxCell parent="0"/></object></root></mxGraphModel>'); // NEW
    const request = { id: 'backup-bob', deviceId: 'bob', userId: 'b', status: 'pending', at: f.time() }; // NEW
    f.setCoordination({ requests: { bob: request } }); // NEW
    assert.equal((await admin.service.inbox({ groupKey: f.groupKey })).rows.filter(item => item.kind === 'coordination').length, 1); // NEW
    assert.equal((await alice.service.inbox({ groupKey: f.groupKey })).rows.filter(item => item.kind === 'coordination').length, 0); // NEW
    assert.equal((await bob.service.inbox({ groupKey: f.groupKey })).rows.filter(item => item.kind === 'coordination').length, 0); // NEW
    f.setCoordination({ requests: { bob: { ...request, status: 'approved' } } }); await admin.service.poll(); // NEW
    assert.equal((await admin.service.inbox({ groupKey: f.groupKey })).rows.filter(item => item.kind === 'coordination').length, 0); // NEW
    f.setCoordination({ requests: { bob: request } }); f.remove('bob'); await admin.service.poll(); // NEW
    assert.equal((await admin.service.inbox({ groupKey: f.groupKey })).rows.filter(item => item.kind === 'coordination').length, 0); // NEW
}); // NEW
import { createMemberMessageArchive, applyMemberMessageRecord, memberGroupKey, memberConversationId } from '../src/main/trellis-member-messages.js'; // NEW
import { createCommunityTransport } from '../src/main/trellis-community-transport.js'; // NEW
import { writeAtomic, writeImmutable } from '../src/main/trellis-syncthing-service.js'; // NEW

test('named conversations survive restart, allow another participant to rename, and do not create unread activity', async t => { // NEW
    const f = await fixture(t), [alice, bob, admin] = f.profiles; await Promise.all(f.profiles.map(person => person.service.summary())); // NEW
    const conversation = await alice.service.startConversation({ groupKey: f.groupKey, participants: ['bob'] }), input = { groupKey: f.groupKey, conversationId: conversation.id, participants: conversation.participants }; // NEW
    const submitted = await alice.service.send({ ...input, operationId: 'named-send', text: 'Hello', name: 'Seed swap' }); assert.equal(submitted.state, 'queued'); // NEW
    await alice.service.stop(); alice.service = createMemberHubService(alice.options); f.online(); for (let index = 0; index < 3; index++) for (const person of [alice, bob, admin]) await person.service.poll(); // NEW
    let page = await bob.service.conversation(input); assert.equal(page.name, 'Seed swap'); assert.equal(page.label, 'Seed swap'); assert.equal(page.participantLabel, 'alice'); assert.equal(page.nameVersion, 1); // NEW
    await assert.rejects(admin.service.conversation(input), /Private conversation/); await bob.service.markRead({ ...input, through: page.version }); const before = await bob.service.inbox({ groupKey: f.groupKey }); // NEW
    const rename = await bob.service.renameConversation({ ...input, operationId: 'bob-rename', name: 'Spring seeds', expectedNameVersion: 1 }); assert.equal(rename.state, 'queued'); // NEW
    for (let index = 0; index < 3; index++) for (const person of [alice, bob]) await person.service.poll(); page = await alice.service.conversation(input); assert.equal(page.name, 'Spring seeds'); assert.equal(page.renamedBy, 'bob'); assert.equal(page.version, 1); assert.equal(page.messages.length, 1); // NEW
    assert.equal((await bob.service.inbox({ groupKey: f.groupKey })).rows[0].unread, before.rows[0].unread); await assert.rejects(alice.service.renameConversation({ ...input, name: 'Stale', expectedNameVersion: 1 }), /name changed/); // NEW
    await alice.service.renameConversation({ ...input, name: '', expectedNameVersion: 2 }); for (let index = 0; index < 3; index++) for (const person of [alice, bob]) await person.service.poll(); assert.equal((await bob.service.conversation(input)).label, 'alice'); // NEW
}); // NEW

test('directory paging, details and cache invalidation use accepted documents and identity-bound cursors', async t => { // NEW
    const f = await fixture(t), [alice, bob] = f.profiles; // NEW
    const users = Array.from({ length: 65 }, (_, index) => ({ id: 'user-' + index, portableIdentityId: index === 0 ? 'alice' : index === 1 ? 'bob' : 'person-' + index, name: 'Person ' + String(index).padStart(2, '0'), admin: true, ...(index === 1 ? { projectProfile: { displayName: 'Person 01', aboutMe: 'Private profile' } } : {}) })); // NEW
    const xml = '<mxfile><diagram id="page"><mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + JSON.stringify({ users, invites: [] }).replace(/"/g, '&quot;') + '"><mxCell parent="0"/></object><object id="garden" garden_module="1" label="Garden"><mxCell parent="1"/></object><object id="planting" tiler_group="1" createdByUserId="user-1"><mxCell parent="garden"/></object></root></mxGraphModel></diagram></mxfile>'; // NEW
    f.setXml(xml); const first = await alice.service.directory({ groupKey: f.groupKey }); assert.equal(first.rows.length, 30); assert.equal(first.total, 65); assert.ok(first.next); assert.equal(first.rows[1].plantings, 1); assert.equal(first.rows[1].profile, undefined); assert.equal(first.rows[1].ownership, undefined); // NEW
    const next = await alice.service.directory({ groupKey: f.groupKey, after: first.next }); assert.equal(next.rows.length, 30); assert.notEqual(next.rows[0].id, first.rows[0].id); // NEW
    const detail = await alice.service.memberDetails({ groupKey: f.groupKey, memberId: 'bob' }); assert.equal(detail.member.profile.aboutMe, 'Private profile'); // NEW
    await assert.rejects(bob.service.directory({ groupKey: f.groupKey, after: first.next }), /directory changed/); // NEW
    f.setXml(xml.replace(/<object id="planting"[\s\S]*?<\/object>/, '')); await assert.rejects(alice.service.directory({ groupKey: f.groupKey, after: first.next }), /directory changed/); assert.equal((await alice.service.directory({ groupKey: f.groupKey, query: 'Person 01' })).rows[0].plantings, 0); // NEW
    alice.lock(); await assert.rejects(alice.service.memberDetails({ groupKey: f.groupKey, memberId: 'bob' }), /Locked/); // NEW
}); // NEW

test('paired devices obtain private name keys only from their frozen received conversation', async t => { // NEW
    const f = await fixture(t, true), [alice, bob, admin, phone] = f.profiles; f.online(); await alice.service.summary(); await bob.service.summary(); // CHANGE // NEW
    const conversation = await alice.service.startConversation({ groupKey: f.groupKey, participants: ['bob'] }), input = { groupKey: f.groupKey, conversationId: conversation.id, participants: conversation.participants }; await alice.service.send({ ...input, text: 'Shared history', name: 'Paired title' }); f.online(); // NEW
    for (let index = 0; index < 4; index++) { f.advance(1); for (const person of [alice, bob, phone]) await person.service.poll(); } // NEW
    let history = await phone.service.conversation(input); for (let index = 0; index < 3 && history.name !== 'Paired title'; index++) { f.advance(1); await alice.service.poll(); await phone.service.poll(); history = await phone.service.conversation(input); } assert.equal(history.name, 'Paired title', JSON.stringify({ pending: history.namePending, version: history.version, messages: history.messages.map(message => message.pendingHistory), primaryName: (await alice.service.conversation(input)).name })); // NEW
    await assert.rejects(admin.service.conversation(input), /Private conversation/); f.remove('alice'); await alice.service.poll(); await phone.service.poll(); // NEW
    await bob.service.renameConversation({ ...input, name: 'After departure', expectedNameVersion: 1 }); for (let index = 0; index < 3; index++) { f.advance(1); await alice.service.poll(); await bob.service.poll(); } await phone.service.poll(); assert.equal((await bob.service.conversation(input)).name, 'After departure'); assert.equal((await phone.service.conversation(input)).name, 'Paired title'); // NEW
}); // NEW

test('an interrupted private message mirror remains retryable without publishing partial archive bytes', async t => { // CHANGE
    const f = await fixture(t), [alice, bob] = f.profiles; await alice.service.summary(); await bob.service.summary(); // CHANGE
    const conversation = await alice.service.startConversation({ groupKey: f.groupKey, participants: ['bob'] }); // CHANGE
    await alice.service.send({ groupKey: f.groupKey, conversationId: conversation.id, participants: conversation.participants, text: 'Retry this exact message' }); // CHANGE
    f.online(); await alice.service.poll(); await alice.service.poll(); // CHANGE
    const prefix = path.join(f.root, 'bob-metadata', 'member-messages'), write = fs.writeFile; let fail = true, damaged; // CHANGE
    t.mock.method(fs, 'writeFile', async (filename, data, options) => { // CHANGE
        if (fail && String(filename).startsWith(prefix) && String(filename).includes(path.sep + 'archive' + path.sep) && String(filename).endsWith('.tmp')) { // CHANGE
            fail = false; damaged = String(filename).replace(/\.[^.]+\.tmp$/, ''); await write(filename, String(data).slice(0, 4), options); throw Object.assign(new Error('Interrupted mirror write'), { code: 'EIO' }); // CHANGE
        } // CHANGE
        return write(filename, data, options); // CHANGE
    }); // CHANGE
    await bob.service.poll(); assert.equal(fail, false); await assert.rejects(fs.stat(damaged), { code: 'ENOENT' }); // CHANGE
    await bob.service.poll(); const page = await bob.service.conversation({ groupKey: f.groupKey, conversationId: conversation.id, participants: conversation.participants }); // CHANGE
    assert.equal(page.messages.length, 1); assert.equal(page.messages[0].text, 'Retry this exact message'); // CHANGE
}); // CHANGE

async function fixture(t, paired = false) { // CHANGE // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-member-hub-')), profiles = []; // CHANGE
    t.after(async () => { await Promise.all(profiles.map(profile => profile.service.stop())); assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-member-hub-')); return fs.rm(root, { recursive: true, force: true }); });
    const group = { kind: 'project', id: 'garden', anchor: 'trusted-genesis' }, groupKey = memberGroupKey(group), shared = path.join(root, 'shared');
    let state = { xml: '<mxfile><diagram id="page"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>' }, members = [], available = false, paused = false, clock = Date.now(); // CHANGE
    const archive = createMemberMessageArchive({ directory: shared, writeImmutable }); // CHANGE
    for (const id of ['alice', 'bob', 'admin', ...(paired ? ['alice-phone'] : [])]) { // CHANGE
        const identityId = id === 'alice-phone' ? 'alice' : id;
        const pair = crypto.generateKeyPairSync('ed25519'), keys = { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }, profile = path.join(root, id), aes = crypto.randomBytes(32);
        const transport = createCommunityTransport({ profile, userDataPath: profile, initialize: async () => {}, deviceId: () => id, keys: () => keys, writeAtomic, writeImmutable });
        if (id !== 'alice-phone') members.push({ id, name: id, devices: [{ deviceId: id, publicKey: keys.publicKey }] }); // CHANGE
        let current = { identityId, username: identityId, generation: 1 }; // CHANGE
        const native = { communities: { ...transport, async memberContext(input) {
            if (id === 'alice-phone') throw Object.assign(Error('This paired device has no project folder'), { code: 'MEMBER_OFFLINE' }); // NEW
            if (input.intent) { assert.equal(id, 'alice'); const record = await archive.prepare(state, input.intent, group, members, clock); if (!record.duplicate) state = applyMemberMessageRecord(state, record, group, members); } // CHANGE
            return { group, directory: shared, state, members, available: available && !paused, ...(paused ? { availabilityReason: 'sharing-paused' } : {}), owner: id === 'alice', coordinator: { deviceId: 'alice', publicKey: profiles[0].keys.publicKey } }; // CHANGE
        } } };
        const identities = { session: () => current, async requireSession() { if (!current) throw Error('Locked'); }, transport: async () => native, metadataRoot: () => path.join(root, identityId + '-metadata'), ...(paired ? { state: async () => ({ devices: profiles.filter(item => item.identityId === identityId).map(item => ({ syncthingId: item.id, sharingPublicKey: item.keys.publicKey })) }) } : {}) };
        const library = { catalog: async () => id === 'alice-phone' ? [] : [{ diagramId: 'garden', shareId: 'source', name: 'Garden' }], communitySource: async () => ({ daemon: native }) };
        const protect = text => { const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', aes, iv), body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]); return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64'); };
        const unprotect = text => { const bytes = Buffer.from(text, 'base64'), cipher = crypto.createDecipheriv('aes-256-gcm', aes, bytes.subarray(0, 12)); cipher.setAuthTag(bytes.subarray(12, 28)); return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8'); };
        const notices = [], diagnostics = [], options = { now: () => clock, notify: target => notices.push(target), onDiagnostic: entry => diagnostics.push(entry), identities, library, communities: { memberContexts: async () => [], listRequests: async () => ({ requests: [] }) }, exchange: { inbox: async () => ({ rows: [], complete: true }) }, directory: path.join(profile, 'local'), protect, unprotect }; // CHANGE
        profiles.push({ id, identityId, keys, native, options, notices, diagnostics, service: createMemberHubService(options), lock() { current = null; }, unlock() { current = { identityId, username: identityId, generation: (current?.generation || 1) + 1 }; } }); // CHANGE
    }
    t.after(async () => { await Promise.all(profiles.map(profile => profile.service.stop())); }); // NEW
    return { root, group, groupKey, profiles, time: () => clock, advance: ms => { clock += ms; }, roster: () => structuredClone(members), setXml: xml => { state = { ...state, xml }; }, setCoordination: coordination => { state = { ...state, coordination, headHash: crypto.createHash('sha256').update(JSON.stringify(coordination)).digest('hex') }; clock += 5000; }, setReviews: changeReviews => { state = { ...state, changeReviews }; }, online: () => { available = true; }, pause: value => { paused = value; }, remove: id => { members = members.filter(person => person.id !== id); }, restore: person => { members.push(person); } }; // CHANGE: source pause is independent of coordinator connectivity.
} // NEW

test('intentional project pauses retain unread chat, exclude fresh delivery, and do not conceal proof failures', async t => { // CHANGE
    const f = await fixture(t), [alice, bob] = f.profiles; f.online(); await alice.service.summary(); await bob.service.summary(); // CHANGE
    const args = { groupKey: f.groupKey, conversationId: memberConversationId(f.group) }; // CHANGE
    await alice.service.send({ ...args, text: 'Known before the pause' }); await alice.service.poll(); await bob.service.poll(); // CHANGE
    assert.equal((await bob.service.summary()).count, 1); f.pause(true); f.advance(60000); await bob.service.poll(); // CHANGE
    const paused = await bob.service.summary(); assert.equal(paused.count, 1); assert.equal(paused.complete, true); // CHANGE
    await bob.service.poll(); assert.equal(bob.diagnostics.filter(entry => entry.code === 'SOURCE_EXCLUDED').length, 1); // CHANGE: repeated paused checks are not repeated source failures.
    const sent = await alice.service.send({ ...args, text: 'Queued while paused' }); await alice.service.poll(); // CHANGE
    assert.equal((await alice.service.operationStatus({ operationId: sent.operationId })).state, 'queued'); // CHANGE
    const original = bob.native.communities.memberContext; bob.native.communities.memberContext = async () => { throw Object.assign(Error('Invalid proof'), { code: 'INVALID_PROOF' }); }; // CHANGE
    await bob.service.poll(); assert.equal((await bob.service.summary()).complete, false); // CHANGE
    assert.ok(bob.diagnostics.some(entry => entry.code === 'INVALID_PROOF')); // CHANGE
    bob.native.communities.memberContext = original; f.pause(false); for (let cycle = 0; cycle < 3; cycle++) { await alice.service.poll(); await bob.service.poll(); } // CHANGE: receipt acceptance and mirrored history settle through the existing worker passes.
    assert.equal((await bob.service.summary()).complete, true); assert.equal((await bob.service.conversation(args)).messages.length, 2); // CHANGE
    f.pause(true); f.remove('bob'); await bob.service.poll(); assert.equal((await bob.service.summary()).count, 0); // CHANGE
}); // CHANGE

test('offline queue is encrypted, survives restart, and sends while its UI identity is locked', async t => { // NEW
    const f = await fixture(t), [alice, bob] = f.profiles;
    await alice.service.summary(); await bob.service.summary();
    const conversation = await alice.service.startConversation({ groupKey: f.groupKey, participants: ['bob'] });
    const args = { groupKey: f.groupKey, conversationId: conversation.id, participants: conversation.participants, text: 'Confidential queued message' };
    const queued = await alice.service.send(args); await alice.service.poll();
    assert.equal((await alice.service.operationStatus({ operationId: queued.operationId })).state, 'queued');
    const stored = await fs.readFile(path.join(alice.options.directory, 'outbox.json'), 'utf8'); assert.ok(!stored.includes(args.text));
    await alice.service.stop(); alice.service = createMemberHubService(alice.options); alice.lock(); f.online();
    await alice.service.poll(); await alice.service.poll(); await bob.service.poll();
    const page = await bob.service.conversation({ groupKey: f.groupKey, conversationId: conversation.id, participants: conversation.participants });
    assert.equal(page.messages[0].text, args.text);
    assert.equal((await bob.service.inbox()).count, 1);
    await bob.service.markRead({ groupKey: f.groupKey, conversationId: conversation.id, through: page.version });
    assert.equal((await bob.service.inbox()).count, 0);
    await assert.rejects(f.profiles[2].service.conversation({ groupKey: f.groupKey, conversationId: conversation.id, participants: conversation.participants }), /Private/);
    alice.unlock(); assert.equal((await alice.service.operationStatus({ operationId: queued.operationId })).state, 'accepted');
}); // NEW

test('muted chats stay unread inside Messages and revoked queued sends never become new messages', async t => { // NEW
    const f = await fixture(t), [alice, bob] = f.profiles; await alice.service.summary(); await bob.service.summary();
    const conversationId = memberConversationId(f.group);
    await bob.service.setMuted({ groupKey: f.groupKey, conversationId, muted: true });
    await alice.service.send({ groupKey: f.groupKey, conversationId, text: 'Waiting for connection' });
    f.remove('alice'); f.online(); await alice.service.poll(); await bob.service.poll();
    const page = await bob.service.conversation({ groupKey: f.groupKey, conversationId }); assert.equal(page.messages.length, 0);
    await assert.rejects(bob.service.summary({ expectedIdentityId: 'alice' }), /identity/);
}); // NEW

/** Real ciphertext is delivered to a paired device through the identity archive, without granting project access. */ // NEW
test('paired devices receive owned history keys and synchronize read/mute preferences', async t => { // NEW
    const f = await fixture(t, true), [alice, bob, , phone] = f.profiles; f.online();
    await alice.service.summary(); await bob.service.summary();
    const conversationId = memberConversationId(f.group), args = { groupKey: f.groupKey, conversationId, text: 'Private identity archive copy' };
    const sent = await bob.service.send(args); await bob.service.poll(); await alice.service.poll(); await bob.service.poll(); await alice.service.poll();
    assert.equal((await bob.service.operationStatus({ operationId: sent.operationId })).state, 'accepted');
    await phone.service.poll(); let page = await phone.service.conversation({ groupKey: f.groupKey, conversationId });
    assert.equal(page.canSend, false); assert.equal(page.messages[0].pendingHistory, true);
    await alice.service.poll(); page = await phone.service.conversation({ groupKey: f.groupKey, conversationId });
    assert.equal(page.messages[0].text, args.text); assert.equal(page.messages[0].pendingHistory, false);
    await phone.service.setMuted({ groupKey: f.groupKey, conversationId, muted: true }); await alice.service.poll();
    let inbox = await alice.service.inbox(); assert.equal(inbox.count, 0); assert.equal(inbox.rows[0].unread, true); assert.equal(inbox.rows[0].muted, true);
    await phone.service.markRead({ groupKey: f.groupKey, conversationId, through: page.version }); await alice.service.poll();
    inbox = await alice.service.inbox(); assert.equal(inbox.rows[0].unread, false);
}); // NEW

test('departure freezes received history and rejoining restores private messages sent during absence', async t => { // NEW
    const f = await fixture(t), [alice, bob] = f.profiles; f.online(); await alice.service.summary(); await bob.service.summary();
    const conversation = await alice.service.startConversation({ groupKey: f.groupKey, participants: ['bob'] });
    const args = { groupKey: f.groupKey, conversationId: conversation.id, participants: conversation.participants };
    const send = async text => { await alice.service.send({ ...args, text }); await alice.service.poll(); await alice.service.poll(); await bob.service.poll(); };
    await send('Before departure'); const person = f.roster().find(person => person.id === 'bob');
    f.remove('bob'); await bob.service.poll(); await send('During absence');
    let page = await bob.service.conversation(args); assert.equal(page.archived, true); assert.equal(page.canSend, false); assert.equal(page.messages.length, 1);
    f.restore({ ...person, devices: person.devices.map(device => ({ ...device, membershipEpoch: 1 })) }); await bob.service.poll();
    page = await bob.service.conversation(args); assert.equal(page.archived, false); assert.equal(page.messages.length, 2); assert.equal(page.messages[1].pendingHistory, true);
    await alice.service.poll(); page = await bob.service.conversation(args); assert.equal(page.messages[1].text, 'During absence');
    assert.equal((await bob.service.inbox()).count, 1);
}); // NEW

test('management and workflow attention come from accepted Users policy and unresolved proposal items', async t => { // NEW
    const f = await fixture(t), [alice, bob] = f.profiles; f.online();
    const users = { usersEnabled: true, users: [{ id: 'a', portableIdentityId: 'alice', name: 'Alice', admin: true }, { id: 'b', portableIdentityId: 'bob', name: 'Bob' }], accessRequests: [{ id: 'request', scopeCellId: 'bed', requesterUserId: 'b', status: 'pending', createdAt: 1 }], accessMessages: [{ id: 'response', scopeCellId: 'bed', requesterUserId: 'b', decision: 'approved', readAt: 0 }] };
    const log = { version: 1, requests: [{ id: 'pending', changes: [{ entityId: 'one' }] }, { id: 'completed', changes: [{ entityId: 'two' }] }], decisions: [{ proposalId: 'completed', items: ['two'] }] };
    const attr = value => JSON.stringify(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;');
    f.setXml('<mxfile><diagram id="garden-page"><mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + attr(users) + '"><mxCell parent="0"/></object><object id="bed" garden_module="1" trellis_owner_user_id="a" trellis_reference_proposals_json="' + attr(log) + '"><mxCell parent="1" vertex="1"/></object></root></mxGraphModel></diagram></mxfile>');
    const manager = await alice.service.inbox(), member = await bob.service.inbox();
    assert.equal(manager.canManageAccess, true); assert.equal(member.canManageAccess, false);
    assert.equal(manager.count, 2); assert.equal(manager.rows.filter(row => row.kind === 'reference').length, 1); assert.equal(manager.rows.find(row => row.kind === 'access').route.pageId, 'garden-page');
    assert.equal(member.count, 1); assert.equal(member.rows.find(row => row.kind === 'access').id.endsWith(':response'), true);
}); // NEW

test('rejection notices survive reconnection, respect editor identity, and use one desktop alert per batch', async t => { // NEW
    const f = await fixture(t), [alice, bob] = f.profiles; f.online(); // NEW
    const users = { usersEnabled: true, users: [{ id: 'a', portableIdentityId: 'alice', name: 'Alice' }, { id: 'b', portableIdentityId: 'bob', name: 'Bob', admin: true }] }; // NEW
    const xml = '<mxfile><diagram id="garden-page"><mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + JSON.stringify(users).replaceAll('"', '&quot;') + '"><mxCell parent="0"/></object></root></mxGraphModel></diagram></mxfile>'; f.setXml(xml); // NEW
    await alice.service.summary(); await bob.service.summary(); await alice.service.notificationPreferences({ desktop: true }); await alice.service.poll(); // NEW
    const notice = { id: 'review-batch', userId: 'a', reviewerName: 'Bob', reason: 'Keep the original planting.', at: f.time(), readAt: 0, decisionIds: ['decision-1'], reviewIds: ['edit-1'], items: [{ key: '["garden-page","planting"]' }] }; // NEW
    f.setReviews({ version: 1, revision: 1, notifications: [notice] }); await alice.service.poll(); // NEW
    const inbox = await alice.service.inbox(); const row = inbox.rows.find(row => row.kind === 'change-rejection'); assert.ok(row); assert.ok(row.unread); assert.equal(row.detail, 'Bob: Keep the original planting.'); assert.equal(row.route.notificationId, notice.id); // NEW
    assert.equal((await bob.service.inbox()).rows.some(row => row.kind === 'change-rejection'), false); assert.equal(alice.notices.length, 1); assert.equal(alice.notices[0].workflow.kind, 'change-rejection'); // NEW
    f.setReviews({ version: 1, revision: 2, notifications: [{ ...notice, decisionIds: ['decision-1', 'decision-2'] }] }); await alice.service.poll(); assert.equal(alice.notices.length, 1); // NEW
    alice.lock(); f.setReviews({ version: 1, revision: 3, notifications: [{ ...notice, readAt: f.time() }] }); alice.unlock(); await alice.service.refresh(); // NEW
    assert.equal((await alice.service.inbox()).rows.find(row => row.kind === 'change-rejection').unread, false); // NEW
    await alice.service.stop(); alice.service = createMemberHubService(alice.options); const reopened = await alice.service.inbox({ refresh: true }); assert.equal(reopened.rows.find(row => row.kind === 'change-rejection').detail, row.detail); // NEW
}); // NEW

test('desktop alerts default off, announce a new conversation, and respect muting without clearing unread', async t => { // NEW
    const f = await fixture(t), [alice, bob] = f.profiles; f.online(); await alice.service.summary(); await bob.service.summary();
    assert.equal((await alice.service.notificationPreferences()).desktop, false);
    await alice.service.notificationPreferences({ desktop: true }); await alice.service.poll();
    const conversation = await bob.service.startConversation({ groupKey: f.groupKey, participants: ['alice'] }), args = { groupKey: f.groupKey, conversationId: conversation.id, participants: conversation.participants };
    const deliver = async text => { await bob.service.send({ ...args, text }); await bob.service.poll(); await alice.service.poll(); await bob.service.poll(); await alice.service.poll(); };
    await deliver('First new private conversation'); assert.equal(alice.notices.length, 1); assert.equal(alice.notices[0].conversationId, conversation.id); assert.equal(alice.notices[0].text, undefined);
    await alice.service.setMuted({ ...args, muted: true }); await deliver('Muted arrival');
    assert.equal(alice.notices.length, 1); const inbox = await alice.service.inbox(); assert.equal(inbox.count, 0); assert.equal(inbox.rows.find(row => row.id === conversation.id).unread, true);
}); // NEW

test('new members receive earlier shared history and reading an older version leaves a later arrival unread', async t => { // NEW
    const f = await fixture(t), [alice, bob, newcomer] = f.profiles, person = f.roster().find(person => person.id === 'admin'); f.remove('admin'); f.online();
    await alice.service.summary(); await bob.service.summary(); const conversationId = memberConversationId(f.group), args = { groupKey: f.groupKey, conversationId };
    const send = async text => { await alice.service.send({ ...args, text }); await alice.service.poll(); await alice.service.poll(); };
    await send('Before you joined'); f.restore(person); await newcomer.service.summary();
    let page = await newcomer.service.conversation(args); assert.equal(page.messages[0].pendingHistory, true);
    await alice.service.poll(); page = await newcomer.service.conversation(args); assert.equal(page.messages[0].text, 'Before you joined');
    await send('Newer arrival'); await newcomer.service.poll(); await newcomer.service.markRead({ ...args, through: 1 });
    assert.equal((await newcomer.service.inbox()).count, 1);
    const latest = await newcomer.service.conversation(args); await newcomer.service.markRead({ ...args, through: latest.version }); assert.equal((await newcomer.service.inbox()).count, 0);
}); // NEW

test('a failed protected write never reports a durable queued send and permits the same operation to retry', async t => { // NEW
    const f = await fixture(t), [alice] = f.profiles; await alice.service.stop(); let failWrite = true;
    alice.service = createMemberHubService({ ...alice.options, protect: text => { if (failWrite) throw Object.assign(Error('Storage unavailable'), { code: 'EIO' }); return alice.options.protect(text); } });
    await alice.service.summary(); const args = { groupKey: f.groupKey, conversationId: memberConversationId(f.group), operationId: 'durable-send', text: 'Keep this until stored' };
    await assert.rejects(alice.service.send(args), /Storage unavailable/); assert.equal((await alice.service.operationStatus({ operationId: args.operationId })).state, 'unknown');
    failWrite = false; assert.equal((await alice.service.send(args)).state, 'queued');
    const stored = await fs.readFile(path.join(alice.options.directory, 'outbox.json'), 'utf8'); assert.ok(!stored.includes(args.text));
}); // NEW

/** Real signed delivery confirms edit leases through the same native queue as message content. */ // CHANGE
test('native edit sessions bind windows, survive service restart, and reset time only on acceptance', async t => {
    const f = await fixture(t), [alice, bob] = f.profiles; f.online(); await alice.service.summary(); await bob.service.summary();
    const args = { groupKey: f.groupKey, conversationId: memberConversationId(f.group) };
    await alice.service.send({ ...args, text: 'Original' }); await alice.service.poll(); await alice.service.poll(); await bob.service.poll();
    const original = (await alice.service.conversation(args)).messages[0], target = { ...args, messageId: original.id, expectedVersion: original.version };
    await bob.service.markRead({ ...args, through: original.version });
    await bob.service.notificationPreferences({ desktop: true }); await bob.service.poll(); // CHANGE: establish an alert baseline before lease activity.
    f.advance(299000);
    await assert.rejects(alice.service.beginEdit({ ...target, operationId: 'no-native-window', windowId: 'forged-window' }), /Invalid/);
    const lease = await alice.service.beginEdit({ ...target, operationId: 'native-edit-start' }, 'window-a');
    assert.equal(lease.state, 'accepted'); assert.equal(lease.remainingMs, 1000);
    await assert.rejects(alice.service.beginEdit({ ...target, operationId: 'second-window' }, 'window-b'), /elsewhere/);
    await assert.rejects(alice.service.renewEdit({ ...target, sessionId: lease.sessionId, operationId: 'forged-renew', windowId: 'window-a' }, 'window-b'), /session changed/);
    const duplicate = await alice.service.beginEdit({ ...target, operationId: 'native-edit-start' }, 'window-a'); assert.equal(duplicate.sessionId, lease.sessionId);
    f.advance(20000); await alice.service.renewEdit({ ...target, sessionId: lease.sessionId, operationId: 'native-edit-renew' }, 'window-a');
    await bob.service.poll(); const paused = await bob.service.conversation(args); assert.equal(paused.version, original.version); assert.equal(paused.messages[0].acceptedAt, original.acceptedAt); assert.equal((await bob.service.inbox()).count, 0); assert.equal(bob.notices.length, 0); // CHANGE
    await alice.service.stop(); alice.service = createMemberHubService(alice.options); await alice.service.summary();
    assert.equal((await alice.service.conversation(args)).messages[0].editSession.id, lease.sessionId);
    f.advance(10000);
    const edit = { ...target, sessionId: lease.sessionId, operationId: 'native-edit-save', text: 'Confirmed correction' };
    assert.equal((await alice.service.edit(edit, 'window-a')).state, 'accepted');
    const saved = (await alice.service.conversation(args)).messages[0]; assert.equal(saved.text, edit.text); assert.equal(saved.editUntil, f.time() + 300000); assert.equal(saved.editSession, null);
    f.advance(10000); await alice.service.edit(edit, 'window-a'); assert.equal((await alice.service.conversation(args)).messages[0].editUntil, saved.editUntil);
    await bob.service.poll(); assert.equal((await bob.service.inbox()).count, 1);
}); // CHANGE

test('cancel resumes remaining time and an expired native session needs a new generation', async t => {
    const f = await fixture(t), [alice] = f.profiles; f.online(); await alice.service.summary();
    const args = { groupKey: f.groupKey, conversationId: memberConversationId(f.group) };
    await alice.service.send({ ...args, text: 'Original' }); await alice.service.poll(); await alice.service.poll();
    const original = (await alice.service.conversation(args)).messages[0], target = { ...args, messageId: original.id, expectedVersion: original.version };
    f.advance(10000); const lease = await alice.service.beginEdit({ ...target, operationId: 'begin-cancel' }, 'window');
    f.advance(5000); await alice.service.endEdit({ ...target, sessionId: lease.sessionId, operationId: 'cancel-edit' }, 'window');
    let message = (await alice.service.conversation(args)).messages[0]; assert.equal(message.editUntil, original.editUntil + 5000);
    const second = await alice.service.beginEdit({ ...target, operationId: 'begin-expiry' }, 'window');
    f.advance(30000); await assert.rejects(alice.service.renewEdit({ ...target, sessionId: second.sessionId, operationId: 'late-renew' }, 'window'), /session expired/);
    message = (await alice.service.conversation(args)).messages[0]; assert.equal(message.editUntil, original.editUntil + 35000);
    const replacement = await alice.service.beginEdit({ ...target, operationId: 'new-generation' }, 'window'); assert.notEqual(replacement.sessionId, second.sessionId);
    await assert.rejects(alice.service.endEdit({ ...target, sessionId: second.sessionId, operationId: 'late-release' }, 'window'), /session changed/);
    alice.lock(); await assert.rejects(alice.service.renewEdit({ ...target, sessionId: replacement.sessionId }, 'window'), /Locked/);
}); // CHANGE


test('a legacy coordinator cannot grant a pause and receives an actionable upgrade error', async t => {
    const f = await fixture(t), [alice] = f.profiles; f.online(); await alice.service.summary();
    const args = { groupKey: f.groupKey, conversationId: memberConversationId(f.group) }; await alice.service.send({ ...args, text: 'Original' }); await alice.service.poll(); await alice.service.poll();
    const message = (await alice.service.conversation(args)).messages[0], context = alice.native.communities.memberContext;
    alice.native.communities.memberContext = async input => { if (input.intent?.payload.version === 2) throw Error('Invalid message intent.'); return context(input); };
    await assert.rejects(alice.service.beginEdit({ ...args, messageId: message.id, expectedVersion: message.version, operationId: 'unsupported-edit' }, 'window'), /Update Trellis on the coordinator/);
    assert.equal((await alice.service.conversation(args)).messages[0].editSession, null);
}); // CHANGE
