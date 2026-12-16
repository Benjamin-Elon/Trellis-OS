import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { snapshotDatabase, prepareDefaultSnapshot, referenceCore as C } from '../src/main/trellis-reference-database.js';
import { validateJson } from '../src/main/trellis-input-policy.js';
import { loadSchedulerHooks, makePlant } from './helpers/garden-scheduler-harness.cjs';
import '../drawio/src/main/webapp/js/trellis-starter-care.js';
import '../drawio/src/main/webapp/js/trellis-starter-recipes.js';

const db = new DatabaseSync(new URL('../trellis_database/Trellis_database.sqlite', import.meta.url), { readOnly:true });
const snapshot = prepareDefaultSnapshot(snapshotDatabase(db));
db.close();
const t = snapshot.tables;
const types = {version:1, items:['general','bed_preparation','direct_sowing','seedling_starting','hardening_off','transplanting','thinning_check','harvesting'].map(id=>({id}))};
const recipes = globalThis.TrellisStarterRecipes.create(t, types);
const library = recipes.task_recipe_library_json.items;
const assignments = recipes.task_recipe_defaults_json.items;
const byName = name => t.Plants.find(p => p.plant_name === name);

test('production task types specialize every starter rule without changing schedules', () => {
    const ids = ['general','bed_preparation','direct_sowing','seedling_starting','hardening_off','transplanting','thinning_check','harvesting',
        'tray_preparation','rooting_cuttings','bulb_planting','seedling_inspection','trellising','curing','establishment_inspection','seasonal_inspection',
        ...new Set(Object.values(globalThis.TrellisStarterCare).map(crop => crop.taskTypeId))];
    const full = globalThis.TrellisStarterRecipes.create(t,{version:1,items:[...new Set(ids)].map(id=>({id}))});
    const current = full.task_recipe_library_json.items;
    const schedules = items => items.map(recipe => recipe.template.rules.map(({taskTypeId,...rule}) => rule));
    assert.deepEqual(schedules(current), schedules(library));
    assert.deepEqual(full.task_recipe_defaults_json.items, assignments);
    const rules = current.flatMap(recipe => recipe.template.rules);
    assert.equal(rules.length,4941);
    assert.ok(rules.every(rule=>rule.taskTypeId && rule.taskTypeId !== 'general'));
    for (const [crop,job,expected] of [['Kale','care','pest_scouting'],['Tomato','support','trellising'],
        ['Carrot','care','thinning_check'],['Potato','sow','bulb_planting'],['Garlic','cure','curing']]) {
        const recipe = current.find(row => row.plantName === crop && row.growthStageKeys[0] === 'mature' && row.template.rules.some(rule => rule.id === job));
        assert.equal(recipe?.template.rules.find(rule=>rule.id===job).taskTypeId,expected,crop);
    }
});

test('legacy 31-crop defaults use plant keys even with shared or missing abbreviations', () => {
    // Recreate the original PAR collision without depending on a personal database.
    const plants = t.Plants.filter(p => p.plant_id <= 31).map(p => ({ ...p }));
    assert.equal(plants.length, 31);
    const parsnip = plants.find(p => p.plant_name === 'Parsnip');
    const parsley = plants.find(p => p.plant_name === 'Parsley');
    parsnip.abbr = parsley.abbr = 'PAR';
    const tables = {
        Plants: plants,
        PlantingMethods: t.PlantingMethods,
        PlantingMethodCategories: t.PlantingMethodCategories,
        PlantAllowedMethodCategories: t.PlantAllowedMethodCategories.filter(row => row.plant_id <= 31),
        PlantGrowthStages: t.PlantGrowthStages.filter(row => row.plant_id <= 31)
    };
    const create = () => globalThis.TrellisStarterRecipes.create(tables, types);
    const legacy = create();
    const base = C.capture({ schema: snapshot.schema, tables });
    const initialized = C.putCatalogBatch(base, { task_type_registry_json: types, ...legacy });
    const saved = C.catalog(initialized, 'task_recipe_library_json').items;
    const ids = new Set(saved.map(item => item.id));
    const defaults = C.catalog(initialized, 'task_recipe_defaults_json').items;
    assert.equal(saved.length, 603);
    assert.equal(ids.size, 603);
    assert.equal(defaults.length, 603);
    assert.equal(new Set(defaults.map(item => item.id)).size, 603);
    for (const item of defaults) {
        const expected = ['starter_plant', item.plantId, item.methodId, item.growthStageKey].join('_');
        assert.ok(ids.has(expected));
        assert.equal(item.recipeId, expected);
        assert.equal(item.id, 'default_' + expected);
    }
    assert.ok(ids.has('starter_plant_17_direct_sow.field_mature'));
    assert.ok(ids.has('starter_plant_26_direct_sow.field_mature'));
    assert.deepEqual(create(), legacy);
    delete parsnip.abbr;
    parsley.abbr = '';
    assert.deepEqual(create(), legacy);
});

