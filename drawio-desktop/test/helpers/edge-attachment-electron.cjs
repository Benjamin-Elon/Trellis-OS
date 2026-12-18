/** Use the shipped runtime, plugin and native mouse dispatch; keep the installed Trellis profile untouched. */ // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const path = require('node:path'); // NEW
const { app, BrowserWindow } = require('electron'); // NEW
const project = path.resolve(__dirname, '../..'), webapp = path.join(project, 'drawio/src/main/webapp'); // NEW
const output = path.join(project, '.test-artifacts/edge-attachment', String(process.pid)); // NEW
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // NEW
app.setPath('userData', fs.mkdtempSync(path.join(app.getPath('temp'), 'trellis-edge-attachment-'))); // NEW
const delay = ms => new Promise(resolve => setTimeout(resolve, ms)); // NEW

/** Overlap native arrows with the two badge layers and verify Chromium paint ordering and input after view changes. */ // NEW
async function verifyArrowBadgeLayering(evaluate, win) { // NEW
    await evaluate(` // NEW
        window.badgeClicks=0;window.badgeFixtures=[]; // NEW
        for(const z of [19,20]){ // NEW
            const layer=document.createElement('div');layer.style.cssText='position:absolute;inset:0;pointer-events:none;z-index:'+z;graph.container.appendChild(layer); // NEW
            ui.hoverIcons.visitNodes(()=>{const badge=document.createElement(z===20?'button':'div');badge.textContent=z===20?'Alice · viewing':'Created by Alice';badge.style.cssText='position:absolute;box-sizing:border-box;background:white;border:1px solid #bbb;font:11px Arial;white-space:nowrap;pointer-events:'+(z===20?'auto':'none');badge.addEventListener('mousedown',e=>e.stopPropagation());badge.addEventListener('mouseup',e=>e.stopPropagation());badge.addEventListener('click',e=>{e.stopPropagation();badgeClicks++;});layer.appendChild(badge);}); // NEW
            badgeFixtures.push(layer); // NEW
        } // NEW
        window.scrollFixture=document.createElement('div');scrollFixture.style.cssText='position:absolute;left:0;top:0;width:1600px;height:1100px;pointer-events:none;';graph.container.appendChild(scrollFixture);graph.container.style.overflow='auto'; // NEW
        window.checkArrowBadges=()=>{ // NEW
            ui.hoverIcons.setCurrentState(graph.view.getState(c));ui.hoverIcons.repaint();ui.hoverIcons.setDisplay(''); // NEW
            const container=graph.container.getBoundingClientRect(); // NEW
            return ui.hoverIcons.elts.map((arrow,index)=>{ // NEW
                const r=arrow.getBoundingClientRect(); // NEW
                for(const layer of badgeFixtures){const badge=layer.children[index];badge.style.left=r.left-container.left+graph.container.scrollLeft+'px';badge.style.top=r.top-container.top+graph.container.scrollTop+'px';badge.style.width=r.width+80+'px';badge.style.height=r.height+'px';} // NEW
                const x=Math.round(r.left+r.width/2),y=Math.round(r.top+r.height/2),stack=document.elementsFromPoint(x,y),badge=badgeFixtures[1].children[index]; // NEW
                return {layer:getComputedStyle(arrow).zIndex,visible:r.width>0&&r.height>0,top:stack[0]===arrow,badgeBehind:stack.indexOf(badge)>stack.indexOf(arrow),x,y,outsideX:Math.round(r.right+40)}; // NEW
            }); // NEW
        };void 0; // NEW
    `); // NEW
    for (const [name, change] of [ // NEW
        ['initial', ''], // NEW
        ['hover-reset', 'ui.hoverIcons.reset();'], // NEW
        ['reselection', 'graph.setSelectionCell(d);graph.setSelectionCell(c);'], // NEW
        ['zoom', 'graph.view.setScale(.9);'], // NEW
        ['scroll', 'graph.container.scrollLeft=12;graph.container.scrollTop=12;'] // NEW
    ]) { // NEW
        await evaluate(change + 'void 0;'); // NEW
        const arrows = await evaluate('checkArrowBadges()'); // NEW
        assert.equal(arrows.length, 4); // NEW
        for (const arrow of arrows) { // NEW
            assert.equal(arrow.layer, '10010', name); assert.equal(arrow.visible, true, name); // NEW
            assert.equal(arrow.top, true, name + ': arrow must receive pointer input'); // NEW
            assert.equal(arrow.badgeBehind, true, name + ': status badge must paint behind arrow'); // NEW
        } // NEW
        if (name === 'scroll') assert.deepEqual(await evaluate('[graph.container.scrollLeft,graph.container.scrollTop]'), [12, 12]); // NEW
    } // NEW
    const outside = (await evaluate('checkArrowBadges()'))[1]; // NEW
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x: outside.outsideX, y: outside.y }); // NEW
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', x: outside.outsideX, y: outside.y, button: 'left', buttons: 1, clickCount: 1 }); // NEW
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', x: outside.outsideX, y: outside.y, button: 'left', buttons: 0, clickCount: 1 }); // NEW
    await delay(50); assert.equal(await evaluate('badgeClicks'), 1, 'uncovered badge remains clickable'); // NEW
    await evaluate('graph.view.setScale(1);scrollFixture.remove();graph.container.style.overflow="hidden";graph.container.scrollLeft=0;graph.container.scrollTop=0;graph.clearSelection();ui.hoverIcons.reset();void 0;'); // NEW: cancel pending hover updates before starting the next native gesture.
    await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // NEW: settle the scroll reset before restoring native arrows.
    return (await evaluate('checkArrowBadges()'))[3]; // NEW: view changes can change the final native arrow coordinates.
} // NEW

