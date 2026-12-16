/** Exercise the shipped harvest bridge against real captured SQLite views and native graph changes. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs'; // NEW
import { DatabaseSync } from 'node:sqlite'; // NEW
import { createReferenceDatabaseService, referenceCore as C } from '../src/main/trellis-reference-database.js'; // NEW
import { communityHomeLocation } from '../src/main/trellis-community-protocol.js'; // NEW
import { loadPlantTilerMxGraph } from './helpers/plant-tiler-mxgraph-harness.cjs'; // NEW

/** Adapt node's SQLite statements to the production service's injected constructor. */ // NEW
class Sqlite { // NEW
    constructor(filename) { this.db = new DatabaseSync(filename); } // NEW
    prepare(sql) { const statement = this.db.prepare(sql); return { readonly: /^\s*(SELECT|PRAGMA)\b/i.test(sql), all: params => statement.all(...(params || [])), run: params => statement.run(...(params || [])) }; } // NEW
    exec(sql) { return this.db.exec(sql); } // NEW
    close() { this.db.close(); } // NEW
    transaction(fn) { return () => { this.db.exec('BEGIN'); try { const value = fn(); this.db.exec('COMMIT'); return value; } catch (error) { this.db.exec('ROLLBACK'); throw error; } }; } // NEW
} // NEW

function references() { // NEW
    const plants = [1, 2].map(plant_id => ({ plant_id, plant_name: 'Crop ' + plant_id, direct_sow: 1, transplant: 0, annual: 1, perennial: 0, biennial: 0, lifespan_years: 1, overwinter_ok: 0, days_maturity: 30, gdd_to_maturity: 475.85, days_transplant: 0, days_germ: 5, harvest_window_days: 7, tbase_c: 5, tmin_c: 0, topt_low_c: 15, topt_high_c: 25, tmax_c: 40, yield_per_plant_kg: 1 })); // NEW
    const cities = [1, 2].map(city_id => ({ city_id, city_name: 'City ' + city_id, country_name: 'Canada', region_name: 'BC', latitude: 45, longitude: -122, last_spring_frost_doy: 1, ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [[`avg_monthly_high_c${i + 1}`, 22], [`avg_monthly_low_c${i + 1}`, 18]]).flat()) })); // NEW
    const tables = { Plants: plants, Cities: cities, PlantGrowthStages: [], CityWeatherMonthly: [] }; // NEW
    const columns = { Plants: plants[0], Cities: cities[0], PlantGrowthStages: { stage_id: 1, plant_id: 1, stage_key: '', stage_label: '', active: 1, sort_order: 0, is_default: 0, gdd_ratio: 1, yield_ratio: 1, spacing_ratio: 1, plant_diameter_ratio: 1, plant_height_ratio: 1, created_at: '', updated_at: '' }, CityWeatherMonthly: { city_id: 1, month: 1, temp_min_c: 1, temp_max_c: 1, temp_mean_c: 1 } }; // NEW
    columns.CityWeatherMonthly.weather_month = ''; // NEW: current weather schema for local climate drafts.
    const schema = Object.fromEntries(Object.entries(columns).map(([name, row]) => { const pk = name === 'Plants' ? ['plant_id'] : name === 'Cities' ? ['city_id'] : name === 'PlantGrowthStages' ? ['stage_id'] : ['city_id', 'month']; return [name, { pk, foreignKeys: [], columns: Object.entries(row).map(([key, value]) => ({ name: key, type: typeof value === 'number' ? 'REAL' : 'TEXT', pk: pk.indexOf(key) + 1, notnull: 0, dflt_value: null })) }]; })); // NEW
    return C.capture({ schema, tables }); // NEW
} // NEW

