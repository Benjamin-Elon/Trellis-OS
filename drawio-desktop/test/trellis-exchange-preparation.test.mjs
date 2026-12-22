/** Legacy preparation, compensation and restart compatibility. */ // CHANGE
import test from "node:test"; // CHANGE
import assert from "node:assert/strict"; // CHANGE
import fs from "node:fs/promises"; // CHANGE
import path from "node:path"; // CHANGE
import { digest, inspectDiagram, signRecord } from "../src/main/trellis-share-protocol.js"; // CHANGE
import { createTradePreparation, tradeTermsDigest } from "../src/main/trellis-exchange-preparation.js"; // CHANGE
import { createExchangeOrigin } from "../src/main/trellis-exchange-origin.js"; // CHANGE
import { writeImmutable } from "../src/main/trellis-syncthing-service.js"; // CHANGE
import { S, E, seedsOf, offline, fixture, correctStock, sourcePortFixture, withSourcePolling, runtimeFixture, waitForPreparation } from './helpers/exchange-integration.mjs'; // CHANGE

test('independent accepted garden stores prepare barter before origin acceptance, without debit or premature acceptance', async t => { // NEW
    const f = await fixture(t), coordinator = f.create(), started = await coordinator.begin('trade', f.bindings); // NEW
    assert.equal(started.trade.status, 'awaiting-validation'); assert.equal(f.calls.length, 0); assert.equal(started.preparation.phase, 'preparing'); // NEW
    const accepted = await f.drain(coordinator); assert.equal(accepted.trade.status, 'accepted'); assert.ok(accepted.trade.acceptedOrder > 0); // NEW
    for (const source of Object.values(f.gardens)) { const stock = seedsOf(await source.store.snapshot()); assert.equal(stock.items[0].seeds, 100); assert.equal(Object.values(stock.reservations)[0].status, 'reserved'); } // NEW
    assert.equal(f.calls.filter(call => call.kind === 'prepare').length, 2); const sequence = (await f.alice.store.snapshot()).sequence; await f.create().advance('trade'); assert.equal((await f.alice.store.snapshot()).sequence, sequence); // NEW
}); // NEW

test('free seed acceptance also requires the receiving side approval while reserving only the outgoing whole line', async t => { // NEW
    const f = await fixture(t, { free: true }), coordinator = f.create(); // NEW
    await assert.rejects(coordinator.begin('trade', [f.bindings[0]]), /both trade sides/); // NEW
    await coordinator.begin('trade', f.bindings); const accepted = await f.drain(coordinator); // NEW
    assert.equal(accepted.trade.status, 'accepted'); assert.equal(f.calls.filter(call => call.kind === 'prepare').length, 1); assert.equal(Object.keys(seedsOf(await f.bob.store.snapshot()).reservations).length, 0); // NEW
}); // NEW

test('accepted source coverage pauses and resumes unchanged trades without rewriting approval, quantities or acceptance order', async t => { // NEW
    const f = await fixture(t, { free: true }), coordinator = f.create(); await coordinator.begin('trade', f.bindings); const original = await f.drain(coordinator); // NEW
    await correctStock(f.alice, -5, 'garden-negative-stock'); const paused = await coordinator.revalidate('trade'); // NEW
    assert.equal(paused.trade.status, 'paused'); assert.deepEqual(paused.trade.affectedLines, [0]); assert.match(paused.trade.pauseReason, /Garden work/); assert.equal(paused.trade.acceptedOrder, original.trade.acceptedOrder); // NEW
    assert.equal(tradeTermsDigest(paused.trade), f.termsDigest); assert.deepEqual(paused.trade.approvals, original.trade.approvals); assert.equal(seedsOf(await f.alice.store.snapshot()).items[0].seeds, -5); // NEW
    const before = (await f.alice.store.snapshot()).sequence; await coordinator.revalidate('trade'); assert.equal((await f.alice.store.snapshot()).sequence, before, 'unchanged coverage adds no accepted writes'); // NEW
    await correctStock(f.alice, 100, 'garden-restored-stock'); const resumed = await f.create().revalidate('trade'); assert.equal(resumed.trade.status, 'accepted'); assert.equal(resumed.trade.acceptedOrder, original.trade.acceptedOrder); assert.equal(resumed.trade.pauseReason, undefined); // NEW
}); // NEW

