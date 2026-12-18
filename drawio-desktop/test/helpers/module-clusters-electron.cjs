const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const path = require('node:path'); // NEW
const os = require('node:os'); // NEW
const http = require('node:http'); // NEW
const { execFileSync } = require('node:child_process'); // NEW
const { app, BrowserWindow } = require('electron'); // NEW
const webapp = path.resolve(__dirname, '../../drawio/src/main/webapp'); // NEW
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-clusters-'))); // NEW
app.commandLine.appendSwitch('disable-background-timer-throttling'); // NEW
app.commandLine.appendSwitch('disable-renderer-backgrounding'); // NEW
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,IntensiveWakeUpThrottling'); // NEW
app.commandLine.appendSwitch('js-flags', '--expose-gc'); // NEW: release generated fixture intermediates before timing a real decode.
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // NEW: use the repository's stable isolated-test renderer on this Windows host.
if (process.argv.includes('--benchmark')) throw Error('The 5,000-garden single-project benchmark is retired; use community and shared-save qualification.'); // CHANGE
const baseline = process.argv.includes('--baseline'); // NEW
const selector = process.argv.includes('--selector'); // NEW: reuse the real graph/dashboard fixture for the combined garden selector.
let server; // NEW

/** Use a private loopback origin so preference tests exercise real localStorage. */ // NEW
async function initialize(win) { // NEW
    server = http.createServer((_request, response) => { response.setHeader('Content-Type', 'text/html'); response.end('<!doctype html><body style="margin:0"><div id="graph" style="position:absolute;inset:40px;overflow:auto"></div></body>'); }); // NEW
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); // NEW
    await win.loadURL('http://127.0.0.1:' + server.address().port); // NEW
    const run = script => { if(process.argv.includes('--trace'))console.log('RUN:',script.slice(0,90).replace(/\s+/g,' '));return win.webContents.executeJavaScript(script); }; // NEW
    await run('window.mxLoadResources=false;window.mxLoadStylesheets=false;'); // NEW
    await run(fs.readFileSync(path.join(webapp, 'mxgraph/mxClient.js'), 'utf8')); // NEW
    await run('window.urlParams={grid:"0"};window.DOM_PURIFY_CONFIG={};window.Editor=function(){};window.EditorUi=function(){};void 0;'); // NEW: use the production Graph class without returning a function across Electron IPC.
    await run(fs.readFileSync(path.join(webapp, 'js/sanitizer/purify.min.js'), 'utf8') + '\n;void 0;'); // NEW
    await run(fs.readFileSync(path.join(webapp, 'js/grapheditor/Graph.js'), 'utf8') + '\n;void 0;'); // NEW
    await run(` // NEW
        window.errors=[]; window.addEventListener('error',event=>errors.push(event.message)); // NEW
        window.graph=new Graph(document.getElementById('graph')); // NEW
        graph.useCssTransforms=true;graph.currentScale=1;graph.currentTranslate=new mxPoint(0,0); // NEW: match the desktop editor's normal pan/zoom path.
        graph.setHtmlLabels(true); graph.setGridEnabled(false); // NEW
        graph.getCurrentCellStyle=cell=>graph.getCellStyle(cell); // NEW
        graph.getCompositeParent=cell=>cell; graph.isSpecialColor=()=>-1; // NEW
        graph.convertValueToString=cell=>cell.getAttribute?.('label')||String(cell.value||''); // NEW
        window.editor=new mxEventSource(); editor.graph=graph; // NEW
        window.ui={editor,actions:{get:()=>null,addAction:()=>({})},getCurrentFile:()=>({}),alert:message=>{throw Error(message);}}; // NEW
        ui.getFileData=()=>mxUtils.getXml(new mxCodec().encode(graph.model)); // NEW
        ui.downloadRequestBuilder=(filename,format)=>({format,xml:ui.getFileData(),from:3,to:4,allPages:1}); // NEW
        window.Trellis={users:{getDiagramKey:()=> 'cluster-test',getCurrentUser:()=>({id:'test-user'})}}; // NEW
        window.TrellisContextMenu={install(){},register(){}}; // NEW
        window.Draw={loadPlugin:callback=>callback(ui)}; // NEW
        window.frames=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))); // NEW
        window.valueDocument=mxUtils.createXmlDocument(); // NEW
        window.value=attributes=>{const node=valueDocument.createElement('object');Object.entries(attributes).forEach(([key,text])=>node.setAttribute(key,String(text)));return node;}; // NEW
        window.makeModule=(id,x=0,attributes={},parent=graph.getDefaultParent())=>{ // NEW
            const cell=new mxCell(value({label:id,...attributes}),new mxGeometry(x,50,180,120),'swimlane;module=1;html=1;collapsible=1;'); // NEW
            cell.id=id;cell.vertex=true;cell.collapsed=true;graph.model.add(parent,cell);return cell; // NEW
        }; // NEW
        window.makeContent=(parent,id,attributes={})=>{ // NEW
            const cell=new mxCell(value({label:id,...attributes}),new mxGeometry(10,30,30,20),'html=1;'); // NEW
            cell.id=id;cell.vertex=true;graph.model.add(parent,cell);return cell; // NEW
        }; // NEW
        window.write=(cell,attrs)=>{const node=cell.value.cloneNode(true);Object.entries(attrs).forEach(([key,text])=>node.setAttribute(key,String(text)));graph.model.setValue(cell,node);}; // NEW
        window.undo=new mxUndoManager(); graph.model.addListener(mxEvent.UNDO,(_sender,event)=>undo.undoableEditHappened(event.getProperty('edit'))); // NEW
        void 0; // NEW
    `); // NEW
    if (selector) { // NEW: install the production appearance API without unrelated editor cleanup callbacks.
        await run('window.Draw.loadPlugin=()=>{};void 0;'); await run((fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/js/trellis-personal-preferences.js'), 'utf8') + '\n' + fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8'))); await run('window.Draw.loadPlugin=callback=>callback(ui);void 0;'); // NEW
        await run(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Trellis_Inventories.js'), 'utf8')); // NEW
    } // NEW
    if (!baseline) await run(fs.readFileSync(path.join(webapp, 'js/trellis-personal-preferences.js'), 'utf8') + '\n' + fs.readFileSync(path.join(webapp, 'js/trellis-settings.js'), 'utf8') + '\n;void 0;'); // CHANGE: configurable module limits use the shipped local preference controller.
    if (!baseline) await run(fs.readFileSync(path.join(webapp, 'js/trellis-local-view.js'), 'utf8'));
    await run(require('./fixture-source.cjs').pluginRuntime());
    for (const name of ['Modules_Standalone.js', 'Garden_Dashboard.js', 'Vertex_Linking_Standalone.js']) { // NEW
        const source = baseline ? execFileSync('git', ['show', 'HEAD:drawio-desktop/drawio/src/main/webapp/plugins/garden_planner_plugins/' + name], { cwd: path.resolve(__dirname, '../../..'), encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }) : fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins', name), 'utf8'); // NEW
        await run(source + '\n//# sourceURL=' + name); // NEW
    } // NEW
    await run('window.clusters=graph.__trellisModules.clusters;frames()'); // NEW
    return run; // NEW
} // NEW

