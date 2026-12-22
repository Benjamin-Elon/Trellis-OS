/** Shared Year Planner domain mechanics, extracted unchanged except for date-only UTC arithmetic. */ // NEW
/** Local-suffixed method names remain for existing consumers; their values now represent calendar dates. */ // NEW
(function (root) { // NEW
    'use strict'; // NEW
    /** Reads accepted planting cells through an injected model; this core never writes garden data or accesses UI. */ // NEW
    function create({ model, getCellAttr, allocation = root.TrellisAllocationCore, onDiagnostic = null, gardenModules = module => [module], cellKey = null, commercialEnabled = () => true } = {}) { // CHANGE: inject trusted project policy without attaching it to authored plans.
        if (!allocation) throw new Error('Shared allocation mechanics are required.'); // NEW
        const EPS = 0.0001; // NEW
        const PACKAGE_BASE_OPTIONS = ['g', 'kg', 'ounce', 'pound', 'plant'].map(value => ({ value, label: value })); // NEW
        const Env = { model }, DiagramStore = { getCellAttr }; // NEW
        const PlanMath = (() => {
            function pushWarn(warns, msg) {
                if (!warns) return;
                warns.push(String(msg || ""));
            }

            function hasYmd(s) {
                return /^\d{4}-\d{2}-\d{2}$/.test(String(s || "").trim());
            }

            function toIsoDateLocal(d) {
                const y = d.getUTCFullYear(); // CHANGE: calendar dates use UTC fields.
                const m = String(d.getUTCMonth() + 1).padStart(2, "0"); // CHANGE: calendar dates use UTC fields.
                const da = String(d.getUTCDate()).padStart(2, "0"); // CHANGE: calendar dates use UTC fields.
                return `${y}-${m}-${da}`;
            }

            function parseYmdLocalToMs(ymd) {
                const s = String(ymd || "").trim();
                if (!s) return NaN;
                const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
                if (!m) return NaN;
                const y = Number(m[1]), mo = Number(m[2]) - 1, d = Number(m[3]);
                const dt = new Date(Date.UTC(y, mo, d)) /* CHANGE: date-only calendar arithmetic is independent of this computer’s timezone. */;
                const t = dt.getTime();
                return Number.isFinite(t) ? t : NaN;
            }

            function addDaysMs(ms, days) {
                return ms + (days * 24 * 60 * 60 * 1000);
            }

            // Scheduled annuals store the first free day. Planner ranges (including manual inputs)
            // describe the last day with supply. Convert only at this boundary.
            function lastHarvestDay(start, endExclusive) {
                if (!hasYmd(endExclusive) || (hasYmd(start) && start >= endExclusive)) return "";
                return toIsoDateLocal(new Date(addDaysMs(parseYmdLocalToMs(endExclusive), -1)));
            }

            function buildWeekStartsForYearLocal(year, weekStartDow /* 0=Sun..6=Sat */) {
                const start = new Date(Date.UTC(year, 0, 1)) /* CHANGE: date-only calendar arithmetic is independent of this computer’s timezone. */;
                const startDow = start.getUTCDay(); // CHANGE: calendar dates use UTC fields.
                const delta = (7 + (startDow - weekStartDow)) % 7;
                const firstWeekStart = new Date(Date.UTC(year, 0, 1 - delta)) /* CHANGE: date-only calendar arithmetic is independent of this computer’s timezone. */;

                const out = [];
                for (let i = 0; i < 60; i++) {
                    const d = new Date(Date.UTC(firstWeekStart.getUTCFullYear(), firstWeekStart.getUTCMonth(), firstWeekStart.getUTCDate() + i * 7)) /* CHANGE: date-only calendar arithmetic is independent of this computer’s timezone. */;
                    out.push({ iso: toIsoDateLocal(d), ms: d.getTime() });
                    if (d.getUTCFullYear() > year + 1) break; // CHANGE: calendar dates use UTC fields.
                }

                const yearStartMs = new Date(Date.UTC(year, 0, 1)) /* CHANGE: date-only calendar arithmetic is independent of this computer’s timezone. */.getTime();
                const yearEndExMs = new Date(Date.UTC(year + 1, 0, 1)) /* CHANGE: date-only calendar arithmetic is independent of this computer’s timezone. */.getTime();
                return out.filter(w => w.ms < yearEndExMs && addDaysMs(w.ms, 7) > yearStartMs);
            }

            function weekIndexForDate(weekStarts, dateYmd) {
                const t = parseYmdLocalToMs(dateYmd);
                if (!Number.isFinite(t)) return -1;
                for (let i = 0; i < weekStarts.length; i++) {
                    const a = weekStarts[i].ms;
                    const b = addDaysMs(a, 7);
                    if (t >= a && t < b) return i;
                }
                return -1;
            }

            const DAY_MS = 24 * 60 * 60 * 1000;
            const WEEK_MS = 7 * DAY_MS;

            function weekRangeForWindowClamped(weekStarts, fromYmd, toYmd) {
                if (!Array.isArray(weekStarts) || !weekStarts.length) return null;
                if (!hasYmd(fromYmd) || !hasYmd(toYmd)) return null;

                const t0 = parseYmdLocalToMs(fromYmd);
                const t1 = parseYmdLocalToMs(toYmd);
                if (!Number.isFinite(t0) || !Number.isFinite(t1)) return null;

                const winStart = Math.min(t0, t1);
                const winEndEx = addDaysMs(Math.max(t0, t1), 1);

                let a = -1;
                let b = -1;

                for (let i = 0; i < weekStarts.length; i++) {
                    const ws = weekStarts[i].ms;
                    const we = addDaysMs(ws, 7);
                    const overlaps = winStart < we && winEndEx > ws;
                    if (!overlaps) continue;
                    if (a < 0) a = i;
                    b = i;
                }

                return (a >= 0 && b >= 0) ? { a, b } : null;
            }

            function weekStartMsForDate(dateYmd, weekStartDow) {
                const t = parseYmdLocalToMs(dateYmd);
                if (!Number.isFinite(t)) return NaN;

                const d = new Date(t);
                const dow = d.getUTCDay(); // CHANGE: calendar dates use UTC fields.
                const delta = (7 + (dow - weekStartDow)) % 7;
                return addDaysMs(t, -delta);
            }

            function weekOffsetFromWindowStart(weekStarts, i, fromYmd, weekStartDow) {
                const startWeekMs = weekStartMsForDate(fromYmd, weekStartDow);
                if (!Number.isFinite(startWeekMs)) return 0;

                const diff = Number(weekStarts[i].ms) - startWeekMs;
                if (!Number.isFinite(diff)) return 0;

                return Math.max(0, Math.round(diff / WEEK_MS));
            }

            function findCrop(plan, cropId) {
                const list = (plan && plan.crops) ? plan.crops : [];
                return list.find(c => c && c.id === cropId) || null;
            }

            function normalizePackageUnitKey(unit) {
                return String(unit || "").trim().toLowerCase();
            } // CHANGE: demand-like rows may only use package units explicitly defined by the crop.

            function packageUnitOptions(crop) {
                const options = [];
                const seen = new Set();
                for (const pkg of ((crop && crop.packages) || [])) {
                    const unit = String(pkg && pkg.unit || "").trim();
                    const key = normalizePackageUnitKey(unit);
                    if (!key || seen.has(key)) continue;
                    seen.add(key);
                    options.push({ value: unit, label: unit });
                }
                return options;
            } // CHANGE: package rows are the single source of selectable quantity units.

            function hasPackageUnit(crop, unit) {
                const key = normalizePackageUnitKey(unit);
                if (!key) return false;
                return ((crop && crop.packages) || []).some(pkg => normalizePackageUnitKey(pkg && pkg.unit) === key);
            } // CHANGE

            function resolveUnitToKgPerUnit(crop, unit) {
                const u = normalizePackageUnitKey(unit);
                if (!u) return NaN;

                const packs = (crop && crop.packages) ? crop.packages : [];
                const p = packs.find(x => normalizePackageUnitKey(x && x.unit) === u);
                if (!p) return NaN;

                const baseType = String(p.baseType || "").trim().toLowerCase();
                const baseQty = Number(p.baseQty);
                if (!Number.isFinite(baseQty) || baseQty <= 0) return NaN;

                if (baseType === "g") return baseQty / 1000;
                if (baseType === "kg") return baseQty;
                if (baseType === "ounce") return baseQty * 0.028349523125;
                if (baseType === "pound") return baseQty * 0.45359237;

                if (baseType === "plant" || baseType === "plants") {
                    const kgPerPlant = Number(crop.kgPerPlant);
                    if (!Number.isFinite(kgPerPlant) || kgPerPlant <= 0) return NaN;
                    return baseQty * kgPerPlant;
                }

                return NaN;
            }

            function resolvePackagePriceForUnit(crop, unit) {
                const u = normalizePackageUnitKey(unit);
                if (!u) return NaN;
                const packs = Array.isArray(crop && crop.packages) ? crop.packages : [];
                const pkg = packs.find(item => normalizePackageUnitKey(item && item.unit) === u);
                if (!pkg || pkg.price === "" || pkg.price === null || pkg.price === undefined) return NaN;
                const price = Number(pkg.price);
                return Number.isFinite(price) && price >= 0 ? price : NaN;
            }

            function addKgAcrossWeeks(series, weekStarts, fromYmd, toYmd, kgPerWeek) {
                const wr = weekRangeForWindowClamped(weekStarts, fromYmd, toYmd);
                if (!wr) return;

                for (let i = wr.a; i <= wr.b; i++) series[i] += kgPerWeek;
            }

            // The first and last buckets can include days owned by an adjacent plan.
            function demandYear(weekStarts) {
                return new Date(weekStarts[Math.floor(weekStarts.length / 2)]?.ms).getUTCFullYear();
            }

            function addDailyDemandAcrossWeeks(series, weekStarts, fromYmd, toYmd, kgPerOccurrence, everyN) {
                if (!Array.isArray(series) || !Array.isArray(weekStarts)) return false;
                if (!hasYmd(fromYmd) || !hasYmd(toYmd) || fromYmd > toYmd) return false;
                const kg = Number(kgPerOccurrence);
                const interval = Math.max(1, Math.trunc(Number(everyN) || 1));
                if (!Number.isFinite(kg) || kg <= 0) return false;
                const match = String(fromYmd).match(/^(\d{4})-(\d{2})-(\d{2})$/);
                if (!match) return false;
                const anchor = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
                const endMatch = String(toYmd).match(/^(\d{4})-(\d{2})-(\d{2})$/);
                const end = Date.UTC(Number(endMatch[1]), Number(endMatch[2]) - 1, Number(endMatch[3]));
                let added = false;
                const year = demandYear(weekStarts);
                const step = interval * DAY_MS;
                const first = anchor + Math.max(0, Math.ceil((Date.UTC(year, 0, 1) - anchor) / step)) * step;
                const last = Math.min(end, Date.UTC(year + 1, 0, 1) - DAY_MS);
                for (let day = first; day <= last; day += step) {
                    const date = new Date(day);
                    const ymd = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`; // CHANGE: calendar dates use UTC fields.
                    const index = weekIndexForDate(weekStarts, ymd);
                    if (index < 0) continue;
                    series[index] += kg;
                    added = true;
                }
                return added;
            }

            function addWeeklyDemandAcrossWeeks(series, weekStarts, fromYmd, toYmd, kgPerOccurrence, everyN, weekStartDow) {
                const wr = weekRangeForWindowClamped(weekStarts, fromYmd, toYmd);
                const kg = Number(kgPerOccurrence);
                const interval = Math.max(1, Math.trunc(Number(everyN) || 1));
                if (!wr || !Number.isFinite(kg) || kg <= 0) return false;
                let added = false;
                const year = demandYear(weekStarts), start = parseYmdLocalToMs(fromYmd);
                for (let i = wr.a; i <= wr.b; i++) {
                    // A partial week belongs to the year of its first active day.
                    if (new Date(Math.max(start, weekStarts[i].ms)).getUTCFullYear() !== year) continue;
                    const offset = weekOffsetFromWindowStart(weekStarts, i, fromYmd, weekStartDow);
                    if (offset % interval !== 0) continue;
                    series[i] += kg;
                    added = true;
                }
                return added;
            }

            function addMonthlyDemandAcrossWeeks(series, weekStarts, fromYmd, toYmd, kgPerMonth, everyN) {
                if (!Array.isArray(series) || !Array.isArray(weekStarts)) return false;
                if (!hasYmd(fromYmd) || !hasYmd(toYmd) || fromYmd > toYmd) return false;
                const kg = Number(kgPerMonth);
                const interval = Math.max(1, Math.trunc(Number(everyN) || 1));
                if (!Number.isFinite(kg) || kg <= 0) return false;
                const fromParts = String(fromYmd).split("-").map(Number);
                const toParts = String(toYmd).split("-").map(Number);
                const anchorMonth = fromParts[0] * 12 + fromParts[1] - 1;
                const lastMonth = toParts[0] * 12 + toParts[1] - 1;
                let added = false;
                const january = demandYear(weekStarts) * 12;
                const firstMonth = anchorMonth + Math.max(0, Math.ceil((january - anchorMonth) / interval)) * interval;
                for (let monthKey = firstMonth; monthKey <= Math.min(january + 11, lastMonth); monthKey += interval) {
                    const year = Math.floor(monthKey / 12);
                    const monthIndex = monthKey % 12;
                    const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate(); // CHANGE: calendar dates use UTC fields.
                    const activeStart = monthKey === anchorMonth ? fromParts[2] : 1;
                    const activeEnd = monthKey === lastMonth ? toParts[2] : daysInMonth;
                    for (let day = activeStart; day <= activeEnd; day++) {
                        const ymd = `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                        const index = weekIndexForDate(weekStarts, ymd);
                        if (index < 0) continue;
                        series[index] += kg / daysInMonth;
                        added = true;
                    }
                }
                return added;
            }

            function addDemandAcrossWeeks(series, weekStarts, line, kgPerUnit, weekStartDow) {
                const qtyKg = Number(line && line.qty) * Number(kgPerUnit);
                const everyN = Math.max(1, Math.trunc(Number(line && line.everyN) || 1));
                if (line && line.frequency === "day") return addDailyDemandAcrossWeeks(series, weekStarts, line.from, line.to, qtyKg, everyN);
                if (line && line.frequency === "month") return addMonthlyDemandAcrossWeeks(series, weekStarts, line.from, line.to, qtyKg, everyN);
                return addWeeklyDemandAcrossWeeks(series, weekStarts, line && line.from, line && line.to, qtyKg, everyN, weekStartDow);
            }

            function addTotalKgAcrossWindowProrated(series, weekStarts, fromYmd, toYmd, totalKg, selectedYear) {
                if (!Array.isArray(series) || !Array.isArray(weekStarts)) return false;
                if (!hasYmd(fromYmd) || !hasYmd(toYmd)) return false;

                const total = Number(totalKg);
                if (!Number.isFinite(total) || total <= 0) return false;

                const y = Number(selectedYear);
                if (!Number.isFinite(y)) return false;

                const t0 = parseYmdLocalToMs(fromYmd);
                const t1 = parseYmdLocalToMs(toYmd);
                if (!Number.isFinite(t0) || !Number.isFinite(t1)) return false;
                if (t0 > t1) return false;

                const winStart = t0;
                const winEndEx = addDaysMs(t1, 1);

                const yearStart = parseYmdLocalToMs(`${y}-01-01`);
                const yearEndEx = parseYmdLocalToMs(`${y + 1}-01-01`);
                if (!Number.isFinite(yearStart) || !Number.isFinite(yearEndEx)) return false;

                const fullDays = Math.max(1, Math.round((winEndEx - winStart) / DAY_MS));
                let added = false;

                for (let i = 0; i < weekStarts.length; i++) {
                    const ws = Number(weekStarts[i].ms);
                    if (!Number.isFinite(ws)) continue;

                    const we = addDaysMs(ws, 7);

                    const overlapStart = Math.max(winStart, ws, yearStart);
                    const overlapEnd = Math.min(winEndEx, we, yearEndEx);
                    if (overlapStart >= overlapEnd) continue;

                    const overlapDays = Math.max(0, (overlapEnd - overlapStart) / DAY_MS);
                    if (!(overlapDays > 0)) continue;

                    series[i] += total * (overlapDays / fullDays);
                    added = true;
                }

                return added;
            }

            /**
             * Simulates weekly FIFO inventory for one crop without changing its harvest series.
             * Shelf life is approximated in whole weekly buckets; harvest remains usable in its harvest week.
             */
            function buildUsableSupplySeries(harvestSeries, targetSeries, shelfLifeDays, weekStarts) {
                const harvest = Array.isArray(harvestSeries) ? harvestSeries : [];
                const target = Array.isArray(targetSeries) ? targetSeries : [];
                const weeks = Array.isArray(weekStarts) ? weekStarts : [];
                const length = Math.max(harvest.length, target.length, weeks.length);
                const lifetimeWeeks = Math.max(1, Math.ceil(Math.max(0, Number(shelfLifeDays) || 0) / 7));
                const availableSupply = Array(length).fill(0);
                const usableSupply = Array(length).fill(0);
                const short = Array(length).fill(0);
                const surplus = Array(length).fill(0);
                const expired = Array(length).fill(0);
                const endingInventory = Array(length).fill(0);
                const inventory = [];

                for (let weekIndex = 0; weekIndex < length; weekIndex++) {
                    const harvestedKg = Math.max(0, Number(harvest[weekIndex]) || 0);
                    if (harvestedKg > 0) {
                        inventory.push({ kg: harvestedKg, expiresWeek: weekIndex + lifetimeWeeks });
                    }

                    while (inventory.length && inventory[0].expiresWeek <= weekIndex) {
                        expired[weekIndex] += inventory.shift().kg;
                    }

                    availableSupply[weekIndex] = inventory.reduce((sum, batch) => sum + batch.kg, 0);
                    let demandRemaining = Math.max(0, Number(target[weekIndex]) || 0);

                    while (demandRemaining > 0 && inventory.length) {
                        const batch = inventory[0];
                        const usedKg = Math.min(demandRemaining, batch.kg);
                        batch.kg -= usedKg;
                        demandRemaining -= usedKg;
                        usableSupply[weekIndex] += usedKg;
                        if (batch.kg <= 1e-9) inventory.shift();
                    }

                    short[weekIndex] = demandRemaining;
                    endingInventory[weekIndex] = inventory.reduce((sum, batch) => sum + batch.kg, 0);
                    surplus[weekIndex] = endingInventory[weekIndex];
                }

                return { availableSupply, usableSupply, short, surplus, expired, endingInventory };
            }

            function buildPlanChartModel(weekly, cropId, options) {
                const scope = String(options && options.scope || "combined"); // NEW: Plan Check can inspect self, CSA, sales, or combined demand.
                const source = cropId && weekly && weekly.perCrop
                    ? (weekly.perCrop.get(cropId) || weekly.perCrop.get(String(cropId)))
                    : null;
                const weeks = weekly && Array.isArray(weekly.weeks) ? weekly.weeks : [];
                const target = source ? scopedSeries(source, scope, "target") : scopedWeeklySeries(weekly, scope, "target"); // CHANGE
                const harvest = source ? source.supply : (weekly && weekly.supplyTotal) || [];
                const available = source ? source.availableSupply : (weekly && weekly.availableSupplyTotal) || [];
                const usable = source ? scopedSeries(source, scope, "usableSupply") : scopedWeeklySeries(weekly, scope, "usableSupply"); // CHANGE
                const short = source ? scopedSeries(source, scope, "short") : scopedWeeklySeries(weekly, scope, "short"); // CHANGE
                const surplus = source ? source.surplus : (weekly && weekly.surplusTotal) || [];
                const expired = source ? source.expired : (weekly && weekly.expiredTotal) || [];
                const endingInventory = source ? source.endingInventory : (weekly && weekly.endingInventoryTotal) || [];

                return weeks.map((week, index) => ({
                    week: week && week.iso ? String(week.iso) : "",
                    targetKg: Math.max(0, Number(target[index]) || 0),
                    harvestKg: Math.max(0, Number(harvest[index]) || 0),
                    availableSupplyKg: Math.max(0, Number(available[index]) || 0),
                    usableSupplyKg: Math.max(0, Number(usable[index]) || 0),
                    shortKg: Math.max(0, Number(short[index]) || 0),
                    surplusKg: Math.max(0, Number(surplus[index]) || 0),
                    expiredKg: Math.max(0, Number(expired[index]) || 0),
                    endingInventoryKg: Math.max(0, Number(endingInventory[index]) || 0)
                }));
            }

            function scopedSeries(source, scope, field) {
                if (!source) return [];
                const suffix = field.charAt(0).toUpperCase() + field.slice(1);
                if (scope === "self") return source["self" + suffix] || [];
                if (scope === "csa") return source["csa" + suffix] || [];
                if (scope === "sales") return source["sales" + suffix] || [];
                return source[field] || [];
            } // NEW: per-crop scope series share the existing chart row shape.

            function scopedWeeklySeries(weekly, scope, field) {
                if (scope === "self") return weekly && weekly.selfSufficiency && weekly.selfSufficiency[field] || [];
                if (scope === "csa") return weekly && weekly.csa && weekly.csa[field] || [];
                if (scope === "sales") return weekly && weekly.sales && weekly.sales[field] || [];
                const map = { target: "targetTotal", usableSupply: "usableSupplyTotal", short: "shortTotal" };
                return weekly && weekly[map[field] || field] || [];
            } // NEW: aggregate scope series let Plan Check switch demand sources without redrawing logic.

            function summarizePlanChartModel(chartModel) {
                const rows = Array.isArray(chartModel) ? chartModel : [];
                const summary = {
                    targetKg: 0,
                    harvestKg: 0,
                    usableSupplyKg: 0,
                    shortKg: 0,
                    expiredKg: 0,
                    worstShortageKg: 0,
                    worstShortageWeek: "",
                    shortWeeks: 0
                };

                for (const row of rows) {
                    summary.targetKg += Math.max(0, Number(row && row.targetKg) || 0);
                    summary.harvestKg += Math.max(0, Number(row && row.harvestKg) || 0);
                    summary.usableSupplyKg += Math.max(0, Number(row && row.usableSupplyKg) || 0);
                    summary.shortKg += Math.max(0, Number(row && row.shortKg) || 0);
                    summary.expiredKg += Math.max(0, Number(row && row.expiredKg) || 0);
                    if (Number(row && row.shortKg) > 1e-9) summary.shortWeeks += 1;
                    if (Number(row && row.shortKg) > summary.worstShortageKg) {
                        summary.worstShortageKg = Number(row.shortKg);
                        summary.worstShortageWeek = String(row.week || "");
                    }
                }
                return summary;
            }

            function computePlanWeekly(plan, warns) {

                warns = Array.isArray(warns) ? warns : [];

                PlanSchema.normalizeForRuntime(plan, plan && plan.year);
                const year = Number(plan && plan.year);
                const weekStartDow = plan.weekStartDow;
                const weeks = buildWeekStartsForYearLocal(year, weekStartDow);
                const n = weeks.length;

                const targetTotal = Array(n).fill(0);
                const supplyTotal = Array(n).fill(0);
                const availableSupplyTotal = Array(n).fill(0);
                const usableSupplyTotal = Array(n).fill(0);
                const shortTotal = Array(n).fill(0);
                const surplusTotal = Array(n).fill(0);
                const expiredTotal = Array(n).fill(0);
                const endingInventoryTotal = Array(n).fill(0);
                const perCrop = new Map();
                const cropWarnings = []; // CHANGE: retain crop attribution alongside legacy warning strings, only in weekly runtime data.

                /** Records an attributable warning without changing the existing global diagnostics. */ // CHANGE
                function warnForCrop(crop, code, message, target, unit) { // CHANGE
                    pushWarn(warns, message); // CHANGE
                    cropWarnings.push({ cropId: String(crop.id), code, message, target, unit }); // CHANGE
                } // CHANGE

                function ensureCropArrays(cropId) {
                    if (!perCrop.has(cropId)) {
                        perCrop.set(cropId, { target: Array(n).fill(0), supply: Array(n).fill(0) });
                    }
                    return perCrop.get(cropId);
                }

                const crops = (plan && plan.crops) ? plan.crops : [];
                const carryoverCrops = Array.isArray(plan && plan.__carryoverCrops) ? plan.__carryoverCrops : [];
                const supplyCrops = crops.concat(carryoverCrops);

                const demandLineOrder = new Map();
                const demandChannelById = new Map(((plan && plan.demandChannels) || []).map(channel => [String(channel && channel.id || ""), channel])); // CHANGE
                const channelOrder = new Map(((plan && plan.demandChannels) || []).map((channel, index) => [String(channel && channel.id || ""), index]));
                const perDemandLine = new Map();
                const perSelfLine = new Map(); // NEW
                const perChannel = new Map();
                const perPriority = new Map();
                const selfWeekly = { target: Array(n).fill(0), usableSupply: Array(n).fill(0), short: Array(n).fill(0), groceryValue: Array(n).fill(0), fulfilledGroceryValue: Array(n).fill(0), groceryValueByCropId: new Map(), fulfilledGroceryValueByCropId: new Map() }; // NEW
                const salesWeekly = { target: Array(n).fill(0), usableSupply: Array(n).fill(0), short: Array(n).fill(0), potentialRevenue: Array(n).fill(0), fulfilledRevenue: Array(n).fill(0) }; // NEW
                const csaWeekly = { target: Array(n).fill(0), usableSupply: Array(n).fill(0), short: Array(n).fill(0), potentialRevenue: Array(n).fill(0), fulfilledRevenue: Array(n).fill(0), boxFillRatio: Array(n).fill(0), potentialRevenueByCropId: new Map(), fulfilledRevenueByCropId: new Map(), componentValuePerBox: 0, salePricePerBox: 0 };
                const csaComponentRequests = [], recipeValues = Array(n).fill(0);
                const channelLevels = allocation.priorities(plan); // CHANGE: one priority system for every channel.

                function ensureSelfValueArrays(cropId) {
                    const key = String(cropId || "");
                    if (!selfWeekly.groceryValueByCropId.has(key)) selfWeekly.groceryValueByCropId.set(key, Array(n).fill(0));
                    if (!selfWeekly.fulfilledGroceryValueByCropId.has(key)) selfWeekly.fulfilledGroceryValueByCropId.set(key, Array(n).fill(0));
                    return {
                        potential: selfWeekly.groceryValueByCropId.get(key),
                        fulfilled: selfWeekly.fulfilledGroceryValueByCropId.get(key)
                    };
                } // NEW: package prices are reused as estimated grocery value for self-use rows.

                function ensureCsaRevenueArrays(cropId) {
                    const key = String(cropId || "");
                    if (!csaWeekly.potentialRevenueByCropId.has(key)) csaWeekly.potentialRevenueByCropId.set(key, Array(n).fill(0));
                    if (!csaWeekly.fulfilledRevenueByCropId.has(key)) csaWeekly.fulfilledRevenueByCropId.set(key, Array(n).fill(0));
                    return {
                        potential: csaWeekly.potentialRevenueByCropId.get(key),
                        fulfilled: csaWeekly.fulfilledRevenueByCropId.get(key)
                    };
                }

                const selfSufficiencyEnabled = !(plan && plan.selfSufficiency && plan.selfSufficiency.enabled === false); // CHANGE
                for (const [lineIndex, line] of (selfSufficiencyEnabled ? ((plan && plan.selfSufficiency && plan.selfSufficiency.lines) || []) : []).entries()) { // CHANGE
                    const crop = findCrop(plan, line && line.cropId);
                    if (!crop) { pushWarn(warns, "Self Sufficiency line skipped (missing crop)."); continue; } // NEW
                    const qty = Number(line && line.qty);
                    if (!Number.isFinite(qty) || qty <= 0) { pushWarn(warns, `Self Sufficiency line skipped (qty missing) for ${crop.plant || crop.id}`); continue; } // NEW
                    if (!hasYmd(line.from) || !hasYmd(line.to)) { pushWarn(warns, `Self Sufficiency line skipped (missing dates) for ${crop.plant || crop.id}`); continue; } // NEW
                    if (line.from > line.to) { pushWarn(warns, `Self Sufficiency line skipped (start date after end date) for ${crop.plant || crop.id}`); continue; } // NEW
                    const kgPerUnit = resolveUnitToKgPerUnit(crop, line.unit);
                    if (!Number.isFinite(kgPerUnit)) { pushWarn(warns, `Self Sufficiency line skipped (unknown unit "${line.unit}") for ${crop.plant || crop.id}`); continue; } // NEW
                    const unitPrice = resolvePackagePriceForUnit(crop, line.unit);
                    const target = Array(n).fill(0);
                    if (!addDemandAcrossWeeks(target, weeks, line, kgPerUnit, weekStartDow)) continue;
                    if (!Number.isFinite(unitPrice)) warnForCrop(crop, "package.missing_price", `Self Sufficiency value for ${crop.plant || crop.id} ${line.unit || "unit"} counted as $0 because no matching package price is set.`, { area: "self-sufficiency", selfLineId: String(line.id || ""), selfLineIndex: lineIndex, field: "unit" }, line.unit); // CHANGE
                    const result = {
                        line,
                        cropId: String(crop.id),
                        lineIndex,
                        kgPerUnit,
                        unitPrice,
                        target,
                        usableSupply: Array(n).fill(0),
                        short: Array(n).fill(0),
                        groceryValue: target.map(value => Number.isFinite(unitPrice) ? (value / kgPerUnit) * unitPrice : 0),
                        fulfilledGroceryValue: Array(n).fill(0)
                    };
                    perSelfLine.set(String(line.id), result);
                    const cropArrays = ensureCropArrays(crop.id);
                    if (!cropArrays.selfTarget) cropArrays.selfTarget = Array(n).fill(0); // NEW
                    const cropValue = ensureSelfValueArrays(crop.id);
                    for (let i = 0; i < n; i++) {
                        cropArrays.target[i] += target[i];
                        cropArrays.selfTarget[i] += target[i];
                        selfWeekly.target[i] += target[i];
                        selfWeekly.groceryValue[i] += result.groceryValue[i];
                        cropValue.potential[i] += result.groceryValue[i];
                    }
                } // NEW: self-use demand participates in total crop requirements but remains independently reportable.

                for (const [lineIndex, line] of (commercialEnabled(year) ? ((plan && plan.demands) || []) : []).entries()) { // CHANGE: the project gate suspends commercial demand without editing saved switches.
                    demandLineOrder.set(String(line && line.id || ""), lineIndex);
                    const channel = demandChannelById.get(String(line && line.channelId || "")); // CHANGE
                    if (channel && channel.enabled === false) continue; // CHANGE
                    const crop = findCrop(plan, line && line.cropId);
                    if (!crop) { pushWarn(warns, "Demand line skipped (missing crop)."); continue; }
                    const qty = Number(line && line.qty);
                    if (!Number.isFinite(qty) || qty <= 0) { pushWarn(warns, `Demand line skipped (qty missing) for ${crop.plant || crop.id}`); continue; }
                    if (!hasYmd(line.from) || !hasYmd(line.to)) { pushWarn(warns, `Demand line skipped (missing dates) for ${crop.plant || crop.id}`); continue; }
                    if (line.from > line.to) { pushWarn(warns, `Demand line skipped (start date after end date) for ${crop.plant || crop.id}`); continue; }
                    const kgPerUnit = resolveUnitToKgPerUnit(crop, line.unit);
                    if (!Number.isFinite(kgPerUnit)) { pushWarn(warns, `Demand line skipped (unknown unit "${line.unit}") for ${crop.plant || crop.id}`); continue; }
                    const unitPrice = resolvePackagePriceForUnit(crop, line.unit);
                    const target = Array(n).fill(0);
                    if (!addDemandAcrossWeeks(target, weeks, line, kgPerUnit, weekStartDow)) continue;
                    if (!Number.isFinite(unitPrice)) warnForCrop(crop, "package.missing_price", `Demand revenue for ${crop.plant || crop.id} ${line.unit || "unit"} counted as $0 because no matching package price is set.`, { area: "demand", lineId: String(line.id || ""), lineIndex, field: "unit" }, line.unit); // CHANGE
                    const result = {
                        line,
                        cropId: String(crop.id),
                        channelId: String(line.channelId || ""),
                        priority: channelLevels["sales:" + line.channelId], // CHANGE
                        kgPerUnit,
                        unitPrice,
                        target,
                        usableSupply: Array(n).fill(0),
                        short: Array(n).fill(0),
                        potentialRevenue: target.map(value => Number.isFinite(unitPrice) ? (value / kgPerUnit) * unitPrice : 0),
                        fulfilledRevenue: Array(n).fill(0)
                    };
                    perDemandLine.set(String(line.id), result);
                    const cropArrays = ensureCropArrays(crop.id);
                    if (!cropArrays.salesTarget) cropArrays.salesTarget = Array(n).fill(0); // NEW
                    for (let i = 0; i < n; i++) {
                        cropArrays.target[i] += target[i];
                        cropArrays.salesTarget[i] += target[i];
                        salesWeekly.target[i] += target[i];
                        salesWeekly.potentialRevenue[i] += result.potentialRevenue[i];
                    } // CHANGE: sales-channel demand remains scope-separable from household demand.
                }

                // CSA
                const csa = plan && plan.csa;
                if (commercialEnabled(year) && csa && csa.enabled) { // CHANGE
                    let pickups = null; // CHANGE: plans without recurrence keep their existing weekly demand buckets.
                    if (Object.hasOwn(csa, "recurrence")) { // CHANGE
                        try { pickups = allocation.planPickupDates(plan).map(day => ({ day, week: weekIndexForDate(weeks, day) })); } // CHANGE
                        catch (error) { pickups = []; pushWarn(warns, error.message); } // CHANGE
                    } // CHANGE
                    const boxes = Number(csa.boxesPerWeek);
                    if (!Number.isFinite(boxes) || boxes <= 0) {
                        pushWarn(warns, "CSA enabled but boxes/week is not set.");
                    } else {
                        const comps = csa.components || [];
                        let hasValidComponent = false;
                        for (const [componentIndex, comp] of comps.entries()) { // CHANGE
                            const crop = findCrop(plan, comp.cropId);
                            if (!crop) { pushWarn(warns, "CSA component skipped (missing crop)."); continue; }

                            const qty = Number(comp.qty);
                            if (!Number.isFinite(qty) || qty <= 0) {
                                warnForCrop(crop, "csa.component_invalid_quantity", `CSA component skipped (qty missing) for ${crop.plant || crop.id}`, { area: "csa", componentIndex, field: "qty" }); // CHANGE
                                continue;
                            }

                            const kgPerUnit = resolveUnitToKgPerUnit(crop, comp.unit);
                            if (!Number.isFinite(kgPerUnit)) {
                                pushWarn(warns, `CSA component skipped (unknown unit "${comp.unit}") for ${crop.plant || crop.id}`);
                                continue;
                            }
                            hasValidComponent = true;
                            const unitPrice = resolvePackagePriceForUnit(crop, comp.unit);
                            const componentValue = Number.isFinite(unitPrice) ? qty * unitPrice : 0;
                            if (!Number.isFinite(unitPrice)) warnForCrop(crop, "package.missing_price", `CSA component value for ${crop.plant || crop.id} ${comp.unit || "unit"} counted as $0 because no matching package price is set.`, { area: "csa", componentIndex, field: "unit" }, comp.unit); // CHANGE

                            const everyN = Math.max(1, Number(comp.everyNWeeks) || 1);
                            const from = comp.start || csa.start;
                            const to = comp.end || csa.end;

                            if (!hasYmd(from) || !hasYmd(to)) {
                                pushWarn(warns, `CSA component skipped (missing dates) for ${crop.plant || crop.id}`);
                                continue;
                            }
                            if (from > to) {
                                pushWarn(warns, `CSA component skipped (start date after end date) for ${crop.plant || crop.id}`);
                                continue;
                            }

                            const wr = PlanMath.weekRangeForWindowClamped(weeks, from, to);
                            if (!wr) continue;

                            const arr = ensureCropArrays(crop.id);
                            const componentRequest = { cropId: String(crop.id), component: comp, componentIndex, target: Array(n).fill(0), usableSupply: Array(n).fill(0), short: Array(n).fill(0), componentValuePerBox: Math.max(0, componentValue) }; // CHANGE
                            csaComponentRequests.push(componentRequest);

                            const componentWeeks = []; // CHANGE
                            if (pickups) { // CHANGE
                                try { // CHANGE
                                    for (const pickup of pickups) if (pickup.week >= 0 && allocation.componentOccurs(pickup.day, comp, csa.start, csa.end)) componentWeeks.push(pickup.week); // CHANGE
                                } catch (error) { pushWarn(warns, error.message); continue; } // CHANGE: keep an incomplete component draft open.
                            } else { // CHANGE
                                for (let i = wr.a; i <= wr.b; i++) if (weekOffsetFromWindowStart(weeks, i, from, weekStartDow) % everyN === 0) componentWeeks.push(i); // CHANGE
                            } // CHANGE
                            for (const i of componentWeeks) { // CHANGE
                                const targetKg = boxes * qty * kgPerUnit;
                                arr.target[i] += targetKg;
                                csaWeekly.target[i] += targetKg;
                                componentRequest.target[i] += targetKg;
                                recipeValues[i] += componentRequest.componentValuePerBox;
                                if (!arr.csaTarget) arr.csaTarget = Array(n).fill(0);
                                arr.csaTarget[i] += targetKg;
                            }
                        }
                        const manual = csa.salePriceMode === "manual";
                        const price = Math.max(0, Number(csa.salePricePerBox) || 0);
                        let totalValue = 0, pickupCount = 0;
                        function addPickup(week) {
                            if (week < 0) return;
                            totalValue += recipeValues[week];
                            pickupCount++;
                            csaWeekly.potentialRevenue[week] += boxes * (manual ? price : recipeValues[week]);
                        }
                        if (hasValidComponent && pickups) {
                            for (const pickup of pickups) addPickup(pickup.week);
                        } else if (hasValidComponent && csa.start <= csa.end) {
                            const range = PlanMath.weekRangeForWindowClamped(weeks, csa.start, csa.end);
                            if (range) for (let i = range.a; i <= range.b; i++) addPickup(i);
                        }
                        // The editor displays a per-box average. Revenue uses the recipe at each pickup.
                        csaWeekly.componentValuePerBox = pickupCount ? totalValue / pickupCount : 0;
                        csaWeekly.salePricePerBox = manual ? price : csaWeekly.componentValuePerBox;
                    }
                }

                // actual harvest supply
                for (const crop of supplyCrops) {
                    if (!crop || !crop.id) continue;

                    const arr = ensureCropArrays(crop.id);

                    const actualSeries = Array.isArray(crop.__actualHarvestWeeklyKg)
                        ? crop.__actualHarvestWeeklyKg
                        : null;

                    if (actualSeries && actualSeries.some(v => Number(v) > 0)) {
                        for (let i = 0; i < n; i++) {
                            arr.supply[i] += Math.max(0, Number(actualSeries[i]) || 0);
                        }
                    }
                }

                for (const crop of supplyCrops) {
                    if (!crop || !crop.id) continue;
                    const arr = ensureCropArrays(crop.id);
                    arr.availableSupply = Array(n).fill(0);
                    arr.usableSupply = Array(n).fill(0);
                    arr.short = Array(n).fill(0);
                    arr.surplus = Array(n).fill(0);
                    arr.expired = Array(n).fill(0);
                    arr.endingInventory = Array(n).fill(0);
                    arr.selfTarget = Array.isArray(arr.selfTarget) ? arr.selfTarget : Array(n).fill(0); // NEW
                    arr.selfUsableSupply = Array(n).fill(0); // NEW
                    arr.selfShort = Array(n).fill(0); // NEW
                    arr.csaUsableSupply = Array(n).fill(0);
                    arr.csaShort = Array(n).fill(0);
                    arr.salesTarget = Array.isArray(arr.salesTarget) ? arr.salesTarget : Array(n).fill(0); // NEW
                    arr.salesUsableSupply = Array(n).fill(0); // NEW
                    arr.salesShort = Array(n).fill(0); // NEW
                    arr.plantingSourcesByWeek = Array.from({ length: n }, () => new Map()); // CHANGE
                    const lifetimeWeeks = Math.max(1, Math.ceil(Math.max(0, Number(crop.shelfLifeDays) || 0) / 7));
                    const inventory = [];
                    const sourceRows = Array.isArray(crop.__actualHarvestSourceRows) ? crop.__actualHarvestSourceRows : []; // CHANGE
                    const ensureSourceMetric = (weekIndex, sourceRow) => { // CHANGE
                        if (!sourceRow || !(sourceRow.sourceId || sourceRow.cellId)) return null;
                        const sourceId = String(sourceRow.sourceId || sourceRow.cellId);
                        const weekMap = arr.plantingSourcesByWeek[weekIndex];
                        if (!weekMap.has(sourceId)) weekMap.set(sourceId, {
                            sourceId,
                            cellId: String(sourceRow.cellId || sourceId),
                            label: String(sourceRow.label || "Planting"),
                            plantName: String(sourceRow.plantName || ""), // CHANGE
                            varietyName: String(sourceRow.varietyName || ""), // CHANGE
                            bedName: String(sourceRow.bedName || ""), // CHANGE
                            plantCount: Math.max(0, Math.trunc(Number(sourceRow.plantCount) || 0)),
                            harvestStart: String(sourceRow.harvestStart || ""),
                            harvestEnd: String(sourceRow.harvestEnd || ""),
                            harvestedKg: 0,
                            carriedInKg: 0,
                            usedKg: 0,
                            endingKg: 0,
                            expiredKg: 0
                        });
                        return weekMap.get(sourceId);
                    }; // CHANGE
                    const addSourceValue = (weekIndex, sourceRow, field, kg) => { // CHANGE
                        const metric = ensureSourceMetric(weekIndex, sourceRow);
                        if (metric) metric[field] += Math.max(0, Number(kg) || 0);
                    }; // CHANGE
                    const selfResults = Array.from(perSelfLine.values()).filter(result => result.cropId === String(crop.id)); // NEW
                    const demandResults = Array.from(perDemandLine.values())
                        .filter(result => result.cropId === String(crop.id))
                        .sort((a, b) => {
                            const channelDifference = (channelOrder.get(a.channelId) ?? Number.MAX_SAFE_INTEGER) - (channelOrder.get(b.channelId) ?? Number.MAX_SAFE_INTEGER);
                            if (channelDifference) return channelDifference;
                            return (demandLineOrder.get(String(a.line.id)) ?? 0) - (demandLineOrder.get(String(b.line.id)) ?? 0);
                        });
                    let activeAllocationWeekIndex = 0; // CHANGE
                    const consume = requestedKg => {
                        let remaining = Math.max(0, Number(requestedKg) || 0);
                        let used = 0;
                        while (remaining > 0 && inventory.length) {
                            const batch = inventory[0];
                            const amount = Math.min(remaining, batch.kg);
                            batch.kg -= amount;
                            remaining -= amount;
                            used += amount;
                            addSourceValue(activeAllocationWeekIndex, batch.sourceRow, "usedKg", amount); // CHANGE
                            if (batch.kg <= 1e-9) inventory.shift();
                        }
                        return { used, short: remaining };
                    };
                    for (let weekIndex = 0; weekIndex < n; weekIndex++) {
                        activeAllocationWeekIndex = weekIndex; // CHANGE
                        while (inventory.length && inventory[0].expiresWeek <= weekIndex) {
                            const expired = inventory.shift();
                            arr.expired[weekIndex] += expired.kg;
                            addSourceValue(weekIndex, expired.sourceRow, "expiredKg", expired.kg); // CHANGE
                        }
                        for (const batch of inventory) addSourceValue(weekIndex, batch.sourceRow, "carriedInKg", batch.kg); // CHANGE
                        const harvestedKg = Math.max(0, Number(arr.supply[weekIndex]) || 0);
                        let sourceHarvestedKg = 0; // CHANGE
                        for (const sourceRow of sourceRows) { // CHANGE
                            const kg = Math.max(0, Number(Array.isArray(sourceRow.weeklyKg) ? sourceRow.weeklyKg[weekIndex] : 0) || 0);
                            if (kg <= EPS) continue;
                            sourceHarvestedKg += kg;
                            addSourceValue(weekIndex, sourceRow, "harvestedKg", kg);
                            inventory.push({ kg, expiresWeek: weekIndex + lifetimeWeeks, sourceRow, weekIndex });
                        }
                        const unattributedHarvestKg = Math.max(0, harvestedKg - sourceHarvestedKg); // CHANGE
                        if (unattributedHarvestKg > EPS) inventory.push({ kg: unattributedHarvestKg, expiresWeek: weekIndex + lifetimeWeeks, sourceRow: null, weekIndex }); // CHANGE
                        arr.availableSupply[weekIndex] = inventory.reduce((sum, batch) => sum + batch.kg, 0);
                        const requests = [ // NEW: compute quotas before consuming FIFO batches.
                            ...selfResults.map(result => ({ id: result, demand: result.target[weekIndex], level: channelLevels.self })), // NEW
                            { id: 'csa', demand: arr.csaTarget && arr.csaTarget[weekIndex], level: channelLevels.csa }, // NEW
                            ...demandResults.map(result => ({ id: result, demand: result.target[weekIndex], level: channelLevels['sales:' + result.channelId] })) // NEW
                        ]; // NEW
                        const quotas = new Map(allocation.allocate(arr.availableSupply[weekIndex], requests).rows.map(row => [row.id, row.allocated])); // NEW
                        for (const result of selfResults) {
                            const allocation = consume(quotas.get(result) || 0); allocation.short = Math.max(0, result.target[weekIndex] - allocation.used); // CHANGE
                            result.usableSupply[weekIndex] = allocation.used;
                            result.short[weekIndex] = allocation.short;
                            result.fulfilledGroceryValue[weekIndex] = Number.isFinite(result.unitPrice)
                                ? (allocation.used / result.kgPerUnit) * result.unitPrice
                                : 0;
                            arr.selfUsableSupply[weekIndex] += allocation.used;
                            arr.selfShort[weekIndex] += allocation.short;
                            arr.usableSupply[weekIndex] += allocation.used;
                            arr.short[weekIndex] += allocation.short;
                            selfWeekly.usableSupply[weekIndex] += allocation.used;
                            selfWeekly.short[weekIndex] += allocation.short;
                            selfWeekly.fulfilledGroceryValue[weekIndex] += result.fulfilledGroceryValue[weekIndex];
                            ensureSelfValueArrays(crop.id).fulfilled[weekIndex] += result.fulfilledGroceryValue[weekIndex];
                        } // NEW: household food is allocated before CSA and sales.
                        const csaAllocation = consume(quotas.get('csa') || 0); csaAllocation.short = Math.max(0, (arr.csaTarget?.[weekIndex] || 0) - csaAllocation.used); // CHANGE
                        csaWeekly.usableSupply[weekIndex] += csaAllocation.used;
                        csaWeekly.short[weekIndex] += csaAllocation.short;
                        arr.csaUsableSupply[weekIndex] = csaAllocation.used;
                        arr.csaShort[weekIndex] = csaAllocation.short;
                        const cropCsaTarget = Math.max(0, Number(arr.csaTarget && arr.csaTarget[weekIndex]) || 0); // CHANGE
                        if (cropCsaTarget > EPS) { // CHANGE
                            for (const request of csaComponentRequests.filter(item => String(item.cropId) === String(crop.id))) { // CHANGE
                                const requestTarget = Math.max(0, Number(request.target[weekIndex]) || 0);
                                if (requestTarget <= EPS) continue;
                                const share = requestTarget / cropCsaTarget;
                                request.usableSupply[weekIndex] += csaAllocation.used * share;
                                request.short[weekIndex] += csaAllocation.short * share;
                            }
                        } // CHANGE
                        arr.usableSupply[weekIndex] += csaAllocation.used;
                        arr.short[weekIndex] += csaAllocation.short;
                        for (const result of demandResults) {
                            const allocation = consume(quotas.get(result) || 0); allocation.short = Math.max(0, result.target[weekIndex] - allocation.used); // CHANGE
                            result.usableSupply[weekIndex] = allocation.used;
                            result.short[weekIndex] = allocation.short;
                            result.fulfilledRevenue[weekIndex] = Number.isFinite(result.unitPrice)
                                ? (allocation.used / result.kgPerUnit) * result.unitPrice
                                : 0;
                            arr.salesUsableSupply[weekIndex] += allocation.used; // NEW
                            arr.salesShort[weekIndex] += allocation.short; // NEW
                            salesWeekly.usableSupply[weekIndex] += allocation.used; // NEW
                            salesWeekly.short[weekIndex] += allocation.short; // NEW
                            salesWeekly.fulfilledRevenue[weekIndex] += result.fulfilledRevenue[weekIndex]; // NEW
                            arr.usableSupply[weekIndex] += allocation.used;
                            arr.short[weekIndex] += allocation.short;
                        }
                        arr.endingInventory[weekIndex] = inventory.reduce((sum, batch) => sum + batch.kg, 0);
                        arr.surplus[weekIndex] = arr.endingInventory[weekIndex];
                        for (const batch of inventory) addSourceValue(weekIndex, batch.sourceRow, "endingKg", batch.kg); // CHANGE
                    }
                    arr.plantingSourcesByWeek = arr.plantingSourcesByWeek.map(weekMap => Array.from(weekMap.values()).filter(row => row.harvestedKg > EPS || row.carriedInKg > EPS || row.usedKg > EPS || row.endingKg > EPS || row.expiredKg > EPS)); // CHANGE
                }
                for (let weekIndex = 0; weekIndex < n; weekIndex++) {
                    let fillRatio = csaComponentRequests.length ? 1 : 0;
                    let activeComponent = false;
                    for (const request of csaComponentRequests) {
                        const targetKg = Math.max(0, Number(request.target[weekIndex]) || 0);
                        if (targetKg <= 0) continue;
                        activeComponent = true;
                        const cropArrays = perCrop.get(String(request.cropId));
                        const cropTarget = Math.max(0, Number(cropArrays && cropArrays.csaTarget && cropArrays.csaTarget[weekIndex]) || 0);
                        const cropUsed = Math.max(0, Number(cropArrays && cropArrays.csaUsableSupply && cropArrays.csaUsableSupply[weekIndex]) || 0);
                        const componentRatio = cropTarget > 0 ? Math.max(0, Math.min(1, cropUsed / cropTarget)) : 0;
                        fillRatio = Math.min(fillRatio, componentRatio);
                    }
                    csaWeekly.boxFillRatio[weekIndex] = activeComponent ? fillRatio : 0;
                    csaWeekly.fulfilledRevenue[weekIndex] = Math.max(0, Number(csaWeekly.potentialRevenue[weekIndex]) || 0) * csaWeekly.boxFillRatio[weekIndex];
                    const activeComponentValue = recipeValues[weekIndex];
                    if (activeComponentValue > EPS) {
                        for (const request of csaComponentRequests) {
                            if (Math.max(0, Number(request.target[weekIndex]) || 0) <= 0) continue;
                            const share = Math.max(0, Number(request.componentValuePerBox) || 0) / activeComponentValue;
                            if (share <= 0) continue;
                            const cropRevenue = ensureCsaRevenueArrays(request.cropId);
                            cropRevenue.potential[weekIndex] += Math.max(0, Number(csaWeekly.potentialRevenue[weekIndex]) || 0) * share;
                            cropRevenue.fulfilled[weekIndex] += Math.max(0, Number(csaWeekly.fulfilledRevenue[weekIndex]) || 0) * share;
                        }
                    }
                }

                function aggregateDemandResults(results) {
                    const aggregate = {
                        target: Array(n).fill(0), usableSupply: Array(n).fill(0), short: Array(n).fill(0),
                        potentialRevenue: Array(n).fill(0), fulfilledRevenue: Array(n).fill(0), lineIds: []
                    };
                    for (const result of results) {
                        aggregate.lineIds.push(String(result.line.id));
                        for (let i = 0; i < n; i++) {
                            aggregate.target[i] += result.target[i];
                            aggregate.usableSupply[i] += result.usableSupply[i];
                            aggregate.short[i] += result.short[i];
                            aggregate.potentialRevenue[i] += result.potentialRevenue[i];
                            aggregate.fulfilledRevenue[i] += result.fulfilledRevenue[i];
                        }
                    }
                    return aggregate;
                }

                for (const channel of ((plan && plan.demandChannels) || [])) {
                    const channelId = String(channel && channel.id || "");
                    perChannel.set(channelId, aggregateDemandResults(Array.from(perDemandLine.values()).filter(result => result.channelId === channelId)));
                }
                for (const priority of [...new Set(Object.values(channelLevels))].sort((a, b) => a - b)) { // CHANGE
                    const aggregate = aggregateDemandResults(Array.from(perDemandLine.values()).filter(result => result.priority === priority)); // CHANGE
                    for (const [id, source] of [['self', selfWeekly], ['csa', csaWeekly]]) { // NEW
                        if (channelLevels[id] !== priority) continue; // NEW
                        aggregate.lineIds.push('__' + id + '__'); // NEW
                        for (let i = 0; i < n; i++) for (const field of ['target', 'usableSupply', 'short', 'potentialRevenue', 'fulfilledRevenue']) aggregate[field][i] += Number(source[field]?.[i]) || 0; // NEW
                    } // NEW
                    perPriority.set(priority, aggregate); // CHANGE
                } // CHANGE

                // Aggregate all per-crop series into total series before returning.
                for (const v of perCrop.values()) {
                    for (let i = 0; i < n; i++) {
                        targetTotal[i] += Math.max(0, Number(v.target[i]) || 0);
                        supplyTotal[i] += Math.max(0, Number(v.supply[i]) || 0);
                        availableSupplyTotal[i] += Math.max(0, Number(v.availableSupply[i]) || 0);
                        usableSupplyTotal[i] += Math.max(0, Number(v.usableSupply[i]) || 0);
                        shortTotal[i] += Math.max(0, Number(v.short[i]) || 0);
                        surplusTotal[i] += Math.max(0, Number(v.surplus[i]) || 0);
                        expiredTotal[i] += Math.max(0, Number(v.expired[i]) || 0);
                        endingInventoryTotal[i] += Math.max(0, Number(v.endingInventory[i]) || 0);
                    }
                }

                return {
                    weeks,
                    targetTotal,
                    supplyTotal,
                    availableSupplyTotal,
                    usableSupplyTotal,
                    shortTotal,
                    surplusTotal,
                    expiredTotal,
                    endingInventoryTotal,
                    perCrop,
                    perDemandLine,
                    perSelfLine,
                    perChannel,
                    perPriority,
                    selfSufficiency: selfWeekly,
                    sales: salesWeekly,
                    csa: csaWeekly,
                    csaComponentRequests, // CHANGE
                    cropWarnings // CHANGE: structured warnings are not serialized into the saved plan.
                };
            }

            function computePlanCropTotals(plan, weekly) {
                const crops = (plan && plan.crops) ? plan.crops : [];
                const out = [];
                for (const crop of crops) {
                    if (!crop || !crop.id) continue;
                    const v = weekly.perCrop.get(crop.id);
                    const targetKg = v ? v.target.reduce((a, b) => a + b, 0) : 0;
                    const supplyKg = v ? v.supply.reduce((a, b) => a + b, 0) : 0;
                    const kgPerPlant = Number(crop.kgPerPlant);
                    const plantsReq = (Number.isFinite(kgPerPlant) && kgPerPlant > 0) ? wholePlants(targetKg, kgPerPlant) : NaN;
                    const germRate = Number(crop.germRate);
                    const seedsReq = (Number.isFinite(plantsReq) && plantsReq > 0 && Number.isFinite(germRate) && germRate > 0 && germRate <= 1)
                        ? Math.ceil(plantsReq / germRate)
                        : NaN;

                    out.push({ crop, targetKg, supplyKg, plantsReq, seedsReq });
                }
                return out;
            }


            function wholePlants(kg, yieldKg) {
                const count = kg / yieldKg;
                // Summing fractional daily quantities can leave an integer a few ULPs high.
                return count > 0 ? Math.max(1, Math.ceil(count - 1e-12 * count)) : 0;
            }

            return {
                wholePlants,
                pushWarn,
                hasYmd,
                toIsoDateLocal,
                parseYmdLocalToMs,
                addDaysMs,
                lastHarvestDay,
                buildWeekStartsForYearLocal,
                weekIndexForDate,
                weekRangeForWindowClamped,
                weekStartMsForDate,
                weekOffsetFromWindowStart,
                findCrop,
                packageUnitOptions,
                hasPackageUnit,
                resolvePackagePriceForUnit,
                resolveUnitToKgPerUnit,
                addKgAcrossWeeks,
                addDailyDemandAcrossWeeks,
                addWeeklyDemandAcrossWeeks,
                addMonthlyDemandAcrossWeeks,
                addDemandAcrossWeeks,
                addTotalKgAcrossWindowProrated,
                buildUsableSupplySeries,
                buildPlanChartModel,
                summarizePlanChartModel,
                computePlanWeekly,
                computePlanCropTotals
            };
        })();

        const PlanSchema = (() => {
            const DEFAULT_DEMAND_CHANNELS = [
                { id: "farm_store", label: "Farm Store", type: "farm_store", enabled: true }, // CHANGE
                { id: "restaurant_1", label: "Restaurant 1", type: "restaurant", enabled: true }, // CHANGE
                { id: "farmers_market", label: "Farmers Market", type: "market", enabled: true }, // CHANGE
                { id: "wholesale", label: "Wholesale", type: "wholesale", enabled: true } // CHANGE
            ];
            const DEMAND_CHANNEL_TYPES = ["farm_store", "restaurant", "market", "wholesale", "other"];
            const DEMAND_FREQUENCIES = ["day", "week", "month"];
            const HARVEST_WINDOW_SOURCES = ["manual", "actual_harvest", "sowing_window_estimate"]; // CHANGE: persist the selected harvest-window authority.

            function clonePlain(obj) {
                return JSON.parse(JSON.stringify(obj || {}));
            }

            function normMethodId(value) {
                return String(value || "").trim().toLowerCase();
            }

            function inferMethodCategoryFromMethodId(methodId) {
                const normalized = normMethodId(methodId);
                return normalized.indexOf(".") > 0 ? normalized.split(".")[0] : "";
            }

            function normalizeCropMethodFieldsForRuntime(crop) {
                if (!crop) return;
                const methodId = normMethodId(crop.method || crop.methodId);
                const inferredCategoryId = inferMethodCategoryFromMethodId(methodId);
                crop.method = methodId || "direct_sow.field";
                crop.methodCategoryId = String(crop.methodCategoryId || crop.method_category_id || inferredCategoryId || "").trim().toLowerCase();
                if (!crop.methodCategoryId && crop.method === "direct_sow.field") crop.methodCategoryId = "direct_sow";
            }

            function createEmptyPlan(year) {
                return normalizeForRuntime({
                    version: 3, // CHANGE: channel priority levels replace demand-line priorities.
                    year: Number(year),
                    weekStartDow: 1,
                    crops: [],
                    selfSufficiency: { enabled: true, adults: 0, children: 0, nutritionMultiplier: 1, lines: [] }, // CHANGE: household food planning can be saved while excluded from demand.
                    demandChannels: clonePlain(DEFAULT_DEMAND_CHANNELS),
                    demands: [],
                    csa: { enabled: false, boxesPerWeek: 0, start: "", end: "", recurrence: { frequency: "biweekly", weekday: 1 }, salePricePerBox: null, salePriceMode: "auto", components: [] } // CHANGE: use the new plan’s first weekday as the initial pickup day.
                }, year);
            }

            function isPositiveFiniteNumber(value) {
                const number = Number(value);
                return Number.isFinite(number) && number > 0;
            }

            function normalizeYieldFieldsForRuntime(crop) {
                if (!crop) return;

                const legacyBase = Number(crop.baseKgPerPlant ?? crop.__baseKgPerPlant);
                const kg = Number(crop.kgPerPlant);
                const legacyLastAuto = Number(crop.__kgpp_lastAuto);

                if (isPositiveFiniteNumber(legacyBase)) {
                    crop.baseKgPerPlant = legacyBase;
                } else if (isPositiveFiniteNumber(kg)) {
                    crop.baseKgPerPlant = kg;
                } else if (crop.baseKgPerPlant == null) {
                    crop.baseKgPerPlant = null;
                }

                if (!isPositiveFiniteNumber(crop.kgPerPlant) && crop.kgPerPlantMode !== "manual") {
                    crop.kgPerPlant = isPositiveFiniteNumber(crop.baseKgPerPlant) ? Number(crop.baseKgPerPlant) : null;
                }

                if (crop.kgPerPlantMode !== "manual" && crop.kgPerPlantMode !== "auto") {
                    const nearlySame = (a, b) => Math.abs(Number(a) - Number(b)) < 1e-9;
                    const hasKg = isPositiveFiniteNumber(kg);
                    const hasLastAuto = isPositiveFiniteNumber(legacyLastAuto);
                    const differsFromLastAuto = hasKg && hasLastAuto && !nearlySame(kg, legacyLastAuto);
                    crop.kgPerPlantMode = differsFromLastAuto ? "manual" : "auto";
                }
            }

            function normalizeHarvestWindowSourceForRuntime(crop) {
                if (!crop) return "manual";
                const missingSource = !HARVEST_WINDOW_SOURCES.includes(String(crop.harvestWindowSource || ""))
                    || crop.__harvestWindowSourceMissing === true;
                const source = missingSource
                    ? (crop.useActualHarvest === true ? "actual_harvest" : "manual")
                    : String(crop.harvestWindowSource);
                crop.harvestWindowSource = source;
                if (crop.preferredHarvestWindowSource != null && !HARVEST_WINDOW_SOURCES.includes(String(crop.preferredHarvestWindowSource))) crop.preferredHarvestWindowSource = "sowing_window_estimate"; // NEW: persisted preferences use the same source enum.
                crop.useActualHarvest = source === "actual_harvest";
                crop.__harvestWindowSourceMissing = missingSource; // CHANGE: allows first estimate response to default legacy/manual rows once.
                return source;
            }

            function setCropHarvestWindowSource(crop, source, effectiveOnly = false) { // CHANGE: automatic fallbacks never replace the selected preference.
                if (!crop) return "manual";
                crop.harvestWindowSource = HARVEST_WINDOW_SOURCES.includes(String(source || "")) ? String(source) : "manual";
                crop.useActualHarvest = crop.harvestWindowSource === "actual_harvest";
                if (!effectiveOnly) crop.preferredHarvestWindowSource = crop.harvestWindowSource; // NEW
                crop.__harvestWindowSourceMissing = false;
                return crop.harvestWindowSource;
            }

            function clearUnavailableQuantityUnits(plan) {
                const clearIfUnavailable = line => {
                    if (!line || !String(line.unit || "").trim()) return;
                    const crop = PlanMath.findCrop(plan, line.cropId);
                    if (!crop || !PlanMath.hasPackageUnit(crop, line.unit)) line.unit = ""; // CHANGE: legacy built-in or stale units must be reselected from crop packages.
                };
                for (const line of (commercialEnabled(Number(plan?.year)) ? ((plan && plan.demands) || []) : [])) clearIfUnavailable(line); // CHANGE
                for (const line of ((plan && plan.selfSufficiency && plan.selfSufficiency.lines) || [])) clearIfUnavailable(line);
                for (const component of (commercialEnabled(Number(plan?.year)) ? ((plan && plan.csa && plan.csa.components) || []) : [])) clearIfUnavailable(component); // CHANGE
            } // CHANGE

            function normalizeForRuntime(plan, year) {
                const normalized = plan && typeof plan === "object" ? plan : {};
                normalized.version = 3; // CHANGE
                normalized.year = Number.isFinite(Number(year)) ? Number(year) : Number(normalized.year);
                if (!Number.isFinite(normalized.year)) normalized.year = new Date().getUTCFullYear(); // CHANGE: calendar dates use UTC fields.
                const weekStartDow = Math.trunc(Number(normalized.weekStartDow));
                normalized.weekStartDow = Number.isFinite(weekStartDow) && weekStartDow >= 0 && weekStartDow <= 6
                    ? weekStartDow
                    : 1;
                normalized.crops = Array.isArray(normalized.crops) ? normalized.crops : [];
                if (!normalized.selfSufficiency || typeof normalized.selfSufficiency !== "object") normalized.selfSufficiency = {}; // NEW
                normalized.selfSufficiency.enabled = normalized.selfSufficiency.enabled === false ? false : true; // CHANGE
                normalized.selfSufficiency.adults ??= 0;
                normalized.selfSufficiency.children ??= 0;
                normalized.selfSufficiency.nutritionMultiplier ??= 1;
                normalized.selfSufficiency.lines = Array.isArray(normalized.selfSufficiency.lines) ? normalized.selfSufficiency.lines : []; // NEW
                if (!Array.isArray(normalized.demandChannels)) normalized.demandChannels = clonePlain(DEFAULT_DEMAND_CHANNELS);
                for (const channel of normalized.demandChannels) channel.enabled = channel && channel.enabled === false ? false : true; // CHANGE
                normalized.demands = Array.isArray(normalized.demands) ? normalized.demands : [];
                normalized.channelPriorityLevels = allocation.priorities(normalized); // NEW

                if (!normalized.csa || typeof normalized.csa !== "object") {
                    normalized.csa = { enabled: false, boxesPerWeek: 0, start: "", end: "", salePricePerBox: null, salePriceMode: "auto", components: [] };
                }
                normalized.csa.salePriceMode = normalized.csa.salePriceMode === "manual" ? "manual" : "auto";
                normalized.csa.salePricePerBox ??= null;
                normalized.csa.components = Array.isArray(normalized.csa.components) ? normalized.csa.components : [];

                for (const crop of normalized.crops) {
                    crop.growthStageKey = normalizeGrowthStageKey(crop.growthStageKey); // CHANGE
                    crop.growthStageLabel = String(crop.growthStageLabel || (crop.growthStageKey === "mature" ? "Mature" : crop.growthStageKey)); // CHANGE
                    crop.growthStage = growthStageSnapshot(crop.growthStage, crop.growthStageKey, crop.growthStageLabel); // CHANGE
                    normalizeCropMethodFieldsForRuntime(crop);
                    normalizeYieldFieldsForRuntime(crop);
                    normalizeHarvestWindowSourceForRuntime(crop);
                    crop.packages = Array.isArray(crop.packages) ? crop.packages : [];
                    crop.shelfLifeDays ??= 0;
                    crop.germRate ??= 1;
                }
                clearUnavailableQuantityUnits(normalized); // CHANGE

                return normalized;
            }

            function stripRuntimeFields(plan, options) {
                for (const line of plan.demands || []) delete line.priority; // NEW: obsolete priorities never survive an explicit save.
                const forTemplate = !!(options && options.forTemplate);
                delete plan.cropFilterId;
                delete plan.__carryoverCrops;
                if (!forTemplate) delete plan.templateBaseYear;

                for (const crop of (plan.crops || [])) {
                    delete crop.__actualHarvestWeeklyKg;
                    delete crop.__actualHarvestSourceRows; // CHANGE
                    delete crop.__sync_lastHarvestStart;
                    delete crop.__sync_lastHarvestEnd;
                    delete crop.__sync_lastAvailEnd;
                    delete crop.__growthStageUnavailable; delete crop.__harvestRequestVersion; delete crop.__harvestWindowPending; // CHANGE // CHANGE: asynchronous state is not persisted.
                    delete crop.__kgpp_lastAuto;
                    delete crop.__baseKgPerPlant;
                    delete crop.__harvestWindowSourceMissing;
                    delete crop.savePackagesAsDefault;

                    crop.kgPerPlantMode = crop.kgPerPlantMode === "manual" ? "manual" : "auto";
                    crop.harvestWindowSource = HARVEST_WINDOW_SOURCES.includes(String(crop.harvestWindowSource || "")) ? String(crop.harvestWindowSource) : "manual";
                    crop.useActualHarvest = crop.harvestWindowSource === "actual_harvest";
                    delete crop.market;
                }
                for (const demandLine of (plan.demands || [])) delete demandLine.price;
                delete plan.__nutritionData; // NEW: loaded USDA rows are runtime cache, not plan data.
                if (plan.selfSufficiency) delete plan.selfSufficiency.__nutrition; // NEW: analysis output is recalculated and never persisted.
                if (plan.csa) delete plan.csa.__componentValuePerBox;
                return plan;
            }

            function runtimeStrippedCloneInput(plan, options) {
                const source = plan && typeof plan === "object" ? plan : {};
                const copy = Object.assign({}, source);
                if (Array.isArray(source.demands)) copy.demands = source.demands.map(line => Object.assign({}, line)); // NEW: dirty checks cannot strip live draft metadata.
                if (Array.isArray(source.crops)) copy.crops = source.crops.map(crop => Object.assign({}, crop));
                if (source.selfSufficiency && typeof source.selfSufficiency === "object") copy.selfSufficiency = Object.assign({}, source.selfSufficiency);
                if (source.csa && typeof source.csa === "object") copy.csa = Object.assign({}, source.csa);
                return stripRuntimeFields(copy, options);
            } // CHANGE

            function serializeForPersistence(plan, options) {
                const serialized = normalizeForRuntime(clonePlain(runtimeStrippedCloneInput(plan, options)), plan && plan.year); // CHANGE
                return stripRuntimeFields(serialized, options);
            }

            function normalizeVarietyIdForIdentity(varietyId) {
                if (varietyId === null || varietyId === undefined || varietyId === "") return "";
                return String(varietyId).trim();
            }

            /** Missing stage metadata is the legacy Mature identity; custom stages are distinct demand products. */ // CHANGE
            function normalizeGrowthStageKey(value) { // CHANGE
                return String(value || "mature").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "mature"; // CHANGE
            } // CHANGE
            function growthStageIdentitySuffix(value) { // CHANGE
                const key = normalizeGrowthStageKey(value); // CHANGE
                return key === "mature" ? "" : `|stage:${key}`; // CHANGE: retain legacy Mature keys for compatibility.
            } // CHANGE
            /** Persist only settings that affect projections, rather than database row bookkeeping. */ // CHANGE
            function growthStageSnapshot(stage, key, label) { // CHANGE
                const source = stage || {}; // CHANGE
                const ratio = field => Number.isFinite(Number(source[field])) && Number(source[field]) > 0 ? Number(source[field]) : 1; // CHANGE
                return { stageKey: normalizeGrowthStageKey(key || source.stageKey), stageLabel: label || source.stageLabel || "Mature", gddRatio: ratio("gddRatio"), spacingRatio: ratio("spacingRatio"), plantDiameterRatio: ratio("plantDiameterRatio"), plantHeightRatio: ratio("plantHeightRatio"), yieldRatio: ratio("yieldRatio") }; // CHANGE
            } // CHANGE
            function cropDisplayLabel(crop) { // CHANGE
                const name = [crop && crop.plant, crop && crop.variety].filter(Boolean).join(" - ") || String(crop && crop.id || "Crop"); // CHANGE
                const stage = crop && crop.growthStageLabel || (normalizeGrowthStageKey(crop && crop.growthStageKey) === "mature" ? "Mature" : crop.growthStageKey); // CHANGE
                return name + " - " + stage; // CHANGE
            } // CHANGE
            function makeCropIdentityKey(plantId, varietyId, growthStageKey) { // CHANGE
                const normalizedPlantId = String(plantId ?? "").trim();
                if (!normalizedPlantId) return "";
                return `pid:${normalizedPlantId}|vid:${normalizeVarietyIdForIdentity(varietyId)}${growthStageIdentitySuffix(growthStageKey)}`; // CHANGE
            }

            function getCropIdentityKey(crop) {
                return makeCropIdentityKey(crop && crop.plantId, crop && crop.varietyId, crop && crop.growthStageKey); // CHANGE
            }

            function findDuplicateCrop(plan, plantId, varietyId, exceptCropId, growthStageKey) { // CHANGE
                const key = makeCropIdentityKey(plantId, varietyId, growthStageKey); // CHANGE
                if (!key || !plan || !Array.isArray(plan.crops)) return null;
                const except = String(exceptCropId || "");

                for (const crop of plan.crops) {
                    if (!crop) continue;
                    if (except && String(crop.id || "") === except) continue;
                    if (getCropIdentityKey(crop) === key) return crop;
                }
                return null;
            }

            function findFirstDuplicateCrop(plan) {
                const seen = new Map();
                for (const crop of ((plan && plan.crops) || [])) {
                    const key = getCropIdentityKey(crop);
                    if (!key) continue;
                    if (seen.has(key)) return { first: seen.get(key), second: crop, key };
                    seen.set(key, crop);
                }
                return null;
            }

            function makeValidation(scope, code, message, metadata) {
                return { scope, code, message, ...(metadata || {}) };
            }

            function cropTarget(crop, tab, field, extra) {
                return { area: "crop", cropId: String(crop && crop.id || ""), tab, field, ...(extra || {}) };
            }

            function csaTarget(field, extra) {
                return { area: "csa", field, ...(extra || {}) };
            }

            function demandTarget(field, extra) {
                return { area: "demand", field, ...(extra || {}) };
            }

            function demandLineLabel(line, crop, lineIndex) {
                const plantName = String(crop && crop.plant || "").trim();
                const varietyName = String(crop && crop.variety || "").trim();
                const cropName = plantName && varietyName ? `${plantName} - ${varietyName}` : (plantName || varietyName);
                const unit = String(line && line.unit || "").trim() || "No unit";
                return cropName ? `${cropName}: ${unit}` : `line ${Math.max(0, Number(lineIndex) || 0) + 1}`;
            } // CHANGE: demand validation diagnostics name the crop/unit instead of exposing internal demand ids.

            function selfSufficiencyTarget(field, extra) {
                return { area: "self-sufficiency", field, ...(extra || {}) };
            } // NEW: diagnostics can focus household-planning controls.

            function validateCrop(crop) {
                const errors = [];
                const cropId = String(crop && crop.id || "");
                const cropName = String(crop && (crop.plant || crop.id) || "Crop");
                if (!crop || typeof crop !== "object") return [makeValidation("crop", "crop.missing", "Add a crop before planning demand.", { field: "crop", target: { area: "crop-list" } })];
                if (!crop.id) errors.push(makeValidation("crop", "crop.missing_id", "This crop row needs an id.", { cropId, field: "id", target: cropTarget(crop, "basics", "id") }));
                if (!crop.plantId) errors.push(makeValidation("crop", "crop.missing_plant_id", `Choose a plant for ${cropName}.`, { cropId, field: "plantId", target: cropTarget(crop, "basics", "plantId") }));
                if (!Number.isFinite(Number(crop.kgPerPlant)) || Number(crop.kgPerPlant) <= 0) {
                    errors.push(makeValidation("crop", "crop.invalid_kg_per_plant", `Enter kg/plant greater than 0 for ${cropName}.`, { cropId, field: "kgPerPlant", target: cropTarget(crop, "basics", "kgPerPlant") }));
                }
                if (PlanMath.hasYmd(crop.harvestStart) && PlanMath.hasYmd(crop.harvestEnd) && crop.harvestStart > crop.harvestEnd) {
                    errors.push(makeValidation("crop", "crop.reversed_harvest_window", `Set ${cropName} harvest start on or before harvest end.`, { cropId, field: "harvestStart", relatedFields: ["harvestStart", "harvestEnd"], target: cropTarget(crop, "basics", "harvestStart", { relatedFields: ["harvestStart", "harvestEnd"] }) })); // CHANGE
                }

                const packageUnitKeys = new Set();
                for (const [packageIndex, pkg] of (crop.packages || []).entries()) {
                    const unit = String(pkg.unit || "").trim();
                    const unitKey = unit.toLowerCase();
                    const baseType = String(pkg.baseType || "").trim().toLowerCase();
                    const baseQty = Number(pkg.baseQty);
                    const packageLabel = unit || `package ${packageIndex + 1}`;
                    if (!unit) errors.push(makeValidation("crop", "crop.package_blank_unit", `Enter a unit for ${cropName} package ${packageIndex + 1}.`, { cropId, packageIndex, field: "unit", target: cropTarget(crop, "packages", "unit", { packageIndex }) }));
                    else if (packageUnitKeys.has(unitKey)) errors.push(makeValidation("crop", "crop.package_duplicate_unit", `Use a unique package unit for ${cropName}: ${unit}.`, { cropId, packageIndex, field: "unit", target: cropTarget(crop, "packages", "unit", { packageIndex }) }));
                    else packageUnitKeys.add(unitKey);
                    if (pkg.price !== "" && pkg.price != null && !Number.isNaN(pkg.price) && (!Number.isFinite(Number(pkg.price)) || Number(pkg.price) < 0)) {
                        errors.push(makeValidation("crop", "crop.package_invalid_price", `Enter a nonnegative price for ${cropName} ${packageLabel} or leave it blank.`, { cropId, packageIndex, field: "price", target: cropTarget(crop, "packages", "price", { packageIndex }) }));
                    }
                    if (!Number.isFinite(baseQty) || baseQty <= 0) errors.push(makeValidation("crop", "crop.package_invalid_base_qty", `Enter package quantity greater than 0 for ${cropName} ${packageLabel}.`, { cropId, packageIndex, field: "baseQty", target: cropTarget(crop, "packages", "baseQty", { packageIndex }) }));
                    if (!PACKAGE_BASE_OPTIONS.some(option => option.value === baseType) && baseType !== "plants") errors.push(makeValidation("crop", "crop.package_invalid_base_type", `Choose g, kg, ounce, pound, or plant for ${cropName} ${packageLabel} package base.`, { cropId, packageIndex, field: "baseType", target: cropTarget(crop, "packages", "baseType", { packageIndex }) }));
                    if ((baseType === "plant" || baseType === "plants") && !(Number(crop.kgPerPlant) > 0)) {
                        errors.push(makeValidation("crop", "crop.package_needs_kg_per_plant", `Enter kg/plant before using plant-based packages for ${cropName}.`, { cropId, packageIndex, field: "kgPerPlant", target: cropTarget(crop, "basics", "kgPerPlant", { packageIndex }) }));
                    }
                }

                const germinationRate = Number(crop.germRate);
                if (crop.shelfLifeDays === "" || !Number.isSafeInteger(Number(crop.shelfLifeDays ?? 0)) || Number(crop.shelfLifeDays) < 0) {
                    errors.push(makeValidation("crop", "crop.invalid_shelf_life", `Enter whole shelf life days of 0 or more for ${cropName}.`, { cropId, field: "shelfLifeDays", target: cropTarget(crop, "basics", "shelfLifeDays") }));
                }
                if (!Number.isFinite(germinationRate) || germinationRate < 0.01 || germinationRate > 1) {
                    errors.push(makeValidation("crop", "crop.invalid_germination_rate", `Enter germination rate from 0.01 through 1 for ${cropName}.`, { cropId, field: "germRate", target: cropTarget(crop, "basics", "germRate") }));
                }
                return errors;
            }

            function validateCsa(plan) {
                const errors = [];
                if (!commercialEnabled(Number(plan?.year))) return errors; // NEW: retained inactive CSA rows cannot block household planning.
                if (plan && plan.csa && plan.csa.enabled) {
                    if (!plan.csa.components?.length) errors.push(makeValidation("csa", "csa.missing_components", "Add at least one crop package to the CSA basket.", { field: "components", target: csaTarget("components") }));
                    const price = plan.csa.salePricePerBox;
                    if (plan.csa.salePriceMode === "manual" && (price == null || price === "" || !Number.isFinite(Number(price)) || Number(price) < 0)) {
                        errors.push(makeValidation("csa", "csa.invalid_price", "Enter a nonnegative price per box or reset to automatic pricing.", { field: "salePricePerBox", target: csaTarget("salePricePerBox") }));
                    }
                    if (!Number.isSafeInteger(Number(plan.csa.boxesPerWeek)) || Number(plan.csa.boxesPerWeek) <= 0) {
                        errors.push(makeValidation("csa", "csa.invalid_boxes_per_week", "Enter a positive whole number of boxes per pickup.", { field: "boxesPerWeek", target: csaTarget("boxesPerWeek") }));
                    }
                    if (PlanMath.hasYmd(plan.csa.start) && PlanMath.hasYmd(plan.csa.end) && plan.csa.start > plan.csa.end) {
                        errors.push(makeValidation("csa", "csa.reversed_date_range", "Set CSA start on or before CSA end.", { field: "start", relatedFields: ["start", "end"], target: csaTarget("start", { relatedFields: ["start", "end"] }) })); // CHANGE
                    }
                    if (Object.hasOwn(plan.csa, "recurrence")) { // CHANGE
                        try { allocation.planPickupDates(plan); } // CHANGE
                        catch (error) { errors.push(makeValidation("csa", "csa.invalid_calendar", error.message, { field: "recurrence", target: csaTarget("recurrence") })); } // CHANGE
                    } // CHANGE
                    for (const [componentIndex, component] of (plan.csa.components || []).entries()) {
                        const crop = PlanMath.findCrop(plan, component.cropId);
                        if (!crop) {
                            errors.push(makeValidation("csa", "csa.component_missing_crop", `Choose a crop for CSA component ${componentIndex + 1}.`, { componentIndex, field: "cropId", target: csaTarget("cropId", { componentIndex }) }));
                            continue;
                        }
                        const cropName = String(crop.plant || crop.id);
                        if (!Number.isFinite(Number(component.qty)) || Number(component.qty) <= 0) {
                            errors.push(makeValidation("csa", "csa.component_invalid_quantity", `Enter a CSA quantity greater than 0 for ${cropName}.`, { cropId: String(crop.id), componentIndex, field: "qty", target: csaTarget("qty", { componentIndex }) }));
                        }
                        if (!Number.isSafeInteger(Number(component.everyNWeeks ?? 1)) || Number(component.everyNWeeks ?? 1) < 1) {
                            errors.push(makeValidation("csa", "csa.component_invalid_interval", `Choose a whole number of weeks for ${cropName}.`, { cropId: String(crop.id), componentIndex, field: "everyNWeeks", target: csaTarget("everyNWeeks", { componentIndex }) }));
                        }
                        const from = component.start || plan.csa.start;
                        const to = component.end || plan.csa.end;
                        if (!PlanMath.hasYmd(from) || !PlanMath.hasYmd(to)) {
                            errors.push(makeValidation("csa", "csa.component_missing_dates", `Enter CSA component dates for ${cropName}.`, { cropId: String(crop.id || ""), componentIndex, field: "start", relatedFields: ["start", "end"], target: csaTarget("start", { componentIndex, relatedFields: ["start", "end"] }) })); // CHANGE
                        }
                        if (PlanMath.hasYmd(from) && PlanMath.hasYmd(to) && from > to) {
                            errors.push(makeValidation("csa", "csa.component_reversed_dates", `Set CSA component start on or before end for ${cropName}.`, { cropId: String(crop.id || ""), componentIndex, field: "start", relatedFields: ["start", "end"], target: csaTarget("start", { componentIndex, relatedFields: ["start", "end"] }) })); // CHANGE
                        }
                        if (!Number.isFinite(PlanMath.resolveUnitToKgPerUnit(crop, component.unit))) {
                            errors.push(makeValidation("csa", "csa.component_unresolved_unit", `Choose a valid CSA unit for ${cropName}.`, { cropId: String(crop.id || ""), componentIndex, field: "unit", target: csaTarget("unit", { componentIndex }) }));
                        }
                    }
                }
                return errors;
            }

            function validateDemand(plan) {
                const errors = [];
                if (!commercialEnabled(Number(plan?.year))) return errors; // NEW
                const channels = (plan && plan.demandChannels) || [];
                const demands = (plan && plan.demands) || [];
                const channelIds = new Set();
                for (const channel of channels) {
                    if (channel && channel.enabled === false) continue; // CHANGE
                    const id = String(channel && channel.id || "").trim();
                    if (!id) errors.push(makeValidation("demand", "demand.channel_missing_id", "Demand channel needs an id.", { field: "channelId", target: demandTarget("channelId") }));
                    else if (channelIds.has(id)) errors.push(makeValidation("demand", "demand.channel_duplicate_id", `Use a unique demand channel id: ${id}.`, { field: "channelId", target: demandTarget("channelId", { channelId: id }) }));
                    else channelIds.add(id);
                    if (!String(channel && channel.label || "").trim()) errors.push(makeValidation("demand", "demand.channel_missing_label", `Enter a label for demand channel ${id || "unknown"}.`, { field: "label", target: demandTarget("label", { channelId: id }) }));
                    if (!DEMAND_CHANNEL_TYPES.includes(String(channel && channel.type || ""))) errors.push(makeValidation("demand", "demand.channel_invalid_type", `Choose a valid type for demand channel ${id || "unknown"}.`, { field: "type", target: demandTarget("type", { channelId: id }) }));
                }
                const demandIds = new Set();
                for (const [lineIndex, line] of demands.entries()) {
                    const id = String(line && line.id || "").trim();
                    const channel = channels.find(item => String(item && item.id || "") === String(line && line.channelId || "")); // CHANGE
                    if (channel && channel.enabled === false) continue; // CHANGE
                    const crop = PlanMath.findCrop(plan, line && line.cropId);
                    const lineLabel = demandLineLabel(line, crop, lineIndex); // CHANGE
                    if (!id) errors.push(makeValidation("demand", "demand.line_missing_id", `Demand line ${lineIndex + 1} needs an id.`, { field: "id", target: demandTarget("id", { lineIndex }) })); // CHANGE
                    else if (demandIds.has(id)) errors.push(makeValidation("demand", "demand.line_duplicate_id", `Use a unique demand line id for ${lineLabel}.`, { field: "id", target: demandTarget("id", { lineId: id, lineIndex }) })); // CHANGE
                    else demandIds.add(id);
                    if (!channelIds.has(String(line && line.channelId || ""))) errors.push(makeValidation("demand", "demand.line_missing_channel", `Choose a valid channel for ${lineLabel}.`, { field: "channelId", target: demandTarget("channelId", { lineId: id, lineIndex }) })); // CHANGE
                    if (!crop) errors.push(makeValidation("demand", "demand.line_missing_crop", `Choose a crop for ${lineLabel}.`, { field: "cropId", target: demandTarget("cropId", { lineId: id, lineIndex }) })); // CHANGE
                    if (!Number.isFinite(Number(line && line.qty)) || Number(line.qty) <= 0) errors.push(makeValidation("demand", "demand.line_invalid_quantity", `Enter quantity greater than 0 for ${lineLabel}.`, { field: "qty", target: demandTarget("qty", { lineId: id, lineIndex }) })); // CHANGE
                    if (!DEMAND_FREQUENCIES.includes(String(line && line.frequency || ""))) errors.push(makeValidation("demand", "demand.line_invalid_frequency", `Choose a valid frequency for ${lineLabel}.`, { field: "frequency", target: demandTarget("frequency", { lineId: id, lineIndex }) })); // CHANGE
                    if (!Number.isInteger(Number(line && line.everyN)) || Number(line.everyN) < 1) errors.push(makeValidation("demand", "demand.line_invalid_every_n", `Enter every value greater than 0 for ${lineLabel}.`, { field: "everyN", target: demandTarget("everyN", { lineId: id, lineIndex }) })); // CHANGE
                    // CHANGE: demand lines inherit their channel level.

                    if (!PlanMath.hasYmd(line && line.from) || !PlanMath.hasYmd(line && line.to)) errors.push(makeValidation("demand", "demand.line_missing_dates", `Enter demand dates for ${lineLabel}.`, { field: "from", relatedFields: ["from", "to"], target: demandTarget("from", { lineId: id, lineIndex, relatedFields: ["from", "to"] }) })); // CHANGE
                    if (PlanMath.hasYmd(line && line.from) && PlanMath.hasYmd(line && line.to) && line.from > line.to) errors.push(makeValidation("demand", "demand.line_reversed_dates", `Set demand start on or before end for ${lineLabel}.`, { field: "from", relatedFields: ["from", "to"], target: demandTarget("from", { lineId: id, lineIndex, relatedFields: ["from", "to"] }) })); // CHANGE
                    if (crop && !Number.isFinite(PlanMath.resolveUnitToKgPerUnit(crop, line && line.unit))) errors.push(makeValidation("demand", "demand.line_unresolved_unit", `Choose a valid unit for ${lineLabel}.`, { cropId: String(crop.id || ""), field: "unit", target: demandTarget("unit", { lineId: id, lineIndex }) })); // CHANGE
                }
                return errors;
            }

            function validateSelfSufficiency(plan) {
                const errors = [];
                const self = plan && plan.selfSufficiency || {};
                if (self.enabled === false) return errors; // CHANGE
                const lines = Array.isArray(self.lines) ? self.lines : [];
                const lineIds = new Set();
                for (const field of ["adults", "children"]) {
                    const count = Number(self[field] ?? 0);
                    if (self[field] === "" || !Number.isSafeInteger(count) || count < 0) {
                        errors.push(makeValidation("self-sufficiency", "self.invalid_" + field, `Enter a whole number of ${field} of 0 or more.`, { field, target: selfSufficiencyTarget(field) }));
                    }
                }
                if (!Number.isFinite(Number(self.nutritionMultiplier)) || Number(self.nutritionMultiplier) <= 0) errors.push(makeValidation("self-sufficiency", "self.invalid_multiplier", "Enter nutrition multiplier greater than 0.", { field: "nutritionMultiplier", target: selfSufficiencyTarget("nutritionMultiplier") })); // NEW
                for (const [lineIndex, line] of lines.entries()) {
                    const id = String(line && line.id || "").trim();
                    const crop = PlanMath.findCrop(plan, line && line.cropId);
                    if (!id) errors.push(makeValidation("self-sufficiency", "self.line_missing_id", "Self Sufficiency line needs an id.", { field: "id", target: selfSufficiencyTarget("id", { selfLineIndex: lineIndex }) })); // NEW
                    else if (lineIds.has(id)) errors.push(makeValidation("self-sufficiency", "self.line_duplicate_id", `Use a unique Self Sufficiency line id: ${id}.`, { field: "id", target: selfSufficiencyTarget("id", { selfLineId: id, selfLineIndex: lineIndex }) })); // NEW
                    else lineIds.add(id);
                    if (!crop) errors.push(makeValidation("self-sufficiency", "self.line_missing_crop", `Choose a crop for Self Sufficiency line ${id || "unknown"}.`, { field: "cropId", target: selfSufficiencyTarget("cropId", { selfLineId: id, selfLineIndex: lineIndex }) })); // NEW
                    if (!Number.isFinite(Number(line && line.qty)) || Number(line.qty) <= 0) errors.push(makeValidation("self-sufficiency", "self.line_invalid_quantity", `Enter quantity greater than 0 for Self Sufficiency line ${id || "unknown"}.`, { field: "qty", target: selfSufficiencyTarget("qty", { selfLineId: id, selfLineIndex: lineIndex }) })); // NEW
                    if (!DEMAND_FREQUENCIES.includes(String(line && line.frequency || ""))) errors.push(makeValidation("self-sufficiency", "self.line_invalid_frequency", `Choose a valid frequency for Self Sufficiency line ${id || "unknown"}.`, { field: "frequency", target: selfSufficiencyTarget("frequency", { selfLineId: id, selfLineIndex: lineIndex }) })); // NEW
                    if (!Number.isInteger(Number(line && line.everyN)) || Number(line.everyN) < 1) errors.push(makeValidation("self-sufficiency", "self.line_invalid_every_n", `Enter every value greater than 0 for Self Sufficiency line ${id || "unknown"}.`, { field: "everyN", target: selfSufficiencyTarget("everyN", { selfLineId: id, selfLineIndex: lineIndex }) })); // NEW
                    if (!PlanMath.hasYmd(line && line.from) || !PlanMath.hasYmd(line && line.to)) errors.push(makeValidation("self-sufficiency", "self.line_missing_dates", `Enter Self Sufficiency dates for line ${id || "unknown"}.`, { field: "from", relatedFields: ["from", "to"], target: selfSufficiencyTarget("from", { selfLineId: id, selfLineIndex: lineIndex, relatedFields: ["from", "to"] }) })); // CHANGE
                    if (PlanMath.hasYmd(line && line.from) && PlanMath.hasYmd(line && line.to) && line.from > line.to) errors.push(makeValidation("self-sufficiency", "self.line_reversed_dates", `Set Self Sufficiency start on or before end for line ${id || "unknown"}.`, { field: "from", relatedFields: ["from", "to"], target: selfSufficiencyTarget("from", { selfLineId: id, selfLineIndex: lineIndex, relatedFields: ["from", "to"] }) })); // CHANGE
                    if (crop && !Number.isFinite(PlanMath.resolveUnitToKgPerUnit(crop, line && line.unit))) errors.push(makeValidation("self-sufficiency", "self.line_unresolved_unit", `Choose a valid unit for Self Sufficiency line ${id || "unknown"}.`, { cropId: String(crop.id || ""), field: "unit", target: selfSufficiencyTarget("unit", { selfLineId: id, selfLineIndex: lineIndex }) })); // NEW
                }
                return errors;
            } // NEW: household demand validates separately from sales-channel demand.

            function validate(plan) {
                const errors = [];
                const crops = (plan && plan.crops) || [];
                for (const crop of crops) errors.push(...validateCrop(crop));

                const duplicate = findFirstDuplicateCrop(plan);
                if (duplicate) errors.push(makeValidation("crop", "crop.duplicate_identity", "Each plant/variety/growth stage can appear only once in a year plan.", { cropId: String(duplicate.second && duplicate.second.id || ""), field: "varietyId", target: cropTarget(duplicate.second, "basics", "varietyId") }));
                errors.push(...validateSelfSufficiency(plan)); // NEW
                errors.push(...validateDemand(plan));
                errors.push(...validateCsa(plan));
                return errors;
            }

            return {
                clonePlain,
                DEFAULT_DEMAND_CHANNELS,
                DEMAND_CHANNEL_TYPES,
                DEMAND_FREQUENCIES,
                createEmptyPlan,
                normalizeYieldFieldsForRuntime,
                normalizeForRuntime,
                stripRuntimeFields,
                serializeForPersistence,
                clearUnavailableQuantityUnits, // CHANGE
                normalizeGrowthStageKey, growthStageIdentitySuffix, growthStageSnapshot, cropDisplayLabel, // CHANGE
                makeCropIdentityKey,
                getCropIdentityKey,
                findDuplicateCrop,
                findFirstDuplicateCrop,
                setCropHarvestWindowSource,
                inferMethodCategoryFromMethodId,
                normalizeCropMethodFieldsForRuntime,
                validateCrop,
                validateSelfSufficiency,
                validateDemand,
                validateCsa,
                validate
            };
        })();

        const DiagramPlanReader = (() => {
            function isTilerGroupCell(cell) {
                return !!cell && typeof cell.getAttribute === "function" && cell.getAttribute("tiler_group") === "1";
            }

            function portableCropKey(crop, stage) { // CHANGE
                return 'ref:' + root.TrellisSeedsCore.key(crop) + PlanSchema.growthStageIdentitySuffix(stage); // CHANGE
            } // CHANGE
            function getCropKeyFromPlanCrop(c) {
                if (c?.cropRef && root.TrellisSeedsCore) return portableCropKey(c, c.growthStageKey); // CHANGE
                const plantId = String(c && c.plantId || "").trim();
                const varietyId = (c && c.varietyId != null && c.varietyId !== "") ? String(c.varietyId).trim() : "";
                if (plantId) return PlanSchema.makeCropIdentityKey(plantId, varietyId, c && c.growthStageKey); // CHANGE
                const plant = String(c && c.plant || "").trim();
                const variety = String(c && c.variety || "").trim();
                return `name:${plant}|var:${variety}${PlanSchema.growthStageIdentitySuffix(c && c.growthStageKey)}`; // CHANGE
            }

            function getCropKeyFromTilerGroup(tg) {
                const plantId = String(DiagramStore.getCellAttr(tg, "plant_id", "") || "").trim();
                const varietyId = String(DiagramStore.getCellAttr(tg, "variety_id", "") || "").trim();
                if (plantId) return PlanSchema.makeCropIdentityKey(plantId, varietyId, DiagramStore.getCellAttr(tg, "growth_stage_key", "")); // CHANGE

                const plant = String(DiagramStore.getCellAttr(tg, "plant_name", "") || "").trim();
                const variety = String(DiagramStore.getCellAttr(tg, "variety_name", "") || "").trim();
                return `name:${plant}|var:${variety}${PlanSchema.growthStageIdentitySuffix(DiagramStore.getCellAttr(tg, "growth_stage_key", ""))}`; // CHANGE
            }

            function getAllDescendants(model, root) {
                const out = [];
                if (!root) return out;
                const stack = [root];
                while (stack.length) {
                    const cur = stack.pop();
                    const n = model.getChildCount(cur);
                    for (let i = 0; i < n; i++) {
                        const ch = model.getChildAt(cur, i);
                        out.push(ch);
                        stack.push(ch);
                    }
                }
                return out;
            }

            function getFirstNonEmptyAttr(cell, keys) {
                for (const k of keys) {
                    const v = DiagramStore.getCellAttr(cell, k, "");
                    if (String(v || "").trim()) return v;
                }
                return "";
            }

            function isPerennialTilerGroup(tg) {
                const lc = String(DiagramStore.getCellAttr(tg, "life_cycle", "") || "").trim().toLowerCase();
                if (lc === "perennial") return true;
                if (DiagramStore.getCellAttr(tg, "is_perennial", "") === "1" ||
                    DiagramStore.getCellAttr(tg, "perennial", "") === "1" ||
                    DiagramStore.getCellAttr(tg, "lifespan_start", "")) return true;
                return false;
            }

            // Consolidated filter with overlap semantics + partial-date support.
            function shouldIncludeTilerGroupInYear(tg, selectedYear, harvestEndYearFn) {
                if (!isTilerGroupCell(tg)) return false;

                const y = Number(selectedYear);
                if (!Number.isFinite(y)) return false;

                const rawStart = String(DiagramStore.getCellAttr(tg, "season_start_year", "")).trim();
                const startY = rawStart ? Number(rawStart) : NaN;

                if (isPerennialTilerGroup(tg)) {
                    if (Number.isFinite(startY)) return y >= startY;
                    return true;
                }

                // 1) Explicit season assignment
                if (Number.isFinite(startY) && startY === y) return true;

                const hsMs = PlanMath.parseYmdLocalToMs(harvestStartYmd(tg));
                const heMs = PlanMath.parseYmdLocalToMs(lastDiagramHarvestDay(tg));
                const hsY = Number.isFinite(hsMs) ? new Date(hsMs).getUTCFullYear() : NaN; // CHANGE: calendar dates use UTC fields.
                const heY = Number.isFinite(heMs) ? new Date(heMs).getUTCFullYear() : NaN; // CHANGE: calendar dates use UTC fields.

                const injectedEndY = harvestEndYearFn ? harvestEndYearFn(tg) : NaN;
                const endY = Number.isFinite(injectedEndY) ? injectedEndY : heY;

                if (Number.isFinite(hsY) && Number.isFinite(endY)) {
                    const lo = Math.min(hsY, endY);
                    const hi = Math.max(hsY, endY);
                    if (y >= lo && y <= hi) return true;
                } else {
                    if (Number.isFinite(hsY) && hsY === y) return true;
                    if (Number.isFinite(endY) && endY === y) return true;
                }

                return false;
            }

            function harvestStartYmd(tg) {
                return String(getFirstNonEmptyAttr(tg, [
                    "harvest_start", "harvest_start_date", "planting_harvest_start", "season_harvest_start", "start"
                ]) || "").trim();
            }

            function harvestEndYmd(tg) {
                return String(getFirstNonEmptyAttr(tg, [
                    "harvest_end", "harvest_end_date", "planting_harvest_end", "season_harvest_end", "end"
                ]) || "").trim();
            }

            function lastDiagramHarvestDay(tg) {
                const end = harvestEndYmd(tg);
                return isPerennialTilerGroup(tg) ? end : PlanMath.lastHarvestDay(harvestStartYmd(tg), end);
            }

            function harvestWindowOverlapsYear(tg, year) {
                const startMs = PlanMath.parseYmdLocalToMs(harvestStartYmd(tg));
                const endMs = PlanMath.parseYmdLocalToMs(lastDiagramHarvestDay(tg));
                const selectedYear = Number(year);
                if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || !Number.isFinite(selectedYear)) return false;
                if (startMs > endMs) return false;

                const yearStartMs = PlanMath.parseYmdLocalToMs(`${selectedYear}-01-01`);
                const yearEndExMs = PlanMath.parseYmdLocalToMs(`${selectedYear + 1}-01-01`);
                const windowStartMs = startMs;
                const windowEndExMs = PlanMath.addDaysMs(endMs, 1);
                return windowStartMs < yearEndExMs && windowEndExMs > yearStartMs;
            }

            function getTilerGroups(moduleCell) {
                return [...new Set(gardenModules(moduleCell).flatMap(module => getAllDescendants(Env.model, module).filter(isTilerGroupCell)))]; // CHANGE: demand is calculated once while actual plantings retain their locations.
            }

            /**
             * Returns stable crop metadata from every tiler group in the garden module.
             * Database availability and legacy variety-name resolution remain caller concerns.
             */
            function readGardenCropCandidates(moduleCell) {
                const candidates = [];
                for (const tilerGroup of getTilerGroups(moduleCell)) {
                    const plantId = String(DiagramStore.getCellAttr(tilerGroup, "plant_id", "") || "").trim();
                    if (!plantId) continue;
                    candidates.push({
                        plantId,
                        growthStageKey: PlanSchema.normalizeGrowthStageKey(DiagramStore.getCellAttr(tilerGroup, "growth_stage_key", "")), // CHANGE
                        plantName: String(DiagramStore.getCellAttr(tilerGroup, "plant_name", "") || "").trim(),
                        varietyId: String(DiagramStore.getCellAttr(tilerGroup, "variety_id", "") || "").trim() || null,
                        varietyName: String(DiagramStore.getCellAttr(tilerGroup, "variety_name", "") || "").trim()
                    });
                }
                return candidates;
            }

            function actualPlantsMapFromTilers(tilerGroups, selectedYear, resolveCropKey) {
                const actualPlantsByCropKey = new Map();
                for (const tilerGroup of tilerGroups) {
                    if (!shouldIncludeTilerGroupInYear(tilerGroup, selectedYear)) continue;
                    const plantCount = Number(DiagramStore.getCellAttr(tilerGroup, "plant_count", ""));
                    const count = Number.isFinite(plantCount) && plantCount > 0 ? Math.trunc(plantCount) : 0;
                    if (count <= 0) continue;
                    const key = resolveCropKey ? resolveCropKey(tilerGroup) : getCropKeyFromTilerGroup(tilerGroup);
                    if (!key) continue;
                    actualPlantsByCropKey.set(key, (actualPlantsByCropKey.get(key) || 0) + count);
                }
                return actualPlantsByCropKey;
            }

            function actualPlantsMapFromModule(moduleCell, selectedYear) {
                return actualPlantsMapFromTilers(getTilerGroups(moduleCell), selectedYear);
            }

            function buildActualHarvestSeriesFromTilers(tilerGroups, year, weekStarts, cropKeyToKgPerPlant, resolveCropKey) {
                const seriesByCropKey = new Map();
                const ensureSeries = key => {
                    if (!seriesByCropKey.has(key)) seriesByCropKey.set(key, Array(weekStarts.length).fill(0));
                    return seriesByCropKey.get(key);
                };

                for (const tilerGroup of tilerGroups) {
                    if (!harvestWindowOverlapsYear(tilerGroup, year)) continue;
                    const plantCount = Number(DiagramStore.getCellAttr(tilerGroup, "plant_count", ""));
                    const count = Number.isFinite(plantCount) && plantCount > 0 ? Math.trunc(plantCount) : 0;
                    if (count <= 0) continue;

                    const key = resolveCropKey ? resolveCropKey(tilerGroup) : getCropKeyFromTilerGroup(tilerGroup);
                    if (!key) continue;
                    const kgPerPlant = Number(cropKeyToKgPerPlant.get(key));
                    if (!Number.isFinite(kgPerPlant) || kgPerPlant <= 0) continue;

                    PlanMath.addTotalKgAcrossWindowProrated(
                        ensureSeries(key),
                        weekStarts,
                        harvestStartYmd(tilerGroup),
                        lastDiagramHarvestDay(tilerGroup),
                        count * kgPerPlant,
                        year
                    );
                }
                return seriesByCropKey;
            }

            function buildActualHarvestSeriesByCropKey(moduleCell, year, weekStarts, cropKeyToKgPerPlant) {
                return buildActualHarvestSeriesFromTilers(getTilerGroups(moduleCell), year, weekStarts, cropKeyToKgPerPlant);
            }

            function cellId(cell) {
                if (cell && cellKey) return cellKey(cell); // CHANGE: repeated cell IDs on different pages remain distinct.
                return String(cell && (typeof cell.getId === "function" ? cell.getId() : cell.id) || "");
            } // CHANGE

            function isGardenBedCell(cell) {
                return !!cell && root.TrellisSpatial.bedFrom(cell, DiagramStore.getCellAttr);
            }

            function nonGenericBedName(tilerGroup) {
                const parent = tilerGroup && (tilerGroup.parent || tilerGroup.getParent && tilerGroup.getParent());
                const explicit = String(DiagramStore.getCellAttr(tilerGroup, "bed_name", "") || "").trim(); // CHANGE
                if (explicit && explicit.toLocaleLowerCase() !== "garden bed") return explicit; // CHANGE
                if (!isGardenBedCell(parent)) return ""; // CHANGE
                const raw = String(
                    DiagramStore.getCellAttr(parent, "user_bed_name", "") // CHANGE
                    || DiagramStore.getCellAttr(parent, "userBedName", "") // CHANGE
                    || DiagramStore.getCellAttr(parent, "label", "")
                    || DiagramStore.getCellAttr(parent, "name", "")
                    || ""
                ).trim();
                return raw && raw.toLocaleLowerCase() !== "garden bed" ? raw : "";
            } // CHANGE

            function plantingCropNames(tilerGroup) { // CHANGE
                return {
                    plant: String(DiagramStore.getCellAttr(tilerGroup, "plant_name", "") || "").trim(),
                    variety: String(DiagramStore.getCellAttr(tilerGroup, "variety_name", "") || "").trim()
                };
            } // CHANGE

            function plantingSourceLabel(tilerGroup, count) {
                const namesRecord = plantingCropNames(tilerGroup); // CHANGE
                const plant = namesRecord.plant; // CHANGE
                const variety = namesRecord.variety; // CHANGE
                const bed = nonGenericBedName(tilerGroup);
                const names = [plant, variety].filter(Boolean).join(" / ") || String(DiagramStore.getCellAttr(tilerGroup, "label", "") || "Planting").trim();
                return `${names}${bed ? ` (${bed})` : ""} ${Math.max(0, Math.trunc(Number(count) || 0))} plants`;
            } // CHANGE

            function normalizeIdentityName(value) {
                return String(value || "").trim().toLocaleLowerCase();
            }

            function logHarvestWindowDiagnostic(reason, tilerGroup, year, key, label, start, end, count) { // CHANGE: console diagnostics identify the exact diagram cell behind malformed harvest-window warnings.
                if (!onDiagnostic) return; // CHANGE: the caller owns diagnostic presentation. // CHANGE
                onDiagnostic("[Year Planner] Ignored diagram harvest window", { // CHANGE
                    reason,
                    cellId: cellId(tilerGroup),
                    parentCellId: cellId(tilerGroup && (tilerGroup.parent || tilerGroup.getParent && tilerGroup.getParent())),
                    year,
                    key,
                    label,
                    plantCount: count,
                    harvestStart: start,
                    harvestEnd: end,
                    seasonStartYear: String(DiagramStore.getCellAttr(tilerGroup, "season_start_year", "") || "").trim(),
                    plantId: String(DiagramStore.getCellAttr(tilerGroup, "plant_id", "") || "").trim(),
                    plantName: String(DiagramStore.getCellAttr(tilerGroup, "plant_name", "") || "").trim(),
                    varietyId: String(DiagramStore.getCellAttr(tilerGroup, "variety_id", "") || "").trim(),
                    varietyName: String(DiagramStore.getCellAttr(tilerGroup, "variety_name", "") || "").trim(),
                    lifeCycle: String(DiagramStore.getCellAttr(tilerGroup, "life_cycle", "") || "").trim(),
                    isPerennial: String(DiagramStore.getCellAttr(tilerGroup, "is_perennial", "") || "").trim()
                });
            }

            /**
             * Resolves legacy variety-name-only tiler groups against unique planned crop identities.
             */
            function createPlanCropKeyResolver(plan, diagnostics) {
                const plannedByPlantAndVarietyName = new Map(), references = new WeakMap(); // CHANGE
                const usesPortable = !!root.TrellisSeedsCore && plan?.crops?.some(crop => crop.cropRef); // CHANGE
                for (const crop of ((plan && plan.crops) || [])) {
                    const plantId = String(crop && crop.plantId || "").trim();
                    const varietyId = String((crop && crop.varietyId) ?? "").trim();
                    const varietyName = normalizeIdentityName(crop && crop.variety);
                    if (!plantId || !varietyId || !varietyName) continue;
                    const lookupKey = `${plantId}|${varietyName}|${PlanSchema.normalizeGrowthStageKey(crop.growthStageKey)}`; // CHANGE
                    const matches = plannedByPlantAndVarietyName.get(lookupKey) || [];
                    matches.push(getCropKeyFromPlanCrop(crop));
                    plannedByPlantAndVarietyName.set(lookupKey, matches);
                }

                return tilerGroup => {
                    if (usesPortable) { // CHANGE
                        const garden = root.TrellisSpatial.gardenAncestor(null, tilerGroup.parent,
                            cell => root.TrellisSpatial.gardenFrom(cell, DiagramStore.getCellAttr));
                        try { // CHANGE
                            if (!garden) throw new Error('Missing planting location.'); // CHANGE
                            if (!references.has(garden)) references.set(garden, JSON.parse(DiagramStore.getCellAttr(garden, 'trellis_references_json', 'null'))); // CHANGE
                            const identity = root.TrellisSeedsCore.portable({ plantId: DiagramStore.getCellAttr(tilerGroup, 'plant_id', ''), varietyId: DiagramStore.getCellAttr(tilerGroup, 'variety_id', '') }, references.get(garden)); // CHANGE
                            return portableCropKey(identity, DiagramStore.getCellAttr(tilerGroup, 'growth_stage_key', '')); // CHANGE
                        } catch (_) { return ''; } // CHANGE: another garden's similarly named plant is never counted as this crop.
                    } // CHANGE
                    const plantId = String(DiagramStore.getCellAttr(tilerGroup, "plant_id", "") || "").trim();
                    const varietyId = String(DiagramStore.getCellAttr(tilerGroup, "variety_id", "") || "").trim();
                    if (!plantId || varietyId) return getCropKeyFromTilerGroup(tilerGroup);

                    const varietyName = String(DiagramStore.getCellAttr(tilerGroup, "variety_name", "") || "").trim();
                    if (!varietyName) return getCropKeyFromTilerGroup(tilerGroup);

                    const matches = plannedByPlantAndVarietyName.get(`${plantId}|${normalizeIdentityName(varietyName)}|${PlanSchema.normalizeGrowthStageKey(DiagramStore.getCellAttr(tilerGroup, "growth_stage_key", ""))}`) || [];
                    const plantName = String(DiagramStore.getCellAttr(tilerGroup, "plant_name", "") || plantId).trim();
                    const label = `${plantName} - ${varietyName}`;
                    if (matches.length === 1) return matches[0];
                    diagnostics.push(matches.length > 1
                        ? `Diagram crop "${label}" matches multiple planned varieties and was ignored.`
                        : `Diagram crop "${label}" has no unique planned variety match and was ignored.`);
                    return "";
                };
            }

            /**
             * Scans relevant tiler groups once so counts, weekly harvest, and exact ranges share one identity.
             */
            function collectYearFactsFromTilers(tilerGroups, year, weekStarts, cropKeyToKgPerPlant, plan) {
                const diagnostics = [];
                const resolveCropKey = createPlanCropKeyResolver(plan, diagnostics);
                const actualPlantsByCropKey = new Map();
                const actualHarvestSeriesByCropKey = new Map();
                const actualHarvestDateRangeByCropKey = new Map();
                const actualHarvestSourceRowsByCropKey = new Map(); // CHANGE
                const ensureSeries = key => {
                    if (!actualHarvestSeriesByCropKey.has(key)) actualHarvestSeriesByCropKey.set(key, Array(weekStarts.length).fill(0));
                    return actualHarvestSeriesByCropKey.get(key);
                };
                const ensureSourceRows = key => { // CHANGE
                    if (!actualHarvestSourceRowsByCropKey.has(key)) actualHarvestSourceRowsByCropKey.set(key, []);
                    return actualHarvestSourceRowsByCropKey.get(key);
                }; // CHANGE

                for (const tilerGroup of tilerGroups) {
                    if (!shouldIncludeTilerGroupInYear(tilerGroup, year)) continue;
                    const plantCount = Number(DiagramStore.getCellAttr(tilerGroup, "plant_count", ""));
                    const count = Number.isFinite(plantCount) && plantCount > 0 ? Math.trunc(plantCount) : 0;
                    if (count <= 0) continue;
                    const key = resolveCropKey(tilerGroup);
                    if (!key) continue;

                    actualPlantsByCropKey.set(key, (actualPlantsByCropKey.get(key) || 0) + count);
                    const start = harvestStartYmd(tilerGroup);
                    const rawEnd = harvestEndYmd(tilerGroup);
                    const label = String(DiagramStore.getCellAttr(tilerGroup, "plant_name", "") || key).trim();
                    if (!PlanMath.hasYmd(start) || !PlanMath.hasYmd(rawEnd)) {
                        logHarvestWindowDiagnostic("incomplete", tilerGroup, year, key, label, start, rawEnd, count); // CHANGE
                        diagnostics.push(`Diagram harvest window for "${label}" is incomplete and was ignored.`);
                        continue;
                    }
                    if (start > rawEnd) {
                        logHarvestWindowDiagnostic("reversed", tilerGroup, year, key, label, start, rawEnd, count); // CHANGE
                        diagnostics.push(`Diagram harvest window for "${label}" has start date after end date and was ignored.`);
                        continue;
                    }
                    if (!harvestWindowOverlapsYear(tilerGroup, year)) continue;
                    const end = lastDiagramHarvestDay(tilerGroup);

                    const currentRange = actualHarvestDateRangeByCropKey.get(key);
                    actualHarvestDateRangeByCropKey.set(key, {
                        start: currentRange && currentRange.start < start ? currentRange.start : start,
                        end: currentRange && currentRange.end > end ? currentRange.end : end
                    });

                    const kgPerPlant = Number(cropKeyToKgPerPlant.get(key));
                    if (!Number.isFinite(kgPerPlant) || kgPerPlant <= 0) continue;
                    const sourceSeries = Array(weekStarts.length).fill(0); // CHANGE
                    PlanMath.addTotalKgAcrossWindowProrated(
                        ensureSeries(key),
                        weekStarts,
                        start,
                        end,
                        count * kgPerPlant,
                        year
                    );
                    PlanMath.addTotalKgAcrossWindowProrated( // CHANGE
                        sourceSeries,
                        weekStarts,
                        start,
                        end,
                        count * kgPerPlant,
                        year
                    ); // CHANGE
                    const namesRecord = plantingCropNames(tilerGroup); // CHANGE
                    ensureSourceRows(key).push({ // CHANGE
                        sourceId: cellId(tilerGroup),
                        cellId: cellId(tilerGroup),
                        label: plantingSourceLabel(tilerGroup, count),
                        plantName: namesRecord.plant, // CHANGE
                        varietyName: namesRecord.variety, // CHANGE
                        bedName: nonGenericBedName(tilerGroup), // CHANGE
                        plantCount: count,
                        harvestStart: start,
                        harvestEnd: end,
                        weeklyKg: sourceSeries
                    }); // CHANGE
                }

                return {
                    actualPlantsByCropKey,
                    actualHarvestSeriesByCropKey,
                    actualHarvestDateRangeByCropKey,
                    actualHarvestSourceRowsByCropKey, // CHANGE
                    diagnostics
                };
            }

            /**
             * Scans module descendants once and returns all diagram facts needed by recalculation.
             */
            function readYearFacts(moduleCell, year, weekStarts, cropKeyToKgPerPlant, plan, plantingCountOverrides = {}) { // CHANGE
                // Count overrides are read-only views; existing harvest dates and crop identities remain authoritative. // CHANGE
                const tilerGroups = getTilerGroups(moduleCell).map(cell => { // CHANGE
                    const key = cellKey ? cellKey(cell) : String(cell.id || ''); // CHANGE
                    if (!Object.prototype.hasOwnProperty.call(plantingCountOverrides, key)) return cell; // CHANGE
                    const count = Number(plantingCountOverrides[key]); // CHANGE
                    if (!Number.isInteger(count) || count < 0) throw new Error('Invalid planting count override for ' + key); // CHANGE
                    const view = Object.create(cell); // CHANGE
                    view.getAttribute = name => name === 'plant_count' ? String(count) : cell.getAttribute(name); // CHANGE
                    return view; // CHANGE
                }); // CHANGE
                return collectYearFactsFromTilers(tilerGroups, year, weekStarts, cropKeyToKgPerPlant, plan);
            }

            return {
                isTilerGroupCell,
                getCropKeyFromPlanCrop,
                getCropKeyFromTilerGroup,
                getAllDescendants,
                getFirstNonEmptyAttr,
                isPerennialTilerGroup,
                shouldIncludeTilerGroupInYear,
                actualPlantsMapFromModule,
                buildActualHarvestSeriesByCropKey,
                harvestStartYmd,
                harvestEndYmd,
                harvestWindowOverlapsYear,
                readGardenCropCandidates,
                createPlanCropKeyResolver,
                readYearFacts
            };
        })();

        const PlanRuntimeService = (() => {
            function addDaysYmd(ymd, days) {
                const ms = PlanMath.parseYmdLocalToMs(ymd);
                return Number.isFinite(ms)
                    ? PlanMath.toIsoDateLocal(new Date(PlanMath.addDaysMs(ms, days)))
                    : null;
            }

            function cropAvailableEndYmd(crop) {
                if (!PlanMath.hasYmd(crop && crop.harvestEnd)) return null;
                return String(crop.harvestEnd);
            }

            function cropHarvestOverlapsYear(crop, year) {
                if (!crop || !PlanMath.hasYmd(crop.harvestStart) || !PlanMath.hasYmd(crop.harvestEnd)) return false;
                const startMs = PlanMath.parseYmdLocalToMs(crop.harvestStart);
                const endMs = PlanMath.parseYmdLocalToMs(crop.harvestEnd);
                const yearStartMs = PlanMath.parseYmdLocalToMs(`${year}-01-01`);
                const yearEndExMs = PlanMath.parseYmdLocalToMs(`${Number(year) + 1}-01-01`);
                return Number.isFinite(startMs) && Number.isFinite(endMs) && startMs <= endMs && startMs < yearEndExMs && PlanMath.addDaysMs(endMs, 1) > yearStartMs;
            }

            function hasEstimatedHarvestWindow(crop) {
                return !!crop
                    && PlanMath.hasYmd(crop.estimatedHarvestStart)
                    && PlanMath.hasYmd(crop.estimatedHarvestEnd)
                    && String(crop.estimatedHarvestStart) <= String(crop.estimatedHarvestEnd);
            }

            function applyEstimatedHarvestWindow(crop) {
                if (!hasEstimatedHarvestWindow(crop)) return false;
                crop.harvestStart = crop.estimatedHarvestStart; // CHANGE: source-driven dates remain visible in the existing date fields.
                crop.harvestEnd = crop.estimatedHarvestEnd; // CHANGE: source-driven dates remain visible in the existing date fields.
                return true;
            }

            function resolveCropHarvestWindowSource(crop, hasExistingDates, exactRange) {
                const source = String(crop && (crop.preferredHarvestWindowSource || crop.harvestWindowSource) || "manual"); // CHANGE
                const hasEstimate = hasEstimatedHarvestWindow(crop);

                if (source === "actual_harvest" && hasExistingDates && exactRange) {
                    crop.harvestStart = exactRange.start;
                    crop.harvestEnd = exactRange.end;
                    PlanSchema.setCropHarvestWindowSource(crop, "actual_harvest", true); // CHANGE
                    return "actual_harvest";
                }

                if (source === "sowing_window_estimate" && hasEstimate) {
                    applyEstimatedHarvestWindow(crop);
                    PlanSchema.setCropHarvestWindowSource(crop, "sowing_window_estimate", true); // CHANGE
                    return "sowing_window_estimate";
                }

                if (source === "sowing_window_estimate" && !crop.estimatedHarvestUnavailableReason) {
                    PlanSchema.setCropHarvestWindowSource(crop, "sowing_window_estimate", true); // CHANGE
                    return "sowing_window_estimate";
                } // CHANGE: newly added crops can show a pending sowing window before dates arrive.

                const manualBlankWindow = source === "manual" && !PlanMath.hasYmd(crop.harvestStart) && !PlanMath.hasYmd(crop.harvestEnd);
                if (!crop.preferredHarvestWindowSource && !hasExistingDates && hasEstimate && (crop.__harvestWindowSourceMissing || manualBlankWindow)) { // CHANGE: explicit Manual dates remain selected.
                    applyEstimatedHarvestWindow(crop);
                    PlanSchema.setCropHarvestWindowSource(crop, "sowing_window_estimate", true); // CHANGE
                    return "sowing_window_estimate";
                }

                PlanSchema.setCropHarvestWindowSource(crop, "manual", true); // CHANGE
                return "manual";
            }

            function buildCarryoverCrops(moduleCell, year, plan) {
                return []; // CHANGE: supply is actual-record backed only; cross-year diagram harvest records are read directly by DiagramPlanReader.
            }

            function legacyShelfExtendedEndYmd(crop, harvestEnd) {
                if (!PlanMath.hasYmd(harvestEnd)) return null;
                const shelfDays = Math.max(0, Math.trunc(Number(crop && crop.shelfLifeDays) || 0));
                return shelfDays > 0 ? addDaysYmd(harvestEnd, shelfDays) : null;
            }

            function ymdMin(a, b) {
                if (!PlanMath.hasYmd(a)) return b;
                if (!PlanMath.hasYmd(b)) return a;
                return a < b ? a : b;
            }

            function ymdMax(a, b) {
                if (!PlanMath.hasYmd(a)) return b;
                if (!PlanMath.hasYmd(b)) return a;
                return a > b ? a : b;
            }

            function clampYmdIntoRange(value, lower, upper) {
                if (!PlanMath.hasYmd(value) || (!PlanMath.hasYmd(lower) && !PlanMath.hasYmd(upper))) return value;
                let clamped = value;
                if (PlanMath.hasYmd(lower) && clamped < lower) clamped = lower;
                if (PlanMath.hasYmd(upper) && clamped > upper) clamped = upper;
                return clamped;
            }

            function shouldAutoReplaceDate(current, lastAutomatic) {
                return !PlanMath.hasYmd(current)
                    || (PlanMath.hasYmd(lastAutomatic) && current === lastAutomatic);
            }

            function hasPositiveActualHarvestSeries(series) {
                return Array.isArray(series) && series.some(value => Number(value) > 0);
            }

            function syncCropDatesIfEnabled(plan, crop, oldSnapshot) {
                if (!crop || !crop.syncharvest) return;
                const harvestStart = crop.harvestStart;
                const harvestEnd = crop.harvestEnd;
                const availableEnd = cropAvailableEndYmd(crop);
                const previousHarvestEnd = oldSnapshot && oldSnapshot.he;
                const previousLegacyEnd = legacyShelfExtendedEndYmd(crop, previousHarvestEnd);
                const csa = commercialEnabled(Number(plan?.year)) && plan && plan.csa ? plan.csa : null; // CHANGE

                crop.__sync_lastHarvestStart = crop.__sync_lastHarvestStart ?? (oldSnapshot && oldSnapshot.hs) ?? "";
                crop.__sync_lastHarvestEnd = crop.__sync_lastHarvestEnd ?? (oldSnapshot && oldSnapshot.he) ?? "";
                crop.__sync_lastAvailEnd = crop.__sync_lastAvailEnd ?? (oldSnapshot && oldSnapshot.availEnd) ?? "";

                for (const selfLine of ((plan && plan.selfSufficiency && plan.selfSufficiency.lines) || [])) {
                    if (!selfLine || selfLine.cropId !== crop.id) continue;
                    if (previousLegacyEnd && String(selfLine.to || "") === previousLegacyEnd) selfLine.to = previousHarvestEnd; // NEW
                    if (shouldAutoReplaceDate(selfLine.from, crop.__sync_lastHarvestStart) && PlanMath.hasYmd(harvestStart)) {
                        selfLine.from = harvestStart; // NEW: self-use windows track the crop availability window when sync is enabled.
                    }
                    selfLine.from = clampYmdIntoRange(selfLine.from, harvestStart, availableEnd); // NEW

                    const lastAutomaticEnd = crop.__sync_lastAvailEnd || crop.__sync_lastHarvestEnd;
                    const looksAutomatic = PlanMath.hasYmd(harvestEnd)
                        && PlanMath.hasYmd(selfLine.to)
                        && String(selfLine.to) === String(harvestEnd);
                    if (shouldAutoReplaceDate(selfLine.to, lastAutomaticEnd) || looksAutomatic) {
                        if (PlanMath.hasYmd(availableEnd)) selfLine.to = availableEnd;
                        else if (PlanMath.hasYmd(harvestEnd)) selfLine.to = harvestEnd;
                    }
                    selfLine.to = clampYmdIntoRange(selfLine.to, harvestStart, availableEnd); // NEW
                }

                for (const demandLine of (commercialEnabled(Number(plan?.year)) ? ((plan && plan.demands) || []) : [])) { // CHANGE
                    if (!demandLine || demandLine.cropId !== crop.id) continue;
                    if (previousLegacyEnd && String(demandLine.to || "") === previousLegacyEnd) demandLine.to = previousHarvestEnd;
                    if (shouldAutoReplaceDate(demandLine.from, crop.__sync_lastHarvestStart) && PlanMath.hasYmd(harvestStart)) {
                        demandLine.from = harvestStart;
                    }
                    demandLine.from = clampYmdIntoRange(demandLine.from, harvestStart, availableEnd);

                    const lastAutomaticEnd = crop.__sync_lastAvailEnd || crop.__sync_lastHarvestEnd;
                    const looksAutomatic = PlanMath.hasYmd(harvestEnd)
                        && PlanMath.hasYmd(demandLine.to)
                        && String(demandLine.to) === String(harvestEnd);
                    if (shouldAutoReplaceDate(demandLine.to, lastAutomaticEnd) || looksAutomatic) {
                        if (PlanMath.hasYmd(availableEnd)) demandLine.to = availableEnd;
                        else if (PlanMath.hasYmd(harvestEnd)) demandLine.to = harvestEnd;
                    }
                    demandLine.to = clampYmdIntoRange(demandLine.to, harvestStart, availableEnd);
                }

                if (csa && Array.isArray(csa.components)) {
                    for (const component of csa.components) {
                        if (!component || component.cropId !== crop.id) continue;
                        if (previousLegacyEnd && String(component.end || "") === previousLegacyEnd) component.end = previousHarvestEnd;
                        const desiredStart = PlanMath.hasYmd(harvestStart) ? ymdMax(harvestStart, csa.start) : csa.start;
                        if (shouldAutoReplaceDate(component.start, crop.__sync_lastHarvestStart) && PlanMath.hasYmd(desiredStart)) {
                            component.start = desiredStart;
                        }
                        component.start = clampYmdIntoRange(component.start, harvestStart, availableEnd);

                        const desiredEnd = PlanMath.hasYmd(availableEnd)
                            ? ymdMin(availableEnd, csa.end)
                            : (PlanMath.hasYmd(harvestEnd) ? ymdMin(harvestEnd, csa.end) : csa.end);
                        const lastAutomaticEnd = crop.__sync_lastAvailEnd || crop.__sync_lastHarvestEnd;
                        if (shouldAutoReplaceDate(component.end, lastAutomaticEnd) && PlanMath.hasYmd(desiredEnd)) {
                            component.end = desiredEnd;
                        }
                        component.end = clampYmdIntoRange(component.end, harvestStart, availableEnd);
                    }
                }

                crop.__sync_lastHarvestStart = PlanMath.hasYmd(harvestStart) ? harvestStart : crop.__sync_lastHarvestStart;
                crop.__sync_lastHarvestEnd = PlanMath.hasYmd(harvestEnd) ? harvestEnd : crop.__sync_lastHarvestEnd;
                crop.__sync_lastAvailEnd = PlanMath.hasYmd(availableEnd) ? availableEnd : crop.__sync_lastAvailEnd;
            }

            function autoFillAndClampCsa(plan) {
                if (!commercialEnabled(Number(plan?.year))) return; // NEW: switching modes never reclamps retained CSA dates.
                plan.csa = plan.csa || { enabled: false, boxesPerWeek: 0, start: "", end: "", components: [] };
                plan.csa.components = Array.isArray(plan.csa.components) ? plan.csa.components : [];
                const cropsWithWindows = (plan.crops || []).filter(
                    crop => PlanMath.hasYmd(crop.harvestStart) && PlanMath.hasYmd(crop.harvestEnd)
                );

                if (cropsWithWindows.length) {
                    const minimumStart = cropsWithWindows.reduce(
                        (current, crop) => current < crop.harvestStart ? current : crop.harvestStart,
                        cropsWithWindows[0].harvestStart
                    );
                    const maximumEnd = cropsWithWindows.reduce((current, crop) => {
                        const end = cropAvailableEndYmd(crop) || crop.harvestEnd;
                        return current > end ? current : end;
                    }, cropAvailableEndYmd(cropsWithWindows[0]) || cropsWithWindows[0].harvestEnd);
                    if (!PlanMath.hasYmd(plan.csa.start)) plan.csa.start = minimumStart;
                    if (!PlanMath.hasYmd(plan.csa.end)) plan.csa.end = maximumEnd;
                }

                const cropsById = new Map((plan.crops || []).map(crop => [crop.id, crop]));
                for (const component of plan.csa.components) {
                    const crop = cropsById.get(component.cropId);
                    if (!crop) continue;
                    if (!PlanMath.hasYmd(component.start) && PlanMath.hasYmd(plan.csa.start)) component.start = plan.csa.start;
                    if (!PlanMath.hasYmd(component.end) && PlanMath.hasYmd(plan.csa.end)) component.end = plan.csa.end;
                    if (PlanMath.hasYmd(crop.harvestStart) && PlanMath.hasYmd(component.start) && component.start < crop.harvestStart) {
                        component.start = crop.harvestStart;
                    }
                    const maximumEnd = cropAvailableEndYmd(crop);
                    if (maximumEnd && PlanMath.hasYmd(component.end) && component.end > maximumEnd) component.end = maximumEnd;
                }
            }

            function recalculate(moduleCell, year, plan, plantingCountOverrides = {}) { // CHANGE
                PlanSchema.normalizeForRuntime(plan, year);
                const selectedYear = Number(plan.year);
                plan.__carryoverCrops = buildCarryoverCrops(moduleCell, selectedYear, plan);
                const weekStartDow = plan.weekStartDow;
                const weekStarts = PlanMath.buildWeekStartsForYearLocal(selectedYear, weekStartDow);
                const kgPerPlantByCropKey = new Map();

                for (const crop of plan.crops) {
                    const key = DiagramPlanReader.getCropKeyFromPlanCrop(crop);
                    const kgPerPlant = Number(crop.kgPerPlant);
                    if (Number.isFinite(kgPerPlant) && kgPerPlant > 0) kgPerPlantByCropKey.set(key, kgPerPlant);
                }

                const diagramFacts = DiagramPlanReader.readYearFacts(
                    moduleCell,
                    selectedYear,
                    weekStarts,
                    kgPerPlantByCropKey,
                    plan, plantingCountOverrides // CHANGE: simulate resized groups through the normal diagram supply reader.
                );
                const beforeHarvestById = new Map();

                for (const crop of plan.crops) {
                    const key = DiagramPlanReader.getCropKeyFromPlanCrop(crop);
                    crop.actualPlants = Math.max(0, Math.trunc(Number(diagramFacts.actualPlantsByCropKey.get(key)) || 0));
                    beforeHarvestById.set(crop.id, {
                        hs: crop.harvestStart,
                        he: crop.harvestEnd,
                        availEnd: cropAvailableEndYmd(crop)
                    });
                    crop.__actualHarvestWeeklyKg = diagramFacts.actualHarvestSeriesByCropKey.get(key)
                        || Array(weekStarts.length).fill(0);
                    crop.__actualHarvestSourceRows = diagramFacts.actualHarvestSourceRowsByCropKey.get(key) || []; // CHANGE
                    const exactRange = diagramFacts.actualHarvestDateRangeByCropKey.get(key);
                    const hasExistingDates = !!exactRange; // CHANGE: usable planting dates do not require a positive yield estimate.
                    resolveCropHarvestWindowSource(crop, hasExistingDates, exactRange); // CHANGE: choose manual, actual, or sowing-window estimate before downstream math.
                }

                for (const crop of plan.crops) syncCropDatesIfEnabled(plan, crop, beforeHarvestById.get(crop.id));
                autoFillAndClampCsa(plan);

                const warnings = Array.from(diagramFacts.diagnostics || []);
                for (const crop of plan.crops) if (crop.__growthStageUnavailable) warnings.push(PlanSchema.cropDisplayLabel(crop) + ": " + crop.__growthStageUnavailable); // CHANGE: unavailable stage rows retain demand and surface a plan warning.
                if (plan.__carryoverCrops.length) warnings.push(`${plan.__carryoverCrops.length} prior-year harvest window${plan.__carryoverCrops.length === 1 ? '' : 's'} included as carryover supply.`);
                const weekly = PlanMath.computePlanWeekly(plan, warnings);
                if (commercialEnabled(selectedYear) && plan.csa && weekly && weekly.csa) { // CHANGE: disabled calculations must not overwrite the retained CSA sale value.
                    plan.csa.__componentValuePerBox = Math.max(0, Number(weekly.csa.componentValuePerBox) || 0);
                    if (plan.csa.salePriceMode !== "manual") plan.csa.salePricePerBox = Math.max(0, Number(weekly.csa.salePricePerBox) || 0);
                }
                const cropTotals = PlanMath.computePlanCropTotals(plan, weekly);
                const totalsById = new Map(cropTotals.map(row => [String(row.crop.id), row]));
                const derivedByCropId = new Map();

                for (const crop of plan.crops) {
                    const totals = totalsById.get(String(crop.id)) || null;
                    const requiredPlants = totals && Number.isFinite(Number(totals.plantsReq)) && Number(totals.plantsReq) > 0
                        ? Math.ceil(Number(totals.plantsReq))
                        : 0;
                    const requiredSeeds = totals && Number.isFinite(Number(totals.seedsReq)) && Number(totals.seedsReq) > 0
                        ? Math.ceil(Number(totals.seedsReq))
                        : 0;
                    crop.plantsReq = requiredPlants;
                    crop.seedsReq = requiredSeeds;
                    const existingRange = diagramFacts.actualHarvestDateRangeByCropKey.get(DiagramPlanReader.getCropKeyFromPlanCrop(crop)); // NEW
                    derivedByCropId.set(String(crop.id), {
                        actualPlants: crop.actualPlants,
                        requiredPlants,
                        requiredSeeds,
                        harvestStart: crop.harvestStart || "",
                        harvestEnd: crop.harvestEnd || "",
                        harvestWindowSource: crop.harvestWindowSource || "manual",
                        estimatedHarvestStart: crop.estimatedHarvestStart || "",
                        estimatedHarvestEnd: crop.estimatedHarvestEnd || "",
                        estimatedHarvestUnavailableReason: crop.estimatedHarvestUnavailableReason || "",
                        actualHarvestWeeklyKg: crop.__actualHarvestWeeklyKg,
                        existingHarvestStart: existingRange?.start || "", existingHarvestEnd: existingRange?.end || "", // NEW
                        actualHarvestSourceRows: crop.__actualHarvestSourceRows // CHANGE
                    });
                }

                return {
                    plan,
                    year: selectedYear,
                    weekStarts,
                    weekly,
                    cropTotals,
                    warnings,
                    derivedByCropId
                };
            }

            return { recalculate, cropAvailableEndYmd, syncCropDatesIfEnabled, autoFillAndClampCsa, addDaysYmd, hasEstimatedHarvestWindow };
        })();
        return { PlanMath, PlanSchema, DiagramPlanReader, PlanRuntimeService }; // NEW
    } // NEW
    root.TrellisPlannerCore = Object.freeze({ create }); // NEW
})(typeof window !== 'undefined' ? window : globalThis); // NEW