/** Real hover-arrow and Sidebar drag handlers must commit paintable edges with cluster filtering installed. */ // CHANGE
async function verifyLooseEdgeGestures(evaluate, win, snapshot) { // CHANGE
    const mouse = async (type, x, y) => { // CHANGE
        const input = { type, x, y }; // CHANGE
        if (type !== 'mouseMoved') Object.assign(input, { button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 }); // CHANGE
        await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', input); await delay(50); // CHANGE
    }; // CHANGE
    const arrow = (name = 'arrowRight') => evaluate(`(() => {ui.hoverIcons.reset();ui.hoverIcons.setCurrentState(graph.view.getState(looseSource));ui.hoverIcons.repaint();ui.hoverIcons.setDisplay('');const r=ui.hoverIcons[${JSON.stringify(name)}].getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),width:r.width};})()`); // CHANGE
    await evaluate(` // CHANGE
        graph.clearSelection();ui.hoverIcons.reset();graph.removeCells(graph.getChildCells(graph.getDefaultParent())); // CHANGE
        window.looseSource=graph.insertVertex(null,'loose-source','Drag to a loose end',140,140,180,70,'rounded=1;whiteSpace=wrap;html=1;fillColor=#ffffff;fontSize=16;'); // CHANGE
        window.edgeFacts=cell=>{const state=graph.view.getState(cell);return {id:cell?.id,source:cell?.source?.id||null,target:cell?.target?.id||null,painted:!!state?.shape?.node?.isConnected,points:state?.absolutePoints?.map(p=>p&&({x:p.x,y:p.y})),geometry:cell?.geometry&&JSON.parse(JSON.stringify(cell.geometry))};}; // CHANGE: report plain facts across Electron IPC, not native objects containing helper functions.
        undo.clear();graph.moveCells([looseSource],20,0);void 0; // CHANGE: retain a preceding edit to verify the reported Undo sequence.
    `); // CHANGE
    await mouse('mouseMoved', 250, 175); await delay(600); // CHANGE: establish the native hover target before moving from the shape to its arrow.
    const start = await arrow(); assert.ok(start.width > 0); // CHANGE
    await snapshot('loose-before-drag'); // CHANGE
    await mouse('mouseMoved', start.x, start.y); // CHANGE
    await mouse('mousePressed', start.x, start.y); // CHANGE
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 520, y: 250, button: 'left', buttons: 1 }); await delay(80); // CHANGE
    assert.equal(await evaluate('!!graph.connectionHandler.shape'), true, 'drag must produce a native preview: ' + JSON.stringify(await evaluate('({started:!!graph.connectionHandler.first,previous:graph.connectionHandler.previous?.cell.id,mouseDown:graph.isMouseDown,active:!!ui.hoverIcons.activeArrow,error:graph.connectionHandler.error})'))); // CHANGE
    await mouse('mouseReleased', 520, 250); // CHANGE
    const dragged = await evaluate('window.draggedLoose=graph.getSelectionCell();edgeFacts(draggedLoose)'); // CHANGE
    assert.equal(dragged.source, 'loose-source'); assert.equal(dragged.target, null); assert.equal(dragged.painted, true); assert.ok(dragged.geometry.targetPoint); // CHANGE
    assert.equal(await evaluate('undo.history.length'), 2); await snapshot('loose-drag-connected-source'); // CHANGE
    await evaluate('undo.undo();void 0;'); assert.deepEqual(await evaluate('[!!graph.model.getCell(draggedLoose.id),looseSource.geometry.x]'), [false, 160]); // CHANGE
    await evaluate('undo.undo();void 0;'); assert.equal(await evaluate('looseSource.geometry.x'), 140); // CHANGE
    await evaluate('undo.redo();undo.redo();void 0;'); assert.equal((await evaluate('edgeFacts(draggedLoose)')).painted, true); // CHANGE

    // Build one palette entry with native Sidebar handlers; omit only unrelated thumbnail and palette catalog initialization. // CHANGE
    const paletteStart = await evaluate(`(() => { // CHANGE
        ui.hoverIcons.reset();graph.clearSelection(); // CHANGE
        window.edgePalette=document.createElement('div');edgePalette.style.cssText='position:fixed;left:12px;top:12px;z-index:11000;padding:8px;background:white;border:1px solid #94a3b8;';document.body.appendChild(edgePalette); // CHANGE
        const button=document.createElement('button');button.textContent='Drag palette edge';button.style.cssText='width:150px;height:34px;';edgePalette.appendChild(button); // CHANGE
        const template=new mxCell('',new mxGeometry(),'edgeStyle=orthogonalEdgeStyle;endArrow=block;strokeWidth=2;');template.setEdge(true);template.geometry.relative=true;template.geometry.setTerminalPoint(new mxPoint(0,0),true);template.geometry.setTerminalPoint(new mxPoint(140,50),false); // CHANGE
        const sidebar=Object.create(Sidebar.prototype);sidebar.editorUi=ui;sidebar.container=edgePalette;sidebar.livePreview=false; // CHANGE
        const preview=document.createElement('div');preview.style.cssText='width:140px;height:50px;border-top:2px solid #475569;'; // CHANGE
        window.paletteDrag=sidebar.createDragSource(button,sidebar.createDropHandler([template],false,true,new mxRectangle(0,0,140,50)),preview,[template],new mxRectangle(0,0,140,50)); // CHANGE
        sidebar.addClickHandler(button,paletteDrag,[template]);const r=button.getBoundingClientRect();undo.clear();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}; // CHANGE
    })()`); // CHANGE
    await mouse('mouseMoved', paletteStart.x, paletteStart.y); await mouse('mousePressed', paletteStart.x, paletteStart.y); // CHANGE
    for (const [x, y] of [[220, 75], [380, 350], [540, 450]]) { await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 }); await delay(70); } // CHANGE
    assert.equal(await evaluate('!!paletteDrag.currentGraph'), true, 'palette drag must enter the real graph'); // CHANGE
    await mouse('mouseReleased', 540, 450); // CHANGE
    const palette = await evaluate('window.paletteLoose=graph.getSelectionCell();edgeFacts(paletteLoose)'); // CHANGE
    assert.equal(palette.source, null); assert.equal(palette.target, null); assert.equal(palette.painted, true); // CHANGE
    assert.ok(palette.geometry.sourcePoint); assert.ok(palette.geometry.targetPoint); assert.equal(await evaluate('undo.history.length'), 1); // CHANGE
    await snapshot('loose-palette-drag'); // CHANGE
    await evaluate('undo.undo();undo.redo();void 0;'); assert.equal((await evaluate('edgeFacts(paletteLoose)')).painted, true); // CHANGE

    await evaluate(`graph.clearSelection();ui.hoverIcons.reset();window.looseSource=graph.insertVertex(null,'click-source','Click to connect',650,140,180,70,'rounded=1;whiteSpace=wrap;html=1;fillColor=#ffffff;fontSize=16;');void 0;`); // CHANGE: use an unoccupied source so native clicking cannot select the earlier dragged edge.
    await mouse('mouseMoved', 740, 175); await delay(600); const clickStart = await arrow('arrowDown'); await evaluate('undo.clear();void 0;'); // CHANGE
    await mouse('mouseMoved', clickStart.x, clickStart.y); await mouse('mousePressed', clickStart.x, clickStart.y); await mouse('mouseReleased', clickStart.x, clickStart.y); // CHANGE
    const clicked = await evaluate(`(() => {const cell=graph.model.getEdges(looseSource).find(cell=>cell.source===looseSource);window.clickedConnection=cell;return edgeFacts(cell);})()`); // CHANGE: native click-to-connect selects its newly cloned target vertex, not the new edge.
    assert.equal(clicked.source, 'click-source', JSON.stringify({ clicked, clickStart })); assert.ok(clicked.target); assert.notEqual(clicked.id, dragged.id); assert.equal(clicked.painted, true); assert.equal(await evaluate('undo.history.length'), 1); // CHANGE
    await evaluate('undo.undo();undo.redo();void 0;'); assert.equal((await evaluate('edgeFacts(clickedConnection)')).painted, true); // CHANGE
    await snapshot('loose-click-to-connect'); // CHANGE

    const saved = await evaluate('ui.hoverIcons.reset();graph.clearSelection();window.savedLooseDiagram=ui.getFileData();savedLooseDiagram'); // CHANGE
    fs.writeFileSync(path.join(output, 'loose-edges.drawio'), saved); // CHANGE: a retained reproduction verifies recovery without touching user diagrams.
    await evaluate(`(() => {const savedDocument=mxUtils.parseXml(savedLooseDiagram);graph.model.setRoot(new mxCodec(savedDocument).decode(savedDocument.documentElement).getRoot());graph.refresh();})()`); // CHANGE
    const restored = await evaluate(`[${JSON.stringify(dragged.id)},${JSON.stringify(palette.id)},${JSON.stringify(clicked.id)}].map(id=>edgeFacts(graph.model.getCell(id)))`); // CHANGE
    assert.ok(restored.every(cell => cell.painted)); await snapshot('loose-saved-diagram-reopened'); // CHANGE
    return { dragged: dragged.id, palette: palette.id, clicked: clicked.id, restored: restored.every(cell => cell.painted) }; // CHANGE
} // CHANGE

