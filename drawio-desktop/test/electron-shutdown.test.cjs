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

const { guardOutput, recordFailure } = require('./helpers/electron-fixture-log.cjs');

test('closed console sinks handle thrown and emitted EPIPE, leaving other errors visible', async () => {
    const broken = Object.assign(Error('reader closed'), { code: 'EPIPE' });
    for (const synchronous of [true, false]) {
        const stream = new EventEmitter();
        let writes = 0;
        stream.write = () => { writes++; if (synchronous) throw broken; queueMicrotask(() => stream.emit('error', broken)); };
        guardOutput(stream);
        guardOutput(stream);
        stream.write('original');
        await Promise.resolve();
        stream.write('cleanup');
        assert.equal(writes, 1);
        assert.throws(() => stream.emit('error', Error('disk full')), /disk full/);
    }
});

test('a diagnostic write failure cannot interrupt cleanup', () => {
    assert.equal(recordFailure(Error('original'), 'unit', {}, __filename), false);
    const stream = new EventEmitter();
    stream.write = () => { throw Error('disk full'); };
    guardOutput(stream);
    assert.throws(() => stream.write('original'), /disk full/);
});

function bypassesLauncher(source, name = '') {
    // A Node driver may inspect the Electron package yet launch Node via process.execPath.
    const mainProcess = name.startsWith('test/helpers/') || /\b(?:BrowserWindow|app\.whenReady)\b/.test(source);
    const aliases = new Set(['electron', 'electronPath', 'electronExecutable']);
    for (const match of source.matchAll(/\b(\w+)\s*=\s*require\(\s*['"]electron['"]\s*\)|\bimport\s+(\w+)\s+from\s+['"]electron['"]/g)) {
        aliases.add(match[1] || match[2]);
    }
    for (const [, target] of source.matchAll(/\b(?:spawn|execFile|exec)(?:Sync)?\s*\(\s*([^,\n]+)/g)) {
        if (aliases.has(target.trim()) || /require\(\s*['"]electron['"]/.test(target) ||
            /(?:^['"\x60]|[\\/\s])electron(?:\.exe|\.cmd)?(?:['"\x60]|\s)/i.test(target) ||
            (mainProcess && target.trim() === 'process.execPath' && /require\(['"]electron['"]\)/.test(source))) return true;
    }
    return /\b_?electron\.launch\s*\(/.test(source);
}

test('preview launch check catches direct, imported and shell Electron commands', () => {
    const call = (method, args) => method + '(' + args + ')';
    for (const source of [
        call('spawn', "require('electron'), args"),
        "import binary from 'electron'; " + call('execFile', 'binary, [script]'),
        call('execSync', "'npx electron preview.cjs'"),
        call('spawnSync', "'node_modules/electron/dist/electron.exe', args"),
        call('_electron.launch', '{ args }')
    ]) assert.ok(bypassesLauncher(source), source);
    assert.ok(!bypassesLauncher(call('spawn', "process.execPath, ['scripts/run-electron-preview.cjs', script]")));
});

test('Electron test and preview entry points go through the supervised launcher', () => {
    const fs = require('node:fs'), path = require('node:path');
    const root = path.resolve(__dirname, '..'), violations = [];
    for (const dir of ['test', 'scripts', 'tools']) {
        if (dir === 'tools' && !fs.existsSync(path.join(root, dir))) continue;
        for (const relative of fs.readdirSync(path.join(root, dir), { recursive: true })) {
            const name = dir + '/' + relative.replaceAll('\\', '/');
            if (!/\.[cm]?[jt]s$/.test(name) || name === 'test/helpers/electron-shutdown.cjs') continue;
            const source = fs.readFileSync(path.join(root, name), 'utf8');
            if (bypassesLauncher(source, name)) violations.push(name);
        }
    }
    assert.deepEqual(violations, []);
});

test('incomplete evidence is replaced by the original exception only once', () => {
    const fs = require('node:fs'), path = require('node:path');
    const { save, hasFailure, exitFailure } = require('./helpers/electron-fixture-log.cjs');
    const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'trellis-log-test-'));
    const file = path.join(root, 'failure.json');
    try {
        assert.equal(save(root, 'failure.json', { incomplete: true }), true);
        assert.equal(hasFailure(root), false);
        const original = exitFailure('Electron exited 1', 'warning\nAssertionError [ERR_ASSERTION]: original\n    at sample:1');
        assert.equal(recordFailure(original, 'sample', {}, root), true);
        assert.equal(hasFailure(root), true);
        assert.equal(recordFailure(Error('secondary error'), 'shutdown', {}, root), false);
        const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
        assert.match(saved.message, /original/);
        assert.match(saved.stack, /at sample:1/);
        assert.equal(saved.stage, 'sample');
    } finally {
        fs.rmSync(file, { force: true });
        fs.rmdirSync(root);
    }
});
