/** Production recipe UI and anchor policy regressions for reversible method switching. */ // CHANGE
const assert = require('node:assert/strict'); // CHANGE
const test = require('node:test'); // CHANGE
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'); // CHANGE
const { loadSchedulerHooks } = require('./helpers/garden-scheduler-harness.cjs'); // CHANGE
const field = 'direct_sow.field', plug = 'direct_sow.plug', pre = 'direct_sow.pre_germinated'; // CHANGE
const copy = value => JSON.parse(JSON.stringify(value)); // CHANGE
const template = (anchor = 'SOW', title = 'Prepare bed') => ({ version: 2, rules: [{ id: 'prep', title, startAnchorStage: anchor, endMode: 'fixed_days', durationDays: 1 }] }); // CHANGE

async function until(predicate) { // CHANGE
    const deadline = Date.now() + 10000; // CHANGE
    while (!predicate() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5)); // CHANGE
    assert.ok(predicate(), 'recipe operation should settle'); // CHANGE
} // CHANGE

/** Mock persistence and choices while running the real manager, rule form and compatibility API. */ // CHANGE
function fixture(t, { recipe, defaults } = {}) { // CHANGE
    const garden = { id: 'garden', getAttribute: () => 'fixture-native-reference' }, model = { getRoot: () => garden, getCell: () => garden, addListener() {}, removeListener() {} }; // CHANGE
    const graph = { getModel: () => model, __trellisReferences: {} }; // CHANGE
    const methods = [{ value: field, label: 'Field' }, { value: plug, label: 'Plug' }, { value: pre, label: 'Pre-germinated' }]; // CHANGE
    const hooks = loadSchedulerHooks({ graph, dbBridge: { resolvePath: async () => ({ dbPath: 'methods' }), open: async () => ({ dbId: 'methods' }), close: async () => ({}), query: async (_id, sql, params) => ({ rows: /FROM Plants\b/.test(sql) ? [{ plant_id: 1, plant_name: 'Bean' }] : /FROM PlantAllowedMethodCategories\b/.test(sql) ? [{ method_category_id: 'direct_sow' }] : /FROM PlantingMethods\b/.test(sql) ? methods.filter(method => !/WHERE LOWER\(TRIM\(method_id\)\)/.test(sql) || method.value === params[0]).map(method => ({ method_id: method.value, method_name: method.label, method_category_id: 'direct_sow' })) : [] }) } }); // CHANGE
    const window = hooks.__testWindow, document = window.document, saved = [], defaultLoads = []; // CHANGE
    t.after(() => document.defaultView.close()); // CHANGE
    let onClose, closed; // CHANGE
    const ui = { editor: { graph }, showDialog(panel, _w, _h, _m, _c, close) { document.body.appendChild(panel); onClose = close; this.dialog = { close }; }, hideDialog() { document.querySelector('.trellis-task-recipes')?.remove(); onClose(); } }; // CHANGE
    let recipes = recipe ? [copy(recipe)] : []; // CHANGE
    const api = { ...window.USL.scheduler.recipeLibrary, access: () => ({ create: true, replace: true }), sources: () => [{ garden, name: 'Garden' }], read: () => copy(recipes), // CHANGE
        options: async () => ({ plants: [{ value: '1', label: 'Bean' }, { value: '2', label: 'Carrot' }], methods, growthStages: [{ value: 'mature', label: 'Mature' }], varieties: [] }), // CHANGE
        defaults: async (_garden, plantId, methodId) => { defaultLoads.push(methodId); return defaults ? defaults(methodId) : template(methodId === plug ? 'TRANSPLANT' : 'SOW', 'Default ' + methodId); }, // CHANGE
        listDefaultAssignments: () => [], resolveDefault: () => ({ assignment: null }), // CHANGE
        save: async (_garden, draft) => { const value = { ...copy(draft), id: draft.id || 'saved' }; saved.push(value); recipes = [value]; return value; } }; // CHANGE
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Task_Recipes.js'), 'utf8'), { window, document }); // CHANGE
    const button = text => Array.from(document.querySelectorAll('button')).find(button => button.textContent === text); // CHANGE
    const change = (input, value, event = 'change') => { if (input.type === 'checkbox') input.checked = value; else input.value = value; input.dispatchEvent(new document.defaultView.Event(event, { bubbles: true })); }; // CHANGE
    const method = id => Array.from(document.querySelectorAll('[aria-label^="Planting methods:"]')).find(input => input.value === id); // CHANGE
    const ready = () => !!document.querySelector('[aria-label="Recipe name"]') && !document.querySelector('fieldset')?.disabled; // CHANGE
    return { api, hooks, window, document, garden, ui, saved, defaultLoads, button, change, method, ready, // CHANGE
        async open() { closed = window.TrellisTaskRecipes.open({ ui, garden, api, options: recipe ? { recipeId: recipe.id } : {} }); if (!recipe) { button('+ New recipe').click(); await until(ready); change(document.querySelector('[aria-label="Crop"]'), '1'); } await until(ready); }, // CHANGE
        async choose(id, checked = true) { change(method(id), checked); await until(ready); }, // CHANGE
        tasks: () => Array.from(document.querySelectorAll('.tr-schedule .tr-rule strong'), node => node.textContent), // CHANGE
        async editTitle(title) { button('Edit').click(); await until(() => !!document.querySelector('.usl-scheduler-row input[type="text"]')); const input = Array.from(document.querySelectorAll('.usl-scheduler-row')).find(row => row.textContent.startsWith('Title')).querySelector('input'); change(input, title, 'input'); button('Update task').click(); await until(() => ready() && !button('Update task')); }, // CHANGE
        forceClose() { document.querySelector('.trellis-task-recipes')?.remove(); onClose(); return closed; } }; // CHANGE
} // CHANGE

