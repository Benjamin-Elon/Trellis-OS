const assert = require('node:assert/strict'); // CHANGE
const test = require('node:test'); // CHANGE
const { createSchedulerOverlapFixture, waitFor } = require('./helpers/scheduler-overlap-fixture.cjs'); // CHANGE

/** Exercise keydown without simulating the browser's default caret movement in JSDOM. */ // CHANGE
function pressTimingKey(input, key, options = {}) {
    const event = new input.ownerDocument.defaultView.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options });
    input.dispatchEvent(event); return event.defaultPrevented; // CHANGE
} // CHANGE

test('segmented sow date previews one-day edges and selected-part steps without committing or losing focus', async t => { // CHANGE
    const f = await fixture(t), original = f.capture().formState.startISO; // CHANGE
    f.marker('SOW').click(); // CHANGE
    const popup = f.popup(), [month, day, year] = popup.querySelectorAll('[data-date-part]'); // CHANGE
    const calendar = popup.querySelector('input[type=date]'); // CHANGE
    assert.equal(pressTimingKey(month, 'ArrowRight'), true); // CHANGE
    assert.equal(day.ownerDocument.activeElement, day); // CHANGE
    assert.ok(day.parentElement.querySelector('[aria-label="Increase day"]')); // CHANGE
    assert.equal(year.textContent, '2026');
    assert.equal(year.tabIndex, -1);
    assert.equal(popup.querySelectorAll('input[data-date-part]').length, 2);
    assert.match(popup.querySelector('.usl-timing-segments').getAttribute('aria-label'), /2026.*Season start year/);
    pressTimingKey(day, 'ArrowRight');
    await waitFor(() => /Oct 18, 2026/.test(f.marker('SOW').getAttribute('aria-label'))); // CHANGE
    assert.equal(f.popup(), popup); assert.equal(day.ownerDocument.activeElement, day);
    assert.equal(f.capture().formState.startISO, original); // CHANGE
    month.focus(); pressTimingKey(month, 'ArrowLeft'); // CHANGE
    await waitFor(() => !f.action('Apply').disabled); // CHANGE
    assert.equal(calendar.value, original); // CHANGE
    calendar.value = '2026-01-31'; f.dispatch(calendar, 'input'); // CHANGE
    month.focus(); popup.querySelector('[aria-label="Increase month"]').click(); // CHANGE
    assert.equal(calendar.value, '2026-02-28'); // CHANGE
    day.focus(); pressTimingKey(day, 'ArrowUp'); assert.equal(calendar.value, '2026-03-01'); // CHANGE
    f.action('←').click(); assert.equal(calendar.value, '2026-02-28'); // CHANGE
    f.action('Restore').click(); assert.equal(calendar.value, original); // CHANGE
    f.action('→').click(); await waitFor(() => !f.action('Apply').disabled); // CHANGE
    f.action('Apply').click(); await waitFor(() => !f.popup() && f.api.__testWindow.document.activeElement === f.marker('SOW') && f.capture().formState.startISO === '2026-10-18'); // CHANGE
    f.marker('SOW').click(); f.action('Restore').click(); // CHANGE
    await waitFor(() => /Oct 17, 2026/.test(f.marker('SOW').getAttribute('aria-label'))); // CHANGE
    f.action('Cancel').click(); assert.match(f.marker('SOW').getAttribute('aria-label'), /Oct 18, 2026/); // CHANGE
    assert.equal(f.state.writes.length, 0); // CHANGE
}); // CHANGE

test('calendar, day arrows and active steppers stay within the selected season', async t => {
    const f = await fixture(t);
    f.marker('SOW').click();
    const popup = f.popup(), calendar = popup.querySelector('input[type=date]');
    const [month, day] = popup.querySelectorAll('input[data-date-part]');
    const button = label => popup.querySelector('[aria-label="' + label + '"]');
    assert.equal(calendar.min, '2026-01-01');
    assert.equal(calendar.max, '2026-12-31');
    for (const [iso, arrow, direction, key] of [
        [calendar.min, 'Previous day', 'Decrease', 'ArrowDown'],
        [calendar.max, 'Next day', 'Increase', 'ArrowUp']
    ]) {
        calendar.value = iso; f.dispatch(calendar, 'input');
        assert.equal(button(arrow).disabled, true);
        month.focus();
        assert.equal(button(direction + ' month').disabled, true);
        pressTimingKey(month, key);
        assert.equal(calendar.value, iso);
        day.focus();
        assert.equal(button(direction + ' day').disabled, true);
        pressTimingKey(day, key);
        pressTimingKey(iso === calendar.min ? month : day, iso === calendar.min ? 'ArrowLeft' : 'ArrowRight');
        assert.equal(calendar.value, iso);
        day.value = '15'; f.dispatch(day, 'input');
        assert.equal(button(arrow).disabled, false);
        assert.equal(button(direction + ' day').disabled, false);
        assert.equal(day.ownerDocument.activeElement, day);
        assert.equal(calendar.value, iso.slice(0, 8) + '15');
    }
    f.action('Cancel').click();
});

test('harvest window starts at a caret edge, reverses immediately and previews only the latest value', async t => {
    const f = await fixture(t), original = f.marker('HARVEST_END').getAttribute('aria-label'); // CHANGE
    let input = await f.edit('HARVEST_END', 10);
    input.setSelectionRange(1, 1); assert.equal(pressTimingKey(input, 'ArrowRight'), false); // CHANGE
    input.setSelectionRange(2, 2); pressTimingKey(input, 'ArrowRight'); pressTimingKey(input, 'ArrowRight'); // CHANGE
    await waitFor(() => /12 days/.test(f.marker('HARVEST_END').getAttribute('aria-label'))); // CHANGE
    assert.equal(f.capture().formState.harvestWindowDays, 7); // CHANGE
    assert.equal(input.ownerDocument.activeElement, input); // CHANGE
    assert.ok(pressTimingKey(input, 'ArrowLeft'));
    for (const direction of ['Right', 'Left', 'Right', 'Left']) assert.ok(pressTimingKey(input, 'Arrow' + direction));
    await waitFor(() => !f.action('Apply').disabled); // CHANGE
    assert.equal(input.value, '11'); assert.equal(input.selectionStart, 0); // CHANGE
    input.value = '1.5'; f.dispatch(input, 'input'); // CHANGE
    await waitFor(() => !f.popup().querySelector('.usl-scheduler-timing-error').hidden); // CHANGE
    assert.match(f.marker('HARVEST_END').getAttribute('aria-label'), /11 days/); // CHANGE
    f.action('Cancel').click(); assert.equal(f.marker('HARVEST_END').getAttribute('aria-label'), original); // CHANGE
    input = await f.edit('HARVEST_END', 0); await waitFor(() => !f.action('Apply').disabled);
    assert.equal(f.action('←').disabled, true); // CHANGE
    input.setSelectionRange(1, 1);
    assert.equal(pressTimingKey(input, 'ArrowLeft'), false, 'reopening starts in digit navigation');
    pressTimingKey(input, 'ArrowRight');
    pressTimingKey(input, 'ArrowLeft');
    assert.equal(input.value, '0');
    pressTimingKey(input, 'ArrowLeft', { repeat: true });
    assert.equal(input.value, '0');
    pressTimingKey(input, 'ArrowRight');
    assert.equal(input.value, '1');
    pressTimingKey(input, 'ArrowLeft');
    await waitFor(() => !f.action('Apply').disabled);
    f.action('Apply').click(); await waitFor(() => !f.popup() && f.api.__testWindow.document.activeElement === f.marker('HARVEST_END') && f.capture().formState.harvestWindowDays === 0); // CHANGE
    f.marker('HARVEST_END').click(); f.action('Restore').click(); // CHANGE
    await waitFor(() => !f.action('Apply').disabled); assert.equal(f.popup().querySelector('[data-timing-days]').value, '7'); // CHANGE
    f.action('Apply').click(); await waitFor(() => !f.popup() && f.api.__testWindow.document.activeElement === f.marker('HARVEST_END') && f.capture().formState.harvestWindowDays === 7); // CHANGE
}); // CHANGE

test('harvest arrows yield to editing, selection, focus changes and Restore', async t => {
    const f = await fixture(t);
    const input = await f.edit('HARVEST_END', 14);
    for (const reset of [
        () => input.click(),
        () => { input.value = '16'; f.dispatch(input, 'input'); },
        () => pressTimingKey(input, 'Home'),
        () => pressTimingKey(input, 'End'),
        () => { input.select(); assert.equal(pressTimingKey(input, 'ArrowLeft'), false); },
        () => { f.action('Cancel').focus(); input.focus(); },
        () => f.action('Restore').click()
    ]) {
        f.action('→').click();
        assert.equal(input.ownerDocument.activeElement, input);
        reset();
        input.setSelectionRange(input.value.length, input.value.length);
        assert.equal(pressTimingKey(input, 'ArrowLeft'), false, String(reset));
    }
    f.action('←').click();
    assert.equal(pressTimingKey(input, 'ArrowRight', { shiftKey: true }), false);
    assert.equal(pressTimingKey(input, 'ArrowLeft', { ctrlKey: true }), false);
    assert.equal(input.value, '6');
    f.action('Cancel').click();
});

