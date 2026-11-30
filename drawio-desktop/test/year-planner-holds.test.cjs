/** Domain editor recovery must not run the planner's ordinary close-time draft persistence. */ // NEW
const test = require('node:test'); // NEW
const assert = require('node:assert/strict'); // NEW
const { createYearPlannerHarness, makePlanCrop } = require('./helpers/year-planner-harness.cjs'); // NEW
function fixture(t) { // NEW
    const h = createYearPlannerHarness(); t.after(() => h.dom.window.close()); const calls = []; let editor, active = true, denied = false; // NEW
    h.window.Trellis = { sharing: { getInfo: () => ({ managed: true }), registerEditor(config) { editor = config; return { active: () => active, touch: () => calls.push('touch'), acquire: async () => { calls.push('claim'); if (denied) { config.discard(); throw new Error('Another editor has the hold'); } return true; }, dispose(release) { active = false; calls.push(release ? 'release' : 'dispose'); } }; } } }; // NEW
    return { h, calls, editor: () => editor, deny() { denied = true; } }; // NEW
} // NEW
test('year planner registers one garden target, views without claiming, and requests access on a real edit', async t => { // NEW
    const f = fixture(t), { h } = f, plan = h.api.PlanSchema.createEmptyPlan(2026); plan.crops.push(makePlanCrop()); h.api.PlanRepository.savePlanForYear(h.moduleCell, 2026, plan); // NEW
    await h.openModal(2026); assert.equal(f.calls.length, 0); assert.deepEqual(Array.from(f.editor().targets), ['["fixture-page","module"]']); // NEW
    const field = h.document.querySelector('[data-year-plan-field="kgPerPlant"]'); assert.ok(field); h.setControlValue(field, 2); await h.settle(120); // NEW
    assert.ok(f.calls.includes('touch')); assert.equal(f.editor().capture().plan.crops[0].kgPerPlant, 2); // NEW
    const year = h.document.querySelector('[data-trellis-quickstart="plan-year"]'); h.setControlValue(year, 2027, 'change'); await h.settle(120); // NEW
    assert.equal(f.editor().capture().year, 2027); assert.deepEqual(Array.from(f.editor().targets), ['["fixture-page","module"]']); assert.equal(f.calls.includes('release'), false); // NEW
}); // NEW
test('frozen planner stays mounted but Save and Close cannot persist its old draft', async t => { // CHANGE
    const f = fixture(t), session = await f.h.openModal(2026); session.plan.selfSufficiency.adults = 5; const element = f.editor().element(); f.editor().freeze('Access changed'); // CHANGE
    assert.equal(element.isConnected, true); assert.equal(f.editor().capture().plan.selfSufficiency.adults, 5); assert.equal(await f.editor().save(), false); // CHANGE
    const close = [...element.querySelectorAll('button')].find(button => button.textContent === 'Close'); assert.ok(close); close.click(); await f.h.settle(); assert.equal(session.ui.modalEl, null); // CHANGE
    assert.equal(f.h.api.PlanRepository.loadDraftForYear(f.h.moduleCell, 2026), null); assert.equal(f.h.api.PlanRepository.loadPlanForYear(f.h.moduleCell, 2026), null); // CHANGE
}); // CHANGE
test('forced planner close preserves a capturable incomplete plan and suppresses draft autosave', async t => { // NEW
    const f = fixture(t), session = await f.h.openModal(2026); session.plan.selfSufficiency.adults = 3; // NEW
    assert.equal(f.editor().capture().plan.selfSufficiency.adults, 3); f.editor().discard(); await f.h.settle(); // NEW
    assert.equal(f.h.api.PlanRepository.loadDraftForYear(f.h.moduleCell, 2026), null); assert.equal(f.h.api.PlanRepository.loadPlanForYear(f.h.moduleCell, 2026), null); // NEW
    assert.equal(session.ui.modalEl, null); // NEW
}); // NEW
test('handoff saves incomplete plans through existing draft semantics; denied access cannot persist them', async t => { // NEW
    const f = fixture(t), session = await f.h.openModal(2026); session.plan.selfSufficiency.adults = 3; // NEW
    assert.equal(await f.editor().save(), true); assert.equal(f.h.api.PlanRepository.loadDraftForYear(f.h.moduleCell, 2026).plan.selfSufficiency.adults, 3); // NEW
    assert.equal(f.h.api.PlanRepository.loadPlanForYear(f.h.moduleCell, 2026), null); f.editor().discard(); // NEW
    const rejected = fixture(t), draft = await rejected.h.openModal(2026); draft.plan.selfSufficiency.adults = 4; rejected.deny(); // NEW
    assert.equal(await rejected.editor().save(), false); assert.equal(rejected.h.api.PlanRepository.loadDraftForYear(rejected.h.moduleCell, 2026), null); // NEW
}); // NEW

