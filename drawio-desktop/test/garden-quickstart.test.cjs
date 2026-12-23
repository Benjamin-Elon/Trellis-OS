/** Quickstart exercises real DOM, local preferences, and committed-state transitions. */ // NEW
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const source = fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Quickstart.js'), 'utf8');
const homes = new Set();
const retiredTopics = 'garden project-settings preferences profile task-guide module details view api-keys updates database activity task-card access-request orientation view-plan view-plantings projects history structures roadmap layout'.split(' '); // NEW: retired standalone help still marks native ownership.
const internalTopics = ['crop-picker', 'package-picker', 'share-delivery', 'sync-device']; // NEW: available only inside an active parent guide.
test.afterEach(() => { for (const dom of homes) { dom.__quickstart?.dispose(); dom.window.close(); } homes.clear(); }); // CHANGE: dispose background registrations before tearing down their native DOM.

function emitter() { // NEW
    const events = new Map();
    return { addListener(name, fn) { if (!events.has(name)) events.set(name, []); events.get(name).push(fn); }, removeListener(fn) { for (const handlers of events.values()) { const index = handlers.indexOf(fn); if (index >= 0) handlers.splice(index, 1); } }, emit(name) { for (const fn of events.get(name) || []) fn(); } };
}
function fixture(options = {}) { // NEW
    const dom = new JSDOM('<!doctype html><html><head></head><body><div id="graph"></div></body></html>', { url: 'https://trellis.test', runScripts: 'outside-only' }); homes.add(dom);
    const w = dom.window, timers = new Map(); let timerId = 0;
    w.setTimeout = (fn, delay) => { timers.set(++timerId, { fn, delay }); return timerId; }; w.clearTimeout = id => timers.delete(id); // CHANGE: narration watchdogs do not run as routine render work.
    for (const [key, value] of Object.entries(options.storage || {})) w.localStorage.setItem(key, value);
    const cell = (id, attrs = {}, parent = null) => {
        const value = w.document.createElement('object'); for (const [key, val] of Object.entries(attrs)) value.setAttribute(key, val);
        const result = { id, value, parent, children: [], geometry: { width: 100, height: 100 }, getAttribute: key => value.getAttribute(key) };
        if (parent) parent.children.push(result); return result;
    };
    const parent = cell('1', { trellis_users_diagram_id: 'diagram-a' });
    const attrs = { garden_module: '1', garden_name: 'Apple garden', city_id: '1', unit_system: 'metric', default_bed_width_cm: '80', default_bed_length_cm: '300' };
    const garden = options.empty ? null : cell('garden-a', attrs, parent);
    const model = Object.assign(emitter(), { getChildren: cell => cell.children, getParent: cell => cell.parent, getCell(id) { const find = node => node.id === id ? node : node.children.map(find).find(Boolean); return find(parent); } });
    let selection = null, enabled = true, currentFile = { getTitle: () => 'Apple project', fileObject: { path: 'apple.drawio' } }, user = { id: 'u1', portableIdentityId: 'alice' };
    const selectionModel = emitter(), view = Object.assign(emitter(), { getState: cell => ({ cell }) });
    const graph = { container: w.document.querySelector('#graph'), getModel: () => model, getDefaultParent: () => parent, getSelectionModel: () => selectionModel, getSelectionCell: () => selection, view, refresh() {}, isEnabled: () => enabled, scrollCellToVisible() {}, __trellisUsers: { getCurrentUser: () => user, isLoggedIn: () => !!user, canEditCell: () => enabled, listPendingInvites: () => [] } };
    const actions = new Map(), editor = Object.assign(emitter(), { graph });
    const ui = { editor, currentPage:{getId:() => 'page'}, getCurrentFile: () => currentFile, actions: { addAction(name, funct) { const action = { funct }; actions.set(name, action); return action; }, get: name => actions.get(name) }, menus: options.menus || { get: () => null }, addListener() {} };
    if (options.portable) ui.__trellisGardenHome = { session: { identityId: 'alice' } }; // NEW
    if (options.communities) w.trellisGardenCommunities = options.communities; // NEW
    if (options.inventories) w.trellisInventories = options.inventories; // NEW
    if (options.identityBridge) { const bridge=options.identityBridge, listeners=new Set(); let installed=false; w.trellisIdentity={...bridge,onStatus(listener) { listeners.add(listener); if (!installed) { installed=true; bridge.onStatus(value => { for (const receive of [...listeners]) receive(value); }); } return () => listeners.delete(listener); }}; } // NEW
    let highlighted = null, plan = null;
    w.mxCellHighlight = class { highlight(state) { highlighted = state.cell; } destroy() { highlighted = null; } };
    w.Draw = { loadPlugin: fn => fn(ui) }; w.__TRELLIS_QUICKSTART_TEST__ = true;
    w.USL = { planningCore: { loadPlanForYear: () => plan } };
    w.mxClient = { IS_POINTER: options.pointer !== false, IS_TOUCH: !!options.touch }; // NEW: exercise native gesture registration rather than a drag-specific mock.
    w.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/mxgraph/src/util/mxEvent.js'), 'utf8')); // NEW
    w.Editor = { moveImage: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==' }; // NEW
    for (const name of ['trellis-popup.js', 'trellis-garden-picker.js', 'trellis-personal-preferences.js', 'trellis-quickstart-catalog.js', 'trellis-narration-catalog.js', 'trellis-narration.js']) w.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js', name), 'utf8')); // CHANGE: test the production popup lifecycle rather than a substitute.
    w.eval(require('./helpers/fixture-source.cjs').pluginRuntime());
    w.eval(source);
    const api = graph.__trellisQuickstart; // CHANGE
    Object.defineProperty(w.document, 'hidden', { get: () => false, configurable: true }); // CHANGE
    // Domain/lifecycle scenarios seed personal learning separately from the native state they exercise. // CHANGE
    if (!options.learning) {
        const catalog = w.TrellisQuickstartCatalog, preferences = api.getState().preferences;
        preferences.learning ||= {};
        for (const [key, section] of Object.entries(catalog.sections)) {
            const completed = Object.fromEntries(section.groups.map(step => [key + ':' + step.id, true]));
            preferences.learning[key] = { positions: {}, completed, finished: true };
        }
        for (const [form, groups] of Object.entries(catalog.workflows)) {
            const saved = preferences.learning[catalog.resolveSurface(form)];
            for (const [id] of groups) saved.completed[form + ':' + id] = true;
        }
        api.getState().progress.successes.layout = true;
        api.setPreferences({ readAloud: api.getPreferences().readAloud });
    }
    dom.__quickstart = api; // NEW
    async function flush() { // CHANGE
        for (let n = 0; n < 20; n++) { // CHANGE
            for (let turn = 0; turn < 8; turn++) await Promise.resolve(); const work = [...timers].filter(([, timer]) => timer.delay < 1000); // CHANGE: drain coalesced native authority reads before declaring the guide settled.
            if (!work.length) { // CHANGE
                const prompt = w.document.querySelector('.trellis-quickstart-card p[aria-live="polite"]'); // NEW
                if (prompt) { // CHANGE
                    const catalog = w.TrellisNarrationCatalog.entries().sort((a, b) => b.length - a.length); // NEW
                    let remaining = prompt.textContent; // NEW
                    while (remaining) { // NEW
                        const sentence = catalog.find(text => remaining === text || remaining.startsWith(text + ' ')); // NEW
                        assert.ok(sentence, 'Missing narration sentence: ' + remaining); // NEW
                        remaining = remaining.slice(sentence.length).trimStart(); // NEW
                    }
                } // CHANGE
                return; // CHANGE
            } // CHANGE
            for (const [id, timer] of work) { timers.delete(id); timer.fn(); } // CHANGE
        } // CHANGE
        throw new Error('Quickstart render did not settle'); // CHANGE
    } // CHANGE
    const press = text => { const button = [...w.document.querySelectorAll('.trellis-quickstart-card button')].find(node => node.textContent === text); assert.ok(button, 'Missing guide button: ' + text); button.click(); };
    const tip = () => w.document.querySelector('.trellis-quickstart-inline');
    const tipPress = text => {
        const button = [...(tip()?.querySelectorAll('button') || [])].find(node => node.textContent === text && !node.closest('[hidden]'));
        assert.ok(button && !button.disabled, 'Missing inline action: ' + text);
        button.click();
    };
    const dashboard = () => {
        const panel = w.document.createElement('div'), controls = w.document.createElement('div');
        controls.className = 'trellis-garden-dashboard-toolbar-controls';
        panel.appendChild(controls); w.document.body.appendChild(panel);
        api.registerSurface(controls, () => null, () => ({ gardenId: garden?.id, year: api.getState().progress.year }));
        return controls;
    };
    const choose = (label, value) => { const input = w.document.querySelector('.trellis-quickstart-card select[aria-label="' + label + '"]'); assert.ok(input, label); input.value = value; input.dispatchEvent(new w.Event('change')); };
    const target = (name, tag = 'button', host = w.document.body) => { const node = w.document.createElement(tag); node.setAttribute('data-trellis-quickstart', name); host.appendChild(node); return node; };
    return { readStep: async () => { const work = [...timers].filter(([, timer]) => timer.delay >= 8000); for (const [id, timer] of work) { timers.delete(id); timer.fn(); } }, interact: (node, committed = true) => w.__trellisQuickstartTest.followField(node, true, committed), dom, w, ui, graph, model, garden, parent, cell, api, flush, press, tip, tipPress, dashboard, choose, target, highlighted: () => highlighted, state: () => api.getState(), text: () => w.document.querySelector('.trellis-quickstart-card')?.textContent || '', select(value) { selection = value; selectionModel.emit('change'); }, user(value) { user = value; w.dispatchEvent(new w.Event('trellisUsersSessionChanged')); }, enabled(value) { enabled = value; }, open() { editor.emit('fileLoaded'); }, plan(value) { plan = value; model.emit('change'); }, file(value) { currentFile = value; editor.emit('fileLoaded'); } }; // CHANGE
}
function samplePlan(year) { return { year, crops: [{ id: 'crop', method: 'direct', kgPerPlant: 1 }], selfSufficiency: { enabled: true, lines: [{ cropId: 'crop', qty: 1, from: year + '-05-01', to: year + '-06-01' }] }, demands: [] }; } // NEW
async function start(f) { await f.flush(); f.api.show(); await f.flush(); }
test('a starter defers guidance until the garden is saved and offers its first bed', async t => {
    const f = fixture(); t.after(() => f.dom.window.close()); const controls = f.dashboard();
    const file = { __trellisStarterSetup: {} };
    f.file(file); await f.flush();
    assert.equal(f.text(), ''); assert.equal(f.tip(), null);
    delete file.__trellisStarterSetup;
    f.api.offerFirstBed(f.garden); await f.flush();
    assert.equal(controls.nextElementSibling, f.tip());
    assert.equal(f.text(), '');
    assert.equal(f.tip().querySelector('.tq-summary').textContent, 'Add your first garden bed.');
    assert.equal(f.tip().querySelector('.tq-extra').hidden, true);
    assert.equal(f.highlighted(), null);
});
async function stage(f, key) { const details = f.w.document.querySelector('[data-quickstart-disclosure="walkthrough-details"]'); if (details) details.open = true; f.w.document.querySelector('[data-quickstart-focus="' + key + '"]').click(); await f.flush(); } // CHANGE: navigate through the expanded walkthrough overview.

/** Registered native content stays mounted while the guide owns only its companion. */ // NEW
function contextualSurface(f, section = 'equipment') {
    const owner = f.w.document.createElement('section'), heading = f.w.document.createElement('h2'), draft = f.w.document.createElement('textarea');
    heading.textContent = section; draft.value = 'Unsaved native text'; owner.append(heading, draft);
    f.w.TrellisQuickstartCatalog.bindSurface(owner, section, { gardenId: f.garden?.id || '' }, heading); f.w.document.body.append(owner);
    return { owner, heading, draft, help: () => owner.querySelector('[data-trellis-quickstart-help]'), open: () => f.api.show({ section: owner.dataset.quickstartSection, context: { ownerElement: owner, sectionKey: owner.dataset.quickstartSection, gardenId: f.garden?.id || '' } }) }; // CHANGE
}

/** Controllable native observations isolate pair validation and action fencing from rendering. */ // NEW
async function successionLesson(f, options = {}) { // NEW
    const year = f.state().progress.year, bed = f.cell('succession-bed', { garden_bed: '1' }, f.garden); // NEW
    const source = f.cell('succession-source', { tiler_group: '1', annual: '1', plant_name: 'Radish', allocation_source: 'year_plan', allocation_year: year, allocation_plan_crop_id: 'crop', sow_date: year + '-04-01', harvest_end: year + '-05-01' }, f.garden); // NEW
    const successor = f.cell('succession-next', { tiler_group: '1', annual: '1', plant_name: 'Carrot', derived_mode: 'turnover', derived_source_group_id: source.id, sow_date: (options.nextYear ? year + 1 : year) + '-06-01', harvest_end: (options.nextYear ? year + 1 : year) + '-08-01' }, f.garden); // NEW
    const footprint = cell => ({ groupId: cell.id, bedId: cell.getAttribute('test_other_bed') || bed.id, bedEntryISO: cell.getAttribute('sow_date'), harvestEndISO: cell.getAttribute('harvest_end') }); // NEW
    f.w.USL.tiler = { listPlantingFootprints: () => f.garden.children.filter(cell => cell.getAttribute('tiler_group') === '1').map(footprint) }; // NEW
    f.graph.__trellisBedSuccessionNavigator = { sharesPlantingFootprint: (a, b) => !a.getAttribute('test_disjoint') && !b.getAttribute('test_disjoint') }; // NEW
    f.graph.__trellisPlantingGroup = { overlay: { getAvailableViews: () => options.noCards ? ['schedule', 'spacing'] : ['cards', 'schedule', 'spacing'] } }; // NEW
    const owner = f.w.document.createElement('section'), heading = f.w.document.createElement('h2'); owner.append(heading); f.w.document.body.append(owner); // NEW
    const viewButtons = new Map(); // NEW
    for (const view of f.graph.__trellisPlantingGroup.overlay.getAvailableViews(source)) { // NEW
        const button = f.target('planting-view-' + view, 'button', owner); button.dataset.plantingView = view; button.textContent = view; viewButtons.set(view, button); // NEW
        button.addEventListener('click', () => { const token = f.api.capture(); for (const [name, control] of viewButtons) control.setAttribute('aria-pressed', String(name === view)); f.api.recordPlantingAction('overlay-view', token, { plantingId: owner.dataset.quickstartObject, view }); }); // CHANGE: native notifications identify their owning planting rather than borrowing selection.
    } // NEW
    const rail = f.w.document.createElement('section'); f.w.TrellisQuickstartCatalog.bindSurface(rail, 'succession'); f.w.document.body.append(rail); // NEW
    const rows = new Map(); for (const cell of [source, successor]) { const row = f.w.document.createElement('button'); row.dataset.occupancyNavigatorRow = cell.id; row.textContent = cell.id; rail.append(row); rows.set(cell.id, row); row.addEventListener('click', () => { const token = f.api.capture(); f.select(cell); f.w.TrellisQuickstartCatalog.bindSurface(owner, 'planting-overlay', { gardenId: f.garden.id, objectId: cell.id }, heading); f.api.recordPlantingAction('occupancy-select', token, { plantingId: cell.id }); }); } // NEW
    f.select(source); f.w.TrellisQuickstartCatalog.bindSurface(owner, 'planting-overlay', { gardenId: f.garden.id, objectId: source.id }, heading); // NEW
    await stage(f, 'manual-succession'); // NEW
    async function complete() { for (const button of viewButtons.values()) { button.click(); await f.flush(); } for (const row of rows.values()) { row.click(); await f.flush(); } } // NEW
    return { source, successor, bed, owner, rail, rows, viewButtons, complete }; // NEW
} // NEW

test('succession requires a saved linked pair and every native viewing action, including next-year successors', async () => { // NEW
    const f = fixture(); await start(f); const lesson = await successionLesson(f, { nextYear: true }); // NEW
    assert.equal(f.state().completion['manual-succession'], false); assert.match(f.text(), /Choose Tasks/); // CHANGE: guidance uses the visible tab label.
    f.api.refresh(); await f.flush(); assert.equal(f.state().completion['manual-succession'], false); // NEW
    for (const button of lesson.viewButtons.values()) { button.click(); await f.flush(); } // NEW
    assert.match(f.text(), /source planting's row/); lesson.rows.get(lesson.source.id).click(); await f.flush(); // NEW
    assert.equal(f.state().completion['manual-succession'], false); assert.match(f.text(), /successor's row/); // NEW
    lesson.rows.get(lesson.successor.id).click(); await f.flush(); assert.equal(f.state().completion['manual-succession'], true); // NEW
    assert.equal(f.state().progress.stage, 'people'); // NEW
    f.garden.children.splice(f.garden.children.indexOf(lesson.successor), 1); f.model.emit('change'); await f.flush(); assert.equal(f.state().completion['manual-succession'], false); // NEW
    f.garden.children.push(lesson.successor); f.model.emit('change'); await f.flush(); assert.equal(f.state().completion['manual-succession'], true); // NEW
}); // NEW

// Exercise the same discovery and action hooks as a new identity, without seeding completion.
test('fresh guidance keeps hidden required fields and rejects a stale record but accepts tab changes', async () => {
    const f = fixture({ learning: true }); await f.flush();
    const { owner } = contextualSurface(f), group = f.target('equipment-rules', 'div', owner);
    const first = f.target('one', 'input', group), second = f.target('two', 'input', group);
    first.required = second.required = true; first.value = second.value = 'valid'; second.hidden = true;
    await f.flush(); f.interact(first); await f.flush();
    const saved = f.state().preferences.learning.equipment;
    assert.equal(saved.completed['equipment:rules'], undefined);
    second.hidden = false; f.interact(second); await f.flush(); assert.equal(saved.completed['equipment:rules'], true);
    const stale = f.api.captureTask('equipment-saved'); owner.dataset.quickstartObject = 'new';
    f.api.completeTask(stale); assert.equal(saved.completed['equipment:save'], undefined);
    const token = f.api.captureTask('equipment-saved'); owner.dataset.quickstartTab = 'two';
    f.api.completeTask(token); assert.equal(saved.completed['equipment:save'], true);
});

test('fresh guidance records native Apply after the picker closes only for its original planner', async () => {
    const f = fixture({ learning: true }); await f.flush();
    const { owner } = contextualSurface(f, 'plan');
    Object.assign(owner.dataset, { quickstartSurface: 'plan', quickstartSession: 'p' });
    await f.flush();
    const stale = f.api.capture(); owner.dataset.quickstartSession = 'other';
    f.api.recordPlanAction('crops-applied', stale);
    assert.equal(f.state().preferences.learning['crop-picker']?.completed['crop-picker:apply'], undefined);
    owner.dataset.quickstartSession = 'p';
    for (const picker of ['crop-picker', 'package-picker']) {
        const action = picker === 'crop-picker' ? 'crops-applied' : 'packages-applied';
        const parent = f.api.capture();
        const child = f.w.document.createElement('div');
        Object.assign(child.dataset, { quickstartSurface: picker, quickstartParentSession: 'p' });
        f.w.document.body.append(child); await f.flush();
        f.api.completeTask(f.api.captureTask('inspect:selection', child)); await f.flush();
        child.remove();
        f.api.recordPlanAction(action, parent); await f.flush();
        const saved = f.state().preferences.learning[picker];
        assert.equal(saved.completed[picker + ':apply'], true);
        assert.equal(saved.finished, true);
    }
    assert.equal(f.state().preferences.learning.plan.completed['plan:year-crops'], true);
});

test('bed supply accepts visits to native part pickers only when the draft is valid', async () => {
    const f = fixture({ learning: true }); await start(f); f.api.setPreferences({ automatic: false }); await stage(f, 'irrigation');
    const { node } = companionWorkflow(f, 'irrigation', { left: 200, top: 50, width: 500, height: 500 });
    const form = f.w.document.createElement('div'); form.dataset.quickstartForm = 'bed-setup'; node.append(form);
    let valid = false;
    form.__trellisQuickstartView = { getRequiredFields: () => [], validateGroup: () => valid };
    const inlet = f.target('bed-inletPart', 'button', form), row = f.target('bed-rowPart', 'button', form);
    for (const button of [inlet, row]) button.setAttribute('aria-haspopup', 'listbox');
    await f.flush(); f.interact(inlet); f.interact(row); await f.flush();
    const saved = f.state().preferences.learning['irrigation-bed'];
    assert.equal(saved.completed['bed-setup:bed-supply'], undefined);
    valid = true; f.interact(row); await f.flush();
    assert.equal(saved.completed['bed-setup:bed-supply'], true);
});

test('fresh guidance rediscovers a class-hidden owner and rechecks restored editing access', async () => {
    const f = fixture({ learning: true }); await f.flush(); f.enabled(false);
    const style = f.w.document.createElement('style'); style.textContent = '.closed-panel{display:none}'; f.w.document.head.append(style);
    const { owner } = contextualSurface(f); owner.classList.add('closed-panel'); await f.flush();
    assert.equal(f.state().section, null); owner.classList.remove('closed-panel'); await f.flush();
    assert.equal(f.state().section, 'equipment');
    f.api.completeTask(f.api.captureTask('inspect:choose')); await f.flush();
    assert.equal(f.state().preferences.learning.equipment.finished, true);
    owner.remove(); await f.flush(); f.enabled(true); f.w.document.body.append(owner); await f.flush();
    assert.equal(f.state().section, 'equipment'); assert.equal(f.state().preferences.learning.equipment.finished, false);
});

test('explicit contextual Help resumes the walkthrough after a dismissed companion loses its owner', async () => {
    const f = fixture({ learning: true }); await start(f); const original = f.state().progress.stage;
    const { owner } = contextualSurface(f, 'accounts'); await f.flush(); assert.equal(f.state().section, null); f.api.open(); await f.flush(); assert.equal(f.state().section, 'accounts');
    f.api.close(); await f.flush(); assert.equal(f.state().active, false);
    owner.remove(); await f.flush(); assert.equal(f.state().active, true); assert.equal(f.state().section, null);
    assert.equal(f.state().progress.stage, original);
});

test('fresh guidance binds nested irrigation fields and native saves to the displayed source lesson', async () => {
    const f = fixture({ learning: true }); await start(f); f.api.setPreferences({ automatic: false }); await stage(f, 'irrigation');
    const { node } = companionWorkflow(f, 'irrigation', { left: 200, top: 50, width: 500, height: 500 });
    const form = f.w.document.createElement('div'); form.dataset.quickstartForm = 'source-create'; node.append(form);
    const inputs = ['label','connector','size'].map(key => f.target('source-' + key, 'input', form));
    f.target('source-commit', 'button', form); await f.flush();
    for (const input of inputs) f.interact(input); await f.flush();
    const token = f.api.captureTask('source-saved'); assert.ok(token?.owner === form); f.api.completeTask(token); await f.flush();
    assert.equal(f.state().preferences.learning['irrigation-source'].completed['source-create:source-create-details'], true);
    assert.equal(f.state().preferences.learning.irrigation.completed['irrigation:irrigation-source'], true);
});

test('fresh guidance captures contextual Sales and keeps manual help in the portaled picker', async () => {
    const f = fixture({ learning: true }); await f.flush();
    const { owner } = contextualSurface(f, 'plan'); Object.assign(owner.dataset, { quickstartSurface: 'plan', quickstartSession: 'p' });
    await f.flush(); f.api.open(); await f.flush(); f.choose('Planning for', 'sales'); await f.flush(); assert.equal(f.api.capture().demandRoute, 'sales');
    const child = f.w.document.createElement('div'); Object.assign(child.dataset, { quickstartSurface: 'crop-picker', quickstartParentSession: 'p' });
    f.w.document.body.append(child); await f.flush(); f.ui.actions.get('trellisQuickstart').funct(); await f.flush();
    assert.equal(f.state().section, 'plan'); assert.ok(f.api.captureTask('crops-applied')?.owner === child);
    f.api.recordPlanAction('crops-applied', f.api.capture()); await f.flush();
    assert.equal(f.state().preferences.learning.plan.completed['plan:year-crops'], true);
});

test('fresh guidance follows a rebuilt HUD only inside the same irrigation visit', async () => {
    const f = fixture({ learning: true }); await f.flush();
    const { owner } = contextualSurface(f, 'irrigation'); owner.__trellisQuickstartVisit = {};
    await f.flush(); const token = f.api.captureTask('irrigation-connected');
    const replacement = owner.cloneNode(true); replacement.__trellisQuickstartVisit = owner.__trellisQuickstartVisit;
    owner.replaceWith(replacement); f.api.completeTask(token); await f.flush();
    assert.equal(f.state().preferences.learning.irrigation.completed['irrigation:irrigation-connect'], true);
    f.api.close(); const next = replacement.cloneNode(true); next.__trellisQuickstartVisit = replacement.__trellisQuickstartVisit;
    replacement.replaceWith(next); await f.flush(); assert.equal(f.state().active, false);
    const later = next.cloneNode(true); later.__trellisQuickstartVisit = {}; next.replaceWith(later);
    await f.flush(); assert.equal(f.state().section, 'irrigation');
});

test('fresh guidance uses the live project invitation and waits for confirmation', async () => {
    const f = fixture({ learning: true }); await f.flush(); const w = f.w;
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
    w.TrellisConnections = { watchIdentity: () => ({ dispose() {} }) };
    w.TrellisIdentityGate = { isReady: () => true, ensure: async () => {} };
    w.trellisInvitations = {
        preview: async () => ({ kind: 'project-invitation', label: 'Garden' }),
        accept: async () => ({ id: 'request', phase: 'waiting' }),
        poll: async () => ({ id: 'request', phase: 'ready', joinId: 'j' })
    };
    let poll; const original = w.setTimeout;
    w.setTimeout = (fn, delay) => delay === 1000 ? (poll = fn) : original(fn, delay);
    w.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-invitations.js'), 'utf8'));
    await w.TrellisInvitations.open(f.ui, 'test'); await f.flush();
    assert.equal(f.state().section, 'access'); assert.ok(w.document.querySelector('dialog .trellis-quickstart-inline'));
    f.tipPress('Details'); f.tipPress('Next'); await f.flush();
    const submit = w.document.querySelector('[data-trellis-quickstart=join-request]');
    f.interact(submit); submit.click(); await f.flush();
    const saved = f.state().preferences.learning.access;
    assert.equal(saved.completed['join-request:join-submit'], undefined);
    await poll(); await f.flush(); assert.equal(saved.completed['join-request:join-submit'], true);
    assert.equal(saved.finished, true);
    w.document.querySelector('dialog').close(); await f.flush();
});

test('fresh guidance checks the native control behind a custom picker and validates its value', async () => {
    const f = fixture({ learning: true }); await f.flush(); const { owner } = contextualSurface(f, 'settings');
    const picker = f.target('settings-city', 'div', owner), button = f.target('trigger', 'button', picker);
    owner.__trellisQuickstartView = { fieldControl: () => picker, validateGroup: () => !!picker.value };
    await f.flush(); f.interact(button); await f.flush();
    const saved = f.state().preferences.learning.settings;
    assert.equal(saved.completed['settings:settings-location'], undefined);
    picker.value = 'city'; f.interact(button); await f.flush();
    assert.equal(saved.completed['settings:settings-location'], true);
});

test('reusing dashboard controls and switching Settings tabs retires the previous section', async () => {
    const f = fixture({ learning: true }), controls = f.dashboard();
    let section = 'team';
    f.api.registerSurface(controls, () => section, () => ({ gardenId: f.garden.id }));
    await f.flush(); assert.equal(f.state().section, 'team'); assert.equal(f.tip(), controls.nextElementSibling);
    section = 'tasks'; f.select(f.garden); await f.flush();
    assert.equal(f.state().section, 'tasks'); assert.match(f.tip().textContent, /task board/);
    section = null; f.select(null); await f.flush();
    assert.equal(f.state().section, null); assert.match(f.tip().textContent, /Add your first garden bed/);
    const { owner } = learningSettings(f); owner.classList.add('trellis-settings-dialog');
    owner.dataset.settingsTab = 'garden'; await f.flush(); assert.ok(owner.contains(f.tip()));
    owner.dataset.settingsTab = 'preferences'; f.api.refresh(); await f.flush();
    assert.equal(f.tip(), null); assert.equal(f.text(), '');
    owner.dataset.settingsTab = 'garden'; f.api.refresh(); await f.flush();
    assert.ok(owner.contains(f.tip()));
});

test('the native demand tab selects the corresponding route without jumping ahead', async () => {
    const f = fixture({ learning: true }), { owner } = contextualSurface(f, 'plan');
    Object.assign(owner.dataset, { quickstartSurface: 'plan', quickstartTab: 'sales-planning' });
    await f.flush(); assert.equal(f.api.capture().demandRoute, 'sales');
    f.tipPress('Details'); f.tipPress('Next');
    owner.dataset.quickstartTab = 'self-sufficiency'; await f.flush();
    assert.equal(f.api.capture().demandRoute, 'self');
    assert.match(f.tip().textContent, /Step 2 of 8/);
    assert.equal(owner.dataset.quickstartTab, 'self-sufficiency');
});

test('a dashboard without a current topic cannot mask irrigation or planner guidance', async () => {
    const f = fixture({ learning: true }); await f.flush();
    const toolbar = f.w.document.createElement('div'); toolbar.style.cssText = 'position:fixed;z-index:9999';
    f.w.document.body.append(toolbar); f.api.registerSurface(toolbar, () => null);
    for (const section of ['irrigation', 'plan']) {
        const { owner } = contextualSurface(f, section); owner.dataset.quickstartSurface = section;
        await f.flush(); assert.equal(f.state().section, section);
        f.api.open(); await f.flush(); assert.equal(f.state().section, section);
        owner.remove(); await f.flush();
    }
});

for (const [label, attrs] of [['unrelated source', { derived_source_group_id: 'someone-else' }], ['companion', { derived_mode: 'companion' }], ['another bed', { test_other_bed: 'different-bed' }], ['disjoint footprint', { test_disjoint: '1' }], ['missing dates', { harvest_end: '' }], ['simultaneous occupancy', { sow_date: '2000-01-01' }]]) test('succession rejects ' + label, async () => { // NEW
    const f = fixture(); await start(f); const lesson = await successionLesson(f); for (const [key, value] of Object.entries(attrs)) lesson.successor.value.setAttribute(key, value); // NEW
    await lesson.complete(); assert.equal(f.state().completion['manual-succession'], false); // NEW
}); // NEW

test('succession excludes perennial and undated sources and does not pool credit between pairs', async () => { // NEW
    const f = fixture(); await start(f); const lesson = await successionLesson(f, { noCards: true }); // NEW
    for (const button of lesson.viewButtons.values()) button.click(); await f.flush(); // NEW
    const token = f.api.capture(); lesson.successor.value.setAttribute('derived_source_group_id', 'other'); f.api.recordPlantingAction('occupancy-select', token, { plantingId: lesson.source.id }); // NEW
    assert.equal(f.state().completion['manual-succession'], false); lesson.successor.value.setAttribute('derived_source_group_id', lesson.source.id); // NEW
    lesson.source.value.setAttribute('perennial', '1'); f.model.emit('change'); await f.flush(); assert.match(f.text(), /Allocate an annual planting/); // CHANGE
    lesson.source.value.setAttribute('perennial', '0'); lesson.source.value.setAttribute('sow_date', ''); f.api.refresh(); await f.flush(); assert.match(f.text(), /Allocate an annual planting/); // NEW
}); // NEW

test('contextual review and stale identity, year or source captures cannot grant succession credit', async () => { // NEW
    const f = fixture(); await start(f); const lesson = await successionLesson(f, { noCards: true }); const original = f.api.capture(); // NEW
    f.api.show({ section: 'planting-overlay', context: { ownerElement: lesson.owner, objectId: lesson.source.id } }); await f.flush(); // NEW
    for (const button of lesson.viewButtons.values()) button.click(); await f.flush(); assert.equal(f.state().completion['manual-succession'], false); // NEW
    f.press('Resume walkthrough'); await f.flush(); assert.match(f.text(), /Choose Schedule/); // NEW
    for (const [key, value] of Object.entries({ year: original.year + 1, identity: 'other', diagramId: 'other', pageId: 'other', gardenId: 'other', sourcePlantingId: 'other', successorPlantingId: 'other' })) f.api.recordPlantingAction('overlay-view', { ...original, [key]: value }, { plantingId: lesson.source.id, view: 'schedule' }); // CHANGE: every captured binding dimension must match the active lesson.
    f.api.refresh(); await f.flush(); assert.match(f.text(), /Choose Schedule/); await lesson.complete(); assert.equal(f.state().completion['manual-succession'], true); // NEW
}); // NEW

test('creator advances from a saved plan through allocation and verified succession before sharing', async () => { // NEW
    const f = fixture(); f.cell('bed', { garden_bed: '1' }, f.garden); f.select(f.garden); await start(f); f.press('Skip for now'); await f.flush(); // NEW
    assert.equal(f.state().progress.stage, 'plan'); f.plan(samplePlan(f.state().progress.year)); await f.flush(); assert.equal(f.state().progress.stage, 'allocation'); // NEW
    const lesson = await successionLesson(f, { noCards: true }); assert.equal(f.state().progress.stage, 'manual-succession'); assert.equal(f.state().completion.allocation, true); // NEW
    assert.equal(f.state().completion['manual-succession'], false); await lesson.complete(); assert.equal(f.state().progress.stage, 'people'); // NEW
    f.api.record('people', f.api.capture()); await f.flush(); assert.equal(f.state().progress.stage, 'community'); f.press('Skip for now'); await f.flush(); // NEW
    assert.equal(f.state().progress.stage, 'finish'); f.press('Finish'); await f.flush(); assert.equal(f.state().preferences.walkthroughFinished, true); assert.equal(f.state().completion['manual-succession'], true); // CHANGE: finishing remains the existing explicit user action.
}); // NEW

test('native scheduler groups navigate without saving or completing the succession', async () => { // NEW
    const f = fixture(); await start(f); const lesson = await successionLesson(f); f.garden.children.splice(f.garden.children.indexOf(lesson.successor), 1); lesson.owner.remove(); lesson.rail.remove(); // NEW
    const { node } = companionWorkflow(f, 'scheduler', { left: 100, top: 80, width: 450, height: 500 }); node.dataset.quickstartObject = lesson.source.id; node.dataset.quickstartSchedulerMode = 'turnover'; // NEW
    let revealed = 0; node.__trellisQuickstartView = { revealTargets() { revealed++; } }; // NEW
    for (const name of ['schedule-crop', 'schedule-method', 'schedule-dates', 'schedule-season', 'schedule-tasks', 'schedule-recipe', 'schedule-preview', 'schedule-save']) { const input = f.target(name, 'input', node); input.value = 'Unchanged native draft'; } // NEW
    await f.flush(); for (let step = 1; step < 5; step++) { assert.match(f.text(), new RegExp('Step ' + step + ' of 5')); f.press('Next'); await f.flush(); } // NEW
    assert.match(f.text(), /Save commits/); assert.equal(revealed, 0); // CHANGE: automatic navigation must not reveal native tabs. assert.ok([...node.querySelectorAll('input')].every(input => input.value === 'Unchanged native draft')); assert.equal(f.state().completion['manual-succession'], false); // NEW
    node.remove(); await f.flush(); assert.match(f.text(), /Add Turnover/); // NEW
}); // NEW

test('succession credit stays with its source pair and stops accepting actions after permission loss', async () => { // NEW
    const f = fixture(); await start(f); const lesson = await successionLesson(f, { noCards: true }); lesson.viewButtons.get('schedule').click(); await f.flush(); const oldCapture = f.api.capture(); // NEW
    const attrs = cell => Object.fromEntries([...cell.value.attributes].map(attribute => [attribute.name, attribute.value])); // NEW
    const other = f.cell('other-source', { ...attrs(lesson.source), plant_name: 'Other annual' }, f.garden); f.cell('other-successor', { ...attrs(lesson.successor), derived_source_group_id: other.id }, f.garden); f.model.emit('change'); await f.flush(); // NEW
    f.choose('Source planting', other.id); f.select(other); f.w.TrellisQuickstartCatalog.bindSurface(lesson.owner, 'planting-overlay', { gardenId: f.garden.id, objectId: other.id }); await f.flush(); f.api.recordPlantingAction('overlay-view', oldCapture, { plantingId: other.id, view: 'schedule' }); // CHANGE
    f.api.recordPlantingAction('overlay-view', f.api.capture(), { plantingId: other.id, view: 'spacing' }); await f.flush(); assert.match(f.text(), /Choose Schedule/); // NEW
    f.choose('Source planting', lesson.source.id); f.select(lesson.source); f.w.TrellisQuickstartCatalog.bindSurface(lesson.owner, 'planting-overlay', { gardenId: f.garden.id, objectId: lesson.source.id }); await f.flush(); assert.match(f.text(), /Choose Spacing/); // CHANGE
    f.graph.__trellisUsers.canEditCell = () => false; await lesson.complete(); assert.equal(f.state().completion['manual-succession'], false); // NEW
    f.graph.__trellisUsers.canEditCell = () => true; await lesson.complete(); assert.equal(f.state().completion['manual-succession'], true); // NEW
}); // NEW

test('a reused Messages host reports a topic change instead of silently adopting profile controls', async () => { // NEW
    const f = fixture(), native = contextualSurface(f, 'messages'); await f.flush(); native.open(); await f.flush(); // NEW
    f.w.TrellisQuickstartCatalog.bindSurface(native.owner, 'profile'); f.api.refresh(); await f.flush(); assert.match(f.text(), /workflow now refers to a different object/); // NEW
    assert.equal(native.help(), null); f.api.show({ section: 'profile' }); await f.flush(); assert.equal(f.state().section, 'messages'); assert.equal(native.draft.value, 'Unsaved native text'); // CHANGE: retired profiles cannot replace the bound topic. // NEW
}); // NEW

test('help categories contain every topic exactly once without changing management authority', async () => { // NEW
    const f = fixture(), catalog = f.w.TrellisQuickstartCatalog; // NEW
    const keys = catalog.browserCategories.flatMap(category => category.sections); // NEW
    assert.equal(new Set(keys).size, keys.length); assert.deepEqual([...keys].sort(), Object.values(catalog.sections).filter(section => section.standalone).map(section => section.key).sort()); // NEW
    assert.equal(catalog.browserCategories.length, 7); assert.equal(catalog.sections.inventory.group, 'Management'); // NEW
    await f.flush(); f.api.open(); await f.flush();
    assert.equal(f.state().offering, false); assert.equal(f.state().active, true);
    assert.equal(f.w.document.querySelectorAll('[data-quickstart-category][open]').length, 0); // NEW
    assert.equal(f.w.document.querySelector('[data-quickstart-topic="inventory"]'), null); // NEW
    assert.ok(f.w.document.querySelector('[data-quickstart-topic="exchange-overview"]')); // NEW
    f.press('Start / Resume full walkthrough'); await f.flush();
    assert.ok(f.text().includes('Browse help'));
}); // NEW

test('help browsing retains focused drafts, contextual positions, narration state and live companion ownership', async () => { // NEW
    const f = fixture(); await start(f); await stage(f, 'plan'); // NEW
    const native = contextualSurface(f), field = f.target('equipment-rules', 'input', native.owner); await f.flush(); native.open(); await f.flush(); // NEW
    f.press('Next'); await f.flush(); native.draft.focus(); // NEW
    const spoken = []; f.w.TrellisNarration = { play: request => spoken.push(request), stop() {} }; // NEW
    f.w.document.querySelector('[data-quickstart-focus="read-aloud"]').click(); await f.flush(); // NEW
    const contexts = JSON.stringify(f.state().preferences.contexts), sections = JSON.stringify(f.state().preferences.learning); // NEW
    assert.ok(field.classList.contains('trellis-quickstart-target')); assert.equal(spoken.length, 1); // NEW
    f.press('Browse help'); await f.flush(); // NEW
    assert.equal(f.w.document.activeElement, native.draft); assert.equal(field.classList.contains('trellis-quickstart-target'), false); // NEW
    assert.equal(f.w.document.querySelector('[aria-live="polite"]'), null); assert.equal(spoken.length, 1); // NEW
    assert.equal(f.w.document.querySelector('[data-quickstart-category][open]').dataset.quickstartCategory, 'Tools'); // NEW
    assert.equal(f.w.document.querySelector('[data-quickstart-topic="equipment"]').getAttribute('aria-current'), 'true'); // NEW
    const list = f.w.document.querySelector('.trellis-quickstart-topics'); list.scrollTop = 80; // NEW
    const summary = f.w.document.querySelector('[data-quickstart-category="Garden"] summary'); summary.focus(); // NEW
    f.api.refresh(); await f.flush(); assert.equal(f.w.document.activeElement, summary); assert.equal(list.scrollTop, 80); // NEW
    summary.click(); await f.flush(); assert.equal(f.w.document.querySelectorAll('[data-quickstart-category][open]').length, 1); // NEW
    assert.equal(f.w.document.querySelector('[data-quickstart-category][open]').dataset.quickstartCategory, 'Garden'); // NEW
    f.press('Back to current step'); await f.flush(); // NEW
    assert.match(f.text(), /Step 2 of 3/); assert.equal(spoken.length, 2); assert.ok(field.classList.contains('trellis-quickstart-target')); // NEW
    assert.equal(f.api.getCompanion(native.owner), f.w.document.querySelector('.trellis-quickstart-card')); // NEW
    assert.equal(native.draft.value, 'Unsaved native text'); assert.equal(JSON.stringify(f.state().preferences.contexts), contexts); // NEW
    assert.equal(JSON.stringify(f.state().preferences.learning), sections); f.api.refresh(); await f.flush(); assert.equal(spoken.length, 2); // NEW
    f.press('Browse help'); await f.flush(); f.press('Equipment planning'); await f.flush(); // NEW
    assert.match(f.text(), /Step 2 of 3/); assert.equal(f.state().section, 'equipment'); // NEW
}); // NEW

test('browsing from a walkthrough suspends only on topic selection and resumes the same journey', async () => { // NEW
    const f = fixture(); await start(f); await stage(f, 'plan'); const before = JSON.stringify(f.state().preferences.contexts); // NEW
    const details = f.w.document.querySelector('[data-quickstart-disclosure="walkthrough-details"]'); details.open = false; // NEW
    assert.match(f.text(), /Plan your year · Stage 4 of 8/); f.press('Browse help'); await f.flush(); // CHANGE
    assert.equal(f.state().section, null); assert.equal(JSON.stringify(f.state().preferences.contexts), before); // NEW
    f.w.document.querySelector('[data-quickstart-topic="scheduler"]').focus(); f.press('Planting schedules'); await f.flush(); assert.equal(f.state().section, 'scheduler'); // NEW
    assert.equal(f.w.document.activeElement.getAttribute('aria-live'), 'polite'); // NEW
    assert.equal(JSON.stringify(f.state().preferences.contexts), before); f.press('Resume walkthrough'); await f.flush(); // NEW
    assert.equal(f.state().section, null); assert.equal(f.state().progress.stage, 'plan'); // NEW
    assert.equal(f.w.document.querySelector('[data-quickstart-disclosure="walkthrough-details"]').open, false); // NEW
}); // NEW

test('walkthrough milestones keep tracking committed work while its help browser is open', async () => { // NEW
    const f = fixture(); await start(f); assert.equal(f.state().progress.stage, 'layout'); // NEW
    f.press('Browse help'); await f.flush(); f.cell('new-bed', { garden_bed: '1' }, f.garden); f.model.emit('change'); await f.flush(); // NEW
    assert.equal(f.state().progress.stage, 'irrigation'); assert.ok(f.w.document.querySelector('.trellis-quickstart-browsing')); // NEW
    f.press('Back to current step'); await f.flush(); assert.match(f.text(), /Connect one irrigated bed · Stage 3 of 8/); // CHANGE
}); // NEW

test('business help is grouped by activity while native authority revocation removes restricted topics', async () => { // NEW
    let allowed = true; const f = fixture({ portable: true, inventories: { list: async () => ({ inventories: [], gardens: allowed ? [{ diagramId: 'diagram-a', gardenId: 'garden-a', name: 'Garden', canTrade: true }] : [], errors: [] }) } }); // NEW
    await f.flush(); f.api.open(); await f.flush(); // NEW
    const business = f.w.document.querySelector('[data-quickstart-category="Business"]'); // NEW
    assert.ok(business.querySelector('[data-quickstart-topic="seed-listing"]')); assert.equal(business.querySelector('[data-quickstart-topic="csa"]'), null); // NEW
    allowed = false; f.w.dispatchEvent(new f.w.Event('trellisManagementChanged')); await f.flush(); // NEW
    assert.equal(business.querySelector('[data-quickstart-topic="seed-listing"]'), null); // NEW
    assert.ok(business.querySelector('[data-quickstart-topic="csa-overview"]')); // NEW
}); // NEW

test('a browser respects native owner dismissal and explicit help launches and identity changes leave browser mode', async () => { // NEW
    const f = fixture(); await start(f); const native = contextualSurface(f); await f.flush(); native.open(); await f.flush(); // NEW
    f.press('Browse help'); await f.flush(); native.owner.remove(); await f.flush(); // NEW
    assert.equal(f.state().section, null); assert.equal(f.w.document.querySelector('.trellis-quickstart-browsing'), null); // NEW
    f.press('Browse help'); await f.flush(); f.api.show({ section: 'accounts' }); await f.flush(); // NEW
    assert.equal(f.w.document.querySelector('.trellis-quickstart-browsing'), null); assert.equal(f.state().section, 'accounts'); // NEW
    f.press('Browse help'); await f.flush(); f.user({ id: 'bob', portableIdentityId: 'bob' }); await f.flush(); // NEW
    assert.equal(f.w.document.querySelector('.trellis-quickstart-card'), null); // NEW
}); // NEW

test('required garden selection stays outside the collapsed walkthrough details', async () => { // NEW
    const f = fixture({ empty: true }); await start(f); const input = f.w.document.querySelector('[aria-label="Garden"]'); // NEW
    assert.ok(input); assert.equal(input.closest('details'), null); // NEW
    assert.equal(f.w.document.querySelector('[data-quickstart-disclosure="walkthrough-details"]').open, false); // NEW
}); // NEW

test('contextual help preserves native drafts and suspends the full walkthrough without changing its progress', async () => { // NEW
    const f = fixture(); await start(f); await stage(f, 'plan');
    const before = JSON.stringify(f.state().preferences.contexts), native = contextualSurface(f); await f.flush();
    native.draft.focus(); native.open(); await f.flush();
    assert.equal(f.state().section, 'equipment'); assert.equal(native.draft.value, 'Unsaved native text');
    f.press('Next'); await f.flush(); f.press('Next'); await f.flush(); assert.equal(f.w.document.querySelector('[data-quickstart-focus=review]'), null); await f.flush();
    assert.equal(JSON.stringify(f.state().preferences.contexts), before);
    assert.equal(native.draft.value, 'Unsaved native text');
    f.press('Resume walkthrough'); await f.flush(); assert.equal(f.state().section, null); assert.equal(f.state().progress.stage, 'plan');
});

/** Lifecycle cases use native mutations rather than calling refresh, including visibility inherited from ancestors. */ // NEW
for (const [reason, disappear] of [ // NEW
    ['owner display', (owner) => { owner.style.display = 'none'; }], // NEW
    ['owner visibility', (owner) => { owner.style.visibility = 'hidden'; }], // NEW
    ['owner hidden', (owner) => { owner.hidden = true; }], // NEW
    ['owner aria-hidden', (owner) => { owner.setAttribute('aria-hidden', 'true'); }], // NEW
    ['owner class', (owner) => { owner.classList.add('workflow-hidden'); }], // NEW
    ['owner removal', (owner) => { owner.remove(); }], // NEW
    ['ancestor display', (_, parent) => { parent.style.display = 'none'; }], // NEW
    ['ancestor visibility', (_, parent) => { parent.style.visibility = 'hidden'; }], // NEW
    ['ancestor hidden', (_, parent) => { parent.hidden = true; }], // NEW
    ['ancestor aria-hidden', (_, parent) => { parent.setAttribute('aria-hidden', 'true'); }], // NEW
    ['ancestor class', (_, parent) => { parent.classList.add('workflow-hidden'); }], // NEW
    ['ancestor removal', (_, parent) => { parent.remove(); }], // NEW
    ['collapsed disclosure', (_, parent) => { parent.open = false; }] // NEW
]) test('contextual help dismisses before measuring ' + reason, async () => { // NEW
    const f = fixture(); await f.flush(); f.api.close(); const native = contextualSurface(f, 'equipment'); // NEW
    const parent = f.w.document.createElement('details'); parent.open = true; parent.append(f.w.document.createElement('summary'), native.owner); f.w.document.body.append(parent); // NEW
    const style = f.w.document.createElement('style'); style.textContent = '.workflow-hidden{display:none}'; f.w.document.head.append(style); // NEW
    await f.flush(); native.open(); await f.flush(); f.press('Next'); await f.flush(); // NEW
    const progress = JSON.stringify(f.state().preferences.learning), graphBefore = f.parent.value.outerHTML; // NEW
    const focus = f.target('unrelated-draft', 'input'); focus.focus(); let measurements = 0; // NEW
    native.owner.getBoundingClientRect = () => { measurements++; return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }; // NEW
    disappear(native.owner, parent); await f.flush(); // NEW
    assert.equal(measurements, 0); assert.equal(f.state().active, false); assert.equal(f.state().section, null); assert.equal(f.text(), ''); // NEW
    assert.equal(f.w.document.activeElement, focus); assert.equal(native.draft.value, 'Unsaved native text'); assert.equal(f.parent.value.outerHTML, graphBefore); // NEW
    assert.equal(JSON.stringify(f.state().preferences.learning), progress); // NEW
    native.owner.removeAttribute('style'); native.owner.hidden = false; native.owner.removeAttribute('aria-hidden'); native.owner.className = ''; // NEW
    parent.removeAttribute('style'); parent.hidden = false; parent.removeAttribute('aria-hidden'); parent.className = ''; parent.open = true; // NEW
    parent.append(native.owner); f.w.document.body.append(parent); await f.flush(); assert.equal(f.text(), '', 'showing the workflow does not reopen help'); // NEW
    native.open(); await f.flush(); assert.equal(f.state().section, 'equipment'); assert.match(f.text(), /Step 2 of 3/); // NEW
}); // NEW

test('collapsed contextual help dismisses and an interrupted walkthrough resumes without taking native focus', async () => { // NEW
    const f = fixture(); await start(f); await stage(f, 'plan'); const native = contextualSurface(f); await f.flush(); // NEW
    const progress = JSON.stringify(f.state().preferences.contexts); native.open(); await f.flush(); f.press('Collapse'); await f.flush(); // NEW
    const focus = f.target('native-draft', 'input'); focus.focus(); native.owner.hidden = true; await f.flush(); // NEW
    assert.equal(f.state().section, null); assert.equal(f.state().active, true); assert.equal(f.state().progress.stage, 'plan'); // NEW
    assert.equal(JSON.stringify(f.state().preferences.contexts), progress); assert.equal(f.w.document.activeElement, focus); // NEW
    native.owner.hidden = false; await f.flush(); assert.equal(f.state().section, null); // NEW
}); // NEW

test('contextual dismissal cancels narration, ignores late callbacks, clears highlights and releases a drag', async () => { // NEW
    const f = fixture(); await f.flush(); f.api.close(); const native = contextualSurface(f), field = f.target('equipment-choose', 'input', native.owner); // NEW
    const requests = []; let stops = 0; f.w.TrellisNarration = { play: request => requests.push(request), stop() { stops++; } }; // NEW
    await f.flush(); native.open(); await f.flush(); f.w.document.querySelector('[data-quickstart-focus="read-aloud"]').click(); await f.flush(); // NEW
    assert.ok(requests.length); assert.ok(field.classList.contains('trellis-quickstart-target')); const beforeStops = stops; // NEW
    const view = floatingCard(f), positions = JSON.stringify(f.state().preferences.workflowPositions); // NEW
    mouse(f, view.handle, 'pointerdown', 20, 20); mouse(f, f.w.document, 'pointermove', 90, 90); native.owner.remove(); await f.flush(); // NEW
    assert.equal(view.card.isConnected, false); assert.equal(view.card.classList.contains('trellis-quickstart-dragging'), false); // NEW
    assert.equal((f.w.document.mxListenerList || []).length, 0); assert.equal(field.classList.contains('trellis-quickstart-target'), false); // NEW
    assert.ok(stops > beforeStops); assert.equal(JSON.stringify(f.state().preferences.workflowPositions), positions); // NEW
    const played = requests.length; requests.at(-1).onEnd(); requests.at(-1).onError(); await f.flush(); assert.equal(requests.length, played); assert.equal(f.text(), ''); // NEW
}); // NEW

test('settled hide/show, reparenting, field visibility and highlight classes retain contextual help', async () => { // NEW
    const f = fixture(); await f.flush(); f.api.close(); const native = contextualSurface(f); await f.flush(); native.open(); await f.flush(); // NEW
    const card = f.w.document.querySelector('.trellis-quickstart-card'); // NEW
    native.owner.hidden = true; native.owner.hidden = false; native.owner.remove(); f.w.document.body.append(native.owner); // NEW
    native.draft.hidden = true; native.draft.classList.add('draft-hidden'); native.owner.classList.add('trellis-quickstart-target'); await f.flush(); // NEW
    assert.equal(f.w.document.querySelector('.trellis-quickstart-card'), card); assert.equal(f.state().section, 'equipment'); // NEW
    native.owner.classList.remove('trellis-quickstart-target'); f.api.setPreferences({ automatic: false }); await f.flush(); assert.equal(f.state().active, true); // NEW
}); // NEW

test('visible session children outlive hidden or removed parents and return through the nearest visible ancestor', async () => { // NEW
    const f = fixture(); await f.flush(); f.api.close(); const parent = contextualSurface(f, 'equipment'); parent.owner.dataset.quickstartSession = 'root-session'; // NEW
    await f.flush(); parent.open(); await f.flush(); f.press('Next'); await f.flush(); // NEW
    const child = contextualSurface(f, 'tasks'); Object.assign(child.owner.dataset, { quickstartParentSession: 'root-session', quickstartSession: 'child-session' }); await f.flush(); // NEW
    assert.equal(f.w.document.querySelector('.trellis-quickstart-body > strong').textContent, 'Task boards'); parent.owner.hidden = true; await f.flush(); assert.equal(f.api.getCompanion(child.owner)?.isConnected, true); // NEW
    parent.owner.remove(); await f.flush(); assert.equal(f.api.getCompanion(child.owner)?.isConnected, true); // NEW
    const grandchild = contextualSurface(f, 'recipes'); grandchild.owner.dataset.quickstartParentSession = 'child-session'; await f.flush(); // NEW
    assert.equal(f.w.document.querySelector('.trellis-quickstart-body > strong').textContent, 'Task recipes'); child.owner.remove(); await f.flush(); assert.equal(f.api.getCompanion(grandchild.owner)?.isConnected, true); // NEW
    f.w.document.body.append(parent.owner); parent.owner.hidden = false; await f.flush(); grandchild.owner.remove(); await f.flush(); assert.equal(f.api.getCompanion(parent.owner)?.isConnected, true); assert.match(f.text(), /Step 2 of 3/); // NEW
    parent.owner.remove(); await f.flush(); assert.equal(f.state().active, false); // NEW
}); // NEW

test('explicit nested help skips unavailable parent guides and does not adopt unrelated surfaces', async () => { // NEW
    const f = fixture(); await f.flush(); f.api.close(); const parent = contextualSurface(f, 'equipment'); await f.flush(); parent.open(); await f.flush(); // NEW
    const child = contextualSurface(f, 'tasks'); parent.owner.append(child.owner); await f.flush(); child.open(); await f.flush(); // NEW
    const grandchild = contextualSurface(f, 'recipes'); child.owner.append(grandchild.owner); await f.flush(); grandchild.open(); await f.flush(); // NEW
    f.w.document.body.append(grandchild.owner); child.owner.hidden = true; grandchild.owner.remove(); await f.flush(); // NEW
    assert.equal(f.state().section, 'equipment'); assert.equal(f.api.getCompanion(parent.owner)?.isConnected, true); // NEW
    const unrelated = contextualSurface(f, 'equipment'); unrelated.owner.dataset.quickstartParentSession = 'different-session'; await f.flush(); // NEW
    parent.owner.hidden = true; await f.flush(); assert.equal(f.text(), ''); assert.equal(f.state().active, false); // NEW
}); // NEW

test('ownerless section help retains its independent lifecycle', async () => { // NEW
    const f = fixture(); await f.flush(); f.api.close(); f.api.show({ section: 'equipment' }); await f.flush(); // NEW
    const native = contextualSurface(f, 'equipment'); await f.flush(); native.owner.hidden = true; await f.flush(); // NEW
    assert.equal(f.state().active, true); assert.equal(f.state().section, 'equipment'); // NEW
}); // NEW

test('manual help works without a diagram and never creates question-mark launchers', async () => { // CHANGE
    const f = fixture(); await f.flush(); f.file(null); await f.flush(); const native = contextualSurface(f, 'accounts'); await f.flush(); // CHANGE
    f.ui.actions.get('trellisQuickstart').funct(); await f.flush(); assert.equal(f.state().section, 'accounts'); // CHANGE
    assert.equal(native.help(), null); native.heading.textContent = 'Rebuilt'; await f.flush(); assert.equal(native.help(), null); // CHANGE
    f.api.close(); await f.flush(); assert.equal(f.w.document.activeElement, native.heading); // CHANGE
}); // CHANGE

for (const menuName of ['help', 'extras']) test(menuName + ' menu reevaluates Quickstart availability as projects open and close', async () => { // NEW
    const native = { funct(menu, parent) { menu.push('native:' + parent); } }; // NEW
    const f = fixture({ menus: { get: name => name === menuName ? native : null, addMenuItems(menu, items) { menu.push(...items); } } }); await f.flush(); // NEW
    const build = () => { const menu = []; native.funct(menu, 'parent'); return menu; }; // NEW
    assert.deepEqual(build(), ['native:parent', '-', 'trellisQuickstart']); // NEW
    f.file(null); await f.flush(); assert.deepEqual(build(), ['native:parent', '-', 'trellisQuickstart']); // NEW
    f.file({ getTitle: () => 'Opened project' }); await f.flush(); assert.deepEqual(build(), ['native:parent', '-', 'trellisQuickstart']); // NEW
    f.file(null); await f.flush(); assert.deepEqual(build(), ['native:parent', '-', 'trellisQuickstart']); // NEW
}); // NEW

test('unnamed no-project opens preserve an active contextual browser, focus and saved preferences', async () => { // NEW
    const f = fixture(); await f.flush(); f.file(null); await f.flush(); f.api.show(); await f.flush(); // NEW
    assert.equal(f.w.document.querySelector('.trellis-quickstart-card'), null); // NEW
    const native = contextualSurface(f, 'accounts'); await f.flush(); native.open(); await f.flush(); // NEW
    assert.equal(f.state().section, 'accounts'); f.press('Browse help'); await f.flush(); // NEW
    const browser = f.w.document.querySelector('.trellis-quickstart-browsing'), focus = f.w.document.activeElement, preferences = JSON.stringify(f.state().preferences), xml = f.parent.value.outerHTML; // NEW
    f.api.show(); await f.flush(); // NEW
    assert.equal(f.w.document.querySelector('.trellis-quickstart-browsing'), browser); assert.equal(f.w.document.activeElement, focus); // NEW
    assert.equal(f.state().section, 'accounts'); assert.equal(JSON.stringify(f.state().preferences), preferences); assert.equal(f.parent.value.outerHTML, xml); assert.equal(native.draft.value, 'Unsaved native text'); // NEW
}); // NEW

for (const topic of ['projects', 'history', 'structures', 'roadmap']) test('retired ' + topic + ' owners lose rebuilt launchers without offering a dead walkthrough link', async () => { // NEW
    const f = fixture(), native = contextualSurface(f, 'equipment'); await f.flush(); const button = native.heading; // NEW
    f.w.TrellisQuickstartCatalog.bindSurface(native.owner, topic); native.heading.replaceChildren(f.w.document.createTextNode('Rebuilt native heading')); await f.flush(); // NEW
    assert.equal(button.isConnected, true); assert.equal(native.help(), null); assert.equal(native.owner.dataset.quickstartSection, topic); // NEW
    f.api.setPreferences({ automatic: false }); f.api.setPreferences({ automatic: true }); await f.flush(); assert.equal(native.help(), null); // NEW
    await start(f); await stage(f, 'plan'); // NEW
    assert.ok(f.text().includes(f.w.TrellisNarrationCatalog.text('finishOrCloseTheOpenWorkflowBefore'))); // NEW
    assert.equal([...f.w.document.querySelectorAll('.trellis-quickstart-card button')].some(node => node.textContent === 'Guide this workflow'), false); assert.equal(native.draft.value, 'Unsaved native text'); // NEW
}); // NEW

test('dashboard registration follows supported workspaces without adding help buttons', async () => { // CHANGE
    const f = fixture(); await f.flush(); f.w.ui = f.ui; f.w.eval(require('./helpers/contextual-dashboard-fixture.cjs').contextualDashboardSource()); // CHANGE
    const toolbar = f.w.exchangeDashboard.mount(), team = f.cell('team-help', { team_module: '1' }, f.parent); f.select(team); f.w.exchangeDashboard.render('team'); await f.flush(); // CHANGE
    assert.equal(toolbar.controls.querySelector('[data-trellis-quickstart-help]'), null); assert.equal(f.w.TrellisQuickstartCatalog.resolveRegistration(toolbar.controls).section, 'team'); // CHANGE
}); // CHANGE

test('allocation Guide layout still opens the creator layout stage and counts a committed bed without a contextual layout topic', async () => { // NEW
    const f = fixture(); f.plan(samplePlan(f.state().progress.year)); await start(f); f.select(f.garden); const add = f.target('add-bed'); await stage(f, 'allocation'); // NEW
    assert.equal(f.w.TrellisQuickstartCatalog.sections.layout, undefined); assert.equal(f.state().completion.layout, false); // NEW
    f.press('Guide layout'); await f.flush(); assert.equal(f.state().section, null); assert.equal(f.state().progress.stage, 'layout'); // NEW
    assert.match(f.text(), /Choose Add Garden Bed/); assert.ok(add.classList.contains('trellis-quickstart-target')); // NEW
    f.cell('created-layout-bed', { garden_bed: '1' }, f.garden); f.model.emit('change'); await f.flush(); assert.equal(f.state().completion.layout, true); // NEW
    assert.deepEqual(Array.from(f.w.TrellisQuickstartCatalog.journeys.creator, item => item[0]), ['settings', 'layout', 'irrigation', 'plan', 'allocation', 'manual-succession', 'people', 'community']); // NEW
}); // NEW

test('equipment remains a standalone guide in the pruned catalog and its native launcher still works', async () => { // NEW
    const f = fixture(), native = contextualSurface(f, 'equipment'); await f.flush(); native.open(); await f.flush(); // NEW
    assert.equal(f.state().section, 'equipment'); f.press('Browse help'); await f.flush(); // NEW
    assert.ok(f.w.document.querySelector('[data-quickstart-topic="equipment"]')); assert.equal(f.w.TrellisQuickstartCatalog.browserCategories.flatMap(category => category.sections).length, 30); assert.equal(f.w.TrellisQuickstartCatalog.sections.references, undefined); assert.equal(f.w.document.querySelector('[data-quickstart-topic="references"]'), null); // CHANGE: the old References manager has no help-browser entry.
    f.press('Equipment planning'); await f.flush(); assert.equal(f.state().section, 'equipment'); assert.equal(native.draft.value, 'Unsaved native text'); // NEW
}); // NEW

test('management notices announce grouped expansions despite hidden help or suppressed onboarding and preserve drafts', async () => { // NEW
    const f = fixture(); let scopes = [{ key: 'a', id: 'a', pageId: 'page', label: 'Area A' }];
    f.graph.__trellisUsers.getManagementSummary = () => ({ complete: true, admin: false, scopes, ownedGardens: [] }); await f.flush();
    assert.equal(f.w.document.querySelector('.trellis-management-notice'), null);
    f.state().preferences.automatic = false; f.state().preferences.walkthroughFinished = true; f.api.close(); f.api.setPreferences({ automatic: false });
    scopes = [...scopes, { key: 'b', id: 'b', pageId: 'page', label: 'Area B' }, { key: 'c', id: 'c', pageId: 'page', label: 'Area C' }]; f.model.emit('change'); await f.flush();
    const notice = f.w.document.querySelector('.trellis-management-notice'); assert.ok(notice); assert.match(notice.textContent, /Area B/); assert.match(notice.textContent, /Area C/);
    notice.querySelector('button').click(); await f.flush(); assert.equal(f.state().section, 'management');
    assert.equal(f.state().preferences.automatic, false); assert.equal(f.state().preferences.walkthroughFinished, true); assert.equal(f.api.getPreferences().automatic, false);
    f.api.close(); f.model.emit('change'); await f.flush(); assert.equal(f.w.document.querySelector('.trellis-management-notice'), null);
    f.open(); await f.flush(); assert.equal(f.w.document.querySelector('.trellis-management-notice'), null);
});

test('partial authority reads preserve the baseline and confirmed revocation removes obsolete notices and guidance', async () => { // NEW
    const f = fixture(); let complete = true, scopes = [];
    f.graph.__trellisUsers.getManagementSummary = () => ({ complete, admin: false, scopes, ownedGardens: [] }); await f.flush();
    scopes = [{ key: 'b', id: 'b', label: 'Area B' }]; f.model.emit('change'); await f.flush();
    assert.ok(f.w.document.querySelector('.trellis-management-notice'));
    complete = false; scopes = []; f.model.emit('change'); await f.flush(); assert.ok(f.w.document.querySelector('.trellis-management-notice'));
    f.api.show({ section: 'manage-access', context: { projectId: 'diagram-a' } }); await f.flush();
    complete = true; f.model.emit('change'); await f.flush(); assert.equal(f.w.document.querySelector('.trellis-management-notice'), null); assert.match(f.text(), /does not permit/);
});

test('confirmed management invitations can introduce first-visit authority without treating pending approval as authority', async () => { // NEW
    const f = fixture(); let complete = false;
    f.graph.__trellisUsers.getManagementSummary = () => ({ complete, admin: true, scopes: [], ownedGardens: [] });
    f.w.dispatchEvent(new f.w.CustomEvent('trellisManagementChanged', { detail: { confirmedInvitation: true } })); await f.flush();
    assert.equal(f.w.document.querySelector('.trellis-management-notice'), null);
    complete = true; f.model.emit('change'); await f.flush(); assert.match(f.w.document.querySelector('.trellis-management-notice').textContent, /Project administration/);
});

test('native invitation completion announces a first manager grant when the walkthrough is closed, while completed-invitation reopens stay quiet', async () => { // NEW
    for (const fresh of [true, false]) {
        const f = fixture(); f.api.close();
        f.graph.__trellisUsers.getManagementSummary = () => ({ complete: true, admin: true, scopes: [], ownedGardens: [] });
        assert.equal(f.api.beginProjectJoin('apple.drawio', 'join-request', fresh), null); await f.flush();
        assert.equal(f.w.document.querySelector('.trellis-management-notice'), null);
        f.api.endProjectJoin(null, true); await f.flush();
        assert.equal(!!f.w.document.querySelector('.trellis-management-notice'), fresh);
    }
});

test('authority reconciliation suppresses self-created and already covered areas, retains unknown state and detects regrants', () => { // NEW
    const f = fixture(), reconcile = f.w.TrellisQuickstartCatalog.reconcile;
    let state = reconcile(null, [{ key: 'parent' }], true); assert.equal(state.pending.length, 0);
    state = reconcile(state, [{ key: 'parent' }, { key: 'child', coveredBy: ['parent'] }, { key: 'mine', selfCreated: true }], true); assert.equal(state.pending.length, 0);
    assert.equal(reconcile(state, [], false), state);
    state = reconcile(state, [], true); state = reconcile(state, [{ key: 'parent' }], true); assert.deepEqual(Array.from(state.pending), ['parent']);
});

test('community administration and private owner inventories remain available without a diagram and do not imply seed or CSA authority', async () => { // NEW
    let changed, communities = [{ id: 'a', name: 'Community A', canAdminister: true }];
    const f = fixture({ portable: true, communities: { list: async () => ({ ok: true, communities, errors: [] }), onStatus(fn) { changed = fn; } }, inventories: { list: async () => ({ inventories: [{ diagramId: 'other', ownerIdentityId: 'alice', name: 'My inventory' }], gardens: [{ diagramId: 'other', gardenId: 'g', canTrade: false }], errors: [] }) } });
    await f.flush(); f.file(null); await f.flush();
    assert.ok(f.state().management.some(row => row.section === 'manage-community')); assert.ok(f.state().management.some(row => row.section === 'inventory'));
    assert.equal(f.state().management.some(row => ['exchange', 'csa'].includes(row.section)), false);
    f.api.show({ section: 'management' }); await f.flush(); assert.match(f.text(), /Community A/); assert.match(f.text(), /My inventory/);
    f.api.close(); communities = [...communities, { id: 'b', name: 'Community B', canAdminister: true }]; changed(); await f.flush();
    assert.match(f.w.document.querySelector('.trellis-management-notice').textContent, /Community B/);
});

test('unavailable owner projects preserve their baseline while confirmed business revocation and restoration update guidance', async () => { // NEW
    let changed, available = true, allowed = true;
    const service = { list: async () => ({ gardens: available ? [{ diagramId: 'owner-project', gardenId: 'g', name: 'Owner garden', canTrade: allowed, canManageCsa: allowed }] : [], inventories: [], authorityProjects: [{ diagramId: 'owner-project', complete: available }], catalogComplete: true, errors: [] }) };
    const f = fixture({ portable: true, inventories: service, communities: { list: async () => ({ ok: true, communities: [], errors: [] }), onStatus(fn) { changed = fn; } } }); await f.flush(); f.api.close();
    assert.equal(f.state().management.filter(row => ['exchange', 'csa'].includes(row.section)).length, 2);
    available = false; changed(); await f.flush(); assert.equal(f.state().management.filter(row => row.section === 'exchange').length, 1);
    available = true; changed(); await f.flush(); assert.equal(f.w.document.querySelector('.trellis-management-notice'), null);
    allowed = false; changed(); await f.flush(); assert.equal(f.state().management.filter(row => ['exchange', 'csa'].includes(row.section)).length, 0);
    allowed = true; changed(); await f.flush(); assert.ok(f.w.document.querySelector('.trellis-management-notice'));
});

test('late completion from an older native invitation cannot finish the current management join', async () => { // NEW
    const f = fixture(); f.api.close(); f.graph.__trellisUsers.getManagementSummary = () => ({ complete: true, admin: true, scopes: [], ownedGardens: [] });
    f.api.beginProjectJoin('apple.drawio', 'older'); f.api.beginProjectJoin('apple.drawio', 'current'); f.api.endProjectJoin(null, false, 'older'); await f.flush();
    assert.equal(f.w.document.querySelector('.trellis-management-notice'), null);
    f.api.endProjectJoin(null, true, 'current'); await f.flush(); assert.ok(f.w.document.querySelector('.trellis-management-notice'));
});

test('late authority results cannot cross portable identity changes', async () => { // NEW
    let resolve, status, calls = 0; const pending = new Promise(done => { resolve = done; });
    const f = fixture({ portable: true, communities: { list: () => ++calls === 1 ? pending : Promise.resolve({ ok: true, communities: [], errors: [] }) }, identityBridge: { onStatus(fn) { status = fn; } } }); // CHANGE: the new identity receives its own read rather than the old caller's promise.
    await f.flush(); f.user({ id: 'bob', portableIdentityId: 'bob' }); status({ session: { identityId: 'bob' } }); await f.flush();
    resolve({ ok: true, communities: [{ id: 'a', name: 'Alice private community', canAdminister: true }], errors: [] }); await f.flush();
    assert.equal(f.state().identity, 'identity:bob'); assert.equal(f.state().management.length, 0);
    assert.equal(f.w.document.querySelector('.trellis-management-notice'), null);
});

test('initial identity discovery cannot replace a newer authenticated status', async () => { // NEW
    let discover, status; const pending = new Promise(done => { discover = done; });
    const f = fixture({ portable: true, identityBridge: { getSession: () => pending, onStatus(fn) { status = fn; } } }); await f.flush();
    f.user({ id: 'bob', portableIdentityId: 'bob' }); status({ session: { identityId: 'bob' } }); await f.flush();
    discover({ identityId: 'alice' }); await f.flush(); assert.equal(f.state().identity, 'identity:bob');
});

test('management notices wait for blocking dialogs but ordinary module controls do not suppress them', async () => { // NEW
    const f = fixture(); let scopes = [];
    f.graph.__trellisUsers.getManagementSummary = () => ({ complete: true, admin: false, scopes, ownedGardens: [] }); await f.flush(); f.api.close();
    const toolbar = contextualSurface(f, 'equipment'); await f.flush();
    scopes = [{ key: 'a', id: 'a', label: 'Area A' }]; f.model.emit('change'); await f.flush(); assert.ok(f.w.document.querySelector('.trellis-management-notice'));
    const modal = f.w.document.createElement('section'); modal.setAttribute('role', 'dialog'); modal.setAttribute('aria-modal', 'true'); f.w.document.body.append(modal); f.ui.dialog = { container: modal };
    scopes.push({ key: 'b', id: 'b', label: 'Area B' }); f.model.emit('change'); await f.flush(); assert.equal(f.w.document.querySelector('.trellis-management-notice'), null);
    f.ui.dialog = null; modal.remove(); await f.flush(); assert.match(f.w.document.querySelector('.trellis-management-notice').textContent, /Area B/); assert.equal(toolbar.help(), null);
});

test('management help is restricted to the matching project and reused hosts do not silently change the help object', async () => { // NEW
    const f = fixture(); f.graph.__trellisUsers.getManagementSummary = () => ({ complete: true, admin: true, scopes: [], ownedGardens: [] }); await f.flush();
    f.api.show({ section: 'manage-access', context: { projectId: 'another-project' } }); await f.flush(); assert.match(f.text(), /does not permit/);
    const native = contextualSurface(f); await f.flush(); native.open(); await f.flush();
    native.owner.dataset.quickstartGarden = 'another-garden'; f.api.refresh(); await f.flush(); assert.match(f.text(), /different object/);
    assert.equal(native.draft.value, 'Unsaved native text');
});

test('every contextual section opens from its declared native host and reviews without changing journey or draft data', async () => { // NEW
    const f = fixture({ portable: true, communities: { list: async () => ({ ok: true, communities: [{ id: 'c', name: 'Community', canAdminister: true }], errors: [] }) }, inventories: { list: async () => ({ inventories: [{ diagramId: 'diagram-a', ownerIdentityId: 'alice', name: 'My inventory' }], gardens: [{ diagramId: 'diagram-a', pageId: 'page', gardenId: 'garden-a', name: 'Garden', canTrade: true, canManageCsa: true }], errors: [] }) } });
    f.graph.__trellisUsers.getManagementSummary = () => ({ complete: true, admin: true, scopes: [], ownedGardens: [] }); await f.flush(); f.api.close();
    const before = JSON.stringify(f.state().preferences.contexts);
    for (const definition of Object.values(f.w.TrellisQuickstartCatalog.sections).filter(section => section.standalone)) { // CHANGE: child definitions have no standalone entry.
        const native = contextualSurface(f, definition.key); await f.flush(); assert.equal(native.help(), null, definition.key);
        native.open(); await f.flush(); assert.equal(f.state().section, definition.key);
        assert.ok(f.w.document.querySelector('.trellis-quickstart-card p[aria-live]').textContent, definition.key); // CHANGE
        for (let count = 0; count < 20; count++) { const next = [...f.w.document.querySelectorAll('.trellis-quickstart-card button')].find(node => node.textContent === 'Next'); if (!next || next.disabled) break; next.click(); await f.flush(); } // CHANGE: native forms may expose more groups than their workspace overview.
        assert.equal(f.w.document.querySelector('[data-quickstart-focus=review]'), null); await f.flush(); assert.equal(native.draft.value, 'Unsaved native text');
        f.api.close(); native.owner.remove(); await f.flush();
    }
    assert.equal(JSON.stringify(f.state().preferences.contexts), before);
});

test('registered workflow identifiers and both complete journeys resolve to maintained contextual definitions', () => { // NEW
    const f = fixture(), catalog = f.w.TrellisQuickstartCatalog, directory = path.join(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins'); let registered = 0;
    const files = fs.readdirSync(directory).filter(name => name.endsWith('.js')).map(name => path.join(directory, name)); files.push(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-garden-home.js'));
    for (const filename of files) for (const match of fs.readFileSync(filename, 'utf8').matchAll(/bindSurface\([^,\n]+,\s*['"]([^'"]+)['"]/g)) { registered++; assert.ok(catalog.sections[match[1]] || retiredTopics.includes(match[1]), path.basename(filename) + ': unknown native owner ' + match[1]); } // CHANGE
    assert.ok(registered >= 15, 'Native workflow registrations must remain present');
    for (const journey of Object.values(catalog.journeys)) for (const [key] of journey) assert.ok(catalog.sections[key] || ['layout', 'orientation', 'view-plan', 'view-plantings'].includes(key), key); // CHANGE: layout and invitee orientation use journey-only prompts.
    for (const key of ['share', 'source-create', 'source-edit', 'bed-setup', 'share-invite', 'community-create', 'community-admit', 'delivery', 'device']) assert.ok(catalog.sections[catalog.resolveSurface(key)], key);
    assert.equal(catalog.resolveSurface('__proto__'), undefined); assert.equal(catalog.resolveSurface('toString'), undefined); // NEW
});

/** Compare both entrances using the very same mounted controls, including native optional groups. */ // NEW
for (const [workflow, form, section, journey] of [ // NEW
    ['settings', '', 'settings'], ['allocation', '', 'allocation'], // NEW
    ['irrigation', 'source-create', 'irrigation-source'], ['irrigation', 'source-edit', 'irrigation-source'], ['irrigation', 'bed-setup', 'irrigation-bed'], // NEW
    ['share', 'share-invite', 'people'], ['projects', 'community-create', 'community'], ['projects', 'community-admit', 'community'], // NEW
    ['projects', 'join-request', 'access', 'invitee'], ['projects', 'join-waiting', 'access', 'invitee'] // NEW
]) test('contextual and journey field groups match in ' + (form || workflow), async () => { // NEW
    const f = fixture(); await start(f); if (journey) { f.choose('Journey', journey); await f.flush(); } // NEW
    f.cell('parity-bed', { garden_bed: '1' }, f.garden); f.plan(samplePlan(f.state().progress.year)); // NEW
    const key = section.startsWith('irrigation') ? 'irrigation' : section; await stage(f, key); // NEW
    const { node: owner } = companionWorkflow(f, workflow, { left: 150, top: 40, width: 600, height: 500 }); // NEW
    const scope = form ? f.w.document.createElement('section') : owner; if (form) { scope.dataset.quickstartForm = form; owner.append(scope); } // NEW
    if (form.startsWith('join-')) scope.dataset.quickstartJoin = form === 'join-request' ? 'request' : 'waiting'; // NEW
    const groups = f.w.TrellisQuickstartCatalog.workflows[form || workflow]; // NEW
    for (const name of new Set(groups.flatMap(([, ...names]) => names))) { const field = f.target(name, name.endsWith('status') ? 'div' : 'input', scope); field.value = 'retained'; if (name.endsWith('status')) field.textContent = 'Native status'; } // NEW
    const snapshot = () => ({ text: f.w.document.querySelector('.trellis-quickstart-card p[aria-live]').textContent, targets: [...scope.querySelectorAll('.trellis-quickstart-target')].map(node => node.getAttribute('data-trellis-quickstart')) }); // NEW
    const expected = []; await f.flush(); // NEW
    for (let index = 0; index < groups.length; index++) { expected.push(snapshot()); if (index < groups.length - 1) { f.press('Next'); await f.flush(); } } // NEW
    const journeyBefore = JSON.stringify(f.state().preferences.contexts); // NEW
    f.api.show({ section, context: { ownerElement: scope, projectId: 'diagram-a', pageId: 'page', gardenId: f.garden.id, year: f.state().progress.year } }); await f.flush(); // NEW
    for (let index = 0; index < groups.length; index++) { assert.deepEqual(snapshot(), expected[index]); if (index < groups.length - 1) { f.press('Next'); await f.flush(); } } // NEW
    assert.equal(f.w.document.querySelector('[data-quickstart-focus=review]'), null); await f.flush(); assert.equal(JSON.stringify(f.state().preferences.contexts), journeyBefore); // NEW
    assert.ok([...scope.querySelectorAll('input')].every(node => node.value === 'retained')); // NEW
    f.press('Resume walkthrough'); await f.flush(); assert.equal(f.state().progress.positions[(form || workflow) + 'Group'], groups.at(-1)[0]); // NEW
}); // NEW

for (const route of ['self', 'sales']) test('contextual Planner reuses all eight groups and Show fields for ' + route, async () => { // NEW
    const f = fixture(), plannerView = await planner(f); f.choose('Planning for', route); await f.flush(); // NEW
    const snapshot = () => ({ prompt: f.w.document.querySelector('.trellis-quickstart-card p[aria-live]').textContent, targets: [...plannerView.node.querySelectorAll('.trellis-quickstart-target')] }); // NEW
    const expected = []; for (let index = 0; index < 8; index++) { expected.push(snapshot()); if (index < 7) { f.press('Next'); await f.flush(); } } // NEW
    const before = JSON.stringify(f.state().preferences.contexts); // NEW
    f.api.show({ section: 'plan', context: { ownerElement: plannerView.node, projectId: 'diagram-a', pageId: 'page', gardenId: f.garden.id, year: f.state().progress.year } }); await f.flush(); // NEW
    f.choose('Planning for', route); await f.flush(); // NEW
    for (let index = 0; index < 8; index++) { assert.deepEqual(snapshot(), expected[index]); f.press('Show fields'); await f.flush(); assert.equal(plannerView.shown.at(-1)[0], f.w.TrellisQuickstartCatalog.planGroups[index]); if (index < 7) { f.press('Next'); await f.flush(); } } // NEW
    assert.equal(JSON.stringify(f.state().preferences.contexts), before); // NEW
}); // NEW

test('contextual children use their own session and return to the parent group without replacing native drafts', async () => { // NEW
    const f = fixture(), p = await planner(f); f.api.show({ section: 'plan', context: { ownerElement: p.node, gardenId: f.garden.id, year: f.state().progress.year } }); await f.flush(); f.press('Next'); await f.flush(); // NEW
    const before = JSON.stringify(f.state().preferences.contexts), draft = p.variety; draft.value = 'kept'; // NEW
    const { node: child } = companionWorkflow(f, 'crop-picker', { left: 200, top: 70, width: 400, height: 300 }); child.dataset.quickstartParentSession = p.node.dataset.quickstartSession; // NEW
    Object.assign(child.dataset, { quickstartGarden: f.garden.id, quickstartYear: String(f.state().progress.year) }); f.target('plan-crop-add', 'button', child); f.target('plan-crop-apply', 'button', child); await f.flush(); // NEW
    assert.match(f.text(), /Crop selection/); f.press('Next'); await f.flush(); child.remove(); f.ui.dialog = null; await f.flush(); // NEW
    assert.match(f.text(), /Step 2 of 8/); assert.equal(draft.isConnected, true); assert.equal(draft.value, 'kept'); assert.equal(JSON.stringify(f.state().preferences.contexts), before); // NEW
}); // NEW

test('new grouped workflows reveal disclosures and highlight only one repeated native record', async () => { // NEW
    const f = fixture(), native = contextualSurface(f, 'equipment'), first = f.target('unused', 'input', native.owner); // NEW
    const disclosure = f.w.document.createElement('details'), summary = f.w.document.createElement('summary'); summary.textContent = 'Rules'; disclosure.append(summary); native.owner.append(disclosure); // NEW
    const rows = ['one', 'two'].map(id => { const row = f.w.document.createElement('div'); row.dataset.quickstartRow = id; disclosure.append(row); const fields = [f.w.document.createElement('input'), f.w.document.createElement('select')]; row.append(...fields); return fields; }); // NEW
    f.w.TrellisQuickstartCatalog.bindControls({ 'equipment-choose': first, 'equipment-rules': rows.flat() }); await f.flush(); native.open(); await f.flush(); f.press('Next'); await f.flush(); // NEW
    assert.match(f.text(), /Show fields to open/); f.press('Show fields'); await f.flush(); assert.equal(disclosure.open, true); // NEW
    assert.ok(rows[0].every(node => node.classList.contains('trellis-quickstart-target'))); assert.ok(rows[1].every(node => !node.classList.contains('trellis-quickstart-target'))); // NEW
    rows[1][0].value = 'draft'; rows[1][0].focus(); await f.flush(); assert.ok(rows[1].every(node => node.classList.contains('trellis-quickstart-target'))); assert.ok(rows[0].every(node => !node.classList.contains('trellis-quickstart-target'))); // NEW
    f.press('Back'); await f.flush(); f.press('Next'); await f.flush(); assert.equal(rows[1][0].value, 'draft'); assert.ok(rows[1][0].classList.contains('trellis-quickstart-target')); // NEW
}); // NEW

test('contextual recovery excludes disabled fields and unrelated dialogs without retargeting the bound object', async () => { // NEW
    const f = fixture(), native = contextualSurface(f, 'equipment'), field = f.w.document.createElement('input'); native.owner.append(field); field.disabled = true; // NEW
    f.w.TrellisQuickstartCatalog.bindControls({ 'equipment-choose': field }); await f.flush(); native.open(); await f.flush(); // NEW
    assert.equal(field.classList.contains('trellis-quickstart-target'), false); assert.ok(f.text().includes(f.w.TrellisNarrationCatalog.text('thisControlIsDisabledResolveTheWorkflow'))); // CHANGE
    field.disabled = false; await f.flush(); assert.equal(field.classList.contains('trellis-quickstart-target'), true); // NEW
    const blocker = f.w.document.createElement('section'); blocker.setAttribute('role', 'dialog'); blocker.setAttribute('aria-modal', 'true'); f.w.document.body.append(blocker); f.ui.dialog = { container: blocker }; await f.flush(); // NEW
    assert.equal(field.classList.contains('trellis-quickstart-target'), false); assert.ok(f.text().includes(f.w.TrellisNarrationCatalog.text('finishOrCloseTheOpenDialogThen'))); // CHANGE
    blocker.remove(); f.ui.dialog = null; await f.flush(); assert.equal(field.classList.contains('trellis-quickstart-target'), true); // NEW
}); // NEW

test('management form subsections retain the confirmed responsibility across project boundaries', async () => { // NEW
    const f = fixture({ portable: true, inventories: { list: async () => ({ inventories: [], gardens: [{ diagramId: 'other-project', gardenId: 'other-garden', pageId: 'other-page', name: 'Other garden', canTrade: true }], errors: [] }) } }); await f.flush(); // NEW
    const native = contextualSurface(f); await f.flush(); native.open(); await f.flush(); const before = JSON.stringify(f.state().preferences.contexts); // NEW
    f.press('Browse help'); await f.flush(); f.w.document.querySelector('[data-quickstart-category="Business"] summary').click(); await f.flush(); f.press('Publish a seed listing'); await f.flush(); // CHANGE
    assert.equal(f.state().section, 'seed-listing'); assert.match(f.text(), /Other garden/); assert.doesNotMatch(f.text(), /does not permit this management/); assert.match(f.text(), /Open The Grand Exchange/); // NEW
    assert.equal(JSON.stringify(f.state().preferences.contexts), before); // NEW
}); // NEW

test('every contextual group declares semantic targets, dynamic resolution or an explicit explanation', () => { // NEW
    const f = fixture(), catalog = f.w.TrellisQuickstartCatalog, directory = path.join(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins'); // NEW
    const scripts = path.join(directory, '../../js'); const native = [...fs.readdirSync(directory).filter(name => name.endsWith('.js')).map(name => path.join(directory, name)), ...fs.readdirSync(scripts).filter(name => /^trellis-.*\.js$/.test(name) && !/quickstart|narration/.test(name)).map(name => path.join(scripts, name))].map(filename => fs.readFileSync(filename, 'utf8')).join('\n'); // CHANGE: check native application owners as well as plugins.
    for (const section of Object.values(catalog.sections)) { // NEW
        assert.ok(section.groups?.length, section.key); const ids = new Set(); // NEW
        for (const group of section.groups) { assert.equal(ids.has(group.id), false, section.key + ':' + group.id); ids.add(group.id); assert.ok(group.text || f.w.TrellisNarrationCatalog.text(group.message)); assert.ok(group.targets.length || group.dynamic || group.explanationOnly, section.key + ':' + group.id); for (const target of group.targets) assert.ok(native.includes("'" + target + "'") || native.includes('"' + target + '"'), section.key + ': missing native ' + target); } // NEW
    } // NEW
}); // NEW

test('disposing a graph releases background registrations and prevents late UI work', async () => { // NEW
    const f = fixture(); await f.flush(); f.api.show({ section: 'accounts' }); await f.flush(); f.api.dispose();
    const native = contextualSurface(f); f.model.emit('change'); f.open(); await f.flush();
    assert.equal(native.help(), null); assert.equal(f.w.document.querySelector('.trellis-quickstart-card'), null); assert.equal(f.state().active, false);
});

test('retired and internal topics have no launcher or browser entry and rejected opens preserve the current interaction', async () => { // NEW
    const f = fixture(); await start(f); await stage(f, 'plan'); // NEW
    f.press('Browse help'); await f.flush(); // NEW
    const browser = f.w.document.querySelector('.trellis-quickstart-browsing'), focus = f.w.document.activeElement, before = JSON.stringify(f.state().preferences), xml = f.parent.value.outerHTML; // NEW
    for (const key of [...retiredTopics, ...internalTopics, 'missing', '__proto__', 'toString']) { // NEW
        const native = contextualSurface(f, key); await f.flush(); // NEW
        assert.equal(native.help(), null, key); assert.equal(native.owner.dataset.quickstartSection, key); // NEW
        assert.equal(browser.querySelector('[data-quickstart-topic="' + key + '"]'), null, key); // NEW
        f.api.registerSurface(native.heading, key); assert.equal(native.help(), null, key); // NEW
        f.api.show({ section: key, context: { ownerElement: native.owner } }); await f.flush(); // NEW
        assert.equal(f.w.document.querySelector('.trellis-quickstart-browsing'), browser); assert.equal(f.w.document.activeElement, focus); // NEW
        assert.equal(f.state().section, null); assert.equal(f.state().progress.stage, 'plan'); // NEW
        assert.equal(JSON.stringify(f.state().preferences), before); assert.equal(f.parent.value.outerHTML, xml); assert.equal(native.draft.value, 'Unsaved native text'); // NEW
        native.owner.remove(); // NEW
    } // NEW
}); // NEW

test('reused panels remove retired launchers and rebuild one accessible launcher when a supported topic returns', async () => { // NEW
    const f = fixture(), native = contextualSurface(f, 'messages'); await f.flush(); const previous = native.help(); // NEW
    f.w.TrellisQuickstartCatalog.bindSurface(native.owner, 'profile'); await f.flush(); assert.equal(previous, null); assert.equal(native.help(), null); // NEW
    native.heading.replaceChildren(f.w.document.createTextNode('Rebuilt profile')); f.api.setPreferences({ automatic: false }); f.api.setPreferences({ automatic: true }); await f.flush(); assert.equal(native.help(), null); // NEW
    f.w.TrellisQuickstartCatalog.bindSurface(native.owner, 'messages'); await f.flush(); // NEW
    assert.equal(native.owner.querySelectorAll('[data-trellis-quickstart-help]').length, 0); // NEW
    native.open(); await f.flush(); assert.equal(f.state().section, 'messages'); assert.equal(native.draft.value, 'Unsaved native text'); // NEW
}); // NEW

for (const [parent, child] of [['plan', 'crop-picker'], ['plan', 'package-picker'], ['people', 'share-delivery'], ['accounts', 'sync-device']]) test('internal ' + child + ' borrows its parent companion without an independent entry point', async () => { // NEW
    const f = fixture(), native = contextualSurface(f, parent); await f.flush(); native.open(); await f.flush(); // NEW
    const companion = f.api.getCompanion(native.owner), journey = JSON.stringify(f.state().preferences.contexts), nested = contextualSurface(f, child); native.owner.append(nested.owner); await f.flush(); // NEW
    assert.equal(nested.help(), null); assert.equal(f.api.getCompanion(nested.owner), companion); // NEW
    assert.equal(f.w.document.querySelector('.trellis-quickstart-body > strong').textContent, f.w.TrellisQuickstartCatalog.sections[child].title); // NEW
    f.api.show({ section: child, context: { ownerElement: nested.owner } }); await f.flush(); assert.equal(f.state().section, parent); // NEW
    nested.owner.remove(); await f.flush(); assert.equal(f.api.getCompanion(native.owner), companion); // NEW
    assert.equal(f.w.document.querySelector('.trellis-quickstart-body > strong').textContent, f.w.TrellisQuickstartCatalog.sections[parent].title); // NEW
    assert.equal(native.draft.value, 'Unsaved native text'); assert.equal(JSON.stringify(f.state().preferences.contexts), journey); // NEW
}); // NEW

test('dynamic registration retains its resolver without a launcher', async () => { // CHANGE
    const f = fixture(); await f.flush(); const host = f.w.document.createElement('header'); f.w.document.body.append(host); let section = 'messages'; // CHANGE
    f.api.registerSurface(host, () => section); f.ui.actions.get('trellisQuickstart').funct(); await f.flush(); assert.equal(f.state().section, 'messages'); // CHANGE
    section = 'accounts'; f.ui.actions.get('trellisQuickstart').funct(); await f.flush(); assert.equal(f.state().section, 'accounts'); assert.equal(host.children.length, 0); // CHANGE
}); // CHANGE

test('participant guides remain available without owner responsibilities', async () => { // NEW
    const f = fixture(); await f.flush(); f.api.open(); await f.flush(); // NEW
    for (const key of ['exchange-overview', 'csa-overview']) assert.ok(f.w.document.querySelector('[data-quickstart-topic="' + key + '"]')); // NEW
    for (const key of ['exchange', 'csa', 'inventory', 'seed-listing', 'csa-publication']) assert.equal(f.w.document.querySelector('[data-quickstart-topic="' + key + '"]'), null); // NEW
    f.press('Request seeds'); await f.flush(); assert.equal(f.state().section, 'exchange-overview'); assert.match(f.text(), /requesting seeds/); // NEW
    f.api.show({ section: 'csa-overview' }); await f.flush(); assert.match(f.text(), /Before enrolling/); // NEW
}); // NEW

test('obsolete contextual groups and retired topic progress do not reset journey or personal preferences', async () => { // NEW
    const f = fixture(); await start(f); await stage(f, 'plan'); f.api.setPreferences({ readAloud: false, automatic: false }); // NEW
    f.api.show({ section: 'equipment' }); await f.flush(); const saved = f.state().preferences.learning.equipment; // NEW
    saved.groupId = 'removed-group'; f.state().preferences.learning.retired = { format: 2, groupId: 'old', reviewed: true, positions: {} }; // NEW
    const journey = JSON.stringify(f.state().preferences.contexts); f.api.refresh(); await f.flush(); // NEW
    assert.equal(saved.groupId, 'choose'); assert.equal(f.state().preferences.learning.retired.reviewed, true); // NEW
    assert.equal(JSON.stringify(f.state().preferences.contexts), journey); assert.equal(f.api.getPreferences().automatic, false); // CHANGE
}); // NEW

test('invitee viewing stages remain journey-only and never open copied authoring groups', async () => { // NEW
    const f = fixture(); await start(f); f.choose('Journey', 'invitee'); await f.flush(); // NEW
    assert.deepEqual(Array.from(f.w.TrellisQuickstartCatalog.journeys.invitee, item => item[0]), ['access', 'orientation', 'view-plan', 'view-plantings']); // NEW
    await stage(f, 'orientation'); const journey = JSON.stringify(f.state().preferences.contexts); // NEW
    for (const key of ['orientation', 'view-plan', 'view-plantings']) { f.api.show({ section: key }); await f.flush(); assert.equal(f.w.TrellisQuickstartCatalog.sections[key], undefined); } // NEW
    assert.equal(JSON.stringify(f.state().preferences.contexts), journey); assert.doesNotMatch(f.text(), /Save commits|Demand setup|Planning for/); // NEW
}); // NEW

/** A semantic planner fixture includes hidden lines, matching the production view contract. */ // NEW
async function planner(f) { // NEW
    await start(f); await stage(f, 'plan'); // NEW
    const workflow = companionWorkflow(f, 'plan', { left: 200, top: 50, width: 700, height: 600 }), node = workflow.node; // NEW
    Object.assign(node.dataset, { quickstartGarden: f.garden.id, quickstartYear: String(f.state().progress.year), quickstartSession: 'session-one', quickstartCrop: 'crop-one' }); // NEW
    const lines = { self: [{ id: 'self-one', cropId: 'crop-one' }, { id: 'self-two', cropId: 'crop-one' }, { id: 'self-other', cropId: 'crop-two' }], sales: [{ id: 'sales-one', cropId: 'crop-one', channelId: 'shop' }] }; // NEW
    const shown = []; node.__trellisQuickstartView = { getDemandLines: route => lines[route], showFields: (...args) => shown.push(args) }; // NEW
    function field(name, data = {}) { const input = f.w.document.createElement('input'); input.dataset.yearPlanField = name; Object.assign(input.dataset, data); node.appendChild(input); return input; } // NEW
    const variety = field('varietyId', { cropId: 'crop-one' }), method = field('method', { cropId: 'crop-one' }), other = field('method', { cropId: 'crop-two' }); // NEW
    const source = field('harvestWindowSource', { cropId: 'crop-one' }), from = field('harvestStart', { cropId: 'crop-one' }), to = field('harvestEnd', { cropId: 'crop-one' }); // NEW
    for (const route of ['self', 'sales']) for (const line of lines[route]) for (const name of ['cropId', 'qty', 'unit', 'frequency', 'from', 'to']) { const input = field(name, { [route === 'self' ? 'yearPlanSelfLineId' : 'yearPlanDemandLineId']: line.id }); input.value = name === 'cropId' ? line.cropId : '1'; } // NEW
    f.target('plan-year', 'input', node); f.target('plan-add-crops', 'button', node); f.target('plan-review', 'section', node); f.target('plan-save', 'button', node); // NEW
    await f.flush(); // NEW
    return { node, lines, shown, variety, method, other, source, from, to, group: async name => { f.state().progress.positions.planGroup = name; f.api.refresh(); await f.flush(); } }; // NEW
} // NEW

/** Rectangle fixtures model dialog movement while retaining production ownership, persistence, and input. */ // CHANGE
function companionWorkflow(f, kind, initial, host = f.w.document.body) { // CHANGE
    const node = f.w.document.createElement('div'); node.dataset.quickstartSurface = kind; node.style.cssText = 'position:fixed;z-index:2000000000'; // CHANGE
    let rect = initial; node.getBoundingClientRect = () => ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height }); host.appendChild(node); // CHANGE
    return { node, move(next) { rect = { ...rect, ...next }; f.api.refresh(); } }; // CHANGE
} // CHANGE

test('account help fits above or below the open panel without changing saved placement', async () => {
    const f = fixture(); await start(f);
    f.w.innerWidth = 360; f.w.innerHeight = 640;
    const view = floatingCard(f);
    const account = companionWorkflow(f, 'accounts', { left: 55, top: 165, width: 250, height: 424 });
    account.node.className = 'trellis-account-panel';
    const saved = { x: 0, y: 0 };
    f.state().preferences.workflowPositions.accounts = { ...saved };
    await f.flush();
    assert.ok(view.card.getBoundingClientRect().bottom <= account.node.getBoundingClientRect().top - 8);
    account.move({ top: 30 }); await f.flush();
    assert.ok(view.card.getBoundingClientRect().top >= account.node.getBoundingClientRect().bottom + 8);
    f.w.innerWidth = 1100; f.w.dispatchEvent(new f.w.Event('resize')); await f.flush();
    assert.equal(view.card.style.maxHeight, '');
    assert.ok(view.card.getBoundingClientRect().left >= account.node.getBoundingClientRect().right + 8);
    assert.deepEqual(f.state().preferences.workflowPositions.accounts, saved);
});

test('settings companion keeps project tabs and footer actions clickable on a narrow viewport', async () => {
    const f = fixture(); await start(f);
    f.w.innerWidth = 1000; f.w.innerHeight = 720;
    const view = floatingCard(f);
    const dialog = companionWorkflow(f, 'settings', { left: 120, top: 20, width: 760, height: 680 }).node;
    const tabs = f.w.document.createElement('div'), footer = f.w.document.createElement('div');
    tabs.setAttribute('role', 'tablist'); footer.className = 'trellis-settings-footer';
    const cancel = f.w.document.createElement('button');
    footer.append(cancel); dialog.append(tabs, footer);
    tabs.getBoundingClientRect = () => ({ left: 140, top: 95, right: 860, bottom: 130, width: 720, height: 35 });
    cancel.getBoundingClientRect = () => ({ left: 750, top: 650, right: 830, bottom: 685, width: 80, height: 35 });
    for (const saved of [{ x: -112, y: -12 }, { x: 562, y: 512 }]) {
        f.state().preferences.workflowPositions.settings = saved;
        f.api.refresh(); await f.flush();
        const card = view.card.getBoundingClientRect();
        assert.ok(card.top > tabs.getBoundingClientRect().bottom);
        assert.ok(card.right < cancel.getBoundingClientRect().left);
        assert.deepEqual(f.state().preferences.workflowPositions.settings, saved);
    }
});

test('companions choose right, then left, then a bounded overlay without stretching or saving automatic positions', async () => { // CHANGE
    const f = fixture(); await start(f); const view = floatingCard(f); // CHANGE
    const workflow = companionWorkflow(f, 'settings', { left: 250, top: 90, width: 400, height: 500 }); await f.flush(); // CHANGE
    assert.deepEqual(view.position(), { x: 662, y: 90 }); assert.equal(view.card.style.width, '310px'); // CHANGE
    workflow.move({ left: 600 }); await f.flush(); assert.deepEqual(view.position(), { x: 278, y: 90 }); // CHANGE
    f.w.innerWidth = 500; workflow.move({ left: 20, width: 460 }); await f.flush(); // CHANGE
    const overlay = view.position(); assert.ok(overlay.x >= 8 && overlay.x + 310 <= 492 && overlay.y >= 8); // CHANGE
    assert.equal(Object.keys(f.state().preferences.workflowPositions).length, 0); // CHANGE
    f.press('Collapse'); await f.flush(); assert.equal(view.handle.hidden, false); assert.equal(f.w.getComputedStyle(view.card.querySelector('header')).flex, '0 0 auto'); // CHANGE
    f.w.innerWidth = 260; f.w.dispatchEvent(new f.w.Event('resize')); await f.flush(); assert.equal(view.position().x, 8); // CHANGE
}); // CHANGE

test('workflow offsets follow the full native frame, survive reloads, and remain independent of canvas and pickers', async () => { // CHANGE
    const f = fixture(); await start(f); const view = floatingCard(f); // CHANGE
    view.handle.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); const canvas = view.position(); // CHANGE
    const frame = companionWorkflow(f, 'settings', { left: 200, top: 50, width: 350, height: 400 }); f.ui.dialog = { container: frame.node }; // CHANGE
    const content = f.w.document.createElement('div'); content.dataset.quickstartSurface = 'settings'; frame.node.removeAttribute('data-quickstart-surface'); frame.node.appendChild(content); await f.flush(); // CHANGE
    assert.deepEqual(view.position(), { x: 562, y: 50 }); // CHANGE
    mouse(f, view.handle, 'pointerdown', 570, 60); mouse(f, f.w.document, 'pointerup', 600, 100); await f.flush(); // CHANGE
    const preferred = { ...f.state().preferences.workflowPositions.settings }; assert.deepEqual(preferred, { x: 392, y: 40 }); // CHANGE
    frame.move({ left: 230, top: 70 }); await f.flush(); assert.deepEqual(view.position(), { x: 622, y: 110 }); // CHANGE
    const picker = companionWorkflow(f, 'crop-picker', { left: 260, top: 100, width: 300, height: 300 }, frame.node); picker.node.setAttribute('role', 'dialog'); await f.flush(); // CHANGE
    assert.equal(f.api.getCompanion(content), null); assert.equal(f.api.getCompanion(frame.node), view.card); // CHANGE
    view.handle.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); await f.flush(); // CHANGE
    assert.deepEqual({ ...f.state().preferences.workflowPositions.settings }, preferred); assert.ok(f.state().preferences.workflowPositions['crop-picker']); // CHANGE
    picker.node.remove(); await f.flush(); assert.deepEqual(view.position(), { x: 622, y: 110 }); // CHANGE
    f.w.innerWidth = 700; f.w.dispatchEvent(new f.w.Event('resize')); await f.flush(); assert.ok(view.position().x <= 382); // CHANGE
    f.w.innerWidth = 1024; f.w.dispatchEvent(new f.w.Event('resize')); await f.flush(); assert.deepEqual(view.position(), { x: 622, y: 110 }); // CHANGE
    const storage = Object.fromEntries(Object.keys(f.w.localStorage).map(key => [key, f.w.localStorage.getItem(key)])); // CHANGE
    frame.node.remove(); f.ui.dialog = null; await f.flush(); assert.deepEqual(view.position(), canvas); // CHANGE
    const restored = fixture({ storage }); await start(restored); const next = floatingCard(restored); companionWorkflow(restored, 'settings', { left: 230, top: 70, width: 350, height: 400 }); await restored.flush(); // CHANGE
    assert.deepEqual(next.position(), { x: 622, y: 110 }); // CHANGE
}); // CHANGE

test('highlight avoidance temporarily overrides a saved offset and malformed offsets fall back to placement', async () => { // CHANGE
    const f = fixture(); await start(f); await stage(f, 'settings'); const view = floatingCard(f); // CHANGE
    const workflow = companionWorkflow(f, 'settings', { left: 150, top: 70, width: 400, height: 450 }); // CHANGE
    const name = f.target('settings-name', 'input', workflow.node); let targetRect = { left: 750, top: 500, width: 80, height: 20 }; // CHANGE
    name.getBoundingClientRect = () => ({ ...targetRect, right: targetRect.left + targetRect.width, bottom: targetRect.top + targetRect.height }); // CHANGE
    f.state().preferences.workflowPositions.settings = { x: 412, y: 0 }; await f.flush(); assert.deepEqual(view.position(), { x: 562, y: 70 }); // CHANGE
    targetRect = { left: 580, top: 90, width: 80, height: 20 }; f.api.refresh(); await f.flush(); assert.notDeepEqual(view.position(), { x: 562, y: 70 }); // CHANGE
    assert.deepEqual(f.state().preferences.workflowPositions.settings, { x: 412, y: 0 }); // CHANGE
    targetRect = { left: 750, top: 500, width: 80, height: 20 }; f.api.refresh(); await f.flush(); assert.deepEqual(view.position(), { x: 562, y: 70 }); // CHANGE
    f.state().preferences.workflowPositions.settings = { x: 'invalid', y: null }; f.api.refresh(); await f.flush(); assert.deepEqual(view.position(), { x: 562, y: 70 }); // CHANGE
}); // CHANGE

test('newer native modals outrank nested workflow layers and owner removal cancels active gestures', async () => { // CHANGE
    const f = fixture(); await start(f); const view = floatingCard(f); // CHANGE
    const workflow = companionWorkflow(f, 'plan', { left: 100, top: 40, width: 450, height: 450 }); // CHANGE
    const picker = companionWorkflow(f, 'crop-picker', { left: 120, top: 60, width: 400, height: 300 }, workflow.node); picker.node.style.zIndex = '2147483647'; await f.flush(); // CHANGE
    const modal = f.w.document.createElement('div'); modal.style.cssText = 'position:fixed;z-index:2000000001'; f.w.document.body.appendChild(modal); f.ui.dialog = { container: modal }; // CHANGE
    assert.equal(f.api.getCompanion(picker.node), null, 'ownership checks must reject stale companions before render'); await f.flush(); // CHANGE
    assert.equal(f.api.getCompanion(modal), view.card); assert.equal(f.w.getComputedStyle(view.card).zIndex, '2000000001'); // CHANGE
    mouse(f, view.handle, 'pointerdown', 20, 20); mouse(f, f.w.document, 'pointermove', 100, 100); // CHANGE
    modal.remove(); f.ui.dialog = null; await f.flush(); assert.equal((f.w.document.mxListenerList || []).length, 0); assert.equal(f.api.getCompanion(picker.node), view.card); // CHANGE
    let dismissed = 0; f.w.addEventListener('keydown', () => dismissed++, true); const origin = view.position(); // CHANGE
    mouse(f, view.handle, 'pointerdown', 20, 20); mouse(f, f.w.document, 'pointermove', 40, 40); // CHANGE
    f.w.document.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await f.flush(); // CHANGE
    assert.equal(dismissed, 0); assert.deepEqual(view.position(), origin); // CHANGE
}); // CHANGE

/** Supply layout measurements only; input still passes through the real mxEvent implementation. */ // NEW
function floatingCard(f) { // NEW
    const card = f.w.document.querySelector('.trellis-quickstart-card'); // NEW
    card.getBoundingClientRect = () => { // NEW
        const left = parseFloat(card.style.left) || 0, top = parseFloat(card.style.top) || 0; // NEW
        const width = Math.min(310, f.w.innerWidth - 16), height = Math.min(180, f.w.innerHeight - 24, parseFloat(card.style.maxHeight) || Infinity);
        return { left, top, width, height, right: left + width, bottom: top + height }; // NEW
    }; // NEW
    return { card, handle: card.querySelector('[data-trellis-quickstart-drag-handle]'), position: () => ({ x: parseFloat(card.style.left), y: parseFloat(card.style.top) }) }; // NEW
} // NEW
function mouse(f, node, type, x, y, button = 0) { // NEW
    const event = new f.w.MouseEvent(type, { clientX: x, clientY: y, button, bubbles: true, cancelable: true }); // NEW
    node.dispatchEvent(event); return event; // NEW
} // NEW

test('module-style handle moves on both axes outside the handle and survives refresh without graph changes', async () => { // NEW
    const f = fixture(); await start(f); const { card, handle, position } = floatingCard(f); // NEW
    assert.equal(handle.getAttribute('aria-label'), 'Move Quickstart'); assert.equal(handle.querySelector('img').src, f.w.Editor.moveImage); // NEW
    assert.equal(f.w.getComputedStyle(handle).width, '18px'); assert.equal(card.querySelector('strong').hasAttribute('tabindex'), false); // NEW
    const origin = position(), graphBefore = JSON.stringify(f.garden.geometry), stored = JSON.stringify(f.state().preferences.position); // NEW
    const body = card.lastElementChild; // NEW
    assert.equal(mouse(f, handle, 'pointerdown', 20, 105).defaultPrevented, true); // NEW
    mouse(f, f.w.document, 'pointermove', 100, 160); f.api.refresh(); await f.flush(); // NEW
    assert.deepEqual(position(), { x: origin.x + 80, y: origin.y + 55 }); assert.equal(card.lastElementChild, body); // NEW
    assert.equal(JSON.stringify(f.state().preferences.position), stored, 'an unfinished drag must not save its position'); // NEW
    mouse(f, f.w.document, 'pointerup', 110, 170); await f.flush(); f.api.refresh(); await f.flush(); // NEW
    assert.deepEqual(position(), { x: origin.x + 90, y: origin.y + 65 }); // NEW
    assert.equal((f.w.document.mxListenerList || []).length, 0); assert.equal(f.graph.getSelectionCell(), null); assert.equal(JSON.stringify(f.garden.geometry), graphBefore); // NEW
    const storage = Object.fromEntries(Object.keys(f.w.localStorage).map(key => [key, f.w.localStorage.getItem(key)])); // NEW
    const restored = fixture({ storage }); await start(restored); assert.deepEqual(floatingCard(restored).position(), position()); // NEW
}); // NEW

test('title, card controls, and secondary mouse buttons do not start dragging', async () => { // NEW
    const f = fixture(); await start(f); const { card, handle, position } = floatingCard(f), before = position(); // NEW
    for (const [node, button] of [[card.querySelector('strong'), 0], [card.querySelector('select'), 0], [handle, 2]]) { // NEW
        mouse(f, node, 'pointerdown', 20, 105, button); mouse(f, f.w.document, 'pointermove', 200, 200); mouse(f, f.w.document, 'pointerup', 200, 200, button); // NEW
        assert.deepEqual(position(), before); assert.equal((f.w.document.mxListenerList || []).length, 0); // NEW
    } // NEW
}); // NEW

test('interrupted drags restore the start, release listeners, and permit a subsequent drag', async () => { // NEW
    for (const interruption of ['Escape', 'blur', 'pointercancel', 'touchcancel', 'close', 'removed', 'year', 'identity', 'file']) { // NEW
        const f = fixture(); await start(f); let view = floatingCard(f); // NEW
        view.handle.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })); // NEW
        const before = view.position(), saved = JSON.stringify(f.state().preferences.position); // NEW
        mouse(f, view.handle, 'pointerdown', 40, 105); mouse(f, f.w.document, 'pointermove', 140, 205); // NEW
        if (interruption === 'Escape') f.w.document.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); // NEW
        else if (interruption === 'blur') f.w.dispatchEvent(new f.w.Event('blur')); // NEW
        else if (interruption === 'close') f.api.close(); // NEW
        else if (interruption === 'removed') { view.card.remove(); f.api.refresh(); await f.flush(); } // NEW
        else if (interruption === 'year') f.choose('Year', String(f.state().progress.year + 1)); // NEW
        else if (interruption === 'identity') f.user({ id: 'u2', portableIdentityId: 'bob' }); // NEW
        else if (interruption === 'file') f.open(); // NEW
        else f.w.document.dispatchEvent(new f.w.Event(interruption, { bubbles: true })); // NEW
        assert.deepEqual(view.position(), before, interruption); assert.equal((f.w.document.mxListenerList || []).length, 0, interruption); // NEW
        if (interruption !== 'identity') assert.equal(JSON.stringify(f.state().preferences.position), saved, interruption); // NEW
        mouse(f, f.w.document, 'pointermove', 300, 300); assert.deepEqual(view.position(), before, interruption); // NEW
        if (!view.card.isConnected || f.state().offering) { f.api.show(); await f.flush(); view = floatingCard(f); } // NEW
        mouse(f, view.handle, 'pointerdown', 40, 105); mouse(f, f.w.document, 'pointerup', 60, 125); await f.flush(); // NEW
        assert.equal(view.card.classList.contains('trellis-quickstart-dragging'), false, interruption); // NEW
    } // NEW
}); // NEW

