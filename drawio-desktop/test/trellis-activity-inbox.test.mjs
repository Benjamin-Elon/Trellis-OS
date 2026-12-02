import { projectAuthorityRecord } from '../src/main/trellis-coordinator-policy.js'; // NEW
/** Focused Phase 4 checks; accepted CSA fixtures disclose setup without replaying a season. */
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import { EventEmitter } from 'node:events'; // NEW
import { generateKeyPairSync } from 'node:crypto'; // NEW
import { createExchangeActivityIndex } from '../src/main/trellis-exchange-activity-index.js'; // NEW
import { createExchangeNotifications } from '../src/main/trellis-exchange-notifications.js'; // NEW
import { createExchangeCoordinator } from '../src/main/trellis-exchange-coordinator.js'; // NEW
import { createExchangeService } from '../src/main/trellis-exchange-service.js'; // NEW
import { activityCutoff, activitySummary, applyActivityRead, foldActivity, tradeActivityStatus } from '../src/main/trellis-exchange-activity-model.js'; // NEW
import { signRecord } from '../src/main/trellis-share-protocol.js'; // NEW
import { setup } from './helpers/csa-integration.mjs'; // NEW

const login = { identityId: 'bob', generation: 1 }; // NEW
const entry = (row, expires = Date.now() + 15000, authorized = () => true) => ({ row, expires, authorized }); // NEW

test('Activity explains the responsible owner and blocks actions while stock or a prior transfer is uncertain', () => { // NEW
    const garden = { diagramId:'bob-project', gardenId:'garden' }, trade = { parties:['alice','bob'], partyGardens:{bob:[garden]}, status:'awaiting-approval', approvals:['alice'] }; // NEW
    assert.equal(tradeActivityStatus(trade,'bob',[garden]).action,'trade.accept'); // NEW
    assert.deepEqual(tradeActivityStatus({...trade,approvals:['bob']},'bob',[garden]),{status:'Waiting for the other owner or source stock validation.'}); // NEW
    const shortage = tradeActivityStatus({...trade,status:'paused',pauseReason:'Source owner must resolve the seed shortage.'},'bob',[garden]); // NEW
    assert.equal(shortage.status,'Source owner must resolve the seed shortage.'); assert.equal(shortage.action,undefined); // NEW
    assert.deepEqual(tradeActivityStatus({...trade,handoverIntent:{id:'uncertain-transfer'}},'bob',[garden]),{status:'Waiting for the source garden to confirm handover.'}); // NEW
    assert.deepEqual(tradeActivityStatus({...trade,status:'cancelled',sourceSettlementPending:true},'bob',[garden]),{status:'Waiting for source gardens to release remaining reservations.'}); // NEW
}); // NEW

test('focused Activity files are selectable without changing complete Phase 2 or Phase 3 selections', async () => { // NEW
    const { developmentLanes, acceptanceLanes, phase3Lanes } = await import('../scripts/verify-exchange-foundation.mjs'); // NEW
    const fs = await import('node:fs/promises'), names = await fs.readdir(new URL('./',import.meta.url)); // NEW
    const files = ['trellis-activity-inbox.test.mjs','trellis-activity-inbox-electron.test.cjs','trellis-activity-inbox-runtime.test.mjs'], prior = names.filter(name=>!files.includes(name)); // NEW
    for (const [index,file] of files.entries()) assert.deepEqual(developmentLanes({file},names),[{name:['selected','electron','native'][index],files:[file],concurrency:1}]); // NEW
    assert.deepEqual(acceptanceLanes(names,true),acceptanceLanes(prior,true)); assert.deepEqual(phase3Lanes(names),phase3Lanes(prior)); // NEW
}); // NEW

