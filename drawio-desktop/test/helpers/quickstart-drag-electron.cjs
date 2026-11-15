/** Real mxGraph, Quickstart, and native input; only application-shell services are stubbed. */ // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const os = require('node:os'); // NEW
const path = require('node:path'); // NEW
const { pathToFileURL } = require('node:url'); // NEW
const { app, BrowserWindow } = require('electron'); // NEW
const webapp = path.resolve(__dirname, '../../drawio/src/main/webapp'); // NEW
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-quickstart-drag-')); // NEW
app.setPath('userData', profile); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // NEW

/** Exercise real shared handles created after Quickstart, including occupied-bed move units. */ // NEW
async function verifyWorkspaceHandleLayering(win, run, settle, mouse) { // NEW
    win.setSize(1100, 850); await settle(); // NEW
    await run('graph.isSpecialColor=()=>false;graph.getCompositeParent=cell=>cell;graph.setGridEnabled(false);void 0'); // NEW: supply draw.io shell helpers and measure native movement without grid snapping.
    for (const name of ['Bed_Succession_Navigator.js', 'Deep_Click_Through.js']) { // NEW
        await run(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins', name), 'utf8')); // NEW
    } // NEW
    await run(` // NEW
        /** Position the selected cell's real handle over a Quickstart control without restyling it. */ // NEW
        window.alignWorkspaceHandle=point=>{ // NEW
            const policy=graph.__trellisWorkspaceDragPolicy; // NEW
            policy.setHoveredCellForTests(null);policy.refreshHandles(); // NEW
            const handle=graph.container.querySelector('[data-trellis-workspace-drag-handle="1"]'),box=handle.getBoundingClientRect(); // NEW
            graph.moveCells(policy.getHandleDragCellsForTests(workspaceCell),point.x-(box.left+box.width/2),point.y-(box.top+box.height/2)); // NEW
            graph.view.validate();policy.refreshHandles(); // NEW
            const placed=handle.getBoundingClientRect(); // NEW
            if(point.x<placed.left||point.x>=placed.right||point.y<placed.top||point.y>=placed.bottom)throw new Error('Workspace handle must overlap the Quickstart control'); // NEW
        }; // NEW
        void 0; // NEW
    `); // NEW
    for (const kind of ['module', 'occupied bed']) { // NEW
        console.log('Quickstart native stage: overlapping ' + kind + ' handle'); // NEW
        await run(` // NEW
            if(${JSON.stringify(kind)}==='occupied bed'){ // NEW
                const gardenGeometry=garden.geometry.clone();gardenGeometry.width=800;gardenGeometry.height=700;graph.model.setGeometry(garden,gardenGeometry); // NEW: leave room to align the occupied bed without parent-boundary clamping.
                const bedValue=mxUtils.createXmlDocument().createElement('object');bedValue.setAttribute('garden_bed','1'); // NEW
                window.bed=graph.insertVertex(garden,'layer-bed',bedValue,40,40,120,100); // NEW
                const cropValue=mxUtils.createXmlDocument().createElement('object');cropValue.setAttribute('tiler_group','1'); // NEW
                window.crop=graph.insertVertex(garden,'layer-crop',cropValue,55,55,60,50); // NEW
            } // NEW
            window.workspaceCell=${kind === 'module' ? 'garden' : 'bed'}; // NEW
            graph.__trellisWorkspaceDragPolicy.setHoveredCellForTests(null);graph.setSelectionCell(workspaceCell); // NEW
            graph.view.validate();graph.__trellisWorkspaceDragPolicy.refreshHandles(); // NEW
            void 0; // NEW
        `); await settle(); // NEW
        if (kind === 'occupied bed') { // NEW
            assert.deepEqual(await run('graph.__trellisBedSuccessionNavigator.resolveOccupiedBedMoveUnit(bed).cells.map(cell=>cell.id)'), ['layer-bed', 'layer-crop']); // NEW
        } // NEW
        const collapse = await run(`(()=>{const box=document.querySelector('[aria-controls=trellis-quickstart-body]').getBoundingClientRect();return {x:Math.round(box.left+box.width/2),y:Math.round(box.top+box.height/2)}})()`); // NEW
        await run(`alignWorkspaceHandle(${JSON.stringify(collapse)});void 0`); await settle(); // NEW
        const clickBefore = await run('snapshot()'); // NEW
        assert.equal(await run(`document.elementFromPoint(${collapse.x},${collapse.y})===document.querySelector('[aria-controls=trellis-quickstart-body]')`), true, kind + ': Quickstart button must cover the handle'); // NEW
        for (const collapsed of [true, false]) { // NEW
            mouse('mouseDown', collapse.x, collapse.y);mouse('mouseUp', collapse.x, collapse.y);await settle(); // NEW
            assert.equal(await run('graph.__trellisQuickstart.getState().preferences.collapsed'), collapsed); // NEW
            const clicked = await run('snapshot()'); // NEW
            assert.equal(clicked.xml, clickBefore.xml, kind + ': Quickstart clicks must preserve graph contents'); // NEW
            assert.deepEqual(clicked.selection, clickBefore.selection); // NEW
        } // NEW
        const grip = (await run('snapshot()')).grip; // NEW
        await run(`alignWorkspaceHandle(${JSON.stringify(grip)});void 0`); await settle(); // NEW
        const dragBefore = await run('snapshot()'); // NEW
        const originalHandle = await run(` // NEW
            window.originalWorkspaceHandle=graph.container.querySelector('[data-trellis-workspace-drag-handle="1"]'); // NEW
            getComputedStyle(originalWorkspaceHandle).zIndex; // NEW
        `); // NEW
        assert.equal(originalHandle, '10020'); // NEW
        await run('graph.clearSelection();graph.__trellisWorkspaceDragPolicy.refreshHandles();graph.setSelectionCell(workspaceCell);graph.__trellisWorkspaceDragPolicy.refreshHandles();void 0'); await settle(); // NEW
        assert.equal(await run('originalWorkspaceHandle.isConnected'), false, kind + ': selection must recreate the handle'); // NEW
        assert.equal(await run(`document.elementFromPoint(${grip.x},${grip.y})===document.querySelector('[data-trellis-quickstart-drag-handle]')`), true, kind + ': recreated handle must stay below Quickstart'); // NEW
        mouse('mouseDown', grip.x, grip.y);await settle(); // NEW
        mouse('mouseMove', grip.x + 60, grip.y + 45);await settle(); // NEW
        mouse('mouseUp', grip.x + 60, grip.y + 45);await settle(); // NEW
        const dragged = await run('snapshot()'); // NEW
        assert.equal(dragged.x, dragBefore.x + 60);assert.equal(dragged.y, dragBefore.y + 45); // NEW
        assert.equal(dragged.xml, dragBefore.xml, kind + ': Quickstart dragging must preserve graph contents'); // NEW
        assert.deepEqual(dragged.selection, dragBefore.selection); // NEW
        assert.equal(await run(`document.elementFromPoint(${grip.x},${grip.y}).closest('[data-trellis-workspace-drag-handle="1"]')===graph.container.querySelector('[data-trellis-workspace-drag-handle="1"]')`), true, kind + ': uncovered handle must receive native input'); // NEW
        const moveBefore = await run('graph.__trellisWorkspaceDragPolicy.getHandleDragCellsForTests(workspaceCell).map(cell=>({id:cell.id,x:cell.geometry.x,y:cell.geometry.y}))'); // NEW
        mouse('mouseDown', grip.x, grip.y);await settle(); // NEW
        mouse('mouseMove', grip.x - 30, grip.y + 20);await settle(); // NEW
        mouse('mouseUp', grip.x - 30, grip.y + 20);await settle(); // NEW
        const moveAfter = await run('graph.__trellisWorkspaceDragPolicy.getHandleDragCellsForTests(workspaceCell).map(cell=>({id:cell.id,x:cell.geometry.x,y:cell.geometry.y}))'); // NEW
        assert.deepEqual(moveAfter, moveBefore.map(cell=>({id:cell.id,x:cell.x-30,y:cell.y+20})), kind + ': uncovered handle must move its complete unit'); // NEW
        assert.equal(await run('!!graph.__trellisWorkspaceHandleDragActive'), false); // NEW
    } // NEW
    assert.deepEqual(await run('errors'), []); // NEW
} // NEW

/** Send native input to the existing control while an observed change refreshes the guide. */ // NEW
async function verifyRefreshInput(win, run, mouse) { // CHANGE
    const settleTimers = () => run('new Promise(resolve=>setTimeout(resolve,75))'); // NEW: an open native popup can pause animation frames.
    const input = async (keyCode, modifiers = []) => { // CHANGE
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); // CHANGE
        win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); // CHANGE
        await settleTimers(); // CHANGE
    }; // NEW
    const refresh = "graph.container.style.opacity=graph.container.style.opacity==='0.99'?'1':'0.99'"; // NEW
    const control = key => JSON.stringify('.trellis-quickstart-card [data-quickstart-focus="' + key + '"]'); // NEW
    async function press(key) { // NEW
        const point = await run(`(()=>{ // NEW
            window.pressedControl=document.querySelector(${control(key)}); // NEW
            const box=pressedControl.getBoundingClientRect(),x=Math.round(box.left+box.width/2),y=Math.round(box.top+box.height/2); // NEW
            return {x,y,hit:document.elementFromPoint(x,y)?.closest('button,select')===pressedControl}; // NEW
        })()`); // NEW
        assert.equal(point.hit, true, key + ' must receive the press'); // NEW
        mouse('mouseDown', point.x, point.y); await settleTimers(); // CHANGE
        return point; // NEW
    } // NEW
    async function clickThroughRefresh(key, mutation = refresh) { // NEW
        const { x, y } = await press(key); // NEW
        await run("window.nativeClicks=0;pressedControl.addEventListener('click',event=>{if(event.isTrusted)nativeClicks++;},{once:true});" + mutation + ';void 0'); await settleTimers(); // CHANGE
        const release = await run(`({connected:pressedControl.isConnected,hit:document.elementFromPoint(${x},${y})?.closest('button,select')===pressedControl})`); // NEW
        mouse('mouseUp', x, y); await settleTimers(); // CHANGE
        const clicks = await run('nativeClicks'); // NEW
        assert.deepEqual({ ...release, clicks }, { connected: true, hit: true, clicks: 1 }, key + ' must receive the original click through refresh'); // CHANGE
    } // NEW
    async function selectThroughRefresh(label) { // CHANGE
        console.log('Quickstart native dropdown: ' + label); // NEW
        const { x, y } = await press('select:' + label); // NEW
        mouse('mouseUp', x, y); await settleTimers(); // CHANGE
        assert.equal(await run("document.activeElement===pressedControl&&pressedControl.matches(':open')"), true, label + ' opens from native input'); // CHANGE
        await run("window.originalOption=pressedControl.options[1];window.selectionChanges=0;pressedControl.addEventListener('change',()=>selectionChanges++);" + refresh + ';void 0'); // NEW
        await settleTimers(); // CHANGE
        assert.equal(await run("pressedControl.isConnected&&document.activeElement===pressedControl&&pressedControl.options[1]===originalOption&&pressedControl.matches(':open')"), true, label + ' must keep its native popup open through refresh'); // CHANGE
        await input('Down'); await input('Enter'); // NEW
        assert.equal(await run("selectionChanges===1&&!pressedControl.matches(':open')"), true, label + ' commits one item from its open popup'); // CHANGE
        await input('Down', ['alt']); // CHANGE: open the native picker with the Windows keyboard shortcut.
        assert.equal(await run("pressedControl.matches(':open')"), true, label + ' opens from the keyboard'); // NEW
        await input('Escape'); // NEW
        assert.equal(await run("selectionChanges===1&&!pressedControl.matches(':open')"), true, label + ' Escape closes the popup without another change'); // CHANGE
    } // NEW
    async function collapseAndExpand() { // NEW
        for (const collapsed of [true, false]) { // NEW
            await clickThroughRefresh('button:Collapse'); // NEW: Expand uses the same header button.
            assert.equal(await run('graph.__trellisQuickstart.getState().preferences.collapsed'), collapsed); // NEW
        } // NEW
    } // NEW
    async function closeGuide() { // NEW
        await clickThroughRefresh('button:Close'); // NEW
        assert.equal(await run("document.querySelector('.trellis-quickstart-card')===null"), true); // NEW
    } // NEW

    const before = await run('snapshot()'); // NEW
    console.log('Quickstart native refresh: startup offer'); // NEW
    await collapseAndExpand(); // NEW
    await closeGuide(); // NEW
    await run("ui.editor.fireEvent(new mxEventObject('fileLoaded'))"); await settleTimers(); // NEW
    await clickThroughRefresh('button:Start / Resume'); // NEW
    assert.equal(await run('graph.__trellisQuickstart.getState().active'), true); // NEW
    await selectThroughRefresh('Journey'); // CHANGE
    assert.equal(await run('graph.__trellisQuickstart.getState().preferences.journey'), 'invitee'); // NEW
    await input('Up'); // NEW
    assert.equal(await run('graph.__trellisQuickstart.getState().preferences.journey'), 'creator'); // NEW
    console.log('Quickstart native refresh: canvas actions'); // NEW
    await clickThroughRefresh('plan'); // NEW
    assert.equal(await run('graph.__trellisQuickstart.getState().progress.stage'), 'plan'); // NEW
    await collapseAndExpand(); // CHANGE
    await closeGuide(); // NEW
    await run('graph.__trellisQuickstart.show()'); await settleTimers(); // NEW
    await run(` // NEW
        window.planDialog=document.createElement('section');planDialog.dataset.quickstartSurface='plan'; // NEW
        planDialog.style.cssText='position:fixed;left:350px;top:70px;width:360px;height:450px;z-index:2000000000;background:white'; // NEW
        graph.__trellisQuickstart.getState().preferences.workflowPositions.plan={x:-334,y:16}; // NEW
        document.body.appendChild(planDialog);ui.dialog={container:planDialog};void 0; // NEW
    `); await settleTimers(); // CHANGE
    await selectThroughRefresh('Planning for'); // CHANGE
    assert.equal(await run('graph.__trellisQuickstart.getState().progress.demand'), 'sales'); // NEW
    await clickThroughRefresh('button:Next', "planDialog.dataset.quickstartCrop='new-crop'"); // NEW
    assert.equal(await run('graph.__trellisQuickstart.getState().progress.positions.planGroup'), 'growing'); // NEW
    await collapseAndExpand(); // CHANGE
    const after = await run('snapshot()'); // NEW
    assert.equal(after.xml, before.xml); assert.deepEqual(after.selection, before.selection); // NEW
    await closeGuide(); // CHANGE
    assert.deepEqual(await run('errors'), []); // NEW
} // NEW

