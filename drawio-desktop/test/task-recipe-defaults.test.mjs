/** Named default assignments exercise portable storage, permission boundaries and immutable history. */ // CHANGE
import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import '../drawio/src/main/webapp/js/trellis-reference-core.js'; // CHANGE
const C = globalThis.TrellisReferenceCore, kind = 'task_recipe_defaults_json', recipesKind = 'task_recipe_library_json'; // CHANGE

function fixture() { // CHANGE
    const table = (columns, pk, foreignKeys = []) => ({ columns: columns.map(name => ({ name, type: name.endsWith('_id') && name !== 'method_id' ? 'INTEGER' : 'TEXT', pk: pk.indexOf(name) + 1 })), pk, foreignKeys }); // CHANGE
    const snapshot = { schema: { // CHANGE
        Plants: table(['plant_id', 'plant_name'], ['plant_id']), // CHANGE
        PlantVarieties: table(['variety_id', 'plant_id', 'variety_name'], ['variety_id'], [{ from: 'plant_id', table: 'Plants', to: 'plant_id' }]), // CHANGE
        PlantingMethods: table(['method_id', 'method_name'], ['method_id']), // CHANGE
        PlantGrowthStages: table(['plant_id', 'stage_key', 'active'], ['plant_id', 'stage_key'], [{ from: 'plant_id', table: 'Plants', to: 'plant_id' }]) // CHANGE
    }, tables: { // CHANGE
        Plants: [{ plant_id: 1, plant_name: 'Tomato' }, { plant_id: 2, plant_name: 'Lettuce' }], // CHANGE
        PlantVarieties: [{ variety_id: 7, plant_id: 1, variety_name: 'Beefsteak' }, { variety_id: 8, plant_id: 2, variety_name: 'Little Gem' }], // CHANGE
        PlantingMethods: [{ method_id: 'direct_sow.field', method_name: 'Direct sow' }, { method_id: 'transplant.indoor', method_name: 'Transplant' }], // CHANGE
        PlantGrowthStages: [{ plant_id: 1, stage_key: 'baby', active: 1 }] // CHANGE
    } }; // CHANGE
    const recipe = { id: 'standard', name: 'Standard tomato care', plantId: 1, plantName: 'Tomato', methodIds: ['direct_sow.field', 'transplant.indoor'], growthStageKeys: ['mature', 'baby'], template: { version: 2, rules: [{ id: 'sow', title: 'Sow' }] } }; // CHANGE
    const base = C.putCatalog(C.capture(snapshot), recipesKind, { version: 1, items: [recipe, { ...recipe, id: 'heavy', name: 'Heavy feeder care' }] }); // CHANGE
    const assignment = { id: 'crop-default', plantId: 1, varietyId: null, methodId: 'transplant.indoor', growthStageKey: 'mature', recipeId: 'standard' }; // CHANGE
    return { base, recipe, assignment, snapshot }; // CHANGE
} // CHANGE

test('catalog errors identify missing, invalid and conflicting IDs before publication', () => {
    const { base } = fixture();
    const put = items => C.putCatalog(base, recipesKind, { version: 1, items });
    const id = 'starter_par_direct_sow.field_mature';
    assert.throws(() => put([{ name: 'Parsnip' }]), /Missing item ID.*task_recipe_library_json.*Parsnip/);
    assert.throws(() => put([{ id: '', name: 'Parsley' }]), /Missing item ID.*task_recipe_library_json.*Parsley/);
    assert.throws(() => put([{ id: 17 }]), /Invalid item ID.*task_recipe_library_json.*17/);
    assert.throws(() => put([{ id, name: 'Parsnip' }, { id, name: 'Parsley' }]),
        /Duplicate item ID "starter_par_direct_sow\.field_mature" in task_recipe_library_json.*Parsnip.*Parsley/);
    assert.equal(C.catalog(base, recipesKind).items.length, 2);
});

