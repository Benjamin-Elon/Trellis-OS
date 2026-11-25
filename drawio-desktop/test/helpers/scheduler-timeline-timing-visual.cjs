const assert = require('node:assert/strict'); // CHANGE
const fs = require('node:fs'); // CHANGE
const path = require('node:path'); // CHANGE
const { app, BrowserWindow } = require('electron'); // CHANGE
const { createSchedulerOverlapFixture, waitFor } = require('./scheduler-overlap-fixture.cjs'); // CHANGE

// Measure production dialog markup in Chromium without showing a desktop window. // CHANGE
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // CHANGE
const profile = path.join(app.getPath('temp'), 'trellis-timing-visual-' + process.pid); fs.mkdirSync(profile, { recursive: true }); app.setPath('userData', profile); // CHANGE
const output = path.resolve(process.argv[2] || path.join(__dirname, '../../.cache/timeline-visual')); // CHANGE
const pluginDir = path.resolve(__dirname, '../../drawio/src/main/webapp/plugins/garden_planner_plugins'); // CHANGE
const scheduler = fs.readFileSync(path.join(pluginDir, 'Garden_Scheduler_Dialog.js'), 'utf8'); // CHANGE
const positionStart = scheduler.indexOf('    function positionSchedulerPopover('); // CHANGE: timing editors now share scheduler-wide popover positioning.
const positionFunction = scheduler.slice(positionStart, scheduler.indexOf('    let scheduleWarningPopoverId', positionStart)); // CHANGE
const layoutStart = scheduler.indexOf('    function layoutLifecycleTimelineMarkerOffsets('); // CHANGE
const layoutFunction = scheduler.slice(layoutStart, scheduler.indexOf('    /** Share one tooltip', layoutStart)); // CHANGE
const applyStart = scheduler.indexOf('        function applyLifecycleTimelineMarkerOffsets('); // CHANGE
const applyFunction = scheduler.slice(applyStart, scheduler.indexOf('        function renderLifecycleTimelineTrack(', applyStart)); // CHANGE
const tooltipStart = scheduler.indexOf('    function attachLifecycleTimelineMarkerTooltip('); // CHANGE
const tooltipFunction = scheduler.slice(tooltipStart, scheduler.indexOf('    function buildLifecycleTimelineMilestone(', tooltipStart)); // CHANGE
const cleanup = fs.readFileSync(path.join(pluginDir, 'Trellis_UI_Cleanup.js'), 'utf8'), quote = String.fromCharCode(96); // CHANGE
const surfaceCSS = cleanup.slice(cleanup.indexOf('function ensureSurfaceStyles')).split('style.textContent = ' + quote)[1].split(quote + ';')[0]; // CHANGE

/** Reflect form properties that HTML serialization normally omits. */ // CHANGE
function snapshot(dialog) { // CHANGE
    const clone = dialog.cloneNode(true), source = dialog.querySelectorAll('input,select'); // CHANGE
    clone.querySelectorAll('input,select').forEach((control, index) => { // CHANGE
        if (control.tagName === 'SELECT') [...control.options].forEach(option => option.toggleAttribute('selected', option.value === source[index].value)); // CHANGE
        else { control.setAttribute('value', source[index].value); control.toggleAttribute('checked', source[index].checked); } // CHANGE
    }); // CHANGE
    return clone.outerHTML; // CHANGE
} // CHANGE

