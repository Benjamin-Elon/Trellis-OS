// USL Trellis plugin module: Garden Scheduler annual pure planning core.
(function (root) {
    'use strict';

    const win = root || {};
    win.USL = win.USL || {};
    win.USL.scheduler = win.USL.scheduler || {};

    const shared = win.USL.scheduler.sharedCore;
    if (!shared) {
        throw new Error('Garden_Scheduler_Annual_Core.js requires Garden_Scheduler_Shared_Core.js.');
    }

    const {
        HARVEST_END_SEMANTICS,
        daysInMonth,
        addDaysUTC,
        asUTCDate,
        dateLTE,
        dayOfYear,
        fmtISO,
        finiteNumberOrNull,
        normId,
        parseISODateUTCValue,
        resolveHarvestWindowDays,
        isPerennialPlant,
        pickFrostByRisk,
        pickFallFrostByRisk,
        PolicyFlags,
        ScheduleInputs,
        asCoolingThresholdC,
        coolingGateThresholdC,
        dateFromDOY,
        normalizeBedProfile,
        estimateSoilTempC,
        bedFrostGateShiftDays,
        bedAdjustedTemperatureRecordOnDate,
        bedAdjustedMeanTemperatureOnDate,
        buildDailyTemperatureSeries,
        gddRateForDate,
        meanTemperatureOnDate,
        resolveMethodBehavior,
        validateAutoWindowMethodInputs,
        humanFeasibilityReason
    } = shared;

    const MULTI_WINDOW_MAX_MERGE_GAP_DAYS = 7;
    const MULTI_WINDOW_MIN_LENGTH_DAYS = 3;
    const DIAGNOSTIC_POLICIES = Object.freeze(new Set(['off', 'warn', 'block']));
    const THERMAL_GDD_SCALE_CAP = 2;
    const KILL_TEMP_ESTIMATE_BUFFER_C = 3;

    function monthMeanAt(date, monthlyAvgTemp) {
        return monthlyAvgTemp?.[date.getUTCMonth() + 1] ?? null;
    }
    function clampNumber(value, min, max) {
        if (value == null || value === '') return null;
        const n = Number(value);
        if (!Number.isFinite(n)) return null;
        return Math.max(min, Math.min(max, n));
    }
    function normalizeDiagnosticPolicy(value, fallback = 'warn') {
        const raw = String(value || fallback || 'warn').trim().toLowerCase();
        return DIAGNOSTIC_POLICIES.has(raw) ? raw : fallback;
    }
    function numberOrNull(value) {
        if (value == null || value === '') return null;
        const n = Number(value);
        return Number.isFinite(n) ? n : null;
    }
    function policyForFactor(plant, factor, fallback = 'warn') {
        const direct = plant?.[`${factor}_policy`];
        if (direct != null && String(direct).trim() !== '') return normalizeDiagnosticPolicy(direct, fallback);
        const generic = plant?.diagnostic_policy;
        if (generic != null && String(generic).trim() !== '') return normalizeDiagnosticPolicy(generic, fallback);
        return fallback;
    }
    function diagnosticLabel(diagnostic) {
        const factor = String(diagnostic?.factor || '').trim();
        const severity = String(diagnostic?.severity || '').trim();
        if (factor === 'photoperiod' && severity === 'info') return 'Photoperiod data missing';
        const factorLabel = ({
            establishment_heat: 'Establishment heat',
            quality_heat: 'Heat',
            photoperiod: 'Photoperiod',
            chilling: 'Chilling'
        })[factor] || factor.replace(/_/g, ' ').replace(/\b\w/g, ch => ch.toUpperCase());
        const severityLabel = severity === 'block' ? 'block' : (severity === 'warning' ? 'warning' : severity);
        return [factorLabel, severityLabel].filter(Boolean).join(' ');
    }
    function supportedPhotoperiodLatitude(latitudeDeg) {
        const lat = numberOrNull(latitudeDeg);
        if (lat == null || lat < -66.5 || lat > 66.5) return null;
        return lat;
    }
    function dayLengthHours(date, latitudeDeg) {
        const lat = supportedPhotoperiodLatitude(latitudeDeg);
        if (lat == null) return null;
        const doy = dayOfYear(date);
        const rad = Math.PI / 180;
        const decl = 23.44 * rad * Math.sin((2 * Math.PI / 365) * (doy - 81));
        const phi = lat * rad;
        const cosHourAngle = -Math.tan(phi) * Math.tan(decl);
        if (cosHourAngle >= 1) return 0;
        if (cosHourAngle <= -1) return 24;
        return (24 / Math.PI) * Math.acos(cosHourAngle);
    }
    function daysBetweenInclusive(start, end) {
        return Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
    }
    function isOverwinterSpringWindowDate(ctx, gateDate) {
        if (!ctx.overwinterAllowed || !ctx.useCoolingGate || !gateDate) return false;
        const frostDOY = Math.max(1, Math.min(366, Number(ctx.lastSpringFrostDOY || 0) + Number(ctx.springFrostGateShiftDays || 0)));
        if (ctx.cityLatitudeDeg < 0) { // CHANGE: local spring follows the southern winter, not January.
            const localDay = value => (value - 183 + 366) % 366; // CHANGE
            return localDay(dayOfYear(gateDate)) <= localDay(frostDOY); // CHANGE
        } // CHANGE
        return Number.isFinite(frostDOY) && dayOfYear(gateDate) <= frostDOY;
    }
    function firstCoolingCrossingDate({ thresholdC, monthlyAvgTemp, scanStart, scanEndHard }) {
        let cursor = asUTCDate(scanStart.getUTCFullYear(), scanStart.getUTCMonth() + 1, 1);
        const end = asUTCDate(scanEndHard.getUTCFullYear(), scanEndHard.getUTCMonth() + 1, 1);
        let armed = false;
        let previousWarmMonth = null;
        let previousWarmTemp = null;

        while (dateLTE(cursor, end)) {
            const Tcur = monthMeanAt(cursor, monthlyAvgTemp);
            if (Tcur == null) {
                armed = false;
                previousWarmMonth = null;
                previousWarmTemp = null;
            } else if (Tcur > thresholdC) {
                armed = true;
                previousWarmMonth = new Date(cursor);
                previousWarmTemp = Number(Tcur);
            } else if (armed && previousWarmMonth && previousWarmTemp != null) {
                const expectedNextMonth = asUTCDate(
                    previousWarmMonth.getUTCFullYear(),
                    previousWarmMonth.getUTCMonth() + 2,
                    1
                );
                if (expectedNextMonth.getTime() === cursor.getTime()) {
                    const dim = daysInMonth(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1);
                    const frac = Math.min(1, Math.max(
                        0,
                        (previousWarmTemp - thresholdC) / Math.max(1e-6, previousWarmTemp - Number(Tcur))
                    ));
                    const day = Math.max(1, Math.min(dim, Math.round(frac * dim)));
                    return asUTCDate(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, day);
                }
                armed = false;
                previousWarmMonth = null;
                previousWarmTemp = null;
            }
            cursor = asUTCDate(cursor.getUTCFullYear(), cursor.getUTCMonth() + 2, 1);
        }
        return null;
    }
    function accumulateGDDUntil(startDate, targetGDD, dailyRatesMap, seasonEnd) {
        let acc = 0;
        const tolerance = Math.max(1, targetGDD) * 1e-12; // CHANGE: calibrated floating-point sums must not add a spurious maturity day.
        let cur = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), startDate.getUTCDate()));
        while (acc < targetGDD) {
            if (seasonEnd && !dateLTE(cur, seasonEnd)) break;
            if (finiteNumberOrNull(dailyRatesMap?.[fmtISO(cur)] ?? dailyRatesMap?.[cur.getUTCMonth() + 1]) == null) return { date: cur, gdd: acc, reached: false, missingClimateDate: fmtISO(cur) }; // CHANGE: missing heat is distinct from a measured zero.
            const rate = gddRateForDate(dailyRatesMap, cur);
            acc += rate;
            if (acc + tolerance >= targetGDD) break; // CHANGE
            cur = addDaysUTC(cur, 1);
        }
        const reached = acc + tolerance >= targetGDD; // CHANGE
        return { date: cur, gdd: acc, reached };
    }
    function accumulateGDDBackward(targetDate, targetGDD, dailyRatesMap, seasonStart = null) {
        let acc = 0;
        let cur = addDaysUTC(targetDate, -1);
        while (acc < targetGDD) {
            if (seasonStart && dateLTE(cur, addDaysUTC(seasonStart, -1))) break;
            const rate = gddRateForDate(dailyRatesMap, cur);
            acc += rate;
            cur = addDaysUTC(cur, -1);
        }
        return { date: addDaysUTC(cur, 1), gdd: acc };
    }
    function maturityDateFromBudget(startDate, budget, dailyRatesMap, seasonEnd) {
        if (budget.mode !== 'gdd' || !Number.isFinite(budget.amount) || budget.amount <= 0) throw new Error('Harvest scheduling requires a positive gdd_to_maturity GDD budget.'); // CHANGE
        return accumulateGDDUntil(startDate, budget.amount, dailyRatesMap, seasonEnd).date;
    }
    function accumulateScaledGDDUntil(startDate, targetGDD, dailyRatesMap, seasonEnd, scaleFactor) {
        let acc = 0;
        let cur = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), startDate.getUTCDate()));
        const scale = Number.isFinite(Number(scaleFactor)) && Number(scaleFactor) > 0 ? Number(scaleFactor) : 1;
        while (acc + Math.abs(targetGDD) * 1e-12 < targetGDD) { // CHANGE: the exact 2x cap remains attainable despite floating-point summation.
            if (seasonEnd && !dateLTE(cur, seasonEnd)) break;
            acc += gddRateForDate(dailyRatesMap, cur) * scale;
            if (acc + Math.abs(targetGDD) * 1e-12 >= targetGDD) break; // CHANGE
            cur = addDaysUTC(cur, 1);
        }
        return { date: cur, gdd: acc, reached: acc + Math.abs(targetGDD) * 1e-12 >= targetGDD, scaleFactor: scale }; // CHANGE
    }
    function dateFromDoyAfter(date, doy, scanEndHard) {
        const normalized = Math.max(1, Math.min(366, Math.round(Number(doy))));
        if (!Number.isFinite(normalized)) return null;
        let candidate = dateFromDOY(date.getUTCFullYear(), normalized);
        if (!candidate || candidate <= date) candidate = dateFromDOY(date.getUTCFullYear() + 1, normalized);
        return candidate && (!scanEndHard || candidate <= scanEndHard) ? candidate : null;
    }
    function firstCropTemperatureDeadlineAfter(planner, sowDate) { // CHANGE: index immutable climate once instead of rescanning the full horizon for every candidate.
        const ctx = planner.ctx; // CHANGE
        const tmin = finiteNumberOrNull(ctx?.env?.Tmin);
        if (tmin == null) return null;
        if (!planner.temperatureDeadlines) { // CHANGE
            planner.temperatureDeadlines = []; // CHANGE
            for (let cur = new Date(ctx.scanStart); cur <= ctx.scanEndHard; cur = addDaysUTC(cur, 1)) { // CHANGE
                const mean = bedAdjustedMeanTemperatureOnDate(cur, ctx.dailyClimate || ctx.monthlyAvg, ctx.bedProfile); // CHANGE
                if (mean != null && mean < tmin) planner.temperatureDeadlines.push(cur); // CHANGE
            } // CHANGE
        } // CHANGE
        let left = 0, right = planner.temperatureDeadlines.length; // CHANGE
        while (left < right) { // CHANGE
            const middle = (left + right) >>> 1; // CHANGE
            if (planner.temperatureDeadlines[middle] <= sowDate) left = middle + 1; else right = middle; // CHANGE
        } // CHANGE
        return planner.temperatureDeadlines[left] || null; // CHANGE
    }
    function resolveThermalGddDeadline(planner, sowDate) {
        const C = planner.ctx;
        if (C.overwinterAllowed) return { date: C.scanEndHard, source: 'scan hard end' }; // CHANGE: a frost-tolerant overwinter crop can accumulate heat after its first winter.
        const fallDoy = pickFallFrostByRisk(C.city, C.springFrostRisk);
        const fallDate = fallDoy == null ? null : dateFromDoyAfter(sowDate, fallDoy, C.scanEndHard);
        if (fallDate) return { date: fallDate, source: 'fall frost' };
        const cropDeadline = firstCropTemperatureDeadlineAfter(planner, sowDate); // CHANGE
        if (cropDeadline) return { date: cropDeadline, source: 'crop temperature deadline' };
        return { date: C.scanEndHard, source: 'scan hard end' };
    }
    function earlierGddDeadline(left, right) {
        if (!left) return right;
        if (!right) return left;
        return right.date < left.date ? right : left;
    }
    function thermalWarning(type, message, extra = {}) {
        return Object.freeze({ type, severity: 'warning', message, ...extra });
    }
    function thermalYieldFactor(T, cropTemp) {
        const { Tmin, ToptLow, ToptHigh, Tmax } = cropTemp;
        if (T <= Tmin || T >= Tmax) return 0;
        if (T < ToptLow) return (T - Tmin) / Math.max(1e-9, (ToptLow - Tmin));
        if (T <= ToptHigh) return 1;
        return (Tmax - T) / Math.max(1e-9, (Tmax - ToptHigh));
    }
    function displayYieldPercent(value) { // CHANGE: express yield feasibility in user-facing percentages.
        const n = Number(value);
        const bounded = Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
        return Math.round(bounded * 100);
    }
    function lowYieldFeasibilityMessage(yieldMultiplier, minYieldMultiplier) { // CHANGE: translate multiplier internals into risk language.
        const yieldPercent = displayYieldPercent(yieldMultiplier);
        const reductionPercent = displayYieldPercent(1 - yieldMultiplier);
        const minimumPercent = displayYieldPercent(minYieldMultiplier);
        return `Selected date predicts a ${reductionPercent}% yield reduction (${yieldPercent}% of normal yield), below your ${minimumPercent}% minimum.`;
    }
    function weightedMeanTempOverRange(startDate, endDate, monthlyAvgTemp, dailyRatesMap, Tbase = 10, dailyClimate = null, bedProfile = null) {
        let cur = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), startDate.getUTCDate()));
        const sampleEnd = endDate > startDate ? endDate : addDaysUTC(startDate, 1);
        let sum = 0, n = 0;
        while (cur < sampleEnd) {
            const m = cur.getUTCMonth() + 1;
            let T = dailyClimate ? bedAdjustedMeanTemperatureOnDate(cur, dailyClimate, bedProfile) : null;
            if (T == null) T = bedAdjustedMeanTemperatureOnDate(cur, monthlyAvgTemp, bedProfile);
            if (T == null) T = monthlyAvgTemp?.[m];
            if (T == null) {
                const gdd = gddRateForDate(dailyRatesMap, cur);
                T = gdd > 0 ? (Tbase + gdd) : (Tbase - 2);
            }
            sum += T; n += 1; cur = addDaysUTC(cur, 1);
        }
        return n > 0 ? (sum / n) : Tbase;
    }
    function coldSurvivalThresholdC(plant) {
        const explicit = finiteNumberOrNull(plant?.killtemp_c);
        if (explicit != null) return explicit;
        const tmin = finiteNumberOrNull(plant?.tmin_c);
        return tmin != null ? tmin - KILL_TEMP_ESTIMATE_BUFFER_C : 0;
    }
    function formatColdSurvivalFailureReason(failure) {
        return `cold_survival_temp(min ${failure.min.toFixed(1)}<${failure.threshold.toFixed(1)})`;
    }
    function findColdSurvivalFailure(planner, fieldStartDate, endExclusive) {
        if (!fieldStartDate || !endExclusive || endExclusive <= fieldStartDate) return null;
        const C = planner.ctx;
        const threshold = coldSurvivalThresholdC(C.plant);
        if (!planner.coldFailures) { // CHANGE: index the same daily survival rule once per resolved planner.
            planner.coldFailures = []; // CHANGE
            for (let cur = new Date(C.scanStart); cur <= C.scanEndHard; cur = addDaysUTC(cur, 1)) { // CHANGE
                const min = finiteNumberOrNull(bedAdjustedTemperatureRecordOnDate(cur, C.dailyClimate || C.monthlyAvg, C.bedProfile)?.min); // CHANGE
                if (min != null && min < threshold) planner.coldFailures.push({ date: cur, min, threshold, deadline: addDaysUTC(cur, -1) }); // CHANGE
            } // CHANGE
        } // CHANGE
        let left = 0, right = planner.coldFailures.length; // CHANGE
        while (left < right) { const middle = (left + right) >>> 1; if (planner.coldFailures[middle].date < fieldStartDate) left = middle + 1; else right = middle; } // CHANGE
        const failure = planner.coldFailures[left]; // CHANGE
        return failure && failure.date < endExclusive ? failure : null; // CHANGE
    }
    function coldSurvivalGddDeadline(planner, fieldStartDate) {
        const failure = findColdSurvivalFailure(planner, fieldStartDate, addDaysUTC(planner.ctx.scanEndHard, 1));
        if (!failure) return null;
        const harvestSafeDeadline = addDaysUTC(failure.date, -Math.max(1, Math.round(planner.ctx.HW_DAYS || 0))); // CHANGE: a zero-day harvest still needs its maturity milestone before lethal cold.
        return { date: harvestSafeDeadline, source: 'lethal cold', coldFailure: failure };
    }
    function assessColdSurvival(planner, fieldStartDate, harvestEndDate) {
        const failure = findColdSurvivalFailure(planner, fieldStartDate, harvestEndDate);
        if (failure) return { ok: false, reason: formatColdSurvivalFailureReason(failure) };
        return { ok: true };
    }
    /** Find the first required day without temperature data using one index per input snapshot. */ // CHANGE
    function firstMissingClimateDate(planner, start, endExclusive) { // CHANGE
        const C = planner.ctx; // CHANGE
        if (!planner.missingClimateDates) { // CHANGE
            planner.missingClimateDates = []; // CHANGE
            for (let date = new Date(C.scanStart); date <= C.scanEndHard; date = addDaysUTC(date, 1)) { // CHANGE
                if (!shared.temperatureRecordOnDate(date, C.dailyClimate || C.monthlyAvg)) planner.missingClimateDates.push(date); // CHANGE
            } // CHANGE
        } // CHANGE
        let left = 0, right = planner.missingClimateDates.length; // CHANGE
        while (left < right) { // CHANGE
            const middle = (left + right) >>> 1; // CHANGE
            if (planner.missingClimateDates[middle] < start) left = middle + 1; else right = middle; // CHANGE
        } // CHANGE
        const date = planner.missingClimateDates[left]; // CHANGE
        return date && date < endExclusive ? date : null; // CHANGE
    } // CHANGE
    function sampleMeanTempOverDays(startDate, days, ctx) {
        const count = Math.max(1, Math.round(Number(days) || 1));
        return weightedMeanTempOverRange(startDate, addDaysUTC(startDate, count), ctx.monthlyAvg, ctx.dailyRates, ctx.Tbase, ctx.dailyClimate, ctx.bedProfile);
    }
    function dateForDiagnosticStage(stage, sowDate, feasibleResult, plant) {
        const normalized = String(stage || '').trim().toLowerCase();
        if (normalized === 'sow' || normalized === 'establishment') return sowDate;
        if (normalized === 'germination' || normalized === 'germ') {
            const germDays = Math.max(0, Math.round(numberOrNull(plant?.days_germ) ?? 0));
            return addDaysUTC(sowDate, germDays);
        }
        if (normalized === 'harvest' || normalized === 'harvest_start' || normalized === 'harvest_quality' || normalized === 'maturity') return feasibleResult?.maturity || feasibleResult?.harvestStart || sowDate;
        if (normalized === 'harvest_end') return feasibleResult?.harvestEnd || feasibleResult?.maturity || sowDate;
        return feasibleResult?.maturity || sowDate;
    }
    /** Describe diagnostic stages in gardening language rather than internal stage identifiers. */ // CHANGE
    function diagnosticStageSummary(stage) { // CHANGE
        return ({ sow: 'sowing', establishment: 'establishment', germ: 'germination', germination: 'germination', harvest: 'harvest', harvest_start: 'harvest', harvest_quality: 'harvest', maturity: 'maturity', harvest_end: 'late harvest' })[stage] || String(stage || 'growth').replace(/_/g, ' '); // CHANGE
    } // CHANGE
    function makeDiagnostic({ factor, stage, severity, policy, startDate, endDate, threshold = null, observed = null, message, summaryMessage }) { // CHANGE: summary copy supplements the full diagnostic without changing other views.
        return Object.freeze({
            factor,
            stage,
            severity,
            policy,
            startISO: startDate ? fmtISO(startDate) : '',
            endISO: endDate ? fmtISO(endDate) : '',
            threshold,
            observed,
            message, summaryMessage // CHANGE
        });
    }
    function evaluateScheduleQualityDiagnostics({ sowDate, feasibleResult, planner }) {
        if (!feasibleResult || !feasibleResult.ok) return [];
        const ctx = planner.ctx;
        const plant = ctx.plant || {};
        const diagnostics = [];

        const establishmentMax = numberOrNull(plant.establishment_temp_max_c);
        const establishmentPolicy = policyForFactor(plant, 'establishment_heat', 'warn');
        if (establishmentMax != null && establishmentPolicy !== 'off') {
            const days = Math.max(1, Math.round(numberOrNull(plant.establishment_heat_window_days) ?? numberOrNull(plant.days_germ) ?? 3));
            const observed = sampleMeanTempOverDays(sowDate, days, ctx);
            if (observed > establishmentMax) diagnostics.push(makeDiagnostic({
                factor: 'establishment_heat',
                stage: 'establishment',
                severity: establishmentPolicy === 'block' ? 'block' : 'warning',
                policy: establishmentPolicy,
                startDate: sowDate,
                endDate: addDaysUTC(sowDate, days),
                threshold: establishmentMax,
                observed: Number(observed.toFixed(1)),
                message: `Establishment heat risk: mean temperature ${observed.toFixed(1)} C exceeds ${establishmentMax} C.`, // CHANGE
                summaryMessage: 'Heat risk during establishment.' // CHANGE
            }));
        }

        const qualityMax = numberOrNull(plant.quality_temp_max_c);
        const qualityPolicy = policyForFactor(plant, 'quality_heat', 'warn');
        if (qualityMax != null && qualityPolicy !== 'off') {
            const stage = String(plant.heat_stress_stage || 'harvest_quality').trim() || 'harvest_quality';
            const stageDate = dateForDiagnosticStage(stage, sowDate, feasibleResult, plant);
            const observed = sampleMeanTempOverDays(stageDate, Math.max(1, Math.min(ctx.HW_DAYS || 1, 7)), ctx);
            if (observed > qualityMax) diagnostics.push(makeDiagnostic({
                factor: 'quality_heat',
                stage,
                severity: qualityPolicy === 'block' ? 'block' : 'warning',
                policy: qualityPolicy,
                startDate: stageDate,
                endDate: addDaysUTC(stageDate, Math.max(1, Math.min(ctx.HW_DAYS || 1, 7))),
                threshold: qualityMax,
                observed: Number(observed.toFixed(1)),
                message: `Quality heat risk: mean ${stage} temperature ${observed.toFixed(1)} C exceeds ${qualityMax} C.`, // CHANGE
                summaryMessage: `Heat may reduce crop quality during ${diagnosticStageSummary(stage)}.` // CHANGE
            }));
        }

        const criticalDaylength = numberOrNull(plant.critical_daylength_hours);
        const photoperiodResponse = String(plant.photoperiod_response || '').trim().toLowerCase();
        const photoperiodPolicy = policyForFactor(plant, 'photoperiod', 'warn');
        if (criticalDaylength != null && photoperiodResponse && photoperiodResponse !== 'day_neutral' && photoperiodPolicy !== 'off') {
            const stage = String(plant.photoperiod_stage || 'maturity').trim() || 'maturity';
            const stageDate = dateForDiagnosticStage(stage, sowDate, feasibleResult, plant);
            const latitude = numberOrNull(ctx.cityLatitudeDeg);
            const observed = dayLengthHours(stageDate, latitude);
            if (observed == null) {
                diagnostics.push(makeDiagnostic({
                    factor: 'photoperiod',
                    stage,
                    severity: 'info',
                    policy: photoperiodPolicy,
                    startDate: stageDate,
                    endDate: stageDate,
                    threshold: criticalDaylength,
                    observed: null,
                    message: 'Photoperiod data missing: city latitude is missing or outside the supported -66.5 to 66.5 degree range.'
                }));
            } else {
                const mismatch = (photoperiodResponse === 'long_day' && observed < criticalDaylength)
                    || (photoperiodResponse === 'short_day' && observed > criticalDaylength);
                if (mismatch) diagnostics.push(makeDiagnostic({
                    factor: 'photoperiod',
                    stage,
                    severity: photoperiodPolicy === 'block' ? 'block' : 'warning',
                    policy: photoperiodPolicy,
                    startDate: stageDate,
                    endDate: stageDate,
                    threshold: criticalDaylength,
                    observed: Number(observed.toFixed(1)),
                    message: `Photoperiod risk: ${stage} day length ${observed.toFixed(1)} h does not fit ${photoperiodResponse.replace('_', '-')} threshold ${criticalDaylength} h.`, // CHANGE
                    summaryMessage: `Unsuitable day length during ${diagnosticStageSummary(stage)}.` // CHANGE
                }));
            }
        }

        const chillingRequired = numberOrNull(plant.chilling_required_days) ?? (numberOrNull(plant.chilling_required_hours) != null ? numberOrNull(plant.chilling_required_hours) / 24 : null);
        const chillingMin = numberOrNull(plant.chilling_temp_min_c) ?? -2;
        const chillingMax = numberOrNull(plant.chilling_temp_max_c) ?? 10;
        const chillingPolicy = policyForFactor(plant, 'chilling', 'warn');
        if (chillingRequired != null && chillingRequired > 0 && chillingPolicy !== 'off') {
            const stage = String(plant.chilling_stage || 'maturity').trim() || 'maturity';
            const stageDate = dateForDiagnosticStage(stage, sowDate, feasibleResult, plant);
            let count = 0;
            for (let d = new Date(sowDate); d < stageDate; d = addDaysUTC(d, 1)) {
                const temp = weightedMeanTempOverRange(d, addDaysUTC(d, 1), ctx.monthlyAvg, ctx.dailyRates, ctx.Tbase, ctx.dailyClimate, ctx.bedProfile);
                if (temp >= chillingMin && temp <= chillingMax) count += 1;
            }
            if (count < chillingRequired) diagnostics.push(makeDiagnostic({
                factor: 'chilling',
                stage,
                severity: chillingPolicy === 'block' ? 'block' : 'warning',
                policy: chillingPolicy,
                startDate: sowDate,
                endDate: stageDate,
                threshold: Number(chillingRequired.toFixed(1)),
                observed: Number(count.toFixed(1)),
                message: `Chilling risk: ${count.toFixed(0)} suitable chilling days before ${stage}, below required ${chillingRequired.toFixed(0)}.`, // CHANGE
                summaryMessage: `Not enough chilling before ${diagnosticStageSummary(stage)}.` // CHANGE
            }));
        }

        return diagnostics;
    }
    function diagnosticsHaveBlockingPolicy(diagnostics) {
        return (diagnostics || []).some(diagnostic => diagnostic && diagnostic.policy === 'block' && diagnostic.severity === 'block');
    }
    function summarizeWindowDiagnostics(diagnostics) {
        const countsByLabel = new Map();
        for (const diagnostic of diagnostics || []) {
            const label = diagnosticLabel(diagnostic);
            if (label) countsByLabel.set(label, (countsByLabel.get(label) || 0) + 1);
        }
        return Array.from(countsByLabel.keys()).sort().map(label => {
            const count = countsByLabel.get(label) || 0;
            return `${label} (${count} ${count === 1 ? 'date' : 'dates'})`;
        }).join(', ');
    }
    function diagnosticRangeKey(diagnostic) {
        return [
            diagnostic?.factor || '',
            diagnostic?.severity || '',
            diagnostic?.policy || '',
            diagnostic?.stage || '',
            diagnostic?.threshold ?? ''
        ].join('|');
    }
    function compressScheduleQualityDiagnosticRanges(rows) {
        const ranges = [];
        const openByKey = new Map();
        function closeMissingKeys(activeKeys, previousISO) {
            for (const [key, range] of Array.from(openByKey.entries())) {
                if (activeKeys.has(key)) continue;
                range.endISO = previousISO || range.endISO;
                ranges.push(Object.freeze(range));
                openByKey.delete(key);
            }
        }
        let previousISO = '';
        for (const row of rows || []) {
            const sowISO = String(row?.sowISO || '').trim();
            if (!sowISO) continue;
            const diagnostics = Array.isArray(row.diagnostics) ? row.diagnostics : [];
            const activeKeys = new Set(diagnostics.map(diagnosticRangeKey));
            closeMissingKeys(activeKeys, previousISO);
            for (const diagnostic of diagnostics) {
                const key = diagnosticRangeKey(diagnostic);
                const observed = numberOrNull(diagnostic.observed);
                let range = openByKey.get(key);
                if (!range) {
                    range = {
                        factor: diagnostic.factor,
                        severity: diagnostic.severity,
                        policy: diagnostic.policy,
                        stage: diagnostic.stage,
                        label: diagnosticLabel(diagnostic),
                        startISO: sowISO,
                        endISO: sowISO,
                        threshold: diagnostic.threshold ?? null,
                        observedMin: observed,
                        observedMax: observed,
                        messages: []
                    };
                    openByKey.set(key, range);
                }
                range.endISO = sowISO;
                if (observed != null) {
                    range.observedMin = range.observedMin == null ? observed : Math.min(range.observedMin, observed);
                    range.observedMax = range.observedMax == null ? observed : Math.max(range.observedMax, observed);
                }
                if (diagnostic.message && range.messages.indexOf(diagnostic.message) < 0 && range.messages.length < 3) {
                    range.messages.push(diagnostic.message);
                }
            }
            previousISO = sowISO;
        }
        closeMissingKeys(new Set(), previousISO);
        return ranges;
    }
    function evaluateSowDateDiagnostics(inputs, startISO = inputs?.startISO) {
        const sowDate = parseISODateUTCValue(startISO);
        if (!sowDate) {
            return Object.freeze({ feasible: false, reason: 'invalid_sow_date', diagnostics: Object.freeze([]), blockingDiagnostics: Object.freeze([]) });
        }
        const planner = new Planner(inputs);
        const assessment = assessScheduleDate(planner, sowDate); // CHANGE: guards inspect the same warning-enabled timeline used by Save.
        const feasibleResult = assessment.feasibleResult; // CHANGE
        const diagnostics = assessment.diagnostics; // CHANGE
        const blockingDiagnostics = assessment.blockers; // CHANGE
        return Object.freeze({
            feasible: assessment.status !== 'blocked', // CHANGE
            reason: assessment.reason || '', // CHANGE
            diagnostics: Object.freeze(diagnostics.slice()),
            blockingDiagnostics: Object.freeze(blockingDiagnostics),
            feasibleResult
        });
    }

    class Planner {
        constructor(inputs) {
            this.inputs = inputs; this.assessments = new Map(); // CHANGE: resolve climate once and reuse per-date assessments.
            const { plant, city, planningMode, methodCategoryId, methodId, policy } = inputs;
            const { startDate, seasonEnd, env, dailyRates, monthlyAvg, dailyClimate, scanStart, scanEndHard } = inputs.derived();
            if (isPerennialPlant(plant)) {
                throw new Error('Perennial schedules use lifespan dates instead of the maturity planner.');
            }
            const budget = plant.firstHarvestBudget();
            if (budget?.mode !== 'gdd' || !Number.isFinite(budget.amount) || budget.amount <= 0) throw new Error('Harvest scheduling requires a positive gdd_to_maturity GDD budget.'); // CHANGE
            if (!Number.isFinite(inputs.minYieldMultiplier)) throw new Error('Minimum yield must be a finite number.'); // CHANGE
            if (!Object.values(env).every(Number.isFinite) || !(env.Tmin <= env.ToptLow && env.ToptLow <= env.ToptHigh && env.ToptHigh <= env.Tmax && env.Tbase < env.Tmax)) throw new Error('Crop temperature thresholds must be finite and ordered.'); // CHANGE
            this.derived = { startDate, seasonEnd, env, dailyRates, monthlyAvg, dailyClimate, scanStart, scanEndHard }; // CHANGE
            const HW_DAYS = resolveHarvestWindowDays(inputs.harvestWindowDays, plant);
            const frostCity = { ...city }; // CHANGE: stored frost percentiles take precedence; inferred dates use the selected normal source.
            if (dailyClimate.monthlyNormals) for (let month = 1; month <= 12; month++) { // CHANGE
                const normal = shared.normalizeTemperatureRecord(dailyClimate.monthlyNormals[month]); // CHANGE
                frostCity[`avg_monthly_low_c${month}`] = normal?.min ?? null; frostCity[`avg_monthly_high_c${month}`] = normal?.max ?? null; // CHANGE
            } // CHANGE
            const coolingThreshold = coolingGateThresholdC(plant); // FIX: only cross-year crops use fall cooling gates
            let coolingCross = null;
            if (coolingThreshold != null) {
                coolingCross = firstCoolingCrossingDate({ thresholdC: coolingThreshold, monthlyAvgTemp: monthlyAvg, scanStart, scanEndHard });
            }
            this.ctx = Object.freeze({
                planningMode,
                methodCategoryId: normId(methodCategoryId),
                methodId: normId(methodId),
                useCoolingGate: coolingThreshold != null,
                coolingThresholdC: coolingThreshold,
                coolingCrossDate: coolingCross,
                overwinterAllowed: policy.overwinterAllowed,
                annualCrossYearHarvestAllowed: policy.annualCrossYearHarvestAllowed !== false,
                useSoilTempGate: policy.useSoilTempGate,
                soilGateThresholdC: policy.soilGateThresholdC,
                soilGateConsecutiveDays: policy.soilGateConsecutiveDays,
                useSpringFrostGate: policy.useSpringFrostGate,
                springFrostRisk: policy.springFrostRisk,
                lastSpringFrostDOY: pickFrostByRisk(frostCity, policy.springFrostRisk), // CHANGE
                springFrostGateShiftDays: bedFrostGateShiftDays(inputs.bedProfile),
                plant,
                minYieldMultiplier: finiteNumberOrNull(inputs.minYieldMultiplier) ?? 0, // CHANGE
                HW_DAYS,
                BUDGET: budget,
                env,
                dailyRates,
                monthlyAvg,
                dailyClimate,
                bedProfile: inputs.bedProfile && Object.isFrozen(inputs.bedProfile) ? inputs.bedProfile : Object.freeze(normalizeBedProfile(inputs.bedProfile)), // CHANGE: reuse immutable input snapshots across lead candidates.
                bedProfileSource: inputs.bedProfileSource || 'generic garden bed',
                Tbase: env.Tbase,
                cityLatitudeDeg: finiteNumberOrNull(inputs.cityLatitudeDeg ?? city?.latitude ?? city?.lat), // CHANGED: Cities.latitude is canonical.
                city: frostCity, // CHANGE: all frost gates use the same selected normal source.
                startDate,
                seasonEnd,
                scanStart,
                sowScanEnd: asUTCDate(scanStart.getUTCFullYear(), 12, 31),
                scanEndHard,
            });
        }

        gddRateOn(d) { return gddRateForDate(this.ctx.dailyRates, d); }
        addDays(d, k) { return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + k)); }
        withinWindow(d) { return d >= this.ctx.scanStart && d <= this.ctx.scanEndHard; }
        normalizeUtcMidnight(d) { return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); }
        soilGateOK(startDate) {
            const { soilGateConsecutiveDays, soilGateThresholdC, monthlyAvg, dailyClimate, bedProfile } = this.ctx;
            let cur = new Date(startDate);
            for (let i = 0; i < soilGateConsecutiveDays; i++) {
                const Tsoil = estimateSoilTempC(cur, dailyClimate || monthlyAvg, bedProfile); // ADDED: interpolate city air and adjust for bed conditions.
                if (cur > this.ctx.scanEndHard || Tsoil == null || Tsoil < soilGateThresholdC) return false; // CHANGE
                cur = this.addDays(cur, 1);
            }
            return true;
        }
        checkSpringFrostGate(gateDate) {
            const C = this.ctx;
            if (!C.useSpringFrostGate || !gateDate) return { ok: true };
            if (isOverwinterSpringWindowDate(C, gateDate)) return { ok: true };
            const doy = shared.dayOfYear(gateDate);
            const gateDOY = Math.max(1, Math.min(366, Number(C.lastSpringFrostDOY || 0) + Number(C.springFrostGateShiftDays || 0)));
            if (C.cityLatitudeDeg < 0) { // CHANGE: southern frost-free seasons wrap January.
                const fallDOY = pickFallFrostByRisk(C.city, C.springFrostRisk); // CHANGE
                if (fallDOY != null && fallDOY < gateDOY && doy < fallDOY) return { ok: true }; // CHANGE
            } // CHANGE
            if (doy < gateDOY) {
                return { ok: false, reason: `spring_frost_gate(doy ${doy} < ${gateDOY})` };
            }
            return { ok: true };
        }
        checkCoolingGate(gateDate) {
            const C = this.ctx;
            if (!C.useCoolingGate || !gateDate) return { ok: true };
            if (isOverwinterSpringWindowDate(C, gateDate)) return { ok: true };
            if (!C.coolingCrossDate || gateDate < C.coolingCrossDate) return { ok: false, reason: 'cooling_gate' };
            return { ok: true };
        }
        checkSoilGate(gateDate) {
            const C = this.ctx;
            if (!C.useSoilTempGate) return { ok: true };
            if (!gateDate) return { ok: false, reason: 'soil_gate_missing_date' };
            for (let n = 0; n < C.soilGateConsecutiveDays; n++) if (estimateSoilTempC(this.addDays(gateDate, n), C.dailyClimate || C.monthlyAvg, C.bedProfile) == null) return { ok: false, reason: 'soil_gate_missing_climate' }; // CHANGE
            if (!this.soilGateOK(gateDate)) return { ok: false, reason: 'soil_gate' };
            return { ok: true };
        }
        isSowFeasible(sowDate) {
            return assessSowDateForSchedule(this, sowDate);
        }
        findNextFeasible(startCandidate, maxDays = 366) {
            const startMs = Math.max(
                this.normalizeUtcMidnight(startCandidate).getTime(),
                this.normalizeUtcMidnight(this.ctx.scanStart).getTime()
            );
            let d = new Date(startMs);
            for (let i = 0; i <= maxDays && d <= this.ctx.scanEndHard; i++) {
                const feas = this.isSowFeasible(d);
                if (feas.ok) return { date: d, info: feas };
                d = this.addDays(d, 1);
            }
            return { date: null, info: null };
        }
    }

    function getGateDateForCandidate(planner, sowDate) {
        const C = planner.ctx;
        if (C.planningMode === 'direct_sow') return new Date(sowDate);
        if (C.planningMode === 'transplant_indoor') {
            const dTrans = Number(C.plant?.days_transplant ?? NaN);
            const daysTrans = Number.isFinite(dTrans) && dTrans > 0 ? Math.round(dTrans) : 0;
            return planner.addDays(sowDate, daysTrans);
        }
        if (C.planningMode === 'transplant_outdoor') return new Date(sowDate);
        return new Date(sowDate);
    }
    function validateNonThermalSowDate(planner, sowDate) {
        if (!planner.withinWindow(sowDate) || sowDate > planner.ctx.sowScanEnd) return { ok: false, reason: 'outside_scan_window' };
        const gateDate = getGateDateForCandidate(planner, sowDate);
        if (!gateDate || !planner.withinWindow(gateDate)) return { ok: false, reason: 'gate_outside_scan_window' };
        const frost = planner.checkSpringFrostGate(gateDate);
        if (!frost.ok) return frost;
        const cooling = planner.checkCoolingGate(gateDate);
        if (!cooling.ok) return cooling;
        const soil = planner.checkSoilGate(gateDate);
        if (!soil.ok) return soil;
        return { ok: true, gateDate };
    }
    function formatInsufficientGddBeforeColdReason(available, targetGdd, deadline) {
        const gdd = finiteNumberOrNull(available?.gdd) || 0;
        const target = finiteNumberOrNull(targetGdd) || 0;
        const lethalISO = deadline?.coldFailure?.date ? fmtISO(deadline.coldFailure.date) : 'unknown';
        return `insufficient_gdd_before_cold(gdd ${gdd.toFixed(1)}<${target.toFixed(1)} deadline ${lethalISO})`;
    }
    function resolveInsufficientGddBeforeColdMaturity(planner, sowDate, warnings, deadline, available) {
        const C = planner.ctx;
        if (!(available?.gdd > 0)) {
            return { ok: false, reason: `insufficient_gdd_before_cold_no_heat(deadline ${fmtISO(deadline.coldFailure.date)})` };
        }
        const requiredScale = C.BUDGET.amount / available.gdd;
        if (!Number.isFinite(requiredScale) || requiredScale > THERMAL_GDD_SCALE_CAP) {
            return { ok: false, reason: `insufficient_gdd_before_cold_scale_cap(gdd ${available.gdd.toFixed(1)}<${C.BUDGET.amount.toFixed(1)} deadline ${fmtISO(deadline.coldFailure.date)} scale ${Number.isFinite(requiredScale) ? requiredScale.toFixed(2) : 'n/a'}>${THERMAL_GDD_SCALE_CAP.toFixed(2)})` }; // CHANGE: diagnostics retain physical heat available before cold even when scaling is capped.
        }
        const scheduleScale = requiredScale < THERMAL_GDD_SCALE_CAP ? Math.min(THERMAL_GDD_SCALE_CAP, requiredScale * 1.000001) : requiredScale;
        const scaled = accumulateScaledGDDUntil(sowDate, C.BUDGET.amount, C.dailyRates, deadline.date, scheduleScale);
        if (!scaled.reached) return { ok: false, reason: 'insufficient_gdd_before_cold' }; // CHANGE
        warnings.push(thermalWarning('insufficient_gdd_before_cold_scaled_fallback', `There is not enough heat before lethal cold; using ${scheduleScale.toFixed(2)}x scaled GDD through ${fmtISO(deadline.date)} for schedule anchors.`, { scaleFactor: scheduleScale, deadlineISO: fmtISO(deadline.date), lethalColdISO: fmtISO(deadline.coldFailure.date), summaryMessage: 'Not enough warmth to mature before lethal cold; dates are approximate.' })); // CHANGE
        return { ok: true, maturity: scaled.date, gddScaleFactor: scheduleScale, deadline };
    }
    function resolveInsufficientGddMaturity(planner, sowDate, warnings) {
        const C = planner.ctx;
        const thermalDeadline = resolveThermalGddDeadline(planner, sowDate); // CHANGE
        const deadline = thermalDeadline.source === 'scan hard end' ? { ...thermalDeadline, date: addDaysUTC(C.scanEndHard, -C.HW_DAYS) } : thermalDeadline; // CHANGE: reserve a real harvest window for emergency estimates.
        const available = accumulateGDDUntil(sowDate, C.BUDGET.amount, C.dailyRates, deadline.date);
        if (available.missingClimateDate) return { ok: false, reason: 'missing_climate(' + available.missingClimateDate + ')' }; // CHANGE
        if (!(available.gdd > 0)) {
            return { ok: false, reason: 'insufficient_gdd_no_heat' };
        }
        const requiredScale = C.BUDGET.amount / available.gdd;
        if (!Number.isFinite(requiredScale) || requiredScale > THERMAL_GDD_SCALE_CAP) {
            return { ok: false, reason: 'insufficient_gdd_scale_cap' };
        }
        const scheduleScale = Math.min(THERMAL_GDD_SCALE_CAP, requiredScale * 1.000001); // CHANGE: avoid missing a deadline through floating-point summation.
        const scaled = accumulateScaledGDDUntil(sowDate, C.BUDGET.amount, C.dailyRates, deadline.date, scheduleScale); // CHANGE
        if (!scaled.reached) return { ok: false, reason: 'insufficient_gdd' }; // CHANGE
        const deadlineLabel = ({ 'fall frost': 'fall frost', 'crop temperature deadline': 'the crop temperature limit', 'scan hard end': 'the end of the planning period' })[deadline.source] || 'the scheduling deadline'; // CHANGE: do not imply that every heat deadline is frost.
        warnings.push(thermalWarning('insufficient_gdd_scaled_fallback', `There is not enough growing-degree accumulation to reach maturity; using ${requiredScale.toFixed(2)}x scaled GDD through the ${deadline.source} for schedule anchors.`, { scaleFactor: requiredScale, deadlineISO: fmtISO(deadline.date), deadlineSource: deadline.source, summaryMessage: `Not enough warmth to mature before ${deadlineLabel}; dates are approximate.` })); // CHANGE
        return { ok: true, maturity: scaled.date, gddScaleFactor: requiredScale, deadline };
    }
    function assessSowDateForSchedule(planner, sowDate, options = {}) {
        const C = planner.ctx;
        const allowThermalWarnings = options.allowThermalWarnings === true;
        const warnings = [];
        const nonThermal = validateNonThermalSowDate(planner, sowDate);
        if (!nonThermal.ok) return nonThermal;
        const fieldStartDate = nonThermal.gateDate || sowDate;
        const entrySurvival = assessColdSurvival(planner, fieldStartDate, addDaysUTC(fieldStartDate, 1)); // CHANGE: lethal exposure at field entry is a hard failure even when heat is absent.
        if (!entrySurvival.ok) return entrySurvival; // CHANGE
        let mat = null;
        if (C.BUDGET.mode === 'gdd') {
            const thermalDeadline = resolveThermalGddDeadline(planner, sowDate);
            const coldDeadline = coldSurvivalGddDeadline(planner, fieldStartDate);
            const deadline = earlierGddDeadline(thermalDeadline, coldDeadline);
            const acc = accumulateGDDUntil(sowDate, C.BUDGET.amount, C.dailyRates, deadline.date);
            if (acc.missingClimateDate) return { ok: false, reason: 'missing_climate(' + acc.missingClimateDate + ')' }; // CHANGE
            if (acc.reached) mat = acc.date;
            else if (deadline === coldDeadline) {
                if (!allowThermalWarnings) return { ok: false, reason: formatInsufficientGddBeforeColdReason(acc, C.BUDGET.amount, coldDeadline) };
                const fallback = resolveInsufficientGddBeforeColdMaturity(planner, sowDate, warnings, coldDeadline, acc);
                if (!fallback.ok) return fallback;
                mat = fallback.maturity;
            }
            else if (!allowThermalWarnings) return { ok: false, reason: 'insufficient_gdd' };
            else {
                const fallback = resolveInsufficientGddMaturity(planner, sowDate, warnings);
                if (!fallback.ok) return fallback;
                mat = fallback.maturity;
            }
        } else {
            mat = maturityDateFromBudget(sowDate, C.BUDGET, C.dailyRates, C.scanEndHard);
        }
        const fullHarvestEnd = planner.addDays(mat, C.HW_DAYS);
        if (!C.annualCrossYearHarvestAllowed && sowDate.getUTCFullYear() !== fullHarvestEnd.getUTCFullYear()) {
            return { ok: false, reason: 'cross_year_disallowed' };
        }
        const hardEnd = C.scanEndHard;
        if (!mat || !Number.isFinite(mat.getTime()) || mat > hardEnd) return { ok: false, reason: 'beyond_hard_end' }; // CHANGE
        const effectiveHarvestEnd = (fullHarvestEnd <= hardEnd) ? fullHarvestEnd : hardEnd;
        if (effectiveHarvestEnd < mat) return { ok: false, reason: 'invalid_harvest_order' }; // CHANGE
        const MS_PER_DAY = 24 * 60 * 60 * 1000;
        const harvestSpanDays = Math.max(0, Math.round((effectiveHarvestEnd.getTime() - mat.getTime()) / MS_PER_DAY));
        const minHarvestDays = Math.min(C.HW_DAYS, 3);
        if (harvestSpanDays < minHarvestDays) return { ok: false, reason: 'beyond_hard_end' };
        const survival = assessColdSurvival(planner, fieldStartDate, effectiveHarvestEnd);
        if (!survival.ok) return survival;
        const TmeanHarvest = weightedMeanTempOverRange(mat, effectiveHarvestEnd, C.monthlyAvg, C.dailyRates, C.Tbase, C.dailyClimate, C.bedProfile);
        const { Tmin, Tmax } = C.env;
        if (TmeanHarvest < Tmin) {
            if (!allowThermalWarnings) return { ok: false, reason: `harvest_too_cold(${TmeanHarvest.toFixed(1)}<${Tmin})` };
            warnings.push(thermalWarning('harvest_too_cold', `Expected harvest temperature ${TmeanHarvest.toFixed(1)} C is below the crop minimum ${Tmin} C.`, { summaryMessage: 'Expected harvest temperatures are too cold.' })); // CHANGE
        }
        if (TmeanHarvest > Tmax) {
            if (!allowThermalWarnings) return { ok: false, reason: `harvest_too_hot(${TmeanHarvest.toFixed(1)}>${Tmax})` };
            warnings.push(thermalWarning('harvest_too_hot', `Expected harvest temperature ${TmeanHarvest.toFixed(1)} C is above the crop maximum ${Tmax} C.`, { summaryMessage: 'Expected harvest temperatures are too hot.' })); // CHANGE
        }
        const truncated = fullHarvestEnd.getTime() > effectiveHarvestEnd.getTime();
        const crossYearHarvest = sowDate.getUTCFullYear() !== effectiveHarvestEnd.getUTCFullYear();
        return { ok: true, maturity: mat, harvestStart: mat, harvestEnd: effectiveHarvestEnd, truncated, crossYearHarvest, TmeanHarvest, warnings: Object.freeze(warnings) };
    }

    /** A single authoritative assessment for scans, previews, proposals, diagnostics and Save. */ // CHANGE
    function assessScheduleDate(planner, sowDate, options = {}) { // CHANGE
        const allowThermalWarnings = options.allowThermalWarnings !== false; // CHANGE
        const key = fmtISO(sowDate) + '|' + allowThermalWarnings; // CHANGE
        if (planner.assessments.has(key)) return planner.assessments.get(key); // CHANGE
        const C = planner.ctx, warnings = [], blockers = []; // CHANGE
        const result = assessSowDateForSchedule(planner, sowDate, { allowThermalWarnings }); // CHANGE
        const diagnostics = result.ok ? evaluateScheduleQualityDiagnostics({ sowDate, feasibleResult: result, planner }) : []; // CHANGE
        let timeline = null, yieldMultiplier = null, reason = result.reason || ''; // CHANGE
        if (result.ok) { // CHANGE
            warnings.push(...(result.warnings || [])); // CHANGE
            const germ = methodHasGermination(C.methodId) && finiteNumberOrNull(C.plant.days_germ) != null ? addDaysUTC(sowDate, Math.round(C.plant.days_germ)) : null; // CHANGE
            const transplant = C.planningMode === 'direct_sow' ? null : getGateDateForCandidate(planner, sowDate); // CHANGE
            timeline = { sow: new Date(sowDate), germ, transplant, maturity: result.maturity, harvestStart: result.harvestStart, harvestEnd: result.harvestEnd }; // CHANGE
            if (germ && (germ < sowDate || germ >= result.harvestStart || (transplant && germ >= transplant))) reason = 'invalid_germination_order'; // CHANGE
            if (transplant && transplant >= result.harvestStart) reason = 'invalid_transplant_order'; // CHANGE
            const lastRequired = result.harvestEnd > result.harvestStart ? result.harvestEnd : addDaysUTC(result.harvestStart, 1); // CHANGE
            const missingDate = firstMissingClimateDate(planner, sowDate, lastRequired); // CHANGE
            if (missingDate) reason = 'missing_climate(' + fmtISO(missingDate) + ')'; // CHANGE
            yieldMultiplier = thermalYieldFactor(result.TmeanHarvest, C.env); // CHANGE
            if (yieldMultiplier < C.minYieldMultiplier) { // CHANGE
                const warning = thermalWarning('yield_multiplier_below_minimum', lowYieldFeasibilityMessage(yieldMultiplier, C.minYieldMultiplier), { summaryMessage: `Expected yield: ${displayYieldPercent(yieldMultiplier)}% of normal—below your ${displayYieldPercent(C.minYieldMultiplier)}% minimum.` }); // CHANGE: compare remaining yield directly with the user's minimum in the summary.
                if (allowThermalWarnings) warnings.push(warning); else blockers.push(warning); // CHANGE
            } // CHANGE
        } // CHANGE
        for (const diagnostic of diagnostics) { // CHANGE
            if (diagnostic.policy === 'block' && (diagnostic.severity === 'block' || diagnostic.observed == null)) blockers.push(diagnostic); // CHANGE
            else if (diagnostic.severity === 'warning') warnings.push(diagnostic); // CHANGE
        } // CHANGE
        if (reason) blockers.unshift({ type: reason, message: humanFeasibilityReason(reason) }); // CHANGE
        const status = blockers.length ? 'blocked' : warnings.length ? 'warning' : 'compatible'; // CHANGE
        const assessment = Object.freeze({ status, reason: reason || blockers[0]?.message || '', timeline, yieldMultiplier, warnings: Object.freeze(warnings), blockers: Object.freeze(blockers), diagnostics: Object.freeze(diagnostics), feasibleResult: result }); // CHANGE
        planner.assessments.set(key, assessment); return assessment; // CHANGE
    } // CHANGE

    /** Seed-start methods alone have a future germination milestone. */ // CHANGE
    function methodHasGermination(methodId) { // CHANGE
        return ['direct_sow.field', 'transplant.indoor'].includes(normId(methodId)); // CHANGE
    } // CHANGE
    function firstNonSoilStart(planner, startD) {
        const C = planner.ctx;
        let d = new Date(Math.max(startD.getTime(), C.scanStart.getTime()));
        for (; d <= C.scanEndHard; d = planner.addDays(d, 1)) {
            const gateDate = getGateDateForCandidate(planner, d);
            if (!C.useSoilTempGate || planner.soilGateOK(gateDate)) return d;
        }
        return null;
    }
    function classifyIsThermal(reason) {
        if (!reason) return false;
        return reason.indexOf('harvest_too_cold') === 0 ||
            reason.indexOf('harvest_too_hot') === 0 ||
            reason.indexOf('insufficient_gdd_before_cold') === 0 ||
            reason === 'insufficient_gdd';
    }
    function impliedHarvestEndForDate(planner, sow, HW_DAYS) {
        const C = planner.ctx;
        const mat = maturityDateFromBudget(sow, C.BUDGET, C.dailyRates, C.scanEndHard);
        return planner.addDays(mat, Math.max(0, HW_DAYS || 0));
    }
    function meteorologicalSeasonName(date, latitude = null) { // CHANGE
        const month = ((date.getUTCMonth() + (latitude < 0 ? 6 : 0)) % 12) + 1; // CHANGE
        if (month >= 3 && month <= 5) return 'Spring';
        if (month >= 6 && month <= 8) return 'Summer';
        if (month >= 9 && month <= 11) return 'Fall';
        return 'Winter';
    }
    function formatShortMonthDay(date) {
        return date.toLocaleString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
    }
    function labelSowingSeasons(windows, latitude = null) { // CHANGE
        const seasonCounts = Object.create(null);
        return windows.map((win, index) => {
            const mid = addDaysUTC(win.startDate, Math.floor((daysBetweenInclusive(win.startDate, win.endDate) - 1) / 2));
            const season = meteorologicalSeasonName(mid, latitude); // CHANGE
            seasonCounts[season] = (seasonCounts[season] || 0) + 1;
            const suffix = seasonCounts[season] > 1 ? ` ${seasonCounts[season]}` : '';
            const label = `${season}${suffix} (${formatShortMonthDay(win.startDate)}-${formatShortMonthDay(win.endDate)})`;
            return Object.freeze({
                id: `window-${index + 1}`,
                label,
                startISO: fmtISO(win.startDate),
                endISO: fmtISO(win.endDate),
                startDate: new Date(win.startDate),
                endDate: new Date(win.endDate),
                diagnostics: Object.freeze((win.diagnostics || []).slice()),
                segments: Object.freeze((win.segments || []).map(segment => Object.freeze({ ...segment }))), // CHANGE
                riskSummary: summarizeWindowDiagnostics(win.diagnostics || []),
                source: Object.freeze({
                    firstFeasibleISO: fmtISO(win.firstFeasibleDate || win.startDate),
                    lastFeasibleISO: fmtISO(win.lastFeasibleDate || win.endDate),
                    mergedGapDays: Number(win.mergedGapDays || 0)
                })
            });
        });
    }
    function smoothFeasibleSowingRanges(ranges, { maxGapDays = MULTI_WINDOW_MAX_MERGE_GAP_DAYS, minLengthDays = MULTI_WINDOW_MIN_LENGTH_DAYS } = {}) {
        const sorted = (ranges || [])
            .filter(range => range && range.startDate instanceof Date && range.endDate instanceof Date)
            .sort((a, b) => a.startDate - b.startDate);
        const merged = [];
        for (const range of sorted) {
            if (!merged.length) {
                merged.push({ ...range, firstFeasibleDate: range.startDate, lastFeasibleDate: range.endDate, mergedGapDays: 0, diagnostics: (range.diagnostics || []).slice() });
                continue;
            }
            const prev = merged[merged.length - 1];
            const gapDays = Math.max(0, Math.round((range.startDate.getTime() - prev.endDate.getTime()) / 86400000) - 1);
            if (gapDays <= maxGapDays) {
                prev.endDate = new Date(range.endDate);
                prev.lastFeasibleDate = new Date(range.endDate);
                prev.mergedGapDays += gapDays;
                prev.diagnostics = (prev.diagnostics || []).concat(range.diagnostics || []);
            } else {
                merged.push({ ...range, firstFeasibleDate: range.startDate, lastFeasibleDate: range.endDate, mergedGapDays: 0, diagnostics: (range.diagnostics || []).slice() });
            }
        }
        return merged.filter(range => daysBetweenInclusive(range.startDate, range.endDate) >= minLengthDays);
    }
    function assignDiagnosticsToSmoothedRanges(ranges, scanRows) {
        return (ranges || []).map(range => {
            const diagnostics = [];
            for (const row of scanRows || []) {
                if (!row?.date || row.date < range.startDate || row.date > range.endDate) continue;
                diagnostics.push(...(row.diagnostics || []));
            }
            return { ...range, diagnostics };
        });
    }
    function computeAnnualSowingSeasons(params) {
        const resolvedHarvestWindowDays = resolveHarvestWindowDays(params.inputs?.harvestWindowDays ?? params.HW_DAYS); // CHANGE
        const { planner, resolvedBehavior } = buildAutoWindowPlanner({
            ...params,
            HW_DAYS: resolvedHarvestWindowDays
        });
        const C = planner.ctx;
        const seasonScanEnd = C.sowScanEnd || asUTCDate(C.scanStart.getUTCFullYear(), 12, 31);
        const sowScanEnd = seasonScanEnd < C.scanEndHard ? seasonScanEnd : C.scanEndHard;
        const ranges = [];
        const scanRows = [];
        let current = null;
        let firstHarvestEnd = null;
        let lastHarvestEnd = null;
        for (let d = new Date(C.scanStart); dateLTE(d, sowScanEnd); d = planner.addDays(d, 1)) {
            const assessment = assessScheduleDate(planner, d); // CHANGE
            const r = assessment.feasibleResult, diagnostics = assessment.diagnostics; // CHANGE
            scanRows.push({ date: new Date(d), diagnostics });
            if (assessment.status !== 'blocked') { // CHANGE
                if (!current) current = { startDate: new Date(d), endDate: new Date(d), diagnostics: [], segments: [] }; // CHANGE
                current.endDate = new Date(d);
                const messages = assessment.warnings.map(w => w.message).filter(Boolean); // CHANGE
                const previous = current.segments[current.segments.length - 1]; // CHANGE
                const signature = JSON.stringify([assessment.status, assessment.warnings.map(w => w.type || w.factor)]); // CHANGE: numeric warning details do not fragment an otherwise continuous color band.
                if (previous && previous.signature === signature) previous.endISO = fmtISO(d); // CHANGE
                else current.segments.push({ startISO: fmtISO(d), endISO: fmtISO(d), status: assessment.status, warnings: assessment.warnings, signature }); // CHANGE
                current.diagnostics.push(...diagnostics); // CHANGE
                if (!firstHarvestEnd) firstHarvestEnd = r.harvestEnd;
                if (!lastHarvestEnd || r.harvestEnd > lastHarvestEnd) lastHarvestEnd = r.harvestEnd;
            } else if (current) {
                ranges.push(current);
                current = null;
            }
        }
        if (current) ranges.push(current);
        const seasons = labelSowingSeasons(ranges, C.cityLatitudeDeg); // CHANGE: exact ranges retain short opportunities and never bridge blockers.
        return Object.freeze({
            feasible: seasons.length > 0,
            harvestEndSemantics: HARVEST_END_SEMANTICS,
            seasons, // CHANGED: public annual-core result now uses sowing-season terminology.
            seasonStartYear: C.scanStart.getUTCFullYear(),
            scanStartISO: fmtISO(C.scanStart),
            scanEndISO: fmtISO(sowScanEnd),
            lifecycleScanEndISO: fmtISO(C.scanEndHard),
            resolvedMethod: resolvedBehavior,
            earliestFeasibleSowDate: seasons.length ? new Date(seasons[0].startDate) : null,
            lastFeasibleSowDate: seasons.length ? new Date(seasons[seasons.length - 1].endDate) : null,
            climateEndDate: lastHarvestEnd || firstHarvestEnd || null
        });
    }
    function computeScheduleQualityDiagnosticRangesForPlanner(planner) {
        const C = planner.ctx;
        const seasonScanEnd = asUTCDate(C.scanStart.getUTCFullYear(), 12, 31);
        const sowScanEnd = seasonScanEnd < C.scanEndHard ? seasonScanEnd : C.scanEndHard;
        const rows = [];
        for (let d = new Date(C.scanStart); dateLTE(d, sowScanEnd); d = planner.addDays(d, 1)) {
            const assessment = assessScheduleDate(planner, d); // CHANGE: diagnostic ranges include warnings on the same fallback timelines as exact-date guards.
            rows.push({
                sowISO: fmtISO(d),
                diagnostics: assessment.diagnostics // CHANGE
            });
        }
        return Object.freeze(compressScheduleQualityDiagnosticRanges(rows));
    }
    function computeScheduleQualityDiagnosticRangesForInputs(inputs) {
        return computeScheduleQualityDiagnosticRangesForPlanner(new Planner(inputs));
    }
    function computeScheduleQualityDiagnosticRanges(params) {
        const resolvedHarvestWindowDays = resolveHarvestWindowDays(params.HW_DAYS);
        const { planner } = buildAutoWindowPlanner({
            ...params,
            HW_DAYS: resolvedHarvestWindowDays
        });
        return computeScheduleQualityDiagnosticRangesForPlanner(planner);
    }
    function computeStageDatesForPlanting({ sowDate, budget, stageDays, dailyRatesMap, seasonEnd, planningMode, methodId = planningMode === 'direct_sow' ? 'direct_sow.field' : planningMode === 'transplant_indoor' ? 'transplant.indoor' : '' }) { // CHANGE
        const maturity = maturityDateFromBudget(sowDate, budget, dailyRatesMap, seasonEnd);
        const harvestDays = resolveHarvestWindowDays(stageDays.harvest_window_days);
        const harvestStart = maturity;
        const harvestEnd = addDaysUTC(maturity, harvestDays);
        const rawGerminationDays = stageDays.germinationDays ?? stageDays.days_germ;
        const germinationDays = finiteNumberOrNull(rawGerminationDays);
        const germ = methodHasGermination(methodId) && germinationDays != null && germinationDays >= 0 // CHANGE
            ? addDaysUTC(sowDate, Math.round(germinationDays))
            : null;
        let transplant = null;
        if (planningMode === 'transplant_outdoor') {
            transplant = new Date(sowDate);
        } else if (planningMode === 'transplant_indoor') {
            const daysToTransplant = Number(stageDays.transplantDays);
            transplant = Number.isFinite(daysToTransplant) && daysToTransplant > 0
                ? addDaysUTC(sowDate, Math.round(daysToTransplant))
                : new Date(sowDate);
        }
        return { sow: sowDate, germ, transplant, maturity, harvestStart, harvestEnd };
    }
    function computeStageTimelineForSchedule({ schedule, budget, stageDays, dailyRatesMap, seasonEnd, planningMode }) {
        if (!budget || !Number.isFinite(budget.amount) || budget.amount <= 0) {
            throw new Error('Invalid maturity budget');
        }
        return (schedule || []).map(sow =>
            computeStageDatesForPlanting({ sowDate: sow, budget, stageDays, dailyRatesMap, seasonEnd, planningMode })
        );
    }
    function buildAutoWindowPlanner(params) {
        if (params.inputs) { // CHANGE: production callers share the complete resolved input snapshot.
            const planner = new Planner(params.inputs); // CHANGE
            return { planner, ctx: planner.ctx, resolvedBehavior: resolveMethodBehavior(params.inputs) }; // CHANGE
        } // CHANGE
        const {
            methodId, methodCategoryId, budget, HW_DAYS,
            dailyRatesMap, monthlyAvgTemp, Tbase, cropTemp,
            dailyClimate = null,
            scanStart, scanEndHard,
            soilGateThresholdC, soilGateConsecutiveDays,
            startCoolingThresholdC,
            useSpringFrostGate,
            lastSpringFrostDOY,
            daysTransplant,
            overwinterAllowed,
            plantMetadata = null,
            cityLatitudeDeg = null,
            bedProfile = null,
            bedProfileSource = 'generic garden bed'
        } = params;

        const resolvedBehavior = resolveMethodBehavior({ methodCategoryId, methodId });
        validateAutoWindowMethodInputs({ resolvedBehavior, daysTransplant });
        const effectiveScanEndHard = asUTCDate(Math.max(scanEndHard.getUTCFullYear(), scanStart.getUTCFullYear() + 1), 12, 31);
        const fakePlant = {
            start_cooling_threshold_c: startCoolingThresholdC,
            soil_temp_min_plant_c: soilGateThresholdC,
            isPerennial: () => false,
            isBiennial: () => Number(plantMetadata?.biennial) === 1, // CHANGE: preserve lifecycle scan limits for adapter callers.
            overwinter_ok: overwinterAllowed ? 1 : 0,
            days_transplant: daysTransplant,
            days_germ: plantMetadata?.days_germ,
            ...(plantMetadata || {}),
            cropTempEnvelope: () => cropTemp,
            firstHarvestBudget: () => budget
        };
        const fakeCity = {
            dailyRates: (_tbase, _year) => dailyRatesMap,
            monthlyMeans: () => monthlyAvgTemp,
            latitude: cityLatitudeDeg, // CHANGED: align test planner city shape with Cities.latitude.
            last_spring_frost_p50_doy: lastSpringFrostDOY,
            last_spring_frost_doy: lastSpringFrostDOY
        };
        const policy = new PolicyFlags({
            ...(params.climatePolicy || {}), ...(params.policy || {}), // CHANGE: preserve cross-year and calibration policy.
            useSoilTempGate: Number.isFinite(soilGateThresholdC) && resolvedBehavior.usesSoilTempGate,
            soilGateThresholdC,
            soilGateConsecutiveDays,
            overwinterAllowed,
            useSpringFrostGate: !!useSpringFrostGate,
            springFrostRisk: params.policy?.springFrostRisk || params.climatePolicy?.springFrostRisk || 'p50' // CHANGE
        });
        const inputs = new ScheduleInputs({
            plant: fakePlant,
            city: params.city || fakeCity, // CHANGE: real city metadata includes calibration and fall frost inference.
            planningMode: resolvedBehavior.planningMode,
            methodCategoryId: resolvedBehavior.methodCategoryId,
            methodId: resolvedBehavior.methodId,
            startISO: scanStart.toISOString().slice(0, 10),
            seasonEndISO: effectiveScanEndHard.toISOString().slice(0, 10),
            policy,
            seasonStartYear: scanStart.getUTCFullYear(),
            harvestWindowDays: HW_DAYS,
            bedProfile,
            bedProfileSource,
            minYieldMultiplier: params.minYieldMultiplier ?? 0, // CHANGE
            dailyRatesMap: params.city ? null : dailyRatesMap, // CHANGE: legacy explicit rates remain authoritative; real cities use the canonical daily model.
            dailyClimate: dailyClimate || buildDailyTemperatureSeries({
                startDate: scanStart,
                endDate: effectiveScanEndHard,
                monthlyNormals: monthlyAvgTemp,
                source: 'legacy monthly mean inputs'
            })
        });
        const planner = new Planner(inputs);
        return { planner, ctx: planner.ctx, resolvedBehavior };
    }
    /** Legacy envelope API delegates to the exact, segmented annual scan. */ // CHANGE
    function computeAutoStartEndWindowForward(params) { // CHANGE
        const scan = computeAnnualSowingSeasons(params); // CHANGE
        const { planner } = buildAutoWindowPlanner(params); // CHANGE
        const first = scan.earliestFeasibleSowDate ? assessScheduleDate(planner, scan.earliestFeasibleSowDate) : null; // CHANGE
        return { // CHANGE
            ...scan, // CHANGE
            earliestHarvestStartDate: first?.timeline?.harvestStart || null, // CHANGE
            earliestHarvestEndDate: first?.timeline?.harvestEnd || null // CHANGE
        }; // CHANGE
    } // CHANGE

    /** Find valid nursery leads without changing the requested garden-entry date or reference crop. */ // CHANGE
    function resolveTransplantLeadDays(inputs, primaryDateISO, requestedDays) { // CHANGE
        const primary = parseISODateUTCValue(primaryDateISO); // CHANGE
        const behavior = resolveMethodBehavior(inputs); // CHANGE
        const requested = Math.round(finiteNumberOrNull(requestedDays) ?? 0); // CHANGE
        if (!primary || behavior.leadDaysMode !== 'days_transplant') return { valid: false, adjusted: false, reason: 'A transplant date and lead-day method are required.' }; // CHANGE
        let initial; // CHANGE
        try { initial = new Planner(inputs); } catch (error) { return { valid: false, adjusted: false, reason: error.message }; } // CHANGE
        const C = initial.ctx; // CHANGE
        const minimum = Math.max(1, methodHasGermination(inputs.methodId) ? Math.round(finiteNumberOrNull(inputs.plant.days_germ) ?? 0) + 1 : 1, // CHANGE
            Math.round((primary - C.sowScanEnd) / 86400000)); // CHANGE
        const maximum = Math.floor((primary - C.scanStart) / 86400000); // CHANGE
        const validDays = []; // CHANGE
        findColdSurvivalFailure(initial, C.scanStart, addDaysUTC(C.scanEndHard, 1)); // CHANGE: nursery candidates share the same immutable survival index.
        firstCropTemperatureDeadlineAfter(initial, C.scanStart); // CHANGE
        firstMissingClimateDate(initial, C.scanStart, addDaysUTC(C.scanEndHard, 1)); // CHANGE
        let reason = 'No transplant lead produces a valid schedule for this date and stage.'; // CHANGE
        for (let lead = minimum; lead <= maximum; lead++) { // CHANGE
            const sowISO = fmtISO(addDaysUTC(primary, -lead)); // CHANGE
            const plant = Object.assign(Object.create(Object.getPrototypeOf(inputs.plant)), inputs.plant, { days_transplant: lead }); // CHANGE
            const candidate = new ScheduleInputs({ ...inputs, plant, startISO: sowISO, dailyClimate: C.dailyClimate, dailyRatesMap: C.dailyRates }); // CHANGE
            const candidatePlanner = new Planner(candidate); // CHANGE
            candidatePlanner.coldFailures = initial.coldFailures; candidatePlanner.temperatureDeadlines = initial.temperatureDeadlines; candidatePlanner.missingClimateDates = initial.missingClimateDates; // CHANGE: only the nursery lead changes between candidates.
            const assessment = assessScheduleDate(candidatePlanner, parseISODateUTCValue(sowISO)); // CHANGE
            if (assessment.status !== 'blocked') validDays.push(lead); // CHANGE
            else if (lead === requested) reason = assessment.reason; // CHANGE
        } // CHANGE
        if (!validDays.length) return { valid: false, adjusted: false, validDays, reason }; // CHANGE
        const effectiveDays = validDays.slice().sort((left, right) => Math.abs(left - requested) - Math.abs(right - requested) || left - right)[0]; // CHANGE
        return { valid: true, adjusted: effectiveDays !== requested, requestedDays: requested, effectiveDays, // CHANGE
            min: validDays[0], max: validDays[validDays.length - 1], validDays, primaryDateISO, // CHANGE
            sowISO: fmtISO(addDaysUTC(primary, -effectiveDays)) }; // CHANGE
    } // CHANGE

    /** Compile the same assessment consumed by windows and guards; never derive an alternate timeline. */ // CHANGE
    function computeAnnualScheduleResult(inputs, options = {}) { // CHANGE
        const startDate = parseISODateUTCValue(inputs.startISO); // CHANGE
        if (!startDate) throw new Error('Select a planting date.'); // CHANGE
        const planner = new Planner(inputs); // CHANGE
        const assessment = assessScheduleDate(planner, startDate, { allowThermalWarnings: options.allowThermalWarnings === true }); // CHANGE
        if (assessment.status === 'blocked') throw new Error('Selected sow date is not feasible: ' + assessment.blockers.map(item => item.message).join(' ')); // CHANGE
        const timeline = assessment.timeline; // CHANGE
        const row = { plant: inputs.plant.plant_name, method: inputs.methodId, sow: fmtISO(startDate), germ: fmtISO(timeline.germ), // CHANGE
            trans: fmtISO(timeline.transplant), harvStart: fmtISO(timeline.harvestStart), harvEnd: fmtISO(timeline.harvestEnd), // CHANGE
            mult: assessment.yieldMultiplier.toFixed(2), plantsReq: '' }; // CHANGE
        const notices = assessment.feasibleResult.crossYearHarvest ? [{ type: 'cross_year_harvest_allowed', severity: 'info', message: 'Climate-based checks allow this harvest to continue into the next calendar year.' }] : []; // CHANGE
        return { kind: 'annual', harvestEndSemantics: HARVEST_END_SEMANTICS, plant: inputs.plant, method: inputs.methodId, // CHANGE
            schedule: [startDate], timelines: [timeline], rows: [row], firstScheduledHarvestISO: row.harvStart, // CHANGE
            lastScheduledHarvestEndISO: row.harvEnd, warnings: assessment.warnings, notices, assessment }; // CHANGE
    } // CHANGE

    win.USL.scheduler.annualCore = Object.freeze({
        Planner, assessScheduleDate, resolveTransplantLeadDays, methodHasGermination, // CHANGE
        accumulateGDDUntil,
        accumulateGDDBackward,
        maturityDateFromBudget,
        thermalYieldFactor,
        weightedMeanTempOverRange,
        dayLengthHours,
        evaluateScheduleQualityDiagnostics,
        evaluateSowDateDiagnostics,
        diagnosticsHaveBlockingPolicy,
        computeScheduleQualityDiagnosticRanges,
        computeScheduleQualityDiagnosticRangesForInputs,
        computeScheduleQualityDiagnosticRangesForPlanner,
        compressScheduleQualityDiagnosticRanges,
        diagnosticLabel,
        firstCoolingCrossingDate,
        getGateDateForCandidate,
        firstNonSoilStart,
        computeStageDatesForPlanting,
        computeStageTimelineForSchedule,
        classifyIsThermal,
        impliedHarvestEndForDate,
        computeAnnualSowingSeasons,
        buildAutoWindowPlanner,
        computeAutoStartEndWindowForward,
        assessSowDateForSchedule,
        computeAnnualScheduleResult
    });
})(typeof window !== 'undefined' ? window : globalThis);
