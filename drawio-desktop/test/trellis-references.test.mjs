/** Portable references, owner authority and SQL isolation regression coverage. */ // NEW
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url'; // NEW
import { deflateRawSync } from 'node:zlib'; // CHANGE
import { createReferenceDatabaseService, materialize, snapshotDatabase, referenceCore as C } from '../src/main/trellis-reference-database.js';
import { validateReferenceChanges } from '../src/main/trellis-reference-policy.js';
import { diffObjects } from '../src/main/trellis-collaboration-protocol.js'; // CHANGE
import { transactCurrent } from './helpers/current-transaction.mjs'; // NEW: security protections run through the replacement validator.
const table = (columns, pk, foreignKeys = []) => ({ columns: columns.map(([name, type]) => ({ name, type, notnull: 0, dflt_value: null, pk: pk.indexOf(name) + 1 })), pk, foreignKeys });
test('equipment preflight compares all owner gardens and keeps private changes out of the batch', () => {
    const equipment = items => ({equipment_inventory_json: {version: 1, items}});
    const tool = {id:'shovel', name:'Shovel'}, other = {id:'wheelbarrow', name:'Wheelbarrow'};
    const base = C.putCatalogBatch(C.newStore({}), equipment([tool, other]));
    const fork = {id:'fork', name:'Fork'};
    const stores = [base, C.putCatalogBatch(C.newStore({}), equipment([fork]))];
    const privateFields = {status:'rented', quantity:2, notes:'private note', storageLocation:'shed', purchaseCost:37, replacementCost:40, maintenanceCost:5};
    const changes = items => C.equipmentChanges(base, stores, equipment(items));
    assert.deepEqual(changes([{...tool,...privateFields}, fork]).updates, {});
    assert.deepEqual(changes([]).updates, {});
    const edited = {...tool, illustrationId:'shovel_round_point'};
    const {missing, updates} = changes([{...edited,...privateFields}, fork]);
    assert.deepEqual(missing,[edited]);
    const batch = C.equipmentApproval(base, updates, 'owner', {gardenId:'g'});
    assert.deepEqual(C.catalog(batch.store, 'equipment_inventory_json').items, [edited, other]);
    assert.ok(!JSON.stringify(batch.request).includes('private note'));
    const before = {references: JSON.stringify(base)};
    const after = {references: JSON.stringify(batch.store), proposals: JSON.stringify({version:1,requests:[batch.request],decisions:[batch.decision]})};
    assert.throws(() => C.validateTransition(before, after, {actor:'owner', editor:true, owner:false, gardenId:'g'}), /owner/);
});

function fixture(name = 'Lettuce') {
    return C.capture({ schema: {
        Plants: table([['plant_id', 'INTEGER'], ['plant_name', 'TEXT'], ['spacing_cm', 'REAL'], ['yield_per_plant_kg', 'REAL']], ['plant_id']),
        PlantVarieties: table([['variety_id', 'INTEGER'], ['plant_id', 'INTEGER'], ['variety_name', 'TEXT']], ['variety_id'], [{ id: 0, seq: 0, table: 'Plants', from: 'plant_id', to: 'plant_id' }])
    }, tables: { Plants: [{ plant_id: 1, plant_name: name, spacing_cm: 20, yield_per_plant_kg: 1 }], PlantVarieties: [{ variety_id: 10, plant_id: 1, variety_name: 'Early' }] } });
}
const plantEntity = store => Object.entries(store.bindings).find(([, value]) => value.table === 'Plants')[0];
function edit(store, patch) { const entity = plantEntity(store), old = store.revisions[store.manifests[store.current].heads[entity]]; return C.publish(store, [C.revision(entity, old.kind, { ...old.data, ...patch }, false, { source: 'test' })]); }
const proposal = (base, candidate) => C.proposal(base, candidate, 'editor', { gardenId: 'source' }, { gardenId: 'garden' });

/** Independent garden identities deliberately reuse numeric crop keys and equipment IDs. */ // CHANGE
function recipeCopyFixture(name) { // CHANGE
    const snapshot = C.project(fixture(name)); snapshot.schema.PlantingMethods = table([['method_id', 'TEXT'], ['method_name', 'TEXT']], ['method_id']); snapshot.tables.PlantingMethods = [{ method_id: 'direct_sow.field', method_name: 'Direct sow' }]; // CHANGE
    let store = C.capture(snapshot); // CHANGE
    store = C.putCatalogBatch(store, { task_recipe_library_json: { version: 1, items: [] }, task_type_registry_json: { version: 1, items: [{ id: 'feed', name: 'Feed' }] }, equipment_inventory_json: { version: 1, items: [{ id: 'can', name: 'Watering can', relevantTaskTypes: ['feed'], quantity: 99 }] } }); return store; // CHANGE
} // CHANGE