function fixture(t) { // NEW
    const h = loadPlantTilerMxGraph(), { window: w, graph, ui } = h; const file = { isEditable: () => true, save(_force, done) { this.data = ui.getFileData ? ui.getFileData() : w.mxUtils.getXml(new w.mxCodec().encode(graph.model)); done(); } }; ui.getCurrentFile = () => file; t.after(() => h.close()); // CHANGE
    const load = name => w.eval(fs.readFileSync(new URL('../drawio/src/main/webapp/' + name, import.meta.url), 'utf8')); // NEW
    load('js/trellis-reference-core.js'); load('js/trellis-project-location.js'); load('js/trellis-garden-home.js'); // CHANGE
    const store = references(), service = createReferenceDatabaseService({ Database: Sqlite, readDefaults() { throw new Error('No ambient defaults permitted.'); } }); // NEW
    t.after(() => service.closeOwner('test')); // NEW
    const node = attributes => { const value = w.mxUtils.createXmlDocument().createElement('object'); for (const [key, item] of Object.entries(attributes)) value.setAttribute(key, String(item)); return value; }; // NEW
    graph.getModel().setValue(graph.getDefaultParent(), node({ trellis_users_diagram_id: 'project' })); // NEW
    const gardens = ['a', 'b'].map(id => graph.insertVertex(graph.getDefaultParent(), id, node({ garden_module: 1, unit_system: 'metric', default_bed_width_cm: '100', default_bed_length_cm: '200', trellis_references_json: JSON.stringify(store) }), 0, 0, 100, 100)); // NEW
    graph.__trellisOwnerWorkspace = { gardens: () => gardens, cellKey: cell => JSON.stringify(['main', cell.id]) }; // NEW
    graph.__trellisReferences = { // NEW
        gardenFor(cell) { for (let current = cell; current; current = current.parent) if (current.getAttribute?.('garden_module') === '1') return current; return null; }, // NEW
        activeGarden: () => gardens[0], read: () => store, // NEW
        sqlContext(cell, options = {}) { // NEW
            const captured = options.store || store, manifestId = options.manifestId || captured.current; let scope; // NEW
            const ensure = async () => scope ||= await service.request('test', 'create', { store: captured, manifestId }); // NEW
            return { garden: cell, store: captured, manifestId, filterRows: (_table, rows) => rows, release: async () => { if (scope) { await service.request('test', 'release', { scopeId: scope.scopeId }); scope = null; } }, bridge: { resolvePath: async () => ({ dbPath: (await ensure()).scopeId }), open: async () => service.request('test', 'open', { scopeId: (await ensure()).scopeId }), query: async (dbId, sql, params) => service.request('test', 'query', { dbId, sql, params }), close: async dbId => service.request('test', 'close', { dbId }) } }; // NEW
        } // NEW
    }; // NEW
    w.Draw = { loadPlugin: register => register(ui) }; w.USL_SCHEDULER_TESTING = true; // NEW
    for (const name of ['Garden_Scheduler_Shared_Core.js', 'Garden_Scheduler_Annual_Core.js', 'Garden_Scheduler_Perennial_Core.js', 'Garden_Scheduler_Dialog.js']) load('plugins/garden_planner_plugins/' + name); // NEW
    const location = w.TrellisProjectLocation.capture(1, store); w.TrellisProjectLocation.write(ui, location); // NEW
    const request = (garden, crops) => new Promise(resolve => { w.addEventListener('usl:harvestWindowsSuggested', event => resolve(event.detail), { once: true }); w.dispatchEvent(new w.CustomEvent('usl:harvestWindowsNeeded', { detail: { moduleCellId: garden.id, year: 2026, crops } })); }); // NEW
    return { ...h, gardens, store, location, request, load }; // NEW
} // NEW

test('production estimate bridge calculates multiple crops through captured garden and climate SQL views', async t => { // NEW
    const f = fixture(t), crops = [1, 2].map(plantId => ({ cropId: 'crop-' + plantId, plantId, growthStageKey: 'mature', methodId: 'direct_sow.field', calculationLocation: f.location, requestVersion: 7 })); // NEW
    const first = await f.request(f.gardens[0], crops), second = await f.request(f.gardens[1], crops); // NEW
    assert.deepEqual(first.results, second.results); // NEW
    for (const result of first.results) { assert.match(result.harvestStart || '', /^2026-/u, JSON.stringify(result)); assert.ok(result.harvestEnd >= result.harvestStart); assert.equal(result.requestVersion, 7); } // NEW
}); // NEW

