/** Focused native source-control check with the shipped graph, planner, and location resolver. */ // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const os = require('node:os'); // NEW
const path = require('node:path'); // NEW
const { app, BrowserWindow } = require('electron'); // NEW
const webapp = path.resolve(__dirname, '../../drawio/src/main/webapp'); // NEW
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-planner-location-')); // NEW
app.setPath('userData', profile); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // NEW
let win; const timer = setTimeout(() => { console.error('Focused planner native check timed out'); win?.destroy(); app.exit(1); }, 90000); // NEW

app.whenReady().then(async () => { // NEW
    try { // NEW
        win = new BrowserWindow({ show: false, width: 1200, height: 950, webPreferences: { sandbox: false, backgroundThrottling: false } }); // NEW
        win.webContents.on('console-message', (event, _level, message) => { const detail = event.message || message; if (detail) console.error(detail); }); // NEW
        const host = path.join(profile, 'host.html'); fs.writeFileSync(host, '<!doctype html><body><div id="graph" style="height:900px"></div></body>'); await win.loadFile(host); // NEW
        const run = code => win.webContents.executeJavaScript('try {\n' + code + '\n} catch (error) { console.error(error.stack); throw error; }'); // NEW
        const load = name => run(fs.readFileSync(path.join(webapp, name), 'utf8') + '\n;void 0;'); // NEW
        await run('window.mxLoadResources=false;window.mxLoadStylesheets=false;void 0;'); await load('js/trellis-personal-preferences.js'); await load('mxgraph/mxClient.js'); console.log('PLANNER_LOCATION_NATIVE graph loaded'); // NEW
        await run(` // NEW
            window.graph=new mxGraph(document.getElementById('graph'));graph.isSpecialColor=()=>false;graph.convertValueToString=cell=>cell.value?.getAttribute?.('label')||''; // NEW
            graph.setAttributeForCell=(cell,key,value)=>graph.model.execute(new mxCellAttributeChange(cell,key,value)); // NEW
            window.ui={editor:{graph},getCurrentFile:()=>window.nativeFile,showDialog:node=>{document.body.append(node);window.modal=node;},hideDialog:()=>window.modal?.remove()}; // NEW
            window.nativeFile={};window.Draw={loadPlugin:callback=>callback(ui)};window.__USL_YEAR_PLANNER_TEST_HOOK__=true; // NEW
            window.errors=[];addEventListener('error',event=>errors.push(event.message)); // NEW
        `); // NEW
        await run(require('./fixture-source.cjs').pluginRuntime());
        for (const name of ['js/trellis-reference-core.js', 'js/trellis-project-location.js', 'plugins/garden_planner_plugins/Trellis_Allocation_Core.js', 'plugins/garden_planner_plugins/Trellis_Planner_Core.js', 'plugins/garden_planner_plugins/Year_Planner.js']) await load(name); // NEW
        await run(` // NEW
            window.api=__uslYearPlannerTestApi; // NEW
            const C=TrellisReferenceCore, schema={Cities:{pk:['city_id'],foreignKeys:[],columns:[{name:'city_id',type:'INTEGER',pk:1,notnull:0,dflt_value:null},{name:'city_name',type:'TEXT',pk:0,notnull:0,dflt_value:null}]}}; // NEW
            window.store=C.capture({schema,tables:{Cities:[{city_id:1,city_name:'Original city'},{city_id:2,city_name:'New city'}]}}); // NEW
            TrellisProjectLocation.write(ui,TrellisProjectLocation.capture(1,store)); // NEW
            const value=mxUtils.createXmlDocument().createElement('object');value.setAttribute('garden_module','1');value.setAttribute('label','Native garden'); // NEW
            window.garden=graph.insertVertex(graph.getDefaultParent(),'garden',value,0,0,200,200); // NEW
            graph.__trellisReferences={consumerCell:garden=>garden,sqlContext:()=>({store,manifestId:store.current,filterRows:(_table,rows)=>rows,release:async()=>{},bridge:{open:async()=>({dbId:'fixture'}),close:async()=>({}),query:async(_id,sql)=>({rows:/FROM Plants/i.test(sql)?[{plant_id:1,plant_name:'Tomato',annual:1}]:/FROM PlantingMethods/i.test(sql)?[{method_id:'direct_sow.field',method_name:'Direct sow',method_category_id:'direct_sow'}]:[]})}})}; // NEW
            window.reply=(request,result)=>dispatchEvent(new CustomEvent('usl:harvestWindowsSuggested',{detail:{moduleCellId:garden.id,year:2026,results:[{...request,...result}]}})); // NEW
            window.requests=[];addEventListener('usl:harvestWindowsNeeded',event=>{const request=event.detail.crops[0];requests.push(request);reply(request,requests.length===1?{reason:'Captured weather is temporarily unavailable.'}:{harvestStart:'2026-06-01',harvestEnd:'2026-08-31'});}); // NEW
            const plan=api.PlanSchema.createEmptyPlan(2026);plan.crops=[{id:'crop',plantId:'1',plant:'Tomato',method:'direct_sow.field',methodCategoryId:'direct_sow',growthStageKey:'mature',harvestStart:'',harvestEnd:'',harvestWindowSource:'sowing_window_estimate',preferredHarvestWindowSource:'sowing_window_estimate',calculationLocation:TrellisProjectLocation.read(ui),kgPerPlant:null,baseKgPerPlant:null,packages:[]}]; // NEW
            api.PlanRepository.savePlanForYear(garden,2026,plan);window.session=api.YearPlanModalController.open(garden,2026); // NEW
            window.source=()=>document.querySelector('[data-year-plan-field=harvestWindowSource]');void 0; // NEW
        `); // NEW
        console.log('PLANNER_LOCATION_NATIVE modal loaded'); // NEW
        assert.deepEqual(await run('[...source().options].map(option=>option.textContent)'), ['Manual dates', 'Existing planting dates', 'Sowing window estimate']); // NEW
        assert.equal(await run('source().value'), 'manual'); // NEW
        assert.match(await run('document.querySelector(".yp-harvest-source-note").textContent'), /Manual dates selected.*unavailable/u); // NEW
        await run('document.querySelector("[data-year-plan-retry-estimate]").click();void 0;'); assert.equal(await run('source().value'), 'sowing_window_estimate'); // NEW
        await run(`(()=>{const value=mxUtils.createXmlDocument().createElement('object');Object.entries({tiler_group:'1',plant_id:'1',plant_count:'12',season_start_year:'2026',harvest_start:'2026-07-01',harvest_end:'2026-07-14'}).forEach(([key,item])=>value.setAttribute(key,item));window.planting=graph.insertVertex(garden,'planting',value,0,0,40,40);})()`); // NEW
        await run('new Promise(resolve=>setTimeout(resolve,300))'); // NEW
        assert.equal(await run('source().querySelector("option[value=actual_harvest]").disabled'), false); // NEW
        await run('source().value="actual_harvest";source().dispatchEvent(new Event("change"));void 0;'); // NEW
        assert.equal(await run('document.querySelector("[data-year-plan-field=harvestStart]").value'), '2026-07-01'); // NEW
        await run('graph.setAttributeForCell(planting,"plant_count","14");graph.setAttributeForCell(planting,"harvest_start","2026-07-03");void 0;'); // NEW
        await run('new Promise(resolve=>setTimeout(resolve,300))'); // NEW
        assert.equal(await run('document.querySelector("[data-year-plan-field=harvestStart]").value'), '2026-07-03'); // NEW
        assert.match(await run('document.querySelector(".yp-harvest-source-note").textContent'), /14 plants/u); // NEW
        await run('TrellisProjectLocation.write(ui,TrellisProjectLocation.capture(2,store));void 0;'); // NEW
        assert.equal(await run('session.plan.crops[0].calculationLocation.city.city_id'), 1); // NEW
        assert.equal(await run('api.PlanRepository.rekeyTemplateToPlan(session.plan,2027).crops[0].calculationLocation.city.city_id'), 2); // NEW
        assert.deepEqual(await run('errors'), []); // NEW
        await run('document.querySelector(".yp-scroll-body").scrollTop=500;window.scrollTo(0,0);new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // NEW
        const screenshot = path.resolve(__dirname, '../../.test-artifacts/native/planner-location-' + process.pid + '/date-sources.png'); fs.mkdirSync(path.dirname(screenshot), { recursive: true }); fs.writeFileSync(screenshot, (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // CHANGE: screenshots remain per-run artifacts rather than mutable source inputs.
        console.log('PLANNER_LOCATION_NATIVE passed'); clearTimeout(timer); win.destroy(); app.exit(0); // NEW
    } catch (error) { console.error(error); clearTimeout(timer); win?.destroy(); app.exit(1); } // NEW
}); // NEW
