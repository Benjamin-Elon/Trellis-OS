/** Member bridge regressions complement the independent production-store transport fixtures. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import { tradeTermsDigest } from '../src/main/trellis-exchange-preparation.js'; // CHANGE
import { createExchangeCoordinator } from '../src/main/trellis-exchange-coordinator.js'; // NEW
import { createExchangeService } from '../src/main/trellis-exchange-service.js'; // NEW

function fixture() { // NEW
    let session = { identityId: 'member', generation: 1 }; const requests = [], communityCalls = [], garden = { diagramId: 'source', gardenId: 'garden', canTrade: true, name: 'My garden' }; // NEW
    const identities = { session: () => session, requireSession: async () => { if (!session) throw new Error('Log in.'); } }, inventories = { access: async () => {}, list: async () => ({ gardens: [garden] }), privateRoutes: async () => ({ routes: [{ agreementId: 'trade' }] }), privateRequest: async input => { // NEW
        requests.push(input); const kind = input.operation.kind; return { state: 'accepted', operationId: input.operation.id, ...(kind === 'readAgreement' ? { agreement: { id: 'trade', status: 'accepted' } } : kind === 'readThread' ? { page: { entries: [{ id: 'message', text: 'Private thread' }], next: null, through: 'signed-token' } } : kind === 'markRead' ? { readProgress: { readThrough: 1, unread: 0 } } : kind === 'lookupOperation' ? { lookup: { state: 'accepted', result: { operationId: input.operation.data.operationId } } } : {}) }; // NEW
    } }; // NEW
    const communities = { exchangeAvailability: async () => ({ online: false }), exchangeDirectory: async () => { communityCalls.push('directory'); throw new Error('Community coordinator unavailable.'); }, exchangeOperation: async () => { communityCalls.push('lookup'); throw new Error('Community coordinator unavailable.'); }, publishExchange: async () => {}, list: async () => ({ communities: [] }), onStatus: () => () => {} }; // NEW
    const coordinator = createExchangeCoordinator({ identities, communities, inventories }), service = createExchangeService({ identities, communities, coordinator, library: { getCurrencyPreference: async () => ({currency: null}) }, rates: {} }); // NEW
    return { service, coordinator, inventories, requests, communityCalls, session, switchIdentity: () => { session = { identityId: 'another', generation: 2 }; } }; // NEW
} // NEW

test('authenticated existing-agreement reads, messages and outcomes never require the departed community coordinator', async () => { // NEW
    const f = fixture(), status = await f.service.status(); assert.equal(status.online, true); assert.equal(status.workflows.privateCoordination, true); assert.equal(status.workflows.seedTrading, false); assert.equal(status.releaseQualified, false); // NEW
    assert.equal((await f.service.list()).agreements[0].id, 'trade'); assert.equal((await f.service.list({ agreementId: 'trade' })).trades[0].id, 'trade'); // NEW
    assert.equal((await f.service.command({ kind: 'message', target: 'trade', operationId: 'member-message', data: { text: 'Private message' } })).state, 'accepted'); // NEW
    assert.equal((await f.service.thread({ agreementId: 'trade', limit: 10 })).entries[0].text, 'Private thread'); assert.equal((await f.service.markRead({ agreementId: 'trade', through: 'signed-token' })).unread, 0); // NEW
    assert.equal((await f.service.operationStatus({ agreementId: 'trade', operationId: 'member-message' })).state, 'accepted'); assert.deepEqual(f.communityCalls, []); // NEW
    assert.equal(f.requests.find(request => request.operation.kind === 'message').operation.id, 'member-message'); assert.ok(f.requests.every(request => !Object.hasOwn(request, 'actorIdentityId') && !Object.hasOwn(request.operation, 'receipts'))); // NEW
}); // NEW

test('private member routing rejects unavailable source authority, switched identities and unsupported stock-effect commands', async () => { // NEW
    const f = fixture(); f.inventories.privateRoutes = async () => { f.switchIdentity(); return { routes: [{ agreementId: 'trade' }] }; }; // NEW
    await assert.rejects(f.coordinator.availability({ session: f.session, operation: { kind: 'message', target: 'trade' } }), { code: 'EXCHANGE_IDENTITY_CHANGED' }); assert.equal(f.requests.length, 0); // NEW
    const blocked = fixture(); blocked.inventories.privateRoutes = async () => { throw new Error('Source authority unavailable.'); }; // NEW
    await assert.rejects(blocked.service.command({ kind: 'message', target: 'trade', operationId: 'offline-message', data: { text: 'Do not queue' } }), /unavailable/); assert.equal(blocked.requests.length, 0); // NEW
    await assert.rejects(blocked.coordinator.availability({ session: blocked.session, operation: { kind: 'message', target: 'trade' } }), { code: 'EXCHANGE_ACCESS_UNAVAILABLE' });
    blocked.inventories.privateRoutes = async () => ({ routes: [] });
    await assert.rejects(blocked.service.command({ kind: 'message', target: 'trade', operationId: 'not-authorized', data: { text: 'Do not queue' } }), { code: 'EXCHANGE_ACCESS_DENIED' });
    assert.equal(blocked.requests.length, 0);
    await assert.rejects(blocked.service.command({ kind: 'trade.commit', target: 'trade', operationId: 'internal', data: {} }), /Unsupported/); // NEW
}); // NEW

/** Member orchestration derives local commands from authenticated snapshots and resolves accepted outcomes before retrying. */ // CHANGE
test('owner approval orchestration uses pinned sources, explicit terms and outcome lookup without repeating stock effects', async () => { // CHANGE
    const f = fixture(), garden = { diagramId: 'source', pageId: '', gardenId: 'garden' }, receiving = { diagramId: 'other', pageId: '', gardenId: 'garden' }; // CHANGE
    const anchor = { shareId: 'source-share', diagramId: 'source', genesisCoordinatorPublicKey: 'source-key' }; // CHANGE
    const trade = { id: 'trade', status: 'awaiting-validation', communityId: 'community', parties: ['member', 'other'], partyGardens: { member: [garden], other: [receiving] }, lines: [{ from: garden, to: receiving, cropRef: 'tomato', varietyRef: '', seeds: 20 }] }; // CHANGE
    const termsDigest = tradeTermsDigest(trade), pin = { kind: 'agreement-authorization', agreementId: 'trade', termsDigest, sources: [{ anchor, garden }] }, effects = []; let outcome; // CHANGE
    f.inventories.privateRoutes = async () => ({ routes: [{ agreementId: 'trade', originAnchor: anchor, localGardens: [garden] }] }); // CHANGE
    f.inventories.privateRequest = async input => { f.requests.push(input); if (input.operation.kind === 'lookupOperation') return { state: 'accepted', lookup: outcome ? { state: outcome.state, result: outcome } : { state: 'unknown' }, ...(outcome ? {} : { agreement: trade }) }; if (input.operation.kind === 'readAgreement') assert.fail('Approval sent a second private read for the same accepted terms.'); outcome = { state: 'awaiting-validation', operationId: input.operation.id, party: input.operation.data.party, termsDigest }; return outcome; }; // CHANGE
    f.inventories.access = async (_garden, operation) => operation({ can: () => true, user: { id: 'owner' }, caller: 'owner', canvas: { shareId: anchor.shareId }, workspace: { value: { seeds: { version: 1, initialized: true, items: [], receipts: { pin } } } }, daemon: { backgroundStatus: () => ({ state: 'syncing' }), listStatus: () => [{ shareId: anchor.shareId, editingAvailability: { available: true }, exchangeAvailability: { newBusiness: true, communityId: 'community' } }] } }); // CHANGE
    f.inventories.exchangeCommand = async input => { effects.push(input); return { state: 'accepted' }; }; // CHANGE
    const operation = { id: 'owner-approval', kind: 'trade.accept', target: 'trade', data: { termsDigest } }; // CHANGE
    const request = f.inventories.privateRequest; // CHANGE
    f.inventories.privateRequest = async () => ({ state: 'awaiting-validation' }); // CHANGE
    await assert.rejects(f.coordinator.commitExchange({ session: f.session, operation }), { code: 'EXCHANGE_UNCERTAIN' }); // CHANGE
    assert.equal(effects.length, 0); // CHANGE
    f.inventories.privateRequest = request; // CHANGE
    const first = await f.coordinator.commitExchange({ session: f.session, operation }); assert.equal(first.state, 'awaiting-validation'); assert.equal(effects.length, 1); // CHANGE
    assert.equal(effects[0].command.kind, 'approve'); assert.equal(effects[0].command.commitments[0].line.seeds, 20); assert.equal(effects[0].command.actorIdentityId, undefined); // CHANGE
    assert.equal(f.requests.at(-1).operation.data.approvals[0].operationId, effects[0].operationId); // CHANGE
    assert.deepEqual(await f.coordinator.commitExchange({ session: f.session, operation }), first); assert.equal(effects.length, 1); // CHANGE
    await assert.rejects(f.coordinator.commitExchange({ session: f.session, operation: { ...operation, data: { termsDigest: 'f'.repeat(64) } } }), { code: 'EXCHANGE_OPERATION_COLLISION' }); assert.equal(effects.length, 1); // CHANGE
    assert.deepEqual(f.communityCalls, []); // CHANGE
}); // CHANGE


