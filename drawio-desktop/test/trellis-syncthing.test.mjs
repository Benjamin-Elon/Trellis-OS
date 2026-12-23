import { readRegistrations } from './helpers/project-registry.mjs'; // NEW
import { hostingFixture } from './helpers/hosting-fixture.mjs';
// NEW: Behavioral coverage for the sharing service with isolated local profiles and a fake REST peer.
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite'; // NEW
import { createHistoryService } from '../src/main/trellis-history-service.js'; // NEW
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
/** Model transport publication: exclude private staging names before inspecting entries; missing committed bytes still fail. */ // CHANGE
async function copyCommitted(source, destination) { // CHANGE
    await fs.mkdir(destination, { recursive: true }); // CHANGE
    for (const entry of await fs.readdir(source, { withFileTypes: true })) { // CHANGE
        if (entry.name.endsWith('.tmp')) continue; // CHANGE
        const from = path.join(source, entry.name), to = path.join(destination, entry.name); // CHANGE
        if (entry.isDirectory()) await copyCommitted(from, to); // CHANGE
        else if (entry.isFile()) await fs.copyFile(from, to); // CHANGE
        else throw new Error('Unsupported committed fixture entry: ' + from); // CHANGE
    } // CHANGE
} // CHANGE
import zlib from 'node:zlib';
import { EventEmitter } from 'node:events';
import { pathToFileURL } from 'node:url'; // NEW
import { assertSharingFileAccess } from '../src/main/trellis-sharing-files.js'; // NEW
import { writeAtomic, writeImmutable } from '../src/main/trellis-syncthing-service.js'; // CHANGE
import { createSyncthingService } from '../src/main/trellis-syncthing-service.js';
import { permissions, permissionSnapshot } from '../src/main/trellis-permission-policy.js'; // CHANGE
import { createProjectPublication } from '../src/main/trellis-project-publication.js'; // NEW
import { createCurrentStateStore, validateCurrentCheckpoint } from '../src/main/trellis-current-state.js'; // NEW
import { markManagedProject, MANAGED_PROJECT_ATTR } from '../src/main/trellis-owner-workspace-import.js'; // CHANGE
import { replay } from '../src/main/trellis-collaboration-protocol.js'; // NEW
import { waitForRuntime } from './helpers/runtime-lifecycle.mjs'; // CHANGE: mocked delivery observes protocol completion with the shared bounded waiter.
import { inspectDiagram, hasCanvasAccess, SYNC_PROTOCOL, encodeBlock, decodeBlock, digest, canonical, signRecord, inviteFingerprint } from '../src/main/trellis-share-protocol.js'; // CHANGE

const device = letter => Array(8).fill(letter.repeat(7)).join('-');
const fixtureInviteExpiry = Date.now() + 86400000; // NEW: pages in a fixture share the same user-store timestamp even under CPU load.
const escape = value => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
function xml(options = {}) {
    const store = { usersEnabled: true, users: [{ id: 'admin', name: 'Admin', admin: true }, { id: 'alice', name: 'Alice', email: 'alice@example.org', admin: false }, { id: 'bob', name: 'Bob', email: 'bob@example.org', admin: true }], pendingUsers: [{ id: 'invite-user', email: 'invite@example.org', invitedBy: 'admin' }], invites: [{ id: 'invite-1', email: 'invite@example.org', pendingUserId: 'invite-user', scopeCellIds: ['board'], preset: 'visitor', capabilities: [], createdBy: 'admin', status: 'pending', expiresAt: fixtureInviteExpiry }], ...options.store };
    return '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_history_id="diagram-1" trellis_users_json="' + escape(JSON.stringify(store)) + '"><mxCell parent="0"/></object><object id="board" board_key="KANBAN_BOARD" trellis_access_grants_json="' + escape(JSON.stringify([{ userId: 'invite-user', preset: 'visitor' }])) + '" label="' + (options.label || 'Board') + '" trellis_owner_user_id="' + (options.owner || 'admin') + '" trellis_access_user_ids_json="' + escape(JSON.stringify(options.grants || ['alice', 'invite-user', 'bob'])) + '"' + (options.open ? ' trellis_access_open="1"' : '') + '><mxCell parent="1" vertex="1" style="' + (options.style || '') + '"/></object></root></mxGraphModel>';
}
async function fixture(t, letter = 'A', options = {}) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-sharing-test-'));
    const binaryRoot = path.join(root, 'binaries');
    const binaryDir = path.join(binaryRoot, 'win32-x64');
    await fs.mkdir(binaryDir, { recursive: true });
    const binary = Buffer.from('test binary');
    await fs.writeFile(path.join(binaryDir, 'syncthing.exe'), binary);
    await fs.writeFile(path.join(binaryDir, 'manifest.json'), JSON.stringify({ version: '2.1.6', platform: 'win32', arch: 'x64', binarySha256: digest(binary) }));
    const userDataPath = path.join(root, 'profile');
    const home = path.join(userDataPath, 'trellis-sharing', 'syncthing');
    await fs.mkdir(home, { recursive: true });
    await fs.writeFile(path.join(home, 'config.xml'), '<configuration version="37"/>');
    const calls = [];
    let config = { folders: [{ id: 'default' }], devices: [], defaults: { folder: {}, device: {} }, options: {} };
    let process;
    let spawnCount = 0;
    let configurationFail = false; // CHANGE
    let statusGate = null; // NEW: simulate a REST response crossing explicit shutdown.
    let shutdownGate = null, shutdownExits = true, killExits = true, shutdownError = false; const processes = []; // NEW
    const connections = {}; let connectionsFail = false; // CHANGE
    const histories = createHistoryService({ Database: DatabaseSync, dbPath: ':memory:' }); // NEW
    const service = createSyncthingService({ capabilities: { peerProposals: true, handoff: true, takeover: true }, ...options, historyService: () => histories, userDataPath, documentsPath: path.join(root, 'documents'), binaryRoot, platform: 'win32', arch: 'x64', setStartup: async enabled => calls.push({ startup: enabled }), spawn(executable, args, opts) {
        spawnCount++;
        calls.push({ executable, args, opts });
        process = new EventEmitter(); process.once('exit', code => { process.exitCode = code; }); // CHANGE: mirror ChildProcess exit state even when shutdown drains before attaching its temporary observer.
        processes.push(process); process.kill = () => { process.kills = (process.kills || 0) + 1; if (killExits) process.emit('exit', 0); return true; }; // CHANGE
        return process;
    }, fetch: async (url, opts) => {
        const endpoint = new URL(url).pathname.slice(6);
        calls.push({ endpoint, sub: new URL(url).searchParams.get('sub'), method: opts.method, data: opts.body && JSON.parse(opts.body) });
        let result = {};
        if (endpoint === 'system/status') { if (statusGate) await statusGate; result = { myID: device(letter) }; } // CHANGE
        else if (endpoint === 'config') { // CHANGE
            if (opts.method === 'PUT') { // CHANGE
                const rejected = options.rejectConfiguration?.();
                if (rejected) return { ok: false, status: 500, text: async () => rejected };
                if (configurationFail) throw new Error('Configuration cleanup failed'); // CHANGE
                const next = JSON.parse(opts.body); await options.beforeApplyConfiguration?.(next); config = next; // CHANGE
            } else result = structuredClone(config); // CHANGE
        } // CHANGE
        else if (endpoint === 'system/connections') { if (connectionsFail) throw new Error('Connections unavailable'); result = { connections }; } // CHANGE
        else if (endpoint === 'db/status') result = { state: 'idle', needTotalItems: 0 };
        else if (endpoint === 'system/shutdown') { const target = process; if (shutdownGate) await shutdownGate; if (shutdownExits) target.emit('exit', 0); if (shutdownError) throw new Error('Shutdown response disconnected'); } // CHANGE
        return { ok: true, text: async () => JSON.stringify(result) };
    } });
    t.after(async () => { await service.stop(); histories.close(); await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }); // CHANGE: allow Windows to finish releasing closed activity-directory watches.
    return { service, histories, root, calls, connections, setConfigurationFail: value => { configurationFail = value; }, setConnectionsFail: value => { connectionsFail = value; }, config: () => config, spawnCount: () => spawnCount, userDataPath, crash: () => process.emit('exit', 1), setStatusGate: gate => { statusGate = gate; }, processes, setShutdown: (gate, exits = true, error = false) => { shutdownGate = gate; shutdownExits = exits; shutdownError = error; }, setKillExits: value => { killExits = value; } }; // CHANGE
}
test('Windows retries only a locked configuration rename and preserves the submitted configuration', async t => {
    let attempts = 0;
    const locked = 'rename temporary config.xml: The process cannot access the file because it is being used by another process.';
    const f = await fixture(t, 'A', { rejectConfiguration: () => ++attempts <= 2 ? locked : null });
    await f.service.start();
    const writes = f.calls.filter(call => call.endpoint === 'config' && call.method === 'PUT');
    // Metadata channels may submit a separate configuration once startup succeeds.
    assert.deepEqual(writes.slice(0, 3).map(write => write.data), Array(3).fill(writes[0].data));
    assert.deepEqual(f.config(), writes.at(-1).data);
});

test('a persistent configuration lock has a bounded retry budget', async t => {
    let attempts = 0;
    const f = await fixture(t, 'A', { rejectConfiguration: () => {
        attempts++;
        return 'rename temporary config.xml: The process cannot access the file because it is being used by another process.';
    } });
    await assert.rejects(f.service.start(), /Syncthing request failed \(500\)/);
    assert.equal(attempts, 5);
});

test('a permanent configuration error is reported once without exposing the response body', async t => {
    let attempts = 0;
    const f = await fixture(t, 'A', { rejectConfiguration: () => { attempts++; return 'invalid configuration at private path'; } });
    await assert.rejects(f.service.start(), error => /Syncthing request failed \(500\)/.test(error.message) && !error.message.includes('private path'));
    assert.equal(attempts, 1);
});

async function setup(f, content = xml()) {
    const source = path.join(f.root, 'original.drawio');
    await fs.writeFile(source, content);
    f.service.setContext(1, { diagramPath: source, diagramId: 'diagram-1', userId: 'admin' });
    const result = await f.service.setupCanvas(1, { diagramPath: source, diagramId: 'diagram-1', xml: content });
    if (content.includes('trellis_references_json')) result.xml = (await f.service.collaborationAction(1, { shareId: result.shareId, kind: 'get' })).xml; // CHANGE: protocol fixtures edit accepted compact references.
    return { source, result };
}

test('project pause classification is native, project-scoped and cannot bypass live Exchange authority', async t => { // CHANGE
    const f = await fixture(t), parsed = inspectDiagram(xml()); parsed.store.users.find(user => user.id === 'admin').portableIdentityId = 'owner-identity'; // CHANGE
    parsed.cells.find(cell => cell.id === 'board').node.setAttribute('garden_module', '1'); // CHANGE
    parsed.cells.find(cell => cell.node.hasAttribute('trellis_users_json')).node.setAttribute('trellis_users_json', JSON.stringify(parsed.store)); // CHANGE
    const content = parsed.document.serialize(), { result: first } = await setup(f, content); // CHANGE
    const otherPath = path.join(f.root, 'other.drawio'), otherXml = content.replaceAll('diagram-1', 'diagram-2'); await fs.writeFile(otherPath, otherXml); // CHANGE
    f.service.setContext(2, { diagramPath: otherPath, diagramId: 'diagram-2', userId: 'admin' }); // CHANGE
    const second = await f.service.setupCanvas(2, { diagramPath: otherPath, diagramId: 'diagram-2', xml: otherXml }); // CHANGE
    const garden = { diagramId: f.service.listStatus(1).find(row => row.shareId === first.shareId).diagramId, pageId: '', gardenId: 'board' }, input = { shareId: first.shareId, garden }; // CHANGE
    const accepted = inspectDiagram((await f.service.collaborationAction(1, { shareId: first.shareId, kind: 'history-state' })).xml); // CHANGE
    assert.equal(accepted.store.users.find(user => user.id === 'admin').portableIdentityId, 'owner-identity'); // CHANGE
    assert.equal(permissions.authorize(permissionSnapshot(accepted), 'admin', 'manage_seed_exchange', canonical(['', 'board']), Date.now()).allowed, true); // CHANGE
    await f.service.setPausedForContext(1, { shareId: first.shareId, paused: true }); // CHANGE
    const paused = await f.service.communities.memberContext({ shareId: first.shareId }); assert.equal(paused.available, false); assert.equal(paused.availabilityReason, 'sharing-paused'); // CHANGE
    assert.equal(f.service.listStatus(2).find(row => row.shareId === second.shareId).paused, false); // CHANGE
    assert.equal((await f.service.exchangeRoutes(1, { ...input, activityOnly: true })).availabilityReason, 'sharing-paused'); // CHANGE
    await assert.rejects(f.service.exchangeRoutes(1, input), { code: 'EXCHANGE_OFFLINE' }); // CHANGE
    await assert.rejects(f.service.exchangeRoutes(1, { ...input, activityOnly: true, garden: { ...garden, diagramId: 'another-project' } }), /authority/); // CHANGE
    await assert.rejects(f.service.setPausedForContext(1, { shareId: second.shareId, paused: true })); // CHANGE
    await f.service.setPausedForContext(1, { shareId: first.shareId, paused: false }); // CHANGE
    assert.equal((await f.service.exchangeRoutes(1, { ...input, activityOnly: true })).availabilityReason, undefined); // CHANGE
    assert.equal((await f.service.communities.memberContext({ shareId: first.shareId })).available, true); // CHANGE
    await f.service.setPaused({ paused: true }); assert.ok(f.service.listStatus().every(row => row.paused)); // CHANGE
    assert.equal((await f.service.communities.memberContext({ shareId: first.shareId })).availabilityReason, 'sharing-paused'); // CHANGE
    await f.service.setPaused({ paused: false }); assert.ok(f.service.listStatus().every(row => !row.paused)); // CHANGE
}); // CHANGE

test('coordination status and policy use the authenticated boundary and keep accepted drawing content unchanged', async t => { // NEW
    const f = await fixture(t), { result } = await setup(f), shareId = result.shareId; // NEW
    const before = (await f.service.collaborationAction(1, { shareId, kind: 'history-state' })).xml; // NEW
    const status = (await f.service.collaborationAction(1, { shareId, kind: 'coordination', operation: 'status' })).coordination; // NEW
    assert.equal(status.current.deviceId, device('A')); assert.equal(status.canManage, true); assert.equal(status.canStepDown, false); assert.match(status.stepDownReason, /No backup is ready/); // NEW
    await assert.rejects(f.service.collaborationAction(1, { shareId, kind: 'coordination', operation: 'step-down' }), /No backup is ready/); // NEW
    const saved = await f.service.collaborationAction(1, { shareId, kind: 'coordination', operation: 'policy', operationId: 'native-policy-save', revision: status.revision, policy: { community: false, hosted: false, preset: 'project-first' } }); // NEW
    assert.equal(saved.ok, true, saved.reason); assert.equal(saved.coordination.policy.preset, 'project-first'); // NEW
    assert.equal((await f.service.collaborationAction(1, { shareId, kind: 'history-state' })).xml, before); // NEW
    await assert.rejects(f.service.collaborationAction(1, { shareId, kind: 'coordination', operation: 'policy', revision: saved.coordination.revision, policy: { community: false, hosted: true, preset: 'availability' } }), /Hosted backup/); // NEW
}); // NEW

test('Quit keeps the warning for a second computer belonging to the same user, even offline', async t => {
    const owner = await fixture(t), other = await fixture(t, 'B');
    const admin = { id: 'admin', name: 'Owner', admin: true, email: 'owner@example.org' };
    const { result: { shareId } } = await setup(owner, xml({ store: { users: [admin], pendingUsers: [], invites: [] } }));
    const invite = await owner.service.createDeviceInvite(1, { shareId, userId: 'admin' });
    const { reply } = await other.service.joinCanvas({ block: invite.block });
    await owner.service.requestMembership(1, { shareId, operation: 'approve', reply });
    assert.equal((await owner.service.libraryDescriptor(shareId)).members.length, 2);
    const quit = await owner.service.handoffCoordinators();
    assert.equal(quit.complete, false);
    assert.equal(quit.projects[0].reason, 'No eligible successor is available.');
});

