/** Actual Syncthing profiles and production services; only endpoint history is constructed before measurement. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import assert from 'node:assert/strict'; // NEW
import { fileURLToPath } from 'node:url'; // NEW
import { createSyncthingService, writeAtomic, writeImmutable } from '../../src/main/trellis-syncthing-service.js'; // NEW
import { inspectDiagram, signRecord, canonical, digest, SYNCTHING_VERSION } from '../../src/main/trellis-share-protocol.js'; // NEW
import { projectAuthority } from '../../src/main/trellis-coordinator-policy.js'; // CHANGE
import { diffObjects, objects } from '../../src/main/trellis-collaboration-protocol.js'; // NEW
import { cleanupRuntimeServices } from './runtime-lifecycle.mjs'; // NEW

async function eventually(check, timeout = 60000) { // NEW
    const deadline = performance.now() + timeout; let last; // NEW
    while (performance.now() < deadline) { try { if (await check()) return; } catch (error) { last = error; } await new Promise(resolve => setTimeout(resolve, 100)); } // NEW
    throw last || new Error('Native peer benchmark did not converge.'); // NEW
} // NEW
/** Populate valid signed history and a covering checkpoint before the production services reopen it. */ // NEW
async function seed(canvas, profile, edits) { // NEW
    if (!edits) return; const keys = JSON.parse(await fs.readFile(path.join(profile, 'trellis-sharing/signing-key.json'), 'utf8')), directory = path.join(canvas.folderPath, '.trellis/collaboration-v5'); // NEW
    const headPath = path.join(directory, 'heads', canvas.coordinatorDeviceId + '.json'), head = JSON.parse(await fs.readFile(headPath, 'utf8')).payload; // NEW
    const cp = JSON.parse(await fs.readFile(path.join(directory, 'checkpoints', head.checkpointId + '.json'), 'utf8')).payload, initial = cp.state, key = '["","a"]'; // NEW
    assert.equal(head.checkpointSequence, head.sequence); let xml = initial.xml, previous = initial.headHash, last; // NEW
    for (let index = 0; index < edits; index++) { // NEW
        const next = xml.replace(/label="(?:Initial|History[01])"/, 'label="History' + (index % 2) + '"'), delta = diffObjects(xml, next), at = Date.now(); // NEW
        const proposal = signRecord({ schema: 5, shareId: canvas.shareId, diagramId: canvas.diagramId, id: 'historical-' + index, deviceId: canvas.coordinatorDeviceId, userId: 'admin', sessionId: 'history', kind: 'save', at, ...delta }, keys.privateKey); // NEW
        const sequence = initial.sequence + index + 1, record = signRecord({ schema: 5, shareId: canvas.shareId, diagramId: canvas.diagramId, kind: 'commit', epoch: initial.epoch, sequence, previous, acceptedAt: at, proposal, contentHash: digest(next) }, keys.privateKey); // NEW
        await writeImmutable(path.join(directory, 'epochs', initial.epoch, String(sequence).padStart(12, '0') + '.json'), record); previous = digest(canonical(record)); xml = next; last = proposal.payload; // NEW
    } // NEW
    const state = { ...initial, xml, sequence: initial.sequence + edits, headHash: previous, lastEditId: last.id, objectVersions: { ...initial.objectVersions, [key]: { version: initial.sequence + edits, hash: objects(xml).get(key).hash } }, attribution: { [key]: { id: last.id, kind: 'edit', userId: 'admin', deviceId: canvas.coordinatorDeviceId, at: last.at, key, hash: objects(xml).get(key).hash, targets: last.targets } } }; // NEW
    const checkpoint = signRecord({ ...cp, state }, keys.privateKey), checkpointId = digest(canonical(checkpoint)); await writeImmutable(path.join(directory, 'checkpoints', checkpointId + '.json'), checkpoint); // NEW
    const authority = projectAuthority({ ...canvas, members: cp.members, membershipVersion: cp.membershipVersion }, state, checkpointId, canvas.coordinatorDeviceId, keys.privateKey), authorityId = digest(canonical(authority)); // CHANGE
    await writeImmutable(path.join(directory, 'authority', authorityId + '.json'), authority); // CHANGE
    await writeAtomic(headPath, JSON.stringify(signRecord({ ...head, sequence: state.sequence, hash: state.headHash, checkpointId, checkpointSequence: state.sequence, authorityId }, keys.privateKey))); // CHANGE
} // NEW
export async function runPeerWorkload({ project, sourceRoot, edits, sampleCount = 5, development = false, output }) { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-peer-performance-')), addresses = new Map(), phases = [], timeline = [], services = [], audit = { archiveScans: 0, historicalRecordsRead: 0 }; // NEW
    const result = { complete: false, accepted: false, pilot: development, sampleCount, statistic: 'slowest-three-mean', gardenProtocol: 5, recordCount: edits, sourceRoot, transport: 'syncthing', isolatedProfiles: true, clock: 'sender-monotonic', coordinatorExecutionClock: 'real', historyIndependent: false, archiveAudit: audit, samples: [], coordinatorExecutionSamples: [], receipts: [], cleanup: { confirmed: false }, environment: { platform: process.platform, arch: process.arch, cpu: os.cpus()[0]?.model, memoryBytes: os.totalmem(), node: process.version, syncthingVersion: SYNCTHING_VERSION, network: 'isolated loopback TCP; real Syncthing daemons' } }; // NEW
    const original = Object.fromEntries(['readFile', 'open', 'readdir', 'opendir'].map(method => [method, fs[method]])); let guarded = false, folderPath, peerFolderPath, coveredSequence = 0; // NEW
    try { // NEW
        for (const name of ['coordinator', 'peer']) services.push(createSyncthingService({ ...(development ? { capabilities: { peerProposals: true, handoff: true, takeover: true, communities: true, backup: true } } : {}), userDataPath: path.join(root, name, 'profile'), documentsPath: path.join(root, name, 'documents'), binaryRoot: path.join(project, 'vendor/syncthing'), setStartup: async () => {}, onListening: ({ deviceId, port }) => addresses.set(deviceId, ['tcp://127.0.0.1:' + port]), deviceAddresses: id => addresses.get(id) || ['dynamic'], onCollaborationTiming: value => { if (name === 'coordinator') phases.push(value); if (value.phase.startsWith('peer ')) timeline.push({ ...value, device: name, observedAtMs: performance.now() }); } })); // NEW
        const [coordinator, peer] = services; await coordinator.start(); // NEW
        const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_history_id="peer-performance" trellis_users_json="{&quot;usersEnabled&quot;:true,&quot;users&quot;:[{&quot;id&quot;:&quot;admin&quot;,&quot;admin&quot;:true},{&quot;id&quot;:&quot;peer&quot;,&quot;email&quot;:&quot;peer@example.org&quot;,&quot;admin&quot;:true}],&quot;invites&quot;:[]}"><mxCell parent="0"/></object><object id="a" label="Initial"><mxCell vertex="1" parent="1"/></object></root></mxGraphModel>'; // NEW
        const source = path.join(root, 'Original.drawio'); await fs.writeFile(source, xml); coordinator.setContext(1, { diagramPath: source, diagramId: 'peer-performance', userId: 'admin' }); // NEW
        const canvas = await coordinator.setupCanvas(1, { diagramPath: source, diagramId: 'peer-performance', xml, protocolVersion: 5 }); folderPath = canvas.folderPath; // NEW
        await coordinator.collaborationAction(1, { shareId: canvas.shareId, kind: 'history-state' }); // NEW
        await coordinator.stop(); await seed(canvas, path.join(root, 'coordinator/profile'), edits); // CHANGE
        if (edits) { const epoch = JSON.parse(await fs.readFile(path.join(folderPath, '.trellis/collaboration-v5/heads', canvas.coordinatorDeviceId + '.json'), 'utf8')).payload.epoch, archived = path.resolve(folderPath, '.trellis/collaboration-v5/epochs', epoch), retained = path.resolve(root, 'unavailable-history'); assert.ok(archived.startsWith(path.resolve(root) + path.sep) && retained.startsWith(path.resolve(root) + path.sep)); await fs.rename(archived, retained); } // CHANGE: covered archives are genuinely unavailable to both ordinary save paths. // NEW
        // A fresh service instance reads the covering checkpoint; no resident state can bypass seed verification. // NEW
        services[0] = createSyncthingService({ ...(development ? { capabilities: { peerProposals: true, handoff: true, takeover: true, communities: true, backup: true } } : {}), userDataPath: path.join(root, 'coordinator/profile'), documentsPath: path.join(root, 'coordinator/documents'), binaryRoot: path.join(project, 'vendor/syncthing'), setStartup: async () => {}, onListening: ({ deviceId, port }) => addresses.set(deviceId, ['tcp://127.0.0.1:' + port]), deviceAddresses: id => addresses.get(id) || ['dynamic'], onCollaborationTiming: value => { phases.push(value); if (value.phase.startsWith('peer ')) timeline.push({ ...value, device: 'coordinator', observedAtMs: performance.now() }); } }); // NEW
        const owner = services[0]; await owner.start(); owner.setContext(1, { diagramPath: canvas.diagramPath, diagramId: 'peer-performance', userId: 'admin' }); await owner.collaborationAction(1, { shareId: canvas.shareId, kind: 'get' }); await peer.start(); // NEW
        const invitation = await owner.createDeviceInvite(1, { shareId: canvas.shareId, userId: 'peer' }), joined = await peer.joinCanvas({ block: invitation.block }); await owner.requestMembership(1, { shareId: canvas.shareId, operation: 'approve', reply: joined.reply }); peerFolderPath = path.dirname(joined.diagramPath); // NEW
        await eventually(async () => { await owner.poll(); await peer.poll(); return peer.listStatus().some(status => status.shareId === canvas.shareId && !status.pending) && await fs.stat(joined.diagramPath).then(stat => stat.isFile()).catch(() => false); }); // NEW
        peer.setContext(2, { diagramId: 'peer-performance', diagramPath: joined.diagramPath, userId: 'peer' }); coveredSequence = edits; // NEW
        for (const method of Object.keys(original)) fs[method] = async function (filename, ...args) { // NEW
            if (guarded && typeof filename === 'string' && [folderPath, peerFolderPath].some(folder => path.resolve(filename).startsWith(path.resolve(folder) + path.sep))) { const guardedFolder = [folderPath, peerFolderPath].find(folder => path.resolve(filename).startsWith(path.resolve(folder) + path.sep)), relative = path.relative(guardedFolder, filename).replaceAll('\\', '/'), historical = /^\.trellis\/collaboration-v5\/epochs\/[^/]+\/(\d+)\.json$/.exec(relative); // NEW
                if (['readdir', 'opendir'].includes(method) && /^\.trellis\/(?:collaboration-v5\/epochs|membership|requests|acknowledgements)(?:\/|$)/.test(relative)) { audit.archiveScans++; throw Error('Peer benchmark attempted an archive scan.'); } // NEW
                if (['readFile', 'open'].includes(method) && historical && Number(historical[1]) <= coveredSequence) { audit.historicalRecordsRead++; throw Error('Peer benchmark attempted covered arbitration replay.'); } // NEW
            } return original[method].call(this, filename, ...args); // NEW
        }; guarded = true; // NEW
        let active = false; const timer = setInterval(() => { if (!active) { active = true; owner.poll().catch(() => {}).finally(() => { active = false; }); } }, 50); // NEW
        try { // NEW
            for (let index = 0; index < sampleCount; index++) { // NEW
                const baseXml = await fs.readFile(joined.diagramPath, 'utf8'), parsed = inspectDiagram(baseXml); parsed.cells.find(cell => cell.id === 'a').node.setAttribute('label', 'Peer sample ' + index); // NEW
                const id = 'measured-' + index, startPhase = phases.length, started = performance.now(), accepted = await peer.collaborationAction(2, { shareId: canvas.shareId, kind: 'save', proposalId: id, baseXml, xml: parsed.document.serialize() }); // NEW
                result.phases = timeline; result.samples.push(performance.now() - started); assert.equal(accepted.ok, true, accepted.reason); // NEW
                const executions = phases.slice(startPhase).filter(value => value.phase === 'queue' && value.kind === 'refresh'); assert.ok(executions.length, 'Coordinator execution timing is required.'); result.coordinatorExecutionSamples.push(Math.max(...executions.map(value => value.durationMs))); // NEW
                const current = await owner.collaborationAction(1, { shareId: canvas.shareId, kind: 'history-state' }); assert.ok(current.xml.includes('Peer sample ' + index)); // NEW
                const headPath = path.join(folderPath, '.trellis/collaboration-v5/heads', canvas.coordinatorDeviceId + '.json'), head = JSON.parse(await fs.readFile(headPath, 'utf8')).payload; // NEW
                const receipt = JSON.parse(await fs.readFile(path.join(folderPath, '.trellis/collaboration-v5/receipts', head.epoch, id + '.json'), 'utf8')); // NEW
                assert.equal(receipt.payload.id, id); assert.equal(receipt.payload.proposal.payload.deviceId, peer.memberConnections().deviceId); result.receipts.push({ id, sequence: receipt.payload.sequence, hash: receipt.payload.commitHash, verified: true }); // NEW
                if (output) await fs.writeFile(output, JSON.stringify(result, null, 2)); // NEW
            } // NEW
        } finally { clearInterval(timer); while (active) await new Promise(resolve => setTimeout(resolve, 10)); } // NEW
        result.historyIndependent = audit.archiveScans === 0 && audit.historicalRecordsRead === 0; result.complete = result.samples.length === sampleCount; // NEW
        const mean = samples => { const slowest = samples.slice().sort((a, b) => b - a).slice(0, 3); return slowest.reduce((sum, value) => sum + value, 0) / slowest.length; }; // CHANGE
        result.slowestThreeMeanMs = mean(result.samples); result.coordinatorSlowestThreeMeanMs = mean(result.coordinatorExecutionSamples); // CHANGE
        result.accepted = !development && sampleCount === 5 && result.complete && result.historyIndependent && result.slowestThreeMeanMs <= 10000 && result.coordinatorSlowestThreeMeanMs <= 5000; // CHANGE
    } catch (error) { result.error = error.stack || error.message; result.diagnostics = services.map(service => service.listStatus()); result.retainedProfile = root; } // NEW
    finally { guarded = false; for (const method of Object.keys(original)) fs[method] = original[method]; try { if (result.error) { const stopped = await Promise.allSettled(services.map(service => service.stop())); if (stopped.some(value => value.status === 'rejected')) throw Error('An owned daemon did not confirm shutdown.'); } else await cleanupRuntimeServices(services, root); result.cleanup.confirmed = true; } catch (error) { result.accepted = false; result.cleanup.error = error.message; } if (output) await fs.writeFile(output, JSON.stringify(result, null, 2)); } // NEW
    return result; // NEW
} // NEW
if (process.argv[1] === fileURLToPath(import.meta.url)) { const [project, sourceRoot, output, edits, mode] = process.argv.slice(2); const result = await runPeerWorkload({ project, sourceRoot, output, edits: Number(edits), development: mode === 'development', sampleCount: mode === 'development' ? 1 : 5 }); if (!result.complete || result.error || !result.cleanup.confirmed || mode !== 'development' && !result.accepted) process.exitCode = 1; console.log(JSON.stringify({ complete: result.complete, accepted: result.accepted, error: result.error, samples: result.samples })); } // NEW
