const assert = require('node:assert/strict'); // CHANGE
const fs = require('node:fs'); // CHANGE
const path = require('node:path'); // CHANGE
const test = require('node:test'); // CHANGE
const { createSchedulerOverlapFixture, waitFor } = require('./helpers/scheduler-overlap-fixture.cjs'); // CHANGE

/** Use the production Bed Settings reader so missing conditions retain their actual unknown status. */ // CHANGE
function fixture(t, profile = {}, label = 'Raised bed (12 in) - Kitchen') { // CHANGE
    const f = createSchedulerOverlapFixture(t); // CHANGE
    f.window.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Beds.js'), 'utf8')); // CHANGE
    f.api.__testWindow.TrellisGardenBeds = f.window.TrellisGardenBeds; // CHANGE
    f.bed.setAttribute('label', label); // CHANGE
    f.bed.setAttribute('bed_conditions_json', JSON.stringify(profile)); // CHANGE
    f.undoManager.clear(); // CHANGE
    return f; // CHANGE
} // CHANGE

/** Resolve controls by their user-facing row label instead of their position in the form. */ // CHANGE
function row(dialog, label) { // CHANGE
    return Array.from(dialog.querySelectorAll('.usl-scheduler-row')).find(element => element.firstElementChild?.textContent === label); // CHANGE
} // CHANGE

for (const mode of ['existing', 'bed-first', 'companion', 'turnover', 'allocation']) test(`${mode} summary shows the full bed label and only the current five known condition types`, async t => { // CHANGE
    const f = fixture(t, { sunExposure: 'full_sun', drainage: 'normal', soilTexture: 'clay', windExposure: 'sheltered', seasonExtension: 'none', fertility: 'high', trellis: 'available', cropProtection: 'insect_netting', bedUse: 'annuals' }); // CHANGE
    if (mode === 'turnover') f.basil.setAttribute('harvest_end', '2026-11-15'); // CHANGE: leave room for an actual turnover after the source harvest.
    const before = f.snapshot(); let pending; // CHANGE
    if (mode === 'bed-first') await f.scheduler.openBedScheduleDialog(f.ui, f.bed); // CHANGE
    else if (['companion', 'turnover'].includes(mode)) await f.scheduler.openDerivedScheduleDialog(f.ui, f.crop, { mode }); // CHANGE
    else if (mode === 'allocation') ({ pending } = await f.openAllocation()); // CHANGE
    else await f.open(); // CHANGE
    const dialog = f.getDialog(), summary = dialog.querySelector('[data-scheduler-bed-context]'); // CHANGE
    assert.equal(summary.style.display, ''); // CHANGE
    assert.equal(summary.textContent, 'Raised bed (12 in) - Kitchen ⌄'); assert.equal(summary.getAttribute('aria-label'), 'Bed conditions: Raised bed (12 in) - Kitchen'); // CHANGE
    assert.equal(summary.getAttribute('aria-expanded'), 'false'); summary.click(); // CHANGE
    assert.equal(dialog.ownerDocument.querySelector('.usl-scheduler-bed-conditions').textContent, 'Sun: full sun\nDrainage: normal\nSoil texture: clay\nWind: sheltered\nSeason extension: none'); // CHANGE
    assert.equal(summary.getAttribute('aria-expanded'), 'true'); dialog.ownerDocument.querySelector('[aria-label="Close bed conditions"]').click(); assert.equal(summary.getAttribute('aria-expanded'), 'false'); // CHANGE
    assert.equal(row(dialog, 'City:'), undefined); // CHANGE
    const city = dialog.querySelector('.usl-city-picker'); // CHANGE
    assert.equal(city.parentElement.style.display, 'none'); // CHANGE
    assert.equal(city.value, '1'); // CHANGE
    assert.equal(row(dialog, 'Sowing window:'), undefined); assert.equal(row(dialog, 'Transplant window:'), undefined); // CHANGE
    assert.match(row(dialog, 'Sowing season:').querySelector('select').selectedOptions[0].textContent, /\(.+-.+\)/); // CHANGE
    assert.equal(f.snapshot(), before); // CHANGE
    f.button('Cancel').click(); if (pending) assert.equal((await pending).action, 'cancel'); // CHANGE
    assert.equal(f.snapshot(), before); // CHANGE
}); // CHANGE