/** Measure responsive layout after applying the same production position and collision helpers. */ // CHANGE
function measureTimingLayout(stage, hoverAbbr) { // CHANGE
    const popup = document.querySelector('[data-scheduler-timing-popover]'); // CHANGE
    const trigger = document.querySelector('[data-scheduler-timing-summary="' + stage + '"]'); // CHANGE
    const summaries = [...document.querySelectorAll('[data-scheduler-timing-summary]')]; // CHANGE
    (trigger || summaries[0])?.scrollIntoView({ block: 'center' }); // CHANGE
    const tracks = new Set([...document.querySelectorAll('[data-usl-lifecycle-marker]')].map(marker => marker.parentElement)); // CHANGE
    tracks.forEach(track => applyLifecycleTimelineMarkerOffsets(track)); // CHANGE
    if (hoverAbbr) { // CHANGE: activate production tooltip positioning after Chromium lays out the serialized dialog.
        const marker = [...document.querySelectorAll('[data-usl-lifecycle-marker]')].find(marker => marker.textContent === hoverAbbr); // CHANGE
        marker.scrollIntoView({ block: 'center' }); // CHANGE
        attachLifecycleTimelineMarkerTooltip(marker, marker.parentElement, marker.getAttribute('aria-label')); // CHANGE
        marker.dispatchEvent(new MouseEvent('mouseenter')); // CHANGE
    } // CHANGE
    const container = document.querySelector('.usl-scheduler-dialog'), marker = document.querySelector('[data-usl-lifecycle-stage="' + stage + '"]'); // CHANGE
    if (popup) positionSchedulerPopover({ popup, trigger, anchor: marker || trigger, placement: 'above-left' }, container); // CHANGE
    const rect = popup?.getBoundingClientRect(); // CHANGE
    const dialog = container.getBoundingClientRect(), anchor = (marker || trigger)?.getBoundingClientRect(); // CHANGE
    const fitsAboveLeft = !!rect && anchor.left - rect.width - 8 >= Math.max(8, dialog.left + 8) && anchor.top - rect.height - 8 >= Math.max(8, dialog.top + 8); // CHANGE
    const tooltip = hoverAbbr ? document.querySelector('.usl-lifecycle-marker-tooltip') : null; // CHANGE
    const tooltipRect = tooltip?.getBoundingClientRect(), trackRect = tooltip?.parentElement.getBoundingClientRect(); // CHANGE
    return { overflow: document.body.scrollWidth > innerWidth + 1, summaryOverflow: summaries.some(el => el.scrollWidth > el.clientWidth + 1), count: summaries.length, // CHANGE
        popup: rect ? { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom } : null, viewport: { width: innerWidth, height: innerHeight }, // CHANGE
        popupOverflow: !!popup && popup.scrollWidth > popup.clientWidth + 1, // CHANGE
        dialog: { left: dialog.left, right: dialog.right, top: dialog.top, bottom: dialog.bottom }, // CHANGE
        aboveLeftAligned: !fitsAboveLeft || Math.abs(rect.right - (anchor.left - 8)) <= 1 && Math.abs(rect.bottom - (anchor.top - 8)) <= 1, // CHANGE
        tooltipFits: !tooltipRect || tooltipRect.left >= trackRect.left - 1 && tooltipRect.right <= trackRect.right + 1 && tooltipRect.top >= 0 && tooltipRect.bottom <= innerHeight && tooltip.scrollWidth <= tooltip.clientWidth + 1, // CHANGE
        hiddenControls: [...document.querySelectorAll('.usl-scheduler-row')].filter(row => /^(Harvest window days:|Transplant lead days:|Days to first harvest:)/.test(row.textContent)).every(row => !!row.closest('[hidden]')), // CHANGE
        markerOverlap: [...tracks].some(track => { const rects = [...track.querySelectorAll('[data-usl-lifecycle-marker]')].map(marker => marker.getBoundingClientRect()).sort((left, right) => left.left - right.left); return rects.some((rect, index) => index && rect.left < rects[index - 1].right - 0.5); }), // CHANGE
        surface: getComputedStyle(document.querySelector('.usl-scheduler-dialog')).backgroundColor }; // CHANGE
} // CHANGE