/** Use the production guard so prompts, discard snapshots and asynchronous claims remain observable. */ // CHANGE
async function integratedFixture(t, settings = {}) { // CHANGE
    const h = createYearPlannerHarness({ editingHolds: settings, plants: [ // CHANGE
        { plant_id: 1, plant_name: 'Tomato', annual: 1, yield_per_plant_kg: 1 }, // CHANGE
        { plant_id: 2, plant_name: 'Basil', annual: 1, yield_per_plant_kg: 1 }, // CHANGE
        { plant_id: 3, plant_name: 'Lettuce', annual: 1, yield_per_plant_kg: 1 }, // CHANGE
        { plant_id: 4, plant_name: 'Carrot', annual: 1, yield_per_plant_kg: 1 }, // CHANGE
    ] }); // CHANGE
    t.after(() => h.dom.window.close()); // CHANGE
    const plan = h.api.PlanSchema.createEmptyPlan(2026); // CHANGE
    plan.crops.push(makePlanCrop(), makePlanCrop({ id: 'crop_2', plantId: '2', plant: 'Basil' })); // CHANGE
    h.api.PlanRepository.savePlanForYear(h.moduleCell, 2026, plan); // CHANGE
    const session = await h.openModal(2026); await h.settle(20); // CHANGE
    return { h, session, ...h.editing, ...h.editing.editors[0] }; // CHANGE
} // CHANGE

/** Stage through the actual transfer controls, including the tree's filtered bulk actions. */ // CHANGE
function stageCrop(h, paneLabel, query, action) { // CHANGE
    const picker = h.document.querySelector('[data-year-plan-picker="add-crop"]'); // CHANGE
    h.setControlValue(picker.querySelector('.yp-picker-search'), query); // CHANGE
    const pane = [...picker.querySelectorAll('.yp-package-transfer-pane')].find(node => node.querySelector('.yp-package-transfer-pane-head').textContent.includes(paneLabel)); // CHANGE
    const button = [...pane.querySelectorAll('button')].find(node => node.textContent.trim() === action); // CHANGE
    assert.ok(button, `${paneLabel}: ${action}`); button.click(); // CHANGE
} // CHANGE

