/** Keep renderer failure reporting bounded without weakening its readiness predicate. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'); // NEW
const { observeRenderer, captureHiddenFrame, OBSERVATION_MS } = require('./helpers/renderer-observation.cjs');

test('offscreen capture subscribes before repaint and rejects empty images', async () => {
    const contents = new (require('node:events').EventEmitter)();
    const frame = { isEmpty: () => false };
    contents.isOffscreen = () => true;
    contents.invalidate = () => contents.emit('paint', {}, {}, frame);
    assert.equal(await captureHiddenFrame(contents), frame);
    frame.isEmpty = () => true;
    await assert.rejects(captureHiddenFrame(contents), /empty frame/);
    assert.equal(contents.listenerCount('paint'), 0);
});

test('hidden capture repaints unavailable surfaces and never accepts an empty frame', async () => {
    let repaints = 0;
    const frame = { isEmpty: () => false };
    const contents = {
        isDestroyed: () => false,
        invalidate() { repaints++; },
        async capturePage(rect, options) {
            assert.equal(rect, undefined);
            assert.deepEqual(options, { stayHidden: true, stayAwake: true });
            if (!repaints) throw Error('Current display surface not available for capture');
            if (repaints === 1) throw Error('UnknownVizError');
            return repaints === 2 ? { isEmpty: () => true } : frame;
        }
    };
    assert.equal(await captureHiddenFrame(contents), frame);
    assert.equal(repaints, 3);
    contents.capturePage = async () => { throw Error('Unexpected capture failure'); };
    await assert.rejects(captureHiddenFrame(contents), /Unexpected capture failure/);
    assert.equal(repaints, 3);
});

test('loading and destroyed renderers do not queue JavaScript or report readiness', async () => { // NEW
    let calls = 0; const contents = { isDestroyed: () => false, isLoadingMainFrame: () => true, executeJavaScript() { calls++; } }; // NEW
    assert.equal(await observeRenderer(contents, 'ready'), false); contents.isDestroyed = () => true; // NEW
    assert.deepEqual(await observeRenderer(contents, 'diagnostic', { unavailable: true }), { unavailable: true }); // NEW
    assert.equal(calls, 0); // NEW
}); // NEW

test('an unresolved diagnostic uses the same observation budget and retains an unavailable result', async t => { // NEW
    t.mock.timers.enable({ apis: ['setTimeout'] }); // NEW
    const contents = { isDestroyed: () => false, isLoadingMainFrame: () => false, executeJavaScript: () => new Promise(() => {}) }; // NEW
    let settled = false; const result = observeRenderer(contents, 'diagnostic', { unavailable: true }).then(value => { settled = true; return value; }); // NEW
    t.mock.timers.tick(OBSERVATION_MS - 1); await Promise.resolve(); assert.equal(settled, false); // NEW
    t.mock.timers.tick(1); assert.deepEqual(await result, { unavailable: true }); // NEW
}); // NEW

test('successful and rejected observations preserve their actual result or explicit fallback', async () => { // NEW
    const contents = { isDestroyed: () => false, isLoadingMainFrame: () => false, executeJavaScript: async source => ({ source, ready: true }) }; // NEW
    assert.deepEqual(await observeRenderer(contents, 'actual predicate'), { source: 'actual predicate', ready: true }); // NEW
    contents.executeJavaScript = () => { throw Error('Renderer replaced'); }; // NEW
    assert.equal(await observeRenderer(contents, 'ready'), false); // NEW
    contents.executeJavaScript = async () => { throw Error('Renderer unavailable'); }; // NEW
    assert.deepEqual(await observeRenderer(contents, 'diagnostic', { unavailable: true }), { unavailable: true }); // NEW
}); // NEW
