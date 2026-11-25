const assert = require('node:assert/strict'); // CHANGE
const test = require('node:test'); // CHANGE
const { createSchedulerOverlapFixture, waitFor } = require('./helpers/scheduler-overlap-fixture.cjs'); // CHANGE

test('neighboring milestone clusters remain individually clickable after spreading and boundary clamping', t => { // CHANGE
    const f = createSchedulerOverlapFixture(t); // CHANGE
    for (const percentages of [[79, 81, 86, 88], [96, 98, 99, 100], [0, 0, 1, 2]]) { // CHANGE
        const offsets = f.api.layoutLifecycleTimelineMarkerOffsets(percentages.map(percent => ({ percent })), 500, 24); // CHANGE
        const centers = percentages.map((percent, index) => percent * 5 + offsets[index]); // CHANGE
        assert.ok(centers[0] >= 12 && centers.at(-1) <= 488); // CHANGE
        for (let index = 1; index < centers.length; index++) assert.ok(centers[index] - centers[index - 1] >= 24 - 1e-8); // CHANGE
    } // CHANGE
}); // CHANGE

test('timing editors share their marker anchor, track size changes, and dispose observers without changing focus return', async t => { // CHANGE
    const f = await fixture(t), view = f.api.__testWindow.document.defaultView, observed = []; // CHANGE
    view.ResizeObserver = class { // CHANGE
        constructor(callback) { this.callback = callback; this.targets = []; observed.push(this); } // CHANGE
        observe(target) { this.targets.push(target); } // CHANGE
        disconnect() { this.disconnected = true; } // CHANGE
    }; // CHANGE
    const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height }); // CHANGE
    f.dialog.getBoundingClientRect = () => box(100, 80, 800, 650); // CHANGE
    Object.defineProperties(f.dialog, { offsetWidth: { value: 800 }, offsetHeight: { value: 650 } }); // CHANGE
    const marker = f.dialog.querySelector('[data-usl-lifecycle-stage="HARVEST_END"]'), summary = f.summary('HARVEST_END'); // CHANGE
    let markerTop = 500, height = 150; // CHANGE
    marker.getBoundingClientRect = () => box(700, markerTop, 24, 24); summary.getBoundingClientRect = () => box(200, 650, 180, 20); // CHANGE
    summary.click(); let popup = f.popup(); popup.getBoundingClientRect = () => box(0, 0, 340, height); observed.at(-1).callback(); // CHANGE
    assert.deepEqual(observed.at(-1).targets, [popup, f.dialog]); // CHANGE
    const initial = { left: popup.style.left, top: popup.style.top }; // CHANGE
    assert.deepEqual(initial, { left: '252px', top: '262px' }); // CHANGE
    height = 270; observed.at(-1).callback(); assert.equal(popup.style.top, '142px'); assert.equal(popup.style.left, initial.left); // CHANGE
    height = 150; observed.at(-1).callback(); assert.equal(popup.style.top, initial.top); // CHANGE
    markerTop = 450; f.dialog.dispatchEvent(new view.Event('scroll')); assert.equal(popup.style.top, '212px'); // CHANGE
    markerTop = 500; view.dispatchEvent(new view.Event('resize')); assert.equal(popup.style.top, initial.top); // CHANGE
    f.action('Cancel').click(); assert.equal(view.document.activeElement, summary); assert.equal(observed.at(-1).disconnected, true); // CHANGE
    const closedPosition = popup.style.top; markerTop = 300; observed.at(-1).callback(); assert.equal(popup.style.top, closedPosition); // CHANGE
    markerTop = 500; marker.click(); await waitFor(() => f.popup()); popup = f.popup(); popup.getBoundingClientRect = () => box(0, 0, 340, height); observed.at(-1).callback(); // CHANGE
    assert.deepEqual({ left: popup.style.left, top: popup.style.top }, initial); // CHANGE
    f.action('Cancel').click(); assert.equal(view.document.activeElement, marker); // CHANGE
    marker.remove(); summary.click(); popup = f.popup(); popup.getBoundingClientRect = () => box(0, 0, 340, height); observed.at(-1).callback(); // CHANGE
    assert.equal(popup.style.left, '8px'); assert.equal(popup.style.top, '412px'); // CHANGE
}); // CHANGE