test('Quit counts a hosted replica even when it cannot take over coordination', async t => {
    const f = await fixture(t), { result: { shareId } } = await setup(f);
    const command = (operation, input) => f.service.collaborationAction(1, { shareId, kind: 'coordination', operation, ...input });
    const { enrollment } = await command('hosting-request');
    const { hosting } = hostingFixture(enrollment.scope, { at: Date.now(), deviceId: device('B') });
    const approved = await command('hosting', { hosting, revision: 0 });
    assert.equal(approved.ok, true, approved.reason);
    const disabled = await command('policy', { revision: approved.coordination.revision, policy: { community: false, hosted: false, preset: 'availability' } });
    assert.equal(disabled.ok, true, disabled.reason);
    assert.equal((await f.service.handoffCoordinators()).complete, false);
    const withdrawn = await command('hosting', { revision: disabled.coordination.revision, hosting: { enabled: false } });
    assert.equal(withdrawn.ok, true, withdrawn.reason);
    assert.equal((await f.service.handoffCoordinators()).complete, true);
});

test('Quit cannot assume a single-device registration is local when verification fails', async t => {
    const f = await fixture(t), { result } = await setup(f);
    const head = path.join(result.folderPath, '.trellis', 'collaboration-v' + SYNC_PROTOCOL.garden, 'heads', device('A') + '.json');
    await fs.writeFile(head, '{}');
    const quit = await f.service.handoffCoordinators();
    assert.equal(quit.complete, false);
    assert.equal(quit.projects[0].shareId, result.shareId);
    assert.match(quit.projects[0].reason, /signature|invalid/i);
});

test('malformed optional uptime telemetry leaves synchronization and accepted project content available', async t => { // NEW
    const diagnostics = [], f = await fixture(t, 'A', { onCoordinationDiagnostic: value => diagnostics.push(value) }), { result } = await setup(f); // NEW
    const filename = path.join(result.folderPath, '.trellis/collaboration-v6/coordination/uptime', device('A') + '.json'); // NEW
    await f.service.poll(); await fs.writeFile(filename, '{incomplete'); await f.service.poll(); // NEW
    assert.equal(f.service.listStatus()[0].state, 'upToDate'); assert.ok(diagnostics.length); // NEW
    assert.equal((await f.service.collaborationAction(1, { shareId: result.shareId, kind: 'history-state' })).ok, true); // NEW
}); // NEW

test('computer counts survive lightweight observations and expire or become unknown after connection failure', async t => { // NEW
    let time = Date.now(); const f = await fixture(t, 'A', { now: () => time }); await setup(f); await f.service.poll(); // NEW
    assert.equal(f.service.listStatus()[0].connectedPeers, 0); time += 10001; assert.equal(f.service.listStatus()[0].connectedPeers, null); // NEW
    await f.service.poll(); assert.equal(f.service.listStatus()[0].connectedPeers, 0); // NEW
    f.setConnectionsFail(true); await assert.rejects(f.service.poll(), /Connections unavailable/); assert.equal(f.service.listStatus()[0].connectedPeers, null); // NEW
    f.setConnectionsFail(false); await f.service.poll(); assert.equal(f.service.listStatus()[0].connectedPeers, 0); await f.service.stop(); assert.equal(f.service.listStatus()[0].connectedPeers, null); // NEW
}); // NEW

test('cold library listing reads no registration payloads and marks missing records unavailable', async t => { // NEW
    const f = await fixture(t), { result } = await setup(f), profile = path.join(f.userDataPath, 'trellis-sharing'); // NEW
    const cold = createSyncthingService({ userDataPath: f.userDataPath, documentsPath: path.join(f.root, 'documents') }); t.after(() => cold.stop()); // NEW
    const open = fs.open, guard = t.mock.method(fs, 'open', (filename, ...args) => { // NEW
        assert.doesNotMatch(String(filename), /project-registrations|collaboration-v6/); return open(filename, ...args); // NEW
    }); // NEW
    const [row] = await cold.listCanvases(); assert.equal(row.shareId, result.shareId); assert.equal(row.available, true); // NEW
    guard.mock.restore(); // NEW
    const index = JSON.parse(await fs.readFile(path.join(profile, 'canvases.json'), 'utf8')); // NEW
    await fs.unlink(path.join(profile, 'project-registrations', index.entries[0].registrationRef)); // NEW
    const missing = await cold.listCanvases(); assert.equal(missing[0].available, false); assert.match(missing[0].reason, /registration/); // NEW
    await assert.rejects(cold.libraryDescriptor(result.shareId), /registration/); // NEW
    assert.equal(cold.getRegistrationIssues()[0].code, 'REGISTRATION_UNAVAILABLE'); // NEW
}); // NEW

test('administrative and invitation authority ignores unaccepted projection edits and missing projections', async t => { // NEW
    const f = await fixture(t), { result } = await setup(f); // NEW
    const accepted = inspectDiagram(await fs.readFile(result.diagramPath, 'utf8')); // NEW
    const forged = structuredClone(accepted.store); forged.users.find(user => user.id === 'alice').admin = true; forged.invites[0].createdBy = 'alice'; // NEW
    accepted.cells.find(cell => cell.node.hasAttribute('trellis_users_json')).node.setAttribute('trellis_users_json', JSON.stringify(forged)); // NEW
    await fs.writeFile(result.diagramPath, accepted.document.serialize()); // NEW: bypass the coordinator to exercise the actual authority boundary.
    f.service.setContext(1, { diagramPath: result.diagramPath, diagramId: 'diagram-1', userId: 'alice' }); // NEW
    await assert.rejects(f.service.createInviteBlock(1, { shareId: result.shareId, inviteId: 'invite-1', code: 'CODE' }), /Save a valid invitation/); // NEW
    await assert.rejects(f.service.approveLibraryDevice({ shareId: result.shareId, userId: 'alice', deviceId: device('A') }), /authenticated administrator device/); // NEW
    await fs.unlink(result.diagramPath); // NEW: accepted permissions remain usable even when the local projection is missing.
    f.service.setContext(1, { diagramPath: result.diagramPath, diagramId: 'diagram-1', userId: 'admin' }); // NEW
    assert.equal((await f.service.createInviteBlock(1, { shareId: result.shareId, inviteId: 'invite-1', code: 'CODE' })).ok, true); // NEW
    assert.equal((await f.service.approveLibraryDevice({ shareId: result.shareId, userId: 'admin', deviceId: device('A') })).ok, true); // NEW
}); // NEW

test('linked identity removal retires source device access, survives repeated delivery, and fences a late enrollment', async t => { // NEW
    const f = await fixture(t), source = inspectDiagram(xml()); source.store.users.find(user => user.id === 'admin').portableIdentityId = 'identity'; // NEW
    source.cells.find(cell => cell.node.hasAttribute('trellis_users_json')).node.setAttribute('trellis_users_json', JSON.stringify(source.store)); const { result } = await setup(f, source.document.serialize()); // NEW
    const pair = crypto.generateKeyPairSync('ed25519'), publicKey = pair.publicKey.export({ type: 'spki', format: 'pem' }); // NEW
    await f.service.approveLibraryDevice({ shareId: result.shareId, userId: 'admin', deviceId: device('B'), publicKey }); // NEW
    const input = { shareId: result.shareId, userId: 'admin', identityId: 'identity', revocations: [{ deviceId: device('B'), publicKey, revocationId: 'identity-revocation' }] }; // NEW
    assert.equal((await f.service.retireLibraryDevices(input)).ok, true); const descriptor = await f.service.libraryDescriptor(result.shareId); assert.deepEqual(descriptor.members.map(member => member.deviceId), [device('A')]); // NEW
    const record = JSON.parse(await fs.readFile(path.join(result.folderPath, '.trellis', 'membership', String(descriptor.membershipVersion).padStart(12, '0') + '.json'))), tombstone = record.payload.retiredMembers.find(member => member.deviceId === device('B') && member.identityRevocation); // NEW
    assert.equal(tombstone.identityRevocation.identityId, 'identity'); assert.equal(tombstone.identityRevocation.revocationId, 'identity-revocation'); // NEW
    assert.equal((await f.service.retireLibraryDevices(input)).ok, true); assert.equal((await f.service.libraryDescriptor(result.shareId)).membershipVersion, descriptor.membershipVersion); // NEW
    await assert.rejects(f.service.approveLibraryDevice({ shareId: result.shareId, userId: 'admin', deviceId: device('B'), publicKey }), /was revoked/); // NEW
    const unknown = { ...input, revocations: [{ deviceId: device('D'), publicKey, revocationId: 'revocation-before-enrollment' }] }; // NEW
    assert.equal((await f.service.retireLibraryDevices(unknown)).ok, true); await assert.rejects(f.service.approveLibraryDevice({ shareId: result.shareId, userId: 'admin', deviceId: device('D'), publicKey }), /was revoked/); // NEW
    assert.equal(f.config().folders.find(folder => folder.path === result.folderPath).devices.some(peer => peer.deviceID === device('B')), false); // CHANGE
    const own = await f.service.getTransportIdentity(), waiting = await f.service.retireLibraryDevices({ ...input, revocations: [{ deviceId: own.deviceId, publicKey: own.publicKey, revocationId: 'current-coordinator-removal' }] }); assert.equal(waiting.ok, false); assert.equal(waiting.waiting, true); assert.match(waiting.reason, /Hand off/); // NEW
    await f.service.stop(); const restarted = createSyncthingService({ capabilities: { peerProposals: true, handoff: true, takeover: true }, userDataPath: f.userDataPath, documentsPath: path.join(f.root, 'documents'), binaryRoot: path.join(f.root, 'binaries'), platform: 'win32', arch: 'x64', canStart: () => false, setStartup: async () => {} }); // NEW
    try { assert.equal((await restarted.retireLibraryDevices(input)).ok, true); assert.equal((await restarted.retireLibraryDevices(unknown)).ok, true); assert.deepEqual((await restarted.libraryDescriptor(result.shareId)).members.map(member => member.deviceId), [device('A')]); } finally { await restarted.stop(); } // NEW: completed retirement is recovered from existing accepted membership, without launching a replacement daemon.
}); // NEW

test('inactive peer membership rejects requests and polling never enumerates the retained request journal', async t => { // CHANGE
    const f = await fixture(t, 'A', { capabilities: { peerProposals: false, handoff: false, takeover: false, communities: false, backup: false } }), { result } = await setup(f); // CHANGE
    f.service.setContext(1, { diagramPath: result.diagramPath, diagramId: 'diagram-1', userId: 'admin' }); // NEW
    await assert.rejects(f.service.requestMembership(1, { shareId: result.shareId, operation: 'remove', targetDeviceId: 'peer' }), { code: 'SYNC_CAPABILITY_UNAVAILABLE' }); // NEW
    await assert.rejects(f.service.listRequests(1, { shareId: result.shareId }), { code: 'SYNC_CAPABILITY_UNAVAILABLE' }); // NEW
    const original = fs.readdir, requestDirectory = path.join(path.dirname(result.diagramPath), '.trellis', 'requests'); let scans = 0; // NEW
    fs.readdir = async function (directory, ...args) { if (directory === requestDirectory) { scans++; throw new Error('Inactive request archive was enumerated'); } return original.call(this, directory, ...args); }; // NEW
    try { await f.service.poll(); assert.equal(scans, 0); assert.notEqual(f.service.listStatus(1)[0].state, 'unavailable'); } finally { fs.readdir = original; } // NEW: inspect real production polling rather than a mocked request processor.
}); // NEW

test('production receipt publication recovers after a partial temporary write without accepting a save twice', async t => { // NEW
    const f = await fixture(t), { result } = await setup(f); // NEW
    f.service.setContext(1, { diagramPath: result.diagramPath, diagramId: 'diagram-1', userId: 'admin' }); // NEW
    const baseXml = await fs.readFile(result.diagramPath, 'utf8'), changedXml = baseXml.replace('label="Board"', 'label="Accepted once"'); // NEW
    const input = { shareId: result.shareId, kind: 'save', proposalId: 'interrupted-production-receipt', baseXml, xml: changedXml }, original = fs.writeFile; let interrupted = false; // NEW
    fs.writeFile = async function (filename, data, options) { if (!interrupted && filename.includes(path.sep + 'history' + path.sep) && String(data).includes('"kind":"receipt"') && filename.endsWith('.tmp')) { interrupted = true; await original(filename, data.slice(0, 12), options); throw new Error('Interrupted production receipt'); } return original(filename, data, options); }; // NEW
    try { await assert.rejects(f.service.collaborationAction(1, input), /Interrupted production receipt/); } finally { fs.writeFile = original; } // NEW
    assert.equal(interrupted, true); // NEW
    const retry = await f.service.collaborationAction(1, input); assert.equal(retry.ok, true); assert.equal(retry.duplicate, true); // NEW
    const directory = path.join(path.dirname(result.diagramPath), '.trellis', 'collaboration-v6'), head = JSON.parse(await fs.readFile(path.join(directory, 'heads', device('A') + '.json'), 'utf8')).payload; // CHANGE
    assert.equal(head.sequence, 1); assert.match(await fs.readFile(result.diagramPath, 'utf8'), /Accepted once/); // NEW
    const repository = f.service.projectProofRepository(result.shareId), { createProofDirectory } = await import('../src/main/trellis-proof-directory.js'), found = await createProofDirectory(repository.own).lookup(head.receiptRoot, input.proposalId); // CHANGE
    const leaf = await repository.readRecord(found.ref), receipt = await repository.readRecord(leaf.value.receiptRef); assert.equal(receipt.value.payload.id, input.proposalId); assert.equal(receipt.value.payload.sequence, 1); // NEW
}); // NEW

test('activity observes current ownership without exposing draft storage or reading old drafts', async t => { // CHANGE
    const f = await fixture(t), { result } = await setup(f), key = '["","board"]'; // CHANGE
    const directory = path.join(f.root, 'drafts-v3', result.shareId); await fs.mkdir(directory, { recursive: true }); // CHANGE
    const obsolete = path.join(directory, 'obsolete.json'); await fs.writeFile(obsolete, 'leave this draft untouched'); // CHANGE
    const claim = await f.service.activityAction(1, { shareId: result.shareId, expectedUserId: 'admin', kind: 'claim', targets: [key] }); // CHANGE
    const status = f.service.listStatus(1).find(item => item.shareId === result.shareId); // CHANGE
    assert.ok(status.collaboration.observationRevision > claim.collaboration.observationRevision); assert.equal(status.collaboration.holds[0].claimId, claim.collaboration.holds[0].claimId); // CHANGE
    assert.equal(f.service.recoveryAction, undefined); assert.equal(await fs.readFile(obsolete, 'utf8'), 'leave this draft untouched'); // CHANGE
}); // CHANGE
test('scoped activity completes independently while a content commit is stalled', { timeout: 20000 }, async t => { // NEW
    let block = false, release, entered; const gate = new Promise(resolve => { release = resolve; }), waiting = new Promise(resolve => { entered = resolve; }); // NEW
    t.after(release); // NEW
    const f = await fixture(t); // CHANGE: current-state saving does not invoke the retired replayWorker hook.
    const { result } = await setup(f), baseXml = await fs.readFile(result.diagramPath, 'utf8'), key = '["","board"]'; // NEW
    await f.service.activityAction(1, { shareId: result.shareId, kind: 'claim', targets: [key] }); // NEW
    const originalWrite = fs.writeFile; fs.writeFile = async function (file, data, options) { if (block && String(file).includes(path.join('collaboration-v6', 'epochs')) && String(file).endsWith('.tmp')) { entered(); await gate; } return originalWrite(file, data, options); }; t.after(() => { fs.writeFile = originalWrite; }); // CHANGE: stall an actual accepted-decision write, without blocking independent private/activity files.
    block = true; let completed = false; const save = f.service.collaborationAction(1, { shareId: result.shareId, kind: 'save', baseXml, xml: baseXml.replace('label="Board"', 'label="Changed"') }).finally(() => { completed = true; }); // CHANGE
    await waiting; const activity = await f.service.activityAction(1, { shareId: result.shareId, kind: 'publish', expectedUserId: 'admin', revision: 1, pending: [key] }); // NEW
    assert.equal(activity.collaboration.pendingChanges[0].userId, 'admin'); assert.equal(completed, false); // NEW
    f.service.setContext(1, { diagramPath: result.diagramPath, diagramId: 'diagram-1', userId: 'alice' }); // NEW
    block = false; release(); await save; // NEW
}); // NEW

