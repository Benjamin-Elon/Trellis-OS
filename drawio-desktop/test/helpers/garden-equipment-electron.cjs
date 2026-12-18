/** Hidden Chromium checks for equipment layout, keyboard controls, and real task-overlay persistence. */ // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const path = require('node:path'); // NEW
const { app, BrowserWindow } = require('electron'); // NEW
const { referencePreload, installNativeReferenceService, initializeNativeGarden } = require('./native-reference-electron.cjs'); // CHANGE
const project = path.resolve(__dirname, '../..'); // NEW
const output = process.env.TRELLIS_EQUIPMENT_SCREENSHOT_DIR || path.join(project, '.test-artifacts/equipment-planning'); // NEW
app.disableHardwareAcceleration(); // NEW
app.commandLine.appendSwitch('disable-gpu'); // NEW
app.commandLine.appendSwitch('in-process-gpu'); // NEW: use the repository's hidden Windows Chromium configuration.
const profile = path.join(app.getPath('temp'), 'trellis-equipment-' + process.pid); // NEW
fs.mkdirSync(profile, { recursive: true }); app.setPath('userData', profile); // NEW

app.whenReady().then(async () => { // NEW
    await installNativeReferenceService(); // CHANGE
    const win = new BrowserWindow({ show: false, width: 1440, height: 980, webPreferences: { preload: referencePreload, sandbox: false, backgroundThrottling: false } }); // CHANGE: keep the hidden capture and animation-frame clock active.
    const run = code => win.webContents.executeJavaScript(code); // NEW
    const delay = ms => new Promise(resolve => setTimeout(resolve, ms)); // NEW
    async function capture(name) { // NEW
        await delay(200); // NEW: allow a newly opened dialog to reach the hidden compositor.
        await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); // NEW: warm hidden compositor before inspecting a frame.
        await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // NEW
        await delay(100); fs.mkdirSync(output, { recursive: true }); // NEW
        fs.writeFileSync(path.join(output, name + '.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
    } // NEW
    win.webContents.on('console-message', event => { if (event.level === 'error') console.error('Renderer: ' + event.message); }); // NEW
    try { // NEW
        const webapp = path.join(project, 'drawio/src/main/webapp');
        const webRoot = require('node:url').pathToFileURL(webapp + path.sep).href;
        const host = path.join(profile, 'host.html'); fs.writeFileSync(host, '<!doctype html><body style="margin:0;background:#eef3ef;overflow:hidden"><div id="graph" style="width:100%;height:100vh"></div></body>'); await win.loadFile(host); // CHANGE: native references require the secure file origin used by the application.
        win.webContents.debugger.attach('1.3'); await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }); // CHANGE: focus hidden Chromium for native keyboard input.
        await run(`document.head.appendChild(document.createElement('base')).href=${JSON.stringify(webRoot)}; window.mxLoadResources=false;window.mxLoadStylesheets=false;`);
        await run(fs.readFileSync(path.join(webapp, 'mxgraph/mxClient.js'), 'utf8'));
        await run(fs.readFileSync(path.join(webapp,'js/trellis-personal-preferences.js'),'utf8')); await run(fs.readFileSync(path.join(webapp,'js/trellis-local-view.js'),'utf8')); // NEW: mirror the task presentation dependencies loaded by index.html. // NEW
        await run(String.raw`
            window.graph=new mxGraph(document.getElementById('graph')); graph.setHtmlLabels(true);graph.isSpecialColor=()=>false;
            graph.convertValueToString=cell=>cell.value?.getAttribute?cell.value.getAttribute('label')||cell.value.getAttribute('title')||'':String(cell.value||'');
            window.historyManager=new mxUndoManager();graph.getModel().addListener(mxEvent.UNDO,(_sender,event)=>historyManager.undoableEditHappened(event.getProperty('edit')));
            const actions=new Map(); window.ui={editor:{graph,undoManager:historyManager,addListener(){},fireEvent(){}},actions:{addAction(id,fn){actions.set(id,{funct:fn});},get:id=>actions.get(id)},menus:{get(){return null;}},setStatus(){},handleError(error){throw error;}};
            ui.editor.getGraphXml = () => new mxCodec().encode(graph.getModel());
            window.Draw={loadPlugin:callback=>callback(ui)};window.TrellisContextMenu={install(){},register(){}};window.alert=message=>{throw new Error(message);}; // CHANGE: report fixture failures without blocking on an invisible native alert.
            function cell(parent,id,attrs,x=0,y=0,w=180,h=80){const node=mxUtils.createXmlDocument().createElement('object');Object.entries(attrs).forEach(([key,value])=>node.setAttribute(key,value));return graph.insertVertex(parent,id,node,x,y,w,h,'');}
            window.garden=cell(null,'garden',{garden_module:'1',label:'Market garden',trellis_owner_user_id:'fixture-owner',trellis_reference_pending:'1'},20,20,1000,700); // CHANGE: initialize only a genuinely new garden.
            graph.__trellisUsers={isEnabled:()=>true,getCurrentUser:()=>({id:'fixture-owner'})}; // CHANGE: fixture authority matches the accepted owner-only equipment rule.
            window.source=cell(garden,'planting',{tiler_group:'1',plant_id:'10',plant_count:'20',label:'Tomatoes',task_template_json:JSON.stringify({version:2,rules:[{id:'harvest',title:'Harvest tomatoes',taskTypeId:'harvesting',repeatMode:'none'}]})},0,0,180,100);
            window.taskModule=cell(null,'tasks',{task_module:'1'},40,40,1000,720);
            window.board=cell(taskModule,'board',{board_key:'MAIN_KANBAN_BOARD',task_view_mode:'FULL',label:'Garden tasks'},0,0,900,620);
            window.lane=cell(board,'lane',{lane_key:'TODO',status:'TODO'},0,0,200,500);
            window.card=cell(lane,'harvest-task',{kanban_card:'1',title:'Harvest tomatoes',task_type_id:'harvesting',task_quantity_basis:'plants',task_quantity_value:'20',workflow_state:'STAGED',linkedTo:'planting',scheduler_rule_id:'harvest',scheduler_task_key:'harvest::0',start:'2030-08-01',end:'2030-08-02',task_planning_override_json:'{}'},0,0,180,80);
            window.bedTask=cell(lane,'bed-task',{kanban_card:'1',title:'Prepare bed',task_type_id:'bed_preparation',task_quantity_basis:'m2',task_quantity_value:'1.2',workflow_state:'STAGED',linkedTo:'planting',task_planning_override_json:'{}'},0,110,180,80);
            source.value.setAttribute('linkedTo',[card.id,bedTask.id].join(','));
            graph.__trellisModules={findExistingCompanionTask:target=>target===garden?taskModule:null};void 0;
        `); // NEW
        await run(require('./fixture-source.cjs').pluginRuntime());
        for (const name of ['Garden_Equipment.js', 'Garden_Task_Manager.js']) await run(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins', name), 'utf8')); // NEW
        await initializeNativeGarden(win); // CHANGE: task types, tools and capabilities come from a real accepted native catalog.
        await run('window.__surfacePluginLoader=Draw.loadPlugin;Draw.loadPlugin=()=>{};' + (fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/js/trellis-personal-preferences.js'), 'utf8') + '\n' + fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8')) + ';Draw.loadPlugin=window.__surfacePluginLoader;delete window.__surfacePluginLoader;void 0;'); // NEW: exercise shared surfaces during native interaction checks.
        if (process.env.TRELLIS_EQUIPMENT_APPROVAL === '1') {
            await run('const equipment=graph.__trellisEquipment;void 0;');
            // Exercise the native reference database and editor holds. Stand in for the private
            // account bridge, whose signed write/reopen is covered by trellis-garden-library.
            await run(fs.readFileSync(path.join(webapp,'js/trellis-editing-holds.js'),'utf8'));
            await run(`(async () => {
                const refs = graph.__trellisReferences, C = TrellisReferenceCore;
                const holds = TrellisEditingHolds.create({}, {isCollaborative:()=>false, status:message=>console.error(message)});
                let accepted = refs.read(garden);
                graph.__trellisProjectFormat = 2;
                garden.value.setAttribute(C.ATTR, JSON.stringify(C.registerSnapshot(accepted)));
                garden.value.removeAttribute('equipment_inventory_json');
                for (const kind of C.CATALOGS) {
                    const raw = garden.value.getAttribute(kind);
                    if (raw) garden.value.setAttribute(kind, JSON.stringify(C.operationalOverlay(kind, JSON.parse(raw))));
                }
                window.stockWrites = [];
                const starters = equipment.starterDefinitions();
                const read = async () => ({garden:{diagramId:'fixture',gardenId:garden.id,name:'Benny Garden'},
                    references:accepted,workspaceReferences:[accepted],revision:'one',canEdit:true,equipment:{items:[]},
                    taskTypes:starters.task_type_registry_json,capabilities:starters.equipment_capability_registry_json});
                window.trellisInventories = {read};
                graph.__trellisSharing = {registerEditor: config=>holds.register(config),settleObjectEdits:async()=>{accepted=refs.read(garden);}};
                window.TrellisOwnerWorkspace = {open:async()=>({managed:true, snapshot:await read(),gardenRef:(await read()).garden,
                    assertCurrent(){},save:async command=>{
                        const changes = C.equipmentChanges(accepted,[accepted],{equipment_inventory_json:command.equipment});
                        if(changes.missing.length) throw Error('Unapproved tools');
                        stockWrites.push(command.equipment.items);
                    }})};
                window.equipmentClick = label => {
                    const button = [...document.querySelectorAll('button')].find(b=>b.textContent===label);
                    if(!button) throw Error('Missing '+label);
                    button.click();
                };
                await equipment.openDialog(garden);
                equipmentClick('+ Add tool');
                for(const item of equipment.listPresets().slice(0,18)) document.querySelector('input[value="'+item.id+'"]').click();
                equipmentClick('Add to wishlist (18)');
                document.querySelector('.trellis-eq-close').click();
            })()`);
            await run("equipmentClick('Commit changes')");
            await delay(200);
            assert.equal(await run("!!document.querySelector('.eq-approval') && !document.querySelector('[data-trellis-edit-decision]')"), true);
            await capture('equipment-approval');
            await run("equipmentClick('Approve & save')");
            for (let i=0; i<100 && await run("!!document.querySelector('.trellis-eq-overlay') && !document.querySelector('.eq-save-error')"); i++) await delay(100);
            const batch = await run(`({count:stockWrites.length,tools:stockWrites[0]?.length, wishlist:stockWrites[0]?.every(item=>item.status==='wishlist'),
                closed:!document.querySelector('.trellis-eq-overlay'), error:document.querySelector('.eq-save-error')?.textContent,
                privateStock:garden.value.hasAttribute('equipment_inventory_json'),
                compact:TrellisReferenceCore.externalReference(JSON.parse(garden.value.getAttribute(TrellisReferenceCore.ATTR))),
                decisions:graph.__trellisReferences.messages(garden).decisions.filter(d=>d.status==='accepted').length})`);
            assert.deepEqual([batch.count,batch.tools,batch.wishlist,batch.closed,batch.decisions,!!batch.compact,batch.privateStock],[1,18,true,true,1,true,false],JSON.stringify(batch));
            console.log('APPROVAL_RESULT:' + JSON.stringify(batch));
            win.destroy(); app.exit(0);
            return;
        }
        await run(`const equipment=graph.__trellisEquipment, inventory=equipment.readEquipmentInventory(garden);
            inventory.forEach(item=>{
                if(item.status==='owned') item.skillLevelRequired='none';
                if(item.id==='eq_wheelbarrow' && !item.relevantTaskTypes.includes('bed_preparation')) item.relevantTaskTypes.push('bed_preparation');
            });
            equipment.writeEquipmentInventory(garden,inventory);equipment.openDialog(garden);[...document.querySelectorAll('.trellis-eq-table tbody tr')].find(row=>row.textContent.includes('Bypass Pruners')).click();void 0;`);
        const desktop = await run(`({tabs:document.querySelectorAll('.trellis-eq-editor-tab').length,maintenance:document.querySelector('[data-section="maintenance"]').open,tasks:document.querySelector('[data-section="plannedTasks"]').textContent})`); // NEW
        assert.equal(desktop.tabs, 0); assert.equal(desktop.maintenance, false); assert.match(desktop.tasks, /Harvest tomatoes/); // NEW
        await run(`const name=[...document.querySelectorAll('.trellis-eq-field')].find(field=>field.querySelector('label')?.textContent==='Name').querySelector('input');name.focus();name.select();void 0;`); // NEW
        await win.webContents.insertText('Precision pruners'); // NEW
        assert.equal(await run(`document.activeElement.value`), 'Precision pruners'); // NEW
        // Native definition writes deliberately exclude stock. Enter it through the actual editor.
        await run(`for(const [label,value] of Object.entries({'Quantity':'3','Storage location':'Potting shed',
            'Last maintenance date':'2026-10-15','Maintenance Cost ($)':'8','Maintenance Time (hours)':'0.25','Replacement Cost ($)':'36'})){
            const input=document.querySelector('input[aria-label="'+label+'"]');
            input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));
        }void 0`);
        assert.equal(await run("document.querySelector('.eq-stepper input').value"),'3');
        assert.match(await run("document.querySelector('.eq-service').textContent"),/2027-10-15.*3 tools.*24\.00/);
        await capture('equipment-desktop');
        await run("document.querySelector('.trellis-eq-browse').click();void 0");
        const art = await run(`(async()=>{
            const images = [...document.querySelectorAll('.trellis-eq-preset img')];
            await Promise.all(images.map(img=>img.decode()));
            return [images.length,images.every(img=>img.naturalWidth===128 && img.width===64)];
        })()`);
        assert.deepEqual(art,[65,true]);
        await run(`document.querySelector('[data-preset="eq_wheelbarrow"]').scrollIntoView({block:'center'});
            document.querySelector('[data-preset="eq_wheelbarrow"]').click();
            document.querySelector('.eq-choice input[value=owned]').click();void 0`);
        async function checkPreviewFields() {
            assert.equal(await run(`[...document.querySelectorAll('.eq-location input, .eq-preview-actions button')].every(el=>{
                el.scrollIntoView({block:'nearest'});
                const box=el.getBoundingClientRect();
                return box.width>0 && el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
            })`),true);
        }
        await checkPreviewFields();
        await capture('catalogue');
        win.setSize(540,780); await delay(120);
        await run("window.Trellis.ui.dialogTheme.setNightMode(true);document.querySelector('.eq-results-back').click();void 0");
        await capture('catalogue-narrow-dark');
        assert.equal(await run("((grid)=>grid.scrollWidth<=grid.clientWidth+1)(document.querySelector('.trellis-eq-catalogue-grid'))"),true);
        await run("document.querySelector('[data-preset=eq_wheelbarrow]').click();void 0");
        await checkPreviewFields();
        await capture('library-detail-narrow');
        win.setSize(390,740); await delay(120);
        await checkPreviewFields();
        assert.equal(await run("((p)=>p.scrollWidth<=p.clientWidth+1)(document.querySelector('.eq-preview'))"),true);
        await run("document.querySelector('.eq-preview').scrollTop=0;void 0");
        await capture('library-detail-compact');
        await run("document.querySelector('.eq-results-back').click();void 0");
        assert.equal(await run("((p)=>p.scrollWidth<=p.clientWidth+1)(document.querySelector('.eq-results'))"),true);
        await capture('library-list-compact');
        await run("window.Trellis.ui.dialogTheme.setNightMode(false);[...document.querySelectorAll('button')].find(b=>b.textContent==='Back to inventory').click();void 0");
        win.setSize(1440,980); await delay(120);
        await run(`document.querySelector('[data-section=maintenance]').open=true;
            document.querySelector('.eq-service').scrollIntoView({block:'center'});void 0`);
        await capture('maintenance');
        await run(`document.querySelector('[data-section=maintenance]').open=false;
            document.querySelector('[data-section=plannedTasks]').open=true;
            window.Trellis.ui.dialogTheme.setNightMode(true);
            document.querySelector('[data-section=plannedTasks]').scrollIntoView({block:'center'});void 0`);
        await capture('planned-tasks-midnight');
        await run("window.Trellis.ui.dialogTheme.setNightMode(false);void 0");
        await run(`document.querySelector('[data-section="taskTypes"]').open=true;const link=document.querySelector('[data-section="taskTypes"] input[value="pruning"]');link.focus();window.originalPruningLink=link.checked;void 0;`); // NEW
        win.webContents.focus(); win.webContents.sendInputEvent({ type: 'keyDown', keyCode: ' ' }); win.webContents.sendInputEvent({ type: 'char', keyCode: ' ' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Space' }); await delay(100); // NEW
        assert.deepEqual(await run(`({focused:document.activeElement.value,checked:document.activeElement.checked})`), { focused: 'pruning', checked: !(await run(`originalPruningLink`)) }); // NEW
        await run(`document.querySelector('[data-section="taskTypes"] input[value="pruning"]').click();document.querySelector('[data-section="taskTypes"]').open=false;document.querySelector('[data-section="plannedTasks"]').open=false;document.querySelector('[data-section="suitability"]').open=true;document.querySelector('.trellis-eq-crew-range').scrollIntoView({block:'center'});void 0;`); // NEW
        const crew = await run(`(()=>{const group=document.querySelector('.trellis-eq-crew-range'),inputs=group.querySelectorAll('input');inputs[0].focus();inputs[0].value='3';inputs[0].dispatchEvent(new Event('input',{bubbles:true}));return {legend:group.querySelector('legend').textContent,min:inputs[0].value,max:inputs[1].value,focus:document.activeElement===inputs[0],labels:[...inputs].map(input=>input.getAttribute('aria-label'))};})()`); // NEW
        assert.equal(crew.min, '3'); assert.equal(crew.max, '3'); assert.equal(crew.focus, true); assert.notEqual(crew.labels[0], crew.labels[1]); // NEW
        await capture('equipment-crew'); // NEW
        await run(`const crewInputs=document.querySelectorAll('.trellis-eq-crew-range input');for(const input of crewInputs){input.value='1';input.dispatchEvent(new Event('input',{bubbles:true}));}void 0;`); // NEW
        win.setSize(540, 780); await delay(100); // NEW
        await run(`document.querySelector('.trellis-eq-overview').open=false;document.querySelector('.trellis-eq-crew-range').scrollIntoView({block:'center'});void 0;`); // CHANGE: inspect the grouped controls in the compact editing surface.
        const narrow = await run(`(()=>{const editor=document.querySelector('.trellis-eq-editor-panel'),box=editor.getBoundingClientRect();return {width:innerWidth,editorWidth:box.width,overflow:editor.scrollWidth>editor.clientWidth+1,fields:[...editor.querySelectorAll('input,select,textarea')].filter(node=>node.getBoundingClientRect().width>0).every(node=>{const r=node.getBoundingClientRect();return r.left>=box.left&&r.right<=box.right+1;})};})()`); // NEW
        await capture('equipment-narrow'); assert.equal(narrow.overflow, false, JSON.stringify(narrow)); assert.equal(narrow.fields, true, JSON.stringify(narrow)); // NEW
        win.setSize(1440, 980); await delay(100); // CHANGE
        await run(`[...document.querySelectorAll('button')].find(button=>button.textContent==='Planning settings').click();void 0;`); // CHANGE
        assert.equal(await run(`document.querySelectorAll('[data-planning-tab]').length`), 4); // CHANGE
        assert.equal(await run(`document.querySelectorAll('.trellis-eq-editor-tab').length`), 0); // CHANGE
        assert.equal(await run(`document.querySelector('.trellis-eq-overview').open`), false); // CHANGE
        await run(`document.querySelector('[data-planning-tab="efficiency"]').focus();void 0;`); // CHANGE
        win.webContents.focus(); win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' }); win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' }); await delay(100); // CHANGE
        assert.equal(await run(`document.activeElement.dataset.planningTab`), 'efficiency'); // CHANGE
        await capture('planning-tool-time-rules'); // CHANGE
        await run(`[...document.querySelectorAll('button')].find(button=>button.textContent==='Edit tool time rules').click();void 0;`); // CHANGE
        assert.equal(await run(`document.querySelector('[data-section="effects"]').open`), true); // CHANGE
        await run(`[...document.querySelectorAll('button')].find(button=>button.textContent==='Planning settings').click();document.querySelector('[data-planning-tab="taskTypes"]').click();void 0;`); // CHANGE
        await run(`[...document.querySelectorAll('.trellis-eq-task-choice')].find(b=>b.textContent==='Bed Preparation').click();void 0;`);
        await run(`window.alert=message=>{window.lastEquipmentAlert=message;};window.savedTaskTypes=garden.value.getAttribute('task_type_registry_json');const rate=document.querySelector('[data-work-unit] input[type="number"]');rate.focus();rate.select();void 0;`); // CHANGE
        await win.webContents.insertText('1e'); // CHANGE
        assert.equal(await run(`document.querySelector('[data-work-unit] input[type="number"]').validity.badInput`), true); // CHANGE
        await run(`[...document.querySelectorAll('button')].find(button=>button.textContent==='Save').click();void 0;`); await delay(100); // CHANGE
        assert.equal(await run(`garden.value.getAttribute('task_type_registry_json')===savedTaskTypes`), true); // CHANGE
        assert.match(await run(`document.querySelector('.trellis-eq-validation').textContent`), /valid numbers/); // CHANGE
        await run(`const corrected=document.querySelector('[data-work-unit] input[type="number"]');corrected.focus();corrected.select();void 0;`); await win.webContents.insertText('10.8'); // CHANGE
        await run(`[...document.querySelectorAll('button')].find(button=>button.textContent==='Save').click();void 0;`); await delay(100); // CHANGE
        assert.equal(await run(`document.querySelector('.trellis-eq-validation').style.display`), 'none'); // CHANGE
        await run(`document.querySelector('[data-work-unit="beds"] input[type="radio"]').focus();void 0;`); // CHANGE
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Space' }); win.webContents.sendInputEvent({ type: 'char', keyCode: ' ' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Space' }); await delay(100); // CHANGE
        assert.equal(await run(`document.activeElement.closest('[data-work-unit]')?.dataset.workUnit`), 'beds'); // CHANGE
        assert.equal(await run(`document.activeElement.checked`), true); // CHANGE
        await run(`document.querySelector('[data-work-unit="m2"] input[type="radio"]').click();void 0;`); // CHANGE
        for (const [width, height, label] of [[1440, 980, 'desktop'], [1100, 850, 'intermediate'], [540, 780, 'narrow']]) { // CHANGE
            win.setSize(width, height); await delay(100); // CHANGE
            for (const night of [false, true]) { // CHANGE
                await run(`window.Trellis.ui.dialogTheme.setNightMode(${night});document.querySelector('.trellis-eq-editor-panel').scrollTop=0;document.querySelector('.trellis-eq-task-pane').scrollTop=0;void 0;`); // CHANGE
                const layout = await run(`(()=>{const pane=document.querySelector('.trellis-eq-editor-panel'),box=pane.getBoundingClientRect(),footer=document.querySelector('.trellis-eq-footer').getBoundingClientRect();return {width:innerWidth,overflow:pane.scrollWidth>pane.clientWidth+1,fields:[...pane.querySelectorAll('input,select,textarea')].filter(node=>node.getBoundingClientRect().width>0).every(node=>{const r=node.getBoundingClientRect();return r.left>=box.left-1&&r.right<=box.right+1;}),footerVisible:footer.bottom<=innerHeight&&footer.top>=0,listHeight:document.querySelector('.trellis-eq-registry-list .trellis-eq-table-wrap').clientHeight,tabs:[...document.querySelectorAll('[data-planning-tab]')].every(node=>{const r=node.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth;})};})()`); // CHANGE
                assert.equal(layout.overflow, false, JSON.stringify(layout)); assert.equal(layout.fields, true, JSON.stringify(layout)); assert.equal(layout.footerVisible, true, JSON.stringify(layout)); assert.equal(layout.tabs, true, JSON.stringify(layout)); assert.ok(layout.listHeight>=100, JSON.stringify(layout)); // CHANGE
                await capture('planning-' + label + (night ? '-midnight' : '-parchment')); // CHANGE
                if (label === 'narrow' && !night) { // CHANGE
                    await run(`document.querySelector('.trellis-eq-work-time').scrollIntoView({block:'start'});void 0;`); // CHANGE
                    await capture('planning-narrow-work-time'); // CHANGE
                } // CHANGE
            } // CHANGE
        } // CHANGE
        await run(`window.Trellis.ui.dialogTheme.setNightMode(false);void 0;`); // CHANGE
        await run(`[...document.querySelectorAll('button')].find(button=>button.textContent==='Save & Close').click();void 0;`); // NEW
        win.setSize(1100, 850); // NEW
        await run(`graph.setSelectionCell(card);graph.view.validate();void 0;`); await delay(200); // NEW
        const selector = '.trellis-task-equipment-dropdown'; // NEW
        assert.equal(await run(`!!document.querySelector('${selector}')`), true); // NEW
        await run(`document.querySelector('${selector} summary').focus();void 0;`); // NEW
        win.webContents.focus(); // NEW
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' }); win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' }); await delay(100); // NEW
        assert.equal(await run(`document.querySelector('${selector}').open`), true, 'Enter opens the native equipment disclosure'); // NEW
        await run(`for(const id of ['eq_bypass_pruners','eq_wheelbarrow']){const check=document.querySelector('${selector} input[value="'+id+'"]');check.click();}void 0;`); // NEW
        await capture('task-tools');
        assert.ok(await run(`document.querySelectorAll('${selector} label img[width="28"]').length >= 2`));
        await run(`[...document.querySelectorAll('${selector} button')].find(button=>button.textContent==='Apply tools').click();void 0;`); await delay(150); // NEW
        const selected = await run(`({ids:JSON.parse(card.value.getAttribute('task_equipment_ids')),hours:Number(card.value.getAttribute('task_estimated_hours')),label:document.querySelector('${selector} summary').textContent,start:card.value.getAttribute('start'),end:card.value.getAttribute('end')})`); // NEW
        assert.deepEqual(selected.ids.sort(), ['eq_bypass_pruners', 'eq_wheelbarrow']); assert.ok(selected.hours > 0); assert.match(selected.label, /Selected tools/); // NEW
        assert.equal(selected.start, '2030-08-01'); assert.equal(selected.end, '2030-08-02'); // NEW
        await capture('task-selected-tools');
        assert.equal(await run(`document.querySelectorAll('${selector} summary img[width="20"]').length`),2);
        await run(`graph.setSelectionCell(bedTask);graph.view.validate();void 0;`);
        await delay(200);
        const draft = await run(`(() => {
            const tools = document.querySelector('${selector}');
            tools.open = true;
            for (const id of ['eq_shovel_round_point','eq_wheelbarrow']) tools.querySelector('input[value="'+id+'"]').click();
            const before = bedTask.value, preview = tools.querySelector('.trellis-task-equipment-preview').textContent;
            for (let i=0;i<3;i++) mxUtils.getXml(ui.editor.getGraphXml());
            graph.view.validate();
            return {preview, replaced: before !== bedTask.value, priorIds: bedTask.getAttribute('task_equipment_ids', null), priorHours: bedTask.getAttribute('task_estimated_hours', null)};
        })()`);
        assert.equal(draft.replaced, true, 'native serialization exercises XML replacement');
        await capture('bed-preparation-tools');
        const ids = ['eq_shovel_round_point','eq_wheelbarrow'];
        assert.deepEqual(await run(`(() => {
            const tools = document.querySelector('${selector}');
            return {open:tools.open, ids:[...tools.querySelectorAll('input:checked')].map(input=>input.value).sort(),
                preview:tools.querySelector('.trellis-task-equipment-preview').textContent};
        })()`), {open:true, ids, preview:draft.preview});
        await run(`[...document.querySelectorAll('${selector} button')].find(button=>button.textContent==='Apply tools').click();void 0;`);
        await capture('bed-preparation-saved');
        const saved = await run(`(() => {
            const read = cell => ({ids: JSON.parse(cell.getAttribute('task_equipment_ids', 'null'))?.sort(), hours:cell.getAttribute('task_estimated_hours')});
            const label = document.querySelector('${selector} summary').textContent, current = read(bedTask);
            historyManager.undo();
            const undone = {ids: bedTask.getAttribute('task_equipment_ids', null), hours: bedTask.getAttribute('task_estimated_hours', null)};
            historyManager.redo();
            const redone = read(bedTask);
            const doc = mxUtils.parseXml(mxUtils.getXml(ui.editor.getGraphXml()));
            const reopened = new mxCodec(doc).decode(doc.documentElement, new mxGraphModel());
            return {label, current, undone, redone, reopened:read(reopened.getCell(bedTask.id))};
        })()`);
        assert.match(saved.label, /Selected tools/);
        assert.deepEqual(saved.current.ids, ids);
        assert.ok(Number(saved.current.hours) > 0);
        assert.ok(draft.preview.includes('Estimated workload: ' + Math.round(Number(saved.current.hours)*60) + ' minutes'));
        assert.deepEqual(saved.undone, {ids:draft.priorIds, hours:draft.priorHours});
        assert.deepEqual(saved.redone, saved.current);
        assert.deepEqual(saved.reopened, saved.current);
        console.log('EQUIPMENT_RESULT:' + JSON.stringify({ desktop, narrow, selected, screenshots: output })); // NEW
        win.destroy(); app.exit(0); // NEW
    } catch (error) { console.error(error.stack || error); try { await capture('failure'); } catch (_) {} win.destroy(); app.exit(1); } // NEW
}); // NEW

// CHANGE: isolated renderers load the production preference dependency before shared surfaces.
