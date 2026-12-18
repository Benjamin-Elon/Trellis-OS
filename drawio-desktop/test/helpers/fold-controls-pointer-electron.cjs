/** Real native editor, planting presentation, and Chromium input; only desktop services are omitted. */ // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const os = require('node:os'); // NEW
const path = require('node:path'); // NEW
const { app, BrowserWindow } = require('electron'); // NEW
const scenarios = require('./fold-controls-scenarios.cjs'); // CHANGE
const webapp = path.resolve(__dirname, '../../drawio/src/main/webapp'); // NEW
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-fold-controls-'))); // NEW
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // NEW
app.commandLine.appendSwitch('disable-frame-rate-limit'); // NEW: hidden native animation frames otherwise throttle to 1 Hz on this Windows renderer.
const watchdog = setTimeout(() => { console.error('Fold control fixture timed out'); app.exit(1); }, 100000); // NEW

/** Reuse the production App and file lifecycle without identity or project-service startup. */ // NEW
async function initialize(win) { // NEW
    const run = source => win.webContents.executeJavaScript(source, true); // NEW
    const load = name => run(fs.readFileSync(path.join(webapp, name), 'utf8') + '\n;void 0;'); // NEW
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<!doctype html><body class="geEditor" style="margin:0"></body>')); // NEW
    await run('window.mxLoadResources=false;window.mxLoadStylesheets=false;window.urlParams={embed:"1",offline:"1"};void 0'); // NEW
    for (const name of ['js/trellis-personal-preferences.js', 'js/app.min.js', 'js/trellis-local-view.js', 'js/trellis-settings.js']) await load(name); // NEW
    await run('mxResources.parse(' + JSON.stringify(fs.readFileSync(path.join(webapp, 'resources/dia.txt'), 'utf8')) + ');void 0'); // NEW
    const css = fs.readFileSync(path.join(webapp, 'mxgraph/css/common.css'), 'utf8') + '\n' + fs.readFileSync(path.join(webapp, 'styles/grapheditor.css'), 'utf8'); // NEW
    await run('const style=document.createElement("style");style.textContent=' + JSON.stringify(css) + ';document.head.appendChild(style);window.ui=new App();window.graph=ui.editor.graph;window.Draw={loadPlugin:callback=>callback(ui)};void 0'); // NEW
    const xml = '<mxfile><diagram id="fold-controls" name="Controls"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>'; // NEW
    await run('Promise.resolve(ui.fileLoaded(new LocalFile(ui,' + JSON.stringify(xml) + ',"Controls.drawio")))'); // NEW
    await run(require('./fixture-source.cjs').pluginRuntime());
    for (const name of ['Trellis_UI_Cleanup.js', 'Modules_Standalone.js', 'Deep_Click_Through.js', 'Trellis_Context_Menu.js', ...(process.argv.includes('--linker-first') ? ['Vertex_Linking_Standalone.js', 'Planting_Group.js'] : ['Planting_Group.js', 'Vertex_Linking_Standalone.js'])]) await load('plugins/garden_planner_plugins/' + name); // CHANGE: the default desktop linker also responds to selection during release.
    await load('plugins/garden_planner_plugins/Garden_Task_Manager.js'); // CHANGE: task replay must coexist with the planting and linking plugins.
    await scenarios.initialize(run); // CHANGE: share the identical fixture through production startup.
    win.webContents.debugger.attach('1.3'); // NEW
    await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }); // NEW
    await run('frames()'); // NEW
    return run; // NEW
} // NEW

