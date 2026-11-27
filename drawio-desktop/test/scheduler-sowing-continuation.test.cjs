const assert = require('node:assert/strict'); // CHANGE
const test = require('node:test'); // CHANGE
const { loadSchedulerHooks, makeCity, makePlant } = require('./helpers/garden-scheduler-harness.cjs'); // CHANGE
const { createSchedulerOverlapFixture, waitFor } = require('./helpers/scheduler-overlap-fixture.cjs'); // CHANGE

/** Exercise the two-colour band model independently of asynchronously loaded climate data. */ // CHANGE
function winterTimeline(api, overrides = {}) { // CHANGE
    return api.buildLifecycleTimelineViewModel({ // CHANGE
        seasonStartYear: 2026, startISO: '2026-11-18', // CHANGE
        scheduleResult: { lastScheduledHarvestEndISO: '2027-08-24' }, // CHANGE
        sowingSeasons: [{ id: 'winter', label: 'Winter', startISO: '2026-11-16', endISO: '2026-12-31' }], // CHANGE
        continuationSowingSeasons: [{ id: 'next-winter', label: 'Winter', startISO: '2027-01-01', endISO: '2027-02-28' }], // CHANGE
        ...overrides // CHANGE
    }); // CHANGE
} // CHANGE

test('winter continuation is one band with an exact January colour boundary', t => { // CHANGE
    const api = loadSchedulerHooks(); t.after(() => api.__testWindow.document.defaultView.close()); // CHANGE
    const model = winterTimeline(api), band = model.bands[0]; // CHANGE
    assert.equal(model.bands.length, 1); assert.equal(band.endISO, '2026-12-31'); // CHANGE
    assert.equal(band.continuation.startISO, '2027-01-01'); assert.equal(band.continuation.endISO, '2027-02-28'); // CHANGE
    const expectedJoin = (Date.parse('2027-01-01') - Date.parse(model.bounds.startISO)) / (Date.parse(model.bounds.endISO) - Date.parse(model.bounds.startISO)) * 100; // CHANGE
    assert.ok(Math.abs(band.leftPercent + band.widthPercent * band.continuation.offsetPercent / 100 - expectedJoin) < 1e-9); // CHANGE
    assert.match(band.continuation.tooltip, /Winter sowing continues into 2027/); // CHANGE
    assert.match(band.continuation.tooltip, /Preview only/); assert.match(band.continuation.tooltip, /Change Season start year to 2027/); // CHANGE
}); // CHANGE

test('continuation never connects across infeasible dates or shows a separate spring window', t => { // CHANGE
    const api = loadSchedulerHooks(); t.after(() => api.__testWindow.document.defaultView.close()); // CHANGE
    for (const startISO of ['2027-01-02', '2027-03-01']) { // CHANGE
        const model = winterTimeline(api, { continuationSowingSeasons: [{ startISO, endISO: '2027-04-01' }] }); // CHANGE
        assert.equal(model.bands[0].continuation, null); // CHANGE
    } // CHANGE
    assert.equal(winterTimeline(api, { continuationSowingSeasons: [] }).bands[0].continuation, null); // CHANGE
    assert.equal(winterTimeline(api, { sowingSeasons: [{ startISO: '2026-11-01', endISO: '2026-12-30' }] }).bands[0].continuation, null); // CHANGE
    assert.equal(winterTimeline(api, { continuationSowingSeasons: [{ startISO: '2027-01-01', endISO: '2026-12-31' }] }).bands[0].continuation, null); // CHANGE
}); // CHANGE