test('project city changes only affect later crop captures across modules and saved graph reload', t => { // NEW
    const f = fixture(t), api = f.window.TrellisProjectLocation, crop = { calculationLocation: api.read(f.ui) }; // NEW
    api.write(f.ui, api.capture(2, f.store)); // NEW
    assert.equal(api.read(f.ui).city.city_id, 2); assert.equal(api.forCrop(f.ui, crop).city.city_id, 1); // NEW
    const laterCrop = { calculationLocation: JSON.parse(JSON.stringify(api.read(f.ui))) }; f.undoManager.undo(); // NEW
    assert.equal(api.read(f.ui).city.city_id, 1); assert.equal(api.forCrop(f.ui, laterCrop).city.city_id, 2); // NEW
    f.undoManager.redo(); assert.equal(api.read(f.ui).city.city_id, 2); // NEW
    assert.equal(api.forCrop(f.ui, {}).city.city_id, 2); assert.equal(JSON.stringify(crop).includes('\"references\"'), false); // CHANGE: crop serialization never duplicates weather tables. // NEW
    const xml = f.window.mxUtils.getXml(new f.window.mxCodec().encode(f.graph.getModel())); // NEW
    const document = f.window.mxUtils.parseXml(xml); new f.window.mxCodec(document).decode(document.documentElement, f.graph.getModel()); // NEW
    assert.equal(api.read(f.ui).city.city_id, 2); assert.equal(api.forCrop(f.ui, JSON.parse(JSON.stringify(crop))).city.city_id, 1); // NEW
    f.graph.__trellisUsers = { isEnabled: () => true, getCurrentUser: () => ({ admin: false }) }; // NEW
    assert.throws(() => api.write(f.ui, f.location), /administrator/u); // NEW
    const damaged = JSON.parse(JSON.stringify(f.location)); damaged.city.city_name = 'Wrong city'; assert.throws(() => api.validate(damaged, f.ui), /inconsistent/u); // NEW
}); // NEW

test('community home locations require a city without restricting project cities', () => { // NEW
    assert.throws(() => communityHomeLocation({ kind: 'region', name: 'BC', country: 'Canada' }), /home city/); // CHANGE // NEW
    assert.equal(communityHomeLocation({ kind: 'city', name: 'Other city', cityId: '99', country: 'Canada' }).cityId, '99'); // NEW
    for (const value of [null, {}, { kind: 'region', name: 'BC' }, { kind: 'city', name: 'City', country: 'Canada' }]) assert.throws(() => communityHomeLocation(value), /home city|valid community/u); // NEW
}); // NEW

test('new template crops use the destination project city and lifecycle patches retain their captured city', async t => { // NEW
    const f = fixture(t), w = f.window, location = w.TrellisProjectLocation; // NEW
    w.__USL_YEAR_PLANNER_TEST_HOOK__ = true; // NEW
    for (const name of ['Trellis_Allocation_Core.js', 'Trellis_Planner_Core.js', 'Year_Planner.js']) f.load('plugins/garden_planner_plugins/' + name); // NEW
    const api = w.__uslYearPlannerTestApi, template = api.PlanSchema.createEmptyPlan(2026); template.crops = [{ id: 'old', plantId: 1, plant: 'Crop 1', calculationLocation: f.location, packages: [] }]; // NEW
    location.write(f.ui, location.capture(2, f.store)); // NEW
    const copied = api.PlanRepository.rekeyTemplateToPlan(template, 2027); assert.equal(copied.crops[0].calculationLocation.city.city_id, 2); assert.equal(template.crops[0].calculationLocation.city.city_id, 1); // NEW
    const scheduler = w.USL.scheduler.forGarden(f.gardens[0]); // NEW
    const plant = C.project(f.store).tables.Plants[0], lifecycle = await scheduler.proposeLifecycle({ plant, calculationLocation: f.location, primaryDateISO: '2026-04-01', methodId: 'direct_sow.field', methodCategoryId: 'direct_sow', taskTemplate: { version: 2, rules: [] }, seasonStartYear: 2026 }); // NEW
    assert.equal(lifecycle.ok, true, JSON.stringify(lifecycle)); // NEW
    assert.equal(JSON.parse(lifecycle.attributePatch.calculation_location_json).city.city_id, 1); assert.equal(lifecycle.attributePatch.city_id, '1'); // NEW
}); // NEW

