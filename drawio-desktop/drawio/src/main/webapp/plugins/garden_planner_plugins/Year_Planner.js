/**
 * Trellis plugin: Year Planner (listens for dashboard Plan button events)
 *
 * Listens:
 *   window event "usl:planYearRequested" with detail:
 *     { moduleCellId: string, dashCellId?: string, year: number }
 *
 * Stores plan JSON on the module cell attribute:
 *   plan_year_json         -> committed valid plan JSON object keyed by year string
 *   plan_year_drafts_json  -> resumable draft plan JSON object keyed by year string
 */
Draw.loadPlugin(function (ui) {
    const graph = ui.editor && ui.editor.graph;
    if (!graph) return;

    const model = graph.getModel();

    // -------------------- Config --------------------
    const PLAN_YEARS_ATTR = "plan_year_json";
    const PLAN_DRAFTS_ATTR = "plan_year_drafts_json"; // CHANGE: drafts persist invalid/incomplete work without changing committed plans.
    const PLAN_TEMPLATES_ATTR = "plan_year_templates";      // (diagram-scoped)
    const PLAN_UNIT_DEFAULTS_ATTR = "plan_unit_defaults";   // (diagram-scoped, per plantId)
    const PLAN_METADATA_CELL_ATTR = "usl_year_planner_metadata";
    const EPS = 0.0001;
    const TRELLIS_DIALOG_Z = 2000000000;
    const EMPTY_PLAN_SAVE_MESSAGE = "Add at least one crop to the year plan before publishing."; // CHANGE: empty plans persist as drafts but cannot become committed plans.
    const DISABLED_CHIP = "Disabled"; // CHANGE: disabled demand sections present one consistent header status.
    const YEAR_PLAN_SECTION_TABS = [ // CHANGE: section navigation is separate from the selected crop's Basics/Packages tabs.
        { id: "crop-plan", label: "Crop Plan" }, // CHANGE
        { id: "self-sufficiency", label: "Self Sufficiency" }, // CHANGE
        { id: "sales-planning", label: "Sales Planning" }, // CHANGE
        { id: "plan-check", label: "Plan Check" } // CHANGE
    ]; // CHANGE
    const STANDARD_WEIGHT_PACKAGE_UNITS = ["g", "kg", "ounce", "pound"]; // CHANGE: package setup cycles through common weight bases before custom labels.
    const PACKAGE_BASE_OPTIONS = STANDARD_WEIGHT_PACKAGE_UNITS.concat(["plant"]).map(value => ({ value, label: value })); // CHANGE
    const __YP_GLOBAL = window.__uslYearPlannerGlobal || (window.__uslYearPlannerGlobal = {});
    const PLAN_BUTTON_FLASH_EVENT = "usl:yearPlanButtonFlashRequested"; // CHANGE
    const YEAR_PLAN_RETURN_CONTEXTS = __YP_GLOBAL.returnContexts || (__YP_GLOBAL.returnContexts = new Map()); // CHANGE
    const YEAR_PLAN_FLASH_SEEN_KEYS = __YP_GLOBAL.flashSeenKeys || (__YP_GLOBAL.flashSeenKeys = new Set()); // CHANGE

    function cellStableId(cell) {
        return String(cell && (typeof cell.getId === "function" ? cell.getId() : cell.id) || "");
    } // CHANGE

    function yearPlanReturnContextKey(moduleCell, year) {
        return `${cellStableId(moduleCell)}:${String(year || "")}`;
    } // CHANGE

    function installTrellisInteractionModeController() {
        window.Trellis = window.Trellis || {};
        if (window.Trellis.interactionModes && window.Trellis.interactionModes.__trellisInteractionModeController) return window.Trellis.interactionModes;

        let active = null;

        function normalizeId(value) {
            return String(value || "").trim();
        }

        function dispatchChanged(previous, next) {
            if (!window.dispatchEvent) return;
            try {
                window.dispatchEvent(new CustomEvent("trellisInteractionModeChanged", {
                    detail: {
                        previousMode: previous && previous.mode || "",
                        activeMode: next && next.mode || "",
                        ownerId: next && next.ownerId || ""
                    }
                }));
            } catch (_) { }
        }

        function closeActive(reason, approved) { // CHANGE: guarded drafts must approve user-initiated exits.
            const previous = active;
            if (!previous) return false;
            if (!approved && previous.hooks?.beforeClose) { closeActiveAsync(reason); return false; } // NEW
            active = null;
            try {
                if (previous.hooks && typeof previous.hooks.close === "function") previous.hooks.close({ reason: reason || "closed" });
            } finally {
                dispatchChanged(previous, null);
            }
            return true;
        }

        /** Await draft approval without releasing ownership while the confirmation is open. */ // NEW
        async function closeActiveAsync(reason) { // NEW
            const previous = active; if (!previous) return true; // NEW
            if (previous.hooks?.beforeClose && !(await previous.hooks.beforeClose({ reason: reason || 'closed' }))) return false; // NEW
            if (active !== previous) return false; // NEW
            return closeActive(reason, true); // NEW
        } // NEW

        const api = {
            __trellisInteractionModeController: true,
            request(mode, ownerId, hooks) {
                const nextMode = normalizeId(mode);
                const nextOwner = normalizeId(ownerId) || nextMode;
                if (!nextMode) throw new Error("Interaction mode requires a mode id.");
                if (active && active.mode === nextMode && active.ownerId === nextOwner) {
                    active.hooks = hooks || {};
                    return { mode: active.mode, ownerId: active.ownerId };
                }
                const previous = active;
                if (previous?.hooks?.beforeClose) return null; // NEW: guarded callers must use requestAsync before starting their session.
                if (previous) closeActive("replaced");
                active = { mode: nextMode, ownerId: nextOwner, hooks: hooks || {} };
                dispatchChanged(previous, active);
                return { mode: active.mode, ownerId: active.ownerId };
            },
            async requestAsync(mode, ownerId, hooks) { // NEW
                if (!normalizeId(mode)) throw new Error("Interaction mode requires a mode id."); // NEW
                if (active && (active.mode !== normalizeId(mode) || active.ownerId !== (normalizeId(ownerId) || normalizeId(mode))) && !(await closeActiveAsync('replaced'))) return null; // NEW
                return api.request(mode, ownerId, hooks); // NEW
            }, // NEW
            release(mode, ownerId, reason) {
                const requestedMode = normalizeId(mode);
                const requestedOwner = normalizeId(ownerId) || requestedMode;
                if (!active || active.mode !== requestedMode || active.ownerId !== requestedOwner) return false;
                return closeActive(reason || "released", true); // CHANGE: completed owner cleanup never prompts again.
            },
            closeActive,
            closeActiveAsync, // NEW
            getActive() {
                return active ? { mode: active.mode, ownerId: active.ownerId } : null;
            },
            isActive(mode, ownerId) {
                if (!active) return false;
                const requestedMode = normalizeId(mode);
                const requestedOwner = normalizeId(ownerId);
                if (requestedMode && active.mode !== requestedMode) return false;
                if (requestedOwner && active.ownerId !== requestedOwner) return false;
                return true;
            }
        };
        window.Trellis.interactionModes = api;
        return api;
    }

    installTrellisInteractionModeController();

    // -------------------- SessionController --------------------
    /**
     * Owns the single active modal session and all listener/DOM cleanup attached to it.
     */
    const SessionController = (() => {
        let activeSession = null;

        function safeDispose(fn) {
            try { fn && fn(); } catch (_) { }
        }

        function close() {
            const session = activeSession;
            if (!session) return;

            const disposers = Array.isArray(session.disposers) ? session.disposers.slice().reverse() : [];
            session.disposers = [];
            for (const dispose of disposers) safeDispose(dispose);

            if (session.ui && session.ui.modalEl) {
                try { session.ui.modalEl.remove(); } catch (_) { }
                session.ui.modalEl = null;
            }

            activeSession = null;
        }

        function start(moduleCell, year, plan) {
            close();
            const moduleCellId = String(moduleCell?.getId ? moduleCell.getId() : moduleCell?.id || "");
            activeSession = {
                moduleCell,
                moduleCellId,
                year: Number(year),
                plan,
                ui: {
                    modalEl: null,
                    harvestVizByCropId: new Map()
                },
                disposers: []
            };
            return activeSession;
        }

        function isActive(session) {
            return activeSession === session;
        }

        function addWindowListener(session, type, handler, opts) {
            window.addEventListener(type, handler, opts);
            session.disposers.push(() => window.removeEventListener(type, handler, opts));
        }

        function addGraphListener(session, targetGraph, eventName, handler) {
            targetGraph.addListener(eventName, handler);
            session.disposers.push(() => { try { targetGraph.removeListener(handler); } catch (_) { } });
        }

        return { start, close, isActive, addWindowListener, addGraphListener };
    })();



    // -------------------- Env --------------------
    const Env = (() => {
        const DEBUG = false;

        function safeJsonStringParse(s, fallback) {
            try { return JSON.parse(String(s || "")); } catch (_) { return fallback; }
        }

        function uid(prefix) {
            return prefix + "_" + Math.random().toString(36).slice(2, 10);
        }

        return {
            graph,
            model,
            DEBUG,
            safeJsonStringParse,
            uid,
            ATTRS: {
                PLAN_YEARS_ATTR,
                PLAN_DRAFTS_ATTR, // CHANGE
                PLAN_TEMPLATES_ATTR,
                PLAN_UNIT_DEFAULTS_ATTR,
                PLAN_METADATA_CELL_ATTR
            }
        };
    })();














    // -------------------- DiagramStore --------------------
    const DiagramStore = (() => {
        function getCellAttr(cell, key, def = "") {
            if (!cell || !cell.getAttribute) return def;
            const v = cell.getAttribute(key);
            return (v === null || v === undefined) ? def : v;
        }

        function setCellAttr(cell, key, val) {
            if (Env.graph.setAttributeForCell) {
                if (val == null) Env.graph.setAttributeForCell(cell, key, null);
                else Env.graph.setAttributeForCell(cell, key, String(val));
            } else if (cell.value && typeof cell.value.setAttribute === "function") {
                if (val == null) cell.value.removeAttribute(key);
                else cell.value.setAttribute(key, String(val));
            }
        }

        return {
            getCellAttr,
            setCellAttr
        };
    })();

    // -------------------- YearPlanCollapsePreferences --------------------
    const YearPlanCollapsePreferences = (() => {
        const STORAGE_PREFIX = "trellis.yearPlanner.collapse.v1";

        function storage() {
            try { return typeof window !== "undefined" && window.localStorage ? window.localStorage : null; } catch (_) { return null; }
        }

        function moduleCellId(moduleCell) {
            return String(moduleCell && (moduleCell.getId ? moduleCell.getId() : moduleCell.id) || "");
        }

        function storageKey(moduleCell, year) { return window.TrellisPreferences.install(ui).bucket('year-planner', [moduleCellId(moduleCell), year], { cell: moduleCell, windowLocal: true }).key('view'); } // CHANGE

        function normalizeIdList(value) {
            return Array.isArray(value)
                ? Array.from(new Set(value.map(item => String(item || "").trim()).filter(Boolean)))
                : [];
        }

        function normalizePickerTreeState(value) {
            const source = value && typeof value === "object" ? value : {};
            const normalized = {};
            for (const key of Object.keys(source)) {
                if (key === "add-crop") continue; // CHANGE: ignore legacy crop-tree expansion on load and omit it on subsequent saves.
                const ids = normalizeIdList(source[key]);
                if (ids.length) normalized[String(key)] = ids;
            }
            return normalized;
        } // CHANGE: other picker expansion state remains in the existing per-user planner UI preferences.

        function normalize(record) {
            const source = record && typeof record === "object" ? record : {};
            const top = source.top && typeof source.top === "object" ? source.top : {};
            return {
                activeSectionTab: YEAR_PLAN_SECTION_TABS.some(tab => tab.id === source.activeSectionTab) ? source.activeSectionTab : "crop-plan", // CHANGE: old or invalid local preferences start on crop setup.
                top: {
                    cropPlanExpanded: top.cropPlanExpanded === false ? false : true,
                    selfSufficiencyExpanded: top.selfSufficiencyExpanded === true,
                    demandExpanded: top.demandExpanded === false ? false : true,
                    csaExpanded: top.csaExpanded === true,
                    planCheckExpanded: top.planCheckExpanded === true
                },
                collapsedDemandChannelIds: normalizeIdList(source.collapsedDemandChannelIds),
                collapsedDemandLineIds: normalizeIdList(source.collapsedDemandLineIds),
                collapsedSelfSufficiencyLineIds: normalizeIdList(source.collapsedSelfSufficiencyLineIds),
                pickerTreeExpanded: normalizePickerTreeState(source.pickerTreeExpanded) // CHANGE
            };
        }

        function load(moduleCell, year) {
            const bucket = window.TrellisPreferences.install(ui).bucket('year-planner', [moduleCellId(moduleCell), year], { cell: moduleCell, windowLocal: true }); // CHANGE
            const value=normalize(null); // CHANGE
            value.activeSectionTab=bucket.read('activeSectionTab',value.activeSectionTab); // CHANGE
            for (const field of bucket.fields()) { let parts; try { parts=JSON.parse(field); } catch (_) { continue; } if (!Array.isArray(parts) || parts.some(part => typeof part!=='string' || ['__proto__','prototype','constructor'].includes(part))) continue; const saved=bucket.read(field,false); if (parts[0]==='top' && parts[1] in value.top && typeof saved==='boolean') value.top[parts[1]]=saved; else if (['collapsedDemandChannelIds','collapsedDemandLineIds','collapsedSelfSufficiencyLineIds'].includes(parts[0]) && typeof parts[1]==='string' && saved===true) value[parts[0]].push(parts[1]); else if (parts[0]==='pickerTreeExpanded' && parts.length===3 && saved===true) (value.pickerTreeExpanded[parts[1]] ||= []).push(parts[2]); } // NEW
            return normalize(value); // CHANGE
        } // CHANGE

        function save(moduleCell, year, state) {
            if (!state) return; // CHANGE: blocked storage still supports an independent session view.
            const record = normalize({
                activeSectionTab: state.activeSectionTab, // CHANGE: navigation preferences never enter saved plan JSON.
                top: {
                    cropPlanExpanded: state.cropPlanExpanded,
                    selfSufficiencyExpanded: state.selfSufficiencyExpanded,
                    demandExpanded: state.demandExpanded,
                    csaExpanded: state.csaExpanded,
                    planCheckExpanded: state.planCheckExpanded
                },
                collapsedDemandChannelIds: Array.from(state.collapsedDemandChannelIds || []),
                collapsedDemandLineIds: Array.from(state.collapsedDemandLineIds || []),
                collapsedSelfSufficiencyLineIds: Array.from(state.collapsedSelfSufficiencyLineIds || []),
                pickerTreeExpanded: state.pickerTreeExpanded || {} // CHANGE
            });
            const bucket = window.TrellisPreferences.install(ui).bucket('year-planner', [moduleCellId(moduleCell), year], { cell: moduleCell, windowLocal: true }); // CHANGE
            const previous=load(moduleCell,year), changed={}; // CHANGE
            if (previous.activeSectionTab!==record.activeSectionTab) changed.activeSectionTab=record.activeSectionTab; // CHANGE
            for (const [field,value] of Object.entries(record.top)) if (previous.top[field]!==value) changed[JSON.stringify(['top',field])]=value; // NEW
            function patchSet(subject,before,after) { const first=new Set(before || []), next=new Set(after || []); for (const id of new Set([...first,...next])) if (first.has(id)!==next.has(id)) changed[JSON.stringify([...subject,id])]=next.has(id); } // NEW
            for (const field of ['collapsedDemandChannelIds','collapsedDemandLineIds','collapsedSelfSufficiencyLineIds']) patchSet([field],previous[field],record[field]); // NEW
            for (const field of new Set([...Object.keys(previous.pickerTreeExpanded),...Object.keys(record.pickerTreeExpanded)])) patchSet(['pickerTreeExpanded',field],previous.pickerTreeExpanded[field],record.pickerTreeExpanded[field]); // NEW
            if (Object.keys(changed).length) bucket.patch(changed); // CHANGE

        }

        return { load, save, storageKey };
    })();

















    // -------------------- DbClient --------------------
    function createReferenceDbClient(referenceCell = null) { // CHANGE: one captured garden view per modal or pinned consumer.
        const references = graph.__trellisReferences; // CHANGE
        if (!references) throw new Error('Reference data is still loading. Reopen the year planner.'); // CHANGE
        const referenceContext = references.sqlContext(referenceCell), pinnedClients = new Map(); // CHANGE
        let __plantsBasicCache = null; // CHANGE
        async function queryAll(sql, params) { // CHANGE
            const bridge = referenceContext.bridge, opened = await bridge.open('', { readOnly: true }); // CHANGE
            try { return (await bridge.query(opened.dbId, sql, params || [])).rows; } finally { await bridge.close(opened.dbId); } // CHANGE
        } // CHANGE

        async function listPlantsBasicRows() {
            const sql = `
          SELECT plant_id, plant_name, yield_per_plant_kg, harvest_window_days, default_planting_method,
                 default_planting_method_category,
                 annual, biennial, perennial
          FROM Plants
          WHERE abbr IS NOT NULL
          ORDER BY plant_name;`;
            const rows = await queryAll(sql, []); return referenceContext.filterRows('Plants', rows); // CHANGE
        }

        async function getPlantsBasicCached() {
            if (__plantsBasicCache) return __plantsBasicCache;
            __plantsBasicCache = await listPlantsBasicRows();
            return __plantsBasicCache;
        }

        function invalidatePlantsBasicCache() {
            __plantsBasicCache = null;
        }

        async function queryVarietiesByPlantId(plantId) {
            const pid = Number(plantId);
            if (!Number.isFinite(pid)) return [];
            const sql = `
        SELECT variety_id, plant_id, variety_name, maturity_class, overrides_json
        FROM PlantVarieties
        WHERE plant_id = ?
        ORDER BY variety_name COLLATE NOCASE;`;
            const rows = await queryAll(sql, [pid]); return referenceContext.filterRows('PlantVarieties', rows); // CHANGE
        }

        async function queryPlantingMethodsForPlantId(plantId) {
            const pid = Number(plantId);
            if (!Number.isFinite(pid)) return [];
            const sql = `
        SELECT pm.method_id, pm.method_name, pm.method_category_id, allowed.plant_id -- CHANGE: retain the allowed-category key for retirement filtering.
        FROM PlantingMethods pm
        INNER JOIN PlantAllowedMethodCategories allowed
          ON LOWER(TRIM(allowed.method_category_id)) = LOWER(TRIM(pm.method_category_id))
        WHERE allowed.plant_id = ?
        ORDER BY LOWER(TRIM(pm.method_category_id)), LOWER(TRIM(pm.method_name)), LOWER(TRIM(pm.method_id));`;
            const rows = await queryAll(sql, [pid]); return referenceContext.filterRows('PlantingMethods', referenceContext.filterRows('PlantingMethodCategories', referenceContext.filterRows('PlantAllowedMethodCategories', rows))); // CHANGE
        }

        async function queryNutritionByPlantIds(plantIds) {
            const ids = Array.from(new Set((plantIds || []).map(value => Number(value)).filter(Number.isFinite)));
            if (!ids.length) return { available: true, mappings: [], values: [] };
            const placeholders = ids.map(() => "?").join(",");
            try {
                const mappings = await queryAll(`
                    SELECT plant_id, fdc_id, fdc_description, fdc_data_type, food_form, match_confidence, source_url, source_note
                    FROM PlantNutritionMappings
                    WHERE food_form = 'raw' AND plant_id IN (${placeholders});`, ids);
                const values = await queryAll(`
                    SELECT v.plant_id, v.nutrient_key, COALESCE(n.nutrient_name, v.nutrient_key) AS nutrient_name,
                           COALESCE(n.unit, '') AS unit, v.amount_per_100g, v.source_fdc_id
                    FROM PlantNutritionValues v
                    LEFT JOIN NutritionNutrients n ON n.nutrient_key = v.nutrient_key
                    WHERE v.plant_id IN (${placeholders});`, ids);
                return { available: true, mappings, values };
            } catch (_) {
                return { available: false, mappings: [], values: [] };
            }
        } // NEW: nutrition data is optional at runtime until the packaged DB has the schema.

        async function queryNutritionRequirements() {
            try {
                const requirements = await queryAll(`
                    SELECT persona_key, nutrient_key, amount_per_day, unit
                    FROM NutritionRequirements
                    ORDER BY persona_key, nutrient_key;`, []);
                return { available: true, requirements };
            } catch (_) {
                return { available: false, requirements: [] };
            }
        } // NEW

        const api = { // CHANGE
            queryAll,
            listPlantsBasicRows,
            getPlantsBasicCached,
            invalidatePlantsBasicCache,
            queryVarietiesByPlantId,
            queryPlantingMethodsForPlantId,
            queryNutritionByPlantIds,
            queryNutritionRequirements,
            referenceContext,
            forPin(manifestId) { if (!manifestId || manifestId === referenceContext.manifestId) return api; if (!pinnedClients.has(manifestId)) pinnedClients.set(manifestId, createReferenceDbClient(graph.__trellisReferences.consumerCell(referenceContext.garden, manifestId))); return pinnedClients.get(manifestId); }, // NEW
            release: async () => { await referenceContext?.release(); for (const client of pinnedClients.values()) await client.release(); pinnedClients.clear(); } // CHANGE
        }; return api; // CHANGE
    } // CHANGE























    // -------------------- PlanMath --------------------
    const { PlanMath, PlanSchema, DiagramPlanReader, PlanRuntimeService } = window.TrellisPlannerCore.create({ // CHANGE: the main process and editor use the same projection mechanics.
        model: Env.model, getCellAttr: DiagramStore.getCellAttr, allocation: window.TrellisAllocationCore, gardenModules: module => graph.__trellisOwnerWorkspace?.gardens() || [module], cellKey: cell => graph.__trellisOwnerWorkspace?.cellKey(cell) || String(cell?.id || ''), // CHANGE // NEW
        onDiagnostic: (...args) => window.console?.warn?.(...args), // CHANGE
        commercialEnabled: year => window.TrellisProjectLicense ? window.TrellisProjectLicense.commercialEnabled(ui, year) : true // NEW: the project, rather than a private owner's plan, owns the mode.
    });

    // -------------------- NutritionPlanner --------------------
    const NutritionPlanner = (() => {
        const FOCUSED_NUTRIENTS = Object.freeze([
            { key: "energy_kcal", label: "Calories", unit: "kcal" },
            { key: "protein_g", label: "Protein", unit: "g" },
            { key: "fiber_g", label: "Fiber", unit: "g" },
            { key: "vitamin_a_rae_mcg", label: "Vitamin A", unit: "mcg RAE" },
            { key: "vitamin_c_mg", label: "Vitamin C", unit: "mg" },
            { key: "vitamin_k_mcg", label: "Vitamin K", unit: "mcg" },
            { key: "folate_dfe_mcg", label: "Folate", unit: "mcg DFE" },
            { key: "potassium_mg", label: "Potassium", unit: "mg" },
            { key: "iron_mg", label: "Iron", unit: "mg" },
            { key: "calcium_mg", label: "Calcium", unit: "mg" }
        ]);

        function sumSeries(series) {
            return (Array.isArray(series) ? series : []).reduce((sum, value) => sum + Math.max(0, Number(value) || 0), 0);
        }

        function rowsFromMap(nutrientsByPlantId) {
            const rows = [];
            if (!nutrientsByPlantId || typeof nutrientsByPlantId.forEach !== "function") return rows;
            nutrientsByPlantId.forEach((value, plantId) => {
                const nutrientRows = value && typeof value.forEach === "function" ? Array.from(value.values()) : (Array.isArray(value) ? value : []);
                for (const row of nutrientRows) rows.push({ ...(row || {}), plant_id: row && row.plant_id !== undefined ? row.plant_id : plantId });
            });
            return rows;
        }

        function normalizeData(data) {
            const source = data && typeof data === "object" ? data : {};
            const available = source.available !== false;
            const values = Array.isArray(source.values) ? source.values : rowsFromMap(source.nutrientsByPlantId);
            const requirements = Array.isArray(source.requirements) ? source.requirements : [];
            const valuesByPlantId = new Map();
            for (const row of values) {
                const rawPlantId = String(row && (row.plant_id ?? row.plantId) || ''); // CHANGE
                const plantId = row?.reference_manifest_id ? row.reference_manifest_id + '::' + rawPlantId : rawPlantId; // NEW
                const key = String(row && row.nutrient_key || "");
                const amount = Number(row && row.amount_per_100g);
                if (!plantId || !key || !Number.isFinite(amount)) continue;
                if (!valuesByPlantId.has(plantId)) valuesByPlantId.set(plantId, new Map());
                valuesByPlantId.get(plantId).set(key, { amountPer100g: Math.max(0, amount), unit: String(row.unit || "") });
            }
            const requirementsByPersona = new Map();
            for (const row of requirements) {
                const persona = String(row && row.persona_key || "");
                const key = String(row && row.nutrient_key || "");
                const amount = Number(row && row.amount_per_day);
                if (!persona || !key || !Number.isFinite(amount)) continue;
                if (!requirementsByPersona.has(persona)) requirementsByPersona.set(persona, new Map());
                requirementsByPersona.get(persona).set(key, { amountPerDay: Math.max(0, amount), unit: String(row.unit || "") });
            }
            return { available, valuesByPlantId, requirementsByPersona };
        }

        function compute(plan, weekly, data) {
            const normalized = normalizeData(data);
            const self = plan && plan.selfSufficiency || {};
            const adults = Math.max(0, Number(self.adults) || 0);
            const children = Math.max(0, Number(self.children) || 0);
            const multiplier = Math.max(0, Number(self.nutritionMultiplier) || 1);
            const totals = new Map(FOCUSED_NUTRIENTS.map(nutrient => [nutrient.key, { requestedAmount: 0, fulfilledAmount: 0 }]));
            const missingCropIds = new Set();
            const missingCropNames = [];
            const perSelfLine = weekly && weekly.perSelfLine;
            if (perSelfLine && typeof perSelfLine.forEach === "function") {
                perSelfLine.forEach(result => {
                    const crop = PlanMath.findCrop(plan, result && result.cropId);
                    const plantId = String(crop && crop.plantId || "");
                    const nutrientValues = normalized.valuesByPlantId.get(crop?.referenceManifestId ? crop.referenceManifestId + '::' + plantId : plantId); // CHANGE
                    const requestedKg = sumSeries(result && result.target);
                    const fulfilledKg = sumSeries(result && result.usableSupply);
                    if (requestedKg <= EPS && fulfilledKg <= EPS) return;
                    if (!normalized.available) return;
                    if (!plantId || !nutrientValues || !nutrientValues.size) {
                        if (!missingCropIds.has(String(result && result.cropId || ""))) {
                            missingCropIds.add(String(result && result.cropId || ""));
                            missingCropNames.push(crop ? crop.plant || crop.id : String(result && result.cropId || "Unknown crop"));
                        }
                        return;
                    }
                    for (const nutrient of FOCUSED_NUTRIENTS) {
                        const value = nutrientValues.get(nutrient.key);
                        if (!value) continue;
                        const target = totals.get(nutrient.key);
                        target.requestedAmount += requestedKg * 10 * value.amountPer100g;
                        target.fulfilledAmount += fulfilledKg * 10 * value.amountPer100g;
                    }
                });
            }

            const adultReq = normalized.requirementsByPersona.get("adult_19_50") || new Map();
            const childReq = normalized.requirementsByPersona.get("child_1_8") || new Map();
            const rows = FOCUSED_NUTRIENTS.map(nutrient => {
                const requested = totals.get(nutrient.key) || { requestedAmount: 0, fulfilledAmount: 0 };
                const adultAmount = adultReq.get(nutrient.key);
                const childAmount = childReq.get(nutrient.key);
                const requirementAmount = ((Number(adultAmount && adultAmount.amountPerDay) || 0) * adults
                    + (Number(childAmount && childAmount.amountPerDay) || 0) * children) * multiplier * 365;
                return {
                    nutrientKey: nutrient.key,
                    label: nutrient.label,
                    unit: nutrient.unit,
                    requestedAmount: requested.requestedAmount,
                    fulfilledAmount: requested.fulfilledAmount,
                    requirementAmount,
                    requestedCoveragePct: requirementAmount > EPS ? (requested.requestedAmount / requirementAmount) * 100 : 0,
                    fulfilledCoveragePct: requirementAmount > EPS ? (requested.fulfilledAmount / requirementAmount) * 100 : 0
                };
            });
            const warnings = [];
            if (!normalized.available) warnings.push("Nutrition data is not available in this database.");
            for (const name of missingCropNames) warnings.push(`No nutrition mapping for ${name}; excluded from nutrition totals.`);
            return { available: normalized.available, rows, warnings, missingCropNames, missingCropIds: Array.from(missingCropIds) }; // CHANGE: crop diagnostics use IDs rather than matching nutrition warning text.
        }

        return { FOCUSED_NUTRIENTS, compute };
    })();

    // -------------------- PlanSchema --------------------
    /**
     * Owns the persisted plan shape, runtime normalization, validation, and crop identity rules.
     */
    // CHANGE: domain mechanics live in Trellis_Planner_Core.js.

    // -------------------- PlanRepository --------------------
    /**
     * Owns all persisted year-plan, template, and unit-default storage contracts.
     */
    const PlanRepository = (() => {
        function readJsonMap(cell, attributeName) {
            const workspace = Env.graph.__trellisOwnerWorkspace; if (workspace && [Env.ATTRS.PLAN_YEARS_ATTR, Env.ATTRS.PLAN_DRAFTS_ATTR].includes(attributeName)) return JSON.parse(workspace.readAttribute(cell, attributeName)); // CHANGE: every garden opens the same private owner plan.
            const raw = DiagramStore.getCellAttr(cell, attributeName, "");
            const parsed = Env.safeJsonStringParse(raw, null);
            return (parsed && typeof parsed === "object" && !Array.isArray(parsed)) ? parsed : {};
        }

        function writeJsonMap(cell, attributeName, map) {
            if (!cell) return;
            Env.model.beginUpdate();
            try {
                DiagramStore.setCellAttr(cell, attributeName, JSON.stringify(map || {}));
            } finally {
                Env.model.endUpdate();
            }
            Env.graph.refresh(cell);
        }

        function getDiagramRootCell() {
            try { return Env.model.getRoot(); } catch (_) { return null; }
        }

        function findDiagramMetadataCell() {
            const root = getDiagramRootCell();
            if (!root) return null;
            const queue = [root];
            while (queue.length) {
                const cell = queue.shift();
                if (DiagramStore.getCellAttr(cell, Env.ATTRS.PLAN_METADATA_CELL_ATTR, "") === "1") return cell;
                const count = Env.model.getChildCount(cell);
                for (let index = 0; index < count; index++) queue.push(Env.model.getChildAt(cell, index));
            }
            return null;
        }

        /**
         * Creates one invisible vertex so diagram-level JSON is encoded as an XML user object.
         */
        function createDiagramMetadataCell() {
            const parent = Env.graph.getDefaultParent ? Env.graph.getDefaultParent() : getDiagramRootCell();
            if (!parent || typeof Env.graph.insertVertex !== "function") return null;
            const xmlDocument = (typeof mxUtils !== "undefined" && typeof mxUtils.createXmlDocument === "function")
                ? mxUtils.createXmlDocument() : document;
            const value = xmlDocument.createElement("uslYearPlannerMetadata");
            value.setAttribute(Env.ATTRS.PLAN_METADATA_CELL_ATTR, "1");
            const cell = Env.graph.insertVertex(parent, null, value, 0, 0, 0, 0, "shape=none;opacity=0;noLabel=1;locked=1;");
            if (cell && typeof cell.setVisible === "function") cell.setVisible(false);
            if (cell && typeof cell.setConnectable === "function") cell.setConnectable(false);
            return cell;
        }

        function rawCellAttribute(cell, attributeName) {
            return DiagramStore.getCellAttr(cell, attributeName, "");
        }

        function parseJsonMap(raw) {
            const parsed = Env.safeJsonStringParse(raw, null);
            return (parsed && typeof parsed === "object" && !Array.isArray(parsed)) ? parsed : {};
        }

        function readRootJsonMap(attributeName) {
            const metadataCell = findDiagramMetadataCell();
            const metadataRaw = rawCellAttribute(metadataCell, attributeName);
            if (metadataRaw !== "") return parseJsonMap(metadataRaw);
            return readJsonMap(getDiagramRootCell(), attributeName);
        }

        /**
         * Copies both legacy root maps on the first write, then makes the metadata cell canonical.
         */
        function writeRootJsonMap(attributeName, map) {
            const root = getDiagramRootCell();
            Env.model.beginUpdate();
            let metadataCell = null;
            try {
                metadataCell = findDiagramMetadataCell() || createDiagramMetadataCell();
                if (!metadataCell) return;
                for (const legacyAttribute of [Env.ATTRS.PLAN_TEMPLATES_ATTR, Env.ATTRS.PLAN_UNIT_DEFAULTS_ATTR]) {
                    const metadataRaw = rawCellAttribute(metadataCell, legacyAttribute);
                    const legacyRaw = rawCellAttribute(root, legacyAttribute);
                    if (metadataRaw === "" && legacyRaw !== "") DiagramStore.setCellAttr(metadataCell, legacyAttribute, legacyRaw);
                    if (legacyRaw !== "") DiagramStore.setCellAttr(root, legacyAttribute, null);
                }
                DiagramStore.setCellAttr(metadataCell, attributeName, JSON.stringify(map || {}));
            } finally {
                Env.model.endUpdate();
            }
            if (metadataCell) Env.graph.refresh(metadataCell);
        }

        function loadPlanForYear(moduleCell, year) {
            const stored = readJsonMap(moduleCell, Env.ATTRS.PLAN_YEARS_ATTR)[String(year)];
            return (stored && typeof stored === "object" && !Array.isArray(stored))
                ? PlanSchema.normalizeForRuntime(PlanSchema.clonePlain(stored), year)
                : null;
        }

        /** Private annual plans follow owner-workspace authority; legacy diagram plans follow canvas policy. */ // CHANGE
        function assertWritable(moduleCell) { // CHANGE
            const workspace = Env.graph.__trellisOwnerWorkspace; // CHANGE
            if (workspace) { // CHANGE
                workspace.assertCurrent?.(); // CHANGE
                if (workspace.snapshot?.canEdit !== true) throw new Error('This owner workspace is read only.'); // CHANGE
                const users = Env.graph.__trellisUsers || window.Trellis?.users; // CHANGE
                if (workspace.managed && users?.getManagementSummary) { // CHANGE: a captured snapshot cannot outlive accepted owner authority.
                    const summary = users.getManagementSummary(), key = workspace.cellKey(moduleCell); // CHANGE
                    if (!summary.complete || !summary.ownedGardens.some(garden => garden.key === key)) throw new Error('Owner-workspace authority changed. Reopen the current plan.'); // CHANGE
                } // CHANGE
            } else { // CHANGE
                const users = Env.graph.__trellisUsers || window.Trellis?.users; // CHANGE
                if (Env.graph.isEnabled && !Env.graph.isEnabled() || Env.graph.isCellLocked?.(moduleCell) || users?.canEditCell && !users.canEditCell(moduleCell)) throw new Error('You do not have permission to edit this year plan.'); // CHANGE
            } // CHANGE
        } // CHANGE

        function savePlanForYear(moduleCell, year, plan) {
            assertWritable(moduleCell); // CHANGE: command checks remain independent of disabled UI controls.
            if (Env.graph.__trellisOwnerWorkspace) return Env.graph.__trellisOwnerWorkspace.save({ kind: 'plan.publish', year, plan: PlanSchema.serializeForPersistence(plan) }); // CHANGE
            const plans = readJsonMap(moduleCell, Env.ATTRS.PLAN_YEARS_ATTR);
            plans[String(year)] = PlanSchema.serializeForPersistence(plan);
            writeJsonMap(moduleCell, Env.ATTRS.PLAN_YEARS_ATTR, plans);
        }

        function deletePlanForYear(moduleCell, year) {
            assertWritable(moduleCell); // CHANGE: command checks remain independent of disabled UI controls.
            if (Env.graph.__trellisOwnerWorkspace) return Env.graph.__trellisOwnerWorkspace.save({ kind: 'plan.remove', year }); // CHANGE
            const plans = readJsonMap(moduleCell, Env.ATTRS.PLAN_YEARS_ATTR);
            delete plans[String(year)];
            writeJsonMap(moduleCell, Env.ATTRS.PLAN_YEARS_ATTR, plans);
        }

        function normalizeDraftRecord(record, year) {
            if (!record || typeof record !== "object" || Array.isArray(record)) return null;
            const rawPlan = (record.plan && typeof record.plan === "object" && !Array.isArray(record.plan)) ? record.plan : null;
            if (!rawPlan) return null;
            return {
                plan: PlanSchema.normalizeForRuntime(PlanSchema.clonePlain(rawPlan), year),
                updatedAt: String(record.updatedAt || "")
            };
        } // CHANGE: draft metadata stays outside the committed plan payload.

        function loadDraftForYear(moduleCell, year) {
            return normalizeDraftRecord(readJsonMap(moduleCell, Env.ATTRS.PLAN_DRAFTS_ATTR)[String(year)], year);
        } // CHANGE

        function saveDraftForYear(moduleCell, year, plan) {
            assertWritable(moduleCell); // CHANGE: command checks remain independent of disabled UI controls.
            if (Env.graph.__trellisOwnerWorkspace) return Env.graph.__trellisOwnerWorkspace.save({ kind: 'plan.draft', year, plan: PlanSchema.serializeForPersistence(plan) }).then(snapshot => snapshot.drafts[String(year)]); // CHANGE
            const drafts = readJsonMap(moduleCell, Env.ATTRS.PLAN_DRAFTS_ATTR);
            const record = {
                plan: PlanSchema.serializeForPersistence(plan),
                updatedAt: new Date().toISOString()
            };
            drafts[String(year)] = record;
            writeJsonMap(moduleCell, Env.ATTRS.PLAN_DRAFTS_ATTR, drafts);
            return normalizeDraftRecord(record, year);
        } // CHANGE

        function deleteDraftForYear(moduleCell, year) {
            assertWritable(moduleCell); // CHANGE: command checks remain independent of disabled UI controls.
            if (Env.graph.__trellisOwnerWorkspace) return Env.graph.__trellisOwnerWorkspace.snapshot.drafts?.[String(year)] ? Env.graph.__trellisOwnerWorkspace.save({ kind: 'plan.discard', year }) : null; // CHANGE
            const drafts = readJsonMap(moduleCell, Env.ATTRS.PLAN_DRAFTS_ATTR);
            delete drafts[String(year)];
            writeJsonMap(moduleCell, Env.ATTRS.PLAN_DRAFTS_ATTR, drafts);
        } // CHANGE

        function daysInMonthLocal(year, monthIndex) {
            return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate(); // CHANGE: preserve date-only month lengths.
        }

        function shiftYmdByYears(ymd, deltaYears) {
            if (!PlanMath.hasYmd(ymd)) return ymd || "";
            const match = String(ymd).match(/^(\d{4})-(\d{2})-(\d{2})$/);
            if (!match) return ymd;
            const nextYear = Number(match[1]) + Number(deltaYears || 0);
            const monthIndex = Number(match[2]) - 1;
            const safeDay = Math.min(Number(match[3]), daysInMonthLocal(nextYear, monthIndex));
            return PlanMath.toIsoDateLocal(new Date(Date.UTC(nextYear, monthIndex, safeDay))); // CHANGE: shared calendar helpers use UTC dates.
        }

        function shiftFieldYear(target, key, deltaYears) {
            if (target && PlanMath.hasYmd(target[key])) target[key] = shiftYmdByYears(target[key], deltaYears);
        }

        function shiftPlanDateFields(plan, deltaYears) {
            if (!plan || !Number.isFinite(Number(deltaYears)) || Number(deltaYears) === 0) return;
            for (const crop of (plan.crops || [])) {
                shiftFieldYear(crop, "harvestStart", deltaYears);
                shiftFieldYear(crop, "harvestEnd", deltaYears);
            }
            for (const demandLine of (plan.demands || [])) {
                shiftFieldYear(demandLine, "from", deltaYears);
                shiftFieldYear(demandLine, "to", deltaYears);
            }
            for (const selfLine of (plan.selfSufficiency && plan.selfSufficiency.lines || [])) {
                shiftFieldYear(selfLine, "from", deltaYears); // NEW: self-use template dates roll forward with the rest of the plan.
                shiftFieldYear(selfLine, "to", deltaYears); // NEW
            }
            if (!plan.csa) return;
            shiftFieldYear(plan.csa, "start", deltaYears);
            shiftFieldYear(plan.csa, "end", deltaYears);
            for (const component of (plan.csa.components || [])) {
                shiftFieldYear(component, "start", deltaYears);
                shiftFieldYear(component, "end", deltaYears);
            }
        }

        function listTemplateNames() {
            return Object.keys(readRootJsonMap(Env.ATTRS.PLAN_TEMPLATES_ATTR)).sort();
        }

        function loadTemplateByName(name) {
            const template = readRootJsonMap(Env.ATTRS.PLAN_TEMPLATES_ATTR)[String(name || "")];
            return (template && typeof template === "object" && !Array.isArray(template)) ? template : null;
        }

        function saveTemplateByName(name, template) {
            const key = String(name || "").trim();
            if (!key) return;
            const templates = readRootJsonMap(Env.ATTRS.PLAN_TEMPLATES_ATTR);
            templates[key] = template;
            writeRootJsonMap(Env.ATTRS.PLAN_TEMPLATES_ATTR, templates);
        }

        function deleteTemplateByName(name) {
            const key = String(name || "").trim();
            if (!key) return;
            const templates = readRootJsonMap(Env.ATTRS.PLAN_TEMPLATES_ATTR);
            delete templates[key];
            writeRootJsonMap(Env.ATTRS.PLAN_TEMPLATES_ATTR, templates);
        }

        function rekeyTemplateToPlan(template, year, garden) { // CHANGE
            const rekeyed = template ? PlanSchema.clonePlain(template) : {};
            const validYear = value => {
                const number = Number(value);
                return Number.isFinite(number) && number >= 1900 ? number : NaN;
            };
            const targetYearValue = validYear(year);
            const targetYear = Number.isFinite(targetYearValue) ? targetYearValue : new Date().getFullYear();
            const templateBaseYear = validYear(rekeyed.templateBaseYear);
            const planYear = validYear(rekeyed.year);
            const baseYear = Number.isFinite(templateBaseYear) ? templateBaseYear
                : (Number.isFinite(planYear) ? planYear : targetYear);

            PlanSchema.normalizeForRuntime(rekeyed, targetYear);
            shiftPlanDateFields(rekeyed, targetYear - baseYear);

            const idMap = new Map();
            for (const crop of rekeyed.crops) {
                const oldId = crop.id;
                crop.id = Env.uid("crop");
                idMap.set(oldId, crop.id);
                // Retain shifted dates while the destination garden calculates a new estimate.
                delete crop.estimatedHarvestStart;
                delete crop.estimatedHarvestEnd;
                delete crop.estimatedHarvestUnavailableReason;
                PlanSchema.normalizeYieldFieldsForRuntime(crop);
            }
            for (const component of rekeyed.csa.components) {
                component.cropId = idMap.has(component.cropId) ? idMap.get(component.cropId) : "";
            }
            for (const demandLine of rekeyed.demands) {
                demandLine.cropId = idMap.has(demandLine.cropId) ? idMap.get(demandLine.cropId) : "";
            }
            for (const selfLine of (rekeyed.selfSufficiency && rekeyed.selfSufficiency.lines || [])) {
                selfLine.cropId = idMap.has(selfLine.cropId) ? idMap.get(selfLine.cropId) : ""; // NEW: template self-use rows keep pointing at the copied crop rows.
            }
            if (idMap.has(rekeyed.cropFilterId)) rekeyed.cropFilterId = idMap.get(rekeyed.cropFilterId);
            else delete rekeyed.cropFilterId;
            for (const crop of rekeyed.crops || []) crop.calculationLocation = window.TrellisProjectLocation?.read(ui,garden); // CHANGE
            delete rekeyed.templateBaseYear;
            return PlanSchema.normalizeForRuntime(rekeyed, targetYear);
        }

        function getDefaultsForPlant(plantId) {
            const value = readRootJsonMap(Env.ATTRS.PLAN_UNIT_DEFAULTS_ATTR)[String(plantId || "")];
            return Array.isArray(value) ? value : null;
        }

        function saveDefaultsForPlant(plantId, packages) {
            const key = String(plantId || "").trim();
            if (!key) return;
            const defaults = readRootJsonMap(Env.ATTRS.PLAN_UNIT_DEFAULTS_ATTR);
            defaults[key] = Array.isArray(packages) ? packages : [];
            writeRootJsonMap(Env.ATTRS.PLAN_UNIT_DEFAULTS_ATTR, defaults);
        }

        return {
            loadPlanForYear,
            savePlanForYear, assertWritable, // CHANGE: the modal consumes the same authority as persistence.
            deletePlanForYear,
            loadDraftForYear, // CHANGE
            saveDraftForYear, // CHANGE
            deleteDraftForYear, // CHANGE
            listTemplateNames,
            loadTemplateByName,
            saveTemplateByName,
            deleteTemplateByName,
            rekeyTemplateToPlan,
            getDefaultsForPlant,
            saveDefaultsForPlant,
            shiftYmdByYears
        };
    })();





























    // -------------------- DiagramPlanReader --------------------
    // CHANGE: domain mechanics live in Trellis_Planner_Core.js.


















    // -------------------- PlanRuntimeService --------------------
    /**
     * Mutates the live plan with diagram-derived values and returns a DOM-free render model.
     */
    // CHANGE: domain mechanics live in Trellis_Planner_Core.js.

    const PlanningCore = (() => {
        function clonePlan(plan, year) {
            const fallbackYear = Number(year || plan && plan.year) || new Date().getFullYear();
            const copy = PlanSchema.clonePlain(plan || PlanSchema.createEmptyPlan(fallbackYear));
            PlanSchema.normalizeForRuntime(copy, fallbackYear);
            return copy;
        }

        function sumSeries(series) {
            return (Array.isArray(series) ? series : []).reduce((sum, value) => sum + Math.max(0, Number(value) || 0), 0);
        }

        function summarizeAggregate(aggregate) {
            return {
                targetKg: sumSeries(aggregate && aggregate.target),
                usableSupplyKg: sumSeries(aggregate && aggregate.usableSupply),
                shortKg: sumSeries(aggregate && aggregate.short),
                potentialRevenue: sumSeries(aggregate && aggregate.potentialRevenue),
                fulfilledRevenue: sumSeries(aggregate && aggregate.fulfilledRevenue)
            };
        }

        function buildCropSummaries(plan, weekly) {
            return ((plan && plan.crops) || []).map(crop => {
                const arrays = weekly && weekly.perCrop && weekly.perCrop.get(String(crop.id));
                const targetKg = sumSeries(arrays && arrays.target);
                const shortKg = sumSeries(arrays && arrays.short);
                return {
                    cropId: String(crop.id || ""),
                    plantId: String(crop.plantId || ""),
                    varietyId: String(crop.varietyId || ""),
                    label: PlanSchema.cropDisplayLabel(crop),
                    targetKg,
                    harvestKg: sumSeries(arrays && arrays.supply),
                    usableSupplyKg: sumSeries(arrays && arrays.usableSupply),
                    shortKg,
                    surplusKg: sumSeries(arrays && arrays.surplus),
                    status: targetKg <= EPS ? "no_demand" : (shortKg > EPS ? "short" : "satisfied")
                };
            });
        }

        function buildWeekSummaries(plan, weekly) {
            const weeks = weekly && Array.isArray(weekly.weeks) ? weekly.weeks : [];
            return weeks.map((week, weekIndex) => {
                const cropShortages = [];
                for (const crop of ((plan && plan.crops) || [])) {
                    const arrays = weekly.perCrop && weekly.perCrop.get(String(crop.id));
                    const shortKg = Math.max(0, Number(arrays && arrays.short && arrays.short[weekIndex]) || 0);
                    if (shortKg > EPS) cropShortages.push({ cropId: String(crop.id || ""), label: PlanSchema.cropDisplayLabel(crop), shortKg });
                }
                return {
                    weekIndex,
                    start: week && (week.ymd || week.iso) || "", // CHANGE: Allocate needs the canonical week start date from PlanMath week objects.
                    targetKg: Math.max(0, Number(weekly.targetTotal && weekly.targetTotal[weekIndex]) || 0),
                    shortKg: Math.max(0, Number(weekly.shortTotal && weekly.shortTotal[weekIndex]) || 0),
                    cropShortages
                };
            });
        }

        function coverageFromRuntime(runtime, warnings) {
            const plan = runtime && runtime.plan;
            const weekly = runtime && runtime.weekly;
            const prioritySummaries = {};
            for (const priority of (weekly?.perPriority?.keys() || [])) { // CHANGE
                prioritySummaries[priority] = summarizeAggregate(weekly && weekly.perPriority && weekly.perPriority.get(priority));
            }
            return {
                plan,
                year: runtime && runtime.year,
                weekStarts: runtime && runtime.weekStarts || weekly && weekly.weeks || [],
                weekly,
                cropTotals: runtime && runtime.cropTotals || PlanMath.computePlanCropTotals(plan, weekly),
                warnings: Array.from(warnings || runtime && runtime.warnings || []),
                derivedByCropId: runtime && runtime.derivedByCropId || new Map(),
                cropSummaries: buildCropSummaries(plan, weekly),
                weekSummaries: buildWeekSummaries(plan, weekly),
                prioritySummaries,
                totals: {
                    targetKg: sumSeries(weekly && weekly.targetTotal),
                    harvestKg: sumSeries(weekly && weekly.supplyTotal),
                    usableSupplyKg: sumSeries(weekly && weekly.usableSupplyTotal),
                    shortKg: sumSeries(weekly && weekly.shortTotal),
                    surplusKg: sumSeries(weekly && weekly.surplusTotal)
                }
            };
        }

        function computeYearCoverage(input) {
            const options = input || {};
            const plan = clonePlan(options.plan, options.year);
            const year = Number(options.year || plan.year);
            if (options.moduleCell) return coverageFromRuntime(PlanRuntimeService.recalculate(options.moduleCell, year, plan, options.plantingCountOverrides));
            const warnings = [];
            const weekly = PlanMath.computePlanWeekly(plan, warnings);
            return coverageFromRuntime({
                plan,
                year,
                weekStarts: weekly.weeks,
                weekly,
                cropTotals: PlanMath.computePlanCropTotals(plan, weekly),
                warnings,
                derivedByCropId: new Map()
            }, warnings);
        }

        function candidateHarvestSeries(plan, candidate, weekly) {
            const weeks = weekly && weekly.weeks || PlanMath.buildWeekStartsForYearLocal(Number(plan.year), plan.weekStartDow);
            const series = Array(weeks.length).fill(0);
            const kgPerPlant = Number(candidate && candidate.kgPerPlant);
            const plantCount = Math.max(0, Math.trunc(Number(candidate && candidate.plantCount) || 0));
            if (plantCount <= 0 || !Number.isFinite(kgPerPlant) || kgPerPlant <= 0) return series;
            PlanMath.addTotalKgAcrossWindowProrated(series, weeks, candidate.harvestStart, PlanMath.lastHarvestDay(candidate.harvestStart, candidate.harvestEnd), plantCount * kgPerPlant, Number(plan.year));
            return series;
        }

        function simulateCandidatePlanting(input) {
            const base = computeYearCoverage(Object.assign({}, input || {}, { plantingCountOverrides: undefined })); // CHANGE: before coverage must retain committed counts.
            const candidate = input && input.candidate || {};
            const resized = input && input.plantingCountOverrides // CHANGE
                ? computeYearCoverage(Object.assign({}, input, { candidate: undefined })) : base; // CHANGE
            const nextPlan = clonePlan(resized.plan, base.year); // CHANGE
            const crop = PlanMath.findCrop(nextPlan, candidate.cropId);
            if (!crop) return { base, coverage: base, demandServedKg: 0, projectedSurplusKg: 0, reason: "missing_crop" };
            const addSeries = candidateHarvestSeries(nextPlan, { ...candidate, kgPerPlant: candidate.kgPerPlant ?? crop.kgPerPlant }, base.weekly);
            const existingSeries = Array.isArray(crop.__actualHarvestWeeklyKg) ? crop.__actualHarvestWeeklyKg : Array(addSeries.length).fill(0);
            crop.__actualHarvestWeeklyKg = addSeries.map((value, index) => Math.max(0, Number(value) || 0) + Math.max(0, Number(existingSeries[index]) || 0));
            PlanSchema.setCropHarvestWindowSource(crop, "actual_harvest"); // CHANGE: simulated candidate supply behaves like an actual harvest source.
            if (PlanMath.hasYmd(candidate.harvestStart)) crop.harvestStart = candidate.harvestStart;
            if (PlanMath.hasYmd(candidate.harvestEnd)) crop.harvestEnd = PlanMath.lastHarvestDay(candidate.harvestStart, candidate.harvestEnd);
            const coverage = computeYearCoverage({ plan: nextPlan, year: base.year });
            return {
                base,
                coverage,
                demandServedKg: Math.max(0, base.totals.shortKg - coverage.totals.shortKg),
                projectedSurplusKg: Math.max(0, coverage.totals.surplusKg - base.totals.surplusKg)
            };
        }

        function recommendPlantCount(input) {
            const coverage = computeYearCoverage(input || {});
            const candidate = input && input.candidate || {};
            const crop = PlanMath.findCrop(coverage.plan, candidate.cropId);
            const kgPerPlant = Number(candidate.kgPerPlant ?? (crop && crop.kgPerPlant));
            if (!crop || !Number.isFinite(kgPerPlant) || kgPerPlant <= 0) return { plantCount: 0, reachableShortKg: 0, reason: "missing_yield" };
            const arrays = coverage.weekly && coverage.weekly.perCrop && coverage.weekly.perCrop.get(String(crop.id));
            const weeks = coverage.weekStarts || [];
            const unit = candidateHarvestSeries(coverage.plan, { ...candidate, kgPerPlant, plantCount: 1 }, coverage.weekly);
            const smallestHarvest = Math.min(...unit.filter(kg => kg > 0));
            if (!arrays || !Number.isFinite(smallestHarvest)) return { plantCount: 0, reachableShortKg: 0, reason: "no_reachable_horizon" };

            // Include existing inventory. A new harvest can free an earlier batch for a later week.
            function shortage(count) {
                const supply = unit.map((kg, i) => (arrays.supply[i] || 0) + kg * count);
                return sumSeries(PlanMath.buildUsableSupplySeries(supply, arrays.target, crop.shelfLifeDays, weeks).short);
            }
            const target = sumSeries(arrays.target);
            // At this bound each active harvest week alone can supply the whole year's target.
            let high = Math.min(Number.MAX_SAFE_INTEGER, Math.ceil(target / smallestHarvest));
            const minimumShort = shortage(high);
            const reachableShortKg = Math.max(0, sumSeries(arrays.short) - minimumShort);
            const tolerance = 1e-12 * Math.max(1, target);
            if (reachableShortKg <= tolerance) return { plantCount: 0, reachableShortKg: 0, reason: "no_reachable_horizon" };
            let low = 1;
            while (low < high) {
                const mid = low + Math.floor((high - low) / 2);
                if (shortage(mid) <= minimumShort + tolerance) high = mid;
                else low = mid + 1;
            }
            return { plantCount: low, reachableShortKg };
        }

        function loadPlanForYear(moduleCell, year) {
            return PlanRepository.loadPlanForYear(moduleCell, year);
        }

        return { computeYearCoverage, simulateCandidatePlanting, recommendPlantCount, summarizeAggregate, loadPlanForYear };
    })();

    window.USL = window.USL || {};
    window.USL.planningCore = Object.assign({}, window.USL.planningCore, PlanningCore);

    // -------------------- Dashboard model --------------------
    /**
     * Produces persistence-safe modal state and presentation metrics from one runtime calculation.
     * This layer has no DOM dependencies so status, dirty-state, and selection rules remain testable.
     */
    const YearPlanDashboard = (() => {
        const EPS = 0.0001;

        function uniqueMessages(messages) {
            const seen = new Set();
            const out = [];
            for (const message of (messages || [])) {
                const text = String(message || "").trim();
                if (!text || seen.has(text)) continue;
                seen.add(text);
                out.push(text);
            }
            return out;
        }

        function validationMessage(result) {
            return String(result && result.message || result || "").trim();
        }

        function validationKey(result) {
            if (!result || typeof result !== "object") return validationMessage(result);
            const target = result.target && typeof result.target === "object" ? JSON.stringify(result.target) : "";
            return `${result.code || ""}|${result.cropId || ""}|${result.packageIndex ?? ""}|${result.componentIndex ?? ""}|${target}|${validationMessage(result)}`;
        }

        function uniqueValidationResults(results) {
            const seen = new Set();
            const out = [];
            for (const result of (results || [])) {
                const message = validationMessage(result);
                if (!message) continue;
                const key = validationKey(result);
                if (seen.has(key)) continue;
                seen.add(key);
                out.push(result);
            }
            return out;
        }

        /** Resolves validation ownership from exact IDs or source row references; shared setup has no owner. */ // CHANGE
        function validationCropId(plan, result) { // CHANGE
            const target = result && result.target || {}; // CHANGE
            if (result && result.cropId) return String(result.cropId); // CHANGE
            if (target.cropId) return String(target.cropId); // CHANGE
            const scope = String(result && result.scope || target.area || ""); // CHANGE
            let rows = []; // CHANGE
            let index; // CHANGE
            let rowId; // CHANGE
            if (scope === "demand") { // CHANGE
                rows = plan.demands || []; // CHANGE
                index = target.lineIndex; // CHANGE
                rowId = target.lineId; // CHANGE
            } else if (scope === "self-sufficiency") { // CHANGE
                rows = plan.selfSufficiency && plan.selfSufficiency.lines || []; // CHANGE
                index = target.selfLineIndex; // CHANGE
                rowId = target.selfLineId; // CHANGE
            } else if (scope === "csa") { // CHANGE
                rows = plan.csa && plan.csa.components || []; // CHANGE
                index = result.componentIndex ?? target.componentIndex; // CHANGE
            } // CHANGE
            const matches = rowId ? rows.filter(row => String(row && row.id || "") === String(rowId)) : []; // CHANGE
            const row = Number.isInteger(index) && index >= 0 ? rows[index] : (matches.length === 1 ? matches[0] : null); // CHANGE
            return String(row && row.cropId || ""); // CHANGE
        } // CHANGE

        /** Collects only issues attributable to this crop identity, retaining existing repair destinations. */ // CHANGE
        function collectCropIssues(plan, metric, validationErrors, weekly, nutrition) { // CHANGE
            const crop = metric.crop; // CHANGE
            const cropId = String(crop.id || ""); // CHANGE
            const label = PlanSchema.cropDisplayLabel(crop); // CHANGE
            const issues = []; // CHANGE
            const seen = new Set(); // CHANGE
            const add = issue => { // CHANGE
                const key = `${issue.code || issue.message}|${JSON.stringify(issue.target || {})}`; // CHANGE
                if (seen.has(key)) return; // CHANGE
                seen.add(key); // CHANGE
                issues.push(issue); // CHANGE
            }; // CHANGE
            for (const result of validationErrors) { // CHANGE
                if (validationCropId(plan, result) !== cropId) continue; // CHANGE
                const type = result.scope === "crop" ? (result.target && result.target.tab === "packages" ? "crop-packages" : "crop-setup") : result.scope; // CHANGE
                add({ code: result.code, type, tone: "danger", message: validationMessage(result), target: result.target, result }); // CHANGE
            } // CHANGE
            if (!PlanMath.packageUnitOptions(crop).length) { // CHANGE
                add({ code: "crop.needs_packages", type: "crop-packages", tone: "warning", message: `${label} needs a package unit.`, target: { area: "crop", cropId, tab: "packages", field: "addPackage" } }); // CHANGE
            } // CHANGE
            if (metric.shortKg > EPS) { // CHANGE
                const timing = metric.supplyKg + EPS >= metric.targetKg; // CHANGE
                add({ code: timing ? "crop.timing" : "crop.shortage", type: "crop-status", tone: timing ? "warning" : "danger", message: timing ? `${label} has timing issues: ${formatKg(metric.shortKg)} expired or unavailable.` : `${label} is short ${formatKg(metric.shortKg)}.`, target: { area: "plan-check", cropId } }); // CHANGE
            } // CHANGE
            for (const warning of weekly && weekly.cropWarnings || []) { // CHANGE
                if (String(warning.cropId || "") !== cropId) continue; // CHANGE
                let target = warning.target; // CHANGE
                const price = warning.code === "package.missing_price"; // CHANGE
                if (price) { // CHANGE
                    const unitKey = String(warning.unit || "").trim().toLowerCase(); // CHANGE
                    const packageIndex = (crop.packages || []).findIndex(pkg => String(pkg.unit || "").trim().toLowerCase() === unitKey); // CHANGE
                    if (packageIndex >= 0) target = { area: "crop", cropId, tab: "packages", field: "price", packageIndex }; // CHANGE
                } // CHANGE
                add({ code: warning.code, type: price ? "package-prices" : warning.target && warning.target.area || "crop-status", tone: "warning", message: warning.message, target }); // CHANGE
            } // CHANGE
            if (crop.__growthStageUnavailable) { // CHANGE
                add({ code: "crop.unavailable_stage", type: "crop-setup", tone: "warning", message: `${label}: ${crop.__growthStageUnavailable}`, target: { area: "crop", cropId, tab: "basics", field: "growthStageKey" } }); // CHANGE
            } // CHANGE
            if ((nutrition && nutrition.missingCropIds || []).includes(cropId)) { // CHANGE
                add({ code: "nutrition.missing_mapping", type: "nutrition", tone: "warning", message: `No nutrition mapping for ${label}; excluded from nutrition totals.`, target: { area: "self-sufficiency", section: "nutrition" } }); // CHANGE
            } // CHANGE
            return issues; // CHANGE
        } // CHANGE

        /** Chooses the dot state without altering the existing supply/demand status calculations. */ // CHANGE
        function cropIndicatorState(metric, issues) { // CHANGE
            if (issues.some(issue => issue.tone === "danger") || metric.status === "Missing data") return "error"; // CHANGE
            if (issues.some(issue => issue.tone === "warning")) return "warning"; // CHANGE
            if (metric.status === "No demand") return "no-demand"; // CHANGE
            return metric.status === "Surplus" ? "surplus" : "ok"; // CHANGE
        } // CHANGE

        function persistenceSnapshot(plan) {
            const persistedPlan = PlanSchema.serializeForPersistence(plan || {});
            const packageDefaultCropIds = ((plan && plan.crops) || [])
                .filter(crop => crop && crop.savePackagesAsDefault)
                .map(crop => String(crop.id || ""))
                .sort();
            return JSON.stringify({ persistedPlan, packageDefaultCropIds });
        }

        function resolveSelectedCropId(crops, requestedId, removedIndex) {
            const list = Array.isArray(crops) ? crops : [];
            const wanted = String(requestedId || "");
            if (wanted && list.some(crop => String(crop && crop.id || "") === wanted)) return wanted;
            if (list.length === 0) return "";
            const index = Number.isFinite(Number(removedIndex))
                ? Math.max(0, Math.min(list.length - 1, Math.trunc(Number(removedIndex))))
                : 0;
            return String(list[index] && list[index].id || "");
        }

        function applyCollapsePreferences(state, preferences) {
            const prefs = preferences && typeof preferences === "object" ? preferences : {};
            const top = prefs.top && typeof prefs.top === "object" ? prefs.top : {};
            state.activeSectionTab = YEAR_PLAN_SECTION_TABS.some(tab => tab.id === prefs.activeSectionTab) ? prefs.activeSectionTab : "crop-plan"; // CHANGE
            state.csaExpanded = top.csaExpanded === true;
            state.selfSufficiencyExpanded = true; // CHANGE: single-section tabs always expose their contents, including legacy collapsed plans.
            state.demandExpanded = top.demandExpanded === false ? false : true;
            state.cropPlanExpanded = true; // CHANGE
            state.planCheckExpanded = true; // CHANGE
            state.collapsedDemandChannelIds = new Set(Array.isArray(prefs.collapsedDemandChannelIds) ? prefs.collapsedDemandChannelIds.map(String).filter(Boolean) : []);
            state.collapsedDemandLineIds = new Set(Array.isArray(prefs.collapsedDemandLineIds) ? prefs.collapsedDemandLineIds.map(String).filter(Boolean) : []);
            state.collapsedSelfSufficiencyLineIds = new Set(Array.isArray(prefs.collapsedSelfSufficiencyLineIds) ? prefs.collapsedSelfSufficiencyLineIds.map(String).filter(Boolean) : []);
            state.pickerTreeExpanded = prefs.pickerTreeExpanded && typeof prefs.pickerTreeExpanded === "object" ? PlanSchema.clonePlain(prefs.pickerTreeExpanded) : {}; // CHANGE
            return state;
        }

        function createState(plan, preferences) {
            const crops = (plan && plan.crops) || [];
            return applyCollapsePreferences({
                selectedCropId: resolveSelectedCropId(crops, "", 0),
                activeTab: "basics",
                csaExpanded: false,
                selfSufficiencyExpanded: false,
                demandExpanded: true,
                planCheckScope: "combined",
                collapsedDemandChannelIds: new Set(),
                collapsedDemandLineIds: new Set(),
                collapsedSelfSufficiencyLineIds: new Set(),
                pickerTreeExpanded: {}, // CHANGE
                collapsedDiagnosticsSectionIds: new Set(), // NEW: question-mark help sections persist only for the active dialog session.
                cropPlanExpanded: true,
                planCheckExpanded: false,
                hadBlockingErrors: false,
                hadCsaErrors: false,
                hadSelfSufficiencyErrors: false,
                hadDemandErrors: false,
                baselineSnapshot: "",
                validationState: "idle",
                lastSavedAt: null,
                lastDraftSavedAt: null, // CHANGE
                closePromptOpen: false,
                extraDiagnostics: [],
                saveValidationErrors: [] // CHANGE: populated only after save attempts so new empty plans do not open invalid.
            }, preferences);
        }

        function markBaseline(state, plan, savedAt) {
            state.baselineSnapshot = persistenceSnapshot(plan);
            state.validationState = "valid";
            state.lastSavedAt = savedAt || null;
            return state.baselineSnapshot;
        }

        function isDirty(state, plan) {
            return !!state && persistenceSnapshot(plan) !== String(state.baselineSnapshot || "");
        }

        function buildMethodOptions(rows, currentValue) {
            const current = String(currentValue || "").trim();
            const seen = new Set();
            const options = [];
            for (const row of (rows || [])) {
                const value = String(row && row.method_id || "").trim();
                if (!value || seen.has(value)) continue;
                seen.add(value);
                options.push({ value, label: String(row.method_name || value), methodCategoryId: String(row && row.method_category_id || "").trim(), unavailable: false });
            }
            if (current && !seen.has(current)) options.unshift({ value: current, label: `${current} (legacy/unavailable)`, methodCategoryId: PlanSchema.inferMethodCategoryFromMethodId(current), unavailable: true });
            return options;
        }

        function formatKg(value) {
            const number = Number(value);
            return Number.isFinite(number) ? `${number.toFixed(1)} kg` : "-";
        }

        function formatYmd(ymd) {
            const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ""));
            if (!match) return "";
            const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(match[2]) - 1];
            return month ? `${month} ${match[3]}` : "";
        }

        function formatMoney(value) {
            const number = Number(value);
            return Number.isFinite(number) ? `$${number.toFixed(2)}` : "-";
        }

        function summarizeDemandAggregate(aggregate) {
            const sum = values => (Array.isArray(values) ? values : []).reduce((total, value) => total + Math.max(0, Number(value) || 0), 0);
            return {
                targetKg: sum(aggregate && aggregate.target),
                usableSupplyKg: sum(aggregate && aggregate.usableSupply),
                shortKg: sum(aggregate && aggregate.short),
                potentialRevenue: sum(aggregate && aggregate.potentialRevenue),
                fulfilledRevenue: sum(aggregate && aggregate.fulfilledRevenue),
                lineCount: Array.isArray(aggregate && aggregate.lineIds) ? aggregate.lineIds.length : 0
            };
        }

        function summarizeCsaWeekly(csaWeekly) {
            const sum = values => (Array.isArray(values) ? values : []).reduce((total, value) => total + Math.max(0, Number(value) || 0), 0);
            return {
                targetKg: sum(csaWeekly && csaWeekly.target),
                usableSupplyKg: sum(csaWeekly && csaWeekly.usableSupply),
                shortKg: sum(csaWeekly && csaWeekly.short),
                potentialRevenue: sum(csaWeekly && csaWeekly.potentialRevenue),
                fulfilledRevenue: sum(csaWeekly && csaWeekly.fulfilledRevenue),
                componentValuePerBox: Math.max(0, Number(csaWeekly && csaWeekly.componentValuePerBox) || 0),
                salePricePerBox: Math.max(0, Number(csaWeekly && csaWeekly.salePricePerBox) || 0)
            };
        }

        function summarizeSelfSufficiencyWeekly(selfWeekly) {
            const sum = values => (Array.isArray(values) ? values : []).reduce((total, value) => total + Math.max(0, Number(value) || 0), 0);
            return {
                targetKg: sum(selfWeekly && selfWeekly.target),
                usableSupplyKg: sum(selfWeekly && selfWeekly.usableSupply),
                shortKg: sum(selfWeekly && selfWeekly.short),
                groceryValue: sum(selfWeekly && selfWeekly.groceryValue),
                fulfilledGroceryValue: sum(selfWeekly && selfWeekly.fulfilledGroceryValue)
            };
        } // NEW: household grocery value mirrors revenue summaries but stays separate from sales.

        function buildCompactStatus(dashboard) {
            const cropCount = Math.max(0, Math.trunc(Number(dashboard && dashboard.cropCount) || 0));
            const parts = [String(Number(dashboard && dashboard.year) || ""), `${cropCount} crop${cropCount === 1 ? "" : "s"}`];
            if (Number(dashboard && dashboard.shortKg) > EPS) parts.push(`Short ${formatKg(dashboard.shortKg)}`);
            else if (Number(dashboard && dashboard.surplusKg) > EPS) parts.push(`Surplus ${formatKg(dashboard.surplusKg)}`);
            if (dashboard && dashboard.dirty) parts.push("Unsaved");
            return parts.filter(Boolean).join(" \u00b7 ");
        }

        function buildCsaSummary(plan) {
            const csa = plan && plan.csa;
            if (!csa || !csa.enabled) return "CSA Box Plan: Off";
            const parts = [`CSA Box Plan: ${Math.max(0, Math.trunc(Number(csa.boxesPerWeek) || 0))} boxes/week`];
            const start = formatYmd(csa.start);
            const end = formatYmd(csa.end);
            if (start || end) parts.push(`${start || "?"}\u2013${end || "?"}`);
            const componentCount = Array.isArray(csa.components) ? csa.components.length : 0;
            parts.push(`${componentCount} component${componentCount === 1 ? "" : "s"}`);
            return parts.join(" \u00b7 ");
        }

        function syncExpansionState(state, dashboard, csaErrors, demandErrors, selfSufficiencyErrors) {
            const hasBlockingErrors = !!(dashboard && dashboard.validationErrors && dashboard.validationErrors.length);
            const hasCsaErrors = !!(csaErrors && csaErrors.length);
            const hasDemandErrors = !!(demandErrors && demandErrors.length);
            const hasSelfSufficiencyErrors = !!(selfSufficiencyErrors && selfSufficiencyErrors.length);
            const changes = { planCheckChanged: false, csaChanged: false, demandChanged: false, selfSufficiencyChanged: false };
            if (hasBlockingErrors && !state.hadBlockingErrors && !state.planCheckExpanded) {
                state.planCheckExpanded = true;
                changes.planCheckChanged = true;
            }
            if (hasCsaErrors && !state.hadCsaErrors && !state.csaExpanded) {
                state.csaExpanded = true;
                changes.csaChanged = true;
            }
            if (hasDemandErrors && !state.hadDemandErrors && !state.demandExpanded) {
                state.demandExpanded = true;
                changes.demandChanged = true;
            }
            if (hasSelfSufficiencyErrors && !state.hadSelfSufficiencyErrors && !state.selfSufficiencyExpanded) {
                state.selfSufficiencyExpanded = true;
                changes.selfSufficiencyChanged = true;
            }
            state.hadBlockingErrors = hasBlockingErrors;
            state.hadCsaErrors = hasCsaErrors;
            state.hadDemandErrors = hasDemandErrors;
            state.hadSelfSufficiencyErrors = hasSelfSufficiencyErrors;
            return changes;
        }

        function compute(plan, runtime, options) {
            const settings = options || {};
            const rows = runtime && Array.isArray(runtime.cropTotals) ? runtime.cropTotals : [];
            const rowsById = new Map(rows.map(row => [String(row && row.crop && row.crop.id || ""), row]));
            const weekly = runtime && runtime.weekly;
            const cropMetrics = [];
            let targetKg = 0;
            let supplyKg = 0;
            let shortKg = 0;
            let surplusKg = 0;
            let actualHarvestActive = false;
            let estimatedHarvestActive = false;
            let manualHarvestDates = false;

            for (const crop of ((plan && plan.crops) || [])) {
                const row = rowsById.get(String(crop.id || "")) || { targetKg: 0, supplyKg: 0, plantsReq: NaN, seedsReq: NaN };
                const chartSummary = weekly
                    ? PlanMath.summarizePlanChartModel(PlanMath.buildPlanChartModel(weekly, String(crop.id)))
                    : {
                        targetKg: Math.max(0, Number(row.targetKg) || 0),
                        harvestKg: Math.max(0, Number(row.supplyKg) || 0),
                        usableSupplyKg: Math.min(Math.max(0, Number(row.targetKg) || 0), Math.max(0, Number(row.supplyKg) || 0)),
                        shortKg: Math.max(0, (Number(row.targetKg) || 0) - (Number(row.supplyKg) || 0)),
                        expiredKg: 0
                    };
                const target = chartSummary.targetKg;
                const supply = chartSummary.harvestKg;
                const shortage = chartSummary.shortKg;
                const surplus = Math.max(0, supply - chartSummary.usableSupplyKg);
                const errors = PlanSchema.validateCrop(crop);
                if (target > EPS && (!PlanMath.hasYmd(crop.harvestStart) || !PlanMath.hasYmd(crop.harvestEnd))) {
                    const cropName = String(crop.plant || crop.id);
                    const field = PlanMath.hasYmd(crop.harvestStart) ? "harvestEnd" : "harvestStart";
                    errors.push({ scope: "crop", code: "crop.missing_harvest_window", message: `Enter a harvest window for ${cropName}.`, cropId: String(crop.id || ""), field, relatedFields: ["harvestStart", "harvestEnd"], target: { area: "crop", cropId: String(crop.id || ""), tab: "basics", field, relatedFields: ["harvestStart", "harvestEnd"] } }); // CHANGE
                }
                let status = "OK";

                if (errors.length > 0) status = "Missing data";
                else if (target <= EPS) status = "No demand";
                else if (shortage > EPS && supply + EPS < target) status = "Short";
                else if (shortage > EPS) status = "Expired / timing issue";
                else if (surplus > EPS) status = "Surplus";

                targetKg += target;
                supplyKg += supply;
                shortKg += shortage;
                surplusKg += surplus;
                const derived = runtime && runtime.derivedByCropId && runtime.derivedByCropId.get(String(crop.id));
                const harvestWindowSource = String(crop.harvestWindowSource || "manual");
                actualHarvestActive = actualHarvestActive || (!!derived
                    && Array.isArray(derived.actualHarvestWeeklyKg)
                    && derived.actualHarvestWeeklyKg.some(value => Number(value) > 0)); // CHANGE: actual supply is record-backed regardless of selected harvest-window source.
                estimatedHarvestActive = estimatedHarvestActive || harvestWindowSource === "sowing_window_estimate";
                manualHarvestDates = manualHarvestDates || harvestWindowSource === "manual";

                cropMetrics.push({
                    crop,
                    targetKg: target,
                    supplyKg: supply,
                    shortKg: shortage,
                    surplusKg: surplus,
                    expiredKg: chartSummary.expiredKg,
                    plantsReq: Number(row.plantsReq),
                    seedsReq: Number(row.seedsReq),
                    errors,
                    status
                });
            }

            const validationErrors = uniqueValidationResults([
                ...PlanSchema.validate(plan),
                ...cropMetrics.flatMap(metric => metric.errors),
                ...((settings.extraValidationErrors) || []) // CHANGE: save-only blockers surface through the existing Plan Check diagnostics.
            ]);
            const channelMetrics = ((plan && plan.demandChannels) || []).map(channel => {
                const channelId = String(channel && channel.id || "");
                const summary = summarizeDemandAggregate(weekly && weekly.perChannel && weekly.perChannel.get(channelId));
                summary.lineCount = ((plan && plan.demands) || []).filter(line => String(line && line.channelId || "") === channelId).length;
                const priorityKg = {}; // CHANGE: aggregate configured numeric levels.
                for (const result of (weekly && weekly.perDemandLine ? weekly.perDemandLine.values() : [])) {
                    if (result.channelId !== channelId) continue;
                    priorityKg[result.priority] = (priorityKg[result.priority] || 0) + result.target.reduce((sum, value) => sum + Math.max(0, Number(value) || 0), 0);
                }
                return { channel, ...summary, priorityKg, status: summary.shortKg > EPS ? "Short" : "OK" };
            });
            const priorityMetrics = Array.from(weekly?.perPriority?.keys() || []).map(priority => ({ // CHANGE
                priority,
                ...summarizeDemandAggregate(weekly && weekly.perPriority && weekly.perPriority.get(priority))
            }));
            const potentialRevenue = channelMetrics.reduce((sum, metric) => sum + metric.potentialRevenue, 0);
            const fulfilledRevenue = channelMetrics.reduce((sum, metric) => sum + metric.fulfilledRevenue, 0);
            const csaMetric = summarizeCsaWeekly(weekly && weekly.csa);
            const selfSufficiencyMetric = summarizeSelfSufficiencyWeekly(weekly && weekly.selfSufficiency);
            const selfSufficiencyNutrition = NutritionPlanner.compute(plan, weekly, settings.nutritionData || plan.__nutritionData || {});
            for (const metric of cropMetrics) { // CHANGE
                metric.issues = collectCropIssues(plan, metric, validationErrors, weekly, selfSufficiencyNutrition); // CHANGE
                metric.indicatorState = cropIndicatorState(metric, metric.issues); // CHANGE
            } // CHANGE
            const totalPotentialRevenue = potentialRevenue + csaMetric.potentialRevenue;
            const totalFulfilledRevenue = fulfilledRevenue + csaMetric.fulfilledRevenue;
            const shortageWeeks = [];
            if (weekly && Array.isArray(weekly.weeks)) {
                for (let i = 0; i < weekly.weeks.length; i++) {
                    const channelDemandKg = channelMetrics.reduce((sum, metric) => {
                        const aggregate = weekly.perChannel && weekly.perChannel.get(String(metric.channel.id));
                        return sum + Math.max(0, Number(aggregate && aggregate.target && aggregate.target[i]) || 0);
                    }, 0);
                    const channelShortKg = channelMetrics.reduce((sum, metric) => {
                        const aggregate = weekly.perChannel && weekly.perChannel.get(String(metric.channel.id));
                        return sum + Math.max(0, Number(aggregate && aggregate.short && aggregate.short[i]) || 0);
                    }, 0);
                    const csaDemandKg = Math.max(0, Number(weekly.csa && weekly.csa.target[i]) || 0);
                    const csaShortKg = Math.max(0, Number(weekly.csa && weekly.csa.short[i]) || 0);
                    const selfDemandKg = Math.max(0, Number(weekly.selfSufficiency && weekly.selfSufficiency.target[i]) || 0);
                    const selfShortKg = Math.max(0, Number(weekly.selfSufficiency && weekly.selfSufficiency.short[i]) || 0);
                    if (channelShortKg + csaShortKg + selfShortKg <= EPS) continue;
                    shortageWeeks.push({
                        week: String(weekly.weeks[i] && weekly.weeks[i].iso || ""),
                        selfDemandKg, selfShortKg, channelDemandKg, channelShortKg, csaDemandKg, csaShortKg
                    });
                }
            }
            const diagnostics = uniqueMessages([
                ...((runtime && runtime.warnings) || []),
                ...validationErrors.map(validationMessage),
                ...((selfSufficiencyNutrition && selfSufficiencyNutrition.warnings) || []),
                ...((plan && plan.selfSufficiency && plan.selfSufficiency.enabled !== false && plan.selfSufficiency.lines || []).length && !((Number(plan.selfSufficiency.adults) || 0) + (Number(plan.selfSufficiency.children) || 0)) ? ["Self Sufficiency has crop demand lines but household size is zero. Nutrition coverage will be 0%."] : []), // CHANGE
                ...((settings.extraDiagnostics) || [])
            ]);
            const badges = [];
            if (cropMetrics.some(metric => metric.status === "Missing data")) badges.push("Missing data");
            if (cropMetrics.some(metric => metric.status === "Short")) badges.push("Short");
            if (cropMetrics.some(metric => metric.status === "Expired / timing issue")) badges.push("Expired / timing issue");
            if (cropMetrics.some(metric => metric.status === "Surplus")) badges.push("Surplus");
            if (cropMetrics.length > 0 && cropMetrics.every(metric => metric.status === "OK" || metric.status === "No demand")) badges.push("OK");
            if (actualHarvestActive) badges.push("Actual harvest active");
            if (estimatedHarvestActive) badges.push("Sowing windows");
            if (manualHarvestDates) badges.push("Manual harvest dates");
            if (settings.dirty) badges.push("Unsaved");

            return {
                year: Number(plan && plan.year),
                cropCount: cropMetrics.length,
                targetKg,
                supplyKg,
                shortKg,
                surplusKg,
                warningCount: diagnostics.length,
                validationErrors,
                diagnostics,
                badges,
                dirty: !!settings.dirty,
                cropMetrics,
                cropMetricsById: new Map(cropMetrics.map(metric => [String(metric.crop.id), metric])),
                channelMetrics,
                channelMetricsById: new Map(channelMetrics.map(metric => [String(metric.channel.id), metric])),
                priorityMetrics,
                csaMetric,
                selfSufficiencyMetric,
                selfSufficiencyNutrition,
                shortageWeeks,
                potentialRevenue,
                fulfilledRevenue,
                totalPotentialRevenue,
                totalFulfilledRevenue
            };
        }

        return {
            createState,
            applyCollapsePreferences,
            markBaseline,
            isDirty,
            persistenceSnapshot,
            resolveSelectedCropId,
            uniqueMessages,
            validationMessage,
            uniqueValidationResults,
            buildMethodOptions,
            formatKg,
            formatMoney,
            formatYmd,
            summarizeDemandAggregate,
            summarizeSelfSufficiencyWeekly,
            buildCompactStatus,
            buildCsaSummary,
            syncExpansionState,
            compute
        };
    })();

    // -------------------- Modal UI (dashboard) --------------------

    function downloadJson(filename, obj) {
        const txt = JSON.stringify(obj, null, 2);
        const blob = new Blob([txt], { type: "application/json;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
    }

    const YP_COLORS = Object.freeze({
        primary: "#2f6fed",
        primaryBg: "#eef4ff",
        primarySoft: "#dbe8ff",
        primaryDark: "#1f4fbf",
        success: "#256a36",
        successBg: "#edf8f0",
        successSoft: "#62a96b",
        danger: "#b3261e",
        dangerBg: "#fdebea",
        warning: "#b56a00",
        warningBg: "#fff4df",
        neutral900: "#222",
        neutral700: "#555",
        neutral500: "#777",
        neutral300: "#ddd",
        neutral100: "#f7f7f7"
    });

    /** Defines the chart's visual encodings once for rendering, legend controls, and hover details. */
    const PLAN_CHART_SERIES = Object.freeze([
        { id: "target", label: "Target demand", tooltipLabel: "Target", field: "targetKg", kind: "line", color: YP_COLORS.primary, lineWidth: 2, dash: [], help: "Weekly demand required by channel and CSA plans." },
        { id: "available", label: "Available supply", tooltipLabel: "Available", field: "availableSupplyKg", kind: "dashed-line", color: YP_COLORS.success, lineWidth: 2, dash: [6, 3], help: "Projected inventory available before weekly demand is allocated." },
        { id: "usable", label: "Usable supply", tooltipLabel: "Usable", field: "usableSupplyKg", kind: "line", color: YP_COLORS.successSoft, lineWidth: 1.5, dash: [], help: "Available supply used to satisfy this week's demand." },
        { id: "harvest", label: "Harvest", tooltipLabel: "Projected harvest", field: "harvestKg", kind: "bar", color: YP_COLORS.success, fill: YP_COLORS.successBg, help: "Projected weight from scheduled plantings for the week." },
        { id: "shortage", label: "Shortage", tooltipLabel: "Short", field: "shortKg", kind: "area", color: YP_COLORS.danger, fill: YP_COLORS.dangerBg, help: "Demand that remains unmet after available supply is used." },
        { id: "expired", label: "Expired", tooltipLabel: "Expired", field: "expiredKg", kind: "point", color: YP_COLORS.warning, help: "Stored harvest that reaches the end of its shelf life this week." }
    ]);

    function isPlanChartSeriesVisible(visibleSeriesIds, seriesId) {
        return !visibleSeriesIds || visibleSeriesIds.has(seriesId);
    }

    function drawPlanChart(canvas, chartModel, visibleSeriesIds) {
        const ctx = canvas.getContext("2d");
        const rows = Array.isArray(chartModel) ? chartModel : [];
        const seriesById = new Map(PLAN_CHART_SERIES.map(series => [series.id, series]));
        if (!ctx) return null;
        const width = canvas.width;
        const height = canvas.height;
        ctx.clearRect(0, 0, width, height);
        if (!rows.length) return null;

        const padLeft = 48;
        const padRight = 14;
        const padTop = 12;
        const padBottom = 28;
        const plotRight = width - padRight;
        const plotBottom = height - padBottom;
        const plotWidth = plotRight - padLeft;
        const plotHeight = plotBottom - padTop;
        const step = plotWidth / rows.length;
        const weekCenters = rows.map((row, index) => padLeft + ((index + 0.5) * step));
        const maxValue = Math.max(1, ...rows.flatMap(row => [
            row.targetKg,
            row.harvestKg,
            row.availableSupplyKg,
            row.usableSupplyKg,
            row.expiredKg
        ]).map(value => Math.max(0, Number(value) || 0)));
        const y = value => plotBottom - ((Math.max(0, Number(value) || 0) / maxValue) * plotHeight);

        ctx.font = "10px Arial";
        ctx.textBaseline = "middle";
        ctx.lineWidth = 1;
        for (let tick = 0; tick <= 4; tick++) {
            const value = maxValue * tick / 4;
            const tickY = y(value);
            ctx.strokeStyle = tick === 0 ? "#999" : "#e4e4e4";
            ctx.beginPath();
            ctx.moveTo(padLeft, tickY);
            ctx.lineTo(plotRight, tickY);
            ctx.stroke();
            ctx.fillStyle = "#555";
            ctx.textAlign = "right";
            ctx.fillText(`${value.toFixed(value >= 10 ? 0 : 1)} kg`, padLeft - 5, tickY);
        }

        let previousMonth = "";
        for (let index = 0; index < rows.length; index++) {
            const week = String(rows[index].week || "");
            const month = week.slice(0, 7);
            if (!month || month === previousMonth) continue;
            const boundaryX = padLeft + (index * step);
            ctx.strokeStyle = "#d4d4d4";
            ctx.beginPath();
            ctx.moveTo(boundaryX, padTop);
            ctx.lineTo(boundaryX, plotBottom);
            ctx.stroke();
            ctx.fillStyle = "#666";
            ctx.textAlign = "left";
            ctx.textBaseline = "alphabetic";
            ctx.fillText(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(week.slice(5, 7)) - 1] || "", boundaryX + 2, height - 8);
            previousMonth = month;
        }

        const barWidth = Math.max(2, Math.min(12, step * 0.58));
        for (let index = 0; index < rows.length; index++) {
            const row = rows[index];
            const centerX = weekCenters[index];
            if (isPlanChartSeriesVisible(visibleSeriesIds, "harvest")) {
                const harvestTop = y(row.harvestKg);
                ctx.fillStyle = seriesById.get("harvest").fill;
                ctx.fillRect(centerX - (barWidth / 2), harvestTop, barWidth, plotBottom - harvestTop);
            }
            if (isPlanChartSeriesVisible(visibleSeriesIds, "shortage") && row.shortKg > 0) {
                const targetY = y(row.targetKg);
                const usableY = y(row.usableSupplyKg);
                ctx.fillStyle = seriesById.get("shortage").fill;
                ctx.fillRect(centerX - (step * 0.38), targetY, step * 0.76, Math.max(2, usableY - targetY));
            }
            if (isPlanChartSeriesVisible(visibleSeriesIds, "expired") && row.expiredKg > 0) {
                ctx.fillStyle = seriesById.get("expired").color;
                ctx.beginPath();
                ctx.arc(centerX, y(row.expiredKg), 3, 0, Math.PI * 2);
                ctx.fill();
            }
        }

        function drawLine(field, color, lineWidth, dash) {
            ctx.strokeStyle = color;
            ctx.lineWidth = lineWidth;
            ctx.setLineDash(dash || []);
            ctx.beginPath();
            for (let index = 0; index < rows.length; index++) {
                const pointY = y(rows[index][field]);
                if (index === 0) ctx.moveTo(weekCenters[index], pointY);
                else ctx.lineTo(weekCenters[index], pointY);
            }
            ctx.stroke();
            ctx.setLineDash([]);
        }

        for (const series of PLAN_CHART_SERIES) {
            if ((series.kind === "line" || series.kind === "dashed-line") && isPlanChartSeriesVisible(visibleSeriesIds, series.id)) {
                drawLine(series.field, series.color, series.lineWidth, series.dash);
            }
        }

        return { rows, weekCenters, plotLeft: padLeft, plotRight, step, maxValue };
    }

    function harvestTimelineMarkers(weekStarts, crop) {
        const weeks = Array.isArray(weekStarts) ? weekStarts : [];
        const markers = new Map();
        const addMarker = (field, label) => {
            const ymd = crop && crop[field];
            if (!PlanMath.hasYmd(ymd)) return;
            const index = PlanMath.weekIndexForDate(weeks, ymd);
            if (index < 0) return;
            const existing = markers.get(index) || [];
            existing.push({ label, ymd });
            markers.set(index, existing);
        };
        addMarker("harvestStart", "S");
        addMarker("harvestEnd", "E");
        return markers;
    }

    /** Builds the selected-crop timeline rows from existing weekly demand, harvest, and inventory arrays. */
    function buildCropTimelineModel(weekStarts, cropWeekly) {
        const weeks = Array.isArray(weekStarts) ? weekStarts : [];
        const source = cropWeekly && typeof cropWeekly === "object" ? cropWeekly : {};
        const length = Math.max(
            weeks.length,
            Array.isArray(source.target) ? source.target.length : 0,
            Array.isArray(source.supply) ? source.supply.length : 0,
            Array.isArray(source.endingInventory) ? source.endingInventory.length : 0,
            Array.isArray(source.surplus) ? source.surplus.length : 0,
            Array.isArray(source.sourcesByWeek) ? source.sourcesByWeek.length : 0 // CHANGE
        );
        const numberAt = (series, index) => Math.max(0, Number(Array.isArray(series) ? series[index] : 0) || 0);
        const rows = [];
        for (let index = 0; index < length; index++) {
            const demandKg = numberAt(source.target, index);
            const harvestKg = numberAt(source.supply, index);
            const inventoryKg = Array.isArray(source.endingInventory)
                ? numberAt(source.endingInventory, index)
                : numberAt(source.surplus, index);
            const usableSupplyKg = numberAt(source.usableSupply, index);
            const shortKg = numberAt(source.short, index);
            const expiredKg = numberAt(source.expired, index);
            const solidBars = [
                { id: "demand", label: "Demand", valueKg: demandKg },
                { id: "inventory", label: "Remaining inventory", valueKg: inventoryKg }
            ]
                .filter(bar => bar.valueKg > EPS)
                .sort((a, b) => (b.valueKg - a.valueKg) || ["demand", "inventory"].indexOf(a.id) - ["demand", "inventory"].indexOf(b.id));
            const bars = harvestKg > EPS
                ? [...solidBars, { id: "harvest", label: "Raw harvest", valueKg: harvestKg }]
                : solidBars; // CHANGE: raw-harvest outline always renders in front of solid bars.
            rows.push({
                week: weeks[index] || null,
                demandKg,
                harvestKg,
                inventoryKg,
                usableSupplyKg,
                shortKg,
                expiredKg,
                bars,
                sources: source.sourcesByWeek && source.sourcesByWeek[index] || null // CHANGE
            });
        }
        return rows;
    }

    function cropTimelineHasSources(sourceModel) {
        if (!sourceModel) return false;
        if ((sourceModel.plantings || []).length) return true;
        return (sourceModel.demandGroups || []).some(group => group && group.rows && group.rows.length);
    } // CHANGE

    function formatSourceKg(value) {
        const kg = Math.max(0, Number(value) || 0);
        return `${kg >= 10 ? kg.toFixed(1) : kg.toFixed(2)} kg`;
    } // CHANGE

    function sourceMetricText(row, fields) {
        return fields
            .map(item => ({ label: item[0], value: Math.max(0, Number(row && row[item[1]]) || 0) }))
            .filter(item => item.value > EPS)
            .map(item => `${item.label} ${formatSourceKg(item.value)}`)
            .join(" | ");
    } // CHANGE

    function cropTimelineCropLabel(crop) { // CHANGE
        const plant = String(crop && crop.plant || "").trim();
        const variety = String(crop && crop.variety || "").trim();
        return [plant, variety].filter(Boolean).join(" - ") || "Crop";
    } // CHANGE

    function plantingDetailLabel(sourceRow) { // CHANGE
        const plant = String(sourceRow && sourceRow.plantName || "").trim();
        const variety = String(sourceRow && sourceRow.varietyName || "").trim();
        const count = Math.max(0, Math.trunc(Number(sourceRow && sourceRow.plantCount) || 0));
        const names = [plant, variety].filter(Boolean).join(" / ");
        if (names) return `${names}${count ? ` ${count} plants` : ""}`;
        const bed = String(sourceRow && sourceRow.bedName || "").trim();
        let label = String(sourceRow && sourceRow.label || "Planting").trim();
        if (bed) label = label.replace(new RegExp(`\\s*\\(${bed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\)`, "g"), "");
        return label || "Planting";
    } // CHANGE

    function groupedPlantingSourcesByBed(sourceModel) { // CHANGE
        const groups = new Map();
        for (const sourceRow of ((sourceModel && sourceModel.plantings) || [])) {
            const bedName = String(sourceRow && sourceRow.bedName || "").trim() || "Unassigned bed";
            if (!groups.has(bedName)) groups.set(bedName, []);
            groups.get(bedName).push(sourceRow);
        }
        return Array.from(groups.entries()).map(entry => ({ bedName: entry[0], rows: entry[1] }));
    } // CHANGE

    function closeCropTimelinePopover(hostEl) {
        if (hostEl && typeof hostEl.__ypCloseTimelinePopover === "function") hostEl.__ypCloseTimelinePopover();
    } // CHANGE

    function cropTimelineSourceIsActionable(sourceRow, kind, options) { // CHANGE
        if (!options || typeof options.onActivateSource !== "function") return false;
        if (kind === "planting") return !!(sourceRow && sourceRow.cellId);
        return !!(sourceRow && sourceRow.target);
    } // CHANGE

    function cropTimelineSourceMetrics(sourceRow, kind) { // CHANGE
        return kind === "planting"
            ? sourceMetricText(sourceRow, [["Projected harvest", "harvestedKg"], ["Carried", "carriedInKg"], ["Used", "usedKg"], ["Inventory", "endingKg"], ["Expired", "expiredKg"]])
            : sourceMetricText(sourceRow, [["Target", "targetKg"], ["Fulfilled", "fulfilledKg"], ["Short", "shortKg"]]);
    } // CHANGE

    function appendCropTimelineActionRow(section, sourceRow, kind, row, hostEl, options, label) { // CHANGE
        const actionable = cropTimelineSourceIsActionable(sourceRow, kind, options);
        const item = document.createElement(actionable ? "button" : "div");
        if (actionable) item.dataset.trellisButtonException = 'chart'; // CHANGE: timeline rows retain their compact chart geometry.
        item.className = `yp-crop-timeline-details-row${actionable ? " yp-crop-timeline-details-action" : ""}`;
        item.dataset.sourceKind = kind;
        if (actionable) item.type = "button";
        const name = document.createElement("div");
        name.className = "yp-crop-timeline-details-name";
        name.textContent = label || sourceRow && sourceRow.label || "Source";
        const metrics = document.createElement("div");
        metrics.className = "yp-crop-timeline-details-metrics";
        metrics.textContent = cropTimelineSourceMetrics(sourceRow, kind) || (kind === "planting" ? "No planting metrics for this week" : "No demand metrics for this week");
        item.appendChild(name);
        item.appendChild(metrics);
        if (actionable) {
            item.addEventListener("click", event => {
                event.preventDefault();
                event.stopPropagation();
                closeCropTimelinePopover(hostEl);
                options.onActivateSource(sourceRow, kind, row);
            });
        }
        section.appendChild(item);
    } // CHANGE

    function renderCropTimelineDetailsPopover(hostEl, anchor, row, crop, options) { // CHANGE
        closeCropTimelinePopover(hostEl);
        const sourceModel = row && row.sources;
        if (!cropTimelineHasSources(sourceModel)) return;
        const popover = document.createElement("div");
        popover.className = "yp-crop-timeline-details-popover";
        popover.setAttribute("role", "dialog");
        popover.setAttribute("aria-label", `Details for week of ${row.week && row.week.iso || ""}`);

        const title = document.createElement("div");
        title.className = "yp-crop-timeline-details-title";
        title.textContent = cropTimelineCropLabel(crop);
        popover.appendChild(title);

        const week = document.createElement("div");
        week.className = "yp-crop-timeline-details-week";
        week.textContent = `Week of ${row.week && row.week.iso || "week"}`;
        popover.appendChild(week);

        const groups = groupedPlantingSourcesByBed(sourceModel);
        if (groups.length) {
            for (const group of groups) {
                const section = document.createElement("div");
                section.className = "yp-crop-timeline-details-section";
                const heading = document.createElement("div");
                heading.className = "yp-crop-timeline-details-heading";
                heading.textContent = group.bedName;
                section.appendChild(heading);
                for (const sourceRow of group.rows) {
                    appendCropTimelineActionRow(section, sourceRow, "planting", row, hostEl, options || {}, plantingDetailLabel(sourceRow)); // CHANGE
                }
                popover.appendChild(section);
            }
        }

        for (const group of (sourceModel.demandGroups || [])) { // CHANGE
            const rows = Array.isArray(group && group.rows) ? group.rows : [];
            if (!rows.length) continue;
            const section = document.createElement("div");
            section.className = "yp-crop-timeline-details-section";
            const heading = document.createElement("div");
            heading.className = "yp-crop-timeline-details-heading";
            heading.textContent = group.label || "Demand";
            section.appendChild(heading);
            for (const sourceRow of rows) appendCropTimelineActionRow(section, sourceRow, group.kind || "demand", row, hostEl, options || {}, sourceRow && sourceRow.label || "Demand");
            popover.appendChild(section);
        } // CHANGE

        anchor.appendChild(popover); // CHANGE: retain timeline delegation and theme inheritance.
        const popupController = window.TrellisPopup?.create({ element: popover, owner: hostEl, anchor, boundary: hostEl.closest('.yp-scroll-body'), placement: 'top-center', requestClose(reason) { closeCropTimelinePopover(hostEl); if (reason === 'escape') anchor.focus(); } }); // NEW
        const outside = event => {
            if (popover.contains(event.target) || anchor.contains(event.target)) return;
            closeCropTimelinePopover(hostEl);
        };
        hostEl.__ypCloseTimelinePopover = () => {
            popupController?.dispose(); document.removeEventListener("mousedown", outside, true); // CHANGE
            if (popover.parentNode) popover.parentNode.removeChild(popover);
            hostEl.__ypCloseTimelinePopover = null;
        };
        if (popupController) popupController.open(); else setTimeout(() => document.addEventListener("mousedown", outside, true), 0); // CHANGE
    } // CHANGE

    function cropTimelineTooltip(row) {
        const weekLabel = row && row.week && row.week.iso ? row.week.iso : "";
        return [
            weekLabel ? `Week of ${weekLabel}` : "Week",
            `Demand: ${row.demandKg.toFixed(2)} kg`,
            `Raw harvest: ${row.harvestKg.toFixed(2)} kg`,
            `Usable supply: ${row.usableSupplyKg.toFixed(2)} kg`,
            `Remaining inventory: ${row.inventoryKg.toFixed(2)} kg`,
            `Shortfall: ${row.shortKg.toFixed(2)} kg`,
            `Expired: ${row.expiredKg.toFixed(2)} kg`
        ].join("\n");
    }

    function cropTimelineMonthLabel(week, previousWeek) {
        const iso = String(week && week.iso || "");
        const previousIso = String(previousWeek && previousWeek.iso || "");
        const month = iso.slice(5, 7);
        if (!previousIso && month === "12") return ""; // CHANGE: suppress leading prior-year December so it does not collide with January.
        if (!month || month === previousIso.slice(5, 7)) return "";
        return ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(month) - 1] || "";
    }

    function formatCropTimelineAxisKg(value) {
        const kg = Math.max(0, Number(value) || 0);
        return `${kg >= 10 ? kg.toFixed(0) : kg.toFixed(1)} kg`;
    }

    function harvestMarkerText(item) {
        return `${item.label === "S" ? "Harvest start" : "Harvest end"}: ${item.ymd}`;
    } // CHANGE: marker popovers and accessible labels share one exact harvest-date formatter.

    function renderCropTimeline(hostEl, weekStarts, cropWeekly, crop, options) {
        if (!hostEl) return;
        const weeks = Array.isArray(weekStarts) ? weekStarts : [];
        const rows = buildCropTimelineModel(weeks, cropWeekly);
        const maxValue = Math.max(0, ...rows.flatMap(row => [row.demandKg, row.harvestKg, row.inventoryKg]));
        const markersByWeek = harvestTimelineMarkers(weeks, crop);
        hostEl.innerHTML = "";
        hostEl.className = "yp-harvest-timeline yp-crop-timeline"; // CHANGE: retain existing timeline anchor while applying coverage styling.
        hostEl.style.gridTemplateColumns = maxValue > 0
            ? `36px repeat(${Math.max(1, weeks.length)}, minmax(4px, 1fr))`
            : `repeat(${Math.max(1, weeks.length)}, minmax(4px, 1fr))`; // CHANGE: reserve a compact quantity axis only when there is data to scale.
        if (maxValue <= 0 && !markersByWeek.size) {
            hostEl.className = "yp-harvest-empty";
            hostEl.textContent = "No harvest or demand recorded for this crop/year."; // CHANGE: empty state now reflects both series.
            return false; // CHANGE
        }
        if (maxValue > 0) {
            const axis = document.createElement("div");
            axis.className = "yp-crop-timeline-y-axis";
            axis.dataset.maxKg = maxValue.toFixed(4);
            const maxLabel = document.createElement("span");
            maxLabel.className = "yp-crop-timeline-y-axis-max";
            maxLabel.textContent = formatCropTimelineAxisKg(maxValue);
            const zeroLabel = document.createElement("span");
            zeroLabel.className = "yp-crop-timeline-y-axis-zero";
            zeroLabel.textContent = "0";
            axis.appendChild(maxLabel);
            axis.appendChild(zeroLabel);
            hostEl.appendChild(axis); // CHANGE: add quantity scale for the compact weekly bars.
        }
        if (maxValue <= 0) {
            const emptyNote = document.createElement("div");
            emptyNote.className = "yp-harvest-empty yp-harvest-empty-note";
            emptyNote.textContent = "No harvest or demand recorded for this crop/year."; // CHANGE: marker-only empty state now reflects both series.
            hostEl.appendChild(emptyNote); // harvest-window marker empty state
        }
        for (let index = 0; index < rows.length; index++) {
            const row = rows[index];
            const week = document.createElement("div");
            week.className = "yp-harvest-week yp-crop-timeline-week";
            week.title = cropTimelineTooltip(row);
            week.dataset.weekIndex = String(index); // CHANGE
            const monthLabel = cropTimelineMonthLabel(row.week, index > 0 ? rows[index - 1].week : null);
            if (monthLabel) {
                week.dataset.monthStart = "true";
                week.dataset.monthLabel = monthLabel;
            }
            if (cropTimelineHasSources(row.sources)) { // CHANGE
                week.tabIndex = 0;
                week.setAttribute("role", "button");
                week.setAttribute("aria-label", `Show details for week of ${row.week && row.week.iso || "week"}`); // CHANGE
                week.title = `${cropTimelineTooltip(row)}\nClick for details`; // CHANGE
                week.dataset.hasSources = "true";
                week.dataset.clickHint = "details"; // CHANGE
                const openDetails = event => { // CHANGE
                    if (event) {
                        event.preventDefault();
                        event.stopPropagation();
                    }
                    renderCropTimelineDetailsPopover(hostEl, week, row, crop, options || {}); // CHANGE
                };
                week.addEventListener("click", openDetails); // CHANGE
                week.addEventListener("keydown", event => {
                    if (event.key === "Enter" || event.key === " ") openDetails(event); // CHANGE
                    else if (event.key === "Escape") closeCropTimelinePopover(hostEl);
                });
            }
            for (let order = 0; order < row.bars.length; order++) {
                const item = row.bars[order];
                const intensity = maxValue > 0 ? Math.min(1, item.valueKg / maxValue) : 0;
                const bar = document.createElement("div");
                bar.className = `yp-harvest-bar yp-crop-timeline-bar yp-crop-timeline-bar-${item.id}`; // CHANGE: identify demand, raw harvest, and inventory bars for styling/tests.
                bar.dataset.series = item.id;
                bar.dataset.valueKg = item.valueKg.toFixed(4);
                bar.dataset.renderOrder = String(order);
                bar.style.height = `${Math.max(3, Math.round(4 + 30 * intensity))}px`;
                bar.style.zIndex = String(order + 1);
                bar.title = `${item.label}: ${item.valueKg.toFixed(2)} kg\n${cropTimelineTooltip(row)}`;
                week.appendChild(bar);
            }
            const markers = markersByWeek.get(index) || [];
            if (markers.length) {
                const marker = document.createElement("div");
                marker.className = `yp-harvest-marker ${markers.length > 1 ? "yp-harvest-marker-combined" : (markers[0].label === "S" ? "yp-harvest-marker-start" : "yp-harvest-marker-end")}`;
                marker.setAttribute("data-label", markers.map(item => item.label).join("/"));
                const markerText = markers.map(harvestMarkerText);
                const popover = document.createElement("div");
                popover.className = "yp-harvest-marker-popover";
                popover.id = `yp-harvest-marker-popover-${index}-${markers.map(item => item.label).join("-")}`;
                popover.textContent = markerText.join("\n");
                marker.tabIndex = 0;
                marker.setAttribute("aria-label", markerText.join("; "));
                marker.setAttribute("aria-describedby", popover.id);
                marker.appendChild(popover); // CHANGE: harvest-window date popover opens on marker hover/focus.
                week.appendChild(marker); // harvest-window marker
            }
            hostEl.appendChild(week);
        }
        let restoredOpen = false; // CHANGE
        if (options && options.openWeekIndex != null) { // CHANGE
            const requested = Math.max(0, Math.trunc(Number(options.openWeekIndex) || 0));
            const targetWeek = hostEl.querySelector(`.yp-crop-timeline-week[data-week-index="${requested}"][data-has-sources="true"]`);
            if (targetWeek) { targetWeek.click(); restoredOpen = true; } // CHANGE
        }
        return restoredOpen; // CHANGE
    }

    const YEAR_PLAN_FIELD_KEYS = ['yearPlanField', 'cropId', 'packageIndex', 'csaComponentIndex', 'yearPlanDemandChannelId', 'yearPlanDemandLineId', 'yearPlanSelfLineId', 'yearPlanSelfLineIndex']; // CHANGE: existing semantic field identities also address detached recovery values.
    /** Decode detached page XML without creating graph cells or touching the displayed document. */ // CHANGE
    function recoveryPages(xml) { // CHANGE
        const parsed = new window.DOMParser().parseFromString(xml, 'text/xml'); if (parsed.getElementsByTagName('parsererror').length) throw new Error('Year plan data could not be verified.'); // CHANGE
        if (parsed.documentElement.nodeName === 'mxGraphModel') return [{ id: null, node: parsed.documentElement }]; // CHANGE
        return Array.from(parsed.getElementsByTagName('diagram')).map(page => ({ id: page.getAttribute('id'), node: Array.from(page.childNodes).find(item => item.nodeName === 'mxGraphModel') || new window.DOMParser().parseFromString(window.Graph.decompress(page.textContent), 'text/xml').documentElement })); // CHANGE
    } // CHANGE
    /** Follow native parent IDs to the selected garden, or to another garden of the same private owner. */ // CHANGE
    function recoveryOwnsSowing(node, byId, pageId, descriptor) { // CHANGE
        const seen = new Set(); // CHANGE
        for (let cursor = node; cursor && !seen.has(cursor);) { // CHANGE
            seen.add(cursor); // CHANGE
            const ownerGarden = window.TrellisSpatial.garden(cursor) && (!descriptor.ownerUserId || cursor.getAttribute('trellis_owner_user_id') === descriptor.ownerUserId); // CHANGE
            const selectedGarden = (pageId == null || pageId === descriptor.pageId) && cursor.getAttribute('id') === descriptor.targetId; // CHANGE
            if (descriptor.ownerWorkspace ? ownerGarden : selectedGarden) return true; // CHANGE
            const native = cursor.nodeName === 'mxCell' ? cursor : cursor.querySelector('mxCell'); cursor = byId.get(native?.getAttribute('parent')); // CHANGE
        } // CHANGE
        return false; // CHANGE
    } // CHANGE
    /** Reuse the planner's year filter for sowings whose actual totals influence this draft. */ // CHANGE
    function recoverySowings(pages, descriptor) { // CHANGE
        const ignored = new Set(['id', 'createdAt', 'lastEditedAt', 'createdByUserId', 'lastEditedByUserId', 'trellis_actor_name', 'trellis_actor_role', 'trellis_status']); // CHANGE
        return pages.flatMap(page => { // CHANGE
            const objects = Array.from(page.node.getElementsByTagName('*')).filter(node => node.hasAttribute('id')), byId = new Map(objects.map(node => [node.getAttribute('id'), node])); // CHANGE
            return objects.filter(node => DiagramPlanReader.shouldIncludeTilerGroupInYear(node, descriptor.year) && recoveryOwnsSowing(node, byId, page.id, descriptor)).map(node => [page.id, node.getAttribute('id'), Object.fromEntries(Array.from(node.attributes).filter(attr => !ignored.has(attr.name)).map(attr => [attr.name, attr.value]).sort(([a], [b]) => a.localeCompare(b)))]); // CHANGE
        }).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))); // CHANGE
    } // CHANGE
    /** Keep owner-backed plans out of the diagram fingerprint and compare only the affected year. */ // CHANGE
    function yearPlanRecoveryImage(xml, descriptor, workspace) { // CHANGE
        const pages = recoveryPages(xml), page = pages.find(item => item.id == null || item.id === descriptor.pageId), garden = page && Array.from(page.node.getElementsByTagName('*')).find(item => item.getAttribute('id') === descriptor.targetId); if (!garden) return null; // CHANGE
        const plans = workspace?.plans || JSON.parse(garden.getAttribute(PLAN_YEARS_ATTR) || '{}'), drafts = workspace?.drafts || JSON.parse(garden.getAttribute(PLAN_DRAFTS_ATTR) || '{}'); // CHANGE
        const references = workspace?.references || JSON.parse(garden.getAttribute('trellis_references_json') || 'null'); // CHANGE
        return { plan: plans[String(descriptor.year)] || null, draft: drafts[String(descriptor.year)]?.plan || null, references, city: garden.getAttribute('city_id'), owner: workspace?.owner || null, sowings: recoverySowings(pages, descriptor) }; // CHANGE
    } // CHANGE
    /** A synchronous checkpoint is local; a resume verifies the accepted diagram and private owner store. */ // CHANGE
    function yearPlanRecoverySource(verify, descriptor, readSource) { // CHANGE
        const workspace = graph.__trellisOwnerWorkspace, source = readSource(verify, descriptor); // CHANGE
        const convert = (base, acceptedWorkspace) => { // CHANGE
            const localWorkspace = descriptor.ownerWorkspace ? workspace?.snapshot : null; // CHANGE
            return { ...base, allowed: base.allowed !== false && (!descriptor.ownerWorkspace || localWorkspace?.canEdit === true && acceptedWorkspace?.canEdit !== false), localXml: JSON.stringify(yearPlanRecoveryImage(base.localXml, descriptor, localWorkspace)), acceptedXml: JSON.stringify(yearPlanRecoveryImage(base.acceptedXml, descriptor, acceptedWorkspace || localWorkspace)) }; // CHANGE
        }; // CHANGE
        if (!verify) return convert(source, workspace?.snapshot); // CHANGE
        return (async () => { // CHANGE
            const base = await source; if (!descriptor.ownerWorkspace || base.exists === false) return convert(base, workspace?.snapshot); // CHANGE
            try { PlanRepository.assertWritable(model.getCell(descriptor.targetId)); } catch (_) { return convert({ ...base, allowed: false }, workspace?.snapshot); } // CHANGE
            workspace?.assertCurrent?.(); if (!workspace || !window.trellisInventories?.read) throw new Error('Reopen the owner workspace and try again.'); // CHANGE
            const accepted = workspace.managed ? await window.trellisInventories.read({ garden: { ...workspace.gardenRef, pageId: descriptor.pageId, gardenId: descriptor.targetId } }) : workspace.snapshot; // CHANGE
            if (!accepted || typeof accepted.canEdit !== 'boolean' || !accepted.plans || !accepted.drafts) throw new Error('Current owner plan data could not be verified. Try again.'); // CHANGE
            workspace.assertCurrent?.(); return convert({ ...base, allowed: accepted.canEdit }, accepted); // CHANGE: private plan authority follows the owner store, independently of canvas editing policy.
        })(); // CHANGE
    } // CHANGE
    /** Select used definitions from the pinned reference manifests, ignoring unrelated crops and years. */ // CHANGE
    function yearPlanRecoveryFingerprint(source, draft) { // CHANGE
        const image = JSON.parse(source); if (!image) return null; // CHANGE
        const C = window.TrellisReferenceCore, store = image.references; // CHANGE
        if (C && store) { // CHANGE
            const plans = [draft.plan, image.plan, image.draft].filter(Boolean), crops = plans.flatMap(plan => plan.crops || []), plants = new Set(crops.map(crop => String(crop.plantId))), varieties = new Set(crops.map(crop => String(crop.varietyId || ''))), methods = new Set(crops.map(crop => String(crop.method || ''))); // CHANGE
            const resolved = C.resolveReference(store), manifests = new Set([resolved.current, ...plans.map(plan => plan.referenceManifestId), ...crops.map(crop => crop.referenceManifestId)].filter(Boolean)); // CHANGE
            const relevant = row => (row.plant_id == null || plants.has(String(row.plant_id))) && (row.variety_id == null || varieties.has(String(row.variety_id))) && (row.method_id == null || methods.has(String(row.method_id))) && (row.city_id == null || String(row.city_id) === String(image.city)); // CHANGE
            image.references = [...manifests].sort().map(manifest => { // CHANGE
                const projection = C.project(resolved, manifest), tables = Object.fromEntries(Object.entries(projection.tables).map(([name, rows]) => [name, rows.filter(relevant).map(row => C.canonical(row)).sort()]).filter(([, rows]) => rows.length)); // CHANGE
                const retirement = projection.entities.filter(entity => (projection.tables[entity.table] || []).some(row => relevant(row) && Object.entries(entity.key).every(([key, value]) => String(row[key]) === String(value)))).map(entity => C.canonical([entity.table, entity.key, entity.retired])).sort(); // CHANGE
                return C.canonical({ tables, retirement, schema: Object.fromEntries(Object.keys(tables).map(name => [name, resolved.schema[name]])) }); // CHANGE
            }).filter((value, index, values) => values.indexOf(value) === index).sort(); // CHANGE: unrelated manifest edits leave the effective dependency image unchanged.
        } // CHANGE
        return C?.canonical ? C.canonical(image) : JSON.stringify(image); // CHANGE
    } // CHANGE
    /** Re-resolve the garden and hydrate its current owner data before constructing new controls. */ // CHANGE
    async function openYearPlanRecovery(descriptor, isCurrent = () => true) { // CHANGE
        if (!isCurrent()) return false; const page = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || ''; // CHANGE
        if (page !== descriptor.pageId) throw new Error('Open the original diagram page and try again.'); // CHANGE
        const garden = model.getCell(descriptor.targetId); if (!garden) throw new Error('This object was deleted.'); // CHANGE
        return openPlanModal(garden, descriptor.year, { recoveryIsCurrent: isCurrent }); // CHANGE
    } // CHANGE
    // ------------ openPlanModal --------------
    // -------------------- Dashboard modal controller --------------------
    /** Owns dashboard DOM construction, event orchestration, persistence, and session-scoped UI state. */
    const YearPlanModalController = (() => {
        const addCropTreeExpandedByGardenYear = new Map(); // CHANGE: survives dialog closes in this window; reload/restart clears it, with unseen garden/year trees collapsed.
        const cropChangeHistoryByGarden = new WeakMap(); // CHANGE: garden object identity isolates diagrams; history expires with this window.

        /** Returns UI-only applied actions for a garden/year; never attach history to persisted plan data. */ // CHANGE
        function getCropChangeHistory(moduleCell, year) { // CHANGE
            let byYear = cropChangeHistoryByGarden.get(moduleCell); // CHANGE
            if (!byYear) { // CHANGE
                byYear = new Map(); // CHANGE
                cropChangeHistoryByGarden.set(moduleCell, byYear); // CHANGE
            } // CHANGE
            const yearKey = Number(year); // CHANGE
            if (!byYear.has(yearKey)) byYear.set(yearKey, { addedCropIds: new Set(), removedIdentityKeys: new Set() }); // CHANGE
            return byYear.get(yearKey); // CHANGE
        } // CHANGE

        function parseStoredDate(value) {
            const date = value ? new Date(value) : null;
            return date && Number.isFinite(date.getTime()) ? date : null;
        } // CHANGE

        function open(moduleCell, year, options = {}) { // CHANGE: callers may request a return to their original Allocate year.
            if (!graph.__trellisReferences) throw new Error('Reference data is still loading. Reopen this garden planner.'); // NEW
            const DbClient = createReferenceDbClient(moduleCell); // CHANGE
            const referenceScheduler = window.USL?.scheduler?.forGarden ? window.USL.scheduler.forGarden(moduleCell) : null; // CHANGE
            function loadWorkingYear(targetYear) {
                const committed = PlanRepository.loadPlanForYear(moduleCell, targetYear);
                const draft = PlanRepository.loadDraftForYear(moduleCell, targetYear);
                const workingPlan = draft ? draft.plan : (committed || PlanSchema.createEmptyPlan(targetYear));
                return {
                    plan: PlanSchema.normalizeForRuntime(workingPlan, targetYear),
                    loadedCommitted: !!committed,
                    loadedDraft: !!draft,
                    draftUpdatedAt: draft && draft.updatedAt || ""
                };
            } // CHANGE

            let currentYear = Number(year);
            const initialWorkingYear = loadWorkingYear(currentYear); // CHANGE
            let loadedExistingForCurrentYear = initialWorkingYear.loadedCommitted; // CHANGE
            let loadedDraftForCurrentYear = initialWorkingYear.loadedDraft; // CHANGE
            const plan = initialWorkingYear.plan; // CHANGE
            if (DbClient.referenceContext && !plan.referenceManifestId) plan.referenceManifestId = DbClient.referenceContext.manifestId; // NEW
            const state = YearPlanDashboard.createState(plan, YearPlanCollapsePreferences.load(moduleCell, currentYear));
            const initialReturnContext = YEAR_PLAN_RETURN_CONTEXTS.get(yearPlanReturnContextKey(moduleCell, currentYear)); // CHANGE
            if (initialReturnContext && (plan.crops || []).some(crop => String(crop && crop.id || "") === String(initialReturnContext.cropId || ""))) { // CHANGE
                state.selectedCropId = String(initialReturnContext.cropId || "");
                state.activeTab = String(initialReturnContext.activeTab || "basics");
                state.activeSectionTab = "crop-plan"; // CHANGE: returning from a planting source must reveal the restored crop timeline.
                state.pendingTimelineWeekIndex = Number(initialReturnContext.weekIndex);
            } // CHANGE
            state.lastDraftSavedAt = parseStoredDate(initialWorkingYear.draftUpdatedAt); // CHANGE
            const session = SessionController.start(moduleCell, currentYear, plan);
            session.returnToAllocate = options.returnToAllocate === true ? { moduleCellId: session.moduleCellId, year: currentYear } : null; // CHANGE: capture the original target once; changing planner years cannot redirect it.
            session.disposers.push(() => DbClient.release().catch(() => {})); // NEW: close captured SQL views on every modal close path.
            const varietyCache = new Map();
            const growthStageCache = new Map(); // CHANGE: one active-stage query per plant and refresh.
            let growthStageCacheVersion = 0; // CHANGE: a late query cannot repopulate defaults invalidated by a save or reload.
            const awaitingShelfDefault = new WeakSet();
            let harvestRequestVersion = 0; // CHANGE: stage changes invalidate asynchronous window suggestions.
            const methodCache = new Map();
            let addCropPickerNodes = []; // CHANGE
            let addCropOptionsLoadVersion = 0;
            let pendingAddCropMessage = "";
            let runtime = null;
            let dashboard = null;
            let refreshTimer = null;
            let resetting = false, saving = false;
            let pendingRefreshOptions = null;
            let lastProjectCommercialMode; // NEW
            let editorRefs = {};
            const plannerWorkspace = graph.__trellisOwnerWorkspace, plannerRoot = model.getRoot(), plannerFile = ui.getCurrentFile?.(), plannerActor = graph.__trellisUsers?.getCurrentUser?.()?.id || ''; // CHANGE
            const accessDisabledControls = new Map(); let accessWasEditable = false, accessLost = false; // CHANGE
            /** A different account/document must never receive the previous owner's mounted private draft. */ // CHANGE
            function plannerIdentityIsCurrent() { // CHANGE
                return model.getRoot() === plannerRoot && ui.getCurrentFile?.() === plannerFile && (graph.__trellisUsers?.getCurrentUser?.()?.id || '') === plannerActor; // CHANGE
            } // CHANGE
            function plannerContextIsCurrent() { // CHANGE
                return plannerIdentityIsCurrent() && graph.__trellisOwnerWorkspace === plannerWorkspace && model.getCell(moduleCell.id) === moduleCell; // CHANGE
            } // CHANGE
            function plannerCanEdit() { // CHANGE
                if (accessLost || session.holdLost || !plannerContextIsCurrent()) return false; // CHANGE
                try { PlanRepository.assertWritable(moduleCell); return true; } catch (_) { return false; } // CHANGE
            } // CHANGE
            session.holdLost = false; // NEW
            const plannerPage = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || ''; // NEW
            let plannerRawInput = false; // CHANGE: invalid or incomplete field input can exist outside the normalized plan.
            const capturePlannerFields = () => [...card.querySelectorAll('[data-year-plan-field]')].map(field => ({ dataset: Object.fromEntries(YEAR_PLAN_FIELD_KEYS.filter(key => field.dataset[key] !== undefined).map(key => [key, field.dataset[key]])), value: field.value, checked: field.checked })); // CHANGE
            const plannerHold = window.Trellis?.sharing?.registerEditor?.({ // NEW
                 // NEW
                kind: 'year-planner', title: 'Year plan', isDirty: () => !!state.baselineSnapshot && (YearPlanDashboard.isDirty(state, plan) || plannerRawInput), targets: [JSON.stringify([plannerPage, cellStableId(moduleCell)])], // CHANGE
                recovery: { // CHANGE
                    key: descriptor => JSON.stringify(['year-planner', descriptor.pageId, descriptor.targetId, descriptor.year]), descriptor: () => ({ kind: 'year-planner', pageId: plannerPage, targetId: cellStableId(moduleCell), year: currentYear, ownerWorkspace: !!plannerWorkspace, ownerUserId: graph.__trellisUsers?.usesProjectOwnership?.() ? '' : plannerActor }), // CHANGE
                    label: descriptor => 'Year plan · ' + (model.getCell(descriptor.targetId)?.getAttribute('label') || descriptor.targetId) + ' · ' + descriptor.year, source: yearPlanRecoverySource, fingerprint: yearPlanRecoveryFingerprint, open: openYearPlanRecovery, checkpoint() { plannerRawInput = false; }, // CHANGE
                    capture: () => ({ plan: PlanSchema.clonePlain(plan), fields: capturePlannerFields(), selectedCropId: state.selectedCropId, activeTab: state.activeTab, activeSectionTab: state.activeSectionTab }), // CHANGE
                    async restore(draft) { // CHANGE
                        const restored = PlanSchema.normalizeForRuntime(PlanSchema.clonePlain(draft.plan), currentYear); Object.keys(plan).forEach(key => delete plan[key]); Object.assign(plan, restored); // CHANGE
                        state.selectedCropId = draft.selectedCropId; state.activeTab = draft.activeTab; state.activeSectionTab = draft.activeSectionTab; renderAll(); // CHANGE
                        for (const saved of draft.fields || []) { const field = [...card.querySelectorAll('[data-year-plan-field]')].find(control => Object.entries(saved.dataset).every(([key, value]) => control.dataset[key] === value)); if (field) { field.value = saved.value; if (saved.checked !== undefined) field.checked = saved.checked; } } // CHANGE
                        plannerRawInput = true; renderFooter(); // CHANGE: preserve the fresh saved baseline and leave review/Save to the user.
                    } // CHANGE
                }, // CHANGE
                element: () => card, freeze() { session.holdLost = true; if (refreshTimer) clearTimeout(refreshTimer); pendingRefreshOptions = null; addCropOptionsLoadVersion++; nutritionLoadVersion++; session.expiredHarvestRequestVersion = harvestRequestVersion++; }, // CHANGE: expire outstanding suggestions before another editing generation can resume.
                capture: () => ({ pageId: plannerPage, objectId: cellStableId(moduleCell), year: currentYear, plan: PlanSchema.serializeForPersistence(plan), fields: [...card.querySelectorAll('[data-year-plan-field]')].map(field => ({ field: field.dataset.yearPlanField, value: field.value, checked: field.checked })) }), // CHANGE
                save: navigation => withPlannerHold(() => commitCurrent(navigation?.explicit === true && navigation.closeAfter === true, navigation?.explicit === true ? navigation.requireCommit === true : navigation?.closeAfter === false, navigation?.quickstartCapture)), // CHANGE: explicit saves retain their original guidance context across hold acquisition.
                restore: draft => { // CHANGE
                    if (!draft) return; const restored = PlanSchema.normalizeForRuntime(JSON.parse(JSON.stringify(draft.plan)), currentYear); Object.keys(plan).forEach(key => delete plan[key]); Object.assign(plan, restored);
                    YearPlanDashboard.markBaseline(state, plan, null); refreshDerived(); renderSelectedEditor(); renderFooter(); // CHANGE: restored values define the discard baseline; submitted exists only during a save.
                }, // CHANGE // NEW
                discard() { session.holdLost = true; if (refreshTimer) clearTimeout(refreshTimer); if (SessionController.isActive(session)) SessionController.close(); } // NEW
            }); // NEW
            session.disposers.push(() => plannerHold?.dispose(!session.holdLost)); // NEW
            /** Only shared editors need an asynchronous claim; standalone planner behavior stays synchronous. */ // NEW
            function withPlannerHold(operation) { // NEW
                if (!plannerCanEdit() || !SessionController.isActive(session)) { syncPlannerAccess(); return false; } // CHANGE
                if (!plannerHold || !window.Trellis?.sharing?.getInfo?.()?.managed) { const result = operation(); return result?.then ? result.catch(error => { if (SessionController.isActive(session)) { state.extraDiagnostics = [error.message]; renderFooter(); } return false; }) : result; } // CHANGE: asynchronous persistence failures retain the mounted draft. // NEW
                return plannerHold.acquire().then(() => { if (plannerCanEdit() && SessionController.isActive(session)) return operation(); return false; }).catch(error => { if (SessionController.isActive(session)) { state.extraDiagnostics = [error.message]; renderFooter(); } return false; }); // NEW
            } // NEW
            let demandRefs = {};
            let csaRefs = {};
            let chartHitModel = null;
            let nutritionLoadKey = "";
            let nutritionLoadVersion = 0;
            const visibleChartSeriesIds = new Set(PLAN_CHART_SERIES.map(series => series.id));

            function pruneCollapseState() {
                const channelIds = new Set((plan.demandChannels || []).map(channel => String(channel && channel.id || "")).filter(Boolean));
                const lineIds = new Set((plan.demands || []).map(line => String(line && line.id || "")).filter(Boolean));
                const selfLineIds = new Set(((plan.selfSufficiency && plan.selfSufficiency.lines) || []).map(line => String(line && line.id || "")).filter(Boolean));
                for (const channelId of Array.from(state.collapsedDemandChannelIds || [])) {
                    if (!channelIds.has(String(channelId))) state.collapsedDemandChannelIds.delete(channelId);
                }
                for (const lineId of Array.from(state.collapsedDemandLineIds || [])) {
                    if (!lineIds.has(String(lineId))) state.collapsedDemandLineIds.delete(lineId);
                }
                for (const lineId of Array.from(state.collapsedSelfSufficiencyLineIds || [])) {
                    if (!selfLineIds.has(String(lineId))) state.collapsedSelfSufficiencyLineIds.delete(lineId);
                }
            }

            function saveCollapsePreferences() {
                pruneCollapseState();
                YearPlanCollapsePreferences.save(moduleCell, currentYear, state);
            }

            const wrap = document.createElement("div");
            wrap.style.cssText = "position:fixed;inset:0;z-index:" + TRELLIS_DIALOG_Z + ";background:rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;";
            const card = document.createElement("div");
            card.dataset.trellisCollaborativeEditor = 'year-planner'; // CHANGE
            card.addEventListener('input', event => { if (!session.holdLost && event.target.matches('[data-year-plan-field]')) { plannerRawInput = true; plannerHold?.touch(); } }); // CHANGE
            card.className = "yp-modal-card trellis-surfaces"; // CHANGE: this light dialog owns its surface palette.
            card.dataset.quickstartSurface = 'plan'; card.dataset.quickstartGarden = String(moduleCell.id); card.dataset.quickstartYear = String(currentYear); // NEW
            card.dataset.quickstartSession = Env.uid('quickstart-plan'); // NEW: distinguish replacement planners for the same garden/year.
            /** View-only Quickstart access: reveal existing controls without changing the selected crop or any plan values. */ // NEW
            card.__trellisQuickstartView = { // NEW
                isStepApplicable: group => group !== 'crop-packages' || !!plan.crops?.find(crop => String(crop.id) === card.dataset.quickstartCrop)?.packages?.length,
                /** Reuse native diagnostics for the focused record; unrelated rows cannot block its field credit. */ // NEW
                validateGroup(group, context) { // NEW
                    if (group === 'demand-values' || group === 'demand-setup') { // NEW
                        const sales = context.demandRoute === 'sales', focused = document.activeElement; // NEW
                        const lineId = focused?.dataset.yearPlanDemandLineId || focused?.dataset.yearPlanSelfLineId; // NEW
                        const errors = sales ? PlanSchema.validateDemand(plan) : PlanSchema.validateSelfSufficiency(plan); // NEW
                        return !errors.some(issue => { // NEW
                            const diagnosticLine = issue.target?.lineId || issue.target?.selfLineId; // NEW
                            return !lineId || !diagnosticLine || String(diagnosticLine) === String(lineId); // NEW
                        }); // NEW
                    } // NEW
                    const cropId = String(card.dataset.quickstartCrop || ''); // NEW
                    const fields = { growing: ['varietyId','method','kgPerPlant','methodId'], harvest: ['harvestWindowSource','harvestStart','harvestEnd'], 'crop-packages': ['unit','baseQty','baseType','price'] }[group] || []; // NEW
                    return !PlanSchema.validate(plan).some(issue => String(issue.cropId || issue.target?.cropId || '') === cropId && fields.includes(issue.field || issue.target?.field)); // NEW
                }, // NEW
                getDemandLines: route => route === 'sales' ? plan.demands || [] : plan.selfSufficiency?.lines || [], // NEW
                showFields(group, route, lineId) { // NEW
                    if (!SessionController.isActive(session)) return; // NEW
                    if (['year-crops', 'growing', 'harvest', 'crop-packages'].includes(group)) { // NEW
                        activateSectionTab('crop-plan'); // CHANGE: guidance reveals the panel before looking up its fields.
                        state.cropPlanExpanded = true; // NEW
                        if (group !== 'year-crops') { state.activeTab = group === 'crop-packages' ? 'packages' : 'basics'; renderSelectedEditor(); } // NEW
                        renderCropPlan(true); // NEW
                    } else if (['demand-setup', 'demand-values'].includes(group)) { // NEW
                        if (route === 'sales') { // NEW
                            activateSectionTab('sales-planning'); // CHANGE
                            state.demandExpanded = true; // NEW
                            const line = (plan.demands || []).find(item => String(item.id) === String(lineId)); // NEW
                            const channelId = line?.channelId || plan.demandChannels?.[0]?.id; // NEW
                            state.collapsedDemandChannelIds.delete(String(channelId || '')); state.collapsedDemandLineIds.delete(String(lineId || '')); renderDemandStrip(true); // NEW
                        } else { activateSectionTab('self-sufficiency'); state.selfSufficiencyExpanded = true; state.collapsedSelfSufficiencyLineIds.delete(String(lineId || '')); renderSelfSufficiencyStrip(true); } // CHANGE
                    } else if (group === 'review') { activateSectionTab('plan-check'); renderPlanCheck(); } // CHANGE
                    saveCollapsePreferences(); // NEW
                } // NEW
            }; // NEW
            card.style.cssText = "position:relative;width:1180px;max-width:97vw;height:92vh;background:var(--trellis-surface-base,#fff);border:1px solid var(--trellis-control-border,#777);border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.25);display:flex;flex-direction:column;overflow:hidden;font:12px Arial,sans-serif;"; // CHANGE: card-local overlay positioning needs a containing block.
            const style = document.createElement("style");
            style.textContent = `
                .yp-modal-card{--yp-primary:var(--trellis-blue,${YP_COLORS.primary});--yp-primary-bg:var(--trellis-blue-soft,${YP_COLORS.primaryBg});--yp-primary-soft:var(--trellis-blue-soft,${YP_COLORS.primarySoft});--yp-primary-dark:var(--trellis-blue,${YP_COLORS.primaryDark});--yp-success:var(--trellis-green,${YP_COLORS.success});--yp-success-bg:var(--trellis-green-soft,${YP_COLORS.successBg});--yp-danger:var(--trellis-red,${YP_COLORS.danger});--yp-danger-bg:var(--trellis-red-soft,${YP_COLORS.dangerBg});--yp-warning:var(--trellis-warning,${YP_COLORS.warning});--yp-warning-bg:var(--trellis-warning-soft,${YP_COLORS.warningBg});--yp-neutral-900:var(--trellis-surface-ink,${YP_COLORS.neutral900});--yp-neutral-700:var(--trellis-surface-muted,${YP_COLORS.neutral700});--yp-neutral-500:var(--trellis-surface-muted,${YP_COLORS.neutral500});--yp-neutral-300:var(--trellis-surface-border,${YP_COLORS.neutral300});--yp-neutral-100:var(--trellis-surface-inset,${YP_COLORS.neutral100})}
                .yp-dashboard-grid{display:grid;grid-template-columns:minmax(340px,32%) minmax(0,1fr);gap:12px;align-items:start}
                .yp-scroll-body > * + *{margin-top:10px}
                .yp-section-tabs{position:sticky;top:-12px;z-index:3} /* CHANGE: shared dialog tabs wrap; only section navigation stays above the workspace. */
                .yp-section-panel[hidden]{display:none} /* CHANGE: hidden mounted panels cannot receive keyboard focus. */
                .yp-section-panel > * + *{margin-top:10px} /* CHANGE */
                .yp-section-panel :where(input,select,textarea,button,[tabindex],.yp-strip-box,[data-plan-check-row-kind],[data-plan-check-crop-id]){scroll-margin-top:var(--yp-section-tabs-height,62px);scroll-margin-bottom:12px} /* CHANGE: revealed targets stay below every wrapped row of sticky tabs. */
                .yp-strip-header.yp-strip-static{cursor:default} /* CHANGE */
                .yp-strip-box{box-sizing:border-box;border:1px solid var(--yp-neutral-300);border-radius:8px;background:var(--trellis-surface-base,#fff);overflow:hidden}
                .yp-strip-header{box-sizing:border-box;display:flex;align-items:center;gap:10px;width:100%;padding:9px 12px 9px 10px;border:0;background:var(--yp-neutral-100);cursor:pointer;text-align:left;font:12px Arial,sans-serif}
                .yp-strip-title{flex:0 0 auto;font-weight:700;font-size:13px}
                .yp-strip-controls{flex:0 0 auto;display:flex;align-items:center;gap:8px} /* CHANGE */
                .yp-strip-summary{flex:1 1 auto;min-width:0;color:var(--yp-neutral-700);overflow-wrap:anywhere}
                .yp-strip-toggle{flex:0 0 auto;margin-left:auto;padding-left:4px;color:var(--trellis-surface-ink,#333);white-space:nowrap;text-align:right}
                .yp-strip-details{box-sizing:border-box;padding:10px;border-top:1px solid var(--yp-neutral-300)}
                .yp-field-grid{display:grid;grid-template-columns:repeat(2,minmax(220px,1fr));gap:10px}
                .yp-derived-totals{display:grid;grid-template-columns:repeat(3,minmax(110px,1fr));gap:8px;margin-top:12px}
                .yp-derived-tile{border:1px solid var(--yp-neutral-300);border-radius:7px;background:var(--yp-neutral-100);padding:8px;min-width:0}
                .yp-derived-label{font-size:11px;color:var(--yp-neutral-700);font-weight:700;overflow-wrap:anywhere}
                .yp-derived-value{font-size:17px;font-weight:700;color:var(--yp-neutral-900);margin-top:3px}
                .yp-harvest-timeline-section{margin-top:14px;border-top:1px solid var(--yp-neutral-300);padding-top:10px}
                .yp-harvest-timeline-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:7px}
                .yp-harvest-timeline-title{font-weight:700}
                .yp-crop-timeline-legend{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap;color:var(--yp-neutral-700);font-size:10px}
                .yp-crop-timeline-legend-item{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
                .yp-crop-timeline-legend-swatch{box-sizing:border-box;display:inline-block;width:14px;height:9px;border-radius:2px}
                .yp-crop-timeline-legend-swatch-demand{border:1px solid #c59b18;background:#ffd95a}
                .yp-crop-timeline-legend-swatch-harvest{border:2px solid #0c3f1a;background:var(--trellis-surface-base,#fff)}
                .yp-crop-timeline-legend-swatch-inventory{border:1px solid #4f8b57;background:#62a96b}
                .yp-harvest-timeline{display:grid;grid-template-columns:repeat(52,minmax(4px,1fr));gap:2px;align-items:end;min-height:70px;padding-top:16px;padding-bottom:16px}
                .yp-harvest-week{position:relative;display:flex;align-items:flex-end;min-width:4px;min-height:38px}
                .yp-harvest-bar{height:24px;width:100%;min-width:4px;border:1px solid rgba(0,0,0,.16);border-radius:2px 2px 0 0;background:rgba(48,105,64,.14)}
                .yp-crop-timeline-y-axis{position:relative;box-sizing:border-box;min-height:38px;border-right:1px solid var(--yp-neutral-300);border-bottom:1px solid var(--yp-neutral-300);color:var(--yp-neutral-700);font-size:9px;line-height:1}
                .yp-crop-timeline-y-axis-max{position:absolute;right:5px;top:0;white-space:nowrap}
                .yp-crop-timeline-y-axis-zero{position:absolute;right:5px;bottom:-3px;white-space:nowrap}
                .yp-crop-timeline-week{display:block;border-bottom:1px solid var(--yp-neutral-300)}
                .yp-crop-timeline-week[data-has-sources="true"]{cursor:pointer}
                .yp-crop-timeline-week[data-has-sources="true"]:hover{background:rgba(16,124,65,.08);box-shadow:inset 0 0 0 1px var(--yp-primary)}
                .yp-crop-timeline-week[data-has-sources="true"]:focus-visible{outline:2px solid var(--yp-primary);outline-offset:2px;background:rgba(16,124,65,.08)}
                .yp-crop-timeline-week[data-month-start="true"]{border-left:1px solid var(--yp-neutral-300)}
                .yp-crop-timeline-week[data-month-start="true"]::after{content:attr(data-month-label);position:absolute;left:1px;bottom:-14px;color:var(--yp-neutral-700);font-size:9px;line-height:1;white-space:nowrap}
                .yp-crop-timeline-bar{position:absolute;left:50%;bottom:0;box-sizing:border-box;width:100%;transform:translateX(-50%);min-width:3px;border-radius:2px 2px 0 0}
                .yp-crop-timeline-bar-demand{border:1px solid #c59b18;background:#ffd95a}
                .yp-crop-timeline-bar-harvest{border:2px solid #0c3f1a;background:transparent;box-shadow:inset 0 0 0 1px rgba(12,63,26,.36),0 0 0 1px rgba(255,255,255,.78)}
                .yp-crop-timeline-bar-inventory{border:1px solid #4f8b57;background:#62a96b}
                .yp-crop-timeline-details-popover{position:absolute;z-index:6;left:50%;top:-8px;transform:translate(-50%,-100%);box-sizing:border-box;width:320px;max-width:min(84vw,360px);max-height:280px;overflow:auto;padding:9px;border:1px solid var(--yp-neutral-700);border-radius:7px;background:var(--trellis-surface-base,#fff);color:var(--yp-neutral-900);box-shadow:0 8px 22px rgba(0,0,0,.22);font:12px Arial,sans-serif;text-align:left}
                .yp-crop-timeline-details-popover::after{content:"";position:absolute;left:50%;bottom:-5px;transform:translateX(-50%) rotate(45deg);width:8px;height:8px;border-right:1px solid var(--yp-neutral-700);border-bottom:1px solid var(--yp-neutral-700);background:var(--trellis-surface-base,#fff)}
                .yp-crop-timeline-details-title{font-weight:700;font-size:13px;margin-bottom:2px}
                .yp-crop-timeline-details-week{color:var(--yp-neutral-700);font-size:11px;margin-bottom:8px}
                .yp-crop-timeline-details-section + .yp-crop-timeline-details-section{margin-top:8px;padding-top:7px;border-top:1px solid var(--yp-neutral-300)}
                .yp-crop-timeline-details-heading{font-size:11px;font-weight:700;color:var(--yp-neutral-700);margin-bottom:4px}
                .yp-crop-timeline-details-row{display:block;width:100%;box-sizing:border-box;margin:2px 0;padding:5px 6px;border:0;border-radius:5px;background:var(--trellis-surface-base,#fff);text-align:left;color:var(--yp-neutral-900);font:12px Arial,sans-serif}
                .yp-crop-timeline-details-action{cursor:pointer}
                .yp-crop-timeline-details-action:hover,.yp-crop-timeline-details-action:focus{background:var(--yp-primary-bg);outline:1px solid var(--yp-primary)}
                .yp-crop-timeline-details-name{font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
                .yp-crop-timeline-details-metrics{margin-top:2px;color:var(--yp-neutral-700);font-size:10px;line-height:1.35;white-space:normal}
                .yp-harvest-marker{position:absolute;left:50%;top:-13px;bottom:0;width:0;border-left:2px solid #7a3f12;transform:translateX(-1px);pointer-events:auto;outline:none}
                .yp-harvest-marker::before{content:attr(data-label);position:absolute;top:-1px;left:50%;transform:translateX(-50%);min-width:12px;height:12px;line-height:12px;border-radius:6px;background:#7a3f12;color:#fff;font-size:9px;font-weight:700;text-align:center}
                .yp-harvest-marker:focus-visible::before{box-shadow:0 0 0 2px #fff,0 0 0 4px var(--yp-primary)}
                .yp-harvest-marker-popover{display:none;position:absolute;left:50%;top:-8px;transform:translate(-50%,-100%);z-index:3;min-width:132px;box-sizing:border-box;padding:5px 7px;border:1px solid var(--yp-neutral-700);border-radius:5px;background:var(--trellis-surface-base,#fff);color:var(--yp-neutral-900);box-shadow:0 5px 14px rgba(0,0,0,.18);font-size:10px;font-weight:700;line-height:1.35;white-space:pre;pointer-events:none;text-align:left}
                .yp-harvest-marker-popover::after{content:"";position:absolute;left:50%;bottom:-5px;transform:translateX(-50%) rotate(45deg);width:8px;height:8px;border-right:1px solid var(--yp-neutral-700);border-bottom:1px solid var(--yp-neutral-700);background:var(--trellis-surface-base,#fff)}
                .yp-harvest-marker:hover .yp-harvest-marker-popover,.yp-harvest-marker:focus .yp-harvest-marker-popover{display:block}
                .yp-harvest-marker-start{border-left-color:#1f5f99}
                .yp-harvest-marker-start::before{background:#1f5f99}
                .yp-harvest-marker-end{border-left-color:#9a3d2f}
                .yp-harvest-marker-end::before{background:#9a3d2f}
                .yp-harvest-marker-combined{border-left-color:#5c4a8a}
                .yp-harvest-marker-combined::before{background:#5c4a8a;min-width:22px}
                .yp-harvest-empty{color:var(--yp-neutral-700);font-size:11px}
                .yp-harvest-empty-note{grid-column:1/-1;margin-bottom:2px}
                .yp-yield-hint{display:flex;gap:6px;align-items:center;flex-wrap:wrap;color:var(--trellis-surface-muted,#666);font-size:11px;margin-top:4px}
                .yp-package-row{display:grid;grid-template-columns:repeat(4,minmax(88px,1fr)) auto;gap:8px;align-items:end;padding:8px;border:1px solid var(--trellis-surface-border,#e1e1e1);border-radius:7px;background:var(--trellis-surface-base,#fcfcfc)}
                .yp-package-field{display:flex;flex-direction:column;gap:4px;min-width:0}
                .yp-package-title{font-weight:700;color:var(--trellis-surface-muted,#555)}
                .yp-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
                .yp-disabled-area{opacity:.62;background:var(--trellis-surface-inset,#f6f6f6)} /* CHANGE */
                .yp-enabled-toggle{display:inline-flex;align-items:center;gap:5px;font-weight:700;color:var(--yp-neutral-900);cursor:pointer;white-space:nowrap} /* CHANGE */
                .yp-crop-select-shell{position:relative;display:inline-block;vertical-align:middle;min-width:0} /* CHANGE */
                .yp-crop-select-shell select{position:relative;z-index:1;width:100%;color:transparent;background:transparent} /* CHANGE */
                .yp-crop-select-shell select option,.yp-crop-select-shell select optgroup{color:var(--yp-neutral-900)} /* CHANGE */
                .yp-crop-select-display{position:absolute;z-index:0;left:7px;right:24px;top:50%;transform:translateY(-50%);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--yp-neutral-900);pointer-events:none} /* CHANGE */
                .yp-crop-select-shell select:disabled + .yp-crop-select-display{color:var(--yp-neutral-500)} /* CHANGE */
                .yp-line{display:grid;grid-template-columns:minmax(70px,1fr) 120px 150px 150px auto;gap:8px;align-items:center}
                .yp-demand-channel{border:1px solid var(--trellis-surface-border,#d5d5d5);border-radius:7px;background:var(--trellis-surface-base,#fff);overflow:hidden}
                .yp-demand-channel-header{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:8px;background:var(--trellis-surface-base,#f8f8f8)}
                .yp-demand-channel-summary{flex:1 1 360px;color:var(--yp-neutral-700);overflow-wrap:anywhere}
                .yp-demand-channel-details{padding:9px;border-top:1px solid var(--yp-neutral-300)}
                .yp-demand-line-shell{border:1px solid var(--trellis-surface-border,#e1e1e1);border-radius:6px;background:var(--trellis-surface-base,#fcfcfc);overflow:hidden}
                .yp-demand-line-header{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:7px 8px;background:var(--trellis-surface-base,#fff)}
                .yp-demand-line-summary{flex:1 1 320px;min-width:0;color:var(--yp-neutral-700);overflow-wrap:anywhere}
                .yp-demand-line-toggle{min-width:30px;padding-left:0!important;padding-right:0!important;text-align:center} /* CHANGE */
                .yp-demand-line{display:grid;grid-template-columns:repeat(5,minmax(120px,1fr));gap:8px;padding:9px;border:1px solid var(--trellis-surface-border,#e1e1e1);border-radius:6px;background:var(--trellis-surface-base,#fcfcfc)}
                .yp-demand-line-details{border:0;border-top:1px solid var(--yp-neutral-300);border-radius:0}
                .yp-picker-layer{position:absolute;inset:0;z-index:5;display:flex;align-items:center;justify-content:center;background:color-mix(in srgb,var(--trellis-surface-base,#fff) 62%,transparent);padding:16px} /* CHANGE */
                .yp-picker-dialog{box-sizing:border-box;width:min(720px,94vw);max-height:76vh;display:flex;flex-direction:column;border:1px solid var(--yp-neutral-500);border-radius:8px;background:var(--trellis-surface-base,#fff);box-shadow:0 10px 28px rgba(0,0,0,.22);overflow:hidden} /* CHANGE */
                .yp-picker-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border-bottom:1px solid var(--yp-neutral-300);background:var(--yp-neutral-100)} /* CHANGE */
                .yp-picker-title{font-weight:700;font-size:13px;color:var(--yp-neutral-900)} /* CHANGE */
                .yp-picker-body{padding:10px 12px;overflow:auto;min-height:220px} /* CHANGE */
                .yp-picker-search{width:100%;box-sizing:border-box;margin-bottom:9px;padding:6px 8px;border:1px solid var(--trellis-control-border,#bbb);border-radius:6px;font:12px Arial,sans-serif} /* CHANGE */
                .yp-picker-tree{display:flex;flex-direction:column;gap:2px} /* CHANGE */
                .yp-picker-row{display:grid;grid-template-columns:20px 20px minmax(0,1fr) auto;gap:5px;align-items:center;min-height:25px;border-radius:5px;padding:2px 5px;color:var(--yp-neutral-900)} /* CHANGE */
                .yp-picker-row[data-disabled="true"]{color:var(--yp-neutral-500)} /* CHANGE */
                .yp-picker-row:hover{background:var(--yp-neutral-100)} /* CHANGE */
                .yp-picker-toggle{width:20px;height:20px;border:0;background:transparent;cursor:pointer;color:inherit;font:12px Arial,sans-serif} /* CHANGE */
                .yp-picker-spacer{width:20px;height:20px} /* CHANGE */
                .yp-picker-label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap} /* CHANGE */
                .yp-picker-meta{color:var(--yp-neutral-700);font-size:11px;white-space:nowrap} /* CHANGE */
                .yp-picker-empty{padding:14px;text-align:center;color:var(--yp-neutral-700)} /* CHANGE */
                .yp-picker-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px 12px;border-top:1px solid var(--yp-neutral-300);background:var(--trellis-surface-base,#fff)} /* CHANGE */
                .yp-picker-warning{color:var(--yp-warning);font-weight:700} /* CHANGE */
                .yp-package-transfer-dialog{width:min(920px,96vw)} /* CHANGE */
                .yp-package-transfer-summary{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px;color:var(--yp-neutral-700);font-size:11px;font-weight:700} /* CHANGE */
                .yp-package-transfer-panes{display:grid;grid-template-columns:1fr 1fr;gap:10px;align-items:start} /* CHANGE */
                .yp-package-transfer-pane{min-width:0;border:1px solid var(--yp-neutral-300);border-radius:7px;background:var(--trellis-surface-base,#fff);overflow:hidden} /* CHANGE */
                .yp-package-transfer-pane-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 8px;border-bottom:1px solid var(--yp-neutral-300);background:var(--yp-neutral-100);font-weight:700} /* CHANGE */
                .yp-picker-dialog[data-year-plan-crop-transfer] .yp-package-transfer-pane-head{flex-wrap:wrap} /* CHANGE: longer crop/variety totals can wrap without crowding bulk actions. */
                .yp-package-transfer-list{display:flex;flex-direction:column;gap:4px;max-height:42vh;overflow:auto;padding:7px} /* CHANGE */
                .yp-package-transfer-crop{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:4px 0 1px;color:var(--yp-neutral-700);font-size:11px;font-weight:700} /* CHANGE */
                .yp-package-transfer-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:7px;align-items:center;min-height:30px;padding:4px 6px;border-radius:5px;background:var(--trellis-surface-base,#fff)} /* CHANGE */
                .yp-package-transfer-row:hover{background:var(--yp-neutral-100)} /* CHANGE */
                .yp-package-transfer-row[data-pending="true"]{background:var(--yp-warning-bg)} /* CHANGE */
                .yp-package-transfer-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap} /* CHANGE */
                .yp-package-transfer-meta{color:var(--yp-neutral-700);font-size:10px;white-space:nowrap} /* CHANGE */
                .yp-package-transfer-empty{padding:12px;text-align:center;color:var(--yp-neutral-700)} /* CHANGE */
                .yp-header-main{padding:10px 12px 8px;border-bottom:1px solid var(--yp-neutral-300);display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;background:var(--trellis-surface-base,#fff)}
                .yp-secondary-toolbar{padding:7px 12px;border-bottom:1px solid var(--yp-neutral-300);display:flex;gap:8px;align-items:center;flex-wrap:wrap;background:var(--yp-neutral-100)}
                .yp-header-status{color:var(--yp-neutral-700);font-weight:700}
                .yp-plan-hero{padding:8px;border:1px solid var(--yp-neutral-300);border-radius:8px;background:linear-gradient(180deg,#fff,var(--yp-neutral-100))}
                .yp-plan-hero-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px}
                .yp-plan-hero-title{font-size:16px;font-weight:700;color:var(--yp-neutral-900)}
                .yp-plan-hero-sub{margin-top:2px;font-size:12px;line-height:1.4;color:var(--trellis-surface-muted,var(--yp-neutral-700));overflow-wrap:anywhere}
                .yp-kpi-grid{display:grid;grid-template-columns:repeat(4,minmax(120px,1fr));gap:6px}
                .yp-kpi-tile{border:1px solid var(--yp-neutral-300);border-radius:6px;background:var(--trellis-surface-base,#fff);padding:6px 7px;min-width:0}
                .yp-kpi-tile[data-tone="primary"]{border-color:var(--yp-primary-soft);background:var(--yp-primary-bg)}
                .yp-kpi-tile[data-tone="success"]{border-color:var(--yp-success);background:var(--yp-success-bg)}
                .yp-kpi-tile[data-tone="danger"]{border-color:var(--yp-danger);background:var(--yp-danger-bg)}
                .yp-kpi-tile[data-tone="warning"]{border-color:var(--yp-warning);background:var(--yp-warning-bg)}
                .yp-kpi-label{color:var(--yp-neutral-700);font-size:10px;font-weight:700;text-transform:uppercase}
                .yp-kpi-value{margin-top:3px;font-size:13px;font-weight:700;color:var(--yp-neutral-900);white-space:normal}
                .yp-chip-row{display:flex;flex-wrap:wrap;gap:4px 5px;align-items:center}
                .yp-chip{display:inline-flex;align-items:center;gap:4px;padding:3px 6px;border:1px solid var(--yp-neutral-300);border-radius:999px;background:var(--trellis-surface-base,#fff);color:var(--yp-neutral-900);font:11px Arial,sans-serif;white-space:nowrap}
                .yp-chip strong{font-weight:700}
                .yp-check-overview{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;flex:1 0 100%;margin-bottom:2px}
                .yp-check-overview .yp-chip{display:flex;flex-direction:column;align-items:flex-start;gap:3px;border-radius:5px;padding:6px 9px;font-size:15px;font-weight:700;white-space:normal;overflow-wrap:anywhere}
                .yp-check-overview .yp-chip strong{font-size:11px;color:var(--yp-neutral-700);font-weight:600}
                .yp-check-overview button.yp-chip:hover{text-decoration:underline}
                .yp-plan-check-grid > div{min-width:0}
                .yp-chip[data-tone="primary"]{border-color:var(--yp-primary-soft);background:var(--yp-primary-bg);color:var(--yp-primary-dark)}
                .yp-chip[data-tone="success"]{border-color:var(--yp-success);background:var(--yp-success-bg);color:var(--yp-success)}
                .yp-chip[data-tone="danger"]{border-color:var(--yp-danger);background:var(--yp-danger-bg);color:var(--yp-danger)}
                .yp-chip[data-tone="warning"]{border-color:var(--yp-warning);background:var(--yp-warning-bg);color:var(--yp-warning)}
                .yp-chip[data-clickable="true"]{cursor:pointer}
                .yp-diagnostics-wrap{display:inline-flex;align-items:center;gap:4px;position:relative}
                .yp-diagnostics-trigger{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border:1px solid var(--yp-danger);border-radius:50%;background:var(--trellis-surface-base,#fff);color:var(--yp-danger);font:700 12px Arial,sans-serif;cursor:pointer}
                .yp-diagnostics-trigger[data-tone="warning"]{border-color:var(--yp-warning);color:var(--yp-warning)} /* CHANGE */
                .yp-diagnostics-layer{position:absolute;inset:0;z-index:4;pointer-events:none}
                .yp-diagnostics-popover{position:absolute;z-index:2;min-width:230px;max-width:320px;padding:7px;border:1px solid var(--yp-danger);border-radius:7px;background:var(--trellis-surface-base,#fff);box-shadow:0 6px 18px rgba(0,0,0,.18);color:var(--yp-neutral-900);pointer-events:auto}
                .yp-diagnostics-popover[data-tone="warning"]{border-color:var(--yp-warning);max-width:360px;max-height:220px;overflow:auto} /* CHANGE */
                .yp-diagnostics-popover[data-tone="danger"]{border-color:var(--yp-danger);max-width:360px;max-height:240px;overflow:auto} /* CHANGE */
                .yp-diagnostics-popover[hidden]{display:none}
                .yp-diagnostics-title{font-weight:700;margin-bottom:5px;color:var(--yp-danger)}
                .yp-diagnostics-popover[data-tone="warning"] .yp-diagnostics-title{color:var(--yp-warning)} /* CHANGE */
                .yp-diagnostics-popover[data-tone="danger"] .yp-diagnostics-title{color:var(--yp-danger)} /* CHANGE */
                .yp-diagnostics-group-title{margin:6px 0 3px;padding-top:5px;border-top:1px solid var(--yp-neutral-300);font-size:11px;font-weight:700;color:var(--yp-neutral-700)} /* CHANGE */
                .yp-diagnostics-title + .yp-diagnostics-group-title{margin-top:0;padding-top:0;border-top:0} /* CHANGE */
                .yp-diagnostics-section + .yp-diagnostics-section{margin-top:5px;padding-top:5px;border-top:1px solid var(--yp-neutral-300)} /* NEW */
                .yp-diagnostics-section-toggle{box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;padding:4px 5px;border:0;border-radius:5px;background:var(--yp-neutral-100);color:var(--yp-neutral-900);font:700 11px Arial,sans-serif;text-align:left;cursor:pointer} /* NEW */
                .yp-diagnostics-section-toggle:hover,.yp-diagnostics-section-toggle:focus{outline:1px solid var(--yp-neutral-500)} /* NEW */
                .yp-diagnostics-section-count{margin-left:auto;color:var(--yp-neutral-700);font-weight:700} /* NEW */
                .yp-diagnostics-section-cue{flex:0 0 auto;color:var(--yp-neutral-700)} /* NEW */
                .yp-diagnostics-section-body{padding-top:3px} /* NEW */
                .yp-diagnostics-section-body[hidden]{display:none} /* NEW */
                .yp-diagnostics-item{display:block;width:100%;padding:5px 6px;border:0;border-radius:5px;background:var(--trellis-surface-base,#fff);text-align:left;color:var(--yp-neutral-900);font:12px Arial,sans-serif;cursor:pointer}
                .yp-diagnostics-item:hover,.yp-diagnostics-item:focus{background:var(--yp-danger-bg);outline:1px solid var(--yp-danger)}
                .yp-diagnostics-popover[data-tone="warning"] .yp-diagnostics-item:hover,.yp-diagnostics-popover[data-tone="warning"] .yp-diagnostics-item:focus{background:var(--yp-warning-bg);outline:1px solid var(--yp-warning)} /* CHANGE */
                .yp-diagnostics-message{display:block;width:100%;box-sizing:border-box;padding:6px 7px;border-radius:5px;background:var(--trellis-surface-base,#fff);text-align:left;color:var(--yp-neutral-900);font:12px Arial,sans-serif;line-height:1.35;white-space:normal;overflow-wrap:anywhere} /* CHANGE */
                .yp-diagnostics-message + .yp-diagnostics-message{margin-top:3px;border-top:1px solid var(--yp-neutral-300)} /* CHANGE */
                .yp-diagnostics-item-source{display:block;margin-top:2px;color:var(--yp-neutral-700);font-size:10px;font-weight:700} /* CHANGE */
                .yp-field-highlight{outline:2px solid var(--yp-danger)!important;outline-offset:2px}
                .yp-target-highlight{outline:2px solid var(--yp-warning)!important;outline-offset:2px;background:var(--yp-warning-bg)!important} /* CHANGE */
                .yp-attention-strip{display:none;margin-top:6px;padding:6px;border:1px solid var(--yp-warning);border-radius:6px;background:var(--yp-warning-bg)}
                .yp-attention-title{font-weight:700;margin-bottom:4px;color:var(--yp-neutral-900)}
                .yp-crop-search{width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid var(--trellis-control-border,#bbb);border-radius:6px;font:12px Arial,sans-serif} /* CHANGE */
                .yp-crop-search-wrap{padding:8px 10px;border-bottom:1px solid var(--trellis-surface-border,#eee);background:var(--trellis-surface-base,#fff)} /* CHANGE */
                .yp-crop-card{box-sizing:border-box;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:center;min-height:34px;border:0;border-bottom:1px solid var(--trellis-surface-border,#eee);background:var(--trellis-surface-base,#fff);padding:6px 10px;text-align:left;cursor:pointer;width:100%;overflow-wrap:anywhere} /* CHANGE */
                .yp-crop-card[data-selected="true"]{background:var(--yp-primary-bg);box-shadow:inset 3px 0 0 var(--yp-primary)}
                .yp-crop-card-name{min-width:0;font-weight:700;font-size:13px;color:var(--yp-neutral-900);overflow:hidden;text-overflow:ellipsis;white-space:nowrap} /* CHANGE */
                .yp-crop-card .yp-diagnostics-wrap{min-width:0;justify-content:flex-end;flex-wrap:nowrap} /* CHANGE */
                .yp-crop-status-dot{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;flex:0 0 24px;width:24px;height:24px;padding:0;border:0;border-radius:50%;background:transparent;cursor:pointer} /* CHANGE */
                .yp-crop-status-dot::before{content:"";box-sizing:border-box;width:10px;height:10px;border:1px solid var(--yp-neutral-500);border-radius:50%;background:transparent} /* CHANGE */
                .yp-crop-status-dot[data-status="error"]::before{border-color:var(--yp-danger);background:var(--yp-danger)} /* CHANGE */
                .yp-crop-status-dot[data-status="warning"]::before{border-color:var(--yp-warning);background:var(--yp-warning)} /* CHANGE */
                .yp-crop-status-dot[data-status="ok"]::before{border-color:${YP_COLORS.successSoft};background:${YP_COLORS.successSoft}} /* CHANGE */
                .yp-crop-status-dot[data-status="surplus"]::before{border-color:var(--yp-success);background:var(--yp-success)} /* CHANGE */
                .yp-crop-status-dot:hover{background:var(--yp-neutral-100)} /* CHANGE */
                .yp-crop-status-dot:focus-visible{outline:2px solid var(--yp-primary);outline-offset:1px} /* CHANGE */
                .yp-crop-status-popover{max-height:240px;overflow:auto} /* CHANGE */
                .yp-crop-status-popover[data-tone="neutral"]{border-color:var(--yp-neutral-500)} /* CHANGE */
                .yp-crop-status-popover[data-tone="success"]{border-color:var(--yp-success)} /* CHANGE */
                .yp-crop-status-popover[data-tone="neutral"] .yp-diagnostics-title{color:var(--yp-neutral-900)} /* CHANGE */
                .yp-crop-status-popover[data-tone="success"] .yp-diagnostics-title{color:var(--yp-success)} /* CHANGE */
                .yp-crop-status-summary{margin:5px 0 8px;color:var(--yp-neutral-700);font-size:12px;line-height:1.5;white-space:pre-line} /* CHANGE */
                .yp-crop-card-metrics{margin-top:7px;color:var(--yp-neutral-700);font-size:11px;line-height:1.5}
                .yp-chart-legend{display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center;margin:0 0 6px}
                .yp-chart-legend-item{display:inline-flex;align-items:center;gap:6px;padding:4px 7px;border:1px solid var(--trellis-control-border,#aaa);border-radius:999px;background:var(--trellis-surface-base,#fff);color:var(--yp-neutral-900);cursor:pointer;font:12px Arial,sans-serif}
                .yp-chart-legend-item[aria-pressed="false"]{opacity:.48;background:var(--trellis-surface-inset,#f2f2f2);text-decoration:line-through}
                .yp-chart-legend-swatch{position:relative;display:inline-block;flex:0 0 22px;width:22px;height:10px}
                .yp-chart-legend-swatch[data-kind="line"]::before,.yp-chart-legend-swatch[data-kind="dashed-line"]::before{content:"";position:absolute;left:0;right:0;top:4px;border-top:2px solid var(--yp-series-color)}
                .yp-chart-legend-swatch[data-kind="dashed-line"]::before{border-top-style:dashed}
                .yp-chart-legend-swatch[data-kind="bar"]{height:10px;border:1px solid var(--yp-series-color);background:var(--yp-series-fill)}
                .yp-chart-legend-swatch[data-kind="area"]{height:10px;border:1px solid var(--yp-series-color);background:var(--yp-series-fill)}
                .yp-chart-legend-swatch[data-kind="point"]::before{content:"";position:absolute;left:7px;top:1px;width:8px;height:8px;border-radius:50%;background:var(--yp-series-color)}
                @media(max-width:850px){
                    .yp-dashboard-grid{grid-template-columns:1fr}
                    .yp-kpi-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
                    .yp-field-grid,.yp-derived-totals,.yp-package-row{grid-template-columns:1fr}
                    .yp-line{display:flex;flex-wrap:wrap}
                    .yp-demand-line{grid-template-columns:1fr}
                    .yp-plan-check-grid{grid-template-columns:minmax(0,1fr)!important}
                }
                @media(max-width:600px){.yp-check-overview{grid-template-columns:repeat(2,minmax(0,1fr))}}`; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            card.appendChild(style);

            const header = document.createElement("div");
            header.className = "yp-header-main";
            const titleEl = document.createElement("div");
            titleEl.style.cssText = "font-weight:700;font-size:15px;white-space:nowrap;";
            const headerStatus = document.createElement("div");
            headerStatus.className = "yp-header-status";
            const accessNotice = document.createElement('div'); accessNotice.setAttribute('role', 'status'); accessNotice.dataset.yearPlanAccess = ''; accessNotice.style.cssText = 'padding:6px 12px;font-size:12px;'; accessNotice.hidden = true; // CHANGE
            const headerActions = document.createElement("div");
            headerActions.className = "yp-row";
            const secondaryToolbar = document.createElement("div");
            secondaryToolbar.className = "yp-secondary-toolbar";
            const headerControls = document.createElement("div");
            headerControls.className = "yp-row";
            const summaryBox = document.createElement("div");
            summaryBox.className = "yp-plan-hero";
            summaryBox.dataset.trellisSurface = "section"; // NEW: shared surface hierarchy.
            const heroMain = document.createElement("div");
            const attentionBox = document.createElement("div");
            attentionBox.className = "yp-attention-strip";
            summaryBox.appendChild(heroMain);
            summaryBox.appendChild(attentionBox);
            const body = document.createElement("div");
            body.className = "yp-scroll-body";
            body.dataset.trellisSurface = "canvas"; // NEW
            body.style.cssText = "padding:12px;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;flex:1 1 0;min-height:0;display:block;";
            body.tabIndex = 0;
            const addRow = document.createElement("div");
            addRow.className = "yp-row";
            addRow.style.marginBottom = "12px";
            const dashboardGrid = document.createElement("div");
            dashboardGrid.className = "yp-dashboard-grid";
            const sidebar = document.createElement("div");
            sidebar.style.cssText = "overflow:hidden;"; // CHANGE: shared roles own surface colors and borders.
            sidebar.dataset.trellisSurface = "inset"; // NEW
            const sidebarHead = document.createElement("div");
            sidebarHead.style.cssText = "padding:10px;font-weight:700;border-bottom:1px solid var(--trellis-surface-border,#eee);"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            sidebarHead.textContent = "Crops";
            sidebarHead.dataset.trellisSurface = "header"; // NEW
            const cropSearchWrap = document.createElement("div"); // CHANGE
            cropSearchWrap.className = "yp-crop-search-wrap"; // CHANGE
            const cropSearchInput = document.createElement("input"); // CHANGE
            cropSearchInput.type = "search"; // CHANGE
            cropSearchInput.className = "yp-crop-search"; // CHANGE
            cropSearchInput.placeholder = "Search crops"; // CHANGE
            cropSearchInput.setAttribute("aria-label", "Search crops"); // CHANGE
            cropSearchWrap.appendChild(cropSearchInput); // CHANGE
            const cropList = document.createElement("div");
            cropList.style.cssText = "display:flex;flex-direction:column;max-height:56vh;overflow:auto;";
            sidebar.appendChild(sidebarHead);
            sidebar.appendChild(cropSearchWrap); // CHANGE
            sidebar.appendChild(cropList);
            const mainColumn = document.createElement("div");
            mainColumn.style.cssText = "display:flex;flex-direction:column;gap:12px;min-width:0;";
            const editorBox = document.createElement("div");
            editorBox.style.cssText = "min-height:280px;"; // CHANGE: shared roles own surface colors and borders.
            editorBox.dataset.trellisSurface = "inset"; // NEW
            const csaBox = document.createElement("div");
            const demandBox = document.createElement("div");
            const commercialBox = document.createElement('section'), commercialHeader = document.createElement('div'), commercialLabel = document.createElement('strong'), commercialNote = document.createElement('p'), commercialError = document.createElement('p'); // NEW
            let changingCommercialMode = false; // NEW
            const commercialToggle = window.TrellisProjectLicense?.createModeToggle?.(changeProjectCommercialMode, 'Commercial features'); // NEW
            commercialBox.dataset.yearPlanCommercial = 'true'; commercialHeader.className = 'yp-row'; commercialLabel.textContent = 'Commercial features'; commercialHeader.append(commercialLabel); // NEW
            if (commercialToggle) commercialHeader.append(commercialToggle.element); else commercialBox.hidden = true; // NEW
            commercialNote.style.cssText = 'margin:6px 0 0;color:var(--trellis-surface-muted,#666);font-size:12px;'; commercialError.style.cssText = 'margin:6px 0 0;color:var(--trellis-red,#b91c1c);font-size:12px;'; commercialError.setAttribute('role', 'alert'); commercialError.hidden = true; // NEW
            commercialBox.append(commercialHeader, commercialNote, commercialError); // NEW
            const selfSufficiencyBox = document.createElement("div");
            const cropPlanBox = document.createElement("div");
            const planCheckBox = document.createElement("div");
            csaBox.dataset.yearPlanStrip = "csa";
            demandBox.dataset.yearPlanStrip = "demand";
            selfSufficiencyBox.dataset.yearPlanStrip = "self-sufficiency"; // NEW
            cropPlanBox.dataset.yearPlanStrip = "crop-plan";
            planCheckBox.dataset.yearPlanStrip = "plan-check";
            mainColumn.appendChild(editorBox);
            dashboardGrid.appendChild(sidebar);
            dashboardGrid.appendChild(mainColumn);
            body.appendChild(summaryBox);
            const sectionTabBar = document.createElement("div"); // CHANGE
            sectionTabBar.className = "yp-section-tabs trellis-dialog-tabs"; // CHANGE: opt in only dialog navigation.
            sectionTabBar.setAttribute("role", "tablist"); // CHANGE
            sectionTabBar.setAttribute("aria-label", "Year plan sections"); // CHANGE
            body.appendChild(sectionTabBar); // CHANGE
            const sectionTabs = new Map(); // CHANGE
            const sectionScrollPositions = new Map(); // CHANGE: scroll positions live only for this open planner, keyed by year and tab.
            let visibleSectionKey = ""; // CHANGE
            const sectionPrefix = Env.uid("yp-section"); // CHANGE
            for (const section of YEAR_PLAN_SECTION_TABS) { // CHANGE
                const tab = document.createElement("button"), panel = document.createElement("section");
                tab.dataset.trellisButtonException = 'tab'; // CHANGE: preserve the documented tab control geometry. // CHANGE
                tab.type = "button"; tab.textContent = section.label; tab.dataset.yearPlanTab = section.id; tab.className = "trellis-dialog-tab"; // CHANGE
                tab.id = `${sectionPrefix}-tab-${section.id}`; panel.id = `${sectionPrefix}-panel-${section.id}`; // CHANGE
                tab.setAttribute("role", "tab"); tab.setAttribute("aria-controls", panel.id); // CHANGE
                panel.className = "yp-section-panel"; panel.dataset.yearPlanPanel = section.id; panel.hidden = true; // CHANGE
                panel.setAttribute("role", "tabpanel"); panel.setAttribute("aria-labelledby", tab.id); panel.tabIndex = 0; // CHANGE
                const boxes = section.id === "sales-planning" ? [commercialBox, demandBox, csaBox] : [{ "crop-plan": cropPlanBox, "self-sufficiency": selfSufficiencyBox, "plan-check": planCheckBox }[section.id]]; // CHANGE
                boxes.forEach(box => panel.appendChild(box)); // CHANGE
                sectionTabs.set(section.id, { tab, panel }); sectionTabBar.appendChild(tab); body.appendChild(panel); // CHANGE
                tab.addEventListener("click", () => activateSectionTab(section.id)); // CHANGE
            } // CHANGE
            sectionTabBar.addEventListener("keydown", event => { // CHANGE
                const index = YEAR_PLAN_SECTION_TABS.findIndex(section => sectionTabs.get(section.id).tab === event.target); // CHANGE
                if (index < 0 || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return; // CHANGE
                event.preventDefault(); // CHANGE
                const count = YEAR_PLAN_SECTION_TABS.length; // CHANGE
                const next = event.key === "Home" ? 0 : event.key === "End" ? count - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + count) % count; // CHANGE
                activateSectionTab(YEAR_PLAN_SECTION_TABS[next].id, { focus: true }); // CHANGE
            }); // CHANGE

            const planCheckGrid = document.createElement("div");
            planCheckGrid.className = "yp-plan-check-grid";
            planCheckGrid.style.cssText = "display:grid;grid-template-columns:minmax(0,1fr) minmax(340px,1fr);gap:12px;";
            const chartBox = document.createElement("div");
            chartBox.style.position = "relative";
            const chartControls = document.createElement("div");
            chartControls.className = "yp-row";
            chartControls.style.gridColumn = "1 / -1";
            const planCheckScopeSel = document.createElement("select");
            planCheckScopeSel.setAttribute("aria-label", "Demand scope");
            const cropFilterSel = document.createElement("select");
            cropFilterSel.setAttribute("aria-label", "Crop filter");
            cropFilterSel.style.maxWidth = "100%";
            const cropFilterBadgeHost = document.createElement("span"); // CHANGE: selected planned crops can surface package setup warnings beside the selector.
            const planCheckSummary = document.createElement("div");
            planCheckSummary.className = "yp-plan-check-summary";
            planCheckSummary.style.cssText = "display:flex;flex-wrap:wrap;gap:5px 10px;padding:7px 8px;border:1px solid var(--trellis-surface-border,#e0e0e0);border-radius:6px;background:var(--trellis-surface-inset,#fafafa);"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            const chartLegend = document.createElement("div");
            chartLegend.className = "yp-chart-legend";
            chartLegend.setAttribute("role", "group");
            chartLegend.setAttribute("aria-label", "Chart series visibility");
            const chartLegendHelp = document.createElement("div");
            chartLegendHelp.className = "yp-chart-legend-help";
            chartLegendHelp.style.cssText = "margin:-1px 0 6px;color:var(--trellis-surface-muted,#666);font-size:11px;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            chartLegendHelp.textContent = "Toggle chart series. Plan Check calculations and totals are unchanged.";
            const canvas = document.createElement("canvas");
            canvas.width = 900;
            canvas.height = 240;
            canvas.style.cssText = "box-sizing:border-box;width:100%;height:240px;border:1px solid var(--trellis-surface-border,#eee);"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            const chartHiddenMessage = document.createElement("div");
            chartHiddenMessage.className = "yp-plan-chart-hidden-message";
            chartHiddenMessage.style.cssText = "display:none;position:absolute;left:50%;top:62%;transform:translate(-50%,-50%);pointer-events:none;padding:6px 9px;border:1px solid var(--trellis-control-border,#bbb);border-radius:5px;background:color-mix(in srgb,var(--trellis-surface-base,#fff) 94%,transparent);color:var(--trellis-surface-muted,#555);font-weight:700;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            chartHiddenMessage.textContent = "All chart series hidden";
            const chartTooltip = document.createElement("div");
            chartTooltip.className = "yp-plan-chart-tooltip";
            chartTooltip.style.cssText = "display:none;position:absolute;z-index:2;pointer-events:none;min-width:170px;padding:7px 8px;border:1px solid var(--trellis-control-border,#777);border-radius:5px;background:color-mix(in srgb,var(--trellis-surface-base,#fff) 97%,transparent);box-shadow:0 3px 12px rgba(0,0,0,.18);line-height:1.45;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            const totalsBox = document.createElement("div");
            totalsBox.style.overflowX = "auto";
            planCheckBox.setAttribute('data-trellis-quickstart', 'plan-review'); // CHANGE: review guidance targets the actual Plan Check section.
            selfSufficiencyBox.setAttribute('data-trellis-quickstart', 'plan-demand-self'); demandBox.setAttribute('data-trellis-quickstart', 'plan-demand-sales'); // NEW
            const diagnosticsBox = document.createElement("div");
            diagnosticsBox.style.marginTop = "10px";
            const diagnosticsLayer = document.createElement("div"); // CHANGE
            diagnosticsLayer.className = "yp-diagnostics-layer"; // CHANGE
            chartControls.appendChild(document.createTextNode("Scope"));
            chartControls.appendChild(planCheckScopeSel);
            chartControls.appendChild(document.createTextNode("Crop filter"));
            chartControls.appendChild(cropFilterSel);
            chartControls.appendChild(cropFilterBadgeHost); // CHANGE
            planCheckGrid.appendChild(chartControls);
            planCheckGrid.appendChild(planCheckSummary);
            planCheckSummary.style.gridColumn = "1 / -1";
            chartBox.appendChild(chartLegend);
            chartBox.appendChild(chartLegendHelp);
            chartBox.appendChild(canvas);
            chartBox.appendChild(chartHiddenMessage);
            chartBox.appendChild(chartTooltip);
            planCheckGrid.appendChild(chartBox);
            planCheckGrid.appendChild(totalsBox);

            const footer = document.createElement("div");
            footer.style.cssText = "padding:9px 12px;border-top:1px solid var(--trellis-surface-border,#ccc);background:var(--trellis-surface-base,#fff);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            const footerStatus = document.createElement("div");
            footerStatus.style.color = "var(--trellis-surface-muted,#555)"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            const footerActions = document.createElement("div");
            footerActions.className = "yp-row";
            const closePrompt = document.createElement("div");
            closePrompt.className = "yp-row";
            closePrompt.style.display = "none";
            closePrompt.appendChild(document.createTextNode("Unsaved changes."));
            footer.appendChild(footerStatus);
            footer.appendChild(footerActions);
            footer.appendChild(closePrompt);

            card.appendChild(header);
            card.appendChild(secondaryToolbar);
            card.appendChild(body);
            card.appendChild(footer);
            card.appendChild(diagnosticsLayer); // CHANGE: popovers render above scrollable content without inheriting clipped overflow.
            wrap.appendChild(card);
            document.body.appendChild(wrap);
            /** Keep native field reveals below the complete sticky bar as rows, fonts, or viewport size change. */ // NEW
            function measureSectionTabs() { // NEW
                const height = sectionTabBar.getBoundingClientRect().height; // NEW
                if (height > 0) body.style.setProperty("--yp-section-tabs-height", `${Math.ceil(height) + 12}px`); // NEW
            } // NEW
            measureSectionTabs(); // NEW
            if (window.ResizeObserver) { // NEW
                const tabResizeObserver = new window.ResizeObserver(measureSectionTabs); tabResizeObserver.observe(sectionTabBar); // NEW
                session.disposers.push(() => tabResizeObserver.disconnect()); // NEW: closing or replacing a planner releases its observer.
            } else SessionController.addWindowListener(session, "resize", measureSectionTabs); // NEW
            card.dataset.trellisCollaborativeEditor = 'year-planner'; plannerHold?.checkpoint?.(); // CHANGE: capture the mounted editor's in-memory discard baseline without persisting a garden draft.
            session.ui.modalEl = wrap;
            SessionController.addWindowListener(session, "keydown", event => { if (event.key === "Escape") closeDiagnosticsPopovers(null); });
            SessionController.addWindowListener(session, "click", event => { if (!event.target || !event.target.closest || !event.target.closest(".yp-diagnostics-wrap")) closeDiagnosticsPopovers(null); });
            SessionController.addWindowListener(session, "resize", () => closeDiagnosticsPopovers(null)); // CHANGE: avoid stale absolute popover placement after viewport changes.
            const closeDiagnosticsOnScroll = () => closeDiagnosticsPopovers(null); // CHANGE
            body.addEventListener("scroll", closeDiagnosticsOnScroll); // CHANGE: close instead of letting detached popovers drift while content scrolls.
            session.disposers.push(() => body.removeEventListener("scroll", closeDiagnosticsOnScroll)); // CHANGE

            /** Switch mounted workspaces without touching the plan, retaining scroll per year and moving focus out of hidden panels. */ // CHANGE
            function activateSectionTab(tabId, options = {}) { // CHANGE
                if (!SessionController.isActive(session)) return false; // CHANGE
                const learning = tabId === 'plan-check' && options.persist !== false ? Env.graph.__trellisQuickstart?.captureTask?.('inspect:review') : null; // NEW
                const selected = sectionTabs.get(tabId); // CHANGE
                if (!selected) return false; // CHANGE
                const key = `${currentYear}:${tabId}`, changed = visibleSectionKey !== key; // CHANGE
                const moveFocus = options.focus || Array.from(sectionTabs.values()).some(entry => entry !== selected && entry.panel.contains(document.activeElement)); // CHANGE
                const previousScroll = body.scrollTop; // CHANGE
                if (changed && visibleSectionKey) sectionScrollPositions.set(visibleSectionKey, previousScroll); // CHANGE
                closeDiagnosticsPopovers(null); // CHANGE
                card.querySelectorAll('.yp-crop-timeline').forEach(host => closeCropTimelinePopover(host)); // CHANGE
                chartTooltip.style.display = "none"; // CHANGE
                sectionTabs.forEach((entry, id) => { // CHANGE
                    const active = id === tabId; // CHANGE
                    entry.panel.hidden = !active; entry.tab.setAttribute("aria-selected", String(active)); entry.tab.tabIndex = active ? 0 : -1; // CHANGE
                }); // CHANGE
                state.activeSectionTab = tabId; visibleSectionKey = key; // CHANGE
                card.dataset.quickstartTab = tabId; Env.graph.__trellisQuickstart?.completeTask?.(learning); // NEW // CHANGE
                if (changed && runtime && tabId === "plan-check") { // CHANGE: redraw the visible canvas without replacing mounted controls or navigation targets.
                    const chartModel = PlanMath.buildPlanChartModel(runtime.weekly, String(plan.cropFilterId || ""), { scope: state.planCheckScope }); // CHANGE
                    chartHitModel = drawPlanChart(canvas, chartModel, visibleChartSeriesIds); // CHANGE
                } // CHANGE
                if (changed) body.scrollTop = sectionScrollPositions.get(key) ?? Math.min(previousScroll, summaryBox.offsetHeight + 22); // CHANGE
                if (moveFocus) selected.tab.focus({ preventScroll: true }); // CHANGE
                measureSectionTabs(); // CHANGE: active text weight may change the number of wrapped rows before revealing a field.
                if (options.persist !== false) saveCollapsePreferences(); // CHANGE
                return true; // CHANGE
            } // CHANGE

            function getWheelDeltaY(event) {
                if (!event) return 0;
                if (event.deltaMode === 1) return event.deltaY * 16;
                if (event.deltaMode === 2) return event.deltaY * Math.max(1, body.clientHeight);
                return event.deltaY;
            }

            function canScrollElement(element, deltaY) {
                if (!element || element.scrollHeight <= element.clientHeight + 1) return false;
                if (deltaY < 0) return element.scrollTop > 0;
                if (deltaY > 0) return element.scrollTop + element.clientHeight < element.scrollHeight - 1;
                return false;
            }

            function findScrollableElement(target, boundary) {
                let element = target && target.nodeType === 1 ? target : target && target.parentElement;
                while (element && element !== boundary) {
                    const computed = window.getComputedStyle(element);
                    if (/(auto|scroll)/.test(computed.overflowY) && element.scrollHeight > element.clientHeight + 1) return element;
                    element = element.parentElement;
                }
                return null;
            }

            function routeModalWheel(event) {
                const deltaY = getWheelDeltaY(event);
                const scrollHost = findScrollableElement(event.target, card) || body;
                if (canScrollElement(scrollHost, deltaY)) {
                    event.preventDefault();
                    event.stopPropagation();
                    scrollHost.scrollTop += deltaY;
                    return;
                }
                event.stopPropagation();
            }

            wrap.addEventListener("wheel", routeModalWheel, { passive: false, capture: true });
            wrap.addEventListener("mousewheel", routeModalWheel, { passive: false, capture: true });

            function mkBtn(label, variant, tooltip) { // CHANGE: descriptions are explicitly supplied by action owners.
                const button = document.createElement("button");
                button.type = "button";
                button.textContent = label;
                if (tooltip) button.title = tooltip; // CHANGE
                const semanticVariant = variant === "primary" ? "add" : (variant === "secondary" ? "open" : (variant || "neutral"));
                if (window.Trellis && window.Trellis.ui && typeof window.Trellis.ui.applyButtonStyle === "function") {
                    window.Trellis.ui.applyButtonStyle(button, semanticVariant);
                } else {
                    const styles = {
                        add: "border:1px solid var(--yp-success);background:var(--trellis-surface-base,#fff);color:var(--yp-success);",
                        open: "border:1px solid var(--yp-primary);background:var(--trellis-surface-base,#fff);color:var(--yp-primary);",
                        close: "border:1px solid var(--yp-danger);background:var(--trellis-surface-base,#fff);color:var(--yp-danger);", // NEW
                        neutral: "border:1px solid var(--yp-neutral-500);background:var(--trellis-surface-base,#fff);color:var(--yp-neutral-900);",
                        danger: "border:1px solid var(--yp-danger);background:var(--yp-danger);color:#fff;" // CHANGE
                    }; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                    button.style.cssText = `${styles[semanticVariant] || styles.neutral}border-radius:6px;cursor:pointer;padding:6px 10px;font:12px Arial,sans-serif;`;
                    button.setAttribute("data-trellis-button-variant", semanticVariant);
                }
                return button;
            }

            function setButtonSvgIcon(button, svgMarkup, fallbackText) { // CHANGE
                if (!button) return; // CHANGE
                button.textContent = ""; // CHANGE
                if (svgMarkup) button.innerHTML = svgMarkup; // CHANGE
                else button.textContent = String(fallbackText || ""); // CHANGE
            } // CHANGE

            function yearPlanPencilIconSvg() { // CHANGE
                return '<svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" focusable="false" style="display:block"><path d="M11.9 1.7a1.5 1.5 0 0 1 2.1 2.1l-8.4 8.4-3 .8.8-3 8.5-8.3z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M10.8 2.8l2.4 2.4" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>'; // CHANGE
            } // CHANGE

            function numericEntry(input) {
                return input.value === "" ? "" : Number(input.value);
            }

            function mkInput(type, value, width) {
                const input = document.createElement("input");
                input.type = type;
                if (value !== null && value !== undefined) input.value = String(value);
                input.style.cssText = "padding:5px 6px;border:1px solid var(--trellis-control-border,#bbb);border-radius:6px;box-sizing:border-box;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                if (width) input.style.width = `${width}px`;
                return input;
            }

            function configurePreferredNumberStep(input, preferredStep) { // CHANGE
                if (!input) return input; // CHANGE
                const step = Number(preferredStep); // CHANGE
                input.step = "any"; // CHANGE
                input.dataset.preferredStep = Number.isFinite(step) ? String(step) : ""; // CHANGE
                input.addEventListener("keydown", event => { // CHANGE
                    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return; // CHANGE
                    if (!Number.isFinite(step) || step <= 0) return; // CHANGE
                    event.preventDefault(); // CHANGE
                    const current = Number(input.value); // CHANGE
                    const min = input.min === "" ? NaN : Number(input.min); // CHANGE
                    const base = Number.isFinite(current) ? current : (Number.isFinite(min) ? min : 0); // CHANGE
                    const direction = event.key === "ArrowUp" ? 1 : -1; // CHANGE
                    const next = Math.round((base + direction * step) * 1000000000) / 1000000000; // CHANGE
                    input.value = String(Number.isFinite(min) ? Math.max(min, next) : next); // CHANGE
                    const EventCtor = input.ownerDocument?.defaultView?.Event || Event; // CHANGE
                    input.dispatchEvent(new EventCtor("input", { bubbles: true })); // CHANGE
                }); // CHANGE
                return input; // CHANGE
            } // CHANGE

            function mkSelect(options, value, width) {
                const select = document.createElement("select");
                select.style.cssText = "padding:5px 6px;border:1px solid var(--trellis-control-border,#bbb);border-radius:6px;box-sizing:border-box;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                if (width) select.style.width = `${width}px`;
                for (const option of (options || [])) {
                    const element = document.createElement("option");
                    element.value = String(option.value);
                    element.textContent = String(option.label);
                    select.appendChild(element);
                }
                select.value = String(value ?? "");
                return select;
            }

            function pickerExpandedSet(key) {
                const storageKey = String(key || "");
                if (storageKey === "add-crop") { // CHANGE
                    const sessionKey = YearPlanCollapsePreferences.storageKey(moduleCell, currentYear); // CHANGE
                    return new Set(addCropTreeExpandedByGardenYear.get(sessionKey) || []); // CHANGE: copy session state so rendering/search cannot mutate remembered expansion.
                } // CHANGE
                state.pickerTreeExpanded = state.pickerTreeExpanded && typeof state.pickerTreeExpanded === "object" ? state.pickerTreeExpanded : {};
                if (!Array.isArray(state.pickerTreeExpanded[storageKey])) state.pickerTreeExpanded[storageKey] = [];
                return new Set(state.pickerTreeExpanded[storageKey].map(String).filter(Boolean));
            } // CHANGE

            function savePickerExpandedSet(key, expanded) {
                const storageKey = String(key || "");
                if (storageKey === "add-crop") { // CHANGE
                    const sessionKey = YearPlanCollapsePreferences.storageKey(moduleCell, currentYear); // CHANGE
                    addCropTreeExpandedByGardenYear.set(sessionKey, Array.from(expanded || []).map(String).filter(Boolean)); // CHANGE
                    return; // CHANGE: crop-tree navigation never writes persistent planner preferences.
                } // CHANGE
                state.pickerTreeExpanded = state.pickerTreeExpanded && typeof state.pickerTreeExpanded === "object" ? state.pickerTreeExpanded : {};
                state.pickerTreeExpanded[storageKey] = Array.from(expanded || []).map(String).filter(Boolean);
                saveCollapsePreferences();
            } // CHANGE

            function pickerNodeText(node) {
                const parts = [node && node.label, node && node.meta];
                for (const child of ((node && node.children) || [])) parts.push(pickerNodeText(child));
                return parts.join(" ").toLocaleLowerCase();
            } // CHANGE

            function pickerSelectableLeaves(node) {
                const leaves = [];
                const visit = item => {
                    if (!item) return;
                    if (item.selectable && !item.disabled) leaves.push(item);
                    for (const child of (item.children || [])) visit(child);
                };
                visit(node);
                return leaves;
            } // CHANGE

            function pickerFlattenLeaves(nodes) {
                const leaves = [];
                for (const node of (nodes || [])) leaves.push(...pickerSelectableLeaves(node));
                return leaves;
            } // CHANGE

            function openTreePicker(config) {
                const settings = config || {};
                const key = String(settings.key || Env.uid("picker"));
                const roots = Array.isArray(settings.nodes) ? settings.nodes : [];
                const leafOrder = pickerFlattenLeaves(roots).map(node => String(node.id));
                const leafById = new Map();
                const expanded = pickerExpandedSet(key);
                const selected = new Set();
                let query = "";
                let discardWarned = false;
                let closed = false;

                const layer = document.createElement("div");
                layer.className = "yp-picker-layer";
                layer.dataset.yearPlanPicker = key;
                const dialog = document.createElement("div");
                dialog.className = "yp-picker-dialog";
                dialog.setAttribute("role", "dialog");
                dialog.setAttribute("aria-modal", "true");
                const head = document.createElement("div");
                head.className = "yp-picker-head";
                head.dataset.trellisSurface = "header"; // NEW: shared picker heading.
                const title = document.createElement("div");
                title.className = "yp-picker-title";
                title.textContent = settings.title || "Select items";
                const close = mkBtn("Close", "close"); // CHANGE: picker dismissal uses the shared red outline.
                head.appendChild(title);
                head.appendChild(close);
                const bodyEl = document.createElement("div");
                bodyEl.className = "yp-picker-body";
                const search = mkInput("search", "", 0);
                search.className = "yp-picker-search";
                search.placeholder = "Search";
                const tree = document.createElement("div");
                tree.className = "yp-picker-tree";
                bodyEl.appendChild(search);
                bodyEl.appendChild(tree);
                const foot = document.createElement("div");
                foot.className = "yp-picker-foot";
                const status = document.createElement("div");
                status.className = "yp-picker-status";
                const warning = document.createElement("div");
                warning.className = "yp-picker-warning";
                const actions = document.createElement("div");
                actions.className = "yp-row";
                const cancel = mkBtn("Cancel", "close"); // CHANGE: picker cancellation uses the dismissal variant.
                const add = mkBtn(settings.addLabel || "Add selected", "add");
                actions.appendChild(cancel);
                actions.appendChild(add);
                foot.appendChild(status);
                foot.appendChild(warning);
                foot.appendChild(actions);
                dialog.appendChild(head);
                dialog.appendChild(bodyEl);
                dialog.appendChild(foot);
                layer.appendChild(dialog);
                card.appendChild(layer);

                function rememberLeaf(node) {
                    if (node && node.selectable) leafById.set(String(node.id), node);
                    for (const child of ((node && node.children) || [])) rememberLeaf(child);
                }
                roots.forEach(rememberLeaf);

                function filteredNode(node) {
                    if (!query) return node;
                    const needle = query.toLocaleLowerCase();
                    if (pickerNodeText(node).indexOf(needle) < 0) return null;
                    const copy = { ...node };
                    copy.children = (node.children || []).map(filteredNode).filter(Boolean);
                    return copy;
                }

                function nodeIsExpanded(node) {
                    return !!query || expanded.has(String(node && node.id || ""));
                }

                function setSelection(ids, checked) {
                    for (const id of ids) {
                        if (checked) selected.add(String(id));
                        else selected.delete(String(id));
                    }
                    discardWarned = false;
                    render();
                }

                function descendantIds(node) {
                    return pickerSelectableLeaves(node).map(item => String(item.id));
                }

                function selectedCount(node) {
                    const ids = descendantIds(node);
                    return { selected: ids.filter(id => selected.has(id)).length, total: ids.length, ids };
                }

                function toggleExpanded(node) {
                    if (!node || !(node.children || []).length) return;
                    const id = String(node.id || "");
                    if (expanded.has(id)) expanded.delete(id);
                    else expanded.add(id);
                    savePickerExpandedSet(key, expanded);
                    render();
                }

                function renderNode(node, depth) {
                    const hasChildren = !!((node.children || []).length);
                    const isExpanded = nodeIsExpanded(node);
                    const counts = selectedCount(node);
                    const row = document.createElement("div");
                    row.className = "yp-picker-row";
                    row.dataset.pickerNodeId = String(node.id || "");
                    row.dataset.disabled = node.disabled ? "true" : "false";
                    row.style.paddingLeft = `${5 + Math.max(0, depth) * 18}px`;
                    const toggle = hasChildren ? document.createElement("button") : document.createElement("span");
                    if (toggle.tagName === 'BUTTON') toggle.dataset.trellisButtonException = 'disclosure'; // CHANGE: preserve the documented disclosure control geometry.
                    toggle.className = hasChildren ? "yp-picker-toggle" : "yp-picker-spacer";
                    if (hasChildren) {
                        toggle.type = "button";
                        toggle.textContent = isExpanded ? "-" : "+";
                        toggle.setAttribute("aria-label", isExpanded ? "Collapse" : "Expand");
                        toggle.title = (isExpanded ? "Collapse " : "Expand ") + node.label; // CHANGE
                        toggle.addEventListener("click", event => { event.stopPropagation(); toggleExpanded(node); });
                    }
                    const check = document.createElement("input");
                    check.type = "checkbox";
                    const canSelectGroup = node.selects === "all" && counts.total > 0;
                    const canSelectLeaf = node.selectable && !node.disabled;
                    check.disabled = !(canSelectGroup || canSelectLeaf);
                    check.checked = canSelectLeaf ? selected.has(String(node.id)) : (canSelectGroup && counts.selected === counts.total);
                    check.indeterminate = canSelectGroup && counts.selected > 0 && counts.selected < counts.total;
                    check.addEventListener("change", event => {
                        event.stopPropagation();
                        if (canSelectLeaf) setSelection([String(node.id)], check.checked);
                        else if (canSelectGroup) setSelection(counts.ids, check.checked);
                    });
                    const label = document.createElement("div");
                    label.className = "yp-picker-label";
                    label.textContent = node.label || "";
                    const meta = document.createElement("div");
                    meta.className = "yp-picker-meta";
                    meta.textContent = node.meta || (counts.total ? `${counts.selected}/${counts.total}` : "");
                    row.appendChild(toggle);
                    row.appendChild(check);
                    row.appendChild(label);
                    row.appendChild(meta);
                    row.addEventListener("click", event => {
                        if (event.target === check || event.target === toggle) return;
                        if (node.action && typeof settings.onAction === "function") { // CHANGE
                            closePicker(true); // CHANGE
                            settings.onAction(node); // CHANGE
                            return; // CHANGE
                        } // CHANGE
                        if (node.selects === "base" && node.baseLeafId) {
                            if (hasChildren && !isExpanded) toggleExpanded(node);
                            setSelection([String(node.baseLeafId)], !selected.has(String(node.baseLeafId)));
                            return;
                        }
                        if (canSelectGroup) setSelection(counts.ids, counts.selected < counts.total);
                        else if (canSelectLeaf) setSelection([String(node.id)], !selected.has(String(node.id)));
                        else if (hasChildren) toggleExpanded(node);
                    });
                    tree.appendChild(row);
                    if (hasChildren && isExpanded) {
                        for (const child of (node.children || [])) renderNode(child, depth + 1);
                    }
                }

                function render() {
                    tree.innerHTML = "";
                    const shown = roots.map(filteredNode).filter(Boolean);
                    if (!shown.length) {
                        const empty = document.createElement("div");
                        empty.className = "yp-picker-empty";
                        empty.textContent = query ? "No matches." : (settings.emptyText || "No selectable items.");
                        tree.appendChild(empty);
                    } else {
                        for (const rootNode of shown) renderNode(rootNode, 0);
                    }
                    const selectedLabels = Array.from(selected).map(id => leafById.get(id)).filter(Boolean);
                    status.textContent = `${selectedLabels.length} selected`;
                    warning.textContent = "";
                    add.disabled = !selectedLabels.length;
                    add.title = add.disabled ? "Select at least one item before adding." : "Add the selected items to the year plan."; // CHANGE
                }

                function closePicker(force) {
                    if (closed) return;
                    if (!force && selected.size && !discardWarned) {
                        discardWarned = true;
                        warning.textContent = "Selection will be lost. Close again to discard.";
                        return;
                    }
                    closed = true;
                    window.removeEventListener("keydown", onKeyDown, true);
                    if (layer.parentNode) layer.parentNode.removeChild(layer);
                }

                function selectedValuesInOrder() {
                    return leafOrder.filter(id => selected.has(id)).map(id => leafById.get(id)).filter(Boolean).map(node => node.value);
                }

                function onKeyDown(event) {
                    if (event.key === "Escape") {
                        event.preventDefault();
                        event.stopPropagation();
                        closePicker(false);
                    }
                }

                search.addEventListener("input", () => { query = search.value.trim(); render(); });
                add.addEventListener("click", () => {
                    const values = selectedValuesInOrder();
                    if (!values.length) return;
                    if (typeof settings.onAdd === "function") settings.onAdd(values);
                    closePicker(true);
                });
                cancel.addEventListener("click", () => closePicker(false));
                close.addEventListener("click", () => closePicker(false));
                layer.addEventListener("click", event => { if (event.target === layer) closePicker(false); });
                window.addEventListener("keydown", onKeyDown, true);
                render();
                setTimeout(() => search.focus(), 0);
                return { close: () => closePicker(true), layer };
            } // CHANGE: shared searchable tree picker for bulk crop and package selection.

            function captureDetailFocus(details) {
                const active = document.activeElement;
                if (!active || !details || !details.contains(active) || !active.dataset || !active.dataset.yearPlanField) return null;
                const dataset = {};
                for (const key of YEAR_PLAN_FIELD_KEYS) { // CHANGE
                    if (active.dataset[key] !== undefined) dataset[key] = String(active.dataset[key]);
                }
                return {
                    dataset,
                    selectionStart: typeof active.selectionStart === "number" ? active.selectionStart : null,
                    selectionEnd: typeof active.selectionEnd === "number" ? active.selectionEnd : null
                };
            } // CHANGE: rebuilding cached strip details should not interrupt editing the same logical field.

            function restoreDetailFocus(details, snapshot) {
                if (!details || !snapshot || !snapshot.dataset || !snapshot.dataset.yearPlanField) return;
                const candidates = Array.from(details.querySelectorAll("[data-year-plan-field]"));
                const target = candidates.find(control => Object.entries(snapshot.dataset).every(([key, value]) => String(control.dataset[key] || "") === value));
                if (!target || target.disabled) return;
                target.focus();
                if (snapshot.selectionStart !== null && typeof target.setSelectionRange === "function") {
                    try { target.setSelectionRange(snapshot.selectionStart, snapshot.selectionEnd); } catch (_) { }
                }
            } // CHANGE

            /**
             * Renders one persistent collapsible strip shell and rebuilds its details only when requested.
             */
            function renderStripBox(box, config) {
                const settings = config || {};
                const collapsible = settings.collapsible !== false; // CHANGE: single-section tabs retain their summaries without a second reveal action.
                let shell = box.__yearPlanStrip;
                if (!shell) {
                    box.className = "yp-strip-box";
                    box.dataset.trellisSurface = "section"; // NEW
                    const header = document.createElement("div");
                    header.tabIndex = 0;
                    header.setAttribute("role", "button");
                    header.className = "yp-strip-header";
                    header.dataset.trellisSurface = "header"; // NEW
                    const title = document.createElement("span");
                    title.className = "yp-strip-title";
                    const controls = document.createElement("span"); // CHANGE
                    controls.className = "yp-strip-controls"; // CHANGE
                    const summary = document.createElement("span");
                    summary.className = "yp-strip-summary";
                    const toggle = document.createElement("span");
                    toggle.className = "yp-strip-toggle";
                    const details = document.createElement("div");
                    details.className = "yp-strip-details";
                    details.dataset.trellisSurface = "canvas"; // NEW: expose nesting without increasing indentation.
                    details.id = settings.detailsId || Env.uid("yp-strip-details");
                    header.setAttribute("aria-controls", details.id);
                    header.appendChild(title);
                    header.appendChild(controls); // CHANGE
                    header.appendChild(summary);
                    header.appendChild(toggle);
                    box.appendChild(header);
                    box.appendChild(details);
                    shell = { header, title, controls, summary, toggle, details, detailsBuilt: false, onToggle: null }; // CHANGE
                    controls.addEventListener("click", event => event.stopPropagation()); // CHANGE
                    controls.addEventListener("keydown", event => event.stopPropagation()); // CHANGE
                    header.addEventListener("click", () => { if (shell.onToggle) shell.onToggle(); });
                    header.addEventListener("keydown", event => { if ((event.key === "Enter" || event.key === " ") && shell.onToggle) { event.preventDefault(); shell.onToggle(); } });
                    box.__yearPlanStrip = shell;
                }
                shell.onToggle = settings.onToggle || null;
                shell.header.classList.toggle("yp-strip-static", !collapsible); // CHANGE
                if (!collapsible) { shell.header.removeAttribute("role"); shell.header.tabIndex = -1; shell.header.removeAttribute("aria-controls"); shell.onToggle = null; } // CHANGE
                shell.title.textContent = String(settings.title || "");
                shell.controls.innerHTML = ""; // CHANGE
                if (typeof settings.renderHeaderControls === "function") settings.renderHeaderControls(shell.controls); // CHANGE
                shell.controls.style.display = shell.controls.childNodes.length ? "flex" : "none"; // CHANGE
                shell.summary.innerHTML = "";
                if (Array.isArray(settings.summaryChips)) setChipRow(shell.summary, settings.summaryChips);
                else shell.summary.textContent = String(settings.summaryText || "");
                shell.toggle.textContent = settings.expanded ? "Collapse" : "Expand";
                shell.toggle.hidden = !collapsible; // CHANGE
                shell.header.setAttribute("aria-expanded", settings.expanded ? "true" : "false");
                shell.header.title = collapsible ? (settings.expanded ? "Collapse " : "Expand ") + settings.title : settings.title; // CHANGE
                shell.details.style.display = settings.expanded ? "block" : "none";
                const shouldBuild = !!settings.rebuildDetails || (!shell.detailsBuilt && (settings.expanded || settings.mountWhenCollapsed));
                if (shouldBuild && settings.renderDetails) {
                    const focusSnapshot = captureDetailFocus(shell.details); // CHANGE
                    shell.details.innerHTML = "";
                    settings.renderDetails(shell.details);
                    shell.detailsBuilt = true;
                    restoreDetailFocus(shell.details, focusSnapshot); // CHANGE
                }
                return shell;
            }

            function cropLabel(crop) { // CHANGE
                return PlanSchema.cropDisplayLabel(crop); // CHANGE
            } // CHANGE

            function cropPackageUnitCount(crop) {
                return PlanMath.packageUnitOptions(crop).length;
            } // CHANGE: planned-crop selector badges count usable package units, not blank package rows.

            function cropFilterOptionLabel(crop) {
                const count = cropPackageUnitCount(crop);
                if (!count) return `${cropLabel(crop)} (Needs packages)`;
                return `${cropLabel(crop)} (${count} package${count === 1 ? "" : "s"})`;
            } // CHANGE

            const formatKg = YearPlanDashboard.formatKg;
            const formatMoney = YearPlanDashboard.formatMoney;

            function statusTone(status) {
                if (status === "Short" || status === "Missing data") return "danger";
                if (status === "Expired / timing issue" || status === "Demand needed") return "warning";
                if (status === "Surplus" || status === "OK") return "success";
                if (status === "Unsaved") return "primary";
                return "neutral";
            }

            function createChip(label, value, tone, onClick, options) {
                const action = onClick || (options && (options.targets || options.primaryTarget || options.highlightOnlyTarget) ? event => activateYearPlanTarget(options.primaryTarget || options.targets || options.highlightOnlyTarget, options.fallback, event && event.currentTarget) : null); // CHANGE
                const chip = document.createElement(action ? "button" : "span"); // CHANGE
                if (action) chip.dataset.trellisButtonException = 'status'; // CHANGE: diagnostic chips retain domain status colors and pill geometry.
                if (action) chip.type = "button"; // CHANGE
                chip.className = "yp-chip";
                chip.dataset.tone = tone || "neutral";
                if (options && options.chipKind) chip.dataset.chipKind = String(options.chipKind); // CHANGE
                if (action) chip.dataset.clickable = "true"; // CHANGE
                chip.innerHTML = value === undefined || value === null || value === ""
                    ? mxUtils.htmlEntities(String(label || ""))
                    : `<strong>${mxUtils.htmlEntities(String(label || ""))}</strong> ${mxUtils.htmlEntities(String(value))}`;
                if (options && options.title) chip.title = String(options.title); // CHANGE: actionable badges expose their issue list in a native tooltip.
                if (action) chip.addEventListener("click", event => { event.stopPropagation(); action(event); }); // CHANGE
                return chip;
            }

            function createDisabledChip() {
                return createChip(DISABLED_CHIP, "", "neutral"); // CHANGE
            } // CHANGE

            function createEnabledToggle(label, checked, onChange) {
                const wrapper = document.createElement("label");
                wrapper.className = "yp-enabled-toggle";
                wrapper.dataset.keepEnabledWhenSectionDisabled = "true";
                const input = document.createElement("input");
                input.type = "checkbox";
                input.checked = !!checked;
                input.dataset.keepEnabledWhenSectionDisabled = "true";
                wrapper.appendChild(input);
                wrapper.appendChild(document.createTextNode(label));
                input.addEventListener("click", event => event.stopPropagation()); // CHANGE
                input.addEventListener("change", () => onChange(!!input.checked)); // CHANGE
                return wrapper;
            } // CHANGE

            function applyDisabledAreaState(container, disabled) {
                if (!container) return;
                container.classList.toggle("yp-disabled-area", !!disabled);
                if (!disabled) { // CHANGE: restore tooltip text without changing business-rule disabled states.
                    for (const button of container.querySelectorAll("button[data-year-plan-enabled-title]")) { // CHANGE
                        button.title = button.getAttribute("data-year-plan-enabled-title"); // CHANGE
                        button.removeAttribute("data-year-plan-enabled-title"); // CHANGE
                    } // CHANGE
                    return; // CHANGE
                } // CHANGE
                for (const control of Array.from(container.querySelectorAll("input,select,textarea,button"))) {
                    if (control.dataset && control.dataset.keepEnabledWhenSectionDisabled === "true") continue;
                    if (control.tagName === "BUTTON" && /^(Expand|Collapse)$/.test(String(control.textContent || "").trim())) continue;
                    control.disabled = !!disabled;
                    if (control.tagName === "BUTTON") { // CHANGE
                        if (!control.hasAttribute("data-year-plan-enabled-title")) control.setAttribute("data-year-plan-enabled-title", control.title); // CHANGE
                        control.title = "Enable this section before using this action."; // CHANGE
                    } // CHANGE
                }
            } // CHANGE

            function cropFieldDisplayText(cropId, fallback) {
                const crop = PlanMath.findCrop(plan, cropId);
                return crop ? cropLabel(crop) : String(fallback || cropId || ""); // CHANGE: stage and variety disambiguate demand row choices.
            } // CHANGE

            function wrapDestinationCropSelect(select) {
                const shell = document.createElement("span");
                shell.className = "yp-crop-select-shell";
                shell.style.width = select.style.width || "220px";
                select.style.width = "100%";
                const display = document.createElement("span");
                display.className = "yp-crop-select-display";
                function syncDisplay() {
                    const option = select.options && select.selectedIndex >= 0 ? select.options[select.selectedIndex] : null;
                    display.textContent = cropFieldDisplayText(select.value, option && option.textContent);
                }
                select.addEventListener("change", syncDisplay);
                syncDisplay();
                shell.appendChild(select);
                shell.appendChild(display);
                select.__ypSyncCropDisplay = syncDisplay;
                return shell;
            } // CHANGE

            function validationMessage(result) {
                return YearPlanDashboard.validationMessage(result);
            }

            function validationTooltip(results) {
                return (results || []).map(validationMessage).filter(Boolean).join("\n");
            } // NEW: validation-backed badges reuse the same messages as diagnostics popovers.

            function countedValidationLabel(label, results) {
                return `${label} (${(results || []).length})`;
            } // NEW: aggregate validation badges show how many issues they represent.

            function htmlAttr(value) {
                return mxUtils.htmlEntities(String(value ?? "")).replace(/"/g, "&quot;");
            } // NEW: Plan Check row markers are emitted through innerHTML.

            function cropValidationResults(cropId) {
                const wanted = String(cropId || "");
                return ((dashboard && dashboard.validationErrors) || []).filter(error => error && error.scope === "crop" && String(error.cropId || "") === wanted);
            }

            function cropHasDiagnostics(cropId) {
                return cropValidationResults(cropId).length > 0;
            }

            function csaValidationResults() {
                return ((dashboard && dashboard.validationErrors) || []).filter(error => error && error.scope === "csa");
            }

            function warningTypeLabel(type) {
                const key = String(type || "");
                if (key === "crop-setup") return "Crop setup"; // CHANGE
                if (key === "crop-status") return "Crop status";
                if (key === "crop-packages") return "Crop packages";
                if (key === "demand") return "Demand setup";
                if (key === "self-sufficiency") return "Self Sufficiency setup";
                if (key === "csa") return "CSA setup";
                if (key === "package-prices") return "Package prices";
                if (key === "nutrition") return "Nutrition";
                if (key === "shortage") return "Shortages"; // CHANGE
                return "Plan Check";
            } // CHANGE

            function validationWarningType(result) {
                const scope = String(result && result.scope || "");
                if (scope === "demand") return "demand";
                if (scope === "self-sufficiency") return "self-sufficiency";
                if (scope === "csa") return "csa";
                if (scope === "crop") return "crop-packages";
                return "plan-check";
            } // CHANGE

            function validationSourceLabel(result) {
                const scope = String(result && result.scope || "");
                if (scope === "crop") {
                    const crop = PlanMath.findCrop(plan, result && result.cropId);
                    return crop ? cropLabel(crop) : "Crop Plan";
                }
                if (scope === "demand") return "Demand";
                if (scope === "self-sufficiency") return "Self Sufficiency";
                if (scope === "csa") return "CSA";
                return "Plan Check";
            } // CHANGE

            function wholePlanWarningItems() {
                const warnings = [];
                const seen = new Set();
                const add = warning => {
                    const message = String(warning && warning.message || "").trim();
                    if (!message) return;
                    const targetKey = warning && warning.target ? JSON.stringify(warning.target) : "";
                    const key = `${String(warning && warning.type || "")}|${message}|${targetKey}`;
                    if (seen.has(key)) return;
                    seen.add(key);
                    warnings.push({ type: "plan-check", tone: "warning", ...warning, message }); // CHANGE
                };
                const validationMessages = new Set();
                for (const result of ((dashboard && dashboard.validationErrors) || [])) {
                    const message = validationMessage(result);
                    if (!message) continue;
                    validationMessages.add(message);
                    add({ type: validationWarningType(result), tone: "danger", message, target: result && result.target, result, sourceLabel: validationSourceLabel(result) });
                }
                for (const crop of ((plan && plan.crops) || [])) {
                    if (!cropPackageUnitCount(crop)) add({ type: "crop-packages", message: `${cropLabel(crop)} needs a package unit.`, target: { area: "crop", cropId: String(crop.id || ""), tab: "packages", field: "addPackage" }, sourceLabel: cropLabel(crop) }); // CHANGE
                }
                for (const metric of ((dashboard && dashboard.cropMetrics) || [])) {
                    if (!metric || metric.status === "Short" || metric.status === "Missing data" || metric.status === "OK" || metric.status === "No demand" || metric.status === "Surplus") continue; // CHANGE
                    const label = `${cropLabel(metric.crop)} has timing issues: ${formatKg(metric.shortKg)} expired or unavailable.`; // CHANGE
                    add({ type: "crop-status", message: label, target: { area: "plan-check", cropId: String(metric.crop && metric.crop.id || "") }, sourceLabel: cropLabel(metric.crop) }); // CHANGE
                }
                for (const message of ((dashboard && dashboard.diagnostics) || [])) {
                    const text = String(message || "").trim();
                    if (!text || validationMessages.has(text)) continue;
                    const isPrice = /no matching package price is set/i.test(text);
                    const isNutrition = /nutrition|mapping|coverage/i.test(text);
                    add({
                        type: isPrice ? "package-prices" : (isNutrition ? "nutrition" : "plan-check"),
                        message: text,
                        target: isPrice ? firstMissingPackagePriceTarget() : (isNutrition ? { area: "self-sufficiency", section: "nutrition" } : { area: "plan-check", section: "diagnostics" }),
                        sourceLabel: isPrice ? "Packages" : (isNutrition ? "Self Sufficiency" : "Plan Check")
                    }); // CHANGE
                }
                return warnings;
            } // CHANGE

            function diagnosticsSectionKey(label, sectionId) {
                return `${String(label || "Plan checks")}|${String(sectionId || "plan-check")}`; // CHANGE: plain-language UI.
            } // NEW

            function setDiagnosticsSectionCollapsed(key, collapsed) {
                if (!state.collapsedDiagnosticsSectionIds || typeof state.collapsedDiagnosticsSectionIds.add !== "function") state.collapsedDiagnosticsSectionIds = new Set();
                if (collapsed) state.collapsedDiagnosticsSectionIds.add(key);
                else state.collapsedDiagnosticsSectionIds.delete(key);
            } // NEW

            function appendDiagnosticsSection(popover, label, sectionId, titleText, items, trigger) {
                const diagnostics = Array.isArray(items) ? items.filter(item => item && String(item.message || "").trim()) : [];
                if (!diagnostics.length) return;
                const key = diagnosticsSectionKey(label, sectionId);
                const collapsed = !!(state.collapsedDiagnosticsSectionIds && state.collapsedDiagnosticsSectionIds.has(key));
                const section = document.createElement("div");
                section.className = "yp-diagnostics-section";
                section.dataset.sectionId = String(sectionId || "");
                const button = document.createElement("button");
                button.dataset.trellisButtonException = 'disclosure'; // CHANGE: preserve the documented disclosure control geometry.
                button.type = "button";
                button.className = "yp-diagnostics-section-toggle";
                const panelId = Env.uid("yp-diagnostics-section");
                button.setAttribute("aria-controls", panelId);
                button.setAttribute("aria-expanded", collapsed ? "false" : "true");
                button.title = (collapsed ? "Expand " : "Collapse ") + (titleText || "Plan checks"); // CHANGE // CHANGE: plain-language UI.
                const title = document.createElement("span");
                title.className = "yp-diagnostics-section-title";
                title.textContent = titleText || "Plan checks"; // CHANGE: plain-language UI.
                const count = document.createElement("span");
                count.className = "yp-diagnostics-section-count";
                count.textContent = String(diagnostics.length);
                const cue = document.createElement("span");
                cue.className = "yp-diagnostics-section-cue";
                cue.textContent = collapsed ? "Expand" : "Collapse";
                button.appendChild(title);
                button.appendChild(count);
                button.appendChild(cue);
                const panel = document.createElement("div");
                panel.className = "yp-diagnostics-section-body";
                panel.id = panelId;
                panel.hidden = collapsed;
                button.addEventListener("click", event => {
                    event.preventDefault();
                    event.stopPropagation();
                    const nextCollapsed = button.getAttribute("aria-expanded") === "true";
                    setDiagnosticsSectionCollapsed(key, nextCollapsed);
                    button.setAttribute("aria-expanded", nextCollapsed ? "false" : "true");
                    button.title = (nextCollapsed ? "Expand " : "Collapse ") + (titleText || "Plan checks"); // CHANGE // CHANGE: plain-language UI.
                    cue.textContent = nextCollapsed ? "Expand" : "Collapse";
                    panel.hidden = nextCollapsed;
                }); // NEW
                for (const item of diagnostics) appendDiagnosticPopoverItem(panel, item, trigger);
                section.appendChild(button);
                section.appendChild(panel);
                popover.appendChild(section);
            } // NEW

            function createWarningChipWithDetails(label, value, tone, onClick, options) {
                const primaryTarget = options && (options.primaryTarget || options.targets || options.highlightOnlyTarget); // CHANGE
                const warningItems = Array.isArray(options && options.warningItems)
                    ? options.warningItems
                    : (String(label || "") === "Warnings" ? wholePlanWarningItems() : [{ message: `${label || ""}${value ? " " + value : ""}`.trim(), target: primaryTarget, action: onClick }]); // CHANGE
                return createActionablePopoverChip(label, value, tone, warningItems, onClick, { ...(options || {}), popoverTitle: options && options.popoverTitle ? String(options.popoverTitle) : String(label || "Warnings") }); // CHANGE
            } // CHANGE

            function closeDiagnosticsPopovers(except) {
                for (const popover of Array.from(card.querySelectorAll(".yp-diagnostics-popover")).concat(Array.from(diagnosticsLayer.querySelectorAll(".yp-diagnostics-popover")))) { // CHANGE
                    if (popover.__ypDiagnosticsOwner && !popover.__ypDiagnosticsOwner.isConnected) { popover.remove(); continue; } // CHANGE
                    if (popover !== except) {
                        popover.hidden = true;
                        const ownerTrigger = popover.__ypDiagnosticsOwner && popover.__ypDiagnosticsOwner.querySelector(".yp-crop-status-dot"); // CHANGE
                        if (ownerTrigger) ownerTrigger.setAttribute("aria-expanded", "false"); // CHANGE
                        if (popover.__ypDiagnosticsOwner) popover.__ypDiagnosticsOwner.dataset.pinned = "false"; // CHANGE
                    }
                }
            }

            function bindDiagnosticsPopover(wrapControl, trigger, popover, options) {
                const settings = options || {};
                let hideTimer = null;
                const clearHideTimer = () => {
                    if (hideTimer !== null) {
                        clearTimeout(hideTimer);
                        hideTimer = null;
                    }
                };
                const show = pinned => {
                    clearHideTimer();
                    if (!trigger.isConnected) return; // CHANGE: detached crop controls must not reopen stale popovers.
                    closeDiagnosticsPopovers(popover);
                    positionDiagnosticsPopover(trigger, popover);
                    if (settings.trackExpanded) trigger.setAttribute("aria-expanded", "true"); // CHANGE
                    if (pinned) wrapControl.dataset.pinned = "true";
                };
                const hide = () => {
                    clearHideTimer();
                    if (wrapControl.dataset.pinned !== "true") { // CHANGE
                        popover.hidden = true; // CHANGE
                        if (settings.trackExpanded) trigger.setAttribute("aria-expanded", "false"); // CHANGE
                    } // CHANGE
                };
                const scheduleHide = event => {
                    const related = event && event.relatedTarget;
                    if (related && (wrapControl.contains(related) || popover.contains(related))) return;
                    clearHideTimer();
                    hideTimer = setTimeout(hide, 90);
                };
                trigger.addEventListener("focus", () => show(false));
                trigger.addEventListener("mouseenter", () => show(false));
                trigger.addEventListener("mouseleave", scheduleHide);
                wrapControl.addEventListener("mouseleave", scheduleHide);
                popover.addEventListener("mouseenter", clearHideTimer);
                popover.addEventListener("mouseleave", scheduleHide);
                popover.addEventListener("click", event => event.stopPropagation());
                wrapControl.addEventListener("click", event => event.stopPropagation());
                if (settings.toggleOnClick) {
                    trigger.addEventListener("click", event => {
                        event.preventDefault();
                        event.stopPropagation();
                        const nextPinned = wrapControl.dataset.pinned !== "true";
                        wrapControl.dataset.pinned = nextPinned ? "true" : "false";
                        if (nextPinned) show(true);
                        else { // CHANGE
                            popover.hidden = true; // CHANGE
                            if (settings.trackExpanded) trigger.setAttribute("aria-expanded", "false"); // CHANGE
                        } // CHANGE
                    });
                }
                return { show, hide };
            } // CHANGE: all diagnostics popovers share hover, sticky, and gap-tolerant close behavior.

            function positionDiagnosticsPopover(trigger, popover) {
                if (!trigger || !popover || !card.isConnected) return;
                if (popover.parentElement !== diagnosticsLayer) diagnosticsLayer.appendChild(popover); // CHANGE
                const cardRect = card.getBoundingClientRect();
                const triggerRect = trigger.getBoundingClientRect();
                popover.hidden = false;
                const maxWidth = popover.dataset.tone === "warning" ? 360 : 320; // CHANGE
                const width = Math.max(230, Math.min(maxWidth, popover.offsetWidth || 230)); // CHANGE
                const height = popover.offsetHeight || 80;
                const gutter = 8;
                const preferredLeft = triggerRect.right - cardRect.left - width;
                const maximumLeft = Math.max(gutter, cardRect.width - width - gutter);
                const left = Math.max(gutter, Math.min(maximumLeft, preferredLeft));
                const belowTop = triggerRect.bottom - cardRect.top + 4;
                const aboveTop = triggerRect.top - cardRect.top - height - 4;
                const fitsBelow = belowTop + height <= cardRect.height - gutter;
                const top = fitsBelow ? belowTop : Math.max(gutter, aboveTop);
                popover.style.left = `${left}px`;
                popover.style.top = `${top}px`;
            } // CHANGE

            function highlightElements(elements, className) {
                const nodes = (Array.isArray(elements) ? elements : [elements]).filter(Boolean);
                if (!nodes.length) return false;
                const highlightClass = className || "yp-field-highlight";
                for (const node of nodes) {
                    if (!node.classList) continue;
                    node.classList.add(highlightClass);
                    setTimeout(() => { if (node && node.classList) node.classList.remove(highlightClass); }, 1200);
                }
                return true;
            } // CHANGE

            function focusAndHighlight(element, relatedElements) {
                const related = (relatedElements || []).filter(Boolean);
                const panel = element && element.closest && element.closest("[data-year-plan-panel]"); // CHANGE
                if (panel) activateSectionTab(panel.dataset.yearPlanPanel); // CHANGE: focus cannot land in a hidden section, including fallback controls.
                if (!element || element.disabled) {
                    highlightElements(related.length ? related : element, "yp-field-highlight"); // CHANGE
                    return false;
                }
                if (typeof element.focus === "function") element.focus({ preventScroll: true }); // CHANGE: scrolling below the tab bar is handled after focus.
                highlightElements([element].concat(related), "yp-field-highlight"); // CHANGE
                if (typeof element.scrollIntoView === "function") element.scrollIntoView({ block: "center", inline: "nearest" });
                return true;
            }

            function scrollToElement(element, block) {
                const panel = element && element.closest && element.closest("[data-year-plan-panel]"); // CHANGE
                if (panel) activateSectionTab(panel.dataset.yearPlanPanel); // CHANGE: direct metric/package links also reveal their destination.
                if (element && typeof element.scrollIntoView === "function") element.scrollIntoView({ block: block || "start", inline: "nearest" });
            } // CHANGE: command buttons should move the modal viewport to the section they reveal.

            function findPlanCheckCropRow(cropId) {
                return Array.from(totalsBox.querySelectorAll("[data-plan-check-crop-id]")).find(row => String(row.dataset.planCheckCropId || "") === String(cropId || "")) || null;
            } // NEW: metric attention badges can land on the exact Plan Check crop row.

            function scrollToPlanCheckCropRow(cropId) {
                const row = findPlanCheckCropRow(cropId);
                scrollToElement(row || planCheckBox, row ? "center" : "start");
            } // NEW

            function scrollToPlanCheck() {
                state.planCheckExpanded = true;
                renderPlanCheck();
                scrollToElement(planCheckBox, "start");
            } // NEW: aggregate Plan Check warnings open the analysis section.

            function scrollAndHighlightTarget(element) {
                if (!element) return false;
                highlightElements(element, "yp-target-highlight");
                scrollToElement(element, "center");
                return true;
            } // CHANGE

            function packageIndexForUnit(crop, unit) {
                const unitKey = String(unit || "").trim().toLowerCase();
                if (!unitKey) return -1;
                return ((crop && crop.packages) || []).findIndex(pkg => String(pkg && pkg.unit || "").trim().toLowerCase() === unitKey);
            } // NEW

            function missingPackagePriceItems() {
                const items = [];
                const seenCropIds = new Set();
                const addCropTarget = (crop, target) => {
                    const cropId = String(crop && crop.id || "");
                    if (!cropId || !target || seenCropIds.has(cropId)) return;
                    seenCropIds.add(cropId);
                    items.push({ message: cropLabel(crop), target }); // CHANGE
                };
                const missingForLine = line => {
                    const crop = PlanMath.findCrop(plan, line && line.cropId);
                    if (!crop || !Number.isFinite(PlanMath.resolveUnitToKgPerUnit(crop, line && line.unit))) return null;
                    if (Number.isFinite(PlanMath.resolvePackagePriceForUnit(crop, line && line.unit))) return null;
                    const packageIndex = packageIndexForUnit(crop, line && line.unit);
                    return packageIndex >= 0 ? { crop, target: { area: "crop", cropId: String(crop.id || ""), tab: "packages", field: "price", packageIndex } } : null; // CHANGE
                };
                for (const line of ((plan && plan.selfSufficiency && plan.selfSufficiency.lines) || [])) {
                    const found = missingForLine(line);
                    if (found) addCropTarget(found.crop, found.target); // CHANGE
                }
                for (const line of ((plan && plan.demands) || [])) {
                    const found = missingForLine(line);
                    if (found) addCropTarget(found.crop, found.target); // CHANGE
                }
                for (const component of ((plan && plan.csa && plan.csa.components) || [])) {
                    const crop = PlanMath.findCrop(plan, component && component.cropId);
                    if (!crop || !Number.isFinite(PlanMath.resolveUnitToKgPerUnit(crop, component && component.unit))) continue;
                    if (Number.isFinite(PlanMath.resolvePackagePriceForUnit(crop, component && component.unit))) continue;
                    const packageIndex = packageIndexForUnit(crop, component && component.unit);
                    if (packageIndex >= 0) addCropTarget(crop, { area: "crop", cropId: String(crop.id || ""), tab: "packages", field: "price", packageIndex }); // CHANGE
                }
                return items;
            } // CHANGE: missing price badges list each affected crop once, with row-level navigation.

            function firstMissingPackagePriceTarget() {
                const first = missingPackagePriceItems()[0]; // CHANGE
                return first && first.target || null; // CHANGE
            } // NEW: price warnings navigate to the package row that can repair the understated value.

            function missingPackagePriceTargetForLine(line) {
                const crop = PlanMath.findCrop(plan, line && line.cropId);
                if (!crop || !Number.isFinite(PlanMath.resolveUnitToKgPerUnit(crop, line && line.unit))) return null;
                if (Number.isFinite(PlanMath.resolvePackagePriceForUnit(crop, line && line.unit))) return null;
                const packageIndex = packageIndexForUnit(crop, line && line.unit);
                return packageIndex >= 0 ? { area: "crop", cropId: String(crop.id || ""), tab: "packages", field: "price", packageIndex } : null;
            } // CHANGE

            function navigateToMissingPackagePrice(event) {
                const target = firstMissingPackagePriceTarget();
                if (!target) return scrollToPlanCheck();
                if (target.cropId) openCropPackages(target.cropId);
                if (!activateYearPlanTarget(target, scrollToPlanCheck, event && event.currentTarget)) scrollToPlanCheck(); // CHANGE
            } // NEW

            function findTargetControl(target) {
                if (!target || typeof target !== "object") return null;
                if (target.area === "crop" && target.field === "addPackage") return findAddPackageButton(); // CHANGE
                const selectorParts = [`[data-year-plan-field="${String(target.field || "").replace(/"/g, '\\"')}"]`];
                if (target.cropId) selectorParts.push(`[data-crop-id="${String(target.cropId).replace(/"/g, '\\"')}"]`);
                if (target.packageIndex !== undefined) selectorParts.push(`[data-package-index="${String(target.packageIndex).replace(/"/g, '\\"')}"]`);
                if (target.componentIndex !== undefined) selectorParts.push(`[data-csa-component-index="${String(target.componentIndex).replace(/"/g, '\\"')}"]`);
                if (target.channelId) selectorParts.push(`[data-year-plan-demand-channel-id="${String(target.channelId).replace(/"/g, '\\"')}"]`);
                if (target.lineId) selectorParts.push(`[data-year-plan-demand-line-id="${String(target.lineId).replace(/"/g, '\\"')}"]`);
                if (target.selfLineId) selectorParts.push(`[data-year-plan-self-line-id="${String(target.selfLineId).replace(/"/g, '\\"')}"]`); // NEW
                if (target.selfLineIndex !== undefined) selectorParts.push(`[data-year-plan-self-line-index="${String(target.selfLineIndex).replace(/"/g, '\\"')}"]`); // NEW
                return card.querySelector(selectorParts.join(""));
            }

            function targetWithField(target, field) {
                return target && field ? { ...target, field } : null;
            } // CHANGE

            function relatedTargetsFor(target, result) {
                const fields = result && Array.isArray(result.relatedFields) ? result.relatedFields : target && target.relatedFields;
                if (fields && fields.length) return fields.map(field => targetWithField(target, field)).filter(Boolean);
                const code = String(result && result.code || "");
                const field = String(target && target.field || "");
                if (/date|harvest_window/i.test(code) || ["from", "start", "harvestStart"].includes(field)) {
                    if (target && target.area === "crop") return [targetWithField(target, "harvestStart"), targetWithField(target, "harvestEnd")];
                    if (target && target.area === "csa" && target.componentIndex !== undefined) return [targetWithField(target, "start"), targetWithField(target, "end")];
                    if (target && target.area === "csa") return [targetWithField(target, "start"), targetWithField(target, "end")];
                    if (target && target.area === "demand") return [targetWithField(target, "from"), targetWithField(target, "to")];
                    if (target && target.area === "self-sufficiency") return [targetWithField(target, "from"), targetWithField(target, "to")];
                }
                return [];
            } // CHANGE

            function revealYearPlanTarget(target) {
                if (!target || typeof target !== "object") return;
                const sectionId = { crop: "crop-plan", "crop-list": "crop-plan", csa: "sales-planning", demand: "sales-planning", "self-sufficiency": "self-sufficiency", "plan-check": "plan-check" }[target.area]; // CHANGE
                if (sectionId) activateSectionTab(sectionId); // CHANGE: activate before rendering or focusing the target control.
                if (target.area === "crop") {
                    const targetTab = target.tab || "basics";
                    const needsCropRender = String(state.selectedCropId || "") !== String(target.cropId || "") || state.activeTab !== targetTab;
                    if (target.cropId && setSelectedCropEverywhere(target.cropId, { expandCropPlan: true, expandPlanCheck: true, activeTab: targetTab }) && needsCropRender) {
                        renderCropList(); renderSelectedEditor(); renderCropPlan(false); renderPlanCheck();
                    }
                } else if (target.area === "csa") {
                    state.csaExpanded = true;
                    renderCsa(true);
                } else if (target.area === "self-sufficiency") {
                    state.selfSufficiencyExpanded = true;
                    const line = target.selfLineId
                        ? ((plan.selfSufficiency && plan.selfSufficiency.lines) || []).find(item => String(item && item.id || "") === String(target.selfLineId))
                        : ((plan.selfSufficiency && plan.selfSufficiency.lines) || [])[Math.max(0, Math.trunc(Number(target.selfLineIndex) || 0))];
                    if (line) state.collapsedSelfSufficiencyLineIds.delete(String(line.id || ""));
                    renderSelfSufficiencyStrip(true);
                } else if (target.area === "demand") {
                    state.demandExpanded = true;
                    const line = target.lineId
                        ? (plan.demands || []).find(item => String(item && item.id || "") === String(target.lineId))
                        : (plan.demands || [])[Math.max(0, Math.trunc(Number(target.lineIndex) || 0))];
                    if (line) {
                        state.collapsedDemandLineIds.delete(String(line.id || ""));
                        state.collapsedDemandChannelIds.delete(String(line.channelId || ""));
                    } else if (target.channelId) {
                        state.collapsedDemandChannelIds.delete(String(target.channelId));
                    }
                    renderDemandStrip(true);
                    syncDemandDerived();
                } else if (target.area === "crop-list") {
                    state.cropPlanExpanded = true;
                    renderCropPlan(false);
                } else if (target.area === "plan-check") {
                    state.planCheckExpanded = true;
                    renderPlanCheck();
                }
            } // CHANGE

            function findHighlightTarget(target) {
                if (!target || typeof target !== "object") return null;
                if (target.area === "plan-check") {
                    if (target.cropId) return findPlanCheckCropRow(target.cropId);
                    if (target.chipKind) return planCheckSummary.querySelector(`.yp-chip[data-chip-kind="${String(target.chipKind).replace(/"/g, '\\"')}"]`);
                    if (target.rowKind) return totalsBox.querySelector(`[data-plan-check-row-kind="${String(target.rowKind).replace(/"/g, '\\"')}"]`);
                    if (target.section === "diagnostics") return diagnosticsBox;
                    if (target.section === "summary") return planCheckSummary; // CHANGE
                    return planCheckBox;
                }
                if (target.area === "demand") {
                    if (target.lineId) return demandBox.querySelector(`[data-demand-line-id="${String(target.lineId).replace(/"/g, '\\"')}"]`); // CHANGE
                    if (target.channelId) return demandBox.querySelector(`[data-demand-channel-id="${String(target.channelId).replace(/"/g, '\\"')}"]`); // CHANGE
                    return demandBox;
                }
                if (target.area === "self-sufficiency") {
                    if (target.section === "nutrition") return selfSufficiencyBox.querySelector("[data-year-plan-nutrition-section]"); // CHANGE
                    if (target.selfLineId) return selfSufficiencyBox.querySelector(`[data-self-line-id="${String(target.selfLineId).replace(/"/g, '\\"')}"]`); // CHANGE
                    return selfSufficiencyBox;
                }
                if (target.area === "csa") {
                    if (target.componentIndex !== undefined) return csaBox.querySelector(`[data-csa-component-index="${String(target.componentIndex).replace(/"/g, '\\"')}"]`); // CHANGE
                    return csaBox;
                }
                if (target.area === "crop") {
                    if (target.cropId) return card.querySelector(`.yp-crop-card[data-crop-id="${String(target.cropId).replace(/"/g, '\\"')}"]`) || editorBox;
                    return cropPlanBox;
                }
                return null;
            } // CHANGE

            function activateYearPlanTarget(targets, fallback, fallbackTrigger, result) {
                const list = (Array.isArray(targets) ? targets : [targets]).filter(Boolean);
                if (!list.length) {
                    if (typeof fallback === "function") fallback();
                    return focusAndHighlight(fallbackTrigger);
                }
                const primary = list[0];
                revealYearPlanTarget(primary);
                const primaryControl = primary.field ? findTargetControl(primary) : null;
                const relatedControls = list.concat(relatedTargetsFor(primary, result)).slice(1).map(findTargetControl).filter(Boolean);
                if (primaryControl && primaryControl.disabled) return focusAndHighlight(fallbackTrigger) || scrollAndHighlightTarget(findHighlightTarget(primary)); // CHANGE
                if (primaryControl && focusAndHighlight(primaryControl, relatedControls)) return true;
                if (relatedControls.length && focusAndHighlight(relatedControls[0], relatedControls.slice(1))) return true;
                if (scrollAndHighlightTarget(findHighlightTarget(primary))) return true;
                if (typeof fallback === "function") fallback();
                return focusAndHighlight(fallbackTrigger);
            } // CHANGE

            function navigateToValidation(result, fallbackTrigger) {
                const target = result && result.target;
                return activateYearPlanTarget([target].concat(relatedTargetsFor(target, result)), null, fallbackTrigger, result); // CHANGE
            }

            function diagnosticItemMessage(item) {
                if (typeof item === "string") return String(item || "").trim();
                return String(item && item.message || validationMessage(item) || "").trim();
            } // CHANGE

            function diagnosticItemIsActionable(item) {
                return !!(item && (item.target || item.action || item.result));
            } // CHANGE

            function activateDiagnosticItem(item, trigger, event) {
                if (event) { event.preventDefault(); event.stopPropagation(); }
                closeDiagnosticsPopovers(null); // CHANGE
                if (item && typeof item.action === "function") return item.action(event);
                if (item && item.result) return navigateToValidation(item.result, trigger);
                if (item && item.target) return activateYearPlanTarget(item.target, null, trigger, item.result);
                return false;
            } // CHANGE

            function appendDiagnosticPopoverItem(popover, item, trigger) {
                const message = diagnosticItemMessage(item);
                if (!message) return;
                const actionable = diagnosticItemIsActionable(item);
                const row = document.createElement(actionable ? "button" : "div");
                if (actionable) row.dataset.trellisButtonException = 'status'; // CHANGE: diagnostic rows retain their status presentation.
                if (actionable) row.type = "button";
                row.className = actionable ? "yp-diagnostics-item" : "yp-diagnostics-message";
                row.textContent = message;
                if (item && item.sourceLabel) {
                    const source = document.createElement("span");
                    source.className = "yp-diagnostics-item-source";
                    source.textContent = item.sourceLabel;
                    row.appendChild(source);
                }
                if (actionable) row.addEventListener("click", event => activateDiagnosticItem(item, trigger, event));
                popover.appendChild(row);
            } // CHANGE

            function createActionablePopoverChip(label, value, tone, items, singleAction, options) {
                const diagnostics = (items || []).filter(item => diagnosticItemMessage(item));
                const actionable = diagnostics.filter(diagnosticItemIsActionable);
                if (!diagnostics.length) return createChip(label, value, tone, typeof singleAction === "function" ? singleAction : null, options); // CHANGE
                const wrapControl = document.createElement("span");
                wrapControl.className = "yp-diagnostics-wrap";
                const directAction = diagnostics.length === 1 && (actionable[0] || typeof singleAction === "function")
                    ? event => {
                        if (actionable[0]) return activateDiagnosticItem(actionable[0], event && event.currentTarget, event);
                        return singleAction(event);
                    }
                    : null; // CHANGE
                const pinAction = !directAction && diagnostics.length > 1 ? () => {} : null; // CHANGE
                const chip = createChip(label, value, tone, directAction || pinAction, options); // CHANGE
                const popover = document.createElement("div");
                popover.className = "yp-diagnostics-popover";
                popover.dataset.tone = tone || "neutral";
                popover.hidden = true;
                popover.__ypDiagnosticsOwner = wrapControl;
                const title = document.createElement("div");
                title.className = "yp-diagnostics-title";
                title.textContent = options && options.popoverTitle ? String(options.popoverTitle) : label;
                popover.appendChild(title);
                for (const item of diagnostics) appendDiagnosticPopoverItem(popover, item, chip);
                bindDiagnosticsPopover(wrapControl, chip, popover, { toggleOnClick: !directAction && diagnostics.length > 1 }); // CHANGE
                wrapControl.appendChild(chip);
                diagnosticsLayer.appendChild(popover);
                return wrapControl;
            } // CHANGE: multi-item warning badges open a chooser; single-item badges stay direct.

            function createDiagnosticsControl(label, results, options) {
                const settings = options || {}; // CHANGE
                const warningItems = Array.isArray(settings.groupedWarnings) ? settings.groupedWarnings : null; // CHANGE
                const diagnostics = warningItems || (results || []).filter(error => validationMessage(error)); // CHANGE
                if (!diagnostics.length) return null;
                const wrapControl = document.createElement("span");
                wrapControl.className = "yp-diagnostics-wrap";
                const trigger = document.createElement("button");
                trigger.dataset.trellisButtonException = 'help'; // CHANGE: preserve the documented help control geometry.
                trigger.type = "button";
                trigger.className = "yp-diagnostics-trigger";
                trigger.textContent = "?";
                trigger.setAttribute("aria-label", label);
                trigger.title = "Show details: " + label; // CHANGE
                if (settings.tone) trigger.dataset.tone = String(settings.tone); // CHANGE
                const popover = document.createElement("div");
                popover.className = "yp-diagnostics-popover";
                if (settings.tone) popover.dataset.tone = String(settings.tone); // CHANGE
                popover.hidden = true;
                popover.__ypDiagnosticsOwner = wrapControl; // CHANGE
                const title = document.createElement("div");
                title.className = "yp-diagnostics-title";
                title.textContent = label;
                popover.appendChild(title);
                if (warningItems) { // CHANGE
                    const groups = new Map(); // CHANGE
                    for (const warning of warningItems) { // CHANGE
                        const key = String(warning && warning.type || "plan-check"); // CHANGE
                        if (!groups.has(key)) groups.set(key, []); // CHANGE
                        groups.get(key).push(warning); // CHANGE
                    } // CHANGE
                    for (const [type, items] of groups) { // CHANGE
                        appendDiagnosticsSection(popover, label, type, warningTypeLabel(type), items, trigger); // CHANGE
                    } // CHANGE
                } else {
                    appendDiagnosticsSection(popover, label, "diagnostics", "Plan checks", diagnostics.map(result => ({ message: validationMessage(result), target: result && result.target, result })), trigger); // CHANGE // CHANGE: plain-language UI.
                }
                bindDiagnosticsPopover(wrapControl, trigger, popover, { toggleOnClick: true }); // CHANGE
                wrapControl.appendChild(trigger);
                diagnosticsLayer.appendChild(popover); // CHANGE: hidden details should not pollute strip/header textContent.
                return wrapControl;
            }

            function createMessagePopoverChip(label, tone, messages, action, options) {
                const diagnostics = (messages || []).map(message => typeof message === "string" ? { message: String(message || "").trim() } : message).filter(item => diagnosticItemMessage(item)); // CHANGE
                return diagnostics.length ? createActionablePopoverChip(label, "", tone, diagnostics, action, options) : createChip(label, "", tone, action, options); // CHANGE
            } // CHANGE: warning attention chips can show formatted plain-message popovers without losing chip clicks.

            function createDiagnosticsChip(label, tone, results, onClick, options) {
                const items = (results || []).map(result => ({ message: validationMessage(result), target: result && result.target, result })); // CHANGE
                return createActionablePopoverChip(label, "", tone, items, onClick, options); // CHANGE
            }

            function createValidationAttentionChip(label, tone, results, countIssues, fallback) {
                const diagnostics = (results || []).filter(error => validationMessage(error));
                const displayLabel = countIssues ? countedValidationLabel(label, diagnostics) : label;
                const openFirstIssue = event => {
                    const first = diagnostics[0];
                    if (first && navigateToValidation(first, event && event.currentTarget)) return;
                    if (typeof fallback === "function") fallback(event);
                };
                return createDiagnosticsChip(displayLabel, tone, diagnostics, openFirstIssue, { title: validationTooltip(diagnostics) });
            } // NEW: aggregate badges jump to the first issue while the adjacent diagnostics lists every issue.

            function setChipRow(host, chips) {
                host.innerHTML = "";
                host.classList.add("yp-chip-row");
                for (const chip of (chips || [])) host.appendChild(chip);
            }

            function createKpiTile(label, value, tone) {
                const tile = document.createElement("div");
                tile.className = "yp-kpi-tile";
                tile.dataset.tone = tone || "neutral";
                const labelEl = document.createElement("div");
                labelEl.className = "yp-kpi-label";
                labelEl.textContent = label;
                const valueEl = document.createElement("div");
                valueEl.className = "yp-kpi-value";
                valueEl.textContent = value;
                tile.appendChild(labelEl);
                tile.appendChild(valueEl);
                return tile;
            }

            function getDashboardStatus() {
                if (!dashboard) return "OK";
                if ((dashboard.validationErrors || []).length || (dashboard.cropMetrics || []).some(metric => metric.status === "Missing data")) return "Missing data";
                if (!dashboard.cropCount) return "Add crops";
                if (!(dashboard.targetKg > EPS)) return "Demand needed";
                if (Number(dashboard.shortKg) > EPS) return "Short";
                if ((dashboard.cropMetrics || []).some(metric => metric.status === "Expired / timing issue")) return "Expired / timing issue";
                return "OK";
            }

            function dashboardChartSummary() {
                return runtime && runtime.weekly
                    ? PlanMath.summarizePlanChartModel(PlanMath.buildPlanChartModel(runtime.weekly, ""))
                    : { targetKg: Number(dashboard && dashboard.targetKg) || 0, usableSupplyKg: Math.max(0, (Number(dashboard && dashboard.targetKg) || 0) - (Number(dashboard && dashboard.shortKg) || 0)), shortKg: Number(dashboard && dashboard.shortKg) || 0, expiredKg: 0, worstShortageKg: 0, worstShortageWeek: "", shortWeeks: 0 };
            }

            const PLAN_CHECK_GOOD_MIN_RATIO = 0.95; // CHANGE
            const PLAN_CHECK_GOOD_MAX_RATIO = 1.10; // CHANGE

            function cropCoverageRatio(metric) {
                const target = Math.max(0, Number(metric && metric.targetKg) || 0);
                return target > EPS ? (Math.max(0, Number(metric && metric.supplyKg) || 0) / target) : null;
            } // CHANGE

            function planCheckStatusDeltaText(metric, kind) {
                const target = Math.max(0, Number(metric && metric.targetKg) || 0);
                const supply = Math.max(0, Number(metric && metric.supplyKg) || 0);
                const ratio = cropCoverageRatio(metric);
                const pct = ratio == null ? "" : ` - ${Math.round(ratio * 100)}%`;
                const delta = kind === "short"
                    ? Math.max(0, target - supply)
                    : (kind === "excess" ? Math.max(0, supply - target) : Math.abs(supply - target));
                const label = kind === "short" ? "short" : (kind === "excess" ? "excess" : (supply >= target ? "excess" : "short"));
                return delta > EPS ? `${formatKg(delta)} ${label}${pct}` : `on target${pct}`;
            } // CHANGE

            function planCheckStatusGroups(metrics) {
                const groups = { short: [], good: [], excess: [] };
                for (const metric of metrics) {
                    const ratio = cropCoverageRatio(metric);
                    if (!metric || ratio == null || metric.status === "Missing data" || metric.status === "No demand" || metric.status === "Expired / timing issue") continue;
                    const kind = metric.status === "Short" || ratio < PLAN_CHECK_GOOD_MIN_RATIO ? "short" : (ratio > PLAN_CHECK_GOOD_MAX_RATIO ? "excess" : "good");
                    const cropId = String(metric.crop && metric.crop.id || "");
                    groups[kind].push({
                        type: kind === "short" ? "shortage" : kind,
                        tone: kind === "short" ? "danger" : "success",
                        message: `${cropLabel(metric.crop)} - ${planCheckStatusDeltaText(metric, kind)}`,
                        sourceLabel: "Plan Check",
                        target: { area: "crop", cropId, tab: "basics", section: "timeline" },
                        action: () => selectCropTimelineFromStatus(cropId),
                        metric
                    });
                }
                return groups;
            } // CHANGE

            function createPlanCheckStatusBadge(label, tone, items, chipKind) {
                return createActionablePopoverChip(label, String((items || []).length), tone, items || [], null, { popoverTitle: `${label} crops`, chipKind });
            } // CHANGE

            function selectCropTimelineFromStatus(cropId) {
                selectCropFromAttention(cropId, { scrollTimeline: true, syncPlanCheck: true });
            } // CHANGE

            function topShortageItems() {
                return ((dashboard && dashboard.cropMetrics) || [])
                    .filter(metric => metric && metric.status === "Short" && Number(metric.shortKg) > EPS)
                    .map(metric => {
                        const cropId = String(metric.crop && metric.crop.id || "");
                        return {
                            type: "shortage",
                            tone: "danger",
                            shortKg: Number(metric.shortKg) || 0,
                            message: `${cropLabel(metric.crop)} short ${formatKg(metric.shortKg)}`,
                            sourceLabel: "Plan Check",
                            target: { area: "plan-check", cropId },
                            action: () => selectCropFromAttention(cropId, { highlightPlanCheckRow: true })
                        };
                    });
            } // CHANGE

            function createGroupedShortAttentionChip(shortageItems) {
                const items = Array.isArray(shortageItems) ? shortageItems : [];
                if (!items.length) return null;
                const shortKg = items.reduce((sum, item) => sum + Math.max(0, Number(item && item.shortKg) || 0), 0);
                return createActionablePopoverChip("Short", formatKg(shortKg), "danger", items, null, { popoverTitle: "Short crops", chipKind: "attention-short-group" });
            } // CHANGE

            function createTopWarningsControl(shortageItems) {
                const items = wholePlanWarningItems().concat(Array.isArray(shortageItems) ? shortageItems : []);
                return items.length ? createDiagnosticsControl("All warnings", null, { groupedWarnings: items, tone: "danger" }) : null;
            } // CHANGE

            function buildAttentionItems(chartSummary) {
                const items = [];
                const add = item => { if (items.length < 8 && item) items.push(item); };
                const priceDiagnostics = ((dashboard && dashboard.diagnostics) || []).filter(message => /no matching package price is set/i.test(String(message || ""))); // NEW
                const priceItems = missingPackagePriceItems(); // CHANGE
                if (priceDiagnostics.length) add(createMessagePopoverChip(`Missing package price${priceItems.length === 1 ? "" : "s"}`, "warning", priceItems.length ? priceItems : priceDiagnostics, navigateToMissingPackagePrice, { popoverTitle: "Missing package prices" })); // CHANGE
                for (const metric of ((dashboard && dashboard.cropMetrics) || [])) {
                    const cropDiagnostics = cropValidationResults(metric.crop.id);
                    if (metric.status === "Missing data") add(createValidationAttentionChip(`${cropLabel(metric.crop)} missing data`, "danger", cropDiagnostics, false, () => selectCropFromAttention(metric.crop.id)));
                    else if (cropDiagnostics.length) add(createValidationAttentionChip(`${cropLabel(metric.crop)} checks`, "danger", cropDiagnostics, false, () => selectCropFromAttention(metric.crop.id))); // CHANGE: plain-language UI.
                    else if (metric.status === "Short") add(createChip(`${cropLabel(metric.crop)} short ${formatKg(metric.shortKg)}`, "", "danger", () => selectCropFromAttention(metric.crop.id, { highlightPlanCheckRow: true }), { title: 'Select this crop and show its shortage in Plan Check.' })); // CHANGE
                    else if (metric.status === "Expired / timing issue") add(createChip(`${cropLabel(metric.crop)} timing ${formatKg(metric.shortKg)}`, "", "warning", () => selectCropFromAttention(metric.crop.id, { highlightPlanCheckRow: true }), { title: 'Select this crop and inspect its harvest timing in Plan Check.' })); // CHANGE
                }
                if (chartSummary && chartSummary.expiredKg > EPS) add(createChip(`Expired ${formatKg(chartSummary.expiredKg)}`, "", "warning", null, { title: 'Inspect expired inventory in Plan Check.', primaryTarget: { area: 'plan-check', chipKind: 'expired' }, chipKind: 'attention-expired' })); // CHANGE
                const demandErrors = PlanSchema.validateDemand(plan); // NEW
                if (demandErrors.length) add(createValidationAttentionChip("Demand dates invalid", "danger", demandErrors, true, () => { state.demandExpanded = true; renderDemandStrip(true); })); // CHANGE
                const selfErrors = PlanSchema.validateSelfSufficiency(plan); // NEW
                if (selfErrors.length) add(createValidationAttentionChip("Self Sufficiency needs setup", "danger", selfErrors, true, () => { state.selfSufficiencyExpanded = true; renderSelfSufficiencyStrip(true); })); // CHANGE
                const csaErrors = PlanSchema.validateCsa(plan); // NEW
                if (csaErrors.length) add(createValidationAttentionChip("CSA setup issues", "danger", csaErrors, true, () => { state.csaExpanded = true; renderCsa(true); })); // CHANGE
                if ((dashboard && dashboard.diagnostics || []).length && !items.length) add(createChip("Plan Check has items to review", "", "warning", null, { title: (dashboard.diagnostics || []).join("\n"), primaryTarget: { area: "plan-check", section: "diagnostics" }, chipKind: "plan-check-diagnostics" })); // CHANGE // CHANGE: plain-language UI.
                const shortageItems = topShortageItems(); // CHANGE
                const groupedShort = createGroupedShortAttentionChip(shortageItems); // CHANGE
                if (groupedShort) items.push(groupedShort); // CHANGE
                const warningsControl = createTopWarningsControl(shortageItems); // CHANGE
                if (warningsControl) items.push(warningsControl); // CHANGE
                return items;
            }

            function selectCropFromAttention(cropId, options) {
                if (!setSelectedCropEverywhere(cropId, { expandCropPlan: true, expandPlanCheck: true })) return;
                renderCropList();
                renderSelectedEditor();
                renderCropPlan(false);
                renderPlanCheck();
                if (options && options.scrollTimeline) scrollAndHighlightTarget(editorBox.querySelector(".yp-harvest-timeline-section") || editorBox.querySelector(".yp-harvest-timeline") || editorBox); // CHANGE
                else if (options && options.highlightPlanCheckRow) scrollAndHighlightTarget(findPlanCheckCropRow(cropId)); // CHANGE
                else if (options && options.scrollPlanCheckRow) scrollToPlanCheckCropRow(cropId); // NEW
            } // CHANGE

            const ADD_PACKAGES_UNIT_VALUE = "__trellis_add_packages__"; // CHANGE

            function defaultUnit(crop) {
                const first = PlanMath.packageUnitOptions(crop)[0];
                return first ? String(first.value || "") : "";
            } // CHANGE

            function packageUnitKey(unit) {
                return String(unit || "").trim().toLowerCase();
            } // CHANGE

            function createDefaultPackage(crop) {
                const existing = new Set(((crop && crop.packages) || []).map(pkg => packageUnitKey(pkg && pkg.unit)).filter(Boolean));
                const nextStandard = STANDARD_WEIGHT_PACKAGE_UNITS.find(unit => !existing.has(unit));
                return { unit: nextStandard || "", baseType: nextStandard || "kg", baseQty: 1, price: NaN };
            } // CHANGE

            function packageRowTarget(crop, packageIndex, field) {
                return { area: "crop", cropId: String(crop && crop.id || ""), tab: "packages", field: field || "unit", packageIndex };
            } // CHANGE

            function findPackageRow(target) {
                if (!target || target.area !== "crop" || target.packageIndex === undefined) return null;
                const cropSelector = String(target.cropId || "").replace(/"/g, '\\"');
                const indexSelector = String(target.packageIndex).replace(/"/g, '\\"');
                return editorBox.querySelector(`.yp-package-row[data-crop-id="${cropSelector}"][data-package-index="${indexSelector}"]`);
            } // CHANGE

            function addPackageAndFocusUnit(cropOrId) {
                const crop = typeof cropOrId === "object" ? cropOrId : PlanMath.findCrop(plan, cropOrId);
                if (!crop) return null;
                crop.packages = Array.isArray(crop.packages) ? crop.packages : [];
                crop.packages.push(createDefaultPackage(crop)); // CHANGE
                const packageIndex = crop.packages.length - 1;
                openCropPackages(crop.id);
                const target = packageRowTarget(crop, packageIndex, "unit");
                scrollAndHighlightTarget(findPackageRow(target)); // CHANGE
                activateYearPlanTarget(target, null, null); // CHANGE
                refreshDerived(null, { rebuildSelfSufficiency: true, rebuildDemand: true, rebuildCsa: true }); // CHANGE
                return target;
            } // CHANGE

            function findAddPackageButton() {
                return Array.from(editorBox.querySelectorAll("button")).find(button => button.textContent.trim() === "Add package") || null;
            } // CHANGE

            function openCropPackagesSetup(cropId) {
                openCropPackages(cropId);
                const add = findAddPackageButton();
                if (add && typeof add.focus === "function") add.focus();
                highlightElements(add, "yp-target-highlight");
                scrollToElement(add || editorBox.querySelector("[data-year-plan-packages-section]") || editorBox, "center");
            } // CHANGE: planned-crop package warnings navigate to the corrective Packages action.

            function mkPackageUnitSelect(crop, selectedUnit, width, allowedUnitKeys) {
                const selectedKey = packageUnitKey(selectedUnit);
                const allowed = allowedUnitKeys ? new Set(Array.from(allowedUnitKeys).map(packageUnitKey).filter(Boolean)) : null;
                const options = PlanMath.packageUnitOptions(crop).filter(option => !allowed || allowed.has(packageUnitKey(option && option.value)) || packageUnitKey(option && option.value) === selectedKey); // CHANGE
                const selectedOption = options.find(option => packageUnitKey(option && option.value) === selectedKey);
                const value = selectedOption ? String(selectedOption.value || "") : "";
                const select = mkSelect([], "", width);
                const placeholder = new Option(options.length ? "-- Select package unit --" : "-- Add package unit --", "");
                placeholder.disabled = true;
                select.appendChild(placeholder);
                for (const option of options) select.appendChild(new Option(option.label, option.value));
                const addPackages = new Option("Add packages...", ADD_PACKAGES_UNIT_VALUE);
                addPackages.disabled = !crop;
                select.appendChild(addPackages);
                select.value = value;
                return select;
            } // CHANGE

            function handlePackageUnitSelection(select, cropId, setUnit, refresh) {
                if (select.value === ADD_PACKAGES_UNIT_VALUE) {
                    setUnit("");
                    select.value = "";
                    if (typeof refresh === "function") refresh();
                    if (cropId) addPackageAndFocusUnit(cropId); // CHANGE
                    return;
                }
                setUnit(select.value);
                if (typeof refresh === "function") refresh();
            }

            function demandDestinationKey(kind, destinationId) {
                return `${String(kind || "")}:${String(destinationId || "")}`;
            } // CHANGE

            function demandDestinationPickerKey(kind, destinationId) {
                return `package-picker:${demandDestinationKey(kind, destinationId)}`;
            } // CHANGE

            function demandDestinationRows(kind, destinationId) {
                if (kind === "demand") return (plan.demands || []).filter(line => String(line && line.channelId || "") === String(destinationId || ""));
                if (kind === "self") return (plan.selfSufficiency && plan.selfSufficiency.lines) || [];
                if (kind === "csa") return (plan.csa && plan.csa.components) || [];
                return [];
            } // CHANGE

            function rowCropId(row) {
                return String(row && row.cropId || "");
            } // CHANGE

            function rowUnit(row) {
                return String(row && row.unit || "");
            } // CHANGE

            function usedPackageKeysForDestination(kind, destinationId, cropId, currentRow) {
                const keys = new Set();
                for (const row of demandDestinationRows(kind, destinationId)) {
                    if (row === currentRow || rowCropId(row) !== String(cropId || "")) continue;
                    const key = packageUnitKey(rowUnit(row));
                    if (key) keys.add(key);
                }
                return keys;
            } // CHANGE

            function firstUnusedPackageUnit(crop, kind, destinationId, currentRow) {
                const used = usedPackageKeysForDestination(kind, destinationId, crop && crop.id, currentRow);
                const option = PlanMath.packageUnitOptions(crop).find(item => !used.has(packageUnitKey(item && item.value)));
                return option ? String(option.value || "") : "";
            } // CHANGE

            function allowedPackageKeysForRow(crop, selectedUnit, kind, destinationId, currentRow) {
                const selectedKey = packageUnitKey(selectedUnit);
                const used = usedPackageKeysForDestination(kind, destinationId, crop && crop.id, currentRow);
                const keys = new Set();
                for (const option of PlanMath.packageUnitOptions(crop)) {
                    const key = packageUnitKey(option && option.value);
                    if (!key) continue;
                    if (!used.has(key) || key === selectedKey) keys.add(key);
                }
                return keys;
            } // CHANGE

            function packageCoverageForDestination(kind, destinationId) {
                const included = new Map();
                for (const row of demandDestinationRows(kind, destinationId)) {
                    const cropId = rowCropId(row);
                    const key = packageUnitKey(rowUnit(row));
                    if (!cropId || !key) continue;
                    if (!included.has(cropId)) included.set(cropId, new Set());
                    included.get(cropId).add(key);
                }
                const cropStats = [];
                for (const crop of (plan.crops || [])) {
                    const packages = PlanMath.packageUnitOptions(crop);
                    const used = included.get(String(crop && crop.id || "")) || new Set();
                    const missing = packages.filter(option => !used.has(packageUnitKey(option && option.value)));
                    const present = packages.filter(option => used.has(packageUnitKey(option && option.value)));
                    cropStats.push({ crop, packages, missing, present });
                }
                return cropStats;
            } // CHANGE

            function packageTransferKey(cropId, unit) {
                const cropKey = String(cropId || "");
                const unitKey = packageUnitKey(unit);
                return cropKey && unitKey ? `${cropKey}::${unitKey}` : "";
            } // CHANGE

            function packageTransferCoverage(kind, destinationId) {
                const crops = (plan.crops || []).slice().sort((a, b) => cropLabel(a).localeCompare(cropLabel(b)));
                const packageByKey = new Map();
                const includedRows = [];
                const rows = demandDestinationRows(kind, destinationId);
                for (const [rowIndex, row] of rows.entries()) {
                    const crop = PlanMath.findCrop(plan, rowCropId(row));
                    if (!crop) continue;
                    const unitKey = packageUnitKey(rowUnit(row));
                    if (!unitKey) continue;
                    const option = PlanMath.packageUnitOptions(crop).find(item => packageUnitKey(item && item.value) === unitKey);
                    if (!option) continue;
                    const cropId = String(crop.id || "");
                    const itemKey = packageTransferKey(cropId, option.value);
                    includedRows.push({
                        id: `row:${rowIndex}`,
                        key: itemKey,
                        crop,
                        cropId,
                        unit: String(option.value || ""),
                        label: String(option.label || option.value || ""),
                        row,
                        duplicate: false
                    });
                }
                const seenIncluded = new Set();
                for (const entry of includedRows) {
                    entry.duplicate = seenIncluded.has(entry.key);
                    seenIncluded.add(entry.key);
                }
                for (const crop of crops) {
                    const cropId = String(crop && crop.id || "");
                    for (const option of PlanMath.packageUnitOptions(crop)) {
                        const key = packageTransferKey(cropId, option && option.value);
                        if (!key || packageByKey.has(key)) continue;
                        packageByKey.set(key, {
                            key,
                            crop,
                            cropId,
                            unit: String(option && option.value || ""),
                            label: String(option && option.label || option && option.value || "")
                        });
                    }
                }
                return { crops, packageByKey, includedRows, totalPackages: packageByKey.size };
            } // CHANGE

            function removePackageTransferRows(kind, destinationId, rowsToRemove) {
                const removeSet = new Set(rowsToRemove || []);
                if (!removeSet.size) return;
                if (kind === "demand") {
                    plan.demands = (plan.demands || []).filter(line => {
                        if (!removeSet.has(line)) return true;
                        state.collapsedDemandLineIds.delete(String(line && line.id || ""));
                        return false;
                    });
                    state.collapsedDemandChannelIds.delete(String(destinationId || ""));
                } else if (kind === "self") {
                    plan.selfSufficiency = plan.selfSufficiency || { adults: 0, children: 0, nutritionMultiplier: 1, lines: [] };
                    plan.selfSufficiency.lines = (plan.selfSufficiency.lines || []).filter(line => {
                        if (!removeSet.has(line)) return true;
                        state.collapsedSelfSufficiencyLineIds.delete(String(line && line.id || ""));
                        return false;
                    });
                } else if (kind === "csa") {
                    plan.csa = plan.csa || { enabled: false, boxesPerWeek: 0, start: "", end: "", salePricePerBox: null, salePriceMode: "auto", components: [] };
                    plan.csa.components = (plan.csa.components || []).filter(component => !removeSet.has(component));
                }
            } // CHANGE

            function packageLinkedRows(crop, pkg) { // CHANGE
                const cropId = String(crop && crop.id || ""); // CHANGE
                const unitKey = packageUnitKey(pkg && pkg.unit); // CHANGE
                if (!cropId || !unitKey) return []; // CHANGE
                const rows = []; // CHANGE
                for (const line of (plan.demands || [])) { // CHANGE
                    if (rowCropId(line) === cropId && packageUnitKey(rowUnit(line)) === unitKey) rows.push({ kind: "demand", row: line }); // CHANGE
                } // CHANGE
                for (const line of ((plan.selfSufficiency && plan.selfSufficiency.lines) || [])) { // CHANGE
                    if (rowCropId(line) === cropId && packageUnitKey(rowUnit(line)) === unitKey) rows.push({ kind: "self", row: line }); // CHANGE
                } // CHANGE
                for (const [componentIndex, component] of ((plan.csa && plan.csa.components) || []).entries()) { // CHANGE
                    if (rowCropId(component) === cropId && packageUnitKey(rowUnit(component)) === unitKey) rows.push({ kind: "csa", row: component, componentIndex }); // CHANGE
                } // CHANGE
                return rows; // CHANGE
            } // CHANGE

            function packageLinkedRowLabel(entry) { // CHANGE
                const row = entry && entry.row || {}; // CHANGE
                const crop = PlanMath.findCrop(plan, rowCropId(row)); // CHANGE
                const qty = `${formatCompactNumber(row.qty)} ${row.unit || "No unit"}`; // CHANGE
                const from = YearPlanDashboard.formatYmd(row.from || row.start || (entry.kind === "csa" && plan.csa && plan.csa.start) || "") || "?"; // CHANGE
                const to = YearPlanDashboard.formatYmd(row.to || row.end || (entry.kind === "csa" && plan.csa && plan.csa.end) || "") || "?"; // CHANGE
                if (entry.kind === "demand") { // CHANGE
                    const channel = (plan.demandChannels || []).find(item => String(item && item.id || "") === String(row.channelId || "")); // CHANGE
                    return `Demand - ${String(channel && channel.label || row.channelId || "Channel")}: ${cropLabel(crop)} ${qty} / ${demandFrequencyLabel(row.frequency, row.everyN)} (${from}-${to})`; // CHANGE
                } // CHANGE
                if (entry.kind === "self") return `Self-use - ${cropLabel(crop)} ${qty} / ${demandFrequencyLabel(row.frequency, row.everyN)} (${from}-${to})`; // CHANGE
                return `CSA component ${Number(entry.componentIndex) + 1} - ${cropLabel(crop)} ${qty} (${from}-${to})`; // CHANGE
            } // CHANGE

            function cropLinkedRows(crops) { // CHANGE
                const cropList = (Array.isArray(crops) ? crops : [crops]).filter(Boolean); // CHANGE
                const cropById = new Map(cropList.map(crop => [String(crop && crop.id || ""), crop]).filter(entry => entry[0])); // CHANGE
                const groups = cropList.map(crop => ({ crop, rows: [] })).filter(group => String(group.crop && group.crop.id || "")); // CHANGE
                const groupByCropId = new Map(groups.map(group => [String(group.crop && group.crop.id || ""), group])); // CHANGE
                for (const line of (plan.demands || [])) { // CHANGE
                    const group = groupByCropId.get(rowCropId(line)); // CHANGE
                    if (group) group.rows.push({ kind: "demand", row: line }); // CHANGE
                } // CHANGE
                for (const line of ((plan.selfSufficiency && plan.selfSufficiency.lines) || [])) { // CHANGE
                    const group = groupByCropId.get(rowCropId(line)); // CHANGE
                    if (group) group.rows.push({ kind: "self", row: line }); // CHANGE
                } // CHANGE
                for (const [componentIndex, component] of ((plan.csa && plan.csa.components) || []).entries()) { // CHANGE
                    const group = groupByCropId.get(rowCropId(component)); // CHANGE
                    if (group) group.rows.push({ kind: "csa", row: component, componentIndex }); // CHANGE
                } // CHANGE
                return groups.filter(group => cropById.has(String(group.crop && group.crop.id || "")) && group.rows.length); // CHANGE
            } // CHANGE

            function cropLinkedRowLabel(entry) { // CHANGE
                const row = entry && entry.row || {}; // CHANGE
                const qty = `${formatCompactNumber(row.qty)} ${row.unit || "No unit"}`; // CHANGE
                const from = YearPlanDashboard.formatYmd(row.from || row.start || (entry.kind === "csa" && plan.csa && plan.csa.start) || "") || "?"; // CHANGE
                const to = YearPlanDashboard.formatYmd(row.to || row.end || (entry.kind === "csa" && plan.csa && plan.csa.end) || "") || "?"; // CHANGE
                if (entry.kind === "demand") { // CHANGE
                    const channel = (plan.demandChannels || []).find(item => String(item && item.id || "") === String(row.channelId || "")); // CHANGE
                    return `${String(channel && channel.label || row.channelId || "Channel")}: ${qty} / ${demandFrequencyLabel(row.frequency, row.everyN)} (${from}-${to})`; // CHANGE
                } // CHANGE
                if (entry.kind === "self") return `Self-use: ${qty} / ${demandFrequencyLabel(row.frequency, row.everyN)} (${from}-${to})`; // CHANGE
                return `CSA component ${Number(entry.componentIndex) + 1}: ${qty} (${from}-${to})`; // CHANGE
            } // CHANGE

            function cropDeletionConfirmMessage(crops, groups) { // CHANGE
                const cropList = (Array.isArray(crops) ? crops : [crops]).filter(Boolean); // CHANGE
                const title = cropList.length === 1 ? `Remove ${cropLabel(cropList[0])} from this year plan?` : `Remove ${cropList.length} crops from this year plan?`; // CHANGE
                const lines = []; // CHANGE
                for (const group of (groups || [])) { // CHANGE
                    lines.push(`- ${cropLabel(group.crop)}`); // CHANGE
                    for (const row of group.rows || []) lines.push(`  - ${cropLinkedRowLabel(row)}`); // CHANGE
                } // CHANGE
                return `${title}\n\nThe following linked rows will also be deleted:\n${lines.join("\n")}\n\nContinue?`; // CHANGE
            } // CHANGE

            function confirmCropRemoval(crops) { // CHANGE
                const cropList = (Array.isArray(crops) ? crops : [crops]).filter(Boolean); // CHANGE
                const groups = cropLinkedRows(cropList); // CHANGE
                return !groups.length || confirm(cropDeletionConfirmMessage(cropList, groups)); // CHANGE
            } // CHANGE

            function packageDeletionConfirmMessage(crop, pkg, linkedRows) { // CHANGE
                const unit = String(pkg && pkg.unit || "package").trim() || "package"; // CHANGE
                const lines = (linkedRows || []).map(entry => `- ${packageLinkedRowLabel(entry)}`).join("\n"); // CHANGE
                return `Remove package "${unit}" from ${cropLabel(crop)}?\n\nThe following linked rows will also be deleted:\n${lines}\n\nContinue?`; // CHANGE
            } // CHANGE

            function removeLinkedPackageRows(linkedRows) { // CHANGE
                const demandRows = new Set((linkedRows || []).filter(entry => entry.kind === "demand").map(entry => entry.row)); // CHANGE
                const selfRows = new Set((linkedRows || []).filter(entry => entry.kind === "self").map(entry => entry.row)); // CHANGE
                const csaRows = new Set((linkedRows || []).filter(entry => entry.kind === "csa").map(entry => entry.row)); // CHANGE
                if (demandRows.size) { // CHANGE
                    plan.demands = (plan.demands || []).filter(line => { // CHANGE
                        if (!demandRows.has(line)) return true; // CHANGE
                        state.collapsedDemandLineIds.delete(String(line && line.id || "")); // CHANGE
                        return false; // CHANGE
                    }); // CHANGE
                } // CHANGE
                if (selfRows.size && plan.selfSufficiency) { // CHANGE
                    plan.selfSufficiency.lines = ((plan.selfSufficiency && plan.selfSufficiency.lines) || []).filter(line => { // CHANGE
                        if (!selfRows.has(line)) return true; // CHANGE
                        state.collapsedSelfSufficiencyLineIds.delete(String(line && line.id || "")); // CHANGE
                        return false; // CHANGE
                    }); // CHANGE
                } // CHANGE
                if (csaRows.size && plan.csa) plan.csa.components = ((plan.csa && plan.csa.components) || []).filter(component => !csaRows.has(component)); // CHANGE
            } // CHANGE

            function removePackageAndLinkedRows(crop, pkg) { // CHANGE
                const linkedRows = packageLinkedRows(crop, pkg); // CHANGE
                if (linkedRows.length && !confirm(packageDeletionConfirmMessage(crop, pkg, linkedRows))) return false; // CHANGE
                crop.packages = (crop.packages || []).filter(item => item !== pkg); // CHANGE
                removeLinkedPackageRows(linkedRows); // CHANGE
                return true; // CHANGE
            } // CHANGE

            function applyPackageTransferChanges(kind, destinationId, addedPackages, removedRows, callbacks) {
                removePackageTransferRows(kind, destinationId, removedRows);
                if (kind === "demand") {
                    if (!(plan.demandChannels || []).some(channel => String(channel.id) === String(destinationId))) return;
                    for (const selection of (addedPackages || [])) {
                        const line = createDemandLine(destinationId, selection);
                        plan.demands.push(line);
                        state.collapsedDemandLineIds.delete(String(line.id || ""));
                    }
                    state.collapsedDemandChannelIds.delete(String(destinationId || ""));
                    saveCollapsePreferences();
                    refreshDerived(null, { rebuildDemand: true });
                } else if (kind === "self") {
                    plan.selfSufficiency = plan.selfSufficiency || { adults: 0, children: 0, nutritionMultiplier: 1, lines: [] };
                    plan.selfSufficiency.lines = Array.isArray(plan.selfSufficiency.lines) ? plan.selfSufficiency.lines : [];
                    for (const selection of (addedPackages || [])) {
                        const line = createSelfSufficiencyLine(selection);
                        plan.selfSufficiency.lines.push(line);
                        state.collapsedSelfSufficiencyLineIds.delete(String(line.id || ""));
                    }
                    state.selfSufficiencyExpanded = true;
                    saveCollapsePreferences();
                    refreshDerived(null, { rebuildSelfSufficiency: true });
                } else if (kind === "csa") {
                    plan.csa = plan.csa || { enabled: false, boxesPerWeek: 0, start: "", end: "", salePricePerBox: null, salePriceMode: "auto", components: [] };
                    plan.csa.components = Array.isArray(plan.csa.components) ? plan.csa.components : [];
                    for (const selection of (addedPackages || [])) plan.csa.components.push(createCsaComponent(selection));
                    state.csaExpanded = true;
                    if (callbacks && typeof callbacks.renderRows === "function") callbacks.renderRows();
                    if (callbacks && typeof callbacks.refreshSummary === "function") callbacks.refreshSummary();
                    refreshDerived(null, { rebuildCsa: true });
                }
            } // CHANGE

            function openPackageTransferPicker(config) {
                const quickstartCapture = graph.__trellisQuickstart?.capture(); // NEW: picker cancellation never emits a success.
                const settings = config || {};
                const kind = String(settings.kind || "");
                const destinationId = String(settings.destinationId || "");
                const coverage = packageTransferCoverage(kind, destinationId);
                const addedKeys = new Set();
                const removedRowIds = new Set();
                const originalByRowId = new Map(coverage.includedRows.map(entry => [entry.id, entry]));
                let query = "";
                let discardWarned = false;
                let editBlocked = false;
                let closed = false;

                const layer = document.createElement("div");
                layer.className = "yp-picker-layer";
                layer.dataset.yearPlanPicker = demandDestinationPickerKey(kind, destinationId);
                const dialog = document.createElement("div");
                dialog.className = "yp-picker-dialog yp-package-transfer-dialog";
                dialog.setAttribute("role", "dialog");
                dialog.setAttribute("aria-modal", "true");
                const head = document.createElement("div");
                head.className = "yp-picker-head";
                head.dataset.trellisSurface = "header"; // NEW: shared picker heading.
                const title = document.createElement("div");
                title.className = "yp-picker-title";
                title.textContent = settings.title || "Manage packages";
                const close = mkBtn("Close", "close"); // CHANGE: picker dismissal uses the shared red outline.
                head.appendChild(title);
                head.appendChild(close);
                const bodyEl = document.createElement("div");
                bodyEl.className = "yp-picker-body";
                const search = mkInput("search", "", 0);
                search.className = "yp-picker-search";
                search.placeholder = "Search";
                const summary = document.createElement("div");
                summary.className = "yp-package-transfer-summary";
                const panes = document.createElement("div");
                panes.className = "yp-package-transfer-panes";
                const availablePane = document.createElement("section");
                availablePane.className = "yp-package-transfer-pane";
                availablePane.dataset.trellisSurface = "inset"; // NEW: shared surface hierarchy.
                const includedPane = document.createElement("section");
                includedPane.className = "yp-package-transfer-pane";
                includedPane.dataset.trellisSurface = "inset"; // NEW: shared surface hierarchy.
                bodyEl.appendChild(search);
                bodyEl.appendChild(summary);
                bodyEl.appendChild(panes);
                panes.appendChild(availablePane);
                panes.appendChild(includedPane);
                const foot = document.createElement("div");
                foot.className = "yp-picker-foot";
                const status = document.createElement("div");
                status.className = "yp-picker-status";
                const warning = document.createElement("div");
                warning.className = "yp-picker-warning";
                const actions = document.createElement("div");
                actions.className = "yp-row";
                const cancel = mkBtn("Cancel", "close"); // CHANGE: picker cancellation uses the dismissal variant.
                const apply = mkBtn("Apply changes", "add");
                dialog.dataset.quickstartSurface = 'package-picker'; dialog.dataset.quickstartGarden = String(moduleCell.id); dialog.dataset.quickstartYear = String(currentYear); // CHANGE
                dialog.dataset.quickstartParentSession = card.dataset.quickstartSession; // NEW: semantic guide targets retain native behavior.
                apply.setAttribute('data-trellis-quickstart', 'plan-package-apply'); // NEW
                actions.appendChild(cancel);
                actions.appendChild(apply);
                foot.appendChild(status);
                foot.appendChild(warning);
                foot.appendChild(actions);
                dialog.appendChild(head);
                dialog.appendChild(bodyEl);
                dialog.appendChild(foot);
                layer.appendChild(dialog);
                card.appendChild(layer);

                function hasPendingChanges() {
                    return addedKeys.size + removedRowIds.size > 0;
                }

                function activeIncludedEntries() {
                    const entries = coverage.includedRows.filter(entry => !removedRowIds.has(entry.id));
                    for (const key of addedKeys) {
                        const item = coverage.packageByKey.get(key);
                        if (!item) continue;
                        entries.push({ ...item, id: `add:${key}`, row: null, pendingAdd: true, duplicate: false });
                    }
                    return entries;
                }

                function activePackageKeys() {
                    return new Set(activeIncludedEntries().map(entry => entry.key));
                }

                function removedEntries() {
                    return Array.from(removedRowIds).map(id => originalByRowId.get(id)).filter(Boolean);
                }

                function availableEntries() {
                    const active = activePackageKeys();
                    const removedByKey = new Set(removedEntries().map(entry => entry.key));
                    const entries = removedEntries().map(entry => ({ ...entry, pendingRemove: true }));
                    for (const item of coverage.packageByKey.values()) {
                        if (active.has(item.key) || removedByKey.has(item.key)) continue;
                        entries.push({ ...item, id: `pkg:${item.key}` });
                    }
                    return entries.sort((a, b) => cropLabel(a.crop).localeCompare(cropLabel(b.crop)) || String(a.label || "").localeCompare(String(b.label || "")));
                }

                function entryMatches(entry) {
                    if (!query) return true;
                    const text = `${cropLabel(entry && entry.crop)} ${entry && entry.label || ""} ${entry && entry.meta || ""}`.toLocaleLowerCase();
                    return text.indexOf(query.toLocaleLowerCase()) >= 0;
                }

                function groupEntries(entries) {
                    const groups = [];
                    const byCrop = new Map();
                    for (const crop of coverage.crops) {
                        const cropId = String(crop && crop.id || "");
                        byCrop.set(cropId, { crop, entries: [] });
                    }
                    for (const entry of entries) {
                        const cropId = String(entry && entry.cropId || "");
                        if (!byCrop.has(cropId)) byCrop.set(cropId, { crop: entry.crop, entries: [] });
                        byCrop.get(cropId).entries.push(entry);
                    }
                    for (const group of byCrop.values()) {
                        const visible = group.entries.filter(entryMatches);
                        if (visible.length) groups.push({ crop: group.crop, entries: visible });
                    }
                    return groups;
                }

                function packageCountLabel(count, total) {
                    return `${count}/${total} package${total === 1 ? "" : "s"}`;
                }

                function setRowAction(entry, side) {
                    if (side === "available") {
                        if (entry.pendingRemove) removedRowIds.delete(entry.id);
                        else addedKeys.add(entry.key);
                    } else if (entry.pendingAdd) {
                        addedKeys.delete(entry.key);
                    } else {
                        removedRowIds.add(entry.id);
                    }
                    discardWarned = false;
                    editBlocked = false;
                    render();
                }

                function renderPane(host, label, countText, actionLabel, entries, side, emptyText) {
                    host.innerHTML = "";
                    const headEl = document.createElement("div");
                    headEl.className = "yp-package-transfer-pane-head";
                    headEl.dataset.trellisSurface = "header"; // NEW: shared picker heading.
                    const titleEl = document.createElement("div");
                    titleEl.textContent = `${label} ${countText}`;
                    const all = mkBtn(actionLabel, side === "available" ? "add" : "danger");
                    const groups = groupEntries(entries);
                    all.disabled = !groups.some(group => group.entries.length);
                    all.title = all.disabled ? "No visible packages to change." : side === "available" ? "Stage all visible packages for addition; Apply changes to update the plan." : "Stage all visible packages for removal; Apply changes to update the plan."; // CHANGE
                    all.addEventListener("click", () => {
                        for (const group of groups) for (const entry of group.entries) setRowAction(entry, side);
                    });
                    headEl.appendChild(titleEl);
                    headEl.appendChild(all);
                    const list = document.createElement("div");
                    list.className = "yp-package-transfer-list";
                    host.appendChild(headEl);
                    host.appendChild(list);
                    if (!groups.length) {
                        const empty = document.createElement("div");
                        empty.className = "yp-package-transfer-empty";
                        empty.textContent = emptyText;
                        list.appendChild(empty);
                        return;
                    }
                    for (const group of groups) {
                        const cropHead = document.createElement("div");
                        cropHead.className = "yp-package-transfer-crop";
                        const cropName = document.createElement("div");
                        cropName.textContent = cropLabel(group.crop);
                        const cropCount = document.createElement("div");
                        cropCount.textContent = `${group.entries.length}`;
                        cropHead.appendChild(cropName);
                        cropHead.appendChild(cropCount);
                        list.appendChild(cropHead);
                        for (const entry of group.entries) {
                            const row = document.createElement("div");
                            row.className = "yp-package-transfer-row";
                            row.dataset.transferPackageKey = String(entry.key || "");
                            row.dataset.pending = entry.pendingAdd || entry.pendingRemove ? "true" : "false";
                            const labelEl = document.createElement("div");
                            labelEl.className = "yp-package-transfer-label";
                            labelEl.textContent = entry.label || "";
                            const controls = document.createElement("div");
                            controls.className = "yp-row";
                            if (entry.duplicate || entry.pendingAdd || entry.pendingRemove) {
                                const meta = document.createElement("span");
                                meta.className = "yp-package-transfer-meta";
                                meta.textContent = entry.pendingAdd ? "Will add" : (entry.pendingRemove ? "Undo remove" : "Duplicate row");
                                controls.appendChild(meta);
                            }
                            const action = mkBtn(side === "available" ? "Add" : "Remove", side === "available" ? "add" : "danger", side === 'available' ? 'Stage this package for addition; Apply changes to update the plan.' : 'Stage this package for removal; Apply changes to update the plan.'); // CHANGE: explicit action tooltip.
                            if (side === "available") action.setAttribute("data-trellis-quickstart", "plan-package-add"); // NEW
                            action.addEventListener("click", () => setRowAction(entry, side));
                            controls.appendChild(action);
                            row.appendChild(labelEl);
                            row.appendChild(controls);
                            list.appendChild(row);
                        }
                    }
                }

                function renderNeedsPackages() {
                    const crops = coverage.crops.filter(crop => !PlanMath.packageUnitOptions(crop).length && (!query || cropLabel(crop).toLocaleLowerCase().indexOf(query.toLocaleLowerCase()) >= 0));
                    if (!crops.length) return [];
                    return crops.map(crop => ({
                        key: `needs:${String(crop && crop.id || "")}`,
                        crop,
                        cropId: String(crop && crop.id || ""),
                        label: "No packages",
                        editOnly: true
                    }));
                }

                function renderAvailableWithNeeds() {
                    const entries = availableEntries();
                    const needs = renderNeedsPackages();
                    renderPane(availablePane, "Available", packageCountLabel(Math.max(0, coverage.totalPackages - activePackageKeys().size), coverage.totalPackages), "Add all visible", entries, "available", query ? "No available matches." : "No available packages.");
                    if (!needs.length) return;
                    const list = availablePane.querySelector(".yp-package-transfer-list");
                    const cropHead = document.createElement("div");
                    cropHead.className = "yp-package-transfer-crop";
                    cropHead.textContent = "Needs packages";
                    list.appendChild(cropHead);
                    for (const entry of needs) {
                        const row = document.createElement("div");
                        row.className = "yp-package-transfer-row";
                        const labelEl = document.createElement("div");
                        labelEl.className = "yp-package-transfer-label";
                        labelEl.textContent = cropLabel(entry.crop);
                        const controls = document.createElement("div");
                        controls.className = "yp-row";
                        const meta = document.createElement("span");
                        meta.className = "yp-package-transfer-meta";
                        meta.textContent = "0 packages";
                        const edit = mkBtn("Edit packages", "neutral", "Open this crop's package definitions."); // CHANGE: explicit action tooltip.
                        edit.addEventListener("click", () => {
                            if (hasPendingChanges()) {
                                editBlocked = true;
                                warning.style.color = "var(--yp-danger)"; // CHANGE: pending edits block this action.
                                warning.textContent = "Apply or cancel pending changes before editing packages.";
                                return;
                            }
                            closePicker(true);
                            openCropPackages(entry.cropId);
                        });
                        controls.appendChild(meta);
                        controls.appendChild(edit);
                        row.appendChild(labelEl);
                        row.appendChild(controls);
                        list.appendChild(row);
                    }
                }

                function render() {
                    const included = activeIncludedEntries();
                    const includedUnique = activePackageKeys().size;
                    summary.innerHTML = "";
                    for (const text of [
                        `Total ${coverage.totalPackages} package${coverage.totalPackages === 1 ? "" : "s"}`,
                        `Included ${includedUnique}`,
                        `Available ${Math.max(0, coverage.totalPackages - includedUnique)}`
                    ]) {
                        const item = document.createElement("span");
                        item.textContent = text;
                        summary.appendChild(item);
                    }
                    renderAvailableWithNeeds();
                    renderPane(includedPane, "Included", packageCountLabel(includedUnique, coverage.totalPackages), "Remove all visible", included, "included", query ? "No included matches." : "No included packages.");
                    const addCount = addedKeys.size;
                    const removeCount = removedRowIds.size;
                    status.textContent = hasPendingChanges() ? `Add ${addCount}, remove ${removeCount}` : "No pending changes";
                    if (!editBlocked) warning.textContent = "";
                const selected = apply.disabled && hasPendingChanges() ? graph.__trellisQuickstart?.captureTask?.('inspect:selection', dialog) : null;
                    apply.disabled = !hasPendingChanges();
                    apply.title = apply.disabled ? "Stage a package addition or removal before applying." : "Apply the staged package additions and removals to the plan."; // CHANGE
                if (selected) graph.__trellisQuickstart.completeTask(selected);
                }

                function closePicker(force) {
                    if (closed) return;
                    if (!force && hasPendingChanges() && !discardWarned) {
                        discardWarned = true;
                        warning.style.color = ""; // CHANGE: discard confirmation is an advisory.
                        warning.textContent = "Pending changes will be lost. Close again to discard.";
                        return;
                    }
                    closed = true;
                    window.removeEventListener("keydown", onKeyDown, true);
                    if (layer.parentNode) layer.parentNode.removeChild(layer);
                }

                function onKeyDown(event) {
                    if (event.key === "Escape") {
                        event.preventDefault();
                        event.stopPropagation();
                        closePicker(false);
                    }
                }

                search.addEventListener("input", () => { query = search.value.trim(); render(); });
                apply.addEventListener("click", () => {
                    if (!hasPendingChanges()) return;
                    const added = Array.from(addedKeys).map(key => coverage.packageByKey.get(key)).filter(Boolean);
                    const removed = Array.from(removedRowIds).map(id => originalByRowId.get(id)).filter(Boolean).map(entry => entry.row);
                    closePicker(true);
                    applyPackageTransferChanges(kind, destinationId, added, removed, settings); // CHANGE
                    graph.__trellisQuickstart?.recordPlanAction?.('packages-applied', quickstartCapture); // NEW
                    if (added.length && ['self', 'demand'].includes(kind) && quickstartCapture?.demandRoute === (kind === 'self' ? 'self' : 'sales')) graph.__trellisQuickstart?.recordPlanAction?.('demand-added', quickstartCapture); // NEW
                });
                cancel.addEventListener("click", () => closePicker(false));
                close.addEventListener("click", () => closePicker(false));
                layer.addEventListener("click", event => { if (event.target === layer) closePicker(false); });
                window.addEventListener("keydown", onKeyDown, true);
                render();
                setTimeout(() => search.focus(), 0);
                return { close: () => closePicker(true), layer };
            } // CHANGE

            function removePlanCropAndLinkedRows(crop) { // CHANGE
                const cropId = String(crop && crop.id || ""); // CHANGE
                if (!cropId) return -1; // CHANGE
                const index = (plan.crops || []).indexOf(crop); // CHANGE
                if (index < 0) return -1; // CHANGE: only actual deletions record an applied action or remove linked rows.
                const removedDemandLineIds = (plan.demands || []).filter(line => String(line && line.cropId || "") === cropId).map(line => String(line && line.id || "")); // CHANGE
                const removedSelfLineIds = ((plan.selfSufficiency && plan.selfSufficiency.lines) || []).filter(line => String(line && line.cropId || "") === cropId).map(line => String(line && line.id || "")); // CHANGE
                plan.crops = (plan.crops || []).filter(item => item !== crop); // CHANGE
                if (plan.selfSufficiency && Array.isArray(plan.selfSufficiency.lines)) plan.selfSufficiency.lines = plan.selfSufficiency.lines.filter(line => String(line && line.cropId || "") !== cropId); // CHANGE
                plan.demands = (plan.demands || []).filter(line => String(line && line.cropId || "") !== cropId); // CHANGE
                for (const lineId of removedDemandLineIds) state.collapsedDemandLineIds.delete(lineId); // CHANGE
                for (const lineId of removedSelfLineIds) state.collapsedSelfSufficiencyLineIds.delete(lineId); // CHANGE
                if (plan.csa && Array.isArray(plan.csa.components)) plan.csa.components = plan.csa.components.filter(component => String(component && component.cropId || "") !== cropId); // CHANGE
                const history = getCropChangeHistory(moduleCell, currentYear); // CHANGE
                history.addedCropIds.delete(cropId); // CHANGE: the latest action replaces Added, including individual deletion.
                history.removedIdentityKeys.add(PlanSchema.getCropIdentityKey(crop)); // CHANGE: the deleted row is represented by its Available catalog identity.
                return index; // CHANGE
            } // CHANGE

            function cropCoverageLabel(stat) {
                const crop = stat && stat.crop;
                const packages = (stat && stat.packages) || [];
                const missing = (stat && stat.missing) || [];
                if (!packages.length) return `${cropLabel(crop)} (0)`;
                if (!missing.length) return `${cropLabel(crop)} (${packages.length})`;
                return `${cropLabel(crop)} (${missing.length} missing, ${packages.length - missing.length} included)`;
            } // CHANGE

            function handleCropSelectPackageNavigation(select, currentCropId) {
                const nextCrop = PlanMath.findCrop(plan, select && select.value);
                if (!nextCrop || PlanMath.packageUnitOptions(nextCrop).length) return nextCrop;
                select.value = String(currentCropId || "");
                addPackageAndFocusUnit(nextCrop); // CHANGE: choosing a no-package crop is a navigation/repair action, not a row crop change.
                return null;
            } // CHANGE

            function mkCropSelectForDestination(kind, destinationId, selectedCropId, currentRow, width) {
                const stats = packageCoverageForDestination(kind, destinationId).slice().sort((a, b) => cropLabel(a.crop).localeCompare(cropLabel(b.crop)));
                const select = mkSelect([], "", width);
                const groups = [
                    { label: "Missing packages", items: stats.filter(item => item.missing.length) },
                    { label: "All packages included", items: stats.filter(item => item.packages.length && !item.missing.length) },
                    { label: "Needs packages", items: stats.filter(item => !item.packages.length) }
                ];
                for (const groupDef of groups) {
                    if (!groupDef.items.length) continue;
                    const group = document.createElement("optgroup");
                    group.label = groupDef.label;
                    for (const stat of groupDef.items) {
                        const cropId = String(stat.crop && stat.crop.id || "");
                        const option = new Option(cropCoverageLabel(stat), cropId);
                        option.disabled = cropId !== String(selectedCropId || "") && stat.packages.length && !firstUnusedPackageUnit(stat.crop, kind, destinationId, currentRow);
                        group.appendChild(option);
                    }
                    select.appendChild(group);
                }
                ensureSelectOption(select, selectedCropId, `${selectedCropId || "Missing crop"} (unavailable)`);
                select.value = String(selectedCropId || "");
                return select;
            } // CHANGE

            function ensureSelectOption(select, value, label) {
                const desired = String(value ?? "");
                if (!desired || Array.from(select.options).some(option => String(option.value) === desired)) return;
                select.appendChild(new Option(label || `${desired} (unavailable)`, desired));
            }

            function setYearPlanField(control, field, metadata) {
                if (!control) return control;
                control.dataset.yearPlanField = String(field || "");
                const data = metadata || {};
                if (data.cropId !== undefined) control.dataset.cropId = String(data.cropId);
                if (data.packageIndex !== undefined) control.dataset.packageIndex = String(data.packageIndex);
                if (data.componentIndex !== undefined) control.dataset.csaComponentIndex = String(data.componentIndex);
                if (data.channelId !== undefined) control.dataset.yearPlanDemandChannelId = String(data.channelId);
                if (data.lineId !== undefined) control.dataset.yearPlanDemandLineId = String(data.lineId);
                if (data.selfLineId !== undefined) control.dataset.yearPlanSelfLineId = String(data.selfLineId); // NEW
                if (data.selfLineIndex !== undefined) control.dataset.yearPlanSelfLineIndex = String(data.selfLineIndex); // NEW
                return control;
            }

            function hasActualHarvestForCrop(crop) {
                const derived = runtime && runtime.derivedByCropId && runtime.derivedByCropId.get(String(crop && crop.id || ""));
                return !!derived && PlanMath.hasYmd(derived.existingHarvestStart) && PlanMath.hasYmd(derived.existingHarvestEnd); // CHANGE: planting-date availability is independent of yield.
            }

            function hasSowingWindowEstimateForCrop(crop) {
                return PlanRuntimeService.hasEstimatedHarvestWindow(crop);
            }

            function harvestWindowSourceOptions() {
                return [
                    { value: "manual", label: "Manual dates" },
                    { value: "actual_harvest", label: "Existing planting dates" }, // CHANGE
                    { value: "sowing_window_estimate", label: "Sowing window estimate" } // CHANGE
                ];
            } // CHANGE: expose the mutually exclusive harvest-date sources as one editor control.

            function syncHarvestWindowSourceControl(control, crop, actualAvailable, estimateAvailable) {
                if (!control || !crop) return;
                const source = String(crop.harvestWindowSource || "manual");
                control.value = source;
                for (const option of Array.from(control.options || [])) {
                    option.title = option.value === "manual" ? "Enter harvest dates yourself." : option.value === "actual_harvest" ? (actualAvailable ? "Harvest dates from matching garden plantings for this year." : existingPlantingDateReason(crop)) : (estimateAvailable ? "Possible harvest dates across the feasible sowing season." : crop.__harvestWindowPending ? "Calculating the sowing window estimate…" : crop.estimatedHarvestUnavailableReason || "A sowing window estimate has not been calculated."); // NEW
                    option.disabled = (option.value === "actual_harvest" && !actualAvailable)
                        || (option.value === "sowing_window_estimate" && !estimateAvailable && source !== "sowing_window_estimate");
                }
                if ((source === "actual_harvest" && !actualAvailable) || (source === "sowing_window_estimate" && !estimateAvailable)) {
                    control.value = source === "sowing_window_estimate" && !crop.estimatedHarvestUnavailableReason ? "sowing_window_estimate" : "manual";
                }
            } // CHANGE: pending sowing-window crops stay selected until a failed result falls back to manual.

            /** The visible explanation is accessible even when native disabled options cannot be hovered. */ // NEW
            function existingPlantingDateReason(crop) { // NEW
                return Number(crop.actualPlants) > 0 ? "Matching plantings have missing, reversed, or out-of-year harvest dates." : "No matching plantings with usable harvest dates exist for this year."; // NEW
            } // NEW

            function harvestSourceExplanation(crop) { // NEW
                const parts = [], count = Math.max(0, Math.trunc(Number(crop.actualPlants) || 0)), city = crop.calculationLocation?.city?.city_name; // NEW
                if (count) parts.push(`Already in garden · ${count} plants`); // NEW
                if (city) parts.push(`Calculation city: ${city}`); // NEW
                if (crop.__harvestWindowPending) parts.push("Calculating sowing window estimate…"); // NEW
                else if (hasSowingWindowEstimateForCrop(crop)) parts.push(`Sowing window estimate: ${crop.estimatedHarvestStart} to ${crop.estimatedHarvestEnd}.`); // NEW
                else { const reason = crop.estimatedHarvestUnavailableReason || "An estimate has not been calculated."; parts.push(`Sowing window estimate unavailable: ${reason}`); if (crop.harvestWindowSource === "manual" && crop.preferredHarvestWindowSource === "sowing_window_estimate") parts.push("Manual dates selected because the estimate is unavailable."); } // NEW
                if (crop.harvestWindowSource === "manual" && crop.preferredHarvestWindowSource === "actual_harvest") parts.push("Manual dates selected because existing planting dates are unavailable."); // NEW
                if (!hasActualHarvestForCrop(crop)) parts.push(`Existing planting dates unavailable: ${existingPlantingDateReason(crop)}`); // NEW
                else parts.push("Existing planting dates use scheduled harvest dates from garden plantings."); // NEW
                return parts.join(" "); // NEW
            } // NEW

            function selectedCrop() {
                return (plan.crops || []).find(crop => String(crop.id) === String(state.selectedCropId)) || null;
            }

            function setSelectedCropEverywhere(cropId, options) {
                const settings = options || {};
                const crop = (plan.crops || []).find(item => String(item && item.id || "") === String(cropId));
                if (!crop) return false;
                const selectedId = String(crop.id); // CHANGE: crops and tabs share one garden/year draft and its saved baseline.
                state.selectedCropId = selectedId;
                state.activeTab = settings.activeTab || "basics";
                if (settings.expandCropPlan) state.cropPlanExpanded = true;
                if (settings.expandPlanCheck) state.planCheckExpanded = true;
                if (settings.syncPlanCheck !== false) {
                    plan.cropFilterId = selectedId;
                    cropFilterSel.value = selectedId;
                    renderCropFilterPackageBadge(); // CHANGE
                }
                return true;
            }

            function addField(host, label, control, help) {
                const field = document.createElement("label");
                field.style.cssText = "display:flex;flex-direction:column;gap:4px;min-width:0;";
                const title = document.createElement("span");
                title.style.fontWeight = "700";
                title.textContent = label;
                if (control && !control.style.width) control.style.width = "100%";
                field.appendChild(title);
                field.appendChild(control);
                if (help) {
                    const note = document.createElement("span");
                    note.style.cssText = "color:var(--trellis-surface-muted,#666);font-size:11px;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                    note.textContent = help;
                    field.appendChild(note);
                }
                host.appendChild(field);
                return field;
            }

            function addPackageField(host, label, control) {
                const field = document.createElement("label");
                field.className = "yp-package-field";
                const title = document.createElement("span");
                title.className = "yp-package-title";
                title.textContent = label;
                if (control && !control.style.width) control.style.width = "100%";
                field.appendChild(title);
                field.appendChild(control);
                host.appendChild(field);
                return field;
            }

            function createDerivedTile(label, help) {
                const tile = document.createElement("div");
                tile.className = "yp-derived-tile";
                if (help) tile.title = help;
                const labelEl = document.createElement("div");
                labelEl.className = "yp-derived-label";
                labelEl.textContent = label;
                const valueEl = document.createElement("div");
                valueEl.className = "yp-derived-value";
                valueEl.textContent = "0";
                tile.appendChild(labelEl);
                tile.appendChild(valueEl);
                return { tile, valueEl };
            }

            function resolveDefaultKgPerPlant(crop) {
                let nextYield = Number(crop && crop.baseKgPerPlant);
                const rows = varietyCache.get(String(crop && crop.plantId || "")) || [];
                const row = rows.find(item => String(item.variety_id) === String((crop && crop.varietyId) ?? ""));
                const overrides = row ? Env.safeJsonStringParse(row.overrides_json, null) : null;
                const overrideYield = Number(overrides && (overrides.yield_per_plant_kg ?? overrides.overrides?.yield_per_plant_kg));
                if (Number.isFinite(overrideYield) && overrideYield > 0) nextYield = overrideYield;
                const ratio = Number(crop && crop.growthStage && crop.growthStage.yieldRatio) || 1; // CHANGE
                return Number.isFinite(nextYield) && nextYield > 0 ? nextYield * ratio : null; // CHANGE
            }

            function updateYieldHint(crop, hint, resetYield) {
                if (!hint) return;
                const defaultYield = resolveDefaultKgPerPlant(crop);
                const defaultText = Number.isFinite(defaultYield) ? `${defaultYield} kg/plant default` : "No default yield available";
                hint.textContent = crop && crop.kgPerPlantMode === "manual"
                    ? `Manual override; ${defaultText}`
                    : `Using ${defaultText}`;
                if (resetYield) resetYield.style.display = crop && crop.kgPerPlantMode === "manual" ? "" : "none";
            }

            /**
             * Keeps one editable date pair valid without rewriting the opposite endpoint.
             */
            function bindPairedDateControls(startInput, endInput, options) {
                const settings = options || {};
                const diagnostic = String(settings.diagnostic || "Start date cannot be after end date.");
                let lastStartValue = String(startInput.value || "");
                let lastEndValue = String(endInput.value || "");

                function updateConstraints() {
                    startInput.max = PlanMath.hasYmd(endInput.value) ? endInput.value : "";
                    endInput.min = PlanMath.hasYmd(startInput.value) ? startInput.value : "";
                }

                function syncFromInputs() {
                    lastStartValue = String(startInput.value || "");
                    lastEndValue = String(endInput.value || "");
                    updateConstraints();
                }

                function removeDiagnostic() {
                    state.extraDiagnostics = (state.extraDiagnostics || []).filter(message => message !== diagnostic);
                }

                function rejectChange(input, previousValue, beforeDateRanges) {
                    input.value = previousValue;
                    state.extraDiagnostics = YearPlanDashboard.uniqueMessages([...(state.extraDiagnostics || []), diagnostic]);
                    state.planCheckExpanded = true;
                    updateConstraints();
                    refreshDerived(beforeDateRanges);
                }

                function handleChange(changedField) {
                    const beforeDateRanges = captureDateRangeSnapshot();
                    const nextStart = String(startInput.value || "");
                    const nextEnd = String(endInput.value || "");
                    if (PlanMath.hasYmd(nextStart) && PlanMath.hasYmd(nextEnd) && nextStart > nextEnd) {
                        rejectChange(
                            changedField === "start" ? startInput : endInput,
                            changedField === "start" ? lastStartValue : lastEndValue,
                            beforeDateRanges
                        );
                        return;
                    }

                    const previousPair = { start: lastStartValue, end: lastEndValue };
                    removeDiagnostic();
                    if (changedField === "start") {
                        lastStartValue = nextStart;
                        if (settings.setStart) settings.setStart(nextStart);
                    } else {
                        lastEndValue = nextEnd;
                        if (settings.setEnd) settings.setEnd(nextEnd);
                    }
                    updateConstraints();
                    if (settings.afterCommit) settings.afterCommit(beforeDateRanges, previousPair, changedField);
                    else refreshDerived(beforeDateRanges);
                }

                startInput.__syncPairedDateState = syncFromInputs;
                endInput.__syncPairedDateState = syncFromInputs;
                syncFromInputs();
                startInput.addEventListener("change", () => handleChange("start"));
                endInput.addEventListener("change", () => handleChange("end"));
            }

            function debounceRefresh(renderOptions) {
                if (session.holdLost) return; if (state.baselineSnapshot && YearPlanDashboard.isDirty(state, plan)) plannerHold?.touch(); // NEW
                if (renderOptions) pendingRefreshOptions = { ...(pendingRefreshOptions || {}), ...renderOptions };
                if (refreshTimer) clearTimeout(refreshTimer);
                refreshTimer = setTimeout(() => {
                    refreshTimer = null;
                    const options = pendingRefreshOptions;
                    pendingRefreshOptions = null;
                    if (SessionController.isActive(session)) refreshDerived(null, options);
                }, 90);
            }

            function currentNutritionPlantIds() {
                const ids = new Set();
                if (plan && plan.selfSufficiency && plan.selfSufficiency.enabled === false) return []; // CHANGE
                const cropsById = new Map((plan.crops || []).map(crop => [String(crop && crop.id || ""), crop]));
                for (const line of ((plan.selfSufficiency && plan.selfSufficiency.lines) || [])) {
                    const crop = cropsById.get(String(line && line.cropId || ""));
                    const plantId = Number(crop && crop.plantId);
                    if (Number.isFinite(plantId)) ids.add(plantId);
                }
                return Array.from(ids).sort((a, b) => a - b);
            } // NEW

            function scheduleNutritionLoad() {
                const plantIds = currentNutritionPlantIds();
                const key = plantIds.join(',') + ':' + (plan.crops || []).map(crop => crop.referenceManifestId || '').join(','); // CHANGE
                if (!plantIds.length || key === nutritionLoadKey) return;
                const version = ++nutritionLoadVersion;
                nutritionLoadKey = key;
                Promise.all([
                    Promise.all((plan.crops || []).filter(crop => plantIds.includes(Number(crop.plantId))).map(async crop => { const rows = await DbClient.forPin(crop.referenceManifestId).queryNutritionByPlantIds([Number(crop.plantId)]); return { ...rows, values: rows.values.map(row => ({ ...row, reference_manifest_id: crop.referenceManifestId || '' })) }; })).then(results => ({ available: results.every(row => row.available), mappings: results.flatMap(row => row.mappings), values: results.flatMap(row => row.values) })), // CHANGE: preserve the existing legacy query and render timing.
                    DbClient.forPin(plan.referenceManifestId).queryNutritionRequirements() // CHANGE
                ]).then(([nutritionRows, requirementRows]) => {
                    if (!SessionController.isActive(session) || version !== nutritionLoadVersion) return;
                    plan.__nutritionData = {
                        available: !!(nutritionRows && nutritionRows.available && requirementRows && requirementRows.available),
                        mappings: nutritionRows && nutritionRows.mappings || [],
                        values: nutritionRows && nutritionRows.values || [],
                        requirements: requirementRows && requirementRows.requirements || []
                    };
                    refreshDerived(null, { rebuildSelfSufficiency: true });
                }).catch(() => {
                    if (!SessionController.isActive(session) || version !== nutritionLoadVersion) return;
                    plan.__nutritionData = { available: false, mappings: [], values: [], requirements: [] };
                    refreshDerived(null, { rebuildSelfSufficiency: true });
                });
            } // NEW: DB reads stay asynchronous and only rerender when the self-use crop set changes.

            /** Keeps template action help aligned with the selected template and entered name. */ // CHANGE
            function refreshTemplateButtonTooltips() { // CHANGE
                const selectedName = String(templateSel.value || ""); // CHANGE
                const enteredName = String(templateNameInput.value || "").trim(); // CHANGE
                applyTemplate.title = selectedName ? "Replace the current year plan with the selected saved template." : "Select a saved template before applying it."; // CHANGE
                saveTemplate.title = enteredName ? "Save the current plan as a reusable template; replace any template with this name." : "Enter a template name before saving."; // CHANGE
                deleteTemplate.title = selectedName ? "Delete the selected saved template." : "Select a saved template before deleting it."; // CHANGE
            } // CHANGE

            function fillTemplateDropdown() {
                templateSel.innerHTML = "";
                templateSel.appendChild(new Option("-- Select template --", ""));
                for (const name of PlanRepository.listTemplateNames()) templateSel.appendChild(new Option(name, name));
            }

            function fillCropFilter() {
                const current = String(plan.cropFilterId || "");
                cropFilterSel.innerHTML = "";
                cropFilterSel.appendChild(new Option("-- All crops --", ""));
                for (const crop of (plan.crops || [])) cropFilterSel.appendChild(new Option(cropFilterOptionLabel(crop), crop.id)); // CHANGE
                cropFilterSel.value = (plan.crops || []).some(crop => String(crop.id) === current) ? current : "";
                plan.cropFilterId = cropFilterSel.value;
                renderCropFilterPackageBadge(); // CHANGE
            }

            function renderCropFilterPackageBadge() {
                cropFilterBadgeHost.innerHTML = "";
                const crop = (plan.crops || []).find(item => String(item && item.id || "") === String(cropFilterSel.value || plan.cropFilterId || ""));
                if (!crop || cropPackageUnitCount(crop)) return;
                cropFilterBadgeHost.appendChild(createWarningChipWithDetails("Needs packages", "", "warning", () => openCropPackagesSetup(crop.id), {
                    title: "Open this crop's Packages tab and add a package unit.",
                    primaryTarget: { area: "crop", cropId: String(crop.id || ""), tab: "packages", field: "addPackage" },
                    diagnosticsLabel: "All warnings"
                })); // CHANGE
            } // CHANGE

            function fillPlanCheckScope() {
                const current = ["combined", "self", "csa", "sales"].includes(String(state.planCheckScope || "")) ? String(state.planCheckScope) : "combined";
                planCheckScopeSel.innerHTML = "";
                planCheckScopeSel.appendChild(new Option("Combined", "combined"));
                planCheckScopeSel.appendChild(new Option("Self", "self"));
                planCheckScopeSel.appendChild(new Option("CSA", "csa"));
                planCheckScopeSel.appendChild(new Option("Sales", "sales"));
                planCheckScopeSel.value = current;
                state.planCheckScope = current;
            } // NEW: Plan Check can scope chart and totals without changing persisted demand.

            function replacePlan(nextPlan, nextYear, loadedExisting, loadedDraft, draftUpdatedAt) {
                if (visibleSectionKey) sectionScrollPositions.set(visibleSectionKey, body.scrollTop); // CHANGE: capture before a shorter destination year's content can clamp the current scroll position.
                visibleSectionKey = ""; // CHANGE: renderAll restores the destination without overwriting the captured source position.
                closeDiagnosticsPopovers(null); // CHANGE
                Object.keys(plan).forEach(key => delete plan[key]);
                Object.assign(plan, PlanSchema.normalizeForRuntime(nextPlan, nextYear));
                currentYear = Number(nextYear);
                card.dataset.quickstartYear = String(currentYear); // NEW: guidance must detect a changed planner year.
                loadedExistingForCurrentYear = !!loadedExisting;
                loadedDraftForCurrentYear = !!loadedDraft; // CHANGE
                plan.year = currentYear;
                state.selectedCropId = YearPlanDashboard.resolveSelectedCropId(plan.crops, "", 0);
                state.activeTab = "basics";
                state.hadBlockingErrors = false;
                state.hadCsaErrors = false;
                state.hadSelfSufficiencyErrors = false;
                state.hadDemandErrors = false;
                state.validationState = "idle";
                state.lastSavedAt = null;
                state.lastDraftSavedAt = parseStoredDate(draftUpdatedAt); // CHANGE
                state.closePromptOpen = false;
                state.extraDiagnostics = [];
                state.collapsedSelfSufficiencyLineIds = new Set(); // NEW
                YearPlanDashboard.applyCollapsePreferences(state, YearPlanCollapsePreferences.load(moduleCell, currentYear));
                titleEl.textContent = `Plan Year ${currentYear}`;
                yearInput.value = String(currentYear);
            }

            function demandSetupAction() {
                if (!plan.crops.some(crop => cropPackageUnitCount(crop))) {
                    return createChip("Set up packages", "", "primary", () => openCropPackagesSetup(state.selectedCropId || plan.crops[0].id));
                }
                const sales = plan.selfSufficiency.enabled === false && (!window.TrellisProjectLicense || window.TrellisProjectLicense.commercialEnabled(ui, currentYear));
                return createChip(sales ? "Set up sales demand" : "Set up self-use", "", "primary", () => {
                    activateSectionTab(sales ? "sales-planning" : "self-sufficiency", { focus: true });
                    if (!sales && plan.selfSufficiency.enabled !== false && !plan.selfSufficiency.lines.length) openSelfPackagePicker();
                });
            }

            function renderSummary() {
                const chartSummary = dashboardChartSummary();
                const status = getDashboardStatus();
                const statusText = status === "Expired / timing issue" ? "Warning" : status;
                const statusToneName = status === "Expired / timing issue" ? "warning" : statusTone(status);
                const dirty = YearPlanDashboard.isDirty(state, plan);
                heroMain.innerHTML = "";
                const head = document.createElement("div");
                head.className = "yp-plan-hero-head";
                const titleGroup = document.createElement("div");
                const title = document.createElement("div");
                title.className = "yp-plan-hero-title";
                title.textContent = `${currentYear} Year Plan`;
                const sub = document.createElement("div");
                sub.className = "yp-plan-hero-sub";
                const owner = graph.__trellisUsers?.getCurrentUser?.()?.name;
                const scope = plannerWorkspace?.managed ? (owner ? owner + "’s gardens" : "Your gardens") + " in this project"
                    : plannerWorkspace ? "All gardens in this project" : "This garden";
                const allocation = loadedExistingForCurrentYear
                    ? "Allocate uses the last saved plan and excludes drafts."
                    : "Save a plan with crops to enable Allocate.";
                sub.textContent = `${scope} · ${allocation}`;
                titleGroup.appendChild(title);
                titleGroup.appendChild(sub);
                const statusRow = document.createElement("div");
                statusRow.className = "yp-chip-row";
                statusRow.appendChild(createChip("Status", statusText, statusToneName, null, statusToneName === 'warning' || statusToneName === 'danger' ? { title: 'Review this plan in Plan Check.', primaryTarget: { area: 'plan-check', section: (dashboard && dashboard.diagnostics || []).length ? 'diagnostics' : 'summary' } } : null)); // CHANGE // CHANGE: plain-language UI.
                if (status === "Demand needed") statusRow.appendChild(demandSetupAction());
                if (status === "Add crops") statusRow.appendChild(createChip("Choose crops", "", "primary", () => {
                    activateSectionTab("crop-plan");
                    addCropsButton.click();
                }));
                if (loadedDraftForCurrentYear) statusRow.appendChild(createChip("Draft", "", "primary")); // CHANGE
                if (dirty) statusRow.appendChild(createChip("Unsaved", "", "primary"));
                head.appendChild(titleGroup);
                head.appendChild(statusRow);
                const grid = document.createElement("div");
                grid.className = "yp-kpi-grid";
                grid.appendChild(createKpiTile("Crops", String(dashboard.cropCount), "neutral"));
                grid.appendChild(createKpiTile("Target", formatKg(chartSummary.targetKg), "primary"));
                grid.appendChild(createKpiTile("Usable supply", formatKg(chartSummary.usableSupplyKg), chartSummary.shortKg > EPS ? "warning" : chartSummary.targetKg > EPS ? "success" : "neutral"));
                grid.appendChild(createKpiTile("Total revenue", formatMoney(dashboard.totalFulfilledRevenue), dashboard.totalFulfilledRevenue > EPS ? "success" : "neutral"));
                heroMain.appendChild(head);
                heroMain.appendChild(grid);
                const attentionItems = buildAttentionItems(chartSummary);
                attentionBox.innerHTML = "";
                attentionBox.style.display = attentionItems.length ? "block" : "none";
                if (attentionItems.length) {
                    const label = document.createElement("div");
                    label.className = "yp-attention-title";
                    label.textContent = "Plan alerts"; // CHANGE
                    const row = document.createElement("div");
                    row.className = "yp-chip-row";
                    for (const item of attentionItems) row.appendChild(item);
                    attentionBox.appendChild(label);
                    attentionBox.appendChild(row);
                }
            }

            function renderCropList() {
                cropList.innerHTML = "";
                closeDiagnosticsPopovers(null); // CHANGE: filter/selection rerenders remove popovers whose dot owners were detached.
                if (!dashboard.cropMetrics.length) {
                    const empty = document.createElement("div");
                    empty.style.cssText = "padding:16px;color:var(--trellis-surface-muted,#666);"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                    empty.textContent = "No crops in this plan.";
                    cropList.appendChild(empty);
                    return;
                }
                const searchText = cropMenuSearchText(); // CHANGE
                const visibleMetrics = dashboard.cropMetrics.filter(metric => cropMenuMetricMatches(metric, searchText)); // CHANGE
                if (!visibleMetrics.length) { // CHANGE
                    const empty = document.createElement("div"); // CHANGE
                    empty.style.cssText = "padding:16px;color:var(--trellis-surface-muted,#666);"; // CHANGE
                    empty.textContent = "No matching crops."; // CHANGE
                    cropList.appendChild(empty); // CHANGE
                    return; // CHANGE
                } // CHANGE
                for (const metric of visibleMetrics) { // CHANGE
                    const selected = String(metric.crop.id) === String(state.selectedCropId);
                    const cardEl = document.createElement("div");
                    cardEl.tabIndex = 0;
                    cardEl.setAttribute("role", "button");
                    cardEl.title = "Select crop and open its plan details: " + cropLabel(metric.crop); // CHANGE
                    cardEl.className = "yp-crop-card";
                    cardEl.dataset.selected = selected ? "true" : "false";
                    cardEl.dataset.cropId = String(metric.crop.id || "");
                    const name = document.createElement("div");
                    name.className = "yp-crop-card-name";
                    name.textContent = cropLabel(metric.crop);
                    name.title = cropLabel(metric.crop); // CHANGE
                    cardEl.appendChild(name); // CHANGE
                    cardEl.appendChild(createCropStatusDot(metric)); // CHANGE
                    cardEl.addEventListener("click", () => {
                        if (!setSelectedCropEverywhere(metric.crop.id)) return;
                        renderCropList();
                        renderSelectedEditor();
                        renderDemandStrip(true);
                        renderCropPlan(false);
                        renderPlanCheck();
                    });
                    cardEl.addEventListener("keydown", event => { if (event.target === cardEl && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); cardEl.click(); } }); // CHANGE: nested dot controls retain their own keyboard action.
                    cropList.appendChild(cardEl);
                }
            }

            function cropMenuSearchText() { // CHANGE
                return String(cropSearchInput.value || "").trim().toLowerCase(); // CHANGE
            } // CHANGE

            function cropMenuMetricMatches(metric, searchText) { // CHANGE
                if (!searchText) return true; // CHANGE
                return cropLabel(metric && metric.crop).toLowerCase().includes(searchText); // CHANGE
            } // CHANGE

            /** Renders a compact status button; every state previews and pins the same grouped diagnostics UI. */ // CHANGE
            function createCropStatusDot(metric) { // CHANGE
                const issues = metric.issues || []; // CHANGE
                const indicatorState = metric.indicatorState; // CHANGE
                const tone = indicatorState === "error" ? "danger" : (indicatorState === "warning" ? "warning" : (indicatorState === "no-demand" ? "neutral" : "success")); // CHANGE
                const label = cropLabel(metric.crop); // CHANGE
                const issueCount = `${issues.length} issue${issues.length === 1 ? "" : "s"}`; // CHANGE
                const aggregateStatus = indicatorState === "error" ? "Errors" : (indicatorState === "warning" ? "Warnings" : metric.status); // CHANGE
                const statusDescription = aggregateStatus === metric.status ? cropMenuBadgeLabel(metric) : `${aggregateStatus}; ${cropMenuBadgeLabel(metric)}`; // CHANGE
                const description = `${label}: ${statusDescription}; ${issueCount}`; // CHANGE
                const wrapControl = document.createElement("span"); // CHANGE
                wrapControl.className = "yp-diagnostics-wrap"; // CHANGE
                const trigger = document.createElement("button");
                trigger.dataset.trellisButtonException = 'status'; // CHANGE: preserve the documented status control geometry. // CHANGE
                trigger.type = "button"; // CHANGE
                trigger.className = "yp-crop-status-dot"; // CHANGE
                trigger.dataset.status = indicatorState; // CHANGE
                trigger.dataset.tone = tone; // CHANGE
                trigger.title = description; // CHANGE
                trigger.setAttribute("aria-label", description); // CHANGE
                trigger.setAttribute("aria-expanded", "false"); // CHANGE
                const popover = document.createElement("div"); // CHANGE
                popover.id = Env.uid("yp-crop-status"); // CHANGE
                popover.className = "yp-diagnostics-popover yp-crop-status-popover"; // CHANGE
                popover.dataset.tone = tone; // CHANGE
                popover.dataset.cropId = String(metric.crop.id); // CHANGE
                popover.hidden = true; // CHANGE
                popover.__ypDiagnosticsOwner = wrapControl; // CHANGE
                trigger.setAttribute("aria-controls", popover.id); // CHANGE
                const title = document.createElement("div"); // CHANGE
                title.className = "yp-diagnostics-title"; // CHANGE
                title.textContent = `${label} checks`; // CHANGE // CHANGE: plain-language UI.
                popover.appendChild(title); // CHANGE
                const summary = document.createElement("div"); // CHANGE
                summary.className = "yp-crop-status-summary"; // CHANGE
                summary.textContent = `${aggregateStatus} · ${issueCount}\nStatus: ${cropMenuBadgeLabel(metric)}\nDemand: ${formatKg(metric.targetKg)} · Harvest: ${formatKg(metric.supplyKg)}\nShort: ${formatKg(metric.shortKg)} · Surplus: ${formatKg(metric.surplusKg)} · Expired: ${formatKg(metric.expiredKg)}`; // CHANGE
                popover.appendChild(summary); // CHANGE
                const groups = new Map(); // CHANGE
                for (const issue of issues) { // CHANGE
                    if (!groups.has(issue.type)) groups.set(issue.type, []); // CHANGE
                    groups.get(issue.type).push(issue); // CHANGE
                } // CHANGE
                for (const [type, items] of groups) appendDiagnosticsSection(popover, `crop:${metric.crop.id}`, type, warningTypeLabel(type), items, trigger); // CHANGE
                trigger.addEventListener("keydown", event => { // CHANGE
                    if (event.key !== "Enter" && event.key !== " ") return; // CHANGE
                    event.preventDefault(); // CHANGE
                    event.stopPropagation(); // CHANGE
                    if (!event.repeat) trigger.click(); // CHANGE
                }); // CHANGE
                bindDiagnosticsPopover(wrapControl, trigger, popover, { toggleOnClick: true, trackExpanded: true }); // CHANGE
                wrapControl.appendChild(trigger); // CHANGE
                diagnosticsLayer.appendChild(popover); // CHANGE
                return wrapControl; // CHANGE
            } // CHANGE

            function cropMenuBadgeLabel(metric) { // CHANGE
                if (!metric) return "No demand"; // CHANGE
                if (metric.status === "Short") return `Short ${formatKg(metric.shortKg)}`; // CHANGE
                if (metric.status === "Surplus") return `Surplus ${formatKg(metric.surplusKg)}`; // CHANGE
                if (metric.status === "Expired / timing issue") return `${metric.status} ${formatKg(metric.shortKg)}`; // CHANGE
                return metric.status || "No demand"; // CHANGE
            } // CHANGE

            function compactSourceQty(line) { // CHANGE
                return `${formatCompactNumber(line && line.qty)} ${line && line.unit || "unit"}`;
            } // CHANGE

            function buildCropTimelineSources(crop, cropWeekly) { // CHANGE
                const weekly = runtime && runtime.weekly;
                const weeks = runtime && runtime.weekStarts || weekly && weekly.weeks || [];
                const byWeek = Array.from({ length: Math.max(weeks.length, Array.isArray(cropWeekly && cropWeekly.target) ? cropWeekly.target.length : 0) }, () => ({ plantings: [], demandGroups: [] }));
                const ensureGroup = (weekIndex, key, label, kind) => {
                    const model = byWeek[weekIndex];
                    let group = model.demandGroups.find(item => item.key === key);
                    if (!group) {
                        group = { key, label, kind, rows: [] };
                        model.demandGroups.push(group);
                    }
                    return group;
                };
                const addDemandRow = (weekIndex, groupKey, groupLabel, kind, row) => {
                    if (weekIndex < 0 || weekIndex >= byWeek.length) return;
                    if (Math.max(row.targetKg, row.fulfilledKg, row.shortKg) <= EPS) return;
                    ensureGroup(weekIndex, groupKey, groupLabel, kind).rows.push(row);
                };

                const plantingRows = Array.isArray(cropWeekly && cropWeekly.plantingSourcesByWeek) ? cropWeekly.plantingSourcesByWeek : [];
                for (let i = 0; i < byWeek.length; i++) byWeek[i].plantings = (plantingRows[i] || []).map(row => ({
                    ...row,
                    kind: "planting",
                    target: null
                }));

                if (weekly && weekly.perSelfLine && typeof weekly.perSelfLine.forEach === "function") {
                    weekly.perSelfLine.forEach(result => {
                        if (String(result && result.cropId || "") !== String(crop && crop.id || "")) return;
                        const line = result.line || {};
                        for (let i = 0; i < byWeek.length; i++) addDemandRow(i, "self", "Self Sufficiency", "self-sufficiency", {
                            kind: "self-sufficiency",
                            label: `Self line ${Number(result.lineIndex) + 1} - ${compactSourceQty(line)}`,
                            targetKg: Math.max(0, Number(result.target && result.target[i]) || 0),
                            fulfilledKg: Math.max(0, Number(result.usableSupply && result.usableSupply[i]) || 0),
                            shortKg: Math.max(0, Number(result.short && result.short[i]) || 0),
                            target: { area: "self-sufficiency", selfLineId: String(line.id || ""), selfLineIndex: result.lineIndex }
                        });
                    });
                }

                for (const request of (weekly && weekly.csaComponentRequests || [])) {
                    if (String(request && request.cropId || "") !== String(crop && crop.id || "")) continue;
                    const component = request.component || {};
                    for (let i = 0; i < byWeek.length; i++) addDemandRow(i, "csa", "CSA", "csa", {
                        kind: "csa",
                        label: `CSA component ${Number(request.componentIndex) + 1} - ${compactSourceQty(component)}`,
                        targetKg: Math.max(0, Number(request.target && request.target[i]) || 0),
                        fulfilledKg: Math.max(0, Number(request.usableSupply && request.usableSupply[i]) || 0),
                        shortKg: Math.max(0, Number(request.short && request.short[i]) || 0),
                        target: { area: "csa", componentIndex: request.componentIndex }
                    });
                }

                const channelsById = new Map((plan.demandChannels || []).map(channel => [String(channel && channel.id || ""), channel]));
                if (weekly && weekly.perDemandLine && typeof weekly.perDemandLine.forEach === "function") {
                    weekly.perDemandLine.forEach(result => {
                        if (String(result && result.cropId || "") !== String(crop && crop.id || "")) return;
                        const line = result.line || {};
                        const channel = channelsById.get(String(result.channelId || "")) || {};
                        const channelLabel = String(channel.label || result.channelId || "Demand channel");
                        for (let i = 0; i < byWeek.length; i++) addDemandRow(i, `sales:${String(result.channelId || "")}`, channelLabel, "demand", {
                            kind: "demand",
                            label: `${compactSourceQty(line)} / ${demandFrequencyLabel(line.frequency, line.everyN)}`,
                            targetKg: Math.max(0, Number(result.target && result.target[i]) || 0),
                            fulfilledKg: Math.max(0, Number(result.usableSupply && result.usableSupply[i]) || 0),
                            shortKg: Math.max(0, Number(result.short && result.short[i]) || 0),
                            target: { area: "demand", lineId: String(line.id || ""), channelId: String(result.channelId || "") }
                        });
                    });
                }
                return byWeek;
            } // CHANGE

            function storeTimelineReturnContext(cropId, weekIndex) { // CHANGE
                YEAR_PLAN_RETURN_CONTEXTS.set(yearPlanReturnContextKey(moduleCell, currentYear), {
                    cropId: String(cropId || ""),
                    weekIndex: Math.max(0, Math.trunc(Number(weekIndex) || 0)),
                    activeTab: state.activeTab || "basics"
                });
            } // CHANGE

            function requestPlanButtonFlash() { // CHANGE
                const key = yearPlanReturnContextKey(moduleCell, currentYear);
                const first = !YEAR_PLAN_FLASH_SEEN_KEYS.has(key);
                YEAR_PLAN_FLASH_SEEN_KEYS.add(key);
                try {
                    window.dispatchEvent(new CustomEvent(PLAN_BUTTON_FLASH_EVENT, {
                        detail: { moduleCellId: cellStableId(moduleCell), year: currentYear, durationMs: first ? 4000 : 2000 }
                    }));
                } catch (_) { }
            } // CHANGE

            function activateCropTimelineSource(sourceRow, kind, weekRow) { // CHANGE
                if (kind === "planting") {
                    storeTimelineReturnContext(state.selectedCropId, weekRow && weekRow.week ? PlanMath.weekIndexForDate(runtime.weekStarts || [], weekRow.week.iso) : 0);
                    saveDraftIfDirty();
                    SessionController.close();
                    const target = sourceRow && Env.model.getCell && Env.model.getCell(sourceRow.cellId);
                    if (target && graph.setSelectionCell) graph.setSelectionCell(target);
                    if (target && graph.scrollCellToVisible) graph.scrollCellToVisible(target, true);
                    requestPlanButtonFlash();
                    return;
                }
                if (sourceRow && sourceRow.target) activateYearPlanTarget(sourceRow.target, null, null);
            } // CHANGE

            function syncEditorDerived() {
                const crop = selectedCrop();
                if (!crop || !dashboard) return;
                const metric = dashboard.cropMetricsById.get(String(crop.id));
                if (editorRefs.actual) editorRefs.actual.textContent = String(Math.max(0, Math.trunc(Number(crop.actualPlants) || 0)));
                if (editorRefs.required) editorRefs.required.textContent = String(metric && Number.isFinite(metric.plantsReq) && metric.plantsReq > 0 ? Math.ceil(metric.plantsReq) : 0);
                if (editorRefs.seeds) editorRefs.seeds.textContent = String(metric && Number.isFinite(metric.seedsReq) && metric.seedsReq > 0 ? Math.ceil(metric.seedsReq) : 0);
                if (editorRefs.harvestStart) editorRefs.harvestStart.value = PlanMath.hasYmd(crop.harvestStart) ? crop.harvestStart : "";
                if (editorRefs.harvestEnd) editorRefs.harvestEnd.value = PlanMath.hasYmd(crop.harvestEnd) ? crop.harvestEnd : "";
                const source = String(crop.harvestWindowSource || "manual");
                const actualAvailable = hasActualHarvestForCrop(crop);
                const estimateAvailable = hasSowingWindowEstimateForCrop(crop);
                syncHarvestWindowSourceControl(editorRefs.harvestSource, crop, actualAvailable, estimateAvailable); // CHANGE: one selector replaces the old paired checkboxes.
                if (editorRefs.estimateMessage) {
                    editorRefs.estimateMessage.textContent = harvestSourceExplanation(crop); // CHANGE
                    if (editorRefs.retryEstimate) editorRefs.retryEstimate.disabled = !!crop.__harvestWindowPending; // NEW
                }
                if (editorRefs.harvestStart && editorRefs.harvestEnd) editorRefs.harvestStart.disabled = editorRefs.harvestEnd.disabled = source !== "manual";
                if (editorRefs.harvestStart && editorRefs.harvestStart.__syncPairedDateState) editorRefs.harvestStart.__syncPairedDateState();
                if (editorRefs.yieldHint) updateYieldHint(crop, editorRefs.yieldHint, editorRefs.resetYield);
                if (editorRefs.harvestTimeline && runtime) {
                    const weeklyCrop = runtime.weekly && runtime.weekly.perCrop && runtime.weekly.perCrop.get(String(crop.id));
                    const timelineCrop = weeklyCrop ? { ...weeklyCrop, sourcesByWeek: buildCropTimelineSources(crop, weeklyCrop) } : weeklyCrop; // CHANGE
                    const openWeekIndex = Number.isFinite(Number(state.pendingTimelineWeekIndex)) ? Number(state.pendingTimelineWeekIndex) : null; // CHANGE
                    const restoredOpen = renderCropTimeline(editorRefs.harvestTimeline, runtime.weekStarts, timelineCrop, crop, { openWeekIndex, onActivateSource: activateCropTimelineSource }); // CHANGE: show demand, raw harvest, inventory, and actionable details for the selected crop.
                    if (restoredOpen) setTimeout(() => { if (state.pendingTimelineWeekIndex === openWeekIndex) state.pendingTimelineWeekIndex = null; }, 0); // CHANGE
                }
            }

            function syncDemandDerived() {
                if (!dashboard || !demandRefs.channelSummaries) return;
                for (const [channelId, summary] of demandRefs.channelSummaries) {
                    const channel = (plan.demandChannels || []).find(item => String(item && item.id || "") === String(channelId)); // CHANGE
                    const metric = dashboard.channelMetricsById.get(String(channelId));
                    if (metric) setChipRow(summary, channel && channel.enabled === false ? [createDisabledChip()] : buildChannelSummaryChips(metric)); // CHANGE
                }
                if (demandRefs.lineSummaries) {
                    for (const [lineId, summary] of demandRefs.lineSummaries) {
                        const line = (plan.demands || []).find(item => String(item && item.id || "") === String(lineId));
                        if (line) setChipRow(summary, demandLineSummaryChips(line, PlanMath.findCrop(plan, line.cropId)));
                    }
                }
            }

            function csaPriceText() {
                const price = plan.csa.salePricePerBox;
                if (price == null || price === "") return plan.csa.salePriceMode === "manual" ? "" : "0.00";
                return Number(price).toFixed(2);
            }

            function syncCsaDerived() {
                if (!dashboard || !csaRefs.componentValue || !csaRefs.salePrice) return;
                const metric = dashboard.csaMetric || {};
                csaRefs.componentValue.value = (Math.max(0, Number(metric.componentValuePerBox) || 0)).toFixed(2);
                if (document.activeElement !== csaRefs.salePrice) csaRefs.salePrice.value = csaPriceText();
                if (csaRefs.resetSale) { // CHANGE: synchronize disabled help with the sale-price state.
                    csaRefs.resetSale.disabled = (plan.csa && plan.csa.enabled === false) || (plan.csa && plan.csa.salePriceMode !== "manual"); // CHANGE
                    csaRefs.resetSale.title = plan.csa && plan.csa.enabled === false ? "Enable CSA before resetting its sale price." : csaRefs.resetSale.disabled ? "The sale price already uses the derived component value." : "Reset sale value to the derived component value."; // CHANGE
                } // CHANGE
            }

            function updateChartLegendState() {
                for (const button of chartLegend.querySelectorAll(".yp-chart-legend-item")) {
                    const series = PLAN_CHART_SERIES.find(item => item.id === button.dataset.seriesId);
                    if (!series) continue;
                    const visible = visibleChartSeriesIds.has(series.id);
                    button.setAttribute("aria-pressed", visible ? "true" : "false");
                    button.setAttribute("aria-label", `${series.label}. ${series.help} Currently ${visible ? "shown" : "hidden"}.`);
                    button.title = `${series.label}: ${series.help} Click to ${visible ? "hide" : "show"}.`;
                }
            }

            function renderChartLegend() {
                chartLegend.innerHTML = "";
                for (const series of PLAN_CHART_SERIES) {
                    const button = document.createElement("button");
                    button.dataset.trellisButtonException = 'chart'; // CHANGE: preserve the documented chart control geometry.
                    button.type = "button";
                    button.className = "yp-chart-legend-item";
                    button.dataset.seriesId = series.id;
                    const swatch = document.createElement("span");
                    swatch.className = "yp-chart-legend-swatch";
                    swatch.dataset.kind = series.kind;
                    swatch.setAttribute("aria-hidden", "true");
                    swatch.style.setProperty("--yp-series-color", series.color);
                    swatch.style.setProperty("--yp-series-fill", series.fill || series.color);
                    const label = document.createElement("span");
                    label.textContent = series.label;
                    button.appendChild(swatch);
                    button.appendChild(label);
                    button.addEventListener("click", () => {
                        if (visibleChartSeriesIds.has(series.id)) visibleChartSeriesIds.delete(series.id);
                        else visibleChartSeriesIds.add(series.id);
                        chartTooltip.style.display = "none";
                        renderPlanCheck();
                    });
                    chartLegend.appendChild(button);
                }
                updateChartLegendState();
            }

            function sumPositiveValues(values) {
                return (Array.isArray(values) ? values : []).reduce((total, value) => total + Math.max(0, Number(value) || 0), 0);
            }

            function summarizePlanCheckRevenue(cropId, scope) {
                const selectedCropId = String(cropId || "");
                const selectedScope = String(scope || "combined");
                const selfMetric = dashboard && dashboard.selfSufficiencyMetric || {};
                const csaMetric = dashboard && dashboard.csaMetric || {};
                if (!selectedCropId) {
                    if (selectedScope === "self") return {
                        potentialRevenue: Math.max(0, Number(selfMetric.groceryValue) || 0),
                        fulfilledRevenue: Math.max(0, Number(selfMetric.fulfilledGroceryValue) || 0)
                    };
                    if (selectedScope === "csa") return {
                        potentialRevenue: Math.max(0, Number(csaMetric.potentialRevenue) || 0),
                        fulfilledRevenue: Math.max(0, Number(csaMetric.fulfilledRevenue) || 0)
                    };
                    if (selectedScope === "sales") return {
                        potentialRevenue: Math.max(0, Number(dashboard.potentialRevenue) || 0),
                        fulfilledRevenue: Math.max(0, Number(dashboard.fulfilledRevenue) || 0)
                    };
                    return {
                        potentialRevenue: Math.max(0, Number(dashboard.totalPotentialRevenue) || 0) + Math.max(0, Number(selfMetric.groceryValue) || 0),
                        fulfilledRevenue: Math.max(0, Number(dashboard.totalFulfilledRevenue) || 0) + Math.max(0, Number(selfMetric.fulfilledGroceryValue) || 0)
                    };
                }
                const selfWeekly = runtime.weekly && runtime.weekly.selfSufficiency;
                const selfPotentialByCrop = selfWeekly && selfWeekly.groceryValueByCropId;
                const selfFulfilledByCrop = selfWeekly && selfWeekly.fulfilledGroceryValueByCropId;
                const selfPotential = sumPositiveValues(selfPotentialByCrop && selfPotentialByCrop.get ? selfPotentialByCrop.get(selectedCropId) : null);
                const selfFulfilled = sumPositiveValues(selfFulfilledByCrop && selfFulfilledByCrop.get ? selfFulfilledByCrop.get(selectedCropId) : null);
                let salesPotential = 0;
                let salesFulfilled = 0;
                if (runtime.weekly && runtime.weekly.perDemandLine && typeof runtime.weekly.perDemandLine.forEach === "function") {
                    runtime.weekly.perDemandLine.forEach(result => {
                        if (String(result && result.cropId || "") !== selectedCropId) return;
                        salesPotential += sumPositiveValues(result && result.potentialRevenue);
                        salesFulfilled += sumPositiveValues(result && result.fulfilledRevenue);
                    });
                }
                const csaWeekly = runtime.weekly && runtime.weekly.csa;
                const csaPotentialByCrop = csaWeekly && csaWeekly.potentialRevenueByCropId;
                const csaFulfilledByCrop = csaWeekly && csaWeekly.fulfilledRevenueByCropId;
                const csaPotential = sumPositiveValues(csaPotentialByCrop && csaPotentialByCrop.get ? csaPotentialByCrop.get(selectedCropId) : null);
                const csaFulfilled = sumPositiveValues(csaFulfilledByCrop && csaFulfilledByCrop.get ? csaFulfilledByCrop.get(selectedCropId) : null);
                if (selectedScope === "self") return { potentialRevenue: selfPotential, fulfilledRevenue: selfFulfilled };
                if (selectedScope === "csa") return { potentialRevenue: csaPotential, fulfilledRevenue: csaFulfilled };
                if (selectedScope === "sales") return { potentialRevenue: salesPotential, fulfilledRevenue: salesFulfilled };
                return {
                    potentialRevenue: selfPotential + salesPotential + csaPotential,
                    fulfilledRevenue: selfFulfilled + salesFulfilled + csaFulfilled
                };
            } // CHANGE: value totals now follow the selected Plan Check scope and include household grocery value.

            // Build every table from the same crop and demand scope as the chart.
            function planCheckBreakdown(cropId, scope, crops) {
                const weekly = runtime.weekly;
                const matches = line => !cropId || String(line.cropId) === cropId;
                const levels = plan.channelPriorityLevels;
                const sources = [], channels = [], priorities = new Map();
                for (const [id, label] of [["self", "Self"], ["csa", "CSA"], ["sales", "Channel"]]) {
                    if (scope !== "combined" && scope !== id) continue;
                    const weeks = PlanMath.buildPlanChartModel(weekly, cropId, { scope: id });
                    sources.push({ label, weeks });
                    if (id === "sales") continue;
                    const lines = id === "self" ? plan.selfSufficiency.lines : plan.csa.components;
                    channels.push({
                        label: id === "self" ? "Self Sufficiency" : "CSA",
                        priority: levels[id], lineCount: lines.filter(matches).length,
                        ...PlanMath.summarizePlanChartModel(weeks), ...summarizePlanCheckRevenue(cropId, id)
                    });
                }
                if (scope === "combined" || scope === "sales") {
                    const sales = new Map();
                    for (const channel of plan.demandChannels) {
                        if (channel.enabled === false) continue;
                        sales.set(String(channel.id), {
                            label: channel.label || channel.id, priority: levels["sales:" + channel.id],
                            targetKg: 0, usableSupplyKg: 0, shortKg: 0, potentialRevenue: 0, fulfilledRevenue: 0, lineCount: 0
                        });
                    }
                    for (const line of weekly.perDemandLine.values()) {
                        const channel = sales.get(line.channelId);
                        if (!channel || !matches(line)) continue;
                        channel.lineCount++;
                        channel.targetKg += sumPositiveValues(line.target);
                        channel.usableSupplyKg += sumPositiveValues(line.usableSupply);
                        channel.shortKg += sumPositiveValues(line.short);
                        channel.potentialRevenue += sumPositiveValues(line.potentialRevenue);
                        channel.fulfilledRevenue += sumPositiveValues(line.fulfilledRevenue);
                    }
                    channels.push(...sales.values());
                }
                const activeChannels = channels.filter(row => row.lineCount || row.targetKg > EPS);
                for (const row of activeChannels) {
                    if (!priorities.has(row.priority)) priorities.set(row.priority, { priority: row.priority });
                    const total = priorities.get(row.priority);
                    for (const key of ["targetKg", "usableSupplyKg", "shortKg", "potentialRevenue", "fulfilledRevenue"]) {
                        total[key] = (total[key] || 0) + row[key];
                    }
                }
                const metrics = crops.map(crop => {
                    const base = dashboard.cropMetricsById.get(String(crop.id));
                    const summary = PlanMath.summarizePlanChartModel(PlanMath.buildPlanChartModel(weekly, String(crop.id), { scope }));
                    const status = scope === "combined" ? base.status : summary.targetKg <= EPS ? "No demand"
                        : base.status === "Missing data" ? "Missing data" : summary.shortKg > EPS ? "Short" : "OK";
                    return { crop, ...summary, status, supplyKg: scope === "combined" ? summary.harvestKg : summary.usableSupplyKg };
                });
                return { metrics, sources, channels: activeChannels, priorities: [...priorities.values()].sort((a, b) => a.priority - b.priority) };
            }

            function renderPlanCheck() {
                const cropId = String(plan.cropFilterId || "");
                const chartScope = ["combined", "self", "csa", "sales"].includes(String(state.planCheckScope || "")) ? String(state.planCheckScope) : "combined";
                planCheckScopeSel.value = chartScope;
                const visibleCrops = cropId
                    ? (plan.crops || []).filter(crop => String(crop && crop.id || "") === cropId)
                    : (plan.crops || []);
                const chartModel = PlanMath.buildPlanChartModel(runtime.weekly, cropId, { scope: chartScope });
                const chartSummary = PlanMath.summarizePlanChartModel(chartModel);
                const scopedRevenue = summarizePlanCheckRevenue(cropId, chartScope);
                const planWarnings = wholePlanWarningItems(); // CHANGE
                const firstWarningTarget = planWarnings.find(warning => warning && warning.target); // CHANGE
                renderStripBox(planCheckBox, {
                    title: "Plan Check",
                    expanded: true, collapsible: false, // CHANGE: selecting the tab is the only outer reveal action.
                    summaryChips: planWarnings.length ? [
                        createWarningChipWithDetails("Whole plan warnings", String(planWarnings.length), "warning", null, { primaryTarget: firstWarningTarget && firstWarningTarget.target || { area: "plan-check", section: "diagnostics" }, diagnosticsLabel: "All warnings" })
                    ] : [], // CHANGE
                    mountWhenCollapsed: true,
                    renderDetails: details => { details.appendChild(planCheckGrid); details.appendChild(diagnosticsBox); }
                });
                if (!state.planCheckExpanded) chartTooltip.style.display = "none";
                updateChartLegendState();
                chartHiddenMessage.style.display = visibleChartSeriesIds.size === 0 ? "block" : "none";
                chartHitModel = drawPlanChart(canvas, chartModel, visibleChartSeriesIds);
                const { metrics, sources, channels, priorities } = planCheckBreakdown(cropId, chartScope, visibleCrops);
                const statusGroups = planCheckStatusGroups(metrics);
                const firstShort = chartModel.find(week => week.shortKg > EPS);
                const coverage = chartSummary.targetKg > EPS ? Math.round(100 * chartSummary.usableSupplyKg / chartSummary.targetKg) + "%" : "—";
                const extraPlants = metrics.reduce((total, metric) => {
                    if (metric.shortKg <= EPS) return total;
                    return metric.crop.kgPerPlant > 0 ? total + PlanMath.wholePlants(metric.shortKg, metric.crop.kgPerPlant) : NaN;
                }, 0); // CHANGE
                const overview = document.createElement("div");
                overview.className = "yp-check-overview";
                overview.append(
                    createChip("Extra plants (min.)", Number.isFinite(extraPlants) ? String(extraPlants) : "Check yield", extraPlants ? "warning" : "neutral", null, { title: "Each crop’s shortage divided by its yield and rounded up. Harvest timing and shelf life can increase the count in Allocate." }),
                    createChip("First shortage", firstShort?.week || "None", firstShort ? "danger" : "neutral"),
                    createChip("Coverage", coverage, !chartSummary.targetKg ? "neutral" : firstShort ? "warning" : "success"),
                    createChip("Projected waste", formatKg(chartSummary.expiredKg), chartSummary.expiredKg > EPS ? "warning" : "neutral", null, chartSummary.expiredKg > EPS ? { title: 'Inspect projected inventory that expires before use.', primaryTarget: { area: 'plan-check', chipKind: 'expired' }, chipKind: 'expired' } : null)
                );
                setChipRow(planCheckSummary, [
                    overview,
                    createPlanCheckStatusBadge("Short", "danger", statusGroups.short, "plan-check-status-short"), // CHANGE
                    createPlanCheckStatusBadge("Good", "success", statusGroups.good, "plan-check-status-good"), // CHANGE
                    createPlanCheckStatusBadge("Excess", "success", statusGroups.excess, "plan-check-status-excess"), // CHANGE
                    createChip("Target", formatKg(chartSummary.targetKg), "primary"),
                    createChip("Projected harvest", formatKg(chartSummary.harvestKg), chartSummary.harvestKg > EPS ? "success" : "neutral"),
                    createChip("Usable", formatKg(chartSummary.usableSupplyKg), chartSummary.usableSupplyKg > EPS ? "success" : "neutral"),
                    createChip("Total potential", formatMoney(scopedRevenue.potentialRevenue), "neutral"),
                    createChip("Total fulfilled", formatMoney(scopedRevenue.fulfilledRevenue), scopedRevenue.fulfilledRevenue > EPS ? "success" : "neutral")
                ]);
                const note = document.createElement("span");
                note.className = "yp-plan-check-note";
                note.style.cssText = "flex-basis:100%;font-size:12px;color:var(--trellis-surface-muted,#666)";
                note.textContent = "Extra plants assume all yield arrives in time. Projected waste counts inventory that expires before use." +
                    (chartScope === "combined" ? "" : " Harvest, inventory and expiry are shared across channels for the selected crops.");
                planCheckSummary.appendChild(note);

                const rows = metrics.map(metric => {
                    const { crop } = metric;
                    const revenue = summarizePlanCheckRevenue(crop.id, chartScope);
                    return `<tr data-plan-check-crop-id="${htmlAttr(crop.id)}" data-plan-check-row-kind="${(metric.status === "Short" || metric.status === "Expired / timing issue" || metric.status === "Missing data") ? "crop-problem" : "crop"}"><td>${mxUtils.htmlEntities(cropLabel(crop))}</td><td>${metric.targetKg.toFixed(1)}</td><td>${metric.harvestKg.toFixed(1)}</td><td>${metric.usableSupplyKg.toFixed(1)}</td><td>${metric.shortKg.toFixed(1)}</td><td>${metric.expiredKg.toFixed(1)}</td><td>${formatMoney(revenue.potentialRevenue)}</td><td>${formatMoney(revenue.fulfilledRevenue)}</td><td>${mxUtils.htmlEntities(metric.status)}</td></tr>`; // CHANGE: attention navigation can scroll to the matching crop row.
                }).join("");
                const channelRows = channels.map(metric => `<tr><td>${mxUtils.htmlEntities(metric.label)}</td><td>${metric.targetKg.toFixed(1)}</td><td>${metric.usableSupplyKg.toFixed(1)}</td><td>${metric.shortKg.toFixed(1)}</td><td>${metric.lineCount}</td><td>${formatMoney(metric.potentialRevenue)}</td><td>${formatMoney(metric.fulfilledRevenue)}</td><td>${metric.shortKg > EPS ? "Short" : "OK"}</td></tr>`).join("");
                const priorityRows = priorities.map(metric => `<tr><td>${mxUtils.htmlEntities("Level " + metric.priority)}</td><td>${metric.targetKg.toFixed(1)}</td><td>${metric.usableSupplyKg.toFixed(1)}</td><td>${metric.shortKg.toFixed(1)}</td><td>${formatMoney(metric.potentialRevenue)}</td><td>${formatMoney(metric.fulfilledRevenue)}</td></tr>`).join("");
                const shortageHead = sources.map(({ label }) => `<th>${label} demand</th><th>${label} short</th>`).join("");
                const shortageRows = chartModel.map((week, index) => {
                    if (week.shortKg <= EPS) return "";
                    const cells = sources.map(({ weeks }) => `<td>${weeks[index].targetKg.toFixed(1)}</td><td>${weeks[index].shortKg.toFixed(1)}</td>`).join("");
                    return `<tr data-plan-check-row-kind="shortage-weeks"><td>${mxUtils.htmlEntities(week.week)}</td>${cells}</tr>`;
                }).join("");
                totalsBox.innerHTML =
                    `
                    <div style="font-weight:700;margin-bottom:6px;">Plan Check totals</div>
                    <table style="width:100%;border-collapse:collapse;"><thead><tr><th>Crop</th><th>Target</th><th>Projected harvest</th><th>Usable</th><th>Short</th><th>Expired</th><th>Potential</th><th>Fulfilled</th><th>Status</th></tr></thead><tbody>${rows || '<tr><td colspan="9">No crops.</td></tr>'}</tbody></table>
                    <div style="font-weight:700;margin:10px 0 6px;">Channels</div>
                    <table style="width:100%;border-collapse:collapse;"><thead><tr><th>Channel</th><th>Demand</th><th>Usable</th><th>Short</th><th>Lines</th><th>Potential</th><th>Fulfilled</th><th>Status</th></tr></thead><tbody>${channelRows || '<tr><td colspan="8">No channels.</td></tr>'}</tbody></table>
                    <div style="font-weight:700;margin:10px 0 6px;">Priorities</div>
                    <table style="width:100%;border-collapse:collapse;"><thead><tr><th>Priority</th><th>Demand</th><th>Usable</th><th>Short</th><th>Potential</th><th>Fulfilled</th></tr></thead><tbody>${priorityRows || '<tr><td colspan="6">No priority breakdown for this scope.</td></tr>'}</tbody></table>
                    <div style="font-weight:700;margin:10px 0 6px;">Shortage weeks</div>
                    <table style="width:100%;border-collapse:collapse;"><thead><tr><th>Week</th>${shortageHead}</tr></thead><tbody>${shortageRows || `<tr><td colspan="${1 + 2 * sources.length}">No shortage weeks.</td></tr>`}</tbody></table>
                    <div style="margin-top:9px;"><strong>Value:</strong> Scope potential ${formatMoney(scopedRevenue.potentialRevenue)} | Scope fulfilled ${formatMoney(scopedRevenue.fulfilledRevenue)}.</div>`;
                for (const cell of totalsBox.querySelectorAll("th,td")) cell.style.cssText = "border:1px solid var(--trellis-surface-border,#ddd);padding:4px;text-align:left;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                const cropRows = totalsBox.querySelectorAll("table:first-of-type tbody tr");
                metrics.forEach((metric, index) => {
                    if (chartScope !== "combined") return;
                    const { crop } = metric;
                    const statusCell = cropRows[index] && cropRows[index].cells && cropRows[index].cells[8];
                    if (!statusCell || !metric || !cropHasDiagnostics(crop.id)) return;
                    const diagnostics = createDiagnosticsChip("Details", statusTone(metric.status), cropValidationResults(crop.id), null, { popoverTitle: `${cropLabel(crop)} checks` }); // CHANGE // CHANGE: plain-language UI.
                    if (diagnostics) statusCell.appendChild(document.createTextNode(" "));
                    if (diagnostics) statusCell.appendChild(diagnostics);
                });
                diagnosticsBox.innerHTML = dashboard.diagnostics.length
                    ? `<div style="font-weight:700;margin-bottom:5px;">Whole plan checks</div><ul style="margin:0 0 0 18px;padding:0;">${dashboard.diagnostics.map(message => `<li>${mxUtils.htmlEntities(message)}</li>`).join("")}</ul>`
                    : `<div style="color:var(--trellis-green,${YP_COLORS.success});font-weight:700;">Whole plan checks passed.</div>`;
            }

            /** View controls never change the plan; keep the same allowlist for rendering and event guards. */ // CHANGE
            function isPlannerViewControl(control) { // CHANGE
                return [yearInput, cropFilterSel, cropSearchInput, planCheckScopeSel, close, exportButton, promptDiscard, promptCancel].includes(control) || control.matches('[data-year-plan-tab],button[aria-expanded]'); // CHANGE
            } // CHANGE

            /** Freeze mutation controls, retain the current draft, and leave inspection controls usable. */ // CHANGE
            function syncPlannerAccess() { // CHANGE
                if (!SessionController.isActive(session)) return; // CHANGE
                if (!plannerIdentityIsCurrent()) { accessLost = true; SessionController.close(); return; } // CHANGE
                const editable = plannerCanEdit(); // CHANGE
                if (accessWasEditable && !editable) { accessLost = true; addCropOptionsLoadVersion++; growthStageCacheVersion++; session.expiredHarvestRequestVersion = harvestRequestVersion++; } // CHANGE
                accessWasEditable ||= editable; // CHANGE
                accessNotice.hidden = editable; // CHANGE
                const notice = editable ? '' : 'Read only. ' + (accessLost ? 'Access changed; unsaved work is retained here. Export it before discarding or reopening.' : 'You may inspect and export this plan, but cannot change this owner workspace.'); if (accessNotice.textContent !== notice) accessNotice.textContent = notice; // CHANGE
                renderProjectCommercialControl(); // NEW: project permissions and historical locks are independent of individual sales switches.
                if (editable && !accessDisabledControls.size) return; // CHANGE: ordinary rendering must not traverse and rewrite editable controls.
                for (const control of card.querySelectorAll('button,input,select,textarea')) { // CHANGE
                    if (isPlannerViewControl(control) || commercialBox.contains(control)) continue; // CHANGE: the project control maintains its own stricter disabled state.
                    if (!editable) { if (!accessDisabledControls.has(control)) accessDisabledControls.set(control, control.disabled); if (!control.disabled) control.disabled = true; } // CHANGE
                    else if (accessDisabledControls.has(control)) { control.disabled = accessDisabledControls.get(control); accessDisabledControls.delete(control); } // CHANGE
                } // CHANGE
            } // CHANGE

            function renderFooter() {
                const dirty = YearPlanDashboard.isDirty(state, plan);
                const commitReady = isCommitReady(); // CHANGE
                save.textContent = commitReady ? "Save" : "Save draft"; // CHANGE
                saveClose.textContent = commitReady ? "Save & Close" : "Save draft & Close"; // CHANGE
                promptSave.textContent = commitReady ? "Save and Close" : "Save draft and close"; // CHANGE
                exportButton.textContent = loadedDraftForCurrentYear || !commitReady ? "Export draft" : "Export"; // CHANGE
                reset.textContent = loadedDraftForCurrentYear ? "Discard draft" : (loadedExistingForCurrentYear ? "Reset" : "Clear"); // CHANGE
                save.title = commitReady ? "Save this year’s plan for Allocate." : "Keep unfinished work as a draft. Allocate will still use the last saved plan.";
                saveClose.title = save.title + " Close the year planner after saving."; // CHANGE
                promptSave.title = saveClose.title; // CHANGE
                exportButton.title = loadedDraftForCurrentYear || !commitReady ? "Export the current draft as JSON." : "Export this year plan as JSON."; // CHANGE
                reset.title = loadedDraftForCurrentYear ? "Delete the saved draft and reload the committed plan, if any." : loadedExistingForCurrentYear ? "Delete the saved plan for this year and start an empty plan." : "Clear the current plan for this year."; // CHANGE
                if (state.validationState === "invalid" && state.lastDraftSavedAt) footerStatus.textContent = `Draft saved ${state.lastDraftSavedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}; validation failed`; // CHANGE
                else if (state.validationState === "invalid") footerStatus.textContent = "Validation failed";
                else if (dirty) footerStatus.textContent = "Unsaved changes";
                else if (loadedDraftForCurrentYear && state.lastDraftSavedAt) footerStatus.textContent = `Draft saved ${state.lastDraftSavedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`; // CHANGE
                else if (loadedDraftForCurrentYear) footerStatus.textContent = "Loaded draft"; // CHANGE
                else if (state.lastSavedAt) footerStatus.textContent = `Last saved ${state.lastSavedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
                else footerStatus.textContent = loadedExistingForCurrentYear ? "Loaded saved plan" : "New plan";
                headerStatus.textContent = footerStatus.textContent;
                closePrompt.style.display = state.closePromptOpen ? "flex" : "none";
                footerActions.style.display = state.closePromptOpen ? "none" : "flex";
                headerActions.style.display = state.closePromptOpen ? "none" : "flex";
                if (dashboard) renderSummary();
                syncPlannerAccess(); // CHANGE
            }

            function captureDateRangeSnapshot() {
                const csa = plan && plan.csa ? plan.csa : {};
                return {
                    csa: JSON.stringify({
                        start: String(csa.start || ""),
                        end: String(csa.end || ""),
                        components: (Array.isArray(csa.components) ? csa.components : []).map(component => ({
                            cropId: String(component && component.cropId || ""),
                            start: String(component && component.start || ""),
                            end: String(component && component.end || "")
                        }))
                    }),
                    demand: JSON.stringify(((plan && plan.demands) || []).map(line => ({
                        id: String(line && line.id || ""),
                        from: String(line && line.from || ""),
                        to: String(line && line.to || "")
                    }))),
                    selfSufficiency: JSON.stringify(((plan && plan.selfSufficiency && plan.selfSufficiency.lines) || []).map(line => ({
                        id: String(line && line.id || ""),
                        from: String(line && line.from || ""),
                        to: String(line && line.to || "")
                    })))
                };
            }

            function refreshDerived(beforeDateRanges, renderOptions) {
                if (session.holdLost || !SessionController.isActive(session)) return; // NEW
                const commercial = !window.TrellisProjectLicense || window.TrellisProjectLicense.commercialEnabled(ui, currentYear); // NEW
                const options = { ...(renderOptions || {}), ...(lastProjectCommercialMode !== commercial ? { rebuildCsa: true, rebuildDemand: true } : {}) }; lastProjectCommercialMode = commercial; // CHANGE: rebuild controls on policy changes to restore their ordinary per-section disabled states.
                if (((plan && plan.crops) || []).length && state.saveValidationErrors.length) state.saveValidationErrors = []; // CHANGE: clear save-only empty-plan errors as soon as the plan has a crop.
                const beforeRecalculation = captureDateRangeSnapshot();
                PlanSchema.clearUnavailableQuantityUnits(plan); // CHANGE: package edits immediately clear row units that no longer exist.
                runtime = PlanRuntimeService.recalculate(moduleCell, currentYear, plan);
                const dirty = state.baselineSnapshot ? YearPlanDashboard.isDirty(state, plan) : false;
                if (dirty && !resetting && options.notifyEdit !== false) plannerHold?.touch(); // CHANGE: save-time recalculation already owns editing access.
                dashboard = YearPlanDashboard.compute(plan, runtime, { dirty, extraDiagnostics: state.extraDiagnostics, extraValidationErrors: state.saveValidationErrors }); // CHANGE: include save-only validation after failed saves.
                const demandErrors = PlanSchema.validateDemand(plan);
                const selfSufficiencyErrors = PlanSchema.validateSelfSufficiency(plan);
                const hadDemandErrors = state.hadDemandErrors;
                const hadSelfSufficiencyErrors = state.hadSelfSufficiencyErrors; // NEW
                const expansionChanges = YearPlanDashboard.syncExpansionState(state, dashboard, PlanSchema.validateCsa(plan), demandErrors, selfSufficiencyErrors);
                if (demandErrors.length && !hadDemandErrors) {
                    for (const error of demandErrors) {
                        const target = error && error.target || {};
                        const line = target.lineId
                            ? (plan.demands || []).find(item => String(item && item.id || "") === String(target.lineId))
                            : (target.lineIndex !== undefined ? (plan.demands || [])[Math.max(0, Math.trunc(Number(target.lineIndex) || 0))] : null);
                        if (line) {
                            state.collapsedDemandLineIds.delete(String(line.id || ""));
                            state.collapsedDemandChannelIds.delete(String(line.channelId || ""));
                        } else if (target.channelId) {
                            state.collapsedDemandChannelIds.delete(String(target.channelId));
                        } else {
                            for (const item of (plan.demands || [])) state.collapsedDemandChannelIds.delete(String(item && item.channelId || ""));
                        }
                    }
                }
                if (selfSufficiencyErrors.length && !hadSelfSufficiencyErrors) { // NEW
                    for (const error of selfSufficiencyErrors) { // NEW
                        const target = error && error.target || {}; // NEW
                        const line = target.selfLineId // NEW
                            ? ((plan.selfSufficiency && plan.selfSufficiency.lines) || []).find(item => String(item && item.id || "") === String(target.selfLineId)) // NEW
                            : (target.selfLineIndex !== undefined ? ((plan.selfSufficiency && plan.selfSufficiency.lines) || [])[Math.max(0, Math.trunc(Number(target.selfLineIndex) || 0))] : null); // NEW
                        if (line) state.collapsedSelfSufficiencyLineIds.delete(String(line.id || "")); // NEW
                    } // NEW
                } // NEW
                state.selectedCropId = YearPlanDashboard.resolveSelectedCropId(plan.crops, state.selectedCropId, 0);
                const afterRecalculation = captureDateRangeSnapshot();
                const comparisonSnapshot = beforeDateRanges || beforeRecalculation;
                const csaDatesChanged = comparisonSnapshot.csa !== afterRecalculation.csa
                    || beforeRecalculation.csa !== afterRecalculation.csa;
                const demandDatesChanged = comparisonSnapshot.demand !== afterRecalculation.demand
                    || beforeRecalculation.demand !== afterRecalculation.demand;
                const selfSufficiencyDatesChanged = comparisonSnapshot.selfSufficiency !== afterRecalculation.selfSufficiency
                    || beforeRecalculation.selfSufficiency !== afterRecalculation.selfSufficiency;
                fillCropFilter(); // CHANGE: planned-crop selector package labels track package edits immediately.
                renderSummary();
                renderCropList();
                renderSelfSufficiencyStrip(!!options.rebuildSelfSufficiency || expansionChanges.selfSufficiencyChanged || (state.selfSufficiencyExpanded && selfSufficiencyDatesChanged));
                renderCsa(!!options.rebuildCsa || expansionChanges.csaChanged || (state.csaExpanded && csaDatesChanged));
                renderDemandStrip(!!options.rebuildDemand || expansionChanges.demandChanged || (state.demandExpanded && demandDatesChanged));
                renderCropPlan(false);
                renderPlanCheck();
                renderFooter();
                syncEditorDerived();
                syncDemandDerived();
                syncCsaDerived();
                applyProjectCommercialState(); // NEW: apply after derived controls so local enable switches cannot escape the project gate.
                closeDiagnosticsPopovers(null); // CHANGE: remove stale layer-hosted popovers after rerenders.
                scheduleNutritionLoad();
                return runtime;
            }

            /** Confirm a shared metadata edit without committing or discarding the mounted planner draft. */ // NEW
            async function changeProjectCommercialMode(commercial) { // NEW
                const selectedYear = currentYear, policy = window.TrellisProjectLicense; // NEW
                if (changingCommercialMode || !plannerCanEdit() || selectedYear < policy.currentYear() || !window.TrellisProjectLocation?.canEdit(ui)) { renderProjectCommercialControl(); return; } // NEW
                changingCommercialMode = true; commercialError.hidden = true; renderProjectCommercialControl(); // NEW
                try { // NEW
                    await policy.changeMode(ui, commercial, { parentEditor: plannerHold, element: commercialBox, isCurrent: () => SessionController.isActive(session) && plannerCanEdit() && currentYear === selectedYear }); // NEW
                } catch (error) { // NEW
                    if (SessionController.isActive(session) && plannerContextIsCurrent()) { commercialError.textContent = error.message; commercialError.hidden = false; } // NEW
                } finally { // NEW
                    changingCommercialMode = false; if (SessionController.isActive(session) && plannerContextIsCurrent()) refreshDerived(null, { notifyEdit: false }); // NEW
                } // NEW
            } // NEW
            /** The viewed year's effective mode controls visibility; only current/future years may change it. */ // NEW
            function renderProjectCommercialControl() { // NEW
                if (!commercialToggle) return; // NEW
                const policy = window.TrellisProjectLicense, year = policy.currentYear(), historical = currentYear < year, editable = plannerCanEdit() && !!window.TrellisProjectLocation?.canEdit(ui); // NEW
                commercialToggle.update(policy.commercialEnabled(ui, currentYear), changingCommercialMode || historical || !editable); // NEW
                const note = historical ? 'Commercial mode for ' + currentYear + ' is preserved. Past-year mode cannot be changed.' : 'Applies to every garden from ' + year + ' onward.' + (!editable ? (graph.__trellisUsers?.usesProjectOwnership?.() ? ' Only Project Owners can change this mode in an editable project.' : ' Only a project administrator in an editable project may change this mode.') : ''); // NEW
                if (commercialNote.textContent !== note) commercialNote.textContent = note; // NEW
            } // NEW
            /** Hide retained commercial sections while preserving the calculation and mutation guards. */ // CHANGE
            function applyProjectCommercialState() { // NEW
                const commercial = !window.TrellisProjectLicense || window.TrellisProjectLicense.commercialEnabled(ui, currentYear); // NEW
                renderProjectCommercialControl(); // NEW
                for (const box of [demandBox, csaBox]) { // NEW
                    box.hidden = !commercial; // CHANGE: section data and expansion state remain mounted when commercial mode is off.
                    for (const control of box.querySelectorAll('input,select,textarea,button')) { // NEW
                        if (control.tagName === 'BUTTON' && /^(Expand|Collapse)$/.test(control.textContent.trim())) continue; // NEW
                        if (!commercial) { if (!control.hasAttribute('data-project-commercial-disabled')) control.setAttribute('data-project-commercial-disabled', String(control.disabled)); control.disabled = true; } // NEW
                        else if (control.hasAttribute('data-project-commercial-disabled')) { control.disabled = control.getAttribute('data-project-commercial-disabled') === 'true'; control.removeAttribute('data-project-commercial-disabled'); } // NEW
                    } // NEW
                } // NEW
            } // NEW

            async function getVarietyRows(plantId, manifestId = '') { // CHANGE
                const key = String(plantId || '') + (manifestId ? ':' + manifestId : ''); // CHANGE
                let rows = varietyCache.get(key);
                if (!rows) {
                    rows = await DbClient.forPin(manifestId).queryVarietiesByPlantId(plantId); // CHANGE
                    varietyCache.set(key, rows);
                }
                return rows;
            }

            const ADD_VARIETY_VALUE = "__ADD_VARIETY__"; // CHANGE
            const TRELLIS_DEFAULT_VARIETY_PROFILES = Object.freeze([ // CHANGE
                { name: "Very early maturity", maturityClass: "very_early" },
                { name: "Early maturity", maturityClass: "early" },
                { name: "Mid maturity", maturityClass: "mid" },
                { name: "Late maturity", maturityClass: "late" },
                { name: "Very late maturity", maturityClass: "very_late" }
            ]); // CHANGE
            const TRELLIS_DEFAULT_VARIETY_ORDER = new Map(TRELLIS_DEFAULT_VARIETY_PROFILES.map((profile, index) => [`${profile.name}|${profile.maturityClass}`, index])); // CHANGE

            function normalizeVarietyMaturityClass(value) { // CHANGE
                const key = String(value || "").trim().toLowerCase(); // CHANGE
                return ["very_early", "early", "mid", "late", "very_late"].includes(key) ? key : ""; // CHANGE
            } // CHANGE

            function trellisDefaultVarietyOrder(row) { // CHANGE
                const name = String(row && row.variety_name || "").trim(); // CHANGE
                const maturityClass = normalizeVarietyMaturityClass(row && row.maturity_class); // CHANGE
                const order = TRELLIS_DEFAULT_VARIETY_ORDER.get(`${name}|${maturityClass}`); // CHANGE
                return Number.isInteger(order) ? order : -1; // CHANGE
            } // CHANGE

            function isTrellisDefaultVariety(row) { // CHANGE
                return trellisDefaultVarietyOrder(row) >= 0; // CHANGE
            } // CHANGE

            function compareUserVarietyRows(a, b) { // CHANGE
                return String(a && (a.variety_name || a.variety_id) || "").localeCompare(String(b && (b.variety_name || b.variety_id) || ""), undefined, { sensitivity: "base" }); // CHANGE
            } // CHANGE

            function compareDefaultVarietyRows(a, b) { // CHANGE
                const ao = trellisDefaultVarietyOrder(a); // CHANGE
                const bo = trellisDefaultVarietyOrder(b); // CHANGE
                if (ao !== bo) return ao - bo; // CHANGE
                return compareUserVarietyRows(a, b); // CHANGE
            } // CHANGE

            function splitVarietyRowsBySource(rows) { // CHANGE
                const defaults = []; // CHANGE
                const users = []; // CHANGE
                for (const row of Array.isArray(rows) ? rows : []) { // CHANGE
                    if (isTrellisDefaultVariety(row)) defaults.push(row); // CHANGE
                    else users.push(row); // CHANGE
                } // CHANGE
                defaults.sort(compareDefaultVarietyRows); // CHANGE
                users.sort(compareUserVarietyRows); // CHANGE
                return { defaults, users }; // CHANGE
            } // CHANGE

            function appendVarietyOptions(select, rows, desired, unavailableLabel) { // CHANGE
                select.innerHTML = ""; // CHANGE
                const { defaults, users } = splitVarietyRowsBySource(rows); // CHANGE
                const makeOption = (label, value) => new Option(String(label), String(value)); // CHANGE
                const appendRowOption = (parent, row) => parent.appendChild(makeOption(String(row.variety_name || row.variety_id), String(row.variety_id))); // CHANGE
                const baseOption = makeOption("(base plant)", ""); // CHANGE
                const addOption = makeOption("Add variety...", ADD_VARIETY_VALUE); // CHANGE
                if (defaults.length && users.length) { // CHANGE
                    select.appendChild(baseOption); // CHANGE
                    const defaultsGroup = document.createElement("optgroup"); // CHANGE
                    defaultsGroup.label = "Trellis defaults"; // CHANGE
                    defaults.forEach(row => appendRowOption(defaultsGroup, row)); // CHANGE
                    select.appendChild(defaultsGroup); // CHANGE
                    const usersGroup = document.createElement("optgroup"); // CHANGE
                    usersGroup.label = "Your varieties"; // CHANGE
                    usersGroup.appendChild(addOption); // CHANGE
                    users.forEach(row => appendRowOption(usersGroup, row)); // CHANGE
                    select.appendChild(usersGroup); // CHANGE
                } else if (defaults.length) { // CHANGE
                    select.appendChild(baseOption); // CHANGE
                    const defaultsGroup = document.createElement("optgroup"); // CHANGE
                    defaultsGroup.label = "Trellis defaults"; // CHANGE
                    defaults.forEach(row => appendRowOption(defaultsGroup, row)); // CHANGE
                    select.appendChild(defaultsGroup); // CHANGE
                    const usersGroup = document.createElement("optgroup"); // CHANGE
                    usersGroup.label = "Your varieties"; // CHANGE
                    usersGroup.appendChild(addOption); // CHANGE
                    select.appendChild(usersGroup); // CHANGE
                } else { // CHANGE
                    select.appendChild(baseOption); // CHANGE
                    select.appendChild(addOption); // CHANGE
                    users.forEach(row => appendRowOption(select, row)); // CHANGE
                } // CHANGE
                if (desired && !rows.some(row => String(row.variety_id) === desired)) select.appendChild(makeOption(`${unavailableLabel || desired} (unavailable)`, desired)); // CHANGE
                select.value = desired && Array.from(select.options).some(option => option.value === desired) ? desired : ""; // CHANGE
            } // CHANGE

            function requestVarietyEditor(plantId, varietyId, cropId) { // CHANGE
                const requestId = Env.uid("variety_request"); // CHANGE
                const detail = { requestId, cropId: cropId ? String(cropId) : "", plantId: Number(plantId), varietyId: varietyId == null || varietyId === "" ? null : Number(varietyId), startVarietyMode: varietyId == null || varietyId === "" ? "add" : "edit", year: currentYear, moduleCell }; // CHANGE
                graph.fireEvent(new mxEventObject("usl:openVarietyEditor", "cropId", detail.cropId, "plantId", detail.plantId, "varietyId", detail.varietyId, "startVarietyMode", detail.startVarietyMode, "requestId", requestId, "year", detail.year, "moduleCell", moduleCell)); // CHANGE
                window.dispatchEvent(new CustomEvent("usl:openVarietyEditor", { detail })); // CHANGE
                return requestId; // CHANGE
            } // CHANGE

            async function loadVarieties(crop, select) {
                const loadingScope = window.TrellisLoading?.begin('year-plan-load'); // NEW: explicit work owns temporary background scheduling.
                try { // NEW
                    if (loadingScope) await loadingScope.ready; // NEW

                const key = String(crop.plantId || "");
                select.disabled = true;
                try {
                    const rows = await getVarietyRows(key, crop.referenceManifestId); // CHANGE
                    if (!SessionController.isActive(session) || selectedCrop() !== crop || editorRefs.variety !== select) return;
                    const desired = crop.varietyId == null ? "" : String(crop.varietyId);
                    appendVarietyOptions(select, rows, desired, crop.variety); // CHANGE
                } catch (error) {
                    if (SessionController.isActive(session)) {
                        select.innerHTML = "";
                        select.appendChild(new Option(crop.variety || "(varieties unavailable)", crop.varietyId == null ? "" : String(crop.varietyId)));
                    }
                } finally {
                    if (SessionController.isActive(session) && editorRefs.variety === select) select.disabled = false;
                }
                } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
            }

            async function loadMethods(crop, select, diagnostic) {
                const loadingScope = window.TrellisLoading?.begin('year-plan-load'); // NEW: explicit work owns temporary background scheduling.
                try { // NEW
                    if (loadingScope) await loadingScope.ready; // NEW

                const key = String(crop.plantId || '') + (crop.referenceManifestId ? ':' + crop.referenceManifestId : ''); // CHANGE
                select.disabled = true;
                try {
                    let rows = methodCache.get(key);
                    if (!rows) {
                        rows = await DbClient.forPin(crop.referenceManifestId).queryPlantingMethodsForPlantId(crop.plantId); // CHANGE
                        methodCache.set(key, rows);
                    }
                    if (!SessionController.isActive(session) || selectedCrop() !== crop || editorRefs.method !== select) return;
                    select.innerHTML = "";
                    const current = String(crop.method || "").trim();
                    const options = YearPlanDashboard.buildMethodOptions(rows, current);
                    for (const option of options) {
                        const element = new Option(option.label, option.value);
                        element.dataset.methodCategoryId = option.methodCategoryId || "";
                        select.appendChild(element);
                    }
                    diagnostic.textContent = options.some(option => option.value === current && option.unavailable)
                        ? "This planting method is no longer listed. Your selection is kept until you change it." // CHANGE: plain-language UI.
                        : "";
                    const selectedOption = options.find(option => option.value === String(crop.method || "")) || null;
                    if (!current && options.length) {
                        crop.method = String(options[0].value);
                        crop.methodCategoryId = String(options[0].methodCategoryId || "");
                    } else if (selectedOption && !crop.methodCategoryId) {
                        crop.methodCategoryId = String(selectedOption.methodCategoryId || "");
                    }
                    select.value = String(crop.method || "");
                    if (!current && crop.method) refreshDerived();
                } catch (error) {
                    if (SessionController.isActive(session)) {
                        select.innerHTML = "";
                        select.appendChild(new Option(String(crop.method || "(unavailable)"), String(crop.method || "")));
                        diagnostic.textContent = "Planting methods could not load. Your selection is kept."; // CHANGE: plain-language UI.
                    }
                } finally {
                    if (SessionController.isActive(session) && editorRefs.method === select) select.disabled = false;
                }
                } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
            }

            /** Loads current active defaults; only Mature is synthesized for legacy plans. */ // CHANGE
            async function getGrowthStages(plantId, manifestId = '') { // CHANGE
                const key = String(plantId || '') + (manifestId ? ':' + manifestId : ''); // CHANGE
                if (!growthStageCache.has(key)) { // CHANGE
                    const cacheVersion = growthStageCacheVersion; // CHANGE
                    const scheduler = manifestId && window.USL?.scheduler?.forGarden ? window.USL.scheduler.forGarden(graph.__trellisReferences.consumerCell(moduleCell, manifestId)) : referenceScheduler || window.USL?.scheduler; // CHANGE
                    const stages = scheduler && scheduler.listGrowthStagesForPlanCrop ? await scheduler.listGrowthStagesForPlanCrop(plantId) : [{ stageKey: "mature", stageLabel: "Mature", gddRatio: 1, spacingRatio: 1, plantDiameterRatio: 1, plantHeightRatio: 1, yieldRatio: 1 }]; // CHANGE
                    if (cacheVersion !== growthStageCacheVersion) return getGrowthStages(plantId, manifestId); // CHANGE: use the current generation rather than caching a stale response.
                    growthStageCache.set(key, stages); // CHANGE
                } // CHANGE
                return growthStageCache.get(key); // CHANGE
            } // CHANGE
            function applyGrowthStageDefaults(crop, stages) { // CHANGE
                const stage = stages.find(item => item.stageKey === PlanSchema.normalizeGrowthStageKey(crop.growthStageKey)); // CHANGE
                const previousAvailability = crop.__growthStageUnavailable || ""; // CHANGE
                crop.__growthStageUnavailable = stage ? "" : "Growth stage is deleted or inactive: " + crop.growthStageLabel; // CHANGE
                if (!stage) return previousAvailability !== crop.__growthStageUnavailable; // CHANGE: retain saved demand and settings without substituting a stage.
                const before = JSON.stringify([crop.growthStage, crop.kgPerPlant]); // CHANGE
                crop.growthStage = PlanSchema.growthStageSnapshot(stage); crop.growthStageKey = stage.stageKey; crop.growthStageLabel = stage.stageLabel; // CHANGE
                if (crop.kgPerPlantMode !== "manual") crop.kgPerPlant = resolveDefaultKgPerPlant(crop); // CHANGE
                return previousAvailability !== crop.__growthStageUnavailable || before !== JSON.stringify([crop.growthStage, crop.kgPerPlant]); // CHANGE
            } // CHANGE
            async function loadGrowthStageControl(crop, select, note) {
                const loadingScope = window.TrellisLoading?.begin('year-plan-load'); // NEW: explicit work owns temporary background scheduling.
                try { // NEW
                    if (loadingScope) await loadingScope.ready; // NEW
 // CHANGE
                select.disabled = true; // CHANGE
                try { // CHANGE
                    const stages = await getGrowthStages(crop.plantId, crop.referenceManifestId); // CHANGE
                    if (!SessionController.isActive(session) || selectedCrop() !== crop || editorRefs.growthStage !== select) return; // CHANGE
                    select.innerHTML = ""; // CHANGE
                    stages.forEach(stage => select.appendChild(new Option(stage.stageLabel, stage.stageKey))); // CHANGE
                    if (!stages.some(stage => stage.stageKey === crop.growthStageKey)) select.appendChild(new Option(crop.growthStageLabel + " (unavailable)", crop.growthStageKey)); // CHANGE
                    select.value = crop.growthStageKey; note.textContent = crop.__growthStageUnavailable || ""; // CHANGE
                } catch (error) { note.textContent = "Growth stages could not be loaded; allocation is unavailable until defaults can be checked."; } // CHANGE
                finally { if (SessionController.isActive(session) && editorRefs.growthStage === select) select.disabled = false; } // CHANGE
                } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
            } // CHANGE

            function renderBasics(crop, content) {
                const grid = document.createElement("div");
                grid.className = "yp-field-grid";
                const plant = mkInput("text", crop.plant || "", 0);
                plant.disabled = true;
                setYearPlanField(plant, "plantId", { cropId: crop.id });
                const varietyRow = document.createElement("div");
                varietyRow.className = "yp-row";
                const variety = document.createElement("select");
                variety.style.cssText = "padding:5px 6px;border:1px solid var(--trellis-control-border,#bbb);border-radius:6px;flex:1 1 180px;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                setYearPlanField(variety, "varietyId", { cropId: crop.id });
                const addVariety = mkBtn("+", "add");
                function syncVarietyActionButton() { // CHANGE
                    const editing = crop.varietyId !== null && crop.varietyId !== undefined && crop.varietyId !== ""; // CHANGE
                    addVariety.title = editing ? "Edit variety" : "Add variety"; // CHANGE
                    addVariety.setAttribute("aria-label", addVariety.title); // CHANGE
                    addVariety.setAttribute("data-year-plan-variety-action", editing ? "edit" : "add"); // CHANGE
                    setButtonSvgIcon(addVariety, editing ? yearPlanPencilIconSvg() : "", "+"); // CHANGE
                } // CHANGE
                varietyRow.appendChild(variety);
                varietyRow.appendChild(addVariety);
                const kg = mkInput("number", crop.kgPerPlant ?? "");
                setYearPlanField(kg, "kgPerPlant", { cropId: crop.id });
                kg.min = "0";
                configurePreferredNumberStep(kg, 0.1); // CHANGE
                const kgHost = document.createElement("div");
                const yieldMeta = document.createElement("div");
                yieldMeta.className = "yp-yield-hint";
                const yieldHint = document.createElement("span");
                const resetYield = mkBtn("Reset", "danger", "Restore this crop's yield from its plant or variety defaults."); // CHANGE: explicit action tooltip.
                yieldMeta.appendChild(yieldHint); yieldMeta.appendChild(resetYield);
                kgHost.appendChild(kg); kgHost.appendChild(yieldMeta);
                const germ = mkInput("number", crop.germRate ?? 1);
                setYearPlanField(germ, "germRate", { cropId: crop.id });
                germ.min = "0.01"; germ.max = "1"; germ.step = "0.01";
                const harvestStart = mkInput("date", crop.harvestStart || "");
                const harvestEnd = mkInput("date", crop.harvestEnd || "");
                setYearPlanField(harvestStart, "harvestStart", { cropId: crop.id });
                setYearPlanField(harvestEnd, "harvestEnd", { cropId: crop.id });
                const shelf = mkInput("number", crop.shelfLifeDays ?? 0);
                setYearPlanField(shelf, "shelfLifeDays", { cropId: crop.id });
                shelf.min = "0";
                const method = document.createElement("select");
                method.style.cssText = "padding:5px 6px;border:1px solid var(--trellis-control-border,#bbb);border-radius:6px;width:100%;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                setYearPlanField(method, "method", { cropId: crop.id });
                const methodDiagnostic = document.createElement("div");
                methodDiagnostic.style.cssText = `color:var(--trellis-red,${YP_COLORS.danger});font-size:11px;margin-top:4px;`;
                const methodHost = document.createElement("div");
                methodHost.appendChild(method); methodHost.appendChild(methodDiagnostic);
                if (graph.__trellisUsers?.usesProjectOwnership?.()) {
                    const variant = mkInput("text", crop.variant || "");
                    variant.setAttribute("aria-label", "Starter stock variant");
                    variant.placeholder = "Stock variant (optional)";
                    variant.maxLength = 100;
                    variant.style.width = "100%";
                    const showVariant = () => variant.hidden = window.TrellisProcurementCore?.material(crop.method) !== "starters";
                    variant.addEventListener("input", () => {
                        const name = variant.value.trim();
                        if (name) crop.variant = name;
                        else delete crop.variant;
                        debounceRefresh();
                    });
                    method.addEventListener("change", () => queueMicrotask(showVariant));
                    showVariant();
                    methodHost.appendChild(variant);
                }
                const harvestSource = mkSelect(harvestWindowSourceOptions(), crop.harvestWindowSource || "manual");
                harvestSource.style.width = "100%";
                harvestSource.title = "Choose harvest dates estimated from the feasible sowing season, read from existing garden plantings, or entered manually.";
                setYearPlanField(harvestSource, "harvestWindowSource", { cropId: crop.id }); // CHANGE: one source selector replaces two mutually exclusive toggles.
                const syncAvailability = document.createElement("input");
                syncAvailability.type = "checkbox"; syncAvailability.checked = !!crop.syncharvest;
                setYearPlanField(syncAvailability, "syncharvest", { cropId: crop.id });
                const estimateMessage = document.createElement("div");
                estimateMessage.className = "yp-harvest-source-note";
                estimateMessage.style.cssText = "grid-column:1/-1;color:var(--trellis-surface-muted,#666);font-size:11px;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                const syncLabel = document.createElement("label");
                syncLabel.className = "yp-row"; syncLabel.appendChild(syncAvailability); syncLabel.appendChild(document.createTextNode("Sync demand to harvest window"));
                syncLabel.title = "When the crop harvest window changes, update matching demand and CSA dates to stay inside that window.";
                syncAvailability.title = syncLabel.title;
                const actualAvailable = hasActualHarvestForCrop(crop);
                const estimateAvailable = hasSowingWindowEstimateForCrop(crop);
                syncHarvestWindowSourceControl(harvestSource, crop, actualAvailable, estimateAvailable); // CHANGE: disable only unavailable source choices.
                harvestStart.disabled = harvestEnd.disabled = crop.harvestWindowSource !== "manual";
                estimateMessage.textContent = harvestSourceExplanation(crop); // CHANGE
                estimateMessage.setAttribute("role", "status"); // NEW
                const retryEstimate = mkBtn("Retry estimate", "open", "Recalculate the sowing window using this crop's captured city and definitions."); // NEW
                retryEstimate.dataset.yearPlanRetryEstimate = crop.id; retryEstimate.disabled = !!crop.__harvestWindowPending; // NEW
                retryEstimate.addEventListener("click", () => emitHarvestWindowsNeeded(crop)); // NEW

                addField(grid, "Plant", plant);
                addField(grid, "Variety", varietyRow);
                const growthStage = document.createElement("select"); // CHANGE
                setYearPlanField(growthStage, "growthStageKey", { cropId: crop.id }); // CHANGE: stage warnings navigate to the actual stage selector.
                growthStage.appendChild(new Option(crop.growthStageLabel || "Mature", crop.growthStageKey || "mature")); // CHANGE
                const growthStageNote = document.createElement("div"); growthStageNote.style.cssText = "grid-column:1/-1;color:var(--trellis-warning,#b45309);font-size:11px"; // CHANGE
                addField(grid, "Grown for", growthStage); grid.appendChild(growthStageNote); // CHANGE
                addField(grid, "Planting method", methodHost);
                addField(grid, "kg/plant", kgHost);
                addField(grid, "Germination rate", germ, "Value from 0.01 through 1.00");
                addField(grid, "Harvest start", harvestStart);
                addField(grid, "Shelf life (days)", shelf); // CHANGE: shelf life now appears before harvest end.
                addField(grid, "Harvest end", harvestEnd); // CHANGE: harvest end is swapped after shelf life.
                addField(grid, "Harvest dates", harvestSource); // CHANGE: source selector follows the harvest date block.
                grid.appendChild(estimateMessage); grid.appendChild(retryEstimate); // CHANGE
                grid.appendChild(syncLabel);
                content.appendChild(grid);
                const totals = document.createElement("div");
                totals.className = "yp-derived-totals";
                const actualTile = createDerivedTile("Actual plants", "Read from diagram planting groups");
                const requiredTile = createDerivedTile("Plants required", "Calculated from target and yield");
                const seedsTile = createDerivedTile("Seeds required", "Calculated from plants required and germination");
                totals.appendChild(actualTile.tile); totals.appendChild(requiredTile.tile); totals.appendChild(seedsTile.tile);
                content.appendChild(totals);
                const timelineSection = document.createElement("div");
                timelineSection.className = "yp-harvest-timeline-section";
                const timelineHead = document.createElement("div");
                timelineHead.className = "yp-harvest-timeline-head";
                const timelineTitle = document.createElement("div");
                timelineTitle.className = "yp-harvest-timeline-title";
                timelineTitle.textContent = "Harvest vs demand by week"; // CHANGE: timeline now compares demand, harvest, and inventory.
                const timelineLegend = document.createElement("div");
                timelineLegend.className = "yp-crop-timeline-legend";
                const addTimelineLegendItem = (label, className) => {
                    const item = document.createElement("span");
                    item.className = "yp-crop-timeline-legend-item";
                    const swatch = document.createElement("span");
                    swatch.className = `yp-crop-timeline-legend-swatch ${className}`;
                    swatch.setAttribute("aria-hidden", "true");
                    item.appendChild(swatch);
                    item.appendChild(document.createTextNode(label));
                    timelineLegend.appendChild(item);
                };
                addTimelineLegendItem("Demand", "yp-crop-timeline-legend-swatch-demand");
                addTimelineLegendItem("Raw harvest", "yp-crop-timeline-legend-swatch-harvest");
                addTimelineLegendItem("Inventory", "yp-crop-timeline-legend-swatch-inventory"); // CHANGE: compact read-only legend for timeline encodings.
                const timeline = document.createElement("div");
                timelineHead.appendChild(timelineTitle); timelineHead.appendChild(timelineLegend);
                timelineSection.appendChild(timelineHead); timelineSection.appendChild(timeline);
                content.appendChild(timelineSection);
                editorRefs = { ...editorRefs, growthStage, variety, actual: actualTile.valueEl, required: requiredTile.valueEl, seeds: seedsTile.valueEl, harvestStart, harvestEnd, method, harvestSource, estimateMessage, retryEstimate, yieldHint, resetYield, harvestTimeline: timeline }; // CHANGE: editor refs track the single harvest-source selector.
                loadGrowthStageControl(crop, growthStage, growthStageNote); // CHANGE
                growthStage.addEventListener("change", () => { // CHANGE
                    const key = PlanSchema.normalizeGrowthStageKey(growthStage.value); // CHANGE
                    if (PlanSchema.findDuplicateCrop(plan, crop.plantId, crop.varietyId, crop.id, key)) { growthStage.value = crop.growthStageKey; state.extraDiagnostics = ["That plant/variety/growth stage already exists in this year plan."]; state.planCheckExpanded = true; refreshDerived(); return; } // CHANGE
                    crop.growthStageKey = key; state.extraDiagnostics = []; // CHANGE
                    applyGrowthStageDefaults(crop, growthStageCache.get(String(crop.plantId)) || []); // CHANGE
                    fillCropFilter(); renderSelectedEditor(); refreshDerived(null, { rebuildSelfSufficiency: true, rebuildCsa: true, rebuildDemand: true }); // CHANGE
                    emitHarvestWindowsNeeded(crop); loadAddCropOptions(false); // CHANGE
                }); // CHANGE
                syncVarietyActionButton(); // CHANGE
                loadVarieties(crop, variety);
                loadMethods(crop, method, methodDiagnostic);
                updateYieldHint(crop, yieldHint, resetYield);

                variety.addEventListener("change", () => {
                    const next = String(variety.value || "");
                    if (next === ADD_VARIETY_VALUE) { // CHANGE
                        variety.value = crop.varietyId == null ? "" : String(crop.varietyId); // CHANGE
                        requestVarietyEditor(crop.plantId, null, crop.id); // CHANGE
                        return; // CHANGE
                    } // CHANGE
                    const duplicate = PlanSchema.findDuplicateCrop(plan, crop.plantId, next, crop.id, crop.growthStageKey);
                    if (duplicate) {
                        variety.value = crop.varietyId == null ? "" : String(crop.varietyId);
                        state.extraDiagnostics = ["That plant/variety/growth stage already exists in this year plan."];
                        state.planCheckExpanded = true;
                        refreshDerived();
                        return;
                    }
                    state.extraDiagnostics = [];
                    const rows = varietyCache.get(String(crop.plantId || "")) || [];
                    const row = rows.find(item => String(item.variety_id) === next);
                    crop.varietyId = next ? Number(next) : null;
                    crop.variety = row ? String(row.variety_name || "") : "";
                    const overrides = row ? Env.safeJsonStringParse(row.overrides_json, null) : null;
                    const overrideYield = Number(overrides && (overrides.yield_per_plant_kg ?? overrides.overrides?.yield_per_plant_kg));
                    crop.kgPerPlantMode = "auto";
                    const autoYield = resolveDefaultKgPerPlant(crop); // CHANGE: stage ratio follows variety resolution.
                    if (Number.isFinite(autoYield) && autoYield > 0) crop.kgPerPlant = autoYield;
                    renderSelectedEditor();
                    refreshDerived();
                    loadAddCropOptions(false);
                });
                addVariety.addEventListener("click", () => {
                    const editing = crop.varietyId !== null && crop.varietyId !== undefined && crop.varietyId !== ""; // CHANGE
                    requestVarietyEditor(crop.plantId, editing ? crop.varietyId : null, crop.id); // CHANGE
                });
                const basicsError = document.createElement("div");
                basicsError.setAttribute("role", "alert");
                basicsError.style.cssText = "color:var(--trellis-red,#b91c1c);grid-column:1/-1";
                grid.appendChild(basicsError);
                function checkNumbers() {
                    const errors = PlanSchema.validateCrop(crop);
                    const messages = [];
                    for (const field of [kg, germ, shelf]) {
                        const error = errors.find(item => item.field === field.dataset.yearPlanField);
                        field.setAttribute("aria-invalid", String(!!error));
                        field.setCustomValidity(error?.message || "");
                        if (error) messages.push(error.message);
                    }
                    basicsError.hidden = !messages.length;
                    basicsError.textContent = messages.join(" ");
                }
                checkNumbers();
                kg.addEventListener("input", () => { crop.kgPerPlant = numericEntry(kg); crop.kgPerPlantMode = "manual"; checkNumbers(); updateYieldHint(crop, yieldHint, resetYield); debounceRefresh(); });
                germ.addEventListener("input", () => { crop.germRate = numericEntry(germ); checkNumbers(); debounceRefresh(); });
                method.addEventListener("change", () => {
                    const selectedOption = method.options[method.selectedIndex] || null;
                    crop.method = method.value;
                    crop.methodCategoryId = String(selectedOption && selectedOption.dataset.methodCategoryId || PlanSchema.inferMethodCategoryFromMethodId(method.value));
                    refreshDerived();
                    emitHarvestWindowsNeeded(crop);
                });
                resetYield.addEventListener("click", () => {
                    const defaultYield = resolveDefaultKgPerPlant(crop);
                    crop.kgPerPlantMode = "auto";
                    if (Number.isFinite(defaultYield) && defaultYield > 0) crop.kgPerPlant = defaultYield;
                    renderSelectedEditor();
                    refreshDerived();
                });
                harvestSource.addEventListener("change", () => {
                    PlanSchema.setCropHarvestWindowSource(crop, harvestSource.value); // CHANGE: source selection is stored in the existing enum field.
                    if (crop.harvestWindowSource === "sowing_window_estimate") {
                        crop.harvestStart = crop.estimatedHarvestStart || crop.harvestStart;
                        crop.harvestEnd = crop.estimatedHarvestEnd || crop.harvestEnd;
                    }
                    refreshDerived();
                });
                syncAvailability.addEventListener("change", () => {
                    const beforeDateRanges = captureDateRangeSnapshot();
                    crop.syncharvest = syncAvailability.checked;
                    if (crop.syncharvest) {
                        const before = { hs: crop.harvestStart, he: crop.harvestEnd, availEnd: crop.harvestEnd };
                        PlanRuntimeService.syncCropDatesIfEnabled(plan, crop, before);
                    }
                    refreshDerived(beforeDateRanges);
                });
                bindPairedDateControls(harvestStart, harvestEnd, {
                    diagnostic: `Harvest start date cannot be after end date for "${crop.plant || crop.id}".`,
                    setStart: value => { crop.harvestStart = value; if (crop.harvestWindowSource === "manual") crop.preferredHarvestWindowSource = "manual"; }, // CHANGE: editing fallback dates is an explicit manual choice.
                    setEnd: value => { crop.harvestEnd = value; if (crop.harvestWindowSource === "manual") crop.preferredHarvestWindowSource = "manual"; }, // CHANGE
                    afterCommit: (beforeDateRanges, previousPair) => {
                        PlanRuntimeService.syncCropDatesIfEnabled(plan, crop, {
                            hs: previousPair.start,
                            he: previousPair.end,
                            availEnd: previousPair.end
                        });
                        refreshDerived(beforeDateRanges);
                    }
                });
                shelf.addEventListener("input", () => {
                    awaitingShelfDefault.delete(crop);
                    crop.shelfLifeDays = numericEntry(shelf);
                    checkNumbers();
                    debounceRefresh();
                });
            }

            function buildChannelSummaryChips(metric) {
                if (!metric) return [createChip("No demand", "", "neutral")];
                return [
                    createChip("Demand", formatKg(metric.targetKg), "neutral"),
                    createChip("Usable", formatKg(metric.usableSupplyKg), metric.usableSupplyKg > EPS ? "success" : "neutral"),
                    createChip(metric.shortKg > EPS ? "Short" : "Status", metric.shortKg > EPS ? formatKg(metric.shortKg) : "OK", metric.shortKg > EPS ? "danger" : "success", null, metric.shortKg > EPS ? { title: 'Inspect shortage weeks in Plan Check.', primaryTarget: { area: 'plan-check', rowKind: 'shortage-weeks' } } : null), // CHANGE
                    createChip("Lines", String(metric.lineCount), "neutral"),
                    ...Object.entries(metric.priorityKg).map(([level, quantity]) => createChip("Level " + level, formatKg(quantity), "neutral")), // CHANGE
                    createChip("Potential", formatMoney(metric.potentialRevenue), "neutral"),
                    createChip("Fulfilled", formatMoney(metric.fulfilledRevenue), metric.fulfilledRevenue > EPS ? "success" : "neutral")
                ];
            }

            function formatCompactNumber(value) {
                const number = Number(value);
                if (!Number.isFinite(number)) return "0";
                return Number.isInteger(number) ? String(number) : String(Number(number.toFixed(2)));
            }

            function demandFrequencyLabel(frequency, everyN) {
                const unit = String(frequency || "week");
                const every = Math.max(1, Math.trunc(Number(everyN) || 1));
                if (every === 1) return unit;
                return `every ${every} ${unit}${unit.endsWith("s") ? "" : "s"}`;
            }

            function demandLineTarget(line, field) {
                return { area: "demand", field, lineId: String(line && line.id || "") }; // CHANGE
            } // CHANGE

            function selfLineTarget(line, field, lineIndex) {
                return { area: "self-sufficiency", field, selfLineId: String(line && line.id || ""), selfLineIndex: lineIndex };
            } // CHANGE

            function demandLineSummaryChips(line, crop) {
                const result = runtime && runtime.weekly && runtime.weekly.perDemandLine && runtime.weekly.perDemandLine.get(String(line && line.id || ""));
                const demandKg = result ? sumPositiveValues(result.target) : 0;
                const shortKg = result ? sumPositiveValues(result.short) : 0;
                const potentialRevenue = result ? sumPositiveValues(result.potentialRevenue) : 0;
                const fulfilledRevenue = result ? sumPositiveValues(result.fulfilledRevenue) : 0;
                const from = YearPlanDashboard.formatYmd(line && line.from) || "?";
                const to = YearPlanDashboard.formatYmd(line && line.to) || "?";
                const priorityValue = "Level " + window.TrellisAllocationCore.priorities(plan)["sales:" + line.channelId]; // CHANGE
                const priorityLabel = priorityValue.charAt(0).toUpperCase() + priorityValue.slice(1);
                const datesInvalid = from === "?" || to === "?" || (PlanMath.hasYmd(line && line.from) && PlanMath.hasYmd(line && line.to) && line.from > line.to); // CHANGE
                const priceTarget = missingPackagePriceTargetForLine(line); // CHANGE
                return [
                    createChip("Crop", crop ? cropLabel(crop) : String(line && line.cropId || "Crop"), crop ? "primary" : "warning", null, crop ? null : { title: 'Choose the missing crop for this demand line.', primaryTarget: demandLineTarget(line, 'cropId') }), // CHANGE
                    createChip("Qty", `${formatCompactNumber(line && line.qty)} ${line && line.unit || "No unit"} / ${demandFrequencyLabel(line && line.frequency, line && line.everyN)}`, "neutral"), // CHANGE
                    createChip("Dates", `${from}-${to}`, datesInvalid ? "warning" : "neutral", null, datesInvalid ? { title: 'Review this demand line\'s start and end dates.', targets: [demandLineTarget(line, 'from'), demandLineTarget(line, 'to')] } : null), // CHANGE
                    createChip("Priority", priorityLabel, "neutral"),
                    createChip("Demand", formatKg(demandKg), "neutral"),
                    createChip(shortKg > EPS ? "Short" : "Status", shortKg > EPS ? formatKg(shortKg) : (result ? "OK" : "Not calculated"), shortKg > EPS ? "danger" : (result ? "success" : "warning"), null, shortKg > EPS || !result ? { title: 'Inspect this demand line and its unmet demand.', primaryTarget: { area: 'demand', lineId: String(line && line.id || ''), channelId: String(line && line.channelId || '') } } : null), // CHANGE
                    createChip("Potential", formatMoney(potentialRevenue), result && !Number.isFinite(result.unitPrice) ? "warning" : "neutral", null, result && !Number.isFinite(result.unitPrice) ? { title: 'Set the missing package price for this demand line.', primaryTarget: priceTarget || demandLineTarget(line, 'unit') } : null), // CHANGE: blank package prices still calculate demand but flag understated revenue.
                    createChip("Fulfilled", formatMoney(fulfilledRevenue), fulfilledRevenue > EPS ? "success" : "neutral")
                ];
            }

            function createDemandLine(channelId, packageSelection) {
                const crop = packageSelection && packageSelection.crop ? packageSelection.crop : ((plan.crops || [])[0] || null); // CHANGE
                const unit = packageSelection && packageSelection.unit !== undefined ? String(packageSelection.unit || "") : defaultUnit(crop); // CHANGE
                return {
                    id: Env.uid("demand"),
                    channelId: String(channelId || ""),
                    cropId: crop ? crop.id : "",
                    qty: 1,
                    unit,
                    frequency: "week",
                    everyN: 1,
                    from: crop && crop.harvestStart || "",
                    to: crop && crop.harvestEnd || "",
                    notes: ""
                };
            }

            function openDemandPackagePicker(channelId) {
                openPackageTransferPicker({
                    kind: "demand",
                    destinationId: channelId,
                    title: "Manage demand packages"
                });
            } // CHANGE

            function renderDemandLine(line, host) {
                const crop = PlanMath.findCrop(plan, line.cropId);
                const lineId = String(line.id || "");
                const shell = document.createElement("section");
                shell.className = "yp-demand-line-shell";
                shell.dataset.trellisSurface = "entry"; // NEW
                shell.dataset.demandLineId = lineId;
                const collapsed = state.collapsedDemandLineIds.has(lineId);
                const header = document.createElement("div");
                header.className = "yp-demand-line-header";
                const toggle = mkBtn(collapsed ? "+" : "-", "neutral");
                toggle.className += " yp-demand-line-toggle"; // CHANGE
                toggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
                toggle.setAttribute("aria-label", collapsed ? "Expand demand line" : "Collapse demand line"); // CHANGE
                toggle.title = collapsed ? "Expand demand line" : "Collapse demand line"; // CHANGE
                const summary = document.createElement("div");
                summary.className = "yp-demand-line-summary";
                setChipRow(summary, demandLineSummaryChips(line, crop));
                demandRefs.lineSummaries.set(lineId, summary);
                header.appendChild(summary); header.appendChild(toggle); // CHANGE
                const row = document.createElement("div");
                row.className = "yp-demand-line yp-demand-line-details";
                row.style.display = collapsed ? "none" : "grid";
                const cropSelect = mkCropSelectForDestination("demand", line.channelId, line.cropId || "", line);
                const qty = mkInput("number", line.qty ?? 1);
                qty.min = "0"; qty.step = "any";
                const unit = mkPackageUnitSelect(crop, line.unit || defaultUnit(crop), null, allowedPackageKeysForRow(crop, line.unit, "demand", line.channelId, line)); // CHANGE
                const frequency = mkSelect([{ value: "day", label: "Day" }, { value: "week", label: "Week" }, { value: "month", label: "Month" }], line.frequency || "week");
                const every = mkInput("number", line.everyN ?? 1);
                every.min = "1"; every.step = "1";
                const from = mkInput("date", line.from || "");
                const to = mkInput("date", line.to || "");
                const priority = document.createElement("span"); priority.textContent = "Level " + window.TrellisAllocationCore.priorities(plan)["sales:" + line.channelId]; // CHANGE
                const unitPrice = PlanMath.resolvePackagePriceForUnit(crop, line.unit);
                const price = mkInput("number", Number.isFinite(unitPrice) ? unitPrice : "");
                price.min = "0"; price.step = "any"; price.readOnly = true;
                price.title = "Synced from the matching crop package.";
                const notes = document.createElement("textarea");
                notes.value = String(line.notes || "");
                notes.rows = 2;
                notes.style.cssText = "padding:5px 6px;border:1px solid var(--trellis-control-border,#bbb);border-radius:6px;box-sizing:border-box;width:100%;resize:vertical;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                const remove = mkBtn("Remove", "danger", "Remove this demand line from the year plan."); // CHANGE: explicit action tooltip.
                setYearPlanField(cropSelect, "cropId", { lineId });
                setYearPlanField(qty, "qty", { lineId });
                setYearPlanField(unit, "unit", { lineId });
                setYearPlanField(frequency, "frequency", { lineId });
                setYearPlanField(every, "everyN", { lineId });
                setYearPlanField(from, "from", { lineId });
                setYearPlanField(to, "to", { lineId });
                setYearPlanField(priority, "priority", { lineId });
                setYearPlanField(price, "price", { lineId });
                setYearPlanField(notes, "notes", { lineId });
                addField(row, "Crop", wrapDestinationCropSelect(cropSelect)); // CHANGE
                addField(row, "Qty", qty);
                addField(row, "Unit", unit);
                addField(row, "Frequency", frequency);
                addField(row, "Every", every);
                addField(row, "From", from);
                addField(row, "To", to);
                addField(row, "Priority", priority);
                addField(row, "Price", price, "From matching crop package");
                addField(row, "Notes", notes);
                addField(row, "Remove", remove);
                shell.appendChild(header);
                shell.appendChild(row);
                host.appendChild(shell);
                toggle.addEventListener("click", () => {
                    if (collapsed) state.collapsedDemandLineIds.delete(lineId);
                    else state.collapsedDemandLineIds.add(lineId);
                    saveCollapsePreferences();
                    renderDemandStrip(true);
                    syncDemandDerived();
                });
                cropSelect.addEventListener("change", () => {
                    const nextCrop = handleCropSelectPackageNavigation(cropSelect, line.cropId); // CHANGE
                    if (!nextCrop) return; // CHANGE
                    line.cropId = cropSelect.value;
                    line.unit = firstUnusedPackageUnit(nextCrop, "demand", line.channelId, line); // CHANGE
                    refreshDerived(null, { rebuildDemand: true });
                });
                qty.addEventListener("input", () => { line.qty = numericEntry(qty); debounceRefresh(); });
                unit.addEventListener("change", () => handlePackageUnitSelection(unit, line.cropId, value => { line.unit = value; }, () => refreshDerived(null, { rebuildDemand: true }))); // CHANGE
                frequency.addEventListener("change", () => { line.frequency = frequency.value; refreshDerived(); });
                every.addEventListener("input", () => { line.everyN = numericEntry(every); debounceRefresh(); });
                // CHANGE: priority is edited on the channel, never a demand line.
                notes.addEventListener("input", () => { line.notes = notes.value; renderFooter(); });
                bindPairedDateControls(from, to, {
                    diagnostic: `Demand line start date cannot be after end date for "${crop ? cropLabel(crop) : line.cropId}".`,
                    setStart: value => { line.from = value; },
                    setEnd: value => { line.to = value; }
                });
                remove.addEventListener("click", () => {
                    plan.demands = plan.demands.filter(item => item !== line);
                    state.collapsedDemandLineIds.delete(lineId);
                    saveCollapsePreferences();
                    refreshDerived(null, { rebuildDemand: true });
                });
            }

            function renderDemandChannel(channel, host) {
                const channelId = String(channel.id || "");
                const metric = dashboard && dashboard.channelMetricsById.get(channelId);
                const enabled = channel.enabled !== false; // CHANGE
                const box = document.createElement("section");
                box.className = "yp-demand-channel";
                box.dataset.trellisSurface = "inset"; // NEW
                box.dataset.demandChannelId = channelId;
                const header = document.createElement("div");
                header.className = "yp-demand-channel-header";
                header.dataset.trellisSurface = "header"; // NEW
                appendChannelLevel(header, "sales:" + channel.id); // NEW
                const label = mkInput("text", channel.label || "");
                label.setAttribute("aria-label", "Channel name");
                label.style.minWidth = "160px";
                const type = mkSelect([
                    { value: "farm_store", label: "Farm store" },
                    { value: "restaurant", label: "Restaurant" },
                    { value: "market", label: "Market" },
                    { value: "wholesale", label: "Wholesale" },
                    { value: "other", label: "Other" }
                ], channel.type || "other", 120);
                type.setAttribute("aria-label", "Channel type");
                setYearPlanField(label, "label", { channelId });
                setYearPlanField(type, "type", { channelId });
                const enabledToggle = createEnabledToggle("Enabled", enabled, checked => { channel.enabled = checked; refreshDerived(null, { rebuildDemand: true }); }); // CHANGE
                const summary = document.createElement("div");
                summary.className = "yp-demand-channel-summary";
                setChipRow(summary, enabled ? buildChannelSummaryChips(metric) : [createDisabledChip()]); // CHANGE
                demandRefs.channelSummaries.set(channelId, summary);
                const lines = (plan.demands || []).filter(line => String(line.channelId) === channelId);
                const removeChannel = mkBtn("Remove channel", "danger");
                removeChannel.disabled = lines.length > 0;
                removeChannel.title = lines.length ? "Remove or move all demand lines before removing this channel." : "Remove this empty demand channel."; // CHANGE
                const collapsed = state.collapsedDemandChannelIds.has(channelId);
                const toggle = mkBtn(collapsed ? "Expand" : "Collapse", "neutral", collapsed ? 'Expand this demand channel.' : 'Collapse this demand channel.'); // CHANGE: explicit action tooltip.
                toggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
                header.appendChild(enabledToggle); header.appendChild(label); header.appendChild(type); header.appendChild(summary); header.appendChild(removeChannel); header.appendChild(toggle); // CHANGE
                const details = document.createElement("div");
                details.className = "yp-demand-channel-details";
                details.style.display = collapsed ? "none" : "block";
                const rows = document.createElement("div");
                rows.style.cssText = "display:flex;flex-direction:column;gap:8px;";
                for (const line of lines) renderDemandLine(line, rows);
                if (!lines.length) {
                    const empty = document.createElement("div");
                    empty.style.cssText = "color:var(--trellis-surface-muted,#666);padding:4px 0 8px;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                    empty.textContent = "No demand lines in this channel. Choose a package to set the quantity and dates.";
                    rows.appendChild(empty);
                }
                const add = mkBtn(lines.length ? "Manage packages" : "Add demand", "add"); // CHANGE
                add.style.marginTop = "8px";
                add.disabled = !(plan.crops || []).length; // CHANGE
                add.title = (plan.crops || []).length ? "Add or remove crop packages for this channel." : "Add crops before managing packages."; // CHANGE
                add.setAttribute('data-trellis-quickstart', 'plan-demand-add-sales'); // NEW
                add.addEventListener("click", () => openDemandPackagePicker(channelId)); // CHANGE
                details.appendChild(rows); details.appendChild(add);
                box.appendChild(header); box.appendChild(details); host.appendChild(box);
                applyDisabledAreaState(box, !enabled); // CHANGE
                label.addEventListener("input", () => { channel.label = label.value; debounceRefresh(); });
                type.addEventListener("change", () => { channel.type = type.value; refreshDerived(); });
                removeChannel.addEventListener("click", () => {
                    if ((plan.demands || []).some(line => String(line.channelId) === channelId)) return;
                    plan.demandChannels = plan.demandChannels.filter(item => item !== channel);
                    state.collapsedDemandChannelIds.delete(channelId);
                    saveCollapsePreferences();
                    refreshDerived(null, { rebuildDemand: true });
                });
                toggle.addEventListener("click", () => {
                    if (collapsed) state.collapsedDemandChannelIds.delete(channelId);
                    else state.collapsedDemandChannelIds.add(channelId);
                    saveCollapsePreferences();
                    renderDemandStrip(true);
                    syncDemandDerived();
                });
            }

            /** Editing a level recalculates the same engine used by distributions. */ // NEW
            function appendChannelLevel(host, key) { // NEW
                const label = document.createElement('label'); label.textContent = 'Priority level '; // NEW
                const input = document.createElement('input'); input.type = 'number'; input.min = '1'; input.step = '1'; input.value = plan.channelPriorityLevels[key] || (key === 'self' ? 1 : key === 'csa' ? 2 : 3); input.style.width = '64px'; input.title = 'Lower levels allocate first; equal levels split proportionally.'; // NEW
                input.addEventListener('change', () => { const value = Number(input.value); if (!Number.isSafeInteger(value) || value < 1) { input.value = plan.channelPriorityLevels[key] || (key === 'self' ? 1 : key === 'csa' ? 2 : 3); return; } plan.channelPriorityLevels[key] = value; refreshDerived(); }); // NEW
                label.appendChild(input); host.appendChild(label); // NEW
            } // NEW
            function renderDemand(content) {
                pruneCollapseState();
                demandRefs = { channelSummaries: new Map(), lineSummaries: new Map() };
                const toolbar = document.createElement("div");
                toolbar.className = "yp-row";
                toolbar.style.marginBottom = "9px";
                const addChannel = mkBtn("Add channel", "add", "Add a demand channel to this year plan."); // CHANGE: explicit action tooltip.
                addChannel.setAttribute('data-trellis-quickstart', 'plan-sales-channel'); // NEW
                toolbar.appendChild(addChannel); // CHANGE: demand rows are added from each channel's own bulk picker.
                const channelsHost = document.createElement("div");
                channelsHost.style.cssText = "display:flex;flex-direction:column;gap:9px;";
                content.appendChild(toolbar); content.appendChild(channelsHost);
                for (const channel of (plan.demandChannels || [])) renderDemandChannel(channel, channelsHost);
                if (!(plan.demandChannels || []).length) {
                    const empty = document.createElement("div");
                    empty.style.cssText = "padding:12px;color:var(--trellis-surface-muted,#666);text-align:center;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                    empty.textContent = "Add a demand channel to begin planning sales.";
                    channelsHost.appendChild(empty);
                }
                addChannel.addEventListener("click", () => {
                    const channel = { id: Env.uid("demand_channel"), label: "New Channel", type: "other" };
                    plan.demandChannels.push(channel);
                    state.collapsedDemandChannelIds.delete(channel.id);
                    saveCollapsePreferences();
                    refreshDerived(null, { rebuildDemand: true });
                });
            }

            function cropAvailabilityEnd(crop) {
                if (!crop || !PlanMath.hasYmd(crop.harvestEnd)) return "";
                const shelfDays = Math.max(0, Math.trunc(Number(crop.shelfLifeDays) || 0));
                return shelfDays > 0 ? (PlanRuntimeService.addDaysYmd(crop.harvestEnd, shelfDays) || crop.harvestEnd) : (PlanRuntimeService.cropAvailableEndYmd(crop) || crop.harvestEnd);
            } // NEW: self-use rows default to the edible availability window, including shelf-life.

            function createSelfSufficiencyLine(packageSelection) {
                const crop = packageSelection && packageSelection.crop ? packageSelection.crop : ((plan.crops || [])[0] || null); // CHANGE
                const unit = packageSelection && packageSelection.unit !== undefined ? String(packageSelection.unit || "") : defaultUnit(crop); // CHANGE
                return {
                    id: Env.uid("self"),
                    cropId: crop ? crop.id : "",
                    qty: 1,
                    unit,
                    frequency: "week",
                    everyN: 1,
                    from: crop && crop.harvestStart || "",
                    to: cropAvailabilityEnd(crop)
                };
            } // NEW

            function openSelfPackagePicker() {
                openPackageTransferPicker({
                    kind: "self",
                    destinationId: "self-use",
                    title: "Manage self-use packages"
                });
            } // CHANGE

            function createCsaComponent(packageSelection) {
                const crop = packageSelection && packageSelection.crop ? packageSelection.crop : ((plan.crops || [])[0] || null);
                const unit = packageSelection && packageSelection.unit !== undefined ? String(packageSelection.unit || "") : defaultUnit(crop);
                return { cropId: crop ? crop.id : "", qty: 1, unit, everyNWeeks: 1, start: plan.csa && plan.csa.start || "", end: plan.csa && plan.csa.end || "" };
            } // CHANGE

            function openCsaPackagePicker(renderRows, refreshSummary) {
                openPackageTransferPicker({
                    kind: "csa",
                    destinationId: "csa",
                    title: "Manage CSA packages",
                    renderRows,
                    refreshSummary
                });
            } // CHANGE

            function selfSufficiencyValidationResults() {
                return ((dashboard && dashboard.validationErrors) || []).filter(error => error && error.scope === "self-sufficiency");
            } // NEW

            function selfLineSummaryChips(line, crop, lineIndex) {
                const result = runtime && runtime.weekly && runtime.weekly.perSelfLine && runtime.weekly.perSelfLine.get(String(line && line.id || ""));
                const demandKg = result ? sumPositiveValues(result.target) : 0;
                const shortKg = result ? sumPositiveValues(result.short) : 0;
                const groceryValue = result ? sumPositiveValues(result.groceryValue) : 0;
                const fulfilledGroceryValue = result ? sumPositiveValues(result.fulfilledGroceryValue) : 0;
                const from = YearPlanDashboard.formatYmd(line && line.from) || "?";
                const to = YearPlanDashboard.formatYmd(line && line.to) || "?";
                const datesInvalid = from === "?" || to === "?" || (PlanMath.hasYmd(line && line.from) && PlanMath.hasYmd(line && line.to) && line.from > line.to); // CHANGE
                const priceTarget = missingPackagePriceTargetForLine(line); // CHANGE
                return [
                    createChip("Crop", crop ? cropLabel(crop) : String(line && line.cropId || "Crop"), crop ? "primary" : "warning", null, crop ? null : { title: 'Choose the missing crop for this self-use demand line.', primaryTarget: selfLineTarget(line, 'cropId', lineIndex) }), // CHANGE
                    createChip("Qty", `${formatCompactNumber(line && line.qty)} ${line && line.unit || "No unit"} / ${demandFrequencyLabel(line && line.frequency, line && line.everyN)}`, "neutral"), // CHANGE
                    createChip("Dates", `${from}-${to}`, datesInvalid ? "warning" : "neutral", null, datesInvalid ? { title: 'Review this self-use demand line\'s start and end dates.', targets: [selfLineTarget(line, 'from', lineIndex), selfLineTarget(line, 'to', lineIndex)] } : null), // CHANGE
                    createChip("Demand", formatKg(demandKg), "neutral"),
                    createChip(shortKg > EPS ? "Short" : "Status", shortKg > EPS ? formatKg(shortKg) : (result ? "OK" : "Not calculated"), shortKg > EPS ? "danger" : (result ? "success" : "warning"), null, shortKg > EPS || !result ? { title: 'Inspect this self-use demand line and its unmet demand.', primaryTarget: { area: 'self-sufficiency', selfLineId: String(line && line.id || ''), selfLineIndex: lineIndex } } : null), // CHANGE
                    createChip("Grocery value", formatMoney(groceryValue), result && !Number.isFinite(result.unitPrice) ? "warning" : "neutral", null, result && !Number.isFinite(result.unitPrice) ? { title: 'Set the missing package price used for grocery value.', primaryTarget: priceTarget || selfLineTarget(line, 'unit', lineIndex) } : null), // CHANGE: blank package prices still calculate demand but flag understated grocery value.
                    createChip("Fulfilled", formatMoney(fulfilledGroceryValue), fulfilledGroceryValue > EPS ? "success" : "neutral")
                ];
            } // NEW

            function openCropPackages(cropId) {
                if (!setSelectedCropEverywhere(cropId, { expandCropPlan: true, syncPlanCheck: false, activeTab: "packages" })) return;
                renderCropList();
                renderSelectedEditor();
                renderCropPlan(true);
                scrollToElement(editorBox.querySelector("[data-year-plan-packages-section]") || editorBox, "start"); // CHANGE
            } // NEW

            function formatNutritionValue(value, unit) {
                const number = Math.max(0, Number(value) || 0);
                const fixed = number >= 100 ? number.toFixed(0) : (number >= 10 ? number.toFixed(1) : number.toFixed(2));
                return `${fixed} ${unit || ""}`.trim();
            } // NEW

            function renderSelfNutrition(details) {
                const nutrition = dashboard && dashboard.selfSufficiencyNutrition;
                if (!nutrition) return;
                const box = document.createElement("div");
                box.dataset.yearPlanNutritionSection = "true"; // CHANGE
                box.style.cssText = "margin:0 0 10px;";
                const title = document.createElement("div");
                title.style.cssText = "font-weight:700;margin-bottom:6px;";
                title.textContent = "Annual nutrition coverage";
                const table = document.createElement("table");
                table.style.cssText = "width:100%;border-collapse:collapse;";
                const rows = (nutrition.rows || []).map(row => `<tr><td>${mxUtils.htmlEntities(row.label)}</td><td>${formatNutritionValue(row.requirementAmount, row.unit)}</td><td>${formatNutritionValue(row.requestedAmount, row.unit)}</td><td>${Math.max(0, Number(row.requestedCoveragePct) || 0).toFixed(0)}%</td><td>${formatNutritionValue(row.fulfilledAmount, row.unit)}</td><td>${Math.max(0, Number(row.fulfilledCoveragePct) || 0).toFixed(0)}%</td></tr>`).join("");
                table.innerHTML = `<thead><tr><th>Nutrient</th><th>Annual need</th><th>Requested</th><th>Target</th><th>Fulfilled</th><th>Covered</th></tr></thead><tbody>${rows}</tbody>`;
                for (const cell of table.querySelectorAll("th,td")) cell.style.cssText = "border:1px solid var(--trellis-surface-border,#ddd);padding:4px;text-align:left;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                box.appendChild(title);
                box.appendChild(table);
                if (nutrition.warnings && nutrition.warnings.length) {
                    const warning = document.createElement("div");
                    warning.style.cssText = `color:var(--trellis-warning,${YP_COLORS.warning});font-size:11px;margin-top:5px;`;
                    warning.textContent = nutrition.warnings.join(" ");
                    box.appendChild(warning);
                }
                details.appendChild(box);
            } // NEW

            function renderSelfSufficiencyLine(line, host, lineIndex) {
                const crop = PlanMath.findCrop(plan, line.cropId);
                const lineId = String(line.id || "");
                const shell = document.createElement("section"); // NEW
                shell.className = "yp-demand-line-shell yp-self-line-shell"; // NEW
                shell.dataset.trellisSurface = "entry"; // NEW
                shell.dataset.selfLineId = lineId; // NEW
                shell.dataset.yearPlanSelfLineIndex = String(lineIndex); // NEW
                const collapsed = state.collapsedSelfSufficiencyLineIds.has(lineId); // NEW
                const header = document.createElement("div"); // NEW
                header.className = "yp-demand-line-header yp-self-line-header"; // NEW
                const toggle = mkBtn(collapsed ? "Expand" : "Collapse", "neutral", collapsed ? 'Expand this self-use demand line.' : 'Collapse this self-use demand line.'); // NEW // CHANGE: explicit action tooltip.
                toggle.setAttribute("aria-expanded", collapsed ? "false" : "true"); // NEW
                const summary = document.createElement("div"); // NEW
                summary.className = "yp-demand-line-summary yp-self-line-summary"; // NEW
                setChipRow(summary, selfLineSummaryChips(line, crop, lineIndex)); // CHANGE
                header.appendChild(toggle); header.appendChild(summary); // NEW
                const row = document.createElement("div");
                row.className = "yp-demand-line yp-self-line yp-self-line-details"; // NEW
                row.style.display = collapsed ? "none" : "grid"; // NEW
                const cropSelect = mkCropSelectForDestination("self", "self-use", line.cropId || "", line);
                const qty = mkInput("number", line.qty ?? 1);
                qty.min = "0"; qty.step = "any";
                const unit = mkPackageUnitSelect(crop, line.unit || defaultUnit(crop), null, allowedPackageKeysForRow(crop, line.unit, "self", "self-use", line)); // CHANGE
                const frequency = mkSelect([{ value: "day", label: "Day" }, { value: "week", label: "Week" }, { value: "month", label: "Month" }], line.frequency || "week");
                const every = mkInput("number", line.everyN ?? 1);
                every.min = "1"; every.step = "1";
                const from = mkInput("date", line.from || "");
                const to = mkInput("date", line.to || "");
                const remove = mkBtn("Remove", "danger", "Remove this self-use demand line from the year plan."); // CHANGE: explicit action tooltip.
                const editPackages = mkBtn("Edit packages", "neutral");
                editPackages.disabled = !crop;
                editPackages.title = crop ? "Open this crop's Packages tab." : "Choose a crop before editing packages.";
                ensureSelectOption(cropSelect, line.cropId, `${line.cropId || "Missing crop"} (unavailable)`);
                cropSelect.value = String(line.cropId || "");
                setYearPlanField(cropSelect, "cropId", { selfLineId: lineId, selfLineIndex: lineIndex });
                setYearPlanField(qty, "qty", { selfLineId: lineId, selfLineIndex: lineIndex });
                setYearPlanField(unit, "unit", { selfLineId: lineId, selfLineIndex: lineIndex });
                setYearPlanField(frequency, "frequency", { selfLineId: lineId, selfLineIndex: lineIndex });
                setYearPlanField(every, "everyN", { selfLineId: lineId, selfLineIndex: lineIndex });
                setYearPlanField(from, "from", { selfLineId: lineId, selfLineIndex: lineIndex });
                setYearPlanField(to, "to", { selfLineId: lineId, selfLineIndex: lineIndex });
                addField(row, "Crop", cropSelect);
                addField(row, "Qty", qty);
                addField(row, "Unit", unit, Number.isFinite(PlanMath.resolveUnitToKgPerUnit(crop, line.unit)) ? "" : "Add or repair this unit on the crop Packages tab.");
                addField(row, "Frequency", frequency);
                addField(row, "Every", every);
                addField(row, "From", from);
                addField(row, "To", to);
                addField(row, "Packages", editPackages);
                addField(row, "Remove", remove);
                shell.appendChild(header); // NEW
                shell.appendChild(row); // NEW
                host.appendChild(shell); // NEW
                toggle.addEventListener("click", () => { // NEW
                    if (collapsed) state.collapsedSelfSufficiencyLineIds.delete(lineId); // NEW
                    else state.collapsedSelfSufficiencyLineIds.add(lineId); // NEW
                    saveCollapsePreferences(); // NEW
                    renderSelfSufficiencyStrip(true); // NEW
                }); // NEW
                cropSelect.addEventListener("change", () => {
                    const nextCrop = handleCropSelectPackageNavigation(cropSelect, line.cropId); // CHANGE
                    if (!nextCrop) return; // CHANGE
                    line.cropId = cropSelect.value;
                    line.unit = firstUnusedPackageUnit(nextCrop, "self", "self-use", line); // CHANGE
                    line.from = nextCrop && nextCrop.harvestStart || "";
                    line.to = cropAvailabilityEnd(nextCrop);
                    refreshDerived(null, { rebuildSelfSufficiency: true });
                });
                qty.addEventListener("input", () => { line.qty = numericEntry(qty); debounceRefresh({ rebuildSelfSufficiency: true }); }); // CHANGE: nutrition coverage is rendered inside cached strip details.
                unit.addEventListener("change", () => handlePackageUnitSelection(unit, line.cropId, value => { line.unit = value; }, () => refreshDerived(null, { rebuildSelfSufficiency: true }))); // CHANGE
                frequency.addEventListener("change", () => { line.frequency = frequency.value; refreshDerived(null, { rebuildSelfSufficiency: true }); }); // CHANGE
                every.addEventListener("input", () => { line.everyN = numericEntry(every); debounceRefresh({ rebuildSelfSufficiency: true }); }); // CHANGE
                editPackages.addEventListener("click", () => { if (line.cropId) openCropPackages(line.cropId); });
                bindPairedDateControls(from, to, {
                    diagnostic: `Self Sufficiency start date cannot be after end date for "${crop ? cropLabel(crop) : line.cropId}".`,
                    setStart: value => { line.from = value; },
                    setEnd: value => { line.to = value; },
                    afterCommit: beforeDateRanges => refreshDerived(beforeDateRanges, { rebuildSelfSufficiency: true }) // CHANGE
                });
                remove.addEventListener("click", () => {
                    plan.selfSufficiency.lines = (plan.selfSufficiency.lines || []).filter(item => item !== line);
                    state.collapsedSelfSufficiencyLineIds.delete(lineId); // NEW
                    saveCollapsePreferences(); // NEW
                    refreshDerived(null, { rebuildSelfSufficiency: true });
                });
            } // NEW

            function renderSelfSufficiency(details) {
                appendChannelLevel(details, "self"); // NEW
                plan.selfSufficiency = plan.selfSufficiency || { adults: 0, children: 0, nutritionMultiplier: 1, lines: [] };
                plan.selfSufficiency.lines = Array.isArray(plan.selfSufficiency.lines) ? plan.selfSufficiency.lines : [];
                const controls = document.createElement("div");
                controls.className = "yp-row";
                controls.style.marginBottom = "9px";
                const adults = mkInput("number", plan.selfSufficiency.adults ?? 0, 90);
                adults.min = "0"; adults.step = "1";
                const children = mkInput("number", plan.selfSufficiency.children ?? 0, 90);
                children.min = "0"; children.step = "1";
                const multiplier = mkInput("number", plan.selfSufficiency.nutritionMultiplier ?? 1, 90);
                multiplier.min = "0.01"; multiplier.step = "0.01";
                const addLine = mkBtn(plan.selfSufficiency.lines.length ? "Manage packages" : "Add demand", "add"); // CHANGE
                addLine.setAttribute('data-trellis-quickstart', 'plan-demand-add-self'); // NEW
                addLine.disabled = !(plan.crops || []).length; // CHANGE
                addLine.title = (plan.crops || []).length ? "Add or remove crop packages for self-use." : "Add crops before managing packages."; // CHANGE
                setYearPlanField(adults, "adults");
                setYearPlanField(children, "children");
                setYearPlanField(multiplier, "nutritionMultiplier");
                controls.appendChild(document.createTextNode("Adults")); controls.appendChild(adults);
                controls.appendChild(document.createTextNode("Children")); controls.appendChild(children);
                controls.appendChild(document.createTextNode("Nutrition adjustment (×)")); controls.appendChild(multiplier); // CHANGE: plain-language UI.
                controls.appendChild(addLine);
                const note = document.createElement("div");
                note.style.cssText = "color:var(--trellis-surface-muted,#666);font-size:11px;margin:-2px 0 9px;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                note.textContent = "Nutrition coverage is a planning estimate, not dietary advice. Harvest kg is treated as edible kg.";
                const rowsHost = document.createElement("div");
                rowsHost.style.cssText = "display:flex;flex-direction:column;gap:8px;";
                details.appendChild(controls);
                details.appendChild(note);
                renderSelfNutrition(details);
                details.appendChild(rowsHost);
                plan.selfSufficiency.lines.forEach((line, index) => renderSelfSufficiencyLine(line, rowsHost, index));
                if (!plan.selfSufficiency.lines.length) {
                    const empty = document.createElement("div");
                    empty.style.cssText = "padding:12px;color:var(--trellis-surface-muted,#666);text-align:center;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                    empty.textContent = "Use Add demand to choose crop packages for your household.";
                    rowsHost.appendChild(empty);
                }
                adults.addEventListener("input", () => { plan.selfSufficiency.adults = numericEntry(adults); debounceRefresh({ rebuildSelfSufficiency: true }); }); // CHANGE
                children.addEventListener("input", () => { plan.selfSufficiency.children = numericEntry(children); debounceRefresh({ rebuildSelfSufficiency: true }); }); // CHANGE
                multiplier.addEventListener("input", () => { plan.selfSufficiency.nutritionMultiplier = numericEntry(multiplier); debounceRefresh({ rebuildSelfSufficiency: true }); }); // CHANGE
                addLine.addEventListener("click", () => {
                    openSelfPackagePicker(); // CHANGE
                });
            } // NEW

            function renderSelfSufficiencyStrip(rebuildDetails) {
                const self = plan.selfSufficiency || {};
                const enabled = self.enabled !== false; // CHANGE
                const metric = dashboard && dashboard.selfSufficiencyMetric || {};
                const nutrition = dashboard && dashboard.selfSufficiencyNutrition;
                const lineCount = Array.isArray(self.lines) ? self.lines.length : 0;
                const errors = PlanSchema.validateSelfSufficiency(plan);
                renderStripBox(selfSufficiencyBox, {
                    title: "Self Sufficiency",
                    expanded: true, collapsible: false, // CHANGE
                    renderHeaderControls: host => {
                        host.appendChild(createEnabledToggle("Enabled", enabled, checked => { plan.selfSufficiency.enabled = checked; refreshDerived(null, { rebuildSelfSufficiency: true }); }));
                        if (enabled && metric.shortKg > EPS && window.TrellisInventories?.openExchange) {
                            const find = mkBtn('Find matching farm shares', 'open', 'Compare farm shares with the saved personal-use plan for this year.');
                            find.addEventListener('click', () => window.TrellisInventories.openExchange({
                                ui, garden: moduleCell, year: plan.year, matchCsa: true,
                                matchProjectId: ui.editor.graph.__trellisOwnerWorkspace?.gardenRef?.diagramId
                            }));
                            host.appendChild(find);
                        }
                    },
                    summaryChips: !enabled ? [createDisabledChip()] : [ // CHANGE
                        createChip("Adults", String(Math.max(0, Math.trunc(Number(self.adults) || 0))), "neutral"),
                        createChip("Children", String(Math.max(0, Math.trunc(Number(self.children) || 0))), "neutral"),
                        errors.length ? createValidationAttentionChip("Setup issues", "danger", errors, true, () => { state.selfSufficiencyExpanded = true; renderSelfSufficiencyStrip(true); }) : createChip("Lines", String(lineCount), "neutral"), // CHANGE
                        createChip("Demand", formatKg(metric.targetKg), "primary"),
                        metric.shortKg > EPS ? createWarningChipWithDetails("Short", formatKg(metric.shortKg), "danger", null, { primaryTarget: { area: "plan-check", rowKind: "shortage-weeks" }, diagnosticsLabel: "All warnings" }) : createChip("Short", formatKg(metric.shortKg), "success"), // CHANGE
                        createChip("Grocery value", formatMoney(metric.groceryValue), "neutral"),
                        createChip("Fulfilled", formatMoney(metric.fulfilledGroceryValue), metric.fulfilledGroceryValue > EPS ? "success" : "neutral"),
                        nutrition && nutrition.available && !(nutrition.missingCropNames && nutrition.missingCropNames.length)
                            ? createChip("Nutrition", "Mapped", "neutral")
                            : createWarningChipWithDetails("Nutrition", nutrition && nutrition.available ? "Partial" : "Unavailable", "warning", null, { primaryTarget: { area: "self-sufficiency", section: "nutrition" }, diagnosticsLabel: "All warnings" }) // CHANGE
                    ],
                    rebuildDetails: !!rebuildDetails,
                    renderDetails: details => { renderSelfSufficiency(details); applyDisabledAreaState(details, !enabled); } // CHANGE
                });
            } // NEW

            function renderDemandStrip(rebuildDetails) {
                const channelCount = (plan.demandChannels || []).length;
                const lineCount = (plan.demands || []).length;
                const demandKg = (dashboard && dashboard.channelMetrics || []).reduce((sum, metric) => sum + metric.targetKg, 0);
                const shortKg = (dashboard && dashboard.channelMetrics || []).reduce((sum, metric) => sum + metric.shortKg, 0);
                const demandErrors = PlanSchema.validateDemand(plan); // CHANGE
                renderStripBox(demandBox, {
                    title: "Sales Channels", // CHANGE: commercial channel demand lives beside CSA within Sales Planning.
                    expanded: state.demandExpanded,
                    summaryChips: [
                        createChip("Channels", String(channelCount), "neutral"),
                        demandErrors.length ? createValidationAttentionChip("Setup issues", "danger", demandErrors, true, () => { state.demandExpanded = true; renderDemandStrip(true); }) : createChip("Lines", String(lineCount), "neutral"), // CHANGE
                        createChip("Demand", formatKg(demandKg), "primary"),
                        shortKg > EPS ? createWarningChipWithDetails("Short", formatKg(shortKg), "danger", null, { primaryTarget: { area: "plan-check", rowKind: "shortage-weeks" }, diagnosticsLabel: "All warnings" }) : createChip("Short", formatKg(shortKg), "success"), // CHANGE
                        createChip("Potential", formatMoney(dashboard && dashboard.potentialRevenue), "neutral"),
                        createChip("Fulfilled", formatMoney(dashboard && dashboard.fulfilledRevenue), (dashboard && dashboard.fulfilledRevenue) > EPS ? "success" : "neutral")
                    ],
                    rebuildDetails: !!rebuildDetails,
                    onToggle: () => {
                        state.demandExpanded = !state.demandExpanded;
                        saveCollapsePreferences();
                        renderDemandStrip(state.demandExpanded);
                        syncDemandDerived();
                    },
                    renderDetails: details => renderDemand(details)
                });
            }

            function renderCropPlan(rebuildDetails) {
                const crop = selectedCrop();
                const cropCount = Array.isArray(plan.crops) ? plan.crops.length : 0;
                renderStripBox(cropPlanBox, {
                    title: "Crop Plan",
                    expanded: true, collapsible: false, // CHANGE
                    summaryChips: [
                        createChip("Crops", String(cropCount), "neutral"),
                        createChip("Selected", crop ? cropLabel(crop) : "No crop selected", crop ? "primary" : "neutral")
                    ],
                    rebuildDetails: !!rebuildDetails,
                    renderDetails: details => { details.appendChild(addRow); details.appendChild(dashboardGrid); }
                });
            }

            function renderPackages(crop, content) {
                content.dataset.yearPlanPackagesSection = "true"; // CHANGE
                const defaultLabel = document.createElement("label");
                defaultLabel.className = "yp-row";
                const saveDefault = document.createElement("input");
                saveDefault.type = "checkbox"; saveDefault.checked = !!crop.savePackagesAsDefault;
                defaultLabel.appendChild(saveDefault); defaultLabel.appendChild(document.createTextNode("Save as default for plant"));
                content.appendChild(defaultLabel);
                const rowsHost = document.createElement("div");
                rowsHost.style.cssText = "display:flex;flex-direction:column;gap:7px;margin-top:10px;";
                content.appendChild(rowsHost);
                const add = mkBtn("Add package", "add", "Add a package unit and price for this crop."); // CHANGE: explicit action tooltip.
                add.style.marginTop = "8px";
                add.setAttribute('data-trellis-quickstart', 'plan-add-package'); // NEW
                content.appendChild(add);
                saveDefault.addEventListener("change", () => { crop.savePackagesAsDefault = saveDefault.checked; renderFooter(); });

                function renderRows() {
                    rowsHost.innerHTML = "";
                    crop.packages = Array.isArray(crop.packages) ? crop.packages : [];
                    for (const [packageIndex, pkg] of crop.packages.entries()) {
                        const row = document.createElement("div");
                        row.className = "yp-package-row";
                        row.dataset.trellisSurface = "entry"; // NEW: shared surface hierarchy.
                        row.dataset.packageIndex = String(packageIndex);
                        row.dataset.cropId = String(crop.id || "");
                        const unit = mkInput("text", pkg.unit || "");
                        unit.placeholder = "package label";
                        const baseQty = mkInput("number", pkg.baseQty ?? 1);
                        const currentBaseType = String(pkg.baseType || "kg").trim().toLowerCase();
                        const baseOptions = currentBaseType === "plants" ? PACKAGE_BASE_OPTIONS.concat([{ value: "plants", label: "plants (legacy)" }]) : PACKAGE_BASE_OPTIONS;
                        const baseType = mkSelect(baseOptions, currentBaseType || "kg");
                        const price = mkInput("number", Number.isFinite(Number(pkg.price)) ? pkg.price : "");
                        setYearPlanField(unit, "unit", { cropId: crop.id, packageIndex });
                        setYearPlanField(baseQty, "baseQty", { cropId: crop.id, packageIndex });
                        setYearPlanField(baseType, "baseType", { cropId: crop.id, packageIndex });
                        setYearPlanField(price, "price", { cropId: crop.id, packageIndex });
                        const remove = mkBtn("Remove", "danger", "Remove this package definition from the crop."); // CHANGE: explicit action tooltip.
                        addPackageField(row, "Unit", unit);
                        addPackageField(row, "Quantity", baseQty);
                        addPackageField(row, "Base", baseType);
                        addPackageField(row, "Price", price);
                        row.appendChild(remove);
                        rowsHost.appendChild(row);
                        unit.addEventListener("input", () => { pkg.unit = unit.value; debounceRefresh({ rebuildSelfSufficiency: true, rebuildDemand: true, rebuildCsa: true }); });
                        baseQty.addEventListener("input", () => { pkg.baseQty = numericEntry(baseQty); debounceRefresh({ rebuildSelfSufficiency: true }); });
                        baseType.addEventListener("change", () => { pkg.baseType = baseType.value; refreshDerived(null, { rebuildSelfSufficiency: true }); });
                        price.addEventListener("input", () => { pkg.price = price.value === "" ? null : Number(price.value); debounceRefresh({ rebuildSelfSufficiency: true, rebuildDemand: true }); });
                        remove.addEventListener("click", () => { if (!removePackageAndLinkedRows(crop, pkg)) return; renderRows(); refreshDerived(null, { rebuildSelfSufficiency: true, rebuildDemand: true, rebuildCsa: true }); }); // CHANGE
                    }
                }

                add.addEventListener("click", () => {
                    addPackageAndFocusUnit(crop); // CHANGE
                });
                renderRows();
            }

            function renderSelectedEditor() {
                card.dataset.quickstartCrop = String(state.selectedCropId || ''); // NEW: semantic selection survives editor rerenders.
                editorBox.innerHTML = "";
                editorRefs = {};
                const crop = selectedCrop();
                if (!crop) {
                    const empty = document.createElement("div");
                    empty.style.cssText = "padding:24px;color:var(--trellis-surface-muted,#666);text-align:center;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                    empty.textContent = "Add or select a crop to edit its plan.";
                    editorBox.appendChild(empty);
                    return;
                }
                const head = document.createElement("div");
                head.style.cssText = "padding:10px 12px;border-bottom:1px solid var(--trellis-surface-border,#ddd);display:flex;justify-content:space-between;gap:10px;align-items:center;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                head.dataset.trellisSurface = "header"; // NEW: shared surface hierarchy.
                const title = document.createElement("div");
                title.style.cssText = "font-size:14px;font-weight:700;";
                title.textContent = cropLabel(crop);
                const remove = mkBtn("Remove crop", "danger", "Remove this crop and its linked demand, self-use, and CSA rows from the year plan."); // CHANGE: explicit action tooltip.
                head.appendChild(title); head.appendChild(remove);
                const tabs = document.createElement("div"); // CHANGE
                tabs.className = "trellis-dialog-tabs"; // CHANGE: nested crop tabs share the main dialog appearance.
                const content = document.createElement("div");
                content.style.padding = "12px";
                for (const tab of [{ id: "basics", label: "Basics" }, { id: "packages", label: "Packages" }]) {
                    const button = mkBtn(tab.label, "neutral"); button.classList.add("trellis-dialog-tab"); button.setAttribute("aria-pressed", String(state.activeTab === tab.id)); // CHANGE: expose the existing crop editor selection.
                    button.setAttribute('data-trellis-quickstart', tab.id === 'basics' ? 'plan-basics' : 'plan-packages-tab'); // CHANGE
                    button.addEventListener("click", () => { state.activeTab = tab.id; renderSelectedEditor(); syncEditorDerived(); }); // CHANGE: internal navigation preserves the dirty draft and discard/recovery baselines.
                    tabs.appendChild(button);
                }
                editorBox.appendChild(head); editorBox.appendChild(tabs); editorBox.appendChild(content);
                if (state.activeTab === "packages") renderPackages(crop, content);
                else renderBasics(crop, content);
                remove.addEventListener("click", () => {
                    if (!confirmCropRemoval(crop)) return; // CHANGE
                    const index = removePlanCropAndLinkedRows(crop); // CHANGE
                    const nextCropId = YearPlanDashboard.resolveSelectedCropId(plan.crops, "", index);
                    if (nextCropId) setSelectedCropEverywhere(nextCropId);
                    else { state.selectedCropId = ""; plan.cropFilterId = ""; cropFilterSel.value = ""; }
                    saveCollapsePreferences();
                    renderSelectedEditor(); fillCropFilter(); refreshDerived(null, { rebuildSelfSufficiency: true, rebuildCsa: true, rebuildDemand: true }); loadAddCropOptions(false);
                });
                syncEditorDerived();
            }

            function renderCsa(rebuildDetails) {
                plan.csa = plan.csa || { enabled: false, boxesPerWeek: 0, start: "", end: "", components: [] };
                const componentCount = Array.isArray(plan.csa.components) ? plan.csa.components.length : 0;
                const start = YearPlanDashboard.formatYmd(plan.csa.start) || "?";
                const end = YearPlanDashboard.formatYmd(plan.csa.end) || "?";
                const csaErrors = PlanSchema.validateCsa(plan);
                const csaMetric = dashboard && dashboard.csaMetric || {};
                renderStripBox(csaBox, {
                    title: "CSA",
                    expanded: state.csaExpanded,
                    renderHeaderControls: host => host.appendChild(createEnabledToggle("Enabled", !!plan.csa.enabled, checked => { plan.csa.enabled = checked; refreshDerived(null, { rebuildCsa: true }); })), // CHANGE
                    summaryChips: !plan.csa.enabled ? [createDisabledChip()] : [ // CHANGE
                        createChip(plan.csa.recurrence ? "Base shares per pickup" : "Boxes/week", String(Math.max(0, Math.trunc(Number(plan.csa.boxesPerWeek) || 0))), "neutral"), // CHANGE
                        csaErrors.length ? createValidationAttentionChip("CSA setup issues", "danger", csaErrors, true, () => { state.csaExpanded = true; renderCsa(true); }) : createChip("Dates", `${start}-${end}`, "neutral"), // CHANGE
                        createChip("Components", String(componentCount), "neutral"),
                        createChip("Avg. component value", formatMoney(csaMetric.componentValuePerBox), "neutral"),
                        createChip(plan.csa.salePriceMode === "manual" ? "Sale value" : "Avg. sale value", formatMoney(csaMetric.salePricePerBox), "neutral"),
                        createChip("Potential", formatMoney(csaMetric.potentialRevenue), "neutral"),
                        createChip("Fulfilled", formatMoney(csaMetric.fulfilledRevenue), Number(csaMetric.fulfilledRevenue) > EPS ? "success" : "neutral")
                    ],
                    rebuildDetails: !!rebuildDetails && state.csaExpanded,
                    onToggle: () => { state.csaExpanded = !state.csaExpanded; saveCollapsePreferences(); renderCsa(state.csaExpanded); },
                    renderDetails: details => { renderCsaDetails(details); applyDisabledAreaState(details, !plan.csa.enabled); } // CHANGE
                });
            }

            function renderCsaDetails(details) {
                appendChannelLevel(details, "csa"); // NEW
                const exchange = document.createElement('button'); exchange.textContent = 'Publish CSA in The Grand Exchange'; exchange.title = 'Publish the saved year plan as a CSA season.'; // NEW
                window.Trellis?.ui?.applyButtonStyle?.(exchange, 'open'); // CHANGE: opens the CSA publishing workflow.
            exchange.addEventListener('click', () => window.TrellisInventories?.openExchange({ ui, garden: moduleCell, year: plan.year, publishCsa: true })); details.appendChild(exchange); // NEW
                const controls = document.createElement("div");
                controls.className = "yp-row";
                const pricingControls = document.createElement("div");
                pricingControls.className = "yp-row";
                const boxes = mkInput("number", plan.csa.boxesPerWeek ?? 0, 90);
                const start = mkInput("date", plan.csa.start || "", 145);
                const end = mkInput("date", plan.csa.end || "", 145);
                const componentValue = mkInput("number", Math.max(0, Number(plan.csa.__componentValuePerBox) || 0).toFixed(2), 110);
                componentValue.readOnly = true;
                componentValue.title = "Average value across scheduled pickups. Each pickup uses the prices of the packages in its basket.";
                const salePrice = mkInput("number", csaPriceText(), 110);
                salePrice.min = "0"; salePrice.step = "any";
                salePrice.title = "Automatic prices vary by pickup. Enter a fixed price to use it for every pickup.";
                const resetSale = mkBtn("Reset", "danger");
                resetSale.title = "Reset sale value to the derived component value.";
                setYearPlanField(boxes, "boxesPerWeek");
                setYearPlanField(start, "start");
                setYearPlanField(end, "end");
                setYearPlanField(componentValue, "componentValuePerBox");
                setYearPlanField(salePrice, "salePricePerBox");
                const capacityLabel = document.createTextNode(plan.csa.recurrence ? "Base shares per pickup" : "Boxes/week"); // CHANGE
                controls.appendChild(capacityLabel); controls.appendChild(boxes); controls.appendChild(document.createTextNode("Start")); controls.appendChild(start); controls.appendChild(document.createTextNode("End")); controls.appendChild(end); // CHANGE
                const calendarControls = document.createElement("div"); calendarControls.className = "yp-row"; // CHANGE
                const cadence = plan.csa.recurrence; // CHANGE
                const frequency = setYearPlanField(mkSelect([{ value: "weekly", label: "Weekly" }, { value: "biweekly", label: "Every two weeks" }, { value: "monthly", label: "Monthly" }], cadence?.frequency ?? "weekly"), "recurrence"); // CHANGE
                const weekday = setYearPlanField(mkSelect([{ value: "", label: "Choose a weekday" }, ...["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((label, value) => ({ value, label }))], cadence?.weekday), "pickupWeekday"); // CHANGE
                const ordinal = setYearPlanField(mkSelect(["First", "Second", "Third", "Fourth", "Last"].map((label, index) => ({ value: index === 4 ? "last" : index + 1, label })), cadence?.ordinal ?? 1), "pickupOrdinal"); // CHANGE
                for (const [label, input] of [["Pickup frequency", frequency], ["Pickup day", weekday], ["Which week", ordinal]]) { // CHANGE
                    const field = document.createElement("label"); field.append(document.createTextNode(label + " "), input); calendarControls.appendChild(field); // CHANGE
                } // CHANGE
                ordinal.parentElement.hidden = frequency.value !== "monthly"; // CHANGE
                pricingControls.appendChild(document.createTextNode("Avg. component value / box")); pricingControls.appendChild(componentValue); pricingControls.appendChild(document.createTextNode("Sale value / box")); pricingControls.appendChild(salePrice); pricingControls.appendChild(resetSale);
                const rowsHost = document.createElement("div");
                rowsHost.style.cssText = "display:flex;flex-direction:column;gap:7px;margin-top:10px;";
                const add = mkBtn("Manage packages", "add"); // CHANGE
                add.style.marginTop = "8px";
                add.disabled = !(plan.crops || []).length; // CHANGE
                setYearPlanField(add, "components");
                add.title = (plan.crops || []).length ? "Add or remove crop packages for CSA." : "Add crops before managing packages."; // CHANGE
                details.appendChild(controls); details.appendChild(calendarControls); details.appendChild(pricingControls); details.appendChild(rowsHost); details.appendChild(add); // CHANGE
                csaRefs = { componentValue, salePrice, resetSale };
                const refreshSummary = () => { renderCsa(false); };
                const syncCadence = () => { // CHANGE
                    if (weekday.value === "") weekday.value = String(plan.weekStartDow); // CHANGE
                    const monthly = frequency.value === "monthly"; ordinal.parentElement.hidden = !monthly; // CHANGE
                    plan.csa.recurrence = { frequency: frequency.value, weekday: Number(weekday.value), ...(monthly ? { ordinal: ordinal.value === "last" ? ordinal.value : Number(ordinal.value) } : {}) }; // CHANGE
                    capacityLabel.textContent = "Base shares per pickup"; refreshSummary(); debounceRefresh(); // CHANGE
                }; // CHANGE
                for (const input of [frequency, weekday, ordinal]) input.addEventListener("change", syncCadence); // CHANGE
                const syncNonDateControls = () => { plan.csa.boxesPerWeek = numericEntry(boxes); refreshSummary(); debounceRefresh(); }; // CHANGE
                boxes.addEventListener("input", syncNonDateControls);
                salePrice.addEventListener("input", () => { plan.csa.salePriceMode = "manual"; plan.csa.salePricePerBox = numericEntry(salePrice); refreshSummary(); debounceRefresh(); });
                resetSale.addEventListener("click", () => { plan.csa.salePriceMode = "auto"; plan.csa.salePricePerBox = Math.max(0, Number(plan.csa.__componentValuePerBox) || 0); salePrice.value = plan.csa.salePricePerBox.toFixed(2); refreshSummary(); refreshDerived(); });
                bindPairedDateControls(start, end, {
                    diagnostic: "CSA start date cannot be after end date.",
                    setStart: value => { plan.csa.start = value; },
                    setEnd: value => { plan.csa.end = value; },
                    afterCommit: beforeDateRanges => { refreshSummary(); refreshDerived(beforeDateRanges); }
                });

                function renderRows() {
                    rowsHost.innerHTML = "";
                    plan.csa.components = Array.isArray(plan.csa.components) ? plan.csa.components : [];
                    for (const [componentIndex, component] of plan.csa.components.entries()) {
                        const row = document.createElement("div");
                        row.className = "yp-row";
                        row.dataset.csaComponentIndex = String(componentIndex);
                        const crop = PlanMath.findCrop(plan, component.cropId);
                        const cropSelect = mkCropSelectForDestination("csa", "csa", component.cropId || "", component, 220); // CHANGE
                        const qty = mkInput("number", component.qty ?? 1, 70);
                        const unit = mkPackageUnitSelect(crop, component.unit || defaultUnit(crop), 130, allowedPackageKeysForRow(crop, component.unit, "csa", "csa", component)); // CHANGE
                        const every = mkInput("number", component.everyNWeeks ?? 1, 65);
                        const from = mkInput("date", component.start || plan.csa.start || "", 145);
                        const to = mkInput("date", component.end || plan.csa.end || "", 145);
                        ensureSelectOption(cropSelect, component.cropId, `${component.cropId || "Missing crop"} (unavailable)`);
                        cropSelect.value = String(component.cropId || "");
                        setYearPlanField(cropSelect, "cropId", { componentIndex });
                        setYearPlanField(qty, "qty", { componentIndex });
                        setYearPlanField(unit, "unit", { componentIndex });
                        setYearPlanField(every, "everyNWeeks", { componentIndex });
                        setYearPlanField(from, "start", { componentIndex });
                        setYearPlanField(to, "end", { componentIndex });
                        const remove = mkBtn("Remove", "danger", "Remove this component from the CSA box."); // CHANGE: explicit action tooltip.
                        row.appendChild(wrapDestinationCropSelect(cropSelect)); row.appendChild(qty); row.appendChild(unit); row.appendChild(document.createTextNode("Every")); row.appendChild(every); row.appendChild(document.createTextNode("weeks")); row.appendChild(from); row.appendChild(to); row.appendChild(remove); // CHANGE
                        rowsHost.appendChild(row);
                        cropSelect.addEventListener("change", () => { const nextCrop = handleCropSelectPackageNavigation(cropSelect, component.cropId); if (!nextCrop) return; component.cropId = cropSelect.value; component.unit = firstUnusedPackageUnit(nextCrop, "csa", "csa", component); renderRows(); refreshDerived(); }); // CHANGE
                        qty.addEventListener("input", () => { component.qty = numericEntry(qty); debounceRefresh(); });
                        unit.addEventListener("change", () => handlePackageUnitSelection(unit, component.cropId, value => { component.unit = value; }, () => refreshDerived(null, { rebuildCsa: true }))); // CHANGE
                        every.addEventListener("input", () => { component.everyNWeeks = numericEntry(every); debounceRefresh(); });
                        bindPairedDateControls(from, to, {
                            diagnostic: `CSA component start date cannot be after end date for "${crop ? crop.plant || crop.id : component.cropId}".`,
                            setStart: value => { component.start = value; },
                            setEnd: value => { component.end = value; }
                        });
                        remove.addEventListener("click", () => { plan.csa.components = plan.csa.components.filter(item => item !== component); renderRows(); refreshSummary(); refreshDerived(); });
                    }
                }
                add.addEventListener("click", () => {
                    openCsaPackagePicker(renderRows, refreshSummary); // CHANGE
                });
                renderRows();
            }

            function renderAll() {
                fillPlanCheckScope();
                fillCropFilter();
                renderSelectedEditor();
                renderCropPlan(true);
                refreshDerived(null, { rebuildSelfSufficiency: true, rebuildCsa: true, rebuildDemand: true });
                activateSectionTab(state.activeSectionTab, { persist: false }); // CHANGE: loading a year restores only local navigation, never a plan edit.
                emitHarvestWindowsNeeded(plan.crops || []); // CHANGE: loaded crops can receive sowing-window estimates, not only newly added crops.
                loadAddCropOptions(false);
            }

            function savePackageDefault(plantId, packages) { // CHANGE
                const graph = ui.editor.graph, references = graph.__trellisReferences;
                const access = references?.defaultAccess(moduleCell);
                if (access) window.TrellisReferenceCore.requireDefaultEdit(access, PlanRepository.getDefaultsForPlant(plantId), packages);
                PlanRepository.saveDefaultsForPlant(plantId, packages); // CHANGE: the existing diagram metadata permission still applies.
                if (JSON.stringify(PlanRepository.getDefaultsForPlant(plantId)) !== JSON.stringify(packages)) throw new Error('Could not save package defaults in the diagram.'); // CHANGE
            } // CHANGE
            function persistPackageDefaults() {
                for (const crop of (plan.crops || [])) {
                    if (crop.savePackagesAsDefault && crop.plantId && Array.isArray(crop.packages)) savePackageDefault(crop.plantId, crop.packages); // CHANGE
                }
            }

            function validateSaveReadiness() {
                return ((plan && plan.crops) || []).length
                    ? []
                    : [{ scope: "plan", code: "plan.empty_crops", message: EMPTY_PLAN_SAVE_MESSAGE, target: { area: "crop-list" } }]; // CHANGE: publishing requires an allocatable crop plan.
            }

            function commitValidationErrors() {
                return YearPlanDashboard.uniqueValidationResults([
                    ...PlanSchema.validate(plan),
                    ...validateSaveReadiness()
                ]);
            } // CHANGE: committed plans stay allocatable; drafts may remain incomplete.

            function isCommitReady() {
                return commitValidationErrors().length === 0;
            } // CHANGE

            function noteDraftSaved(record, validationErrors, submitted = plan) { // CHANGE
                loadedDraftForCurrentYear = true;
                state.lastDraftSavedAt = parseStoredDate(record && record.updatedAt) || new Date();
                YearPlanDashboard.markBaseline(state, submitted, null); // CHANGE: acceptance acknowledges only the immutable draft sent to persistence.
                state.validationState = (validationErrors || []).length ? "invalid" : "idle";
            } // CHANGE

            function saveDraft(validationErrors) { // CHANGE
                if (!plannerCanEdit()) return null; // CHANGE: denied or stale sessions cannot persist recovered drafts.
                const context = ui.editor.graph.__trellisEditContext || window.TrellisEditContext?.install(ui); // CHANGE
                const submitted = PlanSchema.clonePlain(plan), submittedYear = currentYear, writeDraft = () => PlanRepository.saveDraftForYear(moduleCell, submittedYear, submitted); // CHANGE: capture the destination before asynchronous persistence.
                const acknowledge = saved => { if (SessionController.isActive(session) && plannerContextIsCurrent() && currentYear === submittedYear) noteDraftSaved(saved, validationErrors || [], submitted); return saved; }; // NEW: an old save cannot establish a replacement session/year's baseline.
                const record = graph.__trellisOwnerWorkspace ? writeDraft() : context?.apply ? context.apply({ cells: [moduleCell], manualSources: [moduleCell], includeAncestors: false, editor: plannerHold }, writeDraft) : writeDraft(); // CHANGE
                return record?.then ? record.then(acknowledge) : acknowledge(record); // CHANGE: synchronous and asynchronous writes share the submitted baseline.
            } // CHANGE

            function saveDraftIfDirty() {
                if (resetting) return false;
                if (!plannerCanEdit()) return false; // CHANGE
                if (!YearPlanDashboard.isDirty(state, plan)) return false;
                const saved = saveDraft(commitValidationErrors()); saved?.catch?.(error => { if (SessionController.isActive(session)) { state.extraDiagnostics = [error.message]; renderFooter(); } }); // CHANGE: background draft failures remain visible without an unhandled rejection.
                return saved || true; // CHANGE: navigation may await acceptance; synchronous callers retain their truthy result.
            } // CHANGE

            session.disposers.push(() => { if (SessionController.isActive(session)) saveDraftIfDirty(); }); // CHANGE: replaced dialogs also preserve dirty work as drafts.

            function closeSavedPlan(savedYear) { // CHANGE: acceptance may arrive after new typing, navigation or replacement.
                if (!SessionController.isActive(session) || !plannerContextIsCurrent() || currentYear !== savedYear) return false; // CHANGE
                if (YearPlanDashboard.isDirty(state, plan)) { state.extraDiagnostics = ['Newer changes remain unsaved. Save them before closing.']; renderFooter(); return false; } // CHANGE
                SessionController.close(); return true; // CHANGE: each caller retains its existing database-release boundary.
            } // CHANGE

            function focusSaveValidationFailure() {
                activateSectionTab("plan-check"); // CHANGE: draft validation must not focus a control in a hidden workspace.
                const firstDiagnostics = planCheckBox.querySelector(".yp-diagnostics-trigger, .yp-diagnostics-item, .yp-chip[data-clickable='true']"); // CHANGE: focus a visible diagnostic or its details button, rather than a hidden crop badge.
                const planCheckHeader = card.querySelector('[data-year-plan-strip="plan-check"] .yp-strip-header');
                if (firstDiagnostics) focusAndHighlight(firstDiagnostics);
                else if (planCheckHeader) { planCheckHeader.tabIndex = -1; focusAndHighlight(planCheckHeader); } // CHANGE: empty-plan save failures have only the Plan Check list.
            }

            function saveCurrent(closeAfter, requireCommit = false) {
                if (resetting || saving || changingYear) return false;
                const quickstartCapture = graph.__trellisQuickstart?.capture();
                saving = true;
                try {
                    const result = plannerHold?.commit
                        ? plannerHold.commit({ explicit: true, closeAfter, requireCommit, quickstartCapture })
                        : withPlannerHold(() => commitCurrent(closeAfter, requireCommit, quickstartCapture));
                    if (result?.then) return result.finally(() => { saving = false; });
                    saving = false;
                    return result;
                } catch (error) { saving = false; throw error; }
            }
            function commitCurrent(closeAfter, requireCommit = false, quickstartCapture = null) {
                if (resetting) return false;
                const savedYear = currentYear; // CHANGE: completion belongs to the submitted year and session.
                if (!plannerCanEdit()) { syncPlannerAccess(); return false; } // CHANGE
                state.saveValidationErrors = validateSaveReadiness(); // CHANGE: save-only rule runs for Save/commit readiness and draft diagnostics.
                refreshDerived(null, { notifyEdit: false }); // CHANGE: do not start another access check just before completing this edit.
                const validationErrors = commitValidationErrors(); // CHANGE
                if (validationErrors.length) {
                    const finishInvalid = () => { // CHANGE
                    if (!SessionController.isActive(session) || !plannerContextIsCurrent() || currentYear !== savedYear) return false; // CHANGE
                    state.planCheckExpanded = true;
                    if (state.saveValidationErrors.some(error => error && error.code === "plan.empty_crops")) state.cropPlanExpanded = true; // CHANGE: show where to add the required crop.
                    if (PlanSchema.validateCsa(plan).length) state.csaExpanded = true;
                    if (closeAfter) return closeSavedPlan(savedYear); // CHANGE: later typing remains available for another save.
                    renderCsa(true); renderPlanCheck(); renderFooter();
                    focusSaveValidationFailure();
                    return !requireCommit; // CHANGE
                    }; // CHANGE
                    if (!requireCommit) { const saved = saveDraft(validationErrors); if (saved?.then) return saved.then(() => { plannerHold?.complete?.(); return finishInvalid(); }); plannerHold?.complete?.(); } // CHANGE
                    return finishInvalid(); // CHANGE
                }
                const graph = ui.editor.graph, context = graph.__trellisEditContext || window.TrellisEditContext?.install(ui), submitted = PlanSchema.clonePlain(plan); // CHANGE
                const defaults = (plan.crops || []).filter(crop => crop.savePackagesAsDefault && crop.plantId && Array.isArray(crop.packages)).map(crop => ({ plantId: crop.plantId, packages: JSON.parse(JSON.stringify(crop.packages)) })); // CHANGE
                const apply = () => { PlanRepository.savePlanForYear(moduleCell, currentYear, plan); PlanRepository.deleteDraftForYear(moduleCell, currentYear); }; // CHANGE
                if (graph.__trellisOwnerWorkspace) return PlanRepository.savePlanForYear(moduleCell, currentYear, submitted).then(finishCommitted); // CHANGE: acceptance precedes the clean UI baseline.
                if (context?.apply) context.apply({ cells: [moduleCell], manualSources: [moduleCell], includeAncestors: false, editor: plannerHold }, apply); else apply(); // CHANGE
                return finishCommitted(); // CHANGE
                function finishCommitted() { // CHANGE
                if (!SessionController.isActive(session) || !plannerContextIsCurrent() || currentYear !== savedYear) return false; // CHANGE
                loadedExistingForCurrentYear = true;
                loadedDraftForCurrentYear = false; // CHANGE
                YearPlanDashboard.markBaseline(state, submitted, new Date()); // CHANGE: acceptance acknowledges the submitted draft only.
                state.closePromptOpen = false;
                state.saveValidationErrors = []; // CHANGE: clear save-only diagnostics after a successful save.
                state.extraDiagnostics = [];
                state.lastDraftSavedAt = null; // CHANGE
                refreshDerived();
                plannerHold?.complete?.(); // CHANGE: the open, clean planner stops pinning the garden.
                graph.__trellisQuickstart?.recordPlanAction?.('plan-committed', quickstartCapture); // NEW: drafts and failed validation never reach this path.
                if (context?.saveDefaults && defaults.length) void context.saveDefaults({ id: 'year-plan-defaults:' + moduleCell.id + ':' + currentYear, title: 'Year plan applied', notify: true, tasks: defaults.map(item => ({ name: 'crop ' + item.plantId + ' packages', save: async guard => { guard(); savePackageDefault(item.plantId, item.packages); } })) }); else if (!context?.saveDefaults) persistPackageDefaults(); // CHANGE
                if (closeAfter) { // CHANGE: only a committed Save & Close can complete this round trip.
                    const returnTarget = session.returnToAllocate; // CHANGE
                    if (!closeSavedPlan(savedYear)) return false; // CHANGE: newer unsaved entries cannot be lost or return prematurely to Allocate.
                    if (returnTarget) window.dispatchEvent(new CustomEvent("usl:allocatePlanRequested", { detail: returnTarget })); // CHANGE: drafts, ordinary saves, and other close paths never return automatically.
                } // CHANGE
                return true;
                } // CHANGE
            }

            function requestClose() {
                if (resetting || saving || changingYear) return;
                if (session.holdLost) { SessionController.close(); DbClient.release()?.catch(() => {}); return; } // CHANGE: closing a frozen editor must neither save nor reacquire its old hold.
                if (!plannerCanEdit()) { if (plannerIdentityIsCurrent() && YearPlanDashboard.isDirty(state, plan)) { state.closePromptOpen = true; renderFooter(); } else SessionController.close(); return; } // CHANGE: read-only closure never autosaves or discards a dirty draft implicitly.
                const close = () => { // CHANGE: every draft-close path awaits acceptance and revalidates its owner and remaining edits.
                    refreshDerived(); const savedYear = currentYear, saved = saveDraftIfDirty(); // CHANGE
                    const finish = () => { if (!closeSavedPlan(savedYear)) return false; DbClient.release()?.catch(() => {}); return true; }; // CHANGE
                    return saved?.then ? saved.then(finish) : finish(); // CHANGE
                }; // CHANGE
                return YearPlanDashboard.isDirty(state, plan) ? withPlannerHold(close) : close(); // NEW
            }

            const yearInput = mkInput("number", currentYear, 88);
            yearInput.min = "1900"; yearInput.max = "3000";
            const templateSel = document.createElement("select");
            templateSel.style.cssText = "padding:5px 6px;border:1px solid var(--trellis-control-border,#bbb);border-radius:6px;min-width:190px;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            const templateNameInput = mkInput("text", "", 170);
            templateNameInput.placeholder = "Template name";
            const applyTemplate = mkBtn("Apply template", "neutral");
            const saveTemplate = mkBtn("Save template", "add");
            const deleteTemplate = mkBtn("Delete template", "danger");
            const save = mkBtn("Save", "add");
            const saveClose = mkBtn("Save & Close", "add");
            const close = mkBtn("Close", "close"); // CHANGE
            close.setAttribute('data-trellis-quickstart', 'mode-close'); // NEW
            const exportButton = mkBtn("Export", "neutral", "Export this year plan as JSON."); // CHANGE: explicit action tooltip.
            const reset = mkBtn(loadedExistingForCurrentYear ? "Reset" : "Clear", "danger");
            const promptSave = mkBtn("Save and Close", "add");
            const promptDiscard = mkBtn("Discard", "danger", "Discard unsaved plan changes and close the year planner."); // CHANGE: explicit action tooltip.
            const promptCancel = mkBtn("Cancel", "close"); // CHANGE: dismiss the unsaved-changes prompt with the red outline.
            titleEl.textContent = `Plan Year ${currentYear}`;
            headerControls.appendChild(headerStatus);
            headerActions.appendChild(save); headerActions.appendChild(saveClose); headerActions.appendChild(close);
            header.appendChild(titleEl); header.appendChild(headerControls); header.appendChild(headerActions);
            card.appendChild(accessNotice); // CHANGE
            secondaryToolbar.appendChild(document.createTextNode("Year")); secondaryToolbar.appendChild(yearInput); secondaryToolbar.appendChild(document.createTextNode("Template")); secondaryToolbar.appendChild(templateSel); secondaryToolbar.appendChild(templateNameInput); secondaryToolbar.appendChild(applyTemplate); secondaryToolbar.appendChild(saveTemplate); secondaryToolbar.appendChild(deleteTemplate);
            yearInput.setAttribute('data-trellis-quickstart', 'plan-year'); save.setAttribute('data-trellis-quickstart', 'plan-save'); // NEW
            fillTemplateDropdown();
            saveTemplate.disabled = true;
            refreshTemplateButtonTooltips(); // CHANGE

            const addCropsButton = mkBtn("Add/Remove crops", "add", "Choose crops to add to or remove from this year plan."); // CHANGE
            addCropsButton.setAttribute('data-trellis-quickstart', 'plan-add-crops'); // NEW
            const reloadPlants = mkBtn("Reload crops", "neutral", "Reload the crop catalog from the local database."); // CHANGE: explicit action tooltip.
            const plantMessage = document.createElement("span");
            plantMessage.style.color = "var(--trellis-surface-muted,#666)"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            addRow.appendChild(addCropsButton); addRow.appendChild(reloadPlants); addRow.appendChild(plantMessage); // CHANGE
            if (window.TrellisSeedMatching && window.TrellisInventories?.openSeedSourcing && graph.__trellisOwnerWorkspace) {
                const sourcing = mkBtn('Seed sourcing', 'open', 'Review yearly seed needs, substitutions and sowings across your gardens.');
                sourcing.addEventListener('click', () => window.TrellisInventories.openSeedSourcing({ ui, garden: moduleCell, year: Number(currentYear) }));
                addRow.appendChild(sourcing);
            }
            if (window.TrellisInventories) { const suppliers = mkBtn('Supplier products', 'open', 'Choose active supplier catalogues and preferred products for future plantings.'); suppliers.addEventListener('click', () => window.TrellisInventories.openExchange({ ui, garden: moduleCell, year: currentYear, catalogues: true })); addRow.appendChild(suppliers); } // NEW

            footerActions.appendChild(exportButton); footerActions.appendChild(reset);
            closePrompt.appendChild(promptSave); closePrompt.appendChild(promptDiscard); closePrompt.appendChild(promptCancel);

            function addCropOptionId(option) {
                return `addcrop:${String(option && option.plantId || "")}:${option && option.varietyId != null ? String(option.varietyId) : "base"}${option && option.growthStageKey !== "mature" ? ":" + option.growthStageKey : ""}`; // CHANGE
            } // CHANGE

            function makeAddCropLeaf(option, disabled, meta) {
                const id = addCropOptionId(option);
                return {
                    id,
                    label: option.varietyName ? option.varietyName : "Base plant",
                    meta: meta || "",
                    selectable: !disabled,
                    disabled: !!disabled,
                    value: option
                };
            } // CHANGE

            function makeAddVarietyActionNode(plantId) { // CHANGE
                return { // CHANGE
                    id: `addcrop:add-variety:${String(plantId || "")}`, // CHANGE
                    label: "Add variety...", // CHANGE
                    action: "add-variety", // CHANGE
                    plantId: String(plantId || ""), // CHANGE
                    selectable: false, // CHANGE
                    disabled: false // CHANGE
                }; // CHANGE
            } // CHANGE

            function makeAddCropGroupNode(plantId, key, label, children) { // CHANGE
                return { id: `addcrop:${key}:${String(plantId || "")}`, label, countKind: key, children: children || [] }; // CHANGE
            } // CHANGE

            function makeAddCropPlantChildren(group) { // CHANGE
                const children = []; // CHANGE
                if (group.baseLeaf) children.push(group.baseLeaf); // CHANGE
                if (group.defaultLeaves.length && group.userLeaves.length) { // CHANGE
                    children.push(makeAddCropGroupNode(group.plantId, "trellis-defaults", "Trellis defaults", group.defaultLeaves)); // CHANGE
                    children.push(makeAddCropGroupNode(group.plantId, "your-varieties", "Your varieties", [group.addVarietyNode].concat(group.userLeaves))); // CHANGE
                } else if (group.defaultLeaves.length) { // CHANGE
                    children.push(makeAddCropGroupNode(group.plantId, "trellis-defaults", "Trellis defaults", group.defaultLeaves)); // CHANGE
                    children.push(makeAddCropGroupNode(group.plantId, "your-varieties", "Your varieties", [group.addVarietyNode])); // CHANGE
                } else { // CHANGE
                    children.push(group.addVarietyNode); // CHANGE
                    children.push(...group.userLeaves); // CHANGE
                } // CHANGE
                return children; // CHANGE
            } // CHANGE

            function makeAddCropPlantNode(group) { // CHANGE
                const children = makeAddCropPlantChildren(group); // CHANGE
                return {
                    id: `addcrop:plant:${String(group.plantId || group.plantName)}`,
                    label: group.plantName || "Crop", // CHANGE: counts use explicit units beside the plant name.
                    countKind: "plant", // CHANGE
                    selects: group.baseLeafId ? "base" : null,
                    baseLeafId: group.baseLeafId,
                    children
                };
            } // CHANGE

            function appendAddCropCategory(nodes, label, optionsByPlant) {
                const plants = Array.from(optionsByPlant.values()).sort((a, b) => String(a.plantName || "").localeCompare(String(b.plantName || "")));
                const children = plants.map(group => makeAddCropPlantNode(group)); // CHANGE
                if (children.length) nodes.push({ id: `addcrop:category:${label.toLocaleLowerCase().replace(/[^a-z0-9]+/g, "-")}`, label, countKind: "category", children }); // CHANGE
            } // CHANGE

            function addOptionToPlantGroup(map, option, disabled, meta) { // CHANGE
                const plantId = String(option.plantId || ""); // CHANGE
                if (!map.has(plantId)) map.set(plantId, { plantId, plantName: option.plantName, baseLeaf: null, baseLeafId: "", defaultLeaves: [], userLeaves: [], addVarietyNode: makeAddVarietyActionNode(plantId) }); // CHANGE
                const group = map.get(plantId); // CHANGE
                const stages = option.growthStages || [option.growthStage || { stageKey: "mature", stageLabel: "Mature", yieldRatio: 1 }]; // CHANGE
                const leaves = stages.filter(stage => !option.excludedStageKeys || !option.excludedStageKeys.has(PlanSchema.makeCropIdentityKey(option.plantId, option.varietyId, stage.stageKey))).map(stage => { // CHANGE // CHANGE
                    const value = Object.assign({}, option, { growthStage: stage, growthStageKey: stage.stageKey, growthStageLabel: stage.stageLabel, label: option.label + " - " + stage.stageLabel }); // CHANGE
                    const identity = PlanSchema.makeCropIdentityKey(value.plantId, value.varietyId, value.growthStageKey); // CHANGE
                    const included = (plan.crops || []).some(crop => PlanSchema.getCropIdentityKey(crop) === identity); // CHANGE
                    const leaf = makeAddCropLeaf(value, included, included ? "Already in plan" : meta); // CHANGE
                    if (stages.length > 1) leaf.label = stage.stageLabel; // CHANGE
                    return leaf; // CHANGE
                }); // CHANGE
                if (!leaves.length) return; // CHANGE
                const branch = leaves.length === 1 ? leaves[0] : { id: `addcrop:stages:${plantId}:${option.varietyId || "base"}`, label: option.varietyName || "Base plant", countKind: "stages", children: leaves }; // CHANGE
                if (option.varietyId == null) { // CHANGE
                    group.baseLeaf = branch; group.baseLeafId = leaves.find(leaf => !leaf.disabled && leaf.value.growthStageKey === "mature")?.id || ""; // CHANGE
                } else { // CHANGE
                    if (isUserCropPickerVariety(option)) group.userLeaves.push(branch); else group.defaultLeaves.push(branch); // CHANGE
                    group.defaultLeaves.sort((a, b) => compareDefaultVarietyRows((a.value || a.children?.[0]?.value)?.varietyRow, (b.value || b.children?.[0]?.value)?.varietyRow)); // CHANGE
                    group.userLeaves.sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" })); // CHANGE
                } // CHANGE
            } // CHANGE

            function getPlantLifecycle(row) {
                const enabled = [
                    ["annual", Number(row && row.annual) === 1],
                    ["biennial", Number(row && row.biennial) === 1],
                    ["perennial", Number(row && row.perennial) === 1]
                ].filter(item => item[1]);
                return enabled.length === 1 ? enabled[0][0] : "uncategorized";
            }

            function parseVarietyOverrideYield(varietyRow) {
                const overrides = varietyRow ? Env.safeJsonStringParse(varietyRow.overrides_json, null) : null;
                const value = Number(overrides && (overrides.yield_per_plant_kg ?? overrides.overrides?.yield_per_plant_kg));
                return Number.isFinite(value) && value > 0 ? value : NaN;
            }

            async function resolveGardenCropOption(candidate, plantRowsById) {
                const plantId = String(candidate && candidate.plantId || "");
                const row = plantRowsById.get(plantId);
                if (!row) return null;
                let varietyId = candidate && candidate.varietyId ? String(candidate.varietyId) : "";
                let varietyName = String(candidate && candidate.varietyName || "").trim();
                let varietyRow = null;

                if (varietyId || varietyName) {
                    const varietyRows = await getVarietyRows(plantId);
                    if (varietyId) {
                        varietyRow = varietyRows.find(item => String(item.variety_id) === varietyId) || null;
                        if (!varietyName && varietyRow) varietyName = String(varietyRow.variety_name || "").trim();
                    } else {
                        const normalizedName = varietyName.toLocaleLowerCase();
                        const matches = varietyRows.filter(item => String(item.variety_name || "").trim().toLocaleLowerCase() === normalizedName);
                        if (matches.length !== 1) return null;
                        varietyRow = matches[0];
                        varietyId = String(varietyRow.variety_id);
                        varietyName = String(varietyRow.variety_name || varietyName).trim();
                    }
                }

                const plantName = String(row.plant_name || candidate.plantName || "").trim();
                return {
                    source: "garden",
                    plantId,
                    plantName,
                    varietyId: varietyId || null,
                    varietyName,
                    varietyRow,
                    growthStageKey: PlanSchema.normalizeGrowthStageKey(candidate.growthStageKey), // CHANGE
                    growthStage: (await getGrowthStages(plantId)).find(stage => stage.stageKey === PlanSchema.normalizeGrowthStageKey(candidate.growthStageKey)), // CHANGE
                    row,
                    lifecycle: getPlantLifecycle(row),
                    label: varietyName ? `${plantName} - ${varietyName}` : plantName
                };
            }

            async function loadAddCropOptions(force) {
                const loadingScope = window.TrellisLoading?.begin('year-plan-load'); // NEW: explicit work owns temporary background scheduling.
                try { // NEW
                    if (loadingScope) await loadingScope.ready; // NEW

                const loadVersion = ++addCropOptionsLoadVersion;
                addCropsButton.disabled = true; // CHANGE
                reloadPlants.disabled = true;
                addCropsButton.title = "Wait for the crop catalog to finish loading."; // CHANGE
                reloadPlants.title = "The crop catalog is being loaded."; // CHANGE
                addCropPickerNodes = []; // CHANGE
                plantMessage.textContent = "Loading crops...";
                try {
                    if (force) {
                        DbClient.invalidatePlantsBasicCache();
                        varietyCache.clear(); growthStageCache.clear(); growthStageCacheVersion += 1; // CHANGE
                    }
                    const plants = await DbClient.getPlantsBasicCached();
                    const plantRowsById = new Map(plants.map(row => [String(row.plant_id), row]));
                    const plannedKeys = new Set((plan.crops || []).map(crop => PlanSchema.getCropIdentityKey(crop)).filter(Boolean));
                    const gardenOptionsByPlant = new Map(); // CHANGE
                    const gardenKeys = new Set();
                    let skippedGardenCount = 0;

                    for (const candidate of DiagramPlanReader.readGardenCropCandidates(moduleCell)) {
                        const option = await resolveGardenCropOption(candidate, plantRowsById);
                        if (!option || !option.growthStage) { skippedGardenCount += 1; continue; }
                        const key = PlanSchema.makeCropIdentityKey(option.plantId, option.varietyId || "", option.growthStageKey); // CHANGE
                        if (!key || gardenKeys.has(key)) continue; // CHANGE
                        gardenKeys.add(key);
                        addOptionToPlantGroup(gardenOptionsByPlant, option, plannedKeys.has(key), plannedKeys.has(key) ? "Already in plan" : ""); // CHANGE
                    }

                    if (!SessionController.isActive(session) || loadVersion !== addCropOptionsLoadVersion) return;
                    const byLifecycle = { annual: new Map(), biennial: new Map(), perennial: new Map(), uncategorized: new Map() }; // CHANGE
                    for (const row of plants) {
                        const plantId = String(row.plant_id);
                        const plantName = String(row.plant_name || "").trim();
                        const lifecycle = getPlantLifecycle(row);
                        const targetGroup = byLifecycle[lifecycle] || byLifecycle.uncategorized; // CHANGE
                        const growthStages = await getGrowthStages(plantId); // CHANGE
                        if (!SessionController.isActive(session) || loadVersion !== addCropOptionsLoadVersion) return; // CHANGE
                        const baseOption = {
                            growthStages, excludedStageKeys: gardenKeys, // CHANGE
                            source: "database",
                            plantId,
                            plantName,
                            varietyId: null,
                            varietyName: "",
                            varietyRow: null,
                            row,
                            lifecycle,
                            label: plantName
                        };
                        const baseKey = PlanSchema.makeCropIdentityKey(plantId, "");
                        addOptionToPlantGroup(targetGroup, baseOption, plannedKeys.has(baseKey) || gardenKeys.has(baseKey), plannedKeys.has(baseKey) ? "Already in plan" : (gardenKeys.has(baseKey) ? "Shown in garden" : "")); // CHANGE
                        const varietyRows = await getVarietyRows(plantId); // CHANGE
                        for (const varietyRow of varietyRows.slice().sort((a, b) => String(a.variety_name || "").localeCompare(String(b.variety_name || "")))) {
                            const varietyId = String(varietyRow.variety_id);
                            const varietyName = String(varietyRow.variety_name || "").trim();
                            const varietyKey = PlanSchema.makeCropIdentityKey(plantId, varietyId);
                            addOptionToPlantGroup(targetGroup, {
                                source: "database",
                                growthStages, excludedStageKeys: gardenKeys, // CHANGE
                                plantId,
                                plantName,
                                varietyId,
                                varietyName,
                                varietyRow,
                                row,
                                lifecycle,
                                label: `${plantName} - ${varietyName}`
                            }, plannedKeys.has(varietyKey) || gardenKeys.has(varietyKey), plannedKeys.has(varietyKey) ? "Already in plan" : (gardenKeys.has(varietyKey) ? "Shown in garden" : "")); // CHANGE
                        }
                    }

                    const nodes = []; // CHANGE
                    appendAddCropCategory(nodes, "Crops in this garden", gardenOptionsByPlant); // CHANGE
                    appendAddCropCategory(nodes, "Annual crops", byLifecycle.annual); // CHANGE
                    appendAddCropCategory(nodes, "Biennial crops", byLifecycle.biennial); // CHANGE
                    appendAddCropCategory(nodes, "Perennial crops", byLifecycle.perennial); // CHANGE
                    appendAddCropCategory(nodes, "Uncategorized crops", byLifecycle.uncategorized); // CHANGE
                    addCropPickerNodes = nodes; // CHANGE
                    const changedCrops = []; // CHANGE
                    for (const crop of plan.crops || []) { // CHANGE
                        if (crop.referenceManifestId) continue; // NEW: refreshing choices cannot rewrite pinned consumers.
                        const stages = await getGrowthStages(crop.plantId, crop.referenceManifestId); // CHANGE
                        if (!SessionController.isActive(session) || loadVersion !== addCropOptionsLoadVersion) return; // CHANGE
                        const previousBaseYield = crop.baseKgPerPlant; // CHANGE
                        const currentBaseYield = Number(plantRowsById.get(String(crop.plantId))?.yield_per_plant_kg); // CHANGE
                        if (Number(previousBaseYield) > 0 && Number.isFinite(currentBaseYield) && currentBaseYield > 0) crop.baseKgPerPlant = currentBaseYield; // CHANGE: refresh configured defaults without repairing intentionally missing yield inputs.
                        if (applyGrowthStageDefaults(crop, stages) || previousBaseYield !== crop.baseKgPerPlant) changedCrops.push(crop); // CHANGE
                    } // CHANGE
                    if (changedCrops.length) { fillCropFilter(); renderSelectedEditor(); refreshDerived(null, { rebuildSelfSufficiency: true, rebuildCsa: true, rebuildDemand: true }); emitHarvestWindowsNeeded(changedCrops); } // CHANGE
                    const skippedMessage = skippedGardenCount ? `Skipped ${skippedGardenCount} unavailable garden crop${skippedGardenCount === 1 ? "" : "s"}.` : "";
                    plantMessage.textContent = pendingAddCropMessage || skippedMessage; // CHANGE: preserve auto-add confirmation after the picker refreshes.
                    pendingAddCropMessage = "";
                } catch (error) {
                    if (SessionController.isActive(session) && loadVersion === addCropOptionsLoadVersion) {
                        addCropPickerNodes = []; // CHANGE
                        plantMessage.textContent = String(error && error.message || error);
                    }
                } finally {
                    if (SessionController.isActive(session) && loadVersion === addCropOptionsLoadVersion) {
                        addCropsButton.disabled = !addCropPickerNodes.length; // CHANGE
                        reloadPlants.disabled = false;
                        addCropsButton.title = addCropsButton.disabled ? "No crop choices are available; reload the catalog to retry." : "Choose crops to add to or remove from this year plan."; // CHANGE
                        reloadPlants.title = "Reload the crop catalog from the local database."; // CHANGE
                    }
                }
                } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
            }

            function createCropFromAddOption(selectedOption) {
                if (!selectedOption) return null;
                if (PlanSchema.findDuplicateCrop(plan, selectedOption.plantId, selectedOption.varietyId || "", "", selectedOption.growthStageKey)) {
                    state.extraDiagnostics = [`Crop already exists for ${selectedOption.label}.`];
                    state.planCheckExpanded = true;
                    return null;
                }
                state.extraDiagnostics = [];
                const plantId = selectedOption.plantId;
                const item = selectedOption.row;
                const defaults = PlanRepository.getDefaultsForPlant(plantId);
                const baseYield = Number(item.yield_per_plant_kg);
                const overrideYield = parseVarietyOverrideYield(selectedOption.varietyRow);
                const cropYield = Number.isFinite(overrideYield) ? overrideYield : baseYield;
                const numericVarietyId = selectedOption.varietyId == null ? NaN : Number(selectedOption.varietyId);
                const crop = {
                    calculationLocation: window.TrellisProjectLocation?.read(ui,moduleCell), preferredHarvestWindowSource: "sowing_window_estimate", // NEW
                    referenceGardenKey: graph.__trellisOwnerWorkspace?.cellKey(moduleCell) || "", // NEW
                    referenceManifestId: DbClient.referenceContext?.manifestId || '', // NEW: existing plan consumers retain their reference versions.
                    id: Env.uid("crop"), plantId, plant: selectedOption.plantName, method: String(item.default_planting_method || "").trim() || "direct_sow.field",
                    methodCategoryId: String(item.default_planting_method_category || PlanSchema.inferMethodCategoryFromMethodId(item.default_planting_method) || "direct_sow").trim(),
                    varietyId: selectedOption.varietyId == null ? null : (Number.isFinite(numericVarietyId) ? numericVarietyId : selectedOption.varietyId), variety: selectedOption.varietyName, harvestStart: "", harvestEnd: "", harvestWindowSource: "sowing_window_estimate", useActualHarvest: false, syncharvest: true, // CHANGE: new crops default to synced demand while sowing-window dates are requested.
                    growthStageKey: selectedOption.growthStageKey || "mature", growthStageLabel: selectedOption.growthStageLabel || selectedOption.growthStage?.stageLabel || "Mature", growthStage: selectedOption.growthStage, // CHANGE
                    shelfLifeDays: 0, baseKgPerPlant: baseYield, kgPerPlant: cropYield * (Number(selectedOption.growthStage?.yieldRatio) || 1), // CHANGE
                    kgPerPlantMode: "auto", actualPlants: 0, germRate: 1,
                    packages: defaults && defaults.length ? PlanSchema.clonePlain(defaults) : [] // CHANGE: demand units are user-defined packages only.
                };
                if (window.TrellisSeedsCore && DbClient.referenceContext?.store) Object.assign(crop, window.TrellisSeedsCore.portable(crop, DbClient.referenceContext.store)); // NEW
                awaitingShelfDefault.add(crop);
                crop.__harvestWindowSourceMissing = false; // CHANGE: new rows already default to the sowing-window source.
                return crop;
            } // CHANGE

            function addSelectedCropOptions(options) {
                const added = [];
                for (const selectedOption of (options || [])) {
                    const crop = createCropFromAddOption(selectedOption);
                    if (!crop) continue;
                    plan.crops.push(crop);
                    added.push(crop);
                }
                if (!added.length) { refreshDerived(); return; }
                setSelectedCropEverywhere(added[0].id);
                emitHarvestWindowsNeeded(added);
                pendingAddCropMessage = `Added ${added.length} crop${added.length === 1 ? "" : "s"}.`;
                renderAll();
            } // CHANGE

            function addCropOptionIdentityKey(option) { // CHANGE
                return PlanSchema.makeCropIdentityKey(option && option.plantId, option && option.varietyId || "", option && option.growthStageKey); // CHANGE
            } // CHANGE

            function collectAddCropLeaves(nodes) { // CHANGE
                const leaves = []; // CHANGE
                const visit = node => { // CHANGE
                    if (!node) return; // CHANGE
                    if (node.selectable && node.value) leaves.push(node); // CHANGE
                    for (const child of (node.children || [])) visit(child); // CHANGE
                }; // CHANGE
                for (const node of (nodes || [])) visit(node); // CHANGE
                return leaves; // CHANGE
            } // CHANGE

            /** Classify catalog varieties consistently; deleted rows fall back to reserved profile names. */ // CHANGE
            function isUserCropPickerVariety(entry) { // CHANGE
                const varietyId = String((entry && entry.varietyId) ?? "").trim(); // CHANGE
                if (!varietyId) return false; // CHANGE
                const rows = varietyCache.get(String(entry.plantId || "")) || []; // CHANGE
                const row = entry.varietyRow || rows.find(item => String(item.variety_id) === varietyId); // CHANGE
                if (row) return !isTrellisDefaultVariety(row); // CHANGE
                const name = String(entry.varietyName || entry.variety || "").trim(); // CHANGE
                return !TRELLIS_DEFAULT_VARIETY_PROFILES.some(profile => profile.name === name); // CHANGE
            } // CHANGE

            /** Count distinct plants and user varieties across entries, independently of harvest stage. */ // CHANGE
            function countCropPickerEntries(entries) { // CHANGE
                const plants = new Set(); // CHANGE
                const varieties = new Set(); // CHANGE
                for (const entry of entries) { // CHANGE
                    const plantId = String(entry && entry.plantId || "").trim(); // CHANGE
                    if (!plantId) continue; // CHANGE
                    plants.add(plantId); // CHANGE
                    if (isUserCropPickerVariety(entry)) varieties.add(JSON.stringify([plantId, String(entry.varietyId).trim()])); // CHANGE
                } // CHANGE
                return { crops: plants.size, varieties: varieties.size }; // CHANGE
            } // CHANGE

            /** Format explicit count units for pane headings, tree metadata, and pending entry actions. */ // CHANGE
            function formatCropPickerCount(count, unit) { // CHANGE
                const plural = unit.endsWith("y") ? `${unit.slice(0, -1)}ies` : `${unit}s`; // CHANGE
                return `${count} ${count === 1 ? unit : plural}`; // CHANGE
            } // CHANGE

            /** Keep summary and pane headings on the same crop/variety presentation. */ // CHANGE
            function formatCropPickerTotals(counts) { // CHANGE
                return `${formatCropPickerCount(counts.crops, "crop")} · ${formatCropPickerCount(counts.varieties, "user variety")}`; // CHANGE
            } // CHANGE

            /** Tree counts describe unfiltered available descendants; action rows contribute nothing. */ // CHANGE
            function cropPickerTreeCountText(node) { // CHANGE
                if (!node.countKind) return ""; // CHANGE
                const leaves = collectAddCropLeaves([node]); // CHANGE
                if (node.countKind === "stages") return formatCropPickerCount(leaves.length, "stage"); // CHANGE
                if (node.countKind === "trellis-defaults") return formatCropPickerCount(leaves.length, "entry"); // CHANGE
                const counts = countCropPickerEntries(leaves.map(leaf => leaf.value)); // CHANGE
                return node.countKind === "category" ? formatCropPickerTotals(counts) : formatCropPickerCount(counts.varieties, "user variety"); // CHANGE
            } // CHANGE

            function applyAddCropTransferChanges(addedOptions, removedCrops, previousSelectedId) { // CHANGE
                const removedIndexes = (removedCrops || []).map(crop => (plan.crops || []).indexOf(crop)).filter(index => index >= 0); // CHANGE
                for (const crop of (removedCrops || [])) removePlanCropAndLinkedRows(crop); // CHANGE
                const added = []; // CHANGE
                for (const selectedOption of (addedOptions || [])) { // CHANGE
                    const crop = createCropFromAddOption(selectedOption); // CHANGE
                    if (!crop) continue; // CHANGE
                    plan.crops.push(crop); // CHANGE
                    added.push(crop); // CHANGE
                    const history = getCropChangeHistory(moduleCell, currentYear); // CHANGE
                    history.removedIdentityKeys.delete(PlanSchema.getCropIdentityKey(crop)); // CHANGE: re-adding replaces the previous removal.
                    history.addedCropIds.add(String(crop.id)); // CHANGE: row IDs retain Added across variety/growth-stage edits.
                } // CHANGE
                if (added.length) setSelectedCropEverywhere(added[0].id); // CHANGE
                else if (previousSelectedId && setSelectedCropEverywhere(previousSelectedId)) { // CHANGE
                    // Keep the current selection when it survived the transfer. // CHANGE
                } else { // CHANGE
                    const fallbackIndex = removedIndexes.length ? Math.min(...removedIndexes) : -1; // CHANGE
                    const nextCropId = YearPlanDashboard.resolveSelectedCropId(plan.crops, "", fallbackIndex); // CHANGE
                    if (nextCropId) setSelectedCropEverywhere(nextCropId); // CHANGE
                    else { state.selectedCropId = ""; plan.cropFilterId = ""; cropFilterSel.value = ""; } // CHANGE
                } // CHANGE
                if (added.length) emitHarvestWindowsNeeded(added); // CHANGE
                if (added.length || (removedCrops || []).length) pendingAddCropMessage = [`Added ${added.length}`, `removed ${(removedCrops || []).length}`].join(", ") + "."; // CHANGE
                saveCollapsePreferences(); // CHANGE
                renderAll(); // CHANGE
                refreshDerived(null, { rebuildSelfSufficiency: true, rebuildCsa: true, rebuildDemand: true }); // CHANGE
                loadAddCropOptions(false); // CHANGE
            } // CHANGE

            function openAddCropPicker() {
                const quickstartCapture = graph.__trellisQuickstart?.capture(); // NEW
                const key = "add-crop"; // CHANGE
                const history = getCropChangeHistory(moduleCell, currentYear); // CHANGE: applied actions survive picker/planner reopens without changing the plan.
                const roots = Array.isArray(addCropPickerNodes) ? addCropPickerNodes : []; // CHANGE
                const leaves = collectAddCropLeaves(roots); // CHANGE
                const leafOrder = leaves.map(node => String(node.id)); // CHANGE
                const leafById = new Map(leaves.map(node => [String(node.id), node])); // CHANGE
                const expanded = pickerExpandedSet(key); // CHANGE
                const originalCrops = (plan.crops || []).slice(); // CHANGE
                const originalByCropId = new Map(originalCrops.map(crop => [String(crop && crop.id || ""), crop])); // CHANGE
                const addedLeafIds = new Set(); // CHANGE
                const removedCropIds = new Set(); // CHANGE
                const previousSelectedId = String(state.selectedCropId || ""); // CHANGE
                let query = ""; // CHANGE
                let discardWarned = false; // CHANGE
                let closed = false; // CHANGE

                const layer = document.createElement("div"); // CHANGE
                layer.className = "yp-picker-layer"; // CHANGE
                layer.dataset.yearPlanPicker = key; // CHANGE
                const dialog = document.createElement("div"); // CHANGE
                dialog.className = "yp-picker-dialog yp-package-transfer-dialog"; // CHANGE
                dialog.dataset.yearPlanCropTransfer = "true"; // CHANGE: scope count layout changes to this dialog.
                dialog.setAttribute("role", "dialog"); // CHANGE
                dialog.setAttribute("aria-modal", "true"); // CHANGE
                const head = document.createElement("div"); // CHANGE
                head.className = "yp-picker-head"; // CHANGE
                head.dataset.trellisSurface = "header"; // NEW: shared picker heading.
                const title = document.createElement("div"); // CHANGE
                title.className = "yp-picker-title"; // CHANGE
                dialog.dataset.quickstartSurface = 'crop-picker'; dialog.dataset.quickstartGarden = String(moduleCell.id); dialog.dataset.quickstartYear = String(currentYear); // NEW
                dialog.dataset.quickstartParentSession = card.dataset.quickstartSession; // NEW: semantic guide targets retain native behavior.
                title.textContent = "Add/Remove crops"; // CHANGE
                const close = mkBtn("Close", "close"); // CHANGE: picker dismissal uses the shared red outline.
                head.appendChild(title); head.appendChild(close); // CHANGE
                const bodyEl = document.createElement("div"); // CHANGE
                bodyEl.className = "yp-picker-body"; // CHANGE
                const search = mkInput("search", "", 0); // CHANGE
                search.className = "yp-picker-search"; // CHANGE
                window.TrellisQuickstartCatalog?.bindControls({ 'plan-crop-search': search }); // NEW: semantic guide targets retain native behavior.
                search.placeholder = "Search"; // CHANGE
                const summary = document.createElement("div"); // CHANGE
                summary.className = "yp-package-transfer-summary"; // CHANGE
                const panes = document.createElement("div"); // CHANGE
                panes.className = "yp-package-transfer-panes"; // CHANGE
                const availablePane = document.createElement("section"); // CHANGE
                availablePane.className = "yp-package-transfer-pane"; // CHANGE
                availablePane.dataset.trellisSurface = "inset"; // NEW: shared surface hierarchy.
                const includedPane = document.createElement("section"); // CHANGE
                includedPane.className = "yp-package-transfer-pane"; // CHANGE
                includedPane.dataset.trellisSurface = "inset"; // NEW: shared surface hierarchy.
                panes.appendChild(availablePane); panes.appendChild(includedPane); // CHANGE
                bodyEl.appendChild(search); bodyEl.appendChild(summary); bodyEl.appendChild(panes); // CHANGE
                const foot = document.createElement("div"); // CHANGE
                foot.className = "yp-picker-foot"; // CHANGE
                const status = document.createElement("div"); // CHANGE
                status.className = "yp-picker-status"; // CHANGE
                const warning = document.createElement("div"); // CHANGE
                warning.className = "yp-picker-warning"; // CHANGE
                const actions = document.createElement("div"); // CHANGE
                actions.className = "yp-row"; // CHANGE
                const cancel = mkBtn("Cancel", "close"); // CHANGE: picker cancellation uses the dismissal variant.
                const apply = mkBtn("Apply changes", "add"); // CHANGE
                apply.setAttribute('data-trellis-quickstart', 'plan-crop-apply'); // NEW
                actions.appendChild(cancel); actions.appendChild(apply); // CHANGE
                foot.appendChild(status); foot.appendChild(warning); foot.appendChild(actions); // CHANGE
                dialog.appendChild(head); dialog.appendChild(bodyEl); dialog.appendChild(foot); // CHANGE
                layer.appendChild(dialog); // CHANGE
                card.appendChild(layer); // CHANGE

                function optionKeyForLeafId(id) { // CHANGE
                    const leaf = leafById.get(String(id)); // CHANGE
                    return addCropOptionIdentityKey(leaf && leaf.value); // CHANGE
                } // CHANGE

                function cropIdentityKey(crop) { // CHANGE
                    return PlanSchema.getCropIdentityKey(crop); // CHANGE
                } // CHANGE

                function activeIdentityKeys() { // CHANGE
                    const keys = new Set(); // CHANGE
                    for (const crop of originalCrops) if (!removedCropIds.has(String(crop && crop.id || ""))) keys.add(cropIdentityKey(crop)); // CHANGE
                    for (const id of addedLeafIds) keys.add(optionKeyForLeafId(id)); // CHANGE
                    return keys; // CHANGE
                } // CHANGE

                function removedIdentityKeys() { // CHANGE
                    const keys = new Set(); // CHANGE
                    for (const id of removedCropIds) keys.add(cropIdentityKey(originalByCropId.get(id))); // CHANGE
                    return keys; // CHANGE
                } // CHANGE

                function leafIsAvailable(node) { // CHANGE
                    if (!node || !node.selectable || node.disabled || !node.value) return false; // CHANGE
                    const keyValue = addCropOptionIdentityKey(node.value); // CHANGE
                    return !!keyValue && !activeIdentityKeys().has(keyValue) && !removedIdentityKeys().has(keyValue); // CHANGE
                } // CHANGE

                function cloneAvailableNode(node) { // CHANGE
                    if (!node) return null; // CHANGE
                    if (node.action) return { ...node, children: [] }; // CHANGE
                    if (node.selectable) { // CHANGE
                        if (!leafIsAvailable(node)) return null; // CHANGE
                        const meta = history.removedIdentityKeys.has(addCropOptionIdentityKey(node.value)) ? "Removed" : node.meta; // CHANGE
                        return { ...node, meta, children: [] }; // CHANGE: decorate copies so status search cannot contaminate cached catalog nodes.
                    } // CHANGE
                    const children = (node.children || []).map(cloneAvailableNode).filter(Boolean); // CHANGE
                    const copy = { ...node, children }; // CHANGE
                    copy.countText = cropPickerTreeCountText(copy); // CHANGE: compute before search removes descendants.
                    if (copy.selects === "base" && (!copy.baseLeafId || !leafIsAvailable(leafById.get(String(copy.baseLeafId))))) { // CHANGE
                        copy.selects = null; // CHANGE
                        copy.baseLeafId = ""; // CHANGE
                    } // CHANGE
                    return children.length || copy.baseLeafId ? copy : null; // CHANGE
                } // CHANGE

                function filteredAvailableNode(node) { // CHANGE
                    if (!query) return node; // CHANGE
                    const needle = query.toLocaleLowerCase(); // CHANGE
                    if (pickerNodeText(node).indexOf(needle) < 0) return null; // CHANGE
                    if (String(node && node.label || "").toLocaleLowerCase().indexOf(needle) >= 0) return node; // CHANGE
                    const copy = { ...node }; // CHANGE
                    copy.children = (node.children || []).map(filteredAvailableNode).filter(Boolean); // CHANGE
                    if (copy.selects === "base" && !pickerFlattenLeaves(copy.children).some(leaf => String(leaf.id) === String(copy.baseLeafId))) { // CHANGE
                        copy.selects = null; copy.baseLeafId = ""; // CHANGE: a matching variety/stage must not expose an Add shortcut for a filtered-out base option.
                    } // CHANGE
                    return copy; // CHANGE
                } // CHANGE

                function availableRoots() { // CHANGE
                    return roots.map(cloneAvailableNode).filter(Boolean); // CHANGE: totals use the full staged pane.
                } // CHANGE

                function hasPendingChanges() { // CHANGE
                    return addedLeafIds.size + removedCropIds.size > 0; // CHANGE
                } // CHANGE

                function entryMatchesText(label, meta) { // CHANGE
                    if (!query) return true; // CHANGE
                    return `${label || ""} ${meta || ""}`.toLocaleLowerCase().indexOf(query.toLocaleLowerCase()) >= 0; // CHANGE
                } // CHANGE

                function scrollTransferListsToTop() { // CHANGE
                    for (const pane of [availablePane, includedPane]) { // CHANGE
                        const list = pane.querySelector(".yp-package-transfer-list"); // CHANGE
                        if (list) list.scrollTop = 0; // CHANGE
                    } // CHANGE
                } // CHANGE

                function renderAndScrollTransferListsToTop() { // CHANGE
                    render(); // CHANGE
                    scrollTransferListsToTop(); // CHANGE
                } // CHANGE

                function stageAddLeaf(leaf) { // CHANGE
                    if (!leaf || !leafIsAvailable(leaf)) return; // CHANGE
                    addedLeafIds.add(String(leaf.id)); // CHANGE
                    discardWarned = false; // CHANGE
                    renderAndScrollTransferListsToTop(); // CHANGE
                } // CHANGE

                function stageRemoveCrop(crop) { // CHANGE
                    const cropId = String(crop && crop.id || ""); // CHANGE
                    if (!cropId) return; // CHANGE
                    removedCropIds.add(cropId); // CHANGE
                    discardWarned = false; // CHANGE
                    renderAndScrollTransferListsToTop(); // CHANGE
                } // CHANGE

                function renderPaneShell(host, label, countText, actionLabel, action, actionDisabled) { // CHANGE
                    host.innerHTML = ""; // CHANGE
                    const headEl = document.createElement("div"); // CHANGE
                    headEl.className = "yp-package-transfer-pane-head"; // CHANGE
                    headEl.dataset.trellisSurface = "header"; // NEW: shared picker heading.
                    const titleEl = document.createElement("div"); // CHANGE
                    titleEl.textContent = `${label} ${countText}`; // CHANGE
                    const all = mkBtn(actionLabel, label === "Available" ? "add" : "danger"); // CHANGE
                    all.disabled = !!actionDisabled; // CHANGE
                    all.title = all.disabled ? "No visible crops to change." : label === "Available" ? "Stage all visible crops for addition; Apply changes to update the plan." : "Stage all visible crops for removal; Apply changes to update the plan."; // CHANGE
                    all.addEventListener("click", action); // CHANGE
                    headEl.appendChild(titleEl); headEl.appendChild(all); // CHANGE
                    const list = document.createElement("div"); // CHANGE
                    list.className = "yp-package-transfer-list"; // CHANGE
                    host.appendChild(headEl); host.appendChild(list); // CHANGE
                    return list; // CHANGE
                } // CHANGE

                function renderPendingRemovalRow(list, crop) { // CHANGE
                    const row = document.createElement("div"); // CHANGE
                    row.className = "yp-package-transfer-row"; // CHANGE
                    row.dataset.pending = "true"; // CHANGE
                    const labelEl = document.createElement("div"); // CHANGE
                    labelEl.className = "yp-package-transfer-label"; // CHANGE
                    labelEl.textContent = cropLabel(crop); // CHANGE
                    const controls = document.createElement("div"); // CHANGE
                    controls.className = "yp-row"; // CHANGE
                    const meta = document.createElement("span"); // CHANGE
                    meta.className = "yp-package-transfer-meta"; // CHANGE
                    meta.textContent = "Will remove"; // CHANGE
                    const undo = mkBtn("Add", "add", "Undo the pending removal of this crop."); // CHANGE
                    undo.addEventListener("click", () => { removedCropIds.delete(String(crop && crop.id || "")); discardWarned = false; renderAndScrollTransferListsToTop(); }); // CHANGE
                    controls.appendChild(meta); controls.appendChild(undo); // CHANGE
                    row.appendChild(labelEl); row.appendChild(controls); // CHANGE
                    list.appendChild(row); // CHANGE
                } // CHANGE

                function renderAvailableNode(node, depth, list) { // CHANGE
                    const hasChildren = !!((node.children || []).length); // CHANGE
                    const isExpanded = !!query || expanded.has(String(node && node.id || "")); // CHANGE
                    const baseLeaf = node.selects === "base" && node.baseLeafId ? leafById.get(String(node.baseLeafId)) : null; // CHANGE
                    const actionLeaf = node.selectable ? node : baseLeaf; // CHANGE
                    const row = document.createElement("div"); // CHANGE
                    row.className = "yp-picker-row"; // CHANGE
                    row.dataset.pickerNodeId = String(node.id || ""); // CHANGE
                    row.dataset.disabled = node.disabled ? "true" : "false"; // CHANGE
                    row.style.paddingLeft = `${5 + Math.max(0, depth) * 18}px`; // CHANGE
                    const toggle = hasChildren ? document.createElement("button") : document.createElement("span");
                    if (toggle.tagName === 'BUTTON') toggle.dataset.trellisButtonException = 'disclosure'; // CHANGE: preserve the documented disclosure control geometry. // CHANGE
                    toggle.className = hasChildren ? "yp-picker-toggle" : "yp-picker-spacer"; // CHANGE
                    if (hasChildren) { // CHANGE
                        toggle.type = "button"; // CHANGE
                        toggle.textContent = isExpanded ? "-" : "+"; // CHANGE
                        toggle.setAttribute("aria-label", isExpanded ? "Collapse" : "Expand"); // CHANGE
                        toggle.title = (isExpanded ? "Collapse " : "Expand ") + node.label; // CHANGE
                        toggle.addEventListener("click", event => { event.stopPropagation(); if (isExpanded) expanded.delete(String(node.id || "")); else expanded.add(String(node.id || "")); savePickerExpandedSet(key, expanded); render(); }); // CHANGE
                    } // CHANGE
                    const spacer = document.createElement("span"); // CHANGE
                    spacer.className = "yp-picker-spacer"; // CHANGE
                    const label = document.createElement("div"); // CHANGE
                    label.className = "yp-picker-label"; // CHANGE
                    label.textContent = node.label || ""; // CHANGE
                    const controls = document.createElement("div"); // CHANGE
                    controls.className = "yp-row"; // CHANGE
                    if (node.countText) { // CHANGE
                        const meta = document.createElement("div"); // CHANGE
                        meta.className = "yp-picker-meta"; // CHANGE
                        meta.textContent = node.countText; // CHANGE
                        controls.appendChild(meta); // CHANGE
                    } // CHANGE
                    if (node.action) { // CHANGE
                        const action = mkBtn("Open", "neutral", "Open the variety editor to create a variety for this plant."); // CHANGE
                        action.addEventListener("click", event => { event.stopPropagation(); closePicker(true); requestVarietyEditor(node.plantId, null, ""); }); // CHANGE
                        controls.appendChild(action); // CHANGE
                    } else if (actionLeaf && leafIsAvailable(actionLeaf)) { // CHANGE
                        if (history.removedIdentityKeys.has(addCropOptionIdentityKey(actionLeaf.value))) { // CHANGE
                            const meta = document.createElement("span"); // CHANGE
                            meta.className = "yp-package-transfer-meta"; // CHANGE
                            meta.textContent = "Removed"; // CHANGE
                            controls.appendChild(meta); // CHANGE
                        } // CHANGE
                        const add = mkBtn("Add", "add", "Stage this crop for addition; Apply changes to update the plan."); // CHANGE
                        add.setAttribute("data-trellis-quickstart", "plan-crop-add"); // NEW
                        add.addEventListener("click", event => { event.stopPropagation(); stageAddLeaf(actionLeaf); }); // CHANGE
                        controls.appendChild(add); // CHANGE
                    } // CHANGE
                    row.appendChild(toggle); row.appendChild(spacer); row.appendChild(label); row.appendChild(controls); // CHANGE
                    row.addEventListener("click", event => { // CHANGE
                        if (event.target === toggle || event.target.tagName === "BUTTON") return; // CHANGE
                        if (node.action) { closePicker(true); requestVarietyEditor(node.plantId, null, ""); return; } // CHANGE
                        if (actionLeaf && leafIsAvailable(actionLeaf)) stageAddLeaf(actionLeaf); // CHANGE
                        else if (hasChildren) { if (isExpanded) expanded.delete(String(node.id || "")); else expanded.add(String(node.id || "")); savePickerExpandedSet(key, expanded); render(); } // CHANGE
                    }); // CHANGE
                    list.appendChild(row); // CHANGE
                    if (hasChildren && isExpanded) for (const child of (node.children || [])) renderAvailableNode(child, depth + 1, list); // CHANGE
                } // CHANGE

                function renderAvailablePane(allNodes, allRemoved, countText) { // CHANGE
                    const nodes = allNodes.map(filteredAvailableNode).filter(Boolean); // CHANGE
                    const removed = allRemoved.filter(crop => entryMatchesText(cropLabel(crop), "Will remove")); // CHANGE
                    const visibleLeaves = pickerFlattenLeaves(nodes); // CHANGE
                    const list = renderPaneShell(availablePane, "Available", countText, "Add all visible", () => { // CHANGE
                        for (const crop of removed) removedCropIds.delete(String(crop && crop.id || "")); // CHANGE
                        for (const leaf of visibleLeaves) addedLeafIds.add(String(leaf.id)); // CHANGE
                        discardWarned = false; renderAndScrollTransferListsToTop(); // CHANGE
                    }, !visibleLeaves.length && !removed.length); // CHANGE: action-only branches are not selectable entries.
                    for (const crop of removed) renderPendingRemovalRow(list, crop); // CHANGE
                    if (!nodes.length && !removed.length) { // CHANGE
                        const empty = document.createElement("div"); // CHANGE
                        empty.className = "yp-package-transfer-empty"; // CHANGE
                        empty.textContent = query ? "No available matches." : "No available crops."; // CHANGE
                        list.appendChild(empty); // CHANGE
                    } else { // CHANGE
                        for (const node of nodes) renderAvailableNode(node, 0, list); // CHANGE
                    } // CHANGE
                } // CHANGE

                function includedEntries() { // CHANGE
                    const entries = []; // CHANGE
                    for (const crop of originalCrops) { // CHANGE
                        const cropId = String(crop && crop.id || ""); // CHANGE
                        if (!removedCropIds.has(cropId)) entries.push({ id: cropId, label: cropLabel(crop), meta: history.addedCropIds.has(cropId) ? "Added" : "", crop, pendingAdd: false }); // CHANGE
                    } // CHANGE
                    for (const leafId of addedLeafIds) { // CHANGE
                        const leaf = leafById.get(String(leafId)); // CHANGE
                        if (leaf && leaf.value) entries.push({ id: String(leafId), label: leaf.value.label || leaf.label || "Crop", meta: "Will add", leaf, pendingAdd: true }); // CHANGE
                    } // CHANGE
                    return entries; // CHANGE: search is applied only when rendering rows.
                } // CHANGE

                function renderIncludedPane(allEntries, countText) { // CHANGE
                    const entries = allEntries.filter(entry => entryMatchesText(entry.label, entry.meta)); // CHANGE
                    const list = renderPaneShell(includedPane, "Included", countText, "Remove all visible", () => { // CHANGE
                        for (const entry of entries) { // CHANGE
                            if (entry.pendingAdd) addedLeafIds.delete(entry.id); // CHANGE
                            else removedCropIds.add(entry.id); // CHANGE
                        } // CHANGE
                        discardWarned = false; renderAndScrollTransferListsToTop(); // CHANGE
                    }, !entries.length); // CHANGE
                    if (!entries.length) { // CHANGE
                        const empty = document.createElement("div"); // CHANGE
                        empty.className = "yp-package-transfer-empty"; // CHANGE
                        empty.textContent = query ? "No included matches." : "No included crops."; // CHANGE
                        list.appendChild(empty); // CHANGE
                        return; // CHANGE
                    } // CHANGE
                    for (const entry of entries) { // CHANGE
                        const row = document.createElement("div"); // CHANGE
                        row.className = "yp-package-transfer-row"; // CHANGE
                        row.dataset.pending = entry.pendingAdd ? "true" : "false"; // CHANGE
                        const labelEl = document.createElement("div"); // CHANGE
                        labelEl.className = "yp-package-transfer-label"; // CHANGE
                        labelEl.textContent = entry.label; // CHANGE
                        const controls = document.createElement("div"); // CHANGE
                        controls.className = "yp-row"; // CHANGE
                        if (entry.meta) { // CHANGE: pending text takes precedence; applied rows reuse the existing small-label presentation.
                            const meta = document.createElement("span"); // CHANGE
                            meta.className = "yp-package-transfer-meta"; // CHANGE
                            meta.textContent = entry.meta; // CHANGE
                            controls.appendChild(meta); // CHANGE
                        } // CHANGE
                        const remove = mkBtn("Remove", "danger", "Stage this crop for removal; Apply changes to update the plan."); // CHANGE
                        remove.addEventListener("click", () => { if (entry.pendingAdd) { addedLeafIds.delete(entry.id); discardWarned = false; renderAndScrollTransferListsToTop(); } else stageRemoveCrop(entry.crop); }); // CHANGE
                        controls.appendChild(remove); // CHANGE
                        row.appendChild(labelEl); row.appendChild(controls); // CHANGE
                        list.appendChild(row); // CHANGE
                    } // CHANGE
                } // CHANGE

                function render() { // CHANGE
                    const nodes = availableRoots(); // CHANGE
                    const removed = Array.from(removedCropIds).map(id => originalByCropId.get(id)).filter(Boolean); // CHANGE
                    const entries = includedEntries(); // CHANGE
                    const availableText = formatCropPickerTotals(countCropPickerEntries(collectAddCropLeaves(nodes).map(leaf => leaf.value).concat(removed))); // CHANGE
                    const includedText = formatCropPickerTotals(countCropPickerEntries(entries.map(entry => entry.crop || entry.leaf.value))); // CHANGE
                    summary.innerHTML = ""; // CHANGE
                    for (const text of [`Included ${includedText}`, `Available ${availableText}`, `Pending add ${formatCropPickerCount(addedLeafIds.size, "entry")}`, `Pending remove ${formatCropPickerCount(removedCropIds.size, "entry")}`]) { // CHANGE
                        const item = document.createElement("span"); // CHANGE
                        item.textContent = text; // CHANGE
                        summary.appendChild(item); // CHANGE
                    } // CHANGE
                    renderAvailablePane(nodes, removed, availableText); // CHANGE
                    renderIncludedPane(entries, includedText); // CHANGE
                    status.textContent = hasPendingChanges() ? `Add ${formatCropPickerCount(addedLeafIds.size, "entry")}, remove ${formatCropPickerCount(removedCropIds.size, "entry")}` : "No pending changes"; // CHANGE
                    warning.textContent = ""; // CHANGE
                const selected = apply.disabled && hasPendingChanges() ? graph.__trellisQuickstart?.captureTask?.('inspect:selection', dialog) : null;
                    apply.disabled = !hasPendingChanges(); // CHANGE
                    apply.title = apply.disabled ? "Stage a crop addition or removal before applying." : "Apply the staged crop additions and removals to the plan."; // CHANGE
                if (selected) graph.__trellisQuickstart.completeTask(selected);
                } // CHANGE

                function closePicker(force) { // CHANGE
                    if (closed) return; // CHANGE
                    if (!force && hasPendingChanges() && !discardWarned) { // CHANGE
                        discardWarned = true; // CHANGE
                        warning.textContent = "Pending changes will be lost. Close again to discard."; // CHANGE
                        return; // CHANGE
                    } // CHANGE
                    closed = true; // CHANGE
                    window.removeEventListener("keydown", onKeyDown, true); // CHANGE
                    if (layer.parentNode) layer.parentNode.removeChild(layer); // CHANGE
                } // CHANGE

                function onKeyDown(event) { // CHANGE
                    if (event.key === "Escape") { // CHANGE
                        event.preventDefault(); // CHANGE
                        event.stopPropagation(); // CHANGE
                        closePicker(false); // CHANGE
                    } // CHANGE
                } // CHANGE

                search.addEventListener("input", () => { query = search.value.trim(); render(); }); // CHANGE
                apply.addEventListener("click", () => { // CHANGE
                    if (!hasPendingChanges()) return; // CHANGE
                    const removedCrops = Array.from(removedCropIds).map(id => originalByCropId.get(id)).filter(Boolean); // CHANGE
                    if (removedCrops.length && !confirmCropRemoval(removedCrops)) { // CHANGE
                        warning.textContent = "Changes not applied."; // CHANGE
                        return; // CHANGE
                    } // CHANGE
                    const addedOptions = leafOrder.filter(id => addedLeafIds.has(id)).map(id => leafById.get(id)).filter(Boolean).map(node => node.value); // CHANGE
                    closePicker(true); // CHANGE
                    applyAddCropTransferChanges(addedOptions, removedCrops, previousSelectedId); // CHANGE
                    if (plan.crops.length) graph.__trellisQuickstart?.recordPlanAction?.('crops-applied', quickstartCapture); // NEW: notify only after an applied, nonempty selection.
                }); // CHANGE
                cancel.addEventListener("click", () => closePicker(false)); // CHANGE
                close.addEventListener("click", () => closePicker(false)); // CHANGE
                layer.addEventListener("click", event => { if (event.target === layer) closePicker(false); }); // CHANGE
                window.addEventListener("keydown", onKeyDown, true); // CHANGE
                render(); // CHANGE
                setTimeout(() => search.focus(), 0); // CHANGE
            } // CHANGE

            addCropsButton.addEventListener("click", openAddCropPicker); // CHANGE
            reloadPlants.addEventListener("click", () => loadAddCropOptions(true));

            let changingYear = false; // NEW: one pending draft owns the year transition.
            yearInput.addEventListener("change", async () => { // CHANGE
                if (changingYear || resetting || saving) { yearInput.value = String(currentYear); return; } // NEW
                const nextYear = Number(yearInput.value);
                if (!Number.isInteger(nextYear) || nextYear < 1900 || nextYear > 3000) { yearInput.value = String(currentYear); return; }
                if (nextYear === currentYear) return;
                if (!plannerContextIsCurrent()) { yearInput.value = String(currentYear); syncPlannerAccess(); return; } // CHANGE: a frozen draft cannot read a replacement workspace.
                if (!plannerCanEdit() && YearPlanDashboard.isDirty(state, plan)) { yearInput.value = String(currentYear); state.closePromptOpen = true; renderFooter(); return; } // CHANGE
                changingYear = true; yearInput.disabled = true; const previousYear = currentYear; // NEW
                try { // NEW: failures retain both the current year and its editable draft.
                if (YearPlanDashboard.isDirty(state, plan) && plannerHold && window.Trellis?.sharing?.getInfo?.()?.managed && await withPlannerHold(() => true) !== true) { yearInput.value = String(currentYear); return; } // CHANGE
                if (session.holdLost || !SessionController.isActive(session)) return; // NEW
                const saved = saveDraftIfDirty(); if (saved?.then) await saved; // CHANGE: never replace the old draft before persistence succeeds.
                if (!SessionController.isActive(session) || !plannerContextIsCurrent() || currentYear !== previousYear) return; // NEW
                if (YearPlanDashboard.isDirty(state, plan)) { state.extraDiagnostics = ['Earlier changes saved. Save the newer edits before changing year.']; refreshDerived(null, { notifyEdit: false }); renderFooter(); return; } // NEW
                const nextWorkingYear = loadWorkingYear(nextYear); // CHANGE
                replacePlan(nextWorkingYear.plan, nextYear, nextWorkingYear.loadedCommitted, nextWorkingYear.loadedDraft, nextWorkingYear.draftUpdatedAt); // CHANGE
                renderAll();
                YearPlanDashboard.markBaseline(state, plan, null);
                refreshDerived();
                plannerHold?.checkpoint?.(); // CHANGE: year transitions start a separate recovery baseline and descriptor.
                } catch (error) { if (SessionController.isActive(session)) { state.extraDiagnostics = [error.message]; renderFooter(); footerStatus.textContent = headerStatus.textContent = 'Draft save failed: ' + error.message; } } // NEW
                finally { changingYear = false; yearInput.value = String(currentYear); yearInput.disabled = false; } // NEW
            });
            applyTemplate.addEventListener("click", () => {
                const name = String(templateSel.value || "");
                const template = name && PlanRepository.loadTemplateByName(name);
                if (!template || saving || changingYear || resetting) return;
                if (YearPlanDashboard.isDirty(state, plan) &&
                    !confirm(`Replace unsaved changes for ${currentYear} with template "${name}"? This cannot be undone.`)) return;
                replacePlan(PlanRepository.rekeyTemplateToPlan(template, currentYear, moduleCell), currentYear, loadedExistingForCurrentYear, loadedDraftForCurrentYear, state.lastDraftSavedAt && state.lastDraftSavedAt.toISOString ? state.lastDraftSavedAt.toISOString() : ""); // CHANGE
                cropChangeHistoryByGarden.get(moduleCell)?.delete(currentYear); // CHANGE: replacement invalidates only this garden/year's action history.
                renderAll();
            });
            templateSel.addEventListener("change", () => {
                templateNameInput.value = String(templateSel.value || "");
                saveTemplate.disabled = !templateNameInput.value.trim();
                refreshTemplateButtonTooltips(); // CHANGE
            });
            templateNameInput.addEventListener("input", () => { saveTemplate.disabled = !templateNameInput.value.trim(); refreshTemplateButtonTooltips(); }); // CHANGE
            saveTemplate.addEventListener("click", () => {
                const name = String(templateNameInput.value || "").trim();
                if (!name) return;
                if (plannerWorkspace?.managed && !confirm("Save this template in the shared diagram? People with access to the diagram can read its household quantities, prices, sales notes and CSA details.")) return;
                const template = PlanSchema.serializeForPersistence(plan, { forTemplate: true });
                template.templateBaseYear = currentYear; template.year = null;
                PlanRepository.saveTemplateByName(name, template); fillTemplateDropdown(); templateSel.value = name; templateNameInput.value = name; saveTemplate.disabled = false;
                refreshTemplateButtonTooltips(); // CHANGE
            });
            deleteTemplate.addEventListener("click", () => {
                const name = String(templateSel.value || "");
                if (!name || !confirm(`Delete template "${name}"?`)) return;
                PlanRepository.deleteTemplateByName(name); fillTemplateDropdown(); templateNameInput.value = ""; saveTemplate.disabled = true;
                refreshTemplateButtonTooltips(); // CHANGE
            });
            cropFilterSel.addEventListener("change", () => {
                const cropId = String(cropFilterSel.value || "");
                if (cropId) {
                    if (!setSelectedCropEverywhere(cropId, { expandCropPlan: true, syncPlanCheck: true })) return;
                    renderCropList();
                    renderSelectedEditor();
                    renderCropPlan(false);
                    renderPlanCheck();
                    renderFooter();
                    return;
                }
                plan.cropFilterId = "";
                renderPlanCheck();
                renderFooter();
            });
            cropSearchInput.addEventListener("input", () => { renderCropList(); }); // CHANGE
            planCheckScopeSel.addEventListener("change", () => {
                state.planCheckScope = String(planCheckScopeSel.value || "combined"); // NEW
                renderPlanCheck(); // NEW
            });
            canvas.addEventListener("mousemove", event => {
                if (!chartHitModel || !chartHitModel.weekCenters.length) return;
                const canvasRect = canvas.getBoundingClientRect();
                const chartRect = chartBox.getBoundingClientRect();
                const canvasX = (event.clientX - canvasRect.left) * (canvas.width / Math.max(1, canvasRect.width));
                if (canvasX < chartHitModel.plotLeft || canvasX > chartHitModel.plotRight) {
                    chartTooltip.style.display = "none";
                    return;
                }
                const index = Math.max(0, Math.min(
                    chartHitModel.rows.length - 1,
                    Math.floor((canvasX - chartHitModel.plotLeft) / chartHitModel.step)
                ));
                const row = chartHitModel.rows[index];
                if (!row) return;
                const tooltipLines = [`<strong>Week of ${mxUtils.htmlEntities(row.week)}</strong>`];
                for (const series of PLAN_CHART_SERIES) {
                    if (visibleChartSeriesIds.has(series.id)) tooltipLines.push(`${series.tooltipLabel}: ${formatKg(row[series.field])}`);
                }
                tooltipLines.push(`Inventory: ${formatKg(row.endingInventoryKg)}`);
                chartTooltip.innerHTML = tooltipLines.join("<br>");
                const maximumLeft = Math.max(4, chartBox.clientWidth - 190);
                chartTooltip.style.left = `${Math.max(4, Math.min(maximumLeft, event.clientX - chartRect.left + 12))}px`;
                chartTooltip.style.top = `${Math.max(35, event.clientY - chartRect.top - 18)}px`;
                chartTooltip.style.display = "block";
            });
            canvas.addEventListener("mouseleave", () => { chartTooltip.style.display = "none"; });
            save.addEventListener("click", () => saveCurrent(false));
            saveClose.addEventListener("click", () => saveCurrent(true));
            promptSave.addEventListener("click", () => saveCurrent(true));
            promptDiscard.addEventListener("click", () => SessionController.close());
            promptCancel.addEventListener("click", () => { state.closePromptOpen = false; renderFooter(); });
            close.addEventListener("click", requestClose);
            exportButton.addEventListener("click", () => {
                const safeName = String(DiagramStore.getCellAttr(moduleCell, "label", "garden")).replace(/[^\w\-]+/g, "_").slice(0, 60);
                const suffix = loadedDraftForCurrentYear || !isCommitReady() ? "draft_plan" : "plan"; // CHANGE
                downloadJson(`${safeName}_${currentYear}_${suffix}.json`, PlanSchema.serializeForPersistence(plan)); // CHANGE
            });
            reset.addEventListener("click", async () => {
                if (resetting || changingYear || saving) return;
                if (!plannerCanEdit()) { syncPlannerAccess(); return; }
                const year = currentYear, discard = loadedDraftForCurrentYear;
                const message = discard ? `Discard the saved draft for ${year}?`
                    : loadedExistingForCurrentYear ? `Delete the saved ${year} plan${plannerWorkspace ? " across your gardens in this project" : ""}?`
                    : `Clear the current ${year} plan?`;
                if (!confirm(message)) return;
                const current = () => SessionController.isActive(session) && currentYear === year && plannerCanEdit();
                resetting = true;
                card.inert = true;
                card.setAttribute("aria-busy", "true");
                reset.disabled = true;
                try {
                    if (plannerHold && window.Trellis?.sharing?.getInfo?.()?.managed) await plannerHold.acquire();
                    if (!current()) return;
                    const result = discard ? PlanRepository.deleteDraftForYear(moduleCell, year)
                        : loadedExistingForCurrentYear ? PlanRepository.deletePlanForYear(moduleCell, year) : null;
                    if (result?.then) await result;
                    if (!current()) return;
                    const next = loadWorkingYear(year);
                    replacePlan(next.plan, year, next.loadedCommitted, next.loadedDraft, next.draftUpdatedAt);
                    cropChangeHistoryByGarden.get(moduleCell)?.delete(year);
                    state.saveValidationErrors = [];
                    renderAll();
                    YearPlanDashboard.markBaseline(state, plan, null);
                    refreshDerived(null, { notifyEdit: false });
                    plannerHold?.complete?.();
                } catch (error) {
                    if (!current()) return;
                    state.extraDiagnostics = [error.message];
                    renderFooter();
                    footerStatus.textContent = headerStatus.textContent = "Could not update the saved plan. " + error.message;
                } finally {
                    resetting = false;
                    card.inert = false;
                    card.removeAttribute("aria-busy");
                    if (SessionController.isActive(session)) {
                        reset.disabled = !plannerCanEdit();
                        syncPlannerAccess();
                    }
                }
            });

            function emitHarvestWindowsNeeded(crops) {
                const requestedCrops = (Array.isArray(crops) ? crops : [crops]).filter(Boolean);
                if (!requestedCrops.length) return;
                const requestVersion = ++harvestRequestVersion; // CHANGE
                requestedCrops.forEach(crop => { crop.__harvestRequestVersion = requestVersion; crop.__harvestWindowPending = true; crop.estimatedHarvestUnavailableReason = ""; }); // CHANGE
                syncEditorDerived(); // NEW: show pending state before synchronous or asynchronous replies.
                window.dispatchEvent(new CustomEvent("usl:harvestWindowsNeeded", { detail: {
                    moduleCellId: moduleCell.getId ? moduleCell.getId() : moduleCell.id,
                    year: currentYear,
                    crops: requestedCrops.map(crop => ({
                        cropId: crop.id, cropRef: crop.cropRef, varietyRef: crop.varietyRef, calculationLocation: crop.calculationLocation, referenceManifestId: crop.referenceManifestId, referenceGardenKey: crop.referenceGardenKey, // CHANGE
                        requestVersion, growthStageKey: crop.growthStageKey || "mature", // CHANGE
                        plantId: crop.plantId,
                        varietyId: crop.varietyId ?? null,
                        methodId: crop.method ?? null,
                        method: crop.method ?? null,
                        methodCategoryId: crop.methodCategoryId ?? null,
                        yieldTargetKg: 0
                    }))
                } }));
            }

            SessionController.addWindowListener(session, "usl:harvestWindowsSuggested", event => {
                if (session.holdLost) return; // CHANGE: retained editors cannot accept suggestions from their expired session.
                const detail = event && event.detail;
                if (!detail || String(detail.moduleCellId || "") !== String(moduleCell.getId ? moduleCell.getId() : moduleCell.id) || Number(detail.year) !== currentYear) return;
                const beforeDateRanges = captureDateRangeSnapshot();
                const byId = new Map((plan.crops || []).map(crop => [String(crop.id), crop]));
                for (const result of (detail.results || [])) {
                    const crop = byId.get(String(result.cropId));
                    if (!crop) continue;
                    if (session.expiredHarvestRequestVersion != null && (result.requestVersion == null || result.requestVersion <= session.expiredHarvestRequestVersion)) continue; // CHANGE: late replies cannot enter a resumed plan.
                    if (result.requestVersion != null && result.requestVersion !== crop.__harvestRequestVersion || result.growthStageKey != null && PlanSchema.normalizeGrowthStageKey(result.growthStageKey) !== crop.growthStageKey) continue; // CHANGE
                    crop.__harvestWindowPending = false; // NEW
                    if (PlanMath.hasYmd(result.harvestStart) && PlanMath.hasYmd(result.harvestEnd) && result.harvestStart <= result.harvestEnd) {
                        crop.estimatedHarvestStart = result.harvestStart;
                        crop.estimatedHarvestEnd = result.harvestEnd;
                        crop.estimatedHarvestUnavailableReason = "";
                        const manualBlankWindow = crop.harvestWindowSource === "manual" && !PlanMath.hasYmd(crop.harvestStart) && !PlanMath.hasYmd(crop.harvestEnd);
                        if (!crop.preferredHarvestWindowSource && !hasActualHarvestForCrop(crop) && (crop.__harvestWindowSourceMissing || !crop.harvestWindowSource || manualBlankWindow)) {
                            PlanSchema.setCropHarvestWindowSource(crop, "sowing_window_estimate"); // CHANGE: default estimates only when this crop has no actual harvest records.
                        }
                    } else {
                        crop.estimatedHarvestStart = "";
                        crop.estimatedHarvestEnd = "";
                        crop.estimatedHarvestUnavailableReason = String(result.reason || "No feasible sowing window");
                        if (crop.harvestWindowSource === "sowing_window_estimate") PlanSchema.setCropHarvestWindowSource(crop, "manual", true); // CHANGE: retain the preferred source for retry recovery.
                    }
                    if (awaitingShelfDefault.delete(crop) && Number(result.shelfLifeDays) > 0) crop.shelfLifeDays = Math.trunc(Number(result.shelfLifeDays));
                }
                refreshDerived(beforeDateRanges);
            });

            function applyVarietyEditorResult(detail) { // CHANGE
                const cropId = String(detail && detail.cropId || ""); // CHANGE
                const crop = (plan.crops || []).find(item => String(item.id) === cropId) || null; // CHANGE
                const plantId = String((crop && crop.plantId) || (detail && (detail.plantId || detail.plant_id)) || ""); // CHANGE
                if (plantId) varietyCache.delete(plantId); // CHANGE
                const action = String(detail && detail.action || ""); // CHANGE
                const varietyId = detail && (detail.varietyId ?? detail.variety_id); // CHANGE
                if (crop && action !== "cancel" && action !== "error" && varietyId !== null && varietyId !== undefined && varietyId !== "") { // CHANGE
                    if (!PlanSchema.findDuplicateCrop(plan, crop.plantId, varietyId, crop.id, crop.growthStageKey)) { // CHANGE
                        const numericVarietyId = Number(varietyId); // CHANGE
                        crop.varietyId = Number.isFinite(numericVarietyId) ? numericVarietyId : varietyId; crop.variety = String(detail.varietyName || detail.variety_name || ""); // CHANGE
                    } // CHANGE
                } // CHANGE
                if (crop && selectedCrop() === crop) renderSelectedEditor(); // CHANGE
                refreshDerived(); // CHANGE
                loadAddCropOptions(false); // CHANGE
            } // CHANGE

            SessionController.addGraphListener(session, graph, "usl:varietyEditorClosed", (sender, event) => { // CHANGE
                applyVarietyEditorResult({ // CHANGE
                    cropId: event.getProperty("cropId"), // CHANGE
                    plantId: event.getProperty("plantId"), // CHANGE
                    action: event.getProperty("action"), // CHANGE
                    varietyId: event.getProperty("varietyId"), // CHANGE
                    varietyName: event.getProperty("varietyName") // CHANGE
                }); // CHANGE
            }); // CHANGE

            SessionController.addWindowListener(session, "usl:varietyEditorSaved", event => { // CHANGE
                applyVarietyEditorResult(event && event.detail || {}); // CHANGE
            }); // CHANGE

            SessionController.addWindowListener(session, "usl:growthStagesSaved", event => { // CHANGE
                growthStageCache.delete(String(event.detail && event.detail.plantId || "")); growthStageCacheVersion += 1; loadAddCropOptions(false); // CHANGE
            }); // CHANGE
            SessionController.addWindowListener(session, "trellis:database-restored", () => { growthStageCache.clear(); varietyCache.clear(); loadAddCropOptions(true); }); // CHANGE
            if (Env.model.addListener) SessionController.addGraphListener(session, Env.model, "change", () => { if (!session.holdLost && SessionController.isActive(session)) debounceRefresh(); }); // NEW: mxGraph's model change event refreshes planting additions, edits and deletions.
            const accessObserver = new window.MutationObserver(() => { if (accessDisabledControls.size || accessLost || session.holdLost || !plannerContextIsCurrent() || plannerWorkspace?.snapshot?.canEdit === false || !plannerWorkspace && graph.isEnabled && !graph.isEnabled()) syncPlannerAccess(); }); // CHANGE
            accessObserver.observe(card, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] }); // CHANGE
            session.disposers.push(() => accessObserver.disconnect()); // CHANGE
            SessionController.addWindowListener(session, 'trellisUsersSessionChanged', syncPlannerAccess); // CHANGE
            SessionController.addWindowListener(session, 'trellisUsersStoreChanged', syncPlannerAccess); // CHANGE: accepted policy can change before the canvas projection.
            SessionController.addWindowListener(session, 'trellisProjectCommercialModeChanged', () => refreshDerived(null, { rebuildCsa: true, rebuildDemand: true, notifyEdit: false })); // NEW: initialization only becomes effective after persistence succeeds.
            if (Env.model.addListener) SessionController.addGraphListener(session, Env.model, 'change', syncPlannerAccess); // CHANGE
            const guardPlannerMutation = event => {
                if (resetting) { event.preventDefault(); event.stopImmediatePropagation(); return; } // CHANGE
                const target = event.target.closest?.('button,input,select,textarea'); // CHANGE
                if (target?.closest('[data-year-plan-strip="demand"],[data-year-plan-strip="csa"]') && window.TrellisProjectLicense && !window.TrellisProjectLicense.commercialEnabled(ui, currentYear) && !(target.tagName === 'BUTTON' && /^(Expand|Collapse)$/.test(target.textContent.trim()))) { event.preventDefault(); event.stopImmediatePropagation(); return; } // CHANGE: a remote mode change takes effect before the next control rebuild, including synthetic input.
                if (!plannerCanEdit() && target && !isPlannerViewControl(target)) { event.preventDefault(); event.stopImmediatePropagation(); syncPlannerAccess(); } // CHANGE
            }; ['click', 'input', 'change', 'beforeinput'].forEach(type => card.addEventListener(type, guardPlannerMutation, true)); // CHANGE
            renderChartLegend();
            renderAll();
            YearPlanDashboard.markBaseline(state, plan, null);
            refreshDerived();
            plannerHold?.checkpoint?.(); // CHANGE: lazy controls must be mounted before capturing the original in-memory discard baseline.
            return session;
        }

        return { open };
    })();

    if (window.__USL_YEAR_PLANNER_TEST_HOOK__) {
        window.__uslYearPlannerTestApi = {
            Env,
            DiagramStore,
            createReferenceDbClient, // CHANGE: test consumers supply their own captured native view.
            PlanMath,
            NutritionPlanner,
            PlanSchema,
            PlanRepository,
            DiagramPlanReader,
            PlanRuntimeService,
            PlanningCore,
            CropTimeline: { buildCropTimelineModel }, // CHANGE: expose the render model for focused timeline tests.
            YearPlanCollapsePreferences,
            YearPlanDashboard,
            YearPlanModalController, openPlanModal, // CHANGE: exercise the public hydration path in tests.
            SessionController
        };
    }

    /** Starts the single year-plan modal session. */
    async function openPlanModal(moduleCell, year, options = {}) { // CHANGE: load the private owner plan before opening its editor.
        if (options.recoveryIsCurrent && !options.recoveryIsCurrent()) return false; // CHANGE
        const sharing = graph.__trellisSharing; // CHANGE
        if (!options.editTransitionResolved && sharing?.transitionEditor) return sharing.transitionEditor(() => openPlanModal(moduleCell, year, { ...options, editTransitionResolved: true })); // CHANGE // CHANGE: preserve optional return behavior across the existing event entry point.
        if (window.Trellis && window.Trellis.interactionModes && typeof window.Trellis.interactionModes.closeActive === "function") {
            const activeMode = window.Trellis.interactionModes.getActive && window.Trellis.interactionModes.getActive();
            if (activeMode && activeMode.mode === "allocate") window.Trellis.interactionModes.closeActive("year-planner-opened");
        }
        const openingRoot = model.getRoot(), openingFile = ui.getCurrentFile?.(), openingActor = graph.__trellisUsers?.getCurrentUser?.()?.id || ''; // CHANGE
        if (window.TrellisOwnerWorkspace) { // CHANGE
            const loadingScope = window.TrellisLoading?.begin('year-plan-open'); // NEW
            try { if (loadingScope) await loadingScope.ready; await window.TrellisOwnerWorkspace.open(ui, moduleCell); } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
        } // CHANGE: hydrate owner-only data before synchronous planner readers run.
        if (model.getRoot() !== openingRoot || ui.getCurrentFile?.() !== openingFile || (graph.__trellisUsers?.getCurrentUser?.()?.id || '') !== openingActor || model.getCell(moduleCell.id) !== moduleCell) throw new Error('The garden or account changed while opening the year plan.'); // CHANGE
        if (options.recoveryIsCurrent && !options.recoveryIsCurrent()) return false; return YearPlanModalController.open(moduleCell, year, options); // CHANGE
    }

    // -------------------- Event listener --------------------
    function onPlanYearRequested(ev) {
        const d = ev && ev.detail ? ev.detail : null;
        if (!d) return;

        const moduleCellId = String(d.moduleCellId || "").trim();
        const year = Number(d.year);

        if (!moduleCellId) return;
        if (!Number.isFinite(year) || year < 1900 || year > 3000) return;

        const moduleCell = model.getCell(moduleCellId);
        if (!moduleCell) return;

        openPlanModal(moduleCell, year, { returnToAllocate: d.returnToAllocate === true }).catch(error => window.alert(error.message)); // CHANGE: denied or pending owner hydration leaves a visible explanation rather than an unhandled rejection.
    }

    if (__YP_GLOBAL.planYearRequestedHandler) {
        window.removeEventListener("usl:planYearRequested", __YP_GLOBAL.planYearRequestedHandler);
    }
    __YP_GLOBAL.planYearRequestedHandler = onPlanYearRequested;
    window.addEventListener("usl:planYearRequested", __YP_GLOBAL.planYearRequestedHandler);
});
