import { fullImage } from './helpers/project-images.cjs'; // NEW: new project fixtures require a cover.
import { testHomeCity, testLicense } from './helpers/home-city.mjs'; // CHANGE
// NEW: Real daemon identity pairing, catalog transfer, and selective diagram download.
import test from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto'; // NEW
import { fileURLToPath } from 'node:url';
import { createSyncthingService } from '../src/main/trellis-syncthing-service.js';
import { createIdentityService } from '../src/main/trellis-identity-service.js';
import { createGardenLibraryService } from '../src/main/trellis-garden-library-service.js';
import '../drawio/src/main/webapp/js/trellis-field-protocol.js'; // NEW
import { loopbackPeer, cleanupRuntimeServices, waitForRuntime } from './helpers/runtime-lifecycle.mjs'; // CHANGE
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
test('real paired desktops download a garden and resume an interrupted signed field package', { skip: process.env.TRELLIS_SYNCTHING_RUNTIME_TEST !== '1', timeout: 240000 }, async t => { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-identity-runtime-')), addresses = new Map(), all = [];
    async function client(name) {
        const base = path.join(root, name), services = new Map();
        const receivers = new Map();
        const transportFactory = async (identityId, profileRoot) => {
            if (!services.has(identityId)) {
                const service = createSyncthingService({
                    spawn(executable, argv, options) {
                        const owned = spawn(executable, argv, options);
                        if (argv[0] === 'serve') receivers.set(identityId, owned);
                        return owned;
                    },
                    userDataPath: profileRoot, profilePath: path.join(profileRoot, 'transport'), documentsPath: base, canvasesRoot: path.join(base, 'gardens', identityId), binaryRoot: path.join(project, 'vendor/syncthing'), setStartup: async () => {}, onLifecycle: entry => t.diagnostic('DAEMON_LIFECYCLE: ' + JSON.stringify(entry)), ...loopbackPeer(addresses), fetch: async (url, input) => { // CHANGE
                    if (input.method === 'PUT' && new URL(url).pathname === '/rest/config') { // NEW
                        const config = JSON.parse(input.body); Object.assign(config.options, { maxSendKbps: 128, maxRecvKbps: 128, limitBandwidthInLan: true }); input = { ...input, body: JSON.stringify(config) }; // NEW: keep a large loopback transfer observable before its atomic rename.
                    } // NEW
                    return fetch(url, input); // NEW: exercise the actual bundled daemon and authenticated REST boundary.
                } }); // CHANGE
                services.set(identityId, service); all.push(service);
            }
            return services.get(identityId);
        };
        const identities = createIdentityService({ listCities: async () => [testHomeCity], root: path.join(base, 'identities'), transportFactory, protectPending: text => text, unprotectPending: text => text, adoptTransport: async (oldId, newId, target) => { await services.get(oldId).stop(); services.delete(oldId); await fs.rename(path.join(base, 'identities', oldId, 'transport'), path.join(target, 'transport')); } }); // CHANGE: identities require a catalog home city.
        const library = createGardenLibraryService({ identities, legacyService: () => transportFactory('legacy', path.join(base, 'legacy')) });
        return { identities, library, receivers };
    }
    t.after(() => cleanupRuntimeServices(all, root)); // CHANGE
    const a = await client('a'), b = await client('b');
    const made = await a.identities.create({ license: testLicense, homeCityId: testHomeCity.cityId, username: 'Alice', password: 'runtime-password' }); // CHANGE: identities require a catalog home city.
    const garden = await a.library.create({ fullImage, name: 'Runtime garden' });
    const request = (await b.identities.createPairRequest()).request;
    const setup = (await a.identities.approvePairRequest({ request })).setup;
    await b.identities.importSetup({ setup, password: 'runtime-password' });
    await b.identities.unlock({ identityId: made.session.identityId, password: 'runtime-password' });
    async function until(condition, label = 'Peer transfer') { const deadline = Date.now() + 60000; while (Date.now() < deadline) { if (await condition()) return; await new Promise(resolve => setTimeout(resolve, 500)); } throw new Error(label + ' timed out.'); } // CHANGE: report which transfer stage failed.
    await until(async () => (await b.library.list()).gardens.length === 1);
    assert.equal((await b.library.list()).gardens[0].available, false);
    await b.library.download({ diagramId: garden.entry.diagramId });
    await until(async () => { await a.library.processDownloads(made.session.identityId); return (await b.library.list()).gardens[0].available; });
    const downloaded = (await b.library.list()).gardens[0];
    assert.match(await fs.readFile(downloaded.path, 'utf8'), /mxGraphModel/);
    const identityId = made.session.identityId, workerId = crypto.randomUUID(), taskId = crypto.randomUUID(); // NEW
    const work = globalThis.TrellisFieldProtocol.validateWork({ schema: 1, kind: 'field-work', diagramId: garden.entry.diagramId, workerId, packageId: crypto.randomUUID(), exportedAt: Date.now(), gardens: [], acknowledgments: [], tasks: [{ id: taskId, title: 'Transfer fixture', instructions: crypto.randomBytes(3 * 1024 * 1024).toString('base64'), progress: { state: 'TODO', completedDay: null }, annotation: '', versions: {}, locations: [] }] }); // NEW: incompressible test data exercises multiple native transfer blocks without real diagram information.
    const signed = await a.identities.signAction('field-work', { work }), bytes = Buffer.from(JSON.stringify(signed)); // NEW
    const relative = path.join('field', garden.entry.diagramId, workerId, 'work'), source = path.join(a.identities.metadataRoot(identityId), relative), receiver = path.join(b.identities.metadataRoot(identityId), relative), filename = signed.payload.id + '.json'; // NEW
    await fs.mkdir(source, { recursive: true }); await fs.writeFile(path.join(source, filename), bytes, { flag: 'wx' }); // NEW
    // Syncthing preallocates the temporary file. Its size cannot tell us whether
    // the receiver has any useful blocks to resume. Count actual signed bytes.
    function receivedBytes(content) {
        const block = 128 * 1024;
        let received = 0;
        for (let start = 0; start < bytes.length; start += block) {
            const chunk = bytes.subarray(start, start + block);
            if (content.subarray(start, start + block).equals(chunk)) received += chunk.length;
        }
        return received;
    }
    let partial, downloadedBytes;
    await until(async () => { // NEW
        for (const name of await fs.readdir(receiver).catch(error => { if (error.code === 'ENOENT') return []; throw error; })) { // NEW
            if (!(name.startsWith('.syncthing.') || name.startsWith('~syncthing~')) || !name.endsWith('.tmp')) continue; // CHANGE: the real Windows engine uses a different temporary-file prefix.
            const candidate = path.join(receiver, name);
            downloadedBytes = receivedBytes(await fs.readFile(candidate));
            if (downloadedBytes >= bytes.length / 2 && downloadedBytes < bytes.length) {
                partial = candidate;
                return true;
            } // NEW
        } // NEW
        return false; // NEW
    }, 'Partial field-package download'); // CHANGE
    await assert.rejects(fs.stat(path.join(receiver, filename)), { code: 'ENOENT' }); // NEW
    assert.deepEqual(await b.library.verifiedRecords(identityId, receiver), [], 'An incomplete transfer must not enter the signed package inbox.'); // NEW
    // Interrupt only the receiver, immediately. A zero deadline for the entire
    // service also prevents unrelated durable journals from draining safely.
    const transport = await b.identities.transport(identityId), receiverProcess = b.receivers.get(identityId);
    assert.ok(receiverProcess && receiverProcess.exitCode == null && receiverProcess.signalCode == null);
    const closed = once(receiverProcess, 'close', { signal: t.signal });
    assert.equal(receiverProcess.kill(), true);
    const [result] = await Promise.all([transport.stop(), closed]);
    assert.equal(result.ok, true);
    assert.equal(receiverProcess.killed, true);
    assert.ok(receiverProcess.signalCode || receiverProcess.exitCode !== 0, 'the receiver was forcibly interrupted');
    const preservedBytes = receivedBytes(await fs.readFile(partial));
    assert.ok(preservedBytes >= downloadedBytes && preservedBytes < bytes.length);
    t.diagnostic('Interrupted field transfer ' + JSON.stringify({ downloadedBytes, preservedBytes, total: bytes.length })); // NEW
    await transport.start(); // NEW
    await until(async () => { try { return (await fs.stat(path.join(receiver, filename))).isFile(); } catch (error) { if (error.code === 'ENOENT') return false; throw error; } }, 'Resumed field-package download'); // CHANGE
    const received = await fs.readFile(path.join(receiver, filename)); assert.equal(crypto.createHash('sha256').update(received).digest('hex'), crypto.createHash('sha256').update(bytes).digest('hex')); // NEW
    const verified = await b.library.verifiedRecords(identityId, receiver); assert.equal(verified.length, 1); assert.equal(verified[0].payload.work.packageId, work.packageId); assert.deepEqual(verified[0].payload.work.acknowledgments, []); // NEW: complete delivery is still not a desktop acknowledgment.
    t.diagnostic('Interrupted signed field package resumed: ' + bytes.length + ' bytes, preserved temporary file, matching SHA-256 and signature, no acknowledgment.'); // NEW
    const peerPath = (await b.library.list()).gardens[0].path; // NEW
    await a.library.trash({ diagramId: garden.entry.diagramId, confirm: true }); // NEW
    await until(async () => { // CHANGE: listing reflects signed state; lifecycle processing performs filesystem retirement.
        await b.library.processLifecycle(identityId); // CHANGE
        if ((await b.library.list()).gardens.length !== 0) return false; // CHANGE
        try { await fs.access(peerPath); return false; } catch (error) { if (error.code === 'ENOENT') return true; throw error; } // CHANGE
    }, 'Paired project Trash and filesystem retirement'); // CHANGE
    await assert.rejects(fs.access(peerPath), { code: 'ENOENT' }); const retained = (await b.library.listTrash()).gardens[0]; // CHANGE
    await b.library.restore({ diagramId: garden.entry.diagramId, trashId: retained.trashId }); // NEW
    await until(async () => { await a.library.processLifecycle(identityId); return (await a.library.list()).gardens[0]?.available === true; }, 'Paired restoration'); // CHANGE
    assert.equal((await b.library.list()).gardens[0].available, true); // NEW
    await a.library.trash({ diagramId: garden.entry.diagramId, confirm: true }); let second; // CHANGE
    await waitForRuntime('Second paired Trash and filesystem retirement', async () => { // CHANGE: a signed record can precede Windows releasing the detached folder.
        second = (await a.library.listTrash()).gardens.find(entry => entry.diagramId === garden.entry.diagramId); // CHANGE: listing reapplies this same durable lifecycle operation; it does not publish another Trash command.
        if (!second) return false; if (second.reason) throw new Error(second.reason); // CHANGE: retain the precise application failure if convergence never completes.
        try { await fs.access(garden.path); return false; } catch (error) { if (error.code === 'ENOENT') return true; throw error; } // CHANGE: require physical retirement before testing permanent deletion.
    }); // CHANGE: reuse the existing 60-second convergence bound without extending the test deadline or bypassing the purge guard.
    await a.library.purge({ diagramId: garden.entry.diagramId, trashId: second.trashId, confirm: true }); // NEW
    await until(async () => { await b.library.processLifecycle(identityId); return (await b.library.lifecycle(identityId, garden.entry.diagramId)).state === 'purged'; }, 'Paired permanent deletion'); // NEW
    assert.equal((await b.library.list()).gardens.length, 0); assert.equal((await b.library.listTrash()).gardens.length, 0); // NEW
    t.diagnostic('Native paired lifecycle: Trash, Restore, permanent deletion, retained catalog identity, and no resurrection.'); // NEW
    const revocationGarden = await a.library.create({ fullImage, name: 'Native device revocation' }); // NEW
    await until(async () => (await b.library.list()).gardens.some(entry => entry.diagramId === revocationGarden.entry.diagramId), 'Revocation garden catalog'); // NEW
    await b.library.download({ diagramId: revocationGarden.entry.diagramId }); // NEW
    await until(async () => { await a.library.processDownloads(identityId); return (await b.library.list()).gardens.find(entry => entry.diagramId === revocationGarden.entry.diagramId)?.available; }, 'Revocation garden download'); // NEW
    const origin = await a.identities.transport(identityId), revokedDevice = request.payload.device.syncthingId; // NEW
    assert.ok((await origin.libraryDescriptor(revocationGarden.entry.shareId)).members.some(member => member.deviceId === revokedDevice)); // NEW
    await a.identities.removeDevice({ deviceId: request.payload.device.id }); // NEW
    await until(async () => { const result = await a.library.processDownloads(identityId); return result.pendingDeviceRevocations.length === 0 && !(await origin.libraryDescriptor(revocationGarden.entry.shareId)).members.some(member => member.deviceId === revokedDevice); }, 'Accepted linked-device retirement'); // NEW
    const current = await origin.communities.garden({ shareId: revocationGarden.entry.shareId, identityId }); assert.equal(current.proof.payload.members.some(member => member.devices.some(device => device.deviceId === revokedDevice)), false); // NEW
    await assert.rejects(origin.approveLibraryDevice({ shareId: revocationGarden.entry.shareId, userId: revocationGarden.entry.workerId, deviceId: revokedDevice, publicKey: request.payload.device.sharingPublicKey }), /was revoked/); // NEW
    t.diagnostic('Native linked-device removal: accepted identity revocation retired garden membership and future eligibility, fenced late enrollment, and retained earlier lifecycle settlements.'); // NEW
    await a.identities.lock(); // CHANGE: await completion of device-local credential cleanup.
    assert.equal((await b.library.list()).gardens.some(entry => entry.diagramId === garden.entry.diagramId), false); // CHANGE
});
