/** Real accepted decisions, encrypted private views and page-qualified planting accounting. */ // CHANGE
import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import os from 'node:os'; // CHANGE
import path from 'node:path'; // CHANGE
import crypto from 'node:crypto'; // CHANGE
import { canonical, digest, inspectDiagram, signRecord } from '../src/main/trellis-share-protocol.js'; // CHANGE
import { createCollaborationStore } from '../src/main/trellis-collaboration-store.js'; // CHANGE
import { requiredCoordinatorExtensions } from '../src/main/trellis-coordinator-policy.js'; // CHANGE
import { createCommunityTransport } from '../src/main/trellis-community-transport.js'; // CHANGE
import { writeAtomic, writeImmutable } from '../src/main/trellis-syncthing-service.js'; // CHANGE
import { referenceCore as R } from '../src/main/trellis-reference-database.js'; // CHANGE
import { createReferenceSnapshots } from '../src/main/trellis-reference-snapshots.js'; // CHANGE
import { workspaceId, workspacePrincipal, applyWorkspaceEffects, createOwnerWorkspaces } from '../src/main/trellis-owner-workspace.js'; // CHANGE
import { createExchangeVault } from '../src/main/trellis-exchange-vault.js'; // CHANGE
import { createOwnerAccountingHistory } from '../src/main/trellis-owner-accounting-history.js'; // CHANGE
import { createExchangeArchive } from '../src/main/trellis-exchange-archive.js'; // CHANGE
import { createProjectTransport } from '../src/main/trellis-project-transport.js'; // CHANGE
import { bindLocalOwner, markManagedProject } from '../src/main/trellis-owner-workspace-import.js'; // CHANGE
import { initializeCopiedSeedInventories } from '../src/main/trellis-seed-effects.js'; // CHANGE
import { createExchangeOrigin } from '../src/main/trellis-exchange-origin.js'; // CHANGE
import { createInventoryService } from '../src/main/trellis-inventory-service.js'; // NEW
import '../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Exchange_Core.js'; // CHANGE
const W = globalThis.TrellisOwnerWorkspaceCore, S = globalThis.TrellisSeedsCore; // CHANGE
const plantDefinitions = R.capture({ schema: { Plants: { columns: [{ name: 'plant_id', type: 'INTEGER', pk: 1 }, { name: 'plant_name', type: 'TEXT', pk: 0 }], pk: ['plant_id'], foreignKeys: [] } }, tables: { Plants: [{ plant_id: 1, plant_name: 'Tomato' }] } }); // CHANGE
const definitions = R.putCatalogBatch(plantDefinitions, { equipment_inventory_json: { version: 1, items: [{ id: 'hoe', name: 'Hoe' }] } }); // CHANGE
const cropRef = Object.keys(definitions.bindings)[0], escape = value => String(typeof value === 'object' ? canonical(value) : value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;'); // CHANGE
const cell = (id, parent, attrs) => '<object id="' + id + '" ' + Object.entries(attrs).map(([key, value]) => key + '="' + escape(value) + '"').join(' ') + '><mxCell vertex="1" parent="' + parent + '"/></object>'; // CHANGE
function diagram(reference, completed = false) { // CHANGE
    const users = { usersEnabled: true, users: [{ id: 'a', name: 'Alice', admin: true, portableIdentityId: 'alice' }, { id: 'b', name: 'Bob', portableIdentityId: 'bob' }] }; // CHANGE
    const garden = (suffix, owner, done) => cell('garden' + suffix, '1', { garden_module: '1', trellis_owner_user_id: owner, trellis_references_json: reference, trellis_access_grants_json: [{ userId: 'b', preset: 'gardener' }] }) // CHANGE
        + cell('planting' + suffix, 'garden' + suffix, { tiler_group: '1', plant_id: '1', plant_count: '10', sow_date: '2026-06-01', trellis_owner_user_id: owner }) // CHANGE
        + cell('task' + suffix, 'garden' + suffix, { kanban_card: '1', linkedTo: 'planting' + suffix, task_type_id: 'direct_sowing', scheduler_task_key: 'sow', start: '2026-06-01', ...(done ? { completed: '2026-06-01', workflow_state: 'DONE' } : {}) }); // CHANGE
    return '<mxfile><diagram id="north"><mxGraphModel><root><mxCell id="0"/>' + cell('1', '0', { trellis_users_json: users }) + garden('', 'a', completed) + garden('-south', 'a', false) + garden('-bob', 'b', false) + '</root></mxGraphModel></diagram></mxfile>'; // CHANGE
} // CHANGE
async function fixture(t, overrides = {}) { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-owner-workspace-')); // CHANGE
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-owner-workspace-')); await fs.rm(root, { recursive: true, force: true }); }); // CHANGE
    const keys = Object.fromEntries(['A', 'B'].map(id => { const pair = crypto.generateKeyPairSync('ed25519'); return [id, { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }]; })); // CHANGE
    const canvas = { protocolVersion: 6, shareId: 'project', diagramId: 'diagram', filename: 'Garden.drawio', folderPath: path.join(root, 'project'), diagramPath: path.join(root, 'project/Garden.drawio'), coordinatorDeviceId: 'A', coordinatorPublicKey: keys.A.publicKey, members: ['A', 'B'].map(id => ({ deviceId: id, userId: id.toLowerCase(), publicKey: keys[id].publicKey })) }; // CHANGE
    let store; const transport = id => createCommunityTransport({ profile: path.join(root, 'encryption-' + id), userDataPath: root, initialize: async () => {}, deviceId: () => id, keys: () => keys[id], known: () => canvas, collaborationStore: () => store, online: () => true, writeAtomic, writeImmutable }); // CHANGE
    const A = transport('A'), B = transport('B'), parameters = { canvas, deviceId: 'A', keys: keys.A, profile: path.join(root, 'private-A'), workspaceTransport: A, writeAtomic, writeImmutable, ...overrides }; // CHANGE
    const create = () => createCollaborationStore(parameters); store = create(); // CHANGE
    const refs = createReferenceSnapshots({ canvas, writeImmutable }), compact = await refs.publish(overrides.seedDefinitions || definitions); // CHANGE
    let initial = diagram(compact); // CHANGE
    if (overrides.seedDefinitions) initial = initial.replaceAll('plant_id="1"', 'plant_id="1" variety_id="1"');
    if (overrides.southDefinitions) { const parsed = inspectDiagram(initial); parsed.cells.find(cell => cell.id === 'garden-south').node.setAttribute('trellis_references_json', JSON.stringify(await refs.publish(overrides.southDefinitions))); initial = parsed.document.serialize(); } // CHANGE
    await store.initialize(initial); // CHANGE
    return { root, canvas, keys, store, create, A, B, reference: compact, parameters, use: value => { store = value; } }; // CHANGE
} // CHANGE
async function command(f, command, id, base) { // CHANGE
    const current = base || await f.store.workspaceRead('inventory', 'a'); // CHANGE
    return f.store.workspaceCommand('inventory', 'a', { command, baseRevision: current.revision }, id, [await f.A.endpoint()]); // CHANGE
} // CHANGE

test('project fulfillment is accepted once across gardens and the pickup address survives private vault replay',async t=>{
    const f=await fixture(t), F=globalThis.TrellisFulfillmentCore;
    const farm={...F.empty(),revision:1,pickup:true,area:'North Buffalo'};
    const mutation={kind:'farm.settings',farm,address:'PRIVATE GATE 1234'};
    await command(f,mutation,'farm-one');
    const state=await f.store.snapshot(), head=state.exchangeRecords['farm-settings'];
    assert.equal(head.revision,1);
    assert.equal(requiredCoordinatorExtensions(state,f.canvas).fulfillment,1);
    assert.doesNotMatch(JSON.stringify(state),/PRIVATE GATE/);
    assert.equal(await f.B.open(head.farmView,'farm-view-'+f.canvas.shareId),null);
    assert.deepEqual((await f.store.workspaceRead('inventory','a')).farm,farm);
    assert.equal((await f.store.workspaceRead('inventory','a')).address,undefined);
    await assert.rejects(command(f,mutation,'farm-stale'),/settings changed/);
    const restarted=f.create();f.use(restarted);
    const account=await restarted.workspaceRead('inventory','a',()=>{},true);
    assert.deepEqual(account.farm,farm);
    assert.equal(account.address,mutation.address);
    const view=createOwnerWorkspaces({canvas:f.canvas,transport:f.A,writeImmutable});
    const member=workspacePrincipal(state,f.canvas,'b','B');
    assert.equal(await view.farmAddress(state,member,'B'),undefined);
    assert.throws(()=>applyWorkspaceEffects(state,state,{kind:'workspace-command',workspace:{scope:member.scope},userId:'b',deviceId:'B'},[head,{type:'owner-workspace',id:workspaceId(member.scope)}],f.canvas),/administrators/);
});

test('one project-owner account shares stock and annual demand across gardens while other scopes remain independent', async t => { // CHANGE
    const f = await fixture(t); // CHANGE
    await command(f, { kind: 'seeds.save', items: [{ cropRef, seeds: 100, unit: 'seed', seedsPerUnit: 1 }] }, 'stock'); // CHANGE
    await command(f, { kind: 'plan.publish', year: 2026, plan: { year: 2026, crops: [{ plantId: '1', cropRef, seedsReq: 30, germRate: 1 }] } }, 'plan'); // CHANGE
    const result = await f.store.workspaceRead('inventory', 'a'); // CHANGE
    assert.equal(result.value.seeds.items[0].seeds, 100); assert.equal(S.requirements(result.value.plans, result.value.seeds, definitions)[S.key({ cropRef })], 30); // CHANGE
    assert.equal(W.key(result.value.scope), W.key({ projectId: 'diagram', ownerIdentityId: 'alice' })); // CHANGE
    const other = await f.store.snapshot(); assert.equal(other.exchangeRecords[workspaceId({ projectId: 'diagram', ownerIdentityId: 'bob' })], undefined); // CHANGE
    assert.notEqual(W.key(result.value.scope), W.key({ projectId: 'another-project', ownerIdentityId: 'alice' })); // CHANGE
    assert.doesNotMatch(other.xml, /trellis_seeds_json|plan_year_json|equipment_inventory_json/); // CHANGE
    const head = other.exchangeRecords[workspaceId(result.value.scope)]; assert.equal(await f.B.open(head.ownerView, 'owner-workspace-' + head.id), null); // CHANGE
    assert.equal(other.ownerWorkspaceProtocol, 2); // CHANGE
}); // CHANGE

test('accepted owner plans reject invalid CSA recurrence and retain private calendar compatibility on restart', async t => { // CHANGE
    const f = await fixture(t), base = await f.store.snapshot(); // CHANGE
    const plan = { year: 2026, crops: [], csa: { enabled: true, start: '2026-06-01', end: '2026-06-30', recurrence: { frequency: 'monthly', weekday: 1, ordinal: 1 } } }; // CHANGE
    const save = plan => ({ kind: 'plan.publish', year: plan.year, plan }); // CHANGE
    await assert.rejects(command(f, save({ ...plan, csa: { ...plan.csa, end: '2027-06-30' } }), 'bad-csa-calendar'), /within the plan year/); // CHANGE
    assert.equal((await f.store.snapshot()).sequence, base.sequence); // CHANGE
    await command(f, save(plan), 'valid-csa-calendar'); // CHANGE
    const restarted = f.create(); f.use(restarted); // CHANGE
    const accepted = await restarted.snapshot(); // CHANGE
    assert.equal(requiredCoordinatorExtensions(accepted, f.canvas).csaCalendar, 1); // CHANGE
    assert.deepEqual((await restarted.workspaceRead('inventory', 'a')).value.plans['2026'].csa.recurrence, plan.csa.recurrence); // CHANGE
    assert.doesNotMatch(accepted.xml, /recurrence/); // CHANGE
}); // CHANGE

test('owner-only annual substitute survives encrypted reload and mixed task completion deducts each variety once', async t => {
    const db=R.capture({schema:{
        Plants:{columns:[{name:'plant_id',type:'INTEGER',pk:1},{name:'plant_name',type:'TEXT',pk:0}],pk:['plant_id'],foreignKeys:[]},
        PlantVarieties:{columns:[{name:'variety_id',type:'INTEGER',pk:1},{name:'plant_id',type:'INTEGER',pk:0},{name:'variety_name',type:'TEXT',pk:0}],pk:['variety_id'],foreignKeys:[{id:0,seq:0,table:'Plants',from:'plant_id',to:'plant_id'}]}
    },tables:{Plants:[{plant_id:1,plant_name:'Tomato'}],PlantVarieties:[{plant_id:1,variety_id:1,variety_name:'Roma'},{plant_id:1,variety_id:2,variety_name:'San Marzano'}]}});
    const f=await fixture(t,{seedDefinitions:db});
    const roma=S.portable({plantId:1,varietyId:1},db), alt=S.portable({plantId:1,varietyId:2},db);
    await command(f,{kind:'seeds.save',items:[{...roma,seeds:30},{...alt,seeds:12}]},'stock');
    await command(f,{kind:'plan.publish',year:2026,plan:{year:2026,crops:[{...roma,seedsReq:50,germRate:1}]}},'annual');
    const data={target:roma,source:alt,seeds:10};
    await command(f,{kind:'seeds.allocate',year:2026,data},'allocate');
    const before=await f.store.snapshot(), parsed=inspectDiagram(before.xml), node=parsed.cells.find(c=>c.id==='task').node;
    assert.doesNotMatch(before.xml,/allocations|annualSubstitutions|trellis_seed_mix_json/);
    const account=await f.store.workspaceRead('inventory','a');
    assert.equal(account.value.seeds.allocations[0].seeds,10);
    const head=before.exchangeRecords[workspaceId(account.value.scope)];
    assert.equal(await f.B.open(head.ownerView,'owner-workspace-'+head.id),null);
    node.setAttribute('completed','2026-06-01');node.setAttribute('workflow_state','DONE');
    node.setAttribute('trellis_seed_mix_json',JSON.stringify({...alt,seeds:4}));
    const submit={kind:'save',proposalId:'complete-mixed',baseXml:before.xml,xml:parsed.document.serialize()};
    const result=await f.store.action('editor','a',submit);assert.equal(result.ok,true,result.reason);
    const restarted=f.create();f.use(restarted);
    assert.equal((await restarted.action('editor','a',submit)).ok,true);
    const next=await restarted.workspaceRead('inventory','a');
    assert.deepEqual(next.value.seeds.items.map(r=>r.seeds),[24,8]);
    assert.deepEqual(S.requirements(next.value.plans,next.value.seeds,db),{[S.key(roma)]:34,[S.key(alt)]:6});
    const current=await restarted.snapshot(), redo=inspectDiagram(current.xml), undo=redo.cells.find(c=>c.id==='task').node;
    undo.removeAttribute('completed');undo.removeAttribute('workflow_state');
    assert.equal((await restarted.action('editor','a',{kind:'save',proposalId:'undo-mix',baseXml:current.xml,xml:redo.document.serialize()})).ok,true);
    assert.deepEqual((await restarted.workspaceRead('inventory','a')).value.seeds.items.map(r=>r.seeds),[30,12]);
});

test('task XML and its single stock deduction commit together and survive restart, retry and reopening', async t => { // CHANGE
    const f = await fixture(t); // CHANGE
    await command(f, { kind: 'seeds.save', items: [{ cropRef, seeds: 100, unit: 'seed', seedsPerUnit: 1 }] }, 'stock'); // CHANGE
    const before = await f.store.snapshot(), changed = inspectDiagram(before.xml), task = changed.cells.find(cell => cell.id === 'task' && cell.node.ownerDocument === changed.document.pages[0].doc); task.node.setAttribute('completed', '2026-06-01'); task.node.setAttribute('workflow_state', 'DONE'); // CHANGE
    const input = { kind: 'save', proposalId: 'complete-task', baseXml: before.xml, xml: changed.document.serialize() }; // CHANGE
    const saved = await f.store.action('editor', 'a', input); assert.equal(saved.ok, true, saved.reason); // CHANGE
    const completed = await f.store.workspaceRead('inventory', 'a'); assert.equal(completed.value.seeds.items[0].seeds, 90); assert.equal(Object.keys(completed.value.seeds.usage).length, 1); // CHANGE
    const restarted = f.create(); f.use(restarted); f.store = restarted; // CHANGE
    assert.equal((await restarted.workspaceRead('inventory', 'a')).value.seeds.items[0].seeds, 90); // CHANGE
    assert.equal((await restarted.action('editor', 'a', input)).ok, true); // CHANGE
    assert.equal((await restarted.workspaceRead('inventory', 'a')).value.seeds.items[0].seeds, 90); // CHANGE
    const accepted = await restarted.snapshot(), changedAgain = inspectDiagram(accepted.xml), taskAgain = changedAgain.cells.find(cell => cell.id === 'task' && cell.node.ownerDocument === changedAgain.document.pages[0].doc); taskAgain.node.removeAttribute('completed'); taskAgain.node.removeAttribute('workflow_state'); // CHANGE
    const reopened = await restarted.action('editor', 'a', { kind: 'save', proposalId: 'reopen-task', baseXml: accepted.xml, xml: changedAgain.document.serialize() }); assert.equal(reopened.ok, true, reopened.reason); // CHANGE
    assert.equal((await restarted.workspaceRead('inventory', 'a')).value.seeds.items[0].seeds, 100); // CHANGE
}); // CHANGE

test('private commands resolve exact retries and reject changed-content IDs and stale drafts', async t => { // CHANGE
    const stock = { quantity: 3, storageLocation: 'Private north shed', lastMaintenanceDate: '2026-04-21' };
    const f = await fixture(t), base = await f.store.workspaceRead('inventory', 'a'), change = { kind: 'equipment.save', equipment: { version: 1, items: [{ id: 'hoe', status: 'owned', name: 'Hoe', notes: 'Private hoe', ...stock }] } };
    await command(f, change, 'equipment', base); const first = await f.store.snapshot(); // CHANGE
    await command(f, change, 'equipment', base); assert.equal((await f.store.snapshot()).sequence, first.sequence); // CHANGE
    await assert.rejects(command(f, { ...change, equipment: { version: 1, items: [] } }, 'equipment', base), /reused/); // CHANGE
    await assert.rejects(command(f, change, 'stale-equipment', base), /changed/); // CHANGE
    assert.throws(() => workspacePrincipal(first, f.canvas, 'b', 'B', 'alice'), /Current owner/); // CHANGE
    assert.throws(() => applyWorkspaceEffects(first, first, { kind: 'workspace-command' }, undefined, f.canvas), /missing/); // CHANGE
    const encoded = JSON.stringify(first); assert.ok(!encoded.includes('Private hoe')); // CHANGE
    assert.ok(!encoded.includes(stock.storageLocation));
    const restored = await f.create().workspaceRead('inventory', 'a');
    const hoe = restored.value.equipment.items.find(item => item.id === 'hoe');
    for (const [key, value] of Object.entries(stock)) assert.equal(hoe[key], value);
}); // CHANGE

test('a lost accepted-head reply repairs the private result after restart without a second balance edit', async t => { // CHANGE
    const f = await fixture(t), base = await f.store.workspaceRead('inventory', 'a'), originalWrite = f.parameters.writeAtomic; let injected = false; // CHANGE
    f.parameters.writeAtomic = async (filename, bytes) => { if (!injected && filename.endsWith(path.join('heads', 'A.json'))) { injected = true; throw new Error('Injected lost head reply'); } return originalWrite(filename, bytes); }; // CHANGE
    const interrupted = f.create(), input = { command: { kind: 'seeds.save', items: [{ cropRef, seeds: 75, unit: 'seed', seedsPerUnit: 1 }] }, baseRevision: base.revision }, recipients = [await f.A.endpoint()]; // CHANGE
    await assert.rejects(interrupted.workspaceCommand('inventory', 'a', input, 'lost-stock-reply', recipients), /lost head reply/); // CHANGE
    f.parameters.writeAtomic = originalWrite; const restarted = f.create(); f.use(restarted); // CHANGE
    assert.equal((await restarted.workspaceRead('inventory', 'a')).value.seeds.items[0].seeds, 75); // CHANGE
    const before = await restarted.snapshot(); await restarted.workspaceCommand('inventory', 'a', input, 'lost-stock-reply', recipients); // CHANGE
    assert.equal((await restarted.snapshot()).sequence, before.sequence); // CHANGE
    assert.equal((await restarted.workspaceRead('inventory', 'a')).value.seeds.items[0].seeds, 75); // CHANGE
}); // CHANGE

test('managed graph saves cannot publish a decrypted stock or plan payload', async t => { // CHANGE
    const f = await fixture(t); await command(f, { kind: 'seeds.save', items: [] }, 'initialize-owner'); // CHANGE
    const before = await f.store.snapshot(), parsed = inspectDiagram(before.xml), garden = parsed.cells.find(cell => cell.id === 'garden'); // CHANGE
    garden.node.setAttribute('plan_year_json', JSON.stringify({ 2026: { year: 2026, privateTarget: 'must not publish' } })); // CHANGE
    await assert.rejects(f.store.action('editor', 'a', { kind: 'save', proposalId: 'leaked-plan', baseXml: before.xml, xml: parsed.document.serialize() }), /private accepted workspace/); // CHANGE
    assert.equal((await f.store.snapshot()).xml, before.xml); // CHANGE
}); // CHANGE

test('retained private outcomes use an indexed root with bounded current heads and no directory enumeration', { timeout: 120000 }, async t => { // CHANGE
    const f = await fixture(t); let firstSize; const listing = t.mock.method(fs, 'readdir', () => { throw new Error('A routine owner operation enumerated lifetime history.'); }); // CHANGE
    for (let index = 0; index < 64; index++) { // CHANGE
        await command(f, { kind: 'seeds.save', items: [{ cropRef, seeds: 100 + index, unit: 'seed', seedsPerUnit: 1 }] }, 'retained-' + index); // CHANGE
        const active = await f.store.workspaceRead('inventory', 'a'); if (!index) firstSize = JSON.stringify(active.value).length; // CHANGE
        assert.ok(JSON.stringify(active.value).length <= firstSize + 64); assert.equal(Object.keys((await f.store.snapshot()).exchangeRecords).length, 1); // CHANGE: vault metadata is separate; completed commands never accumulate as active record heads.
    } // CHANGE
    const restarted = f.create(), state = await restarted.snapshot(), selected = { projectId: 'diagram', ownerIdentityId: 'alice' }, records = createOwnerWorkspaces({ canvas: f.canvas, transport: f.A, writeImmutable }); // CHANGE
    const first = await records.outcome(state, selected, 'retained-0'); assert.equal(first.command.items[0].seeds, 100); assert.equal((await records.outcome(state, selected, 'retained-63')).command.items[0].seeds, 163); // CHANGE
    assert.equal(listing.mock.callCount(), 0); listing.mock.restore(); // CHANGE
    assert.deepEqual(await fs.readdir(path.join(f.parameters.profile, 'pending-proposals', f.canvas.shareId)), []); // CHANGE
    const directory = path.resolve(f.canvas.folderPath, '.trellis', 'exchange-archive'), retained = directory + '-retained'; assert.ok(directory.startsWith(path.resolve(f.root) + path.sep) && retained.startsWith(path.resolve(f.root) + path.sep)); // CHANGE
    await fs.rename(directory, retained); try { await assert.rejects(records.outcome(state, selected, 'retained-0'), { code: 'EXCHANGE_ARCHIVE_PENDING' }); } finally { await fs.rename(retained, directory); } // CHANGE: delayed dependencies cannot fabricate an absent or safe-to-repeat outcome.
}); // CHANGE

/** Accepted terminal source permits retire only local bookkeeping and retain indexed immutable evidence. */ // CHANGE
test('receiving-only obligations block departure until accepted settlement archives their ledger and fences late effects', async t => { // CHANGE
    const f = await fixture(t), selected = { projectId: f.canvas.diagramId, ownerIdentityId: 'alice' }, garden = { diagramId: f.canvas.diagramId, pageId: 'north', gardenId: 'garden' }; // CHANGE
    await command(f, { kind: 'seeds.save', items: [{ cropRef, seeds: 0, unit: 'seed', seedsPerUnit: 1 }] }, 'empty-stock'); // CHANGE
    f.canvas.membershipVersion = 1; await writeImmutable(path.join(f.canvas.folderPath, '.trellis/membership/000000000001.json'), signRecord({ schema: 1, shareId: f.canvas.shareId, diagramId: f.canvas.diagramId, version: 1, coordinatorDeviceId: 'A', members: f.canvas.members, retiredMembers: [] }, f.keys.A.privateKey)); // CHANGE: the fixture now exports coordinator-signed garden evidence.
    const vault = createExchangeVault({ canvas: f.canvas, transport: f.A, writeImmutable }), records = () => createOwnerWorkspaces({ canvas: f.canvas, transport: f.A, writeImmutable }); // CHANGE
    const originAnchor = { shareId: f.canvas.shareId, diagramId: f.canvas.diagramId, genesisCoordinatorPublicKey: f.canvas.coordinatorPublicKey }; // CHANGE
    const origin = createExchangeOrigin({ canvas: f.canvas, store: f.store, transport: f.A, writeImmutable, gardenEvidence: async () => (await f.store.exchangeAuthority([garden], ['manage_seed_exchange'])).evidence, isOnline: () => true }); // CHANGE
    let initialSize; // CHANGE
    for (let index = 0; index < 3; index++) { // CHANGE
        const agreementId = 'closed-free-' + index, termsDigest = digest(agreementId), operationId = 'settle-' + agreementId; // CHANGE
        const state = globalThis.TrellisExchangeCore.empty(); state.trades[agreementId] = { id: agreementId, status: 'cancelled', inventoryModel: 'owner', parties: ['alice', 'bob'], lines: [], handovers: [], receipts: [] }; // CHANGE
        await origin.initialize(agreementId, garden, state, 'create-' + agreementId, digest('create-' + agreementId)); // CHANGE: fixture registration isolates settlement; production creation has separate native scenarios.
        const injectHash = digest('fixture-' + agreementId); // CHANGE
        await f.store.commitExchange('fixture-' + agreementId, injectHash, async previous => { // CHANGE
            const current = await records().read(previous, selected), value = current.value, id = workspaceId(selected), prior = previous.exchangeRecords[id], ring = await vault.load(previous); // CHANGE
            value.seeds.receipts['authorization-' + agreementId] = { kind: 'agreement-authorization', agreementId, termsDigest, originAnchor, sources: [{ garden, anchor: originAnchor }], approvals: { receiver: { commitments: [] } } }; // CHANGE
            if (index === 1) value.seeds.reservations['completed-' + agreementId] = { agreementId, termsDigest, status: 'handed-over', lines: [{ cropRef, seeds: 1 }] }; // CHANGE
            const ownerEndpoints = [await f.A.endpoint()]; // CHANGE
            return { id, type: 'owner-workspace', workspace: selected, ownerEndpoints, ownerView: await f.A.seal(value, ownerEndpoints, 'owner-workspace-' + id), revision: prior.revision + 1, previousDigest: digest(canonical(prior)), requestHash: injectHash, preparedPosition: { epoch: previous.epoch, sequence: previous.sequence, hash: previous.headHash }, ...await vault.sealHead(value, id, ring) }; // CHANGE
        }); // CHANGE
        assert.equal(W.hasAssets((await f.store.workspaceRead('inventory', 'a')).value), true, 'receiving-only signed approval is an unsettled obligation'); // CHANGE
        if (index === 0) { // CHANGE
            const snapshot = await f.store.snapshot(), parsed = inspectDiagram(snapshot.xml), page = parsed.document.pages[0].doc; // CHANGE
            for (const cell of parsed.cells.filter(cell => cell.node.ownerDocument === page && ['garden', 'planting', 'task'].includes(cell.id))) cell.node.parentNode.removeChild(cell.node); // CHANGE
            await assert.rejects(f.store.action('editor', 'a', { kind: 'save', proposalId: 'remove-unsettled-source', baseXml: snapshot.xml, xml: parsed.document.serialize() }), /Settle the seed agreements/); // CHANGE
        } // CHANGE
        const permit = { agreementId, termsDigest, garden, operationId }; // CHANGE
        await origin.commit(agreementId, 'permit-' + agreementId, digest(canonical(permit)), current => ({ ...current, accounting: { settlement: [permit] } })); // CHANGE
        const certificate = await origin.certificate('permit-' + agreementId), maintenance = { kind: 'settle', agreementId, termsDigest, garden, originAnchor, certificate }; // CHANGE
        await assert.rejects(f.store.inventoryMaintenance({ ...maintenance, termsDigest: digest('changed') }, 'changed-' + operationId), /exact source settlement/); // CHANGE
        await f.store.inventoryMaintenance(maintenance, operationId); // CHANGE
        const closed = await f.store.workspaceRead('inventory', 'a'), snapshot = await f.store.snapshot(); // CHANGE
        assert.equal(W.hasAssets(closed.value), false); assert.equal(closed.value.seeds.items[0].seeds, 0); // CHANGE
        assert.deepEqual(closed.value.seeds.reservations, {}); assert.deepEqual(closed.value.seeds.receipts, {}); // CHANGE
        initialSize ??= canonical(closed.value).length; assert.ok(canonical(closed.value).length <= initialSize + 64); // CHANGE
        const archived = await records().settledAgreement(snapshot, closed.value, agreementId); assert.equal(archived.receipts['authorization-' + agreementId].agreementId, agreementId); // CHANGE
        await f.store.inventoryMaintenance({ ...maintenance, certificate: await origin.certificate('permit-' + agreementId) }, operationId); assert.equal((await f.store.snapshot()).sequence, snapshot.sequence); // CHANGE: refreshed ancestry preserves the exact accepted source intent. // CHANGE
        await assert.rejects(command(f, { kind: 'inventory', inventory: { kind: 'approve', garden, agreementId, termsDigest, actorIdentityId: 'alice' } }, 'late-' + agreementId, { revision: null }), /settled/); // CHANGE
    } // CHANGE
    const restarted = f.create(), after = await restarted.workspaceRead('inventory', 'a'); assert.equal(W.hasAssets(after.value), false); // CHANGE
    const archived = await records().settledAgreement(await restarted.snapshot(), after.value, 'closed-free-0'); assert.equal(archived.agreementId, 'closed-free-0'); // CHANGE
}); // CHANGE

/** Removed task effects leave active metadata while their plan protection and exact reopen identity survive. */ // CHANGE
test('retired sowings use indexed history and restore original accounting after restart without another deduction', async t => { // CHANGE
    const f = await fixture(t); // CHANGE
    await command(f, { kind: 'seeds.save', items: [{ cropRef, seeds: 100, unit: 'seed', seedsPerUnit: 1 }] }, 'archive-stock'); // CHANGE
    await command(f, { kind: 'plan.publish', year: 2026, plan: { year: 2026, crops: [{ cropRef, plantId: '1', seedsReq: 30, germRate: 1 }] } }, 'archive-plan'); // CHANGE
    async function save(id, edit) { // CHANGE
        const before = await f.store.snapshot(), parsed = inspectDiagram(before.xml), task = parsed.cells.find(cell => cell.id === 'task' && cell.node.ownerDocument === parsed.document.pages[0].doc); // CHANGE
        edit(task, parsed); const result = await f.store.action('editor', 'a', { kind: 'save', proposalId: id, baseXml: before.xml, xml: parsed.document.serialize() }); assert.equal(result.ok, true, result.reason); // CHANGE
    } // CHANGE
    await save('complete-archived-sowing', task => task.node.setAttribute('completed', '2026-06-01')); // CHANGE
    const complete = await f.store.workspaceRead('inventory', 'a'), usedId = Object.keys(complete.value.seeds.usage)[0]; assert.equal(complete.value.seeds.items[0].seeds, 90); // CHANGE
    const completedXml = (await f.store.snapshot()).xml, listing = t.mock.method(fs, 'readdir'); // CHANGE
    await save('remove-completed-sowing', task => task.node.parentNode.removeChild(task.node)); // CHANGE
    const retired = await f.store.workspaceRead('inventory', 'a'); assert.deepEqual(retired.value.seeds.usage, {}); assert.equal(retired.value.seeds.items[0].seeds, 90); // CHANGE
    assert.equal(retired.value.seeds.archivedUsage[2026][S.key({ cropRef })], 10); assert.equal(S.requirements(retired.value.plans, retired.value.seeds, definitions)[S.key({ cropRef })], 20); // CHANGE
    const restarted = f.create(); f.use(restarted); f.store = restarted; // CHANGE
    const beforeRestore = await restarted.snapshot(); assert.equal((await restarted.action('editor', 'a', { kind: 'save', proposalId: 'restore-completed-sowing', baseXml: beforeRestore.xml, xml: completedXml })).ok, true); // CHANGE
    const restored = await restarted.workspaceRead('inventory', 'a'); assert.equal(restored.value.seeds.items[0].seeds, 90); assert.equal(restored.value.seeds.usage[usedId].active, true); assert.equal(restored.value.seeds.archivedUsage, undefined); // CHANGE
    await save('reopen-restored-sowing', task => task.node.removeAttribute('completed')); // CHANGE
    const reopened = await restarted.workspaceRead('inventory', 'a'); assert.equal(reopened.value.seeds.items[0].seeds, 100); assert.equal(S.requirements(reopened.value.plans, reopened.value.seeds, definitions)[S.key({ cropRef })], 30); // CHANGE
    assert.equal(listing.mock.callCount(), 0); listing.mock.restore(); // CHANGE
}); // CHANGE

/** The eligibility UI uses the same owner assets as accepted departure validation. */ // CHANGE
test('project departure controls block owned gardens and private balances before consulting transport', async t => { // CHANGE
    const f = await fixture(t); let starts = 0; // CHANGE
    const transport = createProjectTransport({ initialize: async () => {}, registry: () => [f.canvas], collaborationStore: () => f.store, start: async () => { starts++; throw new Error('offline'); }, now: Date.now }); // CHANGE
    await fs.mkdir(f.canvas.folderPath, { recursive: true }); await fs.writeFile(f.canvas.diagramPath, (await f.store.snapshot()).xml); // CHANGE
    const input = { shareId: f.canvas.shareId, userId: 'a', identityId: 'alice' }; // CHANGE
    assert.match((await transport.projectActions(input)).reason, /owned gardens/); // CHANGE
    await command(f, { kind: 'seeds.save', items: [{ cropRef, seeds: 2, unit: 'seed', seedsPerUnit: 1 }] }, 'departure-stock'); // CHANGE
    const before = await f.store.snapshot(), parsed = inspectDiagram(before.xml); // CHANGE
    for (const garden of parsed.cells.filter(cell => cell.node.getAttribute('garden_module') === '1' && cell.node.getAttribute('trellis_owner_user_id') === 'a')) { // CHANGE
        for (const child of parsed.cells.filter(cell => cell.node.ownerDocument === garden.node.ownerDocument && cell.parentId === garden.id)) child.node.parentNode.removeChild(child.node); // CHANGE
        garden.node.parentNode.removeChild(garden.node); // CHANGE
    } // CHANGE // CHANGE
    assert.equal((await f.store.action('editor', 'a', { kind: 'save', proposalId: 'remove-owned-locations', baseXml: before.xml, xml: parsed.document.serialize() })).ok, true); // CHANGE
    const blocked = await transport.projectActions(input); assert.equal(blocked.canLeave, false); assert.match(blocked.reason, /seed balances/); assert.equal(starts, 0); // CHANGE
}); // CHANGE

/** Managed setup and copies preserve the project's owner boundary while local files keep one implicit account. */ // CHANGE
test('standalone setup binds the single local account and copied workspaces omit balances, owned equipment and history', () => { // CHANGE
    const selected = { projectId: 'standalone-project', ownerIdentityId: W.LOCAL_OWNER }, workspace = W.empty(selected), parsed = inspectDiagram(diagram(definitions)); // CHANGE
    workspace.seeds.items = [{ cropRef, seeds: 45, unit: 'seed', seedsPerUnit: 1 }]; workspace.equipment.items = [{ id: 'hoe', name: 'Hoe', status: 'owned' }]; workspace.plans[2026] = { year: 2026, crops: [{ cropRef, seedsReq: 20 }] }; // CHANGE
    parsed.cells[0].node.setAttribute('trellis_owner_workspaces_json', JSON.stringify(workspace)); // CHANGE
    const bound = bindLocalOwner(parsed, { userId: 'owner', identityId: 'verified-alice', name: 'Alice' }, 'new-project'); // CHANGE
    assert.deepEqual(bound.workspace.scope, { projectId: 'new-project', ownerIdentityId: 'verified-alice' }); assert.equal(bound.workspace.seeds.items[0].seeds, 45); // CHANGE
    assert.ok(parsed.cells.filter(cell => cell.node.getAttribute('garden_module') === '1').every(cell => cell.node.getAttribute('trellis_owner_user_id') === 'owner')); // CHANGE
    assert.equal(parsed.cells.some(cell => cell.node.hasAttribute('trellis_owner_workspaces_json')), false); // CHANGE
    const local = inspectDiagram(diagram(definitions)); workspace.historyRoot = 'a'.repeat(64); local.cells[0].node.setAttribute('trellis_owner_workspaces_json', JSON.stringify(workspace)); // CHANGE
    const copied = inspectDiagram(initializeCopiedSeedInventories(local.document.serialize())), copy = W.normalize(copied.cells.find(cell => cell.node.hasAttribute('trellis_owner_workspaces_json')).node.getAttribute('trellis_owner_workspaces_json')); // CHANGE
    assert.equal(copy.seeds.items[0].seeds, 0); assert.deepEqual(copy.equipment.items, []); assert.equal(copy.historyRoot, undefined); assert.deepEqual(copy.plans, workspace.plans); // CHANGE
    markManagedProject(parsed, 'registered-share', 'new-project'); assert.equal(JSON.parse(parsed.cells.find(cell => cell.node.hasAttribute('trellis_managed_project_json')).node.getAttribute('trellis_managed_project_json')).shareId, 'registered-share'); // CHANGE
}); // CHANGE

/** Retained accounting volume increases archive storage, without increasing the active task ledger or requiring directory scans. */ // CHANGE
test('large retired sowing history keeps active metadata bounded and selects one archived effect by identity', async t => { // CHANGE
    const f = await fixture(t); await command(f, { kind: 'seeds.save', items: [{ cropRef, seeds: 0, unit: 'seed', seedsPerUnit: 1 }] }, 'history-keys'); // CHANGE
    const state = await f.store.snapshot(), value = (await f.store.workspaceRead('inventory', 'a')).value, vault = createExchangeVault({ canvas: f.canvas, transport: f.A, writeImmutable }), ring = await vault.load(state); // CHANGE
    const archive = createExchangeArchive({ directory: path.join(f.canvas.folderPath, '.trellis', 'exchange-archive'), writeImmutable }), history = createOwnerAccountingHistory({ archive, seal: (value, id) => vault.sealHead(value, id, ring), open: (head, address) => vault.openAcceptedHead(head, address, ring) }); // CHANGE
    value.plans[2026] = { year: 2026, crops: [{ cropRef, seedsReq: 600 }] }; // CHANGE
    for (let index = 0; index < 512; index++) { const id = 'retired-task-' + index; value.seeds.usage[id] = { id, year: 2026, cropRef, varietyRef: '', revision: 1, active: true, seeds: 1, plannedSeeds: 1, requirementBasis: { plantCount: 1, germRate: 1 } }; } // CHANGE: fixture effects isolate retained-history scaling; accepted task transitions have a separate regression.
    const listing = t.mock.method(fs, 'readdir'), retired = await history.reconcile(value, value, []); // CHANGE
    assert.deepEqual(retired.proposed.seeds.usage, {}); assert.equal(retired.proposed.seeds.archivedUsage[2026][S.key({ cropRef })], 512); assert.ok(canonical(retired.proposed).length < 2000); // CHANGE
    assert.equal(S.requirements(retired.proposed.plans, retired.proposed.seeds, definitions)[S.key({ cropRef })], 88); // CHANGE
    const restored = await history.reconcile(retired.proposed, retired.proposed, [{ id: 'retired-task-407' }]); // CHANGE
    assert.deepEqual(Object.keys(restored.previous.seeds.usage), ['retired-task-407']); assert.equal(restored.previous.seeds.usage['retired-task-407'].revision, 1); assert.equal(restored.proposed.seeds.archivedUsage[2026][S.key({ cropRef })], 511); // CHANGE
    assert.equal(S.requirements(restored.proposed.plans, restored.proposed.seeds, definitions)[S.key({ cropRef })], 88); assert.equal(listing.mock.callCount(), 0); listing.mock.restore(); // CHANGE
}); // CHANGE

/** Identical labels in independently accepted definitions never identify one stock pool or equipment record. */ // CHANGE
test('shared owner workspaces keep same-name independent crop and equipment references distinct across gardens', async t => { // CHANGE
    const otherPlants = R.capture({ schema: { Plants: { columns: [{ name: 'plant_id', type: 'INTEGER', pk: 1 }, { name: 'plant_name', type: 'TEXT', pk: 0 }], pk: ['plant_id'], foreignKeys: [] } }, tables: { Plants: [{ plant_id: 1, plant_name: 'Tomato' }] } }); // CHANGE
    const other = R.putCatalogBatch(otherPlants, { equipment_inventory_json: { version: 1, items: [{ id: 'second-hoe', name: 'Hoe' }] } }), otherCrop = Object.keys(other.bindings)[0]; assert.notEqual(otherCrop, cropRef); // CHANGE
    const f = await fixture(t, { southDefinitions: other }); // CHANGE: independent definitions are established at garden creation.
    await command(f, { kind: 'seeds.save', items: [{ cropRef, seeds: 10, unit: 'seed', seedsPerUnit: 1 }, { cropRef: otherCrop, seeds: 20, unit: 'seed', seedsPerUnit: 1 }] }, 'independent-pools'); // CHANGE
    await command(f, { kind: 'equipment.save', equipment: { version: 1, items: [{ id: 'hoe', name: 'Hoe', status: 'owned' }, { id: 'second-hoe', name: 'Hoe', status: 'rented' }] } }, 'independent-equipment'); // CHANGE
    const current = await f.store.workspaceRead('inventory', 'a'); assert.deepEqual(current.value.seeds.items.map(row => row.seeds), [10, 20]); // CHANGE
    const equipment = W.equipmentView(current.value, [definitions, other]); assert.deepEqual(equipment.items.map(row => row.id), ['hoe', 'second-hoe']); assert.deepEqual(equipment.items.map(row => row.status), ['owned', 'rented']); // CHANGE
    await command(f, { kind: 'plan.publish', year: 2026, definitionGarden: { diagramId: f.canvas.diagramId, pageId: 'north', gardenId: 'garden-south' }, plan: { year: 2026, crops: [{ plantId: '1', seedsReq: 5, germRate: 1 }] } }, 'south-demand'); // CHANGE
    const plan = (await f.store.workspaceRead('inventory', 'a')).value.plans[2026]; assert.equal(plan.crops[0].cropRef, otherCrop); // CHANGE
}); // CHANGE

test('administrator cannot relink its account to another owner workspace', async t => { // CHANGE
    const f = await fixture(t); await command(f, { kind: 'seeds.save', items: [{ cropRef, seeds: 10, unit: 'seed', seedsPerUnit: 1 }] }, 'alice-private'); // CHANGE
    const selected = { projectId: f.canvas.diagramId, ownerIdentityId: 'bob' }, id = workspaceId(selected), vault = createExchangeVault({ canvas: f.canvas, transport: f.A, writeImmutable }), value = W.empty(selected); value.seeds.items = [{ cropRef, seeds: 25, unit: 'seed', seedsPerUnit: 1 }]; // CHANGE
    const requestHash = digest('fixture-bob-private'); await f.store.commitExchange('fixture-bob-private', requestHash, async previous => { // CHANGE
        const ring = await vault.load(previous), ownerEndpoints = [await f.B.endpoint()]; // CHANGE
        return { id, type: 'owner-workspace', workspace: selected, ownerEndpoints, ownerView: await f.A.seal(value, ownerEndpoints, 'owner-workspace-' + id), revision: 1, previousDigest: digest(canonical(null)), requestHash, preparedPosition: { epoch: previous.epoch, sequence: previous.sequence, hash: previous.headHash }, ...await vault.sealHead(value, id, ring) }; // CHANGE
    }); // CHANGE
    assert.equal((await f.store.workspaceRead('editor', 'a')).value.seeds.items[0].seeds, 10); // CHANGE
    const before = await f.store.snapshot(), parsed = inspectDiagram(before.xml); parsed.store.users.find(user => user.id === 'a').portableIdentityId = 'bob'; // CHANGE
    for (const cell of parsed.cells) if (cell.node.hasAttribute('trellis_users_json')) cell.node.setAttribute('trellis_users_json', JSON.stringify(parsed.store)); // CHANGE
    const result = await f.store.action('editor', 'a', { kind: 'save', proposalId: 'relink-own-identity', baseXml: before.xml, xml: parsed.document.serialize(), usersPolicyAction: true }).catch(error => { if (error.code !== 'OWNER_WORKSPACE_REJECTED') throw error; return { ok: false }; }); // CHANGE
    assert.equal(result.ok, false); // CHANGE
    assert.equal((await f.store.workspaceRead('editor', 'a')).value.seeds.items[0].seeds, 10); // CHANGE
    for (const [id, change] of [ // CHANGE
        ['remove-linked-owner', users => users.splice(users.findIndex(user => user.id === 'b'), 1)], // CHANGE
        ['duplicate-owner-alias', users => users.push({ id: 'alias', name: 'Alias', portableIdentityId: 'bob' })] // CHANGE
    ]) { // CHANGE
        const updated = inspectDiagram(before.xml); change(updated.store.users); // CHANGE
        for (const cell of updated.cells) if (cell.node.hasAttribute('trellis_users_json')) cell.node.setAttribute('trellis_users_json', JSON.stringify(updated.store)); // CHANGE
        const denied = await f.store.action('editor', 'a', { kind: 'save', proposalId: id, baseXml: before.xml, xml: updated.document.serialize(), usersPolicyAction: true }); // CHANGE: roster validation rejects identity changes before owner-workspace processing.
        assert.equal(denied.ok, false); assert.match(denied.reason, /roster/); // CHANGE
    } // CHANGE
    const suspended = inspectDiagram(before.xml); suspended.store.users.find(user => user.id === 'b').disabled = true; // CHANGE
    for (const cell of suspended.cells) if (cell.node.hasAttribute('trellis_users_json')) cell.node.setAttribute('trellis_users_json', JSON.stringify(suspended.store)); // CHANGE
    assert.equal((await f.store.action('editor', 'a', { kind: 'save', proposalId: 'suspend-linked-owner', baseXml: before.xml, xml: suspended.document.serialize(), usersPolicyAction: true })).ok, true); // CHANGE
    await assert.rejects(f.store.workspaceRead('owner-b', 'b'), /Current owner identity/); // CHANGE
    assert.deepEqual((await f.store.snapshot()).exchangeRecords[id], before.exchangeRecords[id]); // CHANGE: suspension does not reassign the private head.
}); // CHANGE

test('catalogue publications remain public while purchasing records and starter balances remain owner-private', async t => { // NEW
    const f = await fixture(t), P = globalThis.TrellisProcurementCore; // NEW
    const catalogue = { id: 'supplier-catalogue', name: 'Supplier seeds', section: 'seeds', supplier: 'Supplier', currency: 'USD', scope: 'project', items: [{ id: 'tomato', name: 'Tomato', sku: 'TOM-100', ref: cropRef, unit: 'seed', packQuantity: 100, price: 5 }] }; // NEW
    await command(f, { kind: 'procurement', action: 'catalogue.save', data: catalogue }, 'save-catalogue'); // NEW
    let own = await f.store.workspaceRead('purchasing', 'a'); // NEW
    await command(f, { kind: 'procurement', action: 'catalogue.select', data: { selections: { seeds: [catalogue.id] } } }, 'select-catalogue', own); // NEW
    own = await f.store.workspaceRead('purchasing', 'a'); // NEW
    assert.equal(own.publicProcurement.catalogues[0].revision, 1); // NEW
    assert.equal(own.publicProcurement.defaultsCatalogues[0].revision, 1); // NEW
    await command(f, { kind: 'procurement', action: 'catalogue.save', data: { ...catalogue, items: [{ ...catalogue.items[0], packQuantity: 250 }] } }, 'update-catalogue'); // NEW
    own = await f.store.workspaceRead('purchasing', 'a'); // NEW
    assert.equal(own.publicProcurement.catalogues[0].revision, 2); // NEW
    assert.equal(own.publicProcurement.defaultsCatalogues[0].revision, 1); // NEW
    await command(f, { kind: 'procurement', action: 'starters.save', data: { items: [{ cropRef, name: 'Private starters', plants: 30 }] } }, 'starter-stock'); // NEW
    await command(f, { kind: 'procurement', action: 'order.create', data: { id: 'private-order', supplier: 'Supplier', currency: 'USD', lines: [{ id: 'line', catalogueId: catalogue.id, section: 'seeds', product: { ...catalogue.items[0], ref: cropRef }, quantity: 1, allocations: [{ key: 'north-demand', gardenKey: 'north', quantity: 10 }] }] } }, 'private-order'); // NEW
    const peer = createCollaborationStore({ ...f.parameters, deviceId: 'B', keys: f.keys.B, profile: path.join(f.root, 'private-B'), workspaceTransport: f.B }); // CHANGE: reopen the existing signed state rather than initializing a new diagram.
    const bob = await peer.workspaceRead('purchasing-b', 'b'), state = await f.store.snapshot(); // CHANGE: Bob reads through his own approved device.
    assert.equal(bob.publicProcurement.catalogues.length, 1); assert.equal(bob.value.procurement.orders.length, 0); // NEW
    assert.doesNotMatch(canonical(state), /Private starters|private-order|north-demand/); // NEW
    assert.equal(requiredCoordinatorExtensions(state, f.canvas).procurement, 2); // NEW
    const restarted = f.create(); // CHANGE
    const restored = await restarted.workspaceRead('purchasing', 'a'); assert.equal(restored.value.procurement.orders[0].id, 'private-order'); assert.equal(restored.value.procurement.starters.items[0].plants, 30); // NEW
    assert.deepEqual(P.projectView(state.exchangeRecords).defaults.seeds, [catalogue.id]); // NEW
}); // NEW

async function purchasingFixture(t, services = {}) {
    const f = await fixture(t), P = globalThis.TrellisProcurementCore, before = await f.store.snapshot(), parsed = inspectDiagram(before.xml); // NEW
    for (const cell of parsed.cells) if (cell.node.getAttribute('tiler_group') === '1') cell.node.setAttribute('method_id', 'direct_sow.field'); // CHANGE
    assert.equal((await f.store.action('editor', 'a', { kind: 'save', proposalId: 'seed-method', baseXml: before.xml, xml: parsed.document.serialize() })).ok, true); // NEW
    const login = { identityId: 'alice', generation: 1 }, garden = { diagramId: 'diagram', pageId: 'north', gardenId: 'garden' }; // NEW
    const daemon = { listCanvases: async () => [{ shareId: 'project', available: true, path: f.canvas.diagramPath }], setContext() {}, forgetContext() {}, async workspaceAction(caller, input, guard) { guard(); return input.command ? f.store.workspaceCommand(caller, 'a', input, input.operationId, [await f.A.endpoint()]) : f.store.workspaceRead(caller, 'a'); } }; // NEW
    const service = createInventoryService({ identities: { requireSession: async () => {}, session: () => login }, library: { communitySource: async () => ({ daemon, entry: { shareId: 'project', workerId: 'a' } }) }, ...services });
    const read = () => service.procurementRead({ garden, year: 2026 }); // NEW
    const edit = async (action, data) => service.procurementCommand({ garden, year: 2026, baseRevision: (await read()).revision, action, data }); // NEW
    return { f, P, service, read, edit, garden, login };
}

test('one native review creates both supplier drafts, refreshes fees on edits and rejects old terms', async t => {
    const { service, garden, f, read, edit } = await purchasingFixture(t);
    const F = globalThis.TrellisFulfillmentCore;
    const farm = { ...F.empty(), pickup: true, revision: 1, area: 'Local pickup' };
    await command(f, { kind: 'farm.settings', farm, address: 'PRIVATE ADDRESS' }, 'pickup-terms');
    const gardens = (await read()).gardens;
    for (const [i, supplier] of ['Oak', 'Elm'].entries()) {
        await edit('catalogue.save', { id: supplier, name: supplier, section: 'seeds', supplier, currency: 'USD',
            items: [{ id: 'packet', name: 'Tomato', ref: cropRef, sku: 'TOM-10', unit: 'seed', packQuantity: 10, price: 5 }] });
        await edit('catalogue.select', { gardenKey: gardens[i].key, selections: { seeds: [supplier] } });
    }
    async function review() {
        const result = await service.procurementMatches({ garden, year: 2026 });
        const basket = result.groups[0].choices[0];
        assert.equal(basket.suppliers, 2);
        return { garden, year: 2026, action: 'orders.match', baseRevision: result.revision,
            data: { basketId: basket.id, reviewed: [] } };
    }
    const old = await review();
    await command(f, { kind: 'farm.settings', farm: { ...farm, revision: 2, area: 'New pickup' }, address: 'PRIVATE ADDRESS' }, 'pickup-terms-two');
    await assert.rejects(service.procurementCommand(old), /changed/);
    assert.equal((await read()).state.orders.length, 0);
    const input = await review(), before = await f.store.snapshot();
    await service.procurementCommand(input);
    const orders = (await read()).state.orders;
    assert.equal((await f.store.snapshot()).sequence, before.sequence + 1);
    assert.equal(orders.length, 2);
    assert.ok(orders.every(o => o.status === 'draft' && o.fulfillment.total === 5 && o.lines.length === 1));
    await edit('order.update', { id: orders[0].id, lineId: orders[0].lines[0].id, quantity: 2 });
    assert.equal((await service.procurementCommand(input)).existing, true);
    const refreshed = (await read()).state.orders;
    assert.equal(refreshed.length, 2);
    assert.equal(refreshed[0].fulfillment.total, 10);
    assert.equal(refreshed[1].fulfillment.total, 5);
});

test('matched drafts require review, revalidate community prices, and commit privately once', async t => {
    const calls = [];
    const cat = { id: 'seller-cat', owner: 'bob', projectId: 'other', communityId: 'club', revision: 1, scope: 'community',
        name: 'Seed packets', section: 'seeds', supplier: 'Nursery', currency: 'USD',
        items: [{ id: 'seed', sku: 'TOM-50', name: 'Tomato', ref: cropRef, unit: 'seed', packQuantity: 50, price: 3 }] };
    const communities = {
        list: async () => ({ communities: [{ id: 'club' }, { id: 'club' }] }),
        async exchangeDirectory(query) {
            calls.push(query);
            return query.cursor || query.listingIds ?
                { listings: [{ id: cat.id, type: 'catalogue', catalogue: cat }] } : { listings: [], next: 'page-2' };
        }
    };
    const { f, service, read, edit, garden } = await purchasingFixture(t, { communities });
    const matches = wider => service.procurementMatches({ garden, year: 2026, wider });
    const empty = await matches(false);
    assert.equal(empty.groups.length, 0);
    assert.equal(empty.unresolved.length, 2);
    assert.equal(calls.length, 0);
    const result = await matches(true);
    assert.deepEqual(calls, [{ communityId: 'club', cursor: null }, { communityId: 'club', cursor: 'page-2' }]);
    const basket = result.groups[0].choices[0];
    assert.equal(basket.covered, 2);
    assert.equal(basket.reviews[0].id, cat.id);
    assert.equal((await read()).state.adopted.length, 0);
    const input = { garden, year: 2026, action: 'orders.match', baseRevision: result.revision,
        data: { wider: true, basketId: basket.id, reviewed: [] } };
    await assert.rejects(service.procurementCommand(input), /approve/);
    input.data.reviewed.push({ id: cat.id, revision: 1 });
    cat.items[0].price = 4;
    await assert.rejects(service.procurementCommand(input), /changed/);
    assert.equal((await read()).state.orders.length, 0);
    cat.items[0].price = 3;
    await service.procurementCommand(input);
    const snapshot = await read(), state = snapshot.state;
    assert.equal(state.adopted.length, 1);
    assert.equal(state.orders.length, 1);
    assert.equal(state.orders[0].lines[0].allocations.length, 2);
    assert.ok(snapshot.bom.rows.every(r => r.needed > 0));
    assert.deepEqual(state.defaults.seeds, []);
    assert.deepEqual(state.mappings, {});
    assert.equal((await service.procurementCommand(input)).existing, true);
    assert.doesNotMatch(canonical(await f.store.snapshot()), /matched-|seller-cat|TOM-50/);
    const next = await matches(true);
    cat.revision++;
    const updated = await matches(true);
    assert.equal(updated.groups.length, 0);
    assert.ok(updated.warnings.some(message => message.includes('Review the current version')));
    cat.revision--;
    await edit('order.update', { id: state.orders[0].id, status: 'ordered' });
    await assert.rejects(service.procurementCommand({ ...input, baseRevision: next.revision, data: {
        wider: true, basketId: next.groups[0].choices[0].id, reviewed: []
    } }), /changed/);
    assert.equal((await matches(true)).requirements, 0);
});

test('native purchasing derives private orders and retries without duplicating stock or drafts', async t => {
    const { f, P, service, read, edit, garden } = await purchasingFixture(t);
    await edit('catalogue.save', { id: 'native-cat', name: 'Tomato seeds', section: 'seeds', supplier: 'Supplier', currency: 'USD', items: [{ id: 'tomato', sku: 'TOM-100', name: 'Tomato', ref: cropRef, unit: 'seed', packQuantity: 100, price: 5 }] }); // NEW
    await edit('catalogue.select', { selections: { seeds: ['native-cat'] } }); // NEW
    let current = await read(); assert.equal(current.requirements.length, 2); // NEW
    await edit('mapping.set', { key: P.resource(current.requirements[0]), mapping: { catalogueId: 'native-cat', productId: 'tomato', revision: 1 } }); // NEW
    current = await read(); assert.equal(current.bom.purchases.length, 1); assert.equal(current.bom.purchases[0].packs, 1); // NEW
    const input = { garden, year: 2026, baseRevision: current.revision, action: 'order.create', data: { id: 'native-order', purchaseIds: current.bom.purchases.map(row => row.id) } }; // NEW
    await service.procurementCommand(input); const accepted = await f.store.snapshot(); // NEW
    assert.equal((await service.procurementCommand(input)).existing, true); assert.equal((await f.store.snapshot()).sequence, accepted.sequence); // NEW
    await assert.rejects(service.procurementCommand({ ...input, data: { ...input.data, purchaseIds: ['changed'] } }), /reused/); // NEW
    await edit('order.update', { id: 'native-order', status: 'ordered' }); // NEW
    current = await read(); assert.ok(current.bom.rows.every(row => row.needed === 0)); // NEW
    const receipt = { garden, year: 2026, baseRevision: current.revision, action: 'order.receive', data: { id: 'native-order', lineId: 'line-0', received: 10 } };
    await service.procurementCommand(receipt);
    const sequence = (await f.store.snapshot()).sequence;
    await service.procurementCommand(receipt);
    assert.equal((await f.store.snapshot()).sequence, sequence);
    current = await read();
    assert.equal(current.state.orders[0].lines[0].received, 10);
    assert.equal(current.onHand[P.resource(current.requirements[0])], 10);
    assert.equal(current.bom.rows.reduce((sum, row) => sum + row.onOrder, 0), 10);
    assert.ok(current.bom.rows.every(row => row.needed === 0));
    await assert.rejects(service.procurementCommand({ ...receipt, data: { ...receipt.data, received: 15 } }), /changed|conflict/i);
    await edit('order.receive', { ...receipt.data, received: 100 });
    await edit('order.update', { id: 'native-order', status: 'received' });
    await edit('order.correctReceipt', { ...receipt.data, received: 80 });
    const restored = (await f.create().workspaceRead('inventory', 'a')).value;
    assert.equal(restored.seeds.items[0].seeds, 80);
    assert.equal(restored.procurement.orders[0].status, 'ordered');
    assert.equal(restored.procurement.orders[0].lines[0].received, 80);
    assert.doesNotMatch(canonical(await f.store.snapshot()), /native-order|line-0/); // NEW
}); // NEW

test('accepted irrigation installations draw on private project stock once, and disassembly restores it', async t => {
    const part = { id: 'tee', name: 'Tee', category: 'fitting', specs: { nominalSize: '1/2' } };
    const southDefinitions = R.putCatalog(definitions, 'irrigation_catalog_json', { version: 1, items: [part] });
    const f = await fixture(t, { southDefinitions }), P = globalThis.TrellisProcurementCore;
    const material = P.irrigationMaterial(part);
    const edit = async (action, data, id) => command(f, { kind: 'procurement', action, data }, id);
    const read = async (store = f.store) => (await store.workspaceRead('inventory', 'a')).value.procurement;
    const change = async (id, state) => {
        const before = await f.store.snapshot(), parsed = inspectDiagram(before.xml);
        const item = parsed.cells.find(c => c.id === 'fitting');
        let xml;
        if (!item) xml = before.xml.replace('</root>', cell('fitting', 'garden-south', {
            irrigation_component: '1', irrigation_catalog_part_id: part.id, irrigation_part_state: state
        }) + '</root>');
        else {
            item.node.setAttribute('irrigation_part_state', state);
            xml = parsed.document.serialize();
        }
        const result = await f.store.action('editor', 'a', { kind: 'save', proposalId: id, baseXml: before.xml, xml });
        assert.equal(result.ok, true, result.message);
    };
    await change('planned-fitting', 'planned');
    await edit('stock.set', { ...material, quantity: 0 }, 'count-fitting');
    const product = { ref: material.ref, unit: material.unit, name: material.name, id: 'tee-pack', sku: 'TEES', packQuantity: 4, price: 5 };
    await edit('order.create', { id: 'fittings', supplier: 'Supply', currency: 'USD', lines: [{
        id: 'tee-line', catalogueId: 'parts', section: 'irrigation', product, quantity: 1,
        allocations: [{ key: 'tee', gardenKey: 'south', quantity: 1 }]
    }] }, 'buy-fittings');
    await edit('order.update', { id: 'fittings', status: 'ordered' }, 'ordered-fittings');
    const delivery = { id: 'fittings', lineId: 'tee-line', received: 4 };
    await edit('order.receive', delivery, 'receive-fittings');
    assert.equal((await read()).irrigation.items[0].quantity, 4);
    await change('fit-tee', 'completed');
    assert.equal((await read()).irrigation.items[0].quantity, 3);
    await assert.rejects(edit('order.correctReceipt', { ...delivery, received: 0 }, 'unsafe-return'), /used or reserved/);
    assert.equal((await read()).orders[0].lines[0].received, 4);
    await edit('order.correctReceipt', { ...delivery, received: 3 }, 'safe-return');
    assert.equal((await read(f.create())).irrigation.items[0].quantity, 2);
    await change('undo-tee', 'planned');
    assert.equal((await read()).irrigation.items[0].quantity, 3);
    assert.doesNotMatch(canonical(await f.store.snapshot()), /tee-line|tee-pack|stockQuantity/);
});

test('accepted purchased-transplant completion deducts starter stock exactly once and restores it on reopening', async t => { // NEW
    const f = await fixture(t), initial = await f.store.snapshot(), parsed = inspectDiagram(initial.xml); // NEW
    for (const entry of parsed.cells) if (entry.node.ownerDocument === parsed.document.pages[0].doc) { // NEW
        if (entry.id === 'planting') entry.node.setAttribute('method_id', 'transplant.purchased'); // NEW
        if (entry.id === 'task') entry.node.setAttribute('task_type_id', 'transplanting'); // NEW
    } // NEW
    assert.equal((await f.store.action('editor', 'a', { kind: 'save', proposalId: 'purchased-method', baseXml: initial.xml, xml: parsed.document.serialize() })).ok, true); // NEW
    await command(f, { kind: 'procurement', action: 'starters.save', data: { items: [{ cropRef, name: 'Tomato starters', plants: 30 }] } }, 'starter-balance'); // NEW
    const before = await f.store.snapshot(), after = inspectDiagram(before.xml), task = after.cells.find(cell => cell.id === 'task' && cell.node.ownerDocument === after.document.pages[0].doc); // NEW
    task.node.setAttribute('completed', '2026-06-01'); task.node.setAttribute('workflow_state', 'DONE'); // NEW
    const request = { kind: 'save', proposalId: 'transplant-completion', baseXml: before.xml, xml: after.document.serialize() }; // NEW
    assert.equal((await f.store.action('editor', 'a', request)).ok, true); // NEW
    assert.equal((await f.store.workspaceRead('inventory', 'a')).value.procurement.starters.items[0].plants, 20); // NEW
    await f.store.action('editor', 'a', request); // NEW
    assert.equal((await f.store.workspaceRead('inventory', 'a')).value.procurement.starters.items[0].plants, 20); // NEW
    const completed = await f.store.snapshot(), reopened = inspectDiagram(completed.xml), same = reopened.cells.find(cell => cell.id === 'task' && cell.node.ownerDocument === reopened.document.pages[0].doc); // NEW
    same.node.removeAttribute('completed'); same.node.setAttribute('workflow_state', 'TODO'); // NEW
    assert.equal((await f.store.action('editor', 'a', { kind: 'save', proposalId: 'transplant-reopen', baseXml: completed.xml, xml: reopened.document.serialize() })).ok, true); // NEW
    assert.equal((await f.store.workspaceRead('inventory', 'a')).value.procurement.starters.items[0].plants, 30); // NEW
}); // NEW
