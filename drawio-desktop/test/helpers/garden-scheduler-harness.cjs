const { source, runScript } = require('./fixture-source.cjs'); // CHANGE
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const PLUGIN_DIR = path.join(
    __dirname,
    '..',
    '..',
    'drawio',
    'src',
    'main',
    'webapp',
    'plugins',
    'garden_planner_plugins'
);

const SCHEDULER_PATH = path.join(PLUGIN_DIR, 'Garden_Scheduler_Dialog.js');
const SCHEDULER_CORE_PATHS = [
    'Garden_Scheduler_Shared_Core.js',
    'Garden_Scheduler_Annual_Core.js',
    'Garden_Scheduler_Perennial_Core.js'
].map(fileName => path.join(PLUGIN_DIR, fileName));

/** Load the shipped scheduler with optional test-owned cleanup; injected clocks retain caller ownership. */ // NEW
function loadSchedulerHooks(options = {}) { // CHANGE: full-dialog integration can supply reference-data fixtures.
    if (options.window) return loadNativeSchedulerHooks(options); // CHANGE: native DOM objects execute in their owning Chromium realm.
    const dom = new JSDOM('<!doctype html><html><body></body></html>');
    const nativeSetTimeout = setTimeout, nativeClearTimeout = clearTimeout; // NEW: handles remain paired with the provider captured by the original loader, even after a global mock changes.
    const timers = new Set(); let disposed = false; // NEW: only default native timers belong to this fixture.
    function schedule(callback, delay, ...args) { // NEW
        if (disposed) return null; // NEW: asynchronous work cannot reopen a retired fixture.
        const timer = nativeSetTimeout(() => { timers.delete(timer); callback.apply(timer, args); }, delay); // NEW: retain the native Timeout callback receiver and arguments.
        timers.add(timer); return timer; // NEW
    } // NEW
    function cancel(timer) { timers.delete(timer); nativeClearTimeout(timer); } // NEW
    function dispose() { // NEW
        if (disposed) return; disposed = true; // NEW
        for (const timer of timers) nativeClearTimeout(timer); timers.clear(); dom.window.close(); // NEW
    } // NEW
    try { // NEW
        options.t?.after(dispose); // NEW: register before source loading and close the DOM if registration itself fails.
        const hostGraph = options.graph || {}; // CHANGE
        const context = vm.createContext({
            console, crypto: require('node:crypto').webcrypto, // CHANGE
            Date,
            Math,
            Promise,
            setTimeout: schedule, // CHANGE
            clearTimeout: cancel, // CHANGE
            document: dom.window.document,
            Event: dom.window.Event, CustomEvent: dom.window.CustomEvent, // CHANGE
            mxUtils: { button(label, callback) { const button = dom.window.document.createElement('button'); button.textContent = label; button.addEventListener('click', callback); return button; } }, // CHANGE: exercise the actual scheduler UI.
            window: {
                setTimeout: options.globals?.setTimeout || schedule, clearTimeout: options.globals?.clearTimeout || cancel, // NEW: injected clocks retain their existing owner.
                __TRELLIS_PLANTING_SCHEDULER_TEST__: true, crypto: require('node:crypto').webcrypto, // CHANGE
                document: dom.window.document,
                dispatchEvent: dom.window.dispatchEvent.bind(dom.window), // CHANGE: reusable stage saves notify active planners.
                addEventListener: dom.window.addEventListener.bind(dom.window), removeEventListener: dom.window.removeEventListener.bind(dom.window), // CHANGE
                getComputedStyle: dom.window.getComputedStyle.bind(dom.window), localStorage: { getItem: () => null, setItem() {} }, // CHANGE
                dbBridge: options.dbBridge || { resolvePath: async () => ({ dbPath: 'scheduler-test' }), open: async () => ({ dbId: 'scheduler-test' }), query: async () => ({ rows: [] }), exec: async () => ({}), close: async () => ({}) } // CHANGE: default tests have no stored templates.
            },
            Draw: {
                loadPlugin(register) {
                    register({ editor: { graph: hostGraph } }); // CHANGE: exercise read-only growth context against an explicit graph fixture.
                }
            },
            ...options.globals // CHANGE: real mxGraph save integration supplies the production change/geometry constructors.
        });

        const runCore = name => runScript(path.join(PLUGIN_DIR, '../../js/trellis-' + name + '.js'), context); // CHANGE
        runCore('popup');
        runCore('personal-preferences');
        runCore('reference-core');
        context.window.TrellisReferenceCore = context.TrellisReferenceCore;
        runCore('quickstart-catalog');
        for (const corePath of SCHEDULER_CORE_PATHS) runScript(corePath, context);
        runCore('edit-context');
        runScript(SCHEDULER_PATH, context);

        const rootHooks = context.window.__TRELLIS_PLANTING_SCHEDULER_TEST_HOOKS__; // CHANGE
        const C = context.window.TrellisReferenceCore; const store = C.putCatalogBatch(C.newStore({}), Object.fromEntries(C.CATALOGS.map(kind => [kind, { version: 1, items: [] }]))); // CHANGE
        const projection = { store, manifestId: store.current, bridge: new Proxy({}, { get: (_target, key) => context.window.dbBridge?.[key] }), filterRows: (_table, rows) => rows, ...options.referenceScope }; // CHANGE: SQL model fixtures explicitly supply a captured view.
        const hooks = rootHooks.forReferenceScope(projection); // CHANGE
        if (!hooks) throw new Error('Garden scheduler test hooks were not installed.');
        context.window.USL.scheduler = { ...context.window.USL.scheduler, ...hooks.schedulerApi }; // CHANGE: public calls share the captured view while retaining registered calculation cores.
        hooks.__testWindow = context.window; hooks.__testGraph = hostGraph; hooks.__referenceScope = projection; hooks.__testDispose = dispose; // CHANGE
        return hooks;
    } catch (error) { dispose(); throw error; } // NEW: release timers and DOM after partial initialization.
}

