import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import { createProofRepository } from '../src/main/trellis-proof-repository.js'; // NEW
import { storeProjectAuthority, appendProjectAuthority } from '../src/main/trellis-project-proof-authority.js'; // NEW
import { prepareGardenEvidence, cloneGardenEvidence } from '../src/main/trellis-community-protocol.js'; // NEW
import { projectAuthorityRecord } from '../src/main/trellis-coordinator-policy.js'; // NEW
import { writeImmutable } from '../src/main/trellis-file-persistence.js'; // NEW
/** Garden-attested private access uses fresh signatures, current grants and device bindings without community authority. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import crypto from 'node:crypto'; // NEW
import { SYNC_PROTOCOL, canonical, digest, signRecord } from '../src/main/trellis-share-protocol.js'; // NEW
import { createSeedChannelPolicy, verifySeedChannelPolicy } from '../src/main/trellis-exchange-channel-policy.js'; // NEW
import { coordinatorReadiness } from '../src/main/trellis-coordinator-policy.js'; // NEW

async function fixture(t) { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-channel-policy-')); t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-channel-policy-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const repositories = new Map(); // NEW
    const keys = Object.fromEntries(['A', 'B', 'alice', 'delegate', 'bob', 'admin', 'replacement'].map(id => { const pair = crypto.generateKeyPairSync('ed25519'); return [id, { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }]; })); // NEW
    const endpoint = id => { const key = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).publicKey.export({ format: 'jwk' }); return signRecord({ schema: 3, kind: 'community-endpoint', deviceId: id, publicKey: keys[id].publicKey, exchangeKey: key }, keys[id].privateKey); }; // NEW
    const endpoints = { A: endpoint('A'), B: endpoint('B') }, anchors = Object.fromEntries(['A', 'B'].map(id => [id, { shareId: 'source-' + id, diagramId: 'diagram-' + id, genesisCoordinatorPublicKey: keys[id].publicKey }])); // NEW
    const ref = id => ({ diagramId: anchors[id].diagramId, pageId: 'page', gardenId: 'garden' }); // NEW
    const agreement = { id: 'trade', originAnchor: anchors.A, originGarden: ref('A'), gardens: ['A', 'B'].map(id => ({ anchor: anchors[id], garden: ref(id) })) }; // NEW
    const human = (id, identityId = id) => ({ userId: id + '-user', identityId, admin: id === 'admin', devices: [{ deviceId: id, publicKey: keys[id].publicKey, userId: id + '-user' }] }); // NEW
    const rows = { A: [human('alice'), human('delegate'), human('admin')], B: [human('bob')] }; // NEW
    const scopes = { A: ['alice', 'delegate'], B: ['bob'] }, positions = { A: { epoch: 'initial-A', sequence: 5, hash: digest('A-head') }, B: { epoch: 'initial-B', sequence: 7, hash: digest('B-head') } }; // NEW
    let communityId = 'community', online = true; const challenges = []; // NEW
    async function evidence(id) { // CHANGE
        const anchor = anchors[id], members = rows[id].flatMap(member => member.devices), authority = signRecord({ version: 1, kind: 'project-authority', ...anchor, deviceId: id, parent: positions[id], checkpointId: digest(id + '-checkpoint'), membershipVersion: 1, members, candidates: [] }, keys[id].privateKey); // NEW
        if (!repositories.has(id)) repositories.set(id, createProofRepository({ directory: path.join(root, id), scope: { kind: 'project', id: anchor.shareId }, writeImmutable })); // NEW
        const repository = repositories.get(id), coordination = await storeProjectAuthority(repository, authority); // NEW
        const record = signRecord({ schema: 3, kind: 'garden-evidence', descriptor: { shareId: anchor.shareId, diagramId: anchor.diagramId, membershipVersion: 1, coordinatorPublicKey: keys[id].publicKey }, revision: positions[id].sequence, coordination, members: rows[id], exchangeScopes: scopes[id].map(identityId => ({ identityId, pageId: 'page', gardenId: 'garden', capabilities: ['manage_seed_exchange'] })), binding: { communityId, generation: 'binding' }, name: 'Source ' + id }, keys[id].privateKey); // CHANGE
        await prepareGardenEvidence(record, anchor, { repository }); return record; // NEW
    } // NEW
    const authority = async anchor => { const id = anchor.shareId.slice(-1); challenges.push(id); return { evidence: await evidence(id), position: structuredClone(positions[id]), coordinatorEndpoint: endpoints[id] }; }; // NEW
    const transport = { endpoint: async () => endpoints.A, sign: async value => signRecord({ ...value, contractRevision: SYNC_PROTOCOL.contractRevision, authorDeviceId: 'A' }, keys.A.privateKey) }; // NEW
    const make = (options = {}) => createSeedChannelPolicy({ agreement, authority, transport, isOnline: () => online, ...options }); // NEW
    return { repositories, keys, endpoint, endpoints, anchors, agreement, rows, scopes, positions, challenges, evidence, authority, transport, make, human, community: value => { communityId = value; }, online: value => { online = value; } }; // NEW
} // NEW

/** Preserve only native verification handles while producing independent mutable policy test inputs. */ // NEW
function policyPayload(record) { // NEW
    const value = structuredClone(record.payload); value.sources = value.sources.map((source, index) => ({ ...source, evidence: cloneGardenEvidence(record.payload.sources[index].evidence) })); return value; // NEW
} // NEW

