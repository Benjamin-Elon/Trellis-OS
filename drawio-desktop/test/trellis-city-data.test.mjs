/** Provider, parity, cancellation and real-SQL city-generation coverage. */ // NEW
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url'; // NEW
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { JSDOM } from 'jsdom';
import { cityHistoryWindow, summarizeMonthly, summarizeFrost, createCityDataService } from '../src/main/trellis-city-data-service.js';
import { materialize, snapshotDatabase, referenceCore as C } from '../src/main/trellis-reference-database.js';

const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/city-data-monthly.json', import.meta.url)));
const today = new Date('2026-11-25T12:00:00Z'), window = cityHistoryWindow(3, today);
const city = { city_name: 'Vancouver', country_name: 'Canada', country_code: 'CA', region_name: 'British Columbia', region_code: 'BC', latitude: 49.28, longitude: -123.12, timezone: 'America/Vancouver' };
const webapp = new URL('../drawio/src/main/webapp/', import.meta.url);
function monthlyPayload() {
    const parameter = { T2M: {}, T2M_MIN: {}, T2M_MAX: {}, PRECTOTCORR: {} };
    for (let y = fixture.startYear; y <= fixture.endYear; y++) for (let m = 1; m <= 12; m++) {
        const key = `${y}${String(m).padStart(2, '0')}`;
        for (const [field, value] of [['T2M', fixture.mean[m - 1]], ['T2M_MIN', fixture.low[m - 1]], ['T2M_MAX', fixture.high[m - 1]], ['PRECTOTCORR', fixture.precipitation]]) parameter[field][key] = value;
    }
    return { properties: { parameter } };
}
function dailyPayload(value = day => day.endsWith('04-01') || day.endsWith('10-01') ? -1 : 10) {
    const time = [], temperature_2m_min = [];
    for (let t = Date.parse(window.startDate); t <= Date.parse(window.endDate); t += 86400000) { const day = new Date(t).toISOString().slice(0, 10); time.push(day); temperature_2m_min.push(value(day)); }
    return { daily: { time, temperature_2m_min } };
}
function forecastPayload() { return { daily: { time: ['2026-11-25', '2026-11-26'], temperature_2m_min: [2, 3], temperature_2m_max: [8, 9], precipitation_sum: [1, 0], rain_sum: [1, 0] } }; }
function identities(key = '') {
    let session = { identityId: 'alice', generation: 1 }; const listeners = [];
    return { session: () => session, requireReadySession: async () => session, cityDataKey: async () => key, onChange: fn => listeners.push(fn), change(next) { session = next; listeners.forEach(fn => fn(next)); } };
}
function service(t, overrides = {}, key = '') {
    const identity = identities(key), calls = [];
    const fetcher = async (url, init) => {
        calls.push({ url, init }); const host = new URL(url).hostname;
        if (overrides[host]) return overrides[host](url, init);
        const payload = host === 'power.larc.nasa.gov' ? monthlyPayload() : host === 'archive-api.open-meteo.com' ? dailyPayload() : host === 'api.open-meteo.com' ? forecastPayload() : host === 'api.openai.com' ? { output_text: JSON.stringify({ is_major_city: 1, climate_band: 'temperate' }) } : { results: [{ name: 'Vancouver', country: 'Canada', country_code: 'CA', admin1: 'British Columbia', latitude: 49.28, longitude: -123.12, timezone: 'America/Vancouver' }, { name: 'Vancouver', country: 'United States', country_code: 'US', admin1: 'Washington', latitude: 45.63, longitude: -122.67, timezone: 'America/Los_Angeles' }] };
        return new Response(JSON.stringify(payload));
    };
    const value = createCityDataService({ identities: identity, fetcher, now: () => today, readConfig: async () => ({ openai_model: 'configured-model', openai_reasoning_effort: 'medium' }) });
    t.after(() => value.cancel('renderer')); return { value, identity, calls };
}
const generate = f => f.value.request('renderer', 'generate', { requestId: 'request-1', location: city, historyYears: 3 });

