import identityFixture from './helpers/project-identity-fixture.cjs'; // CHANGE: select authenticated identities in permission fixtures.
/** Real mxGraph integration for portable garden creation, drafts and owner review. */ // NEW
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { createReferenceDatabaseService } from '../src/main/trellis-reference-database.js';
const require = createRequire(import.meta.url), { loadPlantTilerMxGraph } = require('./helpers/plant-tiler-mxgraph-harness.cjs');
const webapp = new URL('../drawio/src/main/webapp/', import.meta.url), database = fileURLToPath(new URL('../trellis_database/Trellis_database.sqlite', import.meta.url));
class Sqlite {
    constructor(filename, options = {}) { this.db = new DatabaseSync(filename, { readOnly: options.readonly }); }
    prepare(sql) { const statement = this.db.prepare(sql), params = values => Array.isArray(values[0]) ? values[0] : values; return { readonly: /^\s*(SELECT|PRAGMA)\b/i.test(sql), all: (...values) => statement.all(...params(values)), get: (...values) => statement.get(...params(values)), run: (...values) => statement.run(...params(values)) }; }
    exec(sql) { return this.db.exec(sql); } close() { this.db.close(); }
    transaction(fn) { return () => { this.exec('BEGIN'); try { const result = fn(); this.exec('COMMIT'); return result; } catch (error) { this.exec('ROLLBACK'); throw error; } }; }
}
function fixture(t, storage, fileHandlers = {}, recipeScope = false) { // CHANGE
    const h = loadPlantTilerMxGraph(), w = h.window, model = h.graph.getModel(), errors = [], dialogs = []; // CHANGE
    h.graph.removeCells([h.moduleCell], true); // CHANGE: every garden in this native fixture is initialized through the reference API.
    const service = createReferenceDatabaseService({ Database: Sqlite, readDefaults: () => new Sqlite(database, { readonly: true }) });
    const user = { id: 'owner', portableIdentityId:'owner-identity', admin: false }, policy = { attrs: { owner: 'trellis_owner_user_id' }, isEnabled: () => true, isAdmin: () => user.admin, getCurrentUser: () => user, effectiveCapabilitiesForCell: () => user.id === 'viewer' ? [] : ['create_plantings'], getDiagramKey: () => 'diagram', canManagePlanting: () => true, canCreatePlanting: () => true }; // CHANGE
    const file = { isEditable: () => true, save(_force, done) { this.saves = (this.saves || 0) + 1; this.data = w.mxUtils.getXml(new w.mxCodec().encode(model)); done(); } }; h.ui.getCurrentFile = () => file; Object.assign(h.ui, fileHandlers); // CHANGE: file-boundary fixtures install the same wrappers as the application.
    h.graph.__trellisUsers = policy; w.Trellis = { users: policy }; h.ui.currentPage={getId:() => 'page',root:model.root}; h.ui.pages=[h.ui.currentPage]; // CHANGE
    if (storage) w.TrellisReferenceDrafts = storage; // NEW
    w.dbBridge = { resolvePath() { throw new Error('Unexpected local database access.'); }, open() { throw new Error('Unexpected local database access.'); } };
    w.trellisReferenceDatabase = { request: async (method, payload) => { // CHANGE
        const result = JSON.parse(JSON.stringify(await service.request(1, method, JSON.parse(JSON.stringify(payload || {}))))); // CHANGE
        if (recipeScope && method === 'defaults') { // CHANGE: recipe tests use real schema and rows without unrelated nutrition/weather catalogs.
            const tables = result.snapshot.tables, plants = tables.Plants.filter((plant, index) => index < 2 || plant.plant_name === 'Lettuce'), cropIds = new Set(plants.map(plant => plant.plant_id)); // CHANGE
            const shared = new Set(['Cities', 'PlantingMethods', 'PlantingMethodCategories']); // CHANGE
            result.snapshot.tables = Object.fromEntries(Object.entries(tables).map(([name, rows]) => [name, name === 'Plants' ? plants : name === 'Cities' ? [rows.find(row => row.timezone) || rows[0]] : shared.has(name) ? rows : ['PlantVarieties', 'PlantGrowthStages', 'PlantAllowedMethodCategories'].includes(name) ? rows.filter(row => cropIds.has(row.plant_id)) : []])); // CHANGE
        } // CHANGE
        return result; // CHANGE
    } }; // CHANGE
    h.ui.editor.addListener = () => {}; h.ui.setStatus = message => { h.status = message; }; h.ui.handleError = error => { errors.push(error); };
    h.ui.showDialog = (panel, _width, _height, _modal, _closable, onClose) => { w.document.body.appendChild(panel); dialogs.push({ panel, onClose }); h.ui.dialog = { container: panel }; };
    h.ui.hideDialog = () => { const dialog = dialogs.pop(); if (dialog) { dialog.panel.remove(); dialog.onClose?.(); } h.ui.dialog = dialogs.length ? { container: dialogs.at(-1).panel } : null; };
    function load(relative) { w.eval(fs.readFileSync(new URL(relative, webapp), 'utf8')); }
    load('js/trellis-spatial.js'); load('js/trellis-irrigation-core.js'); load('js/trellis-garden-placement.js');
    load('js/trellis-reference-core.js'); load('js/trellis-garden-home.js'); load('plugins/garden_planner_plugins/Garden_References.js'); // CHANGE: Settings uses the production save-feedback lifecycle.
    const C = w.TrellisReferenceCore, api = h.graph.__trellisReferences;
    function attrs(cell, values) { const node = cell.value?.nodeType === 1 ? cell.value.cloneNode(true) : w.mxUtils.createXmlDocument().createElement('object'); Object.entries(values).forEach(([key, value]) => node.setAttribute(key, value)); model.setValue(cell, node); }
    function garden(id, label = id) { const node = w.mxUtils.createXmlDocument().createElement('object'); Object.entries({ garden_module: '1', label, garden_name: label, trellis_owner_user_id: 'owner', trellis_reference_pending: '1' }).forEach(([key, value]) => node.setAttribute(key, value)); return h.graph.insertVertex(null, id, node, 0, 0, 2000, 2000, 'swimlane;module=1;'); }
    async function initialize(cell) { const prepared = await api.initialize(cell), cities = C.project(prepared.store).tables.Cities, city = cities.find(city => city.timezone) || cities[0]; prepared.finalize(city.city_id); model.beginUpdate(); try { prepared.apply(); attrs(cell, { city_id: city.city_id, city_name: city.city_name, unit_system: 'metric', default_bed_width_cm: '120', default_bed_length_cm: '300' }); } finally { model.endUpdate(); } return city; }
    t.after(() => { service.closeOwner(1); h.close(); });
    return { ...h, w, model, file, user, api, C, errors, dialogs, load, attrs, garden, initialize }; // CHANGE
}
test('global catalogue survives a native garden XML save and offline reopen', async t => {
    const h = fixture(t);
    for (const script of ['js/trellis-starter-care.js', 'js/trellis-starter-recipes.js',
        'plugins/garden_planner_plugins/Garden_Equipment.js', 'plugins/garden_planner_plugins/Garden_Irrigation_Planner.js']) h.load(script);
    const cell = h.garden('global-garden');
    const start = performance.now();
    await h.initialize(cell);
    const initialized = performance.now();
    h.file.save(false, () => {});
    const saved = performance.now();
    h.w.trellisReferenceDatabase.request = async () => { throw new Error('Unexpected access to local defaults'); };
    const doc = h.w.mxUtils.parseXml(h.file.data);
    const restored = new h.w.mxGraphModel();
    new h.w.mxCodec(doc).decode(doc.documentElement, restored);
    const reopened = restored.getCell(cell.id);
    const store = JSON.parse(reopened.getAttribute(h.C.ATTR));
    const elapsed = performance.now() - saved;
    const restoredTables = h.C.project(store).tables;
    assert.equal(restoredTables.Plants.length, 100);
    assert.equal(restoredTables.Companions.length, 318);
    assert.equal(restoredTables.CompanionEvidence.length, 338);
    const tradition = restoredTables.Companions.find(r => r.p1 === 'Potato' && r.p2 === 'Rutabaga');
    assert.equal(tradition.companion_type, 'traditional_caution');
    assert.ok(restoredTables.CompanionEvidence.some(e => e.relation_id === tradition.relation_id &&
        e.evidence_level === 'traditional' && e.source_note.includes('Manatee')));
    const caution = restoredTables.Companions.find(r => r.p1 === 'Potato' && r.p2 === 'Tomato');
    assert.equal(caution.companion_type, 'caution');
    assert.ok(restoredTables.CompanionEvidence.some(e => e.relation_id === caution.relation_id && e.summary.includes('late blight')));
    const recipes = h.C.catalog(store, 'task_recipe_library_json').items;
    const defaults = h.C.catalog(store, 'task_recipe_defaults_json').items;
    assert.equal(recipes.length, 1006);
    assert.equal(defaults.length, 1006);
    const ids = new Set(recipes.map(r => r.id));
    assert.ok(defaults.every(item => ids.has(item.recipeId)));
    assert.ok(recipes.every(r => r.template.rules.every(rule => rule.taskTypeId)));
    assert.deepEqual(h.errors, []);
    t.diagnostic('Reference JSON ' + Buffer.byteLength(reopened.getAttribute(h.C.ATTR)) + ' bytes, garden creation ' + Math.round(initialized-start) + ' ms, XML save ' + Math.round(saved-initialized) +
        ' ms, ' + Buffer.byteLength(h.file.data) + ' bytes, XML reopen ' + Math.round(elapsed) + ' ms');
});

/** Display-unit fixtures use the same immediate preference as User Preferences. */ // NEW
function displayUnits(h) { return { get value() {return h.w.TrellisPreferences.units(h.ui);}, set value(units) {h.w.TrellisPreferences.install(h.ui).bucket('display',[],{global:true}).patch({units});}, dispatchEvent() {} }; } // NEW
const tick = () => new Promise(resolve => setTimeout(resolve, 10));

test('city generation stages editable weather, saves atomically during setup and retains snapshots on update', async t => { // NEW
    const h = fixture(t, null, {}, true), target = h.garden('generated-setup'); h.user.admin = true; h.load('js/trellis-project-location.js'); h.load('js/trellis-city-data.js'); // NEW
    const L = h.w.TrellisProjectLocation, button = (panel, label) => [...panel.querySelectorAll('button')].find(node => node.textContent === label), field = (panel, label) => [...panel.querySelectorAll('label')].find(node => node.textContent === label).parentElement.querySelector('input'); // CHANGE: changed fields now include inline previous-value text.
    const found = { city_name: 'Generated city', country_name: 'Canada', country_code: 'CA', region_name: 'British Columbia', region_code: 'BC', latitude: 49, longitude: -125, timezone: 'America/Vancouver' }; // NEW
    let generation = 0; // NEW
    h.w.trellisCityData = { lookup: async () => ({ locations: [found] }), cancel: async () => ({}), onProgress: () => () => {}, async generate(input) { // NEW
        assert.equal(input.historyYears, 3); generation++; const city = { ...input.location, gdd_annual: 1200 + generation, gdd_base_c: 5, ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [[`avg_monthly_low_c${i + 1}`, 7 + generation], [`avg_monthly_high_c${i + 1}`, 17 + generation]]).flat()) }; // NEW
        const monthly = Array.from({ length: 36 }, (_, i) => ({ weather_month: `${2023 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`, provider: 'nasa-power', dataset: 'nasa-power-monthly', fetched_at: '2026-11-25T00:00:00Z', timezone: found.timezone, temp_min_c: 7 + generation, temp_max_c: 17 + generation, temp_mean_c: 12 + generation })); // NEW
        return { city, monthly, forecast: [], warnings: ['Daily history unavailable; monthly inference will be used.'], provenance: { source: 'city-generator', history: { startYear: 2023, endYear: 2025 }, fetchedAt: '2026-11-25T00:00:00Z', frostStatus: 'unavailable' } }; // NEW
    } }; // NEW
    h.graph.fireEvent(new h.w.mxEventObject('usl:gardenModuleNeedsSettings', 'cell', target)); await until(() => h.dialogs.some(dialog => dialog.panel.dataset.quickstartSurface === 'settings')); // NEW
    let settings = h.dialogs.at(-1).panel; button(settings, 'Edit city data...').click(); await until(() => h.dialogs.length === 2); let editor = h.dialogs.at(-1).panel; // NEW
    button(editor, 'New City').click(); field(editor, 'City name:').value = found.city_name; field(editor, 'Country:').value = 'Canada'; field(editor, 'Region/state:').value = ''; // NEW
    const generate = button(editor, 'Generate city data'); assert.equal(generate.disabled, true); button(editor, 'Find city').click(); const matches = editor.querySelector('[aria-label="Matching city locations"]'); await until(() => matches.options.length > 1); // NEW
    assert.equal(generate.disabled, true); matches.value = '0'; matches.dispatchEvent(new h.w.Event('change')); generate.click(); await until(() => /Generated 2023/.test(editor.textContent)); // NEW
    assert.equal(L.readCatalog(h.ui), null); assert.equal(field(editor, 'Spring frost p50:').value, ''); assert.ok(editor.querySelector('[data-city-generated]')); field(editor, 'Annual warmth (GDD):').value = '1444';
    const id = Number(field(editor, 'City ID:').value); button(editor, 'Save City').click(); await until(() => !!L.readCatalog(h.ui)); // NEW
    await until(() => !button(editor, 'Save City').disabled); const catalog = h.C.project(L.readCatalog(h.ui)); assert.equal(catalog.tables.Cities.find(row => row.city_id === id).gdd_annual, 1444); assert.equal(catalog.tables.CityWeatherMonthly.filter(row => row.city_id === id).length, 36); assert.equal(catalog.tables.CityWeatherDaily.length, 0); assert.equal(L.read(h.ui), null); // CHANGE
    assert.ok(Object.values(L.readCatalog(h.ui).revisions).some(rev => rev.provenance.source === 'city-generator')); button(editor, 'Close').click(); // NEW
    const source = settings.querySelector('[data-trellis-quickstart=settings-source]'); h.w.TrellisPreferences.install(h.ui).bucket('display',[],{global:true}).patch({units:'imperial'}); source.dispatchEvent(new h.w.Event('change')); await tick(); assert.equal(h.w.TrellisPreferences.units(h.ui),'imperial'); h.w.TrellisPreferences.install(h.ui).bucket('display',[],{global:true}).patch({units:'metric'}); // CHANGE: templates cannot reset personal display units. // NEW
    h.undoManager.clear(); settings.querySelector('[data-trellis-quickstart=settings-save]').click(); await until(() => !settings.isConnected, () => settings.textContent); // CHANGE
    const firstLocation = L.read(h.ui), crop = { calculationLocation: JSON.parse(JSON.stringify(firstLocation)) }; assert.equal(firstLocation.city.city_id, id); assert.equal(h.C.project(firstLocation.references).tables.CityWeatherMonthly.length, 36); // NEW
    h.undoManager.undo(); assert.equal(L.read(h.ui), null); h.undoManager.redo(); assert.equal(L.read(h.ui).city.city_id, id); // NEW
    await h.graph.__trellisStarterSettings.open(target, null, () => {}); settings = h.dialogs.at(-1).panel; [...settings.querySelectorAll('[role=tab]')].find(tab => tab.textContent === 'Project').click(); button(settings, 'Edit city data...').click(); await until(() => h.dialogs.length === 2); editor = h.dialogs.at(-1).panel; // CHANGE: activating the Project tab explicitly reviews the updated climate.
    button(editor, 'Update city data').click(); await until(() => /Generated 2023/.test(editor.textContent)); button(editor, 'Save City').click(); await until(() => h.C.project(L.readCatalog(h.ui)).tables.Cities.find(row => row.city_id === id).gdd_annual === 1202); // NEW
    await until(() => !button(editor, 'Save City').disabled); assert.equal(L.read(h.ui).city.gdd_annual, 1444); button(editor, 'Close').click(); settings.querySelector('[data-trellis-quickstart=settings-save]').click(); await until(() => !settings.isConnected, () => settings.textContent); // CHANGE
    assert.equal(L.read(h.ui).city.gdd_annual, 1202); assert.equal(L.forCrop(h.ui, crop).city.gdd_annual, 1444); assert.equal(h.C.project(L.forCrop(h.ui, crop).references).tables.CityWeatherMonthly[0].temp_min_c, 8); assert.equal(h.C.project(L.read(h.ui).references).tables.CityWeatherMonthly[0].temp_min_c, 9); // NEW
    assert.deepEqual(h.errors, []); // NEW
}); // NEW

/** Exercise the tabbed form with real project metadata and the captured SQLite bridge. */ // NEW
function settingsFixture(t) { // NEW
    const h = fixture(t, null, {}, true); h.user.admin = true; h.load('js/trellis-project-location.js'); h.load('js/trellis-project-license.js'); return h; // NEW
} // NEW

test('city comparisons preserve production frost-date and monthly temperature formatting in both unit systems', async t => { // NEW
    for (const units of ['metric', 'imperial']) await t.test(units, async t => { // NEW
        const h = settingsFixture(t), garden = h.garden('comparison-' + units), source = await h.initialize(garden), L = h.w.TrellisProjectLocation; h.load('js/trellis-city-data.js'); // NEW
        L.write(h.ui, L.capture(source.city_id, h.api.read(garden))); // NEW
        h.w.trellisCityData = { onProgress: () => () => {}, cancel: async () => {}, async generate() { // NEW
            return { city: { gdd_annual: 1843, last_spring_frost_p50_doy: 117, first_fall_frost_p50_doy: 330, ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [[`avg_monthly_low_c${i + 1}`, -9.5 + i], [`avg_monthly_high_c${i + 1}`, 12.5 + i]]).flat()) }, monthly: [], forecast: [], warnings: [], provenance: { history: { startYear: 2023, endYear: 2025 }, fetchedAt: '2026-11-25T00:00:00Z' } }; // NEW
        } }; // NEW
        await h.graph.__trellisSettings.open({ tab: 'project', garden }); const settings = h.dialogs.at(-1).panel; // NEW
        h.w.TrellisPreferences.install(h.ui).bucket('display',[],{global:true}).patch({units}); // CHANGE // NEW
        [...settings.querySelectorAll('button')].find(node => node.textContent === 'Edit city data...').click(); await until(() => h.dialogs.length === 2); // NEW
        const editor = h.dialogs.at(-1).panel, field = label => [...editor.querySelectorAll('label')].find(node => node.textContent === label).parentElement.querySelector('input'); // NEW
        field('Spring frost p50:').value = '04-20'; const monthTitle = [...editor.children].find(node => node.textContent === `Monthly normals (${units === 'imperial' ? 'F' : 'C'})`), grid = monthTitle.nextElementSibling; // NEW
        const monthly = [...grid.querySelectorAll('input')], before = monthly.map(input => input.value); // NEW
        [...editor.querySelectorAll('button')].find(node => node.textContent === 'Update city data').click(); await until(() => /Generated 2023/.test(editor.textContent)); // NEW
        assert.equal(field('Spring frost p50:').parentElement.firstChild.textContent, '04-20 →'); assert.equal(field('Spring frost p50:').value, '04-27'); // NEW
        assert.equal(monthly[0].parentElement.firstChild.textContent, `${before[0]} →`); assert.equal(monthly[1].parentElement.firstChild.textContent, `${before[1]} →`); // NEW
        assert.equal(monthly[0].value, units === 'imperial' ? '14.9' : '-9.5'); assert.equal(monthly[1].value, units === 'imperial' ? '54.5' : '12.5'); // NEW
        assert.equal(grid.children.length, 39); assert.equal(monthly[0].type, 'number'); assert.equal(monthly[0].step, '0.1'); // NEW
        if (process.env.TRELLIS_CITY_COMPARISON_ARTIFACTS) { // NEW: optional production DOM captures for Chromium layout review.
            const output = new URL('../.test-artifacts/city-comparisons/', import.meta.url); fs.mkdirSync(output, { recursive: true }); // NEW
            for (const input of editor.querySelectorAll('input')) input.setAttribute('value', input.value); // NEW
            fs.writeFileSync(new URL(`${units}.html`, output), '<!doctype html><html><head></head><body>' + editor.outerHTML + '</body></html>'); // NEW
        } // NEW
        assert.deepEqual(h.errors, []); // NEW
    }); // NEW
}); // NEW

test('generated weather can shrink and re-extend its active history without losing retired audit rows', async t => { // NEW
    const h = settingsFixture(t); h.load('js/trellis-city-data.js'); const L = h.w.TrellisProjectLocation; let candidate = L.cityCatalog(h.C.capture((await h.api.request('defaults')).snapshot)); // NEW
    const city = h.C.project(candidate).tables.Cities[0], row = { city_id: city.city_id }; // NEW
    async function save(years) { // NEW
        const startYear = 2026 - years, monthly = Array.from({ length: years * 12 }, (_, i) => ({ weather_month: `${startYear + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`, provider: 'nasa-power', dataset: 'nasa-power-monthly', fetched_at: '2026-11-25T00:00:00Z', temp_min_c: 5, temp_max_c: 15, temp_mean_c: 10 })); // NEW
        const context = h.api.sqlContext(L.catalogMetadata(h.ui).cell, { project: true, store: candidate, editable: true, draft: true, getDraftStore: () => candidate, onCapture: next => { candidate = next; } }); // NEW
        try { await h.w.TrellisCityData.saveGenerated(context, row, { city: {}, monthly, forecast: [], provenance: { history: { startYear, endYear: 2025 } } }, async () => row); } finally { await context.release(); } // NEW
    } // NEW
    await save(10); const old = L.capture(city.city_id, candidate); assert.equal(h.C.project(old.references).tables.CityWeatherMonthly.length, 120); // NEW
    await save(3); assert.equal(h.C.project(L.capture(city.city_id, candidate).references).tables.CityWeatherMonthly.length, 36); assert.equal(h.C.project(candidate).entities.filter(row => row.table === 'CityWeatherMonthly' && row.retired).length, 84); // NEW
    await save(10); assert.equal(h.C.project(L.capture(city.city_id, candidate).references).tables.CityWeatherMonthly.length, 120); assert.equal(h.C.project(old.references).tables.CityWeatherMonthly.length, 120); // NEW
}); // NEW

