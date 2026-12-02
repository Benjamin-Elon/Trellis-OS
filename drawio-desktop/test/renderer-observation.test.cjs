/** Keep renderer failure reporting bounded without weakening its readiness predicate. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'); // NEW
const { observeRenderer, OBSERVATION_MS } = require('./helpers/renderer-observation.cjs'); // NEW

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