test('explicit Photon lookup filters bad points, deduplicates and makes one bounded request',async t=>{ // NEW
    const point={geometry:{type:'Point',coordinates:[-122.65,49.1]},properties:{street:'Cedar Lane',housenumber:'42',city:'Langley',country:'Canada'}};
    const f=service(t,{'photon.komoot.io':()=>Response.json({features:[null,point,point,{...point,geometry:{type:'Point',coordinates:[-200,42]}}]})});
    const payload={query:'42 Cedar Lane & Park',requestId:'manual'};
    const {matches}=await f.value.request('renderer','address',payload);
    assert.equal(matches.length,1);
    assert.equal(matches[0].label,'42 Cedar Lane, Langley, Canada');
    assert.equal(new URL(f.calls[0].url).searchParams.get('q'),payload.query);
    await assert.rejects(f.value.request('renderer','address',payload),/Wait/);
    assert.equal(f.calls.length,1);
});

test('automatic climate uses ten full POWER years and never sends an address, exact point or key',async t=>{ // NEW
    const parameter={T2M:{},T2M_MIN:{},T2M_MAX:{},PRECTOTCORR:{}}, daily={};
    for(let date=Date.UTC(2016,0,1);date<Date.UTC(2026,0,1);date+=86400000){
        const day=new Date(date).toISOString().slice(0,10).replaceAll('-',''), m=day.slice(0,6);
        daily[day]=day.endsWith('0401') || day.endsWith('1001') ? -1 : 8;
        parameter.T2M[m]=10;parameter.T2M_MIN[m]=5;parameter.T2M_MAX[m]=15;parameter.PRECTOTCORR[m]=1;
    }
    const f=service(t,{'power.larc.nasa.gov':url=>Response.json({properties:{parameter:url.includes('/daily/') ? {T2M_MIN:daily} : parameter}})},'must-not-use');
    const result=await f.value.request('renderer','climate',{requestId:'garden',lat:49.1255,lng:-122.6221,address:'Private'});
    assert.equal(f.calls.length,2);
    for (const {url} of f.calls) {
        assert.equal(new URL(url).hostname,'power.larc.nasa.gov');
        assert.equal(new URL(url).searchParams.get('latitude'),'49.1');
        assert.doesNotMatch(url,/Private|6221|must-not-use/);
    }
    assert.equal(result.monthly.length,120);
    assert.equal(result.city.last_spring_frost_doy,91);
    assert.equal(result.city.first_fall_frost_doy,274);
    assert.equal(result.provenance.history.startYear,2016);
    // NEW: materialize the actual generated city and all weather foreign keys in the shipped SQL schema.
    const fixture=sqlFixture(t), dom=new JSDOM('',{runScripts:'outside-only'});
    t.after(()=>dom.window.close());
    for (const name of ['trellis-reference-core','trellis-project-location'])
        dom.window.eval(fs.readFileSync(new URL('js/'+name+'.js',webapp),'utf8'));
    const L=dom.window.TrellisProjectLocation;
    const capture=L.generated(fixture.store(),result,{label:'Private',city:'Town',country:'Canada'});
    const reloaded=L.validateRecord(JSON.parse(JSON.stringify(L.record(capture))));
    const db=materialize(Sqlite,reloaded.references,reloaded.referenceId);
    t.after(()=>db.close());
    assert.equal(db.prepare('SELECT COUNT(*) n FROM CityWeatherMonthly JOIN Cities USING(city_id)').all()[0].n,120);
    assert.doesNotMatch(JSON.stringify(capture),/Private/);
});

