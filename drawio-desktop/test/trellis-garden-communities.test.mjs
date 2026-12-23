import { fullImage } from './helpers/project-images.cjs'; // NEW: new project fixtures require a cover.
import { testHomeCity, testLicense } from './helpers/home-city.mjs'; // CHANGE
/** Community behavior against real identity, library, journal, crypto, and isolated REST transports. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import crypto from 'node:crypto'; // NEW
import { EventEmitter } from 'node:events'; // NEW
import { createIdentityService } from '../src/main/trellis-identity-service.js'; // NEW
import { createGardenLibraryService } from '../src/main/trellis-garden-library-service.js'; // NEW
import { createSyncthingService, writeAtomic, writeImmutable } from '../src/main/trellis-syncthing-service.js'; // CHANGE
import { createGardenCommunityService } from '../src/main/trellis-garden-community-service.js'; // NEW
import { createExchangeCoordinator } from '../src/main/trellis-exchange-coordinator.js'; // NEW
import { createExchangeService } from '../src/main/trellis-exchange-service.js'; // NEW
import { createInventoryService } from '../src/main/trellis-inventory-service.js'; // NEW
import { referenceCore } from '../src/main/trellis-reference-database.js'; // NEW
import { createReferenceSnapshots } from '../src/main/trellis-reference-snapshots.js'; // NEW
import { inspectDiagram, digest, canonical } from '../src/main/trellis-share-protocol.js'; // CHANGE
import { createCommunityProofIndex } from '../src/main/trellis-community-proof-index.js'; // CHANGE
import { createProofRepository } from '../src/main/trellis-proof-repository.js'; // NEW
import { storeProjectAuthority, readProjectAuthority } from '../src/main/trellis-project-proof-authority.js'; // NEW
import { projectAuthorityRecord } from '../src/main/trellis-coordinator-policy.js'; // NEW
import { reduceCommunity, communityHash, verifyGardenEvidence, prepareGardenEvidence } from '../src/main/trellis-community-protocol.js'; // NEW
import { fixtureProfile } from './helpers/fixture-profile.mjs'; // CHANGE
import { waitForRuntime } from './helpers/runtime-lifecycle.mjs'; // CHANGE: manual peer delivery observes convergence with the existing bounded integration waiter.

const testCapabilities = Object.freeze({ communities: true, peerProposals: true, handoff: false, takeover: false, backup: false }); // CHANGE: baseline directory tests isolate admission policy; continuity and backup cases explicitly enable their capabilities.

test('optional creation diagnostics preserve durable completion even when the observer fails', async t => { // NEW
    const f = await fixture(t), timings = [], errors = []; // NEW
    const communities = createGardenCommunityService({ identities: f.identities, library: f.library, capabilities: testCapabilities, onCreationTiming(sample) { timings.push(sample); throw new Error('Diagnostic observer failed'); }, onDiagnostic: error => errors.push(error.message) }); // NEW
    f.communityServices.push(communities); // NEW
    const garden = await f.garden(), result = await communities.create({ diagramId: garden.entry.diagramId, name: 'Measured community', homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' } }); // CHANGE
    assert.equal(result.status, 'completed'); assert.equal((await communities.list()).communities[0].name, 'Measured community'); // NEW
    assert.equal(timings.length, 1); assert.equal(timings[0].outcome, 'completed'); assert.ok(timings[0].milliseconds > 0); // NEW
    for (const phase of ['queue', 'session', 'initial-source', 'persist-intent', 'association', 'registration', 'bootstrap', 'publication']) assert.ok(timings[0].spans.some(span => span.phase === phase && span.milliseconds >= 0), phase); // CHANGE
    assert.equal(timings[0].spans.some(span => span.phase === 'refresh'), false); // NEW
    assert.equal(timings[0].counts.configuration, 1); assert.equal(timings[0].counts.bootstrap, 1); assert.equal(timings[0].counts['source:lookup'], 2); // NEW
    assert.deepEqual(errors, ['Diagnostic observer failed']); // NEW
}); // NEW

test('creation timing reports waiting behind existing maintenance separately from creation work', async t => { // NEW
    const f = await fixture(t), garden = await f.garden(), timings = [], catalog = f.library.catalog; let entered, release; // NEW
    const enteredMaintenance = new Promise(resolve => { entered = resolve; }), gate = new Promise(resolve => { release = resolve; }); // NEW
    const service = createGardenCommunityService({ identities: f.identities, library: f.library, capabilities: testCapabilities, onCreationTiming: sample => timings.push(sample) }); // NEW
    f.communityServices.push(service); // NEW
    t.mock.method(f.library, 'catalog', async (...args) => { entered(); await gate; return catalog(...args); }); // NEW
    const maintenance = service.refresh(f.identityId); await enteredMaintenance; // NEW
    const creating = service.create({ diagramId: garden.entry.diagramId, name: 'Queued', homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' } }); // NEW
    try { await new Promise(resolve => setImmediate(resolve)); assert.equal(timings.length, 0); } finally { release(); } // NEW
    await maintenance; assert.equal((await creating).status, 'completed'); // NEW
    const queue = timings[0].spans.find(span => span.phase === 'queue'); assert.equal(queue.startedMs, 0); assert.ok(queue.milliseconds > 0); // NEW
    assert.equal(timings[0].spans.some(span => span.phase === 'refresh'), false); // NEW
}); // NEW

test('focused creation publishes only its own community and immediately exposes membership and routing', async t => { // NEW
    const f = await fixture(t), garden = await f.garden('Anchor'), unrelated = await f.garden('Unrelated'), lookups = [], commands = []; // NEW
    const lookup = f.library.communitySource, command = f.daemon.communities.command, pending = f.library.accessNotices.pending; // NEW
    t.mock.method(f.library, 'communitySource', (...args) => { lookups.push(args[1]); assert.notEqual(args[1], unrelated.entry.diagramId); return lookup(...args); }); // NEW
    t.mock.method(f.daemon.communities, 'command', input => { commands.push(input); return command(input); }); // NEW
    t.mock.method(f.library.accessNotices, 'pending', () => { throw new Error('Creation processed unrelated access notices'); }); // NEW
    const result = await f.communities.create({ diagramId: garden.entry.diagramId, name: 'Focused', homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' } }); // NEW
    assert.equal(result.status, 'completed'); assert.deepEqual([...new Set(lookups)], [garden.entry.diagramId]); // NEW
    assert.deepEqual(commands.map(command => command.kind), ['bind', 'bootstrap']); // NEW
    const listed = (await f.communities.list()).communities.find(community => community.id === result.communityId); // NEW
    assert.equal(listed.canAdminister, true); assert.equal(listed.gardens[0].joined, true); // NEW
    const routing = await f.communities.exchangeDirectory({ communityId: result.communityId, diagramIds: [garden.entry.diagramId], endpoints: true, includeSources: true }); // NEW
    assert.equal(routing.endpoints.length, 1); assert.equal(routing.endpoints[0].payload.deviceId, (await f.daemon.communities.endpoint()).payload.deviceId); // NEW
    assert.ok(f.configs.get(f.identityId)().folders.some(folder => folder.id === 'trellis-community-' + result.communityId && !folder.paused)); // NEW
    t.mock.method(f.library.accessNotices, 'pending', pending); // NEW
}); // NEW

for (const size of [1, 5]) test('community maintenance reads one catalog at library size ' + size, async t => { // NEW
    const f = await fixture(t), garden = await f.garden(); // NEW
    for (let i = 1; i < size; i++) await f.garden('Unrelated ' + i); // NEW
    await f.communities.create({ diagramId: garden.entry.diagramId, name: 'Catalog work', homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' } }); // NEW
    const opendir = fs.opendir, lookup = f.library.communitySource; let scans = 0, lookups = 0; // NEW
    t.mock.method(fs, 'opendir', (filename, ...args) => { if (path.resolve(String(filename)) === path.join(f.identities.metadataRoot(f.identityId), 'catalog')) scans++; return opendir(filename, ...args); }); // NEW
    t.mock.method(f.library, 'communitySource', (...args) => { lookups++; assert.equal(args[2]?.length, size); return lookup(...args); }); // NEW
    await f.communities.refresh(f.identityId); // NEW
    assert.equal(scans, 1); assert.ok(lookups >= size); // NEW
}); // NEW

for (const failure of ['configuration', 'identity']) test('focused creation retains original intent after ' + failure + ' interruption and resumes on restart', async t => { // NEW
    const f = await fixture(t), garden = await f.garden(), configure = f.daemon.configureMetadataChannel, command = f.daemon.communities.command, commands = []; let fail = true; // NEW
    t.mock.method(f.daemon.communities, 'command', input => { commands.push(structuredClone(input)); return command(input); }); // NEW
    t.mock.method(f.daemon, 'configureMetadataChannel', async input => { // NEW
        if (fail && input.kind === 'community') { fail = false; if (failure === 'configuration') throw new Error('Injected configuration failure'); await f.identities.lock(); } // NEW
        return configure(input); // NEW
    }); // NEW
    await assert.rejects(f.communities.create({ diagramId: garden.entry.diagramId, name: 'Retained', homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' } }), failure === 'configuration' ? /Injected configuration failure/ : /active identity changed/); // NEW
    if (failure === 'identity') await f.identities.unlock({ identityId: f.identityId, password: 'community-password' }); // NEW
    const local = path.join(f.identities.identityRoot(f.identityId), 'community-local'), pending = path.join(local, 'pending-operations', f.identities.session().deviceId), filenames = await fs.readdir(pending); // NEW
    assert.equal(filenames.length, 1); const operation = JSON.parse(await fs.readFile(path.join(pending, filenames[0]), 'utf8')).payload.operation; // NEW
    await assert.rejects(fs.stat(path.join(local, operation.id + '-done.json')), { code: 'ENOENT' }); // NEW
    const restarted = createGardenCommunityService({ identities: f.identities, library: f.library, capabilities: testCapabilities, onDiagnostic: error => { if (process.env.TRELLIS_COMMUNITY_DIAGNOSTIC === '1') console.error(error.stack); } }); f.communityServices.push(restarted); // CHANGE
    const beforeRetry = commands.filter(command => command.id === operation.id + '-bootstrap').length, originalGenesis = JSON.parse(await fs.readFile(path.join(local, operation.id + '-genesis.json'), 'utf8')); // NEW
    await restarted.refresh(f.identityId); // CHANGE
    assert.equal((await restarted.list()).communities.filter(community => community.id === operation.communityId).length, 1); // NEW
    assert.deepEqual(await fs.readdir(pending), []); assert.ok(await fs.stat(path.join(local, operation.id + '-done.json'))); // NEW
    const bootstraps = commands.filter(command => command.id === operation.id + '-bootstrap'); // NEW
    assert.equal(bootstraps.length, beforeRetry + 1); for (const bootstrap of bootstraps) assert.deepEqual(bootstrap.data.entry.genesis, originalGenesis); // NEW
}); // NEW

test('focused creation returns waiting for a pending binding and existing maintenance completes the same intent', async t => { // NEW
    const f = await fixture(t), garden = await f.garden(), command = f.daemon.communities.command; let wait = true; // NEW
    t.mock.method(f.daemon.communities, 'command', input => wait && input.kind === 'bind' ? { ok: true, queued: true } : command(input)); // NEW
    const result = await f.communities.create({ diagramId: garden.entry.diagramId, name: 'Waiting', homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' } }); // NEW
    assert.equal(result.status, 'waiting'); assert.equal((await f.communities.list()).communities.length, 0); // NEW
    wait = false; await f.communities.refresh(f.identityId); // NEW
    assert.equal((await f.communities.list()).communities[0].id, result.communityId); // NEW
}); // NEW

test('the production Exchange adapter publishes through real authenticated accepted state, resolves exact IDs, and stays closed for unfinished workflows', async t => { // NEW
    const f = await fixture(t, 'Alice', [], { capabilities: { ...testCapabilities, backup: true } }); // CHANGE
    const references = referenceCore.capture({ schema: { Plants: { columns: [{ name: 'plant_id', type: 'INTEGER', pk: 1 }, { name: 'plant_name', type: 'TEXT', pk: 0 }], pk: ['plant_id'], foreignKeys: [] } }, tables: { Plants: [{ plant_id: 1, plant_name: 'Basil' }] } }); // NEW
    const cropRef = Object.keys(references.bindings)[0], source = await f.garden('Exchange source', async (module, created) => { // CHANGE
        const pointer = await createReferenceSnapshots({ canvas: { folderPath: path.dirname(created.path) }, writeImmutable }).publish(references); // NEW
        module.setAttribute(referenceCore.ATTR, JSON.stringify(pointer)); // CHANGE
    }); // NEW
    const community = await f.communities.create({ homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, diagramId: source.entry.diagramId, name: 'Exchange community' }); // NEW
    await f.communities.refresh(f.identityId); // NEW
    for (let attempt = 0; attempt < 4; attempt++) await f.daemon.poll(); // CHANGE: initial automatic backup enrollment and verified readiness precede publication.
    const inventories = createInventoryService({ identities: f.identities, library: f.library, communities: f.communities }), coordinator = createExchangeCoordinator({ identities: f.identities, communities: f.communities, inventories }); // NEW
    const service = createExchangeService({ inventories, identities: f.identities, library: f.library, communities: f.communities, coordinator, rates: {} }); // NEW
    const garden = (await inventories.list()).gardens.find(row => row.gardenId === 'scope'), ref = { diagramId: garden.diagramId, pageId: garden.pageId, gardenId: garden.gardenId }; // CHANGE
    const initial = await inventories.read({ garden: ref }); // CHANGE
    await inventories.saveSeeds({ garden: ref, baseRevision: initial.revision, items: [{ cropRef, seeds: 50, unit: 'seed', seedsPerUnit: 1 }] }); // CHANGE
    const operation = { operationId: 'publish-basil', communityId: community.communityId, kind: 'offer.publish', data: { id: 'basil-offer', garden: ref, cropRef, seeds: 25, terms: { kind: 'sale', price: { amount: 3, currency: 'USD' } }, area: 'North district', currencyConfirmed: true } }; // NEW
    const status = await service.status({ communityId: community.communityId }); assert.equal(status.available, true); assert.equal(status.releaseQualified, false); assert.equal(status.workflows.seedDiscovery, true); assert.equal(status.workflows.seedTrading, true); assert.equal(status.workflows.csa, false); assert.equal(status.workflows.activity, false); // CHANGE: connected trading is available while later-phase orchestration remains gated.
    await assert.rejects(service.command({ ...operation, data: { ...operation.data, currencyConfirmed: false } }), { code: 'EXCHANGE_CURRENCY_CONFIRMATION' }); // NEW
    await assert.rejects(service.command({ ...operation, data: { ...operation.data, terms: { ...operation.data.terms, pickup: 'PRIVATE ADDRESS' } } }), /advertised trading terms/); // NEW
    assert.equal((await service.operationStatus({ communityId: community.communityId, operationId: operation.operationId })).state, 'unknown'); // NEW
    assert.equal((await service.command(operation)).state, 'accepted'); assert.equal((await service.command(operation)).state, 'accepted'); // NEW
    const discovery = (await service.list({ communityId: community.communityId })).discovery; assert.equal(discovery.offers[0].owner, f.identityId); assert.equal(discovery.offers[0].terms.price.currency, 'USD'); assert.equal(discovery.offers[0].currencyConfirmed, undefined); // NEW
    await assert.rejects(service.command({ ...operation, data: { ...operation.data, seeds: 20 } }), { code: 'EXCHANGE_OPERATION_COLLISION' }); // NEW
    assert.equal((await service.operationStatus({ communityId: community.communityId, operationId: operation.operationId })).state, 'accepted'); // NEW
    assert.equal((await inventories.read({ garden: ref })).seeds.items[0].seeds, 50, 'advertisements do not reserve or transfer stock'); // NEW
    await assert.rejects(service.command({ kind: 'trade.propose', communityId: community.communityId, operationId: 'invalid-trade', data: { garden: ref, offers: [] } }), { code: 'EXCHANGE_COMMAND_REJECTED' }); // CHANGE
    await assert.rejects(service.inbox({ communityId: community.communityId }), { code: 'EXCHANGE_UNSUPPORTED' }); // NEW
    const F=globalThis.TrellisFulfillmentCore, setup=await service.setup();
    const settings={identityId:setup.identityId,generation:setup.generation,projectId:garden.diagramId};
    const farm={...F.empty(),revision:1,pickup:true,area:'East side'};
    const preferences={...F.receiving(),location:{name:'Members only',country:'CA'},pickupDays:[2,4]};
    await service.settings({...settings,preferences});
    await service.settings({...settings,farm,address:'Private gate'});
    assert.deepEqual((await service.setup()).preferences,preferences);
    assert.equal((await service.settings(settings)).address,'Private gate');
    await f.communities.refresh(f.identityId);
    for(let attempt=0;attempt<4;attempt++) await f.daemon.poll();
    const current=(await service.list({communityId:community.communityId})).discovery;
    assert.deepEqual(current.offers[0].fulfillment,farm);
    assert.notEqual(current.offers[0].listingDigest,discovery.offers[0].listingDigest);
    assert.doesNotMatch(JSON.stringify(current),/Members only|Private gate/);
    await f.daemon.setPaused({ shareId: source.entry.shareId, paused: true }); // NEW
    assert.equal((await service.status({ communityId: community.communityId })).online, true, 'the community stays reachable while only the source garden is paused'); // NEW
    const scope = { communityId: community.communityId, operation: { kind: 'offer.publish', data: { garden: ref } } }; // NEW
    assert.equal((await service.status(scope)).available, false); await assert.rejects(service.command({ ...operation, operationId: 'paused-source-publish' }), { code: 'EXCHANGE_OFFLINE' }); // NEW
    await f.daemon.setPaused({ shareId: source.entry.shareId, paused: false }); // NEW
    assert.equal((await service.operationStatus({ communityId: community.communityId, operationId: 'paused-source-publish' })).state, 'unknown'); // NEW
    await f.daemon.setPaused({ paused: true }); // NEW
    assert.equal((await service.status({ communityId: community.communityId })).available, false); // NEW
    await assert.rejects(service.command({ ...operation, operationId: 'offline-publish' }), { code: 'EXCHANGE_OFFLINE' }); // NEW
    await f.daemon.setPaused({ paused: false }); // NEW
    assert.equal((await service.operationStatus({ communityId: community.communityId, operationId: 'offline-publish' })).state, 'unknown'); // NEW
    const withdrawal = { kind: 'offer.withdraw', target: 'basil-offer', communityId: community.communityId, operationId: 'withdraw-basil' }; // NEW
    assert.equal((await service.command(withdrawal)).state, 'accepted'); assert.equal((await service.command(withdrawal)).state, 'accepted'); assert.equal((await service.list({ communityId: community.communityId })).discovery.offers.length, 0); // NEW
    await f.identities.lock(); await assert.rejects(service.list({ communityId: community.communityId }), /Log in/); // NEW
}); // NEW
for (const admission of ['request', 'open']) test('public directory handoff survives restart and installs only community membership (' + admission + ')', async t => {
    const { createPublicCatalog } = await import('../src/main/trellis-public-catalog.js');
    const { createPublicProofVerifier } = await import('../src/main/trellis-public-proof.js');
    const { createExchangeHttpServer, createExchangeBroker } = await import('../src/main/trellis-exchange-broker.js');
    const { createMobileGateway } = await import('../src/main/trellis-mobile-gateway.js');
    const { createInvitationExchanges } = await import('../src/main/trellis-invitation-exchanges.js');
    const owner = await fixture(t, 'Owner', [testHomeCity]), visitor = await fixture(t, 'Visitor', [testHomeCity]);
    await visitor.identities.saveProfile({ ...visitor.identities.session(), profile: { displayName: 'Visitor' } });
    const garden = await owner.garden();
    const { communityId } = await owner.communities.create({ diagramId: garden.entry.diagramId, name: 'Orchard',
        homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' } });
    const manage = (operation, data = {}) => owner.communities.membership({ operation, communityId, ...data });
    await manage('policy', { policy: { admission, inviters: 'administrators' } });
    await manage('publication', { listed: true });
    // One slot forces each durable result to be acknowledged before the next step.
    const catalog = createPublicCatalog({ root: path.join(owner.root, 'catalog'), maxRequests: 1,
        authorizePublication: createPublicProofVerifier({ directory: path.join(owner.root, 'verification') }) });
    const broker = await createExchangeBroker({ root: path.join(owner.root, 'broker') });
    const server = createExchangeHttpServer({ broker, catalog });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const options = { baseUrl: 'http://127.0.0.1:' + server.address().port, allowLoopback: true,
        protect: text => text, unprotect: text => text };
    const gateway = createMobileGateway({ ...options, identities: owner.identities, communities: owner.communities,
        directory: path.join(owner.root, 'gateway'), onError: error => { throw error; } });
    let time = Date.now();
    const start = () => createInvitationExchanges({ ...options, root: path.join(visitor.root, 'requests'),
        identities: visitor.identities, communities: visitor.communities, now: () => time });
    let app = start();
    try {
        await gateway.poll();
        const link = 'https://mysterylawns.org/communities/' + communityId;
        const review = await app.reviewCommunity({ link });
        assert.equal(review.admission, admission);
        await assert.rejects(app.joinCommunity({ ...review, link, identityId: owner.identityId }), /changed/);
        assert.equal(app.classify({ link: 'trellis://community/' + communityId }).kind, 'community-directory');
        await assert.rejects(app.reviewCommunity({ link: link + '?secret=123' }));
        await assert.rejects(app.joinCommunity({ ...review, link, admission: 'invitation' }), /changed/);
        const queued = await app.joinCommunity({ ...review, link });
        assert.equal(queued.phase, 'queued');
        assert.equal((await app.joinCommunity({ ...review, link })).id, queued.id);
        const poll = () => { time += 31000; return app.poll({ id: queued.id }); };
        await poll();
        await app.stop();
        app = start();
        await gateway.poll();
        if (admission === 'request') {
            assert.equal((await poll()).phase, 'pending');
            const { requests } = await manage('status');
            assert.equal(requests.length, 1);
            assert.equal(requests[0].identityId, visitor.identityId);
            await manage('decide', { requestId: requests[0].id, approved: true });
            await poll();
            await gateway.poll();
        }
        assert.equal((await poll()).phase, 'admitted');
        await poll();
        await gateway.poll();
        assert.equal((await poll()).phase, 'admitted');
        await deliverChannel(owner, visitor, 'community', communityId);
        assert.equal((await poll()).phase, 'joined');
        assert.equal((await app.reviewCommunity({ link })).phase, 'joined');
        assert.equal((await visitor.daemon.listCanvases()).length, 0);
        await manage('publication', { listed: false });
        await gateway.poll();
        await assert.rejects(app.reviewCommunity({ link }), /unavailable/);
    } finally {
        await app.stop();
        await gateway.stop();
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        await broker.stop();
    }
});

async function fixture(t, username = 'Alice', cities = [], options = { capabilities: testCapabilities }) { // CHANGE
    const profile = fixtureProfile(t, 'garden-community'); // CHANGE
    const capabilities = { ...testCapabilities, ...options.capabilities }; // CHANGE: omitted fixture capabilities must not inherit changing release defaults.
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-community-')), binaries = path.join(root, 'binaries', 'win32-x64'), services = new Map(), logs = [], configs = new Map(); // NEW
    await fs.mkdir(binaries, { recursive: true }); await fs.writeFile(path.join(binaries, 'syncthing.exe'), 'fake'); await fs.writeFile(path.join(binaries, 'manifest.json'), JSON.stringify({ version: '2.1.6', platform: 'win32', arch: 'x64', binarySha256: digest('fake') })); // NEW
    async function makeTransport(identityId, profileRoot) { // NEW
        if (services.has(identityId)) return services.get(identityId); // NEW
        const profilePath = path.join(profileRoot, 'transport'); await fs.mkdir(path.join(profilePath, 'syncthing'), { recursive: true }); await fs.writeFile(path.join(profilePath, 'syncthing', 'config.xml'), '<configuration version="37"/>'); // NEW
        let config = { folders: [], devices: [], defaults: { folder: {}, device: {} }, options: {} }, child; configs.set(identityId, () => config); // NEW
        const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', deviceId = Array.from({ length: 8 }, () => [...crypto.randomBytes(7)].map(n => alphabet[n % 32]).join('')).join('-'); // NEW
        const service = createSyncthingService({ capabilities, onCoordinationDiagnostic: sample => logs.push({ coordination: sample }), monotonic: options.monotonic, now: options.now, listCities: async () => cities, profilePath, userDataPath: profileRoot, documentsPath: root, canvasesRoot: path.join(root, 'gardens', identityId), binaryRoot: path.dirname(binaries), platform: 'win32', arch: 'x64', setStartup: async () => {}, spawn() { child = new EventEmitter(); child.kill = () => child.emit('exit', 0); return child; }, fetch: async (url, args) => { // CHANGE
            const endpoint = new URL(url).pathname.slice(6); logs.push({ identityId, endpoint, method: args.method, sub: new URL(url).searchParams.get('sub') }); let result = {}; // CHANGE
            await options.onRequest?.({ identityId, endpoint, args }); // NEW
            if (endpoint === 'system/status') result = { myID: deviceId }; // NEW
            else if (endpoint === 'config') { if (args.method === 'PUT') config = JSON.parse(args.body); else result = structuredClone(config); } // NEW
            else if (endpoint === 'db/completion') result = { remoteState: 'valid', completion: 100, needItems: 0 }; // CHANGE: manual fixture delivery has completed before transport-removal assertions.
            else if (endpoint === 'system/connections') result = { connections: options.connections?.() || {} }; // CHANGE
            else if (endpoint.startsWith('config/folders/') && args.method === 'DELETE') config.folders = config.folders.filter(f => f.id !== decodeURIComponent(endpoint.slice(15))); // NEW
            else if (endpoint === 'system/shutdown') child.emit('exit', 0); // NEW
            return { ok: true, text: async () => JSON.stringify(result) }; // NEW
        } }); services.set(identityId, service); return service; // NEW
    } // NEW
    const identities = createIdentityService({ listCities: async () => [testHomeCity], root: path.join(root, 'identities'), transportFactory: makeTransport, adoptTransport: async () => {}, protectPending: text => text, unprotectPending: text => text }); // NEW
    const library = createGardenLibraryService({ identities, listCities: async () => cities, legacyService: () => makeTransport('legacy', path.join(root, 'legacy')) }), communities = createGardenCommunityService({ identities, library, capabilities, onDiagnostic: error => { if (process.env.TRELLIS_COMMUNITY_DIAGNOSTIC === '1') console.error(error.stack); } }); // CHANGE
    let retain = false; const communityServices = [communities]; // CHANGE: every restarted service releases its SQLite handles before fixture removal.
    profile.mark('files-and-services'); // CHANGE
    t.after(async () => { // CHANGE
        profile.mark('scenario'); // CHANGE
        try { for (const community of communityServices) community.close(); const stops = await Promise.allSettled([...services.values()].map(service => service.stop())), failed = stops.filter(result => result.status === 'rejected'); if (failed.length) { console.log('COMMUNITY_SHUTDOWN_FAILURE:', JSON.stringify({ root, failures: failed.map(result => ({ reason: result.reason.message, causes: result.reason.errors?.map(cause => ({ reason: cause.message, code: cause.code })) })) })); throw new AggregateError(failed.map(result => result.reason), 'Every isolated service was stopped; an owned drain failed.'); } if (retain) { console.log('RETAINED_COMMUNITY_FIXTURE:', root); return; } assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-community-')); await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } // CHANGE
        finally { profile.mark('cleanup'); profile.finish(); } // CHANGE
    }); // CHANGE
    await identities.create({ license: testLicense, homeCityId: testHomeCity.cityId, username, password: 'community-password' }); // NEW
    const identityId = identities.session().identityId, daemon = await identities.transport(identityId); // NEW
    profile.mark('identity-and-transport'); // CHANGE
    async function garden(name = 'First garden', initializeModule, image = fullImage) { // CHANGE: scenarios can explicitly omit the optional cover.
        const created = await library.create({ fullImage: image, name }); const xml = await fs.readFile(created.path, 'utf8'), state = inspectDiagram(xml), document = state.cells[0].node.ownerDocument; // CHANGE
        const module = document.createElement('object'), model = document.createElement('mxCell'); module.setAttribute('id', 'scope'); module.setAttribute('garden_module', '1'); module.setAttribute('label', name); model.setAttribute('parent', '1'); model.setAttribute('vertex', '1'); module.appendChild(model); state.cells[0].node.parentNode.appendChild(module); // NEW: exercise a real garden scope; a layer cannot hold access grants.
        const reference = await createReferenceSnapshots({ canvas: { folderPath: path.dirname(created.path) }, writeImmutable }).publish(referenceCore.newStore({})); module.setAttribute(referenceCore.ATTR, JSON.stringify(reference)); // CHANGE: new scopes use content-addressed native reference definitions.
        await initializeModule?.(module, created); // NEW: reference snapshots are accepted only as part of legitimate module creation.
        daemon.setContext('fixture', { diagramPath: created.path, diagramId: created.entry.diagramId, userId: created.entry.workerId }); // NEW
        const saved = await daemon.collaborationAction('fixture', { shareId: created.entry.shareId, kind: 'save', baseXml: xml, xml: state.document.serialize() }); assert.equal(saved.ok, true, saved.reason); await daemon.collaborationAction('fixture', { shareId: created.entry.shareId, kind: 'release' }); return created; // NEW
    } // NEW
    async function edit(created, mutate) { // NEW
        const xml = await fs.readFile(created.path, 'utf8'), state = inspectDiagram(xml); await mutate(state); // NEW
        for (const cell of state.cells) if (cell.node.hasAttribute('trellis_users_json')) cell.node.setAttribute('trellis_users_json', JSON.stringify(state.store)); // NEW
        daemon.setContext('fixture', { diagramPath: created.path, diagramId: created.entry.diagramId, userId: created.entry.workerId }); // NEW
        const saved = await daemon.collaborationAction('fixture', { shareId: created.entry.shareId, kind: 'save', baseXml: xml, xml: state.document.serialize(), usersPolicyAction: true }); assert.equal(saved.ok, true, saved.reason); if (!state.store.users.find(u => u.id === created.entry.workerId)?.disabled) await daemon.collaborationAction('fixture', { shareId: created.entry.shareId, kind: 'release' }); // CHANGE
    } // NEW
    profile.ready(); // CHANGE
    return { retain: () => { retain = true; }, communityServices, root, identities, identityId, daemon, library, communities, garden, edit, configs, logs, makeTransport }; // CHANGE
} // NEW

/** Copy only the already authorized shared folder, emulating delayed Syncthing delivery. */ // NEW
async function deliver(from, to, created) { // NEW
    const a = (await from.daemon.listCanvases()).find(c => c.shareId === created.entry.shareId), b = (await to.daemon.listCanvases()).find(c => c.shareId === created.entry.shareId); // NEW
    await deliverJson(path.join(a.folderPath, '.trellis'), path.join(b.folderPath, '.trellis'), (await from.daemon.getTransportIdentity()).deviceId); await to.daemon.poll(); // CHANGE: deliver stable protocol records, excluding unpublished temporary files. // NEW
} // NEW
async function shareWith(owner, recipient, created, admin = false, beforeApproval = () => {}) { // CHANGE
    const userId = crypto.randomUUID(); // NEW
    await owner.edit(created, state => { state.store.users.push({ id: userId, name: 'Bob', email: 'bob@example.org', portableIdentityId: recipient.identityId, admin, disabled: false }); const scope = state.cells.find(c => c.id === 'scope').node; scope.setAttribute('trellis_access_user_ids_json', JSON.stringify([userId])); scope.setAttribute('trellis_access_grants_json', JSON.stringify([{ subjectType: 'user', userId, preset: 'visitor', capabilities: [] }])); }); // CHANGE
    const invite = await owner.daemon.createDeviceInvite('fixture', { shareId: created.entry.shareId, userId }), joined = await recipient.daemon.joinCanvas({ block: invite.block }); // NEW
    await beforeApproval(); // NEW
    const approval = await owner.daemon.requestMembership('fixture', { shareId: created.entry.shareId, operation: 'approve', reply: joined.reply }); await owner.daemon.poll(); await deliver(owner, recipient, created); // CHANGE
    const imported = await recipient.library.importCurrent({ path: joined.diagramPath, diagramId: created.entry.diagramId, userId }); assert.equal(imported.ok, true); // NEW
    const a = (await owner.daemon.listCanvases()).find(row => row.shareId === created.entry.shareId), b = (await recipient.daemon.listCanvases()).find(row => row.shareId === created.entry.shareId); // CHANGE
    await recipient.daemon.communities.publishExchangeEndpoint({ shareId: created.entry.shareId }); // CHANGE
    await deliverJson(path.join(b.folderPath, '.trellis/garden-community/endpoints'), path.join(a.folderPath, '.trellis/garden-community/endpoints')); // CHANGE
    await owner.daemon.communities.refreshExchangeKeys({ shareId: created.entry.shareId }); await deliver(owner, recipient, created); // CHANGE: succession fixtures deliver successor keys before testing departure.
    return { userId, path: joined.diagramPath, requestId: approval.requestId, reply: joined.reply, status: approval.status }; // CHANGE
} // NEW
async function deliverChannel(from, to, kind, id, writer) { // NEW
    const area = kind === 'community' ? 'community-data' : 'community-requests'; // NEW
    await deliverJson(path.join(from.identities.identityRoot(from.identityId), area, id), path.join(to.identities.identityRoot(to.identityId), area, id), writer || (await from.daemon.getTransportIdentity()).deviceId); // CHANGE: atomic temporary files are not transport records. // NEW
} // NEW
async function registration(fixture, id) { // NEW
    const records = await fixture.library.verifiedRecords(fixture.identityId, path.join(fixture.identities.metadataRoot(fixture.identityId), 'community-registrations'), []); // NEW
    return records.filter(record => record.payload.entry?.id === id).at(-1).payload.entry; // CHANGE: inspect the same latest signed registration selected by the service.
} // NEW
const deliveredFiles = new Map(); test.afterEach(() => deliveredFiles.clear()); // NEW: fixture transport retains only file stamps for the current isolated scenario.
let deliveryMs = 0; // NEW: measure fixture transport separately from coordinator work.
/** Copy independent siblings in small batches, draining every write before a reader runs. */ // CHANGE
async function deliverJson(from, to, headWriter, nested = false) { // CHANGE
    const started = performance.now(); // NEW
    let entries; try { entries = await fs.readdir(from, { withFileTypes: true }); } catch (error) { if (error.code === 'ENOENT') return; throw error; } // CHANGE: an absent source subtree has no published records.
    for (const entry of entries) if (entry.isDirectory()) await deliverJson(path.join(from, entry.name), path.join(to, entry.name), headWriter, true); // CHANGE
    const files = entries.filter(entry => entry.isFile() && entry.name.endsWith('.json')); // CHANGE
    for (let offset = 0; offset < files.length; offset += 4) { // NEW
        const batch = await Promise.allSettled(files.slice(offset, offset + 4).map(async entry => { // NEW
            const source = path.join(from, entry.name), target = path.join(to, entry.name), key = canonical([source, target, headWriter || null]); // NEW
            const stamp = filename => fs.stat(filename, { bigint: true }).then(stat => [stat.dev, stat.ino, stat.ctimeNs, stat.mtimeNs, stat.size].join(':')).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // CHANGE: atomic replacement can preserve size and timestamp on Windows.
            const [sourceStamp, targetStamp] = await Promise.all([stamp(source), stamp(target)]), prior = deliveredFiles.get(key); if (!sourceStamp) return; // CHANGE
            if (prior?.source === sourceStamp && targetStamp && prior.target === targetStamp) return; // CHANGE
            let text; try { text = await fs.readFile(source, 'utf8'); } catch (error) { if (error.code === 'ENOENT') return; throw error; } // CHANGE
            const previous = await fs.readFile(target, 'utf8').catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // CHANGE
            if (headWriter && (path.basename(from) === 'heads' || // CHANGE: both the legacy and epoch-scoped heads have one writer.
                path.basename(path.dirname(from)) === 'heads' && path.basename(from).startsWith('epoch-'))) { // NEW
                const payload = JSON.parse(text)?.payload; // CHANGE
                if ([3, 6].includes(payload?.schema) && payload.checkpointId && Number.isSafeInteger(payload.sequence) && payload.deviceId !== headWriter) return; // CHANGE
            } // CHANGE
            if (previous !== text) await writeAtomic(target, text); deliveredFiles.set(key, { source: sourceStamp, target: await stamp(target) }); // CHANGE: an interrupted or missing destination never enters the completed-delivery cache.
        })); // CHANGE
        const failure = batch.find(result => result.status === 'rejected'); if (failure) throw failure.reason; // NEW
    } // CHANGE
    if (!nested) deliveryMs += performance.now() - started; // NEW
} // NEW
test('manual protocol delivery preserves epoch head ownership and opaque journals', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-community-delivery-'));
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-community-delivery-')); await fs.rm(root, { recursive: true, force: true }); });
    const source = path.join(root, 'source'), target = path.join(root, 'target'), heads = path.join('heads', 'epoch-a');
    for (const folder of [source, target]) await fs.mkdir(path.join(folder, heads), { recursive: true });
    const head = deviceId => JSON.stringify({ payload: { schema: 6, checkpointId: 'current', sequence: 1, deviceId } });
    await fs.writeFile(path.join(source, heads, 'A.json'), head('A'));
    await fs.writeFile(path.join(source, heads, 'B.json'), head('B'));
    await fs.writeFile(path.join(target, heads, 'B.json'), 'newer');
    await fs.writeFile(path.join(source, 'journal.json'), 'opaque');
    await deliverJson(source, target, 'A');
    assert.equal(await fs.readFile(path.join(target, heads, 'A.json'), 'utf8'), head('A'));
    assert.equal(await fs.readFile(path.join(target, heads, 'B.json'), 'utf8'), 'newer');
    assert.equal(await fs.readFile(path.join(target, 'journal.json'), 'utf8'), 'opaque');
});
test('manual protocol delivery continues after a transient record disappears', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-community-delivery-')), source = path.join(root, 'source'), target = path.join(root, 'target'); // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-community-delivery-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    await fs.mkdir(source); for (const name of ['a.json', 'b.json', 'c.json']) await fs.writeFile(path.join(source, name), JSON.stringify({ name })); // NEW
    const readFile = fs.readFile; t.mock.method(fs, 'readFile', (filename, ...args) => { if (filename === path.join(source, 'b.json')) return Promise.reject(Object.assign(new Error('Record retired during delivery'), { code: 'ENOENT' })); return readFile(filename, ...args); }); // NEW
    await deliverJson(source, target); // NEW
    assert.equal(JSON.parse(await fs.readFile(path.join(target, 'a.json'), 'utf8')).name, 'a.json'); assert.equal(JSON.parse(await fs.readFile(path.join(target, 'c.json'), 'utf8')).name, 'c.json'); // NEW
    await assert.rejects(fs.readFile(path.join(target, 'b.json')), { code: 'ENOENT' }); // NEW
}); // NEW