test('100 crops have coherent records, nutrition and defaults for every method and harvest form', async ctx => {
    const h = loadSchedulerHooks();
    ctx.after(h.__testDispose);
    assert.equal(t.Plants.length,100);
    assert.equal(new Set(library.map(item => item.id)).size, 1006);
    assert.equal(new Set(assignments.map(item => item.id)).size, 1006);
    assert.equal(new Set(t.Plants.map(p=>p.abbr.toUpperCase())).size,100);
    assert.equal(t.PlantVarieties.length,500);
    assert.equal(t.PlantNutritionValues.length,1000);
    assert.equal(t.PlantNutritionMappings.length,100);
    let expected = 0;
    for (const p of t.Plants) {
        const id = p.plant_id;
        assert.ok(p.spacing_cm > 0 && p.gdd_to_maturity > 0 && p.days_maturity > 0 && p.yield_per_plant_kg > 0, p.plant_name);
        assert.equal(t.PlantVarieties.filter(v=>v.plant_id===id).length,5);
        assert.equal(t.PlantNutritionValues.filter(v=>v.plant_id===id && Number.isFinite(v.amount_per_100g)).length,10);
        const methods = t.PlantingMethods.filter(m=>t.PlantAllowedMethodCategories.some(a=>a.plant_id===id && a.method_category_id===m.method_category_id));
        assert.ok(methods.some(m=>m.method_id===p.default_planting_method));
        for (const {method_id: method} of methods) {
            const allowed = method === 'direct_sow.plug' || method === 'transplant.purchased' ? ['TRANSPLANT'] :
                method.startsWith('direct_sow.') ? ['SOW','GERM'] : ['SOW','TRANSPLANT'];
            if (!p.perennial) allowed.push('HARVEST_START','HARVEST_END');
            for (const stage of t.PlantGrowthStages.filter(s=>s.plant_id===id && s.active)) {
                expected++;
                const item = assignments.find(a=>a.plantId===id && a.methodId===method && a.growthStageKey===stage.stage_key);
                const recipe = library.find(r=>r.id===item?.recipeId);
                assert.ok(recipe,p.plant_name+' '+method+' '+stage.stage_key);
                assert.equal(recipe.template.version,2);
                for (const rule of recipe.template.rules) {
                    h.validateTaskRule(rule,{allowedStages:allowed,requireTaskType:true});
                    assert.ok(rule.instructions && types.items.some(t=>t.id===rule.taskTypeId));
                }
            }
        }
    }
    assert.equal(assignments.length, expected);
    ctx.diagnostic(expected + ' active defaults for '+ t.PlantGrowthStages.length +' harvest forms');
});

