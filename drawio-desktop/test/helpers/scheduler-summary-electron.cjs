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
const bedStart = scheduler.indexOf('    function mountSchedulerBedPopover('); // CHANGE
const bedFunction = scheduler.slice(bedStart, scheduler.indexOf('    function renderScheduleSummary(', bedStart)); // CHANGE: exercise the production interaction controller in native Chromium.
const contentStart = scheduler.indexOf('        function createBedPopover('); // CHANGE
const contentFunction = scheduler.slice(contentStart, scheduler.indexOf('        /** Keep the scheduler DOM', contentStart)); // CHANGE
const smallStart = scheduler.indexOf('        function makeTimelineSmallText('); // CHANGE
const smallFunction = scheduler.slice(smallStart, scheduler.indexOf('        function applyLifecycleTimelineMarkerOffsets(', smallStart)); // CHANGE
const popupRuntime = fs.readFileSync(path.join(pluginDir, '../../js/trellis-popup.js'), 'utf8'); // CHANGE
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
    const summary = dialog.querySelector('.usl-scheduler-summary'), items = [...summary.querySelectorAll('[data-scheduler-summary-field]')].filter(node => !node.hidden); // CHANGE
    const rectangles = items.map(node => { const r = node.getBoundingClientRect(); return { key: node.dataset.schedulerSummaryField, top: r.top, left: r.left, right: r.right }; }); // CHANGE
    const rect = popup?.getBoundingClientRect(); // CHANGE
    const yieldControl = dialog.querySelector('[aria-label="Minimum yield (% of normal)"]'), yieldRow = yieldControl.closest('.usl-scheduler-row'), body = dialog.querySelector('.usl-scheduler-body'); // CHANGE
    const overflowNodes = body.scrollWidth > body.clientWidth + 1 ? [...body.querySelectorAll('*')].filter(node => node.getBoundingClientRect().right > body.getBoundingClientRect().right + 1).slice(0, 8).map(node => ({ tag: node.tagName, class: node.className, text: node.textContent.slice(0, 50), width: node.getBoundingClientRect().width })) : []; // CHANGE: identify a clipping source when a visual regression occurs.
    return { width: innerWidth, overflow: document.body.scrollWidth > innerWidth + 1 || summary.scrollWidth > summary.clientWidth + 1, rectangles, // CHANGE
        fieldOverflow: items.some(node => node.scrollWidth > node.clientWidth + 1), // CHANGE
        yieldPercent: yieldControl.value, yieldVisible: yieldControl.getBoundingClientRect().height > 0, yieldOverflow: yieldRow.scrollWidth > yieldRow.clientWidth + 1, advancedOverflow: body.scrollWidth > body.clientWidth + 1, overflowNodes, // CHANGE: verify both the percent row and its expanded climate settings.
        year: summary.querySelector('[aria-label="Season start year"]').value, headerInputs: dialog.querySelector('.usl-scheduler-header').querySelectorAll('input').length, // CHANGE
        popupFits: !rect || rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight, // CHANGE
        editLink: !popup || getComputedStyle(popup.querySelector('.usl-scheduler-timing-link')).textDecorationLine.includes('underline'), // CHANGE
        child: !!document.querySelector('.trellis-bed-conditions-editor'), // CHANGE
        popupVisible: !!popup, topLayer: !popup || popup.matches(':popover-open'), variant: dialog.querySelector('[data-scheduler-bed-context]').dataset.trellisButtonVariant }; // CHANGE
} // CHANGE