test('recipe copying reviews foreign identities and atomically remaps crop, method, task type and equipment dependencies', () => { // CHANGE
    let source = recipeCopyFixture('Tomato'), target = recipeCopyFixture('Carrot'); // CHANGE
    source = C.putCatalog(source, 'task_recipe_library_json', { version: 1, items: [{ id: 'organic', name: 'Organic feeding', plantId: 1, plantName: 'Tomato', methodIds: ['direct_sow.field'], growthStageKeys: ['mature'], template: { version: 2, rules: [{ id: 'feed-rule', title: 'Feed', taskTypeId: 'feed', equipmentIds: ['can'] }] } }] }); // CHANGE
    const before = C.canonical(target), plan = C.recipeCopyPlan(source, target, 'organic'); assert.equal(plan.dependencies.filter(row => row.shared).length, 0); // CHANGE
    const mappings = Object.fromEntries(plan.dependencies.filter(row => row.kind !== 'table:Plants').map(row => [row.entityId, row.choices[0]?.value]).filter(([, value]) => value)); // CHANGE
    const result = C.copyRecipe(source, target, plan, mappings, 'Copied feeding'); // CHANGE
    assert.equal(C.canonical(target), before); assert.equal(result.recipe.plantId, 2); assert.equal(result.recipe.plantName, 'Tomato'); assert.notEqual(result.recipe.id, 'organic'); // CHANGE
    assert.deepEqual(result.recipe.methodIds, ['direct_sow.field']); assert.deepEqual(result.recipe.template.rules[0].equipmentIds, ['can']); // CHANGE
    assert.equal(C.project(result.store).tables.Plants.length, 2); assert.equal(C.catalog(result.store, 'equipment_inventory_json').items.length, 1); // CHANGE
    assert.throws(() => C.copyRecipe(source, result.store, plan, mappings, 'Again'), /changed/); // CHANGE
    assert.throws(() => C.copyRecipe(source, target, plan, { ...mappings, [plan.dependencies[0].entityId]: 'unknown' }, 'Bad mapping'), /valid destination/); // CHANGE
}); // CHANGE

test('recipe copying reuses shared identities, omits unrelated definitions and rejects a duplicate crop recipe name', () => { // CHANGE
    let source = recipeCopyFixture('Tomato'); source = C.putCatalog(source, 'task_recipe_library_json', { version: 1, items: [{ id: 'source', name: 'Standard', plantId: 1, plantName: 'Tomato', methodIds: ['direct_sow.field'], growthStageKeys: ['mature'], template: { version: 2, rules: [] } }] }); // CHANGE
    const target = C.putCatalog(source, 'task_recipe_library_json', { version: 1, items: [] }), plan = C.recipeCopyPlan(source, target, 'source'); assert.ok(plan.dependencies.every(row => row.shared)); // CHANGE
    const result = C.copyRecipe(source, target, plan, {}, 'Standard'); assert.equal(result.recipe.plantId, 1); assert.equal(Object.keys(result.store.bindings).length, Object.keys(target.bindings).length); // CHANGE
    const second = C.recipeCopyPlan(source, result.store, 'source'); assert.throws(() => C.copyRecipe(source, result.store, second, {}, ' standard '), /already exists/); // CHANGE
}); // CHANGE

test('variety default saves allow updated timestamps while protecting identity and unrelated overrides', () => { // CHANGE
    const snapshot = C.project(fixture()); // CHANGE
    snapshot.schema.PlantVarieties.columns.push(...['overrides_json', 'updated_at'].map(name => ({ name, type: 'TEXT', notnull: 0, dflt_value: null, pk: 0 }))); // CHANGE
    Object.assign(snapshot.tables.PlantVarieties[0], { overrides_json: JSON.stringify({ notes: 'keep' }), updated_at: '2026-01-01' }); // CHANGE
    const base = C.capture(snapshot), update = patch => { // CHANGE
        const next = C.project(base); Object.assign(next.tables.PlantVarieties[0], patch); return C.capture(next, base); // CHANGE
    }; // CHANGE
    const timing = { overrides_json: JSON.stringify({ notes: 'keep', harvest_window_days: 14 }), updated_at: '2026-11-13' }; // CHANGE
    assert.doesNotThrow(() => C.validateDefaultSave(base, update(timing), { create: true, replace: true })); // CHANGE
    assert.throws(() => C.validateDefaultSave(base, update({ ...timing, variety_name: 'Renamed' }), { create: true, replace: true }), /outside variety defaults/); // CHANGE
    assert.throws(() => C.validateDefaultSave(base, update({ ...timing, overrides_json: JSON.stringify({ notes: 'changed', harvest_window_days: 14 }) }), { create: true, replace: true }), /outside reusable defaults/); // CHANGE
    assert.throws(() => C.validateDefaultSave(base, update(timing), { create: false, replace: false }), /permission/); // CHANGE
}); // CHANGE

