/** CHANGE: retain document parser coverage independently of hosted delivery. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import test from 'node:test'; // NEW
import { maxInvitationBytes, parseGardenInvitation, readGardenInvitationFile } from '../src/main/trellis-garden-join-service.js'; // NEW
import { encodeBlock, SYNC_PROTOCOL } from '../src/main/trellis-share-protocol.js'; // NEW

const payload = { // NEW
    protocolVersion: SYNC_PROTOCOL.garden, shareId: 'share', diagramId: 'diagram', deviceId: Array(8).fill('AAAAAAA').join('-'), coordinatorPublicKey: 'key', // NEW
    folderId: SYNC_PROTOCOL.gardenFolder('share', SYNC_PROTOCOL.garden), filename: 'Garden.drawio', label: 'Jalapeño garden 🌱', // NEW
    senderEmail: 'project@example.org', inviteId: 'invite', pendingUserId: 'pending', code: 'test-code', email: 'grower@example.org', // NEW
    expiresAt: Date.now() + 86400000, membershipVersion: 1 // NEW
}; // NEW
async function fixture(t) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-invite-files-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    return { root };
}

test('invitation files use the existing paste parser and reject invalid bytes, oversize data, and extra blocks', async t => { // NEW
    const f = await fixture(t), filename = path.join(f.root, 'Garden.TRELLIS-INVITE'); // NEW
    const block = encodeBlock('INVITE', payload); // NEW
    await fs.writeFile(filename, block); assert.equal(await readGardenInvitationFile(filename), block); // NEW
    assert.deepEqual(parseGardenInvitation(await readGardenInvitationFile(filename)), parseGardenInvitation('Forwarded plain text\n\n' + block)); // NEW
    await fs.writeFile(filename, block + '\n' + block); await assert.rejects(readGardenInvitationFile(filename), /exactly one/); // NEW
    await fs.writeFile(filename, Buffer.alloc(maxInvitationBytes + 1)); await assert.rejects(readGardenInvitationFile(filename), /up to 64 KB/); // NEW
    await fs.writeFile(filename, Buffer.from([0xff, 0xfe, 0xfd])); await assert.rejects(readGardenInvitationFile(filename), /plain text/); // NEW
    await fs.writeFile(filename, encodeBlock('INVITE', { ...payload, expiresAt: Date.now() - 1 })); // NEW
    const expired = await readGardenInvitationFile(filename); assert.throws(() => parseGardenInvitation(expired), /expired/); // NEW
}); // NEW
