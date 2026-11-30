const assert = require('node:assert/strict'); // CHANGE
const fs = require('node:fs'); // CHANGE
const path = require('node:path'); // CHANGE
const { app, BrowserWindow } = require('electron'); // CHANGE
const { createSchedulerSummaryFixture, waitFor } = require('./scheduler-summary-fixture.cjs'); // CHANGE
const output = path.resolve(__dirname, '../../.test-artifacts/summary-visual', String(process.pid)); // CHANGE: generated markup must not rewrite tracked visual inputs or invalidate source manifests.
fs.mkdirSync(output, { recursive: true }); app.setPath('userData', path.join(output, 'profile-' + process.pid)); // CHANGE
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // CHANGE: match the existing Windows headless render harness.
const pluginDir = path.resolve(__dirname, '../../drawio/src/main/webapp/plugins/garden_planner_plugins'); // CHANGE
const scheduler = fs.readFileSync(path.join(pluginDir, 'Garden_Scheduler_Dialog.js'), 'utf8'); // CHANGE
const positionStart = scheduler.indexOf('    function positionSchedulerPopover('); // CHANGE
const positionFunction = scheduler.slice(positionStart, scheduler.indexOf('    let scheduleWarningPopoverId', positionStart)); // CHANGE: reuse the current scheduler-wide positioning helper.
const layoutStart = scheduler.indexOf('    function layoutLifecycleTimelineMarkerOffsets('); // CHANGE
const layoutFunction = scheduler.slice(layoutStart, scheduler.indexOf('    /** Share one tooltip', layoutStart)); // CHANGE
const markerStart = scheduler.indexOf('        function applyLifecycleTimelineMarkerOffsets('); // CHANGE
const markerFunction = scheduler.slice(markerStart, scheduler.indexOf('        function renderLifecycleTimelineTrack(', markerStart)); // CHANGE
const cleanup = (fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/js/trellis-personal-preferences.js'), 'utf8') + '\n' + fs.readFileSync(path.join(pluginDir, 'Trellis_UI_Cleanup.js'), 'utf8')), quote = String.fromCharCode(96); // CHANGE
const surfaceCSS = cleanup.slice(cleanup.indexOf('function ensureSurfaceStyles')).split('style.textContent = ' + quote)[1].split(quote + ';')[0]; // CHANGE

/** Preserve live properties when rendering the production DOM in Chromium. */ // CHANGE
function snapshot(element) { // CHANGE
    const clone = element.cloneNode(true), fields = element.querySelectorAll('input,select,textarea'); // CHANGE
    const styled = element.querySelectorAll('[style]'); clone.querySelectorAll('[style]').forEach((node, index) => node.setAttribute('style', styled[index].style.cssText)); // CHANGE: preserve live !important visibility that JSDOM omits from serialized style attributes.
    clone.querySelectorAll('input,select,textarea').forEach((node, index) => { // CHANGE
        if (node.tagName === 'SELECT') [...node.options].forEach(option => option.toggleAttribute('selected', option.value === fields[index].value)); // CHANGE
        else if (node.tagName === 'TEXTAREA') node.textContent = fields[index].value; // CHANGE
        else { node.setAttribute('value', fields[index].value); node.toggleAttribute('checked', fields[index].checked); } // CHANGE
    }); return clone.outerHTML; // CHANGE
} // CHANGE

/** Check actual rendered bounds, including responsive summary columns and the floating bed popover. */ // CHANGE
function measure() { // CHANGE
    const dialog = document.querySelector('.usl-scheduler-dialog'), popup = dialog.querySelector('[data-scheduler-bed-popover]'); // CHANGE
    for (const track of new Set([...dialog.querySelectorAll('[data-usl-lifecycle-marker]')].map(marker => marker.parentElement))) applyLifecycleTimelineMarkerOffsets(track); // CHANGE
    if (popup) positionSchedulerPopover({ popup, trigger: dialog.querySelector('[data-scheduler-bed-context]') }, dialog); // CHANGE
    const summary = dialog.querySelector('.usl-scheduler-summary'), items = [...summary.querySelectorAll('[data-scheduler-summary-field]')].filter(node => !node.hidden); // CHANGE
    const rectangles = items.map(node => { const r = node.getBoundingClientRect(); return { key: node.dataset.schedulerSummaryField, top: r.top, left: r.left, right: r.right }; }); // CHANGE
    const rect = popup?.getBoundingClientRect(); // CHANGE
    return { width: innerWidth, overflow: document.body.scrollWidth > innerWidth + 1 || summary.scrollWidth > summary.clientWidth + 1, rectangles, // CHANGE
        fieldOverflow: items.some(node => node.scrollWidth > node.clientWidth + 1), // CHANGE
        year: summary.querySelector('[aria-label="Season start year"]').value, headerInputs: dialog.querySelector('.usl-scheduler-header').querySelectorAll('input').length, // CHANGE
        popupFits: !rect || rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight, // CHANGE
        editLink: !popup || getComputedStyle(popup.querySelector('.usl-scheduler-timing-link')).textDecorationLine.includes('underline'), // CHANGE
        child: !!document.querySelector('.trellis-bed-conditions-editor') }; // CHANGE
} // CHANGE

app.whenReady().then(async () => { // CHANGE
    const win = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { sandbox: false, backgroundThrottling: false } }), results = []; // CHANGE
    const f = createSchedulerSummaryFixture(); // CHANGE
    /** Render both production themes at desktop and narrow widths after each meaningful editor state. */ // CHANGE
    async function render(name) { // CHANGE
        const markup = f.stack.map((entry, index) => '<div class="summary-check-' + (index ? 'child' : 'root') + '">' + snapshot(entry.element) + '</div>').join(''); // CHANGE
        for (const theme of ['parchment', 'midnight']) for (const width of [1200, 760, 480]) { // CHANGE
            win.setContentSize(width, 900); const file = path.join(output, name + '-' + theme + '-' + width + '.html'); // CHANGE
            const css = 'body{margin:16px;background:var(--trellis-surface-canvas);font:13px Arial}.usl-scheduler-dialog{width:calc(100vw - 32px)!important;height:calc(100vh - 32px)!important;max-height:calc(100vh - 32px)!important;box-sizing:border-box;border:1px solid var(--trellis-surface-border);border-radius:8px}.summary-check-child{position:fixed;inset:20px auto 20px 50%;transform:translateX(-50%);width:min(520px,calc(100vw - 32px));z-index:11000;background:var(--trellis-surface-base);border:1px solid var(--trellis-surface-border);border-radius:8px}'; // CHANGE
            fs.writeFileSync(file, '<!doctype html><html data-trellis-dialog-theme="' + theme + '"><head><meta charset="utf-8"><style>' + surfaceCSS + css + '</style></head><body class="trellis-surfaces">' + markup + '</body></html>'); // CHANGE
            await win.loadFile(file); // CHANGE
            const state = await win.webContents.executeJavaScript('(()=>{try{const tabsContainer=document.querySelector(".usl-scheduler-dialog");' + positionFunction + layoutFunction + markerFunction + 'return (' + measure.toString() + ')();}catch(error){return {rendererError:error.stack};}})()'); // CHANGE
            assert.equal(state.rendererError, undefined, state.rendererError); // CHANGE: retain the renderer failure instead of Electron's generic IPC error.
            assert.equal(state.overflow, false, name + ' fits viewport at ' + width); assert.equal(state.fieldOverflow, false, name + ' fields fit at ' + width); assert.equal(state.popupFits, true); assert.equal(state.headerInputs, 0); // CHANGE
            assert.equal(state.editLink, true); // CHANGE
            if (width === 1200) { assert.ok(state.rectangles.every(rect => Math.abs(rect.top - state.rectangles[0].top) < 1)); assert.deepEqual(state.rectangles.map(rect => rect.key), ['crop', 'context', 'feasibility', 'bed', 'year']); } // CHANGE
            if (name === 'nested-editor') assert.equal(state.child, true); // CHANGE
            fs.writeFileSync(file.replace(/\.html$/, '.png'), (await win.webContents.capturePage()).toPNG()); results.push({ name, theme, ...state }); // CHANGE
        } // CHANGE
    } // CHANGE
    try { // CHANGE
        f.bed.setAttribute('label', 'Bed 1 — long garden bed name that must wrap within the summary'); // CHANGE
        await f.open(); const dialog = f.getDialog(), date = f.schedulerConfig.capture().formState.startISO; await render('summary'); // CHANGE: the selected sow date is independent of lifespan field order.
        dialog.querySelector('[data-scheduler-bed-context]').click(); await render('bed-popover'); // CHANGE
        dialog.querySelector('[aria-label="Close bed conditions"]').click(); await f.editBed(); await render('nested-editor'); // CHANGE
        const sun = f.bedControl('Sun exposure'); sun.value = 'full_sun'; f.dispatch(sun, 'change'); f.button('Save').click(); // CHANGE
        await waitFor(() => f.stack.length === 1 && f.api.__testWindow.document.activeElement === dialog.querySelector('[data-scheduler-bed-context]')); // CHANGE
        assert.equal(f.getDialog(), dialog); assert.equal(f.schedulerConfig.capture().formState.startISO, date); assert.equal(f.schedulerConfig.capture().formState.bedProfile.sunExposure, 'full_sun'); // CHANGE: verify sow-date preservation after moving lifespan end into Crop.
        await waitFor(() => !/calculating/i.test(dialog.querySelector('.usl-crop-combobox-button')?.textContent || '')); await render('returned'); // CHANGE: capture the completed suitability refresh rather than a transient loading label.
        assert.equal(f.decisions.includes('decision'), false); f.button('Cancel').click(); assert.equal(f.api.__testWindow.TrellisGardenBeds.readBedConditions(f.bed).sunExposure, 'full_sun'); // CHANGE
        fs.writeFileSync(path.join(output, 'measurements.json'), JSON.stringify(results, null, 2)); console.log('SCHEDULER_SUMMARY_ELECTRON_OK:' + JSON.stringify({ cases: results.length, output })); // CHANGE
    } catch (error) { console.error(error); process.exitCode = 1; } // CHANGE
    finally { while (f.stack.length) f.ui.hideDialog(); f.close(); win.destroy(); app.exit(process.exitCode || 0); } // CHANGE
}); // CHANGE

// CHANGE: isolated renderers load the production preference dependency before shared surfaces.
