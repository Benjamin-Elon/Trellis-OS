/** Resolve supplier terms locally. The renderer can select a reviewed result,
 * but supplies no order lines, prices, allocations or catalogue snapshots. */
import { Worker } from 'node:worker_threads';
import { canonical, digest } from './trellis-share-protocol.js';
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Procurement_Core.js';

const P = globalThis.TrellisProcurementCore;
function search(input) {
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./trellis-supplier-worker.js', import.meta.url), {
            workerData: input, execArgv: [], resourceLimits: { maxOldGenerationSizeMb: 256 }
        });
        const timer = setTimeout(() => {
            reject(Error('Supplier search timed out. Try fewer catalogues.'));
            void worker.terminate();
        }, 30000);
        let result;
        worker.once('message', value => { result = value; });
        worker.once('error', reject);
        worker.once('exit', code => {
            clearTimeout(timer);
            if (code === 0 && result) resolve(result);
            else reject(Error('Supplier search closed before returning a comparison.'));
        });
    });
}

async function discover(communities, page, check, sources, farms, warnings) {
    let directory;
    try { directory = await communities.list({ scope: 'accessible' }); }
    catch { check(); warnings.push('Community catalogues are unavailable. Showing project and adopted catalogues.'); return; }
    check();
    const seen = new Set();
    for (const community of directory.communities || []) {
        if (seen.has(community.id)) continue;
        seen.add(community.id);
        const cursors = new Set();
        let cursor;
        try {
            do {
                const result = await page({ communityId: community.id, cursor });
                check();
                for (const cat of result.catalogues) {
                    const existing = sources.get(cat.id);
                    // Keep the reviewed revision of an adopted catalogue. A
                    // withdrawal must still take effect during a wider search.
                    if (existing) {
                        if (existing.owner === cat.owner && existing.projectId === cat.projectId &&
                            existing.communityId === community.id && cat.withdrawn) existing.withdrawn = true;
                        continue;
                    }
                    if (cat.withdrawn) continue;
                    sources.set(cat.id, cat);
                    if (result.farms[cat.id]) farms.set(cat.id, result.farms[cat.id]);
                }
                cursor = result.next;
                if (cursor && cursors.has(JSON.stringify(cursor))) throw Error('Repeated directory page.');
                if (cursor) cursors.add(JSON.stringify(cursor));
            } while (cursor);
        } catch {
            check();
            warnings.push('Some catalogues could not be checked in ' + (community.name || community.id) + '.');
        }
    }
}

