/** Shared shutdown bounds and exact-child ownership for production Electron fixtures. */ // NEW
const { execFile } = require('node:child_process'); // NEW
const GRACEFUL_SHUTDOWN_MS = 60000, PARENT_SHUTDOWN_MS = 75000, OUTER_MARGIN_MS = 15000; // NEW

/** Observe real child closure; request Quit before escalating, and never report a deadline as success. */ // NEW
function monitorOwnedShutdown(child, { requestStop, diagnostic = console.error, kill = killOwnedChild }) { // NEW
    let requested = false, forced = false, timedOut = false, closed = false, forceTimer, exitTimer; // NEW
    const started = performance.now(); // NEW: observed elapsed time does not imply active CPU time.
    let resolve, reject; // NEW
    const result = new Promise((yes, no) => { resolve = yes; reject = no; }); // NEW
    result.catch(() => {}); // NEW: callers may await teardown after an earlier startup failure; retain the rejection for them.
    function clear() { clearTimeout(forceTimer); clearTimeout(exitTimer); } // NEW
    let operationError;
    function complete(code, signal) {
        if (closed) return;
        closed = true;
        clear();
        if (operationError) reject(operationError);
        else resolve({ code, signal, forced, timedOut });
    }
    child.on('error', error => {
        operationError ||= error;
        if (!child.pid || !child.spawnfile) complete();
        else void stop('child process error');
    });
    child.once('close', complete);
    // With a locally disconnected IPC channel Node can omit 'close'. Require independent
    // confirmation of native exit, IPC disconnection and both drained output streams.
    if (child.connected) {
        let disconnected = false, exited = false;
        const check = () => {
            if (exited && disconnected && (!child.stdout || child.stdout.closed) && (!child.stderr || child.stderr.closed)) {
                complete(child.exitCode, child.signalCode);
            }
        };
        child.once('disconnect', () => { disconnected = true; check(); });
        child.once('exit', () => { exited = true; check(); });
        child.stdout?.once('close', check);
        child.stderr?.once('close', check);
    }
    function stop(reason = 'teardown') { // NEW
        if (reason === 'deadline') timedOut = true; // NEW
        if (closed || requested) return result; // CHANGE: process exit can precede stdio closure; it must not disable the close deadline.
        requested = true; diagnostic('ELECTRON_SHUTDOWN: ' + JSON.stringify({ pid: child.pid, phase: 'requested', reason, at: new Date().toISOString(), elapsedMs: performance.now() - started })); // CHANGE
        forceTimer = setTimeout(() => { // NEW
            if (closed || child.exitCode != null || child.signalCode != null) return; // NEW
            forced = true; diagnostic('ELECTRON_SHUTDOWN: ' + JSON.stringify({ pid: child.pid, phase: 'forced', reason })); // NEW
            try { kill(child); } catch (error) { diagnostic('Owned child termination failed: ' + error.message); } // NEW
        }, PARENT_SHUTDOWN_MS); // NEW
        exitTimer = setTimeout(() => { // CHANGE
            clear(); reject(new Error('Owned Electron child did not close after forced termination: ' + child.pid)); // CHANGE
            if (child.exitCode != null || child.signalCode != null) { child.stdout?.destroy(); child.stderr?.destroy(); } // NEW: release our observation pipes after confirmed process exit, preserving the failure and retained profile.
        }, PARENT_SHUTDOWN_MS + OUTER_MARGIN_MS); // CHANGE
        Promise.resolve().then(requestStop).catch(error => diagnostic('Quit request failed: ' + error.message)); // NEW
        return result; // NEW
    } // NEW
    return { result, stop }; // NEW
} // NEW

/** Kill only a recorded live child and its Windows descendants, never a process selected by name. */ // NEW
function killOwnedChild(child) { // NEW
    if (!Number.isInteger(child.pid) || child.exitCode != null || child.signalCode != null) return; // NEW
    if (process.platform === 'win32') execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, error => { if (error && child.exitCode == null && child.signalCode == null) console.error('Owned process-tree termination:', error.message); }); // NEW
    else child.kill('SIGKILL'); // NEW
} // NEW

