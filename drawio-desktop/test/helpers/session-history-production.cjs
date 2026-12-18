const enterDiagramView = require('./diagram-view.cjs');
/** Run inside the existing isolated desktop fixture. Only synthetic crop inputs cross the test seam. */ // NEW
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { makeCity, makePlant, makeInputs } = require('./garden-scheduler-harness.cjs');

// Delay the real access check in the disposable editor. Inspect the visible
// notification before allowing the normal coordinator and edit to run.
async function checkedHistory(direction) {
    const sharing = graph.__trellisSharing, check = sharing.preflightHistory;
    const slot = smokeUi.statusContainer, progress = () => slot.querySelector('.trellis-history-progress');
    let seen = false;
    sharing.preflightHistory = async function (proposal) {
        await new Promise(resolve => setTimeout(resolve, 250));
        await frames();
        const indicator = progress(), rect = indicator?.getBoundingClientRect();
        seen = !!indicator && indicator.textContent.startsWith(direction === 'undo' ? 'Undoing' : 'Redoing') &&
            rect.width > 0 && rect.height > 0 && rect.left < innerWidth && rect.top < innerHeight &&
            getComputedStyle(indicator, '::before').content !== 'none' &&
            !undo.canUndo() && !undo.canRedo() && !smokeUi.actions.get('undo').isEnabled() && !smokeUi.actions.get('redo').isEnabled();
        if (!seen) console.log('CLUSTER_STAGE: history progress missing ' + JSON.stringify({
            direction, rect, state: graph.__trellisSessionHistory.progress(), text: indicator?.textContent
        }));
        return check.call(this, proposal);
    };
    try {
        const applied = await undo[direction]();
        if (applied && (!seen || progress() || graph.__trellisSessionHistory.progress())) throw Error('Incorrect ' + direction + ' progress lifecycle');
        return applied;
    } finally { sharing.preflightHistory = check; }
}