test('shared compatibility reports start, end and repeat cutoff anchors with contextual save errors', async t => { // CHANGE
    const f = fixture(t); // CHANGE
    const rules = [{ ...template().rules[0], endMode: 'anchor_range', endAnchorStage: 'GERM' }, { ...template('HARVEST_START', 'Feed').rules[0], id: 'feed', repeatMode: 'interval', repeatUntilAnchorStage: 'GERM', repeatUntilMode: 'x_times' }]; // CHANGE
    const reports = await f.api.compatibility(f.garden, { version: 2, rules }, [field, plug]); // CHANGE
    assert.equal(reports[0].compatible, true); assert.equal(reports[1].compatible, false); // CHANGE
    assert.deepEqual(Array.from(reports[1].issues, issue => issue.anchorField), ['startAnchorStage', 'endAnchorStage', 'repeatUntilAnchorStage']); // CHANGE
    assert.match(reports[1].issues[0].message, /Prepare bed.*Sow.*Plug/); // CHANGE
    const ignored = await f.api.compatibility(f.garden, { version: 2, rules: [{ ...template('HARVEST_START').rules[0], endAnchorStage: 'SOW', repeatUntilAnchorStage: 'GERM' }] }, [plug]); // CHANGE
    assert.equal(ignored[0].compatible, true); // CHANGE
    await assert.rejects(f.hooks.schedulerApi.recipeLibrary.validate(f.garden, { name: 'Mixed', plantId: 1, methodIds: [field, plug], growthStageKeys: ['mature'], template: { version: 2, rules } }), /Prepare bed.*Sow.*Plug/); // CHANGE
}); // CHANGE

