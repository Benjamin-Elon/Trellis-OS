/** Pure household-side estimates. Never serialize a household or a ranking into an enrollment. */
(function (root) {
    'use strict';
    const EPS = 1e-8;
    const sum = values => values.reduce((total, value) => total + value, 0);
    const ratio = (part, whole) => whole > EPS ? Math.min(1, part / whole) : null;
    const round = value => Math.round(value * 1e8) / 1e8;
    const modes = ['balanced', 'coverage', 'value', 'cost'];
    let supply;
    function allocate(delivered, demand, life) {
        supply ||= root.TrellisPlannerCore.create().PlanMath.buildUsableSupplySeries;
        return supply(delivered, demand, life, []);
    }
    function termsAt(enrollment, pickup) {
        return (enrollment.changes || []).reduce((current, change) =>
            change.from <= pickup.plannedDate && change.quote.pickupIds.includes(pickup.id) ? change : current, enrollment);
    }
    function basketItems(pickup, size, count) {
        return pickup.items.map(item => ({
            ...item, quantity: root.TrellisAllocationCore.memberQuantity(item.qty, size.multiplier, count, item.unit)
        }));
    }
    function indexOfWeek(weeks, date) {
        return weeks.findIndex(week => week.from <= date && date <= week.to);
    }
    function cleanCrop(row, length) {
        const zeros = () => Array(length).fill(0);
        return { cropRef: row.cropRef, name: row.name, kgPerPlant: row.kgPerPlant, shelfLifeDays: row.shelfLifeDays,
            short: zeros(), amounts: zeros(), existing: zeros(), prices: zeros() };
    }
    function kilograms(item, crop) {
        if (item.unit === 'kg') return item.quantity;
        if (item.unit === 'plant' && crop?.kgPerPlant > 0) return item.quantity * crop.kgPerPlant;
        return null;
    }

    /** Aggregate personal-use lines by portable crop. Spend each incoming basket only once. */
    function baseline(profile, subscriptions = [], today = '') {
        const { weeks, year } = profile;
        const grouped = new Map();
        let plants = false, target = 0, harvest = 0, existing = 0, elapsed = 0;
        for (const row of profile.crops) {
            const key = row.cropRef || Symbol();
            if (!grouped.has(key)) grouped.set(key, cleanCrop(row, weeks.length));
            const crop = grouped.get(key);
            crop.shelfLifeDays = Math.min(crop.shelfLifeDays, row.shelfLifeDays);
            if (crop.kgPerPlant !== row.kgPerPlant) crop.kgPerPlant = null;
            target += sum(row.target);
            harvest += sum(row.harvest);
            row.short.forEach((qty, i) => {
                crop.short[i] += qty;
                if (qty && row.prices[i] == null) crop.amounts[i] = null;
                else if (crop.amounts[i] != null) crop.amounts[i] += qty * row.prices[i];
            });
        }
        const seen = new Set();
        let unknownSubscriptions = false;
        for (const { season, basket, owner } of subscriptions) {
            if (owner || !season || seen.has(season.id)) continue;
            seen.add(season.id);
            const member = season.enrollments.find(row => row.status === 'accepted');
            if (!member) continue;
            for (const pickup of season.pickups) {
                const i = indexOfWeek(weeks, pickup.date);
                if (pickup.cancelled || i < 0 || Number(pickup.date.slice(0,4)) !== year || !member.quote.pickupIds.includes(pickup.id)) continue;
                const status = member.collections?.[pickup.id]?.status;
                if (status === 'missed') continue;
                if (pickup.date < today && status !== 'confirmed') { unknownSubscriptions = true; continue; }
                const line = basket?.offerRevision === season.offerRevision && basket?.seasonId === season.id &&
                    basket.pickups.find(p => p.id === pickup.id && p.date === pickup.date);
                const terms = termsAt(member, pickup), size = season.sizes.find(s => s.id === terms.sizeId);
                if (!line || !size) { unknownSubscriptions = true; continue; }
                for (const item of basketItems(line, size, terms.count)) {
                    const crop = grouped.get(item.cropRef);
                    if (!crop) continue;
                    const kg = kilograms(item, crop);
                    if (kg == null) { unknownSubscriptions = true; continue; }
                    if (item.unit === 'plant') plants = true;
                    crop.existing[i] += kg;
                }
            }
        }
        const crops = [...grouped.values()], needs = [];
        let shortage = 0;
        for (const crop of crops) {
            const used = allocate(crop.existing, crop.short, crop.shelfLifeDays);
            crop.prices = crop.short.map((qty,i) => qty && crop.amounts[i] != null ? crop.amounts[i] / qty : null);
            existing += sum(used.usableSupply);
            crop.short = used.short.map((qty, i) => {
                if (weeks[i].to < today) { elapsed += qty; return 0; }
                if (qty > EPS && crop.cropRef) needs.push({ ...weeks[i], cropRef: crop.cropRef, quantity: qty });
                shortage += qty;
                return qty;
            });
            delete crop.amounts;
        }
        return { year, weeks, crops, needs, target, harvest, existing, shortage, elapsed, incomplete: !!profile.incomplete || unknownSubscriptions, unknownSubscriptions, plants,
            coverage: ratio(harvest + existing, target) };
    }

    // Quote eligibility follows the original calendar. Delivery and shelf life follow the moved date.
    function quote(offer, sizeId, count, pickupId, method) {
        const size = offer.sizes.find(row => row.id === sizeId);
        const start = offer.pickupDates.findIndex(row => row.id === pickupId);
        if (!size || start < 0 || !Number.isFinite(size.price) || size.price < 0 || !offer.currency ||
            !Number.isSafeInteger(count) || count < 1 || count * size.multiplier > offer.capacity + EPS) return null;
        const pickups = offer.pickupDates.slice(start);
        if (offer.fulfillment) {
            const F = root.TrellisFulfillmentCore;
            const methods = F.options(offer.fulfillment,offer.preferences,round(size.price*count),offer.currency,{dates:pickups});
            const selected = method ? methods.find(r=>r.method===method) : methods[0];
            if (!selected?.currency) return null;
            const {level,reason,...fulfillment}=selected;
            return { sizeId,count,pickupId,first:pickups[0].date,pickupIds:pickups.map(p=>p.id),total:fulfillment.total,
                currency:offer.currency,fulfillment,level,reason };
        }
        const total = round(size.price * count * pickups.length);
        if (!Number.isFinite(total)) return null;
        return { sizeId, count, pickupId, first: pickups[0].date, pickupIds: pickups.map(row => row.id), total, currency: offer.currency };
    }

    function prepare(base, offer) {
        const basket = offer.basket;
        if (!basket || basket.seasonId !== offer.id || basket.offerRevision !== offer.offerRevision) return null;
        const items = new Map(basket.pickups.map(p => [p.id, p]));
        const byRef = new Map(base.crops.filter(c => c.cropRef).map(c => [c.cropRef, c]));
        const lines = [];
        for (const [index, pickup] of offer.pickupDates.entries()) {
            const row = items.get(pickup.id);
            if (!row || row.date !== pickup.date) return null;
            const week = Number(row.date.slice(0, 4)) === base.year ? indexOfWeek(base.weeks, row.date) : -1;
            for (const item of row.items) {
                const crop = byRef.get(item.cropRef);
                const factor = kilograms({ ...item, quantity: 1 }, crop);
                lines.push({ index, week, item, factor, crop });
            }
        }
        return lines;
    }
    function simulate(base, offer, terms, lines, detail) {
        const size = offer.sizes.find(s => s.id === terms.sizeId);
        const first = offer.pickupDates.length - terms.pickupIds.length;
        const deliveries = new Map(), expected = new Map();
        let delivered = 0, useful = 0, grocery = 0, incomplete = false, plants = false, unpriced = false;
        const items = [], breakdown = [], calendar = detail ? base.weeks.map(week => ({ ...week, demand: 0, delivered: 0, used: 0, remaining: 0 })) : [];
        for (const { index, week, item, factor } of lines) {
            if (index < first) continue;
            const quantity = root.TrellisAllocationCore.memberQuantity(item.qty, size.multiplier, terms.count, item.unit);
            const kg = factor == null ? null : quantity * factor;
            if (detail) {
                items.push({ date: offer.pickupDates[index].date, name: item.name, quantity, unit: item.unit, kg });
                const row = expected.get(item.cropRef) || { name: item.name, delivered: 0 };
                row.delivered = kg == null || row.delivered == null ? null : row.delivered + kg;
                expected.set(item.cropRef, row);
            }
            if (kg == null) { incomplete = true; continue; }
            if (item.unit === 'plant') plants = true;
            delivered += kg;
            if (week < 0) continue;
            if (!deliveries.has(item.cropRef)) deliveries.set(item.cropRef, Array(base.weeks.length).fill(0));
            deliveries.get(item.cropRef)[week] += kg;
            if (detail) calendar[week].delivered += kg;
        }
        for (const crop of base.crops) {
            const incoming = deliveries.get(crop.cropRef);
            if (!incoming && !detail) continue;
            const used = incoming ? allocate(incoming, crop.short, crop.shelfLifeDays).usableSupply : Array(base.weeks.length).fill(0);
            const total = sum(used);
            useful += total;
            for (let i = 0; i < used.length; i++) {
                if (used[i] > EPS && crop.prices[i] == null) unpriced = true;
                else grocery += used[i] * crop.prices[i];
                if (detail) {
                    calendar[i].demand += crop.short[i];
                    calendar[i].used += used[i];
                    calendar[i].remaining += crop.short[i] - used[i];
                }
            }
            if (detail) {
                const line = expected.get(crop.cropRef);
                breakdown.push({ name: crop.name, need: sum(crop.short), delivered: line ? line.delivered : 0,
                    used: line?.delivered === null ? null : total, remaining: Math.max(0, sum(crop.short) - total), weekly: crop.short.map((q,i) => q - used[i]) });
                expected.delete(crop.cropRef);
            }
        }
        // Crops without a household target are still part of the basket and all count as excess.
        for (const row of expected.values()) {
            breakdown.push({ ...row, need: 0, used: 0, remaining: 0, weekly: Array(base.weeks.length).fill(0) });
        }
        const excess = Math.max(0, delivered - useful), cost = terms.total * (offer.rate?.amount ?? 1);
        return { ...terms, useful, delivered, excess, cost, priceCurrency: offer.rate?.quote || offer.currency, incomplete, plants,
            coverage: ratio(base.harvest + base.existing + useful, base.target), filled: ratio(useful, base.shortage),
            score: ratio(useful, base.shortage + excess), effective: !incomplete && useful > EPS ? cost / useful : null,
            grocery: unpriced || incomplete ? null : grocery, savings: unpriced || incomplete || !offer.rate ? null : grocery - cost,
            ...(detail ? { items, breakdown, calendar } : {}) };
    }
    function evaluate(base, offer, sizeId, count, pickupId, method) {
        const terms = quote(offer, sizeId, count, pickupId, method), lines = prepare(base, offer);
        return terms && lines ? simulate(base, offer, terms, lines, true) : null;
    }

    function best(rows, mode) {
        if (!rows.length) return null;
        const top = rows.reduce((score, row) => Math.max(score, row.peakScore ?? row.score), 0);
        const compare = (a,b) => {
            if (mode === 'coverage' && a.useful !== b.useful) return b.useful - a.useful;
            if (mode === 'value' && a.effective !== b.effective) return a.effective - b.effective;
            return a.cost - b.cost || a.excess - b.excess || b.useful - a.useful || (a.name || '').localeCompare(b.name || '', 'en') || (a.id || '').localeCompare(b.id || '', 'en');
        };
        return rows.filter(row => mode !== 'balanced' || row.score + 0.05 + EPS >= top).reduce((a,b) => compare(a,b) <= 0 ? a : b);
    }

    function recommend(base, offer, mode = 'balanced', budget = null) {
        if (!base || base.shortage <= EPS || offer.unavailable || offer.year !== base.year) return null;
        const lines = prepare(base, offer);
        if (!lines || !lines.length || (budget != null && !offer.rate)) return null;
        const options = [], searches = [];
        let peakScore = 0;
        function consider(value) {
            if (!value || value.level > 0 || value.incomplete || value.useful <= EPS || (budget != null && value.cost > budget + EPS)) return;
            peakScore = Math.max(peakScore, value.score);
            options.push(value);
        }
        for (const size of offer.sizes) {
            for (const [i, pickup] of offer.pickupDates.entries()) {
                // Beyond saturation no count can add useful kg. Skip impossible starts.
                let limit = 0;
                for (const line of lines) {
                    if (line.index < i || !line.crop || line.week < 0 || !line.factor) continue;
                    const remaining = sum(line.crop.short.slice(line.week));
                    limit = Math.max(limit, Math.ceil(remaining / (line.item.qty * line.factor * size.multiplier)));
                }
                if (!limit || lines.some(line => line.index >= i && line.factor == null)) continue;
                // For a fixed schedule pickup is always free. If it cannot work, delivery
                // becomes possible at the minimum order. Bound the existing coverage search
                // to affordable whole counts, charging once per date regardless of shares.
                const capacity = Math.min(Number.MAX_SAFE_INTEGER,Math.floor((offer.capacity+EPS)/size.multiplier));
                let minimum = 1, fee = 0;
                if (offer.fulfillment) {
                    let first = quote(offer,size.id,1,pickup.id);
                    if (!first || first.level>0) {
                        if (!offer.fulfillment.delivery || !size.price) continue;
                        minimum = Math.max(1,Math.ceil((offer.fulfillment.minimum-EPS)/size.price));
                        first = quote(offer,size.id,minimum,pickup.id);
                    }
                    if (!first || first.level>0) continue;
                    fee = first.fulfillment.fee;
                }
                limit = Math.min(capacity,Math.max(limit,minimum));
                if (budget != null && size.price > 0) limit = Math.min(limit, Math.floor(((budget + EPS) / offer.rate.amount - fee) / (size.price * (offer.pickupDates.length - i))));
                if (limit<minimum) continue;
                const at = count => {
                    const terms = quote(offer, size.id, count, pickup.id);
                    return terms && simulate(base, offer, terms, lines, false);
                };
                const first = at(minimum);
                if (!first) continue;
                consider(first);
                // Doubling an order cannot more than double its useful kg, even with whole-plant
                // rounding. For a positive unit price a single share wins cost and value ties.
                if (limit === minimum || (size.price > 0 && (mode === 'cost' || mode === 'value' && !fee) && first.useful > EPS)) continue;
                const last = at(limit);
                if (!last || last.useful <= EPS) continue;
                const lowerBound = (high, satisfies) => {
                    let low = minimum;
                    while (low < high) {
                        const mid = low + Math.floor((high - low) / 2);
                        if (satisfies(at(mid))) high = mid;
                        else low = mid + 1;
                    }
                    return low;
                };
                if (mode === 'coverage') {
                    consider(at(lowerBound(limit, row => row.useful >= last.useful - EPS)));
                    continue;
                }
                // For proportional baskets, useful weight is concave in count (each limited
                // by supply or demand). The balanced ratio has a single peak. Find that peak,
                // then the least expensive count in the season-wide five-point band.
                if (limit > 16 && !(mode==='value' && fee) && !lines.some(line => line.index >= i && line.item.unit === 'plant')) {
                    const peak = lowerBound(limit, row => row.score >= at(row.count + 1).score);
                    const winner = at(peak);
                    consider(winner);
                    searches.push(() => {
                        if (mode === 'balanced' && winner.score + 0.05 + EPS < peakScore) return;
                        const least = at(lowerBound(peak, row => row.useful > EPS && (mode !== 'balanced' || row.score + 0.05 + EPS >= peakScore)));
                        consider(least);
                        if (!size.price && least.count < peak) {
                            // Free shares tie on cost. Prefer more coverage until excess increases.
                            const end = lowerBound(peak, row => row.excess > least.excess + EPS);
                            const tied = at(end);
                            consider(tied.excess > least.excess + EPS ? at(end - 1) : tied);
                        }
                    });
                    continue;
                }
                // Whole-plant rounding can create multiple peaks. Skip only intervals that
                // cannot improve on an existing result. Useful weight and excess never fall.
                function search(left, right) {
                    if (right.useful <= left.useful) return;
                    if (mode === 'balanced' && right.useful / (base.shortage + left.excess) + 0.05 + EPS < peakScore) return;
                    if (right.count - left.count === 1) { consider(right); return; }
                    const mid = at(left.count + Math.floor((right.count - left.count) / 2));
                    search(left, mid);
                    search(mid, right);
                }
                search(first, last);
            }
        }
        for (const search of searches) search();
        const winner = best(options, mode);
        return winner && { ...winner, peakScore };
    }
    function rank(base, offers, mode = 'balanced', budget = null) {
        const groups = new Map(), other = [];
        for (const offer of offers) {
            const value = offer.preferences && !offer.fulfillment ? null : recommend(base, offer, mode, budget);
            if (!value) { other.push(offer); continue; }
            const row = { ...value, id: offer.id, name: offer.name };
            if (!groups.has(row.priceCurrency)) groups.set(row.priceCurrency, []);
            groups.get(row.priceCurrency).push(row);
        }
        const ordered = [];
        const preferred = offers.find(offer => offer.rate)?.rate.quote;
        const currencies = [...groups.keys()].sort((a, b) => a === preferred ? -1 : b === preferred ? 1 : a.localeCompare(b, 'en'));
        for (const currency of currencies) {
            const rows = groups.get(currency);
            while (rows.length) {
                const next = best(rows, mode);
                ordered.push(next);
                rows.splice(rows.indexOf(next), 1);
            }
        }
        return { ordered, other: other.map(row => row.id) };
    }
    root.TrellisCsaMatchingCore = Object.freeze({ baseline, basketItems, quote, evaluate, recommend, rank, modes });
})(globalThis);

