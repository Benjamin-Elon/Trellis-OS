/** Signed saves and checked history proposals exercise the real coordinator persistence boundary. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import crypto from 'node:crypto'; // NEW
import { JSDOM } from 'jsdom'; // NEW
import { createCollaborationStore } from '../src/main/trellis-collaboration-store.js'; // NEW
import { objects } from '../src/main/trellis-collaboration-protocol.js'; // NEW
import { validatePermissionChanges } from '../src/main/trellis-permission-policy.js'; // NEW
const key = id => JSON.stringify(['', id]); // NEW
const escaped = value => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;'); // NEW
function diagram(label = 'Original', attributes = {}, extra = '') {
    const users = { usersEnabled: true, users: [{ id: 'alice', name: 'Alice', admin: true }, { id: 'viewer', name: 'Viewer' }] }; // NEW
    return '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + escaped(JSON.stringify(users)) + '"><mxCell parent="0"/></object><object id="a" label="' + escaped(label) + '" ' + Object.entries(attributes).map(([key, value]) => key + '="' + escaped(value) + '"').join(' ') + '><mxCell parent="1" vertex="1"/></object>' + extra + '</root></mxGraphModel>'; // NEW
}
async function fixture(t, options = {}) {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-session-history-')); // NEW
    t.after(async () => { assert.equal(path.dirname(directory), path.resolve(os.tmpdir())); assert.ok(path.basename(directory).startsWith('trellis-session-history-')); await fs.rm(directory, { recursive: true, force: true }); }); // NEW
    const pair = crypto.generateKeyPairSync('ed25519'), keys = { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }; // NEW
    const canvas = { protocolVersion: 5, shareId: 'garden', diagramId: 'diagram', filename: 'Garden.drawio', folderPath: directory, diagramPath: path.join(directory, 'Garden.drawio'), coordinatorDeviceId: 'device', coordinatorPublicKey: keys.publicKey, members: [{ deviceId: 'device', userId: 'alice', publicKey: keys.publicKey }] }; // NEW
    const writeAtomic = async (filename, value) => { await fs.mkdir(path.dirname(filename), { recursive: true }); await fs.writeFile(filename + '.tmp', value); await fs.rename(filename + '.tmp', filename); }; // NEW
    const writeImmutable = async (filename, value) => { await fs.mkdir(path.dirname(filename), { recursive: true }); await fs.writeFile(filename, JSON.stringify(value), { flag: 'wx' }); }; // NEW
    const parameters = { canvas, keys, deviceId: 'device', profile: path.join(directory, 'private'), writeAtomic, writeImmutable, ...options }; // NEW
    const create = () => createCollaborationStore(parameters), store = create(); await store.initialize(diagram()); // NEW
    return { store, create }; // NEW
}
/** Build the same expected accepted fingerprints that the browser sends, independently of its DOM. */ // NEW
function evidence(xml) {
    const index = objects(xml), children = new Map([...index.keys()].map(key => [key, []])); // NEW
    for (const cell of index.values()) children.get(cell.parent ? JSON.stringify([cell.pageId, cell.parent]) : null)?.push(cell.key); // NEW
    return Object.fromEntries([...index].map(([key, cell]) => [key, globalThis.TrellisReferenceCore.canonical([cell.hash, children.get(key)])])); // NEW
}
const preflight = (baseXml, currentXml, xml) => ({ kind: 'history-preflight', direction: 'undo', baseXml, currentXml, xml, keys: Object.keys(evidence(currentXml)), expectedObjects: evidence(baseXml) }); // NEW

test('browser and coordinator fingerprints agree across pages, wrappers, edges and child order', async t => {
    const dom = new JSDOM('', { runScripts: 'outside-only' }); t.after(() => dom.window.close()); // NEW
    for (const file of ['trellis-reference-core.js', 'trellis-session-history.js']) dom.window.eval(await fs.readFile(new URL('../drawio/src/main/webapp/js/' + file, import.meta.url), 'utf8')); // NEW
    const xml = '<mxfile><diagram id="first">' + diagram('Unicode \u00e9', {}, '<object id="b"><mxCell parent="1" vertex="1"/></object><object id="edge"><mxCell parent="1" edge="1" source="a" target="b"/></object>') + '</diagram><diagram id="second">' + diagram('Other page') + '</diagram></mxfile>'; // NEW
    const browser = dom.window.TrellisSessionHistory, images = browser.capture(xml); // NEW
    assert.deepEqual(Object.fromEntries([...images.objects].map(([key, cell]) => [key, browser.fingerprint(cell)])), evidence(xml)); // NEW
});

