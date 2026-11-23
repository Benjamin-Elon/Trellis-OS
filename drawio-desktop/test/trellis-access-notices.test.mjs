/** Access notices are signed transition records, not another source of garden authority. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import crypto from 'node:crypto'; // NEW
import { createAccessNoticeStore, newerAccessEvidence, reduceAccessNotices } from '../src/main/trellis-access-notices.js'; // NEW

async function fixture(t) { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-access-notices-')), session = { identityId: 'alice', generation: 1 }; // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-access-notices-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    let fail = false; // NEW
    const identities = { session: () => session, metadataRoot: () => root, signAction: async (kind, value) => { if (fail) throw new Error('Signing unavailable'); return { payload: { ...value, kind, identityId: session.identityId, id: crypto.randomUUID() } }; }, communityArchive: async (operation, value) => operation === 'seal' ? { ciphertext: Buffer.from(JSON.stringify(value)).toString('base64') } : JSON.parse(Buffer.from(value.ciphertext, 'base64')) }; // NEW
    const verifiedRecords = async (_identityId, directory) => { const files = await fs.readdir(directory).catch(e => { if (e.code === 'ENOENT') return []; throw e; }); return Promise.all(files.filter(name => name.endsWith('.json')).map(async name => JSON.parse(await fs.readFile(path.join(directory, name), 'utf8')))); }; // NEW
    const create = () => createAccessNoticeStore({ identities, verifiedRecords }), store = create(); // NEW
    const count = async () => (await verifiedRecords('alice', path.join(root, 'access-notices'))).length; // NEW
    return { root, session, store, create, count, failSigning: value => { fail = value; }, records: () => verifiedRecords('alice', path.join(root, 'access-notices')) }; // NEW
} // NEW
const observation = (accessible, sequence, fields = {}) => ({ entityType: 'garden', entityId: 'garden', accessible, evidence: { source: 'garden:share', epoch: 'epoch', sequence, hash: 'head-' + sequence }, display: { name: 'Original garden', classification: 'shared', communityId: 'community', communityName: 'Original community', path: '/private/file', members: ['PRIVATE'] }, ...fields }); // NEW
const one = snapshot => [...snapshot.notices.values()][0]; // NEW

test('unchanged listings write nothing, while one verified loss survives observations and restart', async t => { // NEW
    const f = await fixture(t); await f.store.observe(f.session, [observation(true, 1)]); await f.store.observe(f.session, [observation(true, 2)]); assert.equal(await f.count(), 0); // NEW
    const first = one(await f.store.observe(f.session, [observation(false, 3, { display: { name: 'Changed after removal', classification: 'private' } })])); // CHANGE
    for (const sequence of [3, 4, 10]) assert.equal(one(await f.store.observe(f.session, [observation(false, sequence)])).lossId, first.lossId); // NEW
    assert.equal(await f.count(), 1); assert.equal(one(await f.create().read(f.session)).lossId, first.lossId); // NEW
    const view = f.store.publicNotices(await f.store.read(f.session))[0]; assert.equal(view.display.name, 'Original garden'); assert.equal(view.display.classification, 'shared'); assert.equal(view.display.communityId, 'community'); assert.equal(view.display.path, undefined); assert.equal(view.display.members, undefined); assert.equal(view.evidence, undefined); // CHANGE
}); // NEW

test('only verified newer restoration creates an opportunity for a distinct subsequent cycle', async t => { // NEW
    const f = await fixture(t), first = one(await f.store.observe(f.session, [observation(false, 5)])); // NEW
    await f.store.dismiss(f.session, first); await f.store.observe(f.session, [observation(true, 4)]); assert.equal(one(await f.store.read(f.session)).restored, false); // NEW
    const restored = one(await f.store.observe(f.session, [observation(true, 6)])); assert.equal(restored.restored, true); // NEW
    await f.store.observe(f.session, [observation(false, 5)]); assert.equal(one(await f.store.read(f.session)).restored, true, 'a late negative response cannot start another loss'); // NEW
    const next = one(await f.store.observe(f.session, [observation(false, 7)])); assert.notEqual(next.lossId, first.lossId); assert.equal(next.cycle, 2); assert.equal(next.dismissed, false); assert.equal(next.request, null); // NEW
    await assert.rejects(f.store.dismiss(f.session, first), /status changed/); // NEW
}); // NEW

test('community dismissal targets current revoked children, preserves other gardens, and synchronizes out of order', async t => { // NEW
    const f = await fixture(t); await f.store.observe(f.session, [observation(false, 2), observation(false, 2, { entityId: 'elsewhere', display: { name: 'Other', communityId: 'other' } }), observation(false, 2, { entityType: 'community', entityId: 'community', display: { name: 'Community', gardenIds: ['garden'] } })]); // NEW
    const snapshot = await f.store.read(f.session), group = [...snapshot.notices.values()].find(n => n.entityType === 'community'); // NEW
    const result = await f.store.dismiss(f.session, group); assert.equal(result.dismissedLossIds.length, 2); // NEW
    const reduced = reduceAccessNotices((await f.records()).reverse(), 'alice'), rows = [...reduced.values()]; // NEW
    assert.equal(rows.find(n => n.entityId === 'garden').dismissed, true); assert.equal(rows.find(n => n.entityId === 'elsewhere').dismissed, false); // NEW
    assert.deepEqual([...reduceAccessNotices(await f.records(), 'alice').values()], rows); // NEW
    await f.create().dismiss(f.session, group); assert.equal(await f.count(), 4, 'a paired retry of dismissal is write-free'); // NEW
}); // NEW

test('a durable encrypted request intent is single-use across clicks, restarts and paired retries', async t => { // NEW
    const f = await fixture(t), notice = one(await f.store.observe(f.session, [observation(false, 2)])), intent = { id: 'fixed-operation', note: 'PRIVATE REQUEST NOTE' }; // NEW
    f.failSigning(true); await assert.rejects(f.store.queueRequest(f.session, { entityId: 'garden', lossId: notice.lossId, requestId: 'request', intent }), /Signing unavailable/); f.failSigning(false); // NEW
    assert.equal(one(await f.store.read(f.session)).request, null); // NEW
    const queued = await f.store.queueRequest(f.session, { entityId: 'garden', lossId: notice.lossId, requestId: 'request', intent }); // NEW
    const retried = await f.create().queueRequest(f.session, { entityId: 'garden', lossId: notice.lossId, requestId: 'different', intent: { note: 'Different body' } }); assert.deepEqual(retried, queued); // NEW
    assert.equal(await f.count(), 2); assert.equal(JSON.stringify(await f.records()).includes('PRIVATE REQUEST NOTE'), false); // NEW
    assert.deepEqual(await f.store.openIntent(f.session, { ...notice, request: queued }), intent); // NEW
    await f.store.requestTransition(f.session, notice.lossId, 'request', 'denied'); await f.store.requestTransition(f.session, notice.lossId, 'request', 'pending'); assert.equal(await f.count(), 3); // NEW
    await f.store.dismiss(f.session, notice); const saved = one(await f.create().read(f.session)); assert.equal(saved.request.requestId, 'request'); assert.equal(saved.request.status, 'denied'); assert.equal(saved.dismissed, true); // NEW
    await assert.rejects(f.store.queueRequest(f.session, { entityId: 'garden', lossId: notice.lossId, requestId: 'another', intent }), /status changed/); // NEW
}); // NEW

test('approval status never restores access, and stale loss actions cannot consume a new cycle', async t => { // NEW
    const f = await fixture(t), first = one(await f.store.observe(f.session, [observation(false, 2)])); // NEW
    await f.store.queueRequest(f.session, { entityId: 'garden', lossId: first.lossId, requestId: 'request', intent: {} }); await f.store.requestTransition(f.session, first.lossId, 'request', 'approved'); // NEW
    assert.equal(one(await f.store.read(f.session)).restored, false); // NEW
    await f.store.observe(f.session, [observation(true, 3)]); const next = one(await f.store.observe(f.session, [observation(false, 4)])); // NEW
    await assert.rejects(f.store.queueRequest(f.session, { entityId: 'garden', lossId: first.lossId, requestId: 'old', intent: {} }), /status changed/); assert.equal(next.request, null); // NEW
}); // NEW

test('device-only revocation is scoped and requires verified restoration on that device', async t => { // NEW
    const f = await fixture(t); await f.store.observe(f.session, [observation(false, 2, { deviceId: 'removed-device' })]); // NEW
    assert.equal(f.store.publicNotices(await f.store.read(f.session), { deviceId: 'other-device' }).length, 0); // NEW
    assert.equal(f.store.publicNotices(await f.store.read(f.session), { deviceId: 'removed-device' })[0].deviceOnly, true); // NEW
    await f.store.observe(f.session, [observation(true, 3)]); assert.equal(one(await f.store.read(f.session)).restored, false); // NEW
    await f.store.observe(f.session, [observation(true, 3, { deviceId: 'removed-device' })]); assert.equal(one(await f.store.read(f.session)).restored, true); // NEW
}); // NEW

test('accepted epoch ancestry and coordinator replacement fence older evidence', () => { // NEW
    const prior = observation(false, 10).evidence; // NEW
    assert.equal(newerAccessEvidence({ ...prior, epoch: 'unrelated', sequence: 100 }, prior), false); // NEW
    assert.equal(newerAccessEvidence({ ...prior, epoch: 'successor', sequence: 1, ancestors: [{ epoch: prior.epoch, sequence: 10 }] }, prior), true); // NEW
    assert.equal(newerAccessEvidence({ ...prior, source: 'garden:replacement', replacesSource: prior.source, sequence: 0 }, prior), true); // NEW
    assert.equal(newerAccessEvidence({ ...prior, membershipVersion: 2 }, { ...prior, membershipVersion: 1 }), true); // NEW
    assert.equal(newerAccessEvidence({ ...prior, sequence: 100, membershipVersion: 1 }, { ...prior, membershipVersion: 2 }), false); // NEW
}); // NEW

test('identity-generation changes prevent late notice publication', async t => { // NEW
    const f = await fixture(t), stale = { ...f.session }; f.session.generation++; // NEW
    await assert.rejects(f.store.observe(stale, [observation(false, 2)]), /active identity changed/); assert.equal(await f.count(), 0); // NEW
}); // NEW

test('late positive and negative completions cannot reverse a newer in-process observation', async t => { // NEW
    const f = await fixture(t); await f.store.observe(f.session, [observation(true, 5)]); await f.store.observe(f.session, [observation(false, 4)]); assert.equal(await f.count(), 0); // NEW
    await f.store.observe(f.session, [observation(false, 6)]); await f.store.observe(f.session, [observation(false, 10)]); await f.store.observe(f.session, [observation(true, 8)]); // NEW
    assert.equal(one(await f.store.read(f.session)).restored, false); assert.equal(await f.count(), 1); // NEW
    await f.store.observe(f.session, [observation(true, 11)]); assert.equal(one(await f.store.read(f.session)).restored, true); // NEW
}); // NEW

test('paired first observations derive the same cycle and conflicting offline submissions keep one request ID', async t => { // NEW
    const left = await fixture(t), right = await fixture(t), a = one(await left.store.observe(left.session, [observation(false, 2)])), b = one(await right.store.observe(right.session, [observation(false, 3)])); // NEW
    assert.equal(a.lossId, b.lossId); const requestId = 'access-' + a.lossId; // NEW
    await left.store.queueRequest(left.session, { entityId: 'garden', lossId: a.lossId, requestId, intent: { note: 'Left' } }); await right.store.queueRequest(right.session, { entityId: 'garden', lossId: b.lossId, requestId, intent: { note: 'Right' } }); // NEW
    const merged = one({ notices: reduceAccessNotices([...(await left.records()), ...(await right.records())], 'alice') }); assert.equal(merged.request.requestId, requestId); assert.equal(merged.request.conflict, true); assert.equal(merged.request.status, 'unavailable'); // NEW
}); // NEW

test('a group dismissal also covers a concrete child cycle whose signed loss arrives later', async t => { // NEW
    const f = await fixture(t); await f.store.observe(f.session, [observation(false, 2), observation(false, 2, { entityType: 'community', entityId: 'community', display: { name: 'Community', gardenIds: ['garden'] } })]); // NEW
    const records = await f.records(), child = records.find(r => r.payload.notice.entityType === 'garden'), group = [...(await f.store.read(f.session)).notices.values()].find(n => n.entityType === 'community'); // NEW
    const childPath = path.join(f.root, 'access-notices', child.payload.id + '.json'); await fs.unlink(childPath); const result = await f.store.dismiss(f.session, group); assert.ok(result.dismissedLossIds.includes(child.payload.notice.lossId)); // NEW
    await fs.writeFile(childPath, JSON.stringify(child)); assert.equal([...(await f.create().read(f.session)).notices.values()].find(n => n.entityType === 'garden').dismissed, true); // NEW
}); // NEW

test('retained locations use the current reference city without rewriting loss records', async t => { // NEW
    const f = await fixture(t), city = { cityId: 'source', name: 'Source', latitude: 0, longitude: 0 }; // NEW
    const snapshot = await f.store.observe(f.session, [observation(false, 2, { display: { name: 'Garden', moduleCities: [city] } })]); // NEW
    assert.equal(f.store.publicNotices(snapshot, { referenceCity: city })[0].display.distanceKm, 0); // NEW
    const distance = f.store.publicNotices(snapshot, { referenceCity: { ...city, cityId: 'other', longitude: 1 } })[0].display.distanceKm; assert.ok(distance > 100 && distance < 120); // NEW
    assert.equal(f.store.publicNotices(snapshot, { referenceCity: null })[0].display.distanceKm, null); assert.equal(await f.count(), 1); // NEW
}); // NEW