/** Exercise name updates and picker behavior through the full dashboard's native model/selection listeners. */ // NEW
async function selectorBehavior(run, win) { // NEW
    const output = path.resolve(__dirname, '../../.test-artifacts/garden-selector'); fs.mkdirSync(output, { recursive: true }); // NEW
    win.webContents.debugger.attach('1.3'); await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }); // NEW: offscreen windows need page-focus emulation to emit native focusin events.
    async function capture(name) { await run('frames()'); fs.writeFileSync(path.join(output, name + '.png'), (await win.webContents.capturePage()).toPNG()); } // NEW
    function key(keyCode) { win.webContents.focus(); win.webContents.sendInputEvent({ type: 'keyDown', keyCode }); if (keyCode === 'Return') win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode }); } // NEW
    await run('window.picker=()=>document.querySelector(".trellis-garden-dashboard-picker-button");window.pickerName=()=>picker().querySelector(".trellis-garden-dashboard-picker-name").textContent;window.createButton=()=>document.querySelector(".trellis-garden-dashboard-create-garden");frames()'); // NEW
    assert.equal(await run('pickerName()'), 'Select garden…'); assert.equal(await run('getComputedStyle(picker().parentElement).display'), 'none'); assert.notEqual(await run('getComputedStyle(createButton()).display'), 'none'); // NEW
    await run('window.garden=makeModule("selector-garden",0,{garden_module:1,label:"Kitchen garden",city_id:"1",city_name:"Langley"});graph.setSelectionCell(garden);frames()'); // NEW
    assert.equal(await run('pickerName()'), 'Kitchen garden'); assert.equal(await run('picker().title'), 'Select garden: Kitchen garden'); assert.equal(await run('picker().getAttribute("aria-label")'), 'Select garden: Kitchen garden'); // NEW
    assert.equal(await run('document.querySelectorAll(".trellis-garden-dashboard-picker-button").length'), 1); assert.equal(await run('!!document.querySelector(".trellis-garden-dashboard-active-garden")'), false); // NEW
    assert.equal(await run('picker().classList.contains("trellis-button-open")'), true); assert.equal(await run('getComputedStyle(picker()).fontWeight'), '700'); // NEW
    await run('write(garden,{label:"Renamed kitchen garden"});frames()'); assert.equal(await run('pickerName()'), 'Renamed kitchen garden'); // NEW
    await run('graph.setSelectionCell(null);frames()'); assert.equal(await run('pickerName()'), 'Renamed kitchen garden'); // NEW: a sole garden remains the context without a selected cell.
    await run('window.workspaceSummary={total:3,hidden:false,boards:[]};graph.__trellisTaskManager={unseenCreatedSummaryForGarden:()=>workspaceSummary,listBoardsForGarden:()=>[],setActiveDashboardContext(){}};window.workspaceGroup=()=>document.querySelector(".trellis-garden-workspace-switcher");window.workspaceButton=name=>workspaceGroup().querySelector(\'[data-workspace="\'+name+\'"]\');window.workspaceBadge=()=>workspaceButton("tasks").querySelector(".trellis-garden-workspace-task-badge");void 0;'); // CHANGE: use production selection/rendering with a deterministic task-notification boundary.
    for (const workspace of ['garden', 'tasks', 'team', 'roadmap']) { // NEW
        await run(workspace === 'garden' ? 'graph.setSelectionCell(garden);frames()' : `window.companion=makeModule('selector-${workspace}',300,{${workspace === 'tasks' ? 'task' : workspace}_module:1,trellis_garden_module_id:garden.id});graph.setSelectionCell(companion);frames()`); // NEW
        assert.equal(await run('pickerName()'), 'Renamed kitchen garden'); assert.equal(await run('picker().disabled'), false); // NEW
        assert.equal(await run(`workspaceButton(${JSON.stringify(workspace)}).getAttribute('aria-pressed')`), 'true'); assert.equal(await run('workspaceGroup().querySelectorAll(".trellis-button-active").length'), 1); assert.equal(await run('workspaceGroup().classList.contains("trellis-mode-toggle")'), true); // CHANGE
        await run('picker().click();frames()'); assert.equal(await run('picker().getAttribute("aria-expanded")'), 'true'); key('Escape'); await run('frames()'); assert.equal(await run('document.activeElement===picker()'), true); // NEW
    } // NEW
    await run('workspaceButton("garden").focus();void 0;'); key('Return'); await run('frames()'); assert.equal(await run('graph.getSelectionCell()===garden'), true); // CHANGE: native activation retains the existing Garden navigation path.
    await run('workspaceButton("tasks").focus();void 0;'); win.webContents.focus(); win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Space' }); win.webContents.sendInputEvent({ type: 'char', keyCode: ' ' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Space' }); await run('frames()'); assert.equal(await run('workspaceButton("tasks").getAttribute("aria-pressed")'), 'true'); // CHANGE
    for (const summary of [{ total: 0 }, { total: 8, hidden: true }, { total: 1234567, hidden: false }]) { // CHANGE
        await run(`workspaceSummary=${JSON.stringify({ boards: [], ...summary })};graph.clearSelection();graph.setSelectionCell(garden);frames()`); // CHANGE
        assert.equal(await run('getComputedStyle(workspaceBadge()).display==="none"'), !summary.total || !!summary.hidden); // CHANGE
        if (summary.total && !summary.hidden) assert.equal(await run('workspaceBadge().textContent'), String(summary.total)); // CHANGE
    } // CHANGE
    await run('workspaceSummary={total:3,hidden:false,boards:[]};graph.clearSelection();graph.setSelectionCell(garden);frames()'); // CHANGE
    await run('graph.setSelectionCell(garden);window.other=makeModule("selector-other",600,{garden_module:1,label:"Other garden",city_id:"1",city_name:"Langley"});frames()'); // NEW
    await run('graph.foldCells(false,false,[garden]);frames()');
    await run('picker().click();frames()'); await run('document.querySelector(\'[data-garden-cell-id="selector-other"]\').click();frames()'); assert.equal(await run('pickerName()'), 'Other garden'); // NEW
    assert.deepEqual(await run('[garden.collapsed,other.collapsed]'), [true,false]);
    await run('graph.foldCells(false,false,[garden]);graph.setSelectionCell(garden);frames()');
    assert.deepEqual(await run('[garden.collapsed,other.collapsed]'), [false,false]);
    await run('workspaceButton("garden").click();frames()');
    assert.deepEqual(await run('[garden.collapsed,other.collapsed]'), [false,true]);
    await run('graph.clearSelection();frames()'); assert.equal(await run('pickerName()'), 'Select garden…'); assert.equal(await run('picker().disabled'), false); // NEW
    await run('picker().click();frames()'); assert.equal(await run('!!document.querySelector(".trellis-garden-dashboard-city-select")'), false); key('Escape'); await run('frames()'); // NEW
    await run('graph.setSelectionCell(garden);window.longName="Community garden with a very long name that must truncate without hiding the dropdown arrow";write(garden,{label:longName});frames()'); // NEW
    const geometry = await run('(()=>{const p=picker(),name=p.firstElementChild,arrow=p.lastElementChild,r=p.getBoundingClientRect(),a=arrow.getBoundingClientRect();return {width:r.width,clipped:name.scrollWidth>name.clientWidth,arrowVisible:a.width>0&&a.left>=r.left&&a.right<=r.right,fullName:p.title==="Select garden: "+longName&&p.getAttribute("aria-label")==="Select garden: "+longName};})()'); // NEW
    assert.ok(geometry.width <= 230.1 && geometry.clipped && geometry.arrowVisible && geometry.fullName, JSON.stringify(geometry)); // NEW
    await run('picker().style.transition="none";void 0;'); // NEW: compare settled palette colors independently of hidden-window animation timing.
    for (const night of [false, true]) { // NEW
        await run('Trellis.ui.dialogTheme.setNightMode(' + night + ');for(const button of workspaceGroup().querySelectorAll("button"))button.style.transition="none";frames()'); assert.equal(await run('getComputedStyle(picker()).color'), night ? 'rgb(147, 197, 253)' : 'rgb(29, 78, 216)'); // CHANGE
        const appearance = await run('(()=>{const button=workspaceButton("garden"),badge=workspaceBadge(),tasks=workspaceButton("tasks"),b=badge.getBoundingClientRect(),t=tasks.getBoundingClientRect(),text=document.createRange();text.selectNodeContents(tasks.firstChild);return {background:getComputedStyle(button).backgroundColor,color:getComputedStyle(button).color,weight:getComputedStyle(button).fontWeight,border:getComputedStyle(button).borderLeftWidth,radius:getComputedStyle(workspaceGroup()).borderRadius,badgeInside:b.left>=text.getBoundingClientRect().right+5&&b.right<=t.right&&b.top>=t.top&&b.bottom<=t.bottom,noOverlap:b.right<=workspaceButton("team").getBoundingClientRect().left,badgeColor:getComputedStyle(badge).backgroundColor};})()'); // CHANGE
        assert.equal(appearance.background, night ? 'rgb(22, 66, 74)' : 'rgb(236, 254, 255)'); assert.equal(appearance.color, night ? 'rgb(103, 232, 249)' : 'rgb(21, 94, 117)'); assert.equal(appearance.weight, '700'); assert.equal(appearance.border, '0px'); assert.equal(appearance.radius, '4px'); assert.ok(appearance.badgeInside && appearance.noOverlap, JSON.stringify(appearance)); assert.equal(appearance.badgeColor, 'rgb(220, 38, 38)'); // CHANGE
        await capture(night ? 'midnight' : 'parchment'); // CHANGE
    } // NEW
    await win.setSize(480, 720); await run('frames()'); await capture('narrow-midnight'); // NEW
    assert.ok(await run('(()=>{const r=picker().getBoundingClientRect();return r.left>=0&&r.right<=innerWidth;})()')); // NEW
    assert.ok(await run('(()=>{const r=workspaceGroup().getBoundingClientRect();return r.left>=0&&r.right<=innerWidth;})()')); // CHANGE
    await run('workspaceGroup().style.maxWidth="160px";workspaceButton("roadmap").focus();frames()'); assert.ok(await run('workspaceGroup().scrollWidth>workspaceGroup().clientWidth&&workspaceGroup().scrollLeft>0')); // CHANGE: joined segments remain keyboard-reachable when space requires scrolling.
    await run('workspaceButton("tasks").focus();frames()'); assert.ok(await run('(()=>{const b=workspaceBadge().getBoundingClientRect(),g=workspaceGroup().getBoundingClientRect();return b.left>=g.left&&b.right<=g.right;})()')); // CHANGE
    assert.equal(await run('getComputedStyle(workspaceButton("tasks")).outlineOffset'), '-2px'); await run('workspaceGroup().style.maxWidth="";void 0;'); // CHANGE
    win.webContents.setZoomFactor(1.5); await run('frames()'); assert.ok(await run('(()=>{const r=workspaceGroup().getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1;})()')); await capture('workspace-zoomed'); win.webContents.setZoomFactor(1); await run('frames()'); // CHANGE: increased zoom must keep the joined workspace control within the viewport.
    await run('picker().focus();void 0;'); key('Space'); await run('frames()'); assert.equal(await run('picker().getAttribute("aria-expanded")'), 'true'); key('Escape'); await run('frames()'); // NEW
    key('Return'); await run('frames()'); assert.equal(await run('picker().getAttribute("aria-expanded")'), 'true'); // NEW
    await run('document.querySelector(".trellis-garden-dashboard-garden-search").focus();void 0;'); key('Tab'); await run('frames()'); assert.equal(await run('picker().getAttribute("aria-expanded")'), 'true'); // NEW: moving within the picker must preserve it.
    await run('window.outside=document.createElement("button");outside.textContent="Outside picker";outside.style.cssText="position:fixed;bottom:0;left:0";document.body.append(outside);outside.focus();void 0;'); assert.equal(await run('document.activeElement===outside'), true); assert.equal(await run('picker().getAttribute("aria-expanded")'), 'false', await run('JSON.stringify({focus:document.hasFocus(),popovers:document.querySelectorAll(".trellis-garden-dashboard-picker-popover").length})')); // NEW
    await run('picker().click();frames()'); await run('[...document.querySelectorAll("button")].find(button=>button.textContent==="Inventories ▾").click();frames()'); assert.equal(await run('picker().getAttribute("aria-expanded")'), 'false'); assert.equal(await run('document.querySelectorAll("[role=menu]").length'), 1); // NEW
    await run('picker().click();frames()'); assert.equal(await run('document.querySelectorAll("[role=menu]").length'), 0); key('Escape'); await run('frames()'); // NEW
    await run('graph.model.remove(other);graph.model.remove(garden);graph.clearSelection();frames()'); assert.equal(await run('pickerName()'), 'Select garden…'); assert.notEqual(await run('getComputedStyle(picker().parentElement).display'), 'none'); // NEW: companion modules still make city navigation available.
    await run('graph.model.beginUpdate();try{for(const cell of graph.getChildVertices(graph.getDefaultParent()))graph.model.remove(cell);}finally{graph.model.endUpdate();}frames()'); assert.equal(await run('getComputedStyle(picker().parentElement).display'), 'none'); assert.notEqual(await run('getComputedStyle(createButton()).display'), 'none'); // NEW
    assert.deepEqual(await run('errors'), []); console.log('GARDEN_SELECTOR_RESULT:' + JSON.stringify({ geometry, screenshots: output })); // NEW
} // NEW