test('changing recipe selection retires the previous deletion confirmation', async t => { // NEW
    const recipe = { id: 'a', name: 'Recipe A', plantId: 1, plantName: 'Bean', methodIds: [field], growthStageKeys: ['mature'], growthStageLabels: ['Mature'], template: template() }, f = fixture(t, { recipe }), recipes = [recipe, { ...copy(recipe), id: 'b', name: 'Recipe B' }], removed = []; // NEW
    f.api.read = () => copy(recipes); f.api.remove = async (_garden, id, baseline) => { assert.equal(baseline, JSON.stringify(recipes.find(row => row.id === id))); removed.push(id); }; // NEW
    await f.open(); f.button('Delete').click(); await until(() => !!f.button('Delete recipe')); // NEW
    const confirmA = f.button('Delete recipe'), rowB = [...f.document.querySelectorAll('.tr-recipe')].find(node => node.textContent.includes('Recipe B')); rowB.click(); await until(() => f.ready() && f.document.querySelector('[aria-label="Recipe name"]').value === 'Recipe B'); // NEW
    assert.equal(confirmA.isConnected, false, 'navigation retires the prompt for A'); confirmA.click(); await new Promise(resolve => setTimeout(resolve, 0)); // NEW
    assert.deepEqual(removed, [], 'even a queued retired confirmation cannot delete B'); // NEW
    f.button('Delete').click(); await until(() => !!f.button('Delete recipe')); const confirmB = f.button('Delete recipe'); f.button('import recipes').click(); // NEW
    await until(() => !f.document.querySelector('[aria-label="Recipe name"]')); // NEW
    assert.equal(confirmB.isConnected, false, 'leaving the editor also dismisses its deletion prompt'); confirmB.click(); assert.deepEqual(removed, []); f.forceClose(); // NEW
}); // NEW

test('manager disables conflicting additions and restores customized drafts across incompatible switches', async t => { // CHANGE
    const f = fixture(t); await f.open(); await f.choose(field); // CHANGE
    assert.equal(f.method(plug).disabled, true); assert.equal(f.method(pre).disabled, false); // CHANGE
    assert.match(f.document.getElementById(f.method(plug).getAttribute('aria-describedby')).textContent, /Unavailable:.*Sow/); // CHANGE
    await f.editTitle('My field schedule'); await f.choose(field, false); // CHANGE
    assert.deepEqual(f.tasks(), []); assert.equal(f.button('+ Add task').disabled, true); assert.ok([field, plug, pre].every(id => !f.method(id).disabled)); // CHANGE
    await f.choose(plug); assert.match(f.tasks()[0], /Default.*plug/); // CHANGE
    await f.editTitle('My plug schedule'); await f.choose(plug, false); await f.choose(field); // CHANGE
    assert.deepEqual(f.tasks(), ['My field schedule']); assert.equal(f.method(plug).checked, false); // CHANGE
    await f.choose(field, false); await f.choose(plug); assert.deepEqual(f.tasks(), ['My plug schedule']); // CHANGE
    assert.deepEqual(f.defaultLoads, [field, plug]); // CHANGE
    f.change(f.document.querySelector('[aria-label="Recipe name"]'), 'Saved plug', 'input'); f.button('Save recipe').click(); // CHANGE
    await until(() => f.saved.length === 1 && f.ready()); assert.deepEqual(f.saved[0].methodIds, [plug]); assert.equal(f.saved[0].template.rules[0].title, 'My plug schedule'); // CHANGE
    assert.ok(!Object.hasOwn(f.saved[0], 'methodDrafts')); // CHANGE
}); // CHANGE

test('compatible new methods reuse tasks, additions share the displayed schedule, and empty drafts stay empty', async t => { // CHANGE
    const f = fixture(t); await f.open(); await f.choose(field); await f.editTitle('Shared field work'); // CHANGE
    await f.choose(field, false); await f.choose(pre); assert.deepEqual(f.tasks(), ['Shared field work']); // CHANGE
    await f.editTitle('Current shared schedule'); await f.choose(field); assert.deepEqual(f.tasks(), ['Current shared schedule']); // CHANGE
    await f.choose(pre, false); await f.choose(field, false); await f.choose(pre); assert.deepEqual(f.tasks(), ['Current shared schedule']); // CHANGE
    f.button('Remove').click(); await until(() => f.ready() && !f.tasks().length); // CHANGE
    await f.choose(pre, false); await f.choose(pre); assert.deepEqual(f.tasks(), []); assert.deepEqual(f.defaultLoads, [field]); // CHANGE
}); // CHANGE