for (const scenario of [ // CHANGE
    { name: 'missing conditions', profile: {}, expected: 'Raised bed (12 in) - Kitchen' }, // CHANGE
    { name: 'mixed unknown and known conditions', profile: { sunExposure: 'unknown', drainage: 'slow', seasonExtension: 'row_cover' }, expected: 'Raised bed (12 in) - Kitchen | Drainage: slow; Season extension: row cover' }, // CHANGE
    { name: 'unnamed bed with known conditions', profile: { sunExposure: 'full_sun' }, label: '  ', expected: 'Garden Bed | Sun: full sun' }, // CHANGE
    { name: 'legacy name attribute', profile: {}, label: '', legacyName: 'Legacy kitchen', expected: 'Legacy kitchen' }, // CHANGE
    { name: 'generated bed type label', profile: {}, label: 'Raised bed (12 in)', expected: 'Raised bed (12 in)' } // CHANGE
]) test(`bed summary handles ${scenario.name} without exposing calculation defaults`, async t => { // CHANGE
    const f = fixture(t, scenario.profile, scenario.label); // CHANGE
    if (scenario.legacyName) f.bed.setAttribute('name', scenario.legacyName); // CHANGE
    await f.open(); const dialog = f.getDialog(), summary = dialog.querySelector('[data-scheduler-bed-context]'); // CHANGE
    const [name, conditions] = scenario.expected.split(' | '); assert.equal(summary.textContent, name + ' ⌄'); assert.equal(summary.getAttribute('aria-label'), 'Bed conditions: ' + name); // CHANGE
    assert.equal(summary.parentElement.hidden, false); summary.click(); assert.equal(dialog.ownerDocument.querySelector('.usl-scheduler-bed-conditions').textContent, conditions ? conditions.split('; ').join('\n') : 'No bed conditions recorded.'); dialog.ownerDocument.querySelector('[aria-label="Close bed conditions"]').click(); // CHANGE
    f.button('Cancel').click(); // CHANGE
}); // CHANGE

test('a crop outside every bed hides its context summary', async t => { // CHANGE
    const f = fixture(t, { sunExposure: 'full_sun' }); // CHANGE
    f.graph.getModel().setGeometry(f.crop, new f.window.mxGeometry(1000, 1000, 80, 100)); // CHANGE
    await f.open(); const dialog = f.getDialog(), summary = dialog.querySelector('[data-scheduler-bed-context]'); // CHANGE
    assert.equal(summary.parentElement.parentElement.hidden, true); assert.equal(dialog.querySelector('[data-scheduler-has-bed]').dataset.schedulerHasBed, 'false'); summary.click(); assert.equal(dialog.ownerDocument.querySelector('[data-scheduler-bed-popover]'), null); // CHANGE
    f.button('Cancel').click(); // CHANGE
}); // CHANGE

test('native scheduler help reveals retained tabs and distinguishes Preview from Save', async t => { // NEW
    const f = fixture(t); // CHANGE: the native scheduler harness already loads the production catalog in its VM.
    const before = f.snapshot(); await f.open(); const dialog = f.getDialog(), owner = dialog.matches('[data-quickstart-surface="scheduler"]') ? dialog : dialog.querySelector('[data-quickstart-surface="scheduler"]'); // NEW
    assert.equal(owner.dataset.quickstartObject, f.crop.id); assert.equal(owner.dataset.quickstartSchedulerMode, 'existing'); // NEW
    const crop = owner.querySelector('[data-quickstart-controls~="schedule-crop"]'); owner.__trellisQuickstartView.revealTargets(['schedule-tasks']); await waitFor(() => owner.dataset.quickstartTab === 'tasks'); // NEW
    owner.__trellisQuickstartView.revealTargets(['schedule-crop']); await waitFor(() => owner.dataset.quickstartTab === 'planting'); assert.equal(owner.querySelector('[data-quickstart-controls~="schedule-crop"]'), crop); // NEW
    const preview = owner.querySelector('[data-quickstart-controls~="schedule-preview"]'), save = owner.querySelector('[data-quickstart-controls~="schedule-save"]'); assert.notEqual(preview, save); assert.equal(preview.textContent, 'Preview'); assert.equal(save.textContent, 'Save'); // NEW
    assert.equal(f.snapshot(), before); f.button('Cancel').click(); // NEW
}); // NEW

