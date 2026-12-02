/** Real portable signatures and native saved-file checks cover the observation transfer boundary. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import { createFieldService } from '../src/main/trellis-field-service.js'; // NEW
import { materializeObservations } from '../android-companion/www/field-alerts.js'; // NEW
const I = globalThis.TrellisIdentityProtocol, C = globalThis.TrellisPermissionCore; // NEW
// A minimal bounded JPEG header exercises the native raster-header validator; browser QA uses encoded canvas photos. // NEW
const jpeg = 'data:image/jpeg;base64,' + Buffer.from([255, 216, 255, 192, 0, 17, 8, 0, 1, 0, 1, 3, 1, 17, 0, 2, 17, 0, 3, 17, 0, 255, 217]).toString('base64'); // NEW
const observation = () => ({ id: 'alert', authorUserId: 'worker', authorName: 'Worker', html: '<p>Leaf damage</p>', createdAt: 100, updatedAt: 100, resolvedAt: null, resolvedByUserId: null, resolvedByName: null, isAlert: true, observation: true, observedAt: 10, photos: [{ dataUrl: jpeg, thumbnail: jpeg }] }); // NEW
const work = () => ({ schema: 1, kind: 'field-work', packageId: crypto.randomUUID(), diagramId: 'diagram', workerId: 'worker', exportedAt: Date.now(), tasks: [], gardens: [], acknowledgments: [], observations: { version: 1, boards: [], tasks: [], objects: [{ id: 'bed', label: 'Kale bed', canReport: true, editable: false, discussion: C.encodeComments([observation()]) }] } }); // NEW
async function fixture(t) { // NEW
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-observation-')), filename = path.join(directory, 'Garden.drawio'), keys = await I.keyPair(), session = { identityId: 'identity', deviceId: 'desktop' }; // NEW
    const entry = { diagramId: 'diagram', workerId: 'worker', name: 'Test garden', path: filename, available: true }; let updates = []; // NEW
    const identities = { requireSession: async () => {}, session: () => session, metadataRoot: () => directory, state: async () => ({ devices: [{ id: 'desktop', publicKey: keys.publicKey }] }), signAction: async (kind, fields) => I.sign({ ...fields, schema: 1, id: crypto.randomUUID(), identityId: 'identity', author: 'desktop', kind, time: Date.now() }, keys.privateKey) }; // NEW
    const library = { getEntry: async () => entry, list: async () => ({ gardens: [entry] }), verifiedRecords: async (_, folder) => { if (path.basename(folder) === 'updates') return updates; try { return await Promise.all((await fs.readdir(folder)).filter(name => name.endsWith('.json')).map(async name => JSON.parse(await fs.readFile(path.join(folder, name), 'utf8')))); } catch (error) { if (error.code === 'ENOENT') return []; throw error; } } }; // NEW
    const service = createFieldService({ identities, library }); t.after(() => fs.rm(directory, { recursive: true, force: true })); // NEW
    async function records() { const folder = path.join(directory, 'field/diagram/worker/observations'); return (await Promise.all((await fs.readdir(folder)).map(async name => ({ value: JSON.parse(await fs.readFile(path.join(folder, name), 'utf8')) })))); } // NEW
    const escape = value => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); // NEW
    async function save(value, discussion) { const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_field_acknowledgments_json="' + escape(JSON.stringify(value.acknowledgments)) + '"><mxCell parent="0"/></object><object id="bed" trellis_field_object_id="bed" trellis_comments_json="' + escape(discussion) + '"><mxCell parent="1" vertex="1"/></object></root></mxGraphModel>'; await fs.writeFile(filename, xml); return { work: value, path: filename, savedHash: crypto.createHash('sha256').update(xml).digest('hex') }; } // NEW
    return { service, records, keys, save, identities, setUpdates(value) { updates = value; } }; // NEW
} // NEW
test('signed media and paged comments materialize without repeating photos in task packages', async t => { // NEW
    const f = await fixture(t), input = work(); // NEW
    const published = await f.service.publishWork({ work: input }), records = await f.records(); // NEW
    assert.equal(records.length, 2); assert.doesNotMatch(JSON.stringify(published.work), /data:image\/jpeg/); assert.equal(published.work.observations.objects[0].pages.length, 1); // NEW
    const devices = new Map([['desktop', f.keys.publicKey]]), installed = { identityId: 'identity' }, restored = await materializeObservations(published.work, records, installed, devices, I); // NEW
    assert.deepEqual(restored.observations.objects[0].comments[0].photos, observation().photos); // NEW
    await f.service.publishWork({ work: work() }); assert.equal((await f.records()).length, 2, 'unchanged signed content is reused'); // NEW
    assert.equal(await materializeObservations(published.work, records.filter(record => record.value.payload.data.kind !== 'photo'), installed, devices, I), null); // NEW
    await assert.rejects(materializeObservations(published.work, records, { identityId: 'different' }, devices, I), /verification/); // NEW
    const tampered = structuredClone(records); tampered[0].value.payload.data.changed = true; await assert.rejects(materializeObservations(published.work, tampered, installed, devices, I), /verification/); // NEW
    const portable = await materializeObservations(input, [], installed, devices, I); assert.equal(portable.observations.objects[0].comments[0].id, 'alert'); // NEW
}); // NEW
test('native acknowledgment rejects a fabricated applied receipt until the observation itself is saved', async t => { // NEW
    const f = await fixture(t), value = work(), version = { time: 100, deviceId: 'desktop', counter: 1 }, op = { id: 'desktop:1', taskId: 'bed', field: 'alert', value: { type: 'post', alertId: 'alert', text: 'Leaf damage', observedAt: 10, photos: observation().photos }, version }; // NEW
    const packet = { schema: 1, kind: 'task-updates', diagramId: 'diagram', workerId: 'worker', operations: [op] }; f.setUpdates([await f.identities.signAction('task-updates', { updates: packet })]); // NEW
    value.acknowledgments = [{ id: op.id, taskId: 'bed', field: 'alert', version, status: 'applied', result: {}, message: '' }]; value.observations.objects[0].discussion = ''; // NEW
    await assert.rejects(f.service.acknowledge(await f.save(value, '')), /content.*durably saved/); // NEW
    value.observations.objects[0].discussion = C.encodeComments([observation()]); const accepted = await f.service.acknowledge(await f.save(value, value.observations.objects[0].discussion)); assert.equal(accepted.ok, true); // NEW
}); // NEW
test('saved observation text verification tolerates browser HTML serialization of Unicode whitespace and newlines', async t => { // NEW
    const f = await fixture(t), value = work(), version = { time: 101, deviceId: 'desktop', counter: 1 }, text = 'Leaf\u00a0damage\nNew line', op = { id: 'desktop:1', taskId: 'bed', field: 'alert', value: { type: 'post', alertId: 'alert', text, observedAt: 10, photos: observation().photos }, version }; // NEW
    f.setUpdates([await f.identities.signAction('task-updates', { updates: { schema: 1, kind: 'task-updates', diagramId: 'diagram', workerId: 'worker', operations: [op] } })]); // NEW
    value.acknowledgments = [{ id: op.id, taskId: 'bed', field: 'alert', version, status: 'applied', result: {}, message: '' }]; value.observations.objects[0].discussion = C.encodeComments([{ ...observation(), html: '<p>Leaf&nbsp;damage<br>New line</p>' }]); // NEW
    assert.equal((await f.service.acknowledge(await f.save(value, value.observations.objects[0].discussion))).ok, true); // NEW
}); // NEW
test('comment histories paginate while unchanged photo bytes are transferred once', async t => { // NEW
    const f = await fixture(t), value = work(); value.observations.objects[0].discussion = C.encodeComments(Array.from({ length: 25 }, (_, index) => ({ ...observation(), id: 'alert-' + index }))); // NEW
    const result = await f.service.publishWork({ work: value }), records = await f.records(); assert.equal(result.work.observations.objects[0].pages.length, 2); assert.equal(records.length, 3); // NEW
    const materialized = await materializeObservations(result.work, records, { identityId: 'identity' }, new Map([['desktop', f.keys.publicKey]]), I); assert.equal(materialized.observations.objects[0].comments.length, 25); // NEW
}); // NEW
test('an identity switch during signing cannot publish another identity field snapshot', async t => { // NEW
    const f = await fixture(t), sign = f.identities.signAction; // NEW
    f.identities.signAction = async (...args) => { const result = await sign(...args); f.identities.session = () => ({ identityId: 'different', deviceId: 'other' }); return result; }; // NEW
    await assert.rejects(f.service.publishWork({ work: work() }), /identity changed/); // NEW
}); // NEW