test('Garden Settings inherits the project city and keeps it read-only for nonadministrators', async t => { // NEW
    const f = fixture(t); assert.equal(f.gardens[0].getAttribute('city_id') ?? null, null); // NEW
    f.load('js/trellis-spatial.js'); f.load('js/trellis-location-editor.js');
    assert.equal(f.graph.__trellisStarterSettings.isConfigured(f.gardens[0]), true); // NEW
    f.graph.__trellisReferences.templates = async () => []; // NEW
    f.graph.__trellisUsers = { isEnabled: () => true, getCurrentUser: () => ({ id: 'member', admin: false }) }; // NEW
    let dialog; f.ui.showDialog = node => { dialog = node; f.window.document.body.append(node); }; // NEW
    await f.graph.__trellisStarterSettings.open(f.gardens[0], null, () => {}); [...dialog.querySelectorAll('[role=tab]')].find(tab => tab.textContent === 'Project').click(); // CHANGE
    assert.match(dialog.textContent, /Project location/u);
    assert.deepEqual([...dialog.querySelectorAll('.trellis-location-modes button')].map(b=>b.disabled),[true,true]);
    const city = dialog.querySelector('[aria-label="Project city (administrator controlled)"]'); assert.ok(city); assert.equal(city.firstChild.inert, true); // NEW
    assert.equal(f.gardens[0].getAttribute('city_id') ?? null, null); assert.equal(f.window.TrellisProjectLocation.read(f.ui).city.city_id, 1); // NEW
}); // NEW