test('harvest task offset validates anchor order, keeps the prediction fixed and stages only the matched rule', async t => { // CHANGE
    const rule = { id: 'pick', title: 'Pick harvest', startAnchorStage: 'HARVEST_START', endMode: 'anchor_range', endAnchorStage: 'HARVEST_END' }; // CHANGE
    const f = await fixture(t, false, {}, { task_template_json: JSON.stringify({ version: 2, rules: [rule] }) }); // CHANGE
    const prediction = f.marker('HARVEST_START').getAttribute('aria-label'), before = f.capture(); // CHANGE
    const input = await f.edit('HARVEST_START', 8); // CHANGE
    await waitFor(() => !f.popup().querySelector('.usl-scheduler-timing-error').hidden); // CHANGE
    assert.equal(f.action('Apply').disabled, true); assert.match(f.popup().textContent, /Start must/); // CHANGE
    f.action('Restore').click(); f.action('←').click(); // CHANGE
    await waitFor(() => !f.action('Apply').disabled); // CHANGE
    assert.equal(input.value, '-1'); assert.match(f.popup().textContent, /1 day before predicted first harvest/); // CHANGE
    assert.ok(pressTimingKey(input, 'ArrowRight'));
    assert.equal(input.value, '0');
    assert.ok(pressTimingKey(input, 'ArrowRight', { repeat: true }));
    assert.equal(input.value, '+1');
    await waitFor(() => /1 day after predicted first harvest/.test(f.popup().textContent));
    assert.ok(pressTimingKey(input, 'ArrowLeft'));
    assert.equal(input.value, '0');
    assert.ok(pressTimingKey(input, 'ArrowLeft', { repeat: true }));
    await waitFor(() => !f.action('Apply').disabled);
    assert.equal(input.value, '-1');
    assert.equal(f.capture().taskRules[0].startOffsetDays, before.taskRules[0].startOffsetDays); // CHANGE
    f.action('Edit task rule').click(); assert.ok(f.action('Keep editing')); f.action('Keep editing').click(); // CHANGE
    f.action('Apply').click(); await waitFor(() => !f.popup() && f.api.__testWindow.document.activeElement === f.marker('HARVEST_START') && f.capture().taskRules[0].startOffsetDirection === 'before'); // CHANGE
    assert.equal(f.capture().taskRules[0].startOffsetDays, 1); // CHANGE
    assert.equal(f.marker('HARVEST_START').getAttribute('aria-label'), prediction); // CHANGE
    assert.equal(f.capture().formState.harvestWindowDays, before.formState.harvestWindowDays); // CHANGE
    f.marker('HARVEST_START').click(); f.action('Restore').click(); // CHANGE
    await waitFor(() => !f.action('Apply').disabled); assert.match(f.popup().textContent, /On predicted first harvest/); // CHANGE
    f.action('Cancel').click(); assert.equal(f.capture().taskRules[0].startOffsetDays, 1); // CHANGE
    assert.equal(f.state.writes.length, 0); // CHANGE
}); // CHANGE

test('clean timeline circles toggle repeatedly and switch without changing the scheduler draft', async t => { // CHANGE
    const f = await fixture(t, true), before = JSON.stringify(f.capture()), graph = f.snapshot(); // CHANGE
    for (const stage of ['SOW', 'TRANSPLANT', 'HARVEST_START', 'HARVEST_END']) { // CHANGE
        const marker = f.marker(stage); // CHANGE
        marker.click(); assert.equal(f.popup().dataset.schedulerTimingPopover, stage); assert.equal(marker.getAttribute('aria-expanded'), 'true'); // CHANGE
        marker.click(); assert.equal(f.popup(), null); assert.equal(marker.getAttribute('aria-expanded'), 'false'); assert.equal(f.api.__testWindow.document.activeElement, marker); // CHANGE
        marker.click(); assert.equal(f.popup().dataset.schedulerTimingPopover, stage); // CHANGE
        const next = f.marker(stage === 'HARVEST_END' ? 'SOW' : 'HARVEST_END'); f.dispatch(next, 'pointerdown'); next.click(); // CHANGE
        assert.equal(f.dialog.querySelectorAll('[data-scheduler-timing-popover]').length, 1); assert.equal(marker.getAttribute('aria-expanded'), 'false'); // CHANGE
        f.action('Close')?.click(); if (f.popup()) f.action('Cancel').click(); // CHANGE
    } // CHANGE
    assert.equal(JSON.stringify(f.capture()), before); assert.equal(f.snapshot(), graph); assert.equal(f.state.writes.length, 0); // CHANGE
}); // CHANGE

for (const switching of [false, true]) for (const decision of ['Apply', 'Discard', 'Keep editing']) { // CHANGE
    test(`dirty circle ${switching ? 'switching' : 'hiding'} supports ${decision} without losing the requested destination`, async t => { // CHANGE
        const f = await fixture(t), graph = f.snapshot(); await f.edit('HARVEST_END', 14); // CHANGE
        const popup = f.popup(), input = popup.querySelector('[data-timing-days]'), target = f.marker(switching ? 'SOW' : 'HARVEST_END'); // CHANGE
        f.dispatch(target, 'pointerdown'); target.focus(); target.click(); // CHANGE: production pointerdown precedes focus and click.
        const prompt = popup.querySelector('[data-scheduler-timing-navigation]'); assert.ok(prompt); // CHANGE
        assert.equal(popup.querySelector('.usl-scheduler-timing-actions').hidden, true); assert.equal(f.capture().formState.harvestWindowDays, 7); // CHANGE
        f.marker('HARVEST_START').click(); target.click(); assert.equal(popup.querySelectorAll('[data-scheduler-timing-navigation]').length, 1); // CHANGE
        await waitFor(() => ![...prompt.querySelectorAll('button')].find(button => button.textContent === 'Apply').disabled); // CHANGE
        [...prompt.querySelectorAll('button')].find(button => button.textContent === decision).click(); // CHANGE
        if (decision === 'Keep editing') { // CHANGE
            assert.equal(f.popup(), popup); assert.equal(input.value, '14'); assert.equal(f.api.__testWindow.document.activeElement, input); // CHANGE
            assert.equal(popup.querySelector('[data-scheduler-timing-navigation]'), null); assert.equal(popup.querySelector('.usl-scheduler-timing-actions').hidden, false); // CHANGE
        } else { // CHANGE
            await waitFor(() => switching ? f.popup()?.dataset.schedulerTimingPopover === 'SOW' : !f.popup() && f.api.__testWindow.document.activeElement === f.marker('HARVEST_END')); // CHANGE
            assert.equal(f.capture().formState.harvestWindowDays, decision === 'Apply' ? 14 : 7); // CHANGE
            assert.equal(f.marker('HARVEST_END').getAttribute('aria-expanded'), 'false'); // CHANGE
            assert.equal(f.api.__testWindow.document.activeElement, switching ? f.popup().querySelector('input') : f.marker('HARVEST_END')); // CHANGE
            if (switching) f.action('Cancel').click(); // CHANGE
            f.marker('HARVEST_END').click(); assert.equal(f.popup().querySelector('[data-timing-days]').value, decision === 'Apply' ? '14' : '7'); // CHANGE
        } // CHANGE
        assert.equal(f.snapshot(), graph); assert.equal(f.state.writes.length, 0); // CHANGE
    }); // CHANGE
} // CHANGE

test('timing confirmation follows validation and Escape keeps invalid input available for correction', async t => { // CHANGE
    const f = await fixture(t); await f.edit('HARVEST_END', ''); f.marker('HARVEST_END').click(); // CHANGE
    const popup = f.popup(), view = f.api.__testWindow.document.defaultView; assert.equal(f.action('Apply').disabled, true); // CHANGE
    assert.match(popup.textContent, /Enter zero or a positive whole number/); // CHANGE
    popup.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); // CHANGE
    assert.equal(f.popup(), popup); assert.equal(popup.querySelector('[data-scheduler-timing-navigation]'), null); assert.equal(popup.querySelector('[data-timing-days]').value, ''); // CHANGE
    f.marker('SOW').click(); const input = popup.querySelector('[data-timing-days]'); input.value = '0'; f.dispatch(input, 'input'); // CHANGE
    await waitFor(() => !f.action('Apply').disabled); f.action('Apply').click(); // CHANGE
    await waitFor(() => f.popup()?.dataset.schedulerTimingPopover === 'SOW'); assert.equal(f.capture().formState.harvestWindowDays, 0); // CHANGE
}); // CHANGE

test('reverted values are clean while default-only and inheritance-only changes require confirmation', async t => { // CHANGE
    const f = await fixture(t); await f.edit('HARVEST_END', 14); // CHANGE
    const input = f.popup().querySelector('[data-timing-days]'); input.value = '7'; f.dispatch(input, 'input'); f.marker('HARVEST_END').click(); assert.equal(f.popup(), null); // CHANGE
    f.marker('HARVEST_END').click(); const checkbox = f.popup().querySelector('input[type=checkbox]'); assert.equal(checkbox.disabled, false); // CHANGE
    checkbox.click(); f.marker('HARVEST_END').click(); assert.ok(f.popup().querySelector('[data-scheduler-timing-navigation]')); // CHANGE
    f.action('Discard').click(); assert.equal(f.capture().formState.timingDefaultEdits.harvest_window_days, undefined); // CHANGE
    const nursery = await fixture(t, true); nursery.marker('TRANSPLANT').click(); // CHANGE
    const lead = nursery.popup().querySelector('input[type=number]'); nursery.dispatch(lead, 'input'); nursery.marker('TRANSPLANT').click(); // CHANGE
    assert.ok(nursery.popup().querySelector('[data-scheduler-timing-navigation]')); assert.equal(lead.value, '7'); // CHANGE
    nursery.action('Discard').click(); assert.equal(nursery.capture().formState.transplantDaysOverrideEnabled, false); // CHANGE
}); // CHANGE

