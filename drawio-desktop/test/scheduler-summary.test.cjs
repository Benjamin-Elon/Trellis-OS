const assert = require('node:assert/strict'); // CHANGE
const test = require('node:test'); // CHANGE
const { createSchedulerSummaryFixture, waitFor } = require('./helpers/scheduler-summary-fixture.cjs'); // CHANGE

test('summary owns five ordered peers, the live year input, and a keyboard-accessible bed popover', async t => { // CHANGE
    const f = createSchedulerSummaryFixture(t), dialog = await f.open(); // CHANGE
    const fields = [...dialog.querySelectorAll('[data-scheduler-summary-field]')]; // CHANGE
    assert.deepEqual(fields.map(node => node.dataset.schedulerSummaryField), ['crop', 'context', 'feasibility', 'bed', 'year']); // CHANGE
    assert.equal(fields[1].textContent, 'CityTest City'); assert.equal(fields[4].querySelector('input').value, '2026'); // CHANGE
    assert.equal(dialog.querySelector('.usl-scheduler-header').querySelector('input'), null); // CHANGE
    const growing = [...dialog.querySelectorAll('.usl-scheduler-section')].find(node => node.querySelector('.usl-scheduler-section-heading')?.textContent === 'Growing method'); // CHANGE
    assert.ok(growing); assert.equal(growing.querySelector('[data-scheduler-bed-context]'), null); // CHANGE
    const trigger = fields[3].querySelector('button'); trigger.click(); // CHANGE
    const popup = dialog.querySelector('[data-scheduler-bed-popover]'); assert.ok(popup); assert.match(popup.textContent, /No bed conditions recorded/); // CHANGE
    assert.equal(trigger.getAttribute('aria-expanded'), 'true'); // CHANGE
    popup.dispatchEvent(new f.api.__testWindow.document.defaultView.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); // CHANGE
    assert.equal(dialog.querySelector('[data-scheduler-bed-popover]'), null); assert.equal(f.api.__testWindow.document.activeElement, trigger); // CHANGE
    trigger.click(); dialog.dispatchEvent(new f.api.__testWindow.document.defaultView.Event('pointerdown', { bubbles: true })); // CHANGE
    assert.equal(dialog.querySelector('[data-scheduler-bed-popover]'), null); // CHANGE
    f.button('Cancel').click(); // CHANGE
}); // CHANGE

test('bed saves preserve dirty schedule and task drafts, update previews and remain after scheduler cancellation', async t => { // CHANGE
    const f = createSchedulerSummaryFixture(t), dialog = await f.open(), original = f.snapshot(); // CHANGE
    const before = f.schedulerConfig.capture(), year = dialog.querySelector('[aria-label="Season start year"]'); // CHANGE
    year.value = '2027'; f.dispatch(year, 'input'); await waitFor(() => f.schedulerConfig.capture().formState.seasonStartYear === 2027); // CHANGE
    const draft = f.schedulerConfig.capture(); draft.taskRules[0].title = 'Keep my task edit'; await f.schedulerConfig.restore(draft); // CHANGE
    const date = f.schedulerConfig.capture().formState.startISO; assert.equal(f.schedulerEditor.dirty(), true); // CHANGE: read the sow date independently of the lifespan field's DOM position.
    await f.editBed(); assert.equal(f.stack.length, 2); assert.equal(f.decisions.includes('decision'), false); // CHANGE
    const sun = f.bedControl('Sun exposure'); assert.ok(sun); sun.value = 'full_sun'; f.dispatch(sun, 'change'); // CHANGE
    f.button('Save').click(); await waitFor(() => f.stack.length === 1); // CHANGE
    assert.equal(f.getDialog(), dialog); assert.equal(year.value, '2027'); assert.equal(f.schedulerConfig.capture().formState.startISO, date); // CHANGE: verify the selected sow date rather than the first date control.
    const after = f.schedulerConfig.capture(); assert.equal(after.formState.bedProfile.sunExposure, 'full_sun'); assert.equal(after.taskRules[0].title, 'Keep my task edit'); // CHANGE
    assert.equal(f.schedulerEditor.dirty(), true); assert.equal(f.crop.getAttribute('season_start_year'), '2026'); // CHANGE
    const bedApi = f.api.__testWindow.TrellisGardenBeds; assert.equal(bedApi.readBedConditions(f.bed).sunExposure, 'full_sun'); // CHANGE
    assert.notEqual(f.snapshot(), original); f.button('Cancel').click(); // CHANGE
    assert.equal(bedApi.readBedConditions(f.bed).sunExposure, 'full_sun'); assert.equal(f.crop.getAttribute('sow_date'), before.formState.startISO); // CHANGE
}); // CHANGE

