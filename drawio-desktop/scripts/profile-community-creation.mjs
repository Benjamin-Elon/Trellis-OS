import { testHomeCity } from '../test/helpers/home-city.mjs'; // CHANGE
/** Opt-in measurements against real native services and bundled Syncthing in owned temporary profiles. */ // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import { spawn } from 'node:child_process'; // NEW
import { fileURLToPath } from 'node:url'; // NEW
import assert from 'node:assert/strict'; // NEW
import { createIdentityService } from '../src/main/trellis-identity-service.js'; // NEW
import { createGardenLibraryService } from '../src/main/trellis-garden-library-service.js'; // NEW
import { createSyncthingService, writeImmutable } from '../src/main/trellis-syncthing-service.js'; // NEW
import { referenceCore } from '../src/main/trellis-reference-database.js'; // NEW
import { createReferenceSnapshots } from '../src/main/trellis-reference-snapshots.js'; // NEW
import { createGardenCommunityService } from '../src/main/trellis-garden-community-service.js'; // NEW
import { inspectDiagram } from '../src/main/trellis-share-protocol.js'; // NEW
import { cleanupRuntimeServices, waitForRuntime, runtimeOperation } from '../test/helpers/runtime-lifecycle.mjs'; // NEW

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'); // NEW
const homeLocation = { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }; // CHANGE // NEW
if (process.env.TRELLIS_PROFILE_COMMUNITY_CREATION !== '1') throw new Error('Set TRELLIS_PROFILE_COMMUNITY_CREATION=1 to run this isolated native benchmark.'); // NEW
const output = path.join(project, '.test-artifacts', 'community-creation-profile', String(Date.now())); // NEW
/** Hash native implementation and shared browser modules, including additions and removals. */ // NEW
async function fingerprint() { // NEW
    const main = await fs.readdir(path.join(project, 'src/main')), shared = await fs.readdir(path.join(project, 'drawio/src/main/webapp/js')); // NEW
    const files = [...main.filter(name => /\.(?:js|mjs|cjs)$/.test(name)).map(name => 'src/main/' + name), ...shared.filter(name => /^trellis-.*\.js$/.test(name)).map(name => 'drawio/src/main/webapp/js/' + name), 'scripts/profile-community-creation.mjs', 'test/helpers/community-creation-production.cjs', 'drawio/src/main/webapp/styles/trellis-splash.css', 'drawio/src/main/webapp/index.html'].sort(); // NEW
    return Object.fromEntries(await Promise.all(files.map(async file => [file, crypto.createHash('sha256').update(await fs.readFile(path.join(project, file))).digest('hex')]))); // NEW
} // NEW
const sourceHashes = await fingerprint(); // NEW
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-community-profile-')), services = [], addresses = new Map(), rows = [], attempts = [], batches = []; // NEW
await fs.mkdir(output, { recursive: true }); // NEW
await fs.writeFile(path.join(output, 'raw.json'), JSON.stringify({ sourceHashes, node: process.version, rows }, null, 2)); // NEW: retain the attempted baseline even if native startup fails before the first sample.
let closed = false, completed = false, activeAttempt; // NEW
/** Reconstructing these objects discards JS caches while retaining exactly the same signed profile. */ // NEW
function client(base, samples = []) { // NEW
    const attempt = activeAttempt; // NEW: a timed-out attempt cannot resurrect a daemon during a retry.
    const transports = new Map(); // NEW
    const transportFactory = async (identityId, profileRoot) => { // NEW
        if (closed) throw new Error('Profile fixture has closed.'); // NEW
        if (!transports.has(identityId)) { // NEW
            const daemon = createSyncthingService({ profilePath: path.join(profileRoot, 'transport'), userDataPath: profileRoot, documentsPath: base, canvasesRoot: path.join(base, 'gardens', identityId), binaryRoot: path.join(project, 'vendor', 'syncthing'), setStartup: async () => {}, canStart: () => !closed && attempt.active, spawn(...args) { const child = spawn(...args); attempt.children.push(child); child.once('exit', (code, signal) => console.log('PROFILE_CHILD_EXIT:', JSON.stringify({ pid: child.pid, code, signal }))); return child; }, onLifecycle: sample => console.log('PROFILE_LIFECYCLE:', JSON.stringify(sample)), onListening: ({ deviceId, port }) => addresses.set(deviceId, ['tcp://127.0.0.1:' + port]), deviceAddresses: deviceId => addresses.get(deviceId) || ['dynamic'] }); // CHANGE
            transports.set(identityId, daemon); services.push(daemon); // NEW
        } // NEW
        return transports.get(identityId); // NEW
    }; // NEW
    const identities = createIdentityService({ listCities: async () => [testHomeCity], root: path.join(base, 'identities'), transportFactory, adoptTransport: async () => {}, protectPending: text => text, unprotectPending: text => text }); // NEW
    const library = createGardenLibraryService({ identities, legacyService: () => transportFactory('legacy', path.join(base, 'legacy')) }); // NEW
    const communities = createGardenCommunityService({ identities, library, onCreationTiming: sample => samples.push(sample) }); // NEW
    return { identities, library, communities, transports, samples }; // NEW
} // NEW
/** The same accepted module save used by native community runtime fixtures; UI setup is measured separately. */ // NEW
async function garden(peer, name) { // NEW
    const created = await peer.library.create({ name }), daemon = await peer.identities.transport(peer.identities.session().identityId); // NEW
    const references = await createReferenceSnapshots({ canvas: { folderPath: path.dirname(created.path) }, writeImmutable }).publish(referenceCore.newStore({})); // NEW
    await edit(peer, created, state => { // NEW
        const doc = state.document.pages[0].doc, node = doc.createElement('object'), cell = doc.createElement('mxCell'); // NEW
        node.setAttribute('id', 'profile-garden'); node.setAttribute('garden_module', '1'); node.setAttribute('trellis_owner_user_id', created.entry.workerId); node.setAttribute('label', name); // NEW
        node.setAttribute(referenceCore.ATTR, JSON.stringify(references)); // NEW
        cell.setAttribute('parent', '1'); cell.setAttribute('vertex', '1'); node.appendChild(cell); doc.getElementsByTagName('root')[0].appendChild(node); // NEW
    }); // NEW
    await peer.library.completeStarter({ path: created.path }); return { ...created, daemon }; // NEW
} // NEW
async function edit(peer, created, mutate) { // NEW
    const xml = await fs.readFile(created.path, 'utf8'), state = inspectDiagram(xml), daemon = await peer.identities.transport(peer.identities.session().identityId); mutate(state); // NEW
    for (const cell of state.cells) if (cell.node.hasAttribute('trellis_users_json')) cell.node.setAttribute('trellis_users_json', JSON.stringify(state.store)); // NEW
    daemon.setContext('profile', { diagramPath: created.path, diagramId: created.entry.diagramId, userId: created.entry.workerId }); // NEW
    const saved = await daemon.collaborationAction('profile', { shareId: created.entry.shareId, kind: 'save', baseXml: xml, xml: state.document.serialize(), usersPolicyAction: true }); assert.equal(saved.ok, true, saved.reason); // NEW
    await daemon.collaborationAction('profile', { shareId: created.entry.shareId, kind: 'release' }); // NEW
} // NEW
async function persist() { await fs.writeFile(path.join(output, 'raw.json'), JSON.stringify({ sourceHashes, node: process.version, methodology: 'Real daemon, isolated single-garden profiles. Cold: reconstructed services and restarted daemon. Warm: explicit library/proof preload on the same data shape. OS disk caches are not flushed. UI Settings time is excluded from this native fixture.', rows, attempts, batches }, null, 2)); } // NEW
/** Keep distributions and nested diagnostic spans separate; summing parent and child spans double-counts work. */ // NEW
function summarize() { // NEW
    const distribution = values => { const sorted = values.filter(Number.isFinite).sort((a, b) => a - b), middle = Math.floor(sorted.length / 2); return sorted.length ? { count: sorted.length, median: sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2, min: sorted[0], max: sorted.at(-1) } : null; }; // NEW
    const groups = new Map(); // NEW
    for (const row of rows.filter(row => batches[row.batch]?.stable)) { const key = row.scenario + ':' + (row.temperature || (row.available ? 'available' : 'unavailable')); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(row); } // CHANGE
    return Object.fromEntries([...groups].map(([key, samples]) => { // NEW
        const phases = [...new Set(samples.flatMap(row => row.timing?.spans.map(span => span.phase) || []))]; // NEW
        return [key, { returnedMs: distribution(samples.map(row => row.returnedMs)), runtimeMs: distribution(samples.map(row => row.runtimeMs)), gardenMs: distribution(samples.map(row => row.gardenMs)), backendMs: distribution(samples.map(row => row.timing?.milliseconds)), outcomeListMs: distribution(samples.map(row => row.outcomeListMs)), phases: Object.fromEntries(phases.map(phase => [phase, distribution(samples.map(row => row.timing.spans.filter(span => span.phase === phase).reduce((sum, span) => sum + span.milliseconds, 0)))])) }]; // NEW
    })); // NEW
} // NEW
async function local(scenario, temperature, trial, attempt) { // CHANGE
    console.log('CREATION_PROFILE_START:', JSON.stringify({ scenario, temperature, trial })); // NEW
    const base = path.join(root, scenario + '-' + temperature + '-' + trial + '-' + attempt); let peer = client(base); // CHANGE
    await runtimeOperation('profile identity and native startup', () => peer.identities.create({ homeCityId: testHomeCity.cityId, username: 'Profile', password: 'isolated-profile-password' })); const identityId = peer.identities.session().identityId; // NEW
    let target = scenario === 'existing' ? await garden(peer, 'Profile garden') : null; // NEW
    for (const daemon of peer.transports.values()) await daemon.stop(); // NEW
    peer = client(base); await peer.identities.unlock({ identityId, password: 'isolated-profile-password' }); // NEW
    const runtimeStarted = performance.now(), daemon = await peer.identities.transport(identityId); await daemon.start(); const runtimeMs = performance.now() - runtimeStarted; // NEW
    if (temperature === 'warm') { await peer.library.list(); if (target) await daemon.communities.garden({ shareId: target.entry.shareId, identityId }); } // NEW
    const started = performance.now(); let gardenMs = 0; // NEW
    if (!target) { target = await garden(peer, 'Profile garden'); gardenMs = performance.now() - started; } // NEW
    const result = await peer.communities.create({ diagramId: target.entry.diagramId, name: 'Profile community', homeLocation }); assert.equal(result.status, 'completed'); // NEW
    const returnedMs = performance.now() - started, listStarted = performance.now(), listed = await peer.communities.list(); assert.equal(listed.communities.length, 1); // NEW
    const row = { scenario, temperature, trial, runtimeMs, gardenMs, returnedMs, outcomeListMs: performance.now() - listStarted, timing: peer.samples.at(-1) }; // CHANGE
    for (const owned of peer.transports.values()) await owned.stop(); // NEW
    return row; // NEW
} // NEW
/** A garden administrator on a follower creates the directory; garden binding still needs its owner device. */ // NEW
async function remote(available, attempt) { // CHANGE
    const owner = client(path.join(root, 'owner-' + available + '-' + attempt)), follower = client(path.join(root, 'follower-' + available + '-' + attempt)); // CHANGE
    await owner.identities.create({ homeCityId: testHomeCity.cityId, username: 'Owner', password: 'isolated-profile-password' }); await follower.identities.create({ homeCityId: testHomeCity.cityId, username: 'Follower', password: 'isolated-profile-password' }); // NEW
    const target = await garden(owner, 'Remote garden'), userId = crypto.randomUUID(), followerId = follower.identities.session().identityId; // NEW
    await edit(owner, target, state => state.store.users.push({ id: userId, name: 'Follower', email: 'profile@example.test', portableIdentityId: followerId, admin: true, disabled: false })); // NEW
    const a = target.daemon, b = await follower.identities.transport(followerId); // NEW
    const invite = await a.createDeviceInvite('profile', { shareId: target.entry.shareId, userId }), joined = await b.joinCanvas({ block: invite.block }); // NEW
    await a.requestMembership('profile', { shareId: target.entry.shareId, operation: 'approve', reply: joined.reply }); // NEW
    await waitForRuntime('profile remote garden download', async () => { await b.poll(); return (await b.listCanvases()).some(c => c.shareId === target.entry.shareId && c.available && !c.pending); }, 120000, 30000); // NEW
    await waitForRuntime('profile remote garden import', async () => { try { return (await follower.library.importCurrent({ path: joined.diagramPath, diagramId: target.entry.diagramId, userId })).ok; } catch (error) { if (['ENOENT', 'PEER_DEPENDENCY_PENDING'].includes(error.code)) return false; throw error; } }, 120000, 30000); // NEW
    if (!available) { await a.setPaused({ shareId: target.entry.shareId, paused: true }); await a.stop(); } // NEW
    const started = performance.now(), result = await follower.communities.create({ diagramId: target.entry.diagramId, name: 'Remote community', homeLocation }), returnedMs = performance.now() - started; // NEW
    let convergenceMs = null; // NEW
    if (available) { await waitForRuntime('profile remote community completion', async () => { await a.poll(); await b.poll(); await follower.communities.refresh(followerId); return (await follower.communities.list()).communities.some(c => c.id === result.communityId); }, 120000, 40000); convergenceMs = performance.now() - started; } // NEW
    else assert.equal(result.status, 'waiting'); // NEW
    const row = { scenario: 'remote', available, returnedMs, status: result.status, convergenceMs, timing: follower.samples.at(-1) }; // CHANGE
    for (const peer of [owner, follower]) for (const daemon of peer.transports.values()) await daemon.stop(); // NEW
    return row; // NEW
} // NEW
/** Retry one failed trial only against identical sources, after its owned services have stopped. */ // NEW
async function trial(metadata, action, timeoutMs, baseline, batch) { // NEW
    for (let attempt = 1; attempt <= 2; attempt++) { // NEW
        const offset = services.length, rowOffset = rows.length; activeAttempt = { active: true, children: [] }; // NEW
        const record = { ...metadata, batch, attempt, startedAt: new Date().toISOString() }; attempts.push(record); await persist(); // NEW
        try { // NEW
            const row = await runtimeOperation('profile ' + JSON.stringify(metadata) + ' attempt ' + attempt, () => action(attempt), timeoutMs); // NEW
            record.status = 'passed'; rows.push({ ...row, batch, attempt }); await persist(); console.log('CREATION_PROFILE_ROW:', JSON.stringify(rows.at(-1))); return; // NEW
        } catch (error) { // NEW
            record.status = 'failed'; record.error = error.message; record.stack = error.stack; activeAttempt.active = false; rows.splice(rowOffset); // NEW
            await persist(); console.error('CREATION_PROFILE_ATTEMPT_FAILED:', JSON.stringify(record)); // NEW
            const cleanup = await Promise.allSettled(services.slice(offset).map(service => service.stop())); // NEW
            record.cleanup = cleanup.map(result => result.status === 'fulfilled' ? result.value : { error: result.reason.message }); await persist(); // NEW
            if (cleanup.some(result => result.status === 'rejected')) { // NEW
                let timer; const pending = activeAttempt.children.filter(child => child.pid && child.exitCode == null && child.signalCode == null); // NEW
                try { await Promise.race([Promise.all(pending.map(child => new Promise(resolve => child.once('exit', resolve)))), new Promise(resolve => { timer = setTimeout(resolve, 15000); })]); } finally { clearTimeout(timer); } // NEW
                record.exitConfirmed = pending.every(child => child.exitCode != null || child.signalCode != null); await persist(); // NEW
                if (!record.exitConfirmed) throw new Error('Cannot retry before owned native exits are confirmed: ' + error.message); // NEW
            } // NEW
            if (JSON.stringify(await fingerprint()) !== JSON.stringify(baseline)) return; // NEW
        } // NEW
    } // NEW
} // NEW
/** Preserve invalidated batches instead of mixing measurements from different source versions. */ // NEW
async function batch(name, action) { // NEW
    for (let revision = 1; revision <= 2; revision++) { // NEW
        const before = await fingerprint(), index = batches.length, record = { name, revision, before, startedAt: new Date().toISOString() }; batches.push(record); // NEW
        try { await action(before, index); } finally { record.after = await fingerprint(); record.stable = JSON.stringify(record.before) === JSON.stringify(record.after); record.finishedAt = new Date().toISOString(); await persist(); } // NEW
        if (record.stable) return; // NEW
        console.error('CREATION_PROFILE_SOURCE_CHANGED:', name); // NEW
    } // NEW
    throw new Error('Sources changed during both attempts at batch ' + name); // NEW
} // NEW
try { // NEW
    if (process.env.TRELLIS_CREATION_PROFILE_MODE !== 'remote') for (const scenario of ['existing', 'new'].filter(value => !process.env.TRELLIS_CREATION_PROFILE_SCENARIO || process.env.TRELLIS_CREATION_PROFILE_SCENARIO === value)) for (const temperature of ['cold', 'warm'].filter(value => !process.env.TRELLIS_CREATION_PROFILE_TEMPERATURE || process.env.TRELLIS_CREATION_PROFILE_TEMPERATURE === value)) await batch(scenario + ':' + temperature, async (baseline, index) => { for (let number = 1; number <= 5; number++) await trial({ scenario, temperature, trial: number }, attempt => local(scenario, temperature, number, attempt), 120000, baseline, index); }); // CHANGE
    if (process.env.TRELLIS_CREATION_PROFILE_MODE !== 'local') for (const available of [true, false]) await batch('remote:' + available, (baseline, index) => trial({ scenario: 'remote', available }, attempt => remote(available, attempt), 300000, baseline, index)); // CHANGE
    await fs.writeFile(path.join(output, 'summary.json'), JSON.stringify(summarize(), null, 2)); // NEW
    completed = true; console.log('CREATION_PROFILE_OUTPUT:', output); // NEW
} catch (error) { await fs.writeFile(path.join(output, 'failure.json'), JSON.stringify({ message: error.message, stack: error.stack, completedRows: rows.length, sourceHashes }, null, 2)); console.error('CREATION_PROFILE_FAILURE:', error.stack); console.error('CREATION_PROFILE_OUTPUT:', output); throw error; } // NEW
finally { closed = true; await cleanupRuntimeServices(services, root, { retainProfile: !completed }); } // NEW
