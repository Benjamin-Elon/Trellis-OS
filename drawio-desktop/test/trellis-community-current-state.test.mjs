import { SYNC_PROTOCOL } from '../src/main/trellis-share-protocol.js'; // NEW: fixtures follow the active participant contract.
/** Community checkpoints preserve domain authorization while ordinary reads remain independent of archives. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import crypto from 'node:crypto'; // NEW
import { createProofRepository } from '../src/main/trellis-proof-repository.js'; // NEW
import { storeProjectAuthority, appendProjectAuthority } from '../src/main/trellis-project-proof-authority.js'; // NEW
import { projectAuthorityRecord } from '../src/main/trellis-coordinator-policy.js'; // NEW
import { readCommunityProof } from '../src/main/trellis-community-proof-reader.js'; // NEW
import { hostingFixture } from './helpers/hosting-fixture.mjs'; // NEW
import { writeImmutable as durableImmutable } from '../src/main/trellis-file-persistence.js'; // NEW
import { signRecord, digest, canonical } from '../src/main/trellis-share-protocol.js'; // NEW
import { applyCommunityDecision, reduceCommunity, communityHash } from '../src/main/trellis-community-protocol.js'; // NEW
import { createCommunityCurrentState, verifyCommunityEvidence } from '../src/main/trellis-community-current-state.js'; // CHANGE
import { coordinatorReadiness } from '../src/main/trellis-coordinator-policy.js'; // CHANGE

/** Replace only coordinator-attested garden capabilities through a real incremental directory decision. */ // NEW
async function exchangeAuthority(f, capabilities, gardenId = 'module') { // NEW
    const before = (await f.store.read()).state, previous = before.evidence.get(f.anchor.shareId); // NEW
    const proof = signRecord({ ...previous.payload, revision: previous.payload.revision + 1, exchangeScopes: [{ identityId: 'identity', gardenId, pageId: '', capabilities }] }, f.keys.privateKey); // NEW
    const p = f.record('exchange-authority-' + proof.payload.revision, 'evidence-refresh', {}, before.clock + 1, before.heads).payload; // NEW
    await f.store.accept(signRecord({ ...p, evidenceHashes: [communityHash(proof)] }, f.keys.privateKey), [proof]); // NEW
    return (await f.store.read()).state; // NEW
} // NEW

function seedAdvertisement(overrides = {}) { // NEW
    const garden = { diagramId: 'diagram', gardenId: 'module' }; // NEW
    return { id: 'seed-offer', type: 'offer', garden, listing: { id: 'seed-offer', communityId: 'community', garden, cropRef: 'carrot', seeds: 50, owner: 'identity', terms: { kind: 'gift' }, area: 'North district', ...overrides } }; // NEW
} // NEW

