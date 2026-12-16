/** Exercise participant signatures without admitting the requesting identity to the community. */ // NEW
import test from 'node:test';
import assert from 'node:assert/strict';
import { phoneParticipant } from './helpers/phone-participant.mjs';
import { canonical, digest } from '../src/main/trellis-share-protocol.js';
import { decideInquiry, inquiryId, inquiryInbox, inquiryScope } from '../src/main/trellis-offer-inquiries.js'; // CHANGE
import { createMemberMessageArchive, applyMemberMessageRecord, memberConversationId } from '../src/main/trellis-member-messages.js'; // NEW
import { writeImmutable } from '../src/main/trellis-file-persistence.js'; // NEW
import { attentionCount } from '../android-companion/www/field-community.js'; // NEW
import { communityStorage } from '../android-companion/www/field-community-store.js';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { requiredCoordinatorExtensions } from '../src/main/trellis-coordinator-policy.js';

test('a nonmember resumes their introduction after restart without polling departed empty inboxes', async () => {
    const { db, nativeCall, session, client } = await phoneParticipant('http://127.0.0.1');
    const store = communityStorage(db, nativeCall, session);
    const initial = await store.load(), saved = structuredClone(initial);
    const listing = communityId => ({ anchor: 'anchor', entry: { communityId } });
    saved.communities.gone = { listing: listing('gone'), status: 'left' };
    saved.inquiries = {
        gone: { listing: listing('gone'), rows: [] },
        offer: { listing: listing('offer'), rows: [], refreshAfter: Date.now() }
    };
    await store.commit(initial, saved, () => {});
    await client.refreshPending();
    await client.refreshPending();
    const jobs = Object.values((await client.view()).requests);
    assert.deepEqual(jobs.map(job => [job.operation, job.listing.entry.communityId]), [['inquiry-inbox', 'offer']]);
});

