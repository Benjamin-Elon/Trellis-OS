/** Production accepted-store CSA regressions with independent owner/member identities. */ // NEW
import test from 'node:test';
import { generateKeyPairSync } from 'node:crypto';
import assert from 'node:assert/strict';
import { writeAtomic, writeImmutable } from '../src/main/trellis-syncthing-service.js';
import { requiredCoordinatorExtensions } from '../src/main/trellis-coordinator-policy.js';

import { setup } from './helpers/csa-integration.mjs'; // NEW

function projectTeam(t) {
    const pair = generateKeyPairSync('ed25519');
    return setup(t, {
        alice: { projectOwnership: 1, projectOwners: ['bob'] },
        bob: { deviceId: 'bob-device', keys: { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey } }
    });
}

test('a second Project Owner manages the same season and cannot duplicate its capacity', async t => {
    const f = await projectTeam(t);
    await f.command('publish', 'csa.publish', f.data);
    const view = await f.read('bob');
    assert.equal(view.owner, true);
    assert.equal(view.season.owner, 'alice');
    await assert.rejects(f.command('publish-again', 'csa.publish', f.data, 'bob', 'second-season'), /active season/);
    await f.command('withdraw', 'csa.withdraw', {}, 'bob');
    assert.equal((await f.read()).season.visible, false);
});

async function farmShareTeam(t) {
    const { createCsaRuntime } = await import('../src/main/trellis-csa-runtime.js');
    const { createCsaService } = await import('../src/main/trellis-csa-service.js');
    const { inspectDiagram } = await import('../src/main/trellis-share-protocol.js');
    const path = await import('node:path');
    const f = await projectTeam(t), { canvas, store, transport, userId } = f.alice;
    const endpoint = await transport.endpoint(), identity = { identityId: 'alice', generation: 1 };
    const runtime = createCsaRuntime({ profile: path.join(f.root, 'producer'), canvases: () => [canvas], storeFor: () => store,
        transport: { ...transport, ...f.communityTransport }, configureChannel: async () => {}, writeAtomic, writeImmutable,
        isOnline: () => true, now: () => Date.parse('2026-05-01T12:00:00Z') });
    f.cleanups.push(async () => { runtime.cancel(); await runtime.drain(); });
    const fresh = profile => createCsaService({ identities: {
        session: () => identity, requireSession: async () => {}, metadataRoot: () => path.join(f.root, profile),
        transport: async () => ({ csa: runtime, backgroundStatus: () => ({ state: 'syncing' }) }),
        communityArchive: (method, value, channel) => method === 'seal' ? transport.seal(value, [endpoint], channel) : transport.open(value, channel)
    }, communities: { exchangeDirectory: f.discovery } });
    async function directoryListing() {
        await runtime.tick();
        assert.deepEqual(runtime.status(), []);
        return (await f.directory.read()).state.exchangeListings?.season;
    }
    async function removePublisher() {
        const { xml } = await store.snapshot(), parsed = inspectDiagram(xml);
        parsed.store.users.find(row => row.portableIdentityId === 'bob').admin = false;
        parsed.cells.find(row => row.node.hasAttribute('trellis_users_json')).node.setAttribute('trellis_users_json', JSON.stringify(parsed.store));
        const reply = await store.action('editor', userId, { kind: 'save', proposalId: 'demote-bob', baseXml: xml,
            xml: parsed.document.serialize(), usersPolicyAction: true });
        assert.equal(reply.ok, true, reply.reason);
    }
    await f.command('publish-by-bob', 'csa.publish', f.data, 'bob');
    return { f, runtime, fresh, directoryListing, removePublisher };
}

test('fresh Project Owners find an unpublished farm share without browsing it or creating duplicate contacts', async t => {
    const { f, fresh, runtime } = await farmShareTeam(t);
    await f.command('unpublish-by-bob', 'csa.withdraw', {}, 'bob');
    const service = fresh('new-profile');
    for (let visit = 0; visit < 2; visit++) {
        const result = await service.list({ communityId: f.entry.id });
        assert.deepEqual(result.errors, []);
        assert.equal(result.offers.length, 0);
        assert.deepEqual(result.enrollments.map(row => [row.seasonId, row.owner, row.season.visible]), [['season', true, false]]);
    }
    assert.deepEqual((await runtime.projectSeasons('bob')).seasons, [], 'Alice’s device cannot claim Bob’s role');
    assert.equal((await fresh('direct-read').read({ seasonId: 'season' })).owner, true);
    await service.command({ kind: 'csa.end', target: 'season', operationId: 'alice-close',
        data: { reason: 'Closed', announcement: 'Remaining pickups are cancelled.' } });
    assert.equal((await fresh('after-closure').list()).enrollments.length, 0);
    await f.command('replacement', 'csa.publish', f.data, 'alice', 'replacement');
});

