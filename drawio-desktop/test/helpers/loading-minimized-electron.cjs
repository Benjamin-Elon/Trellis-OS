/** Exercise shipped loading functions in a genuinely minimized, normally throttled editor renderer. */ // NEW
const { app, BrowserWindow, ipcMain } = require('electron'); // NEW
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict'); // NEW
const parser = require('@babel/parser'), traverse = require('@babel/traverse').default; // NEW
const profile = path.resolve(process.env.TRELLIS_LOADING_PROFILE || ''); // NEW
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // NEW: use the repository's Windows render harness without changing background scheduling.
if (path.dirname(profile) !== path.resolve(os.tmpdir()) || !path.basename(profile).startsWith('trellis-loading-')) throw Error('A disposable loading profile is required.'); // NEW
app.setPath('userData', profile); // NEW
ipcMain.on('trellisPreferenceSession', event => { event.returnValue = null; }); // NEW: the production preload's synchronous startup read must receive a disposable logged-out session.
const pause = ms => new Promise(resolve => setTimeout(resolve, ms)); // NEW
async function until(check) { const deadline = Date.now() + 10000; while (!await check()) { if (Date.now() > deadline) throw Error('Minimized loading did not finish.'); await pause(20); } } // NEW
function functions(file, names) { // NEW
    const source = fs.readFileSync(file, 'utf8'), found = []; traverse(parser.parse(source), { FunctionDeclaration(p) { if (names.includes(p.node.id?.name)) found.push(source.slice(p.node.start, p.node.end)); } }); // NEW
    assert.equal(found.length, names.length); return found.join('\n'); // NEW
} // NEW
app.whenReady().then(async () => { // NEW
    const { createLoadingController } = await import('../../src/main/trellis-loading.js'); // NEW
    const preload = path.join(profile, 'preload.cjs'); fs.copyFileSync(path.join(__dirname, '../../src/main/electron-preload.js'), preload); // NEW: execute the exact production CommonJS bytes outside the ESM package in this unsandboxed Windows fixture.
    const webapp = path.join(__dirname, '../../drawio/src/main/webapp'), win = new BrowserWindow({ show: true, width: 900, height: 700, webPreferences: { contextIsolation: true, sandbox: false, preload } }); // CHANGE: match the repository's native fixture sandbox while retaining production throttling.
    const contents = win.webContents, controller = createLoadingController({ window: win, onState: state => contents.send('trellisLoadingState', state) }); // NEW
    const evaluate = code => { let timer; return Promise.race([contents.executeJavaScript(code), new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Renderer response timed out: ' + code.slice(0, 90))), 5000); })]).finally(() => clearTimeout(timer)); }; // NEW
    contents.on('console-message', (_event, _level, message) => console.log('LOADING_RENDERER:', message)); contents.on('preload-error', (_event, filename, error) => console.error('LOADING_PRELOAD:', filename, error)); // NEW
    try { // NEW
        const html = path.join(profile, 'loading.html'); fs.writeFileSync(html, '<!doctype html><html><body><main>Minimized loading regression</main></body></html>'); // NEW
        await win.loadFile(html); await evaluate(fs.readFileSync(path.join(webapp, 'js/trellis-loading.js'), 'utf8') + '\ntrue'); // NEW
        await evaluate('TrellisLoading.startup.ready'); assert.equal((await evaluate('trellisLoading.request("state")')).supported, false); await evaluate('TrellisLoading.startup.finish()'); // NEW: reload against an older main process must not block startup.
        ipcMain.handle('trellisLoading', (event, input) => { if (event.sender !== contents || event.senderFrame !== contents.mainFrame) throw Error('Invalid loading sender.'); return controller.request(input); }); // NEW
        win.minimize(); await until(() => win.isMinimized()); assert.equal(contents.getBackgroundThrottling(), false); // NEW
        await win.loadFile(html); // CHANGE
        await evaluate(fs.readFileSync(path.join(webapp, 'js/trellis-loading.js'), 'utf8') + '\ntrue'); // NEW
        await evaluate('TrellisLoading.startup.ready'); assert.equal(win.isMinimized(), true); // NEW
        await evaluate('TrellisLoading.startup.finish()'); assert.equal(contents.getBackgroundThrottling(), true); // NEW
        win.restore(); await until(() => !win.isMinimized()); // NEW: reproduce the user's visible-to-minimized transition independently of minimized startup.
        win.minimize(); await until(() => win.isMinimized()); // NEW
        await evaluate('window.legacyDone=false;requestAnimationFrame(()=>setTimeout(()=>{legacyDone=true},0));true'); await pause(400); // NEW
        assert.equal(await evaluate('legacyDone'), false, 'baseline frame wait must actually stall while minimized'); // NEW
        win.restore(); await until(() => !win.isMinimized()); await until(() => evaluate('legacyDone')); // NEW
        const scheduler = functions(path.join(webapp, 'plugins/garden_planner_plugins/Garden_Scheduler_Dialog.js'), ['yieldSchedulerPaint', 'openSchedulerWithLoading', 'scheduleCropSuitabilityQueuePump']); // CHANGE
        const garden = functions(path.join(webapp, 'js/trellis-garden-home.js'), ['element', 'button', 'showFeedback', 'openingOperation']); // NEW
        await evaluate(`(() => { // NEW
            const root=window, schedulerOpenings=new WeakMap(), OPEN_CANCELED=Symbol('canceled'); let openSequence=0; // NEW
            const projectLoginKey=session=>JSON.stringify([session?.identityId,session?.generation]); // NEW
            const computePreparedCropSuitabilityWindows=async()=>{await new Promise(resolve=>setTimeout(resolve,10));return ['ready'];}, emitCropSuitabilityCacheUpdate=cache=>{if(!cache.pendingByKey.size)cache.resolve('suitability-ready');}; // NEW
            window.mxUtils={button(label,run){const button=document.createElement('button');button.textContent=label;button.onclick=run;return button;}}; // NEW
            ${scheduler}\n${garden}\n // NEW
            window.exerciseScheduler=()=>{const ui={showDialog(shell){this.shell=shell;document.body.append(shell);},hideDialog(){this.shell.remove();}};return openSchedulerWithLoading(ui,async()=>{await yieldSchedulerPaint();await new Promise(resolve=>setTimeout(resolve,10));return 'scheduler-ready';});}; // NEW
            window.exerciseSuitability=()=>new Promise(resolve=>{const queue=['a','b'].map(key=>({key,prepared:{contextKey:'test'}})), cache={queue,queueRunning:false,pendingByKey:new Map(queue.map(task=>[task.key,true])),windowsByKey:new Map(),errorsByKey:new Map(),resolve};scheduleCropSuitabilityQueuePump(cache);}); // NEW
            window.exerciseGarden=async()=>{const ui={dialog:null,editor:{graph:{}},getCurrentFile:()=>null};const operation=openingOperation(ui,{});try{await operation.ready;for(const stage of ['check','read','validate','open','prepare']){operation.stage(stage);await operation.paint();}return 'garden-ready';}finally{operation.dispose();}}; // NEW
        })();true`); // NEW
        const timings = {}; // NEW
        for (const [kind, expression] of [['scheduler', 'exerciseScheduler()'], ['garden', 'exerciseGarden()'], ['suitability', 'exerciseSuitability()'], ['generation', 'TrellisLoading.run("crop-generation",async()=>{for(let i=0;i<5;i++){await TrellisLoading.yieldForProgress();await new Promise(resolve=>setTimeout(resolve,10));}return "generation-ready";})']]) { // CHANGE
            for (const minimized of [false, true]) { // NEW
                if (minimized) win.minimize(); else win.restore(); await until(() => win.isMinimized() === minimized); // NEW
                const started = performance.now(); await evaluate(`window.loadingResult=null;(${expression}).then(value=>{window.loadingResult=value;},error=>{window.loadingResult='ERROR:'+error.message;});true`); // NEW
                await until(() => evaluate('window.loadingResult!==null')); const result = await evaluate('window.loadingResult'); // NEW
                assert.equal(result, kind + '-ready'); assert.equal(win.isMinimized(), minimized, 'loading must finish before restoring the window'); await until(() => contents.getBackgroundThrottling()); // NEW
                timings[kind + (minimized ? 'MinimizedMs' : 'VisibleMs')] = Math.round(performance.now() - started); // NEW
            } // NEW
        } // NEW
        assert.equal(controller.state().running, 0); console.log('TRELLIS_LOADING_NATIVE_OK:' + JSON.stringify({ legacyMainFallback: true, baselineStalled: true, ...timings })); // CHANGE
    } finally { controller.dispose(); ipcMain.removeHandler('trellisLoading'); win.destroy(); } // NEW
    app.quit(); // NEW
}).catch(error => { console.error(error.stack || error); app.exit(1); }); // NEW
