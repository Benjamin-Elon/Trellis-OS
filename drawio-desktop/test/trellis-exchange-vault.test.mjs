/** Real signed garden acceptance and ECDH key delivery, with no private terms in garden attributes. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import { canonical, digest, inspectDiagram } from '../src/main/trellis-share-protocol.js'; // NEW
import { createCollaborationStore } from '../src/main/trellis-collaboration-store.js'; // NEW
import { createCommunityTransport } from '../src/main/trellis-community-transport.js'; // NEW
import { createExchangeVault } from '../src/main/trellis-exchange-vault.js'; // NEW
import { writeAtomic, writeImmutable } from '../src/main/trellis-syncthing-service.js'; // NEW
import { applyExchangeRecord } from '../src/main/trellis-exchange-records.js'; // NEW
import { createExchangeArchive } from '../src/main/trellis-exchange-archive.js'; // NEW
import { createExchangeHistory } from '../src/main/trellis-exchange-history.js'; // NEW
import { signRecord, verifyRecord } from '../src/main/trellis-share-protocol.js'; // NEW
import { referenceCore } from '../src/main/trellis-reference-database.js'; // CHANGE: accepted garden mutations require a native reference store.

async function fixture(t) { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-exchange-vault-')); // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-exchange-vault-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const keys = Object.fromEntries(['A', 'B', 'C'].map(id => { const pair = crypto.generateKeyPairSync('ed25519'); return [id, { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }]; })); // NEW
    const canvas = { protocolVersion: 6, shareId: 'project', diagramId: 'diagram', filename: 'Garden.drawio', folderPath: path.join(root, 'project'), diagramPath: path.join(root, 'project', 'Garden.drawio'), coordinatorDeviceId: 'A', coordinatorPublicKey: keys.A.publicKey, membershipVersion: 1, members: ['A', 'B'].map(id => ({ deviceId: id, userId: id.toLowerCase(), publicKey: keys[id].publicKey })) }; // NEW
    const attributes = value => canonical(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;'), users = { usersEnabled: true, users: [{ id: 'a', admin: true, portableIdentityId: 'alice' }, { id: 'b', portableIdentityId: 'bob' }] }; // NEW
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + attributes(users) + '"><mxCell parent="0"/></object><object id="garden" garden_module="1" trellis_owner_user_id="a" trellis_references_json="' + attributes(referenceCore.newStore({})) + '" trellis_access_grants_json="' + attributes([{ userId: 'b', preset: 'gardener', capabilities: ['coordinate_collaboration'] }]) + '"><mxCell parent="1" vertex="1"/></object></root></mxGraphModel>'; // CHANGE: native references and the explicit coordinator appointment preserve the fixture's authorization boundary.
    const parameters = { canvas, deviceId: 'A', keys: keys.A, profile: path.join(root, 'private-A'), writeAtomic, writeImmutable }, createStore = (options = {}) => createCollaborationStore({ ...parameters, ...options }), store = createStore(); await store.initialize(xml); // NEW
    const transport = id => createCommunityTransport({ profile: path.join(root, 'encryption-' + id), userDataPath: root, initialize: async () => {}, deviceId: () => id, keys: () => keys[id], known: shareId => shareId === canvas.shareId ? canvas : null, collaborationStore: () => store, online: () => true, writeAtomic, writeImmutable }); // CHANGE
    const A = transport('A'), B = transport('B'), C = transport('C'), vaultA = createExchangeVault({ canvas, transport: A, writeImmutable }), vaultB = createExchangeVault({ canvas, transport: B, writeImmutable }); // CHANGE
    return { root, canvas, keys, store, createStore, transport, A, B, C, vaultA, vaultB, garden: { diagramId: 'diagram', gardenId: 'garden' } }; // NEW
} // NEW

test('vault replay uses the accepted coordination position even when the local descriptor is ahead or behind', async t => {
    const f = await fixture(t), snapshot = await f.store.snapshot();
    const current = { ...snapshot, coordination: { ...snapshot.coordination, at: Date.now(), withdrawn: {} } };
    const revoked = { ...current, coordination: { ...current.coordination, withdrawn: { B: true } } };
    const endpoints = [await f.A.endpoint(), await f.B.endpoint()], hash = digest('replay-eligibility');
    const record = await f.vaultA.prepare(current, endpoints, hash);
    const proposal = { deviceId: 'A', userId: 'coordination', exchangeRecord: record };
    f.canvas.coordinationState = revoked.coordination;
    assert.deepEqual(applyExchangeRecord(current, proposal, f.canvas).exchangeVault, record);
    f.canvas.coordinationState = current.coordination;
    assert.throws(() => applyExchangeRecord(revoked, proposal, f.canvas), /eligible coordinator endpoints/);
    await assert.rejects(f.vaultA.prepare(revoked, endpoints, hash), /ineligible/);
});

test('background key maintenance adds eligible published endpoints, retains temporarily absent wraps and rotates after accepted access loss', async t => { // NEW
    const f = await fixture(t), firstHash = digest('initial automatic key continuity'), endpointA = await f.A.endpoint(), endpointB = await f.B.endpoint(), endpointC = await f.C.endpoint(); // NEW
    const initial = await f.store.commitExchange('initial-automatic-keys', firstHash, previous => f.vaultA.prepare(previous, [endpointA], firstHash)); // NEW
    const endpointPath = id => path.join(f.canvas.folderPath, '.trellis', 'garden-community', 'endpoints', id + '.json'); // NEW
    await writeAtomic(endpointPath('B'), JSON.stringify(endpointB)); await writeAtomic(endpointPath('C'), JSON.stringify(endpointC)); // NEW
    const added = await f.A.refreshExchangeKeys({ shareId: f.canvas.shareId }); assert.equal(added.changed, true); assert.equal(added.keyId, initial.state.exchangeVault.keyId); assert.equal(added.generation, 1); // NEW
    const delivered = await f.store.snapshot(); assert.deepEqual(delivered.exchangeVault.recipients.map(endpoint => endpoint.payload.deviceId), ['A', 'B']); assert.equal(await f.vaultB.assertReady(delivered), true); // NEW
    await fs.unlink(endpointPath('B')); const before = (await f.store.snapshot()).sequence; assert.deepEqual(await f.A.refreshExchangeKeys({ shareId: f.canvas.shareId }), { changed: false }); assert.equal((await f.store.snapshot()).sequence, before); // NEW
    const previous = await f.store.snapshot(), parsed = inspectDiagram(previous.xml); parsed.cells.find(cell => cell.id === 'garden').node.setAttribute('trellis_access_grants_json', '[]'); // NEW
    await f.store.action('policy', 'a', { kind: 'open-view', explicitRefresh: true }); const saved = await f.store.action('policy', 'a', { kind: 'save', baseXml: previous.xml, xml: parsed.document.serialize(), explicitRefresh: true }); assert.equal(saved.ok, true, saved.reason); // NEW
    const removed = await f.A.refreshExchangeKeys({ shareId: f.canvas.shareId }); assert.equal(removed.changed, true); assert.equal(removed.generation, 2); assert.notEqual(removed.keyId, added.keyId); // NEW
    const rotated = await f.store.snapshot(); assert.deepEqual(rotated.exchangeVault.recipients.map(endpoint => endpoint.payload.deviceId), ['A']); await assert.rejects(f.vaultB.assertReady(rotated), { code: 'EXCHANGE_KEYS_UNAVAILABLE' }); // NEW
    const after = rotated.sequence; assert.deepEqual(await f.A.refreshExchangeKeys({ shareId: f.canvas.shareId }), { changed: false }); assert.equal((await f.store.snapshot()).sequence, after); // NEW
}); // NEW

test('an ineligible departing coordinator leaves accepted key continuity for its eligible successor', async t => { // NEW
    const f = await fixture(t), requestHash = digest('departing-key-maintenance'); // NEW
    const endpointA = await f.A.endpoint(), endpointB = await f.B.endpoint(); // NEW
    await f.store.commitExchange('departure-vault', requestHash, previous => f.vaultA.prepare(previous, [endpointA, endpointB], requestHash)); // NEW
    const previous = await f.store.snapshot(), parsed = inspectDiagram(previous.xml); parsed.store.users.find(user => user.id === 'a').disabled = true; parsed.store.users.find(user => user.id === 'b').admin = true; // NEW
    parsed.cells.find(cell => cell.id === '1').node.setAttribute('trellis_users_json', canonical(parsed.store)); // NEW
    await f.store.action('policy', 'a', { kind: 'open-view', explicitRefresh: true }); const saved = await f.store.action('policy', 'a', { kind: 'save', baseXml: previous.xml, xml: parsed.document.serialize(), explicitRefresh: true, usersPolicyAction: true }); assert.equal(saved.ok, true, saved.reason); // NEW
    const before = await f.store.snapshot(); assert.deepEqual(await f.A.refreshExchangeKeys({ shareId: f.canvas.shareId }), { changed: false }); // NEW
    const after = await f.store.snapshot(); assert.equal(after.sequence, before.sequence); assert.deepEqual(after.exchangeVault, before.exchangeVault); assert.equal(await f.vaultB.assertReady(after), true); // NEW
}); // NEW

test('accepted coordinator key bundles add an eligible successor that can decrypt earlier heads after restart', async t => { // NEW
    const f = await fixture(t), endpointA = await f.A.endpoint(), endpointB = await f.B.endpoint(), firstHash = digest('initial coordinator keys'); // NEW
    const first = await f.store.commitExchange('initial-vault', firstHash, previous => f.vaultA.prepare(previous, [endpointA], firstHash)); // NEW
    assert.equal(first.state.exchangeVault.generation, 1); assert.equal(await f.vaultA.assertReady(first.state), true); await assert.rejects(f.vaultB.assertReady(first.state), { code: 'EXCHANGE_KEYS_UNAVAILABLE' }); // NEW
    const ring = await f.vaultA.load(first.state), dataHash = digest('private agreement terms'); let head; // NEW
    const accepted = await f.store.commitExchange('vault-encrypted-trade', dataHash, async previous => { head = { id: 'agreement', type: 'trade', garden: f.garden, revision: 1, requestHash: dataHash, previousDigest: digest(canonical(null)), preparedPosition: { epoch: previous.epoch, sequence: previous.sequence, hash: previous.headHash }, ...await f.vaultA.sealHead({ price: 'PRIVATE PRICE', pickup: 'PRIVATE ADDRESS' }, 'agreement', ring) }; return head; }); // NEW
    assert.equal(JSON.stringify(accepted.state).includes('PRIVATE PRICE'), false); assert.equal(accepted.state.xml, first.state.xml); // NEW
    const rewrapHash = digest('deliver keys to eligible B'), delivered = await f.store.commitExchange('deliver-successor-keys', rewrapHash, previous => f.vaultA.prepare(previous, [endpointB, endpointA], rewrapHash)); // NEW
    assert.equal(delivered.state.exchangeVault.keyId, first.state.exchangeVault.keyId); assert.equal(delivered.state.exchangeVault.generation, 1); // NEW
    const reopenedB = createExchangeVault({ canvas: f.canvas, transport: f.transport('B') }), nextRing = await reopenedB.load(delivered.state); // NEW
    assert.deepEqual(await reopenedB.openAcceptedHead(head, digest(canonical(head)), nextRing), { price: 'PRIVATE PRICE', pickup: 'PRIVATE ADDRESS' }); // NEW
    assert.equal(await reopenedB.assertReady(delivered.state), true); await f.store.checkpoint(); const snapshot = await f.createStore().snapshot(); assert.deepEqual(snapshot.exchangeVault, delivered.state.exchangeVault); // NEW
    const duplicate = await f.createStore().commitExchange('deliver-successor-keys', rewrapHash, () => { throw new Error('Do not regenerate lost key-delivery ciphertext.'); }); assert.deepEqual(duplicate.receipt, delivered.receipt); // NEW
    await assert.rejects(reopenedB.openAcceptedHead({ ...head, revision: 9 }, digest(canonical(head)), nextRing), /accepted archive position/); // NEW
    await assert.rejects(f.store.coordinatorReadiness(), /key readiness is unavailable/, 'format support does not replace actual accepted-key possession'); // CHANGE
    const successor = f.createStore({ deviceId: 'B', keys: f.keys.B, profile: path.join(f.root, 'private-B'), beforeCoordinatorReady: state => reopenedB.assertReady(state) }); // CHANGE
    const readiness = await successor.coordinatorReadiness(); assert.equal(readiness.payload.extensions.privateCoordination, 1); assert.equal(readiness.payload.extensions.exchange, undefined); // CHANGE: hosting accepted encrypted state does not advertise complete trading or CSA workflows.

}); // NEW

test('revocation fences new content, rotates future encryption, and preserves prior-key settlement history', async t => { // NEW
    const f = await fixture(t), endpointA = await f.A.endpoint(), endpointB = await f.B.endpoint(), initialHash = digest('two coordinators'); // NEW
    const first = await f.store.commitExchange('two-coordinator-vault', initialHash, previous => f.vaultA.prepare(previous, [endpointA, endpointB], initialHash)), oldRing = await f.vaultB.load(first.state); // NEW
    const oldBody = await f.vaultA.sealHead({ message: 'Earlier coordination' }, 'earlier', oldRing); // NEW
    const before = await f.store.snapshot(), parsed = inspectDiagram(before.xml); parsed.cells.find(cell => cell.id === 'garden').node.setAttribute('trellis_access_grants_json', '[]'); // NEW
    const saved = await f.store.action('owner-editor', 'a', { kind: 'save', baseXml: before.xml, xml: parsed.document.serialize() }); assert.equal(saved.ok, true, saved.reason); // NEW
    const revoked = await f.store.snapshot(), head = { id: 'blocked-new-content', type: 'trade', garden: f.garden, revision: 1, previousDigest: digest(canonical(null)), requestHash: digest('blocked'), preparedPosition: { epoch: revoked.epoch, sequence: revoked.sequence, hash: revoked.headHash }, ...await f.vaultA.sealHead({ message: 'Future coordination' }, 'blocked-new-content', oldRing) }; // NEW
    assert.throws(() => applyExchangeRecord(revoked, { deviceId: 'A', userId: 'coordination', exchangeRecord: head }, f.canvas), /Rotate Exchange coordinator keys/); // NEW
    const rotationHash = digest('remove B future keys'), rotated = await f.store.commitExchange('rotate-excluded-device', rotationHash, previous => f.vaultA.prepare(previous, [endpointA], rotationHash)); // NEW
    assert.equal(rotated.state.exchangeVault.generation, 2); assert.notEqual(rotated.state.exchangeVault.keyId, first.state.exchangeVault.keyId); await assert.rejects(f.vaultB.load(rotated.state), { code: 'EXCHANGE_KEYS_UNAVAILABLE' }); // NEW
    const ring = await f.vaultA.load(rotated.state), oldHead = { id: 'earlier', ...oldBody }; assert.deepEqual(await f.vaultA.openAcceptedHead(oldHead, digest(canonical(oldHead)), ring), { message: 'Earlier coordination' }); // NEW
    const future = await f.vaultA.sealHead({ message: 'Future coordination' }, 'future', ring), previousKey = Buffer.from(oldRing.keys[oldRing.active], 'base64'); // NEW
    try { await assert.rejects(globalThis.TrellisIdentityProtocol.open(future.envelope.payload.body, previousKey, 'exchange-future')); } finally { previousKey.fill(0); } // NEW
    const stale = { ...rotated.state.exchangeVault, revision: 2, previousDigest: digest(canonical(first.state.exchangeVault)), keyId: first.state.exchangeVault.keyId, generation: 1, preparedPosition: { epoch: revoked.epoch, sequence: revoked.sequence, hash: revoked.headHash } }; // NEW
    assert.throws(() => applyExchangeRecord(revoked, { deviceId: 'A', userId: 'coordination', exchangeRecord: stale }, f.canvas), /new encryption generation/); // NEW
}); // NEW

test('legacy key bundles upgrade without changing old ciphertext and new vaults cannot downgrade', async t => { // CHANGE
    const f = await fixture(t), endpoint = await f.A.endpoint(), keys = Array.from({ length: 40 }, () => crypto.randomBytes(32)), active = digest(keys.at(-1)); // CHANGE
    const legacy = { version: 1, active, generation: 1, keys: Object.fromEntries(keys.map(key => [digest(key), key.toString('base64')])) }, hash = digest('legacy vault'); // CHANGE
    const first = await f.store.commitExchange('legacy-vault', hash, async previous => ({ id: 'coordinator-vault', type: 'vault', revision: 1, previousDigest: digest(canonical(null)), requestHash: hash, preparedPosition: { epoch: previous.epoch, sequence: previous.sequence, hash: previous.headHash }, keyId: active, generation: 1, recipients: [endpoint], envelope: await f.A.seal(legacy, [endpoint], 'exchange-vault-project') })); // CHANGE
    const body = await f.vaultA.sealHead({ original: true }, 'old', { ...legacy, active: digest(keys[0]) }), head = { id: 'old', ...body }; // CHANGE
    assert.equal((await f.A.refreshExchangeKeys({ shareId: 'project' })).changed, true); const upgraded = { state: await f.store.snapshot() }, ring = await f.vaultA.load(upgraded.state); assert.deepEqual(await f.A.refreshExchangeKeys({ shareId: 'project' }), { changed: false }); // CHANGE
    assert.equal(ring.version, 2); assert.equal(Object.keys(ring.keys).length, 1); assert.ok(JSON.stringify(ring).length < 600); assert.deepEqual(await f.vaultA.openAcceptedHead(head, digest(canonical(head)), ring), { original: true }); // CHANGE
    const successor = f.createStore({ beforeCoordinatorReady: state => f.vaultA.assertReady(state) }); assert.equal((await successor.coordinatorReadiness()).payload.extensions.boundedExchange, 1); // CHANGE
    const invalid = { ...upgraded.state.exchangeVault, revision: 3, previousDigest: digest(canonical(upgraded.state.exchangeVault)), preparedPosition: { epoch: upgraded.state.epoch, sequence: upgraded.state.sequence, hash: upgraded.state.headHash } }; delete invalid.keyFormat; // CHANGE
    assert.throws(() => applyExchangeRecord(upgraded.state, { deviceId: 'A', userId: 'coordination', exchangeRecord: invalid }, f.canvas), /key format/); // CHANGE
    const directory = path.join(f.canvas.folderPath, '.trellis', 'exchange-archive', 'keys'); await fs.rename(directory, directory + '-retained'); // CHANGE
    await assert.rejects(f.vaultA.assertReady(upgraded.state), { code: 'EXCHANGE_ARCHIVE_PENDING' }); await fs.rename(directory + '-retained', directory); // CHANGE
}); // CHANGE

test('ineligible endpoint delivery is denied before encryption and accepted vaults reject unknown recipients or stale positions', async t => { // NEW
    const f = await fixture(t), endpointA = await f.A.endpoint(), endpointC = await f.C.endpoint(), snapshot = await f.store.snapshot(); // NEW
    let sealed = false; const guarded = createExchangeVault({ canvas: f.canvas, transport: { ...f.A, async seal() { sealed = true; throw new Error('No private encryption for an unauthorized recipient.'); } } }); // NEW
    await assert.rejects(guarded.prepare(snapshot, [endpointA, endpointC], digest('invalid recipient')), /ineligible/); assert.equal(sealed, false); // NEW
    const valid = await f.vaultA.prepare(snapshot, [endpointA], digest('valid recipient')); // NEW
    const extraRecipient = { ...valid, recipients: [endpointA, endpointC] }; assert.throws(() => applyExchangeRecord(snapshot, { deviceId: 'A', userId: 'coordination', exchangeRecord: extraRecipient }, f.canvas), /eligible coordinator endpoints/); // NEW
    const stale = { ...valid, preparedPosition: { ...valid.preparedPosition, sequence: valid.preparedPosition.sequence + 1 } }; assert.throws(() => applyExchangeRecord(snapshot, { deviceId: 'A', userId: 'coordination', exchangeRecord: stale }, f.canvas), /state changed/); // NEW
    await assert.rejects(f.vaultB.prepare(snapshot, [endpointA], digest('wrong publisher')), /current coordinator/); // NEW
}); // NEW

test('coordinator key delivery and rotation preserve immutable history pages while excluding old keys from later messages', async t => { // NEW
    const f = await fixture(t), endpointA = await f.A.endpoint(), endpointB = await f.B.endpoint(), initialHash = digest('history key initialization'); // NEW
    const first = await f.store.commitExchange('history-vault', initialHash, previous => f.vaultA.prepare(previous, [endpointA], initialHash)); let ring = await f.vaultA.load(first.state); // NEW
    const archive = createExchangeArchive({ directory: path.join(f.root, 'encrypted-history'), writeImmutable }), stream = digest('agreement private thread'); // NEW
    const history = createExchangeHistory({ archive, seal: value => f.vaultA.sealHistory(value, stream, ring), open: (_envelope, _channel, selected) => f.vaultA.openAcceptedPage(selected.page, selected.address, ring), sign: value => signRecord(value, f.keys.A.privateKey), verify: record => verifyRecord(record, f.keys.A.publicKey), authorize: async () => true }); // NEW
    const pointer = await history.append({ version: 1, stream, head: null, count: 0 }, [{ id: 'earlier-message', text: 'Earlier private message' }]), originalPage = await archive.readPage(pointer.head); // NEW
    const deliverHash = digest('deliver history keys'), delivered = await f.store.commitExchange('history-deliver-B', deliverHash, previous => f.vaultA.prepare(previous, [endpointA, endpointB], deliverHash)), olderRingB = await f.vaultB.load(delivered.state); // NEW
    assert.equal((await f.vaultB.openAcceptedPage(originalPage, pointer.head, olderRingB)).entries[0].text, 'Earlier private message'); // NEW
    assert.equal(originalPage.envelope.payload.envelopes.some(envelope => envelope.deviceId === 'B'), false, 'key continuity does not rewrite old recipient envelopes'); // NEW
    const rotateHash = digest('exclude B from future history'), rotated = await f.store.commitExchange('history-rotate-B', rotateHash, previous => f.vaultA.prepare(previous, [endpointA], rotateHash)); ring = await f.vaultA.load(rotated.state); // NEW
    const next = await history.append(pointer, [{ id: 'later-message', text: 'Later private message' }]), latest = await archive.readPage(next.head); // NEW
    assert.notEqual(latest.vaultKeyId, originalPage.vaultKeyId); await assert.rejects(f.vaultB.openAcceptedPage(latest, next.head, olderRingB), { code: 'EXCHANGE_KEYS_UNAVAILABLE' }); // NEW
    assert.deepEqual((await history.read(next, { identityId: 'alice', epoch: 'epoch-A' })).entries.map(entry => entry.id), ['later-message', 'earlier-message']); assert.deepEqual(await archive.readPage(pointer.head), originalPage); // NEW
}); // NEW

test('replacing a coordinator encryption endpoint rotates the generation even when its signing identity remains approved', async t => { // NEW
    const f = await fixture(t), endpointA = await f.A.endpoint(), endpointB = await f.B.endpoint(), initialHash = digest('two endpoint keys'); // NEW
    const first = await f.store.commitExchange('endpoint-vault', initialHash, previous => f.vaultA.prepare(previous, [endpointA, endpointB], initialHash)); // NEW
    await fs.unlink(path.join(f.root, 'encryption-B', 'community-exchange.json')); const changedB = f.transport('B'), nextEndpoint = await changedB.endpoint(); // NEW
    assert.notDeepEqual(nextEndpoint.payload.exchangeKey, endpointB.payload.exchangeKey); const rotationHash = digest('replacement endpoint'); // NEW
    const changed = await f.store.commitExchange('replace-B-key', rotationHash, previous => f.vaultA.prepare(previous, [endpointA, nextEndpoint], rotationHash)); // NEW
    assert.equal(changed.state.exchangeVault.generation, first.state.exchangeVault.generation + 1); await assert.rejects(f.vaultB.load(changed.state)); // NEW
    assert.equal(await createExchangeVault({ canvas: f.canvas, transport: changedB }).assertReady(changed.state), true); // NEW
}); // NEW

test('automatic endpoint replacement requires source-bound endorsement of the accepted predecessor and rejects replay after rotation', async t => { // NEW
    const f = await fixture(t), endpointA = await f.A.endpoint(), oldB = await f.B.endpoint(), requestHash = digest('endpoint replay fixture'); // NEW
    await f.store.commitExchange('initial-endpoint-replay-keys', requestHash, previous => f.vaultA.prepare(previous, [endpointA, oldB], requestHash)); // NEW
    const endpointPath = path.join(f.canvas.folderPath, '.trellis', 'garden-community', 'endpoints', 'B.json'), updatePath = path.join(f.canvas.folderPath, '.trellis', 'garden-community', 'endpoint-updates', 'B.json'); // NEW
    await fs.unlink(path.join(f.root, 'encryption-B', 'community-exchange.json')); const replacementB = f.transport('B'), newB = await replacementB.endpoint(); // NEW
    await writeAtomic(endpointPath, JSON.stringify(newB)); const before = await f.store.snapshot(); // NEW
    assert.deepEqual(await f.A.refreshExchangeKeys({ shareId: f.canvas.shareId }), { changed: false }); assert.equal((await f.store.snapshot()).sequence, before.sequence, 'an unendorsed mutable file must not select new recipient keys'); // NEW
    assert.equal((await replacementB.publishExchangeEndpoint({ shareId: f.canvas.shareId })).changed, true); // NEW
    const endorsement = JSON.parse(await fs.readFile(updatePath)); assert.equal(endorsement.payload.previousDigest, digest(canonical(oldB))); assert.equal(endorsement.payload.shareId, f.canvas.shareId); // NEW
    const rotated = await f.A.refreshExchangeKeys({ shareId: f.canvas.shareId }); assert.equal(rotated.changed, true); assert.equal(rotated.generation, before.exchangeVault.generation + 1); // NEW
    const accepted = await f.store.snapshot(), version = accepted.sequence; assert.deepEqual(accepted.exchangeVault.recipients.find(endpoint => endpoint.payload.deviceId === 'B'), newB); // NEW
    assert.equal(await createExchangeVault({ canvas: f.canvas, transport: replacementB }).assertReady(accepted), true); await assert.rejects(f.vaultB.load(accepted)); // NEW
    await writeAtomic(endpointPath, JSON.stringify(oldB)); await writeAtomic(updatePath, JSON.stringify(endorsement)); // NEW
    assert.deepEqual(await f.A.refreshExchangeKeys({ shareId: f.canvas.shareId }), { changed: false }); assert.equal((await f.store.snapshot()).sequence, version); // NEW
    const forged = signRecord({ ...endorsement.payload, previousDigest: digest(canonical(newB)), endpoint: oldB }, f.keys.C.privateKey); await writeAtomic(updatePath, JSON.stringify(forged)); // NEW
    assert.deepEqual(await f.A.refreshExchangeKeys({ shareId: f.canvas.shareId }), { changed: false }); // NEW
    const otherProject = signRecord({ ...endorsement.payload, shareId: 'another-source', previousDigest: digest(canonical(newB)), endpoint: oldB }, f.keys.B.privateKey); await writeAtomic(updatePath, JSON.stringify(otherProject)); // NEW
    assert.deepEqual(await f.A.refreshExchangeKeys({ shareId: f.canvas.shareId }), { changed: false }); assert.equal((await f.store.snapshot()).exchangeVault.keyId, rotated.keyId); // NEW
}); // NEW

test('anonymous bootstrap delivery hides participant endpoints while retaining authenticated recipient-only content', async t => { // NEW
    const f = await fixture(t), endpointB = await f.B.endpoint(), endpointC = await f.C.endpoint(), message = await f.A.seal({ parties: ['alice', 'bob'], text: 'PRIVATE INVITATION' }, [endpointB], 'bootstrap-private', undefined, { anonymousRecipients: true }); // NEW
    assert.equal(message.payload.anonymous, true); assert.equal(message.payload.envelopes.every(envelope => !Object.hasOwn(envelope, 'deviceId')), true); // NEW
    assert.equal(canonical(message).includes('PRIVATE INVITATION'), false); assert.equal(canonical(message).includes(endpointB.payload.publicKey), false); // NEW
    assert.deepEqual(await f.B.open(message, 'bootstrap-private'), { parties: ['alice', 'bob'], text: 'PRIVATE INVITATION' }); assert.equal(await f.C.open(message, 'bootstrap-private'), null); assert.equal(await f.A.open(message, 'bootstrap-private'), null); // NEW
    const several = await f.A.seal({ text: 'Only intended recipients' }, [endpointC, endpointB], 'bootstrap-several', undefined, { anonymousRecipients: true }); // NEW
    assert.equal((await f.B.open(several, 'bootstrap-several')).text, 'Only intended recipients'); // NEW
    await assert.rejects(f.B.open(message, 'different-bootstrap'), /Invalid private request/); // NEW
    const snapshot = await f.store.snapshot(), head = { id: 'anonymous-head', type: 'listing', garden: f.garden, revision: 1, previousDigest: digest(canonical(null)), preparedPosition: { epoch: snapshot.epoch, sequence: snapshot.sequence, hash: snapshot.headHash }, requestHash: digest('anonymous heads are not supported'), envelope: await f.A.seal({ text: 'Invalid vault format' }, [endpointB], 'exchange-anonymous-head', undefined, { anonymousRecipients: true }) }; // NEW
    assert.throws(() => applyExchangeRecord(snapshot, { deviceId: 'A', userId: 'coordination', exchangeRecord: head }, f.canvas), /Invalid encrypted Exchange head/); // NEW
}); // NEW


/** An authenticated index root alone does not prove that an in-flight request can resume on its successor. */ // CHANGE
test('successor readiness requires the exact encrypted owner intent for each pending seed request', async t => { // CHANGE
    const f = await fixture(t), requestHash = digest('pending-intake-keys'), recipients = [await f.A.endpoint(), await f.B.endpoint()]; // CHANGE
    const accepted = await f.store.commitExchange('pending-intake-vault', requestHash, previous => f.vaultA.prepare(previous, recipients, requestHash)), ring = await f.vaultA.load(accepted.state); // CHANGE
    const { seedRequestApprovalId, seedRequestDeliveryId } = await import('../src/main/trellis-seed-request.js'); // CHANGE
    const agreementId = 'pending-request', scope = { projectId: f.canvas.diagramId, ownerIdentityId: 'alice' }, intent = await f.A.sign({ agreementId, operation: { id: 'original-request' } }); // CHANGE
    const id = 'workspace-outcome-' + digest(seedRequestApprovalId(agreementId)), outcome = { kind: 'workspace-outcome', intent: { scope }, signedSeedRequest: intent }; // CHANGE
    const archive = createExchangeArchive({ directory: path.join(f.canvas.folderPath, '.trellis', 'exchange-archive'), writeImmutable }); // CHANGE
    const address = await archive.storeHead({ id, ...await f.vaultA.sealHead(outcome, id, ring) }), historyRoot = (await archive.prepare(null, id, address)).afterRoot; // CHANGE
    const workspaceId = 'owner-workspace-' + digest(canonical([scope.projectId, scope.ownerIdentityId])); // CHANGE
    const head = { id: workspaceId, type: 'owner-workspace', workspace: scope, ...await f.vaultA.sealHead({ historyRoot }, workspaceId, ring) }; // CHANGE
    const state = { ...accepted.state, seedRequestProtocol: 1, exchangeRecords: { [head.id]: head }, exchangeSubmissions: { [seedRequestDeliveryId(agreementId)]: { agreementId, principalIdentityId: scope.ownerIdentityId, intentHash: digest(canonical(intent)) } } }; // CHANGE
    assert.equal(await f.vaultB.assertReady(state), true); // CHANGE
    const filename = path.join(f.canvas.folderPath, '.trellis', 'exchange-archive', 'heads', address + '.json'), originalBytes = await fs.readFile(filename); // CHANGE
    await fs.unlink(filename); await assert.rejects(f.vaultB.assertReady(state), { code: 'EXCHANGE_ARCHIVE_PENDING' }); // CHANGE
    await fs.writeFile(filename, originalBytes); assert.equal(await f.vaultB.assertReady(state), true); // CHANGE
    const changed = structuredClone(state); Object.values(changed.exchangeSubmissions)[0].intentHash = digest('different-request'); // CHANGE
    await assert.rejects(f.vaultB.assertReady(changed), { code: 'EXCHANGE_KEYS_UNAVAILABLE' }); // CHANGE
}); // CHANGE