test('fresh garden policy admits current representatives, excludes unrelated administrators, and keeps system coordination separate', async t => { // CHANGE
    const f = await fixture(t), record = await f.make().read('challenge-one'), policy = verifySeedChannelPolicy(record, f.agreement, 'challenge-one'); // NEW
    assert.deepEqual(policy.members.map(member => member.identityId), ['alice', 'bob', 'delegate']); assert.deepEqual(f.challenges, ['B', 'A']); // NEW
    assert.equal(policy.coordinator.deviceId, 'A'); assert.equal(policy.members.some(member => member.deviceId === 'A' || member.identityId === 'admin'), false); // NEW
    assert.deepEqual(policy.members.find(member => member.identityId === 'delegate').gardens, [f.agreement.originGarden]); // NEW
    assert.equal(canonical(record).includes('mxGraphModel'), false); assert.equal(canonical(record).includes('private terms'), false); // NEW
}); // NEW

test('community departure keeps private access while current grant and device revocation close future access', async t => { // CHANGE
    const f = await fixture(t); f.community(null); let record = await f.make().read('after-departure'); // NEW
    assert.equal(verifySeedChannelPolicy(record, f.agreement, 'after-departure').members.length, 3); // NEW
    f.scopes.A = ['alice']; record = await f.make().read('after-grant-loss'); // NEW
    assert.deepEqual(verifySeedChannelPolicy(record, f.agreement, 'after-grant-loss').members.map(member => member.identityId), ['alice', 'bob']); // NEW
    f.rows.A[0].devices = []; record = await f.make().read('after-device-loss'); // NEW
    assert.deepEqual(verifySeedChannelPolicy(record, f.agreement, 'after-device-loss').members.map(member => member.identityId), ['bob']); // NEW
    f.rows.A[0].devices.push({ deviceId: 'replacement', userId: 'alice-user', publicKey: f.keys.replacement.publicKey }); record = await f.make().read('after-new-device'); // NEW
    assert.equal(verifySeedChannelPolicy(record, f.agreement, 'after-new-device').members.find(member => member.deviceId === 'replacement').identityId, 'alice'); // NEW
}); // NEW

test('nonce, source scope, accepted position and originating signature reject replay and mixed proofs', async t => { // CHANGE
    const f = await fixture(t), record = await f.make().read('fresh-nonce'); // NEW
    assert.throws(() => verifySeedChannelPolicy(record, f.agreement, 'different-nonce'), /stale/); // NEW
    const replace = change => { const value = policyPayload(record); change(value); return signRecord(value, f.keys.A.privateKey); }; // NEW
    assert.throws(() => verifySeedChannelPolicy(replace(value => { value.sources[1].position.sequence++; }), f.agreement, 'fresh-nonce'), /challenged/); // NEW
    assert.throws(() => verifySeedChannelPolicy(replace(value => { value.sources[1].anchor = value.sources[0].anchor; }), f.agreement, 'fresh-nonce'), /pinned source/); // NEW
    assert.throws(() => verifySeedChannelPolicy(signRecord(record.payload, f.keys.B.privateKey), f.agreement, 'fresh-nonce'), /must sign/); // NEW
    assert.throws(() => verifySeedChannelPolicy(replace(value => { value.contractRevision++; }), f.agreement, 'fresh-nonce'), /Invalid or stale/); // NEW
    const changed = structuredClone(f.agreement); changed.gardens[1].garden.gardenId = 'unrelated'; // NEW
    assert.throws(() => verifySeedChannelPolicy(record, changed, 'fresh-nonce'), /Invalid or stale/); // NEW
}); // NEW

