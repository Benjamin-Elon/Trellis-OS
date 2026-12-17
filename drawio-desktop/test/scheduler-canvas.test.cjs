const assert = require('node:assert/strict');
const vm = require('node:vm');
const test = require('node:test');
const { createSchedulerCanvasFixture: fixture, source } = require('./helpers/scheduler-canvas-fixture.cjs'); // CHANGE: native rendering and model checks share the actual workspace fixture.
const { waitFor } = require('./helpers/scheduler-overlap-fixture.cjs'); // CHANGE

/** Count actual model children independently of occupancy rows and the group's declared count. */ // NEW
function assertPlantingSlots(group, expected = Number(group.getAttribute('plant_count_actual'))) { // NEW
    const circles = Array.from(group.children || []).filter(child => child.getAttribute('plant_tiler') === '1'); // NEW
    const keys = new Set(circles.map(child => [child.getAttribute('tile_r'), child.getAttribute('tile_c')].join(','))); // NEW
    assert.equal(circles.length, expected); // NEW
    assert.equal(keys.size, expected); // NEW
    assert.equal(Number(group.getAttribute('plant_count_actual')), expected); // NEW
} // NEW

test('browsing Occupancy follows its center beyond both edges and back', async t => {
    const f = fixture(t);
    await f.openMode();
    const { container, view } = f.graph;
    const { context, occupancy } = f.owner().getSession();
    const initial = view.translate.x;
    for (const delta of [0, 2000, -2000, 0]) {
        view.translate.x = initial + delta;
        container.scrollLeft = 100;
        f.owner().show(f.bed);
        const center = (context.bounds.x + context.bounds.width / 2 + view.translate.x) * view.scale;
        assert.ok(Math.abs(parseFloat(occupancy.style.left) + parseFloat(occupancy.style.width) / 2 + container.scrollLeft - center) < 1);
    }
});

test('occupancy clears whichever painted header or planting panel is higher and ignores hidden panels', async t => { // CHANGE
    const f = fixture(t); await f.openMode(f.crop); const state = f.owner().getSession(), bed = f.graph.view.getState(f.bed), entry = f.graph.__trellisPlantingGroup.overlay.registry.get(f.crop.id); // CHANGE
    assert.ok(entry?.panel); const before = f.snapshot(); // CHANGE
    f.graph.container.getBoundingClientRect = () => ({ top: 40, bottom: 940, height: 900 }); // CHANGE
    bed.shape.node.getBoundingClientRect = () => ({ top: 280, bottom: 580, height: 300 }); // CHANGE
    bed.text.boundingBox = { x: 200, y: 220, width: 100, height: 20 }; // CHANGE
    Object.defineProperty(state.occupancy, 'offsetHeight', { value: 120 }); // CHANGE
    let panelTop = 300; entry.panel.getBoundingClientRect = () => ({ top: panelTop, bottom: panelTop + 400, height: 400 }); // CHANGE
    f.owner().show(f.crop); assert.equal(parseFloat(state.occupancy.style.top), 84); // CHANGE: header top 220 minus 120 px card and 16 px gap.
    panelTop = 200; f.owner().show(f.crop); assert.equal(parseFloat(state.occupancy.style.top), 24); // CHANGE: panel top 160 is now the higher obstacle.
    entry.panel.style.visibility = 'hidden'; f.owner().show(f.crop); assert.equal(parseFloat(state.occupancy.style.top), 84); // CHANGE
    entry.panel.style.visibility = ''; entry.panel.remove(); f.owner().show(f.crop); assert.equal(parseFloat(state.occupancy.style.top), 84); // CHANGE
    assert.equal(f.snapshot(), before); // CHANGE
}); // CHANGE

test('insufficient headroom pans only vertically on selection or resize and respects manual navigation', async t => { // CHANGE
    const f = fixture(t); // CHANGE
    const entryY = f.graph.view.translate.y, scale = f.graph.view.scale, before = f.snapshot(); // CHANGE
    f.graph.container.getBoundingClientRect = () => ({ top: 40, bottom: 940, height: 900 }); // CHANGE
    const shape = f.graph.view.getState(f.bed).shape.node; // CHANGE
    shape.getBoundingClientRect = () => { const top = 40 + 30 + (f.graph.view.translate.y - entryY) * scale; return { top, bottom: top + 300, height: 300 }; }; // CHANGE
    await f.openMode(); const state = f.owner().getSession(); Object.defineProperty(state.occupancy, 'offsetHeight', { value: 120 }); // CHANGE
    const entry = { ...f.root.TrellisSchedulerCanvas.captureViewport(f.graph) }; // CHANGE
    await waitFor(() => f.graph.view.translate.y > entryY && !state.revealing && !state.revealPending); // CHANGE
    assert.equal(f.graph.view.translate.y, entryY + 130 / scale); assert.equal(parseFloat(state.occupancy.style.top), 24); // CHANGE
    assert.equal(f.graph.view.scale, entry.scale); assert.equal(f.graph.view.translate.x, entry.x); assert.equal(f.graph.container.scrollLeft, entry.left); // CHANGE
    f.graph.container.dispatchEvent(new f.window.Event('wheel', { bubbles: true })); f.graph.view.scaleAndTranslate(scale, entry.x, entryY); // CHANGE
    await waitFor(() => parseFloat(state.occupancy.style.top) < 0); assert.equal(f.graph.view.translate.y, entryY); // CHANGE
    f.window.dispatchEvent(new f.window.Event('resize')); await waitFor(() => f.graph.view.translate.y > entryY && !state.revealing && !state.revealPending); // CHANGE
    assert.equal(parseFloat(state.occupancy.style.top), 24); assert.equal(f.snapshot(), before); assert.equal(f.undoManager.history.length, 0); // CHANGE
}); // CHANGE

test('normal selection shows full-bed occupancy without editing, fitting or changing authored XML', async t => {
    const f = fixture(t), before = f.snapshot(), view = { scale: f.graph.view.scale, x: f.graph.view.translate.x, y: f.graph.view.translate.y, left: f.graph.container.scrollLeft, top: f.graph.container.scrollTop };
    await f.openMode();
    assert.equal(f.owner().isActive(), false); assert.equal(f.editor(), null); // CHANGE
    assert.equal(f.graph.container.ownerDocument.querySelectorAll('[data-planting-id]').length, 2);
    assert.equal(f.snapshot(), before); assert.equal(f.undoManager.history.length, 0);
    assert.equal(f.graph.isCellMovable(f.bed), true); // CHANGE: browsing leaves native graph interactions enabled.
    f.graph.clearSelection(); await waitFor(() => !f.graph.container.ownerDocument.querySelector('.trellis-scheduling-canvas')); // CHANGE
    assert.equal(f.owner().isActive(), false);
    assert.deepEqual({ scale: f.graph.view.scale, x: f.graph.view.translate.x, y: f.graph.view.translate.y, left: f.graph.container.scrollLeft, top: f.graph.container.scrollTop }, view);
    assert.equal(f.snapshot(), before);
});

async function editCanvasPlanting(t, attrs = {}, patch = {}) {
    const f = fixture(t, { cropAttrs: attrs });
    Object.assign(f.plants[0], patch);
    await f.openMode();
    if (attrs.season_start_year) f.owner().show(f.bed, { year: Number(attrs.season_start_year) });
    f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="edit"]').click();
    await waitFor(() => f.editor() && !f.owner().getSession().loading);
    return { f, session: f.owner().getSession() };
}

test('docked window explanations stay below and picking a season restores the full row on dismissal', async t => {
    const f = fixture(t);
    Object.defineProperty(f.graph.container, 'clientWidth', { value: 792, configurable: true });
    let editor;
    f.root.Trellis = { ...f.root.Trellis, sharing: { registerEditor(config) {
        editor = config;
        return { active: () => true, acquire: async () => true, frozen: () => false, touch() {}, dispose() {} };
    } } };
    await f.openMode();
    const session = f.owner().getSession(), card = session.occupancy;
    card.querySelector('[data-planting-id="radish"] [data-scheduling-action="edit"]').click();
    await waitFor(() => f.editor() && !session.loading);
    const band = card.querySelector('.usl-scheduler-window-trigger');
    f.dispatch(band, 'mouseover');
    const explanation = f.editor().querySelector('[data-scheduler-window-popover]');
    assert.equal(parseFloat(explanation.style.top), session.workspace.occupancy.y + session.workspace.occupancy.height + 8);
    assert.equal(card.style.width, '744px');
    const draft = editor.capture();
    const season = (id, startISO, endISO) => ({ id, label: id, startISO, endISO, segments: [{ status:'compatible', startISO, endISO }] });
    draft.controls.filter(c => c.value === draft.formState.activeSowingSeasonId).forEach(c => { c.value = ''; });
    draft.formState.sowingSeasons = [season('spring','2026-02-01','2026-04-30'), season('autumn','2026-09-01','2026-12-31')];
    draft.formState.activeSowingSeasonId = 'autumn';
    await editor.restore(draft);
    assert.ok(!explanation.isConnected);
    const spring = card.querySelector('[data-scheduler-season-id="spring"]');
    spring.click();
    const picker = f.editor().querySelector('[data-scheduler-season-popover]');
    assert.equal(picker.dataset.timelineSide, 'right');
    assert.equal(card.style.width, '436px');
    assert.equal(spring.hasAttribute('data-timeline-active'), true);
    f.button('Close season picker', picker).click();
    assert.equal(card.style.width, '744px');
    assert.equal(spring.hasAttribute('data-timeline-active'), false);
    assert.equal(spring.ownerDocument.activeElement, spring);
});