test('history uses only the selected complete years, including January boundaries', () => {
    for (const years of [3, 5, 10]) { const range = cityHistoryWindow(years, new Date('2026-01-01Z')); assert.equal(range.startYear, 2026 - years); assert.equal(range.endYear, 2025); }
    assert.throws(() => cityHistoryWindow(4), /Choose/);
});
test('NASA calculations match the Python seeder using the same fixture', () => {
    const payload = monthlyPayload(), result = summarizeMonthly(payload, window, today.toISOString(), city.timezone);
    const python = spawnSync(process.env.PYTHON || 'python', ['-c', 'import json,sys; from scripts.trellis_seed.weather import summarize_city_monthly_weather; d=json.load(sys.stdin); row,rows,_=summarize_city_monthly_weather("Vancouver",d["city"],d["payload"],5); print(json.dumps({"city":row,"rows":rows}))'], { cwd: new URL('..', import.meta.url), input: JSON.stringify({ city, payload }), encoding: 'utf8' });
    assert.equal(python.status, 0, python.stderr); const expected = JSON.parse(python.stdout);
    for (const [key, value] of Object.entries(result.fields)) assert.equal(value, expected.city[key], key);
    assert.equal(result.rows.length, 36);
    for (let i = 0; i < result.rows.length; i++) for (const key of ['weather_month', 'temp_min_c', 'temp_max_c', 'temp_mean_c', 'precipitation_mm', 'gdd_base_5c']) assert.equal(result.rows[i][key], expected.rows[i][key], key);
    delete payload.properties.parameter.T2M['202401']; assert.throws(() => summarizeMonthly(payload, window, '', ''), /missing/);
    payload.properties.parameter.T2M['202401'] = -999; assert.throws(() => summarizeMonthly(payload, window, '', ''), /missing/);
});
test('daily frost respects hemisphere, non-leap dates, frost-free and incomplete seasons', () => {
    const payload = dailyPayload(), north = summarizeFrost(payload, window, 49), south = summarizeFrost(payload, window, -35);
    assert.equal(north.fields.last_spring_frost_p50_doy, 91); assert.equal(north.fields.first_fall_frost_p50_doy, 274);
    assert.equal(south.fields.last_spring_frost_p50_doy, 274); assert.equal(south.fields.first_fall_frost_p50_doy, 91);
    const leap = summarizeFrost(dailyPayload(day => day === '2024-02-29' ? -2 : 10), window, 49);
    assert.equal(leap.fields.last_spring_frost_p50_doy, 59); assert.equal(leap.fields.first_fall_frost_p50_doy, null); assert.equal(leap.seasons.spring.frostFree, 2);
    const partial = dailyPayload(); partial.daily.temperature_2m_min[0] = -999; const excluded = summarizeFrost(partial, window, 49); assert.equal(excluded.seasons.spring.incomplete, 1);
    const bad = { daily: { time: ['2025-04-01', '2025-04-01'], temperature_2m_min: [-1, -2] } }; assert.throws(() => summarizeFrost(bad, window, 49), /duplicated/);
    const ordered = summarizeFrost(dailyPayload(day => ['03-10', '04-01', '10-01', '11-01'].some(s => day.endsWith(s)) ? -1 : 10), window, 49).fields;
    assert.ok(ordered.last_spring_frost_p10_doy <= ordered.last_spring_frost_p50_doy && ordered.last_spring_frost_p50_doy <= ordered.last_spring_frost_p90_doy);
});
test('lookup filters country and optional region without silently selecting a match', async t => {
    const f = service(t), result = await f.value.request('renderer', 'lookup', { requestId: 'lookup', city: 'Vancouver', country: 'CA', region: 'BC' });
    assert.equal(result.locations.length, 1); assert.equal(result.locations[0].region_code, 'BC');
    await assert.rejects(f.value.request('renderer', 'lookup', { requestId: 'lookup2', city: 'Vancouver', country: '' }), /city and country/);
    await assert.rejects(f.value.request('renderer', 'read', {}), /Unsupported/);
});
test('generation emits progress and keeps raw history and saved keys private', async t => {
    const f = service(t, {}, 'synthetic-secret'), stages = [];
    const result = await f.value.request('renderer', 'generate', { requestId: 'generate', location: city, historyYears: 3 }, value => stages.push(value));
    assert.equal(result.monthly.length, 36); assert.equal(result.forecast.length, 2); assert.equal(result.city.is_major_city, 1);
    assert.equal(result.provenance.history.endYear, 2025); assert.equal(result.provenance.frostSeasons.spring.complete, 3);
    assert.equal(result.provenance.labelsStatus, 'generated'); assert.equal(result.provenance.openaiModel, 'configured-model'); // NEW
    assert.ok(stages.length >= 4 && stages.every(row => row.requestId === 'generate'));
    const text = JSON.stringify(result); assert.equal(text.includes('synthetic-secret'), false); assert.equal(text.includes('temperature_2m_min'), false); assert.equal(text.includes('2024-02-29'), false);
    const openai = f.calls.find(call => new URL(call.url).hostname === 'api.openai.com'); assert.equal(JSON.parse(openai.init.body).model, 'configured-model'); assert.equal(openai.init.headers.Authorization, 'Bearer synthetic-secret');
});
test('daily, forecast and label failures preserve NASA results with safe warnings', async t => {
    const fail = () => new Response('synthetic-sensitive-provider-error', { status: 401 });
    const f = service(t, { 'archive-api.open-meteo.com': fail, 'api.open-meteo.com': fail, 'api.openai.com': fail }, 'synthetic-secret'), result = await generate(f);
    assert.equal(result.monthly.length, 36); assert.equal(result.city.last_spring_frost_p50_doy, undefined); assert.deepEqual(result.forecast, []);
    assert.equal(result.provenance.frostStatus, 'unavailable'); assert.equal(result.warnings.length, 4); assert.equal(JSON.stringify(result).includes('synthetic-sensitive'), false);
    const invalid = service(t, { 'power.larc.nasa.gov': () => new Response('{}') }); await assert.rejects(generate(invalid), /NASA/); assert.equal(invalid.calls.length, 1);
});
test('cancellation, renderer scope and profile generation changes reject late results', async t => {
    let release; const f = service(t, { 'power.larc.nasa.gov': () => new Promise(resolve => { release = () => resolve(new Response(JSON.stringify(monthlyPayload()))); }) });
    const work = generate(f); while (!release) await new Promise(resolve => setImmediate(resolve));
    await f.value.request('another-renderer', 'cancel', {}); f.identity.change({ identityId: 'alice', generation: 2 }); release(); await assert.rejects(work, /cancelled|profile/);
    let secondRelease; const g = service(t, { 'power.larc.nasa.gov': () => new Promise(resolve => { secondRelease = () => resolve(new Response(JSON.stringify(monthlyPayload()))); }) });
    const second = generate(g); while (!secondRelease) await new Promise(resolve => setImmediate(resolve));
    await g.value.request('renderer', 'cancel', { requestId: 'request-1' }); secondRelease(); await assert.rejects(second, /cancelled/);
});

