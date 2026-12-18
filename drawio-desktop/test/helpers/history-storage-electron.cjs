/** Real Chromium layout, focus navigation, and plugin ordering for the menu-row storage readout. */ // NEW
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'); // NEW
const { app, BrowserWindow, ipcMain } = require('electron'), { read, runtimeScripts, historyScripts } = require('./garden-structures-harness.cjs'); // NEW
const { exchangeDashboardSource } = require('./exchange-dashboard-harness.cjs'); // CHANGE: reproduce the overlap with production toolbar construction.
const root = path.resolve(__dirname, '../..'), output = path.join(root, '.test-artifacts/history-storage'); // NEW
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-history-storage-')); app.setPath('userData', profile); // NEW
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // NEW
const watchdog = setTimeout(() => { console.error('History storage Chromium fixture timed out'); app.exit(1); }, 60000); // NEW

app.whenReady().then(async () => { // NEW
    const { createHistoryService } = await import('../../src/main/trellis-history-service.js'); // NEW
    const service = createHistoryService({ Database: require('better-sqlite3'), dbPath: ':memory:' }); // NEW
    ipcMain.handle('history-storage', (event, method, payload) => service.request(event.sender.id, method, payload)); // NEW
    const win = new BrowserWindow({ show: false, width: 1200, height: 760, webPreferences: { sandbox: false, nodeIntegration: true, contextIsolation: false, backgroundThrottling: false } }); // NEW
    const run = code => win.webContents.executeJavaScript(code), load = name => run(read(name) + '\n;void 0;'); // NEW
    const settle = () => run('new Promise(resolve=>setTimeout(resolve,200))'); // NEW
    async function resize(width) {
        // A hidden window can deliver Chromium's resize after the native setSize call returns.
        await run(`window.resized = new Promise(resolve => {
            const timer = setTimeout(() => resolve(false), 5000);
            window.addEventListener('resize', () => { clearTimeout(timer); resolve(true); }, { once: true });
        }); void 0;`);
        win.setSize(width, 760);
        assert.equal(await run('window.resized'), true, 'Chromium received resize to ' + width);
    }
    async function snapshot(name) { // NEW
        await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); // NEW
        fs.writeFileSync(path.join(output, name + '.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
    } // NEW
    try { // NEW
        fs.mkdirSync(output, { recursive: true }); // NEW
        for (const usersFirst of [true, false]) { // NEW
            await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<!doctype html><html style="color-scheme:light"><head><meta charset="utf-8"></head><body class="geEditor" style="margin:0;height:100vh;font:13px Arial,sans-serif"><div class="geMenubarContainer" id="header"><div class="geFilenameContainer">Garden plan.drawio</div><div class="geMenubar" id="menubar"><a class="geItem" tabindex="0">Open</a><a class="geItem" tabindex="0">Edit</a><a class="geItem" tabindex="0">View</a><a class="geItem" tabindex="0">Arrange</a><a class="geItem" tabindex="0">Extras</a><a class="geItem" tabindex="0">Help</a><div class="geStatus"><span>All changes saved</span></div><div class="geButtonContainer"><button>Share</button></div></div></div><div class="geToolbarContainer" id="toolbar"><span style="padding:0 12px">100%　↶　↷　│　＋</span></div><div style="grid-row:3;grid-column:1/-1;display:flex;min-height:0"><div id="graph" tabindex="0" style="flex:1;position:relative;background:repeating-linear-gradient(0deg,transparent,transparent 19px,#eee 20px),repeating-linear-gradient(90deg,#fff,#fff 19px,#eee 20px)"></div><div id="format" style="width:240px;border-left:1px solid #ccc;padding:12px;box-sizing:border-box">Diagram<br><br>Grid　☑<br><br>Page View　☑</div></div></body></html>`)); // NEW
            // Each plugin ordering starts a fresh renderer with its own history token sequence.
            service.forget(win.webContents.id);
            await run('window.mxLoadResources=false;window.mxLoadStylesheets=false;'); await load('mxgraph/mxClient.js'); // NEW
            for (const source of [...runtimeScripts(), ...historyScripts()]) await run(source + '\n;void 0;'); // NEW
            await load('js/trellis-popup.js'); // CHANGE: use the same top-layer presentation as the desktop.
            await run('document.head.appendChild(document.createElement("style")).textContent=' + JSON.stringify(read('styles/grapheditor.css')) + ';void 0;'); // NEW
            await load('js/trellis-edit-context.js'); await load('js/trellis-permission-core.js'); await load('js/trellis-personal-profile.js'); // NEW
            await run(` // NEW
                window.graph=new mxGraph(document.getElementById('graph'));graph.isSpecialColor=()=>false;graph.convertValueToString=c=>c.getAttribute?.('label')||'';
                window.ui=installStructureHistoryUi(graph,new mxUndoManager());window.events=new mxEventSource();ui.editor.addListener=events.addListener.bind(events);
                ui.container=document.body;ui.menubar={container:document.getElementById('menubar')};ui.menubarContainer=document.getElementById('header');ui.toolbarContainer=document.getElementById('toolbar');
                ui.menus={get:()=>null,addMenuItems:()=>{}};ui.formatContainer=document.getElementById('format');ui.format={refresh:()=>{}};ui.refresh=()=>{};ui.fireEvent=()=>{};
                window.file=null;ui.getCurrentFile=()=>file;ui.getFileData=()=>mxUtils.getXml(new mxCodec().encode(graph.model));window.Draw={loadPlugin:fn=>fn(ui)};
                window.trellisHistory={request:(method,payload)=>require('electron').ipcRenderer.invoke('history-storage',method,payload)};void 0;
            `); // NEW
            if (usersFirst) await load('plugins/garden_planner_plugins/Trellis_Users.js'); // NEW
            await load('plugins/garden_planner_plugins/Created_Change_Map.js'); // NEW
            if (!usersFirst) await load('plugins/garden_planner_plugins/Trellis_Users.js'); // NEW
            await run(fs.readFileSync(path.join(__dirname, 'project-identity-fixture.cjs'), 'utf8').replace("if (typeof module === 'object' && module.exports) module.exports = api; else globalThis.identityFixture = api;", 'globalThis.identityFixture = api;')); // NEW
            await run("identityFixture.register(Trellis.users,window);identityFixture.seedProject(Trellis.users,'Alice');window.file={fileObject:{path:'/garden.drawio'},stat:{size:102400},isModified:()=>false};events.fireEvent(new mxEventObject('fileLoaded'));void 0;"); await settle(); // NEW
            await run("window.button=document.querySelector('.trellis-history-storage-button');window.popover=document.getElementById(button.getAttribute('aria-controls'));void 0;"); // NEW
            assert.equal(await run('button.parentNode===ui.menubar.container&&!ui.toolbarContainer.contains(button)&&!button.hidden'), true); // NEW
            const layout = await run('({button:button.getBoundingClientRect().toJSON(),row:ui.menubar.container.getBoundingClientRect().toJSON(),font:getComputedStyle(button).fontSize,border:getComputedStyle(button).borderWidth})'); // NEW
            assert.ok(Math.abs(layout.button.right - layout.row.right) <= 24); assert.ok(layout.button.top >= layout.row.top && layout.button.bottom <= layout.row.bottom); assert.equal(layout.border, '0px'); // NEW
            if (usersFirst) await snapshot('resting-light'); // NEW
            await run(exchangeDashboardSource()); // CHANGE
            await run("window.dashboard=exchangeDashboard.mount();Object.assign(dashboard.wrap.style,{left:'0px',top:'128px',width:'100vw'});window.dashboardPointerHits=0;dashboard.wrap.addEventListener('pointerdown',()=>dashboardPointerHits++);void 0;"); // CHANGE: match the screenshot's dashboard crossing the Storage card.
            win.webContents.focus(); await run('button.focus();void 0;'); win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' }); await settle(); // NEW
            assert.equal(await run("document.activeElement===popover.querySelector('.trellis-history-storage-link')&&!popover.hidden"), true, await run('JSON.stringify({active:document.activeElement.outerHTML,hidden:popover.hidden})')); // NEW
            win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await settle(); // NEW
            assert.equal(await run('popover.hidden&&document.activeElement===button'), true); // NEW
            await run('button.click();void 0;'); await settle(); // NEW
            const bounds = await run('popover.getBoundingClientRect().toJSON()'); assert.ok(bounds.left >= 0 && bounds.top >= 0 && bounds.right <= 1200 && bounds.bottom <= 760); // NEW
            assert.equal(await run('popover.scrollWidth<=popover.clientWidth'), true, 'popover explanation must wrap inside the card'); // NEW
            const overlap = await run(`(()=>{ // CHANGE
                const card=popover.getBoundingClientRect(),bar=dashboard.panel.getBoundingClientRect(); // CHANGE
                const left=Math.max(card.left,bar.left),right=Math.min(card.right,bar.right),top=Math.max(card.top,bar.top),bottom=Math.min(card.bottom,bar.bottom); // CHANGE
                const x=(left+right)/2,y=(top+bottom)/2;window.storagePointerHits=0;popover.addEventListener('pointerdown',()=>storagePointerHits++); // CHANGE
                return{width:right-left,height:bottom-top,x,y,promoted:popover.matches(':popover-open'),hit:popover.contains(document.elementFromPoint(x,y))}; // CHANGE
            })()`); // CHANGE
            assert.ok(overlap.width > 0 && overlap.height > 0, 'production dashboard must overlap Storage'); // CHANGE
            assert.equal(overlap.promoted, true); assert.equal(overlap.hit, true, 'Storage owns hit targets above the dashboard'); // CHANGE
            for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, x: Math.round(overlap.x), y: Math.round(overlap.y), button: 'left', clickCount: 1 }); // CHANGE
            await settle(); assert.equal(await run('storagePointerHits===1&&dashboardPointerHits===0&&!popover.hidden'), true, 'native pointer reaches Storage instead of the dashboard'); // CHANGE
            if (usersFirst) { // NEW
                await snapshot('popover-light'); // NEW
                await run("document.body.style.colorScheme='dark';document.documentElement.setAttribute('data-trellis-dialog-theme','midnight');void 0;"); await settle(); // NEW
                assert.equal(await run("getComputedStyle(popover).backgroundColor==='rgb(42, 51, 53)'"), true); await snapshot('popover-dark'); // NEW
                await run("document.body.style.colorScheme='light';document.documentElement.setAttribute('data-trellis-dialog-theme','parchment');void 0;"); // NEW
                await run("window.originalRequest=trellisHistory.request;trellisHistory.request=(method,payload)=>method==='statistics'?Promise.reject(new Error('UnavailableStoragePath'.repeat(12))):originalRequest(method,payload);Trellis.history.refreshStorage();"); await settle(); // NEW
                assert.equal(await run("!document.querySelector('.trellis-history-storage-warning').hidden&&popover.scrollWidth<=popover.clientWidth"), true, 'long warnings must wrap'); // NEW
                await run('trellisHistory.request=originalRequest;Trellis.history.refreshStorage();'); await settle(); // NEW
            } // NEW
            await run("window.modal=document.createElement('section');modal.className='geDialog';modal.setAttribute('aria-modal','true');modal.innerHTML='<button>Dialog action</button>';document.body.appendChild(modal);modal.firstChild.focus();void 0;"); await settle(); // CHANGE
            assert.equal(await run("popover.hidden&&!popover.matches(':popover-open')&&button.getAttribute('aria-expanded')==='false'&&document.activeElement===modal.firstChild"), true, 'a dialog dismisses Storage without losing focus'); // CHANGE
            await run('modal.remove();void 0;'); await settle(); assert.equal(await run('popover.hidden'), true, 'removing a dialog does not reopen Storage'); // CHANGE
            await run('button.click();void 0;'); await settle(); assert.equal(await run("popover.matches(':popover-open')"), true, 'Storage reopens deliberately'); // CHANGE
            await run("events.fireEvent(new mxEventObject('fileLoaded'));void 0;"); await settle(); assert.equal(await run("popover.hidden&&!popover.matches(':popover-open')"), true, 'document changes release the top layer'); // CHANGE
            await run('button.click();void 0;'); await settle(); // CHANGE
            assert.doesNotMatch(await run('button.textContent'), /error/i);
            await resize(420); assert.equal(await run('button.hidden&&popover.hidden'), true);
            if (usersFirst) await snapshot('narrow'); // NEW
            await resize(1200); assert.equal(await run('!button.hidden'), true);
            await run('button.click();void 0;'); await settle(); // CHANGE
            const historyPoint = await run("(()=>{const link=popover.querySelector('.trellis-history-storage-link'),r=link.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;if(!link.contains(document.elementFromPoint(x,y)))throw Error('View history is covered');return{x,y}})()"); // CHANGE
            for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, x: Math.round(historyPoint.x), y: Math.round(historyPoint.y), button: 'left', clickCount: 1 }); await settle(); // CHANGE: verify the action through Chromium rather than a synthetic click.
            assert.equal(await run("popover.hidden&&!!document.querySelector('.trellis-history-storage-details')"), true); // NEW
        } // NEW
        console.log('HISTORY_STORAGE_CHROMIUM_OK'); clearTimeout(watchdog); win.destroy(); service.close(); app.exit(0); // NEW
    } catch (error) { // NEW
        console.error(error.stack || error); await snapshot('failure'); clearTimeout(watchdog); win.destroy(); service.close(); app.exit(1); // NEW
    } // NEW
}); // NEW