test('tabbed Settings opens Project without a garden and saves only project metadata', async t => { // NEW
    const h = settingsFixture(t), before = h.w.mxUtils.getXml(new h.w.mxCodec().encode(h.model)); // NEW
    await h.graph.__trellisSettings.open({ tab: 'project' }); const panel = h.dialogs.at(-1).panel, tabs = [...panel.querySelectorAll('[role=tab]')]; // NEW
    assert.equal(panel.dataset.settingsTab, 'project'); assert.deepEqual(tabs.map(tab => tab.textContent), ['Project', 'Garden', 'User Preferences']); assert.equal(tabs[1].disabled, true); // NEW
    assert.equal(h.w.mxUtils.getXml(new h.w.mxCodec().encode(h.model)), before); // NEW
    const picker = panel.querySelector('[data-trellis-quickstart=settings-city]'), city = h.C.project(h.w.TrellisProjectLocation.prepareCatalog(h.ui, h.C.capture((await h.api.request('defaults')).snapshot))).tables.Cities[0]; // NEW
    picker.value = String(city.city_id); panel.querySelector('[data-trellis-quickstart=settings-save]').click(); await until(() => !panel.isConnected, () => panel.textContent); // CHANGE
    assert.equal(String(h.w.TrellisProjectLocation.read(h.ui).city.city_id), String(city.city_id)); assert.equal(h.model.getChildCount(h.graph.getDefaultParent()), 0); // NEW
}); // NEW
test('tabbed Settings retains drafts and reveals Garden before focusing invalid defaults', async t => { // NEW
    const h = settingsFixture(t), garden = h.garden('tabbed-garden'); const city = await h.initialize(garden); // NEW
    h.w.TrellisProjectLocation.write(h.ui, h.w.TrellisProjectLocation.capture(city.city_id, h.api.read(garden))); // NEW
    const before = h.w.mxUtils.getXml(new h.w.mxCodec().encode(h.model)); await h.graph.__trellisSettings.open({ garden }); // NEW
    const panel = h.dialogs.at(-1).panel, name = panel.querySelector('[data-trellis-quickstart=settings-name]'), width = panel.querySelector('[data-trellis-quickstart=settings-bed-width]'), tabs = panel.querySelectorAll('[role=tab]'); // NEW
    assert.equal(panel.dataset.settingsTab, 'garden'); name.value = 'Uncommitted garden'; width.value = '0'; tabs[0].click(); assert.equal(name.value, 'Uncommitted garden'); // NEW
    assert.equal(panel.querySelector('[data-plant-circle-limit]'), null); // CHANGE: performance has no garden draft fields.
    panel.querySelector('[data-trellis-quickstart=settings-save]').click(); await tick(); assert.equal(panel.dataset.settingsTab, 'garden'); assert.equal(h.w.document.activeElement, width); // NEW
    [...panel.querySelectorAll('button')].find(button => button.textContent === 'Cancel').click(); assert.equal(h.w.mxUtils.getXml(new h.w.mxCodec().encode(h.model)), before); // NEW
}); // NEW
test('project city editor Save persists records but activation requires Settings OK', async t => { // NEW
    const h = settingsFixture(t), garden = h.garden('climate-boundary'), L = h.w.TrellisProjectLocation; const city = await h.initialize(garden); // NEW
    L.write(h.ui, L.capture(city.city_id, h.api.read(garden))); const original = JSON.stringify(L.read(h.ui)), gardenStore = garden.getAttribute(h.C.ATTR), crop = JSON.parse(original); // NEW
    await h.graph.__trellisSettings.open({ tab: 'project', garden }); const parent = h.dialogs.at(-1).panel; // NEW
    [...parent.querySelectorAll('button')].find(button => button.textContent === 'Edit city data...').click(); await until(() => h.dialogs.length === 2); const editor = h.dialogs.at(-1).panel; // NEW
    const field = label => [...editor.querySelectorAll('label')].find(node => node.textContent === label).nextElementSibling; // NEW
    field('City name:').value = 'Reviewed project climate'; // NEW
    for (const [label, value] of Object.entries({ 'Spring frost p50:': '04-15', 'Fall frost p50:': '10-15', 'Latitude:': '49', 'Longitude:': '-125', 'Timezone:': 'America/Vancouver' })) field(label).value = value; // NEW
    for (const input of editor.querySelectorAll('table input')) if (!input.value) input.value = '15'; // NEW
    const saveCity = [...editor.querySelectorAll('button')].find(button => button.textContent === 'Save City'); saveCity.click(); saveCity.click(); await until(() => !!L.readCatalog(h.ui)); // CHANGE: repeated activation has one save boundary.
    assert.equal(JSON.stringify(L.read(h.ui)), original); assert.equal(garden.getAttribute(h.C.ATTR), gardenStore); assert.equal(h.api.getDraft(garden), undefined); // NEW
    [...editor.querySelectorAll('button')].find(button => button.textContent === 'Close').click(); [...parent.querySelectorAll('button')].find(button => button.textContent === 'Cancel').click(); // NEW
    assert.equal(JSON.stringify(L.read(h.ui)), original); assert.equal(h.C.project(L.readCatalog(h.ui)).tables.Cities.find(row => row.city_id === city.city_id).city_name, 'Reviewed project climate'); // NEW
    const preferenceBefore = h.w.mxUtils.getXml(new h.w.mxCodec().encode(h.model)); await h.graph.__trellisSettings.open({ tab: 'preferences' }); const personalSettings = h.dialogs.at(-1).panel; personalSettings.querySelector('[data-trellis-quickstart=settings-save]').click(); await until(() => !personalSettings.isConnected); assert.equal(h.w.mxUtils.getXml(new h.w.mxCodec().encode(h.model)), preferenceBefore); assert.equal(JSON.stringify(L.read(h.ui)), original); // NEW: closing personal preferences must not activate unreviewed project climate or garden defaults.
    h.user.admin = false; await h.graph.__trellisSettings.open({ garden }); const memberSettings = h.dialogs.at(-1).panel; memberSettings.querySelector('[data-trellis-quickstart=settings-name]').value = 'Garden edit while climate is pending'; memberSettings.querySelector('[data-trellis-quickstart=settings-save]').click(); await until(() => !memberSettings.isConnected); assert.equal(JSON.stringify(L.read(h.ui)), original); h.user.admin = true; // NEW: a garden owner can save defaults without activating an administrator's pending climate.
    await h.graph.__trellisSettings.open({ tab: 'project' }); const reopened = h.dialogs.at(-1).panel; reopened.querySelector('[data-trellis-quickstart=settings-save]').click(); await until(() => !reopened.isConnected); // NEW
    assert.equal(L.read(h.ui).city.city_name, 'Reviewed project climate'); assert.equal(L.read(h.ui).city.city_id, city.city_id); assert.equal(L.forCrop(h.ui, { calculationLocation: crop }).city.city_name, city.city_name); // NEW
}); // NEW
test('tabbed Settings rejects stale catalogs and keeps project fields read-only for nonadministrators', async t => { // NEW
    const h = settingsFixture(t), L = h.w.TrellisProjectLocation; await h.graph.__trellisSettings.open({ tab: 'project' }); const panel = h.dialogs.at(-1).panel; // NEW
    const store = L.prepareCatalog(h.ui, h.C.capture((await h.api.request('defaults')).snapshot)); L.writeCatalog(h.ui, store); // NEW
    panel.querySelector('[data-trellis-quickstart=settings-save]').click(); await tick(); assert.match(panel.textContent, /Project city data changed/); h.ui.hideDialog(); // NEW
    h.user.admin = false; await h.graph.__trellisSettings.open({ tab: 'project' }); const readOnly = h.dialogs.at(-1).panel; // NEW
    assert.ok([...readOnly.querySelectorAll('[aria-label="Project use"] button')].every(button => button.disabled)); assert.equal([...readOnly.querySelectorAll('button')].find(button => button.textContent === 'Edit city data...').disabled, true); assert.throws(() => L.writeCatalog(h.ui, store), /administrator/); // CHANGE: current project categories are a button group with the same administrator boundary.
}); // NEW

/** Seed a project city distinct from the template's old module field. */ // CHANGE
function seedProjectCity(h, source) { // CHANGE
    h.load('js/trellis-project-location.js'); h.user.admin = true; // CHANGE
    const store = h.api.read(source), cities = h.C.project(store).tables.Cities; // CHANGE
    const city = cities.find(row => row.timezone && String(row.city_id) !== source.getAttribute('city_id')); // CHANGE
    assert.ok(city, 'the captured catalog must offer a different project city'); // CHANGE
    h.w.TrellisProjectLocation.write(h.ui, h.w.TrellisProjectLocation.capture(city.city_id, store)); // CHANGE
    return JSON.stringify(h.w.TrellisProjectLocation.read(h.ui)); // CHANGE
} // CHANGE

test('project city manager saves a new record independently and setup preserves it across templates', async t => { // CHANGE
    const h = fixture(t, null, {}, true), target = h.garden('setup-city'); h.user.admin = true; h.load('js/trellis-project-location.js'); // CHANGE
    h.load('js/trellis-garden-home.js'); // CHANGE: exercise the account picker used by the shipped settings dialog.
    h.graph.fireEvent(new h.w.mxEventObject('usl:gardenModuleNeedsSettings', 'cell', target)); // CHANGE
    await until(() => h.dialogs.some(dialog => dialog.panel.dataset.quickstartSurface === 'settings')); // CHANGE
    const panel = h.dialogs.at(-1).panel, picker = panel.querySelector('[data-trellis-quickstart="settings-city"]'); // CHANGE
    assert.ok(picker.querySelector('.trellis-city-picker')); // CHANGE
    [...panel.querySelectorAll('button')].find(button => button.textContent === 'Edit city data...').click(); // CHANGE
    await until(() => h.dialogs.length === 2); // CHANGE
    const manager = h.dialogs.at(-1).panel, inputs = [...manager.querySelectorAll('input')].filter(input => input.type !== 'text' || input.closest('.trellis-city-popup') == null); // CHANGE
    const values = inputs.map(input => input.value); // CHANGE
    [...manager.querySelectorAll('button')].find(button => button.textContent === 'New City').click(); // CHANGE
    const nextId = inputs[0].value; inputs.forEach((input, index) => { if (index) input.value = values[index]; }); inputs[1].value = 'New setup city'; // CHANGE
    for (const [label, value] of Object.entries({ 'Spring frost p50:': '04-15', 'Fall frost p50:': '10-15', 'Latitude:': '49', 'Longitude:': '-125', 'Timezone:': 'America/Vancouver' })) [...manager.querySelectorAll('label')].find(node => node.textContent === label).nextElementSibling.value = value; // CHANGE: the catalog fixture intentionally has incomplete optional climate fields.
    for (const input of manager.querySelectorAll('table input')) if (!input.value) input.value = '15'; // CHANGE
    [...manager.querySelectorAll('button')].find(button => button.textContent === 'Save City').click(); // CHANGE
    await until(() => !!h.w.TrellisProjectLocation.readCatalog(h.ui)); // CHANGE: city-editor Save commits its own project record.
    assert.equal(h.w.TrellisProjectLocation.read(h.ui), null); // NEW
    [...manager.querySelectorAll('button')].find(button => button.textContent === 'Close').click(); // CHANGE
    assert.equal(h.dialogs.length, 1, manager.textContent); // CHANGE
    assert.equal(picker.value, nextId); assert.equal(target.getAttribute('trellis_reference_pending'), '1'); assert.equal(h.api.getDraft(target), undefined); // CHANGE
    const source = panel.querySelector('[data-trellis-quickstart="settings-source"]'), units = displayUnits(h); units.value = 'imperial'; source.dispatchEvent(new h.w.Event('change')); // CHANGE
    await tick(); assert.equal(units.value,'imperial'); // CHANGE assert.equal(picker.value, nextId); // CHANGE
    units.value = 'metric'; units.dispatchEvent(new h.w.Event('change')); // CHANGE
    h.undoManager.clear(); // CHANGE
    panel.querySelector('[data-trellis-quickstart="settings-save"]').click(); // CHANGE
    await until(() => !panel.isConnected, () => panel.textContent); // CHANGE
    assert.equal(h.C.project(h.api.read(target)).tables.Cities.find(city => String(city.city_id) === nextId).city_name, 'New setup city'); // CHANGE
    assert.equal(String(h.w.TrellisProjectLocation.read(h.ui).city.city_id), nextId); // CHANGE
    assert.equal(h.undoManager.history.length, 1); h.undoManager.undo(); assert.equal(target.getAttribute('trellis_reference_pending'), '1'); assert.equal(h.w.TrellisProjectLocation.read(h.ui), null); // CHANGE
}); // CHANGE

function starterLocationFixture(t) {
    const h = settingsFixture(t);
    h.load('js/trellis-location-editor.js');
    return h;
}

async function gardenCreationFixture(t) {
    const h = starterLocationFixture(t), { w, ui, graph } = h;
    const source = h.garden('original'), city = await h.initialize(source);
    const L = w.TrellisProjectLocation;
    L.write(ui, L.capture(city.city_id, h.api.read(source)));
    ui.actions.addAction = () => ({});
    for (const script of ['Garden_Roadmap_Core', 'Garden_Roadmap_Manager', 'Garden_Task_Manager', 'Modules_Standalone'])
        h.load('plugins/garden_planner_plugins/' + script + '.js');
    h.user.admin = false;
    w.Trellis.users.stampCreatedOwner = cell => h.attrs(cell, {trellis_owner_user_id:h.user.id});
    graph.setSelectionCell(source);
    h.undoManager.clear();
    function open(options) {
        graph.__trellisSettings.createGarden({x:4000,y:50}, options);
        assert.equal(h.errors.length, 0, h.errors[0]?.stack);
        const panel = h.dialogs.at(-1).panel;
        const button = label => [...panel.querySelectorAll('button')].find(node => node.textContent === label);
        return {panel, button, next:panel.querySelector('[data-setup-next]'), back:panel.querySelector('[data-setup-back]'),
            name:panel.querySelector('input[type=text]'), template:panel.querySelector('.trellis-garden-source'),
            units:panel.querySelector('[aria-label="Display units"]'), finish:button('Create Garden')};
    }
    // Compare the authored diagram after undo. The live graph also contains personal folds.
    const xml = () => w.mxUtils.getXml(ui.getXmlFileData());
    return {...h, source, L, open, xml};
}

test('Start from groups eligible gardens by community and project, and searches at six selectable items', async t => {
    const h = await gardenCreationFixture(t), { w, source } = h;
    h.attrs(source, { garden_name: 'Orchard' });
    h.attrs(h.graph.getDefaultParent(), { trellis_project_name: 'Cedar / Farm' });
    const entry = (diagramId, projectName, gardenName) => ({
        source: { diagramId, pageId: 'page', gardenId: gardenName }, gardenName, projectName,
        name: projectName + ' / ' + gardenName, settings: {}
    });
    const templates = [
        entry('home', 'Home', 'Yard'), entry('willow', 'Willow', 'Orchard'),
        entry('willow', 'Willow', 'Green / House')
    ];
    w.trellisGardenLibrary = { referenceTemplates: async () => ({ templates }) };
    let reads = 0;
    w.trellisGardenCommunities = { list: async () => {
        reads++;
        return { communities: [
            { id: 'r', name: 'Riverside', gardens: [{ diagramId: 'willow' }, { diagramId: 'diagram' }] },
            { id: 'a', name: 'Alpine', gardens: [{ diagramId: 'alp' }] }
        ] };
    } };
    const open = async () => {
        const form = h.open();
        await until(() => !form.template.disabled);
        form.template.click();
        return form;
    };
    const labels = form => [...form.panel.querySelectorAll('.trellis-garden-sources [role=listbox] > div')].map(node => node.textContent);
    const small = await open();
    assert.deepEqual(labels(small), ['Trellis defaults', 'Riverside', 'Cedar / Farm', 'Orchard',
        'Willow', 'Green / House', 'Orchard', 'Independent gardens', 'Home', 'Yard']);
    assert.equal(small.panel.querySelector('.trellis-garden-sources input'), null);
    small.button('Cancel').click();
    templates.push(entry('alp', 'Meadow', 'Herbs'));
    const form = await open(), trigger = form.template;
    const all = labels(form);
    assert.deepEqual(all.slice(0, 4), ['Trellis defaults', 'Alpine', 'Meadow', 'Herbs']);
    const search = () => form.panel.querySelector('.trellis-garden-sources input');
    const filter = query => {
        search().value = query;
        search().dispatchEvent(new w.Event('input', { bubbles: true }));
        return labels(form);
    };
    const key = name => w.document.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
    assert.equal(w.document.activeElement, search());
    assert.deepEqual(filter('  RIVER '), ['Trellis defaults', 'Riverside', 'Cedar / Farm', 'Orchard', 'Willow', 'Green / House', 'Orchard']);
    assert.deepEqual(filter('willow'), ['Trellis defaults', 'Riverside', 'Willow', 'Green / House', 'Orchard']);
    assert.deepEqual(filter('yard'), ['Trellis defaults', 'Independent gardens', 'Home', 'Yard']);
    assert.deepEqual(filter('orchard'), ['Trellis defaults', 'Riverside', 'Cedar / Farm', 'Orchard', 'Willow', 'Orchard']);
    key('ArrowDown');
    assert.equal(trigger.value, '');
    key('Enter');
    assert.equal(JSON.parse(trigger.value).diagramId, 'willow');
    assert.equal(trigger.textContent, 'Willow / Orchard');
    assert.equal(w.document.activeElement, trigger);
    trigger.click();
    assert.deepEqual(filter('none here'), ['Trellis defaults']);
    assert.match(form.panel.textContent, /No matching gardens/);
    assert.deepEqual(filter('independent'), ['Trellis defaults']);
    assert.deepEqual(filter(''), all);
    assert.equal(reads, 2);
    key('ArrowUp');
    key('Escape');
    assert.equal(JSON.parse(trigger.value).diagramId, 'willow');
    assert.equal(trigger.getAttribute('aria-expanded'), 'false');
    trigger.click();
    form.panel.querySelector('.trellis-garden-sources [role=option]').click();
    assert.equal(trigger.value, '');
    form.button('Cancel').click();
});

test('Start from keeps eligible options when the community lookup fails', async t => {
    const h = await gardenCreationFixture(t);
    h.w.trellisGardenCommunities = { list: async () => { throw Error('Unavailable'); } };
    const form = h.open();
    await until(() => !form.template.disabled);
    form.template.click();
    const menu = form.panel.querySelector('.trellis-garden-sources');
    assert.equal(menu.querySelector('.trellis-source-community').textContent, 'Community information unavailable');
    assert.equal(menu.querySelector('.trellis-source-project').textContent, 'Current project');
    assert.deepEqual([...menu.querySelectorAll('[role=option]')].map(node => node.textContent), ['Trellis defaults', 'original']);
    form.button('Cancel').click();
});

test('additional garden drafts keep project location, selection and units untouched through Back, Cancel and late completion', async t => {
    const h = await gardenCreationFixture(t), {w, graph, source} = h;
    const before = h.xml(), units = w.TrellisPreferences.units(h.ui);
    h.open().button('Cancel').click();
    const form = h.open();
    form.name.value = 'Greenhouse';
    form.next.click();
    assert.equal(form.panel.dataset.settingsTab, 'layout', form.panel.querySelector('.trellis-settings-error').textContent);
    form.units.value = units === 'metric' ? 'imperial' : 'metric';
    form.units.dispatchEvent(new w.Event('change'));
    form.back.click();
    assert.equal(form.name.value, 'Greenhouse');
    form.next.click();
    assert.notEqual(form.units.value, units);
    form.button('Cancel').click();
    let release, calls = 0;
    h.api.prepareGarden = () => { calls++; return new Promise(resolve => { release = resolve; }); };
    const pending = h.open();
    pending.next.click();
    pending.finish.click();
    pending.finish.click();
    assert.equal(calls, 1);
    pending.panel.dispatchEvent(new w.KeyboardEvent('keydown', {key:'Escape', bubbles:true}));
    release();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(h.xml(), before);
    assert.equal(graph.getSelectionCell(), source);
    assert.equal(w.TrellisPreferences.units(h.ui), units);
    assert.equal(h.undoManager.history.length, 0);
});

// Drive the real draft editor without a native dialog. The Electron test covers
// the actual map, native focus, gestures and viewport.
function drivePlacement(h,change) {
    const {graph,w} = h;
    graph.__trellisGeographic = {async pickLocation(request) {
        const host=w.document.createElement('div'), form=w.document.createElement('div');
        const map={jumpTo(){},getBearing:()=>0,getZoom:()=>18,project:()=>({x:50,y:50}),getCenter:()=>({lng:0,lat:0})};
        const draft=request.mount(form,{host,map});
        try {
            const result=await change(draft,form,request);
            if (result===false) return null;
            request.check();
            draft.validate();
            return draft.snapshot();
        } finally { draft.dispose(); }
    }};
}

function setPoint(w,form,lat,lng,bearing) {
    form.querySelector('[aria-label=Latitude]').value=String(lat);
    form.querySelector('[aria-label=Longitude]').value=String(lng);
    const angle=form.querySelector('[aria-label="Bearing °"]');
    angle.value=String(bearing);
    angle.dispatchEvent(new w.Event('change'));
}

test('additional garden confirms an Explore draft only on Create, cancels subsequent moves and reuses weather', async t => {
    const h=await gardenCreationFixture(t), {w,graph,L}=h, key=w.TrellisSpatial.key;
    const before=h.xml(), city=L.read(h.ui).city;
    let calls=0;
    w.trellisCityData={climate:async({lat,lng})=>{
        calls++;
        return {city:{...city,latitude:lat,longitude:lng},monthly:[],provenance:{source:'nasa-power'}};
    }};
    const form=h.open(), launch=form.button('Edit in Explore');
    form.name.value='West orchard';
    assert.equal(form.panel.querySelector('.trellis-location-map'),null);
    assert.equal(form.panel.querySelector('.trellis-location-manual').open,false);
    assert.equal(form.panel.querySelector('.trellis-climate-data').hidden,true);
    drivePlacement(h,async(draft,fields)=>{
        setPoint(w,fields,41.003,-73.002,30);
        await new Promise(resolve=>setImmediate(resolve));
    });
    launch.click();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(form.panel.querySelector('[aria-label=Latitude]').value,'41.003');
    assert.equal(form.panel.querySelector('.trellis-climate-data').hidden,false);
    drivePlacement(h,(draft,fields)=>{
        setPoint(w,fields,41.004,-73.002,71);
        return false;
    });
    launch.click();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(form.panel.querySelector('[aria-label=Latitude]').value,'41.003');
    form.next.click(); form.back.click();
    assert.equal(form.name.value,'West orchard');
    assert.equal(h.xml(),before);
    assert.equal(calls,1);
    form.next.click(); form.finish.click();
    await new Promise(resolve=>setImmediate(resolve));
    const garden=graph.getSelectionCell();
    assert.deepEqual(JSON.parse(garden.getAttribute(key)),{v:1,lat:41.003,lng:-73.002,bearing:30});
    assert.equal(L.gardenRecord(garden).local,true);
    assert.equal(L.gardenRecord(garden).useProject,false);
    h.undoManager.undo();
    assert.equal(h.xml(),before);
});

test('Garden Settings saves the Explore pin with the pending name, survives reopening and hides editing for viewers', async t=>{
    const h=await gardenCreationFixture(t), {graph,w,file,L,source}=h;
    const key=w.TrellisSpatial.key, city=L.read(h.ui).city;
    const before=h.xml();
    drivePlacement(h,(draft,fields)=>setPoint(w,fields,city.latitude+.0001,city.longitude,28));
    await graph.__trellisSettings.open({garden:source,tab:'garden'});
    const panel=h.dialogs.at(-1).panel;
    const garden=panel.querySelector('[aria-label="Garden address"]').closest('.trellis-location');
    const name=panel.querySelector('[data-trellis-quickstart=settings-name]');
    name.value='East garden';
    const pick=garden.querySelector('.trellis-location-actions button');
    assert.equal(pick.textContent,'Place in Explore');
    pick.click();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(pick.textContent,'Edit in Explore');
    assert.equal(h.xml(),before);
    assert.equal(name.value,'East garden');
    panel.querySelector('[data-trellis-quickstart=settings-save]').click();
    await until(()=>!panel.isConnected,()=>panel.querySelector('.trellis-settings-error').textContent);
    const doc=w.mxUtils.parseXml(file.data), restored=new w.mxGraphModel();
    new w.mxCodec(doc).decode(doc.documentElement,restored);
    const reopened=restored.getCell(source.id);
    assert.equal(reopened.getAttribute('garden_name'),'East garden');
    assert.deepEqual(JSON.parse(reopened.getAttribute(key)),{v:1,lat:city.latitude+.0001,lng:city.longitude,bearing:28});
    assert.equal(L.gardenRecord(reopened).useProject,false);
    assert.equal(L.address(h.ui),null);
    file.isEditable=()=>false;
    await graph.__trellisSettings.open({garden:source,tab:'garden'});
    const view=h.dialogs.at(-1).panel.querySelector('[aria-label="Garden address"]').closest('.trellis-location');
    assert.equal(view.querySelector('.trellis-location-actions'),null);
    assert.equal(view.querySelector('.trellis-location-manual').hidden,true);
    assert.ok(view.textContent.includes((city.latitude+.0001).toFixed(6)));
});

test('Explore rejects lost permissions and resets a custom draft without changing the project', async t=>{
    const h=await gardenCreationFixture(t), {w,file,L}=h;
    const before=h.xml(), city=L.read(h.ui).city, form=h.open();
    const launch=form.button('Edit in Explore');
    drivePlacement(h,(draft,fields)=>{
        setPoint(w,fields,city.latitude+.0001,city.longitude,13);
        file.isEditable=()=>false;
    });
    launch.click();
    await new Promise(resolve=>setImmediate(resolve));
    assert.match(form.panel.querySelector('.trellis-settings-error').textContent,/editable project/);
    assert.equal(form.panel.querySelector('[aria-label=Latitude]').value,String(city.latitude));
    file.isEditable=()=>true;
    drivePlacement(h,(draft,fields)=>setPoint(w,fields,city.latitude+.0001,city.longitude,13));
    launch.click();
    await new Promise(resolve=>setImmediate(resolve));
    const reset=form.button('Reset to project location');
    assert.equal(reset.hidden,false);
    reset.click();
    assert.equal(reset.hidden,true);
    assert.equal(form.panel.querySelector('[aria-label=Latitude]').value,String(city.latitude));
    form.button('Cancel').click();
    assert.equal(h.xml(),before);
});