test('receiving-only approval revocation pauses future handovers and invalid or unavailable source evidence never fabricates coverage', async t => { // NEW
    const f = await fixture(t, { free: true }), coordinator = f.create(); await coordinator.begin('trade', f.bindings); await f.drain(coordinator); const inspect = f.sources.inspect; // NEW
    f.sources.inspect = async source => { const result = await inspect(source); if (source.party === 'bob') result.gardenEvidence = signRecord({ ...result.gardenEvidence.payload, members: [], exchangeScopes: [] }, f.bob.keys.privateKey); return result; }; // NEW: the trusted source coordinator attests its current human access loss independently of its technical coordination role.
    const paused = await coordinator.revalidate('trade'); assert.equal(paused.trade.status, 'paused'); assert.deepEqual(paused.trade.affectedLines, [0]); assert.match(paused.trade.pauseReason, /no longer authorized/); // NEW
    const before = (await f.alice.store.snapshot()).sequence; f.sources.inspect = async () => { throw offline(); }; await assert.rejects(coordinator.revalidate('trade'), { code: 'EXCHANGE_OFFLINE' }); assert.equal((await f.alice.store.snapshot()).sequence, before); // NEW
    f.sources.inspect = async source => { const result = await inspect(source); result.inventoryRecord.payload.termsDigest = 'b'.repeat(64); return result; }; await assert.rejects(coordinator.revalidate('trade'), /Invalid current source/); assert.equal((await f.alice.store.snapshot()).sequence, before); // NEW
}); // NEW

test('coverage reconciliation preserves already handed-over whole lines while pausing the remaining barter obligation', async t => { // NEW
    const f = await fixture(t), coordinator = f.create(); await coordinator.begin('trade', f.bindings); await f.drain(coordinator); // NEW
    const snapshot = await f.origin.read(), source = await f.alice.store.snapshot(), reservation = seedsOf(source).reservations['reservation-0']; // NEW
    await f.alice.store.inventoryCommand('physical-handover', f.alice.userId, { kind: 'handover', garden: f.alice.garden, actorIdentityId: 'alice', agreementId: 'trade', termsDigest: f.termsDigest, reservationId: 'reservation-0', expectedGeneration: reservation.generation, expectedPosition: { epoch: source.epoch, sequence: source.sequence }, lines: reservation.transferLines }, 'permanent-whole-line'); // NEW
    await f.origin.commit('trade', 'observe-permanent-line', digest('observe-permanent-line'), current => { const state = E.apply(current.state, { id: 'observe-permanent-line', kind: 'trade.handover', target: 'trade', at: 4, data: { line: 0 } }, { identityId: 'alice', can: garden => E.sameGarden(garden, f.alice.garden), inventoryReceiptVerified: () => true }); return { ...current, state, trade: state.trades.trade }; }); // NEW: this fixture observes the actual accepted source handover; renderer commands still cannot supply this evidence.
    await correctStock(f.bob, 10, 'remaining-line-shortage'); const paused = await coordinator.revalidate('trade'); assert.equal(paused.trade.status, 'paused'); assert.deepEqual(paused.trade.affectedLines, [1]); assert.deepEqual(paused.trade.handovers, [0]); assert.equal(paused.trade.acceptedOrder, snapshot.trade.acceptedOrder); // NEW
    assert.equal(seedsOf(await f.alice.store.snapshot()).items[0].seeds, 30); assert.equal(seedsOf(await f.alice.store.snapshot()).reservations['reservation-0'].status, 'handed-over'); // NEW
    await correctStock(f.bob, 100, 'remaining-line-restored'); const resumed = await coordinator.revalidate('trade'); assert.equal(resumed.trade.status, 'handing-over'); assert.deepEqual(resumed.trade.handovers, [0]); assert.equal(seedsOf(await f.alice.store.snapshot()).items[0].seeds, 30); // NEW
}); // NEW