test('origin signature binds its current encryption endpoint and denies another coordinator or private encryption keys', async t => { // CHANGE
    const f = await fixture(t), record = await f.make().read('endpoint-nonce'), value = policyPayload(record); // NEW
    value.coordinatorEndpoint = f.endpoints.B; assert.throws(() => verifySeedChannelPolicy(signRecord(value, f.keys.A.privateKey), f.agreement, 'endpoint-nonce'), /current originating/); // NEW
    const newEndpoint = f.endpoint('A'); value.coordinatorEndpoint = newEndpoint; // NEW
    assert.throws(() => verifySeedChannelPolicy({ ...record, payload: value }, f.agreement, 'endpoint-nonce'), /must sign/); // NEW
    const privateKey = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' }); // NEW
    value.coordinatorEndpoint = signRecord({ ...newEndpoint.payload, exchangeKey: privateKey }, f.keys.A.privateKey); // NEW
    assert.throws(() => verifySeedChannelPolicy(signRecord(value, f.keys.A.privateKey), f.agreement, 'endpoint-nonce'), /encryption key/); // NEW
    await assert.rejects(f.make({ transport: { ...f.transport, endpoint: async () => f.endpoints.B } }).read('wrong-coordinator'), /current originating endpoint/); // NEW
}); // NEW

test('conflicting identity or signing-key bindings across gardens close delivery before publishing policy', async t => { // CHANGE
    const f = await fixture(t); f.rows.B.push(f.human('delegate', 'different-person')); // NEW
    await assert.rejects(f.make().read('identity-collision'), /disagree/); // NEW
    f.rows.B.at(-1).identityId = 'delegate'; f.rows.B.at(-1).devices[0].publicKey = f.keys.admin.publicKey; // NEW
    await assert.rejects(f.make().read('key-collision'), /disagree/); // NEW
}); // NEW

test('same approved device can represent several gardens without acquiring unrelated scope', async t => { // CHANGE
    const f = await fixture(t); f.rows.B.push(f.human('delegate')); f.scopes.B.push('delegate'); // NEW
    const record = await f.make().read('shared-delegate'), policy = verifySeedChannelPolicy(record, f.agreement, 'shared-delegate'); // NEW
    assert.equal(policy.members.filter(member => member.identityId === 'delegate').length, 1); assert.equal(policy.members.find(member => member.identityId === 'delegate').gardens.length, 2); // NEW
}); // NEW

test('offline and interrupted challenges publish nothing, and a callback cannot substitute stale evidence', async t => { // CHANGE
    const f = await fixture(t); let signed = 0; const transport = { ...f.transport, sign: async value => { signed++; return f.transport.sign(value); } }; // NEW
    f.online(false); await assert.rejects(f.make({ transport }).read('offline'), /unavailable/); assert.deepEqual(f.challenges, []); // NEW
    f.online(true); await assert.rejects(f.make({ transport, authority: async anchor => { const result = await f.authority(anchor); f.online(false); return result; } }).read('lost-connection'), /unavailable/); // NEW
    assert.equal(signed, 0); f.online(true); // NEW
    await assert.rejects(f.make({ transport, authority: async anchor => { const result = await f.authority(anchor); result.position.sequence++; return result; } }).read('stale-position'), /challenged/); assert.equal(signed, 0); // NEW
    await assert.rejects(createSeedChannelPolicy({ agreement: f.agreement, authority: f.authority, transport }).read('default-offline'), /unavailable/); // NEW
}); // NEW

test('accepted scope rejects duplicate gardens, conflicting genesis keys and an unrelated origin', async t => { // NEW
    const f = await fixture(t), duplicate = structuredClone(f.agreement); duplicate.gardens.push(duplicate.gardens[0]); // NEW
    assert.throws(() => f.make({ agreement: duplicate }), /duplicate/); // NEW
    const changed = structuredClone(f.agreement); changed.gardens.push({ anchor: { ...changed.originAnchor, genesisCoordinatorPublicKey: f.keys.B.publicKey }, garden: { ...changed.originGarden, gardenId: 'another' } }); // NEW
    assert.throws(() => f.make({ agreement: changed }), /pinned project anchor/); // NEW
    assert.throws(() => f.make({ agreement: { ...f.agreement, originGarden: { ...f.agreement.originGarden, gardenId: 'unrelated' } } }), /originating garden/); // NEW
}); // NEW

