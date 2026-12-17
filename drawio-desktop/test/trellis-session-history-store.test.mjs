/** Signed saves and checked history proposals exercise the real coordinator persistence boundary. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import crypto from 'node:crypto'; // NEW
import { JSDOM } from 'jsdom'; // NEW
import { writeAtomic, writeImmutable } from '../src/main/trellis-file-persistence.js'; // CHANGE: use exact-byte writes and the real publication guards.
import { createCollaborationStore } from '../src/main/trellis-collaboration-store.js'; // NEW
import { objects } from '../src/main/trellis-collaboration-protocol.js'; // NEW
import { validatePermissionChanges } from '../src/main/trellis-permission-policy.js'; // NEW
const key = id => JSON.stringify(['', id]); // NEW
const escaped = value => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;'); // NEW
function diagram(label = 'Original', attributes = {}, extra = '') {
    const users = { usersEnabled: true, users: [{ id: 'alice', name: 'Alice', admin: true }, { id: 'viewer', name: 'Viewer' }] }; // NEW
    return '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + escaped(JSON.stringify(users)) + '"><mxCell parent="0"/></object><object id="a" label="' + escaped(label) + '" ' + Object.entries(attributes).map(([key, value]) => key + '="' + escaped(value) + '"').join(' ') + '><mxCell parent="1" vertex="1"/></object>' + extra + '</root></mxGraphModel>'; // NEW
}
async function fixture(t, options = {}, initial = diagram(), coordinator = 'alice') { // CHANGE: bind the signed fixture to the author of the supplied initial project.
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-session-history-')); // NEW
    t.after(async () => { assert.equal(path.dirname(directory), path.resolve(os.tmpdir())); assert.ok(path.basename(directory).startsWith('trellis-session-history-')); await fs.rm(directory, { recursive: true, force: true }); }); // NEW
    const pair = crypto.generateKeyPairSync('ed25519'), keys = { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }; // NEW
    const canvas = { protocolVersion: 6, shareId: 'garden', diagramId: 'diagram', filename: 'Garden.drawio', folderPath: directory, diagramPath: path.join(directory, 'Garden.drawio'), coordinatorDeviceId: 'device', coordinatorPublicKey: keys.publicKey, members: [{ deviceId: 'device', userId: 'alice', publicKey: keys.publicKey }] }; // NEW
    canvas.members[0].userId = coordinator; // NEW: the native Users fixture allocates its own project-local ID.
    const parameters = { canvas, keys, deviceId: 'device', profile: path.join(directory, 'private'), writeAtomic, writeImmutable, ...options }; // NEW
    const create = () => createCollaborationStore(parameters), store = create(); await store.initialize(initial); // CHANGE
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

/** Hold the actor and proposed reversal constant. Only publication changes between checks. */ // NEW
test('unpublished nested insertions reverse independently only under verified ancestry', async t => {
    const guard = await versionedGuard(t);
    const { store } = await fixture(t);
    const { xml: base } = await store.snapshot();
    const append = (xml, id, parent, attrs) => xml.replace('</root>',
        '<object id="' + id + '" ' + attrs + '><mxCell parent="' + parent + '" vertex="1"/></object></root>');
    const parent = append(base, 'parent', '1', 'trellis_owner_user_id="alice"');
    const group = append(parent, 'group', 'parent', 'label="Group"');
    const child = append(group, 'nested', 'group', 'label="Nested"');
    const check = (current, proposed, baseline = base) => store.action(1, 'alice', versionedPreflight(guard, baseline, current, proposed));
    for (const [from, to] of [[child, group], [group, parent], [parent, base], [base, parent], [parent, group], [group, child]]) {
        const result = await check(from, to);
        assert.equal(result.ok, true, result.reason);
    }
    const forged = xml => xml.replace('trellis_owner_user_id="alice"', 'trellis_owner_user_id="viewer"');
    assert.equal((await check(forged(child), forged(group))).code, 'PERMISSION_DENIED');
    assert.equal((await check(child, group.replace('label="Group"', 'label="Other"'))).ok, false);
    assert.equal((await check(child, group, parent)).ok, false);
    assert.equal((await store.snapshot()).xml, base);
});

