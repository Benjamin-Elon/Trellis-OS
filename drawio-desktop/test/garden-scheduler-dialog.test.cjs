const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm'); // CHANGE

const {
    loadSchedulerHooks,
    makeCity,
    makeInputs,
    makePlant
} = require('./helpers/garden-scheduler-harness.cjs');

const hooks = loadSchedulerHooks();
const schedulerSource = fs.readFileSync(path.join(__dirname, '..', 'drawio', 'src', 'main', 'webapp', 'plugins', 'garden_planner_plugins', 'Garden_Scheduler_Dialog.js'), 'utf8');

function makeCrop(overrides = {}) {
    return makePlant(hooks, {
        plant_id: overrides.plant_id ?? 1,
        plant_name: overrides.plant_name || 'Crop',
        abbr: overrides.abbr || '',
        ...overrides
    });
}

test('crop lifecycle classification requires exactly one lifecycle flag', () => {
    assert.equal(hooks.getCropLifecycle(makeCrop({ annual: 1, biennial: 0, perennial: 0 })), 'annual');
    assert.equal(hooks.getCropLifecycle(makeCrop({ annual: 0, biennial: 1, perennial: 0 })), 'biennial');
    assert.equal(hooks.getCropLifecycle(makeCrop({ annual: 0, biennial: 0, perennial: 1 })), 'perennial');
    assert.equal(hooks.getCropLifecycle(makeCrop({ annual: 1, biennial: 1, perennial: 0 })), 'uncategorized');
    assert.equal(hooks.getCropLifecycle(makeCrop({ annual: 0, biennial: 0, perennial: 0 })), 'uncategorized');
});

test('harvest request method resolver accepts complete and legacy dotted method context', () => {
    assert.deepEqual(JSON.parse(JSON.stringify(hooks.resolveHarvestRequestMethodBehavior({
        methodId: 'direct_sow.field',
        methodCategoryId: 'direct_sow'
    }))), {
        methodCategoryId: 'direct_sow',
        methodId: 'direct_sow.field',
        planningMode: 'direct_sow',
        usesSoilTempGate: true,
        leadDaysMode: 'none'
    });

    assert.equal(hooks.resolveHarvestRequestMethodBehavior({
        methodId: 'transplant.indoor'
    }).methodCategoryId, 'transplant');
});

test('harvest request method resolver rejects missing or mismatched category context', () => {
    assert.throws(
        () => hooks.resolveHarvestRequestMethodBehavior({ methodId: 'direct_sow' }),
        /methodCategoryId is required/
    );
    assert.throws(
        () => hooks.resolveHarvestRequestMethodBehavior({ methodId: 'direct_sow.field', methodCategoryId: 'transplant' }),
        /does not belong to methodCategoryId "transplant"/
    );
});

test('growth stage ratio scales timing and layout with sqrt defaults', () => {
    const plant = makeCrop({
        gdd_to_maturity: 500,
        days_maturity: 50,
        spacing_cm: 30,
        spacing_x_cm: 30,
        spacing_y_cm: 40,
        veg_diameter_cm: 20,
        veg_height_cm: 10
    });
    const stage = hooks.normalizeGrowthStage({
        stage_key: 'microgreens',
        stage_label: 'Microgreens',
        gdd_ratio: 0.25
    });
    const effective = hooks.applyGrowthStageToPlant(plant, stage);
    assert.equal(effective.gdd_to_maturity, 125);
    assert.equal(effective.days_maturity, 12.5);
    assert.equal(effective.spacing_cm, 15);
    assert.equal(effective.spacing_x_cm, 15);
    assert.equal(effective.spacing_y_cm, 20);
    assert.equal(effective.veg_diameter_cm, 10);
    assert.equal(effective.veg_height_cm, 5);
    assert.equal(effective.growth_stage_key, 'microgreens');
});

test('growth stage explicit layout ratios override sqrt derivation', () => {
    const plant = makeCrop({ days_maturity: 100, spacing_cm: 30, veg_diameter_cm: 20, veg_height_cm: 10 });
    const effective = hooks.applyGrowthStageToPlant(plant, hooks.normalizeGrowthStage({
        stage_key: 'baby',
        stage_label: 'Baby',
        gdd_ratio: 0.25,
        spacing_ratio: 0.75,
        plant_diameter_ratio: 0.6,
        plant_height_ratio: 0.8
    }));
    assert.equal(effective.days_maturity, 25);
    assert.equal(effective.spacing_cm, 22.5);
    assert.equal(effective.veg_diameter_cm, 12);
    assert.equal(effective.veg_height_cm, 8);
});

test('missing and legacy saved growth stages normalize for scheduler reopen', () => {
    const missing = hooks.readGrowthStageFromCell({ getAttribute: () => '' });
    assert.equal(missing.stageKey, 'mature');
    assert.equal(missing.gddRatio, 1);
    assert.equal(missing.spacingRatio, 1);

    const attrs = {
        growth_stage_key: 'microgreens',
        growth_stage_label: 'Microgreens',
        growth_stage_gdd_ratio: '0.25',
        growth_stage_spacing_ratio: '0.6',
        growth_stage_diameter_ratio: '0.55',
        growth_stage_height_ratio: '0.5'
    };
    const legacy = hooks.readGrowthStageFromCell({ getAttribute: key => attrs[key] || '' });
    assert.equal(legacy.stageKey, 'microgreens');
    assert.equal(legacy.stageLabel, 'Microgreens');
    assert.equal(legacy.gddRatio, 0.25);
    assert.equal(legacy.spacingRatio, 0.6);
    assert.equal(legacy.plantDiameterRatio, 0.55);
    assert.equal(legacy.plantHeightRatio, 0.5);
    assert.equal(legacy.legacy, true);
});

test('native growth-stage editor validates definitions without runtime schema migrations', () => {
    assert.doesNotMatch(schedulerSource, /(?:CREATE|ALTER) TABLE/i); // CHANGE
    assert.match(schedulerSource, /growthStageStatus\.textContent = 'Growing stage error: ' \+ \(e\?\.message \|\| String\(e\)\);/);
    assert.match(schedulerSource, /stages\.push\(normalizeGrowthStage\(Object\.assign\(\{\}, preferred, \{ legacy: true \}\)\)\);/);
    assert.match(schedulerSource, /label: stage\.legacy \? `\$\{stage\.stageLabel\} \(saved\)` : stage\.stageLabel/);
});

test('lifecycle filter uses the current personal scheduler scope and ignores retired installation state', () => { // CHANGE
    hooks.__testWindow.localStorage = { getItem: () => 'perennial', setItem() {} }; // CHANGE: retired/raw storage cannot set a signed-out preference.
    const control = hooks.buildLifecycleFilterControl(); // CHANGE
    assert.equal(control.value, 'all'); // CHANGE
    control.value = 'annual'; control.dispatchEvent(new hooks.__testWindow.document.defaultView.Event('change')); // CHANGE
    assert.equal(hooks.__testWindow.TrellisPreferences.global().bucket('scheduler',[],{global:true}).read('lifecycle','all'),'annual'); // CHANGE
}); // CHANGE

test('grouped crop options filter by lifecycle and auto-show hidden current selection', () => {
    const crops = [
        makeCrop({ plant_id: 1, plant_name: 'Tomato', annual: 1, biennial: 0, perennial: 0 }),
        makeCrop({ plant_id: 2, plant_name: 'Rhubarb', annual: 0, biennial: 0, perennial: 1 })
    ];
    const groups = hooks.buildGroupedCropOptions(hooks.makeCropPickerOptions(crops), {
        filter: 'perennial',
        selectedValue: '1',
        includeSelectedWhenFiltered: true
    });
    assert.deepEqual(Array.from(groups, group => group.label), ['Current selection', 'Perennial crops']);
    assert.deepEqual(Array.from(groups, group => Array.from(group.options, option => option.label)), [['Tomato'], ['Rhubarb']]);
});

test('empty lifecycle filter renders an explicit disabled placeholder', () => {
    const document = hooks.__testWindow.document;
    const select = document.createElement('select');
    hooks.renderGroupedCropOptions(select, [], '');
    assert.equal(select.options.length, 1);
    assert.equal(select.options[0].textContent, 'No crops match this filter');
    assert.equal(select.options[0].disabled, true);
});

test('sowing-window scoring ranks inside windows before nearest outside windows', () => {
    const windows = [
        { id: 'spring', label: 'Spring', startISO: '2026-03-01', endISO: '2026-05-31' },
        { id: 'fall', label: 'Fall', startISO: '2026-08-15', endISO: '2026-09-15' }
    ];
    const inside = hooks.scoreSowingWindowsForDate(windows, '2026-04-01');
    const before = hooks.scoreSowingWindowsForDate(windows, '2026-08-01');
    const after = hooks.scoreSowingWindowsForDate(windows, '2026-09-29');
    assert.equal(inside.rankClass, 0);
    assert.equal(inside.hint, '66% window left');
    assert.equal(before.rankClass, 1);
    assert.equal(before.hint, 'Starts in 14d');
    assert.equal(after.rankClass, 1);
    assert.equal(after.hint, '14d late');
});

test('sowing season selector labels include relative timing', () => {
    const windows = [
        { id: 'spring', label: 'Spring (Mar 1-May 31)', startISO: '2026-03-01', endISO: '2026-05-31' },
        { id: 'winter', label: 'Winter (Nov 22-Dec 31)', startISO: '2026-11-22', endISO: '2026-12-31', riskSummary: '100% window left' }
    ];

    assert.equal(hooks.formatSowingSeasonRelativeTiming(windows[0], '2026-03-15'), '77 days left');
    assert.equal(hooks.formatSowingSeasonRelativeTiming(windows[1], '2026-11-01'), 'Starts in 21 days');
    assert.equal(hooks.formatSowingSeasonRelativeTiming(windows[0], '2026-06-10'), 'Ended 10 days ago');

    const state = hooks.buildSowingSeasonSelectorState({
        sowingSeasons: windows,
        activeSowingSeasonId: 'winter',
        todayISO: '2026-11-01'
    });
    assert.equal(state.options[1].label, 'Winter (Nov 22-Dec 31) - Starts in 21 days - 100% window left');
    assert.equal(state.boundsText, '2026-11-22 to 2026-12-31 - Starts in 21 days');
    assert.equal(state.timingText, 'Starts in 21 days');
});

test('crop option sorting prefers suitability then name within lifecycle groups', () => {
    const crops = [
        makeCrop({ plant_id: 1, plant_name: 'Late Crop', annual: 1, biennial: 0, perennial: 0 }),
        makeCrop({ plant_id: 2, plant_name: 'Best Crop', annual: 1, biennial: 0, perennial: 0 }),
        makeCrop({ plant_id: 3, plant_name: 'Near Crop', annual: 1, biennial: 0, perennial: 0 })
    ];
    const scores = new Map([
        ['1', { rankClass: 0, percentRemaining: 25, distanceDays: 0, hint: '25% window left' }],
        ['2', { rankClass: 0, percentRemaining: 80, distanceDays: 0, hint: '80% window left' }],
        ['3', { rankClass: 1, percentRemaining: -1, distanceDays: 2, hint: 'Starts in 2d' }]
    ]);
    const groups = hooks.buildGroupedCropOptions(hooks.makeCropPickerOptions(crops, scores), { filter: 'annual' });
    assert.deepEqual(Array.from(groups[0].options, option => option.label), ['Best Crop', 'Late Crop', 'Near Crop']);
    assert.equal(groups[0].options[0].displayLabel, 'Best Crop - 80% window left');
});

test('proposeLifecycle returns lifecycle metadata and task preview without graph mutation', async () => {
    const template = {
        version: 2,
        rules: [{
            id: 'prep',
            title: 'Prep {plant}',
            startAnchorStage: 'SOW',
            startOffsetDays: 0,
            startOffsetDirection: 'after',
            endMode: 'fixed_days',
            durationDays: 0,
            repeatMode: 'none'
        }]
    };

    const proposal = await hooks.proposeLifecycle({
        plant: makePlant(hooks, { plant_name: 'Lettuce', days_maturity: 30, gdd_to_maturity: 413.85, harvest_window_days: 7 }), // CHANGE: explicit thermal fixture budget.
        city: makeCity(hooks, 18),
        methodId: 'direct_sow.field',
        methodCategoryId: 'direct_sow',
        primaryDateISO: '2026-04-01',
        seasonStartYear: 2026,
        taskTemplate: template
    });

    assert.equal(proposal.ok, true);
    assert.equal(proposal.attributePatch.sow_date, '2026-04-01');
    assert.equal(proposal.attributePatch.harvest_start, '2026-05-01');
    assert.equal(proposal.attributePatch.harvest_end, '2026-05-08');
    assert.equal(proposal.taskPreview.length, 1);
    assert.match(proposal.taskPreview[0].title, /Prep/);
    assert.match(proposal.taskPreview[0].title, /Lettuce/);
});

test('proposeLifecycle can choose the earliest calculable bed-entry day in a week', async () => {
    const proposal = await hooks.proposeLifecycle({
        plant: makePlant(hooks, { plant_name: 'Lettuce', days_maturity: 30, gdd_to_maturity: 413.85, harvest_window_days: 7 }), // CHANGE
        city: makeCity(hooks, 18),
        methodId: 'direct_sow.field',
        methodCategoryId: 'direct_sow',
        weekStartISO: '2026-04-01',
        weekEndISO: '2026-04-07',
        chooseBestFeasibleDay: true,
        seasonStartYear: 2026
    });

    assert.equal(proposal.ok, true);
    assert.equal(proposal.primaryDateISO, '2026-04-01');
    assert.equal(proposal.attributePatch.sow_date, '2026-04-01');
});


test('proposeLifecycleForDemandWindow back-schedules sow date from future demand', async () => {
    const proposal = await hooks.proposeLifecycleForDemandWindow({
        plant: makePlant(hooks, { plant_name: 'Radish', days_maturity: 30, gdd_to_maturity: 413.85, harvest_window_days: 7 }), // CHANGE
        city: makeCity(hooks, 18),
        methodId: 'direct_sow.field',
        methodCategoryId: 'direct_sow',
        targetStartISO: '2026-06-07',
        targetEndISO: '2026-06-13',
        seasonStartYear: 2026
    });

    assert.equal(proposal.ok, true);
    assert.equal(proposal.startISO, '2026-05-14');
    assert.equal(proposal.primaryDateISO, '2026-05-14');
    assert.ok(proposal.attributePatch.harvest_start <= '2026-06-13');
    assert.ok(proposal.attributePatch.harvest_end >= '2026-06-07');
});
test('proposeLifecycle reports overrideable warnings separately from structural failures', async () => {
    const proposal = await hooks.proposeLifecycle({
        plant: makePlant(hooks, { plant_name: 'Lettuce', days_maturity: 30, gdd_to_maturity: 413.85, harvest_window_days: 7 }), // CHANGE
        city: makeCity(hooks, 18),
        methodId: 'direct_sow.field',
        methodCategoryId: 'direct_sow',
        primaryDateISO: '2026-04-01',
        seasonStartYear: 2026,
        minYieldMultiplier: 2
    });

    assert.equal(proposal.ok, true);
    assert.equal(proposal.status, 'warning');
    assert.ok(proposal.warnings.length);

    const failure = await hooks.proposeLifecycle({
        plant: makePlant(hooks, { plant_name: 'Lettuce', days_maturity: 30, gdd_to_maturity: 413.85, harvest_window_days: 7 }), // CHANGE
        city: makeCity(hooks, 18),
        methodId: 'direct_sow.field',
        methodCategoryId: 'direct_sow',
        primaryDateISO: '',
        seasonStartYear: 2026
    });
    assert.equal(failure.ok, false);
    assert.equal(failure.status, 'structural_failure');
});

test('Scheduler exposes Allocate resolver and draft editing contracts', () => {
    assert.equal(typeof hooks.resolvePlantForPlanCrop, 'function');
    assert.equal(typeof hooks.resolveCityForModule, 'function');
    assert.equal(typeof hooks.openDraftScheduleDialog, 'function');
    assert.equal(typeof hooks.openAllocationScheduleDialog, 'function');
    assert.equal(typeof hooks.resolveAllocationDefaultStatus, 'function');
    assert.match(schedulerSource, /resolvePlantForPlanCrop,/);
    assert.match(schedulerSource, /resolveCityForModule,/);
    assert.match(schedulerSource, /openAllocationScheduleDialog/);
    assert.match(schedulerSource, /persistAllocationReusableDefaults/);
    assert.match(schedulerSource, /saveVarietyTemplate/);
});

test('allocation draft target retains dates and rules without becoming a graph cell', () => { // CHANGE
    const fixture = allocationSchedulerFixture();
    const template = { version: 2, rules: [{ id: 'prep', startOffsetDays: 3, startOffsetDirection: 'before', repeatMode: 'none' }] };
    fixture.draft.lifecycle = { attributePatch: { harvest_end: '2026-05-08' }, taskTemplate: template };
    const target = fixture.api.allocationSchedulerTarget(fixture.draft);
    assert.equal(target.getId(), null);
    assert.equal(target.parent, fixture.draft.moduleCell);
    assert.equal(target.getAttribute('variety_id'), '7');
    assert.equal(target.getAttribute('sow_date'), '2026-04-01');
    assert.equal(target.getAttribute('harvest_end'), '2026-05-08');
    assert.equal(target.getAttribute('task_template_json'), JSON.stringify(template));
});

test('allocation lifecycle saves never persist implicit task defaults', async () => { // CHANGE
    const fixture = allocationSchedulerFixture();
    const template = { version: 2, rules: [{ id: 'prep', title: 'Prep {plant}', startAnchorStage: 'SOW', startOffsetDays: 3, startOffsetDirection: 'before', endMode: 'fixed_days', durationDays: 3, repeatMode: 'none' }] };
    fixture.draft.lifecycle = { taskTemplate: template };
    fixture.draft.taskPreview = [{ title: 'Different dated occurrence', startISO: '2026-03-29' }];
    const result = await fixture.api.persistAllocationReusableDefaults(fixture.draft, { defaultStatus: { missing: ['tasks'] } });
    assert.deepEqual(Array.from(result.saved), []); // CHANGE
    assert.equal(fixture.writes.some(write => /INSERT INTO (VarietyTaskTemplates|PlantTaskTemplates)/i.test(write.sql)), false); // CHANGE
});

/** Reference-data bridge exercises real template resolution and the complete scheduler, without Electron or a database write. */ // CHANGE
function allocationSchedulerFixture({ varietyTemplate = null, plantTemplate = null, varietyOverrides = {}, relationships = [], neighbors = [], setDefault = null, trackDefaultWrites = false, missingMethod = false, growthStages = [], nativeGraph = null } = {}) { // CHANGE: recipe persistence can exercise native commits while retaining deterministic legacy SQL fixtures.
    let plant, city;
    const writes = [];
    const queries = [];
    const defaultFailure = { key: '' }; // CHANGE: inject one storage failure without replacing production persistence.
    const method = { method_id: 'direct_sow.field', method_category_id: 'direct_sow', method_name: 'Field direct sow', tasks_required_json: '{"sow":true,"prep":true}' }; // CHANGE
    const indoorMethod = { method_id: 'transplant.indoor', method_category_id: 'transplant', method_name: 'Indoor transplant', tasks_required_json: '{"sow":true,"transplant":true}' }; // CHANGE
    const dbBridge = { resolvePath: async () => ({ dbPath: 'allocation-fixture' }), open: async () => ({ dbId: 'fixture' }), close: async () => ({}),
        exec: async (id, sql, params = []) => { // CHANGE
            writes.push({ sql, params }); // CHANGE
            if (defaultFailure.key === 'tasks' && /INSERT INTO VarietyTaskTemplates/.test(sql)) throw new Error('Task default storage failed'); // CHANGE
            if (defaultFailure.key === 'grownFor' && /INSERT INTO PlantGrowthStages/.test(sql)) throw new Error('Grown-for default storage failed'); // CHANGE
            if (trackDefaultWrites) { // CHANGE
                if (/UPDATE Plants SET/.test(sql)) { const fields = sql.split(/SET/i)[1].split(/WHERE/i)[0].split(',').map(field => field.split('=')[0].trim().replaceAll('\"', '')); fields.forEach((field, index) => { plant[field] = params[index]; }); } // CHANGE
                if (/UPDATE PlantVarieties/.test(sql)) varietyOverrides = JSON.parse(params[0]); // CHANGE
                if (/INSERT INTO VarietyTaskTemplates/.test(sql)) varietyTemplate = JSON.parse(params[2]); // CHANGE
                if (/INSERT INTO PlantTaskTemplates/.test(sql)) plantTemplate = JSON.parse(params[2]); // CHANGE
                if (/DELETE FROM PlantGrowthStages/.test(sql)) growthStages = []; // CHANGE
                if (/INSERT INTO PlantGrowthStages/.test(sql)) growthStages.push({ plant_id: params[0], stage_key: params[1], stage_label: params[2], gdd_ratio: params[3], yield_ratio: params[4], active: params[9], is_default: params[10] }); // CHANGE
            } // CHANGE
            return {}; // CHANGE
        }, // CHANGE
        query: async (id, sql, params = []) => {
            queries.push({ sql, params });
            let rows = [];
            if (/FROM\s+Plants\b/i.test(sql)) rows = [plant];
            else if (/FROM\s+Cities\b/i.test(sql)) rows = [city];
            else if (/FROM\s+PlantAllowedMethodCategories\b/i.test(sql)) rows = [{ plant_id: 1, method_category_id: 'direct_sow', method_category_name: 'Direct sow' }, { plant_id: 1, method_category_id: 'transplant', method_category_name: 'Transplant' }]; // CHANGE
            else if (/FROM\s+PlantingMethods\b/i.test(sql)) rows = params.includes('transplant') ? [indoorMethod] : [method]; // CHANGE
            else if (/FROM\s+PlantVarieties\b/i.test(sql)) rows = [{ plant_id: 1, variety_id: 7, variety_name: 'Test variety', overrides_json: JSON.stringify(varietyOverrides) }]; // CHANGE
            else if (/FROM Companions c/i.test(sql)) rows = relationships; // CHANGE
            else if (/FROM CompanionSetLayoutDefaults/i.test(sql) && setDefault && params[0] === setDefault.crop_set_key) rows = [setDefault]; // CHANGE
            else if (/FROM\s+VarietyTaskTemplates\b/i.test(sql) && varietyTemplate && params[0] === 7) rows = [{ template_json: JSON.stringify(varietyTemplate) }];
            else if (/FROM\s+PlantTaskTemplates\b/i.test(sql) && plantTemplate) rows = [{ plant_id: 1, method_id: method.method_id, template_json: JSON.stringify(plantTemplate) }];
            else if (/FROM\s+PlantGrowthStages\b/i.test(sql)) rows = growthStages; // CHANGE
            return { rows };
        }
    };
    const api = loadSchedulerHooks({ dbBridge, graph: nativeGraph || undefined }); // CHANGE
    plant = makePlant(api, { plant_name: 'Lettuce', default_planting_method: missingMethod ? null : method.method_id, default_planting_method_category: method.method_category_id, spacing_cm: 30 }); // CHANGE
    city = makeCity(api); city.city_id = 1;
    const C = api.__testWindow.TrellisReferenceCore; let store = api.__referenceScope.store; // CHANGE
    const moduleCell = { id: 'module', getAttribute: key => key === 'trellis_references_json' ? JSON.stringify(store) : key === 'garden_module' ? '1' : null }; // CHANGE
    Object.defineProperty(api.__referenceScope, 'store', { get: () => store }); api.__referenceScope.garden = moduleCell; api.__referenceScope.guard = () => {}; // CHANGE: captured native views guard their lifetime before writes.
    const bed = { id: 'bed', parent: moduleCell, getAttribute: key => key === 'garden_bed' ? '1' : null, getGeometry: () => ({ x: 0, y: 0, width: 200, height: 100 }) };
    let graphWrites = 0, dialog, onClose;
    const rootCell = { children: [] }; // CHANGE: native graph identity is stable across read-only preparation.
    const model = { getParent: cell => cell?.parent || null, getRoot: () => rootCell, getCell: id => id === moduleCell.id ? moduleCell : neighbors.find(cell => cell.id === id) || null, // CHANGE
        getChildCount: cell => cell?.children?.length || 0, getChildAt: (cell, index) => cell.children[index], beginUpdate() { graphWrites++; }, endUpdate() {}, execute() { graphWrites++; } };
    const graph = { getModel: () => model, getSelectionCell: () => bed, __trellisBedSuccessionNavigator: { getSelectedClusterOccupancy: () => ({ items: [] }) } };
    const references = { // CHANGE
        gardenFor: () => moduleCell, consumerCell: () => moduleCell, read: () => store, recipeGardens: () => [{ garden: moduleCell, gardenId: moduleCell.id, name: 'Fixture garden', pageId: '', diagramId: 'fixture' }], // CHANGE
        defaultAccess: () => { const users = api.__testWindow.Trellis?.users; const allowed = !users?.isEnabled?.() || users.canEditCell?.(moduleCell) === true; return { create: allowed, replace: allowed }; }, // CHANGE: an authenticated viewer receives no implicit grants.
        catalog: (_garden, kind) => C.catalog(store, kind), // CHANGE
        sqlContext: () => ({ ...api.__referenceScope, store, guard() {}, release: async () => {} }), // CHANGE
        async saveDefaults(_garden, action, guard = () => {}) { guard(); const scope = { ...api.__referenceScope, defaultsSave: true, get store() { return store; }, get manifestId() { return store.current; }, guard, saveCatalog(kind, payload) { store = C.putCatalog(store, kind, payload); } }; const value = await action(scope); guard(); return { value, manifestId: store.current }; } // CHANGE
    }; // CHANGE
    graph.__trellisReferences = references; Object.assign(api.__testGraph, graph); // CHANGE
    api.__testWindow.USL.scheduler.forGarden = () => ({ ...api, refitAllocationSetup: api.refitAllocationSetup }); // CHANGE
    const ui = { editor: { graph: nativeGraph || graph }, showDialog(node, width, height, modal, closable, close) { dialog = node; onClose = close; api.__testWindow.document.body.appendChild(node); }, hideDialog() { dialog?.remove(); onClose?.(); } }; // CHANGE
    const draft = { allocationYear: 2026, moduleCell, bed, bedProfile: null, city,
        crop: { plantId: '1', varietyId: '7', label: 'Lettuce - Test variety', method: method.method_id },
        plantResolution: { ok: true, plant, plantId: '1', varietyId: '7', varietyName: 'Test variety' }, actionStartISO: '2026-04-01', targetDemandStartISO: '2026-05-01', targetDemandEndISO: '2026-05-08' }; // CHANGE
    return { api, plant, city, ui, draft, writes, queries, defaultFailure, getOverrides: () => varietyOverrides, getDialog: () => dialog, getGraphWrites: () => graphWrites }; // CHANGE
} // CHANGE

