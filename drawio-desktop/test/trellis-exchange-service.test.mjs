import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import { createExchangeService } from '../src/main/trellis-exchange-service.js'; // NEW
function fixture() { // NEW
    let session = { identityId: 'alice', generation: 1 }; // NEW
    const calls = [], service = createExchangeService({ identities: { async requireSession() { if (!session) throw new Error('Log in'); }, session: () => session }, library: { async getReferenceCity() { return { city: { country: 'Canada' } }; } }, communities: { async list() { return { ok: true, communities: [] }; } }, rates: { async estimate(input) { calls.push(input); return { amount: 15 }; } }, coordinator: { async qualified() { throw new Error('Unqualified transport must not run'); } } }); // NEW
    return { service, calls, setSession: value => { session = value; } }; // NEW
} // NEW
test('unqualified production synchronization cannot publish, accept, or enumerate private agreement transport', async () => { // NEW
    const { service } = fixture(), status = await service.status(); // NEW
    assert.equal(status.currency, 'CAD'); assert.equal(status.qualified, false); // NEW
    for (const kind of ['offer.publish', 'trade.propose', 'trade.accept', 'trade.handover', 'csa.publish', 'csa.decide', 'message']) await assert.rejects(service.command({ kind, communityId: 'community', data: {}, qualified: true, receipts: { reservations: true } }), { code: 'EXCHANGE_NOT_QUALIFIED' }); // NEW
    const list = await service.list({ communityId: 'community' }); assert.deepEqual(list.discovery.offers, []); assert.deepEqual(list.threads, {}); // NEW
    await service.refresh(); // NEW
}); // NEW
test('bridge derives its identity from the current session and protects rate requests after logout', async () => { // NEW
    const f = connectedFixture(); assert.deepEqual(await f.service.estimate({ base: 'USD', quote: 'CAD', amount: 10 }), { amount: 15 }); // NEW
    assert.equal(f.calls.length, 1); f.setSession(null); // NEW
    await assert.rejects(f.service.status(), /Log in/); await assert.rejects(f.service.estimate({ base: 'USD', quote: 'CAD', amount: 10 }), /Log in/); assert.equal(f.calls.length, 1); // NEW
}); // NEW

/** Adapter doubles exercise the facade boundary; these are not transport qualification evidence. */ // NEW
function connectedFixture(overrides = {}) { // NEW
    let session = { identityId: 'alice', generation: 1 }, online = true; const calls = []; // NEW
    const coordinator = { // NEW
        async qualified() { return true; }, async availability() { return { online, reason: online ? '' : 'Community coordinator unavailable.' }; }, // NEW
        async readExchange(input) { calls.push(['read', input]); return { discovery: { offers: [{ id: 'offer' }], wants: [], programs: [] } }; }, // NEW
        async commitExchange(input) { calls.push(['commit', input]); return { state: 'accepted', operationId: input.operation.id }; }, // NEW
        async refreshExchange(input) { calls.push(['refresh', input]); }, onExchangeStatus() { return () => {}; }, // NEW
        async lookupOperation(input) { calls.push(['lookup', input]); return { state: 'accepted', operationId: input.operationId }; }, // NEW
        async readInbox(input) { calls.push(['inbox', input]); return { entries: [], next: null }; }, // NEW
        async readThread(input) { calls.push(['thread', input]); return { entries: [], next: null }; }, // NEW
        async markRead(input) { calls.push(['mark', input]); return { ok: true }; }, // NEW
        async notificationPreferences(input) { calls.push(['notifications', input]); return { desktop: false }; }, ...overrides // NEW
    }; // NEW
    const service = createExchangeService({ identities: { async requireSession() { if (!session) throw new Error('Log in'); }, session: () => session }, library: { async getReferenceCity() { return { city: { country: 'Canada' } }; } }, communities: { async list() { return { communities: [{ id: 'community', name: 'Community' }] }; } }, rates: { async estimate(input) { calls.push(['estimate', input]); return { amount: 15 }; } }, coordinator }); // NEW
    return { service, calls, setOnline(value) { online = value; }, setSession(value) { session = value; } }; // NEW
} // NEW

test('protocol 5 uses the complete production adapter and supplies only the authenticated command author', async () => { // NEW
    const f = connectedFixture(), status = await f.service.status(); // NEW
    assert.equal(status.supported, true); assert.equal(status.implemented, true); assert.equal(status.qualified, true); assert.equal(status.online, true); assert.equal(status.available, true); // NEW
    const result = await f.service.command({ kind: 'offer.publish', communityId: 'community', operationId: 'publish', data: { id: 'offer' } }); // NEW
    assert.equal(result.state, 'accepted'); assert.deepEqual(f.calls[0][1].session, { identityId: 'alice', generation: 1 }); // NEW
    assert.deepEqual(f.calls[0][1].operation, { id: 'publish', kind: 'offer.publish', data: { id: 'offer' } }); // NEW
    for (const name of ['actorIdentityId', 'authorization', 'receipts', 'session', 'at']) await assert.rejects(f.service.command({ kind: 'message', communityId: 'community', [name]: null }), /authenticated session/); // NEW
    await assert.rejects(f.service.command({ kind: 'trade.commit', communityId: 'community' }), /Unsupported/); // NEW
    await assert.rejects(f.service.command({ kind: 'trade.coverage', communityId: 'community' }), /Unsupported/); // NEW
}); // NEW