/** Mount production bed content and interaction handlers around the snapshotted schedule; domain editing is covered by the retained-parent fixture. */ // CHANGE
function mountBedCheck() { // CHANGE
    const root = document.querySelector('.usl-scheduler-dialog'), trigger = root.querySelector('[data-scheduler-bed-context]'); // CHANGE
    root.querySelector('[data-scheduler-bed-popover]')?.remove(); trigger.setAttribute('aria-expanded', 'false'); trigger.removeAttribute('aria-controls'); // CHANGE
    const allocationDraftContext = null; let scheduleWarningPopoverId = 0, editedBed = false; // CHANGE
    const graph = { isEnabled: () => true, isCellLocked: () => false }; // The standalone bed button checks editor permissions.
    window.TrellisGardenBeds = { showConditionEditorDialog() {} }; // CHANGE
    const runUiAsync = (_title, action) => action(), openSchedulerBedEditor = () => { editedBed = true; bedPopover.close(); }; // CHANGE
    const bedPopover = mountSchedulerBedPopover(root, trigger, { canOpen: () => !document.querySelector('.trellis-bed-conditions-editor'), readDetails: () => ({ bedCell: trigger, bedName: trigger.textContent, conditions: [] }), onOpen() {}, createPopup: createBedPopover }); // CHANGE
    const popup = () => root.querySelector('[data-scheduler-bed-popover]'); // CHANGE
    function bounds() { // CHANGE
        const host = root.parentElement, rect = host.getBoundingClientRect(); // CHANGE
        return [rect.left, rect.top, rect.width, rect.height, host.scrollLeft, host.scrollTop, root.scrollLeft, root.scrollTop, host.scrollWidth, host.scrollHeight, root.scrollWidth, root.scrollHeight]; // CHANGE
    } // CHANGE
    function settle() { return new Promise(resolve => { const timer = setTimeout(resolve, 120); requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(timer); resolve(); })); }); } // CHANGE: hidden renderers cannot leave test-owned frame waits unbounded.
    window.bedCheck = { root, trigger, popup, bounds, settle, close: bedPopover.close, edited: () => editedBed }; // CHANGE
} // CHANGE