test('after publisher demotion the current owner can withdraw, republish and close the directory offer without changing the seller', async t => {
    const { f, fresh, directoryListing, removePublisher } = await farmShareTeam(t);
    const service = fresh('alice'), first = await directoryListing();
    assert.equal(first.operator, 'bob');
    assert.equal((await service.list({ communityId: f.entry.id })).enrollments.length, 1);
    await removePublisher();
    assert.equal((await service.read({ seasonId: 'season' })).needsPublisher, true);
    const act = (kind, data = {}) => service.command({ kind, target: 'season', operationId: kind.replace('.', '-'), data });
    await act('csa.withdraw');
    assert.equal((await service.read({ seasonId: 'season' })).publicationPending, true);
    const hidden = await directoryListing();
    assert.equal(hidden.visible, false);
    assert.equal(hidden.offerRevision, first.offerRevision + 1);
    await assert.rejects(f.read('bob'), /Current CSA access/);
    await act('csa.republish');
    const visible = await directoryListing();
    assert.equal(visible.visible, true);
    assert.equal(visible.operator, 'alice');
    const current = await service.read({ seasonId: 'season' });
    assert.equal(current.season.owner, 'bob');
    assert.equal(current.publicationPending, false);
    await act('csa.end', { reason: 'Farm closed', announcement: 'No more pickups this season.' });
    assert.equal((await directoryListing()).visible, false);
    assert.equal((await f.read()).season.owner, 'bob');
});

test('accepted CSA publication locks saved recipes and exact retry cannot duplicate a season', async t => {
    const f = await setup(t), first = await f.command('publish', 'csa.publish', f.data);
    assert.deepEqual(await f.command('publish', 'csa.publish', f.data), first);
    const { season } = await f.read();
    assert.deepEqual(season.pickups.map(row => row.plannedDate), ['2026-06-01', '2026-06-15', '2026-06-29']);
    assert.equal(requiredCoordinatorExtensions(await f.alice.store.snapshot(), f.alice.canvas).csaSeasons, 2); // CHANGE: compact-contact routing requires an enforcing successor.
    await assert.rejects(f.command('publish2', 'csa.publish', f.data, 'alice', 'another-season'), /active season/);
    const account = await f.alice.store.workspaceRead('csa', f.alice.userId);
    await assert.rejects(f.alice.store.workspaceCommand('csa', f.alice.userId, { command: { kind: 'plan.remove', year: 2026 }, baseRevision: account.revision }, 'remove-linked-plan', [await f.alice.transport.endpoint()]), /active CSA season/);
    const imported = structuredClone(account.value); imported.plans['2026'].crops[0].packages[0].baseQty = 2; // NEW
    await assert.rejects(f.alice.store.workspaceCommand('csa', f.alice.userId, { command: { kind: 'plan.publish', year: 2026, plan: imported.plans['2026'] }, baseRevision: account.revision }, 'change-locked-unit', [await f.alice.transport.endpoint()]), /active CSA season/); // NEW
    assert.doesNotMatch((await f.alice.store.snapshot()).xml, /PRIVATE ADDRESS|Summer CSA/);
});

test('CSA request and acceptance retain quotes and reveal private pickup details only after acceptance', async t => {
    const f = await setup(t); await f.command('publish', 'csa.publish', f.data);
    const initial = await f.read('bob'); assert.equal(initial.season.pickups[0].location, undefined);
    await f.command('request', 'csa.request', { id: 'enrollment', sizeId: 'base', count: 1, pickupId: 'pickup-2026-06-01', offerRevision: 1 }, 'bob');
    assert.equal((await f.read('bob')).season.enrollments[0].quote.total, 30);
    await f.command('accept', 'csa.decide', { enrollmentId: 'enrollment', accept: true });
    const member = (await f.read('bob')).season;
    assert.equal(member.pickups[0].location, 'PRIVATE ADDRESS'); assert.equal(member.allocations, undefined); assert.equal(member.contacts, undefined);
    assert.equal(member.enrollments.length, 1);
    await assert.rejects(f.command('reduce', 'csa.increase', { enrollmentId: 'enrollment', sizeId: 'base', count: 1, pickupId: 'pickup-2026-06-15' }), /Only prospective increases/);
    await assert.rejects(f.command('withdraw', 'csa.request.withdraw', { enrollmentId: 'enrollment' }, 'bob'), /pending request/);
});

test('CSA unpublication blocks new requests and correction supersedes requests while changing the plan atomically', async t => {
    const f = await setup(t); await f.command('publish', 'csa.publish', f.data);
    await f.command('request', 'csa.request', { id: 'enrollment', sizeId: 'base', count: 1, pickupId: 'pickup-2026-06-01', offerRevision: 1 }, 'bob');
    await f.command('withdraw', 'csa.withdraw');
    const plan = structuredClone(f.plan); plan.csa.end = '2026-06-15';
    await f.command('correct', 'csa.correct', { ...f.data, plan });
    assert.equal((await f.read()).season.enrollments.enrollment.status, 'superseded');
    assert.equal((await f.alice.store.workspaceRead('csa', f.alice.userId)).value.plans['2026'].csa.end, '2026-06-15');
    await assert.rejects(f.command('request2', 'csa.request', { id: 'new', sizeId: 'base', count: 1, pickupId: 'pickup-2026-06-01', offerRevision: 1 }, 'bob'), /offer changed/);
});