test('additional garden accepts city-only defaults in two clicks and undoes its complete cluster', async t => {
    const h = await gardenCreationFixture(t), {graph, L, source, model} = h;
    const project = JSON.stringify(L.read(h.ui));
    const form = h.open();
    form.next.click();
    form.finish.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(h.dialogs.length, 0, form.panel.querySelector('.trellis-settings-error').textContent);
    const cell = graph.getSelectionCell();
    assert.notEqual(cell, source);
    assert.equal(graph.isCellCollapsed(cell), false);
    assert.equal(graph.isCellCollapsed(source), true);
    assert.equal(cell.getAttribute('trellis_reference_pending'), '0');
    assert.equal(cell.getAttribute('trellis_owner_user_id'), 'owner');
    assert.ok(L.gardenRecord(cell).approximate && L.gardenRecord(cell).useProject);
    assert.equal(JSON.stringify(L.read(h.ui)), project);
    const ids = [cell.id, ...['trellis_team_module_id','trellis_task_module_id','roadmap_module_id'].map(key => cell.getAttribute(key))];
    assert.equal(new Set(ids).size, 4);
    assert.ok(ids.every(id => model.getCell(id)));
    h.undoManager.undo();
    assert.ok(ids.every(id => !model.getCell(id)));
    assert.equal(model.getCell(source.id), source);
});

test('additional garden uses imperial presets and saves edited personal defaults only on creation', async t => {
    const h = await gardenCreationFixture(t), {w, ui, graph} = h;
    const preferences = w.TrellisPreferences;
    preferences.install(ui).bucket('display',[],{global:true}).patch({units:'imperial'});
    const form = h.open();
    form.next.click();
    const [margin,width,length] = form.panel.querySelectorAll('[data-setup-panel=layout] input[type=number]');
    assert.equal(form.units.value,'imperial');
    assert.deepEqual([width.value,length.value],['4','8']);
    width.value = '5';
    form.panel.querySelector('[data-setup-panel=layout] input[type=checkbox]').click();
    form.units.value = 'metric';
    form.units.dispatchEvent(new w.Event('change'));
    assert.equal(preferences.units(ui),'imperial');
    assert.equal(margin.value,'0.4');
    assert.equal(width.value,'1.524');
    form.back.click();
    form.next.click();
    form.finish.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(h.dialogs.length,0,form.panel.querySelector('.trellis-settings-error').textContent);
    const cell = graph.getSelectionCell();
    assert.equal(preferences.units(ui),'metric');
    assert.equal(preferences.gardenDefaults(ui,cell).default_path_small_enabled,'0');
    assert.equal(preferences.gardenDefaults(ui,cell).default_bed_width_cm,152.4);
    assert.equal(cell.value.hasAttribute('default_bed_width_cm'),false);
});

test('additional garden preserves a placed pin and template across validation, denial, rollback and retry', async t => {
    const h = await gardenCreationFixture(t), {w, L, graph, source, file} = h;
    const key = w.TrellisSpatial.key, anchor = {v:1,lat:41,lng:-73,bearing:37};
    const location = {[key]:JSON.stringify(anchor), [L.GARDEN]:JSON.stringify({useProject:false,local:false,approximate:false})};
    const before = h.xml(), form = h.open({location});
    await new Promise(resolve => setImmediate(resolve));
    form.name.value = 'Greenhouse';
    form.template.click();
    const options = form.panel.querySelectorAll('.trellis-garden-sources [role=option]');
    assert.equal(options.length, 2);
    options[1].click();
    form.next.click();
    const margin = form.panel.querySelector('[data-setup-panel=layout] input[type=number]');
    margin.value = '-1';
    form.finish.click();
    assert.match(form.panel.querySelector('.trellis-settings-error').textContent, /margin/);
    margin.value = '0.6';
    file.isEditable = () => false;
    form.finish.click();
    assert.equal(h.xml(), before);
    file.isEditable = () => true;
    form.next.click();
    const prepare = h.api.prepareGarden;
    h.api.prepareGarden = async source => {
        const draft = await prepare(source);
        return {...draft, apply(cell) { draft.apply(cell); throw Error('Rejected configuration'); }};
    };
    form.finish.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.match(form.panel.querySelector('.trellis-settings-error').textContent, /Rejected configuration/);
    assert.equal(h.xml(), before);
    assert.equal(graph.getSelectionCell(), source);
    h.api.prepareGarden = prepare;
    form.finish.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(h.dialogs.length, 0, form.panel.querySelector('.trellis-settings-error').textContent);
    const cell = graph.getSelectionCell();
    assert.deepEqual(JSON.parse(cell.getAttribute(key)), anchor);
    assert.equal(cell.getAttribute('garden_name'), 'Greenhouse');
    assert.notEqual(cell.id, source.id);
    assert.equal(JSON.parse(cell.getAttribute('trellis_template_source_json')).gardenId, source.id);
    assert.match(cell.style, /module_external_margin=60(;|$)/);
});

function assertExactLocation(panel) {
    const address = panel.querySelector('[aria-label="Project address"]');
    assert.equal(panel.querySelectorAll('.trellis-location').length, 1);
    assert.equal(panel.querySelector('.trellis-location-map,[data-setup-maps],[aria-label="Garden address"]'), null);
    assert.equal(panel.querySelectorAll('.trellis-climate-data').length, 1);
    assert.doesNotMatch(panel.textContent, /Advanced garden location|Existing garden pins stay in place/);
    assert.equal(panel.querySelector('.trellis-location-modes [aria-pressed=true]').textContent, 'Exact location');
    assert.equal(address.closest('[hidden]'), null);
    assert.equal(panel.ownerDocument.activeElement, address);
    return address;
}

test('new community project starts in exact mode and retains its editable city prefill', async t => {
    const h = starterLocationFixture(t);
    const target = h.garden('community-prefill'), prepared = await h.api.initialize(target), city = h.C.project(prepared.store).tables.Cities[0]; // CHANGE
    const setup = { initialCityId: String(city.city_id), isCurrent: () => true, assertCurrent() {}, onSettingsReady() {} }; // CHANGE
    await h.graph.__trellisStarterSettings.open(target, setup, () => {}); // CHANGE
    const panel = h.dialogs.at(-1).panel, picker = panel.querySelector('[data-trellis-quickstart="settings-city"]'); // CHANGE
    assertExactLocation(panel);
    assert.ok(picker.closest('[hidden]'));
    panel.querySelector('[data-setup-next]').click();
    assert.equal(panel.dataset.settingsTab, 'project');
    assert.match(panel.querySelector('[role=alert]').textContent, /Choose an address or enter coordinates/);
    panel.querySelector('.trellis-location-modes button:first-child').click();
    assert.equal(picker.closest('[hidden]'), null);
    assert.equal(picker.value, String(city.city_id)); assert.equal(target.getAttribute('trellis_reference_pending'), '1'); // CHANGE
    picker.value = ''; assert.equal(picker.value, ''); // CHANGE: the prefill does not lock the field or persist a location.
    panel.querySelector('[data-setup-next]').click();
    assert.equal(panel.dataset.settingsTab, 'project');
    assert.match(panel.querySelector('[role=alert]').textContent, /Choose a city/);
});

test('starter wizard falls back to the home city and accepts unchanged layout defaults', async t => {
    const h = starterLocationFixture(t);
    const target = h.garden('home-prefill'), prepared = await h.api.initialize(target);
    const cityId = String(h.C.project(prepared.store).tables.Cities[0].city_id);
    h.w.trellisGardenLibrary = { getReferenceCity: async () => ({city: {cityId}}) };
    await h.graph.__trellisStarterSettings.open(target, {initialCityId: 'missing', isCurrent: () => true, assertCurrent() {}, async finish() {}}, () => {});
    const panel = h.dialogs.at(-1).panel, next = panel.querySelector('[data-setup-next]');
    assertExactLocation(panel);
    panel.querySelector('.trellis-location-modes button:first-child').click();
    next.click();
    assert.equal(panel.dataset.settingsTab, 'garden');
    panel.querySelector('[data-setup-back]').click();
    assert.equal(panel.querySelector('.trellis-location-modes [aria-pressed=true]').textContent, 'City only');
    assert.equal(panel.ownerDocument.activeElement, panel.querySelector('.trellis-city-picker summary'));
    assert.equal(panel.querySelector('[data-trellis-quickstart=settings-city]').value, cityId);
    next.click();
    assert.equal(panel.dataset.settingsTab, 'garden');
    assert.equal(panel.querySelectorAll('[data-setup-panel=garden] input[type=checkbox]:checked').length, 3);
    next.click();
    assert.equal(panel.dataset.settingsTab, 'use');
    assert.equal(target.getAttribute('trellis_reference_pending'), '1');
    panel.querySelector('[data-trellis-quickstart=settings-save]').click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(panel.isConnected, false, panel.querySelector('[role=alert]').textContent);
    const L = h.w.TrellisProjectLocation, city = L.read(h.ui).city;
    assert.equal(L.address(h.ui), null);
    assert.equal(L.gardenRecord(target).approximate, true);
    assert.equal(L.gardenRecord(target).useProject, true);
    assert.deepEqual(JSON.parse(target.getAttribute(h.w.TrellisSpatial.key)), {v:1,lat:city.latitude,lng:city.longitude,bearing:0});
}); // CHANGE

for (const method of ['address', 'coordinates', 'edited coordinates']) test(`standalone setup keeps exact ${method} across Back and saves the pin`, async t => {
    const h = starterLocationFixture(t), target = h.garden('exact-setup');
    const prepared = await h.api.initialize(target), city = h.C.project(prepared.store).tables.Cities[0];
    const weather = [];
    h.w.trellisCityData = {
        address: async ({query}) => ({matches: [{label:query, lat:method === 'edited coordinates' ? 49.124 : 49.123, lng:-122.45, city:'Town', country:'Canada'}]}),
        climate: async ({lat,lng}) => {
            weather.push([lat,lng]);
            return {city:{...city,latitude:lat,longitude:lng,last_spring_frost_doy:null,first_fall_frost_doy:295}, monthly:[], provenance:{source:'nasa-power'}};
        }
    };
    await h.graph.__trellisStarterSettings.open(target, {isCurrent: () => true, assertCurrent() {}, async finish() {}}, () => {});
    const panel = h.dialogs.at(-1).panel, address = assertExactLocation(panel);
    assert.equal(address.value, '');
    assert.equal(panel.querySelector('.trellis-setup-frost').hidden, true);
    assert.equal(panel.querySelector('.trellis-climate-data').open, false);
    assert.deepEqual(weather, []);
    if (method !== 'coordinates') {
        address.value = '42 Cedar';
        address.dispatchEvent(new h.w.Event('input'));
        address.nextElementSibling.click();
        await new Promise(resolve => setImmediate(resolve));
        panel.querySelector('.trellis-location-results button').click();
        await new Promise(resolve => setImmediate(resolve));
    }
    if (method !== 'address') {
        const lat = panel.querySelector('[aria-label=Latitude]'), lng = panel.querySelector('[aria-label=Longitude]');
        lat.closest('details').open = true;
        lat.value = '49.123';
        lng.value = '-122.45';
        lng.dispatchEvent(new h.w.Event('change'));
    }
    await new Promise(resolve => setImmediate(resolve));
    panel.querySelector('[data-setup-next]').click();
    assert.equal(panel.dataset.settingsTab, 'garden', panel.querySelector('[role=alert]').textContent);
    panel.querySelector('[data-setup-back]').click();
    assert.equal(assertExactLocation(panel).value, method === 'address' ? '42 Cedar' : '');
    assert.equal(panel.querySelector('[aria-label=Latitude]').value, '49.123');
    const frost = panel.querySelector('.trellis-setup-frost');
    assert.equal(frost.hidden, false);
    const [spring,fall] = frost.querySelectorAll('dd');
    assert.equal(spring.textContent,'No estimate');
    assert.equal(fall.textContent,new Date(Date.UTC(2001,0,295)).toLocaleDateString(undefined,{timeZone:'UTC',month:'short',day:'numeric'}));
    assert.deepEqual([...frost.querySelectorAll('dt')].map(dt => dt.textContent), ['Last spring frost', 'First fall frost']);
    assert.doesNotMatch(panel.querySelector('.trellis-climate-data').textContent, /Last spring frost|First fall frost/);
    assert.ok(panel.querySelector('.trellis-climate-data table'));
    assert.deepEqual(weather, [[49.1, -122.5]]);
    assert.equal(h.w.TrellisProjectLocation.address(h.ui), null);
    panel.querySelector('[data-setup-next]').click();
    panel.querySelector('[data-setup-next]').click();
    panel.querySelector('[data-trellis-quickstart=settings-save]').click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(panel.isConnected, false, panel.querySelector('[role=alert]').textContent);
    assert.equal(h.w.TrellisProjectLocation.address(h.ui).lat, 49.123);
    assert.equal(h.w.TrellisProjectLocation.address(h.ui).label, method === 'address' ? '42 Cedar' : undefined);
    assert.equal(JSON.parse(target.getAttribute(h.w.TrellisSpatial.key)).lng, -122.45);
    const record = h.w.TrellisProjectLocation.gardenRecord(target);
    assert.equal(record.approximate, false);
    assert.equal(record.useProject, true);
    assert.equal(record.local, false);
    assert.equal(record.climate, null);
    assert.equal(record.address, null);
    assert.equal(weather.length, 1);
});

for (const cityOnly of [false,true]) test('setup keeps the selected location when using fallback weather, city only = '+cityOnly, async t => {
    const h = starterLocationFixture(t), target = h.garden('fallback');
    const prepared = await h.api.initialize(target), city = h.C.project(prepared.store).tables.Cities[0];
    h.w.trellisCityData = {climate: async () => { throw Error('Offline'); }};
    await h.graph.__trellisStarterSettings.open(target, {initialCityId:String(city.city_id), isCurrent:()=>true, assertCurrent(){}, async finish(){}}, () => {});
    const panel = h.dialogs.at(-1).panel, next = panel.querySelector('[data-setup-next]');
    const lat = panel.querySelector('[aria-label=Latitude]'), lng = panel.querySelector('[aria-label=Longitude]');
    lat.value = '35.133';
    lng.value = '-84.444';
    lng.dispatchEvent(new h.w.Event('change'));
    await new Promise(resolve => setImmediate(resolve));
    next.click();
    assert.equal(panel.dataset.settingsTab,'project');
    assert.equal(panel.querySelector('.trellis-setup-frost').hidden,true);
    const fallback = [...panel.querySelectorAll('.trellis-climate-line button')].find(b => b.textContent === 'Use city climate');
    assert.equal(fallback.hidden,false);
    fallback.click();
    assert.equal(panel.querySelector('.trellis-setup-frost').hidden,false);
    if (cityOnly) panel.querySelector('.trellis-location-modes button:first-child').click();
    next.click();
    next.click();
    panel.querySelector('[data-trellis-quickstart=settings-save]').click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(panel.isConnected,false,panel.querySelector('[role=alert]').textContent);
    const L = h.w.TrellisProjectLocation;
    assert.equal(L.read(h.ui).city.city_id,city.city_id);
    assert.equal(L.gardenRecord(target).approximate,cityOnly);
    assert.equal(L.address(h.ui)?.lat,cityOnly ? undefined : 35.133);
    assert.equal(JSON.parse(target.getAttribute(h.w.TrellisSpatial.key)).lat,cityOnly ? city.latitude : 35.133);
});

test('native file opening rejects older gardens on every page before replacing the active document', t => { // CHANGE
    const opened = [], errors = [], h = fixture(t, null, { validateFileData: data => data, fileLoaded(file) { opened.push(file); return true; }, handleError(error) { errors.push(error.message); } }); // CHANGE
    h.ui.editor.extractGraphModel = node => node; // CHANGE
    const oldXml = '<mxGraphModel><root><object garden_module="1"><mxCell id="old"/></object></root></mxGraphModel>'; // CHANGE
    h.w.Editor = { parseDiagramNode: page => page.firstElementChild || h.w.mxUtils.parseXml(page.textContent === 'packed-old' ? oldXml : page.textContent).documentElement }; // CHANGE: exercise the file boundary independently of the existing page decompressor.
    const plain = { getData: () => '<mxGraphModel><root/></mxGraphModel>' }; assert.equal(h.ui.fileLoaded(plain), true); // CHANGE
    assert.equal(h.ui.fileLoaded({ getData: () => oldXml }), false); assert.equal(opened.length, 1); assert.match(h.errors.at(-1).message, /unsupported older format/); // CHANGE
    const multiPage = '<mxfile><diagram id="first"><mxGraphModel><root/></mxGraphModel></diagram><diagram id="second">packed-old</diagram></mxfile>'; // CHANGE
    assert.throws(() => h.ui.validateFileData(multiPage), /unsupported older format/); assert.equal(opened.length, 1); // CHANGE
    const native = h.w.mxUtils.parseXml(oldXml); native.getElementsByTagName('object')[0].setAttribute(h.C.ATTR, JSON.stringify({ version: 2, digest: 'a'.repeat(64) })); // CHANGE
    assert.equal(h.ui.fileLoaded({ getData: () => h.w.mxUtils.getXml(native) }), true); assert.equal(opened.length, 2); // CHANGE
}); // CHANGE

test('older gardens cannot open a SQL view, read raw catalogs or enter the recipe library', async t => { // CHANGE
    const h = fixture(t), old = h.garden('unsupported'); const value = old.value.cloneNode(true); value.removeAttribute('trellis_reference_pending'); h.model.setValue(old, value); // CHANGE
    assert.throws(() => h.api.sqlContext(old), /unsupported older format/); assert.throws(() => h.api.catalog(old, 'task_recipe_library_json'), /unsupported older format/); // CHANGE
    for (const name of ['Garden_Scheduler_Shared_Core.js', 'Garden_Scheduler_Annual_Core.js', 'Garden_Scheduler_Perennial_Core.js', 'Garden_Scheduler_Dialog.js']) h.load('plugins/garden_planner_plugins/' + name); // CHANGE
    await assert.rejects(h.w.USL.scheduler.recipeLibrary.open(h.ui, old), /unsupported older format/); assert.equal(h.dialogs.length, 0); // CHANGE
}); // CHANGE

/** Exercise the actual library and scheduler against accepted native reference snapshots. */ // CHANGE
async function recipeManagementFixture(t) { // CHANGE
    const h = fixture(t, null, {}, true), garden = h.garden('recipe-garden'); await h.initialize(garden); // CHANGE
    for (const name of ['Garden_Scheduler_Shared_Core.js', 'Garden_Scheduler_Annual_Core.js', 'Garden_Scheduler_Perennial_Core.js', 'Garden_Scheduler_Dialog.js', 'Garden_Task_Recipes.js']) h.load('plugins/garden_planner_plugins/' + name); // CHANGE
    const library = h.w.USL.scheduler.recipeLibrary, plants = await library.options(garden), crop = plants.plants.find(plant => plant.label === 'Lettuce') || plants.plants[0], options = await library.options(garden, Number(crop.value)); // CHANGE
    const methodId = options.methods.find(method => method.value === 'direct_sow.field')?.value || options.methods[0].value; // CHANGE
    const recipe = { name: 'Standard schedule', plantId: Number(crop.value), plantName: crop.label, methodIds: [methodId], growthStageKeys: ['mature'], growthStageLabels: ['Mature'], template: await library.defaults(garden, Number(crop.value), methodId) }; // CHANGE
    return { ...h, makeGarden: h.garden, garden, library, recipe }; // CHANGE
} // CHANGE

test('recipe library saves a complete native schedule, rejects stale or invalid writes and preserves existing planting snapshots', async t => { // CHANGE
    const h = await recipeManagementFixture(t), { library, garden } = h, before = h.api.read(garden); // CHANGE
    assert.ok(h.recipe.template.rules.length > 0); const saved = await library.save(garden, h.recipe, 'null'); assert.ok(saved.id); // CHANGE
    assert.notEqual(h.api.read(garden).current, before.current); assert.equal(library.read(garden).length, 1); // CHANGE
    const planting = h.graph.insertVertex(garden, 'recipe-planting', '', 0, 0, 50, 50, ''); h.attrs(planting, { tiler_group: '1', task_template_json: JSON.stringify(saved.template), task_recipe_source_json: JSON.stringify(library.captureSource(garden, saved)) }); // CHANGE
    const snapshot = planting.value.outerHTML, baseline = JSON.stringify(library.read(garden)[0]), edited = { ...saved, name: 'Updated schedule' }; // CHANGE
    await library.save(garden, edited, baseline); assert.equal(planting.value.outerHTML, snapshot); // CHANGE
    await assert.rejects(library.save(garden, { ...edited, name: 'Stale overwrite' }, baseline), /changed while/); // CHANGE
    const latest = library.read(garden)[0]; await assert.rejects(library.save(garden, { ...latest, template: { version: 2, rules: [] } }, JSON.stringify(latest)), /at least one task/); // CHANGE
    h.user.id = 'viewer'; await assert.rejects(library.save(garden, { ...latest, name: 'Forbidden' }, JSON.stringify(latest)), /permission|changed|access/i); // CHANGE
    h.user.id = 'owner'; await library.remove(garden, latest.id, JSON.stringify(latest)); assert.equal(library.read(garden).length, 0); assert.equal(planting.value.outerHTML, snapshot); // CHANGE
}); // CHANGE

test('recipe library native dialog edits through the shared rule form and protects dirty navigation with Discard and Cancel', async t => { // CHANGE
    const h = await recipeManagementFixture(t), saved = await h.library.save(h.garden, h.recipe, 'null'), closed = h.library.open(h.ui, h.garden); // CHANGE
    await until(() => h.dialogs.some(dialog => dialog.panel.classList.contains('trellis-task-recipes'))); const panel = h.dialogs.at(-1).panel; // CHANGE
    const button = label => [...panel.querySelectorAll('button')].find(button => button.textContent === label); // CHANGE
    panel.querySelector('.tr-recipe').click(); await until(() => panel.querySelector('[aria-label="Recipe name"]')); // CHANGE
    button('Edit').click(); await until(() => panel.querySelector('[aria-label="Task instructions"]')); // CHANGE
    const instructions = panel.querySelector('[aria-label="Task instructions"]'); instructions.value = 'Use the selected fertilizing technique.'; instructions.dispatchEvent(new h.w.Event('input', { bubbles: true })); // CHANGE
    button('Save recipe').click(); await until(() => /Recipe saved\./.test(panel.textContent)); // CHANGE
    assert.equal(h.library.read(h.garden)[0].template.rules[0].instructions, 'Use the selected fertilizing technique.'); // CHANGE
    const name = panel.querySelector('[aria-label="Recipe name"]'); name.value = 'Unsaved name'; name.dispatchEvent(new h.w.Event('input', { bubbles: true })); button('import recipes').click(); // CHANGE
    await until(() => panel.querySelector('[role=alertdialog]')); const prompt = panel.querySelector('[role=alertdialog]'); // CHANGE
    [...prompt.querySelectorAll('button')].find(button => button.textContent === 'Cancel').click(); await tick(); assert.equal(panel.querySelector('[aria-label="Recipe name"]').value, 'Unsaved name'); // CHANGE
    button('import recipes').click(); await until(() => !prompt.hidden); [...prompt.querySelectorAll('button')].find(button => button.textContent === 'Discard changes').click(); await until(() => button('import recipes').getAttribute('aria-selected') === 'true'); // CHANGE
    assert.equal(h.library.read(h.garden)[0].name, saved.name); button('Close').click(); await closed; assert.equal(panel.isConnected, false); // CHANGE
}); // CHANGE

test('recipe library copies shared native recipes as independent definitions and retains the source unchanged', async t => { // CHANGE
    const h = await recipeManagementFixture(t), destination = h.makeGarden('recipe-destination'); await h.initialize(destination); const sourceRecipe = await h.library.save(h.garden, h.recipe, 'null'); // CHANGE
    const before = h.api.read(h.garden).current, plan = h.library.copyPlan(h.garden, destination, sourceRecipe.id); assert.ok(plan.dependencies.every(dependency => dependency.shared)); // CHANGE
    const copied = await h.library.copy(h.garden, destination, plan, {}, 'Copied schedule'); assert.notEqual(copied.id, sourceRecipe.id); assert.equal(h.library.read(destination).length, 1); assert.equal(h.api.read(h.garden).current, before); // CHANGE
    const nextPlan = h.library.copyPlan(h.garden, destination, sourceRecipe.id), targetBefore = h.api.read(destination).current; h.user.id = 'viewer'; // CHANGE
    await assert.rejects(h.library.copy(h.garden, destination, nextPlan, {}, 'Forbidden copy'), /permission|access|changed/i); assert.equal(h.api.read(destination).current, targetBefore); // CHANGE
}); // CHANGE

