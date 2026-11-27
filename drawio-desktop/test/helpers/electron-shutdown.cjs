/** Shared shutdown bounds and exact-child ownership for production Electron fixtures. */ // NEW
const { execFile } = require('node:child_process'); // NEW
const GRACEFUL_SHUTDOWN_MS = 60000, PARENT_SHUTDOWN_MS = 75000, OUTER_MARGIN_MS = 15000; // NEW

/** Observe real child closure; request Quit before escalating, and never report a deadline as success. */ // NEW
function monitorOwnedShutdown(child, { requestStop, diagnostic = console.error, kill = killOwnedChild }) { // NEW
    let requested = false, forced = false, timedOut = false, closed = false, forceTimer, exitTimer; // NEW
    let resolve, reject; // NEW
    const result = new Promise((yes, no) => { resolve = yes; reject = no; }); // NEW
    result.catch(() => {}); // NEW: callers may await teardown after an earlier startup failure; retain the rejection for them.
    function clear() { clearTimeout(forceTimer); clearTimeout(exitTimer); } // NEW
    child.once('error', error => { closed = true; clear(); reject(error); }); // NEW
    child.once('close', (code, signal) => { closed = true; clear(); resolve({ code, signal, forced, timedOut }); }); // NEW
    function stop(reason = 'teardown') { // NEW
        if (reason === 'deadline') timedOut = true; // NEW
        if (closed || requested || child.exitCode != null || child.signalCode != null) return result; // CHANGE
        requested = true; diagnostic('ELECTRON_SHUTDOWN: ' + JSON.stringify({ pid: child.pid, phase: 'requested', reason })); // NEW
        forceTimer = setTimeout(() => { // NEW
            if (closed || child.exitCode != null || child.signalCode != null) return; // NEW
            forced = true; diagnostic('ELECTRON_SHUTDOWN: ' + JSON.stringify({ pid: child.pid, phase: 'forced', reason })); // NEW
            try { kill(child); } catch (error) { diagnostic('Owned child termination failed: ' + error.message); } // NEW
        }, PARENT_SHUTDOWN_MS); // NEW
        exitTimer = setTimeout(() => { clear(); reject(new Error('Owned Electron child did not close after forced termination: ' + child.pid)); }, PARENT_SHUTDOWN_MS + OUTER_MARGIN_MS); // NEW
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

/** Run a production fixture with isolated stop controls and retain controls if child closure is unconfirmed. */ // NEW
async function runProductionFixture(helper, env, timeoutMs, args = []) { // CHANGE: share owned stop controls with fixtures that select a command-line scenario.
    const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os'); // NEW
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-fixture-run-')); // NEW
    if (path.dirname(path.resolve(directory)) !== path.resolve(os.tmpdir()) || !path.basename(directory).startsWith('trellis-fixture-run-')) throw Error('Invalid fixture control directory.'); // NEW
    const stopFile = path.join(directory, 'stop'), environment = { ...process.env, ...env, TRELLIS_FIXTURE_STOP_FILE: stopFile }; delete environment.ELECTRON_RUN_AS_NODE; // NEW
    const child = require('node:child_process').spawn(require('electron'), [helper, ...args], { env: environment, windowsHide: true }); // NEW
    let stdout = '', stderr = ''; child.stdout.on('data', data => { stdout += data; }); child.stderr.on('data', data => { stderr += data; }); // NEW
    const shutdown = monitorOwnedShutdown(child, { requestStop: () => fs.writeFile(stopFile, '') }); // NEW
    const timer = setTimeout(() => { void shutdown.stop('deadline'); }, timeoutMs); // NEW
    try { return { ...await shutdown.result, stdout, stderr }; } // NEW
    finally { clearTimeout(timer); if (child.pid == null || child.exitCode != null || child.signalCode != null) await fs.rm(directory, { recursive: true, force: true }); } // NEW
} // NEW
module.exports.runProductionFixture = runProductionFixture; // NEW