test('CSA collection enforces windows and append-only correction preserves the frozen allocation', async t => {
    const f = await setup(t); await f.command('publish', 'csa.publish', f.data);
    await f.command('request', 'csa.request', { id: 'enrollment', sizeId: 'base', count: 1, pickupId: 'pickup-2026-06-01', offerRevision: 1 }, 'bob');
    await f.command('accept', 'csa.decide', { enrollmentId: 'enrollment', accept: true });
    const collection = { enrollmentId: 'enrollment', pickupId: 'pickup-2026-06-01' };
    await assert.rejects(f.command('early', 'csa.collect', collection, 'bob'), /window has not opened/);
    const preview = await f.read('alice', 'preview');
    await f.command('apply', 'csa.apply', { previewDigest: preview.previewDigest });
    f.setTime(Date.parse('2026-06-01T16:30:00Z'));
    await f.command('report', 'csa.collect', collection, 'bob');
    await f.command('confirm', 'csa.collect', { ...collection, confirm: true });
    const before = (await f.read()).season;
    await f.command('correction', 'csa.collection.correct', { ...collection, status: 'missed', reason: 'Confirmed the wrong subscriber.' });
    const after = (await f.read()).season;
    assert.equal(after.pickups[0].frozen, true); assert.deepEqual(after.allocations[collection.pickupId], before.allocations[collection.pickupId]);
    assert.equal(after.enrollments.enrollment.collections[collection.pickupId].corrects, 'confirm');
});

