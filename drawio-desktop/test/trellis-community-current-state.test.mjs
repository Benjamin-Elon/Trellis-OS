import { SYNC_PROTOCOL } from '../src/main/trellis-share-protocol.js'; // NEW: fixtures follow the active participant contract.
/** Community checkpoints preserve domain authorization while ordinary reads remain independent of archives. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import crypto from 'node:crypto'; // NEW
import { phoneParticipant } from './helpers/phone-participant.mjs'; // CHANGE
import { messageJpeg } from './helpers/message-photo.mjs'; // NEW
import { readPhoto, storePhoto } from '../src/main/trellis-message-photos.js'; // NEW
import '../drawio/src/main/webapp/js/trellis-content-policy.js'; // NEW
import { createProofRepository } from '../src/main/trellis-proof-repository.js'; // NEW
import { storeProjectAuthority, appendProjectAuthority } from '../src/main/trellis-project-proof-authority.js'; // NEW
import { projectAuthorityRecord } from '../src/main/trellis-coordinator-policy.js'; // NEW
import { readCommunityProof } from '../src/main/trellis-community-proof-reader.js'; // NEW
import { hostingFixture } from './helpers/hosting-fixture.mjs'; // NEW
import { writeImmutable as durableImmutable } from '../src/main/trellis-file-persistence.js'; // NEW
import { signRecord, digest, canonical } from '../src/main/trellis-share-protocol.js'; // CHANGE
import { createCommunityTransport } from '../src/main/trellis-community-transport.js'; // NEW
import { applyCommunityDecision, reduceCommunity, communityHash } from '../src/main/trellis-community-protocol.js'; // NEW
import { createCommunityCurrentState, verifyCommunityEvidence } from '../src/main/trellis-community-current-state.js'; // CHANGE
import { coordinatorReadiness } from '../src/main/trellis-coordinator-policy.js'; // CHANGE
import { exportPublicProof, createPublicProofVerifier } from '../src/main/trellis-public-proof.js'; // NEW
import { createMobileGateway } from '../src/main/trellis-mobile-gateway.js'; // NEW
import { hostedMobileGateway } from '../src/main/trellis-hosted-mobile.js'; // NEW
import { createPublicCatalog } from '../src/main/trellis-public-catalog.js'; // NEW
import { createExchangeHttpServer, createExchangeBroker } from '../src/main/trellis-exchange-broker.js'; // CHANGE
import { createInvitationExchanges } from '../src/main/trellis-invitation-exchanges.js'; // NEW
import { communityAdmissionResult } from '../src/main/trellis-community-membership.js'; // NEW
import { attentionCount, createCommunityClient } from '../android-companion/www/field-community.js'; // CHANGE
import { memberPrincipals, createMemberMessageArchive } from '../src/main/trellis-member-messages.js'; // NEW
import { decideInquiry, inquiryInbox, inquiryScope } from '../src/main/trellis-offer-inquiries.js';

/** Replace only coordinator-attested garden capabilities through a real incremental directory decision. */ // NEW
async function exchangeAuthority(f, capabilities, gardenId = 'module') { // NEW
    const before = (await f.store.read()).state, previous = before.evidence.get(f.anchor.shareId); // NEW
    const proof = signRecord({ ...previous.payload, revision: previous.payload.revision + 1, exchangeScopes: [{ identityId: 'identity', gardenId, pageId: '', capabilities }] }, f.keys.privateKey); // NEW
    const p = f.record('exchange-authority-' + proof.payload.revision, 'evidence-refresh', {}, before.clock + 1, before.heads).payload; // NEW
    await f.store.accept(signRecord({ ...p, evidenceHashes: [communityHash(proof)] }, f.keys.privateKey), [proof]); // NEW
    return (await f.store.read()).state; // NEW
} // NEW

function seedAdvertisement(overrides = {}) { // NEW
    const garden = { diagramId: 'diagram', gardenId: 'module' }; // NEW
    return { id: 'seed-offer', type: 'offer', garden, listing: { id: 'seed-offer', communityId: 'community', garden, cropRef: 'carrot', seeds: 50, owner: 'identity', terms: { kind: 'sale', price: { amount: 0 } }, area: 'North district', ...overrides } }; // NEW
} // NEW

