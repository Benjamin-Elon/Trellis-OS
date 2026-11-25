const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const DEFAULT_DB_PATH = path.join(PROJECT_ROOT, 'trellis_database', 'Trellis_database.sqlite');
const DEFAULT_RUNS_DIR = path.join(PROJECT_ROOT, 'trellis_seed_runs');
const DEFAULT_REPORT_PATH = path.join(DEFAULT_RUNS_DIR, 'sowing_season_diagnostics_report.json');
const DEFAULT_TOLERANCE_DAYS = 14;

function runDiagnostics(options = {}) {
    const projectRoot = options.projectRoot || PROJECT_ROOT;
    const dbPath = path.resolve(options.dbPath || loadConfiguredDbPath(projectRoot) || DEFAULT_DB_PATH);
    const referencesPath = options.referencesPath ? path.resolve(options.referencesPath) : null;
    const year = Number(options.year || new Date().getFullYear());
    const toleranceDays = Number(options.toleranceDays ?? DEFAULT_TOLERANCE_DAYS);
    const hooks = options.hooks || loadSchedulerHooks(projectRoot);
    const report = {
        ok: true,
        db_path: dbPath,
        references_path: referencesPath,
        year,
        tolerance_days: toleranceDays,
        summary: {
            references: 0,
            within_tolerance: 0,
            outside_tolerance: 0,
            missing_scheduler_window: 0,
            setup_errors: 0
        },
        errors: [],
        rows: []
    };

    let db;
    try {
        let references;
        if (referencesPath) {
            references = loadReferenceRowsFromJson(referencesPath);
            if (fs.existsSync(dbPath)) db = openDatabase(dbPath, { readonly: true }); // CHANGE: optional read-only weather context for JSON references.
        } else {
            db = openDatabase(dbPath, { readonly: true });
            if (!tableExists(db, 'PlantingWindowReferences')) {
                report.ok = false;
                report.errors.push('PlantingWindowReferences table is missing; apply seeder migrations before diagnostics.');
                report.summary.setup_errors = report.errors.length;
                return report;
            }
            references = loadReferenceRows(db);
        }
        report.summary.references = references.length;
        for (const reference of references) {
            const validationErrors = validateReference(reference);
            if (validationErrors.length) {
                report.ok = false;
                report.errors.push(...validationErrors.map(error => `${referenceLabel(reference)}: ${error}`));
                continue;
            }
            reference.dailyClimate = reference.dailyClimate || loadReferenceClimate(hooks, db, reference, year, options.todayISO); // CHANGE
            const row = compareReferenceToScheduler(hooks, reference, { year, toleranceDays });
            report.rows.push(row);
            report.summary[row.status] = (report.summary[row.status] || 0) + 1;
        }
    } catch (error) {
        report.ok = false;
        report.errors.push(error && error.message ? error.message : String(error));
    } finally {
        if (db) db.close();
    }
    report.summary.setup_errors = report.errors.length;
    return report;
}

function loadSchedulerHooks(projectRoot = PROJECT_ROOT) {
    const pluginDir = path.join(projectRoot, 'drawio', 'src', 'main', 'webapp', 'plugins', 'garden_planner_plugins');
    const corePaths = [
        'Garden_Scheduler_Shared_Core.js',
        'Garden_Scheduler_Annual_Core.js',
        'Garden_Scheduler_Perennial_Core.js'
    ].map(fileName => path.join(pluginDir, fileName));
    const dialogPath = path.join(pluginDir, 'Garden_Scheduler_Dialog.js');
    const context = vm.createContext({
        console: quietConsole(),
        Date,
        Math,
        Promise,
        setTimeout,
        clearTimeout,
        window: {
            __TRELLIS_PLANTING_SCHEDULER_TEST__: true
        },
        Draw: {
            loadPlugin(register) {
                register({ editor: { graph: {} } });
            }
        }
    });
    for (const corePath of corePaths) {
        vm.runInContext(fs.readFileSync(corePath, 'utf8'), context, { filename: corePath });
    }
    vm.runInContext(fs.readFileSync(dialogPath, 'utf8'), context, { filename: dialogPath });
    if (!context.window.__TRELLIS_PLANTING_SCHEDULER_TEST_HOOKS__) {
        throw new Error('Scheduler test hooks were not installed.');
    }
    return context.window.__TRELLIS_PLANTING_SCHEDULER_TEST_HOOKS__;
}

