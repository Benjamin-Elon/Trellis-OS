// Regression coverage for the calculation audit and its shared assessment contract. // CHANGE
const assert = require('node:assert/strict'); // CHANGE
const test = require('node:test'); // CHANGE
const { loadSchedulerHooks, makeCity, makePlant } = require('./helpers/garden-scheduler-harness.cjs'); // CHANGE
const h = loadSchedulerHooks(); // CHANGE
const s = h.sharedCore, a = h.annualCore; // CHANGE
const day = iso => new Date(iso + 'T00:00:00Z'); // CHANGE
const neutralBed = { sunExposure: 'unknown', windExposure: 'unknown' }; // CHANGE

test('constant-temperature heat, leap days and exclusive harvest ends agree arithmetically', () => { // CHANGE
    const rates = { 2: 10, 3: 10 }; // CHANGE
    assert.equal(s.fmtISO(a.accumulateGDDUntil(day('2024-02-28'), 30, rates, day('2024-03-10')).date), '2024-03-01'); // CHANGE: accumulation includes sowing day.
    const inputs = fixture({ gdd_to_maturity: 30, days_germ: 0 }, { startISO: '2024-02-28', seasonStartYear: 2024, dailyRatesMap: rates, harvestWindowDays: 0 }); // CHANGE
    const result = h.computeScheduleResult(inputs); // CHANGE
    assert.equal(result.rows[0].harvStart, '2024-03-01'); assert.equal(result.rows[0].harvEnd, '2024-03-01'); // CHANGE
}); // CHANGE

test('stage ratios apply to total GDD while reference days have no scheduling effect', () => { // CHANGE
    const base = fixture({ gdd_to_maturity: 400, days_germ: 1, days_maturity: 10 }); // CHANGE
    const stage = h.applyGrowthStageToPlant(base.plant, h.normalizeGrowthStage({ stage_key: 'baby', gdd_ratio: 0.25 })); // CHANGE
    assert.equal(stage.firstHarvestBudget().amount, 100); // CHANGE
    const changedDays = Object.assign(Object.create(Object.getPrototypeOf(stage)), stage, { days_maturity: 999 }); // CHANGE
    assert.equal(h.computeScheduleResult(new s.ScheduleInputs({ ...base, plant: stage })).rows[0].harvStart, h.computeScheduleResult(new s.ScheduleInputs({ ...base, plant: changedDays })).rows[0].harvStart); // CHANGE
}); // CHANGE

test('forecast blend boundaries and zero weights use a fixed clock', () => { // CHANGE
    const normal = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, 10])); // CHANGE
    const offsets = [0, 3, 4, 7, 8, 16, 17]; // CHANGE
    const rows = offsets.map(offset => ({ forecast_date: s.fmtISO(s.addDaysUTC(day('2026-06-01'), offset)), temp_mean_c: 20 })); // CHANGE
    const model = s.buildDailyTemperatureSeries({ startDate: day('2026-06-01'), endDate: day('2026-06-18'), monthlyNormals: normal, forecastRows: rows, todayISO: '2026-06-01' }); // CHANGE
    assert.deepEqual(offsets.map(offset => model.days[s.fmtISO(s.addDaysUTC(day('2026-06-01'), offset))].mean), [18, 18, 15, 15, 12.5, 12.5, 10]); // CHANGE
    const zero = s.buildDailyTemperatureSeries({ startDate: day('2026-06-01'), endDate: day('2026-06-01'), monthlyNormals: {}, forecastRows: rows, todayISO: '2026-06-01', forecastBlendWeights: { forecastBlendWeight0To3Days: 0 } }); // CHANGE
    assert.equal(zero.days['2026-06-01'], undefined); // CHANGE
}); // CHANGE

