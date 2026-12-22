import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import '../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Procurement_Core.js'; // NEW
import '../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Seeds_Core.js'; // NEW
import '../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Owner_Workspace_Core.js'; // NEW
const P = globalThis.TrellisProcurementCore, W = globalThis.TrellisOwnerWorkspaceCore; // NEW
const scope = { projectId: 'project', ownerIdentityId: 'alice' }; // NEW
const cat = (extra = {}) => P.catalogue({ id: 'catalogue', name: 'Seeds', section: 'seeds', supplier: 'Supplier', currency: 'USD', owner: 'alice', projectId: 'project', revision: 1, items: [{ id: 'carrot', name: 'Carrot', sku: 'CAR-100', ref: 'carrot', unit: 'seed', packQuantity: 100, price: 3.5 }], ...extra }); // NEW
const requirement = (id, quantity, gardenKey = id) => ({ id, gardenKey, garden: gardenKey, section: 'seeds', ref: 'carrot', varietyRef: '', quantity, unit: 'seed', needDate: '2027-06-01' }); // NEW
function configured() { const state = P.empty(); state.catalogues = [cat()]; state.defaults.seeds = ['catalogue']; state.mappings[P.resource(requirement('a', 60))] = { catalogueId: 'catalogue', productId: 'carrot', revision: 1 }; return state; } // NEW
test('shared supplier packs round after garden quantities combine and retain allocations', () => { // NEW
    const result = P.bom(configured(), [requirement('a', 60), requirement('b', 40)]); // NEW
    assert.equal(result.purchases.length, 1); assert.equal(result.purchases[0].packs, 1); assert.equal(result.purchases[0].estimate, 3.5); // NEW
    assert.deepEqual(result.purchases[0].allocations.map(row => row.quantity), [60, 40]); // NEW
}); // NEW
test('the shopping list has a single physical count for all requirements', () => {
    const state = configured(), req = requirement('a', 60);
    assert.equal(P.bom(state, [req]).rows[0].needed, 60);
    assert.equal(P.bom(state, [req], [], { [P.resource(req)]: 30 }).rows[0].needed, 30);
    assert.throws(() => P.edit(state, { action: 'manual.set', data: { key: 'a', quantity: 30 } }, scope), /Unsupported/);
});
test('one stock pool is allocated once, earliest need first', () => { // NEW
    const a = requirement('a', 60), b = { ...requirement('b', 60), needDate: '2027-05-01' }; // NEW
    const result = P.bom(configured(), [a, b], [], { [P.resource(a)]: 80 }); // NEW
    assert.deepEqual(result.rows.map(row => [row.id, row.available]), [['b', 60], ['a', 20]]); // NEW
    assert.equal(result.purchases[0].needed, 40); // NEW
}); // NEW