test('canvas year shifts preserve dates, leap day, draft identity, rapid edits and cancellation', async t => {
    const { f, session } = await editCanvasPlanting(t, { season_start_year: '2028', sow_date: '2028-02-29', harvest_end: '2028-04-02' });
    const editor = f.editor(), year = session.occupancy.querySelector('input');
    f.button('Next season', session.occupancy).click();
    await waitFor(() => session.preview?.seasonYear === 2029);
    assert.equal(session.preview.startISO, '2029-02-28');
    assert.equal(session.occupancy.querySelector('input'), year);
    year.value = '2030'; f.dispatch(year, 'input');
    year.value = '2031'; f.dispatch(year, 'input');
    await waitFor(() => session.preview?.seasonYear === 2031);
    assert.equal(session.preview.startISO, '2031-02-28');
    assert.equal(f.editor(), editor);
    assert.equal(session.host.querySelector('.trellis-scheduling-choice'), null);
    assert.equal(f.crop.getAttribute('sow_date'), '2028-02-29');
    f.button('Cancel', editor.querySelector('.usl-scheduler-footer')).click();
    assert.equal(session.year, 2028);
});

test('Occupancy closes unapplied dates and resets the popover year and Restore baseline', async t => {
    const { f, session } = await editCanvasPlanting(t, { sow_date: '2026-04-10' });
    const popup = () => f.editor().querySelector('[data-scheduler-timing-popover=SOW]');
    const open = () => { if (!popup()) f.editor().querySelector('[data-usl-lifecycle-stage=SOW]').click(); };
    open();
    const first = popup(), day = first.querySelector('[data-date-part=day]');
    assert.equal(first.querySelector('[data-date-part=year]').textContent, '2026');
    assert.match(first.textContent, /Change the year in Occupancy/);
    day.value = '15'; f.dispatch(day, 'input');
    f.button('Next season', session.occupancy).click();
    await waitFor(() => session.preview?.seasonYear === 2027);
    assert.equal(first.isConnected, false);
    open();
    const date = popup().querySelector('input[type=date]');
    assert.equal(popup().querySelector('[data-date-part=year]').textContent, '2027');
    assert.equal(date.min, '2027-01-01');
    assert.equal(date.max, '2027-12-31');
    assert.equal(date.value, '2027-04-10');
    f.button('Next day', popup()).click();
    assert.equal(date.value, '2027-04-11');
    f.button('Restore', popup()).click();
    assert.equal(date.value, '2027-04-10');
    f.button('Cancel', popup()).click();
    f.button('Cancel', f.editor().querySelector('.usl-scheduler-footer')).click();
});

test('canvas year shifts keep the transplant date and lead, with warnings on T', async t => {
    const { f, session } = await editCanvasPlanting(t, { method_id:'transplant.indoor', method_category_id:'transplant', transplant_date:'2026-10-24' }, { days_transplant:7, quality_temp_max_c:0 });
    await waitFor(() => f.editor().querySelector('[data-scheduler-timing-popover=TRANSPLANT]'));
    assert.equal(f.editor().querySelector('[data-scheduler-timing-popover=TRANSPLANT] [data-date-part=year]').textContent, '2026');
    assert.equal(f.editor().querySelector('[data-usl-lifecycle-stage=TRANSPLANT]').dataset.dateSeverity, 'warning');
    await session.editor.bridge.changeYear(2027);
    assert.equal(session.preview.startISO, '2027-10-24');
    assert.equal(session.preview.result.rows[0].sow, '2027-10-17');
    assert.equal(session.preview.result.rows[0].trans, '2027-10-24');
});

test('canvas date issues open once, survive redraw, clear and reopen when they recur', async t => {
    const { f, session } = await editCanvasPlanting(t, {}, { quality_temp_max_c:0 });
    const popup = () => f.editor().querySelector('[data-scheduler-timing-popover=SOW]');
    const marker = () => f.editor().querySelector('[data-usl-lifecycle-stage=SOW]');
    await waitFor(popup);
    assert.match(popup().textContent, /Heat may reduce crop quality/);
    assert.match(marker().getAttribute('aria-label'), /Heat may reduce crop quality/);
    const calendar = popup().querySelector('input[type=date]');
    calendar.value = '2026-10-20';
    f.dispatch(calendar, 'input');
    await waitFor(() => marker().getAttribute('aria-label').includes('20, 2026'));
    assert.match(popup().textContent, /Heat may reduce crop quality/);
    assert.equal(session.preview.startISO, '2026-10-17');
    popup().querySelector('[aria-label="Close timing editor"]').click();
    session.editor.bridge.refresh();
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(popup(), null);
    assert.equal(marker().dataset.dateSeverity, 'warning');
    f.plants[0].quality_temp_max_c = 50;
    await session.editor.bridge.changeYear(2027);
    assert.equal(marker().dataset.dateSeverity, undefined);
    f.plants[0].quality_temp_max_c = 0;
    await session.editor.bridge.changeYear(2028);
    await waitFor(popup);
    assert.equal(f.editor().querySelectorAll('[data-scheduler-timing-popover]').length, 1);
});

test('canvas date issues prioritize blocking diagnostics and retain the shifted date', async t => {
    const { f, session } = await editCanvasPlanting(t);
    Object.assign(f.plants[0], { quality_temp_max_c:0, quality_heat_policy:'block', days_germ:1, establishment_temp_max_c:0 });
    await session.editor.bridge.changeYear(2027);
    assert.equal(session.preview.startISO, '2027-10-17');
    const marker = f.editor().querySelector('[data-usl-lifecycle-stage=SOW]');
    if (marker) {
        assert.equal(marker.dataset.dateSeverity, 'block');
        assert.match(marker.getAttribute('aria-label'), /Blocking issue/);
        await waitFor(() => f.editor().querySelector('[data-scheduler-timing-popover=SOW]'));
        const list = f.editor().querySelector('.usl-scheduler-date-issues');
        assert.match(list.textContent, /Heat may reduce crop quality/);
        assert.match(list.textContent, /Heat risk during establishment/);
    } else {
        assert.match(session.occupancy.querySelector('[data-scheduler-date-notice]').textContent, /heat|season/i);
    }
    f.button('Save', f.editor()).click();
    await waitFor(() => f.editor()?.querySelector('[role="alert"]')?.textContent.includes('Scheduling error'));
    assert.equal(f.crop.getAttribute('sow_date'), '2026-10-17');
});

test('canvas date issues fall back to Occupancy when no start marker can be drawn', async t => {
    const { f, session } = await editCanvasPlanting(t, { sow_date:'' }, { quality_temp_max_c:0, quality_heat_policy:'block' });
    assert.equal(f.editor().querySelector('[data-usl-lifecycle-stage=SOW]'), null);
    assert.match(session.occupancy.querySelector('[data-scheduler-date-notice]').textContent, /No feasible.*season year/);
});

test('canvas year shifts both perennial lifespan endpoints', async t => {
    const { f, session } = await editCanvasPlanting(t, { season_start_year:'2020', perennial:'1', sow_date:'', lifespan_start:'2020-04-05', lifespan_end:'2030-04-05' }, { annual:0, perennial:1, lifespan_years:10 });
    assert.equal(session.preview.startISO, '2020-04-05');
    await session.editor.bridge.changeYear(2022);
    assert.equal(session.preview.startISO, '2022-04-05');
    assert.equal(session.preview.endISO, '2032-04-05');
    f.button('Save', f.editor()).click();
    await waitFor(() => !f.editor() || f.editor().textContent.includes('Scheduling error'));
    assert.equal(f.crop.getAttribute('lifespan_start'), '2022-04-05');
    assert.equal(f.crop.getAttribute('lifespan_end'), '2032-04-05');
});

test('native edit and Tasks/Spacing share a retained draft and cancel returns to occupancy', async t => {
    const f = fixture(t, { cropAttrs: { plant_abbr: 'OLD' } }); // CHANGE
    f.plants[0].abbr = 'RAD'; f.basil.setAttribute('plant_abbr', 'BAS'); // NEW
    const before = f.snapshot(); await f.openMode(); // CHANGE
    f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="edit"]').click();
    await waitFor(() => f.editor() && !f.owner().getSession().loading);
    assert.equal(f.editor().querySelectorAll('.trellis-scheduling-column').length, 1);
    assert.ok(f.graph.container.ownerDocument.querySelector('.trellis-scheduling-expanded [data-scheduler-timeline]'));
    const input = f.editor().querySelector('[aria-label="Season start year"]');
    assert.ok(input.closest('.trellis-scheduling-year'));
    assert.equal(f.editor().querySelector('.usl-scheduler-summary, .usl-scheduler-context, [data-scheduler-summary-field], [data-scheduler-bed-context]'), null);
    assert.equal(f.editor().querySelectorAll('.trellis-scheduling-year input').length, 1);
    f.button('Tasks', f.editor()).click(); assert.equal(f.editor().querySelector('.usl-scheduler-body').firstChild, f.owner().getSession().editor.bridge.tasks); // CHANGE
    f.button('Spacing', f.editor()).click(); await waitFor(() => f.editor().querySelector('.manual-link-spacing-editor')); // CHANGE
    const preview = f.owner().getSession().layout.rows; // NEW
    assert.equal(preview.find(row => row.cellId === 'radish').groupPreview.abbr, 'RAD'); // NEW
    assert.equal(preview.find(row => row.cellId === 'basil').groupPreview.abbr, 'BAS'); // NEW
    f.button('Schedule', f.editor()).click(); assert.equal(f.editor().querySelector('[aria-label="Season start year"]'), input);
    f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] .trellis-scheduling-label button').click(); await new Promise(resolve => setImmediate(resolve)); assert.equal(f.graph.container.ownerDocument.querySelector('.trellis-scheduling-choice'), null); assert.equal(f.editor().querySelector('[aria-label="Season start year"]'), input); // CHANGE: selecting the active preview preserves its native draft.
    f.button('Cancel', f.editor()).click(); assert.equal(f.editor(), null); assert.equal(f.owner().isActive(), false); // CHANGE
    assert.equal(f.snapshot(), before);
});