test('lost reservation replies and a crash after durable origin progress recover by exact ID across new coordinator instances', async t => { // NEW
    const f = await fixture(t), send = f.sources.command, commit = f.origin.commit; let lostSource = false, lostOrigin = false; // NEW
    f.sources.command = async (...args) => { const result = await send(...args); if (!lostSource && args[1].kind === 'prepare') { lostSource = true; throw new Error('Connection lost after source acceptance.'); } return result; }; // NEW
    f.origin.commit = async (...args) => { const result = await commit(...args); if (!lostOrigin && result.preparation.sources.some(source => source.steps.some(step => step.delivery === 'uncertain'))) { lostOrigin = true; throw new Error('Origin reply lost after its accepted write.'); } return result; }; // NEW
    await f.create().begin('trade', f.bindings); await f.create().advance('trade'); await assert.rejects(f.create().advance('trade'), /Origin reply lost/); // NEW
    assert.equal((await f.origin.read()).trade.status, 'awaiting-validation'); const accepted = await f.drain(); // NEW
    assert.equal(accepted.trade.status, 'accepted'); assert.equal(f.calls.filter(call => call.source === 'alice' && call.kind === 'prepare').length, 1); assert.equal(new Set(f.calls.map(call => call.id)).size, 2); // NEW
}); // NEW

test('a failed second preparation compensates reserved and never-prepared lines, including a lost cleanup reply', async t => { // NEW
    const f = await fixture(t, { bobStock: 30 }), send = f.sources.command; let lostRelease = false; // NEW
    f.sources.command = async (...args) => { const result = await send(...args); if (!lostRelease && args[1].kind === 'release' && result.state === 'accepted') { lostRelease = true; throw new Error('Cleanup reply lost.'); } return result; }; // NEW
    await f.create().begin('trade', f.bindings); const recovered = await f.drain(); // NEW
    assert.equal(recovered.preparation.phase, 'recovered'); assert.equal(recovered.trade.status, 'awaiting-validation'); assert.match(recovered.preparation.failure, /published plan|stock/); // NEW
    assert.equal(seedsOf(await f.alice.store.snapshot()).reservations['reservation-0'].status, 'released'); assert.equal(seedsOf(await f.alice.store.snapshot()).items[0].seeds, 100); assert.equal(seedsOf(await f.bob.store.snapshot()).items[0].seeds, 30); // NEW
    assert.equal(f.calls.filter(call => call.source === 'alice' && call.kind === 'release').length, 1); assert.equal(Object.values(seedsOf(await f.bob.store.snapshot()).receipts).filter(row => row.kind === 'cancelled-reservation').length, 1); // NEW
    const failed = f.calls.find(call => call.source === 'bob' && call.kind === 'prepare'), late = await send(f.bindings[1], f.commands.get(failed.id), failed.id); assert.equal(late.state, 'rejected'); assert.match(late.reason, /cancelled/); // NEW
}); // NEW

test('pending exact outcomes block both retries and compensation, and unchanged pending polls write no new origin decisions', async t => { // NEW
    const f = await fixture(t), lookup = f.sources.lookup; await f.create().begin('trade', f.bindings); await f.create().advance('trade'); // NEW
    f.sources.lookup = async () => ({ state: 'pending' }); const before = (await f.alice.store.snapshot()).sequence; // NEW
    await f.create().advance('trade'); await f.create().advance('trade'); assert.equal(f.calls.length, 0); assert.equal((await f.alice.store.snapshot()).sequence, before); // NEW
    f.sources.lookup = lookup; await f.drain(); assert.equal((await f.origin.read()).trade.status, 'accepted'); // NEW
}); // NEW