test('a new garden follows the project city until the user chooses an independent pin', t=>{
    const f=fixture(t), w=f.window, L=w.TrellisProjectLocation;
    f.load('js/trellis-spatial.js'); f.load('js/trellis-location-editor.js');
    let city=null;
    const host=w.document.createElement('div'), element=()=>w.document.createElement('div');
    w.document.body.append(host);
    const project=w.TrellisLocationEditor.create(f.ui,host,{cityRow:{wrap:element(),label:element()},cityClimate:()=>city});
    const cell=f.gardens[0];
    const garden=w.TrellisLocationEditor.create(f.ui,host,{cell,project,creating:true});
    t.after(()=>{garden.dispose();project.dispose();});
    const check=garden.wrap.querySelector('input[type=checkbox]');
    assert.equal(check.checked,true);
    assert.equal(garden.point,null);
    city=f.location;garden.syncProject();
    assert.equal(garden.point.lat,45);
    const saved=garden.attributes();
    assert.equal(JSON.parse(saved[L.GARDEN]).approximate,true);
    assert.equal(project.place,null);
    assert.equal(cell.getAttribute(w.TrellisSpatial.key)??null,null);
    city={city:{...city.city,latitude:46}};garden.syncProject();
    assert.equal(garden.point.lat,46);
    check.click();
    city=f.location;garden.syncProject();
    assert.equal(check.checked,false);
    assert.equal(garden.point.lat,46);
    check.click();
    assert.equal(garden.point.lat,45);
    const lat=garden.wrap.querySelector('[aria-label=Latitude]');
    lat.value='45.01';lat.onchange();
    assert.equal(check.checked,false);
    assert.equal(JSON.parse(garden.attributes()[L.GARDEN]).approximate,false);
    garden.syncProject();
    assert.equal(garden.point.lat,45.01);
});
test('address search stages a project point, separate garden climate and historical crop pointers', async t => { // NEW
    const f=fixture(t), w=f.window, L=w.TrellisProjectLocation, [garden,other]=f.gardens;
    f.load('js/trellis-spatial.js'); f.load('js/trellis-location-editor.js');
    let calls=0, dialog;
    const weather=[];
    const tick=()=>new Promise(resolve=>setTimeout(resolve,5));
    w.trellisCityData={
        address:async({query})=>{calls++;return {matches:[{label:query,lat:query==='42 Cedar'?49.123:50.23,lng:-122.45,city:'Town',country:'Canada'}]};},
        climate:async({lat,lng})=>{
            weather.push([lat,lng]);
            return {city:{...f.location.city,latitude:lat,longitude:lng},monthly:[],provenance:{source:'nasa-power'}};
        }
    };
    f.ui.showDialog=node=>{dialog=node;w.document.body.append(node);}; f.ui.hideDialog=()=>dialog.remove();
    const open=async()=>{await f.graph.__trellisStarterSettings.open(garden,null,()=>{});};
    async function search(tab,label) {
        dialog.querySelector('[data-settings-tab='+tab+']').click();
        const input=dialog.querySelector('[aria-label="'+(tab==='project'?'Project':'Garden')+' address"]');
        if (tab==='project') dialog.querySelector('.trellis-location-modes button:last-child').click();
        const n=calls;
        input.value=label;input.dispatchEvent(new w.Event('input'));
        assert.equal(calls,n);
        input.nextSibling.click(); await tick();
        input.closest('.trellis-location').querySelector('.trellis-location-results button').click(); await tick();
        assert.equal(calls,n+1);
    }
    async function save(){
        [...dialog.querySelectorAll('button')].find(b=>b.textContent==='OK').click();
        for(let i=0;i<100 && dialog.isConnected;i++) await tick();
        assert.equal(dialog.isConnected,false,dialog.textContent);
    }
    await open();
    assert.equal(dialog.querySelector('.trellis-location-modes button[aria-pressed=true]').textContent,'City only');
    assert.match(dialog.querySelector('.trellis-climate-info').textContent,/Climate ready · City 1/);
    assert.equal(dialog.querySelector('.trellis-climate-consent'),null);
    await search('project','42 Cedar');
    assert.equal(L.address(f.ui),null);
    await search('garden','18 Orchard');
    await save();
    assert.equal(L.address(f.ui).lat,49.123);
    assert.equal(L.read(f.ui,other).city.latitude,49.1);
    assert.equal(L.read(f.ui,garden).city.latitude,50.2);
    const crop=JSON.parse(JSON.stringify(L.read(f.ui,garden)));
    assert.doesNotMatch(JSON.stringify(crop),/Orchard/);
    await open();
    assert.equal(dialog.querySelector('.trellis-location-modes button[aria-pressed=true]').textContent,'Exact location');
    assert.match(dialog.querySelector('.trellis-climate-info').textContent,/Local climate ready · Town/);
    assert.deepEqual(weather,[[49.1,-122.5],[50.2,-122.5]]);
    dialog.querySelector('[data-settings-tab=garden]').click();
    dialog.querySelector('[aria-label="Garden address"]').closest('.trellis-location').querySelector('input[type=checkbox]').click();
    await save();
    assert.equal(L.read(f.ui,garden).referenceId,L.read(f.ui).referenceId);
    assert.equal(L.validate(crop,f.ui).city.latitude,50.2);
    const savedPin=garden.getAttribute(w.TrellisSpatial.key);
    await open();
    dialog.querySelector('[data-settings-tab=project]').click();
    const [cityMode,exactMode]=dialog.querySelectorAll('.trellis-location-modes button');
    const picker=dialog.querySelector('[data-trellis-quickstart=settings-city]');
    const address=dialog.querySelector('[aria-label="Project address"]');
    cityMode.click();
    assert.equal(dialog.querySelector('.trellis-location-warning').hidden,false);
    picker.value='2'; picker.dispatchEvent(new w.Event('change'));
    exactMode.click();
    assert.equal(address.value,'42 Cedar');
    assert.equal(dialog.querySelector('.trellis-location-warning').hidden,true);
    address.value='Unfinished search'; address.dispatchEvent(new w.Event('input'));
    cityMode.click();
    assert.equal(picker.value,'2');
    assert.equal(L.address(f.ui).label,'42 Cedar');
    await save();
    assert.equal(L.address(f.ui),null);
    assert.equal(L.read(f.ui).city.city_id,2);
    assert.equal(garden.getAttribute(w.TrellisSpatial.key),savedPin);
    assert.equal(L.validate(crop,f.ui).city.latitude,50.2);
    assert.equal(weather.length,2);
    f.undoManager.undo();
    assert.equal(L.address(f.ui).label,'42 Cedar');
});