test('layout lookup strings and climate override keys follow portable dependencies across different numeric bindings', () => { // NEW
    const snapshot = C.project(fixture()); snapshot.schema.Cities = table([['city_id', 'INTEGER'], ['city_name', 'TEXT']], ['city_id']); snapshot.tables.Cities = [{ city_id: 1, city_name: 'Test City' }]; // NEW
    snapshot.schema.CompanionSetLayoutDefaults = table([['set_default_id', 'INTEGER'], ['crop_set_key', 'TEXT'], ['layout_json', 'TEXT']], ['set_default_id']); snapshot.tables.CompanionSetLayoutDefaults = [{ set_default_id: 1, crop_set_key: 'p:1+v:10', layout_json: JSON.stringify({ cropSetKey: 'p:1+v:10', rows: [{ identityKey: 'p:1', plantId: 1 }, { identityKey: 'v:10', plantId: 1, varietyId: 10 }] }) }]; // NEW
    let source = C.capture(snapshot); source = C.putCatalog(source, 'scheduler_climate_model_plant_overrides_json', { 'test city::1': { enabled: true } }); const target = C.capture(snapshot); // NEW
    const request = C.proposal(C.newStore(source.schema), source, 'editor', {}, {}), result = C.review(target, request, request.changes.map(item => item.entityId)), rows = C.project(result.store).tables; // NEW
    const plantId = result.store.bindings[plantEntity(source)].key.plant_id, varietyEntity = Object.entries(source.bindings).find(([, binding]) => binding.table === 'PlantVarieties')[0], varietyId = result.store.bindings[varietyEntity].key.variety_id; // NEW
    const layout = rows.CompanionSetLayoutDefaults.find(row => row.set_default_id !== 1); assert.equal(layout.crop_set_key, 'p:' + plantId + '+v:' + varietyId); assert.equal(JSON.parse(layout.layout_json).rows[1].varietyId, varietyId); // NEW
    assert.ok(C.catalog(result.store, 'scheduler_climate_model_plant_overrides_json')['test city::' + plantId]); // NEW
}); // NEW
test('pinned manifests retain values while accepted heads advance and retirement preserves history', () => {
    const base = fixture(), next = edit(base, { spacing_cm: 30 }), retired = C.retire(next, plantEntity(next), true);
    assert.equal(C.project(retired, base.current).tables.Plants[0].spacing_cm, 20);
    assert.equal(C.project(retired).tables.Plants[0].spacing_cm, 30);
    assert.equal(C.project(retired).entities.find(item => item.table === 'Plants').retired, true);
    assert.equal(C.project(C.retire(retired, plantEntity(retired), false)).entities.find(item => item.table === 'Plants').retired, false);
});
test('relationships use portable identity rather than matching recipient numeric IDs or names', () => {
    const source = fixture('Lettuce'), target = fixture('Carrot'), request = C.proposal(C.newStore(source.schema), source, 'editor', {}, { gardenId: 'garden' });
    const result = C.review(target, request, request.changes.map(item => item.entityId));
    const rows = C.project(result.store).tables;
    assert.equal(rows.Plants.length, 2);
    const lettuce = rows.Plants.find(row => row.plant_name === 'Lettuce');
    assert.notEqual(lettuce.plant_id, 1);
    assert.equal(rows.PlantVarieties.find(row => row.variety_id !== 10).plant_id, lettuce.plant_id);
});
test('three-way merging preserves unrelated changes and requires explicit choices for same-field edits', () => {
    const base = fixture(), request = proposal(base, edit(base, { spacing_cm: 30 })), current = edit(base, { yield_per_plant_kg: 2 });
    let result = C.review(current, request, [plantEntity(base)]);
    assert.equal(result.conflicts.length, 0); assert.equal(C.project(result.store).tables.Plants[0].yield_per_plant_kg, 2);
    result = C.review(edit(base, { spacing_cm: 40 }), request, [plantEntity(base)]);
    assert.equal(result.conflicts[0].path, '/data/spacing_cm');
    result = C.review(edit(base, { spacing_cm: 40 }), request, [plantEntity(base)], { [plantEntity(base)]: { '/data/spacing_cm': 'incoming' } });
    assert.equal(result.conflicts.length, 0); assert.equal(C.project(result.store).tables.Plants[0].spacing_cm, 30);
    assert.equal(C.merge([1], [2], [3]).conflicts.length, 1);
});
test('template snapshots exclude pending messages and reset operational inventory', () => {
    let store = fixture(); store = C.putCatalogBatch(store, { equipment_inventory_json: { version: 1, items: [{ id: 'tractor', name: 'Tractor', status: 'owned', purchaseDate: '2026-01-01', availability: { mode: 'always' }, capabilities: ['till'] }] }, equipment_capability_registry_json: { version: 1, items: [{ id: 'till', name: 'Till' }] } }); // CHANGE
    const copied = C.template(edit(store, { spacing_cm: 30 }));
    assert.equal(Object.keys(copied.manifests).length, 1); assert.equal(copied.proposals, undefined);
    const equipment = C.resetInventory('equipment_inventory_json', C.catalog(copied, 'equipment_inventory_json'));
    assert.equal(equipment.items[0].status, 'wishlist'); assert.equal(equipment.items[0].purchaseDate, undefined); assert.equal(equipment.items[0].availability, undefined);
    assert.deepEqual(C.resetInventory('irrigation_catalog_json', { items: [{ id: 'pipe', stockState: 'owned', stockQuantity: 10 }] }).items[0], { id: 'pipe', stockState: 'unknown', stockQuantity: 0 });
});
test('catalog proposals select individual definitions and preserve a distinct item untouched', () => {
    let base = fixture(); base = C.putCatalog(base, 'task_type_registry_json', { version: 1, items: [{ id: 'sow', name: 'Sow' }, { id: 'water', name: 'Water' }] });
    const candidate = C.putCatalog(base, 'task_type_registry_json', { version: 1, items: [{ id: 'sow', name: 'Sow seeds' }, { id: 'water', name: 'Water beds' }] });
    const request = proposal(base, candidate); assert.equal(request.changes.filter(item => !item.dependency).length, 2);
    const selected = request.changes.find(item => item.candidate.data.item.id === 'water').entityId;
    const reviewed = C.review(base, request, [selected]);
    assert.deepEqual(C.catalog(reviewed.store, 'task_type_registry_json').items.map(item => item.name), ['Sow', 'Water beds']);
});
const emptyLog = () => ({ version: 1, requests: [], decisions: [] });
function envelope(store, log = emptyLog()) { return { references: JSON.stringify(store), proposals: JSON.stringify(log), catalogs: {} }; }
test('owner acceptance validates exact proposal data, stale bases, immutable messages and item idempotency', () => {
    const base = fixture(), request = proposal(base, edit(base, { spacing_cm: 30 })), log = { ...emptyLog(), requests: [request] }, selected = [plantEntity(base)], result = C.review(base, request, selected);
    const decision = { id: 'decision', proposalId: request.id, actor: 'owner', items: selected, status: 'accepted', before: base.current, after: result.store.current, resolutions: {} };
    const nextLog = { ...log, decisions: [decision] }, before = envelope(base, log), after = envelope(result.store, nextLog), policy = { actor: 'owner', owner: true, editor: true, gardenId: 'garden' };
    assert.equal(C.validateTransition(before, after, policy), true);
    assert.throws(() => C.validateTransition(before, after, { ...policy, actor: 'admin', owner: false }), /owner/);
    const tampered = C.clone(result.store); tampered.revisions[tampered.manifests[tampered.current].heads[plantEntity(base)]].data.spacing_cm = 999;
    assert.throws(() => C.validateTransition(before, envelope(tampered, nextLog), policy), /reviewed/);
    assert.throws(() => C.validateTransition(before, envelope(result.store, { ...nextLog, decisions: [{ ...decision, before: 'stale' }] }), policy), /stale/);
    assert.throws(() => C.logValid({ ...nextLog, decisions: [decision, { ...decision, id: 'duplicate' }] }), /Duplicate/);
    assert.throws(() => C.validateTransition(after, envelope(result.store, emptyLog()), policy), /immutable/);
});
test('only editors can append their own typed proposals, including when an administrator is not the owner', () => {
    const base = fixture(), request = proposal(base, edit(base, { spacing_cm: 30 })), before = envelope(base), after = envelope(base, { ...emptyLog(), requests: [request] });
    assert.equal(C.validateTransition(before, after, { actor: 'editor', editor: true, owner: false, gardenId: 'garden' }), true);
    assert.throws(() => C.validateTransition(before, after, { actor: 'viewer', editor: false, owner: false, gardenId: 'garden' }), /editor/);
    assert.throws(() => C.validateTransition(before, after, { actor: 'other', editor: true, owner: true, gardenId: 'garden' }), /own proposal/);
});
test('missing manifests, corrupted revisions and missing dependencies never fall back to local data', () => {
    const base = fixture(); assert.throws(() => C.project(base, 'missing'), /missing/);
    const corrupt = C.clone(base), entity = plantEntity(corrupt); delete corrupt.revisions[corrupt.manifests[corrupt.current].heads[entity]];
    assert.throws(() => C.project(corrupt), /identity/);
    const dependency = C.clone(base); delete dependency.manifests[dependency.current].heads[entity]; assert.throws(() => C.validate(dependency), /relationship/);
});
test('recalculation excludes missing/arrived dates, actual work, harvest, and garden-local date boundaries', () => {
    const future = { sow_date: '2026-10-21' }, today = C.localToday('America/Los_Angeles', new Date('2026-10-21T02:00:00Z'));
    assert.equal(today, '2026-10-20'); assert.equal(C.canRecalculate(future, [], today).ok, true);
    for (const attrs of [{}, { sow_date: '2026-10-20' }, { sow_date: '2026-02-30' }, { ...future, tg_completed: '1' }, { ...future, actual_yield_kg: '2' }]) assert.equal(C.canRecalculate(attrs, [], today).ok, false);
    assert.equal(C.canRecalculate(future, [{ workflow_state: 'DOING' }], today).ok, false);
    assert.equal(C.canRecalculate(future, [{ completed: '1' }], today).ok, false);
});
// The service accepts a database constructor; this adapter exercises real SQLite without Electron's native ABI.
class Sqlite {
    constructor(filename, options = {}) { this.db = new DatabaseSync(filename, { readOnly: options.readonly }); }
    prepare(sql) { const statement = this.db.prepare(sql); return { readonly: /^\s*(SELECT|PRAGMA)\b/i.test(sql), all: (...params) => statement.all(...(Array.isArray(params[0]) ? params[0] : params)), get: (...params) => statement.get(...(Array.isArray(params[0]) ? params[0] : params)), run: (...params) => statement.run(...(Array.isArray(params[0]) ? params[0] : params)) }; } // CHANGE
    exec(sql) { return this.db.exec(sql); }
    close() { this.db.close(); }
    transaction(fn) { return () => { this.db.exec('BEGIN'); try { const result = fn(); this.db.exec('COMMIT'); return result; } catch (error) { this.db.exec('ROLLBACK'); throw error; } }; }
}
test('captured reference views keep two gardens isolated and SQL writes stay in an explicit scratch draft', async () => {
    const a = fixture(), b = fixture('Carrot'), service = createReferenceDatabaseService({ Database: Sqlite, readDefaults() { throw new Error('Local defaults must not be used.'); } });
    const first = await service.request(1, 'create', { store: a, editable: true }), second = await service.request(1, 'create', { store: b });
    const opened = await service.request(1, 'open', { scopeId: first.scopeId, readOnly: false }), read = await service.request(1, 'open', { scopeId: second.scopeId });
    await service.request(1, 'exec', { dbId: opened.dbId, sql: 'UPDATE Plants SET spacing_cm=? WHERE plant_id=?', params: [40, 1] });
    const snapshot = await service.request(1, 'snapshot', { scopeId: first.scopeId }), candidate = C.capture(snapshot.snapshot, a);
    assert.equal(C.project(a).tables.Plants[0].spacing_cm, 20); assert.equal(C.project(candidate).tables.Plants[0].spacing_cm, 40);
    assert.equal((await service.request(1, 'query', { dbId: read.dbId, sql: 'SELECT plant_name FROM Plants' })).rows[0].plant_name, 'Carrot');
    await assert.rejects(service.request(2, 'query', { dbId: opened.dbId, sql: 'SELECT * FROM Plants' }), /unavailable/);
    await assert.rejects(service.request(1, 'exec', { dbId: read.dbId, sql: 'DELETE FROM Plants' }), /read-only/);
    await assert.rejects(service.request(1, 'exec', { dbId: opened.dbId, sql: "ATTACH DATABASE 'bad' AS other" }), /schema/);
    await assert.rejects(service.request(1, 'exec', { dbId: opened.dbId, sql: "BEGIN; ATTACH DATABASE 'bad' AS other" }), /schema/); // NEW
    service.closeOwner(1); await assert.rejects(service.request(1, 'open', { scopeId: first.scopeId }), /unavailable/);
});

