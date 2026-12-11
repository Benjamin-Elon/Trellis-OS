const assert = require('node:assert/strict'); // CHANGE
const test = require('node:test'); // CHANGE
const { loadSchedulerHooks, makeCity, makePlant } = require('./helpers/garden-scheduler-harness.cjs'); // CHANGE
const { loadPlantTilerMxGraph } = require('./helpers/plant-tiler-mxgraph-harness.cjs'); // CHANGE
const { installNativeCatalogFixture } = require('./helpers/native-catalog-fixture.cjs'); // CHANGE: opening the Tasks tab requires a captured native garden.

const hooks = loadSchedulerHooks(); // CHANGE

test('default crop prefers an upcoming green segment to an open yellow segment', () => { // CHANGE
    const crops = ['Yellow', 'Green'].map((plant_name, i) => makePlant(hooks, { plant_id: i + 1, plant_name })); // CHANGE
    const scores = new Map([['1', { sowingSeasons: [{ id: 'yellow', startISO: '2026-05-01', endISO: '2026-06-30', segments: [{ startISO: '2026-05-01', endISO: '2026-06-30', status: 'warning', warnings: [{ message: 'Heat risk' }] }] }] }], ['2', { sowingSeasons: [{ id: 'green', startISO: '2026-07-01', endISO: '2026-07-15', segments: [{ startISO: '2026-07-01', endISO: '2026-07-15', status: 'compatible', warnings: [] }] }] }]]); // CHANGE
    const result = hooks.pickDefaultCropSowingWindow(hooks.makeCropPickerOptions(crops, scores), '2026-06-01'); // CHANGE
    assert.equal(result.plant.plant_name, 'Green'); assert.equal(result.dateISO, '2026-07-01'); // CHANGE
    scores.delete('2'); // CHANGE
    const warned = hooks.pickDefaultCropSowingWindow(hooks.makeCropPickerOptions(crops, scores), '2026-06-01'); // CHANGE
    assert.equal(warned.status, 'warning'); assert.equal(warned.window.segments[0].warnings[0].message, 'Heat risk'); // CHANGE
}); // CHANGE

test('primary-date projection preserves segment risk and warning reasons', () => { // CHANGE
    const window = { id: 'one', startISO: '2026-05-01', endISO: '2026-05-20', segments: [{ startISO: '2026-05-01', endISO: '2026-05-10', status: 'compatible', warnings: [] }, { startISO: '2026-05-11', endISO: '2026-05-20', status: 'warning', warnings: [{ message: 'Heat risk' }] }] }; // CHANGE
    const projected = hooks.projectSowingSeasonForPrimaryDate(window, 'transplant.indoor', 21); // CHANGE
    assert.equal(projected.segments[1].startISO, '2026-06-01'); assert.equal(projected.segments[1].status, 'warning'); // CHANGE
    assert.equal(hooks.classifySelectedSowDate({ windowFeasible: true, startISO: '2026-05-15', sowingSeasons: [window], activeSowingSeasonId: 'one' }).status, 'warning'); // CHANGE
}); // CHANGE

