/**
 * Trellis plugin: Garden Dashboard (Garden-Module Viewport Toolbar)
 *
 * Features:
 * - Viewport toolbar uses the sole garden by default, or resolves a garden from selection // CHANGE
 * - Garden picker searches garden names in alphabetical order // CHANGE
 * - File > Export Garden Data downloads a crop summary for the selected garden year // CHANGE
 * - Prev/Next year buttons + current year label are stored on the garden module
 */
Draw.loadPlugin(function (ui) {
    const graph = ui.editor && ui.editor.graph;
    if (!graph) return;

    const model = graph.getModel();

    // Prevent double install
    if (graph.__gardenDashboardInstalled) return;
    graph.__gardenDashboardInstalled = true;

    // -------------------- Config --------------------
    const UNITS_PER_CM = window.TrellisSpatial?.unitsPerCm ?? 1; // CHANGE: 100 graph units per metre.
    const GRAPH_OVERLAY_Z = Object.freeze({ ANNOTATION: 10000, CONNECTION: 10010, CONTROL: 10020, CONTROL_TOP: 10030 });
    const GRAPH_OVERLAY_LAYER_CLASS = Object.freeze({ control: "trellis-graph-control-layer trellis-body-control-layer" });
    const TRELLIS_DIALOG_Z = 2000000000;

    const MODULE_CURRENT_YEAR_ATTR = "current_year";
    const YEAR_HIDDEN_ATTR = "year_hidden";
    const PLAN_YEAR_JSON_ATTR = "plan_year_json";
    const PLAN_YEAR_DRAFTS_JSON_ATTR = "plan_year_drafts_json"; // CHANGE

    const BTN_SIZE = 22;
    const BTN_GAP = 6;
    const DEFAULT_MODULE_WIDTH = 160;
    const DEFAULT_MODULE_HEIGHT = 100;

    const PLAN_YEAR_EVENT = "usl:planYearRequested";
    const PLAN_BUTTON_FLASH_EVENT = "usl:yearPlanButtonFlashRequested"; // CHANGE
    const ALLOCATE_PLAN_EVENT = "usl:allocatePlanRequested";
    const IRRIGATION_MODE_CHANGED_EVENT = "trellisIrrigationModeChanged";
    const ALLOCATE_NO_PLAN_TITLE = "Create a year plan before allocating."; // CHANGE: explain why Allocate is disabled before a saved plan exists.
    const ALLOCATE_DRAFT_PLAN_TITLE = "Finish and save the year plan draft before allocating."; // CHANGE
    const ALLOCATE_EMPTY_PLAN_TITLE = "Add at least one crop to the year plan before allocating."; // CHANGE: saved empty plans are not allocatable.
    const IRRIGATION_ACTIVE_BACKGROUND = "#eff6ff"; // CHANGE: match the Enter Irrigation Design Mode light-blue active fill
    const IRRIGATION_ACTIVE_TEXT = "#1e3a8a"; // CHANGE: match the Enter Irrigation Design Mode dark-blue active text
    const WORKSPACE_TASK_BOARD_STORAGE_PREFIX = "trellis.gardenDashboard.workspaceTaskBoard.v1"; // NEW: local per-user workspace task-board memory
    const LAST_GARDEN_STORAGE_PREFIX = "trellis.gardenDashboard.lastGarden.v1"; // NEW: local per-user/per-page startup garden memory.
    const WORKSPACE_DISABLED_TITLE = "Return to Garden workspace before using garden tools."; // NEW: explain visible disabled dashboard actions outside Garden
    const TASK_BOARD_KEY = "KANBAN_BOARD"; // NEW: dashboard selector sync recognizes current task board cells locally
    const LEGACY_TASK_BOARD_KEY = "MAIN_KANBAN_BOARD"; // NEW: preserve selector sync for legacy main board cells

    const GROUP_LABEL_FONT_PX = 12;
    const GROUP_LABEL_LINE_HEIGHT = 1.25;
    const GROUP_LABEL_BAND_PAD_PX = 6;
    const GROUP_LABEL_BAND_PX = Math.ceil(
        GROUP_LABEL_FONT_PX * GROUP_LABEL_LINE_HEIGHT + GROUP_LABEL_BAND_PAD_PX
    );

    // -------------------- Helpers --------------------
    function getStyleSafe(cell) {
        return cell && typeof cell.getStyle === "function"
            ? cell.getStyle() || ""
            : (cell && cell.style) || "";
    }

    function isModule(cell) {
        return !!cell && getStyleSafe(cell).includes("module=1");
    }

    function isGardenModule(cell) {
        return (
            isModule(cell) &&
            !!(cell.getAttribute && cell.getAttribute("garden_module") === "1")
        );
    }

    function isTaskModule(cell) {
        return !!(cell && cell.getAttribute && cell.getAttribute("task_module") === "1");
    }

    function isTeamModule(cell) {
        return !!(cell && cell.getAttribute && cell.getAttribute("team_module") === "1");
    }

    function isRoadmapModule(cell) {
        return !!(cell && cell.getAttribute && cell.getAttribute("roadmap_module") === "1"); // NEW: dashboard workspace switcher treats Roadmap as a peer module.
    }

    function isTaskBoard(cell) {
        const key = getCellAttr(cell, "board_key", "");
        return key === TASK_BOARD_KEY || key === LEGACY_TASK_BOARD_KEY; // NEW: mirror task manager board recognition without coupling APIs
    }

    function findModuleAncestor(graph, cell) {
        const m = graph.getModel();
        let cur = cell;
        while (cur) {
            if (isModule(cur)) return cur;
            cur = m.getParent(cur);
        }
        return null;
    }

    function findGardenModuleAncestor(graph, cell) {
        const m = graph.getModel();
        let cur = cell;
        while (cur) {
            if (isGardenModule(cur)) return cur;
            cur = m.getParent(cur);
        }
        return null;
    }

    function findTaskModuleAncestor(graph, cell) {
        const m = graph.getModel();
        let cur = cell;
        while (cur) {
            if (isTaskModule(cur)) return cur;
            cur = m.getParent(cur);
        }
        return null;
    }

    function findTaskBoardAncestor(cell) {
        let cur = cell;
        while (cur) {
            if (isTaskBoard(cur)) return cur;
            cur = model.getParent(cur);
        }
        return null; // NEW
    }

    function findTeamModuleAncestor(graph, cell) {
        const m = graph.getModel();
        let cur = cell;
        while (cur) {
            if (isTeamModule(cur)) return cur;
            cur = m.getParent(cur);
        }
        return null;
    }

    function findRoadmapModuleAncestor(graph, cell) {
        const m = graph.getModel();
        let cur = cell;
        while (cur) {
            if (isRoadmapModule(cur)) return cur; // NEW: selections inside a roadmap keep the Garden dashboard anchored.
            cur = m.getParent(cur);
        }
        return null;
    }

    function isTilerGroup(cell) {
        const ok = !!cell && cell.getAttribute && cell.getAttribute("tiler_group") === "1";
        return ok;
    }

    function hasCitySet(moduleCell) {
        return window.TrellisProjectLocation ? !!window.TrellisProjectLocation.read(ui) : !!(moduleCell && moduleCell.getAttribute && (moduleCell.getAttribute("city_id") || moduleCell.getAttribute("city_name"))); // CHANGE
    }

    // -------------------- Germ Rate helpers ------------

    function safeJsonParse(s, defVal) {
        try { return JSON.parse(String(s || "")); } catch (e) { return defVal; }
    }

    function getPlanYearObject(moduleCell, year) {
        const raw = getCellAttr(moduleCell, PLAN_YEAR_JSON_ATTR, "");
        if (!raw) return null;
        const root = safeJsonParse(raw, null);
        if (!root || typeof root !== "object") return null;

        // supports {"2026":{...}} shape (your example)
        const yKey = String(year);
        const obj = root[yKey];
        return (obj && typeof obj === "object") ? obj : null;
    }

    function getPlanYearDraftObject(moduleCell, year) {
        const raw = getCellAttr(moduleCell, PLAN_YEAR_DRAFTS_JSON_ATTR, "");
        if (!raw) return null;
        const root = safeJsonParse(raw, null);
        if (!root || typeof root !== "object") return null;
        const obj = root[String(year)];
        return (obj && typeof obj === "object") ? obj : null;
    } // CHANGE

    function allocationPlanStatus(moduleCell, year) {
        const planObj = getPlanYearObject(moduleCell, year);
        if (!planObj && getPlanYearDraftObject(moduleCell, year)) return { enabled: false, title: ALLOCATE_DRAFT_PLAN_TITLE }; // CHANGE
        if (!planObj) return { enabled: false, title: ALLOCATE_NO_PLAN_TITLE }; // CHANGE: Allocate requires a committed plan for the selected toolbar year.
        const crops = Array.isArray(planObj.crops) ? planObj.crops : [];
        return crops.length
            ? { enabled: true, title: "Allocate the current plan" }
            : { enabled: false, title: ALLOCATE_EMPTY_PLAN_TITLE }; // CHANGE: a saved empty plan still has no allocatable crop plan.
    }

    function normKeyPart(s) {
        return String(s || "").trim().toLowerCase();
    }

    function cropKeyFromParts(plant, variety) {
        const p = String(plant || "").trim();
        const v = String(variety || "").trim();
        if (p && v) return `${p} — ${v}`;
        return p || v || "(Unnamed crop)";
    }

    function buildPlanIndex(planYearObj) {
        // Returns:
        // {
        //   byVarietyId: Map<number, crop>,
        //   byNameKey: Map<string, crop[]>,   : array to handle dupes
        //   crops: array
        // }
        const out = {
            byVarietyId: new Map(),
            byNameKey: new Map(),
            crops: []
        };

        const crops = (planYearObj && Array.isArray(planYearObj.crops)) ? planYearObj.crops : [];
        out.crops = crops;

        for (const c of crops) {
            const vid = Number(c && c.varietyId);
            if (Number.isFinite(vid)) out.byVarietyId.set(vid, c);

            const nameKey = normKeyPart(cropKeyFromParts(c && c.plant, c && c.variety));
            const arr = out.byNameKey.get(nameKey) || [];
            arr.push(c);
            out.byNameKey.set(nameKey, arr);
        }
        return out;
    }

    function findPlanCropForTiler(planIndex, tg) {
        if (!planIndex) return null;

        // Prefer stable IDs if present on tiler groups
        const tgVarietyId = Number(getCellAttr(tg, "variety_id", ""));
        if (Number.isFinite(tgVarietyId) && planIndex.byVarietyId.has(tgVarietyId)) {
            return planIndex.byVarietyId.get(tgVarietyId);
        }

        // Fallback: match by "Plant — Variety" label
        const tgKey = normKeyPart(getCropKey(tg));
        const hits = planIndex.byNameKey.get(tgKey);
        if (hits && hits.length) return hits[0];
        return null;
    }

    function germAdjustedSeeds(plants, germRate) {
        const p = Number(plants);
        const g = Number(germRate);
        if (!Number.isFinite(p) || p <= 0) return 0;
        if (!Number.isFinite(g) || g <= 0 || g > 1.5) return Math.ceil(p); // guard
        return Math.ceil(p / g);
    }


    // -------------------- Helpers --------------------
    function toInt(v, def = 0) {
        const n = Number(v);
        return Number.isFinite(n) ? Math.trunc(n) : def;
    }

    function toNum(v, def = 0) {
        const n = Number(v);
        return Number.isFinite(n) ? n : def;
    }

    function getCellAttr(cell, key, def = "") {
        if (!cell || !cell.getAttribute) return def;
        const v = cell.getAttribute(key);
        return (v === null || v === undefined) ? def : v;
    }

    function setCellAttr(cell, key, val) {
        if (graph.setAttributeForCell) {
            if (val == null) graph.setAttributeForCell(cell, key, null);
            else graph.setAttributeForCell(cell, key, String(val));
        } else if (cell.value && typeof cell.value.setAttribute === "function") {
            if (val == null) cell.value.removeAttribute(key);
            else cell.value.setAttribute(key, String(val));
        }
    }

    function setYearHidden(cell, hidden) {
        if (!cell) return;
        if (hidden) setCellAttr(cell, YEAR_HIDDEN_ATTR, "1");
        else setCellAttr(cell, YEAR_HIDDEN_ATTR, null);
    }


    function getDescendants(root) {
        const out = [];
        if (!root) return out;

        const stack = [root];
        while (stack.length) {
            const cur = stack.pop();
            const childCount = model.getChildCount(cur);
            for (let i = 0; i < childCount; i++) {
                const ch = model.getChildAt(cur, i);
                out.push(ch);
                stack.push(ch);
            }
        }
        return out;
    }

    function isValidYear(n) {
        return Number.isFinite(n) && n > 1900 && n < 3000;
    }

    function getAttrYear(cell, key) {
        const y = toInt(getCellAttr(cell, key, ""), NaN);
        return isValidYear(y) ? y : NaN;
    }

    function getModuleCurrentYear(moduleCell) {
        return window.TrellisPreferences.gardenView(ui).getYear(moduleCell); // CHANGE: browsing belongs to the local user.
    }

    function setModuleCurrentYear(moduleCell, year) {
        const y = toInt(year, NaN);
        if (!moduleCell || !isGardenModule(moduleCell) || !isValidYear(y)) return;
        window.TrellisPreferences.gardenView(ui).setYear(moduleCell, y); // CHANGE: never author a viewing year.
    }

    function notifyYearFilterChanged(moduleCell, selectedYear) {
        try {
            window.dispatchEvent(new CustomEvent("yearFilterChanged", {
                detail: { moduleCellId: moduleCell ? moduleCell.getId() : null, year: selectedYear }
            }));
        } catch (e) { }
    }


    function unitsToAreaM2(wUnits, hUnits) {
        const k = (UNITS_PER_CM * 100);
        const wM = Number(wUnits) / k;
        const hM = Number(hUnits) / k;
        if (!Number.isFinite(wM) || !Number.isFinite(hM)) return 0;
        return wM * hM;
    }


    function getCropKey(tg) {
        const plant = getCellAttr(tg, "plant_name", "").trim();
        const variety = getCellAttr(tg, "variety_name", "").trim();
        if (plant && variety) return `${plant} — ${variety}`;
        return plant || variety || "(Unnamed crop)";
    }

    function computeModuleMetrics(moduleCell, selectedYear) {
        const all = getDescendants(moduleCell);
        const tilers = all.filter(isTilerGroup);
        const tilersInYear = tilers.filter((tg) => shouldRenderTilerGroup(tg, selectedYear));

        const planObj = getPlanYearObject(moduleCell, selectedYear);
        const planIndex = planObj ? buildPlanIndex(planObj) : null;

        const byCrop = new Map();

        // Totals
        let totalAreaM2 = 0;
        let totalActualPlants = 0;
        let totalActualSeedsAdj = 0;
        let totalPlanPlants = 0;
        let totalPlanSeedsAdj = 0;
        let totalTargetKg = 0;
        let totalExpectedKg = 0;

        // --- Seed rows from plan first (prevents double-counting and shows plan-only crops) --- 
        if (planIndex && Array.isArray(planIndex.crops)) {
            for (const pc of planIndex.crops) {
                const crop = cropKeyFromParts(pc && pc.plant, pc && pc.variety);
                const planGermRate = Number(pc && pc.germRate);


                const planPlants = Number(pc && pc.plantsReq);
                const safePlanPlants = Number.isFinite(planPlants) ? planPlants : 0;

                const gr = (Number.isFinite(planGermRate) ? planGermRate : NaN);

                const row = byCrop.get(crop) || {
                    crop,
                    area_m2: 0,
                    actual_plants: 0,
                    actual_seeds_adj: 0,
                    plan_plants: 0,
                    plan_seeds_adj: 0,
                    germ_rate: NaN,
                    target_kg: 0,
                    expected_kg: 0,
                    count: 0,
                    _planBound: false,
                    _planCropId: null
                };

                row.plan_plants += safePlanPlants; // actually store plantsReq as plan plants

                // Always accumulate plan totals for this crop (handles multiple plan entries per crop).      
                const seedsReq = Number(pc && pc.seedsReq);
                const safeSeedsReq = Number.isFinite(seedsReq) ? seedsReq : NaN;
                const planSeeds = Number.isFinite(safeSeedsReq)
                    ? safeSeedsReq
                    : germAdjustedSeeds(safePlanPlants, gr);
                row.plan_seeds_adj += planSeeds;

                // a germ rate if we have one; don’t overwrite a valid one with NaN.                      
                if (!Number.isFinite(row.germ_rate) && Number.isFinite(gr)) row.germ_rate = gr;

                row._planBound = true;
                row._planCropId = (pc && pc.id) ? String(pc.id) : row._planCropId;

                byCrop.set(crop, row);
            }
        }

        // --- Accumulate actuals from tiler groups --- 
        for (const tg of tilersInYear) {
            // Use the same planted footprint as equipment planning. The outer frame includes
            // variable header and padding space. Retain the legacy estimate for unmeasurable groups.
            const tiler = window.USL?.plantingGroup || window.USL?.tiler;
            const footprint = tiler?.readPlantingFootprint?.(tg);
            const geo = footprint || model.getGeometry(tg);
            const areaM2 = geo ? unitsToAreaM2(geo.width,
                footprint ? geo.height : Math.max(0, geo.height - GROUP_LABEL_BAND_PX)) : 0;

            const actualPlants = toNum(getCellAttr(tg, "plant_count", 0), 0);
            const expectedKg = toNum(getCellAttr(tg, "plant_yield", 0), 0);

            const targetDirect = toNum(getCellAttr(tg, "planting_target_yield_kg", NaN), NaN);
            const targetLegacy = toNum(getCellAttr(tg, "target_yield", NaN), NaN);
            const targetKg = Number.isFinite(targetDirect) ? targetDirect : (Number.isFinite(targetLegacy) ? targetLegacy : 0);

            const crop = getCropKey(tg);

            const planCrop = findPlanCropForTiler(planIndex, tg);
            const planGermRate = planCrop && Number.isFinite(Number(planCrop.germRate)) ? Number(planCrop.germRate) : NaN;
            const actualSeedsAdj = germAdjustedSeeds(actualPlants, planGermRate);

            // Ensure row exists (could be plan-seeded or tiler-only)
            const cur = byCrop.get(crop) || {
                crop,
                area_m2: 0,

                actual_plants: 0,
                actual_seeds_adj: 0,

                plan_plants: 0,
                plan_seeds_adj: 0,
                germ_rate: NaN,

                target_kg: 0,
                expected_kg: 0,
                count: 0,

                _planBound: false,
                _planCropId: null
            };

            cur.area_m2 += areaM2;

            cur.actual_plants += actualPlants;
            cur.actual_seeds_adj += actualSeedsAdj;

            // If this tiler row wasn’t plan-seeded but we found a plan crop, bind plan ONCE here. 
            if (planCrop && !cur._planBound) {
                const planPlants = Number.isFinite(Number(planCrop.plantsReq)) ? Number(planCrop.plantsReq) : 0;
                const seedsReq = Number.isFinite(Number(planCrop.seedsReq)) ? Number(planCrop.seedsReq) : NaN;
                const planSeedsAdj = Number.isFinite(seedsReq) ? seedsReq : germAdjustedSeeds(planPlants, planGermRate);
                cur.plan_plants += planPlants;
                cur.plan_seeds_adj += planSeedsAdj;
                cur.germ_rate = Number.isFinite(planGermRate) ? planGermRate : cur.germ_rate;
                cur._planBound = true;
                cur._planCropId = (planCrop && planCrop.id) ? String(planCrop.id) : cur._planCropId;
            }

            cur.target_kg += targetKg;
            cur.expected_kg += expectedKg;
            cur.count += 1;

            byCrop.set(crop, cur);

            // Totals (actual/area/expected/target can be summed per tiler safely)
            totalAreaM2 += areaM2;
            totalActualPlants += actualPlants;
            totalActualSeedsAdj += actualSeedsAdj;
            totalExpectedKg += expectedKg;
            totalTargetKg += targetKg;
        }

        // --- Compute plan totals from rows (each row has plan bound at most once) --- 
        for (const r of byCrop.values()) {
            totalPlanPlants += Number(r.plan_plants || 0);
            totalPlanSeedsAdj += Number(r.plan_seeds_adj || 0);
        }

        const rows = Array.from(byCrop.values())
            .map(r => {
                const { _planBound, _planCropId, ...clean } = r;
                return clean;
            })
            .sort((a, b) => a.crop.localeCompare(b.crop));

        const city = hasCitySet(moduleCell) ? (window.TrellisProjectLocation?.read(ui,moduleCell)?.city.city_name || getCellAttr(moduleCell, "city_name", "")) : ""; // CHANGE: display the active garden climate.
        const moduleName = (moduleCell.value && moduleCell.value.getAttribute)
            ? (moduleCell.value.getAttribute("label") || moduleCell.getAttribute("label") || moduleCell.getId())
            : (moduleCell.getAttribute ? (moduleCell.getAttribute("label") || moduleCell.getId()) : moduleCell.getId());

        return {
            moduleName,
            city,
            tilerGroupsTotal: tilers.length,
            tilerGroupsInYear: tilersInYear.length,
            totalAreaM2,

            totalActualPlants,
            totalActualSeedsAdj,
            totalPlanPlants,
            totalPlanSeedsAdj,

            totalTargetKg,
            totalExpectedKg,
            rows
        };
    }

    // -------------------- year Filtering Helpers --------------------

    function isKanbanCard(cell) {
        return getCellAttr(cell, "kanban_card", "") === "1";
    }

    function isPerennialTilerGroup(tg) {
        // Prefer a single canonical attribute; fall back to reasonable alternates.    
        const lc = getCellAttr(tg, "life_cycle", "").trim().toLowerCase();
        if (lc === "perennial") return true;
        return getCellAttr(tg, "is_perennial", "") === "1" || getCellAttr(tg, "perennial", "") === "1" ||
            !!getCellAttr(tg, "lifespan_start", "");
    }

    function shouldRenderTilerGroup(tg, selectedYear) {
        if (!isTilerGroup(tg)) return false;
        if (isPerennialTilerGroup(tg)) return true;

        const startY = toInt(getCellAttr(tg, "season_start_year", ""), NaN);
        if (Number.isFinite(startY) && startY === selectedYear) return true;

        const endY = harvestEndUtcYear(tg);
        if (Number.isFinite(endY) && endY === selectedYear) return true;

        return false;
    }

    function yearBounds(selectedYear) {
        // [start, endExclusive] in ms UTC.                                            
        const start = Date.UTC(selectedYear, 0, 1, 0, 0, 0, 0);
        const endEx = Date.UTC(selectedYear + 1, 0, 1, 0, 0, 0, 0);
        return { start, endEx };
    }

    function getFirstNonEmptyAttr(cell, keys) {
        for (const k of keys) {
            const v = getCellAttr(cell, k, "");
            if (String(v || "").trim()) return v;
        }
        return "";
    }

    function harvestEndUtcYear(tg) {
        const raw = getFirstNonEmptyAttr(tg, [
            "harvest_end",
            "harvest_end_date",
            "planting_harvest_end",
            "season_harvest_end",
            "end"
        ]);
        const ms = parseIsoDateToUtcMs(raw);
        if (!Number.isFinite(ms)) return NaN;
        // Annual harvest_end is the first day the bed is free.
        return new Date(ms - 86400000).getUTCFullYear();
    }

    function parseIsoDateToUtcMs(s) {
        // Expects "YYYY-MM-DD" or full ISO.                                           
        const str = String(s || "").trim();
        if (!str) return NaN;
        const d = new Date(str);
        const t = d.getTime();
        return Number.isFinite(t) ? t : NaN;
    }

    function taskOverlapsYear(taskStartMs, taskEndExMs, selectedYear) {
        if (!Number.isFinite(taskStartMs) || !Number.isFinite(taskEndExMs)) return false;
        const b = yearBounds(selectedYear);
        return taskStartMs < b.endEx && taskEndExMs > b.start;
    }

    function shouldRenderTaskCard(taskCell, selectedYear) {
        if (!isKanbanCard(taskCell)) return false;

        const sMs = parseIsoDateToUtcMs(getCellAttr(taskCell, "start", ""));
        const eMs = parseIsoDateToUtcMs(getCellAttr(taskCell, "end", ""));

        // Treat "end" as inclusive YYYY-MM-DD and convert to exclusive end.           
        const endExMs = Number.isFinite(eMs) ? (eMs + 24 * 60 * 60 * 1000) : NaN;

        return taskOverlapsYear(sMs, endExMs, selectedYear);
    }

    function setCellVisible(cell, isVisible) {
        if (!cell) return;
        const m = graph.getModel();
        if (typeof m.setVisible === "function") {
            m.setVisible(cell, !!isVisible);
            return;
        }

        // Fallback if setVisible is not available (rare)                              
        graph.toggleCells(!isVisible, [cell], true);
        graph.refresh(cell);
    }

    function applyYearVisibilityToModule(moduleCell, selectedYear) {
        selectedYear = toInt(selectedYear, new Date().getFullYear());
        if (!isValidYear(selectedYear)) selectedYear = new Date().getFullYear();
        setModuleCurrentYear(moduleCell, selectedYear);

        window.TrellisPreferences.gardenView(ui).setFilter((cell, year) => // CHANGE: query display visibility without touching model flags.
            isTilerGroup(cell) ? !shouldRenderTilerGroup(cell, year) : isKanbanCard(cell) ? !shouldRenderTaskCard(cell, year) : false); // NEW

        graph.refresh(moduleCell);
        notifyYearFilterChanged(moduleCell, selectedYear);
    }


    window.TrellisPreferences.gardenView(ui).setFilter((cell, year) => isTilerGroup(cell) ? !shouldRenderTilerGroup(cell,year) : isKanbanCard(cell) ? !shouldRenderTaskCard(cell,year) : false); // NEW: activate the user's year without saving an implicit choice.

    // -------------------- CSV helpers --------------------
    function csvEscape(s) {
        const safe = typeof s === 'string' && /^\s*[=+@-]/.test(s) ? "'" + s : s; // NEW: same neutralization rule as procurement exports; numeric columns remain numeric.
        const str = String(safe ?? ""); // CHANGE
        const needsQuotes = /[",\n\r]/.test(str);
        const escaped = str.replace(/"/g, '""');
        return needsQuotes ? `"${escaped}"` : escaped;
    }

    function downloadCsv(filename, csvText) {
        const blob = new Blob([csvText], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
    }

    function buildDashboardCsvSingleTable(metrics, year) {
        const rows = [];
        const push = (arr) => rows.push(arr.map(csvEscape).join(","));

        push(["Garden Dashboard"]);
        push(["Garden module", metrics.moduleName || ""]);
        push(["Location (city)", metrics.city || ""]);
        push(["Selected year", String(year)]);
        push(["Total planting groups", String(metrics.tilerGroupsTotal ?? 0)]); // CHANGE: preserve the persisted metric key.
        push(["Tiler groups in year", String(metrics.tilerGroupsInYear ?? 0)]);
        push(["Filter", `perennial OR season_start_year == ${year} OR harvest overlaps ${year}`]);

        push([""]);
        push(["Crop", "Area (m²)", "Plan plants", "Actual plants", "Delta", "Germ", "Plan seeds", "Target (kg)", "Expected (kg)"]);

        const list = metrics.rows || [];
        if (list.length === 0) {
            push([`No crops found for ${year}.`]);
        } else {
            for (const r of list) {
                const germPct = Number.isFinite(r.germ_rate) ? Math.round(r.germ_rate * 100) + "%" : "";
                const delta = (r.actual_plants || 0) - (r.plan_plants || 0);
                push([
                    r.crop || "",
                    Number.isFinite(r.area_m2) ? r.area_m2.toFixed(1) : "0.0",
                    String(Math.round(r.plan_plants || 0)),
                    String(Math.round(r.actual_plants || 0)),
                    String(Math.round(delta)),
                    germPct,
                    String(Math.round(r.plan_seeds_adj || 0)),
                    Number.isFinite(r.target_kg) ? r.target_kg.toFixed(1) : "0.0",
                    Number.isFinite(r.expected_kg) ? r.expected_kg.toFixed(1) : "0.0"
                ]);
            }
        }

        push(["Total",
            Number.isFinite(metrics.totalAreaM2) ? metrics.totalAreaM2.toFixed(1) : "0.0",
            String(Math.round(metrics.totalPlanPlants ?? 0)),
            String(Math.round(metrics.totalActualPlants ?? 0)),
            String(Math.round((metrics.totalActualPlants ?? 0) - (metrics.totalPlanPlants ?? 0))),
            "",
            String(Math.round(metrics.totalPlanSeedsAdj ?? 0)),
            Number.isFinite(metrics.totalTargetKg) ? metrics.totalTargetKg.toFixed(1) : "0.0",
            Number.isFinite(metrics.totalExpectedKg) ? metrics.totalExpectedKg.toFixed(1) : "0.0"
        ]);


        return rows.join("\r\n");
    }

    // -------------------- Viewport toolbar (active dashboard UI) --------------------
    const taskBoardSelectionByPreferenceKey = new Map(); // CHANGE: board memory is keyed by user/shared local preference
    const lastGardenSelectionByPreferenceKey = new Map(); // NEW: cache local startup garden memory by diagram/page/user key.
    let viewportToolbar = null;
    let activeToolbarModule = null;
    let canvasViewControls = null, canvasToolbarObserver = null, dashboardDisposed = false; // NEW: one reusable group survives normal/text toolbar swaps.
    let toolbarRefreshTimer = null;
    let gardenPickerOpen = false;
    let gardenPickerSearchText = "";
    let gardenPickerPage = 0; // NEW: render at most 100 matching picker rows at a time.
    let lastToolbarContext = null;
    let startupGardenFocusDone = false;
    let startupFocusTimer = null; // CHANGE
    const pendingPlanButtonFlashByModuleId = new Map(); // CHANGE
    const planButtonFlashTimersByModuleId = new Map(); // CHANGE

    function dashboardDiagramIsOpen() {
        return !!(ui && typeof ui.getCurrentFile === "function" && ui.getCurrentFile());
    }

    function cellId(cell) {
        return cell && cell.getId ? cell.getId() : (cell && cell.id) || "";
    }

    function flashPlanButton(entry, moduleId, durationMs) {
        if (!entry || !entry.planBtn || !moduleId) return;
        const button = entry.planBtn;
        if (planButtonFlashTimersByModuleId.has(moduleId)) clearTimeout(planButtonFlashTimersByModuleId.get(moduleId));
        button.style.transition = "box-shadow .18s ease, background-color .18s ease, color .18s ease";
        button.style.boxShadow = "0 0 0 3px rgba(47,111,237,.36),0 0 0 6px rgba(47,111,237,.14)";
        button.style.backgroundColor = "var(--trellis-surface-inset,#eef4ff)"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        button.style.color = "#1f4fbf";
        planButtonFlashTimersByModuleId.set(moduleId, setTimeout(function () {
            button.style.boxShadow = "";
            button.style.backgroundColor = "";
            button.style.color = "";
            planButtonFlashTimersByModuleId.delete(moduleId);
        }, Math.max(500, Number(durationMs) || 2000)));
    } // CHANGE

    function getViewportToolbarContainer() {
        return graph && graph.container;
    }

    function getViewportToolbarHost() {
        return ensureGraphBodyControlLayer();
    }

    function ensureViewportToolbarHost() {
        const host = getViewportToolbarHost();
        return host;
    }

    function ensureGraphBodyControlLayer() {
        const container = getViewportToolbarContainer();
        if (!container || !document.body) return null;
        try {
            if (window.getComputedStyle && window.getComputedStyle(container).position === "static") container.style.position = "relative";
        } catch (_) { }
        let layer = document.body.querySelector(".trellis-body-control-layer");
        if (!layer) {
            layer = document.createElement("div");
            layer.className = GRAPH_OVERLAY_LAYER_CLASS.control;
            layer.style.cssText = "position:fixed;left:0;top:0;width:0;height:0;overflow:visible;pointer-events:none;z-index:" + GRAPH_OVERLAY_Z.CONTROL + ";";
            document.body.appendChild(layer);
        }
        return layer;
    }

    function viewportToolbarWidth(host) {
        if (!host) return 0;
        const rect = host.getBoundingClientRect ? host.getBoundingClientRect() : null;
        if (rect && rect.width) return rect.width;
        return host.clientWidth || 0;
    }

    function getToolbarYear(moduleCell) {
        const moduleYear = getModuleCurrentYear(moduleCell);
        return isValidYear(moduleYear) ? moduleYear : new Date().getFullYear();
    }

    function setToolbarYear(moduleCell, year) {
        const y = toInt(year, NaN);
        if (!moduleCell || !isGardenModule(moduleCell) || !isValidYear(y)) return;
        applyYearVisibilityToModule(moduleCell, y);
    }

    function plainTextLabel(raw, fallback) {
        const value = String(raw == null ? "" : raw);
        if (document && document.createElement) {
            const holder = document.createElement("template"); // CHANGE: parse in an inert template.
            holder.innerHTML = value; // CHANGE
            const text = String(window.TrellisContentPolicy ? window.TrellisContentPolicy.plainText(value) : holder.content.textContent || "").replace(/\s+/g, " ").trim();
            if (text) return text;
        }
        const stripped = value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
        return stripped || fallback || "";
    }

    function gardenLabel(moduleCell) {
        const clusters = graph.__trellisModules && graph.__trellisModules.clusters; // NEW
        if (clusters) return clusters.gardenLabel(moduleCell) || "Garden Module"; // NEW: use indexed labels rather than repeatedly parsing HTML during sorting.
        const raw = getCellAttr(moduleCell, "label", "") || (typeof (moduleCell && moduleCell.value) === "string" ? moduleCell.value : "");
        return plainTextLabel(raw, "Garden Module") || cellId(moduleCell) || "Garden Module";
    }

    function allModelCells() {
        const root = model.getRoot && model.getRoot();
        const fromMap = model.cells ? Object.values(model.cells) : [];
        if (fromMap.length) return fromMap;
        return getDescendants(root);
    }

    function collectGardenModules() {
        const clusters = graph.__trellisModules && graph.__trellisModules.clusters; // NEW
        if (clusters) return clusters.listGardens(); // NEW: the controller maintains the current page's garden index.
        const seen = new Set();
        const gardens = [];
        for (const cell of allModelCells()) {
            const id = cellId(cell);
            if (!id || seen.has(id) || !isGardenModule(cell)) continue;
            seen.add(id);
            gardens.push(cell);
        }
        return gardens;
    }

    function linkIdSet(cell) {
        return new Set(String(getCellAttr(cell, "linkedTo", "") || "").split(",").map(function (part) { return part.trim(); }).filter(Boolean));
    }

    function linkedGardenModulesForCompanion(moduleCell) {
        if (!moduleCell) return [];
        const ids = linkIdSet(moduleCell);
        const typedGardenId = getCellAttr(moduleCell, "trellis_garden_module_id", "") || getCellAttr(moduleCell, "roadmap_garden_module_id", ""); // CHANGE: Roadmap companions store their linked garden under a roadmap-specific key.
        if (typedGardenId) ids.add(typedGardenId);
        const seen = new Set();
        const gardens = [];
        ids.forEach(function (id) {
            const garden = id && model.getCell ? model.getCell(id) : null;
            const gardenId = cellId(garden);
            if (!gardenId || seen.has(gardenId) || !isGardenModule(garden)) return;
            seen.add(gardenId);
            gardens.push(garden);
        });
        return sortGardensForPicker(gardens);
    }

    function resolvedGardenCandidatesForCell(cell) {
        const moduleCell = isGardenModule(cell) ? cell : findGardenModuleAncestor(graph, cell);
        if (moduleCell) return [moduleCell];
        const taskModule = isTaskModule(cell) ? cell : findTaskModuleAncestor(graph, cell);
        if (taskModule) return linkedGardenModulesForCompanion(taskModule);
        const teamModule = isTeamModule(cell) ? cell : findTeamModuleAncestor(graph, cell);
        if (teamModule) return linkedGardenModulesForCompanion(teamModule);
        const roadmapModule = isRoadmapModule(cell) ? cell : findRoadmapModuleAncestor(graph, cell); // NEW
        if (roadmapModule) return linkedGardenModulesForCompanion(roadmapModule); // NEW
        return [];
    }

    function selectedCellsForDashboard() {
        const selected = graph.getSelectionCells ? (graph.getSelectionCells() || []) : [graph.getSelectionCell && graph.getSelectionCell()].filter(Boolean);
        return selected.filter(Boolean);
    }

    function uniqueGardenList(gardens) {
        const seen = new Set();
        const out = [];
        for (const garden of (gardens || [])) {
            const id = cellId(garden);
            if (!id || seen.has(id) || !isGardenModule(garden)) continue;
            seen.add(id);
            out.push(garden);
        }
        return out;
    }

    function collectLinkedTaskBoardCards(moduleCell) {
        const api = taskManagerApi();
        if (!api || typeof api.listBoardsForGarden !== "function") return []; // NEW: task year filtering is best-effort when the task manager is unavailable
        const cards = [];
        const seen = new Set();
        (api.listBoardsForGarden(moduleCell) || []).forEach(function (board) {
            getDescendants(board).forEach(function (cell) {
                const id = cellId(cell);
                if (!isKanbanCard(cell) || (id && seen.has(id))) return;
                if (id) seen.add(id);
                cards.push(cell);
            });
        });
        return cards;
    }

    /** Garden navigation uses names only; stable sorting retains document order for ties. */ // CHANGE
    function sortGardensForPicker(gardens) { // CHANGE
        return uniqueGardenList(gardens).sort((left, right) => gardenLabel(left).localeCompare(gardenLabel(right))); // CHANGE
    } // CHANGE

    graph.__trellisGardenDashboard = Object.assign(graph.__trellisGardenDashboard || {}, { // CHANGE: expose garden data export to the File menu.
        resolveContext: resolveDashboardToolbarContext,
        selectDiagramGarden,
        canExportGardenData: () => !!resolveGardenDataExportModule(), // NEW
        exportGardenData // NEW
    });
    function resolveDashboardToolbarContext() {
        const spatial = graph.__trellisGeographic; // NEW
        if (spatial?.active()) { // NEW: do not silently target the only garden on the page during overview.
            const moduleCell = spatial.focused?.() || null, allGardens = spatial.currentGardens(); // NEW
            return { moduleCell, candidates: allGardens, allGardens, reason: moduleCell ? "selected" : "none" }; // NEW
        } // NEW
        const allGardens = sortGardensForPicker(collectGardenModules());
        if (allGardens.length === 1) return { moduleCell: allGardens[0], candidates: allGardens, allGardens, reason: "sole" }; // NEW: the current page's only garden needs no selection.
        const selected = selectedCellsForDashboard();
        if (!selected.length) return { moduleCell: null, candidates: allGardens, allGardens, reason: "none" };

        const resolved = [];
        const ambiguous = [];
        for (const cell of selected) {
            const candidates = resolvedGardenCandidatesForCell(cell);
            if (candidates.length === 1) resolved.push(candidates[0]);
            else if (candidates.length > 1) ambiguous.push(candidates);
            else return { moduleCell: null, candidates: allGardens, allGardens, reason: "unrelated" };
        }

        if (ambiguous.length) {
            const filtered = ambiguous.length === 1 ? ambiguous[0] : allGardens;
            return { moduleCell: null, candidates: sortGardensForPicker(filtered), allGardens, reason: "ambiguous" };
        }

        const unique = uniqueGardenList(resolved);
        if (unique.length === 1) return { moduleCell: unique[0], candidates: allGardens, allGardens, reason: "selected" };
        return { moduleCell: null, candidates: allGardens, allGardens, reason: "mixed" };
    }

    /** Resolve fresh scope for File menu rendering and activation. */ // NEW
    function resolveGardenDataExportModule() { // NEW
        if (dashboardDisposed || !dashboardDiagramIsOpen()) return null;
        const { moduleCell } = resolveDashboardToolbarContext();
        if (!moduleCell) return null;
        const workspace = getActiveWorkspaceForSelection(moduleCell);
        return !workspace || workspace === "garden" ? moduleCell : null;
    }

    function exportGardenData() { // NEW
        const moduleCell = resolveGardenDataExportModule();
        if (!moduleCell) return;
        const year = getToolbarYear(moduleCell);
        const metrics = computeModuleMetrics(moduleCell, year);
        const safeName = String(metrics.moduleName || "garden").replace(/[^\w\-]+/g, "_").slice(0, 60);
        downloadCsv(`${safeName}_${year}_dashboard.csv`, buildDashboardCsvSingleTable(metrics, year));
    }

    function selectedGardenModuleForToolbar() {
        return resolveDashboardToolbarContext().moduleCell;
    }

    function modulesApi() {
        return graph && graph.__trellisModules; // NEW: workspace switching repairs companion modules through the existing Modules API
    }

    function localStorageSafe() {
        try { return typeof window !== "undefined" && window.localStorage ? window.localStorage : null; } catch (_) { return null; } // NEW: local workspace memory must fail closed
    }

    function workspaceUserScopeKey() {
        const users = window.Trellis && window.Trellis.users;
        const current = users && typeof users.getCurrentUser === "function" ? users.getCurrentUser() : null;
        return current && current.id ? "user:" + current.id : "shared"; // NEW: shared fallback keeps preferences useful without login
    }

    function currentDashboardPageKey() {
        const page = ui && ui.currentPage;
        const pageId = page && typeof page.getId === "function" ? page.getId() : (page && page.id);
        return String(pageId || "default-page"); // NEW: single-page diagrams still get a stable page bucket.
    }

    function diagramPreferenceKey(create) {
        const users = window.Trellis && window.Trellis.users;
        if (!users || typeof users.getDiagramKey !== "function") return ""; // NEW: persistent memory depends on Trellis Users.
        return String(users.getDiagramKey({ create: !!create }) || ""); // NEW: reuse the shared hidden diagram id contract.
    }

    function lastGardenPreferenceKey(create) {
        const diagramKey = diagramPreferenceKey(create);
        if (!diagramKey) return "";
        return LAST_GARDEN_STORAGE_PREFIX + ":" + diagramKey + ":" + currentDashboardPageKey() + ":" + workspaceUserScopeKey(); // NEW
    }

    function loadRememberedGardenId() { return String(window.TrellisPreferences.install(ui).bucket('dashboard', [], {windowLocal:true}).read('garden','') || ''); } // CHANGE
    function saveRememberedGardenId(moduleCell) { if (cellId(moduleCell)) window.TrellisPreferences.install(ui).bucket('dashboard', [], {windowLocal:true}).patch({garden:cellId(moduleCell)}); } // CHANGE
    function clearRememberedGardenId() { window.TrellisPreferences.install(ui).bucket('dashboard', [], {windowLocal:true}).patch({garden:''}); } // CHANGE

    function rememberedGardenModuleForStartup() {
        const id = loadRememberedGardenId();
        if (!id || !model.getCell) return null;
        const moduleCell = model.getCell(id);
        if (moduleCell && isGardenModule(moduleCell)) return moduleCell;
        clearRememberedGardenId(); // NEW: stale ids should not block normal startup fallback.
        return null;
    }

    function saveResolvedGardenSelection(context) {
        if (context && context.moduleCell) saveRememberedGardenId(context.moduleCell); // NEW: only unambiguous garden contexts update startup memory.
    }

    function taskBoardPreferenceKey(moduleCell) { return window.TrellisPreferences.install(ui).bucket('dashboard', [cellId(moduleCell)], { cell: moduleCell, windowLocal: true }).key('board'); } // CHANGE

    function loadRememberedTaskBoardId(moduleCell) { return String(window.TrellisPreferences.install(ui).bucket('dashboard', [cellId(moduleCell)], { cell: moduleCell, windowLocal: true }).read('board', '') || ''); } // CHANGE

    function saveRememberedTaskBoardId(moduleCell, boardId) { window.TrellisPreferences.install(ui).bucket('dashboard', [cellId(moduleCell)], { cell: moduleCell, windowLocal: true }).patch({ board: String(boardId || '') }); } // CHANGE

    function getSelectedWorkspaceForCell(cell) {
        if (!cell) return null;
        if (isGardenModule(cell) || findGardenModuleAncestor(graph, cell)) return "garden"; // NEW
        if (isTaskModule(cell) || findTaskModuleAncestor(graph, cell)) return "tasks"; // NEW
        if (isTeamModule(cell) || findTeamModuleAncestor(graph, cell)) return "team"; // NEW
        if (isRoadmapModule(cell) || findRoadmapModuleAncestor(graph, cell)) return "roadmap"; // NEW
        return null;
    }

    function getActiveWorkspaceForSelection(moduleCell) { // CHANGE: workspace state belongs to the active garden.
        const selected = selectedCellsForDashboard();
        if (!selected.length) return null;
        const workspaces = new Set();
        selected.forEach(function (cell) {
            if (!resolvedGardenCandidatesForCell(cell).includes(moduleCell)) return; // NEW: unrelated companions cannot disable the default garden's tools.
            const workspace = getSelectedWorkspaceForCell(cell);
            if (workspace) workspaces.add(workspace);
        });
        return workspaces.size === 1 ? Array.from(workspaces)[0] : null; // NEW: mixed selections do not claim an active workspace
    }

    function selectedTaskBoardIdForSelection() {
        const selected = selectedCellsForDashboard();
        if (!selected.length) return "";
        let selectedBoardId = "";
        for (const cell of selected) {
            const board = findTaskBoardAncestor(cell);
            const id = cellId(board);
            if (!id) return ""; // NEW: strict sync requires every selected item to resolve to a board
            if (selectedBoardId && selectedBoardId !== id) return ""; // NEW: mixed-board selections leave the chooser on remembered/current fallback
            selectedBoardId = id;
        }
        return selectedBoardId; // NEW
    }

    function cellBoundsInModel(cell) {
        const state = graph.view && graph.view.getState ? graph.view.getState(cell) : null;
        if (state && Number.isFinite(Number(state.x)) && Number.isFinite(Number(state.y))) {
            const scale = Number(graph.view && graph.view.scale) || 1;
            const translate = graph.view && graph.view.translate ? graph.view.translate : { x: 0, y: 0 };
            return {
                x: Number(state.x) / scale - (Number(translate.x) || 0),
                y: Number(state.y) / scale - (Number(translate.y) || 0),
                width: Math.max(0, (Number(state.width) || 0) / scale),
                height: Math.max(0, (Number(state.height) || 0) / scale)
            };
        }

        const geo = cell && model.getGeometry ? model.getGeometry(cell) : null;
        if (!geo) return null;
        let x = Number(geo.x) || 0;
        let y = Number(geo.y) || 0;
        const shift = graph.__trellisLocalView?.moduleLayout?.displacement(cell);
        if (shift) { x += shift.x; y += shift.y; }
        let parent = model.getParent ? model.getParent(cell) : cell && cell.parent;
        while (parent) {
            const parentGeo = model.getGeometry ? model.getGeometry(parent) : null;
            if (parentGeo) {
                x += Number(parentGeo.x) || 0;
                y += Number(parentGeo.y) || 0;
            }
            parent = model.getParent ? model.getParent(parent) : parent.parent;
        }
        return {
            x,
            y,
            width: Math.max(0, Number(geo.width) || 0),
            height: Math.max(0, Number(geo.height) || 0)
        };
    }

    function zoomGardenToViewport(moduleCell) {
        const bounds = cellBoundsInModel(moduleCell);
        const host = getViewportToolbarContainer();
        if (!bounds || !host || typeof graph.fitWindow !== "function") {
            if (graph.scrollCellToVisible) graph.scrollCellToVisible(moduleCell, true);
            return;
        }
        graph.fitWindow(bounds, 48);
        setTimeout(function () {
            if (!graph.__trellisGeographic?.active() && graph.view && Number(graph.view.scale) > 1 && graph.zoomTo) graph.zoomTo(1);
        }, 0);
    }

    function selectAndZoomToGarden(moduleCell) {
        if (!moduleCell || !isGardenModule(moduleCell)) return;
        const spatial = graph.__trellisGeographic;
        if (spatial?.active() || spatial?.returnView?.()) return spatial.openGarden(moduleCell, () => selectDiagramGarden(moduleCell));
        return selectDiagramGarden(moduleCell);
    }

    function selectDiagramGarden(moduleCell) {
        const clusters = graph.__trellisModules?.clusters;
        if (clusters?.focusGarden) {
            if (!clusters.focusGarden(moduleCell)) return null;
        } else clusters?.revealCell(moduleCell);
        if (graph.setSelectionCell) graph.setSelectionCell(moduleCell);
        zoomGardenToViewport(moduleCell);
        return moduleCell;
    }

    function fitCellToViewport(cell) {
        if (!cell) return;
        const bounds = cellBoundsInModel(cell);
        if (bounds && typeof graph.fitWindow === "function") {
            graph.fitWindow(bounds, 48); // NEW: shared workspace navigation fits nested companion modules and boards
        } else if (graph.scrollCellToVisible) {
            graph.scrollCellToVisible(cell, true);
        }
        setTimeout(function () {
            if (!graph.__trellisGeographic?.active() && graph.view && Number(graph.view.scale) > 1 && graph.zoomTo) graph.zoomTo(1);
        }, 0);
    }

    function selectAndFitWorkspaceCell(cell) {
        if (!cell) return;
        graph.__trellisModules?.clusters?.revealCell(cell); // NEW
        if (graph.setSelectionCell) graph.setSelectionCell(cell); // NEW
        fitCellToViewport(cell);
    }

    function visualBoundsForPulse(cell) {
        const state = graph.view && graph.view.getState ? graph.view.getState(cell) : null;
        const node = state && state.shape && state.shape.node ? state.shape.node : null;
        if (!node || !node.getBoundingClientRect) return null;
        const rect = node.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return null;
        return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }; // NEW
    }

    function pulseWorkspaceDestination(cell) {
        const host = ensureViewportToolbarHost();
        const bounds = visualBoundsForPulse(cell);
        if (!host || !bounds || !document || !document.createElement) return;
        const pulse = document.createElement("div");
        pulse.className = "trellis-garden-workspace-destination-pulse";
        pulse.style.cssText = "position:fixed;left:" + Math.round(bounds.left - 5) + "px;top:" + Math.round(bounds.top - 5) + "px;width:" + Math.round(bounds.width + 10) + "px;height:" + Math.round(bounds.height + 10) + "px;box-sizing:border-box;border:3px solid var(--trellis-blue-border,#2563eb);border-radius:8px;box-shadow:0 0 0 4px rgba(37,99,235,.16);pointer-events:none;opacity:1;transition:opacity .45s ease;z-index:" + GRAPH_OVERLAY_Z.ANNOTATION + ";"; // NEW
        host.appendChild(pulse);
        setTimeout(function () { pulse.style.opacity = "0"; }, 650);
        setTimeout(function () { if (pulse.parentNode) pulse.parentNode.removeChild(pulse); }, 1150);
    }

    function visibleViewportGardenInsertPoint() {
        const moduleBounds = { width: DEFAULT_MODULE_WIDTH, height: DEFAULT_MODULE_HEIGHT };
        if (graph.getCenterInsertPoint) return graph.getCenterInsertPoint(moduleBounds);
        const host = getViewportToolbarContainer();
        const view = graph.view || {};
        const scale = Number(view.scale) > 0 ? Number(view.scale) : 1;
        const translate = view.translate || { x: 0, y: 0 };
        const scrollLeft = host && Number(host.scrollLeft) || 0;
        const scrollTop = host && Number(host.scrollTop) || 0;
        const width = host && (Number(host.clientWidth) || 0) || 0;
        const height = host && (Number(host.clientHeight) || 0) || 0;
        return {
            x: (scrollLeft + width / 2) / scale - (Number(translate.x) || 0) - moduleBounds.width / 2,
            y: (scrollTop + height / 2) / scale - (Number(translate.y) || 0) - moduleBounds.height / 2
        };
    }

    function createGardenFromDashboard() {
        if (graph.__trellisGeographic?.active()) return graph.__trellisGeographic.createModule('garden');
        return graph.__trellisSettings?.createGarden(visibleViewportGardenInsertPoint());
    }

    function runStartupGardenFocusOnce() {
        startupFocusTimer = null; if (dashboardDisposed) return; // CHANGE: a callback already dequeued when disposal starts must also stop.
        if (!dashboardDiagramIsOpen()) return;
        if (startupGardenFocusDone) return;
        startupGardenFocusDone = true;
        const clusters = graph.__trellisModules && graph.__trellisModules.clusters; // NEW
        if (clusters) { // CHANGE: cluster navigation shares the normal startup garden fallback.
            const selected = resolveDashboardToolbarContext().moduleCell; // NEW
            const focus = clusters.resolveFocus(selected || rememberedGardenModuleForStartup()); // CHANGE
            if (focus) { if (isGardenModule(focus)) selectAndZoomToGarden(focus); else selectAndFitWorkspaceCell(focus); } // NEW
            return; // NEW
        } // NEW
        const context = resolveDashboardToolbarContext();
        if (context.moduleCell) {
            saveResolvedGardenSelection(context); // NEW: restored garden-related selection becomes the latest garden.
            selectAndZoomToGarden(context.moduleCell);
            return;
        }
        const remembered = rememberedGardenModuleForStartup();
        if (remembered) {
            selectAndZoomToGarden(remembered);
            return;
        }
        const gardens = collectGardenModules();
        if (gardens.length !== 1) return;
        selectAndZoomToGarden(gardens[0]);
    }

    function scheduleStartupGardenFocus() {
        if (dashboardDisposed || !dashboardDiagramIsOpen()) return; // CHANGE
        clearTimeout(startupFocusTimer); startupFocusTimer = setTimeout(runStartupGardenFocusOnce, 0); // CHANGE
    }

    /** Match every search word against garden names, including unrendered gardens. */ // CHANGE
    function matchingGardensForPicker(gardens, searchText) { // CHANGE
        const words = String(searchText || "").trim().toLocaleLowerCase().split(/\s+/).filter(Boolean); // CHANGE
        return sortGardensForPicker(gardens).filter(garden => words.every(word => gardenLabel(garden).toLocaleLowerCase().includes(word))); // CHANGE
    } // CHANGE

    function closeGardenPicker(entry) {
        gardenPickerOpen = false; // CHANGE: cleanup also cancels deferred focus and capture listeners.
        entry?.gardenPickerCleanup?.(); // NEW
        entry?.gardenPickerBtn?.setAttribute('aria-expanded', 'false'); // NEW
        if (entry && entry.gardenPickerPopover) {
            entry.gardenPickerPopover.remove();
            entry.gardenPickerPopover = null;
        }
    }

    /** Both dropdowns belong to this toolbar and must not survive navigation or disposal. */ // NEW
    function closeDashboardDropdowns() { // NEW
        closeGardenPicker(viewportToolbar); window.TrellisInventories?.closeMenu?.(viewportToolbar?.equipmentBtn); // NEW
        window.Trellis?.sharing?.closeSyncPopover?.(); // NEW: hiding or retiring the toolbar also retires its detached status surface.
    } // NEW

    function renderGardenPickerPopover(entry, context) {
        if (!entry || !entry.gardenPickerWrap) return;
        entry.gardenPickerCleanup?.(); // NEW: a search rerender replaces the old listener/focus lifecycle.
        if (entry.gardenPickerPopover) entry.gardenPickerPopover.remove();
        if (!gardenPickerOpen) { closeGardenPicker(entry); return; } // CHANGE: trigger toggles share dismissal and accessibility cleanup.

        const popover = document.createElement("div");
        popover.className = "trellis-garden-dashboard-picker-popover";
        popover.classList.add('trellis-surfaces'); // NEW: detached picker shares the personal dialog palette.
        popover.style.cssText = "position:absolute;left:0;top:calc(100% + 4px);width:280px;max-height:320px;overflow:auto;background:var(--trellis-surface-base,#fff);border:1px solid var(--trellis-control-border,#9ca3af);border-radius:6px;box-shadow:0 8px 20px rgba(0,0,0,.18);padding:8px;box-sizing:border-box;z-index:" + GRAPH_OVERLAY_Z.CONTROL_TOP + ";"; // CHANGE: shared dialog colors retain original fallbacks outside panels.

        const clusters = graph.__trellisModules && graph.__trellisModules.clusters; // NEW
        const search = document.createElement("input");
        search.type = "search";
        search.className = "trellis-garden-dashboard-garden-search";
        search.placeholder = "Search gardens"; // CHANGE
        search.setAttribute("aria-label", "Search gardens"); // CHANGE
        search.value = gardenPickerSearchText;
        search.style.cssText = "box-sizing:border-box;width:100%;height:26px;margin-bottom:6px;padding:4px 6px;border:1px solid var(--trellis-control-border,#9ca3af);border-radius:4px;font:12px Arial,sans-serif;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        search.addEventListener("input", function () {
            gardenPickerSearchText = search.value || "";
            gardenPickerPage = 0; // NEW
            renderGardenPickerPopover(entry, lastToolbarContext || context || {});
        });
        popover.appendChild(search);

        const candidates = clusters ? clusters.listGardens() : (context && context.candidates) || []; // CHANGE: list all active-page gardens regardless of city or rendered neighborhood.
        const matches = matchingGardensForPicker(candidates, gardenPickerSearchText); // CHANGE
        gardenPickerPage = Math.min(gardenPickerPage, Math.max(0, Math.ceil(matches.length / 100) - 1)); // NEW
        const visibleIds = new Set(matches.slice(gardenPickerPage * 100, (gardenPickerPage + 1) * 100).map(cellId)); // NEW
        if (!matches.length) { // CHANGE
            const empty = document.createElement("div");
            empty.className = "trellis-garden-dashboard-picker-empty";
            empty.textContent = "No gardens match the current search.";
            empty.style.cssText = "padding:8px 4px;color:var(--trellis-surface-muted,#6b7280);font:12px Arial,sans-serif;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            popover.appendChild(empty);
        }

        matches.filter(garden => visibleIds.has(cellId(garden))).forEach(function (garden) { // CHANGE: keep picker DOM bounded even for thousands of matches.
            const row = document.createElement("button");
            row.dataset.trellisButtonException = 'picker'; // CHANGE: preserve the documented picker control geometry.
            row.type = "button";
            row.className = "trellis-garden-dashboard-picker-row";
            row.textContent = gardenLabel(garden);
            row.title = "Select garden: " + gardenLabel(garden); // CHANGE
            row.setAttribute("data-garden-cell-id", cellId(garden));
            row.style.cssText = "display:block;width:100%;text-align:left;border:0;background:var(--trellis-surface-base,#fff);border-radius:4px;padding:6px 7px;cursor:pointer;font:12px Arial,sans-serif;color:var(--trellis-surface-ink,#111827);"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            row.addEventListener("mouseenter", function () { row.style.background = "var(--trellis-blue-soft,#eff6ff)"; }); // CHANGE: shared dialog colors retain original fallbacks outside panels.
            row.addEventListener("mouseleave", function () { row.style.background = "var(--trellis-surface-base,#fff)"; }); // CHANGE: shared dialog colors retain original fallbacks outside panels.
            row.addEventListener("click", function (ev) {
                ev.preventDefault();
                ev.stopPropagation();
                closeGardenPicker(entry);
                selectAndZoomToGarden(garden);
                scheduleViewportToolbarRefresh();
            });
            popover.appendChild(row);
        });

        if (matches.length > 100) { // NEW
            const paging = document.createElement("div"); // NEW
            paging.textContent = (gardenPickerPage * 100 + 1) + "–" + Math.min((gardenPickerPage + 1) * 100, matches.length) + " of " + matches.length + " gardens "; // NEW
            function pageButton(label, delta, disabled) { // NEW
                const button = document.createElement("button"); button.type = "button"; button.textContent = label; button.disabled = disabled; // NEW
                window.Trellis?.ui?.applyButtonStyle?.(button, "open", { compact: true }); // CHANGE: shared pagination.
                button.addEventListener("click", () => { gardenPickerPage += delta; renderGardenPickerPopover(entry, context); }); paging.appendChild(button); // NEW
            } // NEW
            pageButton("Previous", -1, gardenPickerPage === 0); // NEW
            pageButton("Next", 1, (gardenPickerPage + 1) * 100 >= matches.length); // NEW
            popover.appendChild(paging); // NEW
        } // NEW

        entry.gardenPickerWrap.appendChild(popover);
        entry.gardenPickerPopover = popover;
        entry.gardenPickerBtn.setAttribute('aria-expanded', 'true'); // NEW
        const popupController = window.TrellisPopup?.create({ element: popover, owner: entry.gardenPickerWrap, anchor: entry.gardenPickerBtn, boundary: graph.container, requestClose(reason) { closeGardenPicker(entry); if (reason === 'escape') entry.gardenPickerBtn.focus(); } }); // NEW
        const outside = event => { if (!entry.gardenPickerWrap.contains(event.target)) closeGardenPicker(entry); }; // NEW: wrapper includes the trigger and every trigger descendant.
        const escape = event => { if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); closeGardenPicker(entry); if (entry.gardenPickerBtn.isConnected) entry.gardenPickerBtn.focus(); } }; // NEW
        if (popupController) popupController.open(); else { document.addEventListener('pointerdown', outside, true); document.addEventListener('focusin', outside, true); document.addEventListener('keydown', escape, true); } // CHANGE
        const focusTimer = setTimeout(function () { if (gardenPickerOpen && entry.gardenPickerPopover === popover && popover.isConnected) search.focus(); }, 0); // CHANGE: a dismissed or replaced picker cannot reclaim focus.
        entry.gardenPickerCleanup = () => { // NEW
            popupController?.dispose(); clearTimeout(focusTimer); document.removeEventListener('pointerdown', outside, true); // CHANGE
             document.removeEventListener('focusin', outside, true); document.removeEventListener('keydown', escape, true); entry.gardenPickerCleanup = null; // NEW
        }; // NEW
    }

    function createToolbarButton(label, title, variant) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = label;
        btn.title = title || label;
        const semanticVariant = variant || "neutral";
        if (window.Trellis && window.Trellis.ui && typeof window.Trellis.ui.applyButtonStyle === "function") window.Trellis.ui.applyButtonStyle(btn, semanticVariant, { compact: true, padding: "0 8px" });
        const fallbackColors = { open: "#2563eb", add: "#188038", close: "#b91c1c", danger: "#b91c1c", neutral: "#777" }; // CHANGE
        const dangerFallback = semanticVariant === "danger"; // NEW
        btn.style.height = BTN_SIZE + "px";
        if (!btn.getAttribute("data-trellis-button-variant")) btn.style.border = "1px solid " + (fallbackColors[semanticVariant] || fallbackColors.neutral);
        btn.style.borderRadius = "6px";
        if (!btn.getAttribute("data-trellis-button-variant")) btn.style.background = dangerFallback ? "#b91c1c" : "var(--trellis-surface-base,#fff)"; // CHANGE
        if (!btn.getAttribute("data-trellis-button-variant")) btn.style.color = semanticVariant === "open" ? "var(--trellis-blue,#1d4ed8)" : (semanticVariant === "add" ? "var(--trellis-green,#166534)" : (semanticVariant === "close" ? "var(--trellis-red,#b91c1c)" : (dangerFallback ? "#fff" : "var(--trellis-surface-ink,#000)"))); // CHANGE
        btn.style.cursor = "pointer";
        btn.style.padding = "0 8px";
        btn.style.fontFamily = "Arial";
        btn.style.fontSize = "12px";
        btn.style.whiteSpace = "nowrap";
        btn.style.boxSizing = "border-box";
        if (!btn.getAttribute("data-trellis-button-variant")) btn.setAttribute("data-trellis-button-variant", semanticVariant);
        return btn;
    }

    function createYearButton(label, title) {
        const btn = createToolbarButton(label, title);
        btn.setAttribute("aria-label", title); // CHANGE: year arrows have explicit accessible names.
        btn.style.width = BTN_SIZE + "px";
        btn.style.padding = "0";
        return btn;
    }

    function createWorkspaceSegment(label, workspace) {
        const btn = createToolbarButton(label, "Open " + label + " workspace", "mode"); // CHANGE: workspace navigation shares the joined overlay toggle style.
        btn.classList.add('trellis-garden-workspace-segment', 'trellis-garden-workspace-' + workspace); // CHANGE: retain shared semantic classes.
        btn.setAttribute("data-workspace", workspace);
        btn.style.display = "inline-flex"; btn.style.alignItems = "center"; btn.style.gap = "6px"; btn.style.height = "auto"; // CHANGE: make room for an inline notification without changing shared segment geometry.
        applyWorkspaceSegmentState(btn, false, false); // CHANGE: initialize both shared and standalone hosts consistently.
        return btn;
    }

    function attachTaskWorkspaceBadge(btn) {
        const badge = document.createElement("span");
        badge.className = "trellis-garden-workspace-task-badge"; // CHANGE: unseen task count now belongs to the Tasks segment
        badge.style.cssText = "display:none;flex:0 0 auto;min-width:16px;height:16px;padding:0 4px;border-radius:8px;background:#dc2626;color:#fff;font:10px Arial,sans-serif;line-height:16px;text-align:center;box-sizing:border-box;"; // CHANGE: the notification stays inside Tasks, to the right of its label.
        btn.appendChild(badge);
        btn.__trellisTaskBadge = badge; // CHANGE: preserve existing badge update path on the new switcher segment
    }

    function createWorkspaceSwitcher() {
        const wrap = document.createElement("div");
        wrap.className = "trellis-garden-workspace-switcher trellis-mode-toggle"; // CHANGE: shared container owns borders, corners, and horizontal overflow.
        wrap.setAttribute("role", "group"); wrap.setAttribute("aria-label", "Workspace"); // CHANGE

        const gardenBtn = createWorkspaceSegment("Garden", "garden");
        const tasksBtn = createWorkspaceSegment("Tasks", "tasks");
        const teamBtn = createWorkspaceSegment("Team", "team");
        const roadmapBtn = createWorkspaceSegment("Roadmap", "roadmap"); // NEW
        attachTaskWorkspaceBadge(tasksBtn);
        wrap.appendChild(gardenBtn);
        wrap.appendChild(tasksBtn);
        wrap.appendChild(teamBtn);
        wrap.appendChild(roadmapBtn); // NEW
        return { wrap, gardenBtn, tasksBtn, teamBtn, roadmapBtn }; // CHANGE
    }

    function createTaskBoardSelect() {
        const select = document.createElement("select");
        select.className = "trellis-task-board-toolbar-selector";
        select.title = "Task Boards"; // CHANGE: visible value is the selected board; tooltip names the chooser
        select.setAttribute("aria-label", "Task Boards"); // NEW
        select.style.height = BTN_SIZE + "px";
        select.style.border = "1px solid var(--trellis-control-border,#777)"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        select.style.borderRadius = "6px";
        select.style.background = "var(--trellis-surface-base,#fff)"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        select.style.fontFamily = "Arial";
        select.style.fontSize = "12px";
        select.style.boxSizing = "border-box";
        select.style.maxWidth = "210px";
        ["mousedown", "mouseup", "click", "dblclick", "pointerdown", "pointerup"].forEach(function (type) { select.addEventListener(type, stopToolbarNativeControlEvent); }); // NEW: native selects must keep their default open behavior
        return select;
    }

    function isToolbarNativeControl(target) {
        const tag = target && target.tagName ? String(target.tagName).toUpperCase() : "";
        return tag === "SELECT" || tag === "OPTION" || tag === "INPUT" || tag === "TEXTAREA"; // NEW: form controls need browser-default pointer handling
    }

    function stopToolbarNativeControlEvent(evt) {
        if (evt && evt.stopPropagation) evt.stopPropagation(); // NEW: keep graph gestures out without preventing native control defaults
    }

    function taskManagerApi() {
        return graph && graph.__trellisTaskManager;
    }

    function taskBoardOptionLabel(boardSummary) {
        return String(boardSummary && boardSummary.name || "Kanban"); // CHANGE: the compact chooser displays only the selected board name
    }

    function taskBoardIdInList(boards, boardId) {
        const id = String(boardId || "");
        return !!id && (boards || []).some(function (board) { return cellId(board) === id; }); // NEW
    }

    function selectedTaskBoardIdForGarden(moduleCell, boards, fallbackValue, selectedBoardId) {
        if (taskBoardIdInList(boards, selectedBoardId)) return String(selectedBoardId || ""); // NEW: active board selection takes precedence over stored preference
        const remembered = loadRememberedTaskBoardId(moduleCell);
        if (taskBoardIdInList(boards, remembered)) return remembered; // NEW
        if (taskBoardIdInList(boards, fallbackValue)) return String(fallbackValue || "");
        return boards && boards.length ? cellId(boards[0]) : ""; // CHANGE: main board remains first/default
    }

    function applyWorkspaceSegmentState(btn, active, disabled) {
        if (!btn) return;
        btn.disabled = !!disabled;
        if (window.Trellis && window.Trellis.ui && typeof window.Trellis.ui.applyButtonStyle === "function") { // CHANGE: shared styles own semantic paint and interaction states.
            window.Trellis.ui.applyButtonStyle(btn, "mode", { compact: true, active: !!active }); // CHANGE
        } else { // CHANGE: isolated plugin hosts retain the reference appearance before shared UI installation.
            btn.setAttribute("data-trellis-button-variant", "mode"); btn.style.border = "0"; btn.style.borderRadius = "0"; btn.style.padding = "3px 6px"; // CHANGE
            btn.style.background = active ? "var(--trellis-teal-soft,#ecfeff)" : "var(--trellis-surface-base,#fff)"; // CHANGE
            btn.style.color = active ? "var(--trellis-teal,#155e75)" : "var(--trellis-surface-ink,#374151)"; btn.style.fontWeight = active ? "700" : ""; // CHANGE
            btn.style.opacity = disabled ? "0.55" : "1"; btn.style.cursor = disabled ? "not-allowed" : "pointer"; btn.style.outlineOffset = "-2px"; // CHANGE
        } // CHANGE
        btn.setAttribute("aria-pressed", active ? "true" : "false");
    }

    function ensureWorkspaceTaskModule(moduleCell) {
        const modules = modulesApi();
        if (!moduleCell || !modules || typeof modules.ensureGardenTaskModule !== "function") return null;
        const existing = modules.findExistingCompanionTask?.(moduleCell);
        const api = taskManagerApi();
        if (existing && cellId(existing) === getCellAttr(moduleCell, 'trellis_task_module_id', '') &&
            (!api?.listBoardsInTaskModule || api.listBoardsInTaskModule(existing).some(board => board.role === 'main'))) return existing;
        return modules.ensureGardenTaskModule(moduleCell, { createMainBoard: true }); // NEW: switcher repairs/creates missing Task companion on demand
    }

    function ensureWorkspaceTeamModule(moduleCell) {
        const modules = modulesApi();
        if (!moduleCell || !modules || typeof modules.ensureGardenTeamModule !== "function") return null;
        const existing = modules.findExistingCompanionTeam?.(moduleCell);
        if (existing && cellId(existing) === getCellAttr(moduleCell, 'trellis_team_module_id', '')) return existing;
        return modules.ensureGardenTeamModule(moduleCell);
    }

    function openToolbarTaskBoard(moduleCell, boardId) {
        return openGardenWorkspace(moduleCell, "tasks", boardId); // CHANGE: the Tasks workspace owns board opening
    }

    function openGardenWorkspace(moduleCell, workspace, boardId) {
        if (!moduleCell) return null;
        const spatial = graph.__trellisGeographic;
        if (workspace !== 'garden' && spatial?.inDiagram) {
            return spatial.inDiagram(() => {
                if (!model.contains(moduleCell) || graph.__trellisSharing?.isPendingCell?.(moduleCell))
                    throw new Error('Select the garden again when synchronization finishes.');
                graph.__trellisModules?.clusters?.revealCell(moduleCell);
                return showGardenWorkspace(moduleCell, workspace, boardId);
            });
        }
        return showGardenWorkspace(moduleCell, workspace, boardId);
    }

    function showGardenWorkspace(moduleCell, workspace, boardId) {
        if (workspace === "garden") {
            selectAndZoomToGarden(moduleCell);
            setTimeout(function () { pulseWorkspaceDestination(moduleCell); }, 0); // NEW
            renderViewportToolbar(moduleCell);
            return moduleCell;
        }
        if (workspace === "team") {
            const teamModule = ensureWorkspaceTeamModule(moduleCell);
            if (!teamModule || !model.contains(teamModule)) return null;
            selectAndFitWorkspaceCell(teamModule);
            setTimeout(function () { pulseWorkspaceDestination(teamModule); }, 0);
            renderViewportToolbar(moduleCell);
            return teamModule;
        }
        if (workspace === "roadmap") {
            const api = graph.__trellisRoadmapManager; // NEW
            if (!api || typeof api.openRoadmapForGarden !== "function") { // NEW
                if (ui.alert) ui.alert("Roadmap Manager is unavailable. Load the Roadmap plugin to open this Garden’s roadmap."); // NEW
                return null; // NEW
            }
            const roadmap = api.openRoadmapForGarden(moduleCell); // NEW
            if (roadmap) { // NEW
                setTimeout(function () { pulseWorkspaceDestination(roadmap); }, 0); // NEW
                renderViewportToolbar(moduleCell); // NEW
            }
            return roadmap || null; // NEW
        }
        if (workspace !== "tasks") return null;
        const taskModule = ensureWorkspaceTaskModule(moduleCell);
        if (!taskModule || !model.contains(taskModule)) return null;
        graph.__trellisModules?.clusters?.revealCell(taskModule);
        const api = taskManagerApi();
        if (!api || typeof api.openBoardForGarden !== "function") {
            selectAndFitWorkspaceCell(taskModule);
            setTimeout(function () { pulseWorkspaceDestination(taskModule); }, 0);
            return taskModule;
        }
        const year = getToolbarYear(moduleCell);
        const taskBoards = typeof api.listBoardsForGarden === "function" ? (api.listBoardsForGarden(moduleCell) || []) : [];
        const requestedBoardId = boardId || selectedTaskBoardIdForGarden(moduleCell, taskBoards, "");
        if (requestedBoardId) saveRememberedTaskBoardId(moduleCell, requestedBoardId); // CHANGE
        const openedBoard = api.openBoardForGarden(moduleCell, requestedBoardId, year);
        if (!openedBoard) return null;
        const openedBoardId = cellId(openedBoard);
        if (openedBoardId) saveRememberedTaskBoardId(moduleCell, openedBoardId); // CHANGE
        if (typeof api.setActiveDashboardContext === "function") api.setActiveDashboardContext(moduleCell, year);
        setTimeout(function () { pulseWorkspaceDestination(openedBoard || taskModule); }, 0); // NEW
        renderViewportToolbar(moduleCell);
        return openedBoard || taskModule || null;
    }

    function activeIrrigationModuleMatches(moduleCell) {
        const plannerApi = graph && graph.__trellisIrrigationPlanner;
        return !!(plannerApi && typeof plannerApi.isIrrigationModeActive === "function" && plannerApi.isIrrigationModeActive(moduleCell));
    }

    function applyToolbarActiveButtonState(btn, active) {
        if (!btn) return;
        if (window.Trellis && window.Trellis.ui && typeof window.Trellis.ui.applyButtonStyle === "function") window.Trellis.ui.applyButtonStyle(btn, "open", { compact: true, active: !!active }); // CHANGE: reuse the shared active open-button style
        btn.style.height = BTN_SIZE + "px"; // CHANGE: preserve dashboard toolbar sizing after shared restyling
        btn.style.padding = "0 8px"; // CHANGE: preserve dashboard toolbar spacing after shared restyling
        btn.style.background = active ? IRRIGATION_ACTIVE_BACKGROUND : "var(--trellis-surface-base,#fff)"; // CHANGE: fallback light-blue active fill
        btn.style.borderColor = "var(--trellis-blue-border,#2563eb)"; // CHANGE: keep active/inactive open-button border consistent
        btn.style.color = active ? IRRIGATION_ACTIVE_TEXT : "var(--trellis-blue,#1d4ed8)"; // CHANGE: fallback dark-blue active text
        btn.style.fontWeight = active ? "700" : ""; // CHANGE: match the active overlay-button emphasis
        btn.setAttribute("aria-pressed", active ? "true" : "false"); // CHANGE: expose irrigation mode state on the toggle button
    }

    function openIrrigationPlannerForModule(moduleCell) {
        if (!moduleCell) return;
        const plannerApi = graph && graph.__trellisIrrigationPlanner;
        if (!plannerApi || typeof plannerApi.openIrrigationMode !== "function") return;
        plannerApi.openIrrigationMode(moduleCell, { preserveViewport: true });
    }

    function toggleIrrigationPlannerForModule(moduleCell) {
        if (!moduleCell) return;
        const plannerApi = graph && graph.__trellisIrrigationPlanner;
        if (!plannerApi || typeof plannerApi.openIrrigationMode !== "function") return;
        if (typeof plannerApi.isIrrigationModeActive === "function" && plannerApi.isIrrigationModeActive(moduleCell) && typeof plannerApi.closeIrrigationMode === "function") {
            plannerApi.closeIrrigationMode();
            return;
        }
        plannerApi.openIrrigationMode(moduleCell, { preserveViewport: true });
    }

    function trellisUsersApi() {
        return window.Trellis && window.Trellis.users;
    }

    function selectedCellsForShare() {
        return graph.getSelectionCells ? (graph.getSelectionCells() || []) : [];
    }

    function shareSelectionState() {
        const users = trellisUsersApi();
        if (!users || typeof users.getEligibleShareScopes !== "function") return { ok: false, reason: "Trellis Users is unavailable." };
        const cells = selectedCellsForShare(), eligible = users.getEligibleShareScopes(cells); // CHANGE
        if (!eligible.ok || !users.isEnabled?.() || !users.isLoggedIn?.() || !users.canInviteScopes || ui.getCurrentFile?.()?.isModified?.()) return eligible; // CHANGE: setup and save-before-inviting remain reachable.
        const managed = window.Trellis?.sharing?.getInfo?.()?.managed; // CHANGE
        if (typeof managed !== 'boolean') return eligible; // CHANGE: opening Share still resolves registration before mutation.
        const permission = users.canInviteScopes(cells, { firstShare: !managed }); // CHANGE
        return permission.ok ? eligible : { ...eligible, ok: false, reason: permission.reason || 'You do not have permission to invite people to all selected areas.' }; // CHANGE
    }

    function incomingMessagesCount(moduleCell) {
        const users = trellisUsersApi();
        if (!users) return 0;
        const incoming = typeof users.incomingAccessRequestCount === "function" ? Math.max(0, Number(users.incomingAccessRequestCount({ scopeCell: moduleCell })) || 0) : 0;
        const unread = typeof users.unreadAccessMessageCount === "function" ? Math.max(0, Number(users.unreadAccessMessageCount({ scopeCell: moduleCell })) || 0) : 0;
        return incoming + unread;
    }

    function messagesButtonLabel(moduleCell) {
        const count = incomingMessagesCount(moduleCell);
        return count ? "Messages (" + count + ")" : "Messages";
    }

    function openToolbarMessagesDialog(moduleCell) {
        const users = trellisUsersApi();
        if (!users) { alertShareStatus("Trellis Users is unavailable."); return; }
        if (typeof users.openMessagesDialog === "function") { users.openMessagesDialog({ scopeCell: moduleCell }); return; }
        if (typeof users.showAccessUnavailable === "function" && (!users.isEnabled || !users.isEnabled() || !users.isLoggedIn || !users.isLoggedIn())) {
            users.showAccessUnavailable(); // CHANGE
            return;
        }
        alertShareStatus("Access messages are unavailable in this Trellis build.");
    }

    function setButtonDisabled(button, disabled, title) {
        if (!button) return;
        button.disabled = !!disabled;
        if (title !== undefined) button.title = title;
        button.style.opacity = disabled ? "0.45" : "1";
        button.style.cursor = disabled ? "not-allowed" : "pointer";
    }

    function renderWorkspaceSwitcher(entry, activeWorkspace, taskSummary) {
        if (!entry || !entry.workspaceWrap) return;
        entry.workspaceWrap.style.display = "inline-flex"; // NEW
        applyWorkspaceSegmentState(entry.workspaceGardenBtn, activeWorkspace === "garden", false);
        applyWorkspaceSegmentState(entry.workspaceTasksBtn, activeWorkspace === "tasks", false);
        applyWorkspaceSegmentState(entry.workspaceTeamBtn, activeWorkspace === "team", false);
        applyWorkspaceSegmentState(entry.workspaceRoadmapBtn, activeWorkspace === "roadmap", false); // NEW
        const badge = entry.workspaceTasksBtn && entry.workspaceTasksBtn.__trellisTaskBadge;
        const badgeTotal = taskSummary && !taskSummary.hidden ? (Number(taskSummary.total) || 0) : 0;
        if (badge) { badge.style.display = badgeTotal > 0 ? "" : "none"; badge.textContent = String(badgeTotal); badge.setAttribute("aria-label", badgeTotal + " unseen new " + (badgeTotal === 1 ? "task" : "tasks")); } // CHANGE: retain count semantics and describe the inline notification.
    }

    function alertShareStatus(message) {
        if (ui && typeof ui.alert === "function") ui.alert(String(message || ""));
        else window.alert(String(message || ""));
    }

    function closeShareDialog(dialog, returnFocus = true) { // CHANGE: delivery takes focus itself; cancellation restores the opener.
        if (!dialog) return; // CHANGE
        dialog.__trellisSharePreview?.dispose(); // CHANGE: release canvas preview before restoring focus.
        if (graph.__trellisShareInvitation === dialog) delete graph.__trellisShareInvitation; // CHANGE
        document.removeEventListener('focusin', dialog.__trellisContainFocus); // CHANGE
        if (dialog.parentNode) dialog.parentNode.removeChild(dialog); // CHANGE
        if (returnFocus && dialog.__trellisReturnFocus?.isConnected) dialog.__trellisReturnFocus.focus(); // CHANGE
    }

    /** Keep native form gestures inside the dialog and focus after editor restoration. */ // NEW
    function mountShareDialog(overlay, initialField, docked = false) { // CHANGE
        overlay.className = "trellis-garden-share-dialog"; // NEW
        overlay.classList.add('trellis-surfaces'); // NEW
        overlay.__trellisReturnFocus = document.activeElement; // CHANGE
        const box = overlay.firstElementChild; // CHANGE
        if (!docked) { // CHANGE: setup still uses the centered, scrollable dialog.
            overlay.style.padding = 'min(80px, 5vh) 16px 16px'; // CHANGE
            box.style.maxHeight = 'calc(100vh - min(80px, 5vh) - 16px)'; box.style.overflowY = 'auto'; // CHANGE
        } // CHANGE
        box.style.overflowWrap = 'anywhere'; // CHANGE
        box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); // CHANGE
        box.setAttribute('aria-label', box.firstElementChild.textContent); // CHANGE
        overlay.__trellisContainFocus = function (evt) { // CHANGE: saved-invitation recovery disables its fields, so focus the remaining action.
            if (!overlay.contains(evt.target) && !graph.__trellisQuickstart?.getCompanion(box)?.contains(evt.target) && overlay.isConnected) { // CHANGE
                const target = initialField.matches(':disabled') ? Array.from(box.querySelectorAll('button:not(:disabled)')).find(button => !button.closest('[hidden]')) : initialField; // CHANGE
                target?.focus(); // CHANGE
            } // CHANGE
        }; // CHANGE
        document.addEventListener('focusin', overlay.__trellisContainFocus); // CHANGE
        ["mousedown", "mouseup", "pointerdown", "pointerup", "touchstart", "touchend", "click", "dblclick", "keypress", "keyup"].forEach(function (type) { // NEW
            overlay.addEventListener(type, stopToolbarNativeControlEvent); // NEW: stop propagation, never cancel native input/select defaults.
        }); // NEW
        overlay.addEventListener("keydown", function (evt) { // NEW
            stopToolbarNativeControlEvent(evt); // NEW: typing and editing shortcuts must not reach graph handlers.
            if (evt.key === "Escape") closeShareDialog(overlay); // NEW
            if (evt.key === 'Tab') { // CHANGE: wrap the native tab order without intercepting radio arrow keys.
                const fields = Array.from(box.querySelectorAll('input, select, textarea, button, [tabindex="0"]')).filter(field => !field.matches(':disabled') && !field.closest('[hidden]') && (field.type !== 'radio' || field.checked)); // CHANGE
                const destination = evt.shiftKey && document.activeElement === fields[0] ? fields[fields.length - 1] : !evt.shiftKey && document.activeElement === fields[fields.length - 1] ? fields[0] : null; // CHANGE
                if (destination) { evt.preventDefault(); destination.focus(); } // CHANGE
            } // CHANGE
        }); // NEW
        document.body.appendChild(overlay); // NEW
        setTimeout(function () { // NEW: save/setup dialogs may have queued graph focus restoration.
            if (overlay.isConnected && initialField.isConnected) initialField.focus(); // NEW: cancellation must not steal focus later.
        }, 0); // NEW
    } // NEW

    /** Dock inside the graph viewport and return the remaining area in canvas pixels. */ // NEW
    function layoutShareInvitation(box, canvas) { // NEW
        const rect = canvas.getBoundingClientRect(); // NEW
        const width = canvas.clientWidth, height = canvas.clientHeight; // NEW
        const stacked = width < 720; // NEW
        const panelWidth = stacked ? width : 360, panelHeight = stacked ? Math.floor(height / 2) : height; // NEW
        Object.assign(box.style, { // NEW
            left: rect.left + canvas.clientLeft + width - panelWidth + 'px', // NEW
            top: rect.top + canvas.clientTop + height - panelHeight + 'px', // NEW
            width: panelWidth + 'px', height: panelHeight + 'px', // NEW
            borderRadius: stacked ? '8px 8px 0 0' : '8px 0 0 8px' // NEW
        }); // NEW
        return { width: stacked ? width : width - panelWidth, height: stacked ? height - panelHeight : height }; // NEW
    } // NEW

    /** Fit the captured bounds inside the visible part of the canvas without changing selection. */ // NEW
    function frameShareScopes(canvas, view, bounds, available) { // NEW
        const padding = Math.min(24, available.width / 4, available.height / 4); // NEW
        const scale = Math.min(1, (available.width - 2 * padding) / bounds.width, (available.height - 2 * padding) / bounds.height); // NEW
        if (!(scale > 0)) return false; // NEW
        const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2; // NEW
        if (mxUtils.hasScrollbars(canvas)) { // NEW: draw.io owns the translation when scrollbars are enabled.
            view.setScale(scale); // NEW
            canvas.scrollLeft = (x + view.translate.x) * scale - available.width / 2; // NEW
            canvas.scrollTop = (y + view.translate.y) * scale - available.height / 2; // NEW
        } else { // NEW
            view.scaleAndTranslate(scale, (canvas.scrollLeft + available.width / 2) / scale - x, (canvas.scrollTop + available.height / 2) / scale - y); // NEW
        } // NEW
        return true; // NEW
    } // NEW

    /** Present the invitation's captured areas using temporary graph view state. */ // NEW
    function createShareScopePreview(box, scopes, currentFile) { // NEW
        const canvas = graph.container, view = graph.view, graphModel = graph.getModel(); // NEW
        const page = ui.currentPage, root = view.currentRoot; // NEW
        const original = { scale: view.scale, x: view.translate.x, y: view.translate.y, left: canvas.scrollLeft, top: canvas.scrollTop }; // NEW
        const matchesContext = () => ui.getCurrentFile?.() === currentFile && ui.currentPage === page && view.currentRoot === root; // NEW
        const section = document.createElement('div'), heading = document.createElement('strong'), list = document.createElement('ul'); // NEW
        section.hidden = true; section.style.marginBottom = '12px'; heading.textContent = 'Applies to'; // NEW
        list.style.cssText = 'list-style:none;padding:0;margin:6px 0;display:grid;gap:6px;'; // NEW
        section.append(heading, list); // NEW
        let frameId = null, focusedId = null, movedViewport = false; // NEW
        const highlights = new Map(); // NEW
        const entries = scopes.map(scope => { // NEW
            const row = document.createElement('li'), title = 'Focus ' + scope.label + ' on canvas'; // NEW
            const button = createToolbarButton(scope.label, title), unavailable = document.createElement('span'); // NEW
            button.setAttribute('aria-label', title); // NEW
            button.style.cssText += ';max-width:100%;min-height:24px;height:auto;white-space:normal;text-align:left;'; // NEW
            unavailable.textContent = scope.label + ' · Unavailable in this view'; unavailable.hidden = true; // NEW
            button.addEventListener('click', () => { focusedId = scope.id; render(); }); // NEW
            row.append(button, unavailable); list.appendChild(row); // NEW
            return { id: scope.id, button, unavailable }; // NEW
        }); // NEW
        const showAll = entries.length > 1 ? createToolbarButton('Show all', 'Show all affected areas on canvas') : null; // NEW
        if (showAll) { // NEW
            showAll.addEventListener('click', () => { focusedId = null; render(); }); // NEW
            section.appendChild(showAll); // NEW
        } // NEW

        function restore() { // NEW
            for (const highlight of highlights.values()) highlight.destroy(); // NEW
            highlights.clear(); // NEW
            if (movedViewport && matchesContext()) { // NEW
                view.scaleAndTranslate(original.scale, original.x, original.y); // NEW
                // Preserve the same model-space origin if draw.io recalculates page padding after a resize. // NEW
                canvas.scrollLeft = original.left + (view.translate.x - original.x) * original.scale; // NEW
                canvas.scrollTop = original.top + (view.translate.y - original.y) * original.scale; // NEW
            } // NEW
            movedViewport = false; // NEW
        } // NEW

        function render() { // NEW
            if (!box.isConnected || !matchesContext()) return; // NEW
            const available = layoutShareInvitation(box, canvas); // NEW
            if (section.hidden) return; // NEW
            const visible = new Map(); // NEW
            for (const { id, button, unavailable } of entries) { // NEW
                const cell = graphModel.getCell(id), state = cell && view.getState(cell); // NEW
                const bounds = state && cellBoundsInModel(cell); // NEW
                const canFocus = bounds && bounds.width > 0 && bounds.height > 0; // NEW
                if (canFocus) visible.set(id, { cell, bounds }); // NEW
                else if (button === document.activeElement) (showAll || box.querySelector('input[type=radio]:checked'))?.focus({ preventScroll: true }); // NEW
                button.hidden = !canFocus; unavailable.hidden = !!canFocus; // NEW
            } // NEW
            if (focusedId != null && !visible.has(focusedId)) focusedId = null; // NEW
            for (const { id, button } of entries) button.setAttribute('aria-pressed', String(focusedId === id)); // NEW
            showAll?.setAttribute('aria-pressed', String(focusedId == null)); // NEW
            if (!visible.size) { restore(); return; } // NEW

            const framed = focusedId == null ? Array.from(visible.values()) : [visible.get(focusedId)]; // NEW
            const { x, y, width, height } = framed[0].bounds; // NEW
            const bounds = new mxRectangle(x, y, width, height); // NEW
            for (const area of framed.slice(1)) bounds.add(area.bounds); // NEW
            if (frameShareScopes(canvas, view, bounds, available)) movedViewport = true; // NEW

            for (const [id, highlight] of highlights) { // NEW
                if (!visible.has(id)) { highlight.destroy(); highlights.delete(id); } // NEW
            } // NEW
            for (const [id, { cell }] of visible) { // NEW
                if (!highlights.has(id)) {
                    const outline = new mxCellHighlight(graph, '#2563eb', 4);
                    graph.__trellisOverlayViewport?.highlight(outline);
                    highlights.set(id, outline);
                } // NEW
                highlights.get(id).highlight(view.getState(cell)); // NEW
            } // NEW
        } // NEW

        function scheduleRender() { // NEW
            if (frameId != null) return; // NEW
            frameId = window.requestAnimationFrame(() => { frameId = null; render(); }); // NEW
        } // NEW
        const observer = typeof window.ResizeObserver === 'function' ? new window.ResizeObserver(scheduleRender) : null; // NEW
        observer?.observe(canvas); // NEW
        window.addEventListener('resize', scheduleRender); // NEW
        graphModel.addListener('change', scheduleRender); // NEW: update rows if remote changes remove or hide areas.
        return { // NEW
            section, matchesContext, render, // NEW
            show(enabled) { // NEW
                section.hidden = !enabled; focusedId = null; // NEW
                if (enabled) render(); else restore(); // NEW
            }, // NEW
            dispose() { // NEW
                observer?.disconnect(); window.removeEventListener('resize', scheduleRender); graphModel.removeListener(scheduleRender); // NEW
                if (frameId != null) window.cancelAnimationFrame(frameId); // NEW
                restore(); // NEW
            } // NEW
        }; // NEW
    } // NEW

    /** Invite to the captured selected areas; Users derives and revalidates the chosen role's grant. */ // CHANGE
    function openShareInviteDialog(scopes, shareInfo, choices) { // CHANGE
        const users = trellisUsersApi();
        const overlay = document.createElement("div");
        overlay.style.cssText = 'position:fixed;inset:0;z-index:' + TRELLIS_DIALOG_Z + ';background:rgba(0,0,0,.12);'; // CHANGE: block canvas input while keeping the preview visible.
        const box = document.createElement("div");
        box.style.cssText = 'position:absolute;display:flex;flex-direction:column;overflow:hidden;background:var(--trellis-surface-base,#fff);color:var(--trellis-surface-ink,#111);border:1px solid var(--trellis-surface-border,#D1D5DB);box-shadow:0 6px 24px rgba(0,0,0,.22);font:13px Arial,sans-serif;box-sizing:border-box;'; // CHANGE
        const title = document.createElement("div");
        title.textContent = "Invite to garden project"; // CHANGE
        box.dataset.quickstartSurface = "share"; box.dataset.quickstartForm = "share-invite"; // CHANGE
        title.style.cssText = 'flex:none;font-weight:700;font-size:15px;padding:12px 14px 4px;'; // CHANGE
        const body = document.createElement('div'); // NEW
        body.className = 'trellis-invitation-body'; // NEW
        body.style.cssText = 'flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:6px 14px 0;'; // NEW
        const projectText = document.createElement('div'); // CHANGE
        const currentFile = ui.getCurrentFile?.(); // CHANGE
        const preview = createShareScopePreview(box, scopes, currentFile); // NEW
        overlay.__trellisSharePreview = preview; // NEW
        preview.section.setAttribute('data-trellis-quickstart', 'share-areas'); // NEW
        projectText.textContent = 'Garden project: ' + (currentFile?.__trellisDisplayName || currentFile?.getTitle?.() || currentFile?.fileObject?.name || 'Untitled garden project'); // CHANGE
        projectText.style.cssText = 'font-weight:700;margin-bottom:6px;line-height:18px;'; // CHANGE
        const emailLabel = document.createElement('label'); // CHANGE
        emailLabel.textContent = 'Recipient email'; emailLabel.style.cssText = 'display:block;font-weight:700;'; // CHANGE
        const email = document.createElement("input");
        email.type = "email";
        email.placeholder = "Recipient email";
        email.setAttribute("data-trellis-quickstart", "share-create"); // NEW
        box.__trellisQuickstartView = { validateGroup: id => id !== 'share-recipient' || !!email.value.trim() && email.checkValidity() };
        email.style.cssText = "box-sizing:border-box;width:100%;padding:6px 8px;border:1px solid var(--trellis-surface-border,#D1D5DB);border-radius:4px;font:13px Arial,sans-serif;margin-bottom:10px;"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        emailLabel.appendChild(email); // CHANGE: implicit native label avoids global input IDs.
        const roles = document.createElement('fieldset'); // CHANGE
        roles.style.cssText = 'border:0;padding:0;margin:0 0 10px;min-width:0;'; // CHANGE
        const legend = document.createElement('legend'); legend.textContent = 'Access role'; legend.style.cssText = 'font-weight:700;margin-bottom:6px;'; roles.appendChild(legend); // CHANGE
        // These are role descriptions only; Users remains the authority for capabilities. // CHANGE
        [ // CHANGE
            ['visitor', 'Visitor', 'View the garden project.'], // CHANGE
            ['gardener', 'Gardener', 'Create plantings and manage your own plantings and tasks in the selected areas.'], // CHANGE
            ['coordinator', 'Coordinator', 'Manage content and access in the selected areas.'] // CHANGE
        ].filter(([value]) => choices.roles.includes(value)).forEach(function ([value, name, description]) { // CHANGE
            const card = document.createElement('label'), input = document.createElement('input'), text = document.createElement('span'), heading = document.createElement('strong'), detail = document.createElement('span'); // CHANGE
            card.style.cssText = 'display:flex;align-items:flex-start;gap:8px;padding:8px;margin-bottom:6px;border:1px solid var(--trellis-surface-border,#D1D5DB);border-radius:4px;cursor:pointer;line-height:18px;'; // CHANGE
            input.type = 'radio'; input.name = 'trellis-invite-role'; input.value = value; input.checked = value === 'visitor'; input.style.flexShrink = '0'; // CHANGE
            heading.textContent = name; heading.style.display = 'block'; detail.textContent = description; detail.style.display = 'block'; // CHANGE
            text.appendChild(heading); text.appendChild(detail); card.appendChild(input); card.appendChild(text); roles.appendChild(card); // CHANGE
        }); // CHANGE
        roles.setAttribute('data-trellis-quickstart', 'share-role'); // NEW
        const coordination = document.createElement('div'); // CHANGE
        coordination.style.cssText = 'margin:4px 0 12px;line-height:18px;'; // CHANGE
        const optIn = document.createElement('input'), optInLabel = document.createElement('label'); // CHANGE
        optIn.type = 'checkbox'; // CHANGE
        optIn.setAttribute('data-trellis-quickstart', 'share-coordination'); // NEW
        optInLabel.append(optIn, document.createTextNode(' Allow this person’s computer to support sharing')); // CHANGE // CHANGE: plain-language UI.
        const coordinationNote = document.createElement('span'); // CHANGE
        coordinationNote.setAttribute('role', 'status'); // CHANGE
        coordination.append(optInLabel, coordinationNote); // CHANGE
        function updateCoordinationNotice(event) { // CHANGE
            if (event?.target === optIn) return; // CHANGE: keep the Gardener choice when the checkbox event bubbles.
            const role = roles.querySelector('input[type=radio]:checked')?.value; // CHANGE
            const coordinatesAutomatically = role === 'coordinator' && choices.wholeGarden; // CHANGE
            const offersOptIn = role === 'gardener' && choices.allowCoordination; // CHANGE
            optInLabel.style.display = coordinatesAutomatically || offersOptIn ? 'block' : 'none'; // CHANGE
            optIn.disabled = !offersOptIn; // CHANGE
            optIn.checked = coordinatesAutomatically; // CHANGE
            coordination.hidden = role !== 'coordinator' && !offersOptIn; // CHANGE
            coordinationNote.textContent = choices.wholeGarden // CHANGE
                ? 'Approved computers can keep sharing available for the whole project.' // CHANGE // CHANGE: plain-language UI.
                : 'Applies to the selected areas. Sharing support must be allowed from a whole garden.'; // CHANGE // CHANGE: plain-language UI.
        } // CHANGE
        roles.addEventListener('change', updateCoordinationNotice); // CHANGE
        roles.addEventListener('change', event => { // NEW
            if (event.target.type === 'radio') preview.show(event.target.value !== 'visitor'); // NEW
        }); // NEW
        updateCoordinationNotice(); // CHANGE
        roles.appendChild(coordination); // CHANGE
        const nextStep = document.createElement('p'); // CHANGE
        nextStep.textContent = 'Next, Trellis prepares an email draft for you to review and send.'; nextStep.style.cssText = 'line-height:18px;margin:8px 0;'; // CHANGE
        const status = document.createElement("div");
        status.setAttribute('role', 'status'); // CHANGE: announce validation and recovery messages.
        status.style.cssText = "min-height:18px;color:var(--trellis-red,#b91c1c);margin-bottom:8px;"; // CHANGE: this status only reports failures.
        const buttons = document.createElement("div");
        buttons.style.cssText = 'flex:none;display:flex;justify-content:flex-end;flex-wrap:wrap;gap:8px;padding:10px 14px;border-top:1px solid var(--trellis-surface-border,#D1D5DB);'; // CHANGE
        const cancel = createToolbarButton("Cancel", "Close share dialog", "close"); // CHANGE: share cancellation uses the red outline.
        cancel.setAttribute("data-trellis-quickstart", "mode-close"); // NEW
        const send = createToolbarButton("Create invitation", "Create an invitation and prepare an email draft for review", "open"); // CHANGE
        cancel.addEventListener("click", function () { closeShareDialog(overlay); });
        send.setAttribute("data-trellis-quickstart", "share-submit"); status.setAttribute("data-trellis-quickstart", "share-status"); // NEW
        send.addEventListener("click", function () { // CHANGE: hand the saved invite to the shared, retained delivery view.
            if (send.disabled) return; // NEW
            send.disabled = true; // NEW: prevent duplicate invitation creation.
            const quickstartToken = graph.__trellisQuickstart?.capture(); // NEW
            let result; // CHANGE
            try { // CHANGE
                if (!preview.matchesContext()) throw new Error('The open garden project or page changed. Reopen Share to select its areas.'); // CHANGE
                const request = { email: email.value, scopeCellIds: scopes.map(scope => scope.id), preset: roles.querySelector('input[type=radio]:checked').value, shareInfo }; // CHANGE
                if (!optIn.disabled && optIn.checked) request.coordinateCollaboration = true; // CHANGE
                result = users.createPendingInvite(request); // CHANGE
            } // CHANGE
            catch (error) { result = { ok: false, reason: error.message || 'The invitation could not be created. Try again.' }; } // CHANGE
            if (!result.ok) { status.textContent = result.reason; status.scrollIntoView?.({ block: 'nearest' }); send.disabled = false; return; } // CHANGE
            let delivery; // CHANGE
            try { delivery = users.openInviteDelivery?.(result); } catch (error) { delivery = { ok: false, reason: error.message }; } // CHANGE: a delivery error must retain the already saved invitation.
            if (delivery?.ok) { graph.__trellisQuickstart?.record('people', quickstartToken); closeShareDialog(overlay, false); } // CHANGE: delivery owns focus after the handoff.
            else { // CHANGE: retain the saved invitation without creating duplicates.
                email.disabled = true; roles.disabled = true; preview.show(false); // CHANGE
                status.textContent = 'Invitation saved. ' + (delivery?.reason || 'Delivery is unavailable.') + ' Use Resend in People & Access to try again.'; // CHANGE
                status.scrollIntoView?.({ block: 'nearest' }); cancel.focus({ preventScroll: true }); // CHANGE
            } // CHANGE
        });
        buttons.appendChild(cancel);
        buttons.appendChild(send);
        body.append(projectText, emailLabel, roles, preview.section, nextStep, status); // CHANGE
        box.append(title, body, buttons); // CHANGE
        overlay.appendChild(box);
        overlay.addEventListener('pointerdown', event => { // NEW
            if (!box.contains(event.target)) event.preventDefault(); // NEW: a click on the preview must leave the form focused.
        }); // NEW
        overlay.addEventListener('wheel', event => { // NEW
            event.stopPropagation(); // NEW
            if (!box.contains(event.target)) event.preventDefault(); // NEW
        }, { passive: false }); // NEW
        graph.__trellisShareInvitation = overlay; // NEW: one docked invitation per editor.
        mountShareDialog(overlay, email, true); // CHANGE: preserve native recipient input focus and events.
        preview.render(); // NEW
    }

    function openProjectSetupForShare() { // CHANGE
        window.TrellisGardenHome?.showProjects(ui); // CHANGE
    } // CHANGE

    let pendingShareAttempt = null; // NEW: one invitation flow per active editor context.

    function cancelStaleShareAttempt() { // NEW
        if (pendingShareAttempt && !pendingShareAttempt()) pendingShareAttempt = null; // NEW: navigating away and back must not revive a pending invitation.
    } // NEW

    async function openShareGardenCanvasDialog() {
        if (dashboardDisposed || graph.__trellisShareInvitation || pendingShareAttempt?.()) return; // CHANGE
        const users = trellisUsersApi();
        const state = shareSelectionState();
        if (!state.ok) { alertShareStatus(state.reason); return; }
        if (!users || typeof users.isEnabled !== "function" || !users.isEnabled()) {
            openProjectSetupForShare();
            return;
        }
        if (!users.isLoggedIn || !users.isLoggedIn()) { alertShareStatus("Your Trellis identity needs active project membership before sharing."); return; } // CHANGE: project terminology.
        const bridge = window.trellisShare;
        if (!bridge || typeof bridge.getSyncthingShareInfo !== "function" || typeof bridge.openEmailDraft !== "function") {
            alertShareStatus("Syncthing sharing is unavailable in this Trellis build.");
            return;
        }
        const sharing = window.Trellis && window.Trellis.sharing; // CHANGE
        const current = ui.getCurrentFile?.(); // CHANGE
        if (!current) { alertShareStatus("Open a garden project before sharing."); return; } // NEW
        const selectedIds = state.scopes.map(scope => String(scope.id)); // NEW: resolve these IDs again after the save or setup replaces live cells.
        const pageId = ui.currentPage?.getId?.(), userId = users.getCurrentUser()?.id; // NEW
        const matchesContext = () => ui.getCurrentFile?.() === current && ui.currentPage?.getId?.() === pageId && users.getCurrentUser()?.id === userId; // NEW
        pendingShareAttempt = matchesContext; // NEW
        const isCurrent = () => pendingShareAttempt === matchesContext && matchesContext(); // NEW
        try { // CHANGE
            const diagramPath = current.fileObject?.path; // CHANGE
            const context = diagramPath ? await bridge.getSyncthingShareInfo({ diagramPath }) : null; // CHANGE: classify the open file before granting access to the first-share path.
            if (!isCurrent()) return; // CHANGE
            if (context?.ok === false) throw new Error(context.reason || "Syncthing sharing is unavailable."); // NEW
            if (context?.managed && current.isModified()) { // NEW
                if (!sharing?.settleObjectEdits) throw new Error("Saving this garden before sharing is unavailable."); // NEW
                await sharing.whenDocumentReady(); // NEW: wait for managed save hooks and accepted policy to initialize.
                if (!isCurrent()) return; // NEW
                await sharing.settleObjectEdits(); // NEW: flush the save queue so invitation permissions can see newly created areas.
                if (!isCurrent()) return; // NEW
            } // NEW
            const permission = users.canInviteScopes(selectedIds, { firstShare: !context?.managed }); // CHANGE
            if (!permission.ok) { alertShareStatus(permission.reason); return; } // CHANGE
            const shareInfo = sharing ? await sharing.ensureManaged() : context; // CHANGE
            if (!isCurrent()) return; // CHANGE
            if (!shareInfo || shareInfo.ok === false) { alertShareStatus(shareInfo?.reason || "Syncthing sharing is unavailable."); return; } // CHANGE
            if (shareInfo.managed === false) { alertShareStatus(shareInfo.reason || "Move this diagram into a Trellis-managed Syncthing folder before sharing."); return; } // CHANGE
            const choices = users.canInviteScopes(selectedIds); // CHANGE: setup may have refreshed the accepted policy.
            if (!choices.ok) { alertShareStatus(choices.reason); return; } // CHANGE
            openShareInviteDialog(choices.scopes, shareInfo, choices); // CHANGE
        } catch (error) { // CHANGE
            if (isCurrent()) alertShareStatus(error?.message || String(error)); // CHANGE
        } finally { // NEW
            if (pendingShareAttempt === matchesContext) pendingShareAttempt = null; // NEW: an earlier attempt cannot unlock a later one.
        } // NEW
    }
    if (ui.actions && typeof ui.actions.addAction === 'function') ui.actions.addAction('trellisShareGardenProject', openShareGardenCanvasDialog).label = 'Invite users to garden project'; // NEW: reuse the same scoped invitation UI after starter creation.

    /** Dismiss the personal view popover without affecting the canvas selection or editor mode. */ // NEW
    function closeCanvasViewOptions(returnFocus = false) { // NEW
        if (!canvasViewControls) return; // NEW
        const { popover, trigger } = canvasViewControls; popover.hidden = true; trigger.setAttribute('aria-expanded', 'false'); // NEW
        if (returnFocus && trigger.isConnected) trigger.focus(); // NEW
    } // NEW

    /** Anchor to the viewport so the native toolbar cannot clip the checkbox list. */ // NEW
    function positionCanvasViewOptions() { // NEW
        if (!canvasViewControls || canvasViewControls.popover.hidden) return; // NEW
        const { trigger, popover } = canvasViewControls, rect = trigger.getBoundingClientRect(); // NEW
        const width = Math.min(310, Math.max(0, window.innerWidth - 16)); popover.style.width = width + 'px'; // CHANGE: measure height after constraining the text width.
        const height = popover.offsetHeight; popover.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)) + 'px'; // NEW
        popover.style.top = Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - height - 8)) + 'px'; // NEW
        popover.style.maxHeight = Math.max(0, window.innerHeight - 16) + 'px'; // NEW
    } // NEW

    /** Build one reusable native checkbox group with isolated pointer and keyboard events. */ // NEW
    function createCanvasViewControls(container) { // NEW
        const wrap = document.createElement('span'), trigger = document.createElement('button'), popover = document.createElement('div'); // NEW
        wrap.dataset.trellisCanvasViewControls = '1'; wrap.style.cssText = 'display:inline-flex;align-items:center;margin-left:10px;padding-left:10px;border-left:1px solid var(--trellis-control-border,#c0c0c0);flex-shrink:1;min-width:0;'; // CHANGE: the view trigger fits beside fixed-width right-hand actions.
        trigger.type = 'button'; trigger.textContent = 'View options ▾'; trigger.className = 'trellis-canvas-view-options'; // NEW
        trigger.setAttribute('aria-haspopup', 'dialog'); trigger.setAttribute('aria-expanded', 'false'); // NEW
        trigger.style.cssText = 'font:12px Arial,sans-serif;padding:4px 8px;border:1px solid var(--trellis-control-border,#b8b8b8);border-radius:4px;background:transparent;color:inherit;cursor:pointer;'; // NEW
        window.Trellis?.ui?.applyButtonStyle?.(trigger, 'open', { compact: true }); // CHANGE: view options opens a shared-style popover.
        Object.assign(trigger.style, { minWidth: '0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }); // CHANGE: preserve the full accessible name while narrowing the visible label.
        popover.className = 'trellis-canvas-view-options'; popover.hidden = true; popover.setAttribute('role', 'dialog'); popover.setAttribute('aria-label', 'Canvas view options'); // NEW
        popover.classList.add('trellis-surfaces'); // NEW: the personal settings popover follows the dialog palette.
        popover.style.cssText = 'position:fixed;box-sizing:border-box;z-index:10030;padding:10px;background:var(--trellis-surface-base,#fff);color:var(--trellis-surface-ink,#111827);border:1px solid var(--trellis-surface-border,#c7c7cc);border-radius:6px;box-shadow:0 2px 10px #0003;font:12px Arial,sans-serif;overflow:auto;'; // NEW
        const artLabel = document.createElement('label'), artInput = document.createElement('input');
        const currentGrowthLabel = document.createElement('label'), linksLabel = document.createElement('label'), lengthsLabel = document.createElement('label'), authorshipLabel = document.createElement('label'), nightLabel = document.createElement('label'); // CHANGE
        const currentGrowthInput = document.createElement('input'), linksInput = document.createElement('input'), lengthsInput = document.createElement('input'), authorshipInput = document.createElement('input'), nightInput = document.createElement('input'); // CHANGE
        for (const [label, input, text] of [[currentGrowthLabel, currentGrowthInput, 'Show current growth'], [artLabel, artInput, 'Illustrated plants'], [linksLabel, linksInput, 'Show links'], [lengthsLabel, lengthsInput, 'Show structure side lengths'], [authorshipLabel, authorshipInput, 'Show authorship'], [nightLabel, nightInput, 'Night mode']]) { // CHANGE
            label.style.cssText = 'display:flex;align-items:center;gap:6px;padding:5px 0;'; input.type = 'checkbox'; label.append(input, document.createTextNode(text)); popover.appendChild(label); // NEW
        } // NEW
        artInput.dataset.trellisIllustratedPlants = '1';
        artLabel.title = 'Show botanical illustrations in place of labeled circles at readable zoom levels.';
        artInput.addEventListener('change', () => { if (activeToolbarModule) graph.__trellisPlantingGroup?.growth?.setIllustrated?.(activeToolbarModule, artInput.checked); });
        currentGrowthInput.dataset.trellisCurrentGrowth = '1'; linksInput.dataset.trellisShowLinks = '1'; lengthsInput.dataset.trellisShowStructureLengths = '1'; // NEW
        linksLabel.title = 'Show selection-link connector lines and labels throughout the editor. Linked-object highlights and roadmap dependency arrows remain visible.'; // NEW
        lengthsLabel.title = 'Show side lengths for every structure on the current page. This is your personal view preference.'; // NEW
        authorshipInput.dataset.trellisShowAuthorship = '1'; // NEW
        authorshipLabel.title = 'Show who created and last edited selected or hovered objects. This is your personal view preference.'; // NEW
        nightInput.dataset.trellisNightMode = '1'; nightLabel.title = 'Use Midnight colors for the whole workspace, including the canvas and menus. Customize canvas colors in Settings → User Preferences. Remembered for your Trellis user on this device.'; // CHANGE
        nightInput.addEventListener('change', () => { window.Trellis?.ui?.dialogTheme?.setNightMode(nightInput.checked); refreshCanvasViewControls(); }); // NEW
        const disposeView = window.TrellisGeographic?.install(ui)?.mount(popover); // NEW
        // CHANGE: personal view options explain their scope inline instead of opening a separate guide.
        const resetLayout = document.createElement('button');
        resetLayout.type = 'button';
        resetLayout.textContent = 'Reset module layout';
        resetLayout.title = 'Restore the saved module positions on this page for your view only.';
        resetLayout.className = 'geBtn';
        window.Trellis?.ui?.applyButtonStyle?.(resetLayout, 'neutral', { compact: true });
        resetLayout.addEventListener('click', () => {
            const layout = graph.__trellisLocalView?.moduleLayout;
            if (layout?.available() && layout.reset()) closeCanvasViewOptions(true);
        });
        popover.appendChild(resetLayout);
        window.TrellisQuickstartCatalog?.bindControls({ 'view-options': nightInput, 'view-overlays': [currentGrowthInput, linksInput, lengthsInput, authorshipInput] }); // NEW: semantic guide targets retain native behavior.
        const note = document.createElement('div'); note.textContent = 'Side lengths are always shown while editing a footprint.'; note.style.cssText = 'margin-top:6px;color:var(--trellis-surface-muted,#4b5563);line-height:1.4;'; popover.appendChild(note); // NEW
        currentGrowthInput.addEventListener('change', () => { if (activeToolbarModule) graph.__trellisPlantingGroup?.growth?.setShowCurrentGrowth(activeToolbarModule, currentGrowthInput.checked); }); // NEW
        linksInput.addEventListener('change', () => graph.__trellisPlantingLinking?.setShowLinks(linksInput.checked)); // NEW
        lengthsInput.addEventListener('change', () => graph.__trellisStructures?.setShowSideLengths(lengthsInput.checked)); // NEW
        authorshipInput.addEventListener('change', () => { // NEW: use the existing action rather than creating a second preference writer.
            const attribution = graph.__trellisObjectAttribution, action = ui.actions?.get?.('trellisShowObjectAttribution'); // NEW
            if (attribution && typeof action?.funct === 'function' && attribution.enabled() !== authorshipInput.checked) action.funct(); // NEW
            refreshCanvasViewControls(); // NEW: restore the actual value if the controller became unavailable.
        }); // NEW
        trigger.addEventListener('click', () => { // NEW
            const layout = graph.__trellisLocalView?.moduleLayout;
            resetLayout.hidden = !layout?.available();
            resetLayout.disabled = !layout?.hasOffsets();
            const opening = popover.hidden; refreshCanvasViewControls(); popover.hidden = !opening; trigger.setAttribute('aria-expanded', String(opening)); // NEW
            if (opening) { positionCanvasViewOptions(); [currentGrowthInput, linksInput, lengthsInput, authorshipInput, nightInput].find(input => !input.disabled)?.focus(); } // CHANGE
        }); // NEW
        const isolate = event => event.stopPropagation(); // NEW
        for (const node of [wrap, popover]) for (const type of ['pointerdown', 'mousedown', 'click', 'keydown', 'keyup']) node.addEventListener(type, isolate); // NEW
        popover.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); closeCanvasViewOptions(true); } }); // NEW
        trigger.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); closeCanvasViewOptions(true); } }); // NEW
        const outside = event => { if (!wrap.contains(event.target) && !popover.contains(event.target) && !graph.__trellisQuickstart?.getCompanion?.(popover)?.contains(event.target)) closeCanvasViewOptions(); }; // CHANGE: using the owned guide does not dismiss the settings it explains.
        document.addEventListener('pointerdown', outside, true); document.addEventListener('focusin', outside); window.addEventListener('resize', positionCanvasViewOptions); // CHANGE
        window.addEventListener('trellisDialogThemeChanged', refreshCanvasViewControls); // NEW
        window.addEventListener('trellisQuickstartHelpChanged', refreshCanvasViewControls); // NEW
        wrap.appendChild(trigger); document.body.appendChild(popover); // NEW
        if (typeof MutationObserver !== 'undefined') { canvasToolbarObserver = new MutationObserver(refreshCanvasViewControls); canvasToolbarObserver.observe(container, { childList: true }); } // NEW
        return { wrap, trigger, popover, artLabel, artInput, currentGrowthLabel, currentGrowthInput, linksInput, lengthsInput, authorshipInput, nightInput, dispose() { // CHANGE
            disposeView?.(); // NEW
            window.removeEventListener('trellisDialogThemeChanged', refreshCanvasViewControls); // NEW
            window.removeEventListener('trellisQuickstartHelpChanged', refreshCanvasViewControls); // NEW
            closeCanvasViewOptions(); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('focusin', outside); window.removeEventListener('resize', positionCanvasViewOptions); wrap.remove(); popover.remove(); // CHANGE
        } }; // NEW
    } // NEW

    /** Keep the popover values current while preserving the existing controllers' preference scopes. */ // CHANGE
    function refreshCanvasViewControls() { // CHANGE
        if (dashboardDisposed) return; // NEW
        const container = ui.toolbar && ui.toolbar.container; if (!container?.querySelector) return; // CHANGE
        if (!canvasViewControls) canvasViewControls = createCanvasViewControls(container); // CHANGE
        const { wrap, artLabel, artInput, currentGrowthLabel, currentGrowthInput, linksInput, lengthsInput, authorshipInput, nightInput } = canvasViewControls; // CHANGE
        nightInput.checked = window.Trellis?.ui?.dialogTheme?.getNightMode() === true; nightInput.disabled = !window.Trellis?.ui?.dialogTheme; // NEW: independent of garden selection and edit permission.
        const growth = graph.__trellisPlantingGroup?.growth, linking = graph.__trellisPlantingLinking, structures = graph.__trellisStructures; // CHANGE
        const drawing = window.TrellisContentPolicy?.isWorkspace?.(ui) === false; // NEW
        for (const label of [currentGrowthLabel, artLabel, lengthsInput.parentElement]) if (label) label.style.display = drawing ? 'none' : 'flex'; // NEW
        artInput.checked = !!activeToolbarModule && growth?.getIllustrated?.(activeToolbarModule) === true;
        artInput.disabled = !activeToolbarModule || !growth?.getIllustrated;
        currentGrowthInput.checked = !!activeToolbarModule && growth?.getShowCurrentGrowth(activeToolbarModule) === true; // NEW
        currentGrowthInput.disabled = !activeToolbarModule || !growth; // NEW
        currentGrowthLabel.title = activeToolbarModule ? 'Show estimated current growth as dashed blue outlines for ' + gardenLabel(activeToolbarModule) + ', based on today independently of the selected year. The footprint always represents harvest size. Estimates without growth data are omitted. This is your personal view preference.' : 'Select an active garden to show estimated current growth.'; // CHANGE
        linksInput.checked = linking?.getShowLinks() !== false; linksInput.disabled = !linking; // NEW
        lengthsInput.checked = structures?.getShowSideLengths() === true; lengthsInput.disabled = !structures || !graph.__gardenScaleController?.formatLengthFromUnits; // NEW
        authorshipInput.checked = graph.__trellisObjectAttribution?.enabled() === true; authorshipInput.disabled = !graph.__trellisObjectAttribution || typeof ui.actions?.get?.('trellisShowObjectAttribution')?.funct !== 'function'; // NEW: authorship is independent of the active garden and edit permission.
        const zoom = container.querySelector('.geZoomInput'); // NEW
        if (!zoom || !wrap.isConnected) closeCanvasViewOptions(); // NEW
        if (zoom && zoom.nextSibling !== wrap) { container.style.minWidth = '0'; zoom.style.flexShrink = '0'; container.insertBefore(wrap, zoom.nextSibling); } // NEW
        if (!zoom) wrap.remove(); // NEW: text-formatting toolbars temporarily own this space.
        positionCanvasViewOptions(); // NEW
    } // CHANGE

    /** Reconcile the shared help launcher as selection moves between supported and retired workspaces. */ // NEW
    function refreshToolbarHelp(entry) { // NEW
        graph.__trellisQuickstart?.registerSurface(entry.leftControls, () => { // NEW
            let cell = graph.getSelectionCell?.(); // NEW
            while (cell) { // NEW
                for (const [flag, section] of [['garden_module', null], ['team_module', 'team'], ['task_module', 'tasks'], ['roadmap_module', null]]) if (getCellAttr(cell, flag, '') === '1') return section; // NEW
                cell = graph.getModel().getParent(cell); // NEW
            } // NEW
            return null; // NEW: Garden, Roadmap and regular modules have no standalone contextual guide.
        }, () => ({ projectId: window.Trellis?.history?.getDiagramId?.(), gardenId: activeToolbarModule?.id || '', objectId: graph.getSelectionCell?.()?.id || '', year: activeToolbarModule ? getModuleCurrentYear(activeToolbarModule) : '' })); // NEW
    } // NEW

    function ensureViewportToolbar() {
        if (viewportToolbar) return viewportToolbar;
        const host = ensureViewportToolbarHost();
        if (!host) return null;

        const wrap = document.createElement("div");
        wrap.className = "trellis-garden-dashboard-toolbar";
        wrap.style.position = "fixed";
        wrap.style.zIndex = String(GRAPH_OVERLAY_Z.CONTROL);
        wrap.style.display = "none";
        wrap.style.boxSizing = "border-box";
        wrap.style.padding = "8px 12px";
        wrap.style.pointerEvents = "none";

        const panel = document.createElement("div");
        panel.className = "trellis-garden-dashboard-toolbar-panel";
        panel.classList.add('trellis-surfaces'); // NEW: floating Trellis controls, independently of the editor toolbar.
        panel.style.display = "flex";
        panel.style.flexDirection = "column";
        panel.style.gap = "8px";
        panel.style.maxWidth = "100%";
        panel.style.boxSizing = "border-box";
        panel.style.padding = "8px";
        panel.style.background = "color-mix(in srgb,var(--trellis-surface-base,#fff) 96%,transparent)"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        panel.style.border = "1px solid var(--trellis-surface-border,#c7c7cc)"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        panel.style.borderRadius = "6px";
        panel.style.boxShadow = "0 2px 10px rgba(0,0,0,0.14)";
        panel.style.pointerEvents = "auto";

        const controls = document.createElement("div");
        controls.className = "trellis-garden-dashboard-toolbar-controls";
        controls.style.display = "flex";
        controls.style.alignItems = "center";
        controls.style.gap = BTN_GAP + "px";
        controls.style.flexWrap = "wrap";
        controls.style.boxSizing = "border-box";
        controls.style.justifyContent = "space-between";
        controls.style.width = "100%";

        const leftControls = document.createElement("div");
        leftControls.className = "trellis-garden-dashboard-toolbar-left";
        leftControls.style.display = "flex";
        leftControls.style.alignItems = "center";
        leftControls.style.gap = BTN_GAP + "px";
        leftControls.style.flexWrap = "wrap";

        const rightActions = document.createElement("div");
        rightActions.className = "trellis-garden-dashboard-toolbar-right";
        rightActions.style.display = "flex";
        rightActions.style.alignItems = "center";
        rightActions.style.justifyContent = "flex-end";
        rightActions.style.gap = BTN_GAP + "px";
        rightActions.style.flexWrap = "wrap";
        rightActions.style.marginLeft = "auto";

        const prev = createYearButton("<", "Previous year");
        const next = createYearButton(">", "Next year");
        const yearLabel = document.createElement("div");
        yearLabel.title = 'Plan, Allocate and garden reports follow this garden’s selected planning year.'; // NEW: preserve year scope beside its control.
        yearLabel.className = "trellis-garden-dashboard-year";
        yearLabel.style.minWidth = "60px";
        yearLabel.style.height = BTN_SIZE + "px";
        yearLabel.style.display = "flex";
        yearLabel.style.alignItems = "center";
        yearLabel.style.justifyContent = "center";
        yearLabel.style.fontFamily = "Arial";
        yearLabel.style.fontSize = "12px";
        yearLabel.style.fontWeight = "700";
        yearLabel.style.padding = "0 6px";
        yearLabel.style.border = "1px solid var(--trellis-control-border,#777)"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        yearLabel.style.borderRadius = "6px";
        yearLabel.style.background = "var(--trellis-surface-base,#fff)"; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        yearLabel.style.boxSizing = "border-box";

        const gardenPickerWrap = document.createElement("div");
        gardenPickerWrap.className = "trellis-garden-dashboard-picker";
        gardenPickerWrap.style.position = "relative";
        gardenPickerWrap.style.display = "none";

        const gardenPickerBtn = createToolbarButton("", "Select a garden", "open"); // CHANGE: the current garden name is also the picker trigger.
        gardenPickerBtn.setAttribute('aria-expanded', 'false'); // NEW
        gardenPickerBtn.setAttribute('aria-label', 'Select garden'); gardenPickerBtn.classList.add("trellis-garden-dashboard-picker-button"); // CHANGE: retain shared semantic button classes.
        gardenPickerBtn.style.display = "inline-flex"; gardenPickerBtn.style.alignItems = "center"; gardenPickerBtn.style.gap = "6px"; gardenPickerBtn.style.maxWidth = "230px"; gardenPickerBtn.style.fontWeight = "700"; // NEW
        // Only the name shrinks; the dropdown arrow remains visible even for long garden names. // NEW
        const gardenPickerName = document.createElement("span"), gardenPickerArrow = document.createElement("span"); // NEW
        gardenPickerName.className = "trellis-garden-dashboard-picker-name"; gardenPickerName.textContent = "Select garden…"; // NEW
        gardenPickerName.style.cssText = "min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"; // NEW
        gardenPickerArrow.textContent = "▾"; gardenPickerArrow.setAttribute('aria-hidden', 'true'); gardenPickerArrow.style.flexShrink = "0"; gardenPickerBtn.append(gardenPickerName, gardenPickerArrow); // NEW

        const createGardenBtn = createToolbarButton("Create a new garden", "Create a garden with companion team, task, and roadmap workspaces.", "add"); // CHANGE
        createGardenBtn.classList.add("trellis-garden-dashboard-create-garden"); // CHANGE: retain shared semantic classes.
        createGardenBtn.style.display = "none";

        gardenPickerWrap.appendChild(gardenPickerBtn);

        const workspaceSwitcher = createWorkspaceSwitcher(); // NEW
        const workspaceWrap = workspaceSwitcher.wrap; // NEW
        const workspaceGardenBtn = workspaceSwitcher.gardenBtn; // NEW
        const workspaceTasksBtn = workspaceSwitcher.tasksBtn; // NEW
        const workspaceTeamBtn = workspaceSwitcher.teamBtn; // NEW
        const workspaceRoadmapBtn = workspaceSwitcher.roadmapBtn; // NEW
        const planBtn = createToolbarButton("Plan", "Open the year planner", "open");
        const equipmentBtn = createToolbarButton("Inventories ▾", "Open garden inventories", "open");
        equipmentBtn.setAttribute('aria-haspopup', 'menu'); equipmentBtn.setAttribute('aria-expanded', 'false'); // NEW
        const irrigationBtn = createToolbarButton("Irrigation", "Open irrigation planner", "open");
        const recipesBtn = createToolbarButton("Task recipes", "Manage task recipes for this garden", "open"); // CHANGE
        const allocateBtn = createToolbarButton("Allocate", "Allocate the current plan", "add");
        const taskBoardSelect = createTaskBoardSelect();
        const messagesBtn = createToolbarButton("Messages", "Review access requests", "open");
        const shareBtn = createToolbarButton("Share", "Invite someone to selected modules, task boards, or garden beds", "open"); // CHANGE
        const syncBtn = createToolbarButton("Sync", "Garden project synchronization and collaboration", "neutral"); // CHANGE: detailed states belong in the compact popover.
        syncBtn.style.cssText += ';min-width:74px;display:inline-flex;align-items:center;justify-content:center;gap:7px;'; syncBtn.setAttribute('aria-haspopup', 'dialog'); syncBtn.setAttribute('aria-expanded', 'false'); // CHANGE: status transitions cannot change the button's geometry.
        const syncDot = document.createElement('span'); syncDot.dataset.syncDot = 'yellow'; syncDot.setAttribute('aria-hidden', 'true'); syncDot.style.cssText = 'display:inline-block;width:8px;height:8px;flex:0 0 8px;border-radius:50%;border:1px solid var(--trellis-surface-ink,#111827);background:#eab308;'; syncBtn.appendChild(syncDot); // NEW: the neutral white dot retains a contrasting outline in both themes.
        syncBtn.addEventListener("click", function () { const sharing = window.Trellis && window.Trellis.sharing; if (sharing?.toggleSyncPopover) { closeGardenPicker(viewportToolbar); window.TrellisInventories?.closeMenu?.(equipmentBtn); sharing.toggleSyncPopover(syncBtn); } }); // CHANGE
        syncBtn.addEventListener('keydown', function (event) { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); if (!event.repeat) syncBtn.click(); } }); // NEW: activation is isolated from canvas shortcuts and native repeat/default clicks.
        leftControls.appendChild(gardenPickerWrap); // CHANGE: one control identifies and selects the active garden.
        leftControls.appendChild(createGardenBtn);
        leftControls.appendChild(workspaceWrap);
        leftControls.appendChild(taskBoardSelect);
        const yearControls = document.createElement('span'); yearControls.style.cssText = 'display:inline-flex;align-items:center;gap:6px;white-space:nowrap;'; // CHANGE: year navigation stays together when the contextual toolbar wraps.
        yearControls.append(prev, yearLabel, next); leftControls.appendChild(yearControls); // CHANGE
        leftControls.appendChild(planBtn);
        leftControls.appendChild(allocateBtn);
        leftControls.appendChild(irrigationBtn);
        leftControls.appendChild(equipmentBtn);
        leftControls.appendChild(recipesBtn); // CHANGE
        const exchangeBtn = createToolbarButton("The Grand Exchange", "Open community seed trading and CSA", "neutral"); exchangeBtn.disabled = true; leftControls.appendChild(exchangeBtn); // CHANGE: the shared availability controller owns activation.
        if (!window.trellisMemberHub) rightActions.appendChild(messagesBtn); // CHANGE: native messaging lives in Member hub.
        rightActions.appendChild(shareBtn);
        rightActions.appendChild(syncBtn); // NEW
        const returnButton = createToolbarButton('Go to first page', 'Open the Trellis workspace', 'open'); // NEW
        returnButton.classList.add('trellis-workspace-return'); // NEW
        returnButton.style.display = 'none'; // NEW
        returnButton.addEventListener('click', () => { // NEW
            if (ui.pages?.[0]) ui.selectPage(ui.pages[0]); // NEW
        }); // NEW
        controls.appendChild(returnButton); // NEW
        controls.appendChild(leftControls); // NEW
        controls.appendChild(rightActions);
        panel.appendChild(controls);
        const availabilityNote = document.createElement('div'); availabilityNote.style.cssText = 'font-size:11px;padding:2px 4px;color:var(--trellis-surface-muted,#64748b);'; availabilityNote.setAttribute('role', 'status'); availabilityNote.hidden = true; panel.appendChild(availabilityNote); // CHANGE
        wrap.appendChild(panel);
        host.appendChild(wrap);

        for (const [key, node] of Object.entries({ 'create-garden': createGardenBtn, plan: planBtn, irrigation: irrigationBtn, allocation: allocateBtn, share: shareBtn, sync: syncBtn })) if (node) node.setAttribute('data-trellis-quickstart', key); // NEW
        viewportToolbar = { wrap, panel, availabilityNote, controls, leftControls, rightActions, gardenPickerWrap, gardenPickerBtn, gardenPickerName, createGardenBtn, gardenPickerPopover: null, workspaceWrap, workspaceGardenBtn, workspaceTasksBtn, workspaceTeamBtn, workspaceRoadmapBtn, yearControls, prev, next, yearLabel, planBtn, equipmentBtn, irrigationBtn, recipesBtn, allocateBtn, taskBoardSelect, messagesBtn, shareBtn, syncBtn }; // CHANGE: export now lives in File and the dashboard table was retired.
        window.TrellisQuickstartCatalog?.bindControls({ 'tasks-board': taskBoardSelect, 'roadmap-objects': workspaceRoadmapBtn }); // NEW: semantic guide targets retain native behavior.
        viewportToolbar.exchangeControl = window.TrellisInventories?.bindExchangeButton(exchangeBtn, () => ({ ui, garden: activeToolbarModule })); // CHANGE: read the active garden when opening, rather than capturing the initial selection.
        viewportToolbar.returnButton = returnButton; // NEW
        refreshSharingCount(); // NEW
        [prev, next, planBtn, equipmentBtn, irrigationBtn, recipesBtn, allocateBtn, workspaceGardenBtn, workspaceTasksBtn, workspaceTeamBtn, workspaceRoadmapBtn, messagesBtn, shareBtn, gardenPickerBtn, createGardenBtn].forEach(function (button) { // CHANGE
            button.__trellisDashboardDefaultTitle = button.title || "";
        });

        mxEvent.addListener(wrap, "mousedown", function (evt) { if (isToolbarNativeControl(evt && evt.target)) { stopToolbarNativeControlEvent(evt); return; } mxEvent.consume(evt); }); // CHANGE: do not block native select opening
        mxEvent.addListener(wrap, "click", function (evt) { evt.stopPropagation(); });

        prev.addEventListener("click", function () {
            if (!activeToolbarModule) return;
            setToolbarYear(activeToolbarModule, getToolbarYear(activeToolbarModule) - 1);
            renderViewportToolbar(activeToolbarModule);
        });
        next.addEventListener("click", function () {
            if (!activeToolbarModule) return;
            setToolbarYear(activeToolbarModule, getToolbarYear(activeToolbarModule) + 1);
            renderViewportToolbar(activeToolbarModule);
        });
        planBtn.addEventListener("click", function () {
            if (!activeToolbarModule) return;
            const year = getToolbarYear(activeToolbarModule);
            setToolbarYear(activeToolbarModule, year);
            try { window.dispatchEvent(new CustomEvent(PLAN_YEAR_EVENT, { detail: { moduleCellId: cellId(activeToolbarModule), year } })); } catch (_) { }
        });
        equipmentBtn.addEventListener("click", function () {
            if (!activeToolbarModule) return;
            closeGardenPicker(viewportToolbar); // NEW: toolbar dropdowns are mutually exclusive even for programmatic activation.
            window.TrellisInventories?.showMenu(equipmentBtn, { ui, garden: activeToolbarModule }); // CHANGE
        });
        recipesBtn.addEventListener('click', function () { // CHANGE
            if (!activeToolbarModule) return; // CHANGE
            const library = window.USL?.scheduler?.recipeLibrary; // CHANGE
            if (!library) { ui.alert?.('The task recipe library is unavailable.'); return; } // CHANGE
            library.open(ui, activeToolbarModule).catch(error => ui.handleError ? ui.handleError(error) : ui.alert?.(error.message)); // CHANGE
        }); // CHANGE
        irrigationBtn.addEventListener("click", function () { toggleIrrigationPlannerForModule(activeToolbarModule); });
        allocateBtn.addEventListener("click", function () {
            if (!activeToolbarModule) return;
            const year = getToolbarYear(activeToolbarModule);
            setToolbarYear(activeToolbarModule, year);
            try { window.dispatchEvent(new CustomEvent(ALLOCATE_PLAN_EVENT, { detail: { moduleCellId: cellId(activeToolbarModule), year } })); } catch (_) { }
        });
        workspaceGardenBtn.addEventListener("click", function () { openGardenWorkspace(activeToolbarModule, "garden"); }); // NEW
        workspaceTasksBtn.addEventListener("click", function () { openToolbarTaskBoard(activeToolbarModule, taskBoardSelect.value); }); // CHANGE
        workspaceTeamBtn.addEventListener("click", function () { openGardenWorkspace(activeToolbarModule, "team"); }); // NEW
        workspaceRoadmapBtn.addEventListener("click", function () { openGardenWorkspace(activeToolbarModule, "roadmap"); }); // NEW
        taskBoardSelect.addEventListener("change", function () { if (activeToolbarModule && taskBoardSelect.value) { saveRememberedTaskBoardId(activeToolbarModule, taskBoardSelect.value); openToolbarTaskBoard(activeToolbarModule, taskBoardSelect.value); } }); // CHANGE
        gardenPickerBtn.addEventListener("click", function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            window.TrellisInventories?.closeMenu?.(equipmentBtn); // NEW
            gardenPickerOpen = !gardenPickerOpen;
            if (gardenPickerOpen) { gardenPickerSearchText = ""; gardenPickerPage = 0; } // CHANGE
            renderGardenPickerPopover(viewportToolbar, lastToolbarContext || resolveDashboardToolbarContext());
        });
        createGardenBtn.addEventListener("click", function () { createGardenFromDashboard(); });
        messagesBtn.addEventListener("click", function () { openToolbarMessagesDialog(activeToolbarModule); });
        shareBtn.addEventListener("click", function () { openShareGardenCanvasDialog(); });
        return viewportToolbar;
    }

    function positionViewportToolbar(entry) {
        const host = getViewportToolbarContainer();
        if (!entry || !host) return;
        const rect = host.getBoundingClientRect ? host.getBoundingClientRect() : { left: 0, top: 0 };
        entry.wrap.style.left = Math.round(rect.left || 0) + "px";
        entry.wrap.style.top = Math.round(rect.top || 0) + "px";
        entry.wrap.style.width = Math.max(0, Math.round(viewportToolbarWidth(host))) + "px";
    }

    /** Hide irrelevant controls, restore their requested layout, and preserve focus when their workspace disappears. */ // CHANGE
    function setToolbarControlVisible(entry, control, visible, visibleDisplay = '') { // CHANGE: callers can retain layout-dependent display modes.
        if (!control) return; // CHANGE
        const focused = !visible && control.contains(document.activeElement); // CHANGE
        control.style.display = visible ? visibleDisplay : 'none'; // CHANGE: showing a flex control must retain its alignment layout.
        if (focused) (entry.workspaceWrap?.style.display !== 'none' && entry.workspaceWrap?.querySelector('[aria-pressed="true"]') || entry.createGardenBtn?.style.display !== 'none' && entry.createGardenBtn || entry.gardenPickerBtn).focus(); // CHANGE
    } // CHANGE

    function setGardenActionControlsDisabled(entry, disabled) { // CHANGE
        if (disabled) window.TrellisInventories?.closeMenu?.(entry.equipmentBtn); // CHANGE
        [entry.planBtn, entry.equipmentBtn, entry.irrigationBtn, entry.recipesBtn, entry.allocateBtn].forEach(button => { // CHANGE
            setToolbarControlVisible(entry, button, !disabled); // CHANGE
            setButtonDisabled(button, disabled, disabled ? 'Select a garden in the Garden workspace first.' : button.__trellisDashboardDefaultTitle || ''); // CHANGE
        }); // CHANGE
    } // CHANGE

    function setYearActionControlsDisabled(entry, disabled) { // CHANGE
        if (entry.yearControls) entry.yearControls.style.display = disabled ? 'none' : 'inline-flex'; // CHANGE
        [entry.prev, entry.next, entry.yearLabel].forEach(control => setToolbarControlVisible(entry, control, !disabled, control === entry.yearLabel ? 'flex' : '')); // CHANGE: preserve year centring across renders and workspace transitions.
        [entry.prev, entry.next].forEach(button => setButtonDisabled(button, disabled, disabled ? 'Year navigation is available in Garden and Tasks.' : button.__trellisDashboardDefaultTitle || '')); // CHANGE
    } // CHANGE

    /** Explanations stay readable without hovering a native disabled button. */ // CHANGE
    function renderToolbarAvailability(entry) { // CHANGE
        if (!entry.availabilityNote) return; // CHANGE
        const blocked = [entry.planBtn, entry.equipmentBtn, entry.irrigationBtn, entry.recipesBtn, entry.allocateBtn, entry.messagesBtn].filter(button => button?.isConnected && button.disabled && button.style.display !== 'none' && !(button === entry.allocateBtn && button.title === ALLOCATE_NO_PLAN_TITLE)); // CHANGE: keep Share explanations and Allocate's missing-plan explanation only in their tooltips.
        entry.availabilityNote.textContent = blocked.map(button => button.textContent + ': ' + button.title).join(' · '); // CHANGE
        entry.availabilityNote.hidden = !blocked.length; // CHANGE
    } // CHANGE

    function renderBlankViewportToolbar(context) {
        const entry = ensureViewportToolbar();
        if (!entry) return;
        activeToolbarModule = null;
        refreshToolbarHelp(entry); // NEW: blank contexts can retire a previous workspace's launcher.
        refreshCanvasViewControls(); // CHANGE: keep global link visibility available without an active garden.
        if (taskManagerApi() && typeof taskManagerApi().setActiveDashboardContext === "function") taskManagerApi().setActiveDashboardContext(null, null);
        entry.gardenPickerName.textContent = "Select garden…"; entry.gardenPickerBtn.setAttribute('aria-label', 'Select garden'); // CHANGE: keep an explicit prompt when no garden is active.
        entry.yearLabel.textContent = String(new Date().getFullYear());
        entry.taskBoardSelect.innerHTML = "";
        entry.taskBoardSelect.title = "Task Boards"; // CHANGE
        entry.taskBoardSelect.style.display = "none"; // NEW: no board chooser without an active garden
        entry.workspaceWrap.style.display = "none"; // NEW: no switcher until there is an active garden
        entry.messagesBtn.textContent = "Messages";
        setButtonDisabled(entry.messagesBtn, true, 'Select a garden to review access messages.'); // CHANGE
        const shareState = shareSelectionState(); setButtonDisabled(entry.shareBtn, !shareState.ok, shareState.ok ? 'Invite someone to selected areas' : shareState.reason); // CHANGE
        applyToolbarActiveButtonState(entry.irrigationBtn, false);


        const candidates = sortGardensForPicker(context && context.candidates || []);
        const hasClusters = graph.__trellisModules?.clusters?.hasModules() || false; // NEW
        entry.gardenPickerWrap.style.display = candidates.length || hasClusters ? "block" : "none"; // CHANGE
        entry.createGardenBtn.style.display = candidates.length ? "none" : "inline-block";
        setButtonDisabled(entry.gardenPickerBtn, !candidates.length && !hasClusters, candidates.length || hasClusters ? "Select a garden" : "No garden modules found."); // CHANGE
        setButtonDisabled(entry.createGardenBtn, false, "Create a garden with companion team, task, and roadmap workspaces."); // CHANGE
        setGardenActionControlsDisabled(entry, true); // CHANGE
        setYearActionControlsDisabled(entry, true); // CHANGE: focus fallback is resolved after empty-state navigation is visible.
        if (!gardenPickerOpen) closeGardenPicker(entry);
        else renderGardenPickerPopover(entry, context || {});
        renderToolbarAvailability(entry); // CHANGE
        entry.wrap.style.display = "block";
        positionViewportToolbar(entry);
    }

    function renderViewportToolbar(moduleCell) {
        const entry = ensureViewportToolbar();
        if (!entry || !moduleCell) return;
        refreshToolbarHelp(entry); // NEW: supported Team/Task help can appear after the toolbar was built in Garden.
        const name = gardenLabel(moduleCell); entry.gardenPickerName.textContent = name; entry.gardenPickerBtn.setAttribute('aria-label', 'Select garden: ' + name); // CHANGE: rendering also refreshes renamed gardens and the full accessible name.
        entry.gardenPickerWrap.style.display = "block"; // CHANGE: switching gardens remains available during selection.
        setButtonDisabled(entry.gardenPickerBtn, false, 'Select garden: ' + name); // CHANGE: the tooltip preserves the full name when the visible label is truncated.
        if (gardenPickerOpen) renderGardenPickerPopover(entry, lastToolbarContext || {}); // NEW
        entry.createGardenBtn.style.display = "none";
        const year = getToolbarYear(moduleCell);
        const activeWorkspace = getActiveWorkspaceForSelection(moduleCell) || "garden"; // CHANGE: only this garden's selected companions determine its workspace.
        const gardenToolsDisabled = !!graph.__trellisGeographic?.active() || activeWorkspace === "tasks" || activeWorkspace === "team" || activeWorkspace === "roadmap"; // CHANGE
        refreshCanvasViewControls(); // CHANGE: harvest visibility follows the active garden in every workspace.
        const yearControlsDisabled = !!graph.__trellisGeographic?.active() || activeWorkspace === "team" || activeWorkspace === "roadmap"; // CHANGE: linked Task workspace can still drive the garden year
        setGardenActionControlsDisabled(entry, gardenToolsDisabled, gardenToolsDisabled ? WORKSPACE_DISABLED_TITLE : "");
        setYearActionControlsDisabled(entry, yearControlsDisabled, yearControlsDisabled ? WORKSPACE_DISABLED_TITLE : "");
        const taskApi = taskManagerApi();
        if (taskApi && typeof taskApi.setActiveDashboardContext === "function") taskApi.setActiveDashboardContext(moduleCell, year);
        const taskBoards = taskApi && typeof taskApi.listBoardsForGarden === "function" ? (taskApi.listBoardsForGarden(moduleCell) || []) : [];
        const taskSummary = taskApi && typeof taskApi.unseenCreatedSummaryForGarden === "function" ? taskApi.unseenCreatedSummaryForGarden(moduleCell) : { hidden: true, total: 0, boards: [] };
        const summaryByBoardId = new Map((taskSummary.boards || []).map(function (entry) { return [String(entry.boardId || ""), entry]; }));
        const preferredBoardId = selectedTaskBoardIdForGarden(moduleCell, taskBoards, entry.taskBoardSelect.value, selectedTaskBoardIdForSelection()); // CHANGE
        let selectedBoardId = "";
        entry.yearLabel.textContent = String(year);
        renderWorkspaceSwitcher(entry, activeWorkspace, taskSummary); // NEW
        entry.taskBoardSelect.innerHTML = "";
        taskBoards.forEach(function (board) {
            const id = cellId(board);
            const summary = summaryByBoardId.get(id) || { boardId: id, name: getCellAttr(board, "label", "") || "Kanban", count: 0, years: [] };
            const option = document.createElement("option");
            option.value = id;
            option.textContent = taskBoardOptionLabel(summary);
            if (id && id === preferredBoardId) selectedBoardId = id;
            entry.taskBoardSelect.appendChild(option);
        });
        if (!selectedBoardId && taskBoards.length) selectedBoardId = cellId(taskBoards[0]);
        if (selectedBoardId) entry.taskBoardSelect.value = selectedBoardId; // CHANGE: render reflects remembered/default board without persisting defaults
        const showTaskBoardSelect = activeWorkspace === "tasks" && taskBoards.length > 1; // NEW: board chooser is scoped to the active Tasks workspace
        entry.taskBoardSelect.style.display = showTaskBoardSelect ? "" : "none"; // CHANGE
        entry.taskBoardSelect.disabled = !taskApi || !showTaskBoardSelect; // CHANGE
        entry.taskBoardSelect.style.opacity = entry.taskBoardSelect.disabled ? "0.45" : "1";
        entry.taskBoardSelect.style.cursor = entry.taskBoardSelect.disabled ? "not-allowed" : "pointer";
        entry.taskBoardSelect.title = "Task Boards"; // CHANGE
        entry.messagesBtn.textContent = messagesButtonLabel(moduleCell);
        setButtonDisabled(entry.messagesBtn, false, "Review access requests"); // CHANGE: access messages are relevant in every linked workspace. // CHANGE
        applyToolbarActiveButtonState(entry.irrigationBtn, activeIrrigationModuleMatches(moduleCell));
        const allocateStatus = allocationPlanStatus(moduleCell, year); // CHANGE: gate Allocate from the selected year's saved crop plan.
        setButtonDisabled(entry.allocateBtn, gardenToolsDisabled || !allocateStatus.enabled, gardenToolsDisabled ? WORKSPACE_DISABLED_TITLE : allocateStatus.title); // CHANGE
        const shareState = shareSelectionState();
        setButtonDisabled(entry.shareBtn, !shareState.ok, shareState.ok ? "Invite someone to selected areas" : shareState.reason); // CHANGE // CHANGE
        renderToolbarAvailability(entry); // CHANGE
        entry.wrap.style.display = "block";
        positionViewportToolbar(entry);
        const moduleId = cellId(moduleCell); // CHANGE: consume queued module-specific flashes only while rendering an active module.
        const pendingFlash = pendingPlanButtonFlashByModuleId.get(moduleId); // CHANGE
        if (pendingFlash) { // CHANGE
            pendingPlanButtonFlashByModuleId.delete(moduleId); // CHANGE
            flashPlanButton(entry, moduleId, pendingFlash.durationMs); // CHANGE
        } // CHANGE
    }

    function hideViewportToolbar() {
        closeDashboardDropdowns(); // NEW
        viewportToolbar?.exchangeControl?.dismiss(); // CHANGE: no floating explanation can outlive a hidden toolbar.
        if (viewportToolbar) viewportToolbar.wrap.style.display = "none";
        activeToolbarModule = null;
        refreshCanvasViewControls(); // NEW
    }
    function refreshSharingCount() { // NEW: online means connected devices, not editor presence.
        if (!viewportToolbar || !viewportToolbar.syncBtn) return;
        const sharing = window.Trellis && window.Trellis.sharing;
        const summary = sharing?.getSyncSummary?.() || { tone: 'yellow', statusText: 'Checking connection' }, button = viewportToolbar.syncBtn; // CHANGE: all compact status surfaces share the renderer's interpretation.
        button.style.display = sharing ? 'inline-flex' : 'none'; // CHANGE
        const dot = button.querySelector('[data-sync-dot]'), colors = { white: '#fff', green: 'var(--trellis-green,#188038)', yellow: '#eab308', red: 'var(--trellis-red,#b91c1c)' }; // NEW
        if (dot && dot.dataset.syncDot !== summary.tone) { dot.dataset.syncDot = summary.tone; dot.style.background = colors[summary.tone] || colors.yellow; } // NEW: unchanged observations leave the mounted indicator alone.
        const label = 'Sync: ' + summary.statusText; if (button.getAttribute('aria-label') !== label) { button.setAttribute('aria-label', label); button.title = label; } // CHANGE: expose meaning without changing the visible label.
    }

    function refreshViewportToolbarForSelection() {
        toolbarRefreshTimer = null;
        if (!dashboardDiagramIsOpen()) { hideViewportToolbar(); return; }
        const entry = ensureViewportToolbar(); // NEW
        if (!entry) return; // NEW
        const drawing = window.TrellisContentPolicy?.isWorkspace?.(ui) === false; // NEW
        entry.leftControls.style.display = drawing ? 'none' : 'flex'; // NEW
        entry.returnButton.style.display = drawing ? 'inline-flex' : 'none'; // NEW
        if (drawing) { // NEW
            // Keep project actions available without offering garden creation on an empty drawing.
            entry.returnButton.textContent = 'Go to ' + (ui.pages[0].getName() || 'Page 1'); // NEW
            lastToolbarContext = null; // NEW
            renderBlankViewportToolbar({}); // NEW
            entry.availabilityNote.hidden = true; // NEW
            return; // NEW
        } // NEW
        const context = resolveDashboardToolbarContext();
        if (activeToolbarModule !== (context.moduleCell || null)) closeDashboardDropdowns(); // NEW: inventory options must not retain the previous garden.
        lastToolbarContext = context;
        if (!context.moduleCell) { renderBlankViewportToolbar(context); return; }
        saveResolvedGardenSelection(context); // NEW: remember direct, descendant, and unambiguous linked garden contexts.
        activeToolbarModule = context.moduleCell;
        renderViewportToolbar(context.moduleCell);
    }

    function scheduleViewportToolbarRefresh() {
        if (dashboardDisposed) return; // NEW: window events must not resurrect controls after graph disposal.
        if (toolbarRefreshTimer) return;
        toolbarRefreshTimer = setTimeout(refreshViewportToolbarForSelection, 0);
    }

    function handleDashboardDiagramOpened() {
        closeDashboardDropdowns(); // NEW
        startupGardenFocusDone = false;
        gardenPickerOpen = false;
        gardenPickerSearchText = "";
        scheduleViewportToolbarRefresh();
        scheduleStartupGardenFocus();
    }

    // -------------------- View/model event wiring --------------------

    function handlePlanButtonFlashRequested(event) { // CHANGE
        const detail = event && event.detail || {};
        const moduleId = String(detail.moduleCellId || "");
        if (!moduleId) return;
        pendingPlanButtonFlashByModuleId.set(moduleId, { durationMs: Math.max(500, Number(detail.durationMs) || 2000) });
        if (activeToolbarModule && cellId(activeToolbarModule) === moduleId && viewportToolbar) {
            const pending = pendingPlanButtonFlashByModuleId.get(moduleId);
            pendingPlanButtonFlashByModuleId.delete(moduleId);
            flashPlanButton(viewportToolbar, moduleId, pending.durationMs);
        } else {
            scheduleViewportToolbarRefresh();
        }
    } // CHANGE

    graph.addListener && graph.addListener("trellisClustersChanged", scheduleViewportToolbarRefresh); // NEW
    window.addEventListener('trellisTaskReadStateChanged',scheduleViewportToolbarRefresh); // NEW
    window.addEventListener("trellisSharingStatusChanged", refreshSharingCount); // NEW
    if (graph.getSelectionModel && graph.getSelectionModel().addListener) {
        graph.getSelectionModel().addListener(mxEvent.CHANGE, scheduleViewportToolbarRefresh);
    }
    if (model.addListener) {
        model.addListener(mxEvent.CHANGE, scheduleViewportToolbarRefresh);
    }
    if (ui.editor && typeof ui.editor.addListener === "function") {
        ui.editor.addListener("fileLoaded", handleDashboardDiagramOpened);
    }
    window.addEventListener("resize", scheduleViewportToolbarRefresh);
    window.addEventListener("trellisUsersStoreChanged", scheduleViewportToolbarRefresh);
    function handleDashboardSessionChanged() { cancelStaleShareAttempt(); scheduleViewportToolbarRefresh(); } // NEW: switch personal controls and retire invitations from the previous user.
    window.addEventListener("trellisUsersSessionChanged", handleDashboardSessionChanged); // CHANGE
    window.addEventListener("trellisPlantGrowthReady", scheduleViewportToolbarRefresh); // NEW
    function handleCanvasPreferenceStorage(event) { if (event.key == null || event.key.startsWith('trellis.illustrated.v1:') || event.key.startsWith('trellis.currentGrowth.v1:') || event.key.startsWith('trellis.showLinks.v1:') || event.key.startsWith('trellis.structureSideLengths.v1:') || event.key.startsWith('trellis.objectAttribution:') || event.key.startsWith('trellis.personal.v1:')) scheduleViewportToolbarRefresh(); } // CHANGE: include authorship changes from another editor window.
    window.addEventListener('storage', handleCanvasPreferenceStorage); // NEW
    graph.addListener('trellisPlantingLinkingReady', scheduleViewportToolbarRefresh); // NEW: plugin loading order must not leave Show links disabled.
    for (const event of ['trellisStructuresReady', 'trellisGardenScaleReady', 'trellisStructureLengthsChanged', 'trellisObjectAttributionChanged']) graph.addListener(event, scheduleViewportToolbarRefresh); // CHANGE
    function closeCanvasOptionsForNavigation() { // CHANGE: page/file navigation releases detached dropdowns and stale invitations.
        cancelStaleShareAttempt(); // CHANGE
        const invitation = graph.__trellisShareInvitation; // NEW
        if (invitation && !invitation.__trellisSharePreview.matchesContext()) closeShareDialog(invitation, false); // NEW
        closeCanvasViewOptions(); closeDashboardDropdowns(); scheduleViewportToolbarRefresh(); // CHANGE
    } // CHANGE
    for (const event of ['fileLoaded', 'pageSelected', 'pageRenamed']) ui.editor?.addListener?.(event, closeCanvasOptionsForNavigation); // CHANGE
    window.TrellisGeographic?.install(ui, scheduleViewportToolbarRefresh); // NEW
    const destroyDashboardGraph = graph.destroy; // NEW
    graph.destroy = function () { // NEW
        closeDashboardDropdowns(); // NEW
        graph.__trellisGeographic?.dispose(); // NEW
        if (graph.__trellisShareInvitation) closeShareDialog(graph.__trellisShareInvitation, false); // NEW
        viewportToolbar?.exchangeControl?.dispose(); // CHANGE: release Exchange listeners and reject late availability results.
        dashboardDisposed = true; pendingShareAttempt = null; clearTimeout(toolbarRefreshTimer); canvasToolbarObserver?.disconnect(); canvasViewControls?.dispose(); // CHANGE: dispose the detached popover and document listeners too.
        window.removeEventListener('trellisUsersSessionChanged', handleDashboardSessionChanged); window.removeEventListener('trellisPlantGrowthReady', scheduleViewportToolbarRefresh); // CHANGE
        window.removeEventListener('storage', handleCanvasPreferenceStorage); // NEW
        window.removeEventListener('resize', scheduleViewportToolbarRefresh);
        toolbarBoundsObserver?.disconnect();
        for (const event of ['trellisTaskReadStateChanged', 'trellisTaskBoardSeenStateChanged', 'trellisUsersStoreChanged', IRRIGATION_MODE_CHANGED_EVENT]) window.removeEventListener(event, scheduleViewportToolbarRefresh); // CHANGE
        window.removeEventListener('trellisSharingStatusChanged', refreshSharingCount); window.removeEventListener(PLAN_BUTTON_FLASH_EVENT, handlePlanButtonFlashRequested); // CHANGE
        planButtonFlashTimersByModuleId.forEach(clearTimeout); planButtonFlashTimersByModuleId.clear(); pendingPlanButtonFlashByModuleId.clear(); // CHANGE
        clearTimeout(startupFocusTimer); // CHANGE
        model.removeListener?.(scheduleViewportToolbarRefresh); graph.getSelectionModel()?.removeListener?.(scheduleViewportToolbarRefresh);
        ui.editor?.removeListener?.(handleDashboardDiagramOpened); // CHANGE
        graph.removeListener(scheduleViewportToolbarRefresh); ui.editor?.removeListener?.(closeCanvasOptionsForNavigation); // NEW
        return destroyDashboardGraph.apply(this, arguments); // NEW
    }; // NEW: release detached controls and prevent pending refreshes from recreating them.
    window.addEventListener("trellisTaskBoardSeenStateChanged", scheduleViewportToolbarRefresh);
    window.addEventListener(IRRIGATION_MODE_CHANGED_EVENT, scheduleViewportToolbarRefresh);
    window.addEventListener(PLAN_BUTTON_FLASH_EVENT, handlePlanButtonFlashRequested); // CHANGE
    // The toolbar lives on the body. Scrolling the diagram cannot move its host.
    const toolbarBoundsObserver = typeof ResizeObserver === 'function' && graph.container
        ? new ResizeObserver(() => { if (!dashboardDisposed) positionViewportToolbar(viewportToolbar); }) : null;
    toolbarBoundsObserver?.observe(graph.container);
    scheduleViewportToolbarRefresh();
    scheduleStartupGardenFocus();

});