/** Load the same scoped test API in Chromium without passing native DOM objects through a Node VM. */ // NEW
function loadNativeSchedulerHooks(options) { // NEW
    const window = options.window, run = file => window.eval(source(file)); // CHANGE
    window.__TRELLIS_PLANTING_SCHEDULER_TEST__ = true; window.dbBridge = options.dbBridge; // NEW
    run(path.join(PLUGIN_DIR, '../../js/trellis-reference-core.js')); // NEW
    run(path.join(PLUGIN_DIR, '../../js/trellis-quickstart-catalog.js')); // NEW
    for (const file of SCHEDULER_CORE_PATHS) run(file); // NEW
    run(SCHEDULER_PATH); // NEW
    const C = window.TrellisReferenceCore, store = C.putCatalogBatch(C.newStore({}), Object.fromEntries(C.CATALOGS.map(kind => [kind, { version: 1, items: [] }]))); // NEW
    const projection = { store, manifestId: store.current, bridge: new Proxy({}, { get: (_target, key) => window.dbBridge?.[key] }), filterRows: (_table, rows) => rows, ...options.referenceScope }; // NEW
    const hooks = window.__TRELLIS_PLANTING_SCHEDULER_TEST_HOOKS__.forReferenceScope(projection); // NEW
    window.USL.scheduler = { ...window.USL.scheduler, ...hooks.schedulerApi }; // NEW
    hooks.__testWindow = window; hooks.__testGraph = options.graph; hooks.__referenceScope = projection; hooks.__testDispose = () => {}; // NEW
    return hooks; // NEW
} // NEW

function makeCity(hooks, meanC = 20) {
    const row = {
        city_name: 'Test City',
        last_spring_frost_doy: 1
    };
    for (let month = 1; month <= 12; month += 1) {
        row[`avg_monthly_high_c${month}`] = meanC + 2;
        row[`avg_monthly_low_c${month}`] = meanC - 2;
    }
    return new hooks.CityClimate(row);
}

function makePlant(hooks, overrides = {}) {
    return new hooks.PlantModel({
        plant_id: 1,
        plant_name: 'Test Plant',
        annual: 1,
        biennial: 0,
        perennial: 0,
        lifespan_years: 1,
        overwinter_ok: 0,
        days_maturity: 30,
        gdd_to_maturity: 475.85, // CHANGE: explicit thermal budget, equivalent to 31 constant 15.35-GDD fixture days.
        days_transplant: 0,
        days_germ: 5,
        harvest_window_days: 7,
        tbase_c: 5,
        tmin_c: 0,
        topt_low_c: 15,
        topt_high_c: 25,
        tmax_c: 40,
        killtemp_c: null,
        soil_temp_min_plant_c: null,
        start_cooling_threshold_c: null,
        yield_per_plant_kg: 1,
        ...overrides
    });
}

function makeInputs(hooks, {
    plant = makePlant(hooks),
    city = makeCity(hooks),
    planningMode = 'direct_sow',
    methodCategoryId = 'direct_sow',
    methodId = 'direct_sow.field',
    startISO = '2026-04-01',
    seasonEndISO = '2026-12-31',
    seasonStartYear = 2026,
    harvestWindowDays = 7,
    minYieldMultiplier = 0,
    policy = null,
    dailyClimate = null
} = {}) {
    return new hooks.ScheduleInputs({
        plant,
        city,
        planningMode,
        methodCategoryId,
        methodId,
        startISO,
        seasonEndISO,
        policy: policy || new hooks.PolicyFlags({
            useSpringFrostGate: false,
            useSoilTempGate: false,
            overwinterAllowed: hooks.requiresOverwinterSchedule(plant)
        }),
        seasonStartYear,
        harvestWindowDays,
        minYieldMultiplier,
        dailyClimate
    });
}

function makeRepeatRule(overrides = {}) {
    return {
        id: 'water',
        title: 'Water {plant}',
        startAnchorStage: 'SOW',
        startOffsetDays: 0,
        startOffsetDirection: 'after',
        endMode: 'fixed_days',
        durationDays: 0,
        repeatMode: 'interval',
        repeatEveryDays: 7,
        repeatUntilMode: 'x_times',
        repeatTimes: 5,
        repeatUntilAnchorStage: 'HARVEST_END',
        repeatCutoffOffsetDays: 0,
        repeatCutoffOffsetDirection: 'after',
        ...overrides
    };
}

module.exports = {
    loadSchedulerHooks,
    makeCity,
    makeInputs,
    makePlant,
    makeRepeatRule,
    SCHEDULER_PATH,
    SCHEDULER_CORE_PATHS
};