for (const scenario of [ // CHANGE
    { name: 'open windows take priority and names break ties', today: '2026-04-01', rows: [ // CHANGE
        ['Zulu', '2026-03-01', '2026-05-01'], ['Alpha', '2026-04-01', '2026-04-01'], ['Earlier', '2026-01-01', '2026-02-01'] // CHANGE
    ], expected: 'Alpha' }, // CHANGE
    { name: 'upcoming windows beat a closer ended window', today: '2026-06-01', rows: [ // CHANGE
        ['Alpha', '2026-05-01', '2026-05-31'], ['Zulu', '2026-08-01', '2026-09-01'] // CHANGE
    ], expected: 'Zulu' }, // CHANGE
    { name: 'future years use the earliest start and then the crop name', today: '2025-06-01', rows: [ // CHANGE
        ['Aardvark', '2026-04-01', '2026-05-01'], ['Zulu', '2026-02-01', '2026-04-01'], ['Alpha', '2026-02-01', '2026-03-01'] // CHANGE
    ], expected: 'Alpha' }, // CHANGE
    { name: 'past years use the latest end and then the crop name', today: '2027-06-01', rows: [ // CHANGE
        ['Aardvark', '2026-10-01', '2026-11-01'], ['Zulu', '2026-08-01', '2026-12-01'], ['Alpha', '2026-09-01', '2026-12-01'] // CHANGE
    ], expected: 'Alpha' }, // CHANGE
    { name: 'the last day of a window is still open', today: '2026-04-30', rows: [ // CHANGE
        ['Zulu', '2026-03-01', '2026-04-30'], ['Alpha', '2026-05-01', '2026-06-01'] // CHANGE
    ], expected: 'Zulu' } // CHANGE
]) test(`default crop: ${scenario.name}`, () => { // CHANGE
    const crops = scenario.rows.map(([plant_name], index) => makePlant(hooks, { plant_id: index + 1, plant_name })); // CHANGE
    const scores = new Map(scenario.rows.map(([, startISO, endISO], index) => [String(index + 1), { sowingSeasons: [{ id: `season-${index}`, startISO, endISO }] }])); // CHANGE
    const selected = hooks.pickDefaultCropSowingWindow(hooks.makeCropPickerOptions(crops, scores), scenario.today); // CHANGE
    assert.equal(selected.plant.plant_name, scenario.expected); // CHANGE
}); // CHANGE

test('default crop compares every season using the displayed transplant date', () => { // CHANGE
    const crops = [ // CHANGE
        makePlant(hooks, { plant_id: 1, plant_name: 'Alpha' }), // CHANGE
        makePlant(hooks, { plant_id: 2, plant_name: 'Zulu', default_planting_method: 'transplant.indoor', default_planting_method_category: 'transplant', days_transplant: 21 }) // CHANGE
    ]; // CHANGE
    const scores = new Map([ // CHANGE
        ['1', { sowingSeasons: [{ id: 'direct', startISO: '2026-06-01', endISO: '2026-07-01' }] }], // CHANGE
        ['2', { sowingSeasons: [ // CHANGE
            { id: 'spring', startISO: '2026-02-01', endISO: '2026-03-01' }, // CHANGE
            { id: 'fall', startISO: '2026-05-01', endISO: '2026-05-15' } // CHANGE
        ] }] // CHANGE
    ]); // CHANGE
    const selected = hooks.pickDefaultCropSowingWindow(hooks.makeCropPickerOptions(crops, scores), '2026-05-25'); // CHANGE
    assert.equal(selected.plant.plant_id, 2); // CHANGE
    assert.equal(selected.window.id, 'fall'); // CHANGE
    assert.equal(selected.window.startISO, '2026-05-22'); // CHANGE
    assert.equal(selected.window.endISO, '2026-06-05'); // CHANGE
}); // CHANGE

test('default crop ignores pending, failed, empty, and date-flexible results', async () => { // CHANGE
    const crops = [1, 2, 3, 4].map(plant_id => makePlant(hooks, { plant_id })); // CHANGE
    const scores = new Map([['1', { pending: true }], ['2', { error: 'Climate unavailable' }], ['3', { sowingSeasons: [] }], ['4', { rankClass: 2, hint: 'date-flexible' }]]); // CHANGE
    assert.equal(hooks.pickDefaultCropSowingWindow(hooks.makeCropPickerOptions(crops, scores), '2026-04-01'), null); // CHANGE
    const city = makeCity(hooks); city.loadDailyClimateModel = async () => { throw new Error('Injected climate failure'); }; // CHANGE
    hooks.clearCropSuitabilityCache(); // CHANGE
    const options = await hooks.scoreCropPickerOptions(crops.slice(0, 1), { city, primaryDateISO: '2026-04-01', seasonStartYear: 2026 }); // CHANGE
    assert.match(options[0].score.error, /Injected climate failure/); // CHANGE
    assert.equal(hooks.pickDefaultCropSowingWindow(options, '2026-04-01'), null); // CHANGE
}); // CHANGE

