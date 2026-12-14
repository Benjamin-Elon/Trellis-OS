/** Full-application foreground captures. This entry is reachable only from the disposable production fixture. */ // NEW
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto'); // NEW
const { Session } = require('node:inspector'), { contentTracing, powerSaveBlocker } = require('electron'); // NEW
const { pathToFileURL } = require('node:url'); // NEW
const { createExclusiveTimers, cpuSummary, traceSummary, distribution, validateFixture } = require('./planting-foreground-metrics.cjs'); // CHANGE
const { SCHEMA, PHASES, PASSES, phaseKey, sampleCount, validateConfig } = require('./planting-foreground-protocol.cjs'); // CHANGE
function addAccounting(records) { // NEW
    const result = {}; for (const sample of records) for (const [name, value] of Object.entries(sample.accounting?.totals || {})) { const total = result[name] ||= { count: 0, exclusiveMs: 0, inclusiveMs: 0, maxMs: 0 }; total.count += value.count; total.exclusiveMs += value.exclusiveMs; total.inclusiveMs += value.inclusiveMs; total.maxMs = Math.max(total.maxMs, value.maxMs); } return result; // NEW
} // NEW
module.exports = async function foregroundProfile({ app, win, run, project, until, rendererErrors, resources }) { // CHANGE
    const config = JSON.parse(fs.readFileSync(process.env.TRELLIS_PLANTING_PROFILE_CONFIG, 'utf8')), directory = config.output; fs.mkdirSync(directory, { recursive: true }); // NEW
    validateConfig(config); const filename = path.join(directory, config.qualification ? 'qualification.json' : config.variants[0] + '.json'); // CHANGE
    const debugSetupCpu = config.qualification && process.env.TRELLIS_FOREGROUND_SETUP_CPU === '1'; // CHANGE: setup profiling is an opt-in debugging aid, separate from the requested action diagnostics.
    const write = value => fs.writeFileSync(filename, JSON.stringify(value, null, 2)); // CHANGE
    const blocker = powerSaveBlocker.start('prevent-app-suspension'); let inspector, tracing = false, cpu = false, blurred = false, phaseDeadline = null, activeReport = null; // CHANGE
    let setupTimer = null, setupBusy = false, setupNumber = 0; const setupPrefix = crypto.randomUUID(); // CHANGE: resumed pilot diagnostics never overwrite earlier raw profiles.
    const post = (method, params = {}) => new Promise((resolve, reject) => inspector.post(method, params, (error, value) => error ? reject(error) : resolve(value))); // NEW
    const focusWaiters = new Set(); // NEW
    const onBlur = () => { blurred = true; for (const reject of focusWaiters) reject(Error('FOCUS_LOST')); }; win.on('blur', onBlur); // CHANGE
    async function observe(operation) { // CHANGE
        if (!phaseDeadline) return operation(); // CHANGE
        ensureFocused(); let timeout, rejectFocus; // NEW
        const interrupted = new Promise((_, reject) => { rejectFocus = reject; focusWaiters.add(reject); timeout = setTimeout(() => reject(Error('Phase deadline exceeded')), Math.max(0, phaseDeadline - performance.now())); }); // NEW
        try { return await Promise.race([operation(), interrupted]); } finally { clearTimeout(timeout); focusWaiters.delete(rejectFocus); } // CHANGE: main-process interruption works even when Chromium suspends a pending animation frame or text insertion.
    } // NEW
    const evaluate = code => observe(() => run('foregroundPlanting.' + code)); // NEW
    function ensureFocused() { if (!win.isVisible() || win.isMinimized() || !win.isFocused() || blurred) throw Error('FOCUS_LOST'); if (phaseDeadline && performance.now() > phaseDeadline) throw Error('Phase deadline exceeded'); } // NEW
    const input = event => { ensureFocused(); win.webContents.sendInputEvent(event); }; // NEW
    async function setupProfile(start) { // NEW
        if (start) { // NEW
            win.webContents.debugger.attach('1.3'); await win.webContents.debugger.sendCommand('Profiler.enable'); await win.webContents.debugger.sendCommand('Profiler.start'); // NEW
            setupTimer = setInterval(async () => { if (setupBusy) return; setupBusy = true; try { const result = await win.webContents.debugger.sendCommand('Profiler.stop'); fs.writeFileSync(path.join(directory, 'setup-' + setupPrefix + '-' + (++setupNumber) + '.cpuprofile'), JSON.stringify(result.profile)); console.log('PLANTING_SETUP_PROFILE:', setupNumber); await win.webContents.debugger.sendCommand('Profiler.start'); } catch (error) { console.error('Setup profiler:', error.message); } finally { setupBusy = false; } }, 15000); // CHANGE
        } else { // NEW
            clearInterval(setupTimer); setupTimer = null; while (setupBusy) await new Promise(resolve => setTimeout(resolve, 25)); // NEW
            const result = await win.webContents.debugger.sendCommand('Profiler.stop'); fs.writeFileSync(path.join(directory, 'setup-' + setupPrefix + '-' + (++setupNumber) + '.cpuprofile'), JSON.stringify(result.profile)); win.webContents.debugger.detach(); // CHANGE
        } // NEW
    } // NEW
    function rendererAlive() { return !win.isDestroyed() && !win.webContents.isDestroyed(); } // NEW
    function releaseInput() { // NEW
        if (!rendererAlive()) return; // NEW: cleanup must preserve the original failure if the application has already closed.
        for (const button of ['left', 'middle', 'right']) win.webContents.sendInputEvent({ type: 'mouseUp', button, x: 1, y: 1 }); // CHANGE
        for (const keyCode of ['Control', 'Shift', 'Alt', 'Meta', 'Escape']) win.webContents.sendInputEvent({ type: 'keyUp', keyCode }); // NEW
    } // NEW
    async function bounded(operation, milliseconds, description) { // NEW
        let timeout; // NEW
        try { return await Promise.race([operation, new Promise((_, reject) => { timeout = setTimeout(() => reject(Error(description + ' timed out')), milliseconds); })]); } finally { clearTimeout(timeout); } // NEW
    } // NEW
    const key = (keyCode, modifiers = []) => { input({ type: 'keyDown', keyCode, modifiers }); input({ type: 'keyUp', keyCode, modifiers }); }; // NEW
    async function waitForFocus() { // NEW
        const deadline = Date.now() + 300000; // NEW
        while (!win.isFocused() || !win.isVisible() || !await evaluate('environment().focused')) { if (Date.now() > deadline) throw Error('Focus pause exceeded five minutes; resume the checkpoint later'); await new Promise(resolve => setTimeout(resolve, 250)); } blurred = false; // NEW
    } // NEW
    async function gesture(phase, index, measured) { // NEW
        const target = await evaluate('prepare(' + JSON.stringify(phase) + ',' + index + ')'); // NEW
        if (phase === 'label-edit') { key('F2'); await evaluate('settle()'); key('A', ['control']); target.text = index % 2 ? 'Note B' : 'Note A'; await observe(() => win.webContents.insertText(target.text)); await evaluate('settle()'); } // CHANGE
        await evaluate('beginSample(' + JSON.stringify(phase) + ',' + index + ')'); // NEW
        if (phase === 'hover') input({ type: 'mouseMove', x: target.x + index % 3 - 1, y: target.y }); // NEW
        else if (phase === 'selection') { input({ type: 'mouseDown', x: target.x, y: target.y, button: 'left', clickCount: 1 }); input({ type: 'mouseUp', x: target.x, y: target.y, button: 'left', clickCount: 1 }); } // CHANGE
        else if (phase === 'zoom') input({ type: 'mouseWheel', x: target.x, y: target.y, deltaY: index % 2 ? -120 : 120, deltaX: 0, modifiers: target.zoomModifiers, canScroll: true }); // NEW
        else if (phase === 'label-edit') key('F2'); // NEW
        else { // NEW
            const button = phase === 'pan' ? 'middle' : 'left', modifiers = []; input({ type: 'mouseDown', x: target.x, y: target.y, button, modifiers, clickCount: 1 }); // CHANGE: the full editor forces panning for the middle button, including touch-style configurations.
            for (let step = 1; step <= 8; step++) { input({ type: 'mouseMove', x: Math.round(target.x + target.direction * 48 * step / 8), y: Math.round(target.y + target.direction * 24 * step / 8), button, modifiers }); await evaluate('frame()'); } // CHANGE
            await evaluate('previewEnd()'); // NEW: separate frame-paced preview from native mouse-up and settled commit.
            input({ type: 'mouseUp', x: target.x + target.direction * 48, y: target.y + target.direction * 24, button, modifiers, clickCount: 1 }); // CHANGE
        } // NEW
        const result = await evaluate('finishSample(' + JSON.stringify(target) + ')'); ensureFocused(); // NEW
        if (measured) return result; // NEW
    } // NEW
    async function stopDiagnostics(record) { // NEW
        let traceFile, rendererProfile, mainProfile; // NEW
        if (tracing) { // NEW
            const usage = await contentTracing.getTraceBufferUsage(); record.traceBuffer = usage; traceFile = path.join(directory, record.id + '.trace.json'); await contentTracing.stopRecording(traceFile); tracing = false; record.traceFile = path.basename(traceFile); // CHANGE
            if (!Number.isFinite(usage.value) || usage.value < 0 || usage.value >= .99) throw Error('Trace buffer filled or usage is unavailable; capture is incomplete'); // CHANGE: Electron exposes normalized buffer occupancy as value.
        } // NEW
        if (cpu) { rendererProfile = (await win.webContents.debugger.sendCommand('Profiler.stop')).profile; cpu = false; } // CHANGE
        if (inspector) { mainProfile = (await post('Profiler.stop')).profile; inspector.disconnect(); inspector = null; } // CHANGE
        if (rendererProfile) fs.writeFileSync(path.join(directory, record.id + '.renderer.cpuprofile'), JSON.stringify(rendererProfile)); // CHANGE
        if (mainProfile) { record.mainCpu = cpuSummary(mainProfile).slice(0, 40); fs.writeFileSync(path.join(directory, record.id + '.main.cpuprofile'), JSON.stringify(mainProfile)); } // NEW
        if (traceFile) { // NEW: parsing and aggregation must never contaminate the main-process CPU capture.
            const events = JSON.parse(fs.readFileSync(traceFile, 'utf8')).traceEvents, pid = win.webContents.getOSProcessId(); record.engine = traceSummary(events, record.id, pid); // NEW
            if (['pan', 'group-drag', 'bed-drag'].includes(record.phase)) record.engineSegments = Object.fromEntries(['preview', 'commit'].map(segment => [segment, traceSummary(events, record.id, pid, segment)])); // NEW
        } // NEW
        if (rendererProfile) record.rendererCpu = cpuSummary(rendererProfile, record.engine?.windows).slice(0, 40); // CHANGE: exclude renderer-side coverage checks between samples from attributed CPU time.
    } // NEW
    try { // NEW
        win.maximize(); win.show(); win.focus(); win.webContents.focus(); await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // NEW
        await run('(async()=>{await Trellis.sharing.refresh();await Trellis.users.restorePortableLogin();})()'); // NEW: wait for the real project membership before constructing owned cells.
        await until(() => run('!!Trellis.users.getCurrentUser()'), 'foreground project membership'); // NEW
        await run('window.createExclusiveTimers=' + createExclusiveTimers.toString() + ';window.foregroundProfileConfig=' + JSON.stringify(config) + ';void 0;'); const rendererFile = path.join(__dirname, 'planting-foreground-renderer.js'); await run(fs.readFileSync(rendererFile, 'utf8') + '\n//# sourceURL=' + pathToFileURL(rendererFile).href); await waitForFocus(); // CHANGE
        const preferences = win.webContents.getLastWebPreferences(), forbiddenFlags = ['disable-gpu', 'in-process-gpu', 'no-sandbox', 'disable-frame-rate-limit', 'disable-renderer-backgrounding', 'disable-background-timer-throttling'].filter(flag => app.commandLine.hasSwitch(flag)); // NEW
        const backgroundThrottling = win.webContents.backgroundThrottling ?? preferences.backgroundThrottling; // NEW
        const environment = { cpu: os.cpus()[0]?.model, platform: process.platform, electron: process.versions.electron, chromium: process.versions.chrome, graphics: app.getGPUFeatureStatus(), renderer: await evaluate('environment()'), flags: app.commandLine.getSwitchValue('disable-features'), forbiddenFlags, preferences: { sandbox: preferences.sandbox, contextIsolation: preferences.contextIsolation, backgroundThrottling }, offscreen: win.webContents.isOffscreen() }; // CHANGE
        if (environment.offscreen) throw Error('Offscreen rendering cannot qualify as foreground'); // NEW
        if (forbiddenFlags.length || backgroundThrottling === false) throw Error('Foreground capture has non-production execution overrides'); // CHANGE
        const stableEnvironment = { ...environment, renderer: { dpr: environment.renderer.dpr, viewport: environment.renderer.viewport, canvas: environment.renderer.canvas, settings: environment.renderer.settings } }; // CHANGE
        const report = fs.existsSync(filename) ? JSON.parse(fs.readFileSync(filename, 'utf8')) : { schema: SCHEMA, config, environment: stableEnvironment, complete: false, phases: {}, preparations: {}, repreparations: [], invalidCaptures: [] }; // CHANGE
        if (JSON.stringify(report.config) !== JSON.stringify(config) || JSON.stringify(report.environment) !== JSON.stringify(stableEnvironment)) throw Error('Resume source, configuration or foreground environment changed'); // NEW
        validateFixture(report, config, false); // NEW: reject damaged or incompatible completed phases before skipping them on resume.
        activeReport = report; // CHANGE
        write(report); // NEW
        let needsFixture = true, preparedVariant = null; // CHANGE
        for (const variant of config.variants) for (const pass of PASSES) for (const phase of PHASES) { // CHANGE
            const id = phaseKey(variant, pass, phase); if (report.phases[id]?.complete) continue; // CHANGE
            let complete = false; // NEW
            while (!complete) { // NEW
                await waitForFocus(); const setupStarted = performance.now(); // CHANGE
                if (needsFixture) { // CHANGE
                    if (debugSetupCpu) await bounded(setupProfile(true), 10000, 'Setup profiler start'); // CHANGE
                    await bounded(evaluate('fixture()'), 900000, 'Native fixture preparation'); // CHANGE
                    if (debugSetupCpu) await bounded(setupProfile(false), 10000, 'Setup profiler stop'); needsFixture = false; // CHANGE
                } // CHANGE
                if (preparedVariant !== variant) { // CHANGE
                    const preparation = await bounded(evaluate('prepareVariant(' + JSON.stringify(variant) + ')'), 120000, 'Cache preparation'); // CHANGE
                    try { preparation.processMetrics = app.getAppMetrics?.().map(({ pid, type, memory, sandboxed }) => ({ pid, type, memory, sandboxed })) || []; } catch (error) { preparation.processMetricsError = error.message; } // CHANGE: unforced process-memory observations are outside all scored and diagnostic windows.
                    if (report.preparations[variant]) report.repreparations.push(preparation); else report.preparations[variant] = preparation; // CHANGE
                    report.camera ||= preparation.fixture.camera; preparedVariant = variant; write(report); // CHANGE
                    input({ type: 'mouseMove', x: 5, y: 5 }); await evaluate('settle()'); // CHANGE
                    const image = await win.webContents.capturePage(); fs.writeFileSync(path.join(directory, variant + '-overview.png'), image.toPNG()); // CHANGE
                    if (config.qualification) { // CHANGE
                        const pixels = image.toBitmap(); // CHANGE
                        if (variant === 'native') { fs.writeFileSync(path.join(directory, 'native-overview.bgra'), pixels); report.visualSize = image.getSize(); } // CHANGE
                        else { // CHANGE
                            const original = fs.readFileSync(path.join(directory, 'native-overview.bgra')); if (original.length !== pixels.length) throw Error('Qualification screenshot dimensions changed'); // CHANGE
                            let changed = 0, difference = 0; for (let offset = 0; offset < pixels.length; offset += 4) { const delta = Math.abs(original[offset] - pixels[offset]) + Math.abs(original[offset + 1] - pixels[offset + 1]) + Math.abs(original[offset + 2] - pixels[offset + 2]); difference += delta; if (delta > 12) changed++; } // CHANGE
                            (report.visual ||= {})[variant] = { changedFraction: changed / (pixels.length / 4), meanChannelDifference: difference / (pixels.length / 4 * 3) }; // CHANGE
                        } // CHANGE
                    } // CHANGE
                } // CHANGE
                await waitForFocus(); // NEW
                await bounded(evaluate('resetView()'), 120000, 'Fitted view preparation'); // CHANGE
                const diagnostic = pass === 'diagnostic'; let record = { id: [variant, pass, phase, crypto.randomUUID()].join('-'), variant, pass, phase, diagnostic, complete: false, samples: [], setupMs: performance.now() - setupStarted }; // CHANGE
                phaseDeadline = performance.now() + 300000; console.log('PLANTING_FOREGROUND_STAGE:', variant, pass, phase); // CHANGE
                try { // NEW
                    for (let index = 0; phase !== 'idle' && index < config.warmups; index++) await gesture(phase, index, false); // NEW
                    record.fixture = await evaluate('warm()'); // CHANGE: warm once per block, without hiding invalidation during its samples.
                    const signature = await evaluate('signature()'); if (diagnostic) { await evaluate('install()'); const after = await evaluate('signature()'); if (JSON.stringify(signature) !== JSON.stringify(after)) throw Error('Instrumentation changed XML, dirty state or Undo'); } // NEW
                    if (diagnostic) { // NEW
                        win.webContents.debugger.attach('1.3'); await win.webContents.debugger.sendCommand('Profiler.enable'); await win.webContents.debugger.sendCommand('Profiler.setSamplingInterval', { interval: 1000 }); await win.webContents.debugger.sendCommand('Profiler.start'); cpu = true; // NEW
                        inspector = new Session(); inspector.connect(); await post('Profiler.enable'); await post('Profiler.start'); // NEW
                        await contentTracing.startRecording({ included_categories: ['devtools.timeline', 'blink.user_timing', 'v8', 'cc', 'viz', 'gpu'], recording_mode: 'record-until-full', trace_buffer_size_in_kb: 65536 }); tracing = true; // NEW
                    } // NEW
                    await evaluate('phaseStart(' + JSON.stringify(record.id) + ')'); // NEW
                    if (phase === 'idle') record.samples.push(await evaluate('idle(' + (diagnostic ? config.diagnosticIdleMs : config.idleMs) + ')')); // CHANGE
                    else for (let index = 0; index < sampleCount(config, pass, phase); index++) record.samples.push(await gesture(phase, index, true)); // CHANGE
                    await evaluate('phaseEnd()'); // NEW
                    const current = await evaluate('environment()'); if (current.dpr !== stableEnvironment.renderer.dpr || JSON.stringify(current.viewport) !== JSON.stringify(stableEnvironment.renderer.viewport) || JSON.stringify(current.canvas) !== JSON.stringify(stableEnvironment.renderer.canvas) || JSON.stringify(current.settings) !== JSON.stringify(stableEnvironment.renderer.settings)) throw Error('DPR, viewport or renderer configuration changed during capture'); // CHANGE
                    await stopDiagnostics(record); record.exclusive = addAccounting(record.samples); record.latency = distribution(record.samples.map(sample => sample.latencyMs)); record.frameIntervals = distribution(record.samples.flatMap(sample => sample.frames)); // NEW
                    await evaluate('uninstall()'); resources.verify(); if (rendererErrors.length) throw Error('Production renderer errors: ' + rendererErrors.join('; ')); record.complete = true; report.phases[id] = record; complete = true; write(report); // NEW
                } catch (error) { // NEW
                    record.error = error.stack; releaseInput(); // CHANGE: input release precedes any operation that might wait for a stalled or occluded renderer.
                    let cleanupFailure; try { await bounded(stopDiagnostics(record), 10000, 'Interrupted diagnostic cleanup'); } catch (cleanupError) { cleanupFailure = cleanupError; record.diagnosticError = cleanupError.message; } // NEW
                    await bounded(run('window.foregroundPlanting?.uninstall()'), 2000, 'Interrupted observer cleanup').catch(() => {}); // NEW
                    if (rendererAlive()) await bounded(win.webContents.capturePage().then(image => fs.writeFileSync(path.join(directory, record.id + '.failure.png'), image.toPNG())), 2000, 'Failure screenshot').catch(() => {}); // CHANGE
                    report.invalidCaptures.push(record); write(report); if (cleanupFailure) throw cleanupFailure; // CHANGE: a failed recorder teardown cannot be followed by another capture in this process.
                    if (!error.message.includes('FOCUS_LOST')) throw error; needsFixture = true; preparedVariant = null; console.log('PLANTING_FOREGROUND_PAUSED:', id); // CHANGE
                } finally { phaseDeadline = null; if (rendererAlive() && win.webContents.debugger.isAttached()) win.webContents.debugger.detach(); } // CHANGE
            } // NEW
        } // NEW
        resources.verify(); report.resources = Object.fromEntries(resources.files); report.complete = true; validateFixture(report, config); write(report); console.log('PLANTING_FOREGROUND_RESULT:', JSON.stringify({ variants: config.variants, complete: true, phases: Object.keys(report.phases).length })); // CHANGE
    } catch (error) { if (activeReport) { activeReport.complete = false; activeReport.error = error.stack; write(activeReport); } throw error; } finally { // CHANGE: preparation failures also retain a structured checkpoint rather than only console logs.
        clearInterval(setupTimer); releaseInput(); // CHANGE
        if (rendererAlive()) { // NEW
            await bounded(run('window.foregroundPlanting?.cleanup()'), 2000, 'Renderer observer and cache cleanup').catch(() => {}); // CHANGE
            if (cpu) await bounded(win.webContents.debugger.sendCommand('Profiler.stop'), 2000, 'CPU profiler cleanup').catch(() => {}); // NEW
            if (win.webContents.debugger.isAttached()) win.webContents.debugger.detach(); // NEW
        } // NEW
        if (tracing) await bounded(contentTracing.stopRecording(path.join(directory, 'interrupted-' + setupPrefix + '.trace.json')), 10000, 'Trace cleanup').catch(() => {}); // CHANGE
        if (inspector) inspector.disconnect(); win.removeListener('blur', onBlur); powerSaveBlocker.stop(blocker); // NEW
    } // NEW
}; // NEW