test('manual transport skips unchanged proof bytes and repairs changed or missing completed files', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-community-delivery-')), source = path.join(root, 'source'), target = path.join(root, 'target'); // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-community-delivery-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    await fs.mkdir(source); await fs.writeFile(path.join(source, 'proof.json'), JSON.stringify({ revision: 1 })); await deliverJson(source, target); // NEW
    const readFile = fs.readFile; t.mock.method(fs, 'readFile', (filename, ...args) => { if ([path.join(source, 'proof.json'), path.join(target, 'proof.json')].includes(filename)) throw new Error('Unchanged completed proof bytes must not be reread.'); return readFile(filename, ...args); }); // NEW
    await deliverJson(source, target); t.mock.restoreAll(); // NEW
    await writeAtomic(path.join(source, 'proof.json'), JSON.stringify({ revision: 2 })); await deliverJson(source, target); assert.equal(JSON.parse(await fs.readFile(path.join(target, 'proof.json'), 'utf8')).revision, 2); // NEW
    await fs.unlink(path.join(target, 'proof.json')); await deliverJson(source, target); assert.equal(JSON.parse(await fs.readFile(path.join(target, 'proof.json'), 'utf8')).revision, 2); // NEW
}); // NEW
/** Resolve the current role through the same owning repository as production consumers. */ // NEW
async function projectRole(owner, shareId) { // NEW
    const descriptor = await owner.daemon.libraryDescriptor(shareId); // NEW
    await readProjectAuthority(descriptor.coordination, descriptor, { repository: owner.daemon.projectProofRepository(shareId) }); // NEW
    return projectAuthorityRecord(descriptor.coordination).payload; // NEW
} // NEW