test('unavailable final authority remains pending; changed source coverage starts durable recovery before acceptance', async t => { // NEW
    const f = await fixture(t), coordinator = f.create(); await coordinator.begin('trade', f.bindings); // NEW
    await f.drain(coordinator, snapshot => snapshot.preparation.sources.every(source => source.steps.every(step => step.status === 'reserved'))); // NEW
    const inspect = f.sources.inspect; f.sources.inspect = async () => { throw offline(); }; const before = (await f.alice.store.snapshot()).sequence; // NEW
    await assert.rejects(coordinator.advance('trade'), { code: 'EXCHANGE_OFFLINE' }); assert.equal((await f.alice.store.snapshot()).sequence, before); assert.equal((await f.origin.read()).trade.status, 'awaiting-validation'); // NEW
    f.sources.inspect = inspect; const previous = await f.bob.store.snapshot(), parsed = inspectDiagram(previous.xml), cell = parsed.cells.find(cell => cell.id === 'garden'), stock = seedsOf(previous); stock.items[0].seeds = -5; cell.node.setAttribute(S.ATTR, JSON.stringify(stock)); // NEW
    await f.bob.store.action('stock-editor', f.bob.userId, { kind: 'open-view', explicitRefresh: true }); const saved = await f.bob.store.action('stock-editor', f.bob.userId, { kind: 'save', baseXml: previous.xml, xml: parsed.document.serialize(), explicitRefresh: true }); assert.equal(saved.ok, true, saved.reason); // NEW
    const recovered = await f.drain(); assert.equal(recovered.preparation.phase, 'recovered'); assert.equal(recovered.trade.status, 'awaiting-validation'); assert.equal(seedsOf(await f.bob.store.snapshot()).items[0].seeds, -5); assert.equal(seedsOf(await f.alice.store.snapshot()).items[0].seeds, 100); // NEW
}); // NEW

test('restart after every durable origin preparation and compensation step preserves exact source effects', async t => { // NEW
    for (const [mode, checkpoints] of [['accept', 5], ['compensate', 8]]) { // NEW
        for (let crashAt = 1; crashAt <= checkpoints; crashAt++) await t.test(mode + ' origin write ' + crashAt, async t => { // NEW
            const f = await fixture(t, { bobStock: mode === 'accept' ? 100 : 30 }), commit = f.origin.commit; let writes = 0, crashed = false; // NEW
            f.origin.commit = async (...args) => { const accepted = await commit(...args); if (++writes === crashAt) { crashed = true; f.alice.restart(); throw new Error('Simulated crash after durable origin acceptance.'); } return accepted; }; // NEW
            try { await f.create().begin('trade', f.bindings); } catch (error) { assert.match(error.message, /Simulated crash/); } // NEW
            let final; // NEW
            for (let step = 0; step < 25; step++) { const current = await f.origin.read(); if (['accepted', 'recovered'].includes(current.preparation?.phase)) { final = current; break; } try { await f.create().advance('trade'); } catch (error) { assert.match(error.message, /Simulated crash/); } } // NEW
            assert.equal(crashed, true); assert.equal(final?.preparation.phase, mode === 'accept' ? 'accepted' : 'recovered'); assert.equal(final.trade.status, mode === 'accept' ? 'accepted' : 'awaiting-validation'); // NEW
            assert.equal(f.calls.filter(call => call.kind === 'prepare').length, 2); assert.equal(f.calls.filter(call => call.kind === 'release').length, mode === 'accept' ? 0 : 2); assert.equal(new Set(f.calls.map(call => call.id)).size, f.calls.length); // NEW
            assert.equal(seedsOf(await f.alice.store.snapshot()).items[0].seeds, 100); assert.equal(seedsOf(await f.bob.store.snapshot()).items[0].seeds, mode === 'accept' ? 100 : 30); // NEW
        }); // NEW
    } // NEW
}); // NEW

