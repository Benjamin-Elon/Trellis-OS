const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const path = require('node:path'); // NEW
const { app, BrowserWindow } = require('electron'); // NEW
const webapp = path.resolve(__dirname, '../../drawio/src/main/webapp'); // NEW
// Chromium rounds outline offsets to device pixels. This contract compares exact CSS pixels.
if (process.argv.includes('--button-contract')) app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.commandLine.appendSwitch('disable-gpu'); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // NEW
const profile = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'trellis-overlay-electron-')); app.setPath('userData', profile); // NEW

/** Create neighboring occupied beds and expose their screen positions for native input. */ // CHANGE
async function setupBedSelectorRows(run, mouse) { // CHANGE
    await run(` // NEW
        window.garden=graph.insertVertex(null,'hover-garden',xml({garden_module:'1',label:'Garden'}),20,20,950,700,'swimlane;module=1;');
        graph.insertVertex(garden,'hover-bed-a',xml({garden_bed:'1',label:'Bed A'}),250,240,36,120);
        graph.insertVertex(garden,'hover-bed-b',xml({garden_bed:'1',label:'Bed B'}),290,240,110,120);
        graph.insertVertex(garden,'hover-crop-a',xml({tiler_group:'1',label:'Crop A',bed_auto_fit:'0'}),256,270,12,16);
        graph.insertVertex(garden,'hover-crop-b',xml({tiler_group:'1',label:'Crop B',bed_auto_fit:'0'}),305,270,24,16);
        graph.insertVertex(garden,'hover-assembly',xml({irrigation_assembly:'1',irrigation_assembly_type:'bed',label:'Assembly'}),260,310,12,14);
        graph.view.validate();graph.container.scrollLeft=0;graph.container.scrollTop=0;frames();
    `); // NEW
    const serialize = () => run('mxUtils.getXml(new mxCodec().encode(graph.model))'); // NEW
    const selected = () => run('graph.getSelectionCells().map(cell=>cell.id)'); // NEW
    const buttons = id => run(`Array.from(document.querySelectorAll('[data-trellis-bed-selector-for="${id}"]')).filter(b=>display(b)!=='none').map(b=>{
        const rect=b.getBoundingClientRect(), x=Math.round(rect.left+rect.width/2), y=Math.round(rect.top+rect.height/2);
        return {label:b.alt,x,y,reachable:document.elementFromPoint(x,y)===b};
    })`); // NEW
    async function move(x, y, modifiers) { // CHANGE
        mouse('mouseMove', x, y, modifiers); // CHANGE
        await run('frames()'); // NEW
    } // NEW
    async function hoverBed(id) { // NEW
        const point = await run(`(()=>{const s=graph.view.getState(graph.model.getCell('${id}')),r=graph.container.getBoundingClientRect();return {x:Math.round(r.left+s.x-graph.container.scrollLeft+8),y:Math.round(r.top+s.y-graph.container.scrollTop+10)};})()`); // NEW
        await move(point.x, point.y); // NEW
    } // NEW
    return { buttons, hoverBed, move, selected, serialize }; // NEW
} // NEW