/** Publish fixture mutations through the same journal as the editor. */ // CHANGE
async function save(f, canvas, content) { // CHANGE
    const baseXml = await fs.readFile(canvas.diagramPath, 'utf8'), parsed = inspectDiagram(content); // CHANGE
    if (!parsed.cells.some(cell => cell.node.hasAttribute(MANAGED_PROJECT_ATTR)) && inspectDiagram(baseXml).cells.some(cell => cell.node.hasAttribute(MANAGED_PROJECT_ATTR))) { // CHANGE
        markManagedProject(parsed, canvas.shareId, canvas.diagramId); content = parsed.document.serialize(); // CHANGE: rebuilt fixture XML retains the managed provenance preserved by the editor.
    } // CHANGE
    const result = await f.service.collaborationAction(1, { shareId: canvas.shareId, kind: 'save', baseXml, xml: content }); // CHANGE
    assert.equal(result.ok, true, result.reason); // CHANGE
    await f.service.collaborationAction(1, { shareId: canvas.shareId, kind: 'release' }); // CHANGE
    return result; // CHANGE
} // CHANGE

/** Seed the saved format produced before object collaboration, without running an old client. */ // CHANGE
async function oldCanvas(f, options = {}) { // CHANGE
    const shareId = options.id || 'old-garden', folderPath = path.join(f.root, 'documents', 'Trellis', 'Shared Canvases', shareId); // CHANGE
    const canvas = { shareId, diagramId: 'diagram-1', folderId: (options.version === 2 ? 'trellis-v2-' : 'trellis-') + shareId, folderPath, diagramPath: path.join(folderPath, 'Old.drawio'), filename: 'Old.drawio', label: 'Old garden', ...options.fields }; // CHANGE
    if (options.version !== undefined) canvas.protocolVersion = options.version; // CHANGE
    await fs.mkdir(folderPath, { recursive: true }); // CHANGE
    if (!options.missing) await fs.writeFile(canvas.diagramPath, xml()); // CHANGE
    const filename = path.join(f.userDataPath, 'trellis-sharing', 'canvases.json'); // CHANGE
    const saved = await readRegistrations(filename).catch(error => { if (error.code === 'ENOENT') return []; throw error; }); // CHANGE
    saved.push(canvas); await fs.writeFile(filename, JSON.stringify(saved)); // CHANGE
    return canvas; // CHANGE
} // CHANGE
test('reviewed re-sharing preserves the old registration, assets and archives and rejects changed review inputs', async t => { // CHANGE
    const f = await fixture(t, 'A', { capabilities: { peerProposals: true } }), old = await oldCanvas(f, { version: 4, fields: { folderId: 'trellis-v4-old-garden' } }); // CHANGE
    await fs.mkdir(path.join(old.folderPath, 'assets')); await fs.writeFile(path.join(old.folderPath, 'assets/original.png'), 'original asset'); // CHANGE
    await fs.mkdir(path.join(old.folderPath, '.trellis/history'), { recursive: true }); await fs.writeFile(path.join(old.folderPath, '.trellis/history/retained.json'), 'retained history'); // CHANGE
    const original = xml({ style: 'image=assets/original.png;' }); await fs.writeFile(old.diagramPath, original); // CHANGE
    f.service.setContext(1, { diagramPath: old.diagramPath, diagramId: old.diagramId, userId: 'admin' }); // CHANGE
    const preview = await f.service.reshareCanvas(1, { shareId: old.shareId, operation: 'preview' }); assert.equal(preview.assetCount, 1); assert.equal(f.spawnCount(), 0); // CHANGE
    await fs.writeFile(path.join(old.folderPath, 'assets/original.png'), 'changed asset'); // CHANGE
    await assert.rejects(f.service.reshareCanvas(1, { shareId: old.shareId, operation: 'commit', reviewToken: preview.reviewToken }), /changed/); // CHANGE
    await fs.writeFile(path.join(old.folderPath, 'assets/original.png'), 'original asset'); // CHANGE
    const result = await f.service.reshareCanvas(1, { shareId: old.shareId, operation: 'commit', reviewToken: preview.reviewToken }); assert.equal(result.retainedSource, true); assert.equal(result.protocolVersion, 6); assert.notEqual(result.shareId, old.shareId); // CHANGE
    assert.equal(await fs.readFile(old.diagramPath, 'utf8'), original); assert.equal(await fs.readFile(path.join(old.folderPath, '.trellis/history/retained.json'), 'utf8'), 'retained history'); // CHANGE
    const descriptor = await f.service.libraryDescriptor(result.shareId); assert.equal(descriptor.replacesShareId, old.shareId); assert.equal(descriptor.contractRevision, SYNC_PROTOCOL.contractRevision); // CHANGE
    const registry = await readRegistrations(path.join(f.userDataPath, 'trellis-sharing/canvases.json')); assert.deepEqual(registry.find(entry => entry.shareId === old.shareId), old); // CHANGE
    f.service.setContext(1, { diagramPath: old.diagramPath, diagramId: old.diagramId, userId: 'admin' }); // CHANGE
    const duplicate = await f.service.reshareCanvas(1, { shareId: old.shareId, operation: 'commit', reviewToken: preview.reviewToken }); assert.equal(duplicate.shareId, result.shareId); assert.equal(duplicate.duplicate, true); // CHANGE
}); // CHANGE
test('interrupted re-sharing retries its preserved transaction while the original remains usable', async t => { // CHANGE
    const f = await fixture(t, 'A', { capabilities: { peerProposals: true } }), old = await oldCanvas(f); // CHANGE
    f.service.setContext(1, { diagramPath: old.diagramPath, diagramId: old.diagramId, userId: 'admin' }); // CHANGE
    const preview = await f.service.reshareCanvas(1, { shareId: old.shareId, operation: 'preview' }), write = fs.writeFile; let interrupted = false; // CHANGE
    const mock = t.mock.method(fs, 'writeFile', async (filename, ...args) => { if (!interrupted && String(filename).includes('Old.drawio.') && !String(filename).startsWith(old.folderPath)) { interrupted = true; throw Object.assign(new Error('Cutover storage interruption'), { code: 'ENOSPC' }); } return write(filename, ...args); }); // CHANGE
    await assert.rejects(f.service.reshareCanvas(1, { shareId: old.shareId, operation: 'commit', reviewToken: preview.reviewToken }), /Cutover storage/); mock.mock.restore(); // CHANGE
    assert.equal(await fs.readFile(old.diagramPath, 'utf8'), xml()); // CHANGE
    const intent = JSON.parse(await fs.readFile(path.join(f.userDataPath, 'trellis-sharing/reshare-intents', old.shareId + '.json'), 'utf8')); // CHANGE
    const result = await f.service.reshareCanvas(1, { shareId: old.shareId, operation: 'commit', reviewToken: preview.reviewToken }); assert.equal(result.shareId, intent.payload.shareId); assert.equal(result.retainedSource, true); // CHANGE
}); // CHANGE

for (const version of [undefined, 1, 2]) test('old protocol ' + version + ' opens locally without starting sharing and survives new v6 creation', async t => { // CHANGE
    const f = await fixture(t), old = await oldCanvas(f, { version }); // CHANGE
    f.config().folders.push({ id: old.folderId, path: old.folderPath, paused: false }); // CHANGE
    await f.service.initialize(); const info = await f.service.shareInfo({ diagramPath: old.diagramPath }); // CHANGE
    assert.equal(info.managed, false); assert.equal(info.localOnly, true); assert.equal(info.state, 'localOnly'); assert.equal(info.available, true); // CHANGE
    assert.equal(f.service.hasCanvases(), false); assert.equal(f.service.hasBackgroundWork(), false); assert.equal(f.spawnCount(), 0); // CHANGE
    f.service.setContext(1, { diagramPath: old.diagramPath, diagramId: old.diagramId, userId: 'admin' }); // CHANGE
    await assert.rejects(f.service.collaborationAction(1, { shareId: old.shareId, kind: 'get' }), /Sharing is disabled/); // CHANGE
    await assert.rejects(f.service.setupCanvas(1, { diagramPath: old.diagramPath, diagramId: old.diagramId, xml: xml() }), /Sharing is disabled/); // CHANGE
    await assert.rejects(f.service.registerLibraryDownload({ shareId: old.shareId, contractRevision: SYNC_PROTOCOL.contractRevision, protocolVersion: 6 }), /Sharing is disabled/); // CHANGE
    // CHANGE: the separately named membership scenario retains the disabled-capability boundary.
    await assert.rejects(f.service.setPaused({ shareId: old.shareId, paused: false }), /Sharing is disabled/); // CHANGE
    assert.equal(f.spawnCount(), 0); // CHANGE
    const { result } = await setup(f); assert.equal(result.protocolVersion, 6); // CHANGE
    assert.equal(f.config().folders.some(folder => folder.id === old.folderId), false); // CHANGE
    await f.service.setPaused({ paused: true }); await f.service.setPaused({ paused: false }); // CHANGE
    assert.equal(f.config().folders.some(folder => folder.id === old.folderId), false); // CHANGE
    const saved = await readRegistrations(path.join(f.userDataPath, 'trellis-sharing', 'canvases.json')); // CHANGE
    assert.deepEqual(saved.find(canvas => canvas.shareId === old.shareId), old); assert.equal(saved.length, 2); // CHANGE
    await f.service.stop(); await f.service.start(); assert.equal(f.config().folders.some(folder => folder.id === old.folderId), false); // CHANGE
    assert.equal(await fs.readFile(old.diagramPath, 'utf8'), xml()); // CHANGE
}); // CHANGE

test('mixed invalid registrations are reported and retained without blocking a valid project', async t => { // CHANGE
    const f = await fixture(t), old = await oldCanvas(f), invalid = [null, { ...old, shareId: 'future', protocolVersion: 6 }, { ...old, diagramPath: path.join(f.root, 'outside.drawio') }]; // CHANGE
    const filename = path.join(f.userDataPath, 'trellis-sharing', 'canvases.json'); await fs.writeFile(filename, JSON.stringify([old, ...invalid])); // CHANGE
    const { result } = await setup(f); assert.equal(result.protocolVersion, 6); assert.equal(f.service.getRegistrationIssues().length, 3); // CHANGE
    const saved = await readRegistrations(filename); assert.deepEqual(saved.slice(0, 4), [old, ...invalid]); // CHANGE
    assert.equal((await f.service.listCanvases()).filter(canvas => canvas.localOnly).length, 1); // CHANGE
}); // CHANGE

test('structurally corrupt registry files remain errors and are never overwritten', async t => { // CHANGE
    for (const bytes of ['{broken', '{}']) { // CHANGE
        const f = await fixture(t), filename = path.join(f.userDataPath, 'trellis-sharing', 'canvases.json'); // CHANGE
        await fs.writeFile(filename, bytes); await assert.rejects(f.service.start()); // CHANGE
        assert.equal(f.spawnCount(), 0); assert.equal(await fs.readFile(filename, 'utf8'), bytes); // CHANGE
    } // CHANGE
}); // CHANGE

test('crop artwork follows the active garden and reopens offline for another member', async t => {
    const f = await fixture(t), garden = await oldCanvas(f);
    await f.service.initialize();
    const context = { diagramPath: garden.diagramPath, diagramId: garden.diagramId, userId: 'admin', documentGeneration: 4 };
    f.service.setContext(1, context);
    const images = {};
    for (const part of ['seedling', 'growing', 'harvest', 'thumbnail']) {
        const bytes = await fs.readFile(new URL('../drawio/src/main/webapp/img/crops/basil-' + part + '.webp', import.meta.url));
        images[part] = 'data:image/webp;base64,' + bytes.toString('base64');
    }
    const input = { diagramId: garden.diagramId, documentGeneration: 4, images };
    await assert.rejects(f.service.storeCropArtwork(1, { ...input, documentGeneration: 3 }), /Reopen/);
    await assert.rejects(f.service.storeCropArtwork(2, input), /Open/);
    const paths = await f.service.storeCropArtwork(1, input);
    f.service.forgetContext(1);
    f.service.setContext(2, { ...context, userId: 'member', documentGeneration: 1 });
    for (const [part, relativePath] of Object.entries(paths)) {
        const asset = await f.service.readAsset(2, { shareId: garden.shareId, relativePath }, true);
        assert.equal('data:image/webp;base64,' + asset.bytes.toString('base64'), images[part]);
    }
    assert.equal(f.spawnCount(), 0);
});

test('local-only assets are scoped to the watched document and directory aliases cannot escape its folder', async t => { // CHANGE
    const f = await fixture(t), old = await oldCanvas(f), assets = path.join(old.folderPath, 'assets'), relativePath = 'assets/0123456789abcdef.png'; // CHANGE
    await fs.mkdir(assets); await fs.writeFile(path.join(old.folderPath, relativePath), 'image bytes'); // CHANGE
    await f.service.initialize(); f.service.setContext(1, { diagramPath: old.diagramPath, diagramId: old.diagramId, userId: 'admin' }); // CHANGE
    const asset = await f.service.assetPath(1, { shareId: old.shareId, relativePath }); assert.equal(await fs.readFile(asset, 'utf8'), 'image bytes'); // CHANGE
    assert.equal(await f.service.isManagedAssetRequest(1, pathToFileURL(asset).href), true); assert.equal(await f.service.isManagedAssetRequest(999, pathToFileURL(asset).href), false); // CHANGE
    await assert.rejects(f.service.assetPath(1, { shareId: old.shareId, relativePath: '../api-key' }), /Invalid/); // CHANGE
    const outside = path.join(f.root, 'outside'); await fs.mkdir(outside); await fs.writeFile(path.join(outside, '0123456789abcdef.png'), 'private bytes'); // CHANGE
    await fs.rename(assets, assets + '-retained'); await fs.symlink(outside, assets, 'junction'); // CHANGE
    await assert.rejects(f.service.assetPath(1, { shareId: old.shareId, relativePath }), /outside/); assert.equal(f.spawnCount(), 0); // CHANGE
}); // CHANGE

test('missing local-only files are unavailable and their registrations remain intact', async t => { // CHANGE
    const f = await fixture(t), old = await oldCanvas(f, { missing: true, fields: { localRemoved: true } }); // CHANGE
    const [listed] = await f.service.listCanvases(); assert.equal(listed.localOnly, true); assert.equal(listed.available, false); assert.equal(listed.path, null); // CHANGE
    const info = await f.service.shareInfo({ diagramPath: old.diagramPath }); assert.equal(info.managed, false); assert.equal(info.assetBaseUrl, undefined); assert.equal(f.spawnCount(), 0); // CHANGE
}); // CHANGE

