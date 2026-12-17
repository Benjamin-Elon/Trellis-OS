const { guardConsole, recordFailure, save } = require('./electron-fixture-log.cjs');
guardConsole();
const { fullImage } = require('./project-images.cjs'); // NEW: supply a required cover in the isolated creation fixture.
const foregroundPlanting = process.argv.includes('--planting-foreground-profile'); // NEW
if (foregroundPlanting && process.env.TRELLIS_PHASE5_HIDDEN === '1') throw Error('Foreground profiling cannot use hidden-window emulation'); // NEW
if (process.env.TRELLIS_PHASE5_HIDDEN === '1') require('./phase5-hidden-windows.cjs'); // NEW: install after Electron initialization, before importing the production entry.
const replayRoot = process.argv.includes('--navigation-benchmark') && process.env.NAV_REPLAY;
require(replayRoot ? require('node:path').join(replayRoot,'src/main/trellis-asset-scheme.cjs') : '../../src/main/trellis-asset-scheme.cjs'); // NEW: production protocol privileges must precede app readiness.
/** Load the real application and plugin set against a private local garden. */ // NEW
const fs = require('node:fs'); // NEW
const path = require('node:path'); // NEW
const os = require('node:os'); // NEW
const { pathToFileURL } = require('node:url'); // NEW
const childProcess = require('node:child_process'), { syncBuiltinESMExports } = require('node:module'); // NEW
const ownedChildren = new Set(), originalSpawn = childProcess.spawn; // NEW
childProcess.spawn = (...args) => { const child = originalSpawn(...args); ownedChildren.add(child); child.once('exit', () => ownedChildren.delete(child)); return child; }; syncBuiltinESMExports(); // NEW
const { app, dialog, session } = require('electron'); // NEW
const foregroundResources = foregroundPlanting ? require('./responsiveness-sources.cjs').resourceTracker() : null; // NEW
let testStartup = { openAtLogin: false }; app.getLoginItemSettings = () => ({ ...testStartup }); app.setLoginItemSettings = value => { testStartup = { ...testStartup, ...value }; }; // NEW: isolated garden creation must never change the user's OS startup registration.
const project = process.env.TRELLIS_RESPONSIVENESS_PROJECT || path.resolve(__dirname, '../..'); // CHANGE: frozen helpers retain the application resource root.
const responsiveness = process.argv.includes('--responsiveness') ? require('./small-diagram-responsiveness.cjs')({ project, app, session }) : null; // CHANGE: opt-in production timing matrix, separate from CPU profiling.
const output = path.join(project, '.test-artifacts/module-clusters'); // NEW
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-clusters-production-')); // NEW
for (const name of ['app-data', 'documents', 'session', 'user-data']) fs.mkdirSync(path.join(profile, name), { recursive: true }); // NEW
app.setPath('appData', path.join(profile, 'app-data')); app.setPath('documents', path.join(profile, 'documents')); // NEW
app.setPath('userData', path.join(profile, 'user-data')); app.setPath('sessionData', path.join(profile, 'session')); // NEW
if (!foregroundPlanting && !process.argv.includes('--saving-redesign')) { app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); } // CHANGE: foreground profiling retains normal application graphics.
if (process.argv.includes('--creation-regression') || process.argv.includes('--saving-redesign') || process.argv.includes('--fold-controls-regression') || process.argv.includes('--link-highlights-regression') || process.argv.includes('--scheduler-viewport-regression')) app.commandLine.appendSwitch('no-sandbox'); // CHANGE: isolated native regression profiles must also run where Windows cannot initialize Chromium's renderer sandbox.
if (process.argv.includes('--fold-controls-regression') || process.argv.includes('--link-highlights-regression') || process.argv.includes('--scheduler-viewport-regression')) app.commandLine.appendSwitch('disable-frame-rate-limit'); // CHANGE: hidden pointer scenarios need native animation frames.
if (!foregroundPlanting) { // NEW: preserve actual foreground frame pacing, occlusion, timers and GC defaults.
    app.commandLine.appendSwitch('disable-renderer-backgrounding'); // NEW
    app.commandLine.appendSwitch('disable-background-timer-throttling'); // NEW
    app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,IntensiveWakeUpThrottling'); // NEW
    app.commandLine.appendSwitch('js-flags', '--expose-gc'); // NEW
} // NEW
let win, stage = 'startup', closing = false, diagnosing = false; const rendererErrors = []; // NEW
app.on('browser-window-created', (_event, created) => { // NEW
    win = created; if (!foregroundPlanting) { if (process.argv.includes('--saving-redesign')) created.showInactive(); else created.hide(); created.webContents.setBackgroundThrottling(false); } // CHANGE: foreground windows retain production visibility and throttling.
    created.webContents.on('console-message', event => { // NEW
        if (event.level === 'error') { console.error('Renderer:', event.message, event.sourceId || '', event.lineNumber || ''); if (event.message?.includes('Uncaught')) rendererErrors.push(event.message); } // CHANGE: retain source locations for failed production fixtures.
        else if (event.message?.startsWith('CLUSTER_STAGE:')) console.log(event.message); // NEW
    }); // NEW
    created.webContents.on('render-process-gone', (_event, details) => { if (!closing) { void reportFailure(Error('Renderer exited: ' + JSON.stringify(details))); } }); // NEW
}); // NEW
const timeout = setTimeout(() => { void reportFailure(new Error('Production cluster validation timed out at ' + stage)); },
    foregroundPlanting ? 5400000 : process.argv.includes('--navigation-benchmark') ? 1200000 : 600000);