/** Exercise real scheduler controls and capture the applied draft, excluding transient popover input. */ // CHANGE
async function fixture(t, transplant = false, plantOverrides = {}, cropOverrides = {}) { // CHANGE
    const methodId = typeof transplant === 'string' ? transplant : 'transplant.indoor'; // CHANGE
    const f = createSchedulerOverlapFixture(t, { cropAttrs: { ...(transplant ? { method_id: methodId, method_category_id: 'transplant', transplant_date: '2026-10-24' } : {}), ...cropOverrides } }); // CHANGE
    if (typeof transplant === 'string') { // CHANGE
        const bridge = f.api.__testWindow.dbBridge, query = bridge.query; // CHANGE
        bridge.query = async (id, sql, params) => { // CHANGE
            const result = await query(id, sql, params); // CHANGE
            if (/FROM\s+PlantingMethods\b/i.test(sql)) result.rows = [...result.rows, { method_id: methodId, method_category_id: 'transplant', method_name: methodId, tasks_required_json: '{}' }]; // CHANGE
            return result; // CHANGE
        }; // CHANGE
    } // CHANGE
    f.plants[0].days_transplant = 7; // CHANGE
    Object.assign(f.plants[0], plantOverrides); // CHANGE
    let editor; // CHANGE
    f.api.__testWindow.Trellis = { sharing: { registerEditor(config) { editor = config; return { acquire: async () => true, touch() {}, dispose() {}, frozen: () => false }; } } }; // CHANGE
    await f.open(); // CHANGE
    const dialog = f.getDialog(); // CHANGE
    const summary = stage => dialog.querySelector('[data-scheduler-timing-summary="' + stage + '"]'); // CHANGE
    const popup = () => dialog.querySelector('[data-scheduler-timing-popover]'); // CHANGE
    const action = label => [...popup().querySelectorAll('button')].find(button => button.textContent === label); // CHANGE
    async function edit(stage, value) { // CHANGE
        summary(stage).click(); await waitFor(() => popup()); // CHANGE
        const input = popup().querySelector('input[type=number]'); input.value = String(value); f.dispatch(input, 'input'); // CHANGE
        return input; // CHANGE
    } // CHANGE
    return { ...f, dialog, summary, popup, action, edit, capture: () => editor.capture(), restore: draft => editor.restore(draft), save: () => editor.save({ closeAfter: false }) }; // CHANGE
} // CHANGE

test('timing summaries replace visible Harvest and transplant controls; hover and HS details remain read-only', async t => { // CHANGE
    const f = await fixture(t, false, {}, { task_template_json: JSON.stringify({ version: 2, rules: [] }) }); // CHANGE: explicitly exercise the no-task shortcut case.
    assert.equal([...f.dialog.querySelectorAll('.usl-scheduler-section-heading')].some(heading => heading.textContent === 'Harvest'), false); // CHANGE
    assert.equal(f.summary('TRANSPLANT'), null); assert.match(f.summary('HARVEST_END').textContent, /7 days/); // CHANGE
    const oldRow = [...f.dialog.querySelectorAll('.usl-scheduler-row')].find(row => row.textContent.includes('Harvest window days:')); // CHANGE
    assert.ok(oldRow.closest('[hidden]')); // CHANGE
    const marker = stage => f.dialog.querySelector('[data-timeline-stage="' + stage + '"]') || [...f.dialog.querySelectorAll('[data-usl-lifecycle-marker]')].find(button => button.textContent === stage); // CHANGE
    const he = marker('HE'); f.dispatch(he, 'mouseenter'); // CHANGE
    const hover = f.dialog.querySelector('.usl-lifecycle-marker-tooltip').textContent; // CHANGE
    assert.match(hover, /^Harvest end · \w+ \d+, 2026\nConfigured window: 7 days\nClick to edit harvest window$/); // CHANGE
    assert.equal(he.getAttribute('aria-label'), hover); assert.equal(f.summary('HARVEST_END').title, hover); // CHANGE
    assert.ok(f.summary('HARVEST_END').classList.contains('usl-scheduler-timeline-field-highlight')); // CHANGE
    f.dispatch(he, 'mouseleave'); f.dispatch(he, 'focus'); // CHANGE
    assert.equal(f.dialog.querySelector('.usl-lifecycle-marker-tooltip').textContent, hover); // CHANGE
    assert.doesNotMatch(f.summary('HARVEST_START').title, /Click/); // CHANGE
    marker('HS').click(); await waitFor(() => f.popup()); // CHANGE
    assert.equal(f.popup().querySelector('input'), null); // CHANGE
    assert.match(f.popup().querySelector('.usl-scheduler-timing-details').textContent, /^\w+ \d+, 2026\n\d+ days from sowing$/); // CHANGE
    assert.equal(f.action('Edit task rule'), undefined); // CHANGE
    f.action('Close').click(); assert.equal(f.popup(), null); assert.equal(f.api.__testWindow.document.activeElement, marker('HS')); // CHANGE
    f.summary('HARVEST_END').click(); // CHANGE
    assert.equal(f.popup().querySelector('.usl-scheduler-timing-details'), null); // CHANGE
    assert.doesNotMatch(f.popup().textContent, /Current predicted|First harvest:|Harvest end:|growing conditions/); // CHANGE
    f.action('Cancel').click(); // CHANGE
}); // CHANGE