test('dirty task forms block method changes; new plug tasks use supported anchors', async t => { // CHANGE
    const f = fixture(t); await f.open(); await f.choose(plug); f.button('+ Add task').click(); // CHANGE
    await until(() => !!f.button('Update task')); // CHANGE
    const selects = Array.from(f.document.querySelectorAll('.usl-scheduler-row')).find(row => row.textContent.startsWith('Start')).querySelectorAll('select'); // CHANGE
    assert.ok(Array.from(selects).some(select => select.value === 'TRANSPLANT')); // CHANGE
    const title = Array.from(f.document.querySelectorAll('.usl-scheduler-row')).find(row => row.textContent.startsWith('Title')).querySelector('input'); f.change(title, 'Unapplied work', 'input'); // CHANGE
    f.change(f.method(plug), false); assert.equal(f.method(plug).checked, true); assert.match(f.document.querySelector('.tr-feedback').textContent, /Update or cancel/); assert.equal(title.value, 'Unapplied work'); // CHANGE
}); // CHANGE

test('the shared rule editor offers only anchors common to all selected methods', async t => { // CHANGE
    const f = fixture(t), container = f.document.createElement('div'); f.document.body.appendChild(container); // CHANGE
    await f.api.editRule(f.garden, container, null, { methodIds: [field, 'transplant.indoor'], isCurrent: () => true, onSave() {}, onCancel() {}, onError(error) { throw new Error(error); } }); // CHANGE
    const start = Array.from(container.querySelectorAll('.usl-scheduler-row')).find(row => row.textContent.startsWith('Start')); // CHANGE
    const anchors = Array.from(start.querySelectorAll('select')).find(select => Array.from(select.options).some(option => option.value === 'SOW')); // CHANGE
    assert.deepEqual(Array.from(anchors.options, option => option.value), ['SOW', 'HARVEST_START', 'HARVEST_END']); // CHANGE
}); // CHANGE

test('failed and obsolete default loads preserve schedules and cannot replace a later editing session', async t => { // CHANGE
    let rejectLoad; const f = fixture(t, { defaults: () => new Promise((_resolve, reject) => { rejectLoad = reject; }) }); await f.open(); // CHANGE
    f.change(f.method(field), true); await until(() => !!rejectLoad); assert.equal(f.button('Save recipe').disabled, true); assert.equal(f.document.querySelector('fieldset').disabled, true); // CHANGE
    rejectLoad(new Error('Defaults unavailable')); await until(f.ready); assert.equal(f.method(field).checked, false); assert.deepEqual(f.tasks(), []); assert.match(f.document.querySelector('.tr-feedback').textContent, /Defaults unavailable/); // CHANGE
    let resolveLoad; f.api.defaults = () => new Promise(resolve => { resolveLoad = resolve; }); f.change(f.method(plug), true); await until(() => !!resolveLoad); // CHANGE
    await f.forceClose(); resolveLoad(template('TRANSPLANT', 'Late task')); await new Promise(resolve => setImmediate(resolve)); assert.equal(f.document.querySelector('.trellis-task-recipes'), null); // CHANGE
}); // CHANGE

test('legacy checked conflicts remain removable and harvest-only schedules permit both workflows', async t => { // CHANGE
    const recipe = { id: 'legacy', name: 'Mixed', plantId: 1, plantName: 'Bean', methodIds: [field, plug], growthStageKeys: ['mature'], growthStageLabels: ['Mature'], template: template() }; // CHANGE
    const f = fixture(t, { recipe }); await f.open(); assert.equal(f.method(plug).disabled, false); assert.match(f.method(plug).parentElement.textContent, /Conflict:/); assert.equal(f.button('Save recipe').disabled, true); assert.match(f.button('Save recipe').title, /incompatible recipe methods/); // CHANGE: P2 tooltip explains compatibility blocking a save.
    await f.choose(plug, false); assert.equal(f.method(plug).disabled, true); assert.equal(f.button('Save recipe').disabled, false); assert.match(f.button('Save recipe').title, /Save this recipe/); assert.doesNotMatch(f.button('Save recipe').title, /incompatible/); // CHANGE: P2 tooltip clears the old prerequisite after the conflict is removed.
    const harvest = await f.api.compatibility(f.garden, template('HARVEST_START', 'Harvest'), [field, plug]); assert.ok(harvest.every(report => report.compatible)); // CHANGE
}); // CHANGE