test('native Save closes editing, restores the viewport, and is one complete undoable planting/task operation', async t => {
    const f = fixture(t); await f.openMode();
    f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="edit"]').click();
    await waitFor(() => f.editor() && !f.owner().getSession().loading);
    const before = f.snapshot(), frame = f.crop.getGeometry().clone(), viewport = { ...f.owner().getSession().entry }; f.undoManager.clear(); // CHANGE // CHANGE
    f.button('Save', f.editor()).click();
    await waitFor(() => !f.editor() || f.graph.container.ownerDocument.querySelector('[role="alert"]')?.textContent.includes('Scheduling error'));
    assert.equal(f.editor(), null, f.editor()?.querySelector('[role="alert"]')?.textContent || f.owner().getSession().notice.textContent); // CHANGE
    assert.equal(f.owner().isActive(), false); assert.equal(f.undoManager.history.length, 1); // CHANGE
    assert.deepEqual({ ...f.root.TrellisSchedulerCanvas.captureViewport(f.graph) }, viewport); // CHANGE
    assert.equal(f.crop.getGeometry().width, frame.width); assert.equal(f.crop.getGeometry().height, frame.height); // CHANGE: the reviewed footprint is not replaced by a second automatic bed fit.
    const saved = f.snapshot(); assert.notEqual(saved, before);
    f.history('undo'); await waitFor(() => f.snapshot() === before);
    f.history('redo'); await waitFor(() => f.snapshot() === saved);
});

test('unbedded cluster uses its real footprint and excludes separated same-garden plantings', async t => {
    const f = fixture(t); f.graph.getModel().setGeometry(f.crop, new f.window.mxGeometry(700, 700, 80, 100)); f.graph.getModel().setGeometry(f.basil, new f.window.mxGeometry(710, 710, 80, 100));
    const other = f.planting('separate', {}, 1100, 1100); f.undoManager.clear(); const before = f.snapshot();
    await f.openMode(f.crop);
    const state = f.owner().getSession(); assert.equal(state.context.scope, 'cluster'); assert.equal(state.context.bed, null);
    assert.deepEqual(Array.from(state.context.items, item => item.cellId).sort(), ['basil', 'radish']);
    assert.ok(!state.context.items.some(item => item.cellId === other.id)); assert.match(state.notice.textContent, /capacity is unavailable/);
    assert.equal(f.snapshot(), before);
});

test('incompatible overlap remains a draft until explicitly acknowledged', async t => {
    const f = fixture(t); f.state.relationships[0].rating = -1; await f.openMode();
    f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="edit"]').click();
    await waitFor(() => f.editor() && !f.owner().getSession().loading); const before = f.snapshot();
    f.button('Save', f.editor()).click(); await waitFor(() => f.graph.container.ownerDocument.querySelector('.trellis-scheduling-choice'));
    assert.match(f.graph.container.ownerDocument.querySelector('.trellis-scheduling-choice').textContent, /incompatible overlap/);
    assert.equal(f.snapshot(), before); f.button('Keep editing').click(); await waitFor(() => !f.owner().getSession().editor.bridge.root.querySelector('.trellis-scheduling-choice'));
    assert.ok(f.editor()); assert.equal(f.snapshot(), before);
});

test('bed scheduling uses garden creation rights and rechecks a revoked grant on click', async t => { // NEW
    const f = fixture(t); f.graph.removeCells([f.crop, f.basil]); let allowed = true; // NEW
    f.graph.__trellisUsers = { isEnabled: () => true, canEditCell: () => false, canManagePlanting: () => false, // NEW
        getBedSchedulingDecision(bed) { assert.equal(bed, f.bed); return { allowed, reason: allowed ? '' : 'Garden planting access revoked.' }; } }; // NEW
    await f.openMode(); const before = f.snapshot(), button = f.button('Schedule Planting'); // NEW
    assert.equal(button.disabled, false); allowed = false; button.click(); // NEW
    await waitFor(() => f.owner().getSession().notice.textContent.includes('Garden planting access revoked.')); // NEW
    assert.equal(f.editor(), null); assert.equal(f.snapshot(), before); f.owner().show(f.bed); // NEW
    assert.equal(f.button('Schedule Planting').disabled, true); assert.equal(f.button('Schedule Planting').title, 'Garden planting access revoked.'); // NEW
}); // NEW
test('bed creation rechecks authority at Save and preserves the denied draft', async t => { // NEW
    const f = fixture(t); f.graph.removeCells([f.crop, f.basil]); await f.openMode(); // NEW
    const before = f.snapshot(); f.button('Schedule Planting').click(); await waitFor(() => f.editor() && !f.owner().getSession().loading); // NEW
    const editor = f.editor(); f.graph.__trellisUsers = { getBedSchedulingDecision: () => ({ allowed: false, reason: 'Permission revoked while editing.' }) }; // NEW
    f.button('Save', editor).click(); await waitFor(() => editor.textContent.includes('Permission revoked while editing.')); // NEW
    assert.equal(f.editor(), editor); assert.equal(f.snapshot(), before); assert.equal(f.state.taskCalls, 0); // NEW
    await assert.rejects(f.scheduler.openBedScheduleDialog(f.ui, f.bed), /Permission revoked while editing/); // NEW
}); // NEW
test('empty-bed creation previews without provisional cells and Save creates one undoable planting', async t => {
    const f = fixture(t); f.graph.removeCells([f.crop, f.basil]); f.undoManager.clear(); await f.openMode(); const before = f.snapshot();
    f.button('Schedule Planting').click(); await waitFor(() => f.editor() && !f.owner().getSession().loading);
    assert.equal(f.snapshot(), before); assert.ok(f.graph.container.ownerDocument.querySelector('[data-planting-id="__scheduler_draft"]'));
    assert.ok(f.graph.container.ownerDocument.querySelector('[data-planting-preview-owner]'), 'real tiler preview is drawn for an empty bed');
    f.button('Save', f.editor()).click(); await waitFor(() => !f.editor() || f.editor().querySelector('[role="alert"]')?.textContent.includes('Scheduling error'));
    assert.equal(f.editor(), null, f.editor()?.querySelector('[role="alert"]')?.textContent);
    assert.equal(f.owner().getSession().context.items.length, 1); assert.equal(f.undoManager.history.length, 1);
    const id = f.owner().getSession().selectedId; // NEW
    assertPlantingSlots(f.graph.model.getCell(id), 100); // NEW
    assert.equal(f.ui.getXmlFileData().querySelectorAll('[plant_tiler="1"]').length, 100); // NEW
    f.history('undo'); await waitFor(() => f.snapshot() === before);
    f.history('redo'); await waitFor(() => f.graph.model.getCell(id)); // NEW
    assertPlantingSlots(f.graph.model.getCell(id), 100); // NEW
});

test('scheduler preview follows the selected crop and saves six distinct Kale positions', async t => { // NEW
    const f = fixture(t); f.graph.removeCells([f.crop, f.basil]); // NEW
    for (const plant of f.plants) Object.assign(plant, { abbr: plant.plant_name.slice(0, 3).toUpperCase(), spacing_x_cm: 45, spacing_y_cm: 60, spacing_cm: 45, veg_diameter_cm: 60, allowed_overhang_pct: 30 }); // NEW
    Object.assign(f.plants[0], { plant_name: 'Kale', abbr: 'KAL' }); // NEW
    f.graph.model.setGeometry(f.bed, new f.window.mxGeometry(95, 40, 90, 180)); // NEW
    await f.openMode(); const before = f.snapshot(); // NEW
    f.button('Schedule Planting').click(); await waitFor(() => f.editor() && !f.owner().getSession().loading); // NEW
    const dots = () => Array.from(f.graph.container.ownerDocument.querySelectorAll('.manual-link-spacing-preview-plant')); // NEW
    const picker = Array.from(f.editor().querySelectorAll('select')).find(select => Array.from(select.options).some(option => option.textContent.includes('Kale'))); // NEW
    assert.ok(picker); // NEW
    for (const plant of [f.plants[1], f.plants[0]]) { // NEW
        picker.value = String(plant.plant_id); f.dispatch(picker, 'change'); // NEW
        await waitFor(() => String(f.owner().getSession().preview?.plantId) === picker.value && dots().length && dots().every(dot => dot.textContent === plant.abbr)); // NEW
    } // NEW
    assert.equal(f.snapshot(), before); // NEW
    f.button('Save', f.editor()).click(); await waitFor(() => !f.editor() || f.editor().textContent.includes('Scheduling error')); // NEW
    assert.equal(f.editor(), null, f.editor()?.querySelector('[role="alert"]')?.textContent); // NEW
    const saved = f.graph.model.getCell(f.owner().getSession().selectedId); // NEW
    assertPlantingSlots(saved, 6); // NEW
    assert.ok(saved.children.every(tile => tile.getAttribute('label') === 'KAL')); // NEW
}); // NEW

