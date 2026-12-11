/** Real cryptography and immutable storage exercise proposal transfer beyond the metadata envelope limit. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import crypto from 'node:crypto'; // NEW
import { publishFieldCandidate, readFieldCandidate } from '../src/main/trellis-field-candidates.js'; // NEW
import { signRecord, digest } from '../src/main/trellis-share-protocol.js'; // NEW
const I = globalThis.TrellisIdentityProtocol, F = globalThis.TrellisFieldDelivery; // NEW
test('large proposals survive retry, incomplete transfer, tampering and another target', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-candidate-')); t.after(() => fs.rm(root, { recursive: true, force: true })); // NEW
    const pair = crypto.generateKeyPairSync('ed25519'), publicKey = pair.publicKey.export({ type: 'spki', format: 'pem' }), target = await I.keyPair('ECDH'); // NEW
    const endpoint = { payload: { deviceId: 'coordinator', exchangeKey: target.publicKey } }, transport = { endpoint: async () => ({ payload: { deviceId: 'provider' } }), sign: async payload => signRecord({ ...payload, authorDeviceId: 'provider' }, pair.privateKey), openField: value => { if (value.targetDeviceId !== 'coordinator') throw Error('Wrong target.'); return F.open(value, target.privateKey); } }; // NEW
    const field = { acceptedHash: 'a'.repeat(64), xml: 'x'.repeat(9 * 1024 * 1024), work: {}, records: [] }, options = { directory: path.join(root, 'shared'), retained: path.join(root, 'private'), operationId: 'original-operation', field, canvas: { shareId: 'project' }, identityId: 'identity', endpoint, transport }; // NEW
    await publishFieldCandidate(options); const filenames = await fs.readdir(options.directory), load = () => Promise.all(filenames.map(async name => JSON.parse(await fs.readFile(path.join(options.directory, name), 'utf8')))), records = await load(), manifest = records.find(record => record.payload.kind === 'field-candidate'); // NEW
    assert.ok(records.length > 16); assert.deepEqual(await readFieldCandidate({ manifest, records, publicKey, transport }), field); // NEW
    const hashes = records.map(record => digest(JSON.stringify(record))); await publishFieldCandidate(options); assert.deepEqual((await load()).map(record => digest(JSON.stringify(record))), hashes, 'Retry must retain the original signed ciphertext.'); // NEW
    await assert.rejects(readFieldCandidate({ manifest, records: records.filter(record => !record.payload.id.endsWith('-0')), publicKey, transport }), error => error.code === 'PROOF_PENDING'); // NEW
    const tampered = structuredClone(records); tampered.find(record => record.payload.id.endsWith('-0')).payload.identityId = 'intruder'; await assert.rejects(readFieldCandidate({ manifest, records: tampered, publicKey, transport }), /signed scope/); // NEW
    const wrong = structuredClone(manifest); wrong.payload.targetDeviceId = 'another-device'; await assert.rejects(readFieldCandidate({ manifest: wrong, records, publicKey, transport }), /Wrong target/); // NEW
}); // NEW
