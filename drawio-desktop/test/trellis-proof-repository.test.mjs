/** Origin replication is owner-authorized, exact, and independent of sibling caches. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import crypto from 'node:crypto'; // NEW
import { createProofVerificationCache } from '../src/main/trellis-proof-verification-cache.js'; // NEW
import { createProofRepository, currentProofRepository } from '../src/main/trellis-proof-repository.js'; // NEW
import { createProofDirectory } from '../src/main/trellis-proof-directory.js'; // NEW
import { writeAtomic, writeImmutable } from '../src/main/trellis-file-persistence.js'; // CHANGE
import { createProjectPublication } from '../src/main/trellis-project-publication.js'; // NEW

async function fixture(t) { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-proof-origins-')); // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-proof-origins-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const source = createProofRepository({ directory: path.join(root, 'source'), scope: { kind: 'community', id: 'community' }, writeImmutable }); // NEW
    return { root, source }; // NEW
} // NEW

test('authorized origin closure preserves scopes, bytes and dependencies without copying unrelated records', async t => { // NEW
    const { root, source } = await fixture(t), leaf = await source.putRecord({ permitted: true }), selected = await source.putRecord({ leaf }, [leaf]), unrelated = await source.putRecord({ unrelated: true }); // NEW
    const allowed = new Set([selected.hash, leaf.hash]), replica = createProofRepository({ directory: path.join(root, 'replica'), scope: { kind: 'project', id: 'garden' }, writeImmutable, authorizeOrigin: async ({ ref }) => allowed.has(ref.hash) }); // NEW
    assert.equal((await replica.retain(selected, source)).length, 2); // NEW
    assert.deepEqual(await replica.readBytes(selected), await source.readBytes(selected)); // NEW
    assert.deepEqual((await replica.readRecord(leaf)).value, { permitted: true }); // NEW
    await assert.rejects(replica.readRecord(unrelated), { code: 'PROOF_SCOPE' }); // NEW
    await assert.rejects(fs.stat(path.join(root, 'replica', 'community', 'community', 'record', unrelated.hash + '.json')), { code: 'ENOENT' }); // NEW
    const sourceDirectory = path.join(root, 'source'); assert.equal(path.dirname(sourceDirectory), root); await fs.rm(sourceDirectory, { recursive: true }); // NEW
    assert.deepEqual((await replica.readRecord(leaf)).value, { permitted: true }); // NEW
}); // NEW

test('a matching hash in a sibling store cannot satisfy a missing or unauthorized replica', async t => { // NEW
    const { root, source } = await fixture(t), ref = await source.putRecord({ value: 1 }); // NEW
    const denied = createProofRepository({ directory: path.join(root, 'denied'), scope: { kind: 'project', id: 'denied' }, writeImmutable }); // NEW
    await assert.rejects(denied.readRecord(ref), { code: 'PROOF_SCOPE' }); // NEW
    const pending = createProofRepository({ directory: path.join(root, 'pending'), scope: { kind: 'project', id: 'pending' }, writeImmutable, authorizeOrigin: async () => true }); // NEW
    await assert.rejects(pending.readRecord(ref), { code: 'PROOF_PENDING' }); // NEW
    await assert.rejects(pending.readRecord({ ...ref, hash: '../escape' }), { code: 'INVALID_PROOF' }); // NEW
    await Promise.all([source.run(async () => { await Promise.resolve(); assert.equal(currentProofRepository(), source); }), pending.run(async () => { await Promise.resolve(); assert.equal(currentProofRepository(), pending); })]); // NEW
    assert.throws(currentProofRepository, { code: 'PROOF_PENDING' }); // NEW
}); // NEW

test('index dependencies retain their original addresses and raw images retry immutably', async t => { // NEW
    const { root, source } = await fixture(t), leaf = await source.putRecord({ garden: true }), directory = createProofDirectory(source.own), selected = (await directory.prepare(null, 'garden', leaf)).root; // NEW
    const replica = createProofRepository({ directory: path.join(root, 'replica'), scope: { kind: 'project', id: 'garden' }, writeImmutable, authorizeOrigin: async () => true }); // NEW
    await replica.retain(selected, source); // NEW
    assert.deepEqual(await replica.readBytes(selected), await source.readBytes(selected)); // NEW
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aO9sAAAAASUVORK5CYII=', 'base64'), filename = path.join(root, 'image.bin'); // NEW
    await Promise.all([writeImmutable(filename, png, { canonicalText: true }), writeImmutable(filename, png, { canonicalText: true })]); // NEW
    await assert.rejects(writeImmutable(filename, Buffer.from('different'), { canonicalText: true }), { code: 'EEXIST' }); // NEW
}); // NEW

test('proof JSON and media enter the existing accepted-head publication batch', async t => { // NEW
    const { root } = await fixture(t), canvas = { folderPath: root, shareId: 'garden', protocolVersion: 6 }, scans = []; // NEW
    const publication = createProjectPublication({ canvases: () => [canvas], available: () => true, hasRemoteReplica: () => true, writeImmutable, scan: async (_, relative) => scans.push(relative) }); // NEW
    const repository = createProofRepository({ directory: path.join(root, '.trellis', 'proofs'), scope: { kind: 'project', id: 'garden' }, writeImmutable: publication.write }); // NEW
    const ref = await repository.putRecord({ value: 1 }); assert.equal(scans.length, 0); // NEW
    await publication.announce(canvas, [path.join(root, '.trellis', 'collaboration-v6', 'heads', 'head.json')]); // NEW
    assert.ok(scans.some(relative => relative.endsWith(ref.hash + '.json'))); assert.equal(scans.length, 2); // NEW
}); // NEW

test('retaining a selected index path does not retain sibling records referenced by its hashes', async t => { // NEW
    const { root, source } = await fixture(t), selected = await source.putRecord({ selected: true }), unrelated = await source.putRecord({ privateToOtherProject: true }), index = createProofDirectory(source.own); // NEW
    let head = (await index.prepare(null, 'selected', selected)).root; head = (await index.prepare(head, 'unrelated', unrelated)).root; // NEW
    const pathRefs = (await index.lookup(head, 'selected')).nodes.map(node => node); // NEW
    const nodes = []; for (const node of pathRefs) nodes.push(await source.put('index', node)); // NEW
    const manifest = await source.putRecord({ kind: 'community-evidence-selection' }, [selected, ...nodes]); // NEW
    const allowed = new Set([manifest.hash, selected.hash, ...nodes.map(ref => ref.hash)]), receiver = createProofRepository({ directory: path.join(root, 'receiver'), scope: { kind: 'project', id: 'garden' }, writeImmutable, authorizeOrigin: async ({ ref }) => allowed.has(ref.hash) }); // NEW
    await receiver.retain(manifest, source); assert.deepEqual((await receiver.readRecord(selected)).value, { selected: true }); // NEW
    await assert.rejects(fs.stat(path.join(root, 'receiver', 'community', 'community', 'record', unrelated.hash + '.json')), { code: 'ENOENT' }); // NEW
}); // NEW

test('a witness path cannot suppress a later full closure of the same authenticated index', async t => { // NEW
    const { root, source } = await fixture(t), one = await source.putRecord({ one: true }), two = await source.putRecord({ two: true }), directory = createProofDirectory(source.own); // NEW
    let index = (await directory.prepare(null, 'one', one)).root; index = (await directory.prepare(index, 'two', two)).root; // NEW
    const selection = await source.putRecord({ kind: 'community-evidence-selection' }, [index, one]), complete = await source.putRecord({ complete: true }, [selection, index]); // NEW
    const receiver = createProofRepository({ directory: path.join(root, 'mixed'), scope: { kind: 'project', id: 'garden' }, writeImmutable, authorizeOrigin: async () => true }); // NEW
    await receiver.retain(complete, source); assert.deepEqual((await receiver.readRecord(two)).value, { two: true }); // NEW
}); // NEW

test('dependency retention resumes after repository restart and authenticates its private continuation', async t => { // NEW
    const { root, source } = await fixture(t), pair = crypto.generateKeyPairSync('ed25519'), keys = { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }; // NEW
    const options = { directory: path.join(root, 'resumable'), scope: { kind: 'project', id: 'garden' }, writeImmutable, authorizeOrigin: async () => true, verification: createProofVerificationCache({ directory: path.join(root, 'private'), keys, writeAtomic }) }; // NEW
    let ref = await source.putRecord({ leaf: true }); const leaf = ref; // NEW
    for (let index = 0; index < 6; index++) ref = await source.putRecord({ index }, [ref]); // NEW
    await assert.rejects(createProofRepository(options).retain(ref, source, { maximumObjects: 4 }), { code: 'PROOF_PENDING' }); // NEW
    let complete = false; // NEW
    for (let step = 0; step < 6 && !complete; step++) { try { await createProofRepository(options).retain(ref, source, { maximumObjects: 4 }); complete = true; } catch (error) { assert.equal(error.code, 'PROOF_PENDING'); } } // NEW
    assert.equal(complete, true); assert.equal((await createProofRepository(options).readRecord(leaf)).value.leaf, true); // NEW
    let sourceReads = 0; await createProofRepository(options).retain(ref, { readBytes: () => { sourceReads++; throw new Error('Unexpected repeated history read.'); } }); assert.equal(sourceReads, 0); // NEW
    const files = await fs.readdir(path.join(root, 'private')), filename = path.join(root, 'private', files[0]), saved = JSON.parse(await fs.readFile(filename, 'utf8')); // NEW
    saved.payload.value = { forged: true }; await fs.writeFile(filename, JSON.stringify(saved)); // NEW
    await assert.rejects(options.verification.load(saved.payload.key), { code: 'INVALID_PROOF' }); // NEW
}); // NEW

test('an ancestry navigation index cannot import unrelated bucket records into a project replica', async t => { // NEW
    const { root, source } = await fixture(t), frame = await source.putRecord({ requiredSuccession: true }), unrelated = await source.putRecord({ unrelatedCommunityEvidence: true }), directory = createProofDirectory(source.own); // NEW
    let index = (await directory.prepare(null, '0', frame)).root; index = (await directory.prepare(index, 'unrelated', unrelated)).root; // NEW
    const ancestry = await source.putRecord({ kind: 'community-authority-index', root: index, tipRef: frame }, [index, frame]); // NEW
    const receiver = createProofRepository({ directory: path.join(root, 'ancestry'), scope: { kind: 'project', id: 'garden' }, writeImmutable, authorizeOrigin: async () => true }); // NEW
    await receiver.retain(ancestry, source); assert.equal((await receiver.readRecord(frame)).value.requiredSuccession, true); // NEW
    await assert.rejects(receiver.readRecord(unrelated), { code: 'PROOF_PENDING' }); // NEW
}); // NEW

test('background publication batches exact dependencies before the head and retries failed hints', async t => { // NEW
    const { root } = await fixture(t), canvas = { folderPath: root, shareId: 'garden', protocolVersion: 6 }, calls = []; let release, fail = true; // NEW
    const publication = createProjectPublication({ canvases: () => [canvas], available: () => true, hasRemoteReplica: () => true, writeImmutable: async () => {}, scanBatch: async (_canvas, paths) => { calls.push(paths); if (paths.some(path => path.includes('/record/'))) { await new Promise(resolve => { release = resolve; }); if (fail) { fail = false; throw new Error('Transient scan failure'); } } } }); // NEW
    const dependency = path.join(root, '.trellis/proofs/project/garden/record', 'a'.repeat(64) + '.json'), head = path.join(root, '.trellis/collaboration-v6/heads/device.json'); // NEW
    await publication.write(dependency, '{}'); await publication.announce(canvas, [head], { wait: false }); assert.equal(calls.length, 1); assert.ok(calls[0].every(path => !path.includes('/heads/'))); // NEW
    release(); await publication.announce(canvas, [], { wait: true }); assert.equal(calls.length, 1); // NEW
    const retry = publication.announce(canvas, [], { wait: true }); release(); await retry; assert.equal(calls.length, 3); assert.deepEqual(calls[1], calls[0]); assert.ok(calls[2][0].includes('/heads/')); // NEW
}); // NEW

test('completion markers cannot skip a second destination replica sharing one project verification cache', async t => { // NEW
    const f = await fixture(t), leaf = await f.source.putRecord({ original: true }), ref = await f.source.putRecord({ selected: true }, [leaf]), memory = new Map(), verification = { load: async key => structuredClone(memory.get(JSON.stringify(key)) || null), save: async (key, value) => { memory.set(JSON.stringify(key), structuredClone(value)); } }; // NEW
    const create = name => createProofRepository({ directory: path.join(f.root, name), scope: { kind: 'project', id: 'receiving' }, writeImmutable, verification, authorizeOrigin: async () => true }); // NEW
    const first = create('first'), second = create('second'); await first.retain(ref, f.source); await second.retain(ref, f.source); assert.deepEqual((await second.readRecord(leaf)).value, { original: true }); assert.deepEqual((await second.readRecord(ref)).dependencies, [leaf]); // NEW
}); // NEW

/** Mutable head paths may be announced again while a scan is reading their previous bytes. */ // NEW
test('a newer announcement for the same head survives its in-flight scan', async t => { // NEW
    const { root } = await fixture(t), canvas = { folderPath: root, shareId: 'garden', protocolVersion: 6 }, calls = []; let release; // NEW
    const gate = new Promise(resolve => { release = resolve; }), publication = createProjectPublication({ canvases: () => [canvas], available: () => true, hasRemoteReplica: () => true, writeImmutable: async () => {}, scanBatch: async (_canvas, paths) => { calls.push(paths); if (calls.length === 1) await gate; } }); // NEW
    const head = path.join(root, '.trellis/collaboration-v6/heads/device.json'); // NEW
    await publication.announce(canvas, [head], { wait: false }); await publication.announce(canvas, [head], { wait: false }); release(); await publication.announce(canvas, [], { wait: true }); // NEW
    assert.equal(calls.length, 2); assert.deepEqual(calls[0], calls[1]); // NEW
}); // NEW