/** Deliver only each writer's lane while the remote caller awaits durable acceptance. */ // NEW
async function submitWithDelivery(operation, author, coordinator, id) { // NEW
    let complete = false; const pending = operation(); pending.finally(() => { complete = true; }).catch(() => {}); // NEW
    const deadline = performance.now() + 10000, source = path.join(author.identities.identityRoot(author.identityId), 'community-data', id), target = path.join(coordinator.identities.identityRoot(coordinator.identityId), 'community-data', id), submissions = path.join('.trellis', 'collaboration-v3', 'submissions'); // NEW
    while (!complete && performance.now() < deadline) { // NEW
        await deliverJson(path.join(source, '.trellis', 'proofs'), path.join(target, '.trellis', 'proofs')); // NEW: the submitting community replica publishes its new garden's immutable authority dependencies before the stream head.
        for (const lane of ['streams', 'heads']) await deliverJson(path.join(source, submissions, lane), path.join(target, submissions, lane)); // CHANGE
        await coordinator.daemon.communities.refreshDirectories(); // NEW
        for (const lane of ['outcomes', 'terminals']) await deliverJson(path.join(target, submissions, lane), path.join(source, submissions, lane)); // CHANGE
        await deliverJson(path.join(target, '.trellis', 'proofs'), path.join(source, '.trellis', 'proofs')); // CHANGE: immutable dependencies arrive before their referencing head.
        await deliverJson(path.join(target, 'current-v3'), path.join(source, 'current-v3')); await new Promise(resolve => setTimeout(resolve, 25)); // CHANGE
    } // NEW
    assert.ok(complete, 'Remote community submission did not complete over the delivered lanes.'); return pending; // NEW
} // NEW

test('discovery reads current verified state on every explicit call without retaining a service snapshot', async t => { // NEW
    const f = await fixture(t), garden = await f.garden(), created = await f.communities.create({ homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, diagramId: garden.entry.diagramId, name: 'Snapshot community' }); // NEW
    const verify = f.library.verifiedRecords; let registrationReads = 0; t.mock.method(f.library, 'verifiedRecords', (...args) => { if (String(args[1]).endsWith('community-registrations')) registrationReads++; return verify(...args); }); // NEW
    const [first, concurrent] = await Promise.all([f.communities.list({ scope: 'discovery' }), f.communities.list({ scope: 'discovery' })]); assert.equal(registrationReads, 2); assert.deepEqual(first, concurrent); // NEW
    assert.ok(first.communities[0].gardens[0].joined); first.communities[0].name = 'Client mutation'; // NEW
    await f.communities.describeGarden({ communityId: created.communityId, diagramId: garden.entry.diagramId, description: 'Changed after opening' }); // NEW
    assert.equal((await f.communities.list({ scope: 'accessible' })).communities[0].gardens[0].description, 'Changed after opening'); // NEW
    const retained = await f.communities.list({ scope: 'discovery' }); assert.equal(retained.communities[0].name, 'Snapshot community'); assert.equal(retained.communities[0].gardens[0].description, 'Changed after opening'); // NEW
    const previous = f.identities.session().generation; await f.identities.lock(); await f.identities.unlock({ identityId: f.identityId, password: 'community-password' }); assert.ok(f.identities.session().generation > previous); // NEW
    assert.equal((await f.communities.list({ scope: 'discovery' })).communities[0].gardens[0].description, 'Changed after opening'); await assert.rejects(f.communities.list({ scope: 'invalid' }), /scope/); // NEW
}); // NEW

test('directory prefetch yields to user actions and reads downloaded details only for the requested page', async t => {
    const f = await fixture(t);
    const project = await f.garden('Zucchini plot');
    const community = { id: 'display', name: 'Local examples', gardens: Array.from({ length: 30 }, (_, i) => ({
        diagramId: 'example-' + i, name: 'Example ' + i, communityId: 'display',
        members: [{ identityId: f.identityId }], available: true, joined: true
    })) };
    const list = t.mock.method(f.library, 'list');
    const started = performance.now();
    const first = await f.communities.browse({ view: 'all', sort: 'name' }, [community]);
    const initial = performance.now() - started;
    assert.equal(first.gardens.length, 30);
    assert.equal(first.total, 31);
    assert.equal(list.mock.callCount(), 0);
    const input = { view: 'all', sort: 'name', prefetch: true, cursor: first.next };
    const pending = f.communities.browse(input, [community]);
    const userRequest = f.communities.browse({ view: 'all', search: 'Example' }, [community]);
    assert.equal((await pending).status, 'deferred');
    assert.equal((await userRequest).total, 30);
    assert.equal(list.mock.callCount(), 0);
    const before = performance.now();
    const prepared = await f.communities.browse(input, [community]);
    t.diagnostic('Directory service with 30 display rows and one downloaded garden. First page ' +
        initial.toFixed(1) + ' ms, next page ' + (performance.now() - before).toFixed(1) + ' ms.');
    assert.equal(prepared.status, 'ready');
    assert.equal(prepared.next, null);
    assert.equal(prepared.gardens[0].diagramId, project.entry.diagramId);
    assert.ok(prepared.gardens[0].available);
    assert.equal(list.mock.callCount(), 1);
    assert.deepEqual(list.mock.calls[0].arguments[0].diagramIds, [project.entry.diagramId]);
});

test('a failed first discovery read is retryable and browsing does not wait for background maintenance', async t => { // NEW
    const f = await fixture(t), garden = await f.garden(); await f.communities.create({ homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, diagramId: garden.entry.diagramId, name: 'Read while syncing' }); // NEW
    const verify = f.library.verifiedRecords; let fail = true; t.mock.method(f.library, 'verifiedRecords', (...args) => { if (fail && String(args[1]).endsWith('community-registrations')) { fail = false; throw new Error('Discovery unavailable'); } return verify(...args); }); // NEW
    await assert.rejects(f.communities.list({ scope: 'discovery' }), /unavailable/); assert.equal((await f.communities.list({ scope: 'discovery' })).communities.length, 1); // NEW
    let release, entered; const waiting = new Promise(resolve => { entered = resolve; }), gate = new Promise(resolve => { release = resolve; }), configure = f.daemon.configureMetadataChannel; // NEW
    t.mock.method(f.daemon, 'configureMetadataChannel', async (...args) => { entered(); await gate; return configure(...args); }); // NEW
    const background = f.communities.refresh(f.identityId); await waiting; // NEW
    try { // NEW
        const listing = await Promise.race([f.communities.list({ scope: 'accessible' }), new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error('Browsing waited for maintenance')), 2000); timer.unref(); })]); assert.equal(listing.communities.length, 1); // NEW
    } finally { release(); await background; } // NEW
}); // NEW

test('a newly created image-less garden publishes valid community discovery evidence', async t => { // NEW
    const f = await fixture(t), garden = await f.garden('No image', undefined, null); // NEW
    const created = await f.communities.create({ homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, diagramId: garden.entry.diagramId, name: 'Image optional' }); // NEW
    assert.equal(created.status, 'completed'); // NEW
    const proof = (await f.daemon.communities.garden({ shareId: garden.entry.shareId })).proof; // NEW
    const anchor = { shareId: garden.entry.shareId, diagramId: garden.entry.diagramId, genesisCoordinatorPublicKey: proof.payload.descriptor.genesisCoordinatorPublicKey }; // NEW
    assert.doesNotThrow(() => verifyGardenEvidence(proof, anchor)); assert.equal(proof.payload.projectImages ?? null, null); // NEW
    const community = (await f.communities.list()).communities.find(item => item.id === created.communityId); // NEW
    assert.equal(community.gardens[0].diagramId, garden.entry.diagramId); assert.equal(community.gardens[0].projectImages, null); // NEW
}); // NEW

test('signed city summaries support directory distances and unchanged polls retain their evidence revision', async t => { // NEW
    const city = { cityId: 'origin', name: 'Origin', region: 'Region', country: 'Country', latitude: 0, longitude: 0 }; // NEW
    const f = await fixture(t, 'Alice', [city]), garden = await f.garden(); // CHANGE
    function setCity(state, city) { const row = { city_id: city.cityId, city_name: city.name, region_name: city.region, country_name: city.country, latitude: city.latitude, longitude: city.longitude }, metadata = state.cells.find(cell => cell.node.hasAttribute('trellis_users_json')).node, previous = metadata.getAttribute('trellis_project_location_json'); const definitions = referenceCore.capture({ schema: { Cities: { columns: Object.keys(row).map(name => ({ name, type: 'TEXT', pk: name === 'city_id' ? 1 : 0 })), pk: ['city_id'], foreignKeys: [] } }, tables: { Cities: [row] } }); metadata.setAttribute('trellis_project_location_json', JSON.stringify(globalThis.TrellisProjectLocation.record(globalThis.TrellisProjectLocation.capture(city.cityId, definitions), previous ? JSON.parse(previous) : null))); } // CHANGE
    await f.edit(garden, state => setCity(state, city)); // CHANGE
    await f.library.setReferenceCity({ cityId: city.cityId }); const created = await f.communities.create({ homeLocation: { kind: 'city', cityId: city.cityId, name: city.name, region: city.region, country: city.country }, diagramId: garden.entry.diagramId, name: 'Located gardens' }); // NEW
    await f.daemon.poll(); // NEW: finish initial signed uptime and automatic backup policy before observing unchanged evidence.
    const first = (await f.daemon.communities.garden({ shareId: garden.entry.shareId })).proof; assert.equal(first.payload.moduleCities[0].cityId, city.cityId); assert.equal(first.payload.locationsComplete, true); // NEW
    await f.daemon.poll(); const second = (await f.daemon.communities.garden({ shareId: garden.entry.shareId })).proof; assert.deepEqual(second, first); // NEW
    const community = (await f.communities.list()).communities.find(community => community.id === created.communityId); assert.equal(community.homeCity.cityId, city.cityId); assert.equal(community.distanceKm, 0); const listing = community.gardens[0]; // CHANGE
    assert.equal(listing.distanceKm, 0); assert.equal(listing.people.userCount, 1); assert.equal(listing.people.onlineCount, 1); // NEW
    const library = (await f.library.list()).gardens[0]; assert.equal(listing.people.memberKeys[0], library.people.memberKeys[0]); assert.equal(library.summary.members, undefined); // NEW
    const anchor = { shareId: garden.entry.shareId, diagramId: garden.entry.diagramId, genesisCoordinatorPublicKey: first.payload.descriptor.genesisCoordinatorPublicKey }; // CHANGE
    assert.equal(first.payload.projectImages.version, 2); assert.equal((await f.communities.image({ communityId: created.communityId, diagramId: garden.entry.diagramId, slot: 'full', ref: first.payload.projectImages.full.ref })).dataUrl, fullImage.dataUrl); assert.doesNotMatch(JSON.stringify(first.payload.projectImages), /sourceDataUrl|editing/); // NEW
    assert.deepEqual(listing.projectImages, first.payload.projectImages); // NEW
    const sourceLeak = await f.daemon.communities.sign({ ...first.payload, projectImages: { ...first.payload.projectImages, full: { ...first.payload.projectImages.full, editing: fullImage.editing } } }); assert.throws(() => verifyGardenEvidence(sourceLeak, anchor), /public project image/); // NEW
    const invalid = await f.daemon.communities.sign({ ...first.payload, moduleCities: [{ ...city, latitude: 91 }] }); assert.throws(() => verifyGardenEvidence(invalid, anchor), /location/i); // CHANGE
    const { projectImages, moduleCities, gardenModuleCount, locationsComplete, userCount, ...legacyFields } = first.payload; const legacy = await f.daemon.communities.sign(legacyFields); assert.doesNotThrow(() => verifyGardenEvidence(legacy, anchor)); // NEW
    await f.edit(garden, state => setCity(state, { ...city, cityId: 'changed-city', name: 'Changed city', longitude: 1 })); const changed = (await f.daemon.communities.garden({ shareId: garden.entry.shareId })).proof; assert.ok(changed.payload.revision > first.payload.revision); assert.equal(changed.payload.locationsComplete, true); assert.equal(changed.payload.moduleCities[0].cityId, 'changed-city'); // CHANGE // CHANGE
    await f.edit(garden, state => setCity(state, { ...city, cityId: '1000000000', name: 'Local climate' })); // NEW: the reserved range must never disclose exact local weather coordinates.
    const generated = (await f.daemon.communities.garden({ shareId: garden.entry.shareId })).proof;
    assert.deepEqual(generated.payload.moduleCities, []);
    assert.equal(generated.payload.locationsComplete, false);
}); // NEW

