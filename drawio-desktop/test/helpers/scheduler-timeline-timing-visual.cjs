const assert = require('node:assert/strict'); // CHANGE
const fs = require('node:fs'); // CHANGE
const path = require('node:path'); // CHANGE
const { app, BrowserWindow } = require('electron'); // CHANGE
const { createSchedulerOverlapFixture, waitFor } = require('./scheduler-overlap-fixture.cjs'); // CHANGE

// Measure production dialog markup in Chromium without showing a desktop window. // CHANGE
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // CHANGE
const profile = path.join(app.getPath('temp'), 'trellis-timing-visual-' + process.pid); fs.mkdirSync(profile, { recursive: true }); app.setPath('userData', profile); // CHANGE
const output = path.resolve(process.argv[2] || path.join(__dirname, '../../.test-artifacts/timeline-visual', String(process.pid))); // CHANGE: default diagnostics belong to this run's generated artifacts.
const pluginDir = path.resolve(__dirname, '../../drawio/src/main/webapp/plugins/garden_planner_plugins'); // CHANGE
const scheduler = fs.readFileSync(path.join(pluginDir, 'Garden_Scheduler_Dialog.js'), 'utf8'); // CHANGE
const positionStart = scheduler.indexOf('    function positionSchedulerPopover('); // CHANGE: timing editors now share scheduler-wide popover positioning.
const positionFunction = scheduler.slice(positionStart, scheduler.indexOf('    let scheduleWarningPopoverId', positionStart)); // CHANGE
const revealStart = scheduler.indexOf('    function revealSchedulerTaskEditor('); // CHANGE
const revealFunction = scheduler.slice(revealStart, scheduler.indexOf('    /** Clamp shared popovers', revealStart)); // CHANGE: Chromium uses production scroll geometry and focus behavior.
const layoutStart = scheduler.indexOf('    function layoutLifecycleTimelineMarkerOffsets('); // CHANGE
const layoutFunction = scheduler.slice(layoutStart, scheduler.indexOf('    /** Share one tooltip', layoutStart)); // CHANGE
const applyStart = scheduler.indexOf('        function applyLifecycleTimelineMarkerOffsets('); // CHANGE
const applyFunction = scheduler.slice(applyStart, scheduler.indexOf('        function renderLifecycleTimelineTrack(', applyStart)); // CHANGE
const tooltipStart = scheduler.indexOf('    function attachLifecycleTimelineMarkerTooltip('); // CHANGE
const tooltipFunction = scheduler.slice(tooltipStart, scheduler.indexOf('    function buildLifecycleTimelineMilestone(', tooltipStart)); // CHANGE
const cleanup = (fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/js/trellis-personal-preferences.js'), 'utf8') + '\n' + fs.readFileSync(path.join(pluginDir, 'Trellis_UI_Cleanup.js'), 'utf8')), quote = String.fromCharCode(96); // CHANGE
const surfaceCSS = cleanup.slice(cleanup.indexOf('function ensureSurfaceStyles')).split('style.textContent = ' + quote)[1].split(quote + ';')[0]; // CHANGE

/** Reflect form properties that HTML serialization normally omits. */ // CHANGE
function snapshot(dialog) { // CHANGE
    const clone = dialog.cloneNode(true), source = dialog.querySelectorAll('input,select'); // CHANGE
    const styled = dialog.querySelectorAll('[style]'); clone.querySelectorAll('[style]').forEach((node, index) => node.setAttribute('style', styled[index].style.cssText)); // CHANGE: preserve live !important visibility that JSDOM omits from serialized style attributes.
    clone.querySelectorAll('input,select').forEach((control, index) => { // CHANGE
        if (control.tagName === 'SELECT') [...control.options].forEach(option => option.toggleAttribute('selected', option.value === source[index].value)); // CHANGE
        else { control.setAttribute('value', source[index].value); control.toggleAttribute('checked', source[index].checked); } // CHANGE
    }); // CHANGE
    return clone.outerHTML; // CHANGE
} // CHANGE

/** Measure responsive layout after applying the same production position and collision helpers. */ // CHANGE
function measureTimingLayout(stage, hoverAbbr, taskIndex = null) { // CHANGE
    const popup = document.querySelector('[data-scheduler-timing-popover],[data-scheduler-window-popover]'); // CHANGE
    const confirmation = popup?.querySelector('[data-scheduler-timing-navigation]'); // CHANGE
    const trigger = document.querySelector('[data-scheduler-timing-summary="' + stage + '"],[data-usl-lifecycle-stage="' + stage + '"]'); // CHANGE
    const summaries = [...document.querySelectorAll('[data-scheduler-timing-summary]')]; // CHANGE
    (trigger || summaries[0])?.scrollIntoView({ block: 'center' }); // CHANGE
    const tracks = new Set([...document.querySelectorAll('[data-usl-lifecycle-marker]')].map(marker => marker.parentElement)); // CHANGE
    tracks.forEach(track => applyLifecycleTimelineMarkerOffsets(track)); // CHANGE
    if (hoverAbbr) { // CHANGE: activate production tooltip positioning after Chromium lays out the serialized dialog.
        const marker = [...document.querySelectorAll('[data-usl-lifecycle-marker]')].find(marker => marker.textContent === hoverAbbr); // CHANGE
        marker.scrollIntoView({ block: 'center' }); // CHANGE
        const highlight = marker.parentElement.querySelector('[data-usl-first-harvest-interval]'); // CHANGE
        attachLifecycleTimelineMarkerTooltip(marker, marker.parentElement, marker.getAttribute('aria-label'), { onActivate() { if (highlight) highlight.dataset.active = String(hoverAbbr === 'HS'); }, onDeactivate() { if (highlight) highlight.dataset.active = 'false'; } }); // CHANGE: serialized fixtures reconnect production emphasis callbacks.
        marker.dispatchEvent(new MouseEvent('mouseenter')); // CHANGE
    } // CHANGE
    const container = document.querySelector('.usl-scheduler-dialog'), marker = popup?.hasAttribute('data-scheduler-window-popover') ? document.querySelector('[data-scheduler-window-kind="' + popup.dataset.schedulerWindowPopover + '"]') : document.querySelector('[data-usl-lifecycle-stage="' + stage + '"]'); // CHANGE
    if (popup) positionSchedulerPopover({ popup, trigger, anchor: marker || trigger, placement: popup.hasAttribute('data-scheduler-window-popover') ? 'above-center' : 'above-left', boundsElement: document.querySelector('[data-scheduler-timeline]'), clipElement: document.querySelector('.usl-scheduler-body') }, container); // CHANGE: snapshot stress cases use each production placement; live handler placement is verified separately.
    const rect = popup?.getBoundingClientRect(); // CHANGE
    const dialog = container.getBoundingClientRect(), anchor = (marker || trigger)?.getBoundingClientRect(); // CHANGE
    const fitsAboveLeft = !!rect && !popup.hasAttribute('data-scheduler-window-popover') && anchor.left - rect.width - 8 >= Math.max(8, dialog.left + 8) && anchor.top - rect.height - 8 >= Math.max(8, dialog.top + 8) && anchor.left - 8 <= Math.min(innerWidth - 8, dialog.right - 8) && anchor.top - 8 <= Math.min(innerHeight - 8, dialog.bottom - 8); // CHANGE: window explanations use centered placement; circle editors retain above-left placement.
    const tooltip = hoverAbbr ? document.querySelector('.usl-lifecycle-marker-tooltip') : null; // CHANGE
    const tooltipRect = tooltip?.getBoundingClientRect(), trackRect = tooltip?.parentElement.getBoundingClientRect(); // CHANGE
    const intervalLabel = document.querySelector('[data-usl-first-harvest-interval]:not([hidden]) .usl-scheduler-first-harvest-label'); // CHANGE
    const intervalRect = intervalLabel?.getBoundingClientRect(), intervalTrack = intervalLabel?.parentElement.parentElement.getBoundingClientRect(); // CHANGE
    const intervalFill = intervalLabel?.parentElement.querySelector('.usl-scheduler-first-harvest-fill'), fillRect = intervalFill?.getBoundingClientRect(); // CHANGE
    const middle = intervalLabel ? parseFloat(intervalLabel.style.getPropertyValue('--usl-first-harvest-middle')) / 100 * intervalTrack.width : 0; // CHANGE
    const expectedLabelLeft = intervalTrack ? intervalTrack.left + Math.max(0, Math.min(middle - 100, intervalTrack.width - 200)) : 0; // CHANGE
    let taskRevealed = null; // CHANGE
    if (taskIndex != null) { // CHANGE
        const row = document.querySelector('[data-scheduler-task-rule-index="' + taskIndex + '"]'), editor = document.querySelector('.usl-task-editor'), body = document.querySelector('.usl-scheduler-body'); // CHANGE
        body.scrollTop = 0; const outerScroll = document.documentElement.scrollTop; // CHANGE
        revealSchedulerTaskEditor(body, editor, row); // CHANGE
        const field = editor.querySelector('input'), r = field.getBoundingClientRect(), viewport = body.getBoundingClientRect(); // CHANGE
        taskRevealed = body.scrollTop > 0 && document.activeElement === field && field.value === 'Pick harvest' && r.top >= viewport.top + body.clientTop + 7 && r.bottom <= viewport.top + body.clientTop + body.clientHeight - 7 && document.documentElement.scrollTop === outerScroll; // CHANGE
    } // CHANGE
    return { overflow: document.body.scrollWidth > innerWidth + 1, summaryOverflow: summaries.some(el => el.scrollWidth > el.clientWidth + 1), count: summaries.length, // CHANGE
        intervalFits: !intervalRect || intervalRect.left >= intervalTrack.left - 1 && intervalRect.right <= intervalTrack.right + 1 && intervalLabel.scrollWidth <= intervalLabel.clientWidth + 1, // CHANGE
        intervalVisible: !!intervalRect, removedLinks: !document.querySelector('[data-scheduler-timing-summary="PRIMARY_DATE"],[data-scheduler-timing-summary="HARVEST_START"],[data-scheduler-timing-summary="HARVEST_END"]'), // CHANGE
        intervalAligned: !intervalRect || Math.abs(intervalRect.left - expectedLabelLeft) < 1, intervalPainted: !intervalFill || fillRect.width > 0 && fillRect.height === 8 && getComputedStyle(intervalFill).backgroundColor !== 'rgba(0, 0, 0, 0)', // CHANGE
        intervalOpacity: intervalFill ? Number(getComputedStyle(intervalFill).opacity) : null, intervalTextOpacity: intervalLabel ? Number(getComputedStyle(intervalLabel).opacity) : null, // CHANGE
        taskRevealed, // CHANGE
        confirmation: confirmation ? { labels: [...confirmation.querySelectorAll('button')].map(button => button.textContent), actionsHidden: popup.querySelector('.usl-scheduler-timing-actions').hidden, buttonsReachable: [...confirmation.querySelectorAll('button')].every(button => { const r = button.getBoundingClientRect(); return r.width > 0 && r.height > 0 && button.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }) } : null, // CHANGE
        popup: rect ? { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom } : null, viewport: { width: innerWidth, height: innerHeight }, // CHANGE
        popupOverflow: !!popup && popup.scrollWidth > popup.clientWidth + 1, // CHANGE
        dialog: { left: dialog.left, right: dialog.right, top: dialog.top, bottom: dialog.bottom }, // CHANGE
        aboveLeftAligned: !fitsAboveLeft || Math.abs(rect.right - (anchor.left - 8)) <= 1 && Math.abs(rect.bottom - (anchor.top - 8)) <= 1, // CHANGE
        tooltipFits: !tooltipRect || tooltipRect.left >= trackRect.left - 1 && tooltipRect.right <= trackRect.right + 1 && tooltipRect.top >= 0 && tooltipRect.bottom <= innerHeight && tooltip.scrollWidth <= tooltip.clientWidth + 1, // CHANGE
        hiddenControls: [...document.querySelectorAll('.usl-scheduler-row')].filter(row => /^(Harvest window days:|Transplant lead days:|Days to first harvest:)/.test(row.textContent)).every(row => !!row.closest('[hidden]')), // CHANGE
        markerOverlap: [...tracks].some(track => { const rects = [...track.querySelectorAll('[data-usl-lifecycle-marker]')].map(marker => marker.getBoundingClientRect()).sort((left, right) => left.left - right.left); return rects.some((rect, index) => index && rect.left < rects[index - 1].right - 0.5); }), // CHANGE
        surface: getComputedStyle(document.querySelector('.usl-scheduler-dialog')).backgroundColor }; // CHANGE
} // CHANGE

/** Mirror validation updates and measure error growth/removal in the transformed Chromium host. */ // CHANGE
async function verifyTimingErrorGrowth(stage) { // CHANGE
    const popup = document.querySelector('[data-scheduler-timing-popover]'), error = popup?.querySelector('.usl-scheduler-timing-error'); // CHANGE
    if (!error) return null; // CHANGE
    const container = document.querySelector('.usl-scheduler-dialog'), trigger = document.querySelector('[data-scheduler-timing-summary="' + stage + '"],[data-usl-lifecycle-stage="' + stage + '"]'); // CHANGE
    const state = { popup, trigger, anchor: document.querySelector('[data-usl-lifecycle-stage="' + stage + '"]') || trigger, placement: 'above-left' }; // CHANGE
    const reposition = () => positionSchedulerPopover(state, container), observer = new ResizeObserver(reposition); observer.observe(popup); observer.observe(container); // CHANGE
    const frame = () => new Promise(resolve => { setTimeout(resolve, 150); requestAnimationFrame(() => requestAnimationFrame(resolve)); }); // CHANGE
    const original = { text: error.textContent, hidden: error.hidden }, before = popup.getBoundingClientRect(); // CHANGE
    error.textContent = 'The entered value is invalid. Review the available lead-day ranges and enter a valid number. '.repeat(8); error.hidden = false; reposition(); await frame(); // CHANGE: mirror validateTimingPopover's synchronous reposition after an error update.
    const expanded = popup.getBoundingClientRect(), dialog = container.getBoundingClientRect(); // CHANGE
    const bounds = () => { const r = popup.getBoundingClientRect(); return r.left >= Math.max(8, dialog.left + 8) - 1 && r.right <= Math.min(innerWidth - 8, dialog.right - 8) + 1 && r.top >= Math.max(8, dialog.top + 8) - 1 && r.bottom <= Math.min(innerHeight - 8, dialog.bottom - 8) + 1; }; // CHANGE
    const expandedFits = bounds(), grewUpward = expanded.top <= before.top + 1 && expanded.height > before.height; // CHANGE
    error.textContent = 'A very long validation explanation. '.repeat(2000); reposition(); await frame(); // CHANGE
    const longFits = bounds(), scrolls = popup.scrollHeight > popup.clientHeight; // CHANGE
    error.textContent = original.text; error.hidden = original.hidden; reposition(); await frame(); observer.disconnect(); // CHANGE: validation explicitly repositions after updating error visibility.
    const restored = popup.getBoundingClientRect(); // CHANGE
    return { expandedFits, grewUpward, longFits, scrolls, restored: Math.abs(restored.top - before.top) <= 1 && Math.abs(restored.left - before.left) <= 1 }; // CHANGE
} // CHANGE

app.whenReady().then(async () => { // CHANGE
    fs.mkdirSync(output, { recursive: true }); // CHANGE
    const win = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { sandbox: false, backgroundThrottling: false } }); // CHANGE
    const fixtures = [], results = []; // CHANGE
    /** Use production positioning after Chromium lays out both themes and widths. */ // CHANGE
    async function render(f, name, stage = null, hoverAbbr = null, taskIndex = null) { // CHANGE
        const markup = snapshot(f.getDialog()); // CHANGE
        for (const theme of ['parchment', 'midnight']) for (const width of [1200, 760]) { // CHANGE
            win.setContentSize(width, 900); // CHANGE
            const file = path.join(output, name + '-' + theme + '-' + width + '.html'); // CHANGE
            fs.writeFileSync(file, '<!doctype html><html data-trellis-dialog-theme="' + theme + '"><head><meta charset="utf-8"><style>' + surfaceCSS + '\nbody{margin:0;background:var(--trellis-surface-canvas);font:13px Arial}.geDialog{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:calc(100vw - 32px);height:calc(100vh - 32px);padding:30px;border:1px solid var(--trellis-surface-border);overflow:hidden;box-sizing:border-box}.usl-scheduler-dialog{width:100%!important;height:100%!important;max-height:100%!important;border:1px solid var(--trellis-surface-border);border-radius:8px;box-sizing:border-box}</style></head><body class="trellis-surfaces"><div class="geDialog">' + markup + '</div></body></html>'); // CHANGE: exercise the real centered, transformed dialog containing block rather than an origin-aligned standalone root.
            await win.loadFile(file); // CHANGE
            const script = 'const tabsContainer=document.querySelector(".usl-scheduler-dialog");' + positionFunction + revealFunction + layoutFunction + applyFunction + tooltipFunction; // CHANGE
            const measurements = await win.webContents.executeJavaScript(script + '(' + measureTimingLayout.toString() + ')(' + JSON.stringify(stage) + ',' + JSON.stringify(hoverAbbr) + ',' + JSON.stringify(taskIndex) + ')'); // CHANGE
            assert.equal(measurements.overflow, false, name + ' body fits'); assert.equal(measurements.summaryOverflow, false, name + ' summaries fit'); assert.equal(measurements.hiddenControls, true); // CHANGE
            assert.equal(measurements.markerOverlap, false, name + ' markers remain clickable'); // CHANGE
            assert.equal(measurements.intervalFits, true, name + ' interval label fits'); assert.equal(measurements.removedLinks, true, name + ' date and harvest summary links removed'); // CHANGE
            assert.equal(measurements.intervalAligned, true, name + ' interval label follows the highlighted dates'); assert.equal(measurements.intervalPainted, true, name + ' interval rail is painted'); // CHANGE
            if (hoverAbbr === 'HS') assert.equal(measurements.intervalVisible, true, name + ' HS hover shows interval'); // CHANGE
            if (measurements.intervalVisible) { assert.equal(measurements.intervalOpacity, hoverAbbr === 'HS' ? 1 : 0.5, name + ' fill opacity follows HS emphasis'); assert.equal(measurements.intervalTextOpacity, 1, name + ' duration text stays opaque'); } // CHANGE
            if (taskIndex != null) assert.equal(measurements.taskRevealed, true, name + ' offscreen task editor is revealed and focused within the scheduler'); // CHANGE
            assert.equal(measurements.popupOverflow, false, name + ' long default labels and validation fit'); assert.equal(measurements.tooltipFits, true, name + ' tooltip fits'); // CHANGE
            if (measurements.confirmation) { assert.deepEqual(measurements.confirmation.labels, ['Apply', 'Discard', 'Keep editing']); assert.equal(measurements.confirmation.actionsHidden, true); assert.equal(measurements.confirmation.buttonsReachable, true, name + ' confirmation buttons remain visible and pointer reachable'); } // CHANGE
            if (measurements.popup) { const r = measurements.popup, d = measurements.dialog; assert.ok(r.left >= Math.max(8, d.left + 8) - 1 && r.right <= Math.min(measurements.viewport.width - 8, d.right - 8) + 1 && r.top >= Math.max(8, d.top + 8) - 1 && r.bottom <= Math.min(measurements.viewport.height - 8, d.bottom - 8) + 1, name + ' popover fits both transformed dialog and viewport'); assert.equal(measurements.aboveLeftAligned, true, name + ' bottom-right corner anchors above-left: ' + JSON.stringify(measurements)); } // CHANGE
            await win.webContents.executeJavaScript('new Promise(resolve => { setTimeout(resolve, 150); requestAnimationFrame(() => requestAnimationFrame(resolve)); })'); // CHANGE
            fs.writeFileSync(file.replace(/\.html$/, '.png'), (await win.webContents.capturePage()).toPNG()); // CHANGE: capture the original editor before synthetic error stress changes its painted frame.
            const growth = await win.webContents.executeJavaScript('(' + verifyTimingErrorGrowth.toString() + ')(' + JSON.stringify(stage) + ')'); // CHANGE
            if (growth) for (const [check, passed] of Object.entries(growth)) assert.equal(passed, true, name + ' error layout: ' + check); // CHANGE
            results.push({ name, theme, width, ...measurements, growth }); // CHANGE
        } // CHANGE
    } // CHANGE
    try { // CHANGE
        const direct = createSchedulerOverlapFixture(); fixtures.push(direct); direct.plants[0].plant_name = 'Radish with a very long crop name for checking default-option wrapping'; await direct.open(); await render(direct, 'direct'); // CHANGE
        await render(direct, 'he-hover', null, 'HE'); await render(direct, 'hs-hover', null, 'HS'); // CHANGE
        for (const [abbr, stage] of [['S', 'SOW'], ['HS', 'HARVEST_START'], ['HE', 'HARVEST_END']]) { // CHANGE
            [...direct.getDialog().querySelectorAll('[data-usl-lifecycle-marker]')].find(marker => marker.textContent === abbr).click(); // CHANGE
            await waitFor(() => direct.getDialog().querySelector('[data-scheduler-timing-popover]')); await render(direct, abbr.toLowerCase(), stage); // CHANGE
            direct.getDialog().querySelector('[aria-label="Close timing editor"]').click(); // CHANGE
        } // CHANGE
        direct.getDialog().querySelector('[data-usl-lifecycle-stage=HARVEST_END]').click(); // CHANGE
        const harvestInput = direct.getDialog().querySelector('[data-scheduler-timing-popover] input[type=number]'); harvestInput.value = '14'; direct.dispatch(harvestInput, 'input'); // CHANGE
        direct.getDialog().querySelector('[data-usl-lifecycle-stage=HARVEST_END]').click(); await render(direct, 'he-confirmation', 'HARVEST_END'); // CHANGE
        direct.getDialog().querySelector('[aria-label="Close timing editor"]').click(); // CHANGE
        direct.getDialog().querySelector('[data-scheduler-window-kind=compatible]').focus(); await render(direct, 'green-window'); direct.button('Tasks').click(); direct.button('Schedule').click(); // CHANGE
        const warning = createSchedulerOverlapFixture(); fixtures.push(warning); // CHANGE
        Object.assign(warning.plants[0], { establishment_temp_max_c: 25, establishment_heat_window_days: 1, establishment_heat_policy: 'warn' }); // CHANGE
        const loadClimate = warning.api.CityClimate.prototype.loadDailyClimateModel; // CHANGE
        warning.api.CityClimate.prototype.loadDailyClimateModel = async function(params) { const climate = await loadClimate.call(this, params); return { ...climate, days: { ...climate.days, '2026-06-10': { min: 30, max: 30, mean: 30 } } }; }; // CHANGE
        await warning.open(); warning.getDialog().querySelector('[data-scheduler-window-kind=warning]').focus(); await render(warning, 'yellow-window'); warning.button('Cancel').click(); // CHANGE
        const winter = createSchedulerOverlapFixture(null, { cropAttrs: { sow_date: '2026-12-15', harvest_end: '2027-01-15' } }); fixtures.push(winter); await winter.open(); // CHANGE
        await waitFor(() => winter.getDialog().querySelector('[data-usl-sowing-continuation]')); winter.getDialog().querySelector('[data-usl-sowing-continuation]').focus(); await render(winter, 'preview-window'); winter.button('Cancel').click(); // CHANGE
        const transplant = createSchedulerOverlapFixture(null, { cropAttrs: { method_id: 'transplant.indoor', method_category_id: 'transplant', transplant_date: '2026-10-24' } }); fixtures.push(transplant); transplant.plants[0].days_transplant = 7; await transplant.open(); await render(transplant, 'transplant'); // CHANGE
        await render(transplant, 'transplant-hover', null, 'T'); // CHANGE
        await render(transplant, 'transplant-hs-hover', null, 'HS'); // CHANGE: nursery duration remains measured from sowing.
        transplant.getDialog().querySelector('[data-usl-lifecycle-stage=SOW]').click(); await render(transplant, 'calculated-sow', 'SOW'); transplant.getDialog().querySelector('[aria-label="Close timing editor"]').click(); // CHANGE
        transplant.getDialog().querySelector('[data-scheduler-timing-summary="TRANSPLANT"]').click(); // CHANGE
        await waitFor(() => ![...transplant.getDialog().querySelectorAll('[data-scheduler-timing-popover] button')].find(button => button.textContent === 'Apply').disabled); await render(transplant, 'transplant-editor', 'TRANSPLANT'); // CHANGE
        const number = transplant.getDialog().querySelector('[data-scheduler-timing-popover] input[type=number]'); number.value = '3'; transplant.dispatch(number, 'input'); // CHANGE
        await waitFor(() => !transplant.getDialog().querySelector('.usl-scheduler-timing-error').hidden); await render(transplant, 'transplant-invalid', 'TRANSPLANT'); // CHANGE
        transplant.getDialog().querySelector('[aria-label="Close timing editor"]').click(); transplant.button('Cancel').click(); // CHANGE
        const { pending } = await transplant.openAllocation(); await render(transplant, 'allocation-locked'); transplant.button('Cancel').click(); await pending; // CHANGE
        for (const mode of ['biennial', 'perennial']) { // CHANGE
            const f = createSchedulerOverlapFixture(); fixtures.push(f); Object.assign(f.plants[0], { annual: 0, biennial: mode === 'biennial' ? 1 : 0, perennial: mode === 'perennial' ? 1 : 0, lifespan_years: mode === 'biennial' ? 2 : 3, ...(mode === 'biennial' ? { gdd_to_maturity: 1500 } : {}) }); await f.open(); // CHANGE: exercise a cross-year interval wide enough to inspect its rail fill.
            if (mode === 'perennial') assert.equal(f.getDialog().querySelector('[data-scheduler-timing-summary]'), null); // CHANGE
            await render(f, mode); // CHANGE
            if (mode === 'biennial') await render(f, 'biennial-hs-hover', null, 'HS'); // CHANGE
        } // CHANGE
        const rules = [...Array.from({ length: 20 }, (_, index) => ({ id: 'sow-' + index, title: 'Earlier task ' + index, startAnchorStage: 'SOW', endMode: 'fixed_days', durationDays: 0 })), { id: 'pick', title: 'Pick harvest', startAnchorStage: 'HARVEST_START', endMode: 'fixed_days', durationDays: 0 }]; // CHANGE
        const tasks = createSchedulerOverlapFixture(null, { cropAttrs: { task_template_json: JSON.stringify({ version: 2, rules }) } }); fixtures.push(tasks); await tasks.open(); // CHANGE
        tasks.button('Tasks').click(); await waitFor(() => tasks.getDialog().querySelector('[data-scheduler-task-rule-index="20"]')); // CHANGE
        const taskRow = tasks.getDialog().querySelector('[data-scheduler-task-rule-index="20"]'); taskRow.querySelector('button').click(); // CHANGE
        await waitFor(() => tasks.api.__testWindow.document.activeElement?.value === 'Pick harvest'); await render(tasks, 'task-reveal', null, null, 20); // CHANGE
        fs.writeFileSync(path.join(output, 'measurements.json'), JSON.stringify(results, null, 2)); console.log('TIMING_VISUAL_RESULT:' + JSON.stringify({ output, cases: results.length })); // CHANGE
    } catch (error) { console.error(error); process.exitCode = 1; } // CHANGE
    finally { fixtures.forEach(f => f.close()); win.destroy(); app.exit(process.exitCode || 0); } // CHANGE
}); // CHANGE

// CHANGE: isolated renderers load the production preference dependency before shared surfaces.