test('a narrow joined window retains the exact year boundary on a long lifecycle axis', t => { // CHANGE
    const api = loadSchedulerHooks(); t.after(() => api.__testWindow.document.defaultView.close()); // CHANGE
    const plant = makePlant(api, { annual: 0, biennial: 1, lifespan_years: 10 }); // CHANGE
    const band = winterTimeline(api, { plant, sowingSeasons: [{ startISO: '2026-12-31', endISO: '2026-12-31' }], continuationSowingSeasons: [{ startISO: '2027-01-01', endISO: '2027-01-02' }] }).bands[0]; // CHANGE
    assert.ok(band.widthPercent < 0.8); assert.equal(band.continuation.offsetPercent, 50); // CHANGE
    const sameYear = winterTimeline(api, { plant, scheduleResult: { lastScheduledHarvestEndISO: '2026-12-01' } }); // CHANGE
    assert.equal(sameYear.bands[0].continuation, null); // CHANGE
}); // CHANGE

test('preview clips to the existing axis, preserves full tooltip dates, and handles leap years', t => { // CHANGE
    const api = loadSchedulerHooks(); t.after(() => api.__testWindow.document.defaultView.close()); // CHANGE
    const model = winterTimeline(api, { // CHANGE
        seasonStartYear: 2027, startISO: '2027-12-01', // CHANGE
        scheduleResult: { lastScheduledHarvestEndISO: '2028-01-20' }, // CHANGE
        sowingSeasons: [{ startISO: '2027-11-16', endISO: '2027-12-31' }], // CHANGE
        continuationSowingSeasons: [{ startISO: '2028-01-01', endISO: '2028-02-29' }] // CHANGE
    }); // CHANGE
    assert.equal(model.bounds.endISO, '2028-01-20'); // CHANGE
    assert.ok(Math.abs(model.bands[0].leftPercent + model.bands[0].widthPercent - 100) < 1e-9); // CHANGE
    assert.match(model.bands[0].continuation.tooltip, /2028-02-29/); // CHANGE
    assert.equal(winterTimeline(api, { scheduleResult: null }).bounds.endISO, '2026-12-31'); // CHANGE
    assert.equal(winterTimeline(api, { scheduleResult: null }).bands[0].continuation, null); // CHANGE
    assert.equal(winterTimeline(api, { perennial: true }).hidden, true); // CHANGE
}); // CHANGE

/** Keep a winter planting warm enough to exercise preview geometry rather than crop-specific cold gates. */ // CHANGE
function winterFixture(t) { // CHANGE
    return createSchedulerOverlapFixture(t, { cropAttrs: { sow_date: '2026-12-15', harvest_end: '2027-01-15' } }); // CHANGE
} // CHANGE

