const assert = require('node:assert/strict'); // CHANGE
const test = require('node:test'); // CHANGE
const { loadSchedulerHooks, makeCity, makeInputs, makePlant } = require('./helpers/garden-scheduler-harness.cjs'); // CHANGE
const hooks = loadSchedulerHooks(); // CHANGE

/** Mount production summary controls in a dialog so events and description ownership behave normally. */ // CHANGE
function warningSummary(t, warnings) { // CHANGE
    const document = hooks.__testWindow.document, win = document.defaultView; // CHANGE
    const container = document.createElement('div'); container.className = 'usl-scheduler-dialog'; // CHANGE
    const view = hooks.renderScheduleSummary(); container.appendChild(view.root); document.body.appendChild(container); // CHANGE
    hooks.updateScheduleSummary(view, hooks.buildScheduleViewState({ scheduleWarnings: warnings })); // CHANGE
    t.after(() => { view.warningPopover.close(); container.remove(); }); // CHANGE
    return { document, win, container, view, triggers: Array.from(view.fields.feasibility.querySelectorAll('button')), popup: () => container.querySelector('[role="tooltip"]') }; // CHANGE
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

test('summary pairs concise copy and complete details without merging distinct warnings', t => { // CHANGE
    const warnings = [ // CHANGE
        { type: 'insufficient_gdd_scaled_fallback', summaryMessage: 'Not enough warmth; dates are approximate.', message: 'Using 1.06x scaled GDD.', deadlineISO: '2026-10-15' }, // CHANGE
        { summaryMessage: 'Heat risk.', message: 'Mean temperature 30 C exceeds 25 C.' }, // CHANGE
        { summaryMessage: 'Heat risk.', message: 'Mean temperature 32 C exceeds 25 C.' }, // CHANGE
        { summaryMessage: 'Duplicate', message: ' Mean temperature 30 C exceeds 25 C. ' }, // CHANGE
        { type: 'future_warning', message: 'A future warning remains readable.' }, { message: ' ' }, { type: 'empty' } // CHANGE
    ]; // CHANGE
    const f = warningSummary(t, warnings); // CHANGE
    assert.deepEqual(f.triggers.map(trigger => trigger.textContent), [warnings[0].summaryMessage, 'Heat risk.', 'Heat risk.', warnings[4].message]); // CHANGE
    assert.equal(f.view.root.querySelector('svg,img,summary'), null); assert.equal(f.triggers[0].hasAttribute('title'), false); // CHANGE
    f.triggers[0].focus(); // CHANGE
    assert.match(f.popup().textContent, /1.06x scaled GDD/); assert.match(f.popup().textContent, /measure accumulated warmth/); // CHANGE
    assert.match(f.popup().textContent, /does not mean enough warmth/); assert.match(f.popup().textContent, /2026-10-15/); // CHANGE
    assert.equal(f.triggers[0].getAttribute('aria-describedby'), f.popup().id); // CHANGE
}); // CHANGE

test('cached season warnings retain concise copy and full explanations', () => { // CHANGE
    const warning = { summaryMessage: 'Heat risk during establishment.', message: 'Establishment mean temperature exceeds the crop limit.' }; // CHANGE
    const state = hooks.buildScheduleViewState({ windowFeasible: true, startISO: '2026-04-01', activeSowingSeasonId: 'spring', sowingSeasons: [{ id: 'spring', label: 'Spring', startISO: '2026-03-01', endISO: '2026-05-31', segments: [{ status: 'warning', startISO: '2026-03-01', endISO: '2026-05-31', warnings: [warning] }] }] }); // CHANGE
    assert.equal(state.feasibility.warningItems[0].message, warning.summaryMessage); // CHANGE
    assert.equal(state.feasibility.warningItems[0].details, warning.message); // CHANGE
}); // CHANGE

test('hover transit preserves the explanation, then restores keyboard focus ownership', async t => { // CHANGE
    const f = warningSummary(t, [{ summaryMessage: 'First warning.', message: 'First details.' }, { summaryMessage: 'Second warning.', message: 'Second details.' }]); // CHANGE
    const [first, second] = f.triggers; first.focus(); // CHANGE
    second.dispatchEvent(new f.win.MouseEvent('mouseover', { bubbles: true })); // CHANGE
    assert.equal(f.popup().textContent, 'Second details.'); assert.equal(first.hasAttribute('aria-describedby'), false); // CHANGE
    second.dispatchEvent(new f.win.MouseEvent('mouseout', { bubbles: true })); // CHANGE
    f.popup().dispatchEvent(new f.win.MouseEvent('mouseenter')); // CHANGE
    await new Promise(resolve => setTimeout(resolve, 180)); // CHANGE
    assert.equal(f.popup().textContent, 'Second details.', 'the hovered explanation must not switch to the focused warning'); // CHANGE
    f.popup().dispatchEvent(new f.win.MouseEvent('mouseleave')); // CHANGE
    await new Promise(resolve => setTimeout(resolve, 180)); // CHANGE
    assert.equal(f.popup().textContent, 'First details.'); // CHANGE
    first.blur(); assert.equal(f.popup(), null); // CHANGE
    second.dispatchEvent(new f.win.MouseEvent('mouseover', { bubbles: true })); // CHANGE
    second.dispatchEvent(new f.win.MouseEvent('mouseout', { bubbles: true })); // CHANGE
    await new Promise(resolve => setTimeout(resolve, 180)); assert.equal(f.popup(), null); // CHANGE
}); // CHANGE

test('click and keyboard activation toggle pinned details; Escape and outside interaction dismiss them', t => { // CHANGE
    const f = warningSummary(t, [{ message: 'First details.' }, { message: 'Second details.' }]); // CHANGE
    const [first, second] = f.triggers; first.click(); // CHANGE
    first.dispatchEvent(new f.win.MouseEvent('mouseout', { bubbles: true })); // CHANGE
    assert.equal(f.popup().textContent, 'First details.'); first.click(); assert.equal(f.popup(), null); // CHANGE
    second.focus(); assert.equal(f.popup().textContent, 'Second details.'); // CHANGE
    const escape = new f.win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }); // CHANGE
    second.dispatchEvent(escape); assert.equal(escape.defaultPrevented, true); assert.equal(f.popup(), null); // CHANGE
    second.click(); assert.ok(f.popup()); // CHANGE
    f.document.body.dispatchEvent(new f.win.Event('pointerdown', { bubbles: true })); assert.equal(f.popup(), null); // CHANGE
    second.click(); const outside = f.document.createElement('button'); f.container.appendChild(outside); outside.focus(); // CHANGE
    assert.equal(f.popup(), null); // CHANGE
    second.click(); outside.addEventListener('pointerdown', event => event.stopPropagation()); // CHANGE
    outside.dispatchEvent(new f.win.Event('pointerdown', { bubbles: true })); assert.equal(f.popup(), null); // CHANGE: outside dismissal also works on controls with their own event handlers.
}); // CHANGE