test('manual pin changes reuse saved and pending grids and discard obsolete climate responses', async t=>{
    const f=fixture(t), w=f.window, L=w.TrellisProjectLocation;
    f.load('js/trellis-spatial.js'); f.load('js/trellis-location-editor.js');
    const result=lat=>({city:{...f.location.city,latitude:lat,longitude:-122.5},monthly:[],provenance:{source:'nasa-power'}});
    const original=L.generated(f.store,result(49.1),{city:'Town'});
    L.write(f.ui,original,{v:1,lat:49.123,lng:-122.48,bearing:0,label:'Original'});
    const requests=[], cancelled=[];
    w.trellisCityData={
        climate:payload=>new Promise(resolve=>requests.push({...payload,resolve})),
        cancel:async({requestId})=>cancelled.push(requestId)
    };
    const draft=w.TrellisLocationEditor.create(f.ui,w.document.body,{store:()=>f.store});
    const lat=draft.wrap.querySelector('[aria-label=Latitude]');
    async function move(value) {
        lat.value=value; lat.dispatchEvent(new w.Event('change'));
        await new Promise(resolve=>setImmediate(resolve));
    }
    await move(49.14);
    assert.equal(requests.length,0);
    assert.equal(draft.climate.referenceId,original.referenceId);
    await move(49.21); await move(49.22);
    assert.equal(requests.length,1);
    assert.equal(requests[0].lat,49.2);
    assert.equal(requests[0].lng,-122.5);
    assert.match(draft.wrap.querySelector('.trellis-climate-info').textContent,/Retrieving/);
    await move(49.32);
    assert.deepEqual(cancelled,[requests[0].requestId]);
    requests[0].resolve(result(49.2));
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(draft.climate,null);
    requests[1].resolve(result(49.3));
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(draft.climate.city.latitude,49.3);
    L.write(f.ui,draft.climate,draft.place);
    await move(49.11);
    assert.equal(requests.length,2);
    assert.equal(draft.climate.referenceId,original.referenceId);
    draft.dispose();
    const reopened=w.TrellisLocationEditor.create(f.ui,w.document.body,{store:()=>f.store});
    const latitude=reopened.wrap.querySelector('[aria-label=Latitude]');
    latitude.value='49.12'; latitude.dispatchEvent(new w.Event('change'));
    assert.equal(reopened.climate.referenceId,original.referenceId);
    assert.equal(requests.length,2);
    reopened.dispose();
});

test('offline exact project saves its pin with a city fallback, and slow requests can be skipped', async t=>{
    const f=fixture(t), w=f.window, L=w.TrellisProjectLocation;
    f.load('js/trellis-spatial.js'); f.load('js/trellis-location-editor.js');
    let dialog, resolveWeather, cancelled=0;
    f.ui.showDialog=node=>{dialog=node;w.document.body.append(node);};
    f.ui.hideDialog=()=>dialog.remove();
    w.trellisCityData={climate:async()=>{throw Error('Offline');},cancel:async()=>cancelled++};
    await f.graph.__trellisStarterSettings.open(f.gardens[0],null,()=>{});
    dialog.querySelector('[data-settings-tab=project]').click();
    dialog.querySelector('.trellis-location-modes button:last-child').click();
    const wrap=dialog.querySelector('.trellis-location');
    const field=name=>wrap.querySelector('[aria-label='+name+']');
    field('Latitude').value='41.111';field('Longitude').value='-70.777';
    field('Longitude').dispatchEvent(new w.Event('change'));
    await new Promise(resolve=>setImmediate(resolve));
    assert.match(wrap.querySelector('.trellis-climate-info').textContent,/unavailable/);
    assert.equal(wrap.querySelector('[data-trellis-quickstart=settings-city]').closest('[hidden]'),null);
    w.trellisCityData.climate=()=>new Promise(resolve=>{resolveWeather=resolve;});
    const [retry,skip]=wrap.querySelectorAll('.trellis-climate-line button');
    retry.click(); await new Promise(resolve=>setImmediate(resolve));
    skip.click();
    assert.equal(cancelled,1);
    resolveWeather(null);
    await new Promise(resolve=>setImmediate(resolve));
    assert.match(wrap.querySelector('.trellis-climate-info').textContent,/Using City 1 city climate/);
    dialog.querySelector('[data-trellis-quickstart=settings-save]').click();
    for(let i=0;i<100 && dialog.isConnected;i++) await new Promise(resolve=>setTimeout(resolve,5));
    assert.equal(dialog.isConnected,false,dialog.textContent);
    assert.equal(L.address(f.ui).lat,41.111);
    assert.equal(L.read(f.ui).city.city_id,1);
});