/** A small graph-owned target lets lifecycle tests isolate refresh timing from native selection. */ // NEW
async function verifyBudgetLifecycle(run) { // NEW
    await run(` // NEW
        window.refreshCount=0;const localRefresh=graph.__trellisLocalView.refresh;graph.__trellisLocalView.refresh=function(){refreshCount++;return localRefresh.apply(this,arguments)}; // NEW
        window.surface=document.createElement('div');graph.container.append(surface);surface.addEventListener('pointerdown',event=>event.stopPropagation()); // NEW
        window.press=id=>surface.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerId:id,button:0})); // NEW
        window.release=(id,type='pointerup')=>window.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:id,button:0})); // NEW
        window.requestBudget=()=>graph.fireEvent(new mxEventObject('trellisClustersChanged')); // NEW
        window.resetCount=()=>{refreshCount=0};void 0; // NEW
    `); // NEW
    assert.ok(await run('resetCount();requestBudget();refreshCount') > 0, 'programmatic refresh must stay synchronous'); // NEW
    assert.equal(await run('resetCount();press(11);requestBudget();requestBudget();refreshCount'), 0); // NEW
    await run('turn()'); // NEW
    assert.equal(await run('refreshCount'), 0, 'held pointer flushed planting presentation'); // NEW
    assert.equal(await run('release(11);requestBudget();refreshCount'), 0, 'release must preserve the native click task'); // NEW
    await run('turn()'); // NEW
    assert.equal(await run('refreshCount'), 1, 'gesture notifications must coalesce'); // NEW
    await run('resetCount();press(12);requestBudget();release(12);press(13);turn()'); // NEW
    assert.equal(await run('refreshCount'), 0, 'a new gesture must retain the pending refresh'); // NEW
    await run('release(13);turn()'); // NEW
    assert.equal(await run('refreshCount'), 1); // NEW
    await run('resetCount();press(14);press(15);requestBudget();release(14);turn()'); // NEW
    assert.equal(await run('refreshCount'), 0, 'one remaining pointer must retain the refresh'); // NEW
    await run('release(15,"pointercancel");turn()'); // NEW
    assert.equal(await run('refreshCount'), 1); // NEW
    for (const end of ['window.dispatchEvent(new Event("blur"))', 'graph.fireEvent(new mxEventObject(mxEvent.ESCAPE))']) { // NEW
        await run(`resetCount();press(16);requestBudget();${end};turn()`); // NEW
        assert.equal(await run('refreshCount'), 1, 'cancelled gesture left refresh stuck'); // NEW
    } // NEW
    for (const event of ['ui.editor.fireEvent(new mxEventObject("fileLoaded"))', 'ui.fireEvent(new mxEventObject("pageSelected"))']) { // NEW
        await run(`press(17);requestBudget();release(17);${event};resetCount();turn()`); // NEW
        assert.equal(await run('refreshCount'), 0, 'old document refresh survived navigation'); // NEW
    } // NEW
    await run('surface.remove();void 0'); // NEW
} // NEW

app.whenReady().then(async () => { // NEW
    const win = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { sandbox: false, backgroundThrottling: false } }); // NEW
    win.webContents.on('console-message',event=>{if(event.level==='error')console.error('Renderer:',event.message)}); // CHANGE: retain native scenario failures.
    try { // NEW
        const run = await initialize(win); // NEW
        await scenarios.verifyVisualPurity(run); // CHANGE
        await scenarios.verifyFolding(win, run); // CHANGE // NEW
        console.log('FOLD_STAGE: budget lifecycle'); // NEW
        await verifyBudgetLifecycle(run); // NEW
        console.log('FOLD_STAGE: dragging'); // NEW
        await scenarios.verifyDragging(win, run); // CHANGE // NEW
        assert.deepEqual(await run('failures'), []); // NEW
        await run('press(20);requestBudget();release(20);graph.destroy();resetCount();turn()'); // NEW
        assert.equal(await run('refreshCount'), 0, 'destroyed graph retained a queued refresh'); // NEW
        console.log('Native fold gestures, budget lifecycle, and drag checks passed'); // NEW
    } finally { clearTimeout(watchdog); win.destroy(); } // NEW
    app.quit(); // NEW: let Chromium close its utility processes and inherited output pipes normally.
}).catch(error => { console.error(error.stack || error); clearTimeout(watchdog); app.exit(1); }); // NEW