test('reopened gardens and templates keep edited legacy IDs and cleared defaults', () => {
    const { base, recipe, assignment } = fixture();
    const id = 'starter_tom_transplant.indoor_mature';
    const edited = { ...recipe, id, name: 'My tomato care' };
    const legacy = { ...assignment, id: 'default_' + id, recipeId: id };
    const store = C.putCatalogBatch(base, {
        [recipesKind]: { version: 1, items: [edited] },
        [kind]: { version: 1, items: [legacy] }
    });
    const reopened = JSON.parse(JSON.stringify(store));
    assert.deepEqual(C.catalog(reopened, kind).items, [legacy]);
    assert.deepEqual(C.catalog(reopened, recipesKind).items, [edited]);
    const cleared = C.putCatalog(reopened, kind, { version: 1, items: [] });
    const template = C.template(cleared);
    assert.deepEqual(C.catalog(template, recipesKind).items, [edited]);
    assert.deepEqual(C.catalog(template, kind).items, []);
});

test('default assignments encode portable dependencies and enforce unique compatible contexts', () => { // CHANGE
    const { base, assignment } = fixture(), saved = C.putCatalog(base, kind, { version: 1, items: [assignment] }); // CHANGE
    assert.deepEqual(C.catalog(saved, kind).items, [assignment]); // CHANGE
    const record = Object.values(saved.revisions).find(row => row.kind === kind && row.data.item?.plantId?.$ref); // CHANGE
    assert.equal(C.references(record.data).length, 3); // CHANGE
    const put = items => C.putCatalog(saved, kind, { version: 1, items }); // CHANGE
    assert.throws(() => put([assignment, { ...assignment, id: 'duplicate' }]), /Only one default/); // CHANGE
    assert.throws(() => put([{ ...assignment, varietyId: 8 }]), /does not belong/); // CHANGE
    assert.throws(() => put([{ ...assignment, plantId: 2 }]), /Clear or reassign/); // CHANGE
    assert.throws(() => put([{ ...assignment, growthStageKey: 'missing' }]), /grown-for stage/); // CHANGE
    assert.doesNotThrow(() => put([assignment, { ...assignment, id: 'variety', varietyId: 7 }, { ...assignment, id: 'direct', methodId: 'direct_sow.field' }, { ...assignment, id: 'baby', growthStageKey: 'baby' }])); // CHANGE
}); // CHANGE

test('default recipe deletion and incompatible edits require explicit clearing while old manifests retain snapshots', () => { // CHANGE
    const { base, assignment } = fixture(), saved = C.putCatalog(base, kind, { version: 1, items: [assignment] }), pin = saved.current; // CHANGE
    const recipes = C.catalog(saved, recipesKind); // CHANGE
    assert.throws(() => C.putCatalog(saved, recipesKind, { ...recipes, items: recipes.items.filter(item => item.id !== 'standard') }), /Clear or reassign/); // CHANGE
    assert.throws(() => C.putCatalog(saved, recipesKind, { ...recipes, items: recipes.items.map(item => item.id === 'standard' ? { ...item, methodIds: ['direct_sow.field'] } : item) }), /Clear or reassign/); // CHANGE
    const updated = C.putCatalog(saved, recipesKind, { ...recipes, items: recipes.items.map(item => item.id === 'standard' ? { ...item, template: { version: 2, rules: [{ id: 'sow', title: 'Updated care' }] } } : item) }); // CHANGE
    assert.equal(C.catalog(updated, recipesKind, pin).items.find(item => item.id === 'standard').template.rules[0].title, 'Sow'); // CHANGE
    assert.equal(C.catalog(updated, recipesKind).items.find(item => item.id === 'standard').template.rules[0].title, 'Updated care'); // CHANGE
    const cleared = C.putCatalog(updated, kind, { version: 1, items: [] }); // CHANGE
    assert.doesNotThrow(() => C.putCatalog(cleared, recipesKind, { ...recipes, items: recipes.items.filter(item => item.id !== 'standard') })); // CHANGE
}); // CHANGE