/** Run the production opening flow with real climate calculations and two sowing seasons. */ // CHANGE
function defaultCropFixture(t, { today = '2026-06-15', year = 2026, allInvalid = false, onQuery = null, methodId = 'direct_sow.field', cropPatch = {} } = {}) { // CHANGE
    const h = loadPlantTilerMxGraph(); // CHANGE
    t.after(() => h.close()); // CHANGE
    let crops, city, dialog; const dialogs = [], queries = []; // CHANGE: record opening presentation and database work independently of timing.
    const method = { method_id: methodId, method_category_id: methodId.split('.')[0], method_name: methodId, tasks_required_json: '{}' }; // CHANGE
    const bridge = { resolvePath: async () => ({ dbPath: 'default-crop-fixture' }), open: async () => ({ dbId: 'default-crop-fixture' }), close: async () => ({}), exec: async () => ({}), // CHANGE
        async query(_id, sql, params = []) { // CHANGE
            queries.push(sql); await onQuery?.(sql); // CHANGE: loading tests can suspend or fail the real opening pipeline.
            let rows = []; // CHANGE
            if (/FROM\s+Plants\b/i.test(sql)) rows = /WHERE plant_id =/i.test(sql) ? crops.filter(crop => Number(crop.plant_id) === Number(params[0])) : crops; // CHANGE
            else if (/FROM\s+Cities\b/i.test(sql)) rows = [city]; // CHANGE
            else if (/FROM\s+PlantAllowedMethodCategories\b/i.test(sql)) rows = [{ method_category_id: method.method_category_id, method_category_name: method.method_category_id }]; // CHANGE
            else if (/FROM\s+PlantingMethods\b/i.test(sql)) rows = [method]; // CHANGE
            return { rows }; // CHANGE
        } }; // CHANGE
    class FixtureDate extends Date { constructor(...args) { super(...(args.length ? args : [`${today}T12:00:00Z`])); } } // CHANGE: freeze only the scheduler's clock, leaving test deadlines real.
    const api = loadSchedulerHooks({ graph: h.graph, dbBridge: bridge, globals: { Date: FixtureDate, mxCellAttributeChange: h.window.mxCellAttributeChange, mxGeometry: h.window.mxGeometry } }); // CHANGE
    t.after(() => { h.ui.hideDialog(); api.__testWindow.document.defaultView.close(); }); // CHANGE
    crops = ['Unavailable', 'Zulu', 'Alpha'].map((plant_name, index) => makePlant(api, { plant_id: index + 1, plant_name, abbr: plant_name, spacing_cm: 30, tmin_c: !index || allInvalid ? 50 : 0, tmax_c: !index || allInvalid ? 60 : 23, topt_low_c: !index || allInvalid ? 52 : 10, topt_high_c: !index || allInvalid ? 55 : 20, establishment_temp_max_c: 23, establishment_heat_window_days: 1, establishment_heat_policy: 'block', default_planting_method: method.method_id, default_planting_method_category: method.method_category_id })); // CHANGE: ordered envelopes and an explicit hard summer gap, independent of warning-only harvest temperatures.
    crops.forEach(crop => Object.assign(crop, cropPatch)); // CHANGE: targeted budgets and methods exercise the production draft flow.
    city = Object.assign(makeCity(api), { city_id: 1, city_name: 'Seasonal City', latitude: 45 }); // CHANGE
    [4, 6, 10, 15, 20, 26, 30, 28, 22, 16, 10, 6].forEach((mean, index) => { city[`avg_monthly_high_c${index + 1}`] = mean + 2; city[`avg_monthly_low_c${index + 1}`] = mean - 2; }); // CHANGE
    h.moduleCell.setAttribute('city_id', '1'); h.moduleCell.setAttribute('city_name', city.city_name); // CHANGE
    const references = installNativeCatalogFixture({ window: api.__testWindow }, h.graph, h.moduleCell); references.gardenFor = () => h.moduleCell; // CHANGE
    const bed = h.bed(300, 300); bed.setAttribute('season_start_year', String(year)); // CHANGE
    api.__testWindow.USL.tiler = h.tiler; // CHANGE
    h.ui.showDialog = (node, width, height, modal, closable, close) => { dialog = node; dialogs.push({ node, width, height, modal, closable, close }); api.__testWindow.document.body.appendChild(node); }; // CHANGE
    h.ui.hideDialog = () => { if (dialogs.at(-1)?.close?.() !== false) dialog?.remove(); }; // CHANGE
    h.undoManager.clear(); // CHANGE
    return { ...h, api, bed, city, dialogs, queries, getDialog: () => dialog, scheduler: api.__testWindow.USL.scheduler }; // CHANGE
} // CHANGE