function loadReferenceRows(db) {
    return db.prepare(`
        SELECT r.reference_id, r.plant_id, r.city_id, r.method_id, r.stage, r.window_label,
               r.start_mm_dd, r.end_mm_dd, r.start_doy, r.end_doy, r.is_cross_year,
               r.confidence, r.summary AS reference_summary,
               p.plant_name,
               c.city_name,
               pm.method_category_id,
               pm.method_name
        FROM PlantingWindowReferences r
        LEFT JOIN Plants p ON p.plant_id = r.plant_id
        LEFT JOIN Cities c ON c.city_id = r.city_id
        LEFT JOIN PlantingMethods pm ON LOWER(TRIM(pm.method_id)) = LOWER(TRIM(r.method_id))
        ORDER BY p.plant_name, c.city_name, r.method_id, r.stage, r.window_label, r.reference_id
    `).all().map(reference => ({
        ...reference,
        plant: reference.plant_id == null ? null : db.prepare('SELECT * FROM Plants WHERE plant_id = ?').get(reference.plant_id),
        city: reference.city_id == null ? null : db.prepare('SELECT * FROM Cities WHERE city_id = ?').get(reference.city_id)
    }));
}

function loadReferenceRowsFromJson(referencesPath) {
    const parsed = JSON.parse(fs.readFileSync(referencesPath, 'utf8'));
    const rows = Array.isArray(parsed) ? parsed : (parsed.references || []);
    return rows.map((row, index) => ({
        reference_id: row.reference_id ?? `artifact-${index + 1}`,
        plant_id: row.plant_id ?? row.plant?.plant_id ?? null,
        city_id: row.city_id ?? row.city?.city_id ?? null,
        method_id: row.method_id,
        stage: row.stage,
        window_label: row.window_label,
        start_mm_dd: row.start_mm_dd,
        end_mm_dd: row.end_mm_dd,
        start_doy: row.start_doy,
        end_doy: row.end_doy,
        is_cross_year: row.is_cross_year ?? 0,
        confidence: row.confidence,
        reference_summary: row.summary || row.reference_summary || '',
        plant_name: row.plant_name || row.plant?.plant_name || '',
        city_name: row.city_name || row.city?.city_name || '',
        method_category_id: row.method_category_id || row.method?.method_category_id || null,
        method_name: row.method_name || row.method?.method_name || row.method_id,
        plant: row.plant || null,
        city: row.city || null
    }));
}

function openDatabase(dbPath, options = {}) {
    const builtin = loadBuiltinSqlite();
    if (builtin) {
        return new builtin.DatabaseSync(dbPath, { readOnly: !!options.readonly }); // Node runtime fallback
    }
    const BetterSqliteDatabase = require('better-sqlite3');
    return new BetterSqliteDatabase(dbPath, options); // Electron-compatible fallback
}

function loadBuiltinSqlite() {
    const originalEmitWarning = process.emitWarning;
    process.emitWarning = function filteredWarning(warning, ...args) {
        const message = typeof warning === 'string' ? warning : String(warning?.message || warning || '');
        const type = typeof args[0] === 'string' ? args[0] : '';
        if (type === 'ExperimentalWarning' && message.includes('SQLite')) return; // keep diagnostic output readable
        return originalEmitWarning.call(process, warning, ...args);
    };
    try {
        return require('node:sqlite');
    } catch (_) {
        return null;
    } finally {
        process.emitWarning = originalEmitWarning;
    }
}

function quietConsole() {
    return {
        ...console,
        log() {},
        info() {},
        debug() {},
        warn() {}
    };
}

function validateReference(reference) {
    const errors = [];
    if (!reference.plant) errors.push(`cannot resolve plant_id ${reference.plant_id}`);
    if (!reference.city) errors.push(`cannot resolve city_id ${reference.city_id}`);
    if (!reference.method_category_id) errors.push(`cannot resolve method_id ${reference.method_id}`);
    if (!['sow', 'transplant'].includes(String(reference.stage || '').trim())) {
        errors.push(`invalid stage ${reference.stage}`);
    }
    if (!Number.isInteger(Number(reference.start_doy)) || Number(reference.start_doy) < 1 || Number(reference.start_doy) > 366) {
        errors.push(`invalid start_doy ${reference.start_doy}`);
    }
    if (!Number.isInteger(Number(reference.end_doy)) || Number(reference.end_doy) < 1 || Number(reference.end_doy) > 366) {
        errors.push(`invalid end_doy ${reference.end_doy}`);
    }
    return errors;
}