test('seed trading readiness follows the connected production request and stock services', async () => { // CHANGE
    const f = fixture(); // CHANGE
    f.inventories.agreementSubmission = async () => ({ state: 'unknown' }); // CHANGE
    f.inventories.exchangeCommand = async () => ({ state: 'accepted' }); // CHANGE
    const status = await f.service.status(); assert.equal(status.workflows.seedRequests, true); assert.equal(status.workflows.seedTrading, true); assert.equal(status.releaseQualified, false); // CHANGE
    delete f.inventories.exchangeCommand; assert.equal((await f.service.status()).workflows.seedTrading, false); // CHANGE
}); // CHANGE

/** Exact rejected intake retains the reason code after reply loss without querying a directory. */ // CHANGE
test('seed request exact lookup preserves a definitive capacity rejection', async () => { // CHANGE
    const f = fixture(); f.inventories.exchangeCommand = async () => assert.fail('Exact lookup repeated the command'); // CHANGE
    f.inventories.agreementSubmission = async () => ({ state: 'rejected', code: 'EXCHANGE_WANTED_CAPACITY', reason: 'The private owner command was rejected.' }); // CHANGE
    const result = await f.coordinator.lookupOperation({ garden: { diagramId: 'source', gardenId: 'garden' }, operationId: 'over-cap', session: f.session }); // CHANGE
    assert.equal(result.state, 'rejected'); assert.equal(result.code, 'EXCHANGE_WANTED_CAPACITY'); assert.deepEqual(f.communityCalls, []); // CHANGE
}); // CHANGE
