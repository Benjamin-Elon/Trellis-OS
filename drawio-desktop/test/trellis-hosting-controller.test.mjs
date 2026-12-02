/** Real signed readiness packets verify hosted handback stability across nonce renewal. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import { setTimeout as delay } from 'node:timers/promises'; // NEW
import { createCoordinatorController } from '../src/main/trellis-coordinator-controller.js'; // NEW
import { coordinatorReadiness } from '../src/main/trellis-coordinator-policy.js'; // NEW
import { writeAtomic, writeImmutable } from '../src/main/trellis-syncthing-service.js'; // NEW
import { SYNC_PROTOCOL } from '../src/main/trellis-share-protocol.js'; // NEW
import { hostingKeys } from './helpers/hosting-fixture.mjs'; // NEW

async function fixture(t) { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-hosted-handback-')), hostKeys = hostingKeys(), memberKeys = hostingKeys(); let clock = 0; const transitions = []; // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-hosted-handback-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const canvas = { protocolVersion: SYNC_PROTOCOL.garden, shareId: 'project', diagramId: 'diagram', folderPath: root, coordinatorDeviceId: 'hosted', coordinatorPublicKey: hostKeys.publicKey, members: [{ deviceId: 'member', publicKey: memberKeys.publicKey }] }; // NEW
    const candidates = [{ deviceId: 'member', publicKey: memberKeys.publicKey, rank: 4, source: 'project', successionOrder: 0 }, { deviceId: 'hosted', publicKey: hostKeys.publicKey, rank: 1, source: 'hosted', successionOrder: 1 }]; // NEW
    const state = { epoch: 'initial-hosted', sequence: 0, headHash: 'a'.repeat(64), coordination: { version: 1, at: 0, revision: 1, policyRevision: 1, policy: { community: false, hosted: true, preset: 'project-first' }, approvals: {}, withdrawn: {}, requests: {}, reports: {} } }, checkpointId = 'b'.repeat(64); // NEW
    const controller = (id, keys) => createCoordinatorController({ canvas, deviceId: id, keys, store: { snapshot: async () => state, heartbeatState: () => state, coordinationPosition: async () => ({ epoch: state.epoch, sequence: state.sequence, hash: state.headHash, checkpointId }), coordinatorReadiness: async () => coordinatorReadiness(canvas, state, checkpointId, candidates.find(item => item.deviceId === id), keys.privateKey), checkpoint: async () => {}, beginCoordinatorHandoff: async record => transitions.push(record), adoptCoordinator: async () => {} }, candidatesFor: () => candidates, monotonic: () => clock, now: () => clock, writeAtomic, writeImmutable }); // NEW
    const hosted = controller('hosted', hostKeys), member = controller('member', memberKeys), available = new Set(['member', 'hosted']); // NEW
    async function pump() { await hosted.tick(available); for (let attempt = 0; attempt < 30; attempt++) { await member.pulse(); await delay(3); await hosted.pulse(); if (hosted.readyDevices().includes('member')) break; } assert.ok(hosted.readyDevices().includes('member'), 'Expected a fresh signed readiness response'); await hosted.tick(available); } // NEW
    const offer = () => fs.readFile(path.join(root, '.trellis', 'collaboration-v' + SYNC_PROTOCOL.garden, 'coordination', 'offers', 'hosted.json'), 'utf8').then(JSON.parse).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
    return { hosted, member, canvas, candidates, transitions, available, pump, offer, advance: value => { clock += value; } }; // NEW
} // NEW
test('hosted handback waits sixty seconds through refreshed readiness nonces and then signs the existing planned transition', async t => { // NEW
    const f = await fixture(t); await f.pump(); // NEW
    for (let elapsed = 4000; elapsed < 60000; elapsed += 4000) { f.advance(4000); await f.pump(); assert.equal(await f.offer(), null); } // NEW
    f.advance(4000); await f.pump(); const offer = await f.offer(); assert.equal(offer.payload.successorDeviceId, 'member'); assert.equal(offer.payload.withdraw, undefined); // NEW
    await f.member.tick(f.available); await f.hosted.tick(f.available); assert.equal(f.transitions.length, 1); assert.equal(f.transitions[0].payload.mode, 'planned'); // NEW
}); // NEW
test('transport loss resets hosted handback stability and healthy member incumbents are not rebalanced', async t => { // NEW
    const f = await fixture(t); await f.pump(); f.advance(40000); await f.pump(); f.available.delete('member'); await f.hosted.tick(f.available); f.available.add('member'); f.advance(4000); await f.pump(); // NEW
    f.advance(20000); await f.pump(); assert.equal(await f.offer(), null); // NEW
    f.canvas.coordinatorDeviceId = 'member'; f.advance(60000); await f.hosted.tick(f.available); assert.equal(await f.offer(), null); // NEW
}); // NEW
