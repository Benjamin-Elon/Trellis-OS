const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { once } = require('node:events');
const { launchPreview } = require('../scripts/run-electron-preview.cjs');

function workspace(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-preview-test-'));
    const entry = path.join(root, 'external preview.cjs');
    const cwd = path.join(root, 'work');
    fs.mkdirSync(cwd);
    fs.writeFileSync(path.join(cwd, 'resource.txt'), 'local resource');
    fs.writeFileSync(entry, [
        "const { app, BrowserWindow } = require('electron');",
        "const fs = require('node:fs');",
        "app.disableHardwareAcceleration();",
        "app.whenReady().then(async () => {",
        "    const win = new BrowserWindow({ show: false });",
        "    await win.loadURL('data:text/html,preview');",
        "    const label = process.argv[2];",
        "    process.on('message', message => {",
        "        if (message === 'crash') return win.webContents.forcefullyCrashRenderer();",
        "        if (message !== 'finish' && message !== 'fail') return;",
        "        console.log('normal output', label);",
        "        console.error('diagnostic output', label);",
        "        setTimeout(() => {",
        "            if (message === 'fail') throw Error('original preview exception');",
        "            fs.writeFileSync(require('node:path').join(__dirname, label), 'kept');",
        "            app.quit();",
        "        }, 150);",
        "    });",
        "    process.send({ argv: process.argv.slice(1), dir: __dirname, profile: app.getPath('userData'),",
        "        resource: fs.readFileSync('resource.txt', 'utf8') });",
        "});"
    ].join('\n'));
    t.after(() => {
        assert.equal(path.dirname(root), os.tmpdir());
        assert.match(path.basename(root), /^trellis-preview-test-/);
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
    });
    return { root, entry, cwd };
}

function evidence(fixture, name) {
    return JSON.parse(fs.readFileSync(path.join(fixture.directory, name + '.json'), 'utf8'));
}

async function ready(space, label) {
    const { root, entry, cwd } = space;
    const fixture = launchPreview(path.relative(cwd, entry), [label, '--extra'], {
        cwd, live: false, artifactRoot: root, timeout: 30000
    });
    const info = await Promise.race([
        once(fixture.child, 'message').then(([message]) => message),
        fixture.result.then(exit => { throw Error('Early exit: ' + exit.code + ' ' + exit.stderr); })
    ]);
    assert.deepEqual(info.argv, [entry, label, '--extra']);
    assert.equal(info.dir, root);
    assert.equal(info.resource, 'local resource');
    assert.equal(info.profile, fixture.profile);
    return fixture;
}

test('concurrent external previews keep arguments, resources and outputs isolated', async t => {
    const space = workspace(t);
    const labels = ['first image', 'second image'];
    const fixtures = await Promise.all(labels.map(label => ready(space, label)));
    assert.notEqual(fixtures[0].profile, fixtures[1].profile);
    assert.notEqual(fixtures[0].directory, fixtures[1].directory);
    for (const f of fixtures) f.child.send('finish');
    for (const [i, f] of fixtures.entries()) {
        const result = await f.result;
        assert.equal(result.code, 0, result.stderr);
        assert.ok(result.stdout.includes(labels[i]));
        assert.ok(!result.stdout.includes(labels[1 - i]));
        assert.ok(result.stderr.includes('diagnostic output ' + labels[i]));
        assert.equal(fs.readFileSync(path.join(space.root, labels[i]), 'utf8'), 'kept');
        assert.ok(!fs.existsSync(f.directory));
        assert.ok(!fs.existsSync(f.profile));
    }
});

for (const action of ['finish', 'fail', 'crash', 'disconnect']) {
    test('external Electron preview after ' + action, async t => {
        const space = workspace(t);
        const f = await ready(space, action);
        if (action === 'disconnect') f.child.disconnect();
        else {
            if (action !== 'crash') {
                f.child.stdout.destroy();
                f.child.stderr.destroy();
            }
            f.child.send(action);
        }
        const exit = await f.result;
        assert.equal(exit.forced, false);
        assert.equal(exit.timedOut, false);
        assert.ok(!fs.existsSync(f.profile));
        if (action === 'finish') {
            assert.equal(exit.code, 0);
            assert.equal(fs.readFileSync(path.join(space.root, action), 'utf8'), 'kept');
            return;
        }
        assert.notEqual(exit.code, 0);
        const failure = evidence(f, 'failure'), lifecycle = evidence(f, 'lifecycle');
        assert.equal(lifecycle.helper, space.entry);
        assert.equal(lifecycle.confirmedClose, true);
        assert.equal(lifecycle.pid, f.child.pid);
        for (const name of ['stdout.log', 'stderr.log']) assert.ok(fs.existsSync(path.join(f.directory, name)));
        if (action === 'fail') {
            assert.match(failure.stack, /original preview exception/);
            assert.doesNotMatch(failure.stack, /EPIPE/);
        } else if (action === 'crash') {
            assert.equal(failure.stage, 'renderer');
            assert.notEqual(failure.details.reason, 'clean-exit');
        } else assert.equal(failure.message, 'parent disconnected');
    });
}

test('preview deadline requests shutdown and retains evidence even on graceful quit', async t => {
    const { root, entry, cwd } = workspace(t);
    const f = launchPreview(entry, [], { cwd, artifactRoot: root, timeout: 2000, live: false });
    const exit = await f.result;
    assert.equal(exit.timedOut, true);
    assert.notEqual(exit.code, 0);
    assert.equal(exit.forced, false);
    const lifecycle = evidence(f, 'lifecycle');
    assert.equal(lifecycle.confirmedClose, true);
    assert.ok(lifecycle.events.some(event => event.message.includes('deadline')));
    assert.ok(!fs.existsSync(f.profile));
});

test('preview startup failures preserve their stack and the first exception', async t => {
    const { root, entry } = workspace(t);
    fs.writeFileSync(entry, "throw Error('preview startup exception');");
    const f = launchPreview(entry, [], { artifactRoot: root, timeout: 20000, live: false });
    const exit = await f.result;
    assert.notEqual(exit.code, 0);
    assert.equal(exit.timedOut, false);
    assert.equal(evidence(f, 'failure').stage, 'preview startup');
    assert.match(evidence(f, 'failure').stack, /preview startup exception/);
    assert.ok(!fs.existsSync(f.profile));
});
