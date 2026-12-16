# Running Electron tests

Run commands from `drawio-desktop`. For a short check of the launcher, use

```sh
node --test --test-concurrency=1 test/electron-shutdown.test.cjs test/fixture-management-electron.test.cjs
```

`npm run test:full` runs the native tests serially as part of the local suite.
The disposable probes deliberately simulate failures. A passing probe verifies
that the driver observed the expected failure and confirmed cleanup.

## Adding a fixture

Keep the Electron main entry under `test/helpers`. Give it a private profile
before app readiness and close its resources on Quit. Use the shared launcher
from the parent test. The first non-switch argument is the helper path.

```js
const { runElectronFixture, PARENT_SHUTDOWN_MS, OUTER_MARGIN_MS } =
    require('./helpers/electron-shutdown.cjs');

const timeout = 45000;
test('native example', { timeout: timeout + PARENT_SHUTDOWN_MS + 2 * OUTER_MARGIN_MS }, async t => {
    const result = await runElectronFixture([require.resolve('./helpers/example.cjs')], {
        timeout, signal: t.signal
    });
    assert.equal(result.code, 0, result.stderr + result.stdout);
    assert.match(result.stdout, /EXAMPLE_READY/);
});
```

Pass the complete environment through `env` when customizing it. The launcher
removes `ELECTRON_RUN_AS_NODE`. Use `live: true` for progress or pass existing
benchmark log descriptors in `stdio`. Keep benchmark log descriptors open
until the result settles. Always check the exit outcome and scenario markers.

For interactive tests, `launchElectronFixture(argv, options)` returns
`{ child, result, stop, directory }`. Subscribe to the child streams for
readiness and register teardown before waiting for a response. Use
`requestStop: child => ...` for an existing command protocol. Await
`fixture.stop()` for teardown or `fixture.result` for natural completion.
Use `fixture.stop('deadline')` for an expired scenario. A timeout, cancellation
or forced stop fails the run even if the process subsequently exits with zero.
Wait for closure before removing a profile. Preserve it if closure is uncertain.

Existing production scenarios can use `runProductionFixture(helper, env, timeoutMs, args)`
with their stop-file watcher. The field worker uses its production IPC and
`spawnProcess` injection point. Linux package checks keep their installed
executable and process group. Neither adapter changes the installed application.

## Investigating a failure

Follow the evidence path printed by the runner. Each failed launch keeps
`stdout.log`, `stderr.log`, `failure.json` and `lifecycle.json` inside a unique
`.test-artifacts/electron-runs/` directory. The first recorded exception wins.
For the production cluster fixture, `renderer.json` contains the bounded
renderer snapshot. Check `confirmedClose` and the shutdown events before
assuming all resources have been released. A disconnected parent cannot
confirm its child's eventual exit.

The test main process guards both console streams against broken pipes.
Call `recordFailure(error, stage, details)` from `electron-fixture-log.cjs`
before console output when a fixture catches an exception. Put shutdown in
`finally` so diagnostic failures cannot bypass cleanup. Keep credentials,
private documents and full command arguments out of diagnostics.

The fixture gets 60 seconds for graceful shutdown. The parent escalates
after 75 seconds and allows another 15 seconds for closure. Budget the test
timeout separately for work, shutdown and scheduling overhead. Keep the
work deadline and performance thresholds unchanged during migrations.

Frozen benchmarks must capture the launcher, log helper and test main entry
with their other inputs. Start a fresh campaign after changing these helpers.
Never patch an existing benchmark snapshot.
