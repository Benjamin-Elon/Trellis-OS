// NEW: Shared offline ordering, validation, and acknowledgment behavior.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../drawio/src/main/webapp/js/trellis-field-protocol.js';
const p = globalThis.TrellisFieldProtocol;
const stamp = (time, deviceId = 'phone', counter = 1) => ({ time, deviceId, counter });
const work = () => ({ schema: 1, kind: 'field-work', packageId: 'package', diagramId: 'garden', workerId: 'alice', exportedAt: 1, tasks: [{ id: 'task', progress: { state: 'TODO', completedDay: null }, annotation: '', plannedDay: '2026-10-01', versions: {}, locations: [] }], gardens: [], acknowledgments: [] });
const update = (field, value, version = stamp(10)) => ({ schema: 1, kind: 'task-updates', diagramId: 'garden', workerId: 'alice', operations: [{ id: version.deviceId + ':' + version.counter, taskId: 'task', field, value, version }] });

/** Planting frames retain their stable identities and geometry without accepting CSS-injection strings. */ // NEW
test('whole-garden packages retain typed planting groups and validate rotations', () => { // NEW
    const region = { id: 'planting-group', kind: 'planting-group', x: 40, y: 50, width: 100, height: 60, rotation: 37 }; // NEW
    const value = { ...work(), gardens: [{ id: 'garden-frame', png: 'data:image/png;base64,AA==', width: 600, height: 400, regions: [region] }] }; // NEW
    assert.deepEqual(p.validateWork(value).gardens[0].regions[0], region); // NEW
    assert.throws(() => p.validateWork({ ...value, gardens: [{ ...value.gardens[0], regions: [{ ...region, rotation: '0) scale(0' }] }] }), /rotation/); // NEW
    assert.throws(() => p.validateWork({ ...value, gardens: [{ ...value.gardens[0], regions: [{ ...region, kind: 'task-board' }] }] }), /object kind/); // NEW
}); // NEW
test('Android carries actual quantities with progress, supersedes stale work and rejects changed units', () => {
    const initial = work();
    initial.tasks[0].materials = [{id:'mulch',name:'Mulch',unit:'L',amount:1000},{id:'posts',name:'Posts',unit:'each',amount:6}];
    const usage = [{id:'mulch',unit:'L',amount:850},{id:'posts',unit:'each',amount:6}];
    const done = { state:'DONE',completedDay:'2026-09-30',usage };
    const pending = p.validateUpdates(update('progress',done));
    const merged = p.mergeUpdates(initial,pending);
    assert.equal(merged.outcomes[0].status,'applied');
    assert.deepEqual(merged.work.tasks[0].progress.usage,usage);
    assert.equal(p.mergeUpdates(merged.work,pending).work.acknowledgments.length,1);
    const reopen = update('progress',{ state:'DOING' },stamp(11,'phone',2));
    const reopened = p.mergeUpdates(merged.work,reopen).work;
    assert.equal(reopened.tasks[0].progress.usage,undefined);
    assert.equal(p.mergeUpdates(reopened,update('progress',done,stamp(9,'tablet'))).outcomes[0].status,'superseded');
    const incompatible = structuredClone(initial); incompatible.tasks[0].materials[0].unit = 'kg';
    assert.equal(p.mergeUpdates(incompatible,pending).outcomes[0].status,'permission-rejected');
    assert.throws(()=>p.validateUpdates(update('progress',{...done,usage:[usage[0],usage[0]]})),/materials/);
    assert.throws(()=>p.validateUpdates(update('progress',{...done,usage:[{...usage[1],amount:1.5}]})),/material/);
});

