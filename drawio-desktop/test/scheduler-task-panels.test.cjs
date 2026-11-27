const assert = require('node:assert/strict'); // CHANGE
const test = require('node:test'); // CHANGE
const { createSchedulerSummaryFixture, waitFor } = require('./helpers/scheduler-summary-fixture.cjs'); // CHANGE
const { loadSchedulerHooks } = require('./helpers/garden-scheduler-harness.cjs'); // CHANGE
const prefix = 'trellis.scheduler.taskPanelRatio.v1:'; // CHANGE
const rules = ['Water', 'Weed'].map((title, index) => ({ id: 'custom-' + index, title, taskTypeId: 'general', startAnchorStage: 'SOW', endMode: 'fixed_days', durationDays: 1 })); // CHANGE

/** Exercise retained task forms with the real scheduler, recovery adapter and graph. */ // CHANGE
async function fixture(t, options = {}) { // CHANGE
    const f = createSchedulerSummaryFixture(t, { cropAttrs: { task_template_json: JSON.stringify({ version: 2, rules: options.rules || rules }) }, globals: { confirm: options.confirm || (() => true) } }); // CHANGE
    await f.open(); f.button('Tasks').click(); await waitFor(() => f.getDialog().querySelector('.usl-task-list')); // CHANGE
    const editor = () => f.getDialog().querySelector('.usl-task-editor'); // CHANGE
    const row = index => f.getDialog().querySelector('[data-scheduler-task-rule-index="' + index + '"] button'); // CHANGE
    const title = () => editor().querySelector('input'); // CHANGE
    async function select(index) { row(index).click(); await waitFor(() => title()?.value === f.schedulerConfig.recovery.capture().taskRules[index].title); } // CHANGE
    async function apply() { f.button('Apply task', editor()).click(); await waitFor(() => !f.button('Apply task', editor()).disabled); } // CHANGE
    return { ...f, get schedulerConfig() { return f.schedulerConfig; }, editor, row, title, select, apply, capture: () => f.schedulerConfig.recovery.capture() }; // CHANGE
} // CHANGE

test('task selection replaces row actions with a permanent editor and retains its DOM across apply and tabs', async t => { // CHANGE
    const f = await fixture(t), before = f.snapshot(); // CHANGE
    assert.match(f.editor().textContent, /Select a task/); assert.equal(f.getDialog().querySelector('.usl-task-list button[data-scheduler-task-delete]'), null); // CHANGE
    assert.equal(f.button('Edit'), undefined); await f.select(0); const title = f.title(); // CHANGE
    assert.equal(f.row(0).getAttribute('aria-pressed'), 'true'); assert.equal(f.button('Delete').closest('.usl-task-editor'), f.editor()); // CHANGE
    title.value = 'Water deeply'; await f.apply(); // CHANGE
    assert.equal(f.title(), title); assert.equal(f.capture().taskRules[0].title, 'Water deeply'); assert.equal(f.capture().taskEditor.index, 0); // CHANGE
    await f.select(1); assert.equal(f.button('Save and switch'), undefined); // CHANGE: applied task is clean.
    f.button('Schedule').click(); f.button('Tasks').click(); assert.equal(f.title().value, 'Weed'); assert.equal(f.snapshot(), before); // CHANGE
}); // CHANGE

for (const decision of ['Keep editing', 'Discard and switch', 'Save and switch']) test('unfinished task navigation: ' + decision, async t => { // CHANGE
    const f = await fixture(t); await f.select(0); const title = f.title(); title.value = 'Changed task'; // CHANGE
    f.row(1).click(); await waitFor(() => f.button(decision)); assert.equal(f.row(0).getAttribute('aria-pressed'), 'true'); // CHANGE
    f.button(decision).click(); await waitFor(() => f.getDialog().querySelector('.usl-task-navigation-prompt').hidden); // CHANGE
    if (decision === 'Keep editing') { assert.equal(f.title(), title); assert.equal(title.value, 'Changed task'); } // CHANGE
    else { await waitFor(() => f.title()?.value === 'Weed'); assert.equal(f.capture().taskRules[0].title, decision === 'Save and switch' ? 'Changed task' : 'Water'); } // CHANGE
}); // CHANGE