/** Preserve the fixture outcome through normal Quit; repeated failure requests cannot become success. */ // NEW
function createFixtureQuit(app, dialog) { // NEW
    let started = false, exitCode = 0; // NEW
    return function finish(code = 0) { // NEW
        if (code) exitCode = code; // NEW
        if (started) return; started = true; // NEW
        const emergency = setTimeout(() => { console.error('ELECTRON_SHUTDOWN: fixture cleanup deadline expired'); app.exit(exitCode || 1); }, GRACEFUL_SHUTDOWN_MS); // NEW
        dialog.showMessageBoxSync = (...args) => approveDisposableDialog(args.at(-1)); // NEW
        dialog.showMessageBox = async (...args) => ({ response: approveDisposableDialog(args.at(-1)) }); // NEW
        app.once('will-quit', event => { event.preventDefault(); app.exit(exitCode); }); // NEW
        app.once('quit', () => clearTimeout(emergency)); // NEW
        app.quit(); // NEW
    }; // NEW
} // NEW

/** Only explicit discard and quit choices are approved, and only inside disposable fixtures. */ // NEW
function approveDisposableDialog(options) { // NEW
    if (options.title === 'Confirm') return 1; // NEW: legacy mxUtils discard confirmation.
    const response = options.buttons?.findIndex(label => label === 'Discard Changes' || label === 'Quit anyway'); // NEW
    if (!(response >= 0)) throw new Error('Unexpected fixture cleanup dialog: ' + JSON.stringify(options)); // NEW
    return response; // NEW
} // NEW

module.exports = { GRACEFUL_SHUTDOWN_MS, PARENT_SHUTDOWN_MS, OUTER_MARGIN_MS, monitorOwnedShutdown, createFixtureQuit }; // NEW

