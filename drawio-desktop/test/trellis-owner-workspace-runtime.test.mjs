/** Fresh native owner-workspace verification. Fixtures establish projects, membership and crop definitions, not trades. */ // CHANGE
import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import path from 'node:path'; // CHANGE
import os from 'node:os'; // CHANGE
import { fileURLToPath } from 'node:url'; // CHANGE
import { createInventoryService } from '../src/main/trellis-inventory-service.js';
import { permissions } from '../src/main/trellis-permission-policy.js';
import { createSyncthingService } from '../src/main/trellis-syncthing-service.js'; // CHANGE
import { inspectDiagram, canonical } from '../src/main/trellis-share-protocol.js'; // CHANGE
import { referenceCore as R } from '../src/main/trellis-reference-database.js'; // CHANGE
import { loopbackPeer, cleanupRuntimeServices, runtimeOperation, waitForRuntime } from './helpers/runtime-lifecycle.mjs'; // CHANGE
const escape = value => String(typeof value === 'object' ? canonical(value) : value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;'); // CHANGE
const cell = (id, parent, attrs) => '<object id="' + id + '" ' + Object.entries(attrs).map(([key, value]) => key + '="' + escape(value) + '"').join(' ') + '><mxCell vertex="1" parent="' + parent + '"/></object>'; // CHANGE

async function ownerPeers(t, shared) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-owner-runtime-')), project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), addresses = new Map(), services = []; // CHANGE
    t.after(() => cleanupRuntimeServices(services, root)); // CHANGE
    const options = name => ({ capabilities: { peerProposals: true, handoff: true, takeover: true, communities: true, backup: true }, userDataPath: path.join(root, name, 'profile'), documentsPath: path.join(root, name, 'documents'), binaryRoot: path.join(project, 'vendor', 'syncthing'), setStartup: async () => {}, ...loopbackPeer(addresses) }); // CHANGE
    const coordinator = createSyncthingService(options('alice')); let peer = createSyncthingService(options('bob')); services.push(coordinator, peer); // CHANGE
    for (const [index, service] of services.entries()) await runtimeOperation('start owner peer ' + index, () => service.start()); // CHANGE
    const references = R.capture({ schema: { Plants: { columns: [{ name: 'plant_id', type: 'INTEGER', pk: 1 }, { name: 'plant_name', type: 'TEXT', pk: 0 }], pk: ['plant_id'], foreignKeys: [] } }, tables: { Plants: [{ plant_id: 1, plant_name: 'Tomato' }] } }), cropRef = Object.keys(references.bindings)[0]; // CHANGE
    const users = { usersEnabled: true, ...(shared ? { projectOwnership: 1 } : {}), users: [{ id: 'alice', name: 'Alice', admin: true, portableIdentityId: 'alice-identity' }, { id: 'bob', name: 'Bob', email: 'bob@example.org', admin: true, portableIdentityId: 'bob-identity' }], invites: [] }; // CHANGE
    if (shared) users.users[1].admin = false;
    const grants = (shared ? ['alice', 'bob'] : ['bob']).map(userId =>
        ({ userId, preset: 'gardener', capabilities: permissions.grantCapabilities('gardener') }));
    const garden = (id, owner, task) => cell(id, '1', { garden_module: '1', ...(shared ? {} : { trellis_owner_user_id: owner }), trellis_references_json: references, trellis_access_grants_json: grants }) + (task ? cell('planting', 'garden', { tiler_group: '1', trellis_owner_user_id: 'alice', plant_id: '1', plant_count: '10', sow_date: '2026-06-01' }) + cell('task', 'garden', { kanban_card: '1', linkedTo: 'planting', task_type_id: 'direct_sowing', scheduler_task_key: 'sow', start: '2026-06-01' }) : ''); // CHANGE
    const xml = '<mxfile><diagram id="north"><mxGraphModel><root><mxCell id="0"/>' + cell('1', '0', { trellis_history_id: 'owner-runtime', trellis_users_json: users }) + garden('garden', 'alice', true) + garden('south', 'alice', false) + garden('bob', 'bob', false) + '</root></mxGraphModel></diagram></mxfile>', source = path.join(root, 'Garden.drawio'); await fs.writeFile(source, xml); // CHANGE
    coordinator.setContext(1, { diagramPath: source, diagramId: 'owner-runtime', userId: 'alice' }); // CHANGE
    const canvas = await runtimeOperation('create managed owner project', () => coordinator.setupCanvas(1, { diagramPath: source, diagramId: 'owner-runtime', xml, protocolVersion: 6 })); // CHANGE
    const invitation = await coordinator.createDeviceInvite(1, { shareId: canvas.shareId, userId: 'bob' }), joined = await peer.joinCanvas({ block: invitation.block }); // CHANGE
    await coordinator.requestMembership(1, { shareId: canvas.shareId, operation: 'approve', reply: joined.reply }); // CHANGE
    await waitForRuntime('approved workspace peer', async () => { await coordinator.poll(); await peer.poll(); return peer.listStatus().some(status => status.shareId === canvas.shareId && !status.pending) && await fs.stat(joined.diagramPath).then(stat => stat.isFile()).catch(() => false); }); // CHANGE
    peer.setContext(2, { diagramPath: joined.diagramPath, diagramId: 'owner-runtime', userId: 'bob' }); // CHANGE
    return { root, xml, services, coordinator, peer, options, canvas, joined, cropRef };
}

