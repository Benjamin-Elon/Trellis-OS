/** Run the shipped planner and guard on a native graph; database and claims stay in this fixture. */ // CHANGE
const assert = require('node:assert/strict'); // CHANGE
const fs = require('node:fs'); // CHANGE
const os = require('node:os'); // CHANGE
const path = require('node:path'); // CHANGE
const { app, BrowserWindow } = require('electron'); // CHANGE
const { makePlanCrop } = require('./year-planner-harness.cjs'); // CHANGE
const webapp = path.resolve(__dirname, '../../drawio/src/main/webapp'); // CHANGE
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-year-plan-')); // CHANGE
app.setPath('userData', profile); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // CHANGE
let win; // CHANGE
const timeout = setTimeout(() => { console.error('Year Plan native fixture timed out'); win?.destroy(); app.exit(1); }, 75000); // CHANGE

app.whenReady().then(async () => { // CHANGE
    try { // CHANGE
        win = new BrowserWindow({ show: false, width: 1500, height: 1050, webPreferences: { sandbox: false, backgroundThrottling: false } }); // CHANGE
        win.webContents.on('console-message', event => { if (event.level === 'error') console.error(event.message); }); // CHANGE
        const host = path.join(profile, 'host.html'); // CHANGE
        fs.writeFileSync(host, '<!doctype html><body style="margin:0"><div id="graph" style="width:100vw;height:100vh"></div></body>'); // CHANGE
        await win.loadFile(host); // CHANGE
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
        await load('js/trellis-popup.js'); // NEW: standalone planner controls use the desktop popup dependency.
        await load('js/trellis-editing-holds.js'); // CHANGE
        await run('const tabStyleLoader=Draw.loadPlugin;Draw.loadPlugin=()=>{};' + fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8') + ';Draw.loadPlugin=tabStyleLoader;void 0;'); // NEW: exercise the same shared dialog styles as the shipped application.
        await load('plugins/garden_planner_plugins/Trellis_Allocation_Core.js'); // CHANGE
        await run(require('./fixture-source.cjs').pluginRuntime());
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
        for (const managed of [false, true]) { // CHANGE
            await run(` // CHANGE
                window.nativeManaged=${managed};window.statuses=[];window.claims=[]; // CHANGE
                window.manager=TrellisEditingHolds.create(ui,{isCollaborative:()=>nativeManaged,status:message=>statuses.push(message),validate(){}, // CHANGE
                    claim:async targets=>{claims.push('claim');manager.update(targets.map(key=>({key,sessionId:'local',claimId:key,expiresAt:null})),'local');return{ok:true}}, // CHANGE
                    release:async()=>{claims.push('release');manager.update([],'local')},lose:async(targets,reason)=>manager.freeze(targets,reason)}); // CHANGE
                window.Trellis.sharing={getInfo:()=>({managed:nativeManaged}),registerEditor(config){window.planEditor=manager.register(config);return planEditor}}; // CHANGE: retain the production shared UI and theme controller.
                window.gardenValue=mxUtils.createXmlDocument().createElement('object');gardenValue.setAttribute('garden_module','1');gardenValue.setAttribute('label','Native Year Plan'); // CHANGE
                window.garden=graph.insertVertex(graph.getDefaultParent(),null,gardenValue,100,100,300,300); // CHANGE
                window.plan=api.PlanSchema.createEmptyPlan(2026);plan.crops.push(${JSON.stringify(makePlanCrop())});api.PlanRepository.savePlanForYear(garden,2026,plan); // CHANGE
                window.session=api.YearPlanModalController.open(garden,2026);void 0; // CHANGE
            `); // CHANGE
            await until('!!document.querySelector("[data-year-plan-field=kgPerPlant]")'); // CHANGE
            await run('new Promise(resolve=>setTimeout(resolve,60))'); // CHANGE
            await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); // CHANGE: enable the hidden native compositor before pointer and keyboard checks.
            const navigationBaseline = await run('JSON.stringify(session.plan)'); // CHANGE
            for (const id of ['self-sufficiency', 'sales-planning', 'plan-check', 'crop-plan']) { // CHANGE
                await click(`document.querySelector('[data-year-plan-tab="${id}"]')`); // CHANGE
                assert.equal(await run(`document.querySelector('[data-year-plan-panel="${id}"]').hidden`), false, await run(`(()=>{const node=document.querySelector('[data-year-plan-tab="${id}"]'),box=node.getBoundingClientRect();return JSON.stringify({tab:'${id}',selected:document.querySelector('[data-year-plan-tab][aria-selected=true]')?.dataset.yearPlanTab,box:{x:box.x,y:box.y,width:box.width,height:box.height},hit:document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)?.outerHTML})})()`)); // CHANGE
                assert.equal(await run('document.querySelectorAll("[data-year-plan-panel]:not([hidden])").length'), 1); // CHANGE
                assert.equal(await run('JSON.stringify(session.plan)'), navigationBaseline); // CHANGE
            } // CHANGE
            assert.deepEqual(await run('claims'), []); assert.equal(await run('planEditor.dirty()'), false); // CHANGE
            win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'End' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'End' }); // CHANGE
            await until('document.activeElement.dataset.yearPlanTab === "plan-check"'); // CHANGE
            win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Home' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Home' }); // CHANGE
            await until('document.activeElement.dataset.yearPlanTab === "crop-plan"'); // CHANGE
            const sourceScroll = await run(`(()=>{const body=document.querySelector('.yp-scroll-body');body.scrollTop=250;return body.scrollTop})()`); // CHANGE
            assert.ok(sourceScroll > 0, 'The populated crop tab can scroll'); // CHANGE
            for (const year of [2027, 2026]) { // CHANGE
                await run(`(()=>{const input=document.querySelector('[data-trellis-quickstart=plan-year]');input.value='${year}';input.dispatchEvent(new Event('change',{bubbles:true}))})()`); // CHANGE
                await until(`document.querySelector('[data-quickstart-surface=plan]').dataset.quickstartYear === '${year}'`); // CHANGE
            } // CHANGE
            assert.ok(Math.abs(await run('document.querySelector(".yp-scroll-body").scrollTop') - sourceScroll) <= 1, 'Returning from a shorter empty year restores the source tab scroll position'); // CHANGE
            if (!managed && process.env.TRELLIS_YEAR_PLAN_SCREENSHOTS) { // CHANGE: optional native render artifacts support visual QA without changing ordinary test output.
                const screenshots = path.resolve(process.env.TRELLIS_YEAR_PLAN_SCREENSHOTS); fs.mkdirSync(screenshots, { recursive: true }); // CHANGE
                await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); // CHANGE: warm the hidden compositor before the verified renders.
                for (const id of ['crop-plan', 'self-sufficiency', 'sales-planning', 'plan-check']) { // CHANGE
                    await click(`document.querySelector('[data-year-plan-tab="${id}"]')`); // CHANGE
                    await run('document.querySelector(".yp-scroll-body").scrollTop=0;void 0;'); // CHANGE
                    await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // CHANGE
                    fs.writeFileSync(path.join(screenshots, id + '.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // CHANGE
                } // CHANGE
                win.setSize(720, 720); // CHANGE
                await click('document.querySelector("[data-year-plan-tab=sales-planning]")'); // CHANGE
                await run('document.querySelector(".yp-scroll-body").scrollTop=350;void 0;'); // CHANGE
                const bounds = await run(`(()=>{const body=document.querySelector('.yp-scroll-body').getBoundingClientRect(),tabs=document.querySelector('.yp-section-tabs').getBoundingClientRect();return{bodyTop:body.top,tabsTop:tabs.top}})()`); // CHANGE
                assert.ok(Math.abs(bounds.tabsTop - bounds.bodyTop) <= 1, 'Tabs stay pinned while the summary scrolls away'); // CHANGE
                await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // CHANGE
                fs.writeFileSync(path.join(screenshots, 'sales-planning-narrow-scrolled.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // CHANGE
                win.setSize(1500, 1050); await click('document.querySelector("[data-year-plan-tab=crop-plan]")'); // CHANGE
            } // CHANGE
            await click('document.querySelector("[data-year-plan-field=kgPerPlant]")'); // CHANGE
            await run('document.querySelector("[data-year-plan-field=kgPerPlant]").select();void 0;'); // CHANGE
            await win.webContents.insertText('2'); // CHANGE
            for (const id of ['sales-planning', 'plan-check', 'self-sufficiency', 'crop-plan']) await click(`document.querySelector('[data-year-plan-tab="${id}"]')`); // CHANGE
            assert.equal(await run('session.plan.crops[0].kgPerPlant'), 2); // CHANGE
            await click('button("Packages")'); // CHANGE
            assert.equal(await run('!!document.querySelector("[data-trellis-edit-decision]")'), false); // CHANGE
            await until('!!button("Add/Remove crops") && !button("Add/Remove crops").disabled'); await click('button("Add/Remove crops")'); // CHANGE: wait for the native catalog query before opening choices.
            await until('!!document.querySelector(".yp-picker-search")'); // CHANGE
            await run(`(()=>{const search=document.querySelector('.yp-picker-search');search.value='Basil';search.dispatchEvent(new Event('input',{bubbles:true}));})();void 0;`); // CHANGE
            await click(`([...document.querySelectorAll('.yp-package-transfer-pane')].find(node=>node.querySelector('.yp-package-transfer-pane-head').textContent.includes('Available')).querySelector('button'))`); // CHANGE
            await click('button("Apply changes")'); // CHANGE
            assert.equal(await run('!!document.querySelector("[data-trellis-edit-decision]")'), false); // CHANGE
            assert.equal(await run('session.plan.crops.find(crop=>crop.id===document.querySelector("[data-quickstart-surface=plan]").dataset.quickstartCrop)?.plant'), 'Basil'); // CHANGE
            await click('document.querySelector(".yp-crop-card[data-crop-id=crop_1]")'); // CHANGE
            assert.equal(await run('session.plan.crops[0].kgPerPlant'), 2); assert.equal(await run('planEditor.dirty()'), true); // CHANGE
            await click('document.querySelector("[data-trellis-quickstart=plan-save]")'); // CHANGE
            await until('!planEditor.dirty()'); // CHANGE
            assert.equal(await run('api.PlanRepository.loadPlanForYear(garden,2026).crops[0].kgPerPlant'), 2); // CHANGE
            assert.equal(await run('api.PlanRepository.loadPlanForYear(garden,2026).crops.length'), 2); // CHANGE
            assert.deepEqual(await run('statuses'), []); // CHANGE
            if (managed) assert.deepEqual(await run('claims'), ['claim', 'release']); // CHANGE
            await click('button("Close")'); await until('!document.querySelector("[data-quickstart-surface=plan]")'); // CHANGE
            await run('manager.reset();void 0;'); console.log(`YEAR_PLAN_NATIVE:${managed ? 'managed' : 'local'} passed`); // CHANGE
        } // CHANGE
        for (const plugin of ['Trellis_Seeds_Core', 'Trellis_Procurement_Core', 'Trellis_Owner_Workspace_Core',
            'Trellis_Owner_Workspace', 'Allocate_Planner', 'Garden_Dashboard']) {
            await load('plugins/garden_planner_plugins/' + plugin + '.js');
        }
        const { yearPlanRoundTrip } = require('./year-plan-round-trip.cjs');
        const roundTrip = await run(`(async () => {
            const value = mxUtils.createXmlDocument().createElement('object');
            value.setAttribute('garden_module', '1');
            value.setAttribute('label', 'New garden');
            const target = graph.insertVertex(graph.getDefaultParent(), 'workflow', value, 500, 100, 300, 300, 'swimlane;module=1;');
            try { return await (${yearPlanRoundTrip.toString()})(ui, target, true); }
            catch (error) { return String(error.stack || error) + ' ' + JSON.stringify(nativeErrors); }
        })()`);
        assert.equal(roundTrip, true);
        console.log('YEAR_PLAN_NATIVE:blank to Allocate passed');
        assert.deepEqual(await run('nativeErrors'), []); clearTimeout(timeout); win.destroy(); app.exit(0); // CHANGE
    } catch (error) { console.error(error); clearTimeout(timeout); win?.destroy(); app.exit(1); } // CHANGE
}); // CHANGE
