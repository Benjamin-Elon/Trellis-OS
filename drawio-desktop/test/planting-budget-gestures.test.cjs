/** Exercise fallback input and disposal through the complete planting plugin and real mxGraph model. */ // NEW
const assert = require('node:assert/strict'); // NEW
const test = require('node:test'); // NEW
const { loadPlantTilerMxGraph } = require('./helpers/plant-tiler-mxgraph-harness.cjs'); // NEW

function fixture(t) { // NEW
    const h = loadPlantTilerMxGraph(), { window, graph } = h; // NEW
    t.after(() => h.close()); // NEW
    assert.equal(window.mxClient.IS_POINTER, false); assert.equal(window.mxClient.IS_TOUCH, true); // NEW
    const surface = window.document.createElement('div'); graph.container.appendChild(surface); // NEW
    for (const name of ['mousedown', 'touchstart']) surface.addEventListener(name, event => event.stopPropagation()); // NEW
    let count = 0; const refresh = graph.__trellisLocalView.refresh; // NEW
    graph.__trellisLocalView.refresh = function () { count++; return refresh.apply(this, arguments); }; // NEW
    const mouse = (type, target = surface) => target.dispatchEvent(new window.MouseEvent(type, { bubbles: true, button: 0 })); // NEW
    const touch = (type, identifiers, target = surface) => { // NEW
        const event = new window.Event(type, { bubbles: true }); // NEW
        Object.defineProperty(event, 'changedTouches', { value: identifiers.map(identifier => ({ identifier })) }); // NEW
        target.dispatchEvent(event); // NEW
    }; // NEW
    return { ...h, mouse, touch, count: () => count, reset: () => { count = 0; }, request: () => graph.fireEvent(new window.mxEventObject('trellisClustersChanged')), turn: () => new Promise(resolve => window.setTimeout(resolve, 0)) }; // NEW
} // NEW

test('mouse fallback preserves synchronous updates outside gestures and coalesces release notifications', async t => { // NEW
    const h = fixture(t); // NEW
    h.request(); assert.equal(h.count(), 1); // NEW
    h.reset(); h.mouse('mousedown'); h.request(); h.request(); // NEW
    h.window.TrellisPerformance.install(h.ui).set({ total: 100 }); // NEW
    await h.turn(); assert.equal(h.count(), 0); // NEW
    h.mouse('mouseup', h.window); h.request(); assert.equal(h.count(), 0); // NEW
    await h.turn(); assert.equal(h.count(), 1); // NEW
    h.request(); assert.equal(h.count(), 2); // NEW
}); // NEW

test('a second mouse gesture retains pending work until its outside release', async t => { // NEW
    const h = fixture(t); // NEW
    h.mouse('mousedown'); h.request(); h.mouse('mouseup', h.window); h.mouse('mousedown'); // NEW
    await h.turn(); assert.equal(h.count(), 0); // NEW
    h.mouse('mouseup', h.window); await h.turn(); assert.equal(h.count(), 1); // NEW
}); // NEW

test('touch fallback waits for all contacts and releases cancelled contacts', async t => { // NEW
    const h = fixture(t); // NEW
    h.touch('touchstart', [1, 2]); h.request(); h.touch('touchend', [1], h.window); // NEW
    await h.turn(); assert.equal(h.count(), 0); // NEW
    h.touch('touchcancel', [2], h.window); await h.turn(); assert.equal(h.count(), 1); // NEW
}); // NEW

test('blur and Escape release gestures without leaving later programmatic updates deferred', async t => { // NEW
    const h = fixture(t); // NEW
    for (const cancel of [() => h.window.dispatchEvent(new h.window.Event('blur')), () => h.graph.fireEvent(new h.window.mxEventObject(h.window.mxEvent.ESCAPE))]) { // NEW
        h.reset(); h.mouse('mousedown'); h.request(); cancel(); await h.turn(); assert.equal(h.count(), 1); // NEW
        h.request(); assert.equal(h.count(), 2); // NEW
    } // NEW
}); // NEW

test('file and page replacement discard queued work from the previous document', async t => { // NEW
    const h = fixture(t); // NEW
    for (const name of ['fileLoaded', 'pageSelected']) { // NEW
        h.mouse('mousedown'); h.request(); h.mouse('mouseup', h.window); // NEW
        h.ui.editor.fireEvent(new h.window.mxEventObject(name)); h.reset(); // NEW
        await h.turn(); assert.equal(h.count(), 0); // NEW
        h.request(); assert.equal(h.count(), 1); // NEW
    } // NEW
}); // NEW

test('graph destruction removes the gesture timer and budget event subscriptions', async t => { // NEW
    const h = fixture(t); // NEW
    h.mouse('mousedown'); h.request(); h.mouse('mouseup', h.window); // NEW
    h.graph.destroy(); h.reset(); await h.turn(); assert.equal(h.count(), 0); // NEW
    h.request(); h.graph.getSelectionModel().fireEvent(new h.window.mxEventObject(h.window.mxEvent.CHANGE)); // NEW
    h.window.dispatchEvent(new h.window.Event('blur')); await h.turn(); assert.equal(h.count(), 0); // NEW
}); // NEW
