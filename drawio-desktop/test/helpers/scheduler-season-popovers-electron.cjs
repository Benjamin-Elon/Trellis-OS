const assert = require('node:assert/strict'); // CHANGE
const fs = require('node:fs'); // CHANGE
const path = require('node:path'); // CHANGE
const { app, BrowserWindow } = require('electron'); // CHANGE
const { createSchedulerSeasonFixture } = require('./scheduler-season-fixture.cjs'); // CHANGE

const output = path.resolve(__dirname, '../../.test-artifacts/season-popovers-electron', String(process.pid)); // CHANGE
fs.mkdirSync(output, { recursive: true }); app.setPath('userData', path.join(output, 'profile')); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // CHANGE: use the existing scheduler fixture's hidden-window renderer configuration.
const webapp = path.resolve(__dirname, '../../drawio/src/main/webapp'); // CHANGE
const source = fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Garden_Scheduler_Dialog.js'), 'utf8'); // CHANGE
const geometry = source.slice(source.indexOf('    function positionSchedulerPopover('), source.indexOf('    let scheduleWarningPopoverId')); // CHANGE
const explanations = source.slice(source.indexOf('    let scheduleWarningPopoverId'), source.indexOf('    /** Preview interactive bed information')); // CHANGE
const highlight = source.slice(source.indexOf('        function highlightHarvestInterval('), source.indexOf('        /** Clear active timeline interactions'));
const registration = source.slice(source.indexOf('        const timelineWindowPopover = createScheduleSummaryWarningPopover(timelineWrap'), source.indexOf('        /** Resolve a window after timeline redraws')); // CHANGE
const controls = source.slice(source.indexOf('        /** Resolve a window after timeline redraws'), source.indexOf('        /** Resolve the editable primary date')); // CHANGE
const cleanup = fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8'), quote = String.fromCharCode(96); // CHANGE
const surfaceCSS = cleanup.slice(cleanup.indexOf('function ensureSurfaceStyles')).split('style.textContent = ' + quote)[1].split(quote + ';')[0]; // CHANGE

/** Serialize actual scheduler markup and live form properties; interactive popup handlers are installed from production below. */ // CHANGE
function snapshot(dialog) { // CHANGE
    const clone = dialog.cloneNode(true), styled = dialog.querySelectorAll('[style]'), fields = dialog.querySelectorAll('input,select'); // CHANGE
    clone.querySelectorAll('[style]').forEach((element, index) => element.setAttribute('style', styled[index].style.cssText)); // CHANGE
    clone.querySelectorAll('input,select').forEach((element, index) => { // CHANGE
        if (element.tagName === 'SELECT') [...element.options].forEach(option => option.toggleAttribute('selected', option.value === fields[index].value)); // CHANGE
        else { element.setAttribute('value', fields[index].value); element.toggleAttribute('checked', fields[index].checked); } // CHANGE
    }); return clone.outerHTML; // CHANGE
} // CHANGE

/** Observe production placement after real hover/click handlers run; this function never adjusts coordinates. */ // CHANGE
function measure() { // CHANGE
    const popup = document.querySelector('[data-scheduler-window-popover],[data-scheduler-season-popover]'); // CHANGE
    const root = document.querySelector('[data-scheduler-timeline]'), body = document.querySelector('.usl-scheduler-body'), trigger = root.querySelector('[data-scheduler-window-kind=compatible]'); // CHANGE
    if (!popup) return null; // CHANGE
    const r = popup.getBoundingClientRect(), bounds = root.getBoundingClientRect(), clip = body.getBoundingClientRect(), anchor = trigger.getBoundingClientRect(); // CHANGE
    const left = Math.max(bounds.left + 8, Math.min(anchor.left + anchor.width / 2 - r.width / 2, bounds.right - 8 - r.width)); // CHANGE
    return { centered: Math.abs(r.left - left) < 1, aboveOrBelow: Math.abs(r.bottom - (anchor.top - 8)) < 1 || Math.abs(r.top - (anchor.bottom + 8)) < 1, horizontalFit: r.left >= bounds.left + 7 && r.right <= bounds.right - 7, verticalFit: r.top >= clip.top + 7 && r.bottom <= clip.bottom - 7, overflow: popup.scrollWidth > popup.clientWidth + 1, picker: !!popup.querySelector('select'), value: popup.querySelector('select')?.value }; // CHANGE
} // CHANGE