test('SQL draft projections preserve unique conflict targets and never recycle a deleted numeric identity', async () => { // NEW
    const snapshot = C.project(fixture()); snapshot.schema.Plants.uniqueKeys = [['plant_name']]; const store = C.capture(snapshot), db = materialize(Sqlite, store); // NEW
    try { db.prepare('INSERT INTO Plants (plant_name,spacing_cm) VALUES (?,?) ON CONFLICT(plant_name) DO UPDATE SET spacing_cm=excluded.spacing_cm').run('Lettuce', 25); assert.equal(db.prepare('SELECT spacing_cm FROM Plants WHERE plant_id=1').get().spacing_cm, 25); db.prepare('DELETE FROM PlantVarieties').run(); db.prepare('DELETE FROM Plants').run(); db.prepare('INSERT INTO Plants (plant_name) VALUES (?)').run('Basil'); assert.ok(db.prepare('SELECT plant_id FROM Plants').get().plant_id > 1); } finally { db.close(); } // NEW
}); // NEW
test('the shipped reference snapshot materializes without local database access', () => {
    const source = new Sqlite(fileURLToPath(new URL('../trellis_database/Trellis_database.sqlite', import.meta.url)), { readonly: true }); // CHANGE
    try { const snapshot = snapshotDatabase(source), store = C.capture(snapshot), projected = materialize(Sqlite, store); try { assert.equal(projected.prepare('SELECT count(*) AS n FROM Plants').get().n, snapshot.tables.Plants.length); assert.equal(store.schema['Experiment results'], undefined); } finally { projected.close(); } }
    finally { source.close(); }
});
const escaped = value => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); // NEW
function canvas(store, log, group = null, taskState = '', garden = {}) { // CHANGE
    const users = { usersEnabled: true, users: [{ id: 'owner' }, { id: 'editor' }, { id: 'manager' }, { id: 'admin', admin: true }, { id: 'viewer' }] }; // CHANGE
    const grants = [{ userId: 'editor', preset: 'gardener' }, { userId: 'manager', preset: 'coordinator' }]; // CHANGE
    const attr = values => Object.entries(values).map(([key, value]) => key + '="' + escaped(value) + '"').join(' '); // NEW
    return '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + escaped(JSON.stringify(users)) + '"><mxCell parent="0"/></object><object id="garden" ' + attr({ garden_module: '1', trellis_owner_user_id: 'owner', trellis_access_grants_json: JSON.stringify(grants), [C.ATTR]: store ? JSON.stringify(store) : '', [C.PROPOSALS]: log ? JSON.stringify(log) : '', ...garden }) + '><mxCell vertex="1" parent="1"/></object>' + (group ? '<object id="planting" ' + attr(group) + '><mxCell vertex="1" parent="garden"><mxGeometry x="1" y="2" width="100" height="100" as="geometry"/></mxCell></object><object id="task" linkedTo="planting" workflow_state="' + taskState + '"><mxCell vertex="1" parent="garden"/></object>' : '') + '</root></mxGraphModel>'; // CHANGE
} // NEW
function directSave(base, candidate, actor, log = emptyLog()) { // CHANGE
    const scope = { gardenId: 'garden', pageId: '' };
    const request = C.proposal(base, candidate, actor, scope, scope);
    const items = request.changes.filter(change => !change.dependency).map(change => change.entityId);
    request.changes = request.changes.filter(change => items.includes(change.entityId));
    const { store } = C.review(base, request, items);
    const decision = { id: C.uuid(), kind: 'save-defaults', proposalId: request.id, actor, items, status: 'accepted', before: base.current, after: store.current };
    return { store, log: { ...log, requests: [...log.requests, request], decisions: [...log.decisions, decision] } };
} // CHANGE