test('a shared project owner transfers seeds across different sync hosts and resumes a lost reply', {
    skip: process.env.TRELLIS_SYNCTHING_RUNTIME_TEST !== '1', timeout: 300000
}, async t => {
    const { root, xml, coordinator, peer, canvas, cropRef } = await ownerPeers(t,true);
    const { shareId } = canvas;
    const createStock = async (host,caller,shareId,seeds) => {
        const base = await host.workspaceAction(caller,{shareId});
        await host.workspaceAction(caller,{shareId,operationId:'start-seeds',baseRevision:base.revision,
            command:{kind:'seeds.save',items:[{cropRef,seeds,unit:'seed',seedsPerUnit:1}]}});
    };
    await createStock(coordinator,1,shareId,100);
    const current = await coordinator.collaborationAction(1,{shareId,kind:'history-state'});
    const parsed = inspectDiagram(current.xml);
    parsed.store.users.find(r => r.id === 'bob').admin = true;
    parsed.cells.find(c => c.node.hasAttribute('trellis_users_json')).node.setAttribute('trellis_users_json',JSON.stringify(parsed.store));
    const promotion = await coordinator.collaborationAction(1,{shareId,kind:'save',proposalId:'make-bob-owner',
        usersPolicyAction:true,baseXml:current.xml,xml:parsed.document.serialize()});
    assert.equal(promotion.ok,true,promotion.reason);
    await waitForRuntime('source approval reaches Bob',async () => {
        await coordinator.poll(); await peer.poll();
        try { return (await peer.workspaceAction(2,{shareId})).value.seeds.items[0].seeds === 100; } catch { return false; }
    },90000);
    const target = inspectDiagram(xml.replaceAll('owner-runtime','receiver'));
    target.store.users.find(r=>r.id === 'bob').admin = true;
    target.cells.find(c => c.node.hasAttribute('trellis_users_json')).node.setAttribute('trellis_users_json',JSON.stringify(target.store));
    const diagramPath = path.join(root,'Receiver.drawio'), contents = target.document.serialize();
    await fs.writeFile(diagramPath,contents);
    peer.setContext(3,{diagramPath,diagramId:'receiver',userId:'bob'});
    const receiver = await peer.setupCanvas(3,{diagramPath,diagramId:'receiver',xml:contents,protocolVersion:6});
    await createStock(peer,3,receiver.shareId,10);
    const login = {identityId:'bob-identity',generation:1};
    let lost = false;
    const daemon = {...peer,workspaceAction:async (...args) => {
        const result = await peer.workspaceAction(...args);
        if (!lost && args[1].command?.action === 'send') { lost = true; throw Error('lost debit reply'); }
        return result;
    }};
    const api = createInventoryService({identities:{session:()=>login,requireSession:async()=>{}},
        library:{communitySource:async (_,id)=>({daemon,entry:{workerId:'bob',shareId:id === 'receiver' ? receiver.shareId : shareId}})}});
    const garden = {diagramId:'receiver',ownerIdentityId:login.identityId};
    const {revision} = await api.procurementRead({garden,year:2026});
    const input = {garden,year:2026,baseRevision:revision,data:{from:'owner-runtime'}};
    const preview = await api.procurementCommand({...input,action:'transfer.preview'});
    const seed = preview.offers.find(o=>o.section === 'seeds');
    assert.equal(seed.available,90);
    const request = {...input,action:'transfer.confirm',data:{...input.data,requestId:'once',sourceRevision:preview.revision,reviewRevision:preview.reviewRevision,lines:[{id:seed.id,quantity:20}]}};
    const stale = await api.procurementCommand({...request,data:{...request.data,sourceRevision:'older'}});
    assert.equal(stale.state,'review');
    assert.equal(stale.offers.find(o=>o.section === 'seeds').available,90);
    assert.equal((await api.procurementRead({garden,year:2026})).transfers.length,0);
    await assert.rejects(api.procurementCommand(request),/lost debit reply/);
    await waitForRuntime('both accepted balances settle',async () => {
        await coordinator.poll(); await peer.poll();
        const snapshot = await api.procurementRead({garden,year:2026});
        return snapshot.transfers?.some(r=>r.state === 'received') &&
            (await coordinator.workspaceAction(1,{shareId})).value.seeds.items[0].seeds === 80;
    },90000);
    assert.equal((await api.procurementCommand(request)).state,'received');
    assert.equal((await peer.workspaceAction(3,{shareId:receiver.shareId})).value.seeds.items[0].seeds,30);
});

