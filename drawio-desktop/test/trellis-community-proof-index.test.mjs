/** Signed checkpoint roots permit bounded facts and preserve collection semantics after restart. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import { createProofRepository } from '../src/main/trellis-proof-repository.js'; // NEW
import { createCommunityProofIndex, verifyCommunityFact, verifyCommunitySelection } from '../src/main/trellis-community-proof-index.js'; // NEW
import { writeImmutable } from '../src/main/trellis-file-persistence.js'; // NEW
import { createProofDirectory } from '../src/main/trellis-proof-directory.js'; // NEW

test('batched directory inserts produce identical authenticated roots across bucket splits and replacements', async t => { // NEW
    const { repository } = await fixture(t), store = repository.own, directory = createProofDirectory(store);
    const edits = [];
    for (let n = 0; n < 40; n++) edits.push(['key-' + (n % 34), await store.putRecord({ n }, [])]);
    const start = await directory.prepareBatch(null, edits.slice(0, 7));
    const result = await directory.prepareBatch(start, edits.slice(7));
    assert.equal((await directory.lookup(result, 'key-2')).ref.hash, edits[36][1].hash);
    let root = null;
    for (const [key, ref] of edits) root = (await directory.prepare(root, key, ref)).root;
    assert.deepEqual(result, root);
    await assert.rejects(directory.prepareBatch(null, Array(129).fill(edits[0])), { code: 'INPUT_LIMIT' });
});

async function fixture(t) { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-community-proof-index-')); // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-community-proof-index-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const publications = [], repository = createProofRepository({ directory: root, scope: { kind: 'community', id: 'community' }, writeImmutable, onPublish: async files => publications.push(...files) }); // NEW
    const evidence = (id, signed) => ({ signed, payload: { descriptor: { shareId: id }, members: [] } }); // NEW
    const state = { community: { id: 'community', name: 'Community' }, clock: 1, heads: ['head'], evidence: new Map([['garden-b', evidence('garden-b', 'b')], ['garden-a', evidence('garden-a', 'a')]]), gardens: [{ anchor: { diagramId: 'diagram-b', shareId: 'garden-b' } }, { anchor: { diagramId: 'diagram-a', shareId: 'garden-a' } }], members: new Set(['bob', 'alice']), administrators: ['bob', 'alice'], admissions: [], detachments: [], accepted: [], rejected: [], pending: [], exchangeReferences: { reference: { origin: 'garden-a' } } }; // CHANGE
    return { root, repository, index: createCommunityProofIndex(repository), state, publications }; // NEW
} // NEW

test('community roots restore maps, sets, array order and bound facts to the signed snapshot', async t => { // NEW
    const f = await fixture(t), snapshot = await f.index.capture(f.state), restored = await createCommunityProofIndex(f.repository).restore(snapshot); // NEW
    assert.deepEqual([...restored.evidence].sort(), [...f.state.evidence].sort()); assert.deepEqual(new Set(restored.members), f.state.members); // NEW
    assert.deepEqual(restored.gardens, f.state.gardens); assert.deepEqual(restored.administrators, f.state.administrators); // NEW
    assert.equal(snapshot.metadata.evidence, undefined); assert.equal(snapshot.collections.evidence.count, 2); // NEW
    const selected = await f.index.select(snapshot, { members: ['alice', 'absent'], gardens: ['diagram-a'] }), view = verifyCommunitySelection(snapshot, selected); // NEW
    assert.equal(view.get('members', 'alice').status, 'present'); assert.equal(view.get('members', 'absent').status, 'absent'); // NEW
    assert.throws(() => view.get('members', 'bob'), { code: 'PROOF_PENDING' }); // NEW
    const changed = structuredClone(selected); changed.facts[0].record.value.value = 'mallory'; assert.throws(() => verifyCommunitySelection(snapshot, changed), { code: 'INVALID_PROOF' }); // NEW
}); // NEW

test('one changed fact preserves unrelated roots and no-op capture publishes nothing', async t => { // NEW
    const f = await fixture(t), snapshot = await f.index.capture(f.state); f.publications.length = 0; // NEW
    assert.deepEqual(await f.index.capture(f.state), snapshot); assert.equal(f.publications.length, 0); // NEW
    const changed = structuredClone(f.state); changed.evidence.set('garden-a', { ...changed.evidence.get('garden-a'), signed: 'new' }); // CHANGE
    const next = await f.index.capture(changed); assert.notDeepEqual(next.collections.evidence.root, snapshot.collections.evidence.root); // NEW
    assert.deepEqual(next.collections.gardens.root, snapshot.collections.gardens.root); // NEW
    assert.equal(verifyCommunityFact(next, await f.index.fact(next, 'evidence', 'garden-a')).value.signed, 'new'); // CHANGE
    assert.equal(verifyCommunityFact(snapshot, await f.index.fact(snapshot, 'evidence', 'garden-a')).value.signed, 'a'); // CHANGE
}); // NEW

test('missing retained leaves are pending and authenticated absence cannot hide a present member', async t => { // NEW
    const f = await fixture(t), snapshot = await f.index.capture(f.state), selected = await f.index.fact(snapshot, 'members', 'alice'); // NEW
    const forged = { ...selected, ref: null, record: null }; assert.throws(() => verifyCommunityFact(snapshot, forged)); // NEW
    await fs.unlink(f.repository.own.location(selected.ref)); // NEW
    await assert.rejects(f.index.fact(snapshot, 'members', 'alice'), { code: 'PROOF_PENDING' }); // NEW
    assert.equal(verifyCommunityFact(snapshot, await f.index.fact(snapshot, 'members', 'absent')).status, 'absent'); // NEW
}); // NEW

test('owner restoration leaves retained references and detached source records indexed across tentative writes', async t => { // NEW
    const f = await fixture(t), index = createCommunityProofIndex(f.repository, { owner: true }), state = { ...f.state, gardens: [], evidence: new Map(), exchangeReferences: {} }; // NEW
    for (let i = 0; i < 12; i++) { state.exchangeReferences['reference-' + i] = { id: 'reference-' + i, value: 'retained-' + i }; state.evidence.set('old-' + i, { original: i }); } // NEW
    const snapshot = await index.capture(state); // NEW
    const restored = await createCommunityProofIndex(f.repository, { owner: true }).restore(snapshot); assert.equal(Object.keys(restored.exchangeReferences).length, 0); assert.equal(restored.evidence.size, 0); // NEW
    const owner = createCommunityProofIndex(f.repository, { owner: true }); await owner.restore(snapshot); const next = await owner.capture({ ...restored, clock: 2 }, { commit: false }); assert.deepEqual(next.collections.exchangeReferences, snapshot.collections.exchangeReferences); assert.deepEqual(next.collections.evidence, snapshot.collections.evidence); // NEW
    const pending = await owner.capture({ ...restored, exchangeReferences: { later: { id: 'later' } } }, { commit: false }); assert.equal(pending.collections.exchangeReferences.count, 13); owner.adopt(snapshot); // NEW
    const retried = await owner.capture({ ...restored, clock: 3 }); assert.deepEqual(retried.collections.exchangeReferences, snapshot.collections.exchangeReferences); assert.equal((await owner.fact(retried, 'exchangeReferences', 'reference-11')).record.value.value.id, 'reference-11'); // NEW
}); // NEW