test('a modal cancels a drag, retains its handle, and restores canvas offsets on return', async () => { // CHANGE
    const f = fixture(); await start(f); const { card, handle, position } = floatingCard(f), before = position(), saved = JSON.stringify(f.state().preferences.position); // CHANGE
    mouse(f, handle, 'pointerdown', 20, 105); mouse(f, f.w.document, 'pointermove', 100, 150); // NEW
    const modal = f.w.document.createElement('div'); modal.style.cssText = 'position:fixed;z-index:2000000001'; f.w.document.body.appendChild(modal); f.ui.dialog = { container: modal }; await f.flush(); // CHANGE
    assert.equal(f.w.getComputedStyle(card).zIndex, '2000000001'); assert.equal(f.api.getCompanion(modal), card); // CHANGE
    assert.equal(handle.hidden, false); assert.equal(card.style.position, 'fixed'); assert.equal(card.style.width, '310px'); // CHANGE
    assert.equal((f.w.document.mxListenerList || []).length, 0); assert.equal(JSON.stringify(f.state().preferences.position), saved); // CHANGE
    handle.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); assert.ok(f.state().preferences.workflowPositions.dialog); // CHANGE
    f.ui.dialog = null; f.api.refresh(); await f.flush(); assert.equal(handle.hidden, false); assert.equal(card.style.position, 'fixed'); assert.deepEqual(position(), before); // NEW
    assert.equal(f.w.getComputedStyle(card).zIndex, '10020'); // CHANGE: undocking restores the control contract.
}); // NEW