for (const scenario of [ // CHANGE
    { label: 'past year', year: 2025, expectedSeason: 'window-2', expectedStart: '2025-10-09' }, // CHANGE: choose the last ended risk segment.
    { label: 'current year between seasons', year: 2026, expectedSeason: 'window-2', expectedStart: '2026-09-12' }, // CHANGE: first green date after the explicit establishment heat block.
    { label: 'future year', year: 2027, expectedSeason: 'window-1', expectedStart: '2027-01-01' }, // CHANGE
    { label: 'current open season', year: 2026, today: '2026-09-15', expectedSeason: 'window-2', expectedStart: '2026-09-15' } // CHANGE
]) test(`scheduler opens the default crop and matching season for ${scenario.label}`, async t => { // CHANGE
    const f = defaultCropFixture(t, scenario), before = f.bed.value.outerHTML; // CHANGE
    await f.scheduler.openBedScheduleDialog(f.ui, f.bed); // CHANGE
    const dialog = f.getDialog(), crop = dialog.querySelector('.usl-crop-combobox select'); // CHANGE
    assert.ok(crop, dialog.textContent); // CHANGE: surface initialization failures instead of a null-control error.
    const season = Array.from(dialog.querySelectorAll('select')).find(select => Array.from(select.options).some(option => option.value === 'window-2')); // CHANGE
    const start = Array.from(dialog.querySelectorAll('input[type="date"]')).find(input => !input.disabled && !input.readOnly); // CHANGE
    assert.equal(crop.value, '3', 'alphabetical tie selects Alpha after skipping the unavailable first crop'); // CHANGE
    assert.equal(season.value, scenario.expectedSeason); // CHANGE
    assert.equal(start.value, scenario.expectedStart); // CHANGE
    assert.equal(f.bed.value.outerHTML, before); assert.equal(f.undoManager.history.length, 0); // CHANGE
    const year = Array.from(dialog.querySelectorAll('input[type="number"]')).find(input => input.value === String(scenario.year)); // CHANGE
    year.value = '2028'; year.dispatchEvent(new f.api.__testWindow.document.defaultView.Event('input', { bubbles: true })); // CHANGE
    const deadline = Date.now() + 10000; // CHANGE
    while (!start.value.startsWith('2028-') && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10)); // CHANGE
    assert.ok(start.value.startsWith('2028-')); assert.equal(crop.value, '3', 'changing the year retains the selected crop'); // CHANGE
}); // CHANGE

