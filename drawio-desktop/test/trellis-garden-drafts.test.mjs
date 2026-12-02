/** Garden draft removal retains dependency-safe rollback and ordinary document recovery policy. */ // CHANGE
import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import os from 'node:os'; // CHANGE
import path from 'node:path'; // CHANGE
import crypto from 'node:crypto'; // CHANGE
import zlib from 'node:zlib'; // CHANGE
import { writeAtomic as persistAtomic, writeImmutable } from '../src/main/trellis-file-persistence.js'; // CHANGE: observe the real writer without replacing canonical serialization or commit guards.
import { gardenDraftsDisabled } from '../src/main/trellis-draft-policy.js'; // CHANGE
import { createCollaborationStore } from '../src/main/trellis-collaboration-store.js'; // CHANGE
import { objects } from '../src/main/trellis-collaboration-protocol.js'; // CHANGE

const key = id => JSON.stringify(['page', id]); // CHANGE
const base = '<mxfile><diagram id="page"><mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="{&quot;users&quot;:[{&quot;id&quot;:&quot;alice&quot;,&quot;admin&quot;:true}]}"><mxCell parent="0"/></object><object id="a" label="A"><mxCell vertex="1" parent="1"/></object><object id="b" label="B"><mxCell vertex="1" parent="1"/></object></root></mxGraphModel></diagram></mxfile>'; // CHANGE

test('garden policy recognizes registrations and compressed project metadata without disabling ordinary files', () => { // CHANGE
    assert.equal(gardenDraftsDisabled({ filename: '/ordinary.drawio', xml: base }), false); // CHANGE
    assert.equal(gardenDraftsDisabled({ filename: '/garden.drawio', xml: base, canvases: [{ path: '/garden.drawio', localOnly: true }] }), true); // CHANGE
    assert.equal(gardenDraftsDisabled({ filename: '/renamed.drawio', canvases: [{ path: '/garden.drawio', previousPaths: ['/renamed.drawio'] }] }), true); // CHANGE
    const project = base.replace('label="A"', 'label="A" trellis_references_json="{}"'); // CHANGE
    const model = project.match(/<mxGraphModel>[\s\S]*<\/mxGraphModel>/)[0]; // CHANGE
    const compressed = '<mxfile><diagram id="page">' + zlib.deflateRawSync(Buffer.from(encodeURIComponent(model))).toString('base64') + '</diagram></mxfile>'; // CHANGE
    assert.equal(gardenDraftsDisabled({ xml: project }), true); assert.equal(gardenDraftsDisabled({ xml: compressed }), true); // CHANGE
}); // CHANGE

test('discard rolls back the affected group without snapshots or changes to accepted content', async t => { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-discard-')); t.after(() => fs.rm(root, { recursive: true, force: true })); // CHANGE
    const pair = crypto.generateKeyPairSync('ed25519'), keys = { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) }; // CHANGE
    const canvas = { shareId: 'project', diagramId: 'diagram', folderPath: root, diagramPath: path.join(root, 'garden.drawio'), filename: 'garden.drawio', protocolVersion: 6, members: [], coordinatorDeviceId: 'device', coordinatorPublicKey: keys.publicKey }; // CHANGE
    const writes = [], writeAtomic = async (file, value, options) => { writes.push(file); return persistAtomic(file, value, options); }; // CHANGE
    const journal = createCollaborationStore({ canvas, deviceId: 'device', keys, profile: root, writeAtomic, writeImmutable }); // CHANGE
    await journal.initialize(base); writes.length = 0; // CHANGE
    const draft = base.replace('label="A"', 'label="Unfinished A"').replace('label="B"', 'label="Unfinished B"'); // CHANGE
    const result = await journal.action(1, 'alice', { kind: 'discard-holds', baseXml: base, xml: draft, targets: [key('a')] }); // CHANGE
    assert.equal(objects(result.xml).get(key('a')).label, 'A'); assert.equal(objects(result.xml).get(key('b')).label, 'Unfinished B'); // CHANGE
    assert.equal(result.recoveryPath, undefined); assert.equal(result.editorDataPath, undefined); assert.equal((await journal.read()).xml, base); // CHANGE
    assert.deepEqual(writes, []); // CHANGE
    const coupled = await journal.action(1, 'alice', { kind: 'discard-holds', baseXml: base, xml: draft, targets: [key('a')], actions: [[key('a'), key('b')]] }); // CHANGE
    assert.equal(coupled.xml, base); // CHANGE
    for (const kind of ['recover-holds', 'recover-editor', 'resume-holds', 'recovery-data']) await assert.rejects(journal.action(1, 'alice', { kind }), /Unsupported/); // CHANGE
}); // CHANGE
