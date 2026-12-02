/** Real daemon delivery and takeover; isolated profiles never use the installed Trellis service. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import { createSyncthingService } from '../src/main/trellis-syncthing-service.js'; // NEW
import { createHostedPilot } from '../src/main/trellis-hosted-pilot.js'; // NEW
import { waitForRuntime, cleanupRuntimeServices } from './helpers/runtime-lifecycle.mjs'; // NEW
import { SYNC_PROTOCOL, digest, canonical } from '../src/main/trellis-share-protocol.js'; // NEW
import { testHomeCity } from './helpers/home-city.mjs'; // NEW

test('a subscribed standalone project replicates to a scoped hosted worker and survives coordinator shutdown', { skip: process.env.TRELLIS_SYNCTHING_RUNTIME_TEST !== '1', timeout: 240000 }, async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-hosted-runtime-')), addresses = new Map(), workers = [], diagnostics = []; let workerOffset = 0; // NEW
    const shared = { binaryRoot: path.resolve('vendor/syncthing'), setStartup: async () => {}, deviceAddresses: id => addresses.get(id) || ['dynamic'], onListening: ({ deviceId, port }) => addresses.set(deviceId, ['tcp://127.0.0.1:' + port]), onCoordinationDiagnostic: event => diagnostics.push(event) }; // NEW
    const source = createSyncthingService({ ...shared, userDataPath: path.join(root, 'source-profile'), documentsPath: path.join(root, 'source-documents') }); // NEW
    const pilot = createHostedPilot({ root: path.join(root, 'pilot'), runtimeFactory: options => { const runtime = createSyncthingService({ ...options, ...shared, monotonic: () => performance.now() + workerOffset }); workers.push(runtime); return runtime; }, onDiagnostic: event => diagnostics.push(event) }); // NEW
    let passed = false; t.after(async () => { await pilot.close(); await cleanupRuntimeServices([source, ...workers], root, { retainProfile: !passed }); }); // NEW
    await source.start(); const users = { usersEnabled: true, users: [{ id: 'alice', name: 'Alice', admin: true }], invites: [] }; // NEW
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_history_id="hosted-native" trellis_users_json="' + JSON.stringify(users).replaceAll('"', '&quot;') + '"><mxCell parent="0"/></object><object id="plot" label="Hosted pilot"><mxCell vertex="1" parent="1"/></object></root></mxGraphModel>'; // CHANGE
    const filename = path.join(root, 'Garden.drawio'); await fs.writeFile(filename, xml); source.setContext(1, { diagramPath: filename, diagramId: 'hosted-native', userId: 'alice' }); // NEW
    const project = await source.setupCanvas(1, { diagramPath: filename, diagramId: 'hosted-native', xml }); source.setContext(1, { diagramPath: project.diagramPath, diagramId: project.diagramId, userId: 'alice' }); // NEW
    const request = await source.collaborationAction(1, { shareId: project.shareId, kind: 'coordination', operation: 'hosting-request' }); // NEW
    const hosting = await pilot.offer(request.enrollment, { paidThrough: Date.now() + 86400000 }); // NEW
    const approved = await source.collaborationAction(1, { shareId: project.shareId, kind: 'coordination', operation: 'hosting', hosting, revision: 0, operationId: 'native-hosting-approval' }); assert.equal(approved.ok, true); // NEW
    const enrollment = await source.collaborationAction(1, { shareId: project.shareId, kind: 'coordination', operation: 'hosting-enrollment' }); await pilot.activate(enrollment.enrollment); // NEW
    let status; await waitForRuntime('hosted project verifies replicated consent and becomes ready', async () => { // NEW
        await pilot.tick(); await source.poll(); status = await source.collaborationAction(1, { shareId: project.shareId, kind: 'coordination', operation: 'status' }); // NEW
        return status.coordination.backups.some(candidate => candidate.source === 'hosted' && candidate.ready); // NEW
    }, 90000, 30000); // NEW
    assert.equal((await workers.at(-1).hostedProjectStatus()).state, 'verified'); // NEW
    assert.equal(status.coordination.hosting.enabled, true); // NEW
    await source.stop(); workerOffset += 61000; // NEW
    await waitForRuntime('hosted worker accepts verified takeover after source stops', async () => { await pilot.tick(); const current = await workers.at(-1).hostedProjectStatus(); return current.coordinatorDeviceId === hosting.offer.payload.deviceId; }, 60000, 30000); // NEW
    const authority = await workers.at(-1).libraryDescriptor(project.shareId); assert.equal(authority.coordinatorDeviceId, hosting.offer.payload.deviceId); assert.equal(authority.members.some(member => member.deviceId === hosting.offer.payload.deviceId), false); // NEW
    await source.start(); // NEW
    await waitForRuntime('returning administrator adopts hosted authority', async () => { await pilot.tick(); await source.poll(); return (await source.libraryDescriptor(project.shareId)).coordinatorDeviceId === hosting.offer.payload.deviceId; }, 60000, 30000); // NEW
    const baseXml = (await source.collaborationAction(1, { shareId: project.shareId, kind: 'get' })).xml, changed = baseXml.replace('Hosted pilot', 'Accepted through hosted coordination'); // NEW
    assert.notEqual(changed, baseXml); const save = { shareId: project.shareId, kind: 'save', proposalId: 'native-hosted-save', baseXml, xml: changed }; // NEW
    await waitForRuntime('hosted coordinator durably accepts an authorized remote save', async () => { // CHANGE
        const hostedStatus = await pilot.tick(); await source.poll(); // NEW
        try { const result = await source.collaborationAction(1, save); if (result.ok === false) throw Object.assign(new Error(result.reason), { code: result.code }); return result.ok && (result.submissionStatus === 'accepted' || result.duplicate && result.acceptedPosition); } // NEW
        catch (error) { throw new Error(error.message + ' ' + JSON.stringify({ code: error.code, ref: error.ref, diagnostics: diagnostics.slice(-4), hosting: hostedStatus.map(item => ({ state: item.state, reason: item.reason })), worker: workers.at(-1).listStatus().map(item => ({ state: item.state, reason: item.reason })) }), { cause: error }); } // NEW
    }, 60000, 30000); // NEW
    assert.match(await fs.readFile((await workers.at(-1).listCanvases())[0].path, 'utf8'), /Accepted through hosted coordination/); // NEW
    assert.equal(diagnostics.some(event => /Community hosting never authorizes/.test(event.reason)), false); passed = true; // NEW
}); // NEW

test('free hosted community coordination takes over without receiving its unsubscribed garden project', { skip: process.env.TRELLIS_SYNCTHING_RUNTIME_TEST !== '1', timeout: 240000 }, async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-hosted-community-')), addresses = new Map(), workers = []; let offset = 0, passed = false; // NEW
    const shared = { binaryRoot: path.resolve('vendor/syncthing'), setStartup: async () => {}, deviceAddresses: id => addresses.get(id) || ['dynamic'], onListening: ({ deviceId, port }) => addresses.set(deviceId, ['tcp://127.0.0.1:' + port]) }; // NEW
    const sourceRoot = path.join(root, 'source'), source = createSyncthingService({ ...shared, userDataPath: sourceRoot, documentsPath: path.join(sourceRoot, 'documents') }); // NEW
    const pilot = createHostedPilot({ root: path.join(root, 'pilot'), runtimeFactory: options => { const runtime = createSyncthingService({ ...options, ...shared, monotonic: () => performance.now() + offset }); workers.push(runtime); return runtime; } }); // NEW
    t.after(async () => { await pilot.close(); await cleanupRuntimeServices([source, ...workers], root, { retainProfile: !passed }); }); // NEW
    await source.start(); const users = { usersEnabled: true, users: [{ id: 'alice', portableIdentityId: 'identity', name: 'Alice', admin: true }], invites: [] }; // NEW
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_history_id="hosted-community" trellis_users_json="' + JSON.stringify(users).replaceAll('"', '&quot;') + '"><mxCell parent="0"/></object></root></mxGraphModel>', filename = path.join(root, 'Garden.drawio'); // NEW
    await fs.writeFile(filename, xml); source.setContext(1, { diagramPath: filename, diagramId: 'hosted-community', userId: 'alice' }); const project = await source.setupCanvas(1, { diagramPath: filename, diagramId: 'hosted-community', xml }); // NEW
    await source.communities.command({ shareId: project.shareId, identityId: 'identity', id: 'bind-hosted-community', kind: 'bind', data: { communityId: 'community' } }); // NEW
    const garden = await source.communities.garden({ shareId: project.shareId }), anchor = { shareId: project.shareId, diagramId: project.diagramId, genesisCoordinatorPublicKey: garden.proof.payload.descriptor.genesisCoordinatorPublicKey || garden.proof.payload.descriptor.coordinatorPublicKey }; // NEW
    const genesis = await source.communities.sign({ schema: SYNC_PROTOCOL.community, id: 'community-genesis', communityId: 'community', parents: [], clock: 1, kind: 'create', actorIdentityId: 'identity', data: { name: 'Hosted community', description: '', homeLocation: { kind: 'city', cityId: testHomeCity.cityId, name: testHomeCity.name, region: testHomeCity.region, country: testHomeCity.country }, evidence: garden.proof, anchor } }); // NEW
    const entry = { id: 'community', genesis, genesisHash: digest(canonical(genesis)), anchor }; // NEW
    await source.communities.stageRegistration(entry, await source.projectProofRepository(project.shareId)); await source.communities.current({ entry, operation: 'registration' }); await source.communities.current({ entry, operation: 'read' }); // NEW
    const request = { version: 1, scope: { kind: 'community', id: entry.id, anchor: entry.genesisHash }, entry }, hosting = await pilot.offer(request); // NEW
    const initial = await source.communities.current({ entry, operation: 'snapshot' }); // NEW
    const command = await source.communities.sign({ schema: SYNC_PROTOCOL.community, id: 'free-hosting-consent', communityId: entry.id, kind: 'coordination', clock: initial.state.clock + 1, parents: initial.state.heads, actorIdentityId: 'identity', evidenceHashes: [], data: { operation: 'hosting', hosting, revision: 0, at: Date.now() } }); // NEW
    await source.communities.current({ entry, operation: 'submit', record: command, evidence: [] }); // NEW
    const accepted = await source.communities.current({ entry, operation: 'snapshot' }); assert.equal(accepted.state.coordination.hosting.enabled, true); // NEW
    const identity = await source.getTransportIdentity(); await source.configureMetadataChannel({ kind: 'community', id: entry.id, directory: path.join(sourceRoot, 'community-data', entry.id), devices: [identity.deviceId, hosting.offer.payload.deviceId] }); // NEW
    await pilot.activate({ ...request, hosting: accepted.state.coordination.hosting }); // NEW
    await waitForRuntime('hosted directory receives scoped consent and source proofs', async () => { const status = await pilot.tick(); await source.poll(); return status[0]?.synchronization === 'verified'; }, 90000, 30000); // NEW
    assert.equal((await workers.at(-1).listCanvases()).length, 0, 'Free directory hosting must not receive a project canvas'); // NEW
    await source.stop(); offset += 61000; // NEW
    await waitForRuntime('hosted community directory takes over independently', async () => { await pilot.tick(); const status = await workers.at(-1).communities.current({ entry, operation: 'availability' }); return status.coordinatorDeviceId === hosting.offer.payload.deviceId && status.online; }, 60000, 30000); // NEW
    assert.equal((await workers.at(-1).listCanvases()).length, 0); passed = true; // NEW
}); // NEW