test('southern frost gates wrap January and honor the selected normal source', () => { // CHANGE
    const city = makeCity(h, -5); delete city.last_spring_frost_doy; city.latitude = -40; // CHANGE
    const lows = [5, 4, 2, 0, -2, -4, -4, -2, 0, 2, 4, 5]; // CHANGE
    const normals = Object.fromEntries(lows.map((min, i) => [i + 1, { min, max: min + 10, mean: min + 5 }])); // CHANGE
    const climate = s.buildDailyTemperatureSeries({ startDate: day('2026-01-01'), endDate: day('2027-12-31'), monthlyNormals: normals }); // CHANGE
    const planner = new a.Planner(fixture({}, { city, dailyClimate: climate, policy: new s.PolicyFlags({ useSpringFrostGate: true }) })); // CHANGE
    assert.ok(planner.ctx.lastSpringFrostDOY > 250); // CHANGE
    assert.equal(planner.checkSpringFrostGate(day('2026-01-15')).ok, true); // CHANGE
    assert.equal(planner.checkSpringFrostGate(day('2026-07-15')).ok, false); // CHANGE
}); // CHANGE

test('required photoperiod data blocks; optional missing data stays informational', () => { // CHANGE
    const crop = { photoperiod_response: 'long_day', critical_daylength_hours: 14, photoperiod_stage: 'maturity', photoperiod_policy: 'block' }; // CHANGE
    const blocked = a.assessScheduleDate(new a.Planner(fixture(crop)), day('2026-06-01')); // CHANGE
    assert.equal(blocked.status, 'blocked'); // CHANGE
    const optional = a.assessScheduleDate(new a.Planner(fixture({ ...crop, photoperiod_policy: 'warn' })), day('2026-06-01')); // CHANGE
    assert.equal(optional.status, 'compatible'); assert.ok(optional.diagnostics.some(d => d.severity === 'info')); // CHANGE
}); // CHANGE

test('bed effects apply once and do not alter the outdoor calibration denominator', () => { // CHANGE
    const city = { gdd_annual: 3650, gdd_base_c: 5 }; // CHANGE
    const normals = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, { min: 15, max: 25, mean: 20 }])); // CHANGE
    const climate = s.buildDailyTemperatureSeries({ startDate: day('2026-01-01'), endDate: day('2026-12-31'), monthlyNormals: normals }); // CHANGE
    const bed = Object.freeze(s.normalizeBedProfile({ sunExposure: 'full', windExposure: 'sheltered' })); // CHANGE
    const rates = s.buildDailyGddMap({ dailyClimate: climate, city, year: 2026, cropTemp: { Tbase: 5, Tmax: 40 }, bedProfile: bed }); // CHANGE
    const offset = s.bedAirTemperatureOffsetC(bed); // CHANGE
    assert.ok(Math.abs(rates['2026-06-01'] - (15 + offset) * 2 / 3) < 1e-10); // CHANGE: normal baseline is 15 GDD/day; target requires a 2/3 scale.
}); // CHANGE

test('equivalent proposals and direct calculations share stage, bed, climate and yield inputs', async () => { // CHANGE
    const inputs = fixture({}, { bedProfile: neutralBed, minYieldMultiplier: 1.1 }); // CHANGE
    const dailyClimate = inputs.derived().dailyClimate; // CHANGE
    const proposal = await h.proposeLifecycle({ plant: inputs.plant, city: inputs.city, methodId: inputs.methodId, methodCategoryId: inputs.methodCategoryId, primaryDateISO: inputs.startISO, seasonStartYear: inputs.seasonStartYear, harvestWindowDays: inputs.harvestWindowDays, minYieldMultiplier: inputs.minYieldMultiplier, dailyClimate, bedProfile: neutralBed, policy: inputs.policy }); // CHANGE
    const direct = h.computeScheduleResult(inputs); // CHANGE
    assert.equal(proposal.ok, true, proposal.reason); // CHANGE
    assert.equal(proposal.attributePatch.harvest_start, direct.rows[0].harvStart); // CHANGE
    assert.equal(proposal.attributePatch.harvest_end, direct.rows[0].harvEnd); // CHANGE
    assert.deepEqual(proposal.warnings.map(w => w.type), direct.warnings.map(w => w.type)); // CHANGE
}); // CHANGE