test('scheduler adjusts nursery lead locally while preserving the entered transplant date', async t => { // CHANGE
    const f = defaultCropFixture(t, { methodId: 'transplant.indoor', cropPatch: { days_transplant: 21, days_germ: 1, gdd_to_maturity: 150, establishment_heat_policy: 'off' } }); // CHANGE
    const node = f.window.mxUtils.createXmlDocument().createElement('object'); // CHANGE
    Object.entries({ tiler_group: '1', plant_id: '2', plant_name: 'Zulu', sow_date: '2026-08-25', transplant_date: '2026-09-15', season_start_year: '2026', method_id: 'transplant.indoor', method_category_id: 'transplant' }).forEach(([key, value]) => node.setAttribute(key, value)); // CHANGE
    const crop = f.graph.insertVertex(f.bed, null, node, 0, 0, 50, 50), before = crop.value.outerHTML; f.undoManager.clear(); // CHANGE
    await f.scheduler.openScheduleDialog(f.ui, crop); // CHANGE
    const dialog = f.getDialog(), notice = dialog.querySelector('[data-scheduler-transplant-adjustment]'); // CHANGE
    assert.ok(notice, dialog.textContent); assert.match(notice.textContent, /adjusted from 21 to/); // CHANGE
    const leadRow = Array.from(dialog.querySelectorAll('.usl-scheduler-row')).find(row => row.firstElementChild?.textContent === 'Transplant lead days:'); // CHANGE: the notice now lives beside the timeline while its canonical input stays in the timing controls.
    const lead = leadRow.querySelector('input[type="number"]'); // CHANGE
    const date = Array.from(dialog.querySelectorAll('input[type="date"]')).find(input => !input.disabled && !input.readOnly); // CHANGE
    assert.equal(date.value, '2026-09-15'); assert.ok(Number(lead.value) < 21); // CHANGE
    lead.value = '99'; lead.dispatchEvent(new f.api.__testWindow.document.defaultView.Event('change', { bubbles: true })); // CHANGE
    const deadline = Date.now() + 15000; // CHANGE
    while (!notice.textContent.includes('adjusted from 99') && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10)); // CHANGE
    assert.match(notice.textContent, /adjusted from 99/); assert.equal(date.value, '2026-09-15'); // CHANGE
    date.value = '2026-01-04'; date.dispatchEvent(new f.api.__testWindow.document.defaultView.Event('input', { bubbles: true })); // CHANGE
    const dateDeadline = Date.now() + 15000; // CHANGE
    while (Number(lead.value) > 3 && Date.now() < dateDeadline) await new Promise(resolve => setTimeout(resolve, 10)); // CHANGE
    assert.equal(date.value, '2026-01-04'); assert.equal(Number(lead.value), 3); assert.match(notice.textContent, /2026-01-04/); // CHANGE: sowing must stay inside the selected scan year.
    assert.equal(crop.value.outerHTML, before); assert.equal(f.undoManager.history.length, 0); // CHANGE
}); // CHANGE

test('an absent soil threshold never turns into a zero-degree gate during dialog refresh', async t => { // CHANGE
    const f = defaultCropFixture(t, { cropPatch: { tbase_c: -10, tmin_c: -15, topt_low_c: -5, topt_high_c: 5, tmax_c: 20, killtemp_c: -20, soil_temp_min_plant_c: null, gdd_to_maturity: 30, days_germ: 1, establishment_heat_policy: 'off' } }); // CHANGE: synthetic cold-growing crop isolates the null-versus-zero input branch.
    for (let month = 1; month <= 12; month++) { f.city[`avg_monthly_low_c${month}`] = -7; f.city[`avg_monthly_high_c${month}`] = -3; } // CHANGE
    const node = f.window.mxUtils.createXmlDocument().createElement('object'); // CHANGE
    Object.entries({ tiler_group: '1', plant_id: '2', plant_name: 'Zulu', sow_date: '2026-04-01', season_start_year: '2026', method_id: 'direct_sow.field', method_category_id: 'direct_sow' }).forEach(([key, value]) => node.setAttribute(key, value)); // CHANGE
    const crop = f.graph.insertVertex(f.bed, null, node, 0, 0, 50, 50), before = crop.value.outerHTML; // CHANGE
    await f.scheduler.openScheduleDialog(f.ui, crop); // CHANGE
    const dialog = f.getDialog(); // CHANGE
    assert.ok(dialog.querySelector('[data-scheduler-risk="compatible"]'), dialog.textContent); // CHANGE
    assert.doesNotMatch(dialog.textContent, /No feasible window|soil_gate/); assert.equal(crop.value.outerHTML, before); // CHANGE
}); // CHANGE

