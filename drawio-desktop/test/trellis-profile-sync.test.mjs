/** Full personal-profile publication, narrow authority and recoverable background work. */ // NEW
import { writeAtomic, writeImmutable } from '../src/main/trellis-file-persistence.js'; // CHANGE: production publication preserves exact canonical bytes and commit guards.
import { readProjectAuthority } from '../src/main/trellis-project-proof-authority.js'; // CHANGE
import { projectAuthorityRecord } from '../src/main/trellis-coordinator-policy.js'; // CHANGE
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import syncFs from 'node:fs'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import zlib from 'node:zlib'; // NEW
import { withMemberProfile, profileSupport } from '../src/main/trellis-profile-publication.js'; // NEW
import { createProfileSyncService } from '../src/main/trellis-profile-sync-service.js'; // NEW
import { createCollaborationStore } from '../src/main/trellis-collaboration-store.js'; // NEW
import { createReferenceSnapshots } from '../src/main/trellis-reference-snapshots.js'; // NEW
import { referenceCore } from '../src/main/trellis-reference-database.js'; // NEW
import { inspectDiagram, signRecord } from '../src/main/trellis-share-protocol.js'; // NEW
import { validatePermissionChanges } from '../src/main/trellis-permission-policy.js'; // NEW
import { diffObjects, invitationPolicyAction } from '../src/main/trellis-collaboration-protocol.js'; // NEW
const core = globalThis.TrellisPersonalProfile, rev = time => ({ time, recordId: 'profile-' + time }); // NEW
const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;'); // NEW
function diagram({ admin = false, profile = core.snapshot({ displayName: 'Legacy', email: 'old@example.test' }), revision } = {}) { // NEW
    const store = { usersEnabled: true, users: [{ id: 'self', name: 'Account name', portableIdentityId: 'alice', admin, projectProfile: profile, ...(revision === undefined ? {} : { projectProfileRevision: revision }) }, { id: 'other', name: 'Other', portableIdentityId: 'bob', admin: true }], pendingUsers: [], invites: [] }; // NEW
    const cell = (id, parent, label, style, attrs = '') => '<object id="' + id + '" label="' + escape(label) + '" ' + attrs + '><mxCell parent="' + parent + '" vertex="1" style="' + style + '"><mxGeometry x="0" y="0" width="100" height="30" as="geometry"/></mxCell></object>'; // NEW
    return '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + escape(JSON.stringify(store)) + '"><mxCell parent="0"/></object>' // NEW
        + cell('garden', '1', 'Garden', '', 'trellis_references_json="' + escape(JSON.stringify(referenceCore.newStore({}))) + '" garden_module="1" trellis_owner_user_id="other" trellis_access_grants_json="' + escape(JSON.stringify([{ userId: 'self', preset: 'visitor' }])) + '"') // NEW
        + cell('role', 'garden', 'Legacy summary', 'role_card=1;', 'trellis_role_user_id="self"') + cell('name', 'role', 'Legacy', 'role_name=1;') // NEW
        + cell('email', 'role', 'old@example.test', 'role_email=1;') + cell('about', 'role', 'Old introduction', 'role_about_me=1;') // NEW
        + cell('title', 'role', 'Project Admin', 'role_title=1;') + cell('notes', 'role', 'Keep these notes', 'role_notes=1;') // NEW
        + cell('unlinked', 'garden', 'Independent', 'role_card=1;') + cell('unlinked-name', 'unlinked', 'Independent name', 'role_name=1;') + '</root></mxGraphModel>'; // NEW
} // NEW
async function temporary(t) { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-profile-sync-')); // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-profile-sync-')); await fs.rm(root, { recursive: true, force: true }); }); return root; // NEW
} // NEW
test('full self publication refreshes canonical labels while preserving project authority, notes and unlinked cards', () => { // NEW
    const before = diagram(), profile = core.snapshot({ displayName: '<Alice>', aboutMe: 'Line one\nLine two', email: 'new@example.test', phone: '555', website: 'example.test' }); // NEW
    const next = withMemberProfile(before, 'alice', profile, rev(1)), state = inspectDiagram(next.xml); // NEW
    assert.deepEqual(state.store.users[0].projectProfile, profile); assert.deepEqual(state.store.users[0].projectProfileRevision, rev(1)); assert.equal(state.store.users[0].name, 'Account name'); // NEW
    assert.equal(state.cells.find(cell => cell.id === 'name').node.getAttribute('label'), '&lt;Alice&gt;'); assert.equal(state.cells.find(cell => cell.id === 'about').node.getAttribute('label'), 'Line one<br>Line two'); // NEW
    for (const [id, text] of [['title', 'Project Admin'], ['notes', 'Keep these notes'], ['unlinked-name', 'Independent name']]) assert.equal(state.cells.find(cell => cell.id === id).node.getAttribute('label'), text); // NEW
    assert.equal(validatePermissionChanges(before, next.xml, 'self', 1000).allowed, true, validatePermissionChanges(before, next.xml, 'self', 1000).reason); // NEW
    assert.equal(invitationPolicyAction(before, next.xml, 'self', 1000, diffObjects(before, next.xml).targets), true); // NEW
    assert.equal(validatePermissionChanges(before, next.xml.replace('Keep these notes', 'Forged notes'), 'self', 1000).allowed, false); // NEW
    assert.equal(validatePermissionChanges(before, next.xml, 'other', 1000).allowed, false); // NEW
}); // NEW
test('photo-only profiles clear legacy personal text and revisions reject stale or inconsistent publication', () => { // NEW
    const blank = core.snapshot({}), first = withMemberProfile(diagram(), 'alice', blank, rev(2)), state = inspectDiagram(first.xml); // NEW
    assert.equal(state.cells.find(cell => cell.id === 'email').node.getAttribute('label'), ''); assert.doesNotMatch(first.xml, /old@example|Old introduction|Legacy summary/); // NEW
    assert.throws(() => withMemberProfile(first.xml, 'alice', { displayName: 'Stale' }, rev(1)), /newer/); // NEW
    assert.throws(() => withMemberProfile(first.xml, 'alice', { displayName: 'Changed' }, rev(2)), /different details/); // NEW
    assert.equal(withMemberProfile(first.xml, 'alice', blank, rev(2)).changed, false); // NEW
    assert.throws(() => withMemberProfile(first.xml, 'unknown', blank, rev(3)), /active project membership/); // NEW
}); // NEW
test('compressed multipage publication retains page representation and updates only the linked card', () => { // CHANGE
    const page = diagram(), packed = zlib.deflateRawSync(Buffer.from(encodeURIComponent('<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><object id="name" label="Drawing"><mxCell parent="1" vertex="1"/></object></root></mxGraphModel>'))).toString('base64'); // CHANGE
    const xml = '<mxfile><diagram id="a">' + page + '</diagram><diagram id="b">' + packed + '</diagram></mxfile>', result = withMemberProfile(xml, 'alice', { displayName: 'Shared' }, rev(1)); // NEW
    const parsed = inspectDiagram(result.xml); assert.equal(parsed.document.pages.length, 2); assert.deepEqual(parsed.document.pages.map(page => page.compressed), [false, true]); // NEW
    assert.deepEqual(parsed.cells.filter(cell => cell.id === 'name').map(cell => cell.node.getAttribute('label')), ['Shared', 'Drawing']); // CHANGE
}); // NEW
test('native collaboration accepts and persists memberProfile through its signed transaction path', async t => { // NEW
    const root = await temporary(t), pair = crypto.generateKeyPairSync('ed25519'), keys = { privateKey: pair.privateKey, publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }) }; // NEW
    const canvas = { protocolVersion: 6, shareId: 'garden', diagramId: 'diagram', filename: 'Garden.drawio', folderPath: root, diagramPath: path.join(root, 'Garden.drawio'), coordinatorDeviceId: 'A', coordinatorPublicKey: keys.publicKey, members: [{ deviceId: 'A', userId: 'self', publicKey: keys.publicKey }] }; // NEW
    const store = createCollaborationStore({ canvas, keys, deviceId: 'A', profile: path.join(root, 'private'), writeAtomic, writeImmutable }); const initial = inspectDiagram(diagram({ admin: true })), pointer = await createReferenceSnapshots({ canvas, writeImmutable }).publish(referenceCore.newStore({})); initial.cells.find(cell => cell.id === 'garden').node.setAttribute('trellis_references_json', JSON.stringify(pointer)); await store.initialize(initial.document.serialize()); // NEW
    const result = await store.action('profile-worker', 'self', { kind: 'memberProfile', identityId: 'alice', profile: { displayName: 'Canonical', phone: '555' }, revision: rev(1) }); // NEW
    assert.equal(result.ok, true, result.reason); assert.equal(inspectDiagram((await store.snapshot()).xml).store.users[0].projectProfile.displayName, 'Canonical'); assert.equal((await store.snapshot()).personalProfileProtocol, 1);
    await store.checkpoint(); const restarted = createCollaborationStore({ canvas, keys, deviceId: 'A', profile: path.join(root, 'private'), writeAtomic, writeImmutable }); assert.equal((await restarted.snapshot()).personalProfileProtocol, 1); const coordination = await restarted.coordinationEvidence(); await readProjectAuthority(coordination, canvas, { repository: restarted.proofRepository }); assert.equal(projectAuthorityRecord(coordination).payload.requiredExtensions.personalProfiles, 1); // CHANGE // NEW
}); // NEW
test('background publication persists pending work and retries only on a new session, new revision or explicit retry', async t => { // NEW
    const root = await temporary(t); let session = { identityId: 'alice', generation: 1 }, saved = { profile: { displayName: 'Shared' }, revision: rev(1) }, attempts = 0, busy = true; // NEW
    const identities = { session: () => session, identityRoot: () => root, getProfile: async () => saved }, library = { profileTargets: async () => [{ name: 'Closed garden', path: path.join(root, 'Garden.drawio'), managed: true }], async publishMemberProfile(_target, profile, revision, _session, check) { check(); attempts++; if (busy) throw Error('Editing busy'); assert.equal(profile.displayName, saved.profile.displayName); assert.deepEqual(revision, saved.revision); } }; // NEW
    const worker = createProfileSyncService({ identities, library }); await worker.refresh(); assert.equal((await worker.getStatus()).pending.length, 1); await worker.refresh(); assert.equal(attempts, 1); // NEW
    const restarted = createProfileSyncService({ identities, library }); assert.equal((await restarted.getStatus()).pending[0].reason, 'Editing busy'); busy = false; session = { ...session, generation: 2 }; await restarted.refresh(); assert.equal((await restarted.getStatus()).pending.length, 0); // NEW
    saved = { profile: { displayName: 'Latest' }, revision: rev(2) }; await restarted.refresh(); assert.equal(attempts, 3); await restarted.refresh({ force: true }); assert.equal(attempts, 4); // NEW
}); // NEW
test('closed standalone updates retain recovery and defer open files without changing their contents', async t => { // NEW
    const root = await temporary(t), filename = path.join(root, 'Local.drawio'), initial = diagram(); await fs.writeFile(filename, initial); let open = true; // NEW
    const session = { identityId: 'alice', generation: 1 }, identities = { session: () => session, identityRoot: () => path.join(root, 'identity'), getProfile: async () => ({ profile: { displayName: 'Shared' }, revision: rev(1) }) }; // NEW
    const worker = createProfileSyncService({ identities, library: { profileTargets: async () => [{ path: filename, name: 'Local', managed: false }] }, isOpen: () => open }); // NEW
    await worker.refresh(); assert.equal(await fs.readFile(filename, 'utf8'), initial); assert.match((await worker.getStatus()).pending[0].reason, /open/); // NEW
    open = false; await worker.refresh({ force: true }); const state = inspectDiagram(await fs.readFile(filename, 'utf8')); assert.equal(state.store.users[0].projectProfile.displayName, 'Shared'); assert.equal((await fs.readdir(path.join(root, 'identity/profile-recovery'))).length, 1); // NEW
    assert.equal((await worker.getStatus()).pending.length, 0); // NEW
}); // NEW
test('a session change fences delayed background publication and hides the previous identity status', async t => { // NEW
    const root = await temporary(t); let session = { identityId: 'alice', generation: 1 }, release, started; const ready = new Promise(resolve => { started = resolve; }); // NEW
    const identities = { session: () => session, identityRoot: id => path.join(root, id), getProfile: async () => ({ profile: {}, revision: rev(1) }) }; // NEW
    const library = { profileTargets: async () => [{ name: 'Garden', managed: true }], async publishMemberProfile(_target, _profile, _revision, _session, check) { started(); await new Promise(resolve => { release = resolve; }); check(); assert.fail('An obsolete publication must not commit.'); } }; // NEW
    const worker = createProfileSyncService({ identities, library }), pending = worker.refresh(); await ready; session = { identityId: 'bob', generation: 2 }; release(); await assert.rejects(pending, /identity changed/); assert.deepEqual((await worker.getStatus()).pending, []); // NEW
}); // NEW