test('a source cannot replace another source receipt or approval binding to manufacture acceptance', async t => { // NEW
    const f = await fixture(t), coordinator = f.create(); await coordinator.begin('trade', f.bindings); await coordinator.advance('trade'); await coordinator.advance('trade'); // NEW
    const lookup = f.sources.lookup, first = f.calls.find(call => call.source === 'alice' && call.kind === 'prepare'), wrong = await lookup(f.bindings[0], first.id); // NEW
    f.sources.lookup = async (binding, id) => binding.party === 'bob' ? wrong : lookup(binding, id); // NEW
    await assert.rejects(f.create().advance('trade'), /garden eligibility|receipt|scope/); assert.equal((await f.origin.read()).trade.status, 'awaiting-validation'); assert.equal(f.calls.filter(call => call.source === 'bob').length, 0); // NEW
    await assert.rejects(f.create().begin('trade', [f.bindings[1], f.bindings[0]]), /cannot replace/); // NEW
    f.sources.lookup = lookup; assert.equal((await f.drain()).trade.status, 'accepted'); // NEW
}); // NEW

test('private origin operations fail closed without live authority and connection loss during preparation leaves no deferred submission', async t => { // NEW
    const f = await fixture(t), closed = createExchangeOrigin({ canvas: f.alice.canvas, store: f.alice.store, transport: f.alice.transport, writeImmutable, gardenEvidence: f.alice.evidence }); // NEW
    await assert.rejects(closed.read('trade'), { code: 'EXCHANGE_OFFLINE' }); // NEW
    const before = await f.alice.store.snapshot(); let online = true; // NEW
    const origin = createExchangeOrigin({ canvas: f.alice.canvas, store: f.alice.store, transport: f.alice.transport, writeImmutable, gardenEvidence: f.alice.evidence, isOnline: () => online }); // NEW
    await assert.rejects(origin.commit('trade', 'disconnect-during-prepare', digest('disconnect-during-prepare'), current => { online = false; return current; }), { code: 'EXCHANGE_OFFLINE' }); // NEW
    assert.equal(await f.alice.store.acceptedReceipt('disconnect-during-prepare'), null); assert.equal((await f.alice.store.snapshot()).sequence, before.sequence); // NEW
    online = true; assert.equal((await f.alice.store.snapshot()).sequence, before.sequence); // NEW
    await assert.rejects(origin.readHistory('trade', 'activity', { identityId: 'alice' }), /Current private/); // NEW: member history has a separate authorization gate even on the coordinating device.
}); // NEW

test('encrypted live source ports complete cross-garden barter preparation with current proofs and exact source receipts', async t => { // NEW
    const f = await sourcePortFixture(t), preparation = createTradePreparation({ origin: f.origin, sources: f.sources, now: () => 300 }); // NEW
    await withSourcePolling(f.server, async () => { // NEW
        const live = await f.client.authority(f.bob.anchor); assert.equal(live.evidence.payload.descriptor.shareId, f.bob.anchor.shareId); // NEW
        await preparation.begin('trade', f.bindings); const accepted = await f.drain(preparation); assert.equal(accepted.trade.status, 'accepted'); // NEW
        assert.equal((await f.sources.lookup(f.bindings[1], accepted.preparation.sources[1].steps[0].receiptId)).state, 'accepted'); // NEW
    }); // NEW
    for (const source of Object.values(f.gardens)) assert.equal(Object.keys(seedsOf(await source.store.snapshot()).reservations).length, 1); // NEW
    const request = await fs.readFile(path.join(f.directory, 'source-requests', f.bob.anchor.shareId + '.json'), 'utf8'); assert.equal(request.includes('"termsDigest"'), false); assert.equal(request.includes('mxGraphModel'), false); // NEW
}); // NEW

test('source ports retain definitive failed preparation across restart and compensate the other garden idempotently', async t => { // NEW
    const f = await sourcePortFixture(t, { bobStock: 30 }), preparation = createTradePreparation({ origin: f.origin, sources: f.sources, now: () => 300 }); // NEW
    await withSourcePolling(f.server, async () => { await preparation.begin('trade', f.bindings); const settled = await f.drain(preparation); assert.equal(settled.preparation.phase, 'recovered'); assert.equal(settled.trade.status, 'awaiting-validation'); }); // NEW
    assert.equal(seedsOf(await f.alice.store.snapshot()).reservations['reservation-0'].status, 'released'); assert.equal(Object.keys(seedsOf(await f.bob.store.snapshot()).reservations).length, 0); // NEW
    f.bob.restart(); const server = f.createPort(f.bob); await withSourcePolling(server, async () => { const failed = f.sourceCalls.find(call => call.binding.party === 'bob' && call.command.kind === 'prepare'); const outcome = await f.sources.lookup(f.bindings[1], failed.operationId); assert.equal(outcome.state, 'rejected'); }); // NEW
}); // NEW