/** Collect detached canonical facts at native publication, before deferred listeners or saves. */
async function exerciseHistory(makeCity, makePlant, makeInputs, titles, folded, enterDiagramView) { // CHANGE
    const sharing = Trellis.sharing, history = graph.__trellisSessionHistory, guard = TrellisSessionHistory;
    const file = smokeUi.getCurrentFile(), model = graph.model;
    const check = (condition, message) => { if (!condition) throw Error(message); };
    const capture = (xml = smokeUi.getFileData()) => guard.capture(xml).objects;
    const diff = (a, b) => [...new Set([...a.keys(), ...b.keys()])].filter(key => guard.fingerprint(a.get(key)) !== guard.fingerprint(b.get(key)));
    const stage = (label, facts) => console.log('CLUSTER_STAGE: history ' + label + ' ' + JSON.stringify(facts));
    const save = async () => {
        await sharing.settleObjectEdits();
        await frames();
        check(!file.isModified(), 'Project still modified after save');
        return capture(await sharing.historyXml());
    };
    check(Trellis.users.isAdmin() && sharing.getInfo()?.managed && graph.__trellisProjectFormat === 2, 'Expected a managed admin project');
    graph.__trellisQuickstart?.setPreferences({ automatic: false, readAloud: false });
    graph.__trellisQuickstart?.close();
    await enterDiagramView(graph);
    const starter = Object.values(model.cells).find(cell => cell.getAttribute?.('garden_module') === '1');
    const garden = starter || graph.__trellisModules.createModuleAtPoint({ x: 1000, y: 1000 }, 'garden');
    check(garden, 'The editor rejected the fixture garden before scheduling'); // NEW
    await frames();
    if (garden.getAttribute('trellis_reference_pending') === '1') {
        const definitions = await graph.__trellisReferences.initialize(garden);
        const city = (await trellisGardenLibrary.cities()).cities[0];
        definitions.finalize(city.cityId);
        model.beginUpdate();
        try { definitions.apply(); } finally { model.endUpdate(); }
    }
    while (smokeUi.dialog) smokeUi.hideDialog();
    const bed = graph.insertVertex(garden, null, value({ garden_bed: 1, label: 'History test' }), 200, 200, 100, 150, 'dashed=1;');
    graph.setSelectionCell(bed);
    const neighbor = folded && graph.insertVertex(garden, null, value({ // NEW: persist an expanded planting before applying this user's preference.
        tiler_group: 1, plant_abbr: 'RAD', plant_name: 'Radish', spacing_cm: 30, bed_auto_fit: 0,
        season_start_year: TrellisPreferences.gardenView(smokeUi).getYear(garden), // NEW: the production dashboard hides undated annual plantings.
        trellis_reference_pin: graph.__trellisReferences.read(garden).current, trellis_owner_user_id: Trellis.users.getCurrentUser().id
    }), 350, 200, 90, 90, 'verticalAlign=top;');
    // Seed claims can trigger a fresh coordinator check. Never submit the baseline while saving is unavailable. // NEW
    await sharing.whenEditingReady();
    const deadline = performance.now() + 90000, actor = Trellis.users.getCurrentUser().id;
    while (sharing.getStatus()?.editingAvailability?.available !== true || sharing.getInfo()?.editingAvailability?.available === false) {
        check(performance.now() < deadline, 'Seed project did not regain verified coordination');
        await frames();
        check(smokeUi.getCurrentFile() === file && Trellis.users.getCurrentUser()?.id === actor, 'Seed editing context changed');
    }
    await save();
    if (neighbor) { // NEW
        const live = model.getCell(neighbor.id); // CHANGE: the accepted save can replace renderer cells.
        check(live?.getAttribute('tiler_group') === '1', 'Saved neighbor missing');
        const expanded = capture();
        const fold = USL.tiler.setPlantingGroupDetail(live, false); // CHANGE
        check(fold.ok, 'Cannot fold neighbor: ' + fold.reason);
        await frames();
        check(live.getAttribute('lod_collapsed') === '1', 'The neighbor did not fold'); // NEW
        check(!diff(expanded, capture()).length && !file.isModified(), 'Fold changed the saved project');
        graph.setSelectionCell(bed); // NEW: continue from the scheduling target.
    }
    stage('bed saved', { bed: bed.id });
    // Companion defaults query the same immutable garden scope as interactive scheduling.
    const scope = graph.__trellisReferences.sqlContext(bed, { editable: false });
    let hooks;
    window.__TRELLIS_PLANTING_SCHEDULER_TEST__ = true;
    try { hooks = window.__TRELLIS_PLANTING_SCHEDULER_TEST_HOOKS__.forReferenceScope(scope); }
    finally { delete window.__TRELLIS_PLANTING_SCHEDULER_TEST__; }
    const rows = TrellisReferenceCore.project(graph.__trellisReferences.read(garden)).tables;
    const crop = rows.Plants.find(row => /basil/i.test(row.plant_name)) || rows.Plants.find(row => Number(row.annual) === 1);
    check(crop, 'Missing annual crop definition');
    const inputs = makeInputs(hooks, { plant: makePlant(hooks, { ...crop, spacing_cm: 30 }), city: makeCity(hooks) });
    const result = hooks.computeScheduleResult(inputs);
    const creation = await hooks.prepareBedScheduleCreation(smokeUi, bed, inputs, result);
    undo.clear();
    const before = capture(), entries = [];
    function recorded() { entries.push(capture()); }
    undo.addListener(mxEvent.ADD, recorded);
    const taskTemplate = { version: 2, rules: titles.map((title, index) => ({
        id: 'task' + index, title, startAnchorStage: 'SOW', startOffsetDays: index, endMode: 'fixed_days', durationDays: 0
    })) };
    let group;
    try {
        group = await hooks.applyScheduleToGraph(smokeUi, bed, inputs, {
            result, taskTemplate, createTargetCell: creation.createTargetCell, applyCompanionSetDefaults: true
        });
    } finally {
        undo.removeListener(recorded);
        await scope.release();
    }
    const tasks = String(group.getAttribute('linkedTo') || '').split(',').filter(id => model.getCell(id)?.getAttribute('kanban_card') === '1');
    const circles = (group.children || []).filter(cell => cell.getAttribute('plant_tiler') === '1').map(cell => cell.id);
    stage('created', { group: group.id, tasks, circles: circles.length, entries: entries.length });
    check(tasks.length === titles.length && circles.length && entries.length === 1, 'Fixture did not generate one complete schedule');
    const accepted = await save(), saved = capture(), ids = [group.id, ...tasks, ...circles];
    if (neighbor) ids.push(neighbor.id); // NEW
    const state = () => ({
        cursor: undo.indexOfNextAdd, size: undo.history.length, revision: graph.__trellisSharedPolicy?.policyRevision,
        holds: (sharing.getStatus()?.collaboration?.holds || []).map(h => h.key),
        first: history.diagnostics().firstFailure, last: history.diagnostics().lastFailure
    });
    // Report names of changed attributes without logging their values.
    const recordedDrift = diff(entries[0], saved).map(key => {
        const a = entries[0].get(key), b = saved.get(key);
        const names = node => node?.getAttributeNames() || [];
        const attributes = [...new Set([...names(a?.node), ...names(b?.node)])]
            .filter(name => a?.node.getAttribute(name) !== b?.node.getAttribute(name));
        return { key, attributes, geometry: a?.geometry !== b?.geometry,
            children: [entries[0], saved, accepted].map(objects => objects.get(key)?.children) };
    });
    stage('saved', { ...state(), recordedDrift, acceptedDrift: diff(saved, accepted) });
    check(!recordedDrift.length && !diff(saved, accepted).length, 'History publication, live layout and signed save must agree'); // NEW
    for (const direction of ['undo', 'redo']) {
        const target = direction === 'undo' ? before : saved;
        const applied = await checkedHistory(direction);
        const differences = diff(target, capture());
        stage(direction, { ...state(), applied, differences });
        if (!applied) {
            const failure = history.diagnostics().firstFailure;
            check(!diff(saved, capture()).length && undo.indexOfNextAdd === 1 && undo.history.length === 1 && direction === 'undo',
                'Blocked request did not preserve the saved edit');
        } // CHANGE: every rejection now fails this regression.
        check(applied && !differences.length && undo.history.length === 1, direction + ' failed to restore one complete command');
        const persisted = await save();
        if (neighbor) check(model.getCell(neighbor.id)?.getAttribute('lod_collapsed') === '1', direction + ' lost the fold'); // NEW
        check(!diff(target, persisted).length, direction + ' differs from accepted state');
    }
    await smokeUi.fileLoaded(null, true);
    check(await TrellisGardenHome.openPath(smokeUi, sample.path), 'Reopening failed');
    await sharing.whenDocumentReady();
    const reopened = capture();
    check(!undo.history.length && ids.every(id => model.getCell(id)), 'Reopen lost children or retained native history');
    return diff(saved, reopened).filter(key => ids.includes(JSON.parse(key)[1]));
}

