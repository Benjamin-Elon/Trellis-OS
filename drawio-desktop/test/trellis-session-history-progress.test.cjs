const test = require('node:test');
const assert = require('node:assert/strict');
const fixture = require('./helpers/session-history-fixture.cjs');

// Drive only the progress deadlines. Real native edits, history and permission
// checks run synchronously, with controllable save and coordinator responses.
function setup(t) {
    const h = fixture(t), { w, graph, ui, undo } = h;
    const cell = h.create('one'), other = h.create('two');
    undo.clear();
    h.patch(cell, { label: 'edited' });
    // The detached slot avoids wall-clock animation frames. The desktop
    // scenario separately checks the painted slot and actual toolbar actions.
    const slot = ui.statusContainer = w.document.createElement('a');
    const history = graph.__trellisSessionHistory, events = [];
    const indicator = () => slot.querySelector('.trellis-history-progress');
    graph.addListener('trellisSessionHistoryProgress', (_, event) => events.push(event.getProperty('progress') ?? null));
    let now = 0, id = 0;
    const timers = new Map();
    w.performance.now = () => now;
    const schedule = w.setTimeout.bind(w), clear = w.clearTimeout.bind(w);
    w.setTimeout = (run, ms, ...args) => {
        if (!(ms > 0 && ms <= 2000)) return schedule(run, ms, ...args);
        timers.set(--id, { run, at: now + ms });
        return id;
    };
    w.clearTimeout = key => key < 0 ? timers.delete(key) : clear(key);
    function advance(ms) {
        now += ms;
        for (const [key, timer] of timers) if (timer.at <= now) { timers.delete(key); timer.run(); }
    }
    function background(text) {
        slot.textContent = text;
        ui.editor.fireEvent(new w.mxEventObject('statusChanged'));
    }
    return { ...h, history, slot, events, indicator, timers, advance, background, cell, other };
}

test('quick operations stay invisible and slow Undo and Redo retain the latest underlying status', async t => {
    const h = setup(t);
    assert.equal(h.undo.undo(), true);
    assert.equal(h.undo.redo(), true);
    assert.equal(h.timers.size, 0);
    assert.equal(h.indicator(), null);
    let finish;
    h.managed(() => new Promise(resolve => { finish = resolve; }));
    for (const direction of ['undo','redo']) {
        const request = h.undo[direction](), first = h.history.progress();
        assert.equal(first.direction, direction);
        assert.equal(first.stage, 'access');
        assert.ok(Object.isFrozen(first));
        assert.equal(h.undo.canUndo() || h.undo.canRedo(), false);
        assert.equal(h.undo[direction](), false);
        h.advance(199);
        assert.equal(h.indicator(), null);
        h.advance(1);
        const label = direction === 'undo' ? 'Undoing' : 'Redoing';
        assert.equal(h.indicator().textContent, label + '…');
        assert.equal(h.indicator().getAttribute('role'), 'status');
        h.background('Saving…');
        h.advance(1799);
        assert.equal(h.indicator().textContent, label + '…');
        h.advance(1);
        assert.equal(h.indicator().textContent, label + ' · Confirming editing access…');
        h.background('Saved');
        assert.equal(h.slot.querySelectorAll('.trellis-history-progress').length, 1);
        finish({ ok: true });
        assert.equal(await request, true);
        assert.equal(h.slot.textContent, 'Saved');
        assert.equal(h.events.at(-1), null);
        assert.equal(h.history.progress(), null);
        assert.equal(h.timers.size, 0);
        assert.ok(h.events.some(e => e?.id === first.id && e.stage === 'apply'));
    }
});

test('save wait and revalidation keep the same clock and operation ID', async t => {
    const h = setup(t);
    const first = Promise.withResolvers(), second = Promise.withResolvers();
    let checks = 0;
    h.managed(() => new Promise(resolve => (++checks === 1 ? first : second).resolve(resolve)));
    let saved;
    h.graph.__trellisSharing.waitForHistorySave = () => new Promise(resolve => { saved = resolve; });
    const request = h.undo.undo(), original = h.history.progress();
    h.advance(2200);
    assert.match(h.indicator().textContent, /Waiting for project save/);
    saved();
    const approve = await first.promise;
    assert.match(h.indicator().textContent, /Confirming editing access/);
    h.remote(() => h.patch(h.other, { label: 'peer' }));
    approve({ ok: true });
    const reapprove = await second.promise;
    assert.equal(h.history.progress().id, original.id);
    assert.equal(h.history.progress().startedAt, original.startedAt);
    assert.match(h.indicator().textContent, /Rechecking recent changes/);
    reapprove({ ok: true });
    assert.equal(await request, true);
    assert.equal(h.indicator(), null);
});

test('alerts and recovery actions survive slow checks, rejection and late timers', async t => {
    const h = setup(t);
    let clicked = 0, finish;
    const button = h.slot.appendChild(h.w.document.createElement('button'));
    button.textContent = 'Review';
    h.ui.editor.statusFunction = button.onclick = () => { clicked++; };
    h.managed(() => new Promise(resolve => { finish = resolve; }));
    const request = h.undo.undo(), late = [...h.timers.values()][0];
    h.advance(500);
    button.click();
    finish({ ok: false, code: 'CONFLICT', reason: 'Newer changes' });
    assert.equal(await request, false);
    late.run();
    assert.equal(h.indicator(), null);
    assert.match(h.slot.textContent, /Newer changes/);
    button.click();
    assert.equal(clicked, 2);
});

for (const exit of ['file', 'logout', 'dispose', 'error']) test('pending indicator clears on ' + exit, async t => {
    const h = setup(t);
    let finish;
    h.managed(() => new Promise((resolve, reject) => { finish = exit === 'error' ? reject : resolve; }));
    const request = h.undo.undo();
    h.advance(300);
    assert.ok(h.indicator());
    if (exit === 'file') h.replaceFile();
    if (exit === 'logout') await h.users.clearSession();
    if (exit === 'dispose') h.history.dispose();
    if (exit !== 'error') assert.equal(h.indicator(), null);
    finish({ ok: true });
    assert.equal(await request, false);
    h.advance(3000);
    assert.equal(h.indicator(), null);
    assert.equal(h.history.progress(), null);
    assert.equal(h.cell.getAttribute('label'), 'edited');
});
