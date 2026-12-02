/** Real state owners and signed submission streams share a fixture filesystem; native transport is tested separately. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import { createCollaborationStore } from '../src/main/trellis-collaboration-store.js'; // NEW
import { writeAtomic, writeImmutable } from '../src/main/trellis-syncthing-service.js'; // NEW
import { coordinatorCandidates } from '../src/main/trellis-coordinator-policy.js'; // NEW
import { coordinationSnapshotHash } from '../src/main/trellis-coordination-state.js'; // NEW
import { hostingScope } from '../src/main/trellis-hosting-policy.js'; // NEW
import { SYNC_PROTOCOL, signRecord } from '../src/main/trellis-share-protocol.js'; // NEW
import { hostingKeys, hostingFixture } from './helpers/hosting-fixture.mjs'; // NEW

test('a hosted nonmember accepts an authorized human save exactly once through real signed peer streams after handoff', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-hosted-engine-')), sourceKeys = hostingKeys(); // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-hosted-engine-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const folderPath = path.join(root, 'project'), canvas = { protocolVersion: SYNC_PROTOCOL.garden, shareId: 'project', diagramId: 'diagram', filename: 'Garden.drawio', folderPath, diagramPath: path.join(folderPath, 'Garden.drawio'), coordinatorDeviceId: 'A', coordinatorPublicKey: sourceKeys.publicKey, genesisCoordinatorPublicKey: sourceKeys.publicKey, membershipVersion: 1, members: [{ deviceId: 'A', userId: 'A', publicKey: sourceKeys.publicKey }] }; // NEW
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="{&quot;usersEnabled&quot;:true,&quot;users&quot;:[{&quot;id&quot;:&quot;A&quot;,&quot;admin&quot;:true,&quot;name&quot;:&quot;Alice&quot;}]}"><mxCell parent="0"/></object><object id="plot" label="Before"><mxCell vertex="1" parent="1"/></object></root></mxGraphModel>'; // NEW
    const parameters = { writeAtomic, writeImmutable, capabilities: SYNC_PROTOCOL.capabilities }, source = createCollaborationStore({ ...parameters, canvas, deviceId: 'A', keys: sourceKeys, profile: path.join(root, 'source-private') }); // NEW
    await source.initialize(xml); const { hosting, worker } = hostingFixture(hostingScope(canvas), { at: Date.now() }); // NEW
    const approved = await source.action(1, 'A', { kind: 'coordination-command', operationId: 'approve-hosting', command: { operation: 'hosting', revision: 0, hosting } }); assert.equal(approved.ok, true); await source.checkpoint(); // NEW
    const hostCanvas = structuredClone(canvas), hosted = createCollaborationStore({ ...parameters, canvas: hostCanvas, deviceId: 'hosted-worker', keys: worker, profile: path.join(root, 'hosted-private') }); // NEW
    await hosted.refresh(); const state = await source.snapshot(), position = await source.coordinationPosition(), readiness = await hosted.coordinatorReadiness(), candidate = coordinatorCandidates(canvas, state.xml, [], state).find(item => item.source === 'hosted'); // NEW
    const transition = signRecord({ version: 1, kind: 'coordinator-transition', shareId: canvas.shareId, diagramId: canvas.diagramId, parent: readiness.payload.parent, checkpointId: position.checkpointId, successorDeviceId: candidate.deviceId, successorPublicKey: candidate.publicKey, rank: candidate.rank, successionOrder: candidate.successionOrder, coordinationSnapshot: coordinationSnapshotHash(state), mode: 'planned', authorDeviceId: 'A', readiness, projectAuthority: position.projectAuthority }, sourceKeys.privateKey); // NEW
    await source.beginCoordinatorHandoff(transition); await hosted.adoptCoordinator(transition); await source.adoptCoordinator(transition); // NEW
    const baseXml = (await source.action(1, 'A', { kind: 'get' })).xml, input = { kind: 'save', proposalId: 'hosted-human-save', baseXml, xml: baseXml.replace('label="Before"', 'label="Accepted by hosting"') }; // NEW
    let completed = false; const saving = source.action(1, 'A', input).finally(() => { completed = true; }); // CHANGE
    for (let attempt = 0; !completed && attempt < 100; attempt++) { await hosted.refresh(); await new Promise(resolve => setTimeout(resolve, 10)); } // NEW
    await saving; await hosted.refresh(); const saved = await source.action(1, 'A', input); assert.equal(saved.ok, true); assert.equal(saved.duplicate, true); assert.ok(saved.acceptedPosition); // NEW
    const accepted = await hosted.snapshot(); assert.match(accepted.xml, /Accepted by hosting/); const sequence = accepted.sequence; await source.action(1, 'A', input); await hosted.refresh(); assert.equal((await hosted.snapshot()).sequence, sequence); assert.equal(hostCanvas.members.some(member => member.deviceId === 'hosted-worker'), false); // NEW
}); // NEW