function compareReferenceToScheduler(hooks, reference, { year, toleranceDays }) {
    const base = {
        reference_id: reference.reference_id,
        plant_name: reference.plant_name,
        city_name: reference.city_name,
        method_id: reference.method_id,
        method_name: reference.method_name,
        stage: reference.stage,
        window_label: reference.window_label,
        reference_start_mm_dd: reference.start_mm_dd,
        reference_end_mm_dd: reference.end_mm_dd,
        reference_start_doy: Number(reference.start_doy),
        reference_end_doy: Number(reference.end_doy),
        scheduler_start_mm_dd: null,
        scheduler_end_mm_dd: null,
        scheduler_start_doy: null,
        scheduler_end_doy: null,
        delta_start_days: null,
        delta_end_days: null,
        reason: ''
    };
    try {
        const schedulerWindow = computeSchedulerWindow(hooks, reference, year);
        if (!schedulerWindow || !schedulerWindow.start || !schedulerWindow.end) {
            return { ...base, status: 'missing_scheduler_window', reason: schedulerWindow?.reason || 'no_feasible_scheduler_window' };
        }
        const candidates = schedulerWindow.seasons?.length ? schedulerWindow.seasons.slice() : [schedulerWindow]; // CHANGE
        if (candidates.length > 1 && mmDdFromDate(candidates[0].start) === '01-01' && mmDdFromDate(candidates.at(-1).end) === '12-31' && Number(reference.start_doy) > Number(reference.end_doy)) candidates.push({ start: candidates.at(-1).start, end: candidates[0].end }); // CHANGE: compare a season continuing across January without bridging interior blocked gaps.
        const dayDelta = (actual, expected) => ((actual - expected + 547) % 365) - 182; // CHANGE: shortest signed distance on the reference's non-leap calendar.
        const distance = candidate => Math.abs(dayDelta(mmDdToDoy(mmDdFromDate(candidate.start)), Number(reference.start_doy))) + Math.abs(dayDelta(mmDdToDoy(mmDdFromDate(candidate.end)), Number(reference.end_doy))); // CHANGE
        const matched = candidates.slice().sort((left, right) => distance(left) - distance(right))[0]; // CHANGE: compare an actual season, never an envelope spanning a blocked gap.
        const schedulerStartDoy = mmDdToDoy(mmDdFromDate(matched.start)); // CHANGE
        const schedulerEndDoy = mmDdToDoy(mmDdFromDate(matched.end)); // CHANGE
        const deltaStart = dayDelta(schedulerStartDoy, Number(reference.start_doy)); // CHANGE
        const deltaEnd = dayDelta(schedulerEndDoy, Number(reference.end_doy)); // CHANGE
        const withinTolerance = Math.abs(deltaStart) <= toleranceDays && Math.abs(deltaEnd) <= toleranceDays;
        return {
            ...base,
            scheduler_start_mm_dd: mmDdFromDate(matched.start),
            scheduler_end_mm_dd: mmDdFromDate(matched.end),
            scheduler_start_doy: schedulerStartDoy,
            scheduler_end_doy: schedulerEndDoy,
            delta_start_days: deltaStart,
            delta_end_days: deltaEnd,
            status: withinTolerance ? 'within_tolerance' : 'outside_tolerance',
            reason: withinTolerance ? 'scheduler_window_within_reference_tolerance' : 'scheduler_window_outside_reference_tolerance'
        };
    } catch (error) {
        return { ...base, status: 'missing_scheduler_window', reason: error && error.message ? error.message : String(error) };
    }
}