for (const dismissal of ['outside', 'Escape', 'Close', 'tab change', 'dialog close']) { // CHANGE
    test(`timing confirmation is disposed by ${dismissal} and detached buttons cannot reopen controls`, async t => { // CHANGE
        const f = await fixture(t); await f.edit('HARVEST_END', 14); await waitFor(() => !f.action('Apply').disabled); f.marker('SOW').click(); // CHANGE
        const popup = f.popup(), discard = f.action('Discard'), view = f.api.__testWindow.document.defaultView; // CHANGE
        if (dismissal === 'outside') f.dispatch(f.dialog, 'pointerdown'); // CHANGE
        else if (dismissal === 'Escape') { f.action('Keep editing').click(); popup.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); } // CHANGE
        else if (dismissal === 'Close') popup.querySelector('[aria-label="Close timing editor"]').click(); // CHANGE
        else if (dismissal === 'tab change') f.button('Tasks').click(); // CHANGE
        else f.ui.hideDialog(); // CHANGE
        discard.click(); await new Promise(resolve => view.setTimeout(resolve, 0)); // CHANGE
        assert.equal(f.popup(), null); assert.equal(f.capture().formState.harvestWindowDays, 7); assert.equal(f.state.writes.length, 0); // CHANGE
    }); // CHANGE
} // CHANGE

test('task-dot pointer clicks switch through confirmation rather than outside dismissal', async t => { // CHANGE
    const rules = [{ id: 'pick', title: 'Pick harvest', startAnchorStage: 'HARVEST_START', endMode: 'fixed_days', durationDays: 0 }]; // CHANGE
    const f = await fixture(t, false, {}, { task_template_json: JSON.stringify({ version: 2, rules }) }); await f.edit('HARVEST_END', 14); // CHANGE
    const dot = f.marker('HARVEST_START').querySelector('span'); assert.ok(dot); f.dispatch(dot, 'pointerdown'); dot.click(); // CHANGE
    assert.ok(f.popup().querySelector('[data-scheduler-timing-navigation]')); f.action('Discard').click(); // CHANGE
    assert.equal(f.popup().dataset.schedulerTimingPopover, 'HARVEST_START'); assert.equal(f.capture().formState.harvestWindowDays, 7); // CHANGE
}); // CHANGE

for (const transplant of [false, true]) { // CHANGE
    test(`applying ${transplant ? 'transplant timing' : 'sow date'} from confirmation opens the newly rendered destination circle`, async t => { // CHANGE
        const f = await fixture(t, transplant); f.marker('PRIMARY_DATE').click(); // CHANGE
        const date = f.popup().querySelector('input[type=date]'); date.value = transplant ? '2026-10-26' : '2026-10-20'; f.dispatch(date, 'input'); // CHANGE
        if (transplant) { const lead = f.popup().querySelector('input[type=number]'); lead.value = '9'; f.dispatch(lead, 'input'); } // CHANGE
        f.marker('HARVEST_END').click(); await waitFor(() => !f.action('Apply').disabled); f.action('Apply').click(); // CHANGE
        await waitFor(() => f.popup()?.dataset.schedulerTimingPopover === 'HARVEST_END'); // CHANGE
        assert.equal(f.capture().formState.startISO, transplant ? '2026-10-17' : '2026-10-20'); // CHANGE
        assert.equal(f.marker('HARVEST_END').getAttribute('aria-expanded'), 'true'); assert.equal(f.state.writes.length, 0); // CHANGE
    }); // CHANGE
} // CHANGE

test('pending date validation disables confirmation Apply and cannot revive disposed controls', async t => { // CHANGE
    const f = await fixture(t); f.marker('SOW').click(); await waitFor(() => !f.action('Apply').disabled); // CHANGE
    const load = f.api.PlantModel.loadById; let release, started = false; const gate = new Promise(resolve => { release = resolve; }); t.after(() => release()); // CHANGE
    f.api.PlantModel.loadById = async function (...args) { if (!started) { started = true; await gate; } return load.apply(this, args); }; // CHANGE
    const date = f.popup().querySelector('input[type=date]'); date.value = '2026-10-20'; f.dispatch(date, 'input'); // CHANGE
    await waitFor(() => started); f.marker('HARVEST_END').click(); const popup = f.popup(); assert.equal(f.action('Apply').disabled, true); // CHANGE
    f.action('Discard').click(); assert.equal(f.popup().dataset.schedulerTimingPopover, 'HARVEST_END'); release(); // CHANGE
    await new Promise(resolve => setTimeout(resolve, 20)); assert.equal(popup.isConnected, false); // CHANGE
    assert.equal(f.popup().dataset.schedulerTimingPopover, 'HARVEST_END'); assert.equal(f.capture().formState.startISO, '2026-10-17'); // CHANGE
}); // CHANGE

for (const interruption of ['none', 'tab change', 'crop change', 'dialog close']) { // CHANGE
    test(`Apply ignores duplicate circle clicks and ${interruption === 'none' ? 'completes the original destination' : 'cancels navigation on ' + interruption}`, async t => { // CHANGE
        const f = await fixture(t); await f.edit('HARVEST_END', 14); await waitFor(() => !f.action('Apply').disabled); f.marker('SOW').click(); // CHANGE
        const load = f.api.PlantModel.loadById; let release, started = false; const gate = new Promise(resolve => { release = resolve; }); t.after(() => release()); // CHANGE
        f.api.PlantModel.loadById = async function (...args) { if (!started) { started = true; await gate; } return load.apply(this, args); }; // CHANGE
        let active = 0, finish; const settled = new Promise(resolve => { finish = resolve; }); // CHANGE
        f.api.__testWindow.TrellisLoading = { async yieldForProgress() {}, begin() { active++; return { ready: Promise.resolve(), async finish() { if (--active === 0) finish(); } }; } }; // CHANGE: await the existing operation scopes rather than an arbitrary recalculation delay.
        f.action('Apply').click(); await waitFor(() => started); f.marker('HARVEST_START').click(); // CHANGE
        if (interruption === 'tab change') f.button('Tasks').click(); else if (interruption === 'dialog close') f.ui.hideDialog(); // CHANGE
        else if (interruption === 'crop change') { const plant = [...f.dialog.querySelectorAll('select')].find(select => [...select.options].some(option => option.value === '2' && /Basil/.test(option.textContent))); plant.value = '2'; f.dispatch(plant, 'change'); } // CHANGE
        release(); await settled; // CHANGE
        if (interruption === 'none') await waitFor(() => f.popup()?.dataset.schedulerTimingPopover === 'SOW'); // CHANGE
        else assert.equal(f.popup(), null); // CHANGE
        assert.equal(f.state.writes.length, 0); // CHANGE
    }); // CHANGE
} // CHANGE

test('task reveal scrolls only the scheduler body by the nearest amount and prioritizes oversized editors', t => { // CHANGE
    const f = createSchedulerOverlapFixture(t), doc = f.api.__testWindow.document; // CHANGE
    const body = doc.createElement('div'), row = doc.createElement('div'), editor = doc.createElement('div'), field = doc.createElement('input'); // CHANGE
    editor.appendChild(field); body.append(row, editor); doc.body.appendChild(body); // CHANGE
    Object.defineProperties(body, { clientHeight: { value: 200 }, scrollHeight: { value: 2000 }, clientTop: { value: 0 } }); // CHANGE
    body.getBoundingClientRect = () => ({ top: 100, bottom: 300 }); // CHANGE
    const focus = field.focus.bind(field); let focusOptions; field.focus = options => { focusOptions = options; focus(options); }; // CHANGE
    for (const scenario of [ // CHANGE
        { row: 350, editor: 400, field: 470, expected: 278 }, // CHANGE: reveal an offscreen task below with the smallest downward movement.
        { row: 40, editor: 100, field: 160, expected: 32 }, // CHANGE: reveal an offscreen task above.
        { row: 150, editor: 200, field: 260, expected: 100 }, // CHANGE: already-visible content must not jump.
        { row: 200, editor: 600, field: 660, expected: 468 }, // CHANGE: a tall task card yields priority to the editor heading and first field.
        { row: 200, editor: 400, field: 1000, expected: 392 }, // CHANGE: if even the editor start is oversized, align its heading.
        { row: -400, editor: -350, field: -300, expected: 0 }, // CHANGE: clamp at the beginning of the scroll range.
        { row: 2500, editor: 2600, field: 2700, expected: 1800 } // CHANGE: clamp at the end of the scroll range.
    ]) { // CHANGE
        body.scrollTop = 100; row.getBoundingClientRect = () => ({ top: scenario.row }); // CHANGE
        editor.getBoundingClientRect = () => ({ top: scenario.editor }); field.getBoundingClientRect = () => ({ bottom: scenario.field }); // CHANGE
        f.api.revealSchedulerTaskEditor(body, editor, row); // CHANGE
        assert.equal(body.scrollTop, scenario.expected); assert.equal(doc.activeElement, field); assert.equal(focusOptions.preventScroll, true); assert.equal(doc.documentElement.scrollTop, 0); // CHANGE
    } // CHANGE
}); // CHANGE

/** Drive the production paint boundary so task reveal tests can control deferred layout. */ // CHANGE
function controlTaskPaint(f, yieldForProgress) { // CHANGE
    f.api.__testWindow.TrellisLoading = { yieldForProgress, begin: () => ({ ready: Promise.resolve(), finish: async () => {} }) }; // CHANGE
} // CHANGE

