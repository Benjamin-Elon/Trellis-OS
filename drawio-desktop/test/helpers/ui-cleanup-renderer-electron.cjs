/** Run the complete native editor and Trellis controls independently of desktop identity startup. */ // NEW
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'); // NEW
const { app, BrowserWindow } = require('electron'); // NEW
const webapp = path.resolve(__dirname, '../../drawio/src/main/webapp'); // NEW
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-ui-cleanup-')); app.setPath('userData', profile); // NEW
console.log('UI_CLEANUP_PROFILE:', profile); // NEW: the parent removes only this exited fixture's temporary profile.
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // NEW
const watchdog = setTimeout(() => { console.error('UI_CLEANUP_RENDERER: timed out'); app.exit(1); }, 60000); // NEW
app.whenReady().then(async () => { // NEW
    const win = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { sandbox: false, backgroundThrottling: false } }); // NEW
    win.webContents.on('console-message', event => { if (event.level === 'error') console.error('RENDERER:', event.message); }); // NEW
    const run = source => win.webContents.executeJavaScript(source, true).catch(error => { console.error('Failed renderer expression:', source.slice(0, 100)); throw error; }); // NEW
    const load = name => run(fs.readFileSync(path.join(webapp, name), 'utf8') + '\n;void 0;'); // NEW
    async function until(source, label) { // NEW
        const deadline = Date.now() + 10000; // NEW
        while (!await run(source)) { if (Date.now() > deadline) throw Error('Timed out: ' + label); await new Promise(resolve => setTimeout(resolve, 50)); } // NEW
    } // NEW
    try { // NEW
        await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<!doctype html><html><body class="geEditor" style="margin:0"></body></html>')); // NEW
        await run('window.mxLoadResources=false;window.mxLoadStylesheets=false;window.urlParams={embed:"1",offline:"1"};void 0'); // NEW
        await load('js/trellis-personal-preferences.js'); await load('js/app.min.js'); await load('js/trellis-local-view.js'); // NEW
        await run('mxResources.parse(' + JSON.stringify(fs.readFileSync(path.join(webapp, 'resources/dia.txt'), 'utf8')) + ');void 0'); // NEW
        const css = fs.readFileSync(path.join(webapp, 'mxgraph/css/common.css'), 'utf8') + '\n' + fs.readFileSync(path.join(webapp, 'styles/grapheditor.css'), 'utf8'); // NEW
        await run('const style=document.createElement("style");style.textContent=' + JSON.stringify(css) + ';document.head.appendChild(style);window.liveTestUi=new App();window.Draw={loadPlugin:callback=>callback(liveTestUi)};void 0'); // NEW
        await run('liveTestUi.fileLoaded(new LocalFile(liveTestUi,' + JSON.stringify('<mxfile><diagram id="smoke" name="Smoke"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>') + ',"UI smoke.drawio"));void 0'); // NEW
        await load('plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'); // NEW
        await require('./ui-cleanup-production.cjs')({ run, until, win }); // NEW
        await load('js/trellis-popup.js'); // CHANGE: match the desktop dependency before mounting Storage in the native menubar.
        await run(require('./fixture-source.cjs').pluginRuntime());
        await load('plugins/garden_planner_plugins/Created_Change_Map.js'); // NEW: this plugin appends its own History menu command after cleanup.
        await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))'); // NEW
        await require('./right-sidebar-production.cjs')({ run, until, win }); // NEW
        console.log('UI_CLEANUP_RENDERER:passed'); win.destroy(); app.exit(0); // NEW
    } catch (error) { console.error(error.stack || error); win.destroy(); app.exit(1); } // NEW
    finally { clearTimeout(watchdog); } // NEW
}).catch(error => { console.error(error); app.exit(1); }); // NEW