app.whenReady().then(async () => { // NEW
    const win = new BrowserWindow({ show: false, width: 1000, height: 720, webPreferences: { sandbox: false, backgroundThrottling: false } }); // NEW
    win.webContents.on('console-message', event => { if (event.message && /Error/.test(event.message)) console.error('RENDERER: ' + event.message); }); // CHANGE
    const evaluate = source => win.webContents.executeJavaScript(source); // NEW
    async function snapshot(name) { await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); await delay(50); fs.mkdirSync(output, { recursive: true }); fs.writeFileSync(path.join(output, name + '.png'), (await win.webContents.capturePage()).toPNG()); } // CHANGE
    try { // NEW
        await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<!doctype html><html><body style="margin:0;background:#f6faf5"><div id="graph" style="position:relative;width:100vw;height:100vh;overflow:hidden"></div></body></html>')); // NEW
        await evaluate('window.mxLoadResources=false;window.mxLoadStylesheets=false;window.urlParams={};'); // NEW
        await evaluate(fs.readFileSync(path.join(webapp, 'js/trellis-personal-preferences.js'), 'utf8') + '\n;void 0;'); // NEW
        await evaluate(fs.readFileSync(path.join(webapp, 'js/app.min.js'), 'utf8') + '\n;void 0;'); // NEW
        await evaluate(` // NEW
            const style=document.createElement('style');style.textContent=${JSON.stringify(fs.readFileSync(path.join(webapp, 'mxgraph/css/common.css'), 'utf8') + '\n' + fs.readFileSync(path.join(webapp, 'styles/grapheditor.css'), 'utf8'))};document.head.appendChild(style); // NEW
            window.graph=new Graph(document.getElementById('graph')); // NEW
            graph.view.getCanvas().ownerSVGElement.style.position='absolute'; // NEW
            const editor=new mxEventSource();editor.graph=graph; // CHANGE
            window.ui={editor,menus:{get:()=>null},actions:{get:()=>null,addAction:()=>({})},hoverIcons:new HoverIcons(graph),hideShapePicker:()=>{}}; // CHANGE
            ui.getXmlFileData=()=>new mxCodec().encode(graph.model);ui.getFileData=()=>mxUtils.getXml(ui.getXmlFileData());window.Draw={loadPlugin:fn=>fn(ui)};void 0; // CHANGE
        `); // NEW
        await evaluate(fs.readFileSync(path.join(webapp, 'js/trellis-local-view.js'), 'utf8') + '\n;TrellisLocalView.install(ui);void 0;'); // CHANGE
        await evaluate(require('./fixture-source.cjs').pluginRuntime());
        await evaluate(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Modules_Standalone.js'), 'utf8') + '\n;void 0;'); // CHANGE: native connection tests must exercise the cluster filter that caused loose edges to disappear.
        await evaluate(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8') + '\n;void 0;'); // NEW
        await evaluate(` // NEW
            graph.setConnectable(true);graph.setPanning(false);graph.gridEnabled=false;graph.graphHandler.guidesEnabled=false; // NEW
            window.a=graph.insertVertex(null,'a','Source',140,140,120,70,'rounded=1;whiteSpace=wrap;html=1;fillColor=#ffffff;fontSize=16;'); // NEW
            window.b=graph.insertVertex(null,'b','Destination',500,140,120,70,'rounded=1;whiteSpace=wrap;html=1;fillColor=#ffffff;fontSize=16;'); // NEW
            graph.model.beginUpdate();try{window.edge=graph.insertEdge(null,'u','',a,b,'edgeStyle=orthogonalEdgeStyle;rounded=0;endArrow=block;strokeWidth=2;');const geo=edge.geometry.clone();geo.points=[new mxPoint(200,360),new mxPoint(560,360)];graph.model.setGeometry(edge,geo);}finally{graph.model.endUpdate();} // NEW
            window.undo=new mxUndoManager();graph.model.addListener(mxEvent.UNDO,(_s,e)=>undo.undoableEditHappened(e.getProperty('edit'))); // NEW
            window.read=()=>{const s=graph.view.getState(edge);return {points:s.absolutePoints.map(p=>({x:p.x,y:p.y})),painted:s.shape.points.map(p=>({x:p.x,y:p.y})),target:{x:b.geometry.x,y:b.geometry.y},style:edge.style,live:!!graph.graphHandler.livePreviewUsed};};void 0; // NEW
        `); // NEW
        win.webContents.focus(); await snapshot('before'); const before = await evaluate('read()'); // NEW
        win.webContents.sendInputEvent({ type: 'mouseDown', x: 560, y: 175, button: 'left', clickCount: 1 }); await delay(40); // NEW
        win.webContents.sendInputEvent({ type: 'mouseMove', x: 590, y: 190, button: 'left', modifiers: ['leftButtonDown'] }); await delay(40); // NEW
        win.webContents.sendInputEvent({ type: 'mouseMove', x: 650, y: 220, button: 'left', modifiers: ['leftButtonDown'] }); await delay(60); // NEW
        await snapshot('drag-preview'); const preview = await evaluate('read()'); assert.equal(preview.live, true, 'native gesture must use live preview'); assert.deepEqual(preview.target, before.target); // CHANGE: settle native mouse dispatch and painting before recording the final preview.
        assert.equal(preview.painted.length, 4); assert.ok(Math.abs(preview.painted[2].x - preview.painted[3].x) < 0.1); // NEW
        win.webContents.sendInputEvent({ type: 'mouseUp', x: 650, y: 220, button: 'left', clickCount: 1 }); await delay(80); // CHANGE
        const committed = await evaluate('read()'); assert.equal(committed.points.length, 4); assert.ok(committed.target.x > before.target.x); // NEW
        assert.ok(Math.abs(committed.points[3].x - committed.target.x - 60) < 0.1); assert.equal(committed.points[1].y, 360); // NEW
        assert.deepEqual(committed.painted, preview.painted); assert.equal(await evaluate('undo.history.length'), 1); await snapshot('committed'); // NEW
        await evaluate('undo.undo();void 0;'); assert.deepEqual((await evaluate('read()')).points, before.points); // NEW
        await evaluate('undo.redo();void 0;'); assert.deepEqual((await evaluate('read()')).points, committed.points); // NEW
        let arrow = await evaluate(`(() => { // CHANGE
            graph.connectionArrowsEnabled=true; // CHANGE: this native arrow scenario explicitly enables the drawing view that UI cleanup hides by default.
            graph.removeCells(graph.getChildCells(graph.getDefaultParent()));graph.clearSelection(); // NEW
            window.c=graph.insertVertex(null,'c','Drag from left',500,300,150,80,'rounded=1;whiteSpace=wrap;html=1;fillColor=#ffffff;fontSize=16;'); // NEW
            window.d=graph.insertVertex(null,'d','Arrive at bottom',140,140,150,80,'rounded=1;whiteSpace=wrap;html=1;fillColor=#ffffff;fontSize=16;'); // NEW
            ui.hoverIcons.setCurrentState(graph.view.getState(c));ui.hoverIcons.repaint();ui.hoverIcons.setDisplay('');undo.clear(); // CHANGE
            const r=ui.hoverIcons.arrowLeft.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),width:r.width}; // NEW
        })()`); assert.ok(arrow.width > 0, 'the native hover arrow must be visible: ' + JSON.stringify(arrow)); // CHANGE
        win.webContents.debugger.attach('1.3'); // NEW
        arrow = await verifyArrowBadgeLayering(evaluate, win); // NEW: leave the overlap in place for the native connection gesture below.
        await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x: arrow.x, y: arrow.y }); await delay(60); // CHANGE
        const arrowStart = await evaluate(`({state:ui.hoverIcons.currentState?.cell.id,active:ui.hoverIcons.activeArrow===ui.hoverIcons.arrowLeft,hit:document.elementFromPoint(${arrow.x},${arrow.y})?.outerHTML.slice(0,300),mouseDown:graph.isMouseDown})`); // CHANGE: distinguish native hit targeting from connection-handler routing when a gesture fails.
        await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', x: arrow.x, y: arrow.y, button: 'left', buttons: 1, clickCount: 1 }); await delay(40); // CHANGE
        await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 430, y: 340, button: 'left', buttons: 1 }); await delay(60); // CHANGE
        await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 215, y: 220, button: 'left', buttons: 1 }); await delay(100); // CHANGE
        const arrowPreview = await evaluate(`(() => {const h=graph.connectionHandler;if(!h.edgeState||!h.edgeState.absolutePoints)throw new Error('The hover-arrow gesture must produce a routed preview. '+JSON.stringify({start:${JSON.stringify(arrowStart)},state:ui.hoverIcons.currentState?.cell.id,active:!!ui.hoverIcons.activeArrow,mouseDown:graph.isMouseDown,first:h.first,previous:h.previous?.cell.id,shape:!!h.shape,error:h.error}));return {style:h.edgeState.style,points:h.edgeState.absolutePoints.map(p=>({x:p.x,y:p.y}))};})()`); // CHANGE
        assert.equal(arrowPreview.style.sourcePortConstraint, 'west'); assert.equal(arrowPreview.style.targetPortConstraint, 'south'); // NEW
        await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 215, y: 220, button: 'left', buttons: 0, clickCount: 1 }); await delay(80); // CHANGE
        const arrowCommitted = await evaluate(`(() => {window.edge=graph.getSelectionCell();return {source:edge.source.id,target:edge.target.id,style:graph.getCurrentCellStyle(edge),points:graph.view.getState(edge).absolutePoints.map(p=>({x:p.x,y:p.y}))};})()`); // NEW
        assert.equal(arrowCommitted.source, 'c'); assert.equal(arrowCommitted.target, 'd'); assert.equal(arrowCommitted.style.sourcePortConstraint, 'west'); assert.equal(arrowCommitted.style.targetPortConstraint, 'south'); // NEW
        assert.deepEqual(arrowCommitted.points, arrowPreview.points); assert.equal(await evaluate('undo.history.length'), 1); // NEW
        assert.equal(await evaluate('badgeClicks'), 1, 'connecting through an overlap must not activate its badge'); // NEW
        await evaluate('badgeFixtures.forEach(layer=>layer.remove());void 0;'); // NEW
        const clearanceState = await evaluate(`(() => {const geo=edge.geometry.clone();geo.points=[new mxPoint(500,540),new mxPoint(215,540)];graph.model.setGeometry(edge,geo);const s=graph.view.getState(edge);return {points:s.absolutePoints.map(p=>({x:p.x,y:p.y})),painted:s.shape.points.map(p=>({x:p.x,y:p.y}))};})()`); // CHANGE
        const clearance = clearanceState.points; assert.deepEqual(clearanceState.painted, clearance, 'the SVG renderer must paint the corrected clearance bends'); // NEW
        assert.equal(clearance[0].x, 500); assert.equal(clearance[0].y, 340); assert.ok(clearance[1].x < 500, 'the first segment must leave left'); assert.equal(clearance[1].y, 340); // CHANGE
        assert.ok(clearance.some(p=>p.y===540), 'the crossbar must stay at y=540'); await snapshot('chosen-sides-clearance'); // CHANGE
        const looseEdges = await verifyLooseEdgeGestures(evaluate, win, snapshot); // CHANGE
        console.log('EDGE_ATTACHMENT_RESULT:' + JSON.stringify({ ok: true, preview: preview.painted, committed: committed.points, arrowDeparture: arrowCommitted.style.sourcePortConstraint, arrowArrival: arrowCommitted.style.targetPortConstraint, looseEdges, screenshots: output })); // CHANGE
        win.destroy(); app.exit(0); // NEW
    } catch (error) { console.error(error.stack || error); win.destroy(); app.exit(1); } // NEW
}); // NEW
