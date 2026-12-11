import { readRegistrations } from './helpers/project-registry.mjs'; // NEW
import { cleanupRuntimeServices, runtimeOperation, waitForRuntime } from './helpers/runtime-lifecycle.mjs'; // CHANGE
// NEW: Opt-in smoke test using the actual pinned binary, isolated from the user's profile.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { XMLSerializer } from '@xmldom/xmldom'; // CHANGE
import { spawn } from 'node:child_process'; // CHANGE
import { createSyncthingService } from '../src/main/trellis-syncthing-service.js';
import { inspectDiagram, parseXml } from '../src/main/trellis-share-protocol.js'; // CHANGE
import { referenceCore as C } from '../src/main/trellis-reference-database.js'; // CHANGE

async function eventually(check, timeout = 60000) {
    const deadline = Date.now() + timeout;
    let lastError;
    while (Date.now() < deadline) {
        try { if (await check()) return; } catch (err) { lastError = err; }
        await new Promise(resolve => setTimeout(resolve, 500));
    }
    throw lastError || new Error('Real Syncthing transfer did not converge before the timeout.');
}

test('bundled Syncthing generates a private identity, starts its API, registers a folder, and stops', { skip: process.env.TRELLIS_SYNCTHING_RUNTIME_TEST !== '1', timeout: 45000 }, async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-syncthing-runtime-'));
    const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const service = createSyncthingService({ userDataPath: path.join(root, 'profile'), documentsPath: path.join(root, 'documents'), binaryRoot: path.join(project, 'vendor', 'syncthing'), setStartup: async () => {}, onLifecycle: event => t.diagnostic('NATIVE_LIFECYCLE: ' + JSON.stringify(event)) }); // CHANGE
    const priorStops = []; t.after(() => cleanupRuntimeServices([service], root, { priorStops })); // CHANGE
    const started = await service.start();
    assert.match(started.deviceId, /^[A-Z2-7-]{63}$/);
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_history_id="runtime-diagram" trellis_users_json="{&quot;usersEnabled&quot;:true,&quot;users&quot;:[{&quot;id&quot;:&quot;admin&quot;,&quot;name&quot;:&quot;Admin&quot;,&quot;admin&quot;:true}]}"><mxCell parent="0"/></object></root></mxGraphModel>';
    const source = path.join(root, 'Runtime.drawio');
    await fs.writeFile(source, xml);
    service.setContext(1, { diagramPath: source, diagramId: 'runtime-diagram', userId: 'admin' });
    const canvas = await service.setupCanvas(1, { diagramPath: source, diagramId: 'runtime-diagram', xml });
    assert.equal(canvas.managed, true);
    await service.poll();
    assert.notEqual(service.listStatus()[0].state, 'unavailable');
    const stopped = service.stop(); priorStops.push({ label: 'stop registered native folder', promise: stopped }); assert.deepEqual(await stopped, { ok: true, forced: false }); // CHANGE
    assert.equal(service.listStatus()[0].state, 'unavailable');
});

