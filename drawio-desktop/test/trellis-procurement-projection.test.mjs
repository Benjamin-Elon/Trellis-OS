import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import { referenceCore as R } from '../src/main/trellis-reference-database.js'; // NEW
import '../src/main/trellis-owner-workspace.js'; // NEW
import { purchasingFacts, householdNeeds, householdProfile } from '../src/main/trellis-procurement-projection.js';
import { selectSupplies, availableSupplies, applyTransfer, transferBill } from '../src/main/trellis-supply-transfers.js';
import { editSupplies } from '../src/main/trellis-supplies.js';
import { inspectDiagram } from '../src/main/trellis-share-protocol.js'; // NEW
const P = globalThis.TrellisProcurementCore, W = globalThis.TrellisOwnerWorkspaceCore; // NEW
const references = R.putCatalog(R.capture({ schema: { Plants: { columns: [{ name: 'plant_id', type: 'INTEGER', pk: 1 }, { name: 'plant_name', type: 'TEXT', pk: 0 }], pk: ['plant_id'], foreignKeys: [] } }, tables: { Plants: [{ plant_id: 1, plant_name: 'Tomato' }] } }), 'irrigation_catalog_json', { version: 1, items: [{ id: 'pipe', name: 'Tubing', category: 'pipe_tubing', stockState: 'unknown', stockQuantity: 0 }] }); // NEW
const cropRef = Object.keys(references.bindings).find(key => references.bindings[key].table === 'Plants'); // NEW
const escape = value => String(typeof value === 'object' ? JSON.stringify(value) : value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;'); // NEW
const cell = (id, parent, fields) => '<object id="' + id + '" ' + Object.entries(fields).map(([key, value]) => key + '="' + escape(value) + '"').join(' ') + '><mxCell vertex="1" parent="' + parent + '"/></object>'; // NEW
function xml(method = 'transplant.indoor', done = false) { // NEW
    const users = { usersEnabled: true, users: [{ id: 'a', name: 'Alice', admin: true, portableIdentityId: 'alice' }, { id: 'b', name: 'Bob', portableIdentityId: 'bob' }] }; // NEW
    const garden = (id, owner) => cell(id, '1', { garden_module: '1', garden_name: id, trellis_owner_user_id: owner, trellis_references_json: references, irrigation_catalog_json: { version: 1, items: [{ id: 'pipe', stockState: 'out_of_stock', stockQuantity: 0 }] } }) + cell(id + '-plant', id, { plant_id: '1', plant_name: 'Tomato', method_id: method, plant_count: '10', sow_date: '2027-06-01', transplant_date: '2027-06-15' }) + cell(id + '-task', id, { linkedTo: id + '-plant', task_type_id: P.material(method) === 'starters' ? 'transplanting' : 'seedling_starting', scheduler_task_key: 'plant', ...(done ? { completed: '2027-06-15' } : {}) }); // NEW
    return '<mxfile><diagram id="page"><mxGraphModel><root><mxCell id="0"/>' + cell('1', '0', { trellis_users_json: users }) + garden('north', 'a') + garden('south', 'a') + garden('other', 'b') + cell('bed-assembly', 'north', { irrigation_assembly: '1', irrigation_assembly_type: 'bed', irrigation_bed_template_json: { templateModel: 'bom', partState: 'planned', resolvedBomParts: [{ partId: 'pipe', quantity: 12, unit: 'm' }] } }) + '</root></mxGraphModel></diagram></mxfile>'; // NEW
} // NEW
function workspace() { const value = W.empty({ projectId: 'diagram', ownerIdentityId: 'alice' }); value.plans['2027'] = { year: 2027, crops: [{ id: 'tomato', plantId: '1', cropRef, germRate: 0.8, kgPerPlant: 1, method: 'transplant.indoor', packages: [] }], selfSufficiency: { enabled: false, lines: [] } }; return value; } // NEW
test('mixed transfer keeps tool costs and private notes behind, rejects rented tools and conserves each unit', () => {
    const nursery = W.empty({projectId:'nursery',projectOwnership:1}), garden = W.empty({projectId:'garden',projectOwnership:1});
    nursery.seeds.items.push({cropRef, seeds:100, unit:'seed', seedsPerUnit:1});
    nursery.equipment.items.push({id:'hoe',name:'Hoe',status:'owned',quantity:3,notes:'private detail',cost:350},
        {id:'rented',name:'Auger',status:'rented',quantity:1});
    nursery.procurement.starters = P.starterStock({items:[{cropRef,plants:5,variant:'25 L'}]});
    const pipe = P.irrigationMaterial({id:'pipe', name:'Tubing',category:'pipe_tubing'});
    nursery.procurement.irrigation.items.push({...pipe,quantity:80});
    const source = editSupplies(nursery,{action:'material.add',data:{name:'Mulch',quantity:150,unit:'L'}},'alice',1,[]);
    const sourceXml = xml('direct_sow.field');
    const items = availableSupplies(source,sourceXml,2027,[references]);
    assert.deepEqual(items.map(r=>r.section).sort(),['equipment','irrigation','materials','seeds','starters']);
    const levels = {equipment:1,irrigation:40.5,materials:150,seeds:12,starters:3};
    const lines = selectSupplies(items,items.map(row=>({id:row.id,quantity:levels[row.section]})));
    assert.ok(!JSON.stringify(lines).includes('private detail'));
    assert.ok(!JSON.stringify(lines).includes('cost'));
    const ticket = {id:'transfer-'+'5'.repeat(64),year:2027,from:'nursery',to:'garden',actor:'alice',lines,bill:transferBill([],lines)};
    const write = (workspace,action) => applyTransfer(workspace,{action,ticket},'alice',sourceXml,[references],2);
    const staged = write(garden,'prepare'), sent = write(source,'send'), received = write(staged,'receive');
    assert.equal(staged.equipment.items.length,0);
    assert.equal(received.equipment.items[0].quantity,1);
    assert.equal(sent.equipment.items[0].quantity,2);
    assert.equal(sent.equipment.items[1].status,'rented');
    assert.equal(received.seeds.items[0].seeds,12);
    assert.equal(sent.seeds.items[0].seeds,88);
    assert.equal(received.procurement.starters.items[0].variant,'25 L');
    assert.equal(received.procurement.starters.items[0].plants,3);
    assert.equal(sent.procurement.starters.items[0].plants,2);
    assert.equal(received.procurement.irrigation.items[0].quantity,40.5);
    assert.equal(sent.procurement.irrigation.items[0].quantity,39.5);
    assert.equal(sent.supplies.materials[0].quantity,0);
    assert.equal(received.supplies.materials[0].quantity,150);
    assert.throws(()=>write(received,'receive'),/decided/);
});

test('established perennials reduce the target while an uncompleted future planting still needs stock', () => {
    const w = W.empty({projectId:'diagram',projectOwnership:1});
    w.plans[2027] = {year:2027,crops:[{cropRef,method:'transplant.purchased',plantsReq:12}]};
    const parsed = inspectDiagram(xml('transplant.purchased'));
    for (const {id,node} of parsed.cells) {
        if (id === 'north-plant') {
            node.setAttribute('life_cycle','perennial');
            node.setAttribute('transplant_date','2025-05-01');
        }
        if (id === 'north-task') node.setAttribute('completed','2025-05-01');
        if (id === 'south-plant' || id === 'other-plant') node.setAttribute('plant_count','0');
    }
    const remaining = () => purchasingFacts(parsed.document.serialize(),w,2027).requirements
        .filter(r=>r.section === 'starters').reduce((n,r)=>n+r.quantity,0);
    assert.equal(remaining(),2);
    parsed.cells.find(c=>c.id === 'north-task').node.removeAttribute('completed');
    parsed.cells.find(c=>c.id === 'north-plant').node.setAttribute('transplant_date','2027-07-01');
    assert.equal(remaining(),12);
});

test('material estimates use saved bed dimensions and every segment of an open run', () => {
    const w = W.empty({projectId:'diagram',projectOwnership:1});
    const bed = '<object id="bed" bed_name="Rose bed"><mxCell vertex="1" parent="north"><mxGeometry width="500" height="400" as="geometry"/></mxCell></object>';
    const edge = '<mxCell id="run" edge="1" parent="north"><mxGeometry as="geometry"><mxPoint as="sourcePoint"/><Array as="points"><mxPoint x="300"/></Array><mxPoint x="300" y="600" as="targetPoint"/></mxGeometry></mxCell>';
    const {features} = purchasingFacts(xml().replace('</root>',bed+edge+'</root>'),w,2027);
    assert.equal(features.find(r=>r.name === 'Rose bed').area,20);
    assert.equal(features.find(r=>r.name === 'run').length,9);
});

test('a published starter variant covers scheduled work first and never spends another pot size', () => {
    const w = W.empty({projectId:'diagram',projectOwnership:1});
    w.plans[2027] = {year:2027,crops:[{cropRef,method:'transplant.purchased',plantsReq:35,variant:'10 L'}]};
    w.procurement.starters = P.starterStock({items:[{cropRef,plants:33,variant:'10 L'},{cropRef,plants:6,variant:'25 L'}]});
    const facts = purchasingFacts(xml('transplant.purchased'),w,2027);
    const req = facts.requirements.filter(row => row.section === 'starters');
    assert.deepEqual(req.map(r=>r.quantity),[10,10,10,5]);
    assert.ok(req.every(r=>r.variant === '10 L'));
    const bill = P.bom(w.procurement,req,[],facts.stock);
    assert.equal(bill.rows.reduce((n,r)=>n+r.needed,0),2);
    const stock = P.reconcileStarters(w.procurement.starters,facts.starterTasks);
    const done = P.reconcileStarters(stock,facts.starterTasks.map((r,i)=>({...r,completed:i===0})));
    assert.deepEqual(done.items.map(i=>i.plants),[23,6]);
    assert.deepEqual(P.reconcileStarters(done,facts.starterTasks).items.map(i=>i.plants),[33,6]);
    const xmlDone = xml('transplant.purchased',true);
    assert.equal(purchasingFacts(xmlDone,w,2027).requirements.filter(r=>r.section==='starters')[0].quantity,5);
});

test('saved personal-use lines project real planner weeks, shortages and package prices', () => {
    const value = workspace(), garden = { pageId: 'page', gardenId: 'north' }, plan = value.plans['2027'];
    assert.match(householdProfile(xml(), value, garden, 2027).reason, /Self Sufficiency/);
    assert.match(householdProfile(xml(), value, garden, 2028).reason, /Save/);
    plan.crops[0].packages = [{unit:'kg',baseType:'kg',baseQty:1,price:5}];
    plan.selfSufficiency = { enabled:true, lines:[{id:'food',cropId:'tomato',qty:2,unit:'kg',frequency:'week',from:'2027-02-01',to:'2027-02-28'}] };
    const before = structuredClone(value);
    const profile = householdProfile(xml(),value,garden,2027);
    assert.ok(profile.needs.length >= 4);
    assert.equal(profile.needs[0].cropRef,cropRef);
    assert.equal(profile.crops[0].prices.find(n => n != null),5);
    assert.equal(profile.crops[0].short.length,profile.weeks.length);
    assert.match(profile.needs[0].from,/^2027-/);
    assert.deepEqual(value,before);
    plan.selfSufficiency.lines.push({ ...plan.selfSufficiency.lines[0], id: 'unknown', unit: 'unknown-crate' });
    assert.equal(householdProfile(xml(),value,garden,2027).incomplete, true);
    plan.selfSufficiency.lines.shift();
    assert.match(householdProfile(xml(),value,garden,2027).reason, /conversions/);
});
test('accepted planting projection separates owner gardens and infers seeds or starters from scheduler methods', () => { // NEW
    const value = workspace(), seeded = purchasingFacts(xml(), value, 2027); // NEW
    assert.equal(seeded.gardens.length, 2); assert.equal(seeded.requirements.filter(row => row.section === 'seeds').length, 2); // NEW
    assert.equal(seeded.requirements.find(row => row.section === 'seeds').quantity, 13); // NEW
    assert.equal(seeded.requirements.find(row => row.section === 'irrigation').quantity, 12); // NEW
    const starters = purchasingFacts(xml('transplant.purchased'), value, 2027); // NEW
    assert.equal(starters.requirements.filter(row => row.section === 'starters').length, 2); // NEW
    assert.equal(starters.requirements.find(row => row.section === 'starters').quantity, 10); // NEW
    assert.equal(starters.starterTasks.length, 2); // NEW
    assert.equal(purchasingFacts(xml('transplant.purchased', true), value, 2027).requirements.filter(row => row.section === 'starters').length, 0); // NEW
}); // NEW
test('missing starter stock and explicit zero both leave demand uncovered', () => { // NEW
    const value = workspace(), snapshot = purchasingFacts(xml('transplant.purchased'), value, 2027), first = snapshot.requirements.find(row => row.section === 'starters'); // NEW
    assert.equal(P.bom(value.procurement, snapshot.requirements, [], snapshot.stock).rows.find(row => row.id === first.id).available, 0); // NEW
    value.procurement.starters.items = [{ cropRef, name: 'Tomato', plants: 0 }]; // NEW
    const known = purchasingFacts(xml('transplant.purchased'), value, 2027); // NEW
    assert.equal(P.bom(value.procurement, known.requirements, [], known.stock).rows.find(row => row.id === first.id).available, 0); // NEW
}); // NEW
test('unknown propagation methods remain unresolved and household projection leaves saved targets intact', () => { // NEW
    const value = workspace(), before = structuredClone(value.plans), snapshot = purchasingFacts(xml('transplant.cutting'), value, 2027); // NEW
    assert.match(snapshot.requirements.find(row => row.section === 'starters').issue, /propagation/); // NEW
    householdNeeds(xml(), value, { pageId: 'page', gardenId: 'north' }, 2027); // NEW
    assert.deepEqual(value.plans, before); // NEW
}); // NEW
test('seed placeholders remain unknown until an explicit stock count is saved', () => { // NEW
    let value = workspace(); value.seeds.items = [{ cropRef, seeds: 0, unit: 'seed', seedsPerUnit: 1, stockEntered: false }]; // NEW
    const before = purchasingFacts(xml(), value, 2027), key = P.resource(before.requirements.find(row => row.section === 'seeds')); // NEW
    assert.equal(Object.hasOwn(before.stock, key), false); // NEW
    value = W.edit(value, { kind: 'seeds.save', items: value.seeds.items }, [references]); // NEW
    assert.equal(purchasingFacts(xml(), value, 2027).stock[key], 0); // NEW
}); // NEW
test('pending earlier-year plantings keep first claim on shared seed stock', () => { // NEW
    const value = workspace(); value.seeds.items = [{ cropRef, seeds: 20, unit: 'seed', seedsPerUnit: 1 }]; value.plans['2026'] = { ...structuredClone(value.plans['2027']), year: 2026 }; // NEW
    const source = xml().replace('sow_date="2027-06-01"', 'sow_date="2026-06-01"'), snapshot = purchasingFacts(source, value, 2027), req = snapshot.requirements.find(row => row.section === 'seeds'); // NEW
    assert.equal(snapshot.stock[P.resource(req)], 7); // NEW
}); // NEW

test('project pipe stock is allocated once across gardens and installation uses the same measured amount', () => {
    const design = (state, length = 10) => xml().replace('</root>', cell('south-bed', 'south', {
        irrigation_assembly: '1', irrigation_assembly_type: 'bed',
        irrigation_bed_template_json: { partState: state, resolvedBomParts: [{ partId: 'pipe', quantity: length, unit: 'm' }] }
    }) + '</root>');
    const value = workspace(), facts = (state, length) => purchasingFacts(design(state, length), value, 2027);
    const material = facts('planned').materials.find(row => row.section === 'irrigation');
    P.applyStock(value, { action: 'stock.set', data: { ...material, quantity: 15 } }, [references]);
    const apply = (state, length) => {
        const result = facts(state, length);
        value.procurement.irrigation = P.reconcileIrrigation(value.procurement.irrigation, result.installations);
        return value.procurement.irrigation.items[0].quantity;
    };
    assert.equal(apply('planned'), 15);
    const projection = facts('planned');
    const rows = P.bom(value.procurement, projection.requirements, [], projection.stock).rows.filter(r => r.section === 'irrigation');
    assert.deepEqual(rows.map(row => [row.garden, row.available, row.needed]), [['north', 12, 0], ['south', 3, 7]]);
    assert.equal(apply('completed'), 5);
    assert.equal(apply('completed'), 5);
    assert.equal(apply('completed', 10.25), 4.75);
    assert.equal(apply('completed', 16), -1);
    assert.equal(facts('completed', 16).stock[P.resource(material)], 0);
    assert.equal(apply('planned'), 15);
    assert.equal(apply('planned'), 15);
    assert.deepEqual(workspace().procurement.irrigation.items, []);
});

test('the live irrigation planner allocates stock across owner pages without exposing it to another owner', async () => {
    await import('../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Owner_Workspace.js');
    const owner = globalThis.TrellisOwnerWorkspace, project = workspace();
    const material = P.irrigationMaterial({ id: 'pipe', category: 'pipe_tubing' });
    P.applyStock(project, { action: 'stock.set', data: { ...material, quantity: 15 } }, [references]);
    function element(id, attrs, parent) {
        const cell = { id, parent, children: [], getAttribute: key => attrs[key],
            value: { attributes: Object.entries(attrs).map(([name, value]) => ({ name, value })) } };
        parent?.children.push(cell);
        return cell;
    }
    function page(id, user) {
        const root = element('0', {});
        const garden = element('garden', { garden_module: '1', trellis_owner_user_id: user, trellis_references_json: JSON.stringify(references) }, root);
        element('bed', { irrigation_assembly: '1', irrigation_assembly_type: 'bed',
            irrigation_bed_template_json: JSON.stringify({ partState: 'planned', resolvedBomParts: [{ partId: 'pipe', quantity: 10, unit: 'm' }] }) }, garden);
        return { root, garden, getId: () => id };
    }
    const pages = [page('a', 'bob'), page('b', 'alice'), page('c', 'alice')];
    const ui = { pages, currentPage: pages[2], editor: { graph: {
        getModel: () => ({ getRoot: () => pages[2].root }),
        __trellisUsers: { getCurrentUser: () => ({ id: 'alice' }) }
    } } };
    const adapter = { managed: true, snapshot: { ...project, canEdit: true }, assertCurrent() {}, cellKey: () => '["c","garden"]' };
    const view = owner.irrigationView(ui, adapter, pages[2].garden);
    assert.equal(view.items.get(material.ref).quantity, 15);
    assert.equal(view.allocations.get(JSON.stringify(['pipe', material.ref])), 5);
    assert.throws(() => owner.irrigationView(ui, adapter, pages[0].garden), /owner/);
});

test('a split installed route keeps the original usage, and missing measurements cannot credit stock', () => {
    const value = workspace(), part = P.irrigationMaterial({ id: 'pipe', category: 'pipe_tubing' });
    P.applyStock(value, { action: 'stock.set', data: { ...part, quantity: 20 } }, [references]);
    const garden = { key: '["page","north"]', pageId: 'page', id: 'north', name: 'North', attributes: {} };
    const pipe = (id, length, state = 'completed') => ({
        key: JSON.stringify(['page', id]), id, attributes: { irrigation_pipe_edge: '1', irrigation_part_state: state,
            irrigation_pipe_part_id: 'pipe', ...(id === 'main' ? {} : { irrigation_installation_origin:'main' }) },
        geometry: { sourcePoint: { x: 0, y: 0 }, targetPoint: { x: length * 100, y: 0 } }
    });
    let stock = P.reconcileIrrigation(value.procurement.irrigation, []);
    const apply = cells => {
        stock = P.reconcileIrrigation(stock, P.irrigationFacts(garden, [garden, ...cells], references).installations);
        return stock.items[0].quantity;
    };
    assert.equal(apply([pipe('main', 10)]), 10);
    assert.equal(apply([pipe('first', 6), pipe('second', 4)]), 10);
    assert.equal(apply([pipe('first', 6), pipe('second', 0)]), 10);
    assert.equal(apply([pipe('first', 6), pipe('second', 4, 'planned')]), 14);
    assert.equal(apply([pipe('main', 10)]), 10);
    assert.equal(apply([pipe('main', 10, 'planned')]), 20);
});

test('a delivered starter pack increases the counted stock and cancellation keeps the plants already received', () => {
    const value = workspace();
    const material = { ref: cropRef, unit: 'plant', name: 'Tomato' };
    P.applyStock(value, { action: 'stock.set', data: { ...material, section: 'starters', quantity: 2 } }, [references]);
    value.procurement.orders.push({ id: 'plants', status: 'ordered', supplier: 'Farm', currency: 'USD',
        lines: [{ id: 'line', catalogueId: 'plugs', section: 'starters', product: { ...material, id: 'tray', sku: '12', packQuantity: 12 },
            received: 0, quantity: 2, allocations: [{ key: 'first', gardenKey: 'north', quantity: 12 }] }] });
    const input = { kind: 'procurement', action: 'order.receive', data: { id: 'plants', lineId: 'line', received: 12 } };
    const received = W.edit(value, input, [references]);
    assert.equal(received.procurement.starters.items[0].plants, 14);
    assert.deepEqual(W.edit(received, input, [references]), received);
    received.procurement.starters.reservations.first = { key: P.stockKey(material), quantity: 10 };
    assert.throws(() => W.edit(received, { ...input, action: 'order.correctReceipt', data: { ...input.data, received: 5 } }, [references]), /reserved/);
    const cancelled = W.edit(received, { kind: 'procurement', action: 'order.update', data: { id: 'plants', status: 'cancelled' } }, [references]);
    assert.equal(cancelled.procurement.starters.items[0].plants, 14);
    assert.throws(() => W.edit(cancelled, input, [references]), /placed order/);
});

test('legacy irrigation paths retain measured demand and require review for unmeasured routes', () => { // NEW
    const parsed = inspectDiagram(xml()), garden = parsed.cells.find(cell => cell.id === 'south'); // NEW
    garden.node.setAttribute('irrigation_paths_json', JSON.stringify({ paths: [{ pipeSegments: [{ pipePartId: 'pipe', lengthFt: 10, partState: 'planned' }, { pipePartId: 'pipe', lengthFt: 30, partState: 'completed' }] }] })); // NEW
    let row = purchasingFacts(parsed.document.serialize(), workspace(), 2027).requirements.find(row => row.section === 'irrigation' && row.garden === 'south'); // NEW
    assert.equal(row.quantity, 3.048); assert.equal(row.issue, ''); // NEW
    garden.node.setAttribute('irrigation_paths_json', JSON.stringify({ paths: [{ pipePartId: 'pipe' }] })); // NEW
    row = purchasingFacts(parsed.document.serialize(), workspace(), 2027).requirements.find(row => row.section === 'irrigation' && row.garden === 'south'); // NEW
    assert.equal(row.quantity, 0); assert.match(row.issue, /route length/); // NEW
}); // NEW


test('a planned 900-unit bent pipe adds nine metres to the existing twelve', () => { // NEW
    const pipe='<object id="demoedge" irrigation_pipe_edge="1" irrigation_pipe_part_id="pipe" irrigation_part_state="planned"><mxCell edge="1" parent="north"><mxGeometry relative="1" as="geometry"><mxPoint x="0" y="0" as="sourcePoint"/><Array as="points"><mxPoint x="300" y="0"/></Array><mxPoint x="300" y="600" as="targetPoint"/></mxGeometry></mxCell></object>';
    const facts=purchasingFacts(xml().replace('</root>',pipe+'</root>'),workspace(),2027);
    assert.equal(facts.requirements.find(r=>r.section==='irrigation').quantity,21);
});

test('modern pipes ignore stale paths, round supplier packs after measurement, and block unresolved routes', () => {
    const make = points => {
        const parsed = inspectDiagram(xml()), garden = parsed.cells.find(row => row.id === 'south');
        garden.node.setAttribute('irrigation_paths_json',JSON.stringify({paths:[{pipeSegments:[{edgeId:'saved-edge',pipePartId:'pipe',lengthFt:3.954 / 0.3048}]}]}));
        const edge = '<object id="saved-edge" irrigation_pipe_edge="1" irrigation_pipe_part_id="pipe"><mxCell edge="1" parent="south"><mxGeometry relative="1" as="geometry">' + points + '</mxGeometry></mxCell></object>';
        const saved = parsed.document.serialize().replace('</root>',edge + '</root>');
        return purchasingFacts(saved,workspace(),2027).requirements.find(row => row.garden === 'south' && row.section === 'irrigation');
    };
    const measured = units => make('<mxPoint as="sourcePoint"/><mxPoint as="targetPoint" x="' + units + '"/>');
    const original = measured(395.4), moved = measured(1005);
    const state = P.empty();
    state.catalogues = [P.catalogue({ id:'pipe-list',name:'Supply',section:'irrigation',supplier:'Supplier',currency:'USD',
        owner:'alice', projectId:'diagram',revision:1,items:[{ id:'roll', name:'Pipe',sku:'1M',ref:moved.ref,unit:'m',packQuantity:1,price:2 }] })];
    state.defaults.irrigation = ['pipe-list'];
    state.mappings[P.resource(moved)] = {catalogueId:'pipe-list',productId:'roll',revision:1};
    assert.equal(P.bom(state,[original]).purchases[0].packs,4);
    assert.equal(P.bom(state,[moved]).purchases[0].packs,11);
    assert.equal(P.bom(state,[moved, {...moved,id:'second',quantity:0.9}]).purchases[0].packs,11);
    const unresolved = make('<Array as="points"><mxPoint x="10"/><mxPoint x="300"/></Array>');
    assert.match(unresolved.issue,/route length/);
    assert.equal(P.bom(state,[{...unresolved,quantity:3}]).purchases.length,0);
});
