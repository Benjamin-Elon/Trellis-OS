/** Observation policy and runtime regressions exercise real mxGraph/comment normalization. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs'; // NEW
import { createRequire } from 'node:module'; // NEW
import '../drawio/src/main/webapp/js/trellis-permission-core.js'; // NEW
import '../drawio/src/main/webapp/js/trellis-field-protocol.js'; // NEW
const require = createRequire(import.meta.url), harness = require('./helpers/object-details-harness.cjs'), C = globalThis.TrellisPermissionCore, P = globalThis.TrellisFieldProtocol; // NEW
const actor = { enabled: true, editable: false, canReport: true, user: { id: 'reporter', name: 'Reporter' } }; // NEW
const item = (id = 'alert') => ({ id, authorUserId: 'reporter', authorName: 'Reporter', html: '<p>Damaged leaves</p>', createdAt: 100, updatedAt: 100, resolvedAt: null, resolvedByUserId: null, resolvedByName: null, isAlert: true, observation: true, observedAt: 20, photos: [] }); // NEW
test('report-only authority adds one flagged observation but cannot edit, moderate, or smuggle other changes', () => { // NEW
    const raw = C.encodeComments([item()]); // NEW
    assert.equal(C.commentsChangeAllowed('', raw, actor, 100, value => value), true); // NEW
    assert.equal(C.commentsChangeAllowed('', C.encodeComments([{ ...item(), isAlert: false }]), actor, 100, value => value), false); // NEW
    assert.equal(C.commentsChangeAllowed(raw, C.encodeComments([{ ...item(), html: '<p>Rewritten</p>' }]), actor, 100, value => value), false); // NEW
    assert.equal(C.commentsChangeAllowed(raw, C.encodeComments([{ ...item(), resolvedAt: 101, resolvedByUserId: 'reporter', resolvedByName: 'Reporter' }]), actor, 101, value => value), false); // NEW
    assert.equal(C.commentsChangeAllowed('', C.encodeComments([item(), item('second')]), actor, 100, value => value), false); // NEW
    assert.equal(C.commentsChangeAllowed('', raw, { ...actor, canReport: false }, 100, value => value), false); // NEW
}); // NEW
test('legacy schema upgrades preserve meaning and attachments are strictly typed and bounded', () => { // NEW
    const { observation, observedAt, photos, ...legacy } = item('legacy'), old = JSON.stringify({ version: 2, comments: [legacy] }); // NEW
    const next = C.encodeComments([C.parseComments(old)[0], item()], old); // NEW
    assert.equal(JSON.parse(next).version, 3); assert.equal(C.parseComments(next)[0].observation, false); // NEW
    assert.equal(C.commentsChangeAllowed(old, next, actor, 100, value => value), true); // NEW
    assert.equal(C.commentsChangeAllowed(next, old, { ...actor, editable: true }, 100, value => value), false); // NEW
    assert.throws(() => C.commentPhotos([{ dataUrl: 'https://example.invalid/photo.jpg', thumbnail: 'data:image/jpeg;base64,AA==' }]), /limit/); // NEW
    assert.throws(() => C.commentPhotos(Array(4).fill({})), /three/); // NEW
    assert.throws(() => C.parseComments(JSON.stringify({ version: 3, comments: [{ ...item(), photos: [], surprise: true }] })), /damaged/); // NEW
}); // NEW
test('native transition permits reporting on readable objects without permitting description or geometry changes', () => { // NEW
    const store = { usersEnabled: true, users: [{ id: 'reporter', name: 'Reporter' }, { id: 'owner', name: 'Owner' }], invites: [], pendingUsers: [] }; // NEW
    const garden = { key: 'garden', id: 'garden', parent: null, vertex: true, attributes: { garden_module: '1', trellis_owner_user_id: 'owner', trellis_access_grants_json: JSON.stringify([{ userId: 'reporter', preset: 'visitor' }]) } }; // NEW
    const bed = { key: 'bed', id: 'bed', parent: 'garden', vertex: true, attributes: { garden_bed: '1' } }, before = C.snapshot({ store, cells: [garden, bed] }); // NEW
    assert.equal(C.authorize(before, 'reporter', 'reportObservation', 'bed', 100).allowed, true); assert.equal(C.authorize(before, 'reporter', 'edit', 'bed', 100).allowed, false); // NEW
    const after = C.snapshot({ store, cells: [garden, { ...bed, attributes: { ...bed.attributes, trellis_comments_json: C.encodeComments([item()]) } }] }); // NEW
    const options = { commentsChangeAllowed: (a, b, actor, at) => C.commentsChangeAllowed(a, b, actor, at, value => value) }; // NEW
    assert.equal(C.validateTransition(before, after, 'reporter', 100, options).allowed, true); // NEW
    const mixed = C.snapshot({ store, cells: [garden, { ...bed, attributes: { ...after.cells.bed.attributes, trellis_details_html: '<p>Unrelated edit</p>' } }] }); // NEW
    assert.equal(C.validateTransition(before, mixed, 'reporter', 100, options).allowed, false); // NEW
    const moved = C.snapshot({ store, cells: [garden, { ...bed, geometry: { x: 40 }, attributes: after.cells.bed.attributes }] }); // NEW
    assert.equal(C.validateTransition(before, moved, 'reporter', 100, options).allowed, false); // NEW
}); // NEW
test('desktop observation posting is idempotent, keeps acceptance time separate, and rejects stale moderation', async t => { // NEW
    const h = harness(t); h.policy.canReportObservation = () => true; h.policy.getAccessSummary = () => ({ ownerUserId: 'owner', effectiveOpen: true }); h.policy.editable = false; // NEW
    for (const file of ['trellis-field-protocol.js', 'trellis-observations-runtime.js']) h.w.eval(fs.readFileSync(new URL('../drawio/src/main/webapp/js/' + file, import.meta.url), 'utf8')); // NEW
    const cell = h.vertex('bed', null, { trellis_field_object_id: 'bed-stable', garden_bed: '1' }), api = h.w.TrellisObservationsRuntime.install(h.ui); // NEW
    const post = { type: 'post', alertId: 'observation', text: 'Holes <on> leaves', photos: [], observedAt: 10 }; // NEW
    await api.apply('bed-stable', post); await api.apply('bed-stable', post); // NEW
    let comments = h.core.parseComments(cell.getAttribute('trellis_comments_json')); assert.equal(comments.length, 1); assert.equal(comments[0].isAlert, true); assert.equal(comments[0].observedAt, 10); assert.ok(comments[0].createdAt > 10); assert.match(comments[0].html, /&lt;on&gt;/); // NEW
    await assert.rejects(api.apply('bed-stable', { type: 'resolve', alertId: 'observation', baseline: api.baseline(comments[0]) }), /Object-edit/); // NEW
    h.policy.editable = true; const stale = api.baseline(comments[0]); const raw = h.core.changeComments(cell.getAttribute('trellis_comments_json'), { type: 'edit', id: 'observation', html: '<p>Updated diagnosis</p>', isAlert: true, baseline: JSON.stringify(comments[0]) }, { enabled: true, editable: true, user: h.policy.getCurrentUser() }); cell.value.setAttribute('trellis_comments_json', raw); // NEW
    await assert.rejects(api.apply('bed-stable', { type: 'resolve', alertId: 'observation', baseline: stale }), /changed/); // NEW
    comments = h.core.parseComments(raw); await api.apply('bed-stable', { type: 'resolve', alertId: 'observation', baseline: api.baseline(comments[0]) }); assert.notEqual(h.core.parseComments(cell.getAttribute('trellis_comments_json'))[0].resolvedAt, null); // NEW
    await assert.rejects(api.apply('replacement', post), /original object/); // NEW
}); // NEW
test('queued alert commands remain pending until a real acknowledgment while task progress can merge independently', () => { // NEW
    const work = { schema: 1, kind: 'field-work', packageId: 'package', diagramId: 'diagram', workerId: 'reporter', exportedAt: 1, tasks: [{ id: 'task', progress: { state: 'TODO' }, annotation: '', versions: {}, locations: [] }], gardens: [], acknowledgments: [] }; // NEW
    const operations = [{ id: 'phone:1', taskId: 'task', field: 'progress', value: { state: 'DONE', completedDay: '2026-12-01' }, version: { time: 100, deviceId: 'phone', counter: 1 } }, { id: 'phone:2', taskId: 'bed', field: 'alert', value: { type: 'post', alertId: 'report', text: 'Damage', photos: [], observedAt: 10 }, version: { time: 101, deviceId: 'phone', counter: 2 } }]; // NEW
    const pending = { schema: 1, kind: 'task-updates', diagramId: 'diagram', workerId: 'reporter', operations }, refreshed = P.refreshWork(work, pending); // NEW
    assert.equal(refreshed.work.tasks[0].progress.state, 'DONE'); assert.equal(refreshed.work.acknowledgments.length, 1); assert.equal(refreshed.pending.operations.length, 2); // NEW
    const accepted = { ...work, acknowledgments: [{ id: 'phone:2', taskId: 'bed', field: 'alert', status: 'permission-rejected' }] }; assert.equal(P.refreshWork(accepted, pending).pending.operations.length, 1); // NEW
    assert.throws(() => P.alertCommand({ type: 'createTask', alertId: 'alert', boardId: 'board', title: 'Fix', due: '2026-02-30' }), /calendar|day/); // NEW
}); // NEW
test('accepted transitions reject competing task links even with differently ordered JSON keys', () => { // NEW
    const store = { usersEnabled: true, users: [{ id: 'admin', name: 'Admin', admin: true }], invites: [], pendingUsers: [] }, before = C.snapshot({ store, cells: [] }); // NEW
    const cells = ['one', 'two'].map((key, index) => ({ key, id: key, parent: null, vertex: true, attributes: { kanban_card: '1', trellis_alert_source_json: JSON.stringify(index ? { alertId: 'alert', objectId: 'bed' } : { objectId: 'bed', alertId: 'alert' }) } })); // NEW
    const result = C.validateTransition(before, C.snapshot({ store, cells }), 'admin', 100); assert.equal(result.allowed, false); assert.match(result.reason, /only one/); // NEW
}); // NEW
test('desktop alert controls show photos, create linked work, and preserve the task when resolving by default', async t => { // NEW
    const h = harness(t); h.w.HTMLDialogElement.prototype.showModal = function () { this.open = true; }; h.w.HTMLDialogElement.prototype.close = function () { this.open = false; }; // NEW
    h.policy.canReportObservation = h.policy.canAddCell = h.policy.canDeleteCell = () => true; h.policy.getAccessSummary = () => ({ ownerUserId: 'owner', effectiveOpen: true }); // NEW
    for (const file of ['trellis-field-protocol.js', 'trellis-observations-runtime.js']) h.w.eval(fs.readFileSync(new URL('../drawio/src/main/webapp/js/' + file, import.meta.url), 'utf8')); // NEW
    const record = { ...item(), authorUserId: 'user-a', authorName: 'user-a', photos: [{ dataUrl: 'data:image/jpeg;base64,AA==', thumbnail: 'data:image/jpeg;base64,AA==' }] }, source = h.vertex('source', null, { trellis_field_object_id: 'source-stable', trellis_comments_json: C.encodeComments([record]) }), board = h.vertex('board', null, { trellis_field_object_id: 'board-stable', board_key: 'KANBAN_BOARD' }); // NEW
    let task; h.w.Trellis.taskCommands = { getAlertTaskBoards: () => [{ cell: board, roles: [] }], createAlertTask: (_, cell, alert, input) => task = h.vertex('follow-up', null, { trellis_field_object_id: 'task-stable', kanban_card: '1', title: input.title, trellis_alert_source_json: JSON.stringify({ objectId: cell.getAttribute('trellis_field_object_id'), alertId: alert.id }) }) }; // NEW
    h.w.TrellisObservationsRuntime.install(h.ui); h.controller.open(source); const panel = h.w.document.querySelector('[data-comment-id="alert"]'); assert.equal(panel.querySelectorAll('img').length, 1); panel.querySelector('[data-comment-action="createTask"]').click(); await h.tick(); // NEW
    const dialog = h.w.document.querySelector('dialog'); assert.ok(dialog); assert.equal(dialog.querySelector('select').value, 'board-stable'); [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Create task').click(); await h.tick(); assert.ok(task); assert.equal(h.graph.getModel().getCell(task.id), task); // NEW
    h.controller.refresh(); h.w.document.querySelector('[data-comment-id="alert"] [data-comment-action="resolve"]').click(); await h.tick(); const resolution = h.w.document.querySelector('dialog'); assert.equal(resolution.querySelector('input[type=checkbox]').checked, false); [...resolution.querySelectorAll('button')].find(button => button.textContent === 'Continue').click(); await h.tick(); // NEW
    assert.notEqual(h.core.parseComments(source.getAttribute('trellis_comments_json'))[0].resolvedAt, null); assert.equal(h.graph.getModel().getCell(task.id), task); // NEW
}); // NEW
