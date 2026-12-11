/** Project pause policy runs through the production Exchange coordinator and activity index. */ // CHANGE
import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import { createExchangeCoordinator } from '../src/main/trellis-exchange-coordinator.js'; // CHANGE

/** Two independent project authorities expose deterministic verified summaries and native pause reasons. */ // CHANGE
function fixture(t) { // CHANGE
    let time = 1000; t.mock.method(Date, 'now', () => time); // CHANGE
    const session = { identityId: 'member', generation: 1 }; // CHANGE
    const sources = ['a', 'b'].map(id => ({ id, paused: false, allowed: true, listed: true, reads: 0, unread: id === 'a' ? 1 : 0, error: null })); // CHANGE
    const inventories = { // CHANGE
        list: async () => ({ gardens: sources.filter(source => source.listed).map(source => ({ diagramId: source.id, pageId: '', gardenId: 'garden', canTrade: true, name: source.id })), errors: [] }), // CHANGE
        privateRoutes: async ({ garden, activityOnly }) => { // CHANGE
            const source = sources.find(item => item.id === garden.diagramId); // CHANGE
            if (source.error) throw source.error; if (!source.allowed) return { routes: [] }; // CHANGE
            if (source.paused && !activityOnly) throw Object.assign(Error('Sharing is paused.'), { code: 'EXCHANGE_OFFLINE' }); // CHANGE
            return { routes: [{ agreementId: source.agreementId || source.id }], ...(source.paused ? { availabilityReason: 'sharing-paused' } : {}) }; // CHANGE
        }, // CHANGE
        privateRequest: async () => { throw Error('Activity must not submit business operations.'); }, // CHANGE
        activityRow: async ({ garden, route }) => { // CHANGE
            const source = sources.find(item => item.id === garden.diagramId); source.reads++; // CHANGE
            assert.equal(source.paused, false, 'a paused source must not perform fresh intake'); // CHANGE
            return { row: { id: route.agreementId, type: 'trade', at: time, unread: source.unread }, expires: time + 15000, authorized: () => source.allowed && source.listed, isPaused: () => source.paused }; // CHANGE
        } // CHANGE
    }; // CHANGE
    const csa = { supported: () => true, refreshActivity: async () => {}, activityEntries: () => [], activityComplete: () => csa.complete, complete: true }; // CHANGE
    const communities = { onStatus: () => () => {} }; // CHANGE
    const coordinator = createExchangeCoordinator({ identities: { session: () => session, requireSession: async () => {} }, inventories, communities, csa, preferences: () => ({ desktop: false }) }); // CHANGE
    return { sources, session, csa, coordinator, advance: ms => { time += ms; }, page: () => coordinator.readInbox({ session }), refresh: () => coordinator.refreshActivity(session) }; // CHANGE
} // CHANGE

test('one paused project retains expired known activity while another project continues refreshing', async t => { // CHANGE
    const f = fixture(t), [a, b] = f.sources; await f.refresh(); assert.equal((await f.page()).unread, 1); // CHANGE
    a.paused = true; b.unread = 1; f.advance(16000); // CHANGE
    assert.ok((await f.page()).rows.some(row => row.id === 'a'), 'pause alone must retain an expired verified row'); // CHANGE
    await f.refresh(); const page = await f.page(); // CHANGE
    assert.equal(page.complete, true); assert.equal(page.unread, 2); assert.equal(a.reads, 1); assert.equal(b.reads, 2); assert.equal(a.paused, true); // CHANGE
    a.paused = false; a.unread = 0; await f.refresh(); // CHANGE
    assert.equal((await f.page()).complete, true); assert.equal((await f.page()).unread, 1); assert.equal(a.reads, 2); // CHANGE
}); // CHANGE

test('a paused project without a verified cache invents neither rows nor a failure', async t => { // CHANGE
    const f = fixture(t), [a] = f.sources; a.paused = true; await f.refresh(); const page = await f.page(); // CHANGE
    assert.equal(page.complete, true); assert.equal(page.unread, 0); assert.equal(page.rows.some(row => row.id === 'a'), false); assert.equal(a.reads, 0); // CHANGE
}); // CHANGE

test('all intentionally paused projects remain complete for enabled checks without changing their pause settings', async t => { // CHANGE
    const f = fixture(t); await f.refresh(); for (const source of f.sources) source.paused = true; f.advance(60000); await f.refresh(); // CHANGE
    assert.equal((await f.page()).complete, true); assert.equal((await f.page()).unread, 1); // CHANGE
    assert.deepEqual(f.sources.map(source => source.reads), [1, 1]); assert.ok(f.sources.every(source => source.paused)); // CHANGE
    await assert.rejects(f.coordinator.markRead({ session: f.session, agreementId: 'a' }), { code: 'EXCHANGE_ACCESS_UNAVAILABLE' }); // CHANGE
}); // CHANGE

test('an intentionally paused project never hides a different project or CSA failure', async t => { // CHANGE
    const f = fixture(t), [a, b] = f.sources; await f.refresh(); a.paused = true; // CHANGE
    b.error = Object.assign(Error('Coordinator offline'), { code: 'EXCHANGE_OFFLINE' }); await f.refresh(); // CHANGE
    assert.equal((await f.page()).complete, false); assert.equal((await f.page()).unread, 1); // CHANGE
    b.error = null; f.csa.complete = false; await f.refresh(); assert.equal((await f.page()).complete, false); // CHANGE
    f.csa.complete = true; await f.refresh(); assert.equal((await f.page()).complete, true); // CHANGE
}); // CHANGE

test('a paused source with invalid route evidence remains a genuine failure', async t => { // CHANGE
    const f = fixture(t), [a] = f.sources; a.paused = true; a.error = Object.assign(Error('Invalid signature'), { code: 'INVALID_PROOF' }); // CHANGE
    await f.refresh(); assert.equal((await f.page()).complete, false); assert.equal(a.reads, 0); // CHANGE
}); // CHANGE

test('permission loss, removal and identity changes cannot restore a paused cached row', async t => { // CHANGE
    const f = fixture(t), [a] = f.sources; await f.refresh(); a.paused = true; a.allowed = false; f.advance(16000); // CHANGE
    assert.equal((await f.page()).rows.some(row => row.id === 'a'), false); await f.refresh(); assert.equal((await f.page()).unread, 0); // CHANGE
    a.allowed = true; await f.refresh(); assert.equal((await f.page()).rows.some(row => row.id === 'a'), false, 'a removed cache cannot be recreated by a paused check'); // CHANGE
    a.paused = false; await f.refresh(); a.paused = true; a.listed = false; assert.equal((await f.page()).rows.some(row => row.id === 'a'), false); // CHANGE
    const old = { ...f.session }; f.session.identityId = 'another-member'; f.session.generation++; // CHANGE
    assert.deepEqual((await f.page()).rows, []); await assert.rejects(f.coordinator.readInbox({ session: old }), { code: 'EXCHANGE_IDENTITY_CHANGED' }); // CHANGE
}); // CHANGE

test('a healthy route takes precedence over a paused route to the same agreement', async t => { // CHANGE
    const f = fixture(t), [a, b] = f.sources; a.paused = true; a.agreementId = b.agreementId = 'shared'; b.unread = 1; // CHANGE
    await f.refresh(); const page = await f.page(); // CHANGE
    assert.equal(page.complete, true); assert.equal(page.unread, 1); assert.equal(page.rows.length, 1); assert.equal(page.rows[0].diagramId, 'b'); // CHANGE
    assert.equal(a.reads, 0); assert.equal(b.reads, 1); // CHANGE
}); // CHANGE
