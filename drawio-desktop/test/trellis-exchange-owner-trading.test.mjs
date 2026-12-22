/** Owner-local trading, coverage, amendments and withdrawal. */ // CHANGE
import test from "node:test"; // CHANGE
import assert from "node:assert/strict"; // CHANGE
import fs from "node:fs/promises"; // CHANGE
import path from "node:path"; // CHANGE
import { canonical, digest, signRecord } from "../src/main/trellis-share-protocol.js"; // CHANGE
import { applyOwnerTradeApproval, ownerCoverageDecision } from "../src/main/trellis-exchange-owner-approval.js"; // CHANGE
import { tradeTermsDigest } from "../src/main/trellis-exchange-preparation.js"; // CHANGE
import { createExchangeSourceService } from '../src/main/trellis-exchange-source-service.js';
import { createExchangeOrigin } from "../src/main/trellis-exchange-origin.js"; // CHANGE
import { createPeerSubmissions } from "../src/main/trellis-peer-submissions.js"; // CHANGE
import { prepareSeedRequest, seedListingDigest, seedRequestApprovalId, seedRequestDeliveryId, seedRequestWithdrawalId, seedReservationId } from "../src/main/trellis-seed-request.js"; // CHANGE
import { writeAtomic, writeImmutable } from "../src/main/trellis-syncthing-service.js"; // CHANGE
import { seedsOf, fixture, correctStock, runtimeFixture, localOwnerApproval, recordOwnerApproval } from './helpers/exchange-integration.mjs'; // CHANGE

test('independent owners accept a free seed order using local reservations and trusted results without remote preparation', async t => { // CHANGE
    const f = await fixture(t, { free: true }), donor = await localOwnerApproval(f, f.alice); // CHANGE
    assert.equal(seedsOf(await f.alice.store.snapshot()).reservations['reservation-0'].status, 'reserved'); // CHANGE
    const pending = await recordOwnerApproval(f, f.alice, donor); assert.equal(pending.trade.status, 'awaiting-validation'); // CHANGE
    const recipient = await localOwnerApproval(f, f.bob), accepted = await recordOwnerApproval(f, f.bob, recipient); // CHANGE
    assert.equal(accepted.trade.status, 'accepted'); assert.equal(accepted.trade.inventoryModel, 'owner'); assert.equal(accepted.preparation, undefined); assert.deepEqual(f.calls, []); // CHANGE
    assert.equal(seedsOf(await f.alice.store.snapshot()).items[0].seeds, 100); assert.deepEqual(seedsOf(await f.bob.store.snapshot()).reservations, {}); // CHANGE
    f.alice.restart(); assert.equal((await f.origin.read()).trade.status, 'accepted'); // CHANGE
    const borrowed = { ...recipient, garden: f.alice.garden }; // CHANGE
    const current = await f.origin.read(); assert.throws(() => applyOwnerTradeApproval(current, { id: 'borrowed-source', kind: 'trade.accept', target: 'trade', data: { party: 'bob', approvals: [borrowed] } }, { identityId: 'bob', gardens: [f.bob.garden] }, { id: 'trade', originAnchor: f.alice.anchor, gardens: Object.values(f.gardens).map(source => ({ anchor: source.anchor, garden: source.garden })) }, {}), /another owner|different terms/); // CHANGE
}); // CHANGE

test('application runtime accepts encrypted owner approvals with source lookups outside garden acceptance', async t => { // CHANGE
    const f = await runtimeFixture(t), donor = await localOwnerApproval(f, f.alice); await recordOwnerApproval(f, f.alice, donor); // CHANGE
    const recipient = await localOwnerApproval(f, f.bob), id = 'runtime-owner-approval'; // CHANGE
    const intent = await f.bob.transport.sign({ schema: 1, kind: 'exchange-member-intent', actorIdentityId: 'bob', agreementId: 'trade', operation: { id, kind: 'trade.accept', target: 'trade', data: { party: 'bob', approvals: [{ garden: f.bob.garden, operationId: recipient.operationId }] } } }); // CHANGE
    const message = await f.bob.transport.seal({ intent }, [await f.alice.transport.endpoint()], 'exchange-channel-trade'); // CHANGE
    const channel = { shareId: 'exchange-' + digest('trade'), diagramId: f.alice.anchor.diagramId }; // CHANGE
    const submission = await f.peer.enqueue(signRecord({ schema: 6, ...channel, id, deviceId: f.bob.deviceId, userId: 'bob', sessionId: 'exchange', kind: 'exchange-member', message }, f.bob.keys.privateKey)); // CHANGE
    assert.equal((await f.settle(submission)).status, 'accepted'); // CHANGE
    const accepted = await f.origin.read(); assert.equal(accepted.trade.status, 'accepted'); assert.equal(accepted.preparation, undefined); assert.deepEqual(f.calls, []); // CHANGE
}); // CHANGE