/** Exercise bed selector rows with real pointer hit testing and click delivery. */ // CHANGE
async function verifyBedSelectorHover(run, mouse) { // CHANGE
    const { buttons, hoverBed, move, selected, serialize } = await setupBedSelectorRows(run, mouse); // NEW
    const before = await serialize(); // NEW
    for (const [label, id] of [['Select bed', 'hover-bed-a'], ['Select plantings', 'hover-crop-a'], ['Select irrigation assembly', 'hover-assembly']]) { // NEW
        await run('graph.clearSelection();frames()'); // NEW
        await move(900, 700); // NEW
        assert.deepEqual(await buttons('hover-bed-a'), []); // NEW
        await hoverBed('hover-bed-a'); // NEW
        const row = await buttons('hover-bed-a'); // NEW
        assert.equal(row.length, 3); // NEW
        const button = row.find(action => action.label === label); // NEW
        await move(button.x, button.y + 14); // NEW: hit the gap below the row.
        await move(button.x, button.y); // NEW
        assert.ok((await buttons('hover-bed-a')).find(action => action.label === label)?.reachable); // NEW
        assert.deepEqual(await selected(), []); // NEW
        assert.equal(await serialize(), before); // NEW
        mouse('mouseDown', button.x, button.y); mouse('mouseUp', button.x, button.y); // NEW
        await run('frames()'); // NEW
        assert.deepEqual(await selected(), [id]); // NEW
    } // NEW

    await run("graph.setSelectionCell(graph.model.getCell('hover-crop-a'));frames()"); // NEW
    await hoverBed('hover-bed-b'); // NEW
    const rowA = await buttons('hover-bed-a'); // NEW
    const rowB = await buttons('hover-bed-b'); // NEW
    assert.equal(rowA.length, 2); assert.equal(rowB.length, 2); // NEW
    assert.equal(rowB[0].y - rowA[0].y, 26); // NEW
    assert.ok([...rowA, ...rowB].every(button => button.reachable)); // NEW
    await move(rowB[1].x, rowB[1].y); // NEW
    assert.deepEqual(await buttons('hover-bed-b'), rowB); // NEW
    assert.deepEqual(await selected(), ['hover-crop-a']); // NEW
    const handle = await run(`(()=>{const node=graph.container.querySelector('[data-trellis-workspace-drag-handle][title^="Move garden bed"]');if(!node)return false;const r=node.getBoundingClientRect();return node.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));})()`); // NEW
    assert.equal(handle, true, 'the selected bed drag handle remains reachable'); // NEW
    await move(900, 700); // NEW
    assert.deepEqual(await buttons('hover-bed-a'), rowA); // NEW
    assert.deepEqual(await buttons('hover-bed-b'), []); // NEW
    await run(`graph.clearSelection();
        graph.container.style.width = (graph.view.getState(graph.model.getCell('hover-bed-a')).x + 48) + 'px';
        frames()`);
    await hoverBed('hover-bed-a');
    const clipped = await buttons('hover-bed-a');
    assert.deepEqual(clipped.map(button => button.x), rowA.map(button => button.x).concat(rowA[0].x + 52));
    assert.ok(clipped[0].reachable && !clipped[2].reachable);
    assert.equal(await serialize(), before); // NEW
} // NEW

async function verifyBedSelectorModifiers(run, mouse, sendControlKey) { // NEW
    const { buttons, hoverBed, move, selected } = await setupBedSelectorRows(run, mouse); // NEW
    await run("graph.setSelectionCell(graph.model.getCell('hover-crop-a'));frames()"); // NEW
    await hoverBed('hover-bed-b'); // NEW
    const rowA = () => buttons('hover-bed-a'); // NEW
    const exact = row => row.find(action => action.label === 'Select plantings'); // NEW
    const ordinary = await rowA(); // NEW
    assert.equal(exact(ordinary), undefined); // NEW

    sendControlKey('keyDown', ['control']); // NEW
    await run('frames()'); // NEW
    const revealed = await rowA(); // NEW
    assert.ok(exact(revealed)?.reachable); // NEW
    assert.deepEqual(revealed.filter(action => action !== exact(revealed)), ordinary); // NEW
    assert.ok((await buttons('hover-bed-b')).every(action => action.reachable)); // NEW
    sendControlKey('keyUp', []); // NEW
    await run('frames()'); // NEW
    assert.deepEqual(await rowA(), ordinary); // NEW

    sendControlKey('keyDown', ['control']); // NEW
    await run('frames()'); // NEW
    assert.ok(exact(await rowA())); // NEW
    await run("window.dispatchEvent(new Event('blur'));void 0"); // NEW
    assert.deepEqual(await rowA(), ordinary); // NEW
    sendControlKey('keyUp', []); // NEW

    const bedB = (await buttons('hover-bed-b')).find(action => action.label === 'Select bed'); // NEW
    async function click(action, modifiers) { // NEW
        await move(action.x, action.y, modifiers); // NEW
        mouse('mouseDown', action.x, action.y, modifiers); // NEW
        mouse('mouseUp', action.x, action.y, modifiers); // NEW
        await run('frames()'); // NEW
    } // NEW
    await click(bedB, ['shift']); // NEW
    assert.deepEqual(await selected(), ['hover-crop-a', 'hover-bed-b']); // NEW
    await click(bedB, ['control']); // NEW
    assert.deepEqual(await selected(), ['hover-crop-a']); // NEW
    await click(exact(await rowA()), ['control']); // NEW
    assert.deepEqual(await selected(), []); // NEW
} // NEW

