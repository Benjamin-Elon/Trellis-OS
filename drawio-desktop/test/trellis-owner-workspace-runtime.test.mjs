/** Fresh native owner-workspace verification. Fixtures establish projects, membership and crop definitions, not trades. */ // CHANGE
import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import path from 'node:path'; // CHANGE
import os from 'node:os'; // CHANGE
import { fileURLToPath } from 'node:url'; // CHANGE
import { createSyncthingService } from '../src/main/trellis-syncthing-service.js'; // CHANGE
import { inspectDiagram, canonical } from '../src/main/trellis-share-protocol.js'; // CHANGE
import { referenceCore as R } from '../src/main/trellis-reference-database.js'; // CHANGE
import { loopbackPeer, cleanupRuntimeServices, runtimeOperation, waitForRuntime } from './helpers/runtime-lifecycle.mjs'; // CHANGE
const escape = value => String(typeof value === 'object' ? canonical(value) : value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;'); // CHANGE
const cell = (id, parent, attrs) => '<object id="' + id + '" ' + Object.entries(attrs).map(([key, value]) => key + '="' + escape(value) + '"').join(' ') + '><mxCell vertex="1" parent="' + parent + '"/></object>'; // CHANGE

test('native approved owners keep private shared accounts through peer acceptance, task effects, restart and acknowledged handoff', { skip: process.env.TRELLIS_SYNCTHING_RUNTIME_TEST !== '1', timeout: 300000 }, async t => { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-owner-runtime-')), project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), addresses = new Map(), services = []; // CHANGE
    t.after(() => cleanupRuntimeServices(services, root)); // CHANGE
    const options = name => ({ capabilities: { peerProposals: true, handoff: true, takeover: true, communities: true, backup: true }, userDataPath: path.join(root, name, 'profile'), documentsPath: path.join(root, name, 'documents'), binaryRoot: path.join(project, 'vendor', 'syncthing'), setStartup: async () => {}, ...loopbackPeer(addresses) }); // CHANGE
    const coordinator = createSyncthingService(options('alice')); let peer = createSyncthingService(options('bob')); services.push(coordinator, peer); // CHANGE
    for (const [index, service] of services.entries()) await runtimeOperation('start owner peer ' + index, () => service.start()); // CHANGE
    const references = R.capture({ schema: { Plants: { columns: [{ name: 'plant_id', type: 'INTEGER', pk: 1 }, { name: 'plant_name', type: 'TEXT', pk: 0 }], pk: ['plant_id'], foreignKeys: [] } }, tables: { Plants: [{ plant_id: 1, plant_name: 'Tomato' }] } }), cropRef = Object.keys(references.bindings)[0]; // CHANGE
    const users = { usersEnabled: true, users: [{ id: 'alice', name: 'Alice', admin: true, portableIdentityId: 'alice-identity' }, { id: 'bob', name: 'Bob', email: 'bob@example.org', admin: true, portableIdentityId: 'bob-identity' }], invites: [] }; // CHANGE
    const garden = (id, owner, task) => cell(id, '1', { garden_module: '1', trellis_owner_user_id: owner, trellis_references_json: references, trellis_access_grants_json: [{ userId: 'bob', preset: 'gardener' }] }) + (task ? cell('planting', 'garden', { tiler_group: '1', trellis_owner_user_id: 'alice', plant_id: '1', plant_count: '10', sow_date: '2026-06-01' }) + cell('task', 'garden', { kanban_card: '1', linkedTo: 'planting', task_type_id: 'direct_sowing', scheduler_task_key: 'sow', start: '2026-06-01' }) : ''); // CHANGE
    const xml = '<mxfile><diagram id="north"><mxGraphModel><root><mxCell id="0"/>' + cell('1', '0', { trellis_history_id: 'owner-runtime', trellis_users_json: users }) + garden('garden', 'alice', true) + garden('south', 'alice', false) + garden('bob', 'bob', false) + '</root></mxGraphModel></diagram></mxfile>', source = path.join(root, 'Garden.drawio'); await fs.writeFile(source, xml); // CHANGE
    coordinator.setContext(1, { diagramPath: source, diagramId: 'owner-runtime', userId: 'alice' }); // CHANGE
    const canvas = await runtimeOperation('create managed owner project', () => coordinator.setupCanvas(1, { diagramPath: source, diagramId: 'owner-runtime', xml, protocolVersion: 6 })); // CHANGE
    const invitation = await coordinator.createDeviceInvite(1, { shareId: canvas.shareId, userId: 'bob' }), joined = await peer.joinCanvas({ block: invitation.block }); // CHANGE
    await coordinator.requestMembership(1, { shareId: canvas.shareId, operation: 'approve', reply: joined.reply }); // CHANGE
    await waitForRuntime('approved workspace peer', async () => { await coordinator.poll(); await peer.poll(); return peer.listStatus().some(status => status.shareId === canvas.shareId && !status.pending) && await fs.stat(joined.diagramPath).then(stat => stat.isFile()).catch(() => false); }); // CHANGE
    peer.setContext(2, { diagramPath: joined.diagramPath, diagramId: 'owner-runtime', userId: 'bob' }); // CHANGE
    let active = false; const timer = setInterval(() => { if (!active) { active = true; coordinator.poll().catch(() => {}).finally(() => { active = false; }); } }, 150); // CHANGE
    try { // CHANGE
        const write = async (service, caller, quantity, operationId) => { const base = await service.workspaceAction(caller, { shareId: canvas.shareId }); return service.workspaceAction(caller, { shareId: canvas.shareId, baseRevision: base.revision, operationId, command: { kind: 'seeds.save', items: [{ cropRef, seeds: quantity, unit: 'seed', seedsPerUnit: 1 }] } }); }; // CHANGE
        await runtimeOperation('Alice shared stock', () => write(coordinator, 1, 100, 'alice-stock')); // CHANGE
        await waitForRuntime('private owner peer editing readiness', async () => { await peer.poll(); return peer.listStatus().some(status => status.shareId === canvas.shareId && status.editingAvailability?.available === true); }); // CHANGE
        await runtimeOperation('Bob peer private stock', () => write(peer, 2, 25, 'bob-stock')); // CHANGE
        const farm={...globalThis.TrellisFulfillmentCore.empty(),pickup:true,area:'Village',revision:1};
        const query={shareId:canvas.shareId,farmSettings:true};
        await runtimeOperation('accept project pickup settings from another administrator',async()=>{
            const base=await peer.workspaceAction(2,query);
            await peer.workspaceAction(2,{...query,baseRevision:base.revision,operationId:'bob-farm',command:{kind:'farm.settings',farm,address:'Private farm gate'}});
            assert.equal((await coordinator.workspaceAction(1,query)).address,'Private farm gate');
            assert.equal((await coordinator.workspaceAction(1,{shareId:canvas.shareId})).address,undefined);
        });
        const recurrence = { frequency: 'monthly', weekday: 1, ordinal: 'last' }; // CHANGE
        const plan = { year: 2026, crops: [{ id: 'tomato', plantId: '1', cropRef, seedsReq: 2 }], csa: { enabled: true, boxesPerWeek: 2, start: '2026-06-01', end: '2026-08-31', recurrence, components: [{ cropId: 'tomato', qty: 1, unit: 'kg' }] } }; // CHANGE
        await runtimeOperation('accept Bob’s private CSA planning calendar', async () => { // CHANGE
            const base = await peer.workspaceAction(2, { shareId: canvas.shareId }); // CHANGE
            await peer.workspaceAction(2, { shareId: canvas.shareId, baseRevision: base.revision, operationId: 'bob-csa-plan', command: { kind: 'plan.publish', year: plan.year, plan } }); // CHANGE
            assert.deepEqual((await peer.workspaceAction(2, { shareId: canvas.shareId })).value.plans['2026'].csa.recurrence, recurrence); // CHANGE
            assert.equal((await coordinator.workspaceAction(1, { shareId: canvas.shareId })).value.plans['2026'], undefined); // CHANGE: other owners remain outside the private plan view.
        }); // CHANGE
        const accepted = await peer.collaborationAction(2, { shareId: canvas.shareId, kind: 'history-state' }), parsed = inspectDiagram(accepted.xml), task = parsed.cells.find(cell => cell.id === 'task'); task.node.setAttribute('completed', '2026-06-01'); task.node.setAttribute('workflow_state', 'DONE'); // CHANGE
        const input = { shareId: canvas.shareId, kind: 'save', proposalId: 'native-complete-task', baseXml: accepted.xml, xml: parsed.document.serialize() }; // CHANGE
        const saved = await runtimeOperation('gardener task and owner deduction', () => peer.collaborationAction(2, input)); assert.equal(saved.ok, true, saved.reason); // CHANGE
        assert.equal((await coordinator.workspaceAction(1, { shareId: canvas.shareId })).value.seeds.items[0].seeds, 90); // CHANGE
        assert.equal((await peer.workspaceAction(2, { shareId: canvas.shareId })).value.seeds.items[0].seeds, 25); // CHANGE
        assert.equal((await peer.collaborationAction(2, input)).ok, true); // CHANGE
        assert.equal((await coordinator.workspaceAction(1, { shareId: canvas.shareId })).value.seeds.items[0].seeds, 90); // CHANGE
        assert.doesNotMatch((await peer.collaborationAction(2, { shareId: canvas.shareId, kind: 'history-state' })).xml, /trellis_seeds_json|plan_year_json|equipment_inventory_json|recurrence/); // CHANGE
        await peer.collaborationAction(2, { shareId: canvas.shareId, kind: 'release' }); // CHANGE
        const completedSnapshot = await coordinator.collaborationAction(1, { shareId: canvas.shareId, kind: 'history-state' }), retired = inspectDiagram(completedSnapshot.xml), retiredTask = retired.cells.find(cell => cell.id === 'task'); // CHANGE
        const taskXml = retiredTask.node.toString(); retiredTask.node.parentNode.removeChild(retiredTask.node); // CHANGE
        const removed = await runtimeOperation('archive the completed native sowing effect', () => coordinator.collaborationAction(1, { shareId: canvas.shareId, kind: 'save', proposalId: 'native-retire-task', baseXml: completedSnapshot.xml, xml: retired.document.serialize() })); assert.equal(removed.ok, true, removed.reason); // CHANGE
        const privateAccount = await coordinator.workspaceAction(1, { shareId: canvas.shareId }); assert.deepEqual(privateAccount.value.seeds.usage, {}); assert.equal(privateAccount.value.seeds.items[0].seeds, 90); // CHANGE
        await coordinator.collaborationAction(1, { shareId: canvas.shareId, kind: 'release' }); // CHANGE
        const stopped = await peer.stop(); assert.equal(stopped.ok, true); peer = createSyncthingService(options('bob')); services.push(peer); // CHANGE
        await runtimeOperation('restart workspace peer', () => peer.start()); peer.setContext(2, { diagramPath: joined.diagramPath, diagramId: 'owner-runtime', userId: 'bob' }); // CHANGE
        await waitForRuntime('owner view after restart', async () => { await peer.poll(); return (await peer.workspaceAction(2, { shareId: canvas.shareId })).value.seeds.items[0].seeds === 25; }); // CHANGE
        assert.deepEqual((await peer.workspaceAction(2, { shareId: canvas.shareId })).value.plans['2026'].csa.recurrence, recurrence); // CHANGE
        assert.equal((await peer.workspaceAction(2,query)).address,'Private farm gate');
        const peerIdentity = await peer.getTransportIdentity(); // CHANGE
        await waitForRuntime('successor reconnection and verified authority', async () => { await peer.poll(); return coordinator.memberConnections().connections[peerIdentity.deviceId]?.connected === true && peer.listStatus().some(status => status.shareId === canvas.shareId && status.editingAvailability?.available === true); }); // CHANGE
        await coordinator.communities.refreshExchangeKeys({ shareId: canvas.shareId }); // CHANGE
        const peerTimer = setInterval(() => peer.poll().catch(() => {}), 150); // CHANGE
        try { const handoff = await runtimeOperation('exact owner-workspace handoff', () => coordinator.handoffCoordinators({ deadline: Date.now() + 45000 }), 55000); assert.equal(handoff.complete, true, JSON.stringify(handoff)); } finally { clearInterval(peerTimer); } // CHANGE
        await runtimeOperation('accepted work after owner-workspace succession', () => write(peer, 2, 30, 'bob-after-handoff')); // CHANGE
        const successorAccount = await peer.workspaceAction(2, { shareId: canvas.shareId }); // CHANGE
        assert.deepEqual(successorAccount.farm,farm);
        assert.equal((await peer.workspaceAction(2,query)).address,'Private farm gate');
        assert.equal(successorAccount.value.seeds.items[0].seeds, 30); // CHANGE
        assert.deepEqual(successorAccount.value.plans['2026'].csa.recurrence, recurrence); // CHANGE
        const inherited = await peer.collaborationAction(2, { shareId: canvas.shareId, kind: 'history-state' }), restored = inspectDiagram(inherited.xml), sourcePage = restored.document.pages[0].doc; // CHANGE
        const fragment = inspectDiagram('<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><object id="garden" garden_module="1"><mxCell vertex="1" parent="1"/></object><object id="planting"><mxCell vertex="1" parent="garden"/></object>' + taskXml + '</root></mxGraphModel>').cells.find(cell => cell.id === 'task').node; // CHANGE
        sourcePage.getElementsByTagName('root')[0].appendChild(sourcePage.importNode(fragment, true)); // CHANGE
        const recovered = await runtimeOperation('successor resolves the archived native task effect', () => peer.collaborationAction(2, { shareId: canvas.shareId, kind: 'save', proposalId: 'native-restore-task', baseXml: inherited.xml, xml: restored.document.serialize() })); assert.equal(recovered.ok, true, recovered.reason); // CHANGE
        await waitForRuntime('original owner balance after archived task restoration', async () => { await coordinator.poll(); const value = (await coordinator.workspaceAction(1, { shareId: canvas.shareId })).value; return value.seeds.items[0].seeds === 90 && Object.values(value.seeds.usage).some(row => row.active); }); // CHANGE
        console.log('RUNTIME_PREREQUISITES:', JSON.stringify({ fixtures: ['identities', 'project', 'membership', 'crop definitions'], provesTrading: false })); // CHANGE
    } finally { clearInterval(timer); while (active) await new Promise(resolve => setTimeout(resolve, 20)); } // CHANGE
}); // CHANGE