test('scheduler keeps user deletion locked and rolls back a partial removal denied by the underlying policy', async t => { // NEW
    const f = fixture(t), graph = f.graph; // NEW
    graph.removeCells([f.basil]); f.tiler.retileGroup(graph, f.crop); // NEW
    const first = f.crop.getChildAt(0), allowed = graph.isCellDeletable; // NEW
    let denied = 0; // NEW
    graph.isCellDeletable = function (cell) { // NEW
        if (cell === first) { denied++; return false; } // NEW
        return allowed.apply(this, arguments); // NEW
    }; // NEW
    await f.openMode(f.crop); f.undoManager.clear(); const before = f.snapshot(); // NEW
    f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="edit"]').click(); // NEW
    await waitFor(() => f.editor() && !f.owner().getSession().loading); // NEW
    assert.equal(graph.isCellDeletable(first), false); assert.equal(denied, 0); // NEW
    assert.equal(graph.isCellDeletable(f.crop), false); // NEW
    const remove = graph.removeCells; // NEW
    graph.removeCells = function (cells) { // NEW
        assert.equal(graph.isCellDeletable(f.bed), false); // NEW
        assert.equal(graph.isCellMovable(first), false); // NEW
        return remove.apply(this, arguments); // NEW
    }; // NEW
    f.button('Save', f.editor()).click(); // NEW
    await waitFor(() => !f.editor() || f.editor().textContent.includes('Could not replace the planting layout')); // NEW
    assert.ok(f.editor()); assert.ok(denied > 0); // NEW
    assert.equal(graph.__trellisPlantingGroup.isRemovingLayoutChild(first), false); // NEW
    assert.equal(graph.isCellDeletable(f.crop.getChildAt(1)), false); // NEW
    assert.equal(f.snapshot(), before); assert.equal(f.undoManager.history.length, 0); assert.equal(f.state.taskCalls, 0); // NEW
}); // NEW

test('before suggests a computed predecessor while allowing all crop choices and future date edits', async t => {
    const f = fixture(t); await f.openMode(); const before = f.snapshot();
    f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="before"]').click();
    await waitFor(() => f.editor() && !f.owner().getSession().loading);
    const draft = f.owner().getSession().preview; assert.ok(draft.endISO <= '2026-10-17', JSON.stringify(draft.result));
    assert.equal(f.owner().getSession().layout.rows.find(row => row.proposed).groupPreview.abbr, '?'); // NEW: the fixture has no crop abbreviation.
    assert.equal(f.snapshot(), before); assert.equal(f.owner().getSession().context.items.length, 2);
    f.button('Cancel', f.editor()).click(); assert.equal(f.snapshot(), before);
});

async function openBeforeDraft(t, { attrs = {}, setup } = {}) {
    const f = fixture(t, { cropAttrs: attrs });
    f.graph.removeCells([f.basil]);
    setup?.(f);
    await f.openMode();
    f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="before"]').click();
    await waitFor(() => f.editor() && !f.owner().getSession().loading);
    const session = f.owner().getSession(), picker = f.editor().querySelector('.usl-crop-combobox select');
    const start = () => Array.from(f.editor().querySelectorAll('input[type=date]')).find(node => node.parentNode.textContent.includes('Sow date:'));
    const harvest = () => Array.from(f.editor().querySelectorAll('input[type=number]')).find(node => node.parentNode.textContent.includes('Harvest window'));
    const saved = () => Object.values(f.graph.model.cells).find(cell => cell.getAttribute?.('derived_mode') === 'turnover');
    return { f, session, picker, start, harvest, saved };
}

test('Before uses proposed crop defaults through selection, save, undo, redo and reopen', async t => {
    const { f, session, picker, saved } = await openBeforeDraft(t, {
        attrs: { harvest_window_days: '30', method_category_id: 'transplant', method_id: 'transplant.indoor',
            transplant_date: '2026-10-17', sow_date: '2026-10-10', days_transplant_override: '7' },
        setup(f) { f.plants[1].quality_temp_max_c = 0; }
    });
    assert.equal(picker.value, '5', 'Carrot wins over a warning on Basil');
    assert.equal(session.preview.startISO, '2026-09-16');
    assert.equal(session.preview.endISO, '2026-10-17');
    assert.equal(session.preview.result.rows[0].method, 'direct_sow.field');
    assert.match(picker.selectedOptions[0].textContent, /No gap.*2026-10-17/);
    picker.value = '3'; f.dispatch(picker, 'change');
    await waitFor(() => session.preview?.result?.rows?.[0]?.plant === 'Lettuce');
    const before = f.snapshot(); f.undoManager.clear();
    f.button('Save', f.editor()).click(); await waitFor(() => !f.editor());
    const id = saved().id;
    assert.equal(saved().getAttribute('harvest_window_days'), '7');
    assert.equal(saved().getAttribute('harvest_end'), '2026-10-17');
    assert.equal(saved().getAttribute('turnover_gap_days'), '0');
    assert.equal(f.crop.getAttribute('harvest_window_days'), '30');
    f.history('undo'); await waitFor(() => f.snapshot() === before);
    f.history('redo'); await waitFor(() => f.graph.model.getCell(id));
    await f.openMode(saved());
    f.graph.container.ownerDocument.querySelector('[data-planting-id="' + id + '"] [data-scheduling-action="edit"]').click();
    await waitFor(() => f.editor() && !f.owner().getSession().loading);
    assert.equal(f.owner().getSession().preview.endISO, '2026-10-17');
    assert.equal(f.editor().querySelector('.usl-crop-combobox select').value, '3');
});

test('Before refits changed harvest duration until manual entry, then confirms a compatible overlap', async t => {
    const { f, session, start, harvest, saved } = await openBeforeDraft(t);
    harvest().value = '14'; f.dispatch(harvest(), 'input');
    await waitFor(() => session.preview?.startISO === '2026-09-09');
    assert.equal(session.preview.endISO, '2026-10-17');
    start().value = '2026-09-20'; f.dispatch(start(), 'input');
    await waitFor(() => session.preview.startISO === '2026-09-20');
    harvest().value = '7'; f.dispatch(harvest(), 'input');
    await waitFor(() => session.preview.endISO === '2026-10-21');
    assert.equal(session.preview.startISO, '2026-09-20');
    assert.match(f.editor().querySelector('[data-scheduler-turnover]').textContent, /4 days/);
    const before = f.snapshot();
    f.button('Save', f.editor()).click(); await waitFor(() => f.button('Keep editing'));
    f.button('Keep editing').click(); await waitFor(() => !f.button('Keep editing'));
    assert.equal(f.snapshot(), before);
    f.button('Save', f.editor()).click(); await waitFor(() => f.button('Save with overlap'));
    f.button('Save with overlap').click(); await waitFor(() => !f.editor());
    assert.equal(saved().getAttribute('turnover_gap_days'), '-4');
});

test('Companion keeps unknown and caution choices and updates the visible offline source', async t => {
    const f = fixture(t);
    f.state.relationships = [
        {relation_id:21, source_plant_id:2, companion_plant_id:1, rating:0, companion_type:'caution',
            summary:'Avoid crowding in shallow beds.', source_note:'Garden trial', source_url:'https://example.org/trial'},
        {relation_id:22, source_plant_id:1, companion_plant_id:3, rating:1, companion_type:'space',
            summary:'Clear early greens before the canopy fills.', source_note:'Extension', source_url:'https://example.org/guide'}
    ];
    await f.openMode();
    f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="companion"]').click();
    await waitFor(() => f.editor() && !f.owner().getSession().loading);
    const picker = f.editor().querySelector('.usl-crop-combobox select');
    assert.equal(picker.value, '3');
    assert.match(f.editor().querySelector('[data-companion-guidance="beneficial"]').textContent, /Clear early greens/);
    assert.doesNotMatch(picker.selectedOptions[0].textContent, /same day/);
    picker.value = '2';
    f.dispatch(picker, 'change');
    await waitFor(() => f.editor().querySelector('[data-companion-guidance="caution"]'));
    assert.equal(f.editor().querySelector('[data-companion-guidance] a').href, 'https://example.org/trial');
    assert.match(f.editor().textContent, /Avoid crowding/);
    picker.value = '4';
    f.dispatch(picker, 'change');
    await waitFor(() => f.editor().querySelector('[data-companion-guidance="unknown"]'));
    assert.equal(f.editor().querySelector('[data-companion-guidance] a'), null);
});