const stopWatcher = process.env.TRELLIS_FIXTURE_STOP_FILE ? setInterval(() => { if (fs.existsSync(process.env.TRELLIS_FIXTURE_STOP_FILE)) void reportFailure(new Error('Parent requested fixture shutdown at ' + stage)); }, 200) : null; // CHANGE: cooperative cleanup precedes an owned-tree fallback.
let profileTimer = null, profileBusy = false, profileNumber = 0; // NEW
async function until(check, label) { // NEW
    stage = label; console.log('PRODUCTION_STAGE:', label); // NEW
    const deadline = Date.now() + 90000; // NEW
    while (!await check()) { if (Date.now() > deadline) throw Error('Timed out: ' + label); await new Promise(resolve => setTimeout(resolve, 200)); } // NEW
} // NEW
function finish(code) { // NEW
    if (closing || (diagnosing && !code)) return; closing = true; clearTimeout(timeout); clearInterval(stopWatcher); // CHANGE
    clearInterval(profileTimer); // NEW
    const emergency = setTimeout(() => { for(const child of ownedChildren)if(child.exitCode==null)child.kill('SIGKILL');app.exit(code || 1); }, 60000); // CHANGE: allow the thirty-second coordinator handoff and bounded transport stop.
    const confirm = dialog.showMessageBoxSync; // NEW
    dialog.showMessageBoxSync = (...args) => args.at(-1)?.title === 'Confirm' ? 1 : confirm(...args); // NEW
    dialog.showMessageBox = async () => ({ response: 0 }); // CHANGE: choose Quit anyway only for this test-owned profile after the handoff attempt.
    app.once('will-quit', event => { event.preventDefault(); clearTimeout(emergency); const alive=[...ownedChildren].filter(child=>child.exitCode==null&&child.signalCode==null);console.log('PRODUCTION_CLEANUP:',JSON.stringify({code,ownedChildrenAlive:alive.length}));for(const child of alive)child.kill('SIGKILL');app.exit(alive.length?1:code); }); // CHANGE: never turn an unconfirmed owned transport into a green native test. // NEW
    app.quit(); // NEW
} // NEW
process.once('trellis-fixture-stop', reason => { void reportFailure(Error(reason)); });
process.on('SIGINT', () => finish(130)); process.on('SIGTERM', () => finish(143)); // NEW: interrupted profiling runs must release only their own subprocesses.
app.whenReady().then(async () => { // NEW
    if (process.env.TRELLIS_REDESIGN_SOURCE_ROOT) require('../../scripts/check-coordinator-qualification.cjs').verifyRuntime(project, process.env.TRELLIS_REDESIGN_SOURCE_ROOT); // NEW: qualification never measures a different checkout silently.
    if (process.argv.includes('--saving-redesign')) { // NEW: bounded transport timing excludes headers, bodies, and query strings.
        const originalFetch = globalThis.fetch; let samples = 0; // NEW
        globalThis.fetch = async function (url, options) { const started = performance.now(); try { return await originalFetch.apply(this, arguments); } catch (error) { if (samples++ < 32) console.log('CLUSTER_STAGE: local transport failure ' + JSON.stringify({ endpoint: new URL(url).pathname, elapsed: Math.round(performance.now() - started), reason: error.message })); throw error; } }; // NEW
    } // NEW
    session.defaultSession.webRequest.onBeforeRequest({ urls: foregroundPlanting ? ['http://*/*', 'https://*/*', 'file://*/*'] : ['http://*/*', 'https://*/*'] }, (details, callback) => { foregroundResources?.observe(details.url); callback({ cancel: /^https?:/.test(details.url) }); }); // CHANGE: hash actual foreground resources while retaining isolated external-network blocking.
    responsiveness?.install(); // CHANGE: install source comparisons and main-process observers before importing production services.
    const applicationRoot = replayRoot || project;
    const applicationEntry = responsiveness?.entry || path.join(applicationRoot, foregroundPlanting ? 'src/main/trellis-main.js' : 'src/main/electron.js'); // CHANGE: foreground captures enter through the packaged application's normal entry.
    await import(pathToFileURL(applicationEntry)); // CHANGE
    await until(async () => !!win, 'application window'); // NEW
    const run = script => win.webContents.executeJavaScript(script); // NEW
    await until(() => run('!!window.Draw?.loadPlugin && !!window.TrellisGardenHome').catch(() => false), 'plugin loader'); // NEW
    await run('Draw.loadPlugin(ui=>{window.smokeUi=ui;const loaded=ui.fileLoaded;ui.fileLoaded=function(){const result=loaded.apply(this,arguments);Promise.resolve(result).then(()=>{window.clusterInitialFileLoaded=true});return result;};});void 0;'); // CHANGE: registration must not wait for the authentication-gated editor callback.
    // Wait for the initial signed-out view before creating the fixture identity.
    // Returning from onboarding makes the gate read the completed profile.
    await until(() => run(`(() => {
        const action = label => [...document.querySelectorAll('.trellis-identity-gate button')].find(b => !b.disabled && b.textContent === label);
        if (!action('Back to log in')) action('Create identity')?.click();
        return !!action('Back to log in');
    })()`), 'onboarding return action');
    await run(`(async()=>{const catalog=await trellisGardenLibrary.cities();const created=await trellisIdentity.create({homeCityId:catalog.cities[0].cityId,username:'Cluster benchmark',password:'local-test-password',license:{version:'3',termsVersion: '3', declaration: 'ordinary',oathCompletedAt:new Date().toISOString(),name:'Cluster Test',signature:'Cluster Test',email:'test@example.test'}});await trellisIdentity.saveProfile({...created.session,profile:{displayName:'Cluster benchmark'}});[...document.querySelectorAll('.trellis-identity-gate button')].find(button=>button.textContent==='Back to log in').click();})()`);
    await until(() => run('!!window.smokeUi'), 'authenticated editor callback'); // CHANGE // NEW
    await until(() => run('!!window.clusterInitialFileLoaded && !smokeUi.openingFile'), 'initial file load'); // CHANGE: plugin installation precedes asynchronous startup; do not request a garden while the editor is busy.
    await run('smokeUi.hideDialog();'); // CHANGE: license acceptance is persisted by the identity service. // NEW
    stage='test identity';console.log('PRODUCTION_STAGE:',stage); // NEW
     // NEW
    if (responsiveness) { await responsiveness.run({ win, run, profile, until }); finish(0); return; } // CHANGE
    console.log('CLUSTER_STAGE: startup document', JSON.stringify(await run('({hasFile:!!smokeUi.getCurrentFile(),modified:!!smokeUi.getCurrentFile()?.isModified()})'))); // CHANGE
    await run('Promise.resolve(smokeUi.fileLoaded(null,true))'); // CHANGE: retire the disposable startup document through the real lifecycle before opening the benchmark.
    stage='test garden creation';console.log('PRODUCTION_STAGE:',stage); // NEW
    await run(`(async()=>{window.sample=await trellisGardenLibrary.create({fullImage:${JSON.stringify(fullImage)},name:'Cluster benchmark'});})()`); // NEW
    stage='test garden opening';console.log('PRODUCTION_STAGE:',stage); // NEW
    await run("window.clusterOpeningResult=null;TrellisGardenHome.openPath(smokeUi,sample.path).then(opened=>{window.clusterOpeningResult={ok:!!opened};},error=>{window.clusterOpeningResult={ok:false,error:error.message};});void 0;"); // CHANGE: keep the native request live while the harness polls its result.
    await until(() => run('window.clusterOpeningResult'), 'test garden opening'); // CHANGE: use the existing per-boundary readiness deadline, not an unbounded renderer Promise.
    const openingResult = await run('window.clusterOpeningResult'); if (!openingResult.ok) throw Error(openingResult.error || 'Fixture garden opening was refused.'); // CHANGE
    await until(() => run('!!smokeUi.editor.graph.__trellisModules?.clusters && !!smokeUi.getCurrentFile()'), 'opened test garden'); // NEW
    await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // NEW
    if (rendererErrors.length) throw Error('Production plugin startup failed: ' + rendererErrors.join('\n')); // NEW: a broken plugin set cannot provide an acceptance benchmark.
    if (process.argv.includes('--navigation-benchmark')) {
        await require('./navigation-benchmark.cjs')({ win, run, project, until });
        if (rendererErrors.length) throw Error(rendererErrors.join('\n'));
        finish(0);
        return;
    }
    if (foregroundPlanting) { await require('./planting-foreground-profile.cjs')({ app, win, run, project, profile, until, rendererErrors, resources: foregroundResources }); finish(0); return; } // CHANGE
    await run(` // NEW
        window.graph=smokeUi.editor.graph;window.clusters=graph.__trellisModules.clusters;window.undo=smokeUi.editor.undoManager; // NEW
        window.frames=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))); // NEW
        window.valueDocument=mxUtils.createXmlDocument(); // NEW
        window.value=attrs=>{const node=valueDocument.createElement('object');Object.entries(attrs).forEach(([key,text])=>node.setAttribute(key,String(text)));return node;}; // NEW
        window.write=(cell,attrs)=>{const node=cell.value.cloneNode(true);Object.entries(attrs).forEach(([key,text])=>node.setAttribute(key,String(text)));graph.model.setValue(cell,node);}; // NEW
        void 0; // NEW
    `); // NEW
    if (process.argv.includes('--saving-redesign')) { await require('./saving-redesign-production.cjs')({ run, win, project, profile, until }); if (process.env.TRELLIS_REDESIGN_SOURCE_ROOT) require('../../scripts/check-coordinator-qualification.cjs').verifyRuntime(project, process.env.TRELLIS_REDESIGN_SOURCE_ROOT); finish(0); return; } // CHANGE: incident copies are exercised only in the test-owned identity/profile.
    if (process.argv.includes('--history-audit')) { await require('./session-history-production.cjs')({ run, project, until }); finish(0); return; } // NEW: reuse authenticated private-project startup and owned shutdown.
    // Direct graph insertion is deliberately blocked in Aerial. These scenarios
    // exercise Diagram commands through the same view switch as a user.
    if (process.argv.includes('--creation-regression') || process.argv.includes('--link-highlights-regression')) {
        await run(`(async()=>{
            await Trellis.sharing.whenDocumentReady();
            await (${require('./diagram-view.cjs')})(graph);
            await frames();
        })()`);
    }
    if (process.argv.includes('--creation-regression')) { await require('./module-creation-production.cjs')({ run, win, project, until }); finish(0); return; } // CHANGE
    if (process.argv.includes('--link-highlights-regression')) { await require('./link-highlights-production.cjs')({ run, win }); finish(0); return; } // CHANGE: exercise the actual plugin set and native presentation redraw chain.
    if (process.argv.includes('--scheduler-viewport-regression')) { await require('./scheduler-viewport-production.cjs')({ run, win, until }); finish(0); return; } // CHANGE: retain draw.io's infinite-canvas normalization during scheduling.
    if (process.argv.includes('--fold-controls-regression')) { // CHANGE
        await run('(async()=>{await Trellis.sharing.whenDocumentReady();await Trellis.sharing.settleObjectEdits();return true})()'); // CHANGE
        const scenarios = require('./fold-controls-scenarios.cjs'); // CHANGE
        await run('window.ui=smokeUi;void 0'); // CHANGE
        if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3'); // CHANGE
        await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }); // CHANGE
        await scenarios.initialize(run); await run('(async()=>{await Trellis.sharing.settleObjectEdits();await frames()})()'); // CHANGE
        await scenarios.verifyVisualPurity(run); // CHANGE
        await scenarios.verifyFolding(win, run); await scenarios.verifyDragging(win, run); // CHANGE
        if (rendererErrors.length || (await run('failures')).length) throw Error('Production fold scenarios emitted renderer errors'); // CHANGE
        await run('new Promise((resolve,reject)=>smokeUi.getCurrentFile().save(false,resolve,reject))'); // CHANGE
        console.log('Full-production native folding and dragging passed'); finish(0); return; // CHANGE
    } // CHANGE
    await run(fs.readFileSync(path.join(__dirname, 'module-cluster-fixture.js'), 'utf8')); // NEW
    const count = Number(process.env.TRELLIS_CLUSTER_COUNT || 5); // CHANGE: representative projects contain a handful of gardens; community scale is measured separately.
    stage = 'production benchmark'; // NEW
    if(!win.webContents.debugger.isAttached())win.webContents.debugger.attach('1.3'); await win.webContents.debugger.sendCommand('Profiler.enable'); await win.webContents.debugger.sendCommand('Profiler.start'); // CHANGE: reuse the hidden fixture's existing Chromium focus session.
    profileTimer=setInterval(async()=>{ // NEW: retain bounded diagnostic evidence even if a production listener stalls validation.
        if(profileBusy||closing)return;profileBusy=true; // NEW
        try{const {profile}=await win.webContents.debugger.sendCommand('Profiler.stop');fs.mkdirSync(output,{recursive:true});fs.writeFileSync(path.join(output,'production-'+(++profileNumber)+'.cpuprofile'),JSON.stringify(profile));await win.webContents.debugger.sendCommand('Profiler.start');console.log('PRODUCTION_PROFILE:',profileNumber);}catch(error){console.error('Profile:',error.message);}finally{profileBusy=false;} // NEW
    },30000); // NEW
    const result = await run('benchmarkFixture(' + count + ',true,10)'); // NEW
    clearInterval(profileTimer);while(profileBusy)await new Promise(resolve=>setTimeout(resolve,50)); // NEW
    const { profile: cpuProfile } = await win.webContents.debugger.sendCommand('Profiler.stop'); // NEW
    fs.mkdirSync(output, { recursive: true }); fs.writeFileSync(path.join(output, 'production.cpuprofile'), JSON.stringify(cpuProfile)); // NEW
    stage = 'saving test garden'; // NEW
    const start = Date.now(); // NEW
    await run('new Promise((resolve,reject)=>smokeUi.getCurrentFile().save(false,resolve,reject))'); // NEW
    result.diskSaveMs = Date.now() - start; // NEW
    result.renderer = 'production application, software rendering, private profile'; // NEW
    fs.writeFileSync(path.join(output, 'production.json'), JSON.stringify(result, null, 2)); // NEW
    console.log('PRODUCTION_BENCHMARK:', JSON.stringify({ ...result, snapshot: { ...result.snapshot, rendered: result.snapshot.rendered.length } })); // NEW
    finish(0); // NEW
}).catch(reportFailure); // CHANGE

