/** Release actual scheduler resources without changing its model or injected clocks. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'); // NEW
const { loadSchedulerHooks } = require('./helpers/garden-scheduler-harness.cjs'); // NEW

test('scheduler teardown cancels owned callbacks, closes its DOM and is repeatable', async () => { // NEW
    let cleanup, calls = 0; const hooks = loadSchedulerHooks({ t: { after(fn) { cleanup = fn; } } }); // NEW
    const view = hooks.__testWindow.document.defaultView; hooks.__testWindow.setTimeout(() => { calls++; }, 10); // NEW
    cleanup(); cleanup(); hooks.__testDispose(); // NEW
    hooks.__testWindow.setTimeout(() => { calls++; }, 0); // NEW
    await new Promise(resolve => setTimeout(resolve, 30)); // NEW
    assert.equal(calls, 0); assert.equal(view.document, undefined); // NEW
}); // NEW

test('scheduler teardown leaves an injected clock under caller ownership', () => { // NEW
    let pending, clears = 0; const hooks = loadSchedulerHooks({ globals: { setTimeout(fn) { pending = fn; return 17; }, clearTimeout() { clears++; } } }); // NEW
    let calls = 0; hooks.__testWindow.setTimeout(() => { calls++; }, 10); const before = clears; hooks.__testDispose(); // NEW
    assert.equal(clears, before); pending(); assert.equal(calls, 1); // NEW
}); // NEW

test('scheduler teardown retains its creating clock after a global provider is replaced', async t => { // NEW
    const hooks = loadSchedulerHooks({ t }); let ownedCalls = 0, callerCalls = 0; // NEW
    hooks.__testWindow.setTimeout(() => { ownedCalls++; }, 10); // NEW
    setTimeout(() => { callerCalls++; }, 10); // NEW: this timer belongs to the caller, not the secondary fixture.
    t.mock.method(global, 'clearTimeout', () => {}); hooks.__testDispose(); t.mock.restoreAll(); // NEW
    await new Promise(resolve => setTimeout(resolve, 30)); // NEW
    assert.equal(ownedCalls, 0); assert.equal(callerCalls, 1); // NEW
}); // NEW

test('scheduler initialization failure closes the partially created DOM', t => { // NEW
    let view, cleanup; // CHANGE: compiled scripts can be cached, but each fixture creates a fresh execution context.
    t.mock.method(vm.Script.prototype, 'runInContext', function (context) {
        view = context.document.defaultView;
        throw Error('Injected scheduler initialization failure');
    });
    assert.throws(() => loadSchedulerHooks({ t: { after(fn) { cleanup = fn; } } }), /Injected scheduler initialization failure/);
    assert.equal(view.document, undefined); assert.doesNotThrow(cleanup); // NEW
}); // NEW
