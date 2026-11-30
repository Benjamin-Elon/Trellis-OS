const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'); // NEW
const { app, BrowserWindow } = require('electron'); // NEW
const { exchangeDashboardSource } = require('./exchange-dashboard-harness.cjs'); // NEW
const root = path.resolve(__dirname, '../..'), output = path.join(root, '.test-artifacts/sync-status'); // NEW
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // NEW
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-sync-status-'))); fs.mkdirSync(output, { recursive: true }); // NEW

/** Inject genuine mouse activation into Chromium after measuring the current control. */ // NEW
async function click(win, selector) { // NEW
    const point = await win.webContents.executeJavaScript(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};})()`); // NEW
    win.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...point }); win.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...point }); // NEW
    await new Promise(resolve => setTimeout(resolve, 100)); // NEW
} // NEW
/** Wait for style transitions and the hidden compositor before capturing reviewable screenshots. */ // NEW
async function screenshot(win, filename) { // NEW
    await new Promise(resolve => setTimeout(resolve, 200)); fs.writeFileSync(path.join(output, filename), (await win.webContents.capturePage()).toPNG()); // NEW
} // NEW

app.whenReady().then(async () => { // NEW
    const win = new BrowserWindow({ show: false, width: 900, height: 600, webPreferences: { sandbox: false, backgroundThrottling: false } }); // NEW
    try { // NEW
        await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<!doctype html><body style="margin:0;background:#edf3e8;font-family:Arial"><div style="padding:18px;background:white">Community garden · Trellis</div><div id="dashboard-host"></div><div id="graph" tabindex="0" style="margin:40px;width:240px;height:160px;padding:12px;background:#d9e9c5;border:1px solid #54823b">Planting A</div></body>')); // NEW
        const read = filename => fs.readFileSync(path.join(root, 'drawio/src/main/webapp', filename), 'utf8'); // NEW
        const theme = read('js/trellis-personal-preferences.js') + '\n' + read('plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'); // NEW
        await win.webContents.executeJavaScript(read('js/trellis-sync-contract.js')); // NEW
        await win.webContents.executeJavaScript(`(async()=>{ // NEW
            const xml='<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>'; // NEW
            const info={managed:true,protocolVersion:TrellisSyncContract.garden,shareId:'garden',diagramId:'diagram',diagramPath:'C:/test/Garden.drawio'}; // NEW
            window.syncState={...info,state:'upToDate',connectedPeers:0,collaboration:{sessions:[],holds:[],presence:[],recoveries:[]}}; // NEW
            window.currentFile={data:xml,fileObject:{path:info.diagramPath},getTitle:()=> 'Community garden.drawio',isModified:()=>false,setModified(){},save(_r,done){done();},fileSaved(_x,_d,done){done();}}; // NEW
            const graph={container:document.getElementById('graph'),getDefaultParent:()=>({getAttribute:()=> 'diagram'}),getModel:()=>({getCell:()=>null}),getSelectionCells:()=>[],destroy(){},removeListener(){},refresh(){}}; // NEW
            window.Trellis={users:{getCurrentUser:()=>({id:'admin',name:'Benny'}),listUsers:()=>[],isAdmin:()=>true},history:{getDiagramId:()=> 'diagram'}}; // NEW
            window.trellisShare={setContext:async()=>{},getStatus:async()=>({canvases:[syncState]}),getSyncthingShareInfo:async()=>info,importHistory:async()=>({entries:[]}),onStatus:callback=>{window.fireStatus=callback;},listRequests:async()=>({members:[],requests:[]}),collaborationAction:async()=>({ok:true,xml,collaboration:syncState.collaboration})}; // NEW
            window.ui={editor:{graph,setStatus(){},addListener(){},removeListener(){}},getCurrentFile:()=>currentFile,getFileData:()=>xml,watchFile:async()=>{},menus:{get:()=>null},actions:{addAction:()=>({})}}; // NEW
            window.Draw={loadPlugin:callback=>callback(ui)};window.mxEvent={addListener:(node,type,callback)=>node.addEventListener(type,callback),consume(event){event.preventDefault();event.stopPropagation();}}; // NEW
            ${theme.slice(0, theme.indexOf('Draw.loadPlugin'))} // NEW
            window.setInterval=()=>0;window.__trellisLiveUpdatesForBenchmark=true; // NEW: this fixture supplies each transport observation explicitly.
            ${read('plugins/garden_planner_plugins/Trellis_Syncthing.js')} // NEW
            await Trellis.sharing.refresh(); // NEW
            ${exchangeDashboardSource()} // NEW
            window.toolbar=exchangeDashboard.mount();toolbar.leftControls.style.display='none'; // NEW
            for(const control of toolbar.rightActions.children)if(control!==toolbar.syncBtn)control.style.display='none'; // NEW
            toolbar.wrap.style.cssText='position:fixed;right:16px;top:8px;width:100px;z-index:10020;'; // NEW
            window.addEventListener('trellisSharingStatusChanged',()=>exchangeDashboard.refreshSync()); // NEW
        })()`); // NEW
        win.webContents.focus(); await click(win, '[data-trellis-quickstart="sync"]'); // NEW
        const initial = await win.webContents.executeJavaScript(`(()=>{const panel=document.querySelector('[aria-label="Sync status"]'),button=toolbar.syncBtn,dot=button.querySelector('[data-sync-dot]'),r=panel.getBoundingClientRect();return{text:button.textContent,tone:dot.dataset.syncDot,fill:getComputedStyle(dot).backgroundColor,outline:getComputedStyle(dot).borderTopColor,width:button.getBoundingClientRect().width,inside:r.left>=8&&r.right<=innerWidth-8&&r.top>=8&&r.bottom<=innerHeight-8};})()`); // NEW
        assert.equal(initial.text, 'Sync'); assert.equal(initial.tone, 'white'); assert.equal(initial.fill, 'rgb(255, 255, 255)'); assert.notEqual(initial.outline, initial.fill); assert.equal(initial.inside, true); // NEW
        await screenshot(win, 'popover-light.png'); // NEW
        await win.webContents.executeJavaScript('Trellis.ui.dialogTheme.setNightMode(true);'); // NEW
        assert.equal(await win.webContents.executeJavaScript("getComputedStyle(toolbar.syncBtn.querySelector('[data-sync-dot]')).borderTopColor"), 'rgb(237, 243, 241)'); // NEW
        await screenshot(win, 'popover-dark.png'); // NEW
        const darkLink = await win.webContents.executeJavaScript("(()=>{const button=document.querySelector('[aria-label=\"Sync status\"] button'),style=getComputedStyle(button);return{color:style.color,blue:style.getPropertyValue('--trellis-blue'),ink:style.getPropertyValue('--trellis-button-ink')};})()"); assert.equal(darkLink.color, 'rgb(147, 197, 253)', JSON.stringify(darkLink)); // NEW
        for (const [state, tone] of [['syncing', 'green'], ['paused', 'yellow'], ['unavailable', 'red']]) { // NEW
            await win.webContents.executeJavaScript(`syncState.connectedPeers=1;syncState.state=${JSON.stringify(state)};fireStatus([syncState]);void 0;`); // NEW
            assert.deepEqual(await win.webContents.executeJavaScript("({tone:toolbar.syncBtn.querySelector('[data-sync-dot]').dataset.syncDot,width:toolbar.syncBtn.getBoundingClientRect().width,text:toolbar.syncBtn.textContent})"), { tone, width: initial.width, text: 'Sync' }); // NEW
        } // NEW
        await win.webContents.executeJavaScript("syncState.state='upToDate';currentFile.__trellisConflict=true;fireStatus([syncState]);void 0;"); assert.equal(await win.webContents.executeJavaScript("toolbar.syncBtn.querySelector('[data-sync-dot]').dataset.syncDot"), 'red'); // NEW
        await win.webContents.executeJavaScript("delete currentFile.__trellisConflict;fireStatus([syncState]);void 0;"); // NEW
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); // NEW
        await new Promise(resolve => setTimeout(resolve, 100)); // NEW: injected keyboard events reach the renderer asynchronously.
        assert.equal(await win.webContents.executeJavaScript("!document.querySelector('[aria-label=\"Sync status\"]')&&document.activeElement===toolbar.syncBtn"), true); // NEW
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' }); // NEW
        await new Promise(resolve => setTimeout(resolve, 100)); // NEW
        assert.equal(await win.webContents.executeJavaScript("!!document.querySelector('[aria-label=\"Sync status\"]')"), true); // NEW
        await click(win, '[aria-label="Sync status"] button'); // NEW
        assert.equal(await win.webContents.executeJavaScript("document.querySelector('[aria-label=\"Sync status\"]')===null&&!!document.querySelector('[aria-label=\"Garden project collaboration\"]')"), true); // NEW
        console.log(JSON.stringify({ ok: true, screenshots: output })); win.destroy(); app.exit(0); // NEW
    } catch (error) { console.error(error); win.destroy(); app.exit(1); } // NEW
}); // NEW