test('signed default saves let editors fill a gap and require a designated manager to replace it', () => { // CHANGE
    const base = edit(fixture(), { spacing_cm: null }), before = canvas(base, emptyLog());
    for (const [actor, permitted] of [['editor', true], ['manager', true], ['owner', true], ['admin', false], ['viewer', false]]) {
        const save = directSave(base, edit(base, { spacing_cm: 24 }), actor);
        const after = canvas(save.store, save.log);
        if (permitted) assert.doesNotThrow(() => validateReferenceChanges(before, after, actor));
        else assert.throws(() => validateReferenceChanges(before, after, actor), /permission|editor/);
    }
    const first = directSave(base, edit(base, { spacing_cm: 24 }), 'editor');
    const second = directSave(first.store, edit(first.store, { spacing_cm: 28 }), 'editor', first.log);
    assert.throws(() => validateReferenceChanges(before, canvas(second.store, second.log), 'editor'), /replace an existing default/);
    for (const actor of ['owner', 'manager']) {
        const one = directSave(base, edit(base, { spacing_cm: 24 }), actor);
        const two = directSave(one.store, edit(one.store, { spacing_cm: 28 }), actor, one.log);
        assert.doesNotThrow(() => validateReferenceChanges(before, canvas(two.store, two.log), actor));
    }
    const disguised = directSave(base, edit(base, { spacing_cm: 24, plant_name: 'Changed crop' }), 'manager');
    assert.throws(() => validateReferenceChanges(before, canvas(disguised.store, disguised.log), 'manager'), /outside reusable defaults/);
    const delta = diffObjects(before, canvas(first.store, first.log));
    const hold = { id: 'default-hold', kind: 'claim', schema: 2, deviceId: 'device', sessionId: 'session', userId: 'editor', clock: 1, parents: [], at: 1000, targets: delta.targets };
    const result = transactCurrent(before, [hold, { ...hold, id: 'save-default', kind: 'edit', clock: 2, parents: [hold.id], claimIds: [hold.id], at: 1001, ...delta }], 2000);
    assert.ok(result.accepted.some(item => (item.id || item) === 'save-default'), JSON.stringify(result.rejected));
}); // CHANGE

