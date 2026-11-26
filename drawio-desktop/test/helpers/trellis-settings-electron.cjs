/** Shipped settings forms in real hidden Chromium; database scopes are real, account IPC is an isolated fixture. */ // NEW
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'); // NEW
const { app, BrowserWindow, ipcMain } = require('electron'); // NEW
const root = path.resolve(__dirname, '../..'), webapp = path.join(root, 'drawio/src/main/webapp'), output = path.join(root, '.test-artifacts/tabbed-settings'); // NEW
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-tabbed-settings-')); app.setPath('userData', profile); // NEW
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // NEW
const watchdog = setTimeout(() => { console.error('Settings layout fixture timed out'); app.exit(1); }, 90000); // NEW
app.whenReady().then(async () => { // NEW
    const { createReferenceDatabaseService } = await import('../../src/main/trellis-reference-database.js'), Database = require('better-sqlite3'); // NEW
    const service = createReferenceDatabaseService({ Database, readDefaults: () => new Database(path.join(root, 'trellis_database/Trellis_database.sqlite'), { readonly: true }) }); // NEW
    ipcMain.handle('settings-reference', (_event, method, payload) => service.request('settings-test', method, payload)); // NEW
    const win = new BrowserWindow({ show: false, width: 1500, height: 1000, webPreferences: { sandbox: false, nodeIntegration: true, contextIsolation: false, backgroundThrottling: false } }); // NEW
    const run = source => win.webContents.executeJavaScript(source), load = relative => run(fs.readFileSync(path.join(webapp, relative), 'utf8') + '\n;void 0;'); // NEW
    win.webContents.on('console-message', event => { if (event.level === 'error') console.error(event.message); }); // NEW
    try { // NEW
        const host = path.join(profile, 'host.html'); fs.writeFileSync(host, '<!doctype html><body style="margin:0;font:14px Arial,sans-serif;background:#F6F2EA"><div id="graph" style="position:absolute;inset:0;overflow:auto"></div></body>'); await win.loadFile(host); // NEW
        win.webContents.debugger.attach('1.3'); await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }); // NEW
        await run('window.mxLoadResources=false;window.mxLoadStylesheets=false;window.Draw={loadPlugin(){}};void 0;'); await load('mxgraph/mxClient.js'); await load('plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'); // NEW
        await run(` // NEW
            window.graph=new mxGraph(document.getElementById('graph'));graph.isSpecialColor=()=>false;graph.setHtmlLabels(true);graph.convertValueToString=cell=>cell.value?.getAttribute?.('label')||''; // NEW
            const actions=new Map();window.ui=Object.assign(new mxEventSource(),{editor:Object.assign(new mxEventSource(),{graph}),actions:{addAction(id,fn){const action={funct:fn};actions.set(id,action);return action},get:id=>actions.get(id)},menus:{get:()=>null},getCurrentFile:()=>({getTitle:()=> 'Settings fixture',isEditable:()=>true}),handleError(error){throw error},setStatus(){},dialogs:[]}); // NEW
            ui.showDialog=(node,width,height,modal,closable,onClose)=>{const frame=document.createElement('div');frame.className='geDialog trellis-surfaces';frame.style.cssText='position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);display:flex;width:'+width+'px;height:'+height+'px;max-width:calc(100vw - 40px);border:1px solid var(--trellis-surface-border,#D7CBBA);border-radius:6px;box-shadow:0 10px 35px #0002;background:var(--trellis-surface-canvas,#F6F2EA);z-index:2000000000';frame.append(node);document.body.append(frame);ui.dialogs.push({frame,onClose});ui.dialog={container:frame};}; // NEW
            ui.hideDialog=()=>{const dialog=ui.dialogs.pop();dialog?.frame.remove();dialog?.onClose?.();ui.dialog=ui.dialogs.length?{container:ui.dialogs.at(-1).frame}:null}; // NEW
            window.Draw={loadPlugin:fn=>fn(ui)};window.Editor={moveImage:''}; // NEW
            graph.__trellisUsers={isEnabled:()=>true,isAdmin:()=>true,getCurrentUser:()=>({id:'admin',admin:true}),getDiagramKey:()=> 'settings-fixture',getAccessSummary:cell=>({ownerCellId:cell.id,ownerUserId:'admin'}),effectiveCapabilitiesForCell:()=>[],canManagePlanting:()=>true};Trellis.users=graph.__trellisUsers; // NEW
            window.trellisReferenceDatabase={request:(method,payload)=>require('electron').ipcRenderer.invoke('settings-reference',method,payload)}; // NEW
            window.trellisIdentity={getSession:async()=>({identityId:'settings-admin',generation:1}),onStatus:()=>()=>{}}; // NEW
            window.trellisGardenLibrary={cities:async()=>({cities:window.cityRows.map(row=>({cityId:String(row.city_id),name:row.city_name,country:row.country_name,region:row.region_name}))}),getReferenceCity:async()=>({city:{cityId:String(projectCity.city_id),name:projectCity.city_name,country:projectCity.country_name,region:projectCity.region_name}}),setReferenceCity:async()=>({})};void 0; // NEW
        `); // NEW
        for (const name of ['trellis-reference-core', 'trellis-reference-drafts', 'trellis-project-location', 'trellis-project-license', 'trellis-settings', 'trellis-garden-home', 'trellis-quickstart-catalog', 'trellis-narration-catalog', 'trellis-narration']) await load('js/' + name + '.js'); // NEW
        for (const name of ['Planting_Group', 'Garden_References', 'Garden_Quickstart']) await load('plugins/garden_planner_plugins/' + name + '.js'); // NEW
        await run(`(async()=>{ // NEW
            const node=mxUtils.createXmlDocument().createElement('object');for(const [key,value]of Object.entries({garden_module:'1',garden_name:'Garden',label:'Garden',trellis_owner_user_id:'admin',trellis_reference_pending:'1'}))node.setAttribute(key,value); // NEW
            const metadata=mxUtils.createXmlDocument().createElement('object');metadata.setAttribute('trellis_users_diagram_id','settings-fixture');graph.model.setValue(graph.getDefaultParent(),metadata); // NEW
            window.garden=graph.insertVertex(null,'garden',node,300,120,600,600,'swimlane;fillColor=#fffdfA');const prepared=await graph.__trellisReferences.initialize(garden);window.cityRows=TrellisReferenceCore.project(prepared.store).tables.Cities;window.projectCity=cityRows.find(row=>row.city_name==='Langley')||cityRows.find(row=>row.timezone)||cityRows[0];prepared.finalize(projectCity.city_id);prepared.apply(); // NEW
            for(const [key,value]of Object.entries({unit_system:'metric',default_bed_width_cm:'100',default_bed_length_cm:'200',plant_circle_max_per_planting:'200',plant_circle_max_total:'1000'}))graph.model.setValue(garden,(()=>{const next=garden.value.cloneNode(true);next.setAttribute(key,value);return next})()); // NEW
            TrellisProjectLocation.write(ui,TrellisProjectLocation.capture(projectCity.city_id,graph.__trellisReferences.read(garden)));TrellisProjectLicense.write(ui,{version:1,category:'personal',organization:''});graph.setSelectionCell(garden);await graph.__trellisSettings.open({garden,tab:'project'}); // NEW
        })()`); // NEW
        fs.mkdirSync(output, { recursive: true }); // NEW
        for (const tab of ['project', 'garden', 'preferences', 'project']) { // NEW
            await run(`document.querySelector('[role=tab][data-settings-tab=${tab}]').click();new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`); // NEW
            if (tab === 'preferences') { for (let i = 0; i < 100 && !await run("!!document.querySelector('.trellis-settings-location')"); i++) await new Promise(resolve => setTimeout(resolve, 20)); assert.equal(await run("!!document.querySelector('.trellis-settings-location')"), true); } // NEW
            const layout = await run(`(()=>{const dialog=document.querySelector('.trellis-settings-dialog'),r=dialog.getBoundingClientRect(),footer=dialog.querySelector('.trellis-settings-footer').getBoundingClientRect();return{tab:dialog.dataset.settingsTab,fits:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,horizontalOverflow:dialog.scrollWidth>dialog.clientWidth+1,footerVisible:footer.bottom<=innerHeight};})()`); // NEW
            assert.deepEqual(layout, { tab, fits: true, horizontalOverflow: false, footerVisible: true }); // NEW
            await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); // NEW: flush the hidden compositor before retaining the next frame.
            await new Promise(resolve => setTimeout(resolve, 100)); // NEW: wait for the hidden compositor's next frame before recording it.
            fs.writeFileSync(path.join(output, tab + '-settings.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
        } // NEW
        await run(`document.querySelector('[role=tab][data-settings-tab=project]').click();document.querySelector('[data-trellis-quickstart=settings-city]').value='';document.querySelector('[data-trellis-quickstart=settings-save]').click();void 0;`); // NEW
        assert.equal(await run("document.querySelector('.trellis-settings-dialog').dataset.settingsTab"), 'project'); assert.match(await run("document.querySelector('.trellis-settings-error').textContent"), /City is required/); // NEW
        console.log('TABBED_SETTINGS:passed'); clearTimeout(watchdog); win.destroy(); service.closeOwner('settings-test'); app.exit(0); // NEW
    } catch (error) { console.error(error.stack || error); fs.mkdirSync(output, { recursive: true }); fs.writeFileSync(path.join(output, 'layout-failure.png'), (await win.webContents.capturePage()).toPNG()); clearTimeout(watchdog); win.destroy(); service.closeOwner('settings-test'); app.exit(1); } // NEW
}).catch(error => { console.error(error); app.exit(1); }); // NEW