/** Start one isolated fixture. Interactive drivers may subscribe to child streams and supply a quit protocol. */
function launchElectronFixture(argv, options = {}) {
    const path = require('node:path'), fs = require('node:fs');
    const { guardConsole, save, recordFailure, hasFailure, exitFailure } = require('./electron-fixture-log.cjs');
    const { env = process.env, cwd = process.cwd(), timeout, signal, requestStop, live = env.TRELLIS_FIXTURE_LIVE_OUTPUT === '1',
        executable = require('electron'), diagnostic = console.error, stdio, serialization, artifactRoot } = options;
    const worker = options.fieldWorker === true, packaged = options.packaged === true;
    const args = [...argv], index = args.findIndex(value => !value.startsWith('-'));
    if (!worker && !packaged && index < 0) throw Error('Electron fixture requires a helper entry point');
    const helper = packaged ? 'linux-package' : worker ? 'trellis-field-worker' : path.resolve(cwd, args[index]);
    // Frozen tests use their adjacent bootstrap. Never look for a bootstrap beside an external preview.
    if (!worker && !packaged) args[index] = options.preview
        ? require.resolve('./electron-preview-main.cjs')
        : path.join(path.dirname(helper), 'electron-fixture-main.cjs');
    const root = artifactRoot || path.join(cwd, '.test-artifacts', 'electron-runs');
    fs.mkdirSync(root, { recursive: true });
    const directory = fs.mkdtempSync(path.join(root, path.basename(helper, '.cjs') + '-'));
    const started = Date.now(), lifecycle = { helper, started, parentPid: process.pid, events: [], confirmedClose: false };
    const persist = () => save(directory, 'lifecycle.json', lifecycle);
    persist();
    save(directory, 'failure.json', { incomplete: true, stage: 'launch', message: 'No final fixture result. Check lifecycle.json for the last confirmed state.' });
    const environment = { ...env, TRELLIS_FIXTURE_LOG_DIR: directory, TRELLIS_FIXTURE_ENTRY: helper,
        TRELLIS_FIXTURE_LIFECYCLE: JSON.stringify(lifecycle) };
    const previewProfile = options.preview && path.resolve(directory, 'profile');
    if (previewProfile) environment.TRELLIS_PREVIEW_PROFILE = previewProfile;
    delete environment.ELECTRON_RUN_AS_NODE;
    guardConsole();
    const files = ['stdout.log', 'stderr.log'].map(name => path.join(directory, name));
    for (const file of files) fs.writeFileSync(file, '', { mode: 0o600 });
    const buffers = [[], []];
    let child, timer, cancelled = false, ioError, readyMs = null, timeoutLatenessMs = null;
    try {
        child = require('node:child_process').spawn(executable, args, {
            env: worker || packaged ? env : environment, cwd, windowsHide: true, serialization, detached: !!options.detached,
            stdio: worker ? stdio : packaged ? ['ignore', 'pipe', 'pipe'] : [Array.isArray(stdio) ? stdio[0] : 'ignore', 'pipe', 'pipe', 'ipc']
        });
    } catch (error) {
        recordFailure(error, 'spawn', {}, directory);
        lifecycle.ended = Date.now(); persist();
        throw error;
    }
    lifecycle.pid = child.pid;
    persist();
    function capture(data, i) {
        const chunk = Buffer.from(data);
        buffers[i].push(chunk);
        try {
            fs.appendFileSync(files[i], chunk);
            const target = Array.isArray(stdio) ? stdio[i + 1] : null;
            if (typeof target === 'number') fs.appendFileSync(target, chunk);
            if (live || stdio === 'inherit') (i ? process.stderr : process.stdout).write(chunk);
        } catch (error) { ioError ||= error; }
        if (!i && env.TRELLIS_TEST_PROFILE === '1' && readyMs === null && Buffer.concat(buffers[0]).includes('LIVE_PREFERENCES_READY')) readyMs = Date.now() - started;
    }
    child.stdout?.on('data', data => capture(data, 0));
    child.stderr.on('data', data => capture(data, 1));
    const monitor = monitorOwnedShutdown(child, {
        kill: options.kill,
        diagnostic(message) {
            lifecycle.events.push({ at: Date.now(), message });
            persist();
            try { diagnostic(message); } catch (error) { ioError ||= error; }
        },
        requestStop: () => worker ? child.disconnect() : requestStop ? requestStop(child) : new Promise((resolve, reject) => {
            if (!child.connected) return resolve();
            child.send({ trellisFixtureStop: 'parent requested shutdown' }, error => error ? reject(error) : resolve());
        })
    });
    function cancel() { cancelled = true; void monitor.stop('cancelled'); }
    if (signal?.aborted) cancel();
    else signal?.addEventListener('abort', cancel, { once: true });
    if (timeout) {
        const deadline = performance.now() + timeout;
        timer = setTimeout(() => {
            timeoutLatenessMs = Math.max(0, performance.now() - deadline);
            void monitor.stop('deadline');
        }, timeout);
    }
    const result = monitor.result.then(exit => {
        Object.assign(lifecycle, exit, { confirmedClose: true, cancelled });
        // Keep unconfirmed profiles with their evidence. Never remove a profile selected by the script.
        if (previewProfile) {
            try { fs.rmSync(previewProfile, { recursive: true, force: true, maxRetries: 5 }); }
            catch (error) {
                ioError ||= error;
                recordFailure(error, 'preview profile cleanup', {}, directory);
            }
        }
        const [stdout, stderr] = buffers.map(chunks => Buffer.concat(chunks).toString());
        const failed = exit.code !== 0 || exit.signal || exit.forced || exit.timedOut || cancelled || ioError ||
            hasFailure(directory);
        if (failed) {
            const stage = stdout.match(/[A-Z_]+_STAGE:[^\r\n]*/g)?.at(-1) || 'exit';
            const reason = cancelled ? 'Fixture cancelled' : exit.timedOut ? 'Fixture deadline exceeded' :
                exit.forced ? 'Fixture required forced shutdown' : 'Electron exited ' + (exit.signal || exit.code);
            recordFailure(ioError || exitFailure(reason, stderr), stage, { stderr: stderr.slice(-8192) }, directory);
        }
        const code = failed && exit.code === 0 ? 1 : exit.code;
        return { ...exit, exit: { ...exit, code }, code, status: code, cancelled, stdout, stderr, error: ioError, directory: failed ? directory : undefined };
    }, error => {
        recordFailure(error, child.pid ? 'shutdown' : 'spawn', {}, directory);
        throw error;
    }).finally(() => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
        lifecycle.ended = Date.now();
        persist();
        if (env.TRELLIS_TEST_PROFILE === '1') console.log('FIXTURE_PROCESS_PROFILE:' + JSON.stringify({
            helper: path.basename(helper), elapsedMs: lifecycle.ended - started, productionReadyMs: readyMs,
            timeoutLatenessMs, confirmedClose: lifecycle.confirmedClose
        }));
        if (lifecycle.confirmedClose && !hasFailure(directory) && !ioError && !cancelled &&
            lifecycle.code === 0 && !lifecycle.timedOut && !lifecycle.forced && !lifecycle.signal) {
            for (const file of [...files, path.join(directory, 'failure.json'), path.join(directory, 'lifecycle.json')]) fs.rmSync(file, { force: true });
            fs.rmdirSync(directory);
        } else {
            try { diagnostic('Electron fixture evidence: ' + directory); } catch { /* The original failure wins. */ }
        }
    });
    result.catch(() => {}); // An interactive driver may still be awaiting a readiness message.
    return { child, result, directory, stop(reason) { void monitor.stop(reason); return result; } };
}

