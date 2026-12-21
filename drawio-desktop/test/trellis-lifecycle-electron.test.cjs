/** Native lock/relaunch checks own their child handles and never touch installed profiles. */ // NEW
const test = require('node:test'); // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs/promises'); // NEW
const os = require('node:os'); // NEW
const path = require('node:path'); // NEW
const helper = path.join(__dirname, 'helpers/trellis-lifecycle-electron.cjs'); // NEW
const profileRuns = new Map(); // NEW: profile teardown awaits every child even after an assertion fails.
const { launchElectronFixture, PARENT_SHUTDOWN_MS, OUTER_MARGIN_MS } = require('./helpers/electron-shutdown.cjs'); // NEW

/** Parent deadline requests normal Quit, then kills only its own recorded process tree. */ // NEW
function launch(profile, mode = 'quit', forceColor, files = [], environment = process.env) {
    const env = { ...environment, TRELLIS_LIFECYCLE_PROFILE: profile, TRELLIS_LIFECYCLE_MODE: mode }; delete env.ELECTRON_RUN_AS_NODE;
    if (forceColor !== undefined) env.FORCE_COLOR = forceColor; // CHANGE: exercise both console formats without changing the parent environment.
    const sandboxed = mode === 'invite-file' || mode.startsWith('development-') || !!env.TRELLIS_DEV_SESSION;
    const shutdown = launchElectronFixture([helper, ...files, ...(sandboxed ? [] : ['--no-sandbox'])], { env, stdio: ['pipe', 'pipe', 'pipe'], requestStop: () => fs.writeFile(path.join(profile, String(child.pid) + '.quit'), '') }), { child } = shutdown;
    let output = '', stderr = '', closed = false; // CHANGE
    const readyWindows = new Set(), readinessWaiters = new Set(); // CHANGE: readiness and relaunch acknowledgements are independent signals.
    function settleReadiness() { // CHANGE: scanning complete lines also handles markers split across stdout chunks.
        for (const match of output.matchAll(/^LIFECYCLE_READY: (\d+)\r?\n/gm)) readyWindows.add(Number(match[1])); // CHANGE
        for (const waiter of readinessWaiters) { // CHANGE
            const count = waiter.reuse ? [...output.matchAll(/^LIFECYCLE_REUSED: 1\r?\n/gm)].length : readyWindows.size; // NEW
            if (count < waiter.count && !closed) continue; // CHANGE
            readinessWaiters.delete(waiter); waiter.resolve(count >= waiter.count); // CHANGE
        } // CHANGE
    } // CHANGE
    function waitForReadyWindows(count) { // CHANGE: child exit and the existing parent deadline bound every wait.
        return new Promise(resolve => { readinessWaiters.add({ count, resolve }); settleReadiness(); }); // CHANGE
    } // CHANGE
    function waitForReuse() { return new Promise(resolve => { readinessWaiters.add({ count: 1, reuse: true, resolve }); settleReadiness(); }); } // NEW
    child.stdout.on('data', data => { output += data; settleReadiness(); }); // CHANGE
    child.stderr.on('data', data => { stderr += data; }); // NEW
    const terminate = () => { void shutdown.stop(); return result; }; // CHANGE
    const deadline = setTimeout(() => { void shutdown.stop('deadline'); }, mode === 'hold' ? 95000 : 65000); // CHANGE
    const result = shutdown.result.then(exit => ({ ...exit, output, stderr })).finally(() => { clearTimeout(deadline); closed = true; settleReadiness(); }); // CHANGE
    const record = { child, waitForReadyWindows, waitForReuse, result, terminate, get diagnostics() { return stderr + output; } }; // CHANGE
    const messages = new Set();
    child.on('message', message => messages.add(message));
    record.waitForMessage = async message => {
        if (!messages.has(message)) await Promise.race([
            new Promise(resolve => child.on('message', value => { if (value === message) resolve(); })),
            result.then(() => { throw Error('Missing ' + message + ': ' + record.diagnostics); })
        ]);
    };
    const runs = profileRuns.get(profile) || []; runs.push(record); profileRuns.set(profile, runs); return record; // NEW
} // NEW
async function profile(t) { // NEW
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-lifecycle-')); // NEW
    assert.equal(path.dirname(path.resolve(directory)), path.resolve(os.tmpdir())); assert.ok(path.basename(directory).startsWith('trellis-lifecycle-')); // NEW: verify the exact owned deletion target before registering teardown.
    t.after(async () => { // CHANGE
        const runs = profileRuns.get(directory) || []; // CHANGE
        await Promise.allSettled(runs.map(run => run.terminate())); profileRuns.delete(directory); // CHANGE
        for (const run of runs) assert.ok(run.child.pid == null || run.child.exitCode != null || run.child.signalCode != null, 'Test-owned child is still running: ' + run.child.pid); // CHANGE
        await fs.rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); // NEW
        await assert.rejects(fs.stat(directory), { code: 'ENOENT' }); // CHANGE: confirm the validated temporary profile was released and removed.
    }); // NEW
    return directory; // NEW
} // NEW
function successful(result, expectedWindows = 1) { // CHANGE: a duplicate process must exit cleanly without creating any windows.
    const diagnostics = result.stderr + result.output; // CHANGE
    assert.equal(result.forced, false, diagnostics + '\nParent forced termination after the cleanup deadline.'); // CHANGE
    assert.equal(result.timedOut, false, diagnostics + '\nParent shutdown deadline expired.'); // NEW
    assert.equal(result.code, 0, diagnostics); assert.equal(result.signal, null, diagnostics); // CHANGE
    assert.doesNotMatch(result.stderr + result.output, /LIFECYCLE_(?:UNCAUGHT|UNHANDLED|TIMEOUT|ERROR)|Object has been destroyed/); // NEW
    const exit = result.output.match(/^LIFECYCLE_EXIT: (.+)\r?$/m); assert.ok(exit, diagnostics); // CHANGE
    const state = JSON.parse(exit[1]); // CHANGE
    assert.equal(state.ready, expectedWindows > 0, diagnostics); assert.equal(state.windows, expectedWindows, diagnostics); // CHANGE
    assert.equal(state.initialized, expectedWindows, diagnostics); assert.equal(state.alive, 0, diagnostics); // CHANGE
    assert.match(result.output, /^LIFECYCLE_NATIVE_QUIT\r?$/m, diagnostics); // CHANGE
} // NEW
test('production window close, explicit Quit and timer-triggered Quit release profiles for immediate relaunch', { timeout: 4 * (65000 + PARENT_SHUTDOWN_MS + 2 * OUTER_MARGIN_MS) }, async t => { // NEW
    const directory = await profile(t); // NEW
    for (const mode of ['close', 'quit', 'timeout', 'quit']) { const run = launch(directory, mode); t.after(run.terminate); successful(await run.result); } // NEW
}); // NEW
test('opening a document with a retained draft offers production recovery', { timeout: 65000 + PARENT_SHUTDOWN_MS + 2 * OUTER_MARGIN_MS }, async t => { // NEW
    const directory = await profile(t), run = launch(directory, 'draft-recovery'); t.after(run.terminate); // NEW
    const result = await run.result; successful(result); assert.match(result.output, /^LIFECYCLE_DRAFT_RECOVERY: offered\r?$/m); // NEW
}); // NEW