/** Explicit GDD fixtures keep reference maturity days independent of calculation budgets. */ // CHANGE
function fixture(patch = {}, inputPatch = {}) { // CHANGE
    const plant = makePlant(h, { gdd_to_maturity: 150, days_maturity: 999, days_germ: 2, days_transplant: 3, ...patch }); // CHANGE
    const city = makeCity(h, 20); // CHANGE
    const methodId = inputPatch.methodId || 'direct_sow.field'; // CHANGE
    const behavior = s.resolveMethodBehavior({ methodId, methodCategoryId: methodId.split('.')[0] }); // CHANGE
    return new s.ScheduleInputs({ plant, city, ...behavior, policy: s.PolicyFlags.fromResolvedBehavior(plant, behavior), startISO: '2026-06-01', seasonEndISO: '2027-12-31', seasonStartYear: 2026, harvestWindowDays: 7, bedProfile: neutralBed, ...inputPatch }); // CHANGE
} // CHANGE

test('calendar parsing rejects normalized dates and accepts real leap days', () => { // CHANGE
    assert.equal(s.parseISODateUTCValue('2026-02-30'), null); // CHANGE
    assert.equal(s.parseISODateUTCValue('2026-02-29'), null); // CHANGE
    assert.equal(s.fmtISO(s.parseISODateUTCValue('2024-02-29')), '2024-02-29'); // CHANGE
}); // CHANGE

test('invalid temperature records are absent while measured zeroes remain valid', () => { // CHANGE
    assert.equal(s.normalizeTemperatureRecord({ min: 20, max: 10, mean: 15 }), null); // CHANGE
    assert.equal(s.normalizeTemperatureRecord({ min: NaN, max: Infinity, mean: -Infinity }), null); // CHANGE
    assert.equal(s.normalizeTemperatureRecord(Object.assign(Object.create(null), { temp_mean_c: 0 })).mean, 0); // CHANGE
    const inputs = fixture({}, { startISO: '2026-02-30' }); // CHANGE
    assert.throws(() => new a.Planner(inputs), /valid schedule dates/); // CHANGE
    assert.throws(() => h.computeScheduleResult(fixture({ days_germ: -1 })), /germination order/); // CHANGE
    assert.throws(() => new a.Planner(fixture({}, { minYieldMultiplier: Infinity })), /finite number/); // CHANGE
}); // CHANGE

test('an impossible stage reports no valid transplant lead without mutating its crop', () => { // CHANGE
    const inputs = fixture({ days_germ: 30, days_transplant: 21 }, { methodId: 'transplant.indoor' }); // CHANGE
    const result = a.resolveTransplantLeadDays(inputs, '2026-06-22', 21); // CHANGE
    assert.equal(result.valid, false); assert.ok(result.reason); assert.equal(inputs.plant.days_transplant, 21); // CHANGE
}); // CHANGE

test('transplant lead bounds retain holes introduced by hard diagnostic policies', () => { // CHANGE
    const base = fixture({ gdd_to_maturity: 300, establishment_temp_max_c: 25, establishment_heat_window_days: 1, establishment_heat_policy: 'block' }, { methodId: 'transplant.indoor' }); // CHANGE
    const baseline = base.derived().dailyClimate; // CHANGE
    const dailyClimate = { ...baseline, days: { ...baseline.days, '2026-06-16': { min: 29, max: 31, mean: 30 }, '2026-06-17': { min: 29, max: 31, mean: 30 } } }; // CHANGE
    const result = a.resolveTransplantLeadDays(new s.ScheduleInputs({ ...base, dailyClimate }), '2026-06-22', 6); // CHANGE
    assert.equal(result.valid, true); assert.equal(result.validDays.includes(4), true); assert.equal(result.validDays.includes(7), true); // CHANGE
    assert.equal(result.validDays.includes(5), false); assert.equal(result.validDays.includes(6), false); assert.equal(result.effectiveDays, 7); // CHANGE
}); // CHANGE

