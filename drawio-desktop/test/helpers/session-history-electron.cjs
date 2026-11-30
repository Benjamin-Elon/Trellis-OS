/** Load real editor history bindings, native graph changes, Users and the session guard. */ // NEW
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'); // NEW
const { app, BrowserWindow } = require('electron'), { historyScripts, read } = require('./garden-structures-harness.cjs'); // NEW
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-session-history-electron-')); // NEW
app.setPath('userData', profile); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // NEW
app.whenReady().then(async () => {
    const win = new BrowserWindow({ show: false, width: 900, height: 650, webPreferences: { sandbox: false, backgroundThrottling: false } }); // NEW
    const run = code => win.webContents.executeJavaScript(code); // NEW
    const waitFor = expression => run('new Promise((resolve,reject)=>{const start=Date.now();const check=()=>{if(' + expression + ')resolve();else if(Date.now()-start>2000)reject(new Error("History shortcut did not settle: "+JSON.stringify({label:cell.getAttribute("label"),cursor:manager.indexOfNextAdd,notices,focus:document.activeElement?.tagName})));else setTimeout(check,20)};check()})'); // NEW
    try {
        await win.loadURL('data:text/html,' + encodeURIComponent('<!doctype html><body><div id="graph" tabindex="0" style="position:absolute;inset:0"></div></body>')); // NEW
        await run('window.mxLoadResources=false;window.mxLoadStylesheets=false;'); // NEW
        for (const script of ['mxgraph/mxClient.js', 'js/trellis-reference-core.js', 'js/trellis-edit-context.js', 'js/trellis-object-attribution.js', 'js/trellis-permission-core.js', 'js/trellis-session-history.js']) await run(read(script) + '\nvoid 0;'); // NEW
        for (const script of historyScripts()) await run(script + '\nvoid 0;'); // NEW: editor method assignments return functions that cannot cross Electron's result boundary.
        await run(`
            window.graph=new mxGraph(document.getElementById('graph'));graph.isSpecialColor=()=>false;graph.convertValueToString=c=>c.getAttribute?.('label')||'';
            window.manager=new mxUndoManager();graph.model.addListener(mxEvent.UNDO,(_s,event)=>manager.undoableEditHappened(event.getProperty('edit')));
            window.ui=installStructureHistoryUi(graph,manager);window.file={};window.notices=[];const events=new mxEventSource();ui.editor.addListener=events.addListener.bind(events);ui.editor.setStatus=text=>notices.push(text);
            ui.getCurrentFile=()=>file;ui.getFileData=()=>mxUtils.getXml(new mxCodec().encode(graph.model));ui.menus={get:()=>null};window.Draw={loadPlugin:fn=>fn(ui)};
            window.value=attrs=>{const n=mxUtils.createXmlDocument().createElement('object');Object.entries(attrs).forEach(([k,v])=>n.setAttribute(k,v));return n};
            window.patch=(cell,label)=>{const n=cell.value.cloneNode(true);n.setAttribute('label',label);graph.model.setValue(cell,n)};void 0;
        `); // NEW
        await run(fs.readFileSync(path.join(__dirname, 'project-identity-fixture.cjs'), 'utf8').replace("if (typeof module === 'object' && module.exports) module.exports = api; else globalThis.identityFixture = api;", 'globalThis.identityFixture = api;')); // CHANGE: native fixtures select authenticated identities.
        await run(read('plugins/garden_planner_plugins/Trellis_Users.js') + '\nvoid 0;'); await run('(identityFixture.register(Trellis.users,window),identityFixture.seedProject(Trellis.users,"Alice"));void 0;'); // NEW
        await run(read('js/trellis-personal-preferences.js')+'\nvoid 0;'); // NEW
        await run(read('plugins/garden_planner_plugins/Created_Change_Map.js') + '\nvoid 0;'); // NEW
        await run('window.cell=graph.insertVertex(null,"object",value({label:"Original"}),100,100,150,70);manager.clear();window.original=cell.value.outerHTML;patch(cell,"Edited");window.edited=cell.value.outerHTML;ui.updateActionStates();void 0;'); // NEW
        await run('ui.actions.get("undo").funct();void 0;'); assert.equal(await run('cell.value.outerHTML===original'), true); // NEW
        await run('ui.actions.get("redo").funct();void 0;'); assert.equal(await run('cell.value.outerHTML===edited'), true); // NEW
        await run('window.keys=ui.createKeyHandler(ui.editor);void 0;'); win.webContents.focus(); await run('graph.container.focus();void 0;'); // NEW
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Z', modifiers: ['control'] }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Z', modifiers: ['control'] }); // NEW
        await waitFor('cell.value.outerHTML===original'); assert.equal(await run('cell.value.outerHTML===original'), true); // NEW
        win.webContents.focus(); await run('graph.container.focus();void 0;'); // NEW: selection changes and other test windows can move keyboard focus.
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Y', modifiers: ['control'] }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Y', modifiers: ['control'] }); // NEW
        await waitFor('cell.value.outerHTML===edited'); assert.equal(await run('cell.value.outerHTML===edited'), true); // NEW
        await run('window.preflights=0;graph.__trellisProjectFormat=2;graph.__trellisSharing={preflightHistory:async()=>{preflights++;return{ok:false,unavailable:true,reason:"Coordinator unavailable"}}};void 0;'); // NEW
        await run('manager.undo()'); assert.equal(await run('cell.value.outerHTML===edited&&manager.canUndo()&&preflights===1'), true); // NEW
        await run('graph.__trellisSharing.preflightHistory=async()=>({ok:true,isCurrent:()=>true});void 0;'); assert.equal(await run('manager.undo()'), true); assert.equal(await run('cell.value.outerHTML===original'), true); // NEW
        console.log('Session history Chromium checks passed'); win.destroy(); app.exit(0); // NEW
    } catch (error) { console.error(error.stack || error); win.destroy(); app.exit(1); } // NEW
});