test('real scheduler renders a single pill and keeps continuation out of selection and persistence', async t => { // CHANGE
    const f = winterFixture(t), baseline = f.snapshot(); // CHANGE
    await f.open(); const dialog = f.getDialog(); // CHANGE
    await waitFor(() => dialog.querySelector('[data-usl-sowing-continuation]')); // CHANGE
    const grey = dialog.querySelector('[data-usl-sowing-continuation]'), pill = grey.parentElement, green = grey.previousElementSibling; // CHANGE
    assert.equal(Array.from(pill.children).filter(child => !child.hasAttribute('data-scheduler-risk')).length, 2); assert.equal(pill.style.overflow, 'hidden'); // CHANGE: risk overlays share the current-year pill without changing its continuation structure.
    assert.ok(pill.querySelector('[data-scheduler-risk="compatible"]')); // CHANGE
    assert.ok(green.querySelector('[data-scheduler-risk="compatible"]')); assert.equal(grey.querySelector('[data-scheduler-risk]'), null); // CHANGE: risk fills are contained by the current-year stroke.
    assert.equal(pill.style.opacity, '0.78'); assert.equal(green.style.borderTopColor, 'rgb(134, 239, 172)'); assert.equal(green.style.overflow, 'hidden'); // CHANGE
    assert.equal(green.querySelector('[data-scheduler-risk]').style.background, 'rgb(187, 247, 208)'); // CHANGE
    assert.equal(green.style.width, grey.style.left); assert.equal(green.style.borderRadius, '999px 0 0 999px'); // CHANGE
    assert.equal(grey.style.borderLeftWidth, '0px'); assert.equal(grey.style.borderRadius, '0 999px 999px 0'); // CHANGE
    assert.equal(grey.title, ''); assert.match(grey.dataset.warningDetails, /Start: Jan 1, 2027\nEnd: Dec 31, 2027/); assert.equal(grey.getAttribute('aria-label'), grey.dataset.warningDetails); // CHANGE
    grey.click(); const popup = dialog.querySelector('[data-scheduler-window-popover=preview]'); // CHANGE
    assert.match(popup.textContent, /Preview only.*Season start year to 2027/); assert.equal(f.snapshot(), baseline); // CHANGE
    assert.equal(popup.querySelector('input,button'), null); // CHANGE
    popup.dispatchEvent(new f.api.__testWindow.document.defaultView.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); // CHANGE
    assert.equal(dialog.querySelector('[data-scheduler-window-popover]'), null); // CHANGE // CHANGE
    const seasons = [...dialog.querySelectorAll('select')].find(select => select.closest('.usl-scheduler-row')?.textContent.includes('Sowing season:')); // CHANGE
    assert.ok(seasons); assert.ok([...seasons.options].every(option => !/2027|Preview/.test(option.textContent))); // CHANGE
    const start = dialog.querySelector('[data-scheduler-primary-date]') || [...dialog.querySelectorAll('input[type="date"]')].find(input => input.value === '2026-12-15'); // CHANGE
    assert.equal(start.max, '2026-12-31'); assert.equal(f.snapshot(), baseline); // CHANGE
    assert.equal(f.state.taskCalls, 0); assert.equal(f.button('Save').disabled, false); // CHANGE
    f.button('Cancel').click(); // CHANGE
}); // CHANGE

test('next-year climate failure leaves the current schedule usable without a grey preview', async t => { // CHANGE
    const f = winterFixture(t), load = f.api.CityClimate.prototype.loadDailyClimateModel; let failures = 0; // CHANGE
    f.api.CityClimate.prototype.loadDailyClimateModel = async function(params) { // CHANGE
        if (params.scanStart.getUTCFullYear() === 2027 && params.scanEndHard.getUTCFullYear() === 2028) { failures++; throw new Error('Preview climate unavailable'); } // CHANGE
        return load.call(this, params); // CHANGE
    }; // CHANGE
    await f.open(); const dialog = f.getDialog(); await waitFor(() => failures > 0); // CHANGE
    await new Promise(resolve => setImmediate(resolve)); // CHANGE
    assert.equal(dialog.querySelector('[data-usl-sowing-continuation]'), null); // CHANGE
    assert.equal(f.button('Save').disabled, false); assert.doesNotMatch(dialog.textContent, /Scheduling error: Preview climate unavailable/); // CHANGE
    f.button('Cancel').click(); // CHANGE
}); // CHANGE

test('a delayed preview cannot overwrite a newer year', async t => { // CHANGE
    const f = winterFixture(t), load = f.api.CityClimate.prototype.loadDailyClimateModel, pending = []; // CHANGE
    f.api.CityClimate.prototype.loadDailyClimateModel = async function(params) { // CHANGE
        if (params.scanStart.getUTCFullYear() === 2027 && params.scanEndHard.getUTCFullYear() === 2028) await new Promise(resolve => pending.push(resolve)); // CHANGE
        return load.call(this, params); // CHANGE
    }; // CHANGE
    await f.open(); const dialog = f.getDialog(); await waitFor(() => pending.length > 0); // CHANGE
    const year = dialog.querySelector('[aria-label="Season start year"]'); // CHANGE: the live control now belongs to Schedule summary.
    assert.ok(year); year.value = '2025'; f.dispatch(year, 'input'); // CHANGE
    pending.splice(0).forEach(resolve => resolve()); // CHANGE
    await waitFor(() => dialog.querySelector('[data-sowing-start]')?.dataset.sowingStart.startsWith('2025')); // CHANGE
    assert.equal(dialog.querySelector('[data-usl-sowing-continuation]'), null); // CHANGE
    f.button('Cancel').click(); // CHANGE
}); // CHANGE