test('mixed seed and CSA pages are deterministic, complete and recipient scoped across inbox and closed filters', () => { // NEW
    let time = 100, allowed = true; // NEW
    const index = createExchangeActivityIndex({ now: () => time }); // NEW
    const rows = Array.from({ length: 67 }, (_, i) => ({ id: 'row-' + String(i).padStart(2, '0'), type: i % 2 ? 'enrollment' : 'trade', at: i < 4 ? 90 : i, unread: i % 3 ? 0 : 4, ...(i % 4 ? {} : { action: i % 2 ? 'csa.collect' : 'trade.receive' }), ...(i === 63 || i === 64 ? { closed: true } : {}) })); // NEW
    const entries = new Map(rows.map(row => [row.id, entry(row, 200)])); // NEW
    entries.set('forbidden', entry({ id: 'forbidden', type: 'enrollment', unread: 99, at: 1000, action: 'csa.decide' }, 200, () => allowed && false)); // NEW
    index.replace(login, entries, true); // NEW
    let page = index.page(login), all = [...page.rows]; // NEW
    assert.equal(page.rows.length, 30); // NEW
    assert.equal(page.unread, rows.filter(row => row.unread > 0).length); // NEW
    assert.equal(page.complete, false); // NEW
    while (page.next) { page = index.page(login, { after: page.next }); all.push(...page.rows); } // NEW
    const expected = rows.filter(row => !row.closed || row.unread).sort((a, b) => Number(!!b.action) - Number(!!a.action) || b.at - a.at || a.id.localeCompare(b.id, 'en')); // NEW
    assert.deepEqual(all.map(row => row.id), expected.map(row => row.id)); // NEW
    assert.equal(new Set(all.map(row => row.id)).size, all.length); // NEW
    assert.deepEqual(index.page(login, { filter: 'closed' }).rows.map(row => row.id), ['row-64']); // NEW
    const focused = index.page(login, { focus: expected.at(-1).id }); assert.ok(focused.rows.some(row => row.id === expected.at(-1).id)); // NEW
    const token = index.page(login).next; // NEW
    assert.throws(() => index.page(login, { filter: 'closed', after: token }), { code: 'EXCHANGE_INVALID_CURSOR' }); // NEW
    entries.set('arrival', entry({ id: 'arrival', type: 'enrollment', at: 101, unread: 1 }, 200)); // NEW
    index.replace(login, entries, true); // NEW
    assert.throws(() => index.page(login, { after: token }), { code: 'EXCHANGE_INVALID_CURSOR' }); // NEW
    const next = index.page(login).next; time = 200; // NEW
    assert.throws(() => index.page(login, { after: next }), { code: 'EXCHANGE_INVALID_CURSOR' }); // NEW
    assert.equal(index.page(login).unread, 0); assert.equal(index.page(login).complete, false); // NEW
    assert.deepEqual(index.page({ identityId: 'alice', generation: 2 }).rows, []); // NEW
}); // NEW

test('production aggregation merges filtered CSA rows with seed summaries while foreground paging performs no source reads', async t => { // NEW
    const f = await setup(t); // NEW
    await f.command('publish', 'csa.publish', f.data); // NEW
    await f.command('enroll', 'csa.request', { id: 'enrollment', sizeId: 'base', count: 1, pickupId: 'pickup-2026-06-01', offerRevision: 1 }, 'bob'); // NEW
    const recipient = await f.read('bob', 'activity'); // NEW
    let allowed = true, reads = 0, commands = 0, expired = false; // NEW
    const seed = { id: 'seed-fixture', type: 'trade', unread: 1, at: 10, action: 'trade.accept', status: 'Review proposed terms.' }; // NEW
    const session = { ...login }, garden = { diagramId: 'bob-diagram', gardenId: 'garden', canTrade: true, name: 'Receiving garden' }; // NEW
    const inventories = { access: async () => {}, list: async () => { reads++; return { gardens: [garden] }; }, privateRoutes: async () => { reads++; return { routes: [{ agreementId: seed.id }] }; }, privateRequest: async () => { commands++; throw Error('Opening an inbox cannot execute an agreement.'); }, activityRow: async () => { reads++; return entry(seed, expired ? 0 : Date.now() + 15000, () => allowed); } }; // NEW
    const identities = { session: () => session, requireSession: async () => {} }; // NEW
    const communities = { exchangeDirectory: async () => {}, exchangeAvailability: async () => ({}), exchangeOperation: async () => {}, publishExchange: async () => {}, onStatus: () => () => {} }; // NEW
    const csa = { supported: () => true, refreshActivity: async () => {}, activityEntries: () => recipient.rows.map(row => entry(row, expired ? 0 : Date.now() + 15000, () => allowed)), activityComplete: () => !expired }; // NEW
    const coordinator = createExchangeCoordinator({ identities, communities, inventories, csa, preferences: () => ({ desktop: false }) }); // NEW
    const service = createExchangeService({ identities, communities, inventories, csa, coordinator, library: {}, rates: {} }); // NEW
    await coordinator.refreshActivity(session); // NEW
    const baseline = reads, page = await service.inbox({ limit: 1, expectedIdentityId: 'bob' }); // NEW
    assert.equal(page.rows.length, 1); const second = await service.inbox({ after: page.next, expectedIdentityId: 'bob' }); // NEW
    assert.deepEqual(new Set([...page.rows, ...second.rows].map(row => row.type)), new Set(['trade', 'enrollment'])); // NEW
    assert.equal(reads, baseline); assert.equal(commands, 0); // NEW
    const serialized = JSON.stringify([...page.rows, ...second.rows]); // NEW
    for (const forbidden of ['PRIVATE ADDRESS', 'allocations', 'forecastRevision', 'activityByEnrollment']) assert.equal(serialized.includes(forbidden), false); // NEW
    allowed = false; // NEW
    assert.equal((await service.inbox()).rows.length, 0); assert.equal((await service.inbox()).complete, false); // NEW
    allowed = true; expired = true; await coordinator.refreshActivity(session); // NEW
    assert.equal((await service.inbox()).rows.length, 0); // NEW
    session.identityId = 'alice'; session.generation++; // NEW
    await assert.rejects(service.inbox({ expectedIdentityId: 'bob' }), { code: 'EXCHANGE_IDENTITY_CHANGED' }); // NEW
}); // NEW