test('older garden formats are rejected even when an edit changes only diagram-stored defaults', () => { // CHANGE
    const oldGarden = canvas(null, null, null, '', { season_extension_defaults_json: JSON.stringify({ tunnel: { advance: 5 } }) }); // CHANGE
    assert.throws(() => validateReferenceChanges(oldGarden, oldGarden, 'owner'), /unsupported older format/); // CHANGE
    assert.throws(() => validateReferenceChanges(oldGarden, oldGarden, 'editor'), /unsupported older format/); // CHANGE
    const compressed = '<mxfile><diagram id="old">' + deflateRawSync(Buffer.from(encodeURIComponent(oldGarden))).toString('base64') + '</diagram></mxfile>'; // CHANGE
    assert.throws(() => validateReferenceChanges(compressed, compressed, 'owner'), /unsupported older format/); // CHANGE: compressed pages cannot bypass publication checks.
}); // CHANGE

test('native garden format requires document definitions and only permits pending gardens during creation', () => { // CHANGE
    const cell = attrs => ({ getAttribute: key => attrs[key] || '' }); // CHANGE
    assert.throws(() => C.requireGarden(cell({ garden_module: '1' })), /unsupported older format/); // CHANGE
    const pending = cell({ garden_module: '1', trellis_reference_pending: '1' }); // CHANGE
    assert.equal(C.requireGarden(pending, true), pending); assert.throws(() => C.requireGarden(pending), /Finish the new garden settings/); // CHANGE
    const native = cell({ garden_module: '1', [C.ATTR]: JSON.stringify(fixture()) }); assert.equal(C.requireGarden(native), native); // CHANGE
}); // CHANGE

test('signed setup cannot disguise an existing companion default as a new record', () => { // CHANGE
    for (const [name, id, fields] of [
        ['CompanionSetLayoutDefaults', 'set_default_id', { crop_set_key: 'p:1+v:10' }],
        ['CompanionLayoutGroupDefaults', 'group_default_id', { plant_set_key: '1', anchor_plant_id: 1 }] // CHANGE
    ]) {
        const snapshot = C.project(fixture());
        snapshot.schema[name] = table([[id, 'INTEGER'], ...Object.keys(fields).map(key => [key, key === 'anchor_plant_id' ? 'INTEGER' : 'TEXT']), ['layout_json', 'TEXT']], [id]);
        snapshot.tables[name] = [{ [id]: 1, ...fields, layout_json: JSON.stringify({ rows: [] }) }];
        const base = C.capture(snapshot);
        snapshot.tables[name].push({ [id]: 2, ...fields, layout_json: JSON.stringify({ rows: [{ spacingXCm: 40 }] }) });
        const save = directSave(base, C.capture(snapshot, base), 'editor');
        assert.throws(() => validateReferenceChanges(canvas(base, emptyLog()), canvas(save.store, save.log), 'editor'), /replace an existing.*default/);
    }
}); // CHANGE

