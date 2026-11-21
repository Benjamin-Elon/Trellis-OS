import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import { generateKeyPairSync } from 'node:crypto'; // NEW
import { activityCutoff, activitySummary, applyActivityRead, foldActivity } from '../src/main/trellis-exchange-activity-model.js'; // NEW
import { createExchangeActivityIndex, createExchangeAlertTracker } from '../src/main/trellis-exchange-activity-index.js'; // NEW
import { signRecord } from '../src/main/trellis-share-protocol.js'; // NEW

const trade = { id: 'trade', status: 'delivered', parties: ['alice', 'bob'], approvals: ['alice'], lines: [] }; // NEW
const login = { identityId: 'bob', generation: 1 }; // NEW

test('read cutoffs exclude newer arrivals, preserve concurrent unread reminders and bind identity', async () => { // NEW
    const { privateKey, publicKey } = generateKeyPairSync('ed25519'), transport = { sign: value => signRecord(value, privateKey) }; // NEW
    const position = { epoch: 'epoch-1' }; // NEW
    const event = { id: 'sent', recordId: trade.id, at: 1, actor: 'alice', recipients: trade.parties, message: 'Seed request sent' }; // NEW
    const snapshot = { trade, position, activity: foldActivity({}, { events: [event] }, trade.id) }; // NEW
    assert.equal(activitySummary(snapshot, 'alice', []).unread, 0); // NEW
    assert.equal(activitySummary(snapshot, 'bob', []).action, 'trade.accept'); // NEW
    const through = await activityCutoff(snapshot, 'bob', transport); // NEW
    assert.throws(() => applyActivityRead(snapshot, 'alice', through, publicKey), /reopen/i); // NEW
    snapshot.activity = foldActivity(snapshot.activity, { events: [{ ...event, id: 'next', at: 2 }] }, trade.id); // NEW
    applyActivityRead(snapshot, 'bob', through, publicKey); // NEW
    assert.equal(activitySummary(snapshot, 'bob', []).unread, 1); // NEW
    const latest = await activityCutoff(snapshot, 'bob', transport); applyActivityRead(snapshot, 'bob', undefined, publicKey); // NEW
    applyActivityRead(snapshot, 'bob', latest, publicKey); // NEW
    assert.equal(activitySummary(snapshot, 'bob', []).unread, 1); // NEW
    applyActivityRead(snapshot, 'bob', await activityCutoff(snapshot, 'bob', transport), publicKey); // NEW
    assert.equal(activitySummary(snapshot, 'bob', []).unread, 0); // NEW
    assert.equal(snapshot.activity.bob.read, 2); // NEW
}); // NEW

test('paging prioritizes actionable rows, hides unauthorized data and scopes cursors', () => { // NEW
    let allowed = true, now = 100; const index = createExchangeActivityIndex({ now: () => now }); // NEW
    const entry = (id, at, extra = {}, authorized = () => true) => ({ authorized, expires: 300, row: { id, at, unread: 0, ...extra } }); // NEW
    const entries = [entry('later', 8), entry('earlier', 1, { action: 'trade.accept', unread: 2 }, () => allowed), entry('closed', 5, { closed: true })]; // NEW
    index.replace(login, new Map(entries.map(item => [item.row.id, item])), true); // NEW
    const page = index.page(login, { limit: 1 }); // NEW
    assert.deepEqual(page.rows.map(row => row.id), ['earlier']); assert.equal(page.unread, 1); // NEW
    assert.deepEqual(index.page(login, { after: page.next }).rows.map(row => row.id), ['later']); // NEW
    assert.deepEqual(index.page(login, { filter: 'closed' }).rows.map(row => row.id), ['closed']); // NEW
    allowed = false; assert.throws(() => index.page(login, { after: page.next }), { code: 'EXCHANGE_INVALID_CURSOR' }); // NEW
    assert.equal(index.page(login).unread, 0); assert.equal(index.page(login).complete, false); // NEW
    now = 300; assert.deepEqual(index.page(login).rows, []); // NEW
    assert.deepEqual(index.page({ ...login, generation: 2 }).rows, []); // NEW
}); // NEW

test('desktop alert baseline suppresses backlog, own echoes and manual unread changes', () => { // NEW
    const tracker = createExchangeAlertTracker(), row = { id: 'trade', messageVersion: 1, actionVersion: '', unread: 1 }; // NEW
    assert.deepEqual(tracker.arrivals(login, false, [row]), []); // NEW
    assert.deepEqual(tracker.arrivals(login, true, [row]), []); // NEW
    assert.deepEqual(tracker.arrivals(login, true, [{ ...row, unread: 2 }]), []); // NEW
    assert.deepEqual(tracker.arrivals(login, true, [{ ...row, messageVersion: 2 }]), ['trade']); // NEW
    assert.deepEqual(tracker.arrivals(login, true, [{ ...row, messageVersion: 2, actionVersion: 'receive' }]), ['trade']); // NEW
    assert.deepEqual(tracker.arrivals({ ...login, generation: 2 }, true, [row]), []); // NEW
}); // NEW