for (const entry of ['timeline', 'task card']) { // CHANGE
    test(`${entry} selection reveals the permanent editor after rendering and focuses its first field`, async t => { // CHANGE
        const target = { id: 'pick', title: 'Pick harvest', startAnchorStage: 'HARVEST_START', endMode: 'fixed_days', durationDays: 0 }; // CHANGE
        const earlier = { ...target, id: 'sow', title: 'Sow first', startAnchorStage: 'SOW' }; // CHANGE
        const f = await fixture(t, false, {}, { task_template_json: JSON.stringify({ version: 2, rules: [earlier, target] }) }), before = f.snapshot(); // CHANGE
        f.button('Tasks').click(); await waitFor(() => f.dialog.querySelector('[data-scheduler-task-rule-index="1"]')); // CHANGE
        const retainedRow = f.dialog.querySelector('[data-scheduler-task-rule-index="1"]'); retainedRow.parentElement.insertBefore(retainedRow, retainedRow.parentElement.firstElementChild); // CHANGE: display order can differ from the rule's original index.
        if (entry === 'timeline') f.button('Schedule').click(); // CHANGE
        const body = f.dialog.querySelector('.usl-scheduler-body'), view = f.api.__testWindow.document.defaultView; // CHANGE
        Object.defineProperties(body, { clientHeight: { value: 200 }, scrollHeight: { value: 3000 }, clientTop: { value: 0 } }); // CHANGE
        body.getBoundingClientRect = () => ({ top: 100, bottom: 300 }); body.scrollTop = 100; // CHANGE
        controlTaskPaint(f, () => new Promise(resolve => view.setTimeout(() => { // CHANGE
            const row = f.dialog.querySelector('[data-scheduler-task-rule-index="1"]'), editor = f.dialog.querySelector('.usl-task-editor'), field = editor?.querySelector('input'); // CHANGE
            if (field?.value === target.title) { row.getBoundingClientRect = () => ({ top: 350 }); editor.getBoundingClientRect = () => ({ top: 400 }); field.getBoundingClientRect = () => ({ bottom: 470 }); } // CHANGE
            resolve(); // CHANGE
        }, 0))); // CHANGE
        if (entry === 'timeline') { f.marker('HARVEST_START').click(); await waitFor(() => f.popup()); f.action('Edit task rule').click(); } // CHANGE
        else retainedRow.querySelector('button').click(); // CHANGE
        await waitFor(() => body.scrollTop === 278); // CHANGE
        const row = f.dialog.querySelector('[data-scheduler-task-rule-index="1"]'), editor = f.dialog.querySelector('.usl-task-editor'); // CHANGE
        assert.equal(editor.firstElementChild.textContent, 'Edit task'); assert.equal(f.api.__testWindow.document.activeElement, editor.querySelector('input')); // CHANGE
        assert.equal(editor.querySelector('input').value, target.title); assert.equal(row.querySelector('button').getAttribute('aria-pressed'), 'true'); assert.equal(row.dataset.schedulerTaskRuleIndex, '1'); // CHANGE: selection follows rule identity independently of display position.
        assert.equal(f.snapshot(), before); assert.equal(f.state.writes.length, 0); // CHANGE
        const retainedField = editor.querySelector('input'); f.button('Schedule').click(); await waitFor(() => f.marker('HARVEST_START')); // CHANGE
        f.marker('HARVEST_START').click(); await waitFor(() => f.popup()); f.action('Edit task rule').click(); // CHANGE
        await waitFor(() => f.api.__testWindow.document.activeElement === retainedField); assert.equal(f.dialog.querySelector('.usl-task-editor input'), retainedField); // CHANGE: revisiting a selected task focuses the retained editor without rebuilding it.
    }); // CHANGE
} // CHANGE

for (const interruption of ['tab change', 'new editor', 'dialog close']) { // CHANGE
    test(`a pending task reveal is cancelled by ${interruption}`, async t => { // CHANGE
        const rules = ['First task', 'Second task'].map((title, index) => ({ id: String(index), title, startAnchorStage: 'HARVEST_START', endMode: 'fixed_days', durationDays: 0 })); // CHANGE
        const f = await fixture(t, false, {}, { task_template_json: JSON.stringify({ version: 2, rules }) }); // CHANGE
        f.button('Tasks').click(); await waitFor(() => f.dialog.querySelector('[data-scheduler-task-rule-index="0"]')); // CHANGE
        const view = f.api.__testWindow.document.defaultView, frames = [], body = f.dialog.querySelector('.usl-scheduler-body'); // CHANGE
        controlTaskPaint(f, () => new Promise(resolve => frames.push(resolve))); body.scrollTop = 42; // CHANGE
        const row = index => f.dialog.querySelector(`[data-scheduler-task-rule-index="${index}"]`); // CHANGE
        const edit = index => row(index).querySelector('button').click(); // CHANGE
        edit(0); await waitFor(() => frames.length > 0); const oldField = f.dialog.querySelector('.usl-task-editor input'); // CHANGE
        if (interruption === 'tab change') f.button('Schedule').click(); // CHANGE
        else if (interruption === 'new editor') { edit(1); await waitFor(() => frames.length === 2); } // CHANGE
        else f.ui.hideDialog(); // CHANGE
        frames.shift()(0); await new Promise(resolve => view.setTimeout(resolve, 0)); // CHANGE
        assert.notEqual(f.api.__testWindow.document.activeElement, oldField); assert.equal(body.scrollTop, 42); // CHANGE
        if (interruption === 'new editor') { frames.shift()(0); await waitFor(() => f.api.__testWindow.document.activeElement?.value === 'Second task'); } // CHANGE
    }); // CHANGE
} // CHANGE

for (const transplant of [false, true]) { // CHANGE
    test(`HS emphasizes the persistent sowing interval for ${transplant ? 'nursery transplants' : 'direct sowing'} with shared hover and focus ownership`, async t => { // CHANGE
        const f = await fixture(t, transplant), interval = f.dialog.querySelector('[data-usl-first-harvest-interval]'); // CHANGE
        const hs = f.marker('HARVEST_START'), sow = f.marker('SOW'), he = f.marker('HARVEST_END'); // CHANGE
        assert.ok(interval); assert.equal(interval.hidden, false); assert.equal(interval.dataset.active, 'false'); assert.equal(interval.getAttribute('aria-hidden'), 'true'); // CHANGE
        assert.equal(f.summary('PRIMARY_DATE'), null); assert.equal(f.summary('HARVEST_START'), null); assert.equal(f.summary('HARVEST_END'), null); // CHANGE
        const days = Math.round((Date.parse(f.capture().formState.firstHarvestISO) - Date.parse(f.capture().formState.startISO)) / 86400000); // CHANGE
        assert.equal(interval.querySelector('.usl-scheduler-first-harvest-label').textContent, `${days} days from sowing`); // CHANGE
        const fill = interval.querySelector('.usl-scheduler-first-harvest-fill'); // CHANGE
        assert.equal(parseFloat(fill.style.left), Number(sow.dataset.timelinePercent)); // CHANGE
        assert.ok(Math.abs(parseFloat(fill.style.width) - (Number(hs.dataset.timelinePercent) - Number(sow.dataset.timelinePercent))) < 1e-8); // CHANGE
        const before = f.snapshot(); f.dispatch(hs, 'mouseenter'); assert.equal(interval.dataset.active, 'true'); // CHANGE
        f.dispatch(hs, 'focus'); f.dispatch(hs, 'mouseleave'); assert.equal(interval.dataset.active, 'true'); // CHANGE
        f.dispatch(he, 'mouseenter'); assert.equal(interval.dataset.active, 'false'); // CHANGE
        f.dispatch(he, 'mouseleave'); assert.equal(interval.dataset.active, 'true'); // CHANGE
        hs.dispatchEvent(new f.api.__testWindow.document.defaultView.KeyboardEvent('keydown', { key: 'Escape' })); // CHANGE
        assert.equal(interval.dataset.active, 'false'); f.dispatch(hs, 'mouseenter'); hs.click(); assert.equal(interval.dataset.active, 'false'); // CHANGE
        assert.equal(interval.hidden, false); // CHANGE: Escape and popovers leave the duration visible.
        assert.match(f.popup().textContent, new RegExp(days + ' days from sowing')); // CHANGE
        assert.equal(f.snapshot(), before); // CHANGE
    }); // CHANGE
} // CHANGE

test('direct sow date editing is temporary until Apply and replaces the Planting card and legend', async t => { // CHANGE
    const f = await fixture(t), original = f.capture(), before = f.snapshot(); // CHANGE
    assert.equal([...f.dialog.querySelectorAll('.usl-scheduler-section-heading')].some(el => el.textContent === 'Planting'), false); // CHANGE
    assert.equal(f.dialog.querySelector('[data-scheduler-risk-legend]'), null); // CHANGE
    const marker = f.dialog.querySelector('[data-usl-lifecycle-stage=SOW]'); // CHANGE
    f.marker('PRIMARY_DATE').click(); // CHANGE
    let date = f.popup().querySelector('input[type=date]'); // CHANGE
    assert.equal(f.api.__testWindow.document.activeElement, f.popup().querySelector("[data-date-part=month]")); assert.equal(f.popup().querySelector('input[type=number],input[type=checkbox]'), null); // CHANGE
    date.value = '2026-10-20'; f.dispatch(date, 'input'); // CHANGE
    assert.equal(f.capture().formState.startISO, original.formState.startISO); f.action('Cancel').click(); // CHANGE
    assert.equal(f.api.__testWindow.document.activeElement, f.marker('PRIMARY_DATE')); // CHANGE
    marker.click(); date = f.popup().querySelector('input[type=date]'); date.value = ''; f.dispatch(date, 'input'); // CHANGE
    assert.equal(f.action('Apply').disabled, true); assert.match(f.popup().textContent, /Enter a valid date/); // CHANGE
    date.value = '2027-01-01'; f.dispatch(date, 'input'); assert.equal(f.action('Apply').disabled, true); // CHANGE
    assert.match(f.popup().textContent, /Choose a date from 2026/);
    assert.equal(f.popup().querySelector('[data-date-part=year]').textContent, '2026');
    date.value = '2026-10-20'; f.dispatch(date, 'input'); await waitFor(() => !f.action('Apply').disabled); f.action('Apply').click(); // CHANGE
    await waitFor(() => !f.popup() && f.capture().formState.startISO === '2026-10-20'); // CHANGE
    assert.deepEqual(JSON.parse(JSON.stringify(f.capture().formState.timingDefaultEdits)), {}); assert.equal(f.snapshot(), before); // CHANGE
    await f.restore(original); assert.match(f.marker('PRIMARY_DATE').getAttribute('aria-label'), /Oct 17, 2026/); // CHANGE
}); // CHANGE