test('verified originating-garden succession changes the system endpoint without expanding human access', async t => { // CHANGE
    const f = await fixture(t), original = await f.evidence('A'), parent = projectAuthorityRecord(original.payload.coordination).payload.parent, checkpointId = projectAuthorityRecord(original.payload.coordination).payload.checkpointId; // NEW
    const successor = { deviceId: 'replacement', publicKey: f.keys.replacement.publicKey, rank: 1 }, members = projectAuthorityRecord(original.payload.coordination).payload.members; // NEW
    const authority = signRecord({ ...projectAuthorityRecord(original.payload.coordination).payload, candidates: [successor] }, f.keys.A.privateKey); // NEW
    const readiness = coordinatorReadiness(f.anchors.A, { epoch: parent.epoch, sequence: parent.sequence, headHash: parent.hash }, checkpointId, successor, f.keys.replacement.privateKey); // NEW
    const repository = f.repositories.get('A'), predecessor = await storeProjectAuthority(repository, authority); // NEW
    const transition = signRecord({ version: 1, kind: 'coordinator-transition', shareId: f.anchors.A.shareId, diagramId: f.anchors.A.diagramId, parent, checkpointId, successorDeviceId: successor.deviceId, successorPublicKey: successor.publicKey, rank: 1, mode: 'planned', authorDeviceId: 'A', readiness, projectAuthority: predecessor }, f.keys.A.privateKey); // NEW
    const position = { epoch: 'epoch-' + digest(canonical(transition)), sequence: parent.sequence + 1, hash: digest('successor-head') }; // NEW
    const currentAuthority = signRecord({ ...authority.payload, deviceId: successor.deviceId, parent: position, members, candidates: [successor] }, f.keys.replacement.privateKey); // NEW
    const proof = signRecord({ ...original.payload, descriptor: { ...original.payload.descriptor, coordinatorPublicKey: successor.publicKey }, coordination: await storeProjectAuthority(repository, currentAuthority, await appendProjectAuthority(repository, null, authority, transition)) }, f.keys.replacement.privateKey), endpoint = f.endpoint('replacement'); // NEW
    await prepareGardenEvidence(proof, f.anchors.A, { repository }); // NEW
    const transport = { endpoint: async () => endpoint, sign: async value => signRecord({ ...value, contractRevision: SYNC_PROTOCOL.contractRevision, authorDeviceId: successor.deviceId }, f.keys.replacement.privateKey) }; // NEW
    const access = f.make({ transport, authority: anchor => anchor.shareId === f.anchors.A.shareId ? { evidence: proof, position, coordinatorEndpoint: endpoint } : f.authority(anchor) }); // NEW
    const record = await access.read('successor-challenge'), verified = verifySeedChannelPolicy(record, f.agreement, 'successor-challenge'); // NEW
    assert.equal(verified.coordinator.deviceId, 'replacement'); assert.deepEqual(verified.members.map(member => member.identityId), ['alice', 'bob', 'delegate']); // NEW
    const wrong = policyPayload(record); wrong.coordinatorEndpoint = f.endpoints.A; // NEW
    assert.throws(() => verifySeedChannelPolicy(signRecord(wrong, f.keys.A.privateKey), f.agreement, 'successor-challenge'), /current originating/); // NEW
}); // NEW

test('multiple modules share one project challenge and retain existing free-form garden and page IDs', async t => { // CHANGE
    const f = await fixture(t), agreement = structuredClone(f.agreement), garden = { diagramId: f.anchors.A.diagramId, pageId: 'page:older plan', gardenId: 'garden:bed 2' }; // NEW
    agreement.gardens.push({ anchor: f.anchors.A, garden }); // NEW
    const record = await f.make({ agreement, authority: async anchor => { const current = await f.authority(anchor); if (anchor.shareId === f.anchors.A.shareId) current.evidence = signRecord({ ...current.evidence.payload, exchangeScopes: [...current.evidence.payload.exchangeScopes, { identityId: 'alice', pageId: garden.pageId, gardenId: garden.gardenId, capabilities: ['manage_seed_exchange'] }] }, f.keys.A.privateKey); return current; } }).read('multiple-modules'); // NEW
    assert.deepEqual(f.challenges, ['B', 'A']); assert.equal(verifySeedChannelPolicy(record, agreement, 'multiple-modules').members.find(member => member.identityId === 'alice').gardens.length, 2); // NEW
}); // NEW

/** Recognized source coordinators own their permission results; agreement reads do not challenge every remote garden. */ // CHANGE
test('accepted source policy permits private reads through a remote source outage and consumes updated trusted results', async t => { // CHANGE
    const f = await fixture(t), accepted = new Map(); // CHANGE
    for (const source of f.agreement.gardens) accepted.set(source.anchor.shareId, await f.authority(source.anchor)); // CHANGE
    f.challenges.length = 0; // CHANGE
    const policy = f.make({ authority: async () => { throw new Error('Remote source is offline'); }, acceptedSource: async anchor => accepted.get(anchor.shareId) }); // CHANGE
    assert.equal(verifySeedChannelPolicy(await policy.read('accepted-source'), f.agreement, 'accepted-source').members.some(member => member.identityId === 'bob'), true); // CHANGE
    assert.deepEqual(f.challenges, []); // CHANGE
    f.scopes.B = []; accepted.set(f.anchors.B.shareId, await f.authority(f.anchors.B)); // CHANGE
    assert.equal(verifySeedChannelPolicy(await policy.read('updated-source'), f.agreement, 'updated-source').members.some(member => member.identityId === 'bob'), false); // CHANGE
}); // CHANGE
