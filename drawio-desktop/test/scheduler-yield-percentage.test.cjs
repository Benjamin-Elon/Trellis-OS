const test = require('node:test'), assert = require('node:assert/strict'); // CHANGE
const { createSchedulerSummaryFixture, waitFor } = require('./helpers/scheduler-summary-fixture.cjs'); // CHANGE
const { createSchedulerOverlapFixture } = require('./helpers/scheduler-overlap-fixture.cjs'); // CHANGE
const control = f => f.getDialog().querySelector('[aria-label="Minimum yield (% of normal)"]'); // CHANGE
test('percentage edits keep engine, collaboration and recovery values fractional, including blank drafts', async t => { // CHANGE
    const f = createSchedulerSummaryFixture(t); await f.open(); const before = f.snapshot(); // CHANGE
    for (const percentage of [0, 29, 50, 100]) { // CHANGE
        const input = control(f); input.value = String(percentage); // CHANGE
        const captured = f.schedulerConfig.capture(), saved = captured.controls.find(item => item.key === input.dataset.trellisScheduleControl); // CHANGE
        assert.equal(captured.formState.minYieldMultiplier, percentage / 100); assert.equal(saved.value, String(percentage / 100)); // CHANGE
        assert.equal(f.schedulerConfig.recovery.capture().schedule.values.minimumYield, String(percentage / 100)); // CHANGE
        input.value = '75'; await f.schedulerConfig.restore(captured); // CHANGE
        assert.equal(control(f).value, String(percentage)); assert.equal(f.schedulerConfig.capture().formState.minYieldMultiplier, percentage / 100); // CHANGE
    } // CHANGE
    control(f).value = ''; const empty = f.schedulerConfig.recovery.capture(); assert.equal(empty.schedule.values.minimumYield, ''); // CHANGE
    control(f).value = '50'; await f.schedulerConfig.recovery.restore(empty); assert.equal(control(f).value, ''); assert.equal(f.snapshot(), before); // CHANGE
}); // CHANGE
test('legacy fractional recovery opens in fresh percentage controls and preserves the original draft schema', async t => { // CHANGE
    const f = createSchedulerSummaryFixture(t); await f.open(); const draft = f.schedulerConfig.recovery.capture(); draft.schedule.values.minimumYield = '0.5'; // CHANGE
    f.ui.hideDialog(); await f.open(); await f.schedulerConfig.recovery.restore(draft); // CHANGE
    assert.equal(control(f).value, '50'); assert.equal(control(f).min, '0'); assert.equal(control(f).max, '100'); assert.equal(control(f).step, '1'); // CHANGE
    assert.equal(f.schedulerConfig.recovery.capture().schedule.values.minimumYield, '0.5'); // CHANGE
}); // CHANGE
test('allocation retains its existing yield-policy lock while displaying a percentage', async t => { // CHANGE
    const f = createSchedulerOverlapFixture(t), before = f.snapshot(), { pending } = await f.openAllocation(); // CHANGE
    assert.equal(control(f).value, '50'); assert.equal(control(f).disabled, true); // CHANGE
    f.button('Cancel').click(); await pending; assert.equal(f.snapshot(), before); // CHANGE
}); // CHANGE
test('Advanced climate controls retain values and useful availability notices without repeating storage or calculation details', async t => { // CHANGE
    const f = createSchedulerSummaryFixture(t); await f.open(); // CHANGE
    const climate = [...f.getDialog().querySelectorAll('.usl-scheduler-section')].find(section => section.querySelector('.usl-scheduler-section-heading')?.textContent === 'Climate model'); // CHANGE
    await waitFor(() => climate.textContent.includes('Using city averages.')); // CHANGE
    assert.doesNotMatch(climate.textContent, /monthly columns|CityWeather|Built-in default|\bDOY\b/); // CHANGE
    const frost = [...climate.querySelectorAll('select')].find(select => select.value === 'p50'); assert.match(frost.selectedOptions[0].textContent, /Typical/); // CHANGE
    assert.equal(f.schedulerConfig.capture().formState.climateModelPolicy.springFrostRisk, 'p50'); // CHANGE
}); // CHANGE
