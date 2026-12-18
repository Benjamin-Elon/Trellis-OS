import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import { referenceCore as R } from '../src/main/trellis-reference-database.js'; // NEW
import '../src/main/trellis-owner-workspace.js'; // NEW
import { purchasingFacts, householdNeeds, householdProfile } from '../src/main/trellis-procurement-projection.js';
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
test('missing starter stock permits manual fallback and explicit zero becomes known stock', () => { // NEW
    const value = workspace(), snapshot = purchasingFacts(xml('transplant.purchased'), value, 2027), first = snapshot.requirements.find(row => row.section === 'starters'); // NEW
    value.procurement.manual[first.id] = 5; assert.equal(P.bom(value.procurement, snapshot.requirements, [], snapshot.stock).rows.find(row => row.id === first.id).available, 5); // NEW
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
test('automatic seed placeholders permit manual availability until an explicit stock count is saved', () => { // NEW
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
