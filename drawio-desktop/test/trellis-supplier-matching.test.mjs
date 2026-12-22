import test from 'node:test';
import assert from 'node:assert/strict';
import '../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Procurement_Core.js';
import '../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Fulfillment_Core.js';
import '../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Supplier_Matching_Core.js';

const P = globalThis.TrellisProcurementCore, F = globalThis.TrellisFulfillmentCore;
const now = Date.parse('2027-01-01T12:00Z');
const location = { country: 'US', name: 'Farm', latitude: 41, longitude: -75 };
const preferences = { ...F.receiving(), location };
const ship = (fee = 0, over = null) => F.policy({ ...F.empty(), revision: 1, ship: true,
    groups: [{ codes: ['US'], rate: 'flat', fee, over }] });
function product(ref, packQuantity, price, unit = 'each', changes = {}) {
    const id = ref + '-' + packQuantity;
    return { id, sku: id, name: ref, ref, unit, packQuantity, price, ...changes };
}
function catalogue(supplier, items, section = 'irrigation', changes = {}) {
    return P.catalogue({ id: supplier + section, name: supplier, supplier, owner: 'alice', projectId: 'garden', section,
        currency: 'USD', revision: 1, items, ...changes });
}
function need(ref, quantity, garden = 'north', unit = 'each', extra = {}) {
    return { ref, id: garden + '-' + ref, name: ref, garden, gardenKey: garden, quantity, unit,
        section: unit === 'plant' ? 'starters' : unit === 'seed' ? 'seeds' : 'irrigation', ...extra };
}
function run(catalogues, requirements, options = {}) {
    const state = P.empty();
    state.catalogues = catalogues;
    for (const cat of catalogues) state.defaults[cat.section].push(cat.id);
    Object.assign(state, options.state);
    const bom = P.bom(state, requirements, [], options.stock);
    const rows = bom.rows.map(row => ({ ...row, enabled: (state.overrides[row.gardenKey] || state.defaults)[row.section] }));
    return globalThis.TrellisSupplierMatchingCore.match({ rows, catalogues, currency: 'USD', rates: new Map(),
        farms: new Map(catalogues.map(c => [c.id, ship()])), savedIds: new Set(catalogues.map(c => c.id)),
        preferences, now, today: '2027-01-01', ...options });
}

test('aggregate tubing across gardens, combine different fitting packs, and allocate once after stock', () => {
    const cat = catalogue('A', [product('tee', 10, 6), product('tee', 5, 4), product('pipe', 25, 32, 'm')]);
    const req = [need('tee', 7), need('tee', 9, 'south'), need('pipe', 12, 'north', 'm'), need('pipe', 9, 'south', 'm')];
    const result = run([cat], req, { stock: { [P.resource(req[0])]: 1 } });
    const best = result.groups[0].choices[0], lines = best.orders[0].lines;
    assert.equal(best.mode, 'both');
    assert.equal(best.total, 42);
    assert.equal(best.covered, 4);
    assert.deepEqual(lines.map(l => [l.product.id, l.packs, l.excess]), [['pipe-25', 1, 4], ['tee-10', 1, 0], ['tee-5', 1, 0]]);
    for (const r of req) {
        const allocated = lines.flatMap(l => l.allocations).filter(a => a.key === r.id);
        assert.equal(allocated.reduce((sum,a) => sum+a.quantity, 0), r.quantity - Number(r.id === 'north-tee'));
    }
    assert.equal(result.limited, false);
});

test('a flexible garden can use the remaining fittings in a locked garden’s pack', () => {
    const cat = catalogue('A', [product('tee', 10, 6), product('tee', 5, 4)]);
    const req = [need('tee', 3), need('tee', 12, 'south')];
    const state = { mappings: { [req[0].id]: { catalogueId: cat.id, productId: 'tee-10', revision: 1 } } };
    const best = run([cat], req, { state }).groups[0].choices[0];
    assert.equal(best.total, 10);
    const lines = best.orders[0].lines;
    assert.deepEqual(lines.map(l => [l.product.id, l.packs, l.excess]), [['tee-10',1,0],['tee-5',1,0]]);
    assert.deepEqual(lines[0].allocations.map(a => [a.gardenKey, a.quantity]), [['north', 3], ['south', 7]]);
});