test('crop transfers stay within one dirty draft and select added or surviving crops', async t => { // CHANGE
    for (const managed of [false, true]) await t.test(managed ? 'managed' : 'local', async t => { // CHANGE
        const { h, session, handle, manager } = await integratedFixture(t, { managed }); // CHANGE
        h.setControlValue(h.document.querySelector('[data-year-plan-field="kgPerPlant"]'), 2); await h.settle(110); // CHANGE
        for (const scenario of ['add', 'mixed', 'remove-selected', 'remove-all']) { // CHANGE
            h.findButton('Add/Remove crops').click(); // CHANGE
            if (scenario === 'add') stageCrop(h, 'Available', 'Lettuce', 'Add all visible'); // CHANGE
            if (scenario === 'mixed') { stageCrop(h, 'Included', 'Lettuce', 'Remove all visible'); stageCrop(h, 'Available', 'Carrot', 'Add all visible'); } // CHANGE
            if (scenario === 'remove-selected') stageCrop(h, 'Included', 'Carrot', 'Remove all visible'); // CHANGE
            if (scenario === 'remove-all') stageCrop(h, 'Included', '', 'Remove all visible'); // CHANGE
            h.findButton('Apply changes').click(); // CHANGE
            assert.equal(h.document.querySelector('[data-trellis-edit-decision]'), null, scenario); // CHANGE
            assert.equal(h.document.querySelector('[data-year-plan-picker="add-crop"]'), null); // CHANGE
            const selected = h.document.querySelector('[data-quickstart-surface="plan"]').dataset.quickstartCrop; // CHANGE
            if (scenario === 'add' || scenario === 'mixed') assert.equal(session.plan.crops.find(crop => crop.id === selected)?.plant, scenario === 'add' ? 'Lettuce' : 'Carrot'); // CHANGE
            else if (scenario === 'remove-selected') assert.ok(session.plan.crops.some(crop => crop.id === selected)); // CHANGE
            else { assert.equal(selected, ''); assert.equal(session.plan.crops.length, 0); assert.match(h.document.body.textContent, /Add or select a crop/); } // CHANGE
            assert.equal(handle.dirty(), true); await h.settle(20); // CHANGE
            assert.equal(manager.activeTargets().length, 1); // CHANGE
        } // CHANGE
    }); // CHANGE
}); // CHANGE

test('crop, tab, filter and diagnostic navigation preserve edits and the original discard baseline', async t => { // CHANGE
    const { h, session, handle, manager, config, calls } = await integratedFixture(t); // CHANGE
    for (const id of ['self-sufficiency', 'sales-planning', 'plan-check', 'crop-plan']) h.document.querySelector(`[data-year-plan-tab="${id}"]`).click(); // CHANGE
    assert.equal(handle.dirty(), false); assert.equal(calls.filter(call => call.kind === 'claim').length, 0); // CHANGE: clean tab navigation never acquires a collaborative editing hold.
    h.setControlValue(h.document.querySelector('[data-year-plan-field="kgPerPlant"]'), 2); await h.settle(110); // CHANGE
    const claimsBeforeNavigation = calls.filter(call => call.kind === 'claim').length; // CHANGE
    for (const id of ['sales-planning', 'plan-check', 'self-sufficiency', 'crop-plan']) h.document.querySelector(`[data-year-plan-tab="${id}"]`).click(); // CHANGE
    assert.equal(calls.filter(call => call.kind === 'claim').length, claimsBeforeNavigation); // CHANGE: unsaved edits stay in the same editing generation while switching sections.
    h.findButton('Packages').click(); // CHANGE
    h.document.querySelector('.yp-crop-card[data-crop-id="crop_2"]').click(); // CHANGE
    const filter = [...h.document.querySelectorAll('select')].find(node => [...node.options].some(option => option.textContent === '-- All crops --')); // CHANGE
    h.setControlValue(filter, 'crop_1', 'change'); // CHANGE
    h.findButton('Packages').click(); // CHANGE
    h.setControlValue(h.document.querySelector('[data-year-plan-field="baseQty"]'), 0); await h.settle(110); // CHANGE
    h.findButton('Basics').click(); // CHANGE
    const diagnostic = [...h.document.querySelectorAll('.yp-diagnostics-item')].find(node => /Enter package quantity greater than 0/.test(node.textContent)); // CHANGE
    h.document.querySelector('[data-year-plan-tab="plan-check"]').click(); // CHANGE: the repair link crosses from review into the hidden crop editor.
    assert.ok(diagnostic); diagnostic.click(); // CHANGE
    assert.equal(h.document.activeElement.dataset.yearPlanField, 'baseQty'); // CHANGE
    assert.equal(h.document.activeElement.closest('[data-year-plan-panel]').hidden, false); // CHANGE
    assert.equal(h.document.querySelector('[data-trellis-edit-decision]'), null); // CHANGE
    assert.equal(session.plan.crops[0].kgPerPlant, 2); assert.equal(session.plan.crops[0].packages[0].baseQty, 0); assert.equal(handle.dirty(), true); // CHANGE
    assert.equal(calls.filter(call => call.kind === 'release').length, 0); // CHANGE
    let moved = false; const transition = manager.transition(() => { moved = true; }); // CHANGE
    assert.ok(h.document.querySelector('[data-trellis-edit-decision]')); h.findButton('Stay here').click(); // CHANGE
    assert.equal(await transition, false); assert.equal(moved, false); assert.equal(session.plan.crops[0].packages[0].baseQty, 0); // CHANGE
    const discard = manager.transition(() => { moved = true; }); h.findButton('Discard changes').click(); await discard; // CHANGE
    assert.equal(moved, true); assert.equal(session.plan.crops[0].kgPerPlant, 1); assert.equal(session.plan.crops[0].packages[0].baseQty, 1); assert.equal(handle.dirty(), false); // CHANGE
    assert.equal(config.capture().year, 2026); // CHANGE
}); // CHANGE

