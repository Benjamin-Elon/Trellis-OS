/** Crop provider, Python parity, real SQL atomicity and editor lifecycle coverage. */ // NEW
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { JSDOM } from 'jsdom';
import { createCropDataService, bestFood, foodValues } from '../src/main/trellis-crop-data-service.js';
import { snapshotDatabase } from '../src/main/trellis-reference-database.js';

const core = globalThis.TrellisCropDataCore, contract = globalThis.TrellisCropContract;
const require = createRequire(import.meta.url), { loadSchedulerHooks } = require('./helpers/garden-scheduler-harness.cjs');
const webapp = new URL('../drawio/src/main/webapp/', import.meta.url);
const methods = [{ method_id: 'direct_sow.field', method_category_id: 'direct_sow', method_name: 'Field direct sow', tasks_required_json: '{"prep":true,"sow":true,"thin":true}' }];
function crop(name = 'Mock crop') {
    const row = Object.fromEntries(Object.entries(contract.plantSchema.properties.row.properties).map(([key, schema]) => [key, schema.type === 'string' ? 'N/A' : 10]));
    Object.assign(row, { plant_name: name, abbr: 'MOCK', annual: 1, biennial: 0, perennial: 0, direct_sow: 1, transplant: 0, succession: 1, overwinter_ok: 0, lifespan_years: 1, days_maturity: 55, days_germ: 7, days_transplant: 0, gdd_to_maturity: 760, tbase_c: 5, tmin_c: 0, topt_low_c: 15, topt_high_c: 25, tmax_c: 40, killtemp_c: -5, soil_temp_min_plant_c: 5, default_planting_method: methods[0].method_id, default_planting_method_category: 'direct_sow' });
    return { row, allowed_method_categories: ['direct_sow'], allowed_method_ids: ['direct_sow.field'], nutrition_aliases: [name], growth_stages: [{ stage_key: 'mature', stage_label: 'Mature', gdd_ratio: 1, yield_ratio: 1, spacing_ratio: null, plant_diameter_ratio: null, plant_height_ratio: null, sort_order: 0, active: 1, is_default: 1 }], provenance: { field_sources: [{ field: 'plant_name', source: 'Requested crop; other values are horticultural estimates.' }] } };
}
function bundle(name) { const value = crop(name); return { crop: value, profiles: core.maturityProfiles(value.row), nutrition: null, templates: [], warnings: [], provenance: { generatedAt: '2026-11-26T00:00:00Z', sources: [], notes: '' } }; }
function service(t, options = {}) {
    let session = { identityId: 'alice', generation: 1 }; const listeners = [], calls = [];
    const identities = { session: () => session, requireReadySession: async () => session, cropDataKey: async (_session, provider) => provider === 'openai' ? options.key === undefined ? 'PRIVATE-OPENAI' : options.key : '', onChange: listener => listeners.push(listener) };
    const fetcher = async (url, init) => {
        calls.push({ url, init }); if (options.fetcher) return options.fetcher(url, init);
        if (url.includes('api.nal.usda.gov')) return new Response('{"foods":[]}');
        const request = JSON.parse(init.body), name = request.text.format.name;
        const value = name === 'trellis_crop_row' ? crop() : name === 'trellis_crop_list' ? { crops: ['Kale', 'Chard'] } : name === 'trellis_nutrition_estimate' ? { values: Object.fromEntries(contract.nutrients.map(row => [row.nutrient_key, 1])), source_note: 'Estimated.' } : { rules: JSON.parse(request.input[1].content).rules.map(row => ({ id: row.id, instructions: 'Water gently.', sourceUrls: [], sourceNote: 'Estimate.' })) };
        return new Response(JSON.stringify({ output_text: JSON.stringify(value) }));
    };
    const value = createCropDataService({ identities, fetcher }); t.after(() => value.cancel('renderer'));
    return { value, calls, change(next) { session = next; listeners.forEach(listener => listener()); }, generate: input => value.request('renderer', 'generate', { requestId: 'crop-1', name: 'Mock crop', methods, ...input }) };
}

