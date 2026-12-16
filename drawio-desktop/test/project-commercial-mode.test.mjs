/** Project policy integration: year history, guarded drafts, automatic migration, and preserved authored plans. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs'; // NEW
import vm from 'node:vm'; // NEW
import { createRequire } from 'node:module'; // NEW
import '../drawio/src/main/webapp/js/trellis-project-license.js'; // NEW
import { validateProjectNameChange } from '../src/main/trellis-project-naming.js'; // NEW
import { projectSummary } from '../src/main/trellis-project-summary.js'; // NEW
const require = createRequire(import.meta.url), { loadPlantTilerMxGraph } = require('./helpers/plant-tiler-mxgraph-harness.cjs'), { createYearPlannerHarness, makePlanCrop } = require('./helpers/year-planner-harness.cjs'); // NEW
const A = globalThis.TrellisProjectLicense, year = A.currentYear(), plain = value => JSON.parse(JSON.stringify(value)); // NEW

function fixture(t, record = null) { // NEW
    const f = loadPlantTilerMxGraph(); t.after(() => f.close()); // NEW
    for (const file of ['trellis-project-location.js', 'trellis-project-license.js']) f.window.eval(fs.readFileSync(new URL('../drawio/src/main/webapp/js/' + file, import.meta.url), 'utf8')); // NEW
    const node = f.window.mxUtils.createXmlDocument().createElement('object'); node.setAttribute('trellis_users_diagram_id', 'garden'); // NEW
    if (record) node.setAttribute(A.ATTR, JSON.stringify(record)); f.graph.model.setValue(f.graph.getDefaultParent(), node); f.undoManager.clear(); // NEW
    return { ...f, A: f.window.TrellisProjectLicense }; // NEW
} // NEW
test('starter cards read the creator preference and only write the chosen project mode on apply', t => {
    const f = fixture(t), w = f.window, license = f.A;
    const pref = license.preferenceField(f.ui);
    assert.equal(pref.input.value, 'personal');
    pref.input.value = 'commercial'; pref.save();
    const host = w.document.createElement('div');
    w.document.body.append(host);
    const draft = license.settings(f.ui, (text, field) => {
        const wrap = w.document.createElement('label'); wrap.append(text, field); host.append(wrap); return { wrap };
    }, true, host);
    assert.equal(host.querySelector(':checked').value, 'commercial');
    const org = host.querySelector('input[type=text]');
    org.value = 'Test grower';
    host.querySelector('[value=personal]').click();
    assert.equal(org.parentElement.hidden, true);
    assert.equal(license.read(f.ui), null);
    draft.validate(); draft.apply();
    assert.equal(license.read(f.ui).category, 'personal');
    assert.equal(license.read(f.ui).organization, '');
    assert.equal(license.preferenceField(f.ui).input.value, 'commercial');
});
function settings(f, creating = false) { // NEW
    const host = f.window.document.createElement('div'); f.window.document.body.append(host); // NEW
    const labels = [], draft = f.A.settings(f.ui, (label, control) => { labels.push(label); host.append(control); }, creating); // CHANGE
    return { host, draft, labels, on: host.querySelectorAll('button')[1], off: host.querySelectorAll('button')[0] }; // CHANGE
} // NEW
/** Exercise the shipped project policy against the planner's deterministic graph and real editing holds. */ // NEW
function commercialPlanner(t, record = A.initialize(null), options = {}) { // NEW
    const h = createYearPlannerHarness({ editingHolds: options }); t.after(() => h.dom.window.close()); // NEW
    const context = vm.createContext({ window: h.window, document: h.document }); // NEW
    for (const name of ['trellis-project-location', 'trellis-project-license']) vm.runInContext(fs.readFileSync(new URL('../drawio/src/main/webapp/js/' + name + '.js', import.meta.url), 'utf8'), context); // NEW
    const node = h.document.createElement('object'); node.setAttribute('trellis_users_diagram_id', 'project'); node.setAttribute(A.ATTR, JSON.stringify(record)); h.root.value = node; // NEW
    h.graph.getModel().setValue = (cell, value) => { cell.value = value; }; h.window.confirm = () => true; // NEW
    const forms = []; h.window.Trellis.sharing.registerObjectForm = config => { forms.push(config); return h.editing.manager.registerForm(config); }; // NEW
    return { ...h, policy: h.window.TrellisProjectLicense, forms }; // NEW
} // NEW