test('create, admit, describe, detach, archive, and restart preserve existing gardens', async t => { // NEW
    const f = await fixture(t), first = await f.garden(), second = await f.garden('Second garden'), original = first.entry.diagramId; // NEW
    let retried = false; const rename = fs.rename; if (process.platform === 'win32') t.mock.method(fs, 'rename', async (from, to) => { if (!retried && String(to).includes(path.join('collaboration-v6', 'heads'))) { retried = true; throw Object.assign(new Error('Transient destination lock'), { code: 'EPERM' }); } return rename(from, to); }); // CHANGE: inject the lock on the accepted head that publishes the binding.
    const created = await f.communities.create({ homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, diagramId: original, name: 'Our neighborhood', description: 'Grow together', gardenDescription: 'The first plot' }); // NEW
    assert.equal(created.status, 'completed'); let listing = await f.communities.list(); assert.deepEqual(listing.errors, []); assert.equal(listing.communities.length, 1); // NEW
    if (process.platform === 'win32') assert.equal(retried, true); // NEW
    assert.equal(listing.communities[0].gardens[0].description, 'The first plot'); assert.equal(listing.communities[0].gardens[0].joined, true); // NEW
    await f.communities.addGarden({ communityId: created.communityId, diagramId: second.entry.diagramId, description: 'Second plot' }); // NEW
    listing = await f.communities.list(); assert.equal(listing.communities[0].gardens.length, 2); // NEW
    await f.communities.describeGarden({ communityId: created.communityId, diagramId: original, description: 'Updated description' }); // NEW
    assert.equal((await f.communities.list()).communities[0].gardens.find(g => g.diagramId === original).description, 'Updated description'); // NEW
    const restarted = createGardenCommunityService({ identities: f.identities, library: f.library, capabilities: testCapabilities }); assert.equal((await restarted.list()).communities.length, 1); // CHANGE
    f.communityServices.push(restarted); // NEW
    await restarted.detachGarden({ communityId: created.communityId, diagramId: original }); assert.equal((await restarted.list()).communities[0].gardens.length, 1); // NEW
    await restarted.detachGarden({ communityId: created.communityId, diagramId: second.entry.diagramId }); assert.equal((await restarted.list()).communities.length, 0); // NEW
    assert.equal((await f.library.list()).gardens.length, 2); assert.equal(first.entry.diagramId, original); // NEW
}); // NEW

test('community evidence rejects forged coordinator and forged administrator changes', async t => { // NEW
    const f = await fixture(t), first = await f.garden(), created = await f.communities.create({ homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, diagramId: first.entry.diagramId, name: 'Protected community' }); // NEW
    const entry = await registration(f, created.communityId), genesis = entry.genesis, changes = [genesis]; // CHANGE: registration pins genesis; ordinary communities no longer publish a replay journal.
    await prepareGardenEvidence(genesis.payload.data.evidence, genesis.payload.data.anchor, { repository: await f.daemon.communities.proofRepositoryFor(entry) }); // NEW: JSON registrations resolve through their actual owning community replica.
    assert.throws(() => verifyGardenEvidence({ ...genesis.payload.data.evidence, signature: 'forged' }, genesis.payload.data.anchor), /coordinator/); // NEW
    const forged = await f.daemon.communities.sign({ schema: 3, id: 'forged', communityId: created.communityId, kind: 'details', clock: 2, parents: [genesis.payload.id], actorIdentityId: 'somebody-else', data: { name: 'Taken over', description: '', homeLocation: genesis.payload.data.homeLocation } }); // CHANGE
    const reduced = reduceCommunity([...changes, forged], communityHash(genesis)); assert.equal(reduced.community.name, 'Protected community'); assert.equal(reduced.rejected.length, 1); // NEW
    await assert.rejects(f.communities.setAdministrators({ communityId: created.communityId, identityIds: ['outsider'] }), /current community members/); // NEW
    const left = await f.daemon.communities.sign({ schema: 3, id: 'concurrent-a', communityId: created.communityId, kind: 'details', clock: 2, parents: [genesis.payload.id], actorIdentityId: f.identityId, data: { name: 'A', description: '', homeLocation: genesis.payload.data.homeLocation } }), right = await f.daemon.communities.sign({ ...left.payload, id: 'concurrent-z', data: { ...left.payload.data, name: 'Z' } }); // CHANGE
    assert.equal(reduceCommunity([...changes, left, right], communityHash(genesis)).community.name, 'Z'); assert.equal(reduceCommunity([right, left, ...changes], communityHash(genesis)).community.name, 'Z'); // NEW
    const changedGeneration = await f.daemon.communities.sign({ ...genesis.payload.data.evidence.payload, revision: 100, binding: { communityId: created.communityId, generation: 'new-association' } }); // NEW
    const stale = reduceCommunity(changes, communityHash(genesis), [changedGeneration]); assert.equal(stale.archived, true); assert.equal(stale.members.size, 0); // NEW
    const canvas = (await f.daemon.listCanvases()).find(c => c.shareId === first.entry.shareId), sharedMetadata = path.join(canvas.folderPath, '.trellis', 'garden-community'); // NEW
    await fs.writeFile(path.join(sharedMetadata, 'binding.json'), JSON.stringify({ communityId: 'forged-community', generation: 'forged' })); // NEW
    await fs.writeFile(path.join(sharedMetadata, 'evidence.json'), JSON.stringify({ payload: { ...genesis.payload.data.evidence.payload, revision: 999, binding: { communityId: 'forged-community', generation: 'forged' } }, signature: 'forged' })); // NEW
    const refreshed = await f.daemon.communities.garden({ shareId: first.entry.shareId }); verifyGardenEvidence(refreshed.proof, genesis.payload.data.anchor); assert.equal(refreshed.proof.payload.binding.communityId, created.communityId); // NEW
}); // NEW

test('a garden cannot be admitted to two communities and cancelled admission keeps garden access', async t => { // NEW
    const f = await fixture(t), a = await f.garden('A'), b = await f.garden('B'); // NEW
    const ca = await f.communities.create({ homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, diagramId: a.entry.diagramId, name: 'A community' }), cb = await f.communities.create({ homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, diagramId: b.entry.diagramId, name: 'B community' }); // NEW
    await assert.rejects(f.communities.addGarden({ communityId: cb.communityId, diagramId: a.entry.diagramId }), /Detach|current community/); // NEW
    await f.communities.detachGarden({ communityId: ca.communityId, diagramId: a.entry.diagramId }); // NEW
    await f.communities.addGarden({ communityId: cb.communityId, diagramId: a.entry.diagramId }); // NEW
    assert.equal((await f.communities.list()).communities[0].gardens.length, 2); // NEW
}); // NEW

test('private envelopes authenticate channel context and exclude unrelated devices', async t => { // NEW
    const a = await fixture(t, 'Alice'), b = await fixture(t, 'Bob'), stranger = await fixture(t, 'Charlie'); // NEW
    const endpoints = [await a.daemon.communities.endpoint(), await b.daemon.communities.endpoint()], encrypted = await a.daemon.communities.seal({ note: 'private words' }, endpoints, 'channel'); // NEW
    assert.equal(JSON.stringify(encrypted).includes('private words'), false); assert.deepEqual(await b.daemon.communities.open(encrypted, 'channel'), { note: 'private words' }); // NEW
    assert.equal(await stranger.daemon.communities.open(encrypted, 'channel'), null); await assert.rejects(b.daemon.communities.open(encrypted, 'different-channel'), /Invalid/); // NEW
    encrypted.payload.body.data = encrypted.payload.body.data.replace(/^./, c => c === 'A' ? 'B' : 'A'); await assert.rejects(b.daemon.communities.open(encrypted, 'channel'), /Invalid/); // NEW
}); // NEW

test('metadata channels survive pause/resume and daemon restart without sharing identity catalogs', async t => { // NEW
    const f = await fixture(t), first = await f.garden(), created = await f.communities.create({ homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, diagramId: first.entry.diagramId, name: 'Persistent community' }); // NEW
    const config = () => f.configs.get(f.identityId)(); assert.ok(config().folders.some(c => c.id === 'trellis-community-' + created.communityId)); // NEW
    const folder = config().folders.find(c => c.id === 'trellis-community-' + created.communityId); assert.match(folder.path, /community-data/); assert.doesNotMatch(folder.path, /metadata/); // NEW
    await f.daemon.setPaused({ paused: true }); assert.equal(config().folders.find(c => c.id === folder.id).paused, true); // NEW
    await f.daemon.configureMetadataChannel({ kind: 'access-request', id: 'paused-request', directory: path.join(f.root, 'paused-request'), devices: [] }); assert.equal(config().folders.find(c => c.id === 'trellis-access-request-paused-request').paused, true); // NEW
    await f.daemon.stop(); await f.daemon.start(); assert.equal(config().folders.find(c => c.id === folder.id).paused, true); // NEW
    await f.daemon.setPaused({ paused: false }); assert.equal(config().folders.find(c => c.id === folder.id).paused, false); // NEW
    const ownDevice = (await f.daemon.communities.endpoint()).payload.deviceId, metadata = { identityId: f.identityId, directory: f.identities.metadataRoot(f.identityId), devices: [{ syncthingId: ownDevice, name: 'Current' }, { syncthingId: 'revoked-peer', name: 'Paired' }] }; // NEW
    await f.daemon.configureIdentityMetadata(metadata); await f.daemon.configureMetadataChannel({ kind: 'access-request', id: 'paired-request', directory: path.join(f.root, 'paired-request'), devices: [ownDevice, 'revoked-peer'] }); // NEW
    await f.daemon.configureIdentityMetadata({ ...metadata, devices: metadata.devices.slice(0, 1) }); assert.deepEqual(config().folders.find(c => c.id === 'trellis-access-request-paired-request').devices, [{ deviceID: ownDevice }]); // NEW
}); // NEW