/** Resolve normal/forecast data with the same source precedence and monthly fallback as runtime. */ // CHANGE
function loadReferenceClimate(hooks, db, reference, year, todayISO = null) { // CHANGE
    const s = hooks.sharedCore; // CHANGE
    const plant = new hooks.PlantModel(reference.plant), city = new hooks.CityClimate(reference.city); // CHANGE
    if (plant.isPerennial()) return null; // CHANGE
    const startDate = asUTCDate(year, 1, 1); // CHANGE
    const endDate = asUTCDate(Math.max(year + 1, year + hooks.getPlantScanYears(plant) - 1), 12, 31); // CHANGE
    let monthlyNormals = s.monthlyTemperatureNormalsFromCity(city), source = 'city monthly normals'; // CHANGE
    let forecastRows = []; // CHANGE
    const policy = reference.climatePolicy || {}; // CHANGE
    const preference = policy.weatherNormalsSource || 'auto'; // CHANGE
    if (db && Number.isFinite(Number(city.city_id))) { // CHANGE
        const monthly = preference !== 'city_weather_daily' && preference !== 'city_monthly_columns' && tableExists(db, 'CityWeatherMonthly') // CHANGE
            ? db.prepare('SELECT CAST(substr(weather_month,6,2) AS INTEGER) AS month, AVG(temp_min_c) AS min, AVG(temp_max_c) AS max, AVG(temp_mean_c) AS mean FROM CityWeatherMonthly WHERE city_id=? GROUP BY month').all(city.city_id) : []; // CHANGE
        const daily = !monthly.length && preference !== 'city_weather_monthly' && preference !== 'city_monthly_columns' && tableExists(db, 'CityWeatherDaily') // CHANGE
            ? db.prepare('SELECT CAST(substr(weather_date,6,2) AS INTEGER) AS month, AVG(temp_min_c) AS min, AVG(temp_max_c) AS max, AVG(temp_mean_c) AS mean FROM CityWeatherDaily WHERE city_id=? GROUP BY month').all(city.city_id) : []; // CHANGE
        const rows = monthly.length ? monthly : daily; // CHANGE
        if (rows.length) { monthlyNormals = { ...monthlyNormals, ...s.normalizeMonthlyTemperatureNormals(Object.fromEntries(rows.map(row => [row.month, { ...row }]))) }; source = monthly.length ? 'CityWeatherMonthly normals' : 'CityWeatherDaily monthly normals'; } // CHANGE
        if (tableExists(db, 'CityWeatherForecastDaily')) forecastRows = db.prepare('SELECT forecast_date,temp_min_c,temp_max_c,temp_mean_c,run_timestamp FROM CityWeatherForecastDaily WHERE city_id=? AND forecast_date BETWEEN ? AND ? ORDER BY forecast_date,run_timestamp').all(city.city_id, startDate.toISOString().slice(0,10), endDate.toISOString().slice(0,10)).map(row => ({ ...row })); // CHANGE
    } // CHANGE
    return s.buildDailyTemperatureSeries({ startDate, endDate, monthlyNormals, forecastRows, todayISO, forecastBlendWeights: policy, source }); // CHANGE
} // CHANGE

function computeSchedulerWindow(hooks, reference, year) { // CHANGE
    const plant = new hooks.PlantModel(reference.plant); // CHANGE
    if (plant.isPerennial()) return { reason: 'perennial_auto_window_not_compared' }; // CHANGE
    const city = new hooks.CityClimate(reference.city); // CHANGE
    const behavior = hooks.resolveMethodBehavior({ methodCategoryId: normId(reference.method_category_id), methodId: normId(reference.method_id) }); // CHANGE
    const policy = hooks.sharedCore.PolicyFlags.fromResolvedBehavior(plant, behavior, reference.climatePolicy); // CHANGE
    const inputs = new hooks.sharedCore.ScheduleInputs({ plant, city, ...behavior, policy, startISO: `${year}-01-01`, seasonEndISO: `${year + 1}-12-31`, // CHANGE
        seasonStartYear: year, harvestWindowDays: hooks.sharedCore.resolveHarvestWindowDays(null, plant), minYieldMultiplier: reference.minYieldMultiplier ?? 0, // CHANGE
        dailyClimate: reference.dailyClimate || null, bedProfile: reference.bedProfile || null, bedProfileSource: 'generic garden bed' }); // CHANGE
    const result = hooks.annualCore.computeAnnualSowingSeasons({ inputs }); // CHANGE
    if (!result.feasible) return { reason: 'no_feasible_scheduler_window', seasons: [] }; // CHANGE
    const shift = reference.stage === 'transplant' && behavior.leadDaysMode === 'days_transplant' ? Number(plant.days_transplant) : 0; // CHANGE
    const seasons = result.seasons.map(window => ({ start: addDaysUTC(window.startDate, shift), end: addDaysUTC(window.endDate, shift) })); // CHANGE
    return { start: seasons[0].start, end: seasons[seasons.length - 1].end, seasons }; // CHANGE
} // CHANGE