test('native opening, New, cancellation, retry and busy rejection reuse the production editor', { timeout: 65000 + PARENT_SHUTDOWN_MS + 2 * OUTER_MARGIN_MS }, async t => { // NEW
    const directory = await profile(t), run = launch(directory, 'single-window'); t.after(run.terminate); // NEW
    const result = await run.result; successful(result); assert.match(result.output, /^LIFECYCLE_SINGLE_WINDOW: passed\r?$/m); // NEW
}); // NEW

test('native garden close and reopen dispose rosters without permission rejection or collaboration edits', { timeout: 65000 + PARENT_SHUTDOWN_MS + 2 * OUTER_MARGIN_MS }, async t => { // NEW
    const directory = await profile(t), run = launch(directory, 'roster-reset'); t.after(run.terminate); // NEW
    const result = await run.result; successful(result); // NEW
    assert.doesNotMatch(result.stderr + result.output, /Owned transport shutdown failed|An owned transport did not finish shutdown|SERVICE_STOP_TIMEOUT/); // NEW: managed-project cleanup failures cannot be hidden by a zero exit code.
    const evidence = result.output.match(/^LIFECYCLE_ROSTER_RESET: (.+)\r?$/m); assert.ok(evidence, result.output); // NEW
    assert.deepEqual(JSON.parse(evidence[1]), { cycles: 2, switchedProjects: true, guardedClears: 9, rejected: 0, authoredRequests: 0 }); // NEW
    t.diagnostic(evidence[0]); // NEW: retain the production lifecycle evidence in successful reports.
}); // NEW
test('cold and running production editors review invitation files without replacing documents', { timeout: 65000 + PARENT_SHUTDOWN_MS + 2 * OUTER_MARGIN_MS }, async t => { // NEW
    const directory = await profile(t), filename = path.join(directory, 'Cold garden.trellis-invite'); // NEW
    const { SYNC_PROTOCOL, encodeBlock } = await import('../src/main/trellis-share-protocol.js'); // NEW
    const invite = { protocolVersion: SYNC_PROTOCOL.garden, shareId: 'share', diagramId: 'diagram', deviceId: Array(8).fill('AAAAAAA').join('-'), coordinatorPublicKey: 'key', folderId: SYNC_PROTOCOL.gardenFolder('share', SYNC_PROTOCOL.garden), filename: 'Garden.drawio', label: 'Cold garden', inviteId: 'cold-invite', pendingUserId: 'member', email: 'member@example.org', expiresAt: Date.now() + 86400000, code: 'test-invite-code' }; // CHANGE
    await fs.writeFile(filename, encodeBlock('INVITE', invite)); // NEW
    await fs.writeFile(path.join(directory, 'Warm garden.trellis-invite'), encodeBlock('INVITE', { ...invite, label: 'Warm garden', inviteId: 'warm-invite' })); // NEW
    const run = launch(directory, 'invite-file', undefined, [filename]); // NEW
    const result = await run.result; successful(result); assert.match(result.output, /^LIFECYCLE_INVITATION_FILE: passed\r?$/m); // NEW
    const sandbox = result.output.match(/^LIFECYCLE_SANDBOX: (.+)\r?$/m); assert.ok(sandbox, result.output); // NEW: invitation success alone cannot establish sandboxed startup.
    const evidence = JSON.parse(sandbox[1]); // NEW
    assert.equal(evidence.sandbox, true); assert.equal(evidence.contextIsolation, true); assert.equal(evidence.nodeIntegration, false); // NEW
    if (process.platform === 'linux') assert.equal(evidence.seccomp, 2, result.output); // NEW: require the renderer's kernel filter, not just its requested preferences.
    console.log('LIFECYCLE_SANDBOX: ' + JSON.stringify(evidence)); // NEW: retain successful native evidence in the test runner's raw event log.
}); // NEW
for (const forceColor of ['0', '1']) { // CHANGE: the owner must remain reachable with numeric console coloring disabled or enabled.
    test('a second instance is rejected while the owning profile stays reachable: FORCE_COLOR=' + forceColor, { timeout: 2 * (95000 + PARENT_SHUTDOWN_MS + 2 * OUTER_MARGIN_MS) }, async t => { // CHANGE
        const directory = await profile(t), owner = launch(directory, 'hold', forceColor); t.after(owner.terminate); // CHANGE
        assert.equal(await owner.waitForReadyWindows(1), true, owner.diagnostics); // CHANGE
        const second = launch(directory, 'quit', forceColor); t.after(second.terminate); const duplicate = await second.result; // CHANGE
        successful(duplicate, 0); assert.doesNotMatch(duplicate.output, /LIFECYCLE_READY/); // CHANGE
        assert.equal(await owner.waitForReuse(), true, owner.diagnostics); // CHANGE: wait until the owner handles the relaunch and confirms one live editor.
        owner.terminate(); successful(await owner.result, 1); // CHANGE
    }); // CHANGE
} // CHANGE
test('overlapping production tests use independent profiles and release both', { timeout: 65000 + PARENT_SHUTDOWN_MS + 2 * OUTER_MARGIN_MS }, async t => { // NEW
    const a = launch(await profile(t)), b = launch(await profile(t)); t.after(a.terminate); t.after(b.terminate); // NEW
    const results = await Promise.all([a.result, b.result]); results.forEach(result => successful(result)); // CHANGE: Array.forEach's index is not the expected window count.
}); // NEW