test('Companion opens the beneficial crop and applies its source-relative recommendation', async t => {
    const f = fixture(t);
    f.state.relationships = [
        { relation_id: 21, source_plant_id: 1, companion_plant_id: 2, start_offset_days: 0, rating: -1 },
        { relation_id: 22, source_plant_id: 1, companion_plant_id: 3, start_offset_days: -7, rating: 1 }
    ];
    await f.openMode();
    f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="companion"]').click();
    await waitFor(() => f.editor() && !f.owner().getSession().loading);
    const picker = f.editor().querySelector('.usl-crop-combobox select');
    assert.equal(picker.value, '3');
    assert.match(picker.selectedOptions[0].textContent, /beneficial.*-7d/);
    assert.equal(f.owner().getSession().preview.startISO, '2026-10-10');
    picker.value = '2'; f.dispatch(picker, 'change');
    await waitFor(() => f.owner().getSession().preview?.startISO === '2026-10-17');
    assert.equal(picker.value, '2');
});

test('After searches forward from the source release date, including nursery lead and a manual year change', async t => {
    const f = fixture(t, { cropAttrs: { sow_date: '2025-12-01', harvest_end: '2026-01-02' } });
    for (const plant of f.plants) Object.assign(plant, { days_transplant: 7,
        default_planting_method: 'transplant.indoor', default_planting_method_category: 'transplant' });
    await f.openMode();
    f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="after"]').click();
    await waitFor(() => f.editor() && !f.owner().getSession().loading);
    const session = f.owner().getSession();
    assert.equal(session.preview.startISO, '2026-01-08');
    assert.equal(session.preview.result.rows[0].sow, '2026-01-01');
    const picker = f.editor().querySelector('.usl-crop-combobox select');
    assert.match(picker.selectedOptions[0].textContent, /Transplant 2026-01-08.*6d gap/);
    await session.editor.bridge.changeYear(2027);
    assert.equal(session.preview.startISO, '2027-01-08');
    picker.value = '3'; f.dispatch(picker, 'change');
    await waitFor(() => session.preview?.result?.rows?.[0]?.plant === 'Lettuce');
    assert.equal(session.preview.startISO, '2027-01-08');
});

test('Before reports missing thermal data without suggesting the day before the source', async t => {
    const { f, picker, session } = await openBeforeDraft(t, { setup(f) { f.plants[1].gdd_to_maturity = null; } });
    assert.notEqual(picker.value, '2');
    picker.value = '2'; f.dispatch(picker, 'change');
    await waitFor(() => !f.editor().querySelector('[aria-label="Choose a manual planting date"]').hidden);
    assert.match(f.editor().querySelector('[data-scheduler-turnover]').textContent, /manual date/);
    assert.equal(session.preview.startISO, '');
    picker.value = '3'; f.dispatch(picker, 'change');
    await waitFor(() => session.preview?.result?.rows?.[0]?.plant === 'Lettuce');
    assert.equal(session.preview.endISO, '2026-10-17');
});

test('guarded editor dismissal offers keep/discard and restores the entry viewport', async t => { // CHANGE
    const f = fixture(t); await f.openMode(); // CHANGE
    f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="edit"]').click(); await waitFor(() => f.editor() && !f.owner().getSession().loading);
    const entry = { ...f.owner().getSession().entry }, year = f.editor().querySelector('[aria-label="Season start year"]'); year.value = '2027'; f.dispatch(year, 'change');
    void f.owner().close(); await waitFor(() => f.graph.container.ownerDocument.querySelector('.trellis-scheduling-choice'));
    f.button('Keep editing').click(); assert.ok(f.editor()); assert.equal(f.owner().isActive(), true);
    void f.owner().close(); await waitFor(() => f.graph.container.ownerDocument.querySelector('.trellis-scheduling-choice'));
    f.button('Discard and continue').click(); await waitFor(() => !f.owner().isActive());
    assert.deepEqual({ scale: f.graph.view.scale, x: f.graph.view.translate.x, y: f.graph.view.translate.y, left: f.graph.container.scrollLeft, top: f.graph.container.scrollTop }, entry);
});

test('workspace reserves actual content, mirrors and stacks at 824 CSS pixels', () => {
    const root = {}; vm.runInNewContext(source, { window: root });
    const { workspaceLayout } = root.TrellisSchedulerCanvas;
    for (const width of [480, 823, 824, 1050, 1440, 2000]) {
        const left = workspaceLayout(width, 1000, 76, 'left', 140);
        const right = workspaceLayout(width, 1000, 76, 'right', 140);
        assert.equal(left.stacked, width < 824);
        assert.equal(left.occupancy.height, 140);
        assert.equal(left.occupancy.width, left.preview.width);
        assert.equal(left.preview.x, left.occupancy.x);
        assert.equal(left.preview.y + left.preview.height, 976);
        assert.equal(right.scheduler.x + right.scheduler.width, width - 24);
        assert.equal(right.preview.x, 24);
        if (left.stacked) {
            assert.equal(left.scheduler.width, left.occupancy.width);
            assert.equal(left.scheduler.y, 232);
        } else {
            assert.equal(left.preview.y, 232);
            assert.equal(left.scheduler.height, 900);
            assert.equal(left.scheduler.x + left.scheduler.width + 16, left.preview.x);
        }
    }
    const wide = workspaceLayout(1800, 1000, 76, 'left', 450);
    assert.ok(wide.occupancy.width > 680);
    assert.equal(wide.occupancy.height, 288);
});

test('timeline popovers split only the top row when both panels fit', () => {
    const root = {}; vm.runInNewContext(source, { window: root });
    const { workspaceLayout } = root.TrellisSchedulerCanvas;
    for (const width of [480, 735, 736, 792, 823, 824, 1280]) {
        for (const side of ['left', 'right']) {
            const base = workspaceLayout(width, 960, 56, side, 190);
            assert.equal(base.popover.y, base.occupancy.y + base.occupancy.height + 8);
            const { occupancy, popover, preview, scheduler } = workspaceLayout(width, 960, 56, side, 190, side);
            assert.deepEqual(preview, base.preview);
            assert.deepEqual(scheduler, base.scheduler);
            if (width >= 736 && width < 824) {
                assert.equal(popover.side, side);
                assert.equal(popover.width, 300);
                assert.equal(popover.y, occupancy.y);
                assert.equal(occupancy.width, width - 356);
                assert.equal(side === 'left' ? occupancy.x - popover.x - popover.width : popover.x - occupancy.x - occupancy.width, 8);
            } else {
                assert.deepEqual(occupancy, base.occupancy);
                assert.deepEqual(popover, base.popover);
            }
        }
    }
});

test('centered zoom fits asymmetric beds and clamps each axis independently', () => {
    const root = {}; vm.runInNewContext(source, { window: root });
    const { focusedView } = root.TrellisSchedulerCanvas;
    const preview = {x: 500,y: 260,width: 800,height: 400};
    const bounds = {x: 100,y: 100,width: 1000,height: 100}, focus = {x: 300,y: 150};
    const pose = (relative, x=0, y=0) => focusedView(bounds,focus,preview,relative,{x,y});
    const start = pose(.001,100,100);
    assert.equal(start.scale, .5);
    assert.equal(start.pan.x, 0);
    assert.equal(start.pan.y, 0);
    for (const ratio of [1,2,5]) {
        const v = pose(ratio);
        assert.equal(v.offsetX + v.scale * focus.x,900);
        assert.equal(v.offsetY + v.scale * focus.y,460);
    }
    const far = pose(3,-100000,10000);
    assert.equal(far.offsetX + 1100 * far.scale,1300);
    assert.equal(far.pan.y,0);
    assert.equal(pose(8,100000).offsetX + 100 * pose(8).scale,500);
    assert.equal(pose(9999).scale,160);
});

test('cancel restores the pre-edit selection and navigation after zoom and a side switch', async t => {
    const f = fixture(t); await f.openMode(f.bed);
    const original = f.graph.zoom, state = f.owner().getSession();
    await f.owner().open(f.crop,{action:'edit'});
    assert.equal(f.graph.getSelectionCell(), f.crop);
    assert.equal(state.host.parentNode, f.window.document.body);
    f.graph.zoom(2);
    assert.equal(state.focus.relative,2);
    f.button('Move scheduler to the other side').click();
    await waitFor(()=>state.side==='right');
    assert.equal(state.focus.relative,2);
    f.button('Cancel', f.editor().querySelector('.usl-scheduler-footer')).click();
    await waitFor(()=>!state.editing);
    assert.equal(f.graph.getSelectionCell(), f.bed);
    assert.equal(f.graph.zoom,original);
    assert.equal(state.host.parentNode, f.graph.container);
});