test('owner-local runtime pauses and resumes source shortages without rewriting terms or acceptance order', async t => { // CHANGE
    const f = await runtimeFixture(t); await recordOwnerApproval(f, f.alice, await localOwnerApproval(f, f.alice)); await recordOwnerApproval(f, f.bob, await localOwnerApproval(f, f.bob)); // CHANGE
    const original = (await f.origin.read()).trade; // CHANGE
    async function wait(status) { const deadline = performance.now() + 20000; while (performance.now() < deadline) { const snapshot = await f.origin.read(); if (snapshot.trade.status === status && (status !== 'accepted' || snapshot.trade.sourceCoverage)) return snapshot.trade; await new Promise(resolve => setTimeout(resolve, 100)); } throw new Error('Owner coverage did not reach ' + status + ': ' + JSON.stringify(f.runtimes().flatMap(runtime => runtime.status()))); } // CHANGE
    await wait('accepted'); // CHANGE
    const oldCoverage = await f.alice.store.inventoryCoverage([f.alice.garden], 'trade'), oldEvidence = await f.alice.evidence(); // CHANGE
    await correctStock(f.alice, 10, 'owner-stock-shortage'); const paused = await wait('paused'); // CHANGE
    assert.deepEqual(paused.affectedLines, [0]); assert.equal(paused.acceptedOrder, original.acceptedOrder); assert.equal(tradeTermsDigest(paused), f.termsDigest); // CHANGE
    const agreement = { gardens: Object.values(f.gardens).map(source => ({ anchor: source.anchor, garden: source.garden })) }; // CHANGE
    const delayed = ownerCoverageDecision(structuredClone(paused), agreement, [{ shareId: f.alice.anchor.shareId, coverage: oldCoverage, evidence: oldEvidence }]); // CHANGE
    assert.deepEqual(delayed.affectedLines, [0], 'an older signed report cannot resume a shortage after the accepted coverage floor is restored'); assert.deepEqual(delayed.facts, paused.sourceCoverage); // CHANGE
    const fulfilled = ownerCoverageDecision({ ...paused, handovers: [0] }, agreement, []); assert.equal(fulfilled.affectedLines.includes(0), false, 'completed physical handovers never become uncovered obligations'); // CHANGE
    await correctStock(f.alice, 100, 'owner-stock-replenished'); const resumed = await wait('accepted'); // CHANGE
    assert.equal(resumed.acceptedOrder, original.acceptedOrder); assert.equal(tradeTermsDigest(resumed), f.termsDigest); assert.equal(resumed.preparation, undefined); assert.deepEqual(f.calls, []); // CHANGE
    const before = (await f.alice.store.snapshot()).sequence; await Promise.all(f.runtimes().map(runtime => runtime.serve())); await new Promise(resolve => setTimeout(resolve, 1500)); assert.equal((await f.alice.store.snapshot()).sequence, before, 'unchanged coverage must not create accepted writes'); // CHANGE
    const files = await fs.readdir(path.join(f.channelDirectory, 'source-policies')); assert.equal(files.length, 2, 'source policy transport retains one head per project'); // CHANGE
}); // CHANGE

