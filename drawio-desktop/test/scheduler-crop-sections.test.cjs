const assert = require('node:assert/strict'); // CHANGE
const test = require('node:test'); // CHANGE
const fs = require('node:fs'); // CHANGE
const path = require('node:path'); // CHANGE
const { loadSchedulerHooks } = require('./helpers/garden-scheduler-harness.cjs'); // CHANGE
const { createSchedulerOverlapFixture, waitFor } = require('./helpers/scheduler-overlap-fixture.cjs'); // CHANGE
const prefix = 'trellis.scheduler.cropSections.v1:'; // CHANGE
const cropOptions = [ // CHANGE
    { value: '1', label: 'Basil', lifecycle: 'annual' }, // CHANGE
    { value: '2', label: 'Beet', lifecycle: 'biennial' }, // CHANGE
    { value: '3', label: 'Blueberry', lifecycle: 'perennial' }, // CHANGE
    { value: '4', label: 'Mystery crop', lifecycle: 'uncategorized' }, // CHANGE
    { value: '5', label: 'Beans', lifecycle: 'annual' } // CHANGE
]; // CHANGE

/** Mount the real picker and preference controller with controllable identities and device storage. */ // CHANGE
function fixture(t, { graph = {}, storage = new Map(), identity } = {}) { // CHANGE
    const hooks = loadSchedulerHooks({ graph }), root = hooks.__testWindow, document = root.document, writes = []; // CHANGE
    root.localStorage = { getItem: key => storage.get(key) ?? null, setItem(key, value) { writes.push(key); storage.set(key, value); } }; // CHANGE
    if (identity) root.trellisIdentity = identity; // CHANGE
    const preferences = hooks.installCropSectionPreferences(); // CHANGE
    const dialog = document.createElement('div'); dialog.className = 'usl-scheduler-dialog'; document.body.append(dialog); // CHANGE
    function picker(enabled = true) { // CHANGE
        const select = document.createElement('select'); // CHANGE
        const combo = hooks.createSchedulerCropCombobox(select, enabled ? { sectionExpansion: preferences } : {}); // CHANGE
        dialog.append(combo.root); // CHANGE
        const refresh = (options = cropOptions, filter = 'all', selected = '1') => { // CHANGE
            const groups = hooks.buildGroupedCropOptions(options, { filter, selectedValue: selected }); // CHANGE
            hooks.renderGroupedCropOptions(select, groups, selected); combo.refresh(groups, selected); return groups; // CHANGE
        }; // CHANGE
        refresh(); const trigger = combo.root.querySelector('button'); // CHANGE
        return { combo, select, trigger, refresh, open() { trigger.click(); return document.querySelector('.usl-crop-combobox-panel'); } }; // CHANGE
    } // CHANGE
    t.after(() => document.defaultView.close()); // CHANGE
    const userChanged = () => root.dispatchEvent(new document.defaultView.Event('trellisUsersSessionChanged')); // CHANGE
    return { hooks, root, document, preferences, storage, writes, picker, userChanged }; // CHANGE
} // CHANGE

function heading(panel, key) { return panel.querySelector('[data-crop-section="' + key + '"]'); } // CHANGE
function search(panel, value) { // CHANGE
    const input = panel.querySelector('input'); input.value = value; input.dispatchEvent(new input.ownerDocument.defaultView.Event('input', { bubbles: true })); // CHANGE
} // CHANGE

test('scheduler sections start collapsed, expand independently, preserve selection and stable keys', t => { // CHANGE
    const f = fixture(t), p = f.picker(), panel = p.open(); let changes = 0; // CHANGE
    assert.equal(panel.classList.contains('trellis-surfaces'), true); // CHANGE
    p.select.addEventListener('change', () => changes++); // CHANGE
    assert.deepEqual([...panel.querySelectorAll('[data-crop-section]')].map(node => node.textContent.trim()), ['▸Annual crops (2)', '▸Biennial crops (1)', '▸Perennial crops (1)', '▸Uncategorized crops (1)']); // CHANGE
    assert.equal(panel.querySelectorAll('[role="option"]').length, 0); // CHANGE
    const annual = heading(panel, 'annual'); annual.focus(); annual.click(); // CHANGE
    assert.equal(heading(panel, 'annual').getAttribute('aria-expanded'), 'true'); // CHANGE
    assert.equal(f.document.activeElement, heading(panel, 'annual')); // CHANGE
    assert.equal(f.document.getElementById(heading(panel, 'annual').getAttribute('aria-controls')).hidden, false); // CHANGE
    heading(panel, 'perennial').click(); // CHANGE
    assert.equal(heading(panel, 'annual').getAttribute('aria-expanded'), 'true'); // CHANGE
    assert.equal(heading(panel, 'perennial').getAttribute('aria-expanded'), 'true'); // CHANGE
    assert.equal(p.select.value, '1'); assert.equal(changes, 0); assert.equal(f.writes.length, 0); // CHANGE
    const groups = p.refresh(); groups.find(group => group.key === 'annual').label = 'Renamed annual section'; p.combo.refresh(groups, '1'); // CHANGE
    assert.match(heading(panel, 'annual').textContent, /Renamed annual section/); // CHANGE
    assert.equal(heading(panel, 'annual').getAttribute('aria-expanded'), 'true'); // CHANGE
    panel.querySelector('[data-crop-value="5"]').click(); // CHANGE
    assert.equal(p.select.value, '5'); assert.equal(changes, 1); assert.equal(panel.isConnected, false); // CHANGE
    p.open(); assert.equal(heading(panel, 'annual').getAttribute('aria-expanded'), 'true'); // CHANGE
    p.trigger.click(); p.combo.root.remove(); // CHANGE
    const replacement = f.picker(); replacement.open(); // CHANGE
    assert.equal(heading(f.document.querySelector('.usl-crop-combobox-panel'), 'annual').getAttribute('aria-expanded'), 'true'); // CHANGE
}); // CHANGE