test('seed read cutoffs and exact CSA read retries preserve messages and unread reminders arriving after the captured view', async t => { // NEW
    const keys = generateKeyPairSync('ed25519'), transport = { sign: value => signRecord(value, keys.privateKey) }; // NEW
    const trade = { id: 'seed', status: 'accepted', parties: ['alice', 'bob'], lines: [] }; // NEW
    const event = { id: 'first', recordId: 'seed', at: 1, actor: 'alice', recipients: trade.parties, message: 'Private update' }; // NEW
    const snapshot = { trade, position: { epoch: 'initial' }, activity: foldActivity({}, { events: [event] }, 'seed') }; // NEW
    const through = await activityCutoff(snapshot, 'bob', transport); // NEW
    snapshot.activity = foldActivity(snapshot.activity, { events: [{ ...event, id: 'newer', at: 2 }] }, 'seed'); // NEW
    applyActivityRead(snapshot, 'bob', undefined, keys.publicKey); // NEW
    applyActivityRead(snapshot, 'bob', through, keys.publicKey); applyActivityRead(snapshot, 'bob', through, keys.publicKey); // NEW
    assert.equal(activitySummary(snapshot, 'bob', []).unread, 1); // NEW
    snapshot.position.epoch = 'successor'; assert.throws(() => applyActivityRead(snapshot, 'bob', through, keys.publicKey), /Reopen/); // NEW
    const f = await setup(t); await f.command('publish', 'csa.publish', f.data); // NEW
    await f.command('request', 'csa.request', { id: 'member', sizeId: 'base', count: 1, pickupId: 'pickup-2026-06-01', offerRevision: 1 }, 'bob'); // NEW
    const saved = (await f.read('bob')).season.activityByEnrollment.member.bob; // NEW
    await f.command('new-notice', 'csa.message', { enrollmentId: 'member', text: 'New private notice' }); // NEW
    await f.command('remind', 'csa.unread', { enrollmentId: 'member' }, 'bob'); // NEW
    const operation = { enrollmentId: 'member', through: saved.count, reminderVersion: saved.reminderVersion || 0 }; // NEW
    await f.command('read-lost-reply', 'csa.read', operation, 'bob'); await f.command('read-lost-reply', 'csa.read', operation, 'bob'); // NEW
    assert.ok((await f.read('bob', 'activity')).rows[0].unread > 0); // NEW
}); // NEW

function notifications(store = new Map()) { // NEW
    let identity = { ...login }, time = 100, work = true, ready = true, loaded; // NEW
    const sent = [], shown = [], errors = [], win = { webContents: { send: (...args) => sent.push(args) }, isMinimized: () => true, restore() {}, show() {}, focus() {} }; // NEW
    class Toast extends EventEmitter { static isSupported() { return true; } constructor(options) { super(); this.options = options; } show() { shown.push(this); } close() { this.emit('close'); } } // NEW
    const controller = createExchangeNotifications({ store, Notification: Toast, session: () => identity, acceptsWork: () => work, windows: () => ready ? [win] : [], canNotifyWindow: () => true, isReadyWindow: () => ready, createWindow: () => win, bindWindowLoad: (_win, callback) => { loaded = callback; }, now: () => time, onError: error => errors.push(error.message) }); // NEW
    return { controller, store, shown, sent, errors, poll: rows => controller.poll(async () => ({ session: { ...identity }, rows, complete: true })), identity: value => { identity = value; }, time: value => { time = value; }, ready: value => { ready = value; }, loaded: () => loaded?.(), work: value => { work = value; } }; // NEW
} // NEW