test('fit reserves column space and camera animates native intermediate scales without model edits', () => {
    const callbacks = [], values = [], graph = { view: { scale: 1, translate: { x: 0, y: 0 }, scaleAndTranslate(scale, x, y) { this.scale = scale; this.translate = { x, y }; values.push(scale); } }, container: { scrollLeft: 10, scrollTop: 20 } };
    const fakeWindow = { requestAnimationFrame: callback => { callbacks.push(callback); return callbacks.length; }, cancelAnimationFrame() {} };
    const root = {}; vm.runInNewContext(source, { window: root });
    const target = root.TrellisSchedulerCanvas.fitViewport({ x: 200, y: 200, width: 300, height: 300 }, 1280, 900, 200, false, 'left', 600, { x: 0, y: 0 });
    assert.ok(target.scale > 0); const camera = root.TrellisSchedulerCanvas.createCamera(graph, fakeWindow);
    camera.move({ scale: 2, x: 10, y: 20, left: 30, top: 40 }); callbacks.shift()(0); callbacks.shift()(250); assert.ok(values.some(value => value > 1 && value < 2)); callbacks.shift()(500);
    assert.equal(graph.view.scale, 2); assert.equal(graph.container.scrollLeft, 30); assert.equal(graph.container.scrollTop, 40);
    camera.move({ scale: 3, x: 10, y: 20, left: 30, top: 40 }); const stale = callbacks.shift(); camera.cancel(); stale(1000); assert.equal(graph.view.scale, 2);
});

test('camera preserves screen offsets when the shell normalizes translation on every frame', () => { // CHANGE
    const root = {}; vm.runInNewContext(source, { window: root }); // CHANGE
    const api = root.TrellisSchedulerCanvas, width = 1280, height = 900; // CHANGE
    const offset = view => [view.scale * view.x - view.left, view.scale * view.y - view.top]; // CHANGE
    const assertOffset = (actual, expected, message) => offset(actual).forEach((value, index) => assert.ok(Math.abs(value - offset(expected)[index]) < 1e-8, message || 'camera preserves the requested screen position')); // CHANGE
    for (const reduced of [false, true]) { // CHANGE
        const callbacks = [], graph = { container: { scrollLeft: 100, scrollTop: 120 }, view: { scale: .75, translate: { x: 1661, y: 1155 }, // CHANGE
            scaleAndTranslate(scale) { this.scale = scale; this.translate = { x: Math.round((width - 34) / scale), y: Math.round((height - 34) / scale) }; } } }; // CHANGE
        const camera = api.createCamera(graph, { matchMedia: () => ({ matches: reduced }), requestAnimationFrame: fn => { callbacks.push(fn); return callbacks.length; }, cancelAnimationFrame() {} }); // CHANGE
        const initial = api.captureViewport(graph), bounds = { x: 200, y: 200, width: 300, height: 300 }; // CHANGE
        const target = api.fitViewport(bounds, width, height, 200, false, 'left', 600, initial); // CHANGE
        let completed = 0; camera.move(target, () => completed++); // CHANGE
        if (!reduced) { // CHANGE
            callbacks.shift()(0); assertOffset(api.captureViewport(graph), initial); // CHANGE
            callbacks.shift()(250); // CHANGE
            const midpoint = {}; for (const key of Object.keys(initial)) midpoint[key] = (initial[key] + target[key]) / 2; // CHANGE
            assertOffset(api.captureViewport(graph), midpoint); callbacks.shift()(500); // CHANGE
        } // CHANGE
        assertOffset(api.captureViewport(graph), target); assert.equal(completed, 1); // CHANGE
        assert.notEqual(graph.view.translate.x, target.x, 'the requested translation was replaced'); // CHANGE
        const repeated = api.fitViewport(bounds, width, height, 200, false, 'left', 600, api.captureViewport(graph)); // CHANGE
        camera.move(repeated); if (!reduced) { callbacks.shift()(600); callbacks.shift()(1100); } // CHANGE
        assertOffset(api.captureViewport(graph), target, 'a repeated fit must not correct the first fit'); // CHANGE
        if (!reduced) { // CHANGE
            camera.move({ ...target, scale: 3 }, () => completed++); const stale = callbacks.shift(); camera.cancel(); // CHANGE
            const cancelled = api.captureViewport(graph); stale(1200); // CHANGE
            assert.deepEqual(api.captureViewport(graph), cancelled); assert.equal(completed, 1); // CHANGE
        } // CHANGE
        camera.apply(initial); assertOffset(api.captureViewport(graph), initial, 'restoration preserves the logical viewport'); // CHANGE
    } // CHANGE
}); // CHANGE

test('confirmed incompatible Save commits once and a changed comparison invalidates its confirmation', async t => { // NEW
    const f = fixture(t); f.state.relationships[0].rating = -1; await f.openMode(); // NEW
    f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="edit"]').click(); await waitFor(() => f.editor() && !f.owner().getSession().loading); // NEW
    const before = f.snapshot(); f.undoManager.clear(); f.button('Save', f.editor()).click(); await waitFor(() => f.graph.container.ownerDocument.querySelector('.trellis-scheduling-choice')); // NEW
    f.planting('new-conflict', { sow_date: '2026-10-18', harvest_end: '2026-11-01' }); f.undoManager.clear(); const changed = f.snapshot(); // NEW
    f.button('Save with overlap').click(); await waitFor(() => !f.graph.container.ownerDocument.querySelector('.trellis-scheduling-choice')); await waitFor(() => /Scheduling error/.test(f.editor()?.textContent || '')); // NEW
    assert.equal(f.snapshot(), changed); assert.equal(f.undoManager.history.length, 0); // NEW
    f.button('Save', f.editor()).click(); await waitFor(() => f.graph.container.ownerDocument.querySelector('.trellis-scheduling-choice')); f.button('Save with overlap').click(); await waitFor(() => !f.editor()); // NEW
    assert.equal(f.undoManager.history.length, 1); f.history('undo'); await waitFor(() => f.snapshot() === changed); assert.notEqual(changed, before); // NEW
}); // NEW

test('switching beds keeps a rejected draft selection, then discards only that draft on request', async t => { // NEW
    const f = fixture(t), other = f.graph.insertVertex(f.moduleCell, 'other-bed', f.bed.value.cloneNode(true), 650, 200, 250, 250); await f.openMode(); const entry = { ...f.root.TrellisSchedulerCanvas.captureViewport(f.graph) }; // CHANGE // NEW
    f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="edit"]').click(); await waitFor(() => f.editor() && !f.owner().getSession().loading); const year = f.editor().querySelector('[aria-label="Season start year"]'); year.value = '2027'; f.dispatch(year, 'change'); // NEW
    f.graph.setSelectionCell(other); await waitFor(() => f.graph.container.ownerDocument.querySelector('.trellis-scheduling-choice')); f.button('Keep editing').click(); await waitFor(() => f.graph.getSelectionCell() !== other); assert.equal(f.owner().getSession().target, f.bed); assert.ok(f.editor()); // NEW
    f.graph.setSelectionCell(other); await waitFor(() => f.graph.container.ownerDocument.querySelector('.trellis-scheduling-choice')); f.button('Discard and continue').click(); await waitFor(() => f.owner().getSession().target === other); assert.equal(f.editor(), null); assert.deepEqual({ ...f.owner().getSession().entry }, entry); // CHANGE: compare values across the VM boundary.
}); // NEW

test('cancelled reference loading cannot mount a late canvas editor or mutate the document', async t => { // NEW
    const f = fixture(t); await f.openMode(); const before = f.snapshot(); let release, loading = false, settled = false; const gate = new Promise(resolve => { release = resolve; }), open = f.scheduler.openScheduleDialog; // NEW
    f.state.lookup = () => { loading = true; return gate; }; f.scheduler.openScheduleDialog = async (...args) => { try { return await open(...args); } finally { settled = true; } }; // NEW
    f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="edit"]').click(); await waitFor(() => loading); f.button('Cancel scheduler loading').click(); release([]); await waitFor(() => settled); // CHANGE: cancellation is available in the actual inline loading UI.
    assert.equal(f.owner().isActive(), false); assert.equal(f.editor(), null); assert.equal(f.snapshot(), before); // CHANGE // NEW
}); // NEW

test('canvas recovery restores spacing values and the active tab into fresh controls without changing XML', async t => { // NEW
    const f = fixture(t); let config; f.root.Trellis = { ...f.root.Trellis, sharing: { registerEditor(value) { config = value; return { active: () => true, frozen: () => false, acquire: async () => {}, touch() {}, complete() {}, dispose() {} }; } } }; // NEW
    await f.openMode(); const edit = async () => { f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="edit"]').click(); await waitFor(() => f.editor() && !f.owner().getSession().loading); }; await edit(); f.button('Spacing', f.editor()).click(); // NEW
    const input = f.editor().querySelector('[data-spacing-row-cell="radish"] input[aria-label$="Spacing X (cm)"]'); input.value = '37'; f.dispatch(input, 'input'); f.dispatch(input, 'change');
    await f.owner().getSession().editor.bridge.changeYear(2027);
    const draft = JSON.parse(JSON.stringify(config.recovery.capture())), descriptor = config.recovery.descriptor, before = f.snapshot();
    assert.equal(descriptor.canvas, true); assert.equal(descriptor.mode, 'existing'); f.button('Cancel', f.editor()).click(); await edit(); await config.recovery.restore(draft); // NEW
    assert.equal(f.owner().getSession().preview.startISO, '2027-10-17');
    assert.equal(f.owner().getSession().occupancy.querySelector('input').value, '2027');
    const restored = f.editor().querySelector('[data-spacing-row-cell="radish"] input[aria-label$="Spacing X (cm)"]'); assert.notEqual(restored, input); assert.equal(restored.value, '37'); assert.equal(config.recovery.capture().activeTab, 'spacing'); assert.equal(f.snapshot(), before); // NEW
}); // NEW

