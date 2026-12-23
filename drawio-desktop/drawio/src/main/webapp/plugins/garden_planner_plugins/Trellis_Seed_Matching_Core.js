/** Read-only seed sourcing projections. Portable identities, never display labels, decide equivalence. */
(function (root) {
    const S = () => root.TrellisSeedsCore;
    const key = row => S().key({ cropRef: row.cropRef || row.ref, varietyRef: row.varietyRef || '' });
    const whole = n => Number.isSafeInteger(n) && n > 0;
    const compare = (a, b) => String(a).localeCompare(String(b), 'en');
    const sameGarden = (a, b) => a && b && a.diagramId === b.diagramId && a.gardenId === b.gardenId && (a.pageId || '') === (b.pageId || '');
    const sum = (rows, fn) => rows.reduce((n, row) => n + fn(row), 0);
    function commitments(trades, projectId, identityId) {
        const rows = [], seen = new Set();
        for (const trade of trades) {
            if (!trade?.id || seen.has(trade.id) || !trade.partyGardens?.[identityId]) continue;
            seen.add(trade.id);
            (trade.lines || []).forEach((line, index) => {
                if (!whole(line.seeds) || !line.cropRef || line.to?.diagramId !== projectId || !trade.partyGardens[identityId].some(g => sameGarden(g, line.to))) return;
                const handed = trade.handovers?.includes(index);
                const received = trade.receipts?.includes(index);
                if (!handed && (trade.closedLines?.includes(index) || ['closed-partial', 'completed', 'cancelled', 'withdrawn', 'rejected'].includes(trade.status))) return;
                const agreed = handed || (['accepted', 'handing-over'].includes(trade.status) && !trade.affectedLines?.includes(index));
                const pending = ['delivered', 'awaiting-validation', 'proposed', 'requested', 'paused'].includes(trade.status);
                if (!agreed && !pending && !received) return;
                rows.push({ id: trade.id, index, wantId: trade.wantId, to: line.to, cropRef: line.cropRef, varietyRef: line.varietyRef || '',
                    seeds: line.seeds, name: line.name, status: received ? 'received' : agreed ? 'incoming' : 'pending' });
            });
        }
        return rows;
    }
    // Demand is the larger of remaining published requirements and unfinished sowings.
    // Positive stock is allocated once across all gardens, earlier years first.
    function annual({ workspace, year, references, requirements = [], earlier = {}, future = {}, names = {}, deliveries = [], incomplete = false }) {
        const seeds = S().normalize(workspace.seeds), plans = workspace.plans || {}, plan = plans[year];
        const bare = { ...seeds, allocations: [] }, rows = new Map();
        const need = selected => S().requirements(selected, bare, references);
        const saved = plan ? need({ [year]: plan }) : {};
        const years = Object.values(plans);
        const older = need(years.filter(p => p.year < year)), later = need(years.filter(p => p.year > year));
        const ensure = item => {
            const id = key(item);
            if (!rows.has(id)) {
                const [cropRef, varietyRef] = JSON.parse(id);
                rows.set(id, { id, cropRef, varietyRef, name: names[id] || item.name || varietyRef || cropRef, planned: 0, sowings: [], history: [],
                    stock: 0, reserved: 0, entered: false, deliveries: [], assigned: 0, assignedIncoming: 0, usedAlternative: 0, incoming: 0, pending: 0, orders: 0, packs: [] });
            }
            return rows.get(id);
        };
        for (const item of S().availability(seeds)) {
            const row = ensure(item);
            row.stock = item.seeds; row.entered = item.stockEntered !== false; row.reserved = item.reserved;
        }
        for (const crop of plan?.crops || []) {
            if (root.TrellisProcurementCore?.material(crop.method || crop.methodId) === 'starters') continue;
            const row = ensure({ ...S().portable(crop, references), name: crop.varietyName || crop.name || crop.plantName });
            row.planned += Math.ceil(Math.max(0, Number(crop.seedsReq) || 0));
        }
        for (const r of requirements) if (r.section === 'seeds' && whole(r.quantity)) {
            const row = ensure(r);
            row.sowings.push({ id: r.id, date: r.needDate, garden: r.garden, gardenKey: r.gardenKey, seeds: r.quantity });
        }
        for (const effect of Object.values(seeds.usage)) if (effect.active && Number(effect.year) === year) {
            ensure(effect).history.push({ id: effect.id, gardenKey: effect.gardenKey, seeds: effect.seeds, planned: effect.plannedSeeds ?? effect.seeds,
                mix: effect.mix, date: effect.sownDate, baseline: effect.baseline });
        }
        for (const a of seeds.allocations || []) { ensure(a); ensure(a.source); }
        const receipts = new Set();
        for (const record of Object.values(seeds.receipts)) if (record.kind === 'receipt' && record.agreementId) {
            for (const line of record.lines) receipts.add(JSON.stringify([record.agreementId, key(line)]));
        }
        for (const d of deliveries) if (d.status !== 'received' && !receipts.has(JSON.stringify([d.id,key(d)]))) {
            const row = ensure(d); row.deliveries.push(d); row[d.status] += d.seeds;
        }
        for (const row of rows.values()) {
            row.sowings.sort((a,b) => compare(a.date, b.date) || compare(a.id,b.id));
            row.archived = seeds.archivedUsage?.[year]?.[row.id] || 0;
            row.required = Math.max(saved[row.id] || 0, sum(row.sowings, r => r.seeds));
            row.planned = Math.max(row.planned, row.required + row.archived + sum(row.history, h => h.planned));
            row.before = Math.max(older[row.id] || 0, earlier[row.id] || 0);
            row.after = Math.max(later[row.id] || 0, future[row.id] || 0);
            row.free = Math.max(0, row.stock - row.reserved - row.before);
            row.spare = Math.max(0, row.free - row.required - row.after);
            row.unassignedIncoming = Math.max(0, row.incoming - Math.max(0, row.required + row.before + row.after + row.reserved - row.stock));
        }
        // Reserve all approved substitutions before making any surplus suggestion.
        for (const a of [...(seeds.allocations || [])].sort((a,b) => a.year - b.year || compare(key(a), key(b)))) {
            const source = rows.get(key(a.source)), target = rows.get(key(a));
            if (!source || !target || !plans[a.year]) continue;
            const used = S().substituted(seeds, a), left = Math.max(0, a.seeds - used);
            const remaining = a.year === year ? target.required : need([plans[a.year]])[target.id] || 0;
            const count = Math.min(remaining, left, source.spare);
            source.spare -= count;
            const incoming = a.includeIncoming ? Math.min(source.unassignedIncoming, Math.min(remaining,left)-count) : 0;
            source.unassignedIncoming -= incoming;
            if (a.year === year) {
                target.assignment = a; target.usedAlternative = used; target.assigned = count; target.assignedIncoming = incoming;
                if (count + incoming < Math.min(left, remaining)) target.review = true;
            }
        }
        for (const row of rows.values()) {
            row.available = Math.min(row.required - row.assigned - row.assignedIncoming, row.free);
            row.incomingUsed = Math.min(row.required - row.assigned - row.assignedIncoming - row.available, Math.max(0, row.incoming - Math.max(0, row.before + row.reserved - Math.max(0, row.stock))));
            row.shortage = row.required - row.assigned - row.assignedIncoming - row.available - row.incomingUsed;
            if (incomplete || !row.entered) row.spare = 0;
            if (incomplete) row.unassignedIncoming = 0;
        }
        return [...rows.values()].sort((a,b) => compare(a.name,b.name) || compare(a.id,b.id));
    }
    // Feed physical substitutions and agreed deliveries into the existing order/pack calculation.
    function purchasing(rows, requirements, includePublished = false) {
        // The annual projection already removes completed work. Add only the
        // part that is not represented by an unfinished scheduled sowing.
        if (includePublished) for (const row of rows) {
            const quantity = row.required - sum(row.sowings, sowing => sowing.seeds);
            const id = 'annual-seeds-' + row.id;
            if (quantity > 0 && !requirements.some(r => r.id === id)) requirements.push({
                id, section:'seeds', ref:row.cropRef, varietyRef:row.varietyRef, name:row.name, quantity, unit:'seed',
                gardenKey:'project', garden:'Published Year Plan', needDate:''
            });
        }
        const pools = new Map(rows.map(row => [row.id, { substitute: row.assigned, incoming: row.incomingUsed + row.assignedIncoming }]));
        for (const r of [...requirements].sort((a,b) => compare(a.needDate,b.needDate) || compare(a.id,b.id))) {
            if (r.section !== 'seeds') continue;
            const pool = pools.get(key(r)); if (!pool) continue;
            for (const field of ['substitute','incoming']) {
                const count = Math.min(r.quantity - (r.substitute || 0), pool[field]);
                if (count > 0) { r[field] = count; pool[field] -= count; }
            }
        }
    }
    function applyOrders(rows, bom) {
        const index = new Map(rows.map(r => [r.id,r]));
        for (const r of bom.rows) if (r.section === 'seeds') {
            const row = index.get(key(r)); if (!row) continue;
            row.orders += r.onOrder;
            row.shortage = Math.max(0, row.shortage - r.onOrder);
        }
        for (const p of bom.purchases) if (p.section === 'seeds') {
            index.get(key(p.product))?.packs.push({ supplier: p.supplier, product: p.product.name, packs: p.packs, size: p.product.packQuantity, estimate: p.estimate, currency: p.currency });
        }
        return rows;
    }
    const priority = { free: 0, barter: 1, sale: 2 };
    function rank(a,b) {
        return b.useful - a.useful || a.extra - b.extra ||
            Number(a.cost == null) - Number(b.cost == null) || (a.cost ?? 0) - (b.cost ?? 0) || priority[a.category] - priority[b.category] ||
            compare(a.offer.sourceName || a.offer.owner,b.offer.sourceName || b.offer.owner) || compare(a.offer.id,b.offer.id);
    }
    function match({ preferences, receiveBy, farm, rows, offers, wants, identityId, projectId, deliveries = [], currency, rates = {} }) {
        const result = [], stocks = new Map(rows.map(r => [r.id, r]));
        const posted = wants.filter(w => w.owner === identityId && w.garden?.diagramId === projectId && whole(w.seeds));
        const unfilled = w => Math.max(0,w.seeds - sum(deliveries.filter(d => d.wantId === w.id && d.status !== 'pending' && sameGarden(w.garden,d.to)),d=>d.seeds));
        const byCrop = new Map();
        for (const offer of offers.filter(theirs)) {
            if (!byCrop.has(offer.cropRef)) byCrop.set(offer.cropRef,[]);
            byCrop.get(offer.cropRef).push(offer);
        }
        function theirs(row) { return row.owner && row.owner !== identityId && row.garden?.diagramId && whole(row.seeds) && row.cropRef; }
        const responses = [];
        for (const want of wants.filter(theirs)) {
            for (const stock of rows) if (stock.spare && stock.cropRef === want.cropRef && (!want.varietyRef || stock.varietyRef === want.varietyRef))
                responses.push({ want, stock, seeds: Math.min(want.seeds, stock.spare) });
        }
        function supply(row, want, shortage) {
            const candidates = [];
            for (const offer of byCrop.get(row.cropRef) || []) {
                const linked = offer.wantId && posted.find(w=>w.communityId===offer.communityId && w.id===offer.wantId);
                if (want && (offer.communityId!==want.communityId || offer.wantId && linked!==want)) continue;
                if (offer.wantId && (!linked || !unfilled(linked) || !want && key(linked)!==row.id)) continue;
                const terms = offer.terms, category = root.TrellisExchangeCore.seedTermsKind(terms);
                if (!category) continue;
                const swap = terms.kind === 'barter' && responses.find(r => r.want.owner === offer.owner && r.want.communityId === offer.communityId && r.want.garden.diagramId === offer.garden.diagramId);
                if (terms.kind === 'barter' && !swap) continue;
                const F = globalThis.TrellisFulfillmentCore, price = terms.price, code = price?.currency || offer.fulfillment?.currency || currency;
                const methods = F?.options(offer.fulfillment, preferences, price?.amount || 0, code, { needDate:row.sowings?.[0]?.date });
                const method = receiveBy ? methods?.find(m=>m.method===receiveBy) : methods?.[0];
                if (receiveBy && !method || method?.level === 2) continue;
                let back;
                if (swap && F) {
                    // Use only public project locations for the return leg. The other member's days remain private.
                    back = F.options(farm, { ...F.receiving(), location:offer.fulfillment?.center }, 0, farm?.currency)[0];
                    if (back?.level === 2) continue;
                }
                const uncertain = !!preferences && (method?.level === 1 || !!swap && (!back || back.level > 0 || back.method !== 'ship'));
                const amount = offer.fulfillment ? method?.total : price?.amount ?? 0;
                const rate = code === currency ? 1 : rates[code]?.rate;
                const cost = amount === 0 ? 0 : rate && Number.isFinite(amount) ? amount * rate : null;
                const alternative = !!row.varietyRef && row.varietyRef !== (offer.varietyRef || '');
                if (want && alternative && !linked) continue;
                if ((want || linked) && category === 'sale' && offer.seeds > unfilled(want || linked)) continue;
                candidates.push({ offer, category, want:linked || null, swap: swap || null, alternative, method, back, uncertain, cost, estimate: cost != null && code !== currency });
            }
            let left = shortage;
            const options = [], used = new Set();
            // Multiple ads for the same owner/project/variety draw from a single inventory.
            for (const alternative of [false,true]) {
                if (!left) break;
                const score = c => {
                    const useful = Math.min(left, c.offer.seeds, c.want ? unfilled(c.want) : Infinity);
                    return { ...c, useful, extra: c.category === 'sale' ? c.offer.seeds - useful : 0 };
                };
                let sorted = candidates.filter(c => !c.uncertain && c.alternative === alternative).map(score).sort(rank);
                for (let i = 0; i < sorted.length; i++) {
                    // Partial quantities keep their relative order until a listing can
                    // finish the shortage. Then compare whole lots against the remainder.
                    if (left && sorted[i].useful > left) {
                        sorted = sorted.slice(0,i).concat(sorted.slice(i).map(score).sort(rank));
                    }
                    const c = sorted[i];
                    const pool = JSON.stringify([c.offer.owner,c.offer.garden.diagramId,key(c.offer)]);
                    const useful = used.has(pool) ? 0 : Math.min(left,c.useful);
                    const seeds = c.category === 'sale' ? c.offer.seeds : useful || c.useful;
                    options.push({ ...c, seeds, suggested: useful });
                    used.add(pool); left -= useful;
                }
            }
            for (const c of candidates.filter(c => c.uncertain)) {
                const useful = Math.min(shortage,c.offer.seeds,c.want ? unfilled(c.want) : Infinity);
                options.push({ ...c, seeds:c.category === 'sale' ? c.offer.seeds : useful, useful, suggested:0 });
            }
            if (options.length || !want && row.packs?.length) result.push({ kind: want ? 'personal' : 'shortage', row, want, shortage, options, remaining: left });
        }
        for (const row of rows) if (row.shortage > 0) supply(row, null, row.shortage);
        for (const want of posted) {
            if (stocks.get(key(want))?.planned) continue;
            const n = unfilled(want);
            if (n > 0) supply({ ...want, id: key(want) }, want, n);
        }
        for (const stock of rows.filter(r => r.spare)) {
            const requests = responses.filter(r => r.stock === stock);
            if (requests.length) result.push({ kind: 'surplus', row: stock, requests });
        }
        return result;
    }
    root.TrellisSeedMatchingCore = Object.freeze({ key, commitments, annual, purchasing, applyOrders, match });
})(typeof window !== 'undefined' ? window : globalThis);