test('harvest-only methods share the active schedule and inactive custom drafts participate in discard', async t => { // CHANGE
    const recipe = { id: 'harvest', name: 'Harvest care', plantId: 1, plantName: 'Bean', methodIds: [plug], growthStageKeys: ['mature'], growthStageLabels: ['Mature'], template: template('HARVEST_START', 'Harvest') }; // CHANGE
    const f = fixture(t, { recipe }); await f.open(); assert.equal(f.method(field).disabled, false); // CHANGE
    await f.choose(plug, false); await f.choose(field); await f.editTitle('Custom field harvest'); await f.choose(field, false); await f.choose(plug); // CHANGE
    assert.deepEqual(f.tasks(), ['Harvest']); assert.equal(f.method(field).checked, false); // CHANGE
    f.button('Close').click(); await until(() => !!f.document.querySelector('[role="alertdialog"]')); // CHANGE
    f.document.querySelector('[role="alertdialog"] button:last-child').click(); assert.deepEqual(f.tasks(), ['Harvest']); // CHANGE
    f.button('Save recipe').click(); await until(() => f.saved.length === 1 && f.ready()); // CHANGE
    await f.choose(plug, false); await f.choose(field); assert.deepEqual(f.tasks(), ['Harvest']); // CHANGE: saving dropped alternate custom drafts; compatible saved tasks can be reused.
}); // CHANGE

test('compatibility load failures retain the prior selection and remembered custom draft', async t => { // CHANGE
    const f = fixture(t); await f.open(); await f.choose(field); await f.editTitle('Keep my field tasks'); await f.choose(field, false); // CHANGE
    const compatibility = f.api.compatibility; let fail = true; f.api.compatibility = (...args) => { if (fail) { fail = false; throw new Error('Compatibility unavailable'); } return compatibility(...args); }; // CHANGE
    f.change(f.method(plug), true); await until(f.ready); assert.equal(f.method(plug).checked, false); assert.deepEqual(f.tasks(), []); assert.match(f.document.querySelector('.tr-feedback').textContent, /Compatibility unavailable/); // CHANGE
    await f.choose(field); assert.deepEqual(f.tasks(), ['Keep my field tasks']); // CHANGE
}); // CHANGE

test('changing crop uses the discard flow for retained edits and clears method-specific drafts', async t => { // CHANGE
    const f = fixture(t); await f.open(); await f.choose(field); await f.editTitle('Bean-specific task'); await f.choose(field, false); // CHANGE
    f.change(f.document.querySelector('[aria-label="Crop"]'), '2'); await until(() => !!f.document.querySelector('[role="alertdialog"]')); // CHANGE
    f.document.querySelector('[role="alertdialog"] button').click(); await until(() => f.ready() && f.document.querySelector('[aria-label="Crop"]').value === '2'); // CHANGE
    await f.choose(field); assert.match(f.tasks()[0], /^Default /); assert.ok(!f.tasks().includes('Bean-specific task')); // CHANGE
}); // CHANGE