test('exported contract and deterministic profiles/templates stay in parity with Python', () => {
    const check = spawnSync(process.env.PYTHON || 'python', ['scripts/export-crop-contract.py', '--check'], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
    assert.equal(check.status, 0, check.stderr || check.stdout);
    const data = { row: crop().row, methods };
    const script = 'import sys,json;sys.path.insert(0,"scripts");from trellis_seed.generic_varieties import generic_maturity_varieties_for_plant;from trellis_seed.generator import build_task_template_from_method;v=json.load(sys.stdin);print(json.dumps({"profiles":generic_maturity_varieties_for_plant(v["row"]),"templates":[build_task_template_from_method(m) for m in v["methods"]]}))';
    const result = spawnSync(process.env.PYTHON || 'python', ['-c', script], { cwd: new URL('..', import.meta.url), input: JSON.stringify(data), encoding: 'utf8' }); assert.equal(result.status, 0, result.stderr);
    const expected = JSON.parse(result.stdout);
    assert.deepEqual(core.maturityProfiles(data.row), expected.profiles.map(({ plant_name, ...profile }) => profile));
    assert.deepEqual(core.taskTemplate(methods[0]).rules, expected.templates[0].rules);
    assert.equal(core.round(2.5), 2); assert.equal(core.round(3.5), 4);
});

test('generation returns a complete editable bundle and never exposes credentials', async t => {
    const f = service(t), value = await f.generate({ includeTemplates: true }); core.validateBundle(value, methods);
    assert.equal(value.profiles.length, 5); assert.equal(value.crop.row.plant_name, 'Mock crop'); assert.equal(value.nutrition.values.length, 10); assert.equal(value.templates.length, 1);
    assert.equal(value.templates[0].template.rules[0].instructions, 'Water gently.');
    assert.ok(value.warnings.some(message => message.includes('estimates'))); assert.equal(JSON.stringify(value).includes('PRIVATE-OPENAI'), false);
    assert.equal(value.provenance.linksFetched, false);
});

test('missing keys fail before networking; suggestions require a separate generate request', async t => {
    const missing = service(t, { key: '' }); await assert.rejects(missing.generate(), /API keys/); assert.equal(missing.calls.length, 0);
    const f = service(t); assert.deepEqual(await f.value.request('renderer', 'suggest', { requestId: 'list-1', request: 'Leafy greens' }), { crops: ['Kale', 'Chard'] }); assert.equal(f.calls.length, 1);
});

test('cancel and profile changes reject late provider results', async t => {
    for (const action of ['cancel', 'profile']) {
        let resolve; const f = service(t, { fetcher: () => new Promise(done => { resolve = done; }) }), pending = f.generate();
        while (!resolve) await new Promise(done => setImmediate(done));
        if (action === 'cancel') f.value.cancel('renderer'); else f.change({ identityId: 'bob', generation: 2 });
        resolve(new Response(JSON.stringify({ output_text: JSON.stringify(crop()) }))); await assert.rejects(pending);
    }
});

test('nutrition matching rejects branded and unrelated food; measured units and IDs remain intact', () => {
    const foods = [{ fdcId: 1, description: 'Carrots, raw', dataType: 'Foundation' }, { fdcId: 2, description: 'Kale chips branded', dataType: 'Branded' }, { fdcId: 3, description: 'Kale, raw', dataType: 'Foundation' }];
    assert.equal(bestFood('Kale', 'kale, raw', foods).fdcId, 3);
    assert.deepEqual(foodValues({ foodNutrients: [{ nutrient: { id: 1003, name: 'Protein' }, amount: 2.34567 }] }), { protein_g: 2.3457 });
});

test('optional-stage retries keep reviewed crop fields and do not call crop generation again', async t => { // NEW
    const f = service(t), edited = crop(); edited.row.days_maturity = 99; // NEW
    const value = await f.generate({ crop: edited, only: 'nutrition' }); // NEW
    assert.equal(value.crop.row.days_maturity, 99); assert.ok(value.nutrition); // NEW
    const schemas = f.calls.filter(call => call.init?.body).map(call => JSON.parse(call.init.body).text.format.name); // NEW
    assert.deepEqual(schemas, ['trellis_nutrition_estimate']); // NEW
}); // NEW

test('optional provider failures keep a saveable core bundle and safe warnings', async t => { // NEW
    const f = service(t, { fetcher: async (url, init) => { // NEW
        if (url.includes('api.nal.usda.gov')) return new Response('SECRET-BODY', { status: 403 }); // NEW
        const request = JSON.parse(init.body); // NEW
        return request.text.format.name === 'trellis_crop_row' ? new Response(JSON.stringify({ output_text: JSON.stringify(crop()) })) : new Response('SECRET-BODY', { status: 403 }); // NEW
    } }); // NEW
    const value = await f.generate({ includeTemplates: true }); core.validateBundle(value, methods); // NEW
    assert.equal(value.nutrition, null); assert.equal(value.templates[0].instructionsUnavailable, true); // NEW
    assert.equal(JSON.stringify(value).includes('SECRET-BODY'), false); // NEW
}); // NEW

function database(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-crop-')), filename = path.join(dir, 'catalog.sqlite');
    fs.copyFileSync(new URL('../trellis_database/Trellis_database.sqlite', import.meta.url), filename);
    const db = new DatabaseSync(filename); t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
    const snapshot = snapshotDatabase(db), writes = []; let captures = 0, fail = '';
    const bridge = { resolvePath: async () => ({ dbPath: 'crop-test' }), open: async () => ({ dbId: 'crop-test' }), query: async (_id, sql, params = []) => ({ rows: db.prepare(sql).all(...params) }), exec: async (_id, sql, params = []) => { writes.push(sql); if (fail && sql.includes(fail)) throw new Error('Injected write failure'); db.prepare(sql).run(...params); if (/^COMMIT/.test(sql)) captures++; }, close: async () => ({}) };
    const context = { store: { schema: snapshot.schema }, definitionEditor: true, bridge, guard() {}, setProvenance(value) { context.provenance = value; } };
    return { db, bridge, context, writes, captures: () => captures, fail: value => { fail = value; } };
}

test('selected bundles save atomically, preserve IDs/custom records and rollback all selected crops', async t => {
    const f = database(t), a = { bundle: bundle('Desktop crop A') }, b = { bundle: bundle('Desktop crop B') };
    const [saved] = await core.saveBundles(f.context, [a], methods); assert.ok(saved.plant_id); assert.equal(f.captures(), 1);
    const variety = f.db.prepare('SELECT variety_id FROM PlantVarieties WHERE plant_id = ? ORDER BY variety_id').get(saved.plant_id);
    f.db.prepare('INSERT INTO PlantVarieties(plant_id,variety_name,overrides_json,created_at,updated_at) VALUES(?,?,?,?,?)').run(saved.plant_id, 'Custom cultivar', '{}', 'now', 'now');
    const update = { plantId: saved.plant_id, baseline: JSON.stringify(f.db.prepare('SELECT * FROM Plants WHERE plant_id = ?').get(saved.plant_id)), bundle: bundle('Desktop crop A') }; update.bundle.crop.row.days_maturity = 60;
    await core.saveBundles(f.context, [update], methods);
    assert.equal(f.db.prepare('SELECT variety_id FROM PlantVarieties WHERE plant_id = ? ORDER BY variety_id').get(saved.plant_id).variety_id, variety.variety_id);
    assert.ok(f.db.prepare("SELECT * FROM PlantVarieties WHERE plant_id = ? AND variety_name = 'Custom cultivar'").get(saved.plant_id));
    f.fail('INSERT INTO "PlantGrowthStages"');
    await assert.rejects(core.saveBundles(f.context, [b, { bundle: bundle('Desktop crop C') }], methods), /Injected/);
    assert.equal(f.db.prepare("SELECT count(*) AS n FROM Plants WHERE plant_name IN ('Desktop crop B','Desktop crop C')").get().n, 0);
    f.fail(''); await assert.rejects(core.saveBundles(f.context, [{ bundle: bundle('Desktop crop A') }], methods), /already exists/);
});

test('invalid edits are rejected before SQL begins', async t => {
    const f = database(t), entry = { bundle: bundle('Invalid crop') }; entry.bundle.crop.growth_stages[0].yield_ratio = 0;
    await assert.rejects(core.saveBundles(f.context, [entry], methods), /positive/); assert.equal(f.writes.length, 0);
});

test('generated full bundles capture as valid portable garden reference drafts', async t => { // NEW
    const f = database(t), C = globalThis.TrellisReferenceCore, original = C.capture(snapshotDatabase(f.db)); // NEW
    f.context.store = original; const generated = bundle('Portable desktop crop'); // NEW
    generated.templates = [{ method_id: methods[0].method_id, template: core.taskTemplate(methods[0]) }]; // NEW
    generated.nutrition = { mapping: { fdc_id: null, fdc_description: 'OpenAI estimate', fdc_data_type: 'OpenAI estimate', food_form: 'raw', match_confidence: 'low', match_status: 'pending', source_url: null, source_note: 'Estimate.' }, values: contract.nutrients.map(row => ({ nutrient_key: row.nutrient_key, amount_per_100g: 1, source_fdc_id: null })) }; // NEW
    const [saved] = await core.saveBundles(f.context, [{ bundle: generated }], methods); // NEW
    const candidate = C.capture(snapshotDatabase(f.db), original, { source: 'crop-generator' }); C.validate(candidate); // NEW
    const projected = C.project(candidate); assert.ok(projected.tables.Plants.some(row => row.plant_id === saved.plant_id)); // NEW
    assert.equal(projected.tables.PlantNutritionValues.filter(row => row.plant_id === saved.plant_id).length, 10); // NEW
}); // NEW

async function editorFixture(t, options = {}) { // CHANGE
    const f = database(t); // CHANGE
    if (options.createExisting) { const [saved] = await core.saveBundles(f.context, [{ bundle: bundle('Existing desktop crop') }], methods); options = { mode: 'edit', plantId: saved.plant_id }; } // NEW
    const hooks = loadSchedulerHooks({ dbBridge: f.bridge, referenceScope: { ...f.context, store: { schema: f.context.store.schema } } }); // CHANGE
    const w = hooks.__testWindow, doc = w.document; const errors = [], stack = [];
    w.crypto ||= globalThis.crypto; w.setInterval = setInterval; w.clearInterval = clearInterval;
    for (const file of ['trellis-crop-contract.js', 'trellis-crop-data-core.js', 'trellis-crop-data.js']) {
        const source = fs.readFileSync(new URL('js/' + file, webapp), 'utf8');
        // The scheduler harness exposes its window separately from its VM global.
        const run = new Function('globalThis', source); run(w);
    }
    w.trellisCropData = { suggest: async () => ({ crops: ['Desktop kale', 'Desktop chard'] }), generate: async input => bundle(input.name), cancel: async () => {}, onProgress: () => () => {} };
    const ui = { editor: { graph: hooks.__testGraph }, handleError: error => errors.push(error), showDialog(panel) { stack.push(panel); doc.body.append(panel); ui.dialog = { container: panel }; }, hideDialog() { stack.pop()?.remove(); ui.dialog = null; } };
    const pending = hooks.schedulerApi.openPlantEditorDialog(ui, { mode: 'add', ...options }); // CHANGE
    for (let i = 0; i < 200 && !doc.querySelector('[data-crop-generation]'); i++) await new Promise(resolve => setImmediate(resolve));
    t.after(async () => { ui.hideDialog(); await pending; });
    const button = label => [...doc.querySelectorAll('button')].find(el => el.textContent === label);
    return { ...f, w, doc, ui, pending, button, errors, hooks }; // CHANGE
}

const tick = () => new Promise(resolve => setImmediate(resolve)); // NEW
async function until(predicate) { for (let i = 0; i < 300 && !predicate(); i++) await tick(); assert.ok(predicate(), 'Expected editor state'); } // NEW

test('canceling crop generation releases scheduling before a provider replies', async t => { // NEW
    const f = await editorFixture(t), scopes = []; let reply; // NEW
    f.w.TrellisLoading = { yieldForProgress: () => Promise.resolve(), begin(kind) { const scope = { kind, ready: Promise.resolve(), ended: false, finish() { scope.ended = true; return Promise.resolve(); } }; scopes.push(scope); return scope; } }; // NEW
    f.w.trellisCropData.generate = () => new Promise(resolve => { reply = resolve; }); // NEW
    const basics = [...f.doc.querySelectorAll('.usl-plant-editor-section')].find(section => section.textContent.includes('Basics')); basics.querySelector('input').value = 'Pending provider'; // NEW
    f.button('Generate crop data').click(); await until(() => reply); const active = scopes.findLast(scope => scope.kind === 'crop-generation'); assert.equal(active.ended, false); // NEW
    assert.equal(f.button('Cancel generation').disabled, false); f.button('Cancel generation').click(); await until(() => active.ended); reply(bundle('Pending provider')); await tick(); assert.deepEqual(f.errors, []); // CHANGE
}); // NEW

/** Opt-in visual evidence uses the real editor DOM and current shared surface CSS. */ // NEW
function writeVisual(f, name) { // NEW
    if (!process.env.TRELLIS_CROP_VISUAL) return; // NEW
    const panel = f.doc.querySelector('.usl-plant-editor'), copy = panel.cloneNode(true), fields = panel.querySelectorAll('input,select,textarea'); // NEW
    copy.querySelectorAll('input,select,textarea').forEach((node, index) => { const original = fields[index]; if (node.tagName === 'TEXTAREA') node.textContent = original.value; else if (node.tagName === 'SELECT') [...node.options].forEach(option => option.toggleAttribute('selected', option.value === original.value)); else { node.setAttribute('value', original.value); node.toggleAttribute('checked', original.checked); } }); // NEW
    const cleanup = fs.readFileSync(new URL('plugins/garden_planner_plugins/Trellis_UI_Cleanup.js', webapp), 'utf8'), quote = String.fromCharCode(96); // NEW
    const css = cleanup.slice(cleanup.indexOf('function ensureSurfaceStyles')).split('style.textContent = ' + quote)[1].split(quote + ';')[0]; // NEW
    const dir = new URL('../.test-artifacts/crop-generation/', import.meta.url); fs.mkdirSync(dir, { recursive: true }); // NEW
    for (const theme of ['parchment', 'midnight']) fs.writeFileSync(new URL(`${name}-${theme}.html`, dir), `<!doctype html><html data-trellis-dialog-theme="${theme}"><head><meta charset="utf-8"><style>${css} body{margin:16px;font:13px Arial;background:${theme === 'parchment' ? '#faf7f0' : '#202729'}} .usl-plant-editor{margin:auto;border:1px solid var(--trellis-surface-border);border-radius:6px;max-height:calc(100vh - 32px)!important}</style></head><body>${copy.outerHTML}</body></html>`); // NEW
} // NEW

test('illustration opt-out, failed generation, individual retry and save stay in the editor', async t => {
    const f = await editorFixture(t);
    const requests=[], stored=[];
    const roles=['seedling','growing','harvest','thumbnail'];
    f.w.TrellisCropArt={roles};
    f.w.TrellisCropSheet={split:async (src,n)=>n===1?['retry'] : roles};
    f.w.trellisCropData.illustrate=async input=>{
        requests.push(input);
        if(requests.length===1)throw Error('Image quota');
        return 'sheet';
    };
    f.w.trellisShare={storeCropArtwork: async ({images})=>{stored.push(images);return {}}};
    const basics=[...f.doc.querySelectorAll('.usl-plant-editor-section')].find(section=>section.textContent.includes('Basics'));
    basics.querySelector('input').value='New crop';
    const check = [...f.doc.querySelectorAll('label')].find(el=>el.textContent==='Generate crop illustrations').querySelector('input');
    assert.equal(check.checked,true);
    check.checked=false;
    f.button('Generate crop data').click();
    await until(()=>f.doc.querySelector('[data-crop-generated]'));
    assert.equal(requests.length,0);
    check.checked=true;
    f.button('Generate crop data').click();
    await until(()=>f.doc.body.textContent.includes('Image quota'));
    f.button('Generate illustrations').click();
    await until(()=>f.button('Retry growing'));
    f.button('Retry growing').click();
    await until(()=>requests.length===3 && !f.button('Save plant').disabled);
    assert.equal(requests[2].role,'growing');
    assert.equal(stored.length,0);
    f.button('Save plant').click();
    await f.pending;
    assert.equal(stored[0].growing,'retry');
    assert.equal(stored[0].harvest,'harvest');
});
test('single generation supports editable extras, comparisons and a save through the existing action', async t => { // NEW
    const f = await editorFixture(t); // NEW
    // Resolve the existing bound name control by its label rather than a test-only adapter. // NEW
    const basics = [...f.doc.querySelectorAll('.usl-plant-editor-section')].find(section => section.textContent.includes('Basics')); // NEW
    const plantName = basics.querySelector('input'); plantName.value = 'Desktop single'; // NEW
    f.button('Generate crop data').click(); await until(() => f.doc.querySelector('[data-crop-generated]')); // NEW
    assert.match(f.doc.querySelector('[data-crop-generation] [role=status]').textContent, /Generated/); // NEW
    writeVisual(f, 'single'); // NEW
    const extra = f.doc.querySelector('[data-crop-bundle-review]'); // NEW
    const family = extra.querySelector('[aria-label=family]'); family.value = 'Test family'; family.dispatchEvent(new f.w.document.defaultView.Event('input')); // NEW
    f.button('Save plant').click(); const result = await f.pending; // NEW
    assert.equal(result.plant_name, 'Desktop single'); assert.equal(f.db.prepare('SELECT family FROM Plants WHERE plant_id = ?').get(result.plant_id).family, 'Test family'); // NEW
    assert.equal(f.captures(), 1); // NEW
}); // NEW

test('closing the editor cancels work and rejects late UI results without SQL writes', async t => { // NEW
    const f = await editorFixture(t); let complete, cancelled = 0; // NEW
    f.w.trellisCropData.generate = () => new Promise(resolve => { complete = resolve; }); f.w.trellisCropData.cancel = async () => { cancelled++; }; // NEW
    const basics = [...f.doc.querySelectorAll('.usl-plant-editor-section')].find(section => section.textContent.includes('Basics')); basics.querySelector('input').value = 'Late crop'; // NEW
    f.button('Generate crop data').click(); await until(() => !!complete); f.ui.hideDialog(); await f.pending; complete(bundle('Late crop')); await tick(); // NEW
    assert.equal(cancelled, 1); assert.equal(f.doc.querySelector('[data-crop-generation]'), null); assert.equal(f.writes.length, 0); // NEW
}); // NEW

test('actual editor updates an existing crop through comparison review without changing its ID', async t => { // NEW
    const f = await editorFixture(t, { createExisting: true }), old = f.db.prepare("SELECT * FROM Plants WHERE plant_name='Existing desktop crop'").get(); // NEW
    const check = [...f.doc.querySelectorAll('label')].find(el=>el.textContent==='Generate crop illustrations').querySelector('input');
    assert.equal(check.checked, false);
    let imageRequests = 0;
    f.w.trellisCropData.illustrate = async () => { imageRequests++; };
    f.w.trellisCropData.generate = async input => { const value = bundle(input.name); value.crop.row.days_maturity = 80; return value; }; // NEW
    f.button('Update crop data').click(); await until(() => f.doc.querySelector('[data-crop-generated]')); // NEW
    assert.match(f.doc.querySelector('[data-crop-bundle-review]').textContent, /Before generation/); // NEW
    f.button('Save plant').click(); const saved = await f.pending; // NEW
    assert.equal(imageRequests, 0);
    assert.equal(saved.plant_id, old.plant_id); assert.equal(saved.days_maturity, 80); // NEW
    assert.equal(f.db.prepare('SELECT count(*) AS n FROM Plants WHERE plant_id=?').get(old.plant_id).n, 1); // NEW
}); // NEW

test('nutrition and template controls edit structured extras without JSON or losing provenance', async t => { // NEW
    const f = await editorFixture(t); // NEW
    f.w.trellisCropData.generate = async input => { // NEW
        const value = bundle(input.name); value.nutrition = { mapping: { fdc_id: null, fdc_description: 'OpenAI estimate', fdc_data_type: 'OpenAI estimate', food_form: 'raw', match_confidence: 'low', match_status: 'pending', source_url: null, source_note: 'Estimated raw produce values. '.repeat(6) }, values: [{ nutrient_key: 'protein_g', amount_per_100g: 2, source_fdc_id: null }] }; // NEW
        value.templates = [{ method_id: methods[0].method_id, template: core.taskTemplate(methods[0]) }]; return value; // NEW
    }; // NEW
    const basics = [...f.doc.querySelectorAll('.usl-plant-editor-section')].find(section => section.textContent.includes('Basics')); basics.querySelector('input').value = 'Editable extras crop'; // NEW
    f.button('Generate crop data').click(); await until(() => !!f.doc.querySelector('[aria-label="amount per 100g"]')); // NEW
    const amount = f.doc.querySelector('[aria-label="amount per 100g"]'); amount.value = '3.5'; amount.dispatchEvent(new f.w.document.defaultView.Event('input')); // NEW
    assert.equal(f.doc.querySelector('[aria-label="source note"]').tagName, 'TEXTAREA'); // NEW
    const instructions = f.doc.querySelector('[aria-label=instructions]'); instructions.value = 'Water the seedbed gently.'; instructions.dispatchEvent(new f.w.document.defaultView.Event('input', { bubbles: true })); // NEW
    f.button('Save plant').click(); const saved = await f.pending; // NEW
    assert.equal(f.db.prepare('SELECT amount_per_100g FROM PlantNutritionValues WHERE plant_id=?').get(saved.plant_id).amount_per_100g, 3.5); // NEW
    const template = JSON.parse(f.db.prepare('SELECT template_json FROM PlantTaskTemplates WHERE plant_id=?').get(saved.plant_id).template_json); // NEW
    assert.equal(template.rules[0].instructions, 'Water the seedbed gently.'); assert.equal(template.rules[0].instructionProvenance.status, 'customized'); // NEW
}); // NEW

test('failed editor saves show an inline error, retain review data and can be retried', async t => { // NEW
    const f = await editorFixture(t); // NEW
    const varietyWasDisabled = f.button('Add variety').disabled; // NEW: preserve the manual editor's initial control state.
    const basics = [...f.doc.querySelectorAll('.usl-plant-editor-section')].find(section => section.textContent.includes('Basics')); basics.querySelector('input').value = 'Retry save crop'; // NEW
    f.button('Generate crop data').click(); await until(() => !!f.doc.querySelector('[data-crop-generated]')); // NEW
    assert.equal(f.button('Add variety').disabled, varietyWasDisabled); // CHANGE
    f.fail('INSERT INTO "PlantGrowthStages"'); f.button('Save plant').click(); // NEW
    await until(() => f.doc.querySelector('[role=alert]').textContent.includes('Injected')); // NEW
    assert.ok(f.doc.querySelector('[data-crop-generated]')); assert.equal(f.db.prepare("SELECT count(*) AS n FROM Plants WHERE plant_name='Retry save crop'").get().n, 0); // NEW
    f.fail(''); f.button('Save plant').click(); const saved = await f.pending; assert.equal(saved.plant_name, 'Retry save crop'); // NEW
}); // NEW

test('batch list review preserves per-crop notes and excludes existing crops before provider calls', async t => { // NEW
    const f = await editorFixture(t), called = []; // NEW
    const existing = f.db.prepare('SELECT plant_name FROM Plants LIMIT 1').get().plant_name; // NEW
    f.w.trellisCropData.generate = async input => { called.push(input); return bundle(input.name); }; // NEW
    f.button('Batch').click(); await tick(); f.doc.querySelector('[aria-label="Crop list — one name per line"]').value = `Desktop noted\n${existing}`; // NEW
    f.button('Review crop list').click(); await until(() => f.doc.querySelector('[aria-label="Notes for this crop"]')); // NEW
    const notes = f.doc.querySelector('[aria-label="Notes for this crop"]'); notes.value = 'Harvest baby leaves.'; notes.dispatchEvent(new f.w.document.defaultView.Event('input')); // NEW
    f.button('Generate crops').click(); await until(() => f.button('Save selected (1)') && !f.button('Save selected (1)').disabled); // NEW
    assert.equal(called.length, 1); assert.match(called[0].notes, /Harvest baby leaves/); assert.match(f.doc.querySelector('.trellis-crop-queue').textContent, /Already exists/); // NEW
}); // NEW

test('batch retries preserve successes and switching review entries preserves edits', async t => { // NEW
    const f = await editorFixture(t); let failed = false, calls = []; const singleSave = f.button('Save'), originalSaveTitle = singleSave.title; // CHANGE: P2 tooltip retains the host editor's single-record save scope.
    f.w.trellisCropData.generate = async input => { calls.push(input.name); if (input.name === 'Desktop second' && !failed) { failed = true; throw new Error('Unavailable'); } return bundle(input.name); }; // NEW
    f.button('Batch').click(); await tick(); f.doc.querySelector('[aria-label="Crop list — one name per line"]').value = 'Desktop first\nDesktop second'; f.button('Generate crops').click(); // NEW
    await until(() => f.doc.querySelector('.trellis-crop-queue').textContent.includes('Failed:')); // NEW
    f.button('Retry failed').click(); await until(() => f.button('Save selected (2)') && !f.button('Save selected (2)').disabled); // NEW
    assert.deepEqual(calls, ['Desktop first', 'Desktop second', 'Desktop second']); assert.match(f.button('Save selected (2)').title, /selected generated crops/); // CHANGE: P2 tooltip follows batch scope after retrying a failed crop.
    f.button('Desktop first').click(); await tick(); const family = f.doc.querySelector('[data-crop-bundle-review] [aria-label=family]'); family.value = 'Preserved edit'; family.dispatchEvent(new f.w.document.defaultView.Event('input')); // NEW
    f.button('Desktop second').click(); await tick(); f.button('Desktop first').click(); await tick(); // NEW
    assert.equal(f.doc.querySelector('[data-crop-bundle-review] [aria-label=family]').value, 'Preserved edit'); f.button('Single crop').click(); await tick(); assert.equal(singleSave.title, originalSaveTitle); // CHANGE: P2 tooltip restores the host save description after leaving batch review.
}); // NEW

test('actual crop editor stages batch results, saves selected bundles and closes cleanly', async t => {
    const f = await editorFixture(t); assert.ok(f.doc.querySelector('[data-crop-generation]'));
    f.button('Batch').click(); await new Promise(resolve => setImmediate(resolve));
    f.doc.querySelector('[aria-label="Crop list — one name per line"]').value = 'Desktop kale\nDesktop chard'; f.button('Generate crops').click();
    for (let i = 0; i < 100 && !f.button('Save selected (2)'); i++) await new Promise(resolve => setImmediate(resolve));
    assert.ok(f.button('Save selected (2)')); assert.equal(f.db.prepare("SELECT count(*) AS n FROM Plants WHERE plant_name LIKE 'Desktop %'").get().n, 0);
    writeVisual(f, 'batch'); // NEW
    f.button('Save selected (2)').click(); const result = await f.pending;
    assert.equal(result.plants.length, 2); assert.equal(f.captures(), 1); assert.equal(f.doc.querySelector('[data-crop-generation]'), null);
});