for (const amendment of [{ label: 'increase', seeds: 75 }, { label: 'reduce a paused obligation', seeds: 8, stock: 10 }]) test('private runtime resolves both owner amendment approvals to ' + amendment.label, async t => { // CHANGE
    const errors = []; // CHANGE
    const f = await runtimeFixture(t, { free: true, onDiagnostic: error => errors.push(error.stack) }); // CHANGE
    await recordOwnerApproval(f, f.alice, await localOwnerApproval(f, f.alice)); // CHANGE
    await recordOwnerApproval(f, f.bob, await localOwnerApproval(f, f.bob)); // CHANGE
    async function send(source, id, kind, data) { // CHANGE
        const channel = { protocolVersion: 6, shareId: 'exchange-' + digest('trade'), diagramId: f.alice.anchor.diagramId, folderPath: f.channelDirectory, coordinatorDeviceId: f.alice.deviceId, coordinatorPublicKey: f.alice.keys.publicKey, members: Object.values(f.gardens).map(row => ({ deviceId: row.deviceId, publicKey: row.keys.publicKey, userId: row.identityId })) }; // CHANGE
        const peer = source === f.bob ? f.peer : createPeerSubmissions({ canvas: channel, deviceId: source.deviceId, keys: source.keys, profile: path.join(f.root, 'runtime-member-alice'), writeAtomic, writeImmutable }); // CHANGE
        const intent = await source.transport.sign({ schema: 1, kind: 'exchange-member-intent', actorIdentityId: source.identityId, agreementId: 'trade', operation: { id, kind, target: 'trade', data } }); // CHANGE
        const message = await source.transport.seal({ intent }, [await f.alice.transport.endpoint()], 'exchange-channel-trade'); // CHANGE
        const submission = await peer.enqueue(signRecord({ schema: 6, shareId: channel.shareId, diagramId: channel.diagramId, id, deviceId: source.deviceId, userId: source.identityId, sessionId: 'exchange', kind: 'exchange-member', message }, source.keys.privateKey)); // CHANGE
        const deadline = performance.now() + 15000; // CHANGE
        while (performance.now() < deadline) { // CHANGE
            await Promise.all(f.runtimes().map(runtime => runtime.serve())); // CHANGE
            const outcome = await peer.outcome(submission); if (outcome) { assert.equal(outcome.status, 'accepted'); return; } // CHANGE
            await new Promise(resolve => setTimeout(resolve, 50)); // CHANGE
        } // CHANGE
        throw new Error('Amendment command did not settle: ' + errors.join('\n')); // CHANGE
    } // CHANGE
    const original = (await f.origin.read()).trade; // CHANGE
    if (amendment.stock) { // CHANGE
        await correctStock(f.alice, amendment.stock, 'stock-shortage-before-amendment'); // CHANGE
        const deadline = performance.now() + 20000; // CHANGE
        while (performance.now() < deadline && (await f.origin.read()).trade.status !== 'paused') await new Promise(resolve => setTimeout(resolve, 100)); // CHANGE
        assert.equal((await f.origin.read()).trade.status, 'paused'); // CHANGE
    } // CHANGE
    await send(f.bob, 'revise-free', 'trade.amend', { lines: original.lines.map(line => ({ ...line, seeds: amendment.seeds })) }); // CHANGE
    await send(f.alice, 'approve-revised-free', 'trade.amend.accept', { proposalId: 'revise-free' }); // CHANGE
    const staged = await f.origin.read(); // CHANGE
    const { exchangeIntentKey } = await import('../src/main/trellis-exchange-channel-owner.js'); // CHANGE
    const { amendmentPermit } = await import('../src/main/trellis-trade-amendment.js'); // CHANGE
    const certificate = await f.getOrigin().channelCertificate('trade', 'alice', exchangeIntentKey('approve-revised-free')); // CHANGE
    assert.deepEqual(certificate.receipt.payload.proposal.payload.exchangeRecord.amendment, staged.trade.amendmentWork.plans.map(plan => amendmentPermit(plan, 'hold'))); // CHANGE
    const deadline = performance.now() + 20000; // CHANGE
    while (performance.now() < deadline) { // CHANGE
        const trade = (await f.origin.read()).trade; // CHANGE
        if (!trade.amendmentWork && trade.lines[0].seeds === amendment.seeds && trade.status === 'accepted') return; // CHANGE
        await new Promise(resolve => setTimeout(resolve, 100)); // CHANGE
    } // CHANGE
    throw new Error('Amendment source recovery did not finish: ' + errors.at(-1)); // CHANGE
}); // CHANGE