/** Native transactions, renderer states and undo all run inside Chromium, without a model double. */ // NEW
async function behavior(run) { // NEW
    await run(` // NEW
        graph.model.beginUpdate(); // NEW
        try { // NEW
            window.a=makeModule('a',0,{garden_module:1,city_id:'1',city_name:'Springfield',region_name:'North'}); // NEW
            window.b=makeModule('b',300,{garden_module:1,city_id:'1',city_name:'Springfield',region_name:'North'}); // NEW
            window.c=makeModule('c',600,{garden_module:1,city_id:'2',city_name:'Springfield',region_name:'South'}); // NEW
            window.team=makeModule('team',200,{team_module:1,trellis_garden_module_id:'a'}); // NEW
            window.nested=makeModule('nested',5,{},a); // NEW
            window.standalone=makeModule('standalone',900); // NEW
            window.leaf=makeContent(a,'leaf'); // NEW
            window.otherLeaf=makeContent(c,'other-leaf'); // NEW
            write(leaf,{linkedTo:otherLeaf.id}); // NEW
        } finally {graph.model.endUpdate();} // NEW
        void 0; // NEW
    `); // NEW
    assert.deepEqual(await run('[clusters.snapshot().clusters,clusters.getCluster(a)===clusters.getCluster(team),clusters.getCluster(a)===clusters.getCluster(nested),clusters.getCluster(a)!==clusters.getCluster(c)]'), [4, true, true, true]); // NEW
    await run('graph.foldCells(false,false,[a]);graph.foldCells(false,false,[b]);graph.setSelectionCell(a);undo.clear();graph.foldCells(false,false,[c]);void 0;'); // NEW
    assert.deepEqual(await run('[a.collapsed,b.collapsed,c.collapsed,clusters.snapshot().expanded.length,undo.history.length]'), [false, true, false, 2, 1]); // NEW
    await run('undo.undo();void 0;'); // NEW
    assert.deepEqual(await run('[a.collapsed,b.collapsed,c.collapsed,clusters.snapshot().expanded.length]'), [false, false, true, 2]); // NEW
    await run('undo.redo();void 0;'); // NEW
    assert.deepEqual(await run('[a.collapsed,b.collapsed,c.collapsed]'), [false, true, false]); // NEW
    await run('graph.foldCells(true,false,[a,b,c]);graph.foldCells(false,false,[b,a,c]);void 0;'); // NEW
    assert.deepEqual(await run('[a.collapsed,b.collapsed,c.collapsed]'), [false, false, true]); // NEW
    await run('graph.foldCells(false,false,[nested]);graph.foldCells(false,false,[c]);graph.foldCells(false,false,[b]);void 0;'); // NEW
    assert.deepEqual(await run('[a.collapsed,nested.collapsed,clusters.snapshot().expanded.length]'), [true,true,2]); // NEW: eviction includes nested members and leaves no hidden expansion slot behind.
    await run('graph.foldCells(true,false,[a,b,c,nested]);graph.foldCells(false,false,[b,a]);void 0;'); // NEW
    await run('graph.setSelectionCell(a);graph.model.setCollapsed(c,false);void 0;'); // NEW
    assert.deepEqual(await run('[a.collapsed,b.collapsed,c.collapsed]'), [false,true,false]); // NEW: direct native collapse changes reveal their requested cluster before eviction.
    await run('write(b,{linkedTo:"c,missing"});write(c,{linkedTo:"b"});void 0;'); // NEW
    assert.equal(await run('clusters.getCluster(b)===clusters.getCluster(c)'), true); // NEW
    await run('write(c,{linkedTo:"a"});void 0;'); // NEW
    assert.equal(await run('clusters.getCluster(a)===clusters.getCluster(c)'), true); // NEW
    assert.deepEqual(await run('clusters.listGardens().map(cell=>cell.id)'), ['a','b','c']); // CHANGE: connected clusters must not reorder equal-name garden candidates.
    assert.deepEqual(await run('[clusters.isRendered(c),clusters.resolveFocus(c)===c]'), [true,true]); // CHANGE: connected components and focus are independent of legacy city metadata.
    await run('write(b,{linkedTo:""});write(c,{linkedTo:""});void 0;'); // NEW
    assert.equal(await run('clusters.getCluster(a)!==clusters.getCluster(c)'), true); // NEW
    await run('localStorage.setItem("trellis-cluster-city:cluster-test:default-page:user:test-user",JSON.stringify({city:"none",gardens:{none:"missing"}}));graph.clearSelection();editor.fireEvent(new mxEventObject("fileLoaded"));window.dispatchEvent(new Event("trellisUsersSessionChanged"));graph.view.validate();void 0;'); // CHANGE
    assert.deepEqual(await run('[!!graph.view.getState(a),!!graph.view.getState(c),clusters.isRendered(standalone),typeof clusters.setCity]'), [true,true,true,'undefined']); // CHANGE: stale city preferences and legacy module geography cannot exclude modules.
    await run('localStorage.setItem("trellis-cluster-city:cluster-test:default-page:user:second",JSON.stringify({city:"id:2"}));localStorage.setItem("trellis.gardenDashboard.lastGarden.v1:cluster-test:default-page:user:second","b");graph.clearSelection();Trellis.users.getCurrentUser=()=>({id:"second"});window.dispatchEvent(new Event("trellisUsersSessionChanged"));void 0;'); // CHANGE
    assert.deepEqual(await run('[clusters.resolveFocus().id,clusters.snapshot().rendered.length]'), ['b',4]); // CHANGE: a user switch restores garden memory without restoring city exclusion.
    await run('Trellis.users.getCurrentUser=()=>({id:"test-user"});graph.clearSelection();window.dispatchEvent(new Event("trellisUsersSessionChanged"));void 0;'); // CHANGE
    assert.deepEqual(await run('(()=>{const request=ui.downloadRequestBuilder("view.pdf","pdf",true);const doc=mxUtils.parseXml(request.xml);const exported=new mxCodec(doc).decode(doc.documentElement);return [!!exported.getCell("a"),!!exported.getCell("c"),request.from,request.allPages,ui.getFileData().includes(\'id="c"\')];})()'), [true,true,null,null,true]); // CHANGE
    await run('graph.setSelectionCell(otherLeaf);void 0;'); // CHANGE
    assert.equal(await run('clusters.isRendered(c)'), true); // CHANGE
    const scans = await run('clusters.snapshot().stats.fullScans'); // NEW
    const builds = await run('clusters.snapshot().stats.topologyBuilds'); // NEW
    await run('write(leaf,{label:"Edited bed"});void 0;'); // NEW
    assert.equal(await run('clusters.snapshot().stats.fullScans'), scans); // NEW
    await run('makeContent(a,"another-bed");void 0;'); // NEW
    assert.equal(await run('clusters.snapshot().stats.topologyBuilds'), builds); // NEW
    await run('graph.setSelectionCell(a);frames()'); // NEW
    await run('document.querySelector(".trellis-garden-dashboard-picker-button").click();frames()'); // NEW
    assert.deepEqual(await run('[!!document.querySelector(".trellis-garden-dashboard-city-select"),document.querySelector(".trellis-garden-dashboard-picker-popover").firstElementChild.type,document.querySelectorAll(".trellis-garden-dashboard-picker-row").length]'), [false, 'search', 3]); // NEW
    await run('document.querySelector(".trellis-garden-dashboard-picker-button").click();void 0;'); // NEW
    // Replacing the root exercises page indexes and legacy excess-expansion normalization. // NEW
    await run(` // NEW
        localStorage.setItem('trellis.gardenDashboard.lastGarden.v1:cluster-test:default-page:user:test-user','loaded-3'); // NEW
        const next=new mxCell();const layer=new mxCell();next.insert(layer); // NEW
        for(let i=0;i<4;i++){const cell=new mxCell(value({label:'loaded-'+i,garden_module:1}),new mxGeometry(i*200,0,160,100),'swimlane;module=1;');cell.id='loaded-'+i;cell.vertex=true;layer.insert(cell);} // NEW
        graph.model.setRoot(next);editor.fireEvent(new mxEventObject('fileLoaded'));void 0; // NEW
    `); // NEW
    await run('frames()');
    assert.deepEqual(await run('[clusters.snapshot().clusters,clusters.snapshot().expanded.length,clusters.listGardens().length]'), [4, 1, 4]);
    assert.equal(await run('graph.model.getCell("loaded-3").collapsed'), false); // NEW
    await run('graph.model.beginUpdate();try{clusters.listGardens().forEach(cell=>write(cell,{city_id:"only",city_name:"Only City"}));}finally{graph.model.endUpdate();}void 0;'); // CHANGE
    assert.equal(await run('clusters.snapshot().rendered.length'), 4); // CHANGE
    await run('window.previousPageRoot=graph.model.getRoot();ui.currentPage={id:"another-page"};graph.model.rootChanged(new mxGraphModel().getRoot());graph.view.validate();void 0;'); // CHANGE
    assert.deepEqual(await run('[clusters.snapshot().clusters,clusters.resolveFocus(),graph.view.states.getValues().every(state=>graph.model.getCell(state.cell.id)===state.cell)]'), [0,null,true]); // CHANGE
    await run('ui.currentPage=null;graph.model.rootChanged(previousPageRoot);graph.view.validate();void 0;'); // CHANGE
    assert.equal(await run('clusters.snapshot().clusters'), 4); // CHANGE
    if (!baseline) { // NEW
        await run('TrellisPerformance.install(ui).set({expandedGroups:3});graph.foldCells(false,false,clusters.listGardens());void 0;'); // NEW
        assert.equal(await run('clusters.snapshot().expanded.length'), 3); // NEW
        await run('graph.foldCells(false,false,[graph.model.getCell("loaded-3")]);graph.setSelectionCell(graph.model.getCell("loaded-3"));TrellisPerformance.install(ui).set({expandedGroups:1});void 0;'); // NEW
        assert.deepEqual(await run('[clusters.snapshot().expanded.length,graph.model.getCell("loaded-3").collapsed]'), [1,false]); // NEW
        await run('TrellisPerformance.install(ui).set({expandedGroups:2});void 0;'); // NEW
    } // NEW
    assert.deepEqual(await run('errors'), []); // NEW
    console.log('Cluster behavior, native undo, unfiltered picker and root replacement passed'); // NEW
} // NEW

