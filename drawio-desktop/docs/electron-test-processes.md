# Running Electron tests

Run commands from `drawio-desktop`. For a short check of the launcher, use

```sh
node --test --test-concurrency=1 test/electron-shutdown.test.cjs test/fixture-management-electron.test.cjs test/preview-launcher-electron.test.cjs
```

`npm run test:full` runs the native tests serially as part of the local suite.
The disposable probes deliberately simulate failures. A passing probe verifies
that the driver observed the expected failure and confirmed cleanup.

## Temporary previews and screenshots

From the directory containing the resources the preview expects, run

```sh
node scripts/run-electron-preview.cjs --print-guard
node scripts/run-electron-preview.cjs --timeout-ms 120000 "/path/to/preview.cjs" --width 1024
```

Use an absolute path to the launcher outside `drawio-desktop`. The launcher
keeps the caller's working directory, resolves the script there, and passes
the remaining arguments to the script. Its default execution budget is
120 seconds. Shutdown gets the same separate 60/75/15 second allowances as
the test fixtures. Do not override `userData` or `sessionData`. Write images
to an explicit output directory or beside the script.

For standalone protection, paste the line from `--print-guard` before any
other code in a generated CommonJS preview, then end the main promise with
`.catch(preview.fail)`. Regenerate the line if the checkout moves. The
guard handles closed pipes and saves the first exception before reporting it.
Only the launcher supervises the process and captures both output streams.
Repository checks cannot intercept arbitrary commands in external folders.

Inspect `.test-artifacts/electron-previews/<run-id>/` under `drawio-desktop`
for failed or interrupted previews. A missing close confirmation means
the parent could not verify cleanup. Successful runs discard the duplicate
logs and disposable profile while leaving generated files intact.

### Website demo rehearsals

From a preview script in `mystery-lawns-website/work/demos/`, import
`open` and `quit` from `../../../drawio-desktop/scripts/demos/desktop.cjs`
and `direct` from `../../../drawio-desktop/scripts/demos/director.cjs`.
`const demo = direct(await open())` prepares Willow Bend Garden and the
Oakwood community. `await demo.take('garden')` saves a PNG and JSON metadata
under `work/demos/references/` in the website. Close the fixture with
`await demo.community.close()` and `quit()` when finished.

For the three published clips, follow the
[website capture and encoding instructions](../../mystery-lawns-website/scripts/demos/README.md).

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