test('yellow-only windows explain their risk with accessible segment labels', async t => { // CHANGE
    const f = defaultCropFixture(t, { cropPatch: { quality_temp_max_c: 0, quality_heat_policy: 'warn' } }); // CHANGE
    await f.scheduler.openBedScheduleDialog(f.ui, f.bed); // CHANGE
    const dialog = f.getDialog(), segments = Array.from(dialog.querySelectorAll('[data-scheduler-risk]')); // CHANGE
    assert.ok(segments.length); assert.ok(segments.every(segment => segment.getAttribute('data-scheduler-risk') === 'warning')); // CHANGE
    assert.ok(segments.every(segment => segment.getAttribute('role') === 'button' && segment.getAttribute('aria-label').includes('Sowing window — warnings') && segment.getAttribute('aria-label').includes('Start:') && segment.getAttribute('aria-label').includes('End:'))); // CHANGE: interactive ranges expose their warning status and dates through keyboard-accessible button semantics.
    assert.ok(segments.every(segment => segment.style.background === 'rgb(254, 240, 138)' && segment.tabIndex === 0)); // CHANGE: the warning fill is a fixed chart pastel, not a UI border token.
    assert.match(dialog.textContent, /All available dates have warnings/); // CHANGE
}); // CHANGE

test('legacy days-only planting stays viewable and cannot be recalculated or saved', async t => { // CHANGE
    const f = defaultCropFixture(t, { cropPatch: { gdd_to_maturity: null, days_maturity: 30 } }); // CHANGE
    const node = f.window.mxUtils.createXmlDocument().createElement('object'); // CHANGE
    Object.entries({ tiler_group: '1', plant_id: '2', plant_name: 'Zulu', sow_date: '2026-03-15', harvest_start: '2026-04-15', harvest_end: '2026-04-22', season_start_year: '2026', method_id: 'direct_sow.field', method_category_id: 'direct_sow' }).forEach(([key, value]) => node.setAttribute(key, value)); // CHANGE
    const crop = f.graph.insertVertex(f.bed, null, node, 0, 0, 50, 50), before = crop.value.outerHTML; f.undoManager.clear(); // CHANGE
    await f.scheduler.openScheduleDialog(f.ui, crop); // CHANGE
    const dialog = f.getDialog(); // CHANGE
    assert.ok(dialog.querySelector('.usl-crop-combobox select'), dialog.textContent); assert.match(dialog.textContent, /GDD|gdd_to_maturity/); // CHANGE
    assert.ok(Array.from(dialog.querySelectorAll('input[type="date"]')).some(input => input.value === '2026-03-15')); // CHANGE
    Array.from(dialog.querySelectorAll('button')).find(button => button.textContent === 'Save').click(); // CHANGE
    await new Promise(resolve => setTimeout(resolve, 100)); // CHANGE
    assert.equal(crop.value.outerHTML, before); assert.equal(f.undoManager.history.length, 0); // CHANGE
}); // CHANGE

test('scheduler keeps the original first-crop fallback when no windows exist', async t => { // CHANGE
    const f = defaultCropFixture(t, { allInvalid: true }); // CHANGE
    await f.scheduler.openBedScheduleDialog(f.ui, f.bed); // CHANGE
    assert.equal(f.getDialog().querySelector('.usl-crop-combobox select').value, '1'); // CHANGE
    assert.match(f.getDialog().textContent, /No feasible/); // CHANGE
}); // CHANGE