test('production CSA facade publishes and a member without the producer canvas enrolls through encrypted request heads', async t => {
    const { createCsaRuntime, csaContactId } = await import('../src/main/trellis-csa-runtime.js'); // CHANGE
    const fs = await import('node:fs/promises'), path = await import('node:path'); // NEW
    const { createProofRepository } = await import('../src/main/trellis-proof-repository.js'); // NEW
    const { createCsaService } = await import('../src/main/trellis-csa-service.js');
    const { signRecord } = await import('../src/main/trellis-share-protocol.js');
    const f = await setup(t), profile = (await import('node:path')).default.join(f.root, 'csa-transport');
    const current = async () => ({ ...(await f.directory.read()), pending: false, online: true });
    const endpoints = await Promise.all(Object.values(f.gardens).map(source => source.transport.endpoint()));
    const advertisements = []; let delayedReply, delayedRestore, replyReads = 0; // CHANGE
    const transportFor = source => ({ ...source.transport, ...f.communityTransport, open: async (sealed, channel) => { // CHANGE
        const value = await source.transport.open(sealed, channel); // NEW
        if (source === f.bob && channel.startsWith('csa-reply-')) { // NEW
            if (!delayedReply) { // NEW
                delayedReply = value.requestId; const ref = value.evidence.payload.coordination.ref; // NEW
                const repository = createProofRepository({ directory: path.join(profile, 'exchange-channels', csaContactId(f.alice.anchor), '.trellis/proofs'), scope: ref.scope }), filename = repository.own.location(ref); // NEW
                await fs.rename(filename, filename + '.delayed'); // NEW: deliver the signed reply ahead of one immutable dependency.
                delayedRestore = new Promise(resolve => setTimeout(resolve, 200)).then(() => fs.rename(filename + '.delayed', filename)); // NEW
            } // NEW
            if (value.requestId === delayedReply) replyReads++; // NEW
        } // NEW
        return value; // NEW
    }, publishCsa: async ({ advertisement }) => {
        advertisements.push(structuredClone(advertisement)); // NEW
        const { state } = await f.directory.read(), seedEvidence = await f.alice.evidence(); // NEW
        const evidence = signRecord({ ...seedEvidence.payload, exchangeScopes: seedEvidence.payload.exchangeScopes.map(scope => ({ ...scope, capabilities: ['manage_seed_exchange', 'manage_csa', 'publish_csa'] })) }, f.alice.keys.privateKey); // NEW
        const { canonical, digest } = await import('../src/main/trellis-share-protocol.js');
        const record = await f.alice.transport.sign({ schema: 3, kind: 'exchange-listing', id: 'publication-' + digest(canonical([advertisement, state.heads])), communityId: f.entry.id, actorIdentityId: null, clock: state.clock + 1, parents: state.heads, evidenceHashes: [digest(canonical(evidence))], data: advertisement }); // CHANGE: sign current community records.
        await f.directory.accept(record, [evidence]); return { listing: (await f.directory.read()).state.exchangeListings?.[advertisement.id] }; // CHANGE
    } });
    let time = Date.parse('2026-05-01T12:00:00Z');
    const makeRuntime = source => createCsaRuntime({ profile, canvases: () => source === f.alice ? [source.canvas] : [], storeFor: () => source.store, transport: transportFor(source), configureChannel: async () => {}, writeAtomic, writeImmutable, isOnline: () => true, now: () => time });
    let aliceRuntime = makeRuntime(f.alice); const bobRuntime = makeRuntime(f.bob); // CHANGE
    f.cleanups.push(async () => { aliceRuntime.cancel(); bobRuntime.cancel(); await Promise.all([aliceRuntime.drain(), bobRuntime.drain()]); await delayedRestore; }); // CHANGE
    const directory = input => f.discovery(input); // CHANGE
    function facade(source, runtime) {
        const identity = { identityId: source.identityId, generation: 1 };
        return createCsaService({ identities: { requireSession: async () => {}, session: () => identity, metadataRoot: () => (awaitPath(source.identityId)), transport: async () => ({ csa: runtime, backgroundStatus: () => ({ state: 'syncing' }) }), communityArchive: (method, value, channel) => method === 'seal' ? source.transport.seal(value, [endpoints.find(endpoint => endpoint.payload.deviceId === source.deviceId)], channel) : source.transport.open(value, channel) }, communities: { exchangeDirectory: directory } });
    }
    const awaitPath = identity => profile + '-' + identity;
    const alice = facade(f.alice, aliceRuntime), bob = facade(f.bob, bobRuntime);
    aliceRuntime.start();
    const accepted = await alice.command({ kind: 'csa.publish', operationId: 'service-publish', communityId: f.entry.id, data: { ...f.data, id: 'service-season' } });
    assert.equal(accepted.state, 'accepted');
    const until = async check => { const deadline = Date.now() + 10000; while (Date.now() < deadline) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 50)); } throw new Error('CSA integration observation timed out. ' + JSON.stringify({ runtime: aliceRuntime.status(), rejected: (await f.directory.read()).state.rejected })); };
    await until(async () => (await bob.list({ communityId: f.entry.id })).offers.length === 1);
    const offer = (await bob.list({ communityId: f.entry.id })).offers[0];
    const request = await bob.command({ kind: 'csa.request', communityId: f.entry.id, target: offer.id, operationId: 'service-request', data: { id: 'member-enrollment', sizeId: 'base', count: 1, pickupId: 'pickup-2026-06-01', offerRevision: offer.offerRevision } });
    assert.equal(request.state, 'accepted', JSON.stringify(aliceRuntime.status())); // CHANGE
    assert.ok(replyReads >= 2, 'The original signed reply waits for its dependency without a new delivery identity.'); // NEW
    await alice.command({ kind: 'csa.decide', target: offer.id, operationId: 'service-accept', data: { enrollmentId: 'member-enrollment', accept: true } });
    const member = await bob.read({ seasonId: offer.id });
    assert.equal(member.owner, false); assert.equal(member.season.enrollments.length, 1);
    assert.equal(member.season.pickups[0].location, 'PRIVATE ADDRESS');
    assert.equal(member.season.allocations, undefined);
    assert.equal((await f.bob.store.snapshot()).exchangeRecords[offer.id], undefined, 'the subscriber never downloads producer accepted state');
    const book = Object.values((await f.alice.store.snapshot()).exchangeRecords).find(head => head.csa?.contacts); assert.ok(book); // NEW
    const contactIndex = await f.owner.inspect(book.id); assert.equal(Object.keys(contactIndex.communities).length, 1); assert.equal(Object.keys(contactIndex.entries).length, 0); // NEW
    await assert.rejects(f.read('bob', 'read', { seasonId: book.id }), /unavailable/); // NEW
    await assert.rejects(f.command('read-contact-index-as-season', 'csa.message', { enrollmentId: 'member-enrollment', text: 'Invalid target' }, 'bob', book.id), /accepted CSA season/); // NEW
    const originalAdvertisement = advertisements.find(row => row.listing.visible); // NEW
    await alice.command({ kind: 'csa.withdraw', target: offer.id, operationId: 'service-withdraw' }); // NEW
    await until(async () => (await f.directory.read()).state.exchangeListings[offer.id]?.visible === false); // NEW
    await assert.rejects(transportFor(f.alice).publishCsa({ advertisement: originalAdvertisement }), /revision|superseded|stale/i); // NEW
    assert.equal((await f.directory.read()).state.exchangeListings[offer.id].visible, false); // NEW
    await alice.command({ kind: 'csa.end', target: offer.id, operationId: 'service-close-before-departure', data: { reason: 'Closed season', announcement: 'Existing private settlement continues.' } }); // NEW
    await f.owner.archiveClosed(offer.id); // NEW
    await f.directory.accept(f.communityRecord(f.alice, 'detach', { diagramId: f.alice.canvas.diagramId }, (await f.directory.read()).state)); // NEW
    await f.alice.associate('unbind', { communityId: f.entry.id, generation: 'producer-left' }); // NEW
    assert.equal((await f.alice.store.snapshot()).community.bootstrap, null); // NEW
    aliceRuntime.cancel(); await aliceRuntime.drain(); aliceRuntime = makeRuntime(f.alice); aliceRuntime.start(); // NEW
    const retained = await bob.command({ kind: 'csa.message', target: offer.id, operationId: 'service-after-producer-departure', data: { enrollmentId: 'member-enrollment', text: 'Settlement after the producer left.' } }); // NEW
    assert.equal(retained.state, 'accepted'); // NEW
    const restoredOwner = facade(f.alice, aliceRuntime), thread = await restoredOwner.read({ seasonId: offer.id, method: 'thread', enrollmentId: 'member-enrollment' }); // NEW
    assert.ok(thread.page.entries.some(row => row.text === 'Settlement after the producer left.')); // NEW
});