test('a gardener recipe save reaches the coordinator and is verified by both Syncthing peers', { skip: process.env.TRELLIS_SYNCTHING_RUNTIME_TEST !== '1', timeout: 180000 }, async t => { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-recipe-runtime-')); // CHANGE
    const binaryRoot = fileURLToPath(new URL('../vendor/syncthing', import.meta.url)); // CHANGE
    const addresses = new Map(); // CHANGE
    const services = ['owner', 'editor'].map(name => createSyncthingService({ // CHANGE
        capabilities: { peerProposals: true }, // CHANGE: exercise submission in a test project regardless of the release qualification state.
        userDataPath: path.join(root, name, 'profile'), documentsPath: path.join(root, name, 'documents'), binaryRoot, // CHANGE
        setStartup: async () => {}, onListening: ({ deviceId, port }) => addresses.set(deviceId, ['tcp://127.0.0.1:' + port]), // CHANGE
        deviceAddresses: deviceId => addresses.get(deviceId), // CHANGE
        fetch(url, options) { // CHANGE: keep this temporary transport on loopback.
            if (url.endsWith('/rest/config') && options.method === 'PUT') {
                const config = JSON.parse(options.body);
                const listen = config.options.listenAddresses.find(address => address.startsWith('tcp://'));
                Object.assign(config.options, { globalAnnounceEnabled: false, localAnnounceEnabled: false, relaysEnabled: false, natEnabled: false, listenAddresses: [listen.replace('0.0.0.0', '127.0.0.1')] });
                options = { ...options, body: JSON.stringify(config) };
            }
            return globalThis.fetch(url, options);
        } // CHANGE
    })); // CHANGE
    t.after(() => cleanupRuntimeServices(services, root)); // CHANGE
    const [owner, editor] = services, diagramId = 'runtime-recipe-default', kind = 'task_recipe_library_json'; // CHANGE
    const plantId = 1, column = { name: 'plant_id', type: 'INTEGER', pk: 1, notnull: 0, dflt_value: null }; // CHANGE
    const base = C.putCatalog(C.capture({ schema: { Plants: { columns: [column], pk: ['plant_id'], foreignKeys: [] } }, tables: { Plants: [{ plant_id: plantId }] } }), kind, { version: 1, items: [] }); // CHANGE
    const users = { usersEnabled: true, users: [{ id: 'owner', admin: true }, { id: 'editor', email: 'editor@example.org', admin: false }] }; // CHANGE
    const attrs = values => Object.entries(values).map(([key, value]) => `${key}="${String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')}"`).join(' '); // CHANGE
    const xml = `<mxGraphModel><root><mxCell id="0"/><object ${attrs({ id: '1', trellis_history_id: diagramId, trellis_users_json: JSON.stringify(users) })}><mxCell parent="0"/></object>` + // CHANGE
        `<object ${attrs({ id: 'garden', garden_module: '1', trellis_owner_user_id: 'owner', trellis_access_grants_json: JSON.stringify([{ userId: 'editor', preset: 'gardener', capabilities: ['create_plantings', 'manage_own_plantings', 'move_tasks', 'edit_task_details'] }]), [C.ATTR]: JSON.stringify(base) })}><mxCell vertex="1" parent="1"/></object></root></mxGraphModel>`; // CHANGE
    const source = path.join(root, 'Recipe.drawio'); // CHANGE
    await fs.writeFile(source, xml); // CHANGE
    await runtimeOperation('Start isolated Syncthing profiles', () => Promise.all(services.map(service => service.start()))); // CHANGE
    owner.setContext(1, { diagramId, diagramPath: source, userId: 'owner' }); // CHANGE
    const canvas = await runtimeOperation('Create recipe test project', () => owner.setupCanvas(1, { diagramId, diagramPath: source, xml })); // CHANGE
    const invite = await owner.createDeviceInvite(1, { shareId: canvas.shareId, userId: 'editor' }); // CHANGE
    const joined = await editor.joinCanvas({ block: invite.block }); // CHANGE
    await owner.requestMembership(1, { shareId: canvas.shareId, operation: 'approve', reply: joined.reply }); // CHANGE
    await waitForRuntime('Editor downloads the garden', async () => { // CHANGE
        await owner.poll(); await editor.poll(); // CHANGE
        return (await editor.listCanvases()).some(item => item.shareId === canvas.shareId && item.available && !item.pending); // CHANGE
    }); // CHANGE
    editor.setContext(2, { diagramId, diagramPath: joined.diagramPath, userId: 'editor' }); // CHANGE
    const baseXml = await fs.readFile(joined.diagramPath, 'utf8'), state = inspectDiagram(baseXml); // CHANGE
    const garden = state.cells.find(cell => cell.id === 'garden').node; // CHANGE
    const recipe = { id: 'runtime-sow', name: 'Runtime sow', plantId, template: { version: 2, rules: [] } }; // CHANGE
    const scope = { gardenId: 'garden', pageId: '', diagramId }; // CHANGE
    const draft = C.putCatalog(base, kind, { version: 1, items: [recipe] }); // CHANGE
    const proposal = C.proposal(base, draft, 'editor', scope, scope); // CHANGE
    proposal.changes = proposal.changes.filter(change => !change.dependency); // CHANGE
    const items = proposal.changes.map(change => change.entityId), { store } = C.review(base, proposal, items); // CHANGE
    const pointer = C.registerSnapshot(store), decision = { id: C.uuid(), kind: 'save-defaults', proposalId: proposal.id, actor: 'editor', items, status: 'accepted', before: base.current, after: store.current }; // CHANGE
    garden.setAttribute(C.ATTR, JSON.stringify(pointer)); // CHANGE
    garden.setAttribute(C.PROPOSALS, JSON.stringify({ version: 1, requests: [proposal], decisions: [decision] })); // CHANGE
    garden.setAttribute(kind, JSON.stringify(C.operationalOverlay(kind, C.catalog(store, kind)))); // CHANGE
    let poll = null; // CHANGE
    const timer = setInterval(() => { if (!poll) poll = owner.poll().catch(() => {}).finally(() => { poll = null; }); }, 500); // CHANGE
    try { // CHANGE
        const saved = await runtimeOperation('Editor submits the recipe and receives acceptance', () => editor.collaborationAction(2, { shareId: canvas.shareId, kind: 'save', baseXml, xml: state.document.serialize(), references: { [pointer.digest]: store } })); // CHANGE
        assert.equal(saved.ok, true, saved.reason); // CHANGE
    } finally { clearInterval(timer); await poll; } // CHANGE
    for (const [service, caller] of [[owner, 1], [editor, 2]]) { // CHANGE
        const view = await service.collaborationAction(caller, { shareId: canvas.shareId, kind: 'open-view' }); // CHANGE
        const accepted = inspectDiagram(view.xml).cells.find(cell => cell.id === 'garden').node; // CHANGE
        assert.deepEqual(JSON.parse(accepted.getAttribute(C.ATTR)), pointer); // CHANGE
        assert.equal(JSON.parse(accepted.getAttribute(C.PROPOSALS)).decisions.filter(item => item.kind === 'save-defaults').length, 1); // CHANGE
        assert.deepEqual(C.catalog(view.collaboration.references.snapshots[pointer.digest], kind).items, [recipe]); // CHANGE
    } // CHANGE
}); // CHANGE