test('minimum yield is first in collapsed Advanced and still recalculates and restores the draft', async t => { // CHANGE
    const f = fixture(t); let editor; // CHANGE
    f.plants[0].topt_low_c = 25; // CHANGE: the fixture's 20 C climate predicts less than full yield.
    f.api.__testWindow.Trellis = { sharing: { registerEditor(config) { editor = config; return { touch() {}, dispose() {}, frozen: () => false }; } } }; // CHANGE
    await f.open(); const dialog = f.getDialog(), yieldRow = row(dialog, 'Minimum yield (% of normal):'), input = yieldRow.querySelector('input'); // CHANGE
    const advanced = yieldRow.closest('details'); // CHANGE
    assert.ok(advanced); assert.equal(advanced.open, false); assert.equal(advanced.querySelector('summary').textContent, 'Advanced'); // CHANGE
    assert.equal(yieldRow.parentElement.firstElementChild, yieldRow); // CHANGE
    assert.equal(Array.from(dialog.querySelectorAll('.usl-scheduler-row')).filter(element => element.firstElementChild?.textContent === 'Minimum yield (% of normal):').length, 1); // CHANGE
    assert.equal(input.value, '50'); assert.equal(input.min, '0'); assert.equal(input.max, '100'); assert.equal(input.step, '1'); // CHANGE
    const before = f.snapshot(); advanced.open = true; input.value = '100'; f.dispatch(input, 'input'); // CHANGE
    await waitFor(() => editor.capture().formState.scheduleWarnings.some(warning => warning.type === 'yield_multiplier_below_minimum')); // CHANGE
    const saved = editor.capture(); assert.equal(saved.formState.minYieldMultiplier, 1); // CHANGE
    input.value = '50'; f.dispatch(input, 'input'); // CHANGE
    await waitFor(() => !editor.capture().formState.scheduleWarnings.some(warning => warning.type === 'yield_multiplier_below_minimum')); // CHANGE
    await editor.restore(saved); assert.equal(input.value, '100'); assert.equal(editor.capture().formState.minYieldMultiplier, 1); // CHANGE
    f.button('Tasks').click(); f.button('Schedule').click(); assert.equal(row(dialog, 'Minimum yield (% of normal):').querySelector('input'), input); // CHANGE
    assert.equal(f.snapshot(), before); f.button('Cancel').click(); // CHANGE
}); // CHANGE

test('transplant and perennial modes keep the simplified fields and existing visibility rules', async t => { // CHANGE
    const f = fixture(t, {}, 'Kitchen'); await f.open(); // CHANGE
    const dialog = f.getDialog(), method = row(dialog, 'Planting method:').querySelector('select'); // CHANGE
    method.value = Array.from(method.options).find(option => option.textContent === 'Indoor transplant').value; f.dispatch(method, 'change'); // CHANGE
    await waitFor(() => row(dialog, 'Transplant season:')); // CHANGE
    assert.equal(row(dialog, 'Transplant window:'), undefined); assert.equal(row(dialog, 'Sowing window:'), undefined); // CHANGE
    f.button('Cancel').click(); // CHANGE
    Object.assign(f.plants[0], { annual: 0, perennial: 1, lifespan_years: 3 }); // CHANGE
    await f.open(); const perennial = f.getDialog(); // CHANGE
    assert.equal(row(perennial, 'Sowing season:').style.display, 'none'); // CHANGE
    assert.equal(Array.from(perennial.querySelectorAll('.usl-scheduler-section')).find(section => section.querySelector('.usl-scheduler-section-heading').textContent === 'Timeline').style.display, 'none'); // CHANGE
    assert.equal(row(perennial, 'Days to first harvest:').style.display, 'none'); // CHANGE
    assert.equal(row(perennial, 'Lifespan end:').querySelector('input').disabled, false); // CHANGE
    assert.equal(perennial.querySelector('[data-scheduler-bed-context]').textContent, 'Kitchen ⌄'); // CHANGE
    assert.ok(row(perennial, 'Minimum yield (% of normal):').closest('details')); // CHANGE
    f.button('Cancel').click(); // CHANGE
}); // CHANGE

test('allocation yield stays locked after expanding Advanced and unlocking lifecycle settings', async t => { // CHANGE
    const f = fixture(t); const { pending } = await f.openAllocation(); // CHANGE
    const dialog = f.getDialog(), input = row(dialog, 'Minimum yield (% of normal):').querySelector('input'); // CHANGE
    input.closest('details').open = true; assert.equal(input.disabled, true); // CHANGE
    const lock = row(dialog, 'Lock lifecycle:').querySelector('input'); lock.checked = false; f.dispatch(lock, 'change'); // CHANGE
    assert.equal(input.disabled, true); f.button('Cancel').click(); assert.equal((await pending).action, 'cancel'); // CHANGE
}); // CHANGE