test('audit: administrator can cancel a valid planting before and after its first signed save', async t => { // NEW
    const guard = await versionedGuard(t); // NEW
    const core = globalThis.TrellisReferenceCore; // NEW
    const store = core.putCatalogBatch(core.newStore({}), Object.fromEntries(core.CATALOGS.map(name => [name, { version: 1, items: [] }]))); // NEW
    const garden = { garden_module: '1', trellis_owner_user_id: 'alice', trellis_references_json: JSON.stringify(store) }; // NEW
    const f = await fixture(t, {}, diagram('Garden', garden)); // NEW
    const { xml: base } = await f.store.snapshot(); // NEW
    const planted = base.replace('</root>', // NEW
        '<object id="p" tiler_group="1" trellis_reference_pin="' + store.current + '" trellis_owner_user_id="alice"><mxCell parent="a" vertex="1"/></object>' + // NEW
        '<object id="c" plant_tiler="1"><mxCell parent="p" vertex="1"/></object></root>'); // NEW
    const action = input => f.store.action(1, 'alice', input); // NEW
    const pending = await action(versionedPreflight(guard, base, planted, base)); // NEW
    const forged = planted.replace('trellis_owner_user_id="alice"><mxCell parent="a"', 'trellis_owner_user_id="viewer"><mxCell parent="a"'); // NEW
    assert.notEqual(forged, planted); // NEW
    const denied = await action(versionedPreflight(guard, base, forged, base)); // NEW
    assert.equal(denied.code, 'PERMISSION_DENIED'); // NEW: an absent key alone cannot prove cancellation.
    const viewer = await f.store.action(2, 'viewer', versionedPreflight(guard, base, forged, base)); // NEW
    assert.equal(viewer.code, 'PERMISSION_DENIED'); // NEW: claiming ownership cannot grant accepted parent authority.
    const saved = await action({ kind: 'save', baseXml: base, xml: planted }); // NEW
    assert.ok(saved.ok, saved.reason); // NEW
    const published = await action(versionedPreflight(guard, planted, planted, base)); // NEW
    assert.ok(published.ok, published.reason); // NEW
    assert.ok(pending.ok, pending.reason); // NEW
}); // NEW

for (const titles of [['Sow'], ['Sow', 'Check'], ['Sow', 'Inspect', 'Check', 'Check']]) { // CHANGE: reverse order and equal titles.
    test('audit: saved bed scheduling and signed Undo/Redo survive restart with ' + titles.length + ' generated tasks', async t => { // NEW
        const { default: exercise } = await import('./helpers/session-history-schedule.cjs'); // NEW
        await exercise(t, fixture, titles); // NEW
    }); // NEW
} // NEW

test('audit: unpublished schedule with generated tasks reverses before its first signed save', async t => { // NEW
    const { default: exercise } = await import('./helpers/session-history-schedule.cjs'); // NEW
    await exercise(t, fixture, ['Sow', 'Check'], { unpublished: true }); // NEW
}); // NEW

test('audit: saved schedule reversal preserves a neighboring planting with a personal fold', { timeout: 220000 }, async t => { // CHANGE
    const { default: exercise } = await import('./helpers/session-history-schedule.cjs'); // NEW
    await exercise(t, fixture, ['Sow'], { foldedNeighbor: true }); // NEW
}); // NEW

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

/** Construct versioned evidence using the production browser implementation. */ // CHANGE
async function versionedGuard(t) { // CHANGE
    const dom = new JSDOM('', { runScripts: 'outside-only' }); t.after(() => dom.window.close()); // CHANGE
    for (const file of ['trellis-reference-core.js', 'trellis-session-history.js']) dom.window.eval(await fs.readFile(new URL('../drawio/src/main/webapp/js/' + file, import.meta.url), 'utf8')); // CHANGE
    return dom.window.TrellisSessionHistory; // CHANGE
} // CHANGE
function versionedPreflight(guard, baseXml, currentXml, xml) { // CHANGE
    const before = guard.capture(currentXml).objects, after = guard.capture(xml).objects, baseline = guard.capture(baseXml).objects; // CHANGE
    const changed = [...new Set([...before.keys(), ...after.keys()])].filter(key => guard.fingerprint(before.get(key)) !== guard.fingerprint(after.get(key))); // CHANGE
    const requirements = guard.requirements(before, after, changed), keys = Object.keys(requirements); // CHANGE
    return { kind: 'history-preflight', direction: 'undo', evidenceVersion: 2, requirements, baseXml, currentXml, xml, keys, expectedObjects: Object.fromEntries(keys.map(key => [key, guard.evidence(baseline.get(key), requirements[key])])) }; // CHANGE
} // CHANGE