test('harvest Apply stages only the applied value and default choice; Cancel and Escape discard transient edits', async t => { // CHANGE
    const f = await fixture(t), before = f.snapshot(); // CHANGE
    await f.edit('HARVEST_END', 14); f.popup().querySelector('input[type=checkbox]').checked = true; // CHANGE
    assert.equal(f.capture().formState.harvestWindowDays, 7); assert.deepEqual(JSON.parse(JSON.stringify(f.capture().formState.timingDefaultEdits)), {}); // CHANGE
    f.action('Cancel').click(); assert.match(f.summary('HARVEST_END').textContent, /7 days/); // CHANGE
    await f.edit('HARVEST_END', 14); f.popup().querySelector('input[type=checkbox]').checked = true; // CHANGE
    await waitFor(() => !f.action('Apply').disabled); f.action('Apply').click(); // CHANGE
    await waitFor(() => !f.popup() && /14 days/.test(f.summary('HARVEST_END').textContent)); // CHANGE
    const saved = f.capture(); assert.equal(saved.formState.timingDefaultEdits.harvest_window_days.value, 14); // CHANGE
    assert.equal(f.state.writes.length, 0); assert.equal(f.snapshot(), before); // CHANGE
    await f.edit('HARVEST_END', 99); // CHANGE
    f.popup().dispatchEvent(new f.api.__testWindow.document.defaultView.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); // CHANGE
    assert.equal(f.popup(), null); assert.match(f.summary('HARVEST_END').textContent, /14 days/); // CHANGE
    await f.edit('HARVEST_END', 21); await waitFor(() => !f.action('Apply').disabled); f.action('Apply').click(); // CHANGE
    await waitFor(() => /21 days/.test(f.summary('HARVEST_END').textContent)); // CHANGE
    await f.restore(saved); assert.match(f.summary('HARVEST_END').textContent, /14 days/); // CHANGE
    assert.equal(f.capture().formState.timingDefaultEdits.harvest_window_days.value, 14); // CHANGE
    f.button('Cancel').click(); assert.equal(f.state.writes.length, 0); assert.equal(f.snapshot(), before); // CHANGE
}); // CHANGE

test('harvest validation preserves zero-day windows and rejects blank, negative, and fractional entries', async t => { // CHANGE
    const f = await fixture(t); // CHANGE
    for (const value of ['', '-1', '1.5']) { // CHANGE
        await f.edit('HARVEST_END', value); assert.equal(f.action('Apply').disabled, true); f.action('Cancel').click(); // CHANGE
    } // CHANGE
    await f.edit('HARVEST_END', 0); await waitFor(() => !f.action('Apply').disabled); f.action('Apply').click(); // CHANGE
    await waitFor(() => /0 days/.test(f.summary('HARVEST_END').textContent)); // CHANGE
    assert.match(f.summary('HARVEST_END').title, /Configured window: 0 days/); // CHANGE
    assert.equal(f.capture().formState.firstHarvestISO, f.capture().formState.lastHarvestISO); // CHANGE
}); // CHANGE