async function gardenHistory(enterDiagramView) {
    const model = graph.model, history = graph.__trellisSessionHistory;
    const check = (ok, step) => {
        if (!ok) throw Error(step + ' ' + JSON.stringify(history.diagnostics().lastFailure));
    };
    graph.__trellisQuickstart?.setPreferences({ automatic: false, readAloud: false });
    graph.__trellisQuickstart?.close();
    await enterDiagramView(graph);
    const prepared = await graph.__trellisReferences.prepareGarden();
    prepared.finalize((await trellisGardenLibrary.cities()).cities[0].cityId);
    undo.clear();
    const garden = graph.__trellisModules.createModuleAtPoint({ x: 2400, y: 100 }, 'garden', {
        configureGarden(cell) {
            const bounds = model.getGeometry(cell).clone();
            bounds.width = 400;
            bounds.height = 800;
            model.setGeometry(cell, bounds);
            prepared.apply(cell);
            write(cell, { label: 'Garden 2', garden_name: 'Garden 2' });
        }
    });
    check(garden && undo.indexOfNextAdd === 1, 'garden creation');
    const bed = graph.insertVertex(garden, null, value({ garden_bed: 1, label: 'Bed 1', user_bed_name: 'Bed 1' }), 90, 130, 100, 200, 'dashed=1;');
    await frames();
    const ids = [garden.id, ...['trellis_team_module_id','trellis_task_module_id','roadmap_module_id'].map(name => garden.getAttribute(name))];
    for (const saved of [false, true]) {
        if (saved) await Trellis.sharing.settleObjectEdits();
        const baseline = TrellisSessionHistory.capture(await Trellis.sharing.historyXml()).objects;
        check([...baseline.values()].some(cell => cell.id === bed.id) === saved, 'unexpected save state');
        for (const [direction, position] of [['undo',1], ['undo',0], ['redo',1], ['redo',2]]) {
            check(await checkedHistory(direction), direction + ' to ' + position + ' saved=' + saved);
            await frames();
            check(undo.indexOfNextAdd === position && !history.listSkipped().length &&
                ids.every(id => !!model.getCell(id) === (position > 0)) &&
                !!model.getCell(bed.id) === (position === 2), 'incomplete reversal');
        }
    }
    await Trellis.sharing.settleObjectEdits();
    return true;
}