test('managed Save completes without a stale access notification and coalesces rapid submissions', async t => { // CHANGE
    let deliver; const pending = new Promise(resolve => { deliver = resolve; }); // CHANGE
    const { h, handle, calls, statuses } = await integratedFixture(t, { claim: () => pending }); // CHANGE
    h.setControlValue(h.document.querySelector('[data-year-plan-field="kgPerPlant"]'), 2); // CHANGE
    h.findButton('Save').click(); h.findButton('Save').click(); await h.settle(); // CHANGE
    assert.equal(h.api.PlanRepository.loadPlanForYear(h.moduleCell, 2026).crops[0].kgPerPlant, 1); // CHANGE
    deliver({ ok: true }); await h.settle(130); // CHANGE
    assert.equal(h.api.PlanRepository.loadPlanForYear(h.moduleCell, 2026).crops[0].kgPerPlant, 2); // CHANGE
    assert.equal(handle.dirty(), false); assert.deepEqual(statuses, []); // CHANGE
    assert.equal(calls.filter(call => call.kind === 'claim').length, 1); assert.equal(calls.filter(call => call.kind === 'release').length, 1); // CHANGE
    h.setControlValue(h.document.querySelector('[data-year-plan-field="kgPerPlant"]'), 3); await h.settle(110); // CHANGE
    h.findButton('Save & Close').click(); await h.settle(30); // CHANGE
    assert.equal(h.api.PlanRepository.loadPlanForYear(h.moduleCell, 2026).crops[0].kgPerPlant, 3); // CHANGE
    assert.equal(h.document.querySelector('[data-quickstart-surface="plan"]'), null); assert.deepEqual(statuses, []); // CHANGE
}); // CHANGE

test('invalid saves keep validation and draft behavior while failed navigation commits retain edits', async t => { // CHANGE
    const { h, session, handle, manager, statuses } = await integratedFixture(t); // CHANGE
    h.findButton('Packages').click(); // CHANGE
    h.setControlValue(h.document.querySelector('[data-year-plan-field="baseQty"]'), 0); await h.settle(110); // CHANGE
    h.document.querySelector('[data-trellis-quickstart="plan-save"]').click(); await h.settle(30); // CHANGE
    assert.equal(h.api.PlanRepository.loadPlanForYear(h.moduleCell, 2026).crops[0].kgPerPlant, 1); // CHANGE
    assert.equal(h.api.PlanRepository.loadDraftForYear(h.moduleCell, 2026).plan.crops[0].packages[0].baseQty, 0); // CHANGE
    assert.match(h.document.body.textContent, /package quantity greater than 0/); assert.deepEqual(statuses, []); // CHANGE
    h.setControlValue(h.document.querySelector('[data-year-plan-field="unit"]'), 'invalid draft', 'input'); await h.settle(110); // CHANGE
    const transition = manager.transition(() => assert.fail('Invalid Commit must not leave the planner')); // CHANGE
    h.findButton('Commit changes').click(); assert.equal(await transition, false); // CHANGE
    assert.equal(session.plan.crops[0].packages[0].baseQty, 0); assert.equal(handle.dirty(), true); assert.deepEqual(statuses, []); // CHANGE
}); // CHANGE