/** Real SQLite adapter, matching the constructor contract used by the Electron reference service. */
class Sqlite {
    constructor(filename) { this.db = new DatabaseSync(filename); }
    prepare(sql) { const statement = this.db.prepare(sql); return { all: params => statement.all(...(params || [])), run: params => statement.run(...(params || [])) }; }
    exec(sql) { this.db.exec(sql); }
    close() { this.db.close(); }
    transaction(fn) { return () => { this.db.exec('BEGIN'); try { const value = fn(); this.db.exec('COMMIT'); return value; } catch (error) { this.db.exec('ROLLBACK'); throw error; } }; }
}
function sqlFixture(t) {
    const db = new Sqlite(':memory:'), source = new DatabaseSync(fileURLToPath(new URL('../trellis_database/Trellis_database.sqlite', import.meta.url)), { readOnly: true }); // CHANGE
    for (const table of ['Cities', 'CityWeatherMonthly', 'CityWeatherForecastDaily']) db.exec(source.prepare('SELECT sql FROM sqlite_master WHERE name=?').get(table).sql);
    source.close();
    const snapshot = snapshotDatabase(db); let store = C.capture(snapshot), provenance = {}, fail = false;
    const context = { store, guard() {}, setProvenance(value) { provenance = value; }, bridge: {
        open: async () => ({ dbId: 'private' }), close: async () => {},
        async exec(_id, sql, params) { if (fail && sql.startsWith('INSERT INTO CityWeatherMonthly')) throw new Error('injected weather write failure'); if (/^(BEGIN|COMMIT|ROLLBACK)/.test(sql)) { db.exec(sql); if (sql.startsWith('COMMIT')) store = C.capture(snapshotDatabase(db), store, provenance); } else db.prepare(sql).run(params); }
    } };
    const dom = new JSDOM('', { runScripts: 'outside-only' }); dom.window.eval(fs.readFileSync(new URL('js/trellis-city-data.js', webapp), 'utf8'));
    t.after(() => { db.close(); dom.window.close(); });
    return { db, context, api: dom.window.TrellisCityData, store: () => store, fail: value => { fail = value; } };
}
test('atomic weather saves preserve IDs, prune selected NASA months and keep other providers', async t => {
    const f = sqlFixture(t), result = await generate(service(t));
    f.db.prepare('INSERT INTO Cities(city_id,city_name) VALUES (?,?)').run([7, 'Original']);
    const insert = f.db.prepare('INSERT INTO CityWeatherMonthly(city_id,weather_month,provider,dataset,fetched_at) VALUES (?,?,?,?,?)');
    insert.run([7, '2020-01', 'nasa-power', 'nasa-power-monthly', 'old']); insert.run([7, '2020-01', 'other', 'other', 'old']);
    const write = async () => { f.db.prepare('UPDATE Cities SET city_name=? WHERE city_id=?').run(['Reviewed name', 7]); return { city_id: 7 }; };
    await f.api.saveGenerated(f.context, { city_id: 7 }, result, write); await f.api.saveGenerated(f.context, { city_id: 7 }, result, write);
    assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM CityWeatherMonthly').all()[0].n, 37);
    assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM CityWeatherForecastDaily').all()[0].n, 2);
    assert.equal(f.db.prepare('SELECT city_name FROM Cities WHERE city_id=7').all()[0].city_name, 'Reviewed name');
    assert.ok(Object.values(f.store().revisions).some(rev => rev.provenance.source === 'city-generator'));
    f.fail(true); await assert.rejects(f.api.saveGenerated(f.context, { city_id: 7 }, result, async () => { f.db.prepare('UPDATE Cities SET city_name=? WHERE city_id=7').run(['Must roll back']); return {}; }), /injected/);
    assert.equal(f.db.prepare('SELECT city_name FROM Cities WHERE city_id=7').all()[0].city_name, 'Reviewed name');
    assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM CityWeatherForecastDaily').all()[0].n, 2);
});
test('retired monthly rows remain auditable but are excluded from new climate snapshots and SQL', t => {
    const f = sqlFixture(t); f.db.prepare('INSERT INTO Cities(city_id,city_name) VALUES (?,?)').run([1, 'City']);
    f.db.prepare('INSERT INTO CityWeatherMonthly(city_id,weather_month,provider,dataset,fetched_at,temp_min_c) VALUES (?,?,?,?,?,?)').run([1, '2020-01', 'nasa-power', 'nasa-power-monthly', 'old', -80]);
    const before = C.capture(snapshotDatabase(f.db)), projected = C.project(before), entity = projected.entities.find(row => row.table === 'CityWeatherMonthly');
    const retired = C.retire(before, entity.entityId, true), active = materialize(Sqlite, retired, retired.current); t.after(() => active.close());
    assert.equal(active.prepare('SELECT COUNT(*) AS n FROM CityWeatherMonthly').all()[0].n, 0); assert.equal(C.project(retired).tables.CityWeatherMonthly.length, 1);
    const dom = new JSDOM('', { runScripts: 'outside-only' }); t.after(() => dom.window.close()); dom.window.eval(fs.readFileSync(new URL('js/trellis-reference-core.js', webapp), 'utf8')); dom.window.eval(fs.readFileSync(new URL('js/trellis-project-location.js', webapp), 'utf8'));
    const captured = dom.window.TrellisProjectLocation.capture(1, retired); assert.equal(dom.window.TrellisReferenceCore.project(captured.references).tables.CityWeatherMonthly.length, 0);
    assert.equal(C.project(before).tables.CityWeatherMonthly.length, 1);
});