test('authorized historical or missing badge data saves while metadata-only and content permissions remain enforced', () => {
    const before = diagram('Edited', { lastEditedByUserId: 'alice', trellis_actor_name: 'Alice', trellis_actor_role: 'admin' }); // NEW
    for (const attributes of [{}, { lastEditedByUserId: 'former-user', trellis_actor_name: 'Former User', trellis_actor_role: 'regular' }]) { // NEW
        const restored = diagram('Original', attributes); assert.equal(validatePermissionChanges(before, restored, 'alice', Date.now()).allowed, true); assert.equal(validatePermissionChanges(before, restored, 'viewer', Date.now()).allowed, false); // NEW
        assert.equal(validatePermissionChanges(before, diagram('Edited', attributes), 'viewer', Date.now()).allowed, false); // NEW
    }
});

test('native history accepts browser clock fingerprints and rejects newer accepted clock values', async t => { // CHANGE
    const f = await fixture(t), dom = new JSDOM('', { runScripts: 'outside-only' }); t.after(() => dom.window.close()); // CHANGE
    for (const file of ['trellis-reference-core.js', 'trellis-session-history.js']) dom.window.eval(await fs.readFile(new URL('../drawio/src/main/webapp/js/' + file, import.meta.url), 'utf8')); // CHANGE
    const clock = { time: 5, deviceId: 'phone', counter: 1 }, base = diagram('Accepted', { trellis_field_versions_json: JSON.stringify({ progress: clock }) }); // CHANGE
    assert.equal((await f.store.action(1, 'alice', { kind: 'save', baseXml: diagram(), xml: base })).ok, true); // CHANGE
    const browser = dom.window.TrellisSessionHistory, images = browser.capture(base), current = diagram('Unsaved label', { trellis_field_versions_json: JSON.stringify({ progress: { counter: 1, deviceId: 'phone', time: 5 } }) }); // CHANGE
    const input = { kind: 'history-preflight', direction: 'undo', baseXml: base, currentXml: current, xml: base, keys: [...images.objects.keys()], expectedObjects: Object.fromEntries([...images.objects].map(([key, cell]) => [key, browser.fingerprint(cell)])) }; // CHANGE
    const allowed = await f.store.action(1, 'alice', input); assert.equal(allowed.ok, true, allowed.reason); // CHANGE: equivalent JSON ordering must not invent a dependency mismatch.
    const newer = diagram('Accepted', { trellis_field_versions_json: JSON.stringify({ progress: { ...clock, counter: 2 } }) }); // CHANGE
    assert.equal((await f.store.action(1, 'alice', { kind: 'save', baseXml: base, xml: newer })).ok, true); // CHANGE
    assert.equal((await f.store.action(1, 'alice', input)).code, 'CONFLICT'); // CHANGE: complete remote clock values remain strict dependency evidence.
}); // CHANGE

test('historical badge roles cannot authorize ownership changes or comment impersonation', () => {
    const at = Date.now(), record = { id: 'comment', authorUserId: 'viewer', authorName: 'Viewer', html: '<p>Original</p>', createdAt: at - 1000, updatedAt: at - 1000, resolvedAt: null, resolvedByUserId: null, resolvedByName: null, isAlert: false }; // NEW
    const comments = JSON.stringify({ version: 2, comments: [record] }), before = diagram('Original', { trellis_comments_json: comments }); // NEW
    const forged = diagram('Original', { trellis_actor_role: 'admin', trellis_comments_json: JSON.stringify({ version: 2, comments: [{ ...record, html: '<p>Forged</p>', updatedAt: at }] }) }); // NEW
    assert.equal(validatePermissionChanges(before, forged, 'alice', at).allowed, false); // NEW
    assert.equal(validatePermissionChanges(before, diagram('Original', { trellis_comments_json: comments, trellis_actor_role: 'admin', trellis_owner_user_id: 'viewer' }), 'viewer', at).allowed, false); // NEW
});

