/** Bounded encrypted historical-key access, persistent roots and revoked-root isolation. */ // CHANGE
import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import crypto from 'node:crypto'; // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import os from 'node:os'; // CHANGE
import path from 'node:path'; // CHANGE
import { createExchangeArchive } from '../src/main/trellis-exchange-archive.js'; // CHANGE
import { createExchangeKeyIndex } from '../src/main/trellis-exchange-key-index.js'; // CHANGE
import { digest } from '../src/main/trellis-share-protocol.js'; // CHANGE
import { writeImmutable } from '../src/main/trellis-syncthing-service.js'; // CHANGE
test('128 retained keys use bounded verified paths and old roots cannot read later keys', async t => { // CHANGE
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-key-index-')); // CHANGE
    t.after(() => fs.rm(directory, { recursive: true, force: true })); // CHANGE
    const storage = createExchangeArchive({ directory, writeImmutable }); let reads = 0; // CHANGE
    const archive = { ...storage, readKeyNode: address => { reads++; return storage.readKeyNode(address); } }, index = createExchangeKeyIndex({ archive, shareId: 'project' }); // CHANGE
    const rows = Array.from({ length: 128 }, () => { const key = crypto.randomBytes(32); return { id: digest(key), key: key.toString('base64') }; }); let root = null, oldRoot; // CHANGE
    for (let n = 0; n < rows.length; n++) { root = await index.insert(root, rows[n].id, rows[n].key); if (n === 31) oldRoot = root; } // CHANGE
    const reopened = createExchangeKeyIndex({ archive, shareId: 'project' }); // CHANGE
    for (const row of [rows[0], rows[Math.floor(rows.length / 2)], rows.at(-1)]) { reads = 0; assert.equal(await reopened.lookup(root, row.id), row.key); assert.ok(reads <= 65, 'lookup has a fixed SHA-256 depth bound'); } // CHANGE
    assert.equal(await reopened.lookup(oldRoot, rows[0].id), rows[0].key); assert.equal(await reopened.lookup(oldRoot, rows.at(-1).id), null); // CHANGE
    assert.equal(await reopened.insert(root, rows[0].id, rows[0].key), root, 'unchanged insert retains its exact immutable root'); // CHANGE
    const selected = path.join(directory, 'keys', root.address + '.json'); await fs.rename(selected, selected + '.retained'); // CHANGE
    await assert.rejects(reopened.lookup(root, rows[0].id), { code: 'EXCHANGE_ARCHIVE_PENDING' }); // CHANGE
    await fs.rename(selected + '.retained', selected); const node = JSON.parse(await fs.readFile(selected, 'utf8')); node.body.data = node.body.data.replace(/^./, node.body.data[0] === 'A' ? 'B' : 'A'); await fs.writeFile(selected, JSON.stringify(node)); // CHANGE
    await assert.rejects(reopened.lookup(root, rows[0].id), /verification/); // CHANGE
}); // CHANGE