export function createSupplierMatching({ session, assertSession, read, page, communities, library, rates, writeWorkspace }) {
    async function compare(snapshot, delivery, options, check) {
        const { state, shared, revision, owner, bom } = snapshot;
        const { farms, preferences } = delivery, warnings = [...snapshot.warnings];
        const sources = new Map(P.availableCatalogues(state, [...shared.catalogues, ...(shared.defaultsCatalogues || [])])
            .map(cat => [cat.id, { ...cat }]));
        for (const cat of shared.catalogues) {
            const source = sources.get(cat.id);
            if (!source) continue;
            if (cat.withdrawn) source.withdrawn = true;
            // Pinned versions remain available for manual purchasing. Automatic
            // recommendations require a current, explicitly reviewed version.
            else if (cat.revision !== source.revision || cat.owner !== source.owner || cat.projectId !== source.projectId) {
                delivery.unverified.add(cat.id);
                warnings.push('Review the current version of ' + cat.name + ' in Catalogues before matching.');
            }
        }
        if (options.wider) await discover(communities, page, check, sources, farms, warnings);
        const rows = bom.rows.filter(row => row.needed > 1e-8 || row.blocker).map(row => {
            const { id, garden, gardenKey, name, section, ref, varietyRef, unit, needDate, needed, mapping, blocker } = row;
            const enabled = (state.overrides[gardenKey] || shared.defaults)[section];
            return { id, garden, gardenKey, name, section, ref, varietyRef, ...(row.variant ? {variant:row.variant} : {}), unit, needDate, needed, mapping, enabled,
                blocker: blocker || (section === 'seeds' && delivery.seedIssue) || '' };
        });
        const selected = new Set(rows.flatMap(r => r.enabled));
        const needs = new Set(rows.map(P.resource));
        const catalogues = [];
        for (const cat of sources.values()) {
            if (cat.withdrawn || delivery.unverified.has(cat.id) || !options.wider && !selected.has(cat.id)) continue;
            const items = cat.items.filter(item => item.ref && needs.has(P.resource({ ...item, section: cat.section })));
            if (items.length) catalogues.push({ ...cat, items });
        }
        const currency = (await library.getCurrencyPreference?.())?.currency || '';
        check();
        const conversions = new Map();
        for (const base of new Set(catalogues.map(c => c.currency))) {
            if (!currency || currency === base || !rates) continue;
            try {
                const rate = await rates.estimate({ base, quote: currency, amount: 1 });
                if (rate?.amount > 0 && Number.isFinite(rate.amount) && !rate.unavailable) {
                    conversions.set(base, { amount: rate.amount, date: rate.date || '', stale: !!rate.stale });
                }
            } catch { /* Compare in the original currency. */ }
            check();
        }
        const now = Date.now(), today = new Date(now - new Date(now).getTimezoneOffset()*60000).toISOString().slice(0,10);
        const result = await search({ ...options, rows, catalogues, farms, preferences, currency, rates: conversions, now, today,
            savedIds: new Set([...state.catalogues, ...state.adopted].map(c => c.id)) });
        check();
        for (const group of result.groups) for (const choice of group.choices) {
            const revisions = choice.reviews.map(({ id }) => digest(canonical(sources.get(id))));
            choice.id = digest(canonical({ owner, revision, options, currency: group.currency, productsOnly: group.productsOnly,
                choice, revisions, unresolved: group.unresolved }));
        }
        return { result: { ...result, revision, warnings, currency, ...options }, sources };
    }

    const settings = input => ({ wider: input.wider === true, unlock: input.unlock === true });
    async function procurementMatches(input) {
        const login = await session(), check = () => assertSession(login), delivery = {};
        const snapshot = await read(input, undefined, delivery);
        check();
        return (await compare(snapshot, delivery, settings(input), check)).result;
    }

    async function createDrafts(input) {
        const login = await session(), check = () => assertSession(login), delivery = {};
        const snapshot = await read(input, undefined, delivery);
        check();
        const { data, baseRevision, year } = input, options = settings(data);
        if (!/^[a-f0-9]{64}$/.test(data.basketId) || !Array.isArray(data.reviewed)) throw Error('Review a supplier basket first.');
        // Bind every draft identity to the original review. A lost response can
        // be retried even if the catalogue or a draft has since been edited.
        const prefix = 'matched-' + digest(canonical([snapshot.owner, year, baseRevision, options, data.basketId, data.reviewed])) + '-';
        if (snapshot.state.orders.some(order => order.id === prefix + '0')) return { state: 'accepted', existing: true };
        const stale = 'Purchasing or supplier terms changed. Refresh and review the supplier matches again.';
        if (snapshot.revision !== baseRevision) throw Error(stale);
        const { result, sources } = await compare(snapshot, delivery, options, check);
        const basket = result.groups.flatMap(g => g.choices).find(b => b.id === data.basketId);
        if (!basket) throw Error(stale);
        const expected = basket.reviews.map(({ id, revision }) => ({ id, revision }));
        if (canonical(data.reviewed) !== canonical(expected)) throw Error('Review and approve the new catalogue versions first.');
        const orders = basket.orders.map((order, i) => ({
            id: prefix + i, baseRevision, supplier: order.supplier, project: order.project, currency: order.currency,
            ...(order.fulfillment ? { fulfillment: order.fulfillment } : {}),
            lines: order.lines.map((line, j) => ({
                id: 'line-' + j, catalogueId: line.catalogueId, section: line.section, product: line.product,
                quantity: line.packs, allocations: line.allocations.map(({ key, gardenKey, quantity }) => ({ key, gardenKey, quantity }))
            }))
        }));
        check();
        return writeWorkspace(input, { kind: 'procurement', action: 'orders.match', data: {
            orders, adoptions: expected.map(({ id }) => sources.get(id))
        } }, login);
    }
    return { procurementMatches, createDrafts };
}