test('standalone content changes during preparation remain intact and pending', async t => { // CHANGE
    const root = await temporary(t), filename = path.join(root, 'Concurrent.drawio'), initial = diagram(), concurrent = initial.replace('Keep these notes', 'Concurrent user edit'); await fs.writeFile(filename, initial); let observations = 0; // CHANGE
    const session = { identityId: 'alice', generation: 1 }, identities = { session: () => session, identityRoot: () => path.join(root, 'identity'), getProfile: async () => ({ profile: { displayName: 'Shared' }, revision: rev(1) }) }; // CHANGE
    const worker = createProfileSyncService({ identities, library: { profileTargets: async () => [{ path: filename, name: 'Concurrent', managed: false }] }, isOpen() { if (++observations === 2) syncFs.writeFileSync(filename, concurrent); return false; } }); // CHANGE
    await worker.refresh(); assert.equal(await fs.readFile(filename, 'utf8'), concurrent); assert.match((await worker.getStatus()).pending[0].reason, /changed during/); assert.equal((await fs.readdir(root)).some(name => name.endsWith('.tmp') || name.endsWith('.profile-lock')), false); // CHANGE
}); // CHANGE
test('newer profiles supersede a pending publication pass without replaying intermediate versions', async t => { // CHANGE
    const root = await temporary(t), session = { identityId: 'alice', generation: 1 }; let saved = { profile: { displayName: 'First' }, revision: rev(1) }, release, started; const ready = new Promise(resolve => { started = resolve; }), versions = []; // CHANGE
    const identities = { session: () => session, identityRoot: () => root, getProfile: async () => saved }, library = { profileTargets: async () => [{ name: 'Garden', managed: true }], async publishMemberProfile(_target, _profile, revision, _session, check) { versions.push(revision.time); if (versions.length === 1) { started(); await new Promise(resolve => { release = resolve; }); } check(); } }; // CHANGE
    const worker = createProfileSyncService({ identities, library }), first = worker.refresh(); await ready; saved = { profile: { displayName: 'Latest' }, revision: rev(3) }; const repeated = worker.refresh({ force: true }); release(); await Promise.all([first, repeated]); assert.deepEqual(versions, [1, 3]); // CHANGE
}); // CHANGE

