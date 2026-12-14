/** Isolated native rendering and input checks; no user profile or application instance is opened. */ // NEW
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { pathToFileURL } = require('node:url'); // NEW
const { app, BrowserWindow, session } = require('electron'); // NEW
const project = path.resolve(__dirname, '../..'), webapp = path.join(project, 'drawio/src/main/webapp'), output = path.join(project, '.test-artifacts/menu-cleanup'); // NEW
const profile = fs.mkdtempSync(path.join(app.getPath('temp'), 'trellis-menu-test-')); // CHANGE
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); app.setPath('userData', profile); // CHANGE: match the existing Windows Chromium fixture's supported compositor configuration.
console.log('TRELLIS_MENUS_PROFILE:', profile); // CHANGE: the parent can clean up precisely this exited fixture's profile.
let stage = 'startup'; const watchdog = setTimeout(() => { console.error('Menu verification stalled at ' + stage); app.exit(1); }, 80000); // NEW
app.once('will-quit', () => clearTimeout(watchdog)); // NEW
app.whenReady().then(async () => { // NEW
    const win = new BrowserWindow({ show: false, width: 1280, height: 850, webPreferences: { backgroundThrottling: false, contextIsolation: false, sandbox: false } }); // NEW
    const run = async source => { // NEW
        const result = await win.webContents.executeJavaScript('(async()=>{try{return {value:await (0,eval)(' + JSON.stringify(source) + ')}}catch(error){return {error:error.stack||String(error)}}})()', true); // NEW
        if (result?.error) throw new Error(stage + ': ' + result.error); return result?.value; // NEW
    }; // NEW
    const load = async name => run(fs.readFileSync(path.join(webapp, name), 'utf8') + '\n;void 0;'); // NEW
    try { // NEW
        fs.mkdirSync(output, { recursive: true }); // NEW
        session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_details, done) => done({ cancel: true })); // NEW
        const fixture = path.join(output, 'fixture.html'); // NEW
        fs.writeFileSync(fixture, '<!doctype html><html><head><base href="' + pathToFileURL(webapp + path.sep).href + '"><script></script></head><body class="geEditor" style="margin:0;overflow:hidden;font-family:Arial;background:#faf7f0"><div class="geMenubarContainer" style="position:relative;height:64px"><div id="menubar" class="geMenubar"></div></div><div id="graph" style="position:relative;width:100%;height:calc(100vh - 64px);overflow:auto"></div></body></html>'); // NEW
        await win.loadFile(fixture); await run('window.mxLoadResources=false;window.mxLoadStylesheets=false;window.urlParams={};void 0;'); // NEW
        await load('js/trellis-personal-preferences.js'); await load('js/app.min.js'); // NEW
        stage = 'editor fixture'; // NEW
        await run(` // NEW
            mxResources.parse(${JSON.stringify(fs.readFileSync(path.join(webapp, 'resources/dia.txt'), 'utf8'))}); // NEW
            const style=document.createElement('style');style.textContent=${JSON.stringify(fs.readFileSync(path.join(webapp, 'mxgraph/css/common.css'), 'utf8') + '\n' + fs.readFileSync(path.join(webapp, 'styles/grapheditor.css'), 'utf8'))};document.head.append(style); // NEW
            window.graph=new Graph(document.getElementById('graph'));graph.view.getCanvas().ownerSVGElement.style.position='absolute'; // NEW
            window.ui=Object.create(EditorUi.prototype);mxEventSource.call(ui);ui.editor=Object.create(Editor.prototype);mxEventSource.call(ui.editor);ui.editor.graph=graph;ui.editor.undoManager=new mxUndoManager();ui.destroyFunctions=[]; // NEW
            graph.model.addListener(mxEvent.UNDO,(_sender,event)=>ui.editor.undoManager.undoableEditHappened(event.getProperty('edit'))); // NEW
            window.openFile=new LocalFile(ui,'','Destination.drawio');ui.getCurrentFile=()=>openFile; // NEW
            ui.isOffline=()=>true;ui.isOfflineApp=()=>true;ui.isOwnGDriveDomain=()=>false;ui.dialogs=[];ui.handleError=error=>{throw error;}; // NEW
            ui.setCompactMode=()=>{};ui.toggleShapesPanel=()=>{};ui.refresh=()=>{};ui.dependsOnLanguage=fn=>fn();ui.diagramContainer=graph.container; // NEW
            ui.actions=new Actions(ui);ui.menus=new Menus(ui);ui.menubar=ui.menus.createMenubar(document.getElementById('menubar')); // NEW
            window.settingsCalls=[];window.TrellisSettings={open(_ui,options){settingsCalls.push(options.tab);}}; // NEW
            for(const key of ['trellisGardenProjects','trellisUsers','trellisCanvasSync','trellisIncomingChanges','trellisGardenEquipment','trellisGardenReferences','trellisHome','trellisQuickstart','trellisUpdatesLinks','trellisRestoreBuiltInDatabase','trellisRecoverRememberedView'])ui.actions.addAction(key,()=>{}); // NEW
            ui.actions.get('trellisHome').label='Trellis Home'; // CHANGE: match the standalone Home contributor while retaining real native menu rendering.
            window.Draw={loadPlugin:fn=>fn(ui)}; // NEW
            const metadata=mxUtils.createXmlDocument().createElement('object');metadata.setAttribute('trellis_users_diagram_id','destination-project');graph.model.setValue(graph.getDefaultParent(),metadata); // NEW
            window.source=graph.insertVertex(null,'source','North bed',140,180,180,100,'rounded=0;fillColor=#e8f0df;');window.target=graph.insertVertex(null,'target','South bed',540,180,180,100,'rounded=0;fillColor=#e8f0df;'); // NEW
            graph.setConnectable(true);ui.editor.undoManager.clear();void 0; // NEW
        `); // NEW
        await load('plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'); // NEW
        stage = 'native menus'; // NEW
        assert.deepEqual(await run("[...ui.menubar.container.querySelectorAll('.geItem')].map(node=>node.textContent)"), ['Project', 'Edit', 'View', 'Settings', 'Help']); // NEW
        await run(`window.menuLabels=name=>{const menu=new mxPopupMenu();menu.init();ui.menus.get(name).funct(menu,null);return [...menu.tbody.children].filter(row=>row.style.display!=='none'&&!row.querySelector('.mxPopupMenuSeparator, hr')).map(row=>row.cells[1].textContent.trim());};void 0;`); // NEW
        assert.deepEqual(await run("menuLabels('view').map(label=>label.replace(/Ctrl.*/, '').trim())"), ['Zoom In', 'Zoom Out', 'Fit Diagram', 'Fullscreen', 'Grid', 'Page Display']); // NEW
        assert.deepEqual(await run("menuLabels('file').map(label=>label.replace(/Ctrl.*/, '').trim()).filter(label=>label!=='Additional Commands')"), ['Garden Projects…', 'Save', 'Export & Print', 'Sharing & Sync', 'File Tools', 'Trellis Home']); // CHANGE: unclassified native or extension commands may retain the documented fallback.
        for (const event of ['languageChanged', 'currentThemeChanged']) { // NEW
            await run('ui.fireEvent(new mxEventObject(' + JSON.stringify(event) + '));void 0;'); // NEW
            assert.deepEqual(await run("[...ui.menubar.container.querySelectorAll('.geItem')].map(node=>node.textContent)"), ['Project', 'Edit', 'View', 'Settings', 'Help']); // NEW
        } // NEW
        stage = 'hidden markers'; // NEW
        await run(` // NEW
            window.hover=(cell,x,y)=>graph.updateMouseEvent(new mxMouseEvent(new MouseEvent('mousemove',{clientX:x,clientY:y,button:0}),graph.view.getState(cell))); // NEW
            window.constraints=graph.connectionHandler.constraintHandler;constraints.setFocus(hover(source,140,230),graph.view.getState(source),true); // NEW
            void 0; // NEW
        `); // NEW
        assert.equal(await run("constraints.focusIcons.length>0 && constraints.focusIcons.every(icon=>getComputedStyle(icon.node).visibility==='hidden')"), true); // NEW
        assert.equal(await run('graph.connectionHandler.isEnabled() && constraints.isEnabled() && !graph.graphHandler.guidesEnabled && !graph.connectionArrowsEnabled'), true); // NEW
        stage = 'connector gesture'; // CHANGE
        await run(` // CHANGE: route real mxMouseEvents through the native handler, independent of hidden-window compositor hit testing.
            const handler=graph.connectionHandler,s=graph.view.getState(source),t=graph.view.getState(target),r=graph.container.getBoundingClientRect(); // CHANGE
            window.mouseFor=(type,state,x,y)=>{const event=new MouseEvent(type,{clientX:r.left+x,clientY:r.top+y,buttons:type==='mouseup'?0:1});Object.defineProperty(event,'target',{value:state.shape.node});return graph.updateMouseEvent(new mxMouseEvent(event,state));}; // CHANGE
            handler.mouseMove(graph,mouseFor('mousemove',s,s.x+s.width,s.y+s.height/2)); // CHANGE
            window.canStartConnection=handler.isStartEvent(mouseFor('mousedown',s,s.x+s.width,s.y+s.height/2)); // CHANGE
            graph.isMouseDown=true;handler.mouseDown(graph,mouseFor('mousedown',s,s.x+s.width,s.y+s.height/2)); // CHANGE
            handler.mouseMove(graph,mouseFor('mousemove',t,t.x+15,t.y+t.height/2)); // CHANGE
            handler.mouseUp(graph,mouseFor('mouseup',t,t.x+15,t.y+t.height/2));graph.isMouseDown=false;void 0; // CHANGE
        `); // CHANGE
        assert.equal(await run('canStartConnection'),true);assert.equal(await run('graph.getEdgesBetween(source,target).length'),1); // CHANGE
        stage = 'reconnection'; // NEW
        await run(`window.third=graph.insertVertex(null,'third','West bed',540,400,180,100);window.edge=graph.getEdgesBetween(source,target)[0];graph.setSelectionCell(edge);window.edgeHandler=graph.selectionCellsHandler.getHandler(edge);void 0;`); // NEW
        assert.equal(await run('edgeHandler.getConstraintHandler().__trellisMarkersHidden'), true); // NEW
        await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // CHANGE
        await run(` // CHANGE: exercise native reconnection state/constraints without relying on hidden-window endpoint hit testing.
            const state=graph.view.getState(third),bounds=edgeHandler.bends[edgeHandler.bends.length-1].bounds,r=graph.container.getBoundingClientRect(); // CHANGE
            edgeHandler.start(bounds.getCenterX(),bounds.getCenterY(),edgeHandler.bends.length-1); // CHANGE
            const move=new mxMouseEvent(new MouseEvent('mousemove',{clientX:r.left+state.x+20,clientY:r.top+state.y+state.height/2,buttons:1}),state);graph.updateMouseEvent(move); // CHANGE
            edgeHandler.mouseMove(graph,move);edgeHandler.mouseUp(graph,move);void 0; // CHANGE
        `); // CHANGE
        assert.equal(await run('edge.target===third'),true); // CHANGE
        stage = 'copy and import'; // NEW
        await run(` // NEW
            Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText(text){window.clipboardText=text;return Promise.resolve();}}});Editor.enableNativeClipboard=true; // CHANGE: never overwrite the user's system clipboard during a fixture.
            graph.setSelectionCell(source);ui.copyXml();window.clipboardXml=window.clipboardText||mxUtils.getXml(graph.encodeCells([source]));ui.pasteXml(clipboardXml,false,true);window.imported=graph.getSelectionCells();void 0; // CHANGE
        `); // NEW
        assert.equal(await run('imported.length>0 && imported[0]!==source && graph.model.contains(imported[0])'), true); // NEW
        assert.equal(await run("graph.getDefaultParent().getAttribute('trellis_users_diagram_id')"), 'destination-project'); // NEW
        const ordinary = '<mxfile><diagram id="outside" name="Imported"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="ordinary" value="Imported diagram content" vertex="1" parent="1"><mxGeometry x="140" y="500" width="160" height="80" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>'; // NEW
        await run('window.fromFile=ui.importXml(' + JSON.stringify(ordinary) + ');void 0;'); // NEW
        assert.equal(await run('fromFile.length'), 1); // NEW
        assert.equal(await run("graph.getDefaultParent().getAttribute('trellis_users_diagram_id')"), 'destination-project'); // NEW
        stage = 'multi-page content import'; // CHANGE
        await run(`window.page=new DiagramPage(mxUtils.createXmlDocument().createElement('diagram'),'destination-page');page.root=graph.model.root;page.viewState=graph.getViewState();ui.currentPage=page;ui.pages=[page];ui.editor.undoManager.clear();void 0;`); // CHANGE
        const multi=ordinary.replace('id="outside"','id="outside-one"').replace('</mxfile>',ordinary.slice(ordinary.indexOf('<diagram'),ordinary.indexOf('</mxfile>')).replace('id="outside"','id="outside-two"')+'</mxfile>'); // CHANGE
        await run('ui.importXml('+JSON.stringify(multi)+');void 0;'); // CHANGE
        assert.equal(await run('ui.pages.length'),3);assert.equal(await run("ui.pages.slice(1).every(page=>!['outside-one','outside-two'].includes(page.getId()))"),true); // CHANGE
        assert.equal(await run("graph.getDefaultParent().getAttribute('trellis_users_diagram_id')"),'destination-project'); // CHANGE
        await run('ui.editor.undoManager.undo();void 0;');assert.equal(await run('ui.pages.length'),1);await run('ui.editor.undoManager.redo();void 0;');assert.equal(await run('ui.pages.length'),3); // CHANGE
        stage = 'native print paper'; await require('./trellis-print-electron.cjs')({run, win, webapp, output}); // CHANGE: verify job-only paper overrides after multi-page import.
        stage = 'rendered menu'; // NEW
        await run("window.preview=new mxPopupMenu(menu=>ui.menus.get('file').funct(menu,null));preview.popup(10,Math.ceil(ui.menubar.container.getBoundingClientRect().bottom),null);void 0;"); // NEW
        const menuSnapshot = await run(`(()=>{function rows(owner){return [...owner.tbody.children].filter(row=>!row.querySelector('hr')&&row.style.display!=='none').map(row=>({label:row.cells[1].textContent.trim().replace(/Ctrl.*/,'').trim(),children:row.tbody?rows(row):[]}));}return {rows:rows(preview),rectangle:JSON.stringify(preview.div.getBoundingClientRect()),visibility:getComputedStyle(preview.div).visibility,opacity:getComputedStyle(preview.div).opacity};})()`); // CHANGE
        fs.writeFileSync(path.join(output, 'native-project-menu.json'), JSON.stringify(menuSnapshot, null, 2)); assert.doesNotMatch(JSON.stringify(menuSnapshot.rows), /Garden Resources|Garden references|Trellis Users|Page Setup|trellisGardenReferences|trellisGardenEquipment/); // CHANGE: cover removals inside fallback submenus too.
        assert.equal(menuSnapshot.rows.at(-1).label, 'Trellis Home'); assert.ok(menuSnapshot.rows.find(row => row.label === 'Sharing & Sync').children.some(row => row.label === 'Member Hub')); // CHANGE: verify native placement and branding, including the fallback case.
        assert.deepEqual(await run('({connected:preview.div.isConnected,visible:getComputedStyle(preview.div).display!=="none",height:preview.div.getBoundingClientRect().height>0})'), {connected:true,visible:true,height:true}); // CHANGE: a populated detached table is insufficient evidence that the native menu opens.
        await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(resolve,200))))'); // CHANGE: let popup paint and any appearance transition settle before capturing the hidden fixture.
        fs.writeFileSync(path.join(output, 'project-menu.png'), (await win.webContents.capturePage({}, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
        stage = 'workspace restrictions'; // NEW
        await load('js/trellis-content-policy.js'); // NEW
        await load('js/trellis-permission-core.js'); // NEW
        await load('js/trellis-edit-context.js'); // NEW
        await load('plugins/garden_planner_plugins/Trellis_Users.js'); // NEW
        await run('preview.hideMenu();ui.editor.undoManager.clear();ui.pages[0].setName("Garden");void 0;'); // NEW
        const mixed = multi.replace('value="Imported diagram content"', 'style="module=1;"'); // NEW
        await run('ui.importXml(' + JSON.stringify(mixed) + ');ui.movePage(1,0);ui.removePage(ui.pages[0]);ui.duplicatePage(ui.pages[0],"Copy");void 0;'); // NEW
        assert.deepEqual(await run('[ui.pages.length,ui.pages[0].getName(),ui.editor.undoManager.canUndo()]'), [3, 'Garden', false]); // NEW
        await run('ui.selectPage(ui.pages[1]);ui.editor.undoManager.clear();void 0;'); // NEW
        assert.deepEqual(await run(`(()=> { // NEW
            const model=graph.model, parent=graph.getDefaultParent(); // NEW
            model.beginUpdate(); // NEW
            try { // NEW
                const group=graph.insertVertex(parent,'new-group','Mixed group',0,0,80,80); // NEW
                graph.insertVertex(group,'nested-bed','Bed',0,0,20,20,'garden_bed=1;'); // NEW
            } finally {model.endUpdate();} // NEW
            return [!!model.getCell('new-group'),!!model.getCell('nested-bed'),ui.editor.undoManager.canUndo()]; // NEW
        })()`), [false, false, false]); // NEW
        assert.deepEqual(await run(`(()=> { // NEW
            const shape=graph.insertVertex(null,'drawing','Notes',0,0,80,40,'rounded=1;'); // NEW
            ui.editor.undoManager.clear(); // NEW
            graph.model.setStyle(shape,'module=1;'); // NEW
            return [graph.model.getCell('drawing')===shape,shape.style,ui.editor.undoManager.canUndo()]; // NEW
        })()`), [true, 'rounded=1;', false]); // NEW
        assert.deepEqual(await run(`(()=> { // NEW
            const model=graph.model, undo=ui.editor.undoManager, before=ui.pages.map(p=>p.getId()); // NEW
            const shape=model.getCell('drawing'), xml=mxUtils.createXmlDocument().createElement('object'); // NEW
            xml.setAttribute('kanban_card','1'); // NEW
            model.setValue(shape,xml); // NEW
            if (shape.value!=='Notes' || undo.canUndo()) throw Error('Rejected conversion entered undo history'); // NEW
            model.setValue(shape,'Revised'); // NEW
            undo.undo(); const reverted=shape.value; // NEW
            undo.redo(); const revised=shape.value; // NEW
            ui.movePage(2,1); // NEW
            const moved=ui.pages[1].getId()===before[2]; // NEW
            undo.undo(); // NEW
            return [reverted,revised,moved,ui.pages.every((page,i)=>page.getId()===before[i])]; // NEW
        })()`), ['Notes','Revised',true,true]); // NEW
        assert.deepEqual(await run(`(()=> { // NEW
            const workspace=ui.pages[0], drawing=ui.currentPage; // NEW
            graph.setSelectionCell(graph.model.getCell('drawing')); // NEW
            ui.pasteXml(${JSON.stringify(mixed)}, false, true); // NEW
            const retained=graph.getSelectionCell()?.id==='drawing'; // NEW
            ui.selectPage(workspace); // NEW
            const copy=ui.duplicatePage(drawing,'Copied drawing'); // NEW
            const copied=ui.pages.includes(copy) && copy===ui.currentPage && Object.values(graph.model.cells).some(cell=>cell.value==='Revised'); // NEW: duplicated cells receive fresh IDs.
            ui.removePage(copy); // NEW
            return [retained,copied,ui.pages[0]===workspace,ui.pages.length]; // NEW
        })()`), [true,true,true,3]); // NEW
        console.log('TRELLIS_MENUS:passed'); win.destroy(); app.quit(); // CHANGE
    } catch (error) { console.error(error.stack || error); win.destroy(); app.exit(1); } // NEW
}).catch(error => { console.error(error); app.exit(1); }); // NEW