test('a member discovers another garden and receives approved scoped access without an invite or automatic download', async t => { // NEW
    const alice = await fixture(t), bob = await fixture(t, 'Bob'), first = await alice.garden('Shared entry'), second = await alice.garden('Other garden'); // NEW
    const created = await alice.communities.create({ homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, diagramId: first.entry.diagramId, name: 'Neighborhood' }); await alice.communities.addGarden({ communityId: created.communityId, diagramId: second.entry.diagramId, description: 'Discover me' }); // NEW
    await shareWith(alice, bob, first); await alice.communities.refresh(alice.identityId); await deliver(alice, bob, first); // NEW
    await bob.communities.refresh(bob.identityId); await deliverChannel(alice, bob, 'community', created.communityId); // NEW
    const listing = await bob.communities.list(); assert.deepEqual(listing.errors, []); assert.equal(listing.communities.length, 1); // NEW
    const discovered = listing.communities[0].gardens.find(g => g.diagramId === second.entry.diagramId); assert.equal(discovered.joined, false); assert.equal(discovered.description, 'Discover me'); assert.equal('members' in discovered, false); assert.equal((await bob.daemon.listCanvases()).length, 1); // NEW
    const restricted = await bob.communities.browse({ view: 'all', accessFilter: 'none' });
    assert.equal(restricted.gardens.find(row => row.diagramId === second.entry.diagramId)?.accessRole, 'none');
    assert.ok(!restricted.gardens.some(row => row.members || row.viewerRole));
    const sent = await bob.communities.requestAccess({ communityId: created.communityId, diagramId: second.entry.diagramId, preset: 'gardener', note: 'I would like to help' }); assert.equal(sent.status, 'queued'); // NEW
    await deliverChannel(bob, alice, 'community', created.communityId); await alice.communities.refresh(alice.identityId); await deliverChannel(bob, alice, 'request', sent.id); // NEW
    const incoming = await alice.communities.listRequests(); assert.equal(incoming.requests.length, 1); assert.equal(incoming.requests[0].canDecide, true); // NEW
    await alice.communities.decideAccess({ requestId: sent.id, approved: true, preset: 'gardener', scopes: incoming.requests[0].scopes, note: 'Welcome' }); // NEW
    await deliverChannel(alice, bob, 'request', sent.id); await bob.communities.refresh(bob.identityId); // NEW
    const available = (await bob.library.list()).gardens.find(g => g.diagramId === second.entry.diagramId); assert.ok(available); assert.equal(available.available, false);
    assert.equal(available.accessRole, 'gardener');
    assert.ok(available.roleVerifiedAt);
    assert.equal(available.viewerRole, undefined);
    const granted = await bob.communities.browse({ view: 'all', accessFilter: 'gardener' });
    assert.equal(granted.gardens.find(row => row.diagramId === second.entry.diagramId)?.accessRole, 'gardener'); // NEW
    assert.equal((await bob.daemon.listCanvases()).length, 1); assert.equal((await bob.communities.listRequests()).requests[0].status, 'approved'); // NEW
    const policy = inspectDiagram(await fs.readFile(second.path, 'utf8')), linked = policy.store.users.find(u => u.portableIdentityId === bob.identityId); assert.ok(linked && !linked.admin); // NEW
    const grant = JSON.parse(policy.cells.find(c => c.id === 'scope').node.getAttribute('trellis_access_grants_json')).find(g => g.userId === linked.id); assert.equal(grant.preset, 'gardener'); assert.equal(grant.capabilities.includes('manage_access'), false); // CHANGE
    // No project folder is shared to read a role change. Simulate delayed delivery
    // of the one-way role channel, then replay the old signed observation.
    const channel = peer => path.join(peer.identities.identityRoot(peer.identityId), 'transport', 'project-roles');
    await alice.daemon.poll();
    await bob.library.processDownloads(bob.identityId);
    const snapshot = path.join(bob.identities.identityRoot(bob.identityId), 'old-roles');
    await fs.cp(channel(alice), snapshot, { recursive: true });
    const updateRole = async (preset, capabilities) => {
        await alice.edit(second, state => {
            const scope = state.cells.find(cell => cell.id === 'scope').node;
            scope.setAttribute('trellis_access_grants_json', JSON.stringify([{ ...grant, preset, capabilities }]));
        });
        await alice.daemon.poll();
    };
    const receive = async source => {
        await fs.cp(source, channel(bob), { recursive: true, force: true });
        await bob.library.processDownloads(bob.identityId);
        const project = (await bob.library.list({ scope: 'map' })).gardens.find(g => g.diagramId === second.entry.diagramId);
        assert.equal(project.available, false);
        assert.equal(project.mapGardens, undefined);
        return project.accessRole;
    };
    await updateRole('visitor', []);
    assert.equal((await bob.library.list()).gardens.find(g => g.diagramId === second.entry.diagramId).accessRole, 'gardener');
    assert.equal(await receive(channel(alice)), 'visitor');
    assert.equal(await receive(snapshot), 'visitor');
    await updateRole('gardener', grant.capabilities);
    assert.equal(await receive(channel(alice)), 'gardener');
    assert.equal((await bob.daemon.listCanvases()).length, 1);
    await bob.library.download({ diagramId: second.entry.diagramId }); await deliver(alice, bob, second); const downloaded = (await bob.daemon.listCanvases()).find(g => g.shareId === second.entry.shareId); assert.equal(downloaded.pending, false); assert.equal(downloaded.available, true);
    assert.equal((await bob.library.list()).gardens.find(g => g.diagramId === second.entry.diagramId)?.accessRole, 'gardener'); // NEW
    await alice.edit(second, state => { const scope = state.cells.find(cell => cell.id === 'scope').node; scope.setAttribute('trellis_access_user_ids_json', '[]'); scope.setAttribute('trellis_access_grants_json', '[]'); }); await alice.communities.refresh(alice.identityId); await deliver(alice, bob, second); await deliverChannel(alice, bob, 'community', created.communityId); // NEW
    const loss = (await bob.communities.list()).accessNotices.find(n => n.entityId === second.entry.diagramId && !n.restored); assert.ok(loss); assert.equal(loss.canRequest, true); // NEW
    await assert.rejects(bob.communities.requestAccess({ communityId: created.communityId, diagramId: second.entry.diagramId, lossId: 'obsolete-cycle' }), /status changed/); // NEW
    await assert.rejects(bob.communities.requestAccess({ communityId: created.communityId, diagramId: second.entry.diagramId, lossId: loss.lossId, preset: 'invalid' }), /valid access role/); // NEW
    assert.equal((await bob.library.accessNotices.current(bob.identities.session(), 'garden', second.entry.diagramId)).request, null); // NEW
    const configure = bob.daemon.configureMetadataChannel; let deliveryFailed = false; bob.daemon.configureMetadataChannel = async input => { if (input.kind === 'access-request' && !deliveryFailed) { deliveryFailed = true; throw new Error('Delivery temporarily unavailable'); } return configure(input); }; // NEW
    const again = await bob.communities.requestAccess({ communityId: created.communityId, diagramId: second.entry.diagramId, lossId: loss.lossId, preset: 'visitor', note: 'Frozen recovery request' }); assert.notEqual(again.id, sent.id); assert.equal(deliveryFailed, true); // CHANGE
    bob.daemon.configureMetadataChannel = configure; const duplicate = await bob.communities.requestAccess({ communityId: created.communityId, diagramId: second.entry.diagramId, preset: 'gardener', note: 'Must not replace the first body' }); assert.equal(duplicate.id, again.id); // NEW
    await deliverChannel(bob, alice, 'community', created.communityId); await alice.communities.refresh(alice.identityId); await deliverChannel(bob, alice, 'request', again.id); // NEW
    const renewed = (await alice.communities.listRequests()).requests.find(r => r.id === again.id); assert.equal(renewed.note, 'Frozen recovery request'); assert.equal(renewed.preset, 'visitor'); await alice.communities.decideAccess({ requestId: again.id, approved: true, preset: 'visitor', scopes: renewed.scopes }); // CHANGE
    await deliverChannel(alice, bob, 'request', again.id); await bob.communities.refresh(bob.identityId); // NEW
    const entitlement = await bob.library.getEntry(second.entry.diagramId); assert.equal(entitlement.workerId, linked.id); assert.equal(entitlement.communityGrantId, again.id); // NEW
    await bob.communities.refresh(bob.identityId); assert.equal((await bob.library.getEntry(second.entry.diagramId)).communityGrantId, again.id); // NEW
    await bob.library.download({ diagramId: second.entry.diagramId }); await deliver(alice, bob, second); assert.equal((await bob.daemon.listCanvases()).find(g => g.shareId === second.entry.shareId).available, true); // NEW
    await alice.communities.refresh(alice.identityId); await deliverChannel(alice, bob, 'community', created.communityId); const restored = (await bob.communities.list()).accessNotices.find(n => n.lossId === loss.lossId); assert.equal(restored.restored, true); // NEW
    await alice.edit(second, state => { state.store.users.find(u => u.id === entitlement.workerId).disabled = true; }); await alice.daemon.poll(); await alice.communities.refresh(alice.identityId); await deliverChannel(alice, bob, 'community', created.communityId); // NEW
    const next = (await bob.communities.list()).accessNotices.find(n => n.entityId === second.entry.diagramId && !n.deviceOnly); assert.notEqual(next.lossId, loss.lossId); assert.equal(next.cycle, 2); // NEW
    const denied = await bob.communities.requestAccess({ communityId: created.communityId, diagramId: second.entry.diagramId, lossId: next.lossId }); await deliverChannel(bob, alice, 'community', created.communityId); await alice.communities.refresh(alice.identityId); await deliverChannel(bob, alice, 'request', denied.id); // NEW
    await alice.communities.decideAccess({ requestId: denied.id, approved: false, note: 'Invitation required' }); await deliverChannel(alice, bob, 'request', denied.id); await bob.communities.listRequests(); // NEW
    const restartedLibrary = createGardenLibraryService({ identities: bob.identities, legacyService: () => bob.makeTransport('legacy', path.join(bob.root, 'legacy')) }), restarted = createGardenCommunityService({ identities: bob.identities, library: restartedLibrary, capabilities: testCapabilities }); // NEW
    bob.communityServices.push(restarted); // NEW
    const retried = await restarted.requestAccess({ communityId: created.communityId, diagramId: second.entry.diagramId }); assert.equal(retried.id, denied.id); assert.equal(retried.status, 'denied'); // NEW
}); // NEW

test('device-only garden revocation retains community membership and requires a new invitation on that device', async t => { // NEW
    const alice = await fixture(t), bob = await fixture(t, 'Bob'), garden = await alice.garden('Device access'); // NEW
    const created = await alice.communities.create({ homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, diagramId: garden.entry.diagramId, name: 'Community' }); await shareWith(alice, bob, garden); // NEW
    await alice.communities.refresh(alice.identityId); await deliver(alice, bob, garden); await bob.communities.refresh(bob.identityId); await deliverChannel(alice, bob, 'community', created.communityId); await bob.communities.list(); // NEW
    const device = bob.daemon.libraryDevice(garden.entry.shareId), endpoint = (await bob.daemon.communities.endpoint()).payload; assert.equal(device.publicKey, endpoint.publicKey); assert.equal(device.registered, true); assert.equal(device.revoked, false); // NEW
    const removal = await alice.daemon.requestMembership('fixture', { shareId: garden.entry.shareId, operation: 'remove', targetDeviceId: device.deviceId }); assert.equal(removal.status, 'applied'); await alice.daemon.poll(); await alice.communities.refresh(alice.identityId); await deliver(alice, bob, garden); await deliverChannel(alice, bob, 'community', created.communityId); // CHANGE
    const library = await bob.library.list(), notice = library.accessNotices.find(n => n.entityId === garden.entry.diagramId && !n.restored); assert.ok(notice); assert.equal(notice.deviceOnly, true); assert.equal(library.gardens.length, 0); // NEW
    const listing = await bob.communities.list(); assert.equal(listing.communities.length, 1); assert.equal(listing.accessNotices.some(n => n.entityType === 'community' && !n.restored), false); assert.equal(listing.accessNotices.find(n => n.lossId === notice.lossId).canRequest, false); // NEW
    await assert.rejects(bob.communities.requestAccess({ communityId: created.communityId, diagramId: garden.entry.diagramId }), /already have garden access|approved on a community garden/); // NEW
    assert.equal((await bob.library.prepareOpen({ diagramId: garden.entry.diagramId })).code, 'PROJECT_ACCESS_REMOVED'); // NEW
}); // NEW

test('pending requests survive last-garden removal and a private approval restores membership', async t => { // NEW
    const alice = await fixture(t), bob = await fixture(t, 'Bob'), first = await alice.garden('Entry'), second = await alice.garden('Destination'); // NEW
    const created = await alice.communities.create({ homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, diagramId: first.entry.diagramId, name: 'Community' }); await alice.communities.addGarden({ communityId: created.communityId, diagramId: second.entry.diagramId }); // NEW
    const member = await shareWith(alice, bob, first); await alice.communities.refresh(alice.identityId); await deliver(alice, bob, first); await bob.communities.refresh(bob.identityId); await deliverChannel(alice, bob, 'community', created.communityId); // NEW
    const sent = await bob.communities.requestAccess({ communityId: created.communityId, diagramId: second.entry.diagramId, note: 'Keep this request' }); // NEW
    await deliverChannel(bob, alice, 'community', created.communityId); await alice.communities.refresh(alice.identityId); await deliverChannel(bob, alice, 'request', sent.id); // NEW
    await alice.edit(first, state => { state.store.users.find(u => u.id === member.userId).disabled = true; }); // NEW
    await alice.daemon.poll(); // CHANGE: deliver accepted membership maintenance before copying the directory’s final evidence.
    await alice.communities.refresh(alice.identityId); await deliverChannel(alice, bob, 'community', created.communityId); await bob.communities.refresh(bob.identityId); // NEW
    const removed = await bob.communities.list(); assert.equal(removed.communities.length, 0, JSON.stringify(removed.errors)); assert.equal((await bob.communities.listRequests()).requests.length, 1); // NEW
    const groupNotice = removed.accessNotices.find(n => n.entityType === 'community'), gardenNotice = removed.accessNotices.find(n => n.entityId === first.entry.diagramId); assert.ok(groupNotice); assert.ok(gardenNotice); assert.equal(gardenNotice.display.communityId, created.communityId); assert.equal(gardenNotice.canRequest, false); // NEW
    const dismissed = await bob.library.dismissAccessNotice(groupNotice); assert.ok(dismissed.dismissedLossIds.includes(gardenNotice.lossId)); assert.equal((await bob.communities.listRequests()).requests.length, 1); // NEW
    assert.equal((await bob.communities.list()).accessNotices.find(n => n.lossId === groupNotice.lossId).dismissed, true); // NEW
    const folder = bob.configs.get(bob.identityId)().folders.find(f => f.id === 'trellis-community-' + created.communityId); assert.equal(folder.paused, true); // NEW
    assert.equal(bob.configs.get(bob.identityId)().folders.find(f => f.id === 'trellis-access-request-' + sent.id).paused, false); // NEW
    const incoming = (await alice.communities.listRequests()).requests[0]; await alice.communities.decideAccess({ requestId: sent.id, approved: true, scopes: incoming.scopes, preset: 'visitor' }); // NEW
    await deliverChannel(alice, bob, 'request', sent.id); const restarted = createGardenCommunityService({ identities: bob.identities, library: bob.library, capabilities: testCapabilities }); await restarted.refresh(bob.identityId); // CHANGE
    bob.communityServices.push(restarted); // NEW
    const reconnected = await registration(bob, created.communityId); assert.equal(reconnected.bootstrapAnchor.shareId, second.entry.shareId); assert.ok(reconnected.bootstrapEvidence.payload.members.some(member => member.identityId === bob.identityId)); // NEW: the pinned device registry must not discard a fresh signed private bootstrap.
    assert.equal(bob.configs.get(bob.identityId)().folders.find(folder => folder.id === 'trellis-community-' + created.communityId).paused, false); // NEW: transport resumes before any manual directory delivery.
    assert.ok((await bob.library.list()).gardens.some(g => g.diagramId === second.entry.diagramId), JSON.stringify((await alice.communities.list()).errors)); // NEW
    await alice.communities.refresh(alice.identityId); await deliverChannel(alice, bob, 'community', created.communityId); assert.equal((await restarted.list()).communities.length, 1); // NEW
}); // NEW

test('dual approval admits another administrator’s garden and succession rejects new records from a removed admin', async t => { // NEW
    const alice = await fixture(t), bob = await fixture(t, 'Bob'), first = await alice.garden('Entry'), bobGarden = await bob.garden('Bob garden'); // NEW
    const created = await alice.communities.create({ homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, diagramId: first.entry.diagramId, name: 'Community' }); // NEW
    await shareWith(alice, bob, first, true); await alice.communities.refresh(alice.identityId); await deliver(alice, bob, first); await bob.communities.refresh(bob.identityId); await deliverChannel(alice, bob, 'community', created.communityId); // NEW
    await submitWithDelivery(() => bob.communities.addGarden({ communityId: created.communityId, diagramId: bobGarden.entry.diagramId }), bob, alice, created.communityId); assert.equal((await bob.communities.list()).communities[0].gardens.length, 1); // CHANGE
    await deliverChannel(bob, alice, 'community', created.communityId); const pending = (await alice.communities.list()).communities[0].admissions; assert.equal(pending.length, 1); // NEW
    await alice.communities.decideAdmission({ communityId: created.communityId, admissionId: pending[0].id, approved: true }); await deliverChannel(alice, bob, 'community', created.communityId); await bob.communities.refresh(bob.identityId); // NEW
    assert.equal((await bob.communities.list()).communities[0].gardens.length, 2); // NEW
    const genesis = (await registration(alice, created.communityId)).genesis; // CHANGE
    await alice.edit(first, state => { state.store.users.find(u => u.portableIdentityId === alice.identityId).disabled = true; }); await alice.communities.refresh(alice.identityId); await deliverChannel(alice, bob, 'community', created.communityId); // NEW
    let listing = await bob.communities.list(); assert.equal(listing.communities[0].automaticSuccessor, bob.identityId); // NEW
    await alice.identities.lock(); assert.equal(alice.identities.session(), null); await assert.rejects(alice.communities.update({ homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, communityId: created.communityId, name: 'Logged out', description: '' }), /Log in|logged in/i); // NEW: device acceptance continues after personal credentials are erased.
    await submitWithDelivery(() => bob.communities.update({ homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, communityId: created.communityId, name: 'Bob manages it', description: '' }), bob, alice, created.communityId); // CHANGE
    const forged = await alice.daemon.communities.sign({ schema: 1, id: 'after-removal', clock: 100, parents: [genesis.payload.id], kind: 'details', communityId: created.communityId, actorIdentityId: alice.identityId, data: { name: 'Stolen', description: '' } }); // NEW
    const archive = path.join(bob.identities.identityRoot(bob.identityId), 'community-data', created.communityId, 'records'); await fs.mkdir(archive, { recursive: true }); await fs.writeFile(path.join(archive, 'after-removal.json'), JSON.stringify(forged)); // CHANGE
    listing = await bob.communities.list(); assert.equal(listing.communities[0].name, 'Bob manages it'); // NEW
}); // NEW

test('deleting the last garden archives its community without recreating the project', async t => { // NEW
    const f = await fixture(t), first = await f.garden(), created = await f.communities.create({ homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, diagramId: first.entry.diagramId, name: 'Community' }); // NEW
    await f.library.trash({ diagramId: first.entry.diagramId, confirm: true }); await f.communities.refresh(f.identityId); // CHANGE
    assert.equal((await f.communities.list()).communities.length, 0); assert.equal((await f.library.list()).gardens.length, 0); // NEW
    const trash = await f.library.listTrash(); assert.equal(trash.gardens.length, 1); assert.ok(await fs.stat(path.join(f.identities.identityRoot(f.identityId), 'community-data', created.communityId))); // NEW
}); // NEW

test('joining a later garden bootstraps the complete directory without downloading its other gardens', async t => { // NEW
    const alice = await fixture(t), bob = await fixture(t, 'Bob'), first = await alice.garden('First'), second = await alice.garden('Second'); // NEW
    const created = await alice.communities.create({ homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, diagramId: first.entry.diagramId, name: 'Community' }); await alice.communities.addGarden({ communityId: created.communityId, diagramId: second.entry.diagramId }); // NEW
    await shareWith(alice, bob, second); await alice.communities.refresh(alice.identityId); await deliver(alice, bob, second); await bob.communities.refresh(bob.identityId); // NEW
    assert.equal(bob.configs.get(bob.identityId)().folders.find(f => f.id === 'trellis-community-' + created.communityId).paused, false); // NEW
    await deliverChannel(alice, bob, 'community', created.communityId); // NEW
    const listing = await bob.communities.list(); assert.equal(listing.communities.length, 1, JSON.stringify({errors:listing.errors, diagnostics:bob.logs.filter(row=>row.coordination).slice(-5)})); assert.equal(listing.communities[0].gardens.length, 2); assert.equal(listing.communities[0].gardens.find(g => g.diagramId === second.entry.diagramId).joined, true); assert.equal((await bob.daemon.listCanvases()).length, 1); // NEW
}); // NEW