test('publication-journal failures leave a retryable status and never turn a saved profile into a failed save', async t => { // CHANGE
    const root = await temporary(t), blocked = path.join(root, 'blocked'); await fs.writeFile(blocked, 'not a directory'); let attempts = 0; // CHANGE
    const session = { identityId: 'alice', generation: 1 }, identities = { session: () => session, identityRoot: () => blocked, getProfile: async () => ({ profile: { displayName: 'Saved' }, revision: rev(1) }) }; // CHANGE
    const worker = createProfileSyncService({ identities, library: { profileTargets: async () => [{ name: 'Garden', managed: true }], publishMemberProfile: async () => { attempts++; } } }); // CHANGE
    await worker.refresh(); assert.equal(attempts, 0); const state = await worker.getStatus(); assert.equal(state.running, false); assert.ok(state.pending.some(item => item.name === 'Profile publication')); // CHANGE
    await fs.unlink(blocked); await fs.mkdir(blocked); await worker.refresh({ force: true }); assert.equal(attempts, 1); assert.equal((await worker.getStatus()).pending.length, 0); // CHANGE
}); // CHANGE

test('shared profile negotiation rejects missing, forged and wrong-project device capabilities', () => { // CHANGE
    const pair = crypto.generateKeyPairSync('ed25519'), key = pair.publicKey.export({ type: 'spki', format: 'pem' }), canvas = { shareId: 'garden', diagramId: 'diagram', members: [{ deviceId: 'A', userId: 'self', publicKey: key }] }; // CHANGE
    const payload = { schema: 1, kind: 'personal-profile-support', version: 1, shareId: 'garden', diagramId: 'diagram', deviceId: 'A' }; // CHANGE
    assert.deepEqual(profileSupport(canvas, new Map()), ['self']); assert.deepEqual(profileSupport(canvas, new Map([['A', signRecord(payload, pair.privateKey)]])), []); // CHANGE
    const forged = signRecord(payload, pair.privateKey); forged.payload.version = 2; assert.deepEqual(profileSupport(canvas, new Map([['A', forged]])), ['self']); // CHANGE
    assert.deepEqual(profileSupport(canvas, new Map([['A', signRecord({ ...payload, shareId: 'other' }, pair.privateKey)]])), ['self']); // CHANGE
}); // CHANGE