test('manually opened and recreated cards use the standard control layer', async () => {
    const f = fixture(); await start(f);
    assert.equal(f.w.getComputedStyle(f.w.document.querySelector('.trellis-quickstart-card')).zIndex, '10020');
    const { card, handle, position } = floatingCard(f); // CHANGE
    handle.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); // CHANGE
    const before = position(), saved = JSON.stringify(f.state().preferences.position); // CHANGE
    card.remove(); f.api.refresh(); await f.flush(); // CHANGE
    const recreated = floatingCard(f); // CHANGE
    assert.notEqual(recreated.card, card); assert.equal(recreated.card.parentNode, f.w.document.body); // CHANGE
    assert.equal(f.w.getComputedStyle(recreated.card).zIndex, '10020'); assert.deepEqual(recreated.position(), before); // CHANGE
    assert.equal(JSON.stringify(f.state().preferences.position), saved); // CHANGE
}); // CHANGE

test('nested picker companions and removed workflows restore ownership and the canvas layer', async () => { // CHANGE
    const f = fixture(); await start(f); // CHANGE
    const { handle, position } = floatingCard(f); // CHANGE
    handle.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); // CHANGE
    const before = position(), saved = JSON.stringify(f.state().preferences.position); // CHANGE
    const modal = f.w.document.createElement('div'); modal.dataset.quickstartSurface = 'plan'; modal.style.zIndex = '2000000000'; // CHANGE
    f.w.document.body.appendChild(modal); f.ui.dialog = { container: modal }; await f.flush(); // CHANGE
    let card = f.w.document.querySelector('.trellis-quickstart-card'); // CHANGE
    assert.equal(card.parentNode, f.w.document.body); assert.equal(f.w.getComputedStyle(card).zIndex, '2000000000'); assert.equal(f.api.getCompanion(modal), card); // CHANGE
    const layer = f.w.document.createElement('div'); layer.style.zIndex = '5'; modal.appendChild(layer); // CHANGE
    const picker = f.w.document.createElement('div'); picker.dataset.quickstartSurface = 'crop-picker'; layer.appendChild(picker); await f.flush(); // CHANGE
    assert.equal(card.parentNode, f.w.document.body); assert.equal(f.w.getComputedStyle(card).zIndex, '2000000000'); assert.equal(f.api.getCompanion(picker), card); // CHANGE
    assert.equal(card.querySelector('[data-trellis-quickstart-drag-handle]').hidden, false); // CHANGE
    layer.remove(); await f.flush(); card = f.w.document.querySelector('.trellis-quickstart-card'); // CHANGE
    assert.equal(card.parentNode, f.w.document.body); assert.equal(f.w.getComputedStyle(card).zIndex, '2000000000'); assert.equal(f.api.getCompanion(picker), null); assert.equal(f.api.getCompanion(modal), card); // CHANGE
    modal.remove(); f.ui.dialog = null; f.api.refresh(); await f.flush(); // CHANGE
    const floating = floatingCard(f); // CHANGE
    assert.equal(floating.card.parentNode, f.w.document.body); assert.equal(f.w.getComputedStyle(floating.card).zIndex, '10020'); // CHANGE
    assert.equal(floating.handle.hidden, false); assert.deepEqual(floating.position(), before); // CHANGE
    assert.equal(JSON.stringify(f.state().preferences.position), saved); assert.equal((f.w.document.mxListenerList || []).length, 0); // CHANGE
}); // CHANGE