test('failed configuration cleanup stops the paused daemon while local diagrams remain openable', async t => { // CHANGE
    const f = await fixture(t), old = await oldCanvas(f); f.config().folders.push({ id: old.folderId, path: old.folderPath, paused: false }); // CHANGE
    f.setConfigurationFail(true); await assert.rejects(f.service.start(), /Configuration cleanup failed/); // CHANGE
    assert.ok(f.calls.find(call => call.args?.[0] === 'serve').args.includes('--paused')); assert.ok(f.calls.some(call => call.endpoint === 'system/shutdown')); assert.equal(f.service.memberConnections().available, false); // CHANGE
    const local = await f.service.shareInfo({ diagramPath: old.diagramPath }); assert.equal(local.localOnly, true); assert.equal(local.available, true); // CHANGE
    assert.equal(await fs.readFile(old.diagramPath, 'utf8'), xml()); // CHANGE
}); // CHANGE

test('a retained file restored on disk is local-only even when its old registration was marked removed', async t => { // CHANGE
    const f = await fixture(t); await oldCanvas(f, { fields: { localRemoved: true } }); // CHANGE
    const [local] = await f.service.listCanvases(); assert.equal(local.available, true); assert.equal(local.localOnly, true); assert.equal(f.service.hasBackgroundWork(), false); // CHANGE
}); // CHANGE

test('a new service instance reopens a valid v6 registration and restores accepted state offline', async t => { // CHANGE
    const f = await fixture(t), { result } = await setup(f); // CHANGE
    const saved = await save(f, result, result.xml.replace('label="Board"', 'label="Saved before restart"')); // CHANGE
    await f.service.stop(); // CHANGE
    const reopened = createSyncthingService({ userDataPath: f.userDataPath, documentsPath: path.join(f.root, 'documents'), binaryRoot: path.join(f.root, 'binaries'), platform: 'win32', arch: 'x64' }); // CHANGE
    t.after(() => reopened.stop()); // CHANGE
    const [canvas] = await reopened.listCanvases(); assert.equal(canvas.protocolVersion, 6); assert.equal(canvas.available, true); // CHANGE
    reopened.setContext(1, { diagramPath: canvas.path, diagramId: 'diagram-1', userId: 'admin' }); // CHANGE
    const restored = await reopened.collaborationAction(1, { shareId: canvas.shareId, kind: 'get' }); // CHANGE
    assert.equal(restored.xml, saved.xml); assert.match(restored.xml, /Saved before restart/); // CHANGE
}); // CHANGE

test('new setup rejects explicit old versions and descriptors require supported versions before launch', async t => { // CHANGE
    const f = await fixture(t), source = path.join(f.root, 'original.drawio'), content = xml(); // CHANGE
    await fs.writeFile(source, content); // CHANGE
    for (const version of [1, 2, 3, 4, 5, 7]) await assert.rejects(f.service.setupCanvas(1, { diagramPath: source, diagramId: 'diagram-1', xml: content, protocolVersion: version }), /Unsupported.*protocol/); // CHANGE
    for (const version of [undefined, 1, 2, 3, 4, 5, 7]) await assert.rejects(f.service.registerLibraryDownload({ shareId: 'unsupported', protocolVersion: version }), /Unsupported.*protocol/); // CHANGE
    assert.equal(f.spawnCount(), 0); assert.equal(f.service.hasCanvases(), false); assert.equal(await fs.readFile(source, 'utf8'), content); // CHANGE
}); // CHANGE

test('handoffs reject unsupported schemas or protocols without starting the recipient or approving devices', async t => { // CHANGE
    const a = await fixture(t, 'A'), b = await fixture(t, 'B'), { result } = await setup(a); // CHANGE
    const invitation = decodeBlock('INVITE', (await a.service.createInviteBlock(1, { shareId: result.shareId, inviteId: 'invite-1', code: 'ABCDE' })).block); // CHANGE
    for (const fields of [{ schema: 1 }, { schema: 3 }, { protocolVersion: undefined }, { protocolVersion: 1 }, { protocolVersion: 2 }, { protocolVersion: 4 }]) { // CHANGE
        const block = encodeBlock('INVITE', { ...invitation, ...fields }); // CHANGE
        await assert.rejects(b.service.joinCanvas({ block }), /Unsupported.*protocol/); // CHANGE
    } // CHANGE
    assert.equal(b.spawnCount(), 0); assert.equal(b.service.hasCanvases(), false); // CHANGE
    const joined = await b.service.joinCanvas({ block: encodeBlock('INVITE', invitation) }), reply = decodeBlock('REPLY', joined.reply); // CHANGE
    for (const fields of [{ schema: 1 }, { schema: 3 }, { protocolVersion: undefined }, { protocolVersion: 1 }, { protocolVersion: 2 }, { protocolVersion: 4 }]) { // CHANGE
        const request = await a.service.requestMembership(1, { shareId: result.shareId, operation: 'approve', reply: encodeBlock('REPLY', { ...reply, ...fields }) }); // CHANGE
        const item = (await a.service.listRequests(1, { shareId: result.shareId })).requests.find(item => item.id === request.requestId); // CHANGE
        assert.equal(item.status, 'rejected'); assert.match(item.reason, /Unsupported.*protocol/); // CHANGE
    } // CHANGE
    assert.equal((await a.service.listRequests(1, { shareId: result.shareId })).members.length, 1); // CHANGE
}); // CHANGE

test('v6 sharing synchronizes only assets and protocol files, and local conflict copies do not block processing', async t => { // CHANGE
    const rules = ['/.trellis/**/*.tmp', '!/assets', '!/assets/**', '!/.trellis', '!/.trellis/**', '**']; // CHANGE
    const configured = new Set(); // CHANGE
    const f = await fixture(t, 'A', { beforeApplyConfiguration: async config => { // CHANGE
        for (const folder of config.folders.filter(folder => folder.id.startsWith('trellis-v6-'))) { // CHANGE
            assert.deepEqual((await fs.readFile(path.join(folder.path, '.stignore'), 'utf8')).trimEnd().split(/\r?\n/), rules); configured.add(folder.id); // CHANGE: require the allowlist at the first enabled configuration.
        } // CHANGE
    } }); // CHANGE
    const { result } = await setup(f); assert.ok(configured.has(result.folderId)); // CHANGE
    assert.equal(f.calls.some(call => call.endpoint === 'db/ignores'), false); // CHANGE
    assert.equal(f.config().folders.find(folder => folder.id === result.folderId).fsWatcherDelayS, 0.5); // CHANGE
    const filename = path.join(result.folderPath, 'original.sync-conflict-retained.drawio'); await fs.writeFile(filename, 'retained conflict'); // CHANGE
    await f.service.poll(); assert.equal(f.service.listStatus()[0].state, 'upToDate'); assert.equal(await fs.readFile(filename, 'utf8'), 'retained conflict'); // CHANGE
    const head = JSON.parse(await fs.readFile(path.join(result.folderPath, '.trellis', 'collaboration-v6', 'heads', device('A') + '.json'), 'utf8')); assert.equal(head.payload.schema, 6); assert.ok(Number.isSafeInteger(head.payload.sequence)); assert.ok(head.payload.sequence >= 0); // CHANGE: setup publishes a signed current checkpoint/head. // CHANGE
    const membership = JSON.parse(await fs.readFile(path.join(result.folderPath, '.trellis', 'membership', '000000000001.json'), 'utf8')); assert.equal(membership.payload.schema, 1); // CHANGE
}); // CHANGE

test('member connection observations expire and are invalidated by polling failure and shutdown', async t => { // NEW
    let clock = Date.now(); const f = await fixture(t, 'A', { now: () => clock }); await setup(f); f.connections[device('B')] = { connected: true }; // NEW
    await f.service.poll(); assert.equal(f.service.memberConnections().available, true); assert.equal(f.service.memberConnections().connections[device('B')].connected, true); // NEW
    clock += 15000; assert.equal(f.service.memberConnections().available, false); await f.service.poll(); assert.equal(f.service.memberConnections().available, true); // NEW
    f.setConnectionsFail(true); await assert.rejects(f.service.poll(), /Connections unavailable/); assert.equal(f.service.memberConnections().available, false); // NEW
    f.setConnectionsFail(false); await f.service.poll(); assert.equal(f.service.memberConnections().available, true); await f.service.stop(); assert.equal(f.service.memberConnections().available, false); // NEW
}); // NEW

test('presence and coordinator heartbeats continue while garden processing is blocked', async t => { // NEW
    t.mock.timers.enable({ apis: ['setInterval'] }); let clock = Date.now(); const f = await fixture(t, 'A', { now: () => clock }); const { result } = await setup(f); // NEW
    await f.service.prepareCanvas({ shareId: result.shareId }); // CHANGE: select this garden before exercising its content maintenance.
    const pair = crypto.generateKeyPairSync('ed25519'), publicKey = pair.publicKey.export({ type: 'spki', format: 'pem' }); // CHANGE
    await f.service.approveLibraryDevice({ shareId: result.shareId, userId: 'admin', deviceId: device('B'), publicKey }); // CHANGE
    const descriptor = await f.service.libraryDescriptor(result.shareId), { readProjectAuthority } = await import('../src/main/trellis-project-proof-authority.js'), epoch = (await readProjectAuthority(descriptor.coordination, descriptor, { repository: f.service.projectProofRepository(result.shareId) })).authority.parent.epoch; // CHANGE
    await f.service.poll(); // CHANGE: establish the verified technical controller before blocking domain projection work.
    const read = fs.readFile; let release, entered; const gate = new Promise(resolve => { release = resolve; }), waiting = new Promise(resolve => { entered = resolve; }); let blocked = false; // NEW
    t.mock.method(fs, 'readFile', async (...args) => { if (!blocked && String(args[0]) === result.diagramPath) { blocked = true; entered(); await gate; } return read(...args); }); // NEW
    const processing = f.service.poll(); await waiting; // NEW
    try { // NEW
        const directory = path.join(result.folderPath, '.trellis', 'collaboration-v6', 'coordination'), nonce = 'during-blocked-domain-poll'; // CHANGE
        await writeAtomic(path.join(directory, 'challenges', device('B') + '.json'), JSON.stringify(signRecord({ version: 1, kind: 'coordinator-challenge', shareId: result.shareId, diagramId: 'diagram-1', deviceId: device('B'), epoch, nonce }, pair.privateKey))); // CHANGE
        clock += 5000; f.connections[device('B')] = { connected: true }; t.mock.timers.tick(5000); // CHANGE
        for (let i = 0; i < 10 && !f.service.memberConnections().connections[device('B')]?.connected; i++) await new Promise(resolve => setImmediate(resolve)); // NEW
        assert.equal(f.service.memberConnections().connections[device('B')].connected, true); // NEW
        let response; const deadline = performance.now() + 10000; // CHANGE
        while (!response && performance.now() < deadline) { // CHANGE
            response = await fs.readFile(path.join(directory, 'responses', device('B') + '.json'), 'utf8').then(JSON.parse).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // CHANGE
            if (!response) await new Promise(resolve => setTimeout(resolve, 10)); // CHANGE
        } // CHANGE
        assert.equal(response?.payload.nonce, nonce, JSON.stringify({ message: 'the accepted coordinator answers while the domain poll remains blocked', status: f.service.listStatus(), descriptor: { protocolVersion: descriptor.protocolVersion, coordinatorDeviceId: descriptor.coordinatorDeviceId, epoch } })); // CHANGE
    } finally { release(); await processing; t.mock.restoreAll(); } // NEW
}); // NEW

test('startup leaves an unchanged unopened garden deferred until it is selected', async t => { // NEW
    const timings = [], f = await fixture(t, 'A', { capabilities: { peerProposals: false, handoff: false, takeover: false, communities: false, backup: false }, onCollaborationTiming: sample => timings.push(sample) }), { result } = await setup(f); // CHANGE
    await f.service.stop(); await f.service.start(); timings.length = 0; await f.service.poll(); // NEW
    assert.equal(f.service.isProjectReady(result.shareId), false); assert.equal(timings.some(sample => sample.phase === 'read'), false); // NEW
    await Promise.all([f.service.prepareCanvas({ shareId: result.shareId }), f.service.prepareCanvas({ shareId: result.shareId })]); // NEW
    assert.equal(f.service.isProjectReady(result.shareId), true); assert.equal(f.service.listStatus()[0].verification.state, 'ready'); // NEW
    assert.equal(timings.filter(sample => sample.phase === 'read').length, 1); // NEW
}); // NEW

test('an incoming accepted head prepares an unopened garden and catches up its projection', async t => { // NEW
    const f = await fixture(t), { result } = await setup(f); await f.service.stop(); await f.service.start(); // NEW
    const profile = path.join(f.userDataPath, 'trellis-sharing'), canvas = (await readRegistrations(path.join(profile, 'canvases.json')))[0], keys = JSON.parse(await fs.readFile(path.join(profile, 'signing-key.json'), 'utf8')); // NEW
    const writeAtomic = async (filename, value) => { await fs.mkdir(path.dirname(filename), { recursive: true }); await fs.writeFile(filename + '.test-tmp', value); await fs.rename(filename + '.test-tmp', filename); }; // NEW
    const { writeImmutable } = await import('../src/main/trellis-file-persistence.js'); // NEW
    const writer = createCurrentStateStore({ canvas, deviceId: canvas.localDeviceId, keys, profile: path.join(f.root, 'remote-position'), writeAtomic, writeImmutable }); // NEW
    const { diffObjects } = await import('../src/main/trellis-collaboration-protocol.js'); const state = await writer.read(), changed = state.xml.replace('label="Board"', 'label="Incoming accepted edit"'); // NEW
    await writer.append({ userId: 'admin', sessionId: 'remote' }, 'save', diffObjects(state.xml, changed)); await f.service.poll(); // NEW
    assert.equal(f.service.isProjectReady(result.shareId), true); assert.match(await fs.readFile(canvas.diagramPath, 'utf8'), /Incoming accepted edit/); // NEW
}); // NEW

test('v6 setup isolates records, keeps a backup, and permits local saving after transport stops', async t => { // CHANGE
    const f = await fixture(t), original = xml(), { result: shared } = await setup(f, original); // CHANGE
    assert.equal(shared.protocolVersion, 6); assert.match(shared.folderId, /^trellis-v6-/); // CHANGE
    const ignores = (await fs.readFile(path.join(shared.folderPath, '.stignore'), 'utf8')).split(/\r?\n/); assert.equal(ignores.includes('!/' + path.basename(shared.diagramPath)), false); // CHANGE
    await f.service.stop(); // NEW
    const local = await f.service.collaborationAction(1, { shareId: shared.shareId, kind: 'save', baseXml: shared.xml, xml: shared.xml.replace('label="Board"', 'label="Local edit"') }); // NEW
    assert.equal(local.ok, true); assert.match(await fs.readFile(shared.diagramPath, 'utf8'), /Local edit/); // NEW
    const backup = path.join(f.userDataPath, 'trellis-sharing', 'recovery', shared.shareId, path.basename(shared.diagramPath)); assert.equal(await fs.readFile(backup, 'utf8'), original); // CHANGE: setup retains the original input while the managed project records its new provenance.
    const known = await f.service.shareInfo({ diagramPath: shared.diagramPath }); assert.equal(known.managed, true); // NEW
}); // NEW
test('approval completion requires the signed acknowledgement for that exact request', async t => { // NEW
    const a = await fixture(t, 'A'), b = await fixture(t, 'B'), { result } = await setup(a); // NEW
    const invitation = await a.service.createInviteBlock(1, { shareId: result.shareId, inviteId: 'invite-1', code: 'ABCDE' }); // NEW
    const joined = await b.service.joinCanvas({ block: invitation.block }); // NEW
    const first = await a.service.requestMembership(1, { shareId: result.shareId, operation: 'approve', reply: joined.reply }); // NEW
    const repeated = await a.service.requestMembership(1, { shareId: result.shareId, operation: 'approve', reply: joined.reply }); // NEW
    const directory = path.join(result.folderPath, '.trellis/collaboration-v6/submissions/outcomes', 'initial-' + device('A'), device('A')); // CHANGE
    await fs.copyFile(path.join(directory, '000000000001.json'), path.join(directory, '000000000002.json')); // CHANGE: an authentic receipt for a different exact slot grants no acceptance.
    await assert.rejects(a.service.listRequests(1, { shareId: result.shareId, requestId: repeated.requestId }), /Invalid peer acceptance outcome/); // CHANGE
}); // CHANGE
test('diagram parser supports compressed pages and rejects unsafe or duplicate page identities', () => { // CHANGE
    const current = xml({ owner: 'admin' });
    const compressed = zlib.deflateRawSync(Buffer.from(encodeURIComponent(current))).toString('base64');
    const state = inspectDiagram('<mxfile><diagram id="page">' + compressed + '</diagram></mxfile>');
    assert.equal(state.store.users[0].id, 'admin');
    assert.equal(hasCanvasAccess(state, 'alice'), true);
    assert.throws(() => inspectDiagram('<mxfile><diagram id="a">' + xml() + '</diagram><diagram id="a">' + xml() + '</diagram></mxfile>'), /unique(?: safe)? page/); // CHANGE: shared content validation also requires safe page identifiers.
    assert.throws(() => inspectDiagram('<!DOCTYPE foo [<!ENTITY x SYSTEM "file:///secret">]><mxGraphModel/>'), /Document entities are disabled/); // CHANGE: preserve rejection coverage with the shared validator's precise error.
});
test('startup is single-flight, private, pinned, and removes unrelated defaults', async t => {
    const f = await fixture(t);
    await Promise.all([f.service.start(), f.service.start(), f.service.start()]);
    assert.equal(f.spawnCount(), 1);
    const launch = f.calls.find(call => call.args);
    assert.ok(launch.args.includes('--no-upgrade'));
    assert.equal(launch.opts.windowsHide, true);
    assert.ok(launch.args.every(arg => !arg.includes('apikey')));
    assert.equal(f.config().folders.length, 0);
    const publicInfo = await f.service.shareInfo({});
    assert.equal(publicInfo.deviceId, device('A'));
    assert.equal(JSON.stringify(publicInfo).includes('privateKey'), false);
    assert.equal(JSON.stringify(publicInfo).includes('apiKey'), false);
});