app.whenReady().then(async () => { // CHANGE
    const win = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { sandbox: false, backgroundThrottling: false } }), fixtures = [], results = []; // CHANGE
    win.webContents.on('console-message', event => { if (/Error|ReferenceError/.test(event.message)) console.error(event.message); }); // CHANGE
    const run = script => win.webContents.executeJavaScript(script); // CHANGE
    const paint = () => run('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))'); // CHANGE
    try { // CHANGE
        for (const mode of ['single', 'multiple', 'dirty']) { // CHANGE
            const f = await createSchedulerSeasonFixture(null, { multiple: mode === 'multiple' }); fixtures.push(f); // CHANGE
            if (mode === 'dirty') { f.marker('HARVEST_END').click(); const input = f.dialog.querySelector('[data-scheduler-timing-popover] [data-timing-days]'); input.value = '14'; f.dispatch(input, 'input'); } // CHANGE
            const markup = snapshot(f.dialog), seasons = JSON.stringify(f.capture().formState.sowingSeasons); // CHANGE
            for (const theme of ['parchment', 'midnight']) for (const width of [1200, 760]) for (const height of [900, 650]) { // CHANGE
                win.setContentSize(width, height); const name = `${mode}-${theme}-${width}-${height}`, html = path.join(output, name + '.html'); // CHANGE
                fs.writeFileSync(html, '<!doctype html><html data-trellis-dialog-theme="' + theme + '"><head><style>' + surfaceCSS + 'body{margin:0;font:13px Arial}.geDialog{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:calc(100vw - 32px);height:calc(100vh - 32px);padding:30px;box-sizing:border-box;overflow:hidden}.usl-scheduler-dialog{width:100%!important;height:100%!important;max-height:100%!important;box-sizing:border-box}</style></head><body class="trellis-surfaces"><div class="geDialog">' + markup + '</div></body></html>'); // CHANGE
                await win.loadFile(html); // CHANGE
                await run('const canvasPresentation = null;'); // CHANGE: this harness mounts the standalone dialog handlers.
                await run(`const timelineWrap=document.querySelector('[data-scheduler-timeline]'),tabsContainer=document.querySelector('.usl-scheduler-dialog'),tabsBody=document.querySelector('.usl-scheduler-body'),sowingSeasonSel=document.querySelector('select[aria-label="Sowing season"]'),sowingSeasonRowObj={row:sowingSeasonSel.parentElement};let seasonPopover=null,timingPopover=document.querySelector('[data-scheduler-timing-popover]')?{popup:document.querySelector('[data-scheduler-timing-popover]')}:null,timingNavigationBusy=false;const formState={sowingSeasons:${seasons}},lifecycleTimelineTrack=timelineWrap.querySelector('[data-usl-lifecycle-marker]')?.parentElement,mxUtils={button(label,callback){const button=document.createElement('button');button.type='button';button.textContent=label;button.addEventListener('click',callback);return button;}};function continuationInputKey(){return 'live';}function normalizeSowingSeasons(windows){return windows;}function highlightLifecycleTimelineRow(){}function runUiAsync(label,operation){return operation();}function clearLifecycleTimelineInteraction(){timelineWindowPopover.close();closeSeasonPopover();if(timingPopover){timingPopover.popup.remove();timingPopover=null;}}` + geometry + explanations + highlight + registration + controls); // CHANGE
                const point = await run(`(()=>{const trigger=timelineWrap.querySelector('[data-scheduler-window-kind=compatible]');trigger.scrollIntoView({block:'center'});const r=trigger.getBoundingClientRect();return{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};})()`); // CHANGE
                await paint(); win.webContents.sendInputEvent({ type: 'mouseMove', ...point }); await paint(); // CHANGE
                if (mode === 'dirty') { // CHANGE
                    assert.equal(await run(`!!document.querySelector('[data-scheduler-timing-popover]')&&!document.querySelector('[data-scheduler-window-popover]')&&document.querySelector('[data-scheduler-timing-popover] [data-timing-days]').value==='14'`), true, name + ' hover preserves unfinished timing'); // CHANGE
                } else { // CHANGE
                    if (mode === 'multiple') { assert.equal(await run(`!!document.querySelector('[data-scheduler-window-popover]')`), false); win.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...point }); win.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...point }); await paint(); } // CHANGE
                    const result = await run('(' + measure.toString() + ')()'); // CHANGE
                    assert.ok(result, name + ' production handlers open the popup: ' + await run(`JSON.stringify({point:${JSON.stringify(point)},hit:document.elementFromPoint(${point.x},${point.y})?.outerHTML,season:!!seasonPopover,windows:formState.sowingSeasons.length})`)); // CHANGE
                    for (const key of ['centered', 'aboveOrBelow', 'horizontalFit', 'verticalFit']) assert.equal(result[key], true, name + ' ' + key); // CHANGE
                    assert.equal(result.overflow, false); assert.equal(result.picker, mode === 'multiple'); if (result.picker) assert.equal(result.value, 'autumn'); // CHANGE
                    results.push({ name, ...result }); fs.writeFileSync(path.join(output, name + '.png'), (await win.webContents.capturePage()).toPNG()); // CHANGE
                    if (mode === 'multiple') { // CHANGE
                        const picker = await run(`(() => { // CHANGE: reproduce the disabled saved date alongside longer seasonal descriptions.
                            const popup = document.querySelector('[data-scheduler-season-popover]'), select = popup.querySelector('select');
                            const saved = new Option('Saved date outside seasons (2026-12-12)', 'orphan', true, true);
                            saved.disabled = true; select.add(saved); select.value = saved.value;
                            select.add(new Option('Spring sowing window with an unusually long seasonal risk description', 'long'));
                            const box = popup.getBoundingClientRect(), field = select.getBoundingClientRect(), label = select.parentElement.getBoundingClientRect();
                            return { fits: popup.scrollWidth <= popup.clientWidth + 1 && field.right < box.right && field.left > box.left,
                                stacked: field.top > label.top + 10, width: box.width, saved: select.selectedOptions[0]?.text };
                        })()`); // CHANGE
                        assert.ok(picker.fits && picker.stacked, name + JSON.stringify(picker)); // CHANGE
                        assert.equal(picker.saved, 'Saved date outside seasons (2026-12-12)'); // CHANGE
                        if (width === 1200) assert.equal(picker.width, 400); // CHANGE
                        await run(`document.querySelector('[data-scheduler-season-popover]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));`); // CHANGE
                        assert.equal(await run(`!!document.querySelector('[data-scheduler-season-popover]')`), false); // CHANGE
                        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'RETURN' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'RETURN' }); await paint(); // CHANGE
                        assert.equal(await run(`!!document.querySelector('[data-scheduler-season-popover]')`), true, name + ' keyboard activation'); // CHANGE
                    } // CHANGE
                } // CHANGE
            } // CHANGE
        } // CHANGE
        fs.writeFileSync(path.join(output, 'measurements.json'), JSON.stringify(results, null, 2)); console.log('SEASON_POPOVERS_ELECTRON_OK:' + JSON.stringify({ output, layouts: results.length, hoverCases: 8 })); // CHANGE
    } catch (error) { console.error(error); process.exitCode = 1; } // CHANGE
    finally { fixtures.forEach(f => f.close()); win.destroy(); app.exit(process.exitCode || 0); } // CHANGE
}); // CHANGE
