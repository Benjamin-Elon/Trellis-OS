/** Supplier catalogues, purchasing projections and starter stock. Pure, shared by native acceptance and UI. */ // NEW
(function (root) { // NEW
    'use strict'; // NEW
    const SECTIONS = ['irrigation', 'seeds', 'starters'], clone = value => JSON.parse(JSON.stringify(value)); // NEW
    const own = (value, name) => Object.prototype.hasOwnProperty.call(value, name); // NEW
    function assert(ok, message) { if (!ok) throw new Error(message); } // NEW
    function text(value, name, max = 256) { assert(typeof value === 'string' && value.trim().length > 0 && value.length <= max && !/[\u0000-\u001f]/.test(value), 'Invalid ' + name + '.'); return value.trim(); } // NEW
    function id(value) { const result = text(value, 'identity', 4096); assert(!['__proto__', 'constructor', 'prototype'].includes(result), 'Reserved identity.'); return result; } // CHANGE: page-qualified requirement and task identities can exceed a product ID's length.
    function number(value, name, whole = false) { assert(typeof value === 'number' && Number.isFinite(value) && value >= 0 && (!whole || Number.isSafeInteger(value)), 'Enter a nonnegative ' + (whole ? 'whole ' : '') + name + '.'); return value; } // NEW
    function date(value) { assert(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(value + 'T12:00:00Z').toISOString().slice(0, 10) === value, 'Use a valid calendar date.'); return value; } // NEW
    function list(value, maximum = 2000) { assert(Array.isArray(value) && value.length <= maximum, 'Invalid or oversized list.'); return value; } // NEW
    function unique(rows) { assert(new Set(rows.map(row => row.id)).size === rows.length, 'Duplicate identities.'); return rows; } // NEW
    function section(value) { assert(SECTIONS.includes(value), 'Choose irrigation, seeds or starters.'); return value; } // NEW
    function resource(row) { return JSON.stringify([row.section, text(row.ref, 'material reference'), String(row.varietyRef || '')]); } // NEW
    function stockKey(row) { return JSON.stringify([text(row.cropRef || row.ref, 'crop reference'), String(row.varietyRef || '')]); } // NEW
    /** Method identities are the scheduler's established material semantics, independent of translated labels. */ // NEW
    function material(method) { // NEW
        if (['direct_sow.field', 'direct_sow.pre_germinated', 'transplant.indoor'].includes(method)) return 'seeds'; // NEW
        if (['transplant.purchased', 'transplant.outdoor', 'direct_sow.plug'].includes(method)) return 'starters'; // NEW
        return null; // NEW
    } // NEW
    function product(value) { // NEW
        assert(value && Object.keys(value).every(key => ['id', 'name', 'sku', 'ref', 'varietyRef', 'unit', 'packQuantity', 'price', 'availableFrom', 'availableTo'].includes(key)), 'Unsupported supplier product field.'); // NEW
        const result = { id: id(value.id), name: text(value.name, 'product name'), sku: text(value.sku, 'SKU'), ref: value.ref ? text(value.ref, 'material reference') : '', varietyRef: String(value.varietyRef || ''), unit: value.unit || 'each', packQuantity: value.packQuantity == null || value.packQuantity === '' ? null : number(value.packQuantity, 'pack conversion'), price: value.price == null || value.price === '' ? null : number(value.price, 'price') }; // NEW
        assert(['seed', 'plant', 'm', 'each'].includes(result.unit), 'Use seeds, plants, metres or each as the material unit.'); // NEW
        assert(result.packQuantity === null || result.packQuantity > 0, 'A pack conversion must be positive.'); // NEW
        if (['seed', 'plant', 'each'].includes(result.unit) && result.packQuantity !== null) number(result.packQuantity, 'pack count', true); // NEW
        if (value.availableFrom) result.availableFrom = date(value.availableFrom); // NEW
        if (value.availableTo) result.availableTo = date(value.availableTo); // NEW
        assert(!result.availableFrom || !result.availableTo || result.availableFrom <= result.availableTo, 'Availability dates are reversed.'); // NEW
        return result; // NEW
    } // NEW
    function catalogue(value) { // NEW
        assert(value && Object.keys(value).every(key => ['id', 'name', 'section', 'supplier', 'currency', 'owner', 'projectId', 'revision', 'scope', 'withdrawn', 'items', 'communityId'].includes(key)), 'Unsupported catalogue field.'); // NEW
        const result = { id: id(value.id), name: text(value.name, 'catalogue name'), section: section(value.section), supplier: text(value.supplier, 'supplier'), currency: text(value.currency, 'currency', 3), owner: id(value.owner), projectId: id(value.projectId), revision: number(value.revision, 'catalogue revision', true), scope: value.scope || 'project', withdrawn: value.withdrawn === true, items: unique(list(value.items).map(product)) }; // NEW
        assert(/^[A-Z]{3}$/.test(result.currency) && result.revision > 0, 'Choose a currency and positive revision.'); // NEW
        assert(['project', 'community'].includes(result.scope), 'Invalid catalogue scope.'); // NEW
        assert(result.items.every(item => result.section === 'seeds' ? item.unit === 'seed' : result.section === 'starters' ? item.unit === 'plant' : ['m', 'each'].includes(item.unit)), 'Product units must match the catalogue section.'); // NEW
        if (value.communityId) result.communityId = id(value.communityId); // NEW: adopted snapshots retain their public status source across sessions.
        return result; // NEW
    } // NEW
    function selections(value = {}) { return Object.fromEntries(SECTIONS.map(name => [name, [...new Set(list(value[name] || [], 100).map(id))]])); } // NEW
    function starterStock(value = {}) { // NEW
        const items = unique(list(value.items || []).map(row => ({ id: stockKey(row), cropRef: text(row.cropRef, 'crop reference'), varietyRef: String(row.varietyRef || ''), name: text(row.name || row.cropRef, 'starter name'), plants: number(row.plants, 'starter balance', true), initialized: row.initialized === undefined ? value.initialized === true : row.initialized === true }))); // CHANGE: each newly introduced record baselines its own historical tasks.
        const usage = value.usage || {}, reservations = value.reservations || {}; // NEW
        for (const log of [usage, reservations]) { assert(log && typeof log === 'object' && !Array.isArray(log) && Object.keys(log).length <= 10000, 'Invalid starter accounting log.'); for (const key of Object.keys(log)) id(key); } // NEW
        return { version: 1, items, usage: clone(usage), reservations: clone(reservations), initialized: value.initialized === true }; // NEW
    } // NEW
    function empty() { return { version: 1, catalogues: [], adopted: [], history: [], defaults: selections(), overrides: {}, mappings: {}, manual: {}, orders: [], starters: starterStock() }; } // NEW
    function normalize(value) { // NEW
        if (!value) return empty(); // NEW
        assert(value.version === 1 && Object.keys(value).every(key => ['version', 'catalogues', 'adopted', 'history', 'defaults', 'overrides', 'mappings', 'manual', 'orders', 'starters'].includes(key)), 'Unsupported purchasing data.'); // NEW
        const result = { ...empty(), ...clone(value), catalogues: unique(list(value.catalogues || [], 100).map(catalogue)), adopted: unique(list(value.adopted || [], 100).map(catalogue)), history: list(value.history || [], 1000).map(catalogue), defaults: selections(value.defaults), starters: starterStock(value.starters) }; // NEW
        for (const map of [result.overrides, result.mappings, result.manual]) assert(map && typeof map === 'object' && !Array.isArray(map) && Object.keys(map).length <= 10000, 'Invalid purchasing settings.'); // NEW
        for (const [key, selected] of Object.entries(result.overrides)) { id(key); result.overrides[key] = selections(selected); } // NEW
        for (const [key, qty] of Object.entries(result.manual)) { id(key); number(qty, 'available quantity'); } // NEW
        result.orders = unique(list(value.orders || [], 1000).map(order)); // NEW
        return result; // NEW
    } // NEW
    function order(value) { // NEW
        const result = { id: id(value.id), supplier: text(value.supplier, 'supplier'), currency: text(value.currency, 'currency', 3), status: value.status || 'draft', reference: String(value.reference || '').slice(0, 500), baseRevision: value.baseRevision == null ? null : id(value.baseRevision), lines: unique(list(value.lines).map(line => { // CHANGE: order identity retains the exact reviewed owner revision for lost-reply recovery.
            const row = { id: id(line.id), catalogueId: id(line.catalogueId), product: product(line.product), section: section(line.section), quantity: number(line.quantity, 'ordered pack quantity', true), received: number(line.received || 0, 'received material quantity'), reconciled: number(line.reconciled || 0, 'reconciled material quantity'), allocations: list(line.allocations).map(allocation => ({ key: id(allocation.key), gardenKey: id(allocation.gardenKey), quantity: number(allocation.quantity, 'garden allocation') })) }; // NEW
            assert(row.product.packQuantity !== null && row.quantity > 0 && row.received <= row.quantity * row.product.packQuantity && row.reconciled <= row.received, 'Receipt exceeds the ordered material quantity.'); // NEW
            assert(row.allocations.reduce((n, item) => n + item.quantity, 0) <= row.quantity * row.product.packQuantity + 1e-8, 'Garden allocations exceed the order.'); // NEW
            return row; // NEW
        })) }; // NEW
        if (value.project) result.project=id(value.project);
        if (value.fulfillment) {
            const { revision, method, country, subtotal, fee, total }=value.fulfillment;
            assert(Number.isSafeInteger(revision) && revision>0 && ['ship','delivery','pickup'].includes(method) &&
                value.fulfillment.currency===result.currency && Number.isFinite(subtotal) && subtotal>=0 &&
                Math.abs(subtotal-result.lines.reduce((n,line)=>n+line.product.price*line.quantity,0))<0.005 &&
                (fee===null && total===null || Number.isFinite(fee) && fee>=0 && Number.isFinite(total) && Math.abs(total-subtotal-fee)<0.00001),'Review the supplier order total.');
            result.fulfillment={revision,method,currency:result.currency,subtotal,fee,total,...(country?{country}: {})};
        }
        assert(['draft', 'ordered', 'cancelled', 'received'].includes(result.status) && /^[A-Z]{3}$/.test(result.currency), 'Invalid order state or currency.'); // NEW
        return result; // NEW
    } // NEW
    /** Only intentionally shared data may enter a public owner-head projection. */ // NEW
    function publication(value) { const state = normalize(value); return { version: 1, catalogues: state.catalogues.map(catalogue), defaults: selections(state.defaults) }; } // NEW
    function validatePublication(value, scope) { // NEW
        assert(value?.version === 1 && Object.keys(value).every(key => ['version', 'catalogues', 'defaults', 'defaultsSequence', 'selectedCatalogues'].includes(key)), 'Invalid public catalogue projection.'); // CHANGE
        const catalogues = unique(list(value.catalogues, 100).map(catalogue)); // NEW
        assert(catalogues.every(row => row.owner === scope.ownerIdentityId && row.projectId === scope.projectId), 'Catalogue publisher changed.'); // NEW
        return { version: 1, catalogues, defaults: selections(value.defaults), defaultsSequence: number(value.defaultsSequence || 0, 'defaults position', true), selectedCatalogues: list(value.selectedCatalogues || [], 100).map(catalogue) }; // CHANGE
    } // NEW
    /** Only accepted clear-text catalogue projections are combined; encrypted owner data is never scanned. */ // NEW
    function projectView(records = {}) { // NEW
        const heads = Object.values(records).filter(head => head.type === 'owner-workspace' && head.procurement).sort((a, b) => (a.procurement.defaultsSequence || 0) - (b.procurement.defaultsSequence || 0) || a.id.localeCompare(b.id)); // NEW
        const publications = heads.map(head => validatePublication(head.procurement, head.workspace)); // NEW
        const selected = publications.filter(value => value.defaultsSequence > 0).at(-1); // NEW
        return { catalogues: publications.flatMap(value => value.catalogues), defaults: selected?.defaults || selections(), defaultsAssigned: !!selected, defaultsCatalogues: selected?.selectedCatalogues || [] }; // CHANGE
    } // NEW
    function edit(input, command, ownerScope) { // NEW
        const state = normalize(input), data = command.data || {}; // NEW
        if (command.action === 'catalogue.save') { // NEW
            const old = state.catalogues.find(row => row.id === data.id); // NEW
            const next = catalogue({ ...data, owner: ownerScope.ownerIdentityId, projectId: ownerScope.projectId, revision: (old?.revision || 0) + 1 }); // NEW
            if (old) state.history.push(clone(old)); // NEW
            state.catalogues = state.catalogues.filter(row => row.id !== next.id).concat(next); // NEW
        } else if (command.action === 'catalogue.adopt') { // NEW
            const next = catalogue(data.catalogue), old = state.adopted.find(row => row.id === next.id); // NEW
            assert(!old || next.revision >= old.revision, 'Cannot adopt an older catalogue version.'); // NEW
            if (old) { assert(next.revision !== old.revision || JSON.stringify(next) === JSON.stringify(old), 'Conflicting catalogue revision.'); state.history.push(old); } // NEW
            state.adopted = state.adopted.filter(row => row.id !== next.id).concat(next); // NEW
        } else if (command.action === 'catalogue.select') { // NEW
            const chosen = selections(data.selections); // NEW
            for (const adopted of data.adoptions || []) { const next = catalogue(adopted); if (!state.adopted.some(row => row.id === next.id) && !state.catalogues.some(row => row.id === next.id)) state.adopted.push(next); } // NEW: first selection captures the reviewed version rather than following future publications.
            if (data.gardenKey) state.overrides[id(data.gardenKey)] = chosen; else state.defaults = chosen; // NEW
        } else if (command.action === 'mapping.set') { // NEW
            const key = id(data.key); // NEW
            if (!data.mapping) delete state.mappings[key]; else state.mappings[key] = { catalogueId: id(data.mapping.catalogueId), productId: id(data.mapping.productId), revision: number(data.mapping.revision, 'selected catalogue revision', true) }; // NEW
        } else if (command.action === 'manual.set') state.manual[id(data.key)] = number(data.quantity, 'available quantity'); // NEW
        else if (command.action === 'starters.save') { // NEW
            const priorItems = state.starters.items; // NEW
            assert(priorItems.every(old => old.plants === 0 || data.items.some(item => stockKey(item) === old.id)), 'Reduce a starter balance to zero before removing its stock record.'); // NEW
            state.starters = starterStock({ ...state.starters, items: data.items.map(item => ({ ...item, initialized: priorItems.find(old => old.id === stockKey(item))?.initialized || false })) }); // CHANGE
            if (Object.values(state.manual).some(quantity => quantity > 0) && data.confirmManual !== true && state.starters.items.some(item => !input?.starters?.items?.some(old => stockKey(old) === stockKey(item)))) assert(false, 'Review manual availability before adding a stock record; confirm the inventory includes those starters.'); // CHANGE
        } else if (command.action === 'starter.adjust') { // NEW
            const row = state.starters.items.find(item => item.id === data.id); assert(row, 'Choose a starter stock record.'); // NEW
            row.plants = number(row.plants + data.delta, 'starter balance', true); // NEW
        } else if (command.action === 'order.create') { // NEW
            const next = order({ ...data, status: 'draft' }); assert(!state.orders.some(row => row.id === next.id), 'Order identity already exists.'); state.orders.push(next); // NEW
        } else if (command.action === 'order.update') { // NEW
            const row = state.orders.find(item => item.id === data.id); assert(row, 'Order is unavailable.'); // NEW
            if (data.reference !== undefined) row.reference = text(data.reference || '—', 'order reference', 500); // NEW
            if (data.status) { // NEW
                assert(row.status !== 'cancelled' && ['ordered', 'cancelled', 'received'].includes(data.status), 'Cannot reopen a cancelled order.'); // NEW
                assert(data.status !== 'received' || row.lines.every(line => line.received === line.quantity * line.product.packQuantity), 'Record all deliveries before completing the order.'); // NEW
                row.status = data.status; // NEW
            } // NEW
            if (data.lineId) { // NEW
                const line = row.lines.find(item => item.id === data.lineId); assert(line, 'Order line is unavailable.'); // NEW
                if (data.quantity !== undefined) { assert(row.status === 'draft', 'Only a draft order may change its pack quantity.'); line.quantity = number(data.quantity, 'ordered pack quantity', true); } // NEW
                if (data.received !== undefined || data.reconcile === true) assert(row.status !== 'draft', 'Place the order before recording a receipt.'); // CHANGE
                if (data.received !== undefined) { const qty = number(data.received, 'cumulative received quantity'); assert(qty >= line.received, 'Use an inventory correction for a recorded delivery.'); line.received = qty; } // NEW
                if (data.reconcile === true) { assert(data.stockReviewed === true, 'Confirm the inventory has been updated before reconciling.'); line.reconciled = line.received; } // NEW
            } // NEW
        } else assert(false, 'Unsupported purchasing action.'); // NEW
        return normalize(state); // NEW
    } // NEW
    /** Cumulative receipt counters make retries safe; accepted workspace revisions fence conflicting edits. */ // NEW
    function orderCoverage(pools, requirement, shortage) { // CHANGE: coverage is allocated after physical stock, once per outstanding order line.
        let outstanding = 0, reconciliation = false; // NEW
        for (const pool of pools) { // NEW
            const line = pool.line; // NEW
            if (line.section !== requirement.section || line.product.ref !== requirement.ref || line.product.varietyRef !== String(requirement.varietyRef || '') || line.product.unit !== requirement.unit || !line.allocations.some(row => row.gardenKey === requirement.gardenKey)) continue; // NEW
            reconciliation ||= line.received > line.reconciled; // NEW
            const assigned = Math.min(pool.remaining, Math.max(0, shortage - outstanding)); // NEW
            outstanding += assigned; pool.remaining -= assigned; // NEW
        } // NEW
        return { outstanding, reconciliation }; // NEW
    } // NEW
    function availableCatalogues(state, shared = []) { // NEW
        const all = new Map(shared.map(row => [row.id, catalogue(row)])); // NEW
        for (const row of state.adopted) { const latest = shared.filter(source => source.id === row.id).sort((a, b) => b.revision - a.revision)[0]; all.set(row.id, { ...row, withdrawn: latest ? latest.withdrawn : row.withdrawn }); } // CHANGE: withdrawal status updates without silently adopting new product definitions.
        for (const row of state.catalogues) all.set(row.id, row); // NEW
        return [...all.values()]; // NEW
    } // NEW
    /** Project requirements retain their garden identity, but stock pools and supplier packs are consumed only once. */ // NEW
    function purchaseId(supplier, currency, product, project='') { return JSON.stringify([...(project?[project]:[]),supplier, currency, product.sku, product.ref, product.varietyRef, product.unit, product.packQuantity, product.price]); } // NEW
    function bom(input, requirements, shared = [], stock = {}, projectDefaults, delivery) { // NEW
        const state = normalize(input), catalogues = availableCatalogues(state, shared), remainingStock = new Map(), rows = [], groups = new Map(); // NEW
        const pools = state.orders.filter(order => order.status !== 'draft').flatMap(order => order.lines.map(line => ({ line, remaining: order.status === 'cancelled' ? 0 : Math.max(0, line.quantity * line.product.packQuantity - line.received) }))); // NEW
        const sorted = [...requirements].sort((a, b) => String(a.needDate || '9999').localeCompare(String(b.needDate || '9999')) || a.id.localeCompare(b.id)); // NEW
        for (const requirement of sorted) { // NEW
            const required = number(requirement.quantity, 'requirement'), known = own(stock, requirement.stockKey || resource(requirement)); // NEW
            const pool = requirement.stockKey || resource(requirement); // NEW
            if (known && !remainingStock.has(pool)) remainingStock.set(pool, Math.max(0, number(stock[pool], 'stock balance'))); // NEW
            const assigned = requirement.section === 'seeds' ? (requirement.substitute || 0) + (requirement.incoming || 0) : 0;
            const available = Math.min(Math.max(0, required - assigned), known ? remainingStock.get(pool) : number(state.manual[requirement.id] || 0, 'manual availability'));
            if (known) remainingStock.set(pool, remainingStock.get(pool) - available); // NEW
            const coverage = orderCoverage(pools, requirement, Math.max(0, required - assigned - available)), needed = Math.max(0, required - assigned - available - coverage.outstanding); // CHANGE
            const selected = state.overrides[requirement.gardenKey] || projectDefaults || state.defaults; // NEW
            const eligible = catalogues.filter(cat => cat.section === requirement.section && (selected[cat.section] || []).includes(cat.id)).flatMap(cat => cat.items.filter(item => item.ref === requirement.ref && item.varietyRef === String(requirement.varietyRef || '') && item.unit === requirement.unit && (!item.availableFrom || !requirement.needDate || item.availableFrom <= requirement.needDate) && (!item.availableTo || !requirement.needDate || item.availableTo >= requirement.needDate)).map(item => ({ catalogue: cat, product: item }))); // NEW
            if (delivery) {
                for (const option of eligible) {
                    const {product,catalogue}=option;
                    if (product.price==null || !product.packQuantity) continue;
                    const subtotal=Math.ceil(needed/product.packQuantity)*product.price;
                    option.subtotal=subtotal;
                    option.method=globalThis.TrellisFulfillmentCore.options(delivery.farms.get(catalogue.id),delivery.preferences,subtotal,catalogue.currency,{needDate:requirement.needDate})[0];
                }
                eligible.sort((a,b)=>(a.method?.level??1)-(b.method?.level??1) || a.catalogue.currency.localeCompare(b.catalogue.currency) ||
                    (a.method?.total??Infinity)-(b.method?.total??Infinity));
            }
            const mapping = state.mappings[requirement.id] || state.mappings[JSON.stringify([requirement.gardenKey, resource(requirement)])] || state.mappings[resource(requirement)]; // CHANGE: planning selections apply to new plantings while garden overrides remain independent.
            let chosen = mapping && eligible.find(row => row.catalogue.id === mapping.catalogueId && row.product.id === mapping.productId && row.catalogue.revision === mapping.revision); // NEW
            const issue = requirement.issue || (coverage.reconciliation ? 'Inventory reconciliation needed' : known && state.manual[requirement.id] > 0 ? 'Review manual availability against recorded stock' : needed > 0 && !chosen ? 'Choose a supplier product' : chosen && !chosen.product.packQuantity ? 'Pack conversion needed' : ''); // CHANGE
            const row = { ...clone(requirement), required, available, manual: !known, onOrder: coverage.outstanding, needed, issue, eligible, chosen: chosen || null }; // NEW
            rows.push(row); // NEW
            if (!chosen || issue || needed <= 1e-8) continue; // NEW
            const project = delivery?.farms.has(chosen.catalogue.id) ? chosen.catalogue.projectId : '';
            const key = purchaseId(chosen.catalogue.supplier, chosen.catalogue.currency, chosen.product, project); // CHANGE: identical supplier products consolidate even when offered in multiple catalogues.
            const group = groups.get(key) || { id: key, ...(project ? {project}:{}), supplier: chosen.catalogue.supplier, currency: chosen.catalogue.currency, catalogueId: chosen.catalogue.id, product: chosen.product, section: requirement.section, allocations: [], needed: 0 }; // NEW
            group.needed += needed; group.allocations.push({ key: requirement.id, gardenKey: requirement.gardenKey, garden: requirement.garden, quantity: needed }); groups.set(key, group); // NEW
        } // NEW
        const purchases = [...groups.values()].map(group => { const packs = Math.ceil((group.needed - 1e-9) / group.product.packQuantity); return { ...group, packs, excess: Math.max(0, packs * group.product.packQuantity - group.needed), estimate: group.product.price === null ? null : Math.round(packs * group.product.price * 100) / 100 }; }); // NEW
        if (delivery) {
            const suppliers=new Map();
            for(const row of purchases) {
                const key=JSON.stringify([row.project||'',row.supplier,row.currency]);
                if(!suppliers.has(key)) suppliers.set(key,[]);
                suppliers.get(key).push(row);
            }
            for(const lines of suppliers.values()) {
                const first=lines[0], farm=delivery.farms.get(first.catalogueId);
                if (!farm || lines.some(row=>row.estimate===null)) continue;
                first.methods=globalThis.TrellisFulfillmentCore.options(farm,delivery.preferences,lines.reduce((n,row)=>n+row.estimate,0),first.currency);
            }
        }
        return { rows, purchases, unresolved: rows.filter(row => row.issue), totals: purchases.reduce((total, row) => { if (row.estimate !== null) total[row.currency] = Math.round(((total[row.currency] || 0) + row.estimate + (row.methods?.[0]?.fee || 0)) * 100) / 100; return total; }, {}) }; // NEW
    } // NEW
    /** Transplant completion mirrors seed usage, preserving the first historical baseline and reversible corrections. */ // NEW
    function reconcileStarters(input, tasks) { // NEW
        const state = starterStock(input); // NEW
        if (!state.items.length) return state; // NEW: unrelated project saves must not rewrite another owner's empty starter account.
        for (const task of tasks) { // NEW
            const key = stockKey(task), row = state.items.find(item => item.id === key), prior = state.usage[task.id]; // NEW
            if (!row) continue; // NEW
            if (!row.initialized && task.completed && !prior) { state.usage[task.id] = { key, quantity: task.quantity, active: true, baseline: true }; continue; } // CHANGE
            if (prior?.active === !!task.completed && prior.quantity === task.quantity && prior.key === key) continue; // NEW
            if (prior?.active) { const old = state.items.find(item => item.id === prior.key); assert(old, 'Restore the starter stock record before correcting usage.'); old.plants += prior.quantity; } // CHANGE: reversal follows the seed-accounting rule for baselined completions too.
            if (task.completed) { assert(row.plants >= task.quantity, 'Adjust starter stock before completing this transplant.'); row.plants -= task.quantity; } // NEW
            state.usage[task.id] = { key, quantity: task.quantity, active: !!task.completed }; // NEW
        } // NEW
        state.reservations = Object.fromEntries(tasks.filter(task => !task.completed && state.items.some(item => item.id === stockKey(task))).map(task => [task.id, { key: stockKey(task), quantity: task.quantity }])); // NEW
        for (const row of state.items) row.initialized = true; state.initialized = true; return state; // CHANGE
    } // NEW
    /** RFC 4180 delimiter parsing is followed by the same validation used by the product editor. */ // CHANGE
    function parseCsv(source) { // NEW
        assert(typeof source === 'string' && source.length <= 2000000, 'CSV is too large.'); // NEW
        const records = []; let row = [], field = '', quoted = false, closedQuote = false; // CHANGE: a closed quoted field may only be followed by a delimiter or the record end.
        for (let index = 0; index < source.length; index++) { // NEW
            const char = source[index]; // NEW
            if (char === '"') { if (quoted && source[index + 1] === '"') { field += '"'; index++; } else { assert(!closedQuote && (quoted || field === ''), 'Unexpected CSV quote.'); closedQuote = quoted; quoted = !quoted; } } // CHANGE
            else if (!quoted && (char === ',' || char === '\n' || char === '\r')) { row.push(field); field = ''; closedQuote = false; if (char !== ',') { if (char === '\r' && source[index + 1] === '\n') index++; if (row.some(value => value !== '')) records.push(row); row = []; } } // CHANGE
            else { assert(!closedQuote, 'Unexpected text after CSV closing quote.'); field += char; } // CHANGE
        } // NEW
        assert(!quoted, 'CSV has an unclosed quote.'); // NEW
        if (field || row.length) records.push(row.concat(field)); // NEW
        assert(records.length > 0 && records.length <= 2001, 'CSV needs a header and at most 2000 products.'); // NEW
        const headers = records.shift().map(value => value.replace(/^\uFEFF/, '').trim()); // NEW
        assert(new Set(headers).size === headers.length && ['id', 'name', 'sku', 'unit', 'packQuantity'].every(key => headers.includes(key)), 'CSV requires id,name,sku,ref,varietyRef,unit,packQuantity,price headers.'); // NEW
        return records.map((values, index) => { assert(values.length === headers.length, 'CSV column count differs on row ' + (index + 2) + '.'); const value = Object.fromEntries(headers.map((key, n) => [key, values[n]])); return product({ ...value, packQuantity: value.packQuantity === '' ? null : Number(value.packQuantity), price: value.price == null || value.price === '' ? null : Number(value.price) }); }); // NEW
    } // NEW
    function csv(records) { return records.map(row => row.map(value => { const safe = typeof value === 'string' && /^[\s]*[=+@-]/.test(value) ? "'" + value : value; return '"' + String(safe ?? '').replace(/"/g, '""') + '"'; }).join(',')).join('\r\n'); } // CHANGE: supplier text cannot become a spreadsheet formula.
    /** Public CSA summaries intentionally reject quantities and all private production fields. */ // NEW
    function availability(value) { // NEW
        return unique(list(value, 100).map(row => { // NEW
            assert(Object.keys(row).every(key => ['id', 'cropRef', 'name', 'periods'].includes(key)), 'Only crop availability may be public.'); // NEW
            const periods = list(row.periods, 100).map(period => { assert(Object.keys(period).every(key => ['from', 'to'].includes(key)), 'Only availability dates may be public.'); const from = date(period.from), to = date(period.to); assert(from <= to, 'Availability dates are reversed.'); return { from, to }; }); // NEW
            return { id: id(row.id), cropRef: text(row.cropRef, 'crop reference'), name: text(row.name, 'crop name', 120), periods }; // NEW
        })); // NEW
    } // NEW
    function matchSeason(summary, needs) { // NEW
        const matches = []; // NEW
        for (const crop of availability(summary || [])) { // NEW
            const periods = needs.filter(need => need.cropRef === crop.cropRef && need.quantity > 0 && crop.periods.some(period => period.from <= need.to && period.to >= need.from)); // NEW
            if (periods.length) matches.push({ cropRef: crop.cropRef, name: crop.name, periods: periods.length }); // NEW
        } // NEW
        return { matches, score: matches.reduce((sum, row) => sum + row.periods, 0) }; // NEW
    } // NEW
    /** A reviewed availability draft uses offered pickup recipes and preserves pickups where a crop is absent. */ // NEW
    function availabilityFromPickups(pickups, resources, crops = []) { // NEW
        const dates = [...pickups].filter(row => !row.cancelled).sort((a, b) => (a.date || a.plannedDate).localeCompare(b.date || b.plannedDate)), rows = new Map(); // NEW
        dates.forEach((pickup, index) => { // NEW
            const day = date(pickup.date || pickup.plannedDate), present = new Set(); // NEW
            for (const component of pickup.recipe || []) { // NEW
                const reference = resources[component.cropKey]; assert(reference, 'An offered crop needs its accepted resource identity.'); // NEW
                const cropRef = JSON.parse(reference.key)[0], crop = crops.find(row => row.id === component.cropKey); if (present.has(cropRef)) continue; present.add(cropRef); // CHANGE
                const row = rows.get(cropRef) || { id: cropRef, cropRef, name: crop?.plant || crop?.plantName || crop?.name || cropRef, periods: [], previous: -2 }; // NEW
                if (row.previous === index - 1) row.periods.at(-1).to = day; else row.periods.push({ from: day, to: day }); // NEW
                row.previous = index; rows.set(cropRef, row); // NEW
            } // NEW
        }); // NEW
        return availability([...rows.values()].map(({ previous, ...row }) => row)); // NEW
    } // NEW
    root.TrellisProcurementCore = Object.freeze({ SECTIONS, id, number, date, resource, stockKey, material, product, catalogue, selections, starterStock, empty, normalize, publication, validatePublication, projectView, edit, purchaseId, bom, availableCatalogues, reconcileStarters, parseCsv, csv, availability, availabilityFromPickups, matchSeason }); // CHANGE
})(typeof globalThis !== 'undefined' ? globalThis : window); // NEW