test('denied claims and frozen planners cannot save retained edits', async t => { // CHANGE
    for (const denied of [true, false]) await t.test(denied ? 'denied' : 'frozen', async t => { // CHANGE
        const { h, session, handle, statuses } = await integratedFixture(t, { claim: () => denied ? { ok: false, reason: 'Another editor has the hold' } : { ok: true } }); // CHANGE
        h.setControlValue(h.document.querySelector('[data-year-plan-field="kgPerPlant"]'), 2); await h.settle(110); // CHANGE
        if (!denied) await handle.freeze('Editing access ended'); // CHANGE
        h.findButton('Save').click(); await h.settle(20); // CHANGE
        assert.equal(session.holdLost, true); assert.equal(handle.frozen(), true); // CHANGE
        assert.equal(h.api.PlanRepository.loadPlanForYear(h.moduleCell, 2026).crops[0].kgPerPlant, 1); // CHANGE
        assert.equal(h.api.PlanRepository.loadDraftForYear(h.moduleCell, 2026), null); // CHANGE
        if (denied) assert.ok(statuses.some(message => /Another editor/.test(message))); // CHANGE
    }); // CHANGE
}); // CHANGE

test('managed close and year switching preserve unfinished drafts without navigation prompts', async t => { // CHANGE
    const { h, session } = await integratedFixture(t); // CHANGE
    h.setControlValue(h.document.querySelector('[data-year-plan-field="kgPerPlant"]'), 2); await h.settle(110); // CHANGE
    h.findButton('Packages').click(); // CHANGE
    h.setControlValue(h.document.querySelector('[data-trellis-quickstart="plan-year"]'), 2027, 'change'); await h.settle(30); // CHANGE
    assert.equal(h.api.PlanRepository.loadDraftForYear(h.moduleCell, 2026).plan.crops[0].kgPerPlant, 2); // CHANGE
    h.setControlValue(h.document.querySelector('[data-trellis-quickstart="plan-year"]'), 2026, 'change'); await h.settle(30); // CHANGE
    assert.equal(session.plan.crops[0].kgPerPlant, 2); // CHANGE
    h.setControlValue(h.document.querySelector('[data-year-plan-field="kgPerPlant"]'), 3); await h.settle(110); // CHANGE
    h.findButton('Close').click(); await h.settle(30); // CHANGE
    assert.equal(h.document.querySelector('[data-trellis-edit-decision]'), null); // CHANGE
    assert.equal(h.api.PlanRepository.loadPlanForYear(h.moduleCell, 2026).crops[0].kgPerPlant, 1); // CHANGE
    assert.equal(h.api.PlanRepository.loadDraftForYear(h.moduleCell, 2026).plan.crops[0].kgPerPlant, 3); // CHANGE
}); // CHANGE

test('direct removal selects the surviving crop and deletes its linked rows before the final crop is removed', async t => { // CHANGE
    const { h, session, handle } = await integratedFixture(t); // CHANGE
    const linked = { cropId: 'crop_1', qty: 1, unit: 'kg', from: '2026-06-01', to: '2026-06-07', frequency: 'week', everyN: 1 }; // CHANGE
    session.plan.demands.push({ ...linked, id: 'demand_1', channelId: 'farm_store', priority: 'target' }); // CHANGE
    session.plan.selfSufficiency.lines.push({ ...linked, id: 'self_1' }); // CHANGE
    session.plan.csa.components.push({ cropId: 'crop_1', qty: 1, unit: 'kg', everyNWeeks: 1, start: '', end: '' }); // CHANGE
    h.findButton('Remove crop').click(); // CHANGE
    assert.equal(h.document.querySelector('[data-quickstart-surface="plan"]').dataset.quickstartCrop, 'crop_2'); // CHANGE
    assert.equal(session.plan.demands.length, 0); assert.equal(session.plan.selfSufficiency.lines.length, 0); assert.equal(session.plan.csa.components.length, 0); // CHANGE
    h.findButton('Remove crop').click(); // CHANGE
    assert.equal(session.plan.crops.length, 0); assert.equal(handle.dirty(), true); // CHANGE
    assert.equal(h.document.querySelector('[data-trellis-edit-decision]'), null); // CHANGE
}); // CHANGE