test('manual crop choices survive year changes and delayed suitability refreshes', async t => { // CHANGE
    const f = defaultCropFixture(t); // CHANGE
    await f.scheduler.openBedScheduleDialog(f.ui, f.bed); // CHANGE
    const dialog = f.getDialog(), crop = dialog.querySelector('.usl-crop-combobox select'); // CHANGE
    crop.value = '2'; crop.dispatchEvent(new f.api.__testWindow.document.defaultView.Event('change', { bubbles: true })); // CHANGE
    await new Promise(resolve => setImmediate(resolve)); // CHANGE: settle the fixture's immediate reference-data promises.
    const year = Array.from(dialog.querySelectorAll('input[type="number"]')).find(input => input.value === '2026'); // CHANGE
    year.value = '2027'; year.dispatchEvent(new f.api.__testWindow.document.defaultView.Event('input', { bubbles: true })); // CHANGE
    await new Promise(resolve => setTimeout(resolve, 250)); // CHANGE: include the existing 160 ms background ranking debounce.
    assert.equal(crop.value, '2'); // CHANGE
    assert.match(dialog.querySelector('.usl-crop-combobox-button').textContent, /^Zulu/); // CHANGE
}); // CHANGE

for (const saved of [false, true]) test(`scheduler preserves a specified crop ${saved ? 'and its saved date' : 'without a saved schedule'}`, async t => { // CHANGE
    const f = defaultCropFixture(t); // CHANGE
    const node = f.window.mxUtils.createXmlDocument().createElement('object'); // CHANGE
    Object.entries({ tiler_group: '1', plant_id: '2', plant_name: 'Zulu', sow_date: saved ? '2026-03-15' : '', season_start_year: '2026', method_id: 'direct_sow.field', method_category_id: 'direct_sow' }).forEach(([key, value]) => node.setAttribute(key, value)); // CHANGE
    const crop = f.graph.insertVertex(f.bed, null, node, 0, 0, 50, 50); // CHANGE
    await f.scheduler.openScheduleDialog(f.ui, crop); // CHANGE
    assert.equal(f.getDialog().querySelector('.usl-crop-combobox select').value, '2'); // CHANGE
    if (saved) assert.ok(Array.from(f.getDialog().querySelectorAll('input[type="date"]')).some(input => input.value === '2026-03-15')); // CHANGE
}); // CHANGE

test('scheduler paints a full-size loading shell before reference queries and deduplicates opening', async t => { // CHANGE
    let resume; const gate = new Promise(resolve => { resume = resolve; }); // CHANGE
    const f = defaultCropFixture(t, { onQuery: sql => /FROM\s+Plants\b/i.test(sql) ? gate : undefined }); // CHANGE
    t.after(resume); // CHANGE
    const before = f.bed.value.outerHTML; // CHANGE
    const opening = f.scheduler.openBedScheduleDialog(f.ui, f.bed); // CHANGE
    const shell = f.getDialog(), presentation = f.dialogs[0]; // CHANGE
    assert.equal(shell.getAttribute('aria-busy'), 'true'); assert.match(shell.textContent, /Loading scheduler/); // CHANGE
    assert.equal(f.queries.length, 0, 'the shell is attached before the first reference query'); // CHANGE
    assert.deepEqual([presentation.width, presentation.height, presentation.modal, presentation.closable], [1120, 720, true, false]); // CHANGE
    assert.equal(presentation.close(), false, 'Escape cannot dismiss a running opening'); // CHANGE
    const duplicate = f.scheduler.openBedScheduleDialog(f.ui, f.bed); // CHANGE
    assert.equal(f.dialogs.length, 1); // CHANGE
    resume(); await Promise.all([opening, duplicate]); // CHANGE
    assert.equal(shell.isConnected, false); assert.equal(f.dialogs.length, 2); // CHANGE
    assert.ok(f.getDialog().querySelector('.usl-crop-combobox select')); // CHANGE
    assert.equal(f.queries.filter(sql => /FROM\s+Plants\b/i.test(sql) && !/WHERE plant_id =/i.test(sql)).length, 1); // CHANGE
    assert.equal(f.bed.value.outerHTML, before); assert.equal(f.undoManager.history.length, 0); // CHANGE
}); // CHANGE