/** Exercise the actual start supervisor, substituting only the disposable Electron entry point. */
async function developmentStart(directory, mode = 'hold', args = []) {
    const { runDevelopmentSession } = await import('../start.mjs');
    const { EventEmitter, once } = require('node:events');
    const terminal = new EventEmitter(), launches = [];
    const result = runDevelopmentSession(args, (files, env) => {
        const run = launch(directory, mode, undefined, files, env);
        launches.push(run);
        terminal.emit('launch', run);
        return run.child;
    }, terminal);
    async function started(index) {
        if (launches[index]) return launches[index];
        return Promise.race([
            once(terminal, 'launch').then(([run]) => run),
            result.then(code => { throw Error('Start ended before launch ' + index + ' with code ' + code); })
        ]);
    }
    return { result, started, terminal, launches };
}

test('development start replaces the open owner once and Ctrl+C quits the fresh editor', { timeout: 180000 }, async t => {
    const directory = await profile(t);
    const first = await developmentStart(directory), original = await first.started(0);
    assert.ok(await original.waitForReadyWindows(1), original.diagnostics);
    const second = await developmentStart(directory), probe = await second.started(0);
    successful(await probe.result, 0);
    const replacement = await second.started(1);
    assert.equal(await first.result, 0);
    successful(await original.result);
    assert.notEqual(replacement.child.pid, original.child.pid);
    assert.ok(await replacement.waitForReadyWindows(1), replacement.diagnostics);
    second.terminal.emit('SIGINT');
    assert.equal(await second.result, 0);
    successful(await replacement.result);
    assert.equal(second.launches.length, 2);
    assert.equal(second.terminal.listenerCount('SIGINT'), 0);
});