test('minimal transplant editor applies a valid lead with a fixed transplant date and restores inheritance', async t => { // CHANGE
    const f = await fixture(t, true); // CHANGE
    const marker = [...f.dialog.querySelectorAll('[data-usl-lifecycle-marker]')].find(marker => marker.textContent === 'T'); // CHANGE
    assert.match(marker.getAttribute('aria-label'), /^Transplant · Oct 24, 2026\nTransplant lead: 7 days\nClick to edit transplant lead$/); // CHANGE
    assert.equal(f.summary('TRANSPLANT').title, marker.getAttribute('aria-label')); // CHANGE
    assert.match(f.summary('TRANSPLANT').textContent, /7 days/); // CHANGE
    await f.edit('TRANSPLANT', 9); // CHANGE
    assert.equal(f.popup().querySelector('.usl-scheduler-timing-details'), null); assert.doesNotMatch(f.popup().textContent, /Edit task|Edit transplant|Sow date:|Crop default:/); // CHANGE
    assert.equal(f.popup().querySelectorAll('input[type=checkbox]').length, 1); // CHANGE
    await waitFor(() => !f.action('Apply').disabled); f.action('Apply').click(); // CHANGE
    await waitFor(() => /9 days/.test(f.summary('TRANSPLANT').textContent)); // CHANGE
    const applied = f.capture(); assert.equal(applied.formState.startISO, '2026-10-15'); assert.equal(applied.formState.transplantDaysOverrideEnabled, true); // CHANGE
    assert.equal(applied.controls.find(control => control.type === 'date' && control.value === '2026-10-24')?.value, '2026-10-24'); // CHANGE
    f.summary('TRANSPLANT').click(); f.action('Use crop default').click(); // CHANGE
    await waitFor(() => !f.action('Apply').disabled); f.action('Apply').click(); // CHANGE
    await waitFor(() => /7 days/.test(f.summary('TRANSPLANT').textContent)); // CHANGE
    assert.equal(f.capture().formState.transplantDaysOverrideEnabled, false); assert.equal(f.capture().formState.startISO, '2026-10-17'); // CHANGE
}); // CHANGE

test('invalid transplant lead stays entered, reports valid ranges, and cannot mutate the applied draft', async t => { // CHANGE
    const f = await fixture(t, true), before = f.capture().formState.startISO; // CHANGE
    const input = await f.edit('TRANSPLANT', 3); // CHANGE
    await waitFor(() => !f.popup().querySelector('.usl-scheduler-timing-error').hidden); // CHANGE
    assert.equal(input.value, '3'); assert.equal(f.action('Apply').disabled, true); // CHANGE
    assert.match(f.popup().querySelector('.usl-scheduler-timing-error').textContent, /Valid lead days:/); // CHANGE
    assert.equal(f.capture().formState.startISO, before); assert.equal(f.capture().formState.transplantDaysOverrideEnabled, false); // CHANGE
}); // CHANGE

test('timing popovers close on outside click, tab changes, and allocation locks prevent editing', async t => { // CHANGE
    const f = await fixture(t); // CHANGE
    await f.edit('HARVEST_END', 14); // CHANGE
    f.dialog.dispatchEvent(new f.api.__testWindow.document.defaultView.Event('pointerdown', { bubbles: true })); assert.equal(f.popup(), null); // CHANGE
    f.summary('HARVEST_END').click(); f.button('Tasks').click(); assert.equal(f.popup(), null); // CHANGE
    f.button('Schedule').click(); f.button('Cancel').click(); // CHANGE
    const { pending } = await f.openAllocation(); // CHANGE
    const summary = f.getDialog().querySelector('[data-scheduler-timing-summary="HARVEST_END"]'); // CHANGE
    assert.match(summary.title, /Click to view harvest settings$/); // CHANGE
    const he = [...f.getDialog().querySelectorAll('[data-usl-lifecycle-marker]')].find(marker => marker.textContent === 'HE'); // CHANGE
    assert.equal(he.getAttribute('aria-label'), summary.title); // CHANGE
    f.getDialog().querySelector('[data-scheduler-timing-summary="HARVEST_END"]').click(); // CHANGE
    const popup = f.getDialog().querySelector('[data-scheduler-timing-popover]'); // CHANGE
    assert.equal(popup.querySelector('input[type=number]').disabled, true); // CHANGE
    assert.equal([...popup.querySelectorAll('button')].find(button => button.textContent === 'Apply').disabled, true); // CHANGE
    [...popup.querySelectorAll('button')].find(button => button.textContent === 'Cancel').click(); f.button('Cancel').click(); await pending; // CHANGE
}); // CHANGE