test('Cancel and window-close return to the same draft without applying bed edits; parent closure disposes its child', async t => { // CHANGE
    const f = createSchedulerSummaryFixture(t), dialog = await f.open(), before = f.snapshot(); // CHANGE
    for (const cancel of [true, false]) { // CHANGE
        await f.editBed(); const sun = f.bedControl('Sun exposure'); sun.value = 'full_sun'; f.dispatch(sun, 'change'); // CHANGE
        if (cancel) f.button('Cancel').click(); else f.ui.hideDialog(); // CHANGE
        await waitFor(() => f.stack.length === 1 && f.api.__testWindow.document.activeElement === dialog.querySelector('[data-scheduler-bed-context]')); assert.equal(f.getDialog(), dialog); assert.equal(f.snapshot(), before); // CHANGE
    } // CHANGE
    await f.editBed(); f.schedulerEditor.dispose(true); await waitFor(() => f.stack.length === 1); // CHANGE
    assert.equal(f.decisions.includes('decision'), false); f.button('Cancel').click(); // CHANGE
}); // CHANGE

test('known-only popover conditions retain None and canonical names without exposing IDs', async t => { // CHANGE
    const f = createSchedulerSummaryFixture(t), api = f.api.__testWindow.TrellisGardenBeds; // CHANGE
    api.writeBedConditions(f.bed, { sunExposure: 'full_sun', drainage: 'unknown', seasonExtension: 'none' }); // CHANGE
    const dialog = await f.open(); dialog.querySelector('[data-scheduler-bed-context]').click(); // CHANGE
    const text = dialog.querySelector('[data-scheduler-bed-popover]').textContent; // CHANGE
    assert.match(text, /Sun: full sun/i); assert.match(text, /Season extension: none/i); assert.doesNotMatch(text, /Drainage:|unknown/); // CHANGE
    dialog.querySelector('[aria-label="Close bed conditions"]').click(); f.button('Cancel').click(); // CHANGE
}); // CHANGE

test('allocation summary keeps year locked and its bed popover view only', async t => { // CHANGE
    const f = createSchedulerSummaryFixture(t); // CHANGE
    const { pending } = await f.openAllocation(); // CHANGE
    const dialog = f.active(); assert.equal(dialog.querySelector('[aria-label="Season start year"]').disabled, true); // CHANGE
    dialog.querySelector('[data-scheduler-bed-context]').click(); const popup = dialog.querySelector('[data-scheduler-bed-popover]'); // CHANGE
    assert.ok(popup); assert.equal([...popup.querySelectorAll('button')].some(node => node.textContent === 'Edit bed conditions'), false); // CHANGE
    f.button('Cancel').click(); await pending; // CHANGE
}); // CHANGE

test('absent beds omit their summary field and retain the editable year', async t => { // CHANGE
    const f = createSchedulerSummaryFixture(t); f.graph.removeCells([f.bed]); // CHANGE
    const dialog = await f.open(), summary = dialog.querySelector('.usl-scheduler-summary'); // CHANGE
    assert.equal(summary.dataset.schedulerHasBed, 'false'); assert.equal(summary.querySelector('[data-scheduler-summary-field="bed"]').hidden, true); // CHANGE
    assert.equal(summary.querySelector('[aria-label="Season start year"]').disabled, false); f.button('Cancel').click(); // CHANGE
}); // CHANGE