test('mode history preserves past years through repeated switches and calendar rollover', () => { // NEW
    const initial = A.initialize({ version: 1, category: 'education', organization: 'School' }, 2026); // NEW
    assert.equal(initial.legacyCategory, 'education'); assert.equal(A.enabled(initial, 2025), true); assert.equal(A.enabled(initial, 2026), false); // NEW
    const on = A.setMode(initial, true, 2026), off = A.setMode(on, false, 2026), next = A.setMode(off, true, 2027); // NEW
    assert.equal(next.modeChanges.length, 2); assert.equal(A.enabled(next, 2026), false); assert.equal(A.enabled(next, 2027), true); assert.equal(A.enabled(next, 2040), true); // NEW
    assert.doesNotThrow(() => A.validateChange(off, next, 2027)); assert.throws(() => A.validateChange(next, on, 2027), /Past years/); // NEW
    assert.equal(A.enabled(A.initialize(null, 2026, true), 2025), false); // NEW
    for (const category of ['personal', 'education', 'unsure', 'commercial']) assert.equal(A.enabled(A.initialize({ version: 1, category, organization: '' }, 2026), 2026), category === 'commercial'); // NEW
    assert.throws(() => A.normalize({ ...initial, modeChanges: [{ year: 2026, commercial: false }, { year: 2026, commercial: false }] }), /history/); // NEW
    assert.throws(() => A.normalize({ ...initial, category: 'commercial' }), /conflicts/); // NEW
}); // NEW

test('accepted metadata validates historical modes and summaries preserve their public interface', () => { // NEW
    const xml = record => '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_diagram_id="garden" trellis_users_json="{&quot;usersEnabled&quot;:true,&quot;users&quot;:[{&quot;id&quot;:&quot;admin&quot;,&quot;admin&quot;:true}]}" trellis_project_license_json="' + JSON.stringify(record).replaceAll('"', '&quot;') + '"><mxCell parent="0"/></object></root></mxGraphModel>'; // NEW
    const before = A.initialize(null, year - 1), after = A.setMode(before, true, year); // NEW
    assert.doesNotThrow(() => validateProjectNameChange(xml(before), xml(after), 'admin')); // NEW
    assert.throws(() => validateProjectNameChange(xml(before), xml(A.setMode(before, true, year - 1)), 'admin'), /Past years/); // NEW
    assert.deepEqual(projectSummary(xml(after), [], false).projectUse, { version: 1, category: 'commercial', organization: '' }); // NEW
}); // NEW

test('both toggle directions confirm before changing drafts, and neither writes before OK', t => { // NEW
    const f = fixture(t), s = settings(f, true), confirmations = []; f.ui.confirm = (message, yes, no) => confirmations.push({ message, yes, no }); // NEW
    assert.deepEqual(s.labels, ['Project use:', 'Project organisation (optional):', 'License guidance:']); assert.equal(s.host.querySelectorAll('[aria-label="Project use"]').length, 1); assert.equal(s.host.querySelector('input[readonly]'), null); // NEW
    s.on.click(); assert.equal(s.off.getAttribute('aria-pressed'), 'true'); assert.equal(f.A.read(f.ui), null); assert.throws(() => s.draft.validate(), /confirmation/); // CHANGE
    confirmations.shift().no(); assert.equal(s.off.getAttribute('aria-pressed'), 'true'); // CHANGE
    s.on.click(); const enable = confirmations.shift(); assert.match(enable.message, /changes the project’s commercial features/); enable.yes(); // NEW
    assert.equal(s.on.getAttribute('aria-pressed'), 'true'); assert.equal(f.A.read(f.ui), null); // CHANGE
    s.off.click(); const disable = confirmations.shift(); assert.match(disable.message, /preserved/); disable.no(); assert.equal(s.on.getAttribute('aria-pressed'), 'true'); // CHANGE
    s.off.click(); confirmations.shift().yes(); assert.equal(s.off.getAttribute('aria-pressed'), 'true'); // CHANGE
    s.draft.validate(); s.draft.apply(); assert.equal(f.A.enabled(f.A.read(f.ui), year), false); f.undoManager.undo(); assert.equal(f.A.read(f.ui), null); f.undoManager.redo(); assert.equal(f.A.enabled(f.A.read(f.ui), year), false); // NEW
}); // NEW