async function reportFailure(error) { // CHANGE: exceptions and deadlines share bounded diagnostics before native cleanup.
    if (closing || diagnosing) return; diagnosing = true; // CHANGE
    let state = { unavailable: true };
    let directory = process.env.TRELLIS_FIXTURE_LOG_DIR;
    try {
        if (!directory) {
            const root = path.join(project, '.test-artifacts/electron-runs');
            fs.mkdirSync(root, { recursive: true });
            directory = fs.mkdtempSync(path.join(root, 'module-clusters-'));
        }
        recordFailure(error, stage, { rendererErrors }, directory);
        state = await Promise.race([win?.webContents.executeJavaScript('(()=>{const sharing=window.Trellis?.sharing;const ui=window.smokeUi,file=ui?.getCurrentFile?.();return {modified:file?.isModified?.(),dialog:ui?.dialog?.container?.textContent?.slice(0,240),opening:ui?.__trellisGardenOpening,documentHidden:document.hidden,documentFocused:document.hasFocus(),openingStages:Array.from(document.querySelectorAll("[data-open-stage]")).map(node=>({stage:node.dataset.openStage,state:node.className})),userId:sharing?.context?.().userId,documentGeneration:sharing?.context?.().documentGeneration,infoAvailability:sharing?.getInfo?.()?.editingAvailability,statusAvailability:sharing?.getStatus?.()?.editingAvailability,saveStage:window.smokeUi?.getCurrentFile?.()?.__trellisSaveStage,status:window.smokeUi?.editor?.getStatus?.()}})()'), new Promise(resolve => setTimeout(() => resolve({ unavailable: true }), 2000))]); // CHANGE
    } catch { /* Keep the original exception if diagnostic collection fails. */ }
    try {
        const details = { stage, state, rendererErrors };
        save(directory, 'renderer.json', details);
        console.error(error?.stack || error);
        console.error('MODULE_CREATION_FAILURE_STATE:', JSON.stringify(details));
    } finally { finish(1); }
}
