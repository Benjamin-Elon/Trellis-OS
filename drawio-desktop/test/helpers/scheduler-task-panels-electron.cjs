const assert = require('node:assert/strict'); // CHANGE
const fs = require('node:fs'); // CHANGE
const path = require('node:path'); // CHANGE
const { app, BrowserWindow } = require('electron'); // CHANGE
const { createSchedulerSummaryFixture, waitFor } = require('./scheduler-summary-fixture.cjs'); // CHANGE
const webapp = path.resolve(__dirname, '../../drawio/src/main/webapp'), output = path.resolve(__dirname, '../../.cache/task-panels-visual'); // CHANGE
fs.mkdirSync(output, { recursive: true }); app.setPath('userData', path.join(output, 'profile-' + process.pid)); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // CHANGE
const source = fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Garden_Scheduler_Dialog.js'), 'utf8'); // CHANGE
const layoutCode = source.slice(source.indexOf('    function installTaskPanelPreferences()'), source.indexOf('    /** Clamp shared popovers;')); // CHANGE
const cleanup = (fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/js/trellis-personal-preferences.js'), 'utf8') + '\n' + fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8')), quote = String.fromCharCode(96); // CHANGE
const surfaceCSS = cleanup.slice(cleanup.indexOf('function ensureSurfaceStyles')).split('style.textContent = ' + quote)[1].split(quote + ';')[0]; // CHANGE

/** Keep actual form values and inline visibility while moving the production DOM into Chromium. */ // CHANGE
function snapshot(element) { // CHANGE
    const clone = element.cloneNode(true), fields = element.querySelectorAll('input,select,textarea'), styled = element.querySelectorAll('[style]'); // CHANGE
    clone.querySelectorAll('[style]').forEach((node, index) => node.setAttribute('style', styled[index].style.cssText)); // CHANGE
    clone.querySelectorAll('input,select,textarea').forEach((node, index) => { // CHANGE
        const field = fields[index]; // CHANGE
        if (node.tagName === 'SELECT') [...node.options].forEach(option => option.toggleAttribute('selected', field.multiple ? [...field.selectedOptions].some(selected => selected.value === option.value) : option.value === field.value)); // CHANGE
        else if (node.tagName === 'TEXTAREA') node.textContent = field.value; // CHANGE
        else { node.setAttribute('value', field.value); node.toggleAttribute('checked', field.checked); } // CHANGE
    }); return clone.outerHTML; // CHANGE
} // CHANGE

/** Measure scrolling ownership and action visibility in the same Chromium engine as the desktop app. */ // CHANGE
function measure() { // CHANGE
    const dialog = document.querySelector('.usl-scheduler-dialog'), body = dialog.querySelector('.usl-scheduler-body'), list = dialog.querySelector('.usl-task-list'), editor = dialog.querySelector('.usl-task-editor'), footer = dialog.querySelector('.usl-scheduler-footer'), timeline = dialog.querySelector('.usl-task-preview'); // CHANGE
    const a = list.parentElement.getBoundingClientRect(), b = editor.parentElement.getBoundingClientRect(), f = footer.getBoundingClientRect(), d = dialog.getBoundingClientRect(), actions = editor.lastElementChild.getBoundingClientRect(), v = body.getBoundingClientRect(); // CHANGE
    return { split: body.dataset.taskSplit === 'true', sideBySide: b.left >= a.right, stacked: b.top >= a.bottom, listWidth: a.width, editorWidth: b.width, bodyOverflow: getComputedStyle(body).overflowY, listOverflow: getComputedStyle(list).overflowY, editorOverflow: getComputedStyle(editor.children[1]).overflowY, timelineHeight: timeline.getBoundingClientRect().height, bodyHeight: body.clientHeight, listScrollHeight: list.scrollHeight, listHeight: list.clientHeight, editorScrollHeight: editor.children[1].scrollHeight, editorHeight: editor.children[1].clientHeight, footerVisible: f.bottom <= d.bottom + 1, actionsVisible: actions.top >= v.top && actions.bottom <= v.bottom + 1, overflow: dialog.scrollWidth > dialog.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth + 1, editorFieldOverflow: [...editor.querySelectorAll('input,select,textarea')].filter(field => field.getBoundingClientRect().width).some(field => field.getBoundingClientRect().right > b.right + 1), ratio: Number(dialog.querySelector('.usl-task-divider').getAttribute('aria-valuenow')), deleteInEditor: !!editor.querySelector('[data-scheduler-task-delete]') }; // CHANGE
} // CHANGE