test('field-specific timing default writer merges only selected fields and rejects concurrent changes and lost permission', async t => { // CHANGE
    const f = createSchedulerOverlapFixture(t); // CHANGE
    const save = f.scheduler.defaultModels.saveTiming; // CHANGE
    const request = { moduleCell: f.moduleCell, plantId: 1, varietyId: null, patch: { harvest_window_days: 14 }, baseline: { harvest_window_days: 7 } }; // CHANGE
    await save(request); // CHANGE
    const write = f.state.writes.find(write => /UPDATE Plants SET/.test(write.sql)); // CHANGE
    assert.match(write.sql, /SET harvest_window_days =/); assert.doesNotMatch(write.sql, /days_transplant|default_planting_method/); // CHANGE
    f.plants[0].harvest_window_days = 20; await assert.rejects(save(request), /changed while/); // CHANGE
    f.graph.__trellisReferences.defaultAccess = () => ({ create: false, replace: false }); await assert.rejects(save(request), /permission/); // CHANGE
}); // CHANGE

test('variety timing defaults preserve unrelated overrides and never update the base plant', async t => { // CHANGE
    const f = createSchedulerOverlapFixture(t), bridge = f.api.__testWindow.dbBridge, query = bridge.query; // CHANGE
    const variety = { variety_id: 11, plant_id: 1, variety_name: 'Early', overrides_json: JSON.stringify({ harvest_window_days: 11, days_transplant: 9, spacing_cm: 35 }) }; // CHANGE
    bridge.query = async (id, sql, params) => /FROM\s+PlantVarieties\b/i.test(sql) ? { rows: [variety] } : query(id, sql, params); // CHANGE
    await f.scheduler.defaultModels.saveTiming({ moduleCell: f.moduleCell, plantId: 1, varietyId: 11, patch: { harvest_window_days: 14 }, baseline: { harvest_window_days: 11 } }); // CHANGE
    const write = f.state.writes.find(write => /UPDATE PlantVarieties\s+SET/.test(write.sql)); assert.ok(write); // CHANGE
    const overrides = write.params.map(value => { try { return JSON.parse(value); } catch (_) { return null; } }).find(value => value && typeof value === 'object'); // CHANGE
    assert.deepEqual(overrides, { harvest_window_days: 14, days_transplant: 9, spacing_cm: 35 }); // CHANGE
    assert.equal(f.state.writes.some(write => /UPDATE Plants SET/.test(write.sql)), false); // CHANGE
}); // CHANGE

test('lead validation respects holes in valid ranges without substituting a nearby value', async t => { // CHANGE
    const f = await fixture(t, true, { days_germ: 0, gdd_to_maturity: 300, establishment_temp_max_c: 25, establishment_heat_window_days: 1, establishment_heat_policy: 'block' }); // CHANGE
    const saved = f.capture(); // CHANGE
    for (const date of ['2026-10-18', '2026-10-19']) saved.formState.dailyClimate.days[date] = { min: 29, max: 31, mean: 30 }; // CHANGE
    await f.restore(saved); // CHANGE
    const input = await f.edit('TRANSPLANT', 6); // CHANGE
    await waitFor(() => !f.popup().querySelector('.usl-scheduler-timing-error').hidden); // CHANGE
    assert.equal(input.value, '6'); assert.equal(f.action('Apply').disabled, true); // CHANGE
    for (const value of [4, 7]) { input.value = String(value); f.dispatch(input, 'input'); await waitFor(() => !f.action('Apply').disabled); } // CHANGE
}); // CHANGE