/** Verify real CSS precedence, pointer hit-testing, native handlers, and the first restored frame in Chromium. */ // NEW
app.whenReady().then(async () => { // NEW
    const win = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { sandbox: false, backgroundThrottling: false } }); // NEW
    try { // NEW
        await win.loadURL('data:text/html,' + encodeURIComponent('<!doctype html><body style="margin:0"><button id="fixed">Toolbar</button><div id="graph" style="position:absolute;left:120px;top:40px;width:1050px;height:800px;overflow:auto"></div></body>')); // NEW
        const run = script => win.webContents.executeJavaScript(script).catch(error => { throw new Error(error.message + '\nRenderer script:\n' + script, { cause: error }); }); // CHANGE: surface the failing browser step when a native regression fails.
        await run('window.mxLoadResources=false;window.mxLoadStylesheets=false;'); // NEW
        await run(fs.readFileSync(path.join(webapp, 'mxgraph/mxClient.js'), 'utf8')); // NEW
        const cleanup = (fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/js/trellis-personal-preferences.js'), 'utf8') + '\n' + fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8')); // NEW
        await run(cleanup.slice(0, cleanup.indexOf('\nDraw.loadPlugin'))); // NEW
        await run(`
            window.graph=new mxGraph(document.getElementById('graph')); graph.setHtmlLabels(true); graph.setDropEnabled(true);
            graph.isSpecialColor=()=>false; graph.getCompositeParent=cell=>cell;
            graph.convertValueToString=cell=>cell.getAttribute?.('label') || String(cell.value || '');
            window.api=Trellis.ui.installOverlayVisibility(graph);
            window.Draw={loadPlugin:callback=>callback({editor:{graph},actions:{get:()=>null,addAction:()=>({})}})};
            window.frames=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
            window.display=node=>getComputedStyle(node).display;
            window.xml=attrs=>{const node=mxUtils.createXmlDocument().createElement('object');for(const [key,value]of Object.entries(attrs))node.setAttribute(key,value);return node;};
            void 0;
        `); // NEW
        await run(require('./fixture-source.cjs').pluginRuntime());
        for (const name of ['Planting_Group.js', 'Garden_Beds.js', 'Bed_Succession_Navigator.js', 'Deep_Click_Through.js']) await run(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins', name), 'utf8')); // NEW
        const mouse = (type, x, y, modifiers = []) => win.webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: 1, modifiers }); // CHANGE
        if (process.argv.includes('--button-contract')) { // CHANGE: production overlay keyboard behavior and shared computed styles.
            await run(`window.garden=graph.insertVertex(null,'button-garden',xml({garden_module:'1',label:'Garden'}),20,20,950,700);window.crop=graph.insertVertex(garden,'button-crop',xml({tiler_group:'1',label:'Radish',plant_name:'Radish',bed_auto_fit:'0'}),280,240,140,90);window.board=graph.insertVertex(null,'button-board',xml({board_key:'KANBAN_BOARD'}),500,500,400,400);window.lane=graph.insertVertex(board,'button-lane',xml({lane_key:'TODO'}),0,0,400,400);window.card=graph.insertVertex(lane,'button-card',xml({kanban_card:'1',title:'Sow Radish',start:'2027-05-09'}),0,0,160,80);graph.__trellisPlantingLinking={normalizeSelection:cell=>cell,getContext:cell=>({source:cell,cards:[card],linkLabels:new Map()}),navigate:cell=>graph.setSelectionCell(cell)};graph.setSelectionCell(crop);window.segment=mode=>document.querySelector('[data-planting-view="'+mode+'"]');window.selectedView=()=>[...document.querySelectorAll('[data-planting-view]')].filter(button=>button.getAttribute('aria-pressed')==='true').map(button=>button.dataset.plantingView);frames();`); // CHANGE
            assert.deepEqual(await run('selectedView()'), ['cards']); // CHANGE
            const before = await run('mxUtils.getXml(new mxCodec().encode(graph.model))'); // CHANGE
            win.webContents.focus(); await run("segment('schedule').focus();void 0;"); // CHANGE: hidden Chromium needs native web-contents focus for keyboard input.
            win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' }); win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' }); // CHANGE
            await run('frames()'); assert.deepEqual(await run('selectedView()'), ['schedule']); assert.equal(await run("document.activeElement===segment('schedule')"), true); // CHANGE
            await run("segment('cards').focus();void 0;"); // CHANGE
            win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Space' }); win.webContents.sendInputEvent({ type: 'char', keyCode: ' ' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Space' }); // CHANGE
            await run('frames()'); assert.deepEqual(await run('selectedView()'), ['cards']); assert.equal(await run('mxUtils.getXml(new mxCodec().encode(graph.model))'), before); // CHANGE
            await run("window.probe=document.createElement('section');probe.className='trellis-surfaces';document.body.append(probe);for(const variant of ['open','add','close','danger','neutral'])probe.append(Trellis.ui.button(variant,variant));window.hostButton=Trellis.ui.button('Host action','open');document.body.append(hostButton);for(const button of document.querySelectorAll('.trellis-button'))button.style.transition='none';void 0;"); // CHANGE
            await run("window.filled=Trellis.ui.button('Filled','add',null,{filled:true});filled.id='filled-action';probe.append(filled);window.classOnly=document.createElement('button');classOnly.className=Trellis.ui.classForVariant('open');classOnly.id='class-only';classOnly.textContent='Class-only action';probe.append(classOnly);for(const button of probe.querySelectorAll('button'))button.style.transition='none';void 0;"); // CHANGE: preserve existing filled actions and the public class-only styling interface.
            win.webContents.debugger.attach('1.3'); await win.webContents.debugger.sendCommand('DOM.enable'); await win.webContents.debugger.sendCommand('CSS.enable'); const tree = await win.webContents.debugger.sendCommand('DOM.getDocument'); // CHANGE
            const force = async (selector, state) => { const { nodeId } = await win.webContents.debugger.sendCommand('DOM.querySelector', { nodeId: tree.root.nodeId, selector }); await win.webContents.debugger.sendCommand('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: state }); }; // CHANGE
            for (const night of [false, true]) { // CHANGE
                await run(`Trellis.ui.dialogTheme.setNightMode(${night});void 0;`); // CHANGE
                const read = selector => run(`(()=>{const button=document.querySelector(${JSON.stringify(selector)}),style=getComputedStyle(button);return {color:style.color,background:style.backgroundColor,cursor:style.cursor,opacity:style.opacity,outline:style.outlineStyle,offset:style.outlineOffset};})()`); // CHANGE
                const open = '.trellis-surfaces>[data-trellis-button-variant="open"]'; // CHANGE
                assert.equal((await read(open)).color, night ? 'rgb(147, 197, 253)' : 'rgb(29, 78, 216)'); // CHANGE
                await force(open, ['hover']); assert.equal((await read(open)).background, night ? 'rgb(38, 61, 88)' : 'rgb(239, 246, 255)'); await force(open, []); // CHANGE
                await run(`document.querySelector(${JSON.stringify(open)}).disabled=true;void 0;`); assert.equal((await read(open)).cursor, 'not-allowed'); assert.equal((await read(open)).opacity, '0.55'); await run(`document.querySelector(${JSON.stringify(open)}).disabled=false;void 0;`); // CHANGE
                assert.equal((await read('.trellis-surfaces>[data-trellis-button-variant="danger"]')).background, 'rgb(185, 28, 28)'); // CHANGE
                assert.equal((await read('#filled-action')).color, 'rgb(255, 255, 255)'); assert.equal((await read('#filled-action')).background, 'rgb(24, 128, 56)'); await force('#filled-action', ['hover']); assert.equal((await read('#filled-action')).background, 'rgb(22, 101, 52)'); await force('#filled-action', []); // CHANGE
                assert.equal((await read('#class-only')).color, night ? 'rgb(147, 197, 253)' : 'rgb(29, 78, 216)'); await force('#class-only', ['hover']); assert.equal((await read('#class-only')).background, night ? 'rgb(38, 61, 88)' : 'rgb(239, 246, 255)'); await force('#class-only', []); // CHANGE
                await force('[data-planting-view="cards"]', ['focus-visible']); const focused = await read('[data-planting-view="cards"]'); assert.equal(focused.outline, 'solid'); assert.equal(focused.offset, '-2px'); await force('[data-planting-view="cards"]', []); // CHANGE
                await force('body>.trellis-button-open', ['hover']); assert.equal((await read('body>.trellis-button-open')).background, 'rgb(239, 246, 255)'); await force('body>.trellis-button-open', []); // CHANGE
            } // CHANGE
            win.webContents.debugger.detach(); await run("probe.remove();hostButton.remove();document.body.style.overflow='hidden';graph.container.style.width='calc(100vw - 120px)';Trellis.ui.dialogTheme.setNightMode(false);frames()"); win.setSize(800, 700); await run('frames()'); // CHANGE: capture the real overlay in a responsive graph viewport.
            await run("(()=>{const panel=segment('cards').closest('.manual-link-task-schedule-overlay'),edge=graph.container.getBoundingClientRect().left+12,delta=Math.max(0,edge-panel.getBoundingClientRect().left);graph.view.setTranslate(graph.view.translate.x+delta/graph.view.scale,graph.view.translate.y);graph.container.scrollLeft=0;graph.__trellisPlantingGroup.overlay.refreshView();return frames();})()"); // CHANGE: pan the fixture's left-of-cluster overlay into view without changing its model.
            assert.equal(await run("(()=>{const group=segment('cards').parentElement;return group.classList.contains('trellis-mode-toggle')&&getComputedStyle(group).borderRadius==='4px'&&[...group.children].every(button=>getComputedStyle(button).whiteSpace==='nowrap');})()"), true); // CHANGE
            const output = path.resolve(__dirname, '../../.test-artifacts/button-audit'); fs.mkdirSync(output, { recursive: true }); fs.writeFileSync(path.join(output, 'planting-toggle.png'), (await win.webContents.capturePage({}, { stayHidden: true, stayAwake: true })).toPNG()); // CHANGE
            console.log('Chromium button contract and overlay keyboard checks passed'); return; // CHANGE
        } // CHANGE
        if (process.argv.includes('--bed-selector-hover')) { // NEW
            await verifyBedSelectorHover(run, mouse); // NEW
            console.log('Chromium bed selector hover and click checks passed'); // NEW
            return; // NEW
        } // NEW
        if (process.argv.includes('--bed-selector-modifiers')) { // NEW
            const sendControlKey = (type, modifiers) => win.webContents.sendInputEvent({ type, keyCode: 'Control', modifiers }); // NEW
            await verifyBedSelectorModifiers(run, mouse, sendControlKey); // NEW
            console.log('Chromium bed selector modifier checks passed'); // NEW
            return; // NEW
        } // NEW
        await run(`
            window.garden=graph.insertVertex(null,'garden',xml({garden_module:'1',label:'Garden'}),20,20,950,700);
            window.bed=graph.insertVertex(garden,'bed',xml({garden_bed:'1',label:'Bed'}),240,200,320,200);
            window.crop=graph.insertVertex(garden,'crop',xml({tiler_group:'1',label:'Crop',bed_auto_fit:'0'}),280,240,140,90);
            window.panel=document.createElement('div');panel.style.cssText='position:absolute;left:650px;top:250px;width:220px;height:120px;background:white;pointer-events:auto;display:flex;z-index:10030';
            panel.innerHTML='<input value="unsaved draft">';graph.container.appendChild(panel);api.mark(panel);window.input=panel.firstChild;
            window.hidden=document.createElement('div');hidden.style.display='none';document.body.appendChild(hidden);api.mark(hidden);
            window.annotation=new mxPolyline([new mxPoint(200,200),new mxPoint(800,400)],'#2563eb',2);annotation.init(graph.view.overlayPane);annotation.redraw();api.mark(annotation.node);
            window.restored=[];graph.addListener('trellisOverlayVisibilityChanged',(_sender,event)=>{if(event.getProperty('suppressed'))return;const panel=document.querySelector('.trellis-bed-conditions-overlay'),state=graph.view.getState(bed);if(panel&&state)restored.push(Math.abs(parseFloat(panel.style.top)-(state.y+(state.height-panel.offsetHeight)/2))<=1);});
            graph.setSelectionCell(bed);graph.view.validate();void 0;
        `); // NEW
        await run('frames()'); // NEW
        const bedPanelCount = await run('document.querySelectorAll(".trellis-bed-conditions-overlay").length'); assert.ok(bedPanelCount); // NEW
        const start = await run('(()=>{const s=graph.view.getState(bed),r=graph.container.getBoundingClientRect();return {x:Math.round(r.left+s.x+25),y:Math.round(r.top+s.y+25)}})()'); // NEW
        mouse('mouseDown', start.x, start.y); // NEW
        assert.equal(await run('display(panel)'), 'flex'); // NEW
        mouse('mouseMove', start.x + 60, start.y + 45); await run('frames()'); // NEW
        assert.equal(await run('api.isSuppressed()'), true); // NEW
        assert.equal(await run('display(annotation.node)'), 'none'); // NEW: the same policy covers SVG annotations.
        const hiddenCheck = await run(`(()=>{const r=panel.getBoundingClientRect();return {display:display(panel),bedPanels:[...document.querySelectorAll('.trellis-bed-conditions-overlay')].map(display),fixed:display(document.getElementById('fixed')),hit:panel.contains(document.elementFromPoint(120+700,40+300)),preview:!!(graph.graphHandler.shape||graph.graphHandler.livePreviewActive)}})()`); // NEW
        assert.equal(hiddenCheck.display, 'none'); hiddenCheck.bedPanels.forEach(value => assert.equal(value, 'none')); assert.notEqual(hiddenCheck.fixed, 'none'); assert.equal(hiddenCheck.hit, false); assert.equal(hiddenCheck.preview, true); // NEW
        mouse('mouseUp', start.x + 60, start.y + 45); await run('frames()'); // NEW
        assert.equal(await run('restored[0]'), true); assert.notEqual(await run('display(annotation.node)'), 'none'); // NEW: the first restored frame is already measured and aligned.
        assert.deepEqual(await run('({display:display(panel),same:panel.firstChild===input,draft:input.value,hidden:display(hidden),active:api.isSuppressed()})'), { display: 'flex', same: true, draft: 'unsaved draft', hidden: 'none', active: false }); // NEW
        assert.equal(await run('panel.contains(document.elementFromPoint(120+700,40+300))'), true); // NEW
        const aligned = await run(`(()=>{const panel=document.querySelector('.trellis-bed-conditions-overlay'),state=graph.view.getState(bed);return Math.abs(parseFloat(panel.style.top)-(state.y+(state.height-panel.offsetHeight)/2))<=1})()`); assert.equal(aligned, true); // NEW

        // Handle moves use document gesture listeners; Escape must detach them and preserve geometry. // NEW
        await run(`graph.__trellisWorkspaceDragPolicy.beginHandleDragForTests(bed,new MouseEvent('mousedown',{clientX:${start.x},clientY:${start.y},button:0}));void 0;`); // NEW
        assert.equal(await run('display(panel)'), 'flex'); // NEW
        await run(`document.dispatchEvent(new PointerEvent(mxClient.IS_POINTER?'pointermove':'mousemove',{clientX:${start.x + 90},clientY:${start.y + 70},pointerType:'mouse',bubbles:true}));void 0;`); await run('frames()'); // NEW
        assert.equal(await run('display(panel)'), 'none'); // NEW
        const beforeCancel = await run('JSON.stringify(graph.getCellGeometry(bed))'); // NEW
        await run('graph.escape();frames()'); assert.equal(await run('display(panel)'), 'flex'); // NEW
        await run(`document.dispatchEvent(new PointerEvent(mxClient.IS_POINTER?'pointermove':'mousemove',{clientX:${start.x + 160},clientY:${start.y + 100},pointerType:'mouse',bubbles:true}));document.dispatchEvent(new PointerEvent(mxClient.IS_POINTER?'pointerup':'mouseup',{pointerType:'mouse',bubbles:true}));void 0;`); // NEW
        assert.equal(await run('JSON.stringify(graph.getCellGeometry(bed))'), beforeCancel); assert.equal(await run('graph.__trellisWorkspaceHandleDragActive'), false); // NEW

        for (const rotation of [false, true]) { // NEW
            await run(`window.vh=new mxVertexHandler(graph.view.getState(bed));vh.start(600,440,${rotation ? 'mxEvent.ROTATION_HANDLE' : '7'});vh.mouseMove(graph,new mxMouseEvent(new MouseEvent('mousemove',{clientX:650,clientY:490}),graph.view.getState(bed)));void 0;`); // NEW
            assert.equal(await run('display(panel)'), 'none'); // NEW
            assert.notEqual(await run('display((vh.preview||vh.selectionBorder).node)'), 'none'); // NEW
            await run('vh.reset();vh.destroy();frames()'); assert.equal(await run('display(panel)'), 'flex'); // NEW
        } // NEW
        await run(`window.source=new mxDragSource(document.getElementById('fixed'),()=>{});source.createPreviewElement=()=>document.createElement('div');source.dragEnter(graph,new MouseEvent('mousemove'));source.currentGraph=graph;void 0;`); // NEW
        assert.equal(await run('display(panel)'), 'none'); assert.notEqual(await run('display(source.previewElement)'), 'none'); // NEW
        await run('source.dragExit(graph);source.currentGraph=null;frames()'); assert.equal(await run('display(panel)'), 'flex'); // NEW
        await run('source.dragEnter(graph,new MouseEvent("mousemove"));source.currentGraph=graph;source.reset();frames()'); assert.equal(await run('display(panel)'), 'flex'); // NEW
        // A planting frame may own the native event while click-through selection resolves its gap to the bed. // NEW
        await run(` // NEW
            graph.clearSelection();graph.removeCells([garden]);panel.remove();annotation.destroy(); // NEW
            window.garden=graph.insertVertex(null,'occupied-garden',xml({garden_module:'1',label:'Garden'}),20,20,950,700,'swimlane;module=1;'); // NEW: action controls require a real garden module ancestor.
            window.bed=graph.insertVertex(garden,'occupied-bed',xml({garden_bed:'1',label:'Occupied bed'}),240,200,320,200); // NEW
            window.crop=graph.insertVertex(garden,'occupied-crop',xml({tiler_group:'1',label:'Carrots',bed_auto_fit:'0'}),240,200,320,200,'shape=rectangle;fillColor=none;strokeColor=#000000;dashed=1;verticalAlign=top;'); // NEW
            window.plant=graph.insertVertex(crop,'occupied-plant',xml({plant_tiler:'1',label:'C'}),280,80,30,30,'ellipse;fillColor=#f49a34;'); // NEW: keep direct plant clicks clear of the gap-anchored action toolbar.
            window.bedClickTrace=[];graph.addListener(mxEvent.FIRE_MOUSE_EVENT,(_sender,event)=>{ // NEW
                if(event.getProperty('eventName')!==mxEvent.MOUSE_DOWN)return; // NEW
                const me=event.getProperty('event'),point=mxUtils.convertPoint(graph.container,me.getX(),me.getY()); // NEW
                bedClickTrace.push({raw:me.getCell()?.id,hit:graph.getCellAt(point.x,point.y)?.id}); // NEW
            }); // NEW
            void 0; // NEW
        `); // NEW
        for (const scale of [1, 1.25]) { // NEW
            await run(`graph.clearSelection();graph.view.setScale(${scale});graph.view.setTranslate(17,23);graph.view.validate();graph.container.scrollLeft=35;graph.container.scrollTop=20;frames();`); // NEW
            const gap = await run(`(()=>{const state=graph.view.getState(crop),rect=graph.container.getBoundingClientRect();const x=Math.round(rect.left-graph.container.scrollLeft+state.x+30*graph.view.scale),y=Math.round(rect.top-graph.container.scrollTop+state.y+60*graph.view.scale);return {x,y,frameHit:state.shape.node.contains(document.elementFromPoint(x,y))};})()`); // NEW
            assert.equal(gap.frameHit, true, 'native hit must belong to the transparent planting frame'); // NEW
            const before = await run('mxUtils.getXml(new mxCodec().encode(graph.model))'); // NEW
            for (const visible of [true, false, true]) { // NEW: initial selection, dismissal, then reopening.
                mouse('mouseDown', gap.x, gap.y); // NEW
                if (!visible) assert.equal(await run('document.querySelectorAll(".trellis-bed-conditions-overlay").length'), 1, 'press retains conditions'); // NEW
                mouse('mouseUp', gap.x, gap.y); await run('frames()'); // NEW
                const actual = await run(`({selected:graph.getSelectionCells().map(cell=>cell.id),conditions:document.querySelectorAll('.trellis-bed-conditions-overlay').length,actions:document.querySelector('.trellis-garden-module-label-controls')?.parentNode.style.display ?? null,hidden:graph.__plantTilerIsBedOverlayHidden(bed),trace:bedClickTrace.at(-1)})`); // NEW
                assert.deepEqual(actual, { selected: ['occupied-bed'], conditions: visible ? 1 : 0, actions: visible ? 'flex' : 'none', hidden: !visible, trace: { raw: 'occupied-crop', hit: 'occupied-bed' } }); // NEW
            } // NEW
            assert.equal(await run('mxUtils.getXml(new mxCodec().encode(graph.model))'), before, 'native toggles preserve diagram data'); // NEW
            const circle = await run(`(()=>{const state=graph.view.getState(plant),rect=graph.container.getBoundingClientRect();const x=Math.round(rect.left-graph.container.scrollLeft+state.getCenterX()),y=Math.round(rect.top-graph.container.scrollTop+state.getCenterY()),target=document.elementFromPoint(x,y);return {x,y,plantHit:state.shape.node.contains(target)||!!state.text?.node.contains(target),target:target?.outerHTML.slice(0,600)};})()`); // NEW
            assert.equal(circle.plantHit, true, 'native plant click must reach its circle or label: ' + JSON.stringify(circle)); // NEW
            mouse('mouseDown', circle.x, circle.y); mouse('mouseUp', circle.x, circle.y); await run('frames()'); // NEW
            assert.deepEqual(await run('graph.getSelectionCells().map(cell=>cell.id)'), ['occupied-crop'], 'plant clicks retain group selection'); // NEW
            assert.equal(await run('graph.__plantTilerIsBedOverlayHidden(bed)'), false); // NEW
        } // NEW
        console.log('Chromium overlay visibility, hit-testing, native move/handle/resize/rotation/library, occupied-bed toggling and restoration checks passed'); // CHANGE
    } finally { win.destroy(); } // NEW
}).then(() => app.quit()).catch(error => { console.error(error.stack || error); app.exit(1); }); // CHANGE

// CHANGE: isolated renderers load the production preference dependency before shared surfaces.