test('new garden publication, offline reload, templates and portable default dependencies', ctx => {
    const start = performance.now();
    const base = C.capture(snapshot);
    const initialized = C.putCatalogBatch(base, {task_type_registry_json:types,...recipes});
    validateJson(initialized);
    const garden = C.creationSnapshot(initialized, t.Cities.find(c=>c.city_name==='Vancouver').city_id);
    const elapsed = performance.now() - start;
    const json = JSON.stringify(garden);
    const reopened = C.template(JSON.parse(json));
    const restored = C.project(reopened).tables;
    assert.equal(restored.Companions.length, t.Companions.length);
    assert.equal(restored.CompanionEvidence.length, t.CompanionEvidence.length);
    const plants = new Map(restored.Plants.map(row => [row.plant_id, row.plant_name]));
    const cited = new Set(restored.CompanionEvidence.map(row => row.relation_id));
    for (const row of restored.Companions) {
        assert.equal(plants.get(row.source_plant_id), row.p1);
        assert.equal(plants.get(row.companion_plant_id), row.p2);
        assert.ok(cited.has(row.relation_id));
    }
    const defaults = C.catalog(reopened,'task_recipe_defaults_json');
    assert.equal(defaults.items.length,assignments.length);
    assert.equal(C.catalog(reopened,'task_recipe_library_json').items.length,library.length);
    const gardenCell = { getAttribute: name => name === C.ATTR ? json : '' };
    const h = loadSchedulerHooks({graph:{__trellisReferences:{read:()=>reopened}},referenceScope:{store:reopened,manifestId:reopened.current,garden:gardenCell}});
    ctx.after(h.__testDispose);
    h.__testWindow.TrellisReferenceCore.freeze(reopened);
    const api = h.__testWindow.USL.scheduler.recipeLibrary;
    const pepper = byName('Sweet Pepper');
    const context = {plantId:pepper.plant_id, methodId:'transplant.purchased', growthStageKey:'mature',
        varietyId:t.PlantVarieties.find(v=>v.plant_id===pepper.plant_id).variety_id};
    const pick = performance.now();
    const {recipe, inherited} = api.resolveDefault(gardenCell, context);
    ctx.diagnostic('Resolve inherited recipe in full garden '+Math.round(performance.now()-pick)+' ms');
    assert.ok(inherited && recipe.template.rules.every(r=>r.startAnchorStage!=='SOW'));
    const updated = {...recipe, name:'Pepper in a polytunnel'};
    let edited;
    h.upsertTaskRecipe(gardenCell,updated,{allowUpdateId:recipe.id,writeLibrary:items=>{
        edited = C.putCatalog(reopened,'task_recipe_library_json',{version:1,items});
    }});
    C.validateDefaultSave(reopened,edited,{create:true,replace:true});
    const changes = C.proposal(reopened,edited,'owner',{},{}).changes.filter(item => !item.dependency);
    assert.equal(changes.length,1);
    assert.equal(changes[0].candidate.data.item.id, recipe.id);
    const opts = {version:1,items:defaults.items.slice(1)};
    const cleared = C.putCatalog(reopened,'task_recipe_defaults_json',opts);
    assert.equal(C.catalog(C.template(cleared),'task_recipe_defaults_json').items.length,assignments.length-1);
    const proposal = C.proposal(reopened,cleared,'owner',{},{});
    const approved = C.review(reopened,proposal,proposal.changes.map(c=>c.entityId)).store;
    assert.equal(C.catalog(approved,'task_recipe_defaults_json').items.length,assignments.length-1);
    ctx.diagnostic('Local initialization '+Math.round(elapsed)+' ms, finalized reference '+Buffer.byteLength(json)+' bytes');
});