test('mouse fallback, keyboard movement, and resizing keep persisted coordinates within the viewport', async () => { // NEW
    const f = fixture({ pointer: false }); await start(f); const { handle, position } = floatingCard(f); // NEW
    mouse(f, handle, 'mousedown', 20, 105); mouse(f, f.w.document, 'mouseup', 5000, 5000); await f.flush(); // NEW
    assert.deepEqual(position(), { x: f.w.innerWidth - 318, y: f.w.innerHeight - 188 }); // NEW
    assert.equal(f.state().preferences.position.x, position().x); assert.equal(f.state().preferences.position.y, position().y); // NEW
    f.w.innerWidth = 260; f.w.innerHeight = 220; f.w.dispatchEvent(new f.w.Event('resize')); await f.flush(); // NEW
    assert.deepEqual(position(), { x: 8, y: 32 }); // NEW
    handle.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true })); assert.deepEqual(position(), { x: 8, y: 16 }); // NEW
    assert.equal(f.state().preferences.position.y, 16); // NEW
}); // NEW

test('legacy touch gestures follow document movement and commit on touch end', async () => { // NEW
    const f = fixture({ pointer: false, touch: true }); await start(f); const { handle, position } = floatingCard(f), before = position(); // NEW
    const touch = (node, type, clientX, clientY) => { // NEW
        const event = new f.w.Event(type, { bubbles: true, cancelable: true }), point = { clientX, clientY, identifier: 1 }; // NEW
        Object.defineProperties(event, { touches: { value: type === 'touchend' ? [] : [point] }, changedTouches: { value: [point] } }); node.dispatchEvent(event); // NEW
    }; // NEW
    touch(handle, 'touchstart', 20, 105); touch(f.w.document, 'touchmove', 60, 155); touch(f.w.document, 'touchend', 70, 170); await f.flush(); // NEW
    assert.deepEqual(position(), { x: before.x + 50, y: before.y + 65 }); assert.equal((f.w.document.mxListenerList || []).length, 0); // NEW
}); // NEW

