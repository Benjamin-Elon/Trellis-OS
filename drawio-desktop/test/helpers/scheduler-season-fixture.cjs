const { createSchedulerOverlapFixture, waitFor } = require('./scheduler-overlap-fixture.cjs'); // CHANGE

/** Retain real scheduler controls and calculations while supplying two explicit selectable season ranges. */ // CHANGE
async function createSchedulerSeasonFixture(t, { multiple = true, transplant = false, plantPatch = {} } = {}) { // CHANGE
    const f = createSchedulerOverlapFixture(t, { cropAttrs: transplant ? { method_id: 'transplant.indoor', method_category_id: 'transplant', transplant_date: '2026-10-24' } : {} }); // CHANGE
    if (transplant) f.plants[0].days_transplant = 7; // CHANGE
    Object.assign(f.plants[0], plantPatch); // CHANGE: supply real selected-date diagnostics independently of cached window fixtures.
    let editor; // CHANGE
    f.api.__testWindow.Trellis = { sharing: { registerEditor(config) { editor = config; return { acquire: async () => true, touch() {}, dispose() {}, frozen: () => false }; } } }; // CHANGE
    await f.open(); const dialog = f.getDialog(); // CHANGE
    const season = () => dialog.querySelector('select[aria-label="Sowing season"]'); // CHANGE
    const popup = () => dialog.querySelector('[data-scheduler-season-popover]'); // CHANGE
    const marker = stage => dialog.querySelector('[data-usl-lifecycle-stage="' + stage + '"]'); // CHANGE
    const window = id => [...dialog.querySelectorAll('[data-scheduler-season-id]')].find(trigger => trigger.dataset.schedulerSeasonId === id); // CHANGE
    async function setWindows(windows, activeId = 'autumn', startISO = '2026-10-17') { // CHANGE
        const draft = editor.capture(), oldId = draft.formState.activeSowingSeasonId; // CHANGE
        draft.controls.filter(control => control.value === oldId).forEach(control => { control.value = ''; }); // CHANGE
        Object.assign(draft.formState, { sowingSeasons: windows, activeSowingSeasonId: activeId, startISO, windowFeasible: !!windows.length }); // CHANGE
        const date = draft.controls.find(control => control.type === 'date' && control.value === editor.capture().formState.startISO); // CHANGE
        if (date) date.value = startISO; // CHANGE
        await editor.restore(draft); // CHANGE
    } // CHANGE
    if (multiple) await setWindows([ // CHANGE
        { id: 'spring', label: 'Spring', startISO: '2026-02-01', endISO: '2026-04-30', segments: [{ status: 'compatible', startISO: '2026-02-01', endISO: '2026-04-30' }] }, // CHANGE
        { id: 'autumn', label: 'Autumn', startISO: '2026-09-01', endISO: '2026-12-31', segments: [{ status: 'compatible', startISO: '2026-09-01', endISO: '2026-12-31' }] } // CHANGE
    ]); // CHANGE
    async function choose(id) { // CHANGE
        season().value = id; f.dispatch(season(), 'change'); // CHANGE
        await waitFor(() => window(id)?.getAttribute('aria-expanded') === 'true' && dialog.querySelector('[data-scheduler-selected-season]')?.textContent.includes(id === 'spring' ? 'Spring' : 'Autumn')); // CHANGE
    } // CHANGE
    return { ...f, dialog, season, popup, marker, window, choose, setWindows, capture: () => editor.capture(), restore: draft => editor.restore(draft) }; // CHANGE
} // CHANGE

module.exports = { createSchedulerSeasonFixture }; // CHANGE