test('assignment permissions protect inherited defaults and concurrent logical identities', () => { // CHANGE
    const { base, assignment } = fixture(), crop = C.putCatalog(base, kind, { version: 1, items: [assignment] }), create = { create: true, replace: false }; // CHANGE
    assert.doesNotThrow(() => C.validateDefaultSave(base, crop, create)); // CHANGE
    const variety = C.putCatalog(crop, kind, { version: 1, items: [assignment, { ...assignment, id: 'variety', varietyId: 7, recipeId: 'heavy' }] }); // CHANGE
    assert.throws(() => C.validateDefaultSave(crop, variety, create), /replace an existing default/); // CHANGE
    assert.doesNotThrow(() => C.validateDefaultSave(crop, variety, { create: true, replace: true })); // CHANGE
    assert.throws(() => C.validateDefaultSave(crop, C.putCatalog(crop, kind, { version: 1, items: [] }), create), /replace an existing default/); // CHANGE
    const concurrent = C.putCatalog(base, kind, { version: 1, items: [{ ...assignment, id: 'independently-created' }] }); // CHANGE
    const request = C.proposal(base, concurrent, 'editor', {}, {}), item = request.changes.find(change => change.candidate.kind === kind && change.candidate.data.item); // CHANGE
    assert.equal(C.newDefaultMatch(crop, item).sameValue, true); // CHANGE
    const changed = { ...item, candidate: { ...item.candidate, data: { item: { ...item.candidate.data.item, recipeId: 'heavy' } } } }; // CHANGE
    assert.equal(C.newDefaultMatch(crop, changed).sameValue, false); // CHANGE
}); // CHANGE

test('default assignments and their recipes survive templates and foreign numeric identity remapping', () => { // CHANGE
    const { base, assignment, snapshot } = fixture(), source = C.putCatalog(base, kind, { version: 1, items: [{ ...assignment, varietyId: 7, growthStageKey: 'baby' }] }); // CHANGE
    assert.deepEqual(C.catalog(C.template(source), kind).items, C.catalog(source, kind).items); // CHANGE
    const target = C.capture(snapshot), request = C.proposal(C.newStore(source.schema), source, 'owner', {}, {}); // CHANGE
    const mappings = Object.fromEntries(Object.entries(source.bindings).filter(([, binding]) => binding.table === 'PlantingMethods').map(([entity, binding]) => [entity, Object.entries(target.bindings).find(([, candidate]) => candidate.table === binding.table && candidate.key.method_id === binding.key.method_id)[0]])); // CHANGE: simulate explicit owner mapping of textual method identities.
    const result = C.review(target, request, request.changes.map(change => change.entityId), {}, undefined, mappings); // CHANGE
    assert.equal(result.conflicts.length, 0); // CHANGE
    const saved = C.catalog(result.store, kind).items[0], recipe = C.catalog(result.store, recipesKind).items.find(item => item.id === saved.recipeId); // CHANGE
    assert.notEqual(saved.plantId, assignment.plantId); assert.notEqual(saved.varietyId, 7); assert.equal(recipe.plantId, saved.plantId); // CHANGE
    assert.doesNotThrow(() => C.validate(result.store)); // CHANGE
}); // CHANGE


test('copying all catalogs preserves an absent assignment catalog and rejects unsupported assignment versions', () => { // CHANGE
    const { base } = fixture(), copied = C.putCatalogBatch(base, Object.fromEntries(C.CATALOGS.map(name => [name, C.catalog(base, name)]))); // CHANGE
    assert.equal(C.catalog(copied, kind), null); assert.equal(C.resetInventory(kind, null), null); // CHANGE
    assert.throws(() => C.putCatalog(base, kind, { version: 2, items: [] }), /catalog version/); // CHANGE
}); // CHANGE
/** Picker snapshots resolve shared portable identities without importing or changing either garden. */ // CHANGE
test('compatible recipes require portable crop identities and translate destination keys', () => { // CHANGE
    const { base, snapshot } = fixture(), context = { plantId: 1, methodId: 'direct_sow.field', growthStageKey: 'mature' }; // CHANGE
    assert.equal(C.compatibleRecipe(base, base, 'standard', context).id, 'standard'); // CHANGE
    assert.equal(C.compatibleRecipe(base, base, 'standard', { ...context, plantId: 2 }), null); // CHANGE
    assert.equal(C.compatibleRecipe(base, C.capture(snapshot), 'standard', context), null); // CHANGE: equal names and numeric IDs are insufficient.
    const target = C.clone(base), entity = Object.keys(target.bindings).find(entity => target.bindings[entity].table === 'Plants' && target.bindings[entity].key.plant_id === 1); target.bindings[entity].key.plant_id = 81; // CHANGE
    const mapped = C.compatibleRecipe(base, target, 'standard', { ...context, plantId: 81 }); assert.equal(mapped.plantId, 81); assert.equal(C.catalog(base, recipesKind).items[0].plantId, 1); // CHANGE
    const missing = C.retire(base, entity, true); assert.equal(C.compatibleRecipe(base, missing, 'standard', context), null); // CHANGE
}); // CHANGE