/** Let native ResizeObserver callbacks settle after error growth and removal in the transformed host. */ // CHANGE
async function verifyTimingErrorGrowth(stage) { // CHANGE
    const popup = document.querySelector('[data-scheduler-timing-popover]'), error = popup?.querySelector('.usl-scheduler-timing-error'); // CHANGE
    if (!error) return null; // CHANGE
    const container = document.querySelector('.usl-scheduler-dialog'), trigger = document.querySelector('[data-scheduler-timing-summary="' + stage + '"]'); // CHANGE
    const state = { popup, trigger, anchor: document.querySelector('[data-usl-lifecycle-stage="' + stage + '"]') || trigger, placement: 'above-left' }; // CHANGE
    const reposition = () => positionSchedulerPopover(state, container), observer = new ResizeObserver(reposition); observer.observe(popup); observer.observe(container); // CHANGE
    const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); // CHANGE
    const original = { text: error.textContent, hidden: error.hidden }, before = popup.getBoundingClientRect(); // CHANGE
    error.textContent = 'The entered value is invalid. Review the available lead-day ranges and enter a valid number. '.repeat(8); error.hidden = false; await frame(); // CHANGE
    const expanded = popup.getBoundingClientRect(), dialog = container.getBoundingClientRect(); // CHANGE
    const bounds = () => { const r = popup.getBoundingClientRect(); return r.left >= Math.max(8, dialog.left + 8) - 1 && r.right <= Math.min(innerWidth - 8, dialog.right - 8) + 1 && r.top >= Math.max(8, dialog.top + 8) - 1 && r.bottom <= Math.min(innerHeight - 8, dialog.bottom - 8) + 1; }; // CHANGE
    const expandedFits = bounds(), grewUpward = expanded.top <= before.top + 1 && expanded.height > before.height; // CHANGE
    error.textContent = 'A very long validation explanation. '.repeat(2000); await frame(); // CHANGE
    const longFits = bounds(), scrolls = popup.scrollHeight > popup.clientHeight; // CHANGE
    error.textContent = original.text; error.hidden = original.hidden; await frame(); observer.disconnect(); // CHANGE
    const restored = popup.getBoundingClientRect(); // CHANGE
    return { expandedFits, grewUpward, longFits, scrolls, restored: Math.abs(restored.top - before.top) <= 1 && Math.abs(restored.left - before.left) <= 1 }; // CHANGE
} // CHANGE

