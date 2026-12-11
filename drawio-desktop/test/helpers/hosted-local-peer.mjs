/** Qualification-only actor. The control socket is private to this container and never enters the runtime image. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import http from 'node:http'; // NEW
import { createSyncthingService } from '../../src/main/trellis-syncthing-service.js'; // NEW
import { SYNC_PROTOCOL, canonical, digest } from '../../src/main/trellis-share-protocol.js'; // NEW
import { testHomeCity } from './home-city.mjs'; // NEW
const socket = '/tmp/trellis-qualification-peer.sock', root = '/var/lib/trellis-peer'; // NEW
async function serve() { // NEW
    const peers = new Map(), addresses = new Map(); let queue = Promise.resolve(), stopping = false; // NEW
    async function create(id) { // NEW
        if (!['a', 'b', 'community'].includes(id) || peers.has(id)) throw Error('Choose a fresh qualification scope.'); // NEW
        const base = path.join(root, id), port = 24001 + ['a', 'b', 'community'].indexOf(id); await fs.mkdir(base, { recursive: true }); // NEW
        const runtime = createSyncthingService({ userDataPath: base, documentsPath: path.join(base, 'documents'), binaryRoot: path.resolve('vendor/syncthing'), listenPort: port, setStartup: async () => {}, deviceAddresses: device => addresses.get(device) || ['dynamic'], onListening: ({ deviceId }) => addresses.set(deviceId, ['tcp://peer:' + port]) }); // NEW
        const peer = { runtime, base, active: true, id }; peers.set(id, peer); await runtime.start(); // NEW
        const users = { usersEnabled: true, users: [{ id: 'alice', portableIdentityId: 'identity', name: 'Local qualification', admin: true }], invites: [] }; // NEW
        const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_history_id="local-' + id + '" trellis_users_json="' + JSON.stringify(users).replaceAll('"', '&quot;') + '"><mxCell parent="0"/></object><object id="plot" label="Local ' + id + '"><mxCell vertex="1" parent="1"/></object></root></mxGraphModel>'; // NEW
        const filename = path.join(base, 'Garden.drawio'); await fs.writeFile(filename, xml); runtime.setContext(1, { diagramPath: filename, diagramId: 'local-' + id, userId: 'alice' }); // NEW
        peer.project = await runtime.setupCanvas(1, { diagramPath: filename, diagramId: 'local-' + id, xml }); runtime.setContext(1, { diagramPath: peer.project.diagramPath, diagramId: peer.project.diagramId, userId: 'alice' }); // NEW
        if (id !== 'community') peer.request = (await runtime.collaborationAction(1, { shareId: peer.project.shareId, kind: 'coordination', operation: 'hosting-request' })).enrollment; // NEW
        else { // NEW
            await runtime.communities.command({ shareId: peer.project.shareId, identityId: 'identity', id: 'local-community-bind', kind: 'bind', data: { communityId: 'local-community' } }); // NEW
            const garden = await runtime.communities.garden({ shareId: peer.project.shareId }), anchor = { shareId: peer.project.shareId, diagramId: peer.project.diagramId, genesisCoordinatorPublicKey: garden.proof.payload.descriptor.genesisCoordinatorPublicKey || garden.proof.payload.descriptor.coordinatorPublicKey }; // NEW
            const genesis = await runtime.communities.sign({ schema: SYNC_PROTOCOL.community, id: 'local-community-genesis', communityId: 'local-community', parents: [], clock: 1, kind: 'create', actorIdentityId: 'identity', data: { name: 'Local community', description: '', homeLocation: { kind: 'city', cityId: testHomeCity.cityId, name: testHomeCity.name, region: testHomeCity.region, country: testHomeCity.country }, evidence: garden.proof, anchor } }); // NEW
            peer.entry = { id: 'local-community', genesis, genesisHash: digest(canonical(genesis)), anchor }; // NEW
            await runtime.communities.stageRegistration(peer.entry, await runtime.projectProofRepository(peer.project.shareId)); await runtime.communities.current({ entry: peer.entry, operation: 'registration' }); await runtime.communities.current({ entry: peer.entry, operation: 'read' }); // NEW
            peer.request = { version: 1, scope: { kind: 'community', id: peer.entry.id, anchor: peer.entry.genesisHash }, entry: peer.entry }; // NEW
        } // NEW
        const identity = await runtime.getTransportIdentity(); peer.request.addresses = { [identity.deviceId]: ['tcp://peer:' + port] }; return peer.request; // NEW
    } // NEW
    async function act(input) { // NEW
        if (input.operation === 'create') return create(input.id); // NEW
        const peer = peers.get(input.id); if (!peer) throw Error('Unknown qualification peer.'); const { runtime, project, entry } = peer; // NEW
        const command = fields => runtime.collaborationAction(1, { shareId: project.shareId, kind: 'coordination', ...fields }); // NEW
        if (input.operation === 'approve') { // NEW
            const hosting = input.hosting; addresses.set(hosting.offer.payload.deviceId, hosting.offer.payload.addresses); // NEW
            if (!entry) { const status = await command({ operation: 'status' }); const result = await command({ operation: 'hosting', hosting, revision: status.coordination.revision, operationId: 'local-hosting-' + input.id }); if (!result.ok) throw Error(result.reason); return (await command({ operation: 'hosting-enrollment' })).enrollment; } // NEW
            const before = await runtime.communities.current({ entry, operation: 'snapshot' }); // NEW
            const record = await runtime.communities.sign({ schema: SYNC_PROTOCOL.community, id: 'local-hosting-consent', communityId: entry.id, kind: 'coordination', clock: before.state.clock + 1, parents: before.state.heads, actorIdentityId: 'identity', evidenceHashes: [], data: { operation: 'hosting', hosting, revision: 0, at: Date.now() } }); // NEW
            await runtime.communities.current({ entry, operation: 'submit', record, evidence: [] }); const accepted = await runtime.communities.current({ entry, operation: 'snapshot' }); // NEW
            await runtime.configureMetadataChannel({ kind: 'community', id: entry.id, directory: path.join(peer.base, 'community-data', entry.id), devices: [hosting.offer.payload.deviceId, (await runtime.getTransportIdentity()).deviceId] }); // NEW
            return { ...peer.request, hosting: accepted.state.coordination.hosting }; // NEW
        } // NEW
        if (input.operation === 'stop') { peer.active = false; return runtime.stop(); } // NEW
        if (input.operation === 'start') { await runtime.start(); peer.active = true; return { ok: true }; } // NEW
        if (input.operation === 'status') { await runtime.poll(); return entry ? runtime.communities.current({ entry, operation: 'coordinationStatus' }) : (await command({ operation: 'status' })).coordination; } // NEW
        if (input.operation === 'descriptor') return runtime.libraryDescriptor(project.shareId); // NEW
        if (input.operation === 'save' && !entry) { // NEW
            if (!peer.save) { const baseXml = (await runtime.collaborationAction(1, { shareId: project.shareId, kind: 'get' })).xml; peer.save = { shareId: project.shareId, kind: 'save', proposalId: 'local-save-' + input.id, baseXml, xml: baseXml.replace('Local ' + input.id, 'Accepted Linux ' + input.id) }; if (peer.save.xml === baseXml) throw Error('Qualification edit was empty.'); } // NEW
            const result = await runtime.collaborationAction(1, peer.save); if (!result.ok) throw Error(result.reason); return { ok: result.ok, accepted: result.submissionStatus === 'accepted' || !!(result.duplicate && result.acceptedPosition), acceptedPosition: result.acceptedPosition }; // NEW
        } // NEW
        if (input.operation === 'prefer-member' && !entry) { const status = await command({ operation: 'status' }); return command({ operation: 'policy', policy: { ...status.coordination.policy, preset: 'project-first' }, revision: status.coordination.revision, operationId: 'local-preference-' + input.id }); } // NEW
        throw Error('Unsupported qualification operation.'); // NEW
    } // NEW
    const server = http.createServer((request, response) => { // NEW
        let text = ''; request.on('data', chunk => { text += chunk; if (text.length > 2 * 1024 * 1024) request.destroy(); }); request.on('end', () => { const task = queue.then(() => act(JSON.parse(text))); queue = task.catch(() => {}); task.then(value => { response.end(JSON.stringify({ ok: true, value })); }, error => { response.statusCode = 400; response.end(JSON.stringify({ ok: false, error: error.message })); }); }); // NEW
    }); // NEW
    await fs.rm(socket, { force: true }); await new Promise(resolve => server.listen(socket, resolve)); await fs.chmod(socket, 0o600); // NEW
    const timer = setInterval(() => { if (stopping) return; const task = queue.then(async () => { for (const peer of peers.values()) if (peer.active) await peer.runtime.poll(); }); queue = task.catch(error => console.error(error.message)); }, 2000); // NEW
    async function stop() { if (stopping) return; stopping = true; clearInterval(timer); server.close(); await queue; const results = await Promise.all([...peers.values()].map(peer => peer.runtime.stop())); if (results.some(result => result.ok !== true)) process.exitCode = 1; await fs.rm(socket, { force: true }); } // NEW
    process.once('SIGTERM', () => void stop()); process.once('SIGINT', () => void stop()); // NEW
} // NEW
if (process.argv[2] === 'serve') await serve(); // NEW
else if (process.argv[2] === 'call') { // NEW
    const chunks = []; for await (const chunk of process.stdin) chunks.push(chunk); const body = Buffer.concat(chunks); // NEW
    const value = await new Promise((resolve, reject) => { const request = http.request({ socketPath: socket, path: '/', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': body.length } }, response => { let text = ''; response.on('data', chunk => { text += chunk; }); response.on('end', () => { try { const result = JSON.parse(text); result.ok ? resolve(result.value) : reject(Error(result.error)); } catch (error) { reject(error); } }); }); request.on('error', reject); request.setTimeout(90000, () => request.destroy(Error('Peer operation timed out.'))); request.end(body); }); // NEW
    console.log(JSON.stringify(value)); // NEW
} else throw Error('Choose serve or call.'); // NEW