test('unmanaged share lookup does not launch Syncthing or register a folder', async t => { // CHANGE
    const f = await fixture(t), result = await f.service.shareInfo({ diagramPath: path.join(f.root, 'local.drawio') }); // CHANGE
    assert.equal(result.ok, true); assert.equal(result.managed, false); assert.equal(f.spawnCount(), 0); // CHANGE
    assert.equal(f.calls.some(call => call.endpoint || call.startup), false); // CHANGE
}); // CHANGE
test('managed setup moves a verified original and copies only explicitly referenced assets', async t => {
    const f = await fixture(t);
    await fs.writeFile(path.join(f.root, 'photo.png'), 'image bytes');
    await fs.writeFile(path.join(f.root, 'unrelated.txt'), 'private');
    const { source, result } = await setup(f, xml({ style: 'image=photo.png;' }));
    await assert.rejects(fs.access(source));
    assert.equal(await fs.readFile(path.join(f.root, 'unrelated.txt'), 'utf8'), 'private');
    assert.match(result.xml, /image=assets\//);
    assert.equal((await fs.readdir(path.join(result.folderPath, 'assets'))).length, 1);
    const asset = path.join(result.folderPath, 'assets', (await fs.readdir(path.join(result.folderPath, 'assets')))[0]); // NEW
    assert.equal(await f.service.isManagedAssetRequest(1, pathToFileURL(asset).href), true);
    assert.equal(await f.service.isManagedAssetRequest(999, pathToFileURL(asset).href), false);
    assert.equal(await f.service.isManagedAssetRequest(1, pathToFileURL(path.join(f.root, 'photo.png')).href), false);
    assert.equal(await fs.readFile(result.diagramPath, 'utf8'), result.xml);
    assert.equal(f.calls.some(call => call.startup === true), true);
    assert.equal((await fs.readdir(result.folderPath)).includes('unrelated.txt'), false);
    assert.ok((await fs.readFile(path.join(result.folderPath, '.stignore'), 'utf8')).split(/\r?\n/).includes('**')); // CHANGE
});
test('missing referenced asset leaves the original usable and no registered share', async t => {
    const f = await fixture(t);
    const source = path.join(f.root, 'original.drawio');
    const content = xml({ style: 'image=missing.png;' });
    await fs.writeFile(source, content);
    f.service.setContext(1, { diagramPath: source, diagramId: 'diagram-1', userId: 'admin' });
    await assert.rejects(f.service.setupCanvas(1, { diagramPath: source, diagramId: 'diagram-1', xml: content }), /asset is missing/);
    assert.equal(await fs.readFile(source, 'utf8'), content);
    assert.equal(f.service.hasCanvases(), false);
});
test('invite blocks exclude local paths; join produces a reply and rejects duplicate setup', async t => {
    const a = await fixture(t, 'A');
    const b = await fixture(t, 'B');
    const { result } = await setup(a);
    const block = await a.service.createInviteBlock(1, { shareId: result.shareId, inviteId: 'invite-1', code: 'ABCDE' });
    const invite = decodeBlock('INVITE', block.block);
    assert.equal(invite.email, 'invite@example.org');
    assert.equal(invite.senderDeviceId, device('A')); // NEW
    assert.equal(invite.coordinatorDeviceId, device('A')); // NEW
    assert.equal(invite.folderPath, undefined);
    const joined = await b.service.joinCanvas({ block: block.block, senderEmail: 'sender@example.org' });
    assert.equal(decodeBlock('REPLY', joined.reply).deviceId, device('B'));
    assert.equal((await b.service.resumeJoin({ shareId: result.shareId, inviteId: 'invite-1' })).reply, joined.reply); // NEW: a restart resumes the same signed approval payload.
    await assert.rejects(b.service.resumeJoin({ shareId: result.shareId, inviteId: 'another-invite' }), /different invitation/); // NEW
    const renewed = encodeBlock('INVITE', { ...invite, code: 'RENEWED', codeHash: 'renewed-hash', expiresAt: invite.expiresAt + 86400000 }); // NEW
    assert.equal(decodeBlock('REPLY', (await b.service.resumeJoin({ shareId: result.shareId, inviteId: 'invite-1', block: renewed })).reply).codeHash, 'renewed-hash'); // NEW
    await assert.rejects(b.service.resumeJoin({ shareId: result.shareId, inviteId: 'invite-1', block: encodeBlock('INVITE', { ...invite, pendingUserId: 'other-user' }) }), /does not match/); // NEW
    const fresh = { ...invite, inviteId: 'fresh-invite', pendingUserId: 'fresh-user' }; // NEW
    await assert.rejects(b.service.resumeJoin({ shareId: result.shareId, inviteId: fresh.inviteId, block: encodeBlock('INVITE', { ...fresh, email: 'other@example.org' }) }), /does not match/); // NEW
    await assert.rejects(b.service.resumeJoin({ shareId: result.shareId, inviteId: fresh.inviteId, block: encodeBlock('INVITE', { ...fresh, genesisCoordinatorPublicKey: 'foreign-key' }) }), /does not match/); // NEW
    const replacement = decodeBlock('REPLY', (await b.service.resumeJoin({ shareId: result.shareId, inviteId: fresh.inviteId, block: encodeBlock('INVITE', fresh) })).reply); assert.equal(replacement.userId, fresh.pendingUserId); assert.equal((await b.service.listCanvases())[0].joinInviteId, fresh.inviteId); // NEW
    await assert.rejects(b.service.resumeJoin({ shareId: result.shareId, inviteId: 'invite-1' }), /different invitation/); // NEW
    assert.equal((await b.service.listCanvases()).length, 1); // NEW
    await assert.rejects(b.service.joinCanvas({ block: block.block }), /already joined/);
    await assert.rejects(b.service.joinCanvas({ block: encodeBlock('INVITE', { ...invite, shareId: 'expired', expiresAt: 0 }) }), /expired/);
});
test('interrupted join configuration retains a reloadable pending registration without adopting unrelated folders', async t => { // NEW
    const a = await fixture(t, 'A'), b = await fixture(t, 'B'), { result } = await setup(a); // NEW
    const invitation = await a.service.createInviteBlock(1, { shareId: result.shareId, inviteId: 'invite-1', code: 'ABCDE' }); // NEW
    await b.service.start(); b.setConfigurationFail(true); await assert.rejects(b.service.joinCanvas({ block: invitation.block }), /Configuration cleanup failed/); // NEW
    const restored = createSyncthingService({ userDataPath: b.userDataPath, documentsPath: path.join(b.root, 'documents') }); // NEW
    const [pending] = await restored.listCanvases(); assert.equal(pending.shareId, result.shareId); assert.equal(pending.pending, true); assert.deepEqual(restored.getRegistrationIssues(), []); // NEW
    b.setConfigurationFail(false); assert.ok((await b.service.resumeJoin({ shareId: result.shareId, inviteId: 'invite-1' })).reply); assert.equal((await b.service.listCanvases()).length, 1); // NEW
    const unrelated = decodeBlock('INVITE', invitation.block); unrelated.shareId = 'unrelated'; unrelated.folderId = 'trellis-v6-unrelated'; // NEW
    const folder = path.join(b.root, 'documents/Trellis/Shared Canvases/unrelated'); await fs.mkdir(folder, { recursive: true }); await fs.writeFile(path.join(folder, 'keep.txt'), 'retain'); // NEW
    await assert.rejects(b.service.joinCanvas({ block: encodeBlock('INVITE', unrelated) }), /destination folder already exists/); assert.equal(await fs.readFile(path.join(folder, 'keep.txt'), 'utf8'), 'retain'); // NEW
}); // NEW
test('approval validates admin identity, links device to pending user, and rejects replay', async t => {
    const a = await fixture(t, 'A');
    const b = await fixture(t, 'B');
    const { result } = await setup(a);
    const block = await a.service.createInviteBlock(1, { shareId: result.shareId, inviteId: 'invite-1', code: 'ABCDE' });
    const joined = await b.service.joinCanvas({ block: block.block });
    const request = await a.service.requestMembership(1, { shareId: result.shareId, operation: 'approve', reply: joined.reply });
    const requests = await a.service.listRequests(1, { shareId: result.shareId });
    assert.equal(requests.requests.find(item => item.id === request.requestId).status, 'applied');
    assert.ok(requests.members.some(member => member.deviceId === device('B') && member.userId === 'invite-user'));
    assert.equal(foldersFor(a).some(folder => folder.devices.some(peer => peer.deviceID === device('B'))), true);
    a.service.setContext(2, { diagramPath: result.diagramPath, diagramId: 'diagram-1', userId: 'alice' });
    await assert.rejects(a.service.requestMembership(2, { shareId: result.shareId, operation: 'remove', targetDeviceId: device('B') }), /admin/);
    const duplicate = await a.service.requestMembership(1, { shareId: result.shareId, operation: 'approve', reply: joined.reply });
    assert.equal((await a.service.listRequests(1, { shareId: result.shareId })).requests.find(item => item.id === duplicate.requestId).status, 'rejected');
});
test('content-derived invitation claims validate account setup before creating a signed role', async t => { // NEW
    const f = await fixture(t), before = xml().replace('id="board"', 'id="board" garden_module="1" trellis_references_json="' + escape(JSON.stringify(globalThis.TrellisReferenceCore.newStore({}))) + '"').replace('</root>', '<object id="team" team_module="1" trellis_garden_module_id="board" trellis_owner_user_id="admin"><mxCell vertex="1" parent="board"/></object></root>'), { result } = await setup(f, before); // CHANGE
    const document = inspectDiagram(result.xml), roster = document.store; roster.users.push({ id: 'invite-user', name: 'Invited gardener', email: 'invite@example.org', portableIdentityId: 'identity-invite-user' }); roster.pendingUsers = []; roster.invites = roster.invites.map(invite => ({ ...invite, status: 'accepted' })); // NEW
    for (const cell of document.cells) if (cell.node.hasAttribute('trellis_users_json')) cell.node.setAttribute('trellis_users_json', JSON.stringify(roster)); // NEW
    const after = document.document.serialize().replace('</root>', '<object id="invited-role" trellis_role_user_id="invite-user" trellis_role_garden_module_id="board" trellis_role_team_module_id="team"><mxCell vertex="1" parent="team" style="role_card=1;"/></object></root>'); // NEW
    f.service.setContext(2, { diagramPath: result.diagramPath, diagramId: 'diagram-1', userId: 'invite-user' }); // NEW
    const denied = await f.service.collaborationAction(2, { shareId: result.shareId, kind: 'claim', baseXml: result.xml, xml: after.replace('&quot;id&quot;:&quot;invite-user&quot;,&quot;name&quot;', '&quot;id&quot;:&quot;invite-user&quot;,&quot;admin&quot;:true,&quot;name&quot;'), usersPolicyAction: true }); assert.equal(denied.ok, false); // NEW
    const claimed = await f.service.collaborationAction(2, { shareId: result.shareId, kind: 'claim', baseXml: result.xml, xml: after, usersPolicyAction: true }); assert.equal(claimed.ok, true, claimed.reason); // NEW
    const descriptor = await f.service.libraryDescriptor(result.shareId), keys = JSON.parse(await fs.readFile(path.join(f.userDataPath, 'trellis-sharing/signing-key.json'), 'utf8')); // CHANGE
    const coreOptions = { canvas: { ...descriptor, folderPath: path.dirname(result.diagramPath), diagramPath: result.diagramPath }, deviceId: device('A'), keys, profile: path.join(f.root, 'checkpoint-reader'), writeAtomic, writeImmutable }; // CHANGE
    const checkpointed = createCurrentStateStore(coreOptions); await checkpointed.checkpoint(); // CHANGE
    const cold = createCurrentStateStore({ ...coreOptions, profile: path.join(f.root, 'cold-checkpoint-reader') }); assert.ok((await cold.read()).holds.length > 0); // CHANGE: a signed invitation claim may name the exact not-yet-created role from its validated account transition.
    const head = JSON.parse(await fs.readFile(path.join(checkpointed.directory, 'heads', device('A') + '.json'), 'utf8')).payload, checkpoint = JSON.parse(await fs.readFile(path.join(checkpointed.directory, 'checkpoints', head.checkpointId + '.json'), 'utf8')).payload; // CHANGE
    const prospective = { ...checkpoint.state.holds[0], key: '["","invited-role"]' }; checkpoint.state.holds.push(prospective); // CHANGE
    validateCurrentCheckpoint(checkpoint, head, checkpoint.state.snapshotHash, coreOptions.canvas); // CHANGE
    prospective.key = '["","unrelated-role"]'; assert.throws(() => validateCurrentCheckpoint(checkpoint, head, checkpoint.state.snapshotHash, coreOptions.canvas), /Invalid checkpoint editing hold/); // CHANGE
    const saved = await f.service.collaborationAction(2, { shareId: result.shareId, kind: 'save', proposalId: 'invitation-setup', baseXml: result.xml, xml: after }); assert.equal(saved.ok, true, saved.reason); // NEW
    assert.ok(inspectDiagram(await fs.readFile(result.diagramPath, 'utf8')).cells.some(cell => cell.id === 'invited-role')); // NEW
}); // NEW

test('read-only visitor invitations qualify for native device approval without editing capabilities', async t => { // NEW
    const a = await fixture(t, 'A'), b = await fixture(t, 'B'); // NEW
    const content = xml({ grants: [] }); // CHANGE
    const state = inspectDiagram(content); assert.equal(hasCanvasAccess(state, 'invite-user'), true); // CHANGE
    state.cells.find(cell => cell.id === 'board').node.removeAttribute('trellis_access_grants_json'); assert.equal(hasCanvasAccess(inspectDiagram(state.document.serialize()), 'invite-user'), false); // CHANGE
    const { result } = await setup(a, content), invitation = await a.service.createInviteBlock(1, { shareId: result.shareId, inviteId: 'invite-1', code: 'ABCDE' }), joined = await b.service.joinCanvas({ block: invitation.block }); // NEW
    const request = await a.service.requestMembership(1, { shareId: result.shareId, operation: 'approve', reply: joined.reply }); // NEW
    const entry = (await a.service.listRequests(1, { shareId: result.shareId, requestId: request.requestId })).requests[0]; assert.equal(entry.status, 'applied', entry.reason); // NEW
}); // NEW
function foldersFor(f) { return f.config().folders; }
test('three-device manifests form a mesh and retain queued remote-admin changes while coordinator is offline', async t => {
    const a = await fixture(t, 'A');
    const b = await fixture(t, 'B');
    const c = await fixture(t, 'C');
    const { result } = await setup(a);
    const block = await a.service.createInviteBlock(1, { shareId: result.shareId, inviteId: 'invite-1', code: 'ABCDE' });
    const bobInvite = await a.service.createDeviceInvite(1, { shareId: result.shareId, userId: 'bob' }); // CHANGE
    const joinB = await b.service.joinCanvas({ block: bobInvite.block }); // CHANGE
    const joinC = await c.service.joinCanvas({ block: block.block });
    await a.service.requestMembership(1, { shareId: result.shareId, operation: 'approve', reply: joinB.reply });
    await a.service.requestMembership(1, { shareId: result.shareId, operation: 'approve', reply: joinC.reply });
    for (const f of [b, c]) {
        const local = f.service.listStatus()[0];
        await fs.writeFile(local.diagramPath, result.xml);
        await copyCommitted(path.join(result.folderPath, '.trellis'), path.join(path.dirname(local.diagramPath), '.trellis')); // CHANGE: copy only committed transport records.
        await f.service.poll();
        assert.equal(f.config().folders[0].devices.length, 3);
        assert.ok(f.config().devices.every(peer => peer.introducer === false));
    }
    const bCanvas = b.service.listStatus()[0];
    b.service.setContext(1, { diagramPath: bCanvas.diagramPath, diagramId: 'diagram-1', userId: 'bob' });
    const pending = await b.service.requestMembership(1, { shareId: result.shareId, operation: 'remove', targetDeviceId: device('C') });
    assert.equal((await b.service.listRequests(1, { shareId: result.shareId })).requests.find(item => item.id === pending.requestId).status, 'pending');
    // Copy the immutable request to simulate eventual transport after the coordinator reconnects.
    await copyCommitted(path.join(path.dirname(bCanvas.diagramPath), '.trellis', 'collaboration-v6', 'submissions'), path.join(result.folderPath, '.trellis', 'collaboration-v6', 'submissions')); // CHANGE: copy only committed transport records.
    await a.service.poll();
    await copyCommitted(path.join(result.folderPath, '.trellis'), path.join(path.dirname(bCanvas.diagramPath), '.trellis')); await b.service.poll(); // CHANGE
    assert.equal((await b.service.listRequests(1, { shareId: result.shareId, requestId: pending.requestId })).requests[0].status, 'applied'); // CHANGE
    assert.equal(a.config().folders[0].devices.some(peer => peer.deviceID === device('C')), false);
});

test('pending invitation approval rechecks the sender and lets them revoke after losing garden access', async t => { // CHANGE
    const a = await fixture(t, 'A'), b = await fixture(t, 'B'); // CHANGE
    const initial = inspectDiagram(xml({ store: { pendingUsers: [], invites: [] }, grants: [] })); // CHANGE
    const garden = initial.cells.find(cell => cell.id === 'board').node; // CHANGE
    garden.setAttribute('garden_module', '1'); garden.setAttribute('trellis_references_json', JSON.stringify(globalThis.TrellisReferenceCore.newStore({}))); // CHANGE: invitation tests use current garden definitions.
    garden.setAttribute('trellis_access_grants_json', JSON.stringify([{ userId: 'alice', preset: 'gardener' }])); // CHANGE
    const { result } = await setup(a, initial.document.serialize()); // CHANGE
    const invited = inspectDiagram(result.xml); // CHANGE
    const invite = { id: 'gardener-invite', pendingUserId: 'new-member', email: 'new@example.org', scopeCellIds: ['board'], preset: 'visitor', capabilities: [], createdBy: 'alice', status: 'pending', expiresAt: fixtureInviteExpiry }; // CHANGE
    invited.store.invites.push(invite); invited.store.pendingUsers.push({ id: invite.pendingUserId, email: invite.email, invitedBy: 'alice' }); // CHANGE
    const roster = invited.cells.find(cell => cell.id === '1').node, target = invited.cells.find(cell => cell.id === 'board').node; // CHANGE
    roster.setAttribute('trellis_users_json', JSON.stringify(invited.store)); // CHANGE
    target.setAttribute('trellis_access_grants_json', JSON.stringify([{ userId: 'alice', preset: 'gardener' }, { userId: invite.pendingUserId, preset: 'visitor' }])); // CHANGE
    a.service.setContext(2, { diagramPath: result.diagramPath, diagramId: 'diagram-1', userId: 'alice' }); // CHANGE
    const submit = async (callerId, id, content, baseXml) => a.service.collaborationAction(callerId, { kind: 'save', shareId: result.shareId, proposalId: id, baseXml, xml: content, usersPolicyAction: true }); // CHANGE
    const created = await submit(2, 'gardener-created-invite', invited.document.serialize(), result.xml); // CHANGE
    assert.equal(created.ok, true, created.reason); // CHANGE
    const prepared = await a.service.createInviteBlock(2, { shareId: result.shareId, inviteId: invite.id, code: 'ABCDE' }); // CHANGE
    const joined = await b.service.joinCanvas({ block: prepared.block }); // CHANGE
    target.setAttribute('trellis_access_grants_json', JSON.stringify([{ userId: 'alice', preset: 'visitor' }, { userId: invite.pendingUserId, preset: 'visitor' }])); // CHANGE
    await save(a, result, invited.document.serialize()); // CHANGE
    await assert.rejects(a.service.createInviteBlock(2, { shareId: result.shareId, inviteId: invite.id, code: 'ABCDE' }), /role below yours/); // CHANGE
    const approval = await a.service.requestMembership(1, { shareId: result.shareId, operation: 'approve', reply: joined.reply }); // CHANGE
    const response = (await a.service.listRequests(1, { shareId: result.shareId, requestId: approval.requestId })).requests[0]; // CHANGE
    assert.equal(response.status, 'rejected'); assert.match(response.reason, /role below yours/); // CHANGE
    const baseXml = await fs.readFile(result.diagramPath, 'utf8'); // CHANGE
    target.setAttribute('trellis_access_grants_json', JSON.stringify([{ userId: 'alice', preset: 'visitor' }])); // CHANGE
    invite.status = 'revoked'; invited.store.pendingUsers = []; roster.setAttribute('trellis_users_json', JSON.stringify(invited.store)); // CHANGE
    const cleaned = await submit(2, 'gardener-revoked-invite', invited.document.serialize(), baseXml); // CHANGE
    assert.equal(cleaned.ok, true, cleaned.reason); // CHANGE
    assert.equal(inspectDiagram(cleaned.xml).store.invites[0].status, 'revoked'); // CHANGE
}); // CHANGE
test('disabled collaborators are removed but open access preserves effective membership', async t => {
    const a = await fixture(t, 'A');
    const b = await fixture(t, 'B');
    const { result } = await setup(a, xml()); // CHANGE
    const block = await a.service.createInviteBlock(1, { shareId: result.shareId, inviteId: 'invite-1', code: 'ABCDE' });
    const joined = await b.service.joinCanvas({ block: block.block });
    await a.service.requestMembership(1, { shareId: result.shareId, operation: 'approve', reply: joined.reply });
    const state = inspectDiagram(result.xml);
    state.store.pendingUsers = [];
    state.store.invites[0].status = 'accepted';
    state.store.users.push({ id: 'invite-user', name: 'Invited', email: 'invite@example.org', disabled: false, portableIdentityId: 'identity-invite-user' }); // CHANGE
    state.cells.find(cell => cell.id === '1').node.setAttribute('trellis_users_json', JSON.stringify(state.store)); // CHANGE
    a.service.setContext(2, { diagramPath: result.diagramPath, diagramId: 'diagram-1', userId: 'invite-user' }); // CHANGE
    const accepted = await a.service.collaborationAction(2, { shareId: result.shareId, kind: 'save', proposalId: 'accept-invitation', baseXml: result.xml, xml: state.document.serialize(), usersPolicyAction: true }); // CHANGE
    assert.equal(accepted.ok, true, accepted.reason); // CHANGE
    await save(a, result, xml({ store: state.store, grants: [], open: true })); // CHANGE
    await a.service.poll();
    assert.equal((await a.service.listRequests(1, { shareId: result.shareId })).members.length, 2);
    state.store.users.find(user => user.id === 'invite-user').disabled = true;
    await save(a, result, xml({ store: state.store, grants: [], open: true })); // CHANGE
    await a.service.poll();
    assert.equal((await a.service.listRequests(1, { shareId: result.shareId })).members.length, 1);
});
test('history export requires the saved file hash and validates immutable imports', async t => {
    const f = await fixture(t);
    const { result } = await setup(f);
    const reset = await f.service.importHistory(1, { archive: true, shareId: result.shareId }); // NEW
    const revision = await f.histories.run('record', { diagramId: 'diagram-1', xml: result.xml, forceFull: true, metadata: { id: 'revision-1', actorUserId: 'alice', timestamp: Date.now() + 1000 } }); // NEW
    const entry = { revision, snapshot: { snapshotId: revision.id } }; // CHANGE
    await assert.rejects(f.service.exportHistory(1, { shareId: result.shareId, savedHash: 'bad', entries: [entry] }), /saved garden project/); // CHANGE
    await assert.rejects(f.service.exportHistory(1, { shareId: result.shareId, savedHash: digest(result.xml), entries: [{ ...entry, revision: { ...entry.revision, timestamp: undefined } }] }), /Invalid shared/); // NEW
    await f.service.exportHistory(1, { shareId: result.shareId, savedHash: digest(result.xml), entries: [entry] });
    await f.service.exportHistory(1, { shareId: result.shareId, savedHash: digest(result.xml), entries: [entry] });
    const imported = await f.service.importHistory(1, { archive: true, shareId: result.shareId });
    assert.equal(imported.entries[0].revision.actorUserId, 'alice');
    assert.equal((await f.service.importHistory(1, { archive: true, shareId: result.shareId, knownIds: ['revision-1'] })).entries.length, 0);
    const filename = path.join(result.folderPath, '.trellis', 'history-v2', reset.generation, 'records', 'revision-1.json');
    const record = JSON.parse(await fs.readFile(filename, 'utf8')); // CHANGE: history records retain their signed wire format.
    record.payload.entry.revision.actorUserId = 'forged'; // CHANGE
    await fs.writeFile(filename, JSON.stringify(record));
    assert.equal((await f.service.importHistory(1, { archive: true, shareId: result.shareId })).errors.length, 1);
});
test('forged membership is rejected and stopped services show unknown connection counts', async t => {
    const f = await fixture(t);
    const { result } = await setup(f);
    await f.service.poll();
    const generated = crypto.generateKeyPairSync('ed25519');
    const record = signRecord({ schema: 1, shareId: result.shareId, diagramId: 'diagram-1', version: 2, coordinatorDeviceId: device('A'), members: [] }, generated.privateKey);
    await fs.writeFile(path.join(result.folderPath, '.trellis', 'membership', '000000000002.json'), JSON.stringify(record));
    await f.service.poll();
    assert.match(f.service.listStatus()[0].reason, /signature/);
    await f.service.stop();
    assert.equal(f.service.listStatus()[0].connectedCollaborators, null);
    assert.equal(f.service.listStatus()[0].state, 'unavailable');
});

test('additional-device invitations preserve existing accounts, rotate independently, and count distinct users', async t => {
    const a = await fixture(t, 'A');
    const b = await fixture(t, 'B');
    const c = await fixture(t, 'C');
    const d = await fixture(t, 'D');
    const { result } = await setup(a);
    const setup1 = await a.service.createDeviceInvite(1, { shareId: result.shareId, userId: 'alice' });
    const joinedB = await b.service.joinCanvas({ block: setup1.block });
    await a.service.requestMembership(1, { shareId: result.shareId, operation: 'approve', reply: joinedB.reply });
    const replay = await c.service.joinCanvas({ block: setup1.block });
    const rejected = await a.service.requestMembership(1, { shareId: result.shareId, operation: 'approve', reply: replay.reply });
    assert.match((await a.service.listRequests(1, { shareId: result.shareId })).requests.find(request => request.id === rejected.requestId).reason, /already used/);
    const setup2 = await a.service.createDeviceInvite(1, { shareId: result.shareId, userId: 'alice' });
    const joinedD = await d.service.joinCanvas({ block: setup2.block });
    await a.service.requestMembership(1, { shareId: result.shareId, operation: 'approve', reply: joinedD.reply });
    a.connections[device('B')] = { connected: true };
    a.connections[device('D')] = { connected: true };
    await a.service.poll();
    assert.equal(a.service.listStatus()[0].connectedCollaborators, 1);
    assert.equal((await a.service.listRequests(1, { shareId: result.shareId })).members.filter(member => member.userId === 'alice').length, 2);
    assert.equal(inspectDiagram(await fs.readFile(result.diagramPath, 'utf8')).store.users.filter(user => user.id === 'alice').length, 1);
});

test('resending a Users invitation invalidates device replies prepared with the old code', async t => {
    const a = await fixture(t, 'A');
    const b = await fixture(t, 'B');
    const store = inspectDiagram(xml()).store;
    store.invites[0].codeSalt = 'salt';
    store.invites[0].codeHash = inviteFingerprint('ABCDE', 'salt');
    const { result } = await setup(a, xml({ store }));
    const block = await a.service.createInviteBlock(1, { shareId: result.shareId, inviteId: 'invite-1', code: 'ABCDE' });
    const joined = await b.service.joinCanvas({ block: block.block });
    store.invites[0].codeHash = inviteFingerprint('NEWCODE', 'salt');
    await save(a, result, xml({ store })); // CHANGE
    await assert.rejects(a.service.createInviteBlock(1, { shareId: result.shareId, inviteId: 'invite-1', code: 'ABCDE' }), /rotated/);
    const approval = await a.service.requestMembership(1, { shareId: result.shareId, operation: 'approve', reply: joined.reply });
    assert.equal((await a.service.listRequests(1, { shareId: result.shareId })).requests.find(request => request.id === approval.requestId).status, 'rejected');
});

test('receiving a pre-approval manifest does not revoke or pause a pending join', async t => {
    const a = await fixture(t, 'A');
    const b = await fixture(t, 'B');
    const { result } = await setup(a);
    const block = await a.service.createInviteBlock(1, { shareId: result.shareId, inviteId: 'invite-1', code: 'ABCDE' });
    const joined = await b.service.joinCanvas({ block: block.block });
    const remoteFolder = path.dirname(joined.diagramPath);
    await copyCommitted(path.join(result.folderPath, '.trellis'), path.join(remoteFolder, '.trellis')); // CHANGE: copy only committed transport records.
    await b.service.poll();
    assert.equal(b.service.listStatus()[0].state, 'awaitingApproval');
    assert.equal(b.config().folders[0].paused, false);
    await a.service.requestMembership(1, { shareId: result.shareId, operation: 'approve', reply: joined.reply });
    await copyCommitted(path.join(result.folderPath, '.trellis'), path.join(remoteFolder, '.trellis')); // CHANGE: copy only committed transport records.
    await fs.writeFile(joined.diagramPath, result.xml);
    await b.service.poll();
    assert.equal(b.service.listStatus()[0].pending, false);
    assert.equal(b.config().folders[0].paused, false);
});


test('managed rename retains sharing identity while excluding the local projection', async t => { // CHANGE
    const f = await fixture(t);
    const { result } = await setup(f);
    const renamed = path.join(result.folderPath, 'Renamed.drawio');
    await fs.rename(result.diagramPath, renamed);
    const info = await f.service.shareInfo({ diagramPath: renamed });
    assert.equal(info.shareId, result.shareId);
    assert.equal(info.diagramPath, renamed);
    assert.equal((await fs.readFile(path.join(result.folderPath, '.stignore'), 'utf8')).split(/\r?\n/).includes('!/Renamed.drawio'), false); // CHANGE
});

test('a verified branded helper waits for the notice on identity creation and starts with the approved filename', async t => {
    const displayed = Promise.withResolvers(), dismissed = Promise.withResolvers();
    const f = await fixture(t, 'A', { beforeLaunch: name => { displayed.resolve(name); return dismissed.promise; } });
    const folder = path.join(f.root, 'binaries', 'win32-x64');
    const manifest = JSON.parse(await fs.readFile(path.join(folder, 'manifest.json')));
    const branded = path.join(folder, 'Trellis Sync.exe');
    await fs.writeFile(branded, 'branded binary');
    await fs.writeFile(path.join(folder, 'manifest.json'), JSON.stringify({
        ...manifest, binaryName: 'Trellis Sync.exe', upstreamBinarySha256: manifest.binarySha256, binarySha256: digest(Buffer.from('branded binary'))
    }));
    const identity = f.service.getTransportIdentity();
    assert.equal(await displayed.promise, 'Trellis Sync.exe');
    assert.equal(f.spawnCount(), 0);
    dismissed.resolve();
    assert.equal((await identity).deviceId, device('A'));
    assert.equal(f.calls.find(call => call.executable).executable, branded);
    await f.service.stop();
    await fs.writeFile(branded, 'modified');
    await assert.rejects(f.service.start(), /integrity/);
    assert.equal(f.spawnCount(), 1);
});

test('a helper changed during the notice is rejected before launch', async t => {
    const f = await fixture(t, 'A', { beforeLaunch: async name => {
        await fs.writeFile(path.join(f.root, 'binaries', 'win32-x64', name), 'replaced while waiting');
        return true;
    } });
    await assert.rejects(f.service.start(), /integrity/);
    assert.equal(f.spawnCount(), 0);
});

test('stop while the first notice is open cancels startup before generating a new device', async t => {
    const displayed = Promise.withResolvers(), dismissed = Promise.withResolvers();
    const f = await fixture(t, 'A', { beforeLaunch: name => { displayed.resolve(name); return dismissed.promise; } });
    await fs.unlink(path.join(f.userDataPath, 'trellis-sharing', 'syncthing', 'config.xml'));
    const pending = f.service.start();
    assert.equal(await displayed.promise, 'syncthing.exe');
    await f.service.stop();
    dismissed.resolve();
    await assert.rejects(pending, /cancelled/);
    assert.equal(f.spawnCount(), 0);
});

test('tampered binaries and unsupported architectures never launch', async t => {
    const f = await fixture(t, 'A', { beforeLaunch: () => assert.fail('Unverified helpers must not trigger a notice') });
    await fs.writeFile(path.join(f.root, 'binaries', 'win32-x64', 'syncthing.exe'), 'modified binary');
    await assert.rejects(f.service.start(), /integrity/);
    assert.equal(f.spawnCount(), 0);
    const unsupported = createSyncthingService({ userDataPath: path.join(f.root, 'unsupported'), documentsPath: path.join(f.root, 'documents'), binaryRoot: path.join(f.root, 'binaries'), platform: 'win32', arch: 'ia32' });
    t.after(() => unsupported.stop());
    await assert.rejects(unsupported.start(), /unavailable/);
});

test('failed coordinator recovery restores the original registration and editable context', async t => {
    const f = await fixture(t);
    const { result } = await setup(f);
    await fs.writeFile(result.diagramPath, xml({ style: 'image=missing-recovery.png;' }));
    await assert.rejects(f.service.recovery(1, { shareId: result.shareId }), /asset is missing/);
    assert.equal(f.config().folders.find(folder => folder.id === result.folderId).paused, false);
    assert.equal((await f.service.listRequests(1, { shareId: result.shareId })).members.length, 1);
    assert.equal(f.service.listStatus().length, 1);
    assert.equal((await fs.readdir(result.folderPath)).includes('recovery-source.drawio'), false);
});

test('managed setup relocates relative HTML file links and retains web links', async t => { // NEW
    const f = await fixture(t);
    await fs.writeFile(path.join(f.root, 'notes.txt'), 'linked asset');
    const content = xml().replace('label="Board"', 'label="&lt;a href=&quot;notes.txt&quot;&gt;Notes&lt;/a&gt;&lt;a href=&quot;https://example.org&quot;&gt;Web&lt;/a&gt;"');
    const { result } = await setup(f, content);
    const label = inspectDiagram(result.xml).cells.find(cell => cell.id === 'board').node.getAttribute('label');
    assert.match(label, /href="assets\/[a-f0-9]{16}\.txt"/);
    assert.match(label, /href="https:\/\/example.org"/);
});

test('Quit during a pending startup response does not restore readiness or restart the child', async t => { // NEW
    const f = await fixture(t);
    let release;
    f.setStatusGate(new Promise(resolve => { release = resolve; }));
    const starting = f.service.start();
    const rejected = assert.rejects(starting, /cancelled/);
    while (!f.calls.some(call => call.endpoint === 'system/status')) await new Promise(resolve => setTimeout(resolve, 10));
    await f.service.stop();
    release();
    await rejected;
    assert.equal(f.spawnCount(), 1);
    f.setStatusGate(null);
    assert.equal((await f.service.start()).ok, true);
    assert.equal(f.spawnCount(), 2);
});

test('daemon crashes consume a bounded retry budget and explicit restart resets it', async t => { // NEW
    const f = await fixture(t);
    await f.service.start();
    for (let count = 2; count <= 4; count++) {
        f.crash();
        const deadline = Date.now() + 5000;
        while (f.spawnCount() < count && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
        assert.equal(f.spawnCount(), count);
        await f.service.start();
    }
    f.crash();
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(f.spawnCount(), 4);
    await f.service.stop();
    assert.equal((await f.service.start()).ok, true);
    assert.equal(f.spawnCount(), 5);
});

test('concurrent stops share one graceful shutdown and observe synchronous exit', async t => { // NEW
    const f = await fixture(t); await f.service.start(); // NEW
    const first = f.service.stop(); assert.equal(first, f.service.stop()); // NEW
    assert.deepEqual(await first, { ok: true, forced: false }); // NEW
    assert.equal(f.calls.filter(call => call.endpoint === 'system/shutdown').length, 1); // NEW
    assert.equal(f.processes[0].listenerCount('exit'), 0); // NEW: both the daemon owner and temporary observer released their listeners.
}); // NEW

test('unresponsive shutdown REST is bounded and forces only the owned daemon', async t => { // NEW
    const f = await fixture(t); await f.service.start(); // NEW
    let release; f.setShutdown(new Promise(resolve => { release = resolve; }), false); // NEW
    const before = Date.now(); const result = await f.service.stop({ deadline: before + 30 }); release(); // NEW
    assert.equal(result.forced, true); assert.equal(f.processes[0].kills, 1); assert.ok(Date.now() - before < 1500); // NEW
    assert.equal(f.processes[0].listenerCount('exit'), 0); // NEW
}); // NEW

test('a disconnected shutdown response still permits the daemon to finish gracefully', async t => { // NEW
    const f = await fixture(t); await f.service.start(); f.setShutdown(null, false, true); // NEW
    const stopping = f.service.stop({ deadline: Date.now() + 500 }); setTimeout(() => f.processes[0].emit('exit', 0), 30); // NEW
    assert.deepEqual(await stopping, { ok: true, forced: false }); assert.equal(f.processes[0].kills || 0, 0); // NEW
}); // NEW

test('a successful kill request without exit is reported as failed termination', async t => { // NEW
    const f = await fixture(t); await f.service.start(); f.setShutdown(null, false); f.setKillExits(false); // NEW
    const rejected = assert.rejects(f.service.stop({ deadline: Date.now() + 10 }), /did not exit/); // NEW
    await rejected; assert.equal(f.processes[0].kills, 1); await assert.rejects(f.service.start(), /previous Syncthing process/); f.setKillExits(true); f.setShutdown(null, true); // CHANGE
}); // NEW

test('Quit during identity generation observes its exit and never launches serve afterwards', async t => { // NEW
    const f = await fixture(t); await fs.rm(path.join(f.userDataPath, 'trellis-sharing/syncthing/config.xml')); // NEW
    const starting = f.service.start(), rejected = assert.rejects(starting, /cancelled/); // NEW
    while (!f.calls.some(call => call.args?.[0] === 'generate')) await new Promise(resolve => setTimeout(resolve, 5)); // NEW
    const concurrent = assert.rejects(f.service.start(), /cancelled/); // NEW: concurrent callers join generation rather than misidentifying it as a failed stop.
    await f.service.stop(); await Promise.all([rejected, concurrent]); assert.equal(f.spawnCount(), 1); // CHANGE
    assert.equal(f.calls.some(call => call.args?.[0] === 'serve'), false); assert.equal(f.processes[0].kills, 1); // NEW
}); // NEW

test('old startup replies cannot stop or clear a replacement daemon', async t => { // NEW
    const f = await fixture(t); let release; f.setStatusGate(new Promise(resolve => { release = resolve; })); // NEW
    const old = f.service.start(), rejected = assert.rejects(old, /cancelled/); // NEW
    while (!f.calls.some(call => call.endpoint === 'system/status')) await new Promise(resolve => setTimeout(resolve, 5)); // NEW
    await f.service.stop(); f.setStatusGate(null); await f.service.start(); release(); await rejected; // NEW
    assert.equal(f.spawnCount(), 2); assert.equal(f.service.backgroundStatus().state, 'syncing'); // NEW
    assert.equal(f.processes[1].kills || 0, 0); // NEW
}); // NEW

test('Pause All preserves identity metadata pause across refresh and restart', async t => { // NEW
    const f = await fixture(t); const input = { identityId: 'identity', directory: path.join(f.root, 'metadata'), devices: [{ syncthingId: device('A'), name: 'Desktop' }] }; // NEW
    await f.service.configureIdentityMetadata(input); await f.service.setPaused({ paused: true }); // NEW
    assert.equal(f.config().folders.find(folder => folder.id === 'trellis-identity-identity').paused, true); // NEW
    await f.service.configureIdentityMetadata(input); await f.service.stop(); await f.service.start(); // NEW
    assert.equal(f.config().folders.find(folder => folder.id === 'trellis-identity-identity').paused, true); // NEW
    await f.service.setPaused({ paused: false }); assert.equal(f.service.backgroundStatus().state, 'syncing'); // NEW
}); // NEW

test('private sharing paths cannot be read through generic IPC or copied as assets', async t => { // NEW
    const f = await fixture(t);
    await f.service.initialize();
    const profile = path.join(f.userDataPath, 'trellis-sharing');
    const secret = path.join(profile, 'api-key');
    for (const filename of [secret, path.join(profile, 'signing-key.json'), path.join(profile, 'syncthing', 'config.xml'), path.join(profile, 'syncthing', 'new-secret')]) await assert.rejects(assertSharingFileAccess(filename, profile), /Private sharing/);
    await assertSharingFileAccess(path.join(profile, 'recovery', 'local.drawio'), profile);
    await assertSharingFileAccess(path.join(f.root, 'normal.drawio'), profile);
    const content = xml({ style: 'image=' + pathToFileURL(secret).href + ';' });
    const source = path.join(f.root, 'original.drawio');
    await fs.writeFile(source, content);
    f.service.setContext(1, { diagramPath: source, diagramId: 'diagram-1', userId: 'admin' });
    await assert.rejects(f.service.setupCanvas(1, { diagramPath: source, diagramId: 'diagram-1', xml: content }), /Private sharing/);
    assert.equal(await fs.readFile(source, 'utf8'), content);
    const alias = path.join(f.root, 'alias');
    await fs.symlink(path.join(profile, 'syncthing'), alias, process.platform === 'win32' ? 'junction' : 'dir');
    await assert.rejects(assertSharingFileAccess(path.join(alias, 'new-secret'), profile), /Private sharing/);
});

test('automatic sign-in registration is one-time and does not override later opt-outs', async t => { // NEW
    const f = await fixture(t);
    const { result } = await setup(f);
    assert.equal(f.calls.filter(call => call.startup === true).length, 1);
    await f.service.recovery(1, { shareId: result.shareId });
    assert.equal(f.calls.filter(call => call.startup === true).length, 1);
});

/** A two-device shared folder exercises real signatures, membership replay, and both projections. */ // NEW
async function departurePair(t) { // CHANGE
    const a = await fixture(t, 'A'), b = await fixture(t, 'B'); // NEW
    const store = { usersEnabled: true, users: [{ id: 'admin', name: 'Owner', email: 'owner@example.org', admin: true, portableIdentityId: 'owner-identity' }, { id: 'invite-user', name: 'Guest', email: 'guest@example.org', admin: false, portableIdentityId: 'guest-identity' }], pendingUsers: [], invites: [] }; // NEW
    let { result } = await setup(a, xml({ store })); // NEW
    const invitation = await a.service.createDeviceInvite(1, { shareId: result.shareId, userId: 'invite-user' }); // NEW
    const joined = await b.service.joinCanvas({ block: invitation.block }); // NEW
    await a.service.requestMembership(1, { shareId: result.shareId, operation: 'approve', reply: joined.reply }); // NEW
    a.connections[device('B')] = { connected: true }; b.connections[device('A')] = { connected: true }; // NEW
    const folders = [result.folderPath, path.dirname(joined.diagramPath)]; // NEW
    async function copy(from, to) { await copyCommitted(path.join(folders[from], '.trellis'), path.join(folders[to], '.trellis')); } // CHANGE
    async function pump() { // NEW
        await a.service.poll(); await copy(0, 1); // NEW
        await b.service.poll(); await copy(1, 0); await a.service.poll(); // NEW
    } // NEW
    await pump(); await pump(); // NEW
    return { a, b, result, joined, invitation, folders, pump, copy }; // NEW
} // NEW

test('v3 coordinator departure promotes a connected successor and preserves the project and genesis', async t => { // CHANGE
    const f = await departurePair(t), input = { shareId: f.result.shareId, userId: 'admin', identityId: 'owner-identity', successorUserId: 'invite-user' }; // CHANGE
    const eligibility = await f.a.service.projectActions(input); assert.equal(eligibility.requiresSuccessor, true); assert.equal(eligibility.canLeave, true); assert.deepEqual(eligibility.successors.map(u => u.id), ['invite-user']); // NEW
    assert.equal((await f.a.service.leaveProject(input)).complete, false); // NEW
    for (let step = 0; step < 5; step++) await f.pump(); // NEW
    const finished = await f.a.service.leaveProject(input); assert.equal(finished.complete, true, JSON.stringify(f.a.service.listStatus())); // NEW
    const info = await f.b.service.shareInfo({ diagramPath: f.joined.diagramPath }); assert.equal(info.coordinatorDeviceId, device('B')); // NEW
    const state = inspectDiagram(await fs.readFile(f.joined.diagramPath, 'utf8')); assert.equal(state.store.users.find(u => u.id === 'admin').disabled, true); assert.equal(state.store.users.find(u => u.id === 'invite-user').admin, true); // NEW
    await f.a.service.applyProjectLifecycle({ ...input, operation: 'left', recordId: crypto.randomUUID() }); // NEW
    await assert.rejects(fs.access(f.result.diagramPath)); assert.ok(await fs.readFile(f.joined.diagramPath, 'utf8')); // NEW
    assert.equal((await f.b.service.libraryDescriptor(f.result.shareId)).coordinatorDeviceId, device('B')); // NEW
    await assert.rejects(f.a.service.joinCanvas({ block: f.invitation.block }), /predates departure/); // NEW
}); // NEW

test('v3 ordinary member departure waits for an applied acknowledgement and retains the administrator', async t => { // CHANGE
    const f = await departurePair(t), input = { shareId: f.result.shareId, userId: 'invite-user', identityId: 'guest-identity' }; // CHANGE
    assert.equal((await f.b.service.projectActions(input)).canLeave, true); // NEW
    assert.equal((await f.b.service.leaveProject(input)).complete, false); // NEW
    for (let step = 0; step < 6; step++) await f.pump(); // NEW
    assert.equal((await f.b.service.leaveProject(input)).complete, true, JSON.stringify(f.b.service.listStatus())); // NEW
    const state = inspectDiagram(await fs.readFile(f.result.diagramPath, 'utf8')); assert.equal(state.store.users.find(u => u.id === 'admin').disabled, undefined); assert.equal(state.store.users.find(u => u.id === 'invite-user').disabled, true); // NEW
    assert.equal((await f.a.service.shareInfo({ diagramPath: f.result.diagramPath })).coordinatorDeviceId, device('A')); // NEW
}); // NEW

test('departure blocks offline successors and pending requests retain their files through a disconnection', { timeout: 90000 }, async t => { // CHANGE: an unresolved mocked handoff must terminate its own case.
    const f = await departurePair(t), input = { shareId: f.result.shareId, userId: 'admin', identityId: 'owner-identity', successorUserId: 'invite-user' }; // NEW
    f.a.connections[device('B')].connected = false; // NEW
    assert.equal((await f.a.service.projectActions(input)).successors.length, 0); await assert.rejects(f.a.service.leaveProject(input), /connected/); // NEW
    f.a.connections[device('B')].connected = true; await f.a.service.leaveProject(input); f.a.connections[device('B')].connected = false; // NEW
    await f.pump(); assert.equal((await f.a.service.leaveProject(input)).complete, false); assert.ok(await fs.readFile(f.result.diagramPath, 'utf8')); // NEW
    f.a.connections[device('B')].connected = true; let departure; // CHANGE
    await waitForRuntime('reconnected successor acknowledges departure', async () => { // CHANGE: delivery-round counts do not prove a fresh coordinator acknowledgement.
        await f.pump(); departure = await f.a.service.leaveProject(input); return departure.complete === true; // CHANGE: retries retain the same native departure request.
    }, 30000); // CHANGE
    assert.equal(departure.complete, true, JSON.stringify({ departure, status: f.a.service.listStatus() })); // CHANGE: retain the acknowledged-completion assertion.
}); // NEW

test('a forged handover manifest cannot replace the previously trusted coordinator', async t => { // NEW
    const f = await departurePair(t), signer = crypto.generateKeyPairSync('ed25519'); // NEW
    const descriptor = await f.a.service.libraryDescriptor(f.result.shareId); // NEW
    const forged = signRecord({ schema: 1, shareId: f.result.shareId, diagramId: 'diagram-1', version: 3, coordinatorDeviceId: device('A'), members: descriptor.members, nextCoordinator: { deviceId: device('B'), publicKey: descriptor.members.find(m => m.deviceId === device('B')).publicKey } }, signer.privateKey); // NEW
    await fs.writeFile(path.join(f.folders[1], '.trellis', 'membership', '000000000003.json'), JSON.stringify(forged)); await f.b.service.poll(); // NEW
    assert.match(f.b.service.listStatus()[0].reason, /signature/); assert.equal((await f.b.service.shareInfo({ diagramPath: f.joined.diagramPath })).coordinatorDeviceId, device('A')); // NEW
    const keys = JSON.parse(await fs.readFile(path.join(f.a.userDataPath, 'trellis-sharing', 'signing-key.json'), 'utf8')); // CHANGE
    await fs.writeFile(path.join(f.folders[1], '.trellis', 'membership', '000000000003.json'), JSON.stringify(signRecord(forged.payload, keys.privateKey))); await f.b.service.poll(); // CHANGE
    assert.match(f.b.service.listStatus()[0].reason, /verified epoch transition/); // CHANGE: a valid incumbent signature alone cannot elect a successor.
    assert.equal((await f.b.service.shareInfo({ diagramPath: f.joined.diagramPath })).coordinatorDeviceId, device('A')); // CHANGE
}); // NEW

test('v3 a fresh invitation reapproves a departed device without reviving its old setup', async t => { // CHANGE
    const f = await departurePair(t), input = { shareId: f.result.shareId, userId: 'admin', identityId: 'owner-identity', successorUserId: 'invite-user' }; // CHANGE
    await f.a.service.leaveProject(input); for (let step = 0; step < 5; step++) await f.pump(); assert.equal((await f.a.service.leaveProject(input)).complete, true); // NEW
    await f.a.service.applyProjectLifecycle({ ...input, operation: 'left', recordId: crypto.randomUUID() }); // NEW
    await assert.rejects(f.a.service.joinCanvas({ block: f.invitation.block }), /predates departure/); // NEW
    f.b.service.setContext(1, { diagramPath: f.joined.diagramPath, diagramId: 'diagram-1', userId: 'invite-user' }); // NEW
    const baseXml = await fs.readFile(f.joined.diagramPath, 'utf8'), state = inspectDiagram(baseXml), original = state.store.users.find(u => u.id === 'admin'); original.reactivationReview = permissions.reactivationReview(permissionSnapshot(inspectDiagram(baseXml)), 'invite-user', 'admin', Date.now()); original.disabled = false; // CHANGE: rejoining includes the required fresh suspension review. // NEW
    for (const cell of state.cells) if (cell.node.hasAttribute('trellis_users_json')) cell.node.setAttribute('trellis_users_json', JSON.stringify(state.store)); // NEW
    const reviewed = await f.b.service.collaborationAction(1, { shareId: f.result.shareId, kind: 'save', baseXml, xml: state.document.serialize() }); assert.equal(reviewed.ok, true, reviewed.reason); // CHANGE // CHANGE
    const invitation = await f.b.service.createDeviceInvite(1, { shareId: f.result.shareId, userId: 'admin' }), rejoined = await f.a.service.joinCanvas({ block: invitation.block }); // NEW
    await f.b.service.requestMembership(1, { shareId: f.result.shareId, operation: 'approve', reply: rejoined.reply }); // NEW
    await copyCommitted(path.join(f.folders[1], '.trellis'), path.join(path.dirname(rejoined.diagramPath), '.trellis')); // CHANGE: an atomic staging file can disappear before fs.cp's filter runs.
    await f.a.service.poll(); // CHANGE: materialize the newly approved journal before inspecting its registration.
    const local = (await f.a.service.listCanvases()).find(canvas => canvas.shareId === f.result.shareId); assert.equal(local.pending, false, JSON.stringify(f.a.service.listStatus())); assert.equal(local.revoked, false); assert.equal(local.rejoined, true); assert.equal(local.available, true, JSON.stringify(f.a.service.listStatus())); // CHANGE
}); // NEW

test('an interrupted roster commit resumes after restartable storage failure without losing the successor', async t => { // NEW
    const f = await departurePair(t), input = { shareId: f.result.shareId, userId: 'admin', identityId: 'owner-identity', successorUserId: 'invite-user' }; // NEW
    await f.a.service.leaveProject(input); const write = fs.writeFile; // NEW
    const failure = t.mock.method(fs, 'writeFile', async (filename, ...args) => { if (String(filename) === path.join(f.folders[0], '.trellis', 'membership', '000000000003.json')) throw Object.assign(new Error('Injected disk full'), { code: 'ENOSPC' }); return write(filename, ...args); }); // NEW
    await f.pump(); assert.equal((await f.a.service.leaveProject(input)).complete, false); assert.ok(await fs.readFile(f.result.diagramPath, 'utf8')); // NEW
    failure.mock.restore(); for (let step = 0; step < 6; step++) await f.pump(); assert.equal((await f.a.service.leaveProject(input)).complete, true, JSON.stringify(f.a.service.listStatus())); // NEW
}); // NEW

/** The supported local-only checks above do not bypass the later membership gate. */ // CHANGE
test('local-only membership is disabled until peer proposals qualify', async t => { // CHANGE
    const f = await fixture(t), old = await oldCanvas(f); await f.service.initialize(); // CHANGE
    f.service.setContext(1, { diagramPath: old.diagramPath, diagramId: old.diagramId, userId: 'admin' }); // CHANGE
    await assert.rejects(f.service.requestMembership(1, { shareId: old.shareId, operation: 'approve' }), /Sharing is disabled|SYNC_CAPABILITY_UNAVAILABLE/); // CHANGE: retained projects cannot enter current membership delivery.
}); // CHANGE

test('publication hints request exact Syncthing subpaths and never scan a whole save archive', async t => { // CHANGE
    const f = await fixture(t), { result } = await setup(f); // CHANGE
    f.service.setContext(1, { diagramPath: result.diagramPath, diagramId: 'diagram-1', userId: 'admin' }); // CHANGE
    const invitation = await f.service.createDeviceInvite(1, { shareId: result.shareId, userId: 'bob' }); // CHANGE
    const g = await fixture(t, 'B'), joined = await g.service.joinCanvas({ block: invitation.block }); // CHANGE
    await f.service.requestMembership(1, { shareId: result.shareId, operation: 'approve', reply: joined.reply }); // CHANGE
    const scans = f.calls.filter(call => call.endpoint === 'db/scan'); assert.ok(scans.length > 0); assert.ok(scans.every(call => (call.sub?.startsWith('.trellis/collaboration-v6/') || call.sub?.startsWith('.trellis/proofs/')) && call.sub.endsWith('.json') && !call.sub.includes('..'))); // CHANGE
}); // CHANGE

test('project publication coalesces encrypted dependencies for a device-only backup without exposing private paths', async () => { // NEW
    const canvas = { shareId:'project', protocolVersion:6, folderPath:path.resolve(os.tmpdir(),'publication-project'), members:[{deviceId:'owner'}] }; // NEW
    let approved = false; const writes = [], scans = [], publication = createProjectPublication({canvases:()=>[canvas],available:()=>true,hasRemoteReplica:()=>approved,writeImmutable:async(...args)=>{writes.push(args);return 'durable';},scan:async(_canvas,relative)=>scans.push(relative)}); // NEW
    const head = path.join(canvas.folderPath,'.trellis/collaboration-v6/heads/owner.json'), option = {canonicalText:true}; // NEW
    await publication.announce(canvas,[head]);assert.deepEqual(scans,[]);approved=true; // NEW
    const files = ['heads','index','pages','keys'].map(kind=>path.join(canvas.folderPath,'.trellis/exchange-archive',kind,digest(kind)+'.json')); // NEW
    for(const filename of files)assert.equal(await publication.write(filename,'canonical encrypted bytes',option),'durable'); // NEW
    await publication.write(files[0],'canonical encrypted bytes',option); // NEW
    const privateFile = path.resolve(canvas.folderPath,'../profile/identity.json');await publication.write(privateFile,'local secret',option); // NEW
    await publication.announce(canvas,[head,head,privateFile,canvas.folderPath,path.join(canvas.folderPath,'.trellis/exchange-archive/heads/not-a-hash.json')]); // NEW
    assert.deepEqual(new Set(scans),new Set([...files,head].map(filename=>path.relative(canvas.folderPath,filename).replaceAll('\\','/'))));assert.equal(scans.length,5); // NEW
    assert.equal(writes[0][1],'canonical encrypted bytes');assert.equal(writes[0][2],option); // NEW
    scans.length=0;await publication.announce(canvas,[head]);assert.deepEqual(scans,['.trellis/collaboration-v6/heads/owner.json']); // NEW
    await publication.write(files[0],'canonical encrypted bytes',option);approved=false;await publication.announce(canvas,[head]);approved=true;scans.length=0;await publication.announce(canvas,[head]);assert.deepEqual(scans,['.trellis/collaboration-v6/heads/owner.json']); // NEW
}); // NEW

test('publication retains dependencies written during a scan and ignores failed immutable writes', async () => { // NEW
    const canvas = {shareId:'project',protocolVersion:6,folderPath:path.resolve(os.tmpdir(),'publication-races')}, first='.trellis/exchange-archive/heads/'+digest('first')+'.json', second='.trellis/exchange-archive/index/'+digest('second')+'.json', failed='.trellis/exchange-archive/keys/'+digest('failed')+'.json'; // NEW
    let release;const gate=new Promise(resolve=>{release=resolve;}),scans=[]; // NEW
    const publication=createProjectPublication({canvases:()=>[canvas],available:()=>true,hasRemoteReplica:()=>true,writeImmutable:async filename=>{if(filename.endsWith(digest('failed')+'.json'))throw Object.assign(Error('Storage unavailable'),{code:'EIO'});},scan:async(_canvas,relative)=>{scans.push(relative);if(relative===first)await gate;}}); // NEW
    await publication.write(path.join(canvas.folderPath,first),{});const announcing=publication.announce(canvas,[]); // NEW
    await publication.write(path.join(canvas.folderPath,second),{});await assert.rejects(publication.write(path.join(canvas.folderPath,failed),{}),{code:'EIO'});release();await announcing; // NEW
    await publication.announce(canvas,[]);assert.deepEqual(scans,[first,second]); // NEW
}); // NEW

test('native renderer authors require their active identity binding and session generation', async t => { // CHANGE
    let active = { identityId: 'identity-admin', generation: 1 }; // CHANGE
    const f = await fixture(t, 'A', { identityId: 'identity-admin', getIdentitySession: () => active }), parsed = inspectDiagram(xml()); // CHANGE
    parsed.store.users.forEach(user => { user.portableIdentityId = 'identity-' + user.id; }); parsed.cells.find(cell => cell.id === '1').node.setAttribute('trellis_users_json', JSON.stringify(parsed.store)); // CHANGE
    const { result } = await setup(f, parsed.document.serialize()); // CHANGE
    const context = userId => f.service.setContext(1, { diagramPath: result.diagramPath, diagramId: 'diagram-1', userId }); // CHANGE
    context('admin'); assert.equal((await f.service.collaborationAction(1, { shareId: result.shareId, kind: 'get' })).ok, true); // CHANGE
    context('bob'); await assert.rejects(f.service.collaborationAction(1, { shareId: result.shareId, kind: 'get' }), /identity|membership/i); // CHANGE
    context('admin'); active = { ...active, generation: 2 }; await assert.rejects(f.service.collaborationAction(1, { shareId: result.shareId, kind: 'get' }), /identity changed/i); // CHANGE
    active = { identityId: 'identity-bob', generation: 3 }; context('bob'); await assert.rejects(f.service.collaborationAction(1, { shareId: result.shareId, kind: 'get' }), /identity changed/i); // CHANGE
    active = null; context('admin'); await assert.rejects(f.service.collaborationAction(1, { shareId: result.shareId, kind: 'get' }), /identity changed/i); // CHANGE
}); // CHANGE

test('project announcements include the verified community bootstrap and evidence only inside the garden', async () => {
    const canvas = { shareId: 'garden', protocolVersion: 6, folderPath: path.resolve(os.tmpdir(), 'publication-garden') };
    const scans = [];
    const publication = createProjectPublication({
        canvases: () => [canvas], available: () => true, hasRemoteReplica: () => true,
        scan: async (_, name) => { scans.push(name); }
    });
    const folder = path.join(canvas.folderPath, '.trellis/garden-community');
    await publication.announce(canvas, ['bootstrap.json', 'evidence.json', 'bootstrap-history/old.json', 'other.json', '../../../profile/evidence.json'].map(name => path.join(folder, name)));
    assert.deepEqual(scans, ['.trellis/garden-community/bootstrap.json', '.trellis/garden-community/evidence.json']);
});
