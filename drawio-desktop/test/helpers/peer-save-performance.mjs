import { previewReviews } from '../../src/main/trellis-change-reviews.js'; // CHANGE
import { createCurrentStateStore } from '../../src/main/trellis-current-state.js'; // CHANGE
/** Actual Syncthing profiles and production services; only endpoint history is constructed before measurement. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import assert from 'node:assert/strict'; // NEW
import { fileURLToPath } from 'node:url'; // NEW
import { createSyncthingService, writeAtomic, writeImmutable } from '../../src/main/trellis-syncthing-service.js'; // NEW
import { inspectDiagram, SYNCTHING_VERSION } from '../../src/main/trellis-share-protocol.js'; // NEW
import { diffObjects } from '../../src/main/trellis-collaboration-protocol.js'; // NEW
import { cleanupRuntimeServices, loopbackPeer } from './runtime-lifecycle.mjs'; // NEW

async function eventually(check, timeout = 60000) { // NEW
    const deadline = performance.now() + timeout; let last; // NEW
    while (performance.now() < deadline) { try { if (await check()) return; } catch (error) { last = error; } await new Promise(resolve => setTimeout(resolve, 100)); } // NEW
    throw last || new Error('Native peer benchmark did not converge.'); // NEW
} // NEW
/** Populate valid signed history and a covering checkpoint before the production services reopen it. */ // NEW
async function seed(canvas, profile, edits) { // CHANGE
    if (!edits) return; const keys = JSON.parse(await fs.readFile(path.join(profile, 'trellis-sharing/signing-key.json'), 'utf8')); // CHANGE
    const store = createCurrentStateStore({ canvas, profile, keys, deviceId: canvas.coordinatorDeviceId, writeAtomic, writeImmutable }); // CHANGE
    let state = await store.read(); // CHANGE
    for (let index = 0; index < edits; index++) { // CHANGE
        const next = state.xml.replace(/label="(?:Initial|History[01])"/, 'label="History' + (index % 2) + '"'), delta = diffObjects(state.xml, next); // CHANGE
        await store.append({ userId: 'admin', sessionId: 'history' }, 'save', { id: 'historical-' + index, ...delta }); state = await store.read(); // CHANGE
        if ((index + 1) % 100 === 0 || index === edits - 1) { const reviewIds = state.changeReviews.entries.filter(entry => entry.status === 'pending').map(entry => entry.id), preview = previewReviews(state, 'admin', { reviewIds }, Date.now()); await store.append({ userId: 'admin', sessionId: 'history' }, 'change-review', { id: 'historical-review-' + index, action: 'keep', reason: '', reviewIds, token: preview.token }); state = await store.read(); } // CHANGE
        if ((index + 1) % 1000 === 0) console.log('PEER_SEED_ACCEPTED', index + 1); // CHANGE
    } // CHANGE
    await store.checkpoint(); await writeAtomic(canvas.diagramPath, state.xml); // CHANGE: native peers reopen authentic accepted history, receipts and review evidence.
} // CHANGE
export async function runPeerWorkload({ project, sourceRoot, edits, sampleCount = 5, development = false, output }) { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-peer-performance-')), addresses = new Map(), phases = [], timeline = [], services = [], audit = { archiveScans: 0, historicalRecordsRead: 0 }; // NEW
    const result = { complete: false, accepted: false, pilot: development, sampleCount, statistic: 'slowest-three-mean', gardenProtocol: 6, recordCount: edits, sourceRoot, transport: 'syncthing', loopbackProtocol: process.env.TRELLIS_TEST_LOOPBACK_PROTOCOL || 'quic', isolatedProfiles: true, clock: 'sender-monotonic', coordinatorExecutionClock: 'real', historyIndependent: false, archiveAudit: audit, samples: [], coordinatorExecutionSamples: [], receipts: [], cleanup: { confirmed: false }, environment: { platform: process.platform, arch: process.arch, cpu: os.cpus()[0]?.model, memoryBytes: os.totalmem(), node: process.version, syncthingVersion: SYNCTHING_VERSION, network: 'isolated loopback ' + (process.env.TRELLIS_TEST_LOOPBACK_PROTOCOL || 'quic').toUpperCase() + '; real Syncthing daemons' } }; // NEW
    const original = Object.fromEntries(['readFile', 'open', 'readdir', 'opendir'].map(method => [method, fs[method]])); let guarded = false, folderPath, peerFolderPath, coveredSequence = 0; // NEW
    try { // NEW
        for (const name of ['coordinator', 'peer']) services.push(createSyncthingService({ ...(development ? { capabilities: { peerProposals: true, handoff: true, takeover: true, communities: true, backup: true } } : {}), userDataPath: path.join(root, name, 'profile'), documentsPath: path.join(root, name, 'documents'), binaryRoot: path.join(project, 'vendor/syncthing'), setStartup: async () => {}, ...loopbackPeer(addresses), onCollaborationTiming: value => { if (name === 'coordinator') phases.push(value); if (value.phase.startsWith('peer ')) timeline.push({ ...value, device: name, observedAtMs: performance.now() }); } })); // NEW
        const [coordinator, peer] = services; await coordinator.start(); // NEW
        const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_history_id="peer-performance" trellis_users_json="{&quot;usersEnabled&quot;:true,&quot;users&quot;:[{&quot;id&quot;:&quot;admin&quot;,&quot;admin&quot;:true},{&quot;id&quot;:&quot;peer&quot;,&quot;email&quot;:&quot;peer@example.org&quot;,&quot;admin&quot;:true}],&quot;invites&quot;:[]}"><mxCell parent="0"/></object><object id="a" label="Initial"><mxCell vertex="1" parent="1"/></object></root></mxGraphModel>'; // NEW
        const source = path.join(root, 'Original.drawio'); await fs.writeFile(source, xml); coordinator.setContext(1, { diagramPath: source, diagramId: 'peer-performance', userId: 'admin' }); // NEW
        const canvas = await coordinator.setupCanvas(1, { diagramPath: source, diagramId: 'peer-performance', xml, protocolVersion: 6 }); folderPath = canvas.folderPath; // NEW
        await coordinator.collaborationAction(1, { shareId: canvas.shareId, kind: 'history-state' }); // NEW
        // setupCanvas returns a renderer summary. The signed history seed needs the current device roster too.
        const seedCanvas = edits ? { ...canvas, ...await coordinator.libraryDescriptor(canvas.shareId) } : canvas;
        await coordinator.stop(); await seed(seedCanvas, path.join(root, 'coordinator/profile'), edits); // CHANGE
        if (edits) { const epoch = JSON.parse(await fs.readFile(path.join(folderPath, '.trellis/collaboration-v6/heads', canvas.coordinatorDeviceId + '.json'), 'utf8')).payload.epoch, archived = path.resolve(folderPath, '.trellis/collaboration-v6/epochs', epoch), retained = path.resolve(root, 'unavailable-history'); assert.ok(archived.startsWith(path.resolve(root) + path.sep) && retained.startsWith(path.resolve(root) + path.sep)); await fs.rename(archived, retained); } // CHANGE: covered archives are genuinely unavailable to both ordinary save paths. // NEW
        // A fresh service instance reads the covering checkpoint; no resident state can bypass seed verification. // NEW
        services[0] = createSyncthingService({ ...(development ? { capabilities: { peerProposals: true, handoff: true, takeover: true, communities: true, backup: true } } : {}), userDataPath: path.join(root, 'coordinator/profile'), documentsPath: path.join(root, 'coordinator/documents'), binaryRoot: path.join(project, 'vendor/syncthing'), setStartup: async () => {}, ...loopbackPeer(addresses), onCollaborationTiming: value => { phases.push(value); if (value.phase.startsWith('peer ')) timeline.push({ ...value, device: 'coordinator', observedAtMs: performance.now() }); } }); // NEW
        const owner = services[0]; await owner.start(); owner.setContext(1, { diagramPath: canvas.diagramPath, diagramId: 'peer-performance', userId: 'admin' }); await owner.collaborationAction(1, { shareId: canvas.shareId, kind: 'get' }); await peer.start(); // NEW
        const invitation = await owner.createDeviceInvite(1, { shareId: canvas.shareId, userId: 'peer' }), joined = await peer.joinCanvas({ block: invitation.block }); await owner.requestMembership(1, { shareId: canvas.shareId, operation: 'approve', reply: joined.reply }); peerFolderPath = path.dirname(joined.diagramPath); // NEW
        await eventually(async () => { await owner.poll(); await peer.poll(); return peer.listStatus().some(status => status.shareId === canvas.shareId && !status.pending && status.editingAvailability?.available === true) && peer.isProjectReady(canvas.shareId) && await fs.stat(joined.diagramPath).then(stat => stat.isFile()).catch(() => false); }); // NEW
        peer.setContext(2, { diagramId: 'peer-performance', diagramPath: joined.diagramPath, userId: 'peer' }); coveredSequence = JSON.parse(await fs.readFile(path.join(folderPath, '.trellis/collaboration-v6/heads', canvas.coordinatorDeviceId + '.json'), 'utf8')).payload.sequence; // NEW
        // Verify the coordinator's signed head and indexed receipts with a separate reader.
        // Prime it before the guard so that it only consumes new decisions during sampling.
        const peerId = peer.memberConnections().deviceId;
        const verifier = createCurrentStateStore({
            canvas: { ...canvas, ...await owner.libraryDescriptor(canvas.shareId), localDeviceId: peerId },
            profile: path.join(root, 'receipt-verification'), deviceId: peerId, writeAtomic, writeImmutable,
            keys: JSON.parse(await fs.readFile(path.join(root, 'peer/profile/trellis-sharing/signing-key.json'), 'utf8'))
        });
        await verifier.read();
        for (const method of Object.keys(original)) fs[method] = async function (filename, ...args) { // NEW
            if (guarded && typeof filename === 'string' && [folderPath, peerFolderPath].some(folder => path.resolve(filename).startsWith(path.resolve(folder) + path.sep))) { const guardedFolder = [folderPath, peerFolderPath].find(folder => path.resolve(filename).startsWith(path.resolve(folder) + path.sep)), relative = path.relative(guardedFolder, filename).replaceAll('\\', '/'), historical = /^\.trellis\/collaboration-v6\/epochs\/[^/]+\/(\d+)\.json$/.exec(relative); // NEW
                if (['readdir', 'opendir'].includes(method) && /^\.trellis\/(?:collaboration-v6\/epochs|membership|requests|acknowledgements)(?:\/|$)/.test(relative)) { audit.archiveScans++; throw Error('Peer benchmark attempted an archive scan.'); } // NEW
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
                const verified = await verifier.read(), receipt = await verifier.receipt(id);
                assert.equal(receipt?.id, id);
                assert.equal(receipt.proposal.payload.deviceId, peerId);
                assert.equal(receipt.sequence, verified.sequence);
                assert.equal(receipt.commitHash, verified.headHash);
                result.receipts.push({ id, sequence: receipt.sequence, hash: receipt.commitHash, verified: true });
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