app.whenReady().then(async () => { // NEW
    const win = new BrowserWindow({ show: false, width: 1100, height: 850, webPreferences: { sandbox: false, backgroundThrottling: false } }); // NEW
    win.webContents.on('console-message', event => { if (event.level === 'error') console.error('Quickstart renderer: ' + event.message); }); // NEW: expose failures in the real workspace plugins.
    const run = expression => win.webContents.executeJavaScript('try {\n' + expression + '\n} catch(error) { console.error(error.stack); throw error; }'); // CHANGE: preserve renderer diagnostics for native regression failures.
    const settle = () => run('new Promise(resolve=>setTimeout(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve)),50))'); // NEW
    const mouse = (type, x, y) => win.webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 }); // NEW
    try { // NEW
        const host = path.join(profile, 'host.html'); // NEW
        fs.writeFileSync(host, '<!doctype html><body style="margin:0"><div id="graph" style="position:absolute;inset:0;overflow:hidden"></div><button data-trellis-quickstart="add-bed" style="position:absolute;right:20px;top:20px">Add Garden Bed</button></body>'); // NEW
        await win.loadFile(host); // NEW
        await run('window.mxLoadResources=false;window.mxLoadStylesheets=false;'); // NEW
        await run(fs.readFileSync(path.join(webapp, 'mxgraph/mxClient.js'), 'utf8')); // NEW
        await run('window.Editor={};' + fs.readFileSync(path.join(webapp, 'js/grapheditor/Editor.js'), 'utf8').match(/Editor\.moveImage = '[^']+';/)[0]); // NEW
        await run(`
            window.graph=new mxGraph(document.getElementById('graph'));
            const value=mxUtils.createXmlDocument().createElement('object');
            for(const [key,val] of Object.entries({garden_module:'1',garden_name:'Native garden',city_id:'1',unit_system:'metric',default_bed_width_cm:'80',default_bed_length_cm:'300'}))value.setAttribute(key,val);
            window.garden=graph.insertVertex(graph.getDefaultParent(),'garden',value,500,100,300,300);graph.setSelectionCell(garden);
            graph.__trellisUsers={getCurrentUser:()=>({id:'native',portableIdentityId:'native'}),isLoggedIn:()=>true,canEditCell:()=>true};
            window.ui=Object.assign(new mxEventSource(),{editor:Object.assign(new mxEventSource(),{graph}),getCurrentFile:()=>({getTitle:()=> 'Native test'}),actions:{addAction:()=>({})},menus:{get:()=>null}});
            window.Draw={loadPlugin:fn=>fn(ui)};window.errors=[];window.addEventListener('error',event=>errors.push(event.message));
            window.snapshot=()=>{const card=document.querySelector('.trellis-quickstart-card'),box=card.getBoundingClientRect(),handle=card.querySelector('[data-trellis-quickstart-drag-handle]').getBoundingClientRect();return {x:box.left,y:box.top,right:box.right,bottom:box.bottom,width:innerWidth,height:innerHeight,grip:{x:Math.round(handle.left+handle.width/2),y:Math.round(handle.top+handle.height/2)},xml:mxUtils.getXml(new mxCodec().encode(graph.model)),selection:graph.getSelectionCells().map(cell=>cell.id),saved:graph.__trellisQuickstart.getState().preferences.position}};
            void 0;
        `); // NEW
        await run('window.TrellisNarrationAssetBase=' + JSON.stringify(pathToFileURL(path.join(webapp, 'audio/narration/')).href)); // NEW
        for (const name of ['js/trellis-narration-catalog.js', 'audio/narration/manifest.js', 'js/trellis-narration.js']) await run(fs.readFileSync(path.join(webapp, name), 'utf8')); // NEW
        await run(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Garden_Quickstart.js'), 'utf8')); // NEW
        await run('window.__surfacePluginLoader=Draw.loadPlugin;Draw.loadPlugin=()=>{};' + fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8') + ';Draw.loadPlugin=window.__surfacePluginLoader;delete window.__surfacePluginLoader;void 0;'); // NEW: exercise shared surfaces during native interaction checks.
        if (!process.argv.includes('--refresh-input')) await run('graph.__trellisQuickstart.show()'); // CHANGE: the input regression starts on the actual offer.
        await settle(); // CHANGE
        if (process.argv.includes('--workspace-layering')) { // NEW: isolate pointer layering from independent narration and workflow checks.
            await verifyWorkspaceHandleLayering(win, run, settle, mouse); // NEW
            console.log('Native workspace handle layering checks passed'); // NEW
        } else if (process.argv.includes('--refresh-input')) { // NEW
            await verifyRefreshInput(win, run, mouse); // CHANGE
            console.log('Native Quickstart refresh input checks passed'); // NEW
        } else { // NEW
        console.log('Quickstart native stage: canvas input'); // CHANGE
        const before = await run('snapshot()'); // NEW
        await run(` // CHANGE: prepend overlapping controls so hit-testing depends on layers rather than DOM order.
            window.layerProbe=document.createElement('button'); // CHANGE
            layerProbe.style.cssText='position:fixed;left:${before.x}px;top:${before.y}px;width:310px;height:80px;z-index:10030'; // CHANGE
            window.probeClicks=0;layerProbe.onclick=()=>probeClicks++;document.body.prepend(layerProbe); // CHANGE
        `); await settle(); // CHANGE
        assert.equal(await run(`document.elementFromPoint(${before.grip.x},${before.grip.y})===layerProbe`), true); // CHANGE
        mouse('mouseDown', before.grip.x, before.grip.y); mouse('mouseUp', before.grip.x, before.grip.y); await settle(); // CHANGE
        assert.equal(await run('probeClicks'), 1); // CHANGE
        await run("layerProbe.style.zIndex='2000000000'"); await settle(); // CHANGE: modal backdrops also cover the floating card.
        assert.equal(await run(`document.elementFromPoint(${before.grip.x},${before.grip.y})===layerProbe`), true); // CHANGE
        await run('layerProbe.remove()'); await settle(); // CHANGE
        mouse('mouseDown', before.grip.x, before.grip.y); await settle(); // NEW
        mouse('mouseMove', before.grip.x + 60, before.grip.y + 45); await run('graph.__trellisQuickstart.refresh()'); await settle(); // NEW
        mouse('mouseUp', before.grip.x + 60, before.grip.y + 45); await settle(); // NEW
        const after = await run('snapshot()'); // NEW
        assert.equal(after.x, before.x + 60); assert.equal(after.y, before.y + 45); // NEW
        assert.equal(after.xml, before.xml); assert.deepEqual(after.selection, before.selection); assert.deepEqual(after.saved, { x: after.x, y: after.y }); // NEW
        await run('graph.__trellisQuickstart.refresh()'); await settle(); assert.equal((await run('snapshot()')).x, after.x); // NEW

        mouse('mouseDown', after.grip.x, after.grip.y); mouse('mouseMove', after.grip.x + 40, after.grip.y + 30); await settle(); // NEW
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await settle(); // NEW
        mouse('mouseUp', after.grip.x + 40, after.grip.y + 30); await settle(); // NEW
        const cancelled = await run('snapshot()'); assert.equal(cancelled.x, after.x); assert.equal(cancelled.y, after.y); // NEW
        await run("document.querySelector('[data-trellis-quickstart-drag-handle]').focus()"); // NEW
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Right' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Right' }); await settle(); // NEW
        assert.equal((await run('snapshot()')).x, after.x + 16); // NEW
        console.log('Quickstart native stage: transformed dialog input'); // CHANGE

        await run(` // CHANGE: use a positioned workflow and a local overlay like Year Planner's pickers.
            window.modal=document.createElement('div');modal.dataset.quickstartSurface='plan'; // CHANGE
            modal.style.cssText='position:fixed;left:320px;top:320px;transform:translate(-50%,-50%);overflow:hidden;width:600px;height:600px;z-index:2000000000;background:white'; // CHANGE
            document.body.appendChild(modal);ui.dialog={container:modal};graph.__trellisQuickstart.refresh(); // CHANGE
        `); await settle(); // CHANGE
        assert.equal(await run("document.querySelector('[data-trellis-quickstart-drag-handle]').hidden"), false); // CHANGE
        const companion = await run('snapshot()'); // CHANGE
        assert.equal(await run("document.querySelector('.trellis-quickstart-card').getBoundingClientRect().width"), 310); assert.equal(companion.x, 16); assert.equal(companion.height - companion.bottom, 16); // CHANGE: Year Planner now defaults to viewport bottom left.
        mouse('mouseDown', companion.grip.x, companion.grip.y); mouse('mouseMove', companion.grip.x + 30, companion.grip.y - 35); mouse('mouseUp', companion.grip.x + 30, companion.grip.y - 35); await settle(); // CHANGE
        const movedCompanion = await run('snapshot()'); assert.equal(movedCompanion.x, companion.x + 30); assert.equal(movedCompanion.y, companion.y - 35); // CHANGE
        assert.deepEqual(movedCompanion.saved, companion.saved); // CHANGE
        await run("modal.style.left='340px'"); await settle(); assert.equal((await run('snapshot()')).x, movedCompanion.x + 20); // CHANGE
        console.log('Quickstart native stage: nested picker input'); // CHANGE
        await run(` // CHANGE: a local overlay does not clip or hide the body-level parent companion.
            window.pickerLayer=document.createElement('div');pickerLayer.style.cssText='position:absolute;inset:0;z-index:5;background:#fff'; // CHANGE
            modal.prepend(pickerLayer); // CHANGE
        `); await settle(); // CHANGE
        const covered = await run("(()=>{const box=document.querySelector('.trellis-quickstart-card header').getBoundingClientRect();return {x:Math.round(box.left+box.width/2),y:Math.round(box.top+box.height/2)}})()"); // CHANGE
        assert.equal(await run(`!!document.elementFromPoint(${covered.x},${covered.y}).closest('.trellis-quickstart-card')`), true); // CHANGE
        await run(` // CHANGE: the picker takes logical ownership while the companion stays outside clipped contents.
            window.picker=document.createElement('div');picker.dataset.quickstartSurface='crop-picker'; // CHANGE
            picker.style.cssText='position:relative;margin:20px;padding:12px;background:white';picker.setAttribute('role','dialog');pickerLayer.appendChild(picker); // CHANGE
            window.pickerDismissals=0;window.pickerEscape=event=>{if(event.key==='Escape'){pickerDismissals++;event.stopImmediatePropagation();}};window.addEventListener('keydown',pickerEscape,true); // CHANGE
        `); await settle(); // CHANGE
        assert.equal(await run("graph.__trellisQuickstart.getCompanion(picker)===document.querySelector('.trellis-quickstart-card')"), true); // CHANGE
        const pickerBefore = await run('snapshot()'); // CHANGE
        mouse('mouseDown', pickerBefore.grip.x, pickerBefore.grip.y); mouse('mouseMove', pickerBefore.grip.x + 40, pickerBefore.grip.y + 30); await settle(); // CHANGE
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await settle(); // CHANGE
        mouse('mouseUp', pickerBefore.grip.x + 40, pickerBefore.grip.y + 30); await settle(); // CHANGE
        assert.equal(await run('pickerDismissals'), 0); assert.equal((await run('snapshot()')).x, pickerBefore.x); // CHANGE
        await run("window.removeEventListener('keydown',pickerEscape,true)"); // CHANGE
        console.log('Quickstart native stage: collapse and scrolling'); // CHANGE
        const collapse = await run("(()=>{const button=[...document.querySelectorAll('.trellis-quickstart-card button')].find(node=>node.textContent==='Collapse'),box=button.getBoundingClientRect();return {x:Math.round(box.left+box.width/2),y:Math.round(box.top+box.height/2)}})()"); // CHANGE
        assert.equal(await run(`document.elementFromPoint(${collapse.x},${collapse.y}).textContent==='Collapse'`), true); // CHANGE
        mouse('mouseDown', collapse.x, collapse.y); mouse('mouseUp', collapse.x, collapse.y); await settle(); // CHANGE
        assert.equal(await run('graph.__trellisQuickstart.getState().preferences.collapsed'), true); // CHANGE
        assert.equal(await run("document.querySelector('[aria-controls=trellis-quickstart-body]').textContent==='Expand'&&document.querySelector('[aria-controls=trellis-quickstart-body]').getAttribute('aria-expanded')==='false'"), true); // NEW
        mouse('mouseDown', collapse.x, collapse.y); mouse('mouseUp', collapse.x, collapse.y); await settle(); // CHANGE
        assert.equal(await run('graph.__trellisQuickstart.getState().preferences.collapsed'), false); // CHANGE
        await run("document.querySelector('.trellis-quickstart-card').style.maxHeight='100px'"); await settle(); // CHANGE
        await run("document.querySelector('.trellis-quickstart-body').scrollTop=1000"); // CHANGE
        assert.equal(await run("(()=>{const handle=document.querySelector('[data-trellis-quickstart-drag-handle]'),box=handle.getBoundingClientRect();return document.querySelector('.trellis-quickstart-body').scrollTop>0&&document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)===handle;})()"), true); // CHANGE
        await run("document.querySelector('.trellis-quickstart-card').style.maxHeight=''"); await settle(); // CHANGE
        console.log('Quickstart native stage: canvas restoration'); // CHANGE
        await run('pickerLayer.remove()'); await settle(); assert.equal((await run('snapshot()')).x, movedCompanion.x + 20); // CHANGE
        assert.equal(await run("graph.__trellisQuickstart.getCompanion(modal)===document.querySelector('.trellis-quickstart-card')"), true); // CHANGE
        await run('modal.remove();ui.dialog=null;graph.__trellisQuickstart.refresh()'); await settle(); // CHANGE
        assert.equal(await run("document.querySelector('[data-trellis-quickstart-drag-handle]').hidden"), false); // NEW
        assert.equal(await run("getComputedStyle(document.querySelector('.trellis-quickstart-card')).zIndex"), '10020'); // CHANGE
        const saved = (await run('snapshot()')).saved; // NEW
        await run('graph.__trellisQuickstart.close();graph.__trellisQuickstart.show()'); await settle(); // NEW
        const restored = await run('snapshot()'); assert.equal(restored.x, saved.x); assert.equal(restored.y, saved.y); // NEW
        win.setSize(460, 720); await settle(); const narrow = await run('snapshot()'); // NEW
        assert.ok(narrow.x >= 8 && narrow.right <= narrow.width - 8 && narrow.y >= 8 && narrow.bottom <= narrow.height - 8, JSON.stringify(narrow)); // NEW
        assert.equal(narrow.xml, before.xml); assert.deepEqual(narrow.selection, before.selection); assert.deepEqual(await run('errors'), []); // NEW
        const output = path.resolve(__dirname, '../../.test-artifacts'); fs.mkdirSync(output, { recursive: true }); // NEW
        console.log('Quickstart native stage: bundled narration'); // CHANGE
        await run(` // NEW
            window.nativeSpeechResult={status:'pending',source:'clip'}; // CHANGE
            window.originalAudio=window.Audio; // NEW
            window.Audio=function(src){const audio=new originalAudio(src);nativeSpeechResult.src=src;audio.addEventListener('ended',()=>nativeSpeechResult.status='ended');audio.addEventListener('error',()=>nativeSpeechResult.status='error');return audio;}; // NEW
            window.originalSpeak=speechSynthesis.speak.bind(speechSynthesis); // CHANGE
            speechSynthesis.speak=speech=>{nativeSpeechResult.source='system';nativeSpeechResult.status='fallback';originalSpeak(speech)}; // CHANGE
            document.querySelector('[data-quickstart-focus=read-aloud]').click();void 0;
        `); await settle(); // NEW
        const speech = await run("new Promise(resolve=>{const deadline=Date.now()+15000;const poll=()=>{if(nativeSpeechResult.status!=='pending'||Date.now()>=deadline)resolve(nativeSpeechResult);else setTimeout(poll,100)};poll()})"); // CHANGE
        await run("document.querySelector('[data-quickstart-focus=read-aloud]').click();speechSynthesis.speak=originalSpeak;window.Audio=originalAudio;void 0"); await settle(); // CHANGE
        fs.writeFileSync(path.join(output, 'quickstart-speech-electron.json'), JSON.stringify(speech, null, 2)); console.log('Bundled narration result: ' + JSON.stringify(speech)); // CHANGE
        assert.equal(speech.source, 'clip'); assert.equal(speech.status, 'ended'); // NEW: system availability cannot mask broken bundled playback.
        console.log('Quickstart native stage: screenshot'); // CHANGE
        fs.writeFileSync(path.join(output, 'quickstart-drag-electron.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
        console.log('Native Quickstart drag checks passed'); // NEW
        } // NEW
    } finally { win.destroy(); } // NEW
    app.quit(); // NEW
}).catch(error => { console.error(error.stack || error); app.exit(1); }); // NEW