test('zero-day harvests cannot place maturity on the first lethal-cold day', () => { // CHANGE
    const base = fixture({ gdd_to_maturity: 40, days_germ: 1, killtemp_c: 0 }, { harvestWindowDays: 0, dailyRatesMap: { 6: 10 } }); // CHANGE
    const baseline = base.derived().dailyClimate; // CHANGE
    const dailyClimate = { ...baseline, days: { ...baseline.days, '2026-06-04': { min: -5, max: 35, mean: 15 } } }; // CHANGE
    const inputs = new s.ScheduleInputs({ ...base, dailyClimate }); // CHANGE
    assert.throws(() => a.computeAnnualScheduleResult(inputs), /before lethal cold/); // CHANGE
    const result = h.computeScheduleResult(inputs); // CHANGE
    assert.ok(result.rows[0].harvStart < '2026-06-04'); assert.equal(result.rows[0].harvStart, result.rows[0].harvEnd); // CHANGE
    assert.ok(result.warnings.some(warning => warning.type === 'insufficient_gdd_before_cold_scaled_fallback')); // CHANGE
}); // CHANGE

test('annual harvests require GDD even when reference maturity days exist', () => { // CHANGE
    assert.throws(() => h.computeScheduleResult(fixture({ gdd_to_maturity: null, days_maturity: 30 })), /GDD|gdd_to_maturity/); // CHANGE
    const result = h.computeScheduleResult(fixture()); // CHANGE
    assert.equal(result.rows[0].harvStart, '2026-06-10'); // CHANGE
}); // CHANGE

test('resolved window and selected-date assessments retain calibration and cross-year policy', () => { // CHANGE
    const original = fixture(); // CHANGE
    const city = new h.CityClimate({ ...original.city, gdd_base_c: 5, gdd_annual: 1825 }); // CHANGE
    const inputs = fixture({}, { city }); // CHANGE
    const result = a.computeAnnualSowingSeasons({ inputs }); // CHANGE
    const selected = a.assessScheduleDate(new a.Planner(inputs), day(inputs.startISO)); // CHANGE
    assert.equal(selected.timeline.harvestStart.toISOString().slice(0, 10), '2026-06-30'); // CHANGE
    const segment = result.seasons.flatMap(w => w.segments).find(w => inputs.startISO >= w.startISO && inputs.startISO <= w.endISO); // CHANGE
    assert.equal(segment.status, selected.status); // CHANGE
    const noCross = fixture({}, { startISO: '2026-12-29', policy: new s.PolicyFlags({ annualCrossYearHarvestAllowed: false }) }); // CHANGE
    assert.equal(a.assessScheduleDate(new a.Planner(noCross), day(noCross.startISO)).status, 'blocked'); // CHANGE
}); // CHANGE

test('blocking diagnostics are evaluated on a scaled-GDD fallback timeline', () => { // CHANGE
    const inputs = fixture({ gdd_to_maturity: 15000, establishment_temp_max_c: 10, establishment_heat_window_days: 1, establishment_heat_policy: 'block' }); // CHANGE
    const assessment = a.assessScheduleDate(new a.Planner(inputs), day(inputs.startISO)); // CHANGE
    assert.equal(assessment.status, 'blocked'); // CHANGE
    assert.ok(assessment.blockers.some(d => d.factor === 'establishment_heat')); // CHANGE
    assert.throws(() => h.computeScheduleResult(inputs), /Establishment|establishment|Blocked/); // CHANGE
}); // CHANGE

