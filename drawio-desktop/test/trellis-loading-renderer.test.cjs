/** Controlled clocks reproduce visibility changes between queued frames and missing paint callbacks. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'); // NEW
const source = fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-loading.js'), 'utf8'); // NEW
function fixture({ hidden = false, bridge } = {}) { // NEW
    let next = 0, onState; const timers = new Map(), frames = new Map(), warnings = []; // NEW
    const window = { document: { hidden }, console: { warn: (...args) => warnings.push(args) }, addEventListener() {}, // NEW
        setTimeout(fn, delay) { const id = ++next; timers.set(id, { fn, delay }); return id; }, clearTimeout(id) { timers.delete(id); }, // NEW
        requestAnimationFrame(fn) { const id = ++next; frames.set(id, fn); return id; }, cancelAnimationFrame(id) { frames.delete(id); } }; // NEW
    if (bridge) window.trellisLoading = { request: bridge, onState(fn) { onState = fn; } }; // NEW
    vm.runInNewContext(source, { window }); // NEW
    return { api: window.TrellisLoading, timers, frames, warnings, state(value) { onState(value); }, tick() { const pending = [...timers.values()]; timers.clear(); for (const { fn } of pending) fn(); }, frame() { const pending = [...frames.values()]; frames.clear(); for (const fn of pending) fn(); } }; // NEW
} // NEW
test('a hidden page yields without waiting for a display frame', async () => { // NEW
    const f = fixture({ hidden: true }), progress = f.api.yieldForProgress(); assert.equal(f.frames.size, 0); f.tick(); await progress; assert.equal(f.timers.size, 0); // NEW
}); // NEW
test('visible double-frame feedback has a 50ms fallback when frames never arrive', async () => { // NEW
    const f = fixture(), progress = f.api.yieldForProgress(); assert.equal([...f.timers.values()][0].delay, 50); assert.equal(f.frames.size, 1); // NEW
    const late = [...f.frames.values()][0]; f.tick(); await progress; late(); assert.equal(f.frames.size, 0); assert.equal(f.timers.size, 0); // NEW
}); // NEW
test('minimizing before either frame uses native state even when document.hidden stays false', async () => { // NEW
    for (const firstFrame of [false, true]) { // NEW
        const f = fixture({ bridge: async () => ({ id: 'startup' }) }); await f.api.startup.ready; f.state({ visible: true, minimized: false }); // NEW
        const progress = f.api.yieldForProgress(); if (firstFrame) f.frame(); f.state({ visible: true, minimized: true }); f.tick(); await progress; // NEW
        assert.equal(f.frames.size, 0); assert.equal(f.timers.size, 0); // NEW
    } // NEW
}); // NEW
test('abort rejects pending painting and removes timers and animation frames', async () => { // NEW
    const f = fixture(), controller = new AbortController(), progress = f.api.yieldForProgress({ signal: controller.signal }); controller.abort(new Error('replaced')); // NEW
    await assert.rejects(progress, /replaced/); assert.equal(f.frames.size, 0); assert.equal(f.timers.size, 0); // NEW
}); // NEW
test('a visible frame completes once and cancels its fallback', async () => { // NEW
    const f = fixture(), progress = f.api.yieldForProgress(); f.frame(); f.frame(); await progress; assert.equal(f.timers.size, 0); assert.equal(f.frames.size, 0); // NEW
}); // NEW
test('finish before activation serializes behind begin, and failed work retains its error', async () => { // NEW
    const calls = []; let activate; const f = fixture({ bridge: (method, payload) => { calls.push([method, payload]); return method === 'begin' && payload.kind === 'view-load' ? new Promise(resolve => { activate = resolve; }) : Promise.resolve({ id: payload.kind || 'id' }); } }); // NEW
    await f.api.startup.finish(); const handle = f.api.begin('view-load'); const ending = handle.finish(); activate({ id: 'view' }); await ending; await handle.finish(); // NEW
    assert.equal(calls.filter(([method, payload]) => method === 'finish' && payload.id === 'view').length, 1); // CHANGE
    await assert.rejects(f.api.run('test-load', () => { throw Error('original'); }), /original/); assert.equal(calls.at(-1)[0], 'finish'); // NEW
}); // NEW
test('an aborted scope releases activation without starting the action', async () => { // NEW
    const f = fixture({ bridge: async () => ({ id: 'id' }) }), controller = new AbortController(); controller.abort(new Error('closed')); let started = false; // NEW
    await assert.rejects(f.api.run('view-load', () => { started = true; }, { signal: controller.signal }), /closed/); assert.equal(started, false); // NEW
}); // NEW
test('owner removal releases pending work and attention; retry replaces stale prompt ownership', async t => { // NEW
    const { JSDOM } = require('jsdom'), dom = new JSDOM('<main></main>', { runScripts: 'outside-only' }), calls = []; t.after(() => dom.window.close()); // NEW
    dom.window.trellisLoading = { request: async (method, payload) => { calls.push({ method, ...payload }); return { id: 'id-' + calls.length }; }, onState: () => () => {} }; dom.window.eval(source); // NEW
    const api = dom.window.TrellisLoading, owner = dom.window.document.querySelector('main'); await api.startup.finish(); // NEW
    api.requireInput(owner, 'retry'); api.requireInput(owner, 'retry'); for (let i = 0; i < 8; i++) await Promise.resolve(); // NEW
    assert.equal(calls.filter(value => value.method === 'pause').length, 1); const work = api.begin('view-load', { owner }); await work.ready; // NEW
    owner.remove(); for (let i = 0; i < 12; i++) await Promise.resolve(); assert.equal(work.ended, true); assert.equal(calls.at(-1).method, 'finish'); // NEW
}); // NEW
