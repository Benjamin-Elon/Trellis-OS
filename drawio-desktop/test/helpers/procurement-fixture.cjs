/** Disclosed service fixture for renderer tests; accounting is exercised separately through native accepted stores. */ // NEW
function installProcurementFixture(window) { // NEW
    const P = window.TrellisProcurementCore, scope = { projectId: 'diagram', ownerIdentityId: 'alice' }; // NEW
    let state = P.empty(), revision = 0; // NEW
    const catalogue = P.catalogue({ id: 'oakwood-seeds', owner: 'alice', projectId: 'diagram', name: 'Oakwood Seed Co. · Spring 2027', supplier: 'Oakwood Seed Co.', section: 'seeds', currency: 'USD', revision: 1, scope: 'community', items: [{ id: 'carrot', name: 'Carrot · Nantes', sku: 'CAR-NAN-100', ref: 'carrot', unit: 'seed', packQuantity: 100, price: 3.5 }, { id: 'tomato', name: 'Tomato · Black Krim', sku: 'TOM-BK-50', ref: 'tomato', unit: 'seed', packQuantity: 50, price: 4 }] }); // NEW
    state.catalogues = [catalogue]; state.defaults.seeds = [catalogue.id]; // NEW
    const requirements = [{ id: 'north-carrot', gardenKey: 'north', garden: 'North Garden', section: 'seeds', name: 'Carrot · Nantes', ref: 'carrot', varietyRef: '', quantity: 60, unit: 'seed', needDate: '2027-06-01' }, { id: 'kitchen-carrot', gardenKey: 'kitchen', garden: 'Kitchen Garden', section: 'seeds', name: 'Carrot · Nantes', ref: 'carrot', varietyRef: '', quantity: 40, unit: 'seed', needDate: '2027-06-01' }, { id: 'north-tomato', gardenKey: 'north', garden: 'North Garden', section: 'seeds', name: 'Tomato · Black Krim', ref: 'tomato', varietyRef: '', quantity: 120, unit: 'seed', needDate: '2027-06-01' }, { id: 'kitchen-starters', gardenKey: 'kitchen', garden: 'Kitchen Garden', section: 'starters', name: 'Lettuce · Little Gem', ref: 'lettuce', varietyRef: '', quantity: 40, unit: 'plant', needDate: '2027-06-01' }]; // NEW
    state.mappings[P.resource(requirements[0])] = { catalogueId: catalogue.id, productId: 'carrot', revision: 1 }; // NEW
    state.mappings[P.resource(requirements[2])] = { catalogueId: catalogue.id, productId: 'tomato', revision: 1 }; // NEW
    const calls = [];
    let seeds = window.TrellisSeedsCore.normalize({ version: 1, initialized: true, items: [{ cropRef:'tomato', seeds:20 }] });
    const entries = [...new Set(requirements.map(row => row.ref))];
    const refs = [{ current:'fixture', manifests:{ fixture:{ heads:Object.fromEntries(entries.map(id => [id, id])) } },
        bindings:Object.fromEntries(entries.map(id => [id, { table:'Plants' }])) }]; // NEW
    const gardens = [{ diagramId: 'diagram', pageId: 'north', gardenId: 'garden', name: 'Oakwood Gardens / North Garden', canTrade: true, canManageCsa: true, canPublishCsa: true }]; // NEW
    const needs = [{ cropRef: 'carrot', from: '2027-07-01', to: '2027-07-07', quantity: 2 }, { cropRef: 'lettuce', from: '2027-06-10', to: '2027-06-16', quantity: 1 }]; // NEW
    const snapshot = () => {
        const stock = P.balances({ seeds, procurement:state });
        return { owner: scope, onHand:stock, revision: 'revision-' + revision, state: structuredClone(state), gardens: [{ key: 'north', name: 'North Garden' }, { key: 'kitchen', name: 'Kitchen Garden' }], requirements, stock, warnings: [], shared: { catalogues: state.catalogues, defaults: state.defaults }, bom: P.bom(state, requirements, state.catalogues, stock), needs }; }; // NEW
    window.trellisInventories.list = async () => ({ gardens, inventories: [{ diagramId: 'diagram', ownerIdentityId: 'alice', name: 'Oakwood Gardens / My inventory' }] }); // NEW
    window.trellisInventories.procurementRead = async input => { calls.push({ method: 'read', input }); return snapshot(); }; // NEW
    const starters = (id, supplier, price) => P.catalogue({ ...catalogue, id, supplier, name: supplier + ' · Starter trays', section: 'starters',
        items: [{ id: 'lettuce-tray', sku: 'LG-20', name: 'Lettuce · Little Gem', ref: 'lettuce', unit: 'plant', packQuantity: 20, price }] });
    const extra = [starters('oak-trays', catalogue.supplier, 18), starters('elm-trays', 'Elm Nursery', 10)];
    const compare = ({ wider, unlock }) => {
        const F = window.TrellisFulfillmentCore, all = [...state.catalogues, ...extra];
        const farm = { ...F.empty(), revision: 1, ship: true, groups: [{ codes: ['US'], rate: 'flat', fee: 4, over: 30 }] };
        const result = window.TrellisSupplierMatchingCore.match({
            rows: snapshot().bom.rows.map(row => ({ ...row, enabled: state.defaults[row.section] })),
            catalogues: all, savedIds: new Set(state.catalogues.map(c => c.id)), currency: 'USD', rates: new Map(), wider, unlock,
            farms: new Map(all.map(c => [c.id, farm])), preferences: { ...F.receiving(), location: { country: 'US' } },
            now: Date.parse('2027-01-01'), today: '2027-01-01'
        });
        result.groups.forEach(g => g.choices.forEach(c => c.id = c.mode));
        return { ...result, revision: snapshot().revision, currency: 'USD' };
    };
    if (window.TrellisSupplierMatchingCore) window.trellisInventories.procurementMatches = async input => {
        calls.push({ method: 'matches', input });
        return compare(input);
    };
    window.trellisInventories.procurementCommand = async input => { // NEW
        calls.push(input); if (input.baseRevision !== 'revision-' + revision) throw new Error('Purchasing changed.'); // NEW
        let data = input.data; // NEW
        if (input.action === 'orders.match') {
            const basket = compare(data).groups[0].choices.find(c => c.id === data.basketId);
            data = { adoptions: extra.filter(cat => input.data.reviewed.some(item => item.id === cat.id)), orders: basket.orders.map((order, i) => ({
                ...order, id: 'fixture-' + i, lines: order.lines.map((line, j) => ({ ...line, id: 'line-' + j, quantity: line.packs }))
            })) };
        }
        if (input.action === 'order.create') { // NEW
            const rows = snapshot().bom.purchases.filter(row => data.purchaseIds.includes(row.id)); // NEW
            data = { id: data.id, supplier: rows[0].supplier, currency: rows[0].currency, lines: rows.map((row, index) => ({ id: 'line-' + index, catalogueId: row.catalogueId, product: row.product, section: row.section, quantity: row.packs, allocations: row.allocations.map(({ key, gardenKey, quantity }) => ({ key, gardenKey, quantity })) })) }; // NEW
        } // NEW
        if (['order.receive', 'order.correctReceipt', 'stock.set'].includes(input.action)) {
            const next = structuredClone({ seeds, procurement:state });
            P.applyStock(next, input, refs);
            state = next.procurement; seeds = next.seeds;
        } else state = P.edit(state, { action: input.action, data }, scope);
        revision++; return { state: 'accepted' }; // NEW
    }; // NEW
    window.trellisInventories.procurementCatalogues = async () => ({ catalogues: [] }); // NEW
    window.trellisInventories.procurementPublish = async () => ({ state: 'accepted' }); // NEW
    const originalList = window.trellisExchange.csaList; // NEW
    window.trellisExchange.csaList = async input => { // NEW
        const result = await originalList(input); // NEW
        return { ...result, offers: result.offers.map(offer => ({ ...offer, start: '2027-06-01', end: '2027-09-30', cropAvailability: [ // NEW
            { id: 'lettuce', cropRef: 'lettuce', name: 'Lettuce', periods: [{ from: '2027-06-01', to: '2027-07-15' }, { from: '2027-08-15', to: '2027-09-30' }] }, // NEW
            { id: 'carrot', cropRef: 'carrot', name: 'Carrots', periods: [{ from: '2027-06-15', to: '2027-07-31' }, { from: '2027-08-21', to: '2027-09-25' }] }, // NEW
            { id: 'peas', cropRef: 'peas', name: 'Peas', periods: [{ from: '2027-06-01', to: '2027-07-14' }] }, // NEW
            { id: 'tomatoes', cropRef: 'tomato', name: 'Tomatoes', periods: [{ from: '2027-07-10', to: '2027-09-15' }] } // NEW
        ], pickupDates: ['2027-06-05', '2027-06-12', '2027-06-19', '2027-07-03', '2027-08-21', '2027-09-25'].map(date => ({ id: 'pickup-' + date, date })) })) }; // NEW
    }; // NEW
    const fixture = { calls, snapshot, setState(value) { state = P.normalize(value); revision++; } }; // NEW
    window.procurementFixture = fixture; return fixture; // NEW
} // NEW
module.exports = { installProcurementFixture }; // NEW