for (const decision of ['save', 'discard']) {
    test('development start honors cancel then ' + decision + ' and X quits with sharing configured', { timeout: 240000 }, async t => {
        const directory = await profile(t);
        const first = await developmentStart(directory, 'development-' + decision);
        const owner = await first.started(0);
        await owner.waitForMessage('fixture:edited');
        const canceled = await developmentStart(directory);
        assert.equal(await canceled.result, 1, owner.diagnostics);
        assert.equal(canceled.launches.length, 1);
        successful(await canceled.launches[0].result, 0);
        assert.equal(owner.child.exitCode, null);
        const next = await developmentStart(directory, 'development-hold');
        const probe = await next.started(0);
        successful(await probe.result, 0);
        const fresh = await next.started(1);
        assert.equal(await first.result, 0);
        successful(await owner.result);
        assert.match(owner.diagnostics, /LIFECYCLE_PROMPT: Cancel/);
        assert.match(owner.diagnostics, decision === 'save' ? /LIFECYCLE_PROMPT: Save and Close/ : /LIFECYCLE_PROMPT: Discard Changes/);
        const { inspectDiagram } = await import('../src/main/trellis-share-protocol.js');
        const filename = path.join(directory, 'documents', 'Dev.drawio');
        if (decision === 'discard') await assert.rejects(fs.stat(filename), { code: 'ENOENT' });
        else {
            const { cells } = inspectDiagram(await fs.readFile(filename, 'utf8'));
            assert.ok(cells.some(({ id }) => id === 'start-test-cell'), owner.diagnostics);
        }
        assert.ok(await fresh.waitForReadyWindows(1), fresh.diagnostics);
        if (process.platform === 'win32') await fresh.waitForMessage('fixture:tray');
        fresh.child.send('fixture:close');
        assert.equal(await next.result, 0);
        successful(await fresh.result);
        if (process.platform !== 'win32') return;
        assert.match(fresh.diagnostics, /LIFECYCLE_TRAY_DISPOSED: true/);
        if (decision !== 'save') return;

        const background = launch(directory, 'development-hold', undefined, ['--trellis-background']);
        await background.waitForMessage('fixture:tray');
        const reopened = await developmentStart(directory, 'development-file', [filename]);
        successful(await (await reopened.started(0)).result, 0);
        const window = await reopened.started(1);
        successful(await background.result, 0);
        assert.match(background.diagnostics, /LIFECYCLE_TRAY_DISPOSED: true/);
        assert.ok(await window.waitForReadyWindows(1), window.diagnostics);
        await window.waitForMessage('fixture:tray');
        await window.waitForMessage('fixture:opened');
        reopened.terminal.emit('SIGINT');
        assert.equal(await reopened.result, 0);
        successful(await window.result);
        assert.match(window.diagnostics, /LIFECYCLE_TRAY_DISPOSED: true/);
    });
}
