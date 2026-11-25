const assert = require('node:assert/strict'); // CHANGE
const fs = require('node:fs'); // CHANGE
const path = require('node:path'); // CHANGE
const { app, BrowserWindow } = require('electron'); // CHANGE
process.on('uncaughtException', error => { fs.writeFileSync(path.join(__dirname, 'feasibility-warnings-visual-error.log'), error.stack); app.exit(1); }); // CHANGE
process.on('unhandledRejection', error => { fs.writeFileSync(path.join(__dirname, 'feasibility-warnings-visual-error.log'), String(error.stack || error)); app.exit(1); }); // CHANGE
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // CHANGE
app.commandLine.appendSwitch('force-device-scale-factor', '1'); // CHANGE
const outputDir = path.join(__dirname, 'feasibility-warning-preview'); // CHANGE
fs.mkdirSync(outputDir, { recursive: true }); app.setPath('userData', path.join(outputDir, 'profile')); // CHANGE
app.whenReady().then(async () => { // CHANGE
    const win = new BrowserWindow({ show: false, width: 1200, height: 620, webPreferences: { sandbox: false, backgroundThrottling: false } }); // CHANGE
    win.webContents.on('render-process-gone', (_event, details) => fs.writeFileSync(path.join(__dirname, 'feasibility-warnings-renderer.json'), JSON.stringify(details))); // CHANGE
    win.webContents.on('console-message', (_event, _level, message) => fs.appendFileSync(path.join(__dirname, 'feasibility-warnings-renderer-console.log'), String(message) + '\n')); // CHANGE
    const timeout = setTimeout(() => app.exit(1), 180000); timeout.unref(); // CHANGE
    let fixture; // CHANGE
    try { // CHANGE
        const { createSchedulerOverlapFixture } = require('../test/helpers/scheduler-overlap-fixture.cjs'); // CHANGE
        fixture = createSchedulerOverlapFixture(); await fixture.open(); // CHANGE
        const dialog = fixture.getDialog(), schedulerCSS = dialog.querySelector('style').textContent; // CHANGE
        const pluginDir = path.join(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins'); // CHANGE
        const source = fs.readFileSync(path.join(pluginDir, 'Garden_Scheduler_Dialog.js'), 'utf8'); // CHANGE
        const popoverSource = source.slice(source.indexOf('    /** Clamp scheduler popovers'), source.indexOf('    function renderScheduleSummary()')); // CHANGE
        const uiSource = fs.readFileSync(path.join(pluginDir, 'Trellis_UI_Cleanup.js'), 'utf8'); // CHANGE
        const surfaceCSS = uiSource.slice(uiSource.indexOf('function ensureSurfaceStyles')).match(/style.textContent = `([\s\S]*?)`;/)[1]; // CHANGE
        const warnings = [ // CHANGE
            { type: 'insufficient_gdd_scaled_fallback', summaryMessage: 'Not enough warmth to mature before fall frost; dates are approximate.', message: 'There is not enough growing-degree accumulation to reach maturity; using 1.06x scaled GDD through the fall frost for schedule anchors.', deadlineISO: '2027-10-27' }, // CHANGE
            { summaryMessage: 'Expected yield: 22% of normal—below your 50% minimum.', message: 'Selected date predicts a 78% yield reduction (22% of normal yield), below your 50% minimum.' } // CHANGE
        ]; // CHANGE
        const view = fixture.api.renderScheduleSummary(); // CHANGE
        fixture.api.updateScheduleSummary(view, fixture.api.buildScheduleViewState({ plantName: 'Celery', cityName: 'Langley', scheduleWarnings: warnings })); // CHANGE
        view.fields.bed.textContent = 'Bed 1'; view.fields.year.textContent = '2027'; view.root.dataset.schedulerHasBed = 'true'; // CHANGE
        win.webContents.debugger.attach('1.3'); // CHANGE
        const results = []; // CHANGE
        for (const width of [1200, 600]) for (const theme of ['parchment', 'midnight']) { // CHANGE
            win.setSize(width, 620); // CHANGE
            const html = `<!doctype html><html data-trellis-dialog-theme="${theme}"><head><meta charset="utf-8"><style>${surfaceCSS}\n${schedulerCSS}\nbody{margin:24px;font:13px Arial;background:var(--trellis-surface-canvas)}.usl-scheduler-dialog{container-type:inline-size;padding:12px;box-sizing:border-box;min-height:520px}.usl-scheduler-warning-popover{z-index:100}</style></head><body class="trellis-surfaces"><div class="usl-scheduler-dialog trellis-surfaces">${view.root.outerHTML}</div><script>${popoverSource}\nwindow.warningController=createScheduleSummaryWarningPopover(document.querySelector('.usl-scheduler-summary'));</script></body></html>`; // CHANGE
            const name = `warnings-${width}-${theme}`, htmlPath = path.join(outputDir, name + '.html'); // CHANGE
            fs.writeFileSync(htmlPath, html); await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)); // CHANGE
            await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }); // CHANGE
            const base = await win.webContents.executeJavaScript(`(() => { const triggers=[...document.querySelectorAll('.usl-scheduler-warning-trigger')]; const style=getComputedStyle(triggers[0]); return {count:triggers.length,overflow:document.body.scrollWidth>innerWidth,border:style.borderTopWidth,background:style.backgroundColor,decoration:style.textDecorationLine,rects:triggers.map(t=>{const r=t.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}})}; })()`); // CHANGE
            assert.equal(base.count, 2); assert.equal(base.overflow, false); assert.equal(base.border, '0px'); assert.equal(base.decoration, 'none'); // CHANGE
            fs.writeFileSync(path.join(outputDir, name + '.png'), (await win.webContents.capturePage()).toPNG()); // CHANGE
            const first = base.rects[0]; win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(first.x + 4), y: Math.round(first.y + 4) }); // CHANGE
            const hover = await win.webContents.executeJavaScript(`new Promise((resolve,reject)=>setTimeout(()=>{try { const popup=document.querySelector('[role=tooltip]'); if(!popup) throw Error('Hover must open the explanation'); const r=popup.getBoundingClientRect(),s=getComputedStyle(popup);resolve({text:popup.textContent,left:r.left,right:r.right,top:r.top,bottom:r.bottom,color:s.color,background:s.backgroundColor}); } catch(error) {console.error(error.stack);reject(error);} },150))`); // CHANGE
            assert.match(hover.text, /1.06x scaled GDD/); assert.match(hover.text, /does not mean enough warmth/); // CHANGE
            assert.ok(hover.left >= 8 && hover.right <= width - 8 && hover.top >= 8 && hover.bottom <= 612); // CHANGE
            fs.writeFileSync(path.join(outputDir, name + '-hover.png'), (await win.webContents.capturePage()).toPNG()); // CHANGE
            win.webContents.sendInputEvent({ type: 'mouseMove', x: 1, y: 1 }); // CHANGE
            await win.webContents.executeJavaScript('document.body.tabIndex=-1;document.body.focus()'); // CHANGE
            await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }); // CHANGE
            await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }); // CHANGE
            const focus = await win.webContents.executeJavaScript(`(() => { const t=document.querySelector('.usl-scheduler-warning-trigger');const s=getComputedStyle(t);return {active:document.activeElement===t,visible:t.matches(':focus-visible'),outline:s.outlineWidth,details:!!document.getElementById(t.getAttribute('aria-describedby'))};})()`); // CHANGE
            fs.appendFileSync(path.join(outputDir, 'focus-results.log'), JSON.stringify({width,theme,focus})+'\n'); // CHANGE
            assert.equal(focus.visible, true); assert.equal(focus.outline, '2px'); assert.equal(focus.details, true); // CHANGE
            await win.webContents.executeJavaScript('window.warningController.close()'); // CHANGE
            results.push({ width, theme, base, hover, focus }); // CHANGE
        } // CHANGE
        fs.writeFileSync(path.join(outputDir, 'measurements.json'), JSON.stringify(results, null, 2)); // CHANGE
        console.log('WARNING_VISUAL_RESULT:' + JSON.stringify({ outputDir, cases: results.length })); // CHANGE
    } catch (error) { fs.writeFileSync(path.join(__dirname, 'feasibility-warnings-visual-error.log'), error.stack); console.error(error); process.exitCode = 1; } // CHANGE
    finally { fixture?.close(); win.destroy(); app.exit(process.exitCode || 0); } // CHANGE
}); // CHANGE