test('standalone publication respects a live writer lock and recovers an old incomplete crash lock', async t => { // CHANGE
    const root = await temporary(t), filename = path.join(root, 'Locked.drawio'), lock = filename + '.profile-lock'; await fs.writeFile(filename, diagram()); await fs.writeFile(lock, JSON.stringify({ pid: process.pid })); // CHANGE
    const session = { identityId: 'alice', generation: 1 }, identities = { session: () => session, identityRoot: () => path.join(root, 'identity'), getProfile: async () => ({ profile: { displayName: 'Shared' }, revision: rev(1) }) }; // CHANGE
    const worker = createProfileSyncService({ identities, library: { profileTargets: async () => [{ path: filename, name: 'Locked', managed: false }] } }); await worker.refresh(); assert.match((await worker.getStatus()).pending[0].reason, /writer holds/); assert.equal(JSON.parse(await fs.readFile(lock, 'utf8')).pid, process.pid); // CHANGE
    await fs.writeFile(lock, ''); const old = new Date(Date.now() - 120000); await fs.utimes(lock, old, old); await worker.refresh({ force: true }); assert.equal((await worker.getStatus()).pending.length, 0); assert.equal(inspectDiagram(await fs.readFile(filename, 'utf8')).store.users[0].projectProfile.displayName, 'Shared'); // CHANGE
}); // CHANGE
