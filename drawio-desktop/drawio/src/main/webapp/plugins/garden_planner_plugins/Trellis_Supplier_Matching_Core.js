/** Pure supplier comparisons. Native reads and draft acceptance run this same search in a worker. */
(function (root) {
    'use strict';
    const P = root.TrellisProcurementCore, F = root.TrellisFulfillmentCore;
    const EPS = 1e-8;
    const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
    const count = (needed, size) => Math.max(1, Math.ceil((needed - Math.min(EPS, size * 1e-9)) / size));
    function bucket(map, key, create) {
        if (!map.has(key)) map.set(key, create());
        return map.get(key);
    }
    const scales = new Map();
    function round(value, currency) {
        const scale = bucket(scales, currency, () => F.minor(1, currency));
        return Math.round((value + Number.EPSILON) * scale) / scale;
    }

    // Index once. A product name or a garden-local part ID cannot establish a match.
    function indexOffers(input) {
        const byResource = new Map(), shops = new Map();
        const needs = new Set(input.rows.map(P.resource));
        for (const cat of [...input.catalogues].sort((a,b) => compare(a.id,b.id))) {
            if (cat.withdrawn) continue;
            const supplierKey = JSON.stringify([cat.projectId, cat.supplier]);
            const farm = input.farms.get(cat.id) || null;
            const key = JSON.stringify([supplierKey, cat.currency, farm?.revision || null]);
            const rate = input.rates.get(cat.currency);
            const shop = bucket(shops, key, () => ({
                key, supplierKey, project: cat.projectId, supplier: cat.supplier, currency: cat.currency,
                compareIn: rate ? input.currency : cat.currency, rate, farm, quotes: new Map()
            }));
            for (const product of cat.items) {
                if (!product.ref || product.price == null || !(product.packQuantity > 0)) continue;
                const resource = P.resource({ ...product, section: cat.section });
                if (!needs.has(resource)) continue;
                try { F.minor(product.price, cat.currency); } catch { continue; }
                bucket(byResource, resource, () => []).push({
                    key: JSON.stringify([cat.id, product.id]), cat, product, shop,
                    sku: P.purchaseId(cat.supplier, cat.currency, product, cat.projectId)
                });
            }
        }
        return byResource;
    }

    function tasksFor(input, rows, index, problems) {
        const priceGroups = new Map();
        for (const row of rows) {
            if (row.blocker) { problems.set(row.id, row.blocker); continue; }
            const locked = !input.unlock && row.mapping, date = row.needDate || input.today;
            const enabled = new Set(row.enabled);
            const candidates = new Map();
            for (const offer of index.get(P.resource(row)) || []) {
                const { product, cat, shop } = offer;
                if (!input.wider && !enabled.has(cat.id)) continue;
                if (locked && (locked.catalogueId !== cat.id || locked.productId !== product.id || locked.revision !== cat.revision)) continue;
                if (product.unit !== row.unit || product.availableFrom > date || product.availableTo < date) continue;
                const options = bucket(candidates, shop.compareIn, () => new Map());
                // Identical duplicated listings should prefer an already enabled source.
                const prior = options.get(offer.sku);
                if (!prior || enabled.has(cat.id) && !enabled.has(prior.cat.id)) options.set(offer.sku, offer);
            }
            if (!candidates.size) problems.set(row.id, locked ? 'Saved choice unavailable. Unlock preferences or review the catalogue.' :
                'No matching product with a known pack size, price and availability.');
            for (const [currency, offers] of candidates) {
                const tasks = bucket(priceGroups, currency, () => new Map());
                const key = JSON.stringify([...offers.values()].map(o => o.key).sort());
                const task = bucket(tasks, key, () => ({ offers: [...offers.values()], rows: [], needed: 0 }));
                task.rows.push(row);
                task.needed += row.needed;
            }
        }
        return priceGroups;
    }

    // Enumerate whole-pack covers, largest size first. A prefix already covering
    // the shortage needs no additional pack. Keep different prices even when a
    // cheaper cover exists, since the order subtotal can change delivery terms.
    function packOptions(task, budget) {
        const shops = new Map(), choices = [];
        for (const offer of task.offers) bucket(shops, offer.shop, () => []).push(offer);
        for (const [shop, offers] of shops) {
            offers.sort((a,b) => b.product.packQuantity - a.product.packQuantity ||
                a.product.price - b.product.price || compare(a.key,b.key));
            function add(parts) {
                let cost = 0, quantity = 0;
                for (const {offer, packs} of parts) {
                    if (!Number.isSafeInteger(packs)) return;
                    cost += packs * offer.product.price;
                    quantity += packs * offer.product.packQuantity;
                }
                try { F.minor(cost, shop.currency); } catch { return; }
                choices.push({ shop, parts, cost: cost * (shop.rate?.amount || 1), excess: quantity - task.needed });
            }
            // Always include the best single-SKU alternatives, even under a search cap.
            for (const offer of offers) add([{ offer, packs: count(task.needed, offer.product.packQuantity) }]);
            if (offers.length < 2) continue;
            const parts = [];
            let remaining = Math.min(4000, budget.packs);
            function mix(start, needed) {
                if (parts.length >= 32) { budget.limited = true; return; }
                for (let i = start; i < offers.length; i++) {
                    const offer = offers[i], size = offer.product.packQuantity, n = count(needed, size);
                    if (!Number.isSafeInteger(n)) continue;
                    if (remaining-- <= 0) { budget.limited = true; return; }
                    budget.packs--;
                    if (parts.length) add([...parts, { offer, packs: n }]);
                    if (i + 1 === offers.length) continue;
                    for (let packs = n - 1; packs > 0; packs--) {
                        if (remaining <= 0 || parts.length >= 31) { budget.limited = true; return; }
                        parts.push({ offer, packs });
                        mix(i + 1, needed - packs * size);
                        parts.pop();
                    }
                }
            }
            mix(0, task.needed);
        }
        return choices.sort((a,b) => a.cost - b.cost || a.excess - b.excess || compare(a.shop.key,b.shop.key));
    }

    // Allocate only what each garden needs. Recombine a shared SKU across
    // different garden overrides before rounding, just as the manual BOM does.
    function allocate(tasks, selection, shareOpenPacks) {
        const orders = new Map();
        for (let i = 0; i < selection.length; i++) {
            const choice = selection[i], task = tasks[i];
            if (!choice) continue;
            const order = bucket(orders, choice.shop, () => ({ lines: new Map(), date: '' }));
            for (const row of task.rows) {
                if (row.needDate && (!order.date || row.needDate < order.date)) order.date = row.needDate;
            }
            let j = 0, remaining = task.rows[0].needed;
            function fill(line, capacity, offer) {
                if (!line.sources.some(s => s.id === offer.cat.id)) line.sources.push({ id: offer.cat.id, revision: offer.cat.revision });
                while (j < task.rows.length && capacity > EPS) {
                    const row = task.rows[j], quantity = Math.min(remaining, capacity);
                    line.allocations.push({ key: row.id, gardenKey: row.gardenKey, garden: row.garden, quantity });
                    line.needed += quantity;
                    remaining -= quantity;
                    capacity -= quantity;
                    if (remaining <= EPS) { j++; remaining = task.rows[j]?.needed || 0; }
                }
            }
            if (shareOpenPacks) {
                // A more constrained garden may already have opened a pack.
                // Share only offers that this cohort itself can buy.
                for (const offer of task.offers) {
                    if (j === task.rows.length) break;
                    if (offer.shop !== choice.shop) continue;
                    const line = order.lines.get(offer.sku);
                    if (!line) continue;
                    const size = line.product.packQuantity, spare = count(line.needed, size) * size - line.needed;
                    if (spare > EPS) fill(line, spare, offer);
                }
            }
            for (const { offer, packs } of choice.parts) {
                if (j === task.rows.length) break;
                const { product, cat } = offer;
                const line = bucket(order.lines, offer.sku, () => ({
                    catalogueId: cat.id, revision: cat.revision, product, section: cat.section,
                    needed: 0, allocations: [], sources: []
                }));
                fill(line, product.packQuantity * packs, offer);
            }
            if (j !== task.rows.length) return null;
        }
        return orders;
    }

    function quote(shop, order, input) {
        const lines = [...order.lines.values()];
        let subtotal = 0;
        for (const line of lines) {
            const size = line.product.packQuantity;
            line.packs = count(line.needed, size);
            line.excess = Math.max(0, line.packs * size - line.needed);
            line.estimate = round(line.packs * line.product.price, shop.currency);
            subtotal += line.estimate;
        }
        subtotal = round(subtotal, shop.currency);
        const key = subtotal + '/' + order.date;
        const method = bucket(shop.quotes, key, () => F.options(shop.farm, input.preferences, subtotal, shop.currency,
            { now: input.now, needDate: order.date })[0]);
        if (!method || method.level === 2) return null;
        const { level, reason, ...terms } = method;
        const confirmed = level === 0 && terms.total != null;
        return {
            project: shop.project, supplier: shop.supplier, currency: shop.currency, lines,
            subtotal, confirmed, reason, fulfillment: terms.currency ? terms : null,
            rate: shop.rate || null
        };
    }

    function rank(a, b, costFirst) {
        const cost = a.total - b.total, sellers = a.suppliers - b.suppliers;
        return (costFirst ? cost || sellers : sellers || cost) || a.excess - b.excess ||
            a.orders.length - b.orders.length || compare(a.key, b.key);
    }

    function compareBaskets(tasks, currency, input, allRows, problems, budget) {
        const best = new Map(), frequency = new Map(), volume = new Map(), seen = new Set();
        let overlap = false;
        for (const task of tasks) {
            const material = P.resource(task.rows[0]);
            volume.set(material, (volume.get(material) || 0) + task.needed);
            for (const offer of task.offers) {
                if (seen.has(offer.sku)) overlap = true;
                seen.add(offer.sku);
            }
            task.options = packOptions(task, budget);
            for (const supplier of new Set(task.options.map(o => o.shop.supplierKey))) {
                frequency.set(supplier, (frequency.get(supplier) || 0) + 1);
            }
        }
        tasks = tasks.filter(t => t.options.length).sort((a,b) => a.options.length - b.options.length);
        if (!tasks.length) return [];
        // With overlapping, non-identical sets of eligible packs we try both
        // independent covers and reuse of open packs, not every split of a pack.
        if (overlap) budget.limited = true;
        const maxBaskets = Math.max(1, Math.floor(120000 / (tasks.length + allRows.length)));
        let visits = 0;
        function consider(selection) {
            if (++visits > maxBaskets) { budget.limited = true; return false; }
            evaluate(allocate(tasks, selection, false));
            if (overlap) evaluate(allocate(tasks, selection, true));
            return true;
        }
        function evaluate(orders) {
            if (!orders) return;
            const confirmed = [], estimates = [];
            for (const [shop, order] of orders) {
                const value = quote(shop, order, input);
                if (value) (value.confirmed ? confirmed : estimates).push(value);
            }
            if (confirmed.length) record(confirmed, false);
            if (estimates.length) record(confirmed.concat(estimates), true);
        }
        function record(orders, productsOnly) {
            const covered = new Set(), suppliers = new Set(), ids = [];
            let products = 0, fee = 0, excess = 0;
            for (const order of orders) {
                suppliers.add(JSON.stringify([order.project, order.supplier]));
                const multiplier = order.rate?.amount || 1;
                products += order.subtotal * multiplier;
                fee += (order.fulfillment?.fee || 0) * multiplier;
                for (const line of order.lines) {
                    for (const a of line.allocations) covered.add(a.key);
                    excess += line.excess / volume.get(P.resource({ ...line.product, section: line.section }));
                    ids.push([line.catalogueId, line.product.id, line.packs]);
                }
            }
            products = round(products, currency);
            fee = productsOnly ? null : round(fee, currency);
            const value = { suppliers: suppliers.size, products, fee, total: round(products + (fee || 0), currency),
                excess, orders, key: JSON.stringify(ids), covered: covered.size };
            // Only compare like-for-like coverage. Prefer earlier outstanding
            // requirements when equally many, but different, rows are feasible.
            const coverage = allRows.map(row => covered.has(row.id) ? '1' : '0').join('');
            let slot = best.get(productsOnly);
            if (!slot || value.covered > slot.fewest.covered || value.covered === slot.fewest.covered && coverage > slot.coverage) {
                slot = { coverage, fewest: value, lowest: value };
                best.set(productsOnly, slot);
            } else if (slot.coverage === coverage) {
                if (rank(value, slot.fewest, false) < 0) slot.fewest = value;
                if (rank(value, slot.lowest, true) < 0) slot.lowest = value;
            }
        }

        // Seed both objectives before enumerating, so a capped search still
        // compares a cheap basket with suppliers covering many different items.
        const combinations = tasks.reduce((n,t) => n * t.options.length, 1);
        if (combinations > maxBaskets) {
            budget.limited = true;
            consider(tasks.map(t => t.options[0]));
            const anchors = [...frequency].sort((a,b) => b[1]-a[1] || compare(a[0],b[0]));
            for (const [supplier] of anchors.slice(0, Math.min(60, maxBaskets - 1))) {
                if (!consider(tasks.map(t => t.options.find(o => o.shop.supplierKey === supplier) || t.options[0]))) break;
            }
        }
        const indices = tasks.map(() => 0);
        while (visits < maxBaskets && consider(tasks.map((t,i) => t.options[indices[i]]))) {
            let i = tasks.length - 1;
            while (i >= 0 && ++indices[i] === tasks[i].options.length) { indices[i] = 0; i--; }
            if (i < 0) break;
        }
        return [...best.entries()].sort(([a],[b]) => Number(a)-Number(b)).map(([productsOnly, slot]) => {
            const same = slot.fewest.key === slot.lowest.key;
            const choices = (same ? [slot.fewest] : [slot.fewest, slot.lowest]).map(({ key, excess, ...choice }, i) => {
                const reviews = new Map();
                for (const order of choice.orders) for (const line of order.lines) for (const source of line.sources) {
                    const cat = input.catalogues.find(c => c.id === source.id);
                    if (!input.savedIds.has(cat.id)) reviews.set(cat.id, {
                        id: cat.id, name: cat.name, supplier: cat.supplier, revision: cat.revision,
                        communityId: cat.communityId || ''
                    });
                }
                return { ...choice, reviews: [...reviews.values()], mode: same ? 'both' : i ? 'lowest' : 'fewest' };
            });
            const unresolved = allRows.filter((row,i) => slot.coverage[i] !== '1').map(row => ({
                id: row.id, name: row.name, garden: row.garden, needed: row.needed, unit: row.unit,
                reason: row.blocker || problems.get(row.id) || 'Check currency, delivery terms and receiving preferences.'
            }));
            return { currency, productsOnly, choices, unresolved };
        });
    }

    function match(input) {
        const rows = input.rows.filter(row => row.needed > EPS || row.blocker);
        const problems = new Map(), budget = { packs: 30000, limited: false };
        const active = rows.filter(row => row.needed > EPS);
        const priceGroups = tasksFor(input, active, indexOffers(input), problems);
        const groups = [...priceGroups].sort(([a],[b]) => Number(b === input.currency) - Number(a === input.currency) || compare(a,b))
            .flatMap(([currency, tasks]) => compareBaskets([...tasks.values()], currency, input, rows, problems, budget))
            .sort((a,b) => b.choices[0].covered - a.choices[0].covered || Number(a.productsOnly) - Number(b.productsOnly));
        const unresolved = groups.length ? [] : rows.map(row => ({
            id: row.id, name: row.name, garden: row.garden, needed: row.needed, unit: row.unit,
            reason: row.blocker || problems.get(row.id) || 'No compatible fulfillment option. Check receiving preferences.'
        }));
        return { groups, unresolved, requirements: rows.length, limited: budget.limited };
    }
    root.TrellisSupplierMatchingCore = Object.freeze({ match });
})(globalThis);
