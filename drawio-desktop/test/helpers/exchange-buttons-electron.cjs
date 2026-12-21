/** Verify actual Chromium styling, native activation, and viewport positioning on both production entry surfaces. */ // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const path = require('node:path'); // CHANGE
const { pathToFileURL } = require('node:url'); // CHANGE: evaluated plugins resolve their production modules from a valid document base. // NEW
const { app, BrowserWindow } = require('electron'); // NEW
const { exchangeDashboardSource } = require('./exchange-dashboard-harness.cjs'); // NEW
const project = path.resolve(__dirname, '../..'), webapp = path.join(project, 'drawio/src/main/webapp'), output = path.join(project, '.test-artifacts/exchange-buttons'); // NEW
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // NEW
const profile = path.join(app.getPath('temp'), 'trellis-exchange-buttons-' + process.pid); fs.mkdirSync(profile, { recursive: true }); app.setPath('userData', profile); // NEW
app.whenReady().then(async () => { // NEW
    const win = new BrowserWindow({ show: false, width: 1100, height: 900, webPreferences: { sandbox: false, backgroundThrottling: false } }); // NEW
    win.webContents.on('console-message', event => { if (event.level === 'error') console.error('Renderer: ' + event.message); }); // NEW
    const run = code => win.webContents.executeJavaScript(code), settle = () => new Promise(resolve => setTimeout(resolve, 150)); // NEW
    function key(keyCode) { win.webContents.focus(); win.webContents.sendInputEvent({ type: 'keyDown', keyCode }); if (keyCode === 'Return') win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode }); } // CHANGE: native Enter activation includes the character event supplied by Windows.
    /** Inspect the real theme, hover, and keyboard focus rules of detached inventory navigation. */ // NEW
    async function verifyInventoryMenu(name, surface, blue, hoverColor) { // NEW
        const appearance = await run(`(()=>{const menu=document.querySelector('[role=menu]'),item=menu.firstElementChild,style=getComputedStyle(menu),button=getComputedStyle(item),anchor=document.getElementById(menu.id)&&document.querySelector('[aria-controls="'+menu.id+'"]');return {radius:style.borderRadius,padding:style.padding,surface:style.backgroundColor,blue:button.color,variant:item.dataset.trellisButtonVariant,expectedGap:menu.hasAttribute('data-trellis-popup')?Math.max(6,(anchor.closest('.trellis-projects-root')?.querySelector('.trellis-library-content')?.getBoundingClientRect().top||0)+8-anchor.getBoundingClientRect().bottom):4,gap:menu.getBoundingClientRect().top-anchor.getBoundingClientRect().bottom};})()`); // NEW
        assert.equal(appearance.radius, '6px'); assert.equal(appearance.padding, '8px'); assert.equal(appearance.surface, surface); assert.equal(appearance.blue, blue); assert.equal(appearance.variant, 'open'); assert.ok(Math.abs(appearance.gap - appearance.expectedGap) < 0.05, JSON.stringify(appearance)); // NEW: transformed library coordinates can contain subpixel rounding.
        assert.ok(await run('(()=>{const menu=document.querySelector("[role=menu]"),r=menu.firstElementChild.getBoundingClientRect();return menu.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));})()'), 'The menu must be visible and clickable above its owning surface'); // NEW
        await run('document.querySelector("[role=menu] button").style.transition="none";void 0;'); // NEW
        win.webContents.debugger.attach('1.3'); await win.webContents.debugger.sendCommand('DOM.enable'); await win.webContents.debugger.sendCommand('CSS.enable'); // NEW
        const tree = await win.webContents.debugger.sendCommand('DOM.getDocument'), item = await win.webContents.debugger.sendCommand('DOM.querySelector', { nodeId: tree.root.nodeId, selector: '[role=menu] button' }); // NEW
        await win.webContents.debugger.sendCommand('CSS.forcePseudoState', { nodeId: item.nodeId, forcedPseudoClasses: ['hover', 'focus-visible'] }); // NEW
        assert.equal(await run('getComputedStyle(document.querySelector("[role=menu] button")).backgroundColor'), hoverColor); // NEW
        assert.ok(await run('parseFloat(getComputedStyle(document.querySelector("[role=menu] button")).outlineWidth)>0')); assert.equal(await run('getComputedStyle(document.querySelector("[role=menu] button")).outlineStyle'), 'solid'); await capture(name); win.webContents.debugger.detach(); // NEW: Chromium quantizes outline widths at the Windows display scale.
    } // NEW
    async function capture(name) { // NEW
        await settle(); await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); // NEW
        await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); fs.mkdirSync(output, { recursive: true }); // NEW
        fs.writeFileSync(path.join(output, name + '.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
    } // NEW
    /** Hold actual renderer checks open and inspect both pending and settled appearance in Chromium. */ // CHANGE
    async function verifyStableExchange(name) { // CHANGE
        await run(`entry.style.transition='none';window.beforeRefreshStatus=trellisExchange.status;window.beforeRefreshInbox=trellisExchange.inbox;window.stableStatus={qualified:true,identityId:'alice',workflows:{activity:true}};trellisExchange.status=async()=>stableStatus;trellisExchange.inbox=async()=>({unread:7,complete:false});window.dispatchEvent(new Event('focus'));entry.focus();void 0;`); await settle(); // CHANGE: measure target colors independently of hidden-window animation timing.
        const before = await run(`({color:getComputedStyle(entry).backgroundColor,label:entry.textContent,disabled:entry.getAttribute('aria-disabled'),description:entry.getAttribute('aria-label'),title:entry.title})`); // CHANGE
        assert.equal(before.color, 'rgb(245, 220, 137)'); assert.match(before.label, /\(7\+\)/); // CHANGE
        await run(`window.refreshResolvers=[];trellisExchange.status=()=>new Promise(resolve=>refreshResolvers.push(resolve));for(const listener of exchangeSubscribers)listener();void 0;`); await settle(); // CHANGE
        await run(`for(let i=0;i<4;i++){for(const listener of exchangeSubscribers)listener();for(const listener of identitySubscribers)listener({session});}void 0;`); await settle(); // CHANGE
        const pending = await run(`({color:getComputedStyle(entry).backgroundColor,label:entry.textContent,disabled:entry.getAttribute('aria-disabled'),description:entry.getAttribute('aria-label'),title:entry.title})`); // CHANGE
        assert.deepEqual(pending, before); assert.equal(await run('document.activeElement===entry'), true); assert.equal(await run('refreshResolvers.length'), 1); // CHANGE
        await run('refreshResolvers[0](stableStatus);void 0;'); await settle(); assert.equal(await run('refreshResolvers.length'), 2); // CHANGE
        assert.equal(await run('getComputedStyle(entry).backgroundColor'), before.color); assert.equal(await run('entry.textContent'), before.label); // CHANGE
        await run('trellisExchange.status=async()=>stableStatus;refreshResolvers[1](stableStatus);void 0;'); await settle(); assert.equal(await run('entry.textContent'), before.label); await capture(name + '-stable-refresh'); // CHANGE
        await run(`trellisExchange.status=async()=>({qualified:false,reason:'Coordinator disconnected.'});window.dispatchEvent(new Event('focus'));entry.dispatchEvent(new MouseEvent('mouseenter'));void 0;`); await settle(); // CHANGE
        const neutral = await run('getComputedStyle(entry).backgroundColor'); assert.notEqual(neutral, before.color); assert.equal(await run('document.querySelector("[role=tooltip]").textContent'), 'Coordinator disconnected.'); // CHANGE
        await run(`trellisExchange.status=()=>new Promise(resolve=>{window.resolveUnavailable=resolve;});for(const listener of exchangeSubscribers)listener();void 0;`); await settle(); // CHANGE
        assert.equal(await run('getComputedStyle(entry).backgroundColor'), neutral); assert.equal(await run('document.querySelector("[role=tooltip]").textContent'), 'Coordinator disconnected.'); // CHANGE
        await run(`resolveUnavailable({qualified:false,reason:'Coordinator disconnected.'});trellisExchange.status=beforeRefreshStatus;trellisExchange.inbox=beforeRefreshInbox;void 0;`); await settle(); // CHANGE
        await run('window.dispatchEvent(new Event("focus"));void 0;'); await settle(); // CHANGE
        assert.equal(await run('entry.getAttribute("aria-disabled")'), 'false', await run('JSON.stringify({qualified,source:trellisExchange.status.toString(),reason:document.querySelector("[role=tooltip]")?.textContent})')); // CHANGE: restoring the original ready bridge must also restore the launcher.
    } // CHANGE
    try { // NEW
        await win.loadURL('data:text/html,' + encodeURIComponent('<!doctype html><meta charset="utf-8"><base href="' + pathToFileURL(webapp + path.sep).href + '"><body style="margin:0;background:#edf3ed;font:14px Arial"><div id="dashboard-host"></div></body>')); // CHANGE
        await run(String.raw` // NEW
            window.Draw = { loadPlugin() {} }; window.qualified = false; window.identitySubscribers = new Set(); window.exchangeSubscribers = new Set(); window.actions = new Map(); // CHANGE
            window.session = {identityId:'alice',username:'Alice'}; // NEW: exercise signed-out and long-name splash states.
            window.trellisIdentity = { list:async()=>({identities:[],session}),getSession:async()=>session,onStatus(fn){identitySubscribers.add(fn);return()=>identitySubscribers.delete(fn);},onLocked(){return()=>{};} }; // CHANGE
            window.trellisExchange = { status:async()=>({qualified,currency:'',reason:'The Grand Exchange is awaiting qualified coordinator peer and community synchronization, garden authorization, and durable inventory reservation receipts.'}),onStatus(fn){exchangeSubscribers.add(fn);return()=>exchangeSubscribers.delete(fn);} }; // CHANGE
            window.trellisGardenLibrary = { list:async()=>({gardens:[]}),listLocal:async()=>({gardens:[],folder:'/gardens'}),cities:async()=>({cities:[]}),getReferenceCity:async()=>({city:null}) }; // NEW
            window.mxResources = {get:key=>key};window.mxEvent={addListener:(node,name,fn)=>node.addEventListener(name,fn),consume(event){event.preventDefault();event.stopPropagation();}}; // NEW
            window.ui={editor:{graph:{destroy(){},removeListener(){}},removeListener(){},addListener(){}},actions:{get:id=>actions.get(id),addAction(id,funct){const action={funct};actions.set(id,action);return action;}},menus:{get:()=>null},getCurrentFile:()=>null,showSplash(){},handleError(error){throw error;},fileLoaded(){}}; // NEW
            ui.showDialog=(panel,width,height,_modal,_closable,onClose)=>{const container=document.createElement('div');container.className='geDialog';container.style.cssText='position:fixed;left:50%;top:30px;transform:translateX(-50%);width:'+width+'px;height:'+height+'px;z-index:2000000000;background:#fff;box-shadow:0 4px 24px #0003';container.append(panel);document.body.append(container);ui.dialog={container,onClose};}; // NEW
            ui.hideDialog=()=>{const dialog=ui.dialog;if(!dialog)return;dialog.onClose?.(false);dialog.container.remove();ui.dialog=null;}; // NEW
            void 0; // NEW: executeJavaScript must return a value that Electron can serialize.
        `); // NEW
        await run('const style=document.createElement("style");style.textContent=' + JSON.stringify(fs.readFileSync(path.join(webapp, 'styles/trellis-splash.css'), 'utf8')) + ';document.head.append(style);void 0;'); // NEW
        for (const filename of ['js/trellis-personal-preferences.js', 'plugins/garden_planner_plugins/Trellis_UI_Cleanup.js', 'plugins/garden_planner_plugins/Trellis_Inventories.js', 'js/trellis-popup.js', 'js/trellis-garden-home.js']) await run(fs.readFileSync(path.join(webapp, filename), 'utf8')); // CHANGE: match the library's production popup dependency.
        await run('Trellis.ui.dialogTheme.setNightMode(true);TrellisGardenHome.showProjects(ui);void 0;'); await settle(); // CHANGE: the library is opened over the active Midnight editor preference.
        assert.equal(await run('getComputedStyle(ui.__trellisGardenHome.projectsRoot).color'), 'rgb(61, 53, 44)'); // NEW
        assert.equal(await run('ui.dialog.container.dataset.trellisSurfaceTheme'), 'parchment'); // NEW
        await run('[...document.querySelectorAll(".trellis-projects-top button")].find(button => button.textContent === "Inventories ▾").click();void 0;'); await settle(); // CHANGE: choose the named inventory launcher after sidebar navigation added an earlier button.
        await verifyInventoryMenu('inventory-library-parchment', 'rgb(255, 253, 250)', 'rgb(29, 78, 216)', 'rgb(239, 246, 255)'); // NEW
        key('Escape'); await settle(); assert.equal(await run('!!document.querySelector("[role=menu]")'), false); // NEW
        assert.equal(await run('!!document.querySelector(".trellis-projects-top .trellis-exchange-button")'), false); // NEW: Exchange moved out of the library.
        await run(`ui.hideDialog();window.splash={container:document.createElement('section'),isTrellisLicenseWizardComplete:()=>true};splash.container.className='trellis-splash-root';splash.container.innerHTML='<div class="trellis-splash-center"><button id="before-exchange">Previous</button><div class="trellis-license-contact-panel">License</div></div>';document.body.append(splash.container);ui.dialog={container:splash.container};TrellisGardenHome.attachSplash(splash,ui);window.entry=splash.container.querySelector('.trellis-splash-exchange');document.getElementById('before-exchange').focus();void 0;`); // CHANGE
        for (let index = 0; index < 5 && !await run('document.activeElement===entry'); index++) { key('Tab'); await settle(); } // CHANGE: the account menu now precedes Exchange; verify native reachability without assuming a single Tab.
        assert.equal(await run('document.activeElement===entry'), true); assert.equal(await run('entry.getAttribute("aria-disabled")'), 'true'); // NEW
        assert.equal(await run('getComputedStyle(entry).backgroundColor'), await run(`(()=>{const sample=document.createElement('span');sample.style.backgroundColor='var(--trellis-surface-header,#e5e7eb)';entry.append(sample);const color=getComputedStyle(sample).backgroundColor;sample.remove();return color;})()`)); assert.match(await run('document.querySelector("[role=tooltip]").textContent'), /app update/); // CHANGE: assert the current theme's neutral token rather than an obsolete fixed color.
        assert.equal(await run('getComputedStyle(document.querySelector("[role=tooltip]")).backgroundColor'), 'rgb(255, 253, 250)'); // NEW: detached explanations carry the library scope.
        key('Return'); await settle(); assert.equal(await run('!!document.querySelector("[role=dialog]")'), false); await capture('home-unavailable'); // NEW
        key('Escape'); await settle(); assert.equal(await run('!!document.querySelector("[role=tooltip]")'), false); assert.equal(await run('document.activeElement===entry'), true); // NEW
        await run('qualified=true;window.dispatchEvent(new Event("focus"));void 0;'); await settle(); assert.equal(await run('getComputedStyle(entry).backgroundColor'), 'rgb(245, 220, 137)'); // NEW
        // Hidden windows have no reliable OS hover target; ask Chromium to evaluate its real hover rule. // NEW
        await run('entry.style.transition="none";void 0;'); // NEW: measure the target color independently of hidden compositor animation timing.
        win.webContents.debugger.attach('1.3'); await win.webContents.debugger.sendCommand('DOM.enable'); await win.webContents.debugger.sendCommand('CSS.enable'); const tree = await win.webContents.debugger.sendCommand('DOM.getDocument'); // NEW
        const hover = await win.webContents.debugger.sendCommand('DOM.querySelector', { nodeId: tree.root.nodeId, selector: '.trellis-splash-account-row .trellis-exchange-button' }); // CHANGE
        await win.webContents.debugger.sendCommand('CSS.forcePseudoState', { nodeId: hover.nodeId, forcedPseudoClasses: ['hover'] }); await settle(); // NEW
        assert.equal(await run('getComputedStyle(entry).backgroundColor'), 'rgb(239, 208, 114)'); win.webContents.debugger.detach(); await capture('home-gold'); // NEW
        await verifyStableExchange('splash'); // CHANGE
        key('Space'); await settle(); assert.equal(await run('document.querySelectorAll("[role=dialog]").length'), 1); // NEW
        assert.equal(await run('getComputedStyle(document.querySelector("[role=dialog]")).backgroundColor'), 'rgb(250, 247, 240)'); // CHANGE: a splash Exchange workspace uses the current Parchment canvas surface.
        await run('[...document.querySelectorAll(".exchange-header button")].find(button=>button.textContent==="Back to splash").click();void 0;'); assert.equal(await run('document.activeElement===entry'), true); // CHANGE
        win.setSize(460, 720); await run('session={identityId:"alice",username:"A very long username that must wrap without hiding the Exchange button"};for(const listener of identitySubscribers)listener({session});void 0;'); await settle(); // NEW
        await run('window.savedExchangeStatus=trellisExchange.status;trellisExchange.status=async()=>({qualified:true,identityId:"alice",workflows:{activity:true}});trellisExchange.inbox=async()=>({unread:12,complete:false});window.dispatchEvent(new Event("focus"));void 0;'); await settle(); assert.equal(await run('entry.textContent'), 'Exchange (12+)'); assert.equal(await run('entry.querySelectorAll("svg").length'), 1); // NEW: unread updates retain the icon and fit the narrow row.
        assert.ok(await run('(()=>{const r=entry.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&document.documentElement.scrollWidth<=innerWidth;})()'), 'Long usernames must wrap within a narrow splash'); await capture('splash-narrow'); // NEW
        await run('session=null;for(const listener of identitySubscribers)listener({session});entry.click();void 0;'); await settle(); // NEW
        assert.equal(await run('document.querySelector("[role=dialog]").getAttribute("aria-label")'), 'Log in to use Exchange'); assert.equal(await run('document.activeElement.textContent'), 'Log in'); await capture('splash-login'); // NEW
        key('Escape'); await settle(); assert.equal(await run('!!document.querySelector("[role=dialog]")'), false); assert.equal(await run('document.activeElement===entry'), true); // NEW
        await run('trellisExchange.status=savedExchangeStatus;session={identityId:"alice",username:"Alice"};for(const listener of identitySubscribers)listener({session});ui.hideDialog();void 0;'); win.setSize(1100, 900); await settle(); // NEW
        await run(exchangeDashboardSource()); await run('window.toolbar=exchangeDashboard.mount();window.entry=toolbar.wrap.querySelector(".trellis-exchange-button");void 0;'); await settle(); // NEW
        await run('exchangeDashboard.setGarden({id:"first"});toolbar.gardenPickerBtn.click();void 0;'); await settle(); // NEW
        const inventoryClick = await run('(()=>{const r=toolbar.equipmentBtn.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};})()'); // NEW
        for (let count = 0; count < 3; count++) { // NEW: native pointerdown and click must toggle once, without stacking or reopening.
            for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, ...inventoryClick, ...(type === 'mouseMove' ? {} : { button: 'left', clickCount: 1 }) }); await settle(); // NEW
            assert.equal(await run('document.querySelectorAll("[role=menu]").length'), count % 2 === 0 ? 1 : 0); assert.equal(await run('!!toolbar.gardenPickerPopover'), false); // NEW
        } // NEW
        await verifyInventoryMenu('inventory-midnight', 'rgb(42, 51, 53)', 'rgb(147, 197, 253)', 'rgb(38, 61, 88)'); // NEW
        await run('Trellis.ui.dialogTheme.setNightMode(false);void 0;'); await verifyInventoryMenu('inventory-parchment', 'rgb(255, 253, 250)', 'rgb(29, 78, 216)', 'rgb(239, 246, 255)'); // NEW
        key('Escape'); await settle(); assert.equal(await run('document.activeElement===toolbar.equipmentBtn'), true); // NEW
        key('Space'); await settle(); assert.equal(await run('document.querySelectorAll("[role=menu]").length'), 1); // NEW
        key('Escape'); key('Return'); await settle(); assert.equal(await run('document.querySelectorAll("[role=menu]").length'), 1); // NEW
        key('Tab'); key('Tab'); await settle(); assert.equal(await run('!!document.querySelector("[role=menu]")'), false); // NEW
        await run('Trellis.ui.dialogTheme.setNightMode(true);void 0;'); // NEW
        await verifyStableExchange('dashboard'); // CHANGE
        assert.equal(await run('getComputedStyle(entry).backgroundColor'), 'rgb(245, 220, 137)'); await capture('dashboard-gold'); // NEW
        await run('qualified=false;window.dispatchEvent(new Event("focus"));void 0;'); await settle(); // NEW
        const click = await run('(()=>{const r=entry.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};})()'); // NEW
        for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, ...click, ...(type === 'mouseMove' ? {} : { button: 'left', clickCount: 1 }) }); await settle(); // NEW
        assert.equal(await run('document.activeElement===entry'), true, 'Dashboard mouse presses preserve native button focus'); assert.equal(await run('!!document.querySelector("[role=dialog]")'), false); await capture('dashboard-unavailable'); // NEW
        assert.equal(await run('getComputedStyle(document.querySelector("[role=tooltip]")).backgroundColor'), 'rgb(42, 51, 53)'); // NEW: subsequent editor explanations follow Midnight.
        await run('exchangeDashboard.hide();void 0;'); assert.equal(await run('!!document.querySelector("[role=tooltip]")'), false); // NEW
        win.setSize(420, 340); await settle(); // NEW
        await run('exchangeDashboard.mount();entry.style.position="fixed";entry.style.right="4px";entry.style.bottom="4px";entry.focus();entry.click();void 0;'); await settle(); // NEW
        const bounds = await run('(()=>{const r=document.querySelector("[role=tooltip]").getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:innerWidth,height:innerHeight};})()'); // NEW
        assert.ok(bounds.left >= 8 && bounds.top >= 8 && bounds.right <= bounds.width - 8 && bounds.bottom <= bounds.height - 8, JSON.stringify(bounds)); await capture('compact-unavailable'); // NEW
        await run('exchangeDashboard.destroy();void 0;'); assert.equal(await run('!!document.querySelector("[role=tooltip]")'), false); // NEW
        await run('TrellisInventories.openExchange({});void 0;'); await settle(); // NEW
        assert.equal(await run('getComputedStyle(document.querySelector("[role=dialog]")).backgroundColor'), 'rgb(32, 39, 41)'); // CHANGE: the editor Exchange workspace follows Midnight's canvas surface.
        assert.equal(await run('Trellis.ui.dialogTheme.getNightMode()'), true); // NEW: library visits never rewrite the saved appearance choice.
        console.log('EXCHANGE_BUTTON_RESULT:' + JSON.stringify({ bounds, screenshots: output })); win.destroy(); app.exit(0); // NEW
    } catch (error) { console.error(error.stack || error); try { await capture('failure'); } catch (_) {} win.destroy(); app.exit(1); } // NEW
}); // NEW