test('recipe library creates from crop defaults and duplication retains the schedule when adapting to another crop', async t => { // CHANGE
    const h = await recipeManagementFixture(t), closed = h.library.open(h.ui, h.garden); await until(() => h.dialogs.some(dialog => dialog.panel.classList.contains('trellis-task-recipes'))); // CHANGE
    const panel = h.dialogs.at(-1).panel, button = label => [...panel.querySelectorAll('button')].find(button => button.textContent === label); button('+ New recipe').click(); // CHANGE
    await until(() => panel.querySelector('[aria-label=Crop]')?.options.length > 1); const crop = panel.querySelector('[aria-label=Crop]'); crop.value = String(h.recipe.plantId); crop.dispatchEvent(new h.w.Event('change', { bubbles: true })); // CHANGE
    await until(() => panel.querySelectorAll('[aria-label^="Planting methods:"]').length); const method = [...panel.querySelectorAll('[aria-label^="Planting methods:"]')].find(input => input.value === h.recipe.methodIds[0]); method.click(); // CHANGE
    await until(() => panel.querySelectorAll('.tr-rule').length === h.recipe.template.rules.length); const name = panel.querySelector('[aria-label="Recipe name"]'); name.value = 'Created in library'; name.dispatchEvent(new h.w.Event('input', { bubbles: true })); button('Save recipe').click(); // CHANGE
    await until(() => /Recipe saved\./.test(panel.textContent)); assert.equal(h.library.read(h.garden).length, 1); assert.equal(panel.querySelector('[aria-label=Crop]').disabled, true); // CHANGE
    button('Duplicate').click(); await until(() => panel.querySelector('[aria-label=Crop]')?.disabled === false); const duplicateCrop = panel.querySelector('[aria-label=Crop]'), count = panel.querySelectorAll('.tr-rule').length, nextCropId = [...duplicateCrop.options].find(option => option.value && Number(option.value) !== h.recipe.plantId).value; duplicateCrop.value = nextCropId; duplicateCrop.dispatchEvent(new h.w.Event('change', { bubbles: true })); // CHANGE
    await until(() => panel.querySelector('[aria-label=Crop]')?.value === nextCropId); assert.equal(panel.querySelectorAll('.tr-rule').length, count); // CHANGE: the detached select is restored while the guarded transition runs, so observe the new control against the requested value.
    button('Close').click(); await until(() => panel.querySelector('[role=alertdialog]')); [...panel.querySelector('[role=alertdialog]').querySelectorAll('button')].find(button => button.textContent === 'Discard changes').click(); await closed; // CHANGE
}); // CHANGE

test('recipe library imports missing native crop compatibility with explicit destination mappings', async t => { // CHANGE
    const h = await recipeManagementFixture(t), destination = h.makeGarden('independent-destination'), sourceStore = h.api.read(h.garden); // CHANGE
    let independent = h.C.capture(h.C.project(sourceStore)); independent = h.C.putCatalogBatch(independent, Object.fromEntries(h.C.CATALOGS.map(kind => [kind, h.C.catalog(sourceStore, kind)]))); // CHANGE
    const prepared = await h.api.initialize(destination, { references: independent, source: {}, settings: {} }), city = h.C.project(prepared.store).tables.Cities.find(city => city.timezone); prepared.finalize(city.city_id); prepared.apply(); // CHANGE
    async function acceptCatalogs(garden, payloads) { const base = h.api.read(garden), candidate = h.C.putCatalogBatch(base, payloads), request = h.api.submit(garden, garden, base, candidate); h.api.commit(await h.api.preview(garden, request.id, request.changes.filter(item => !item.dependency).map(item => item.entityId))); } // CHANGE
    const types = { version: 1, items: [{ id: 'feeding', name: 'Feeding' }] }, can = { id: 'can', name: 'Watering can', relevantTaskTypes: ['feeding'] }; // CHANGE
    await acceptCatalogs(h.garden, { task_type_registry_json: types, equipment_inventory_json: { version: 1, items: [can, { id: 'spreader', name: 'Spreader', relevantTaskTypes: ['feeding'] }] } }); // CHANGE
    await acceptCatalogs(destination, { task_type_registry_json: types, equipment_inventory_json: { version: 1, items: [can] } }); // CHANGE
    h.attrs(destination, { equipment_inventory_json: JSON.stringify({ version: 1, items: [{ ...can, status: 'owned', purchaseCost: 17, notes: 'Destination notes' }] }) }); // CHANGE
    h.attrs(h.garden, { equipment_inventory_json: JSON.stringify({ version: 1, items: [{ ...can, status: 'owned', purchaseCost: 99 }, { id: 'spreader', status: 'owned', purchaseCost: 123, notes: 'Source notes' }] }) }); // CHANGE
    h.recipe.template.rules[0].taskTypeId = 'feeding'; h.recipe.template.rules[0].equipmentIds = ['can', 'spreader']; // CHANGE
    const saved = await h.library.save(h.garden, h.recipe, 'null'), plan = h.library.copyPlan(h.garden, destination, saved.id); // CHANGE
    const mappings = Object.fromEntries(plan.dependencies.filter(row => !['table:Plants', 'table:PlantAllowedMethodCategories'].includes(row.kind)).map(row => [row.entityId, row.choices.find(choice => choice.label === row.label)?.value]).filter(([, value]) => value)); // CHANGE
    const state = () => ({ references: destination.getAttribute(h.C.ATTR), proposals: destination.getAttribute(h.C.PROPOSALS), catalogs: Object.fromEntries(h.C.CATALOGS.map(kind => [kind, destination.getAttribute(kind)])) }), original = state(); // CHANGE
    const before = h.api.read(destination).current, copied = await h.library.copy(h.garden, destination, plan, mappings, 'Imported crop schedule'); // CHANGE
    assert.notEqual(copied.plantId, saved.plantId); assert.notEqual(h.api.read(destination).current, before); assert.ok((await h.library.options(destination, copied.plantId)).methods.some(method => method.value === copied.methodIds[0])); // CHANGE
    const inventory = h.api.catalog(destination, 'equipment_inventory_json').items; assert.equal(inventory.find(item => item.id === 'can').purchaseCost, 17); assert.equal(inventory.find(item => item.id === 'can').notes, 'Destination notes'); assert.equal(inventory.find(item => item.id === 'spreader').status, 'wishlist'); assert.equal(inventory.find(item => item.id === 'spreader').purchaseCost, undefined); // CHANGE
    assert.doesNotThrow(() => h.C.validateTransition(original, state(), { actor: 'owner', owner: true, editor: true, defaults: { create: true, replace: true }, gardenId: destination.id })); // CHANGE
}); // CHANGE

test('recipe library browses another page without switching pages and captures an independent applied baseline', async t => { // CHANGE
    const h = await recipeManagementFixture(t), saved = await h.library.save(h.garden, h.recipe, 'null'), sourcePage = { getId: () => 'current', root: h.model.getRoot() }, otherPage = { getId: () => 'other', getName: () => 'Other page', root: new h.w.mxGraphModel().getRoot() }; // CHANGE
    h.ui.currentPage = sourcePage; h.ui.pages = [sourcePage, otherPage]; const other = new h.w.mxCell(); other.id = 'off-page-recipes'; h.attrs(other, { garden_module: '1', garden_name: 'Other garden', trellis_owner_user_id: 'owner', [h.C.ATTR]: h.garden.getAttribute(h.C.ATTR) }); otherPage.root.children[0].insert(other); // CHANGE
    const source = h.library.sources(h.garden).find(source => source.garden === other); assert.equal(source.pageId, 'other'); assert.match(source.name, /Other page/); assert.equal(h.library.read(other)[0].id, saved.id); assert.equal(h.ui.currentPage, sourcePage); // CHANGE
    const origin = h.library.captureSource(other, saved); assert.equal(origin.pageId, 'other'); assert.equal(origin.recipeId, saved.id); origin.template.rules[0].title = 'Local edit'; assert.notEqual(h.library.read(other)[0].template.rules[0].title, 'Local edit'); // CHANGE
}); // CHANGE
async function until(predicate, describe = () => '') { for (let attempt = 0; attempt < 400; attempt++) { if (predicate()) return; await tick(); } throw new Error('Timed out waiting for the reference UI. ' + describe()); } // CHANGE
/** Select a retained task row and wait for the current editor before editing or deleting its rule. */ // CHANGE
async function openAllocationTask(h) { // CHANGE
    h.button('Tasks').click(); // CHANGE
    await until(() => h.panel.querySelector('[data-scheduler-task-rule-index] .usl-task-rule')); // CHANGE
    h.panel.querySelector('[data-scheduler-task-rule-index] .usl-task-rule').click(); // CHANGE
    await until(() => h.panel.querySelector('[aria-label="Task instructions"]')); // CHANGE
} // CHANGE
function changed(C, store, patch) { const [entity] = Object.entries(store.bindings).find(([, value]) => value.table === 'Plants'), revision = store.revisions[store.manifests[store.current].heads[entity]]; return C.publish(store, [C.revision(entity, revision.kind, { ...revision.data, ...patch }, false, { source: 'manual-test' })]); }

/** Open actual allocation setup with deterministic accepted data and native mxGraph ancestry. */ // CHANGE
async function allocationSetupFixture(t, { variety = false, missingMethod = false, missingGrowth = false, revalidateDraft, editDefaults = false, beforeOpen } = {}) { // CHANGE
    const h = fixture(t, null, {}, true), garden = h.garden('allocation-setup'); await h.initialize(garden); // CHANGE
    const original = h.api.read(garden), snapshot = h.C.project(original), plant = snapshot.tables.Plants[0]; // CHANGE
    const plantId = plant.plant_id; // CHANGE: first-time setup also supports a previously removed stage set.
    Object.assign(plant, { annual: 1, biennial: 0, perennial: 0, lifespan_years: 1, days_maturity: 30, gdd_to_maturity: 475.85, days_germ: 5, days_transplant: 0, harvest_window_days: 7, default_planting_method: 'direct_sow.field', default_planting_method_category: 'direct_sow', tbase_c: 5, tmin_c: 0, topt_low_c: 15, topt_high_c: 25, tmax_c: 40, yield_per_plant_kg: 1, spacing_cm: 30 }); // CHANGE: supply a valid thermal maturity budget in the native test fixture.
    if (missingMethod) plant.default_planting_method = null; // CHANGE
    snapshot.tables.PlantTaskTemplates = snapshot.tables.PlantTaskTemplates.filter(row => row.plant_id !== plantId); // CHANGE
    if (missingGrowth) snapshot.tables.PlantGrowthStages = snapshot.tables.PlantGrowthStages.filter(row => row.plant_id !== plantId); // CHANGE
    if (!snapshot.tables.PlantAllowedMethodCategories.some(row => row.plant_id === plantId && row.method_category_id === 'direct_sow')) snapshot.tables.PlantAllowedMethodCategories.push({ plant_id: plantId, method_category_id: 'direct_sow' }); // CHANGE
    const city = snapshot.tables.Cities.find(row => String(row.city_id) === garden.getAttribute('city_id')); city.last_spring_frost_doy = 1; // CHANGE
    for (let month = 1; month <= 12; month++) { city['avg_monthly_high_c' + month] = 22; city['avg_monthly_low_c' + month] = 18; } // CHANGE
    const selectedVariety = variety ? snapshot.tables.PlantVarieties.find(row => row.plant_id === plantId) : null; // CHANGE
    if (variety) assert.ok(selectedVariety, 'seed plant must have a variety'); // CHANGE
    if (selectedVariety) { selectedVariety.overrides_json = JSON.stringify({ spacing_cm: 17, notes: 'keep variety override' }); snapshot.tables.VarietyTaskTemplates = snapshot.tables.VarietyTaskTemplates.filter(row => row.variety_id !== selectedVariety.variety_id); } // CHANGE
    const configured = h.C.capture(snapshot, original), proposal = h.api.submit(garden, garden, original, configured); h.api.commit(await h.api.preview(garden, proposal.id, proposal.changes.filter(item => !item.dependency).map(item => item.entityId))); // CHANGE
    for (const name of ['Garden_Scheduler_Shared_Core.js', 'Garden_Scheduler_Annual_Core.js', 'Garden_Scheduler_Perennial_Core.js', 'Garden_Scheduler_Dialog.js']) h.load('plugins/garden_planner_plugins/' + name); // CHANGE
    await beforeOpen?.({ ...h, garden, plantId, plant, selectedVariety }); // CHANGE: reusable catalogs and page identities must exist before the editor captures its immutable reference version.
    const scheduler = h.w.USL.scheduler.forGarden(garden), resolution = await scheduler.resolvePlantForPlanCrop({ plantId, varietyId: selectedVariety?.variety_id, growthStageKey: 'mature' }); assert.ok(resolution.ok, resolution.reason); // CHANGE
    const bed = h.graph.insertVertex(garden, 'allocation-bed', '', 30, 30, 300, 120, ''); h.attrs(bed, { garden_bed: '1', label: 'Bed 1' }); // CHANGE
    const draft = { moduleCell: garden, bed, city, allocationYear: 2030, crop: { id: 'crop', plantId: String(plantId), varietyId: selectedVariety ? String(selectedVariety.variety_id) : '', label: plant.plant_name, method: 'direct_sow.field', growthStageKey: 'mature', referenceManifestId: h.api.read(garden).current }, plantResolution: resolution, actionStartISO: '2030-04-01', targetDemandStartISO: '2030-05-01', targetDemandEndISO: '2030-05-08' }; // CHANGE
    draft.lifecycle = await scheduler.proposeLifecycle({ plant: resolution.plant, city, primaryDateISO: draft.actionStartISO, methodId: 'direct_sow.field', methodCategoryId: 'direct_sow', seasonStartYear: 2030 }); assert.ok(draft.lifecycle.ok, draft.lifecycle.reason); // CHANGE
    const status = await scheduler.resolveAllocationDefaultStatus(draft); assert.equal(status.missing.includes('tasks'), false); // CHANGE
    const pending = scheduler.openAllocationScheduleDialog(h.ui, draft, { previewOnly: true, defaultStatus: status, requiredDefaults: status.missing, focusMissingDefault: 'tasks', revalidateDraft, editDefaults }); // CHANGE
    await until(() => h.dialogs.some(dialog => dialog.panel.classList.contains('usl-scheduler-dialog'))); // CHANGE
    const panel = h.dialogs.at(-1).panel, button = label => [...panel.querySelectorAll('button')].find(button => button.textContent === label); // CHANGE
    if (editDefaults) await until(() => panel.getAttribute('data-allocation-defaults-ready') === '1'); // CHANGE
    return { ...h, garden, scheduler, draft, pending, panel, button, plantId, selectedVariety }; // CHANGE
} // CHANGE

for (const variety of [false, true]) test(`explicit defaults editor saves edited ${variety ? 'variety' : 'plant'} timing in a new reference version without creating`, async t => { // CHANGE
    const h = await allocationSetupFixture(t, { variety, editDefaults: true }), before = h.api.read(h.garden), beforeCells = Object.keys(h.model.cells).sort(), decisions = h.api.messages(h.garden).decisions.length; // CHANGE
    await h.api.putDraft(h.garden, before, changed(h.C, before, { spacing_cm: 123 })); // CHANGE
    const harvest = [...h.panel.querySelectorAll('input')].find(input => input.closest('.usl-scheduler-row')?.textContent.includes('Harvest window')), save = h.button('Save plant defaults'); // CHANGE
    assert.equal(save.disabled, true); harvest.value = '14'; harvest.dispatchEvent(new h.w.Event('input', { bubbles: true })); await until(() => !save.disabled); save.click(); // CHANGE
    await until(() => !h.panel.isConnected || /Scheduling error/.test(h.panel.textContent)); assert.equal(h.panel.isConnected, false, h.panel.textContent); // CHANGE
    const result = await h.pending, current = h.api.read(h.garden), tables = h.C.project(current).tables; // CHANGE
    assert.equal(result.defaultsSaved, true); assert.equal(result.action, 'preview'); assert.notEqual(current.current, before.current); assert.equal(result.draft.crop.referenceManifestId, current.current); // CHANGE
    assert.equal(h.api.messages(h.garden).decisions.length, decisions + 1); assert.deepEqual(Object.keys(h.model.cells).sort(), beforeCells); // CHANGE
    assert.equal(tables.VarietyTaskTemplates.filter(row => row.variety_id === h.selectedVariety?.variety_id).length, 0); // CHANGE
    assert.equal(tables.PlantTaskTemplates.filter(row => row.plant_id === h.plantId).length, 0); // CHANGE
    if (variety) { // CHANGE
        const overrides = JSON.parse(tables.PlantVarieties.find(row => row.variety_id === h.selectedVariety.variety_id).overrides_json); // CHANGE
        assert.deepEqual(overrides, { spacing_cm: 17, notes: 'keep variety override', harvest_window_days: 14 }); assert.equal(tables.Plants.find(row => row.plant_id === h.plantId).harvest_window_days, 7); // CHANGE
    } else assert.equal(tables.Plants.find(row => row.plant_id === h.plantId).harvest_window_days, 14); // CHANGE
    assert.equal(h.C.project(h.api.getDraft(h.garden).candidate).tables.Plants.find(row => row.plant_id === h.plantId).spacing_cm, 123); // CHANGE
    assert.equal(JSON.stringify(h.draft.crop.referenceManifestId), JSON.stringify(before.current)); assert.equal(result.draft.commitAllocationDefaults, undefined); // CHANGE
}); // CHANGE

/** Optional recipe metadata is local until the scheduler's explicit save command. */ // CHANGE
function draftNewRecipe(h, value) { // CHANGE
    const check = h.panel.querySelector('[aria-label="Save these tasks as a new recipe"]'); check.checked = true; check.dispatchEvent(new h.w.Event('change', { bubbles: true })); // CHANGE
    const name = h.panel.querySelector('[aria-label="Recipe name"]'); name.value = value; name.dispatchEvent(new h.w.Event('input', { bubbles: true })); return name; // CHANGE
} // CHANGE

/** Confirm replacement when the allocation's retained task snapshot differs from the selected source. */ // CHANGE
async function selectStartingRecipe(h, name) { // CHANGE
    const picker = h.panel.querySelector('[aria-label="Starting recipe"]'); if (picker.getAttribute('aria-expanded') !== 'true') picker.click(); // CHANGE
    const choices = () => [...h.panel.querySelectorAll('input[name="trellis-task-recipe"]')]; await until(() => choices().some(input => input.closest('label').textContent.includes(name))); // CHANGE
    const radio = choices().find(input => input.closest('label').textContent.includes(name)); radio.checked = true; radio.dispatchEvent(new h.w.Event('change')); // CHANGE
    const prompt = h.panel.querySelector('[aria-label="Replace planting tasks"]'); await until(() => !prompt.hidden || h.panel.querySelector('.usl-recipe-label').textContent.includes(name)); // CHANGE
    if (!prompt.hidden) [...prompt.querySelectorAll('button')].find(button => button.textContent === 'Discard changes').click(); await until(() => !radio.isConnected && h.panel.querySelector('.usl-recipe-label').textContent.includes(name) && !h.panel.querySelector('[aria-label="Import recipes…"]').disabled); // CHANGE: the label changes before the asynchronous task refresh releases source actions.
} // CHANGE

test('optional new recipes save with plant defaults and never write legacy variety templates', async t => { // CHANGE
    const h = await allocationSetupFixture(t, { variety: true, editDefaults: true }), before = h.C.project(h.api.read(h.garden)).tables, cells = Object.keys(h.model.cells).sort(), library = h.w.USL.scheduler.recipeLibrary; // CHANGE
    h.w.confirm = () => true; await openAllocationTask(h); h.button('Delete').click(); assert.equal(h.button('Save plant defaults').disabled, true); // CHANGE
    draftNewRecipe(h, 'Variety care'); assert.equal(library.read(h.garden).some(recipe => recipe.name === 'Variety care'), false); // CHANGE
    await until(() => !h.button('Save plant defaults').disabled); h.button('Save plant defaults').click(); await until(() => !h.panel.isConnected); assert.equal((await h.pending).action, 'preview'); // CHANGE
    const saved = library.read(h.garden).find(recipe => recipe.name === 'Variety care'); assert.ok(saved); assert.equal(saved.template.rules.length, h.draft.lifecycle.taskTemplate.rules.length - 1); // CHANGE
    assert.equal(library.listDefaultAssignments(h.garden).length, 0); const after = h.C.project(h.api.read(h.garden)).tables; // CHANGE
    assert.deepEqual(after.VarietyTaskTemplates, before.VarietyTaskTemplates); assert.deepEqual(after.PlantVarieties, before.PlantVarieties); assert.deepEqual(Object.keys(h.model.cells).sort(), cells); // CHANGE
}); // CHANGE

test('explicit defaults return a saved result with a failed refreshed fit and no planting creation', async t => { // CHANGE
    let failFit = false; // CHANGE
    const h = await allocationSetupFixture(t, { editDefaults: true, revalidateDraft: async draft => ({ ...draft, ok: !failFit, reason: failFit ? 'Saved defaults no longer fit this bed' : '' }) }), decisions = h.api.messages(h.garden).decisions.length, cells = Object.keys(h.model.cells).sort(); // CHANGE
    const harvest = [...h.panel.querySelectorAll('input')].find(input => input.closest('.usl-scheduler-row')?.textContent.includes('Harvest window')); // CHANGE
    harvest.value = '14'; harvest.dispatchEvent(new h.w.Event('input', { bubbles: true })); await until(() => !h.button('Save plant defaults').disabled); // CHANGE
    failFit = true; h.button('Save plant defaults').click(); await until(() => !h.panel.isConnected || /Scheduling error/.test(h.panel.textContent)); assert.equal(h.panel.isConnected, false, h.panel.textContent); // CHANGE
    const result = await h.pending; assert.equal(result.defaultsSaved, true); assert.equal(result.draft.ok, false); assert.match(result.draft.reason, /no longer fit/); // CHANGE
    assert.equal(h.api.messages(h.garden).decisions.length, decisions + 1); assert.equal(h.C.project(h.api.read(h.garden)).tables.Plants.find(row => row.plant_id === h.plantId).harvest_window_days, 14); // CHANGE
    assert.deepEqual(Object.keys(h.model.cells).sort(), cells); // CHANGE
}); // CHANGE