test('private supplier approval pins pickup details to the reviewed agreement before later farm changes',async t=>{
    const f=await fixture(t,{ownerIntake:true}), {alice,bob,directory,cropRef}=f;
    const F=globalThis.TrellisFulfillmentCore;
    const farm={...F.empty(),pickup:true,area:'Village',revision:1};
    const submit=async(command,id)=>{
        const base=await alice.store.workspaceRead('inventory',alice.userId);
        await alice.store.workspaceCommand('inventory',alice.userId,{command,baseRevision:command.kind==='inventory'?null:base.revision},id,[await alice.transport.endpoint()]);
    };
    await submit({kind:'farm.settings',farm,address:'Original gate'},'first-farm');
    const proof=await directory.exportEvidence({diagramIds:[alice.anchor.diagramId,bob.anchor.diagramId],identityIds:[alice.identityId,bob.identityId],listingIds:[]});
    await alice.store.retainProof(proof,directory.proofRepository,[alice,bob].map(row=>({scope:{kind:'project',id:row.canvas.shareId}})));
    const sources=[alice,bob].map(s=>({anchor:s.anchor,garden:{...s.garden,pageId:''}}));
    const agreement={id:'trade',gardens:sources,originAnchor:bob.anchor,originGarden:sources[1].garden};
    const line={from:sources[0].garden,to:sources[1].garden,cropRef,varietyRef:'',seeds:10};
    const termsDigest=digest(canonical([line,F.price(farm,'pickup',0,'USD')]));
    const inventory={kind:'approve',garden:line.from,actorIdentityId:alice.identityId,agreementId:agreement.id,termsDigest,
        communityProof:proof,originAnchor:bob.anchor,sources,pickupRevision:1,commitments:[{lineId:'line-0',reservationId:'reservation-0',line}]};
    await submit({kind:'inventory',inventory},'pickup-approval');
    await submit({kind:'farm.settings',farm:{...farm,revision:2},address:'New gate'},'new-farm');
    const source=createExchangeSourceService({agreement,garden:line.from,canvas:alice.canvas,store:alice.store,transport:alice.transport,writeImmutable,isOnline:()=>true});
    const inspect=termsDigest=>source.operate({kind:'inspect',termsDigest,approvalId:'pickup-approval'});
    const result=await inspect(termsDigest);
    assert.equal(result.pickupAddress,'Original gate');
    assert.doesNotMatch(JSON.stringify(result.gardenEvidence),/Original gate|New gate/);
    assert.equal((await inspect(digest('another order'))).pickupAddress,undefined);
});