test('manual drops survive target overlap until the guidance target changes', async () => { // NEW
    const f = fixture(); await start(f); f.select(f.garden); const target = f.target('add-bed'); // NEW
    const box = () => ({ left: 400, top: 150, right: 460, bottom: 180, width: 60, height: 30 }); target.getBoundingClientRect = box; // NEW
    await stage(f, 'layout'); const { handle, position } = floatingCard(f); // NEW
    mouse(f, handle, 'pointerdown', 20, 105); mouse(f, f.w.document, 'pointerup', 420, 155); await f.flush(); // NEW
    const manual = position(); f.api.refresh(); await f.flush(); assert.deepEqual(position(), manual); // NEW
    target.remove(); const replacement = f.target('add-bed'); replacement.getBoundingClientRect = box; await f.flush(); // NEW
    assert.notDeepEqual(position(), manual, 'a new target may reposition the card to keep the control clear'); // NEW
}); // NEW

test('automatic canvas avoidance does not replace the preferred position and clears when the target disappears', async () => { // CHANGE
    const f = fixture(); await start(f); f.select(f.garden); const view = floatingCard(f); // CHANGE
    view.handle.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); const preferred = view.position(); // CHANGE
    const target = f.target('add-bed'); target.getBoundingClientRect = () => ({ left: 16, top: 116, right: 96, bottom: 136, width: 80, height: 20 }); await stage(f, 'layout'); // CHANGE
    assert.notDeepEqual(view.position(), preferred); assert.deepEqual({ ...f.state().preferences.position }, preferred); // CHANGE
    f.api.refresh(); await f.flush(); assert.notDeepEqual(view.position(), preferred); // CHANGE
    target.remove(); await f.flush(); assert.deepEqual(view.position(), preferred); // CHANGE
}); // CHANGE