app.whenReady().then(async () => { // CHANGE
    const win = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { sandbox: false, backgroundThrottling: false } }); // CHANGE
    const rules = Array.from({ length: 18 }, (_, index) => ({ id: 'task-' + index, title: index === 2 ? 'Inspect the entire planting for signs of pests and nutrient deficiency' : 'Garden task ' + (index + 1), taskTypeId: 'general', startAnchorStage: 'SOW', endMode: 'fixed_days', durationDays: 1 })); // CHANGE
    rules.push({ id: 'harvest', title: 'Harvest – {plant}', startAnchorStage: 'HARVEST_START', startOffsetDays: 0, endMode: 'to_stage', endAnchorStage: 'HARVEST_END' }); // CHANGE
    const f = createSchedulerSummaryFixture(null, { cropAttrs: { task_template_json: JSON.stringify({ version: 2, rules }) } }), results = []; // CHANGE
    const run = code => win.webContents.executeJavaScript(code), paint = () => run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // CHANGE
    try { // CHANGE
        await f.open(); f.button('Tasks').click(); f.getDialog().querySelector('[data-scheduler-task-rule-index="18"] button').click(); await waitFor(() => f.getDialog().querySelector('.usl-task-editor input')); // CHANGE
        const markup = snapshot(f.getDialog()); // CHANGE
        for (const theme of ['parchment', 'midnight']) for (const [width, height] of [[1280, 900], [1024, 900], [850, 900], [480, 900], [1280, 520]]) { // CHANGE
            win.setContentSize(width, height); const file = path.join(output, 'tasks-' + theme + '-' + width + 'x' + height + '.html'); // CHANGE
            fs.writeFileSync(file, '<!doctype html><html data-trellis-dialog-theme="' + theme + '"><head><meta charset="utf-8"><style>' + surfaceCSS + 'body{margin:16px;background:var(--trellis-surface-base,#faf7f0);font:12px Arial}.usl-scheduler-dialog{width:calc(100vw - 32px)!important;height:calc(100vh - 32px)!important;max-height:calc(100vh - 32px)!important;border:1px solid var(--trellis-surface-border);border-radius:8px}</style></head><body>' + markup + '</body></html>'); // CHANGE
            await win.loadFile(file); await run('(() => {let schedulerDisposed=false;const taskPanelControllers=new WeakMap(),taskPanelSessions=new Map(),graph={destroy(){this.destroyed=true;},__trellisUsers:{getCurrentUser:()=>({portableIdentityId:"visual-user"})}},ui={editor:{graph}};' + layoutCode + 'window.taskPreferences=installTaskPanelPreferences();window.taskLayout=mountSchedulerTaskPanels(document.querySelector(".usl-scheduler-body"),document.querySelector(".usl-tasks-workspace"),document.querySelector(".usl-task-panels"),document.querySelector(".usl-task-divider"),taskPreferences);window.pointerTrace=[];for(const type of ["pointerdown","pointermove","pointerup","pointercancel","lostpointercapture"])document.querySelector(".usl-task-divider").addEventListener(type,event=>pointerTrace.push([type,event.pointerId,event.clientX]));})()'); await paint(); // CHANGE
            const state = await run('(' + measure.toString() + ')()'), name = theme + '-' + width + 'x' + height, expectedSplit = width >= 1024 && height >= 900; results.push({ name, ...state }); // CHANGE
            assert.equal(state.split, expectedSplit, name); assert.equal(state.overflow, false, name + ' dialog fits'); assert.equal(state.editorFieldOverflow, false, name + ' fields fit'); assert.equal(state.footerVisible, true, name + ' footer visible'); assert.equal(state.deleteInEditor, true); // CHANGE
            if (expectedSplit) { // CHANGE
                assert.equal(state.sideBySide, true); assert.equal(state.bodyOverflow, 'hidden'); assert.equal(state.listOverflow, 'auto'); assert.equal(state.editorOverflow, 'auto'); assert.equal(state.actionsVisible, true, name + ' editor actions visible'); assert.ok(state.listWidth >= 260 && state.editorWidth >= 480, name + ' panel minimums'); assert.ok(state.timelineHeight <= state.bodyHeight / 3 + 1, name + ' capped timeline'); assert.ok(state.listScrollHeight > state.listHeight, name + ' long list scrolls'); // CHANGE
                const divider = await run('(()=>{const r=document.querySelector(".usl-task-divider").getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};})()'); // CHANGE
                win.webContents.focus(); win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(divider.x), y: Math.round(divider.y) }); await paint(); // CHANGE
                win.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, x: Math.round(divider.x), y: Math.round(divider.y) }); await paint(); // CHANGE
                win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(divider.x + 30), y: Math.round(divider.y) }); await paint(); // CHANGE
                win.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, x: Math.round(divider.x + 30), y: Math.round(divider.y) }); await paint(); // CHANGE
                const persisted = await run('({saved:localStorage.getItem("trellis.scheduler.taskPanelRatio.v1:identity:visual-user"),ratio:document.querySelector(".usl-task-divider").getAttribute("aria-valuenow"),preference:taskPreferences.get(),owner:taskPreferences.owner(),focus:document.activeElement.className,trace:pointerTrace})'); // CHANGE
                assert.ok(Number(persisted.saved)>0.33, name + ' pointer divider persisted: ' + JSON.stringify(persisted)); // CHANGE
            } else { assert.equal(state.stacked, true); assert.equal(state.bodyOverflow, 'auto'); } // CHANGE
            if (expectedSplit) await run('(()=>{const list=document.querySelector(".usl-task-list"),selected=list.querySelector("[aria-pressed=true]");list.scrollTop+=selected.getBoundingClientRect().bottom-list.getBoundingClientRect().bottom+8;})()'); // CHANGE: screenshots show the selected task even after moving the serialized DOM between engines.
            win.webContents.invalidate(); await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); await paint(); // CHANGE
            fs.writeFileSync(path.join(output, 'tasks-' + name + '.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // CHANGE
        } // CHANGE
        fs.writeFileSync(path.join(output, 'measurements.json'), JSON.stringify(results, null, 2)); console.log('TASK_PANELS_ELECTRON_OK:' + JSON.stringify({ cases: results.length, output })); // CHANGE
    } catch (error) { console.error(error); process.exitCode = 1; } // CHANGE
    finally { while (f.stack.length) f.ui.hideDialog(); f.close(); win.destroy(); app.exit(process.exitCode || 0); } // CHANGE
}); // CHANGE

// CHANGE: isolated renderers load the production preference dependency before shared surfaces.