test('withdraw an accepted undelivered request and release its local barter and wanted hold atomically', async t => { // CHANGE
    const f = await fixture(t, { ownerIntake: true }), { alice, bob, directory, cropRef } = f; // CHANGE
    async function publish(source, type, id, fields) { // CHANGE
        const state = (await directory.read()).state, garden = { ...source.garden, pageId: '' }; // CHANGE
        const listing = { id, communityId: f.entry.id, owner: source.identityId, garden, cropRef, seeds: 20, ...fields }; // CHANGE
        await directory.accept(f.communityRecord(source, 'exchange-listing', { id, type, garden, listing }, state)); // CHANGE
        return { ...listing, type }; // CHANGE
    } // CHANGE
    const want = await publish(bob, 'want', 'wanted-seeds', {}); // CHANGE
    const current = (await directory.read()).state, garden = { ...alice.garden, pageId: '' }; // CHANGE
    const offer = { id: 'barter-seeds', type: 'offer', communityId: f.entry.id, owner: alice.identityId, garden, cropRef, seeds: 20, wantId: want.id, terms: { kind: 'barter' } }; // CHANGE
    const { type, ...listing } = offer; // CHANGE
    const signedOffer = f.communityRecord(alice, 'exchange-listing', { id: offer.id, type, garden, listing }, current); // CHANGE
    await directory.accept(signRecord({ ...signedOffer.payload, id: 'community-listing-barter' }, alice.keys.privateKey)); // CHANGE
    const proof = await directory.exportEvidence({ diagramIds: [alice.anchor.diagramId, bob.anchor.diagramId], identityIds: [alice.identityId, bob.identityId], listingIds: [want.id, offer.id] }), reviewed = (await directory.read()).state; // CHANGE
    await bob.store.retainProof(proof, directory.proofRepository, [alice, bob].map(row => ({ scope: { kind: 'project', id: row.canvas.shareId } }))); // NEW: the accepted request retains its original selected directory sources before encrypted intake.
    async function submit(id) { // CHANGE
        const operation = { id, kind: 'trade.propose', communityId: f.entry.id, data: { garden: want.garden, wantId: want.id, offers: [{ id: offer.id, seeds: 15, listingDigest: seedListingDigest(offer) }], barter: [{ cropRef, seeds: 4 }] } }; // CHANGE
        const request = prepareSeedRequest(reviewed, f.entry.id, bob.identityId, operation, Date.now()), agreementId = request.agreement.id; // CHANGE
        const trade = request.state.trades[agreementId], termsDigest = tradeTermsDigest(trade), endpoint = await bob.transport.endpoint(); // CHANGE
        const commitments = [{ lineId: 'line-1', reservationId: seedReservationId(agreementId, termsDigest, 1), line: trade.lines[1] }]; // CHANGE
        const intent = await bob.transport.sign({ schema: 1, kind: 'exchange-member-intent', actorIdentityId: bob.identityId, agreementId, operation }); // CHANGE
        const submission = { agreementId, garden: want.garden, intentHash: digest(canonical(intent)), envelope: await bob.transport.seal({ intent }, [endpoint], 'exchange-submission-' + bob.canvas.shareId) }; // CHANGE
        const inventory = { kind: 'approve', garden: want.garden, actorIdentityId: bob.identityId, agreementId, termsDigest, communityProof: proof, originAnchor: bob.anchor, sources: request.agreement.gardens, commitments }; // CHANGE
        await bob.store.workspaceCommand('intake', bob.userId, { command: { kind: 'inventory', inventory }, baseRevision: null, submission }, seedRequestApprovalId(agreementId), [endpoint]); // CHANGE
        return { agreementId, deliveryId: seedRequestDeliveryId(agreementId), request, submission }; // CHANGE
    } // CHANGE
    const first = await submit('first'); // CHANGE
    await assert.rejects(submit('over-cap'), { code: 'EXCHANGE_WANTED_CAPACITY' }); // CHANGE
    assert.equal(Object.values((await bob.store.workspaceRead('intake', bob.userId)).value.seeds.reservations).filter(row => row.agreementId === first.agreementId).length, 1); // CHANGE
    await bob.associate('unbind', { communityId: f.entry.id, generation: 'left-intake' }); // CHANGE
    bob.restart(); // CHANGE
    const withdrawal = { command: { kind: 'seed-request.withdraw', agreementId: first.agreementId, deliveryId: first.deliveryId }, baseRevision: null }; // CHANGE
    const withdraw = async () => bob.store.workspaceCommand('intake', bob.userId, withdrawal, seedRequestWithdrawalId(first.agreementId), [await bob.transport.endpoint()]); // CHANGE
    const accepted = await withdraw(), state = await bob.store.snapshot(); // CHANGE
    assert.equal(state.exchangeSubmissions[first.deliveryId], undefined); // CHANGE
    const stock = (await bob.store.workspaceRead('intake', bob.userId)).value.seeds; // CHANGE
    assert.equal(stock.items[0].seeds, 100); // CHANGE
    assert.equal(Object.values(stock.reservations).some(row => row.agreementId === first.agreementId), false); // CHANGE
    const wanted = Object.values(state.exchangeRecords).find(record => record.type === 'wanted-capacity'); // CHANGE
    const { createExchangeVault } = await import('../src/main/trellis-exchange-vault.js'); // CHANGE
    const vault = createExchangeVault({ canvas: bob.canvas, transport: bob.transport, writeImmutable }); // CHANGE
    const capacity = await vault.openAcceptedHead(wanted, digest(canonical(wanted)), await vault.load(state)); // CHANGE
    assert.deepEqual(capacity.active, {}); // CHANGE
    assert.equal(capacity.fulfilled, 0); // CHANGE
    assert.deepEqual((await withdraw()).receipt, accepted.receipt); // CHANGE
    const origin = createExchangeOrigin({ canvas: bob.canvas, store: bob.store, transport: bob.transport, writeImmutable, gardenEvidence: bob.evidence, isOnline: () => true }); // CHANGE
    await assert.rejects(origin.initialize(first.agreementId, want.garden, first.request.state, 'late-initialization', digest('late'), { deliveryId: first.deliveryId, intentHash: first.submission.intentHash }), /withdrawn before initialization/); // CHANGE
}); // CHANGE