test('search reveals matching sections temporarily and restores preferences after clearing', t => { // CHANGE
    const f = fixture(t), p = f.picker(), panel = p.open(); // CHANGE
    heading(panel, 'biennial').click(); search(panel, 'Ba'); // CHANGE
    assert.equal(panel.querySelectorAll('[data-crop-section]').length, 1); // CHANGE
    assert.match(heading(panel, 'annual').textContent, /Annual crops \(1\)/); // CHANGE
    assert.equal(heading(panel, 'annual').disabled, true); // CHANGE
    assert.equal(heading(panel, 'annual').getAttribute('aria-expanded'), 'true'); // CHANGE
    heading(panel, 'annual').click(); assert.equal(f.preferences.get().annual, undefined); // CHANGE
    assert.equal(panel.querySelector('[role="option"]').textContent, 'Basil'); // CHANGE
    search(panel, 'no such crop'); assert.match(panel.textContent, /No crops match/); // CHANGE
    search(panel, '   '); // CHANGE
    assert.equal(heading(panel, 'annual').getAttribute('aria-expanded'), 'false'); // CHANGE
    assert.equal(heading(panel, 'biennial').getAttribute('aria-expanded'), 'true'); // CHANGE
    assert.equal(heading(panel, 'biennial').disabled, false); // CHANGE
    assert.equal(f.writes.length, 0); // CHANGE
}); // CHANGE

test('filtering and suitability refresh preserve expansion, selected exceptions, order and keyboard focus', t => { // CHANGE
    const f = fixture(t), p = f.picker(), panel = p.open(); heading(panel, 'annual').click(); // CHANGE
    const crop = panel.querySelector('[data-crop-value="1"]'); crop.focus(); // CHANGE
    p.refresh(cropOptions.map(option => ({ ...option, displayLabel: option.label + ' - updated suitability' }))); // CHANGE
    assert.equal(f.document.activeElement.dataset.cropValue, '1'); // CHANGE
    assert.match(f.document.activeElement.textContent, /updated suitability/); // CHANGE
    assert.deepEqual([...panel.querySelectorAll('[role="option"]')].map(node => node.dataset.cropValue), ['1', '5']); // CHANGE
    p.refresh(cropOptions, 'perennial', '1'); // CHANGE
    assert.match(panel.textContent, /Current selection/); assert.equal(panel.querySelector('[data-crop-value="1"]').textContent, 'Basil'); // CHANGE
    assert.equal(heading(panel, 'annual'), null); assert.equal(heading(panel, 'perennial').getAttribute('aria-expanded'), 'false'); // CHANGE
    p.refresh(); assert.equal(heading(panel, 'annual').getAttribute('aria-expanded'), 'true'); // CHANGE
    p.refresh(cropOptions.filter(option => option.lifecycle !== 'uncategorized')); assert.equal(heading(panel, 'uncategorized'), null); // CHANGE
    p.refresh([]); assert.match(panel.textContent, /No crops match/); assert.equal(panel.querySelector('[data-crop-section]'), null); // CHANGE
}); // CHANGE

test('Escape from headings or crop rows closes only the picker and returns focus to the trigger', t => { // CHANGE
    const f = fixture(t), p = f.picker(); let escaped = false; f.document.addEventListener('keydown', () => { escaped = true; }); // CHANGE
    for (const fromCrop of [false, true]) { // CHANGE
        const panel = p.open(); if (fromCrop) heading(panel, 'annual').click(); // CHANGE
        const target = fromCrop ? panel.querySelector('[role="option"]') : heading(panel, 'annual'); target.focus(); // CHANGE
        target.dispatchEvent(new f.document.defaultView.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); // CHANGE
        assert.equal(panel.isConnected, false); assert.equal(f.document.activeElement, p.trigger); assert.equal(escaped, false); // CHANGE
    } // CHANGE
}); // CHANGE