test('mixed profiles disable preconfigured legacy folders and retain local files across native restart and resume', { skip: process.env.TRELLIS_SYNCTHING_RUNTIME_TEST !== '1', timeout: 90000 }, async t => { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-local-only-runtime-')), project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'); // CHANGE
    const profile = path.join(root, 'profile'), directory = path.join(profile, 'trellis-sharing'), documents = path.join(root, 'documents'), launches = [], services = [], priorStops = []; // CHANGE
    const options = { userDataPath: profile, documentsPath: documents, binaryRoot: path.join(project, 'vendor', 'syncthing'), setStartup: async () => {}, onLifecycle: event => t.diagnostic('MIXED_LIFECYCLE: ' + JSON.stringify(event)), spawn(binary, args, settings) { launches.push(args); return spawn(binary, args, settings); } }; // CHANGE
    t.after(() => cleanupRuntimeServices(services, root, { priorStops })); // CHANGE
    const first = createSyncthingService(options); services.push(first); // CHANGE
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_history_id="mixed-diagram" trellis_users_json="{&quot;usersEnabled&quot;:true,&quot;users&quot;:[{&quot;id&quot;:&quot;admin&quot;,&quot;admin&quot;:true}]}"><mxCell parent="0"/></object></root></mxGraphModel>'; // CHANGE
    first.setContext(1, { diagramId: 'mixed-diagram', userId: 'admin' }); const current = await first.setupCanvas(1, { diagramId: 'mixed-diagram', xml }), firstStop = first.stop(); priorStops.push({ label: 'stop original mixed profile', promise: firstStop }); assert.deepEqual(await firstStop, { ok: true, forced: false }); // CHANGE
    const folderPath = path.join(documents, 'Trellis', 'Shared Canvases', 'old-garden'), old = { shareId: 'old-garden', diagramId: 'mixed-diagram', protocolVersion: 1, folderId: 'trellis-old-garden', folderPath, filename: 'Old.drawio', diagramPath: path.join(folderPath, 'Old.drawio'), label: 'Retained old garden' }; // CHANGE
    await fs.mkdir(folderPath, { recursive: true }); await fs.writeFile(old.diagramPath, xml); // CHANGE
    const registryFile = path.join(directory, 'canvases.json'), saved = await readRegistrations(registryFile); saved.push(old); await fs.writeFile(registryFile, JSON.stringify(saved)); // CHANGE
    const configFile = path.join(directory, 'syncthing', 'config.xml'), config = parseXml(await fs.readFile(configFile, 'utf8')); // CHANGE
    const oldFolder = Array.from(config.getElementsByTagName('folder')).find(node => node.getAttribute('id') === current.folderId).cloneNode(true); // CHANGE
    oldFolder.setAttribute('id', old.folderId); oldFolder.setAttribute('path', old.folderPath); oldFolder.setAttribute('paused', 'false'); config.documentElement.appendChild(oldFolder); // CHANGE
    await fs.writeFile(configFile, new XMLSerializer().serializeToString(config)); // CHANGE
    const reopened = createSyncthingService(options); services.push(reopened); // CHANGE
    assert.equal((await reopened.shareInfo({ diagramPath: old.diagramPath })).localOnly, true); assert.equal(launches.filter(args => args[0] === 'serve').length, 1); // CHANGE
    const noOldFolder = async () => { const document = parseXml(await fs.readFile(configFile, 'utf8')); const ids = Array.from(document.getElementsByTagName('folder')).map(node => node.getAttribute('id')); return !ids.includes(old.folderId) && ids.includes(current.folderId); }; // CHANGE
    await reopened.start(); await eventually(noOldFolder, 30000); // CHANGE
    await reopened.setPaused({ paused: true }); await reopened.setPaused({ paused: false }); await eventually(noOldFolder, 30000); // CHANGE
    const reopenedStop = reopened.stop(); priorStops.push({ label: 'restart mixed profile', promise: reopenedStop }); assert.deepEqual(await reopenedStop, { ok: true, forced: false }); await reopened.start(); await eventually(noOldFolder, 30000); // CHANGE
    assert.ok(launches.filter(args => args[0] === 'serve').every(args => args.includes('--paused'))); // CHANGE
    assert.equal(await fs.readFile(old.diagramPath, 'utf8'), xml); assert.deepEqual((await readRegistrations(registryFile)).find(canvas => canvas.shareId === old.shareId), old); // CHANGE
}); // CHANGE

