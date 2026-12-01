/** Real signed project succession remains bounded and origin-scoped across restart. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import crypto from 'node:crypto'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import { canonical, digest, signRecord } from '../src/main/trellis-share-protocol.js'; // NEW
import { createProofRepository } from '../src/main/trellis-proof-repository.js'; // NEW
import { createProofVerificationCache } from '../src/main/trellis-proof-verification-cache.js'; // NEW
import { appendProjectAuthority, storeProjectAuthority, readProjectAuthority, projectAuthorityFrameAt } from '../src/main/trellis-project-proof-authority.js'; // NEW
import { projectAuthorityRecord, projectAuthorityParent, verifyProjectAuthority, automaticBackupApproval } from '../src/main/trellis-coordinator-policy.js'; // NEW
import { writeAtomic, writeImmutable } from '../src/main/trellis-file-persistence.js'; // NEW

const keys = () => { const pair = crypto.generateKeyPairSync('ed25519'); return { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }; }; // NEW
async function fixture(t, { invalidTransition = false, handoffs = 2 } = {}) { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-project-proof-')); // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-project-proof-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const a = keys(), b = keys(), pairs = { a, b }, members = Object.entries(pairs).map(([deviceId, pair]) => ({ deviceId, publicKey: pair.publicKey, userId: 'owner' })), candidates = members.map(member => ({ ...member, rank: 4 })); // NEW
    const anchor = { shareId: 'garden', diagramId: 'diagram', genesisCoordinatorPublicKey: a.publicKey }, scope = { kind: 'project', id: 'garden' }; // NEW
    const options = { directory: path.join(root, 'proofs'), scope, writeImmutable, verification: createProofVerificationCache({ directory: path.join(root, 'private'), keys: a, writeAtomic }) }, repository = createProofRepository(options); // NEW
    const fence = { deviceId: 'retired', userId: 'removed', publicKey: keys().publicKey, epoch: 'initial-a', acceptedThrough: 2, identityRevocation: { identityId: 'identity', revocationId: 'revoked' } }; // NEW
    const authority = (deviceId, epoch, sequence, hash, retiredMembers = [fence]) => signRecord({ version: 1, kind: 'project-authority', shareId: 'garden', diagramId: 'diagram', deviceId, parent: { epoch, sequence, hash }, checkpointId: 'c'.repeat(64), membershipVersion: 1, members, candidates, retiredMembers, requiredExtensions: { deviceRevocation: 1 } }, pairs[deviceId].privateKey); // NEW
    let incumbent = 'a', epoch = 'initial-a', sequence = 4, hash = '0'.repeat(64), ancestryRef = null; // NEW
    for (const successor of Array.from({ length: handoffs }, (_, index) => index % 2 ? 'a' : 'b')) { // NEW
        const record = authority(incumbent, epoch, sequence, hash), parent = record.payload.parent, readiness = signRecord({ version: 1, kind: 'coordinator-ready', shareId: 'garden', diagramId: 'diagram', parent, checkpointId: record.payload.checkpointId, deviceId: successor, publicKey: pairs[successor].publicKey, extensions: { deviceRevocation: 1 } }, pairs[successor].privateKey); // NEW
        const projectAuthority = await storeProjectAuthority(repository, record, ancestryRef); // NEW
        const transition = signRecord({ version: 1, kind: 'coordinator-transition', shareId: 'garden', diagramId: 'diagram', parent, checkpointId: record.payload.checkpointId, successorDeviceId: successor, successorPublicKey: pairs[successor].publicKey, rank: 4, mode: 'planned', authorDeviceId: incumbent, readiness, projectAuthority }, invalidTransition ? keys().privateKey : pairs[incumbent].privateKey); // CHANGE
        ancestryRef = await appendProjectAuthority(repository, ancestryRef, record, transition); epoch = 'epoch-' + digest(canonical(transition)); hash = digest(canonical(transition)); incumbent = successor; // NEW
    } // NEW
    const record = authority(incumbent, epoch, sequence, hash), evidence = await storeProjectAuthority(repository, record, ancestryRef); // NEW
    return { root, repository, options, anchor, record, evidence, ancestryRef, authority, incumbent, epoch, sequence, hash, pairs }; // NEW
} // NEW

test('project succession resolves referenced records and gives native objects immutable, anchor-bound verification handles', async t => { // CHANGE
    const f = await fixture(t); // NEW
    await f.repository.run(async () => { // NEW
        const verified = await readProjectAuthority(f.evidence, f.anchor, { repository: f.repository, requiredEpochs: ['initial-a'] }); // NEW
        assert.equal(verified.authority.coordinatorPublicKey, f.anchor.genesisCoordinatorPublicKey); assert.equal(verified.parents[0].parent.epoch, 'initial-a'); // NEW
        assert.deepEqual(projectAuthorityRecord(f.evidence), f.record); assert.equal(verifyProjectAuthority(f.evidence, f.anchor).retiredMembers[0].identityRevocation.revocationId, 'revoked'); // NEW
        assert.equal(projectAuthorityParent(f.evidence, 'initial-a').coordinatorPublicKey, f.anchor.genesisCoordinatorPublicKey); // NEW
        assert.throws(() => projectAuthorityParent(f.evidence, 'unloaded'), { code: 'PROOF_PENDING' }); // NEW
    }); // NEW
    assert.equal(verifyProjectAuthority(f.evidence, f.anchor).coordinatorDeviceId, 'a'); // CHANGE
    assert.throws(() => verifyProjectAuthority(structuredClone(f.evidence), f.anchor), { code: 'PROOF_PENDING' }); // NEW: worker/transport clones require their own scoped resolution.
    assert.throws(() => { projectAuthorityRecord(f.evidence).payload.members[0].publicKey = 'forged'; }, TypeError); // NEW
    const manifest = await f.repository.readRecord(f.evidence.ref); assert.equal(manifest.value.ancestry, undefined); assert.ok(Buffer.byteLength(canonical(manifest)) < 1200); // NEW
}); // NEW

test('first project ancestry verification resumes bounded steps after repository restart', async t => { // NEW
    const f = await fixture(t); let completed = false, pending = 0; // NEW
    for (let step = 0; step < 8 && !completed; step++) { // NEW
        const repository = createProofRepository(f.options); // NEW
        try { await repository.run(() => readProjectAuthority(f.evidence, f.anchor, { repository, maximumSteps: 1, requiredEpochs: ['initial-a'] })); completed = true; } catch (error) { assert.equal(error.code, 'PROOF_PENDING'); pending++; } // NEW
    } // NEW
    assert.equal(completed, true); assert.ok(pending >= 2); // NEW
}); // NEW

test('invalid signatures, dropped revocations and wrong origin cannot establish project authority', async t => { // NEW
    const invalid = await fixture(t, { invalidTransition: true }); await assert.rejects(readProjectAuthority(invalid.evidence, invalid.anchor, { repository: invalid.repository }), /Invalid coordinator transition authorization/); // NEW
    const f = await fixture(t), dropped = await storeProjectAuthority(f.repository, f.authority(f.incumbent, f.epoch, f.sequence, f.hash, []), f.ancestryRef); // NEW
    await assert.rejects(readProjectAuthority(dropped, f.anchor, { repository: f.repository }), /dropped an accepted linked-device retirement/); // NEW
    await assert.rejects(readProjectAuthority(f.evidence, { ...f.anchor, shareId: 'other' }, { repository: f.repository }), { code: 'PROOF_SCOPE' }); // NEW
    await assert.rejects(readProjectAuthority(f.evidence, { ...f.anchor, genesisCoordinatorPublicKey: keys().publicKey }, { repository: f.repository }), /Invalid project authority attestation/); // NEW
}); // NEW

/** A former system coordinator need not retain a personal account to authenticate its original approval. */ // NEW
test('automatic backup approvals retain their original signer after succession and serialization', async t => { // NEW
    const f = await fixture(t), descriptor = (await f.repository.readRecord(f.ancestryRef)).value, last = (await f.repository.readRecord(descriptor.tipRef)).value; // NEW
    const projectAuthority = last.transition.payload.projectAuthority, approval = signRecord({ version: 1, kind: 'backup-approval', shareId: f.anchor.shareId, diagramId: f.anchor.diagramId, deviceId: 'b', communityId: 'community', generation: 'generation', bindingGeneration: 'association', role: 'community-coordinator', automatic: true, projectAuthority, enabled: true }, f.pairs.b.privateKey); // NEW
    const canvas = { ...f.anchor, coordinatorDeviceId: 'a', coordinatorPublicKey: f.pairs.a.publicKey, members: [] }; // NEW
    assert.equal(automaticBackupApproval(approval, canvas), false); // NEW
    await readProjectAuthority(projectAuthority, f.anchor, { repository: f.repository }); assert.equal(automaticBackupApproval(approval, canvas), true); // NEW
    const cloned = structuredClone(approval), reopened = createProofRepository(f.options); assert.equal(automaticBackupApproval(cloned, canvas), false); // NEW
    await reopened.run(async () => { await readProjectAuthority(cloned.payload.projectAuthority, f.anchor, { repository: reopened }); assert.equal(automaticBackupApproval(cloned, canvas), true); }); // NEW
    assert.equal(automaticBackupApproval(signRecord({ ...approval.payload, deviceId: 'a' }, f.pairs.a.privateKey), canvas), false); // NEW: a substituted signer cannot borrow an authenticated ancestor.
}); // NEW

/** Resolving old action evidence reuses prefixes proven during a resumable first verification. */ // NEW
test('forty first-time succession frames resume once and historical source reads do not reverify their ancestry', async t => { // NEW
    const f = await fixture(t, { handoffs: 40 }); // NEW
    await assert.rejects(readProjectAuthority(f.evidence, f.anchor, { repository: f.repository }), { code: 'PROOF_PENDING' }); // NEW
    await readProjectAuthority(f.evidence, f.anchor, { repository: f.repository }); // NEW
    const frame = await projectAuthorityFrameAt(f.repository, f.ancestryRef, 20), evidence = frame.frame.transition.payload.projectAuthority; let frames = 0; // NEW
    const reader = { ...f.repository, readRecord: async (...args) => { const record = await f.repository.readRecord(...args); if (record.value.kind === 'project-authority-frame') frames++; return record; } }; // NEW
    assert.equal((await readProjectAuthority(evidence, f.anchor, { repository: reader })).authority.epoch, frame.frame.transition.payload.parent.epoch); assert.equal(frames, 0); // NEW
}); // NEW
