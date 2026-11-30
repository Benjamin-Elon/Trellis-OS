/** Growing malformed files cannot consume the scanner's overflow byte beyond its pass budget. */ // CHANGE
import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import os from 'node:os'; // CHANGE
import path from 'node:path'; // CHANGE
import { createJournalService } from '../src/main/trellis-journal-service.js'; // CHANGE
import { JOURNAL_REQUEST_BYTES } from '../src/main/trellis-journal.js'; // CHANGE
import { digest } from '../src/main/trellis-share-protocol.js'; // CHANGE

test('an outbox record growing after stat cannot exceed the eight MiB background budget', async t => { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-journal-byte-budget-')), folder = path.join(root, digest('owner'), 'operations'); await fs.mkdir(folder, { recursive: true }); // CHANGE
    const service = createJournalService({ identities: {}, sources: { all: async () => [] }, directory: root }); // CHANGE
    t.after(async () => { await service.stop(); t.mock.restoreAll(); assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-journal-byte-budget-')); await fs.rm(root, { recursive: true, force: true }); }); // CHANGE
    for (let index = 0; index < 16; index++) await fs.writeFile(path.join(folder, digest('damaged-' + index) + '.json'), '{' + ' '.repeat(JOURNAL_REQUEST_BYTES - 1)); // CHANGE
    const open = fs.open; let files = 0, bytes = 0; // CHANGE
    t.mock.method(fs, 'open', async (filename, ...args) => { // CHANGE
        const handle = await open(filename, ...args); if (path.dirname(String(filename)) !== folder) return handle; // CHANGE
        files++; // CHANGE
        return { stat: async () => { const value = await handle.stat(); if (files === 16) await fs.appendFile(filename, '!'); return value; }, read: async (...readArgs) => { const result = await handle.read(...readArgs); bytes += result.bytesRead; return result; }, close: () => handle.close() }; // CHANGE
    }); // CHANGE
    await service.refresh('owner'); assert.ok(bytes <= 8 * 1024 * 1024); assert.ok(files < 16); // CHANGE
    bytes = 0; await service.refresh('owner'); assert.equal(files, 16); assert.ok(bytes <= 8 * 1024 * 1024); assert.equal((await fs.readdir(folder)).length, 16); // CHANGE
}); // CHANGE