test('different fields survive both import orders and replay is idempotent', () => {
    const a = update('progress', { state: 'DONE', completedDay: '2026-09-30' });
    const b = update('annotation', 'Watered', stamp(11, 'desktop'));
    const ab = p.mergeUpdates(p.mergeUpdates(work(), a).work, b).work;
    const ba = p.mergeUpdates(p.mergeUpdates(work(), b).work, a).work;
    assert.deepEqual(ab.tasks, ba.tasks);
    assert.equal(ab.tasks[0].plannedDay, '2026-10-01');
    assert.equal(ab.tasks[0].progress.completedDay, '2026-09-30');
    assert.deepEqual(p.mergeUpdates(ab, a).work, ab);
});
test('equal timestamps use stable device and counter ordering; older edits lose', () => {
    const first = p.mergeUpdates(work(), update('annotation', 'new', stamp(20, 'z', 2))).work;
    assert.equal(p.mergeUpdates(first, update('annotation', 'old', stamp(20, 'a'))).outcomes[0].status, 'superseded');
    assert.equal(p.mergeUpdates(first, update('annotation', 'next', stamp(20, 'z', 3))).work.tasks[0].annotation, 'next');
});
test('complete validation precedes permission callbacks and rejects wrong diagrams', () => {
    let calls = 0;
    const bad = update('annotation', 'ok');
    bad.operations.push({ ...bad.operations[0], id: 'phone:2', field: 'assignment', version: stamp(11, 'phone', 2) });
    assert.throws(() => p.mergeUpdates(work(), bad, { canApply() { calls++; return true; } }), /Unsupported/);
    assert.equal(calls, 0);
    assert.throws(() => p.mergeUpdates(work(), { ...update('annotation', 'ok'), diagramId: 'other' }), /another/);
});
test('missing and no-longer-permitted objects report terminal outcomes without creation', () => {
    const deleted = work(); deleted.tasks = [];
    assert.equal(p.mergeUpdates(deleted, update('annotation', 'x')).outcomes[0].status, 'missing-object');
    assert.equal(p.mergeUpdates(work(), update('annotation', 'x'), { canApply: () => false }).outcomes[0].status, 'permission-rejected');
    assert.equal(p.mergeUpdates(deleted, update('annotation', 'x'), { hasObject: () => true }).outcomes[0].status, 'permission-rejected'); // NEW: an object omitted after reassignment is different from a deleted original.
});
test('refresh retains pending edits until an actual desktop acknowledgment arrives', () => {
    const local = update('annotation', 'pending');
    const fresh = p.refreshWork(work(), local);
    assert.equal(fresh.pending.operations.length, 1);
    assert.equal(fresh.work.tasks[0].annotation, 'pending');
    const acknowledged = p.mergeUpdates(work(), local).work;
    assert.equal(p.refreshWork(acknowledged, local).pending.operations.length, 0);
});
test('additive agenda metadata survives pending edits without changing planning or assigned dates', () => { // NEW
    const schedule = { boardId: 'board', boardLabel: 'Garden work', order: 1, closed: false, startMinute: 570, durationMinutes: 30 };
    const input = { ...work(), agendaVersion: 1, breaks: [{ id: 'break', title: 'Break', assignedDay: '2026-10-02', ...schedule }] };
    Object.assign(input.tasks[0], { planningStartDay: '2026-10-01', planningEndDay: '2026-10-05', assignedDay: '2026-10-02', schedule });
    const result = p.refreshWork(input, update('progress', { state: 'DONE', completedDay: '2026-10-03' }));
    assert.equal(result.work.tasks[0].assignedDay, '2026-10-02');
    assert.equal(result.work.tasks[0].planningStartDay, '2026-10-01');
    assert.equal(result.work.tasks[0].schedule.startMinute, 570);
    assert.deepEqual(result.work.breaks, input.breaks);
    for (const patch of [{ startMinute: -1 }, { durationMinutes: 0 }, { startMinute: '570' }, { closed: true }, { order: -1 }]) {
        const invalid = structuredClone(input); Object.assign(invalid.tasks[0].schedule, patch);
        assert.throws(() => p.validateWork(invalid), /schedule|Closed/);
    }
    const duplicate = structuredClone(input); duplicate.breaks[0].id = 'task'; assert.throws(() => p.validateWork(duplicate), /break/);
    const wrongDay = structuredClone(input); wrongDay.tasks[0].assignedDay = '2026-02-30'; assert.throws(() => p.validateWork(wrongDay), /day/);
    assert.equal(p.validateWork(work()).agendaVersion, undefined, 'Schema-1 legacy packages remain valid.');
}); // NEW

test('annotations count Unicode points and completion days are real calendar dates', () => {
    assert.equal(Array.from(p.normalizeAnnotation('🌱'.repeat(45))).length, 40);
    assert.equal(p.normalizeAnnotation(' a\n b '), 'a b');
    assert.throws(() => p.progress({ state: 'DONE', completedDay: '2026-02-30' }), /completion/);
});

test('field packages enforce UTF-8 bytes and allow the exact transport boundary', () => {
    for (const text of ['ascii', '\u4e00', '\ud83c\udf31', 'ab\u00e9']) {
        const bytes = Buffer.byteLength(text);
        assert.equal(p.exceedsTransferLimit(text, bytes), false);
        assert.equal(p.exceedsTransferLimit(text, bytes - 1), true);
    }
    const blank = { ...work(), name: '' };
    const padding = 36047003 - Buffer.byteLength(JSON.stringify(blank));
    const input = JSON.stringify({ ...blank, name: '\u4e00'.repeat(Math.floor(padding / 3)) + 'a'.repeat(padding % 3) });
    assert.equal(Buffer.byteLength(input), 36047003);
    assert.ok(input.length < p.MAX_BYTES);
    assert.throws(() => p.validateWork(input), /too large/);
    assert.equal(p.CHUNK_BYTES * p.MAX_CHUNKS, p.MAX_BYTES);
    assert.equal(Buffer.alloc(p.CHUNK_BYTES).toString('base64').length, p.MAX_CHUNK_BASE64);
});
