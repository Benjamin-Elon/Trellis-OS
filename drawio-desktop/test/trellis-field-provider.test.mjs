/** Busy-provider preference must remain live without leaking asynchronous renewals after completion. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import { setTimeout as delay, setImmediate as immediate } from 'node:timers/promises'; // NEW
import { withFieldProviderLease } from '../src/main/trellis-field-provider.js'; // NEW
import { applyFieldTransaction } from '../src/main/trellis-field-transaction.js'; // NEW
test('a busy renderer renews once at a time and drains the final renewal before completion', { timeout: 10000 }, async t => { // NEW
    const job = Promise.withResolvers(), started = Promise.withResolvers(), renewal = Promise.withResolvers(); let calls = 0, settled = false; // NEW
    t.after(() => { job.resolve('cleanup'); renewal.resolve(); }); // NEW
    const result = withFieldProviderLease(() => job.promise, async () => { calls++; started.resolve(); await renewal.promise; }, 2); // NEW
    await started.promise; await delay(15); assert.equal(calls, 1); job.resolve('prepared'); result.then(() => { settled = true; }); await immediate(); assert.equal(settled, false); // NEW
    renewal.resolve(); assert.equal(await result, 'prepared'); const finished = calls; await delay(15); assert.equal(calls, finished); // NEW
}); // NEW
test('a temporary lease failure retries without replacing the original job or its error', { timeout: 10000 }, async t => { // NEW
    const job = Promise.withResolvers(), retried = Promise.withResolvers(); let calls = 0; const original = Error('renderer unavailable'); // NEW
    t.after(() => job.resolve('cleanup')); // NEW
    const result = withFieldProviderLease(() => job.promise, () => { if (++calls === 1) throw Error('temporary transport delay'); retried.resolve(); }, 2); // NEW
    const rejected = assert.rejects(result, error => error === original); await retried.promise; job.reject(original); await rejected; const finished = calls; await delay(15); assert.equal(calls, finished); // NEW
}); // NEW
test('an overlapping provider gets a retryable stale position while invalid coordinator authority still fails', () => { // NEW
    const work = { schema: 1, kind: 'field-work', packageId: 'package', diagramId: 'garden', workerId: 'worker', exportedAt: 1, tasks: [], gardens: [], acknowledgments: [] }, previous = { xml: 'new accepted content' }, canvas = { coordinatorDeviceId: 'coordinator', diagramId: 'garden' }; // NEW
    const proposal = { deviceId: 'coordinator', userId: 'coordination', kind: 'field-transaction', field: { work, acceptedHash: 'older-position' } }; // NEW
    assert.throws(() => applyFieldTransaction(previous, proposal, canvas), error => error.code === 'FIELD_STALE'); // NEW
    assert.throws(() => applyFieldTransaction(previous, { ...proposal, deviceId: 'other' }, canvas), error => !error.code && /authority/.test(error.message)); assert.deepEqual(previous, { xml: 'new accepted content' }); // NEW
}); // NEW
