/** Three disposable native Syncthing peers exercise ranked handoff and failure succession. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import { createSyncthingService } from '../src/main/trellis-syncthing-service.js'; // NEW
import { signRecord, SYNC_PROTOCOL } from '../src/main/trellis-share-protocol.js'; // NEW
import { cleanupRuntimeServices, waitForRuntime } from './helpers/runtime-lifecycle.mjs'; // NEW

test('three native peers honor uptime order, persist voluntary withdrawal, and replace a failed successor', { skip: process.env.TRELLIS_SYNCTHING_RUNTIME_TEST !== '1', timeout: 420000 }, async t => { // NEW
    const diagnostics = [], lifecycle = [], priorStops = []; let latestStatus; // CHANGE
    const phase = label => fs.appendFile(path.resolve('.test-artifacts/coordination/runtime-phases.log'), Date.now() + ' ' + label + '\n'); // NEW: retain the last completed operation if a native call stalls.
    await phase('starting'); // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-coordination-runtime-')), addresses = new Map(), offsets = [0, 0, 0]; // NEW
    const services = ['alice', 'bob', 'carla'].map((name, index) => createSyncthingService({ userDataPath: path.join(root, name, 'profile'), documentsPath: path.join(root, name, 'documents'), binaryRoot: path.resolve('vendor/syncthing'), monotonic: () => performance.now() + offsets[index], setStartup: async () => {}, onLifecycle: event => lifecycle.push({ service: name, ...event }), onCoordinationDiagnostic: value => diagnostics.push(value), onListening: ({ deviceId, port }) => addresses.set(deviceId, ['tcp://127.0.0.1:' + port]), deviceAddresses: id => addresses.get(id) || ['dynamic'] })); // NEW
    t.after(async () => { try { await cleanupRuntimeServices(services, root, { priorStops }); } finally { await fs.writeFile(path.resolve('.test-artifacts/coordination/runtime-lifecycle.json'), JSON.stringify(lifecycle, null, 2)); } }); // CHANGE
    const [alice, bob, carla] = services, ids = [], projectPaths = []; // NEW
    for (const service of services) { await phase('start peer ' + ids.length); await service.start(); await phase('started peer ' + ids.length); ids.push((await service.getTransportIdentity()).deviceId); } // NEW
    const users = { usersEnabled: true, users: ['alice', 'bob', 'carla'].map(id => ({ id, name: id, email: id + '@example.org', admin: true })), invites: [] }; // NEW
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_history_id="coordination-runtime" trellis_users_json="' + JSON.stringify(users).replaceAll('"', '&quot;') + '"><mxCell parent="0"/></object><object id="bed" label="Native continuity check"><mxCell vertex="1" parent="1"/></object></root></mxGraphModel>'; // NEW
    const source = path.join(root, 'Garden.drawio'); await fs.writeFile(source, xml); alice.setContext(1, { diagramPath: source, diagramId: 'coordination-runtime', userId: 'alice' }); // NEW
    const project = await alice.setupCanvas(1, { diagramPath: source, diagramId: 'coordination-runtime', xml }); projectPaths.push(project.diagramPath); await phase('project created'); // NEW
    async function until(check, label, timeout = 50000) { // NEW
        try { await waitForRuntime(label, check, timeout, 45000); } catch (error) { throw new Error(error.message + '\nLast status: ' + JSON.stringify(latestStatus) + '\nDiagnostics: ' + JSON.stringify(diagnostics.slice(-5)), { cause: error }); } // NEW: a stalled observation cannot outlive its convergence deadline.
    } // NEW
    for (const [service, name] of [[bob, 'bob'], [carla, 'carla']]) { // NEW
        await phase('invite ' + name); const invite = await alice.createDeviceInvite(1, { shareId: project.shareId, userId: name }), joined = await service.joinCanvas({ block: invite.block }); // NEW
        await alice.requestMembership(1, { shareId: project.shareId, operation: 'approve', reply: joined.reply }); projectPaths.push(joined.diagramPath); await phase('approved ' + name); // NEW
        service.setContext(1, { diagramPath: joined.diagramPath, diagramId: project.diagramId, userId: name }); // NEW
        await until(async () => { await alice.poll(); await service.poll(); return !(await service.listCanvases())[0].pending; }, 'device approval'); await phase('synced ' + name); // NEW
    } // NEW
    const at = Math.floor(Date.now() / 3600000) * 3600000; // NEW
    for (let index = 0; index < services.length; index++) { // NEW
        const name = ['alice', 'bob', 'carla'][index], keys = JSON.parse(await fs.readFile(path.join(root, name, 'profile/trellis-sharing/signing-key.json'), 'utf8')); // NEW
        const info = await services[index].shareInfo({ diagramPath: projectPaths[index] }), report = signRecord({ version: 1, kind: 'coordination-uptime', shareId: project.shareId, diagramId: project.diagramId, deviceId: ids[index], sequence: 1000, at: Date.now(), buckets: Array.from({ length: 8 * 24 }, (_, i) => ({ hour: at - (8 * 24 - i) * 3600000, covered: 3600000, up: Math.round(3600000 * [0.95, 0.99, 0.85][index]) })) }, keys.privateKey); // NEW
        const filename = path.join(info.folderPath, '.trellis', 'collaboration-v' + SYNC_PROTOCOL.garden, 'coordination/uptime', ids[index] + '.json'); await fs.mkdir(path.dirname(filename), { recursive: true }); // NEW
        const original = await fs.readFile(filename, 'utf8').then(JSON.parse).catch(() => null), merged = new Map(report.payload.buckets.map(bucket => [bucket.hour, bucket])); // NEW
        for (const bucket of original?.payload?.buckets || []) { const prior = merged.get(bucket.hour); merged.set(bucket.hour, prior ? { hour: bucket.hour, up: Math.max(prior.up, bucket.up), covered: Math.max(prior.covered, bucket.covered) } : bucket); } // NEW
        const seeded = signRecord({ ...report.payload, at: Date.now(), buckets: [...merged.values()].sort((a,b) => a.hour-b.hour) }, keys.privateKey); await fs.writeFile(filename, JSON.stringify(seeded)); // NEW: fixture history avoids waiting eight days; real transport carries the signed report.
    } // NEW
    await phase('history seeded'); // NEW
    const status = async service => { latestStatus = (await service.collaborationAction(1, { kind: 'coordination', shareId: project.shareId, operation: 'status' })).coordination; return latestStatus; }; // NEW
    await until(async () => { await Promise.all(services.map(service => service.poll())); const snapshot = await status(alice); return snapshot.backups[0]?.deviceId === ids[1] && snapshot.backups[0].ready === true && Math.abs(snapshot.backups[0].percent - 99) < 0.05 && snapshot.canStepDown; }, 'ranked backup readiness'); await phase('backups ready'); // CHANGE: readiness of another backup does not establish Bob's readiness.
    const started = await alice.collaborationAction(1, { kind: 'coordination', shareId: project.shareId, operation: 'step-down', operationId: 'native-voluntary-handoff' }); assert.equal(started.pending, true); assert.equal(started.successorDeviceId, ids[1], JSON.stringify(started)); await phase('handoff requested'); // CHANGE
    await until(async () => { await Promise.all(services.map(service => service.poll())); return (await status(alice)).current.deviceId === ids[1] && (await status(carla)).current.deviceId === ids[1] && carla.listStatus(1)[0]?.editingAvailability?.available === true; }, 'verified handoff to highest uptime'); await phase('handoff complete'); // NEW
    assert.equal((await status(alice)).self.withdrawn, true); assert.equal((await status(alice)).backups.some(item => item.deviceId === ids[0]), false); // NEW
    await phase('stopping bob'); const bobStop = bob.stop(); priorStops.push({ label: 'stop Bob before takeover', promise: bobStop }); assert.deepEqual(await bobStop, { ok: true, forced: false }); await phase('stopped bob'); offsets[2] += 61000; // CHANGE: only the health clock advances; native transport and signatures remain real.
    await until(async () => { await carla.poll(); await alice.poll(); return (await status(carla)).current.deviceId === ids[2] && (await status(alice)).current.deviceId === ids[2]; }, 'failure takeover by remaining backup'); // NEW
    assert.equal((await status(alice)).self.withdrawn, true); // NEW
    t.diagnostic('Real native transport delivered signed uptime, readiness, planned withdrawal and failure succession across three isolated profiles. Historical uptime and the final monotonic health deadline were fixture-controlled.'); // NEW
}); // NEW
