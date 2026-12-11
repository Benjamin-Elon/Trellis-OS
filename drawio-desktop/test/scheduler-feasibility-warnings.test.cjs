const assert = require('node:assert/strict'); // CHANGE
const test = require('node:test'); // CHANGE
const { loadSchedulerHooks, makeCity, makeInputs, makePlant } = require('./helpers/garden-scheduler-harness.cjs'); // CHANGE
const hooks = loadSchedulerHooks(); // CHANGE

/** Mount production summary text in its actual dialog host. */ // CHANGE
function warningSummary(t, warnings) { // CHANGE
    const document = hooks.__testWindow.document, win = document.defaultView; // CHANGE
    const container = document.createElement('div'); container.className = 'usl-scheduler-dialog'; // CHANGE
    const view = hooks.renderScheduleSummary(); container.appendChild(view.root); document.body.appendChild(container); // CHANGE
    hooks.updateScheduleSummary(view, hooks.buildScheduleViewState({ scheduleWarnings: warnings })); // CHANGE
    t.after(() => { view.warningPopover.close(); container.remove(); }); // CHANGE
    return { document, win, container, view, warnings: Array.from(view.fields.feasibility.querySelectorAll('[data-scheduler-warning]')), popup: () => container.querySelector('[role="tooltip"]') }; // CHANGE
} // CHANGE

test('quality and yield warnings provide concise summaries while retaining full diagnostic messages', () => { // CHANGE
    const plant = makePlant(hooks, { days_germ: 1, establishment_temp_max_c: 10, quality_temp_max_c: 10, heat_stress_stage: 'harvest_quality', photoperiod_response: 'long_day', critical_daylength_hours: 24, photoperiod_stage: 'harvest_start', chilling_required_days: 20, chilling_temp_max_c: 5 }); // CHANGE
    const city = makeCity(hooks, 20); city.latitude = 45; // CHANGE
    const planner = new hooks.Planner(makeInputs(hooks, { plant, city, minYieldMultiplier: 0.99 })); // CHANGE
    const assessment = hooks.annualCore.assessScheduleDate(planner, new Date('2026-04-01T00:00:00Z')); // CHANGE
    const byFactor = new Map(assessment.warnings.map(warning => [warning.factor || warning.type, warning])); // CHANGE
    for (const [factor, summary] of [['establishment_heat', 'Heat risk during establishment.'], ['quality_heat', 'Heat may reduce crop quality during harvest.'], ['photoperiod', 'Unsuitable day length during harvest.'], ['chilling', 'Not enough chilling before maturity.']]) { // CHANGE
        const warning = byFactor.get(factor); assert.ok(warning, factor); // CHANGE
        assert.equal(warning.summaryMessage, summary); assert.notEqual(warning.message, summary); // CHANGE
        assert.equal(typeof warning.observed, 'number'); assert.equal(typeof warning.threshold, 'number'); // CHANGE
    } // CHANGE
    // Use a hot climate to produce a below-minimum yield without changing the warning's full risk wording. // CHANGE
    const hot = new hooks.Planner(makeInputs(hooks, { plant, city: makeCity(hooks, 39), minYieldMultiplier: 0.5 })); // CHANGE
    const hotAssessment = hooks.annualCore.assessScheduleDate(hot, new Date('2026-04-01T00:00:00Z')); // CHANGE
    const yieldWarning = hotAssessment.warnings.find(warning => warning.type === 'yield_multiplier_below_minimum'); // CHANGE
    assert.equal(yieldWarning.summaryMessage, `Expected yield: ${Math.round(hotAssessment.yieldMultiplier * 100)}% of normal—below your 50% minimum.`); // CHANGE
    assert.match(yieldWarning.message, /yield reduction.*of normal yield/); // CHANGE
}); // CHANGE