test('paired devices read private pending-request history through the identity vault and revoked devices cannot reopen it', async t => { // NEW
    const alice = await fixture(t), bob = await fixture(t, 'Bob'), first = await alice.garden('Entry'), second = await alice.garden('Other'); // NEW
    const created = await alice.communities.create({ homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, diagramId: first.entry.diagramId, name: 'Community' }); await alice.communities.addGarden({ communityId: created.communityId, diagramId: second.entry.diagramId }); // NEW
    await shareWith(alice, bob, first); await alice.communities.refresh(alice.identityId); await deliver(alice, bob, first); await bob.communities.refresh(bob.identityId); await deliverChannel(alice, bob, 'community', created.communityId); // NEW
    const sent = await bob.communities.requestAccess({ communityId: created.communityId, diagramId: second.entry.diagramId, note: 'Private pairing history' }); // NEW
    const peer = createIdentityService({ listCities: async () => [testHomeCity], root: path.join(bob.root, 'paired'), transportFactory: (id, profileRoot) => bob.makeTransport('peer-' + id, profileRoot), adoptTransport: async () => {}, protectPending: text => text, unprotectPending: text => text }); // NEW
    const request = await peer.createPairRequest({ deviceName: 'Paired reader' }), setup = await bob.identities.approvePairRequest({ request: request.request }); await peer.importSetup({ setup: setup.setup, password: 'community-password' }); await peer.unlock({ identityId: bob.identityId, password: 'community-password' }); // NEW
    await fs.cp(bob.identities.metadataRoot(bob.identityId), peer.metadataRoot(bob.identityId), { recursive: true }); // NEW
    const peerLibrary = createGardenLibraryService({ identities: peer, legacyService: async () => bob.daemon }), peerCommunities = createGardenCommunityService({ identities: peer, library: peerLibrary, capabilities: testCapabilities }); // CHANGE
    bob.communityServices.push(peerCommunities); // NEW
    assert.equal((await peerCommunities.listRequests()).requests.length, 0, 'Missing original sources remain pending before authorized channel delivery.'); // NEW
    await deliverJson(path.join(bob.identities.identityRoot(bob.identityId), 'community-data', created.communityId), path.join(peer.identityRoot(bob.identityId), 'community-data', created.communityId)); // NEW
    await deliverJson(path.join(bob.identities.identityRoot(bob.identityId), 'community-requests', sent.id), path.join(peer.identityRoot(bob.identityId), 'community-requests', sent.id)); // NEW
    const history = await peerCommunities.listRequests(); assert.equal(history.requests.length, 1, JSON.stringify(history)); assert.equal(history.requests[0].note, 'Private pairing history'); // NEW
    const area = path.join(bob.identities.metadataRoot(bob.identityId), 'community-message-archives', sent.id), archived = JSON.parse(await fs.readFile(path.join(area, (await fs.readdir(area))[0]), 'utf8')); assert.equal(JSON.stringify(archived).includes('Private pairing history'), false); // NEW
    await assert.rejects(alice.identities.communityArchive('open', archived.payload.envelope, 'trellis-community-request:' + sent.id + ':' + archived.payload.messageId)); // NEW
    const pairedDeviceId = peer.session().deviceId; await bob.identities.removeDevice({ deviceId: pairedDeviceId }); await fs.cp(bob.identities.metadataRoot(bob.identityId), peer.metadataRoot(bob.identityId), { recursive: true, force: true }); await peer.refresh(); await assert.rejects(peerCommunities.listRequests(), /Log in/); // NEW
}); // NEW

for (const outcome of ['moved', 'deleted', 'denied']) test('pending requests remain deliverable when the target is ' + outcome, async t => { // NEW
    const alice = await fixture(t), bob = await fixture(t, 'Bob'), first = await alice.garden('Entry'), target = await alice.garden('Target'); // NEW
    const created = await alice.communities.create({ homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, diagramId: first.entry.diagramId, name: 'Original community' }); await alice.communities.addGarden({ communityId: created.communityId, diagramId: target.entry.diagramId }); // NEW
    await shareWith(alice, bob, first); await alice.communities.refresh(alice.identityId); await deliver(alice, bob, first); await bob.communities.refresh(bob.identityId); await deliverChannel(alice, bob, 'community', created.communityId); // NEW
    const sent = await bob.communities.requestAccess({ communityId: created.communityId, diagramId: target.entry.diagramId, note: 'Durable request' }); // NEW
    assert.equal((await bob.communities.requestAccess({ communityId: created.communityId, diagramId: target.entry.diagramId })).id, sent.id); // NEW
    await deliverChannel(bob, alice, 'community', created.communityId); await alice.communities.refresh(alice.identityId); await deliverChannel(bob, alice, 'request', sent.id); // NEW
    let destination; // NEW
    if (outcome === 'denied') { // NEW
        const decision = await bob.daemon.communities.sign({ schema: 1, id: 'forged-manager', kind: 'access-decision', actorIdentityId: bob.identityId, data: { requestId: sent.id, shareId: target.entry.shareId, approved: true } }); // NEW
        const envelope = await bob.daemon.communities.seal({ kind: 'decision', decision }, [await bob.daemon.communities.endpoint(), await alice.daemon.communities.endpoint()], sent.id); // NEW
        await fs.writeFile(path.join(bob.identities.identityRoot(bob.identityId), 'community-requests', sent.id, envelope.payload.id + '.json'), JSON.stringify(envelope)); await deliverChannel(bob, alice, 'request', sent.id); // NEW
    } // NEW
    if (outcome === 'moved') { // NEW
        await alice.communities.detachGarden({ communityId: created.communityId, diagramId: target.entry.diagramId }); // NEW
        destination = await alice.communities.create({ homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, diagramId: target.entry.diagramId, name: 'Destination community' }); // NEW
    } else if (outcome === 'deleted') await alice.library.trash({ diagramId: target.entry.diagramId, confirm: true }); // NEW
    const restarted = createGardenCommunityService({ identities: alice.identities, library: alice.library, capabilities: testCapabilities, onDiagnostic: error => { if (process.env.TRELLIS_COMMUNITY_DIAGNOSTIC === '1') console.error(error.stack); } }); await restarted.refresh(alice.identityId); // CHANGE
    alice.communityServices.push(restarted); // NEW
    if (outcome !== 'deleted') { // NEW
        const incoming = (await restarted.listRequests()).requests.find(r => r.id === sent.id); // NEW
        await assert.rejects(restarted.decideAccess({ requestId: sent.id, approved: true, preset: 'forged-role', scopes: incoming.scopes }), /valid access role/); // NEW
        if (outcome === 'denied') { // NEW
            assert.equal(incoming.canDecide, true); const concurrent = await Promise.allSettled([restarted.decideAccess({ requestId: sent.id, approved: false, note: 'Final response' }), restarted.decideAccess({ requestId: sent.id, approved: true, preset: 'visitor', scopes: incoming.scopes })]); // NEW
            assert.equal(concurrent[0].status, 'fulfilled'); assert.equal(concurrent[1].status, 'rejected'); // NEW
        } else await restarted.decideAccess({ requestId: sent.id, approved: true, preset: 'visitor', scopes: incoming.scopes, note: 'Final response' }); // NEW
        await assert.rejects(restarted.decideAccess({ requestId: sent.id, approved: false }), /already has a decision/); // NEW
    } // NEW
    await deliverChannel(alice, bob, 'request', sent.id); await bob.communities.refresh(bob.identityId); // NEW
    assert.equal((await bob.communities.listRequests()).requests[0].status, outcome === 'deleted' ? 'unavailable' : outcome === 'denied' ? 'denied' : 'approved', JSON.stringify((await restarted.list()).errors)); // CHANGE
    assert.equal((await bob.daemon.listCanvases()).length, 1); // NEW
    if (destination) { // NEW
        await deliverChannel(alice, bob, 'community', destination.communityId); const destinations = await bob.communities.list(); assert.ok(destinations.communities.some(c => c.id === destination.communityId), JSON.stringify({ errors: destinations.errors, status: bob.daemon.listStatus() })); // CHANGE
        await alice.edit(target, state => { state.store.users.find(u => u.portableIdentityId === bob.identityId).disabled = true; }); // NEW
        await restarted.refresh(alice.identityId); const revoked = inspectDiagram(await fs.readFile(target.path, 'utf8')).store.users.find(u => u.portableIdentityId === bob.identityId); // NEW
        await deliverChannel(bob, alice, 'request', sent.id); await restarted.refresh(alice.identityId); // NEW
        assert.equal(inspectDiagram(await fs.readFile(target.path, 'utf8')).store.users.find(u => u.id === revoked.id).disabled, true); // NEW
    } // NEW
}); // NEW

test('checkpoint directory browsing remains bounded for 100 gardens and 300 identities with unusable journals', async t => { // CHANGE
    const f = await fixture(t), first = await f.garden(), created = await f.communities.create({ homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, diagramId: first.entry.diagramId, name: 'Benchmark' }); // NEW
    const base = path.join(f.identities.identityRoot(f.identityId), 'community-data', created.communityId), entry = await registration(f, created.communityId), genesis = entry.genesis, template = genesis.payload.data.evidence.payload, all = [genesis], proofs = [genesis.payload.data.evidence]; // CHANGE
    const repository = await f.daemon.communities.proofRepositoryFor(entry); await readProjectAuthority(template.coordination, template.descriptor, { repository }); // CHANGE
    let previous = genesis.payload.id; // CHANGE
    for (let i = 1; i < 100; i++) { // CHANGE
        const shareId = 'benchmark-share-' + i, diagramId = 'benchmark-garden-' + i, extra = Array.from({ length: 299 }, (_, n) => ({ identityId: 'benchmark-person-' + n, userId: 'benchmark-user-' + n, admin: false, manager: false, devices: [{ deviceId: 'benchmark-device-' + n, publicKey: template.descriptor.coordinatorPublicKey }] })), members = [template.members[0], ...extra]; // CHANGE
        const transportMembers = members.flatMap(member => member.devices.map(device => ({ ...device, userId: member.userId }))), project = createProofRepository({ directory: path.join(base, '.trellis/proofs'), scope: { kind: 'project', id: shareId }, writeImmutable }); // CHANGE
        const authority = await f.daemon.communities.sign({ ...projectAuthorityRecord(template.coordination).payload, shareId, diagramId, members: transportMembers, membershipVersion: 1 }); // CHANGE
        const coordination = await storeProjectAuthority(project, authority), descriptor = { ...template.descriptor, shareId, diagramId, membershipVersion: 1, members: transportMembers, coordination }, payload = { ...template, descriptor, coordination, members, userCount: members.length, revision: 1, name: 'Garden ' + i, projectImages: null }; // CHANGE
        delete payload.coordinatorEndpointRef; delete payload.backupApproval; // CHANGE: optional assets and contacts belong to the original project's scope.
        const evidence = await f.daemon.communities.sign(payload), anchor = { shareId, diagramId, genesisCoordinatorPublicKey: descriptor.genesisCoordinatorPublicKey }; await prepareGardenEvidence(evidence, anchor, { repository: project }); proofs.push(evidence); // CHANGE
        const admission = await f.daemon.communities.sign({ schema: 3, id: 'benchmark-admission-' + i, communityId: created.communityId, parents: [previous], clock: i * 2, actorIdentityId: f.identityId, kind: 'admission', data: { evidence, anchor, description: '' } }); all.push(admission); // CHANGE
        const approval = await f.daemon.communities.sign({ schema: 3, id: 'benchmark-approval-' + i, communityId: created.communityId, parents: [admission.payload.id], clock: i * 2 + 1, actorIdentityId: f.identityId, kind: 'admit', data: { admissionId: admission.payload.id } }); all.push(approval); previous = approval.payload.id; // CHANGE
    } // CHANGE
    const started = performance.now(), result = reduceCommunity(all, communityHash(genesis), proofs), elapsed = performance.now() - started; // CHANGE
    assert.equal(result.gardens.length, 100); assert.equal(result.members.size, 300); assert.equal(result.rejected.length, 0); t.diagnostic('100 gardens / 300 identities: directory replay ' + elapsed.toFixed(0) + ' ms'); assert.ok(elapsed < 10000, 'Directory replay exceeded the 10-second regression bound: ' + elapsed.toFixed(0) + ' ms.'); // CHANGE
    const deviceId = (await f.daemon.communities.endpoint()).payload.deviceId, sequence = all.length - 1, hash = communityHash(all.at(-1)), epoch = 'initial-' + deviceId, index = createCommunityProofIndex(repository, { owner: true }); let state; // CHANGE
    for (let step = 1; step <= 10; step++) state = await index.capture({ ...result, gardens: result.gardens.slice(0, step * 10), evidence: new Map([...result.evidence].slice(0, step * 10)), members: new Set([...result.members].slice(0, step * 30)), accepted: [], rejected: [], pending: [], admissions: [] }); // CHANGE: seed unsigned collections in bounded steps before publishing the final complete checkpoint.
    const scoped = fields => ({ schema: 3, communityId: created.communityId, epoch, deviceId, sequence, hash, genesisHash: entry.genesisHash, ancestryRef: null, receiptRoot: null, ...fields }); // CHANGE
    const checkpoint = await f.daemon.communities.sign(scoped({ kind: 'community-checkpoint', peerCursors: [], state })), checkpointId = communityHash(checkpoint); // CHANGE
    const snapshot = await f.daemon.communities.sign(scoped({ kind: 'community-state-proof', checkpointId, requiredExtensions: {}, state })), proofRef = await repository.putRecord(snapshot), head = await f.daemon.communities.sign(scoped({ kind: 'community-head', checkpointId, checkpointSequence: sequence, proofRef })); // CHANGE
    await writeImmutable(path.join(base, 'current-v3/checkpoints', checkpointId + '.json'), checkpoint); await writeAtomic(path.join(base, 'current-v3/heads', deviceId + '.json'), JSON.stringify(head)); // CHANGE
    await fs.mkdir(path.join(base, 'records'), { recursive: true }); // CHANGE
    await fs.writeFile(path.join(base, 'records', 'corrupt.json'), '{'); await fs.mkdir(path.join(base, 'records', 'directory.json')); // CHANGE
    let page; for (let step = 0; step < 8 && page?.status !== 'ready'; step++) page = await f.communities.browse({ view: 'communities' }); // CHANGE: the disposable display index advances through authenticated pages.
    assert.equal(page.status, 'ready', JSON.stringify({ pending: page.pending, errors: page.errors, progress: page.progress })); // NEW
    assert.equal(page.total, 100); assert.ok(page.gardens.length <= 30); const spans = []; // CHANGE
    if (process.env.TRELLIS_TEST_PROFILE === '1') { // NEW
        const current = f.daemon.communities.current; t.mock.method(f.daemon.communities, 'current', async input => { const started = performance.now(); try { return await current(input); } finally { spans.push({ operation: input.operation, ms: performance.now() - started }); } }); // NEW
        for (const name of ['getReferenceCity', 'directoryMetadata', 'list']) { const original = f.library[name]; t.mock.method(f.library, name, async (...args) => { const started = performance.now(); try { return await original(...args); } finally { spans.push({ operation: name, ms: performance.now() - started }); } }); } // NEW
    } // NEW
    const browsing = performance.now(); // NEW
    for (let i = 0; i < 5; i++) { const listing = await f.communities.browse({ view: 'communities' }); assert.equal(listing.total, 100); assert.ok(listing.gardens.length <= 30); } // CHANGE
    const average = (performance.now() - browsing) / 5; if (spans.length) console.log('DIRECTORY_BROWSE_SPANS:', JSON.stringify(spans)); t.diagnostic('Validated cached listing average: ' + average.toFixed(0) + ' ms'); assert.ok(average < 1000, 'Cached browsing exceeded its one-second regression bound.'); // CHANGE
    const configured = performance.now(), devices = [...result.members].map((_, i) => 'benchmark-device-' + i), channel = { kind: 'community', id: created.communityId, directory: base, devices }; // NEW
    await f.daemon.configureMetadataChannel(channel); const puts = f.logs.filter(l => l.endpoint === 'config' && l.method === 'PUT').length; // NEW
    await f.daemon.configureMetadataChannel(channel); assert.equal(f.logs.filter(l => l.endpoint === 'config' && l.method === 'PUT').length, puts); // NEW
    assert.equal(f.configs.get(f.identityId)().folders.find(c => c.id === 'trellis-community-' + created.communityId).devices.length, 300); t.diagnostic('300-peer channel configuration and unchanged retry: ' + (performance.now() - configured).toFixed(0) + ' ms'); // NEW
}); // NEW