/** Open the explicit defaults editor with a real demand-derived lifecycle. */ // CHANGE
async function editableAllocationDefaults(fixture, extra = {}) { // CHANGE
    const methodId = fixture.draft.crop.method, methodCategoryId = methodId.split('.')[0]; // CHANGE
    fixture.draft.lifecycle = await fixture.api.proposeLifecycle({ plant: fixture.plant, city: fixture.city, primaryDateISO: fixture.draft.actionStartISO, methodId, methodCategoryId, seasonStartYear: 2026 }); // CHANGE
    const pending = fixture.api.openAllocationScheduleDialog(fixture.ui, fixture.draft, { editDefaults: true, ...extra }); // CHANGE
    const dialog = await waitForSchedulerDialog(fixture); // CHANGE
    await waitForAllocationState(() => dialog.getAttribute('data-allocation-defaults-ready') === '1'); // CHANGE
    const save = [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Save plant defaults'); // CHANGE
    const harvest = [...dialog.querySelectorAll('input')].find(input => input.closest('.usl-scheduler-row')?.textContent.includes('Harvest window')); // CHANGE
    return { pending, dialog, save, harvest, change(value) { harvest.value = String(value); harvest.dispatchEvent(new fixture.api.__testWindow.document.defaultView.Event('input', { bubbles: true })); } }; // CHANGE
} // CHANGE

test('explicit allocation defaults show Lifecycle and Tasks, preserve fixed identity, and cancel without writes', async t => { // CHANGE
    const fixture = allocationSchedulerFixture(); t.after(() => fixture.api.__testWindow.document.defaultView.close()); // CHANGE
    const { pending, dialog, save, harvest } = await editableAllocationDefaults(fixture); // CHANGE
    assert.deepEqual([...dialog.querySelectorAll('.usl-scheduler-tab')].map(button => button.textContent), ['Lifecycle', 'Tasks']); // CHANGE
    assert.equal(save.disabled, true); assert.equal(harvest.disabled, false); // CHANGE
    const lifecycleToggle = dialog.querySelector('[data-allocation-save-lifecycle]'); assert.equal(lifecycleToggle.checked, true); assert.equal(lifecycleToggle.disabled, true); // CHANGE
    assert.match(dialog.textContent, /Editing defaults for Lettuce — Test variety/); // CHANGE
    const climate = [...dialog.querySelectorAll('[data-trellis-surface="section"]')].find(section => section.textContent.startsWith('Climate model')); assert.equal(climate.style.display, 'none'); // CHANGE
    assert.equal(dialog.querySelector('[data-allocation-start-date]').readOnly, true); // CHANGE
    [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Tasks').click(); // CHANGE
    assert.equal(dialog.querySelector('[data-allocation-save-tasks]'), null); assert.equal(dialog.querySelector('[aria-label="Save these tasks as a new recipe"]').checked, false); // CHANGE // CHANGE
    [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Cancel').click(); assert.equal((await pending).action, 'cancel'); // CHANGE
    assert.equal(fixture.writes.some(write => /^\s*(?:UPDATE|INSERT INTO|DELETE FROM)\s/i.test(write.sql)), false); assert.equal(fixture.getGraphWrites(), 0); // CHANGE
}); // CHANGE

test('allocation defaults save only edited variety timing immediately and preserve inherited tasks and unrelated overrides', async t => { // CHANGE
    const fixture = allocationSchedulerFixture({ trackDefaultWrites: true, varietyOverrides: { notes: 'keep', days_maturity: 50 } }); t.after(() => fixture.api.__testWindow.document.defaultView.close()); // CHANGE
    const { pending, dialog, save, change } = await editableAllocationDefaults(fixture); // CHANGE
    change(14); await waitForAllocationState(() => !save.disabled); save.click(); // CHANGE
    await waitForAllocationState(() => !dialog.isConnected || /Scheduling error/.test(dialog.textContent)); assert.equal(dialog.isConnected, false, dialog.textContent); // CHANGE
    const result = await pending; assert.equal(result.action, 'preview'); assert.equal(result.defaultsSaved, true); // CHANGE
    assert.deepEqual(fixture.getOverrides(), { notes: 'keep', days_maturity: 50, harvest_window_days: 14 }); // CHANGE
    assert.equal(fixture.writes.some(write => /INSERT INTO (VarietyTaskTemplates|PlantTaskTemplates|PlantGrowthStages)/.test(write.sql)), false); // CHANGE
    assert.equal(result.draft.commitAllocationDefaults, undefined); assert.equal(fixture.getGraphWrites(), 0); // CHANGE
}); // CHANGE

test('variety transplant defaults keep the Year Plan method fixed and save only edited lead days', async t => { // CHANGE
    const fixture = allocationSchedulerFixture({ trackDefaultWrites: true, varietyOverrides: { days_transplant: 14, notes: 'keep' } }); t.after(() => fixture.api.__testWindow.document.defaultView.close()); // CHANGE
    fixture.plant.days_transplant = 14; fixture.draft.crop.method = 'transplant.indoor'; // CHANGE
    const { pending, dialog, save } = await editableAllocationDefaults(fixture), view = fixture.api.__testWindow.document.defaultView; // CHANGE
    const method = [...dialog.querySelectorAll('select')].find(select => [...select.options].some(option => option.textContent === 'Indoor transplant')); // CHANGE
    assert.equal(method.disabled, true); // CHANGE
    const leadRow = [...dialog.querySelectorAll('.usl-scheduler-row')].find(row => row.textContent.includes('Transplant lead')), lead = leadRow.querySelector('input[type="number"]'); // CHANGE
    assert.equal(lead.disabled, false); lead.value = '21'; lead.dispatchEvent(new view.Event('input', { bubbles: true })); await waitForAllocationState(() => !save.disabled); // CHANGE
    save.click(); await waitForAllocationState(() => !dialog.isConnected || /Scheduling error/.test(dialog.textContent)); assert.equal(dialog.isConnected, false, dialog.textContent); // CHANGE
    const result = await pending; assert.deepEqual(fixture.getOverrides(), { days_transplant: 21, notes: 'keep' }); // CHANGE
    assert.equal(result.draft.methodId, 'transplant.indoor'); assert.equal(result.draft.lifecycle.effectiveTransplantDays, 21); assert.equal(fixture.getGraphWrites(), 0); // CHANGE
}); // CHANGE

test('edited defaults write base plants without a variety and keep unchanged recipes inherited', async t => { // CHANGE
    const fixture = allocationSchedulerFixture(); t.after(() => fixture.api.__testWindow.document.defaultView.close()); // CHANGE
    fixture.draft.crop.varietyId = ''; fixture.draft.plantResolution.varietyId = null; // CHANGE
    const baseline = await fixture.api.readAllocationDefaults(fixture.draft); // CHANGE
    await fixture.api.persistAllocationDefaultEdits(fixture.draft, { baseline, patch: { harvest_window_days: 14 } }, { enabled: false }); // CHANGE
    assert.equal(fixture.writes.filter(write => /UPDATE Plants\b/.test(write.sql)).length, 1); // CHANGE
    assert.equal(fixture.writes.some(write => /UPDATE PlantVarieties|INSERT INTO (VarietyTaskTemplates|PlantTaskTemplates|PlantGrowthStages)/.test(write.sql)), false); // CHANGE
}); // CHANGE

test('task-only variety edits never implicitly save reusable recipes', async t => { // CHANGE
    const fixture = allocationSchedulerFixture({ trackDefaultWrites: true, varietyOverrides: { notes: 'keep' } }); t.after(() => fixture.api.__testWindow.document.defaultView.close()); // CHANGE
    const baseline = await fixture.api.readAllocationDefaults(fixture.draft); // CHANGE
    await fixture.api.persistAllocationDefaultEdits(fixture.draft, { baseline, patch: {}, template: { version: 2, rules: [] } }, { enabled: false }); // CHANGE
    const writes = fixture.writes.filter(write => /INSERT INTO VarietyTaskTemplates/.test(write.sql)); // CHANGE
    assert.equal(writes.length, 0); // CHANGE
    assert.equal(fixture.writes.some(write => /UPDATE (Plants|PlantVarieties)|INSERT INTO (PlantTaskTemplates|PlantGrowthStages)/.test(write.sql)), false); // CHANGE
}); // CHANGE

test('defaults edits require write permission before changing any reusable values', async t => { // CHANGE
    const fixture = allocationSchedulerFixture(); t.after(() => fixture.api.__testWindow.document.defaultView.close()); // CHANGE
    const baseline = await fixture.api.readAllocationDefaults(fixture.draft); // CHANGE
    fixture.api.__testWindow.Trellis = { users: { isEnabled: () => true, getCurrentUser: () => ({ id: 'viewer' }) } }; // CHANGE: the domain writer checks its scheduler's graph and current actor.
    const before = fixture.writes.length; // CHANGE
    await assert.rejects(fixture.api.persistAllocationDefaultEdits(fixture.draft, { baseline, patch: { harvest_window_days: 14 } }, { enabled: false }), /permission/); // CHANGE
    assert.equal(fixture.writes.length, before); // CHANGE
}); // CHANGE

test('defaults editor disables Save again when timing edits are reverted', async t => { // CHANGE
    const fixture = allocationSchedulerFixture(); t.after(() => fixture.api.__testWindow.document.defaultView.close()); // CHANGE
    const { pending, dialog, save, harvest, change } = await editableAllocationDefaults(fixture), initial = harvest.value; // CHANGE
    change(14); await waitForAllocationState(() => !save.disabled); change(initial); await waitForAllocationState(() => save.disabled); // CHANGE
    [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Cancel').click(); await pending; // CHANGE
    assert.equal(fixture.writes.some(write => /^\s*(?:UPDATE|INSERT INTO|DELETE FROM)\s/i.test(write.sql)), false); // CHANGE
}); // CHANGE

test('edited lifecycle defaults are idempotent and reject concurrent timing changes', async t => { // CHANGE
    const fixture = allocationSchedulerFixture({ trackDefaultWrites: true, varietyOverrides: { notes: 'keep' } }); t.after(() => fixture.api.__testWindow.document.defaultView.close()); // CHANGE
    const baseline = await fixture.api.readAllocationDefaults(fixture.draft); // CHANGE
    const edits = { baseline, patch: { harvest_window_days: 14 }, template: { version: 2, rules: [] } }; // CHANGE
    fixture.defaultFailure.key = 'tasks'; // CHANGE
    await fixture.api.persistAllocationDefaultEdits(fixture.draft, edits, { enabled: false }); // CHANGE: legacy task-storage failures cannot affect explicit lifecycle saves.
    assert.equal(fixture.writes.filter(write => /UPDATE PlantVarieties/.test(write.sql)).length, 1); // CHANGE
    fixture.defaultFailure.key = ''; await fixture.api.persistAllocationDefaultEdits(fixture.draft, edits, { enabled: false }); // CHANGE
    assert.equal(fixture.writes.filter(write => /UPDATE PlantVarieties/.test(write.sql)).length, 1); // CHANGE
    assert.equal(fixture.writes.filter(write => /INSERT INTO VarietyTaskTemplates/.test(write.sql)).length, 0); // CHANGE
    fixture.getOverrides().harvest_window_days = 20; // CHANGE
    await assert.rejects(fixture.api.persistAllocationDefaultEdits(fixture.draft, edits, { enabled: false }), /defaults changed/); // CHANGE
}); // CHANGE

async function waitForSchedulerDialog(fixture) { // CHANGE
    const start = Date.now();
    while (!fixture.getDialog() && Date.now() - start < 10000) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(fixture.getDialog(), 'the full scheduler should open');
    return fixture.getDialog();
} // CHANGE

/** Open explicit required-default setup with the same demand-derived lifecycle used by allocation. */ // CHANGE
async function requiredDefaultsDialog(fixture, focusMissingDefault = null) { // CHANGE
    fixture.draft.lifecycle = await fixture.api.proposeLifecycle({ plant: fixture.plant, city: fixture.city, primaryDateISO: fixture.draft.actionStartISO, methodId: 'direct_sow.field', methodCategoryId: 'direct_sow', seasonStartYear: 2026 }); // CHANGE
    const status = await fixture.api.resolveAllocationDefaultStatus(fixture.draft); // CHANGE
    const pending = fixture.api.openAllocationScheduleDialog(fixture.ui, fixture.draft, { previewOnly: true, defaultStatus: status, requiredDefaults: status.missing, focusMissingDefault }); // CHANGE
    return { pending, dialog: await waitForSchedulerDialog(fixture), status }; // CHANGE
} // CHANGE

// Old-format allocation persistence was retired; native recipe commits are covered in trellis-references-ui.test.mjs. // CHANGE

test('required defaults save before creation, preserve variety overrides, return a preview, and do not save twice after Create', async () => { // CHANGE
    const fixture = allocationSchedulerFixture({ trackDefaultWrites: true, missingMethod: true, varietyOverrides: { spacing_cm: 17, notes: 'preserve' } }); // CHANGE
    const { pending, dialog, status } = await requiredDefaultsDialog(fixture, 'method'); assert.equal(status.missing.length, 2); // CHANGE
    const submit = Array.from(dialog.querySelectorAll('button')).find(button => button.textContent === 'Save defaults & preview'); // CHANGE
    submit.click(); submit.dispatchEvent(new dialog.ownerDocument.defaultView.Event('click')); // CHANGE: even queued repeated submission cannot duplicate default writes.
    const result = await Promise.race([pending, new Promise((_, reject) => setTimeout(() => reject(new Error(dialog.textContent.slice(-2200))), 1500))]); assert.equal(result.action, 'preview'); assert.equal(fixture.getGraphWrites(), 0); // CHANGE: report inline validation failures instead of leaving a pending dialog.
    assert.equal((await fixture.api.resolveAllocationDefaultStatus(result.draft)).complete, true); // CHANGE
    assert.equal(fixture.getOverrides().spacing_cm, 17); assert.equal(fixture.getOverrides().notes, 'preserve'); // CHANGE
    const defaultWrites = () => fixture.writes.filter(write => /UPDATE PlantVarieties|INSERT INTO VarietyTaskTemplates|INSERT INTO PlantGrowthStages/.test(write.sql)).length; // CHANGE
    assert.equal(defaultWrites(), 2); assert.equal(result.draft.saveLifecycleDefaults, false); // CHANGE
    await result.draft.commitAllocationDefaults(allocationNeighbor('created', 1, 7)); assert.equal(defaultWrites(), 2); // CHANGE
}); // CHANGE

// CHANGE: atomic setup failures and retries are covered by trellis-references-ui.test.mjs.

test('ordinary scheduler submission locks immediately and ignores forced duplicate clicks', async () => { // CHANGE
    const fixture = allocationSchedulerFixture(); // CHANGE
    const pending = fixture.api.openAllocationScheduleDialog(fixture.ui, fixture.draft, { previewOnly: true, defaultStatus: { complete: true, missing: [] } }); // CHANGE
    const dialog = await waitForSchedulerDialog(fixture); // CHANGE
    const submit = Array.from(dialog.querySelectorAll('button')).find(button => button.textContent === 'Preview Planting'); // CHANGE
    submit.click(); assert.equal(submit.disabled, true, 'normal saves must lock before asynchronous input loading'); // CHANGE
    submit.dispatchEvent(new fixture.api.__testWindow.document.defaultView.Event('click')); // CHANGE: exercise a queued event that bypasses the disabled-button UI.
    const result = await pending; assert.equal(result.action, 'preview'); assert.equal(fixture.getGraphWrites(), 0); // CHANGE
    submit.dispatchEvent(new fixture.api.__testWindow.document.defaultView.Event('click')); // CHANGE
    assert.equal(fixture.getGraphWrites(), 0); // CHANGE: a retained button cannot submit its closed dialog again.
}); // CHANGE

test('closing an ordinary scheduler during submission cancels pending work and leaves no graph changes', async () => { // CHANGE
    const fixture = allocationSchedulerFixture(); // CHANGE
    const pending = fixture.api.openAllocationScheduleDialog(fixture.ui, fixture.draft, { previewOnly: true, defaultStatus: { complete: true, missing: [] } }); // CHANGE
    const dialog = await waitForSchedulerDialog(fixture); // CHANGE
    const buttons = Array.from(dialog.querySelectorAll('button')); // CHANGE
    buttons.find(button => button.textContent === 'Preview Planting').click(); buttons.find(button => button.textContent === 'Cancel').click(); // CHANGE
    assert.equal((await pending).action, 'cancel'); // CHANGE
    await new Promise(resolve => setTimeout(resolve, 20)); assert.equal(fixture.getGraphWrites(), 0); assert.equal(dialog.isConnected, false); // CHANGE
}); // CHANGE

test('allocation Edit opens the full scheduler with fixed crop identity and returns preview without graph writes', async () => { // CHANGE
    const fixture = allocationSchedulerFixture();
    const { api, ui, draft } = fixture;
    const pending = api.openAllocationScheduleDialog(ui, draft, { previewOnly: true, defaultStatus: { complete: true, missing: [] } });
    const dialog = await waitForSchedulerDialog(fixture);
    assert.match(dialog.textContent, /Planting Scheduler/);
    assert.equal(dialog.querySelector('[data-allocation-crop-identity="fixed"]').textContent, draft.crop.label);
    for (const row of dialog.querySelectorAll('.usl-scheduler-row--crop-picker,.usl-scheduler-row--crop-variety')) { // CHANGE: responsive CSS cannot expose mutable crop controls.
        assert.equal(row.style.getPropertyPriority('display'), 'important');
        assert.equal(Array.from(row.querySelectorAll('button, input, select')).every(control => control.disabled), true);
    } // CHANGE
    const grownFor = Array.from(dialog.querySelectorAll('select')).find(select => select.closest('.usl-scheduler-row')?.textContent.includes('Grown for')); // CHANGE
    assert.ok(grownFor && grownFor.disabled, 'Year Plan growth stage must be visible and fixed'); // CHANGE
    const buttons = Array.from(dialog.querySelectorAll('button'));
    assert.ok(buttons.find(node => node.textContent === 'Tasks'));
    assert.ok(buttons.find(node => node.textContent === 'Schedule'));
    const date = Array.from(dialog.querySelectorAll('input[type="date"]')).find(node => node.value === '2026-04-01');
    assert.ok(date);
    assert.equal(date.readOnly, true); // CHANGE: allocation dates remain demand-derived even if an input event is dispatched.
    date.value = '2026-04-02'; date.dispatchEvent(new api.__testWindow.document.defaultView.Event('input', { bubbles: true }));
    buttons.find(node => node.textContent === 'Preview Planting').click();
    const result = await Promise.race([pending, new Promise((resolve, reject) => setTimeout(() => reject(new Error(dialog.textContent.slice(0, 1400))), 1500))]); // CHANGE: failed submission reports the actual inline validation reason.
    assert.equal(result.action, 'preview');
    assert.equal(result.draft.lifecycle.ok, true);
    assert.equal(result.draft.actionStartISO, '2026-04-01'); // CHANGE: lifecycle unlock never enables arbitrary allocation date edits.
    assert.ok(result.draft.taskPreview.length > 0);
    assert.equal(result.draft.lifecycle.attributePatch.task_template_json, JSON.stringify(result.draft.lifecycle.taskTemplate));
    assert.equal(fixture.getGraphWrites(), 0);
    assert.equal(fixture.writes.some(write => /^(INSERT|UPDATE|DELETE)\b/i.test(write.sql.trim())), false);
});

/** Wait for observable async allocation state rather than relying on a fixed recomputation delay. */ // CHANGE
async function waitForAllocationState(predicate) { // CHANGE
    const deadline = Date.now() + 10000; // CHANGE
    while (!predicate() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10)); // CHANGE
    assert.ok(predicate(), 'allocation state should settle'); // CHANGE
} // CHANGE

test('allocation locks lifecycle by default, preserves edits when relocked, and keeps footer defaults on Tasks', async () => { // CHANGE
    const fixture = allocationSchedulerFixture(); // CHANGE
    const pending = fixture.api.openAllocationScheduleDialog(fixture.ui, fixture.draft, { previewOnly: true }); // CHANGE
    const dialog = await waitForSchedulerDialog(fixture); // CHANGE
    const lock = dialog.querySelector('[data-allocation-lifecycle-lock]'); // CHANGE
    const harvest = Array.from(dialog.querySelectorAll('input')).find(input => input.closest('.usl-scheduler-row')?.textContent.includes('Harvest window')); // CHANGE
    const method = Array.from(dialog.querySelectorAll('select')).find(select => select.closest('.usl-scheduler-row')?.textContent.includes('Planting method')); // CHANGE
    assert.ok(lock.checked && harvest.disabled && method.disabled); // CHANGE
    const event = new fixture.api.__testWindow.document.defaultView.Event('change', { bubbles: true }); // CHANGE
    lock.checked = false; lock.dispatchEvent(event); // CHANGE
    assert.equal(harvest.disabled, false); assert.equal(method.disabled, false); // CHANGE
    assert.equal(dialog.querySelector('[data-allocation-start-date]').readOnly, true); // CHANGE
    harvest.value = '11'; lock.checked = true; lock.dispatchEvent(event); // CHANGE
    assert.equal(harvest.value, '11'); assert.equal(harvest.disabled, true); // CHANGE
    Array.from(dialog.querySelectorAll('button')).find(button => button.textContent === 'Tasks').click(); // CHANGE
    await waitForAllocationState(() => dialog.querySelector('.usl-scheduler-tab[data-active="true"]')?.textContent === 'Tasks'); // CHANGE
    assert.ok(dialog.querySelector('.usl-scheduler-footer [data-allocation-save-lifecycle]')); // CHANGE
    assert.equal(dialog.querySelector('[data-allocation-save-lifecycle]').checked, false); // CHANGE
    assert.equal(dialog.querySelector('[data-allocation-save-spacing]').disabled, true); // CHANGE
    Array.from(dialog.querySelectorAll('button')).find(button => button.textContent === 'Cancel').click(); // CHANGE
    assert.equal((await pending).action, 'cancel'); // CHANGE
}); // CHANGE

test('allocation tab navigation preserves an incomplete task and applies it only through Apply task and Preview Planting', async t => { // CHANGE
    const template = { version: 2, rules: [{ id: 'custom', title: 'Original task', taskTypeId: 'general', startAnchorStage: 'SOW', endMode: 'fixed_days', durationDays: 0 }] }; // CHANGE
    const fixture = allocationSchedulerFixture({ varietyTemplate: template }), view = fixture.api.__testWindow.document.defaultView; // CHANGE
    t.after(() => view.close()); // CHANGE
    const pending = fixture.api.openAllocationScheduleDialog(fixture.ui, fixture.draft, { previewOnly: true }); // CHANGE
    const dialog = await waitForSchedulerDialog(fixture), schedule = dialog.querySelector('.usl-scheduler-body').firstChild; // CHANGE
    Array.from(dialog.querySelectorAll('button')).find(button => button.textContent === 'Tasks').click(); // CHANGE
    const tasks = dialog.querySelector('.usl-scheduler-body').firstChild; // CHANGE
    tasks.querySelector('.usl-task-rule').click(); // CHANGE
    await waitForAllocationState(() => tasks.querySelector('[aria-label="Task instructions"]')); // CHANGE
    const instructions = tasks.querySelector('[aria-label="Task instructions"]'); instructions.value = 'Allocation draft notes'; // CHANGE
    const editor = instructions.closest('[data-trellis-surface="inset"]').parentElement; // CHANGE
    const title = Array.from(editor.querySelectorAll('.usl-scheduler-row')).find(row => row.textContent === 'Title').querySelector('input'); // CHANGE
    title.value = ''; // CHANGE: an incomplete rule must not prevent navigation or be silently applied.
    const writesBefore = fixture.writes.length; // CHANGE
    for (let index = 0; index < 3; index++) { // CHANGE
        Array.from(dialog.querySelectorAll('button')).find(button => button.textContent === 'Schedule').click(); // CHANGE
        assert.equal(dialog.querySelector('.usl-scheduler-body').firstChild, schedule); // CHANGE
        Array.from(dialog.querySelectorAll('button')).find(button => button.textContent === 'Tasks').click(); // CHANGE
        assert.equal(dialog.querySelector('.usl-scheduler-body').firstChild, tasks); // CHANGE
    } // CHANGE
    assert.equal(title.isConnected, true); assert.equal(title.value, ''); assert.equal(instructions.value, 'Allocation draft notes'); // CHANGE
    assert.equal(fixture.writes.length, writesBefore); assert.equal(fixture.getGraphWrites(), 0); // CHANGE
    title.value = 'Updated allocation task'; // CHANGE
    Array.from(editor.querySelectorAll('button')).find(button => button.textContent === 'Apply task').click(); // CHANGE
    await waitForAllocationState(() => tasks.querySelector('.usl-task-rule').textContent.includes('Updated allocation task') && !Array.from(editor.querySelectorAll('button')).find(button => button.textContent === 'Apply task').disabled); // CHANGE
    Array.from(dialog.querySelectorAll('button')).find(button => button.textContent === 'Schedule').click(); // CHANGE
    Array.from(dialog.querySelectorAll('button')).find(button => button.textContent === 'Tasks').click(); // CHANGE
    Array.from(dialog.querySelectorAll('button')).find(button => button.textContent === 'Preview Planting').click(); // CHANGE
    const result = await pending; assert.equal(result.action, 'preview'); // CHANGE
    assert.equal(result.draft.lifecycle.taskTemplate.rules[0].title, 'Updated allocation task'); // CHANGE
    assert.equal(result.draft.lifecycle.taskTemplate.rules[0].instructions, 'Allocation draft notes'); // CHANGE
    assert.equal(fixture.getGraphWrites(), 0); // CHANGE
}); // CHANGE

test('allocation lifecycle edits solve demand and wait for capacity revalidation before Preview', async () => { // CHANGE
    const fixture = allocationSchedulerFixture(); // CHANGE
    let candidate, finishFit; // CHANGE
    const pending = fixture.api.openAllocationScheduleDialog(fixture.ui, fixture.draft, { previewOnly: true, revalidateDraft: draft => { candidate = draft; return new Promise(resolve => { finishFit = resolve; }); } }); // CHANGE
    const dialog = await waitForSchedulerDialog(fixture); // CHANGE
    const view = fixture.api.__testWindow.document.defaultView; // CHANGE
    const lock = dialog.querySelector('[data-allocation-lifecycle-lock]'); // CHANGE
    lock.checked = false; lock.dispatchEvent(new view.Event('change')); // CHANGE
    const harvest = Array.from(dialog.querySelectorAll('input')).find(input => input.closest('.usl-scheduler-row')?.textContent.includes('Harvest window')); // CHANGE
    harvest.value = '14'; harvest.dispatchEvent(new view.Event('input')); // CHANGE
    const preview = Array.from(dialog.querySelectorAll('button')).find(button => button.textContent === 'Preview Planting'); // CHANGE
    assert.equal(preview.disabled, true); // CHANGE
    await waitForAllocationState(() => finishFit); // CHANGE
    assert.ok(candidate.lifecycle.attributePatch.harvest_start <= fixture.draft.targetDemandEndISO); // CHANGE
    assert.ok(candidate.lifecycle.attributePatch.harvest_end >= fixture.draft.targetDemandStartISO); // CHANGE
    finishFit({ ...candidate, ok: true, plantCount: 42, coveragePreview: { updated: true } }); // CHANGE
    await waitForAllocationState(() => !preview.disabled); // CHANGE
    assert.notEqual(dialog.querySelector('[data-allocation-start-date]').value, fixture.draft.actionStartISO); // CHANGE
    preview.click(); // CHANGE
    const result = await pending; // CHANGE
    assert.equal(result.draft.plantCount, 42); assert.equal(result.draft.coveragePreview.updated, true); // CHANGE
    assert.equal(result.draft.lifecycle.harvestWindowDays, 14); // CHANGE
    assert.equal(fixture.getGraphWrites(), 0); // CHANGE
    assert.equal(fixture.writes.some(write => /^(INSERT|UPDATE|DELETE)\b/i.test(write.sql.trim())), false); // CHANGE
}); // CHANGE

test('allocation discards older fits and blocks Preview when the latest bed fit fails', async () => { // CHANGE
    const fixture = allocationSchedulerFixture(); // CHANGE
    const fits = []; // CHANGE
    const pending = fixture.api.openAllocationScheduleDialog(fixture.ui, fixture.draft, { previewOnly: true, revalidateDraft: draft => new Promise(resolve => { fits.push({ draft, resolve }); }) }); // CHANGE
    const dialog = await waitForSchedulerDialog(fixture); // CHANGE
    const view = fixture.api.__testWindow.document.defaultView; // CHANGE
    const lock = dialog.querySelector('[data-allocation-lifecycle-lock]'); // CHANGE
    lock.checked = false; lock.dispatchEvent(new view.Event('change')); // CHANGE
    const harvest = Array.from(dialog.querySelectorAll('input')).find(input => input.closest('.usl-scheduler-row')?.textContent.includes('Harvest window')); // CHANGE
    const preview = Array.from(dialog.querySelectorAll('button')).find(button => button.textContent === 'Preview Planting'); // CHANGE
    harvest.value = '14'; harvest.dispatchEvent(new view.Event('input')); // CHANGE
    await waitForAllocationState(() => fits.length === 1); // CHANGE
    harvest.value = '10'; harvest.dispatchEvent(new view.Event('input')); // CHANGE
    await waitForAllocationState(() => fits.length === 2); // CHANGE
    fits[1].resolve({ ...fits[1].draft, ok: false, reason: 'No capacity for this lifecycle' }); // CHANGE
    await waitForAllocationState(() => dialog.textContent.includes('No capacity for this lifecycle')); // CHANGE
    fits[0].resolve({ ...fits[0].draft, ok: true }); // CHANGE
    await new Promise(resolve => setTimeout(resolve, 20)); // CHANGE
    assert.equal(preview.disabled, true); // CHANGE
    assert.equal(dialog.querySelector('[data-allocation-timing-comparisons]').children.length, 0); // CHANGE
    Array.from(dialog.querySelectorAll('button')).find(button => button.textContent === 'Cancel').click(); // CHANGE
    assert.equal((await pending).action, 'cancel'); // CHANGE
}); // CHANGE

test('allocation indoor method and lead-day edits refit demand and use transplant dates for offsets', async () => { // CHANGE
    const fixture = allocationSchedulerFixture({ neighbors: [allocationNeighbor('other', 2)] }); // CHANGE
    fixture.plant.days_transplant = 14; // CHANGE
    fixture.draft.harvestEnd = '2026-06-01'; // CHANGE
    fixture.draft.bedOccupancy = [{ groupId: 'other', bedId: 'bed', plantId: 2, plantName: 'Carrot', bedEntryISO: '2026-04-01', harvestEndISO: '2026-06-01' }]; // CHANGE
    const pending = fixture.api.openAllocationScheduleDialog(fixture.ui, fixture.draft, { previewOnly: true }); // CHANGE
    const dialog = await waitForSchedulerDialog(fixture); // CHANGE
    const view = fixture.api.__testWindow.document.defaultView; // CHANGE
    const lock = dialog.querySelector('[data-allocation-lifecycle-lock]'); // CHANGE
    lock.checked = false; lock.dispatchEvent(new view.Event('change')); // CHANGE
    const method = Array.from(dialog.querySelectorAll('select')).find(select => Array.from(select.options).some(option => option.textContent === 'Indoor transplant')); // CHANGE
    const indoor = Array.from(method.options).find(option => option.textContent === 'Indoor transplant'); // CHANGE
    method.value = indoor.value; method.dispatchEvent(new view.Event('change')); // CHANGE
    const preview = Array.from(dialog.querySelectorAll('button')).find(button => button.textContent === 'Preview Planting'); // CHANGE
    await waitForAllocationState(() => !preview.disabled && dialog.textContent.includes('Transplant date:')); // CHANGE
    const leadRow = Array.from(dialog.querySelectorAll('.usl-scheduler-row')).find(row => row.textContent.includes('Transplant lead')); // CHANGE
    const override = leadRow.querySelector('input[type="checkbox"]'); // CHANGE
    override.checked = true; override.dispatchEvent(new view.Event('change')); // CHANGE
    const lead = leadRow.querySelector('input[type="number"]'); // CHANGE
    lead.value = '21'; lead.dispatchEvent(new view.Event('input')); // CHANGE
    await waitForAllocationState(() => !preview.disabled); // CHANGE
    preview.click(); const result = (await pending).draft; // CHANGE
    assert.equal(result.methodId, 'transplant.indoor'); assert.equal(result.lifecycle.effectiveTransplantDays, 21); // CHANGE
    assert.equal(result.lifecycle.attributePatch.transplant_date, result.lifecycle.primaryDateISO); // CHANGE
    const actual = (new Date(result.lifecycle.primaryDateISO) - new Date('2026-04-01')) / 86400000; // CHANGE
    assert.equal(result.bedTimingComparisons[0].actualOffsetDays, actual); // CHANGE
    assert.ok(result.lifecycle.attributePatch.harvest_start <= fixture.draft.targetDemandEndISO); // CHANGE
    assert.ok(result.lifecycle.attributePatch.harvest_end >= fixture.draft.targetDemandStartISO); // CHANGE
}); // CHANGE

test('allocation no feasible demand fit clears harvest dates and blocks both Preview actions', async () => { // CHANGE
    const fixture = allocationSchedulerFixture(); // CHANGE
    fixture.draft.targetDemandStartISO = '2026-01-01'; fixture.draft.targetDemandEndISO = '2026-01-07'; // CHANGE: there is no in-year start that can mature in the first demand week.
    const pending = fixture.api.openAllocationScheduleDialog(fixture.ui, fixture.draft, { previewOnly: true }); // CHANGE
    const dialog = await waitForSchedulerDialog(fixture); // CHANGE
    const view = fixture.api.__testWindow.document.defaultView; // CHANGE
    const lock = dialog.querySelector('[data-allocation-lifecycle-lock]'); // CHANGE
    lock.checked = false; lock.dispatchEvent(new view.Event('change')); // CHANGE
    const harvest = Array.from(dialog.querySelectorAll('input')).find(input => input.closest('.usl-scheduler-row')?.textContent.includes('Harvest window')); // CHANGE
    harvest.value = '14'; harvest.dispatchEvent(new view.Event('input')); // CHANGE
    await waitForAllocationState(() => dialog.textContent.includes('No allocation fit:')); // CHANGE
    for (const name of ['Preview', 'Preview Planting']) assert.equal(Array.from(dialog.querySelectorAll('button')).find(button => button.textContent === name).disabled, true); // CHANGE
    assert.equal(dialog.querySelector('[data-allocation-timing-comparisons]').children.length, 0); // CHANGE
    Array.from(dialog.querySelectorAll('button')).find(button => button.textContent === 'Cancel').click(); // CHANGE
    await pending; // CHANGE
    assert.equal(fixture.writes.some(write => /^(INSERT|UPDATE|DELETE)\b/i.test(write.sql.trim())), false); // CHANGE
}); // CHANGE

test('allocation compares bed entry against all overlapping crops and omits off-axis markers', () => { // CHANGE
    const fixture = allocationSchedulerFixture(); // CHANGE
    const draft = { ...fixture.draft, lifecycle: { result: { timelines: [{ sow: new Date('2026-04-01'), transplant: new Date('2026-04-15'), harvestEnd: new Date('2026-06-01') }] } }, bedOccupancy: [ // CHANGE
        { groupId: 'a', bedId: 'bed', plantId: 2, plantName: 'Carrot', varietyName: 'Early', bedEntryISO: '2026-04-01', harvestEndISO: '2026-05-01' }, // CHANGE
        { groupId: 'b', bedId: 'bed', plantId: 2, plantName: 'Carrot', bedEntryISO: '2026-04-15', harvestEndISO: '2026-06-01' }, // CHANGE
        { groupId: 'old', bedId: 'bed', plantId: 3, plantName: 'Rosemary', bedEntryISO: '2020-01-01', harvestEndISO: '2030-01-01' }, // CHANGE
        { groupId: 'elsewhere', bedId: 'other', plantId: 2, bedEntryISO: '2026-04-01', harvestEndISO: '2026-06-01' }, // CHANGE
        { groupId: 'later', bedId: 'bed', plantId: 2, bedEntryISO: '2026-07-01', harvestEndISO: '2026-08-01' }, // CHANGE
        { groupId: 'bad', bedId: 'bed', plantId: 2, bedEntryISO: 'invalid', harvestEndISO: '2026-08-01' }, // CHANGE
        { groupId: 'bad-calendar', bedId: 'bed', plantId: 2, bedEntryISO: '2026-02-30', harvestEndISO: '2026-08-01' }, null, 'malformed' // CHANGE
    ] }; // CHANGE
    const rows = fixture.api.buildAllocationTimingComparisons(draft, [{ companionPlantId: 2, relationship: { recommendedStartOffsetDays: -7 } }]); // CHANGE
    assert.deepEqual(Array.from(rows, row => row.cellId), ['old', 'a', 'b']); // CHANGE
    assert.equal(rows[1].actualOffsetDays, 14); assert.equal(rows[1].recommendedOffsetDays, 7); assert.equal(rows[1].differenceDays, 7); // CHANGE
    assert.equal(rows[2].actualOffsetDays, 0); assert.equal(rows[0].recommendedOffsetDays, null); // CHANGE
    assert.equal(fixture.api.buildAllocationTimingComparisons({ ...draft, bedOccupancy: {} }).length, 0); // CHANGE
    assert.equal(fixture.api.buildAllocationTimingComparisons(draft, [null]).length, 3); // CHANGE
    const timeline = fixture.api.buildLifecycleTimelineViewModel({ seasonStartYear: 2026, overlappingPlantings: rows }); // CHANGE
    assert.deepEqual(Array.from(timeline.overlappingStarts, row => row.cellId), ['a', 'b']); // CHANGE
    assert.equal(timeline.bounds.startISO, '2026-01-01'); // CHANGE
    const direct = fixture.api.buildAllocationTimingComparisons({ ...draft, lifecycle: { result: { timelines: [{ sow: new Date('2026-04-01'), harvestEnd: new Date('2026-06-01') }] } } }); // CHANGE
    assert.equal(direct.find(row => row.cellId === 'a').actualOffsetDays, 0); // CHANGE
}); // CHANGE

test('allocation lifecycle defaults are opt-in and merge selected-variety overrides without timing writes', async () => { // CHANGE
    const fixture = allocationSchedulerFixture({ varietyOverrides: { days_maturity: 50, yield_per_plant_kg: 2 } }); // CHANGE
    const draft = { ...fixture.draft, methodId: 'transplant.indoor', methodCategoryId: 'transplant', lifecycle: { effectiveTransplantDays: 21, harvestWindowDays: 14 } }; // CHANGE
    await fixture.api.persistAllocationReusableDefaults(draft, { defaultStatus: { missing: [] } }); // CHANGE
    assert.equal(fixture.writes.some(write => /UPDATE\s+(Plants|PlantVarieties)/i.test(write.sql)), false); // CHANGE
    await fixture.api.persistAllocationReusableDefaults({ ...draft, saveLifecycleDefaults: true }, { defaultStatus: { missing: [] } }); // CHANGE
    const update = fixture.writes.find(write => /UPDATE\s+PlantVarieties/i.test(write.sql)); // CHANGE
    const saved = JSON.parse(update.params[0]); // CHANGE
    assert.deepEqual(saved, { days_maturity: 50, yield_per_plant_kg: 2, default_planting_method: 'transplant.indoor', default_planting_method_category: 'transplant', days_transplant: 21, harvest_window_days: 14 }); // CHANGE
    assert.equal(fixture.writes.some(write => /UPDATE\s+Plants\b|(?:UPDATE|INSERT INTO)\s+Companions\b/i.test(write.sql)), false); // CHANGE
    const merged = fixture.api.applyPlantOverrides({ default_planting_method: 'direct_sow.field', default_planting_method_category: 'direct_sow' }, { default_planting_method: 'transplant.indoor' }); // CHANGE
    assert.equal(merged.default_planting_method_category, 'transplant'); // CHANGE
    assert.equal(fixture.api.applyPlantOverrides(merged, { default_planting_method: '' }).default_planting_method, 'transplant.indoor'); // CHANGE
}); // CHANGE

test('allocation plant lifecycle defaults require first-time opt-in and variety methods preserve explicit selection and inheritance', async () => { // CHANGE
    const fixture = allocationSchedulerFixture({ varietyOverrides: { default_planting_method: 'transplant.indoor', default_planting_method_category: 'transplant', days_transplant: 21 } }); // CHANGE
    const draft = { ...fixture.draft, crop: { ...fixture.draft.crop, varietyId: '' }, plantResolution: { ...fixture.draft.plantResolution, varietyId: null }, methodId: 'transplant.indoor', methodCategoryId: 'transplant', lifecycle: { effectiveTransplantDays: 21, harvestWindowDays: 14 } }; // CHANGE
    await fixture.api.persistAllocationReusableDefaults(draft, { defaultStatus: { missing: ['method'] } }); // CHANGE
    assert.equal(fixture.writes.some(write => /UPDATE\s+Plants\b/i.test(write.sql)), false); // CHANGE
    await fixture.api.persistAllocationReusableDefaults({ ...draft, saveLifecycleDefaults: true }, { defaultStatus: { missing: ['method'] } }); // CHANGE
    const update = fixture.writes.find(write => /UPDATE\s+Plants\b/i.test(write.sql)); // CHANGE
    assert.ok(update); assert.ok(update.params.includes('transplant.indoor')); assert.ok(update.params.includes(14)); // CHANGE
    const effective = (await fixture.api.resolvePlantForPlanCrop({ plantId: 1, varietyId: 7 })).plant; // CHANGE
    assert.equal(effective.default_planting_method, 'transplant.indoor'); assert.equal(effective.days_transplant, 21); // CHANGE
    const base = (await fixture.api.resolvePlantForPlanCrop({ plantId: 1, varietyId: null })).plant; // CHANGE
    assert.equal(base.default_planting_method, 'direct_sow.field'); // CHANGE
    const explicit = await fixture.api.proposeLifecycle({ plant: effective, city: fixture.city, methodId: 'direct_sow.field', methodCategoryId: 'direct_sow', primaryDateISO: '2026-04-01', seasonStartYear: 2026, harvestWindowDays: 7 }); // CHANGE
    assert.equal(explicit.ok, true); assert.equal(explicit.methodId, 'direct_sow.field'); // CHANGE: an explicit allocation/Year Plan method takes priority over variety defaults.
}); // CHANGE

/** Minimal planted cell with actual spacing, for defaults captured after successful creation. */ // CHANGE
function allocationNeighbor(id, plantId, varietyId = '') { // CHANGE
    const attrs = { plant_id: String(plantId), variety_id: String(varietyId), plant_name: 'Carrot', spacing_x_cm: '20', spacing_y_cm: '25', layout_offset_x_cm: '3', layout_offset_y_cm: '4' }; // CHANGE
    return { id, getAttribute: key => attrs[key] ?? null, getGeometry: () => ({ x: 0, y: 0, width: 100, height: 100 }) }; // CHANGE
} // CHANGE

test('allocation spacing default starts unchecked for new active sets and explicit opt-in persists only after creation', async () => { // CHANGE
    const neighbor = allocationNeighbor('carrot', 2); // CHANGE
    const fixture = allocationSchedulerFixture({ neighbors: [neighbor] }); // CHANGE
    fixture.draft.bedOccupancy = [{ groupId: 'carrot', bedId: 'bed', plantId: 2, plantName: 'Carrot', bedEntryISO: '2026-04-01', harvestEndISO: '2026-06-01' }]; // CHANGE
    fixture.draft.lifecycle = await fixture.api.proposeLifecycle({ plant: fixture.plant, city: fixture.city, primaryDateISO: fixture.draft.actionStartISO, methodId: 'direct_sow.field', methodCategoryId: 'direct_sow', seasonStartYear: 2026 }); // CHANGE
    const pending = fixture.api.openAllocationScheduleDialog(fixture.ui, fixture.draft, { previewOnly: true, defaultStatus: { missing: [] } }); // CHANGE
    const dialog = await waitForSchedulerDialog(fixture); // CHANGE
    const spacing = dialog.querySelector('[data-allocation-save-spacing]'); // CHANGE
    assert.equal(spacing.checked, false); assert.equal(spacing.disabled, false); // CHANGE: new sets also require explicit permission to save reusable spacing defaults.
    assert.equal(dialog.querySelectorAll('[data-allocation-timing-row]').length, 1); // CHANGE
    assert.equal(dialog.querySelectorAll('[data-allocation-overlap-start]').length, 0); assert.ok(dialog.querySelector('[data-scheduler-context-date="carrot"]')); // CHANGE: compact nearby rows replace contextual marker lanes while retaining allocation comparisons.
    assert.match(dialog.querySelector('[data-allocation-timing-comparisons]').textContent, /No recommended offset/); // CHANGE
    spacing.checked = true; // CHANGE: persistence is authorized by the user's explicit checkbox choice, read when Preview is requested.
    Array.from(dialog.querySelectorAll('button')).find(button => button.textContent === 'Preview Planting').click(); // CHANGE
    const result = await pending; // CHANGE
    assert.equal(result.draft.saveSpacingDefaults, true); // CHANGE
    assert.equal(fixture.writes.some(write => /INSERT INTO CompanionSetLayoutDefaults/i.test(write.sql)), false); // CHANGE
    await assert.rejects(result.draft.commitAllocationDefaults(), /created planting/); // CHANGE
    const created = allocationNeighbor('created', 1, 7); // CHANGE
    await result.draft.commitAllocationDefaults(created); // CHANGE
    const insert = fixture.writes.find(write => /INSERT INTO CompanionSetLayoutDefaults/i.test(write.sql)); // CHANGE
    assert.ok(insert); // CHANGE
    const saved = insert.params.map(param => { try { return JSON.parse(param); } catch { return null; } }).find(value => value?.rows); // CHANGE
    assert.equal(saved.rows.length, 2); // CHANGE
    const proposed = saved.rows.find(row => row.varietyId === 7); // CHANGE
    assert.equal(proposed.spacingXCm, 20); assert.equal(proposed.offsetXCm, 3); // CHANGE
    assert.equal(fixture.writes.some(write => /(?:UPDATE|INSERT INTO)\s+Companions\b/i.test(write.sql)), false); // CHANGE
}); // CHANGE

test('allocation spacing default starts unchecked for existing exact and broad defaults and preserves explicit choice on reopen', async () => { // CHANGE
    for (const broad of [false, true]) { // CHANGE
        const fixture = allocationSchedulerFixture({ neighbors: [allocationNeighbor('carrot', 2)], setDefault: { crop_set_key: broad ? 'p:1+p:2' : 'p:2+v:7', layout_json: '{"rows":[]}' } }); // CHANGE
        fixture.draft.bedOccupancy = [{ groupId: 'carrot', bedId: 'bed', plantId: 2, bedEntryISO: '2026-04-01', harvestEndISO: '2026-06-01' }]; // CHANGE
        fixture.draft.lifecycle = await fixture.api.proposeLifecycle({ plant: fixture.plant, city: fixture.city, primaryDateISO: fixture.draft.actionStartISO, methodId: 'direct_sow.field', methodCategoryId: 'direct_sow', seasonStartYear: 2026 }); // CHANGE
        let pending = fixture.api.openAllocationScheduleDialog(fixture.ui, fixture.draft, { previewOnly: true }); // CHANGE
        let dialog = await waitForSchedulerDialog(fixture); // CHANGE
        const spacing = dialog.querySelector('[data-allocation-save-spacing]'); // CHANGE
        assert.equal(spacing.checked, false); assert.equal(spacing.disabled, false); // CHANGE
        Array.from(dialog.querySelectorAll('button')).find(button => button.textContent === 'Cancel').click(); // CHANGE
        await pending; // CHANGE
        fixture.draft.saveSpacingDefaults = true; // CHANGE
        pending = fixture.api.openAllocationScheduleDialog(fixture.ui, fixture.draft, { previewOnly: true }); // CHANGE
        await waitForAllocationState(() => fixture.getDialog() !== dialog); // CHANGE
        dialog = fixture.getDialog(); // CHANGE
        assert.equal(dialog.querySelector('[data-allocation-save-spacing]').checked, true); // CHANGE
        Array.from(dialog.querySelectorAll('button')).find(button => button.textContent === 'Cancel').click(); // CHANGE
        await pending; // CHANGE
    } // CHANGE
}); // CHANGE

test('allocation recommendation lookup preserves missing timing and normalizes both stored relationship directions', async () => { // CHANGE
    const fixture = allocationSchedulerFixture({ relationships: [ // CHANGE
        { relation_id: 1, source_plant_id: 1, companion_plant_id: 2, start_offset_days: 7, rating: 1 }, // CHANGE
        { relation_id: 2, source_plant_id: 3, companion_plant_id: 1, start_offset_days: 10, rating: 1 }, // CHANGE
        { relation_id: 3, source_plant_id: 1, companion_plant_id: 4, start_offset_days: null, rating: 1 } // CHANGE
    ] }); // CHANGE
    const relationships = await fixture.api.__testWindow.USL.scheduler.listAllocationOverlapRelationships(1); // CHANGE
    const draft = { ...fixture.draft, harvestEnd: '2026-06-01', bedOccupancy: [2, 3, 4].map(plantId => ({ groupId: String(plantId), bedId: 'bed', plantId, bedEntryISO: '2026-04-01', harvestEndISO: '2026-06-01' })) }; // CHANGE
    const comparisons = fixture.api.buildAllocationTimingComparisons(draft, relationships); // CHANGE
    assert.deepEqual(Array.from(comparisons, row => row.recommendedOffsetDays), [-7, 10, null]); // CHANGE
}); // CHANGE

test('allocation cancellation during revalidation cannot publish a fitted result', async () => { // CHANGE
    const fixture = allocationSchedulerFixture(); // CHANGE
    let fit; // CHANGE
    const pending = fixture.api.openAllocationScheduleDialog(fixture.ui, fixture.draft, { previewOnly: true, revalidateDraft: draft => new Promise(resolve => { fit = () => resolve({ ...draft, ok: true }); }) }); // CHANGE
    const dialog = await waitForSchedulerDialog(fixture); // CHANGE
    const view = fixture.api.__testWindow.document.defaultView; // CHANGE
    const lock = dialog.querySelector('[data-allocation-lifecycle-lock]'); // CHANGE
    lock.checked = false; lock.dispatchEvent(new view.Event('change')); // CHANGE
    const harvest = Array.from(dialog.querySelectorAll('input')).find(input => input.closest('.usl-scheduler-row')?.textContent.includes('Harvest window')); // CHANGE
    harvest.value = '12'; harvest.dispatchEvent(new view.Event('input')); // CHANGE
    await waitForAllocationState(() => fit); // CHANGE
    Array.from(dialog.querySelectorAll('button')).find(button => button.textContent === 'Cancel').click(); // CHANGE
    assert.equal((await pending).action, 'cancel'); // CHANGE
    const date = dialog.querySelector('[data-allocation-start-date]').value; // CHANGE
    fit(); await new Promise(resolve => setTimeout(resolve, 30)); // CHANGE
    assert.equal(dialog.querySelector('[data-allocation-start-date]').value, date); // CHANGE
    assert.equal(fixture.getGraphWrites(), 0); // CHANGE
}); // CHANGE

test('lifecycle proposals ignore legacy task defaults and respect explicit empty rules', async () => { // CHANGE
    const template = title => ({ version: 2, rules: [{ id: 'sow', title, startAnchorStage: 'SOW', endMode: 'fixed_days', durationDays: 0, repeatMode: 'none' }] });
    for (const [options, source, title] of [[{ varietyTemplate: template('Variety task'), plantTemplate: template('Plant task') }, 'method_builtin', 'Sow'], [{ plantTemplate: template('Plant task') }, 'method_builtin', 'Sow'], [{}, 'method_builtin', 'Sow']]) {
        const fixture = allocationSchedulerFixture(options);
        const proposal = await fixture.api.proposeLifecycle({ plant: fixture.plant, city: fixture.city, varietyId: 7, methodId: 'direct_sow.field', methodCategoryId: 'direct_sow', primaryDateISO: '2026-04-01', seasonStartYear: 2026 }); // CHANGE
        assert.equal(proposal.ok, true, proposal.reason);
        assert.equal(proposal.taskTemplateSource, source);
        assert.ok(proposal.taskPreview.some(task => task.title.includes(title)));
        const empty = await fixture.api.proposeLifecycle({ plant: fixture.plant, city: fixture.city, methodId: 'direct_sow.field', methodCategoryId: 'direct_sow', primaryDateISO: '2026-04-01', seasonStartYear: 2026, taskTemplate: { version: 2, rules: [] } }); // CHANGE
        assert.equal(empty.ok, true);
        assert.equal(empty.taskPreview.length, 0);
    }
});

test('full allocation scheduler cancellation and dismissal retain the draft without writes', async () => { // CHANGE
    for (const dismissal of ['Cancel', 'close']) {
        const fixture = allocationSchedulerFixture();
        const original = JSON.stringify(fixture.draft.crop);
        const pending = fixture.api.openAllocationScheduleDialog(fixture.ui, fixture.draft, { previewOnly: true });
        const dialog = await waitForSchedulerDialog(fixture);
        if (dismissal === 'close') fixture.ui.hideDialog();
        else Array.from(dialog.querySelectorAll('button')).find(node => node.textContent === 'Cancel').click();
        assert.equal((await pending).action, 'cancel');
        assert.equal(JSON.stringify(fixture.draft.crop), original);
        assert.equal(fixture.getGraphWrites(), 0);
        assert.equal(fixture.writes.some(write => /^(INSERT|UPDATE|DELETE)\b/i.test(write.sql.trim())), false);
    }
});

test('full allocation scheduler preserves explicitly empty rules when returning to preview', async () => { // CHANGE
    const fixture = allocationSchedulerFixture();
    fixture.draft.lifecycle = { taskTemplate: { version: 2, rules: [] }, taskTemplateSource: 'explicit' };
    const pending = fixture.api.openAllocationScheduleDialog(fixture.ui, fixture.draft, { previewOnly: true, defaultStatus: { complete: true, missing: [] } });
    const dialog = await waitForSchedulerDialog(fixture);
    Array.from(dialog.querySelectorAll('button')).find(node => node.textContent === 'Preview Planting').click();
    const result = await pending;
    assert.equal(result.draft.taskPreview.length, 0);
    assert.equal(result.draft.lifecycle.taskTemplate.rules.length, 0);
    assert.equal(fixture.getGraphWrites(), 0);
});

test('shared allocation result preserves relative task rules, rejects crop changes, and uses the fixed Year Plan growth-stage geometry', async () => { // CHANGE
    const fixture = allocationSchedulerFixture();
    const inputs = new fixture.api.ScheduleInputs({ ...makeInputs(fixture.api, { plant: fixture.api.applyGrowthStageToPlant(fixture.plant, fixture.api.normalizeGrowthStage({ stage_key: 'baby', stage_label: 'Baby', gdd_ratio: 0.25 })), city: fixture.city }), varietyId: 7, varietyName: 'Test variety' }); // CHANGE: scheduler inputs are immutable.
    const template = { version: 2, rules: [{ id: 'water', title: 'Water {plant}', startAnchorStage: 'SOW', startOffsetDays: 2, startOffsetDirection: 'after', endMode: 'fixed_days', durationDays: 1, repeatMode: 'interval', repeatEveryDays: 2, repeatUntilMode: 'x_times', repeatTimes: 3, repeatUntilAnchorStage: 'HARVEST_END' }] };
    const result = fixture.api.computeScheduleResult(inputs);
    const stageDraft = { ...fixture.draft, crop: { ...fixture.draft.crop, growthStageKey: 'baby', growthStageLabel: 'Baby' } }; // CHANGE
    const reviewed = await fixture.api.buildAllocationSchedulerResult(stageDraft, inputs, result, template); // CHANGE
    await assert.rejects(() => fixture.api.buildAllocationSchedulerResult(fixture.draft, inputs, result, template), /growth stage cannot change/); // CHANGE
    assert.equal(reviewed.lifecycle.taskTemplate, template);
    assert.equal(reviewed.taskPreview.length, 3);
    assert.equal(reviewed.plantResolution.plant.spacing_cm, 15);
    assert.equal(reviewed.lifecycle.attributePatch.spacing_cm, '15');
    await assert.rejects(() => fixture.api.buildAllocationSchedulerResult({ ...fixture.draft, crop: { ...fixture.draft.crop, plantId: '2' } }, inputs, result, template), /cannot change/);
});

test('companion metadata annotates crop options without changing suitability order', () => {
    const crops = [
        makeCrop({ plant_id: 1, plant_name: 'Late Crop', annual: 1, biennial: 0, perennial: 0 }),
        makeCrop({ plant_id: 2, plant_name: 'Best Crop', annual: 1, biennial: 0, perennial: 0 })
    ];
    const scores = new Map([
        ['1', { rankClass: 0, percentRemaining: 25, distanceDays: 0, hint: '25% window left' }],
        ['2', { rankClass: 0, percentRemaining: 80, distanceDays: 0, hint: '80% window left' }]
    ]);
    const metadata = new Map([
        ['1', { known: true, rating: 1, companionType: 'interplant', recommendedStartOffsetDays: 7 }],
        ['2', { known: false, recommendedStartOffsetDays: 0 }]
    ]);
    const groups = hooks.buildGroupedCropOptions(hooks.makeCropPickerOptions(crops, scores, metadata), { filter: 'annual' });
    assert.deepEqual(Array.from(groups[0].options, option => option.label), ['Best Crop', 'Late Crop']);
    assert.equal(groups[0].options[1].displayLabel, 'Late Crop - 25% window left - beneficial, interplant, +7d');
});

test('scheduler crop combobox syncs selection and renders companion badges', () => {
    const document = hooks.__testWindow.document;
    document.querySelectorAll('.usl-crop-combobox-panel').forEach(panel => panel.remove());
    const select = document.createElement('select');
    document.body.appendChild(select);
    const combo = hooks.createSchedulerCropCombobox(select);
    const groups = [{
        label: 'Annual crops',
        options: [{
            value: '7',
            label: 'Basil',
            displayLabel: 'Basil - 85% window left - beneficial, interplant, +7d',
            metadata: { known: true, rating: 1, companionType: 'interplant', recommendedStartOffsetDays: 7 }
        }]
    }];
    hooks.renderGroupedCropOptions(select, groups, '');
    combo.refresh(groups, '');
    combo.root.querySelector('button').click();
    const panel = document.body.querySelector('.usl-crop-combobox-panel');
    assert.ok(panel);
    assert.notEqual(panel.parentNode, combo.root);
    const option = panel.querySelector('[role="option"]');
    assert.match(option.textContent, /Basil/);
    assert.match(option.textContent, /85% window left/);
    assert.match(option.textContent, /beneficial/);
    option.click();
    assert.equal(select.value, '7');
});

test('scheduler crop combobox floats outside clipped containers and clamps to viewport', () => {
    const document = hooks.__testWindow.document;
    document.querySelectorAll('.usl-crop-combobox-panel').forEach(panel => panel.remove());
    const section = document.createElement('div');
    section.className = 'usl-scheduler-section';
    section.style.overflow = 'hidden';
    const select = document.createElement('select');
    section.appendChild(select);
    document.body.appendChild(section);
    const combo = hooks.createSchedulerCropCombobox(select);
    section.appendChild(combo.root);
    hooks.renderGroupedCropOptions(select, [{ label: 'Annual crops', options: [{ value: '1', label: 'Beet' }] }], '');
    combo.refresh([{ label: 'Annual crops', options: [{ value: '1', label: 'Beet' }] }], '');
    const button = combo.root.querySelector('button');
    button.getBoundingClientRect = () => ({ left: 100, top: 100, right: 420, bottom: 132, width: 320, height: 32 });
    button.click();
    const panel = document.body.querySelector('.usl-crop-combobox-panel');
    assert.ok(panel);
    assert.equal(panel.parentNode, document.body);
    assert.equal(panel.style.position, 'fixed');
    assert.equal(panel.style.left, '100px');
    assert.equal(panel.style.top, '136px');
    assert.equal(panel.style.width, '320px');
    assert.ok(Number.parseInt(panel.style.maxHeight, 10) <= 260);
});

test('scheduler crop combobox closes on outside click and Escape', () => {
    const document = hooks.__testWindow.document;
    const EventWindow = document.defaultView;
    document.querySelectorAll('.usl-crop-combobox-panel').forEach(panel => panel.remove());
    const select = document.createElement('select');
    const combo = hooks.createSchedulerCropCombobox(select);
    hooks.renderGroupedCropOptions(select, [{ label: 'Annual crops', options: [{ value: '1', label: 'Beet' }] }], '');
    combo.refresh([{ label: 'Annual crops', options: [{ value: '1', label: 'Beet' }] }], '');
    combo.root.querySelector('button').click();
    assert.ok(document.body.querySelector('.usl-crop-combobox-panel'));
    document.dispatchEvent(new EventWindow.Event('mousedown', { bubbles: true }));
    assert.equal(document.body.querySelector('.usl-crop-combobox-panel'), null);
    combo.root.querySelector('button').click();
    const input = document.body.querySelector('.usl-crop-combobox-panel input');
    const escapeEvent = new EventWindow.Event('keydown', { bubbles: true });
    Object.defineProperty(escapeEvent, 'key', { value: 'Escape' });
    input.dispatchEvent(escapeEvent);
    assert.equal(document.body.querySelector('.usl-crop-combobox-panel'), null);
});

test('scheduler crop combobox closes when the owning dialog is removed', async () => {
    const document = hooks.__testWindow.document;
    document.querySelectorAll('.usl-crop-combobox-panel').forEach(panel => panel.remove());
    const dialog = document.createElement('div');
    dialog.className = 'usl-scheduler-dialog';
    const select = document.createElement('select');
    const combo = hooks.createSchedulerCropCombobox(select);
    dialog.appendChild(combo.root);
    document.body.appendChild(dialog);
    const groups = [{ label: 'Annual crops', options: [{ value: '1', label: 'Beet' }] }];
    hooks.renderGroupedCropOptions(select, groups, '');
    combo.refresh(groups, '');
    combo.root.querySelector('button').click();
    assert.ok(document.body.querySelector('.usl-crop-combobox-panel'));
    dialog.remove();
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(document.body.querySelector('.usl-crop-combobox-panel'), null);
});

test('crop picker row uses custom layout without section overflow workaround', () => {
    assert.match(schedulerSource, /plantControlsWrap\.className = 'usl-scheduler-crop-picker-controls'/);
    assert.match(schedulerSource, /plantSelectRow\.row\.classList\.add\('usl-scheduler-row--crop-picker'\)/);
    assert.match(schedulerSource, /varietyRow\.row\.classList\.add\('usl-scheduler-row--crop-variety'\)/);
    assert.match(schedulerSource, /\.usl-scheduler-row-label\{flex:0 0 180px;/);
    assert.match(schedulerSource, /\.usl-scheduler-row--crop-picker\{display:grid!important;grid-template-columns:50px minmax\(120px,140px\) minmax\(0,1fr\) auto auto!important/);
    assert.match(schedulerSource, /\.usl-scheduler-row--crop-variety > \.usl-scheduler-row-label\{flex:0 0 50px!important\}/);
    assert.match(schedulerSource, /\.usl-scheduler-crop-combobox-wrap\{grid-column:3;min-width:0!important;width:100%!important\}/);
    assert.match(schedulerSource, /\.usl-crop-combobox-button\{min-height:32px;min-width:0!important;overflow:hidden;/);
    assert.match(schedulerSource, /\.usl-scheduler-crop-action\{width:auto!important;min-width:36px!important;flex:0 0 auto!important;white-space:nowrap!important;justify-self:end!important\}/);
    assert.match(schedulerSource, /\.usl-scheduler-row--crop-variety > :not\(label\)\{min-width:0!important\}/);
    assert.match(schedulerSource, /@media \(max-width:900px\)\{\.usl-scheduler-row--crop-picker\{grid-template-columns:50px minmax\(120px,1fr\) auto auto!important\}[\s\S]*\.usl-scheduler-crop-action\{grid-row:3\}/);
    assert.doesNotMatch(schedulerSource, /\.usl-scheduler-crop-combobox-wrap\{grid-column:3;min-width:280px/);
    assert.match(schedulerSource, /\.usl-scheduler-section\{[^}]*overflow:hidden/);
    assert.doesNotMatch(schedulerSource, /plantSection\.wrap\.classList\.add\('usl-scheduler-section--allow-popover'\)/);
});

test('dialogs do not persist resolved city onto the source while opening', () => { // CHANGE
    const openingSource = schedulerSource.slice(schedulerSource.indexOf('async function openScheduleDialogForTarget('), schedulerSource.indexOf('async function openDerivedScheduleDialog(')); // CHANGE
    assert.doesNotMatch(openingSource, /setAttr\(cell, 'city_(?:id|name)'/); // CHANGE
    assert.match(schedulerSource, /city_id: city\.city_id != null \? String\(city\.city_id\) : '',/);
});

test('scheduler requires inherited city instead of silently falling back to first city', () => {
    assert.match(schedulerSource, /Scheduler city is not set\. Select a project city in Garden Settings before scheduling\./);
    assert.doesNotMatch(schedulerSource, /const initialCityRow =[\s\S]*\|\| cities\[0\];/);
    assert.doesNotMatch(schedulerSource, /cityOpts\.find\(o => o\.label === initialCityName\)\?\.value \|\| cityOpts\[0\]\?\.value/);
});

test('derived save creates sibling after validation and rolls it back on save failure', () => {
    assert.match(schedulerSource, /const scheduleResult = computeScheduleResult\(inputs\);[\s\S]*if \(derivedContext\.operation === 'create'\) \{[\s\S]*createdDerivedCell = createSibling\(graph, relationshipSourceCell/);
    assert.match(schedulerSource, /bedTargetCreation = \{ createTargetCell: \(\) => \{ createdDerivedCell = createSibling/); // CHANGE: deferred creation belongs to the common transaction.
    assert.match(schedulerSource, /const targetLayoutPatch = Object\.assign\(\{\}, derivedRelationshipPatch, layoutGraphApplication\.targetPatch \|\| \{\}\);/);
    assert.match(schedulerSource, /await applyScheduleToGraph\(ui, targetCell, inputs,[\s\S]*targetAttributePatch: targetLayoutPatch[\s\S]*preserveTargetGeometry: !!derivedContext/);
    assert.match(schedulerSource, /catch \(saveError\) \{[\s\S]*if \(createdDerivedCell\) removeDerivedSiblingIfPresent\(ui\?\.editor\?\.graph, createdDerivedCell\);[\s\S]*throw saveError/);
    assert.match(schedulerSource, /targetGroupId: cell\.id/);
});

test('existing legacy companion metadata opens as an ordinary schedule edit', () => {
    assert.match(schedulerSource, /async function resolveExistingDerivedScheduleContext\(cell, selectedPlant, allPlants, context = \{\}\)/);
    assert.match(schedulerSource, /if \(mode !== 'companion'\) return null;/);
    assert.match(schedulerSource, /const sourceCell = model\.getCell\(sourceId\);[\s\S]*if \(!sourceCell \|\| !isTilerGroup\(sourceCell\)\) return null;/);
    assert.match(schedulerSource, /derived\.operation = 'edit';/);
    assert.match(schedulerSource, /derived\.defaultPrimaryStartISO = '';/);
    assert.match(schedulerSource, /else \{[\s\S]*derivedContext = null; \/\/ CHANGE: legacy companion cells edit as ordinary plantings; old metadata remains inert\./);
    assert.doesNotMatch(schedulerSource, /derivedContext = await resolveExistingDerivedScheduleContext\(cell, selectedPlant, plants/);
});

test('companion timing help shows recommended and current actual offsets', () => {
    assert.match(schedulerSource, /Recommended offset: [\s\S]*current actual offset:/);
    assert.match(schedulerSource, /updateCompanionTimingHelp\(\);[\s\S]*syncStateFromControls\(\);/);
    assert.match(schedulerSource, /const scheduleGapHint = document\.createElement\('span'\)/);
    assert.match(schedulerSource, /firstSowRowObj\.row\.appendChild\(scheduleGapHint\)/);
    assert.match(schedulerSource, /updateScheduleGapHint\(\);/);
    assert.match(schedulerSource, /scheduleGapTooltipText = ''; \/\/ CHANGE: occupancy relationship context is shown inline beside Start/); // CHANGE: occupancy hints no longer duplicate into the Start tooltip.
    assert.match(schedulerSource, /setTooltip\(startInput, \[scheduleGapTooltipText, companionTimingTooltipText\]/); // CHANGE: companion timing remains the only populated Start tooltip contributor.
});

test('guided companion creation writes ordinary layout, not relationship identity metadata', () => {
    const sourceCell = {
        id: 'source-1',
        getAttribute: key => ({ plant_id: '11', sow_date: '2026-04-01', harvest_end: '2026-08-01' }[key] || '')
    };
    const sourcePlant = makeCrop({ plant_id: 11, annual: 1, biennial: 0, perennial: 0 });
    const targetPlant = makeCrop({ plant_id: 22, annual: 1, biennial: 0, perennial: 0 });
    const result = { timelines: [{ sow: new Date('2026-04-15T00:00:00Z'), harvestEnd: new Date('2026-07-01T00:00:00Z') }] };
    const context = {
        mode: 'companion',
        sourcePlant,
        sourceOccupancy: hooks.sourceOccupancyWindowForDerived(sourceCell, sourcePlant),
        relationshipByPlantId: new Map([['22', { relationId: 9, rating: 1, companionType: 'interplant', recommendedStartOffsetDays: 7 }]])
    };
    const patch = hooks.buildDerivedRelationshipPatch(sourceCell, targetPlant, result, context);
    assert.equal(patch.derived_mode, undefined);
    assert.equal(patch.derived_source_group_id, undefined);
    assert.equal(patch.derived_source_plant_id, undefined);
    assert.equal(patch.derived_target_plant_id, undefined);
    assert.equal(patch.companion_start_offset_days, undefined);
    assert.equal(patch.companion_recommended_start_offset_days, undefined);
});

test('guided companion layout patch materializes only ordinary spacing and offsets', () => {
    const sourceCell = {
        id: 'source-layout',
        getGeometry: () => ({ x: 10, y: 20, width: 120, height: 80 }),
        getAttribute: key => ({ plant_id: '11', sow_date: '2026-04-01', harvest_end: '2026-08-01', spacing_x_cm: '40', spacing_y_cm: '50' }[key] || '')
    };
    const targetPlant = makeCrop({ plant_id: 22, spacing_cm: 30, spacing_x_cm: 25, spacing_y_cm: 35, veg_diameter_cm: 18 });
    const relationship = { relationId: 9, rating: 1, companionType: 'interplant', recommendedStartOffsetDays: 7, layoutTemplate: 'staggered', layoutSpacingXCm: 20, layoutSpacingYCm: 22, layoutOffsetXCm: 12, layoutOffsetYCm: -6 };
    const result = { timelines: [{ sow: new Date('2026-04-15T00:00:00Z'), harvestEnd: new Date('2026-07-01T00:00:00Z') }] };
    const patch = hooks.buildDerivedRelationshipPatch(sourceCell, targetPlant, result, {
        mode: 'companion',
        sourceOccupancy: hooks.sourceOccupancyWindowForDerived(sourceCell, makeCrop({ plant_id: 11 })),
        relationshipByPlantId: new Map([['22', relationship]])
    });
    assert.equal(patch.companion_layout_template, undefined);
    assert.equal(patch.spacing_x_cm, '20');
    assert.equal(patch.spacing_y_cm, '22');
    assert.equal(patch.companion_offset_x_cm, null);
    assert.equal(patch.companion_offset_y_cm, null);
    assert.equal(patch.layout_offset_x_cm, '12');
    assert.equal(patch.layout_offset_y_cm, '-6');
    assert.equal(patch.veg_diameter_cm, '18');
});

test('layout preview model renders no-bed and clamps companion placement', () => {
    const noBed = hooks.buildLayoutPreviewModel({ requireRealBed: true });
    assert.equal(noBed.status, 'no-bed');
    const model = hooks.buildLayoutPreviewModel({
        bedRect: { x: 0, y: 0, width: 100, height: 60 },
        sourceRect: { x: 70, y: 20, width: 40, height: 30 },
        sourceSpacing: { spacingXCm: 10, spacingYCm: 10 },
        layout: { spacingXCm: 10, spacingYCm: 10, offsetXCm: 80, offsetYCm: 0 },
        showCompanion: true
    });
    assert.equal(model.status, 'ok');
    assert.equal(model.clamped, true);
    assert.ok(model.companion.x <= 60);
    const dense = hooks.computePreviewPlantCircles({ x: 0, y: 0, width: 400, height: 400 }, 1, 1, { maxCircles: 12 });
    assert.equal(dense.circles.length, 12);
    assert.equal(dense.summarized, true);
    const normalDense = hooks.computePreviewPlantCircles({ x: 0, y: 0, width: 40, height: 40 }, 1, 1);
    assert.equal(normalDense.circles.length, normalDense.total);
    assert.equal(normalDense.summarized, false);
    assert.ok(normalDense.circles[0].r > 2);
});

test('spacing preview model uses tiler-faithful draft group copies with a 1000 circle cap', () => {
    let call = null;
    const cell = {
        id: 'carrot-group',
        getAttribute: key => ({ tiler_group: '1', plant_abbr: 'CAR', label: 'Carrot' }[key] || '')
    };
    const graph = {
        getModel() {
            return {
                getCell(id) {
                    return id === 'carrot-group' ? cell : null;
                }
            };
        }
    };
    hooks.__testWindow.USL = hooks.__testWindow.USL || {};
    hooks.__testWindow.USL.tiler = {
        buildDraftTilerGroupPreview(activeGraph, groupCell, draft, opts) {
            call = { activeGraph, groupCell, draft, opts };
            return {
                status: 'ok',
                rect: draft.rect,
                label: 'Carrot',
                abbr: 'CAR',
                groupLabelFontPx: 12,
                groupLabelBandPx: 21,
                rotationDeg: 15,
                circles: [{ x: 14, y: 28, r: 7, label: 'CAR', fontPx: 8 }],
                total: 1002,
                rendered: 1000,
                capped: true,
                lodCollapsed: false
            };
        }
    };

    const model = hooks.layoutTools.buildSpacingPreviewModel(graph, [{
        cellId: 'carrot-group',
        enabled: true,
        label: 'Carrot',
        rect: { x: 10, y: 20, width: 90, height: 70 },
        spacingXCm: 20,
        spacingYCm: 25,
        offsetXCm: 3,
        offsetYCm: 4
    }]);

    assert.equal(call.activeGraph, graph);
    assert.equal(call.groupCell, cell);
    assert.equal(call.draft.maxCircles, 1000);
    assert.equal(JSON.stringify(call.opts), '{}');
    assert.equal(model.rows[0].groupPreview.label, 'Carrot');
    assert.equal(model.rows[0].groupPreview.rotationDeg, 15);
    assert.equal(model.rows[0].dots.circles[0].label, 'CAR');
    assert.equal(model.rows[0].dots.summarized, true);
    assert.match(model.warning, /Carrot: Preview capped at 1000 of 1002 plants/);
    assert.equal(model.rows[0].groupPreview.lodCollapsed, false);
});

test('spacing preview model preserves rotated bed context rows without status noise', () => {
    let calls = [];
    const bed = { id: 'bed-1', getAttribute: key => ({ garden_bed: '1', label: 'Bed 1' }[key] || '') };
    const edited = { id: 'carrot-group', getAttribute: key => ({ tiler_group: '1', plant_abbr: 'CAR', label: 'Carrot' }[key] || '') };
    const context = { id: 'lettuce-group', getAttribute: key => ({ tiler_group: '1', plant_abbr: 'LET', label: 'Lettuce' }[key] || '') };
    const graph = {
        getCellStyle: cell => ({ rotation: cell === bed ? -30 : 0 }), // CHANGE: the bed angle is independent of the planting angles.
        getModel() {
            return {
                getCell(id) {
                    return ({ 'bed-1': bed, 'carrot-group': edited, 'lettuce-group': context }[id] || null);
                }
            };
        }
    };
    hooks.__testWindow.USL = hooks.__testWindow.USL || {};
    hooks.__testWindow.USL.tiler = {
        buildDraftTilerGroupPreview(activeGraph, groupCell, draft, opts) {
            calls.push({ activeGraph, groupCell, draft, opts });
            return {
                status: 'ok',
                rect: draft.rect,
                label: groupCell.id,
                abbr: groupCell.id.slice(0, 3).toUpperCase(),
                groupLabelFontPx: 12,
                groupLabelBandPx: 21,
                rotationDeg: opts.rotationDeg,
                circles: [],
                total: 0,
                actual: 0,
                rendered: 0,
                capped: false,
                lodCollapsed: false
            };
        }
    };

    const model = hooks.layoutTools.buildSpacingPreviewModel(graph, [
        {
            cellId: 'carrot-group', rotationDeg: 37, // CHANGE
            bedId: 'bed-1',
            enabled: true,
            previewBedContext: true,
            label: 'Carrot',
            rect: { x: 10, y: 20, width: 90, height: 70 },
            bedRect: { x: 0, y: 0, width: 200, height: 100 }
        },
        {
            cellId: 'lettuce-group', rotationDeg: 90, // CHANGE
            bedId: 'bed-1',
            enabled: false,
            previewOnly: true,
            previewBedContext: true,
            label: 'Lettuce',
            rect: { x: 100, y: 20, width: 70, height: 70 },
            bedRect: { x: 0, y: 0, width: 200, height: 100 }
        }
    ]);

    assert.equal(calls.length, 2);
    assert.equal(calls[0].opts.rotationDeg, 37); // CHANGE: retain the edited group angle.
    assert.equal(calls[1].opts.rotationDeg, 90); // CHANGE: retain unchanged context group angles.
    assert.equal(JSON.stringify(model.bedPreview), JSON.stringify({ cellId: 'bed-1', rect: { x: 0, y: 0, width: 200, height: 100 }, rotationDeg: -30 }));
    assert.equal(model.status, 'invalid');
    assert.match(model.warning, /Carrot: No plants remain inside the planting area/);
    assert.doesNotMatch(model.warning, /Lettuce/);
});

test('active companion layout templates compute distinct placements', () => {
    const anchor = { x: 10, y: 20, width: 100, height: 80 };
    const companion = { x: 10, y: 20, width: 60, height: 40 };
    const bed = { x: 0, y: 0, width: 260, height: 160 };
    const anchorSpacing = { spacingXCm: 40, spacingYCm: 30 };
    const beside = hooks.computeActiveCompanionPlacement(anchor, companion, bed, { template: 'beside', spacingXCm: 20, offsetXCm: 0, offsetYCm: 0 }, anchorSpacing);
    const staggered = hooks.computeActiveCompanionPlacement(anchor, companion, bed, { template: 'staggered', offsetXCm: 0, offsetYCm: 0 }, anchorSpacing);
    const interplant = hooks.computeActiveCompanionPlacement(anchor, companion, bed, { template: 'interplant', offsetXCm: 0, offsetYCm: 0 }, anchorSpacing);
    assert.notDeepEqual({ x: beside.x, y: beside.y }, { x: staggered.x, y: staggered.y });
    assert.notDeepEqual({ x: beside.x, y: beside.y }, { x: interplant.x, y: interplant.y });
    assert.equal(interplant.width, anchor.width);
    assert.equal(interplant.height, anchor.height);
    assert.equal(interplant.interplant, true);
});

test('multi-companion preview model renders anchor and all companions with warnings', () => {
    const model = hooks.buildCompanionLayoutPreviewModel({
        bedRect: { x: 0, y: 0, width: 180, height: 120 },
        anchorRow: { plantId: 1, label: 'Carrot', rect: { x: 20, y: 20, width: 80, height: 50 }, spacingXCm: 20, spacingYCm: 20, offsetXCm: 10, offsetYCm: 10 },
        companionRows: [
            { plantId: 2, label: 'Lettuce', rect: { x: 0, y: 0, width: 40, height: 40 }, template: 'staggered', spacingXCm: 18, spacingYCm: 18, offsetXCm: 20, offsetYCm: 12 },
            { plantId: 3, label: 'Tomato', rect: { x: 0, y: 0, width: 80, height: 80 }, template: 'beside', spacingXCm: 30, spacingYCm: 30, offsetXCm: 300, offsetYCm: 0 }
        ],
        requireRealBed: true
    });
    assert.equal(model.status, 'ok');
    assert.equal(model.rows.length, 3);
    assert.equal(model.rows[0].role, 'anchor');
    assert.equal(model.rows[0].rect.x, 20);
    assert.equal(model.rows[1].rect.x, 0);
    assert.ok(model.rows[0].dots.circles[0].x > model.rows[0].rect.x); // CHANGE: positive planting offsets move the internal grid rightward.
    assert.ok(model.rows[2].dots.omitted > 0); // CHANGE: out-of-bed offset centers are omitted rather than clamped.
    assert.match(model.warning, /Tomato: Plants outside bed omitted/);
});

test('saved plant-set defaults select their saved anchor when opened from another set member', () => {
    const selected = { id: 'lettuce', getAttribute: key => key === 'plant_id' ? '2' : '' };
    const savedAnchor = { id: 'carrot', getAttribute: key => key === 'plant_id' ? '1' : '' };
    const tomato = { id: 'tomato', getAttribute: key => key === 'plant_id' ? '3' : '' };
    const anchor = hooks.selectCompanionLayoutAnchorFromSet([selected, savedAnchor, tomato], { anchorPlantId: 1 }, selected);
    assert.equal(anchor.id, 'carrot');
    const fallback = hooks.selectCompanionLayoutAnchorFromSet([selected, tomato], { anchorPlantId: 9 }, selected);
    assert.equal(fallback.id, 'lettuce');
});

test('interplant preview offsets alternating row and column parity like the tiler', () => {
    const model = hooks.buildCompanionLayoutPreviewModel({
        bedRect: { x: 0, y: 0, width: 160, height: 120 },
        anchorRow: { plantId: 1, label: 'Carrot', rect: { x: 0, y: 0, width: 100, height: 100 }, spacingXCm: 20, spacingYCm: 20 },
        companionRows: [{ plantId: 2, label: 'Lettuce', rect: { x: 0, y: 0, width: 100, height: 100 }, template: 'interplant', spacingXCm: 20, spacingYCm: 20, offsetXCm: 0, offsetYCm: 0 }],
        requireRealBed: true
    });
    const companionDots = model.rows.find(row => row.role === 'companion').dots.circles;
    const row0col0 = companionDots.find(dot => dot.row === 0 && dot.col === 0);
    const row0col1 = companionDots.find(dot => dot.row === 0 && dot.col === 1);
    const row1col0 = companionDots.find(dot => dot.row === 1 && dot.col === 0);
    assert.equal(row0col0.x, 20); // CHANGE: 20 cm spacing, 10 cm half step.
    assert.equal(row0col0.y, 20); // CHANGE: 20 cm spacing, 10 cm half step.
    assert.equal(row0col1.x, 30); // CHANGE: 20 cm spacing, 10 cm half step.
    assert.equal(row0col1.y, 10); // CHANGE: 20 cm spacing, 10 cm half step.
    assert.equal(row1col0.x, 10); // CHANGE: 20 cm spacing, 10 cm half step.
    assert.equal(row1col0.y, 30); // CHANGE: 20 cm spacing, 10 cm half step.
});

test('layout patches write spacing and bed-relative offsets for current planting rows', () => {
    const patch = hooks.plantingLayoutAttributePatch({
        role: 'anchor',
        spacingXCm: 18,
        spacingYCm: 24,
        vegDiameterCm: 12,
        offsetXCm: 30,
        offsetYCm: 6
    });
    assert.equal(patch.spacing_x_cm, '18');
    assert.equal(patch.spacing_y_cm, '24');
    assert.equal(patch.veg_diameter_cm, '12');
    assert.equal(patch.layout_offset_x_cm, '30');
    assert.equal(patch.layout_offset_y_cm, '6');
    assert.equal(patch.companion_offset_x_cm, null);
    assert.equal(patch.companion_offset_y_cm, null);

    const companionPatch = hooks.plantingLayoutAttributePatch({
        role: 'companion',
        template: 'interplant',
        spacingXCm: 10,
        spacingYCm: 10,
        offsetXCm: 40,
        offsetYCm: 8
    });
    assert.equal(companionPatch.companion_layout_template, undefined);
    assert.equal(companionPatch.companion_offset_x_cm, null);
    assert.equal(companionPatch.companion_offset_y_cm, null);
    assert.equal(companionPatch.layout_offset_x_cm, '40');
    assert.equal(companionPatch.layout_offset_y_cm, '8');
});

test('companion set layout defaults use unordered crop identities and collapse duplicates', () => {
    const rows = [
        { plantId: 2, varietyId: 20, plantName: 'Basil', varietyName: 'Thai', spacingXCm: 18, spacingYCm: 20, offsetXCm: 3, offsetYCm: 4 },
        { plantId: 1, plantName: 'Tomato', spacingXCm: 50, spacingYCm: 60, offsetXCm: 0, offsetYCm: 0 },
        { plantId: 2, varietyId: 20, plantName: 'Basil duplicate', spacingXCm: 99, spacingYCm: 99, offsetXCm: 9, offsetYCm: 9 }
    ];
    assert.equal(hooks.CompanionSetLayoutDefaultModel.cropSetKey(rows), 'p:1+v:20'); // CHANGE: set defaults are unordered and variety-specific when a variety exists.
    assert.equal(hooks.CompanionSetLayoutDefaultModel.cropSetKey(rows, true), 'p:1+p:2'); // CHANGE: plant-level fallback ignores varieties.
    const normalized = hooks.CompanionSetLayoutDefaultModel.normalizeLayout(rows);
    assert.equal(normalized.cropSetKey, 'p:1+v:20');
    assert.equal(normalized.rows.length, 2);
    assert.deepEqual(JSON.parse(JSON.stringify(normalized.rows.map(row => row.identityKey))), ['v:20', 'p:1']);
    assert.equal(Object.prototype.hasOwnProperty.call(normalized.rows[0], 'template'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(normalized.rows[0], 'anchorPlantId'), false);
});

test('graph-created companion pairs get an in-memory relationship before DB default save', () => {
    const sourcePlant = makeCrop({ plant_id: 11, plant_name: 'Tomato' });
    const companionPlant = makeCrop({ plant_id: 22, plant_name: 'Basil' });
    const relationship = hooks.buildGraphCreatedCompanionRelationship(sourcePlant, companionPlant, { startOffsetDays: -3, layoutTemplate: 'staggered', layoutOffsetXCm: 12 });
    assert.equal(relationship.relationId, '');
    assert.equal(relationship.sourcePlantId, '11');
    assert.equal(relationship.companionPlantId, '22');
    assert.equal(relationship.p1, 'Tomato');
    assert.equal(relationship.p2, 'Basil');
    assert.equal(relationship.recommendedStartOffsetDays, -3);
    assert.equal(relationship.layoutTemplate, 'staggered');
    assert.equal(relationship.layoutOffsetXCm, 12);
    assert.equal(relationship.graphCreated, true);
});

test('scheduler companion layout reads prefer current planting offsets over legacy companion offsets', () => {
    assert.match(schedulerSource, /layoutOffsetXCm: finiteNumberOrNull\(companionCell\?\.getAttribute\?\.\('layout_offset_x_cm'\)\) \?\? finiteNumberOrNull\(companionCell\?\.getAttribute\?\.\('companion_offset_x_cm'\)\)/); // CHANGE: graph-created relationship fallback must not shadow edited planting offsets.
    assert.match(schedulerSource, /layoutOffsetYCm: finiteNumberOrNull\(companionCell\?\.getAttribute\?\.\('layout_offset_y_cm'\)\) \?\? finiteNumberOrNull\(companionCell\?\.getAttribute\?\.\('companion_offset_y_cm'\)\)/);
    assert.match(schedulerSource, /x: readCellLayoutNumber\(companionCell, 'layout_offset_x_cm'\) \?\? readCellLayoutNumber\(companionCell, 'companion_offset_x_cm'\)/); // CHANGE: companion rows display the canonical planting offset when both attrs exist.
    assert.match(schedulerSource, /y: readCellLayoutNumber\(companionCell, 'layout_offset_y_cm'\) \?\? readCellLayoutNumber\(companionCell, 'companion_offset_y_cm'\)/);
    assert.match(schedulerSource, /layoutOffsetXCm: finiteNumberOrNull\(cell\.getAttribute\?\.\('layout_offset_x_cm'\)\) \?\? finiteNumberOrNull\(cell\.getAttribute\?\.\('companion_offset_x_cm'\)\)/); // CHANGE: legacy schedule edits preserve fallback without overriding canonical offsets.
});

test('derived schedule helpers gate companion lifecycle and compute turnover gaps', () => {
    const annual = makeCrop({ plant_id: 1, annual: 1, biennial: 0, perennial: 0 });
    const perennial = makeCrop({ plant_id: 2, annual: 0, biennial: 0, perennial: 1, lifespan_years: 3 });
    assert.equal(hooks.lifecycleEligibleForDerivedCompanion(annual, perennial), false);
    assert.equal(hooks.lifecycleEligibleForDerivedCompanion(perennial, annual), true);
    const sourceCell = { id: 'source-2', getAttribute: key => ({ plant_id: '1', sow_date: '2026-04-01', harvest_end: '2026-09-15' }[key] || '') };
    const result = { timelines: [{ sow: new Date('2026-09-16T00:00:00Z'), harvestEnd: new Date('2026-10-30T00:00:00Z') }] };
    const patch = hooks.buildDerivedRelationshipPatch(sourceCell, annual, result, { mode: 'turnover', sourcePlant: annual, sourceOccupancy: hooks.sourceOccupancyWindowForDerived(sourceCell, annual) });
    assert.equal(patch.turnover_gap_days, '1');
});

test('scheduler adjacent gap hints render before and after gaps', () => {
    const hints = hooks.computeSchedulerAdjacentGapHints([
        { cellId: 'prev', label: 'Lettuce', cropName: 'Lettuce', startISO: '2026-04-01', endISO: '2026-05-01' },
        { cellId: 'current', label: 'Beet', cropName: 'Beet', startISO: '2026-05-05', endISO: '2026-06-01' },
        { cellId: 'next', label: 'Carrot', cropName: 'Carrot', startISO: '2026-06-13', endISO: '2026-07-01' }
    ], { startISO: '2026-05-05', endISO: '2026-06-01' }, { excludeCellIds: ['current'], basisLabel: 'current planting' });
    assert.equal(hints.text, '4d gap after Lettuce; 12d gap before Carrot'); // CHANGE: non-overlap text is neighbor-relative.
    assert.match(hints.tooltip, /4d gap after Lettuce/);
    assert.match(hints.tooltip, /12d gap before Carrot/);
});

test('scheduler adjacent gap hints label overlaps by occupancy start delta', () => {
    const hints = hooks.computeSchedulerAdjacentGapHints([
        { cellId: 'prev', label: 'Lettuce', cropName: 'Lettuce', startISO: '2026-05-01', endISO: '2026-05-08' },
        { cellId: 'next', label: 'Carrot', cropName: 'Carrot', startISO: '2026-05-28', endISO: '2026-07-01' }
    ], { startISO: '2026-05-05', endISO: '2026-06-01' }, {});
    assert.equal(hints.text, 'Starts 4d after Lettuce; Starts 23d before Carrot'); // CHANGE: overlaps report start relationship instead of overlap duration.
    assert.equal(hints.overlaps.length, 2);
});

test('scheduler classifies occupancy overlaps by companion rating', () => {
    assert.equal(hooks.schedulerConflictKindFromRelationship({ known: true, rating: 1 }), 'companion');
    assert.equal(hooks.schedulerConflictKindFromRelationship({ known: true, rating: 0 }), 'companion');
    assert.equal(hooks.schedulerConflictKindFromRelationship({ known: true, rating: -1 }), 'incompatible');
    assert.equal(hooks.schedulerConflictKindFromRelationship(null), 'unknown');

    const relationships = new Map([
        ['2', { known: true, rating: -1 }],
        ['3', { known: true, rating: 1 }]
    ]);
    const incompatible = hooks.classifySchedulerOccupancyConflict({ plantId: '2', label: 'Fennel' }, relationships); // CHANGE
    assert.equal(incompatible.kind, 'incompatible'); // CHANGE
    assert.equal(incompatible.severity, 'block'); // CHANGE
    assert.equal(incompatible.label, 'Fennel'); // CHANGE
    assert.equal(incompatible.message, 'Incompatible overlap with Fennel'); // CHANGE
    assert.equal(incompatible.relationship.rating, -1); // CHANGE
    assert.equal(hooks.classifySchedulerOccupancyConflict({ plantId: '3', label: 'Basil' }, relationships).kind, 'companion');
    assert.equal(hooks.classifySchedulerOccupancyConflict({ plantId: '4', label: 'Mystery crop' }, relationships).kind, 'unknown');
});

test('bed-first scheduler entrypoint is separate from strict planting-group scheduler', () => {
    assert.match(schedulerSource, /async function openBedScheduleDialog\(ui, bedCell, openOptions = \{\}\)/);
    assert.match(schedulerSource, /openBedScheduleDialog: \(ui, bedCell, options\) => openBedScheduleDialog\(ui, bedCell, options\)/);
    assert.match(schedulerSource, /async function openScheduleDialog\(ui, cell, openOptions = \{\}\) \{\s*requireCanSchedulePlantingGroup\(cell\);/);
    assert.match(schedulerSource, /createTargetCell: bedTargetCreation && bedTargetCreation\.createTargetCell/);
});

test('scheduler start hints use selected-cluster occupancy context', () => {
    const hints = hooks.computeSchedulerAdjacentGapHints([
        { cellId: 'overhang', label: 'Apple', cropName: 'Apple', startISO: '2025-01-01', endISO: '2030-12-31' }
    ], { startISO: '2026-05-05', endISO: '2026-06-01' }, {});
    assert.equal(hints.text, 'Starts 489d after Apple'); // CHANGE: cluster-supplied overhanging perennials can be referenced by Start context.
    assert.match(schedulerSource, /function schedulerClusterOccupancyItemsForGap\(\)[\s\S]*getSelectedClusterOccupancy\(anchorCell\)/); // CHANGE: Start relationship hints intentionally use spatial cluster context.
});

test('scheduler adjacent gap hints cap multiple overlaps and disambiguate duplicate crop names', () => {
    const capped = hooks.computeSchedulerAdjacentGapHints([
        { cellId: 'a', label: 'Lettuce', cropName: 'Lettuce', startISO: '2026-05-01', endISO: '2026-05-20' },
        { cellId: 'b', label: 'Basil', cropName: 'Basil', startISO: '2026-05-07', endISO: '2026-05-22' },
        { cellId: 'c', label: 'Spinach', cropName: 'Spinach', startISO: '2026-04-20', endISO: '2026-06-01' }
    ], { startISO: '2026-05-05', endISO: '2026-05-12' }, {});
    assert.equal(capped.text, 'Starts 2d before Basil; Starts 4d after Lettuce; +1 more'); // CHANGE: show nearest overlapping starts only.

    const duplicates = hooks.computeSchedulerAdjacentGapHints([
        { cellId: 'l1', label: 'Lettuce - Buttercrunch', cropName: 'Lettuce', varietyName: 'Buttercrunch', startISO: '2026-05-01', endISO: '2026-05-20' },
        { cellId: 'l2', label: 'Lettuce - Romaine', cropName: 'Lettuce', varietyName: 'Romaine', startISO: '2026-05-12', endISO: '2026-05-25' }
    ], { startISO: '2026-05-10', endISO: '2026-05-18' }, {});
    assert.equal(duplicates.text, 'Starts 2d before Lettuce - Romaine; Starts 9d after Lettuce - Buttercrunch'); // CHANGE: duplicate crop names use variety inline.
});

test('scheduler adjacent gap hints hide when no comparable plantings exist', () => {
    const hints = hooks.computeSchedulerAdjacentGapHints([
        { cellId: 'current', label: 'Beet', cropName: 'Beet', startISO: '2026-05-05', endISO: '2026-06-01' }
    ], { startISO: '2026-05-05', endISO: '2026-06-01' }, { excludeCellIds: ['current'] });
    assert.equal(hints.text, ''); // CHANGE: empty selected-cluster comparison does not add low-value text.
    assert.equal(hints.tooltip, '');
});

test('scheduler adjacent gap hints support companion-own window and turnover bases', () => {
    const source = { startISO: '2026-05-10', endISO: '2026-07-01' };
    const companion = { startISO: '2026-05-01', endISO: '2026-06-15' };
    const companionHints = hooks.computeSchedulerAdjacentGapHints([
        { cellId: 'source', label: 'Source lettuce', cropName: 'Lettuce', startISO: source.startISO, endISO: source.endISO },
        { cellId: 'prev', label: 'Potato', cropName: 'Potato', startISO: '2026-03-01', endISO: '2026-04-20' },
        { cellId: 'next', label: 'Carrot', cropName: 'Carrot', startISO: '2026-07-10', endISO: '2026-08-01' }
    ], companion, { basisLabel: 'companion planting' });
    assert.equal(companionHints.text, 'Starts 9d before Lettuce'); // CHANGE: companion start context uses the companion window and includes the source planting.
    assert.match(companionHints.tooltip, /companion planting/);
    assert.match(schedulerSource, /basisLabel:\s*'companion planting'/); // CHANGE: builder-level companion context no longer uses a combined pair window.
    assert.doesNotMatch(schedulerSource, /source and companion planting pair/);
    const turnoverHints = hooks.computeSchedulerAdjacentGapHints([
        { cellId: 'source', label: 'Lettuce', cropName: 'Lettuce', startISO: '2026-04-01', endISO: '2026-07-01' },
        { cellId: 'next', label: 'Carrot', cropName: 'Carrot', startISO: '2026-08-20', endISO: '2026-09-10' }
    ], { startISO: '2026-07-02', endISO: '2026-08-01' }, { basisLabel: 'turnover planting' });
    assert.equal(turnoverHints.text, '1d gap after Lettuce; 19d gap before Carrot'); // CHANGE: turnover keeps source/next gap context with new wording.
});

test('scheduler dialog removes Layout tab while exposing diagram spacing tools', () => {
    assert.match(schedulerSource, /const scheduleTabBtn = makeTabButton\(allocationEditDefaults \? 'Lifecycle' : 'Schedule', div\)/);
    assert.match(schedulerSource, /const tasksTabBtn = mxUtils\.button\("Tasks"/);
    assert.match(schedulerSource, /tabsHeader\.appendChild\(scheduleTabBtn\);[\s\S]*tabsHeader\.appendChild\(tasksTabBtn\);/);
    assert.doesNotMatch(schedulerSource, /const layoutTabBtn = mxUtils\.button\("Layout"/); // CHANGE: physical layout editing moved out of the scheduler dialog.
    assert.doesNotMatch(schedulerSource, /tabsHeader\.appendChild\(layoutTabBtn\)/);
    assert.match(schedulerSource, /const layoutTools = \{[\s\S]*buildSpacingLayoutRows[\s\S]*validateSpacingDraft[\s\S]*buildSpacingPreviewModel[\s\S]*applySpacingDraft/); // CHANGE: diagram overlay uses a narrow scheduler layout service.
    assert.match(schedulerSource, /layoutOffsetForDerivedCreation\(\)/);
    assert.match(schedulerSource, /targetLayoutPatch\.companion_relation_id = ''/); // CHANGE: cleanup is a canvas effect, independent of default success.
    assert.match(schedulerSource, /targetGeometryRect: layoutGraphApplication\.targetRect/);
    assert.match(schedulerSource, /extraAttributePatches: \(layoutGraphApplication\.extraAttributePatches/);
    assert.match(schedulerSource, /CompanionSetLayoutDefaultModel\.save/);
    assert.match(schedulerSource, /applySetDefault/);
    assert.match(schedulerSource, /prepareScheduleCompanionDefaults/); // CHANGE: definitions are loaded before synchronous layout finalization.
    assert.doesNotMatch(schedulerSource, /mxUtils\.button\('Apply layout'/);
    assert.doesNotMatch(schedulerSource, /Save changed defaults/);
    assert.doesNotMatch(schedulerSource, /geometryRect: rowRect/);
});

test('plant editor exposes layout defaults without a diagram preview', () => {
    assert.match(schedulerSource, /const spacingXInput = makeNullableNumber\(existing\?\.spacing_x_cm/);
    assert.match(schedulerSource, /const spacingYInput = makeNullableNumber\(existing\?\.spacing_y_cm/);
    assert.match(schedulerSource, /spacing_x_cm: readNullableNumber\(spacingXInput\)/);
    assert.match(schedulerSource, /spacing_y_cm: readNullableNumber\(spacingYInput\)/);
    assert.doesNotMatch(schedulerSource, /plantLayoutHeading\.textContent = 'Layout'/);
    assert.doesNotMatch(schedulerSource, /plantLayoutPreview/);
    assert.doesNotMatch(schedulerSource, /Companion pair layout defaults/);
    assert.doesNotMatch(schedulerSource, /CompanionRelationshipModel\.saveLayoutDefaults\(relationship\.relationId, readCompanionLayoutDraft\(\), relationship\)/);
});

test('plant editor yield inputs use tenth-step affordance without rejecting precise values', () => { // CHANGE
    assert.match(schedulerSource, /const YIELD_INPUT_PREFERRED_STEP = 0\.1;/); // CHANGE
    assert.match(schedulerSource, /function configurePreferredNumberStep\(input, preferredStep\)[\s\S]*input\.step = 'any';[\s\S]*input\.dataset\.preferredStep/); // CHANGE
    assert.match(schedulerSource, /const yieldInput = configurePreferredNumberStep\(makeNullableNumber\(existing\?\.yield_per_plant_kg \?\? null, \{ min: 0, step: 'any' \}\), YIELD_INPUT_PREFERRED_STEP\);/); // CHANGE
    assert.match(schedulerSource, /\{ key: 'yield_per_plant_kg', type: 'num_ge0', step: 'any', preferredStep: YIELD_INPUT_PREFERRED_STEP \}/); // CHANGE
    assert.doesNotMatch(schedulerSource, /yield_per_plant_kg[\s\S]{0,120}step: 0\.001/); // CHANGE
}); // CHANGE

test('add variety editor focuses and temporarily highlights the variety name field', () => { // CHANGE
    assert.match(schedulerSource, /\.usl-plant-editor-field-highlight\{/); // CHANGE
    assert.match(schedulerSource, /function focusAndHighlightVarietyNameField\(\) \{[\s\S]*basics\.setOpen\(true\)[\s\S]*varietyNameInput[\s\S]*classList\.add\('usl-plant-editor-field-highlight'\)[\s\S]*setTimeout\(\(\) => \{ if \(target && target\.classList\) target\.classList\.remove\('usl-plant-editor-field-highlight'\); \}, 1200\)[\s\S]*target\.focus/); // CHANGE
    assert.match(schedulerSource, /const commitPromise = showCommitDialog\(ui, \{ container: div, width: 940, height: 620, modal: true, closable: true \}\);[\s\S]*if \(initialStartVarietyMode === 'add'\) focusAndHighlightVarietyNameField\(\);[\s\S]*return await commitPromise/); // CHANGE
}); // CHANGE

test('turnover computed-window filtering rejects same-bed occupancy overlap', () => {
    const sourceCell = { id: 'source-3', getAttribute: key => ({ sow_date: '2026-04-01', harvest_end: '2026-09-15' }[key] || '') };
    const blockedGraph = { __trellisBedSuccessionNavigator: { getSelectedBedOccupancy: () => ({ items: [
        { cellId: 'source-3', startISO: '2026-04-01', endISO: '2026-09-15' },
        { cellId: 'other', startISO: '2026-10-01', endISO: '2026-11-01' }
    ] }) } };
    const clearGraph = { __trellisBedSuccessionNavigator: { getSelectedBedOccupancy: () => ({ items: [
        { cellId: 'source-3', startISO: '2026-04-01', endISO: '2026-09-15' },
        { cellId: 'other', startISO: '2026-11-15', endISO: '2026-12-01' }
    ] }) } };
    const computedWindow = { startISO: '2026-09-16', endISO: '2026-10-23' };
    assert.equal(hooks.turnoverComputedWindowFitsSourceCluster(sourceCell, computedWindow, blockedGraph), false);
    assert.equal(hooks.turnoverComputedWindowFitsSourceCluster(sourceCell, computedWindow, clearGraph), true);
});

test('turnover capacity ignores overhanging cluster occupancy when bed API is present', () => {
    const sourceCell = { id: 'source-5', getAttribute: key => ({ sow_date: '2026-04-01', harvest_end: '2026-09-15' }[key] || '') };
    const graph = { __trellisBedSuccessionNavigator: {
        getSelectedBedOccupancy: () => ({ items: [
            { cellId: 'source-5', startISO: '2026-04-01', endISO: '2026-09-15' }
        ] }),
        getSelectedClusterOccupancy: () => ({ items: [
            { cellId: 'source-5', startISO: '2026-04-01', endISO: '2026-09-15' },
            { cellId: 'overhang', startISO: '2026-10-01', endISO: '2026-11-01' }
        ] })
    } };
    const computedWindow = { startISO: '2026-09-16', endISO: '2026-10-23' };
    assert.equal(hooks.turnoverComputedWindowFitsSourceCluster(sourceCell, computedWindow, graph), true); // CHANGE: turnover capacity follows bed-contained occupancy instead of broader cluster context.
    assert.match(schedulerSource, /getSelectedBedOccupancy\(sourceCell\)/); // CHANGE: derived turnover filtering prefers the new bed-only navigator API.
});

test('turnover candidate filtering uses the computed schedule window', async () => {
    const sourceCell = {
        id: 'source-4',
        getAttribute: key => ({ method_category_id: 'direct_sow', method_id: 'direct_sow.field', sow_date: '2026-04-01', harvest_end: '2026-09-15' }[key] || '')
    };
    const candidate = makeCrop({ plant_id: 14, plant_name: 'Computed Turnover', days_maturity: 30, harvest_window_days: 7, annual: 1, biennial: 0, perennial: 0 });
    const city = makeCity(hooks, 22);
    const window = await hooks.computeAnnualTurnoverWindowForCandidate(sourceCell, candidate, '2026-09-16', { city, cityName: city.city_name, year: 2026, bedProfile: hooks.normalizeBedProfile(null) });
    assert.ok(window?.startISO, 'expected computed turnover start');
    assert.ok(window?.endISO, 'expected computed turnover harvest end');
    const blockedGraph = { __trellisBedSuccessionNavigator: { getSelectedBedOccupancy: () => ({ items: [
        { cellId: 'source-4', startISO: '2026-04-01', endISO: '2026-09-15' },
        { cellId: 'other', startISO: window.endISO, endISO: hooks.shiftISODate(window.endISO, 2) }
    ] }) } };
    assert.equal(await hooks.turnoverCandidateFitsSourceCluster(sourceCell, candidate, '2026-09-16', { graph: blockedGraph, city, cityName: city.city_name, year: 2026, bedProfile: hooks.normalizeBedProfile(null) }), false);
});

test('perennial crop suitability is alphabetic and date-flexible', async () => {
    const perennial = makeCrop({ plant_id: 1, plant_name: 'Rhubarb', annual: 0, biennial: 0, perennial: 1, lifespan_years: 3 });
    const score = await hooks.scoreCropSuitability(perennial, {});
    assert.equal(score.hint, 'date-flexible');
    const groups = hooks.buildGroupedCropOptions(hooks.makeCropPickerOptions([
        makeCrop({ plant_id: 2, plant_name: 'Z Perennial', annual: 0, biennial: 0, perennial: 1, lifespan_years: 3 }),
        makeCrop({ plant_id: 3, plant_name: 'A Perennial', annual: 0, biennial: 0, perennial: 1, lifespan_years: 3 })
    ]), { filter: 'perennial' });
    assert.deepEqual(Array.from(groups[0].options, option => option.label), ['A Perennial', 'Z Perennial']);
});

function makeVariety(overrides = {}) {
    return {
        variety_id: overrides.variety_id ?? 1,
        plant_id: overrides.plant_id ?? 1,
        variety_name: overrides.variety_name || 'Variety',
        maturity_class: overrides.maturity_class ?? '',
        overrides_json: JSON.stringify(overrides.overrides || {}),
        ...overrides
    };
}

test('variety options group exact Trellis defaults separately from user varieties', () => {
    const groups = hooks.buildGroupedVarietyOptions([
        makeVariety({ variety_id: 1, variety_name: 'Late maturity', maturity_class: 'late', overrides: { days_maturity: 70 } }),
        makeVariety({ variety_id: 2, variety_name: 'Roma', maturity_class: 'early', overrides: { days_maturity: 50 } }),
        makeVariety({ variety_id: 3, variety_name: 'Very early maturity', maturity_class: 'very_early', overrides: { days_maturity: 40 } }),
        makeVariety({ variety_id: 4, variety_name: 'Black Krim', overrides: { days_maturity: 80 } }),
        makeVariety({ variety_id: 5, variety_name: 'Mid maturity', maturity_class: 'mid', overrides: { days_maturity: 60 } })
    ]);
    assert.deepEqual(Array.from(groups, group => group.label), ['Trellis defaults', 'Your varieties']);
    assert.deepEqual(Array.from(groups, group => Array.from(group.options, option => option.label)), [
        ['Very early maturity - 40d', 'Mid maturity - 60d', 'Late maturity - 70d'],
        ['Black Krim - 80d', 'Roma - 50d']
    ]);
});

test('variety options require exact generic name and class for Trellis defaults', () => {
    const groups = hooks.buildGroupedVarietyOptions([
        makeVariety({ variety_id: 1, variety_name: 'Very early maturity', maturity_class: 'early' }),
        makeVariety({ variety_id: 2, variety_name: 'Early maturity', maturity_class: 'early' }),
        makeVariety({ variety_id: 3, variety_name: 'Very Quick', maturity_class: 'very_early' })
    ]);
    assert.deepEqual(Array.from(groups, group => group.label), ['Trellis defaults', 'Your varieties']);
    assert.deepEqual(Array.from(groups[0].options, option => option.label), ['Early maturity']);
    assert.deepEqual(Array.from(groups[1].options, option => option.label), ['Very early maturity', 'Very Quick']);
});

test('variety picker uses flat user-only list and defaults-only add group', () => {
    const userOnly = hooks.buildVarietyPickerGroups([
        makeVariety({ variety_id: 1, variety_name: 'Zebra' }),
        makeVariety({ variety_id: 2, variety_name: 'Alpha' })
    ], { includeBase: true, includeNew: true, newValue: '__NEW__' });
    assert.equal(userOnly.length, 1);
    assert.equal(userOnly[0].flat, true);
    assert.deepEqual(Array.from(userOnly[0].options, option => option.label), ['(base plant)', 'Add variety...', 'Alpha', 'Zebra']);

    const defaultsOnly = hooks.buildVarietyPickerGroups([
        makeVariety({ variety_id: 3, variety_name: 'Very late maturity', maturity_class: 'very_late' })
    ], { includeBase: true, includeNew: true, newValue: '__NEW__' });
    assert.deepEqual(Array.from(defaultsOnly, group => group.label), ['Selection', 'Trellis defaults', 'Your varieties']);
    assert.deepEqual(Array.from(defaultsOnly[2].options, option => option.label), ['Add variety...']);
});

test('rendered variety dropdown keeps base plant first and source groups', () => {
    const document = hooks.__testWindow.document;
    const select = document.createElement('select');
    const groups = hooks.buildGroupedVarietyOptions([
        makeVariety({ variety_id: 1, variety_name: 'Early maturity', maturity_class: 'early' }),
        makeVariety({ variety_id: 2, variety_name: 'Alpha', maturity_class: 'early' })
    ]);
    hooks.renderGroupedVarietyOptions(select, groups, '1');
    assert.equal(select.options[0].textContent, '(base plant)');
    assert.deepEqual(Array.from(select.querySelectorAll('optgroup'), group => group.label), ['Trellis defaults', 'Your varieties']);
    assert.equal(select.value, '1');
});

test('manual variety maturity mismatch warns only when inference is available', () => {
    const rows = [
        makeVariety({ variety_id: 1, variety_name: 'Fast', maturity_class: 'late', overrides: { days_maturity: 40 } }),
        makeVariety({ variety_id: 2, variety_name: 'Middle', overrides: { days_maturity: 60 } }),
        makeVariety({ variety_id: 3, variety_name: 'Slow', overrides: { days_maturity: 80 } })
    ];
    const mismatch = hooks.manualVarietyMaturityMismatch(rows, rows[0]);
    assert.equal(mismatch.manualClass, 'late');
    assert.equal(mismatch.inferredClass, 'early');
    assert.equal(mismatch.source, 'days_maturity');
    assert.equal(hooks.manualVarietyMaturityMismatch(rows.slice(0, 2), rows[0]), null);
});

test('missing city fallback keeps Set Plant style options grouped alphabetically', () => {
    const crops = [
        makeCrop({ plant_id: 1, plant_name: 'Zucchini', annual: 1, biennial: 0, perennial: 0 }),
        makeCrop({ plant_id: 2, plant_name: 'Arugula', annual: 1, biennial: 0, perennial: 0 })
    ];
    const groups = hooks.buildGroupedCropOptions(hooks.makeCropPickerOptions(crops), { filter: 'all' });
    assert.equal(groups[0].label, 'Annual crops');
    assert.deepEqual(Array.from(groups[0].options, option => option.label), ['Arugula', 'Zucchini']);
    assert.equal(groups[0].options.some(option => /window/.test(option.displayLabel)), false);
});

test('date-only crop-menu scoring reuses cached windows instead of queueing recomputation', async () => {
    const cache = hooks.makeCropSuitabilityCache();
    hooks.clearCropSuitabilityCache(cache);
    const city = makeCity(hooks);
    const crop = makeCrop({ plant_id: 11, plant_name: 'Cache Crop', annual: 1, biennial: 0, perennial: 0 });
    const baseContext = { city, cityName: city.city_name, primaryDateISO: '2026-04-01', seasonStartYear: 2026, cache };
    const first = await hooks.scoreCropSuitability(crop, baseContext);
    assert.equal(first.pending, undefined);
    assert.equal(cache.windowsByKey.size, 1);
    const second = await hooks.scoreCropSuitability(crop, { ...baseContext, primaryDateISO: '2026-04-15', deferMissingWindows: true });
    assert.equal(second.pending, undefined);
    assert.equal(cache.pendingByKey.size, 0);
    assert.equal(cache.queue.length, 0);
    assert.equal(cache.windowsByKey.size, 1);
});

test('pending annual crop options render calculating hints and remain selectable', async () => {
    const cache = hooks.makeCropSuitabilityCache();
    hooks.clearCropSuitabilityCache(cache);
    const city = makeCity(hooks);
    const crop = makeCrop({ plant_id: 12, plant_name: 'Pending Crop', annual: 1, biennial: 0, perennial: 0 });
    const options = await hooks.scoreCropPickerOptions([crop], {
        city,
        cityName: city.city_name,
        primaryDateISO: '2026-04-01',
        seasonStartYear: 2026,
        cache,
        deferMissingWindows: true
    });
    assert.equal(options[0].displayLabel, 'Pending Crop - calculating');
    assert.equal(options[0].score.pending, true);
    const groups = hooks.buildGroupedCropOptions(options, { filter: 'annual', selectedValue: '12' });
    assert.equal(groups[0].options[0].value, '12');
    assert.equal(cache.pendingByKey.size, 1);
});

test('crop suitability cache key changes with full growing context', () => {
    const city = makeCity(hooks);
    const crop = makeCrop({ plant_id: 13, plant_name: 'Key Crop', annual: 1, biennial: 0, perennial: 0 });
    const base = { city, cityName: city.city_name, seasonStartYear: 2026, bedProfile: hooks.normalizeBedProfile(null), bedProfileSource: 'generic garden bed' };
    const same = hooks.makeCropWindowCacheKey(crop, { ...base });
    const bedChanged = hooks.makeCropWindowCacheKey(crop, { ...base, bedProfile: hooks.normalizeBedProfile({ soil: 'raised' }), bedProfileSource: 'raised bed' });
    const yearChanged = hooks.makeCropWindowCacheKey(crop, { ...base, seasonStartYear: 2027 });
    assert.equal(hooks.makeCropWindowCacheKey(crop, { ...base }), same);
    assert.notEqual(bedChanged, same);
    assert.notEqual(yearChanged, same);
});

test('selected-crop date fast path selects containing cached sowing season', () => {
    const state = {
        windowFeasible: true,
        startISO: '2026-03-15',
        activeSowingSeasonId: 'spring',
        sowingSeasons: [
            { id: 'spring', label: 'Spring', startISO: '2026-03-01', endISO: '2026-05-31' },
            { id: 'fall', label: 'Fall', startISO: '2026-08-15', endISO: '2026-09-15' }
        ]
    };
    const result = hooks.applyDateToExistingSowingWindows(state, { startISO: '2026-08-20' });
    assert.equal(result.applied, true);
    assert.equal(state.activeSowingSeasonId, 'fall');
    assert.equal(result.classification.status, 'feasible');
});

test('selected-crop date fast path preserves active season when outside cached windows', () => {
    const state = {
        windowFeasible: true,
        startISO: '2026-03-15',
        activeSowingSeasonId: 'spring',
        sowingSeasons: [
            { id: 'spring', label: 'Spring', startISO: '2026-03-01', endISO: '2026-05-31' },
            { id: 'fall', label: 'Fall', startISO: '2026-08-15', endISO: '2026-09-15' }
        ]
    };
    const result = hooks.applyDateToExistingSowingWindows(state, { startISO: '2026-07-01' });
    assert.equal(result.applied, true);
    assert.equal(state.activeSowingSeasonId, 'spring');
    assert.equal(result.classification.status, 'outside_window');
});

test('missing selected-crop cached windows require anchor recomputation fallback', () => {
    const result = hooks.applyDateToExistingSowingWindows({ windowFeasible: true, sowingSeasons: [], activeSowingSeasonId: '' }, { startISO: '2026-04-01' });
    assert.equal(result.applied, false);
    assert.equal(result.reason, 'missing cached windows');
});

test('date and filter handlers use cached fast paths', () => {
    assert.match(schedulerSource, /case 'startChanged':[\s\S]*applySelectedDateOnlyFastPath\(\)[\s\S]*await recomputeAnchors\(false, false\);/);
    assert.ok(schedulerSource.includes('renderSchedulerCropPicker(currentCropPickerOptions, currentCropPickerSelectedValue);'));
    assert.ok(!schedulerSource.includes("lifecycleFilterSel.addEventListener('change', () => {\r\n            renderSchedulerCropPicker(currentCropPickerOptions, plantSel.value);\r\n            scheduleCropPickerSuitabilityRefresh(0);"));
});

test('growth stage dropdown change recomputes scheduler anchors and harvest dates', () => {
    const handlerStart = schedulerSource.indexOf("growthStageSel.addEventListener('change'");
    const handlerEnd = schedulerSource.indexOf("minYieldMultInput.addEventListener", handlerStart);
    assert.ok(handlerStart >= 0 && handlerEnd > handlerStart, 'expected growth stage change handler');
    const handlerBody = schedulerSource.slice(handlerStart, handlerEnd);
    assert.match(handlerBody, /await recomputeAll\('growthStageChanged'\)/);

    assert.match(
        schedulerSource,
        /case 'growthStageChanged':\s*[\r\n]+\s*case 'varietyChanged': \{[\s\S]*await recomputeAnchors\(false, true\);[\s\S]*await recomputeLastHarvestFromSchedule\(\);/
    );
});

test('crop picker selection stays fresh across async refreshes', () => {
    assert.match(schedulerSource, /let currentCropPickerSelectedValue = String\(initialPlant\?\.plant_id \?\? plantsLocal\[0\]\?\.plant_id \?\? ''\);/);
    assert.match(schedulerSource, /function renderSchedulerCropPicker\(pickerOptions = currentCropPickerOptions, selectedValue = currentCropPickerSelectedValue\)/);
    assert.doesNotMatch(schedulerSource, /async function refreshSchedulerCropPickerSuitability\(\) \{[\s\S]*const selectedValue = plantSel\.value;/);
    assert.match(schedulerSource, /renderSchedulerCropPicker\(nextOptions, currentCropPickerSelectedValue\);/);
    assert.match(schedulerSource, /plantSel\.addEventListener\('change', \(\) => \{[\s\S]*currentCropPickerSelectedValue = String\(plantSel\.value \|\| ''\);[\s\S]*schedulerCropPickerRefreshVersion \+= 1;[\s\S]*renderSchedulerCropPicker\(currentCropPickerOptions, currentCropPickerSelectedValue\);[\s\S]*await handleSchedulePlantChange\(\);/);
    assert.match(schedulerSource, /formState\.plantId = Number\(plantSel\.value\);[\s\S]*currentCropPickerSelectedValue = String\(formState\.plantId \|\| ''\);/);
});

test('crop changes preserve only genuine selected dates before recomputing windows', () => {
    assert.match(schedulerSource, /const preservedPrimaryDateISO = String\(startInput\.value \|\| ''\)\.trim\(\);/);
    assert.match(schedulerSource, /const preservePrimaryDate = .*hasPersistedSchedule \|\| userEditedStartThisSession \|\| preserveDerivedGeneratedDate/);
    assert.match(schedulerSource, /else if \(generatedStartThisSession\) \{[\s\S]*startInput\.value = '';[\s\S]*sowingSeasonSel\.value = '';[\s\S]*formState\.activeSowingSeasonId = '';/);
    assert.match(schedulerSource, /async function handlePrimaryDateChanged\([\s\S]*userEditedStartThisSession = true;[\s\S]*generatedStartThisSession = false;/);
    assert.match(schedulerSource, /async function handleSowingSeasonChange\([\s\S]*userEditedStartThisSession = false;[\s\S]*generatedStartThisSession = !hasPersistedSchedule && !mode\.perennial && !!formState\.startISO;/); // CHANGE: season selection now delegates to the shared awaitable workflow.
    assert.match(schedulerSource, /case 'plantChanged': \{[\s\S]*await recomputeAnchors\(false, true\);/);
});

function makeSummaryViewState(overrides = {}) {
    return hooks.buildScheduleViewState({
        windowFeasible: true,
        plantName: 'Tomato',
        cityName: 'Test City',
        seasonStartYear: 2026,
        methodName: 'Direct sow',
        startISO: '2026-04-01',
        sowingSeasons: [{ id: 'spring', label: 'Spring', startISO: '2026-03-01', endISO: '2026-05-31' }],
        activeSowingSeasonId: 'spring',
        firstHarvestISO: '2026-06-01',
        lastHarvestISO: '2026-06-08',
        ...overrides
    });
}

test('schedule summary view state de-duplicates warning bullet messages', () => {
    const viewState = makeSummaryViewState({
        scheduleWarnings: [
            { message: 'There is not enough growing-degree accumulation to reach maturity.' },
            { message: 'Selected date predicts a 51% yield reduction (49% of normal yield), below your 50% minimum.' }, // CHANGE: summary tests use the user-facing yield risk wording.
            { message: 'There is not enough growing-degree accumulation to reach maturity.' },
            { message: '   ' },
            { type: 'missing_message' }
        ]
    });

    assert.equal(viewState.feasibility.status, 'warning');
    assert.deepEqual(Array.from(viewState.feasibility.warningMessages), [
        'There is not enough growing-degree accumulation to reach maturity.',
        'Selected date predicts a 51% yield reduction (49% of normal yield), below your 50% minimum.' // CHANGE: summary warning de-dupe preserves the new low-yield message.
    ]);
});

test('schedule summary renders warnings beside bed and year in five ordered fields', () => { // CHANGE
    const summaryView = hooks.renderScheduleSummary();
    const viewState = makeSummaryViewState({
        scheduleWarnings: [
            { message: 'There is not enough growing-degree accumulation to reach maturity.' },
            { message: 'Selected date predicts a 51% yield reduction (49% of normal yield), below your 50% minimum.' } // CHANGE: rendered bullet copy matches the scheduler low-yield message.
        ]
    });

    hooks.updateScheduleSummary(summaryView, viewState);

    assert.deepEqual(Object.keys(summaryView.fields), ['crop', 'context', 'feasibility', 'bed', 'year']); // CHANGE
    assert.deepEqual(Array.from(summaryView.root.querySelectorAll('.usl-scheduler-summary-label'), node => node.textContent), ['Plant / variety', 'City', 'Feasibility', 'Bed', 'Season start year']); // CHANGE
    assert.equal(summaryView.root.textContent.includes('Expected first harvest'), false);
    assert.equal(summaryView.root.textContent.includes('Expected harvest end'), false);
    const feasibilityItem = summaryView.fields.feasibility.parentElement;
    const warningItems = Array.from(summaryView.fields.feasibility.querySelectorAll('ul.usl-scheduler-summary-warning-list > li'), item => item.textContent);
    assert.equal(feasibilityItem.dataset.schedulerSummaryField, 'feasibility'); // CHANGE
    assert.deepEqual(warningItems, Array.from(viewState.feasibility.warningMessages));
});

test('scheduler hides duplicate harvest and context fields from main sections', () => {
    assert.match(schedulerSource, /appendFieldRows\(contextSection\.body, fieldRows, \['methodSelection', 'growthStage'\]\)/); // CHANGE
    assert.doesNotMatch(schedulerSource, /appendFieldRows\(contextSection\.body, fieldRows, \[[^\]]*'cityName'/);
    assert.match(schedulerSource, /inputsSection\.body\.appendChild\(firstSowRowObj\.row\);[\s\S]*timingControls\.appendChild\(transplantDaysRowObj\.row\);/); // CHANGE: only the primary date remains visible; timing controls retain their state in the hidden host.
    assert.doesNotMatch(schedulerSource, /contextSection\.body\.appendChild\(transplantDaysRowObj\.row\)/);
    assert.match(schedulerSource, /endRow\.row\.style\.setProperty\('display', 'none', 'important'\)/); // CHANGE: annual lifespan stays hidden even under the shared row display rule.
    assert.doesNotMatch(schedulerSource, /harvestSection\.body\.appendChild\(harvestStartRowObj\.row\)/);
    assert.doesNotMatch(schedulerSource, /harvestSection\.body\.appendChild\(harvestEndRowObj\.row\)/);
});

test('scheduler year selector owns visible date bounds and clamping', () => {
    assert.match(schedulerSource, /function selectedSeasonStartYear\(\)[\s\S]*return currentYear;/);
    assert.match(schedulerSource, /function selectedYearDateBounds\(\)[\s\S]*minISO: `\$\{year\}-01-01`[\s\S]*maxISO: `\$\{year\}-12-31`/);
    assert.match(schedulerSource, /function clampPrimaryDateToSelectedYear\(\)[\s\S]*startInput\.value = bounds\.minISO;[\s\S]*startInput\.value = bounds\.maxISO;/);
    assert.match(schedulerSource, /function syncStartDateBounds\(\)[\s\S]*startInput\.min = bounds\.minISO;[\s\S]*startInput\.max = bounds\.maxISO;/);
    assert.match(schedulerSource, /seasonYearInput\.addEventListener\('input'[\s\S]*clampPrimaryDateToSelectedYear\(\);[\s\S]*syncStartDateBounds\(\);[\s\S]*await recomputeAll\('yearChanged'\);/);
    assert.doesNotMatch(schedulerSource, /function syncSeasonStartYearFromPrimaryDate/);
});

test('today timeline boundary is blue while latest harvest remains neutral', () => {
    const start = schedulerSource.indexOf('        function renderLifecycleTimelineTrack('), end = schedulerSource.indexOf('        function renderLifecycleTimelineAxis(', start); // CHANGE: exercise the production track and label-position helper without exposing a new application API.
    const context = vm.createContext({ canvasPresentation: null, document: hooks.__testWindow.document, setTooltip(node, text) { node.setAttribute('data-test-tooltip', text); } }); // CHANGE: test the standalone timeline, which owns its Today marker.
    vm.runInContext(schedulerSource.slice(start, end), context); // CHANGE
    const track = context.renderLifecycleTimelineTrack({ bands: [], visibleMilestones: [], todayPercent: 20, todayISO: '2026-05-01', latestHarvestBoundary: { percent: 80, label: 'Latest harvest', tooltip: 'Last harvest: 2026-10-01' } }, { status: 'feasible' }); // CHANGE
    const today = track.querySelector('[data-usl-today-marker]'), latest = track.querySelector('[data-usl-latest-harvest-marker]'); // CHANGE
    assert.equal(today.style.left, '20%'); assert.equal(today.style.borderLeftStyle, 'dashed'); assert.equal(today.style.borderLeftColor, 'rgb(37, 99, 235)'); assert.equal(today.nextSibling.textContent, 'Today'); // CHANGE
    assert.match(today.nextSibling.style.color, /var\(--trellis-blue,/); assert.equal(today.getAttribute('data-test-tooltip'), 'Today: 2026-05-01'); // CHANGE
    assert.equal(latest.style.left, '80%'); assert.equal(latest.nextSibling.textContent, 'Latest harvest'); assert.match(latest.nextSibling.style.color, /var\(--trellis-surface-muted,/); assert.equal(latest.getAttribute('data-test-tooltip'), 'Last harvest: 2026-10-01'); // CHANGE
});

test('canvas context hides routine statuses but keeps warnings and invalid saved dates visible', () => { // CHANGE
    const view = hooks.renderScheduleSummary(true), field = view.fields.feasibility; // CHANGE
    assert.deepEqual(Object.keys(view.fields), ['context', 'bed', 'year', 'feasibility']); // CHANGE
    for (const status of ['feasible', 'warning', 'not_applicable', 'outside_window']) { // CHANGE
        const feasibility = { status, label: 'Check date', warningMessages: ['Low yield'] }; // CHANGE
        hooks.updateScheduleSummary(view, { context: 'Test City', feasibility }); // CHANGE
        assert.equal(field.parentElement.hidden, ['feasible', 'not_applicable'].includes(status)); // CHANGE
        assert.equal(field.textContent, status === 'warning' ? 'Low yield' : 'Check date'); // CHANGE
    } // CHANGE
}); // CHANGE

test('schedule summary keeps non-warning feasibility as plain text', () => {
    const summaryView = hooks.renderScheduleSummary();
    const viewState = makeSummaryViewState();

    hooks.updateScheduleSummary(summaryView, viewState);

    assert.equal(summaryView.fields.feasibility.querySelector('ul'), null);
    assert.equal(summaryView.fields.feasibility.textContent, 'The selected sow date is in Spring.');
});

test('lifecycle marker tooltip shows immediately and avoids native title', () => {
    const document = hooks.__testWindow.document;
    const win = document.defaultView;
    const track = document.createElement('div');
    const marker = document.createElement('button');
    const text = 'HS - First harvest: 2026-05-01\nClick to edit the first task rule starting here.';
    track.style.position = 'relative';
    marker.setAttribute('data-timeline-percent', '50');
    marker.setAttribute('data-timeline-offset-px', '0');
    marker.title = 'Native title should be removed';
    track.appendChild(marker);
    document.body.appendChild(track);
    hooks.attachLifecycleTimelineMarkerTooltip(marker, track, text);

    assert.equal(marker.hasAttribute('title'), false);
    assert.equal(marker.getAttribute('aria-label'), text);

    marker.dispatchEvent(new win.MouseEvent('mouseenter'));
    const tooltip = track.querySelector('.usl-lifecycle-marker-tooltip');
    assert.ok(tooltip);
    assert.equal(tooltip.style.display, 'block');
    assert.equal(tooltip.textContent, text);

    marker.dispatchEvent(new win.MouseEvent('mouseleave'));
    assert.equal(tooltip.style.display, 'none');
    marker.dispatchEvent(new win.FocusEvent('focus'));
    assert.equal(tooltip.style.display, 'block');
    marker.dispatchEvent(new win.FocusEvent('blur'));
    assert.equal(tooltip.style.display, 'none');
    marker.dispatchEvent(new win.FocusEvent('focus'));
    marker.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape' }));
    assert.equal(tooltip.style.display, 'none');

    let clickCount = 0;
    marker.addEventListener('click', () => { clickCount += 1; });
    marker.dispatchEvent(new win.MouseEvent('click'));
    assert.equal(clickCount, 1);
    track.remove();
});

test('lifecycle marker tooltip measures its width and clamps above endpoint and offset markers', () => { // CHANGE
    const document = hooks.__testWindow.document, win = document.defaultView; // CHANGE
    const track = document.createElement('div'), marker = document.createElement('button'); // CHANGE
    document.body.appendChild(track); track.appendChild(marker); // CHANGE
    let width = 400; // CHANGE
    track.getBoundingClientRect = () => ({ left: 100, width }); // CHANGE
    hooks.attachLifecycleTimelineMarkerTooltip(marker, track, 'HS - First harvest\nMultiline details'); // CHANGE
    marker.dispatchEvent(new win.MouseEvent('mouseenter')); // CHANGE
    const tooltip = track.querySelector('[role="tooltip"]'); // CHANGE
    tooltip.getBoundingClientRect = () => ({ width: Math.min(180, width) }); // CHANGE
    for (const [percent, offset, expected] of [[0, 0, 0], [10, 0, 0], [50, 24, 134], [90, 0, 220], [100, 0, 220]]) { // CHANGE
        marker.setAttribute('data-timeline-percent', String(percent)); // CHANGE
        marker.setAttribute('data-timeline-offset-px', String(offset)); // CHANGE
        marker.dispatchEvent(new win.MouseEvent('mouseenter')); // CHANGE
        assert.equal(tooltip.style.left, `${expected}px`); // CHANGE
        assert.equal(tooltip.style.top, '-8px'); // CHANGE
        assert.equal(tooltip.style.transform, 'translateY(-100%)'); // CHANGE
    } // CHANGE
    width = 120; marker.dispatchEvent(new win.MouseEvent('mouseenter')); // CHANGE
    assert.equal(tooltip.style.maxWidth, '120px'); assert.equal(tooltip.style.left, '0px'); // CHANGE
    track.__uslLifecycleMarkerInteraction.clear(); track.remove(); // CHANGE
}); // CHANGE

test('lifecycle marker tooltip coordinates focus, hover, Escape, and stale leave events', () => { // CHANGE
    const document = hooks.__testWindow.document, win = document.defaultView; // CHANGE
    const track = document.createElement('div'), first = document.createElement('button'), second = document.createElement('button'); // CHANGE
    document.body.appendChild(track); track.append(first, second); // CHANGE
    const active = new Set(); // CHANGE
    for (const [marker, name] of [[first, 'first'], [second, 'second']]) { // CHANGE
        hooks.attachLifecycleTimelineMarkerTooltip(marker, track, name, { onActivate: () => active.add(name), onDeactivate: () => active.delete(name) }); // CHANGE
    } // CHANGE
    first.dispatchEvent(new win.FocusEvent('focus')); // CHANGE
    first.dispatchEvent(new win.MouseEvent('mouseenter')); // CHANGE
    first.dispatchEvent(new win.MouseEvent('mouseleave')); // CHANGE
    assert.deepEqual([...active], ['first'], 'mouse leave preserves keyboard focus'); // CHANGE
    second.dispatchEvent(new win.MouseEvent('mouseenter')); // CHANGE
    first.dispatchEvent(new win.MouseEvent('mouseleave')); // CHANGE
    assert.deepEqual([...active], ['second'], 'a stale leave cannot clear the newer owner'); // CHANGE
    second.dispatchEvent(new win.MouseEvent('mouseleave')); // CHANGE
    assert.deepEqual([...active], ['first'], 'leaving another marker restores the focused marker'); // CHANGE
    first.dispatchEvent(new win.MouseEvent('mouseenter')); // CHANGE
    first.dispatchEvent(new win.FocusEvent('blur')); // CHANGE
    assert.deepEqual([...active], ['first'], 'blur preserves an active hover'); // CHANGE
    first.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape' })); // CHANGE
    assert.equal(active.size, 0); assert.equal(track.querySelector('[role="tooltip"]').style.display, 'none'); // CHANGE
    second.dispatchEvent(new win.MouseEvent('mouseenter')); track.__uslLifecycleMarkerInteraction.clear(); // CHANGE
    assert.equal(active.size, 0); track.remove(); // CHANGE
}); // CHANGE

for (const transplant of [false, true]) { // CHANGE
    test(`lifecycle marker rows map and clean up in a ${transplant ? 'transplant' : 'direct sow'} dialog`, async t => { // CHANGE
        const { createSchedulerOverlapFixture, waitFor } = require('./helpers/scheduler-overlap-fixture.cjs'); // CHANGE
        const h = createSchedulerOverlapFixture(t, transplant ? { cropAttrs: { method_id: 'transplant.indoor', method_category_id: 'transplant', transplant_date: '2026-10-24', days_transplant: '7' } } : {}); // CHANGE
        h.plants[0].days_transplant = 7; // CHANGE
        await h.open(); const dialog = h.getDialog(); // CHANGE
        const findMarker = abbreviation => [...dialog.querySelectorAll('[data-usl-lifecycle-marker]')].find(marker => marker.textContent === abbreviation); // CHANGE
        await waitFor(() => findMarker('HE')); // CHANGE
        const highlighted = () => [...dialog.querySelectorAll('.usl-scheduler-timeline-field-highlight,[data-usl-first-harvest-interval][data-active="true"]')]; // CHANGE: only active emphasis participates in marker ownership; the interval remains visible.
        const rowLabel = row => row.dataset.schedulerTimingSummary || 'HARVEST_START'; // CHANGE
        const expected = [['S', transplant ? 'TRANSPLANT' : null], ['HS', 'HARVEST_START'], ['HE', null]]; // CHANGE
        if (transplant) expected.push(['T', null]); // CHANGE
        const before = h.snapshot(), scrollArea = dialog.querySelector('.usl-scheduler-body'); // CHANGE
        for (const [abbreviation, label] of expected) { // CHANGE
            const marker = findMarker(abbreviation); assert.ok(marker, `expected ${abbreviation} marker`); // CHANGE
            const focusBefore = h.api.__testWindow.document.activeElement, scrollBefore = scrollArea.scrollTop; // CHANGE
            h.dispatch(marker, 'mouseenter'); // CHANGE
            assert.equal(highlighted().length, label ? 1 : 0); if (label) assert.equal(rowLabel(highlighted()[0]), label); // CHANGE
            assert.equal(h.api.__testWindow.document.activeElement, focusBefore); assert.equal(scrollArea.scrollTop, scrollBefore); // CHANGE
            h.dispatch(marker, 'mouseleave'); assert.equal(highlighted().length, 0); // CHANGE
        } // CHANGE
        const harvestMarker = findMarker('HS'); h.dispatch(harvestMarker, 'mouseenter'); // CHANGE
        const highlightedRow = highlighted()[0]; // CHANGE
        const date = [...dialog.querySelectorAll('input[type="date"]')].find(input => input.closest('.usl-scheduler-row')?.querySelector('label')?.textContent === (transplant ? 'Transplant date:' : 'Sow date:')); // CHANGE
        assert.ok(date); h.dispatch(date, 'input'); // CHANGE: the existing date editor recomputes on input.
        await waitFor(() => !harvestMarker.isConnected); // CHANGE
        assert.equal(highlightedRow.dataset.active, 'false'); assert.equal(highlightedRow.hidden, false); // CHANGE
        h.dispatch(findMarker('HS'), 'mouseenter'); // CHANGE
        const tabRow = highlighted()[0]; h.button('Tasks').click(); // CHANGE
        assert.equal(tabRow.dataset.active, 'false'); assert.equal(tabRow.hidden, false); // CHANGE
        h.button('Schedule').click(); // CHANGE
        await waitFor(() => findMarker('HS')?.isConnected); // CHANGE
        h.dispatch(findMarker('HS'), 'focus'); // CHANGE
        const closeRow = highlighted()[0]; h.ui.hideDialog(); // CHANGE
        assert.equal(closeRow.dataset.active, 'false'); assert.equal(closeRow.hidden, false); // CHANGE
        assert.equal(h.snapshot(), before, 'transient UI interactions do not edit the graph'); // CHANGE
    }); // CHANGE
} // CHANGE

test('annual task preview fallback range remains sow through harvest', () => {
    const result = hooks.computeScheduleResult(makeInputs(hooks, { startISO: '2026-04-01' }));
    const range = hooks.resolveTaskPreviewScheduleRange(result);

    assert.deepEqual({ ...range }, {
        startISO: '2026-04-01',
        endISO: result.lastScheduledHarvestEndISO
    });
    assert.deepEqual({ ...hooks.resolveTaskPreviewDisplayRange(range, []) }, { ...range });
});

test('perennial task preview fallback range remains lifespan start through end', () => {
    const plant = makePlant(hooks, { annual: 0, perennial: 1, lifespan_years: 3 });
    const result = hooks.computeScheduleResult(makeInputs(hooks, { plant, startISO: '2026-04-15' }));
    const range = hooks.resolveTaskPreviewScheduleRange(result);

    assert.deepEqual({ ...range }, {
        startISO: result.lifespanStartISO,
        endISO: result.lifespanEndISO
    });
    assert.deepEqual({ ...hooks.resolveTaskPreviewDisplayRange(range, []) }, { ...range });
});

test('visible pre-sow task expands generated task timeline start', async () => {
    const plant = makePlant(hooks);
    const result = hooks.computeScheduleResult(makeInputs(hooks, { plant, startISO: '2026-04-01' }));
    const scheduleRange = hooks.resolveTaskPreviewScheduleRange(result);
    const tasks = await hooks.buildTasksForPlan({
        plant,
        schedule: result.schedule,
        timelines: result.timelines,
        includePreviewMetadata: true,
        taskTemplate: {
            version: 2,
            rules: [{
                id: 'prep',
                title: 'Prep bed',
                startAnchorStage: 'SOW',
                startOffsetDays: 7,
                startOffsetDirection: 'before',
                endMode: 'fixed_days',
                durationDays: 0
            }]
        }
    });
    const displayRange = hooks.resolveTaskPreviewDisplayRange(scheduleRange, tasks);

    assert.equal(tasks[0].startISO, '2026-03-25');
    assert.deepEqual({ ...displayRange }, {
        startISO: '2026-03-25',
        endISO: scheduleRange.endISO
    });
});

test('unchecked pre-sow task does not expand generated task timeline start', async () => {
    const plant = makePlant(hooks);
    const result = hooks.computeScheduleResult(makeInputs(hooks, { plant, startISO: '2026-04-01' }));
    const scheduleRange = hooks.resolveTaskPreviewScheduleRange(result);
    const rules = [
        {
            id: 'prep',
            title: 'Prep bed',
            startAnchorStage: 'SOW',
            startOffsetDays: 7,
            startOffsetDirection: 'before',
            endMode: 'fixed_days',
            durationDays: 0
        },
        {
            id: 'water',
            title: 'Water {plant}',
            startAnchorStage: 'SOW',
            startOffsetDays: 0,
            startOffsetDirection: 'after',
            endMode: 'fixed_days',
            durationDays: 0
        }
    ];
    const tasks = await hooks.buildTasksForPlan({
        plant,
        schedule: result.schedule,
        timelines: result.timelines,
        includePreviewMetadata: true,
        taskTemplate: { version: 2, rules }
    });
    const visibleTasks = hooks.filterPreviewTasks(tasks, new Set(['water::1']));
    const displayRange = hooks.resolveTaskPreviewDisplayRange(scheduleRange, visibleTasks);

    assert.deepEqual(Array.from(visibleTasks, task => task.startISO), ['2026-04-01']);
    assert.deepEqual({ ...displayRange }, { ...scheduleRange });
});

test('visible task after harvest extends generated task timeline end', () => {
    const result = hooks.computeScheduleResult(makeInputs(hooks, { startISO: '2026-04-01' }));
    const scheduleRange = hooks.resolveTaskPreviewScheduleRange(result);
    const displayRange = hooks.resolveTaskPreviewDisplayRange(scheduleRange, [
        { title: 'Late cleanup', startISO: scheduleRange.endISO, endISO: '2026-06-01' },
        { title: 'Invalid task', startISO: 'not-a-date', endISO: 'also-bad' }
    ]);

    assert.deepEqual({ ...displayRange }, {
        startISO: scheduleRange.startISO,
        endISO: '2026-06-01'
    });
});

test('generated task timeline renders blue today marker only inside display range', () => {
    const document = hooks.__testWindow.document;
    const container = document.createElement('div');
    const tasks = [{ title: 'Water', startISO: '2026-04-10', endISO: '2026-04-12', previewRuleKey: 'water::0' }];
    document.body.appendChild(container);

    hooks.renderTaskTimelinePreview(container, {
        tasks,
        scheduleRange: { startISO: '2026-04-01', endISO: '2026-05-01' },
        todayISO: '2026-04-15'
    });

    const todayLabel = container.querySelector('[data-usl-task-timeline-today-label="1"]');
    const todayMarkers = Array.from(container.querySelectorAll('[data-usl-task-timeline-today-marker="1"]'));
    assert.equal(todayLabel.textContent, 'Today');
    assert.equal(todayLabel.style.color, 'var(--trellis-blue,#1d4ed8)'); // CHANGE: retain the blue indicator with theme-aware text contrast.
    assert.ok(todayMarkers.length >= 2);
    assert.ok(todayMarkers.every(marker => marker.style.borderLeft.includes('rgb(37, 99, 235)') || marker.style.borderLeft.includes('#2563eb')));

    hooks.renderTaskTimelinePreview(container, {
        tasks,
        scheduleRange: { startISO: '2026-04-01', endISO: '2026-05-01' },
        todayISO: '2026-08-01'
    });

    assert.equal(container.querySelector('[data-usl-task-timeline-today-label="1"]'), null);
    assert.equal(container.querySelector('[data-usl-task-timeline-today-marker="1"]'), null);
});

test('generated task timeline renders adaptive calendar ticks', () => {
    const document = hooks.__testWindow.document;
    const container = document.createElement('div');
    const tasks = [{ title: 'Water', startISO: '2026-01-10', endISO: '2026-01-12', previewRuleKey: 'water::0' }];
    document.body.appendChild(container);

    hooks.renderTaskTimelinePreview(container, {
        tasks,
        scheduleRange: { startISO: '2026-01-01', endISO: '2026-05-01' },
        todayISO: '2025-12-01'
    });
    assert.deepEqual(Array.from(container.querySelectorAll('[data-usl-task-timeline-month-label="1"]')).map(label => label.textContent), ['Jan', 'Feb', 'Mar', 'Apr', 'May']);

    hooks.renderTaskTimelinePreview(container, {
        tasks,
        scheduleRange: { startISO: '2026-01-01', endISO: '2026-10-01' },
        todayISO: '2025-12-01'
    });
    assert.deepEqual(Array.from(container.querySelectorAll('[data-usl-task-timeline-month-label="1"]')).map(label => label.textContent), ['Jan', 'Apr', 'Jul', 'Oct']);

    hooks.renderTaskTimelinePreview(container, {
        tasks: [{ title: 'Plan', startISO: '2026-12-20', endISO: '2027-01-05', previewRuleKey: 'plan::0' }],
        scheduleRange: { startISO: '2026-11-15', endISO: '2027-02-15' },
        todayISO: '2025-12-01'
    });
    assert.deepEqual(Array.from(container.querySelectorAll('[data-usl-task-timeline-year-label="1"]')).map(label => label.textContent), ['2027']);
});

// CHANGE: yield defaults are independent of timing and layout and are recorded for reopening.
test('growth-stage yield ratio scales resolved variety yield without changing the source plant', () => {
    const plant = makeCrop({ yield_per_plant_kg: 2.5, days_maturity: 100, spacing_cm: 40 });
    const stage = hooks.normalizeGrowthStage({ stage_key: 'baby', stage_label: 'Baby', gdd_ratio: 0.25, yield_ratio: 0.2 });
    const effective = hooks.applyGrowthStageToPlant(plant, stage);
    assert.equal(effective.yield_per_plant_kg, 0.5);
    assert.equal(plant.yield_per_plant_kg, 2.5);
    assert.equal(effective.days_maturity, 25);
    assert.equal(effective.spacing_cm, 20);
    assert.equal(effective.growth_stage_yield_ratio, 0.2);
    assert.equal(hooks.normalizeGrowthStage({ stage_key: 'baby' }).yieldRatio, 1);
    const saved = hooks.readGrowthStageFromCell({ getAttribute: key => ({ growth_stage_key: 'baby', growth_stage_yield_ratio: '0.2' })[key] });
    assert.equal(saved.yieldRatio, 0.2);
}); // CHANGE

// CHANGE: run the additive stage migration and round-trip against SQLite rather than matching SQL strings.
test('native stage projections save ratios and block inactive custom stages', async t => {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(':memory:'); t.after(() => db.close());
    db.exec(`CREATE TABLE Plants (plant_id INTEGER PRIMARY KEY); INSERT INTO Plants VALUES (1);
        CREATE TABLE PlantGrowthStages (stage_id INTEGER PRIMARY KEY, plant_id INTEGER, stage_key TEXT, stage_label TEXT, gdd_ratio REAL, yield_ratio REAL NOT NULL DEFAULT 1, spacing_ratio REAL, plant_diameter_ratio REAL, plant_height_ratio REAL, sort_order INTEGER, active INTEGER, is_default INTEGER, created_at TEXT, updated_at TEXT, UNIQUE(plant_id, stage_key));
        INSERT INTO PlantGrowthStages VALUES (1, 1, 'baby', 'Baby', 0.25, 1, NULL, NULL, NULL, 0, 1, 0, '', '');`);
    const bridge = { resolvePath: async () => ({ dbPath: 'stage-test' }), open: async () => ({ dbId: 'stage-test' }), close: async () => {},
        query: async (id, sql, params = []) => ({ rows: db.prepare(sql).all(...params) }),
        exec: async (id, sql, params = []) => { if (params.length) return db.prepare(sql).run(...params); db.exec(sql); return {}; } };
    const api = loadSchedulerHooks({ dbBridge: bridge });
    const rows = await api.PlantGrowthStageModel.listByPlantId(1);
    assert.equal(rows[0].yieldRatio, 1);
    assert.equal(db.prepare('SELECT yield_ratio FROM PlantGrowthStages').get().yield_ratio, 1);
    let notifications = 0; api.__testWindow.addEventListener('usl:growthStagesSaved', () => notifications++);
    await api.PlantGrowthStageModel.saveForPlant(1, [{ stage_key: 'baby', stage_label: 'Baby', gdd_ratio: 0.25, yield_ratio: 0.2, active: 1 }]);
    assert.equal((await api.resolveGrowthStageForPlanCrop(1, 'baby')).stage.yieldRatio, 0.2);
    assert.equal(notifications, 1);
    db.exec('UPDATE PlantGrowthStages SET active = 0');
    assert.equal((await api.resolveGrowthStageForPlanCrop(1, 'baby')).ok, false);
    assert.equal((await api.resolveGrowthStageForPlanCrop(1, '')).stage.stageKey, 'mature');
    assert.equal((await api.PlantGrowthStageModel.listByPlantId(1, { includeInactive: true })).length, 1);
}); // CHANGE

// CHANGE: exercise the Python seeder's actual Apply output through the scheduler's database resolver.
test('seeded stage yield multiplies the seeded variety override in the scheduler', async t => { // CHANGE
    const { execFileSync } = require('node:child_process'); // CHANGE
    const { DatabaseSync } = require('node:sqlite'); // CHANGE
    const project = path.resolve(__dirname, '..'); // CHANGE
    const artifactRoot = path.join(project, 'test-results'); // CHANGE
    fs.mkdirSync(artifactRoot, { recursive: true }); // CHANGE
    const temporaryDirectory = fs.mkdtempSync(path.join(artifactRoot, 'seed-yield-integration-')); // CHANGE
    let db = null; // CHANGE
    t.after(() => { // CHANGE
        if (db) db.close(); // CHANGE: close SQLite before cleanup, including on assertion failures and Windows.
        assert.ok(path.resolve(temporaryDirectory).startsWith(path.resolve(artifactRoot) + path.sep)); // CHANGE: check the cleanup target stays inside the test artifact directory.
        fs.rmSync(temporaryDirectory, { recursive: true, force: true }); // CHANGE
    }); // CHANGE
    const databasePath = path.join(temporaryDirectory, 'seeded.sqlite'); // CHANGE
    const seedScript = `
import json, shutil, sqlite3, sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
from trellis_seed.db import apply_run
from trellis_seed.jsonio import write_json
shutil.copy2(sys.argv[2], sys.argv[3])
with sqlite3.connect(sys.argv[3]) as conn:
    plant_id=conn.execute("SELECT plant_id FROM Plants WHERE plant_name='Lettuce'").fetchone()[0]
run_dir=Path(sys.argv[4])
write_json(run_dir/'generated'/'PlantGrowthStages.json', [{'plant_id':plant_id, 'stage_key':'seed_baby', 'stage_label':'Seed Baby', 'gdd_ratio':0.25, 'yield_ratio':0.2}])
write_json(run_dir/'generated'/'PlantVarieties.json', [{'plant_id':plant_id, 'variety_name':'Seed yield integration', 'overrides':{'yield_per_plant_kg':2.5}}])
apply_run(run_dir, Path(sys.argv[3]))
with sqlite3.connect(sys.argv[3]) as conn:
    variety_id=conn.execute("SELECT variety_id FROM PlantVarieties WHERE plant_id=? AND variety_name='Seed yield integration'", [plant_id]).fetchone()[0]
print(json.dumps({'plantId':plant_id, 'varietyId':variety_id}))
`; // CHANGE: only a disposable database copy is seeded; no provider or installed database is involved.
    const identity = JSON.parse(execFileSync('python', ['-c', seedScript, path.join(project, 'scripts'), path.join(project, 'trellis_database', 'Trellis_database.sqlite'), databasePath, path.join(temporaryDirectory, 'run')], { encoding: 'utf8' })); // CHANGE
    db = new DatabaseSync(databasePath); // CHANGE
    const bridge = { resolvePath: async () => ({ dbPath: databasePath }), open: async () => ({ dbId: 'seed-yield-integration' }), close: async () => {}, // CHANGE
        query: async (id, sql, params = []) => ({ rows: db.prepare(sql).all(...params) }), // CHANGE
        exec: async (id, sql, params = []) => { if (params.length) return db.prepare(sql).run(...params); db.exec(sql); return {}; } }; // CHANGE
    const api = loadSchedulerHooks({ dbBridge: bridge }); // CHANGE
    const resolved = await api.resolvePlantForPlanCrop({ ...identity, growthStageKey: 'seed_baby' }); // CHANGE
    assert.equal(resolved.ok, true, resolved.reason); // CHANGE
    assert.equal(resolved.growthStage.yieldRatio, 0.2); // CHANGE
    assert.equal(resolved.plant.yield_per_plant_kg, 0.5); // CHANGE
    assert.equal(db.prepare("SELECT yield_ratio FROM PlantGrowthStages WHERE plant_id=? AND stage_key='seed_baby'").get(identity.plantId).yield_ratio, 0.2); // CHANGE
}); // CHANGE

/** Native catalog fixtures exercise the real selector and deferred persistence, rather than reimplementing them. */ // CHANGE
function recipeSchedulerFixture(options = {}) { // CHANGE
    const fixture = allocationSchedulerFixture(options); Object.defineProperty(fixture.api.__referenceScope, 'manifestId', { get: () => fixture.ui.editor.graph.__trellisReferences.read(fixture.draft.moduleCell).current }); return fixture; // CHANGE
} // CHANGE
async function addSchedulerRecipe(fixture, name, overrides = {}) { // CHANGE
    return fixture.api.recipeLibrary.save(fixture.draft.moduleCell, { name, plantId: 1, plantName: 'Lettuce', methodIds: ['direct_sow.field'], growthStageKeys: ['mature'], growthStageLabels: ['Mature'], template: { version: 2, rules: [fixture.api.taskRuleLibraryForPlanningMode('direct_sow').sow] }, ...overrides }, 'null'); // CHANGE
} // CHANGE

for (const count of [0, 1, 2]) test('scheduler manager return counts ' + count + ' compatible imports without counting ordinary saves', async t => { // CHANGE
    const fixture = recipeSchedulerFixture(); t.after(() => fixture.api.__testWindow.document.defaultView.close()); // CHANGE
    const { pending, dialog } = await editableAllocationDefaults(fixture); [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Tasks').click(); // CHANGE
    let managerCalls = 0; // CHANGE
    fixture.api.__testWindow.TrellisTaskRecipes = { async open({ options }) { // CHANGE
        assert.equal(options.mode, 'import'); managerCalls++; // CHANGE
        const imported = []; for (let index = 0; index < count; index++) imported.push(await addSchedulerRecipe(fixture, 'Imported ' + index)); // CHANGE
        const ordinary = await addSchedulerRecipe(fixture, 'Ordinary save'); // CHANGE
        return { importedRecipeIds: imported.map(recipe => recipe.id), savedRecipeIds: [...imported, ordinary].map(recipe => recipe.id) }; // CHANGE
    } }; // CHANGE
    const starting = dialog.querySelector('[aria-label="Starting recipe"]'), previous = starting.textContent; starting.click(); // CHANGE
    dialog.querySelector('[aria-label="Import recipes…"]').click(); // CHANGE
    await waitForAllocationState(() => managerCalls && (count === 1 ? starting.textContent.includes('Imported 0') : fixture.api.recipeLibrary.read(fixture.draft.moduleCell).length === count + 1)); // CHANGE
    if (count !== 1) assert.equal(starting.textContent, previous); // CHANGE
    assert.equal(dialog.querySelector('.usl-recipe-sidebar'), null); // CHANGE
    [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Cancel').click(); await pending; // CHANGE
    assert.equal(fixture.api.recipeLibrary.read(fixture.draft.moduleCell).length, count + 1, 'manager saves survive scheduler cancellation'); // CHANGE
}); // CHANGE

for (const useImported of [false, true]) test('single import protects a new-recipe draft before ' + (useImported ? 'using the import' : 'keeping current tasks'), async t => { // CHANGE // CHANGE
    const fixture = recipeSchedulerFixture(); t.after(() => fixture.api.__testWindow.document.defaultView.close()); // CHANGE
    const { pending, dialog } = await editableAllocationDefaults(fixture); [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Tasks').click(); // CHANGE
    const check = dialog.querySelector('[aria-label="Save these tasks as a new recipe"]'); check.click(); // CHANGE
    const name = dialog.querySelector('[aria-label="Recipe name"]'); name.value = 'Retain my draft'; name.dispatchEvent(new fixture.api.__testWindow.document.defaultView.Event('input', { bubbles: true })); // CHANGE
    fixture.api.__testWindow.TrellisTaskRecipes = { async open() { const recipe = await addSchedulerRecipe(fixture, 'One import'); return { importedRecipeIds: [recipe.id] }; } }; // CHANGE
    dialog.querySelector('[aria-label="Import recipes…"]').click(); // CHANGE
    await waitForAllocationState(() => [...dialog.querySelectorAll('button')].some(button => button.textContent === 'Keep current tasks')); // CHANGE
    [...dialog.querySelectorAll('button')].find(button => button.textContent === (useImported ? 'Use imported recipe' : 'Keep current tasks')).click(); // CHANGE
    await waitForAllocationState(() => dialog.textContent.includes(useImported ? 'Added and selected: One import' : 'Recipes added; current tasks kept.')); // CHANGE
    assert.equal(name.value, useImported ? '' : 'Retain my draft'); assert.equal(check.checked, !useImported); assert.equal(dialog.querySelector('[aria-label="Starting recipe"]').textContent.includes('One import'), useImported); // CHANGE
    [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Cancel').click(); await pending; // CHANGE
    assert.equal(fixture.api.recipeLibrary.read(fixture.draft.moduleCell).length, 1); // CHANGE
}); // CHANGE

test('recipe creation in defaults mode is name-only and enables Save without lifecycle edits', async t => { // CHANGE
    const fixture = recipeSchedulerFixture({ trackDefaultWrites: true }); t.after(() => fixture.api.__testWindow.document.defaultView.close()); // CHANGE
    const { pending, dialog, save } = await editableAllocationDefaults(fixture); [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Tasks').click(); // CHANGE
    const check = dialog.querySelector('[aria-label="Save these tasks as a new recipe"]'); check.click(); // CHANGE
    const name = dialog.querySelector('[aria-label="Recipe name"]'); name.value = 'New field routine'; name.dispatchEvent(new fixture.api.__testWindow.document.defaultView.Event('input', { bubbles: true })); // CHANGE
    assert.equal(save.disabled, false); assert.equal(dialog.querySelector('.usl-recipe-metadata'), null); // CHANGE
    save.click(); await waitForAllocationState(() => !dialog.isConnected || /Scheduling error/.test(dialog.textContent)); // CHANGE
    assert.equal(dialog.isConnected, false, dialog.textContent); await pending; // CHANGE
    const recipes = fixture.api.recipeLibrary.read(fixture.draft.moduleCell); assert.equal(recipes.length, 1); assert.equal(recipes[0].name, 'New field routine'); // CHANGE
    assert.deepEqual(Array.from(recipes[0].methodIds), ['direct_sow.field']); assert.deepEqual(Array.from(recipes[0].growthStageKeys), ['mature']); // CHANGE
    assert.equal(fixture.api.recipeLibrary.listDefaultAssignments(fixture.draft.moduleCell).length, 0); // CHANGE
}); // CHANGE

test('invalid optional recipe names block primary saves and Cancel discards the new-recipe draft', async t => { // CHANGE
    const fixture = recipeSchedulerFixture({ trackDefaultWrites: true }); t.after(() => fixture.api.__testWindow.document.defaultView.close()); // CHANGE
    const { pending, dialog, save, change } = await editableAllocationDefaults(fixture); change(14); [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Tasks').click(); // CHANGE
    dialog.querySelector('[aria-label="Save these tasks as a new recipe"]').click(); await waitForAllocationState(() => !save.disabled); save.click(); // CHANGE
    await waitForAllocationState(() => /Task recipe name is required/.test(dialog.textContent)); // CHANGE
    assert.equal(fixture.writes.length, 0); assert.equal(fixture.api.recipeLibrary.read(fixture.draft.moduleCell).length, 0); // CHANGE
    [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Cancel').click(); await pending; // CHANGE
}); // CHANGE

test('failed optional recipe saves retain primary defaults and retry only the corrected recipe', async t => { // CHANGE
    const fixture = recipeSchedulerFixture({ trackDefaultWrites: true }); t.after(() => fixture.api.__testWindow.document.defaultView.close()); // CHANGE
    const { pending, dialog, save, change } = await editableAllocationDefaults(fixture); change(14); [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Tasks').click(); // CHANGE
    const references = fixture.ui.editor.graph.__trellisReferences, saveDefaults = references.saveDefaults.bind(references); let failRecipe = true, failedId; // CHANGE
    references.saveDefaults = (garden, action, guard) => saveDefaults(garden, scope => { const write = scope.saveCatalog; scope.saveCatalog = (kind, value) => { if (kind === 'task_recipe_library_json' && failRecipe) { failedId = value.items[0].id; throw new Error('Injected recipe storage failure'); } return write(kind, value); }; return action(scope); }, guard); // CHANGE
    dialog.querySelector('[aria-label="Save these tasks as a new recipe"]').click(); const name = dialog.querySelector('[aria-label="Recipe name"]'); name.value = 'Original draft'; name.dispatchEvent(new fixture.api.__testWindow.document.defaultView.Event('input', { bubbles: true })); // CHANGE
    await waitForAllocationState(() => !save.disabled); save.click(); await waitForAllocationState(() => dialog.textContent.includes('Plant defaults saved; recipe not saved.')); // CHANGE
    const primaryWrites = fixture.writes.filter(write => /UPDATE PlantVarieties/.test(write.sql)).length; assert.equal(primaryWrites, 1); // CHANGE
    failRecipe = false; name.value = 'Corrected draft'; name.dispatchEvent(new fixture.api.__testWindow.document.defaultView.Event('input', { bubbles: true })); // CHANGE
    const retry = [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Retry recipe'); await waitForAllocationState(() => !retry.disabled); retry.click(); // CHANGE
    await waitForAllocationState(() => dialog.textContent.includes('Plant defaults saved; recipe saved.')); // CHANGE
    const recipes = fixture.api.recipeLibrary.read(fixture.draft.moduleCell); assert.equal(recipes.length, 1); assert.equal(recipes[0].id, failedId); assert.equal(recipes[0].name, 'Corrected draft'); // CHANGE
    assert.equal(fixture.writes.filter(write => /UPDATE PlantVarieties/.test(write.sql)).length, primaryWrites); // CHANGE
    [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Cancel').click(); await pending; // CHANGE
}); // CHANGE

test('duplicate names are checked before primary writes and imported choices stay outside search results', async t => { // CHANGE
    const fixture = recipeSchedulerFixture({ trackDefaultWrites: true }); t.after(() => fixture.api.__testWindow.document.defaultView.close()); await addSchedulerRecipe(fixture, 'Already saved'); // CHANGE
    const { pending, dialog, save, change } = await editableAllocationDefaults(fixture); change(14); [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Tasks').click(); // CHANGE
    dialog.querySelector('[aria-label="Starting recipe"]').click(); const search = dialog.querySelector('[aria-label="Search recipes"]'); search.value = 'nothing matches'; search.dispatchEvent(new fixture.api.__testWindow.document.defaultView.Event('input')); // CHANGE
    await waitForAllocationState(() => dialog.querySelector('.usl-recipe-choices').textContent.includes('No matching recipes')); assert.equal(dialog.querySelector('[aria-label="Import recipes…"]').closest('.usl-recipe-choices'), null); // CHANGE
    dialog.querySelector('.usl-recipe-popup').dispatchEvent(new fixture.api.__testWindow.document.defaultView.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); assert.equal(fixture.api.__testWindow.document.activeElement, dialog.querySelector('[aria-label="Starting recipe"]')); // CHANGE
    dialog.querySelector('[aria-label="Save these tasks as a new recipe"]').click(); const name = dialog.querySelector('[aria-label="Recipe name"]'); name.value = 'Already saved'; name.dispatchEvent(new fixture.api.__testWindow.document.defaultView.Event('input', { bubbles: true })); // CHANGE
    await waitForAllocationState(() => !save.disabled); save.click(); await waitForAllocationState(() => dialog.textContent.includes('already exists for this crop')); assert.equal(fixture.writes.length, 0); // CHANGE
    [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Cancel').click(); await pending; // CHANGE
}); // CHANGE

test('manager cancellation preserves an unfinished task editor and an empty picker still offers import', async t => { // CHANGE
    const fixture = recipeSchedulerFixture(); t.after(() => fixture.api.__testWindow.document.defaultView.close()); // CHANGE
    const { pending, dialog } = await editableAllocationDefaults(fixture); [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Tasks').click(); // CHANGE
    assert.equal(dialog.querySelector('[aria-label="Search recipes"]').hidden, true); assert.equal(dialog.querySelector('input[name="trellis-task-recipe"]').checked, true); // CHANGE
    dialog.querySelector('.usl-task-rule').click(); await waitForAllocationState(() => !!dialog.querySelector('[aria-label="Task instructions"]')); // CHANGE
    const instructions = dialog.querySelector('[aria-label="Task instructions"]'); instructions.value = 'Unfinished local technique'; instructions.dispatchEvent(new fixture.api.__testWindow.document.defaultView.Event('input', { bubbles: true })); // CHANGE
    let returned = false; fixture.api.__testWindow.TrellisTaskRecipes = { async open() { returned = true; return { importedRecipeIds: [] }; } }; // CHANGE
    dialog.querySelector('[aria-label="Import recipes…"]').click(); await waitForAllocationState(() => returned); // CHANGE
    assert.equal(dialog.querySelector('[aria-label="Task instructions"]'), instructions); assert.equal(instructions.value, 'Unfinished local technique'); // CHANGE
    [...dialog.querySelectorAll('.usl-scheduler-footer button')].find(button => button.textContent === 'Cancel').click(); await pending; assert.equal(fixture.api.recipeLibrary.read(fixture.draft.moduleCell).length, 0); // CHANGE
}); // CHANGE

test('source deletion in the manager retains the selected planting snapshot', async t => { // CHANGE
    const fixture = recipeSchedulerFixture(); t.after(() => fixture.api.__testWindow.document.defaultView.close()); const recipe = await addSchedulerRecipe(fixture, 'Source routine'); // CHANGE
    const { pending, dialog } = await editableAllocationDefaults(fixture); [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Tasks').click(); dialog.querySelector('[aria-label="Starting recipe"]').click(); // CHANGE
    await waitForAllocationState(() => [...dialog.querySelectorAll('input[name="trellis-task-recipe"]')].some(input => input.closest('label').textContent.includes('Source routine'))); // CHANGE
    const choice = [...dialog.querySelectorAll('input[name="trellis-task-recipe"]')].find(input => input.closest('label').textContent.includes('Source routine')); choice.checked = true; choice.dispatchEvent(new fixture.api.__testWindow.document.defaultView.Event('change')); // CHANGE
    await waitForAllocationState(() => dialog.querySelector('[aria-label="Starting recipe"]').textContent.includes('Source routine') && dialog.querySelectorAll('[data-scheduler-task-rule-index]').length === 1); // CHANGE
    const before = [...dialog.querySelectorAll('[data-scheduler-task-rule-index]')].map(node => node.textContent); assert.ok(before.length); // CHANGE
    fixture.api.__testWindow.TrellisTaskRecipes = { async open() { await fixture.api.recipeLibrary.remove(fixture.draft.moduleCell, recipe.id, JSON.stringify(fixture.api.recipeLibrary.read(fixture.draft.moduleCell)[0])); return { importedRecipeIds: [] }; } }; // CHANGE
    dialog.querySelector('[aria-label="Import recipes…"]').click(); await waitForAllocationState(() => dialog.querySelector('[aria-label="Starting recipe"]').textContent.includes('source unavailable')); // CHANGE
    assert.deepEqual([...dialog.querySelectorAll('[data-scheduler-task-rule-index]')].map(node => node.textContent), before); // CHANGE
    [...dialog.querySelectorAll('.usl-scheduler-footer button')].find(button => button.textContent === 'Cancel').click(); await pending; // CHANGE
}); // CHANGE

test('imports for another planting method do not count toward the sole compatible import', async t => { // CHANGE
    const fixture = recipeSchedulerFixture(); t.after(() => fixture.api.__testWindow.document.defaultView.close()); const { pending, dialog } = await editableAllocationDefaults(fixture); [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Tasks').click(); // CHANGE
    fixture.api.__testWindow.TrellisTaskRecipes = { async open() { // CHANGE
        const matching = await addSchedulerRecipe(fixture, 'Current field recipe'); // CHANGE
        const other = await addSchedulerRecipe(fixture, 'Other method recipe', { methodIds: ['transplant.indoor'], template: { version: 2, rules: [fixture.api.taskRuleLibraryForPlanningMode('transplant').harvest] } }); // CHANGE
        return { importedRecipeIds: [matching.id, other.id] }; // CHANGE
    } }; // CHANGE
    dialog.querySelector('[aria-label="Import recipes…"]').click(); await waitForAllocationState(() => dialog.querySelector('[aria-label="Starting recipe"]').textContent.includes('Current field recipe')); // CHANGE
    assert.equal(fixture.api.recipeLibrary.read(fixture.draft.moduleCell).length, 2); [...dialog.querySelectorAll('.usl-scheduler-footer button')].find(button => button.textContent === 'Cancel').click(); await pending; // CHANGE
}); // CHANGE

/** Open the production Tasks tab and optionally select a saved snapshot before checking recovery controls. */ // CHANGE
async function restoreTasksEditor(fixture, recipeName = null) { // CHANGE
    const editor = await editableAllocationDefaults(fixture), { dialog } = editor; [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Tasks').click(); // CHANGE
    if (recipeName) { // CHANGE
        dialog.querySelector('[aria-label="Starting recipe"]').click(); // CHANGE
        await waitForAllocationState(() => [...dialog.querySelectorAll('input[name="trellis-task-recipe"]')].some(input => input.closest('label').textContent.includes(recipeName))); // CHANGE
        const choice = [...dialog.querySelectorAll('input[name="trellis-task-recipe"]')].find(input => input.closest('label').textContent.includes(recipeName)); choice.checked = true; choice.dispatchEvent(new fixture.api.__testWindow.document.defaultView.Event('change')); // CHANGE
        await waitForAllocationState(() => dialog.querySelector('[aria-label="Starting recipe"]').textContent.includes(recipeName)); // CHANGE
    } // CHANGE
    return { ...editor, restore: [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Restore missing built-in tasks'), add: [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Add Task') }; // CHANGE
} // CHANGE

for (const scenario of ['complete', 'edited', 'missing', 'same-title custom', 'custom only']) test('Restore visibility uses current-method task IDs for ' + scenario + ' snapshots', async t => { // CHANGE
    const fixture = recipeSchedulerFixture(); t.after(() => fixture.api.__testWindow.document.defaultView.close()); // CHANGE
    const lib = fixture.api.taskRuleLibraryForPlanningMode('direct_sow'); let rules = [lib.prep, lib.sow, lib.harvest]; // CHANGE
    if (scenario === 'edited') rules = [{ ...lib.prep, title: 'My bed preparation', durationDays: 42 }, lib.sow, lib.harvest]; // CHANGE
    if (scenario === 'missing') rules = [lib.sow, lib.harvest]; // CHANGE
    if (scenario === 'same-title custom' || scenario === 'custom only') { // CHANGE
        await fixture.ui.editor.graph.__trellisReferences.saveDefaults(fixture.draft.moduleCell, scope => scope.saveCatalog('task_type_registry_json', { version: 1, items: [{ id: 'general', name: 'General Task' }] })); // CHANGE
        const custom = { ...lib.prep, id: 'custom-preparation', taskTypeId: 'general', durationDays: 42 }; rules = scenario === 'custom only' ? [custom] : [custom, lib.sow, lib.harvest]; // CHANGE
    } // CHANGE
    await addSchedulerRecipe(fixture, 'Visibility routine', { template: { version: 2, rules } }); // CHANGE
    const { pending, dialog, restore, add } = await restoreTasksEditor(fixture, 'Visibility routine'); // CHANGE
    const missing = !['complete', 'edited'].includes(scenario); // CHANGE
    await waitForAllocationState(() => restore.hidden === !missing && dialog.querySelectorAll('[data-scheduler-task-rule-index]').length === rules.length); // CHANGE
    if (missing) { // CHANGE
        restore.focus(); restore.click(); restore.click(); // CHANGE: overlapping restores still merge against the latest task set.
        await waitForAllocationState(() => restore.hidden && fixture.api.__testWindow.document.activeElement === add); // CHANGE
        assert.equal(dialog.querySelectorAll('[data-scheduler-task-rule-index]').length, scenario.includes('custom') ? 4 : 3); // CHANGE
    } // CHANGE
    if (scenario === 'edited' || scenario.includes('custom')) assert.match(dialog.querySelector('.usl-tasks-workspace').textContent, /42 days/); // CHANGE
    [...dialog.querySelectorAll('.usl-scheduler-footer button')].find(button => button.textContent === 'Cancel').click(); await pending; assert.equal(fixture.getGraphWrites(), 0); // CHANGE
}); // CHANGE

test('Restore is hidden when template lookup fails and reports the existing inline feedback', async t => { // CHANGE
    const fixture = recipeSchedulerFixture(); t.after(() => fixture.api.__testWindow.document.defaultView.close()); await addSchedulerRecipe(fixture, 'Missing preparation'); // CHANGE
    const { pending, dialog, restore } = await restoreTasksEditor(fixture, 'Missing preparation'); await waitForAllocationState(() => !restore.hidden); // CHANGE
    const bridge = fixture.api.__testWindow.dbBridge, query = bridge.query; let lookups = 0; // CHANGE
    bridge.query = async (id, sql, params) => { if (/FROM PlantingMethods/.test(sql) && /WHERE LOWER\(TRIM\(method_id\)\)/.test(sql) && ++lookups > 1) throw new Error('Injected built-in lookup failure'); return query(id, sql, params); }; // CHANGE
    restore.click(); // CHANGE: the initial restoration succeeds, then the visibility refresh cannot load its method template.
    await waitForAllocationState(() => dialog.textContent.includes('Restore built-in tasks error: Injected built-in lookup failure')); assert.equal(restore.hidden, true); bridge.query = query; // CHANGE
    [...dialog.querySelectorAll('.usl-scheduler-footer button')].find(button => button.textContent === 'Cancel').click(); await pending; // CHANGE
}); // CHANGE

for (const transition of ['method change', 'dialog close']) test('Restore ignores a pending lookup after ' + transition, async t => { // CHANGE
    const fixture = recipeSchedulerFixture(); t.after(() => fixture.api.__testWindow.document.defaultView.close()); fixture.plant.days_transplant = 14; await addSchedulerRecipe(fixture, 'Pending restore routine'); // CHANGE
    const pending = fixture.api.openAllocationScheduleDialog(fixture.ui, fixture.draft, { previewOnly: true }), dialog = await waitForSchedulerDialog(fixture); const view = fixture.api.__testWindow.document.defaultView; // CHANGE
    const lock = dialog.querySelector('[data-allocation-lifecycle-lock]'); lock.checked = false; lock.dispatchEvent(new view.Event('change')); // CHANGE
    [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Tasks').click(); dialog.querySelector('[aria-label="Starting recipe"]').click(); // CHANGE
    await waitForAllocationState(() => [...dialog.querySelectorAll('input[name="trellis-task-recipe"]')].some(input => input.closest('label').textContent.includes('Pending restore routine'))); // CHANGE
    const choice = [...dialog.querySelectorAll('input[name="trellis-task-recipe"]')].find(input => input.closest('label').textContent.includes('Pending restore routine')); choice.checked = true; choice.dispatchEvent(new view.Event('change')); // CHANGE
    const restore = [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Restore missing built-in tasks'); await waitForAllocationState(() => !restore.hidden && dialog.querySelectorAll('[data-scheduler-task-rule-index]').length === 1); // CHANGE
    const workspace = restore.closest('.usl-tasks-workspace'), before = [...workspace.querySelectorAll('[data-scheduler-task-rule-index]')].map(node => node.textContent); // CHANGE
    const bridge = fixture.api.__testWindow.dbBridge, query = bridge.query; let release, held = false; // CHANGE
    bridge.query = async (id, sql, params) => { // CHANGE
        if (/FROM PlantingMethods/.test(sql) && /WHERE LOWER\(TRIM\(method_id\)\)/.test(sql)) { // CHANGE
            if (params[0] === 'direct_sow.field' && !held) { held = true; return new Promise(resolve => { release = () => resolve(query(id, sql, params)); }); } // CHANGE
            if (params[0] === 'transplant.indoor') return { rows: [{ method_id: 'transplant.indoor', method_category_id: 'transplant', method_name: 'Indoor transplant', tasks_required_json: '{"sow":true,"transplant":true}' }] }; // CHANGE
        } // CHANGE
        return query(id, sql, params); // CHANGE
    }; // CHANGE
    restore.click(); await waitForAllocationState(() => !!release); // CHANGE
    if (transition === 'method change') { // CHANGE
        [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Schedule').click(); const method = [...dialog.querySelectorAll('select')].find(select => [...select.options].some(option => option.textContent === 'Indoor transplant')); // CHANGE
        method.value = [...method.options].find(option => option.textContent === 'Indoor transplant').value; method.dispatchEvent(new view.Event('change')); // CHANGE
        const preview = [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Preview Planting'); await waitForAllocationState(() => !preview.disabled && dialog.textContent.includes('Transplant date:')); // CHANGE
    } else { [...dialog.querySelectorAll('.usl-scheduler-footer button')].find(button => button.textContent === 'Cancel').click(); await pending; } // CHANGE
    release(); await new Promise(resolve => setImmediate(resolve)); await new Promise(resolve => setImmediate(resolve)); // CHANGE
    assert.deepEqual([...workspace.querySelectorAll('[data-scheduler-task-rule-index]')].map(node => node.textContent), before); assert.equal(fixture.getGraphWrites(), 0); bridge.query = query; // CHANGE
    if (transition === 'method change') { assert.equal(restore.hidden, false); [...dialog.querySelectorAll('.usl-scheduler-footer button')].find(button => button.textContent === 'Cancel').click(); await pending; } // CHANGE
}); // CHANGE