test('Settings rejects access loss and stale drafts, and nonadmins can save unrelated settings', t => { // NEW
    const initial = A.initialize(null), f = fixture(t, initial), s = settings(f); f.ui.confirm = (_message, yes) => yes(); s.on.click(); // NEW
    f.graph.__trellisUsers = { isEnabled: () => true, getCurrentUser: () => ({ admin: false }) }; assert.throws(() => s.draft.validate(), /administrator/); // NEW
    const viewer = settings(f); assert.equal(viewer.on.disabled, true); assert.equal(viewer.draft.changed(), false); viewer.draft.validate(); // NEW
    f.graph.__trellisUsers = null; f.A.write(f.ui, { ...initial, organization: 'Changed elsewhere' }); assert.throws(() => s.draft.validate(), /changed/); // NEW
}); // NEW

test('immediate mode command confirms before claiming and creates one undoable edit without saving the file', async t => { // NEW
    const f = fixture(t, A.initialize(null)), before = plain(f.A.read(f.ui)), confirmations = [], calls = [], parentEditor = {}; // NEW
    const file = { isEditable: () => true, save() { assert.fail('Mode changes must not force a file save'); } }; f.ui.getCurrentFile = () => file; // NEW
    f.ui.confirm = (message, yes, no) => confirmations.push({ message, yes, no }); // NEW
    f.window.Trellis = { sharing: { registerObjectForm(config) { assert.equal(config.parentEditor, parentEditor); assert.equal(config.targets().length, 1); calls.push('register'); return { acquire: async () => calls.push('claim'), complete: () => calls.push('complete'), dispose: () => calls.push('dispose') }; } } }; // NEW
    const cancelled = f.A.changeMode(f.ui, true, { parentEditor }); await new Promise(resolve => setImmediate(resolve)); assert.deepEqual(calls, []); confirmations.shift().no(); assert.equal(await cancelled, false); assert.deepEqual(plain(f.A.read(f.ui)), before); // NEW
    const changed = f.A.changeMode(f.ui, true, { parentEditor }); await new Promise(resolve => setImmediate(resolve)); // NEW
    await assert.rejects(f.A.changeMode(f.ui, true), /Finish the current/); const confirmation = confirmations.shift(); assert.match(confirmation.message, /every garden/); assert.match(confirmation.message, /does not undo/); confirmation.yes(); // NEW
    assert.equal(await changed, true); assert.deepEqual(calls, ['register', 'claim', 'complete', 'dispose']); assert.equal(f.A.commercialEnabled(f.ui, year), true); assert.equal(f.undoManager.history.length, 1); // NEW
    f.undoManager.undo(); assert.deepEqual(plain(f.A.read(f.ui)), before); f.undoManager.redo(); assert.equal(f.A.commercialEnabled(f.ui, year), true); // NEW
}); // NEW