for (const variety of [false, true]) test(`allocation accepts scoped ${variety ? 'variety' : 'plant'} defaults while recipe creation stays deferred and unrelated drafts survive`, async t => { // CHANGE
    let failFit = !variety; // CHANGE
    const h = await allocationSetupFixture(t, { variety, missingMethod: true, missingGrowth: true, revalidateDraft: async draft => ({ ...draft, ok: !failFit, reason: failFit ? 'Injected saved-default bed-fit failure' : '' }) }), oldPin = h.draft.crop.referenceManifestId, savedCrop = JSON.stringify(h.draft.crop); // CHANGE
    const baseline = h.api.read(h.garden); await h.api.putDraft(h.garden, baseline, changed(h.C, baseline, { spacing_cm: 123 })); // CHANGE
    h.button('Tasks').click(); const timeline = [...h.panel.querySelectorAll('[data-trellis-surface="section"]')].find(section => section.textContent.includes('Task timeline')); await until(() => timeline.textContent.includes('task occurrences shown')); // CHANGE: mount the current Tasks view before observing its retained preview.
    await openAllocationTask(h); assert.doesNotMatch(h.panel.textContent, /Unable to open task editor/); // CHANGE
    const editor = h.panel.querySelector('.usl-task-editor'); [...editor.querySelectorAll('button')].find(button => button.textContent === 'Cancel').click(); // CHANGE
    await openAllocationTask(h); h.w.confirm = () => true; h.button('Delete').click(); const recipeName = "Benny's kale"; draftNewRecipe(h, recipeName); // CHANGE: optional recipes are captured with the explicit defaults command.
    const forGarden = h.w.USL.scheduler.forGarden; // CHANGE
    const priorDecisions = h.api.messages(h.garden).decisions.length; // CHANGE
    h.w.TrellisEditContext.install(h.ui); // CHANGE
    h.load('js/trellis-editing-holds.js'); // CHANGE
    const editors = h.w.TrellisEditingHolds.create(h.ui, { isCollaborative: () => false, status() {}, release: async () => {} }); // CHANGE
    t.after(() => editors.reset()); // CHANGE
    const pageId = h.ui.currentPage?.getId?.() || ''; // CHANGE
    const bedKey = JSON.stringify([pageId, h.draft.bed.id]); // CHANGE
    const bedForm = h.w.document.createElement('section'); // CHANGE
    const bedName = h.w.document.createElement('input'); // CHANGE
    bedName.value = 'Bed 1'; // CHANGE
    bedForm.append(bedName); // CHANGE
    h.w.document.body.append(bedForm); // CHANGE
    const bedEditor = editors.registerForm({ title: 'Bed conditions', element: bedForm, targets: [bedKey] }); // CHANGE
    bedName.value = 'Unfinished Bed 1 draft'; // CHANGE
    bedName.dispatchEvent(new h.w.Event('input', { bubbles: true })); // CHANGE
    h.graph.__trellisSharing = { automationHolds: () => editors.activeTargets().map(key => ({ key, local: true, active: true })) }; // CHANGE
    assert.ok(bedEditor.dirty()); // CHANGE
    const cellIds = Object.keys(h.model.cells).sort(); // CHANGE
    h.button('Save defaults & preview').click(); // CHANGE
    if (!variety) { // CHANGE
        await until(() => /Injected saved-default bed-fit failure|Save failed:/.test(h.panel.textContent) && !h.button('Save defaults & preview').disabled); // CHANGE
        assert.match(h.panel.textContent, /Defaults saved, but the preview could not be updated/); // CHANGE
        assert.equal((await forGarden(h.garden).resolveAllocationDefaultStatus(h.draft)).complete, true); // CHANGE
        assert.equal(forGarden(h.garden).taskGuide.readRecipes(h.garden).filter(recipe => recipe.name === recipeName).length, 0); // CHANGE: a failed refreshed preview cannot publish an optional recipe before planting creation.
        failFit = false; h.button('Save defaults & preview').click(); // CHANGE
    } // CHANGE
    await until(() => !h.panel.isConnected || h.panel.textContent.includes('Save failed:')); assert.ok(!h.panel.isConnected, h.panel.textContent); // CHANGE
    const result = await h.pending; assert.equal(result.action, 'preview'); assert.notEqual(result.draft.crop.referenceManifestId, oldPin); assert.equal(JSON.stringify(h.draft.crop), savedCrop); // CHANGE
    assert.equal(h.panel.querySelector('[data-allocation-reference-review]'), null); // CHANGE
    assert.equal(h.api.messages(h.garden).decisions.length, priorDecisions + 1); // CHANGE
    assert.equal(h.api.messages(h.garden).decisions.at(-1).kind, 'save-defaults'); // CHANGE
    assert.ok(h.api.messages(h.garden).requests.at(-1).changes.every(item => item.candidate.data.spacing_cm !== 123)); // CHANGE
    const current = h.w.USL.scheduler.forGarden(h.garden); assert.equal((await current.resolveAllocationDefaultStatus(result.draft)).complete, true); // CHANGE
    const accepted = h.C.project(h.api.read(h.garden)); assert.notEqual(accepted.tables.Plants.find(row => row.plant_id === h.plantId).spacing_cm, 123); assert.equal(h.C.project(h.api.getDraft(h.garden).candidate).tables.Plants.find(row => row.plant_id === h.plantId).spacing_cm, 123); // CHANGE
    assert.equal(current.taskGuide.readRecipes(h.garden).filter(recipe => recipe.name === recipeName).length, 0); assert.equal(typeof result.draft.commitAllocationDefaults, 'function'); await assert.rejects(result.draft.commitAllocationDefaults(null), /created planting is required/); // CHANGE: the returned creation command owns optional recipe publication.
    assert.deepEqual(Array.from(editors.activeTargets()), [bedKey]); // CHANGE
    assert.ok(bedEditor.dirty()); // CHANGE
    assert.ok(bedForm.isConnected); // CHANGE
    assert.equal(bedName.value, 'Unfinished Bed 1 draft'); // CHANGE
    assert.deepEqual(Object.keys(h.model.cells).sort(), cellIds); // CHANGE
    if (variety) assert.equal(JSON.parse(accepted.tables.PlantVarieties.find(row => row.variety_id === h.selectedVariety.variety_id).overrides_json).notes, 'keep variety override'); // CHANGE
    assert.equal(h.errors.length, 0, h.errors.map(error => error.message).join('; ')); // CHANGE
}); // CHANGE

test('garden and project holds block optional recipe saves until the explicit defaults command can finish', async t => { // CHANGE
    const h = await allocationSetupFixture(t, { editDefaults: true }); h.w.TrellisEditContext.install(h.ui); h.w.confirm = () => true; // CHANGE
    await openAllocationTask(h); h.button('Delete').click(); const name = draftNewRecipe(h, 'Care with editing holds'); // CHANGE
    const gardenKey = JSON.stringify([h.ui.currentPage?.getId?.() || '', h.garden.id]), manifestBefore = h.api.read(h.garden).current; // CHANGE
    let hold; h.graph.__trellisSharing = { automationHolds: () => hold ? [hold] : [], showBlockedEdit() {} }; // CHANGE
    for (const conflict of [{ key: gardenKey, local: true, active: true }, { key: gardenKey, local: false, name: 'Collaborator' }, { key: '*', local: false, name: 'Collaborator' }]) { // CHANGE
        hold = conflict; h.button('Save plant defaults').click(); await until(() => /blocked/i.test(h.panel.textContent) && !h.button('Save plant defaults').disabled); // CHANGE
        assert.equal(h.api.read(h.garden).current, manifestBefore); assert.equal(name.value, 'Care with editing holds'); // CHANGE
    } // CHANGE
    hold = null; h.button('Save plant defaults').click(); await until(() => !h.panel.isConnected); assert.equal((await h.pending).action, 'preview'); // CHANGE
    assert.equal(h.w.USL.scheduler.recipeLibrary.read(h.garden).filter(recipe => recipe.name === 'Care with editing holds').length, 1); // CHANGE
}); // CHANGE

test('an editor can assign a missing named default while pinned contexts retain prior assignments', async t => { // CHANGE
    const h = await recipeManagementFixture(t), recipe = await h.library.save(h.garden, h.recipe, 'null'), beforeCells = Object.keys(h.model.cells).sort(); // CHANGE
    const context = { plantId: recipe.plantId, varietyId: null, methodId: recipe.methodIds[0], growthStageKey: 'mature' }; // CHANGE
    h.user.id = 'editor'; await h.library.setDefault(h.garden, context, recipe.id); // CHANGE
    assert.equal(h.library.resolveDefault(h.garden, context).recipe.id, recipe.id); assert.equal(h.api.messages(h.garden).decisions.at(-1).actor, 'editor'); // CHANGE
    const pin = h.api.read(h.garden).current; h.user.id = 'owner'; await h.library.clearDefault(h.garden, context); // CHANGE
    assert.equal(h.library.resolveDefault(h.garden, context).recipe, null); // CHANGE
    const pinned = h.w.USL.scheduler.forGarden(h.api.consumerCell(h.garden, pin)); assert.equal(pinned.recipeLibrary.resolveDefault(h.garden, context).recipe.id, recipe.id); // CHANGE
    h.user.id = 'editor'; await h.library.setDefault(h.garden, context, recipe.id); // CHANGE
    await assert.rejects(h.library.clearDefault(h.garden, context), /replace an existing default/); // CHANGE
    assert.deepEqual(Object.keys(h.model.cells).sort(), beforeCells); // CHANGE
}); // CHANGE

test('failed allocation default saves publish nothing and retry as one action', async t => { // CHANGE
    const h = await allocationSetupFixture(t, { missingMethod: true, missingGrowth: true }), request = h.w.trellisReferenceDatabase.request, writes = []; let fail = true; // CHANGE
    h.w.trellisReferenceDatabase.request = async (method, payload) => { // CHANGE
        if (method === 'exec') { writes.push(payload.sql); if (fail && /UPDATE PlantGrowthStages|INSERT INTO PlantGrowthStages/.test(payload.sql)) throw new Error('Injected stage storage failure'); } // CHANGE
        return request(method, payload); // CHANGE
    }; // CHANGE
    h.button('Save defaults & preview').click(); await until(() => h.panel.textContent.includes('Injected stage storage failure') && !h.button('Save defaults & preview').disabled); // CHANGE
    assert.equal(h.panel.querySelector('[data-allocation-reference-review]'), null); assert.equal(h.api.getDraft(h.garden), undefined); // CHANGE
    assert.ok((await h.scheduler.resolveAllocationDefaultStatus(h.draft)).missing.includes('method')); // CHANGE
    const methodWrites = writes.filter(sql => /UPDATE Plants/.test(sql)).length; assert.equal(methodWrites, 1); // CHANGE
    fail = false; h.button('Save defaults & preview').click(); await until(() => !h.panel.isConnected || h.panel.textContent.includes('Save failed:')); assert.ok(!h.panel.isConnected, h.panel.textContent); // CHANGE
    assert.ok(writes.some(sql => /UPDATE PlantGrowthStages/.test(sql))); // CHANGE: a removed stage keeps its existing identity when restored.
    assert.equal((await h.w.USL.scheduler.forGarden(h.garden).resolveAllocationDefaultStatus(h.draft)).complete, true); // CHANGE
    assert.equal((await h.pending).action, 'preview'); // CHANGE
}); // CHANGE

test('concurrent first recipe saves reuse a matching value and reject a different value', async t => { // CHANGE
    const h = fixture(t), garden = h.garden('concurrent-defaults'); await h.initialize(garden);
    h.user.id = 'editor';
    const kind = 'task_recipe_library_json', initial = h.api.catalog(garden, kind);
    const plantId = h.C.project(h.api.read(garden)).tables.Plants[0].plant_id;
    const recipe = { id: 'first-recipe', name: 'New garden recipe', plantId, template: { version: 2, rules: [] } };
    let release, started;
    const gate = new Promise(resolve => { release = resolve; }), ready = new Promise(resolve => { started = resolve; });
    const first = h.api.saveDefaults(garden, async scope => {
        scope.saveCatalog(kind, { ...initial, items: [...initial.items, recipe] }); started(); await gate;
    });
    await ready;
    const matching = h.api.saveDefaults(garden, scope => scope.saveCatalog(kind, { ...initial, items: [...initial.items, { ...recipe, id: 'matching-recipe' }] }));
    const conflict = h.api.saveDefaults(garden, async scope => {
        scope.saveCatalog(kind, { ...initial, items: [...initial.items, { ...recipe, id: 'conflicting-recipe', template: { version: 2, rules: [{ id: 'other' }] } }] });
        await gate;
    });
    await matching; release();
    await Promise.all([first, assert.rejects(conflict, /saved a different default/)]);
    assert.equal(h.api.catalog(garden, kind).items.filter(item => item.name === recipe.name).length, 1);
    assert.equal(h.api.messages(garden).decisions.filter(decision => decision.kind === 'save-defaults').length, 1);
    const before = h.api.read(garden).current;
    await assert.rejects(h.api.saveDefaults(garden, scope => {
        scope.saveCatalog(kind, { ...initial, items: [...initial.items, { ...recipe, name: 'Cannot save after a switch' }] });
        h.user.id = 'viewer';
    }), /garden or active user changed/);
    assert.equal(h.api.read(garden).current, before);
}); // CHANGE

test('native user guards permit scoped default saves and enforce current garden authority', async t => { // CHANGE
    const h = fixture(t), garden = h.garden('native-defaults'); await h.initialize(garden);
    h.load('js/trellis-permission-core.js');
    h.load('plugins/garden_planner_plugins/Trellis_Users.js'); identityFixture.register(h.w.Trellis.users, h.w, h.graph); // CHANGE
    const users = h.w.Trellis.users, owner = identityFixture.seedProject(users, 'Owner').user;
    const editor = identityFixture.addMember(users, 'Editor', false).user;
    const manager = identityFixture.addMember(users, 'Manager', false).user;
    identityFixture.addMember(users, 'Administrator', true); // CHANGE
    users.setOwner(garden, owner.id);
    users.setScopeGrant(garden, { userId: editor.id, preset: 'gardener' });
    users.setScopeGrant(garden, { userId: manager.id, preset: 'coordinator' });
    const diagramId = users.getDiagramKey({ create: true }); // CHANGE
    const kind = 'task_recipe_library_json';
    const saveRecipe = name => h.api.saveDefaults(garden, scope => {
        const library = h.C.catalog(scope.store, kind);
        scope.saveCatalog(kind, { ...library, items: [...library.items, { id: name, name, plantId: 1, template: { version: 2, rules: [] } }] });
    });
    assert.equal(identityFixture.signIn(users, 'Editor').ok, true);
    await saveRecipe('Editor recipe');
    const original = h.api.read(garden).current;
    const plantId = h.C.project(h.api.read(garden)).tables.Plants[0].plant_id; // CHANGE
    const replace = () => h.api.saveDefaults(garden, async scope => { // CHANGE
        const library = h.C.catalog(scope.store, kind);
        scope.saveCatalog(kind, { ...library, items: library.items.map(item => item.id === 'Editor recipe' ? { ...item, name: 'Updated recipe' } : item) });
        const { dbId } = await scope.bridge.open('', { readOnly: false }); // CHANGE
        try { await scope.bridge.exec(dbId, 'UPDATE Plants SET spacing_cm = ? WHERE plant_id = ?', [32, plantId]); }
        finally { await scope.bridge.close(dbId); }
    });
    await assert.rejects(replace(), /replace an existing default/);
    assert.equal(h.api.read(garden).current, original);
    assert.equal(identityFixture.signIn(users, 'Manager').ok, true);
    await replace();
    assert.equal(h.api.catalog(garden, kind).items.find(item => item.id === 'Editor recipe').name, 'Updated recipe');
    assert.equal(h.C.project(h.api.read(garden)).tables.Plants.find(row => row.plant_id === plantId).spacing_cm, 32); // CHANGE
    const { inspectDiagram } = await import('../src/main/trellis-share-protocol.js'); // CHANGE
    const { permissionSnapshot } = await import('../src/main/trellis-permission-policy.js');
    const xml = h.w.mxUtils.getXml(new h.w.mxCodec().encode(h.model));
    const policy = permissionSnapshot(inspectDiagram(xml));
    const installPolicy = (grants, ownerId = owner.id) => { // CHANGE
        const cells = Object.values(policy.cells).map(cell => cell.id === garden.id ? { ...cell, attributes: { ...cell.attributes, trellis_owner_user_id: ownerId, trellis_access_grants_json: JSON.stringify(grants) } } : cell); // CHANGE
        h.graph.__trellisSharedPolicy = { ...policy, diagramId, teams: {}, cells: new Map(cells.map(cell => [cell.key, cell])) }; // CHANGE
    };
    const grants = JSON.parse(garden.getAttribute('trellis_access_grants_json'));
    installPolicy(grants);
    const request = h.w.trellisReferenceDatabase.request, beforeRevocation = h.api.read(garden).current;
    h.w.trellisReferenceDatabase.request = async (method, payload) => {
        const result = await request(method, payload);
        if (method === 'validate') { // CHANGE
            installPolicy(grants.map(grant => grant.userId === manager.id ? { ...grant, preset: 'gardener' } : grant));
            assert.equal(users.directCapabilitiesForCell(garden, manager.id).has('manage_scope_content'), false); // CHANGE
        }
        return result;
    };
    await assert.rejects(h.api.saveDefaults(garden, scope => {
        const library = h.C.catalog(scope.store, kind);
        scope.saveCatalog(kind, { ...library, items: library.items.map(item => item.id === 'Editor recipe' ? { ...item, name: 'Revoked replacement' } : item) });
    }), /garden or active user changed|permission/);
    assert.equal(h.api.read(garden).current, beforeRevocation);
    h.w.trellisReferenceDatabase.request = request;
    delete h.graph.__trellisSharedPolicy;
    assert.equal(identityFixture.signIn(users, 'Administrator').ok, true);
    await assert.rejects(saveRecipe('Administrator recipe'), /permission/);
    assert.equal(identityFixture.signIn(users, 'Owner').ok, true);
    installPolicy(grants, manager.id); // CHANGE: ownership can advance before the displayed garden refreshes.
    await assert.rejects(saveRecipe('Former owner recipe'), /permission/);
    delete h.graph.__trellisSharedPolicy;
    users.setScopeGrant(garden, { userId: editor.id, preset: 'visitor' });
    assert.equal(identityFixture.signIn(users, 'Editor').ok, true);
    await assert.rejects(saveRecipe('Viewer recipe'), /permission|active user changed/);
    assert.equal(h.api.messages(garden).decisions.filter(item => item.kind === 'save-defaults').length, 2);
}); // CHANGE

test('creation captures climate and verified definitions without copying garden balances or children', async t => { // CHANGE
    const h = fixture(t), source = h.garden('source', 'Source Garden'); await h.initialize(source);
    let base = h.api.read(source), candidate = h.C.putCatalog(base, 'equipment_inventory_json', { version: 1, items: [{ id: 'tractor', name: 'Tractor', status: 'owned', purchaseDate: '2026-01-01' }] });
    const proposal = h.api.submit(source, source, base, candidate); const preview = await h.api.preview(source, proposal.id, proposal.changes.map(item => item.entityId)); h.api.commit(preview);
    const bed = h.graph.insertVertex(source, null, 'Existing bed', 20, 80, 200, 200, '');
    h.attrs(source, { equipment_inventory_json: JSON.stringify({ version: 1, items: [{ id: 'tractor', name: 'Tractor', status: 'owned', purchaseDate: '2026-01-01' }] }) });
    const target = h.garden('target'), snapshot = h.api.snapshot(source), prepared = await h.api.initialize(target, snapshot); prepared.finalize(source.getAttribute('city_id'));
    h.model.beginUpdate(); try { prepared.apply(); } finally { h.model.endUpdate(); }
    assert.equal(h.model.getChildCount(target), 0); assert.equal(h.model.getParent(bed), source);
    assert.equal(h.api.catalog(target, 'equipment_inventory_json').items[0].status, undefined); assert.ok(target.getAttribute('equipment_inventory_json') == null); // CHANGE: definitions carry no equipment ownership; the owner workspace remains separate.
    assert.equal(h.api.catalog(target, 'equipment_inventory_json').items[0].purchaseDate, undefined);
    assert.equal(target.getAttribute('trellis_owner_user_id'), 'owner'); assert.ok(target.getAttribute(h.C.PROPOSALS) == null); // CHANGE
    const store = h.api.read(target); assert.equal(Object.keys(store.manifests).length, 1);
    assert.ok(h.C.project(store).tables.CityWeatherMonthly.every(row => String(row.city_id) === source.getAttribute('city_id')));
});
test('SQL editor writes stay in an unsent draft and reopening a context preserves the same portable identities', async t => {
    const h = fixture(t), garden = h.garden('draft'); await h.initialize(garden); const before = garden.getAttribute(h.C.ATTR), base = h.api.read(garden), entity = Object.entries(base.bindings).find(([, row]) => row.table === 'Plants')[0], plantId = base.bindings[entity].key.plant_id;
    const context = h.api.sqlContext(garden, { editable: true }), opened = await context.bridge.open('', { readOnly: false });
    await context.bridge.exec(opened.dbId, 'UPDATE Plants SET spacing_cm=? WHERE plant_id=?', [41, plantId]);
    await context.bridge.exec(opened.dbId, 'UPDATE Plants SET spacing_cm=? WHERE plant_id=?', [42, plantId]);
    await context.bridge.close(opened.dbId); await context.release();
    assert.equal(garden.getAttribute(h.C.ATTR), before); assert.equal(h.api.messages(garden).requests.length, 0);
    const draft = h.api.getDraft(garden); assert.equal(h.C.rowByKey(draft.candidate, draft.candidate.current, 'Plants', { plant_id: plantId }).spacing_cm, 42); // CHANGE
    const request = h.api.submit(garden, garden, draft.base, draft.candidate, 'Reviewed spacing');
    const preview = await h.api.preview(garden, request.id, request.changes.filter(item => !item.dependency).map(item => item.entityId)); h.api.commit(preview);
    assert.equal(h.C.rowByKey(h.api.read(garden), h.api.read(garden).current, 'Plants', { plant_id: plantId }).spacing_cm, 42);
});
test('owners review partial proposals, stale previews fail, and administrators without ownership cannot accept', async t => {
    const h = fixture(t), garden = h.garden('review'); await h.initialize(garden); const base = h.api.read(garden), candidate = changed(h.C, base, { spacing_cm: 145 }), request = h.api.submit(garden, garden, base, candidate); // CHANGE
    const selected = request.changes.filter(item => !item.dependency).map(item => item.entityId), preview = await h.api.preview(garden, request.id, selected);
    h.user.id = 'admin'; h.user.admin = true; assert.throws(() => h.api.commit(preview), /owner/); await assert.rejects(h.api.preview(garden, request.id, selected), /owner/);
    h.user.id = 'owner'; h.user.admin = false;
    const another = h.api.submit(garden, garden, base, changed(h.C, base, { spacing_cm: 146 })); assert.throws(() => h.api.commit(preview), /changed/); // CHANGE
    h.api.reject(garden, another.id, another.changes.filter(item => !item.dependency).map(item => item.entityId));
    const refreshed = await h.api.preview(garden, request.id, selected); h.api.commit(refreshed); await assert.rejects(h.api.preview(garden, request.id, selected), /already/);
    assert.equal(h.api.messages(garden).decisions.length, 2);
});
test('creation dropdown copies reviewed settings and an empty garden through the production settings dialog', async t => {
    const h = fixture(t), source = h.garden('source-settings', 'Settings source'); await h.initialize(source);
    const projectCity = seedProjectCity(h, source); // CHANGE
    h.file.getTitle = () => 'South Farm.drawio';
    h.w.trellisGardenLibrary = { referenceTemplates: async () => ({
        templates: ['Herbs', 'Orchard', 'Yard', 'Beds'].map(name => ({
            name, gardenName: name, projectName: 'Other project',
            source: { diagramId: 'other', pageId: 'page', gardenId: name }
        }))
    }) };
    h.attrs(source, { default_path_wheelbarrow_width_cm: '123', default_path_wheelbarrow_enabled: '1', plant_circle_max_per_planting: '55', plant_circle_max_total: '250' });
    const target = h.garden('new-settings', 'New garden');
    h.graph.fireEvent(new h.w.mxEventObject('usl:gardenModuleNeedsSettings', 'cell', target));
    await until(() => h.dialogs.some(dialog => dialog.panel.textContent.includes('Start from:')));
    const panel = h.dialogs.at(-1).panel, trigger = panel.querySelector('[data-trellis-quickstart="settings-source"]');
    trigger.click();
    const search = panel.querySelector('.trellis-garden-sources input');
    search.value = 'south farm';
    search.dispatchEvent(new h.w.Event('input'));
    const matches = panel.querySelectorAll('.trellis-garden-sources [role=option]');
    assert.deepEqual([...matches].map(row => row.textContent), ['Trellis defaults', 'Settings source']);
    matches[1].click();
    await until(() => trigger.getAttribute('aria-busy') === 'false');
    await tick(); assert.equal(panel.querySelector('[data-trellis-quickstart=settings-bed-width]').value,'1'); // CHANGE: wait for garden template defaults.
    [...panel.querySelectorAll('button')].find(button => button.textContent === 'OK').click(); await until(() => !panel.isConnected, () => panel.textContent); // CHANGE: observe completion of the current save-feedback lifecycle.
    assert.equal(target.getAttribute('trellis_reference_pending'), '0'); assert.equal(target.getAttribute('city_id') ?? null, null); assert.equal(target.getAttribute('city_name') ?? null, null); // CHANGE
    assert.equal(JSON.stringify(h.w.TrellisProjectLocation.read(h.ui)), projectCity); // CHANGE: templates cannot replace the shared project location.
    assert.equal(target.getAttribute('default_bed_width_cm') ?? null,null); assert.equal(h.w.TrellisPreferences.gardenDefaults(h.ui,target).default_bed_width_cm,100); assert.equal(target.getAttribute('plant_circle_max_per_planting') ?? null, null); assert.equal(h.model.getChildCount(target), 0);
    assert.equal(target.geometry.width, 400); assert.equal(target.geometry.height, 800); // 4 m by 8 m at 100 units per metre.
});