test('combined transplant editing validates and applies one date/lead pair and stages only lead defaults', async t => { // CHANGE
    const f = await fixture(t, true), original = f.capture(); // CHANGE
    f.marker('PRIMARY_DATE').click(); let popup = f.popup(), date = popup.querySelector('input[type=date]'), lead = popup.querySelector('input[type=number]'); // CHANGE
    assert.equal(f.api.__testWindow.document.activeElement, f.popup().querySelector("[data-date-part=month]")); assert.match(popup.textContent, /Also save lead days as default/); // CHANGE
    date.value = '2026-10-27'; lead.value = '3'; f.dispatch(date, 'input'); f.dispatch(lead, 'input'); // CHANGE
    await waitFor(() => !popup.querySelector('.usl-scheduler-timing-error').hidden); assert.equal(f.action('Apply').disabled, true); // CHANGE
    assert.equal(date.value, '2026-10-27'); assert.equal(lead.value, '3'); assert.equal(f.capture().formState.startISO, original.formState.startISO); // CHANGE
    lead.value = '9'; f.dispatch(lead, 'input'); popup.querySelector('input[type=checkbox]').checked = true; // CHANGE
    await waitFor(() => !f.action('Apply').disabled); f.action('Apply').click(); // CHANGE
    await waitFor(() => !f.popup() && /Oct 27, 2026/.test(f.marker('PRIMARY_DATE').getAttribute('aria-label'))); // CHANGE
    assert.equal(f.capture().formState.startISO, '2026-10-18'); // CHANGE
    assert.deepEqual(JSON.parse(JSON.stringify(f.capture().formState.timingDefaultEdits)), { days_transplant: { value: 9, baseline: 7 } }); // CHANGE
    f.marker('TRANSPLANT').click(); assert.equal(f.popup().querySelector('input[type=number]').value, '9'); f.action('Cancel').click();
    f.dialog.querySelector('[data-usl-lifecycle-stage=SOW]').click(); assert.equal(f.popup().querySelector('input'), null); // CHANGE
    assert.match(f.popup().textContent, /Oct 18, 2026\nCalculated from transplant date and lead days/); f.action('Close').click(); // CHANGE
    await f.restore(original); f.marker('PRIMARY_DATE').click(); date = f.popup().querySelector('input[type=date]'); date.value = '2026-10-26'; f.dispatch(date, 'input'); // CHANGE
    await waitFor(() => !f.action('Apply').disabled); f.action('Apply').click(); await waitFor(() => !f.popup() && /Oct 26/.test(f.marker('PRIMARY_DATE').getAttribute('aria-label'))); // CHANGE
    assert.equal(f.capture().formState.transplantDaysOverrideEnabled, false); assert.equal(f.capture().formState.startISO, '2026-10-19'); // CHANGE
}); // CHANGE

test('window popovers expose exact sowing ranges, pin without editing dates, and clean up on context replacement', async t => { // CHANGE
    const f = await fixture(t, true), before = f.capture().formState.startISO, view = f.api.__testWindow.document.defaultView; // CHANGE
    const segment = f.dialog.querySelector('[data-scheduler-window-kind=compatible]'), popup = () => f.dialog.querySelector('[data-scheduler-window-popover]'); // CHANGE
    assert.ok(segment); assert.equal(segment.title, ''); assert.equal(segment.closest('[data-usl-sowing-band]').title, ''); // CHANGE
    assert.match(segment.dataset.warningDetails, /Valid sowing window\nStart: Jan 1, 2026\nEnd: Dec 31, 2026/); // CHANGE: timeline windows stay in sowing coordinates even when the season selector projects transplant dates.
    assert.equal(segment.dataset.sowingStart, f.capture().formState.sowingSeasons[0].segments[0].startISO); // CHANGE
    segment.focus(); assert.equal(popup().textContent, segment.getAttribute('aria-label')); assert.equal(popup().querySelector('input,button'), null); // CHANGE
    segment.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); segment.blur(); // CHANGE
    assert.ok(popup()); assert.equal(f.capture().formState.startISO, before); // CHANGE
    segment.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); assert.equal(popup(), null); assert.equal(segment.hasAttribute('aria-describedby'), false); // CHANGE
    f.dispatch(segment, 'mouseover'); assert.ok(popup()); f.dispatch(segment, 'mouseout'); await new Promise(resolve => setTimeout(resolve, 180)); assert.equal(popup(), null); // CHANGE
    segment.click(); assert.ok(popup()); f.marker('PRIMARY_DATE').click(); assert.equal(popup(), null); assert.ok(f.popup()); f.action('Cancel').click(); // CHANGE
    segment.click(); assert.ok(popup()); f.button('Tasks').click(); assert.equal(popup(), null); assert.equal(f.capture().formState.startISO, before); // CHANGE
}); // CHANGE

test('allocation timeline dates stay read-only while perennial dates remain in Planting', async t => { // CHANGE
    const f = createSchedulerOverlapFixture(t); const { pending } = await f.openAllocation(), dialog = f.getDialog(); // CHANGE
    dialog.querySelector('[data-trellis-quickstart="schedule-dates"]').click(); // CHANGE
    const popup = dialog.querySelector('[data-scheduler-timing-popover]'); assert.equal(popup.querySelector('input[type=date]').readOnly, true); // CHANGE
    assert.equal([...popup.querySelectorAll('button')].some(button => button.textContent === 'Apply'), false); // CHANGE
    assert.ok(dialog.querySelector('.usl-scheduler-timeline-context input[type=checkbox]')); f.button('Cancel').click(); await pending; // CHANGE
    const perennial = createSchedulerOverlapFixture(t); Object.assign(perennial.plants[0], { annual: 0, perennial: 1, lifespan_years: 3 }); await perennial.open(); // CHANGE
    assert.equal(perennial.getDialog().querySelector('[data-scheduler-timing-summary=PRIMARY_DATE]'), null); // CHANGE
    const date = [...perennial.getDialog().querySelectorAll('.usl-scheduler-row')].find(row => row.firstElementChild?.textContent === 'Planting date:'); // CHANGE
    assert.ok(date); assert.equal(date.closest('[hidden]'), null); perennial.button('Cancel').click(); // CHANGE
}); // CHANGE

test('green and yellow explanations use their own exact segments rather than the containing season', async t => { // CHANGE
    const f = createSchedulerOverlapFixture(t), load = f.api.CityClimate.prototype.loadDailyClimateModel; // CHANGE
    Object.assign(f.plants[0], { establishment_temp_max_c: 25, establishment_heat_window_days: 1, establishment_heat_policy: 'warn' }); // CHANGE
    f.api.CityClimate.prototype.loadDailyClimateModel = async function (params) { // CHANGE
        const climate = await load.call(this, params); // CHANGE
        return { ...climate, days: { ...climate.days, '2026-06-10': { min: 30, max: 30, mean: 30 } } }; // CHANGE
    }; // CHANGE
    await f.open(); const dialog = f.getDialog(), yellow = dialog.querySelector('[data-scheduler-window-kind=warning]'); // CHANGE
    assert.ok(yellow); assert.equal(yellow.dataset.sowingStart, '2026-06-10'); assert.equal(yellow.dataset.sowingEnd, '2026-06-10'); // CHANGE
    yellow.click(); const popup = dialog.querySelector('[data-scheduler-window-popover=warning]'); // CHANGE
    assert.match(popup.textContent, /Sowing window — warnings\nStart: Jun 10, 2026\nEnd: Jun 10, 2026/); // CHANGE
    assert.ok(popup.textContent.split('\n').length > 3); assert.equal(yellow.title, ''); // CHANGE
    assert.match(popup.textContent, /Heat risk during establishment\./); assert.doesNotMatch(popup.textContent, /mean temperature|scaled GDD|Growing degree days/); // CHANGE
    const greens = [...dialog.querySelectorAll('[data-scheduler-window-kind=compatible]')]; // CHANGE
    assert.ok(greens.some(segment => segment.dataset.sowingEnd === '2026-06-09')); assert.ok(greens.some(segment => segment.dataset.sowingStart === '2026-06-11')); // CHANGE
    greens[0].focus(); assert.equal(dialog.querySelector('[data-scheduler-window-popover]').textContent, greens[0].dataset.warningDetails); // CHANGE
    f.button('Cancel').click(); // CHANGE
}); // CHANGE

test('neighboring milestone clusters remain individually clickable after spreading and boundary clamping', t => { // CHANGE
    const f = createSchedulerOverlapFixture(t); // CHANGE
    for (const percentages of [[79, 81, 86, 88], [96, 98, 99, 100], [0, 0, 1, 2]]) { // CHANGE
        const offsets = f.api.layoutLifecycleTimelineMarkerOffsets(percentages.map(percent => ({ percent })), 500, 24); // CHANGE
        const centers = percentages.map((percent, index) => percent * 5 + offsets[index]); // CHANGE
        assert.ok(centers[0] >= 12 && centers.at(-1) <= 488); // CHANGE
        for (let index = 1; index < centers.length; index++) assert.ok(centers[index] - centers[index - 1] >= 24 - 1e-8); // CHANGE
    } // CHANGE
}); // CHANGE

