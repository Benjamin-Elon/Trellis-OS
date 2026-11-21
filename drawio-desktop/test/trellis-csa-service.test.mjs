/** Retained encrypted intents exercise the production CSA facade and accepted owner store. */ // NEW
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setup } from './helpers/csa-integration.mjs';
import { createCsaService } from '../src/main/trellis-csa-service.js';

async function recovered(t) {
    const f = await setup(t); await f.command('publish', 'csa.publish', f.data);
    await f.command('request', 'csa.request', { id: 'enrollment', sizeId: 'base', count: 1, pickupId: 'pickup-2026-06-01', offerRevision: 1 }, 'bob');
    await f.command('accept', 'csa.decide', { enrollmentId: 'enrollment', accept: true });
    const preview = await f.read('alice', 'preview'); await f.command('apply', 'csa.apply', { previewDigest: preview.previewDigest });
    let time = Date.parse('2026-06-01T16:30:00Z'), online = true, loseReply = false, calls = [];
    f.setTime(time); const endpoint = await f.bob.transport.endpoint(), origin = await f.alice.transport.endpoint();
    const route = { anchor: f.alice.anchor, endpoint: origin, position: { ...(await f.alice.store.snapshot()), deviceId: f.alice.deviceId } };
    const session = { identityId: 'bob', generation: 1 }, root = path.join(f.root, 'member-profile');
    const identities = {
        requireSession: async () => {}, session: () => ({ ...session }), metadataRoot: () => root,
        communityArchive: (method, value, channel) => method === 'seal' ? f.bob.transport.seal(value, [endpoint], channel) : f.bob.transport.open(value, channel),
        transport: async () => ({ backgroundStatus: () => ({ state: online ? 'syncing' : 'offline' }), csa: { request: async (_route, input) => {
            if (!online) throw Object.assign(new Error('Disconnected'), { code: 'CSA_PENDING' });
            const request = { ...input, endpoint };
            if (!input.operation) return f.owner.read(request);
            calls.push(structuredClone(input.operation)); const result = await f.owner.command(request);
            if (loseReply) { loseReply = false; throw new Error('Lost the accepted reply'); } return result;
        } } })
    };
    const communities = { exchangeDirectory: async () => ({ entry: f.entry, proof: await f.directory.exportEvidence(), listings: [{ type: 'program', id: 'season', csaRoute: route, garden: f.alice.garden, name: 'CSA' }] }) };
    const make = () => createCsaService({ identities, communities, now: () => time }), service = make();
    await service.read({ seasonId: 'season', communityId: f.entry.id });
    return { ...f, service, make, root, session, calls, disconnect: () => { online = false; }, reconnect: () => { online = true; }, lose: () => { loseReply = true; } };
}
const report = { kind: 'csa.collect', target: 'season', operationId: 'retained-pickup', data: { enrollmentId: 'enrollment', pickupId: 'pickup-2026-06-01' } };

test('CSA publication retries stale or missing endpoints at the same offer revision and caches only the accepted endpoint', async t => { // CHANGE
    const { createCsaRuntime } = await import('../src/main/trellis-csa-runtime.js'), { writeAtomic, writeImmutable } = await import('../src/main/trellis-syncthing-service.js'); // CHANGE
    const f = await setup(t); await f.command('publish', 'csa.publish', f.data); // CHANGE
    const stale = await f.bob.transport.endpoint(); let publications = 0; // CHANGE
    const transport = { ...f.alice.transport, current: () => f.directory.read(), publishCsa: async ({ advertisement }) => { // CHANGE
        publications++; const listing = structuredClone(advertisement.listing); // CHANGE
        if (publications === 1) listing.csaRoute.endpoint = stale; // CHANGE: the directory can still advertise the incumbent while accepting the successor publication.
        if (publications === 2) delete listing.csaRoute; // CHANGE: an incomplete acknowledgement cannot suppress a retry either.
        return { state: { exchangeListings: { [listing.id]: listing } } }; // CHANGE
    } }; // CHANGE
    const runtime = createCsaRuntime({ profile: path.join(f.root, 'publication-runtime'), canvases: () => [f.alice.canvas], storeFor: () => f.alice.store, transport, writeAtomic, writeImmutable, configureChannel: async () => {}, isOnline: () => true, now: () => Date.parse('2026-05-01T12:00:00Z') }); // CHANGE
    t.after(async () => { runtime.cancel(); await runtime.drain(); }); // CHANGE
    for (const expected of [1, 2, 3, 3]) { await runtime.tick(); assert.deepEqual(runtime.status(), []); assert.equal(publications, expected, 'only an accepted current endpoint stops duplicate publication'); } // CHANGE
}); // CHANGE