/** Exercise sizing through the production dialog and native undo manager, including pre-setup resizing. */ // CHANGE
for (const units of ['metric', 'imperial']) test(`first settings save uses the final ${units} preset in one undoable edit`, async t => { // CHANGE
    const h = settingsFixture(t), target = h.garden('first-size-' + units), before = target.geometry.clone(); // CHANGE
    const initialize = h.api.initialize; let rejectApply = units === 'metric'; // CHANGE
    h.api.initialize = async (...args) => { // CHANGE
        const prepared = await initialize(...args), apply = prepared.apply; // CHANGE
        prepared.apply = () => { apply(); if (rejectApply) { rejectApply = false; throw new Error('Injected initialization failure'); } }; // CHANGE
        return prepared; // CHANGE
    }; // CHANGE
    h.graph.fireEvent(new h.w.mxEventObject('usl:gardenModuleNeedsSettings', 'cell', target)); // CHANGE
    await until(() => h.dialogs.some(dialog => dialog.panel.dataset.quickstartSurface === 'settings')); // CHANGE
    const panel = h.dialogs.at(-1).panel, field = id => panel.querySelector(`[data-trellis-quickstart="settings-${id}"]`); // CHANGE
    assert.equal(field('width'), null); assert.equal(field('length'), null); // CHANGE
    assert.ok(field('bed-width')); assert.ok(field('bed-length')); // CHANGE
    field('city').value = String(h.C.project((await h.api.initialize(target)).store).tables.Cities[0].city_id); // CHANGE: project location requires an explicit choice.
    assert.equal(h.w.TrellisPreferences.units(h.ui),'metric'); // CHANGE: fresh personal defaults require no shared units choice.
    assert.equal(target.geometry.width, before.width); assert.equal(target.geometry.height, before.height); // CHANGE
    for (const nextUnits of [units === 'metric' ? 'imperial' : 'metric', units]) { displayUnits(h).value=nextUnits; } // CHANGE
    const bedWidth = field('bed-width').value; field('bed-width').value = '0'; field('save').click(); await tick(); // CHANGE
    assert.match(panel.textContent, /Default bed width and length must be positive/); assert.equal(target.geometry.width, before.width); // CHANGE
    field('bed-width').value = bedWidth; h.undoManager.clear(); // CHANGE
    if (units === 'metric') { // CHANGE: failures after sizing and reference writes must roll both back.
        field('save').click(); await until(() => panel.textContent.includes('Injected initialization failure')); // CHANGE
        assert.equal(target.geometry.width, before.width); assert.equal(target.geometry.height, before.height); // CHANGE
        assert.equal(target.getAttribute('trellis_reference_pending'), '1'); assert.equal(h.undoManager.history.length, 0); // CHANGE
    } // CHANGE
    field('save').click(); // CHANGE
    await until(() => target.getAttribute('trellis_reference_pending') === '0' && !panel.isConnected, () => panel.textContent); // CHANGE
    const expected = units === 'metric' ? [400, 800] : [12 * 30.48, 24 * 30.48];
    assert.ok(Math.abs(target.geometry.width - expected[0]) < 1e-8); assert.ok(Math.abs(target.geometry.height - expected[1]) < 1e-8); // CHANGE
    assert.equal(h.undoManager.history.length, 1); h.undoManager.undo(); // CHANGE
    assert.equal(target.getAttribute('trellis_reference_pending'), '1'); assert.equal(target.value.hasAttribute('unit_system'), false); // CHANGE
    assert.equal(target.geometry.width, before.width); assert.equal(target.geometry.height, before.height); // CHANGE
    h.undoManager.redo(); assert.equal(target.getAttribute('unit_system') ?? null,null); assert.equal(h.w.TrellisPreferences.units(h.ui),units); assert.ok(Math.abs(target.geometry.width - expected[0]) < 1e-8); // CHANGE
}); // CHANGE

test('cancelling first setup leaves the garden geometry and pending initialization intact', async t => { // CHANGE
    const h = settingsFixture(t), target = h.garden('cancel-size'), before = target.geometry; // CHANGE
    h.graph.fireEvent(new h.w.mxEventObject('usl:gardenModuleNeedsSettings', 'cell', target)); // CHANGE
    await until(() => h.dialogs.some(dialog => dialog.panel.dataset.quickstartSurface === 'settings')); // CHANGE
    const panel = h.dialogs.at(-1).panel, units = displayUnits(h); // CHANGE
    units.value = 'imperial'; units.dispatchEvent(new h.w.Event('change')); // CHANGE
    [...panel.querySelectorAll('button')].find(button => button.textContent === 'Cancel').click(); // CHANGE
    assert.equal(target.geometry, before); assert.equal(target.getAttribute('trellis_reference_pending'), '1'); // CHANGE
}); // CHANGE

test('editing initialized settings preserves exact geometry when units change', async t => { // CHANGE
    const h = settingsFixture(t), target = h.garden('existing-size'); const city = await h.initialize(target); h.w.TrellisProjectLocation.write(h.ui, h.w.TrellisProjectLocation.capture(city.city_id, h.api.read(target))); // CHANGE
    const sharedUnits = target.getAttribute('unit_system'), geometry = target.geometry.clone(); geometry.width = 713.123456789; geometry.height = 823.987654321; h.model.setGeometry(target, geometry); // CHANGE
    h.graph.setSelectionCell(target); h.graph.__plantTilerRefreshGardenModuleOverlay(); // CHANGE
    await until(() => [...h.w.document.querySelectorAll('button')].some(button => button.textContent === 'Edit Garden Settings')); // CHANGE
    [...h.w.document.querySelectorAll('button')].find(button => button.textContent === 'Edit Garden Settings').click(); // CHANGE
    await until(() => h.dialogs.some(dialog => dialog.panel.dataset.quickstartSurface === 'settings')); // CHANGE
    const panel = h.dialogs.at(-1).panel, units = displayUnits(h); // CHANGE
    assert.equal(panel.querySelector('[data-trellis-quickstart="settings-width"]'), null); // CHANGE
    units.value = 'imperial'; units.dispatchEvent(new h.w.Event('change')); panel.querySelector('[data-trellis-quickstart="settings-save"]').click(); // CHANGE
    await until(() => !panel.isConnected, () => panel.textContent); assert.equal(target.geometry, geometry); assert.equal(target.getAttribute('unit_system'),sharedUnits); assert.equal(h.w.TrellisPreferences.units(h.ui),'imperial'); // CHANGE
}); // CHANGE

test('template creation without source geometry uses the final selected unit preset', async t => { // CHANGE
    const h = fixture(t), source = h.garden('source-without-size', 'No source size'); await h.initialize(source); // CHANGE
    const projectCity = seedProjectCity(h, source); // CHANGE
    h.attrs(source, { plant_circle_max_per_planting: '55' }); // CHANGE
    const snapshot = h.api.snapshot(source); delete snapshot.settings.geometry; h.api.templates = async () => [snapshot]; // CHANGE
    const target = h.garden('template-size'); h.graph.fireEvent(new h.w.mxEventObject('usl:gardenModuleNeedsSettings', 'cell', target)); // CHANGE
    await until(() => h.dialogs.some(dialog => dialog.panel.dataset.quickstartSurface === 'settings')); // CHANGE
    const panel = h.dialogs.at(-1).panel, trigger = panel.querySelector('[data-trellis-quickstart="settings-source"]');
    trigger.click();
    panel.querySelectorAll('.trellis-garden-sources [role=option]')[1].click();
    await until(() => trigger.getAttribute('aria-busy') === 'false'); assert.equal(panel.querySelector('[data-trellis-quickstart="settings-bed-width"]').value, '1'); // CHANGE: wait for the actual template preparation while preserving personal defaults.
    const units = displayUnits(h); units.value = 'imperial'; units.dispatchEvent(new h.w.Event('change')); // CHANGE
    panel.querySelector('[data-trellis-quickstart="settings-save"]').click(); await until(() => !panel.isConnected, () => panel.textContent); // CHANGE
    assert.ok(Math.abs(target.geometry.width - 12 * 30.48) < 1e-8); assert.ok(Math.abs(target.geometry.height - 24 * 30.48) < 1e-8);
    assert.equal(target.getAttribute('city_id') ?? null, null); assert.equal(target.getAttribute('city_name') ?? null, null); assert.equal(target.getAttribute('plant_circle_max_per_planting') ?? null, null); // CHANGE
    assert.equal(JSON.stringify(h.w.TrellisProjectLocation.read(h.ui)), projectCity); // CHANGE
}); // CHANGE
test('scheduler loading covers native draft restoration and reports its failure once', async t => { // CHANGE
    const h = fixture(t, null, {}, true), garden = h.garden('scheduler-loading'); await h.initialize(garden); // CHANGE
    for (const name of ['Garden_Scheduler_Shared_Core.js', 'Garden_Scheduler_Annual_Core.js', 'Garden_Scheduler_Perennial_Core.js', 'Garden_Scheduler_Dialog.js']) h.load('plugins/garden_planner_plugins/' + name); // CHANGE
    const bed = h.graph.insertVertex(garden, 'loading-bed', '', 0, 0, 300, 120, ''); h.attrs(bed, { garden_bed: '1' }); // CHANGE
    let resume, restores = 0; const gate = new Promise(resolve => { resume = resolve; }); t.after(() => resume()); // CHANGE
    h.api.restoreDraft = async () => { restores++; await gate; throw new Error('Draft storage is unavailable'); }; // CHANGE
    const pending = h.w.USL.scheduler.openBedScheduleDialog(h.ui, bed), shell = h.dialogs.at(-1).panel; // CHANGE
    assert.equal(shell.getAttribute('aria-busy'), 'true'); assert.equal(restores, 0); // CHANGE
    const duplicate = h.w.USL.scheduler.openBedScheduleDialog(h.ui, bed); assert.equal(h.dialogs.length, 1); // CHANGE
    resume(); await Promise.all([pending, duplicate]); // CHANGE
    assert.equal(restores, 1); assert.equal(h.dialogs.length, 1); assert.match(shell.textContent, /Draft storage is unavailable/); // CHANGE
    [...shell.querySelectorAll('button')].find(button => button.textContent === 'Close').click(); // CHANGE
    assert.equal(shell.isConnected, false); assert.equal(h.dialogs.length, 0); assert.deepEqual(h.errors, []); // CHANGE
}); // CHANGE

test('scoped scheduler reads the embedded data after the active garden changes, with no local SQLite fallback', async t => {
    const h = fixture(t), garden = h.garden('schedule'); await h.initialize(garden);
    for (const name of ['Garden_Scheduler_Shared_Core.js', 'Garden_Scheduler_Annual_Core.js', 'Garden_Scheduler_Perennial_Core.js', 'Garden_Scheduler_Dialog.js']) h.load('plugins/garden_planner_plugins/' + name);
    const scheduler = h.w.USL.scheduler.forGarden(garden), options = await scheduler.listPlantOptions(); assert.ok(options.length > 0);
    const other = h.garden('other'); await h.initialize(other); h.graph.setSelectionCell(other);
    assert.equal((await scheduler.listPlantOptions())[0].id, options[0].id);
    const source = h.api.read(garden), entity = Object.entries(source.bindings).find(([, binding]) => binding.table === 'Plants')[0], original = source.revisions[source.manifests[source.current].heads[entity]];
    const candidate = h.C.publish(source, [h.C.revision(entity, original.kind, { ...original.data, plant_name: 'Embedded-only name' }, false)]), request = h.api.submit(garden, garden, source, candidate);
    h.api.commit(await h.api.preview(garden, request.id, request.changes.filter(item => !item.dependency).map(item => item.entityId)));
    assert.ok((await h.w.USL.scheduler.forGarden(garden).listPlantOptions()).some(option => option.name === 'Embedded-only name'));
    assert.ok(!(await scheduler.listPlantOptions()).some(option => option.name === 'Embedded-only name'), 'an existing view remains pinned');
});

test('scheduler recreates a cached garden API after its reference scope is released', async t => { // NEW
    const h = fixture(t), garden = h.garden('released-scheduler'); await h.initialize(garden); // NEW
    for (const name of ['Garden_Scheduler_Shared_Core.js', 'Garden_Scheduler_Annual_Core.js', 'Garden_Scheduler_Perennial_Core.js', 'Garden_Scheduler_Dialog.js']) h.load('plugins/garden_planner_plugins/' + name); // NEW
    const previous = h.w.USL.scheduler.forGarden(garden); assert.ok((await previous.listPlantOptions()).length); await previous.referenceContext.release(); // NEW
    const current = h.w.USL.scheduler.forGarden(garden); assert.notEqual(current, previous); assert.ok((await current.listPlantOptions()).length); // NEW
}); // NEW

test('private unsent work survives reopening and stays isolated from another active user', async t => { // NEW
    const records = new Map(), storage = { read: async key => structuredClone(records.get(key)), write: async (key, value) => { records.set(key, structuredClone(value)); }, remove: async key => { records.delete(key); } }; // NEW
    const h = fixture(t, storage), garden = h.garden('persistent-draft'); await h.initialize(garden); // NEW
    const base = h.api.read(garden), candidate = changed(h.C, base, { spacing_cm: 123 }); await h.api.putDraft(garden, base, candidate); await h.api.flushDrafts(); h.api.drafts.clear(); // NEW
    h.user.id = 'other'; assert.equal(await h.api.restoreDraft(garden), null); assert.equal(h.api.getDraft(garden), undefined); // NEW
    h.user.id = 'owner'; await h.api.restoreDraft(garden); assert.equal(h.api.getDraft(garden).candidate.current, candidate.current); // NEW
    const context = h.api.sqlContext(garden), opened = await context.bridge.open('', { readOnly: true }), binding = Object.entries(base.bindings).find(([, value]) => value.table === 'Plants')[1]; // NEW
    const rows = (await context.bridge.query(opened.dbId, 'SELECT spacing_cm FROM Plants WHERE plant_id=?', [binding.key.plant_id])).rows; // NEW
    assert.notEqual(rows[0].spacing_cm, 123); await context.bridge.close(opened.dbId); await context.release(); // NEW
}); // NEW

/** The former manager is gone; existing editor and Messages hosts own recovery, submission and review. */ // NEW
test('restored drafts submit and accept in their host without any References manager or advanced controls', async t => { // NEW
    const records = new Map(), storage = {read: async key => structuredClone(records.get(key)), write: async (key, value) => records.set(key, structuredClone(value)), remove: async key => records.delete(key)}; // NEW
    const h = fixture(t, storage), garden = h.garden('hosted-review'); await h.initialize(garden); const base = h.api.read(garden); await h.api.putDraft(garden, base, changed(h.C, base, {spacing_cm: 123})); await h.api.flushDrafts(); h.api.drafts.clear(); // NEW
    assert.equal(h.api.show, undefined); assert.ok(!h.ui.actions.get('trellisGardenReferences')); const host = h.w.document.createElement('div'); h.w.document.body.append(host); await h.api.renderChanges(host, {scopeCell: garden}); // NEW
    const button = label => [...host.querySelectorAll('button')].find(button => button.textContent === label); assert.match(host.textContent, /Your unsent draft/); assert.equal(host.querySelector('[aria-label="Reference JSON"]'), null); assert.doesNotMatch(host.textContent, /Export accepted|Import JSON|Retire or restore|View draft JSON/); // NEW
    button('Send proposal to selected gardens').click(); await until(() => !!button('Preview selected changes')); assert.equal(h.api.getDraft(garden), undefined); assert.equal(records.size, 0); // NEW
    button('Preview selected changes').click(); await until(() => !button('Accept preview').disabled); button('Accept preview').click(); await until(() => h.api.pendingCount({scopeCell: garden}) === 0); assert.equal(host.isConnected, true); assert.equal(h.dialogs.length, 0); assert.notEqual(h.api.read(garden).current, base.current); assert.equal(h.errors.length, 0); // NEW
    const invalid = h.graph.insertVertex(null, 'invalid-draft', garden.value.cloneNode(true), 0, 0, 100, 100), key = JSON.stringify(['diagram', 'page', invalid.id, 'owner']); records.set(key, {author: 'owner', base: {invalid: true}, candidate: base}); await h.api.renderChanges(host, {scopeCell: invalid}); assert.equal(h.api.isDraftReady(invalid), false); assert.ok(records.has(key)); assert.equal(h.api.getDraft(invalid), undefined); // NEW: malformed persisted work must not be marked restored or overwritten by a subsequent editor.
}); // NEW
test('editor-hosted local review keeps drafts after persistence failure and retries discard safely', async t => { // NEW
    let fail = true; const storage = {read: async () => null, write: async () => {}, remove: async () => { if (fail) throw Error('Injected draft delete failure'); }}; // NEW
    const h = fixture(t, storage), garden = h.garden('local-review'); await h.initialize(garden); h.graph.__trellisUsers.isEnabled = () => false; const base = h.api.read(garden); await h.api.putDraft(garden, base, changed(h.C, base, {spacing_cm: 124})); // NEW
    const editor = h.w.document.createElement('div'); h.w.document.body.append(editor); h.api.attachEditor(editor, garden); editor.querySelector('details').open = true; await until(() => editor.textContent.includes('Your unsent draft')); // NEW
    const discard = [...editor.querySelectorAll('button')].find(button => button.textContent === 'Discard draft'); discard.click(); await until(() => !!h.errors.length); assert.ok(h.api.getDraft(garden)); assert.match(h.errors[0].message, /Injected draft delete failure/); fail = false; discard.click(); await until(() => !h.api.getDraft(garden)); assert.equal(editor.isConnected, true); // NEW
}); // NEW
test('recipient search shares directory lookups and retains selected gardens through late results', async t => {
    const h = fixture(t), a = h.garden('first', 'My orchard'), b = h.garden('second', 'Other');
    for (const garden of [a,b]) {
        await h.initialize(garden);
        const base = h.api.read(garden);
        await h.api.putDraft(garden, base, changed(h.C, base, { spacing_cm:125 }));
    }
    let resolveDirectory, resolveLibrary, directories = 0, libraries = 0;
    h.w.trellisGardenCommunities = {list: () => new Promise(resolve => { directories++; resolveDirectory = resolve; })};
    h.w.trellisGardenLibrary = {referenceTemplates: () => new Promise(resolve => { libraries++; resolveLibrary = resolve; })};
    const host = h.w.document.createElement('div');
    h.w.document.body.append(host);
    await h.api.renderChanges(host);
    const panels = host.querySelectorAll('.trellis-garden-recipients');
    assert.equal(panels.length, 2);
    const panel = panels[0], boxes = () => [...panel.querySelectorAll('input[type=checkbox]')];
    const summary = () => panel.querySelector('.trellis-recipient-summary');
    assert.equal(boxes().filter(b => b.checked).length, 1);
    assert.match(summary().textContent, /My orchard/);
    boxes().find(box => box.checked).click();
    const remote = (diagramId, projectName, gardenName, canPropose = true) => ({
        name: projectName + ' / ' + gardenName, projectName, gardenName, canPropose,
        source: {diagramId, pageId:'page', gardenId:gardenName}
    });
    resolveLibrary({templates:[
        remote('willow','Willow','Orchard'), remote('cedar','Cedar','Orchard'),
        remote('home','Home','Herbs'), remote('home','Home','Greenhouse'), remote('home','Home','Private',false)
    ]});
    await until(() => boxes().length === 6);
    const search = panel.querySelector('input[type=search]');
    assert.equal(search.hidden, false);
    assert.doesNotMatch(panel.textContent, /Private/);
    const filter = value => { search.value = value; search.dispatchEvent(new h.w.Event('input', {bubbles:true})); };
    filter('Orchard');
    for (const box of boxes()) if (box.parentNode.textContent === 'Orchard') box.click();
    filter('Greenhouse');
    resolveDirectory({ communities:[{ id:'oak', name:'Oakwood', gardens:[{diagramId:'willow'}, {diagramId:'cedar'}] }] });
    await until(() => panels[1].textContent.includes('Oakwood'));
    assert.equal(search.value, 'Greenhouse');
    assert.equal(boxes().length, 1);
    assert.match(summary().textContent, /Receiving gardens \(2\)/);
    assert.match(summary().textContent, /Willow \/ Orchard/);
    summary().querySelector('[aria-label="Remove Cedar / Orchard"]').click();
    filter('oakwood');
    assert.deepEqual(boxes().map(box => box.checked), [false, true]);
    filter('missing');
    assert.match(panel.textContent, /No matching gardens/);
    search.dispatchEvent(new h.w.KeyboardEvent('keydown', {key:'Escape', bubbles:true}));
    assert.equal(boxes().length, 6);
    assert.equal(boxes().filter(b => b.checked).length, 1);
    assert.deepEqual([directories, libraries], [1,1]);
});
test('hosted draft delivery retries only unsuccessful recipients with the same proposal identity', async t => { // NEW
    const h = fixture(t, {read: async () => null, write: async () => {}, remove: async () => {}}), garden = h.garden('retry-draft'); await h.initialize(garden); const base = h.api.read(garden); await h.api.putDraft(garden, base, changed(h.C, base, {spacing_cm: 125})); let fail = true; const sent = []; // NEW
    h.w.trellisGardenLibrary = {referenceTemplates: async () => ({templates: ['A', 'B'].map(name => ({name, canPropose: true, source: {diagramId: 'remote-' + name, pageId: 'page', gardenId: name}}))}), sendReferenceProposal: async request => { sent.push({garden: request.gardenId, id: request.proposal.id}); return {ok: !(fail && request.gardenId === 'B'), reason: 'Injected offline recipient'}; }}; // NEW
    const host = h.w.document.createElement('div'); h.w.document.body.append(host); await h.api.renderChanges(host, {scopeCell: garden});
    const boxes = () => host.querySelectorAll('[aria-label="Receiving gardens"] input[type=checkbox]');
    await until(() => boxes().length === 3);
    for (const box of boxes()) if (box.checked !== ['A', 'B'].includes(box.parentNode.textContent)) box.click();
    const send = [...host.querySelectorAll('button')].find(button => button.textContent === 'Send proposal to selected gardens'); send.click(); await until(() => h.errors.length === 1 && !send.disabled); assert.ok(h.api.getDraft(garden)); fail = false; send.click(); await until(() => !h.api.getDraft(garden)); assert.deepEqual(sent.map(item => item.garden), ['A', 'B', 'B']); assert.equal(sent[1].id, sent[2].id); assert.equal(h.dialogs.length, 0); // NEW
}); // NEW
test('identity and page changes invalidate hosted drafts and detached actions cannot submit them', async t => { // NEW
    const h = fixture(t), garden = h.garden('stale-draft'); await h.initialize(garden); const base = h.api.read(garden); await h.api.putDraft(garden, base, changed(h.C, base, {spacing_cm: 126})); const host = h.w.document.createElement('div'); h.w.document.body.append(host); await h.api.renderChanges(host, {scopeCell: garden}); const send = [...host.querySelectorAll('button')].find(button => button.textContent === 'Send proposal to selected gardens'); // NEW
    h.user.id = 'other'; h.user.portableIdentityId = 'other-identity'; h.w.dispatchEvent(new h.w.Event('trellisUsersSessionChanged')); assert.doesNotMatch(host.textContent, /Your unsent draft/); send.click(); await until(() => h.errors.length > 0); assert.equal(h.api.messages(garden).requests.length, 0); // NEW
    h.user.id = 'owner'; h.user.portableIdentityId = 'owner-identity'; await h.api.renderChanges(host, {scopeCell: garden}); const discard = [...host.querySelectorAll('button')].find(button => button.textContent === 'Discard draft'); h.ui.currentPage = {id: 'different'}; discard.click(); await until(() => h.errors.length > 1); assert.equal(h.api.drafts.size, 1); assert.equal(h.api.messages(garden).requests.length, 0); // NEW
}); // NEW
test('a delayed draft restore cannot mount private work after the identity changes', async t => { // NEW
    let finish; const h = fixture(t, {read: () => new Promise(resolve => {finish = resolve;}), write: async () => {}, remove: async () => {}}), garden = h.garden('delayed-draft'); await h.initialize(garden); const base = h.api.read(garden), host = h.w.document.createElement('div'); h.w.document.body.append(host); const ready = h.api.renderChanges(host, {scopeCell: garden}); await until(() => !!finish); // NEW
    h.user.id = 'other'; h.w.dispatchEvent(new h.w.Event('trellisUsersSessionChanged')); finish({author: 'owner', base, candidate: changed(h.C, base, {spacing_cm: 127}), deliveries: []}); await assert.rejects(ready, /active user|closed/); assert.equal(h.api.drafts.size, 0); assert.doesNotMatch(host.textContent, /Your unsent draft/); // NEW
}); // NEW
test('Messages page selection replaces its captured review and restores only the selected page draft', async t => { // NEW
    const records = new Map(), h = fixture(t, {read: async key => structuredClone(records.get(key)), write: async (key, value) => records.set(key, structuredClone(value)), remove: async key => records.delete(key)}), garden = h.garden('page-draft'); await h.initialize(garden); const base = h.api.read(garden); await h.api.putDraft(garden, base, changed(h.C, base, {spacing_cm: 128})); // NEW
    const first = h.ui.currentPage, other = {id: 'other-page', root: new h.w.mxGraphModel().getRoot(), getName: () => 'Other page'}, target = new h.w.mxCell(garden.value.cloneNode(true)); target.id = 'other-garden'; target.value.setAttribute('garden_name', 'Other garden'); other.root.children[0].insert(target); h.ui.pages = [first, other]; h.ui.selectPage = page => { h.ui.currentPage = page; h.model.setRoot(page.root); }; // NEW
    records.set(JSON.stringify(['diagram', 'other-page', 'other-garden', 'owner']), {author: 'owner', base, candidate: changed(h.C, base, {spacing_cm: 129}), deliveries: []}); const host = h.w.document.createElement('div'); h.w.document.body.append(host); await h.api.renderChanges(host); const oldSend = [...host.querySelectorAll('button')].find(button => button.textContent === 'Send proposal to selected gardens'); // NEW
    const pages = host.querySelector('[aria-label="Reference changes page"]'); pages.value = 'other-page'; pages.dispatchEvent(new h.w.Event('change')); await until(() => host.textContent.includes('Your unsent draft — Other garden')); assert.equal(h.ui.currentPage, other); assert.equal(host.querySelector('[aria-label="Reference changes page"]').value, 'other-page'); oldSend.click(); await until(() => h.errors.length > 0); assert.equal(h.api.messages(target).requests.length, 0); assert.ok(h.api.getDraft(target)); // NEW
}); // NEW