test('marker timing editors track size changes and dispose observers without changing focus return', async t => { // CHANGE
    const f = await fixture(t), view = f.api.__testWindow.document.defaultView, observed = []; // CHANGE
    view.ResizeObserver = class { // CHANGE
        constructor(callback) { this.callback = callback; this.targets = []; observed.push(this); } // CHANGE
        observe(target) { this.targets.push(target); } // CHANGE
        disconnect() { this.disconnected = true; } // CHANGE
    }; // CHANGE
    const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height }); // CHANGE
    f.dialog.getBoundingClientRect = () => box(100, 80, 800, 650); // CHANGE
    Object.defineProperties(f.dialog, { offsetWidth: { value: 800 }, offsetHeight: { value: 650 } }); // CHANGE
    const marker = f.marker('HARVEST_END'); let markerTop = 500, height = 150; // CHANGE
    marker.getBoundingClientRect = () => box(700, markerTop, 24, 24); marker.click(); // CHANGE
    const popup = f.popup(); popup.getBoundingClientRect = () => box(0, 0, 340, height); observed.at(-1).callback(); // CHANGE
    assert.deepEqual(observed.at(-1).targets, [popup, f.dialog]); // CHANGE
    const initial = { left: popup.style.left, top: popup.style.top }; // CHANGE
    assert.deepEqual(initial, { left: '252px', top: '262px' }); // CHANGE
    height = 270; observed.at(-1).callback(); assert.equal(popup.style.top, '142px'); assert.equal(popup.style.left, initial.left); // CHANGE
    height = 150; observed.at(-1).callback(); assert.equal(popup.style.top, initial.top); // CHANGE
    markerTop = 450; f.dialog.dispatchEvent(new view.Event('scroll')); assert.equal(popup.style.top, '212px'); // CHANGE
    markerTop = 500; view.dispatchEvent(new view.Event('resize')); assert.equal(popup.style.top, initial.top); // CHANGE
    f.action('Cancel').click(); assert.equal(view.document.activeElement, marker); assert.equal(observed.at(-1).disconnected, true); // CHANGE
    const closedPosition = popup.style.top; markerTop = 300; observed.at(-1).callback(); assert.equal(popup.style.top, closedPosition); // CHANGE
}); // CHANGE

/** Exercise real scheduler controls and capture the applied draft, excluding transient popover input. */ // CHANGE
async function fixture(t, transplant = false, plantOverrides = {}, cropOverrides = {}) { // CHANGE
    const profileReady = require('./helpers/fixture-profile.mjs').profileSetup(t, 'timeline'); // NEW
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
    const marker = stage => dialog.querySelector('[data-usl-lifecycle-stage="' + (stage === 'PRIMARY_DATE' ? (transplant ? 'TRANSPLANT' : 'SOW') : stage) + '"]'); // CHANGE: date and harvest editors are opened through timeline markers.
    const popup = () => dialog.querySelector('[data-scheduler-timing-popover]'); // CHANGE
    const action = label => [...popup().querySelectorAll('button')].find(button => button.textContent === label && !button.closest('[hidden]')); // CHANGE: confirmation actions replace the hidden normal footer.
    async function edit(stage, value) { // CHANGE
        marker(stage).click(); await waitFor(() => popup());
        const input = popup().querySelector('input[type=number],[data-timing-days]'); input.value = String(value); f.dispatch(input, 'input'); // CHANGE
        return input; // CHANGE
    } // CHANGE
    profileReady(); // NEW
    return { ...f, dialog, summary, marker, popup, action, edit, capture: () => editor.capture(), restore: draft => editor.restore(draft), save: () => editor.save({ closeAfter: false }) }; // CHANGE
} // CHANGE

test('timeline markers replace visible timing controls and HS details remain read-only', async t => {
    const f = await fixture(t, false, {}, { task_template_json: JSON.stringify({ version: 2, rules: [] }) }); // CHANGE: explicitly exercise the no-task shortcut case.
    assert.equal([...f.dialog.querySelectorAll('.usl-scheduler-section-heading')].some(heading => heading.textContent === 'Harvest'), false); // CHANGE
    assert.equal(f.summary('TRANSPLANT'), null); assert.match(f.marker('HARVEST_END').getAttribute('aria-label'), /7 days/); // CHANGE
    const oldRow = [...f.dialog.querySelectorAll('.usl-scheduler-row')].find(row => row.textContent.includes('Harvest window days:')); // CHANGE
    assert.ok(oldRow.closest('[hidden]')); // CHANGE
    const marker = stage => f.dialog.querySelector('[data-timeline-stage="' + stage + '"]') || [...f.dialog.querySelectorAll('[data-usl-lifecycle-marker]')].find(button => button.textContent === stage); // CHANGE
    const he = marker('HE'); f.dispatch(he, 'mouseenter'); // CHANGE
    const hover = f.dialog.querySelector('.usl-lifecycle-marker-tooltip').textContent; // CHANGE
    assert.match(hover, /^Harvest end · \w+ \d+, 2026\nConfigured window: 7 days\nClick to edit harvest window$/); // CHANGE
    assert.equal(he.getAttribute('aria-label'), hover); assert.equal(f.summary('HARVEST_END'), null); // CHANGE
    assert.equal(f.dialog.querySelector('.usl-scheduler-timeline-field-highlight'), null); // CHANGE
    f.dispatch(he, 'mouseleave'); f.dispatch(he, 'focus'); // CHANGE
    assert.equal(f.dialog.querySelector('.usl-lifecycle-marker-tooltip').textContent, hover); // CHANGE
    assert.equal(f.summary('HARVEST_START'), null); assert.equal(f.summary('PRIMARY_DATE'), null); // CHANGE
    marker('HS').click(); await waitFor(() => f.popup()); // CHANGE
    assert.equal(f.popup().querySelector('input'), null); // CHANGE
    assert.match(f.popup().querySelector('.usl-scheduler-timing-details').textContent, /^\w+ \d+, 2026\n\d+ days from sowing$/); // CHANGE
    assert.equal(f.action('Edit task rule'), undefined); // CHANGE
    f.action('Close').click(); assert.equal(f.popup(), null); assert.equal(f.api.__testWindow.document.activeElement, marker('HS')); // CHANGE
    f.marker('HARVEST_END').click(); // CHANGE
    assert.match(f.popup().querySelector('.usl-scheduler-timing-details').textContent, /First harvest.*\nHarvest end/); // CHANGE
    assert.doesNotMatch(f.popup().textContent, /Current predicted|First harvest:|Harvest end:|growing conditions/); // CHANGE
    f.action('Cancel').click(); // CHANGE
}); // CHANGE

test('harvest Apply stages only the applied value and default choice; Cancel and Escape discard transient edits', async t => { // CHANGE
    const f = await fixture(t), before = f.snapshot(); // CHANGE
    await f.edit('HARVEST_END', 14); f.popup().querySelector('input[type=checkbox]').checked = true; // CHANGE
    assert.equal(f.capture().formState.harvestWindowDays, 7); assert.deepEqual(JSON.parse(JSON.stringify(f.capture().formState.timingDefaultEdits)), {}); // CHANGE
    f.action('Cancel').click(); assert.match(f.marker('HARVEST_END').getAttribute('aria-label'), /7 days/); // CHANGE
    await f.edit('HARVEST_END', 14); f.popup().querySelector('input[type=checkbox]').checked = true; // CHANGE
    await waitFor(() => !f.action('Apply').disabled); f.action('Apply').click(); // CHANGE
    await waitFor(() => !f.popup() && /14 days/.test(f.marker('HARVEST_END').getAttribute('aria-label'))); // CHANGE
    const saved = f.capture(); assert.equal(saved.formState.timingDefaultEdits.harvest_window_days.value, 14); // CHANGE
    assert.equal(f.state.writes.length, 0); assert.equal(f.snapshot(), before); // CHANGE
    await f.edit('HARVEST_END', 99); // CHANGE
    f.popup().dispatchEvent(new f.api.__testWindow.document.defaultView.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); // CHANGE
    assert.equal(f.popup(), null); assert.match(f.marker('HARVEST_END').getAttribute('aria-label'), /14 days/); // CHANGE
    await f.edit('HARVEST_END', 21); await waitFor(() => !f.action('Apply').disabled); f.action('Apply').click(); // CHANGE
    await waitFor(() => /21 days/.test(f.marker('HARVEST_END').getAttribute('aria-label'))); // CHANGE
    await f.restore(saved); assert.match(f.marker('HARVEST_END').getAttribute('aria-label'), /14 days/); // CHANGE
    assert.equal(f.capture().formState.timingDefaultEdits.harvest_window_days.value, 14); // CHANGE
    f.button('Cancel').click(); assert.equal(f.state.writes.length, 0); assert.equal(f.snapshot(), before); // CHANGE
}); // CHANGE

test('harvest validation preserves zero-day windows and rejects blank, negative, and fractional entries', async t => { // CHANGE
    const f = await fixture(t); // CHANGE
    for (const value of ['', '-1', '1.5']) { // CHANGE
        await f.edit('HARVEST_END', value); assert.equal(f.action('Apply').disabled, true); f.action('Cancel').click(); // CHANGE
    } // CHANGE
    await f.edit('HARVEST_END', 0); await waitFor(() => !f.action('Apply').disabled); f.action('Apply').click(); // CHANGE
    await waitFor(() => /0 days/.test(f.marker('HARVEST_END').getAttribute('aria-label'))); // CHANGE
    assert.match(f.marker('HARVEST_END').getAttribute('aria-label'), /Configured window: 0 days/); // CHANGE
    assert.equal(f.capture().formState.firstHarvestISO, f.capture().formState.lastHarvestISO); // CHANGE
}); // CHANGE

