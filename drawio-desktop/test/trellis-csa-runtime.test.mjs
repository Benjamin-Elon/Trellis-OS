/** Independent native daemons carry encrypted CSA requests; fixtures establish accounts, membership and plans. */ // NEW
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup } from './helpers/csa-integration.mjs';
import { createSyncthingService, writeAtomic, writeImmutable } from '../src/main/trellis-syncthing-service.js';
import { createCsaRuntime, csaContactId } from '../src/main/trellis-csa-runtime.js';
import { createCollaborationStore } from '../src/main/trellis-collaboration-store.js'; // NEW
import { createCommunityTransport } from '../src/main/trellis-community-transport.js'; // NEW
import { createExchangeVault } from '../src/main/trellis-exchange-vault.js'; // NEW
import { createCoordinatorController } from '../src/main/trellis-coordinator-controller.js'; // NEW
import { createCsaService } from '../src/main/trellis-csa-service.js';
import { canonical, digest, signRecord } from '../src/main/trellis-share-protocol.js';
import { loopbackPeer, cleanupRuntimeServices, runtimeOperation, waitForRuntime } from './helpers/runtime-lifecycle.mjs';

test('native CSA owner and independent subscriber publish enroll message allocate collect close replace and restart', { skip: process.env.TRELLIS_SYNCTHING_RUNTIME_TEST !== '1', timeout: 360000 }, async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-csa-native-')), project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), services = [], addresses = new Map(), peers = {};
    let complete = false, time = Date.parse('2026-05-01T12:00:00Z'); const runtimes = []; // CHANGE
    t.after(async () => { for (const runtime of runtimes) runtime.cancel(); await Promise.all(runtimes.map(runtime => runtime.drain())); await cleanupRuntimeServices(services, root, { retainProfile: !complete }); }); // CHANGE
    /** Resolve exact retained outcomes; only the facade's explicit eligibility permits a retry. */ // CHANGE
    async function submit(service, input) { // CHANGE
        const deadline = Date.now() + 60000; let result = await service.command(input); // CHANGE
        while (result.state === 'awaiting-validation' && Date.now() < deadline) { // CHANGE: any remote command can lose its accepted reply during handoff.
            assert.equal(result.operationId, input.operationId, 'A retained command must preserve its operation identity.'); // CHANGE
            const outcome = (await service.read({ seasonId: input.target || input.data.id, method: 'outcome', operationId: input.operationId })).outcome; // CHANGE: reading an outcome never resubmits the original command.
            if (outcome && ['accepted', 'resolved', 'rejected'].includes(outcome.state)) { // CHANGE
                assert.equal(outcome.operationId, input.operationId, 'The coordinator must resolve this exact operation.'); // CHANGE
                await service.pendingActions(); result = outcome; break; // CHANGE: retire the facade's retained intent before the next season command.
            } // CHANGE
            const pending = (await service.pendingActions()).actions.find(row => row.operationId === input.operationId); // CHANGE
            if (pending?.state === 'unknown' && pending.eligible) result = await service.retry({ operationId: input.operationId }); // CHANGE: reuse production eligibility and the retained contents instead of blind resubmission.
            else await new Promise(resolve => setTimeout(resolve, 400)); // CHANGE: an uncertain delivery remains uncertain within the existing bound.
        } // CHANGE
        assert.equal(result.state, 'accepted', input.kind + ': ' + JSON.stringify(result)); return result; // CHANGE
    } // CHANGE
    for (const identityId of ['alice', 'bob', 'successor']) {
        let apiBase; const profile = path.join(root, identityId), daemon = createSyncthingService({ fetch: (url, options) => { apiBase = new URL(url).origin; return fetch(url, options); }, profilePath: profile, userDataPath: profile, documentsPath: path.join(root, identityId, 'documents'), binaryRoot: path.join(project, 'vendor/syncthing'), setStartup: async () => {}, ...loopbackPeer(addresses) });
        services.push(daemon); await runtimeOperation('start CSA ' + identityId, () => daemon.start());
        const { deviceId } = await daemon.getTransportIdentity(), keys = JSON.parse(await fs.readFile(path.join(profile, 'signing-key.json'), 'utf8'));
        const api = async endpoint => { const key = await fs.readFile(path.join(profile, 'api-key'), 'utf8'), response = await fetch(apiBase + '/rest/' + endpoint, { method: 'POST', headers: { 'X-API-Key': key } }); await response.text(); if (!response.ok) throw Error('Native metadata scan failed: ' + response.status); }; // NEW
        peers[identityId] = { deviceId, keys, daemon, api }; // CHANGE
    }
    /** Match the production exact-path publication hook; real Syncthing still delivers every dependency. */ // NEW
    const announce = (source, id, directory, filenames) => Promise.allSettled(filenames.map(filename => peers[source.peerName || source.identityId].api('db/scan?folder=' + encodeURIComponent('trellis-exchange-' + id) + '&sub=' + encodeURIComponent(path.relative(directory, filename).replaceAll('\\', '/'))))); // NEW
    peers.alice.devices = [{ deviceId: peers.successor.deviceId, publicKey: peers.successor.keys.publicKey }]; // NEW
    const f = await setup(t, peers), endpoints = await Promise.all(Object.values(f.gardens).map(source => source.transport.endpoint()));
    f.alice.canvas.genesisCoordinatorPublicKey = f.alice.keys.publicKey; // NEW
    const directory = async input => ({ ...await f.discovery(input), endpoints }); // CHANGE: native discovery includes the independently signed endpoints introduced during succession.
    const current = async () => ({ ...(await f.directory.read()), pending: false, online: true });
    const transportFor = source => ({ ...source.transport, ...f.communityTransport, publishCsa: async ({ advertisement }) => {
        const { state } = await f.directory.read(), evidence = (await source.store.exchangeAuthority()).evidence; // CHANGE
        const record = await source.transport.sign({ schema: 3, kind: 'exchange-listing', id: 'native-csa-ad-' + digest(canonical([advertisement, state.heads])), communityId: f.entry.id, actorIdentityId: null, clock: state.clock + 1, parents: state.heads, evidenceHashes: [digest(canonical(evidence))], data: advertisement }); // CHANGE: native fixtures sign the activated community contract.
        await f.directory.accept(record, [evidence]); return { listing: (await f.directory.read()).state.exchangeListings?.[advertisement.id] }; // CHANGE
    } });
    const runtimeFor = source => createCsaRuntime({ profile: path.join(root, 'csa-' + (source.peerName || source.identityId)), canvases: () => source.identityId === 'alice' ? [source.canvas] : [], storeFor: () => source.store, transport: transportFor(source), writeAtomic, writeImmutable, configureChannel: input => peers[source.peerName || source.identityId].daemon.configureMetadataChannel(input), announce: (id, directory, files) => announce(source, id, directory, files), isOnline: () => peers[source.peerName || source.identityId].daemon.backgroundStatus().state === 'syncing', now: () => time });
    for (const source of Object.values(f.gardens)) { source.runtime = runtimeFor(source); runtimes.push(source.runtime); }
    f.cleanups.push(async () => { for (const runtime of runtimes) runtime.cancel(); await Promise.all(runtimes.map(runtime => runtime.drain())); });
    function facade(source) {
        const identity = { identityId: source.identityId, generation: 1 };
        return createCsaService({ identities: { requireSession: async () => {}, session: () => identity, metadataRoot: () => path.join(root, 'identity-' + source.identityId), transport: async () => ({ csa: source.runtime, backgroundStatus: () => peers[source.identityId].daemon.backgroundStatus() }), communityArchive: (method, value, channel) => method === 'seal' ? source.transport.seal(value, [endpoints.find(endpoint => endpoint.payload.deviceId === source.deviceId)], channel) : source.transport.open(value, channel) }, now: () => time, communities: { exchangeDirectory: directory } });
    }
    const alice = facade(f.alice), bob = facade(f.bob), seasonId = 'native-csa-season';
    t.diagnostic('CSA_FIXTURE_INPUTS:' + JSON.stringify({ identities: ['alice', 'bob'], devices: Object.fromEntries(Object.entries(peers).map(([name, peer]) => [name, peer.deviceId])), plan: f.plan, offer: f.data, seasonId, coordinatorClockStart: new Date(time).toISOString(), collectionClock: '2026-06-01T16:30:00Z' })); // NEW
    f.alice.runtime.start();
    await runtimeOperation('CSA publish through production facade', () => submit(alice, { kind: 'csa.publish', communityId: f.entry.id, operationId: 'native-publish', data: { ...f.data, id: seasonId } }));
    await waitForRuntime('CSA directory offer', async () => (await bob.list({ communityId: f.entry.id })).offers.some(row => row.id === seasonId));
    const before = (await bob.list({ communityId: f.entry.id })).offers.find(row => row.id === seasonId);
    const matchingSession = { identityId: 'bob', generation: 1 };
    assert.equal(await bob.basket(before, matchingSession), null);
    const previewBasket = await alice.read({ seasonId, method: 'basketPreview' });
    await submit(alice, { kind: 'csa.basket.share', target: seasonId, operationId: 'native-basket', data: { enabled: true, previewDigest: previewBasket.previewDigest, offerRevision: before.offerRevision } });
    await waitForRuntime('CSA reviewed basket revision', async () => (await bob.list({ communityId: f.entry.id })).offers.some(row => row.id === seasonId && row.offerRevision > before.offerRevision));
    const offer = (await bob.list({ communityId: f.entry.id })).offers.find(row => row.id === seasonId);
    assert.equal(offer.basket, undefined);
    const shared = await bob.basket(offer, matchingSession);
    assert.equal(shared.pickups[0].items[0].qty, 1);
    assert.equal((await bob.list({ communityId: f.entry.id })).enrollments.length, 0);
    assert.doesNotMatch(JSON.stringify(shared), /allocations|forecast|PRIVATE ADDRESS|enrollments|kgPerPlant|resources|recipe/);
    await runtimeOperation('CSA subscriber requests without producer canvas', () => submit(bob, { kind: 'csa.request', communityId: f.entry.id, target: seasonId, operationId: 'native-request', data: { id: 'native-enrollment', sizeId: 'base', count: 1, pickupId: 'pickup-2026-06-01', offerRevision: offer.offerRevision } }), 60000);
    await submit(alice, { kind: 'csa.decide', target: seasonId, operationId: 'native-accept', data: { enrollmentId: 'native-enrollment', accept: true } });
    const member = await bob.read({ seasonId });
    const memberHeader = path.join(root, 'csa-bob', 'exchange-channels', csaContactId(f.alice.anchor), 'authority.json'), originalHeader = JSON.parse(await fs.readFile(path.join(root, 'csa-alice', 'exchange-channels', csaContactId(f.alice.anchor), 'authority.json'), 'utf8')); // NEW
    assert.equal(member.owner, false); assert.equal(member.season.pickups[0].location, 'PRIVATE ADDRESS'); assert.equal(member.season.allocations, undefined); assert.equal(member.season.contacts, undefined);
    await submit(alice, { kind: 'csa.bulk', target: seasonId, operationId: 'native-notice', data: { text: 'Bring your own bags.' } });
    await runtimeOperation('CSA private subscriber reply', () => submit(bob, { kind: 'csa.message', target: seasonId, operationId: 'native-reply', data: { enrollmentId: 'native-enrollment', text: 'I will bring a bag.' } }), 60000);
    const preview = await alice.read({ seasonId, method: 'preview' });
    await submit(alice, { kind: 'csa.apply', target: seasonId, operationId: 'native-apply', data: { previewDigest: preview.previewDigest } });
    await submit(alice, { kind: 'csa.pickup.change', target: seasonId, operationId: 'native-pickup-exception', data: { pickupId: 'pickup-2026-06-15', date: '2026-06-16', cancelled: false, announcement: 'The second pickup moves to Tuesday.' } }); // NEW
    // Replicate the complete producer only to its approved linked successor device. // NEW
    const successor = peers.successor, replicaPath = path.join(root, 'successor-project'), replicaId = 'csa-project-replica-' + digest(f.alice.anchor.shareId); // NEW
    await peers.alice.daemon.configureMetadataChannel({ kind: 'exchange', id: replicaId, directory: f.alice.canvas.folderPath, devices: [f.alice.deviceId, successor.deviceId] }); // NEW
    await successor.daemon.configureMetadataChannel({ kind: 'exchange', id: replicaId, directory: replicaPath, devices: [f.alice.deviceId, successor.deviceId] }); // NEW
    peers.alice.onPublish = files => announce(f.alice, replicaId, f.alice.canvas.folderPath, files); // NEW
    const successorCanvas = { ...structuredClone(f.alice.canvas), folderPath: replicaPath, diagramPath: path.join(replicaPath, 'Garden.drawio'), genesisCoordinatorPublicKey: f.alice.keys.publicKey }; // NEW
    let successorStore; // NEW
    const successorTransport = createCommunityTransport({ profile: path.join(root, 'successor-crypto'), userDataPath: root, initialize: async () => {}, known: id => id === successorCanvas.shareId ? successorCanvas : null, collaborationStore: () => successorStore, deviceId: () => successor.deviceId, keys: () => successor.keys, online: () => successor.daemon.backgroundStatus().state === 'syncing', writeAtomic, writeImmutable }); // NEW
    const successorVault = createExchangeVault({ canvas: successorCanvas, transport: successorTransport, writeImmutable }); // NEW
    successorStore = createCollaborationStore({ canvas: successorCanvas, deviceId: successor.deviceId, keys: successor.keys, profile: path.join(root, 'successor-store'), workspaceTransport: successorTransport, writeAtomic, writeImmutable, onPublish: files => announce({ identityId: 'successor' }, replicaId, replicaPath, files), beforeCoordinatorReady: state => successorVault.assertReady(state) }); // NEW
    const sourceVault = createExchangeVault({ canvas: f.alice.canvas, transport: f.alice.transport, writeImmutable }), wrapHash = digest('native-csa-successor-keys'); // NEW
    const successorEndpoint = await successorTransport.endpoint(); endpoints.push(successorEndpoint); // CHANGE
    await f.alice.store.commitExchange('native-csa-successor-keys', wrapHash, state => sourceVault.prepare(state, [endpoints[0], successorEndpoint], wrapHash)); // NEW
    await waitForRuntime('CSA successor accepted replica and keys', async () => { const state = await successorStore.snapshot(); if (!state.csaSeasonProtocol) return false; await successorVault.assertReady(state); return true; }); // NEW
    f.alice.runtime.cancel(); await f.alice.runtime.drain(); // NEW
    const incumbent = createCoordinatorController({ canvas: f.alice.canvas, deviceId: f.alice.deviceId, keys: f.alice.keys, store: f.alice.store, writeAtomic, writeImmutable, onPublish: files => announce(f.alice, replicaId, f.alice.canvas.folderPath, files) }), next = createCoordinatorController({ canvas: successorCanvas, deviceId: successor.deviceId, keys: successor.keys, store: successorStore, writeAtomic, writeImmutable, onPublish: files => announce({ identityId: 'successor' }, replicaId, replicaPath, files) }); // NEW
    await incumbent.requestHandoff(new Set([successor.deviceId]), successor.deviceId); // NEW
    await waitForRuntime('acknowledged CSA coordinator handoff', async () => { if (f.alice.canvas.coordinatorDeviceId === f.alice.deviceId && incumbent.status().draining !== true) await incumbent.requestHandoff(new Set([successor.deviceId]), successor.deviceId); const states = await Promise.allSettled([incumbent.tick(new Set([successor.deviceId])), next.tick(new Set([f.alice.deviceId]))]); if (states.every(row => row.status === 'rejected')) throw states[0].reason; return f.alice.canvas.coordinatorDeviceId === successor.deviceId && successorCanvas.coordinatorDeviceId === successor.deviceId && incumbent.status().draining !== true; }); // NEW
    const promoted = { ...f.alice, peerName: 'successor', deviceId: successor.deviceId, keys: successor.keys, canvas: successorCanvas, store: successorStore, transport: successorTransport }; // NEW
    const promotedRuntime = runtimeFor(promoted); runtimes.push(promotedRuntime); promotedRuntime.start(); f.alice.runtime = runtimeFor(f.alice); runtimes.push(f.alice.runtime); // NEW
    await waitForRuntime('CSA successor current contact', async () => (await directory()).listings.find(row => row.id === seasonId)?.csaRoute.endpoint.payload.deviceId === successor.deviceId).catch(async error => { // CHANGE
        t.diagnostic('CSA_HANDOFF_PUBLICATION: ' + JSON.stringify({ expected: successor.deviceId, advertised: (await directory()).listings.find(row => row.id === seasonId)?.csaRoute.endpoint.payload.deviceId, diagnostics: promotedRuntime.status(), workAvailable: successorStore.csaWorkAvailable() })); throw error; // CHANGE: retain public routing and runtime failure evidence without weakening convergence assertions.
    }); // CHANGE
    time = Date.parse('2026-06-01T16:30:00Z');
    await runtimeOperation('CSA collection report', () => submit(bob, { kind: 'csa.collect', target: seasonId, operationId: 'native-report', data: { enrollmentId: 'native-enrollment', pickupId: 'pickup-2026-06-01' } }), 60000);
    await submit(alice, { kind: 'csa.collect', target: seasonId, operationId: 'native-confirm', data: { enrollmentId: 'native-enrollment', pickupId: 'pickup-2026-06-01', confirm: true } });
    assert.equal((await alice.read({ seasonId })).season.pickups[0].frozen, true);
    await f.directory.accept(f.communityRecord(f.bob, 'detach', { diagramId: f.bob.canvas.diagramId }, (await f.directory.read()).state)); // NEW
    assert.equal((await f.directory.read()).state.members.has('bob'), false); // NEW
    await runtimeOperation('departed CSA subscriber retains private settlement', () => submit(bob, { kind: 'csa.message', target: seasonId, operationId: 'native-departed-message', data: { enrollmentId: 'native-enrollment', text: 'Please retain my completed pickup.' } })); // NEW
    await assert.rejects(alice.command({ kind: 'csa.increase', target: seasonId, operationId: 'native-departed-increase', data: { enrollmentId: 'native-enrollment', sizeId: 'base', count: 2, pickupId: 'pickup-2026-06-15' } }), /current community member/); // NEW
    await submit(alice, { kind: 'csa.end', target: seasonId, operationId: 'native-end', data: { reason: 'Replacement', announcement: 'The remaining pickups will use a new season.' } });
    await waitForRuntime('closed CSA offer withdrawn', async () => (await directory()).listings.find(row => row.id === seasonId)?.visible === false); // CHANGE
    await submit(alice, { kind: 'csa.publish', communityId: f.entry.id, operationId: 'native-replacement', data: { ...f.data, id: 'native-csa-replacement' } });
    f.bob.runtime.cancel(); await f.bob.runtime.drain(); f.bob.runtime = runtimeFor(f.bob); runtimes.push(f.bob.runtime);
    await writeAtomic(memberHeader, JSON.stringify(originalHeader)); // NEW: simulate delayed replication of the incumbent header after accepted succession.
    const restored = await runtimeOperation('CSA subscriber contact after restart', () => bob.read({ seasonId }), 60000);
    assert.equal(restored.season.state, 'ended');
    assert.equal(restored.season.enrollments[0].collections['pickup-2026-06-01'].status, 'confirmed');
    const producerDetach = f.communityRecord(f.alice, 'detach', { diagramId: f.alice.canvas.diagramId }, (await f.directory.read()).state); // NEW
    await f.directory.accept(signRecord({ ...producerDetach.payload, id: 'native-producer-directory-detach' }, f.alice.keys.privateKey)); // CHANGE
    const beforeDeparture = await successorStore.snapshot(), unbind = signRecord({ schema: 3, kind: 'unbind', id: 'native-producer-unbind', shareId: successorCanvas.shareId, diagramId: successorCanvas.diagramId, authorDeviceId: successor.deviceId, actorIdentityId: 'alice', baseCommunity: digest(canonical(beforeDeparture.community)), data: { communityId: f.entry.id, generation: 'native-producer-left' } }, successor.keys.privateKey); // NEW
    await successorStore.submitCommunityCommand(f.alice.userId, unbind); assert.equal((await successorStore.snapshot()).community.bootstrap, null); // NEW
    promotedRuntime.cancel(); await promotedRuntime.drain(); const resumedProducer = runtimeFor(promoted); runtimes.push(resumedProducer); resumedProducer.start(); // NEW
    await runtimeOperation('archived CSA settlement after producer departure and restart', () => submit(bob, { kind: 'csa.message', target: seasonId, operationId: 'native-producer-left-settlement', data: { enrollmentId: 'native-enrollment', text: 'Private settlement survives the producer leaving too.' } })); // NEW
    const retainedThread = await runtimeOperation('CSA original private history after handoff and producer departure', () => bob.read({ seasonId, method: 'thread' })); // NEW
    assert.ok(retainedThread.page.entries.some(row => row.text === 'Bring your own bags.')); assert.ok(retainedThread.page.entries.some(row => row.text === 'I will bring a bag.')); assert.ok(retainedThread.page.entries.every(row => row.identityId === 'bob' && row.enrollmentId === 'native-enrollment')); // NEW
    const priorProof = (await f.directory.read()).state.evidence.get(f.bob.anchor.shareId), revoked = signRecord({ ...priorProof.payload, revision: priorProof.payload.revision + 1, members: [], exchangeScopes: [] }, f.bob.keys.privateKey); // NEW
    const refresh = f.communityRecord(f.bob, 'evidence-refresh', {}, (await f.directory.read()).state); // NEW
    await f.directory.accept(signRecord({ ...refresh.payload, evidenceHashes: [digest(canonical(revoked))] }, f.bob.keys.privateKey), [revoked]); // NEW
    const denied = await runtimeOperation('revoked CSA device receives no new private response', () => bob.read({ seasonId })); // NEW
    assert.equal(denied.season, undefined); assert.equal(denied.state, 'awaiting-validation'); // NEW
    for (const peer of Object.values(peers)) assert.deepEqual(await peer.daemon.listCanvases(), [], 'CSA metadata transport never downloads the producer canvas through the garden registry');
    t.diagnostic('Native metadata uses independent daemon profiles and production CSA facade/owner/runtime. Fixtures establish signed identities, community membership, accepted owner accounts and a saved plan. The directory adapter calls the real accepted community store in this process. Authoritative revocation evidence removes the subscriber’s human/device binding through that directory; the underlying technical garden device remains for cleanup.');
    complete = true;
});