function printReportSummary(report) {
    console.log(`Sowing-season diagnostics: ${report.ok ? 'ok' : 'failed'}`);
    console.log(`DB: ${report.db_path}`);
    console.log(`Year: ${report.year}`);
    console.log(`References: ${report.summary.references}`);
    console.log(`Within tolerance: ${report.summary.within_tolerance}`);
    console.log(`Outside tolerance: ${report.summary.outside_tolerance}`);
    console.log(`Missing scheduler window: ${report.summary.missing_scheduler_window}`);
    if (report.errors.length) {
        console.log('Errors:');
        for (const error of report.errors) console.log(`- ${error}`);
    }
}

function loadConfiguredDbPath(projectRoot) {
    const configPath = path.join(projectRoot, 'trellis_seed.config.json');
    if (!fs.existsSync(configPath)) return null;
    try {
        const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        return config.db_path ? path.resolve(projectRoot, config.db_path) : null;
    } catch (_) {
        return null;
    }
}

function tableExists(db, tableName) {
    return !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(tableName);
}

function referenceLabel(reference) {
    return [
        reference.plant_name || `plant_id=${reference.plant_id}`,
        reference.city_name || `city_id=${reference.city_id}`,
        reference.method_id,
        reference.stage,
        reference.window_label
    ].filter(Boolean).join(' / ');
}

function normId(value) {
    return String(value || '').trim().toLowerCase();
}

function asUTCDate(year, month, day) {
    return new Date(Date.UTC(year, month - 1, day));
}

function addDaysUTC(date, days) {
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + days));
}

function finiteNumberOrNull(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
}

function finiteNumberOrDefault(value, fallback) {
    const number = finiteNumberOrNull(value);
    return number == null ? fallback : number;
}

function mmDdFromDate(date) {
    const month = String(date.getUTCMonth() + 1).padStart(2, '0');
    const day = String(date.getUTCDate()).padStart(2, '0');
    return `${month}-${day}`;
}

function mmDdToDoy(value) {
    const parts = String(value || '').split('-').map(part => Number(part));
    if (parts.length !== 2 || !Number.isInteger(parts[0]) || !Number.isInteger(parts[1])) return null;
    const monthDays = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    const [month, day] = parts;
    if (month < 1 || month > 12 || day < 1 || day > monthDays[month - 1]) return null;
    return monthDays.slice(0, month - 1).reduce((sum, item) => sum + item, 0) + day;
}

function parseArgs(argv) {
    const args = {};
    for (let index = 0; index < argv.length; index += 1) {
        const item = argv[index];
        if (item === '--db') args.dbPath = argv[++index];
        else if (item === '--out') args.outPath = argv[++index];
        else if (item === '--references') args.referencesPath = argv[++index];
        else if (item === '--year') args.year = Number(argv[++index]);
        else if (item === '--tolerance-days') args.toleranceDays = Number(argv[++index]);
        else if (item === '--help' || item === '-h') args.help = true;
        else throw new Error(`Unknown argument: ${item}`);
    }
    return args;
}

function printHelp() {
    console.log('Usage: node ./scripts/trellis_seed_sowing_season_diagnostics.cjs [--db path] [--references path] [--out path] [--year 2026] [--tolerance-days 14]');
}

function main() {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
        printHelp();
        return;
    }
    const outPath = path.resolve(args.outPath || DEFAULT_REPORT_PATH);
    const report = runDiagnostics(args);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
    printReportSummary(report);
    console.log(`Report: ${outPath}`);
    if (!report.ok) process.exitCode = 1;
}

if (require.main === module) {
    try {
        main();
    } catch (error) {
        console.error(error && error.message ? error.message : String(error));
        process.exitCode = 1;
    }
}

module.exports = {
    runDiagnostics,
    loadSchedulerHooks,
    compareReferenceToScheduler,
    computeSchedulerWindow,
    loadReferenceRowsFromJson,
    mmDdToDoy,
    openDatabase
};