test('T alone opens indoor timing with validated dates, lead range and live seedling development', async t => {
    const f = await fixture(t, true, { days_germ: 7, days_transplant: 42, gdd_to_maturity: 1790 },
        { sow_date: '2026-04-03', transplant_date: '2026-05-15' });
    const details = () => f.popup().querySelector('.usl-scheduler-nursery-details');
    const range = () => f.popup().querySelector('[data-scheduler-transplant-range]');
    const marker = () => f.marker('TRANSPLANT');
    const timeline = f.dialog.querySelector('[data-scheduler-timeline]');
    assert.equal(timeline.querySelector('.usl-scheduler-nursery, [data-scheduler-timing-summary], [data-scheduler-transplant-fallback]'), null);
    assert.doesNotMatch(timeline.textContent, /Seedling development|Transplant lead|Valid transplant days/);
    assert.equal(marker().tagName, 'BUTTON');
    marker().focus();
    assert.match(f.dialog.querySelector('.usl-lifecycle-marker-tooltip').textContent, /Transplant lead: 42 days/);
    marker().click();
    assert.match(details().textContent, /Apr 3, 2026.*Apr 10.*7 days.*35 days/);
    assert.match(range().textContent, /^Valid transplant days: 8–/);
    const initialRange = range().textContent;
    const input = f.popup().querySelector('input[type=number]');
    input.value = '21'; f.dispatch(input, 'input');
    await waitFor(() => !f.action('Apply').disabled);
    assert.match(details().textContent, /Apr 24, 2026.*May 1.*14 days/);
    assert.match(marker().getAttribute('aria-label'), /21 days/);
    assert.equal(f.capture().formState.startISO, '2026-04-03');
    const date = f.popup().querySelector('input[type=date]');
    date.value = '2026-02-01'; f.dispatch(date, 'input');
    await waitFor(() => !f.action('Apply').disabled);
    assert.notEqual(range().textContent, initialRange);
    assert.match(range().textContent, /8–31/);
    input.value = '7'; f.dispatch(input, 'input');
    await waitFor(() => !f.popup().querySelector('.usl-scheduler-timing-error').hidden);
    assert.ok(details().hidden && range().hidden);
    f.action('Restore').click();
    await waitFor(() => !f.action('Apply').disabled);
    assert.match(details().textContent, /35 days/);
    assert.equal(range().textContent, initialRange);
    pressTimingKey(input, 'Escape');
    assert.equal(f.popup(), null);
    assert.equal(f.api.__testWindow.document.activeElement === marker(), true);
    assert.equal(f.state.writes.length, 0);
});

test('missing T offers one recovery action that yields to the restored marker on a valid edit', async t => {
    const f = await fixture(t, true, {}, { sow_date: '2025-12-28', transplant_date: '2026-01-04' });
    const fallback = () => f.dialog.querySelector('[data-scheduler-transplant-fallback]');
    assert.ok(!f.marker('TRANSPLANT') && fallback());
    fallback().click();
    await waitFor(() => !f.popup().querySelector('.usl-scheduler-timing-error').hidden);
    assert.ok(f.action('Apply').disabled);
    const changeDate = async () => {
        const date = f.popup().querySelector('input[type=date]');
        date.value = '2026-10-24'; f.dispatch(date, 'input');
        await waitFor(() => !f.action('Apply').disabled);
        assert.ok(f.marker('TRANSPLANT') && !fallback());
    };
    await changeDate();
    f.action('Cancel').click();
    assert.ok(fallback() && f.api.__testWindow.document.activeElement === fallback());
    fallback().click();
    await changeDate();
    f.action('Apply').click();
    await waitFor(() => !f.popup() && f.marker('TRANSPLANT') && f.api.__testWindow.document.activeElement === f.marker('TRANSPLANT'));
    assert.equal(fallback(), null);
    assert.equal(f.capture().formState.startISO, '2026-10-17');
    assert.equal(f.state.writes.length, 0);
});

test('plant and variety editors derive seedling development from the active indoor settings', async t => {
    for (const variety of [false, true]) {
        const f = createSchedulerOverlapFixture(t), bridge = f.api.__testWindow.dbBridge, query = bridge.query;
        f.api.__referenceScope.definitionEditor = true;
        Object.assign(f.plants[0], { default_planting_method: 'transplant.indoor', default_planting_method_category: 'transplant', days_germ: 7, days_transplant: 42 });
        bridge.query = async (id, sql, params) => /FROM\s+PlantingMethodCategories\b/i.test(sql)
            ? { rows: ['direct_sow', 'transplant'].map(method_category_id => ({ method_category_id, method_category_name: method_category_id })) }
            : query(id, sql, params);
        const pending = f.scheduler.openPlantEditorDialog(f.ui, { mode: 'edit', plantId: 1, startVarietyMode: variety ? 'add' : null });
        await waitFor(() => f.getDialog()?.querySelector('.usl-plant-editor-development'));
        const editor = f.getDialog(), output = editor.querySelector('.usl-plant-editor-development');
        f.ui.dialog = { container: editor };
        const row = label => [...editor.querySelectorAll('.usl-scheduler-row')].find(item => item.firstChild.textContent === label);
        assert.equal(output.hidden, false);
        assert.equal(output.querySelector('output').textContent, '35 days');
        const germ = row('Days to germ:');
        const check = germ.querySelector('input[type=checkbox]');
        if (variety) check.click();
        const input = germ.querySelector('input[type=number]:enabled');
        input.value = '41'; f.dispatch(input, 'input');
        assert.equal(output.querySelector('output').textContent, '1 day');
        input.value = '42'; f.dispatch(input, 'input');
        assert.equal(output.querySelector('output').textContent, 'Unavailable');
        if (variety) {
            check.click();
            assert.equal(output.querySelector('output').textContent, '35 days');
        } else {
            const method = row('Default planting method:').querySelector('select');
            method.value = 'direct_sow.field'; f.dispatch(method, 'change');
            assert.equal(output.hidden, true);
        }
        f.button('Cancel').click(); await pending;
        assert.equal(f.state.writes.length, 0);
    }
});

test('minimal transplant editor applies a valid lead with a fixed transplant date and restores inheritance', async t => { // CHANGE
    const f = await fixture(t, true); // CHANGE
    const marker = [...f.dialog.querySelectorAll('[data-usl-lifecycle-marker]')].find(marker => marker.textContent === 'T'); // CHANGE
    assert.match(marker.getAttribute('aria-label'), /^Transplant · Oct 24, 2026\nTransplant lead: 7 days\nClick to view or edit transplant timing$/); // CHANGE
    assert.equal(f.summary('TRANSPLANT'), null);
    await f.edit('TRANSPLANT', 9); // CHANGE
    assert.match(f.popup().querySelector('.usl-scheduler-timing-details').textContent, /selected part/); assert.doesNotMatch(f.popup().textContent, /Edit task|Edit transplant|Sow date:|Crop default:/); // CHANGE
    assert.equal(f.popup().querySelectorAll('input[type=checkbox]').length, 1); // CHANGE
    await waitFor(() => !f.action('Apply').disabled); f.action('Apply').click(); // CHANGE
    await waitFor(() => /9 days/.test(f.marker('TRANSPLANT')?.getAttribute('aria-label'))); // CHANGE
    const applied = f.capture(); assert.equal(applied.formState.startISO, '2026-10-15'); assert.equal(applied.formState.transplantDaysOverrideEnabled, true); // CHANGE
    assert.equal(applied.controls.find(control => control.type === 'date' && control.value === '2026-10-24')?.value, '2026-10-24'); // CHANGE
    f.marker('TRANSPLANT').click(); f.action('Use crop default').click(); // CHANGE
    await waitFor(() => !f.action('Apply').disabled); f.action('Apply').click(); // CHANGE
    await waitFor(() => /7 days/.test(f.marker('TRANSPLANT')?.getAttribute('aria-label'))); // CHANGE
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
    f.marker('HARVEST_END').click(); f.button('Tasks').click(); assert.equal(f.popup(), null); // CHANGE
    f.button('Schedule').click(); f.button('Cancel').click(); // CHANGE
    const { pending } = await f.openAllocation(); // CHANGE
    const summary = f.getDialog().querySelector('[data-usl-lifecycle-stage="HARVEST_END"]'); // CHANGE
    assert.match(summary.getAttribute('aria-label'), /Click to view harvest settings$/); // CHANGE
    const he = [...f.getDialog().querySelectorAll('[data-usl-lifecycle-marker]')].find(marker => marker.textContent === 'HE'); // CHANGE
    assert.equal(he, summary); // CHANGE
    f.getDialog().querySelector('[data-usl-lifecycle-stage="HARVEST_END"]').click(); // CHANGE
    const popup = f.getDialog().querySelector('[data-scheduler-timing-popover]'); // CHANGE
    assert.equal(popup.querySelector('[data-timing-days]').disabled, true); // CHANGE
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
    assert.match(f.popup().querySelector('[data-scheduler-transplant-range]').textContent, /4, 7/);
}); // CHANGE

