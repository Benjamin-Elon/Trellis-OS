/** Recovery must preserve private creations and never replace independently accepted work. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import { prepareEditorRecovery } from '../src/main/trellis-editor-recovery.js'; // NEW
import { objects } from '../src/main/trellis-collaboration-protocol.js'; // NEW
import { createCollaborationStore } from '../src/main/trellis-collaboration-store.js'; // NEW
import { createDraftStore } from '../src/main/trellis-draft-store.js'; // NEW
import '../drawio/src/main/webapp/js/trellis-editing-holds.js'; // NEW
const key = id => JSON.stringify(['page', id]); // NEW
const base = '<mxfile><diagram id="page"><mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="{&quot;users&quot;:[{&quot;id&quot;:&quot;alice&quot;,&quot;admin&quot;:true}]}"><mxCell parent="0"/></object><object id="a" label="A"><mxCell vertex="1" parent="1"/></object><object id="b" label="B"><mxCell vertex="1" parent="1"/></object></root></mxGraphModel></diagram></mxfile>'; // NEW
const add = (xml, content) => xml.replace('</root>', content + '</root>'); // NEW
const creation = '<object id="garden" garden_module="1" label="Private"><mxCell vertex="1" parent="1"/></object><object id="team" team_module="1"><mxCell vertex="1" parent="1"/></object>'; // NEW
const merge = (...args) => globalThis.TrellisEditingHolds.mergeFields(...args); // NEW

test('three-way recovery keeps independent draft fields and visibly favors every current change', () => { // NEW
    const result = merge({ name: 'Garden', width: 4, length: 8 }, { name: 'Kitchen', width: 6, length: 8 }, { name: 'Garden', width: 8, length: 10 }); // NEW
    assert.deepEqual(result.values, { name: 'Kitchen', width: 8, length: 10 }); // NEW
    assert.deepEqual(result.updated.sort(), ['length', 'width']); assert.deepEqual(result.displaced, [{ field: 'width', previous: 6, current: 8 }]); // NEW
    assert.deepEqual(merge({ width: 4 }, { width: 8 }, { width: 8 }).updated, []); // NEW
}); // NEW
test('unit changes invalidate coupled draft dimensions without losing independent names', () => { // NEW
    const result = merge({ units: 'metric', width: 4, name: 'Garden' }, { units: 'metric', width: 6, name: 'Kitchen' }, { units: 'imperial', width: 13, name: 'Garden' }, [['units', 'width']]); // NEW
    assert.deepEqual(result.values, { units: 'imperial', width: 13, name: 'Kitchen' }); // NEW
}); // NEW
test('stable collections respect current deletion, preserve draft additions, and merge independent items', () => { // NEW
    const result = merge({ items: [{ id: 'a', quantity: 1 }, { id: 'b', quantity: 2 }] }, { items: [{ id: 'a', quantity: 8 }, { id: 'b', quantity: 3 }, { id: 'c', quantity: 4 }] }, { items: [{ id: 'a', quantity: 9 }] }); // NEW
    assert.deepEqual(result.values.items, [{ id: 'a', quantity: 9 }, { id: 'c', quantity: 4 }]); // NEW
    assert.ok(result.updated.includes('items[b]')); // NEW
}); // NEW
test('creation recovery restores its native action group while retaining unrelated accepted updates privately', () => { // NEW
    const draftXml = add(base, creation), accepted = base.replace('label="B"', 'label="Peer B"'); // NEW
    const result = prepareEditorRecovery({ baseXml: base, draftXml, viewXml: base, targets: [key('garden')], actions: [[key('garden'), key('team')]] }, accepted, 'alice', 0); // NEW
    assert.deepEqual(result.creationKeys.sort(), [key('garden'), key('team')].sort()); // NEW
    assert.equal(objects(result.baseXml).has(key('garden')), false); assert.equal(objects(result.xml).get(key('b')).label, 'B'); // NEW
    assert.equal(objects(accepted).has(key('garden')), false); // NEW
}); // NEW
test('native model defaults do not turn a private creation into a project-wide recovery', () => { // NEW
    const draftXml = add(base, creation).replace('<mxGraphModel>', '<mxGraphModel fold="1" math="0" page="1" pageHeight="1169" pageWidth="827"/>').replace('pageWidth="827"/>', 'pageWidth="827">'); // NEW
    const result = prepareEditorRecovery({ baseXml: base, draftXml, viewXml: base, targets: [key('garden')], actions: [[key('garden'), key('team')]] }, base, 'alice', 0); // NEW
    assert.equal(result.creationKeys.length, 2); assert.equal(objects(result.xml).get(key('garden')).label, 'Private'); // NEW
}); // NEW
test('existing-object recovery refreshes affected inputs but never recreates deleted objects', () => { // NEW
    const accepted = base.replace('label="A"', 'label="Peer A"').replace('label="B"', 'label="Peer B"'); // NEW
    const result = prepareEditorRecovery({ baseXml: base, draftXml: base, viewXml: base, targets: [key('a')] }, accepted, 'alice', 0); // NEW
    assert.equal(objects(result.baseXml).get(key('a')).label, 'Peer A'); assert.equal(objects(result.baseXml).get(key('b')).label, 'B'); // NEW
    const deleted = base.replace('<object id="a" label="A"><mxCell vertex="1" parent="1"/></object>', ''); // NEW
    assert.throws(() => prepareEditorRecovery({ baseXml: base, draftXml: base, viewXml: base, targets: [key('a')] }, deleted, 'alice', 0), /was deleted/); // NEW
}); // NEW
test('creation recovery rejects collisions, unavailable pages, and unauthorized creators', () => { // NEW
    const input = { baseXml: base, draftXml: add(base, creation), viewXml: base, targets: [key('garden')], actions: [[key('garden'), key('team')]] }; // NEW
    assert.throws(() => prepareEditorRecovery(input, add(base, creation.replace('Private', 'Someone else')), 'alice', 0), /identifier already exists/); // NEW
    assert.throws(() => prepareEditorRecovery(input, base.replace('id="page"', 'id="other"'), 'alice', 0), /structure changed/); // NEW
    assert.throws(() => prepareEditorRecovery(input, base, 'unknown', 0), /access|permission|user|log in/i); // NEW
}); // NEW
test('coordinator recovery acquires a fresh claim and acknowledges a private view without publishing', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-editor-recovery-')); // NEW
    t.after(() => fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })); // NEW
    const pair = crypto.generateKeyPairSync('ed25519'), keys = { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) }; // NEW
    const canvas = { protocolVersion: 5, shareId: 'project', diagramId: 'diagram', folderPath: path.join(root, 'project'), diagramPath: path.join(root, 'project', 'Garden.drawio'), coordinatorDeviceId: 'device', coordinatorPublicKey: keys.publicKey, members: [{ deviceId: 'device', userId: 'alice', publicKey: keys.publicKey }] }; // NEW
    const writeAtomic = async (file, value) => { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, value); }; // NEW
    let acquisitions = 0; // NEW
    const journal = createCollaborationStore({ canvas, deviceId: 'device', keys, profile: root, writeAtomic, writeImmutable: async (file, value) => { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, JSON.stringify(value), { flag: 'wx' }); }, acquireEditing: async (_actor, input) => { acquisitions++; assert.deepEqual(input.claimIds, ['expired']); return { ok: true, collaboration: { holds: [{ key: key('garden'), claimId: 'fresh' }] } }; } }); // NEW
    await journal.initialize(base); await journal.action(1, 'alice', { kind: 'open-view' }); const before = await journal.read(); // NEW
    const result = await journal.action(1, 'alice', { kind: 'recover-editor', baseXml: base, draftXml: add(base, creation), viewXml: base, targets: [key('garden')], actions: [[key('garden'), key('team')]], claimIds: ['expired'] }); // NEW
    assert.equal(result.ok, true); assert.equal(acquisitions, 1); assert.equal(result.collaboration.holds[0].claimId, 'fresh'); // NEW
    const ack = await journal.action(1, 'alice', { kind: 'ack-refresh', receipt: result.receipt }); assert.equal(ack.ok, true); // NEW
    const after = await journal.read(); assert.equal(after.xml, before.xml); assert.equal(after.sequence, before.sequence); // NEW
}); // NEW
test('completed recovery stays available for reference and cannot hide a newer draft or another author', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-recovery-complete-')); t.after(() => fs.rm(root, { recursive: true, force: true })); // NEW
    const writeAtomic = async (file, value) => { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, value); }; // NEW
    const store = createDraftStore({ profile: root, canvas: { shareId: 'project', diagramId: 'diagram' }, writeAtomic }); // NEW
    const input = { revision: 1, baseXml: base, xml: base, editorDrafts: [{ kind: 'object-form', targets: [key('a')], note: 'unfinished' }] }; // NEW
    await store.checkpoint('alice', 'session', input); const original = (await store.restore('alice')).drafts[0]; // NEW
    await assert.rejects(store.complete('bob', original.draftId, original.draftHash), /another author/); // NEW
    assert.equal((await store.complete('alice', original.draftId, original.draftHash)).ok, true); // NEW
    const archived = (await store.restore('alice')).drafts[0]; assert.equal(archived.resolved, true); assert.equal(archived.editorDrafts[0].note, 'unfinished'); // NEW
    await store.checkpoint('alice', 'session', { ...input, revision: 2, editorDrafts: [{ ...input.editorDrafts[0], note: 'new work' }] }); // NEW
    assert.equal((await store.complete('alice', original.draftId, original.draftHash)).superseded, true); assert.equal((await store.restore('alice')).drafts[0].resolved, false); // NEW
}); // NEW
test('finishing one recovered editor never hides another editor in the same checkpoint', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-recovery-editors-')); t.after(() => fs.rm(root, { recursive: true, force: true })); // NEW
    const writeAtomic = async (file, value) => { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, value); }; // NEW
    const store = createDraftStore({ profile: root, canvas: { shareId: 'project', diagramId: 'diagram' }, writeAtomic }); // NEW
    await store.checkpoint('alice', 'session', { revision: 1, baseXml: base, xml: base, editorDrafts: [{ kind: 'object-form', targets: [key('a')], note: 'A' }, { kind: 'object-form', targets: [key('b')], note: 'B' }] }); // NEW
    const original = (await store.restore('alice')).drafts[0]; // NEW
    await store.complete('alice', original.draftId, original.draftHash, original.editorDrafts[0].recoveryId); // NEW
    let restored = (await store.restore('alice')).drafts[0]; assert.equal(restored.resolved, false); assert.equal(restored.editorDrafts[0].resolved, true); assert.equal(restored.editorDrafts[1].resolved, false); // NEW
    await store.complete('alice', original.draftId, original.draftHash, original.editorDrafts[1].recoveryId); // NEW
    restored = (await store.restore('alice')).drafts[0]; assert.equal(restored.resolved, true); assert.equal(restored.editorDrafts.length, 2); // NEW
}); // NEW
