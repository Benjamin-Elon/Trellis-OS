/** Native leases and notifications are exercised without changing a user's desktop profile. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import { EventEmitter } from 'node:events'; // NEW
import { createLoadingController } from '../src/main/trellis-loading.js'; // NEW

function fixture(baseline = true, supported = true) { // NEW
    const contents = Object.assign(new EventEmitter(), { throttled: baseline, dead: false, isDestroyed() { return this.dead; }, getBackgroundThrottling() { return this.throttled; }, setBackgroundThrottling(value) { this.throttled = value; } }); // NEW
    const window = Object.assign(new EventEmitter(), { webContents: contents, visible: true, minimized: false, restored: 0, isDestroyed: () => false, isVisible() { return this.visible; }, isMinimized() { return this.minimized; }, restore() { this.minimized = false; this.restored++; }, show() { this.visible = true; }, focus() {} }); // NEW
    const notifications = [], errors = [], states = []; // NEW
    class Notification extends EventEmitter { // NEW
        static isSupported() { return supported; } // NEW
        constructor(options) { super(); this.options = options; notifications.push(this); } // NEW
        show() { this.shown = true; } close() { this.closed = true; } // NEW
    } // NEW
    const controller = createLoadingController({ window, Notification, onError: error => errors.push(error.message), onState: state => states.push(state) }); // NEW
    let session = controller.request({ method: 'connect', documentId: 'first' }).session; // NEW
    const request = (method, payload = {}) => controller.request({ ...payload, method, session }); // NEW
    request('finish', request('begin', { kind: 'startup' })); // NEW
    return { window, contents, controller, request, notifications, errors, states, reconnect(documentId) { session = controller.request({ method: 'connect', documentId }).session; } }; // NEW
} // NEW

test('overlapping and paused loaders restore the original scheduling policy exactly', () => { // NEW
    for (const baseline of [true, false]) { // NEW
        const f = fixture(baseline), a = f.request('begin', { kind: 'garden-open' }), b = f.request('begin', { kind: 'scheduler-open' }); // NEW
        assert.equal(f.contents.throttled, false); f.request('pause', { ...a, prompt: 'settings' }); assert.equal(f.contents.throttled, false); // NEW
        f.request('finish', b); assert.equal(f.contents.throttled, baseline); f.request('resume', a); assert.equal(f.contents.throttled, false); // NEW
        f.request('finish', a); f.request('finish', a); assert.equal(f.contents.throttled, baseline); assert.equal(f.controller.state().running, 0); f.controller.dispose(); // NEW
    } // NEW
}); // NEW

test('pending input notifies once on minimize, stays minimized, and rejects stale clicks', () => { // NEW
    const f = fixture(), operation = f.request('begin', { kind: 'garden-open' }); f.request('pause', { ...operation, prompt: 'settings' }); // NEW
    assert.equal(f.notifications.length, 0); f.window.minimized = true; f.window.emit('minimize'); f.window.emit('minimize'); f.request('pause', { ...operation, prompt: 'settings' }); // NEW
    assert.equal(f.notifications.length, 1); assert.equal(f.window.restored, 0); assert.equal(f.contents.throttled, true); // NEW
    assert.deepEqual(f.notifications[0].options, { title: 'Trellis needs your attention', body: 'Open Trellis to continue.' }); // NEW
    f.notifications[0].emit('click'); assert.equal(f.window.restored, 1); f.request('resume', operation); assert.equal(f.notifications[0].closed, true); // NEW
    f.notifications[0].emit('click'); assert.equal(f.window.restored, 1); f.window.minimized = true; f.request('pause', { ...operation, prompt: 'conflict' }); // NEW
    f.request('finish', operation); f.notifications[1].emit('click'); assert.equal(f.window.restored, 1); f.controller.dispose(); // NEW
}); // NEW

test('a blocked navigation leaves the current document able to open Settings', () => {
    const f = fixture();
    const opening = f.request('begin', { kind: 'garden-open' });
    f.contents.emit('did-start-navigation', {}, 'file:///blocked.html', false, true);
    f.contents.emit('did-fail-load', {}, -3, 'Aborted', 'file:///blocked.html', true);
    f.request('finish', opening);
    f.request('finish', f.request('begin', { kind: 'garden-settings' }));
    assert.equal(f.contents.throttled, true);
    f.controller.dispose();
});

test('navigation, failed page load and renderer death retire capabilities and bootstrap ownership', () => { // NEW
    for (const event of ['navigation', 'failure', 'crash', 'destroyed']) { // NEW
        const f = fixture(), operation = f.request('begin', { kind: 'garden-open' }); f.window.minimized = true; f.request('pause', { ...operation, prompt: 'login' }); // NEW
        if (event === 'navigation') { f.contents.emit('did-start-navigation', {}, 'file:///index.html', false, true); f.contents.emit('did-navigate', {}, 'file:///index.html'); f.reconnect('second'); } // NEW
        if (event === 'failure') f.contents.emit('did-fail-load', {}, -2, 'Failed', 'file:///index.html', true); // NEW
        if (event === 'crash') f.contents.emit('render-process-gone'); // NEW
        if (event === 'destroyed') { f.contents.dead = true; f.contents.emit('destroyed'); } // NEW
        assert.equal(f.notifications[0].closed, true); f.notifications[0].emit('click'); assert.equal(f.window.restored, 0); // NEW
        if (event === 'navigation') { assert.throws(() => f.request('resume', operation), /ended/); assert.equal(f.contents.throttled, false); f.request('finish', f.request('begin', { kind: 'startup' })); } // NEW
        else assert.throws(() => f.request('begin', { kind: 'garden-open' }), /replaced|unavailable/); // NEW
        if (event !== 'destroyed') assert.equal(f.contents.throttled, true); f.controller.dispose(); // NEW
    } // NEW
}); // NEW

test('unsupported notifications and delivery failure retain a recoverable prompt', () => { // NEW
    const f = fixture(true, false), a = f.request('begin', { kind: 'identity-load' }); f.window.minimized = true; f.request('pause', { ...a, prompt: 'login' }); f.window.emit('minimize'); // NEW
    assert.equal(f.errors.length, 1); assert.equal(f.window.restored, 0); assert.equal(f.contents.throttled, true); f.request('resume', a); assert.equal(f.contents.throttled, false); f.controller.dispose(); // NEW
    const g = fixture(), b = g.request('begin', { kind: 'garden-open' }); g.window.minimized = true; g.request('pause', { ...b, prompt: 'retry' }); g.notifications[0].emit('failed', {}, 'OS blocked'); // NEW
    assert.deepEqual(g.errors, ['OS blocked']); assert.equal(g.window.restored, 0); g.controller.dispose(); // NEW
}); // NEW

test('invalid commands cannot change scheduling ownership', () => { // NEW
    const f = fixture(); assert.throws(() => f.request('begin', { kind: 'private project name' }), /kind/); assert.throws(() => f.request('invented'), /Unsupported/); // NEW
    assert.throws(() => f.controller.request({ method: 'begin', session: 'stale', kind: 'startup' }), /replaced/); assert.throws(() => f.controller.request({ method: 'connect', documentId: 'other' }), /replaced/); // NEW
    assert.equal(f.contents.throttled, true); f.controller.dispose(); // NEW
}); // NEW
