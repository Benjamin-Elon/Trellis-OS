const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { once } = require('node:events');
const { launchElectronFixture } = require('./helpers/electron-shutdown.cjs');

async function probe(t, options = {}) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-electron-probe-'));
    const fixture = launchElectronFixture([require.resolve('./helpers/fixture-probe.cjs')],
        { timeout: 25000, artifactRoot: root, diagnostic() {}, ...options });
    t.after(async () => {
        await fixture.stop();
        assert.equal(path.dirname(root), os.tmpdir());
        assert.match(path.basename(root), /^trellis-electron-probe-/);
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
    });
    const ready = await Promise.race([once(fixture.child, 'message').then(([message]) => message),
        fixture.result.then(exit => { throw Error('Probe exited before ready: ' + exit.code + ' ' + exit.stderr); })]);
    assert.equal(ready.ready, true);
    return { ...fixture, profile: ready.profile };
}

for (const scenario of ['broken', 'disconnect', 'crash', 'cancel', 'deadline']) {
    test('native fixture cleanup after ' + scenario, { timeout: 130000 }, async t => {
        const controller = new AbortController();
        const fixture = await probe(t, { signal: controller.signal });
        const { child, directory, result } = fixture;
        if (scenario === 'broken') {
            child.stdout.destroy();
            child.stderr.destroy();
            child.send('broken');
        } else if (scenario === 'disconnect') child.disconnect();
        else if (scenario === 'cancel') controller.abort();
        else if (scenario === 'deadline') fixture.stop('deadline');
        else child.send('crash');
        const exit = await result;
        assert.notEqual(exit.code, 0);
        assert.equal(exit.forced, false);
        assert.equal(exit.timedOut, scenario === 'deadline');
        const read = name => JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8'));
        const failure = read('failure.json'), lifecycle = read('lifecycle.json');
        assert.equal(lifecycle.confirmedClose, true);
        assert.equal(lifecycle.pid, child.pid);
        for (const name of ['stdout.log', 'stderr.log']) assert.ok(fs.existsSync(path.join(directory, name)));
        if (scenario === 'broken') {
            assert.equal(failure.stage, 'sample');
            assert.match(failure.stack, /Original fixture failure/);
            assert.doesNotMatch(failure.stack, /EPIPE/);
        } else if (scenario === 'disconnect') assert.equal(failure.message, 'parent disconnected');
        else if (scenario === 'cancel') assert.equal(exit.cancelled, true);
        else if (scenario === 'deadline') assert.equal(failure.stage, 'shutdown');
        else assert.equal(failure.stage, 'renderer');
    });
}

test('concurrent native fixtures drain final output without mixing runs', { timeout: 130000 }, async t => {
    const [a, b] = await Promise.all([probe(t), probe(t)]);
    assert.notEqual(a.directory, b.directory);
    assert.notEqual(a.profile, b.profile);
    for (const fixture of [a, b]) {
        fixture.child.send('complete');
        const result = await fixture.result;
        assert.equal(result.code, 0, result.stderr);
        assert.match(result.stdout, /FINAL_OUTPUT/);
        assert.equal(fs.existsSync(fixture.directory), false);
    }
});

for (const kind of ['fixture', 'preview']) {
    test('abrupt parent exit leaves evidence and no running Electron ' + kind, { timeout: 130000 },
        () => checkParentExit(kind));
}

async function checkParentExit(kind) {
    const { execFile } = require('node:child_process');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-electron-owner-'));
    const preview = kind === 'preview';
    const entry = preview ? path.join(root, 'external preview.cjs') : require.resolve('./helpers/fixture-probe.cjs');
    if (preview) fs.writeFileSync(entry, "require('electron').app.whenReady().then(() => process.send('ready'));");
    const launcher = preview ? require.resolve('../scripts/run-electron-preview.cjs') : require.resolve('./helpers/electron-shutdown.cjs');
    const driver = [
        "const api = require(process.argv[1]);",
        "const options = { artifactRoot: process.argv[3], timeout: 25000 };",
        "const fixture = api.launchPreview ? api.launchPreview(process.argv[2], [], options) : api.launchElectronFixture([process.argv[2]], options);",
        "fixture.child.once('message', () => {",
        "    require('node:fs').writeSync(1, JSON.stringify({ pid: fixture.child.pid, directory: fixture.directory }));",
        "    process.exit(0);",
        "});"
    ].join('\n');
    const { stdout } = await require('node:util').promisify(execFile)(process.execPath,
        ['-e', driver, launcher, entry, root],
        { windowsHide: true, timeout: 40000 });
    const { pid, directory } = JSON.parse(stdout);
    assert.equal(path.dirname(directory), root);
    assert.ok(Number.isInteger(pid) && pid > 0);
    const deadline = Date.now() + 70000;
    for (;;) {
        try { process.kill(pid, 0); }
        catch (error) { assert.equal(error.code, 'ESRCH'); break; }
        assert.ok(Date.now() < deadline, 'Orphaned Electron fixture ' + pid);
        await new Promise(resolve => setTimeout(resolve, 200));
    }
    const failure = JSON.parse(fs.readFileSync(path.join(directory, 'failure.json'), 'utf8'));
    assert.ok(failure.incomplete || failure.message === 'parent disconnected');
    const lifecycle = JSON.parse(fs.readFileSync(path.join(directory, 'lifecycle.json'), 'utf8'));
    assert.equal(lifecycle.confirmedClose, false);
    assert.equal(lifecycle.pid, pid);
    if (preview) {
        assert.equal(lifecycle.helper, entry);
        assert.ok(lifecycle.parentPid > 0);
        for (const name of ['stdout.log', 'stderr.log']) assert.ok(fs.existsSync(path.join(directory, name)));
        // Windows can end the entire process tree before the disconnect callback runs.
        // The separate live disconnect test requires the explicit IPC failure in all cases.
        if (failure.incomplete) {
            assert.equal(process.platform, 'win32');
            assert.equal(failure.stage, 'launch');
            assert.match(failure.message, /No final fixture result/);
        } else assert.equal(lifecycle.reason, 'parent disconnected');
    }
    assert.equal(path.dirname(root), os.tmpdir());
    assert.match(path.basename(root), /^trellis-electron-owner-/);
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
}

test('normal exit drains a late test-owned subprocess before reporting success', { timeout: 130000 }, async t => {
    const { child, result, profile } = await probe(t);
    child.send({ operation: 'drain', node: process.execPath });
    const completed = await result;
    assert.equal(completed.code, 0, completed.stderr);
    assert.equal(fs.readFileSync(path.join(profile, 'drained'), 'utf8'), 'done');
});
