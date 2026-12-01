/** Real native editor, planting presentation, and Chromium input; only desktop services are omitted. */ // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const os = require('node:os'); // NEW
const path = require('node:path'); // NEW
const { app, BrowserWindow } = require('electron'); // NEW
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
    for (const name of ['Trellis_UI_Cleanup.js', 'Modules_Standalone.js', 'Deep_Click_Through.js', 'Planting_Group.js']) await load('plugins/garden_planner_plugins/' + name); // NEW
    await run(` // NEW
        window.failures=[];addEventListener('error',event=>failures.push(event.message)); // NEW
        window.frames=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))); // NEW
        window.turn=()=>new Promise(resolve=>setTimeout(resolve,0)); // NEW
        window.moduleCell=graph.__trellisModules.createModuleAtPoint({x:150,y:150},'regular'); // NEW
        window.sibling=graph.__trellisModules.createModuleAtPoint({x:600,y:150},'regular'); // NEW
        window.nested=graph.insertVertex(moduleCell,'nested','Nested',40,60,120,80,'collapsible=1;'); // NEW
        graph.insertVertex(nested,'nested-child','Content',10,30,40,20); // NEW
        window.ordinary=graph.insertVertex(null,'ordinary','Ordinary',100,500,80,40); // NEW
        window.foldCalls=[];const fold=graph.foldCells;graph.foldCells=function(collapse,recurse,cells){foldCalls.push({collapse,ids:cells?.map(cell=>cell.id)});return fold.apply(this,arguments)}; // NEW
        window.foldPoint=cell=>{ // NEW
            const control=graph.view.getState(cell).control,node=control.innerNode||control.node,image=node.querySelector('image')||node; // NEW
            window.releaseImageConnected=null;node.addEventListener('pointerup',()=>{releaseImageConnected=image.isConnected},{once:true}); // NEW
            const rect=image.getBoundingClientRect(),x=rect.left+rect.width/2,y=rect.top+rect.height/2,hit=document.elementFromPoint(x,y);return {x,y,hit:hit?.tagName,controlHit:node.contains(hit)}; // NEW
        }; // NEW
        void 0; // NEW
    `); // NEW
    win.webContents.debugger.attach('1.3'); // NEW
    await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }); // NEW
    await run('frames()'); // NEW
    return run; // NEW
} // NEW

/** Chromium emits the native click; the test never calls a fold click handler directly. */ // NEW
async function clickFold(win, run, cell, selection, expectedIds) { // NEW
    console.log('FOLD_STAGE:', cell, selection); // NEW: identify the failing native activation without recording document contents.
    await run(`graph.setSelectionCells(${selection});graph.scrollCellToVisible(${cell});frames()`); // NEW
    await run(`{const state=graph.view.getState(${cell}),node=state.control.innerNode||state.control.node,rect=node.getBoundingClientRect(),host=graph.container.getBoundingClientRect();graph.container.scrollLeft+=rect.left-host.left-80;graph.container.scrollTop+=rect.top-host.top-80}frames()`); // NEW: keep the external control inside the viewport at every tested zoom.
    const before = await run(`foldCalls.length=0;({collapsed:graph.isCellCollapsed(${cell}),point:foldPoint(${cell})})`); // NEW
    assert.equal(before.point.controlHit, true, 'fold control is obscured: ' + JSON.stringify(before.point)); // NEW
    const point = { x: before.point.x, y: before.point.y }; // NEW
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 }); // NEW
    await run('turn()'); // NEW: a held pointer must not permit a pending refresh to repaint the target.
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 }); // NEW
    const result = await run(`({connected:releaseImageConnected,collapsed:graph.isCellCollapsed(${cell}),calls:foldCalls.slice()})`); // NEW
    assert.equal(result.connected, true, 'fold image was replaced during pointerup before click'); // NEW
    assert.equal(result.collapsed, !before.collapsed, 'native click did not toggle folding'); // NEW
    assert.equal(result.calls.length, 1, 'one activation must issue exactly one fold command'); // NEW
    assert.deepEqual(result.calls[0].ids, await run(expectedIds)); // NEW
    await run('turn().then(frames)'); // NEW
} // NEW