test('popover positioning stays inside the dialog and refresh removes stale descriptions and listeners', t => { // CHANGE
    const f = warningSummary(t, [{ message: 'Old explanation.' }]); // CHANGE
    f.container.getBoundingClientRect = () => ({ left: 100, top: 100, right: 500, bottom: 400, width: 400, height: 300 }); // CHANGE
    f.triggers[0].getBoundingClientRect = () => ({ left: 470, top: 360, bottom: 380, width: 20, height: 20 }); // CHANGE
    f.triggers[0].click(); const popup = f.popup(); // CHANGE
    popup.getBoundingClientRect = () => ({ width: 300, height: 120 }); // CHANGE
    f.win.dispatchEvent(new f.win.Event('resize')); // CHANGE
    assert.equal(popup.style.left, '192px'); assert.equal(popup.style.top, '232px'); // CHANGE
    assert.equal(popup.style.maxWidth, '384px'); assert.equal(popup.style.maxHeight, '284px'); // CHANGE
    hooks.updateScheduleSummary(f.view, hooks.buildScheduleViewState({ scheduleWarnings: [] })); // CHANGE
    assert.equal(f.popup(), null); assert.equal(f.triggers[0].hasAttribute('aria-describedby'), false); // CHANGE
    const escape = new f.win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }); // CHANGE
    f.document.body.dispatchEvent(escape); assert.equal(escape.defaultPrevented, false, 'the disposed popover must not intercept scheduler keyboard input'); // CHANGE
    assert.equal(f.view.fields.feasibility.querySelector('ul'), null); // CHANGE
}); // CHANGE

test('closing a real scheduler cleans up a pinned explanation without changing the garden', async t => { // CHANGE
    const { createSchedulerOverlapFixture, waitFor } = require('./helpers/scheduler-overlap-fixture.cjs'); // CHANGE
    const f = createSchedulerOverlapFixture(t); f.plants[0].quality_temp_max_c = 0; // CHANGE
    const baseline = f.snapshot(); await f.open(); // CHANGE
    const dialog = f.getDialog(); await waitFor(() => dialog.querySelector('.usl-scheduler-warning-trigger')); // CHANGE
    const trigger = dialog.querySelector('.usl-scheduler-warning-trigger'); trigger.click(); // CHANGE
    const popup = dialog.querySelector('.usl-scheduler-warning-popover'); assert.ok(popup); // CHANGE
    f.ui.hideDialog(); assert.equal(popup.parentElement, null); assert.equal(trigger.hasAttribute('aria-describedby'), false); // CHANGE
    assert.equal(f.snapshot(), baseline); // CHANGE
}); // CHANGE