module.exports = async function ({ run, project, until }) {
    // Join normal first-open metadata initialization before creating the test garden, as in the lifecycle fixture. // CHANGE
    await run(`(async () => {
        await Trellis.users.whenLoginRestored();
        await Trellis.sharing.whenDocumentReady();
        await Trellis.sharing.whenEditingReady();
        await Trellis.sharing.settleObjectEdits({ release: true });
        await TrellisProjectLicense.migrate(smokeUi);
        await Trellis.sharing.whenEditingReady();
        return true;
    })()`);
    const available = () => run('Trellis.sharing.getStatus()?.editingAvailability?.available === true && Trellis.sharing.getInfo()?.editingAvailability?.available !== false');
    await until(available, 'initial project coordinator');
    await run(`(async () => {
        await Trellis.sharing.settleObjectEdits({ release: true });
        if (TrellisProjectLicense.read(smokeUi)?.version !== 2 || smokeUi.__trellisCommercialModeError) throw Error(smokeUi.__trellisCommercialModeError || 'Project license initialization failed, editable=' + TrellisProjectLocation.canEdit(smokeUi));
        return true;
    })()`);
    await until(available, 'history coordinator');
    await run('window.checkedHistory = ' + checkedHistory + '; void 0;');
    if (process.argv.includes('--garden-history')) {
        assert.equal(await run('(' + gardenHistory + ')(' + enterDiagramView + ').catch(error=>{console.log("CLUSTER_STAGE: history "+error.stack);throw error})'), true);
        console.log('GARDEN_HISTORY_OK');
        return;
    }
    const source = fs.readFileSync(path.join(project, 'drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Scheduler_Dialog.js'), 'utf8');
    // Opt into the existing scoped command hooks without registering a second set of menus.
    await run('window.savedLoadPlugin=Draw.loadPlugin;window.savedScheduler=USL.scheduler;Draw.loadPlugin=fn=>fn(smokeUi);window.__TRELLIS_PLANTING_SCHEDULER_TEST__=true;void 0');
    try { await run(source + '\n;void 0;'); }
    finally { await run('Draw.loadPlugin=savedLoadPlugin;USL.scheduler=savedScheduler;delete window.__TRELLIS_PLANTING_SCHEDULER_TEST__;void 0'); }
    const titles = process.argv.includes('--single-task') ? ['Sow'] : ['Sow', 'Inspect'];
    const changed = await run('(' + exerciseHistory + ')(' + [makeCity, makePlant, makeInputs, JSON.stringify(titles), process.argv.includes('--folded-neighbor'), enterDiagramView].join(',') + ').catch(error=>{console.log("CLUSTER_STAGE: history "+error.stack);throw error})'); // CHANGE
    assert.deepEqual(changed, []);
    console.log('HISTORY_REOPEN_OK');
};