test('CSA competing owner approvals serialize against dated capacity while pending requests hold no space', async t => {
    const f = await setup(t); await f.command('publish', 'csa.publish', f.data);
    for (const member of ['alice', 'bob']) await f.command('request-' + member, 'csa.request', { id: 'enroll-' + member, sizeId: 'base', count: 1, pickupId: 'pickup-2026-06-01', offerRevision: 1 }, member);
    const outcomes = await Promise.allSettled(['alice', 'bob'].map(member => f.command('accept-' + member, 'csa.decide', { enrollmentId: 'enroll-' + member, accept: true })));
    assert.equal(outcomes.filter(row => row.status === 'fulfilled').length, 1);
    assert.match(outcomes.find(row => row.status === 'rejected').reason.message, /capacity/);
    assert.equal(Object.values((await f.read()).season.enrollments).filter(row => row.status === 'accepted').length, 1);
});

test('CSA exact bulk replay and private replies retain one recipient-scoped history', async t => {
    const f = await setup(t); await f.command('publish', 'csa.publish', f.data);
    await f.command('request', 'csa.request', { id: 'enrollment', sizeId: 'base', count: 1, pickupId: 'pickup-2026-06-01', offerRevision: 1 }, 'bob');
    await f.command('accept', 'csa.decide', { enrollmentId: 'enrollment', accept: true });
    await f.command('bulk', 'csa.bulk', { text: 'Bring your own bag.' });
    await f.command('bulk', 'csa.bulk', { text: 'Bring your own bag.' });
    await f.command('reply', 'csa.message', { enrollmentId: 'enrollment', text: 'I will bring one.' }, 'bob');
    const page = (await f.read('bob', 'thread')).page;
    assert.equal(page.entries.filter(row => row.text === 'Bring your own bag.').length, 1);
    assert.equal(page.entries.filter(row => row.text === 'I will bring one.').length, 1);
    const preview = await f.read('alice', 'preview');
    await f.command('later', 'csa.message', { enrollmentId: 'enrollment', text: 'Thank you.' });
    await assert.rejects(f.command('stale-preview', 'csa.apply', { previewDigest: preview.previewDigest }), /stale/);
    await assert.rejects(f.read('bob', 'preview'), /Only the owner/);
});

test('closed CSA history remains writable for settlement after archival and replacement uses a new identity', async t => {
    const f = await setup(t); await f.command('publish', 'csa.publish', f.data);
    await f.command('request', 'csa.request', { id: 'enrollment', sizeId: 'base', count: 1, pickupId: 'pickup-2026-06-01', offerRevision: 1 }, 'bob');
    await f.command('accept', 'csa.decide', { enrollmentId: 'enrollment', accept: true });
    await f.command('close', 'csa.end', { reason: 'Owner illness', announcement: 'The season is ending early.' });
    await f.owner.archiveClosed('season');
    await f.command('settlement', 'csa.message', { enrollmentId: 'enrollment', text: 'Please contact me about the completed pickup.' }, 'bob');
    assert.equal((await f.read()).season.state, 'ended');
    await f.command('replacement', 'csa.publish', f.data, 'alice', 'replacement-season');
    assert.deepEqual((await f.owner.inspect('replacement-season')).enrollments, {});
    await assert.rejects(f.command('reopen', 'csa.publish', f.data), /new CSA season/);
});

test('rejected CSA capacity decisions keep an exact negative outcome even when capacity later grows', async t => { // NEW
    const f = await setup(t); await f.command('publish', 'csa.publish', f.data);
    for (const member of ['alice', 'bob']) await f.command('request-' + member, 'csa.request', { id: 'enroll-' + member, sizeId: 'base', count: 1, pickupId: 'pickup-2026-06-01', offerRevision: 1 }, member);
    await f.command('accept-alice', 'csa.decide', { enrollmentId: 'enroll-alice', accept: true });
    const decision = { enrollmentId: 'enroll-bob', accept: true };
    await assert.rejects(f.command('accept-bob', 'csa.decide', decision), /capacity/);
    await f.command('capacity', 'csa.capacity', { capacity: 2 });
    await assert.rejects(f.command('accept-bob', 'csa.decide', decision), /capacity/);
    assert.equal((await f.read('alice', 'outcome', { operationId: 'accept-bob' })).outcome.state, 'rejected');
    await f.command('accept-bob-reviewed', 'csa.decide', decision);
    assert.equal((await f.read()).season.enrollments['enroll-bob'].status, 'accepted');
});

test('a pickup confirmation fences a racing allocation preview and later revisions preserve its whole allocation', async t => { // NEW
    const f = await setup(t); await f.command('publish', 'csa.publish', f.data);
    await f.command('request', 'csa.request', { id: 'enrollment', sizeId: 'base', count: 1, pickupId: 'pickup-2026-06-01', offerRevision: 1 }, 'bob');
    await f.command('accept', 'csa.decide', { enrollmentId: 'enrollment', accept: true });
    const initial = await f.read('alice', 'preview'); await f.command('apply', 'csa.apply', { previewDigest: initial.previewDigest });
    const racing = await f.read('alice', 'preview'); f.setTime(Date.parse('2026-06-01T16:00:00Z'));
    await f.command('confirm', 'csa.collect', { enrollmentId: 'enrollment', pickupId: 'pickup-2026-06-01', confirm: true });
    const frozen = (await f.read()).season.allocations['pickup-2026-06-01'];
    await assert.rejects(f.command('racing-apply', 'csa.apply', { previewDigest: racing.previewDigest }), /stale/);
    const fresh = await f.read('alice', 'preview'); await f.command('future-apply', 'csa.apply', { previewDigest: fresh.previewDigest });
    assert.deepEqual((await f.read()).season.allocations['pickup-2026-06-01'], frozen);
});