test('immediate mode command rejects stale confirmation and claim completions', async t => { // NEW
    for (const phase of ['confirmation', 'claim']) for (const reason of ['permission', 'metadata', 'document', 'account', 'calendar', 'planner', 'session']) await t.test(phase + ': ' + reason, async t => { // NEW
        const f = fixture(t, A.initialize(null)), initial = plain(f.A.read(f.ui)); let resume, current = true, identity = { identityId: 'owner', generation: 1 }; // NEW
        const file = { isEditable: () => true }; f.ui.getCurrentFile = () => file; f.graph.__trellisUsers = { isEnabled: () => true, getCurrentUser: () => ({ id: 'admin', admin: true }) }; f.window.trellisIdentity = { getSession: async () => identity }; // NEW
        f.ui.confirm = (_message, yes) => { if (phase === 'confirmation') resume = yes; else yes(); }; // NEW
        f.window.Trellis = { sharing: { registerObjectForm: () => ({ acquire: () => new Promise(resolve => { resume = resolve; }), dispose() {} }) } }; // NEW
        const pending = f.A.changeMode(f.ui, true, { isCurrent: () => current }); await new Promise(resolve => setImmediate(resolve)); assert.equal(typeof resume, 'function'); // NEW
        if (reason === 'permission') f.graph.__trellisUsers.getCurrentUser = () => ({ id: 'admin', admin: false }); // NEW
        if (reason === 'metadata') f.A.write(f.ui, { ...initial, organization: 'Changed elsewhere' }); // NEW
        if (reason === 'document') f.ui.getCurrentFile = () => ({}); // NEW
        if (reason === 'account') identity = { identityId: 'different', generation: 2 }; // NEW
        if (reason === 'calendar') { const NativeDate = f.window.Date; f.window.Date = class extends NativeDate { constructor(value) { super(value === undefined ? year + 1 + '-01-01T12:00:00' : value); } }; } // NEW
        if (reason === 'planner') current = false; // NEW
        if (reason === 'session') f.window.dispatchEvent(new f.window.Event('trellisUsersSessionChanged')); // NEW
        resume(); await assert.rejects(pending, /administrator|changed/); assert.equal(f.A.read(f.ui).category, 'personal'); // NEW
    }); // NEW
}); // NEW

test('denied metadata claims preserve project mode', async t => { // NEW
    const f = fixture(t, A.initialize(null)); f.ui.confirm = (_message, yes) => yes(); // NEW
    f.window.Trellis = { sharing: { registerObjectForm: () => ({ acquire: async () => { throw new Error('Another editor holds project metadata'); }, dispose() {} }) } }; // NEW
    await assert.rejects(f.A.changeMode(f.ui, true), /Another editor/); assert.equal(f.A.commercialEnabled(f.ui, year), false); assert.equal(f.undoManager.history.length, 0); // NEW
}); // NEW