test('preferences persist across fresh scheduler instances and isolate portable identities across gardens', async t => { // CHANGE
    const storage = new Map(); let status; const identity = { getSession: async () => ({ identityId: 'alice' }), onStatus(callback) { status = callback; } }; // CHANGE
    const f = fixture(t, { identity, storage }); await Promise.resolve(); // CHANGE
    const p = f.picker(), panel = p.open(); heading(panel, 'annual').click(); // CHANGE
    assert.deepEqual(JSON.parse(storage.get(prefix + 'identity:alice')), { annual: true }); // CHANGE
    status({ session: { identityId: 'bob' } }); assert.equal(heading(panel, 'annual').getAttribute('aria-expanded'), 'false'); // CHANGE
    heading(panel, 'perennial').click(); status({ session: { identityId: 'alice' } }); // CHANGE
    assert.equal(heading(panel, 'annual').getAttribute('aria-expanded'), 'true'); assert.equal(heading(panel, 'perennial').getAttribute('aria-expanded'), 'false'); // CHANGE
    const second = fixture(t, { storage, identity: { getSession: async () => ({ identityId: 'alice' }) } }); await Promise.resolve(); // CHANGE
    assert.equal(heading(second.picker().open(), 'annual').getAttribute('aria-expanded'), 'true'); // CHANGE
    status({ session: null }); assert.equal(heading(panel, 'annual').getAttribute('aria-expanded'), 'false'); // CHANGE
    const writes = f.writes.length; heading(panel, 'biennial').click(); assert.equal(f.writes.length, writes); // CHANGE
}); // CHANGE

test('legacy user preferences are project-scoped and user events reload the correct state', t => { // CHANGE
    let user = { id: 'alice' }, project = 'garden-a'; const graph = { __trellisUsers: { getCurrentUser: () => user, getDiagramKey: () => project } }; // CHANGE
    const f = fixture(t, { graph }), p = f.picker(), panel = p.open(); heading(panel, 'annual').click(); // CHANGE
    assert.ok(f.storage.has(prefix + JSON.stringify(['legacy', 'garden-a', 'alice']))); // CHANGE
    user = { id: 'bob' }; f.userChanged(); assert.equal(heading(panel, 'annual').getAttribute('aria-expanded'), 'false'); // CHANGE
    user = { id: 'alice' }; project = 'garden-b'; f.userChanged(); assert.equal(heading(panel, 'annual').getAttribute('aria-expanded'), 'false'); // CHANGE
    project = 'garden-a'; f.userChanged(); assert.equal(heading(panel, 'annual').getAttribute('aria-expanded'), 'true'); // CHANGE
    user = null; f.userChanged(); assert.equal(heading(panel, 'annual').getAttribute('aria-expanded'), 'false'); // CHANGE
}); // CHANGE

test('pending identity choices stay transient and stale session responses cannot overwrite a newer identity', async t => { // CHANGE
    let resolveSession, status; const identity = { getSession: () => new Promise(resolve => { resolveSession = resolve; }), onStatus(callback) { status = callback; } }; // CHANGE
    const graph = { __trellisUsers: { getCurrentUser: () => ({ id: 'legacy' }), getDiagramKey: () => 'garden' } }; // CHANGE
    const f = fixture(t, { graph, identity }), panel = f.picker().open(); heading(panel, 'annual').click(); assert.equal(f.writes.length, 0); // CHANGE
    status({ session: { identityId: 'bob' } }); assert.equal(heading(panel, 'annual').getAttribute('aria-expanded'), 'false'); // CHANGE
    resolveSession({ identityId: 'alice' }); await Promise.resolve(); heading(panel, 'biennial').click(); // CHANGE
    assert.deepEqual(f.writes, [prefix + 'identity:bob']); // CHANGE
}); // CHANGE