test('location drafts discard late search responses, validate manual points and preserve placed gardens', async t=>{ // NEW
    const f=fixture(t), w=f.window, L=w.TrellisProjectLocation;
    f.load('js/trellis-spatial.js'); f.load('js/trellis-location-editor.js');
    const point={v:1,lat:49.123,lng:-122.56,bearing:0,label:'Project address'};
    L.write(f.ui,f.location,point);
    const host=w.document.createElement('div'), store=()=>f.store;
    const fresh=w.TrellisLocationEditor.create(f.ui,host,{store,cell:f.gardens[0],creating:true});
    assert.equal(w.TrellisSpatial.anchor(fresh.attributes()[w.TrellisSpatial.key]).lat,point.lat);
    fresh.dispose();
    const existing=w.TrellisLocationEditor.create(f.ui,host,{store,cell:f.gardens[1]});
    assert.equal(existing.changed,false);
    existing.dispose();
    let finish, cancelled=false;
    w.trellisCityData={address:()=>new Promise(resolve=>{finish=resolve;}),cancel:async()=>{cancelled=true;}};
    const draft=w.TrellisLocationEditor.create(f.ui,host,{store});
    const input=draft.wrap.querySelector('[aria-label="Project address"]');
    input.value='Another town'; input.nextSibling.click();
    await new Promise(resolve=>setTimeout(resolve,0));
    assert.throws(()=>draft.validate(),/Choose/);
    input.nextSibling.nextSibling.click();
    assert.equal(cancelled,true);
    finish({matches:[{label:'Obsolete result'}]});
    await new Promise(resolve=>setTimeout(resolve,0));
    assert.equal(input.value,point.label);
    assert.equal(draft.wrap.querySelector('.trellis-location-results').children.length,0);
    const lat=draft.wrap.querySelector('[aria-label=Latitude]');
    lat.value='87'; lat.dispatchEvent(new w.Event('change'));
    assert.throws(()=>draft.validate(),/latitude/);
    draft.dispose();
    assert.equal(L.address(f.ui).lat,point.lat);
});

test('an administrator saves the project city once without creating module overrides', async t => { // NEW
    const f = fixture(t), L = f.window.TrellisProjectLocation; let dialog; // NEW
    f.ui.showDialog = node => { dialog = node; f.window.document.body.append(node); }; f.ui.hideDialog = () => dialog.remove(); // NEW
    await f.graph.__trellisStarterSettings.open(f.gardens[0], null, () => {}); [...dialog.querySelectorAll('[role=tab]')].find(tab => tab.textContent === 'Project').click(); // CHANGE
    const city = dialog.querySelector('[data-trellis-quickstart="settings-city"]'); city.value = '2'; // NEW
    [...dialog.querySelectorAll('button')].find(button => button.textContent === 'OK').click(); // NEW
    for (let count = 0; count < 30 && L.read(f.ui).city.city_id !== 2; count++) await new Promise(resolve => setTimeout(resolve, 10)); // NEW
    assert.equal(L.read(f.ui).city.city_id, 2, dialog.textContent); // NEW
    assert.equal(f.gardens[0].getAttribute('city_id') ?? null, null); assert.equal(f.gardens[1].getAttribute('city_id') ?? null, null); // NEW
    assert.equal(L.forCrop(f.ui, { calculationLocation: JSON.parse(JSON.stringify(f.location)) }).city.city_id, 1); // NEW
}); // NEW
test('Garden Settings saves shared project use with its existing city and garden transaction', async t => { // NEW
    const f = fixture(t); f.load('js/trellis-project-license.js'); let dialog; f.ui.showDialog = node => { dialog = node; f.window.document.body.append(node); }; f.ui.hideDialog = () => dialog.remove(); // NEW
    f.ui.confirm = (_message, yes) => yes(); await f.graph.__trellisStarterSettings.open(f.gardens[0], null, () => {}); [...dialog.querySelectorAll('[role=tab]')].find(tab => tab.textContent === 'Project').click(); const modes = dialog.querySelectorAll('[aria-label="Project use"] button'); assert.equal(modes[0].getAttribute('aria-pressed'), 'true'); // CHANGE: use the confirmed personal/commercial buttons in the current Settings form.
    modes[1].click(); dialog.querySelector('[aria-label="Project organisation (optional)"]').value = 'Community farm'; assert.match(dialog.textContent, /Commercial features are on\. See License & Permissions on Home for restricted uses\./); // CHANGE
    dialog.querySelector('[data-trellis-quickstart="settings-save"]').click(); for (let count = 0; count < 30 && dialog.isConnected; count++) await new Promise(resolve => setTimeout(resolve, 10)); // NEW
    assert.equal(dialog.isConnected, false, dialog.textContent); const license = f.window.TrellisProjectLicense.read(f.ui); assert.equal(f.window.TrellisProjectLicense.enabled(license, f.window.TrellisProjectLicense.currentYear()), true); assert.equal(license.organization, 'Community farm'); // CHANGE: verify current-year use and organization at the existing atomic save boundary.
    assert.equal(f.window.TrellisProjectLocation.read(f.ui).city.city_id, 1); assert.equal(f.gardens[0].getAttribute('trellis_project_license_json') ?? null, null); // NEW
}); // NEW

