/** Native Syncthing smoke coverage with independent approved devices and private temporary profiles. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import { fileURLToPath } from 'node:url'; // NEW
import { createSyncthingService } from '../src/main/trellis-syncthing-service.js'; // NEW
import { inspectDiagram } from '../src/main/trellis-share-protocol.js'; // NEW
import { cleanupRuntimeServices } from './helpers/runtime-lifecycle.mjs'; // NEW

async function eventually(check, timeout = 60000) { // NEW
    const deadline = performance.now() + timeout; let failure; // NEW
    while (performance.now() < deadline) { try { if (await check()) return; } catch (error) { failure = error; } await new Promise(resolve => setTimeout(resolve, 200)); } // NEW
    throw failure || new Error('The independent Syncthing peers did not converge.'); // NEW
} // NEW
for (const { protocol, handoff } of [{ protocol: 5 }, { protocol: 5, handoff: true }]) test('approved protocol ' + protocol + ' peer saves through the production coordinator over native Syncthing' + (handoff ? ' and hands off' : ''), { skip: process.env.TRELLIS_SYNCTHING_RUNTIME_TEST !== '1', timeout: 180000 }, async t => { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-peer-runtime-')), project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), addresses = new Map(); // NEW
    const services = ['coordinator', 'peer'].map(name => createSyncthingService({ capabilities: { peerProposals: true, ...(handoff ? { handoff: true, takeover: true } : {}) }, userDataPath: path.join(root, name, 'profile'), documentsPath: path.join(root, name, 'documents'), binaryRoot: path.join(project, 'vendor', 'syncthing'), setStartup: async () => {}, onListening: ({ deviceId, port }) => addresses.set(deviceId, ['tcp://127.0.0.1:' + port]), deviceAddresses: id => addresses.get(id) || ['dynamic'] })); // CHANGE
    t.after(() => cleanupRuntimeServices(services, root)); const [coordinator, peer] = services; // NEW
    for (const service of services) await service.start(); // NEW
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_history_id="peer-runtime" trellis_users_json="{&quot;usersEnabled&quot;:true,&quot;users&quot;:[{&quot;id&quot;:&quot;admin&quot;,&quot;name&quot;:&quot;Admin&quot;,&quot;admin&quot;:true},{&quot;id&quot;:&quot;peer&quot;,&quot;name&quot;:&quot;Peer&quot;,&quot;email&quot;:&quot;peer@example.org&quot;,&quot;admin&quot;:true}],&quot;invites&quot;:[]}"><mxCell parent="0"/></object><object id="a" label="Initial"><mxCell vertex="1" parent="1"/></object></root></mxGraphModel>'; // NEW
    const source = path.join(root, 'Original.drawio'); await fs.writeFile(source, xml); coordinator.setContext(1, { diagramPath: source, diagramId: 'peer-runtime', userId: 'admin' }); // NEW
    const canvas = await coordinator.setupCanvas(1, { diagramPath: source, diagramId: 'peer-runtime', xml, protocolVersion: protocol }); // NEW
    const invitation = await coordinator.createDeviceInvite(1, { shareId: canvas.shareId, userId: 'peer' }), joined = await peer.joinCanvas({ block: invitation.block }); // NEW
    await coordinator.requestMembership(1, { shareId: canvas.shareId, operation: 'approve', reply: joined.reply }); // NEW
    await eventually(async () => { await coordinator.poll(); await peer.poll(); return peer.listStatus().some(status => status.shareId === canvas.shareId && !status.pending) && await fs.stat(joined.diagramPath).then(stat => stat.isFile()).catch(() => false); }); // NEW
    peer.setContext(2, { diagramId: 'peer-runtime', diagramPath: joined.diagramPath, userId: 'peer' }); // NEW
    const baseXml = await fs.readFile(joined.diagramPath, 'utf8'), parsed = inspectDiagram(baseXml); parsed.cells.find(cell => cell.id === 'a').node.setAttribute('label', 'Remote accepted'); // NEW
    let active = false; const timer = setInterval(() => { if (!active) { active = true; coordinator.poll().catch(() => {}).finally(() => { active = false; }); } }, 100); // NEW
    try { // NEW
        const input = { shareId: canvas.shareId, kind: 'save', proposalId: 'native-peer-save', baseXml, xml: parsed.document.serialize() }; // NEW
        const result = await peer.collaborationAction(2, input); assert.equal(result.ok, true); // NEW
        const duplicate = await peer.collaborationAction(2, input); assert.equal(duplicate.duplicate, true); // NEW
        await eventually(async () => { await coordinator.poll(); return inspectDiagram(await fs.readFile(canvas.diagramPath, 'utf8')).cells.find(cell => cell.id === 'a').node.getAttribute('label') === 'Remote accepted'; }); // NEW
        assert.equal((await coordinator.collaborationAction(1, { shareId: canvas.shareId, kind: 'history-state' })).xml.includes('Remote accepted'), true); // NEW
        if (handoff) { // NEW
            const soloXml = xml.replace('peer-runtime', 'solo-runtime'), soloPath = path.join(root, 'Solo.drawio'); // CHANGE
            await fs.writeFile(soloPath, soloXml); coordinator.setContext(3, { diagramPath: soloPath, diagramId: 'solo-runtime', userId: 'admin' }); // CHANGE
            const solo = await coordinator.setupCanvas(3, { diagramPath: soloPath, diagramId: 'solo-runtime', xml: soloXml, protocolVersion: protocol }); // CHANGE
            const result = await coordinator.handoffCoordinators({ deadline: Date.now() + 30000 }); // CHANGE
            assert.equal(result.complete, false, JSON.stringify(result)); // CHANGE
            assert.deepEqual(result.projects.map(project => project.shareId), [solo.shareId], 'The project without a successor must not interrupt the other project’s handoff.'); // CHANGE
            const next = inspectDiagram(await fs.readFile(canvas.diagramPath, 'utf8')); next.cells.find(cell => cell.id === 'a').node.setAttribute('label', 'Accepted by successor'); // NEW
            const saved = await coordinator.collaborationAction(1, { shareId: canvas.shareId, kind: 'save', proposalId: 'after-native-handoff', baseXml: next.document.serialize().replace('Accepted by successor', 'Remote accepted'), xml: next.document.serialize() }); assert.equal(saved.ok, true, JSON.stringify({ code: saved.code, reason: saved.reason })); // CHANGE
            await eventually(async () => { await peer.poll(); return inspectDiagram(await fs.readFile(joined.diagramPath, 'utf8')).cells.find(cell => cell.id === 'a').node.getAttribute('label') === 'Accepted by successor'; }); // NEW
        } // NEW
    } finally { clearInterval(timer); while (active) await new Promise(resolve => setTimeout(resolve, 10)); } // NEW
}); // NEW