test('a delayed preview cannot update a closed scheduler', async t => { // CHANGE
    const f = winterFixture(t), load = f.api.CityClimate.prototype.loadDailyClimateModel; let release, completed = false; // CHANGE
    f.api.CityClimate.prototype.loadDailyClimateModel = async function(params) { // CHANGE
        if (params.scanStart.getUTCFullYear() !== 2027 || params.scanEndHard.getUTCFullYear() !== 2028) return load.call(this, params); // CHANGE
        await new Promise(resolve => { release = resolve; }); // CHANGE
        const climate = await load.call(this, params); completed = true; return climate; // CHANGE
    }; // CHANGE
    await f.open(); const dialog = f.getDialog(); await waitFor(() => release); // CHANGE
    const timeline = dialog.querySelector('[data-usl-sowing-band]').closest('.usl-scheduler-section'); // CHANGE
    f.button('Cancel').click(); const closedHTML = timeline.innerHTML; release(); // CHANGE
    await waitFor(() => completed); await new Promise(resolve => setImmediate(resolve)); // CHANGE
    assert.equal(timeline.innerHTML, closedHTML); assert.equal(dialog.isConnected, false); // CHANGE
}); // CHANGE

for (const methodId of ['direct_sow.field', 'transplant.indoor', 'transplant.outdoor']) test(`${methodId} preview matches the following year's ordinary sowing calculation`, async t => { // CHANGE
    const api = loadSchedulerHooks(); t.after(() => api.__testWindow.document.defaultView.close()); // CHANGE
    const city = makeCity(api), plant = makePlant(api, { days_transplant: 21, growth_stage_key: 'baby', days_maturity: 20 }); // CHANGE
    const climatePolicy = api.DEFAULT_CLIMATE_MODEL_POLICY; // CHANGE
    const params = { // CHANGE
        methodId, methodCategoryId: methodId.split('.')[0], budget: plant.firstHarvestBudget(), HW_DAYS: 14, // CHANGE
        Tbase: 5, cropTemp: plant.cropTempEnvelope(), monthlyAvgTemp: city.monthlyMeans(), // CHANGE
        scanStart: new Date('2026-01-01T00:00:00Z'), scanEndHard: new Date('2027-12-31T00:00:00Z'), // CHANGE
        daysTransplant: 21, useSpringFrostGate: true, lastSpringFrostDOY: 1, overwinterAllowed: false, plantMetadata: plant, // CHANGE
        soilGateThresholdC: 8, soilGateConsecutiveDays: 3, bedProfile: api.normalizeBedProfile({}) // CHANGE
    }; // CHANGE
    const loaded = [], load = city.loadDailyClimateModel.bind(city); // CHANGE
    city.loadDailyClimateModel = async options => { loaded.push(options); return load(options); }; // CHANGE
    const preview = await api.computeNextYearSowingSeasons(city, params, climatePolicy); // CHANGE
    assert.equal(loaded.length, 1); assert.equal(loaded[0].scanStart.toISOString().slice(0, 10), '2027-01-01'); // CHANGE
    assert.equal(loaded[0].scanEndHard.toISOString().slice(0, 10), '2028-12-31'); // CHANGE
    const expected = api.computeAnnualSowingSeasons({ ...params, ...loaded[0], dailyClimate: await load(loaded[0]), dailyRatesMap: city.dailyRates(5, 2027, climatePolicy) }).seasons; // CHANGE
    assert.deepEqual(JSON.parse(JSON.stringify(preview)), JSON.parse(JSON.stringify(expected))); // CHANGE
    assert.equal(params.scanStart.getUTCFullYear(), 2026); // CHANGE
}); // CHANGE
