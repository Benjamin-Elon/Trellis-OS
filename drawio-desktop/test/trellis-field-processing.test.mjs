import electronFixtures from './helpers/electron-shutdown.cjs';
/** End-to-end fallback uses the production renderer, real accepted-state queue, public identity proof and encrypted phone packets. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import crypto from 'node:crypto'; // NEW
import { createRequire } from 'node:module'; // NEW
import { createCommunityTransport } from '../src/main/trellis-community-transport.js';
import { createCollaborationStore } from '../src/main/trellis-collaboration-store.js'; // NEW
import { createFieldProcessing, fieldChannelId } from '../src/main/trellis-field-processing.js'; // NEW
import { createFieldWorker } from '../src/main/trellis-field-worker.js'; // NEW
import { writeAtomic, writeImmutable } from '../src/main/trellis-file-persistence.js'; // NEW
import { signRecord, canonical, digest, inspectDiagram, SYNC_PROTOCOL } from '../src/main/trellis-share-protocol.js'; // NEW
import { createFieldDelivery } from '../android-companion/www/field-delivery.js'; // NEW
const I = globalThis.TrellisIdentityProtocol, F = globalThis.TrellisFieldDelivery, require = createRequire(import.meta.url); // NEW
const escape = value => JSON.stringify(value).replaceAll('"', '&quot;'); // NEW
for (const withMaterials of [false, true]) test(withMaterials
    ? 'a signed phone completion deducts 900 L once, keeps the shortfall and reconciles to 130 L after restart'
    : 'an unopened project delivers work and durably commits a phone edit with every personal desktop signed out', { timeout: 900000 }, async t => { // NEW
    // Each cold renderer keeps its 180-second production deadline; this multi-job scenario needs a separate aggregate budget. // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-field-processing-')), worker = createFieldWorker({ spawnProcess: electronFixtures.fieldWorkerLauncher(t), executable: process.env.TRELLIS_PACKAGED_FIELD_EXE || require('electron'), packaged: !!process.env.TRELLIS_PACKAGED_FIELD_EXE }); // CHANGE: run the same complete command scenario against a packaged candidate when supplied.
    const render = worker.run; worker.run = async input => { try { return await render(input); } catch (error) { t.diagnostic(error.workerStack || error.stack); throw error; } }; // NEW: retain actionable fixture diagnostics without adding project contents to production logs.
    const pair = crypto.generateKeyPairSync('ed25519'), keys = { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }; // NEW
    const desktop = await I.keyPair(), phone = await I.keyPair(), phoneExchange = await I.keyPair('ECDH'), processorExchange = await I.keyPair('ECDH'); // NEW
    const genesis = await I.sign({ schema: 1, id: 'genesis', identityId: 'identity', kind: 'genesis', author: 'desktop', parents: [], publicAuthority: 1, privateEventHash: 'a'.repeat(64), username: 'Alice', credential: { public: true }, device: { id: 'desktop', publicKey: desktop.publicKey, sharingPublicKey: keys.publicKey, syncthingId: 'processor', kind: 'desktop', name: 'Alice desktop' } }, desktop.privateKey); // NEW
    const addition = await I.sign({ schema: 1, id: 'phone-added', identityId: 'identity', kind: 'add-device', author: 'desktop', parents: ['genesis'], publicAuthority: 1, privateEventHash: 'b'.repeat(64), device: { id: 'phone', publicKey: phone.publicKey, fieldExchangeKey: phoneExchange.publicKey, syncthingId: 'phone-transport', kind: 'android', name: 'Alice phone' } }, desktop.privateKey); // NEW
    const providerPair = crypto.generateKeyPairSync('ed25519'), providerPublicKey = providerPair.publicKey.export({ type: 'spki', format: 'pem' }), providerPersonal = await I.keyPair(), providerExchange = await I.keyPair('ECDH'); // NEW
    const providerAddition = await I.sign({ schema: 1, id: 'provider-added', identityId: 'identity', kind: 'add-device', author: 'desktop', parents: ['phone-added'], publicAuthority: 1, privateEventHash: 'c'.repeat(64), device: { id: 'provider-personal', publicKey: providerPersonal.publicKey, sharingPublicKey: providerPublicKey, syncthingId: 'personal-provider', kind: 'desktop', name: 'Alice second desktop' } }, desktop.privateKey); // NEW
    const identityProof = { version: 2, identityId: 'identity', genesisHash: await I.fingerprint(genesis.payload), records: [genesis, addition, providerAddition] }; // NEW
    const storeValue = { schemaVersion: 1, ...(withMaterials ? {projectOwnership:1} : {}), usersEnabled: true, users: [{ id: 'worker', name: 'Alice', portableIdentityId: 'identity', admin: true, disabled: false }], invites: [] }; // NEW
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_diagram_id="diagram" trellis_history_id="diagram" trellis_users_json="' + escape(storeValue) + '"><mxCell parent="0"/></object><object id="role" trellis_role_user_id="worker"><mxCell parent="1" vertex="1"><mxGeometry width="100" height="50" as="geometry"/></mxCell></object><object id="board" board_key="KANBAN_BOARD"><mxCell parent="1" vertex="1"><mxGeometry width="600" height="600" as="geometry"/></mxCell></object><object id="task" trellis_field_object_id="task" kanban_card="1" title="Water seedlings" workflow_state="TODO" task_assignee_role_ids_json="[&quot;role&quot;]"><mxCell parent="board" vertex="1"><mxGeometry width="150" height="80" as="geometry"/></mxCell></object></root></mxGraphModel>'; // NEW
    const canvas = { protocolVersion: 6, contractRevision: SYNC_PROTOCOL.contractRevision, shareId: 'project', diagramId: 'diagram', filename: 'Garden.drawio', folderPath: path.join(root, 'garden'), diagramPath: path.join(root, 'garden/Garden.drawio'), coordinatorDeviceId: 'processor', coordinatorPublicKey: keys.publicKey, genesisCoordinatorPublicKey: keys.publicKey, members: [{ deviceId: 'processor', userId: 'worker', publicKey: keys.publicKey }, { deviceId: 'personal-provider', userId: 'worker', publicKey: providerPublicKey }] }; // NEW
    const profile = path.join(root, 'private');
    const workspaceTransport = withMaterials ? createCommunityTransport({
        profile, userDataPath:root, initialize:async () => {}, deviceId:() => 'processor', keys:() => keys,
        known:() => canvas, collaborationStore:() => store, online:() => true, writeAtomic, writeImmutable
    }) : undefined;
    const parameters = { canvas, deviceId:'processor', keys, profile, writeAtomic, writeImmutable, workspaceTransport };
    const store = createCollaborationStore(parameters);
    await store.initialize(xml); t.diagnostic('Accepted fixture initialized.'); // NEW
    const endpoint = signRecord({ schema: 3, kind: 'community-endpoint', deviceId: 'processor', publicKey: keys.publicKey, exchangeKey: processorExchange.publicKey }, keys.privateKey); // NEW
    const transport = { endpoint: async () => endpoint, sign: async value => signRecord({ ...value, contractRevision: SYNC_PROTOCOL.contractRevision, authorDeviceId: 'processor' }, keys.privateKey), openField: value => F.open(value, processorExchange.privateKey) }; // NEW
    let clock = Date.now(); const channels = [], engine = createFieldProcessing({ now: () => clock, profile, canvases: () => [canvas], storeFor: () => store, transport, configureChannel: async value => { channels.push(value); return { ok: true }; }, deviceId: () => 'processor', worker, online: () => true, session: () => null }); // NEW
    t.after(async () => { await worker.stop(); await engine.stop(); await store.flush(); await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }); // NEW
    const inventory = async (host = store) => (await host.workspaceRead('inventory','worker')).value.supplies;
    let ref;
    async function material(action,data,id) {
        const { revision } = await store.workspaceRead('inventory','worker');
        const command = {kind:'materials',action:'material.' + action,data:{year:2026,...(ref ? { ref } : {}),...data}};
        await store.workspaceCommand('inventory','worker',{command,baseRevision:revision},id,[await workspaceTransport.endpoint()]);
    }
    if (withMaterials) {
        await material('add',{name:'Mulch',unit:'L',quantity:350},'starting-mulch');
        ref = (await inventory()).materials[0].id;
        await material('requirement',{id:'bed',method:'manual',rate:1000},'plan-mulch');
        const product = {mode:'packaged',unit:'L',size:40,increment:1,minimum:0};
        await material('order',{id:'bags',supplier:'Oak',product,total:680},'seventeen-bags');
        await material('receipt',{id:'bags',received:320},'eight-bags');
        const before = await store.snapshot(), doc = inspectDiagram(before.xml);
        doc.cells.find(cell=>cell.id === 'task').node.setAttribute('trellis_material_plan_json',
            JSON.stringify([{id:'bed',name:'Mulch',unit:'L',amount:1000}]));
        const linked = await store.action('editor','worker',{kind:'save',proposalId:'link-use',baseXml:before.xml,xml:doc.document.serialize()});
        assert.equal(linked.ok,true,linked.reason);
        assert.equal((await inventory()).materials[0].quantity,670);
    }
    const authorityPin = await engine.subscriptionAuthority(canvas.shareId); // NEW
    const subscription = await I.sign({ schema: 1, id: 'subscription', kind: 'field-subscription', shareId: canvas.shareId, diagramId: canvas.diagramId, identityId: 'identity', workerId: 'worker', author: 'desktop', coordinatorDeviceId: 'processor', genesisCoordinatorPublicKey: keys.publicKey, authorityPin, identityProof }, desktop.privateKey); // CHANGE
    subscription.transportProof = await transport.sign({ version: 1, kind: 'field-subscription-identity', shareId: canvas.shareId, identityId: 'identity', identityDeviceId: 'desktop', requestHash: digest(canonical(subscription)) }); // NEW
    await engine.subscribe(subscription); t.diagnostic('Subscription accepted.'); await engine.tick(); t.diagnostic('Initial projection finished.'); assert.equal(engine.status()[0].state, 'ready', JSON.stringify(engine.status())); // NEW
    const channel = path.join(profile, 'field-channels', fieldChannelId('project', 'identity')), names = await fs.readdir(path.join(channel, 'work')); assert.ok(names.some(name => name.endsWith('-manifest.json'))); // NEW
    const manifest = JSON.parse(await fs.readFile(path.join(channel, 'work', names.find(name => name.endsWith('-manifest.json'))), 'utf8')), body = await F.open(manifest.payload, phoneExchange.privateKey); // NEW
    const verified = await F.authority(body.authority, body.anchor, authorityPin.role); assert.equal(verified.coordinatorDeviceId, 'processor'); assert.equal(await F.verifyEd(manifest, verified.coordinatorPublicKey), true); // CHANGE
    assert.equal(channels[0].kind, 'field'); assert.equal(channels[0].devices.includes('phone-transport'), true); assert.equal(body.authority.authority.payload.xml, undefined); // NEW
    const phoneDb = new Map(), received = [], native = [], state = await I.reduceEvents(identityProof.records, 'identity'); // NEW
    const phoneDelivery = createFieldDelivery({ db: { get: async key => phoneDb.get(key), put: async (key, value) => phoneDb.set(key, structuredClone(value)) }, nativeCall: async (method, value) => { native.push({ method, value }); }, acceptWork: async work => received.push(work) }); // NEW
    const installed = { identityId: 'identity', deviceId: 'phone' }, credentials = { fieldPrivateKey: phoneExchange.privateKey, privateKey: phone.privateKey }; // NEW
    const readChannel = async () => [{ relative: 'field-routes/project.json', value: subscription }, ...await Promise.all((await fs.readdir(path.join(channel, 'work'))).map(async name => ({ relative: 'channels/' + fieldChannelId('project', 'identity') + '/work/' + name, value: JSON.parse(await fs.readFile(path.join(channel, 'work', name), 'utf8')) })))]; // NEW
    const incoming = await readChannel(); await phoneDelivery.receive(installed, credentials, incoming, state, () => true); assert.equal(received.at(-1)?.tasks[0].title, 'Water seedlings'); assert.equal(native.some(call => call.method === 'configureFieldChannel'), true); // NEW
    if (withMaterials) {
        assert.equal(received.at(-1).tasks[0].materials[0].amount,1000);
        assert.doesNotMatch(JSON.stringify(received.at(-1)), /seventeen-bags|Oak|onOrder|starting-mulch/);
    }
    const beforeRejected = received.length, tampered = structuredClone(incoming); tampered.find(item => item.value.payload.kind === 'field-delivery').value.signature = 'tampered'; await phoneDelivery.receive(installed, credentials, tampered, state, () => true); assert.equal(received.length, beforeRejected, 'A tampered delivery cannot replace cached work.'); // NEW
    const updates = await I.sign({ schema: 1, id: 'phone-update', identityId: 'identity', author: 'phone', kind: 'task-updates', updates: { schema: 1, kind: 'task-updates', diagramId: 'diagram', workerId: 'worker', operations: [{ id: 'phone:1', taskId: 'task', field: 'annotation', value: 'Watered', version: { time: Date.now(), deviceId: 'phone', counter: 1 } }] } }, phone.privateKey); // NEW
    const value = { version: 1, kind: 'field-updates', id: 'incoming', shareId: 'project', identityId: 'identity', targetDeviceId: 'processor', author: 'phone' }; value.delivery = await F.seal({ ...value, body: { record: updates } }, processorExchange.publicKey); await writeImmutable(path.join(channel, 'updates/incoming.json'), await I.sign(value, phone.privateKey)); // NEW
    t.diagnostic('Phone packet published.'); await engine.tick(); t.diagnostic('Phone command processing finished.'); assert.equal(engine.status()[0].state, 'ready', JSON.stringify(engine.status())); // NEW
    const accepted = await store.snapshot(), task = inspectDiagram(accepted.xml).cells.find(cell => cell.id === 'task'); assert.equal(task.node.getAttribute('card_note'), 'Watered'); // NEW
    const ledger = inspectDiagram(accepted.xml).cells.flatMap(cell => JSON.parse(cell.node.getAttribute('trellis_field_acknowledgments_json') || '[]')); assert.equal(ledger.find(receipt => receipt.id === 'phone:1')?.status, 'applied'); // NEW
    const sequence = accepted.sequence; await engine.tick(); assert.equal((await store.snapshot()).sequence, sequence, 'An overlapping retry cannot commit the same phone action twice.'); // NEW
    const providerEndpoint = signRecord({ schema: 3, kind: 'community-endpoint', deviceId: 'personal-provider', publicKey: providerPublicKey, exchangeKey: providerExchange.publicKey }, providerPair.privateKey); // NEW
    const providerTransport = { endpoint: async () => providerEndpoint, sign: async value => signRecord({ ...value, contractRevision: SYNC_PROTOCOL.contractRevision, authorDeviceId: 'personal-provider' }, providerPair.privateKey), openField: value => F.open(value, providerExchange.privateKey) }; // NEW
    const personal = createFieldProcessing({ now: () => clock, profile, canvases: () => [canvas], storeFor: () => store, transport: providerTransport, configureChannel: async () => {}, deviceId: () => 'personal-provider', worker, online: () => true, session: () => ({ identityId: 'identity' }) }); t.after(() => personal.stop()); // NEW
    await personal.tick(); assert.equal(personal.status()[0].state, 'ready', JSON.stringify(personal.status())); // NEW
    await phoneDelivery.receive(installed, credentials, await readChannel(), state, () => true); assert.equal(received.at(-1).tasks[0].annotation, 'Watered'); // NEW
    const secondUpdate = await I.sign({ ...updates.payload, id: 'phone-update-2', updates: { ...updates.payload.updates, operations: [{ ...updates.payload.updates.operations[0], id: 'phone:2', value: 'Prepared on my computer', version: { time: Date.now(), deviceId: 'phone', counter: 2 } }] } }, phone.privateKey); // NEW
    const secondEnvelope = { ...value, id: 'incoming-personal', targetDeviceId: 'personal-provider' }; secondEnvelope.delivery = await F.seal({ ...secondEnvelope, body: { record: secondUpdate } }, providerExchange.publicKey); await writeImmutable(path.join(channel, 'updates/incoming-personal.json'), await I.sign(secondEnvelope, phone.privateKey)); // NEW
    await personal.tick(); assert.equal(personal.status()[0].state, 'ready', JSON.stringify(personal.status())); assert.equal((await store.snapshot()).sequence, sequence, 'A preferred personal desktop can prepare but cannot commit.'); // NEW
    await engine.tick(); const committed = await store.snapshot(); assert.ok(committed.sequence > sequence); assert.equal(inspectDiagram(committed.xml).cells.find(cell => cell.id === 'task').node.getAttribute('card_note'), 'Prepared on my computer'); // NEW
    await engine.tick(); assert.equal((await store.snapshot()).sequence, committed.sequence, 'Repeated coordinator delivery retains one durable operation.'); t.diagnostic('Preferred desktop proposal committed once by the coordinator.'); // NEW
    await personal.stop(); clock += 30000; await engine.tick(); await phoneDelivery.receive(installed, credentials, await readChannel(), state, () => true); // NEW
    const boardId = received.at(-1).observations.boards[0]?.id; assert.ok(boardId, 'The production projection must include permitted follow-up task boards.'); // NEW
    async function sendActions(id, operations) { // NEW
        const record = await I.sign({ ...updates.payload, id, updates: { ...updates.payload.updates, operations } }, phone.privateKey), envelope = { ...value, id }; envelope.delivery = await F.seal({ ...envelope, body: { record } }, processorExchange.publicKey); await writeImmutable(path.join(channel, 'updates', id + '.json'), await I.sign(envelope, phone.privateKey)); // NEW
        await engine.tick(); assert.equal(engine.status()[0].state, 'ready', JSON.stringify(engine.status())); return store.snapshot(); // NEW
    } // NEW
    const action = (counter, field, value) => ({ id: 'phone:' + counter, taskId: 'task', field, value, version: { time: Date.now(), deviceId: 'phone', counter } }); // NEW
    const report = await sendActions('observation-actions', [action(3, 'alert', { type: 'post', alertId: 'leaf-damage', text: 'Leaf damage', observedAt: Date.now(), photos: [] }), action(4, 'alert', { type: 'createTask', alertId: 'leaf-damage', boardId, title: 'Inspect leaf damage', assigneeId: '' })]); // CHANGE: this fixture has no linked board member, so the production command creates unassigned follow-up work.
    const reportDiagram = inspectDiagram(report.xml), reportReceipts = reportDiagram.cells.flatMap(cell => JSON.parse(cell.node.getAttribute('trellis_field_acknowledgments_json') || '[]')), linkedTaskId = reportReceipts.find(receipt => receipt.id === 'phone:4')?.result?.linkedTaskId; assert.ok(linkedTaskId, JSON.stringify(reportReceipts)); // NEW
    const comment = globalThis.TrellisPermissionCore.parseComments(reportDiagram.cells.find(cell => cell.id === 'task').node.getAttribute('trellis_comments_json'))[0], baseline = JSON.stringify({ ...comment, photos: [] }); // NEW
    const finished = await sendActions('completion-actions', [action(5, 'alert', { type: 'deleteTask', alertId: 'leaf-damage', linkedTaskId, baseline }), action(6, 'alert', { type: 'resolve', alertId: 'leaf-damage', baseline }), action(7, 'progress', { state: 'DONE', completedDay: '2026-12-06',
        ...(withMaterials ? { usage:[{id:'bed',unit:'L',amount:900}] } : {}) })]); // NEW
    const finalDiagram = inspectDiagram(finished.xml), finalTask = finalDiagram.cells.find(cell => cell.id === 'task'); assert.equal(finalDiagram.cells.some(cell => cell.node.getAttribute('trellis_field_object_id') === linkedTaskId), false); assert.equal(finalTask.node.getAttribute('workflow_state'), 'DONE'); assert.equal(finalTask.node.getAttribute('completed'), '2026-12-06'); // NEW
    const finalReceipts = finalDiagram.cells.flatMap(cell => JSON.parse(cell.node.getAttribute('trellis_field_acknowledgments_json') || '[]')); for (const id of ['phone:3', 'phone:4', 'phone:5', 'phone:6', 'phone:7']) assert.equal(finalReceipts.find(receipt => receipt.id === id)?.status, 'applied', id); t.diagnostic('Observation, follow-up task creation/removal, resolution and completion committed through production commands.'); // NEW
    if (withMaterials) {
        await engine.tick();
        const after = await inventory();
        assert.equal(after.materials[0].quantity,-230);
        assert.equal(after.history.filter(r=>r.action === 'usage').length,1);
        await material('receipt',{id:'bags',received:680},'last-nine-bags');
        assert.equal((await inventory()).materials[0].quantity,130);
    }
    const revoked = await I.sign({ schema: 1, id: 'phone-removed', identityId: 'identity', kind: 'remove-device', author: 'desktop', parents: ['provider-added'], publicAuthority: 1, privateEventHash: 'd'.repeat(64), deviceId: 'phone' }, desktop.privateKey); // NEW
    const freshSubscription = await I.sign({ ...subscription.payload, id: 'subscription-revoked', identityProof: { ...identityProof, records: [...identityProof.records, revoked] } }, desktop.privateKey); freshSubscription.transportProof = await transport.sign({ version: 1, kind: 'field-subscription-identity', shareId: canvas.shareId, identityId: 'identity', identityDeviceId: 'desktop', requestHash: digest(canonical(freshSubscription)) }); // NEW
    await engine.subscribe(freshSubscription); await engine.tick(); assert.equal(engine.status()[0].state, 'ready', JSON.stringify(engine.status())); const fenced = await store.snapshot(); assert.equal(fenced.fieldIdentityAuthorities.identity.records.some(record => record.payload.id === 'phone-removed'), true); // NEW
    await writeAtomic(path.join(canvas.folderPath, '.trellis/field-subscriptions/identity.json'), JSON.stringify(subscription)); // NEW: replay the older valid subscription through transport rather than the local subscribe API.
    const afterReplay = await sendActions('removed-phone-update', [action(8, 'annotation', 'This revoked edit must never commit')]); assert.equal(afterReplay.sequence, fenced.sequence); assert.equal(inspectDiagram(afterReplay.xml).cells.find(cell => cell.id === 'task').node.getAttribute('card_note'), 'Prepared on my computer'); t.diagnostic('Accepted device revocation survives a replayed subscription and rejects later phone edits.'); // NEW
    await store.checkpoint(); await store.flush(); const reopened = createCollaborationStore(parameters), restored = await reopened.snapshot(); assert.equal(restored.sequence, fenced.sequence); assert.deepEqual(restored.fieldIdentityAuthorities, fenced.fieldIdentityAuthorities); await reopened.flush(); t.diagnostic('Checkpoint reopening retained the accepted device authority.');
    if (withMaterials) {
        const reloaded = await inventory(reopened);
        assert.equal(reloaded.materials[0].quantity,130);
        assert.equal(reloaded.orders[0].state,'received');
        assert.equal(reloaded.history.filter(r=>r.action === 'usage').length,1);
    } // NEW



}); // NEW
