/** A rejected late submission must not change the queue that owns an in-flight directory read. */ // CHANGE
import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import os from 'node:os'; // CHANGE
import path from 'node:path'; // CHANGE
import { createJournalService } from '../src/main/trellis-journal-service.js'; // CHANGE
import { digest } from '../src/main/trellis-share-protocol.js'; // CHANGE

test('journal Stop freezes its drain queue before rejecting late submissions', { timeout: 5000 }, async t => { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-journal-stop-queue-')), folder = path.join(root, digest('owner'), 'operations'); await fs.mkdir(folder, { recursive: true }); // CHANGE
    let entered, release, activeRead = false, closedDuringRead = false, opened = false, closed = false, refreshing, stopping; // CHANGE
    const ready = new Promise(resolve => { entered = resolve; }), paused = new Promise(resolve => { release = resolve; }), opendir = fs.opendir; // CHANGE
    t.after(async () => { // CHANGE
        release(); await refreshing?.catch(() => {}); await stopping?.catch(() => {}); t.mock.restoreAll(); // CHANGE
        assert.ok(!opened || closed, 'Preserve an unconfirmed directory owner.'); assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-journal-stop-queue-')); await fs.rm(root, { recursive: true, force: true }); // CHANGE
    }); // CHANGE
    t.mock.method(fs, 'opendir', async (...args) => { // CHANGE
        const directory = await opendir(...args); if (args[0] !== folder) return directory; opened = true; // CHANGE
        return { read: async () => { activeRead = true; entered(); await paused; activeRead = false; return directory.read(); }, close: async () => { closedDuringRead ||= activeRead; await directory.close(); closed = true; } }; // CHANGE
    }); // CHANGE
    const service = createJournalService({ identities: {}, sources: { all: async () => [] }, directory: root, protect: value => value, unprotect: value => value }); // CHANGE
    refreshing = service.refresh('owner'); const refreshResult = refreshing.then(() => null, error => error); await ready; // CHANGE
    stopping = service.stop({ deadline: Date.now() + 1500 }); const stopResult = stopping.then(() => null, error => error); // CHANGE
    await assert.rejects(service.saveDraft({}), { code: 'ABORT_ERR' }); await new Promise(resolve => setImmediate(resolve)); release(); // CHANGE
    assert.equal(await refreshResult, null); assert.equal(await stopResult, null); assert.equal(closedDuringRead, false); assert.equal(closed, true); assert.equal(service.stop(), stopping); // CHANGE
}); // CHANGE