test('Sales Planning toggles the shared mode without committing a dirty parent planner', async t => { // NEW
    const h = commercialPlanner(t), plan = h.api.PlanSchema.createEmptyPlan(year); plan.crops.push(makePlanCrop()); // NEW
    plan.demandChannels[0].enabled = false; plan.csa.enabled = false; plan.demands = [{ id: 'retained-sale', channelId: plan.demandChannels[0].id, cropId: 'crop_1', qty: 3, unit: 'kg', from: year + '-06-01', to: year + '-06-07', frequency: 'week', everyN: 1 }]; // NEW
    h.api.PlanRepository.savePlanForYear(h.moduleCell, year, plan); const session = await h.openModal(year); // NEW
    session.plan.selfSufficiency.adults = 7; const parent = h.editing.editors[0]; parent.handle.touch(); await h.settle(); // NEW
    h.findButton('Sales Planning').click(); const control = h.document.querySelector('[data-year-plan-commercial]'), buttons = control.querySelectorAll('button'); // NEW
    assert.match(control.textContent, new RegExp('every garden from ' + year)); assert.equal(control.hidden, false); assert.equal(buttons[0].getAttribute('aria-pressed'), 'true'); // NEW
    buttons[1].click(); buttons[1].click(); await h.settle(120); // NEW
    assert.equal(h.forms.length, 1); assert.equal(h.forms[0].parentEditor, parent.handle); assert.equal(parent.handle.active(), true); assert.equal(parent.handle.dirty(), true); assert.equal(session.plan.selfSufficiency.adults, 7); // NEW
    assert.equal(h.api.PlanRepository.loadPlanForYear(h.moduleCell, year).selfSufficiency.adults, plan.selfSufficiency.adults); assert.equal(h.api.PlanRepository.loadDraftForYear(h.moduleCell, year), null); // NEW
    assert.equal(h.policy.commercialEnabled({ editor: { graph: h.graph } }, year), true); assert.equal(h.document.querySelector('[data-year-plan-strip="demand"]').hidden, false); assert.equal(h.document.querySelector('[data-year-plan-strip="csa"]').hidden, false); // NEW
    buttons[0].click(); await h.settle(120); assert.equal(h.document.querySelector('[data-year-plan-strip="demand"]').hidden, true); assert.equal(parent.handle.dirty(), true); assert.equal(session.plan.selfSufficiency.adults, 7); // NEW
    assert.equal(session.plan.demands[0].qty, 3); assert.equal(session.plan.demandChannels[0].enabled, false); assert.equal(session.plan.csa.enabled, false); // NEW
    assert.equal(h.document.querySelector('[data-trellis-edit-decision]'), null); // NEW
}); // NEW

test('Sales Planning locks historical modes and applies future-view changes from the current calendar year', async t => { // NEW
    const record = A.setMode(A.initialize(null, year - 1), true, year), h = commercialPlanner(t, record); // NEW
    await h.openModal(year - 1); h.findButton('Sales Planning').click(); // NEW
    const control = h.document.querySelector('[data-year-plan-commercial]'); assert.match(control.textContent, /Past-year mode cannot be changed/); assert.ok([...control.querySelectorAll('button')].every(button => button.disabled)); assert.equal(h.document.querySelector('[data-year-plan-strip="demand"]').hidden, true); // NEW
    h.setControlValue(h.document.querySelector('[data-trellis-quickstart="plan-year"]'), year + 1, 'change'); await h.settle(120); // NEW
    control.querySelector('button').click(); await h.settle(120); const saved = h.policy.read({ editor: { graph: h.graph } }); // NEW
    assert.equal(saved.modeChanges.at(-1).year, year); assert.equal(h.policy.enabled(saved, year), false); assert.equal(h.policy.enabled(saved, year - 1), false); // NEW
}); // NEW

test('historically commercial plans stay visible while the current project is noncommercial', async t => { // NEW
    const h = commercialPlanner(t); await h.openModal(year - 1); h.findButton('Sales Planning').click(); // NEW
    assert.equal(h.document.querySelector('[data-year-plan-strip="demand"]').hidden, false); assert.equal(h.document.querySelector('[data-year-plan-strip="csa"]').hidden, false); // NEW
    assert.equal(h.document.querySelectorAll('[data-year-plan-commercial] button')[1].getAttribute('aria-pressed'), 'true'); assert.ok([...h.document.querySelectorAll('[data-year-plan-commercial] button')].every(button => button.disabled)); // NEW
}); // NEW

test('Sales Planning shows claim failures beside the control and locks nonadministrator sessions', async t => { // NEW
    const h = commercialPlanner(t, A.initialize(null), { claim: async () => ({ ok: false, reason: 'Project metadata is busy' }) }); // NEW
    await h.openModal(year); h.findButton('Sales Planning').click(); const control = h.document.querySelector('[data-year-plan-commercial]'); // NEW
    control.querySelectorAll('button')[1].click(); await h.settle(120); assert.match(control.querySelector('[role="alert"]').textContent, /Project metadata is busy/); assert.equal(control.querySelector('[role="alert"]').hidden, false); // NEW
    assert.equal(h.policy.read({ editor: { graph: h.graph } }).category, 'personal'); // NEW
    h.graph.__trellisUsers = { isEnabled: () => true, getCurrentUser: () => ({ admin: false }) }; h.window.dispatchEvent(new h.window.Event('trellisUsersStoreChanged')); await h.settle(); // NEW
    assert.ok([...control.querySelectorAll('button')].every(button => button.disabled)); assert.match(control.textContent, /Only a project administrator/); // NEW
}); // NEW

