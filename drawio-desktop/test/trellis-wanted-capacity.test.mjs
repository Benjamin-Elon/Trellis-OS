import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import { prepareWantedCapacity } from '../src/main/trellis-wanted-capacity.js'; // CHANGE
import '../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Exchange_Core.js'; // CHANGE

test('wanted suggestions count distinct project-owner pools and prefer the largest matching suppliers', () => { // CHANGE
    const want = { owner: 'requester', cropRef: 'basil', varietyRef: 'purple', seeds: 19 }; // CHANGE
    const offer = (id, owner, project, seeds, varietyRef = 'purple') => ({ id, owner, garden: { diagramId: project }, cropRef: 'basil', varietyRef, seeds, terms: { kind: 'sale', price: { amount: 0 } } }); // CHANGE
    const rows = [offer('a-main', 'alice', 'one', 12), offer('a-alt', 'alice', 'one', 11), offer('b', 'bob', 'two', 8), offer('c', 'carol', 'three', 30, 'green'), offer('mine', 'requester', 'mine', 25)]; // CHANGE
    const plan = globalThis.TrellisExchangeCore.suggestSuppliers(want, rows); // CHANGE
    assert.deepEqual(plan.allocations.map(({ offer, seeds }) => [offer.id, seeds]), [['a-main', 12], ['b', 7]]); // CHANGE
    assert.equal(plan.remaining, 0); // CHANGE
    assert.equal(globalThis.TrellisExchangeCore.suggestSuppliers(want, [...rows, offer('d', 'dan', 'four', 20)]).allocations[0].offer.id, 'd'); // CHANGE
}); // CHANGE

test('one accepted wanted head counts pending holds, closure releases and irreversible fulfillment', async () => { // CHANGE
    const garden = { diagramId: 'requesting-project', pageId: '', gardenId: 'receiving' }, want = { owner: 'requester', id: 'wanted-basil', garden, cropRef: 'basil', varietyRef: 'purple', seeds: 10 }; // CHANGE
    const state = { epoch: 1, sequence: 1, headHash: 'parent', exchangeRecords: {} }; // CHANGE
    const vault = { load: async () => ({}), sealHead: async value => ({ encryptedTestValue: structuredClone(value) }), openAcceptedHead: async head => structuredClone(head.encryptedTestValue) }; // CHANGE
    const line = seeds => ({ to: garden, cropRef: want.cropRef, varietyRef: want.varietyRef, seeds }); // CHANGE
    const first = { id: 'first', lines: [line(4), line(3)], status: 'delivered', handovers: [] }, second = { id: 'second', lines: [line(4)], status: 'delivered', handovers: [] }; // CHANGE
    const prepare = (trade, listing = want) => prepareWantedCapacity({ state, requestHash: 'request', trade, want: listing, garden, vault }); // CHANGE
    const accept = head => { state.exchangeRecords[head.id] = head; state.sequence++; return head.encryptedTestValue; }; // CHANGE
    assert.deepEqual(accept(await prepare(first)).active, { first: { quantity: 7, status: 'pending' } }); // CHANGE
    assert.equal(await prepare(first), null); // CHANGE
    await assert.rejects(prepare(second), { code: 'EXCHANGE_WANTED_CAPACITY' }); // CHANGE
    await assert.rejects(prepare(second, { ...want, seeds: 20 }), { code: 'EXCHANGE_WANTED_CAPACITY' }); // CHANGE: stale or reissued terms cannot expand the accepted cap.
    assert.deepEqual(accept(await prepare({ ...first, status: 'accepted' })).active, { first: { quantity: 7, status: 'accepted' } }); // CHANGE
    const closed = { ...first, status: 'closed-partial', handovers: [0] }; // CHANGE
    assert.deepEqual(accept(await prepare(closed)), { version: 1, owner: want.owner, wantId: want.id, limit: 10, fulfilled: 4, active: {} }); // CHANGE
    assert.equal(await prepare(closed), null); // CHANGE
    assert.equal(accept(await prepare(second)).fulfilled, 4); // CHANGE
    await assert.rejects(prepare({ ...second, id: 'third', lines: [line(3)] }), { code: 'EXCHANGE_WANTED_CAPACITY' }); // CHANGE
    assert.deepEqual(accept(await prepare({ ...second, status: 'cancelled' })).active, {}); // CHANGE
}); // CHANGE