test('incremental community service creates, updates, admits and detaches without processing retained journals', async t => { // NEW
    const capabilities = { communities: true, peerProposals: true }, f = await fixture(t, 'Alice', [], { capabilities }); // NEW
    const first = await f.garden('First'), second = await f.garden('Second'), created = await f.communities.create({ homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, diagramId: first.entry.diagramId, name: 'Incremental community' }); // NEW
    assert.equal(created.status, 'completed'); const base = path.join(f.identities.identityRoot(f.identityId), 'community-data', created.communityId); // NEW
    await fs.mkdir(path.join(base, 'records'), { recursive: true }); await fs.writeFile(path.join(base, 'records', 'retained-invalid.json'), '{'); // NEW
    await f.communities.update({ homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, communityId: created.communityId, name: 'Updated current state', description: 'Bounded decisions' }); // NEW
    const command = f.daemon.communities.command, scan = f.library.verifiedRecords; // CHANGE
    t.mock.method(f.library, 'verifiedRecords', async (identityId, directory, ...args) => { // CHANGE
        assert.notEqual(path.basename(directory), 'community-operations', 'Refresh must use local pending operations once indexed.'); // CHANGE
        return scan(identityId, directory, ...args); // CHANGE
    }); // CHANGE
    const interrupted = t.mock.method(f.daemon.communities, 'command', async input => { // CHANGE
        if (input.kind === 'bind') throw Object.assign(new Error('Interrupted before association delivery'), { code: 'EIO' }); // CHANGE
        return command(input); // CHANGE
    }); // CHANGE
    await assert.rejects(f.communities.addGarden({ communityId: created.communityId, diagramId: second.entry.diagramId, description: 'Another plot' }), { code: 'EIO' }); // CHANGE
    interrupted.mock.restore(); // CHANGE
    const restarted = createGardenCommunityService({ identities: f.identities, library: f.library, capabilities }); // CHANGE
    f.communityServices.push(restarted); // NEW
    await restarted.refresh(f.identityId); // CHANGE: resume the original pending admission before its first association transmission.
    let listing = await f.communities.list(); assert.deepEqual(listing.errors, []); assert.equal(listing.communities[0].name, 'Updated current state'); assert.equal(listing.communities[0].gardens.length, 2); // NEW
    await restarted.detachGarden({ communityId: created.communityId, diagramId: first.entry.diagramId }); // CHANGE
    listing = await restarted.list(); assert.equal(listing.communities[0].gardens.length, 1); assert.equal((await fs.readFile(path.join(base, 'records', 'retained-invalid.json'), 'utf8')), '{'); // NEW
    await restarted.detachGarden({ communityId: created.communityId, diagramId: second.entry.diagramId }); assert.equal((await restarted.list()).communities.length, 0); // NEW
    assert.equal((await f.library.list()).gardens.length, 2); // NEW
}); // NEW
test('device approvals use bounded signed streams and identical retries retain their original membership result', async t => { // NEW
    const owner = await fixture(t), peer = await fixture(t, 'Bob'), garden = await owner.garden(), canvas = (await owner.daemon.listCanvases())[0]; // NEW
    await fs.mkdir(path.join(canvas.folderPath, '.trellis/requests'), { recursive: true }); await fs.writeFile(path.join(canvas.folderPath, '.trellis/requests/retained-invalid.json'), '{'); // NEW
    const approved = await shareWith(owner, peer, garden), version = (await owner.daemon.libraryDescriptor(garden.entry.shareId)).membershipVersion; assert.equal(version, 2); // CHANGE
    const duplicate = await owner.daemon.requestMembership('fixture', { shareId: garden.entry.shareId, requestId: approved.requestId, operation: 'approve', reply: approved.reply }); // NEW
    assert.equal(duplicate.status, 'applied'); assert.equal((await owner.daemon.libraryDescriptor(garden.entry.shareId)).membershipVersion, version); // CHANGE
    const page = await owner.daemon.listRequests('fixture', { shareId: garden.entry.shareId, limit: 1 }); assert.equal(page.requests[0].id, approved.requestId); assert.equal(page.requests[0].status, 'applied'); // NEW
    assert.equal(await fs.readFile(path.join(canvas.folderPath, '.trellis/requests/retained-invalid.json'), 'utf8'), '{'); // NEW
}); // NEW
test('a queued membership command rechecks the submitting administrator against current accepted policy', async t => { // NEW
    const owner = await fixture(t), peer = await fixture(t, 'Bob'), garden = await owner.garden(), approved = await shareWith(owner, peer, garden, true); // NEW
    peer.daemon.setContext('peer-admin', { diagramPath: approved.path, diagramId: garden.entry.diagramId, userId: approved.userId }); // NEW
    const queued = await peer.daemon.requestMembership('peer-admin', { shareId: garden.entry.shareId, operation: 'remove', targetDeviceId: (await peer.daemon.getTransportIdentity()).deviceId }); assert.equal(queued.status, 'pending'); // NEW
    await owner.edit(garden, state => { state.store.users.find(user => user.id === approved.userId).admin = false; }); // NEW
    const a = (await owner.daemon.listCanvases())[0], b = (await peer.daemon.listCanvases())[0], lane = '.trellis/collaboration-v6/submissions'; // NEW
    await fs.cp(path.join(b.folderPath, lane), path.join(a.folderPath, lane), { recursive: true, force: true }); await owner.daemon.poll(); await deliver(owner, peer, garden); // NEW
    const listing = await peer.daemon.listRequests('peer-admin', { shareId: garden.entry.shareId }); assert.equal(listing.requests.find(request => request.id === queued.requestId).status, 'rejected'); // NEW
    assert.match(listing.requests.find(request => request.id === queued.requestId).reason, /active admin/); assert.equal((await owner.daemon.libraryDescriptor(garden.entry.shareId)).members.some(member => member.userId === approved.userId), true); // CHANGE
}); // NEW
test('a remote approved device cannot borrow another roster administrator for membership commands', async t => { // NEW
    const owner = await fixture(t), peer = await fixture(t, 'Bob'), garden = await owner.garden(), approved = await shareWith(owner, peer, garden); // NEW
    peer.daemon.setContext('borrowed-admin', { diagramPath: approved.path, diagramId: garden.entry.diagramId, userId: garden.entry.workerId }); // NEW
    await assert.rejects(peer.daemon.createDeviceInvite('borrowed-admin', { shareId: garden.entry.shareId, userId: approved.userId }), /approved user/); // NEW
    const queued = await peer.daemon.requestMembership('borrowed-admin', { shareId: garden.entry.shareId, operation: 'remove', targetDeviceId: (await peer.daemon.getTransportIdentity()).deviceId }); // NEW
    const a = (await owner.daemon.listCanvases())[0], b = (await peer.daemon.listCanvases())[0], lane = '.trellis/collaboration-v6/submissions'; // NEW
    await deliverJson(path.join(b.folderPath, lane), path.join(a.folderPath, lane)); await owner.daemon.poll(); await deliver(owner, peer, garden); // NEW
    const result = (await peer.daemon.listRequests('borrowed-admin', { shareId: garden.entry.shareId, requestId: queued.requestId })).requests[0]; // NEW
    assert.equal(result.status, 'rejected'); assert.match(result.reason, /approved user/); assert.equal((await owner.daemon.libraryDescriptor(garden.entry.shareId)).members.length, 2); // NEW
}); // NEW
for (const sharedProfile of [false, true]) test('automatic community backup provisions a device-only replica, takes over and loses authority on departure' + (sharedProfile ? ' with a published personal profile' : ''), { timeout: 180000 }, async t => { // CHANGE: an unresolved mocked handoff must fail instead of blocking every later suite indefinitely.
    let clock = 0, resumedAt = null; const connections = {}, capabilities = { peerProposals: true, communities: true, handoff: true, takeover: true, backup: true }, options = { capabilities, monotonic: () => clock + (resumedAt === null ? 0 : performance.now() - resumedAt), connections: () => connections }, alice = await fixture(t, 'Alice', [], options), bob = await fixture(t, 'Bob', [], options); // CHANGE
    const phaseStarted = performance.now(), deliveryStart = deliveryMs; // CHANGE
    const phase = label => { if (process.env.TRELLIS_COMMUNITY_DIAGNOSTIC === '1') console.log('BACKUP_PHASE:', JSON.stringify({ label, sharedProfile, elapsedMs: performance.now() - phaseStarted, copyMs: deliveryMs - deliveryStart })); }; phase('start'); // CHANGE
    const first = await alice.garden('Entry'), target = await alice.garden('Backup target'), created = await alice.communities.create({ homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, diagramId: first.entry.diagramId, name: 'Backup community' }); // CHANGE
    phase('created'); // NEW
    if (sharedProfile) { // CHANGE: domain support must remain durable through backup takeover and departure.
        const session = alice.identities.session(), profile = globalThis.TrellisPersonalProfile.snapshot({ displayName: 'Shared Alice', aboutMe: 'Canonical profile' }), saved = await alice.identities.saveProfile({ ...session, profile }); // CHANGE
        await alice.daemon.publishMemberProfile({ shareId: target.entry.shareId, userId: target.entry.workerId, identityId: session.identityId, profile, revision: saved.revision }); // CHANGE
    } // CHANGE
    const revokedKey = crypto.generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }), revoked = { deviceId: 'revoked-before-backup', publicKey: revokedKey, revocationId: 'accepted-identity-removal' }; // NEW
    assert.equal((await alice.daemon.retireLibraryDevices({ shareId: target.entry.shareId, userId: target.entry.workerId, identityId: alice.identityId, revocations: [revoked] })).ok, true); // NEW
    await alice.communities.addGarden({ communityId: created.communityId, diagramId: target.entry.diagramId }); await shareWith(alice, bob, first); await alice.communities.refresh(alice.identityId); await deliver(alice, bob, first); await bob.communities.refresh(bob.identityId); await deliverChannel(alice, bob, 'community', created.communityId); // CHANGE
    phase('shared-entry');
    const aliceEntry = await registration(alice, created.communityId), bobDeviceId = (await bob.daemon.getTransportIdentity()).deviceId;
    // A local device approval can precede the directory's signed membership evidence.
    // Never submit a privileged command against the earlier directory snapshot.
    await waitForRuntime('approved administrator device in the accepted directory', async () => {
        const selection = { shareId: first.entry.shareId, diagramId: first.entry.diagramId };
        const proof = await alice.daemon.communities.current({ entry: aliceEntry, operation: 'proof', selection });
        const evidence = (await alice.daemon.communities.readProof(aliceEntry, proof)).require('evidence', selection.shareId);
        if (evidence.payload.members.some(member => member.identityId === bob.identityId &&
            member.devices.some(device => device.deviceId === bobDeviceId))) return true;
        await alice.daemon.poll();
        await alice.communities.refresh(alice.identityId);
        return false;
    }, 30000);
    await alice.communities.setAdministrators({ communityId: created.communityId, identityIds: [bob.identityId] });
    const bobEntry = await registration(bob, created.communityId);
    for (let step = 0; step < 5; step++) { // CHANGE
        await deliverChannel(alice, bob, 'community', created.communityId); await bob.communities.refresh(bob.identityId); // CHANGE
        if ((await bob.daemon.communities.readProof(bobEntry, await bob.daemon.communities.current({ entry: bobEntry, operation: 'proof' }))).role.deviceId === bobDeviceId) break; // CHANGE
        await deliverChannel(bob, alice, 'community', created.communityId); await alice.communities.refresh(alice.identityId); // CHANGE
    } // CHANGE
    phase('directory-handoff'); // NEW
    const directoryProof = await bob.daemon.communities.current({ entry: bobEntry, operation: 'proof' }); // CHANGE
    assert.equal((await bob.daemon.communities.readProof(bobEntry, directoryProof)).role.deviceId, bobDeviceId, 'The new directory administrator must finish handoff before receiving backup consent.'); // CHANGE
    await deliverChannel(bob, alice, 'community', created.communityId); await alice.communities.refresh(alice.identityId); // CHANGE
    await alice.communities.requestBackup({ communityId: created.communityId, diagramId: target.entry.diagramId, enabled: true }); await alice.communities.refresh(alice.identityId); await deliverChannel(alice, bob, 'community', created.communityId); await bob.communities.refresh(bob.identityId); // CHANGE
    const offers = await bob.communities.listBackups({ communityId: created.communityId }); assert.equal(offers.backups.length, 2); assert.equal(offers.backups.find(backup => backup.shareId === target.entry.shareId).automatic, true); assert.equal(offers.backups.find(backup => backup.shareId === target.entry.shareId).canDecide, false); // CHANGE // CHANGE
    await bob.communities.decideBackup({ communityId: created.communityId, shareId: target.entry.shareId, enabled: true }); await deliverChannel(bob, alice, 'community', created.communityId); await alice.daemon.poll(); // CHANGE
    const source = (await alice.daemon.listCanvases()).find(canvas => canvas.shareId === target.entry.shareId), copy = (await bob.daemon.listCanvases()).find(canvas => canvas.shareId === target.entry.shareId); assert.ok(copy); // CHANGE
    phase('backup-replica'); // NEW
    const inventories = createInventoryService({identities:alice.identities,library:alice.library,communities:alice.communities}), located = (await inventories.list()).gardens.find(row=>row.diagramId===target.entry.diagramId); // CHANGE
    const garden = {diagramId:located.diagramId,pageId:located.pageId,gardenId:located.gardenId}, empty = await inventories.read({garden}); // NEW
    await inventories.saveSeeds({garden,baseRevision:empty.revision,items:[],operationId:'backup-private-owner-account'}); // NEW: prepare accepted encrypted dependencies through the production owner service.
    await deliverJson(path.join(source.folderPath, '.trellis'), path.join(copy.folderPath, '.trellis')); await bob.daemon.poll(); // CHANGE
    const xml = await fs.readFile(copy.path, 'utf8'); assert.equal(inspectDiagram(xml).store.users.some(user => user.portableIdentityId === bob.identityId), false); // CHANGE
    const recipientId = (await bob.daemon.getTransportIdentity()).deviceId; assert.equal((await alice.daemon.libraryDescriptor(target.entry.shareId)).members.some(member => member.deviceId === recipientId), false); // CHANGE
    await assert.rejects(bob.communities.decideBackup({ communityId: created.communityId, shareId: target.entry.shareId, enabled: false }), /automatic/); // CHANGE
    await assert.rejects(alice.communities.requestBackup({ communityId: created.communityId, diagramId: target.entry.diagramId, enabled: false }), /automatic/); // CHANGE
    await deliverJson(path.join(source.folderPath, '.trellis'), path.join(copy.folderPath, '.trellis')); await bob.daemon.poll(); // CHANGE
    await bob.daemon.communities.publishExchangeEndpoint({ shareId: target.entry.shareId }); // CHANGE
    await deliverJson(path.join(copy.folderPath, '.trellis/garden-community/endpoints'), path.join(source.folderPath, '.trellis/garden-community/endpoints')); // CHANGE
    await alice.daemon.communities.refreshExchangeKeys({ shareId: target.entry.shareId }); // CHANGE
    assert.ok(alice.logs.some(row => row.endpoint === 'db/scan' && row.sub?.startsWith('.trellis/exchange-archive/')), 'A verified device-only backup must receive exact archive publication hints without a human project membership.'); // NEW
    await deliverJson(path.join(source.folderPath, '.trellis'), path.join(copy.folderPath, '.trellis')); await bob.daemon.poll(); // CHANGE
    phase('backup-keys'); // NEW
    clock = 60000; await bob.daemon.poll(); // CHANGE
    assert.equal((await projectRole(bob, target.entry.shareId)).deviceId, bobDeviceId, JSON.stringify(bob.daemon.listStatus().filter(row => row.shareId === target.entry.shareId).map(row => [row.state, row.reason, row.editingAvailability]))); // CHANGE
    const inherited = (await projectRole(bob, target.entry.shareId)); assert.ok(inherited.retiredMembers.some(member => member.deviceId === revoked.deviceId && member.identityRevocation?.identityId === alice.identityId)); assert.equal(inherited.requiredExtensions.deviceRevocation, 1); // NEW
    phase('takeover'); // NEW
    await bob.communities.detachGarden({ communityId: created.communityId, diagramId: target.entry.diagramId }); await bob.daemon.poll(); // CHANGE
    const fenced = await bob.daemon.libraryDescriptor(target.entry.shareId); // CHANGE
    assert.equal((await projectRole(bob, fenced.shareId)).candidates.some(candidate => candidate.deviceId === bobDeviceId), false); // CHANGE
    const unavailable = await bob.daemon.handoffCoordinators({ deadline: Date.now() + 1000 }); assert.equal(unavailable.complete, false); // CHANGE
    assert.equal(await fs.readFile(copy.path, 'utf8'), xml); // CHANGE
    const aliceDeviceId = (await alice.daemon.getTransportIdentity()).deviceId; resumedAt = performance.now(); connections[aliceDeviceId] = { connected: true }; connections[bobDeviceId] = { connected: true }; // CHANGE: after the synthetic silence, live nonce and readiness deadlines advance with elapsed time.
    await deliverChannel(bob, alice, 'community', created.communityId); // CHANGE
    const sourceReplicas = await alice.daemon.listCanvases(), backupReplicas = await bob.daemon.listCanvases(), shared = sourceReplicas.flatMap(source => { const backup = backupReplicas.find(row => row.shareId === source.shareId); return backup ? [{ source, backup }] : []; }); // NEW
    let refreshing = null, refreshError; // NEW: maintenance outlives individual transport observations, as it does in the running app.
    await waitForRuntime('automatic backup transport withdrawal', async () => { // CHANGE: retain the convergence deadline without awaiting unrelated project maintenance in each observation.
        if (refreshError) throw refreshError; // NEW
        if (!refreshing) refreshing = Promise.all([bob.daemon.poll(), alice.daemon.poll()]).catch(error => { refreshError = error; }).finally(() => { refreshing = null; }); // CHANGE
        const copies = shared.map(async pair => { // CHANGE: independent shares replicate concurrently, as they do on the live transport.
            const folderId = 'trellis-v6-' + pair.source.shareId; if (![alice, bob].every(owner => owner.configs.get(owner.identityId)().folders.some(folder => folder.id === folderId))) return; // CHANGE
            await deliverJson(path.join(pair.backup.folderPath, '.trellis'), path.join(pair.source.folderPath, '.trellis'), bobDeviceId); await deliverJson(path.join(pair.source.folderPath, '.trellis'), path.join(pair.backup.folderPath, '.trellis'), aliceDeviceId); // CHANGE
        }); // CHANGE
        copies.push(deliverChannel(alice, bob, 'community', created.communityId, aliceDeviceId).then(() => deliverChannel(bob, alice, 'community', created.communityId, bobDeviceId))); // CHANGE
        const copied = await Promise.allSettled(copies), error = copied.find(copy => copy.status === 'rejected'); // NEW
        if (error) throw error.reason; // NEW
        return !bob.configs.get(bob.identityId)().folders.some(folder => folder.id === 'trellis-v6-' + target.entry.shareId); // CHANGE: transport withdrawal, accepted successor and preserved bytes remain mandatory.
    }, 30000).catch(async error => { // NEW: failed convergence retains bounded observations from the actual transport and role owners.
        if (process.env.TRELLIS_COMMUNITY_RETAIN_FAILURE === '1') { alice.retain(); bob.retain(); } // NEW: diagnostic failures preserve only their isolated fixture profiles for independent inspection.
        console.log('WITHDRAWAL_STATE:', JSON.stringify({ alice: alice.daemon.listStatus(), bob: bob.daemon.listStatus(), aliceReplicas: (await alice.daemon.listCanvases()).map(row => ({ shareId: row.shareId, coordinatorDeviceId: row.coordinatorDeviceId, backupOnly: row.backupOnly, backupDeclined: row.backupDeclined, backupDetached: row.backupDetached, paused: row.paused })), bobReplicas: (await bob.daemon.listCanvases()).map(row => ({ shareId: row.shareId, coordinatorDeviceId: row.coordinatorDeviceId, backupOnly: row.backupOnly, backupDeclined: row.backupDeclined, backupDetached: row.backupDetached, paused: row.paused })), diagnostics: [...alice.logs.filter(row => row.coordination).slice(-5), ...bob.logs.filter(row => row.coordination).slice(-5)] })); // NEW
        throw error; // NEW
    }); // CHANGE
    await refreshing; if (refreshError) throw refreshError; await bob.daemon.poll(); // CHANGE: finish the in-flight observation before lifecycle cleanup.
    assert.equal((await projectRole(alice, target.entry.shareId)).deviceId, aliceDeviceId); // CHANGE
    assert.equal(bob.configs.get(bob.identityId)().folders.some(folder => folder.id === 'trellis-v6-' + target.entry.shareId), false, JSON.stringify({ status: bob.daemon.listStatus().filter(row => row.shareId === target.entry.shareId), registration: (await bob.daemon.listCanvases()).find(row => row.shareId === target.entry.shareId), configuration: bob.logs.slice(-12) })); // CHANGE: preserve the actual withdrawal boundary when transport cleanup fails.
    await bob.daemon.setPaused({ shareId: target.entry.shareId, paused: false }); await bob.daemon.poll(); // NEW: a late reconfiguration cannot reattach the declined backup.
    assert.equal(bob.configs.get(bob.identityId)().folders.some(folder => folder.id === 'trellis-v6-' + target.entry.shareId), false); // NEW // CHANGE
    assert.equal(await fs.readFile(copy.path, 'utf8'), xml); // CHANGE

}); // CHANGE
test('device approval rechecks invitation expiry after the reply was created', async t => { // NEW
    let at = Date.now(); const owner = await fixture(t, 'Alice', [], { now: () => at }), peer = await fixture(t, 'Bob'), garden = await owner.garden(); // NEW
    await assert.rejects(shareWith(owner, peer, garden, false, () => { at += 15 * 86400000; }), { code: 'ENOENT' }); assert.equal((await peer.daemon.listCanvases())[0].pending, true); // CHANGE: no approved membership or materialized garden is delivered to the recipient.
    const listing = await owner.daemon.listRequests('fixture', { shareId: garden.entry.shareId }); assert.equal(listing.requests[0].status, 'rejected'); assert.match(listing.requests[0].reason, /expired/); // NEW
    assert.equal((await owner.daemon.libraryDescriptor(garden.entry.shareId)).membershipVersion, 1); // NEW
}); // NEW
test('transport configuration failure after membership publication remains pending and finishes without duplicate approval', async t => { // NEW
    let offline = false; const owner = await fixture(t, 'Alice', [], { onRequest: ({ endpoint, args }) => { if (offline && endpoint === 'config' && args.method === 'PUT') throw Error('Transport configuration offline'); } }), peer = await fixture(t, 'Bob'), garden = await owner.garden(); // NEW
    const approved = await shareWith(owner, peer, garden, false, () => { offline = true; }); assert.equal(approved.status, 'pending'); // NEW
    assert.equal((await owner.daemon.libraryDescriptor(garden.entry.shareId)).membershipVersion, 2); // NEW
    assert.equal((await owner.daemon.listRequests('fixture', { shareId: garden.entry.shareId, requestId: approved.requestId })).requests[0].status, 'pending'); // NEW
    offline = false; await owner.daemon.poll(); const complete = await owner.daemon.listRequests('fixture', { shareId: garden.entry.shareId, requestId: approved.requestId }); // NEW
    assert.equal(complete.requests[0].status, 'applied'); assert.equal((await owner.daemon.libraryDescriptor(garden.entry.shareId)).membershipVersion, 2); // NEW
}); // NEW
test('Quit skips a single-computer garden but still reports an offline shared garden in the same library', async t => {
    const options = { capabilities: { handoff: true, backup: true } };
    const owner = await fixture(t, 'Alice', [], options);
    const local = await owner.garden('Only on this computer');
    assert.deepEqual(await owner.daemon.handoffCoordinators(), { complete: true });

    const visitor = await fixture(t, 'Bob', [], options);
    const shared = await owner.garden('Shared garden');
    await shareWith(owner, visitor, shared);
    const result = await owner.daemon.handoffCoordinators();
    assert.equal(result.complete, false);
    assert.deepEqual(result.projects.map(project => project.shareId), [shared.entry.shareId]);
    assert.equal((await owner.daemon.libraryDescriptor(local.entry.shareId)).members.length, 1);
});

