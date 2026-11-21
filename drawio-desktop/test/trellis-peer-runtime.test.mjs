/** Native Syncthing smoke coverage with independent approved devices and private temporary profiles. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import { fileURLToPath } from 'node:url'; // NEW
import { createSyncthingService } from '../src/main/trellis-syncthing-service.js'; // NEW
import { inspectDiagram } from '../src/main/trellis-share-protocol.js'; // NEW
import { referenceCore } from '../src/main/trellis-reference-database.js'; // CHANGE
import { cleanupRuntimeServices, waitForRuntime } from './helpers/runtime-lifecycle.mjs'; // CHANGE

async function eventually(check, timeout = 60000) { // NEW
    const deadline = performance.now() + timeout; let failure; // NEW
    while (performance.now() < deadline) { try { if (await check()) return; } catch (error) { failure = error; } await new Promise(resolve => setTimeout(resolve, 200)); } // NEW
    throw failure || new Error('The independent Syncthing peers did not converge.'); // NEW
} // NEW
for (const { protocol, handoff, inventories } of [{ protocol: 5 }, { protocol: 5, handoff: true }, { protocol: 5, inventories: true }]) test('approved protocol ' + protocol + ' peer saves through the production coordinator over native Syncthing' + (handoff ? ' and hands off' : '') + (inventories ? ' and atomically maintains private owner stock' : ''), { skip: process.env.TRELLIS_SYNCTHING_RUNTIME_TEST !== '1', timeout: 180000 }, async t => { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-peer-runtime-')), project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), addresses = new Map(); // NEW
    const services = ['coordinator', 'peer'].map(name => createSyncthingService({ capabilities: { peerProposals: true, ...(handoff || inventories ? { handoff: true, takeover: true } : {}), ...(inventories ? { communities: true, backup: true } : {}) }, userDataPath: path.join(root, name, 'profile'), documentsPath: path.join(root, name, 'documents'), binaryRoot: path.join(project, 'vendor', 'syncthing'), setStartup: async () => {}, onListening: ({ deviceId, port }) => addresses.set(deviceId, ['tcp://127.0.0.1:' + port]), deviceAddresses: id => addresses.get(id) || ['dynamic'] })); // CHANGE
    t.after(() => cleanupRuntimeServices(services, root)); const [coordinator, peer] = services; // NEW
    for (const service of services) await service.start(); // NEW
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_history_id="peer-runtime" trellis_users_json="{&quot;usersEnabled&quot;:true,&quot;users&quot;:[{&quot;id&quot;:&quot;admin&quot;,&quot;name&quot;:&quot;Admin&quot;,&quot;admin&quot;:true},{&quot;id&quot;:&quot;peer&quot;,&quot;name&quot;:&quot;Peer&quot;,&quot;email&quot;:&quot;peer@example.org&quot;,&quot;admin&quot;:true}],&quot;invites&quot;:[]}"><mxCell parent="0"/></object><object id="a" label="Initial"><mxCell vertex="1" parent="1"/></object></root></mxGraphModel>'; // NEW
    let initialXml = xml, cropRef; // CHANGE
    if (inventories) { // NEW
        const parsed = inspectDiagram(initialXml), document = parsed.document.pages[0].doc, usersCell = parsed.cells.find(cell => cell.node.hasAttribute('trellis_users_json')); // NEW
        const users = JSON.parse(usersCell.node.getAttribute('trellis_users_json')); users.users.find(user => user.id === 'admin').portableIdentityId = 'native-owner-identity'; usersCell.node.setAttribute('trellis_users_json', JSON.stringify(users)); // NEW
        const garden = document.createElement('object'), model = document.createElement('mxCell'); garden.setAttribute('id', 'seed-garden'); garden.setAttribute('garden_module', '1'); garden.setAttribute('trellis_owner_user_id', 'admin'); model.setAttribute('parent', '1'); model.setAttribute('vertex', '1'); garden.appendChild(model); // NEW
        const definitions = referenceCore.capture({ schema: { Plants: { columns: [{ name: 'plant_id', type: 'INTEGER', pk: 1 }, { name: 'plant_name', type: 'TEXT', pk: 0 }], pk: ['plant_id'], foreignKeys: [] } }, tables: { Plants: [{ plant_id: 1, plant_name: 'Basil' }] } }); // CHANGE
        cropRef = Object.keys(definitions.bindings)[0]; garden.setAttribute(referenceCore.ATTR, JSON.stringify(definitions)); // CHANGE
        users.users.find(user => user.id === 'peer').portableIdentityId = 'native-peer-identity'; usersCell.node.setAttribute('trellis_users_json', JSON.stringify(users)); // CHANGE
        for (const [id, values] of [['planting', { tiler_group: '1', plant_id: '1', plant_count: '10', sow_date: '2026-06-01', trellis_owner_user_id: 'admin' }], ['sow-task', { kanban_card: '1', linkedTo: 'planting', task_type_id: 'direct_sowing', scheduler_task_key: 'sow', start: '2026-06-01' }]]) { // CHANGE
            const node = document.createElement('object'), child = document.createElement('mxCell'); node.setAttribute('id', id); // CHANGE
            for (const [key, value] of Object.entries(values)) node.setAttribute(key, value); // CHANGE
            child.setAttribute('parent', 'seed-garden'); child.setAttribute('vertex', '1'); node.appendChild(child); document.getElementsByTagName('root')[0].appendChild(node); // CHANGE
        } // CHANGE
        document.getElementsByTagName('root')[0].appendChild(garden); initialXml = parsed.document.serialize(); // NEW
    } // NEW
    const source = path.join(root, 'Original.drawio'); await fs.writeFile(source, initialXml); coordinator.setContext(1, { diagramPath: source, diagramId: 'peer-runtime', userId: 'admin' }); // CHANGE
    const canvas = await coordinator.setupCanvas(1, { diagramPath: source, diagramId: 'peer-runtime', xml: initialXml, protocolVersion: protocol }); // CHANGE
    if (inventories) { // CHANGE
        const base = await coordinator.workspaceAction(1, { shareId: canvas.shareId }); // CHANGE
        await coordinator.workspaceAction(1, { shareId: canvas.shareId, baseRevision: base.revision, operationId: 'native-initial-owner-stock', command: { kind: 'seeds.save', items: [{ cropRef, seeds: 100, unit: 'seed', seedsPerUnit: 1 }] } }); // CHANGE
    } // CHANGE
    const invitation = await coordinator.createDeviceInvite(1, { shareId: canvas.shareId, userId: 'peer' }), joined = await peer.joinCanvas({ block: invitation.block }); // NEW
    await coordinator.requestMembership(1, { shareId: canvas.shareId, operation: 'approve', reply: joined.reply }); // NEW
    await waitForRuntime('peer replica and verified editing readiness', async () => { await coordinator.poll(); await peer.poll(); return peer.listStatus().some(status => status.shareId === canvas.shareId && !status.pending && status.editingAvailability?.available === true) && peer.isProjectReady(canvas.shareId) && await fs.stat(joined.diagramPath).then(stat => stat.isFile()).catch(() => false); }); // CHANGE: transport admission and file arrival do not prove the accepted source is ready for editing.
    peer.setContext(2, { diagramId: 'peer-runtime', diagramPath: joined.diagramPath, userId: 'peer' }); // NEW
    const baseXml = await fs.readFile(joined.diagramPath, 'utf8'), parsed = inspectDiagram(baseXml); parsed.cells.find(cell => cell.id === 'a').node.setAttribute('label', 'Remote accepted'); // NEW
    let active = false; const timer = setInterval(() => { if (!active) { active = true; coordinator.poll().catch(() => {}).finally(() => { active = false; }); } }, 100); // NEW
    try { // NEW
        const input = { shareId: canvas.shareId, kind: 'save', proposalId: 'native-peer-save', baseXml, xml: parsed.document.serialize() }; // NEW
        const result = await peer.collaborationAction(2, input); assert.equal(result.ok, true, JSON.stringify({ code: result.code, reason: result.reason, submissionStatus: result.submissionStatus })); // CHANGE
        const duplicate = await peer.collaborationAction(2, input); assert.equal(duplicate.duplicate, true); // NEW
        await eventually(async () => { await coordinator.poll(); return inspectDiagram(await fs.readFile(canvas.diagramPath, 'utf8')).cells.find(cell => cell.id === 'a').node.getAttribute('label') === 'Remote accepted'; }); // NEW
        assert.equal((await coordinator.collaborationAction(1, { shareId: canvas.shareId, kind: 'history-state' })).xml.includes('Remote accepted'), true); // NEW
        if (inventories) { // CHANGE
            for (const [id, done, expected] of [['complete', true, 90], ['reopen', false, 100]]) { // CHANGE
                const before = (await peer.collaborationAction(2, { shareId: canvas.shareId, kind: 'history-state' })).xml, edited = inspectDiagram(before), task = edited.cells.find(cell => cell.id === 'sow-task').node; // CHANGE
                task.setAttribute('workflow_state', done ? 'DONE' : 'TODO'); if (done) task.setAttribute('completed', '2026-06-01'); else task.removeAttribute('completed'); // CHANGE
                const saved = await peer.collaborationAction(2, { shareId: canvas.shareId, kind: 'save', proposalId: 'native-owner-task-' + id, baseXml: before, xml: edited.document.serialize() }); assert.equal(saved.ok, true, saved.reason); // CHANGE
                assert.equal((await peer.collaborationAction(2, { shareId: canvas.shareId, kind: 'save', proposalId: 'native-owner-task-' + id, baseXml: before, xml: edited.document.serialize() })).ok, true); // CHANGE
                await eventually(async () => (await coordinator.workspaceAction(1, { shareId: canvas.shareId })).value.seeds.items[0].seeds === expected); // CHANGE
            } // CHANGE
            assert.deepEqual((await peer.workspaceAction(2, { shareId: canvas.shareId })).value.seeds.items, [], 'An administrator reads its own workspace.'); // CHANGE
            assert.doesNotMatch((await peer.collaborationAction(2, { shareId: canvas.shareId, kind: 'history-state' })).xml, /trellis_seeds_json|trellis_owner_workspaces_json/); // CHANGE
        } // CHANGE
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