test('replacement budgets retain real consumed yield across crop renaming and rejected repeat closure', async t => { // NEW
    const { projectSavedCsa } = await import('../src/main/trellis-csa-projection.js');
    const { portableProjectXml } = await import('../src/main/trellis-reference-snapshots.js');
    const f = await setup(t), state = await f.alice.store.snapshot();
    const planting = '<object id="harvest" tiler_group="1" plant_id="1" plant_count="30" season_start_year="2026" harvest_start="2026-06-01" harvest_end="2026-06-30"><mxCell parent="garden" vertex="1"/></object>';
    await f.alice.store.action('planting-editor', f.alice.userId, { kind: 'open-view', explicitRefresh: true });
    const saved = await f.alice.store.action('planting-editor', f.alice.userId, { kind: 'save', proposalId: 'planting-facts', baseXml: state.xml, xml: state.xml.replace('</root>', planting + '</root>'), explicitRefresh: true });
    assert.equal(saved.ok, true, saved.reason);
    await f.command('publish', 'csa.publish', f.data);
    await f.command('request', 'csa.request', { id: 'enrollment', sizeId: 'base', count: 1, pickupId: 'pickup-2026-06-01', offerRevision: 1 }, 'bob');
    await f.command('accept', 'csa.decide', { enrollmentId: 'enrollment', accept: true });
    const initial = await f.read('alice', 'preview'); assert.ok(initial.forecast.supplyByDate['2026-06-01'].tomato > 0);
    await f.command('apply', 'csa.apply', { previewDigest: initial.previewDigest });
    f.setTime(Date.parse('2026-06-01T16:30:00Z'));
    await f.command('confirm', 'csa.collect', { enrollmentId: 'enrollment', pickupId: 'pickup-2026-06-01', confirm: true });
    const used = (await f.read()).season.allocations['pickup-2026-06-01'][0].rows[0].allocated; assert.ok(used > 0);
    await f.command('close', 'csa.end', { reason: 'Replacement', announcement: 'A fresh season follows.' });
    await assert.rejects(f.command('close-again', 'csa.end', { reason: 'Replacement', announcement: 'A fresh season follows.' }), /closed/);
    const account = await f.alice.store.workspaceRead('csa', f.alice.userId), plan = structuredClone(f.plan);
    plan.crops[0].id = 'renamed'; plan.csa.components[0].cropId = 'renamed'; plan.csa.start = '2026-06-03'; plan.csa.end = '2026-06-17'; plan.csa.recurrence = { frequency: 'weekly', weekday: 3 };
    await f.alice.store.workspaceCommand('csa', f.alice.userId, { command: { kind: 'plan.publish', year: 2026, plan }, baseRevision: account.revision }, 'replacement-plan', [await f.alice.transport.endpoint()]);
    await f.command('replacement', 'csa.publish', f.data, 'alice', 'replacement');
    const result = await f.read('alice', 'preview', { seasonId: 'replacement' }), accepted = await f.alice.store.snapshot(), workspace = (await f.alice.store.workspaceRead('csa', f.alice.userId)).value;
    const original = projectSavedCsa({ ...accepted, xml: await portableProjectXml(accepted.xml, f.alice.canvas.folderPath) }, { ...result.season, start: '2026-06-03', end: '2026-06-17', weekday: 3, components: result.season.pickups.flatMap(row => row.recipe), distributions: {}, completed: {} }, Date.parse('2026-06-01T16:30:00Z'), workspace);
    assert.equal(result.forecast.supplyByDate['2026-06-03'].renamed, Math.max(0, original.supplyByDate['2026-06-03'].renamed - used));
    assert.equal(result.forecast.supplyByDate['2026-06-10'].renamed, original.supplyByDate['2026-06-10'].renamed, 'cancelled future use was released');
});