function runElectronFixture(argv, options) {
    return launchElectronFixture(argv, options).result;
}

/** Existing production drivers use a stop file and optional external ownership record. */
async function runProductionFixture(helper, env, timeoutMs, args = []) {
    const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-fixture-run-'));
    if (path.dirname(path.resolve(directory)) !== path.resolve(os.tmpdir()) || !path.basename(directory).startsWith('trellis-fixture-run-')) throw Error('Invalid fixture control directory.');
    const stopFile = path.join(directory, 'stop'), environment = { ...process.env, ...env, TRELLIS_FIXTURE_STOP_FILE: stopFile };
    let fixture, confirmedClose = false;
    try {
        fixture = launchElectronFixture([helper, ...args], { env: environment, timeout: timeoutMs, requestStop: () => fs.writeFile(stopFile, '') });
        if (environment.TRELLIS_FIXTURE_OWNER_FILE) await fs.writeFile(environment.TRELLIS_FIXTURE_OWNER_FILE,
            JSON.stringify({ pid: fixture.child.pid, helper, stopFile, controlDirectory: directory }));
        const result = await fixture.result;
        confirmedClose = true;
        return result;
    } catch (error) {
        if (fixture?.child.pid != null) {
            try { await fixture.stop('fixture failure'); confirmedClose = true; }
            catch (stopError) { console.error('Fixture failure cleanup:', stopError.message); }
        }
        throw error;
    } finally {
        if (fixture?.child.pid == null || confirmedClose) await fs.rm(directory, { recursive: true, force: true });
    }
}
// The production field worker owns its IPC protocol, process group and deadline.
function fieldWorkerLauncher(t) {
    const pending = [];
    t.after(async () => {
        const outcomes = await Promise.all(pending.map(fixture => fixture.stop()));
        if (outcomes.some(result => result.forced || result.timedOut || result.error)) throw Error('Field worker cleanup failed');
    });
    return (executable, args, options) => {
        const fixture = launchElectronFixture(args, { ...options, executable, fieldWorker: true });
        pending.push(fixture);
        return fixture.child;
    };
}
Object.assign(module.exports, { launchElectronFixture, runElectronFixture, runProductionFixture, fieldWorkerLauncher });