test('editor requires explicit lookup selection and ignores cancelled or stale profile results', async t => { // NEW
    const dom = new JSDOM('<main></main>', { runScripts: 'outside-only' }), w = dom.window; t.after(() => w.close());
    w.eval(fs.readFileSync(new URL('js/trellis-city-data.js', webapp), 'utf8'));
    const container = w.document.querySelector('main'), fields = {}, errors = [], cancelled = []; let resolveGeneration, profileListener, lockListener, version = 1;
    for (const [key, value] of Object.entries({ city_id: 1, ...city, gdd_annual: 100 })) { const field = w.document.createElement('input'); field.value = value; container.appendChild(field); fields[key] = field; }
    w.trellisIdentity = { getSession: async () => ({ identityId: 'alice', generation: 1 }), onStatus: fn => { profileListener = fn; return () => {}; }, onLocked: fn => { lockListener = fn; return () => {}; } };
    w.trellisCityData = { lookup: async () => ({ locations: [city] }), generate: () => new Promise(resolve => { resolveGeneration = resolve; }), cancel: async value => { cancelled.push(value); }, onProgress: () => () => {} };
    const read = () => Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, ['city_id', 'latitude', 'longitude', 'gdd_annual'].includes(key) ? Number(value.value) : value.value]));
    const button = (text, fn) => { const el = w.document.createElement('button'); el.textContent = text; el.addEventListener('click', fn); return el; };
    const api = w.TrellisCityData.installEditor({ container, before: null, context: { store: { schema: { CityWeatherMonthly: { columns: [{ name: 'weather_month' }] }, CityWeatherForecastDaily: { columns: [{ name: 'forecast_date' }] } } }, guard() { if (version !== 1) throw new Error('authority lost'); } }, fields, read, fill: row => { for (const [key, value] of Object.entries(row)) if (fields[key]) fields[key].value = value; api.load(); }, existingId: () => null, button, showError: value => errors.push(value) });
    t.after(() => api.dispose()); api.load(); await new Promise(resolve => setImmediate(resolve));
    const find = [...container.querySelectorAll('button')].find(node => node.textContent === 'Find city'), generateButton = [...container.querySelectorAll('button')].find(node => node.textContent === 'Generate city data');
    assert.equal(generateButton.disabled, true); find.click(); await new Promise(resolve => setImmediate(resolve)); const matches = container.querySelector('[aria-label="Matching city locations"]'); assert.equal(generateButton.disabled, true);
    matches.value = '0'; matches.dispatchEvent(new w.Event('change')); assert.equal(generateButton.disabled, false);
    profileListener({ session: { identityId: 'alice', generation: 1 } }); assert.equal(generateButton.disabled, false);
    generateButton.click(); await new Promise(resolve => setImmediate(resolve)); [...container.querySelectorAll('button')].find(node => node.textContent === 'Cancel generation').click();
    resolveGeneration({ city: { ...city, gdd_annual: 999 }, monthly: [], forecast: [], warnings: [], provenance: { history: { startYear: 2023, endYear: 2025 } } }); await new Promise(resolve => setImmediate(resolve));
    assert.equal(fields.gdd_annual.value, '100'); assert.equal(cancelled.length, 1);
    generateButton.click(); await new Promise(resolve => setImmediate(resolve)); profileListener({ session: { identityId: 'alice', generation: 2 } });
    resolveGeneration({ city: { ...city, gdd_annual: 999 }, monthly: [], forecast: [], warnings: [], provenance: { history: { startYear: 2023, endYear: 2025 } } }); await new Promise(resolve => setImmediate(resolve));
    assert.equal(fields.gdd_annual.value, '100'); assert.equal(generateButton.disabled, true); assert.equal(cancelled.length, 2); lockListener(); version = 2;
    await assert.rejects(api.save(read(), async () => ({})), /Reopen/); assert.deepEqual(errors, []);
}); // NEW