test('local notification preferences survive controller restart and stay isolated by identity and profile', async () => { // NEW
    const f = notifications(); // NEW
    assert.deepEqual(f.controller.preferences('bob'), { desktop: false }); // NEW
    f.controller.preferences('bob', true); // NEW
    assert.equal(notifications(f.store).controller.preferences('bob').desktop, true); // NEW
    assert.equal(f.controller.preferences('alice').desktop, false); // NEW
    assert.equal(notifications().controller.preferences('bob').desktop, false); // NEW
    const row = { id: 'csa-row', at: 1, messageVersion: 1, unread: 1 }; // NEW
    await f.poll([row]); assert.equal(f.shown.length, 0); // NEW
    f.time(101); await f.poll([{ ...row, messageVersion: 2, at: 101 }]); assert.equal(f.shown.length, 1); // NEW
    assert.deepEqual(f.shown[0].options, { title: 'Trellis', body: 'You have new Grand Exchange activity.' }); // NEW
    await f.poll([{ ...row, messageVersion: 2, unread: 9 }]); assert.equal(f.shown.length, 1); // NEW
    f.controller.preferences('bob', false); await f.poll([{ ...row, messageVersion: 3 }]); assert.equal(f.shown.length, 1); // NEW
}); // NEW

test('notification click targets remain authorized across identity switches, delayed window load and quit', async () => { // NEW
    const f = notifications(), row = { id: 'seed-target', at: 1, messageVersion: 1, unread: 1 }; // NEW
    f.controller.preferences('bob', true); await f.poll([row]); f.time(101); // NEW
    const toast = await f.poll([{ ...row, at: 101, messageVersion: 2 }]); toast.emit('click'); // NEW
    assert.deepEqual(f.sent, [['trellisExchangeOpenActivity', 'seed-target']]); // NEW
    f.identity({ identityId: 'alice', generation: 2 }); toast.emit('click'); assert.equal(f.sent.length, 1); // NEW
    f.identity({ ...login, generation: 3 }); await f.poll([row]); f.time(102); // NEW
    f.ready(false); const delayed = await f.poll([{ ...row, at: 102, messageVersion: 2 }]); delayed.emit('click'); // NEW
    f.identity(null); f.loaded(); assert.equal(f.sent.length, 1); // NEW
    f.identity({ ...login, generation: 3 }); f.work(false); delayed.emit('click'); assert.equal(f.sent.length, 1); // NEW
    delayed.emit('failed', {}, 'OS delivery rejected'); assert.deepEqual(f.errors, ['OS delivery rejected']); // NEW
    f.controller.close(); // NEW
}); // NEW

test('authorized Activity accepts omitted empty page IDs without accepting another garden scope', async t => { // NEW
 const { channelFixture } = await import('./helpers/exchange-integration.mjs'); // NEW
 const { createSeedChannelPolicy } = await import('../src/main/trellis-exchange-channel-policy.js'); // NEW
 const { announceActivityEndpoint, publishActivityViews, readActivityView } = await import('../src/main/trellis-exchange-activity-transport.js'); // NEW
 const { writeAtomic } = await import('../src/main/trellis-syncthing-service.js'); // NEW
 const f = await channelFixture(t); // NEW
 const policy = createSeedChannelPolicy({ agreement:f.agreement, transport:f.alice.transport, isOnline:()=>true, authority:async anchor=>{const source=Object.values(f.gardens).find(source=>source.anchor.shareId===anchor.shareId),evidence=await source.evidence();return {evidence,position:projectAuthorityRecord(evidence.payload.coordination).payload.parent,coordinatorEndpoint:await source.transport.endpoint()};} }); // NEW
 await announceActivityEndpoint(f.directory,f.bob.transport,writeAtomic,async()=>{}); // NEW
 await publishActivityViews({directory:f.directory,agreement:f.agreement,origin:f.getOrigin(),readPolicy:async nonce=>f.preparePolicy(await policy.read(nonce)),transport:f.alice.transport,writeAtomic,publish:async()=>{},isOnline:()=>true,now:()=>100}); // NEW
 const state=await f.alice.store.snapshot(),route={agreementId:f.agreement.id,originAnchor:f.alice.anchor,originGarden:f.alice.garden,originPosition:{epoch:state.epoch,sequence:state.sequence,hash:state.headHash,deviceId:f.alice.deviceId},coordinatorEndpoint:await f.alice.transport.endpoint(),localGardens:[f.bob.garden]}; // NEW
 const read=selected=>readActivityView({directory:f.directory,route:selected,identityId:'bob',deviceId:f.bob.deviceId,transport:f.bob.transport,now:()=>100}); // NEW
 assert.equal((await read(route))?.row.id,f.agreement.id); // NEW
 assert.equal(await read({...route,localGardens:[{...f.bob.garden,pageId:'different-page'}]}),null); // NEW
}); // NEW
