/** Device removal must be published even when no phone or local routing cache remains. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import { createFieldService } from '../src/main/trellis-field-service.js'; // NEW
test('the last phone removal refreshes project authority and repairs a missing local route', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-field-revocation-')); t.after(() => fs.rm(root, { recursive: true, force: true })); // NEW
    const session = { identityId: 'identity', deviceId: 'desktop', generation: 1 }, proof = { records: [{ payload: { kind: 'add-device', device: { kind: 'android', fieldExchangeKey: {} } } }, { payload: { kind: 'remove-device', deviceId: 'phone' } }] }, subscribed = []; // NEW
    const entry = { shareId: 'project', diagramId: 'garden', workerId: 'worker' }, pin = { original: true }; let transportCalls = 0; // NEW
    const daemon = { listCanvases: async () => [{ shareId: entry.shareId }], libraryDescriptor: async () => ({ genesisCoordinatorPublicKey: 'project-key', coordinatorDeviceId: 'coordinator' }), fieldProcessing: { subscriptionAuthority: async () => pin, subscribe: async record => subscribed.push(record) }, communities: { sign: async payload => ({ payload, signature: 'transport' }) } }; // NEW
    const identities = { session: () => session, requireReadySession: async () => {}, publicAuthority: async () => proof, state: async () => ({ devices: [{ kind: 'desktop' }] }), metadataRoot: () => root, transport: async () => { transportCalls++; return daemon; }, signAction: async (kind, payload) => ({ payload: { ...payload, kind, identityId: session.identityId, author: session.deviceId }, signature: 'identity' }) }; // NEW
    const service = createFieldService({ identities, library: { catalog: async () => [entry] } }); // NEW
    assert.equal((await service.refresh()).projects[0].state, 'automatic'); assert.deepEqual(subscribed[0].payload.identityProof, proof); // NEW
    const names = await fs.readdir(path.join(root, 'field-routes')); await fs.unlink(path.join(root, 'field-routes', names[0])); // NEW
    assert.equal((await service.refresh()).projects[0].state, 'automatic'); assert.equal(subscribed.length, 2); assert.deepEqual(subscribed[1].payload.identityProof, proof); // NEW
    proof.records = []; assert.equal((await service.refresh()).state, 'no-field-devices'); assert.equal(transportCalls, 2); // NEW: an identity that never had a field device does not initialize projections.
}); // NEW