test('packaged companions explain both directions, retain unknown options and only warn for cautions', async ctx => {
    const catalogue = new DatabaseSync(new URL('../trellis_database/Trellis_database.sqlite', import.meta.url), { readOnly: true });
    ctx.after(() => catalogue.close());
    const h = loadSchedulerHooks({ t: ctx, dbBridge: {
        resolvePath: async () => ({ dbPath: 'catalogue' }), open: async () => ({ dbId: 'catalogue' }),
        exec: async () => ({}), close: async () => {},
        query: async (_, sql, params) => ({rows: sql.includes('FROM Companions c') ? catalogue.prepare(sql).all(...params) : []})
    }});
    const lookup = h.__testWindow.USL.scheduler.listAllocationOverlapRelationships;
    const panel = h.__testWindow.document.createElement('div');
    const id = name => String(byName(name).plant_id);
    for (const [a, b, kind] of [['Tomato','Basil','companion'], ['Tomato','Potato','caution'],
        ['Tomato','Parsley','traditional'], ['Tomato','Sweet Corn','traditional_caution'],
        ['Culantro','Lettuce','companion'], ['Carrot','Leek','caution']]) {
        for (const [first, second] of [[a,b],[b,a]]) {
            const pair = (await lookup(id(first))).find(item => item.companionPlantId === id(second));
            assert.equal(pair.conflictKind, kind);
            assert.equal(pair.relationship.recommendedStartOffsetDays, null);
            assert.equal(h.classifySchedulerOccupancyConflict({plantId:id(second)}, new Map([[id(second), pair.relationship]])).severity, 'warning');
            h.renderCompanionGuidance(panel, pair.relationship);
            assert.equal(panel.dataset.companionGuidance, kind === 'companion' ? 'beneficial' : kind.replace('_', ' '));
            assert.equal(pair.relationship.evidence[0].evidenceLevel, kind.startsWith('traditional') ? 'traditional' : 'source_backed');
            assert.ok(panel.textContent.includes(pair.relationship.evidence[0].summary));
            assert.match(panel.querySelector('a').href, /^https:\/\//);
            assert.equal(panel.querySelector('a').textContent, pair.relationship.evidence[0].sourceNote);
        }
    }
    const cell = {getAttribute: key => ({sow_date:'2026-05-01', harvest_end:'2026-09-30'})[key]};
    const candidates = ['Tomato','Basil','Potato','Tomatillo','Apple','Cucumber','Sweet Corn'].map(name => makePlant(h, byName(name)));
    const options = await h.prepareDerivedScheduleContext('companion', cell, candidates[0], candidates);
    assert.deepEqual(Array.from(options.candidatePlants, crop => crop.plant_name).sort(), ['Basil','Cucumber','Potato','Sweet Corn','Tomatillo']);
    const metadata = name => options.metadataByPlantId.get(id(name));
    const rank = name => h.schedulerCandidateScore('companion', options.sourceOccupancy, metadata(name),
        '2026-05-01', '2026-09-15').relationshipRank;
    assert.ok(rank('Basil') < rank('Cucumber') && rank('Cucumber') < rank('Tomatillo') && rank('Tomatillo') < rank('Potato'));
    assert.equal(rank('Sweet Corn'), rank('Potato'));
    const items = h.makeCropPickerOptions(options.candidatePlants, new Map(), options.metadataByPlantId);
    assert.ok(items.every(o => !o.displayLabel.includes('same day')));
    assert.deepEqual(Array.from(items.sort(h.compareCropPickerOptions), item => item.plant.plant_name),
        ['Basil', 'Cucumber', 'Tomatillo', 'Potato', 'Sweet Corn']);
    assert.equal(h.formatSignedDays(0), 'same day');
    h.renderCompanionGuidance(panel, metadata('Tomatillo'));
    assert.equal(panel.dataset.companionGuidance, 'unknown');
    assert.equal(panel.querySelector('a'), null);
    h.renderCompanionGuidance(panel, {rating:1, evidence:[{sourceUrl:'file:///local', summary:'<img>'}]});
    assert.equal(panel.querySelector('a,img'), null);
    const bed = h.layoutTools.summarizeBedRelationships([{groupId:'a', bedId:'1', conflictKind:'caution',
        bedEntryISO:'2026-05-01', harvestEndISO:'2026-06-01'}], '1', '2026-05-01', '2026-06-01');
    assert.equal(bed.caution.length, 1);
    assert.equal(bed.incompatible.length, 0);
});

test('real packaged climate records resolve schedules and crop-specific tasks', async ctx => {
    const h = loadSchedulerHooks(), s = h.sharedCore;
    ctx.after(h.__testDispose);
    for (const [cityName, name, date, methodId] of [
        ['Vancouver','Beet','05-20','direct_sow.field'],
        ['Sacramento','Sweet Pepper','05-12','transplant.purchased'],
        ['Sydney','Bush Bean','11-01','direct_sow.field'],
        ['Honolulu','Mango','04-01','transplant.purchased'],
        ['Mumbai','Okra','06-10','direct_sow.field'],
        ['Singapore','Ginger','01-15','direct_sow.field']
    ]) {
        const plant = makePlant(h, byName(name));
        const city = new h.CityClimate(t.Cities.find(c=>c.city_name===cityName));
        const behavior = s.resolveMethodBehavior({methodId, methodCategoryId:methodId.split('.')[0]});
        const inputs = new s.ScheduleInputs({plant,city,...behavior,policy:s.PolicyFlags.fromResolvedBehavior(plant,behavior),
            startISO:'2026-'+date,seasonStartYear:2026,seasonEndISO:'2027-12-31',
            harvestWindowDays:plant.harvest_window_days,bedProfile:{sunExposure:'unknown',windExposure:'unknown'}});
        const recipe = library.find(r=>r.plantName===name && r.methodIds.includes(methodId) && r.growthStageKeys.includes('mature'));
        const start = performance.now();
        const result = h.computeScheduleResult(inputs);
        assert.ok(result.schedule?.length, cityName+' '+name);
        const tasks = await h.buildTasksForPlan({plant,methodId,schedule:result.schedule,timelines:result.timelines,taskTemplate:recipe.template});
        assert.equal(tasks.length,recipe.template.rules.length,cityName+' '+name);
        if (plant.perennial) assert.ok(!result.timelines[0].harvestStart);
        else assert.ok(result.timelines[0].harvestStart);
        ctx.diagnostic(cityName+' '+name+' '+tasks.length+' tasks, '+(performance.now()-start).toFixed(1)+' ms');
    }
});
