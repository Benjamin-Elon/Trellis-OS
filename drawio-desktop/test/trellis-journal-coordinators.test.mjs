import { SYNC_PROTOCOL } from '../src/main/trellis-share-protocol.js'; // NEW: fixtures follow the active participant contract.
import { createProofRepository } from '../src/main/trellis-proof-repository.js'; // NEW
import { storeProjectAuthority } from '../src/main/trellis-project-proof-authority.js'; // NEW
import { readCommunityProof } from '../src/main/trellis-community-proof-reader.js'; // NEW
/** Real project and community coordinators persist journal roots through checkpoints and ordinary edits. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import { createCollaborationStore } from '../src/main/trellis-collaboration-store.js'; // NEW
import { createCommunityCurrentState } from '../src/main/trellis-community-current-state.js'; // NEW
import { createCommunityTransport } from '../src/main/trellis-community-transport.js'; // NEW
import { createJournalArchive, journalScopeKey, projectJournalScope, projectJournalManagers, communityJournalManagers } from '../src/main/trellis-journal.js'; // NEW
import { writeAtomic, writeImmutable } from '../src/main/trellis-syncthing-service.js'; // NEW
import { canonical, digest, signRecord } from '../src/main/trellis-share-protocol.js'; // NEW
import { requiredCoordinatorExtensions } from '../src/main/trellis-coordinator-policy.js'; // NEW

async function fixture(t) { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-journal-coordinators-')); // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-journal-coordinators-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const pair = crypto.generateKeyPairSync('ed25519'), keys = { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }; // NEW
    const member = { deviceId: 'alice-device', userId: 'admin', publicKey: keys.publicKey }, canvas = { protocolVersion: 6, shareId: 'garden', diagramId: 'diagram', folderPath: root, diagramPath: path.join(root, 'Garden.drawio'), coordinatorDeviceId: member.deviceId, coordinatorPublicKey: keys.publicKey, members: [member] }; // NEW
    const transport = createCommunityTransport({ profile: path.join(root, 'crypto'), userDataPath: root, deviceId: () => member.deviceId, keys: () => keys, initialize: async () => {}, writeAtomic, writeImmutable }), endpoint = await transport.endpoint(); // NEW
    async function intent(scope) { // NEW
        const draft = await transport.seal({ title: 'Coordinator story', body: '<p>Saved safely.</p>', photos: [] }, [endpoint], 'journal-' + journalScopeKey(scope)); // NEW
        return transport.sign({ kind: 'journal-intent', version: 1, scope, operationId: crypto.randomUUID(), actorIdentityId: 'alice', entryId: 'story', action: 'save', expectedRevision: 0, at: Date.now(), draft, assets: [] }); // NEW
    } // NEW
    return { root, keys, member, canvas, transport, intent }; // NEW
} // NEW

test('project journal decisions survive checkpoint/restart, exact retries, and required-extension qualification', async t => { // NEW
    const f = await fixture(t), users = JSON.stringify({ usersEnabled: true, users: [{ id: 'admin', portableIdentityId: 'alice', name: 'Alice', admin: true }] }).replaceAll('"', '&quot;'); // NEW
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + users + '"><mxCell parent="0"/></object><mxCell id="bed" parent="1" vertex="1"/></root></mxGraphModel>'; // NEW
    const parameters = { canvas: f.canvas, keys: f.keys, deviceId: f.member.deviceId, profile: path.join(f.root, 'project-private'), writeAtomic, writeImmutable }; // NEW
    const store = createCollaborationStore(parameters); await store.initialize(xml); // NEW
    const scope = projectJournalScope(f.canvas), archive = createJournalArchive({ directory: path.join(f.root, '.trellis', 'journals'), writeImmutable }), intent = await f.intent(scope), operationId = 'journal-' + digest(canonical(intent)); // NEW
    const prepare = state => archive.prepare(state, intent, scope, projectJournalManagers(state, f.canvas)); // NEW
    await store.commitJournal(operationId, prepare, () => {}); // NEW
    const before = await store.snapshot(); assert.ok(before.journalRoot); assert.deepEqual(requiredCoordinatorExtensions(before, f.canvas).journals, 1); // NEW
    await store.commitJournal(operationId, () => { throw Error('An exact retry must use its accepted receipt.'); }, () => {}); // NEW
    assert.equal((await store.snapshot()).sequence, before.sequence); // NEW
    await store.action('journal-editor', 'admin', { kind: 'save', baseXml: xml, xml: xml.replace('id="bed"', 'id="bed" value="Updated bed"') }); assert.equal((await store.snapshot()).journalRoot, before.journalRoot); // NEW
    await store.checkpoint(); // NEW
    const restarted = createCollaborationStore(parameters), after = await restarted.snapshot(); // NEW
    assert.equal(after.journalRoot, before.journalRoot); assert.equal((await archive.lookup(after.journalRoot, 'story')).id, 'story'); // NEW
}); // NEW

test('community journal roots survive an ordinary details decision and portable checkpoint verification', async t => { // NEW
    const f = await fixture(t), anchor = { shareId: 'garden', diagramId: 'diagram', genesisCoordinatorPublicKey: f.keys.publicKey }; // NEW
    const authority = signRecord({ version: 1, kind: 'project-authority', shareId: 'garden', diagramId: 'diagram', deviceId: f.member.deviceId, parent: { epoch: 'initial-' + f.member.deviceId, sequence: 0, hash: '0'.repeat(64) }, checkpointId: '1'.repeat(64), membershipVersion: 1, members: [f.member], candidates: [] }, f.keys.privateKey); // NEW
    const sourceProofs = createProofRepository({ directory: path.join(f.root, 'project-proofs'), scope: { kind: 'project', id: anchor.shareId }, writeImmutable }), coordination = await storeProjectAuthority(sourceProofs, authority, null); // NEW
    const proof = signRecord({ schema: 3, kind: 'garden-evidence', descriptor: { shareId: 'garden', diagramId: 'diagram', membershipVersion: 1, coordinatorPublicKey: f.keys.publicKey }, revision: 1, coordination, members: [{ identityId: 'alice', userId: 'admin', admin: true, devices: [f.member] }], binding: { communityId: 'community', generation: 'binding' } }, f.keys.privateKey); // NEW
    const location = { kind: 'city', cityId: 'langley', name: 'Langley', region: 'British Columbia', country: 'Canada' }; // NEW
    const genesis = signRecord({ schema: 3, contractRevision: SYNC_PROTOCOL.contractRevision, id: 'genesis', communityId: 'community', authorDeviceId: f.member.deviceId, actorIdentityId: 'alice', clock: 1, parents: [], kind: 'create', data: { name: 'Community', description: '', evidence: proof, anchor, homeLocation: location } }, f.keys.privateKey), genesisHash = digest(canonical(genesis)); // NEW
    const parameters = { communityId: 'community', genesisHash, coordinatorDeviceId: f.member.deviceId, coordinatorPublicKey: f.keys.publicKey, deviceId: f.member.deviceId, keys: f.keys, directory: path.join(f.root, 'community'), profile: path.join(f.root, 'community-private'), writeAtomic, writeImmutable, capabilities: { communities: true }, proofs: createProofRepository({ directory: path.join(f.root, 'community/.trellis/proofs'), scope: { kind: 'community', id: 'community' }, writeImmutable, authorizeOrigin: async ({ ref }) => ref.scope.kind === 'project' && ref.scope.id === anchor.shareId }) }; // NEW
    const store = createCommunityCurrentState(parameters); await store.proofRepository.retain(coordination.ref, sourceProofs); await store.initialize(genesis); // NEW
    let snapshot = await store.read(); const scope = { kind: 'community', id: 'community', anchor: genesisHash }, archive = createJournalArchive({ directory: path.join(parameters.directory, 'journals'), writeImmutable }), intent = await f.intent(scope), prepared = await archive.prepare(snapshot.state, intent, scope, communityJournalManagers(snapshot.state)); // NEW
    await store.accept(signRecord({ schema: 3, id: 'journal-record', kind: 'journal-record', communityId: 'community', clock: snapshot.state.clock + 1, parents: snapshot.state.heads, authorDeviceId: f.member.deviceId, actorIdentityId: null, journalRecord: prepared }, f.keys.privateKey)); // NEW
    snapshot = await store.read(); const root = snapshot.state.journalRoot; // NEW
    await store.accept(signRecord({ schema: 3, id: 'details', kind: 'details', communityId: 'community', clock: snapshot.state.clock + 1, parents: snapshot.state.heads, authorDeviceId: f.member.deviceId, actorIdentityId: 'alice', data: { name: 'Renamed community', description: 'Still has a journal', homeLocation: location } }, f.keys.privateKey)); // NEW
    await store.checkpoint(); const restarted = createCommunityCurrentState(parameters), after = await restarted.read(); // NEW
    assert.equal(after.state.journalRoot, root); assert.equal(after.state.community.name, 'Renamed community'); // NEW
    const evidence = await restarted.exportEvidence(), verified = await readCommunityProof(evidence, { id: 'community', genesisHash, genesis }, { repository: restarted.proofRepository }); // NEW
    assert.equal(verified.snapshot.payload.state.metadata.journalRoot, root); assert.equal(requiredCoordinatorExtensions(after).journals, 1); // NEW
}); // NEW

