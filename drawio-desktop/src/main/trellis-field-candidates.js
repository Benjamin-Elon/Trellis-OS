/** Bounded, restart-safe transfer of large renderer proposals; only the current coordinator decrypts them. */ // NEW
import path from 'node:path'; // NEW
import { canonical, digest, verifyRecord, safeId } from './trellis-share-protocol.js'; // NEW
import { LIMITS, parseJson, readJson } from './trellis-input-policy.js'; // NEW
import { writeAtomic, writeImmutable } from './trellis-file-persistence.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-identity-protocol.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-field-delivery.js'; // NEW
const chunkBytes = 512 * 1024, maximum = LIMITS.diagram + 64 * 1024 * 1024, maximumChunks = Math.ceil(maximum / chunkBytes); // NEW
/** Retain each exact signed ciphertext privately before making it visible to synchronization. */ // NEW
export async function publishFieldCandidate({ directory, retained, operationId, field, canvas, identityId, endpoint, transport }) { // NEW
    const bytes = Buffer.from(canonical(field)); if (bytes.length > maximum) throw Error('Field proposal exceeds its delivery limit.'); // NEW
    const total = Math.ceil(bytes.length / chunkBytes), contentHash = digest(bytes), provider = (await transport.endpoint()).payload.deviceId, batchId = digest(canonical([operationId, provider, endpoint.payload.deviceId, contentHash])); // NEW
    async function send(suffix, body) { // NEW
        const id = batchId + '-' + suffix, filename = path.join(retained, id + '.json'); let record; // NEW
        try { record = await readJson(filename, LIMITS.record); } catch (error) { if (error.code !== 'ENOENT') throw error; } // NEW
        if (!record) { const payload = { version: 1, kind: suffix === 'manifest' ? 'field-candidate' : 'field-candidate-data', id, batchId, operationId, acceptedHash: field.acceptedHash, shareId: canvas.shareId, identityId, targetDeviceId: endpoint.payload.deviceId }; payload.delivery = await globalThis.TrellisFieldDelivery.seal({ ...payload, body }, endpoint.payload.exchangeKey); record = await transport.sign(payload); await writeImmutable(filename, record); } // NEW
        await writeAtomic(path.join(directory, id + '.json'), JSON.stringify(record)); // NEW
    } // NEW
    for (let index = 0; index < total; index++) await send(String(index), { index, total, contentHash, chunk: bytes.subarray(index * chunkBytes, (index + 1) * chunkBytes).toString('base64') }); // NEW
    await send('manifest', { total, contentHash }); return batchId; // NEW
} // NEW
/** Every part must carry the same signed author, scope, target and content address as the manifest. */ // NEW
export async function readFieldCandidate({ manifest, records, publicKey, transport }) { // NEW
    const payload = manifest.payload, body = await transport.openField(payload); // NEW
    if (body?.total < 1 || body.total > maximumChunks || !Number.isSafeInteger(body.total) || !/^[a-f0-9]{64}$/.test(body.contentHash || '')) throw Error('Invalid field proposal manifest.'); // NEW
    const byId = new Map(records.map(record => [record.payload?.id, record])), chunks = []; let size = 0; // NEW
    for (let index = 0; index < body.total; index++) { // NEW
        const record = byId.get(safeId(payload.batchId) + '-' + index), value = record?.payload; // NEW
        if (!value) throw Object.assign(Error('Field proposal is still arriving.'), { code: 'PROOF_PENDING' }); // NEW
        if (value.kind !== 'field-candidate-data' || ['batchId', 'operationId', 'acceptedHash', 'shareId', 'identityId', 'targetDeviceId', 'authorDeviceId'].some(name => value[name] !== payload[name]) || !verifyRecord(record, publicKey)) throw Error('Field proposal part changed its signed scope.'); // NEW
        const part = await transport.openField(value); // NEW
        if (part?.index !== index || part.total !== body.total || part.contentHash !== body.contentHash || typeof part.chunk !== 'string' || part.chunk.length > Math.ceil(chunkBytes / 3) * 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(part.chunk)) throw Error('Invalid field proposal part.'); // NEW
        const bytes = Buffer.from(part.chunk, 'base64'); size += bytes.length; if (size > maximum) throw Error('Field proposal exceeds its delivery limit.'); chunks.push(bytes); // NEW
    } // NEW
    const bytes = Buffer.concat(chunks, size); if (digest(bytes) !== body.contentHash) throw Error('Field proposal failed content verification.'); // NEW
    const field = parseJson(bytes.toString('utf8'), maximum); if (field.acceptedHash !== payload.acceptedHash) throw Error('Field proposal changed its accepted position.'); return field; // NEW
} // NEW
