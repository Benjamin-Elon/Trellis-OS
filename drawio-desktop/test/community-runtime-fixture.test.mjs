/** Retrying a known stale directory proposal must never turn uncertain delivery into another command. */ // CHANGE
import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import vm from 'node:vm'; // CHANGE

const source = await fs.readFile(new URL('./trellis-garden-communities-runtime.test.mjs', import.meta.url), 'utf8'); // CHANGE
const marker = source.indexOf("await eventually('detach the verified native backup garden'"); // CHANGE
const begin = source.indexOf('async () => {', marker), end = source.indexOf('\n    }, 90000, 40000);', begin); // CHANGE
assert.ok(marker >= 0 && begin > marker && end > begin, 'Exercise the actual native detachment observation.'); // CHANGE
const observation = '(() => { let detachFailure; return ' + source.slice(begin, end + 6) + '; })()'; // CHANGE
const community = { communityId: 'community' }, backupTarget = { entry: { diagramId: 'backup' } }; // CHANGE

test('native backup detachment retries only its known precommit revision rejection', async () => { // CHANGE
    const calls = []; // CHANGE
    const bob = { communities: { list: async () => ({ communities: [{ id: community.communityId, gardens: [{ diagramId: backupTarget.entry.diagramId }] }] }), detachGarden: async input => { calls.push({ ...input }); if (calls.length === 1) throw new Error('The community changed while this proposal was pending.'); } } }; // CHANGE
    const check = vm.runInNewContext(observation, { bob, community, backupTarget }); // CHANGE
    await assert.rejects(check(), /community changed/); assert.equal(await check(), true); // CHANGE
    assert.deepEqual(calls, [{ communityId: 'community', diagramId: 'backup' }, { communityId: 'community', diagramId: 'backup' }]); // CHANGE
}); // CHANGE

test('native backup detachment observes an accepted mutation before resubmitting after refresh fails', async () => { // CHANGE
    let calls = 0; // CHANGE
    const bob = { communities: { list: async () => ({ communities: [{ id: community.communityId, gardens: [] }] }), detachGarden: async () => { calls++; throw new Error('The community changed while this proposal was pending.'); } } }; // CHANGE
    const check = vm.runInNewContext(observation, { bob, community, backupTarget }); // CHANGE
    await assert.rejects(check(), /community changed/); assert.equal(await check(), true); assert.equal(calls, 1); // CHANGE
}); // CHANGE

test('native backup detachment never resubmits after uncertain or unrelated failures', async () => { // CHANGE
    for (const code of ['COMMUNITY_PENDING', 'ABORT_ERR', 'ENOENT', 'EACCES']) { // CHANGE
        let calls = 0; const failure = Object.assign(new Error('Delivery is not established.'), { code }); // CHANGE
        const bob = { communities: { detachGarden: async () => { calls++; throw failure; } } }; // CHANGE
        const check = vm.runInNewContext(observation, { bob, community, backupTarget }); // CHANGE
        await assert.rejects(check(), error => error === failure); await assert.rejects(check(), error => error === failure); // CHANGE
        assert.equal(calls, 1, code + ' cannot authorize a second submission.'); // CHANGE
    } // CHANGE
}); // CHANGE