/** Repeated, nested and batched activation must retain native selection and zoom behavior. */ // NEW
async function verifyFolding(win, run) { // NEW
    await clickFold(win, run, 'moduleCell', '[moduleCell]', '[moduleCell.id]'); // NEW
    await clickFold(win, run, 'moduleCell', '[ordinary]', '[moduleCell.id]'); // NEW
    await clickFold(win, run, 'nested', '[nested]', '[nested.id]'); // NEW
    await clickFold(win, run, 'nested', '[nested]', '[nested.id]'); // NEW
    for (const scale of [0.5, 1.5]) { // NEW
        await run(`graph.view.setScale(${scale});frames()`); // NEW
        await clickFold(win, run, 'moduleCell', '[moduleCell,sibling]', '[moduleCell.id,sibling.id]'); // NEW
        assert.equal(await run('moduleCell.collapsed===sibling.collapsed'), true); // NEW
    } // NEW
    await run('graph.view.setScale(1);graph.foldCells(false,false,[moduleCell,sibling]);frames()'); // NEW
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

/** Body, header and explicit-handle drags retain their normal movement behavior. */ // NEW
async function verifyDragging(win, run) { // NEW
    await run(` // NEW
        window.dragSnapshot=kind=>{ // NEW
            const cell=kind==='ordinary'?ordinary:moduleCell,state=graph.view.getState(cell),host=graph.container.getBoundingClientRect(); // NEW
            let point={x:host.left+state.x+state.width/2-graph.container.scrollLeft,y:host.top+state.y+(kind==='ordinary'?state.height/2:10)-graph.container.scrollTop}; // NEW
            if(kind==='handle'){ // NEW
                const rect=document.querySelector('[data-trellis-workspace-drag-handle="1"]').getBoundingClientRect(); // NEW
                point={x:rect.left+rect.width/2,y:rect.top+rect.height/2}; // NEW
            } // NEW
            return {x:cell.geometry.x,y:cell.geometry.y,collapsed:cell.collapsed,point}; // NEW
        };void 0; // NEW
    `); // NEW
    for (const kind of ['ordinary', 'header', 'handle']) { // NEW
        await run(`graph.setSelectionCell(${kind === 'ordinary' ? 'ordinary' : 'moduleCell'});graph.scrollCellToVisible(graph.getSelectionCell());frames()`); // NEW
        const before = await run(`dragSnapshot(${JSON.stringify(kind)})`); // NEW
        await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', ...before.point, button: 'left', clickCount: 1 }); // NEW
        await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x: before.point.x + 60, y: before.point.y + 40, button: 'left', buttons: 1 }); // NEW
        await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', x: before.point.x + 60, y: before.point.y + 40, button: 'left', clickCount: 1 }); // NEW
        await run('turn().then(frames)'); // NEW
        const after = await run(`(()=>{const cell=${kind === 'ordinary' ? 'ordinary' : 'moduleCell'};return {x:cell.geometry.x,y:cell.geometry.y,collapsed:cell.collapsed}})()`); // NEW
        assert.ok(after.x !== before.x || after.y !== before.y, kind + ' drag did not move'); // NEW
        assert.equal(after.collapsed, before.collapsed, kind + ' drag changed folding'); // NEW
    } // NEW
} // NEW

app.whenReady().then(async () => { // NEW
    const win = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { sandbox: false, backgroundThrottling: false } }); // NEW
    try { // NEW
        const run = await initialize(win); // NEW
        await verifyFolding(win, run); // NEW
        console.log('FOLD_STAGE: budget lifecycle'); // NEW
        await verifyBudgetLifecycle(run); // NEW
        console.log('FOLD_STAGE: dragging'); // NEW
        await verifyDragging(win, run); // NEW
        assert.deepEqual(await run('failures'), []); // NEW
        await run('press(20);requestBudget();release(20);graph.destroy();resetCount();turn()'); // NEW
        assert.equal(await run('refreshCount'), 0, 'destroyed graph retained a queued refresh'); // NEW
        console.log('Native fold gestures, budget lifecycle, and drag checks passed'); // NEW
    } finally { clearTimeout(watchdog); win.destroy(); } // NEW
    app.quit(); // NEW: let Chromium close its utility processes and inherited output pipes normally.
}).catch(error => { console.error(error.stack || error); clearTimeout(watchdog); app.exit(1); }); // NEW
