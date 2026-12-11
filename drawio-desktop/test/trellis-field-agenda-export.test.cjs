/** Exercise the production snapshot boundary with canonical values and permission-limited schedule metadata. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto');
const { parse } = require('@babel/parser'), traverse = require('@babel/traverse').default;
const webapp = path.resolve(__dirname, '../drawio/src/main/webapp');
const source = fs.readFileSync(path.join(webapp, 'js/trellis-field-runtime.js'), 'utf8');
let snapshot;
traverse(parse(source), { FunctionDeclaration({ node }) { if (node.id?.name === 'snapshot') snapshot = source.slice(node.start, node.end); } });

for (const deniedBoard of [false, true]) test('field agenda export preserves canonical dates and omits denied metadata: ' + deniedBoard, async () => { // NEW
    const value = attrs => ({ getAttribute: key => attrs[key] ?? null });
    const cell = (id, attrs = {}) => ({ id, value: value({ trellis_field_object_id: id, ...attrs }) });
    const mine = cell('mine', { kanban_card: '1', title: 'Weed carrots', start: '2026-07-13', end: '2026-07-17', assigned_day: '2026-07-15', task_assignee_role_ids_json: '["role"]', workflow_state: 'TODO' });
    const denied = cell('denied', { kanban_card: '1' }), other = cell('other', { kanban_card: '1' }), followup = cell('followup', { kanban_card: '1', trellis_alert_source_json: '{}' });
    const board = cell('board', { label: 'Private board title' }), pause = cell('pause', { title: 'Lunch' }), hiddenPause = cell('hidden-pause', { title: 'Secret break' });
    const role = cell('role', { trellis_role_user_id: 'worker', role_title: 'Garden care' });
    const canonical = mine.value, displayed = value({ trellis_field_object_id: 'mine', kanban_card: '1', start: '2099-01-01' }); mine.value = displayed;
    let readingCanonical = false;
    const readable = item => item !== denied && item !== hiddenPause && (!deniedBoard || item !== board);
    const agenda = { board, assignedDay: '2026-07-15', order: 2, closed: false, startMinute: 540, durationMinutes: 30 };
    const context = vm.createContext({
        root: { crypto, trellisIdentity: { getSession: async () => ({ identityId: 'identity' }) } }, identitySession: async () => ({ identityId: 'identity' }), session: null, observations: null, // CHANGE: worker and desktop share the same read-only session boundary.
        cells: () => [mine, denied, other, followup], attr: (item, key) => item?.value.getAttribute(key) || '', parse: (text, fallback) => { try { return JSON.parse(text || 'null') || fallback; } catch { return fallback; } },
        users: () => ({ getCurrentUser: () => ({ id: 'worker', portableIdentityId: 'identity', name: 'Maya' }), canMoveTask: () => true, canEditTaskDetails: () => true, getDiagramKey: () => 'garden' }),
        assignedToWorker: item => item === mine || item === denied, readable, linkedPlantingGroups: () => [], model: { getCell: id => id === 'role' ? role : null },
        graph: { __trellisLocalView: { canonical(operation) { readingCanonical = true; mine.value = canonical; try { return operation(); } finally { readingCanonical = false; mine.value = displayed; } } }, __trellisTaskManager: { fieldScheduleForTasks(items) {
            assert.equal(readingCanonical, true); assert.deepEqual(items, [mine]);
            return { tasks: new Map([[mine, agenda]]), breaks: [{ cell: pause, ...agenda }, { cell: hiddenPause, ...agenda }] };
        } } },
        lastWork: null, metadata: () => null, ID_ATTR: 'trellis_field_object_id', VERSIONS: 'trellis_field_versions_json', ACKS: 'trellis_field_acknowledgments_json', localDay: () => '2026-07-15',
        ensureObjectIds() { throw Error('A read-only poll must not allocate object IDs.'); }, gardenPreviews: async () => []
    });
    vm.runInContext(fs.readFileSync(path.join(webapp, 'js/trellis-field-protocol.js'), 'utf8').replace('})(window);', '})(globalThis);'), context);
    context.p = context.TrellisFieldProtocol;
    const result = await vm.runInContext('(' + snapshot + ')(false)', context);
    assert.deepEqual(Array.from(result.tasks, item => item.id), ['mine', 'followup']);
    assert.equal(result.tasks[0].planningStartDay, '2026-07-13'); assert.equal(result.tasks[0].planningEndDay, '2026-07-17');
    assert.equal(result.tasks[0].assignedDay, '2026-07-15'); assert.equal(result.tasks[0].schedule.startMinute, 540);
    assert.equal(result.tasks[0].schedule.boardLabel, deniedBoard ? 'Task board' : 'Private board title');
    assert.deepEqual(Array.from(result.breaks, item => item.id), deniedBoard ? [] : ['pause']);
    assert.equal(mine.value, displayed); assert.equal(readingCanonical, false);
}); // NEW