/** The public entrypoint must hydrate authority before modal readers and persistence run. */ // CHANGE
function ownerFixture(t, canEdit = true) { // CHANGE
    const h = createYearPlannerHarness(); t.after(() => h.dom.window.close()); // CHANGE
    const plan = h.api.PlanSchema.createEmptyPlan(2026); plan.crops.push(makePlanCrop()); // CHANGE
    const snapshot = { canEdit, plans: { 2026: plan }, drafts: {} }, writes = []; let opened = 0, stale = false; // CHANGE
    const workspace = { snapshot, gardens: () => [h.moduleCell], cellKey: cell => cell.id, assertCurrent() { if (stale) throw new Error('The account changed.'); }, // CHANGE
        readAttribute(_cell, name) { return JSON.stringify(name === h.api.Env.ATTRS.PLAN_YEARS_ATTR ? snapshot.plans : snapshot.drafts); }, // CHANGE
        async save(command) { workspace.assertCurrent(); if (!snapshot.canEdit) throw new Error('Read only'); writes.push(command); if (command.kind === 'plan.publish') snapshot.plans[command.year] = command.plan; if (command.kind === 'plan.draft') snapshot.drafts[command.year] = { plan: command.plan, updatedAt: new Date().toISOString() }; return snapshot; } }; // CHANGE
    h.window.TrellisOwnerWorkspace = { async open() { opened++; workspace.assertCurrent(); h.graph.__trellisOwnerWorkspace = workspace; return workspace; } }; // CHANGE
    return { h, snapshot, workspace, writes, opens: () => opened, stale() { stale = true; } }; // CHANGE
} // CHANGE
test('public annual-plan opening uses owner authority independently of canvas read-only status', async t => { // CHANGE
    const f = ownerFixture(t); f.h.graph.isEnabled = () => false; // CHANGE
    const session = await f.h.api.openPlanModal(f.h.moduleCell, 2026); await f.h.settle(); assert.equal(f.opens(), 1); assert.equal(f.h.findButton('Save').disabled, false); // CHANGE
    session.plan.selfSufficiency.adults = 3; f.h.findButton('Save').click(); await f.h.settle(40); assert.ok(f.writes.some(command => command.kind === 'plan.publish')); assert.equal(f.snapshot.plans[2026].selfSufficiency.adults, 3); // CHANGE
}); // CHANGE
test('denied workspace permits inspection but blocks editing, save, reset, and direct persistence', async t => { // CHANGE
    const f = ownerFixture(t, false); await f.h.api.openPlanModal(f.h.moduleCell, 2026); await f.h.settle(); // CHANGE
    assert.equal(f.h.findButton('Save').disabled, true); assert.equal(f.h.findButton('Export').disabled, false); assert.equal(f.h.findButton('Close').disabled, false); // CHANGE
    assert.equal(f.h.document.querySelector('[data-year-plan-field="kgPerPlant"]').disabled, true); assert.equal(f.h.document.querySelector('[data-year-plan-tab="crop-plan"]').disabled, false); // CHANGE
    assert.match(f.h.document.querySelector('[data-year-plan-access]').textContent, /Read only/); // CHANGE
    assert.throws(() => f.h.api.PlanRepository.savePlanForYear(f.h.moduleCell, 2026, f.snapshot.plans[2026]), /read only/); assert.throws(() => f.h.api.PlanRepository.deletePlanForYear(f.h.moduleCell, 2026), /read only/); assert.equal(f.writes.length, 0); // CHANGE
}); // CHANGE
test('access loss retains dirty owner draft and closing requires explicit discard without autosave', async t => { // CHANGE
    const f = ownerFixture(t), session = await f.h.api.openPlanModal(f.h.moduleCell, 2026); await f.h.settle(); session.plan.selfSufficiency.adults = 7; // CHANGE
    f.snapshot.canEdit = false; f.h.window.dispatchEvent(new f.h.window.Event('trellisUsersSessionChanged')); await f.h.settle(); // CHANGE
    assert.equal(session.plan.selfSufficiency.adults, 7); assert.equal(f.h.findButton('Save').disabled, true); assert.equal(f.h.findButton('Export').disabled, false); // CHANGE
    f.h.findButton('Close').click(); await f.h.settle(); assert.ok(session.ui.modalEl); assert.equal(f.h.findButton('Save and Close').disabled, true); assert.equal(f.writes.length, 0); // CHANGE
    f.h.findButton('Discard').click(); await f.h.settle(); assert.equal(session.ui.modalEl, null); assert.equal(f.writes.length, 0); // CHANGE
}); // CHANGE
test('public opening rejects denied hydration and late account changes without exposing a modal', async t => { // CHANGE
    const denied = ownerFixture(t); denied.stale(); await assert.rejects(denied.h.api.openPlanModal(denied.h.moduleCell, 2026), /account changed/); assert.equal(denied.h.document.querySelector('.yp-header-main'), null); // CHANGE
    const f = ownerFixture(t); let actor = 'alice', release; f.h.graph.__trellisUsers = { getCurrentUser: () => ({ id: actor }) }; // CHANGE
    f.h.window.TrellisOwnerWorkspace.open = () => new Promise(resolve => { release = resolve; }); const opening = f.h.api.openPlanModal(f.h.moduleCell, 2026); actor = 'bob'; release(); // CHANGE
    await assert.rejects(opening, /account changed/); assert.equal(f.h.document.querySelector('.yp-header-main'), null); // CHANGE
}); // CHANGE

