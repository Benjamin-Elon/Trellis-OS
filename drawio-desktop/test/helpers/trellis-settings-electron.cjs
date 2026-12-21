/** Shipped settings forms in real hidden Chromium; database scopes are real, account IPC is an isolated fixture. */ // NEW
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'); // NEW
const { app, BrowserWindow, ipcMain } = require('electron'); // NEW
const root = path.resolve(__dirname, '../..'), webapp = path.join(root, 'drawio/src/main/webapp'), output = path.join(root, '.test-artifacts/tabbed-settings'); // NEW
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-tabbed-settings-')); app.setPath('userData', profile); // NEW
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // NEW
const watchdog = setTimeout(() => { console.error('Settings layout fixture timed out'); app.exit(1); }, 150000); // CHANGE: exercise ordinary save recovery as well as initial setup within the parent's bound.
app.whenReady().then(async () => { // NEW
    const { countryCurrency, currencyCodes } = await import('../../src/main/trellis-exchange-rates.js');
    ipcMain.handle('settings-currency', (_event, country) => ({
        country, automatic: countryCurrency(country), currency: countryCurrency(country), override: null, codes: currencyCodes
    }));
    const { createReferenceDatabaseService } = await import('../../src/main/trellis-reference-database.js'), Database = require('better-sqlite3'); // NEW
    const service = createReferenceDatabaseService({ Database, readDefaults: () => new Database(path.join(root, 'trellis_database/Trellis_database.sqlite'), { readonly: true }) }); // NEW
    ipcMain.handle('settings-reference', (_event, method, payload) => service.request('settings-test', method, payload)); // NEW
    const win = new BrowserWindow({ show: false, width: 1500, height: 1000, webPreferences: { sandbox: false, nodeIntegration: true, contextIsolation: false, backgroundThrottling: false, offscreen: true } }); // CHANGE: hidden preparation stages need the same native frame clock as the existing cluster fixture.
    win.webContents.setFrameRate(60); // CHANGE: retain real compositor frames and the existing first-save deadline.
    const run = source => win.webContents.executeJavaScript(source), load = relative => {
        const source = fs.readFileSync(path.join(webapp, relative), 'utf8');
        // This fixture enables Node for IPC. Give the shared catalog its normal browser export.
        const script = relative === 'js/trellis-narration-catalog.js' ? '(function(module){\n' + source + '\n})();' : source;
        return run(script + '\n;void 0;\n//# sourceURL=' + relative);
    };
    win.webContents.on('console-message', event => { if (event.level === 'error') console.error(event.message); }); // NEW
    try { // NEW
        const host = path.join(profile, 'host.html'); fs.writeFileSync(host, '<!doctype html><body style="margin:0;font:14px Arial,sans-serif;background:#F6F2EA"><div id="graph" style="position:absolute;inset:0;overflow:auto"></div></body>'); await win.loadFile(host); // NEW
        await run("document.head.appendChild(document.createElement('style')).textContent=" + JSON.stringify(fs.readFileSync(path.join(webapp, 'styles/trellis-splash.css'), 'utf8')) + ';void 0;'); // CHANGE: exercise the actual shared picker geometry.
        win.webContents.debugger.attach('1.3'); await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }); // NEW
        await run('window.mxLoadResources=false;window.mxLoadStylesheets=false;window.Draw={loadPlugin(){}};void 0;'); await load('js/trellis-personal-preferences.js'); await load('mxgraph/mxClient.js'); await load('plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'); // NEW
        await run(` // NEW
            window.graph=new mxGraph(document.getElementById('graph'));graph.isSpecialColor=()=>false;graph.setHtmlLabels(true);graph.convertValueToString=cell=>cell.value?.getAttribute?.('label')||''; // NEW
            const actions=new Map();window.ui=Object.assign(new mxEventSource(),{editor:Object.assign(new mxEventSource(),{graph}),actions:{addAction(id,fn){const action={funct:fn};actions.set(id,action);return action},get:id=>actions.get(id)},menus:{get:()=>null},getCurrentFile:()=>({getTitle:()=> 'Settings fixture',isEditable:()=>true}),handleError(error){throw error},setStatus(){},dialogs:[]}); // NEW
            ui.showDialog=(node,width,height,modal,closable,onClose)=>{const frame=document.createElement('div');frame.className='geDialog trellis-surfaces';frame.style.cssText='position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);display:flex;width:'+width+'px;height:'+height+'px;max-width:calc(100vw - 40px);border:1px solid var(--trellis-surface-border,#D7CBBA);border-radius:6px;box-shadow:0 10px 35px #0002;background:var(--trellis-surface-canvas,#F6F2EA);z-index:2000000000';frame.append(node);document.body.append(frame);ui.dialogs.push({frame,onClose});ui.dialog={container:frame};}; // NEW
            ui.hideDialog=()=>{const dialog=ui.dialogs.pop();dialog?.frame.remove();dialog?.onClose?.();ui.dialog=ui.dialogs.length?{container:ui.dialogs.at(-1).frame}:null}; // NEW
            const fixtureFile=ui.getCurrentFile();
            ui.getCurrentFile=()=>fixtureFile;
            window.Draw={loadPlugin:fn=>fn(ui)};window.Editor={moveImage:''}; // NEW
            graph.__trellisUsers={isEnabled:()=>true,isAdmin:()=>true,getCurrentUser:()=>({id:'admin',admin:true}),getDiagramKey:()=> 'settings-fixture',getAccessSummary:cell=>({ownerCellId:cell.id,ownerUserId:'admin'}),effectiveCapabilitiesForCell:()=>[],canManagePlanting:()=>true};Trellis.users=graph.__trellisUsers; // NEW
            window.trellisReferenceDatabase={request:(method,payload)=>require('electron').ipcRenderer.invoke('settings-reference',method,payload)}; // NEW
            window.trellisIdentity={getSession:async()=>({identityId:'settings-admin',generation:1}),onStatus:()=>()=>{}}; // NEW
            window.trellisGardenLibrary={cities:async()=>({cities:window.cityRows.map(row=>({cityId:String(row.city_id),name:row.city_name,country:row.country_name,region:row.region_name}))}),getReferenceCity:async()=>({city:{cityId:String(projectCity.city_id),name:projectCity.city_name,country:projectCity.country_name,region:projectCity.region_name}}),setReferenceCity:async()=>({}),
                getCurrencyPreference:()=>require('electron').ipcRenderer.invoke('settings-currency',projectCity.country_name)};void 0; // NEW
        `); // NEW
        for (const name of ['trellis-reference-core', 'trellis-reference-drafts', 'trellis-project-location', 'trellis-project-license', 'trellis-popup', 'trellis-settings', 'trellis-garden-home', 'trellis-quickstart-catalog', 'trellis-narration-catalog', 'trellis-narration']) await load('js/' + name + '.js'); // NEW
        await run("document.head.appendChild(document.createElement('style')).textContent=" + JSON.stringify(fs.readFileSync(path.join(webapp, 'maps/canvas.css'), 'utf8')) + ';void 0;');
        await run(require('./fixture-source.cjs').pluginRuntime());
        await load('js/trellis-map-storage.js');
        await load('js/trellis-gestures.js');
        await load('js/trellis-map.js');
        await load('js/trellis-garden-placement.js');
        await load('js/trellis-location-editor.js');
        for (const name of ['Planting_Group', 'Garden_References', 'Garden_Quickstart']) await load('plugins/garden_planner_plugins/' + name + '.js'); // NEW
        await run(`(async()=>{ // NEW
            const node=mxUtils.createXmlDocument().createElement('object');for(const [key,value]of Object.entries({garden_module:'1',garden_name:'Garden',label:'Garden',trellis_owner_user_id:'admin',trellis_reference_pending:'1'}))node.setAttribute(key,value); // NEW
            const metadata=mxUtils.createXmlDocument().createElement('object');metadata.setAttribute('trellis_users_diagram_id','settings-fixture');graph.model.setValue(graph.getDefaultParent(),metadata); // NEW
            window.garden=graph.insertVertex(null,'garden',node,300,120,600,600,'swimlane;fillColor=#fffdfA');const prepared=await graph.__trellisReferences.initialize(garden);window.cityRows=TrellisReferenceCore.project(prepared.store).tables.Cities;window.projectCity=cityRows.find(row=>row.city_name==='Langley')||cityRows.find(row=>row.timezone)||cityRows[0];prepared.finalize(projectCity.city_id);prepared.apply(); // NEW
            for(const [key,value]of Object.entries({unit_system:'metric',default_bed_width_cm:'100',default_bed_length_cm:'200',plant_circle_max_per_planting:'200',plant_circle_max_total:'1000'}))graph.model.setValue(garden,(()=>{const next=garden.value.cloneNode(true);next.setAttribute(key,value);return next})()); // NEW
            TrellisProjectLocation.write(ui,TrellisProjectLocation.capture(projectCity.city_id,graph.__trellisReferences.read(garden)));TrellisProjectLicense.write(ui,{version:1,category:'personal',organization:''});graph.setSelectionCell(garden);await graph.__trellisSettings.open({garden,tab:'project'}); // NEW
        })()`); // NEW
        fs.mkdirSync(output, { recursive: true }); // NEW
        assert.deepEqual(await run(`(()=>{
            const modes = document.querySelectorAll('.trellis-location-modes button');
            const visible = selector => !!document.querySelector(selector).getClientRects().length;
            const state = () => [visible('[data-trellis-quickstart=settings-city]'),visible('[aria-label="Project address"]')];
            const city = state();
            modes[1].click();
            const exact = state();
            modes[0].click();
            return [city,exact,state()];
        })()`), [[true,false],[false,true],[true,false]]);
        assert.deepEqual(await run("[...document.querySelector('[data-trellis-quickstart=settings-bed-width]').closest('section').querySelectorAll('input[type=checkbox]')].map(input=>[input.checked,input.nextElementSibling.disabled,input.nextElementSibling.value])"), [[true,false,'0.45'],[true,false,'0.75'],[true,false,'1']]); // CHANGE: fresh forms load enabled presets before reading draft controls.
        assert.equal(await run("document.querySelectorAll('[aria-label=\"Project use\"] button').length"), 2); assert.equal(await run("document.querySelector('[aria-label=\"Project use\"]').getAttribute('role')"), 'group'); // CHANGE
        await run("window.commercialConfirmations=[];ui.confirm=(message,yes,no)=>commercialConfirmations.push({message,yes,no});window.commercialButtons=[...document.querySelector('[aria-label=\"Project use\"]').querySelectorAll('button')];commercialButtons[1].focus();void 0;"); // CHANGE
        assert.deepEqual(await run("commercialButtons.map(button=>[button.dataset.trellisButtonVariant,button.getAttribute('aria-pressed')])"), [['mode', 'true'], ['mode', 'false']]); // NEW
        win.webContents.focus(); win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' }); win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' }); // CHANGE
        await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // NEW
        assert.equal(await run('commercialConfirmations.length'), 1); // NEW
        await run('commercialConfirmations.shift().yes();void 0;'); // NEW
        assert.equal(await run("document.querySelectorAll('[aria-label=\"Project use\"] button')[1].getAttribute('aria-pressed')"), 'true'); // CHANGE
        assert.equal(await run('TrellisProjectLicense.read(ui).version'), 1); // NEW: native activation changes only the draft.
        await run('commercialButtons[0].click();commercialConfirmations.shift().yes();void 0;'); // NEW
        assert.equal(await run("document.querySelectorAll('[aria-label=\"Project use\"] button')[0].getAttribute('aria-pressed')"), 'true'); // CHANGE
        for (const tab of ['project', 'garden', 'preferences', 'project']) { // NEW
            await run(`document.querySelector('[role=tab][data-settings-tab=${tab}]').click();new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`); // NEW
            if (tab === 'preferences') { for (let i = 0; i < 100 && !await run("!!document.querySelector('.trellis-settings-location')"); i++) await new Promise(resolve => setTimeout(resolve, 20)); assert.equal(await run("!!document.querySelector('.trellis-settings-location')"), true); } // NEW
            if (tab === 'garden') assert.deepEqual(await run("[...document.querySelector('[role=tabpanel]:not([hidden])').querySelectorAll('h3')].map(node=>node.textContent)"), ['Shared garden settings', 'Garden location', 'Display units', 'Your layout defaults']);
            if (tab === 'preferences') {
                assert.equal(await run(`(() => {
                    const control = document.querySelector('[aria-label="Preferred currency"]');
                    control.scrollIntoView({block:'center'});
                    return control.value === '' && control.options.length > 100;
                })()`), true);
                assert.equal(await run("!!document.querySelector('[role=tabpanel]:not([hidden]) [aria-label=\"Display units\"]')"), false); // CHANGE: units live only in Garden.
                assert.deepEqual(await run("[...document.querySelectorAll('[data-performance-setting]')].map(input=>[input.dataset.performanceSetting,input.value,input.disabled])"), [['perPlanting','200',false],['total','1000',false],['expandedGroups','2',false]]); // NEW
                assert.equal(await run("document.querySelector('[data-performance-setting]').closest('section').querySelector('h3').textContent"), 'Performance'); // NEW
            } // NEW
            const layout = await run(`(()=>{const dialog=document.querySelector('.trellis-settings-dialog'),r=dialog.getBoundingClientRect(),footer=dialog.querySelector('.trellis-settings-footer').getBoundingClientRect();return{tab:dialog.dataset.settingsTab,fits:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,horizontalOverflow:dialog.scrollWidth>dialog.clientWidth+1,footerVisible:footer.bottom<=innerHeight};})()`); // NEW
            assert.deepEqual(layout, { tab, fits: true, horizontalOverflow: false, footerVisible: true }); // NEW
            await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); // NEW: flush the hidden compositor before retaining the next frame.
            await new Promise(resolve => setTimeout(resolve, 100)); // NEW: wait for the hidden compositor's next frame before recording it.
            fs.writeFileSync(path.join(output, tab + '-settings.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
        } // NEW
        assert.deepEqual(await run(`(async()=>{
            document.querySelector('.trellis-location-modes button:last-child').click();
            const input=document.querySelector('[aria-label="Project address"]');
            const wrapper=input.closest('.trellis-location');
            window.trellisCityData={
                address:async()=>({matches:[{label:'Langley, British Columbia, Canada',city:'Langley',lat:49.105,lng:-122.66}]}),
                climate:async({lat,lng})=>({city:{...projectCity,latitude:lat,longitude:lng},monthly:[],provenance:{source:'nasa-power'}})
            };
            input.value='Langley';input.nextElementSibling.click();
            await new Promise(resolve=>setTimeout(resolve,0));
            wrapper.querySelector('.trellis-location-results button').click();
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
            const preview=wrapper.querySelector('.trellis-location-map').parentElement;
            delete window.trellisCityData;
            return [preview.hidden,preview.open,preview.querySelector('summary').textContent,wrapper.querySelector('.trellis-climate-info').textContent];
        })()`),[false,false,'Show map','✓ Local climate ready · Langley']);
        await new Promise(resolve=>setTimeout(resolve,150));
        fs.writeFileSync(path.join(output,'exact-location.png'),(await win.webContents.capturePage(undefined,{stayHidden:true})).toPNG());
        await run("document.querySelector('.trellis-location-modes button:first-child').click();window.projectPicker=document.querySelector('[data-trellis-quickstart=settings-city] .trellis-city-picker');projectPicker.open=true;window.citySearch=projectPicker.querySelector('input');citySearch.value='Canada';citySearch.dispatchEvent(new Event('input'));void 0;");
        for (let i = 0; i < 100 && !await run("!!projectPicker.querySelector('.trellis-city-tree button')"); i++) await new Promise(resolve => setTimeout(resolve, 20)); // CHANGE
        assert.equal(await run("!!projectPicker.querySelector('.trellis-city-tree details details button')"), true); // CHANGE
        for (const night of [false, true]) { // CHANGE
            await run('Trellis.ui.dialogTheme.setNightMode(' + night + ');void 0;'); await new Promise(resolve => setTimeout(resolve, 150)); // CHANGE
            for (const width of [1500, 850]) { // CHANGE
                win.setSize(width, 1000); await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // CHANGE
                assert.equal(await run("(()=>{const popup=projectPicker.querySelector('.trellis-city-popup'),tree=popup.querySelector('.trellis-city-tree'),bounds=popup.getBoundingClientRect();return bounds.left>=0&&bounds.right<=innerWidth&&tree.scrollWidth<=tree.clientWidth+1;})()"), true); // CHANGE
                fs.writeFileSync(path.join(output, 'city-picker-' + (night ? 'night' : 'day') + '-' + width + '.png'), (await win.webContents.capturePage(undefined, { stayHidden: true })).toPNG()); // CHANGE
            } // CHANGE
        } // CHANGE
        await run("citySearch.focus();void 0;"); // CHANGE
        win.webContents.focus(); // CHANGE: send native keys to the emulated hidden renderer after resizing.
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Down' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Down' }); // CHANGE
        await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // CHANGE: wait for native input dispatch before inspecting focus.
        assert.equal(await run("document.activeElement.closest('.trellis-city-tree')!==null"), true, await run("JSON.stringify({active:document.activeElement.outerHTML.slice(0,240),open:projectPicker.open,disabled:[...projectPicker.querySelectorAll('.trellis-city-tree button')].map(node=>node.disabled)})")); // CHANGE
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' }); win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' }); // CHANGE
        await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // CHANGE
        assert.equal(await run('projectPicker.open'), false); // CHANGE
        await run('Trellis.ui.dialogTheme.setNightMode(false);void 0;'); win.setSize(1500, 1000); // CHANGE
        await run("document.querySelector('[data-settings-tab=preferences]').click();window.performanceBefore=mxUtils.getXml(new mxCodec().encode(graph.model));window.performanceInput=document.querySelector('[data-performance-setting=expandedGroups]');performanceInput.value='11';performanceInput.dispatchEvent(new Event('change'));void 0;"); // NEW
        assert.equal(await run("performanceInput.getAttribute('aria-invalid')"), 'true'); assert.equal(await run('TrellisPerformance.install(ui).get().expandedGroups'), 2); // NEW
        await run("performanceInput.value='3';performanceInput.dispatchEvent(new Event('change'));void 0;"); assert.equal(await run('TrellisPerformance.install(ui).get().expandedGroups'), 3); // NEW
        assert.equal(await run('mxUtils.getXml(new mxCodec().encode(graph.model))===performanceBefore'), true); // NEW
        await win.setSize(850, 760); await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // NEW
        assert.equal(await run("(()=>{const d=document.querySelector('.trellis-settings-dialog'),f=d.querySelector('.trellis-settings-footer').getBoundingClientRect();return d.scrollWidth<=d.clientWidth+1&&f.bottom<=innerHeight})()"), true); // NEW
        fs.writeFileSync(path.join(output, 'performance-narrow.png'), (await win.webContents.capturePage(undefined, { stayHidden: true })).toPNG()); // NEW
        await win.setSize(1500, 1000); // NEW
        await run(`document.querySelector('[role=tab][data-settings-tab=project]').click();document.querySelector('[data-trellis-quickstart=settings-city]').value='';document.querySelector('[data-trellis-quickstart=settings-save]').click();void 0;`); // NEW
        assert.equal(await run("document.querySelector('.trellis-settings-dialog').dataset.settingsTab"), 'project'); assert.match(await run("document.querySelector('.trellis-settings-error').textContent"), /City is required/); // NEW
        await run(`(async()=>{ // CHANGE: exercise the moved control through real Garden forms and preference persistence.
            ui.hideDialog();await graph.__trellisSettings.open({garden,tab:'garden'}); // CHANGE
            window.layoutPaths=()=>[...document.querySelector('[data-trellis-quickstart=settings-bed-width]').closest('section').querySelectorAll('input[type=checkbox]')]; // CHANGE
            window.pathState=()=>layoutPaths().map(input=>[input.checked,input.nextElementSibling.disabled,input.nextElementSibling.value]); // CHANGE
            window.unitsControl=()=>document.querySelector('[aria-label="Display units"]'); // CHANGE
            window.settingsBefore=mxUtils.getXml(new mxCodec().encode(graph.model));window.settingsUndo=new mxUndoManager();graph.model.addListener(mxEvent.UNDO,(_sender,event)=>settingsUndo.undoableEditHappened(event.getProperty('edit'))); // CHANGE
        })()`); // CHANGE
        await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // CHANGE
        await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true});await new Promise(resolve=>setTimeout(resolve,100)); // CHANGE: flush the hidden compositor before retaining the initial Garden form.
        fs.writeFileSync(path.join(output,'garden-defaults.png'),(await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true})).toPNG()); // CHANGE
        await run(` // CHANGE
            const paths=layoutPaths();paths[0].nextElementSibling.value='0.6';paths[0].nextElementSibling.dispatchEvent(new Event('input'));paths[1].checked=false;paths[1].dispatchEvent(new Event('change')); // CHANGE
            window.bedWidthControl=document.querySelector('[data-trellis-quickstart=settings-bed-width]');bedWidthControl.value='1.25';bedWidthControl.dispatchEvent(new Event('input')); // CHANGE
            window.marginControl=[...document.querySelectorAll('label')].find(label=>label.textContent.startsWith('External margin')).parentElement.querySelector('input');marginControl.value='0.6'; // CHANGE
            unitsControl().value='imperial';unitsControl().dispatchEvent(new Event('change')); // CHANGE
        void 0;`); // CHANGE
        assert.equal(await run('TrellisPreferences.units(ui)'), 'imperial'); // CHANGE
        assert.deepEqual(await run('pathState()'), [[true,false,'1.969'],[false,true,'2.461'],[true,false,'3.281']]); // CHANGE
        assert.deepEqual(await run('[bedWidthControl.value,marginControl.value]'), ['4.101','1.969']); // CHANGE
        await run("unitsControl().value='metric';unitsControl().dispatchEvent(new Event('change'));void 0;"); // CHANGE
        assert.deepEqual(await run('pathState()'), [[true,false,'0.6'],[false,true,'0.75'],[true,false,'1']]); // CHANGE
        assert.deepEqual(await run('[bedWidthControl.value,marginControl.value]'), ['1.25','0.6']); // CHANGE
        for (const night of [false,true]) { // CHANGE: the extra section must remain usable in both themes and narrow windows.
            await run('Trellis.ui.dialogTheme.setNightMode('+night+');void 0;'); // CHANGE
            win.setSize(850,760);await run("unitsControl().scrollIntoView({block:'center'});new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))"); // CHANGE
            assert.equal(await run("(()=>{const d=document.querySelector('.trellis-settings-dialog'),body=d.querySelector('.trellis-settings-body'),footer=d.querySelector('.trellis-settings-footer').getBoundingClientRect(),u=unitsControl().getBoundingClientRect();return d.scrollWidth<=d.clientWidth+1&&body.scrollWidth<=body.clientWidth+1&&footer.bottom<=innerHeight&&u.top>=0&&u.bottom<=footer.top;})()"),true); // CHANGE
            fs.writeFileSync(path.join(output,'garden-'+(night?'night':'day')+'-narrow.png'),(await win.webContents.capturePage(undefined,{stayHidden:true})).toPNG()); // CHANGE
        } // CHANGE
        win.setSize(1500,1000);await run('Trellis.ui.dialogTheme.setNightMode(false);void 0;'); // CHANGE
        await run("layoutPaths()[0].nextElementSibling.value='';layoutPaths()[0].nextElementSibling.dispatchEvent(new Event('input'));unitsControl().value='imperial';unitsControl().dispatchEvent(new Event('change'));void 0;"); // CHANGE
        assert.equal(await run('layoutPaths()[0].nextElementSibling.value'),''); // CHANGE
        assert.match(await run("document.querySelector('.trellis-settings-error').textContent"),/unfinished path widths/); // CHANGE
        assert.deepEqual(await run('layoutPaths().map(input=>input.checked)'),[true,false,true]); // CHANGE
        assert.equal(await run('mxUtils.getXml(new mxCodec().encode(graph.model))===settingsBefore&&!settingsUndo.canUndo()'),true); // CHANGE
        await run("[...document.querySelector('.trellis-settings-footer').querySelectorAll('button')].find(button=>button.textContent==='Cancel').click();void 0;"); // CHANGE
        assert.equal(await run('TrellisPreferences.units(ui)'),'imperial'); // CHANGE
        assert.equal(await run("TrellisPreferences.gardenDefaults(ui,garden).default_path_medium_enabled"),'1'); // CHANGE: Cancel discards the unchecked layout draft.
        await run("TrellisPreferences.install(ui).bucket('display',[],{global:true}).patch({units:'metric'});graph.__trellisSettings.open({garden,tab:'garden'})"); // CHANGE
        assert.deepEqual(await run('pathState()'),[[true,false,'0.45'],[true,false,'0.75'],[true,false,'1']]); // CHANGE
        await run("layoutPaths()[0].nextElementSibling.value='0.6';layoutPaths()[0].nextElementSibling.dispatchEvent(new Event('input'));layoutPaths()[1].checked=false;layoutPaths()[1].dispatchEvent(new Event('change'));layoutPaths()[2].nextElementSibling.value='1.2';layoutPaths()[2].nextElementSibling.dispatchEvent(new Event('input'));document.querySelector('[data-trellis-quickstart=settings-save]').click();void 0;"); // CHANGE
        for(let i=0;i<100&&await run("!!document.querySelector('.trellis-settings-dialog')");i++)await new Promise(resolve=>setTimeout(resolve,20)); // CHANGE
        assert.equal(await run("!!document.querySelector('.trellis-settings-dialog')"),false); // CHANGE
        assert.deepEqual(await run("(()=>{const saved=TrellisPreferences.gardenDefaults(ui,garden);return[saved.default_path_small_width_cm,saved.default_path_medium_enabled,saved.default_path_large_width_cm]})()"),[60,'0',120]); // CHANGE
        assert.equal(await run('mxUtils.getXml(new mxCodec().encode(graph.model))===settingsBefore&&!settingsUndo.canUndo()'),true); // CHANGE
        await run("graph.__trellisSettings.open({garden,tab:'garden'})"); // CHANGE
        assert.deepEqual(await run('pathState()'),[[true,false,'0.6'],[false,true,'0.75'],[true,false,'1.2']]); // CHANGE
        await run("TrellisPreferences.install(ui).bucket('display',[],{global:true}).patch({units:'imperial'});void 0;"); // CHANGE: preference subscriptions also preserve saved choices and physical widths.
        assert.equal(await run('unitsControl().value'),'imperial'); // CHANGE
        assert.deepEqual(await run('pathState()'),[[true,false,'1.969'],[false,true,'2.461'],[true,false,'3.937']]); // CHANGE
        await run('ui.hideDialog();void 0;'); // CHANGE
        await load('js/trellis-geographic-core.js');
        await load('js/trellis-geographic-renderer.js');
        await load('js/trellis-globe.js');
        await load('js/trellis-geographic.js');
        await require('./garden-location-picker.cjs')({run,win,output,webapp});
        await require('./settings-save-feedback.cjs')({ run, win, output }); // NEW: ordinary Settings waits for persistence and retains applied settings across Retry/cancellation.
        await require('./first-save-feedback.cjs')({ run, win, output }); // NEW: native focus and failure recovery run against the production initial-save controller and Settings form.
        clearTimeout(watchdog); win.destroy(); service.closeOwner('settings-test'); console.log('TABBED_SETTINGS:passed'); app.exit(0); // CHANGE: report completion after renderer and database cleanup.
    } catch (error) { console.error(error.stack || error); fs.mkdirSync(output, { recursive: true }); fs.writeFileSync(path.join(output, 'layout-failure.png'), (await win.webContents.capturePage()).toPNG()); clearTimeout(watchdog); win.destroy(); service.closeOwner('settings-test'); app.exit(1); } // NEW
}).catch(error => { console.error(error); app.exit(1); }); // NEW
