/** Real pinned Syncthing transport for the candidate contract; isolated profiles never touch user registrations. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import { fileURLToPath } from 'node:url'; // NEW
import { loopbackPeer, cleanupRuntimeServices, runtimeOperation, waitForRuntime } from './helpers/runtime-lifecycle.mjs'; // NEW
await import('../drawio/src/main/webapp/js/trellis-sync-contract.js'); // NEW
const active = globalThis.TrellisSyncContract; // NEW
assert.equal(active.garden, 6); assert.equal(active.community, 3); assert.equal(active.contractRevision, 6); // CHANGE: native qualification exercises the activated contract without a test override.
const { createSyncthingService } = await import('../src/main/trellis-syncthing-service.js'); // NEW
const { readProjectAuthority } = await import('../src/main/trellis-project-proof-authority.js'); // NEW
const { exportProofBackup, restoreProofBackup } = await import('../src/main/trellis-proof-backup.js'); // NEW

test('protocol 6 native peers deliver dependencies, reconnect, hand off and restore original authority offline', { skip: process.env.TRELLIS_PROOF_NATIVE_TEST !== '1', timeout: 300000 }, async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-proof-native-')), addresses = new Map(), binaryRoot = fileURLToPath(new URL('../vendor/syncthing', import.meta.url)); // NEW
    const createService = name => createSyncthingService({ userDataPath: path.join(root, name, 'profile'), documentsPath: path.join(root, name, 'documents'), binaryRoot, onLifecycle: event => t.diagnostic('PROOF_LIFECYCLE: ' + JSON.stringify({ profile: name, ...event })), onCollaborationTiming: sample => { if (sample.durationMs > 1000) console.log('NATIVE_SLOW_OPERATION:', JSON.stringify({ profile: name, phase: sample.phase, kind: sample.kind, durationMs: sample.durationMs })); }, setStartup: async () => {}, ...loopbackPeer(addresses) }); const services = ['owner', 'peer'].map(createService); // CHANGE
    let complete = false; const priorStops = []; t.after(() => cleanupRuntimeServices(services, root, { priorStops, retainProfile: !complete })); // CHANGE: retain a failed workflow even when every daemon exits gracefully.
    const [owner, peer] = services; // CHANGE
    await runtimeOperation('Start protocol 6 native peers', () => Promise.all(services.map(service => service.start()))); // NEW
    const users = JSON.stringify({ usersEnabled: true, users: [{ id: 'owner', email: 'owner@example.org', admin: true }, { id: 'peer', email: 'peer@example.org', admin: true }] }).replaceAll('"', '&quot;'), diagramId = 'native-proof', xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_history_id="native-proof" trellis_users_json="' + users + '"><mxCell parent="0"/></object></root></mxGraphModel>', source = path.join(root, 'Source.drawio'); await fs.writeFile(source, xml); // NEW
    owner.setContext(1, { diagramId, diagramPath: source, userId: 'owner' }); const created = await runtimeOperation('Create referenced native project', () => owner.setupCanvas(1, { diagramId, diagramPath: source, xml })); // NEW
    const invite = await runtimeOperation('Issue referenced native invitation', () => owner.createDeviceInvite(1, { shareId: created.shareId, userId: 'peer' })), joined = await runtimeOperation('Start pending native enrollment', () => peer.joinCanvas({ block: invite.block })); await runtimeOperation('Approve native membership', () => owner.requestMembership(1, { shareId: created.shareId, operation: 'approve', reply: joined.reply })); // NEW
    peer.setContext(1, { diagramId, diagramPath: joined.diagramPath, userId: 'peer' });
    await waitForRuntime('Deliver referenced authority before approving native enrollment', async () => { await owner.poll(); await peer.poll(); const rows = await peer.listCanvases(); if (!rows.some(row => row.shareId === created.shareId && row.available && !row.pending)) console.log('NATIVE_PENDING_STATUS:', JSON.stringify(peer.listStatus().map(row => ({ state: row.state, reason: row.reason })))); return rows.some(row => row.shareId === created.shareId && row.available && !row.pending); }, 90000); // NEW
    const before = await owner.libraryDescriptor(created.shareId), peerRepository = peer.projectProofRepository(created.shareId); assert.equal(before.protocolVersion, 6); assert.equal(before.coordination.version, 2); await readProjectAuthority(before.coordination, before, { repository: peerRepository }); // NEW
    await runtimeOperation('Disconnect and reconnect the native follower', async () => { const promise = peer.stop(); priorStops.push({ label: 'disconnect follower', promise }); assert.deepEqual(await promise, { ok: true, forced: false }); await peer.start(); }); // CHANGE
    await waitForRuntime('Reconnect the native follower and verify backup readiness', async () => {
        await Promise.all([owner.poll(), peer.poll()]);
        if (!(await peer.listCanvases()).some(row => row.shareId === created.shareId && row.available && !row.pending)) return false;
        const { coordination } = await owner.collaborationAction(1, { kind: 'coordination', shareId: created.shareId, operation: 'status' });
        return coordination.canStepDown && coordination.backups.some(backup => backup.ready);
    });
    let polling; const timer = setInterval(() => { if (!polling) polling = peer.poll().catch(() => {}).finally(() => { polling = null; }); }, 300); // NEW
    try { const handoff = await runtimeOperation('Transfer native project coordination through referenced succession', () => owner.handoffCoordinators({ deadline: Date.now() + 60000 }), 65000); assert.equal(handoff.complete, true, JSON.stringify(handoff)); } finally { clearInterval(timer); await polling; } // NEW
    await waitForRuntime('Both native peers accept the same successor', async () => { await owner.poll(); await peer.poll(); const a = await owner.libraryDescriptor(created.shareId), b = await peer.libraryDescriptor(created.shareId); return a.coordinatorDeviceId === b.coordinatorDeviceId && a.coordinatorDeviceId !== before.coordinatorDeviceId; }); // NEW
    const acceptedSuccessor = await peer.libraryDescriptor(created.shareId), successorStop = peer.stop(); priorStops.push({ label: 'restart successor', promise: successorStop }); assert.deepEqual(await successorStop, { ok: true, forced: false }); // CHANGE
    const reopened = createService('peer'); services.push(reopened); await reopened.start(); // NEW
    await waitForRuntime('Restart the successor from persisted referenced authority', async () => { await owner.poll(); await reopened.poll(); const current = await reopened.libraryDescriptor(created.shareId); return current.coordinatorDeviceId === acceptedSuccessor.coordinatorDeviceId && current.coordination.version === 2; }); // NEW
    const after = await reopened.libraryDescriptor(created.shareId), repository = reopened.projectProofRepository(created.shareId), packagePath = path.join(root, 'history.proofs'); // NEW
    const verifyRoots = async (roots, source) => { assert.equal(roots.length, 1); const checked = await readProjectAuthority({ version: 2, ref: roots[0] }, after, { repository: source }); assert.equal(checked.authority.coordinatorDeviceId, after.coordinatorDeviceId); }; // NEW
    const file = await fs.open(packagePath, 'wx'); try { for await (const chunk of exportProofBackup({ repository, roots: [after.coordination.ref], verifyRoots })) await file.writeFile(chunk); } finally { await file.close(); } // NEW
    await runtimeOperation('Stop native peers before independent offline restore', async () => { const stops = services.map((service, index) => { const promise = service.stop(); priorStops.push({ label: 'offline restore peer ' + index, promise }); return promise; }); for (const result of await Promise.all(stops)) assert.deepEqual(result, { ok: true, forced: false }); }); // CHANGE
    const { createReadStream } = await import('node:fs'), restored = await restoreProofBackup({ input: createReadStream(packagePath), destination: path.join(root, 'offline-proofs'), scope: repository.scope, verifyRoots }); assert.ok(restored.objects > 0); assert.equal(restored.storage, 'repository'); complete = true; // CHANGE
}); // NEW