/** Exercise live pointer, focus and native keyboard paths inside the transformed host. */ // CHANGE
async function exerciseBed(win) { // CHANGE
    const run = code => win.webContents.executeJavaScript(code), pause = ms => new Promise(resolve => setTimeout(resolve, ms)); // CHANGE
    async function key(keyCode, modifiers = []) { // CHANGE
        win.webContents.focus(); await run('window.bedKeyDelivered=false;document.addEventListener("keyup",()=>{window.bedKeyDelivered=true},{once:true});void 0'); // CHANGE
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); // CHANGE
        if (keyCode === 'Enter' || keyCode === 'Space') win.webContents.sendInputEvent({ type: 'char', keyCode: keyCode === 'Enter' ? '\r' : ' ', modifiers }); // CHANGE
        win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); // CHANGE
        const deadline = Date.now() + 3000; while (!await run('window.bedKeyDelivered') && Date.now() < deadline) await pause(10); // CHANGE
        assert.equal(await run('window.bedKeyDelivered'), true, 'native ' + keyCode + ' must be delivered'); // CHANGE
        await run('bedCheck.settle()'); // CHANGE: observe default activation and native focus traversal after key delivery.
    } // CHANGE
    await run('bedCheck.trigger.scrollIntoView({block:"nearest"});void 0'); const before = await run('bedCheck.bounds()'); // CHANGE
    await run('window.previewFocus=document.activeElement;bedCheck.trigger.dispatchEvent(new PointerEvent("pointerenter",{pointerType:"mouse"}));void 0'); // CHANGE
    assert.equal(await run('!!bedCheck.popup() && bedCheck.popup().matches(":popover-open") && document.activeElement===previewFocus'), true); // CHANGE
    assert.deepEqual(await run('bedCheck.bounds()'), before, 'hover must not expand or scroll the dialog'); // CHANGE
    assert.equal(await run('(()=>{const p=bedCheck.popup().getBoundingClientRect(),a=bedCheck.trigger.getBoundingClientRect(),r=bedCheck.root.getBoundingClientRect();const left=Math.max(r.left+8,Math.min(a.left,r.right-8-p.width));return Math.abs(p.left-left)<1 && (Math.abs(p.top-a.bottom-6)<1 || Math.abs(p.bottom-a.top+6)<1 || bedCheck.popup().dataset.trellisPopupPlacement==="expanded")})()'), true, 'popup must follow the button within dialog bounds'); // CHANGE
    await run('bedCheck.popup().querySelector(".usl-scheduler-bed-conditions").textContent="Recorded bed conditions with a long explanation. ".repeat(100);bedCheck.settle()'); // CHANGE
    assert.equal(await run('(()=>{const p=bedCheck.popup(),r=p.getBoundingClientRect(),b=bedCheck.root.getBoundingClientRect();return r.left>=b.left && r.right<=b.right && r.top>=b.top && r.bottom<=b.bottom && p.scrollHeight>p.clientHeight})()'), true, 'growing content stays bounded with internal scrolling'); // CHANGE
    await run('bedCheck.popup().scrollTop=40;bedCheck.popup().dispatchEvent(new Event("scroll"));bedCheck.popup().querySelector(".usl-scheduler-bed-conditions").textContent="No bed conditions recorded.";bedCheck.settle()'); // CHANGE
    assert.equal(await run('!!bedCheck.popup()'), true, 'scrolling inside the popup preserves the preview'); // CHANGE
    await run('bedCheck.trigger.dispatchEvent(new PointerEvent("pointerleave"));bedCheck.popup().dispatchEvent(new PointerEvent("pointerenter"));void 0'); await pause(180); // CHANGE
    assert.equal(await run('!!bedCheck.popup()'), true, 'pointer transit keeps the edit link reachable'); // CHANGE
    await run('bedCheck.popup().dispatchEvent(new PointerEvent("pointerleave"));void 0'); await pause(180); assert.equal(await run('!!bedCheck.popup()'), false); // CHANGE
    await run('bedCheck.trigger.focus();void 0'); await key('Enter'); // CHANGE
    assert.equal(await run('bedCheck.popup()?.dataset.schedulerBedPinned'), 'true', 'Enter pins the focused preview once'); // CHANGE
    await key('Tab'); assert.equal(await run('document.activeElement?.getAttribute("aria-label")'), 'Close bed conditions'); // CHANGE
    await key('Tab'); assert.equal(await run('document.activeElement?.textContent'), 'Edit bed conditions'); // CHANGE
    await key('Tab', ['shift']); assert.equal(await run('document.activeElement?.getAttribute("aria-label")'), 'Close bed conditions'); // CHANGE
    await key('Tab', ['shift']); assert.equal(await run('document.activeElement===bedCheck.trigger'), true); // CHANGE
    await key('Tab'); await key('Tab'); await key('Tab'); // CHANGE
    assert.equal(await run('document.activeElement?.getAttribute("aria-label")'), 'Season start year'); assert.equal(await run('!!bedCheck.popup()'), false, 'Tab leaving the popup dismisses it'); // CHANGE
    await run('bedCheck.trigger.focus();void 0'); await key('Escape'); // CHANGE
    assert.equal(await run('!bedCheck.popup() && document.activeElement===bedCheck.trigger'), true); // CHANGE
    await key('Space'); assert.equal(await run('bedCheck.popup()?.dataset.schedulerBedPinned'), 'true'); // CHANGE
    await key('Space'); assert.equal(await run('!!bedCheck.popup()'), false, 'second activation dismisses without focus reopening'); // CHANGE
    await run('bedCheck.trigger.dispatchEvent(new PointerEvent("pointerenter",{pointerType:"touch"}));void 0'); assert.equal(await run('!!bedCheck.popup()'), false); // CHANGE
    await run('bedCheck.trigger.click();void 0'); assert.equal(await run('bedCheck.popup()?.dataset.schedulerBedPinned'), 'true'); // CHANGE
    await run('document.body.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}));void 0'); assert.equal(await run('!!bedCheck.popup()'), false); // CHANGE
    await run('bedCheck.trigger.click();bedCheck.popup().querySelector(".usl-scheduler-timing-link").click();void 0'); assert.equal(await run('bedCheck.edited() && !bedCheck.popup()'), true); // CHANGE
    await run('bedCheck.trigger.click();void 0'); await pause(40); // CHANGE
    const state = await run('(()=>{const s=getComputedStyle(bedCheck.trigger),p=bedCheck.popup().getBoundingClientRect();return {color:s.color,expected:getComputedStyle(bedCheck.trigger).getPropertyValue("--trellis-surface-ink").trim(),hit:bedCheck.popup().contains(document.elementFromPoint(p.left+p.width/2,p.top+20))}})()'); // CHANGE
    assert.equal(state.hit, true, 'top-layer popup receives pointer input above the transformed host'); // CHANGE
    assert.deepEqual(await run('bedCheck.bounds()'), before, 'keyboard focus and pinning must preserve dialog dimensions and scrolling'); // CHANGE
    const theme = await run('document.documentElement.dataset.trellisDialogTheme'); // CHANGE
    assert.equal(state.color, theme === 'midnight' ? 'rgb(237, 243, 241)' : 'rgb(61, 53, 44)', 'neutral button uses readable theme text'); // CHANGE
    const canScroll = await run('(()=>{const body=bedCheck.root.querySelector(".usl-scheduler-body");window.bedScrollStart=body.scrollTop;return body.scrollHeight>body.clientHeight+100})()'); // CHANGE
    if (canScroll) { // CHANGE
        await run('bedCheck.root.querySelector(".usl-scheduler-body").scrollTop=100000;bedCheck.settle()'); // CHANGE
        assert.equal(await run('!!bedCheck.popup()'), false, 'scrolling the anchor out of view closes its popup'); // CHANGE
        await run('bedCheck.root.querySelector(".usl-scheduler-body").scrollTop=bedScrollStart;bedCheck.trigger.click();bedCheck.settle()'); // CHANGE
    } // CHANGE
} // CHANGE

