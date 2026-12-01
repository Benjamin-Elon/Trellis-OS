/** Real whole-project replicas are authorized coordinators; no fixture copies files between them. */ // CHANGE
import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import os from 'node:os'; // CHANGE
import path from 'node:path'; // CHANGE
import { fileURLToPath } from 'node:url'; // CHANGE
import { canonical, digest } from '../src/main/trellis-share-protocol.js'; // CHANGE
import { createSyncthingService, writeAtomic, writeImmutable } from '../src/main/trellis-syncthing-service.js'; // CHANGE
import { createCollaborationStore } from '../src/main/trellis-collaboration-store.js'; // CHANGE
import { createCommunityTransport } from '../src/main/trellis-community-transport.js'; // CHANGE
import { createExchangeVault } from '../src/main/trellis-exchange-vault.js'; // CHANGE
import { createExchangeArchive } from '../src/main/trellis-exchange-archive.js'; // CHANGE
import { createCoordinatorController } from '../src/main/trellis-coordinator-controller.js'; // CHANGE
import { cleanupRuntimeServices, runtimeOperation, waitForRuntime } from './helpers/runtime-lifecycle.mjs'; // CHANGE
test('native replica restarts, decrypts archived keys and adopts an acknowledged exact-position handoff', { skip: process.env.TRELLIS_SYNCTHING_RUNTIME_TEST !== '1', timeout: 240000 }, async t => { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-vault-runtime-')), project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), addresses = new Map(), peers = []; // CHANGE
    t.after(async () => { for (const peer of peers) peer.controller?.cancel(); await Promise.all(peers.map(peer => peer.store?.flush())); await cleanupRuntimeServices(peers.map(peer => peer.daemon), root); }); // CHANGE
    for (const name of ['owner', 'successor']) { // CHANGE
        const profile = path.join(root, name, 'profile'); let apiBase; // CHANGE
        const daemon = createSyncthingService({ profilePath: profile, userDataPath: profile, documentsPath: path.join(root, name, 'documents'), fetch: (url, options) => { apiBase = new URL(url).origin; return fetch(url, options); }, binaryRoot: path.join(project, 'vendor', 'syncthing'), setStartup: async () => {}, onListening: ({ deviceId, port }) => addresses.set(deviceId, ['tcp://127.0.0.1:' + port]), deviceAddresses: id => addresses.get(id) || ['dynamic'] }); // CHANGE
        const peer = { name, daemon, profile, directory: path.join(root, name, 'replica') }; peers.push(peer); // CHANGE
        try { await runtimeOperation('start vault ' + name, () => daemon.start()); } // CHANGE
        catch (error) { t.diagnostic('VAULT_START_STATE: ' + JSON.stringify({ name, state: daemon.backgroundStatus(), apiBase, knownDevices: addresses.size })); throw error; } // CHANGE: retain the original bound and expose public readiness state after failure.
        peer.deviceId = (await daemon.getTransportIdentity()).deviceId; peer.keys = JSON.parse(await fs.readFile(path.join(profile, 'signing-key.json'), 'utf8')); // CHANGE
        peer.api = async endpoint => { const key = await fs.readFile(path.join(profile, 'api-key'), 'utf8'); return fetch(apiBase + '/rest/' + endpoint, { headers: { 'X-API-Key': key } }).then(response => response.json()); }; // CHANGE
        peer.scan = async (filenames = []) => { const key = await fs.readFile(path.join(profile, 'api-key'), 'utf8'); for (const filename of filenames.length ? filenames : [null]) { const suffix = filename ? '&sub=' + encodeURIComponent(path.relative(peer.directory, filename).replaceAll('\\', '/')) : ''; const response = await fetch(apiBase + '/rest/db/scan?folder=trellis-exchange-native-vault' + suffix, { method: 'POST', headers: { 'X-API-Key': key } }); assert.equal(response.ok, true); } }; // CHANGE
    } // CHANGE
    const [a, b] = peers, users = { usersEnabled: true, users: [{ id: 'owner', admin: true }, { id: 'successor', admin: true }] }, attr = value => canonical(value).replaceAll('"', '&quot;'); // CHANGE
    for (const peer of peers) { // CHANGE
        peer.canvas = { protocolVersion: 6, shareId: 'native-vault', diagramId: 'diagram', folderPath: peer.directory, diagramPath: path.join(peer.directory, 'Garden.drawio'), filename: 'Garden.drawio', coordinatorDeviceId: a.deviceId, coordinatorPublicKey: a.keys.publicKey, membershipVersion: 1, members: peers.map(row => ({ deviceId: row.deviceId, userId: row.name, publicKey: row.keys.publicKey })) }; // CHANGE
        peer.transport = createCommunityTransport({ profile: path.join(root, peer.name, 'crypto'), userDataPath: root, initialize: async () => {}, deviceId: () => peer.deviceId, keys: () => peer.keys, known: () => peer.canvas, collaborationStore: () => peer.store, online: () => true, writeAtomic, writeImmutable }); // CHANGE
        peer.vault = createExchangeVault({ canvas: peer.canvas, transport: peer.transport, writeImmutable }); // CHANGE
        peer.createStore = () => createCollaborationStore({ canvas: peer.canvas, profile: path.join(root, peer.name, 'accepted-private'), deviceId: peer.deviceId, keys: peer.keys, writeAtomic, writeImmutable, beforeCoordinatorReady: state => peer.vault.assertReady(state), beforeAccept: proposal => { if (peer.controller?.status().draining && proposal.exchangeRecord?.type !== 'vault') throw Object.assign(new Error('Waiting for acknowledged handoff'), { code: 'COORDINATOR_HANDOFF_PENDING' }); } }); peer.store = peer.createStore(); // CHANGE
        peer.archive = createExchangeArchive({ directory: path.join(peer.directory, '.trellis', 'exchange-archive'), writeImmutable }); // CHANGE
        await peer.daemon.configureMetadataChannel({ kind: 'exchange', id: 'native-vault', directory: peer.directory, devices: peers.map(row => row.deviceId) }); // CHANGE
    } // CHANGE
    await a.store.initialize('<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + attr(users) + '"><mxCell parent="0"/></object><object id="garden" garden_module="1" trellis_owner_user_id="owner"><mxCell parent="1" vertex="1"/></object></root></mxGraphModel>'); // CHANGE
    const endpointA = await a.transport.endpoint(), endpointB = await b.transport.endpoint(); // CHANGE
    async function keys(id, endpoints) { const hash = digest(id); return a.store.commitExchange(id, hash, state => a.vault.prepare(state, endpoints, hash)); } // CHANGE
    const first = await keys('native-initial-key', [endpointA, endpointB]), oldRing = await b.vault.load(first.state); // CHANGE
    async function archivedOutcome(peer, id) { // CHANGE
        const requestHash = digest(id); return peer.store.commitExchange(id, requestHash, async state => { const head = { id, type: 'source-outcome', garden: { diagramId: 'diagram', gardenId: 'garden' }, revision: 1, requestHash, previousDigest: digest(canonical(null)), preparedPosition: { epoch: state.epoch, sequence: state.sequence, hash: state.headHash }, ...await peer.vault.sealHead({ state: 'rejected', operationId: id }, id, await peer.vault.load(state)) }; const address = await peer.archive.storeHead(head), change = await peer.archive.prepare(state.exchangeArchiveRoot || null, id, address); return { ...head, archiveChange: { ...change, archived: true } }; }); // CHANGE
    } // CHANGE
    await archivedOutcome(a, 'native-archived-outcome'); await keys('native-rotate-key', [endpointA]); const rewrapped = await keys('native-successor-key', [endpointA, endpointB]); // CHANGE
    const future = await a.vault.sealHead({ private: 'future' }, 'future', await a.vault.load(rewrapped.state)); await assert.rejects(b.vault.openAcceptedHead({ id: 'future', ...future }, digest(canonical({ id: 'future', ...future })), oldRing)); // CHANGE
    await a.scan(); await waitForRuntime('native bounded vault replication', async () => (await b.store.snapshot()).headHash === (await a.store.snapshot()).headHash, 90000); // CHANGE
    b.store = b.createStore(); const recovered = await b.store.snapshot(), ring = await b.vault.load(recovered); assert.equal(Object.keys(ring.keys).length, 1); // CHANGE
    const selected = await b.archive.lookup(recovered.exchangeArchiveRoot, 'native-archived-outcome'), head = await b.archive.readHead(selected.value); assert.deepEqual(await b.vault.openAcceptedHead(head, selected.value, ring), { state: 'rejected', operationId: 'native-archived-outcome' }); // CHANGE
    for (const peer of peers) peer.controller = createCoordinatorController({ canvas: peer.canvas, deviceId: peer.deviceId, keys: peer.keys, store: peer.store, writeAtomic, writeImmutable, onPublish: peer.scan }); // CHANGE
    const pending = await a.controller.requestHandoff(new Set([b.deviceId]), b.deviceId); assert.equal(pending.complete, false); assert.equal(pending.pending, true); // CHANGE
    await assert.rejects(archivedOutcome(a, 'blocked-during-drain'), { code: 'COORDINATOR_HANDOFF_PENDING' }); // CHANGE
    let diagnostic; try { await waitForRuntime('native vault exact-revision successor acknowledgement', async () => { // CHANGE
        await Promise.all(peers.map(async peer => { await peer.controller.tick(new Set(peers.map(row => row.deviceId))); })); // CHANGE
        const observed = await Promise.all(peers.map(async peer => ({ name: peer.name, coordinator: peer.canvas.coordinatorDeviceId === b.deviceId ? 'successor' : 'owner', status: peer.controller.status(), position: await peer.store.coordinationPosition().then(({ epoch, sequence, hash, checkpointId }) => ({ epoch, sequence, hash, checkpointId })) }))), next = canonical(observed); // CHANGE
        if (diagnostic !== next) { diagnostic = next; console.log('NATIVE_VAULT_HANDOFF:', next); } return peers.every(peer => peer.canvas.coordinatorDeviceId === b.deviceId); // CHANGE
    }, 90000); } catch (error) { console.log('NATIVE_VAULT_ERRORS:', JSON.stringify(await Promise.all(peers.map(async peer => ({ name: peer.name, errors: await peer.api('folder/errors?folder=trellis-exchange-native-vault'), need: await peer.api('db/need?folder=trellis-exchange-native-vault') }))))); throw error; } // CHANGE
    assert.equal((await a.controller.requestHandoff(new Set([b.deviceId]))).complete, true); // CHANGE
    await archivedOutcome(b, 'native-successor-outcome'); await b.scan(); await waitForRuntime('native successor accepted outcome delivery', async () => (await a.store.snapshot()).headHash === (await b.store.snapshot()).headHash, 60000); // CHANGE
    const final = await b.store.snapshot(), old = await b.archive.lookup(final.exchangeArchiveRoot, 'native-archived-outcome'); assert.deepEqual(await b.vault.openAcceptedHead(await b.archive.readHead(old.value), old.value, await b.vault.load(final)), { state: 'rejected', operationId: 'native-archived-outcome' }); // CHANGE
    t.diagnostic('Authorized whole-project replicas; accepted outcome fixtures bypass member proposal UI. Native bytes, restart, key rotation, draining and signed successor adoption are exercised.'); // CHANGE
}); // CHANGE