test('layout explicitly requests the intended garden selection and never changes it silently', async () => { // NEW
    const f = fixture(); await start(f); await stage(f, 'layout');
    assert.match(f.text(), /Select your garden to show its layout controls/); assert.match(f.text(), /Apple garden/); assert.equal(f.graph.getSelectionCell(), null); assert.equal(f.highlighted(), f.garden); // CHANGE: fixed narration retains the contextual name in the card.
    const other = f.cell('other', { garden_module: '1', garden_name: 'Other garden' }, f.parent); f.select(other); await f.flush();
    assert.match(f.text(), /Select your garden/); assert.match(f.text(), /Apple garden/); assert.equal(f.graph.getSelectionCell(), other); // CHANGE
    const add = f.target('add-bed'); f.select(f.garden); await f.flush();
    assert.ok(add.classList.contains('trellis-quickstart-target')); assert.match(f.text(), /Choose Add Garden Bed/);
});

test('layout recovers from no garden, missing settings, hidden controls, active modes, and read-only access', async () => { // NEW
    const empty = fixture({ empty: true }); await start(empty); await stage(empty, 'layout'); assert.match(empty.text(), /Create a garden first/); assert.match(empty.text(), /Open Garden Projects/);
    const f = fixture(); await start(f); f.select(f.garden); f.garden.value.removeAttribute('city_id'); await stage(f, 'layout'); assert.match(f.text(), /Finish Garden Settings first/);
    f.garden.value.setAttribute('city_id', '1'); f.select(f.garden); const add = f.target('add-bed'); add.hidden = true; await f.flush(); assert.match(f.text(), /control is hidden/);
    let mode = { mode: 'irrigation' }; f.w.Trellis.interactionModes = { getActive: () => mode, closeActive: () => { mode = null; } }; f.api.refresh(); await f.flush(); assert.match(f.text(), /Close the active mode/); // CHANGE
    f.press('Close active mode'); await f.flush(); add.hidden = false; await f.flush(); assert.ok(add.classList.contains('trellis-quickstart-target'));
    f.enabled(false); f.api.refresh(); await f.flush(); assert.match(f.text(), /read only/); assert.match(f.text(), /Use invitee guide/);
});

test('late controls and disabled controls produce useful guidance and observer rendering settles', async () => { // NEW
    const f = fixture(); await start(f); f.select(f.garden); await stage(f, 'layout');
    const add = f.target('add-bed'); add.disabled = true; await f.flush(); assert.match(f.text(), /control is disabled/);
    add.disabled = false; await f.flush(); assert.ok(add.classList.contains('trellis-quickstart-target'));
    add.remove(); await f.flush(); assert.match(f.text(), /control is hidden/);
});

test('committed work counts, while a crop list, disabled demand, and a preview do not', async () => { // NEW
    const f = fixture(); await start(f); const year = f.state().progress.year;
    f.cell('bed', { garden_bed: '1' }, f.garden); f.plan({ year, crops: [{ id: 'crop', method: 'direct', kgPerPlant: 1 }] }); await f.flush();
    assert.equal(f.state().completion.layout, true); assert.equal(f.state().completion.plan, false);
    const plan = samplePlan(year); plan.selfSufficiency.enabled = false; f.plan(plan); await f.flush(); assert.equal(f.state().completion.plan, false);
    plan.selfSufficiency.enabled = true; f.plan(plan); await f.flush(); assert.equal(f.state().completion.plan, true); assert.equal(f.state().completion.allocation, false);
    const planting = f.cell('planting', { tiler_group: '1', allocation_source: 'year_plan', allocation_year: year, allocation_plan_crop_id: 'crop' }, f.garden); f.model.emit('change'); await f.flush(); assert.equal(f.state().completion.allocation, true);
    f.garden.children.splice(f.garden.children.indexOf(planting), 1); f.model.emit('change'); await f.flush(); assert.equal(f.state().completion.allocation, false);
});

test('Garden Settings highlights related fields and migrates the old numeric positions', async () => { // CHANGE
    const f = fixture(); await start(f); f.select(f.garden); await stage(f, 'settings'); // CHANGE
    const { node: dialog } = companionWorkflow(f, 'settings', { left: 200, top: 80, width: 400, height: 420 }); // CHANGE
    dialog.dataset.quickstartGarden = f.garden.id; f.ui.dialog = { container: dialog }; // CHANGE
    const name = f.target('settings-name', 'input', dialog), city = f.target('settings-city', 'select', dialog); // CHANGE
    const units = f.target('settings-units', 'select', dialog), width = f.target('settings-bed-width', 'input', dialog), length = f.target('settings-bed-length', 'input', dialog), save = f.target('settings-save', 'button', dialog); // CHANGE
    const highlighted = field => field.classList.contains('trellis-quickstart-target'); // NEW
    name.value = 'My value'; await f.flush(); // CHANGE
    assert.equal(f.w.document.querySelector('.trellis-quickstart-card').parentNode, f.w.document.body); assert.ok(f.api.getCompanion(dialog)); // CHANGE
    assert.ok(highlighted(name)); assert.equal(highlighted(city), false); assert.match(f.text(), /Settings separates the shared project location/); // CHANGE
    f.press('Next'); await f.flush(); assert.ok(highlighted(city)); assert.equal(highlighted(name), false); // CHANGE
    f.press('Next'); await f.flush(); assert.ok(highlighted(units) && highlighted(width) && highlighted(length)); // CHANGE
    f.press('Back'); f.press('Back'); await f.flush(); assert.ok(highlighted(name)); assert.equal(name.value, 'My value'); // CHANGE
    assert.doesNotMatch(f.text(), /Settings separates the shared project location/); // CHANGE
    const positions = f.state().progress.positions; delete positions.settingsGroup; positions.settings = 99; // CHANGE
    f.api.refresh(); await f.flush(); assert.ok(highlighted(save)); assert.equal(positions.settingsGroup, 'settings-save'); // CHANGE
}); // CHANGE

test('self-use and sales resolve their own existing planner fields', async () => { // NEW
    const f = fixture(); await start(f); f.select(f.garden); await stage(f, 'plan');
    const dialog = f.w.document.createElement('div'); dialog.dataset.quickstartSurface = 'plan'; dialog.dataset.quickstartGarden = f.garden.id; f.w.document.body.appendChild(dialog);
    const self = f.w.document.createElement('input'); self.setAttribute('data-year-plan-field', 'qty'); self.setAttribute('data-year-plan-self-line-id', 'self-line'); dialog.appendChild(self);
    const sales = self.cloneNode(); sales.removeAttribute('data-year-plan-self-line-id'); sales.setAttribute('data-year-plan-demand-line-id', 'sales-line'); dialog.appendChild(sales);
    dialog.__trellisQuickstartView = { getDemandLines: route => [{ id: route === 'sales' ? 'sales-line' : 'self-line', cropId: '' }], showFields() {} }; // NEW
    f.state().progress.positions.plan = 10; f.api.refresh(); await f.flush(); assert.ok(self.classList.contains('trellis-quickstart-target'));
    f.choose('Planning for', 'sales'); await f.flush(); f.state().progress.positions.planGroup = 'demand-values'; f.api.refresh(); await f.flush(); assert.ok(sales.classList.contains('trellis-quickstart-target')); assert.equal(self.classList.contains('trellis-quickstart-target'), false); // CHANGE
});

test('optional skips and success records are independent across gardens and years', async () => { // NEW
    const f = fixture(); await start(f); await stage(f, 'people'); f.press('Skip for now'); await f.flush(); assert.equal(f.state().progress.skipped.people, true); assert.equal(f.state().progress.skipped.community, undefined);
    const other = f.cell('other', { garden_module: '1', garden_name: 'Other' }, f.parent); f.api.refresh(); await f.flush();
    f.choose('Garden', other.id); await f.flush(); assert.equal(f.state().progress.skipped.people, undefined);
    f.choose('Garden', f.garden.id); await f.flush(); assert.equal(f.state().progress.skipped.people, true);
    const token = f.api.capture(); f.choose('Year', String(f.state().progress.year + 1)); await f.flush(); f.api.record('community', token); assert.equal(f.state().progress.successes.community, undefined);
});

test('identity changes reject stale callbacks and isolate suppression across diagrams', async () => { // NEW
    const f = fixture(); f.dashboard(); await f.flush(); f.tipPress('Hide tips'); await f.flush(); f.open(); await f.flush(); assert.equal(f.state().offering, false); // CHANGE
    f.api.show(); await f.flush(); const token = f.api.capture(); f.user({ id: 'u2', portableIdentityId: 'bob' }); f.open(); await f.flush(); assert.equal(f.state().offering, true);
    f.api.record('community', token); assert.equal(f.state().progress.successes.community, undefined);
    f.user({ id: 'u1', portableIdentityId: 'alice' }); f.parent.value.setAttribute('trellis_users_diagram_id', 'diagram-b'); f.open(); await f.flush(); assert.equal(f.state().offering, false);
    f.api.show(); await f.flush(); assert.equal(f.state().active, true);
});

test('ordinary dismissal reoffers, completion suppresses, and manual launch still works', async () => { // NEW
    const f = fixture(); await start(f); f.press('Close'); f.open(); await f.flush(); assert.equal(f.state().offering, true);
    await start(f); const year = f.state().progress.year; f.cell('bed', { garden_bed: '1' }, f.garden); f.cell('planting', { tiler_group: '1', allocation_source: 'year_plan', allocation_year: year, allocation_plan_crop_id: 'crop' }, f.garden); f.plan(samplePlan(year)); await f.flush();
    const lesson = await successionLesson(f); await lesson.complete(); // NEW: creator completion includes the verified succession exercise.
    for (const key of ['irrigation', 'people', 'community']) { await stage(f, key); f.press('Skip for now'); await f.flush(); }
    const finish = [...f.w.document.querySelectorAll('button')].find(node => node.textContent === 'Finish'); assert.equal(finish.disabled, false); finish.click(); f.open(); await f.flush(); assert.equal(f.state().offering, false);
    f.api.show(); await f.flush(); assert.equal(f.state().active, true);
});

test('invitees acknowledge missing content without modifying the diagram', async () => { // CHANGE
    const f = fixture({ empty: true }); await start(f); f.choose('Journey', 'invitee'); await f.flush(); assert.equal(f.state().completion.access, true); // CHANGE
    f.press('Continue without a garden'); await f.flush(); assert.match(f.text(), /no saved plan/); // CHANGE
    f.press('Continue without a year plan'); await f.flush(); assert.match(f.text(), /no allocated plantings/); // CHANGE
    f.press('Continue without plantings'); await f.flush(); assert.equal(f.state().progress.stage, 'finish'); // CHANGE
    assert.equal(f.state().completion['view-plantings'], true); assert.equal(f.parent.children.length, 0); // CHANGE
}); // CHANGE

test('corrupt progress is recoverable and failed storage reports session-only progress', async () => { // NEW
    const f=fixture({storage:{'trellis.quickstart.v1:identity:alice':'{broken'}}); await start(f); assert.doesNotMatch(f.text(),/cannot be restored/); // CHANGE: retired progress keys are ignored.
    Object.defineProperty(Object.getPrototypeOf(f.w.localStorage), 'setItem', { value() { throw new Error('full'); } }); // NEW
    f.press('Collapse'); await f.flush(); f.press('Expand'); await f.flush(); assert.match(f.text(), /could not be saved/); // CHANGE
});

test('walkthrough follows irrigation design, the Member Hub invitation and its Project menu fallback', async () => {
    const f = fixture();
    await start(f);
    f.select(f.garden);
    const design = f.target('irrigation'), hub = f.target('member-hub');
    await stage(f, 'irrigation');
    assert.match(f.text(), /Enter Irrigation Design Mode/);
    assert.ok(design.classList.contains('trellis-quickstart-target'));
    await stage(f, 'people');
    assert.match(f.text(), /Open Member Hub and choose Share selected areas/);
    assert.ok(hub.classList.contains('trellis-quickstart-target'));
    const panel = f.w.document.createElement('section');
    panel.className = 'trellis-member-hub';
    panel.dataset.quickstartSection = 'accounts';
    const share = f.target('share', 'button', panel);
    f.w.document.body.append(panel);
    await f.flush();
    assert.ok(share.classList.contains('trellis-quickstart-target'));
    panel.remove();
    hub.remove();
    await f.flush();
    assert.match(f.text(), /In Project, open Sharing and Sync and choose Share selected areas/);
});

test('irrigation can highlight source and bed cells before their contextual controls exist', async () => { // NEW
    const f = fixture(); await start(f); f.select(f.garden); await stage(f, 'irrigation');
    const bed = f.cell('bed', { garden_bed: '1' }, f.garden), sourceCell = f.cell('source', { irrigation_assembly_type: 'source' }, f.garden);
    const hud = f.w.document.createElement('div'); hud.dataset.quickstartSurface = 'irrigation'; hud.dataset.quickstartGarden = f.garden.id; f.w.document.body.appendChild(hud); await f.flush();
    assert.equal(f.highlighted(), sourceCell); assert.match(f.text(), /source with a compatible connector/);
    f.press('Next'); await f.flush(); assert.equal(f.highlighted(), bed); assert.match(f.text(), /Configure the bed/);
    f.press('Next'); await f.flush(); assert.match(f.text(), /Complete the previous action/);
});

test('collapsed gardens have an explicit expansion action and suppression survives a new window', async () => { // NEW
    const f = fixture(); await start(f); f.select(f.garden); f.graph.isCellCollapsed = () => true; let expanded = false;
    f.graph.foldCells = (collapse, recurse, cells) => { assert.equal(collapse, false); assert.equal(cells[0], f.garden); expanded = true; };
    await stage(f, 'layout'); assert.match(f.text(), /Expand this garden module/); f.press('Expand garden'); assert.equal(expanded, true);
    f.api.close(); f.open(); f.dashboard(); await f.flush(); f.tipPress('Hide tips'); // CHANGE
    const storage = Object.fromEntries(Object.keys(f.w.localStorage).map(key => [key, f.w.localStorage.getItem(key)]));
    const next = fixture({ storage }); await next.flush(); assert.equal(next.state().offering, false); next.api.show(); await next.flush(); assert.equal(next.state().active, true);
});

test('eight groups highlight related editable fields and freely navigate without modifying values', async () => { // NEW
    const f = fixture(), p = await planner(f); p.variety.value = 'Keep me'; // NEW
    assert.match(f.text(), /Step 1 of 8/); f.press('Next'); await f.flush(); // NEW
    assert.match(f.text(), /Step 2 of 8/); assert.ok(p.variety.classList.contains('trellis-quickstart-target')); assert.ok(p.method.classList.contains('trellis-quickstart-target')); assert.equal(p.other.classList.contains('trellis-quickstart-target'), false); // NEW
    p.from.disabled = p.to.disabled = true; f.press('Next'); await f.flush(); // NEW
    assert.match(f.text(), /Step 3 of 8/); assert.ok(p.source.classList.contains('trellis-quickstart-target')); assert.equal(p.from.classList.contains('trellis-quickstart-target'), false); assert.equal(p.method.classList.contains('trellis-quickstart-target'), false); // NEW
    p.from.disabled = p.to.disabled = false; f.api.refresh(); await f.flush(); assert.ok(p.from.classList.contains('trellis-quickstart-target')); assert.ok(p.to.classList.contains('trellis-quickstart-target')); // NEW
    for (let index = 4; index <= 8; index++) { f.press('Next'); await f.flush(); assert.match(f.text(), new RegExp('Step ' + index + ' of 8')); } // NEW
    assert.equal(p.variety.value, 'Keep me'); f.press('Back'); await f.flush(); assert.match(f.text(), /Step 7 of 8/); // CHANGE
    const button = f.w.document.querySelector('[aria-controls="trellis-quickstart-body"]'); f.press('Collapse'); await f.flush(); // NEW
    assert.equal(button.textContent, 'Expand'); assert.equal(button.getAttribute('aria-expanded'), 'false'); assert.equal(f.w.document.querySelectorAll('.trellis-quickstart-target').length, 0); // NEW
    f.press('Expand'); await f.flush(); assert.equal(button.getAttribute('aria-expanded'), 'true'); assert.match(f.text(), /Step 7 of 8/); // CHANGE
}); // NEW