test('failed bed refresh blocks schedule saves until retry succeeds without rolling back the saved bed', async t => { // CHANGE
    const f = createSchedulerSummaryFixture(t), dialog = await f.open(), root = f.api.__testWindow, query = root.dbBridge.query; // CHANGE
    await f.editBed(); const sun = f.bedControl('Sun exposure'); sun.value = 'full_sun'; f.dispatch(sun, 'change'); // CHANGE
    let failed = true; root.dbBridge.query = async (...args) => { if (failed && /FROM\s+Plants\b/i.test(args[1])) throw new Error('Injected bed refresh failure'); return query(...args); }; // CHANGE
    f.button('Save').click(); await waitFor(() => f.stack.length === 1); // CHANGE
    assert.equal(root.TrellisGardenBeds.readBedConditions(f.bed).sunExposure, 'full_sun'); // CHANGE
    assert.match(dialog.textContent, /preview could not refresh/); const savedBed = f.snapshot(); // CHANGE
    assert.equal(await f.schedulerConfig.save({ closeAfter: false }), false); assert.equal(f.snapshot(), savedBed); // CHANGE
    failed = false; assert.equal(await f.schedulerConfig.save({ closeAfter: false }), true); // CHANGE
    assert.ok(f.crop.getAttribute('sun_exposure') == null); f.button('Cancel').click(); // CHANGE: bed conditions never become crop overrides.
}); // CHANGE

test('a saved bed change invalidates the already-saved schedule fingerprint', async t => { // CHANGE
    const f = createSchedulerSummaryFixture(t); await f.open(); // CHANGE
    assert.equal(await f.schedulerConfig.save({ closeAfter: false }), true); const taskCalls = f.state.taskCalls; // CHANGE
    await f.editBed(); const sun = f.bedControl('Sun exposure'); sun.value = 'full_sun'; f.dispatch(sun, 'change'); f.button('Save').click(); // CHANGE
    await waitFor(() => f.stack.length === 1); // CHANGE
    assert.equal(await f.schedulerConfig.save({ closeAfter: false }), true); assert.ok(f.state.taskCalls > taskCalls); f.button('Cancel').click(); // CHANGE
}); // CHANGE

test('global Save applies bed changes and awaits refreshed inputs before saving the retained schedule', async t => { // CHANGE
    const f = createSchedulerSummaryFixture(t); await f.open(); const date = f.schedulerConfig.capture().formState.startISO; // CHANGE: Crop now mounts lifespan end before the sow-date control.
    await f.editBed(); const sun = f.bedControl('Sun exposure'); sun.value = 'full_sun'; f.dispatch(sun, 'change'); // CHANGE
    await f.holds.commitOpenEditors(); // CHANGE
    assert.equal(f.api.__testWindow.TrellisGardenBeds.readBedConditions(f.bed).sunExposure, 'full_sun'); // CHANGE
    assert.equal(f.schedulerConfig.capture().formState.bedProfile.sunExposure, 'full_sun'); assert.equal(f.schedulerEditor.dirty(), false); // CHANGE
    assert.equal(f.crop.getAttribute('sow_date'), date); assert.ok(f.state.taskCalls > 0); assert.equal(f.decisions.includes('decision'), false); // CHANGE
    f.button('Cancel').click(); await waitFor(() => f.stack.length === 1); f.button('Cancel').click(); // CHANGE
}); // CHANGE

test('closing the scheduler during an awaited bed refresh prevents late preview publication', async t => { // CHANGE
    const f = createSchedulerSummaryFixture(t); await f.open(); await f.editBed(); // CHANGE
    const root = f.api.__testWindow, query = root.dbBridge.query; let release; // CHANGE
    root.dbBridge.query = async (...args) => { if (!release && /FROM\s+Plants\b/i.test(args[1])) await new Promise(resolve => { release = resolve; }); return query(...args); }; // CHANGE
    const sun = f.bedControl('Sun exposure'); sun.value = 'full_sun'; f.dispatch(sun, 'change'); f.button('Save').click(); // CHANGE
    await waitFor(() => release); const before = JSON.stringify(f.schedulerConfig.capture()), model = f.snapshot(); // CHANGE
    f.schedulerConfig.discard(); assert.equal(f.stack.length, 0); release(); // CHANGE
    await new Promise(resolve => setTimeout(resolve, 30)); // CHANGE: flush the released fixture promise, including the bed editor's close notification.
    assert.equal(f.stack.length, 0); assert.equal(f.snapshot(), model); assert.equal(JSON.stringify(f.schedulerConfig.capture()), before); // CHANGE
}); // CHANGE
