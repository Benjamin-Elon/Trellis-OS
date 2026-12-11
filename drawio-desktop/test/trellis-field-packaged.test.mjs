/** Run against the complete unpublished application, including its ASAR entry, assets, preload and hardened executable. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import { createFieldWorker } from '../src/main/trellis-field-worker.js'; // NEW
import { fieldWorkerJob } from './helpers/field-worker-fixture.mjs'; // NEW
const executable = process.env.TRELLIS_PACKAGED_FIELD_EXE; // NEW
test('the installed application launches an isolated field worker with production fuses enabled', { skip: !executable, timeout: 210000 }, async t => { // NEW
    const worker = createFieldWorker({ executable, packaged: true }); t.after(() => worker.stop()); // NEW
    const result = await worker.run(fieldWorkerJob()); assert.equal(result.work.tasks[0].title, 'Water seedlings'); assert.deepEqual(worker.status(), { active: false, queued: 0, stopping: false }); // NEW
}); // NEW