test('selected future planting updates share the acceptance transaction and task failures roll the whole transaction back', async t => { // NEW
    const h = fixture(t), garden = h.garden('recalculation'); await h.initialize(garden); // NEW
    for (const name of ['Garden_Scheduler_Shared_Core.js', 'Garden_Scheduler_Annual_Core.js', 'Garden_Scheduler_Perennial_Core.js', 'Garden_Scheduler_Dialog.js']) h.load('plugins/garden_planner_plugins/' + name); // NEW
    const base = h.api.read(garden), [entity, binding] = Object.entries(base.bindings).find(([, value]) => value.table === 'Plants'); // NEW
    const planting = h.graph.insertVertex(garden, 'future', '', 100, 100, 350, 300, 'tiler_group=1;'); // NEW
    const attrs = { tiler_group: '1', plant_id: binding.key.plant_id, city_id: garden.getAttribute('city_id'), sow_date: '2099-06-15', season_start_year: '2099', method_id: 'direct_sow.field', method_category_id: 'direct_sow', [h.C.PIN]: base.current, spacing_cm: '30', spacing_x_cm: '30', spacing_y_cm: '30', plant_abbr: 'TEST' }; h.attrs(planting, attrs); // CHANGE
    const neighbor = h.graph.insertVertex(garden, 'neighbor', '', 500, 100, 350, 300, 'tiler_group=1;'); h.attrs(neighbor, attrs); const neighborText = neighbor.value.outerHTML, rectangle = [planting.geometry.x, planting.geometry.y, planting.geometry.width, planting.geometry.height]; // NEW
    const candidate = changed(h.C, base, { annual: 1, biennial: 0, perennial: 0, lifespan_years: 1, days_maturity: 30, gdd_to_maturity: 475.85, days_germ: 5, days_transplant: 0, harvest_window_days: 7, tbase_c: 5, tmin_c: 0, topt_low_c: 15, topt_high_c: 25, tmax_c: 40, spacing_cm: 60, spacing_x_cm: 60, spacing_y_cm: 60, yield_per_plant_kg: 2 }); // CHANGE: supply a valid thermal maturity budget in the native test fixture.
    const request = h.api.submit(garden, garden, base, candidate), selected = request.changes.filter(item => !item.dependency).map(item => item.entityId); let fail = true, taskCalls = 0; // NEW
    h.w.USL.tasks = { applySchedulerTaskReplacement(command, options) { taskCalls++; assert.equal(command.plantName, h.C.project(candidate).tables.Plants.find(row => row.plant_id === binding.key.plant_id).plant_name); assert.equal(command.varietyName, ''); assert.equal(options.insideUpdate, true); assert.equal(options.focusCreated, false); if (fail) throw new Error('Injected task reconciliation failure'); } }; // CHANGE: compiled names reach both the failing and retried transaction without a live scheduler context.
    const preview = await h.api.preview(garden, request.id, selected, {}, {}, [planting.id]); assert.equal(preview.recalculations.length, 1); // NEW
    const gardenText = garden.value.outerHTML, plantingText = planting.value.outerHTML; assert.throws(() => h.api.commit(preview), /Injected task/); // NEW
    assert.equal(garden.value.outerHTML, gardenText); assert.equal(planting.value.outerHTML, plantingText); assert.equal(neighbor.value.outerHTML, neighborText); // NEW
    fail = false; h.api.commit(preview); assert.equal(taskCalls, 2); assert.equal(planting.getAttribute(h.C.PIN), h.api.read(garden).current); assert.equal(planting.getAttribute('spacing_cm'), '60'); assert.equal(neighbor.getAttribute(h.C.PIN), base.current); // NEW
    assert.deepEqual([planting.geometry.x, planting.geometry.y, planting.geometry.width, planting.geometry.height], rectangle); assert.equal(neighbor.value.outerHTML, neighborText); // NEW
    h.attrs(neighbor, { actual_yield_kg: '1' }); await assert.rejects(h.api.preview(garden, request.id, selected, {}, {}, [neighbor.id]), /already/); // NEW
    assert.equal(h.C.rowByKey(h.api.read(garden), base.current, 'Plants', binding.key).plant_id, binding.key.plant_id); assert.ok(entity); // NEW
}); // NEW

test('an illustrated wishlist item can be reviewed without publishing private stock or retiring unrelated tools', async t => {
    const h = fixture(t);
    h.load('plugins/garden_planner_plugins/Garden_Equipment.js');
    const garden = h.garden('tool-proposal');
    await h.initialize(garden);
    const equipment = h.graph.__trellisEquipment, base = h.api.read(garden);
    const tool = equipment.listPresets().find(item => item.id === 'eq_broadfork');
    Object.assign(tool, { id:'personal_fork', purchaseCost:91, notes:'private note' });
    const taskTypes = h.api.catalog(garden,'task_type_registry_json').items;
    const capabilities = h.api.catalog(garden,'equipment_capability_registry_json').items;
    const candidate = equipment.__test.equipmentCandidate(base, [[tool], taskTypes, capabilities]);
    const proposal = h.api.submit(garden,garden,base,candidate);
    assert.equal(proposal.changes.filter(change=>!change.dependency).length,1);
    assert.ok(!JSON.stringify(proposal).includes('private note'));
    await h.api.commit(await h.api.preview(garden,proposal.id,proposal.changes.filter(change=>!change.dependency).map(change=>change.entityId)));
    const accepted = h.C.catalog(h.api.read(garden),'equipment_inventory_json').items;
    assert.equal(accepted.length,5);
    const fork = accepted.find(item=>item.id===tool.id);
    assert.equal(fork.illustrationId,'broadfork');
    assert.equal(fork.status,undefined);
    assert.equal(fork.purchaseCost,undefined);
    assert.ok(fork.relevantTaskTypes.includes('aeration'));
});

test('standalone irrigation counts and installation changes stay in the owner record, separate from accepted garden definitions', async t => {
    const h = fixture(t, undefined, {}, true);
    for (const name of ['Trellis_Seeds_Core', 'Trellis_Procurement_Core', 'Trellis_Owner_Workspace_Core', 'Trellis_Owner_Workspace', 'Garden_Irrigation_Planner'])
        h.load('plugins/garden_planner_plugins/' + name + '.js');
    const garden = h.garden('standalone-stock');
    await h.initialize(garden);
    const owner = h.w.TrellisOwnerWorkspace, P = h.w.TrellisProcurementCore;
    const accepted = h.api.catalog(garden, 'irrigation_catalog_json');
    const part = accepted.items.find(row => P.irrigationMaterial(row).unit === 'each');
    const material = P.irrigationMaterial(part);
    const client = await owner.open(h.ui, garden, { detached: true });
    await client.save({ kind: 'procurement', action: 'stock.set', data: { ...material, quantity: 5 } });
    const count = () => owner.irrigationView(h.ui, client, garden).items.get(material.ref).quantity;
    assert.equal(count(), 5);
    const component = h.graph.insertVertex(garden, 'owned-part', '', 50, 50, 150, 34, '');
    h.attrs(component, { irrigation_component: '1', irrigation_catalog_part_id: part.id, irrigation_part_state: 'completed' });
    owner.deriveLocal(h.ui);
    const reopen = async () => (await owner.open(h.ui, garden, { detached: true })).snapshot.procurement.irrigation.items[0].quantity;
    assert.equal(await reopen(), 4);
    h.attrs(component, { irrigation_part_state: 'planned' });
    owner.deriveLocal(h.ui);
    assert.equal(await reopen(), 5);
    assert.deepEqual(h.api.catalog(garden, 'irrigation_catalog_json'), accepted);
    assert.doesNotMatch(garden.getAttribute('irrigation_catalog_json') || '', /stockQuantity|stockState/);
});

test('production equipment defaults capture their dependencies and existing irrigation parts retain saved costs', async t => { // NEW
    const h = fixture(t); for (const name of ['Garden_Equipment.js', 'Garden_Irrigation_Planner.js']) h.load('plugins/garden_planner_plugins/' + name); // NEW
    const garden = h.garden('physical-catalogs'); await h.initialize(garden); const base = h.api.read(garden), equipment = h.api.catalog(garden, 'equipment_inventory_json'); // NEW
    assert.ok(equipment.items.length); assert.ok(equipment.items.every(item => item.status === undefined)); assert.ok(h.api.catalog(garden, 'equipment_capability_registry_json').items.length); // NEW
    const catalog = h.api.catalog(garden, 'irrigation_catalog_json'), part = catalog.items.find(item => item.category !== 'pipe_tubing' && Number(item.cost || item.unitCost) > 0); assert.ok(part); // NEW
    const component = h.graph.insertVertex(garden, 'saved-part', '', 50, 50, 150, 34, ''); h.attrs(component, { irrigation_component: '1', irrigation_catalog_part_id: part.id, [h.C.PIN]: base.current }); // NEW
    const changed = h.C.clone(catalog); changed.items.find(item => item.id === part.id).cost = 999; changed.items.find(item => item.id === part.id).unitCost = 999; // NEW
    const candidate = h.C.putCatalog(base, 'irrigation_catalog_json', changed), request = h.api.submit(garden, garden, base, candidate); h.api.commit(await h.api.preview(garden, request.id, request.changes.filter(item => !item.dependency).map(item => item.entityId))); // NEW
    const cost = h.graph.__trellisIrrigationPlanner.__test.partCostForReport(garden, h.api.catalog(garden, 'irrigation_catalog_json'), { partIds: [part.id], componentCellIds: [component.id] }, part.id); // NEW
    assert.equal(cost, Number(part.cost || part.unitCost)); assert.equal(h.api.catalog(garden, 'irrigation_catalog_json').items.find(item => item.id === part.id).cost, 999); // NEW
}); // NEW

test('the send dialog targets another cached page without selecting it and marks that page for serialization', async t => { // NEW
    const h = fixture(t), source = h.garden('page-source'); await h.initialize(source); const sourcePage = { id: 'source-page', root: h.model.getRoot() }, targetPage = { id: 'target-page', root: new h.w.mxGraphModel().getRoot(), getName: () => 'Other page' }; // NEW
    h.ui.currentPage = sourcePage; h.ui.pages = [sourcePage, targetPage]; const target = new h.w.mxCell(); target.id = 'page-target'; h.attrs(target, { garden_module: '1', label: 'Other garden', trellis_owner_user_id: 'owner', [h.C.ATTR]: source.getAttribute(h.C.ATTR) }); targetPage.root.children[0].insert(target); // NEW
    const base = h.api.read(source); await h.api.putDraft(source, base, changed(h.C, base, { spacing_cm: 123 })); const panel = h.w.document.createElement('div'); h.w.document.body.appendChild(panel); await h.api.renderChanges(panel, {scopeCell: source});
    const recipients = panel.querySelector('[aria-label="Receiving gardens"]');
    for (const box of recipients.querySelectorAll('input')) if (box.checked !== box.parentNode.textContent.includes('Other garden')) box.click();
    [...panel.querySelectorAll('button')].find(button => button.textContent === 'Send proposal to selected gardens').click();
    await until(() => !!target.getAttribute(h.C.PROPOSALS)); assert.equal(h.ui.currentPage, sourcePage); assert.equal(targetPage.needsUpdate, true); assert.equal(h.api.messages(target).requests[0].target.pageId, 'target-page'); assert.equal(h.api.messages(source).requests.length, 0); // NEW
}); // NEW

/** Verified policy updates for the same user must not invalidate a city's in-flight reference handle. */ // NEW
test('same-user policy revalidation retains captured reference views while actor changes release them', async t => { // NEW
    const h = fixture(t), garden = h.garden('reference-lifecycle'); await h.initialize(garden); const context = h.api.sqlContext(garden), { dbId } = await context.bridge.open('', { readOnly: true }); // NEW
    h.w.dispatchEvent(new h.w.CustomEvent('trellisUsersSessionChanged')); const result = await context.bridge.query(dbId, 'SELECT * FROM Cities ORDER BY city_name', []); assert.ok(result.rows.length); // NEW
    h.attrs(garden, { trellis_owner_user_id: 'new-owner' }); h.w.dispatchEvent(new h.w.CustomEvent('trellisUsersSessionChanged')); await assert.rejects(context.bridge.query(dbId, 'SELECT * FROM Cities', []), /garden or active user changed/); // CHANGE: same-actor scope revocation still closes read handles.
    h.attrs(garden, { trellis_owner_user_id: 'owner' }); const next = h.api.sqlContext(garden), opened = await next.bridge.open('', { readOnly: true }); h.user.id = 'viewer'; h.w.dispatchEvent(new h.w.CustomEvent('trellisUsersSessionChanged')); await assert.rejects(next.bridge.query(opened.dbId, 'SELECT * FROM Cities', []), /garden or active user changed/); // NEW
}); // NEW


test('equipment recommendations keep accepted consumer pins isolated from private drafts and later acceptance', async t => { // NEW
    const h = fixture(t); h.load('plugins/garden_planner_plugins/Garden_Equipment.js'); // NEW
    const garden = h.garden('equipment-pins'); await h.initialize(garden); // NEW
    const equipment = h.graph.__trellisEquipment, base = h.api.read(garden), inventory = equipment.readEquipmentInventory(garden); // NEW
    const pruners = inventory.find(item => item.id === 'eq_bypass_pruners'); assert.ok(pruners); // NEW
    pruners.status = 'owned'; h.attrs(garden, { equipment_inventory_json: JSON.stringify({ version: 1, items: inventory }) }); // CHANGE: supply this historical operational fixture explicitly; definition publication cannot create an owned tool.
    const source = h.graph.insertVertex(garden, 'pinned-source', '', 0, 0, 100, 100, ''); // NEW
    h.attrs(source, { tiler_group: '1', plant_id: '1', plant_count: '20', [h.C.PIN]: base.current }); // NEW
    const task = h.graph.insertVertex(garden, 'pinned-task', '', 0, 0, 100, 50, ''); // NEW
    h.attrs(task, { task_type_id: 'pruning', linkedTo: source.id, task_quantity_basis: 'plants', task_quantity_value: '20', task_equipment_ids: JSON.stringify([pruners.id]), task_estimated_hours: '8' }); // NEW
    const before = equipment.recommendForTask(task, garden).estimate.estimatedHours; // NEW
    const edited = equipment.readEquipmentInventory(garden); edited.find(item => item.id === pruners.id).efficiencyEffects[0].multiplier = 0.4; // NEW
    equipment.writeEquipmentInventory(garden, edited); // NEW
    assert.equal(equipment.recommendForTask(task, garden).estimate.estimatedHours, before); // NEW
    const draft = h.api.getDraft(garden); assert.ok(draft); // NEW
    const preview = equipment.recommendForTask(task, garden, { inventory: h.api.catalog(garden, 'equipment_inventory_json', { draft: true }).items, draftPreview: true }); // NEW
    assert.ok(preview.estimate.estimatedHours < before); assert.equal(task.getAttribute('task_estimated_hours'), '8'); // NEW
    const request = h.api.submit(garden, garden, draft.base, draft.candidate); // NEW
    h.api.commit(await h.api.preview(garden, request.id, request.changes.filter(item => !item.dependency).map(item => item.entityId))); // NEW
    assert.equal(equipment.recommendForTask(task, garden).estimate.estimatedHours, before); // NEW
    const currentTask = h.graph.insertVertex(garden, 'current-task', '', 0, 0, 100, 50, ''); // NEW
    h.attrs(currentTask, { task_type_id: 'pruning', task_quantity_basis: 'plants', task_quantity_value: '20', task_equipment_ids: JSON.stringify([pruners.id]) }); // NEW
    assert.ok(equipment.recommendForTask(currentTask, garden).estimate.estimatedHours < before); // NEW
}); // NEW

test('legacy task-type links convert without writes and accepted empty links do not change pinned consumers', async t => { // NEW
    const h = fixture(t); h.load('plugins/garden_planner_plugins/Garden_Equipment.js'); // NEW
    const garden = h.garden('legacy-equipment-links'); await h.initialize(garden); const equipment = h.graph.__trellisEquipment; // NEW
    const base = h.api.read(garden), definitions = h.C.catalog(base, 'equipment_inventory_json'); // NEW
    definitions.items.forEach(item => { delete item.taskTypeLinksVersion; if (item.id === 'eq_bypass_pruners') item.relevantTaskTypes = []; }); // NEW
    const legacy = h.C.putCatalog(base, 'equipment_inventory_json', definitions), request = h.api.submit(garden, garden, base, legacy); // NEW
    h.api.commit(await h.api.preview(garden, request.id, request.changes.filter(item => !item.dependency).map(item => item.entityId))); // NEW
    const pin = h.api.read(garden).current, source = h.graph.insertVertex(garden, 'legacy-pin-source', '', 0, 0, 100, 100, ''); // NEW
    h.attrs(source, { tiler_group: '1', plant_count: '20', [h.C.PIN]: pin }); // NEW
    const task = h.graph.insertVertex(garden, 'legacy-pin-task', '', 0, 0, 100, 50, ''); // NEW
    h.attrs(task, { linkedTo: source.id, task_type_id: 'pruning', task_quantity_basis: 'plants', task_quantity_value: '20', task_equipment_ids: '["eq_bypass_pruners"]', task_estimated_hours: '8' }); // NEW
    const acceptedBefore = garden.value.outerHTML, storedTask = task.value.outerHTML; // NEW
    const recommendation = equipment.recommendForTask(task, garden); // NEW
    assert.ok(recommendation.candidates.some(item => item.equipment.id === 'eq_bypass_pruners')); // NEW
    assert.equal(recommendation.context.inventory.find(item => item.id === 'eq_bypass_pruners').taskTypeLinksVersion, 1); // NEW
    assert.equal(garden.value.outerHTML, acceptedBefore); assert.equal(task.value.outerHTML, storedTask); // NEW
    const edited = equipment.readEquipmentInventory(garden); edited.find(item => item.id === 'eq_bypass_pruners').relevantTaskTypes = []; equipment.writeEquipmentInventory(garden, edited); // NEW
    const draft = h.api.getDraft(garden); assert.ok(draft); // NEW
    const preview = equipment.recommendForTask(task, garden, { inventory: h.api.catalog(garden, 'equipment_inventory_json', { draft: true }).items, draftPreview: true }); // NEW
    assert.equal(preview.candidates.some(item => item.equipment.id === 'eq_bypass_pruners'), false); assert.equal(preview.selected[0].relevant, false); // NEW
    assert.ok(equipment.recommendForTask(task, garden).candidates.some(item => item.equipment.id === 'eq_bypass_pruners')); // NEW
    const update = h.api.submit(garden, garden, draft.base, draft.candidate); // NEW
    h.api.commit(await h.api.preview(garden, update.id, update.changes.filter(item => !item.dependency).map(item => item.entityId))); // NEW
    assert.ok(equipment.recommendForTask(task, garden).candidates.some(item => item.equipment.id === 'eq_bypass_pruners')); // NEW
    const current = h.graph.insertVertex(garden, 'empty-links-task', '', 0, 0, 100, 50, ''); h.attrs(current, { task_type_id: 'pruning' }); // NEW
    assert.equal(equipment.recommendForTask(current, garden).candidates.some(item => item.equipment.id === 'eq_bypass_pruners'), false); // NEW
    assert.equal(task.getAttribute('task_estimated_hours'), '8'); // NEW
    const raw = h.C.catalog(h.api.read(garden), 'equipment_inventory_json', pin).items.find(item => item.id === 'eq_bypass_pruners'); // NEW
    assert.equal(raw.taskTypeLinksVersion, undefined); assert.equal(raw.relevantTaskTypes.length, 0); // NEW
}); // NEW

test('series planning recalculates each booking in one undoable model edit', async t => {
    const h = fixture(t); // NEW
    for (const name of ['Garden_Equipment.js', 'Garden_Scheduler_Shared_Core.js', 'Garden_Scheduler_Annual_Core.js', 'Garden_Scheduler_Perennial_Core.js', 'Garden_Scheduler_Dialog.js']) h.load('plugins/garden_planner_plugins/' + name); // NEW
    const garden = h.garden('planning-undo'); await h.initialize(garden); // NEW
    const source = h.graph.insertVertex(garden, 'planning-undo-source', '', 0, 0, 100, 100, ''); // NEW
    h.attrs(source, { tiler_group: '1', plant_id: '1', plant_count: '20', [h.C.PIN]: h.api.read(garden).current, task_template_json: JSON.stringify({ version: 2, rules: [{ id: 'sow', title: 'Sow', startAnchorStage: 'SOW', repeatMode: 'interval' }] }) }); // NEW
    const taskModule = h.graph.insertVertex(null, 'planning-task-module', '', 0, 0, 1000, 1000, ''); h.attrs(taskModule, { task_module: '1' }); // NEW
    const board = h.graph.insertVertex(taskModule, 'planning-board', '', 0, 0, 700, 400, ''); h.attrs(board, { board_key: 'MAIN_KANBAN_BOARD', task_view_mode: 'FULL' }); // NEW
    const lane = h.graph.insertVertex(board, 'planning-lane', '', 0, 0, 200, 300, ''); h.attrs(lane, { lane_key: 'TODO', status: 'TODO' }); // NEW
    const tasks = [0, 1].map(index => { // NEW
        const task = h.graph.insertVertex(lane, 'planning-card-' + index, '', 0, 0, 160, 80, ''); // NEW
        h.attrs(task, { kanban_card: '1', title: 'Sow', linkedTo: source.id, scheduler_rule_id: 'sow', scheduler_task_key: 'sow::' + index, task_type_id: 'direct_sowing', task_planning_override_json: '{}', task_quantity_basis: 'plants', task_quantity_value: '20', start: '2030-04-01', end: '2030-04-02', schedule_start_minute: '480', schedule_duration_minutes: '90' }); // NEW
        return task; // NEW
    }); // NEW
    h.attrs(source, { linkedTo: tasks.map(task => task.id).join(',') }); // NEW
    h.graph.__trellisModules = { findExistingCompanionTask: cell => cell === garden ? taskModule : null }; // NEW
    h.load('plugins/garden_planner_plugins/Garden_Task_Manager.js'); // NEW
    await new Promise(resolve => setTimeout(resolve, 30)); // NEW: settle initial board repair before measuring the planning command.
    h.undoManager.clear(); // NEW
    const bookings = tasks.map(task => ({ parent: task.parent, x: task.geometry.x, y: task.geometry.y, width: task.geometry.width, height: task.geometry.height, start: task.getAttribute('schedule_start_minute'), duration: task.getAttribute('schedule_duration_minutes') })); // NEW
    const before = source.getAttribute('task_template_json'); // NEW
    const saving = h.graph.__trellisTaskManager.applyTaskPlanningChange(tasks[0], { taskTypeId: 'pruning', equipmentIds: [] }, 'series');
    // Simulate the encoder replacing native XML while the scheduler resolves the source template.
    for (const cell of [source, ...tasks]) cell.value = cell.value.cloneNode(true);
    await saving;
    await new Promise(resolve => setTimeout(resolve, 30)); // NEW: metadata changes must not queue a later schedule repair.
    tasks.forEach((task, index) => assert.deepEqual({ parent: task.parent, x: task.geometry.x, y: task.geometry.y, width: task.geometry.width, height: task.geometry.height, start: task.getAttribute('schedule_start_minute'), duration: task.getAttribute('schedule_duration_minutes') }, { ...bookings[index], duration: '105' }));
    assert.equal(JSON.parse(source.getAttribute('task_template_json')).rules[0].taskTypeId, 'pruning'); // NEW
    assert.ok(tasks.every(task => task.getAttribute('task_type_id') === 'pruning')); // NEW
    for (const task of tasks) assert.equal(task.getAttribute('start'), '2030-04-01'); // NEW
    h.undoManager.undo(); assert.equal(source.getAttribute('task_template_json'), before); assert.ok(tasks.every(task => task.getAttribute('task_type_id') === 'direct_sowing')); // NEW
    assert.ok(tasks.every(task => task.getAttribute('schedule_duration_minutes') === '90'));
    h.undoManager.redo(); assert.ok(tasks.every(task => task.getAttribute('task_type_id') === 'pruning')); // NEW
    assert.ok(tasks.every(task => task.getAttribute('schedule_duration_minutes') === '105'));
}); // NEW


