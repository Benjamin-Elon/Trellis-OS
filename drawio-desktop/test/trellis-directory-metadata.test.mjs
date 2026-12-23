/** Global queries consume completed metadata roots rather than whichever evidence happened to arrive first. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import { DatabaseSync } from 'node:sqlite'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import { createDirectoryMetadataIndex } from '../src/main/trellis-directory-metadata.js'; // NEW

const city = longitude => ({ cityId: 'city-' + longitude, name: 'City ' + longitude, latitude: 0, longitude }); // NEW
const row = (id, longitude) => ({ diagramId: id, name: id, description: 'Matching seeds', moduleCities: [city(longitude)], members: [{ identityId: 'member', devices: [] }] }); // NEW
function pages(source, rows) { return async cursor => { const offset = cursor?.offset || 0; return { root: source.root, records: rows.slice(offset, offset + 30).map(value => ({ value: { field: 'gardenSummaries', key: value.diagramId, value } })), next: offset + 30 < rows.length ? { offset: offset + 30 } : null }; }; } // NEW

test('global distance and search order wait for complete roots, include local projects and bind cursors to the query', async () => { // NEW
    const index = createDirectoryMetadataIndex({ Database: DatabaseSync, filename: ':memory:' }), source = { id: 'community:c', communityId: 'c', name: 'Community', root: { hash: 'a'.repeat(64) }, count: 65 }, rows = Array.from({ length: 65 }, (_, i) => row('garden-' + String(i).padStart(3, '0'), 80 - i)); // NEW
    try { // NEW
        const local = index.replaceLibrary([{ ...row('private-nearest', 1), classification: 'private' }]); await index.advance(source, pages(source, rows), { maximumPages: 1 }); // NEW
        const pending = index.query([source, local], { search: 'matching', referenceCity: city(0) }); assert.equal(pending.status, 'indexing'); assert.equal(pending.gardens.length, 0); // NEW
        await index.advance(source, pages(source, rows)); const first = index.query([source, local], { search: 'matching', referenceCity: city(0) }); // NEW
        assert.equal(first.status, 'ready'); assert.equal(first.total, 66); assert.equal(first.gardens.length, 30); assert.equal(first.gardens[0].diagramId, 'private-nearest'); assert.equal(first.gardens[1].diagramId, 'garden-064'); // NEW
        const next = index.query([source, local], { search: 'matching', referenceCity: city(0), cursor: first.next }); assert.equal(next.gardens[0].diagramId, 'garden-035'); // NEW
        assert.throws(() => index.query([source, local], { search: 'different', referenceCity: city(0), cursor: first.next }), { code: 'PROOF_ROOT_CHANGED' }); // NEW
        assert.throws(() => index.query([source, local], { search: 'matching', referenceCity: city(0), cursor: { ...first.next, offset: 60 } }), { code: 'PROOF_ROOT_CHANGED' }); // NEW
        assert.equal(index.query([source, local], { view: 'private' }).total, 1); // NEW
    } finally { index.close(); } // NEW
}); // NEW

test('metadata indexing resumes after restart and a changed root invalidates partial pages', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-directory-index-')); t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-directory-index-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const filename = path.join(root, 'index.sqlite'), source = { id: 'community:c', communityId: 'c', name: 'Community', root: { hash: 'a'.repeat(64) }, count: 61 }, rows = Array.from({ length: 61 }, (_, i) => row('row-' + i, i)), first = createDirectoryMetadataIndex({ Database: DatabaseSync, filename }); // NEW
    await first.advance(source, pages(source, rows), { maximumPages: 1 }); first.close(); const restarted = createDirectoryMetadataIndex({ Database: DatabaseSync, filename }); // NEW
    try { let initialCursor; await restarted.advance(source, async cursor => { initialCursor ??= cursor; return pages(source, rows)(cursor); }); assert.equal(initialCursor.offset, 30); assert.equal(restarted.query([source]).total, 61); // NEW
        const changed = { ...source, root: { hash: 'b'.repeat(64) } }; await assert.rejects(restarted.advance(changed, pages(source, rows)), { code: 'PROOF_ROOT_CHANGED' }); assert.equal(restarted.query([changed]).status, 'indexing'); // NEW
        await restarted.advance(changed, pages(changed, rows), { maximumPages: 3 }); assert.equal(restarted.query([changed], { search: 'missing' }).total, 0); // NEW
    } finally { restarted.close(); } // NEW
}); // NEW

test('role, global sort and additional matches use the complete distinct directory before pagination', () => {
    const index = createDirectoryMetadataIndex({ Database: DatabaseSync, filename: ':memory:' });
    try {
        const saved = ['owner','coordinator','gardener','visitor'].map((accessRole,i) => ({
            ...row(['Zucchini','Mission','Delta','Coastside'][i], 75-i),
            projectOwnership: 1, accessRole, shareId: 's'+i, joined: true
        }));
        const pending = { ...row('Pending', 4), projectOwnership: 1, shareId: 'waiting', joined: true };
        const library = index.replaceLibrary([...saved,pending]);
        const publicRows = Array.from({length:34}, (_,i) => ({ ...row('Redbud '+i,i+1),
            projectOwnership: 1, members: [], shareId: 'other'+i, communityId: 'c' }));
        const source = index.replaceLibrary([...publicRows, { ...row('Mission',74), projectOwnership: 1,
            shareId: 's1', communityId: 'c' }], {id:'c',name:'Market Garden'});
        const search = input => index.query([library, source], {viewerIdentityId:'member', referenceCity:city(0), ...input});
        const first = search({});
        assert.equal(first.total, 39);
        assert.deepEqual(first.gardens.slice(0,4).map(g=>g.accessRole), ['owner','coordinator','gardener','visitor']);
        const second = search({cursor:first.next});
        assert.equal(new Set([...first.gardens,...second.gardens].map(g=>g.diagramId)).size,39);
        assert.equal(search({accessFilter:'none'}).total,34);
        const revoked = search({ removedIds:['Mission'], accessFilter:'none', search:'mission' });
        assert.equal(revoked.total,1);
        assert.equal(revoked.gardens[0].joined,false);
        assert.equal(revoked.gardens[0].accessRole,'none');
        assert.equal(search({accessFilter:'accessible'}).total,4);
        assert.equal(search({accessibleOnly:true}).total,5);
        assert.equal(search({sort:'nearest'}).gardens[0].diagramId,'Redbud 0');
        assert.equal(search({sort:'name'}).gardens[0].diagramId,'Coastside');
        const filtered = {search:'MARKET',accessFilter:'coordinator'};
        assert.equal(search(filtered).total,1);
        assert.equal(search(filtered).otherMatches,34);
        assert.equal(search({...filtered,reveal:true}).total,35);
        assert.equal(search({...filtered,search:'redbud'}).total,0);
        assert.equal(search({...filtered,search:'redbud'}).otherMatches,34);
        assert.equal(search({...filtered,search:'redbud',reveal:true}).gardens[0].accessRole,'none');
        assert.equal(search({accessFilter:'owner',search:'city 75'}).total,1);
        for(const change of [{sort:'name'}, {accessFilter:'none'}, {search:'redbud'}])
            assert.throws(()=>search({...change,cursor:first.next}),{code:'PROOF_ROOT_CHANGED'});
        index.replaceLibrary(saved.map(g=>({...g,accessRole:'visitor'})));
        assert.equal(search({cursor:first.next}).status,'indexing');
    } finally { index.close(); }
});
