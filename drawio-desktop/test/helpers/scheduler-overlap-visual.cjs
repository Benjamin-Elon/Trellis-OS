const assert = require('node:assert/strict'); // CHANGE
const fs = require('node:fs'); // CHANGE
const path = require('node:path'); // CHANGE
const { app, BrowserWindow } = require('electron'); // CHANGE

// Render production dialog output in Chromium; graph/event behavior is covered by the integration suite. // CHANGE
app.disableHardwareAcceleration(); // CHANGE
app.commandLine.appendSwitch('disable-gpu'); // CHANGE
app.commandLine.appendSwitch('in-process-gpu'); // CHANGE: match the existing Windows visual fixtures when GPU subprocess DLLs are unavailable.
const profile = path.join(app.getPath('temp'), 'trellis-overlap-visual-' + process.pid); // CHANGE
fs.mkdirSync(profile, { recursive: true }); app.setPath('userData', profile); // CHANGE
const outputDir = path.resolve(process.argv[2] || path.join(app.getPath('temp'), 'trellis-overlap-visual')); // CHANGE
const scheduler = fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Scheduler_Dialog.js'), 'utf8'); // CHANGE
const layoutStart = scheduler.indexOf('    function layoutLifecycleTimelineMarkerOffsets('), markerStart = scheduler.indexOf('        function applyLifecycleTimelineMarkerOffsets('); // CHANGE
const markerLayout = scheduler.slice(layoutStart, scheduler.indexOf('    /** Share one tooltip', layoutStart)) + scheduler.slice(markerStart, scheduler.indexOf('        function renderLifecycleTimelineTrack(', markerStart)); // CHANGE: snapshots reuse production marker geometry.

/** Reflect live form properties so the rendered snapshot matches the actual open dialog. */ // CHANGE
function dialogHTML(dialog) { // CHANGE
    const clone = dialog.cloneNode(true); // CHANGE
    const styled = dialog.querySelectorAll('[style]'); clone.querySelectorAll('[style]').forEach((node, index) => node.setAttribute('style', styled[index].style.cssText)); // CHANGE: preserve live !important visibility, which JSDOM omits from serialized attributes.
    const controls = dialog.querySelectorAll('input, select, textarea'); // CHANGE
    clone.querySelectorAll('input, select, textarea').forEach((control, index) => { // CHANGE
        const source = controls[index]; // CHANGE
        if (control.tagName === 'SELECT') Array.from(control.options).forEach(option => option.toggleAttribute('selected', option.value === source.value)); // CHANGE
        else { control.setAttribute('value', source.value); control.toggleAttribute('checked', source.checked); } // CHANGE
    }); // CHANGE
    return '<!doctype html><html><head><meta charset="utf-8"><style>body{margin:16px;background:#eef2f7}body>.usl-scheduler-dialog{width:calc(100vw - 32px)!important;height:calc(100vh - 32px)!important;max-height:calc(100vh - 32px)!important;border:1px solid #cbd5e1;border-radius:8px;box-shadow:0 8px 24px #0002}</style></head><body>' + clone.outerHTML + '</body></html>'; // CHANGE
} // CHANGE