/** Large disconnected transfers retain bounded hints and resume without losing the post-drain write. */ // NEW
test('publication backpressure bounds both dependency writes and explicit announcements', async t => { // NEW
    const { root } = await fixture(t), canvas = { folderPath: root, shareId: 'garden', protocolVersion: 6 }, scanned = []; let offline = true; // NEW
    const publication = createProjectPublication({ canvases: () => [canvas], available: () => true, hasRemoteReplica: () => true, writeImmutable: async () => {}, scanBatch: async (_, paths) => { if (offline) throw new Error('Transport unavailable'); scanned.push(...paths); } }); // NEW
    const files = Array.from({ length: 4097 }, (_, index) => path.join(root, '.trellis/proofs/project/garden/record', index.toString(16).padStart(64, '0') + '.json')); // NEW
    for (const filename of files.slice(0, 4096)) await publication.write(filename, '{}'); // NEW
    await assert.rejects(publication.write(files[4096], '{}'), { code: 'PEER_DEPENDENCY_PENDING' }); // NEW
    await assert.rejects(publication.announce(canvas, [files[4096]]), { code: 'PEER_DEPENDENCY_PENDING' }); // NEW
    offline = false; await publication.write(files[4096], '{}'); await publication.announce(canvas, []); // NEW
    assert.equal(new Set(scanned).size, 4097); assert.ok(scanned.some(relative => relative.endsWith('/' + (4096).toString(16).padStart(64, '0') + '.json'))); // NEW
}); // NEW