test('allocation preview carries timing-default intent without writing it before planting creation', async t => { // CHANGE
    const f = await fixture(t); f.button('Cancel').click(); const { pending } = await f.openAllocation(); // CHANGE
    const dialog = f.getDialog(), lock = dialog.querySelector('[data-allocation-lifecycle-lock]'); lock.checked = false; f.dispatch(lock, 'change'); // CHANGE
    dialog.querySelector('[data-usl-lifecycle-stage="HARVEST_END"]').click(); // CHANGE
    const popup = dialog.querySelector('[data-scheduler-timing-popover]'), number = popup.querySelector('[data-timing-days]'); // CHANGE
    number.value = '12'; f.dispatch(number, 'input'); popup.querySelector('input[type=checkbox]').checked = true; // CHANGE
    const apply = [...popup.querySelectorAll('button')].find(button => button.textContent === 'Apply'); await waitFor(() => !apply.disabled); apply.click(); // CHANGE
    await waitFor(() => /12 days/.test(dialog.querySelector('[data-usl-lifecycle-stage="HARVEST_END"]')?.getAttribute('aria-label'))); // CHANGE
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
    await f.edit('HARVEST_END', 14); f.popup().querySelector('input[type=checkbox]').checked = true; await waitFor(() => !f.action('Apply').disabled); f.action('Apply').click(); // CHANGE
    await waitFor(() => /14 days/.test(f.marker('HARVEST_END').getAttribute('aria-label'))); assert.equal(calls, 0); // CHANGE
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
    await waitFor(() => /14 days/.test(f.marker('HARVEST_END').getAttribute('aria-label'))); // CHANGE
    assert.equal(await f.save(), true, f.dialog.querySelector('[role=alert]')?.textContent); // CHANGE
    assert.equal(f.crop.getAttribute('harvest_window_days'), '14'); assert.equal(f.plants[0].harvest_window_days, 7); assert.equal(f.state.writes.length, 0); // CHANGE
    f.button('Cancel').click(); await f.open(); // CHANGE
    assert.match(f.getDialog().querySelector('[data-usl-lifecycle-stage="HARVEST_END"]').getAttribute('aria-label'), /14 days/); // CHANGE
}); // CHANGE

test('harvest summary popovers preserve the task-rule shortcut while transplant editors omit it', async t => { // CHANGE
    const task = { id: 'pick', title: 'Pick harvest', startAnchorStage: 'HARVEST_START', endMode: 'fixed_days', durationDays: 0 }; // CHANGE
    const endTask = { ...task, id: 'finish', title: 'Finish harvest', startAnchorStage: 'HARVEST_END' }; // CHANGE
    const f = await fixture(t, false, {}, { task_template_json: JSON.stringify({ version: 2, rules: [task, endTask] }) }); // CHANGE
    f.marker('HARVEST_END').click(); // CHANGE
    assert.ok(f.action('Edit task rule')); f.action('Cancel').click(); // CHANGE
    [...f.dialog.querySelectorAll('[data-usl-lifecycle-marker]')].find(marker => marker.textContent === 'HS').click(); // CHANGE
    await waitFor(() => f.popup()); const shortcut = f.action('Edit task rule'); assert.ok(shortcut); shortcut.click(); // CHANGE
    await waitFor(() => f.button('Tasks').dataset.active === 'true'); assert.equal(f.popup(), null); // CHANGE
}); // CHANGE

test('automatic lead adjustment after another edit stays local and clears the pending transplant-default choice', async t => { // CHANGE
    const f = await fixture(t, true); // CHANGE
    await f.edit('TRANSPLANT', 9); f.popup().querySelector('input[type=checkbox]').checked = true; await waitFor(() => !f.action('Apply').disabled); f.action('Apply').click(); // CHANGE
    await waitFor(() => /9 days/.test(f.marker('TRANSPLANT')?.getAttribute('aria-label'))); assert.ok(f.capture().formState.timingDefaultEdits.days_transplant); // CHANGE
    f.plants[0].gdd_to_maturity = 153.5; // CHANGE
    const yieldInput = f.dialog.querySelector('[aria-label="Minimum yield (% of normal)"]'); // CHANGE
    f.dispatch(yieldInput, 'input'); // CHANGE
    await waitFor(() => /adjusted from 9 to/.test(f.dialog.querySelector('[data-scheduler-transplant-adjustment]')?.textContent)); // CHANGE
    assert.doesNotMatch(f.dialog.querySelector('[data-scheduler-timeline]').textContent, /Valid transplant days|valid days:/);
    assert.equal(f.capture().formState.timingDefaultEdits.days_transplant, undefined); assert.equal(f.state.writes.length, 0); // CHANGE
}); // CHANGE

test('crop changes clear pending defaults and delayed validation cannot revive a dismissed popover', async t => { // CHANGE
    const f = await fixture(t, true); // CHANGE
    await f.edit('HARVEST_END', 14); f.popup().querySelector('input[type=checkbox]').checked = true; await waitFor(() => !f.action('Apply').disabled); f.action('Apply').click(); // CHANGE
    await waitFor(() => /14 days/.test(f.marker('HARVEST_END').getAttribute('aria-label'))); // CHANGE
    await f.edit('TRANSPLANT', 8); f.action('Cancel').click(); // CHANGE
    const plant = f.dialog.querySelector('[data-trellis-schedule-control="plant"]') || [...f.dialog.querySelectorAll('select')].find(select => [...select.options].some(option => option.value === '2' && /Basil/.test(option.textContent))); // CHANGE
    assert.ok(plant); plant.value = '2'; f.dispatch(plant, 'change'); // CHANGE
    await waitFor(() => f.capture().formState.plantId === 2 && f.marker('HARVEST_END').getAttribute('aria-label').includes('7 days')); // CHANGE
    assert.deepEqual(JSON.parse(JSON.stringify(f.capture().formState.timingDefaultEdits)), {}); assert.equal(f.popup(), null); // CHANGE
}); // CHANGE

test('cuttings expose lead editing while purchased transplants edit only their date', async t => { // CHANGE
    const cutting = await fixture(t, 'transplant.cutting'); // CHANGE
    await cutting.edit('TRANSPLANT', 3); await waitFor(() => !cutting.action('Apply').disabled); // CHANGE: cuttings do not require seed germination time.
    assert.equal(cutting.dialog.querySelector('.usl-scheduler-nursery, .usl-scheduler-nursery-details'), null);
    cutting.action('Cancel').click(); // CHANGE
    const purchased = await fixture(t, 'transplant.purchased'); // CHANGE
    assert.equal(purchased.summary('TRANSPLANT'), null); // CHANGE
    const marker = [...purchased.dialog.querySelectorAll('[data-usl-lifecycle-marker]')].find(marker => marker.textContent === 'T'); // CHANGE
    assert.ok(marker); marker.click(); // CHANGE
    assert.equal(purchased.popup().querySelector('input[type=number]'), null); // CHANGE
    assert.equal(purchased.popup().querySelector('input[type=date]').value, '2026-10-17'); // CHANGE: purchased plants retain the existing primary-date storage semantics. // CHANGE // CHANGE
}); // CHANGE

test('milestone dates retain their year across seasons and first-harvest details stay compact', async t => { // CHANGE
    const f = await fixture(t, false, { annual: 0, biennial: 1, lifespan_years: 2, gdd_to_maturity: 1500 }); // CHANGE
    const markers = [...f.dialog.querySelectorAll('[data-usl-lifecycle-marker]')]; // CHANGE
    assert.match(markers.find(marker => marker.textContent === 'S').getAttribute('aria-label'), /^Sow · Oct 17, 2026\nClick to edit sow date$/); // CHANGE
    const hs = markers.find(marker => marker.textContent === 'HS'); // CHANGE
    assert.match(hs.getAttribute('aria-label'), /^First harvest · Jan 22, 2027\n97 days from sowing\nClick for first-harvest details$/); // CHANGE
    assert.match(f.marker('HARVEST_END').getAttribute('aria-label'), /^Harvest end · Jan 29, 2027\nConfigured window: 7 days/); // CHANGE
    hs.click(); // CHANGE
    assert.equal(f.popup().querySelector('.usl-scheduler-timing-details').textContent, 'Predicted first harvest   Jan 22, 2027\n97 days from sowing'); // CHANGE
    await waitFor(() => !f.action('Apply').disabled); assert.match(f.popup().textContent, /Task starts Jan 22, 2027/); // CHANGE
    f.action('Cancel').click(); // CHANGE
}); // CHANGE

test('unavailable forecast dates omit the interval and removed timing summaries', async t => { // CHANGE
    const f = await fixture(t, false, { gdd_to_maturity: null, days_maturity: null }); // CHANGE
    assert.equal(f.dialog.querySelector('[data-usl-first-harvest-interval]'), null); // CHANGE
    assert.equal(f.summary('HARVEST_START'), null); assert.equal(f.summary('HARVEST_END'), null); // CHANGE
    assert.equal(f.dialog.querySelector('.usl-scheduler-timing-summaries'), null); // CHANGE
    assert.ok(f.marker('PRIMARY_DATE')); // CHANGE
}); // CHANGE

test('purchased and outdoor transplants expose date editing independently of task rules', async t => { // CHANGE
    const task = { id: 'move', title: 'Move plant', startAnchorStage: 'TRANSPLANT', endMode: 'fixed_days', durationDays: 0 }; // CHANGE
    for (const method of ['transplant.purchased', 'transplant.outdoor']) for (const withTask of [false, true]) { // CHANGE
        const f = await fixture(t, method, {}, { task_template_json: JSON.stringify({ version: 2, rules: withTask ? [task] : [] }) }); // CHANGE
        const marker = [...f.dialog.querySelectorAll('[data-usl-lifecycle-marker]')].find(marker => marker.textContent === 'T'); // CHANGE
        assert.ok(marker); assert.equal(f.summary('TRANSPLANT'), null); // CHANGE
        const text = marker.getAttribute('aria-label'); // CHANGE
        assert.match(text, /^Transplant · \w+ \d+, 2026/); assert.doesNotMatch(text, /lead|settings/); // CHANGE
        assert.match(text, /Click to view or edit transplant timing$/); // CHANGE
        marker.click(); assert.ok(f.popup().querySelector('input[type=date]')); // CHANGE
        assert.equal(f.popup().querySelector('input[type=number]'), null); assert.equal(f.action('Edit task rule'), undefined); // CHANGE
        f.action('Cancel').click(); f.button('Tasks').click(); await waitFor(() => f.button('Tasks').dataset.active === 'true'); // CHANGE // CHANGE
    } // CHANGE
}); // CHANGE