test('production publication preview hydrates private reference snapshots and materializes older weekly plans', async t => { // NEW
    const { createInventoryService } = await import('../src/main/trellis-inventory-service.js'), f = await setup(t);
    const plan = structuredClone(f.plan); delete plan.csa.recurrence;
    const account = await f.alice.store.workspaceRead('csa', f.alice.userId);
    await f.alice.store.workspaceCommand('csa', f.alice.userId, { command: { kind: 'plan.publish', year: 2026, plan }, baseRevision: account.revision }, 'legacy-weekly-plan', [await f.alice.transport.endpoint()]);
    const daemon = { listCanvases: async () => [{ shareId: f.alice.canvas.shareId, available: true, path: f.alice.canvas.diagramPath }], setContext() {}, forgetContext() {}, workspaceAction: async () => f.alice.store.workspaceRead('csa-preview', f.alice.userId) };
    const inventories = createInventoryService({ identities: { requireSession: async () => {}, session: () => ({ identityId: 'alice', generation: 1 }) }, library: { communitySource: async () => ({ daemon, entry: { shareId: f.alice.canvas.shareId, workerId: f.alice.userId } }) } });
    const preview = await inventories.csaPreview({ garden: f.alice.garden, year: 2026 });
    assert.equal(preview.pickups.length, 5); assert.equal(preview.pickups[0].id, 'pickup-2026-06-01');
    await f.command('publish-legacy', 'csa.publish', f.data);
    assert.equal((await f.read()).season.pickups.length, 5);
});

test('fixed accepted recipes permit direct collection without an applied forecast and late approvals cannot change an open pickup', async t => { // NEW
    const f = await setup(t); await f.command('publish', 'csa.publish', { ...f.data, capacity: 2 });
    for (const member of ['alice', 'bob']) await f.command('request-' + member, 'csa.request', { id: 'enroll-' + member, sizeId: 'base', count: 1, pickupId: 'pickup-2026-06-01', offerRevision: 1 }, member);
    await f.command('accept-bob', 'csa.decide', { enrollmentId: 'enroll-bob', accept: true });
    f.setTime(Date.parse('2026-06-01T16:00:00Z'));
    await assert.rejects(f.command('accept-late', 'csa.decide', { enrollmentId: 'enroll-alice', accept: true }), /unfrozen future/);
    await f.command('confirm-without-forecast', 'csa.collect', { enrollmentId: 'enroll-bob', pickupId: 'pickup-2026-06-01', confirm: true });
    const season = (await f.read()).season, pickup = season.pickups[0];
    assert.equal(pickup.frozen, true); assert.deepEqual(season.allocations[pickup.id][0].rows.map(row => [row.id, row.allocated]), [['enroll-bob', 1]]);
});

test('approved increases keep the original quote and revise only the selected future commitment', async t => { // NEW
    const f = await setup(t); await f.command('publish', 'csa.publish', { ...f.data, capacity: 2 });
    await f.command('request', 'csa.request', { id: 'enrollment', sizeId: 'base', count: 1, pickupId: 'pickup-2026-06-01', offerRevision: 1 }, 'bob');
    await f.command('accept', 'csa.decide', { enrollmentId: 'enrollment', accept: true });
    const original = (await f.read()).season.enrollments.enrollment.originalQuote;
    await f.command('increase', 'csa.increase', { enrollmentId: 'enrollment', sizeId: 'base', count: 2, pickupId: 'pickup-2026-06-15' });
    const season = (await f.read()).season, enrollment = season.enrollments.enrollment;
    assert.deepEqual(enrollment.originalQuote, original); assert.equal(enrollment.changes[0].quote.total, 40);
    assert.equal(season.allocations['pickup-2026-06-01'][0].rows[0].allocated, 1);
    assert.equal(season.allocations['pickup-2026-06-15'][0].rows[0].allocated, 2);
});

test('CSA Activity filters enrollment rows and synchronizes read progress without clearing a newer unread reminder', async t => { // NEW
    const f = await setup(t); await f.command('publish', 'csa.publish', { ...f.data, capacity: 2 });
    for (const member of ['alice', 'bob']) await f.command('request-' + member, 'csa.request', { id: 'enroll-' + member, sizeId: 'base', count: 1, pickupId: 'pickup-2026-06-01', offerRevision: 1 }, member);
    assert.equal((await f.read('bob', 'activity')).rows.length, 1);
    await f.command('accept', 'csa.decide', { enrollmentId: 'enroll-bob', accept: true });
    const progress = (await f.read('bob')).season.activityByEnrollment['enroll-bob'].bob;
    await f.command('read', 'csa.read', { enrollmentId: 'enroll-bob', through: progress.count }, 'bob');
    assert.equal((await f.read('bob', 'activity')).rows[0].unread, 0);
    await f.command('unread', 'csa.unread', { enrollmentId: 'enroll-bob' }, 'bob');
    await f.command('old-read', 'csa.read', { enrollmentId: 'enroll-bob', through: progress.count, reminderVersion: 0 }, 'bob');
    assert.equal((await f.read('bob', 'activity')).rows[0].unread, 1);
    await assert.rejects(f.command('other-read', 'csa.read', { enrollmentId: 'enroll-alice', through: 0 }, 'bob'), /unavailable/);
    f.setTime(Date.parse('2026-06-01T16:00:00Z'));
    const row = (await f.read('bob', 'activity')).rows[0]; assert.equal(row.action, 'csa.collect'); assert.equal(row.pickupId, 'pickup-2026-06-01');
    await f.command('end-with-pending', 'csa.end', { reason: 'Closed', announcement: 'The remaining pickups are cancelled.' }); // NEW
    const pending = (await f.read('alice', 'activity')).rows.find(row => row.enrollmentId === 'enroll-alice'); assert.equal(pending.closed, true); assert.equal(pending.action, undefined); assert.match(pending.status, /closed before/); // NEW
});