test('project location reads the live current page root rather than a stale draw.io page cache', t => { // NEW
    const f = fixture(t), w = f.window, stale = new w.mxCell(), layer = new w.mxCell(f.graph.getDefaultParent().value.cloneNode(true)); stale.insert(layer); // NEW
    f.ui.currentPage = { root: stale, getId: () => 'current' }; f.ui.pages = [f.ui.currentPage]; // NEW
    assert.equal(w.TrellisProjectLocation.read(f.ui).city.city_id, 1); // NEW
    w.TrellisProjectLocation.write(f.ui, w.TrellisProjectLocation.capture(2, f.store)); // NEW
    assert.equal(w.TrellisProjectLocation.read(f.ui).city.city_id, 2); assert.equal(JSON.parse(layer.getAttribute(w.TrellisProjectLocation.ATTR)).city.city_id, 1); // NEW
}); // NEW

test('an administrator saves the shared city from the workspace with metadata on another page', async t => { // CHANGE
    const f = fixture(t), w = f.window, model = f.graph.getModel(), L = w.TrellisProjectLocation, projectRoot = model.getRoot(); // NEW
    for (const original of f.gardens) model.remove(original); // CHANGE: leave only the project metadata on the drawing.
    const otherRoot = new w.mxCell(), layer = new w.mxCell(); otherRoot.insert(layer); model.setRoot(otherRoot); // NEW
    const garden = f.graph.insertVertex(layer, 'other-garden', f.gardens[0].value.cloneNode(true), 0, 0, 100, 100); // NEW
    const projectPage = { root: projectRoot, getId: () => 'project-page' }, otherPage = { root: otherRoot, getId: () => 'other-page' }; // NEW
    f.ui.pages = [otherPage, projectPage]; f.ui.currentPage = otherPage; let dialog; // CHANGE
    f.ui.showDialog = node => { dialog = node; w.document.body.append(node); }; f.ui.hideDialog = () => dialog.remove(); // NEW
    await f.graph.__trellisStarterSettings.open(garden, null, () => {}); [...dialog.querySelectorAll('[role=tab]')].find(tab => tab.textContent === 'Project').click(); // CHANGE
    dialog.querySelector('[data-trellis-quickstart="settings-city"]').value = '2'; // NEW
    [...dialog.querySelectorAll('button')].find(button => button.textContent === 'OK').click(); // NEW
    for (let count = 0; count < 30 && L.read(f.ui).city.city_id !== 2; count++) await new Promise(resolve => setTimeout(resolve, 10)); // NEW
    assert.equal(L.read(f.ui).city.city_id, 2, dialog.textContent); assert.equal(projectPage.needsUpdate, true); assert.equal(model.getRoot(), otherRoot); // NEW
    assert.equal(L.forCrop(f.ui, { calculationLocation: JSON.parse(JSON.stringify(f.location)) }).city.city_id, 1); // NEW
}); // NEW