test('demand groups follow one matching focused line across rerenders and isolate crop and route', async () => { // NEW
    const f = fixture(), p = await planner(f); await p.group('demand-values'); // NEW
    const targets = () => [...p.node.querySelectorAll('.trellis-quickstart-target')]; // NEW
    assert.equal(targets().length, 6); assert.ok(targets().every(node => node.dataset.yearPlanSelfLineId === 'self-one')); // NEW
    p.node.querySelector('[data-year-plan-self-line-id="self-two"][data-year-plan-field="qty"]').focus(); await f.flush(); // NEW
    assert.ok(targets().every(node => node.dataset.yearPlanSelfLineId === 'self-two')); // NEW
    const old = p.node.querySelector('[data-year-plan-self-line-id="self-two"][data-year-plan-field="qty"]'), replacement = old.cloneNode(); old.replaceWith(replacement); f.api.refresh(); await f.flush(); assert.ok(replacement.classList.contains('trellis-quickstart-target')); // NEW
    p.node.querySelector('[data-year-plan-self-line-id="self-other"][data-year-plan-field="qty"]').focus(); await f.flush(); assert.ok(targets().every(node => node.dataset.yearPlanSelfLineId === 'self-two')); // NEW
    p.node.dataset.quickstartCrop = 'crop-two'; await f.flush(); assert.ok(targets().every(node => node.dataset.yearPlanSelfLineId === 'self-other')); // NEW
    p.node.dataset.quickstartCrop = 'crop-one'; f.choose('Planning for', 'sales'); await f.flush(); await p.group('demand-values'); // NEW
    assert.equal(targets().length, 6); assert.ok(targets().every(node => node.dataset.yearPlanDemandLineId === 'sales-one')); // NEW
    p.lines.sales.length = 0; f.api.refresh(); await f.flush(); assert.match(f.text(), /use Manage packages/); assert.equal(targets().length, 0); // NEW
}); // NEW

test('Show fields requests the current group and line; nested picker cancellation preserves the group', async () => { // NEW
    const f = fixture(), p = await planner(f); await p.group('demand-values'); // NEW
    f.press('Show fields'); await f.flush(); assert.deepEqual(p.shown[0], ['demand-values', 'self', 'self-one']); // NEW
    const picker = companionWorkflow(f, 'package-picker', { left: 300, top: 80, width: 500, height: 300 }); Object.assign(picker.node.dataset, { quickstartGarden: f.garden.id }); // NEW
    f.target('plan-package-apply', 'button', picker.node).disabled = true; f.target('plan-package-add', 'button', picker.node); await f.flush(); assert.match(f.text(), /Choose Add beside a package/); // NEW
    assert.equal(f.w.document.querySelectorAll('[data-year-plan-field].trellis-quickstart-target').length, 0); // NEW
    picker.node.remove(); await f.flush(); assert.match(f.text(), /Step 6 of 8/); assert.doesNotMatch(f.text(), /In Year Planner/); // NEW
}); // NEW

test('live guidance updates retain focused controls and replace their actions exactly once', async () => { // NEW
    const f = fixture(), p = await planner(f); // NEW
    const doc = f.w.document; // NEW
    const route = doc.querySelector('[aria-label="Planning for"]'); // NEW
    const next = doc.querySelector('[data-quickstart-focus="button:Next"]'); // NEW
    const showFields = doc.querySelector('[data-quickstart-focus="button:Show fields"]'); // NEW
    const prompt = doc.querySelector('.trellis-quickstart-card [aria-live="polite"]'); // NEW
    const initialPrompt = prompt.textContent, option = route.options[1]; // NEW
    route.focus(); // NEW
    p.node.after(doc.createElement('span')); // NEW: unrelated siblings must not detach the dialog companion.
    await p.group('demand-values'); // NEW
    assert.equal(doc.activeElement, route); // NEW
    assert.equal(route.options[1], option); // NEW
    assert.equal(doc.querySelector('[data-quickstart-focus="button:Next"]'), next); // NEW
    assert.equal(doc.querySelector('[data-quickstart-focus="button:Show fields"]'), showFields); // NEW
    assert.equal(doc.querySelector('.trellis-quickstart-card [aria-live="polite"]'), prompt); // NEW
    assert.notEqual(prompt.textContent, initialPrompt); // NEW
    f.api.refresh(); await f.flush(); // CHANGE
    showFields.click(); await f.flush(); // NEW
    assert.deepEqual(p.shown, [['demand-values', 'self', 'self-one']]); // NEW
    next.click(); await f.flush(); // NEW
    assert.equal(f.state().progress.positions.planGroup, 'review'); // NEW
}); // NEW

test('Garden search excludes the prompt and preserves Quickstart progress until commit', async () => {
    const f = fixture();
    await start(f);
    const d = f.w.document, trigger = () => d.querySelector('.trellis-garden-source');
    const search = () => d.querySelector('.trellis-garden-sources input');
    const key = key => d.activeElement.dispatchEvent(new f.w.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    for (const name of ['Tomatoes', 'East', 'Asparagus', 'West']) f.cell(name, { garden_module: '1', garden_name: name }, f.parent);
    f.model.emit('change'); await f.flush();
    const before = JSON.stringify(f.state().progress);
    trigger().click();
    assert.equal(search(), null);
    key('Escape');
    f.cell('other', { garden_module: '1', garden_name: 'Asparagus beds' }, f.parent);
    f.model.emit('change'); await f.flush();
    trigger().click();
    search().value = 'aspar';
    search().dispatchEvent(new f.w.Event('input', { bubbles: true }));
    f.api.refresh(); await f.flush();
    assert.equal(search().value, 'aspar');
    key('ArrowDown'); key('Tab');
    assert.equal(d.activeElement, trigger());
    assert.equal(JSON.stringify(f.state().progress), before);
    trigger().click();
    search().value = 'asparagus beds';
    search().dispatchEvent(new f.w.Event('input', { bubbles: true }));
    key('Enter'); await f.flush();
    assert.equal(f.state().progress.gardenId, 'other');
    assert.equal(f.state().progress.year, JSON.parse(before).year);
});
test('changing the garden list keeps the mounted select and its valid binding', async () => { // NEW
    const f = fixture(); await start(f); // NEW
    const select = f.w.document.querySelector('[aria-label="Garden"]'); // NEW
    select.focus(); // NEW
    const secondGarden = f.cell('garden-b', { garden_module: '1', garden_name: 'Pear garden' }, f.parent); // NEW
    f.model.emit('change'); await f.flush(); // NEW
    assert.equal(f.w.document.activeElement, select); // NEW
    assert.equal(select.value, f.garden.id); // NEW
    assert.deepEqual([...select.options].map(option => option.value), ['', f.garden.id, secondGarden.id]); // NEW
    f.choose('Garden', secondGarden.id); await f.flush(); // NEW
    assert.equal(f.state().progress.gardenId, secondGarden.id); // NEW
}); // NEW

test('pickers keep manual group navigation and only a committed plan advances the stage', async () => { // CHANGE
    const f = fixture(); f.cell('bed', { garden_bed: '1' }, f.garden); // CHANGE
    const p = await planner(f), close = f.target('mode-close', 'button', p.node); // CHANGE
    f.api.recordPlanAction('crops-applied', f.api.capture()); await f.flush(); assert.match(f.text(), /Step 1 of 8/); // CHANGE
    await p.group('demand-setup'); f.api.recordPlanAction('demand-added', f.api.capture()); await f.flush(); assert.match(f.text(), /Step 5 of 8/); // CHANGE
    await p.group('save'); f.api.recordPlanAction('plan-committed', f.api.capture()); await f.flush(); assert.equal(f.state().progress.stage, 'plan'); // CHANGE
    f.plan(samplePlan(f.state().progress.year)); await f.flush(); assert.equal(f.state().progress.stage, 'allocation'); // CHANGE
    assert.ok(close.classList.contains('trellis-quickstart-target')); assert.ok(p.node.isConnected); // NEW
    p.node.remove(); await f.flush(); assert.match(f.text(), /Choose Allocate/); // NEW
    const { node: allocate } = companionWorkflow(f, 'allocation', { left: 200, top: 40, width: 350, height: 500 }); // NEW
    const week = f.target('allocation-week', 'select', allocate), crop = f.target('allocation-crop', 'select', allocate); // NEW
    const closeAllocation = f.target('mode-close', 'button', allocate); // NEW
    await f.flush(); assert.ok(week.classList.contains('trellis-quickstart-target') && crop.classList.contains('trellis-quickstart-target')); // NEW
    f.cell('preview', { tiler_group: '1' }, f.garden); f.model.emit('change'); await f.flush(); assert.equal(f.state().progress.stage, 'allocation'); // NEW
    f.cell('planting', { tiler_group: '1', allocation_source: 'year_plan', allocation_year: f.state().progress.year, allocation_plan_crop_id: 'crop' }, f.garden); // NEW
    f.model.emit('change'); await f.flush(); assert.equal(f.state().progress.stage, 'manual-succession'); // CHANGE
    assert.ok(closeAllocation.classList.contains('trellis-quickstart-target')); allocate.remove(); await f.flush(); // NEW
}); // CHANGE

test('creator advances after saved settings, a bed and committed irrigation without forcing a mode to close', async () => { // NEW
    const f = fixture(); f.garden.value.removeAttribute('city_id'); f.select(f.garden); await start(f); // NEW
    assert.equal(f.state().progress.stage, 'settings'); // NEW
    f.garden.value.setAttribute('city_id', '1'); f.model.emit('change'); await f.flush(); assert.equal(f.state().progress.stage, 'layout'); // NEW
    const bed = f.cell('bed', { garden_bed: '1' }, f.garden); f.model.emit('change'); await f.flush(); assert.equal(f.state().progress.stage, 'irrigation'); // NEW
    const { node: hud } = companionWorkflow(f, 'irrigation', { left: 200, top: 40, width: 350, height: 500 }); // NEW
    const exit = f.target('mode-close', 'button', hud), analysis = f.target('irrigation-analysis', 'button', hud); // NEW
    let connected = false; f.graph.__trellisIrrigationPlanner = { hasConnectedBed: garden => garden === f.garden && connected }; // NEW
    connected = true; f.model.emit('change'); await f.flush(); assert.equal(f.state().progress.stage, 'plan'); // NEW
    assert.match(f.text(), /Your bed is connected/); assert.ok(exit.classList.contains('trellis-quickstart-target')); assert.ok(analysis.classList.contains('trellis-quickstart-target')); // NEW
    assert.ok(hud.isConnected); hud.remove(); await f.flush(); assert.match(f.text(), /Choose Plan/); // NEW
    f.garden.children.splice(f.garden.children.indexOf(bed), 1); f.model.emit('change'); await f.flush(); // NEW
    assert.equal(f.state().completion.layout, false); assert.equal(f.state().progress.stage, 'plan'); // NEW
    f.api.show(); await f.flush(); assert.equal(f.state().progress.stage, 'layout'); // NEW
    f.garden.children.push(bed); f.model.emit('change'); await f.flush(); assert.equal(f.state().progress.stage, 'plan'); // NEW
    await stage(f, 'layout'); assert.equal(f.state().progress.stage, 'layout'); f.press('Resume walkthrough'); await f.flush(); assert.equal(f.state().progress.stage, 'plan'); // NEW
}); // NEW

test('verified project opening carries the invitee into garden and plan orientation', async () => { // NEW
    const f = fixture(); await start(f); f.choose('Journey', 'invitee'); await f.flush(); await stage(f, 'access'); // NEW
    const capture = f.api.beginProjectJoin('C:/gardens/joined.drawio', 'request'); assert.ok(capture); // NEW
    f.parent.value.setAttribute('trellis_users_diagram_id', 'joined-diagram'); f.model.emit('change'); // NEW
    f.file({ getTitle: () => 'Joined garden', fileObject: { path: 'C:/gardens/joined.drawio' } }); await f.flush(); // NEW
    assert.equal(f.state().active, true); assert.equal(f.state().completion.access, false); // NEW
    f.api.endProjectJoin({ ...capture }, true); await f.flush(); assert.equal(f.state().progress.stage, 'access'); // NEW
    f.api.endProjectJoin(capture, true); await f.flush(); assert.equal(f.state().progress.stage, 'orientation'); // NEW
    f.plan(samplePlan(f.state().progress.year)); f.target('plan'); f.select(f.garden); await f.flush(); // NEW
    assert.equal(f.state().progress.stage, 'view-plan'); // NEW
    const year = f.state().progress.year, { node: plan } = companionWorkflow(f, 'plan', { left: 200, top: 40, width: 350, height: 500 }); // NEW
    Object.assign(plan.dataset, { quickstartGarden: f.garden.id, quickstartYear: String(year + 1) }); // NEW
    await f.flush(); assert.equal(f.state().completion['view-plan'], false); // NEW
    plan.dataset.quickstartYear = String(year); const close = f.target('mode-close', 'button', plan); await f.flush(); // NEW
    assert.equal(f.state().progress.stage, 'view-plantings'); assert.match(f.text(), /This is the saved year plan/); assert.ok(close.classList.contains('trellis-quickstart-target')); // NEW
    plan.remove(); await f.flush(); f.press('Continue without plantings'); await f.flush(); assert.equal(f.state().progress.stage, 'finish'); // NEW
}); // NEW

test('legacy field positions migrate to stable groups for self-use and inserted sales steps', async () => { // NEW
    const f = fixture(), p = await planner(f); // NEW
    for (const [route, index, expected] of [['self', 2, 'growing'], ['self', 5, 'harvest'], ['self', 8, 'demand-setup'], ['self', 10, 'demand-values'], ['self', 16, 'save'], ['sales', 8, 'demand-setup'], ['sales', 11, 'demand-setup'], ['sales', 13, 'demand-values'], ['sales', 18, 'review'], ['sales', 19, 'save']]) { // NEW
        const progress = f.state().progress; progress.demand = route; progress.positions.plan = index; delete progress.positions.planGroup; f.api.refresh(); await f.flush(); assert.equal(progress.positions.planGroup, expected, route + ':' + index); // NEW
    } // NEW
    p.node.remove(); f.api.close(); f.api.show(); await f.flush(); assert.equal(f.state().progress.stage, 'layout'); await stage(f, 'plan'); f.w.document.body.appendChild(p.node); await f.flush(); assert.match(f.text(), /Step 8 of 8/); // NEW
}); // NEW

test('planner defaults to bottom left, follows viewport and card size, preserves manual offsets and avoids every target', async () => { // NEW
    const f = fixture(), p = await planner(f), view = floatingCard(f); await f.flush(); // NEW
    assert.deepEqual(view.position(), { x: 16, y: f.w.innerHeight - view.card.getBoundingClientRect().height - 16 }); // NEW
    f.w.innerHeight = 680; f.w.dispatchEvent(new f.w.Event('resize')); await f.flush(); assert.equal(view.position().y, 680 - view.card.getBoundingClientRect().height - 16); // NEW
    const original = view.card.getBoundingClientRect; view.card.getBoundingClientRect = () => ({ ...original(), height: 200 }); f.api.refresh(); await f.flush(); assert.equal(view.position().y, 464); // NEW
    const blocker = p.node.querySelector('[data-trellis-quickstart="plan-add-crops"]'); blocker.getBoundingClientRect = () => ({ left: 16, top: 464, right: 120, bottom: 490, width: 104, height: 26 }); f.api.refresh(); await f.flush(); assert.notDeepEqual(view.position(), { x: 16, y: 464 }); assert.equal(f.state().preferences.workflowPositions.plan, undefined); // NEW
    blocker.getBoundingClientRect = () => ({ width: 0, height: 0 }); f.api.refresh(); await f.flush(); assert.deepEqual(view.position(), { x: 16, y: 464 }); // NEW
    view.handle.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); await f.flush(); const saved = { ...f.state().preferences.workflowPositions.plan }; // NEW
    f.api.close(); f.api.show(); await f.flush(); assert.equal(view.position().x, 200 + saved.x); // NEW
}); // NEW

test('read aloud deduplicates renders, follows context, replays and cancels on collapse, close and identity change', async () => { // NEW
    const f = fixture(), p = await planner(f), spoken = []; let cancelled = 0; // NEW
    f.w.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } }; f.w.speechSynthesis = { speak: item => spoken.push(item), cancel: () => cancelled++ }; // NEW
    assert.equal(f.w.document.querySelector('[data-quickstart-focus="read-aloud"]').checked, false); // NEW
    f.w.document.querySelector('[data-quickstart-focus="read-aloud"]').click(); await f.flush(); assert.equal(spoken.length, 1); // NEW
    p.method.value = 'direct'; f.api.refresh(); await f.flush(); assert.equal(spoken.length, 1); // NEW
    f.press('Read again'); await f.flush(); assert.equal(spoken.length, 2); f.press('Next'); await f.flush(); assert.equal(spoken.length, 3); // NEW
    f.press('Collapse'); await f.flush(); assert.ok(cancelled >= 3); const before = spoken.length; f.api.refresh(); await f.flush(); assert.equal(spoken.length, before); // NEW
    f.press('Expand'); await f.flush(); assert.equal(spoken.length, before + 1); // NEW
    const oldError = spoken.at(-1).onerror; f.api.close(); oldError(); await f.flush(); assert.equal(f.w.document.querySelector('.trellis-quickstart-card'), null); // CHANGE: invoke a captured native callback after resource cleanup.
    f.api.show(); await f.flush(); assert.equal(f.state().preferences.readAloud, true); const afterShow = spoken.length; f.user({ id: 'bob', portableIdentityId: 'bob' }); await f.flush(); f.api.show(); await f.flush(); assert.equal(spoken.length, afterShow); assert.equal(f.w.document.querySelector('[data-quickstart-focus="read-aloud"]').checked, false); // NEW
}); // NEW

test('mode introductions play before the instruction and stop with the old prompt', async () => { // NEW
    const f = fixture(); await planner(f); // NEW
    const requests = []; f.w.TrellisNarration = { play: request => requests.push(request), stop() {} }; // NEW
    const read = f.w.document.querySelector('[data-quickstart-focus="read-aloud"]'); // NEW
    read.checked = true; read.dispatchEvent(new f.w.Event('change')); await f.flush(); // NEW
    assert.match(requests[0].text, /^In Year Planner/); // NEW
    requests[0].onEnd(); assert.match(requests[1].text, /^The planning year/); // NEW
    f.press('Next'); await f.flush(); // NEW
    assert.match(requests[2].text, /^Growing method/); // NEW
    requests[1].onEnd(); assert.equal(requests.length, 3); // NEW
}); // NEW

test('unavailable and failing speech retain usable text guidance without retry loops', async () => { // NEW
    const f = fixture(); await start(f); f.w.document.querySelector('[data-quickstart-focus="read-aloud"]').click(); await f.flush(); // NEW
    assert.match(f.text(), /Read aloud is unavailable/); f.api.refresh(); await f.flush(); assert.match(f.text(), /Read aloud is unavailable/); // NEW
    const spoken = []; f.w.SpeechSynthesisUtterance = class {}; f.w.speechSynthesis = { speak: item => spoken.push(item), cancel() {} }; // NEW
    f.press('Read again'); await f.flush(); assert.equal(spoken.length, 1); spoken[0].onerror(); await f.flush(); assert.equal(spoken.length, 1); assert.match(f.text(), /written instructions/); // NEW
    f.w.document.querySelector('[data-quickstart-focus="read-aloud"]').click(); await f.flush(); assert.equal(f.state().preferences.readAloud, false); assert.doesNotMatch(f.text(), /Read aloud is unavailable/); // NEW
}); // NEW

/** Form groups are tested through the same guide controls used by native workflows. */ // NEW
test('irrigation source groups retain typing and restore the parent step after the form closes', async () => { // NEW
    const f = fixture(); await start(f); await stage(f, 'irrigation'); // NEW
    const { node: hud } = companionWorkflow(f, 'irrigation', { left: 200, top: 50, width: 500, height: 500 }); // NEW
    const form = f.w.document.createElement('div'); form.dataset.quickstartForm = 'source-create'; hud.appendChild(form); // NEW
    const controls = Object.fromEntries(['label', 'connector', 'size', 'flow', 'pressure', 'commit'].map(key => [key, f.target('source-' + key, key === 'commit' ? 'button' : 'input', form)])); // NEW
    await f.flush(); const focused = () => [...form.querySelectorAll('.trellis-quickstart-target')]; // NEW
    assert.deepEqual(focused(), [controls.label, controls.connector, controls.size]); // NEW
    const requests = []; f.w.TrellisNarration = { play: request => requests.push(request), stop() {} }; // NEW
    f.press('Next'); await f.flush(); assert.deepEqual(focused(), [controls.flow, controls.pressure, controls.commit]); // NEW
    const toggle = f.w.document.querySelector('[data-quickstart-focus="read-aloud"]'); toggle.checked = true; toggle.dispatchEvent(new f.w.Event('change')); await f.flush(); // NEW
    const readings = requests.length; controls.flow.value = '7.5'; controls.flow.focus(); controls.flow.dispatchEvent(new f.w.Event('input', { bubbles: true })); await f.flush(); // NEW
    assert.equal(requests.length, readings); assert.equal(f.w.document.activeElement, controls.flow); // NEW
    f.press('Back'); await f.flush(); assert.equal(controls.flow.value, '7.5'); // NEW
    form.remove(); await f.flush(); assert.equal(f.state().progress.positions.irrigationGroup, 'irrigation-source'); // NEW
    assert.match(f.text(), /source with a compatible connector/); // NEW
    f.state().progress.positions.irrigation = 2; delete f.state().progress.positions.irrigationGroup; f.api.refresh(); await f.flush(); // NEW
    assert.equal(f.state().progress.positions.irrigationGroup, 'irrigation-connect'); // NEW
}); // NEW

test('locked sources and native bed corrections highlight applicable controls without changing values', async () => { // NEW
    const f = fixture(); await start(f); await stage(f, 'irrigation'); // NEW
    const { node: hud } = companionWorkflow(f, 'irrigation', { left: 200, top: 50, width: 500, height: 500 }); // NEW
    const form = f.w.document.createElement('div'); form.dataset.quickstartForm = 'source-edit'; hud.appendChild(form); // NEW
    for (const key of ['connector', 'size']) f.target('source-' + key, 'select', form).disabled = true; // NEW
    await f.flush(); assert.match(f.text(), /connector and size are locked/); assert.doesNotMatch(f.text(), /Complete the previous action/); // NEW
    form.remove(); // NEW
    const bed = f.w.document.createElement('div'); bed.dataset.quickstartForm = 'bed-setup'; hud.appendChild(bed); // NEW
    const controls = Object.fromEntries(['orientation', 'rows', 'rowSpacing', 'spacing', 'inletPart', 'rowPart', 'rowEndCapPart', 'summary'].map(key => [key, f.target('bed-' + key, 'input', bed)])); // NEW
    let corrections = ['bed-rowEndCapPart', 'bed-summary']; bed.__trellisQuickstartView = { getRequiredFields: () => corrections }; // NEW
    await f.flush(); f.press('Next'); await f.flush(); f.press('Next'); await f.flush(); // NEW
    assert.ok(controls.rowEndCapPart.classList.contains('trellis-quickstart-target')); assert.match(f.text(), /Step 3 of 3/); // NEW
    controls.rowEndCapPart.value = 'cap'; corrections = []; controls.rowEndCapPart.dispatchEvent(new f.w.Event('change', { bubbles: true })); await f.flush(); // NEW
    assert.match(f.text(), /Step 2 of 2/); assert.equal(f.state().progress.positions['bed-setupGroup'], 'bed-supply'); assert.equal(controls.rowEndCapPart.value, 'cap'); // NEW
}); // NEW