test('preflight is read-only and accepts an unsaved local reversal against its unchanged accepted base', async t => {
    const f = await fixture(t), before = await f.store.snapshot(), current = diagram('Unsaved edit', { lastEditedByUserId: 'alice' }); // NEW
    const result = await f.store.action(1, 'alice', preflight(before.xml, current, diagram())); // NEW
    assert.equal(result.ok, true, result.reason); assert.ok(result.targets.includes(key('a'))); assert.equal((await f.store.snapshot()).sequence, before.sequence); // NEW
});

test('preflight rejects newer accepted changes and incomplete dependency evidence', async t => {
    const f = await fixture(t), original = diagram(), edited = diagram('Edited'); // NEW
    assert.equal((await f.store.action(1, 'alice', { kind: 'save', baseXml: original, xml: edited })).ok, true); // NEW
    const conflict = await f.store.action(1, 'alice', preflight(original, original, diagram('Undo target'))); assert.equal(conflict.code, 'CONFLICT'); // NEW
    const omitted = preflight(edited, edited, original); omitted.keys = [key('a')]; omitted.expectedObjects = { [key('a')]: evidence(edited)[key('a')] }; // NEW
    assert.equal((await f.store.action(1, 'alice', omitted)).ok, false); // NEW
});

test('preflight rejects unauthorized users and conflicting editing holds', async t => {
    const f = await fixture(t, { beforeCommit: () => [{ key: key('a'), sessionId: 'peer' }] }), input = preflight(diagram(), diagram(), diagram('Reversal')); // NEW
    const denied = await f.store.action(1, 'viewer', input); assert.equal(denied.code, 'PERMISSION_DENIED'); // NEW
    const busy = await f.store.action(1, 'alice', input); assert.equal(busy.code, 'EDITING_BUSY'); // NEW
});

test('saved edit, Undo save and Redo save preserve signed actor attribution across restart', async t => {
    const f = await fixture(t), original = diagram(), edited = diagram('Edited', { lastEditedByUserId: 'alice', trellis_actor_name: 'Alice', trellis_actor_role: 'admin' }); // NEW
    for (const [id, baseXml, xml] of [['edit', original, edited], ['undo', edited, original], ['redo', original, edited]]) { // NEW
        const result = await f.store.action(1, 'alice', { kind: 'save', proposalId: id, baseXml, xml }); assert.equal(result.ok, true, result.reason); // NEW
        const receipt = await f.store.acceptedReceipt(id); assert.equal(receipt.payload.proposal.payload.userId, 'alice'); // NEW
    }
    const restarted = f.create(), state = await restarted.snapshot(); assert.equal(objects(state.xml).get(key('a')).label, 'Edited'); assert.equal(state.attribution[key('a')].userId, 'alice'); // NEW
});

test('history-style snapshot restore preserves former editor data through managed save and reload', async t => {
    const f = await fixture(t), baseline = diagram(), edited = diagram('Edited', { lastEditedByUserId: 'alice' }), restored = diagram('Historical', { lastEditedByUserId: 'former-user', trellis_actor_name: 'Former User', trellis_actor_role: 'regular', lastEditedAt: '1700000000000' }); // NEW
    assert.equal((await f.store.action(1, 'alice', { kind: 'save', baseXml: baseline, xml: edited })).ok, true); // NEW
    const claim = await f.store.action(1, 'alice', { kind: 'claim', baseXml: edited, xml: restored }); assert.equal(claim.ok, true, claim.reason); // NEW
    const saved = await f.store.action(1, 'alice', { kind: 'save', baseXml: edited, xml: restored }); assert.equal(saved.ok, true, saved.reason); // NEW
    const state = await f.create().snapshot(), cell = objects(state.xml).get(key('a')); assert.equal(cell.node.getAttribute('lastEditedByUserId'), 'former-user'); assert.equal(cell.node.getAttribute('lastEditedAt'), '1700000000000'); assert.equal(state.attribution[key('a')].userId, 'alice'); // NEW
});