test('allocation preview carries timing-default intent without writing it before planting creation', async t => { // CHANGE
    const f = await fixture(t); f.button('Cancel').click(); const { pending } = await f.openAllocation(); // CHANGE
    const dialog = f.getDialog(), lock = dialog.querySelector('[data-allocation-lifecycle-lock]'); lock.checked = false; f.dispatch(lock, 'change'); // CHANGE
    dialog.querySelector('[data-scheduler-timing-summary="HARVEST_END"]').click(); // CHANGE
    const popup = dialog.querySelector('[data-scheduler-timing-popover]'), number = popup.querySelector('input[type=number]'); // CHANGE
    number.value = '12'; f.dispatch(number, 'input'); popup.querySelector('input[type=checkbox]').checked = true; // CHANGE
    const apply = [...popup.querySelectorAll('button')].find(button => button.textContent === 'Apply'); await waitFor(() => !apply.disabled); apply.click(); // CHANGE
    await waitFor(() => /12 days/.test(dialog.querySelector('[data-scheduler-timing-summary="HARVEST_END"]').textContent)); // CHANGE
    f.button('Preview Planting').click(); const result = await pending; // CHANGE
    assert.equal(result.draft.timingDefaultEdits.harvest_window_days.value, 12); assert.equal(f.state.writes.length, 0); // CHANGE
    assert.equal(typeof result.draft.commitAllocationDefaults, 'function'); // CHANGE
}); // CHANGE

test('main Save writes opted-in timing defaults only after the planting commit and failed defaults remain retryable', async t => { // CHANGE
    const f = await fixture(t); let calls = 0, fail = true; // CHANGE
    f.graph.__trellisReferences.saveDefaults = async (_garden, action, guard = () => {}) => { // CHANGE
        calls++; assert.equal(f.crop.getAttribute('harvest_window_days'), '14'); guard(); // CHANGE
        if (fail) throw new Error('Injected timing default failure'); // CHANGE
        return { value: await action({ ...f.api.__referenceScope, defaultsSave: true }), manifestId: f.api.__referenceScope.store.current }; // CHANGE
    }; // CHANGE
    await f.edit('HARVEST_END', 14); f.popup().querySelector('input[type=checkbox]').checked = true; f.action('Apply').click(); // CHANGE
    await waitFor(() => /14 days/.test(f.summary('HARVEST_END').textContent)); assert.equal(calls, 0); // CHANGE
    assert.equal(await f.save(), true, f.dialog.querySelector('[role=alert]')?.textContent); await waitFor(() => calls === 1); // CHANGE
    await waitFor(() => /Reusable defaults failed/.test(f.dialog.textContent)); // CHANGE
    assert.equal(f.crop.getAttribute('harvest_window_days'), '14'); // CHANGE
    fail = false; const retry = f.api.__testWindow.document.querySelector('[data-trellis-default-retry] button') || f.window.document.querySelector('[data-trellis-default-retry] button'); // CHANGE
    assert.ok(retry); retry.click(); // CHANGE
    await waitFor(() => f.state.writes.some(write => /UPDATE Plants SET harvest_window_days/.test(write.sql))); assert.equal(calls, 2); // CHANGE
}); // CHANGE

test('unchecked timing defaults preserve the crop default while the saved planting retains its duration after reopening', async t => { // CHANGE
    const f = await fixture(t); // CHANGE
    await f.edit('HARVEST_END', 14); await waitFor(() => !f.action('Apply').disabled); f.action('Apply').click(); // CHANGE
    await waitFor(() => /14 days/.test(f.summary('HARVEST_END').textContent)); // CHANGE
    assert.equal(await f.save(), true, f.dialog.querySelector('[role=alert]')?.textContent); // CHANGE
    assert.equal(f.crop.getAttribute('harvest_window_days'), '14'); assert.equal(f.plants[0].harvest_window_days, 7); assert.equal(f.state.writes.length, 0); // CHANGE
    f.button('Cancel').click(); await f.open(); // CHANGE
    assert.match(f.getDialog().querySelector('[data-scheduler-timing-summary="HARVEST_END"]').textContent, /14 days/); // CHANGE
}); // CHANGE

