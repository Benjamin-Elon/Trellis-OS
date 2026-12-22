/** Entry point for disposable Electron fixtures only. Keep the helper's original argv. */
const { guardConsole, recordFailure, save } = require('./electron-fixture-log.cjs');
guardConsole();
const { app } = require('electron');
app.trellisDisposableFixture = true; // The shared test process must never wait for interactive onboarding.
const { GRACEFUL_SHUTDOWN_MS } = require('./electron-shutdown.cjs');
const { channel } = require('node:diagnostics_channel');
const directory = process.env.TRELLIS_FIXTURE_LOG_DIR;
const helper = process.env.TRELLIS_FIXTURE_ENTRY;
delete process.env.TRELLIS_FIXTURE_ENTRY;
process.argv[1] = helper;
const children = new Set();
let stopping = false;

channel('child_process').subscribe(({ process: child }) => {
    children.add(child);
    child.once('close', () => children.delete(child));
    child.once('exit', () => children.delete(child));
});

function liveChildren() {
    return [...children].filter(child => child.pid && child.exitCode == null && child.signalCode == null);
}

// execFile and other asynchronous children can finish just after a fixture's own spawn
// tracker drains. Allow the exit events to arrive before treating them as leaks.
const exit = app.exit.bind(app);
let draining = false;
app.exit = function (code = 0) {
    if (code || !liveChildren().length) return exit(code);
    if (draining) return;
    draining = true;
    const deadline = performance.now() + GRACEFUL_SHUTDOWN_MS;
    function check() {
        if (!liveChildren().length) return exit(0);
        if (performance.now() >= deadline) {
            releaseChildren();
            return exit(1);
        }
        setTimeout(check, 50);
    }
    check();
};

function releaseChildren() {
    const live = liveChildren();
    if (live.length) {
        recordFailure(Error('Owned subprocesses still running at quit'), 'cleanup', { pids: live.map(child => child.pid), executables: live.map(child => require('node:path').basename(child.spawnfile)) });
        for (const child of live) {
            try { child.kill('SIGKILL'); } catch { /* The recorded failure remains authoritative. */ }
        }
    }
}
app.once('quit', releaseChildren);

function stop(reason) {
    if (stopping) return;
    stopping = true;
    recordFailure(Error(reason), 'shutdown');
    if (reason === 'parent disconnected') {
        save(directory, 'lifecycle.json', { ...JSON.parse(process.env.TRELLIS_FIXTURE_LIFECYCLE), pid: process.pid,
            reason, requestedAt: Date.now(), confirmedClose: false });
    }
    setTimeout(() => { releaseChildren(); app.exit(1); }, GRACEFUL_SHUTDOWN_MS).unref();
    // Some fixtures have an explicit protocol for closing projects and local services.
    if (!process.emit('trellis-fixture-stop', reason)) app.quit();
}

process.once('disconnect', () => stop('parent disconnected'));
process.on('message', message => {
    if (message?.trellisFixtureStop) stop(message.trellisFixtureStop);
});
process.on('uncaughtExceptionMonitor', error => recordFailure(error, 'uncaught exception'));
app.on('render-process-gone', (_event, _contents, details) => {
    if (!stopping && details.reason !== 'clean-exit') {
        recordFailure(Error('Renderer exited: ' + details.reason), 'renderer', { details });
    }
});
if (!process.connected) stop('parent disconnected');
else if (helper.endsWith('.mjs')) import(require('node:url').pathToFileURL(helper));
else require(helper);