/** Deterministic summaries keep planting counts realistic without materializing every plant circle. */ // NEW
async function scale(run) { // NEW
    let graphRendering = true; // NEW
    await run(fs.readFileSync(path.join(__dirname, 'module-cluster-fixture.js'), 'utf8')); // NEW
    // Exercise large neighborhoods even in the regular correctness suite. // NEW
    if (!baseline) { // NEW
    graphRendering = await run('graph.view.isRendering()'); // NEW
    await run('graph.view.clear();graph.view.setRendering(false);void 0;'); // NEW: large policy checks need real cell states, while the separately invoked benchmark measures actual paint.
    await run('graph.model.setRoot(makeFixture(1200));void 0;'); // NEW
    assert.equal(await run('clusters.snapshot().rendered.length'), 1000); // NEW
    await run('graph.foldCells(false,false,[graph.model.getCell("g0"),graph.model.getCell("g1")]);void 0;'); // NEW
    assert.ok(await run('clusters.snapshot().rendered.length<1000')); // NEW
    const before = await run('clusters.snapshot().rendered'); // NEW
    await run('graph.view.setTranslate(10,20);graph.zoomTo(.8);void 0;'); // NEW
    assert.deepEqual(await run('clusters.snapshot().rendered'), before); // NEW
    await run('graph.foldCells(true,false,[graph.model.getCell("g1")]);void 0;'); // NEW
    assert.equal(await run('clusters.snapshot().rendered.length'), 1000); // NEW
    await run('graph.foldCells(false,false,[graph.model.getCell("g1199")]);void 0;'); // NEW
    assert.ok(await run('clusters.isRendered(graph.model.getCell("g0"))&&clusters.isRendered(graph.model.getCell("g1199"))')); // NEW
    const encodedCount = await run('(()=>{const xml=mxUtils.getXml(new mxCodec().encode(graph.model));return (xml.match(/garden_module="1"/g)||[]).length})()'); // NEW
    assert.equal(encodedCount, 1200); // NEW
    await run('graph.model.beginUpdate();try{for(let i=0;i<1199;i++)write(graph.model.getCell("g"+i),{linkedTo:"g"+(i+1)});}finally{graph.model.endUpdate();}void 0;'); // NEW
    assert.deepEqual(await run('[clusters.snapshot().clusters,clusters.snapshot().rendered.length,clusters.getCluster(graph.model.getCell("g0")).gardens.length]'), [1,1,1200]); // NEW: the whole-component policy intentionally allows a large connected group to exceed a fixed module workload.
    if (!baseline) { // NEW
        await run('graph.model.setRoot(makeFixture(1200));TrellisPerformance.install(ui).set({expandedGroups:10});graph.foldCells(false,false,[0,120,240,360,480,600,720,840,960,1199].map(i=>graph.model.getCell("g"+i)));void 0;'); // NEW
        assert.deepEqual(await run('[clusters.snapshot().expanded.length,clusters.snapshot().rendered.length<=1000]'), [10,true]); // NEW
        assert.equal(await run('clusters.snapshot().expanded.every(id=>clusters.snapshot().rendered.includes(id))'), true); // NEW
        await run('TrellisPerformance.install(ui).set({expandedGroups:2});void 0;'); // NEW
    } // NEW
    console.log('Nearest neighborhoods, overlap, bounded rendering, stable panning and complete saves passed'); // NEW
    await run('graph.view.clear();graph.view.setRendering(' + graphRendering + ');void 0;'); // NEW
    } // NEW
} // NEW

