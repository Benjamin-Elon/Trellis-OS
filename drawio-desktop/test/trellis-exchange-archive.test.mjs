import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import { canonical, digest } from '../src/main/trellis-share-protocol.js'; // NEW
import { writeImmutable } from '../src/main/trellis-syncthing-service.js'; // NEW
import { createExchangeArchive, readExchangeArchiveIndex, changeExchangeArchiveProof, verifyExchangeArchiveProof } from '../src/main/trellis-exchange-archive.js'; // NEW

test('ten thousand historical identities keep point lookup bounded and preserve old accepted roots', async () => { // NEW
    const nodes = new Map(), load = async address => { assert.ok(nodes.has(address)); return nodes.get(address); }; let root = null, firstRoot; // NEW
    for (let index = 0; index < 10000; index++) { // NEW
        const key = 'agreement-' + index, { proof } = await readExchangeArchiveIndex(root, key, load), change = changeExchangeArchiveProof(root, key, digest('head-' + index), proof); // NEW
        for (const { address, node } of change.nodes) nodes.set(address, node); root = change.root; if (index === 0) firstRoot = root; // NEW
    } // NEW
    for (const index of [0, 32, 600, 9999]) { const result = await readExchangeArchiveIndex(root, 'agreement-' + index, load); assert.equal(result.value, digest('head-' + index)); assert.ok(result.proof.length <= 65); assert.ok(result.proof.length < 8, 'this workload uses a short hash path, not lifetime enumeration'); } // NEW
    assert.equal((await readExchangeArchiveIndex(firstRoot, 'agreement-0', load)).value, digest('head-0')); assert.equal((await readExchangeArchiveIndex(firstRoot, 'agreement-9999', load)).value, null); // NEW
    const before = await readExchangeArchiveIndex(root, 'agreement-0', load), revised = changeExchangeArchiveProof(root, 'agreement-0', digest('amended-head'), before.proof); // NEW
    for (const { address, node } of revised.nodes) nodes.set(address, node); // NEW
    assert.equal((await readExchangeArchiveIndex(revised.root, 'agreement-0', load)).value, digest('amended-head')); assert.equal((await readExchangeArchiveIndex(root, 'agreement-0', load)).value, digest('head-0')); // NEW
    assert.deepEqual(changeExchangeArchiveProof(root, 'agreement-0', before.value, before.proof).nodes, []); // NEW
}); // NEW

test('archive proofs reject missing, extra, reordered, substituted and forged nodes, including false absence', async () => { // NEW
    const nodes = new Map(), load = async address => nodes.get(address); let root = null; // NEW
    for (let index = 0; index < 100; index++) { const key = 'id-' + index, result = await readExchangeArchiveIndex(root, key, load), change = changeExchangeArchiveProof(root, key, digest(key), result.proof); change.nodes.forEach(({ address, node }) => nodes.set(address, node)); root = change.root; } // NEW
    const { proof } = await readExchangeArchiveIndex(root, 'id-0', load); assert.ok(proof.length > 1); // NEW
    for (const invalid of [[], proof.slice(1), proof.slice(0, -1), [...proof, proof[0]], [...proof].reverse()]) assert.throws(() => verifyExchangeArchiveProof(root, 'id-0', invalid), /archive/); // NEW
    const forged = structuredClone(proof); forged.at(-1).entries = forged.at(-1).entries.filter(([key]) => key !== 'id-0'); assert.throws(() => verifyExchangeArchiveProof(root, 'id-0', forged), /archive/); // NEW
    const absent = await readExchangeArchiveIndex(root, 'absent', load); assert.equal(absent.value, null); // NEW
    assert.throws(() => verifyExchangeArchiveProof(root, '__proto__', absent.proof), /archive/); assert.throws(() => verifyExchangeArchiveProof('not-a-root', 'id-0', proof), /archive/); // NEW
    const changed = changeExchangeArchiveProof(root, 'id-0', null, proof); changed.nodes.forEach(({ address, node }) => nodes.set(address, node)); assert.equal((await readExchangeArchiveIndex(changed.root, 'id-0', load)).value, null); assert.equal((await readExchangeArchiveIndex(changed.root, 'id-99', load)).value, digest('id-99')); // NEW
}); // NEW

test('archive publication survives restart, requires exact bytes, and reports missing dependencies without fabricating an empty history', async t => { // NEW
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-exchange-archive-')); // NEW
    t.after(async () => { assert.equal(path.dirname(directory), path.resolve(os.tmpdir())); assert.ok(path.basename(directory).startsWith('trellis-exchange-archive-')); await fs.rm(directory, { recursive: true, force: true }); }); // NEW
    const head = { id: 'agreement', envelope: { payload: { kind: 'private-community-message', body: { data: 'encrypted' } } } }, archive = createExchangeArchive({ directory, writeImmutable }), address = await archive.storeHead(head); // NEW
    const prepared = await archive.prepare(null, head.id, address), reopened = createExchangeArchive({ directory, writeImmutable }); // NEW
    assert.equal((await reopened.lookup(prepared.afterRoot, head.id)).value, address); assert.deepEqual(await reopened.readHead(address), head); // NEW
    await assert.rejects(reopened.storeHead({ id: 'agreement', plaintext: 'private terms' }), /encrypted accepted head/); // NEW
    const filename = path.join(directory, 'heads', address + '.json'); await fs.writeFile(filename, canonical({ ...head, id: 'forged' })); await assert.rejects(reopened.readHead(address), /failed verification/); // NEW
    await fs.unlink(filename); await assert.rejects(reopened.readHead(address), { code: 'EXCHANGE_ARCHIVE_PENDING' }); // NEW
    const failing = createExchangeArchive({ directory, writeImmutable: async () => { throw Object.assign(new Error('Interrupted storage'), { code: 'ENOSPC' }); } }); // NEW
    await assert.rejects(failing.prepare(prepared.afterRoot, 'next', digest('next-head')), { code: 'ENOSPC' }); assert.equal((await reopened.lookup(prepared.afterRoot, head.id)).value, address); // NEW
}); // NEW
