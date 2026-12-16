import electronFixtures from './helpers/electron-shutdown.cjs';
/** Run the shipped renderer and plugins, including a real task command, inside the disposable worker. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import { createRequire } from 'node:module'; // NEW
import { createFieldWorker, validateFieldJob } from '../src/main/trellis-field-worker.js'; // NEW
import { digest, inspectDiagram } from '../src/main/trellis-share-protocol.js'; // NEW
const require = createRequire(import.meta.url), executable = require('electron'); // NEW
import { fieldWorkerJob as job } from './helpers/field-worker-fixture.mjs'; // CHANGE
test('field job rejects another identity, stale input, and another worker’s packets', () => { // NEW
    const input = job(); assert.equal(validateFieldJob(input).acceptedHash, input.acceptedHash); // NEW
    assert.throws(() => validateFieldJob({ ...input, identityId: 'intruder' }), /active project user/); // NEW
    assert.throws(() => validateFieldJob({ ...input, acceptedHash: 'stale' }), /accepted field job/); // NEW
}); // NEW
test('production worker routes an edit to its original page when cell IDs repeat', { timeout: 420000 }, async t => { // NEW
    const worker = createFieldWorker({ spawnProcess: electronFixtures.fieldWorkerLauncher(t), executable }); t.after(() => worker.stop()); // NEW
    const input = job(), second = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="task" value="Drawing" vertex="1" parent="1"/></root></mxGraphModel>'; // CHANGE
    input.xml = '<mxfile><diagram id="first" name="First">' + input.xml + '</diagram><diagram id="second" name="Second">' + second + '</diagram></mxfile>'; input.acceptedHash = digest(input.xml); // NEW
    const result = await worker.run(input); assert.deepEqual(result.work.tasks.map(task => task.title), ['Water seedlings']); // CHANGE
    const operation = { id: 'phone:2', taskId: 'task', field: 'annotation', value: 'Workspace only', version: { time: 200, deviceId: 'phone', counter: 2 } }; // CHANGE
    const changed = await worker.run({ ...input, id: 'second-page', xml: result.xml, acceptedHash: digest(result.xml), packages: [{ schema: 1, kind: 'task-updates', diagramId: 'diagram', workerId: 'worker', operations: [operation], senderAuthorized: true }] }); // NEW
    assert.equal(changed.work.tasks.find(task => task.id === 'task').annotation, operation.value); // CHANGE
    const drawing = inspectDiagram(changed.xml).document.pages[1].doc; // NEW
    assert.equal(Array.from(drawing.getElementsByTagName('mxCell')).find(cell => cell.getAttribute('id') === 'task').getAttribute('value'), 'Drawing'); // NEW
    assert.equal(changed.work.acknowledgments.find(ack => ack.id === operation.id)?.status, 'applied'); // NEW
}); // NEW
test('production field worker projects permitted tasks and applies commands without project file access', { timeout: 420000 }, async t => { // NEW
    const worker = createFieldWorker({ spawnProcess: electronFixtures.fieldWorkerLauncher(t), executable }); t.after(() => worker.stop()); // NEW
    const input = job(), result = await worker.run(input); // NEW
    assert.equal(result.work.tasks.length, 1); assert.equal(result.work.tasks[0].title, 'Water seedlings'); // NEW
    const operation = { id: 'phone:1', taskId: 'task', field: 'annotation', value: 'Watered carefully', version: { time: 100, deviceId: 'phone', counter: 1 } }; // CHANGE
    const changed = await worker.run({ ...input, id: 'changed', xml: result.xml, acceptedHash: digest(result.xml), packages: [{ schema: 1, kind: 'task-updates', diagramId: 'diagram', workerId: 'worker', operations: [operation], senderAuthorized: true }] }); // NEW
    assert.equal(changed.work.tasks[0].annotation, 'Watered carefully'); assert.equal(changed.work.acknowledgments.find(ack => ack.id === operation.id)?.status, 'applied'); // NEW
    assert.equal(inspectDiagram(changed.xml).cells.find(cell => cell.id === 'task').node.getAttribute('card_note'), 'Watered carefully'); // NEW
    assert.deepEqual(worker.status(), { active: false, queued: 0, stopping: false }); // NEW
}); // NEW