test('saving optional defaults can accompany a planting edit with its original reference pin', () => { // CHANGE
    const base = fixture(), save = directSave(base, edit(base, { spacing_cm: 24 }), 'owner');
    const planting = { plant_id: 1, [C.PIN]: base.current, label: 'Lettuce' };
    const before = canvas(base, emptyLog(), planting, 'planned');
    const after = canvas(save.store, save.log, { ...planting, label: 'Lettuce in Bed 2' }, 'started');
    assert.doesNotThrow(() => validateReferenceChanges(before, after, 'owner'));
    const repinned = canvas(save.store, save.log, { ...planting, [C.PIN]: save.store.current }, 'started');
    assert.throws(() => validateReferenceChanges(before, repinned, 'owner'), /cannot change an existing planting pin/);
}); // CHANGE
test('the actual signed collaboration replay rejects an administrator acceptance despite their higher editing rank', () => { // NEW
    const base = fixture(), request = proposal(base, edit(base, { spacing_cm: 31 })), log = { ...emptyLog(), requests: [request] }, reviewed = C.review(base, request, [plantEntity(base)]); // NEW
    const decision = { id: 'admin-decision', proposalId: request.id, actor: 'admin', items: [plantEntity(base)], status: 'accepted', before: base.current, after: reviewed.store.current, resolutions: {} }; // NEW
    const before = canvas(base, log), after = canvas(reviewed.store, { ...log, decisions: [decision] }), delta = diffObjects(before, after); // NEW
    const hold = { id: 'hold', kind: 'claim', schema: 2, deviceId: 'device', sessionId: 'session', userId: 'admin', clock: 1, parents: [], at: 1000, targets: delta.targets }; // NEW
    const result = transactCurrent(before, [hold, { ...hold, id: 'edit', kind: 'edit', clock: 2, parents: ['hold'], claimIds: ['hold'], at: 1001, ...delta }], 2000); // NEW
    assert.equal(result.accepted.length, 0); assert.ok(result.rejected.some(item => /owner/.test(item.reason))); // NEW
    assert.throws(() => validateReferenceChanges(before, after, 'admin'), /owner/); // NEW
}); // NEW
test('reference-specific XML authority permits gardener proposals and forbids viewer proposals and mutable requests', () => { // NEW
    const base = fixture(), request = proposal(base, edit(base, { spacing_cm: 31 })), before = canvas(base, emptyLog()), after = canvas(base, { ...emptyLog(), requests: [request] }); // NEW
    assert.doesNotThrow(() => validateReferenceChanges(before, after, 'editor')); // NEW
    assert.throws(() => validateReferenceChanges(before, canvas(base, { ...emptyLog(), requests: [{ ...request, author: 'viewer' }] }), 'viewer'), /editor/); // NEW
    assert.throws(() => validateReferenceChanges(after, canvas(base, { ...emptyLog(), requests: [{ ...request, note: 'Rewritten' }] }), 'editor'), /immutable/); // NEW
}); // NEW
test('XML acceptance protects started plantings and pins while allowing an explicitly selected future planting', () => { // NEW
    const data = C.project(fixture()); data.schema.Cities = table([['city_id', 'INTEGER'], ['timezone', 'TEXT']], ['city_id']); data.tables.Cities = [{ city_id: 1, timezone: 'UTC' }]; const base = C.capture(data); // NEW
    const request = proposal(base, edit(base, { spacing_cm: 31 })), log = { ...emptyLog(), requests: [request] }, reviewed = C.review(base, request, [plantEntity(base)]); // NEW
    const group = { tiler_group: '1', plant_id: '1', city_id: '1', sow_date: '2027-04-01', [C.PIN]: base.current }, at = Date.parse('2026-10-20T12:00:00Z'); // NEW
    const decision = { id: 'owner-decision', proposalId: request.id, actor: 'owner', items: [plantEntity(base)], status: 'accepted', before: base.current, after: reviewed.store.current, resolutions: {}, plantingIds: ['planting'], at: new Date(at).toISOString() }; // NEW
    const before = canvas(base, log, group, 'TODO'), after = canvas(reviewed.store, { ...log, decisions: [decision] }, { ...group, [C.PIN]: reviewed.store.current }, 'TODO'); // NEW
    assert.doesNotThrow(() => validateReferenceChanges(before, after, 'owner', at)); // NEW
    assert.throws(() => validateReferenceChanges(canvas(base, log, group, 'DOING'), after, 'owner', at), /started/); // NEW
    assert.throws(() => validateReferenceChanges(canvas(base, log, { ...group, planting_actual_yield_kg: '2' }, 'TODO'), after, 'owner', at), /started/); // NEW
    assert.throws(() => validateReferenceChanges(before, canvas(reviewed.store, { ...log, decisions: [{ ...decision, plantingIds: [] }] }, { ...group, [C.PIN]: reviewed.store.current }, 'TODO'), 'owner', at), /unselected/); // NEW
}); // NEW
test('catalog dependencies use portable IDs and repeated saves do not manufacture definition changes', () => { // NEW
    const base = C.putCatalogBatch(fixture(), { equipment_inventory_json: { version: 1, items: [{ id: 'hoe', name: 'Hoe', capabilities: ['till'], relevantCropIds: ['1'] }] }, equipment_capability_registry_json: { version: 1, items: [{ id: 'till', name: 'Tilling' }] } }); // NEW
    const definitions = C.catalog(base, 'equipment_inventory_json'), saved = C.putCatalog(base, 'equipment_inventory_json', definitions); // NEW
    assert.equal(saved.current, base.current); assert.deepEqual(definitions.items[0].capabilities, ['till']); // NEW
    const revision = Object.values(base.revisions).find(rev => rev.data.item?.id === 'hoe' && C.references(rev.data).length); assert.ok(revision); assert.equal(C.references(revision.data).length, 2); // NEW
}); // NEW