test('draft pack quantities are editable without covering demand and freeze when placed', () => { // NEW
    let state = P.edit(configured(), { action: 'order.create', data: { id: 'draft', supplier: 'Supplier', currency: 'USD', lines: [{ id: 'line', catalogueId: 'catalogue', section: 'seeds', product: cat().items[0], quantity: 1, allocations: [{ key: 'a', gardenKey: 'a', quantity: 60 }] }] } }, scope); // NEW
    state = P.edit(state, { action: 'order.update', data: { id: 'draft', lineId: 'line', quantity: 2 } }, scope); // NEW
    assert.equal(state.orders[0].lines[0].quantity, 2); assert.equal(P.bom(state, [requirement('a', 60)]).rows[0].needed, 60); // NEW
    assert.throws(() => P.edit(state, { action: 'order.update', data: { id: 'draft', lineId: 'line', quantity: 0 } }, scope), /Receipt|allocations/); // NEW
    state = P.edit(state, { action: 'order.update', data: { id: 'draft', status: 'ordered' } }, scope); // NEW
    assert.throws(() => P.edit(state, { action: 'order.update', data: { id: 'draft', lineId: 'line', quantity: 3 } }, scope), /Only a draft/); // NEW
    assert.equal(P.bom(state, [requirement('a', 60)]).rows[0].needed, 0); // NEW
}); // NEW
test('partial receipts move coverage from outstanding orders into stock without creating another garden purchase', () => { // NEW
    const state = configured(), a = requirement('a', 60), b = requirement('b', 40); // NEW
    state.orders = [{ id: 'order', supplier: 'Supplier', currency: 'USD', status: 'ordered', lines: [{ id: 'line', catalogueId: 'catalogue', product: cat().items[0], section: 'seeds', quantity: 1, received: 60, allocations: [{ key: 'a', gardenKey: 'a', quantity: 60 }, { key: 'b', gardenKey: 'b', quantity: 40 }] }] }]; // NEW
    const result = P.bom(state, [a, b], [], { [P.resource(a)]: 60 }); // NEW
    assert.deepEqual(result.rows.map(row => [row.available, row.onOrder, row.needed]), [[60, 0, 0], [0, 40, 0]]); assert.equal(result.purchases.length, 0); // NEW
}); // NEW
test('placed orders cover requirements; partial deliveries credit the owner once', () => { // NEW
    let state = configured(); const req = requirement('a', 100); // NEW
    state = P.edit(state, { action: 'order.create', data: { id: 'order', supplier: 'Supplier', currency: 'USD', lines: [{ id: 'line', catalogueId: 'catalogue', product: cat().items[0], section: 'seeds', quantity: 1, allocations: [{ key: 'a', gardenKey: 'a', quantity: 100 }] }] } }, scope); // NEW
    assert.equal(P.bom(state, [req]).rows[0].needed, 100); // NEW
    state = P.edit(state, { action: 'order.update', data: { id: 'order', status: 'ordered' } }, scope); // NEW
    assert.equal(P.bom(state, [req]).rows[0].needed, 0); // NEW
    // A new garden can use the same material if the original planting is removed.
    assert.equal(P.bom(state, [requirement('replacement', 100)]).rows[0].onOrder, 100);
    const supply = { ...W.empty(scope), procurement: state };
    const refs = [{ current: 'v', manifests: { v: { heads: { carrot: 'v' } } }, bindings: { carrot: { table: 'Plants' } } }];
    const receive = (value, received, action = 'order.receive') => W.edit(value, { kind: 'procurement', action, data: { id: 'order', lineId: 'line', received } }, refs);
    assert.throws(() => receive(supply, 30, 'order.update'), /Record receipt/);
    assert.throws(() => receive(supply, 101), /exceeds/);
    assert.throws(() => receive(supply, 0.5), /whole/);
    const first = receive(supply, 30);
    assert.deepEqual(receive(first, 30), first);
    const second = receive(first, 80);
    assert.equal(second.seeds.items[0].seeds, 80);
    assert.equal(first.seeds.items[0].seeds, 30);
    assert.equal(P.bom(second.procurement, [req], [], P.balances(second)).rows[0].onOrder, 20);
    const complete = receive(second, 100);
    complete.procurement.orders[0].status = 'received';
    assert.deepEqual(receive(complete, 80, 'order.correctReceipt'), second);
    const protectedPlan = structuredClone(complete);
    protectedPlan.plans['2027'] = { year: 2027, crops: [{ cropRef: 'carrot', seedsReq: 90 }] };
    assert.throws(() => receive(protectedPlan, 80, 'order.correctReceipt'), /used or reserved/);
    complete.seeds.items[0].seeds = 10;
    assert.throws(() => receive(complete, 80, 'order.correctReceipt'), /used or reserved/);
    complete.seeds.items[0].seeds = 100;
    complete.seeds = globalThis.TrellisSeedsCore.reserve(complete.seeds, 'gift', [{ cropRef:'carrot', seeds:90 }]);
    assert.throws(() => receive(complete, 80, 'order.correctReceipt'), /used or reserved/);
    state = first.procurement;
    state = P.edit(state, { action: 'order.update', data: { id: 'order', status: 'cancelled' } }, scope); // NEW
    assert.equal(P.bom(state, [req], [], { [P.resource(req)]: 30 }).rows[0].needed, 70); // NEW
}); // NEW
test('adoption preserves versions and stale mappings require explicit review', () => { // NEW
    let state = configured(); const updated = cat({ revision: 2, items: [{ ...cat().items[0], packQuantity: 250 }] }); // NEW
    state.catalogues = []; state = P.edit(state, { action: 'catalogue.adopt', data: { catalogue: cat() } }, scope); // NEW
    assert.equal(P.bom(state, [requirement('a', 100)], [updated]).purchases[0].packs, 1); // NEW
    state = P.edit(state, { action: 'catalogue.adopt', data: { catalogue: updated } }, scope); // NEW
    assert.equal(state.history[0].revision, 1); assert.match(P.bom(state, [requirement('a', 100)]).rows[0].issue, /Choose/); // NEW
    assert.throws(() => P.edit(state, { action: 'catalogue.adopt', data: { catalogue: cat() } }, scope), /older/); // NEW
}); // NEW
test('CSV handles quoted delimiters and rejects malformed fields, multiline names and duplicate imports', () => { // CHANGE: supplier names deliberately exclude control characters.
    const rows = P.parseCsv('id,name,sku,ref,unit,packQuantity,price\r\nx,"Carrot, \"Nantes\"",CAR,carrot,seed,100,3.5'.replace('\"Nantes\"', '""Nantes""')); // NEW
    assert.equal(rows[0].name, 'Carrot, "Nantes"'); // NEW
    assert.throws(() => P.parseCsv('id,name,sku,unit,packQuantity\nx,"Carrot,CAR,seed,100'), /unclosed/); // NEW
    assert.throws(() => P.catalogue({ ...cat(), items: [cat().items[0], cat().items[0]] }), /Duplicate/); // NEW
    assert.throws(() => P.parseCsv('id,name,sku,unit,packQuantity\r\nx,"Carrot\nNantes",CAR,seed,100'), /Invalid product name/); // NEW
    assert.throws(() => P.parseCsv('id,name,sku,unit,packQuantity\nx,"Carrot"trailing,CAR,seed,100'), /quote/i); // NEW
    const imported = P.parseCsv('id,name,sku,unit,packQuantity\nx,Carrot,CAR,seed,100\nx,Carrot,CAR,seed,100'); assert.throws(() => P.catalogue({ ...cat(), items: imported }), /Duplicate/); // NEW: duplicate import rows are rejected by the catalogue save boundary.
}); // NEW
test('starter usage survives retry, reopen, quantity corrections and historic baselining', () => { // NEW
    const task = { id: 'task', cropRef: 'tomato', quantity: 10, completed: false }; // NEW
    let state = P.reconcileStarters({ items: [{ cropRef: 'tomato', name: 'Tomato', plants: 30 }] }, [task]); // NEW
    assert.equal(state.reservations.task.quantity, 10); // NEW
    state = P.reconcileStarters(state, [{ ...task, completed: true }]); assert.equal(state.items[0].plants, 20); // NEW
    state = P.reconcileStarters(state, [{ ...task, completed: true }]); assert.equal(state.items[0].plants, 20); // NEW
    state = P.reconcileStarters(state, [{ ...task, quantity: 12, completed: true }]); assert.equal(state.items[0].plants, 18); // NEW
    state = P.reconcileStarters(state, [task]); assert.equal(state.items[0].plants, 30); // NEW
    const baseline = P.reconcileStarters({ items: [{ cropRef: 'tomato', name: 'Tomato', plants: 30 }] }, [{ ...task, completed: true }]); assert.equal(baseline.items[0].plants, 30); // NEW
}); // NEW
test('public catalogue projections exclude orders, mappings and balances', () => { // NEW
    const state = configured(); state.starters.items.push({ cropRef: 'carrot', plants: 99 }); // NEW
    const pub = P.publication(state); assert.deepEqual(Object.keys(pub).sort(), ['catalogues', 'defaults', 'version']); // NEW
    assert.throws(() => P.validatePublication({ ...pub, orders: [] }, scope), /Invalid public/); // NEW
    assert.throws(() => P.validatePublication(pub, { ...scope, ownerIdentityId: 'bob' }), /publisher/); // NEW
}); // NEW
test('CSA availability rejects private details and matches only overlapping unmet crops', () => { // NEW
    const summary = [{ id: 'carrot', cropRef: 'carrot', name: 'Carrot', periods: [{ from: '2027-06-01', to: '2027-06-14' }, { from: '2027-08-01', to: '2027-08-14' }] }]; // NEW
    assert.equal(P.matchSeason(summary, [{ cropRef: 'carrot', from: '2027-06-07', to: '2027-06-13', quantity: 2 }]).score, 1); // NEW
    assert.equal(P.matchSeason(summary, [{ cropRef: 'carrot', from: '2027-07-01', to: '2027-07-07', quantity: 2 }]).score, 0); // NEW
    assert.throws(() => P.availability([{ ...summary[0], quantity: 100 }]), /Only crop/); // NEW
    assert.throws(() => P.availability([{ ...summary[0], periods: [{ from: '2027-02-29', to: '2027-03-01' }] }]), /valid calendar/); // NEW
}); // NEW
test('version 2 owner records migrate with empty purchasing and preserve commercial plans byte for byte', () => { // NEW
    const current = W.empty(scope), legacy = { ...current, version: 2 }; delete legacy.procurement; // NEW
    legacy.plans['2027'] = { year: 2027, demands: [{ id: 'sale', qty: 7 }], csa: { enabled: true, boxesPerWeek: 20 } }; // NEW
    const result = W.normalize(legacy); assert.equal(result.version, 3); assert.deepEqual(result.plans, legacy.plans); assert.deepEqual(result.procurement, P.empty()); // NEW
    assert.throws(() => W.normalize({ ...legacy, procurement: P.empty() }), /version 3/); // NEW
}); // NEW

