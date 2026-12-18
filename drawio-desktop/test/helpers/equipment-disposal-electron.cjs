const { app, BrowserWindow } = require('electron'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict'); // NEW
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-equipment-disposal-')); app.setPath('userData', directory); // NEW
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // NEW
app.whenReady().then(async () => { // NEW
    const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, backgroundThrottling: false, offscreen: true } }); // NEW
    win.webContents.on('console-message', event => { if (event.level === 'error') console.error(event.message); }); // NEW
    const timer = setInterval(() => { if (process.env.TRELLIS_FIXTURE_STOP_FILE && fs.existsSync(process.env.TRELLIS_FIXTURE_STOP_FILE)) { win.destroy(); app.exit(1); } }, 250); // NEW
    try { // NEW
        const run = code => win.webContents.executeJavaScript(code), webapp = path.resolve(__dirname, '../../drawio/src/main/webapp'); // NEW
        await win.loadURL('data:text/html,<div id="graph"></div><button id="outside">Outside</button>'); // NEW
        win.webContents.debugger.attach('1.3'); await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }); // NEW
        await run('window.mxLoadResources=false;window.mxLoadStylesheets=false;'); await run(fs.readFileSync(path.join(webapp, 'mxgraph/mxClient.js'), 'utf8')); // NEW
        await run(`window.graph=new mxGraph(document.getElementById('graph'));window.ui={editor:{graph},menus:{get:()=>null},actions:{addAction(){return {};},get(){return null;}}};window.Draw={loadPlugin:fn=>fn(ui)};window.garden=graph.insertVertex(null,'garden','',0,0,100,100);`); // NEW
        await run(require('./fixture-source.cjs').pluginRuntime());
        await run(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Garden_Equipment.js'), 'utf8')); // NEW
        const result = await run(`(()=>{graph.__trellisEquipment.openDialog(garden,{detached:true,snapshot:{canEdit:true,equipment:{items:[]},taskTypes:{items:[]},capabilities:{items:[]}}});const outside=document.getElementById('outside');outside.focus();const trapped=document.activeElement!==outside;graph.destroy();outside.focus();return {trapped,released:document.activeElement===outside,remaining:document.querySelectorAll('.trellis-eq-overlay').length};})()`); // NEW
        assert.deepEqual(result, { trapped: true, released: true, remaining: 0 }); console.log('EQUIPMENT_DISPOSAL_RESULT:' + JSON.stringify(result)); clearInterval(timer); win.destroy(); app.quit(); // NEW
    } catch (error) { console.error(error.stack); clearInterval(timer); win.destroy(); app.exit(1); } // NEW
}); // NEW