test('manager ordinary saves are not returned as imports', async t => { // CHANGE
    const recipe = { id: 'existing', name: 'Existing routine', plantId: 1, plantName: 'Bean', methodIds: [field], growthStageKeys: ['mature'], growthStageLabels: ['Mature'], template: template() }; // CHANGE
    const f = fixture(t, { recipe }); await f.open(); f.change(f.document.querySelector('[aria-label="Recipe name"]'), 'Renamed routine', 'input'); f.button('Save recipe').click(); await until(() => f.saved.length === 1 && f.ready()); // CHANGE
    const result = await f.forceClose(); assert.deepEqual(Array.from(result.savedRecipeIds), ['existing']); assert.deepEqual(Array.from(result.importedRecipeIds), []); // CHANGE
}); // CHANGE

test('manager returns distinct surviving imports and excludes deleted copies', async t => { // CHANGE
    const f = fixture(t), source = { id: 'source' }, local = []; let sequence = 0; // CHANGE
    const recipe = { id: 'source-recipe', name: 'Imported routine', plantId: 1, plantName: 'Bean', methodIds: [field], growthStageKeys: ['mature'], growthStageLabels: ['Mature'], template: template() }; // CHANGE
    f.api.sources = () => [{ garden: f.garden, name: 'Garden' }, { garden: source, name: 'Other garden' }]; f.api.read = garden => copy(garden === source ? [recipe] : local); f.api.importSources = async () => ({ sources: [], errors: [] }); // CHANGE
    f.api.copyPlan = async () => ({ dependencies: [] }); f.api.copy = async () => { const imported = { ...copy(recipe), id: 'import-' + (++sequence), name: 'Imported ' + sequence }; local.push(imported); return imported; }; // CHANGE
    const closed = f.window.TrellisTaskRecipes.open({ ui: f.ui, garden: f.garden, api: f.api, options: { mode: 'import' } }); // CHANGE
    for (let index = 0; index < 2; index++) { // CHANGE
        if (index) f.button('import recipes').click(); await until(() => !!f.document.querySelector('.tr-recipe')); f.document.querySelector('.tr-recipe').click(); // CHANGE
        await until(() => !!f.button('Import to this garden') && !f.button('Import to this garden').disabled); f.button('Import to this garden').click(); await until(() => !!f.button('Import recipe')); f.button('Import recipe').click(); await until(() => local.length === index + 1 && f.document.querySelector('.tr-feedback').textContent.includes('Recipe imported.')); // CHANGE
    } // CHANGE
    local.splice(0, 1); f.forceClose(); const result = await closed; assert.deepEqual(Array.from(result.importedRecipeIds), ['import-2']); assert.equal(result.savedRecipeIds.length, 2); // CHANGE
}); // CHANGE

test('Duplicate tracks creation permission and cannot create an unusable read-only copy', async t => { // CHANGE
    const recipe = { id: 'source', name: 'Bean care', plantId: 1, plantName: 'Bean', methodIds: [field], growthStageKeys: ['mature'], growthStageLabels: ['Mature'], template: template() }, f = fixture(t, { recipe }); // CHANGE
    await f.open(); let create = false; f.api.access = () => ({ create, replace: false }); // CHANGE
    f.document.querySelector('.trellis-task-recipes').dispatchEvent(new f.document.defaultView.Event('input', { bubbles: true })); // CHANGE
    assert.equal(f.button('Duplicate').disabled, true); assert.equal(f.button('+ New recipe').disabled, true); assert.match(f.document.querySelector('[data-recipe-duplicate-reason]').textContent, /permission/); // CHANGE
    f.button('Duplicate').dispatchEvent(new f.document.defaultView.Event('click')); await new Promise(resolve => setTimeout(resolve, 20)); assert.equal(f.document.querySelector('[aria-label="Recipe name"]').value, 'Bean care'); // CHANGE
    create = true; f.document.querySelector('.trellis-task-recipes').dispatchEvent(new f.document.defaultView.Event('input', { bubbles: true })); assert.equal(f.button('Duplicate').disabled, false); // CHANGE
    f.button('Duplicate').click(); await until(() => f.document.querySelector('[aria-label="Recipe name"]')?.value === 'Bean care — copy'); assert.equal(f.document.querySelector('fieldset').disabled, false); // CHANGE
}); // CHANGE
