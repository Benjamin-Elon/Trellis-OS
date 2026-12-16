/** Operator workflow and lifecycle use real signatures with isolated service-owned storage. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import { createHostedPilot, acquireHostingLock } from '../src/main/trellis-hosted-pilot.js'; // NEW
import { hostingKeys } from './helpers/hosting-fixture.mjs'; // NEW
import { digest, canonical, signRecord } from '../src/main/trellis-share-protocol.js'; // NEW
import { HOSTING_GRACE_MS, HOSTING_RETENTION_MS } from '../src/main/trellis-hosting-policy.js'; // NEW

async function fixture(t, extra = {}) { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-hosted-pilot-')); t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-hosted-pilot-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const key = hostingKeys(), scope = { kind: 'project', id: 'project', diagramId: 'diagram', anchor: hostingKeys().publicKey }; let clock = Date.UTC(2026, 11, 1), starts = 0, stops = 0; const registrations = []; // NEW
    const runtimeFactory = options => ({ getTransportIdentity: async () => ({ deviceId: 'hosted-worker', publicKey: key.publicKey }), acceptHostingOffer: async offer => signRecord({ version: 1, kind: 'hosting-acceptance', deviceId: 'hosted-worker', offerHash: digest(canonical(offer)) }, key.privateKey), start: async () => { starts++; }, stop: async () => { stops++; return { ok: true, forced: false }; }, registerHostedProject: async enrollment => { assert.deepEqual(options.hostedScope, enrollment.scope); registrations.push(enrollment); }, poll: async () => {}, hostedProjectStatus: async () => ({ state: 'verified' }), handoffCoordinators: async () => ({ ok: false }), ...extra.runtime }); // NEW
    const pilot = createHostedPilot({ root, now: () => clock, runtimeFactory, ...extra.options }); t.after(() => pilot.close()); // NEW
    const request = { version: 1, scope, descriptor: { shareId: scope.id, diagramId: scope.diagramId, genesisCoordinatorPublicKey: scope.anchor } }; // NEW
    return { root, pilot, request, key, advance: milliseconds => { clock += milliseconds; }, now: () => clock, stats: () => ({ starts, stops, registrations }) }; // NEW
} // NEW
test('overlapping hosted heartbeats share a poll and shutdown drains it before releasing ownership', async t => {
    const started = Promise.withResolvers(), finish = Promise.withResolvers();
    const f = await fixture(t, { runtime: { poll: () => { started.resolve(); return finish.promise; } } });
    const hosting = await f.pilot.offer(f.request, { paidThrough: f.now() + 86400000 });
    await f.pilot.activate({ ...f.request, hosting });
    const first = f.pilot.tick();
    await started.promise;
    const second = f.pilot.tick(), close = f.pilot.close();
    try {
        await assert.rejects(f.pilot.tick(), /shutting down/);
        assert.equal(f.stats().stops, 0);
        assert.equal(f.pilot.close(), close);
    } finally { finish.resolve(); }
    const [a, b] = await Promise.all([first, second, close]);
    assert.equal(a[0].synchronization, 'verified');
    assert.deepEqual(a, b);
    assert.equal(f.stats().starts, 1);
    assert.equal(f.stats().stops, 1);
});

test('a live service owner cannot be replaced by another process or operator command', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-hosted-lock-')), release = await acquireHostingLock(root); // NEW
    try { await assert.rejects(acquireHostingLock(root), /Another hosted pilot owner/); } finally { await release(); assert.ok(path.basename(root).startsWith('trellis-hosted-lock-')); await fs.rm(root, { recursive: true, force: true }); } // NEW
}); // NEW
test('a guarded Linux crash can recover a reused PID without replacing a live owner', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-hosted-recovery-')); t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    await fs.writeFile(path.join(root, 'owner.lock'), JSON.stringify({ pid: process.pid, token: 'previous-owner', ...(process.platform === 'linux' ? { locking: 'linux-flock-v1' } : {}) })); // NEW
    if (process.platform === 'linux') { await fs.writeFile(path.join(root, 'owner-recovery.lock'), 'interrupted'); const release = await acquireHostingLock(root); try { await assert.rejects(acquireHostingLock(root), /Another hosted pilot owner/); } finally { await release(); } } // NEW
    else await assert.rejects(acquireHostingLock(root), /Another hosted pilot owner/); // NEW
}); // NEW

test('allowlisting requires an administrator-exported enrollment matching the issued scope and worker', async t => { // NEW
    const f = await fixture(t), hosting = await f.pilot.offer(f.request, { paidThrough: f.now() + 86400000 }); // NEW
    await assert.rejects(f.pilot.activate({ ...f.request, scope: { ...f.request.scope, id: 'other' }, hosting }), /allowlist/); // NEW
    const changed = structuredClone(hosting); changed.acceptance.signature = 'AA=='; await assert.rejects(f.pilot.activate({ ...f.request, hosting: changed }), /accepted/); // NEW
    await f.pilot.activate({ ...f.request, hosting }); const result = await f.pilot.tick(); // NEW
    assert.equal(result[0].state, 'active'); assert.equal(result[0].synchronization, 'verified'); assert.equal(f.stats().registrations.length, 1); // NEW
}); // NEW
test('expiry stops coordination without deleting member data; service copies are removed after retention', async t => { // NEW
    const f = await fixture(t), hosting = await f.pilot.offer(f.request, { paidThrough: f.now() + 86400000 }); await f.pilot.activate({ ...f.request, hosting }); await f.pilot.tick(); // NEW
    const memberFile = path.join(f.root, 'member-copy.drawio'); await fs.writeFile(memberFile, 'member data'); // NEW
    const scopeRoot = path.join(f.root, 'scopes', digest(canonical(f.request.scope))); await fs.mkdir(scopeRoot, { recursive: true }); await fs.writeFile(path.join(scopeRoot, 'replica'), 'service data'); // NEW
    f.advance(86400000); assert.equal((await f.pilot.tick())[0].state, 'grace'); // NEW
    f.advance(HOSTING_GRACE_MS); assert.equal((await f.pilot.tick())[0].state, 'retained'); assert.ok(f.stats().stops > 0); assert.equal(await fs.readFile(path.join(scopeRoot, 'replica'), 'utf8'), 'service data'); // NEW
    f.advance(HOSTING_RETENTION_MS); assert.equal((await f.pilot.tick())[0].state, 'expired'); await assert.rejects(fs.stat(scopeRoot), { code: 'ENOENT' }); assert.equal(await fs.readFile(memberFile, 'utf8'), 'member data'); const manifest = JSON.parse(await fs.readFile(path.join(f.root, 'scopes.json'), 'utf8')); assert.equal(manifest.entries[0].enrollment, undefined); assert.equal(manifest.entries[0].request, undefined); // CHANGE // NEW
}); // NEW
test('allowlist persists across restart and unapproved offers do not start coordination', async t => { // NEW
    const f = await fixture(t); await f.pilot.offer(f.request, { paidThrough: f.now() + 86400000 }); assert.deepEqual(await f.pilot.tick(), []); await f.pilot.close(); // NEW
    const restarted = createHostedPilot({ root: f.root, runtimeFactory: () => { throw new Error('Unapproved offers must remain idle.'); } }); try { await restarted.initialize(); assert.deepEqual(await restarted.tick(), []); } finally { await restarted.close(); } // NEW
}); // NEW
test('configured storage limits fence service execution rather than admitting new writes', async t => { // NEW
    const f = await fixture(t, { options: { maxScopeBytes: 1 } }), hosting = await f.pilot.offer(f.request, { paidThrough: f.now() + 86400000 }); await f.pilot.activate({ ...f.request, hosting }); // NEW
    const scoped = path.join(f.root, 'scopes', digest(canonical(f.request.scope))); await fs.mkdir(scoped, { recursive: true }); await fs.writeFile(path.join(scoped, 'too-big'), 'oversized'); // NEW
    const status = await f.pilot.tick(); assert.equal(status[0].state, 'unavailable'); assert.match(status[0].reason, /limit/); assert.equal(f.stats().starts, 0); // NEW
}); // NEW

test('renewal reactivates a retained replica instead of remaining fenced by the previous observed expiry', async t => { // NEW
    let observed; const f = await fixture(t, { runtime: { hostedProjectStatus: async () => ({ state: 'verified', hosting: observed }) } }); // NEW
    const original = await f.pilot.offer(f.request, { paidThrough: f.now() + 86400000 }); observed = original; await f.pilot.activate({ ...f.request, hosting: original }); await f.pilot.tick(); // NEW
    f.advance(86400000 + HOSTING_GRACE_MS); assert.equal((await f.pilot.tick())[0].state, 'retained'); // NEW
    const renewed = await f.pilot.offer(f.request, { paidThrough: f.now() + 86400000 }); observed = renewed; await f.pilot.activate({ ...f.request, hosting: renewed }); // NEW
    assert.equal((await f.pilot.tick())[0].state, 'active'); // NEW
}); // NEW

test('unconfirmed daemon shutdown cannot delete an expired hosted replica', async t => { // NEW
    let confirmed = false; const f = await fixture(t, { runtime: { stop: async () => ({ ok: confirmed, forced: false }) } }); // NEW
    const hosting = await f.pilot.offer(f.request, { paidThrough: f.now() + 86400000 }); await f.pilot.activate({ ...f.request, hosting }); await f.pilot.tick(); // NEW
    const directory = path.join(f.root, 'scopes', digest(canonical(f.request.scope))); await fs.writeFile(path.join(directory, 'must-retain'), 'unconfirmed owner'); // NEW
    f.advance(86400000 + HOSTING_GRACE_MS + HOSTING_RETENTION_MS); // NEW
    try { await assert.rejects(f.pilot.tick(), /unconfirmed/); assert.equal(await fs.readFile(path.join(directory, 'must-retain'), 'utf8'), 'unconfirmed owner'); } finally { confirmed = true; } // NEW
}); // NEW