test('scheduler failure stays in the shell and Retry completes a fresh attempt', async t => { // CHANGE
    let fail = true; // CHANGE
    const f = defaultCropFixture(t, { onQuery: sql => { if (fail && /FROM\s+Plants\b/i.test(sql)) throw new Error('Reference connection lost'); } }); // CHANGE
    await f.scheduler.openBedScheduleDialog(f.ui, f.bed); // CHANGE
    const shell = f.getDialog(); // CHANGE
    assert.equal(shell.getAttribute('aria-busy'), 'false'); assert.match(shell.textContent, /Reference connection lost/); // CHANGE
    const retry = Array.from(shell.querySelectorAll('button')).find(button => button.textContent === 'Retry'); // CHANGE
    assert.ok(retry); assert.ok(Array.from(shell.querySelectorAll('button')).some(button => button.textContent === 'Close')); // CHANGE
    fail = false; retry.click(); // CHANGE
    assert.equal(shell.getAttribute('aria-busy'), 'true'); assert.equal(shell.querySelectorAll('button').length, 0); // CHANGE
    await f.scheduler.openBedScheduleDialog(f.ui, f.bed); // CHANGE: a second invocation joins the retry instead of starting new work.
    assert.equal(shell.isConnected, false); assert.ok(f.getDialog().querySelector('.usl-crop-combobox select')); // CHANGE
}); // CHANGE

test('closing a failed scheduler releases its opening session', async t => { // CHANGE
    let fail = true; // CHANGE
    const f = defaultCropFixture(t, { onQuery: sql => { if (fail && /FROM\s+Plants\b/i.test(sql)) throw new Error('Reference connection lost'); } }); // CHANGE
    await f.scheduler.openBedScheduleDialog(f.ui, f.bed); // CHANGE
    const shell = f.getDialog(); // CHANGE
    Array.from(shell.querySelectorAll('button')).find(button => button.textContent === 'Close').click(); // CHANGE
    assert.equal(shell.isConnected, false); // CHANGE
    fail = false; await f.scheduler.openBedScheduleDialog(f.ui, f.bed); // CHANGE
    assert.ok(f.getDialog().querySelector('.usl-crop-combobox select')); // CHANGE
}); // CHANGE

test('a cancelled editor transition removes the scheduler loading shell', async t => { // CHANGE
    const f = defaultCropFixture(t); f.graph.__trellisSharing = { transitionEditor: async () => null }; // CHANGE
    await f.scheduler.openBedScheduleDialog(f.ui, f.bed); // CHANGE
    assert.equal(f.getDialog().isConnected, false); assert.equal(f.queries.length, 0); // CHANGE
}); // CHANGE

test('immutable bed temperature reuse matches mutable inputs and respects later changes', t => { // CHANGE
    const api = loadSchedulerHooks(); t.after(() => api.__testWindow.document.defaultView.close()); // CHANGE
    const core = api.__testWindow.USL.scheduler.sharedCore, date = new Date('2026-04-01T00:00:00Z'); // CHANGE
    const climate = { days: { '2026-04-01': { min: 5, max: 15, mean: 10 } } }; // CHANGE
    for (const seasonExtension of ['unknown', 'low_tunnel', 'heated_greenhouse']) { // CHANGE
        const mutable = { sunExposure: 'full_sun', seasonExtension, seasonExtensionMinAirTempC: 18 }; // CHANGE
        const frozen = Object.freeze({ ...mutable }); // CHANGE
        const expected = core.bedAdjustedTemperatureRecordOnDate(date, climate, mutable); // CHANGE
        assert.deepEqual(core.bedAdjustedTemperatureRecordOnDate(date, climate, frozen), expected); // CHANGE
        assert.deepEqual(core.bedAdjustedTemperatureRecordOnDate(date, climate, frozen), expected); // CHANGE
        mutable.seasonExtensionAirOffsetC = 5; mutable.seasonExtensionMinAirTempC = 24; // CHANGE
        assert.notDeepEqual(core.bedAdjustedTemperatureRecordOnDate(date, climate, mutable), expected); // CHANGE
        assert.deepEqual(core.bedAdjustedTemperatureRecordOnDate(date, climate, frozen), expected); // CHANGE
    } // CHANGE
}); // CHANGE
