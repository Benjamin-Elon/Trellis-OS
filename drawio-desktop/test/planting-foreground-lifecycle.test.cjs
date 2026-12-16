/** Exercise the actual main-process orchestration without opening a window or recording a benchmark. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), { EventEmitter } = require('node:events'); // NEW
const { comparisonConfig, PHASES, phaseKey } = require('./helpers/planting-foreground-protocol.cjs'); // CHANGE
function harness(mode) { // NEW
    const writes = new Map(), inputs = [], win = new EventEmitter(); let focused = true, destroyed = false, stopped = 0, clock = 0, expirePause = false, attached = false, traceStops = 0, cpuStops = 0; // CHANGE
    const config = comparisonConfig('/disposable-profile', 'frozen', 'native'); // CHANGE
    const environment = { dpr: 1.25, viewport: [1536, 802], canvas: [1286, 654], focused: true }; // NEW
    Object.assign(win, { maximize() {}, show() {}, focus() {}, isVisible: () => true, isMinimized: () => false, isFocused: () => focused, isDestroyed: () => destroyed }); // NEW
    win.webContents = { // NEW
        focus() {}, isDestroyed: () => destroyed, isOffscreen: () => false, getLastWebPreferences: () => ({ sandbox: true, contextIsolation: true, backgroundThrottling: true }), // NEW
        debugger: { isAttached: () => attached, attach() { attached = true; }, detach() { attached = false; }, async sendCommand(method) { if (method === 'Profiler.stop') { cpuStops++; return { profile: { nodes: [], samples: [] } }; } } }, sendInputEvent(event) { inputs.push(event); }, capturePage: async () => ({ toPNG: () => Buffer.alloc(0), toBitmap: () => Buffer.alloc(4), getSize: () => ({ width: 1, height: 1 }) }) // CHANGE
    }; // NEW
    const scene = { groups: 250, circles: 1000, summaries: 0, renderedGroups: 250, renderedCircles: 1000, coverage: { visibleCircles: 1000 }, camera: { scale: .2 }, cache: { enabled: false, entries: 0 } }; // CHANGE
    const retained = { schema: 2, config, complete: false, environment: { cpu: require('node:os').cpus()[0].model, platform: 'win32', electron: '38', chromium: '140', graphics: { gpu_compositing: 'enabled' }, renderer: { dpr: environment.dpr, viewport: environment.viewport, canvas: environment.canvas }, flags: '', forbiddenFlags: [], preferences: { sandbox: true, contextIsolation: true, backgroundThrottling: true }, offscreen: false }, phases: {}, preparations: {}, repreparations: [], invalidCaptures: [] }; // CHANGE
    if (mode === 'overflow') for (const phase of PHASES) retained.phases[phaseKey('native', 'scored', phase)] = { complete: true, variant: 'native', pass: 'scored', phase, diagnostic: false, fixture: scene, samples: Array.from({ length: phase === 'idle' ? 1 : config.samples }, () => ({ latencyMs: 40, frames: [16.7], accounting: null, cache: scene.cache, coverage: scene.coverage })) }; // CHANGE
    const nativeFs = { mkdirSync() {}, existsSync: filename => mode === 'overflow' && filename.endsWith('native.json'), readFileSync: filename => filename.endsWith('planting-foreground-renderer.js') ? '' : JSON.stringify(filename.endsWith('native.json') ? retained : config), writeFileSync(filename, data) { writes.set(filename, data); } }; // CHANGE
    const electron = { contentTracing: { async startRecording() {}, async getTraceBufferUsage() { return { value: 1, percentage: 100000 }; }, async stopRecording(filename) { traceStops++; return filename; } }, powerSaveBlocker: { start: () => 1, stop() { stopped++; } } }; // CHANGE
    class Inspector { connect() {} disconnect() {} post(_method, _parameters, callback) { callback(null, { profile: { nodes: [], samples: [] } }); } } // NEW
    const module = { exports: {} }, dirname = path.join(__dirname, 'helpers'); // NEW
    vm.runInNewContext(fs.readFileSync(path.join(dirname, 'planting-foreground-profile.cjs'), 'utf8'), { // NEW
        module, __dirname: dirname, process: { env: { TRELLIS_PLANTING_PROFILE_CONFIG: '/config' }, versions: { electron: '38', chrome: '140' }, platform: 'win32' }, // NEW
        require(name) { if (name === 'electron') return electron; if (name === 'node:fs') return nativeFs; if (name === 'node:inspector') return { Session: Inspector }; if (name.startsWith('./planting-foreground-')) return require('./helpers/' + name.slice(2)); return require(name); }, // CHANGE
        performance, setTimeout, clearTimeout, setInterval, clearInterval, console: { log() {}, error() {} }, Date: { now() { if (expirePause) clock += 300001; return clock; } } // NEW
    }); // NEW
    async function run(code) { // NEW
        if (mode === 'destroyed') { destroyed = true; throw Error('Original renderer failure'); } // NEW
        if (code === '!!Trellis.users.getCurrentUser()') return true; // NEW
        if (code === 'foregroundPlanting.environment().focused') return focused; // NEW
        if (code === 'foregroundPlanting.environment()') return environment; // NEW
        if (code === 'foregroundPlanting.snapshot()') return scene; // CHANGE
        if (code === 'foregroundPlanting.warm()' || code === 'foregroundPlanting.resetView()') return scene; // CHANGE
        if (code.startsWith('foregroundPlanting.prepareVariant(')) return { variant: 'native', fixture: scene }; // CHANGE
        if (code === 'foregroundPlanting.signature()') return { xml: '<native/>', modified: false, undo: 0 }; // NEW
        if (code.startsWith('foregroundPlanting.idle(')) { if (mode === 'overflow') return { latencyMs: 10000, frames: [16.7], accounting: { totals: {}, calls: {} } }; focused = false; expirePause = true; win.emit('blur'); return new Promise(() => {}); } // CHANGE: model a Chromium frame promise that remains suspended after occlusion.
    } // NEW
    const app = { getGPUFeatureStatus: () => ({ gpu_compositing: 'enabled' }), commandLine: { hasSwitch: flag => mode === 'overrides' && flag === 'disable-gpu', getSwitchValue: () => '' } }; // NEW
    return { inputs, writes, win, stopped: () => stopped, traceStops: () => traceStops, cpuStops: () => cpuStops, execute: () => module.exports({ app, win, run, until: async check => { assert.equal(await check(), true); }, rendererErrors: [], resources: { verify() {} } }) }; // CHANGE
} // NEW
test('focus loss interrupts a suspended renderer promise, retains the rejected phase and releases owned input', async () => { // NEW
    const fixture = harness('blur'); await assert.rejects(fixture.execute(), /Focus pause exceeded five minutes/); // NEW
    const saved = JSON.parse([...fixture.writes].find(([name]) => name.endsWith('native.json'))[1]); // CHANGE
    assert.equal(saved.complete, false); assert.deepEqual(saved.phases, {}); assert.equal(saved.invalidCaptures.length, 1); assert.match(saved.invalidCaptures[0].error, /FOCUS_LOST/); assert.equal(saved.invalidCaptures[0].samples.length, 0); // NEW
    assert.deepEqual(new Set(fixture.inputs.filter(event => event.type === 'mouseUp').map(event => event.button)), new Set(['left', 'middle', 'right'])); // NEW
    assert.equal(fixture.stopped(), 1); assert.equal(fixture.win.listenerCount('blur'), 0); // NEW
}); // NEW
test('closing the renderer preserves the original error and does not send input to a destroyed window', async () => { // NEW
    const fixture = harness('destroyed'); await assert.rejects(fixture.execute(), /Original renderer failure/); assert.equal(fixture.inputs.length, 0); assert.equal(fixture.stopped(), 1); assert.equal(fixture.win.listenerCount('blur'), 0); // NEW
}); // NEW
test('foreground capture rejects execution overrides before recording a phase', async () => { // NEW
    const fixture = harness('overrides'); await assert.rejects(fixture.execute(), /non-production execution overrides/); assert.equal(fixture.writes.size, 0); assert.equal(fixture.stopped(), 1); // NEW
}); // NEW
test('a full Electron trace buffer invalidates the phase and stops both recorders', async () => { // NEW
    const fixture = harness('overflow'); await assert.rejects(fixture.execute(), /Trace buffer filled/); // NEW
    const saved = JSON.parse([...fixture.writes].find(([name]) => name.endsWith('native.json'))[1]); assert.equal(saved.phases['native/diagnostic/idle'], undefined); assert.equal(saved.invalidCaptures.length, 1); assert.equal(saved.complete, false); // CHANGE
    assert.equal(fixture.traceStops(), 1); assert.equal(fixture.cpuStops(), 1); assert.equal(fixture.win.webContents.debugger.isAttached(), false); assert.equal(fixture.stopped(), 1); // NEW
}); // NEW
test('ownership-file failure requests cooperative shutdown and waits for child closure', async () => { // NEW
    const os = require('node:os'), child = new EventEmitter(); child.pid = 123; child.exitCode = null; child.signalCode = null; child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); let requests = 0, removed = false; // NEW
    const directory = path.join(os.tmpdir(), 'trellis-fixture-run-simulated'); // NEW
    const fixtureFs = { async mkdtemp() { return directory; }, async writeFile(filename) { if (filename === '/unwritable-owner') throw Error('Ownership file unavailable'); requests++; child.exitCode = 1; queueMicrotask(() => child.emit('close', 1, null)); }, async rm(filename) { assert.equal(filename, directory); removed = true; } }; // NEW
    const module = { exports: {} }; // NEW
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'helpers/electron-shutdown.cjs'), 'utf8'), { module, Buffer, performance, setTimeout, clearTimeout, console: { error() {}, log() {} }, process: { cwd: process.cwd, env: {}, platform: process.platform }, require(name) { if (name === './electron-fixture-log.cjs') return { guardConsole() {}, save() {}, recordFailure() {}, hasFailure: () => false, exitFailure: () => Error() }; if (name === 'node:fs') return { mkdirSync() {}, mkdtempSync: () => directory, writeFileSync() {}, existsSync: () => false }; if (name === 'node:fs/promises') return fixtureFs; if (name === 'node:child_process') return { spawn: () => child, execFile() { throw Error('Unexpected forced termination'); } }; if (name === 'electron') return '/fake-electron'; return require(name); } }); // NEW
    await assert.rejects(module.exports.runProductionFixture('/fake-helper', { TRELLIS_FIXTURE_OWNER_FILE: '/unwritable-owner' }, 10000), /Ownership file unavailable/); assert.equal(requests, 1); assert.equal(removed, true); // NEW
}); // NEW