app.whenReady().then(async () => { // CHANGE
    fs.mkdirSync(output, { recursive: true }); // CHANGE
    const win = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { sandbox: false, backgroundThrottling: false } }); // CHANGE
    const fixtures = [], results = []; // CHANGE
    /** Use production positioning after Chromium lays out both themes and widths. */ // CHANGE
    async function render(f, name, stage = null, hoverAbbr = null) { // CHANGE
        const markup = snapshot(f.getDialog()); // CHANGE
        for (const theme of ['parchment', 'midnight']) for (const width of [1200, 760]) { // CHANGE
            win.setContentSize(width, 900); // CHANGE
            const file = path.join(output, name + '-' + theme + '-' + width + '.html'); // CHANGE
            fs.writeFileSync(file, '<!doctype html><html data-trellis-dialog-theme="' + theme + '"><head><meta charset="utf-8"><style>' + surfaceCSS + '\nbody{margin:0;background:var(--trellis-surface-canvas);font:13px Arial}.geDialog{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:calc(100vw - 32px);height:calc(100vh - 32px);padding:30px;border:1px solid var(--trellis-surface-border);overflow:hidden;box-sizing:border-box}.usl-scheduler-dialog{width:100%!important;height:100%!important;max-height:100%!important;border:1px solid var(--trellis-surface-border);border-radius:8px;box-sizing:border-box}</style></head><body class="trellis-surfaces"><div class="geDialog">' + markup + '</div></body></html>'); // CHANGE: exercise the real centered, transformed dialog containing block rather than an origin-aligned standalone root.
            await win.loadFile(file); // CHANGE
            const script = 'const tabsContainer=document.querySelector(".usl-scheduler-dialog");' + positionFunction + layoutFunction + applyFunction + tooltipFunction; // CHANGE
            const measurements = await win.webContents.executeJavaScript(script + '(' + measureTimingLayout.toString() + ')(' + JSON.stringify(stage) + ',' + JSON.stringify(hoverAbbr) + ')'); // CHANGE
            assert.equal(measurements.overflow, false, name + ' body fits'); assert.equal(measurements.summaryOverflow, false, name + ' summaries fit'); assert.equal(measurements.hiddenControls, true); // CHANGE
            assert.equal(measurements.markerOverlap, false, name + ' markers remain clickable'); // CHANGE
            assert.equal(measurements.popupOverflow, false, name + ' long default labels and validation fit'); assert.equal(measurements.tooltipFits, true, name + ' tooltip fits'); // CHANGE
            if (measurements.popup) { const r = measurements.popup, d = measurements.dialog; assert.ok(r.left >= Math.max(8, d.left + 8) - 1 && r.right <= Math.min(measurements.viewport.width - 8, d.right - 8) + 1 && r.top >= Math.max(8, d.top + 8) - 1 && r.bottom <= Math.min(measurements.viewport.height - 8, d.bottom - 8) + 1, name + ' popover fits both transformed dialog and viewport'); assert.equal(measurements.aboveLeftAligned, true, name + ' bottom-right corner anchors above-left'); } // CHANGE
            const growth = await win.webContents.executeJavaScript('(' + verifyTimingErrorGrowth.toString() + ')(' + JSON.stringify(stage) + ')'); // CHANGE
            if (growth) for (const [check, passed] of Object.entries(growth)) assert.equal(passed, true, name + ' error layout: ' + check); // CHANGE
            await win.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))'); // CHANGE: capture the measured position after Chromium paints scrolling and layout.
            fs.writeFileSync(file.replace(/\.html$/, '.png'), (await win.webContents.capturePage()).toPNG()); results.push({ name, theme, width, ...measurements, growth }); // CHANGE
        } // CHANGE
    } // CHANGE
    try { // CHANGE
        const direct = createSchedulerOverlapFixture(); fixtures.push(direct); direct.plants[0].plant_name = 'Radish with a very long crop name for checking default-option wrapping'; await direct.open(); await render(direct, 'direct'); // CHANGE
        await render(direct, 'he-hover', null, 'HE'); await render(direct, 'hs-hover', null, 'HS'); // CHANGE
        for (const [abbr, stage] of [['HS', 'HARVEST_START'], ['HE', 'HARVEST_END']]) { // CHANGE
            [...direct.getDialog().querySelectorAll('[data-usl-lifecycle-marker]')].find(marker => marker.textContent === abbr).click(); // CHANGE
            await waitFor(() => direct.getDialog().querySelector('[data-scheduler-timing-popover]')); await render(direct, abbr.toLowerCase(), stage); // CHANGE
            direct.getDialog().querySelector('[aria-label="Close timing editor"]').click(); // CHANGE
        } // CHANGE
        const transplant = createSchedulerOverlapFixture(null, { cropAttrs: { method_id: 'transplant.indoor', method_category_id: 'transplant', transplant_date: '2026-10-24' } }); fixtures.push(transplant); transplant.plants[0].days_transplant = 7; await transplant.open(); await render(transplant, 'transplant'); // CHANGE
        await render(transplant, 'transplant-hover', null, 'T'); // CHANGE
        transplant.getDialog().querySelector('[data-scheduler-timing-summary="TRANSPLANT"]').click(); // CHANGE
        await waitFor(() => ![...transplant.getDialog().querySelectorAll('[data-scheduler-timing-popover] button')].find(button => button.textContent === 'Apply').disabled); await render(transplant, 'transplant-editor', 'TRANSPLANT'); // CHANGE
        const number = transplant.getDialog().querySelector('[data-scheduler-timing-popover] input[type=number]'); number.value = '3'; transplant.dispatch(number, 'input'); // CHANGE
        await waitFor(() => !transplant.getDialog().querySelector('.usl-scheduler-timing-error').hidden); await render(transplant, 'transplant-invalid', 'TRANSPLANT'); // CHANGE
        transplant.getDialog().querySelector('[aria-label="Close timing editor"]').click(); transplant.button('Cancel').click(); // CHANGE
        const { pending } = await transplant.openAllocation(); await render(transplant, 'allocation-locked'); transplant.button('Cancel').click(); await pending; // CHANGE
        for (const mode of ['biennial', 'perennial']) { // CHANGE
            const f = createSchedulerOverlapFixture(); fixtures.push(f); Object.assign(f.plants[0], { annual: 0, biennial: mode === 'biennial' ? 1 : 0, perennial: mode === 'perennial' ? 1 : 0, lifespan_years: mode === 'biennial' ? 2 : 3 }); await f.open(); // CHANGE
            if (mode === 'perennial') assert.equal(f.getDialog().querySelector('[data-scheduler-timing-summary]'), null); // CHANGE
            await render(f, mode); // CHANGE
        } // CHANGE
        fs.writeFileSync(path.join(output, 'measurements.json'), JSON.stringify(results, null, 2)); console.log('TIMING_VISUAL_RESULT:' + JSON.stringify({ output, cases: results.length })); // CHANGE
    } catch (error) { console.error(error); process.exitCode = 1; } // CHANGE
    finally { fixtures.forEach(f => f.close()); win.destroy(); app.exit(process.exitCode || 0); } // CHANGE
}); // CHANGE