/** Independent native editors share one signed coordinator. Only the second window publishes remote changes. */ // NEW
test('audit: two connected windows preserve unrelated edits and block overlapping reversals', async t => { // NEW
    const { default: editor } = await import('./helpers/session-history-fixture.cjs'); // NEW
    const local = editor(t), peer = editor(t), guard = local.w.TrellisSessionHistory; // NEW
    const actor = local.users.getCurrentUser().id; // NEW
    assert.equal(peer.users.getCurrentUser().id, actor); // NEW: same login must not bypass conflict checks.
    const target = local.create('target'), independent = local.create('independent'); // NEW
    const base = local.ui.getFileData(), f = await fixture(t, {}, base, actor); // NEW
    const document = peer.w.mxUtils.parseXml(base); // NEW
    peer.remote(() => new peer.w.mxCodec(document).decode(document.documentElement, peer.model)); // NEW
    const { default: identities } = await import('./helpers/project-identity-fixture.cjs'); // NEW
    identities.signIn(peer.users, 'Alice'); // NEW: the second window must authenticate against the opened project.
    assert.equal(peer.users.getCurrentUser().id, actor); // NEW
    local.undo.clear(); peer.undo.clear(); // NEW
    const checks = []; // NEW
    local.managed(proposal => { // NEW
        checks.push(proposal.direction); // NEW
        return f.store.action(1, actor, { ...versionedPreflight(guard, base, proposal.currentXml, proposal.xml), direction: proposal.direction }); // NEW
    }); // NEW
    local.patch(target, { label: 'Local' }); // NEW
    const publish = async (id, label) => { // NEW
        const baseXml = (await f.store.snapshot()).xml; // NEW
        peer.patch(peer.model.getCell(id), { label }); // NEW
        assert.equal(peer.model.getCell(id).getAttribute('label'), label, JSON.stringify(peer.notices)); // NEW
        const result = await f.store.action(2, actor, { kind: 'save', baseXml, xml: peer.ui.getFileData() }); // NEW
        assert.ok(result.ok, result.reason); // NEW
        assert.equal(guard.capture((await f.store.snapshot()).xml).objects.get(key(id)).node.getAttribute('label'), label); // NEW
    }; // NEW
    await publish('independent', 'Keep this'); // NEW
    local.remote(() => local.patch(independent, { label: 'Keep this' })); // NEW
    assert.equal(await local.undo.undo(), true, JSON.stringify(local.graph.__trellisSessionHistory.diagnostics())); // NEW
    assert.equal(independent.getAttribute('label'), 'Keep this'); // NEW
    assert.equal(await local.undo.redo(), true); // NEW
    await publish('target', 'Remote'); // NEW
    assert.deepEqual(checks, ['undo', 'redo']); // NEW
    const before = local.ui.getFileData(), cursor = local.undo.indexOfNextAdd; // NEW
    assert.equal(await local.undo.undo(), false); // NEW
    assert.equal(local.graph.__trellisSessionHistory.diagnostics().lastFailure.check, 'CONFLICT'); // NEW
    assert.equal(local.ui.getFileData(), before); assert.equal(local.undo.indexOfNextAdd, cursor); // NEW
}); // NEW

test('versioned ancestry evidence permits unrelated accepted additions while legacy evidence stays strict', async t => { // CHANGE
    const f = await fixture(t), guard = await versionedGuard(t), base = diagram(), current = diagram('Edited'), extra = '<object id="unrelated" label="Keep"><mxCell parent="1" vertex="1"/></object>'; // CHANGE
    assert.equal((await f.store.action(1, 'alice', { kind: 'save', baseXml: base, xml: diagram('Original', {}, extra) })).ok, true); // CHANGE
    const legacy = await f.store.action(1, 'alice', preflight(base, current, base)); assert.equal(legacy.code, 'CONFLICT'); assert.equal(legacy.historyEvidenceVersion, 2); // CHANGE
    const result = await f.store.action(1, 'alice', versionedPreflight(guard, base, current, base)); assert.equal(result.ok, true, result.reason); // CHANGE
    assert.match((await f.store.snapshot()).xml, /unrelated/); // CHANGE
}); // CHANGE

test('coordinator derives required evidence and rejects weakened or missing write and spatial purposes', async t => { // CHANGE
    const f = await fixture(t), guard = await versionedGuard(t), base = diagram(), input = versionedPreflight(guard, base, diagram('Edited'), base); // CHANGE
    assert.equal((await f.store.action(1, 'alice', input)).ok, true); // CHANGE
    const weak = structuredClone(input); weak.requirements[key('a')] = 'ancestor'; weak.expectedObjects[key('a')] = guard.evidence(guard.capture(base).objects.get(key('a')), 'ancestor'); // CHANGE
    assert.equal((await f.store.action(1, 'alice', weak)).code, 'HISTORY_EVIDENCE'); // CHANGE
    const missing = structuredClone(input); missing.keys = missing.keys.filter(value => value !== key('1')); assert.equal((await f.store.action(1, 'alice', missing)).code, 'HISTORY_EVIDENCE'); // CHANGE
    const unknown = { ...input, evidenceVersion: 99 }; assert.equal((await f.store.action(1, 'alice', unknown)).unavailable, true); // CHANGE
    const spatial = versionedPreflight(guard, base, base.replace('vertex="1"/>', 'vertex="1"><mxGeometry x="10" y="10" width="40" height="30" as="geometry"/></mxCell>'), base); // CHANGE
    assert.equal(spatial.requirements[key('1')], 'spatial'); spatial.requirements[key('1')] = 'ancestor'; spatial.expectedObjects[key('1')] = guard.evidence(guard.capture(base).objects.get(key('1')), 'ancestor'); // CHANGE
    assert.equal((await f.store.action(1, 'alice', spatial)).code, 'HISTORY_EVIDENCE'); // CHANGE
}); // CHANGE

test('versioned full evidence still rejects changed target content and identifies the object', async t => { // CHANGE
    const f = await fixture(t), guard = await versionedGuard(t), base = diagram(); // CHANGE
    assert.equal((await f.store.action(1, 'alice', { kind: 'save', baseXml: base, xml: diagram('Peer') })).ok, true); // CHANGE
    const result = await f.store.action(1, 'alice', versionedPreflight(guard, base, diagram('Edited'), base)); assert.equal(result.code, 'CONFLICT'); assert.equal(result.key, key('a')); // CHANGE
}); // CHANGE