test('harvest summary popovers preserve the task-rule shortcut while transplant editors omit it', async t => { // CHANGE
    const task = { id: 'pick', title: 'Pick harvest', startAnchorStage: 'HARVEST_START', endMode: 'fixed_days', durationDays: 0 }; // CHANGE
    const endTask = { ...task, id: 'finish', title: 'Finish harvest', startAnchorStage: 'HARVEST_END' }; // CHANGE
    const f = await fixture(t, false, {}, { task_template_json: JSON.stringify({ version: 2, rules: [task, endTask] }) }); // CHANGE
    f.summary('HARVEST_END').click(); // CHANGE
    assert.ok(f.action('Edit task rule')); f.action('Cancel').click(); // CHANGE
    [...f.dialog.querySelectorAll('[data-usl-lifecycle-marker]')].find(marker => marker.textContent === 'HS').click(); // CHANGE
    await waitFor(() => f.popup()); const shortcut = f.action('Edit task rule'); assert.ok(shortcut); shortcut.click(); // CHANGE
    await waitFor(() => f.button('Tasks').dataset.active === 'true'); assert.equal(f.popup(), null); // CHANGE
}); // CHANGE

test('automatic lead adjustment after another edit stays local and clears the pending transplant-default choice', async t => { // CHANGE
    const f = await fixture(t, true); // CHANGE
    await f.edit('TRANSPLANT', 9); f.popup().querySelector('input[type=checkbox]').checked = true; await waitFor(() => !f.action('Apply').disabled); f.action('Apply').click(); // CHANGE
    await waitFor(() => /9 days/.test(f.summary('TRANSPLANT').textContent)); assert.ok(f.capture().formState.timingDefaultEdits.days_transplant); // CHANGE
    f.plants[0].gdd_to_maturity = 153.5; // CHANGE
    const yieldInput = [...f.dialog.querySelectorAll('.usl-scheduler-row')].find(row => row.firstElementChild?.textContent === 'Minimum yield multiplier:').querySelector('input'); // CHANGE
    f.dispatch(yieldInput, 'input'); // CHANGE
    await waitFor(() => /adjusted from 9 to/.test(f.dialog.querySelector('[data-scheduler-transplant-adjustment]').textContent)); // CHANGE
    assert.equal(f.capture().formState.timingDefaultEdits.days_transplant, undefined); assert.equal(f.state.writes.length, 0); // CHANGE
}); // CHANGE

test('crop changes clear pending defaults and delayed validation cannot revive a dismissed popover', async t => { // CHANGE
    const f = await fixture(t, true); // CHANGE
    await f.edit('HARVEST_END', 14); f.popup().querySelector('input[type=checkbox]').checked = true; f.action('Apply').click(); // CHANGE
    await waitFor(() => /14 days/.test(f.summary('HARVEST_END').textContent)); // CHANGE
    await f.edit('TRANSPLANT', 8); f.action('Cancel').click(); // CHANGE
    const plant = f.dialog.querySelector('[data-trellis-schedule-control="plant"]') || [...f.dialog.querySelectorAll('select')].find(select => [...select.options].some(option => option.value === '2' && /Basil/.test(option.textContent))); // CHANGE
    assert.ok(plant); plant.value = '2'; f.dispatch(plant, 'change'); // CHANGE
    await waitFor(() => f.capture().formState.plantId === 2 && f.summary('HARVEST_END').textContent.includes('7 days')); // CHANGE
    assert.deepEqual(JSON.parse(JSON.stringify(f.capture().formState.timingDefaultEdits)), {}); assert.equal(f.popup(), null); // CHANGE
}); // CHANGE