test('permitted scaled GDD is yellow and never falls back to reference days', () => { // CHANGE
    const inputs = fixture({ gdd_to_maturity: 15000, days_maturity: 1 }); // CHANGE
    const assessment = a.assessScheduleDate(new a.Planner(inputs), day(inputs.startISO)); // CHANGE
    assert.equal(assessment.status, 'warning'); // CHANGE
    assert.ok(assessment.warnings.some(w => w.scaleFactor > 1 && w.scaleFactor <= 2)); // CHANGE
    assert.equal(assessment.warnings.some(w => /dtm|days.to.maturity/i.test(w.type)), false); // CHANGE
}); // CHANGE

test('future germination is limited to seed-start methods and harvest must follow establishment', () => { // CHANGE
    assert.throws(() => h.computeScheduleResult(fixture({ gdd_to_maturity: 15, days_germ: 7 })), /germination|milestone|establishment/i); // CHANGE
    const purchased = h.computeScheduleResult(fixture({ gdd_to_maturity: 150, days_germ: 30 }, { methodId: 'transplant.purchased' })); // CHANGE
    assert.equal(purchased.timelines[0].germ, null); // CHANGE
    assert.equal(purchased.rows[0].trans, '2026-06-01'); // CHANGE
}); // CHANGE

test('missing climate fails required checks even at zero soil threshold', () => { // CHANGE
    const inputs = fixture({ soil_temp_min_plant_c: 0 }, { dailyClimate: { days: {}, diagnostics: {} } }); // CHANGE
    const assessment = a.assessScheduleDate(new a.Planner(inputs), day(inputs.startISO)); // CHANGE
    assert.equal(assessment.status, 'blocked'); // CHANGE
    assert.match(assessment.reason, /missing.*climate|climate.*missing|soil.*missing/); // CHANGE
}); // CHANGE

test('forecast-only values outside the eligible horizon are not treated as normals', () => { // CHANGE
    const climate = s.buildDailyTemperatureSeries({ startDate: day('2026-01-01'), endDate: day('2026-02-01'), monthlyNormals: {}, forecastRows: [{ forecast_date: '2026-01-01', temp_mean_c: 20 }, { forecast_date: '2026-02-01', temp_mean_c: 20 }], todayISO: '2026-01-02' }); // CHANGE
    assert.equal(climate.days['2026-01-01'], undefined); // CHANGE
    assert.equal(climate.days['2026-02-01'], undefined); // CHANGE
}); // CHANGE

test('forecast changes do not recalibrate past GDD and partial years cannot inflate heat', () => { // CHANGE
    const normals = Object.fromEntries(Array.from({ length: 12 }, (_, m) => [m + 1, 15])); // CHANGE
    const base = { startDate: day('2026-01-01'), endDate: day('2026-12-31'), monthlyNormals: normals, todayISO: '2026-06-01' }; // CHANGE
    const city = { gdd_annual: 3650, gdd_base_c: 5 }; // CHANGE
    const rates = climate => s.buildDailyGddMap({ dailyClimate: climate, city, cropTemp: { Tbase: 5, Tmax: 40 }, bedProfile: neutralBed, year: 2026 }); // CHANGE
    const cold = rates(s.buildDailyTemperatureSeries(base)); // CHANGE
    const hot = rates(s.buildDailyTemperatureSeries({ ...base, forecastRows: [{ forecast_date: '2026-06-01', temp_mean_c: 30 }] })); // CHANGE
    assert.equal(hot['2026-01-01'], cold['2026-01-01']); // CHANGE
    const partial = rates(s.buildDailyTemperatureSeries({ ...base, endDate: day('2026-01-31') })); // CHANGE
    assert.equal(partial['2026-01-01'], 10); // CHANGE
    assert.equal(partial.__diagnostics.gddScale, 1); // CHANGE
}); // CHANGE

test('annual diagnostics contain annual totals, not multi-year totals', () => { // CHANGE
    const rates = fixture().derived().dailyRates; // CHANGE
    assert.ok(Math.abs(rates.__diagnostics.rawCropAnnualGdd - 5475) < 1e-8); // CHANGE
    assert.ok(Math.abs(rates.__diagnostics.rawCropGddByYear['2027'] - 5475) < 1e-8); // CHANGE
}); // CHANGE