test('named recipe defaults resolve by method, stage and variety without changing planting snapshots', async t => { // CHANGE
    const h = await recipeManagementFixture(t), library = h.library, context = { plantId: h.recipe.plantId, varietyId: null, methodId: h.recipe.methodIds[0], growthStageKey: 'mature' }; // CHANGE
    const standard = await library.save(h.garden, h.recipe, 'null'), heavy = await library.save(h.garden, { ...h.recipe, name: 'Heavy feeder care' }, 'null'); // CHANGE
    const options = await library.options(h.garden, context.plantId), varietyId = Number(options.varieties[0].value); // CHANGE
    assert.equal(library.resolveDefault(h.garden, context).recipe, null); // CHANGE
    await library.setDefault(h.garden, context, standard.id); // CHANGE
    assert.equal(library.resolveDefault(h.garden, { ...context, varietyId }).inherited, true); // CHANGE
    await library.setDefault(h.garden, { ...context, varietyId }, heavy.id); // CHANGE
    assert.equal(library.resolveDefault(h.garden, { ...context, varietyId }).recipe.id, heavy.id); // CHANGE
    await assert.rejects(library.remove(h.garden, heavy.id, JSON.stringify(heavy)), /Clear or reassign/); // CHANGE
    await library.clearDefault(h.garden, { ...context, varietyId }); // CHANGE
    assert.equal(library.resolveDefault(h.garden, { ...context, varietyId }).recipe.id, standard.id); // CHANGE
    const planting = h.graph.insertVertex(h.garden, 'snapshot', '', 0, 0, 20, 20, ''); h.attrs(planting, { task_template_json: JSON.stringify(heavy.template), task_recipe_source_json: JSON.stringify(library.captureSource(h.garden, heavy)) }); // CHANGE
    const snapshot = planting.value.outerHTML; await library.setDefault(h.garden, context, heavy.id); assert.equal(planting.value.outerHTML, snapshot); // CHANGE
    const pin = h.api.read(h.garden).current; await assert.rejects(library.setDefault(h.garden, context, standard.id, 'null'), /changed while/); assert.equal(h.api.read(h.garden).current, pin); // CHANGE
    const closed = library.open(h.ui, h.garden, { recipeId: heavy.id, context }); await until(() => h.dialogs.at(-1)?.panel.querySelector('[aria-label="Default recipe assignments"]')); // CHANGE
    const panel = h.dialogs.at(-1).panel; assert.equal(panel.querySelector('[aria-label="Recipe name"]').value, heavy.name); assert.match(panel.textContent, /Clear default/); // CHANGE
    [...panel.querySelectorAll('button')].find(button => button.textContent === 'Clear default').click(); await until(() => library.resolveDefault(h.garden, context).recipe === null); // CHANGE
    [...panel.querySelectorAll('button')].find(button => button.textContent === 'Close').click(); await closed; // CHANGE
}); // CHANGE

test('scheduler source recipes remain read-only while imports retain unsaved task inputs and navigation is guarded', async t => { // CHANGE
    let library, saved; const h = await allocationSetupFixture(t, { variety: true, beforeOpen: async setup => { // CHANGE
        setup.load('plugins/garden_planner_plugins/Garden_Task_Recipes.js'); library = setup.w.USL.scheduler.recipeLibrary; // CHANGE
        saved = await library.save(setup.garden, { name: 'Selected care', plantId: setup.plantId, plantName: setup.plant.plant_name, methodIds: ['direct_sow.field'], growthStageKeys: ['mature'], template: await library.defaults(setup.garden, setup.plantId, 'direct_sow.field') }, 'null'); // CHANGE
    } }); // CHANGE
    h.button('Tasks').click(); h.panel.querySelector('[aria-label="Starting recipe"]').click(); // CHANGE
    const choose = name => { const input = [...h.panel.querySelectorAll('input[name="trellis-task-recipe"]')].find(input => input.closest('label').textContent.includes(name)); assert.ok(input, name); input.checked = true; input.dispatchEvent(new h.w.Event('change')); }; // CHANGE
    await selectStartingRecipe(h, saved.name); // CHANGE: initial source replacement follows the same confirmation as ordinary user navigation.
    assert.equal(h.panel.querySelector('[aria-label="Rename recipe"]'), null); assert.equal(h.button('Update recipe'), undefined); assert.match(h.panel.textContent, /Changes affect this planting only/); // CHANGE
    await openAllocationTask(h); const instructions = h.panel.querySelector('[aria-label="Task instructions"]'); instructions.value = 'Unfinished local task instructions'; instructions.dispatchEvent(new h.w.Event('input', { bubbles: true })); // CHANGE
    h.panel.querySelector('[aria-label="Starting recipe"]').click(); h.panel.querySelector('[aria-label="Import recipes…"]').click(); await until(() => h.dialogs.at(-1)?.panel.classList.contains('trellis-task-recipes')); // CHANGE
    const importer = h.dialogs.at(-1).panel; [...importer.querySelectorAll('button')].find(button => button.textContent === 'Close').click(); await until(() => !importer.isConnected); // CHANGE
    assert.equal(h.panel.querySelector('[aria-label="Task instructions"]'), instructions); assert.equal(instructions.value, 'Unfinished local task instructions'); assert.equal(library.read(h.garden).find(recipe => recipe.id === saved.id).template.rules.some(rule => rule.instructions === instructions.value), false); // CHANGE
    h.panel.querySelector('[aria-label="Starting recipe"]').click(); await until(() => [...h.panel.querySelectorAll('input[name="trellis-task-recipe"]')].some(input => input.closest('label').textContent.includes('Built-in tasks'))); choose('Built-in tasks'); await until(() => !h.panel.querySelector('[aria-label="Replace planting tasks"]').hidden); // CHANGE
    const prompt = h.panel.querySelector('[aria-label="Replace planting tasks"]'); [...prompt.querySelectorAll('button')].find(button => button.textContent === 'Cancel').click(); assert.equal(h.panel.querySelector('[aria-label="Task instructions"]'), instructions); // CHANGE
    h.panel.querySelector('.usl-scheduler-footer-actions button:last-child').click(); assert.equal((await h.pending).action, 'cancel'); // CHANGE
}); // CHANGE
/** Cross-project discovery stays cached while import review rechecks source revisions at commit. */ // CHANGE
test('recipe import tree searches local communities and rejects stale sources without partial writes', async t => { // CHANGE
    const h = await recipeManagementFixture(t), saved = await h.library.save(h.garden, h.recipe, 'null'), sourceStore = h.api.read(h.garden), source = { projectKey: 'external-project', diagramId: 'external-diagram', pageId: 'external-page', gardenId: 'source-garden', revision: sourceStore.current }; // CHANGE
    let discoveries = 0, reads = 0, stale = false, changeOnRead = 0; const entry = { source, name: 'South Garden', projectName: 'Community Plot', classification: 'shared', recipes: [saved] }; // CHANGE
    h.w.trellisGardenLibrary = { recipeSources: async () => { discoveries++; return { sources: [entry], errors: [] }; }, recipeSource: async descriptor => { reads++; assert.equal(descriptor.projectKey, source.projectKey); return { ...entry, store: stale || reads === changeOnRead ? h.C.template(sourceStore) : sourceStore }; } }; // CHANGE
    h.w.trellisGardenCommunities = { list: async () => ({ communities: [{ id: 'community-one', name: 'Neighborhood Growers', gardens: [{ diagramId: source.diagramId }] }] }) }; // CHANGE
    const closed = h.library.open(h.ui, h.garden, { mode: 'import' }); await until(() => h.dialogs.at(-1)?.panel.querySelector('.tr-recipe')); // CHANGE
    const panel = h.dialogs.at(-1).panel, button = label => [...panel.querySelectorAll('button')].find(button => button.textContent === label), search = panel.querySelector('[aria-label="Search recipes"]'); // CHANGE
    assert.equal(button('import recipes').getAttribute('aria-selected'), 'true'); assert.ok(button('This Garden')); // CHANGE
    assert.match(panel.querySelector('.tr-list').textContent, /Neighborhood Growers.*Community Plot.*South Garden/s); assert.equal(discoveries, 1); // CHANGE
    const community = [...panel.querySelectorAll('details')].find(details => details.querySelector('summary').textContent === 'Neighborhood Growers'); community.open = false; community.dispatchEvent(new h.w.Event('toggle')); // CHANGE
    search.value = 'South Garden'; search.dispatchEvent(new h.w.Event('input')); assert.equal(panel.querySelector('details').open, true); search.value = ''; search.dispatchEvent(new h.w.Event('input')); assert.equal(panel.querySelector('details').open, false); assert.equal(discoveries, 1); // CHANGE
    panel.querySelector('.tr-recipe').click(); await until(() => button('Import to this garden')); assert.equal(panel.querySelector('fieldset').disabled, true); button('Import to this garden').click(); await until(() => button('Import recipe')); // CHANGE
    const before = h.api.read(h.garden).current; panel.querySelector('[aria-label="Copied recipe name"]').value = 'Imported community care'; panel.querySelector('[aria-label="Copied recipe name"]').dispatchEvent(new h.w.Event('input')); // CHANGE
    stale = true; button('Import recipe').click(); await until(() => /source garden changed/i.test(panel.querySelector('.tr-feedback').textContent)); assert.equal(h.api.read(h.garden).current, before); // CHANGE
    stale = false; changeOnRead = reads + 2; button('Import recipe').click(); await until(() => reads === changeOnRead && /source garden changed/i.test(panel.querySelector('.tr-feedback').textContent)); assert.equal(h.api.read(h.garden).current, before); changeOnRead = 0; // CHANGE: a source change during destination validation must also roll back.
    button('Import recipe').click(); await until(() => /Recipe imported\./.test(panel.textContent)); assert.equal(h.library.read(h.garden).length, 2); assert.ok(reads >= 4); assert.equal(h.C.catalog(sourceStore, 'task_recipe_library_json').items.length, 1); // CHANGE
    assert.equal(h.library.listDefaultAssignments(h.garden).length, 0); button('Close').click(); await closed; // CHANGE
}); // CHANGE
/** Project pickers distinguish pages and expose source recipes as read-only until copied locally. */ // CHANGE
test('scheduler picker includes other pages and creates an independent local recipe without changing its source', async t => { // CHANGE
    let library, saved, currentPage, source; const h = await allocationSetupFixture(t, { editDefaults: true, beforeOpen: async setup => { // CHANGE
        library = setup.w.USL.scheduler.recipeLibrary; saved = await library.save(setup.garden, { name: 'Local care', plantId: setup.plantId, plantName: setup.plant.plant_name, methodIds: ['direct_sow.field'], growthStageKeys: ['mature'], growthStageLabels: ['Mature'], template: await library.defaults(setup.garden, setup.plantId, 'direct_sow.field') }, 'null'); // CHANGE
        const original = setup.api.read(setup.garden), otherPage = { getId: () => 'other', getName: () => 'Other page', root: new setup.w.mxGraphModel().getRoot() }; currentPage = { getId: () => 'current', root: setup.model.getRoot() }; setup.ui.currentPage = currentPage; setup.ui.pages = [currentPage, otherPage]; // CHANGE
        source = new setup.w.mxCell(); source.id = setup.garden.id; setup.attrs(source, { garden_module: '1', garden_name: 'Off-page Garden', trellis_owner_user_id: 'owner', [setup.C.ATTR]: JSON.stringify(setup.C.putCatalog(original, 'task_recipe_library_json', { version: 1, items: [{ ...saved, name: 'Off-page care' }] })) }); otherPage.root.children[0].insert(source); // CHANGE
        const unfinished = setup.graph.insertVertex(null, 'unfinished-garden', '', 0, 0, 200, 200, ''); setup.attrs(unfinished, { garden_module: '1', trellis_reference_pending: '1' }); assert.ok(!library.sources(setup.garden).some(entry => entry.garden === unfinished)); // CHANGE
    } }); // CHANGE: capture page and catalog identities before opening the defaults editor.
    h.button('Tasks').click(); h.panel.querySelector('[aria-label="Starting recipe"]').click(); await until(() => [...h.panel.querySelectorAll('input[name=trellis-task-recipe]')].some(input => input.closest('label').textContent.includes('Off-page care'))); // CHANGE
    await selectStartingRecipe(h, 'Off-page care'); // CHANGE
    assert.equal(h.ui.currentPage, currentPage); assert.equal(h.panel.querySelector('[aria-label="Rename recipe"]'), null); assert.equal(h.button('Update recipe'), undefined); assert.equal(h.button('Set as default recipe'), undefined); // CHANGE
    const sourceBefore = source.getAttribute(h.C.ATTR); draftNewRecipe(h, 'Local copied care'); h.button('Save plant defaults').click(); await until(() => !h.panel.isConnected); assert.equal((await h.pending).action, 'preview'); // CHANGE
    const copied = library.read(h.garden).find(recipe => recipe.name === 'Local copied care'); assert.ok(copied); assert.notEqual(copied.id, saved.id); assert.equal(source.getAttribute(h.C.ATTR), sourceBefore); assert.equal(library.listDefaultAssignments(h.garden).length, 0); // CHANGE
}); // CHANGE

test('review acceptance requires a current successful preview and invalidates after edits or model changes', async t => { // CHANGE
    const h = fixture(t), garden = h.garden('context-review'); await h.initialize(garden); const base = h.api.read(garden); h.api.submit(garden, garden, base, changed(h.C, base, { spacing_cm: 145 })); // CHANGE
    const host = h.w.document.createElement('div'); h.w.document.body.append(host); h.api.renderMessages(host, { scopeCell: garden }); // CHANGE
    const button = text => [...host.querySelectorAll('button')].find(value => value.textContent === text), accept = button('Accept preview'); assert.equal(accept.disabled, true); // CHANGE
    button('Preview selected changes').click(); await until(() => !accept.disabled); const check = host.querySelector('input[type="checkbox"]'); check.checked = false; check.dispatchEvent(new h.w.Event('change')); assert.equal(accept.disabled, true); // CHANGE
    check.checked = true; check.dispatchEvent(new h.w.Event('change')); button('Preview selected changes').click(); await until(() => !accept.disabled); // CHANGE
    h.attrs(garden, { label: 'Changed while reviewing' }); assert.equal(accept.disabled, true); // CHANGE
    let release; const original = h.w.trellisReferenceDatabase.request; h.w.trellisReferenceDatabase.request = (method, payload) => method === 'validate' ? new Promise(resolve => { release = async () => resolve(await original(method, payload)); }) : original(method, payload); // CHANGE
    button('Preview selected changes').click(); await until(() => !!release); check.checked = false; check.dispatchEvent(new h.w.Event('change')); await release(); await tick(); assert.equal(accept.disabled, true); // CHANGE
    const dispose = host.__trellisReferenceReviewDispose; host.remove(); await tick(); assert.doesNotThrow(dispose); // CHANGE
}); // CHANGE
test('conflicting reference previews never enable acceptance', async t => { // CHANGE
    const h = fixture(t), garden = h.garden('conflicting-review'); await h.initialize(garden); const base = h.api.read(garden), first = h.api.submit(garden, garden, base, changed(h.C, base, { spacing_cm: 145 })), other = h.api.submit(garden, garden, base, changed(h.C, base, { spacing_cm: 146 })); // CHANGE
    h.api.commit(await h.api.preview(garden, other.id, other.changes.filter(item => !item.dependency).map(item => item.entityId))); // CHANGE
    const host = h.w.document.createElement('div'); h.w.document.body.append(host); h.api.renderMessages(host, { scopeCell: garden }); const box = [...host.querySelectorAll('fieldset')].find(box => box.querySelector('button')?.textContent === 'Preview selected changes'); // CHANGE
    const buttons = [...box.querySelectorAll('button')]; buttons.find(button => button.textContent === 'Preview selected changes').click(); await until(() => box.textContent.includes('Choose a value for each overlapping field')); // CHANGE
    assert.equal(buttons.find(button => button.textContent === 'Accept preview').disabled, true); host.remove(); // CHANGE
}); // CHANGE

/** Option 3 commits personal layout drafts without an authored edit, even when the project is read-only. */ // NEW
test('personal garden defaults support Cancel, exact unit conversions and read-only OK without claims', async t => { // NEW
    const h=settingsFixture(t), garden=h.garden('personal-drafts'), city=await h.initialize(garden); h.w.TrellisProjectLocation.write(h.ui,h.w.TrellisProjectLocation.capture(city.city_id,h.api.read(garden))); h.file.isEditable=() => false; h.graph.__trellisUsers.canEditCell=() => false;
    const xml=() => h.w.mxUtils.getXml(h.ui.getXmlFileData()), before=xml(), claims=[]; h.w.Trellis.sharing={registerObjectForm(spec) {return {commit:options => {claims.push(spec.targets());return spec.save(options);},dispose(){},complete(){}};}}; h.undoManager.clear(); let changes=0; h.model.addListener(h.w.mxEvent.CHANGE,() => changes++); // NEW
    await h.graph.__trellisSettings.open({tab:'garden',garden}); let panel=h.dialogs.at(-1).panel; panel.querySelector('[data-trellis-quickstart=settings-bed-width]').value='2.4'; [...panel.querySelectorAll('button')].find(button => button.textContent==='Cancel').click(); assert.equal(h.w.TrellisPreferences.gardenDefaults(h.ui,garden).default_bed_width_cm,100); // NEW
    await h.graph.__trellisSettings.open({tab:'garden',garden}); panel=h.dialogs.at(-1).panel; panel.querySelector('[data-trellis-quickstart=settings-bed-width]').value='2.4'; displayUnits(h).value='imperial'; displayUnits(h).value='metric'; displayUnits(h).value='imperial'; panel.querySelector('[data-trellis-quickstart=settings-save]').click(); await until(() => !panel.isConnected, () => panel.textContent); // CHANGE
    assert.equal(h.w.TrellisPreferences.gardenDefaults(h.ui,garden).default_bed_width_cm,240); assert.equal(xml(),before); assert.equal(changes,0); assert.equal(h.undoManager.canUndo(),false); assert.equal(claims.length,1); assert.equal(claims[0].length,0); // NEW
}); // NEW

test('Garden partial success retains the failed personal draft and retry never repeats the shared edit', async t => { // NEW
    const h=settingsFixture(t), garden=h.garden('partial-drafts'), city=await h.initialize(garden); h.w.TrellisProjectLocation.write(h.ui,h.w.TrellisProjectLocation.capture(city.city_id,h.api.read(garden))); await h.graph.__trellisSettings.open({tab:'garden',garden}); const panel=h.dialogs.at(-1).panel, name=[...panel.querySelectorAll('label')].find(label => label.textContent==='Garden name:').parentElement.querySelector('input'); name.value='Saved shared name'; panel.querySelector('[data-trellis-quickstart=settings-bed-width]').value='2.4'; // NEW
    const bucket=h.w.TrellisPreferences.install(h.ui).bucket('garden-creation',[garden.id],{cell:garden}), original=h.w.Storage.prototype.setItem; h.w.Storage.prototype.setItem=function(key,value) { if (key===bucket.key('default_bed_width_cm')) throw new Error('Injected preference quota'); return original.call(this,key,value); }; h.undoManager.clear(); const save=panel.querySelector('[data-trellis-quickstart=settings-save]'); save.click(); await until(() => /Shared garden changes saved/.test(panel.textContent)); // NEW
    assert.equal(garden.getAttribute('garden_name'),'Saved shared name'); assert.match(h.file.data, /Saved shared name/); assert.equal(h.file.saves,1); assert.equal(h.undoManager.history.length,1); assert.equal(panel.querySelector('[data-trellis-quickstart=settings-bed-width]').value,'2.4'); assert.equal(bucket.read('default_bed_width_cm',100),100); h.w.Storage.prototype.setItem=original; save.click(); await until(() => !panel.isConnected, () => panel.textContent); assert.equal(h.undoManager.history.length,1); assert.equal(bucket.read('default_bed_width_cm',100),240); assert.equal(h.file.saves,1, 'personal Retry must not repeat the shared save'); // CHANGE
}); // NEW

/** A failed shared transaction must not repeat already durable personal preferences. */ // NEW
test('Garden shared failure saves personal defaults and retry only applies shared settings', async t => { // NEW
    const h=settingsFixture(t), garden=h.garden('shared-failure'), city=await h.initialize(garden); h.w.TrellisProjectLocation.write(h.ui,h.w.TrellisProjectLocation.capture(city.city_id,h.api.read(garden))); await h.graph.__trellisSettings.open({tab:'garden',garden}); const panel=h.dialogs.at(-1).panel; // NEW
    [...panel.querySelectorAll('label')].find(label => label.textContent==='Garden name:').parentElement.querySelector('input').value='Retry shared name'; panel.querySelector('[data-trellis-quickstart=settings-bed-width]').value='2.4'; // NEW
    const context=h.graph.__trellisEditContext, original=context.apply, storage=h.w.Storage.prototype, setItem=storage.setItem; let writes=0; storage.setItem=function(key,value) { if (key.includes('garden-creation')) writes++; return setItem.call(this,key,value); }; // NEW
    context.apply=() => {throw new Error('Injected shared failure');}; const save=panel.querySelector('[data-trellis-quickstart=settings-save]'); save.click(); await until(() => /Your layout defaults saved/.test(panel.textContent)); assert.equal(garden.getAttribute('garden_name'),'shared-failure'); assert.equal(h.w.TrellisPreferences.gardenDefaults(h.ui,garden).default_bed_width_cm,240); const savedWrites=writes; // NEW
    context.apply=original; save.click(); await until(() => !panel.isConnected, () => panel.textContent); assert.equal(garden.getAttribute('garden_name'),'Retry shared name'); assert.equal(writes,savedWrites); storage.setItem=setItem; // CHANGE
}); // NEW

test('native graph disposal releases captured reference views and rejects new contexts', async t => { // NEW
    const h = fixture(t, undefined, {}, true), garden = h.garden('dispose-references'); await h.initialize(garden); // NEW
    const context = h.api.sqlContext(garden); context.guard(); h.graph.destroy(); // NEW
    assert.throws(() => context.guard(), /Reopen this dialog/); // CHANGE: release uses the existing captured-context diagnostic. // NEW
    assert.throws(() => h.api.sqlContext(garden), /closed|disposed/i); // NEW
}); // NEW

for (const rejected of [false, true]) test('queued Settings template-list completion cannot mount after native destruction; rejects: ' + rejected, async t => { // NEW
    const h = settingsFixture(t), garden = h.garden('disposed-template-list'); let release, entered; // NEW
    const started = new Promise(resolve => { entered = resolve; }), pending = new Promise((yes, no) => { release = rejected ? no : yes; }); // NEW
    h.api.templates = () => { entered(); return pending; }; const outside = h.w.document.createElement('input'); h.w.document.body.append(outside); outside.focus(); // NEW
    h.graph.fireEvent(new h.w.mxEventObject('usl:gardenModuleNeedsSettings', 'cell', garden)); await started; h.graph.destroy(); release(rejected ? Error('obsolete template failure') : []); // NEW
    for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve)); // NEW
    assert.equal(h.dialogs.length, 0); assert.equal(h.w.document.activeElement, outside); assert.deepEqual(h.errors, []); // NEW
}); // NEW
