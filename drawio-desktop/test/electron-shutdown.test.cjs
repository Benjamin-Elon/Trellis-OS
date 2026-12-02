/** Behavioral coverage of graceful requests, real child closure, escalation, and fixture exit codes. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), { EventEmitter } = require('node:events'); // NEW
const { monitorOwnedShutdown, createFixtureQuit, GRACEFUL_SHUTDOWN_MS, PARENT_SHUTDOWN_MS, OUTER_MARGIN_MS } = require('./helpers/electron-shutdown.cjs'); // NEW

function child() { const value = new EventEmitter(); value.pid = 123; value.exitCode = null; value.signalCode = null; return value; } // NEW

test('deadline requests Quit once and waits the full parent margin before forcing only its child', async t => { // NEW
    t.mock.timers.enable({ apis: ['setTimeout'] }); const process = child(); let requests = 0, kills = 0; // NEW
    const shutdown = monitorOwnedShutdown(process, { requestStop() { requests++; }, diagnostic() {}, kill(actual) { assert.equal(actual, process); kills++; } }); // NEW
    const pending = shutdown.stop('deadline'); assert.equal(shutdown.stop(), pending); await Promise.resolve(); // NEW
    t.mock.timers.tick(GRACEFUL_SHUTDOWN_MS); assert.equal(kills, 0); // NEW
    t.mock.timers.tick(PARENT_SHUTDOWN_MS - GRACEFUL_SHUTDOWN_MS - 1); assert.equal(kills, 0); // NEW
    t.mock.timers.tick(1); assert.equal(kills, 1); assert.equal(requests, 1); // NEW
    process.exitCode = 0; process.emit('close', 0, null); assert.deepEqual(await pending, { code: 0, signal: null, forced: true, timedOut: true }); // NEW
}); // NEW

test('a deadline remains a failure even when graceful Quit returns exit code zero', async t => { // NEW
    t.mock.timers.enable({ apis: ['setTimeout'] }); const process = child(); let kills = 0; // NEW
    const shutdown = monitorOwnedShutdown(process, { requestStop() {}, diagnostic() {}, kill() { kills++; } }); // NEW
    shutdown.stop('deadline'); process.exitCode = 0; process.emit('close', 0, null); // NEW
    assert.equal((await shutdown.result).timedOut, true); t.mock.timers.tick(PARENT_SHUTDOWN_MS + OUTER_MARGIN_MS); assert.equal(kills, 0); // NEW
}); // NEW

test('unconfirmed termination rejects rather than allowing a caller to delete a live profile', async t => { // NEW
    t.mock.timers.enable({ apis: ['setTimeout'] }); const process = child(); // NEW
    const shutdown = monitorOwnedShutdown(process, { requestStop() { throw Error('Control unavailable'); }, diagnostic() {}, kill() {} }); // NEW
    const rejected = assert.rejects(shutdown.stop(), /did not close after forced termination/); // NEW
    t.mock.timers.tick(PARENT_SHUTDOWN_MS + OUTER_MARGIN_MS); await rejected; assert.equal(process.exitCode, null); // NEW
}); // NEW

test('an exited child with open stdio still receives the existing close deadline', async t => { // NEW
    t.mock.timers.enable({ apis: ['setTimeout'] }); const process = child(); process.exitCode = 0; let destroyed = 0, kills = 0; // NEW
    process.stdout = { destroy() { destroyed++; } }; process.stderr = { destroy() { destroyed++; } }; // NEW
    const shutdown = monitorOwnedShutdown(process, { requestStop() {}, diagnostic() {}, kill() { kills++; } }); // NEW
    const rejected = assert.rejects(shutdown.stop('deadline'), /did not close after forced termination/); // NEW
    t.mock.timers.tick(PARENT_SHUTDOWN_MS + OUTER_MARGIN_MS); await rejected; // NEW
    assert.equal(kills, 0); assert.equal(destroyed, 2); // NEW
}); // NEW

test('an exit during graceful shutdown cannot leave observation pipes pending indefinitely', async t => { // NEW
    t.mock.timers.enable({ apis: ['setTimeout'] }); const process = child(); let kills = 0; // NEW
    const shutdown = monitorOwnedShutdown(process, { requestStop() {}, diagnostic() {}, kill() { kills++; } }); // NEW
    const rejected = assert.rejects(shutdown.stop(), /did not close after forced termination/); process.exitCode = 0; // NEW
    t.mock.timers.tick(PARENT_SHUTDOWN_MS + OUTER_MARGIN_MS); await rejected; assert.equal(kills, 0); // NEW
}); // NEW

test('spawn failures reject and clean closure cancels pending escalation', async t => { // NEW
    t.mock.timers.enable({ apis: ['setTimeout'] }); const process = child(); let kills = 0; // NEW
    const shutdown = monitorOwnedShutdown(process, { requestStop() {}, diagnostic() {}, kill() { kills++; } }); // NEW
    const rejected = assert.rejects(shutdown.result, /spawn failed/); shutdown.stop(); process.emit('error', Error('spawn failed')); await rejected; // NEW
    t.mock.timers.tick(PARENT_SHUTDOWN_MS + OUTER_MARGIN_MS); assert.equal(kills, 0); // NEW
}); // NEW

test('fixture cleanup preserves failure, approves only known discard actions, and allows sixty seconds', () => { // NEW
    const app = new EventEmitter(), dialog = {}, exits = []; app.quit = () => {}; app.exit = code => { exits.push(code); app.emit('quit'); }; // NEW
    const finish = createFixtureQuit(app, dialog); finish(0); finish(1); // NEW
    assert.equal(dialog.showMessageBoxSync({ buttons: ['Cancel', 'Discard Changes'] }), 1); // NEW
    assert.throws(() => dialog.showMessageBoxSync({ buttons: ['Unknown'] }), /Unexpected/); // NEW
    app.emit('will-quit', { preventDefault() {} }); assert.deepEqual(exits, [1]); // NEW
}); // NEW

test('fixture emergency exit cannot truncate the graceful window or return success', t => { // NEW
    t.mock.timers.enable({ apis: ['setTimeout'] }); const app = new EventEmitter(), exits = []; app.quit = () => {}; app.exit = code => { exits.push(code); app.emit('quit'); }; // NEW
    createFixtureQuit(app, {})(0); t.mock.timers.tick(GRACEFUL_SHUTDOWN_MS - 1); assert.deepEqual(exits, []); // NEW
    t.mock.timers.tick(1); assert.deepEqual(exits, [1]); // NEW
}); // NEW