test('automatic migration uses a metadata claim and accepted save, retaining legacy policy until completion', async t => { // NEW
    const f = fixture(t, { version: 1, category: 'education', organization: 'School' }), calls = []; let accept; // NEW
    const file = { fileObject: {}, save(_rename, success) { accept = success; calls.push('save'); }, isEditable: () => true }; f.ui.getCurrentFile = () => file; // NEW
    f.window.Trellis = { sharing: { registerObjectForm(config) { assert.ok(config.element); assert.equal(config.targets().length, 1); return { async acquire() { calls.push('claim'); }, complete() { calls.push('complete'); }, dispose() { calls.push('dispose'); } }; } } }; // NEW
    const migration = f.A.migrate(f.ui); await new Promise(resolve => setTimeout(resolve, 0)); // NEW
    assert.equal(f.A.read(f.ui).version, 2); assert.equal(f.A.commercialEnabled(f.ui, year), true); assert.deepEqual(calls, ['claim', 'save']); // NEW
    let joinedSettled = false; const joined = f.A.migrate(f.ui).then(value => { joinedSettled = true; return value; }); await Promise.resolve(); // NEW: a lifecycle fixture must await the existing migration even after its metadata write has become visible.
    assert.equal(joinedSettled, false, 'observing initialized metadata cannot acknowledge its still-pending save'); // NEW
    await assert.rejects(f.A.changeMode(f.ui, true), /initialization is pending/); // NEW
    accept(); assert.equal(await migration, true); assert.equal(f.A.commercialEnabled(f.ui, year), false); assert.equal(f.A.read(f.ui).legacyCategory, 'education'); // NEW
    assert.equal(await joined, true); // NEW: concurrent callers share the same accepted-save boundary without a second claim or write.
    assert.equal(await f.A.migrate(f.ui), false); assert.deepEqual(calls, ['claim', 'save', 'complete', 'dispose']); // NEW
}); // NEW

test('failed automatic migration restores legacy metadata and can be retried', async t => { // NEW
    const f = fixture(t), file = { fileObject: {}, isEditable: () => true, save(_rename, _success, failure) { failure(new Error('Offline')); } }; f.ui.getCurrentFile = () => file; // NEW
    assert.equal(await f.A.migrate(f.ui), false); assert.equal(f.A.read(f.ui), null); assert.equal(f.A.commercialEnabled(f.ui, year), true); assert.match(f.ui.__trellisCommercialModeError, /pending.*Offline/); // NEW
    file.save = (_rename, success) => success(); assert.equal(await f.A.migrate(f.ui), true); assert.equal(f.A.commercialEnabled(f.ui, year), false); assert.equal(f.ui.__trellisCommercialModeError, undefined); // NEW
}); // NEW

test('failed compensation keeps legacy policy active and cannot leak into a replacement project', async t => { // NEW
    const f = fixture(t); let edits = 0; const file = { fileObject: {}, isEditable: () => true, save(_rename, _success, failure) { failure(new Error('Offline')); } }; f.ui.getCurrentFile = () => file; // NEW
    const context = f.graph.__trellisEditContext || f.window.TrellisEditContext.install(f.ui); // NEW
    f.graph.__trellisEditContext = { ...context, apply(options, operation) { if (++edits > 1) throw new Error('Editing access lost'); return context.apply(options, operation); } }; // CHANGE
    assert.equal(await f.A.migrate(f.ui), false); assert.equal(f.A.commercialEnabled(f.ui, year), true, f.ui.__trellisCommercialModeError + ' edits=' + edits); assert.match(f.ui.__trellisCommercialModeError, /latest saved project/); // CHANGE
    assert.throws(() => settings(f).draft.validate(), /latest saved project/); // NEW
    f.ui.getCurrentFile = () => ({ isEditable: () => true }); assert.equal(f.A.commercialEnabled(f.ui, year), false); // NEW: another document never inherits the previous pending override.
}); // NEW