app.whenReady().then(async () => { // CHANGE
    const win = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { sandbox: false, backgroundThrottling: false, offscreen: true } }), results = []; // CHANGE: use the existing popup fixture's offscreen compositor for reliable hidden native frames.
    win.webContents.setFrameRate(60); // CHANGE
    win.webContents.debugger.attach('1.3'); // CHANGE
    const f = createSchedulerSummaryFixture(); // CHANGE
    /** Render both production themes at desktop and narrow widths after each meaningful editor state. */ // CHANGE
    async function render(name) { // CHANGE
        const markup = f.stack.map((entry, index) => '<div class="geDialog summary-check-' + (index ? 'child' : 'root') + '">' + snapshot(entry.element) + '</div>').join(''); // CHANGE
        const sharedButtons = f.api.__testWindow.document.querySelector('#trellis-shared-button-styles').outerHTML; // CHANGE
        for (const theme of ['parchment', 'midnight']) for (const [width, height, zoom] of [[1200, 900, 1], [760, 900, 1], [480, 900, 1], [1200, 560, 1], [760, 900, 1.25]]) { // CHANGE
            win.setContentSize(width, height); win.webContents.setZoomFactor(zoom); const file = path.join(output, name + '-' + theme + '-' + width + '-' + height + '-' + zoom + '.html'); // CHANGE
            const css = 'body{margin:0;background:var(--trellis-surface-canvas);font:13px Arial}.geDialog{position:absolute;overflow:hidden;padding:16px;left:50%;top:50%;transform:translate(-50%,-50%);box-sizing:border-box;border:1px solid var(--trellis-surface-border);border-radius:8px;background:var(--trellis-surface-canvas)}.summary-check-root{width:calc(100vw - 64px);height:calc(100vh - 64px)}.usl-scheduler-dialog{width:100%!important;height:100%!important;max-height:100%!important}.summary-check-child{position:fixed;inset:20px auto 20px 50%;transform:translateX(-50%);width:min(520px,calc(100vw - 32px));z-index:11000;background:var(--trellis-surface-base)}'; // CHANGE
            fs.writeFileSync(file, '<!doctype html><html data-trellis-dialog-theme="' + theme + '"><head><meta charset="utf-8">' + sharedButtons + '<style>' + surfaceCSS + css + '</style></head><body class="trellis-surfaces">' + markup + '</body></html>'); // CHANGE
            await win.loadFile(file); // CHANGE
            await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }); // CHANGE: hidden native keyboard tests require the same focus emulation as the existing library fixture.
            assert.equal(await win.webContents.executeJavaScript('document.hasFocus()'), true); // CHANGE
            const mount = mountBedCheck.toString().replace('    const root =', bedFunction + contentFunction + smallFunction + '    const root ='); // CHANGE: extracted production functions retain their feature-owned lexical dependencies.
            await win.webContents.executeJavaScript(popupRuntime + '\n(' + mount + ')();void 0'); // CHANGE
            if (name === 'bed-popover') await exerciseBed(win); // CHANGE
            const state = await win.webContents.executeJavaScript('(()=>{try{const tabsContainer=document.querySelector(".usl-scheduler-dialog");' + layoutFunction + markerFunction + 'return (' + measure.toString() + ')();}catch(error){return {rendererError:error.stack};}})()'); // CHANGE
            assert.equal(state.rendererError, undefined, state.rendererError); // CHANGE: retain the renderer failure instead of Electron's generic IPC error.
            assert.equal(state.overflow, false, name + ' fits viewport at ' + width); assert.equal(state.fieldOverflow, false, name + ' fields fit at ' + width); assert.equal(state.popupFits, true); assert.equal(state.headerInputs, 0); // CHANGE
            if (name === 'yield-settings') { assert.equal(state.yieldPercent, '50'); assert.equal(state.yieldVisible, true); assert.equal(state.yieldOverflow, false); assert.equal(state.advancedOverflow, false, JSON.stringify(state.overflowNodes)); } // CHANGE
            assert.equal(state.editLink, true); assert.equal(state.topLayer, true); assert.equal(state.variant, 'neutral'); // CHANGE
            assert.equal(state.popupVisible, name === 'bed-popover', name + ' retains the expected popup state'); // CHANGE
            if (width === 1200) { assert.ok(state.rectangles.every(rect => Math.abs(rect.top - state.rectangles[0].top) < 1)); assert.deepEqual(state.rectangles.map(rect => rect.key), ['crop', 'context', 'feasibility', 'bed', 'year']); } // CHANGE
            if (name === 'nested-editor') assert.equal(state.child, true); // CHANGE
            await win.webContents.executeJavaScript('bedCheck.settle()'); // CHANGE: capture the painted top layer after marker layout and popup observer work settle.
            assert.equal(await win.webContents.executeJavaScript('!!document.querySelector("[data-scheduler-bed-popover]:popover-open")'), name === 'bed-popover'); // CHANGE
            if (name === 'yield-settings') await win.webContents.executeJavaScript(`document.querySelector('[aria-label="Minimum yield (% of normal)"]').scrollIntoView({block:'center'});bedCheck.settle()`); // CHANGE: narrow captures include the actual percent control below the fold.
            fs.writeFileSync(file.replace(/\.html$/, '.png'), (await win.webContents.capturePage()).toPNG()); results.push({ name, theme, ...state }); // CHANGE
        } // CHANGE
    } // CHANGE
    try { // CHANGE
        f.bed.setAttribute('label', 'Bed 1 — long garden bed name that must wrap within the summary'); // CHANGE
        await f.open(); const dialog = f.getDialog(), date = f.schedulerConfig.capture().formState.startISO; await render('summary'); // CHANGE: the selected sow date is independent of lifespan field order.
        const advanced = dialog.querySelector('[aria-label="Minimum yield (% of normal)"]').closest('details'); advanced.open = true; await render('yield-settings'); advanced.open = false; // CHANGE: render the new control at every supported theme, size and zoom.
        dialog.querySelector('[data-scheduler-bed-context]').click(); await render('bed-popover'); // CHANGE
        dialog.querySelector('[aria-label="Close bed conditions"]').click(); await f.editBed(); await render('nested-editor'); // CHANGE
        const sun = f.bedControl('Sun exposure'); sun.value = 'full_sun'; f.dispatch(sun, 'change'); f.button('Save').click(); // CHANGE
        await waitFor(() => f.stack.length === 1 && f.api.__testWindow.document.activeElement === dialog.querySelector('[data-scheduler-bed-context]')); // CHANGE
        assert.equal(f.getDialog(), dialog); assert.equal(f.schedulerConfig.capture().formState.startISO, date); assert.equal(f.schedulerConfig.capture().formState.bedProfile.sunExposure, 'full_sun'); // CHANGE: verify sow-date preservation after moving lifespan end into Crop.
        await waitFor(() => !/calculating/i.test(dialog.querySelector('.usl-crop-combobox-button')?.textContent || '')); await render('returned'); // CHANGE: capture the completed suitability refresh rather than a transient loading label.
        assert.equal(f.decisions.includes('decision'), false); f.button('Cancel').click(); assert.equal(f.api.__testWindow.TrellisGardenBeds.readBedConditions(f.bed).sunExposure, 'full_sun'); // CHANGE
        fs.writeFileSync(path.join(output, 'measurements.json'), JSON.stringify(results, null, 2)); console.log('SCHEDULER_SUMMARY_ELECTRON_OK:' + JSON.stringify({ cases: results.length, output })); // CHANGE
    } catch (error) { console.error(error); fs.writeFileSync(path.join(output, 'failure.png'), (await win.webContents.capturePage()).toPNG()); console.error('Summary artifacts: ' + output); process.exitCode = 1; } // CHANGE
    finally { while (f.stack.length) f.ui.hideDialog(); f.close(); win.destroy(); app.exit(process.exitCode || 0); } // CHANGE
}); // CHANGE

// CHANGE: isolated renderers load the production preference dependency before shared surfaces.