test('invalid Save and switch keeps the original draft, while Add Task uses the same guard', async t => { // CHANGE
    const f = await fixture(t); await f.select(0); const title = f.title(); title.value = ''; f.row(1).click(); // CHANGE
    await waitFor(() => f.button('Save and switch')); f.button('Save and switch').click(); await waitFor(() => f.getDialog().textContent.includes('Save task error')); // CHANGE
    assert.equal(f.title(), title); assert.equal(title.value, ''); assert.equal(f.capture().taskRules[0].title, 'Water'); // CHANGE
    f.button('Add Task').click(); await waitFor(() => f.button('Discard and switch')); f.button('Discard and switch').click(); // CHANGE
    await waitFor(() => f.editor().firstElementChild.textContent === 'Add task' && !!f.title()); // CHANGE
    assert.equal(f.button('Delete').hidden, true); f.title().value = 'Feed'; await f.apply(); await f.apply(); // CHANGE
    assert.equal(f.capture().taskRules.length, 3); assert.equal(f.capture().taskEditor.index, 2); assert.equal(f.button('Delete').hidden, false); // CHANGE
}); // CHANGE

test('editor-only Delete combines confirmation, respects cancellation and removes the selected rule', async t => { // CHANGE
    const messages = []; let approve = false; // CHANGE
    const f = await fixture(t, { rules: [{ ...rules[0], id: 'sow', title: 'Sow' }, rules[1]], confirm: message => { messages.push(message); return approve; } }); // CHANGE
    await f.select(0); f.title().value = 'Unfinished sow'; const before = f.snapshot(); f.button('Delete').click(); // CHANGE
    assert.equal(messages.length, 1); assert.match(messages[0], /built-in/); assert.match(messages[0], /unfinished/); assert.equal(f.title().value, 'Unfinished sow'); // CHANGE
    approve = true; f.button('Delete').click(); await waitFor(() => f.capture().taskRules.length === 1); // CHANGE
    assert.match(f.editor().textContent, /Select a task/); assert.equal(f.capture().taskRules[0].title, 'Weed'); assert.equal(f.snapshot(), before); // CHANGE
    await f.select(0); f.button('Delete').click(); await waitFor(() => f.capture().taskRules.length === 0); assert.match(f.getDialog().querySelector('.usl-task-list').textContent, /No tasks defined/); // CHANGE
}); // CHANGE

test('Cancel clears selection and recovery restores unfinished input in the permanent editor', async t => { // CHANGE
    const f = await fixture(t); await f.select(1); f.title().value = ''; const draft = JSON.parse(JSON.stringify(f.capture())); // CHANGE
    f.button('Cancel', f.editor()).click(); assert.match(f.editor().textContent, /Select a task/); assert.equal(f.capture().taskRules[1].title, 'Weed'); // CHANGE
    f.ui.hideDialog(); await f.open(); await f.schedulerConfig.recovery.restore(draft); // CHANGE
    assert.equal(f.title().value, ''); assert.equal(f.row(1).getAttribute('aria-pressed'), 'true'); assert.equal(f.capture().taskEditor.index, 1); // CHANGE
}); // CHANGE

test('input changed during asynchronous validation remains dirty and is never applied silently', async t => { // CHANGE
    const hooks = loadSchedulerHooks(), document = hooks.__testWindow.document; t.after(() => document.defaultView.close()); // CHANGE
    const host = document.createElement('div'); document.body.append(host); let release, calls = 0; const saved = [], errors = []; // CHANGE
    const editor = await hooks.renderTaskRuleEditor(host, rules[0], { garden: null, isCurrent: () => true, allowedStages: () => ++calls === 1 ? Promise.resolve(['SOW']) : new Promise(resolve => { release = resolve; }), onSave: rule => saved.push(rule), onCancel() {}, onError: message => errors.push(message) }); // CHANGE
    const title = host.querySelector('input'); title.value = 'Submitted title'; const applying = editor.save(); await waitFor(() => release); title.value = 'Newer unfinished title'; release(['SOW']); // CHANGE
    assert.equal(await applying, false); assert.equal(saved.length, 0); assert.equal(editor.dirty(), true); assert.equal(title.value, 'Newer unfinished title'); assert.match(errors[0], /changed while applying/); // CHANGE
}); // CHANGE

/** Isolate identity/storage behavior without changing the graph or relying on browser layout. */ // CHANGE
function preferencesFixture(t, storage = new Map(), identity) { // CHANGE
    let user = { portableIdentityId: 'alice' }; const hooks = loadSchedulerHooks({ graph: { __trellisUsers: { getCurrentUser: () => user } } }), root = hooks.__testWindow, writes = []; // CHANGE
    t.after(() => root.document.defaultView.close()); if (identity) root.trellisIdentity = identity; // CHANGE
    root.localStorage = { getItem: key => storage.get(key) ?? null, setItem(key, value) { writes.push(key); storage.set(key, value); } }; // CHANGE
    return { hooks, root, writes, storage, preferences: hooks.installTaskPanelPreferences(), switchUser(value) { user = value; root.dispatchEvent(new root.document.defaultView.Event('trellisUsersSessionChanged')); } }; // CHANGE
} // CHANGE