test('shared planner gate preserves authored commerce, household value, and historical demand', t => { // NEW
    const h = createYearPlannerHarness(); t.after(() => h.dom.window.close()); let record = A.initialize(null, 2026); // NEW
    h.window.TrellisProjectLicense = { commercialEnabled: (_ui, selectedYear) => A.enabled(record, selectedYear) }; // NEW
    const plan = h.api.PlanSchema.createEmptyPlan(2026); plan.crops.push(makePlanCrop({ packages: [{ unit: 'kg', baseType: 'kg', baseQty: 1, price: 2 }] })); // NEW
    plan.selfSufficiency.lines = [{ id: 'home', cropId: 'crop_1', qty: 2, unit: 'kg', from: '2026-06-01', to: '2026-06-07', frequency: 'week', everyN: 1 }]; // NEW
    plan.demands = [{ id: 'sale', channelId: 'farm_store', cropId: 'crop_1', qty: 3, unit: 'kg', from: '2026-06-01', to: '2026-06-07', frequency: 'week', everyN: 1 }]; // NEW
    plan.csa = { enabled: true, boxesPerWeek: 4, start: '2026-06-01', end: '2026-06-07', salePricePerBox: 9, salePriceMode: 'manual', components: [{ cropId: 'crop_1', qty: 1, unit: 'kg' }] }; // NEW
    const authored = JSON.stringify({ demands: plan.demands, csa: plan.csa, channels: plan.demandChannels }), sum = values => values.reduce((a, b) => a + b, 0); // NEW
    let weekly = h.api.PlanMath.computePlanWeekly(plan, []); assert.equal(sum(weekly.targetTotal), 2); assert.equal(sum(weekly.sales.target), 0); assert.equal(sum(weekly.csa.target), 0); // NEW
    assert.equal(sum(weekly.selfSufficiency.groceryValue), 4); assert.equal(h.api.PlanMath.computePlanCropTotals(plan, weekly)[0].plantsReq, 2); // NEW
    assert.equal(JSON.stringify({ demands: plan.demands, csa: plan.csa, channels: plan.demandChannels }), authored); // NEW
    const serialized = h.api.PlanSchema.serializeForPersistence(plan); assert.equal(serialized.csa.enabled, true); assert.equal(serialized.demandChannels[0].enabled, true); assert.equal(serialized.crops[0].packages[0].price, 2); // NEW
    record = A.setMode(record, true, 2026); weekly = h.api.PlanMath.computePlanWeekly(plan, []); assert.equal(sum(weekly.targetTotal), 9); // NEW
    record = A.setMode(record, false, 2027); assert.equal(sum(h.api.PlanMath.computePlanWeekly(plan, []).targetTotal), 9); // NEW
    plan.year = 2027; plan.demands[0].from = 'bad'; plan.csa.boxesPerWeek = 0; assert.deepEqual(plain(h.api.PlanSchema.validateDemand(plan)), []); assert.deepEqual(plain(h.api.PlanSchema.validateCsa(plan)), []); // NEW
}); // NEW