test('accepted ownership loss freezes a managed plan even while its captured snapshot is editable', async t => { // CHANGE
    const f = ownerFixture(t); let owner = true; f.workspace.managed = true; // CHANGE
    f.h.graph.__trellisUsers = { getCurrentUser: () => ({ id: 'owner' }), getManagementSummary: () => ({ complete: true, ownedGardens: owner ? [{ key: f.h.moduleCell.id }] : [] }) }; // CHANGE
    const session = await f.h.api.openPlanModal(f.h.moduleCell, 2026); await f.h.settle(); session.plan.selfSufficiency.adults = 8; owner = false; // CHANGE
    f.h.window.dispatchEvent(new f.h.window.Event('trellisUsersStoreChanged')); await f.h.settle(); assert.equal(f.snapshot.canEdit, true); assert.equal(f.h.findButton('Save').disabled, true); assert.equal(session.plan.selfSufficiency.adults, 8); // CHANGE
    assert.throws(() => f.h.api.PlanRepository.savePlanForYear(f.h.moduleCell, 2026, session.plan), /authority changed/); assert.equal(f.writes.length, 0); // CHANGE
}); // CHANGE

test('replacement targets freeze the same-account private draft instead of silently discarding it', async t => { // CHANGE
    const f = ownerFixture(t), session = await f.h.api.openPlanModal(f.h.moduleCell, 2026); await f.h.settle(); session.plan.selfSufficiency.adults = 9; // CHANGE
    f.h.graph.__trellisOwnerWorkspace = { ...f.workspace }; f.h.window.dispatchEvent(new f.h.window.Event('trellisUsersStoreChanged')); await f.h.settle(); // CHANGE
    assert.ok(session.ui.modalEl); assert.equal(session.plan.selfSufficiency.adults, 9); assert.equal(f.h.findButton('Save').disabled, true); assert.equal(f.h.findButton('Export').disabled, false); // CHANGE
    const year = f.h.document.querySelector('[data-trellis-quickstart="plan-year"]'); f.h.setControlValue(year, 2027, 'change'); await f.h.settle(); assert.equal(year.value, '2026'); // CHANGE
    f.h.findButton('Close').click(); assert.ok(session.ui.modalEl); f.h.findButton('Discard').click(); await f.h.settle(); assert.equal(session.ui.modalEl, null); assert.equal(f.writes.length, 0); // CHANGE
}); // CHANGE