/** Domain-specific proposal access must survive the generic content policy without allowing bundled garden edits. */ // NEW
test('signed gardener proposals reuse reference approval while unrelated bundled edits remain forbidden', () => { // NEW
    const base = fixture(), request = proposal(base, edit(base, { spacing_cm: 31 })), before = canvas(base, emptyLog()), after = canvas(base, { ...emptyLog(), requests: [request] }), delta = diffObjects(before, after); // NEW
    const claim = { schema: 6, id: 'reference-claim', kind: 'claim', sessionId: 'session', deviceId: 'device', userId: 'editor', clock: 1, at: 1000, parents: [], targets: delta.targets }; // CHANGE
    const transaction = { ...claim, ...delta, id: 'reference-edit', kind: 'edit', clock: 2, at: 1001, parents: [claim.id], claimIds: [claim.id] }; // NEW
    assert.deepEqual(transactCurrent(before, [claim, transaction], 2000).accepted, [transaction.id]); // NEW
    const mixed = after.replace('id="garden" ', 'id="garden" label="Forbidden garden rename" '), changed = { ...transaction, ...diffObjects(before, mixed) }; // NEW
    assert.deepEqual(transactCurrent(before, [claim, changed], 2000).accepted, []); // NEW
}); // NEW


test('recipe equipment selections are portable dependencies and retain explicit empty or suggested modes', () => { // NEW
    const base = C.putCatalogBatch(fixture(), { equipment_inventory_json: { version: 1, items: [{ id: 'hoe', name: 'Hoe' }] }, task_type_registry_json: { version: 1, items: [{ id: 'weeding', name: 'Weeding' }] }, task_recipe_library_json: { version: 1, items: [{ id: 'recipe', name: 'Weed', template: { version: 2, rules: [{ id: 'weed', taskTypeId: 'weeding', equipmentIds: ['hoe'] }, { id: 'manual', equipmentIds: [] }, { id: 'suggested', equipmentIds: null }] } }] } }); // NEW
    const recipe = Object.values(base.manifests[base.current].heads).map(id => base.revisions[id]).find(revision => revision.kind === 'task_recipe_library_json' && revision.data.item?.id === 'recipe'); // NEW: inspect the published portable revision rather than its intermediate draft.
    assert.equal(C.references(recipe.data).length, 2); // NEW
    const rules = C.catalog(base, 'task_recipe_library_json').items[0].template.rules; // NEW
    assert.deepEqual(rules[0].equipmentIds, ['hoe']); assert.deepEqual(rules[1].equipmentIds, []); assert.equal(rules[2].equipmentIds, null); // NEW
    assert.equal(C.putCatalog(base, 'task_recipe_library_json', C.catalog(base, 'task_recipe_library_json')).current, base.current); // NEW
}); // NEW

test('asynchronous definition verification publishes exact immutable bytes and ignores cached retransmissions', async () => { // NEW
    const store = fixture(), hash = C.snapshotDigest(C.canonical(store)), pointer = await C.registerSnapshotAsync(store, hash); // NEW
    assert.equal(pointer.digest, hash); assert.equal(Object.isFrozen(C.cachedSnapshot(hash)), true); // NEW
    assert.equal((await C.registerSnapshotAsync({ corrupt: true }, hash)).digest, hash); // NEW: a verified cache entry is reused without trusting replacement bytes.
    await assert.rejects(C.registerSnapshotAsync(store, '0'.repeat(64)), /verification/); // NEW
}); // NEW

test('shallow freezing cannot retain validation of mutable reference descendants', () => { // NEW
    const store = Object.freeze(fixture()); C.validate(store); const heads = store.manifests[store.current].heads; heads.invalid = 'missing'; // NEW
    assert.throws(() => C.validate(store), /revision identity/); delete heads.invalid; // NEW
    const pointer = C.registerSnapshot(store), cached = C.cachedSnapshot(pointer.digest); assert.equal(Object.isFrozen(cached.manifests[cached.current].heads), true); // NEW
    assert.throws(() => { cached.manifests[cached.current].heads.invalid = 'missing'; }, TypeError); // NEW
    const mutable = fixture(); C.validate(mutable); mutable.manifests[mutable.current].heads.invalid = 'missing'; C.freeze(mutable); assert.throws(() => C.validate(mutable), /revision identity/); // NEW: freezing after a mutation cannot revive an earlier validation.
}); // NEW

test('immutable definition reuse checks bounds once and invalidates when the validator changes', () => { // NEW
    const previous = globalThis.TrellisContentPolicy; let checks = 0; // NEW
    try { // NEW
        globalThis.TrellisContentPolicy = { jsonValue() { checks++; } }; const store = C.freeze(fixture()); checks = 0; C.validate(store); C.validate(store); assert.equal(checks, 1); // NEW
        globalThis.TrellisContentPolicy.jsonValue = () => { throw Error('Stricter definition bounds'); }; assert.throws(() => C.validate(store), /Stricter definition bounds/); // NEW
    } finally { globalThis.TrellisContentPolicy = previous; } // NEW
}); // NEW
