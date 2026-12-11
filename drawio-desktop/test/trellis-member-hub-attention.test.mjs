/** Source recovery exercises the real Member hub service and Exchange index without a live profile. */ // CHANGE
import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import os from 'node:os'; // CHANGE
import path from 'node:path'; // CHANGE
import { createMemberHubService } from '../src/main/trellis-member-hub-service.js'; // CHANGE
import { createExchangeActivityIndex } from '../src/main/trellis-exchange-activity-index.js'; // CHANGE

/** Empty local sources isolate availability, cache ordering, and the existing worker retry cadence. */ // CHANGE
async function fixture(t) { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-attention-')); // CHANGE
    const f = { clock: 10000, identity: { identityId: 'private-identity', generation: 1 }, diagnostics: [] }; // CHANGE
    f.activity = createExchangeActivityIndex({ now: () => f.clock }); // CHANGE
    f.library = { catalog: async () => [] }; // CHANGE
    f.communities = { memberContexts: async () => [], listRequests: async () => ({ requests: [] }) }; // CHANGE
    f.exchange = { inbox: async () => f.activity.page(f.identity, {}) }; // CHANGE
    f.service = createMemberHubService({ identities: { session: () => f.identity, requireSession: async () => {} }, library: f.library, communities: f.communities, exchange: f.exchange, directory: root, now: () => f.clock, protect: text => text, unprotect: text => text, onDiagnostic: entry => f.diagnostics.push(entry) }); // CHANGE
    t.after(async () => { await f.service.stop(); assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-attention-')); await fs.rm(root, { recursive: true, force: true }); }); // CHANGE
    return f; // CHANGE
} // CHANGE

test('Exchange recovery invalidates the three-second cache before notifying Member hub subscribers', async t => { // CHANGE
    const f = await fixture(t); let scans = 0; // CHANGE
    f.library.catalog = async () => { scans++; return []; }; // CHANGE
    assert.deepEqual(await f.service.summary().then(({ count, complete }) => ({ count, complete })), { count: 0, complete: false }); // CHANGE
    let notified; f.service.onStatus(() => { notified = f.service.summary(); }); // CHANGE
    f.activity.replace(f.identity, new Map(), true); f.service.sourceChanged(); // CHANGE
    assert.equal((await notified).complete, true); assert.equal(scans, 1, 'Exchange must not invalidate project discovery'); // CHANGE
    const entry = { row: { id: 'agreement', at: 1, unread: 1, action: false }, expires: f.clock + 10000, authorized: () => true }; // CHANGE
    f.activity.replace(f.identity, new Map([['agreement', entry]]), true); f.service.sourceChanged(); // CHANGE
    assert.equal((await notified).count, 1); // CHANGE
    f.activity.replace(f.identity, new Map([['agreement', entry]]), false); f.service.sourceChanged(); // CHANGE
    assert.equal((await notified).count, 1); assert.equal((await notified).complete, false); // CHANGE
}); // CHANGE

test('a summary collected across a source change cannot overwrite the recovered cache', async t => { // CHANGE
    const f = await fixture(t); let finish, started; const waiting = new Promise(resolve => { started = resolve; }); // CHANGE
    f.exchange.inbox = () => new Promise(resolve => { finish = resolve; started(); }); // CHANGE
    const old = f.service.summary(); await waiting; // CHANGE
    f.exchange.inbox = async () => ({ rows: [], complete: true }); f.service.sourceChanged(); // CHANGE
    assert.equal((await f.service.summary()).complete, true); // CHANGE
    finish({ rows: [], complete: false }); await old; // CHANGE
    assert.equal((await f.service.summary()).complete, true); // CHANGE
}); // CHANGE

test('incomplete discovery recovers automatically at 30 seconds and completed discovery stays cached', async t => { // CHANGE
    const f = await fixture(t); f.activity.replace(f.identity, new Map(), true); let scans = 0, healthy = false, events = 0; // CHANGE
    f.communities.memberContexts = async () => { scans++; return Object.assign([], { complete: healthy }); }; // CHANGE
    assert.equal((await f.service.summary()).complete, false); // CHANGE
    f.service.onStatus(() => { events++; }); f.clock += 29999; healthy = true; // CHANGE
    await f.service.poll(); assert.equal(scans, 1); assert.equal((await f.service.summary()).complete, false); // CHANGE
    f.clock++; await f.service.poll(); assert.equal(scans, 2); assert.ok(events > 0, 'completeness alone must notify renderers'); // CHANGE
    assert.equal((await f.service.summary()).complete, true); // CHANGE
    f.clock += 60000; await f.service.poll(); assert.equal(scans, 2); // CHANGE
    assert.deepEqual(f.diagnostics.filter(entry => entry.source === 'community-discovery').map(entry => entry.code), ['SOURCE_INCOMPLETE', 'SOURCE_RECOVERED']); // CHANGE
}); // CHANGE

test('concurrent discovery shares an attempt and the retry delay starts at completion', async t => { // CHANGE
    const f = await fixture(t); let finish, started, scans = 0; const waiting = new Promise(resolve => { started = resolve; }); // CHANGE
    f.library.catalog = async () => { scans++; await new Promise(resolve => { finish = resolve; started(); }); return []; }; // CHANGE
    f.communities.memberContexts = async () => Object.assign([], { complete: false }); // CHANGE
    const first = f.service.summary(), second = f.service.summary(); await waiting; // CHANGE
    f.clock += 60000; finish(); await Promise.all([first, second]); assert.equal(scans, 1); // CHANGE
    f.library.catalog = async () => { scans++; return []; }; // CHANGE
    f.clock += 29999; await f.service.poll(); assert.equal(scans, 1); // CHANGE
    f.clock++; await f.service.poll(); assert.equal(scans, 2); // CHANGE
}); // CHANGE

test('explicit Refresh retries incomplete discovery immediately', async t => { // CHANGE
    const f = await fixture(t); let scans = 0, healthy = false; f.activity.replace(f.identity, new Map(), true); // CHANGE
    f.communities.memberContexts = async () => { scans++; return Object.assign([], { complete: healthy }); }; // CHANGE
    await f.service.summary(); healthy = true; // CHANGE
    assert.equal((await f.service.refresh()).complete, true); assert.equal(scans, 2); // CHANGE
}); // CHANGE

test('invalidation fences an in-flight discovery cache and clears all identity discovery caches', async t => { // CHANGE
    const f = await fixture(t); let finish, started, scans = 0; const waiting = new Promise(resolve => { started = resolve; }); // CHANGE
    f.library.catalog = async () => { scans++; if (scans === 1) await new Promise(resolve => { finish = resolve; started(); }); return []; }; // CHANGE
    const old = f.service.summary(); await waiting; f.service.invalidate(); finish(); await old; // CHANGE
    await f.service.summary(); assert.equal(scans, 2); // CHANGE
    f.identity = { identityId: 'another-private-identity', generation: 1 }; await f.service.summary(); assert.equal(scans, 3); // CHANGE
    f.service.invalidate(); f.identity = { identityId: 'private-identity', generation: 2 }; await f.service.summary(); assert.equal(scans, 4); // CHANGE
}); // CHANGE

test('diagnostics deduplicate failures, report changed codes and recovery, and exclude private error details', async t => { // CHANGE
    const f = await fixture(t); let code = 'EXCHANGE_OFFLINE'; // CHANGE
    f.exchange.inbox = async () => { throw Object.assign(Error('private message C:\\private\\garden.drawio'), { code, identityId: f.identity.identityId }); }; // CHANGE
    await f.service.summary(); f.service.sourceChanged(); await f.service.summary(); // CHANGE
    code = 'EXCHANGE_UNSUPPORTED'; f.service.sourceChanged(); await f.service.summary(); // CHANGE
    code = 'C:\\private'; f.service.sourceChanged(); await f.service.summary(); // CHANGE
    f.exchange.inbox = async () => ({ rows: [], complete: true }); f.service.sourceChanged(); await f.service.summary(); // CHANGE
    assert.deepEqual(f.diagnostics.map(entry => entry.code), ['EXCHANGE_OFFLINE', 'EXCHANGE_UNSUPPORTED', 'SOURCE_INCOMPLETE', 'SOURCE_RECOVERED']); // CHANGE
    for (const entry of f.diagnostics) assert.deepEqual(Object.keys(entry).sort(), ['code', 'phase', 'source']); // CHANGE
    assert.doesNotMatch(JSON.stringify(f.diagnostics), /private|garden\.drawio/); // CHANGE
}); // CHANGE

test('project catalog and community request failures identify their source without inventing a confirmed zero', async t => { // CHANGE
    const f = await fixture(t); f.activity.replace(f.identity, new Map(), true); // CHANGE
    f.library.catalog = async () => { throw Object.assign(Error('private path'), { code: 'EACCES' }); }; // CHANGE
    f.communities.listRequests = async () => { throw Error('private request'); }; // CHANGE
    const result = await f.service.summary(); assert.equal(result.count, 0); assert.equal(result.complete, false); // CHANGE
    assert.deepEqual(f.diagnostics, [{ source: 'project-discovery', phase: 'catalog', code: 'EACCES' }, { source: 'community-requests', phase: 'list', code: 'SOURCE_INCOMPLETE' }]); // CHANGE
}); // CHANGE

test('source changes after shutdown emit no notifications', async t => { // CHANGE
    const f = await fixture(t); let events = 0; f.service.onStatus(() => { events++; }); // CHANGE
    await f.service.stop(); f.service.sourceChanged(); assert.equal(events, 0); // CHANGE
}); // CHANGE

test('foreground Refresh refreshes Exchange activity before reading the updated aggregate', async t => { // CHANGE
    const f = await fixture(t); let refreshes = 0; // CHANGE
    assert.equal((await f.service.summary()).complete, false); // CHANGE
    f.exchange.refreshActivity = async () => { refreshes++; f.activity.replace(f.identity, new Map(), true); }; // CHANGE
    assert.equal((await f.service.refresh()).complete, true); assert.equal(refreshes, 1); // CHANGE
}); // CHANGE

test('failed Exchange refresh reports safe source diagnostics and a retry can recover', async t => { // CHANGE
    const f = await fixture(t); let scans = 0; f.library.catalog = async () => { scans++; return []; }; await f.service.summary(); // CHANGE
    f.exchange.refreshActivity = async () => { throw Object.assign(Error('Private source path'), { code: 'EXCHANGE_OFFLINE' }); }; // CHANGE
    await assert.rejects(f.service.refresh(), { code: 'EXCHANGE_OFFLINE' }); // CHANGE
    assert.equal(scans, 2, 'Exchange failure must not skip foreground project discovery'); // CHANGE
    assert.ok(f.diagnostics.some(entry => entry.source === 'exchange-activity' && entry.phase === 'refresh' && entry.code === 'EXCHANGE_OFFLINE')); // CHANGE
    f.exchange.refreshActivity = async () => { f.activity.replace(f.identity, new Map(), true); }; // CHANGE
    assert.equal((await f.service.refresh()).complete, true); assert.ok(f.diagnostics.some(entry => entry.phase === 'refresh' && entry.code === 'SOURCE_RECOVERED')); // CHANGE
}); // CHANGE