test('an offline follower verifies the handoff before applying a successor-signed membership update', async t => { // NEW
    const capabilities = { peerProposals: true, handoff: true, takeover: true }, connections = {}, options = { capabilities, connections: () => connections }; // NEW
    const owner = await fixture(t, 'Alice', [], options), successor = await fixture(t, 'Bob', [], options), follower = await fixture(t, 'Carol', [], options), garden = await owner.garden(); // NEW
    const approved = await shareWith(owner, successor, garden, true); await shareWith(owner, follower, garden); // NEW
    for (const f of [owner, successor, follower]) connections[(await f.daemon.getTransportIdentity()).deviceId] = { connected: true }; // NEW
    const a = (await owner.daemon.listCanvases())[0], b = (await successor.daemon.listCanvases())[0], c = (await follower.daemon.listCanvases())[0]; // NEW
    let finished = false; const handoff = owner.daemon.handoffCoordinators({ deadline: Date.now() + 10000 }); handoff.finally(() => { finished = true; }).catch(() => {}); // NEW
    const deadline = performance.now() + 12000, ownerId = (await owner.daemon.getTransportIdentity()).deviceId, receivingId = (await successor.daemon.getTransportIdentity()).deviceId; let refreshing = null, refreshError; // CHANGE
    while (!finished && performance.now() < deadline) { // NEW
        if (refreshError) throw refreshError; if (!refreshing) refreshing = Promise.all([owner.daemon.poll(), successor.daemon.poll()]).catch(error => { refreshError = error; }).finally(() => { refreshing = null; }); // CHANGE
        await deliverJson(path.join(a.folderPath, '.trellis'), path.join(b.folderPath, '.trellis'), ownerId); // CHANGE
        await deliverJson(path.join(b.folderPath, '.trellis'), path.join(a.folderPath, '.trellis'), receivingId); await new Promise(resolve => setTimeout(resolve, 25)); // CHANGE
    } await refreshing; if (refreshError) throw refreshError; // CHANGE
    const result = await handoff; assert.equal(result.complete, true, JSON.stringify({ result, owner: owner.daemon.listStatus().map(row => [row.state, row.reason, row.editingAvailability]), successor: successor.daemon.listStatus().map(row => [row.state, row.reason, row.editingAvailability]) })); const successorId = (await successor.daemon.getTransportIdentity()).deviceId; // NEW
    assert.notEqual((await follower.daemon.libraryDescriptor(garden.entry.shareId)).coordinatorDeviceId, successorId); // NEW
    successor.daemon.setContext('successor-admin', { diagramPath: approved.path, diagramId: garden.entry.diagramId, userId: approved.userId }); // NEW
    const removal = await successor.daemon.requestMembership('successor-admin', { shareId: garden.entry.shareId, operation: 'remove', targetDeviceId: (await owner.daemon.getTransportIdentity()).deviceId }); assert.equal(removal.status, 'applied'); // NEW
    await deliverJson(path.join(b.folderPath, '.trellis'), path.join(c.folderPath, '.trellis')); await follower.daemon.poll(); // NEW
    const descriptor = await follower.daemon.libraryDescriptor(garden.entry.shareId); assert.equal(descriptor.coordinatorDeviceId, successorId); assert.equal(descriptor.membershipVersion, 4); assert.equal(descriptor.members.length, 2); // NEW
}); // NEW

test('remote garden administrators submit backup approval through accepted streams and detachment retires the replica', async t => { // CHANGE
    const capabilities = { peerProposals: true, communities: true, handoff: true, takeover: true, backup: true }, alice = await fixture(t, 'Alice', [], { capabilities }), bob = await fixture(t, 'Bob', [], { capabilities }); // CHANGE
    const garden = await alice.garden('Remote backup'), other = await alice.garden('Directory anchor'), created = await alice.communities.create({ homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, diagramId: garden.entry.diagramId, name: 'Remote approvals' }); // CHANGE
    await alice.communities.addGarden({ communityId: created.communityId, diagramId: other.entry.diagramId }); // CHANGE
    await shareWith(alice, bob, garden, true); await alice.communities.refresh(alice.identityId); await deliver(alice, bob, garden); await bob.communities.refresh(bob.identityId); // CHANGE
    await deliverChannel(alice, bob, 'community', created.communityId); // CHANGE
    let complete = false; const pending = bob.communities.requestBackup({ communityId: created.communityId, diagramId: garden.entry.diagramId, enabled: true }); pending.finally(() => { complete = true; }).catch(() => {}); // CHANGE
    const a = (await alice.daemon.listCanvases()).find(canvas => canvas.shareId === garden.entry.shareId), b = (await bob.daemon.listCanvases()).find(canvas => canvas.shareId === garden.entry.shareId), deadline = performance.now() + 10000; // CHANGE
    while (!complete && performance.now() < deadline) { // CHANGE
        const submissions = path.join('.trellis', 'collaboration-v6', 'submissions'); // CHANGE
        for (const lane of ['streams', 'heads']) await deliverJson(path.join(b.folderPath, submissions, lane), path.join(a.folderPath, submissions, lane)); // CHANGE
        await alice.daemon.poll(); await deliverJson(path.join(a.folderPath, '.trellis'), path.join(b.folderPath, '.trellis')); await new Promise(resolve => setTimeout(resolve, 25)); // CHANGE
    } // CHANGE
    assert.ok(complete, 'Remote backup approval did not reach durable acceptance.'); assert.equal((await pending).status, 'awaiting-consent'); // CHANGE
    await alice.communities.refresh(alice.identityId); // CHANGE
    const entry = await registration(alice, created.communityId), proof = await alice.daemon.communities.current({ entry, operation: 'proof', selection: { shareId: garden.entry.shareId, diagramId: garden.entry.diagramId } }); // CHANGE
    const acceptedEvidence = (await alice.daemon.communities.readProof(entry, proof)).require('evidence', garden.entry.shareId); // CHANGE
    assert.equal(acceptedEvidence.payload.backupApproval.payload.automatic, true); assert.equal(acceptedEvidence.payload.backupApproval.payload.deviceId, (await alice.daemon.getTransportIdentity()).deviceId); // CHANGE: membership retains the originating coordinator's automatic endorsement. // CHANGE
    assert.equal((await alice.communities.listBackups({ communityId: created.communityId })).backups.length, 2); // CHANGE: every admitted project is backed up. // CHANGE
    await alice.communities.decideBackup({ communityId: created.communityId, shareId: garden.entry.shareId, enabled: true }); await alice.daemon.poll(); // CHANGE
    await alice.communities.detachGarden({ communityId: created.communityId, diagramId: garden.entry.diagramId }); await alice.daemon.poll(); // CHANGE
    assert.equal((await alice.communities.listBackups({ communityId: created.communityId })).backups.some(backup => backup.shareId === garden.entry.shareId), false); // CHANGE // CHANGE
    const info = await alice.daemon.communities.garden({ shareId: garden.entry.shareId, identityId: alice.identityId }); assert.equal(info.proof.payload.backupApproval, undefined); // CHANGE
}); // CHANGE

/** A fresh format head may precede its receipt paths without changing the admission identity. */ // NEW
test('admission resumes the original durable intent after a missing proof dependency', async t => { // NEW
    const f = await fixture(t), first = await f.garden('Entry'), second = await f.garden('Admitted'), created = await f.communities.create({ diagramId: first.entry.diagramId, name: 'Pending evidence', homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' } }); // NEW
    const command = f.daemon.communities.command; let interrupted = true; // NEW
    t.mock.method(f.daemon.communities, 'command', async input => { if (interrupted && input.kind === 'bind') { interrupted = false; throw Object.assign(new Error('Receipt path is arriving.'), { code: 'PROOF_PENDING' }); } return command(input); }); // NEW
    assert.equal((await f.communities.addGarden({ communityId: created.communityId, diagramId: second.entry.diagramId })).status, 'waiting'); // NEW
    const pending = path.join(f.identities.identityRoot(f.identityId), 'community-local/pending-operations', f.identities.session().deviceId), names = await fs.readdir(pending); assert.equal(names.length, 1); // NEW
    const original = JSON.parse(await fs.readFile(path.join(pending, names[0]), 'utf8')).payload.operation; // NEW
    await f.communities.refresh(f.identityId); assert.deepEqual(await fs.readdir(pending), []); // NEW
    const entry = await registration(f, created.communityId), receipt = await f.daemon.communities.current({ entry, operation: 'receipt', id: original.id }); // NEW
    assert.equal(receipt.record.payload.id, original.id); assert.equal((await f.communities.list()).communities[0].gardens.filter(row => row.diagramId === second.entry.diagramId).length, 1); // NEW
}); // NEW

test('Exchange source authorization requests a fresh summary when its accepted position changes', async t => { // NEW
    const f = await fixture(t), garden = await f.garden(), created = await f.communities.create({ diagramId: garden.entry.diagramId, name: 'Fresh summary', homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' } }), current = f.daemon.communities.current; let attempts = 0; // NEW
    t.mock.method(f.daemon.communities, 'current', input => { if (input.operation === 'authorizedProof' && ++attempts === 1) return { status: 'invalid', code: 'PROOF_POSITION_CHANGED' }; return current(input); }); // NEW
    const result = await f.communities.exchangeDirectory({ communityId: created.communityId, diagramIds: [garden.entry.diagramId], includeSources: true }); // NEW
    assert.equal(attempts, 2); assert.equal(result.gardens[0].anchor.diagramId, garden.entry.diagramId); assert.ok(result.authorization); // NEW
}); // NEW

test('inventory approval retries preserve the original authorization when only proof freshness changes', async t => { // NEW
    const f = await fixture(t), project = await f.garden(), inventories = createInventoryService({ identities: f.identities, library: f.library, communities: { retainForProject() { throw new Error('An accepted approval must not retain a new authorization.'); } } }), garden = (await inventories.list()).gardens.find(row => row.diagramId === project.entry.diagramId); // NEW
    const command = { kind: 'approve', agreementId: 'accepted-approval', termsDigest: 'a'.repeat(64), commitments: [] }, original = { ...command, garden, actorIdentityId: f.identityId, communityProof: { kind: 'record', hash: 'b'.repeat(64) }, authorization: { mode: 'live-trusted', nonce: 'original' } }; // NEW
    t.mock.method(f.daemon, 'inventoryAction', async () => ({ state: 'accepted', command: original })); // NEW
    const retry = { garden, operationId: 'same-approved-operation', command: { ...command, communityProof: { kind: 'record', hash: 'c'.repeat(64) }, authorization: { mode: 'independently-verified' } } }; // NEW
    assert.equal((await inventories.exchangeCommand(retry)).state, 'accepted'); // NEW
    await assert.rejects(inventories.exchangeCommand({ ...retry, command: { ...retry.command, termsDigest: 'd'.repeat(64) } }), /reused/); // NEW
}); // NEW