test('cuttings expose the lead editor while purchased transplants retain their existing marker action', async t => { // CHANGE
    const cutting = await fixture(t, 'transplant.cutting'); // CHANGE
    await cutting.edit('TRANSPLANT', 3); await waitFor(() => !cutting.action('Apply').disabled); // CHANGE: cuttings do not require seed germination time.
    cutting.action('Cancel').click(); // CHANGE
    const purchased = await fixture(t, 'transplant.purchased'); // CHANGE
    assert.equal(purchased.summary('TRANSPLANT'), null); // CHANGE
    const marker = [...purchased.dialog.querySelectorAll('[data-usl-lifecycle-marker]')].find(marker => marker.textContent === 'T'); // CHANGE
    if (marker) { assert.equal(marker.hasAttribute('aria-haspopup'), false); marker.click(); } // CHANGE
    assert.equal(purchased.popup(), null); // CHANGE
}); // CHANGE

test('milestone dates retain their year across seasons and first-harvest details stay compact', async t => { // CHANGE
    const f = await fixture(t, false, { annual: 0, biennial: 1, lifespan_years: 2, gdd_to_maturity: 1500 }); // CHANGE
    const markers = [...f.dialog.querySelectorAll('[data-usl-lifecycle-marker]')]; // CHANGE
    assert.match(markers.find(marker => marker.textContent === 'S').getAttribute('aria-label'), /^Sow · Oct 17, 2026\nClick to focus date field$/); // CHANGE
    const hs = markers.find(marker => marker.textContent === 'HS'); // CHANGE
    assert.match(hs.getAttribute('aria-label'), /^First harvest · Jan 22, 2027\n97 days from sowing\nClick for first-harvest details$/); // CHANGE
    assert.match(f.summary('HARVEST_END').title, /^Harvest end · Jan 29, 2027\nConfigured window: 7 days/); // CHANGE
    hs.click(); // CHANGE
    assert.equal(f.popup().querySelector('.usl-scheduler-timing-details').textContent, 'Jan 22, 2027\n97 days from sowing'); // CHANGE
    f.action('Close').click(); // CHANGE
}); // CHANGE

test('unavailable forecast dates and durations are explicit in summary tooltips', async t => { // CHANGE
    const f = await fixture(t, false, { gdd_to_maturity: null, days_maturity: null }); // CHANGE
    assert.equal(f.summary('HARVEST_START').title, 'First harvest · Unavailable\nDays from sowing: Unavailable'); // CHANGE
    assert.equal(f.summary('HARVEST_END').title, 'Harvest end · Unavailable\nConfigured window: 7 days\nClick to edit harvest window'); // CHANGE
    f.summary('HARVEST_END').click(); // CHANGE
    assert.equal(f.popup().querySelector('.usl-scheduler-timing-details'), null); // CHANGE
    assert.equal(f.popup().querySelector('input[type=number]').value, '7'); f.action('Cancel').click(); // CHANGE
}); // CHANGE

test('purchased and outdoor transplant tooltips advertise only their available task action', async t => { // CHANGE
    const task = { id: 'move', title: 'Move plant', startAnchorStage: 'TRANSPLANT', endMode: 'fixed_days', durationDays: 0 }; // CHANGE
    for (const method of ['transplant.purchased', 'transplant.outdoor']) for (const withTask of [false, true]) { // CHANGE
        const f = await fixture(t, method, {}, { task_template_json: JSON.stringify({ version: 2, rules: withTask ? [task] : [] }) }); // CHANGE
        const marker = [...f.dialog.querySelectorAll('[data-usl-lifecycle-marker]')].find(marker => marker.textContent === 'T'); // CHANGE
        assert.ok(marker); assert.equal(f.summary('TRANSPLANT'), null); // CHANGE
        const text = marker.getAttribute('aria-label'); // CHANGE
        assert.match(text, /^Transplant · \w+ \d+, 2026/); assert.doesNotMatch(text, /lead|settings/); // CHANGE
        assert.equal(text.includes('Click to edit task rule'), withTask); // CHANGE
        marker.click(); assert.equal(f.popup(), null); // CHANGE
        if (withTask) await waitFor(() => f.button('Tasks').dataset.active === 'true'); // CHANGE
        else assert.doesNotMatch(text, /Click/); // CHANGE
    } // CHANGE
}); // CHANGE