test('native shared owners transfer synchronization after promotion and continue the same inventory', {
    skip: process.env.TRELLIS_SYNCTHING_RUNTIME_TEST !== '1', timeout: 300000
}, async t => {
    const { root, xml, services, options, joined, coordinator, peer, canvas, cropRef } = await ownerPeers(t, true);
    const { shareId } = canvas;
    const stock = async (service, caller, seeds, operationId) => {
        const base = await service.workspaceAction(caller, { shareId });
        return service.workspaceAction(caller, { shareId, operationId, baseRevision: base.revision,
            command: { kind: 'seeds.save', items: [{ cropRef, seeds, unit: 'seed', seedsPerUnit: 1 }] } });
    };
    const role = async (id, admin) => {
        const { xml } = await coordinator.collaborationAction(1, { shareId, kind: 'history-state' }), parsed = inspectDiagram(xml);
        parsed.store.users.find(user => user.id === id).admin = admin;
        parsed.cells.find(row => row.node.hasAttribute('trellis_users_json')).node.setAttribute('trellis_users_json', JSON.stringify(parsed.store));
        const result = await coordinator.collaborationAction(1, { shareId, kind: 'save', proposalId: 'role-' + id,
            usersPolicyAction: true, baseXml: xml, xml: parsed.document.serialize() });
        assert.equal(result.ok, true, result.reason);
    };
    const status = async (service, caller) => (await service.collaborationAction(caller,
        { shareId, kind: 'coordination', operation: 'status' })).coordination;
    const nurseryPath = path.join(root,'Nursery.drawio'), contents = xml.replaceAll('owner-runtime','nursery');
    await fs.writeFile(nurseryPath,contents);
    coordinator.setContext(3,{diagramPath:nurseryPath,diagramId:'nursery',userId:'alice'});
    const nursery = await coordinator.setupCanvas(3,{diagramPath:nurseryPath,diagramId:'nursery',xml:contents,protocolVersion:6});
    const read = (caller=1) => coordinator.workspaceAction(caller,{shareId:caller === 1 ? shareId : nursery.shareId});
    const material = async (action, data, operationId, caller=1) => {
        const base = await read(caller);
        await coordinator.workspaceAction(caller,{shareId:caller === 1 ? shareId : nursery.shareId,operationId,baseRevision:base.revision,
            command:{kind:'materials',action:'material.'+action,data:{year:2026,...data}}});
    };
    const mulch = {name:'Mulch',unit:'L'};
    await material('add',{...mulch,quantity:200},'garden-stock');
    await material('add',{...mulch,quantity:150},'nursery-stock',3);
    const ref = (await read()).value.supplies.materials[0].id;
    await material('requirement',{ref,id:'bed',method:'manual',rate:1000},'plan-bed');
    const login = {identityId:'alice-identity',generation:1};
    const api = createInventoryService({identities:{session:()=>login,requireSession:async()=>{}},
        library:{communitySource:async (_,id)=>({daemon:coordinator,entry:{workerId:'alice',shareId:id === 'nursery' ? nursery.shareId : shareId}})}});
    const input = {garden:{diagramId:'owner-runtime',ownerIdentityId:login.identityId},year:2026,
        baseRevision:(await read()).revision,data:{from:'nursery'}};
    const preview = await api.procurementCommand({...input,action:'transfer.preview'});
    const item = preview.offers.find(offer=>offer.ref === ref);
    const transfer = await api.procurementCommand({...input,action:'transfer.confirm',data:{...input.data,
        requestId:'mulch',sourceRevision:preview.revision,reviewRevision:preview.reviewRevision,lines:[{id:item.id,quantity:150}]}});
    assert.equal(transfer.ticket.bill.find(r=>r.ref === ref).outstanding,650);
    assert.equal((await read(3)).value.supplies.materials[0].quantity,0);
    const product = {mode:'packaged',unit:'L',size:40,increment:1,minimum:0};
    await material('order',{ref,id:'bags',supplier:'Oak',product,total:680},'order-bags');
    await material('receipt',{ref,id:'bags',received:320},'receive-eight');
    assert.equal((await read()).value.supplies.materials[0].quantity,670);
    const base = await coordinator.collaborationAction(1,{shareId,kind:'history-state'});
    const drawing = inspectDiagram(base.xml);
    const linked = drawing.document.serialize().replace('</root>',cell('mulch-task','garden',{
        kanban_card:'1',title:'Mulch bed',workflow_state:'DONE',completed:'2026-05-21',
        trellis_material_plan_json:[{...mulch,id:'bed',amount:1000}],
        trellis_material_usage_json:[{id:'bed',unit:'L',amount:900}]
    })+'</root>');
    const result = await coordinator.collaborationAction(1,{shareId,kind:'save',proposalId:'use-mulch',baseXml:base.xml,xml:linked});
    assert.equal(result.ok,true,result.reason);
    assert.equal((await read()).value.supplies.materials[0].quantity,-230);
    await material('receipt',{ref,id:'bags',received:680},'receive-nine');
    assert.equal((await read()).value.supplies.materials[0].quantity,130);
    await stock(coordinator, 1, 100, 'starting-stock');
    await role('bob', true);
    await waitForRuntime('current owner has shared stock and confirmed coordinator readiness', async () => {
        await coordinator.poll();
        await peer.poll();
        if (!(await status(coordinator, 1)).canStepDown) return false;
        return (await peer.workspaceAction(2, { shareId })).value.seeds.items[0].seeds === 100;
    }, 90000);
    assert.equal((await peer.workspaceAction(2,{shareId})).value.supplies.materials[0].quantity,130);
    await role('alice', false);
    await waitForRuntime('promoted owner takes over the accepted project', async () => {
        await coordinator.poll();
        await peer.poll();
        return (await status(peer, 2)).self.current;
    }, 120000);
    await peer.poll();
    assert.equal((await peer.workspaceAction(2, { shareId })).value.seeds.items[0].seeds, 100);
    await stock(peer, 2, 80, 'after-transfer');
    assert.equal((await peer.workspaceAction(2, { shareId })).value.seeds.items[0].seeds, 80);
    await assert.rejects(coordinator.workspaceAction(1, { shareId }), /Project Owners/);
    await assert.rejects(api.procurementCommand({...input,action:'transfer.preview'}),/Project Owners|own/);
    assert.equal(peer.listStatus().some(item=>item.shareId === nursery.shareId),false);
    assert.equal((await peer.stop()).ok,true);
    const restarted = createSyncthingService(options('bob')); services.push(restarted);
    await runtimeOperation('restart client after ownership handoff',()=>restarted.start());
    restarted.setContext(2,{diagramPath:joined.diagramPath,diagramId:'owner-runtime',userId:'bob'});
    const final = (await restarted.workspaceAction(2,{shareId})).value.supplies;
    assert.equal(final.materials[0].quantity,130);
    assert.equal(final.orders[0].state,'received');
    assert.equal(final.history.filter(item=>item.action === 'usage').length,1);
    assert.equal(final.transfers[0].state,'received');
});

test('native approved owners keep private shared accounts through peer acceptance, task effects, restart and acknowledged handoff', { skip: process.env.TRELLIS_SYNCTHING_RUNTIME_TEST !== '1', timeout: 300000 }, async t => {
    const { services, coordinator, options, canvas, joined, cropRef, peer: initialPeer } = await ownerPeers(t, false);
    let peer = initialPeer;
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
