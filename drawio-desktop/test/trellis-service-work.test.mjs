/** A timeout is not successful retirement; resumed work must still fail its publication fence. */ // CHANGE
import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import os from 'node:os'; // CHANGE
import path from 'node:path'; // CHANGE
import { createServiceWork } from '../src/main/trellis-service-work.js'; // CHANGE
import { writeAtomic } from '../src/main/trellis-file-persistence.js'; // CHANGE
import { createJournalService } from '../src/main/trellis-journal-service.js'; // CHANGE

test('shutdown has a finite deadline, shares its result, and fences late staged publication', { timeout: 5000 }, async t => { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-service-fence-')); // CHANGE
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-service-fence-')); await fs.rm(root, { recursive: true, force: true }); }); // CHANGE
    const filename = path.join(root, 'state.json'), owner = createServiceWork('Fixture'); let entered, release; // CHANGE
    const ready = new Promise(resolve => { entered = resolve; }), paused = new Promise(resolve => { release = resolve; }); // CHANGE
    const task = owner.track(() => writeAtomic(filename, 'new state', { beforeCommit: async () => { entered(); await paused; owner.assertActive(); } })); // CHANGE
    const rejected = assert.rejects(task, { code: 'ABORT_ERR' }); await ready; // CHANGE
    const stopped = owner.stop({ deadline: Date.now() + 30 }); assert.equal(owner.stop(), stopped); // CHANGE
    await assert.rejects(stopped, { code: 'SERVICE_STOP_TIMEOUT' }); await assert.rejects(owner.track(() => {}), { code: 'ABORT_ERR' }); // CHANGE
    release(); await rejected; await assert.rejects(fs.stat(filename), { code: 'ENOENT' }); assert.deepEqual(await fs.readdir(root), []); // CHANGE
}); // CHANGE

test('journal shutdown tracks uploads outside its serialization queue and prevents their late write', { timeout: 5000 }, async () => { // CHANGE
    let entered, release, writes = 0; const ready = new Promise(resolve => { entered = resolve; }), paused = new Promise(resolve => { release = resolve; }); // CHANGE
    const service = createJournalService({ identities: { requireSession: async () => {}, session: () => ({ identityId: 'owner', generation: 1 }) }, sources: { resolve: async () => { entered(); await paused; return { members: [{ id: 'owner' }], managers: [], daemon: { communities: { endpoint: async () => { writes++; throw Error('Late endpoint'); } } } }; } }, directory: 'unused', protect: value => value, unprotect: value => value }); // CHANGE
    const upload = service.upload({ owner: { kind: 'project', id: 'project' } }), rejected = assert.rejects(upload, { code: 'ABORT_ERR' }); await ready; // CHANGE
    await assert.rejects(service.stop({ deadline: Date.now() + 30 }), { code: 'SERVICE_STOP_TIMEOUT' }); release(); await rejected; assert.equal(writes, 0); // CHANGE
}); // CHANGE