test('disconnected CSA reports retain encrypted contents and original IDs across restart until explicit submission', async t => {
    const f = await recovered(t); f.disconnect();
    assert.equal((await f.service.command(report)).state, 'awaiting-validation'); assert.equal(f.calls.length, 0);
    const encrypted = await fs.readFile(path.join(f.root, 'csa', 'pending.json'), 'utf8');
    assert.doesNotMatch(encrypted, /retained-pickup|enrollment|pickup-2026/);
    f.reconnect(); const restored = f.make(), pending = await restored.pendingActions();
    assert.equal(pending.actions[0].state, 'unknown'); assert.equal(pending.actions[0].eligible, true);
    assert.equal(f.calls.length, 0, 'checking an outcome never resends the retained command');
    assert.equal((await restored.retry({ operationId: report.operationId })).state, 'accepted');
    assert.equal(f.calls.length, 1); assert.equal(f.calls[0].id, report.operationId); assert.deepEqual(f.calls[0].data, report.data);
    assert.deepEqual((await restored.pendingActions()).actions, []);
});

test('lost CSA collection replies resolve their accepted outcome without resending', async t => {
    const f = await recovered(t); f.lose();
    assert.equal((await f.service.command(report)).state, 'awaiting-validation'); assert.equal(f.calls.length, 1);
    assert.deepEqual((await f.make().pendingActions()).actions, []); assert.equal(f.calls.length, 1);
    assert.equal((await f.read()).season.enrollments.enrollment.collections[report.data.pickupId].id, report.operationId);
});

test('conflicting retained collection requires explicit review and preserves its encrypted recovery evidence', async t => {
    const f = await recovered(t); f.disconnect(); await f.service.command(report); f.reconnect();
    await f.command('owner-direct-confirm', 'csa.collect', { ...report.data, confirm: true });
    const pending = await f.service.pendingActions(); assert.equal(pending.actions[0].conflict, true); assert.equal(pending.actions[0].eligible, false);
    await assert.rejects(f.service.retry({ operationId: report.operationId }), /review/);
    assert.equal((await f.service.retry({ operationId: report.operationId, reviewed: true })).state, 'resolved');
    assert.deepEqual((await f.service.pendingActions()).actions, []); assert.equal(f.calls.length, 0);
    const evidence = JSON.parse(await fs.readFile(path.join(f.root, 'csa', 'reviewed-' + report.operationId + '.json'), 'utf8'));
    const opened = await f.bob.transport.open(evidence, 'trellis-community-request:csa:bob:reviewed-' + report.operationId);
    assert.equal(opened.operation.id, report.operationId); assert.deepEqual(opened.operation.data, report.data);
});

test('queued CSA commands cannot change authors after an identity switch', async t => {
    const f = await recovered(t); f.session.generation++;
    const pending = f.service.command({ ...report, operationId: 'identity-switch' }); f.session.identityId = 'alice'; f.session.generation++;
    await assert.rejects(pending, /identity changed/); assert.equal(f.calls.length, 0);
});

test('background CSA verification cancellation drains without an unhandled rejection or a spurious authority error', async t => { // NEW
    const { createCsaRuntime } = await import('../src/main/trellis-csa-runtime.js');
    let rejectSnapshot, began; const started = new Promise(resolve => { began = resolve; });
    const canvas = { shareId: 'source', diagramId: 'diagram', coordinatorDeviceId: 'device', coordinatorPublicKey: 'unused' };
    const runtime = createCsaRuntime({ profile: '.', canvases: () => [canvas], storeFor: () => ({ snapshot: () => { began(); return new Promise((_, reject) => { rejectSnapshot = reject; }); } }), transport: { endpoint: async () => ({ payload: { deviceId: 'device' } }) }, configureChannel: async () => {}, writeAtomic: async () => {}, writeImmutable: async () => {}, isOnline: () => true });
    t.after(() => runtime.cancel()); runtime.start(); await started; runtime.cancel();
    rejectSnapshot(Object.assign(new Error('Garden verification was canceled.'), { code: 'ABORT_ERR' }));
    await runtime.drain(); await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(runtime.status(), []);
});

test('ordinary projects skip CSA verification, directory challenges and channel configuration', async () => { // NEW
    const { createCsaRuntime } = await import('../src/main/trellis-csa-runtime.js'); let reads = 0, channels = 0;
    const canvas = { shareId: 'source', diagramId: 'diagram', coordinatorDeviceId: 'device' };
    const runtime = createCsaRuntime({ profile: '.', canvases: () => [canvas], storeFor: () => ({ csaWorkAvailable: () => false, snapshot: async () => { reads++; throw new Error('No CSA work'); } }), transport: { endpoint: async () => ({ payload: { deviceId: 'device' } }), current: async () => { throw new Error('No directory read'); } }, configureChannel: async () => { channels++; }, writeAtomic: async () => {}, writeImmutable: async () => {}, isOnline: () => true });
    await runtime.tick(); runtime.cancel(); assert.equal(reads, 0); assert.equal(channels, 0); assert.deepEqual(runtime.status(), []);
});
