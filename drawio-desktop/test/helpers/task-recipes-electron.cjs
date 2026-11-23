/** Real desktop dialog smoke test; all data is isolated in a temporary Chromium profile. */ // CHANGE
const assert = require('node:assert/strict'); // CHANGE
const fs = require('node:fs'); // CHANGE
const path = require('node:path'); // CHANGE
const { app, BrowserWindow } = require('electron'); // CHANGE
const webapp = path.resolve(__dirname, '../../drawio/src/main/webapp'); // CHANGE
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // CHANGE
const profile = path.join(app.getPath('temp'), 'trellis-task-recipes-' + process.pid); fs.mkdirSync(profile, { recursive: true }); app.setPath('userData', profile); // CHANGE
app.whenReady().then(async () => { // CHANGE
    const win = new BrowserWindow({ show: false, width: 1440, height: 1000, webPreferences: { sandbox: false, backgroundThrottling: false, offscreen: true } }); // CHANGE
    win.webContents.on('console-message', event => { if (event.level === 'error') console.error('Renderer: ' + event.message); }); // CHANGE
    const execute = win.webContents.executeJavaScript.bind(win.webContents); // CHANGE
    win.webContents.executeJavaScript = (script, ...args) => { try { new (require('node:vm').Script)(script); } catch (error) { console.error('Invalid renderer script: ' + script.slice(-1200)); throw error; } return execute(script, ...args); }; // CHANGE
    try { // CHANGE
        await win.loadURL('data:text/html,' + encodeURIComponent('<!doctype html><body style="margin:0"><div id="graph" style="width:100%;height:100vh"></div></body>')); // CHANGE
        await win.webContents.executeJavaScript('window.mxLoadResources=false;window.mxLoadStylesheets=false;'); // CHANGE
        await win.webContents.executeJavaScript(fs.readFileSync(path.join(webapp, 'mxgraph/mxClient.js'), 'utf8')); // CHANGE
        await win.webContents.executeJavaScript(String.raw` // CHANGE
            window.urlParams={};window.Editor={crossImage:''};window.TRELLIS_NATIVE_DIALOG_Z=1999999999; // CHANGE
            const style=document.createElement('style');style.textContent=${JSON.stringify(fs.readFileSync(path.join(webapp, 'styles/grapheditor.css'), 'utf8'))};document.head.appendChild(style); // CHANGE
            window.graph=new mxGraph(document.getElementById('graph'));graph.isSpecialColor=()=>false;graph.convertValueToString=()=>''; // CHANGE
            window.historyManager=new mxUndoManager();graph.getModel().addListener(mxEvent.UNDO,(_sender,event)=>historyManager.undoableEditHappened(event.getProperty('edit'))); // CHANGE
            window.ui={actions:{addAction(){return {}; },get(){return {}; }},editor:{graph,undoManager:historyManager,fireEvent(){}},createDiv(name){const div=document.createElement('div');div.className=name;return div;},dialogs:[], // CHANGE
                showDialog(node,w,h,modal,closable,onClose){this.dialog=new Dialog(this,node,w,h,modal,closable,onClose);this.dialogs.push(this.dialog);}, // CHANGE
                hideDialog(){if(this.dialog&&this.dialog.close()===false)return false;this.dialogs.pop();this.dialog=this.dialogs.at(-1)||null;return true;}}; // CHANGE
            window.Draw={loadPlugin:callback=>callback(ui)};window.__TRELLIS_PLANTING_SCHEDULER_TEST__=true; // CHANGE
            if(!crypto.randomUUID)crypto.randomUUID=()=>{const bytes=crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;return Array.from(bytes,value=>value.toString(16).padStart(2,'0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,'$1-$2-$3-$4-$5');}; // CHANGE: the isolated data-URL test fixture is not a secure context.
            const plant={plant_id:1,plant_name:'Tomato',abbr:'TOM',annual:1,biennial:0,perennial:0,days_maturity:90,days_germ:7,days_transplant:30}; // CHANGE
            const category={plant_id:1,method_category_id:'direct_sow',method_category_name:'Direct sow'},method={method_id:'direct_sow.field',method_category_id:'direct_sow',method_name:'Direct sow',tasks_required_json:'[]'}; // CHANGE
            window.referenceFixture={plant,category,method}; // CHANGE
            window.TrellisReferenceDrafts={read:async()=>null,write:async()=>{},remove:async()=>{}}; // CHANGE
            const value=mxUtils.createXmlDocument().createElement('object');value.setAttribute('garden_module','1');value.setAttribute('garden_name','North Garden');value.setAttribute('trellis_reference_pending','1'); // CHANGE
            window.originalRecipe={id:'tomato-organic',name:'Tomato - organic feeding',plantId:1,plantName:'Tomato',methodIds:['direct_sow.field'],growthStageKeys:['mature'],growthStageLabels:['Mature'],template:{version:2,rules:[{id:'feed',taskTypeId:'general',title:'Feed plants',instructions:'Use the selected organic feed.',startAnchorStage:'SOW',startOffsetDays:14,startOffsetDirection:'after',endMode:'fixed_days',durationDays:1,repeatMode:'interval',repeatEveryDays:14,repeatUntilMode:'until_anchor',repeatUntilAnchorStage:'HARVEST_END',repeatCutoffOffsetDays:0,repeatCutoffOffsetDirection:'after'}]}}; // CHANGE
            window.garden=graph.insertVertex(null,'recipe-garden',value,0,0,1000,800,'');historyManager.clear();void 0; // CHANGE
        `); // CHANGE
        const editor = fs.readFileSync(path.join(webapp, 'js/grapheditor/Editor.js'), 'utf8'); await win.webContents.executeJavaScript(editor.slice(editor.indexOf('function Dialog('), editor.indexOf('var ErrorDialog =')) + '\n;void 0;'); // CHANGE
        await win.webContents.executeJavaScript(fs.readFileSync(path.join(webapp, 'js/trellis-reference-core.js'), 'utf8') + '\n;void 0;'); // CHANGE
        await win.webContents.executeJavaScript(` // CHANGE
            (function(){const C=TrellisReferenceCore,{plant,category,method}=referenceFixture; // CHANGE
            function table(row,pk,foreignKeys=[]){return {columns:Object.entries(row).map(([name,value])=>({name,type:typeof value==='number'?'REAL':'TEXT',notnull:0,dflt_value:null,pk:pk.indexOf(name)+1})),pk,foreignKeys};} // CHANGE
            const city={city_id:1,city_name:'Test City',timezone:'UTC'}; // CHANGE
            const snapshot={schema:{Plants:table(plant,['plant_id']),Cities:table(city,['city_id']),PlantingMethodCategories:table(category,['method_category_id']),PlantingMethods:table(method,['method_id']),PlantAllowedMethodCategories:table(category,['plant_id','method_category_id']),PlantGrowthStages:table({stage_id:1,plant_id:1,stage_key:'mature',stage_label:'Mature'},['stage_id']),PlantTaskTemplates:table({plant_id:1,method_id:'direct_sow.field',template_json:'{}'},['plant_id','method_id']),VarietyTaskTemplates:table({variety_id:1,method_id:'direct_sow.field',template_json:'{}'},['variety_id','method_id'])},tables:{Plants:[plant],Cities:[city],PlantingMethodCategories:[category],PlantingMethods:[method],PlantAllowedMethodCategories:[category],PlantGrowthStages:[],PlantTaskTemplates:[],VarietyTaskTemplates:[]}}; // CHANGE
            const scopes=new Map(),handles=new Map();let nextHandle=0; // CHANGE
            window.trellisReferenceDatabase={request:async(method,input={})=>{ // CHANGE
                if(method==='defaults')return {snapshot};if(method==='validate'){C.validate(input.store);return {ok:true};} // CHANGE
                if(method==='create'){const scopeId='scope-'+(++nextHandle);scopes.set(scopeId,C.project(input.store,input.manifestId));return {scopeId};} // CHANGE
                if(method==='open'){const dbId='db-'+(++nextHandle);handles.set(dbId,input.scopeId);return {dbId};} // CHANGE
                if(method==='close'){handles.delete(input.dbId);return {};}if(method==='release'){scopes.delete(input.scopeId);return {};} // CHANGE
                if(method==='query'){const tables=scopes.get(handles.get(input.dbId)).tables,sql=input.sql;return {rows:/FROM PlantAllowedMethodCategories/i.test(sql)?tables.PlantAllowedMethodCategories:/FROM PlantingMethodCategories/i.test(sql)?tables.PlantingMethodCategories:/FROM PlantingMethods/i.test(sql)?tables.PlantingMethods:/FROM Plants/i.test(sql)?tables.Plants:[]};} // CHANGE
                throw new Error('Unexpected native reference operation: '+method); // CHANGE
            }};})();void 0; // CHANGE
        `); // CHANGE
        await win.webContents.executeJavaScript(fs.readFileSync(path.join(webapp,'plugins/garden_planner_plugins/Garden_References.js'),'utf8')+'\n;void 0;'); // CHANGE
        await win.webContents.executeJavaScript(`(async()=>{const refs=graph.__trellisReferences,prepared=await refs.initialize(garden);prepared.finalize(1);prepared.apply();const base=refs.read(garden),C=TrellisReferenceCore,candidate=C.putCatalogBatch(base,{task_type_registry_json:{version:1,items:[{id:'general',name:'General Task'}]},task_recipe_library_json:{version:1,items:[originalRecipe]}}),request=refs.submit(garden,garden,base,candidate);refs.commit(await refs.preview(garden,request.id,request.changes.filter(item=>!item.dependency).map(item=>item.entityId)));historyManager.clear();})()`); // CHANGE
        for (const name of ['Garden_Scheduler_Shared_Core.js', 'Garden_Scheduler_Annual_Core.js', 'Garden_Scheduler_Perennial_Core.js', 'Garden_Scheduler_Dialog.js', 'Garden_Task_Recipes.js']) await win.webContents.executeJavaScript(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins', name), 'utf8') + '\n;void 0;'); // CHANGE
        await win.webContents.executeJavaScript('void USL.scheduler.recipeLibrary.open(ui,garden);'); // CHANGE
        async function until(script) { for (let attempt = 0; attempt < 150; attempt++) { if (await win.webContents.executeJavaScript(script)) return; await new Promise(resolve => setTimeout(resolve, 20)); } throw new Error('Recipe UI timed out: ' + script + '\n' + await win.webContents.executeJavaScript('document.body.innerText')); } // CHANGE
        await until('!!document.querySelector(".trellis-task-recipes [role=option]")'); // CHANGE
        await win.webContents.executeJavaScript(`document.querySelector('.trellis-task-recipes [role=option]').click();void 0;`); await until(`!!document.querySelector('[aria-label="Recipe name"]')`); // CHANGE
        await win.webContents.executeJavaScript(`Array.from(document.querySelectorAll('.trellis-task-recipes button')).find(button=>button.textContent==='Edit').click();void 0;`); await until(`!!document.querySelector('[aria-label="Task instructions"]')`); // CHANGE
        const layout = await win.webContents.executeJavaScript('(function(){const panel=document.querySelector(".trellis-task-recipes"),box=panel.getBoundingClientRect();return {width:panel.clientWidth,scrollWidth:panel.scrollWidth,left:box.left,right:box.right,viewport:innerWidth,fields:panel.querySelectorAll("input,select,textarea").length};})()'); // CHANGE
        assert.ok(layout.scrollWidth <= layout.width + 1, JSON.stringify(layout)); assert.ok(layout.left >= 0 && layout.right <= layout.viewport, JSON.stringify(layout)); assert.ok(layout.fields > 12); // CHANGE
        await win.webContents.executeJavaScript("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))"); // CHANGE
        const artifacts = path.resolve(__dirname, '../../test-results/task-recipes'); fs.mkdirSync(artifacts, { recursive: true }); // CHANGE
        const rendered = await new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error('No offscreen recipe frame was painted.')), 10000); win.webContents.once('paint', (_event, _rect, image) => { clearTimeout(timer); resolve(image); }); win.webContents.startPainting(); win.webContents.invalidate(); }); // CHANGE
        const captured = await win.webContents.capturePage(); fs.writeFileSync(path.join(artifacts, 'dialog-desktop.png'), captured.toPNG()); // CHANGE: inspect the fully composited dialog rather than the first dirty paint region.
        await win.webContents.executeJavaScript(`const instructions=document.querySelector('[aria-label="Task instructions"]');instructions.value='Updated reusable technique.';instructions.dispatchEvent(new Event('input',{bubbles:true}));Array.from(document.querySelectorAll('.trellis-task-recipes button')).find(button=>button.textContent==='Save recipe').click();void 0;`); // CHANGE
        await until('document.querySelector(".trellis-task-recipes").textContent.includes("Recipe saved.")'); // CHANGE
        const result = await win.webContents.executeJavaScript('(function(){const saved=USL.scheduler.recipeLibrary.read(garden)[0];const xml=mxUtils.getXml(new mxCodec().encode(graph.getModel()));const doc=mxUtils.parseXml(xml),restored=new mxGraphModel();new mxCodec(doc).decode(doc.documentElement,restored);const store=TrellisReferenceCore.resolveReference(JSON.parse(restored.getCell("recipe-garden").value.getAttribute(TrellisReferenceCore.ATTR)));const reopened=TrellisReferenceCore.catalog(store,"task_recipe_library_json").items[0];historyManager.undo();const undone=USL.scheduler.recipeLibrary.read(garden)[0];return {saved:saved.template.rules[0].instructions,reopened:reopened.template.rules[0].instructions,undone:undone.template.rules[0].instructions};})()'); // CHANGE
        assert.equal(result.saved, 'Updated reusable technique.'); assert.equal(result.reopened, result.saved); assert.equal(result.undone, 'Use the selected organic feed.'); // CHANGE
        const copied=await win.webContents.executeJavaScript(`(async()=>{const refs=graph.__trellisReferences,value=mxUtils.createXmlDocument().createElement('object');value.setAttribute('garden_module','1');value.setAttribute('garden_name','Destination');value.setAttribute('trellis_reference_pending','1');const target=graph.insertVertex(null,'copy-garden',value,0,0,500,400,''),prepared=await refs.initialize(target);prepared.finalize(1);prepared.apply();const library=USL.scheduler.recipeLibrary,plan=library.copyPlan(garden,target,originalRecipe.id),recipe=await library.copy(garden,target,plan,{},'Copied technique');return {id:recipe.id,originalId:originalRecipe.id};})()`); // CHANGE
        assert.notEqual(copied.id,copied.originalId); // CHANGE
        console.log('RECIPES_RESULT:' + JSON.stringify({ layout, result, copied, screenshot: path.join(artifacts, 'dialog-desktop.png') })); win.destroy(); app.exit(0); // CHANGE
    } catch (error) { console.error(error.stack || error); win.destroy(); app.exit(1); } // CHANGE
}); // CHANGE