test('compare supplier count against price with one shipping fee across all three sections', () => {
    const cats = [catalogue('A', [product('pipe', 25, 10, 'm')]),
        catalogue('A', [product('corn', 100, 5, 'seed')], 'seeds'),
        catalogue('A', [product('herb', 12, 20, 'plant')], 'starters'),
        catalogue('B', [product('herb', 6, 3, 'plant')], 'starters')];
    const rows = [need('pipe', 21, 'north', 'm'), need('corn', 180, 'west', 'seed', { incoming: 50, substitute: 30 }), need('herb', 10, 'north', 'plant')];
    const farms = new Map(cats.map(c => [c.id, c.supplier === 'A' ? ship(5, 30) : ship(3)]));
    const choices = run(cats, rows, { farms }).groups[0].choices;
    assert.deepEqual(choices.map(c => [c.mode, c.suppliers, c.products, c.fee, c.total]), [
        ['fewest', 1, 35, 0, 35], ['lowest', 2, 21, 8, 29]]);
    assert.equal(choices[0].orders.length, 1);
    farms.set('Bstarters', ship(12));
    assert.equal(run(cats, rows, { farms }).groups[0].choices[0].mode, 'both');
});

test('honor enabled sources, locks, withdrawals, exact materials, units, dates and unresolved inventory', () => {
    const cats = [catalogue('A', [product('tee', 10, 10)]), catalogue('B', [product('tee', 10, 2)]),
        catalogue('C', [product('tee', 10, 1)], 'irrigation', { withdrawn: true }),
        catalogue('D', [product('tee', 10, 0, 'm'), product('tee', 11, 0, 'each', { availableTo: '2026-12-31' }),
            product('tee', 12, 0, 'each', { availableFrom: '2027-03-01' }), product('tee', 13, null),
            product('tee', null, 0), product('other', 1, 0, 'each', { name: 'tee' })]),
        catalogue('E', [product('tomato', 10, 1, 'seed', { varietyRef: 'red' })], 'seeds')];
    const requirements = [need('tee', 3), need('cap', 2, 'west', 'each', { issue: 'Reconcile stock' }),
        need('tomato', 3, 'north', 'seed', { varietyRef: 'yellow' })];
    const mapping = { catalogueId: 'Airrigation', revision: 1, productId: 'tee-10' };
    const state = { mappings: { [P.resource(requirements[0])]: mapping },
        overrides: { north: { irrigation: ['Airrigation', 'Cirrigation', 'Dirrigation'], seeds: ['Eseeds'] } } };
    const locked = run(cats, requirements, { state, wider: true });
    assert.equal(locked.groups[0].choices[0].total, 10);
    assert.deepEqual(locked.groups[0].unresolved.map(r => r.id).sort(), ['north-tomato', 'west-cap']);
    assert.equal(run(cats, requirements, { state, unlock: true }).groups[0].choices[0].total, 10);
    assert.equal(run(cats, requirements, { state, unlock: true, wider: true }).groups[0].choices[0].total, 2);
    mapping.revision = 2;
    assert.equal(run(cats, requirements, { state, wider: true }).groups.length, 0);
});

test('separate unknown fees and original currencies, applying exchange rates only to comparisons', () => {
    const cats = [catalogue('A', [product('tee', 5, 7)]), catalogue('B', [product('tee', 5, 1)]),
        catalogue('C', [product('tee', 5, 4)], 'irrigation', { currency: 'CAD' }),
        catalogue('D', [product('tee', 5, 20)], 'irrigation', { currency: 'EUR' })];
    const farms = new Map([['Airrigation', ship(1)], ['Cirrigation', { ...ship(1), currency: 'CAD' }]]);
    const rates = new Map([['CAD', { amount: 0.8, date: '2026-12-30', stale: true }]]);
    const { groups } = run(cats, [need('tee', 1)], { farms, rates });
    assert.deepEqual(groups.map(g => [g.currency, g.productsOnly, g.choices[0].total]), [['USD', false, 4], ['USD', true, 1], ['EUR', true, 20]]);
    assert.equal(groups[0].choices[0].orders[0].fulfillment.total, 5);
    assert.equal(groups[0].choices[0].orders[0].currency, 'CAD');
    assert.equal(groups[1].choices[0].fee, null);
});

