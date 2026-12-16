const assert = require('node:assert/strict'); // CHANGE
const fs = require('node:fs'); // CHANGE
const path = require('node:path'); // CHANGE
const { app, BrowserWindow } = require('electron'); // CHANGE
const { createSchedulerSummaryFixture } = require('./scheduler-summary-fixture.cjs'); // CHANGE
const output = path.resolve(__dirname, '../../.test-artifacts/native/crop-sections-' + process.pid); // CHANGE: generated screenshots and profiles never overwrite audited source inputs.
fs.mkdirSync(output, { recursive: true }); app.setPath('userData', path.join(output, 'profile-' + process.pid)); // CHANGE
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // CHANGE
const pluginDir = path.resolve(__dirname, '../../drawio/src/main/webapp/plugins/garden_planner_plugins'); // CHANGE
const source = fs.readFileSync(path.join(pluginDir, 'Garden_Scheduler_Dialog.js'), 'utf8'); // CHANGE
const cleanup = (fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/js/trellis-personal-preferences.js'), 'utf8') + '\n' + fs.readFileSync(path.join(pluginDir, 'Trellis_UI_Cleanup.js'), 'utf8')), quote = String.fromCharCode(96); // CHANGE
const surfaceCSS = cleanup.slice(cleanup.indexOf('function ensureSurfaceStyles')).split('style.textContent = ' + quote)[1].split(quote + ';')[0]; // CHANGE
function extract(start, end) { const index = source.indexOf(start); assert.ok(index >= 0); const stop = source.indexOf(end, index); assert.ok(stop > index); return source.slice(index, stop); } // CHANGE
const preferences = extract('    const CROP_LIFECYCLE_ORDER', '    function getCropLifecycle('); // CHANGE
const selectRenderer = extract('    function renderGroupedSelectOptions(', '    function buildGroupedCropOptions('); // CHANGE
const picker = extract('    function renderGroupedCropOptions(', '    async function scoreCropPickerOptions('); // CHANGE

/** Serialize current field values and inline visibility from the production scheduler fixture. */ // CHANGE
function snapshot(element) { // CHANGE
    const clone = element.cloneNode(true), fields = element.querySelectorAll('input,select,textarea'); // CHANGE
    const styled = element.querySelectorAll('[style]'); clone.querySelectorAll('[style]').forEach((node, index) => node.setAttribute('style', styled[index].style.cssText)); // CHANGE: JSDOM serialization otherwise loses important field visibility.
    clone.querySelectorAll('input,select,textarea').forEach((node, index) => { // CHANGE
        if (node.tagName === 'SELECT') [...node.options].forEach(option => option.toggleAttribute('selected', option.value === fields[index].value)); // CHANGE
        else if (node.tagName === 'TEXTAREA') node.textContent = fields[index].value; // CHANGE
        else node.setAttribute('value', fields[index].value); // CHANGE
    }); return clone.outerHTML; // CHANGE
} // CHANGE

/** Measure the real floating popup and its heading focus ring in Chromium. */ // CHANGE
function measure() { // CHANGE
    const panel = document.querySelector('.usl-crop-combobox-panel'), rect = panel?.getBoundingClientRect(); // CHANGE
    const headings = [...(panel?.querySelectorAll('[data-crop-section]') || [])]; // CHANGE
    return { fits: !!rect && rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight, // CHANGE
        overflow: !!panel && panel.scrollWidth > panel.clientWidth + 1, // CHANGE
        headings: headings.map(node => ({ key: node.dataset.cropSection, expanded: node.getAttribute('aria-expanded'), disabled: node.disabled, text: node.textContent })), // CHANGE
        options: panel?.querySelectorAll('[role="option"]').length || 0, focus: document.activeElement?.dataset.cropSection || document.activeElement?.dataset.cropValue || document.activeElement?.className, // CHANGE
        focusStyle: getComputedStyle(document.activeElement).outlineStyle, focusWidth: getComputedStyle(document.activeElement).outlineWidth, focusVisible: document.activeElement.matches(':focus-visible'), devicePixelRatio, selected: window.statusPickerSelect.value, // CHANGE
        panelBackground: panel && getComputedStyle(panel).backgroundColor, headingBackground: headings[0] && getComputedStyle(headings[0]).backgroundColor }; // CHANGE
} // CHANGE

app.whenReady().then(async () => { // CHANGE
    const win = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { sandbox: false, backgroundThrottling: false } }); // CHANGE
    const f = createSchedulerSummaryFixture(), results = []; // CHANGE
    const run = code => win.webContents.executeJavaScript(code); // CHANGE
    async function key(keyCode) { // CHANGE
        win.webContents.focus(); win.webContents.sendInputEvent({ type: 'keyDown', keyCode }); // CHANGE
        if (keyCode === 'Return') win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' }); // CHANGE
        win.webContents.sendInputEvent({ type: 'keyUp', keyCode }); // CHANGE
        await run('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))'); // CHANGE
    } // CHANGE
    async function capture(name, theme, width) { // CHANGE
        await run('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))'); // CHANGE: capture the painted state after search changes, including hidden-window frames.
        const state = await run('(' + measure.toString() + ')()'); assert.equal(state.fits, true, name + ' popup fits'); assert.equal(state.overflow, false, name + ' popup does not overflow'); // CHANGE
        win.webContents.invalidate(); await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); // CHANGE: discard the compositor's previous hidden-window frame.
        await new Promise(resolve => setTimeout(resolve, 80)); // CHANGE: allow the forced repaint to reach the compositor before saving evidence.
        const screenshot = await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); // CHANGE
        fs.writeFileSync(path.join(output, name + '-' + theme + '-' + width + '.png'), screenshot.toPNG()); results.push({ name, theme, width, ...state }); return state; // CHANGE
    } // CHANGE
    try { // CHANGE
        await f.open(); const markup = snapshot(f.getDialog()); // CHANGE
        const options = ['Radish', 'Basil', 'Beans', 'Carrot', 'Cauliflower', 'Cucumber', 'Dill', 'Lettuce', 'Pea', 'Tomato', 'Zucchini'].map((label, index) => ({ value: String(index + 1), label, lifecycle: 'annual' })); // CHANGE
        options.push({ value: '20', label: 'Beet', lifecycle: 'biennial' }, { value: '21', label: 'Asparagus', lifecycle: 'perennial' }, { value: '22', label: 'Mystery crop', lifecycle: 'uncategorized' }); // CHANGE
        const statusGroups = [{ key: 'planned', label: 'Year Plan', options: options.filter(option => option.value === '1') }, { key: 'present', label: 'Not planned — already in garden', options: options.filter(option => option.value === '20') }, { key: 'other', label: 'Not planned — not in garden', options: options.filter(option => !['1', '20'].includes(option.value)) }]; // CHANGE
        for (const kind of ['scheduler-crops', 'scheduler-varieties', 'editor-crops', 'editor-varieties']) for (const theme of ['parchment', 'midnight']) for (const width of [1200, 480]) { // CHANGE
            const varieties = kind.endsWith('varieties'), pins = varieties ? 2 : 0; // CHANGE
            const groups = (varieties ? [{ flat: true, options: [{ value: '', label: '(base plant)' }, { value: '__NEW__', label: 'Add variety...' }] }] : []).concat(statusGroups.map(group => ({ ...group, options: group.options.map(option => ({ ...option, ...(varieties ? { sourceLabel: option.value === '1' ? 'Trellis default' : 'Your variety' } : {}) })) }))); // CHANGE
            win.setContentSize(width, 900); const file = path.join(output, 'fixture-' + theme + '-' + width + '.html'); // CHANGE
            const css = 'body{margin:16px;background:' + (theme === 'midnight' ? '#202729' : '#faf7f0') + ';font:13px Arial}.usl-scheduler-dialog{width:calc(100vw - 32px)!important;height:calc(100vh - 32px)!important;max-height:calc(100vh - 32px)!important;box-sizing:border-box;border:1px solid var(--trellis-surface-border);border-radius:8px}'; // CHANGE
            fs.writeFileSync(file, '<!doctype html><html data-trellis-dialog-theme="' + theme + '"><head><meta charset="utf-8"><style>' + surfaceCSS + css + '</style></head><body>' + markup + '</body></html>'); // CHANGE: production detached popups must supply their own theme scope.
            await win.loadFile(file); // CHANGE
            await run('(() => { let schedulerDisposed = false; const cropSectionControllers = new WeakMap(), cropSectionSessions = new Map(); let cropSectionSequence = 0; const graph = { destroy() { this.destroyed = true; }, __trellisUsers: { getCurrentUser: () => ({ portableIdentityId: "visual" }) } }, ui = { editor: { graph } };' + preferences + selectRenderer + picker + // CHANGE
                'localStorage.removeItem("trellis.cropStatusSections.v1:' + kind + ':identity:visual"); const previous = document.querySelector("' + (varieties ? '.usl-scheduler-variety-combobox' : '.usl-scheduler-crop-combobox-wrap') + '"), select = previous.querySelector("select"), groups = ' + JSON.stringify(groups) + '; window.statusPickerSelect = select; renderGroupedCropOptions(select, groups, "1"); const combo = createSchedulerCropCombobox(select, { sectionExpansion: installCropSectionPreferences("' + kind + '"), placeholder: "Search ' + (varieties ? 'varieties' : 'crops') + '...", statusText: () => "2026 · Year Plan: saved draft · all owner gardens" }); combo.root.classList.add("usl-scheduler-crop-combobox-wrap"); previous.replaceWith(combo.root); combo.refresh(groups, "1"); combo.root.querySelector("button").scrollIntoView({block:"center"}); combo.root.querySelector("button").click(); })()'); // CHANGE
            const collapsed = await capture(kind + '-default', theme, width); assert.equal(collapsed.headings.length, 3); assert.equal(collapsed.options, 1 + pins); // CHANGE
            assert.equal(collapsed.panelBackground, theme === 'midnight' ? 'rgb(42, 51, 53)' : 'rgb(255, 253, 250)'); // CHANGE
            assert.equal(collapsed.headingBackground, theme === 'midnight' ? 'rgb(53, 66, 68)' : 'rgb(242, 236, 226)'); // CHANGE
            for (let index = 0; index <= pins; index++) await key('Tab'); let state = await run('(' + measure.toString() + ')()'); assert.equal(state.focus, 'planned'); // CHANGE
            assert.equal(state.focusStyle, 'solid', JSON.stringify(state)); assert.equal(state.focusVisible, true); assert.ok(parseFloat(state.focusWidth) * state.devicePixelRatio >= 1.99); // CHANGE: Windows snaps outlines to physical pixels at fractional display scaling.
            await key('Return'); state = await run('(' + measure.toString() + ')()'); assert.equal(state.headings[0].expanded, 'false'); assert.equal(state.focus, 'planned'); // CHANGE
            await key('Space'); state = await run('(' + measure.toString() + ')()'); assert.equal(state.headings[0].expanded, 'true'); // CHANGE
            await run('document.querySelector("[data-crop-section=present]").click(); document.querySelector("[data-crop-section=other]").click()'); // CHANGE
            state = await capture(kind + '-expanded', theme, width); assert.equal(state.options, 14 + pins); assert.equal(state.headings[2].expanded, 'true'); assert.equal(state.selected, '1'); // CHANGE
            await run('(() => { const input = document.querySelector(".usl-crop-combobox-panel input"); input.focus(); input.value="Be"; input.dispatchEvent(new Event("input", {bubbles:true})); })()'); // CHANGE
            state = await capture(kind + '-search', theme, width); assert.equal(state.headings.length, 2); assert.ok(state.headings.every(heading => heading.disabled && heading.expanded === 'true')); // CHANGE
            await run('(() => { const input = document.querySelector(".usl-crop-combobox-panel input"); input.value=""; input.dispatchEvent(new Event("input", {bubbles:true})); document.querySelector("[data-crop-value]").focus(); })()'); // CHANGE
            await key('Escape'); assert.equal(await run('!!document.querySelector(".usl-crop-combobox-panel")'), false); // CHANGE
            assert.equal(await run('document.activeElement.classList.contains("usl-crop-combobox-button")'), true); // CHANGE
        } // CHANGE
        fs.writeFileSync(path.join(output, 'measurements.json'), JSON.stringify(results, null, 2)); // CHANGE
        console.log('CROP_SECTIONS_ELECTRON_OK:' + JSON.stringify({ cases: results.length, output })); // CHANGE
    } catch (error) { console.error(error); process.exitCode = 1; } // CHANGE
    finally { while (f.stack.length) f.ui.hideDialog(); f.close(); win.destroy(); app.exit(process.exitCode || 0); } // CHANGE
}); // CHANGE

// CHANGE: isolated renderers load the production preference dependency before shared surfaces.