test('divider preferences persist by portable user on this device and isolate signed-out sessions', t => { // CHANGE
    const f = preferencesFixture(t); assert.equal(f.preferences.get(), 1 / 3); f.preferences.set(0.4); assert.equal(f.storage.get(prefix + 'identity:alice'), '0.4'); // CHANGE
    f.switchUser({ portableIdentityId: 'bob' }); assert.equal(f.preferences.get(), 1 / 3); f.preferences.set(0.45); // CHANGE
    f.switchUser({ portableIdentityId: 'alice' }); assert.equal(f.preferences.get(), 0.4); // CHANGE
    f.switchUser(null); f.preferences.set(0.35); assert.equal(f.writes.length, 2); f.switchUser({ portableIdentityId: 'bob' }); assert.equal(f.preferences.get(), 0.45); // CHANGE
    const reopened = preferencesFixture(t, f.storage); assert.equal(reopened.preferences.get(), 0.4); // CHANGE
}); // CHANGE

test('corrupt storage and unresolved identities use safe session preferences without leaking writes', async t => { // CHANGE
    const bad = preferencesFixture(t, new Map([[prefix + 'identity:alice', '"bad"']])); assert.equal(bad.preferences.get(), 1 / 3); // CHANGE
    bad.root.localStorage.setItem = () => { throw Error('Unavailable'); }; bad.preferences.set(0.42); assert.equal(bad.preferences.get(), 0.42); // CHANGE
    let resolve; const f = preferencesFixture(t, new Map(), { getSession: () => new Promise(done => { resolve = done; }) }); // CHANGE
    f.preferences.set(0.4); assert.equal(f.writes.length, 0); resolve({ identityId: 'resolved' }); await new Promise(done => setTimeout(done, 0)); // CHANGE
    assert.equal(f.preferences.get(), 1 / 3); f.preferences.set(0.46); assert.deepEqual(f.writes, [prefix + 'identity:resolved']); // CHANGE
}); // CHANGE

test('divider clamps widths, supports keyboard, cancels drags on identity change and preserves preference through stacking', t => { // CHANGE
    const f = preferencesFixture(t), doc = f.root.document, view = doc.defaultView; // CHANGE
    const body = doc.createElement('div'), workspace = doc.createElement('div'), panels = doc.createElement('div'), divider = doc.createElement('div'); panels.append(divider); workspace.append(panels); body.append(workspace); doc.body.append(body); // CHANGE
    let width = 1100, height = 600; Object.defineProperty(workspace, 'clientWidth', { get: () => width }); Object.defineProperty(body, 'clientHeight', { get: () => height }); Object.defineProperty(panels, 'clientWidth', { get: () => width }); Object.defineProperty(divider, 'offsetWidth', { value: 8 }); // CHANGE
    panels.getBoundingClientRect = () => ({ left: 0 }); const layout = f.hooks.mountSchedulerTaskPanels(body, workspace, panels, divider, f.preferences); t.after(layout.dispose); // CHANGE
    const key = value => divider.dispatchEvent(new view.KeyboardEvent('keydown', { key: value, bubbles: true })); // CHANGE
    key('Home'); assert.equal(Math.round(parseFloat(panels.style.getPropertyValue('--task-list-width'))), 260); key('End'); assert.equal(Math.round(width - 20 - parseFloat(panels.style.getPropertyValue('--task-list-width'))), 480); // CHANGE
    const saved = f.preferences.get(); width = 700; layout.sync(); assert.equal(body.dataset.taskSplit, 'false'); assert.equal(f.preferences.get(), saved); width = 1100; layout.sync(); assert.equal(body.dataset.taskSplit, 'true'); // CHANGE
    function pointer(type, x) { const event = new view.Event(type); Object.assign(event, { button: 0, pointerId: 1, clientX: x }); divider.dispatchEvent(event); } // CHANGE
    pointer('pointerdown', 400); pointer('pointermove', 500); f.switchUser({ portableIdentityId: 'bob' }); pointer('pointerup', 500); assert.equal(f.preferences.get(), 1 / 3); // CHANGE
    height = 350; layout.sync(); assert.equal(body.dataset.taskSplit, 'false'); height = 600; layout.sync(); key('ArrowRight'); assert.ok(f.preferences.get() > 1 / 3); // CHANGE
    layout.dispose(); const previous = f.preferences.get(); key('ArrowLeft'); assert.equal(f.preferences.get(), previous); // CHANGE
}); // CHANGE
