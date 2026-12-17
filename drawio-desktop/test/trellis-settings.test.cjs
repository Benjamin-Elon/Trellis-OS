/** Settings preference orchestration must not create authored document changes. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'); // NEW
const { loadPlantTilerMxGraph } = require('./helpers/plant-tiler-mxgraph-harness.cjs'); // NEW
const tick = () => new Promise(resolve => setTimeout(resolve, 10)); // NEW
function fixture(t) { // NEW
    const h = loadPlantTilerMxGraph(), w = h.window; t.after(() => h.close()); let night = false, help = true, narration = false, automatic = true, current = { identityId: 'alice', generation: 1 }, reference = { cityId: '1', name: 'Town', country: 'Canada', region: 'BC' }; // NEW
    const statuses = new Set(), saved = [], dialogs = [], canvasWrites = [], pickers = [], dialogCleanups = new WeakMap(); // CHANGE
    const dialogSource = fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/grapheditor/Dialogs.js'), 'utf8'); w.eval(dialogSource.slice(0, dialogSource.indexOf('var ColorDialog ='))); // NEW: use the actual native picker, independent of the rest of the dialog library.
    const NativeColorPicker = w.ColorPicker; w.ColorPicker = function () { const picker = new NativeColorPicker(); pickers.push(picker); return picker; }; // NEW
    w.HTMLElement.prototype.showPopover = function () { this.dataset.testPopoverOpen = 'true'; }; w.HTMLElement.prototype.hidePopover = function () { this.dataset.testPopoverOpen = 'false'; }; // NEW: jsdom has no top layer; the Electron fixture verifies native geometry and visibility.
    const canvas = { light: '#ffffff', midnight: '#202729' }; // NEW
    w.Trellis = { ui: { dialogTheme: { getNightMode: () => night, setNightMode(value) { night = value; w.dispatchEvent(new w.Event('trellisDialogThemeChanged')); }, getCanvasColor: mode => canvas[mode], setCanvasColor(mode, value) { canvasWrites.push([mode, value]); canvas[mode] = value; w.dispatchEvent(new w.Event('trellisDialogThemeChanged')); }, resetCanvasColor(mode) { canvas[mode] = mode === 'light' ? '#ffffff' : '#202729'; w.dispatchEvent(new w.Event('trellisDialogThemeChanged')); } }, applyButtonStyle(button, variant) { button.dataset.trellisButtonVariant = variant; } } }; // CHANGE
    h.graph.__trellisQuickstart = { getShowHelp: () => help, setShowHelp(value) { help = value; }, getPreferences: () => ({ readAloud: narration, automatic }), setPreferences(value) { if ('readAloud' in value) narration = value.readAloud; if ('automatic' in value) automatic = value.automatic; } }; // NEW
    w.trellisIdentity = { getSession: async () => current, onStatus(listener) { statuses.add(listener); return () => statuses.delete(listener); } }; // NEW
    w.trellisGardenLibrary = { cities: async () => ({ cities: [reference] }), getReferenceCity: async () => ({ city: reference }), setReferenceCity: async value => { saved.push(value); return { city: reference }; } }; // NEW
    w.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-garden-home.js'), 'utf8')); // NEW
    h.ui.showDialog = (node, _width, _height, _modal, _closable, onClose) => { w.document.body.append(node); dialogs.push(node); dialogCleanups.set(node, onClose); }; h.ui.hideDialog = () => { const node = dialogs.pop(); if (node) { dialogCleanups.get(node)?.(); node.remove(); } }; h.ui.getCurrentFile = () => null; // CHANGE
    return { ...h, w, saved, dialogs, canvasWrites, pickers, state: () => ({ night, help, narration, automatic }), switchIdentity(value) { current = value; for (const listener of statuses) listener({ session: value }); } }; // CHANGE
} // NEW
test('currency preferences search by name or code and return to the current home country', async t => {
    const h = fixture(t), api = h.w.trellisGardenLibrary;
    let automatic = 'CAD', country = 'Canada', override = null;
    api.getCurrencyPreference = async () => ({ automatic, country, override, currency: override || automatic, codes:['CAD','JPY','KWD'] });
    api.setCurrencyPreference = async input => {
        assert.equal(input.identityId, 'alice');
        assert.equal(input.generation, 1);
        override = input.override;
        return api.getCurrencyPreference();
    };
    await h.w.TrellisSettings.open(h.ui,{tab:'preferences'}); await tick();
    const dialog = h.dialogs.at(-1);
    const select = () => dialog.querySelector('[aria-label="Preferred currency"]');
    const click = async label => { [...dialog.querySelectorAll('button')].find(b=>b.textContent===label).click(); await tick(); };
    assert.match(dialog.textContent, /Canada · CAD/);
    assert.equal(select().value,'');
    const search = dialog.querySelector('[aria-label="Search currencies"]');
    for (const query of ['Kuwait', 'kwd']) {
        search.value = query; search.dispatchEvent(new h.w.Event('input'));
        assert.equal(select().value,'KWD');
    }
    await click('Save currency');
    assert.equal(override,'KWD');
    automatic = 'JPY'; country = 'Japan';
    await click('Save reference city');
    assert.match(dialog.textContent, /Japan · JPY/);
    assert.equal(select().value,'KWD');
    select().value=''; select().dispatchEvent(new h.w.Event('change'));
    await click('Save currency');
    assert.equal(override,null);
    automatic = null; country = null;
    await click('Save reference city');
    assert.match(dialog.textContent,/Choose a currency manually/);
    assert.ok(select().options[0].disabled);
});
test('User Preferences works without a project and immediate choices survive Cancel without graph edits', async t => { // NEW
    const h = fixture(t), before = h.w.mxUtils.getXml(new h.w.mxCodec().encode(h.graph.model)); h.undoManager.clear(); // NEW
    await h.w.TrellisSettings.open(h.ui, { tab: 'preferences' }); await tick(); const dialog = h.dialogs.at(-1); // NEW
    assert.equal(dialog.dataset.settingsTab, 'preferences'); assert.deepEqual([...dialog.querySelectorAll('[role=tab]')].map(tab => tab.disabled), [true, true, false]); // NEW
    assert.equal(dialog.querySelector('[aria-label="Display units"]'), null); // CHANGE: the unit selector is available from Garden settings.
    const check = label => [...dialog.querySelectorAll('label')].find(node => node.textContent === label).querySelector('input'); // NEW
    for (const [label, value] of [['Night mode', true], ['Show Quickstart automatically', false], ['Read guidance aloud', true]]) { const input = check(label); input.checked = value; input.dispatchEvent(new h.w.Event('change')); } // NEW
    assert.deepEqual(h.state(), { night: true, help: true, narration: true, automatic: false }); assert.match(dialog.textContent, /Cancel does not undo them/); // NEW
    [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Save reference city').click(); await tick(); assert.deepEqual(JSON.parse(JSON.stringify(h.saved)), [{ cityId: '1' }]); // NEW
    [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Cancel').click(); assert.deepEqual(h.state(), { night: true, help: true, narration: true, automatic: false }); // NEW
    assert.equal(h.w.mxUtils.getXml(new h.w.mxCodec().encode(h.graph.model)), before); assert.equal(h.undoManager.canUndo(), false); // NEW
}); // NEW
test('one canvas popover applies picker, hex, presets and reset immediately without changing diagram data', async t => { // CHANGE
    const h = fixture(t), before = h.w.mxUtils.getXml(h.ui.getXmlFileData()); h.undoManager.clear(); // NEW
    await h.w.TrellisSettings.open(h.ui, { tab: 'preferences' }); await tick(); const dialog = h.dialogs.at(-1), theme = h.w.Trellis.ui.dialogTheme; // NEW
    const light = dialog.querySelector('[aria-label="Light canvas color"]'), midnight = dialog.querySelector('[aria-label="Midnight canvas color"]'), popover = dialog.querySelector('[popover]'), hex = popover.querySelector('input'); // CHANGE
    assert.equal(dialog.querySelectorAll('input[type=color]').length, 0); assert.equal(dialog.querySelectorAll('[popover]').length, 1); assert.equal(h.pickers.length, 1); // NEW
    assert.match(light.textContent, /#ffffff/); assert.match(midnight.textContent, /#202729/); light.click(); // NEW
    assert.equal(light.getAttribute('aria-expanded'), 'true'); assert.equal(h.w.document.activeElement, hex); assert.equal(hex.value, '#ffffff'); // NEW
    h.pickers[0].fromString('#faf7f0'); assert.equal(theme.getCanvasColor('light'), '#faf7f0'); assert.equal(hex.value, '#faf7f0'); assert.equal(h.canvasWrites.length, 1); // NEW
    midnight.click(); assert.equal(light.getAttribute('aria-expanded'), 'false'); assert.equal(midnight.getAttribute('aria-expanded'), 'true'); assert.equal(hex.value, '#202729'); assert.equal(theme.getNightMode(), false); // NEW
    const preset = popover.querySelector('[aria-label="Teal"]'); preset.click(); preset.click(); // CHANGE
    assert.equal(hex.value, '#214047'); assert.equal(preset.getAttribute('aria-pressed'), 'true'); assert.equal(midnight.getAttribute('aria-expanded'), 'true'); assert.equal(h.canvasWrites.length, 2); // CHANGE
    hex.value = '#123abc'; hex.dispatchEvent(new h.w.Event('input')); assert.equal(theme.getCanvasColor('midnight'), '#123abc'); assert.equal(h.canvasWrites.length, 3); // NEW
    popover.querySelector('[aria-label="Reset canvas color to default"]').click(); assert.equal(theme.getCanvasColor('midnight'), '#202729'); assert.equal(hex.value, '#202729'); assert.equal(midnight.getAttribute('aria-expanded'), 'true'); // NEW
    [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Cancel').click(); // NEW
    assert.equal(theme.getCanvasColor('light'), '#faf7f0'); assert.equal(h.w.mxUtils.getXml(h.ui.getXmlFileData()), before); assert.equal(h.undoManager.canUndo(), false); // NEW
}); // NEW

test('partial hex drafts survive appearance refresh, report invalid input and never save or confirm Settings', async t => { // NEW
    const h = fixture(t); await h.w.TrellisSettings.open(h.ui, { tab: 'preferences' }); await tick(); const dialog = h.dialogs.at(-1); // NEW
    dialog.querySelector('[data-canvas-color-trigger=light]').click(); const hex = dialog.querySelector('[aria-label="Canvas color hex value"]'); // NEW
    for (const draft of ['#12', '#zzzzzz', 'transparent']) { // NEW
        hex.value = draft; hex.dispatchEvent(new h.w.Event('input')); h.w.dispatchEvent(new h.w.Event('trellisDialogThemeChanged')); // NEW
        assert.equal(hex.value, draft); assert.equal(hex.getAttribute('aria-invalid'), 'true'); assert.equal(h.w.document.activeElement, hex); assert.equal(h.canvasWrites.length, 0); // NEW
    } // NEW
    assert.equal(hex.dispatchEvent(new h.w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })), false); assert.equal(h.dialogs.length, 1); // NEW
    hex.value = 'AABBCC'; hex.dispatchEvent(new h.w.Event('input')); assert.equal(hex.value, '#aabbcc'); assert.equal(hex.hasAttribute('aria-invalid'), false); assert.deepEqual(h.canvasWrites, [['light', '#aabbcc']]); // NEW
}); // NEW

test('Escape dismisses the color popover before Settings and returns focus to its trigger', async t => { // NEW
    const h = fixture(t); await h.w.TrellisSettings.open(h.ui, { tab: 'preferences' }); await tick(); const dialog = h.dialogs.at(-1), trigger = dialog.querySelector('[data-canvas-color-trigger=midnight]'); // NEW
    h.w.document.addEventListener('keydown', event => { if (event.key === 'Escape') h.ui.hideDialog(); }); // NEW: stand in for the native editor's document-level Escape listener.
    trigger.click(); dialog.querySelector('input[aria-label="Canvas color hex value"]').dispatchEvent(new h.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); // NEW
    assert.equal(h.dialogs.length, 1); assert.equal(trigger.getAttribute('aria-expanded'), 'false'); assert.equal(h.w.document.activeElement, trigger); // NEW
    trigger.dispatchEvent(new h.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); assert.equal(h.dialogs.length, 0); // NEW
}); // NEW

test('closing a picker mid-drag cannot continue the gesture after reopening or switching themes', async t => { // NEW
    const h = fixture(t); await h.w.TrellisSettings.open(h.ui, { tab: 'preferences' }); await tick(); const dialog = h.dialogs.at(-1); // NEW
    const light = dialog.querySelector('[data-canvas-color-trigger=light]'), midnight = dialog.querySelector('[data-canvas-color-trigger=midnight]'); light.click(); // NEW
    h.pickers[0].div.firstElementChild.dispatchEvent(new h.w.MouseEvent('mousedown', { clientX: 80, clientY: 20, bubbles: true })); // NEW
    midnight.click(); const writes = h.canvasWrites.length; h.pickers[0].div.dispatchEvent(new h.w.MouseEvent('mousemove', { clientX: 150, clientY: 60, bubbles: true })); // NEW
    assert.equal(h.canvasWrites.length, writes); assert.equal(h.w.Trellis.ui.dialogTheme.getCanvasColor('midnight'), '#202729'); // NEW
}); // NEW

test('outside interaction, Settings scrolling, tab changes and disposal dismiss and clean up the color popover', t => { // NEW
    const h = fixture(t), shell = h.w.TrellisSettings.create(h.ui, { garden: h.moduleCell }); h.w.document.body.append(shell.div); shell.activate('preferences'); // NEW
    const trigger = shell.div.querySelector('[data-canvas-color-trigger=light]'), popover = shell.div.querySelector('[popover]'); // NEW
    const assertClosed = () => assert.equal(trigger.getAttribute('aria-expanded'), 'false'); // NEW
    trigger.click(); h.w.document.body.dispatchEvent(new h.w.Event('pointerdown', { bubbles: true })); assertClosed(); // NEW
    trigger.click(); shell.div.querySelector('.trellis-settings-body').dispatchEvent(new h.w.Event('scroll')); assertClosed(); // NEW
    trigger.click(); shell.activate('garden'); assertClosed(); shell.activate('preferences'); // NEW
    trigger.click(); h.w.dispatchEvent(new h.w.Event('trellisUsersSessionChanged')); assertClosed(); // NEW
    trigger.click(); popover.querySelector('[aria-label="Close canvas color picker"]').click(); assertClosed(); assert.equal(h.w.document.activeElement, trigger); // NEW
    trigger.click(); shell.dispose(); assertClosed(); assert.equal(popover.isConnected, false); // NEW
    trigger.click(); h.w.dispatchEvent(new h.w.Event('resize')); h.w.document.dispatchEvent(new h.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); assertClosed(); assert.equal(h.canvasWrites.length, 0); // NEW
}); // NEW

test('User Preferences rejects a reference-city save from a superseded identity', async t => { // NEW
    const h = fixture(t); await h.w.TrellisSettings.open(h.ui, { tab: 'preferences' }); await tick(); const dialog = h.dialogs.at(-1), save = [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Save reference city'); // NEW
    h.switchIdentity(null); save.click(); await tick(); assert.equal(h.saved.length, 0); assert.match(dialog.textContent, /Log in/); // NEW
}); // NEW
test('Settings tabs support arrow keys and keep native draft controls mounted', t => { // NEW
    const h = fixture(t), shell = h.w.TrellisSettings.create(h.ui, { garden: h.moduleCell }), input = h.w.document.createElement('input'); input.value = 'Draft'; shell.panels.garden.append(input); h.w.document.body.append(shell.div); // NEW
    shell.activate('project'); const tabs = shell.div.querySelectorAll('[role=tab]'); tabs[0].dispatchEvent(new h.w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); // NEW
    assert.equal(shell.tab, 'garden'); assert.equal(h.w.document.activeElement, tabs[1]); assert.equal(input.value, 'Draft'); assert.equal(input.isConnected, true); // NEW
    tabs[1].dispatchEvent(new h.w.KeyboardEvent('keydown', { key: 'Home', bubbles: true })); assert.equal(shell.tab, 'project'); assert.equal(shell.panels.garden.hidden, true); shell.dispose(); // NEW
}); // NEW
test('Performance controls save immediately, reject invalid input and survive Cancel without document changes', async t => { // NEW
    const h = fixture(t), before = h.w.mxUtils.getXml(h.ui.getXmlFileData()); h.undoManager.clear(); // NEW
    await h.w.TrellisSettings.open(h.ui, { tab: 'preferences' }); await tick(); const dialog = h.dialogs.at(-1); // NEW
    const input = dialog.querySelector('[data-performance-setting=total]'), groups = dialog.querySelector('[data-performance-setting=expandedGroups]'); // NEW
    assert.equal(input.value, '1000'); assert.equal(groups.value, '2'); assert.equal(groups.max, '10'); // NEW
    input.value = '250'; input.dispatchEvent(new h.w.Event('change')); assert.equal(h.w.TrellisPerformance.install(h.ui).get().total, 250); // NEW
    groups.value = '11'; groups.dispatchEvent(new h.w.Event('change')); assert.equal(groups.getAttribute('aria-invalid'), 'true'); assert.equal(h.w.TrellisPerformance.install(h.ui).get().expandedGroups, 2); // NEW
    [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Cancel').click(); // NEW
    assert.equal(h.w.TrellisPerformance.install(h.ui).get().total, 250); assert.equal(h.w.mxUtils.getXml(h.ui.getXmlFileData()), before); assert.equal(h.undoManager.canUndo(), false); // NEW
    const updates = [], performance = h.w.TrellisPerformance.install(h.ui), unsubscribe = performance.subscribe(value => updates.push(value.total)); h.w.TrellisPreferences.resetCurrent(); unsubscribe(); assert.equal(performance.get().total, 1000); assert.deepEqual(updates, [1000]); assert.equal(h.w.mxUtils.getXml(h.ui.getXmlFileData()), before); assert.equal(h.undoManager.canUndo(), false); // NEW: reset updates the existing performance controller without broadcasting an identity switch.
}); // NEW