test('crop temperature deadlines are described without inventing a frost deadline', () => { // CHANGE
    const city = makeCity(hooks, 20); // CHANGE
    for (const month of [10, 11, 12]) { city[`avg_monthly_high_c${month}`] = 10; city[`avg_monthly_low_c${month}`] = 6; } // CHANGE
    const plant = makePlant(hooks, { tmin_c: 12, tbase_c: 5, gdd_to_maturity: 4200, killtemp_c: -10 }); // CHANGE
    const planner = new hooks.Planner(makeInputs(hooks, { plant, city })); // CHANGE
    const assessment = hooks.annualCore.assessScheduleDate(planner, new Date('2026-04-01T00:00:00Z')); // CHANGE
    const warning = assessment.warnings.find(item => item.type === 'insufficient_gdd_scaled_fallback'); // CHANGE
    assert.ok(warning, JSON.stringify(assessment)); // CHANGE
    assert.equal(warning.deadlineSource, 'crop temperature deadline'); // CHANGE
    assert.equal(warning.summaryMessage, 'Not enough warmth to mature before the crop temperature limit; dates are approximate.'); // CHANGE
}); // CHANGE

test('summary shows concise text without technical disclosures or merging distinct diagnostics', t => { // CHANGE
    const warnings = [ // CHANGE
        { type: 'insufficient_gdd_scaled_fallback', summaryMessage: 'Not enough warmth; dates are approximate.', message: 'Using 1.06x scaled GDD.', deadlineISO: '2026-10-15' }, // CHANGE
        { summaryMessage: 'Heat risk.', message: 'Mean temperature 30 C exceeds 25 C.' }, // CHANGE
        { summaryMessage: 'Heat risk.', message: 'Mean temperature 32 C exceeds 25 C.' }, // CHANGE
        { summaryMessage: 'Duplicate', message: ' Mean temperature 30 C exceeds 25 C. ' }, // CHANGE
        { type: 'future_warning', message: 'A future warning remains readable.' }, { message: ' ' }, { type: 'empty' } // CHANGE
    ]; // CHANGE
    const f = warningSummary(t, warnings); // CHANGE
    assert.deepEqual(f.warnings.map(warning => warning.textContent), ['Too little warmth; dates approximate.', 'Heat risk.', 'Heat risk.', warnings[4].message]); // CHANGE
    assert.equal(f.view.root.querySelector('svg,img,summary,button,[title],[data-warning-details]'), null); // CHANGE
    f.warnings[0].dispatchEvent(new f.win.MouseEvent('mouseover', { bubbles: true })); f.warnings[0].click(); // CHANGE
    assert.equal(f.popup(), null); assert.doesNotMatch(f.container.innerHTML, /scaled GDD|measure accumulated warmth/); // CHANGE
    assert.equal(warnings[0].message, 'Using 1.06x scaled GDD.', 'presentation must preserve engine diagnostics'); // CHANGE
}); // CHANGE

test('cached season warnings retain concise copy and full explanations', () => { // CHANGE
    const warning = { summaryMessage: 'Heat risk during establishment.', message: 'Establishment mean temperature exceeds the crop limit.' }; // CHANGE
    const state = hooks.buildScheduleViewState({ windowFeasible: true, startISO: '2026-04-01', activeSowingSeasonId: 'spring', sowingSeasons: [{ id: 'spring', label: 'Spring', startISO: '2026-03-01', endISO: '2026-05-31', segments: [{ status: 'warning', startISO: '2026-03-01', endISO: '2026-05-31', warnings: [warning] }] }] }); // CHANGE
    assert.equal(state.feasibility.warningItems[0].message, warning.summaryMessage); // CHANGE
    assert.equal(state.feasibility.warningItems[0].details, warning.message); // CHANGE
}); // CHANGE