test('disabled commercial date and unit repair cannot alter retained rows during runtime recalculation', t => { // NEW
    const h = createYearPlannerHarness(); t.after(() => h.dom.window.close()); h.window.TrellisProjectLicense = { commercialEnabled: () => false }; // NEW
    const plan = h.api.PlanSchema.createEmptyPlan(2026); plan.crops.push(makePlanCrop()); // NEW
    plan.demands = [{ id: 'sale', cropId: 'crop_1', channelId: 'farm_store', qty: 1, unit: 'retired-unit', from: '2026-01-01', to: '2026-12-31' }]; // NEW
    plan.csa = { enabled: true, boxesPerWeek: 4, start: '2026-01-01', end: '2026-12-31', salePriceMode: 'auto', salePricePerBox: 99, components: [{ cropId: 'crop_1', unit: 'retired-unit', qty: 2, start: '2026-01-01', end: '2026-12-31' }] }; // NEW
    const before = JSON.stringify({ demands: plan.demands, csa: plan.csa }); // NEW
    h.api.PlanRuntimeService.recalculate(h.moduleCell, 2026, plan); // NEW
    assert.equal(JSON.stringify({ demands: plan.demands, csa: plan.csa }), before); // NEW
    assert.equal(h.api.PlanSchema.serializeForPersistence(plan).csa.components[0].unit, 'retired-unit'); // NEW
}); // NEW

test('automatic migration waits for restored authority and leaves unrelated edits unsaved', async t => { // NEW
    const f = fixture(t), garden = f.window.mxUtils.createXmlDocument().createElement('object'); garden.setAttribute('garden_module', '1'); f.graph.insertVertex(null, 'garden', garden, 0, 0, 100, 100); // NEW
    let restored, saves = 0; const file = { fileObject: {}, isEditable: () => true, save(_rename, success) { saves++; success(); } }; f.ui.getCurrentFile = () => file; // NEW
    f.window.Trellis = { users: { whenLoginRestored: () => new Promise(resolve => { restored = resolve; }) }, sharing: { whenOpenReady: async () => {} } }; // NEW
    f.A.install(f.ui); await new Promise(resolve => setTimeout(resolve, 0)); assert.equal(saves, 0); assert.equal(f.A.read(f.ui), null); // NEW
    restored(); await new Promise(resolve => setTimeout(resolve, 0)); assert.equal(saves, 1); assert.equal(f.A.read(f.ui).version, 2); // NEW
    const pending = fixture(t); pending.ui.getCurrentFile = () => ({ fileObject: {}, isEditable: () => true, isModified: () => true, save() { throw new Error('Must not save another draft'); } }); // NEW
    assert.equal(await pending.A.migrate(pending.ui), false); assert.equal(pending.A.read(pending.ui), null); assert.match(pending.ui.__trellisCommercialModeError, /Save existing changes/); // NEW
}); // NEW

test('Year Planner hides retained commercial sections and restores their controls on policy changes', async t => { // CHANGE
    const h = createYearPlannerHarness(); t.after(() => h.dom.window.close()); let commercial = false; // NEW
    h.window.TrellisProjectLicense = { commercialEnabled: () => commercial }; // NEW
    const plan = h.api.PlanSchema.createEmptyPlan(2026); plan.crops.push(makePlanCrop()); h.api.PlanRepository.savePlanForYear(h.moduleCell, 2026, plan); // NEW
    await h.openModal(2026); // NEW
    const salesTab = h.findButton('Sales Planning'); assert.ok(salesTab); salesTab.click(); // NEW
    const box = h.document.querySelector('[data-year-plan-strip="demand"]'), csa = h.document.querySelector('[data-year-plan-strip="csa"]'); assert.equal(box.hidden, true); assert.equal(csa.hidden, true); assert.equal(h.document.querySelector('[data-project-commercial-notice]'), null); // CHANGE
    const expand = [...box.querySelectorAll('button')].find(button => button.textContent.trim() === 'Expand'); expand?.click(); // NEW
    assert.ok([...box.querySelectorAll('input,select')].length); assert.ok([...box.querySelectorAll('input,select')].every(control => control.disabled)); // NEW
    commercial = true; h.window.dispatchEvent(new h.window.Event('trellisProjectCommercialModeChanged')); await h.settle(); // NEW
    assert.ok([...box.querySelectorAll('input,select')].some(control => !control.disabled)); assert.equal(box.hidden, false); assert.equal(csa.hidden, false); // CHANGE
}); // NEW