test('person sharing groups recipient and access while optional coordination follows visibility', async () => { // NEW
    const f = fixture(); await start(f); await stage(f, 'people'); // NEW
    const { node: form } = companionWorkflow(f, 'share', { left: 200, top: 50, width: 500, height: 500 }); form.dataset.quickstartForm = 'share-invite'; // NEW
    const recipient = f.target('share-create', 'input', form), role = f.target('share-role', 'fieldset', form), coordination = f.target('share-coordination', 'input', form), areas = f.target('share-areas', 'section', form), submit = f.target('share-submit', 'button', form); // NEW
    coordination.hidden = true; areas.hidden = true; await f.flush(); assert.ok(recipient.classList.contains('trellis-quickstart-target')); // NEW
    recipient.value = 'friend@example.test'; f.press('Next'); await f.flush(); assert.ok(role.classList.contains('trellis-quickstart-target') && submit.classList.contains('trellis-quickstart-target')); // NEW
    assert.doesNotMatch(f.text(), /Approved computers can support sharing/); // NEW
    f.w.Trellis.users = { ...f.w.Trellis.users, isProjectOwner: () => true };
    areas.hidden = false;
    await f.flush();
    assert.match(f.text(), /Invitations leave ownership unchanged/);
    f.w.Trellis.users.isProjectOwner = () => false;
    coordination.hidden = false; areas.hidden = false; await f.flush(); assert.match(f.text(), /Approved computers can support sharing/); assert.ok(coordination.classList.contains('trellis-quickstart-target')); // NEW
    coordination.disabled = true; await f.flush(); assert.doesNotMatch(f.text(), /Approved computers can support sharing/); assert.equal(coordination.classList.contains('trellis-quickstart-target'), false); // NEW
    f.press('Back'); await f.flush(); assert.equal(recipient.value, 'friend@example.test'); assert.equal(f.state().completion.people, false); // NEW
}); // NEW

test('community forms guide their own fields and keep submission tied to the current project', async () => { // NEW
    const f = fixture(); await start(f); await stage(f, 'community'); // NEW
    const { node: projects } = companionWorkflow(f, 'projects', { left: 200, top: 50, width: 500, height: 500 }); // NEW
    const form = f.w.document.createElement('form'); form.dataset.quickstartForm = 'community-create'; projects.appendChild(form); // NEW
    const name = f.target('community-name', 'input', form), description = f.target('community-description', 'input', form), location = f.target('community-location', 'div', form), garden = f.target('community-garden', 'select', form); // CHANGE
    for (const key of ['diagram-a', '__new']) { const option = f.w.document.createElement('option'); option.value = key; garden.appendChild(option); } // NEW
    const newName = f.target('community-newName', 'input', form); newName.hidden = true; f.target('community-gardenDescription', 'input', form); f.target('community-submit', 'button', form); // NEW
    await f.flush(); assert.ok(name.classList.contains('trellis-quickstart-target') && description.classList.contains('trellis-quickstart-target') && location.classList.contains('trellis-quickstart-target')); assert.match(f.text(), /home city/); // CHANGE
    f.press('Next'); await f.flush(); assert.ok(garden.classList.contains('trellis-quickstart-target')); assert.doesNotMatch(f.text(), /Choose this walkthrough/); // NEW
    garden.value = '__new'; newName.hidden = false; garden.dispatchEvent(new f.w.Event('change', { bubbles: true })); await f.flush(); // NEW
    assert.match(f.text(), /name for the new garden/); assert.match(f.text(), /Choose this walkthrough/); // NEW
    name.value = 'Retained draft'; form.remove(); await f.flush(); assert.doesNotMatch(f.text(), /name for the new garden/); // NEW
    form.dataset.quickstartForm = 'community-admit'; projects.appendChild(form); garden.value = 'diagram-a'; newName.hidden = true; await f.flush(); // NEW
    assert.match(f.text(), /requesting admission/); assert.equal(name.classList.contains('trellis-quickstart-target'), false); assert.equal(name.value, 'Retained draft'); // NEW
}); // NEW

test('invitee request and approval groups include visible optional fields and preserve their positions', async () => { // NEW
    const f = fixture(); await start(f); f.choose('Journey', 'invitee'); await f.flush(); await stage(f, 'access'); // NEW
    const { node: projects } = companionWorkflow(f, 'projects', { left: 200, top: 50, width: 500, height: 500 }); // NEW
    const guide = f.w.document.createElement('div'); Object.assign(guide.dataset, { quickstartJoin: 'request', quickstartForm: 'join-request' }); projects.appendChild(guide); // NEW
    const details = f.target('join-details', 'div', guide), name = f.target('join-name', 'input', guide), sender = f.target('join-sender', 'input', guide), submit = f.target('join-request', 'button', guide); // NEW
    await f.flush(); assert.ok(details.classList.contains('trellis-quickstart-target') && name.classList.contains('trellis-quickstart-target')); // NEW
    f.press('Next'); await f.flush(); assert.ok(sender.classList.contains('trellis-quickstart-target') && submit.classList.contains('trellis-quickstart-target')); // NEW
    assert.match(f.text(), /Continue after reviewing the invitation/); f.press('Back'); await f.flush(); name.hidden = true; await f.flush(); assert.match(f.text(), /details for this computer/); // NEW
    Object.assign(guide.dataset, { quickstartJoin: 'waiting', quickstartForm: 'join-waiting' }); // NEW
    const check = f.target('join-progress', 'button', guide);
    await f.flush(); assert.ok(check.classList.contains('trellis-quickstart-target'));
    guide.dataset.quickstartJoin = 'ready'; guide.dataset.quickstartForm = ''; f.target('join-open', 'button', guide); await f.flush(); // NEW
    assert.match(f.text(), /Choose Open project/); assert.equal(check.classList.contains('trellis-quickstart-target'), false); // NEW
}); // NEW

/** These scenarios exercise incomplete personal learning, independently of legacy domain fixtures. */ // NEW
test('automatic section guides retain drafts, dismiss for a visit and reopen on a later visit', async () => { // NEW
    const f = fixture({ learning: true }); await f.flush(); const native = contextualSurface(f, 'accounts'); await f.flush(); // NEW
    assert.equal(f.state().section, 'accounts'); assert.equal(native.help(), null); assert.equal(native.draft.value, 'Unsaved native text'); // NEW
    f.api.close(); await f.flush(); assert.equal(f.state().section, null); native.draft.value += ' kept'; await f.flush(); assert.equal(f.state().section, null); // NEW
    native.owner.remove(); await f.flush(); f.w.document.body.append(native.owner); await f.flush(); assert.equal(f.state().section, 'accounts'); assert.equal(native.draft.value, 'Unsaved native text kept'); // NEW
}); // NEW

test('explanations wait for explicit navigation and finished guides remain accessible in Help', async () => {
    const f = fixture({ learning: true }); await f.flush(); const native = contextualSurface(f, 'accounts'); await f.flush();
    const saved = f.state().preferences.learning.accounts;
    f.tipPress('Details'); await f.readStep(); await f.flush();
    assert.equal(saved.completed['accounts:identity'], undefined);
    assert.match(f.tip().textContent, /Step 1 of 3/);
    f.tipPress('Next'); await f.flush(); assert.equal(saved.completed['accounts:identity'], true);
    f.tipPress('Back'); await f.flush(); assert.match(f.tip().textContent, /Step 1 of 3/);
    f.tipPress('Next'); f.tipPress('Next'); await f.flush();
    assert.equal(saved.finished, false); f.tipPress('Done'); await f.flush();
    assert.equal(saved.finished, true); assert.equal(f.tip(), null);
    native.owner.remove(); await f.flush(); f.w.document.body.append(native.owner); await f.flush();
    assert.equal(f.tip(), null);
    f.ui.actions.get('trellisQuickstart').funct(); await f.flush();
    assert.equal(f.state().section, 'accounts'); assert.match(f.text(), /Guide complete/);
}); // NEW

function learningSettings(f) { // NEW
    const native = contextualSurface(f, 'settings'), inputs = {}; // NEW
    for (const key of ['name', 'city', 'units', 'bed-width', 'bed-length']) { const input = f.target('settings-' + key, 'input', native.owner); input.required = true; input.value = 'valid'; inputs[key] = input; } // NEW
    inputs['bed-width'].type = 'number'; inputs['bed-width'].min = '1'; inputs['bed-width'].value = '80'; inputs['bed-length'].type = 'number'; inputs['bed-length'].min = '1'; inputs['bed-length'].value = '300'; // NEW
    const save = f.target('settings-save', 'button', native.owner); return { ...native, inputs, save }; // NEW
} // NEW

test('existing project data and restored focus do not earn personal task credit', async () => { // NEW
    const f = fixture({ learning: true }); await f.flush(); assert.equal(f.state().completion.settings, false); const native = learningSettings(f); await f.flush(); // NEW
    native.inputs.name.focus(); await f.flush(); assert.deepEqual(Object.keys(f.state().preferences.learning.settings.completed), []); // NEW
    f.tipPress('Details');
    f.interact(native.inputs.name); await f.flush(); assert.equal(f.state().preferences.learning.settings.completed['settings:settings-identity'], true);
    assert.match(f.tip().textContent, /Step 2 of 4/);
    f.interact(native.inputs.name); await f.flush(); assert.match(f.tip().textContent, /Step 2 of 4/);
}); // NEW

test('field groups require fresh visits to all controls and valid native values', async () => { // NEW
    const f = fixture({ learning: true }); await f.flush(); const native = learningSettings(f); await f.flush(); const saved = f.state().preferences.learning.settings; // NEW
    native.inputs['bed-length'].value = '0'; for (const key of ['units','bed-width','bed-length']) f.interact(native.inputs[key]); await f.flush(); assert.equal(saved.completed['settings:settings-dimensions'], undefined); // NEW
    native.inputs['bed-length'].value = '300'; f.interact(native.inputs['bed-length']); await f.flush(); assert.equal(saved.completed['settings:settings-dimensions'], true); // NEW
    assert.equal(saved.finished, false); assert.equal(native.inputs['bed-width'].value, '80'); // NEW
}); // NEW

test('successful final actions cannot bypass earlier incomplete tasks and stale operations cannot earn credit', async () => { // NEW
    const f = fixture({ learning: true }); await f.flush(); const native = learningSettings(f); await f.flush(); f.interact(native.save); await f.flush(); // NEW
    const stale = f.api.captureTask('settings-saved'); f.api.close(); native.open(); await f.flush(); f.api.completeTask(stale); assert.equal(f.state().preferences.learning.settings.completed['settings:settings-save'], undefined); // NEW
    f.interact(native.save); await f.flush(); f.api.completeTask(f.api.captureTask('settings-saved')); await f.flush(); const saved = f.state().preferences.learning.settings; assert.equal(saved.finished, false); assert.equal(saved.completed['settings:settings-save'], true); // NEW
    for (const input of Object.values(native.inputs)) { f.interact(input); await f.flush(); } // NEW
    assert.equal(saved.finished, true); assert.equal(f.state().completion.settings, true); // NEW
}); // NEW

test('dashboard tips follow committed garden work and resume when a dialog closes', async () => {
    const f = fixture({ learning: true }), controls = f.dashboard(); await f.flush();
    const year = f.state().progress.year;
    assert.equal(f.tip(), controls.nextElementSibling);
    f.cell('bed', { garden_bed: '1' }, f.garden); f.model.emit('change'); await f.flush();
    assert.match(f.tip().textContent, /Choose what to grow/);
    f.tipPress('Details'); f.tipPress('Back'); assert.match(f.tip().textContent, /Add your first/);
    f.tipPress('Next'); assert.match(f.tip().textContent, /Step 2 of 3/);
    const native = contextualSurface(f, 'allocation'); await f.flush();
    assert.equal(f.w.document.querySelectorAll('.trellis-quickstart-inline').length, 1);
    assert.equal(f.tip(), native.heading.nextElementSibling);
    native.owner.remove(); await f.flush();
    assert.equal(f.tip(), controls.nextElementSibling);
    assert.equal(f.tip().querySelector('.tq-toggle').getAttribute('aria-expanded'), 'true');
    f.plan({ ...samplePlan(year), selfSufficiency: null }); await f.flush();
    assert.match(f.tip().textContent, /Choose what to grow/);
    f.plan(samplePlan(year)); await f.flush(); assert.match(f.tip().textContent, /Allocate a planting/);
    f.cell('planting', { tiler_group: '1', allocation_source: 'year_plan', allocation_year: year, allocation_plan_crop_id: 'crop' }, f.garden);
    f.model.emit('change'); await f.flush(); assert.equal(f.tip(), null);
    f.open(); await f.flush(); assert.equal(f.tip(), null); assert.equal(f.text(), '');
});

test('a newly mounted form gets its tip before a delayed refresh can move the first field', async () => {
    const f = fixture({ learning: true }); await f.flush();
    const { heading, inputs } = learningSettings(f);
    inputs.name.focus();
    await Promise.resolve(); // Deliver DOM mutations without running any timers.
    const tip = f.tip();
    assert.ok(tip); assert.equal(heading.nextElementSibling, tip);
    await f.flush();
    assert.equal(f.tip(), tip); assert.equal(f.w.document.activeElement, inputs.name);
});

test('typing and tabbing leave the hint steady and explicit Show fields keeps native focus and drafts', async () => {
    const f = fixture({ learning: true }), native = learningSettings(f), doc = f.w.document;
    let plays = 0, scrolls = 0;
    f.w.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    f.w.speechSynthesis = { speak: () => { plays++; }, cancel() {} };
    f.api.setPreferences({ readAloud: true });
    native.inputs.name.scrollIntoView = () => { scrolls++; };
    native.inputs.name.value = 'My draft'; native.inputs.name.focus(); await f.flush();
    const tip = f.tip();
    assert.equal(tip, native.heading.nextElementSibling);
    assert.equal(f.text(), ''); assert.equal(f.api.getCompanion(native.owner), null);
    assert.equal(tip.querySelector('.tq-toggle').getAttribute('aria-expanded'), 'false');
    for (const input of [native.inputs.name, native.inputs.city]) {
        f.interact(input, false); input.dispatchEvent(new f.w.Event('input', { bubbles: true })); await f.flush();
        assert.equal(tip, f.tip()); assert.match(tip.textContent, /Give your garden a name/);
    }
    assert.deepEqual(Object.keys(f.state().preferences.learning.settings.completed), []);
    assert.equal(plays, 0); assert.equal(scrolls, 0); assert.equal(doc.querySelector('.trellis-quickstart-target'), null);
    f.tipPress('Details'); await f.flush();
    assert.equal(plays, 1); assert.equal(scrolls, 0);
    f.tipPress('Show fields'); await f.flush();
    assert.equal(doc.querySelector('.trellis-quickstart-target'), native.inputs.name); assert.equal(scrolls, 1);
    assert.equal(doc.activeElement, native.inputs.name); assert.equal(native.inputs.name.value, 'My draft');
    f.tipPress('Next'); await f.flush();
    assert.equal(doc.querySelector('.trellis-quickstart-target'), null); assert.equal(scrolls, 1);
    assert.deepEqual(Object.keys(f.state().preferences.learning.settings.completed), []);
    f.tipPress('Details'); await f.flush(); assert.equal(tip.querySelector('.tq-extra').hidden, true);
});

test('a portaled picker borrows the tip and returns to the same expanded planner step', async () => {
    const f = fixture({ learning: true }); const { owner, heading, draft } = contextualSurface(f, 'plan');
    Object.assign(owner.dataset, { quickstartSurface: 'plan', quickstartSession: 'a' });
    await f.flush(); f.tipPress('Details'); f.tipPress('Next'); await f.flush();
    const picker = f.w.document.createElement('div');
    Object.assign(picker.dataset, { quickstartSurface: 'crop-picker', quickstartParentSession: 'a' });
    const title = f.w.document.createElement('div'); title.className = 'yp-picker-head'; picker.append(title);
    f.w.document.body.append(picker); await f.flush();
    assert.equal(f.w.document.querySelectorAll('.trellis-quickstart-inline').length, 1);
    assert.equal(title.nextElementSibling, f.tip()); assert.match(f.tip().textContent, /Choose the crops/);
    assert.equal(f.tip().querySelector('.tq-extra').hidden, true);
    picker.remove(); await f.flush();
    assert.equal(heading.nextElementSibling, f.tip()); assert.match(f.tip().textContent, /Step 2 of 8/);
    assert.equal(f.tip().querySelector('.tq-extra').hidden, false);
    assert.equal(draft.value, 'Unsaved native text');
});

test('Hide tips acts immediately across projects for this user and leaves manual Help and preferences available', async () => {
    const f = fixture({ learning: true }); f.dashboard(); await f.flush();
    const native = contextualSurface(f, 'accounts'); native.draft.focus(); await f.flush();
    f.tipPress('Hide tips');
    assert.equal(f.tip(), null); assert.equal(f.api.getPreferences().automatic, false);
    assert.equal(f.w.document.activeElement, native.draft);
    native.owner.remove(); f.parent.value.setAttribute('trellis_users_diagram_id', 'another'); f.open(); await f.flush();
    assert.equal(f.text(), ''); assert.equal(f.tip(), null);
    f.w.document.body.append(native.owner); await f.flush(); assert.equal(f.tip(), null);
    f.api.open(); await f.flush(); assert.match(f.text(), /Accounts and devices/);
    assert.equal(f.w.document.querySelector('input[data-quickstart-focus="disable-automatic"]').checked, true);
    f.press('Close'); await f.flush(); assert.equal(f.text(), ''); assert.equal(f.tip(), null);
    f.user({ id: 'u2', portableIdentityId: 'bob' }); await f.flush(); assert.ok(f.tip());
    f.user({ id: 'u1', portableIdentityId: 'alice' }); await f.flush(); assert.equal(f.tip(), null);
    f.api.setPreferences({ automatic: true }); await f.flush(); assert.ok(f.tip());
    assert.equal(f.w.document.querySelector('.trellis-quickstart-card'), null);
});

test('inline field guidance stays under the allocation, irrigation, scheduler and invitation headers', async () => {
    const f = fixture({ learning: true });
    for (const section of ['allocation', 'irrigation', 'scheduler', 'share']) {
        const owner = f.w.document.createElement('section'), header = f.w.document.createElement('div');
        owner.dataset.quickstartSurface = section; owner.dataset.quickstartGarden = f.garden.id;
        if (section === 'allocation') header.dataset.trellisSurface = 'header';
        if (section === 'irrigation') header.className = 'trellis-irrigation-hud-header';
        if (section === 'scheduler') header.dataset.quickstartHeader = '1';
        if (section === 'share') owner.dataset.quickstartForm = 'share-invite';
        header.textContent = section; owner.append(header);
        const input = f.target('draft', 'input', owner); input.value = 'Kept';
        f.w.document.body.append(owner); input.focus(); await f.flush();
        assert.ok(f.tip(), section); assert.equal(f.tip(), header.nextElementSibling);
        assert.equal(f.w.document.querySelector('.trellis-quickstart-card'), null);
        f.tipPress('Details'); f.tipPress('Next'); await f.flush();
        assert.match(f.tip().textContent, /Step 2 of /); assert.equal(f.tip().nextElementSibling, input);
        assert.equal(input.value, 'Kept'); assert.equal(f.w.document.activeElement, input);
        owner.remove(); await f.flush(); assert.equal(f.tip(), null);
    }
});

test('every authored section and native form has a concise inline prompt', () => {
    const catalog = fixture().w.TrellisQuickstartCatalog;
    for (const section of Object.values(catalog.sections)) for (const { id } of section.groups) {
        assert.ok(catalog.hintFor(section.key, id)?.length <= 80, section.key + ':' + id);
    }
    for (const [form, steps] of Object.entries(catalog.workflows)) for (const [id] of steps) {
        assert.ok(catalog.hintFor(catalog.resolveSurface(form), id, form)?.length <= 80, form + ':' + id);
    }
});

test('personal learning is isolated by identity and persists across project openings', async () => { // NEW
    const f = fixture({ learning: true }); await f.flush(); const native = learningSettings(f); await f.flush(); f.interact(native.inputs.name); await f.flush(); f.api.setPreferences({ automatic: false }); // NEW
    f.open(); await f.flush(); assert.equal(f.state().preferences.learning.settings.completed['settings:settings-identity'], true); assert.equal(f.api.getPreferences().automatic, false); // NEW
    f.user({ id: 'u2', portableIdentityId: 'bob' }); await f.flush(); assert.equal(f.state().preferences.learning?.settings?.completed['settings:settings-identity'], undefined); assert.equal(f.api.getPreferences().automatic, true); // CHANGE
    f.user({ id: 'u1', portableIdentityId: 'alice' }); await f.flush(); assert.equal(f.state().preferences.learning.settings.completed['settings:settings-identity'], true); // NEW
}); // NEW

test('every authored step has an explicit completion policy and caution groups never demand a real trade', () => { // NEW
    const f = fixture({ learning: true }); for (const section of Object.values(f.w.TrellisQuickstartCatalog.sections)) for (const step of section.groups) assert.ok(['fields','action','inspect','explanation'].includes(step.completion.kind), section.key + ':' + step.id); // NEW
    assert.equal(f.w.TrellisQuickstartCatalog.sections.exchange.groups.find(group => group.id === 'handover').completion.kind, 'explanation'); // NEW
}); // NEW

test('closing a full walkthrough on its current section dismisses automatic help for that visit', async () => { // NEW
    const f = fixture({ learning: true }); await start(f); const native = learningSettings(f); await f.flush(); assert.equal(f.state().section, null); // NEW
    f.api.close(); await f.flush(); assert.equal(f.state().active, false); assert.equal(f.state().section, null); assert.equal(native.inputs.name.value, 'valid'); // NEW
}); // NEW

test('a new user must create a layout bed even when the project already contains beds', async () => { // NEW
    const f = fixture({ learning: true }); await start(f); f.cell('existing-bed', { garden_bed: '1' }, f.garden); await f.flush(); assert.equal(f.state().completion.layout, false); // NEW
    const token = f.api.capture(); f.cell('fresh-bed', { garden_bed: '1' }, f.garden); f.api.record('layout', token); await f.flush(); assert.equal(f.state().completion.layout, true); // NEW
}); // NEW

test('required field visits stay within one native demand row rather than pooling across rows', async () => { // NEW
    const f = fixture({ learning: true }); await f.flush(); const native = contextualSurface(f, 'equipment'), group = f.target('equipment-rules', 'div', native.owner), rows = {}; // NEW
    for (const id of ['a','b']) { rows[id] = []; for (let index = 0; index < 2; index++) { const input = f.w.document.createElement('input'); input.required = true; input.value = 'valid'; input.dataset.yearPlanSelfLineId = id; group.append(input); rows[id].push(input); } } // NEW
    await f.flush(); f.interact(rows.a[0]); await f.flush(); f.interact(rows.b[1]); await f.flush(); // NEW
    const saved = f.state().preferences.learning.equipment; assert.equal(saved.completed['equipment:rules'], undefined); // NEW
    f.interact(rows.a[1]); await f.flush(); assert.equal(saved.completed['equipment:rules'], true); // NEW
}); // NEW