test('lead with complete coverage but never compare partial confirmed totals to products-only estimates', () => {
    const a = catalogue('A', [product('tee', 10, 5), product('tee', 6, 5)]);
    const b = catalogue('B', [product('hose', 20, 4, 'm')]);
    const req = [need('tee', 6), need('hose', 12, 'south', 'm'), need('missing', 0, 'west', 'm', { issue: 'Measure the route' })];
    const result = run([a, b], req, { farms: new Map([[a.id, ship(2)]]) });
    assert.deepEqual(result.groups.map(g => [g.productsOnly, g.choices[0].covered, g.choices[0].total]), [[true, 2, 9], [false, 1, 7]]);
    assert.equal(result.groups[0].unresolved[0].reason, 'Measure the route');
    assert.equal(result.groups[1].choices[0].orders[0].lines[0].excess, 0);
});

test('delivery minimum and pickup range use the whole order and buyer preferences', () => {
    const cat = catalogue('Farm', [product('a', 5, 6), product('b', 5, 7)]);
    const delivery = { ...F.empty(), area: 'Farm', revision: 1, center: location, delivery: true, minimum: 12, fee: 2 };
    const farms = new Map([[cat.id, delivery]]);
    assert.equal(run([cat], [need('a', 1)], { farms }).groups.length, 0);
    const req = [need('a', 1), need('b', 2)];
    assert.equal(run([cat], req, { farms }).groups[0].choices[0].total, 15);
    farms.set(cat.id, { ...delivery, pickup: true });
    assert.equal(run([cat], req, { farms }).groups[0].choices[0].total, 13);
    assert.equal(run([cat], req, { farms, preferences: { ...preferences, location: { ...location, latitude: 48 } } }).groups.length, 0);
});

test('tiny baskets agree with exhaustive whole-pack and supplier choices', () => {
    const cats = ['A','B','C'].map((supplier, i) => catalogue(supplier, [
        product('a', 4, 3+i), product('a', 7, 6-i), product('b', 3, 5-i), product('b', 5, 4+i)
    ]));
    for (let n = 1; n <= 15; n++) {
        const totals = [];
        for (const a of cats) for (const b of cats) {
            for (let x = 0; x <= Math.ceil(n/4); x++) for (let y = 0; y <= Math.ceil((16-n)/3); y++) {
                const sum = x*a.items[0].price + Math.max(0,Math.ceil((n-x*4)/7))*a.items[1].price +
                    y*b.items[2].price + Math.max(0, Math.ceil((16-n-y*3)/5))*b.items[3].price;
                totals.push({ sum, same: a === b });
            }
        }
        const { groups, limited } = run(cats, [need('a',n),need('b',16-n)]);
        assert.equal(limited, false);
        assert.equal(groups[0].choices[0].total, Math.min(...totals.filter(t=>t.same).map(t=>t.sum)));
        assert.equal(groups[0].choices.at(-1).total, Math.min(...totals.map(t=>t.sum)));
    }
});

test('large catalogues stay bounded, deterministic, and report an estimated result', { timeout: 5000 }, () => {
    const refs = Array.from({ length: 50 }, (_,i) => 'fitting-' + i);
    const cats = Array.from({ length: 5 }, (_,i) => catalogue('shop-' + i,
        refs.flatMap(ref => Array.from({ length: 40 }, (_,j) => product(ref, 1+j, 1+j+i)))));
    const rows = refs.map(ref => need(ref, 12345));
    const result = run(cats, rows);
    assert.ok(result.limited);
    assert.equal(result.groups[0].choices[0].covered, rows.length);
    assert.deepEqual(run(cats.reverse(), rows), result);
});