test('public inquiries bind one request and publisher, survive withdrawal and never grant membership', async t => { // CHANGE
    const wire = globalThis.TrellisMobileCommunity, identity = globalThis.TrellisIdentityProtocol;
    const phone = await phoneParticipant('http://127.0.0.1'), owner = await phoneParticipant('http://127.0.0.1', null, null, 'publisher-device'); // CHANGE
    const requester = phone.account.identityId, publisher = owner.account.identityId;
    const sender = await phone.client.ready(), recipient = await owner.client.ready();
    const anchor = 'anchor', communityId = 'community', offerId = 'offer', publication = digest(canonical([communityId, offerId]));
    const id = inquiryId(communityId, offerId, requester, publisher);
    const state = { community: { id: communityId }, gardens: [], members: new Set([publisher]),
        explicitMembers: { [publisher]: { devices: [{ deviceId: recipient.deviceId, publicKey: recipient.endpoint.payload.publicKey }] } },
        publications: { [publication]: { listed: true, revision: 1, offerId, publisherIdentityId: publisher } },
        exchangeListings: { [offerId]: { owner: publisher } } };
    const reduced = await identity.reduceEvents(phone.account.authorityRecords, requester);
    const identityProof = { version: 2, identityId: requester, genesisHash: await wire.hash(identity.canonical(reduced.genesis.payload)), records: reduced.records };
    const common = { version: 1, kind: 'offer-inquiry', communityId, anchor, requester, publisher, offerId };
    async function introduce(requestId) {
        const introduction = await wire.seal({ text: 'Hello' }, [sender.endpoint, recipient.endpoint], 'inquiry-' + id + '-' + requestId, sender.endpoint, sender.sign, 3);
        return sender.sign({ ...common, action: 'introduce', id: requestId, textLength: 5, revision: 1, identityProof,
            endpoint: sender.endpoint, publisherEndpoint: recipient.endpoint, introduction });
    }
    const answer = (action, requestId = 'first') => recipient.sign({ ...common, action, requestId, id: action, endpoint: recipient.endpoint });
    const first = await introduce('first'), other = await introduce('second');
    const pending = decideInquiry(state, anchor, first);
    assert.equal(pending.receipt.status, 'pending');
    assert.equal(requiredCoordinatorExtensions(pending.state).offerInquiries, 1);
    assert.equal(decideInquiry(pending.state, anchor, first).duplicate, true);
    assert.throws(() => decideInquiry(pending.state, anchor, other), /already exists/);
    assert.equal(inquiryInbox(pending.state, publisher, sender.endpoint).length, 0);
    const [preview] = inquiryInbox(pending.state, publisher, recipient.endpoint);
    const local = { communities: {}, inquiries: { one: { rows: [preview, preview] } } }; // NEW
    assert.equal(attentionCount(local, publisher), 1);
    assert.equal(attentionCount(local, requester), 0);
    assert.equal((await owner.client.decrypt(preview.introduction)).text, 'Hello');
    assert.equal(JSON.stringify(preview).includes('Hello'), false);
    const wrong = await sender.sign({ ...common, action: 'accept', requestId: 'first', id: 'wrong', endpoint: sender.endpoint });
    assert.throws(() => decideInquiry(pending.state, anchor, wrong), /Publisher/);
    const accept = await answer('accept'), accepted = decideInquiry(pending.state, anchor, accept);
    assert.equal(accepted.receipt.status, 'accepted');
    assert.equal(accepted.state.members.has(requester), false);
    assert.deepEqual(accepted.state.gardens, []);
    const withdrawn = { ...accepted.state, publications: {} };
    const [history] = inquiryInbox(withdrawn, requester, sender.endpoint);
    assert.equal(history.status, 'accepted'); assert.equal(history.available, false);
    const revoked = { ...withdrawn, explicitMembers: { ...withdrawn.explicitMembers, [requester]: { devices: [] } } };
    assert.throws(() => decideInquiry({ ...state, explicitMembers: revoked.explicitMembers }, anchor, first), /device was removed/);
    assert.throws(() => decideInquiry({ ...pending.state, explicitMembers: revoked.explicitMembers }, anchor, accept), /device was removed/);
    assert.deepEqual(inquiryInbox(revoked, requester, sender.endpoint), []);
    assert.deepEqual(inquiryInbox(revoked, publisher, recipient.endpoint), []);
    assert.throws(() => inquiryScope(revoked, anchor, id, 'unused'), /device was removed/);
    assert.deepEqual(inquiryInbox({ ...withdrawn, archived: true }, requester, sender.endpoint), []);
    assert.equal(decideInquiry(withdrawn, anchor, accept).duplicate, true);
    assert.throws(() => decideInquiry({ ...pending.state, publications: {} }, anchor, accept), /withdrawn/);
    assert.throws(() => decideInquiry({ ...state, exchangeListings: {} }, anchor, first), /withdrawn/);
    const declined = decideInquiry(pending.state, anchor, await answer('decline'));
    assert.equal(declined.receipt.status, 'declined');
    const again = decideInquiry(declined.state, anchor, other);
    assert.throws(() => decideInquiry(again.state, anchor, accept), /pending/);
    const blocked = decideInquiry(again.state, anchor, await answer('block', 'second'));
    const third = await introduce('third');
    assert.throws(() => decideInquiry(blocked.state, anchor, third), /unavailable/);
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-inquiry-')); // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-inquiry-')); await fs.rm(root, { recursive: true, force: true }); });
    assert.throws(() => inquiryScope(pending.state, anchor, id, root), /unavailable/);
    const scope = inquiryScope(withdrawn, anchor, id, root);
    const listing = { anchor, inquiryId: id, entry: { communityId, id: publication } };
    const message = await phone.client.send({ listing, context: scope }, scope.participants, 'Still available?');
    await phone.client.poll().catch(() => {}); // NEW: the fixture has no remote service. Inspect the durable signed intent.
    const job = (await phone.client.view()).requests[message];
    assert.equal(job.body.input.inquiryId, id);
    const archive = createMemberMessageArchive({ directory: scope.directory, writeImmutable });
    const prepared = await archive.prepare(scope.state, job.body.input.intent, scope.group, scope.members, Date.now());
    assert.throws(() => applyMemberMessageRecord({}, prepared, { kind: 'community', id: communityId, anchor }, scope.members), /intent/);
    const applied = applyMemberMessageRecord({}, prepared, scope.group, scope.members);
    const page = await archive.page(applied.memberMessagesRoot, memberConversationId(scope.group, scope.participants));
    assert.equal((await owner.client.decrypt(page.messages[0].envelope)).text, 'Still available?');
    assert.equal(withdrawn.memberMessagesRoot, undefined);
});
