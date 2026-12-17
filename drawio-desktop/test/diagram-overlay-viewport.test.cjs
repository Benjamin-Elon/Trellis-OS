const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-overlay-viewport.js'), 'utf8');

function fixture() {
    const frames = new Map();
    let id = 0;
    const window = {
        requestAnimationFrame(f) { frames.set(++id, f); return id; },
        cancelAnimationFrame(token) { frames.delete(token); }
    };
    const source = () => ({
        listeners: new Map(),
        addListener(event, f) { this.listeners.set(event, f); },
        removeListener(f) { for (const [key, fn] of this.listeners) if (fn === f) this.listeners.delete(key); }
    });
    const pane = { style: { transformOrigin: '150px 75px' }, contains: node => node.parentNode === pane };
    const view = { ...source(), scale: 2, translate: { x: 10, y: 5 }, getDrawPane: () => pane };
    const container = {
        ownerDocument: { defaultView: window },
        addEventListener(name, listener) { this[name] = listener; },
        removeEventListener(name) { delete this[name]; }
    };
    const graph = { ...source(), view, container };
    vm.runInNewContext(script, { window, mxEvent: { SCALE: 'scale', TRANSLATE: 'translate', SCALE_AND_TRANSLATE: 'both' } });
    const api = window.TrellisOverlayViewport.install(graph);
    function zoom(factor) {
        pane.style.transform = 'scale(' + factor + ')';
        graph.listeners.get('zoomPreview')(graph, { getProperty: () => factor });
    }
    function flush() {
        const pending = [...frames.values()];
        frames.clear();
        for (const frame of pending) frame();
    }
    return { graph, view, pane, api, zoom, flush, frames };
}

const element = () => ({ style: {}, isConnected: true });

test('scroll only updates edge-constrained controls, with zoom taking priority in a shared frame', async () => {
    const { api, graph, view, pane, zoom, frames, flush } = fixture();
    const edge = element(), local = element();
    let localCalls = 0, edgeCalls = 0;
    api.track(local, () => localCalls++);
    graph.container.scroll();
    assert.equal(frames.size, 0);
    api.follow(edge, { x: 15, y: 20 }, () => edgeCalls++, true);
    graph.container.scroll(); graph.container.scroll();
    assert.equal(frames.size, 1);
    flush();
    assert.deepEqual([edgeCalls,localCalls], [2,1]);
    graph.container.scroll(); zoom(2); graph.container.scroll();
    flush();
    assert.deepEqual([edgeCalls,localCalls], [3,2]);
    graph.container.scroll();
    pane.style.transform = '';
    view.listeners.get('both')();
    await Promise.resolve();
    assert.equal(frames.size, 0);
    assert.deepEqual([edgeCalls,localCalls], [4,3]);
    api.pin(edge, 15, 20);
    graph.container.scroll();
    assert.equal(frames.size, 0);
    graph.destroy();
    assert.equal(graph.container.scroll, undefined);
});

test('active controls share one frame with their anchors and retire with the viewport', () => {
    const { api, graph, zoom, frames, flush } = fixture();
    const calls = [];
    api.track(element(), () => calls.push('anchor'));
    calls.length = 0;
    const place = () => calls.push('control');
    api.requestPosition(place);
    zoom(2);
    api.requestPosition(place);
    assert.equal(frames.size, 1);
    flush();
    assert.deepEqual(calls, ['anchor', 'control']);
    api.requestPosition(place);
    graph.destroy();
    assert.equal(frames.size, 0);
});

test('off-center zoom and mid-preview creation use the right coordinate space', async () => {
    const { api, view, pane, zoom, frames, flush } = fixture();
    const fixed = element(), rendered = element(), outline = element(), inherited = element();
    inherited.parentNode = pane;
    api.geometry(inherited);
    api.pin(fixed, 250, 175);
    zoom(1.25);
    zoom(1.5);
    assert.equal(frames.size, 1);
    api.pin(rendered, 300, 225, true);
    api.box(outline, 250, 175, 80, 40, 2);
    flush();
    assert.equal(fixed.style.translate, '50px 50px');
    assert.equal(rendered.style.translate, '');
    assert.equal(outline.style.width, '124px');
    assert.equal(outline.style.height, '64px');
    assert.deepEqual(inherited.style, {});
    assert.equal(api.fromModel({ x: 115, y: 82.5 }).x, 300);
    assert.equal(api.fromModel({ x: 115, y: 82.5 }, false).x, 250);
    zoom(.5);
    pane.style.transform = '';
    view.scale = 1;
    view.translate = { x: 25, y: 12.5 };
    view.listeners.get('both')();
    await Promise.resolve();
    assert.equal(fixed.style.translate, '-110px -80px');
    assert.equal(rendered.style.translate, '-160px -130px');
    assert.equal(outline.style.left, '138px');
    assert.equal(frames.size, 0);
});

test('hidden, detached and retired controls receive no frame work and destroy cancels previews', () => {
    const { api, graph, view, zoom, frames, flush } = fixture();
    const a = element(), b = element(), c = element();
    let count = 0;
    for (const el of [a,b,c]) api.track(el, () => count++);
    a.hidden = true;
    b.isConnected = false;
    api.forget(c);
    zoom(1.25);
    flush();
    assert.equal(count, 3);
    b.isConnected = true;
    a.hidden = false;
    zoom(.5);
    flush();
    assert.equal(count, 4);
    assert.equal(frames.size, 0);
    graph.__trellisGeographic = { active: () => true };
    zoom(2);
    assert.equal(frames.size, 0);
    delete graph.__trellisGeographic;
    zoom(.9);
    graph.destroy();
    assert.equal(frames.size, 0);
    assert.equal(graph.listeners.size + view.listeners.size, 0);
    assert.equal(graph.__trellisOverlayViewport, undefined);
});
