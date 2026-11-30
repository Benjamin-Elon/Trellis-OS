/** Durability and isolation at the local index/registration boundary. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import { createProjectRegistry, REGISTRY_VERSION } from '../src/main/trellis-project-registry.js'; // NEW
import { writeAtomic } from '../src/main/trellis-syncthing-service.js'; // NEW

async function fixture(t, options = {}) { // NEW
    const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-registry-')); // NEW
    t.after(() => fs.rm(profile, { recursive: true, force: true })); // NEW
    const reads = [], store = createProjectRegistry({ profile, writeAtomic, onRead: kind => reads.push(kind), ...options }); // NEW
    const index = () => fs.readFile(path.join(profile, 'canvases.json'), 'utf8').then(JSON.parse); // NEW
    return { profile, store, reads, index, record: reference => path.join(profile, 'project-registrations', reference) }; // NEW
} // NEW
function canvas(shareId = 'garden') { // NEW
    return { shareId, diagramId: 'diagram-' + shareId, folderPath: '/managed/' + shareId, diagramPath: '/managed/' + shareId + '/Garden.drawio', filename: 'Garden.drawio', label: 'Garden', members: [{ deviceId: 'owner', publicKey: 'public', userId: 'admin' }], membershipVersion: 1 }; // NEW
} // NEW

test('large runtime policies stay out of the compact index and registrations; listing is index-only', async t => { // NEW
    const f = await fixture(t), project = f.store.runtime(canvas()); // NEW
    project.backupConsents = [{ communityProof: { image: 'x'.repeat(12 * 1024 * 1024) } }]; // NEW
    project.coordinatorAncestry = [{ evidence: 'signed-evidence'.repeat(5000) }]; // NEW
    project.unexpectedRuntimePayload = 'must not persist'; // NEW
    await f.store.save([project]); // NEW
    const index = await f.index(), bytes = JSON.stringify(index); // NEW
    assert.equal(index.version, REGISTRY_VERSION); assert.ok(Buffer.byteLength(bytes) < 2048); // NEW
    assert.doesNotMatch(bytes, /backupConsents|coordinatorAncestry|members|unexpectedRuntime/); // NEW
    const text = await fs.readFile(f.record(index.entries[0].registrationRef), 'utf8'); // NEW
    assert.doesNotMatch(text, /backupConsents|unexpectedRuntime/); // NEW
    assert.equal(JSON.stringify(project).includes('communityProof'), false); // NEW
    const cold = createProjectRegistry({ profile: f.profile, writeAtomic, onRead: kind => f.reads.push(kind) }); // NEW
    const [loaded] = await cold.load(); assert.deepEqual(f.reads, ['index']); // NEW
    assert.equal(loaded.coordinatorAncestry, undefined); await cold.hydrate(loaded); // NEW
    assert.deepEqual(loaded.members, project.members); assert.deepEqual(loaded.coordinatorAncestry, project.coordinatorAncestry); // NEW
    assert.equal(loaded.backupConsents, undefined); assert.deepEqual(f.reads, ['index', 'registration']); // NEW
}); // NEW

for (const failure of ['missing', 'corrupt']) test(failure + ' registration is isolated and its reference survives unrelated saves', async t => { // NEW
    const f = await fixture(t); await f.store.save([canvas('bad'), canvas('good')]); // NEW
    const index = await f.index(), reference = index.entries[0].registrationRef; // NEW
    if (failure === 'missing') await fs.unlink(f.record(reference)); else await fs.writeFile(f.record(reference), '{}'); // NEW
    const cold = createProjectRegistry({ profile: f.profile, writeAtomic }), projects = await cold.load(); // NEW
    await assert.rejects(cold.hydrate(projects[0])); await cold.hydrate(projects[1]); // NEW
    projects[1].label = 'Renamed'; await cold.save(projects); // NEW
    assert.equal((await f.index()).entries[0].registrationRef, reference); // NEW
    const fresh = createProjectRegistry({ profile: f.profile, writeAtomic }), next = await fresh.load(); // NEW
    await fresh.hydrate(next[1]); assert.equal(next[1].label, 'Renamed'); // NEW
}); // NEW

test('an interrupted index commit preserves the previous referenced generation and permits retry', async t => { // NEW
    let interrupted = false; // NEW
    const f = await fixture(t, { writeAtomic: async (filename, text) => { if (interrupted && filename.endsWith('canvases.json')) throw new Error('Injected index interruption'); return writeAtomic(filename, text); } }); // NEW
    const project = canvas(); await f.store.save([project]); const before = await f.index(); // NEW
    interrupted = true; project.label = 'Pending rename'; await assert.rejects(f.store.save([project]), /interruption/); // NEW
    assert.deepEqual(await f.index(), before); await fs.access(f.record(before.entries[0].registrationRef)); // NEW
    const cold = createProjectRegistry({ profile: f.profile, writeAtomic }), [old] = await cold.load(); // NEW
    await cold.hydrate(old); assert.equal(old.label, 'Garden'); // NEW
    interrupted = false; await f.store.save([project]); assert.equal((await f.index()).entries[0].label, 'Pending rename'); // NEW
}); // NEW

test('concurrent updates commit coherent snapshots in request order', async t => { // NEW
    const f = await fixture(t, { writeAtomic: async (filename, text) => { // NEW
        if (filename.endsWith('canvases.json')) for (const entry of JSON.parse(text).entries) { // NEW
            const record = JSON.parse(await fs.readFile(path.join(path.dirname(filename), 'project-registrations', entry.registrationRef), 'utf8')); // NEW
            assert.deepEqual(entry.previousFilenames, record.registration.previousFilenames); // NEW: every intermediate commit must be coherent, not just the final snapshot.
        } // NEW
        return writeAtomic(filename, text); // NEW
    } }), project = canvas(); project.previousFilenames = ['Original.drawio']; // NEW
    const first = f.store.save([project]); project.label = 'Second'; project.members.push({ deviceId: 'second' }); project.previousFilenames.push('Second.drawio'); const second = f.store.save([project]); // NEW
    await Promise.all([first, second]); const index = await f.index(); // NEW
    const cold = createProjectRegistry({ profile: f.profile, writeAtomic }), [saved] = await cold.load(); await cold.hydrate(saved); // NEW
    assert.equal(saved.label, 'Second'); assert.equal(saved.members.length, 2); // NEW
    assert.deepEqual(await fs.readdir(path.join(f.profile, 'project-registrations')), [index.entries[0].registrationRef]); // NEW
}); // NEW

test('unchanged registrations and runtime-policy refreshes perform no persistence writes', async t => { // NEW
    let writes = 0; // NEW
    const f = await fixture(t, { writeAtomic: async (...args) => { writes++; return writeAtomic(...args); } }), project = f.store.runtime(canvas()); // NEW
    await f.store.save([project]); const initial = writes; project.backupConsents = [{ proof: 'runtime-only' }]; // NEW
    await f.store.save([project]); assert.equal(writes, initial); // NEW
}); // NEW

test('pending invitation rows preserve their public ID without reading operational invitation data', async t => { // NEW
    const f = await fixture(t), project = canvas(); project.pending = true; project.joinInvite = { inviteId: 'pending-invite', code: 'private-invitation-code' }; // NEW
    await f.store.save([project]); const index = await f.index(); // NEW
    assert.equal(index.entries[0].joinInviteId, 'pending-invite'); assert.doesNotMatch(JSON.stringify(index), /private-invitation-code/); // NEW
    const cold = createProjectRegistry({ profile: f.profile, writeAtomic }), [loaded] = await cold.load(); // NEW
    assert.equal(loaded.joinInviteId, 'pending-invite'); assert.equal(loaded.joinInvite, undefined); // NEW
    await cold.hydrate(loaded); assert.equal(loaded.joinInvite.inviteId, 'pending-invite'); // NEW
}); // NEW

test('oversized descriptors and excessive counts are rejected before replacing valid storage', async t => { // NEW
    const f = await fixture(t), project = canvas(); await f.store.save([project]); const before = await f.index(); // NEW
    project.label = 'x'.repeat(8 * 1024 * 1024); await assert.rejects(f.store.save([project]), error => error.code === 'INPUT_LIMIT'); // NEW
    await assert.rejects(f.store.save(Array(50001).fill(canvas())), error => error.code === 'REPLAY_LIMIT'); // NEW
    assert.deepEqual(await f.index(), before); assert.equal((await fs.readdir(path.join(f.profile, 'project-registrations'))).length, 1); // NEW
}); // NEW

test('purge retains a compact lifecycle marker while removing bulk operational data', async t => { // NEW
    const f = await fixture(t), project = canvas(); project.backupEntry = { history: 'x'.repeat(100000) }; // NEW
    await f.store.save([project]); const previous = (await f.index()).entries[0].registrationRef; // NEW
    project.projectRetired = 'purged'; project.retirementComplete = 'purged'; project.localRemoved = true; await f.store.save([project]); // NEW
    const index = await f.index(), text = await fs.readFile(f.record(index.entries[0].registrationRef), 'utf8'); // NEW
    assert.doesNotMatch(text, /backupEntry|members/); assert.equal(index.entries[0].projectRetired, 'purged'); // NEW
    await assert.rejects(fs.access(f.record(previous)), error => error.code === 'ENOENT'); // NEW
}); // NEW

test('index references cannot escape owned registration storage and corrupt indexes are preserved', async t => { // NEW
    const f = await fixture(t), filename = path.join(f.profile, 'canvases.json'); // NEW
    for (const bytes of ['{}', '{broken', JSON.stringify({ version: 1, entries: [{ registrationRef: '../outside.json' }] })]) { // NEW
        await fs.writeFile(filename, bytes); await assert.rejects(f.store.load()); assert.equal(await fs.readFile(filename, 'utf8'), bytes); // NEW
    } // NEW
}); // NEW