test('one season retains green and yellow segments, hard gaps, and short opportunities', () => { // CHANGE
    const inputs = fixture({ gdd_to_maturity: 60, establishment_temp_max_c: 25, establishment_heat_window_days: 1, establishment_heat_policy: 'warn' }); // CHANGE
    const base = inputs.derived().dailyClimate; // CHANGE
    const days = { ...base.days, '2026-06-10': { min: 30, max: 30, mean: 30 } }; // CHANGE
    const result = a.computeAnnualSowingSeasons({ inputs: fixture({ ...inputs.plant }, { dailyClimate: { ...base, days } }) }); // CHANGE
    const season = result.seasons.find(w => '2026-06-10' >= w.startISO && '2026-06-10' <= w.endISO); // CHANGE
    assert.ok(season.segments.some(w => w.status === 'warning' && w.startISO <= '2026-06-10' && w.endISO >= '2026-06-10')); // CHANGE
    assert.ok(season.segments.some(w => w.status === 'compatible')); // CHANGE
    const block = fixture({ ...inputs.plant, establishment_heat_policy: 'block' }, { dailyClimate: { ...base, days } }); // CHANGE
    const blocked = a.computeAnnualSowingSeasons({ inputs: block }); // CHANGE
    assert.equal(blocked.seasons.some(w => w.startISO <= '2026-06-10' && w.endISO >= '2026-06-10'), false); // CHANGE
    const briefDays = { ...base.days, '2026-06-10': { min: 5, max: 5, mean: 5 }, '2026-06-11': { min: 5, max: 5, mean: 5 } }; // CHANGE
    const tiny = a.computeAnnualSowingSeasons({ inputs: fixture({ establishment_temp_max_c: 10, establishment_heat_window_days: 1, establishment_heat_policy: 'block' }, { dailyClimate: { ...base, days: briefDays } }) }); // CHANGE
    assert.equal(tiny.seasons.length, 1); assert.equal(tiny.seasons[0].startISO, '2026-06-10'); assert.equal(tiny.seasons[0].endISO, '2026-06-11'); // CHANGE
}); // CHANGE

test('transplant lead adjustment keeps the primary date and chooses the nearest valid integer', () => { // CHANGE
    const inputs = fixture({ gdd_to_maturity: 150, days_transplant: 21 }, { methodId: 'transplant.indoor' }); // CHANGE
    const limit = a.resolveTransplantLeadDays(inputs, '2026-06-22', 21); // CHANGE
    assert.equal(limit.valid, true); // CHANGE
    assert.equal(limit.adjusted, true); // CHANGE
    assert.equal(limit.effectiveDays, 8); // CHANGE
    assert.equal(limit.sowISO, '2026-06-14'); // CHANGE
    assert.equal(limit.primaryDateISO, '2026-06-22'); // CHANGE
}); // CHANGE

test('cached sowing windows use the same strict calendar as the calculation engine', () => {
    const state = { windowFeasible: true, activeSowingSeasonId: 'spring', startISO: '2026-02-28',
        sowingSeasons: [{ id: 'spring', startISO: '2026-02-01', endISO: '2026-04-01' }] };
    for (const startISO of ['2026-02-29', '2026-02-30', '2026-04-31']) {
        assert.equal(h.applyDateToExistingSowingWindows(state, { startISO }).applied, false);
        assert.equal(state.startISO, '2026-02-28');
        assert.equal(h.classifySelectedSowDate({ ...state, startISO }).status, 'missing');
    }
    assert.equal(h.applyDateToExistingSowingWindows(state, { startISO: '2026-03-01' }).classification.status, 'feasible');
    assert.equal(h.resolveMethodBehavior, s.resolveMethodBehavior);
    assert.equal(h.solveGddTemperatureOffset, s.solveGddTemperatureOffset);
});