async function fixture(t, overrides = {}) { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-community-current-')); // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-community-current-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const pair = crypto.generateKeyPairSync('ed25519'), keys = { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }; // NEW
    const member = { deviceId: 'device', userId: 'user', publicKey: keys.publicKey }, anchor = { shareId: 'garden', diagramId: 'diagram', genesisCoordinatorPublicKey: keys.publicKey }; // NEW
    const authority = signRecord({ version: 1, kind: 'project-authority', shareId: 'garden', diagramId: 'diagram', deviceId: 'device', parent: { epoch: 'initial-device', sequence: 0, hash: '0'.repeat(64) }, checkpointId: '1'.repeat(64), membershipVersion: 1, members: [member], candidates: [] }, keys.privateKey); // CHANGE
    const projectSource = createProofRepository({ directory: path.join(root, '.trellis', 'proofs'), scope: { kind: 'project', id: 'garden' }, writeImmutable: durableImmutable }), coordination = await storeProjectAuthority(projectSource, authority); // NEW
    const proofs = createProofRepository({ directory: path.join(root, '.trellis', 'proofs'), scope: { kind: 'community', id: 'community' }, writeImmutable: durableImmutable, authorizeOrigin: async ({ ref }) => ref.scope.kind === 'project' && ref.scope.id === 'garden' }); // NEW
    const proof = signRecord({ schema: 3, contractRevision: SYNC_PROTOCOL.contractRevision, kind: 'garden-evidence', descriptor: { shareId: 'garden', diagramId: 'diagram', membershipVersion: 1, coordinatorPublicKey: keys.publicKey }, revision: 1, coordination, members: [{ identityId: 'identity', userId: 'user', admin: true, devices: [member] }], binding: { communityId: 'community', generation: 'generation' }, name: 'Garden' }, keys.privateKey); // CHANGE
    const record = (id, kind, data, clock, parents) => signRecord({ schema: 3, contractRevision: SYNC_PROTOCOL.contractRevision, id, communityId: 'community', authorDeviceId: 'device', actorIdentityId: 'identity', clock, parents, kind, data: { ...(['create', 'details'].includes(kind) ? { homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' } } : {}), ...data } }, keys.privateKey); // NEW
    const genesis = record('genesis', 'create', { name: 'Community', description: '', evidence: proof, anchor }, 1, []), genesisHash = communityHash(genesis); // NEW
    const writeAtomic = async (filename, text) => { await fs.mkdir(path.dirname(filename), { recursive: true }); const temporary = filename + '.tmp'; await fs.writeFile(temporary, text); await fs.rename(temporary, filename); }; // NEW
    const writeImmutable = durableImmutable; // NEW
    const parameters = { communityId: 'community', genesisHash, coordinatorDeviceId: 'device', coordinatorPublicKey: keys.publicKey, deviceId: 'device', keys, directory: root, profile: path.join(root, 'private'), writeAtomic, writeImmutable, proofs, capabilities: { communities: true }, ...overrides }; // NEW
    const create = extra => createCommunityCurrentState({ ...parameters, canvas: { shareId: 'community', diagramId: 'community', coordinatorDeviceId: 'device', coordinatorPublicKey: keys.publicKey, genesis }, ...extra }), store = create(); await store.initialize(genesis); // NEW
    return { root, keys, proof, authority, projectSource, anchor, genesis, genesisHash, record, store, create, parameters }; // NEW
} // NEW

test('public preview consent verifies through selected accepted facts without exporting private metadata', async t => { // NEW
    const f = await fixture(t), before = (await f.store.read()).state;
    await f.store.accept(f.record('public-consent', 'member-publication', { listed: true, entry: { city: 'Test home' } }, before.clock + 1, before.heads));
    const entry = { id: 'community', genesisHash: f.genesisHash, genesis: f.genesis, anchor: f.anchor }, ref = await f.store.exportEvidence({ publicationIds: ['community'] });
    const bundle = await exportPublicProof(ref, entry, f.parameters.proofs);
    const exchange = await globalThis.TrellisIdentityProtocol.keyPair('ECDH'), route = signRecord({ schema: 3, kind: 'community-endpoint', deviceId: 'device', publicKey: f.keys.publicKey, exchangeKey: exchange.publicKey }, f.keys.privateKey);
    const verified = await createPublicProofVerifier({ directory: path.join(f.root, 'catalog-verification') })({ entry, publicationId: 'community', route, ...bundle });
    assert.equal(verified.entry.title, 'Community'); assert.equal(verified.entry.listed, true);
    assert.deepEqual(verified.bootstrap, { id: 'community', genesisHash: f.genesisHash }); assert.equal('members' in verified.entry, false);
    await assert.rejects(createPublicProofVerifier({ directory: path.join(f.root, 'catalog-reject') })({ entry, publicationId: 'missing-consent', route, ...bundle }));
}); // NEW

test('a phone-created identity discovers, joins and exchanges private ciphertext through the actual coordinator adapter', t => phoneExchange(t, false)); // CHANGE
test('never-listed phone mail survives offline restart and a signed handoff to an authorized hosted worker', t => phoneExchange(t, false, true)); // NEW
test('public offer inquiry crosses the broker and survives withdrawal and checkpoint restart without membership',
    t => phoneExchange(t, false, false, true));
if (process.env.TRELLIS_USB_SERIAL) test('physical Android USB exchange', t => phoneExchange(t, true)); // NEW

/** Both clients must pass the same desktop transport, membership and message archive. */ // NEW
async function phoneExchange(t, physical, privateRoute = false, inquiryOnly = false) {
    const f = await fixture(t, { capabilities: { communities: true, handoff: true, takeover: true } }), mobile = globalThis.TrellisMobileCommunity; // CHANGE
    const setup = [['open-policy', 'member-policy', { policy: { admission: privateRoute ? 'invitation' : 'open', inviters: 'administrators' } }]]; // CHANGE
    if (!privateRoute) setup.push(['public-preview', 'member-publication', { listed: true, entry: { city: 'Test home' } }]);
    for (const [id, kind, data] of setup) { const current = (await f.store.read()).state; await f.store.accept(f.record(id, kind, data, current.clock + 1, current.heads)); }
    const entry = { id: 'community', genesisHash: f.genesisHash, genesis: f.genesis, anchor: f.anchor }; // CHANGE
    const transport = createCommunityTransport({ ...f.parameters, userDataPath: f.root, initialize: async () => {}, deviceId: () => 'device', keys: () => f.keys }); // NEW
    const ownerEndpoint = await transport.endpoint(); // NEW
    let brokerOffset = 0; // NEW: expire only broker retention, never manipulate the domain clock.
    const catalog = createPublicCatalog({ root: path.join(f.root, 'public'), now: () => Date.now() + brokerOffset, authorizePublication: createPublicProofVerifier({ directory: path.join(f.root, 'public-proof') }) });
    const broker = await createExchangeBroker({ root: path.join(f.root, 'links') }); t.after(() => broker.stop()); // NEW
    let interactionTime = 0; // NEW: advance only the HTTP limiter for simulated user interaction time. USB runs at real speed.
    const server = createExchangeHttpServer({ broker, catalog, now: () => Date.now() + interactionTime });
    // Signing can occupy the same Node event loop as this loopback server. Close
    // idle connections explicitly in teardown instead of racing a client reuse.
    if (!physical) server.keepAliveTimeout = 0;
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
    async function exchangePass(client) {
        for (let attempt = 0; ; attempt++) {
            try { await client.poll(); await gateway.poll(); await client.poll(); return; }
            catch (error) {
                // A socket reset must resume the durable operation, never recreate it.
                if (attempt || !['ECONNRESET','UND_ERR_SOCKET'].includes(error.cause?.code)) throw error;
                t.diagnostic('Resuming the queued operation after ' + error.cause.code);
            }
        }
    }
    const baseUrl = 'http://127.0.0.1:' + server.address().port, directory = path.join(f.root, 'member-messages');
    await fs.mkdir(path.join(directory, 'endpoints'), { recursive: true }); await fs.writeFile(path.join(directory, 'endpoints', 'device.json'), canonical(ownerEndpoint));
    let grants = 0; // NEW
    const nativeOwner = { communities: {
        endpoint: transport.endpoint, open: transport.open, seal: transport.seal, sign: transport.sign, // CHANGE: exercise the desktop cryptographic boundary.
        memberGrant: async (...args) => { grants++; return transport.memberGrant(...args); }, // CHANGE: exercise the real key distribution path.
        current: ({ selection }) => f.store.exportEvidence(selection), proofRepositoryFor: async () => f.parameters.proofs
    } };
    const contexts = async () => { const state = (await f.store.read()).state; const members = memberPrincipals(state, null, 'community'); return [{ entry, name: state.community.name, state, members, group: { kind: 'community', id: entry.id, anchor: entry.genesisHash }, directory, owner: true, available: true, coordinator: { deviceId: 'device', publicKey: f.keys.publicKey }, daemon: nativeOwner, async commit(intent) { const current = (await f.store.read()).state, archive = createMemberMessageArchive({ directory, writeImmutable: durableImmutable }), prepared = await archive.prepare(current, intent, this.group, memberPrincipals(current, null, 'community'), Date.now()); if (!prepared.duplicate) { const record = f.record('delivery-' + intent.payload.operationId, 'member-message-record', {}, current.clock + 1, current.heads); await f.store.accept(signRecord({ ...record.payload, actorIdentityId: null, memberMessage: prepared }, f.keys.privateKey)); } } }]; };
    const communities = { memberContexts: contexts, async deliverMembershipRequest({ request, at }) { // CHANGE
        const current = (await f.store.read()).state, record = f.record('join-' + request.payload.id, 'member-request', { request, at }, current.clock + 1, current.heads);
        const receipt = await f.store.receipt(record.payload.id) || await f.store.accept(signRecord({ ...record.payload, actorIdentityId: null }, f.keys.privateKey));
        return { state: communityAdmissionResult((await f.store.read()).state, request, receipt), entry };
    } };
    const gateway = createMobileGateway({ identities: { session: () => ({ identityId: 'identity' }) }, communities, directory: path.join(f.root, 'gateway'), baseUrl, allowLoopback: true, protect: async text => text, unprotect: async text => text, onError: error => { throw error; } }); t.after(() => gateway.stop());
    if (inquiryOnly) {
        const posted = [];
        const { client, account, storage } = await phoneParticipant(baseUrl, {
            enable: async () => ({ allowed: true }), clear: async () => {},
            show: async notice => { posted.push(notice); return { posted: true }; }
        });
        const listing = seedAdvertisement();
        const accept = async (id, kind, data, extra) => {
            const state = (await f.store.read()).state;
            const record = f.record(id, kind, data, state.clock + 1, state.heads);
            await f.store.accept(extra ? signRecord({ ...record.payload, actorIdentityId: null, ...extra }, f.keys.privateKey) : record);
        };
        await exchangeAuthority(f, ['manage_seed_exchange']);
        await accept('publish-seeds', 'exchange-listing', listing);
        await accept('consent-seeds', 'member-publication', { offerId: listing.id, listed: true,
            entry: { title: 'Carrot seeds', description: 'Locally saved seeds', city: 'Test home' } });
        async function inquire(inquiry) {
            const result = decideInquiry((await f.store.read()).state, entry.genesisHash, inquiry);
            if (!result.duplicate) await accept('inquiry-' + result.receipt.hash, 'offer-inquiry-record', {}, { inquiry });
            return result.receipt;
        }
        communities.memberContexts = async () => {
            const [ctx] = await contexts();
            return [{ ...ctx, inquire, async commit(intent, inquiryId) {
                const scope = inquiryScope((await f.store.read()).state, entry.genesisHash, inquiryId, directory);
                const archive = createMemberMessageArchive({ directory: scope.directory, writeImmutable: durableImmutable });
                const memberMessage = await archive.prepare(scope.state, intent, scope.group, scope.members, Date.now());
                if (!memberMessage.duplicate) await accept('delivery-' + intent.payload.operationId, 'member-message-record', {}, { inquiryId, memberMessage });
            } }];
        };
        const deliver = async operation => {
            const id = await operation;
            for (let pass = 0; pass < 5; pass++) {
                interactionTime += 61000;
                await exchangePass(client);
                const job = (await client.view()).requests[id];
                assert.equal(job.error || '', '');
                if (job.acknowledged) return job.result;
            }
            assert.fail('Inquiry delivery did not finish');
        };
        await gateway.poll();
        const offer = await client.detail(digest(canonical([entry.id, listing.id])));
        const target = await deliver(client.request(offer, 'inquiry-target', { offerId: listing.id, publisher: 'identity' }));
        assert.notEqual(offer.entry.revision, offer.entry.offerRevision);
        assert.equal(target.revision, offer.entry.offerRevision);
        assert.equal((await client.discovery('offers')).rows[0].offerRevision, target.revision);
        assert.deepEqual(target.endpoint, ownerEndpoint);
        const pending = await deliver(client.inquire(offer, 'introduce', target, 'Do you still have carrots?'));
        assert.equal(pending.status, 'pending');
        const [row] = inquiryInbox((await f.store.read()).state, 'identity', ownerEndpoint);
        assert.equal((await transport.memberOpen(row.introduction)).text, 'Do you still have carrots?');
        const decision = await transport.sign({ version: 1, kind: 'offer-inquiry', action: 'accept', id: crypto.randomUUID(),
            requestId: row.requestId, communityId: entry.id, anchor: entry.genesisHash, publisher: row.publisher,
            requester: row.requester, offerId: row.offerId, endpoint: ownerEndpoint });
        await fs.mkdir(path.join(directory, 'inquiry-decisions'), { recursive: true });
        await fs.writeFile(path.join(directory, 'inquiry-decisions', row.id + '.json'), canonical(decision));
        await gateway.poll();
        await accept('withdraw-seeds', 'exchange-listing', { id: listing.id, type: listing.type, garden: listing.garden, withdraw: true });
        await gateway.poll();
        await assert.rejects(client.detail(offer.entry.id), /unavailable/);
        await deliver(client.request(offer, 'inquiry-inbox'));
        const [accepted] = (await client.view()).inquiries[entry.id].rows;
        assert.equal(accepted.status, 'accepted'); assert.equal(accepted.available, false);
        const context = inquiryScope((await f.store.read()).state, entry.genesisHash, accepted.id, directory);
        const thread = { ...offer, inquiryId: accepted.id };
        const { conversationId } = await mobile.conversation(context.group, context.participants);
        const empty = await deliver(client.request(thread, 'conversation', { conversationId, participants: context.participants }));
        assert.deepEqual(empty.messages, []);
        const conversation = { listing: thread, context };
        const photos = await client.addPhotos(conversationId, [{ dataUrl: messageJpeg, thumbnail: messageJpeg }]);
        const sent = await deliver(client.send(conversation, context.participants, 'Thanks for letting me know.', undefined, photos));
        assert.equal(sent.state, 'accepted');
        await f.store.checkpoint();
        f.store = f.create();
        const restored = (await f.store.read()).state;
        assert.equal(restored.members.has(account.identityId), false);
        assert.ok(!restored.memberMessagesRoot);
        const page = await deliver(client.request(thread, 'conversation', { conversationId }));
        assert.equal(page.messages.length, 1);
        const reply = await transport.memberOpen(page.messages[0].envelope);
        assert.equal(reply.text, 'Thanks for letting me know.');
        for (const key of ['dataUrl', 'thumbnail']) {
            const ref = reply.photos[0][key], thumbnail = key === 'thumbnail';
            const value = await readPhoto(context.directory, ref.hash, thumbnail);
            assert.equal(await mobile.openPhoto(ref, value, thumbnail), messageJpeg);
            storage.delete('message-photo:' + account.identityId + ':' + ref.hash);
            assert.equal(await client.photo(ref, thumbnail, conversation, page.messages[0]), null);
            interactionTime += 61000;
            await client.poll(); await gateway.poll(); await client.poll();
            assert.equal(await client.photo(ref, thumbnail, conversation, page.messages[0]), messageJpeg);
        }
        await client.setNotifications(true);
        const answer = async () => {
            const chat = await mobile.conversation(context.group, context.participants);
            const envelope = await transport.seal({ text: 'I will save some for next year.' },
                [ownerEndpoint, (await client.ready()).endpoint], 'member-chat-' + chat.conversationId);
            await (await communities.memberContexts())[0].commit(await transport.sign({
                version: 1, kind: 'member-message-intent', action: 'send', ...chat, participants: context.participants,
                identityId: 'identity', operationId: crypto.randomUUID(), messageId: crypto.randomUUID(), envelope
            }), accepted.id);
            await deliver(client.request(offer, 'inquiry-inbox'));
        };
        await answer();
        await deliver(client.request(offer, 'inquiry-inbox'));
        assert.equal(posted.length, 1);
        assert.deepEqual(Object.keys(posted[0]), ['target']);
        assert.equal((await client.notificationTarget(posted[0].target)).inquiry.id, accepted.id);
        assert.equal(attentionCount(await client.view(), account.identityId), 1);
        await client.preference('muted', conversationId, true);
        await answer();
        assert.equal(posted.length, 1);
        assert.equal(attentionCount(await client.view(), account.identityId), 0);
        return;
    }
    if (physical) { // NEW: require independent desktop decryption of the exact phone-generated envelope.
        const { androidExchange } = await import('./helpers/android-community-usb.mjs');
        const challenge = crypto.randomBytes(16).toString('hex');
        let accepted = 0;
        communities.memberContexts = async () => {
            const [context] = await contexts(), commit = context.commit.bind(context);
            context.commit = async intent => {
                await commit(intent);
                const { envelope, conversationId } = intent.payload;
                const body = await transport.open(envelope, 'member-chat-' + conversationId);
                if (body?.photos) { // NEW: independently authenticate both Android images, then encrypt a new desktop reply.
                    assert.equal(body.text, ''); assert.equal(body.photos.length, 1);
                    const image = {};
                    for (const key of ['dataUrl', 'thumbnail']) {
                        const reference = body.photos[0][key], thumbnail = key === 'thumbnail';
                        image[key] = await mobile.openPhoto(reference, await readPhoto(directory, reference.hash, thumbnail), thumbnail);
                    }
                    assert.notEqual(image.thumbnail, image.dataUrl);
                    const output = await mobile.photoAssets([image], conversationId);
                    for (const [index, asset] of output.assets.entries()) await storePhoto(directory, asset.hash, asset.value, index === 1);
                    const reply = await transport.seal(mobile.messageBody({ text: 'Photo / ' + challenge, photos: output.manifests }),
                        [ownerEndpoint, envelope.payload.sender], 'member-chat-' + conversationId);
                    await commit(await transport.sign({ version: 4, kind: 'member-message-intent', action: 'send',
                        groupKey: intent.payload.groupKey, conversationId, participants: null, identityId: 'identity',
                        operationId: crypto.randomUUID(), messageId: crypto.randomUUID(), envelope: reply,
                        attachments: output.assets.map(asset => asset.hash) }));
                    accepted++; return;
                }
                assert.ok(body?.text === 'USB / 🌱 ' + challenge, 'Desktop could not decrypt the accepted phone message.');
                accepted++;
                // The desktop sends a distinct, signed reply through the same accepted archive. // NEW
                const reply = await transport.seal(mobile.messageBody({ text: 'Desktop / ' + challenge }),
                    [ownerEndpoint, envelope.payload.sender], 'member-chat-' + conversationId);
                await commit(await transport.sign({ version: 1, kind: 'member-message-intent', action: 'send',
                    groupKey: intent.payload.groupKey, conversationId, participants: null, identityId: 'identity',
                    operationId: crypto.randomUUID(), messageId: crypto.randomUUID(), envelope: reply }));
            };
            return [context];
        };
        await androidExchange(t, { directory: f.root, broker: server, gateway, challenge });
        assert.equal(accepted, 2); // CHANGE: one text send and one photo-only send.
        assert.equal(grants, 6); // CHANGE: two authorized reads containing two and four messages.
        return;
    }
    const posted = [], cleared = [], uploads = []; let permitted = false; // CHANGE
    const { client, account, db, storage, session, nativeCall, vaultKey } = await phoneParticipant(baseUrl, {
        enable: async () => ({ allowed: permitted }), clear: async key => cleared.push(key),
        show: async input => { posted.push(input); return { posted: true }; }
    }, input => { // NEW: block the thumbnail once after the full image is durably stored.
        if (input.method !== 'POST' || !input.path.includes('/blobs/')) return;
        uploads.push(input.path);
        if (uploads.length === 2) throw Error('Interrupted thumbnail');
    });
    await gateway.poll();
    if (privateRoute) {
        assert.deepEqual((await client.discovery('community')).rows, []);
        await assert.rejects(client.detail('community'), /unavailable/);
    } else assert.equal((await client.discovery('community')).rows[0].title, 'Community');
    let preview;
    if (privateRoute) { // NEW: review a real encrypted invitation after the inviting desktop disconnects.
        const invites = createInvitationExchanges({ root: path.join(f.root, 'invites'), baseUrl, allowLoopback: true,
            identities: { requireReadySession: async () => {}, session: () => ({ identityId: 'identity', generation: 1 }) },
            protect: async text => text, unprotect: async text => text,
            communities: { async membership() {
                const current = (await f.store.read()).state, invitationSecret = crypto.randomBytes(32).toString('base64url');
                const expiresAt = Date.now() + 3600000, invitationId = crypto.randomUUID();
                await f.store.accept(f.record(invitationId, 'member-invite', { secretHash: digest(invitationSecret), issuedAt: Date.now(), expiresAt }, current.clock + 1, current.heads));
                return { invitation: { version: 1, kind: 'community-invitation', entry, invitationId, invitationSecret, expiresAt } };
            } } });
        const { link } = await invites.createCommunity({ communityId: entry.id });
        await invites.stop();
        preview = await client.invitation(link);
        const scanner = createCommunityClient({ db, session: () => session, nativeCall: (method, input) =>
            method === 'scanConnection' ? { text: link } : nativeCall(method, input) });
        assert.deepEqual(await scanner.invitation(), preview);
        assert.deepEqual((await client.view()).communities, {});
        await assert.rejects(client.invitation(link.replace(baseUrl, 'https://other.invalid')), /another connection service/);
    }
    const listing = privateRoute ? preview.listing : await client.detail('community');
    const joinId = await client.join(listing, preview?.invitation); await client.poll(); await gateway.poll(); await client.poll();
    assert.equal((await client.view()).requests[joinId].error, ''); assert.equal((await client.view()).requests[joinId].result.state, 'admitted'); // CHANGE
    const contextId = await client.request(listing, 'context'); await client.poll(); await gateway.poll(); await client.poll();
    let community = (await client.view()).communities.community; assert.equal(community.context.member, true); assert.equal(community.context.members.some(person => person.id === account.identityId), true);
    if (privateRoute) { // NEW: the public index stays empty throughout the handoff.
        const library = new Map(); // NEW: paired membership hints alone expose no roster or history.
        const paired = createCommunityClient({ db: { get: key => library.get(key), put: (key, value) => library.set(key, value) }, session: () => session, nativeCall });
        await paired.importPins([entry, entry]);
        assert.equal((await paired.view()).communities.community.status, 'checking');
        assert.equal((await paired.view()).communities.community.context, undefined);
        await assert.rejects(paired.importPins([{ ...entry, genesisHash: 'af'.repeat(32) }]), /identity changed/);
        await paired.refreshPending(); await paired.poll(); await gateway.poll(); await paired.poll();
        assert.equal((await paired.view()).communities.community.deviceChecked, true);
        await paired.refreshPending(); await paired.poll(); await gateway.poll(); await paired.poll();
        assert.equal((await paired.view()).communities.community.status, 'joined');
        await paired.importPins([entry]);
        assert.equal((await paired.view()).communities.community.context.member, true);
        const offline = createCommunityClient({ db, session: () => session, nativeCall: async (method, input) => {
            if (method === 'communityRequest') throw Error('Offline');
            return nativeCall(method, input);
        } });
        const id = await offline.send(community, null, 'Queued through succession');
        await assert.rejects(offline.poll(), /Offline/);
        assert.equal((await offline.view()).requests[id].delivery, 'retryable');
        const restarted = createCommunityClient({ db, nativeCall, session: () => session });
        await restarted.poll();
        const first = (await restarted.view()).requests[id];
        assert.equal(first.delivery, 'delivered');
        await gateway.stop();
        const hosted = await handoffMobile(t, f, entry, baseUrl, directory);
        await hosted.poll();
        await restarted.poll();
        const second = (await restarted.view()).requests[id];
        assert.equal(second.record.payload.id, first.record.payload.id);
        assert.equal(second.record.payload.operationHash, first.record.payload.operationHash);
        assert.notEqual(second.record.payload.routeHash, first.record.payload.routeHash);
        assert.notEqual(second.reply, first.reply);
        await hosted.poll(); // NEW: drop an already accepted reply and force recovery from the authoritative archive.
        brokerOffset += 8 * 86400000;
        await catalog.sweep();
        await assert.rejects(restarted.poll(), /Expired mobile request/);
        await restarted.poll();
        assert.equal((await restarted.view()).requests[id].record.payload.operationHash, second.record.payload.operationHash);
        await hosted.poll(); await restarted.poll();
        const result = (await restarted.view()).requests[id];
        assert.equal(result.result?.operationId, id, result.error);
        assert.equal(result.delivery, 'accepted');
        assert.equal(result.acknowledged, true);
        const { conversationId } = await mobile.conversation(community.context.group);
        const page = await restarted.request(listing, 'conversation', { conversationId });
        await restarted.poll(); await hosted.poll(); await restarted.poll();
        const history = (await restarted.view()).requests[page].result;
        assert.equal(history.messages.length, 1);
        assert.equal((await restarted.decrypt(history.messages[0].envelope)).text, 'Queued through succession');
        assert.deepEqual((await restarted.discovery('community')).rows, []);
        return;
    }
    const sendId = await client.send(community, null, 'Hello from the phone'); await client.poll(); await gateway.poll(); await client.poll(); assert.equal((await client.view()).requests[sendId].result.state, 'accepted');
    const conversationId = (await mobile.conversation(community.context.group)).conversationId, pageId = await client.request(listing, 'conversation', { conversationId }); await client.poll(); await gateway.poll(); await client.poll();
    const message = (await client.view()).requests[pageId].result.messages[0]; assert.equal((await client.decrypt(message.envelope)).text, 'Hello from the phone');
    const finish = async operation => { // CHANGE: the actual phone controller owns edits, names and deletes.
        interactionTime += 15000;
        const id = await operation;
        await exchangePass(client);
        const row = (await client.view()).requests[id];
        assert.equal(row.status, 'complete', row.error);
        return row.result;
    };
    const audience = [account.identityId, 'identity'], group = await mobile.conversation(community.context.group, audience);
    const photos = await client.addPhotos(group.conversationId, [{ dataUrl: messageJpeg, thumbnail: messageJpeg }]); // NEW
    const withPhoto = await client.send(community, audience, 'Private text', 'Planting team', photos); // CHANGE
    await client.poll(); await gateway.poll(); await assert.rejects(client.poll(), /Interrupted thumbnail/); // CHANGE
    brokerOffset += 301000; // NEW: retry after the short-lived upload token has expired.
    await client.poll(); await client.poll(); await gateway.poll(); await client.poll();
    assert.equal(uploads.length, 4);
    assert.equal(uploads.filter(path => path === uploads[0]).length, 1);
    assert.equal((await client.view()).requests[withPhoto].body.input.intent.payload.operationId, withPhoto);
    await finish(withPhoto);
    const privatePage = () => finish(client.request(listing, 'conversation', { conversationId: group.conversationId, participants: audience }));
    const original = await privatePage();
    const photoMessage = original.messages[0], reference = (await client.decrypt(photoMessage.envelope)).photos[0].dataUrl; // NEW
    assert.equal(photoMessage.attachments[0], reference.hash);
    storage.delete('message-photo:' + account.identityId + ':' + reference.hash);
    assert.equal(await client.photo(reference, false, community, photoMessage), null);
    await client.poll(); await gateway.poll(); await client.poll();
    assert.equal(await client.photo(reference, false, community, photoMessage), messageJpeg);
    assert.equal((await client.decrypt(original.head.name.envelope)).name, 'Planting team');
    await finish(client.messageAction(community, audience, 'rename', { name: 'New group', expectedNameVersion: original.head.name.version }));
    assert.equal((await client.decrypt((await privatePage()).head.name.envelope)).name, 'New group');
    await assert.rejects(client.send(community, [account.identityId, 'stranger'], 'Invalid group'), /participants/);
    const windowId = crypto.randomUUID(), edit = { item: message, windowId };
    const begin = await finish(client.messageAction(community, null, 'begin-edit', edit));
    edit.sessionId = begin.operationId;
    await finish(client.messageAction(community, null, 'renew-edit', edit));
    await finish(client.messageAction(community, null, 'edit', { ...edit, text: 'Edited on the phone' }));
    const edited = (await finish(client.request(listing, 'conversation', { conversationId }))).messages[0];
    assert.equal(edited.edited, true);
    assert.equal((await client.decrypt(edited.envelope)).text, 'Edited on the phone');
    await finish(client.messageAction(community, null, 'delete', { item: edited }));
    assert.equal((await client.view()).requests[pageId].result.messages[0].envelope, undefined);
    const grantsBefore = grants;
    assert.ok(grantsBefore > 0); // NEW: a deleted-message regression must exercise a working grant path first.
    const afterDelete = await client.request(listing, 'conversation', { conversationId });
    await client.poll(); await gateway.poll(); await client.poll();
    const deleted = (await client.view()).requests[afterDelete].result;
    assert.equal(deleted.messages[0].deleted, true);
    assert.equal('envelope' in deleted.messages[0], false);
    assert.equal('envelope' in deleted.head, false);
    assert.equal(grants, grantsBefore);
    await assert.rejects(client.setNotifications(true), /Android settings/); // NEW
    assert.equal(!!(await client.view()).notifications, false);
    permitted = true;
    await client.setNotifications(true);
    const inbox = () => finish(client.request(listing, 'inbox'));
    await inbox();
    const removedPreview = (await client.view()).communities.community.previews[conversationId]; // NEW
    assert.equal(removedPreview.deleted, true);
    assert.equal(removedPreview.text, undefined);
    assert.equal(grants, grantsBefore);
    assert.equal(posted.length, 0, 'Own sends do not notify');
    const reply = async () => {
        const scope = await mobile.conversation(community.context.group);
        const envelope = await transport.seal({ text: 'Desktop response' }, [ownerEndpoint, (await client.ready()).endpoint], 'member-chat-' + scope.conversationId);
        await (await contexts())[0].commit(await transport.sign({ version: 1, kind: 'member-message-intent', action: 'send', ...scope,
            participants: null, identityId: 'identity', operationId: crypto.randomUUID(), messageId: crypto.randomUUID(), envelope }));
    };
    await reply(); await inbox(); await inbox();
    const live = await client.view(); // NEW: two refreshes, one unread conversation and no cached preview envelope.
    assert.equal(live.communities.community.previews[conversationId].text, 'Desktop response');
    assert.equal(live.communities.community.inbox.previews, undefined);
    assert.equal(attentionCount(live, account.identityId), 1);
    assert.equal(posted.length, 1); assert.deepEqual(Object.keys(posted[0]), ['target']);
    assert.equal((await client.notificationTarget(posted[0].target)).row.id, conversationId);
    await client.preference('muted', conversationId, true);
    assert.equal(attentionCount(await client.view(), account.identityId), 0); // NEW
    await reply(); await inbox();
    assert.equal(posted.length, 1);
    assert.ok(cleared.some(key => key.target === posted[0].target));
    // Remove membership between reading a protected roster and posting it. No stale answer may leave the coordinator. // NEW
    const pendingContext = await client.request(listing, 'context');
    await client.poll();
    const originalSeal = nativeOwner.communities.seal;
    nativeOwner.communities.seal = async (...args) => {
        const reply = await originalSeal(...args);
        if (args[0].requestId === pendingContext) {
            nativeOwner.communities.seal = originalSeal;
            const before = (await f.store.read()).state;
            await f.store.accept(f.record('remove-phone', 'member-remove', { identityId: account.identityId }, before.clock + 1, before.heads));
        }
        return reply;
    };
    await gateway.poll(); await client.poll();
    assert.equal((await client.view()).requests[pendingContext].status, 'waiting');
    await gateway.poll(); await client.poll();
    const removed = (await client.view()).communities.community;
    assert.equal(removed.status, 'removed'); assert.equal(removed.context, undefined);
    assert.equal(await client.notificationTarget(posted[0].target), null); // NEW
    assert.equal((await client.view()).requests[pageId].result, undefined);
    // An archived directory becomes unavailable for member reads but must still deliver its withdrawal. // NEW
    const beforeArchive = (await f.store.read()).state;
    await f.store.accept(f.record('archive-community', 'detach', { diagramId: 'diagram' }, beforeArchive.clock + 1, beforeArchive.heads));
    assert.equal((await f.store.read()).state.archived, true);
    communities.memberContexts = async () => (await contexts()).map(row => ({ ...row, available: false }));
    await gateway.poll();
    assert.equal((await client.discovery('community')).rows.length, 0);
    await assert.rejects(client.detail('community'), /unavailable/);
    await client.draft('draft', 'An unfinished message'); const cached = storage.get('community:' + account.identityId); assert.equal(canonical(cached).includes('unfinished'), false);
    const restarted = createCommunityClient({ db, nativeCall, session: () => session }); assert.equal((await restarted.view()).drafts.draft, 'An unfinished message');
    const put = db.put; db.put = async (key, value) => { if (key.startsWith('community:')) throw Error('Interrupted storage'); return put(key, value); }; // NEW
    await assert.rejects(client.draft('draft', 'Not durably saved'), /Interrupted storage/); assert.equal((await client.view()).drafts.draft, 'An unfinished message'); db.put = put; // NEW
    const otherAccount = { ...account, identityId: 'different-identity' }; await db.put('community:different-identity', cached); session.account = otherAccount; // NEW
    await assert.rejects(restarted.view(), /another identity/); session.account = account; // NEW: copied keystore ciphertext cannot cross an identity boundary.
    session.credentials = null; await assert.rejects(restarted.view(), /identity changed/); vaultKey.fill(0);
} // CHANGE

test('garden evidence follows a verified successor at an unchanged revision and cannot roll back to a higher-revision incumbent', async t => { // CHANGE
    const f = await fixture(t), pair = crypto.generateKeyPairSync('ed25519'), successor = { deviceId: 'successor', userId: 'user', publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }) }; // CHANGE
    const prior = f.authority.payload, members = [...prior.members, successor], authority = signRecord({ ...prior, members, candidates: [{ ...successor, rank: 4 }] }, f.keys.privateKey); // CHANGE
    const canvas = { ...f.anchor, coordinatorDeviceId: 'device', coordinatorPublicKey: f.keys.publicKey, members }, state = { epoch: prior.parent.epoch, sequence: prior.parent.sequence, headHash: prior.parent.hash }; // CHANGE
    const transition = signRecord({ version: 1, kind: 'coordinator-transition', shareId: f.anchor.shareId, diagramId: f.anchor.diagramId, parent: prior.parent, checkpointId: prior.checkpointId, successorDeviceId: successor.deviceId, successorPublicKey: successor.publicKey, rank: 4, mode: 'planned', authorDeviceId: 'device', readiness: coordinatorReadiness(canvas, state, prior.checkpointId, successor, pair.privateKey) }, f.keys.privateKey); // CHANGE
    const acceptedTransition = signRecord({ ...transition.payload, projectAuthority: await storeProjectAuthority(f.projectSource, authority) }, f.keys.privateKey), transitionHash = digest(canonical(acceptedTransition)), nextAuthority = signRecord({ ...authority.payload, deviceId: successor.deviceId, parent: { epoch: 'epoch-' + transitionHash, sequence: prior.parent.sequence, hash: transitionHash } }, pair.privateKey); // CHANGE
    const predecessor = await storeProjectAuthority(f.projectSource, authority), ancestryRef = await appendProjectAuthority(f.projectSource, null, authority, signRecord({ ...transition.payload, projectAuthority: predecessor }, f.keys.privateKey)); // NEW
    const payload = { ...f.proof.payload, revision: 2, coordination: predecessor, members: [{ ...f.proof.payload.members[0], devices: members }] }; // CHANGE
    let incumbent, next; // CHANGE
    for (let index = 0; index < 1024; index++) { // CHANGE: force the incumbent to win the old hash tie-break independently of random signing keys.
        incumbent = signRecord({ ...payload, name: 'Incumbent ' + index }, f.keys.privateKey); // CHANGE
        next = signRecord({ ...payload, name: 'Successor ' + index, descriptor: { ...payload.descriptor, coordinatorPublicKey: successor.publicKey }, coordination: await storeProjectAuthority(f.projectSource, nextAuthority, ancestryRef) }, pair.privateKey); // CHANGE
        if (communityHash(incumbent) > communityHash(next)) break; // CHANGE
    } // CHANGE
    assert.ok(communityHash(incumbent) > communityHash(next)); // CHANGE
    async function install(id, proof) { // CHANGE
        const current = (await f.store.read()).state, record = f.record(id, 'evidence-refresh', {}, current.clock + 1, current.heads); // CHANGE
        await f.store.accept(signRecord({ ...record.payload, evidenceHashes: [communityHash(proof)] }, f.keys.privateKey), [proof]); // CHANGE
        return (await f.store.read()).state.evidence.get(f.anchor.shareId); // CHANGE
    } // CHANGE
    await install('incumbent-proof', incumbent); // CHANGE
    assert.equal(projectAuthorityRecord((await install('successor-proof', next)).payload.coordination).payload.deviceId, successor.deviceId); // CHANGE
    assert.equal(projectAuthorityRecord((await install('late-incumbent', signRecord({ ...incumbent.payload, revision: 999 }, f.keys.privateKey))).payload.coordination).payload.deviceId, successor.deviceId); // CHANGE
    const sibling = signRecord({ ...transition.payload, mode: 'takeover', authorDeviceId: successor.deviceId, projectAuthority: predecessor }, pair.privateKey), siblingHash = digest(canonical(sibling)); // CHANGE
    const siblingAuthority = signRecord({ ...nextAuthority.payload, parent: { epoch: 'epoch-' + siblingHash, sequence: prior.parent.sequence, hash: siblingHash } }, pair.privateKey); // CHANGE
    const unrelated = signRecord({ ...next.payload, revision: 1000, coordination: await storeProjectAuthority(f.projectSource, siblingAuthority, await appendProjectAuthority(f.projectSource, null, authority, signRecord({ ...sibling.payload, projectAuthority: predecessor }, pair.privateKey))) }, pair.privateKey); // CHANGE
    await assert.rejects(install('unrelated-branch', unrelated), /unrelated coordinator branch|different branch/); // CHANGE: a separately valid sibling cannot replace the pinned successor by claiming a larger revision.
    await f.store.checkpoint(); const restarted = f.create(); // CHANGE
    assert.equal(projectAuthorityRecord((await restarted.read()).state.evidence.get(f.anchor.shareId).payload.coordination).payload.deviceId, successor.deviceId); // CHANGE
    assert.equal(projectAuthorityRecord((await readCommunityProof(await restarted.exportEvidence({ shareId: f.anchor.shareId }), { id: 'community', genesis: f.genesis, genesisHash: f.genesisHash }, { repository: restarted.proofRepository })).require('evidence', f.anchor.shareId).payload.coordination).payload.deviceId, successor.deviceId); // CHANGE
}); // CHANGE

test('authorized public seed advertisements survive checkpoints and exact-operation retries without private fields', async t => { // NEW
    const f = await fixture(t), state = await exchangeAuthority(f, ['manage_seed_exchange']), data = seedAdvertisement(); // NEW
    const publication = f.record('publish-seeds', 'exchange-listing', data, state.clock + 1, state.heads), receipt = await f.store.accept(publication); // NEW
    assert.deepEqual(await f.store.accept(publication), receipt); // NEW
    await f.store.checkpoint(); const restarted = f.create(), current = await restarted.read(); // NEW
    assert.deepEqual(current.state.exchangeListings['seed-offer'], { ...data.listing, type: 'offer' }); // NEW
    const portable = await readCommunityProof(await restarted.exportEvidence({ listingIds: ['seed-offer'] }), { id: 'community', genesis: f.genesis, genesisHash: f.genesisHash }, { repository: restarted.proofRepository }); // NEW
    assert.deepEqual(portable.require('exchangeListings', 'seed-offer'), current.state.exchangeListings['seed-offer']); // NEW
    const preview = f.record('consent-seeds', 'member-publication', { offerId: 'seed-offer', listed: true, entry: { title: 'Carrot seeds', description: 'Locally saved seeds', city: 'Test home', address: 'Never public' } }, current.state.clock + 1, current.state.heads); // NEW
    await restarted.accept(preview); const publicationId = digest(canonical(['community', 'seed-offer'])), accepted = (await restarted.read()).state.publications[publicationId]; // NEW
    assert.equal(accepted.type, 'seed'); assert.equal(accepted.offerId, 'seed-offer'); assert.equal('address' in accepted, false); // NEW
    const afterPreview = (await restarted.read()).state; await restarted.accept(f.record('withdraw-seeds', 'exchange-listing', { id: data.id, type: data.type, garden: data.garden, withdraw: true }, afterPreview.clock + 1, afterPreview.heads)); // CHANGE
    assert.equal(Object.keys((await restarted.read()).state.exchangeListings).length, 0); // NEW
    const entry = { id: 'community', genesisHash: f.genesisHash, genesis: f.genesis, anchor: f.anchor }; // NEW
    const ref = await restarted.exportEvidence({ publicationIds: [publicationId], listingIds: ['seed-offer'], identityIds: ['identity'] });
    const bundle = await exportPublicProof(ref, entry, restarted.proofRepository);
    const route = signRecord({ schema: 3, kind: 'community-endpoint', deviceId: 'device', publicKey: f.keys.publicKey, exchangeKey: (await globalThis.TrellisIdentityProtocol.keyPair('ECDH')).publicKey }, f.keys.privateKey);
    const verified = await createPublicProofVerifier({ directory: path.join(f.root, 'withdrawal') })({ publicationId, entry, route, ...bundle });
    assert.equal(verified.entry.listed, false, 'verified absence must replace the public listing');
    const withdrawn = (await restarted.read()).state; // NEW: source ID reuse must require fresh publisher consent.
    assert.equal(withdrawn.publications[publicationId].listed, false);
    await restarted.accept(f.record('return-seeds', 'exchange-listing', data, withdrawn.clock + 1, withdrawn.heads));
    assert.equal((await restarted.read()).state.publications[publicationId].listed, false);
}); // NEW

test('community administration and another garden scope cannot publish or withdraw seed advertisements', async t => { // NEW
    const f = await fixture(t), data = seedAdvertisement(); let state = (await f.store.read()).state; // NEW
    await assert.rejects(f.store.accept(f.record('admin-only', 'exchange-listing', data, state.clock + 1, state.heads)), /source-garden Exchange authority/); // NEW
    state = await exchangeAuthority(f, ['manage_seed_exchange'], 'another-module'); // NEW
    await assert.rejects(f.store.accept(f.record('wrong-module', 'exchange-listing', data, state.clock + 1, state.heads)), /source-garden Exchange authority/); // NEW
    state = await exchangeAuthority(f, ['manage_seed_exchange']); await f.store.accept(f.record('authorized-seeds', 'exchange-listing', data, state.clock + 1, state.heads)); // NEW
    state = await exchangeAuthority(f, []); // NEW
    await assert.rejects(f.store.accept(f.record('revoked-withdrawal', 'exchange-listing', { id: data.id, type: data.type, garden: data.garden, withdraw: true }, state.clock + 1, state.heads)), /source-garden Exchange authority/); // NEW
}); // NEW

test('public advertisement acceptance rejects private pickup data, nested private terms, and invalid advertised prices', async t => { // NEW
    const f = await fixture(t), state = await exchangeAuthority(f, ['manage_seed_exchange']); // NEW
    const invalid = [{ pickup: 'Secret address' }, { terms: { kind: 'sale', price: { amount: 0 }, privateNote: 'Secret agreement' } }, { seeds: -1 }, { terms: { kind: 'sale', price: { amount: 3 } } }, { terms: { kind: 'sale', price: { amount: 3, currency: 'USD', privateNote: 'Secret' } } }, { garden: { diagramId: 'diagram', gardenId: 'module', privateCanvas: 'Secret' } }]; // NEW
    for (const [index, changes] of invalid.entries()) await assert.rejects(f.store.accept(f.record('private-or-invalid-' + index, 'exchange-listing', seedAdvertisement(changes), state.clock + 1, state.heads))); // NEW
    assert.equal(Object.keys((await f.store.read()).state.exchangeListings).length, 0); // NEW
}); // NEW

test('CSA advertisement needs publication authority, a valid calendar and only advertised share fields', async t => { // NEW
    const f = await fixture(t); let state = await exchangeAuthority(f, ['manage_csa']); // NEW
    const garden = { diagramId: 'diagram', gardenId: 'module' }, data = { id: 'season', type: 'program', garden, listing: { id: 'season', communityId: 'community', garden, year: 2026, start: '2026-06-01', end: '2026-06-29', weekday: 1, timeZone: 'America/Los_Angeles', currency: 'USD', capacity: 10, operator: 'identity', sizes: [{ id: 'base', multiplier: 1, price: 20 }] } }; // NEW
    await assert.rejects(f.store.accept(f.record('routine-manager', 'exchange-listing', data, state.clock + 1, state.heads)), /source-garden Exchange authority/); // NEW
    state = await exchangeAuthority(f, ['publish_csa']); // NEW
    for (const [index, changes] of [{ start: '2026-02-30' }, { timeZone: '' }, { sizes: [{ id: 'base', multiplier: 1, price: 20, privateMembers: ['Secret'] }] }].entries()) await assert.rejects(f.store.accept(f.record('invalid-program-' + index, 'exchange-listing', { ...data, listing: { ...data.listing, ...changes } }, state.clock + 1, state.heads))); // NEW
    await f.store.accept(f.record('valid-season', 'exchange-listing', data, state.clock + 1, state.heads)); // NEW
    assert.equal((await f.store.read()).state.exchangeListings.season.currency, 'USD'); // NEW
}); // NEW

test('current discovery removes advertisements when the source loses trading authority or leaves the community', async t => { // NEW
    const f = await fixture(t); let state = await exchangeAuthority(f, ['manage_seed_exchange']); // NEW
    await f.store.accept(f.record('publish-before-revocation', 'exchange-listing', seedAdvertisement(), state.clock + 1, state.heads)); // NEW
    state = await exchangeAuthority(f, []); assert.deepEqual(state.exchangeListings, {}); // NEW
    state = await exchangeAuthority(f, ['manage_seed_exchange']); await f.store.accept(f.record('republish-before-departure', 'exchange-listing', seedAdvertisement(), state.clock + 1, state.heads)); // NEW
    state = (await f.store.read()).state; await f.store.accept(f.record('detach-source', 'detach', { diagramId: 'diagram' }, state.clock + 1, state.heads)); // NEW
    assert.deepEqual((await f.store.read()).state.exchangeListings, {}); // NEW
    assert.equal((await f.store.receipt('publish-before-revocation')).record.payload.actorIdentityId, 'identity', 'discovery cleanup retains the exact historical operation receipt'); // NEW
}); // NEW
test('incremental community decisions match legacy domain semantics without retaining the accepted journal', async t => { // NEW
    const f = await fixture(t), records = [f.genesis]; let current = applyCommunityDecision(null, f.genesis, f.genesisHash); // NEW
    for (let index = 1; index <= 40; index++) { // NEW
        const record = f.record('edit-' + index, 'details', { name: 'Community ' + index, description: '' }, current.clock + 1, current.heads); records.push(record); // NEW
        current = applyCommunityDecision(current, record, f.genesisHash); assert.deepEqual(current.accepted, []); assert.equal(current.evidence.size, 1); assert.equal(current.heads.length, 1); // NEW
    } // NEW
    const replayed = reduceCommunity(records, f.genesisHash); assert.deepEqual(current.community, replayed.community); assert.deepEqual(current.members, replayed.members); assert.deepEqual(current.administrators, replayed.administrators); // NEW
    assert.deepEqual(current.heads, replayed.heads); assert.equal(current.clock, replayed.clock); // NEW
}); // NEW
test('restart uses a checkpoint and bounded tail after covered community decisions become unavailable', async t => { // NEW
    const f = await fixture(t); // NEW
    for (let index = 1; index <= 32; index++) { const state = (await f.store.read()).state; await f.store.accept(f.record('edit-' + index, 'details', { name: 'Name ' + index, description: '' }, state.clock + 1, state.heads)); } // NEW
    const checkpoint = JSON.parse(await fs.readFile(path.join(f.root, 'current-v3/heads/device.json'), 'utf8')).payload; assert.equal(checkpoint.checkpointSequence, 30); // NEW
    for (let sequence = 1; sequence <= 30; sequence++) await fs.unlink(path.join(f.root, 'current-v3/decisions', String(sequence).padStart(12, '0') + '.json')); // NEW
    assert.equal((await f.create().read()).state.community.name, 'Name 32'); // NEW
    const replay = f.create(), state = (await replay.read()).state; const record = f.record('after-restart', 'details', { name: 'Restarted', description: '' }, state.clock + 1, state.heads); // NEW
    const first = await replay.accept(record), duplicate = await replay.accept(record); assert.deepEqual(first, duplicate); assert.equal((await replay.read()).sequence, 33); // NEW
    await assert.rejects(replay.accept(f.record('after-restart', 'details', { name: 'Collision', description: '' }, state.clock + 1, state.heads)), /reused/); // NEW
}); // NEW
test('invalid author and stale community bases cannot borrow checkpoint authority', async t => { // NEW
    const f = await fixture(t), state = (await f.store.read()).state; // NEW
    const body = f.record('forged', 'details', { name: 'Stolen', description: '' }, state.clock + 1, state.heads).payload; body.actorIdentityId = 'other'; // NEW
    await assert.rejects(f.store.accept(signRecord(body, f.keys.privateKey)), /administrator/); // NEW
    await f.store.accept(f.record('accepted', 'details', { name: 'Accepted', description: '' }, state.clock + 1, state.heads)); // NEW
    await assert.rejects(f.store.accept(f.record('stale', 'details', { name: 'Stale', description: '' }, state.clock + 1, state.heads)), /changed/); // NEW
    assert.equal((await f.store.read()).state.community.name, 'Accepted'); // NEW
}); // NEW
test('an interrupted head publication repairs the next exact decision and does not duplicate it', async t => { // NEW
    const f = await fixture(t); let fail = true; // NEW
    const store = f.create({ writeAtomic: async (filename, text) => { if (fail && filename.endsWith(path.join('heads', 'device.json'))) { fail = false; throw Error('Interrupted head'); } await f.parameters.writeAtomic(filename, text); } }); // NEW
    const state = (await store.read()).state, record = f.record('interrupted', 'details', { name: 'Recovered', description: '' }, state.clock + 1, state.heads); // NEW
    await assert.rejects(store.accept(record), /Interrupted/); const restarted = f.create(); const receipt = await restarted.accept(record); // NEW
    assert.equal(receipt.sequence, 1); assert.equal((await restarted.read()).state.community.name, 'Recovered'); // NEW
}); // NEW
test('signed rollback and caller mutations cannot replace accepted community state', async t => { // NEW
    const f = await fixture(t), old = await fs.readFile(path.join(f.root, 'current-v3/heads/device.json')); // NEW
    const returned = await f.store.read(), record = f.record('accepted', 'details', { name: 'Current', description: '' }, returned.state.clock + 1, returned.state.heads); // NEW
    returned.state.community.name = 'Caller mutation'; assert.equal((await f.store.read()).state.community.name, 'Community'); // NEW
    await f.store.accept(record); await fs.writeFile(path.join(f.root, 'current-v3/heads/device.json'), old); // NEW
    await assert.rejects(f.create().read(), /regressed/); // NEW
}); // NEW
test('portable directory selections reject tampering, expansion and a substituted trust anchor', async t => { // CHANGE
    const f = await fixture(t), state = (await f.store.read()).state; // CHANGE
    await f.store.accept(f.record('exported', 'details', { name: 'Portable directory', description: '' }, state.clock + 1, state.heads)); // CHANGE
    const proof = await f.store.exportEvidence(), entry = { id: 'community', genesis: f.genesis, genesisHash: f.genesisHash }, repository = f.store.proofRepository; // CHANGE
    assert.equal((await readCommunityProof(proof, entry, { repository })).snapshot.payload.state.metadata.community.name, 'Portable directory'); // CHANGE
    const manifest = await repository.readRecord(proof), changed = structuredClone(manifest.value); changed.head.signature = 'invalid'; // CHANGE
    const substituted = await repository.putRecord(changed, manifest.dependencies); await assert.rejects(readCommunityProof(substituted, entry, { repository }), /signature|head/u); // CHANGE
    assert.throws(() => verifyCommunityEvidence(proof, entry), { code: 'UNSUPPORTED_PROOF_FORMAT' }); // CHANGE
    await assert.rejects(readCommunityProof(proof, { ...entry, genesisHash: '0'.repeat(64) }, { repository }), /genesis|manifest|head/u); // CHANGE
}); // CHANGE
test('cancellation after an immutable decision stops publication and restart recovers the preserved intent', async t => { // NEW
    const f = await fixture(t); let canceled = false, entered, release; // NEW
    const waiting = new Promise(resolve => { entered = resolve; }), gate = new Promise(resolve => { release = resolve; }); // NEW
    const store = f.create({ assertActive: () => { if (canceled) throw Object.assign(new Error('Canceled'), { code: 'ABORT_ERR' }); }, writeImmutable: async (filename, record) => { await f.parameters.writeImmutable(filename, record); if (filename.includes(path.sep + 'decisions' + path.sep)) { entered(); await gate; } } }); // NEW
    const state = (await store.read()).state, record = f.record('canceled', 'details', { name: 'Recovered after stop', description: '' }, state.clock + 1, state.heads); // NEW
    const acceptance = store.accept(record), rejected = assert.rejects(acceptance, { code: 'ABORT_ERR' }); await waiting; canceled = true; release(); await rejected; // NEW
    const head = JSON.parse(await fs.readFile(path.join(f.root, 'current-v3/heads/device.json'), 'utf8')); assert.equal(head.payload.sequence, 0); // NEW
    const restarted = f.create(); assert.equal((await restarted.accept(record)).sequence, 1); assert.equal((await restarted.read()).state.community.name, 'Recovered after stop'); // NEW
}); // NEW
test('authoritative evidence can remove its relaying member without admitting future personal commands', async t => { // NEW
    const f = await fixture(t), state = (await f.store.read()).state; // NEW
    const proof = signRecord({ ...f.proof.payload, revision: 2, members: [] }, f.keys.privateKey); // NEW
    const relay = signRecord({ ...f.record('revocation', 'evidence-refresh', {}, state.clock + 1, state.heads).payload, evidenceHashes: [communityHash(proof)] }, f.keys.privateKey); // NEW
    await f.store.accept(relay, [proof]); const revoked = (await f.store.read()).state; assert.equal(revoked.members.size, 0); // NEW
    await assert.rejects(f.store.accept(f.record('after-revocation', 'details', { name: 'Unauthorized', description: '' }, revoked.clock + 1, revoked.heads)), /administrator/); // NEW
}); // NEW

test('minimal valid public source proofs remain byte-verifiable through directory checkpoint and restart without a display name', async t => { // NEW
    const f = await fixture(t), { name, ...payload } = f.proof.payload, proof = signRecord(payload, f.keys.privateKey), genesis = f.record('minimal-genesis', 'create', { name: 'Community', description: '', evidence: proof, anchor: f.anchor }, 1, []), genesisHash = communityHash(genesis); // NEW
    const parameters = { ...f.parameters, genesisHash, directory: path.join(f.root, 'minimal'), profile: path.join(f.root, 'minimal-private') }, store = createCommunityCurrentState(parameters); // NEW
    await store.initialize(genesis); await store.checkpoint(); const reopened = createCommunityCurrentState(parameters), state = (await reopened.read()).state; assert.equal(state.gardens[0].name, 'Garden project'); // NEW
    assert.equal((await readCommunityProof(await reopened.exportEvidence({ shareId: f.anchor.shareId }), { id: 'community', genesis, genesisHash }, { repository: reopened.proofRepository })).require('gardens', 'diagram').name, 'Garden project'); // NEW
}); // NEW

test('scoped private source authority cannot replace public community membership or initialize public discovery', async t => { // NEW
    const f = await fixture(t), before = (await f.store.read()).state, privateProof = signRecord({ ...f.proof.payload, revision: f.proof.payload.revision + 1, privateAuthority: true }, f.keys.privateKey), original = f.record('reject-private-roster', 'evidence-refresh', {}, before.clock + 1, before.heads); // NEW
    await assert.rejects(f.store.accept(signRecord({ ...original.payload, evidenceHashes: [communityHash(privateProof)] }, f.keys.privateKey), [privateProof]), /scoped private authority/); // NEW
    assert.deepEqual((await f.store.read()).state.evidence.get(f.anchor.shareId), before.evidence.get(f.anchor.shareId)); // NEW
    const genesis = f.record('private-genesis', 'create', { name: 'Community', description: '', evidence: privateProof, anchor: f.anchor }, 1, []); assert.throws(() => applyCommunityDecision(null, genesis, communityHash(genesis)), /full public proof/); // NEW
}); // NEW

/** Both geographic choices survive the signed directory's current-state path. */ // NEW
test('community city updates survive checkpoint evidence and restart while missing locations are rejected', async t => { // NEW
    const f = await fixture(t); // NEW
    for (const homeLocation of [{ kind: 'city', cityId: 'elsewhere', name: 'Other city', region: 'Other region', country: 'Canada' }, { kind: 'city', cityId: 'another', name: 'Another city', region: 'Other region', country: 'Canada' }]) { // NEW
        const state = (await f.store.read()).state; await f.store.accept(f.record('location-' + homeLocation.cityId, 'details', { name: 'Community', description: '', homeLocation }, state.clock + 1, state.heads)); // NEW
        assert.deepEqual((await f.create().read()).state.community.homeLocation, homeLocation); // NEW
        assert.deepEqual((await readCommunityProof(await f.store.exportEvidence(), { id: 'community', genesis: f.genesis, genesisHash: f.genesisHash }, { repository: f.store.proofRepository })).snapshot.payload.state.metadata.community.homeLocation, homeLocation); // NEW
    } // NEW
    const state = (await f.store.read()).state; await assert.rejects(f.store.accept(f.record('missing-location', 'details', { name: 'Community', homeLocation: null }, state.clock + 1, state.heads)), /home city/u); // NEW
}); // NEW

/** Immutable signed pages must remain readable while the accepted-state owner is waiting on disk. */ // NEW
test('signed proof point reads do not wait behind a blocked accepted head publication', async t => { // NEW
    const f = await fixture(t); let blocked = false, entered, release; const waiting = new Promise(resolve => { entered = resolve; }), gate = new Promise(resolve => { release = resolve; }); // NEW
    const store = f.create({ writeAtomic: async (filename, text) => { if (blocked && filename.endsWith(path.join('heads', 'device.json'))) { entered(); await gate; } return f.parameters.writeAtomic(filename, text); } }); // NEW
    const before = await store.read(); blocked = true; const publishing = store.accept(f.record('blocked-head', 'details', { name: 'Next directory', description: '' }, before.state.clock + 1, before.state.heads)); // NEW
    await waiting; let timer; // NEW
    try { // NEW
        const ref = await Promise.race([store.exportEvidence(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Point read waited behind the accepted-state queue.')), 5000); })]); // NEW
        const selected = await readCommunityProof(ref, { id: 'community', genesis: f.genesis, genesisHash: f.genesisHash }, { repository: store.proofRepository }); assert.equal(selected.facts.metadata.community.name, 'Community'); // NEW
    } finally { clearTimeout(timer); blocked = false; release(); await publishing; } // NEW
    assert.equal((await store.read()).state.community.name, 'Next directory'); // NEW
}); // NEW

/** Hosted directory authority is a scoped service grant, not a fabricated administrator membership. */ // NEW
/** Use an actual verified transition, successor store and transport. Only the runtime's command dispatch is local. */ // NEW
async function handoffMobile(t, f, entry, baseUrl, directory) {
    const { hosting, worker, operator, next } = await transferToHost(f, entry);
    const scope = hosting.offer.payload.scope;
    const transport = createCommunityTransport({ ...f.parameters, profile: path.join(f.root, 'hosted-private'), userDataPath: f.root,
        initialize: async () => {}, deviceId: () => 'hosted-worker', keys: () => worker });
    const runtime = { communities: { ...transport, proofRepositoryFor: async () => next.proofRepository,
        async current({ operation, selection, intent }) {
            if (operation === 'proof') return next.exportEvidence(selection);
            const state = (await next.read()).state, members = memberPrincipals(state, null, 'community');
            if (operation === 'memberContext') return { group: scope, directory, members, state, owner: true, available: true,
                coordinator: { deviceId: 'hosted-worker', publicKey: worker.publicKey } };
            assert.equal(operation, 'memberCommit');
            const prepared = await createMemberMessageArchive({ directory, writeImmutable: durableImmutable }).prepare(state, intent, scope, members, Date.now());
            if (!prepared.duplicate) await next.accept(signRecord({ schema: 3, contractRevision: SYNC_PROTOCOL.contractRevision,
                id: 'delivery-' + intent.payload.operationId, kind: 'member-message-record', communityId: entry.id, clock: state.clock + 1,
                parents: state.heads, authorDeviceId: 'hosted-worker', actorIdentityId: null, evidenceHashes: [], data: {}, memberMessage: prepared }, worker.privateKey));
        } } };
    const gateway = hostedMobileGateway({ runtime, enrollment: { scope, entry, hosting }, operator, root: path.join(f.root, 'hosted-private'),
        now: Date.now, baseUrl, allowLoopback: true, onError(error) { throw error; } });
    t.after(() => gateway.stop());
    return gateway;
}

test('hosted community consent survives checkpoint restart and authenticates a nonhuman successor', async t => { // NEW
    const f = await fixture(t, { capabilities: { communities: true, handoff: true, takeover: true } }), entry = { id: 'community', genesis: f.genesis, genesisHash: f.genesisHash }; // NEW
    await transferToHost(f, entry);
});

async function transferToHost(f, entry) { // NEW
    const { hosting, worker, operator } = hostingFixture({ kind: 'community', id: entry.id, anchor: entry.genesisHash }, { at: Date.now() }); // NEW
    const before = (await f.store.read()).state; // NEW
    await f.store.accept(f.record('hosting-consent', 'coordination', { operation: 'hosting', hosting, revision: 0, at: Date.now() }, before.clock + 1, before.heads)); // NEW
    await f.store.checkpoint(); const restarted = f.create(); const state = (await restarted.read()).state; // NEW
    assert.equal(state.members.has('hosted-worker'), false); assert.equal(state.administrators.includes('hosted-worker'), false); // NEW
    assert.equal(state.coordination.hosting.approvedBy, 'identity'); // NEW
    const view = await readCommunityProof(await restarted.exportEvidence({ candidateIds: ['hosted-worker'] }), entry, { repository: restarted.proofRepository }); // NEW
    assert.equal(view.candidate('hosted-worker').publicKey, worker.publicKey); assert.equal(view.candidate('hosted-worker').source, 'hosted'); // NEW
    const next = f.create({ deviceId: 'hosted-worker', keys: worker, profile: path.join(f.root, 'hosted-private') }); // NEW
    await next.read(); const readiness = await next.coordinatorReadiness(), position = await restarted.coordinationPosition({ candidateIds: ['hosted-worker'] }); // NEW
    const candidate = view.candidate('hosted-worker'); // NEW
    const transition = signRecord({ version: 1, kind: 'coordinator-transition', shareId: 'community', diagramId: 'community', parent: { epoch: readiness.payload.parent.epoch, sequence: readiness.payload.parent.sequence, hash: readiness.payload.parent.hash }, checkpointId: position.checkpointId, successorDeviceId: candidate.deviceId, successorPublicKey: candidate.publicKey, rank: candidate.rank, successionOrder: candidate.successionOrder, coordinationSnapshot: digest(canonical(state.coordination)), mode: 'planned', authorDeviceId: 'device', readiness, parentEvidenceRef: position.communityProofRef }, f.keys.privateKey); // NEW
    await restarted.beginCoordinatorHandoff(transition); await next.adoptCoordinator(transition); // NEW
    const accepted = await readCommunityProof(await next.exportEvidence(), entry, { repository: next.proofRepository }); // NEW
    assert.equal(accepted.role.deviceId, 'hosted-worker'); assert.equal(accepted.snapshot.payload.requiredExtensions.hostedCoordination, 1); // NEW
    return { hosting, worker, operator, next };
} // CHANGE