test('native peers preserve independent signed saves while the coordinator is offline and accept them after takeover', { skip: process.env.TRELLIS_SYNCTHING_RUNTIME_TEST !== '1', timeout: 180000 }, async t => { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-collaboration-mesh-')); // NEW
    const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), addresses = new Map(); // NEW
    const services = ['coordinator', 'alice', 'bob'].map(name => createSyncthingService({ userDataPath: path.join(root, name, 'profile'), documentsPath: path.join(root, name, 'documents'), binaryRoot: path.join(project, 'vendor', 'syncthing'), setStartup: async () => {}, onLifecycle: entry => t.diagnostic('MESH_LIFECYCLE: ' + JSON.stringify({ peer: name, ...entry })), onListening: ({ deviceId, port }) => addresses.set(deviceId, ['tcp://127.0.0.1:' + port]), deviceAddresses: id => addresses.get(id) || ['dynamic'] })); // CHANGE: retain per-peer exit phases without altering lifecycle semantics.
    const priorStops = []; t.after(() => cleanupRuntimeServices(services, root, { priorStops })); // CHANGE
    const [a, b, c] = services; for (const service of services) await service.start(); // NEW
    const users = ['admin', 'alice', 'bob'].map(id => ({ id, name: id, email: id + '@example.org', admin: true })); // NEW
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_history_id="mesh-v2" trellis_users_json="' + JSON.stringify({ usersEnabled: true, users, invites: [] }).replace(/"/g, '&quot;') + '"><mxCell parent="0"/></object><object id="bed-a" label="Bed A" trellis_owner_user_id="alice"><mxCell vertex="1" parent="1"/></object><object id="bed-b" label="Bed B" trellis_owner_user_id="bob"><mxCell vertex="1" parent="1"/></object></root></mxGraphModel>'; // NEW
    const source = path.join(root, 'Community.drawio'); await fs.writeFile(source, xml); a.setContext(1, { diagramPath: source, diagramId: 'mesh-v2', userId: 'admin' }); // NEW
    const shared = await a.setupCanvas(1, { diagramPath: source, diagramId: 'mesh-v2', xml, protocolVersion: 6 }); // CHANGE
    const invitedB = await a.createDeviceInvite(1, { shareId: shared.shareId, userId: 'alice' }), joinedB = await b.joinCanvas({ block: invitedB.block }); // NEW
    const invitedC = await a.createDeviceInvite(1, { shareId: shared.shareId, userId: 'bob' }), joinedC = await c.joinCanvas({ block: invitedC.block }); // NEW
    await a.requestMembership(1, { shareId: shared.shareId, operation: 'approve', reply: joinedB.reply }); await a.requestMembership(1, { shareId: shared.shareId, operation: 'approve', reply: joinedC.reply }); // NEW
    await eventually(async () => { for (const service of services) await service.poll(); return (await fs.readFile(joinedB.diagramPath, 'utf8')) === shared.xml && (await fs.readFile(joinedC.diagramPath, 'utf8')) === shared.xml; }); // NEW
    b.setContext(2, { diagramPath: joinedB.diagramPath, diagramId: 'mesh-v2', userId: 'alice' }); c.setContext(3, { diagramPath: joinedC.diagramPath, diagramId: 'mesh-v2', userId: 'bob' }); // NEW
    const coordinatorStop = a.stop(); priorStops.push({ label: 'offline coordinator before peer saves', promise: coordinatorStop }); assert.deepEqual(await coordinatorStop, { ok: true, forced: false }); // CHANGE
    const activityTarget = JSON.stringify(['', 'bed-a']), deliveryStarted = performance.now(); // NEW
    await c.activityAction(3, { shareId: shared.shareId, kind: 'snapshot' }); // NEW
    assert.equal((await b.activityAction(2, { shareId: shared.shareId, kind: 'claim', targets: [activityTarget], pending: [activityTarget], revision: 1 })).ok, true); // NEW
    const heartbeat = setInterval(() => { b.activityAction(2, { shareId: shared.shareId, kind: 'publish', pending: [activityTarget], revision: 1 }).catch(() => {}); }, 5000); // NEW
    try { await eventually(async () => { const state = (await c.activityAction(3, { shareId: shared.shareId, kind: 'snapshot' })).collaboration; return state.holds.some(hold => hold.key === activityTarget && hold.userId === 'alice') && state.pendingChanges.some(change => change.userId === 'alice' && change.online && change.targets.includes(activityTarget)); }); } finally { clearInterval(heartbeat); } // NEW
    t.diagnostic('Independent signed activity through real Syncthing (including fresh heartbeat confirmation): ' + (performance.now() - deliveryStarted).toFixed(0) + ' ms; no content poll required.'); // NEW
    await b.activityAction(2, { shareId: shared.shareId, kind: 'release', targets: [activityTarget] }); // NEW
    const aliceSave = { shareId: shared.shareId, kind: 'save', proposalId: 'mesh-alice-save', baseXml: shared.xml, xml: shared.xml.replace('Bed A', 'Alice changed A') }, bobSave = { shareId: shared.shareId, kind: 'save', proposalId: 'mesh-bob-save', baseXml: shared.xml, xml: shared.xml.replace('Bed B', 'Bob changed B') }; // CHANGE
    const queued = await Promise.all([b.collaborationAction(2, aliceSave), c.collaborationAction(3, bobSave)]); // CHANGE
    for (const result of queued) assert.ok(result.ok || result.code === 'PEER_PENDING', JSON.stringify(result)); // CHANGE: offline proposals are durable intent until an eligible successor accepts them.
    await eventually(async () => { await b.poll(); await c.poll(); const bx = await fs.readFile(joinedB.diagramPath, 'utf8'), cx = await fs.readFile(joinedC.diagramPath, 'utf8'); return bx === cx && bx.includes('Alice changed A') && bx.includes('Bob changed B'); }); // NEW
    assert.equal(a.listStatus()[0].state, 'unavailable'); // NEW
    assert.equal((await b.collaborationAction(2, aliceSave)).duplicate, true); assert.equal((await c.collaborationAction(3, bobSave)).duplicate, true); // CHANGE: convergence must retain exact accepted receipts for both original signed submissions.
}); // NEW