app.whenReady().then(async () => { // CHANGE
    fs.mkdirSync(outputDir, { recursive: true }); // CHANGE
    const win = new BrowserWindow({ show: false, width: 1500, height: 1000, webPreferences: { sandbox: false, backgroundThrottling: false } }); // CHANGE
    const results = []; // CHANGE
    try { // CHANGE
        const { createSchedulerOverlapFixture } = require('./scheduler-overlap-fixture.cjs'); // CHANGE: report fixture import failures through the normal test diagnostics.
        for (const scenario of ['basil', 'dense', 'warning']) for (const mode of scenario === 'warning' ? ['edit'] : ['edit', 'allocate']) { // CHANGE
            const f = createSchedulerOverlapFixture(); // CHANGE
            let pending, editor; // CHANGE
            try { // CHANGE
                if (scenario === 'dense') { // CHANGE
                    f.planting('lettuce', { plant_id: '3', plant_name: 'Lettuce with a long variety label for wrapping', variety_name: 'Autumn selection', sow_date: '2026-10-18', harvest_end: '2026-12-01' }); // CHANGE
                    f.planting('carrot', { plant_id: '5', plant_name: 'Carrot', sow_date: '2026-10-20', harvest_end: '2026-12-15' }); // CHANGE
                    f.planting('previous', { plant_id: '3', plant_name: 'Lettuce', sow_date: '2026-08-01', harvest_end: '2026-10-01' }); // CHANGE
                    f.planting('following', { plant_id: '4', plant_name: 'Fennel', sow_date: '2027-02-01', harvest_end: '2027-04-01' }); // CHANGE
                } // CHANGE
                if (scenario === 'warning') { // CHANGE: reproduce the screenshot's warmth/yield warnings without changing the calculation engine.
                    f.api.__testWindow.Trellis = { sharing: { registerEditor(config) { editor = config; return { acquire: async () => true, touch() {}, dispose() {}, frozen: () => false }; } } }; // CHANGE
                    f.plants[0].plant_name = 'Dill'; f.crop.setAttribute('plant_name', 'Dill'); // CHANGE
                    f.plants[1].plant_name = 'Kale'; f.basil.setAttribute('plant_name', 'Kale'); f.state.relationships = []; // CHANGE
                } // CHANGE
                if (mode === 'edit') await f.open(); else ({ pending } = await f.openAllocation()); // CHANGE
                if (scenario === 'warning') { // CHANGE
                    const draft = editor.capture(), season = draft.formState.sowingSeasons[0]; // CHANGE
                    const warmth = { type: 'insufficient_gdd_scaled_fallback', deadlineSource: 'fall frost', message: 'There is not enough growing-degree accumulation to reach maturity; using 1.56x scaled GDD through the fall frost for schedule anchors.' }; // CHANGE
                    draft.formState.scheduleWarnings = [warmth, { type: 'yield_multiplier_below_minimum', message: 'Selected date predicts a 66% yield reduction (34% of normal yield), below your 50% minimum.' }]; // CHANGE
                    season.segments = [{ status: 'warning', startISO: season.startISO, endISO: season.endISO, warnings: [{ ...warmth, message: warmth.message.replace('1.56x', '1.00x') }] }]; // CHANGE
                    await editor.restore(draft); // CHANGE
                    const fields = Object.fromEntries(['crop', 'context', 'feasibility'].map(key => [key, f.getDialog().querySelector(`[data-scheduler-summary-field="${key}"] .usl-scheduler-summary-value`)])); // CHANGE
                    f.api.updateScheduleSummary({ fields, warningPopover: { close() {} } }, f.api.buildScheduleViewState({ plantName: 'Dill', cityName: 'Langley', scheduleWarnings: draft.formState.scheduleWarnings })); // CHANGE: render explicit diagnostic fixture data through production formatting after restoration recalculates the schedule.
                } // CHANGE
                const html = dialogHTML(f.getDialog()); // CHANGE
                const name = `${mode}-${scenario}`; // CHANGE
                const htmlPath = path.join(outputDir, name + '.html'); // CHANGE
                fs.writeFileSync(htmlPath, html); // CHANGE
                for (const width of [1500, 700]) { // CHANGE: verify the actual compact rows at desktop and narrow dialog widths.
                    win.setSize(width, 1000); // CHANGE
                    let loadTimer; // CHANGE: a renderer startup failure must produce a bounded diagnostic instead of hanging verification.
                    try { await Promise.race([win.loadFile(htmlPath), new Promise((_, reject) => { loadTimer = setTimeout(() => reject(new Error('Visual renderer did not load ' + name + ' at ' + width)), 20000); })]); } finally { clearTimeout(loadTimer); } // CHANGE
                    await win.webContents.executeJavaScript('(()=>{const tabsContainer=document.querySelector(".usl-scheduler-dialog");' + markerLayout + ';for(const track of new Set([...tabsContainer.querySelectorAll("[data-usl-lifecycle-marker]")].map(marker=>marker.parentElement)))applyLifecycleTimelineMarkerOffsets(track);})()'); // CHANGE
                    const measurements = await win.webContents.executeJavaScript(`(() => { // CHANGE
                        const timing = document.querySelector('[data-scheduler-timing]'); // CHANGE
                        const compatibility = document.querySelector('[data-scheduler-compatibility]'); // CHANGE
                        const lanes = Array.from(document.querySelectorAll('[data-scheduler-context-date]')); // CHANGE
                        const summary = document.querySelector('[data-scheduler-summary-field=feasibility] .usl-scheduler-summary-value'); // CHANGE
                        return {width:innerWidth,timing:timing.textContent,compatibility:compatibility.textContent,summary:summary.textContent,technical:/scaled GDD|Growing degree days/.test(document.querySelector('.usl-scheduler-dialog').outerHTML),lanes:lanes.map(lane=>({id:lane.dataset.schedulerContextDate,text:lane.textContent,overflow:lane.scrollWidth>lane.clientWidth+1,marker:!!lane.querySelector('[data-scheduler-context-marker]')})),bodyOverflow:document.querySelector('.usl-scheduler-body').scrollWidth>document.querySelector('.usl-scheduler-body').clientWidth+1}; // CHANGE
                    })()`); // CHANGE
                    assert.match(measurements.timing, /starts|gap/); // CHANGE
                    assert.match(measurements.compatibility, /companion overlap|compatibility unknown/); // CHANGE
                    assert.equal(measurements.bodyOverflow, false); // CHANGE
                    assert.ok(measurements.lanes.every(lane => !lane.overflow)); // CHANGE
                    assert.ok(measurements.lanes.every(lane => !lane.marker)); assert.equal(measurements.technical, false); // CHANGE
                    if (scenario === 'warning') assert.equal(measurements.summary, 'Too little warmth before frost; dates approximate.Yield: 34% of normal (minimum: 50%).'); // CHANGE
                    fs.writeFileSync(path.join(outputDir, name + '-' + width + '.png'), (await win.webContents.capturePage()).toPNG()); // CHANGE
                    if (width === 700) { // CHANGE: narrow dialogs scroll vertically, so also inspect the nearby rows below the fold.
                        await win.webContents.executeJavaScript('document.querySelector("[data-scheduler-nearby-plantings]").scrollIntoView({block:"end"});void 0'); // CHANGE
                        fs.writeFileSync(path.join(outputDir, name + '-' + width + '-timeline.png'), (await win.webContents.capturePage()).toPNG()); // CHANGE
                    } // CHANGE
                    results.push({ name, ...measurements }); // CHANGE
                } // CHANGE
            } finally { // CHANGE
                f.button('Cancel')?.click(); if (pending) await pending; f.close(); // CHANGE
            } // CHANGE
        } // CHANGE
        fs.writeFileSync(path.join(outputDir, 'measurements.json'), JSON.stringify(results, null, 2)); // CHANGE
        console.log('OVERLAP_VISUAL_RESULT:' + JSON.stringify({ outputDir, results })); // CHANGE
    } catch (error) { console.error(error); process.exitCode = 1; } // CHANGE
    finally { win.destroy(); app.exit(process.exitCode || 0); } // CHANGE
}); // CHANGE