// Own the exit sequence until the offscreen renderer and local server are both closed.
app.on('window-all-closed', () => {});
app.whenReady().then(async()=>{ // NEW
    const win=new BrowserWindow({show:false,width:1400,height:1000,webPreferences:{sandbox:false,backgroundThrottling:false,offscreen:true}}); // NEW: hidden interactive windows throttle animation frames; offscreen rendering provides a measurable frame clock.
    win.webContents.setFrameRate(60); // NEW
    win.webContents.on('console-message',event=>{if(event.level==='error')console.error('Renderer:',event.message);else if(event.message?.startsWith('CLUSTER_STAGE:'))console.log(event.message);}); // NEW
    try { // NEW
        const run=await initialize(win); // NEW
        if(process.argv.includes('--profile')) { win.webContents.debugger.attach('1.3');await win.webContents.debugger.sendCommand('Profiler.enable');await win.webContents.debugger.sendCommand('Profiler.start'); } // NEW
        if(process.argv.includes('--clock')) console.log('CLOCK:',await run('(async()=>{const times=[];for(let i=0;i<5;i++){const t=performance.now();await frames();times.push(performance.now()-t);}return times;})()')); // NEW
        else if (selector) await selectorBehavior(run, win); // NEW
        else {if(!baseline)await behavior(run);await scale(run);} // NEW
    } // NEW
    finally { // NEW
        if(process.argv.includes('--profile')) { const {profile}=await win.webContents.debugger.sendCommand('Profiler.stop');const directory=path.resolve(__dirname,'../../.test-artifacts/module-clusters');fs.mkdirSync(directory,{recursive:true});fs.writeFileSync(path.join(directory,baseline?'baseline.cpuprofile':'renderer.cpuprofile'),JSON.stringify(profile)); } // NEW
        if (win.webContents.debugger.isAttached()) win.webContents.debugger.detach(); // CHANGE: release this fixture's debugger before disposing its native document.
        win.webContents.stopPainting();
        console.log('CLUSTER_SHUTDOWN: painting stopped, debugger detached');
        await win.loadURL('about:blank'); // CHANGE: unload the large offscreen SVG document while JavaScript execution is still allowed.
        await new Promise(resolve => setImmediate(resolve)); // CHANGE: finish document disposal before destroying the native window.
        const closed = new Promise(resolve => win.once('closed', resolve));
        win.destroy();
        await closed;
        if (server) {
            const stopped = new Promise((resolve,reject) => server.close(error => error ? reject(error) : resolve()));
            server.closeAllConnections();
            await stopped;
        }
        console.log('CLUSTER_SHUTDOWN: renderer and server closed');
    } // NEW
}).catch(error => {
    console.error(error.stack || error);
    process.exitCode = 1;
}).finally(() => setImmediate(() => process.exitCode ? app.exit(process.exitCode) : app.quit())); // NEW


// CHANGE: isolated renderers load the production preference dependency before shared surfaces.