test('corrupt preferences, invalid values and storage failures keep the picker usable', async t => { // CHANGE
    for (const saved of ['invalid json', '{"annual":"true","biennial":1,"perennial":true,"unknown":true}', 'null']) { // CHANGE
        const storage = new Map([[prefix + 'identity:alice', saved]]); // CHANGE
        const f = fixture(t, { storage, identity: { getSession: async () => ({ identityId: 'alice' }) } }); await Promise.resolve(); // CHANGE
        const panel = f.picker().open(); assert.equal(heading(panel, 'annual').getAttribute('aria-expanded'), 'false'); // CHANGE
        assert.equal(heading(panel, 'biennial').getAttribute('aria-expanded'), 'false'); // CHANGE
        assert.equal(heading(panel, 'perennial').getAttribute('aria-expanded'), String(saved.includes('"perennial":true'))); // CHANGE
        f.root.localStorage.setItem = () => { throw new Error('storage full'); }; heading(panel, 'annual').click(); // CHANGE
        assert.equal(heading(panel, 'annual').getAttribute('aria-expanded'), 'true'); // CHANGE
        f.document.querySelector('.usl-crop-combobox-button').click(); // CHANGE
        assert.equal(heading(f.picker().open(), 'annual').getAttribute('aria-expanded'), 'true'); // CHANGE
    } // CHANGE
    const f = fixture(t); Object.defineProperty(f.root, 'localStorage', { get() { throw new Error('unavailable'); } }); // CHANGE
    f.root.Trellis = { users: { getCurrentUser: () => ({ portableIdentityId: 'alice' }) } }; // CHANGE
    const panel = f.picker().open(); heading(panel, 'annual').click(); assert.equal(heading(panel, 'annual').getAttribute('aria-expanded'), 'true'); // CHANGE
}); // CHANGE

test('failed identity resolution never writes pending choices into a legacy account', async t => { // CHANGE
    const graph = { __trellisUsers: { getCurrentUser: () => ({ id: 'legacy' }), getDiagramKey: () => 'garden' } }; // CHANGE
    const f = fixture(t, { graph, identity: { getSession: async () => { throw new Error('identity unavailable'); } } }); // CHANGE
    await Promise.resolve(); await Promise.resolve(); const panel = f.picker().open(); heading(panel, 'annual').click(); // CHANGE
    assert.equal(f.writes.length, 0); assert.equal(heading(panel, 'annual').getAttribute('aria-expanded'), 'true'); // CHANGE
}); // CHANGE

test('device storage changes reload open sections, including explicitly saved collapse choices', async t => { // CHANGE
    const f = fixture(t, { identity: { getSession: async () => ({ identityId: 'alice' }) } }); await Promise.resolve(); // CHANGE
    const p = f.picker(), panel = p.open(); heading(panel, 'annual').click(); heading(panel, 'annual').click(); // CHANGE
    assert.deepEqual(JSON.parse(f.storage.get(prefix + 'identity:alice')), { annual: false }); // CHANGE
    f.storage.set(prefix + 'identity:alice', '{"perennial":true}'); // CHANGE
    f.root.dispatchEvent(new f.document.defaultView.StorageEvent('storage', { key: prefix + 'identity:alice' })); // CHANGE
    assert.equal(heading(panel, 'annual').getAttribute('aria-expanded'), 'false'); assert.equal(heading(panel, 'perennial').getAttribute('aria-expanded'), 'true'); // CHANGE
    p.trigger.click(); const oldHeading = heading(panel, 'annual'); // CHANGE
    f.storage.set(prefix + 'identity:alice', '{"annual":true}'); // CHANGE
    f.root.dispatchEvent(new f.document.defaultView.StorageEvent('storage', { key: prefix + 'identity:alice' })); // CHANGE
    assert.equal(oldHeading.getAttribute('aria-expanded'), 'false'); p.open(); assert.equal(heading(panel, 'annual').getAttribute('aria-expanded'), 'true'); // CHANGE
}); // CHANGE

test('shared picker callers remain expanded unless explicitly configured', t => { // CHANGE
    const f = fixture(t), panel = f.picker(false).open(); // CHANGE
    assert.equal(panel.classList.contains('trellis-surfaces'), false); // CHANGE
    assert.equal(panel.querySelector('[data-crop-section]'), null); assert.equal(panel.querySelectorAll('[role="option"]').length, 5); // CHANGE
    const source = fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Scheduler_Dialog.js'), 'utf8'); // CHANGE
    assert.equal((source.match(/sectionExpansion: installCropSectionPreferences\('[^']+'\)/g) || []).length, 4); // CHANGE
}); // CHANGE

test('production scheduler folding leaves garden XML and undo history unchanged', async t => { // CHANGE
    const f = createSchedulerOverlapFixture(t); await f.open(); // CHANGE
    const before = f.snapshot(), history = f.undoManager.history.length; // CHANGE
    const trigger = f.getDialog().querySelector('.usl-scheduler-crop-combobox-wrap button'); trigger.click(); // CHANGE
    await waitFor(() => f.api.__testWindow.document.querySelector('.usl-crop-combobox-panel')); // CHANGE
    const panel = f.api.__testWindow.document.querySelector('.usl-crop-combobox-panel'); heading(panel, 'other').click(); // CHANGE
    await waitFor(() => panel.querySelector('[role="option"]')); heading(panel, 'other').click(); trigger.click(); // CHANGE
    assert.equal(f.snapshot(), before); assert.equal(f.undoManager.history.length, history); // CHANGE
}); // CHANGE