async function fixture(t, overrides = {}) { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-community-current-')); // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-community-current-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const pair = crypto.generateKeyPairSync('ed25519'), keys = { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }; // NEW
    const member = { deviceId: 'device', userId: 'user', publicKey: keys.publicKey }, anchor = { shareId: 'garden', diagramId: 'diagram', genesisCoordinatorPublicKey: keys.publicKey }; // NEW
    const authority = signRecord({ version: 1, kind: 'project-authority', shareId: 'garden', diagramId: 'diagram', deviceId: 'device', parent: { epoch: 'initial-device', sequence: 0, hash: '0'.repeat(64) }, checkpointId: '1'.repeat(64), membershipVersion: 1, members: [member], candidates: [] }, keys.privateKey); // CHANGE
    const projectSource = createProofRepository({ directory: path.join(root, '.trellis', 'proofs'), scope: { kind: 'project', id: 'garden' }, writeImmutable: durableImmutable }), coordination = await storeProjectAuthority(projectSource, authority); // NEW
    const proofs = createProofRepository({ directory: path.join(root, '.trellis', 'proofs'), scope: { kind: 'community', id: 'community' }, writeImmutable: durableImmutable, authorizeOrigin: async ({ ref }) => ref.scope.kind === 'project' && ref.scope.id === 'garden' }); // NEW
    const proof = signRecord({ schema: 3, contractRevision: SYNC_PROTOCOL.contractRevision, kind: 'garden-evidence', descriptor: { shareId: 'garden', diagramId: 'diagram', membershipVersion: 1, coordinatorPublicKey: keys.publicKey }, revision: 1, coordination, members: [{ identityId: 'identity', userId: 'user', admin: true, devices: [member] }], binding: { communityId: 'community', generation: 'generation' }, name: 'Garden' }, keys.privateKey); // CHANGE
    const record = (id, kind, data, clock, parents) => signRecord({ schema: 3, contractRevision: SYNC_PROTOCOL.contractRevision, id, communityId: 'community', authorDeviceId: 'device', actorIdentityId: 'identity', clock, parents, kind, data: { ...(['create', 'details'].includes(kind) ? { homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' } } : {}), ...data } }, keys.privateKey); // NEW
    const genesis = record('genesis', 'create', { name: 'Community', description: '', evidence: proof, anchor }, 1, []), genesisHash = communityHash(genesis); // NEW
    const writeAtomic = async (filename, text) => { await fs.mkdir(path.dirname(filename), { recursive: true }); const temporary = filename + '.tmp'; await fs.writeFile(temporary, text); await fs.rename(temporary, filename); }; // NEW
    const writeImmutable = durableImmutable; // NEW
    const parameters = { communityId: 'community', genesisHash, coordinatorDeviceId: 'device', coordinatorPublicKey: keys.publicKey, deviceId: 'device', keys, directory: root, profile: path.join(root, 'private'), writeAtomic, writeImmutable, proofs, capabilities: { communities: true }, ...overrides }; // NEW
    const create = extra => createCommunityCurrentState({ ...parameters, canvas: { shareId: 'community', diagramId: 'community', coordinatorDeviceId: 'device', coordinatorPublicKey: keys.publicKey, genesis }, ...extra }), store = create(); await store.initialize(genesis); // NEW
    return { root, keys, proof, authority, projectSource, anchor, genesis, genesisHash, record, store, create, parameters }; // NEW
} // NEW

test('garden evidence follows a verified successor at an unchanged revision and cannot roll back to a higher-revision incumbent', async t => { // CHANGE
    const f = await fixture(t), pair = crypto.generateKeyPairSync('ed25519'), successor = { deviceId: 'successor', userId: 'user', publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }) }; // CHANGE
    const prior = f.authority.payload, members = [...prior.members, successor], authority = signRecord({ ...prior, members, candidates: [{ ...successor, rank: 4 }] }, f.keys.privateKey); // CHANGE
    const canvas = { ...f.anchor, coordinatorDeviceId: 'device', coordinatorPublicKey: f.keys.publicKey, members }, state = { epoch: prior.parent.epoch, sequence: prior.parent.sequence, headHash: prior.parent.hash }; // CHANGE
    const transition = signRecord({ version: 1, kind: 'coordinator-transition', shareId: f.anchor.shareId, diagramId: f.anchor.diagramId, parent: prior.parent, checkpointId: prior.checkpointId, successorDeviceId: successor.deviceId, successorPublicKey: successor.publicKey, rank: 4, mode: 'planned', authorDeviceId: 'device', readiness: coordinatorReadiness(canvas, state, prior.checkpointId, successor, pair.privateKey) }, f.keys.privateKey); // CHANGE
    const acceptedTransition = signRecord({ ...transition.payload, projectAuthority: await storeProjectAuthority(f.projectSource, authority) }, f.keys.privateKey), transitionHash = digest(canonical(acceptedTransition)), nextAuthority = signRecord({ ...authority.payload, deviceId: successor.deviceId, parent: { epoch: 'epoch-' + transitionHash, sequence: prior.parent.sequence, hash: transitionHash } }, pair.privateKey); // CHANGE
    const predecessor = await storeProjectAuthority(f.projectSource, authority), ancestryRef = await appendProjectAuthority(f.projectSource, null, authority, signRecord({ ...transition.payload, projectAuthority: predecessor }, f.keys.privateKey)); // NEW
    const payload = { ...f.proof.payload, revision: 2, coordination: predecessor, members: [{ ...f.proof.payload.members[0], devices: members }] }; // CHANGE
    let incumbent, next; // CHANGE
    for (let index = 0; index < 1024; index++) { // CHANGE: force the incumbent to win the old hash tie-break independently of random signing keys.
        incumbent = signRecord({ ...payload, name: 'Incumbent ' + index }, f.keys.privateKey); // CHANGE
        next = signRecord({ ...payload, name: 'Successor ' + index, descriptor: { ...payload.descriptor, coordinatorPublicKey: successor.publicKey }, coordination: await storeProjectAuthority(f.projectSource, nextAuthority, ancestryRef) }, pair.privateKey); // CHANGE
        if (communityHash(incumbent) > communityHash(next)) break; // CHANGE
    } // CHANGE
    assert.ok(communityHash(incumbent) > communityHash(next)); // CHANGE
    async function install(id, proof) { // CHANGE
        const current = (await f.store.read()).state, record = f.record(id, 'evidence-refresh', {}, current.clock + 1, current.heads); // CHANGE
        await f.store.accept(signRecord({ ...record.payload, evidenceHashes: [communityHash(proof)] }, f.keys.privateKey), [proof]); // CHANGE
        return (await f.store.read()).state.evidence.get(f.anchor.shareId); // CHANGE
    } // CHANGE
    await install('incumbent-proof', incumbent); // CHANGE
    assert.equal(projectAuthorityRecord((await install('successor-proof', next)).payload.coordination).payload.deviceId, successor.deviceId); // CHANGE
    assert.equal(projectAuthorityRecord((await install('late-incumbent', signRecord({ ...incumbent.payload, revision: 999 }, f.keys.privateKey))).payload.coordination).payload.deviceId, successor.deviceId); // CHANGE
    const sibling = signRecord({ ...transition.payload, mode: 'takeover', authorDeviceId: successor.deviceId, projectAuthority: predecessor }, pair.privateKey), siblingHash = digest(canonical(sibling)); // CHANGE
    const siblingAuthority = signRecord({ ...nextAuthority.payload, parent: { epoch: 'epoch-' + siblingHash, sequence: prior.parent.sequence, hash: siblingHash } }, pair.privateKey); // CHANGE
    const unrelated = signRecord({ ...next.payload, revision: 1000, coordination: await storeProjectAuthority(f.projectSource, siblingAuthority, await appendProjectAuthority(f.projectSource, null, authority, signRecord({ ...sibling.payload, projectAuthority: predecessor }, pair.privateKey))) }, pair.privateKey); // CHANGE
    await assert.rejects(install('unrelated-branch', unrelated), /unrelated coordinator branch|different branch/); // CHANGE: a separately valid sibling cannot replace the pinned successor by claiming a larger revision.
    await f.store.checkpoint(); const restarted = f.create(); // CHANGE
    assert.equal(projectAuthorityRecord((await restarted.read()).state.evidence.get(f.anchor.shareId).payload.coordination).payload.deviceId, successor.deviceId); // CHANGE
    assert.equal(projectAuthorityRecord((await readCommunityProof(await restarted.exportEvidence({ shareId: f.anchor.shareId }), { id: 'community', genesis: f.genesis, genesisHash: f.genesisHash }, { repository: restarted.proofRepository })).require('evidence', f.anchor.shareId).payload.coordination).payload.deviceId, successor.deviceId); // CHANGE
}); // CHANGE

test('authorized public seed advertisements survive checkpoints and exact-operation retries without private fields', async t => { // NEW
    const f = await fixture(t), state = await exchangeAuthority(f, ['manage_seed_exchange']), data = seedAdvertisement(); // NEW
    const publication = f.record('publish-seeds', 'exchange-listing', data, state.clock + 1, state.heads), receipt = await f.store.accept(publication); // NEW
    assert.deepEqual(await f.store.accept(publication), receipt); // NEW
    await f.store.checkpoint(); const restarted = f.create(), current = await restarted.read(); // NEW
    assert.deepEqual(current.state.exchangeListings['seed-offer'], { ...data.listing, type: 'offer' }); // NEW
    const portable = await readCommunityProof(await restarted.exportEvidence({ listingIds: ['seed-offer'] }), { id: 'community', genesis: f.genesis, genesisHash: f.genesisHash }, { repository: restarted.proofRepository }); // NEW
    assert.deepEqual(portable.require('exchangeListings', 'seed-offer'), current.state.exchangeListings['seed-offer']); // NEW
    await restarted.accept(f.record('withdraw-seeds', 'exchange-listing', { id: data.id, type: data.type, garden: data.garden, withdraw: true }, current.state.clock + 1, current.state.heads)); // NEW
    assert.equal(Object.keys((await restarted.read()).state.exchangeListings).length, 0); // NEW
}); // NEW

test('community administration and another garden scope cannot publish or withdraw seed advertisements', async t => { // NEW
    const f = await fixture(t), data = seedAdvertisement(); let state = (await f.store.read()).state; // NEW
    await assert.rejects(f.store.accept(f.record('admin-only', 'exchange-listing', data, state.clock + 1, state.heads)), /source-garden Exchange authority/); // NEW
    state = await exchangeAuthority(f, ['manage_seed_exchange'], 'another-module'); // NEW
    await assert.rejects(f.store.accept(f.record('wrong-module', 'exchange-listing', data, state.clock + 1, state.heads)), /source-garden Exchange authority/); // NEW
    state = await exchangeAuthority(f, ['manage_seed_exchange']); await f.store.accept(f.record('authorized-seeds', 'exchange-listing', data, state.clock + 1, state.heads)); // NEW
    state = await exchangeAuthority(f, []); // NEW
    await assert.rejects(f.store.accept(f.record('revoked-withdrawal', 'exchange-listing', { id: data.id, type: data.type, garden: data.garden, withdraw: true }, state.clock + 1, state.heads)), /source-garden Exchange authority/); // NEW
}); // NEW

test('public advertisement acceptance rejects private pickup data, nested private terms, and invalid advertised prices', async t => { // NEW
    const f = await fixture(t), state = await exchangeAuthority(f, ['manage_seed_exchange']); // NEW
    const invalid = [{ pickup: 'Secret address' }, { terms: { kind: 'gift', privateNote: 'Secret agreement' } }, { seeds: -1 }, { terms: { kind: 'sale', price: { amount: 3 } } }, { terms: { kind: 'sale', price: { amount: 3, currency: 'USD', privateNote: 'Secret' } } }, { garden: { diagramId: 'diagram', gardenId: 'module', privateCanvas: 'Secret' } }]; // NEW
    for (const [index, changes] of invalid.entries()) await assert.rejects(f.store.accept(f.record('private-or-invalid-' + index, 'exchange-listing', seedAdvertisement(changes), state.clock + 1, state.heads))); // NEW
    assert.equal(Object.keys((await f.store.read()).state.exchangeListings).length, 0); // NEW
}); // NEW

test('CSA advertisement needs publication authority, a valid calendar and only advertised share fields', async t => { // NEW
    const f = await fixture(t); let state = await exchangeAuthority(f, ['manage_csa']); // NEW
    const garden = { diagramId: 'diagram', gardenId: 'module' }, data = { id: 'season', type: 'program', garden, listing: { id: 'season', communityId: 'community', garden, year: 2026, start: '2026-06-01', end: '2026-06-29', weekday: 1, timeZone: 'America/Los_Angeles', currency: 'USD', capacity: 10, operator: 'identity', sizes: [{ id: 'base', multiplier: 1, price: 20 }] } }; // NEW
    await assert.rejects(f.store.accept(f.record('routine-manager', 'exchange-listing', data, state.clock + 1, state.heads)), /source-garden Exchange authority/); // NEW
    state = await exchangeAuthority(f, ['publish_csa']); // NEW
    for (const [index, changes] of [{ start: '2026-02-30' }, { timeZone: '' }, { sizes: [{ id: 'base', multiplier: 1, price: 20, privateMembers: ['Secret'] }] }].entries()) await assert.rejects(f.store.accept(f.record('invalid-program-' + index, 'exchange-listing', { ...data, listing: { ...data.listing, ...changes } }, state.clock + 1, state.heads))); // NEW
    await f.store.accept(f.record('valid-season', 'exchange-listing', data, state.clock + 1, state.heads)); // NEW
    assert.equal((await f.store.read()).state.exchangeListings.season.currency, 'USD'); // NEW
}); // NEW

test('current discovery removes advertisements when the source loses trading authority or leaves the community', async t => { // NEW
    const f = await fixture(t); let state = await exchangeAuthority(f, ['manage_seed_exchange']); // NEW
    await f.store.accept(f.record('publish-before-revocation', 'exchange-listing', seedAdvertisement(), state.clock + 1, state.heads)); // NEW
    state = await exchangeAuthority(f, []); assert.deepEqual(state.exchangeListings, {}); // NEW
    state = await exchangeAuthority(f, ['manage_seed_exchange']); await f.store.accept(f.record('republish-before-departure', 'exchange-listing', seedAdvertisement(), state.clock + 1, state.heads)); // NEW
    state = (await f.store.read()).state; await f.store.accept(f.record('detach-source', 'detach', { diagramId: 'diagram' }, state.clock + 1, state.heads)); // NEW
    assert.deepEqual((await f.store.read()).state.exchangeListings, {}); // NEW
    assert.equal((await f.store.receipt('publish-before-revocation')).record.payload.actorIdentityId, 'identity', 'discovery cleanup retains the exact historical operation receipt'); // NEW
}); // NEW
test('incremental community decisions match legacy domain semantics without retaining the accepted journal', async t => { // NEW
    const f = await fixture(t), records = [f.genesis]; let current = applyCommunityDecision(null, f.genesis, f.genesisHash); // NEW
    for (let index = 1; index <= 40; index++) { // NEW
        const record = f.record('edit-' + index, 'details', { name: 'Community ' + index, description: '' }, current.clock + 1, current.heads); records.push(record); // NEW
        current = applyCommunityDecision(current, record, f.genesisHash); assert.deepEqual(current.accepted, []); assert.equal(current.evidence.size, 1); assert.equal(current.heads.length, 1); // NEW
    } // NEW
    const replayed = reduceCommunity(records, f.genesisHash); assert.deepEqual(current.community, replayed.community); assert.deepEqual(current.members, replayed.members); assert.deepEqual(current.administrators, replayed.administrators); // NEW
    assert.deepEqual(current.heads, replayed.heads); assert.equal(current.clock, replayed.clock); // NEW
}); // NEW
test('restart uses a checkpoint and bounded tail after covered community decisions become unavailable', async t => { // NEW
    const f = await fixture(t); // NEW
    for (let index = 1; index <= 32; index++) { const state = (await f.store.read()).state; await f.store.accept(f.record('edit-' + index, 'details', { name: 'Name ' + index, description: '' }, state.clock + 1, state.heads)); } // NEW
    const checkpoint = JSON.parse(await fs.readFile(path.join(f.root, 'current-v3/heads/device.json'), 'utf8')).payload; assert.equal(checkpoint.checkpointSequence, 30); // NEW
    for (let sequence = 1; sequence <= 30; sequence++) await fs.unlink(path.join(f.root, 'current-v3/decisions', String(sequence).padStart(12, '0') + '.json')); // NEW
    assert.equal((await f.create().read()).state.community.name, 'Name 32'); // NEW
    const replay = f.create(), state = (await replay.read()).state; const record = f.record('after-restart', 'details', { name: 'Restarted', description: '' }, state.clock + 1, state.heads); // NEW
    const first = await replay.accept(record), duplicate = await replay.accept(record); assert.deepEqual(first, duplicate); assert.equal((await replay.read()).sequence, 33); // NEW
    await assert.rejects(replay.accept(f.record('after-restart', 'details', { name: 'Collision', description: '' }, state.clock + 1, state.heads)), /reused/); // NEW
}); // NEW
test('invalid author and stale community bases cannot borrow checkpoint authority', async t => { // NEW
    const f = await fixture(t), state = (await f.store.read()).state; // NEW
    const body = f.record('forged', 'details', { name: 'Stolen', description: '' }, state.clock + 1, state.heads).payload; body.actorIdentityId = 'other'; // NEW
    await assert.rejects(f.store.accept(signRecord(body, f.keys.privateKey)), /administrator/); // NEW
    await f.store.accept(f.record('accepted', 'details', { name: 'Accepted', description: '' }, state.clock + 1, state.heads)); // NEW
    await assert.rejects(f.store.accept(f.record('stale', 'details', { name: 'Stale', description: '' }, state.clock + 1, state.heads)), /changed/); // NEW
    assert.equal((await f.store.read()).state.community.name, 'Accepted'); // NEW
}); // NEW
test('an interrupted head publication repairs the next exact decision and does not duplicate it', async t => { // NEW
    const f = await fixture(t); let fail = true; // NEW
    const store = f.create({ writeAtomic: async (filename, text) => { if (fail && filename.endsWith(path.join('heads', 'device.json'))) { fail = false; throw Error('Interrupted head'); } await f.parameters.writeAtomic(filename, text); } }); // NEW
    const state = (await store.read()).state, record = f.record('interrupted', 'details', { name: 'Recovered', description: '' }, state.clock + 1, state.heads); // NEW
    await assert.rejects(store.accept(record), /Interrupted/); const restarted = f.create(); const receipt = await restarted.accept(record); // NEW
    assert.equal(receipt.sequence, 1); assert.equal((await restarted.read()).state.community.name, 'Recovered'); // NEW
}); // NEW
test('signed rollback and caller mutations cannot replace accepted community state', async t => { // NEW
    const f = await fixture(t), old = await fs.readFile(path.join(f.root, 'current-v3/heads/device.json')); // NEW
    const returned = await f.store.read(), record = f.record('accepted', 'details', { name: 'Current', description: '' }, returned.state.clock + 1, returned.state.heads); // NEW
    returned.state.community.name = 'Caller mutation'; assert.equal((await f.store.read()).state.community.name, 'Community'); // NEW
    await f.store.accept(record); await fs.writeFile(path.join(f.root, 'current-v3/heads/device.json'), old); // NEW
    await assert.rejects(f.create().read(), /regressed/); // NEW
}); // NEW
test('portable directory selections reject tampering, expansion and a substituted trust anchor', async t => { // CHANGE
    const f = await fixture(t), state = (await f.store.read()).state; // CHANGE
    await f.store.accept(f.record('exported', 'details', { name: 'Portable directory', description: '' }, state.clock + 1, state.heads)); // CHANGE
    const proof = await f.store.exportEvidence(), entry = { id: 'community', genesis: f.genesis, genesisHash: f.genesisHash }, repository = f.store.proofRepository; // CHANGE
    assert.equal((await readCommunityProof(proof, entry, { repository })).snapshot.payload.state.metadata.community.name, 'Portable directory'); // CHANGE
    const manifest = await repository.readRecord(proof), changed = structuredClone(manifest.value); changed.head.signature = 'invalid'; // CHANGE
    const substituted = await repository.putRecord(changed, manifest.dependencies); await assert.rejects(readCommunityProof(substituted, entry, { repository }), /signature|head/u); // CHANGE
    assert.throws(() => verifyCommunityEvidence(proof, entry), { code: 'UNSUPPORTED_PROOF_FORMAT' }); // CHANGE
    await assert.rejects(readCommunityProof(proof, { ...entry, genesisHash: '0'.repeat(64) }, { repository }), /genesis|manifest|head/u); // CHANGE
}); // CHANGE
test('cancellation after an immutable decision stops publication and restart recovers the preserved intent', async t => { // NEW
    const f = await fixture(t); let canceled = false, entered, release; // NEW
    const waiting = new Promise(resolve => { entered = resolve; }), gate = new Promise(resolve => { release = resolve; }); // NEW
    const store = f.create({ assertActive: () => { if (canceled) throw Object.assign(new Error('Canceled'), { code: 'ABORT_ERR' }); }, writeImmutable: async (filename, record) => { await f.parameters.writeImmutable(filename, record); if (filename.includes(path.sep + 'decisions' + path.sep)) { entered(); await gate; } } }); // NEW
    const state = (await store.read()).state, record = f.record('canceled', 'details', { name: 'Recovered after stop', description: '' }, state.clock + 1, state.heads); // NEW
    const acceptance = store.accept(record), rejected = assert.rejects(acceptance, { code: 'ABORT_ERR' }); await waiting; canceled = true; release(); await rejected; // NEW
    const head = JSON.parse(await fs.readFile(path.join(f.root, 'current-v3/heads/device.json'), 'utf8')); assert.equal(head.payload.sequence, 0); // NEW
    const restarted = f.create(); assert.equal((await restarted.accept(record)).sequence, 1); assert.equal((await restarted.read()).state.community.name, 'Recovered after stop'); // NEW
}); // NEW
test('authoritative evidence can remove its relaying member without admitting future personal commands', async t => { // NEW
    const f = await fixture(t), state = (await f.store.read()).state; // NEW
    const proof = signRecord({ ...f.proof.payload, revision: 2, members: [] }, f.keys.privateKey); // NEW
    const relay = signRecord({ ...f.record('revocation', 'evidence-refresh', {}, state.clock + 1, state.heads).payload, evidenceHashes: [communityHash(proof)] }, f.keys.privateKey); // NEW
    await f.store.accept(relay, [proof]); const revoked = (await f.store.read()).state; assert.equal(revoked.members.size, 0); // NEW
    await assert.rejects(f.store.accept(f.record('after-revocation', 'details', { name: 'Unauthorized', description: '' }, revoked.clock + 1, revoked.heads)), /administrator/); // NEW
}); // NEW

test('minimal valid public source proofs remain byte-verifiable through directory checkpoint and restart without a display name', async t => { // NEW
    const f = await fixture(t), { name, ...payload } = f.proof.payload, proof = signRecord(payload, f.keys.privateKey), genesis = f.record('minimal-genesis', 'create', { name: 'Community', description: '', evidence: proof, anchor: f.anchor }, 1, []), genesisHash = communityHash(genesis); // NEW
    const parameters = { ...f.parameters, genesisHash, directory: path.join(f.root, 'minimal'), profile: path.join(f.root, 'minimal-private') }, store = createCommunityCurrentState(parameters); // NEW
    await store.initialize(genesis); await store.checkpoint(); const reopened = createCommunityCurrentState(parameters), state = (await reopened.read()).state; assert.equal(state.gardens[0].name, 'Garden project'); // NEW
    assert.equal((await readCommunityProof(await reopened.exportEvidence({ shareId: f.anchor.shareId }), { id: 'community', genesis, genesisHash }, { repository: reopened.proofRepository })).require('gardens', 'diagram').name, 'Garden project'); // NEW
}); // NEW

test('scoped private source authority cannot replace public community membership or initialize public discovery', async t => { // NEW
    const f = await fixture(t), before = (await f.store.read()).state, privateProof = signRecord({ ...f.proof.payload, revision: f.proof.payload.revision + 1, privateAuthority: true }, f.keys.privateKey), original = f.record('reject-private-roster', 'evidence-refresh', {}, before.clock + 1, before.heads); // NEW
    await assert.rejects(f.store.accept(signRecord({ ...original.payload, evidenceHashes: [communityHash(privateProof)] }, f.keys.privateKey), [privateProof]), /scoped private authority/); // NEW
    assert.deepEqual((await f.store.read()).state.evidence.get(f.anchor.shareId), before.evidence.get(f.anchor.shareId)); // NEW
    const genesis = f.record('private-genesis', 'create', { name: 'Community', description: '', evidence: privateProof, anchor: f.anchor }, 1, []); assert.throws(() => applyCommunityDecision(null, genesis, communityHash(genesis)), /full public proof/); // NEW
}); // NEW

/** Both geographic choices survive the signed directory's current-state path. */ // NEW
test('community city updates survive checkpoint evidence and restart while missing locations are rejected', async t => { // NEW
    const f = await fixture(t); // NEW
    for (const homeLocation of [{ kind: 'city', cityId: 'elsewhere', name: 'Other city', region: 'Other region', country: 'Canada' }, { kind: 'city', cityId: 'another', name: 'Another city', region: 'Other region', country: 'Canada' }]) { // NEW
        const state = (await f.store.read()).state; await f.store.accept(f.record('location-' + homeLocation.cityId, 'details', { name: 'Community', description: '', homeLocation }, state.clock + 1, state.heads)); // NEW
        assert.deepEqual((await f.create().read()).state.community.homeLocation, homeLocation); // NEW
        assert.deepEqual((await readCommunityProof(await f.store.exportEvidence(), { id: 'community', genesis: f.genesis, genesisHash: f.genesisHash }, { repository: f.store.proofRepository })).snapshot.payload.state.metadata.community.homeLocation, homeLocation); // NEW
    } // NEW
    const state = (await f.store.read()).state; await assert.rejects(f.store.accept(f.record('missing-location', 'details', { name: 'Community', homeLocation: null }, state.clock + 1, state.heads)), /home city/u); // NEW
}); // NEW

/** Immutable signed pages must remain readable while the accepted-state owner is waiting on disk. */ // NEW
test('signed proof point reads do not wait behind a blocked accepted head publication', async t => { // NEW
    const f = await fixture(t); let blocked = false, entered, release; const waiting = new Promise(resolve => { entered = resolve; }), gate = new Promise(resolve => { release = resolve; }); // NEW
    const store = f.create({ writeAtomic: async (filename, text) => { if (blocked && filename.endsWith(path.join('heads', 'device.json'))) { entered(); await gate; } return f.parameters.writeAtomic(filename, text); } }); // NEW
    const before = await store.read(); blocked = true; const publishing = store.accept(f.record('blocked-head', 'details', { name: 'Next directory', description: '' }, before.state.clock + 1, before.state.heads)); // NEW
    await waiting; let timer; // NEW
    try { // NEW
        const ref = await Promise.race([store.exportEvidence(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Point read waited behind the accepted-state queue.')), 5000); })]); // NEW
        const selected = await readCommunityProof(ref, { id: 'community', genesis: f.genesis, genesisHash: f.genesisHash }, { repository: store.proofRepository }); assert.equal(selected.facts.metadata.community.name, 'Community'); // NEW
    } finally { clearTimeout(timer); blocked = false; release(); await publishing; } // NEW
    assert.equal((await store.read()).state.community.name, 'Next directory'); // NEW
}); // NEW

/** Hosted directory authority is a scoped service grant, not a fabricated administrator membership. */ // NEW
test('hosted community consent survives checkpoint restart and authenticates a nonhuman successor', async t => { // NEW
    const f = await fixture(t, { capabilities: { communities: true, handoff: true, takeover: true } }), entry = { id: 'community', genesis: f.genesis, genesisHash: f.genesisHash }; // NEW
    const { hosting, worker } = hostingFixture({ kind: 'community', id: entry.id, anchor: entry.genesisHash }, { at: Date.now() }); // NEW
    const before = (await f.store.read()).state; // NEW
    await f.store.accept(f.record('hosting-consent', 'coordination', { operation: 'hosting', hosting, revision: 0, at: Date.now() }, before.clock + 1, before.heads)); // NEW
    await f.store.checkpoint(); const restarted = f.create(); const state = (await restarted.read()).state; // NEW
    assert.equal(state.members.has('hosted-worker'), false); assert.equal(state.administrators.includes('hosted-worker'), false); // NEW
    assert.equal(state.coordination.hosting.approvedBy, 'identity'); // NEW
    const view = await readCommunityProof(await restarted.exportEvidence({ candidateIds: ['hosted-worker'] }), entry, { repository: restarted.proofRepository }); // NEW
    assert.equal(view.candidate('hosted-worker').publicKey, worker.publicKey); assert.equal(view.candidate('hosted-worker').source, 'hosted'); // NEW
    const next = f.create({ deviceId: 'hosted-worker', keys: worker, profile: path.join(f.root, 'hosted-private') }); // NEW
    await next.read(); const readiness = await next.coordinatorReadiness(), position = await restarted.coordinationPosition({ candidateIds: ['hosted-worker'] }); // NEW
    const candidate = view.candidate('hosted-worker'); // NEW
    const transition = signRecord({ version: 1, kind: 'coordinator-transition', shareId: 'community', diagramId: 'community', parent: { epoch: readiness.payload.parent.epoch, sequence: readiness.payload.parent.sequence, hash: readiness.payload.parent.hash }, checkpointId: position.checkpointId, successorDeviceId: candidate.deviceId, successorPublicKey: candidate.publicKey, rank: candidate.rank, successionOrder: candidate.successionOrder, coordinationSnapshot: digest(canonical(state.coordination)), mode: 'planned', authorDeviceId: 'device', readiness, parentEvidenceRef: position.communityProofRef }, f.keys.privateKey); // NEW
    await restarted.beginCoordinatorHandoff(transition); await next.adoptCoordinator(transition); // NEW
    const accepted = await readCommunityProof(await next.exportEvidence(), entry, { repository: next.proofRepository }); // NEW
    assert.equal(accepted.role.deviceId, 'hosted-worker'); assert.equal(accepted.snapshot.payload.requiredExtensions.hostedCoordination, 1); // NEW
}); // NEW