test('offline Exchange rejects new commands and private reads without queuing them for reconnection', async () => { // NEW
    const f = connectedFixture(); f.setOnline(false); // NEW
    assert.equal((await f.service.status()).qualified, true); assert.equal((await f.service.status()).available, false); // NEW
    await assert.rejects(f.service.command({ kind: 'message', communityId: 'community', data: { text: 'Offline' } }), { code: 'EXCHANGE_OFFLINE' }); // NEW
    await assert.rejects(f.service.inbox({ communityId: 'community' }), { code: 'EXCHANGE_OFFLINE' }); // NEW
    await assert.rejects(f.service.estimate({ base: 'USD', quote: 'CAD', amount: 10 }), { code: 'EXCHANGE_OFFLINE' }); // NEW
    await f.service.refresh(); f.setOnline(true); await f.service.refresh(); // NEW
    assert.deepEqual(f.calls.map(call => call[0]), ['refresh']); // NEW
}); // NEW

test('uncertain outcomes and private paging always use the current authenticated identity', async () => { // NEW
    const f = connectedFixture(); // NEW
    await f.service.operationStatus({ communityId: 'community', operationId: 'submitted' }); // NEW
    await f.service.inbox({ communityId: 'community', after: 'cursor', session: { identityId: 'forged' } }); // NEW
    await f.service.thread({ communityId: 'community', agreementId: 'trade', after: 'cursor' }); // NEW
    await f.service.markRead({ communityId: 'community', through: 'cursor' }); // NEW
    assert.deepEqual(await f.service.notifications({ communityId: 'community' }), { desktop: false }); // NEW
    assert.ok(f.calls.every(([, input]) => input.session.identityId === 'alice')); // NEW
    await assert.rejects(f.service.operationStatus({ communityId: '__proto__', operationId: 'submitted' }), /identity/); // NEW
}); // NEW

test('locally serialized calls retain their original author when identity changes during another command', async () => { // NEW
    let release, entered; const waiting = new Promise(resolve => { entered = resolve; }); // NEW
    const f = connectedFixture({ async commitExchange(input) { entered(); await new Promise(resolve => { release = resolve; }); return { state: 'accepted', operationId: input.operation.id }; } }); // NEW
    const first = f.service.command({ kind: 'message', communityId: 'community', operationId: 'first' }); // NEW
    await waiting; const second = f.service.command({ kind: 'message', communityId: 'community', operationId: 'second' }); // NEW
    await new Promise(resolve => setImmediate(resolve)); f.setSession({ identityId: 'bob', generation: 2 }); release(); // NEW
    await assert.rejects(first, /identity changed/); await assert.rejects(second, /identity changed/); // NEW
}); // NEW

test('offline calls behind an active submission reject immediately and never run after reconnect', async () => { // NEW
    let entered, finish; const started = new Promise(resolve => { entered = resolve; }), blocked = new Promise(resolve => { finish = resolve; }); // NEW
    const accepted = [], f = connectedFixture({ async commitExchange({ operation }) { accepted.push(operation.id); entered(); await blocked; return { state: 'accepted', operationId: operation.id }; } }); // NEW
    const first = f.service.command({ kind: 'message', communityId: 'community', operationId: 'online-first' }); await started; // NEW
    f.setOnline(false); // NEW
    await assert.rejects(f.service.command({ kind: 'message', communityId: 'community', operationId: 'offline-second' }), { code: 'EXCHANGE_OFFLINE' }); // NEW
    f.setOnline(true); finish(); await first; await f.service.refresh(); // NEW
    assert.deepEqual(accepted, ['online-first']); // NEW
}); // NEW

test('runtime implementation readiness does not imply final release qualification', async () => { // NEW
    const runtime = connectedFixture(), status = await runtime.service.status(); // NEW
    assert.equal(status.authenticated, true); assert.equal(status.available, true); assert.equal(status.releaseQualified, false); // NEW
    assert.equal((await connectedFixture({ async releaseQualified() { return true; } }).service.status()).releaseQualified, true); // NEW
    const unsupported = connectedFixture({ readThread: undefined }); // NEW
    assert.equal((await unsupported.service.status()).implemented, false); assert.equal((await unsupported.service.status()).releaseQualified, false); // NEW
}); // NEW

test('partial-closure completion and compensation commands cannot enter through the member bridge', async () => { // NEW
    const f = connectedFixture(); // NEW
    for (const kind of ['trade.close.commit', 'inventory.release', 'exchange.maintain']) await assert.rejects(f.service.command({ kind, communityId: 'community' }), /Unsupported/); // NEW
    await f.service.command({ kind: 'trade.close.propose', target: 'trade', communityId: 'community', operationId: 'closure-proposal' }); // NEW
    await f.service.command({ kind: 'trade.close.accept', target: 'trade', communityId: 'community', operationId: 'closure-approval', data: { proposalId: 'closure-proposal' } }); // NEW
    assert.equal(f.calls.filter(([kind]) => kind === 'commit').length, 2); // NEW
}); // NEW
