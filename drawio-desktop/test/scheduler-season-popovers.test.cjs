const assert = require('node:assert/strict'); // CHANGE
const test = require('node:test'); // CHANGE
const { createSchedulerSeasonFixture } = require('./helpers/scheduler-season-fixture.cjs'); // CHANGE
const { waitFor } = require('./helpers/scheduler-overlap-fixture.cjs'); // CHANGE

/** Activate controls in native pointer order, including the capture-phase dismissal listener. */ // CHANGE
function click(f, element) { f.dispatch(element, 'pointerdown'); element.focus(); element.click(); } // CHANGE
const timing = f => f.dialog.querySelector('[data-scheduler-timing-popover]'); // CHANGE
const action = (container, text) => [...container.querySelectorAll('button')].find(button => button.textContent === text && !button.closest('[hidden]')); // CHANGE

test('window hover cannot dismiss timing controls, discard edits, or replace their confirmation', async t => { // CHANGE
    const f = await createSchedulerSeasonFixture(t, { multiple: false }); click(f, f.marker('HARVEST_END')); await waitFor(() => timing(f)); // CHANGE
    const popup = timing(f), input = popup.querySelector('[data-timing-days]'); input.value = '14'; f.dispatch(input, 'input'); // CHANGE
    const band = f.dialog.querySelector('.usl-scheduler-window-trigger'); f.dispatch(band, 'mouseover'); // CHANGE
    assert.equal(timing(f), popup); assert.equal(input.value, '14'); assert.equal(f.dialog.querySelector('[data-scheduler-window-popover]'), null); // CHANGE
    click(f, f.marker('HARVEST_END')); await waitFor(() => popup.querySelector('[data-scheduler-timing-navigation]')); // CHANGE
    f.dispatch(band, 'mouseover'); band.focus(); // CHANGE
    assert.equal(timing(f), popup); assert.ok(popup.querySelector('[data-scheduler-timing-navigation]')); assert.equal(input.value, '14'); // CHANGE
    action(popup, 'Keep editing').click(); assert.equal(f.api.__testWindow.document.activeElement, input); // CHANGE
}); // CHANGE

test('one season uses a tooltip and keeps the standalone canonical picker hidden', async t => { // CHANGE
    const f = await createSchedulerSeasonFixture(t, { multiple: false }), band = f.dialog.querySelector('.usl-scheduler-window-trigger'); // CHANGE
    assert.equal(f.season().closest('.usl-scheduler-row').hidden, true); assert.ok(f.dialog.querySelector('[data-scheduler-selected-season]')); // CHANGE
    f.dispatch(band, 'mouseover'); const popup = f.dialog.querySelector('[data-scheduler-window-popover]'); // CHANGE
    assert.ok(popup); assert.equal(popup.getAttribute('role'), 'tooltip'); assert.equal(popup.textContent, band.dataset.warningDetails); assert.equal(popup.querySelector('select'), null); assert.equal(f.popup(), null); // CHANGE
}); // CHANGE

test('warning windows keep their own concise estimate through pointer and keyboard interaction', async t => { // CHANGE
    const f = await createSchedulerSeasonFixture(t, { multiple: false, plantPatch: { quality_temp_max_c: 0 } }); // CHANGE
    const warning = scale => ({ type: 'insufficient_gdd_scaled_fallback', deadlineSource: 'fall frost', message: `Using ${scale}x scaled GDD through fall frost.`, summaryMessage: 'Not enough warmth to mature before fall frost; dates are approximate.' }); // CHANGE
    const draft = f.capture(), window = draft.formState.sowingSeasons[0]; // CHANGE
    window.segments = [{ status: 'warning', startISO: window.startISO, endISO: window.endISO, warnings: [warning('1.00')] }]; // CHANGE
    await f.restore(draft); // CHANGE
    const band = f.dialog.querySelector('[data-scheduler-window-kind=warning]'), summary = f.dialog.querySelector('[data-scheduler-summary-field=feasibility]'); // CHANGE
    assert.match(summary.textContent, /Heat may reduce crop quality during harvest\./); // CHANGE: selected-date results are recomputed during restoration.
    f.dispatch(band, 'mouseover'); let popup = f.dialog.querySelector('[data-scheduler-window-popover]'); // CHANGE
    assert.match(popup.textContent, /Too little warmth before frost; dates approximate\./); // CHANGE
    assert.doesNotMatch(popup.textContent, /Heat may reduce crop quality|scaled GDD|1\.00|1\.56/); // CHANGE
    f.dispatch(band, 'mouseout'); band.focus(); popup = f.dialog.querySelector('[data-scheduler-window-popover]'); // CHANGE
    assert.equal(popup.textContent, band.getAttribute('aria-label')); // CHANGE
    popup.dispatchEvent(new f.api.__testWindow.document.defaultView.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); // CHANGE
    assert.equal(f.dialog.querySelector('[data-scheduler-window-popover]'), null); // CHANGE
    assert.equal(f.api.__testWindow.document.activeElement, band); // CHANGE
}); // CHANGE

