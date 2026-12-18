/** Native layout/hit tests for production popup controls, with isolated graph/catalog fixtures. */ // NEW
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict'); // NEW
const { app, BrowserWindow } = require('electron'), { parse } = require('@babel/parser'), Module = require('node:module'); // NEW
const project = path.resolve(__dirname, '../..'), webapp = path.join(project, 'drawio/src/main/webapp'), output = path.join(project, '.test-artifacts/popup-placement'); // NEW
fs.mkdirSync(output, { recursive: true }); app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-popup-'))); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // NEW
const read = name => fs.readFileSync(path.join(webapp, name), 'utf8'); // NEW
/** Reuse existing fixture declarations without registering their unrelated test cases. */ // NEW
function fixtureDeclarations(file, names) { // NEW
    const filename = path.join(project, 'test', file), source = fs.readFileSync(filename, 'utf8'); // NEW
    const declarations = parse(source).program.body.filter(node => ['FunctionDeclaration', 'ClassDeclaration', 'VariableDeclaration'].includes(node.type)).map(node => source.slice(node.start, node.end)).join('\n'); // NEW
    const fixtureModule = new Module(filename); fixtureModule.filename = filename; fixtureModule.paths = Module._nodeModulePaths(path.dirname(filename)); // NEW
    fixtureModule._compile(declarations + '\nmodule.exports={' + names.join(',') + '};', filename); return fixtureModule.exports; // NEW
} // NEW
function snapshot(element) { // NEW
    const clone = element.cloneNode(true), styled = element.querySelectorAll('[style]'), fields = element.querySelectorAll('input,select,textarea'); // NEW
    clone.querySelectorAll('[style]').forEach((node, i) => node.setAttribute('style', styled[i].style.cssText)); // NEW
    clone.querySelectorAll('input,select,textarea').forEach((node, i) => { const field = fields[i]; if (node.tagName === 'SELECT') [...node.options].forEach(option => option.toggleAttribute('selected', option.value === field.value)); else { node.setAttribute('value', field.value); node.toggleAttribute('checked', field.checked); } }); // NEW
    return clone.outerHTML; // NEW
} // NEW
async function popupMarkup() { // NEW
    const cleanup = [], t = { after: fn => cleanup.push(fn) }, fixtures = []; // NEW
    const { createSchedulerSummaryFixture, waitFor } = require('./scheduler-summary-fixture.cjs'), f = createSchedulerSummaryFixture(null, {}); // NEW
    f.scheduler.recipeLibrary.read = () => Array.from({ length: 20 }, (_, i) => ({ id: 'recipe-' + i, name: 'Routine recipe ' + i, plantId: 1, methodIds: ['direct_sow.field'], growthStageKeys: ['mature'], template: { version: 2, rules: [] } })); // NEW
    await f.open(); f.button('Tasks').click(); f.getDialog().querySelector('[aria-label="Starting recipe"]').click(); // NEW
    await waitFor(() => !f.getDialog().querySelector('.usl-recipe-popup').textContent.includes('Loading saved recipes')); // NEW
    fixtures.push({ name: 'recipe', markup: snapshot(f.getDialog()), selector: '.usl-recipe-popup', anchor: '[aria-label="Starting recipe"]', boundary: '.usl-scheduler-body', style: '.usl-scheduler-dialog{margin:16px!important;width:calc(100vw - 32px)!important;height:calc(100vh - 32px)!important;max-height:calc(100vh - 32px)!important}' }); f.window.close(); // NEW
    const { createYearPlannerHarness, makePlanCrop } = require('./year-planner-harness.cjs'), h = createYearPlannerHarness(), plan = h.api.PlanSchema.createEmptyPlan(2026); // NEW
    plan.crops.push(makePlanCrop()); plan.demands.push({ id: 'demand', channelId: 'farm_store', cropId: 'crop_1', qty: 3, unit: 'kg', frequency: 'week', everyN: 1, from: '2026-01-01', to: '2026-12-31', priority: 'target', price: null, notes: '' }); // NEW
    h.api.PlanRepository.savePlanForYear(h.moduleCell, 2026, plan); await h.openModal(); [...h.document.querySelectorAll('.yp-crop-timeline-week[data-has-sources=true]')].at(-1).click(); await h.settle(5); // NEW
    fixtures.push({ name: 'timeline', markup: snapshot(h.document.body), selector: '.yp-crop-timeline-details-popover', anchor: '.yp-crop-timeline-week:has(.yp-crop-timeline-details-popover)', boundary: '.yp-scroll-body', placement: 'top-center' }); h.dom.window.close(); // NEW
    const task = fixtureDeclarations('task-manager-overlays.test.cjs', ['makeHarness', 'addRoleFixture', 'nextTick', 'buttonStartingWith']); // NEW
    const tasks = task.makeHarness(); for (let i = 0; i < 15; i++) task.addRoleFixture(tasks, { id: 'role-' + i, name: 'Person ' + i, roleTitle: 'Garden lead' }); // NEW
    tasks.setState(tasks.stagedCard, { x: 30, y: 60, width: 120, height: 60 }); tasks.graph.setSelectionCell(tasks.stagedCard); await task.nextTick(); // NEW
    task.buttonStartingWith(tasks.document.querySelector('.trellis-task-selected-card-actions'), 'Assign to').click(); // NEW
    fixtures.push({ name: 'task-assignment', markup: snapshot(tasks.document.querySelector('.trellis-task-assignee-picker')) }); tasks.window.close(); // NEW
    const roadmap = fixtureDeclarations('roadmap-manager.test.cjs', ['harness', 'frame', 'graphButton']), r = roadmap.harness(t, ['Garden_Task_Manager.js', 'Modules_Standalone.js']); // NEW
    for (let i = 0; i < 12; i++) { const role = r.cell(null, { label: 'Person ' + i }, 'role_card=1;'); r.graph.__trellisModules.addReciprocalLink(role, r.board); } // NEW
    r.graph.setSelectionCell(r.object); r.api.refresh(); await roadmap.frame(r); roadmap.graphButton(r, 'Add Cost').click(); // NEW
    fixtures.push({ name: 'roadmap-cost', markup: snapshot(r.graph.container.querySelector('.trellis-roadmap-cost-picker')) }); // NEW
    r.graph.container.querySelector('.trellis-roadmap-cost-picker button').click(); r.api.refresh(); await roadmap.frame(r); roadmap.graphButton(r, 'Assign').click(); // NEW
    fixtures.push({ name: 'roadmap-assignment', markup: snapshot(r.graph.container.querySelector('.trellis-task-assignment-picker')) }); // NEW
    const people = fixtureDeclarations('trellis-users.test.cjs', ['loadUsersPlugin', 'installGardenRoleModuleApi', 'openGardenAccessPopover']), u = people.loadUsersPlugin(); // NEW
    people.installGardenRoleModuleApi(u); const identity = require('./project-identity-fixture.cjs'), users = u.context.window.Trellis.users; identity.seedProject(users, 'Alice'); // NEW
    u.module.style = 'module=1'; u.module.setAttribute('garden_module', '1'); u.module.setAttribute('label', 'North Garden'); users.stampCreatedOwner(u.module); // NEW
    const bob = identity.addMember(users, 'Bob', false).user; users.setScopeGrant(u.module, { userId: bob.id, preset: 'gardener' }); u.actions.trellisUsers.funct(); // NEW
    fixtures.push({ name: 'garden-access', markup: snapshot(people.openGardenAccessPopover(u.document, bob.id).querySelector('.trellis-users-garden-access-popover')) }); u.document.defaultView.close(); // NEW
    cleanup.forEach(fn => fn()); return fixtures; // NEW
} // NEW
/** Exercise the actual dashboard picker builder against a deterministic garden index. */ // NEW
function dashboardSetup() { // NEW
    const source = read('plugins/garden_planner_plugins/Garden_Dashboard.js'), nodes = parse(source).program.body[0].expression.arguments[0].body.body; // NEW
    const names = ['renderGardenPickerPopover', 'closeGardenPicker', 'matchingGardensForPicker', 'sortGardensForPicker', 'uniqueGardenList', 'gardenLabel', 'cellId', 'isGardenModule', 'isModule', 'getStyleSafe', 'getCellAttr', 'plainTextLabel']; // NEW
    const functions = names.map(name => { const node = nodes.find(node => node.type === 'FunctionDeclaration' && node.id.name === name); assert.ok(node, name); return source.slice(node.start, node.end); }).join('\n'); // NEW
    return `(()=>{const main=document.querySelector('main'),wrap=document.createElement('div'),button=document.createElement('button');wrap.style.cssText='position:absolute;right:8px;bottom:8px';button.textContent='Garden';wrap.append(button);main.append(wrap);const gardens=Array.from({length:30},(_,i)=>({id:'garden-'+i,name:'Garden '+i,style:'module=1;',getAttribute:key=>key==='garden_module'?'1':''}));const graph={container:main,__trellisModules:{clusters:{listGardens:()=>gardens,gardenLabel:g=>g.name}}},GRAPH_OVERLAY_Z={CONTROL_TOP:10030};let gardenPickerOpen=true,gardenPickerSearchText='',gardenPickerPage=0,lastToolbarContext={};function selectAndZoomToGarden(garden){window.selectedGarden=garden.id}function scheduleViewportToolbarRefresh(){} ${functions} const entry={gardenPickerWrap:wrap,gardenPickerBtn:button};renderGardenPickerPopover(entry,{});})()`; // NEW
} // NEW
/** Build the library shell with the existing fixture, then run its real Actions builders in Chromium. */ // NEW
async function libraryActionsFixture() { // NEW
    const { fixture, tick } = fixtureDeclarations('trellis-garden-home.test.cjs', ['fixture', 'tick']), f = fixture({ imageDraft: null }); // NEW
    const projects = Array.from({ length: 30 }, (_, i) => ({ diagramId: 'actions-' + i, name: 'Library garden ' + i, source: 'library', available: true, canEditSuffix: true })); // NEW
    f.setSession({ identityId: 'native-actions', username: 'Native actions' }); f.window.trellisGardenLibrary.list = async () => ({ gardens: projects }); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); await new Promise(resolve => f.window.setTimeout(resolve, 30)); // NEW
    const markup = snapshot(f.ui.__trellisGardenHome.projectsRoot); f.dom.window.close(); // NEW
    const source = read('js/trellis-garden-home.js'), nodes = parse(source).program.body.find(node => node.type === 'ExpressionStatement').expression.callee.body.body; // NEW
    const names = ['element', 'button', 'projectActionsMenu', 'installProjectPopovers', 'installProjectActionPopups', 'updateProjectLayout']; // NEW
    const functions = names.map(name => { const node = nodes.find(node => node.type === 'FunctionDeclaration' && node.id.name === name); assert.ok(node, name); return source.slice(node.start, node.end); }).join('\n'); // NEW
    const constant = nodes.find(node => node.type === 'VariableDeclaration' && node.declarations.some(declaration => declaration.id.name === 'PROJECT_LAYOUT_STORAGE_PREFIX')); // NEW
    const setup = `(()=>{const root=window,panel=document.querySelector('.trellis-projects-root'),state={projectsRoot:panel,session:{identityId:'native-actions'},projectTab:'all',layoutControls:[...panel.querySelectorAll('button[data-project-layout]')]},ui={},projects=${JSON.stringify(projects)};${source.slice(constant.start, constant.end)} ${functions} // NEW
        function command(){const modal=element('div');modal.className='geDialog';modal.dataset.nativeActionsModal='';modal.style.cssText='position:fixed;inset:30%;z-index:999999;background:white;padding:20px';modal.append(button('Cancel',()=>modal.remove(),'close'));document.body.append(modal);} // NEW
        function renameProject(){command()}function editSuffix(){command()}function showProjectRemoval(){command()}function appendCommunityGardenActions(){}async function refreshProjects(){} // NEW
        window.__disposeLibraryActions=installProjectPopovers(panel);for(const old of [...panel.querySelectorAll('details[data-library-actions]')]){const key=old.getAttribute('data-project-details').replace(/:more$/,''),project=projects.find(project=>project.diagramId===key);if(project)old.replaceWith(projectActionsMenu(ui,state,project,key));}window.__setLibraryLayout=layout=>updateProjectLayout(state,layout); // NEW
    })()`; return { markup: '<div class="geDialog trellis-projects-dialog" style="position:fixed;inset:20px;display:flex">' + markup + '</div>', setup }; // NEW
} // NEW
const watchdog = setTimeout(() => { console.error('POPUP_PLACEMENT_TIMEOUT'); app.exit(1); }, 200000); // CHANGE: include both library layouts and frame-by-frame opening checks.
app.whenReady().then(async () => { // NEW
    const win = new BrowserWindow({ show: false, width: 1280, height: 800, webPreferences: { sandbox: false, backgroundThrottling: false, offscreen: true } }); // NEW
    win.webContents.setFrameRate(60); // NEW
    let currentTheme = 'parchment'; // NEW
    const run = code => win.webContents.executeJavaScript(code), paint = () => run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))'), results = []; // NEW
    win.webContents.on('console-message', event => { if (event.level === 'error') console.error(event.message); }); // NEW
    async function page(markup, styles = '') { // NEW
        const file = path.join(output, 'host.html'); fs.writeFileSync(file, '<!doctype html><html><head><base href="' + require('node:url').pathToFileURL(webapp + path.sep).href + '"><style>body{margin:0;font:14px Arial;background:#f6f2ea}' + styles + '</style></head><body>' + markup + '</body></html>'); await win.loadFile(file); // NEW
        await run(require('./fixture-source.cjs').pluginRuntime());
        await run(read('js/trellis-popup.js') + '\n;void 0'); // NEW
        await run('window.Draw={loadPlugin(){}};void 0'); await run(read('js/trellis-personal-preferences.js') + '\n;void 0'); await run(read('plugins/garden_planner_plugins/Trellis_UI_Cleanup.js') + '\n;void 0'); await run('Trellis.ui.dialogTheme.setNightMode(' + (currentTheme === 'midnight') + ');void 0'); // NEW
    } // NEW
    async function verify(name, selector, boundary, pointer = true) { // NEW
        await paint(); fs.writeFileSync(path.join(output, 'stage.txt'), name); const result = await run(`(()=>{const e=document.querySelector(${JSON.stringify(selector)}),r=e.getBoundingClientRect(),b=${boundary ? 'document.querySelector(' + JSON.stringify(boundary) + ').getBoundingClientRect()' : '{left:0,top:0,right:innerWidth,bottom:innerHeight}'};return{open:e.matches(':popover-open'),left:r.left,top:r.top,right:r.right,bottom:r.bottom,bounds:{left:Math.max(0,b.left)+8,top:Math.max(0,b.top)+8,right:Math.min(innerWidth,b.right)-8,bottom:Math.min(innerHeight,b.bottom)-8},hits:[[r.left+4,r.top+4],[r.right-4,r.bottom-4]].every(([x,y])=>e.contains(document.elementFromPoint(x,y)))}})()`); // NEW
        assert.equal(result.open, true, name + ' promoted'); assert.equal(result.hits, true, name + ' hit targets ' + JSON.stringify(result)); // NEW
        assert.ok(result.left >= result.bounds.left - 1 && result.top >= result.bounds.top - 1 && result.right <= result.bounds.right + 1 && result.bottom <= result.bounds.bottom + 1, name + ' contained ' + JSON.stringify(result)); // NEW
        if (pointer) { // NEW
        const point = await run(`(()=>{const e=document.querySelector(${JSON.stringify(selector)}),r=e.getBoundingClientRect();window.popupPointerHits=0;e.addEventListener('pointerdown',()=>popupPointerHits++);return{x:r.left+4,y:r.top+4}})()`); // NEW
        const zoom = win.webContents.getZoomFactor(); for (const type of ['mouseMove','mouseDown','mouseUp']) win.webContents.sendInputEvent({type,x:Math.round(point.x*zoom),y:Math.round(point.y*zoom),button:'left',clickCount:1}); await paint(); assert.ok(await run('popupPointerHits>0'), name+' native pointer reaches popup'); // NEW
        } // NEW
        results.push({ name, ...result }); fs.writeFileSync(path.join(output, name + '.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
    } // NEW
    /** Scroll a real choice into view and deliver a trusted pointer sequence through Chromium. */ // NEW
    async function choose(selector) { // NEW
        const point = await run(`(()=>{const button=document.querySelector(${JSON.stringify(selector)});button.scrollIntoView({block:'nearest'});const r=button.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;if(!button.contains(document.elementFromPoint(x,y)))throw Error('Choice is not reachable');return{x,y}})()`); // NEW
        const factor = win.webContents.getZoomFactor(); for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, x: Math.round(point.x * factor), y: Math.round(point.y * factor), button: 'left', clickCount: 1 }); await paint(); // NEW
    } // NEW
    try { // NEW
        const library = await libraryActionsFixture(), libraryOnly = process.env.TRELLIS_POPUP_LIBRARY_ONLY === '1'; // NEW
        for (const [width, height, zoom] of [[1360, 980, 1], [1280, 520, 1], [1280, 400, 1], [500, 680, 1], [1280, 800, 1.25]]) for (const theme of ['parchment', 'midnight']) for (const layout of ['cards', 'list']) { // NEW
            currentTheme = theme; win.setContentSize(width, height); win.webContents.setZoomFactor(zoom); await page(library.markup, read('styles/trellis-splash.css')); await run(library.setup); await run('__setLibraryLayout(' + JSON.stringify(layout) + ');void 0'); // NEW
            const name = 'library-actions-' + layout + '-' + theme + '-' + width + 'x' + height + '-' + zoom, capture = async () => fs.writeFileSync(path.join(output, name + '.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
            const result = await require('./library-actions-native.cjs')({ window: win, run, capture, deep: width === 1360 && theme === 'parchment' && layout === 'list' }); results.push({ name, ...result }); await run('__disposeLibraryActions();void 0'); // NEW
        } // NEW
        const fixtures = libraryOnly ? [] : await popupMarkup(); if (!libraryOnly) fixtures.push({name:'dashboard',setup:dashboardSetup()}); fs.writeFileSync(path.join(output, 'stage.txt'), 'fixtures ready'); // CHANGE
        for (const [width, height, zoom] of libraryOnly ? [] : [[1500, 1000, 1], [1280, 520, 1], [1280, 400, 1], [480, 900, 1], [1280, 800, 1.25]]) for (const theme of ['parchment', 'midnight']) { // CHANGE
            currentTheme = theme; win.setContentSize(width, height); win.webContents.setZoomFactor(zoom); const suffix = theme + '-' + width + 'x' + height + '-' + zoom; // NEW
            await page('', read('styles/trellis-splash.css')); await run(read('js/trellis-garden-home.js') + '\n;void 0'); await run(read('js/trellis-settings.js') + '\n;void 0'); // NEW
            await run(`(()=>{crypto.randomUUID||=()=> 'popup-native';document.documentElement.dataset.trellisDialogTheme=${JSON.stringify(theme)};const shell=TrellisSettings.create({},{});shell.activate('project');const frame=document.createElement('div');frame.className='geDialog';frame.style.cssText='position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);display:flex;width:'+Math.min(760,innerWidth-40)+'px;height:'+Math.min(640,innerHeight-40)+'px;border:1px solid #9b8c78;overflow:hidden';frame.append(shell.div);document.body.append(frame);const section=shell.section('project','Garden project'),body=frame.querySelector('.trellis-settings-body');section.style.marginTop=Math.max(0,body.clientHeight-110)+'px';window.city=TrellisGardenHome.homeCityField({},null,{loadCities:async()=>({cities:Array.from({length:30},(_,i)=>({cityId:String(i),name:'City '+i,country:'Canada',region:'British Columbia'}))})});section.append(city.wrap);const details=city.wrap.querySelector('details');details.open=true;city.wrap.querySelector('input').value='City';})()`); // NEW
            await paint(); await run("city.wrap.querySelector('input').dispatchEvent(new Event('input'));void 0"); await verify('city-' + suffix, '.trellis-city-popup', '.trellis-settings-body'); await choose('.trellis-city-tree button:last-of-type'); assert.ok(await run("city.value() && !city.wrap.querySelector('.trellis-city-popup').matches(':popover-open')"), 'native city choice selects and closes'); // NEW
            await page('<button id="launcher" style="position:fixed;right:16px;bottom:16px;height:30px">Inventories</button>'); await run(read('plugins/garden_planner_plugins/Trellis_Inventories.js') + '\n;void 0'); await run("TrellisInventories.showMenu(document.getElementById('launcher'));void 0"); await verify('inventory-' + suffix, '[role=menu]'); // NEW
            for (const f of fixtures) { // NEW
                if (f.setup) { await page('<main class="trellis-surfaces" style="position:fixed;inset:16px;overflow:hidden"></main>'); await run(f.setup); await verify('dashboard-'+suffix,'.trellis-garden-dashboard-picker-popover','main'); await choose('.trellis-garden-dashboard-picker-row:last-child'); assert.ok(await run('!!window.selectedGarden'), 'native dashboard choice selects its garden'); continue; } // NEW // NEW
                const graph = !f.selector, markup = graph ? '<main class="trellis-surfaces" style="position:fixed;inset:16px;overflow:hidden"><button id="anchor" style="position:absolute;right:8px;bottom:8px">Edit</button>' + f.markup + '</main>' : f.markup; // NEW
                await page(markup, f.style || ''); // NEW
                await run(`(()=>{document.documentElement.dataset.trellisDialogTheme=${JSON.stringify(theme)};const e=document.querySelector(${JSON.stringify(f.selector || 'main>div')}),anchor=document.querySelector(${JSON.stringify(f.anchor || '#anchor')}),boundary=document.querySelector(${JSON.stringify(f.boundary || 'main')});if(${JSON.stringify(f.name)}==='timeline'){const timeline=anchor.closest('.yp-harvest-timeline');boundary.scrollTop+=timeline.getBoundingClientRect().bottom-boundary.getBoundingClientRect().bottom+24;boundary.scrollLeft=0;}window.popup=TrellisPopup.create({element:e,owner:boundary,anchor,boundary,placement:${JSON.stringify(f.placement || 'bottom-start')}});popup.open();})()`); // NEW
                await verify(f.name + '-' + suffix, f.selector || 'main>div', f.boundary || 'main'); // NEW
                if (f.name === 'task-assignment' && width === 1500 && theme === 'parchment') { // NEW
                    await run("(()=>{const e=document.querySelector('.trellis-task-assignee-picker'),main=document.querySelector('main'),layer=document.createElement('div'),sibling=document.createElement('button');popup.hide();main.append(layer);layer.append(e,sibling);sibling.textContent='Ordinary canvas control';window.panGraph={container:main,destroy(){}};window.panVisibility=Trellis.ui.installOverlayVisibility(panGraph);panVisibility.mark(layer);panVisibility.mark(e);panVisibility.mark(e.querySelector('button'));panVisibility.mark(sibling);popup.open();panVisibility.begin('pan');document.querySelector('#anchor').style.transform='translate(-420px,-30px)';popup.reposition();window.panSibling=sibling;})()"); // NEW
                    await verify('task-assignment-during-pan', '.trellis-task-assignee-picker', 'main', false); assert.equal(await run('panSibling.getBoundingClientRect().width'), 0, 'ordinary controls remain suppressed'); assert.ok(await run("document.querySelector('.trellis-task-assignee-picker button').getBoundingClientRect().width>0"), 'popup controls remain visible even when independently marked'); // NEW
                    await run("panVisibility.end('pan');void 0"); await paint(); // NEW
                } // NEW
                if (f.name === 'recipe' && width === 1500 && theme === 'parchment') { // NEW
                    const preferred = await run("document.querySelector('.usl-recipe-popup').getBoundingClientRect().width"); // NEW
                    win.setContentSize(480, 900); await paint(); await verify('recipe-resized-small', f.selector, f.boundary); // NEW
                    win.setContentSize(width, height); await paint(); await verify('recipe-resized-large', f.selector, f.boundary); // NEW
                    assert.ok(Math.abs(await run("document.querySelector('.usl-recipe-popup').getBoundingClientRect().width") - preferred) <= 1, 'widening restores the CSS preferred width'); // NEW
                    const naturalHeight = await run("document.querySelector('.usl-recipe-popup').getBoundingClientRect().height"); await run("document.querySelector('.usl-recipe-choices').hidden=true;void 0"); await paint(); await verify('recipe-filtered-small', f.selector, f.boundary); // NEW
                    const filteredHeight = await run("document.querySelector('.usl-recipe-popup').getBoundingClientRect().height"); await run("document.querySelector('.usl-recipe-choices').hidden=false;void 0"); await paint(); await verify('recipe-filtered-restored', f.selector, f.boundary); // NEW
                    const restoredHeight = await run("document.querySelector('.usl-recipe-popup').getBoundingClientRect().height"); assert.ok(restoredHeight > filteredHeight + 30 && Math.abs(restoredHeight - naturalHeight) <= 1, 'restoring existing rows recovers the preferred height'); // NEW
                } // NEW // NEW
                const actions = await run("[...document.querySelector('[data-trellis-popup]').querySelectorAll('button')].map((button,index)=>({index,text:button.textContent,disabled:button.disabled})).filter(button=>/Apply|Cancel|Import/.test(button.text))"); // NEW
                for (const action of actions) { // NEW
                    const point = await run(`(()=>{const button=document.querySelector('[data-trellis-popup]').querySelectorAll('button')[${action.index}];button.scrollIntoView({block:'nearest'});const r=button.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;if(!button.contains(document.elementFromPoint(x,y)))throw Error('Popup action is not reachable: '+button.textContent);window.popupActionClicks=0;button.addEventListener('click',()=>popupActionClicks++,{once:true});return{x,y}})()`); // NEW
                    if (!action.disabled) { const factor = win.webContents.getZoomFactor(); for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, x: Math.round(point.x * factor), y: Math.round(point.y * factor), button: 'left', clickCount: 1 }); await paint(); assert.equal(await run('popupActionClicks'), 1, f.name + ' native click reaches ' + action.text); } // NEW
                } // NEW
            } // NEW
        } // NEW
        fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(results, null, 2)); console.log('POPUP_PLACEMENT:passed ' + results.length); clearTimeout(watchdog); win.destroy(); app.exit(0); // NEW
    } catch (error) { console.error(error.stack); if (!win.isDestroyed()) fs.writeFileSync(path.join(output, 'failure.png'), (await win.webContents.capturePage()).toPNG()); clearTimeout(watchdog); win.destroy(); app.exit(1); } // NEW
}); // NEW