/** Native transport must deliver departure receipts before severing the departing peer. */ // NEW
test('gated project lifecycle hands coordination to a real connected peer and admits a later device', { skip: process.env.TRELLIS_SYNCTHING_RUNTIME_TEST !== '1', timeout: 180000 }, async t => { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-project-lifecycle-runtime-')), project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), addresses = new Map(); // NEW
    const services = ['owner', 'successor', 'later'].map(name => createSyncthingService({ userDataPath: path.join(root, name, 'profile'), documentsPath: path.join(root, name, 'documents'), binaryRoot: path.join(project, 'vendor/syncthing'), setStartup: async () => {}, onListening: ({ deviceId, port }) => addresses.set(deviceId, ['tcp://127.0.0.1:' + port]), deviceAddresses: id => addresses.get(id) || ['dynamic'] })); // NEW
    t.after(() => cleanupRuntimeServices(services, root)); // CHANGE
    const [a, b, c] = services; await a.start(); await b.start(); await c.start(); // NEW
    const users = [{ id: 'owner', name: 'Owner', email: 'owner@example.test', admin: true, portableIdentityId: 'owner-identity' }, { id: 'successor', name: 'Successor', email: 'successor@example.test', admin: false, portableIdentityId: 'successor-identity' }]; // NEW
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_history_id="lifecycle-runtime" trellis_users_json="' + JSON.stringify({ usersEnabled: true, users, invites: [] }).replace(/"/g, '&quot;') + '"><mxCell parent="0"/></object><object id="bed" label="Retained bed" trellis_access_user_ids_json="[&quot;successor&quot;]" trellis_owner_user_id="owner"><mxCell vertex="1" parent="1"/></object></root></mxGraphModel>'; // NEW
    a.setContext(1, { diagramId: 'lifecycle-runtime', userId: 'owner' }); const created = await a.setupCanvas(1, { diagramId: 'lifecycle-runtime', xml, protocolVersion: 6 }); // CHANGE
    const invite = await a.createDeviceInvite(1, { shareId: created.shareId, userId: 'successor' }), joined = await b.joinCanvas({ block: invite.block }); // NEW
    await a.requestMembership(1, { shareId: created.shareId, operation: 'approve', reply: joined.reply }); // NEW
    const leaving = { shareId: created.shareId, userId: 'owner', identityId: 'owner-identity', successorUserId: 'successor' }; // NEW
    await eventually(async () => { await a.poll(); await b.poll(); const eligibility = await a.projectActions(leaving); if (!eligibility.canLeave) throw new Error('Departure eligibility: ' + JSON.stringify({ eligibility, owner: a.listStatus(), successor: b.listStatus() })); return true; }); // CHANGE // NEW
    await a.leaveProject(leaving); let receipt; // NEW
    await eventually(async () => { // CHANGE
        await a.poll(); await b.poll(); receipt = await a.leaveProject(leaving); // CHANGE
        if (!receipt.complete) throw new Error('Departure acknowledgement pending: ' + JSON.stringify({ receipt, owner: a.listStatus(), successor: b.listStatus() })); // CHANGE
        return true; // CHANGE
    }, 90000); // CHANGE
    assert.equal(receipt.receipt.payload.type, 'departure-finalized'); const successor = await b.shareInfo({ diagramPath: joined.diagramPath }); // NEW
    assert.notEqual(successor.coordinatorDeviceId, created.coordinatorDeviceId); // NEW
    await a.applyProjectLifecycle({ ...leaving, operation: 'left', recordId: 'native-retirement' }); await assert.rejects(fs.access(created.diagramPath)); // NEW
    const snapshot = inspectDiagram(await fs.readFile(joined.diagramPath, 'utf8')); assert.equal(snapshot.store.users.find(u => u.id === 'owner').disabled, true); assert.equal(snapshot.store.users.find(u => u.id === 'successor').admin, true); // NEW
    b.setContext(1, { diagramPath: joined.diagramPath, diagramId: 'lifecycle-runtime', userId: 'successor' }); // NEW
    const laterInvite = await b.createDeviceInvite(1, { shareId: created.shareId, userId: 'successor' }), later = await c.joinCanvas({ block: laterInvite.block }); // NEW
    await b.requestMembership(1, { shareId: created.shareId, operation: 'approve', reply: later.reply }); // NEW
    await eventually(async () => { await b.poll(); await c.poll(); return (await c.listCanvases())[0].available && !c.listStatus()[0].pending; }); // NEW
    assert.equal(inspectDiagram(await fs.readFile(later.diagramPath, 'utf8')).store.users.find(u => u.id === 'successor').admin, true); // NEW
    t.diagnostic('Native lifecycle v3: signed handover, delivered final receipt, departing files retired, later device verified original genesis.'); // CHANGE
}); // NEW