test('multiple seasons open the existing picker on click, without changing dates, and toggle closed', async t => { // CHANGE
    const f = await createSchedulerSeasonFixture(t), original = JSON.stringify(f.capture()), select = f.season(); // CHANGE
    f.dispatch(f.window('spring'), 'mouseover'); f.window('spring').focus(); assert.equal(f.popup(), null); assert.equal(f.dialog.querySelector('[data-scheduler-window-popover]'), null); // CHANGE
    click(f, f.window('spring')); await waitFor(() => f.popup()); // CHANGE
    assert.equal(f.popup().querySelector('select'), select); assert.equal(select.value, 'autumn'); assert.equal(f.api.__testWindow.document.activeElement, select); // CHANGE
    assert.equal(JSON.stringify(f.capture()), original); click(f, f.window('spring')); await waitFor(() => !f.popup()); // CHANGE
    assert.equal(select.closest('.usl-scheduler-row').hidden, true); assert.equal(f.window('spring').getAttribute('aria-expanded'), 'false'); // CHANGE
}); // CHANGE

test('immediate season switching keeps the picker and focus while restoring each previous start date', async t => { // CHANGE
    const f = await createSchedulerSeasonFixture(t), graph = f.snapshot(); click(f, f.window('autumn')); await waitFor(() => f.popup()); // CHANGE
    const popup = f.popup(), select = f.season(); await f.choose('spring'); // CHANGE
    assert.equal(f.capture().formState.startISO, '2026-02-01'); assert.equal(f.popup(), popup); assert.equal(f.api.__testWindow.document.activeElement, select); // CHANGE
    await f.choose('autumn'); assert.equal(f.capture().formState.startISO, '2026-10-17'); assert.equal(f.popup(), popup); // CHANGE
    await f.choose('spring'); assert.equal(f.capture().formState.startISO, '2026-02-01'); // CHANGE
    assert.equal(f.snapshot(), graph); assert.equal(f.state.writes.length, 0); // CHANGE
}); // CHANGE

for (const choice of ['Apply', 'Discard', 'Keep editing']) { // CHANGE
    test(`opening season controls from dirty timing controls follows ${choice}`, async t => { // CHANGE
        const f = await createSchedulerSeasonFixture(t); click(f, f.marker('SOW')); await waitFor(() => timing(f)); // CHANGE
        const popup = timing(f), date = popup.querySelector('input[type=date]'); date.value = '2026-10-20'; f.dispatch(date, 'input'); // CHANGE
        click(f, f.window('spring')); await waitFor(() => popup.querySelector('[data-scheduler-timing-navigation]')); // CHANGE
        assert.equal(f.popup(), null); await waitFor(() => !action(popup, 'Apply').disabled); action(popup, choice).click(); // CHANGE
        if (choice === 'Keep editing') { await waitFor(() => !popup.querySelector('[data-scheduler-timing-navigation]')); assert.equal(timing(f), popup); assert.equal(date.value, '2026-10-20'); } // CHANGE
        else { await waitFor(() => f.popup()); assert.equal(timing(f), null); assert.equal(f.capture().formState.startISO, choice === 'Apply' ? '2026-10-20' : '2026-10-17'); } // CHANGE
    }); // CHANGE
} // CHANGE

test('circle controls replace the picker and window hover stays suppressed until they close', async t => { // CHANGE
    const f = await createSchedulerSeasonFixture(t); click(f, f.window('spring')); await waitFor(() => f.popup()); // CHANGE
    click(f, f.marker('HARVEST_END')); await waitFor(() => timing(f)); assert.equal(f.popup(), null); // CHANGE
    f.dispatch(f.window('autumn'), 'mouseover'); assert.ok(timing(f)); assert.equal(f.popup(), null); assert.equal(f.dialog.querySelector('[data-scheduler-window-popover]'), null); // CHANGE
}); // CHANGE

test('season Escape restores focus, outside clicks and tab changes clean up, and a single remaining season removes the picker', async t => { // CHANGE
    const f = await createSchedulerSeasonFixture(t), view = f.api.__testWindow.document.defaultView; // CHANGE
    click(f, f.window('autumn')); await waitFor(() => f.popup()); f.popup().dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); // CHANGE
    assert.equal(f.popup(), null); assert.equal(f.api.__testWindow.document.activeElement, f.window('autumn')); // CHANGE
    click(f, f.window('spring')); await waitFor(() => f.popup()); f.dispatch(f.dialog, 'pointerdown'); assert.equal(f.popup(), null); // CHANGE
    click(f, f.window('spring')); await waitFor(() => f.popup()); f.button('Tasks').click(); assert.equal(f.popup(), null); // CHANGE
    f.button('Schedule').click(); click(f, f.window('autumn')); await waitFor(() => f.popup()); // CHANGE
    await f.setWindows([f.capture().formState.sowingSeasons.find(season => season.id === 'autumn')]); assert.equal(f.popup(), null); // CHANGE
    f.dispatch(f.window('autumn'), 'mouseover'); assert.ok(f.dialog.querySelector('[data-scheduler-window-popover]')); // CHANGE
}); // CHANGE

