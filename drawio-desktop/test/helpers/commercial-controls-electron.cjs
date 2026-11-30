/** Run the shipped planner and guard on a native graph; database and claims stay in this fixture. */ // CHANGE
const assert = require('node:assert/strict'); // CHANGE
const fs = require('node:fs'); // CHANGE
const os = require('node:os'); // CHANGE
const path = require('node:path'); // CHANGE
const { app, BrowserWindow } = require('electron'); // CHANGE
const { makePlanCrop } = require('./year-planner-harness.cjs'); // CHANGE
const webapp = path.resolve(__dirname, '../../drawio/src/main/webapp'); // CHANGE
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-commercial-controls-')); // CHANGE
app.setPath('userData', profile); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // CHANGE
let win; // CHANGE
const timeout = setTimeout(() => { console.error('Commercial controls native fixture timed out'); win?.destroy(); app.exit(1); }, 75000); // CHANGE

app.whenReady().then(async () => { // CHANGE
    try { // CHANGE
        win = new BrowserWindow({ show: false, width: 1500, height: 1050, webPreferences: { sandbox: false, backgroundThrottling: false } }); // CHANGE
        win.webContents.on('console-message', event => { if (event.level === 'error') console.error(event.message); }); // CHANGE
        const host = path.join(profile, 'host.html'); // CHANGE
        fs.writeFileSync(host, '<!doctype html><body style="margin:0"><div id="graph" style="width:100vw;height:100vh"></div></body>'); // CHANGE
        await win.loadFile(host); // CHANGE
        win.webContents.debugger.attach('1.3'); await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }); // NEW: native keyboard activation must focus the hidden Chromium surface.
        const run = source => win.webContents.executeJavaScript(source); // CHANGE
        const load = name => run(fs.readFileSync(path.join(webapp, name), 'utf8') + '\n;void 0;'); // CHANGE
        await run('window.mxLoadResources=false;window.mxLoadStylesheets=false;window.urlParams={};void 0;'); // CHANGE
        await load('js/trellis-personal-preferences.js'); await load('js/app.min.js'); // CHANGE
        await run(` // CHANGE
            window.graph=new Graph(document.getElementById('graph')); // CHANGE
            window.ui={editor:{graph}};window.Draw={loadPlugin:callback=>callback(ui)}; // CHANGE
            window.__USL_YEAR_PLANNER_TEST_HOOK__=true;window.nativeErrors=[]; // CHANGE
            addEventListener('error',event=>nativeErrors.push(event.message)); // CHANGE
        `); // CHANGE
        await load('js/trellis-editing-holds.js'); // CHANGE
        await run('const tabStyleLoader=Draw.loadPlugin;Draw.loadPlugin=()=>{};' + fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8') + ';Draw.loadPlugin=tabStyleLoader;void 0;'); // NEW: exercise the same shared dialog styles as the shipped application.
        await load('plugins/garden_planner_plugins/Trellis_Allocation_Core.js'); // CHANGE
        await load('plugins/garden_planner_plugins/Trellis_Planner_Core.js'); // CHANGE: standalone native fixtures load the same extracted planner dependency as the shipped plugin loader.
        await load('plugins/garden_planner_plugins/Year_Planner.js'); // CHANGE
        await run(` // CHANGE
            window.api=__uslYearPlannerTestApi; // CHANGE
            window.button=label=>[...document.querySelectorAll('button')].find(node=>node.textContent.trim()===label); // CHANGE: drive the existing controls through their visible labels.
            graph.__trellisReferences={consumerCell:garden=>garden,sqlContext:cell=>({garden:cell,manifestId:'native-fixture',filterRows:(_table,rows)=>rows,release:async()=>{},bridge:{open:async()=>({dbId:'fixture'}),close:async()=>({}),query:async(_id,sql)=>({rows:/FROM Plants/i.test(sql)?[{plant_id:1,plant_name:'Tomato',annual:1,yield_per_plant_kg:1},{plant_id:2,plant_name:'Basil',annual:1,yield_per_plant_kg:1}]:/FROM PlantingMethods/i.test(sql)?[{method_id:'direct_sow.field',method_name:'Direct sow',method_category_id:'direct_sow'}]:[]})}})}; // CHANGE: the modal reads a captured native view, never a global database client.
            void 0; // CHANGE: native catalog adapters contain functions and cannot cross Electron's result boundary.
        `); // CHANGE
        /** Dispatch mouse events through Chromium to cover focus/blur behavior before button handlers. */ // CHANGE
        async function click(expression) { // CHANGE
            await run(`(()=>{const node=${expression};if(!node)throw Error('Missing native control');node.scrollIntoView({block:'center'})})()`); // CHANGE
            await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // CHANGE: sticky tab coordinates settle after scroll anchoring before native pointer input.
            const point = await run(`(()=>{const box=(${expression}).getBoundingClientRect();return{x:Math.round(box.x+box.width/2),y:Math.round(box.y+box.height/2)}})()`); // CHANGE
            for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, ...point, button: 'left', clickCount: 1 }); // CHANGE
            await run('new Promise(resolve=>setTimeout(resolve,40))'); // CHANGE
        } // CHANGE
        async function until(expression) { // CHANGE
            const deadline = Date.now() + 10000; // CHANGE
            while (!await run(expression)) { // CHANGE
                if (Date.now() > deadline) throw Error('Native action did not settle: ' + expression + '\n' + await run('document.body.innerText')); // CHANGE
                await new Promise(resolve => setTimeout(resolve,30)); // CHANGE
            } // CHANGE
        } // CHANGE
        for (const name of ['trellis-project-location', 'trellis-project-license', 'trellis-edit-context']) await load('js/' + name + '.js'); // NEW
        await run(` // NEW
            window.gardenValue=mxUtils.createXmlDocument().createElement('object');gardenValue.setAttribute('garden_module','1');window.garden=graph.insertVertex(graph.getDefaultParent(),null,gardenValue,100,100,300,300);window.policy=TrellisProjectLicense;window.calendarYear=policy.currentYear();window.commercialHolds=[];window.confirmations=[];window.forms=[];window.statuses=[]; // NEW
            ui.confirm=(message,yes)=>{confirmations.push(message);yes()}; // NEW
            window.manager=TrellisEditingHolds.create(ui,{isCollaborative:()=>true,status:message=>statuses.push(message),validate(){}, // NEW
                claim:async targets=>{commercialHolds=[...commercialHolds.filter(hold=>!targets.includes(hold.key)),...targets.map(key=>({key,sessionId:'local',claimId:key,expiresAt:null}))];manager.update(commercialHolds,'local');return{ok:true}}, // NEW
                release:async(targets,options)=>{commercialHolds=commercialHolds.filter(hold=>!targets.includes(hold.key)||options.shouldRelease?.(hold.key)===false);manager.update(commercialHolds,'local')},lose:async(targets,reason)=>manager.freeze(targets,reason)}); // NEW
            Trellis.sharing={getInfo:()=>({managed:true}),registerEditor(config){window.planEditor=manager.register(config);return planEditor},registerObjectForm(config){forms.push(config);return manager.registerForm(config)}}; // NEW
            policy.write(ui,policy.initialize(null,calendarYear,true)); // NEW
            ui.editor.undoManager=new mxUndoManager();graph.model.addListener(mxEvent.UNDO,(_sender,event)=>ui.editor.undoManager.undoableEditHappened(event.getProperty('edit'))); // NEW
            window.plan=api.PlanSchema.createEmptyPlan(calendarYear);plan.crops.push(${JSON.stringify(makePlanCrop())});api.PlanRepository.savePlanForYear(garden,calendarYear,plan); // NEW
            window.session=api.YearPlanModalController.open(garden,calendarYear);void 0; // NEW
        `); // NEW
        await until('!!document.querySelector("[data-year-plan-commercial]")'); await click('document.querySelector("[data-year-plan-tab=sales-planning]")'); // NEW
        assert.equal(await run('document.querySelector("[data-year-plan-strip=demand]").getBoundingClientRect().height'), 0); // NEW
        await run('session.plan.selfSufficiency.adults=7;planEditor.touch();void 0;'); // NEW
        const screenshots = path.resolve(__dirname, '../../.test-artifacts/commercial-controls'); fs.mkdirSync(screenshots, { recursive: true }); // NEW
        for (const night of [false, true]) { // NEW
            await run('Trellis.ui.dialogTheme.setNightMode(' + night + ');void 0;'); // NEW
            for (const width of [1500, 720]) { // NEW
                win.setSize(width, 950); await run('document.querySelector(".yp-scroll-body").scrollTop=0;new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // NEW
                const layout = await run(`(()=>{const control=document.querySelector('[data-year-plan-commercial]'),r=control.getBoundingClientRect(),panel=control.parentElement;return{visible:r.height>0,fits:r.left>=0&&r.right<=innerWidth,overflow:panel.scrollWidth>panel.clientWidth+1,focusable:[...control.querySelectorAll('button')].every(button=>!button.disabled)}})()`); // NEW
                assert.deepEqual(layout, { visible: true, fits: true, overflow: false, focusable: true }); // NEW
                await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); fs.writeFileSync(path.join(screenshots, (night ? 'night' : 'day') + '-' + width + '-off.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
            } // NEW
            await run('document.querySelectorAll("[data-year-plan-commercial] button")[1].focus();void 0;'); win.webContents.focus(); // NEW
            win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' }); win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' }); // NEW
            await until('policy.commercialEnabled(ui,calendarYear) && !document.querySelector("[data-year-plan-commercial] button").disabled'); // NEW
            assert.equal(await run('document.querySelector("[data-year-plan-strip=demand]").hidden'), false); assert.equal(await run('document.querySelector("[data-year-plan-strip=csa]").hidden'), false); // NEW
            assert.equal(await run('planEditor.dirty()'), true); assert.equal(await run('session.plan.selfSufficiency.adults'), 7); assert.equal(await run('api.PlanRepository.loadPlanForYear(garden,calendarYear).selfSufficiency.adults'), 0); // NEW
            assert.equal(await run('forms.at(-1).parentEditor===planEditor'), true); assert.equal(await run('!!document.querySelector("[data-trellis-edit-decision]")'), false); // NEW
            await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); fs.writeFileSync(path.join(screenshots, (night ? 'night' : 'day') + '-720-on.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
            await click('document.querySelector("[data-year-plan-commercial] button")'); await until('!policy.commercialEnabled(ui,calendarYear) && !document.querySelector("[data-year-plan-commercial] button").disabled'); // NEW
        } // NEW
        await run('ui.editor.undoManager.undo();void 0;'); await until('!document.querySelector("[data-year-plan-strip=demand]").hidden'); // NEW
        await run('ui.editor.undoManager.redo();void 0;'); await until('document.querySelector("[data-year-plan-strip=demand]").hidden'); // NEW
        await run('graph.__trellisUsers={isEnabled:()=>true,getCurrentUser:()=>({admin:false})};dispatchEvent(new Event("trellisUsersStoreChanged"));void 0;'); // NEW
        await until('[...document.querySelectorAll("[data-year-plan-commercial] button")].every(button=>button.disabled)'); // NEW
        assert.deepEqual(await run('statuses'), []); console.log('YEAR_PLAN_NATIVE:commercial passed'); // NEW
        assert.deepEqual(await run('nativeErrors'), []); clearTimeout(timeout); win.destroy(); app.exit(0); // CHANGE
    } catch (error) { console.error(error); clearTimeout(timeout); win?.destroy(); app.exit(1); } // CHANGE
}); // CHANGE