test('a failed native task replacement rolls back canvas creation and leaves its draft retryable', async t => { // NEW
    const f = fixture(t); f.graph.removeCells([f.crop, f.basil]); f.undoManager.clear(); await f.openMode(); f.button('Schedule Planting').click(); await waitFor(() => f.editor() && !f.owner().getSession().loading); // NEW
    const before = f.snapshot(), tasks = f.root.USL.tasks.applySchedulerTaskReplacement; f.root.USL.tasks.applySchedulerTaskReplacement = () => { throw new Error('Task replacement failed'); }; // NEW
    f.button('Save', f.editor()).click(); await waitFor(() => /Task replacement failed/.test(f.editor()?.textContent || '')); assert.equal(f.snapshot(), before); assert.equal(f.undoManager.history.length, 0); // NEW
    f.root.USL.tasks.applySchedulerTaskReplacement = tasks; f.button('Save', f.editor()).click(); await waitFor(() => !f.editor()); assert.equal(f.undoManager.history.length, 1); // NEW
}); // NEW

test('perennial before/after actions use lifespan endpoints and retain true multi-year dates', async t => { // NEW
    const f = fixture(t, { cropAttrs: { perennial: '1', lifespan_start: '2020-01-01', lifespan_end: '2030-01-01' } }); Object.assign(f.plants[0], { annual: 0, perennial: 1, lifespan_years: 10 }); await f.openMode(); // NEW
    assert.match(f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"]').textContent, /2020.*2030/); const before = f.snapshot(); // NEW
    f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="after"]').click(); await waitFor(() => f.editor() && !f.owner().getSession().loading); assert.equal(f.owner().getSession().preview.startISO, '2030-01-01'); f.button('Cancel', f.editor()).click(); // NEW
    f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="before"]').click(); await waitFor(() => f.editor() && !f.owner().getSession().loading); assert.ok(f.owner().getSession().preview.endISO <= '2020-01-01'); f.button('Cancel', f.editor()).click(); assert.equal(f.snapshot(), before); // NEW
}); // NEW

test('canvas comparisons release an exclusive end date without changing legacy inclusive defaults', t => { // NEW
    const f = fixture(t), item = { cellId: 'previous', plantId: '2', label: 'Previous', startISO: '2026-01-01', endISO: '2026-02-01' }, window = { startISO: '2026-02-01', endISO: '2026-03-01' }; // NEW
    assert.equal(f.api.computeSchedulerAdjacentGapHints([item], window).allOverlaps.length, 1); const hints = f.api.computeSchedulerAdjacentGapHints([item], window, { exclusiveEnd: true }); assert.equal(hints.allOverlaps.length, 0); assert.equal(hints.before.item.cellId, 'previous'); // NEW
}); // NEW

test('companion Save applies the reviewed source and proposed layouts in the same undo entry', async t => { // NEW
    const f = fixture(t); await f.openMode(); const before = f.snapshot(); // NEW
    f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="companion"]').click(); await waitFor(() => f.editor() && !f.owner().getSession().loading); f.button('Spacing', f.editor()).click(); // NEW
    assert.equal(f.owner().getSession().preview.startISO, '2026-10-17'); // CHANGE: the companion suggestion stays anchored to its source through recalculation.
    await waitFor(() => f.editor().querySelector('[data-spacing-row-cell="__scheduler_draft"]')); // NEW
    for (const [id, value] of [['radish', '32'], ['__scheduler_draft', '18']]) { const input = f.editor().querySelector(`[data-spacing-row-cell="${id}"] input[aria-label$="Spacing X (cm)"]`); assert.ok(input); input.value = value; f.dispatch(input, 'input'); f.dispatch(input, 'change'); } // NEW
    assert.equal(f.snapshot(), before); f.undoManager.clear(); f.button('Save', f.editor()).click(); await waitFor(() => !f.editor() || /Scheduling error/.test(f.editor().textContent)); // NEW
    assert.equal(f.editor(), null, f.editor()?.querySelector('[role="alert"]')?.textContent); const state = f.owner().getSession(), target = f.graph.getModel().getCell(state.selectedId); // NEW
    assert.notEqual(target.id, f.crop.id); assert.equal(Number(target.getAttribute('spacing_x_cm')), 18); assert.equal(Number(f.crop.getAttribute('spacing_x_cm')), 32); assert.equal(f.undoManager.history.length, 1); // NEW
    assertPlantingSlots(target); assertPlantingSlots(f.crop); // NEW
    f.history('undo'); await waitFor(() => f.snapshot() === before); // NEW
}); // NEW

test('unbedded turnover Save returns to its cluster without a reentrant navigation prompt', async t => { // NEW
    const f = fixture(t); f.graph.getModel().setGeometry(f.crop, new f.window.mxGeometry(700, 700, 80, 100)); f.graph.getModel().setGeometry(f.basil, new f.window.mxGeometry(710, 710, 80, 100)); await f.openMode(f.crop); const before = f.snapshot(); f.undoManager.clear(); // NEW
    f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="after"]').click(); await waitFor(() => f.editor() && !f.owner().getSession().loading); assert.equal(f.snapshot(), before); f.button('Save', f.editor()).click(); await waitFor(() => !f.editor() || /Scheduling error/.test(f.editor().textContent)); // NEW
    assert.equal(f.editor(), null, f.editor()?.querySelector('[role="alert"]')?.textContent); assert.equal(f.graph.container.ownerDocument.querySelector('.trellis-scheduling-choice'), null); assert.equal(f.owner().isActive(), false); assert.equal(f.owner().getSession().context.scope, 'cluster'); assert.equal(f.undoManager.history.length, 1); f.history('undo'); await waitFor(() => f.snapshot() === before); // NEW
}); // NEW

test('optional-default failure retains a saved target, protects later edits and never creates it twice', async t => { // NEW
    const f = fixture(t); f.graph.removeCells([f.crop, f.basil]); f.undoManager.clear(); await f.openMode(); f.button('Schedule Planting').click(); await waitFor(() => f.editor() && !f.owner().getSession().loading); f.button('Spacing', f.editor()).click(); // NEW
    const context = f.graph.__trellisEditContext; context.saveDefaults = async () => ({ status: 'failed', failures: [{ name: 'spacing defaults', reason: 'Offline defaults' }], retry: async () => ({ status: 'saved', failures: [] }) }); // NEW
    const changeSpacing = value => { const input = f.editor().querySelector('.manual-link-spacing-row input[aria-label$="Spacing X (cm)"]'); input.value = String(value); f.dispatch(input, 'input'); f.dispatch(input, 'change'); }; changeSpacing(31); const defaults = f.editor().querySelector('.manual-link-spacing-editor input[type=checkbox]'); defaults.checked = true; f.dispatch(defaults, 'change'); // NEW
    f.button('Save', f.editor()).click(); await waitFor(() => f.editor() && !f.owner().getSession().editor.bridge.busy() && /Offline defaults/.test(f.editor().textContent)); const targetId = f.owner().getSession().selectedId; assert.equal(f.owner().getSession().context.items.length, 1); assert.equal(f.undoManager.history.length, 1); // NEW
    changeSpacing(37); void f.owner().close(); await waitFor(() => f.graph.container.ownerDocument.querySelector('.trellis-scheduling-choice')); f.button('Keep editing').click(); f.button('Save', f.editor()).click(); await waitFor(() => f.editor() && !f.owner().getSession().editor.bridge.busy()); // NEW
    assert.equal(f.owner().getSession().context.items.length, 1); assert.equal(f.owner().getSession().selectedId, targetId); assert.equal(Number(f.graph.getModel().getCell(targetId).getAttribute('spacing_x_cm')), 37); assert.equal(f.undoManager.history.length, 2); // NEW
    assertPlantingSlots(f.graph.model.getCell(targetId)); // NEW: a second save must replace the first layout.
}); // NEW

test('manual bed placement exempts only acknowledged crop IDs while preserving automatic placement blockers', async t => { // NEW
    const f = fixture(t); f.state.relationships[0].rating = -1; f.graph.insertVertex(f.moduleCell, 'unseen-bed', f.bed.value.cloneNode(true), 900, 900, 300, 300); f.planting('unseen', {}, 1000, 1000); let occupancy; f.tiler.proposePlantingGeometry = options => { occupancy = options.occupancy; return { ok: true }; }; const before = f.snapshot(); // CHANGE: placement occupancy consists of bed-associated footprints.
    await f.api.prepareBedScheduleCreation(f.ui, f.bed, { plant: f.plants[0], seasonStartYear: 2026 }, { kind: 'annual', schedule: [new Date('2026-10-17T00:00:00Z')], timelines: [{ sow: new Date('2026-10-17T00:00:00Z'), harvestEnd: new Date('2026-11-20T00:00:00Z') }], lastScheduledHarvestEndISO: '2026-11-20' }, { allowIncompatible: () => new Set(['basil']) }); // NEW
    assert.equal(occupancy.find(item => item.groupId === 'basil').conflictKind, 'unknown'); assert.equal(occupancy.find(item => item.groupId === 'unseen').conflictKind, 'incompatible'); assert.equal(f.snapshot(), before); // NEW
}); // NEW