test('restoring a scheduler draft clears session date memory', async t => { // CHANGE
    const f = await createSchedulerSeasonFixture(t); click(f, f.window('autumn')); await waitFor(() => f.popup()); await f.choose('spring'); await f.choose('autumn'); // CHANGE
    const draft = f.capture(); draft.formState.startISO = '2026-10-25'; const start = draft.controls.find(control => control.type === 'date' && control.value === '2026-10-17'); start.value = '2026-10-25'; // CHANGE
    await f.restore(draft); click(f, f.window('autumn')); await waitFor(() => f.popup()); await f.choose('spring'); await f.choose('autumn'); // CHANGE
    assert.equal(f.capture().formState.startISO, '2026-10-25'); // CHANGE
}); // CHANGE

test('season memory retains an edited sow date after switching away and back', async t => { // CHANGE
        const f = await createSchedulerSeasonFixture(t); click(f, f.window('autumn')); await waitFor(() => f.popup()); await f.choose('spring'); // CHANGE
        click(f, f.marker('SOW')); await waitFor(() => timing(f)); // CHANGE
        const date = timing(f).querySelector('input[type=date]'); date.value = '2026-02-15'; f.dispatch(date, 'input'); // CHANGE
        await waitFor(() => !action(timing(f), 'Apply').disabled); action(timing(f), 'Apply').click(); // CHANGE
        await waitFor(() => !timing(f) && /Feb 15, 2026/.test(f.marker('SOW').getAttribute('aria-label'))); // CHANGE
        click(f, f.window('spring')); await waitFor(() => f.popup()); await f.choose('autumn'); await f.choose('spring'); // CHANGE
        assert.equal(f.capture().formState.startISO, '2026-02-15'); // CHANGE
}); // CHANGE

test('transplant season memory restores sowing coordinates and the displayed transplant date', async t => { // CHANGE
    const f = await createSchedulerSeasonFixture(t, { transplant: true }); click(f, f.window('autumn')); await waitFor(() => f.popup()); // CHANGE
    await f.choose('spring'); assert.equal(f.capture().formState.startISO, '2026-02-01'); assert.match(f.marker('TRANSPLANT').getAttribute('aria-label'), /Feb 8, 2026/); // CHANGE
    await f.choose('autumn'); assert.equal(f.capture().formState.startISO, '2026-10-17'); assert.match(f.marker('TRANSPLANT').getAttribute('aria-label'), /Oct 24, 2026/); // CHANGE
}); // CHANGE

test('rapid season changes discard late harvest results and keep the latest selection open', async t => { // CHANGE
    const f = await createSchedulerSeasonFixture(t); click(f, f.window('autumn')); await waitFor(() => f.popup()); // CHANGE
    const load = f.api.PlantModel.loadById; let release, started = false; const gate = new Promise(resolve => { release = resolve; }); t.after(() => release()); // CHANGE
    f.api.PlantModel.loadById = async function (...args) { if (!started) { started = true; await gate; } return load.apply(this, args); }; // CHANGE
    let active = 0, finish; const settled = new Promise(resolve => { finish = resolve; }); // CHANGE
    f.api.__testWindow.TrellisLoading = { begin() { active++; return { ready: Promise.resolve(), async finish() { if (--active === 0) finish(); } }; } }; // CHANGE
    f.season().value = 'spring'; f.dispatch(f.season(), 'change'); await waitFor(() => started); // CHANGE
    f.season().value = 'autumn'; f.dispatch(f.season(), 'change'); release(); await settled; // CHANGE
    assert.equal(f.capture().formState.activeSowingSeasonId, 'autumn'); assert.equal(f.capture().formState.startISO, '2026-10-17'); // CHANGE
    assert.ok(f.popup()); assert.equal(f.window('autumn').getAttribute('aria-expanded'), 'true'); assert.match(f.marker('HARVEST_START').getAttribute('aria-label'), /Nov 10, 2026/); // CHANGE
}); // CHANGE

test('no available season shows the empty state without offering a window picker', async t => { // CHANGE
    const f = await createSchedulerSeasonFixture(t); await f.setWindows([], ''); // CHANGE
    assert.equal(f.dialog.querySelector('.usl-scheduler-window-trigger'), null); assert.equal(f.popup(), null); // CHANGE
    assert.match(f.dialog.querySelector('[data-scheduler-selected-season]').textContent, /No feasible sowing season/); assert.equal(f.season().closest('.usl-scheduler-row').hidden, true); // CHANGE
}); // CHANGE