test('fresh and cached warning copy preserves deadline meanings, yield percentages and unknown types', t => { // CHANGE
    const warnings = [ // CHANGE
        { type: 'insufficient_gdd_scaled_fallback', deadlineSource: 'fall frost', message: 'Using 1.56x scaled GDD through fall frost.' }, // CHANGE
        { type: 'insufficient_gdd_before_cold_scaled_fallback', message: 'Using 1.25x scaled GDD through lethal cold.' }, // CHANGE
        { type: 'insufficient_gdd_scaled_fallback', summaryMessage: 'Not enough warmth to mature before the crop temperature limit; dates are approximate.', message: 'Legacy crop-temperature diagnostic.' }, // CHANGE
        { type: 'insufficient_gdd_scaled_fallback', deadlineSource: 'scan hard end', message: 'Planning deadline diagnostic.' }, // CHANGE
        { type: 'yield_multiplier_below_minimum', summaryMessage: 'Expected yield: 34% of normal—below your 50% minimum.', message: 'Selected date predicts a 66% yield reduction (34% of normal yield), below your 50% minimum.' }, // CHANGE
        { type: 'future_warning', message: 'An unfamiliar warning remains visible.' } // CHANGE
    ]; // CHANGE
    const expected = ['Too little warmth before frost; dates approximate.', 'Too little warmth before lethal cold; dates approximate.', 'Too little warmth before the crop temperature limit; dates approximate.', 'Too little warmth before the end of the planning period; dates approximate.', 'Yield: 34% of normal (minimum: 50%).', warnings[5].message]; // CHANGE
    const original = JSON.stringify(warnings), f = warningSummary(t, warnings); // CHANGE
    assert.deepEqual(f.warnings.map(warning => warning.textContent), expected); // CHANGE
    const state = hooks.buildScheduleViewState({ windowFeasible: true, startISO: '2026-08-09', activeSowingSeasonId: 'summer', sowingSeasons: [{ id: 'summer', label: 'Summer', startISO: '2026-08-09', endISO: '2026-09-03', segments: [{ status: 'warning', startISO: '2026-08-09', endISO: '2026-09-03', warnings }] }] }); // CHANGE
    assert.deepEqual(Array.from(state.feasibility.warningMessages), expected); assert.equal(JSON.stringify(warnings), original); // CHANGE
    const legacyYield = hooks.buildScheduleViewState({ scheduleWarnings: [{ ...warnings[4], summaryMessage: undefined }] }); // CHANGE
    assert.equal(legacyYield.feasibility.warningMessages[0], expected[4]); // CHANGE
}); // CHANGE

test('refresh clears stale warnings and leaves scheduler keyboard input untouched', t => { // CHANGE
    const f = warningSummary(t, [{ summaryMessage: 'Old warning.', message: 'Old explanation.' }]); // CHANGE
    hooks.updateScheduleSummary(f.view, hooks.buildScheduleViewState({ scheduleWarnings: [] })); // CHANGE
    assert.equal(f.popup(), null); assert.doesNotMatch(f.view.root.textContent, /Old warning|Old explanation/); // CHANGE
    const escape = new f.win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }); // CHANGE
    f.document.body.dispatchEvent(escape); assert.equal(escape.defaultPrevented, false, 'the disposed popover must not intercept scheduler keyboard input'); // CHANGE
    assert.equal(f.view.fields.feasibility.querySelector('ul'), null); // CHANGE
}); // CHANGE

test('real scheduler shows each selected-date risk once and no technical explanation', async t => { // CHANGE
    const { createSchedulerOverlapFixture, waitFor } = require('./helpers/scheduler-overlap-fixture.cjs'); // CHANGE
    const f = createSchedulerOverlapFixture(t); f.plants[0].quality_temp_max_c = 0; // CHANGE
    const baseline = f.snapshot(); await f.open(); // CHANGE
    const dialog = f.getDialog(); await waitFor(() => dialog.querySelector('[data-scheduler-warning]')); // CHANGE
    const summary = dialog.querySelector('[data-scheduler-summary-field=feasibility]'); // CHANGE
    assert.match(summary.textContent, /Heat may reduce crop quality/); // CHANGE
    assert.doesNotMatch(dialog.querySelector('.usl-scheduler-timeline-context').textContent, /Heat may reduce|temperature|scheduling warnings/); // CHANGE
    assert.equal(dialog.querySelector('.usl-scheduler-warning-trigger,[data-warning-details].usl-scheduler-warning-trigger'), null); // CHANGE
    assert.doesNotMatch(dialog.textContent, /This date has scheduling warnings|scaled GDD|Growing degree days/); // CHANGE
    f.ui.hideDialog(); // CHANGE
    assert.equal(f.snapshot(), baseline); // CHANGE
}); // CHANGE