test('prospective increases exclude an already frozen pickup moved earlier by an accepted exception', async t => { // NEW
    const f = await setup(t); await f.command('publish', 'csa.publish', { ...f.data, capacity: 2 });
    await f.command('request', 'csa.request', { id: 'enrollment', sizeId: 'base', count: 1, pickupId: 'pickup-2026-06-01', offerRevision: 1 }, 'bob');
    await f.command('accept', 'csa.decide', { enrollmentId: 'enrollment', accept: true });
    await f.command('exception', 'csa.pickup.change', { pickupId: 'pickup-2026-06-29', date: '2026-06-03', cancelled: false, announcement: 'The final basket is available earlier.' });
    f.setTime(Date.parse('2026-06-03T16:00:00Z'));
    await f.command('confirm', 'csa.collect', { enrollmentId: 'enrollment', pickupId: 'pickup-2026-06-29', confirm: true });
    await f.command('increase', 'csa.increase', { enrollmentId: 'enrollment', pickupId: 'pickup-2026-06-15', sizeId: 'base', count: 2 });
    const season = (await f.read()).season;
    assert.equal(season.enrollments.enrollment.changes[0].quote.total, 20);
    assert.deepEqual(season.enrollments.enrollment.changes[0].quote.pickupIds, ['pickup-2026-06-15']);
    assert.equal(season.allocations['pickup-2026-06-29'][0].rows[0].allocated, 1);
    assert.equal(season.allocations['pickup-2026-06-15'][0].rows[0].allocated, 2);
});

for (const shared of [false, true]) test(shared
    ? 'current Project Owners can settle a closed farm share after removing its garden'
    : 'an active CSA preserves its source location and closed settlement keeps the verified project owner after location removal', async t => {
    const { inspectDiagram } = await import('../src/main/trellis-share-protocol.js');
    const f = shared ? await projectTeam(t) : await setup(t);
    await f.command('publish', 'csa.publish', f.data);
    await f.command('request', 'csa.request', { id: 'enrollment', sizeId: 'base', count: 1, pickupId: 'pickup-2026-06-01', offerRevision: 1 }, 'bob');
    await f.command('accept', 'csa.decide', { enrollmentId: 'enrollment', accept: true });
    async function remove(id) {
        const state = await f.alice.store.snapshot(), parsed = inspectDiagram(state.xml), garden = parsed.cells.find(cell => cell.id === 'garden');
        garden.node.parentNode.removeChild(garden.node);
        await f.alice.store.action('remove-source', f.alice.userId, { kind: 'open-view', explicitRefresh: true });
        return f.alice.store.action('remove-source', f.alice.userId, { kind: 'save', proposalId: id, baseXml: state.xml, xml: parsed.document.serialize(), explicitRefresh: true });
    }
    await assert.rejects(remove('remove-active-csa'), /active CSA season/); // CHANGE
    await f.command('close', 'csa.end', { reason: 'Source garden closes', announcement: 'Remaining pickups are cancelled.' }); await f.owner.archiveClosed('season');
    const removed = await remove('remove-closed-csa'); assert.equal(removed.ok, true, removed.reason);
    assert.equal((await f.read()).owner, true);
    assert.equal((await f.read('bob')).owner, shared);
    await f.command('owner-settlement', 'csa.message', { enrollmentId: 'enrollment', text: 'Your settlement thread remains available.' }, shared ? 'bob' : 'alice');
    assert.ok((await f.read('bob', 'thread')).page.entries.some(row => row.text === 'Your settlement thread remains available.'));
});

test('an authenticated identity device receives member access while producer privileges require its current project binding', async t => { // NEW
    const f = await setup(t); await f.command('publish', 'csa.publish', f.data);
    // The authorization fixture supplies a verified additional identity device; it has no producer-project binding. // NEW
    const request = { seasonId: 'season', identityId: 'alice', endpoint: await f.bob.transport.endpoint(), communityId: f.entry.id };
    const publicView = await f.owner.read(request); assert.equal(publicView.owner, false); assert.equal(publicView.season.allocations, undefined); assert.equal(publicView.season.contacts, undefined);
    await assert.rejects(f.owner.read({ ...request, method: 'preview' }), /Only the owner/);
    await assert.rejects(f.owner.command({ ...request, operation: { id: 'unapproved-owner-device', kind: 'csa.capacity', data: { capacity: 2 } } }), /verified producer owner/);
    await f.owner.command({ ...request, operation: { id: 'identity-member-request', kind: 'csa.request', data: { id: 'self-enrollment', sizeId: 'base', count: 1, pickupId: 'pickup-2026-06-01', offerRevision: 1 } } });
    await f.command('approve-self-enrollment', 'csa.decide', { enrollmentId: 'self-enrollment', accept: true });
    const member = await f.owner.read(request); assert.equal(member.owner, false); assert.equal(member.season.enrollments.length, 1); assert.equal(member.season.pickups[0].location, 'PRIVATE ADDRESS');
    await assert.rejects(f.owner.authorizeDelivery(request, true), /Producer authority changed/);
    await f.owner.authorizeDelivery(request, false);
});