/** Exercise comparison lifecycle with real controls and controllable generation/save boundaries. */ // NEW
function comparisonFixture(t) { // NEW
    const dom = new JSDOM('<main></main>', { runScripts: 'outside-only' }), w = dom.window, container = w.document.querySelector('main'); // NEW
    const fields = {}, errors = [], writes = []; let request; // NEW
    for (const [key, value] of Object.entries({ city_id: 1, ...city, gdd_annual: 0, gdd_base_c: 5, last_spring_frost_p50_doy: '04-20', first_fall_frost_p50_doy: '', avg_monthly_low_c1: -11.5 })) { // NEW
        const field = w.document.createElement('input'); field.type = ['city_id', 'gdd_annual', 'gdd_base_c', 'avg_monthly_low_c1'].includes(key) ? 'number' : 'text'; // NEW
        field.value = value; field.title = key; field.style.width = '100%'; field.style.boxShadow = 'none'; container.append(field); fields[key] = field; // NEW
    } // NEW
    fields.gdd_annual.setAttribute('aria-describedby', 'existing-help'); // NEW
    const help = w.document.createElement('span'); help.id = 'existing-help'; help.textContent = 'Existing field help'; container.append(help); // NEW
    w.trellisCityData = { lookup: async () => ({ locations: [city] }), generate: () => new Promise((resolve, reject) => { request = { resolve, reject }; }), cancel: async () => {}, onProgress: () => () => {} }; // NEW
    w.eval(fs.readFileSync(new URL('js/trellis-city-data.js', webapp), 'utf8')); // NEW
    const read = () => Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.value])); // NEW
    const button = (text, fn) => { const node = w.document.createElement('button'); node.textContent = text; node.addEventListener('click', fn); return node; }; // NEW
    const context = { guard() {}, store: { schema: { Cities: { columns: [] }, CityWeatherMonthly: { columns: [{ name: 'weather_month' }], pk: [] }, CityWeatherForecastDaily: { columns: [{ name: 'forecast_date' }], pk: [] } } }, bridge: { open: async () => ({ dbId: 'test' }), close: async () => {}, exec: async (_id, sql) => writes.push(sql) } }; // NEW
    const api = w.TrellisCityData.installEditor({ container, before: null, context, fields, read, fill(row) { for (const [key, value] of Object.entries(row)) fields[key].value = value; api.load(); }, existingId: () => 1, button, showError: message => errors.push(message) }); // NEW
    api.load(); t.after(() => { api.dispose(); w.close(); }); // NEW
    const click = text => [...container.querySelectorAll('button')].find(node => node.textContent === text).click(); // NEW
    const settle = () => new Promise(resolve => setImmediate(resolve)); // NEW
    const result = values => ({ city: values, monthly: [], forecast: [], warnings: [], provenance: { history: { startYear: 2023, endYear: 2025 }, fetchedAt: today.toISOString() } }); // NEW
    async function update(values) { click('Update city data'); request.resolve(result(values)); await settle(); } // NEW
    function edit(key, value) { fields[key].value = value; fields[key].dispatchEvent(new w.Event('input')); } // NEW
    return { w, container, fields, api, errors, writes, read, click, settle, result, request: () => request, update, edit }; // NEW
} // NEW