test('application private runtime resumes an accepted free seed order after restart and community departure without member activity', async t => { // NEW
    const f = await runtimeFixture(t); await f.stop(); const preparation = f.create(); await preparation.begin('trade', f.bindings); await preparation.advance('trade'); await preparation.advance('trade'); // NEW
    assert.equal((await f.origin.read()).trade.status, 'awaiting-validation'); assert.equal(seedsOf(await f.alice.store.snapshot()).reservations['reservation-0'].status, 'reserved'); // NEW
    for (const source of Object.values(f.gardens)) await source.associate('unbind', { communityId: 'community' }); // NEW
    await f.restart(); const accepted = await waitForPreparation(f, 'accepted'); assert.equal(accepted.trade.status, 'accepted'); // NEW
    assert.equal(seedsOf(await f.alice.store.snapshot()).items[0].seeds, 100); assert.equal(seedsOf(await f.bob.store.snapshot()).items[0].seeds, 100); assert.equal(Object.keys(seedsOf(await f.bob.store.snapshot()).reservations).length, 0); // NEW
    await f.restart(); assert.equal((await f.origin.read()).trade.acceptedOrder, accepted.trade.acceptedOrder); assert.equal(Object.keys(seedsOf(await f.alice.store.snapshot()).reservations).length, 1); // NEW
}); // NEW

test('application private runtime compensates failed barter preparation using durable source commands after restart', async t => { // NEW
    const f = await runtimeFixture(t, { free: false, bobStock: 30 }); await f.stop(); await f.create().begin('trade', f.bindings); // NEW
    await f.restart(); const recovered = await waitForPreparation(f, 'recovered'); assert.equal(recovered.trade.status, 'awaiting-validation'); assert.match(recovered.preparation.failure, /stock|published plan/); // NEW
    assert.equal(seedsOf(await f.alice.store.snapshot()).reservations['reservation-0'].status, 'released'); assert.equal(seedsOf(await f.alice.store.snapshot()).items[0].seeds, 100); assert.equal(seedsOf(await f.bob.store.snapshot()).items[0].seeds, 30); // NEW
    const steps = recovered.preparation.sources.flatMap(source => source.steps); assert.ok(steps.every(step => step.status === 'released' && step.delivery === 'accepted')); // NEW
    await f.restart(); assert.equal((await f.origin.read()).preparation.phase, 'recovered'); // NEW
}); // NEW

test('application private runtime reflects garden-first coverage and automatically resumes the original commitment after stock returns', async t => { // NEW
    const f = await runtimeFixture(t); await f.stop(); await f.create().begin('trade', f.bindings); await f.drain(); const original = (await f.origin.read()).trade; // NEW
    await f.restart(); await correctStock(f.alice, 10, 'runtime-stock-shortage'); // NEW
    async function waitForStatus(status) { const deadline = performance.now() + 30000; while (performance.now() < deadline) { const snapshot = await f.origin.read(); if (snapshot.trade.status === status) return snapshot.trade; await new Promise(resolve => setTimeout(resolve, 50)); } throw new Error('Runtime coverage did not reach ' + status + ': ' + JSON.stringify(f.runtimes().flatMap(runtime => runtime.status()))); } // NEW
    const paused = await waitForStatus('paused'); assert.deepEqual(paused.affectedLines, [0]); assert.equal(paused.acceptedOrder, original.acceptedOrder); // NEW
    await correctStock(f.alice, 100, 'runtime-stock-replenished'); const resumed = await waitForStatus('accepted'); assert.equal(resumed.acceptedOrder, original.acceptedOrder); assert.equal(tradeTermsDigest(resumed), f.termsDigest); // NEW
}); // NEW
