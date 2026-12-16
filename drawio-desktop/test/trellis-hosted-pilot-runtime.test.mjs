/** Real daemon delivery and takeover; isolated profiles never use the installed Trellis service. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import { randomBytes } from 'node:crypto'; // NEW
import { createSyncthingService } from '../src/main/trellis-syncthing-service.js'; // NEW
import { createHostedPilot } from '../src/main/trellis-hosted-pilot.js'; // NEW
import { waitForRuntime, cleanupRuntimeServices } from './helpers/runtime-lifecycle.mjs'; // NEW
import { SYNC_PROTOCOL, digest, canonical } from '../src/main/trellis-share-protocol.js'; // NEW
import { testHomeCity } from './helpers/home-city.mjs'; // NEW
import { phoneParticipant } from './helpers/phone-participant.mjs'; // NEW
import { createPublicCatalog } from '../src/main/trellis-public-catalog.js';
import { createPublicProofVerifier, deliveryId } from '../src/main/trellis-public-proof.js';
import { createExchangeHttpServer } from '../src/main/trellis-exchange-broker.js';

// Use the same stable, local-only addresses across a daemon restart. The real
// Syncthing peers still authenticate and replicate over independent sockets.
function localPeers() {
    const addresses = new Map();
    return {
        binaryRoot: path.resolve('vendor/syncthing'), setStartup: async () => {}, loopbackOnly: true,
        deviceAddresses: id => addresses.get(id) || ['dynamic'],
        onListening: ({ deviceId, port }) => addresses.set(deviceId, ['quic://127.0.0.1:' + port])
    };
}

// A source poll can wait for a response from the worker. Keep both event
// loops moving and drain both sides on failure before the next observation.
async function advancePeers(pilot, source) {
    const results = await Promise.allSettled([pilot.tick(), source.poll()]);
    for (const result of results) if (result.status === 'rejected') throw result.reason;
    return results[0].value;
}

async function cleanupPilot(pilot, services, root, passed) {
    const close = pilot.close().then(() => ({ ok: true, forced: false }));
    // Even an unconfirmed hosted shutdown must leave no unowned source daemon.
    await Promise.allSettled([close]);
    await cleanupRuntimeServices(services, root, { retainProfile: !passed, priorStops: [{ label: 'hosted pilot', promise: close }] });
}

test('a subscribed standalone project replicates to a scoped hosted worker and survives coordinator shutdown', { skip: process.env.TRELLIS_SYNCTHING_RUNTIME_TEST !== '1', timeout: 240000 }, async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-hosted-runtime-')), workers = [], diagnostics = []; let workerOffset = 0;
    const shared = { ...localPeers(), onCoordinationDiagnostic: event => diagnostics.push(event) };
    const source = createSyncthingService({ ...shared, userDataPath: path.join(root, 'source-profile'), documentsPath: path.join(root, 'source-documents') }); // NEW
    const pilot = createHostedPilot({ root: path.join(root, 'pilot'), runtimeFactory: options => { const runtime = createSyncthingService({ ...options, ...shared, monotonic: () => performance.now() + workerOffset }); workers.push(runtime); return runtime; }, onDiagnostic: event => diagnostics.push(event) }); // NEW
    let passed = false; t.after(() => cleanupPilot(pilot, [source, ...workers], root, passed));
    await source.start(); const users = { usersEnabled: true, users: [{ id: 'alice', name: 'Alice', admin: true }], invites: [] }; // NEW
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_history_id="hosted-native" trellis_users_json="' + JSON.stringify(users).replaceAll('"', '&quot;') + '"><mxCell parent="0"/></object><object id="plot" label="Hosted pilot"><mxCell vertex="1" parent="1"/></object></root></mxGraphModel>'; // CHANGE
    const filename = path.join(root, 'Garden.drawio'); await fs.writeFile(filename, xml); source.setContext(1, { diagramPath: filename, diagramId: 'hosted-native', userId: 'alice' }); // NEW
    const project = await source.setupCanvas(1, { diagramPath: filename, diagramId: 'hosted-native', xml }); source.setContext(1, { diagramPath: project.diagramPath, diagramId: project.diagramId, userId: 'alice' }); // NEW
    const request = await source.collaborationAction(1, { shareId: project.shareId, kind: 'coordination', operation: 'hosting-request' }); // NEW
    const hosting = await pilot.offer(request.enrollment, { paidThrough: Date.now() + 86400000 }); // NEW
    const approved = await source.collaborationAction(1, { shareId: project.shareId, kind: 'coordination', operation: 'hosting', hosting, revision: 0, operationId: 'native-hosting-approval' }); assert.equal(approved.ok, true); // NEW
    const enrollment = await source.collaborationAction(1, { shareId: project.shareId, kind: 'coordination', operation: 'hosting-enrollment' }); await pilot.activate(enrollment.enrollment); // NEW
    let status; await waitForRuntime('hosted project verifies replicated consent and becomes ready', async () => { // NEW
        const [worker] = await advancePeers(pilot, source);
        status = await source.collaborationAction(1, { shareId: project.shareId, kind: 'coordination', operation: 'status' });
        const candidate = status.coordination.backups.find(item => item.source === 'hosted');
        if (!candidate?.ready) throw Error(JSON.stringify({ synchronization: worker?.synchronization, reason: candidate?.reason, code: diagnostics.at(-1)?.code }));
        return true;
    }, 90000, 30000); // NEW
    assert.equal((await workers.at(-1).hostedProjectStatus()).state, 'verified'); // NEW
    assert.equal(status.coordination.hosting.enabled, true); // NEW
    await source.stop(); workerOffset += 61000; // NEW
    await waitForRuntime('hosted worker accepts verified takeover after source stops', async () => { await pilot.tick(); const current = await workers.at(-1).hostedProjectStatus(); return current.coordinatorDeviceId === hosting.offer.payload.deviceId; }, 60000, 30000); // NEW
    const authority = await workers.at(-1).libraryDescriptor(project.shareId); assert.equal(authority.coordinatorDeviceId, hosting.offer.payload.deviceId); assert.equal(authority.members.some(member => member.deviceId === hosting.offer.payload.deviceId), false); // NEW
    await source.start(); // NEW
    await waitForRuntime('returning administrator adopts hosted authority', async () => { await advancePeers(pilot, source); return (await source.libraryDescriptor(project.shareId)).coordinatorDeviceId === hosting.offer.payload.deviceId; }, 60000, 30000);
    const baseXml = (await source.collaborationAction(1, { shareId: project.shareId, kind: 'get' })).xml, changed = baseXml.replace('Hosted pilot', 'Accepted through hosted coordination'); // NEW
    assert.notEqual(changed, baseXml); const save = { shareId: project.shareId, kind: 'save', proposalId: 'native-hosted-save', baseXml, xml: changed }; // NEW
    await waitForRuntime('hosted coordinator durably accepts an authorized remote save', async () => { // CHANGE
        const hostedStatus = await advancePeers(pilot, source);
        try { const result = await source.collaborationAction(1, save); if (result.ok === false) throw Object.assign(new Error(result.reason), { code: result.code }); return result.ok && (result.submissionStatus === 'accepted' || result.duplicate && result.acceptedPosition); } // NEW
        catch (error) { throw new Error(error.message + ' ' + JSON.stringify({ code: error.code, ref: error.ref, diagnostics: diagnostics.slice(-4), hosting: hostedStatus.map(item => ({ state: item.state, reason: item.reason })), worker: workers.at(-1).listStatus().map(item => ({ state: item.state, reason: item.reason })) }), { cause: error }); } // NEW
    }, 60000, 30000); // NEW
    assert.match(await fs.readFile((await workers.at(-1).listCanvases())[0].path, 'utf8'), /Accepted through hosted coordination/); // NEW
    assert.equal(diagnostics.some(event => /Community hosting never authorizes/.test(event.reason)), false); passed = true; // NEW
}); // NEW

test('free hosted community coordination takes over without receiving its unsubscribed garden project', { skip: process.env.TRELLIS_SYNCTHING_RUNTIME_TEST !== '1', timeout: process.env.TRELLIS_HOSTED_USB === '1' ? 960000 : 240000 }, async t => { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-hosted-community-')), workers = []; let offset = 0, passed = false;
    const catalog = createPublicCatalog({ root: path.join(root, 'broker'), authorizePublication: createPublicProofVerifier({ directory: path.join(root, 'verification') }) }); // NEW
    const server = createExchangeHttpServer({ broker: {}, catalog });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
    const brokerUrl = 'http://127.0.0.1:' + server.address().port;
    const shared = localPeers();
    const sourceRoot = path.join(root, 'source'), source = createSyncthingService({ ...shared, userDataPath: sourceRoot, documentsPath: path.join(sourceRoot, 'documents') }); // NEW
    const pilot = createHostedPilot({ root: path.join(root, 'pilot'), brokerUrl, allowLoopback: true, runtimeFactory: options => { const runtime = createSyncthingService({ ...options, ...shared, monotonic: () => performance.now() + offset }); workers.push(runtime); return runtime; } }); // CHANGE
    t.after(() => cleanupPilot(pilot, [source, ...workers], root, passed));
    await source.start(); const users = { usersEnabled: true, users: [{ id: 'alice', portableIdentityId: 'identity', name: 'Alice', admin: true }], invites: [] }; // NEW
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_history_id="hosted-community" trellis_users_json="' + JSON.stringify(users).replaceAll('"', '&quot;') + '"><mxCell parent="0"/></object></root></mxGraphModel>', filename = path.join(root, 'Garden.drawio'); // NEW
    await fs.writeFile(filename, xml); source.setContext(1, { diagramPath: filename, diagramId: 'hosted-community', userId: 'alice' }); const project = await source.setupCanvas(1, { diagramPath: filename, diagramId: 'hosted-community', xml }); // NEW
    await source.communities.command({ shareId: project.shareId, identityId: 'identity', id: 'bind-hosted-community', kind: 'bind', data: { communityId: 'community' } }); // NEW
    const garden = await source.communities.garden({ shareId: project.shareId }), anchor = { shareId: project.shareId, diagramId: project.diagramId, genesisCoordinatorPublicKey: garden.proof.payload.descriptor.genesisCoordinatorPublicKey || garden.proof.payload.descriptor.coordinatorPublicKey }; // NEW
    const genesis = await source.communities.sign({ schema: SYNC_PROTOCOL.community, id: 'community-genesis', communityId: 'community', parents: [], clock: 1, kind: 'create', actorIdentityId: 'identity', data: { name: 'Hosted community', description: '', homeLocation: { kind: 'city', cityId: testHomeCity.cityId, name: testHomeCity.name, region: testHomeCity.region, country: testHomeCity.country }, evidence: garden.proof, anchor } }); // NEW
    const entry = { id: 'community', genesis, genesisHash: digest(canonical(genesis)), anchor }; // NEW
    await source.communities.stageRegistration(entry, await source.projectProofRepository(project.shareId)); await source.communities.current({ entry, operation: 'registration' }); await source.communities.current({ entry, operation: 'read' }); // NEW
    const request = { version: 1, scope: { kind: 'community', id: entry.id, anchor: entry.genesisHash }, entry }, hosting = await pilot.offer(request); // NEW
    const created = await source.communities.current({ entry, operation: 'snapshot' }); // NEW
    const open = await source.communities.sign({ schema: SYNC_PROTOCOL.community, id: 'allow-phone', communityId: entry.id,
        kind: 'member-policy', clock: created.state.clock + 1, parents: created.state.heads, actorIdentityId: 'identity',
        evidenceHashes: [], data: { policy: { admission: 'open', inviters: 'administrators' } } });
    await source.communities.current({ entry, operation: 'submit', record: open, evidence: [] });
    const initial = await source.communities.current({ entry, operation: 'snapshot' }); // NEW
    const command = await source.communities.sign({ schema: SYNC_PROTOCOL.community, id: 'free-hosting-consent', communityId: entry.id, kind: 'coordination', clock: initial.state.clock + 1, parents: initial.state.heads, actorIdentityId: 'identity', evidenceHashes: [], data: { operation: 'hosting', hosting, revision: 0, at: Date.now() } }); // NEW
    await source.communities.current({ entry, operation: 'submit', record: command, evidence: [] }); // NEW
    const accepted = await source.communities.current({ entry, operation: 'snapshot' }); assert.equal(accepted.state.coordination.hosting.enabled, true); // NEW
    const identity = await source.getTransportIdentity(); await source.configureMetadataChannel({ kind: 'community', id: entry.id, directory: path.join(sourceRoot, 'community-data', entry.id), devices: [identity.deviceId, hosting.offer.payload.deviceId] }); // NEW
    const sender = await source.communities.current({ entry, operation: 'memberContext' }); // NEW: publish the administrator's ordinary signed recipient key before going offline.
    await fs.mkdir(path.join(sender.directory, 'endpoints'), { recursive: true });
    await fs.writeFile(path.join(sender.directory, 'endpoints', identity.deviceId + '.json'), canonical(await source.communities.endpoint()));
    await pilot.activate({ ...request, hosting: accepted.state.coordination.hosting }); // NEW
    await waitForRuntime('hosted directory receives scoped consent and source proofs', async () => {
        const [worker] = await advancePeers(pilot, source);
        if (worker?.synchronization !== 'verified') throw Error('Worker synchronization ' + (worker?.synchronization || worker?.state || 'unavailable') + ' ' + (worker?.reason || ''));
        return true;
    }, 90000, 30000);
    assert.equal((await workers.at(-1).listCanvases()).length, 0, 'Free directory hosting must not receive a project canvas'); // NEW
    await waitForRuntime('hosted directory receives administrator endpoint', async () => { // NEW
        await advancePeers(pilot, source);
        const replica = await workers.at(-1).communities.current({ entry, operation: 'memberContext' });
        return fs.stat(path.join(replica.directory, 'endpoints', identity.deviceId + '.json')).then(() => true, () => false);
    }, 60000, 30000);
    // A replicated endpoint alone does not establish the worker's health clock.
    // Select the verified incumbent before simulating its absence. Otherwise the
    // first health tick can start the full takeover interval after the jump.
    const availability = () => workers.at(-1).communities.current({ entry, operation: 'availability' });
    const beforeStop = await availability();
    assert.equal(beforeStop.coordinatorDeviceId, identity.deviceId, 'Worker must observe the source before takeover');
    const stopped = await source.stop();
    assert.equal(stopped.ok, true, 'Source shutdown must be confirmed before advancing the worker clock');
    offset += 61000;
    await waitForRuntime('hosted community directory takes over independently', async () => {
        const [worker] = await pilot.tick();
        if (worker?.synchronization !== 'verified') throw Error('Worker synchronization ' + (worker?.synchronization || worker?.state || 'unavailable'));
        const status = await availability();
        if (status.coordinatorDeviceId !== hosting.offer.payload.deviceId || !status.online)
            throw Error(status.reason || 'The hosted worker has not acquired authority.');
        return true;
    }, 60000, 30000);
    const scopeId = deliveryId(entry.id, entry.genesisHash); // NEW
    await waitForRuntime('hosted worker registers the never-listed phone route', async () => {
        await pilot.tick();
        const delivery = await catalog.delivery(scopeId).catch(error => { if (error.status !== 404) throw error; });
        return delivery?.route.payload.deviceId === hosting.offer.payload.deviceId;
    }, 30000, 10000);
    const { client, account, session, db } = await phoneParticipant(brokerUrl); // CHANGE
    const listing = await client.privateCommunity(entry);
    const finish = async id => {
        await waitForRuntime('hosted worker answers phone operation', async () => {
            const observations = await Promise.allSettled([pilot.tick(), client.poll()]); // CHANGE: the hosted worker and participant progress independently, including during a slow commit.
            for (const observation of observations) if (observation.status === 'rejected') throw observation.reason; // NEW: drain both before retrying either.
            const job = (await client.view()).requests[id];
            assert.notEqual(job.delivery, 'rejected', job.error);
            return job.acknowledged;
        }, 85000, 10000); // CHANGE: a shared loopback IP can enter a real one-minute broker cooldown.
        return (await client.view()).requests[id].result;
    };
    assert.equal((await finish(await client.join(listing))).state, 'admitted');
    const context = await finish(await client.request(listing, 'context'));
    assert.ok(context.members.some(item => item.id === account.identityId));
    assert.equal(context.members.some(item => item.id === hosting.offer.payload.deviceId), false);
    let expected = 'Private hosted delivery';
    if (process.env.TRELLIS_HOSTED_USB === '1') { // NEW: the desktop is stopped and this second participant has no signing keys for the physical Android device.
        const { androidExchange } = await import('./helpers/android-community-usb.mjs');
        const challenge = randomBytes(16).toString('hex');
        expected = 'USB / 🌱 ' + challenge;
        await androidExchange(t, { directory: root, broker: server, gateway: { poll: () => pilot.tick() }, challenge, privateAnchor: entry.genesisHash });
    } else {
        const operationId = await client.send((await client.view()).communities[entry.id], null, expected);
        assert.deepEqual(await finish(operationId), { state: 'accepted', operationId });
    }
    const { conversationId } = await globalThis.TrellisMobileCommunity.conversation(context.group);
    const history = await finish(await client.request(listing, 'conversation', { conversationId }));
    assert.equal(history.messages.length, 1);
    const message = history.messages[0];
    assert.ok((await client.decrypt(message.envelope, message.grant)).text === expected, 'Recipient failed to decrypt the unique hosted message.'); // CHANGE
    assert.equal(await workers.at(-1).communities.memberOpen(message.envelope), null, 'A hosting worker has no recipient key'); // NEW
    assert.deepEqual((await client.discovery('community')).rows, []);
    const joined = (await client.view()).communities[entry.id]; // NEW: rejoin advances the accepted membership generation.
    const oldDeparture = await (await client.ready()).sign({ version: 1, id: randomBytes(16).toString('hex'), kind: 'community-departure',
        communityId: entry.id, communityAnchor: listing.anchor, identityId: account.identityId, membershipEpoch: context.membershipEpoch });
    assert.equal((await finish(await client.leave(joined))).state, 'left');
    const departed = (await client.view()).communities[entry.id];
    assert.equal(departed.status, 'left');
    assert.equal(departed.context, undefined);
    assert.equal((await finish(await client.join(listing))).state, 'admitted');
    const renewed = await finish(await client.request(listing, 'context'));
    assert.equal(renewed.membershipEpoch, context.membershipEpoch + 1);
    await assert.rejects(client.leave(joined), /Refresh membership/); // NEW: refuse a stale view even before queueing.
    await assert.rejects(workers.at(-1).communities.current({ entry, operation: 'memberAdmission', request: oldDeparture }), /current membership/);
    assert.equal((await finish(await client.request(listing, 'context'))).member, true);
    const { removeOtherPhone } = await import('../android-companion/www/field-identity.js'); // NEW: relay a signed revocation to a coordinator without the desktop.
    const identityProtocol = globalThis.TrellisIdentityProtocol;
    const other = (await phoneParticipant(brokerUrl)).account.events[0].payload.device;
    const addition = await identityProtocol.sign({ schema: 1, kind: 'add-device', id: 'additional-phone', author: account.deviceId,
        identityId: account.identityId, parents: [account.events[0].payload.id], time: Date.now(), device: { ...other, syncthingId: 'another-phone' } }, session.credentials.privateKey);
    account.events.push(addition);
    account.authorityRecords.push(await identityProtocol.sign(identityProtocol.authorityPayload(addition, await identityProtocol.fingerprint(addition)), session.credentials.privateKey));
    assert.equal((await finish(await client.refreshDevice(listing))).state, 'admitted');
    const approved = async () => (await workers.at(-1).communities.current({ entry, operation: 'memberContext' })).state.explicitMembers[account.identityId].devices;
    assert.equal((await approved()).length, 2);
    const removal = { account, credentials: session.credentials, db, deviceId: other.id, active: () => true };
    await assert.rejects(removeOtherPhone({ ...removal, deviceId: account.deviceId }), /another approved phone/);
    await assert.rejects(removeOtherPhone({ ...removal, active: () => false }), /identity changed/);
    await assert.rejects(removeOtherPhone({ ...removal, db: { put() { throw Error('Storage unavailable'); } } }), /Storage unavailable/);
    assert.equal(account.events.length, 2);
    await removeOtherPhone(removal);
    assert.equal((await db.get('account:' + account.identityId)).bootstrapRecords.at(-1).value.payload.kind, 'remove-device');
    await client.refreshPending();
    assert.equal(Object.values((await client.view()).requests).some(job => job.operation === 'inquiry-inbox' && !job.acknowledged), false,
        'Revocation must reach the hosted authority before the next background inbox read.');
    const refresh = Object.values((await client.view()).requests).find(job => job.operation === 'refresh-device' && !job.acknowledged);
    assert.equal((await finish(refresh.id)).state, 'admitted');
    assert.deepEqual((await approved()).map(device => device.identityDeviceId), [account.deviceId]);
    assert.equal((await workers.at(-1).listCanvases()).length, 0);
    await source.start();
    await waitForRuntime('returning community accepts the hosted transition before writing uptime', async () => {
        await advancePeers(pilot, source);
        const status = await source.communities.current({ entry, operation: 'coordinationStatus' });
        return status.coordinatorDeviceId === hosting.offer.payload.deviceId;
    }, 60000, 30000);
    passed = true;
}); // NEW