test('canceling city generation releases scheduling before a provider replies', async t => { // NEW
    const f = comparisonFixture(t), scopes = []; // NEW
    f.w.TrellisLoading = { begin() { const scope = { ready: Promise.resolve(), ended: false, finish() { scope.ended = true; return Promise.resolve(); } }; scopes.push(scope); return scope; } }; // NEW
    f.click('Update city data'); await f.settle(); assert.ok(f.request()); assert.equal(scopes.at(-1).ended, false); // NEW
    f.click('Cancel generation'); assert.equal(scopes.at(-1).ended, true); // NEW
    f.request().resolve(f.result({ gdd_annual: 9999 })); await f.settle(); assert.equal(f.fields.gdd_annual.value, '0'); // NEW
}); // NEW

test('city comparisons show changed values in display format and follow manual edits and repeated updates', async t => { // NEW
    const f = comparisonFixture(t), gdd = f.fields.gdd_annual; // NEW
    await f.update({ gdd_annual: 1843, gdd_base_c: 5, last_spring_frost_p50_doy: '04-27', first_fall_frost_p50_doy: '11-26', avg_monthly_low_c1: -9.5 }); // NEW
    const previous = field => field.parentElement.querySelector('span'); // NEW
    assert.equal(previous(gdd).textContent, '0 →'); assert.equal(gdd.type, 'number'); assert.equal(gdd.value, '1843'); // NEW
    assert.equal(previous(f.fields.last_spring_frost_p50_doy).textContent, '04-20 →'); // NEW
    assert.equal(previous(f.fields.first_fall_frost_p50_doy).textContent, '(blank) →'); // NEW
    assert.equal(previous(f.fields.avg_monthly_low_c1).textContent, '-11.5 →'); assert.equal(f.fields.avg_monthly_low_c1.value, '-9.5'); // NEW
    assert.equal(f.fields.gdd_base_c.closest('[data-city-comparison]'), null); assert.equal(f.container.querySelectorAll('[data-city-comparison]').length, 4); // NEW
    assert.equal(previous(gdd).getAttribute('aria-label'), 'Before update: 0.'); // NEW
    assert.equal(gdd.getAttribute('aria-describedby'), `existing-help ${previous(gdd).id}`); assert.equal(f.w.document.getElementById(previous(gdd).id), previous(gdd)); // NEW
    gdd.focus(); f.edit('gdd_annual', '0'); assert.equal(previous(gdd).hidden, true); assert.equal(gdd.dataset.cityGenerated, undefined); // NEW
    assert.equal(gdd.getAttribute('aria-describedby'), 'existing-help'); assert.equal(gdd.title, 'gdd_annual'); assert.equal(gdd.style.boxShadow, 'none'); // NEW
    f.edit('gdd_annual', '1777'); assert.equal(previous(gdd).hidden, false); assert.equal(gdd.dataset.cityGenerated, 'true'); assert.equal(f.w.document.activeElement, gdd); // NEW
    f.edit('gdd_base_c', '6'); assert.equal(f.fields.gdd_base_c.closest('[data-city-comparison]'), null); // NEW
    await f.update({ gdd_annual: 1900 }); assert.equal(previous(gdd).textContent, '1777 →'); assert.equal(f.container.querySelectorAll('[data-city-comparison]').length, 1); // NEW
    assert.equal(f.container.querySelector('[data-city-comparison] [data-city-comparison]'), null); // NEW
    await f.update({ gdd_annual: 1900 }); assert.equal(f.container.querySelector('[data-city-comparison]'), null); // NEW
    assert.equal(gdd.style.width, '100%'); assert.equal(gdd.style.flex, ''); assert.equal(gdd.getAttribute('aria-describedby'), 'existing-help'); // NEW
    assert.deepEqual(f.errors, []); assert.deepEqual(f.writes, []); // NEW
}); // NEW