test('a replaced document during mode handoff cannot mount a retired bed workspace', async t => { // NEW
    const f = fixture(t); let release, requested = false, released = false; const gate = new Promise(resolve => { release = resolve; }); f.root.Trellis = { ...f.root.Trellis, interactionModes: { requestAsync() { requested = true; return gate; }, release() { released = true; } } }; // NEW
    f.graph.setSelectionCell(f.bed); const opening = f.scheduler.openSchedulingMode(f.ui, f.bed, { year: 2026 }); await waitFor(() => requested); // CHANGE
     f.graph.getModel().setRoot(new f.window.mxCell()); const changed = f.snapshot(); release({ mode: 'schedule' }); assert.equal(await opening, null); // NEW
    assert.equal(released, true); assert.equal(f.owner().isActive(), false); assert.equal(f.graph.container.ownerDocument.querySelector('.trellis-scheduling-canvas'), null); assert.equal(f.snapshot(), changed); // NEW
}); // NEW

test('empty visible seasons expose the sole scheduling entry and read-only beds remain browsable', async t => { // CHANGE
    const f = fixture(t); await f.openMode(); assert.equal(f.button('Schedule Planting'), undefined); const before = f.snapshot(), year = f.graph.container.ownerDocument.querySelector('[aria-label="Scheduling season year"]'); year.value = '2099'; f.dispatch(year, 'change'); await waitFor(() => !!f.button('Schedule Planting')); // CHANGE
    assert.equal(f.owner().isActive(), false); assert.equal(f.snapshot(), before); f.graph.setEnabled(false); f.owner().show(f.bed); assert.equal(f.button('Schedule Planting').disabled, true); assert.equal(f.graph.container.ownerDocument.querySelectorAll('[data-occupancy-today]').length, 0); // CHANGE
}); // CHANGE

test('inline action positions flank both short and clipped spans without changing the true interval', () => { // CHANGE
    const root = {}; vm.runInNewContext(source, { window: root }); for (const [start, end, width, size] of [[100,101,400,26],[0,300,300,26],[0,2,180,44],[398,400,400,26]]) { const points = Array.from(root.TrellisSchedulerCanvas.layoutActions(start,end,width,size)), actual = Math.min(size,(width-12)/4); assert.ok(points[0]>=0); assert.ok(points[3]+actual<=width+.01); for(let i=1;i<4;i++) assert.ok(points[i]>=points[i-1]+actual+3.99); } // CHANGE
}); // CHANGE

test('native Undo with Save and continue commits then undoes the complete draft without losing the request', async t => { // CHANGE
    const f = fixture(t); await f.openMode(); const before = f.snapshot(); f.undoManager.clear(); f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="edit"]').click(); await waitFor(() => f.editor()&&!f.owner().getSession().loading); const year=f.editor().querySelector('[aria-label="Season start year"]'); year.value='2027'; f.dispatch(year,'input'); await waitFor(()=>f.owner().getSession().preview.seasonYear===2027); // CHANGE
    f.history('undo'); await waitFor(()=>f.graph.container.ownerDocument.querySelector('.trellis-scheduling-choice')); f.button('Save and continue').click(); await waitFor(()=>!f.editor()&&f.snapshot()===before); assert.equal(f.owner().isActive(),false); assert.equal(f.undoManager.canRedo(),true); // CHANGE
}); // CHANGE

test('saving a changed crop continues to the requested next editor after the old editor closes', async t => { // CHANGE
    const f=fixture(t); await f.openMode(); f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="edit"]').click(); await waitFor(()=>f.editor()&&!f.owner().getSession().loading); const year=f.editor().querySelector('[aria-label="Season start year"]');year.value='2027';f.dispatch(year,'input');await waitFor(()=>f.owner().getSession().preview.seasonYear===2027); // CHANGE
    f.graph.container.ownerDocument.querySelector('[data-planting-id="basil"] [data-scheduling-action="edit"]').click();await waitFor(()=>f.graph.container.ownerDocument.querySelector('.trellis-scheduling-choice'));f.button('Save and continue').click();await waitFor(()=>f.editor()&&!f.owner().getSession().loading&&f.owner().getSession().preview.cellId==='basil');assert.equal(f.crop.getAttribute('season_start_year'),'2027');assert.equal(f.owner().isActive(),true);assert.equal(f.owner().getSession().preview.seasonYear,2026); // CHANGE
}); // CHANGE

test('Cancel restores the per-editor camera while preserving the normal interactive occupancy surface', async t => { // CHANGE
    const f=fixture(t);await f.openMode();const before={...f.root.TrellisSchedulerCanvas.captureViewport(f.graph)};f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="edit"]').click();await waitFor(()=>f.editor()&&!f.owner().getSession().loading); f.graph.view.scaleAndTranslate(.75,33,44);f.graph.container.scrollTop=19; f.button('Cancel',f.editor()).click();assert.deepEqual({...f.root.TrellisSchedulerCanvas.captureViewport(f.graph)},before);assert.equal(f.owner().isActive(),false);assert.equal(f.graph.container.ownerDocument.querySelectorAll('[data-occupancy-navigator]').length,1);assert.ok(f.graph.container.ownerDocument.querySelector('[data-scheduling-action="edit"]')); // CHANGE
}); // CHANGE

test('Cancel keeps a manually clipped entry viewport after deferred occupancy and panel measurements', async t => { // CHANGE
    const f = fixture(t); await f.openMode(f.crop); // CHANGE
    f.graph.container.dispatchEvent(new f.window.Event('wheel', { bubbles: true })); f.graph.view.scaleAndTranslate(.75, 33, -300); // CHANGE
    const entry = { ...f.root.TrellisSchedulerCanvas.captureViewport(f.graph) }; // CHANGE
    f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="edit"]').click(); await waitFor(() => f.editor() && !f.owner().getSession().loading); // CHANGE
    f.button('Cancel', f.editor()).click(); f.owner().show(f.crop); // CHANGE: native selection refresh can run after the editor releases its owner.
    await new Promise(resolve => f.window.requestAnimationFrame(() => f.window.requestAnimationFrame(resolve))); // CHANGE
    assert.deepEqual({ ...f.root.TrellisSchedulerCanvas.captureViewport(f.graph) }, entry); assert.equal(f.owner().getSession().revealPending, false); // CHANGE
    assert.ok(parseFloat(f.owner().getSession().occupancy.style.top) < 0); // CHANGE
}); // CHANGE

test('Occupancy actions expose permission reasons and revalidate a previously enabled button before opening', async t => { // CHANGE
    const f=fixture(t);let allowed=true;f.graph.__trellisUsers={isEnabled:()=>true,getPermissionDecision:()=>({allowed,reason:'This garden reference is unavailable.'})};await f.openMode();const edit=f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="edit"]'),before=f.snapshot();assert.equal(edit.disabled,false);allowed=false;edit.click();await waitFor(()=>/garden reference is unavailable/.test(f.owner().getSession().notice.textContent));assert.equal(f.editor(),null);assert.equal(f.snapshot(),before);f.owner().show(f.bed);const denied=f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="edit"]');assert.equal(denied.disabled,true);assert.equal(denied.title,'This garden reference is unavailable.'); // CHANGE
}); // CHANGE

test('single-day and undated crops keep their true tracks and safe entry actions', async t => { // CHANGE
    const f = fixture(t, { cropAttrs: { sow_date: '2026-10-17', harvest_end: '2026-10-18' } }); await f.openMode(); const track = () => f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] .trellis-scheduling-track'); // CHANGE
    assert.ok(Math.abs(parseFloat(track().querySelector('.trellis-scheduling-bar').style.width) - (Number(track().dataset.endPercent) - Number(track().dataset.startPercent))) < 1e-8); assert.ok(parseFloat(track().querySelector('.trellis-scheduling-bar').style.width) < .5); // CHANGE
    const value = f.crop.value.cloneNode(true); value.setAttribute('sow_date', ''); value.setAttribute('harvest_end', ''); f.graph.getModel().setValue(f.crop, value); // CHANGE
    assert.equal(track().querySelector('.trellis-scheduling-bar').textContent, 'Dates missing'); assert.equal(track().querySelector('[data-scheduling-action="edit"]').disabled, false); for (const action of ['before','after','companion']) assert.equal(track().querySelector(`[data-scheduling-action="${action}"]`).disabled, true); // CHANGE
}); // CHANGE

test('perennial editing retains a lifespan fallback instead of a blank lifecycle row', async t => { // CHANGE
    const f = fixture(t, { cropAttrs: { perennial: '1', lifespan_start: '2020-01-01', lifespan_end: '2030-01-01' } }); Object.assign(f.plants[0], { annual: 0, perennial: 1, lifespan_years: 10 }); await f.openMode(); f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"] [data-scheduling-action="edit"]').click(); await waitFor(() => f.editor() && !f.owner().getSession().loading); // CHANGE
    const row = f.graph.container.ownerDocument.querySelector('[data-planting-id="radish"]'); assert.ok(row.querySelector('.trellis-scheduling-bar')); assert.equal(row.querySelector('[data-usl-lifecycle-marker]'), null); const preview = f.owner().getSession().preview; assert.equal(preview.perennial, true); assert.ok(row.textContent.includes(preview.startISO.slice(0,4)) && row.textContent.includes(preview.endISO.slice(0,4))); assert.ok(f.button('Save', f.editor())); f.button('Cancel', f.editor()).click(); // CHANGE
}); // CHANGE