test('failed and cancelled updates preserve comparisons; only successful saves clear them', async t => { // NEW
    const f = comparisonFixture(t), gdd = f.fields.gdd_annual; await f.update({ gdd_annual: 1843 }); // NEW
    const comparison = gdd.parentElement; f.click('Update city data'); f.request().reject(new Error('Generation unavailable')); await f.settle(); // NEW
    assert.equal(gdd.parentElement, comparison); assert.equal(gdd.value, '1843'); // NEW
    f.click('Update city data'); const cancelled = f.request(); f.click('Cancel generation'); cancelled.resolve(f.result({ gdd_annual: 9999 })); await f.settle(); // NEW
    assert.equal(gdd.parentElement, comparison); assert.equal(gdd.value, '1843'); assert.deepEqual(f.writes, []); // NEW
    await assert.rejects(f.api.save(f.read(), async () => { throw new Error('Save unavailable'); }), /Save unavailable/); // NEW
    assert.equal(gdd.parentElement, comparison); assert.ok(f.writes.includes('ROLLBACK;')); // NEW
    f.edit('gdd_annual', '1800'); const saved = await f.api.save(f.read(), async () => f.read()); // NEW
    assert.equal(saved.gdd_annual, '1800'); assert.ok(f.writes.includes('COMMIT;')); assert.equal(f.container.querySelector('[data-city-comparison]'), null); // NEW
    assert.equal(gdd.parentElement, f.container); assert.equal(gdd.style.width, '100%'); assert.equal(gdd.getAttribute('aria-describedby'), 'existing-help'); // NEW
    assert.equal(gdd.title, 'gdd_annual'); assert.equal(gdd.style.boxShadow, 'none'); f.edit('gdd_annual', '1700'); assert.equal(gdd.dataset.cityGenerated, undefined); // NEW
}); // NEW

test('city comparisons are removed on editor resets and disposal', async t => { // NEW
    for (const reset of ['load', 'history', 'location', 'lookup', 'selection', 'dispose']) await t.test(reset, async t => { // NEW
        const f = comparisonFixture(t); await f.update({ gdd_annual: 1843 }); // NEW
        if (reset === 'load') f.api.load(); // NEW
        if (reset === 'history') f.container.querySelector('[aria-label="City history years"]').dispatchEvent(new f.w.Event('change')); // NEW
        if (reset === 'location') f.edit('city_name', 'Another city'); // NEW
        if (reset === 'lookup' || reset === 'selection') { // NEW
            f.click('Find city'); await f.settle(); // NEW
            if (reset === 'selection') { // NEW
                const matches = f.container.querySelector('[aria-label="Matching city locations"]'); matches.value = '0'; matches.dispatchEvent(new f.w.Event('change')); // NEW
                await f.update({ gdd_annual: 1900 }); matches.dispatchEvent(new f.w.Event('change')); // NEW
            } // NEW
        } // NEW
        if (reset === 'dispose') f.api.dispose(); // NEW
        assert.equal(f.container.querySelector('[data-city-comparison]'), null); assert.equal(f.container.querySelector('[data-city-generated]'), null); // NEW
        assert.equal(f.fields.gdd_annual.getAttribute('aria-describedby'), 'existing-help'); assert.equal(f.fields.gdd_annual.style.width, '100%'); // NEW
    }); // NEW
}); // NEW
