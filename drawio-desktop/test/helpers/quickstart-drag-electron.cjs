/** Real mxGraph, Quickstart, and native input; only application-shell services are stubbed. */ // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const os = require('node:os'); // NEW
const path = require('node:path'); // NEW
const { pathToFileURL } = require('node:url'); // NEW
const { app, BrowserWindow, session } = require('electron'); // CHANGE
const { installDesktopRequestPolicy } = require('./desktop-request-policy.cjs'); // NEW
const { observeNarrationScript } = require('./narration-media-probe.cjs'); // NEW
const webapp = path.resolve(__dirname, '../../drawio/src/main/webapp'); // NEW
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-quickstart-drag-')); // NEW
app.setPath('userData', profile); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // NEW
const narrationMode = process.argv.includes('--narration-policy'); // NEW

/** Exercise the dismissal threshold and checkbox with real Chromium layout and input. */ // NEW
async function verifyDismissalHint(win, run, settle, mouse) { // NEW
    const click = async selector => { // NEW
        const point = await run(`(()=>{const node=document.querySelector(${JSON.stringify(selector)});node.scrollIntoView({block:'nearest'});const r=node.getBoundingClientRect(),x=Math.round(r.left+r.width/2),y=Math.round(r.top+r.height/2);return {x,y,hit:node.contains(document.elementFromPoint(x,y))}})()`); // NEW
        assert.equal(point.hit, true, selector); mouse('mouseDown', point.x, point.y); mouse('mouseUp', point.x, point.y); await settle(); // NEW
    }; // NEW
    const before = await run('snapshot()'); // NEW
    for (let index = 0; index < 3; index++) { // NEW
        await click('[data-quickstart-focus="button:Close"]'); assert.equal(await run('!!document.querySelector(".trellis-quickstart-card")'), false); // NEW
        if (index < 2) { await run("ui.editor.fireEvent(new mxEventObject('fileLoaded'))"); await settle(); assert.equal(await run('!!document.getElementById("trellis-quickstart-opt-out-hint")'), false); } // NEW
    } // NEW
    await run(` // NEW
        window.hintOwner=document.createElement('section');hintOwner.setAttribute('role','dialog');
        hintOwner.style.cssText='position:fixed;left:24px;top:70px;width:min(500px,calc(100vw - 48px));height:min(400px,calc(100vh - 94px));overflow:auto;background:white;z-index:2000000000';
        const title=document.createElement('h2');title.textContent='Equipment';window.hintDraft=document.createElement('textarea');hintDraft.value='Keep this native draft';hintDraft.dataset.quickstartControls='equipment-rules';window.hintBlurs=0;hintDraft.addEventListener('blur',()=>hintBlurs++);hintOwner.append(title,hintDraft); // NEW
        TrellisQuickstartCatalog.bindSurface(hintOwner,'equipment',{gardenId:garden.id},title);document.body.append(hintOwner);ui.dialog={container:hintOwner};hintDraft.focus();void 0;
    `); await settle(); // NEW
    assert.equal(await run('document.activeElement===hintDraft'), true); // NEW
    assert.equal(await run('!!document.querySelector("#trellis-quickstart-opt-out-hint:popover-open")'), true); // NEW
    const position = await run("document.querySelector('.trellis-quickstart-navigation').textContent"); // NEW
    for (const [width, height] of [[1100, 850], [460, 560]]) { // NEW
        win.setSize(width, height); await settle(); // NEW
        assert.equal(await run('!!document.getElementById("trellis-quickstart-opt-out-hint")'), true, 'hint remains visible at ' + width + 'x' + height); // NEW
        const box = await run("(()=>{const r=document.getElementById('trellis-quickstart-opt-out-hint').getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:innerWidth,height:innerHeight}})()"); // NEW
        assert.ok(box.left >= 8 && box.top >= 8 && box.right <= box.width - 8 && box.bottom <= box.height - 8, JSON.stringify(box)); // NEW
        assert.equal(await run('document.activeElement===hintDraft'), true); // NEW
        assert.equal(await run("document.querySelector('.trellis-quickstart-navigation').textContent"), position); // NEW
    } // NEW
    const output = path.resolve(__dirname, '../../.test-artifacts'); fs.mkdirSync(output, { recursive: true }); // NEW
    fs.writeFileSync(path.join(output, 'quickstart-dismissal-hint-narrow.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await settle(); // NEW
    assert.equal(await run('!!document.getElementById("trellis-quickstart-opt-out-hint")'), false); assert.equal(await run('hintOwner.isConnected'), true); // NEW
    assert.equal(await run('graph.__trellisQuickstart.getPreferences().automatic'), true); // NEW
    await click('input[data-quickstart-focus="disable-automatic"]'); // NEW
    assert.equal(await run('document.activeElement===hintDraft && hintBlurs===0'), true, 'checkbox preserves the native draft focus and avoids blur-save'); // NEW
    assert.equal(await run('graph.__trellisQuickstart.getPreferences().automatic'), false); assert.equal(await run('document.querySelector("input[data-quickstart-focus=disable-automatic]").checked'), true); // NEW
    assert.equal(await run("document.querySelector('.trellis-quickstart-card').textContent.includes('Restore automatic guides')"), false); // NEW
    assert.equal(await run('hintDraft.value'), 'Keep this native draft'); assert.equal(await run('snapshot().xml'), before.xml); // NEW
    await run('hintOwner.remove();ui.dialog=null;'); await settle(); // NEW
    assert.equal(await run("document.querySelector('.trellis-quickstart-card').textContent.includes('Restore automatic guides')"), true); // NEW
    assert.deepEqual(await run('errors'), []); console.log('Native Quickstart dismissal hint checks passed'); // NEW
} // NEW

/** Use native pointer input to verify that contextual help preserves a focused draft and graph contents. */ // NEW
async function verifyContextualHelp(win, run, settle, mouse) {
    console.log('Contextual guidance: focused native draft'); // NEW
    win.setSize(1100, 850); await settle();
    const before = await run('snapshot()');
    await run(`
        window.contextHost=document.createElement('section');contextHost.setAttribute('role','dialog');
        contextHost.style.cssText='position:fixed;left:60px;top:100px;width:500px;height:500px;padding:16px;background:#fff;z-index:2000000000';
        const heading=document.createElement('h2');heading.textContent='Equipment planning';
        window.contextDraft=document.createElement('textarea');contextDraft.value='Native unsaved text';contextDraft.style.width='300px';contextDraft.dataset.quickstartControls='equipment-rules';
        window.contextBlurs=0;contextDraft.addEventListener('blur',()=>contextBlurs++);contextHost.append(heading,contextDraft);
        TrellisQuickstartCatalog.bindSurface(contextHost,'equipment',{gardenId:garden.id},heading);document.body.append(contextHost);ui.dialog={container:contextHost};contextDraft.focus();void 0;
    `); await settle();
    await run("graph.__trellisQuickstart.open()"); await settle(); // CHANGE
    assert.equal(await run('graph.__trellisQuickstart.getState().section'), 'equipment');
    assert.equal(await run('contextBlurs'), 0); assert.equal(await run('contextDraft.value'), 'Native unsaved text');
    const next = await run(`(()=>{const button=[...document.querySelectorAll('.trellis-quickstart-card button')].find(node=>node.textContent==='Next'),box=button.getBoundingClientRect();return {x:Math.round(box.left+box.width/2),y:Math.round(box.top+box.height/2)}})()`); // NEW
    mouse('mouseDown', next.x, next.y); mouse('mouseUp', next.x, next.y); await settle(); assert.equal(await run('contextBlurs'), 0); // NEW
    const fieldPoint = await run('(()=>{const box=contextDraft.getBoundingClientRect();return {x:Math.round(box.left+box.width/2),y:Math.round(box.top+box.height/2)}})()'); // NEW
    mouse('mouseDown', fieldPoint.x, fieldPoint.y); mouse('mouseUp', fieldPoint.x, fieldPoint.y); await settle(); // NEW
    assert.equal(await run("graph.__trellisQuickstart.getState().preferences.learning.equipment.completed['equipment:rules']"), true, 'trusted native pointer input earns field credit'); // NEW
    assert.equal(await run('document.activeElement===contextDraft'), true, 'automatic advancement retains native keyboard focus'); // NEW
    assert.equal(await run('!!graph.__trellisQuickstart.getCompanion(contextHost)'), true);
    await run('graph.__trellisQuickstart.setPreferences({automatic:false})'); await settle();
    assert.equal(await run(`contextHost.querySelector('[data-trellis-quickstart-help]')===null`), true); // CHANGE
    assert.equal(await run('graph.__trellisQuickstart.getState().active'), true);
    const after = await run('snapshot()'); assert.equal(after.xml, before.xml); assert.deepEqual(after.selection, before.selection);
    const output = path.resolve(__dirname, '../../.test-artifacts'); fs.mkdirSync(output, { recursive: true });
    fs.writeFileSync(path.join(output, 'contextual-quickstart-desktop.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG());
    const clickGuide = async selector => { // NEW
        const point = await run(`(()=>{const node=document.querySelector(${JSON.stringify(selector)});node.scrollIntoView({block:'nearest'});const box=node.getBoundingClientRect(),x=Math.round(box.left+box.width/2),y=Math.round(box.top+box.height/2);return {x,y,hit:node.contains(document.elementFromPoint(x,y))}})()`); // NEW
        assert.equal(point.hit, true, selector); mouse('mouseDown', point.x, point.y); mouse('mouseUp', point.x, point.y); await settle(); // NEW
    }; // NEW
    const guideStep = await run("document.querySelector('.trellis-quickstart-card').textContent.match(/Step \\d+ of \\d+/)[0]"); // CHANGE
    const guideProgress = await run('JSON.stringify(graph.__trellisQuickstart.getState().preferences.learning)'); // NEW
    await clickGuide('[data-quickstart-focus="button:Browse help"]'); // NEW
    assert.deepEqual(await run("['projects','history','structures','roadmap','layout'].filter(key=>document.querySelector('[data-quickstart-topic='+key+']'))"), []); // NEW: retired topics never appear in the native help browser.
    assert.equal(await run("!!document.querySelector('[data-quickstart-topic=equipment]')"), true); // NEW: Equipment remains available.
    assert.equal(await run('contextBlurs'), 0); // NEW
    assert.equal(await run("document.querySelector('[data-quickstart-category][open]').dataset.quickstartCategory"), 'Tools'); // NEW
    assert.equal(await run("document.querySelector('[data-quickstart-topic=equipment]').getAttribute('aria-current')"), 'true'); // NEW
    assert.equal(await run("document.querySelector('.trellis-quickstart-card [aria-live=polite]')===null"), true); // NEW
    fs.writeFileSync(path.join(output, 'quickstart-browser-desktop.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
    await clickGuide('[data-quickstart-category=Garden] summary'); // NEW
    assert.equal(await run("document.querySelectorAll('[data-quickstart-category][open]').length"), 1); // NEW
    await clickGuide('[data-quickstart-category=Tools] summary'); // NEW
    await clickGuide('[data-quickstart-topic=equipment]'); // NEW
    assert.equal(await run('contextBlurs'), 0); assert.equal(await run('contextDraft.value'), 'Native unsaved text'); // NEW
    assert.equal(await run('JSON.stringify(graph.__trellisQuickstart.getState().preferences.learning)'), guideProgress); // NEW
    assert.equal(await run("document.querySelector('.trellis-quickstart-card').textContent.match(/Step \\d+ of \\d+/)[0]"), guideStep); // NEW
    await clickGuide('[data-quickstart-focus="button:Browse help"]'); // NEW
    await run("window.categoryKeys=[];const summary=document.querySelector('[data-quickstart-category=Garden] summary');for(const type of ['keydown','keyup','click'])summary.addEventListener(type,event=>categoryKeys.push({type,key:event.key,canceled:event.defaultPrevented}));summary.focus();void 0"); // NEW
    await run('graph.__trellisQuickstart.refresh()'); await settle(); // NEW
    assert.equal(await run("document.activeElement.matches('[data-quickstart-category=Garden] summary')"), true); // NEW
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' }); win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' }); await settle(); // NEW: include the native keypress that activates a summary on Enter.
    assert.equal(await run("document.querySelector('[data-quickstart-category=Garden]').open"), true, JSON.stringify(await run('categoryKeys'))); // NEW
    await clickGuide('[data-quickstart-category=Projects] summary'); // NEW
    win.setSize(460, 360); await settle(); // CHANGE: force scrolling with the smaller pruned topic list.
    const browserBox = await run("(()=>{const card=document.querySelector('.trellis-quickstart-card'),box=card.getBoundingClientRect(),list=card.querySelector('.trellis-quickstart-topics');return {x:box.x,right:box.right,bottom:box.bottom,width:innerWidth,height:innerHeight,overflow:card.scrollWidth>card.clientWidth+1,scrolls:list.scrollHeight>list.clientHeight}})()"); // NEW
    assert.ok(browserBox.x >= 8 && browserBox.right <= browserBox.width - 8 && browserBox.bottom <= browserBox.height - 8 && !browserBox.overflow, JSON.stringify(browserBox)); // NEW
    assert.equal(browserBox.scrolls, true); // NEW
    await run("window.browserList=document.querySelector('.trellis-quickstart-topics');browserList.scrollTop=60;graph.__trellisQuickstart.refresh();void 0"); await settle(); // NEW
    assert.equal(await run('browserList===document.querySelector(".trellis-quickstart-topics")&&browserList.scrollTop===60'), true); // NEW
    fs.writeFileSync(path.join(output, 'quickstart-browser-narrow.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
    await clickGuide('[data-quickstart-focus="button:Back to current step"]'); // NEW
    win.setSize(460, 760); await settle();
    const narrow = await run('snapshot()'); assert.ok(narrow.x >= 8 && narrow.right <= narrow.width - 8, JSON.stringify(narrow));
    fs.writeFileSync(path.join(output, 'contextual-quickstart-narrow.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG());
    await run('graph.__trellisQuickstart.close();contextHost.remove();ui.dialog=null;graph.__trellisQuickstart.setPreferences({automatic:true});graph.__trellisQuickstart.show()'); await settle();
    win.setSize(1100, 850); await settle(); // NEW
    for (const name of ['Trellis_Allocation_Core.js', 'Trellis_Seeds_Core.js']) await run(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins', name), 'utf8')); // NEW
    await run(fs.readFileSync(path.join(webapp, 'js/trellis-reference-core.js'), 'utf8')); // NEW
    await run(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Trellis_Inventories.js'), 'utf8')); // CHANGE: preserve the production core-before-editor dependency order.
    await run('TrellisInventories.openExchange({})'); await settle();
    await run("graph.__trellisQuickstart.open()"); await settle();
    assert.equal(await run('graph.__trellisQuickstart.getState().section'), 'exchange-overview'); // NEW
    await run(`(()=>{const dialog=document.querySelector('.trellis-exchange-workspace'),card=graph.__trellisQuickstart.getCompanion(dialog),nodes=[...card.querySelectorAll('button,input,select,textarea,[tabindex]')].filter(node=>!node.disabled&&node.offsetParent!==null);nodes.at(-1).focus();})()`); // NEW
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' }); await settle();
    assert.equal(await run("document.querySelector('.trellis-exchange-workspace').contains(document.activeElement)"), true); // NEW
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab', modifiers: ['shift'] }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab', modifiers: ['shift'] }); await settle();
    assert.equal(await run("document.querySelector('.trellis-quickstart-card').contains(document.activeElement)"), true); // NEW
    fs.writeFileSync(path.join(output, 'contextual-exchange-shell.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
    await run("[...document.querySelectorAll('.trellis-exchange-workspace button')].find(node=>node.textContent==='Back to garden').click();graph.__trellisQuickstart.close();graph.__trellisQuickstart.show()"); await settle(); // NEW
    assert.equal(await run('graph.__trellisQuickstart.getState().section'), null); assert.equal((await run('snapshot()')).xml, before.xml);
    console.log('Contextual guidance: native inventory groups'); // NEW
    await run(`(async () => { // NEW
        window.inventoryWrites=0; window.confirm=()=>true; // NEW
        const reference=TrellisReferenceCore.capture({schema:{Plants:{columns:[{name:'plant_id',type:'INTEGER',pk:1},{name:'plant_name',type:'TEXT',pk:0}],pk:['plant_id'],foreignKeys:[]}},tables:{Plants:[{plant_id:1,plant_name:'Tomato'}]}}); // NEW
        const cropRef=Object.keys(reference.bindings)[0], binding=graph.__trellisQuickstart.capture(); window.nativeInventory={diagramId:binding.diagramId,pageId:binding.pageId,gardenId:garden.id,name:'Native garden'}; // CHANGE: inventory authority uses the same document binding as authenticated preferences.
        graph.__trellisUsers.getManagementSummary=()=>({complete:true,admin:false,scopes:[],ownedGardens:[{key:'native-garden',id:garden.id,pageId:'page',label:'Native garden'}]}); // NEW
        window.trellisInventories={list:async()=>({gardens:[nativeInventory]}),read:async()=>({garden:nativeInventory,seeds:TrellisSeedsCore.normalize({version:1,initialized:true,items:[{cropRef,seeds:100}]}),plans:{},references:reference,canEdit:true}),saveSeeds:async()=>{inventoryWrites++}}; // NEW
        window.dispatchEvent(new Event('trellisUsersStoreChanged')); await TrellisInventories.openSeeds({gardenRef:nativeInventory}); await new Promise(resolve=>setTimeout(resolve,250)); // CHANGE: authority arrives through the native status contract.
    })()`); await settle(); // CHANGE
    await run(`window.stockDraft=document.querySelector('[data-seed-recovery-field=quantity]');stockDraft.focus();stockDraft.value='125';stockDraft.dispatchEvent(new Event('input',{bubbles:true}));window.stockBlurs=0;stockDraft.addEventListener('blur',()=>stockBlurs++);void 0`); // NEW
    const clickNative = async selector => { // NEW
        const point = await run(`(()=>{const node=${selector};node.scrollIntoView({block:'nearest'});const r=node.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),hit:node.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))}})()`); // NEW
        assert.equal(point.hit, true, selector); mouse('mouseDown', point.x, point.y); mouse('mouseUp', point.x, point.y); await settle(); // NEW
    }; // NEW
    await run("graph.__trellisQuickstart.open()"); // NEW
    await clickNative("[...document.querySelectorAll('.trellis-quickstart-card button')].find(node=>node.textContent==='Next')"); // NEW
    assert.equal(await run("stockDraft.classList.contains('trellis-quickstart-target')"), true, await run("document.querySelector('.trellis-quickstart-card').textContent")); // CHANGE
    assert.equal(await run("document.querySelector('[data-seed-recovery-field=unit]').classList.contains('trellis-quickstart-target')"), true); // NEW
    assert.equal(await run('stockBlurs'), 0); assert.equal(await run('stockDraft.value'), '125'); assert.equal(await run('inventoryWrites'), 0); // NEW
    fs.writeFileSync(path.join(output, 'contextual-inventory-groups.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
    await run("[...document.querySelectorAll('[data-quickstart-section=inventory] button')].find(node=>node.textContent==='Close').click();graph.__trellisQuickstart.close();graph.__trellisQuickstart.show();window.nativeToolActions={};ui.actions.addAction=(name,funct)=>nativeToolActions[name]={funct};ui.showDialog=(root)=>{const frame=document.createElement('section');frame.setAttribute('role','dialog');frame.style.cssText='position:fixed;left:16px;top:90px;width:500px;max-width:calc(100vw - 32px);background:white;z-index:2000000000';frame.append(root);document.body.append(frame);ui.dialog={container:frame}};ui.hideDialog=()=>{ui.dialog?.container.remove();ui.dialog=null};window.keyWrites=0;window.trellisApiKeys={status:async()=>({username:'Native test',sessionToken:'fixture',providers:{openai:'missing',fdc:'missing'}}),save:async()=>{keyWrites++},remove:async()=>{keyWrites++}};void 0"); // NEW
    console.log('Contextual guidance: native API-key groups'); // NEW
    await run(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Trellis_API_Keys.js'), 'utf8')); await run('nativeToolActions.trellisApiKeys.funct()'); await settle(); // NEW
    await run("window.keyDraft=document.querySelector('[data-quickstart-controls~=keys-value]');keyDraft.value='Unsaved fixture key';keyDraft.dispatchEvent(new Event('input',{bubbles:true}));keyDraft.focus();void 0"); // NEW
    assert.equal(await run("document.querySelector('[data-quickstart-section=api-keys] [data-trellis-quickstart-help]')===null"), true); // CHANGE: this simple editor retains inline scope information without a guide.
    assert.equal(await run("document.activeElement===keyDraft"), true); assert.equal(await run('keyDraft.value'), 'Unsaved fixture key'); assert.equal(await run('keyWrites'), 0); // CHANGE
    win.setSize(460, 760); await settle(); assert.equal(await run('keyDraft.getBoundingClientRect().right <= innerWidth - 8'), true); // CHANGE
    fs.writeFileSync(path.join(output, 'contextual-api-key-inline-narrow.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // CHANGE
    assert.equal(await run('mxUtils.getXml(new mxCodec().encode(graph.model))'), before.xml); assert.deepEqual(await run('graph.getSelectionCells().map(cell=>cell.id)'), before.selection); // CHANGE
    assert.deepEqual(await run('errors'), []);
}

/** Reproduce contextual dismissal through the real Modules overlay and native canvas/keyboard input. */ // NEW
async function verifyOwnerLifecycle(win, run, settle, mouse) { // NEW
    await run('graph.__trellisQuickstart.close();graph.getCompositeParent=cell=>cell;void 0'); // NEW
    await run(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Modules_Standalone.js'), 'utf8')); await settle(); // NEW
    for (const dismissal of ['canvas toggle', 'Escape']) { // NEW
        console.log('Contextual owner lifecycle: ' + dismissal); // NEW
        mouse('mouseDown', 180, 450); mouse('mouseUp', 180, 450); await settle(); // NEW
        assert.equal(await run("getComputedStyle(document.querySelector('.trellis-root-module-overlay')).display"), 'flex'); // NEW
        assert.equal(await run("!!document.querySelector('.trellis-quickstart-card')"), false, 'reopening the overlay must not reopen help'); // NEW
        const before = await run('({xml:mxUtils.getXml(new mxCodec().encode(graph.model)),selection:graph.getSelectionCells().map(cell=>cell.id)})'); // NEW
        assert.equal(await run("document.querySelector('.trellis-root-module-overlay [data-trellis-quickstart-help]')===null"), true); // NEW: regular module creation has no standalone guide.
        await run("TrellisQuickstartCatalog.bindSurface(document.querySelector('.trellis-root-module-overlay'),'equipment');void 0"); await settle(); // CHANGE: reuse the real native dismissal owner to exercise a retained topic.
        await run("graph.__trellisQuickstart.open()"); await settle(); // CHANGE
        assert.equal(await run('graph.__trellisQuickstart.getState().section'), 'equipment'); // NEW
        await run(` // NEW
            window.closedOwnerMeasurements=0; // NEW
            const overlay=document.querySelector('.trellis-root-module-overlay'),measure=overlay.getBoundingClientRect.bind(overlay); // NEW
            overlay.getBoundingClientRect=()=>{if(getComputedStyle(overlay).display==='none')closedOwnerMeasurements++;return measure()};void 0; // NEW
        `); // NEW
        if (dismissal === 'Escape') { // NEW
            win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); // NEW
        } else { mouse('mouseDown', 80, 700); mouse('mouseUp', 80, 700); } // NEW
        await settle(); // NEW
        assert.equal(await run("getComputedStyle(document.querySelector('.trellis-root-module-overlay')).display"), 'none');
        await run("TrellisQuickstartCatalog.bindSurface(document.querySelector('.trellis-root-module-overlay'),'module');void 0"); await settle(); // NEW: restore the retired native topic before reopening. // NEW
        assert.equal(await run("!!document.querySelector('.trellis-quickstart-card')"), false); assert.equal(await run('closedOwnerMeasurements'), 0); // NEW
        assert.equal(await run('graph.__trellisQuickstart.getState().active'), false); // NEW
        const after = await run('({xml:mxUtils.getXml(new mxCodec().encode(graph.model)),selection:graph.getSelectionCells().map(cell=>cell.id)})'); assert.deepEqual(after, before); // NEW
    } // NEW
    assert.deepEqual(await run('errors'), []); console.log('Native contextual owner lifecycle checks passed'); // NEW
} // NEW

/** Exercise real shared handles created after Quickstart, including occupied-bed move units. */ // NEW
async function verifyWorkspaceHandleLayering(win, run, settle, mouse) { // NEW
    win.setSize(1100, 850); await settle(); // NEW
    await run('graph.isSpecialColor=()=>false;graph.getCompositeParent=cell=>cell;graph.setGridEnabled(false);void 0'); // NEW: supply draw.io shell helpers and measure native movement without grid snapping.
    for (const name of ['Bed_Succession_Navigator.js', 'Deep_Click_Through.js']) { // NEW
        await run(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins', name), 'utf8')); // NEW
    } // NEW
    await run(` // NEW
        /** Position the selected cell's real handle over a Quickstart control without restyling it. */ // NEW
        window.alignWorkspaceHandle=point=>{ // NEW
            const policy=graph.__trellisWorkspaceDragPolicy; // NEW
            policy.setHoveredCellForTests(null);policy.refreshHandles(); // NEW
            const handle=graph.container.querySelector('[data-trellis-workspace-drag-handle="1"]'),box=handle.getBoundingClientRect(); // NEW
            graph.moveCells(policy.getHandleDragCellsForTests(workspaceCell),point.x-(box.left+box.width/2),point.y-(box.top+box.height/2)); // NEW
            graph.view.validate();policy.refreshHandles(); // NEW
            const placed=handle.getBoundingClientRect(); // NEW
            if(point.x<placed.left||point.x>=placed.right||point.y<placed.top||point.y>=placed.bottom)throw new Error('Workspace handle must overlap the Quickstart control'); // NEW
        }; // NEW
        void 0; // NEW
    `); // NEW
    for (const kind of ['module', 'occupied bed']) { // NEW
        console.log('Quickstart native stage: overlapping ' + kind + ' handle'); // NEW
        await run(` // NEW
            if(${JSON.stringify(kind)}==='occupied bed'){ // NEW
                const gardenGeometry=garden.geometry.clone();gardenGeometry.width=800;gardenGeometry.height=700;graph.model.setGeometry(garden,gardenGeometry); // NEW: leave room to align the occupied bed without parent-boundary clamping.
                const bedValue=mxUtils.createXmlDocument().createElement('object');bedValue.setAttribute('garden_bed','1'); // NEW
                window.bed=graph.insertVertex(garden,'layer-bed',bedValue,40,40,120,100); // NEW
                const cropValue=mxUtils.createXmlDocument().createElement('object');cropValue.setAttribute('tiler_group','1'); // NEW
                window.crop=graph.insertVertex(garden,'layer-crop',cropValue,55,55,60,50); // NEW
            } // NEW
            window.workspaceCell=${kind === 'module' ? 'garden' : 'bed'}; // NEW
            graph.__trellisWorkspaceDragPolicy.setHoveredCellForTests(null);graph.setSelectionCell(workspaceCell); // NEW
            graph.view.validate();graph.__trellisWorkspaceDragPolicy.refreshHandles(); // NEW
            void 0; // NEW
        `); await settle(); // NEW
        if (kind === 'occupied bed') { // NEW
            assert.deepEqual(await run('graph.__trellisBedSuccessionNavigator.resolveOccupiedBedMoveUnit(bed).cells.map(cell=>cell.id)'), ['layer-bed', 'layer-crop']); // NEW
        } // NEW
        const collapse = await run(`(()=>{const box=document.querySelector('[aria-controls=trellis-quickstart-body]').getBoundingClientRect();return {x:Math.round(box.left+box.width/2),y:Math.round(box.top+box.height/2)}})()`); // NEW
        await run(`alignWorkspaceHandle(${JSON.stringify(collapse)});void 0`); await settle(); // NEW
        const clickBefore = await run('snapshot()'); // NEW
        assert.equal(await run(`document.elementFromPoint(${collapse.x},${collapse.y})===document.querySelector('[aria-controls=trellis-quickstart-body]')`), true, kind + ': Quickstart button must cover the handle'); // NEW
        for (const collapsed of [true, false]) { // NEW
            mouse('mouseDown', collapse.x, collapse.y);mouse('mouseUp', collapse.x, collapse.y);await settle(); // NEW
            assert.equal(await run('graph.__trellisQuickstart.getState().preferences.collapsed'), collapsed); // NEW
            const clicked = await run('snapshot()'); // NEW
            assert.equal(clicked.xml, clickBefore.xml, kind + ': Quickstart clicks must preserve graph contents'); // NEW
            assert.deepEqual(clicked.selection, clickBefore.selection); // NEW
        } // NEW
        const grip = (await run('snapshot()')).grip; // NEW
        await run(`alignWorkspaceHandle(${JSON.stringify(grip)});void 0`); await settle(); // NEW
        const dragBefore = await run('snapshot()'); // NEW
        const originalHandle = await run(` // NEW
            window.originalWorkspaceHandle=graph.container.querySelector('[data-trellis-workspace-drag-handle="1"]'); // NEW
            getComputedStyle(originalWorkspaceHandle).zIndex; // NEW
        `); // NEW
        assert.equal(originalHandle, '10020'); // NEW
        await run('graph.clearSelection();graph.__trellisWorkspaceDragPolicy.refreshHandles();graph.setSelectionCell(workspaceCell);graph.__trellisWorkspaceDragPolicy.refreshHandles();void 0'); await settle(); // NEW
        assert.equal(await run('originalWorkspaceHandle.isConnected'), false, kind + ': selection must recreate the handle'); // NEW
        assert.equal(await run(`document.elementFromPoint(${grip.x},${grip.y})===document.querySelector('[data-trellis-quickstart-drag-handle]')`), true, kind + ': recreated handle must stay below Quickstart'); // NEW
        mouse('mouseDown', grip.x, grip.y);await settle(); // NEW
        mouse('mouseMove', grip.x + 60, grip.y + 45);await settle(); // NEW
        mouse('mouseUp', grip.x + 60, grip.y + 45);await settle(); // NEW
        const dragged = await run('snapshot()'); // NEW
        assert.equal(dragged.x, dragBefore.x + 60);assert.equal(dragged.y, dragBefore.y + 45); // NEW
        assert.equal(dragged.xml, dragBefore.xml, kind + ': Quickstart dragging must preserve graph contents'); // NEW
        assert.deepEqual(dragged.selection, dragBefore.selection); // NEW
        assert.equal(await run(`document.elementFromPoint(${grip.x},${grip.y}).closest('[data-trellis-workspace-drag-handle="1"]')===graph.container.querySelector('[data-trellis-workspace-drag-handle="1"]')`), true, kind + ': uncovered handle must receive native input'); // NEW
        const moveBefore = await run('graph.__trellisWorkspaceDragPolicy.getHandleDragCellsForTests(workspaceCell).map(cell=>({id:cell.id,x:cell.geometry.x,y:cell.geometry.y}))'); // NEW
        mouse('mouseDown', grip.x, grip.y);await settle(); // NEW
        mouse('mouseMove', grip.x - 30, grip.y + 20);await settle(); // NEW
        mouse('mouseUp', grip.x - 30, grip.y + 20);await settle(); // NEW
        const moveAfter = await run('graph.__trellisWorkspaceDragPolicy.getHandleDragCellsForTests(workspaceCell).map(cell=>({id:cell.id,x:cell.geometry.x,y:cell.geometry.y}))'); // NEW
        assert.deepEqual(moveAfter, moveBefore.map(cell=>({id:cell.id,x:cell.x-30,y:cell.y+20})), kind + ': uncovered handle must move its complete unit'); // NEW
        assert.equal(await run('!!graph.__trellisWorkspaceHandleDragActive'), false); // NEW
    } // NEW
    assert.deepEqual(await run('errors'), []); // NEW
} // NEW

/** Send native input to the existing control while an observed change refreshes the guide. */ // NEW
async function verifyRefreshInput(win, run, mouse) { // CHANGE
    const settleTimers = () => run('new Promise(resolve=>setTimeout(resolve,75))'); // NEW: an open native popup can pause animation frames.
    const input = async (keyCode, modifiers = []) => { // CHANGE
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); // CHANGE
        win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); // CHANGE
        await settleTimers(); // CHANGE
    }; // NEW
    const refresh = "graph.container.style.opacity=graph.container.style.opacity==='0.99'?'1':'0.99'"; // NEW
    const control = key => JSON.stringify('.trellis-quickstart-card [data-quickstart-focus="' + key + '"]'); // NEW
    async function press(key) { // NEW
        const point = await run(`(()=>{ // NEW
            window.pressedControl=document.querySelector(${control(key)}); // NEW
            pressedControl.scrollIntoView({block:'nearest'}); // NEW: compact walkthrough rows can be below the fold after expanding details.
            const box=pressedControl.getBoundingClientRect(),x=Math.round(box.left+box.width/2),y=Math.round(box.top+box.height/2); // NEW
            return {x,y,hit:document.elementFromPoint(x,y)?.closest('button,select')===pressedControl}; // NEW
        })()`); // NEW
        assert.equal(point.hit, true, key + ' must receive the press'); // NEW
        mouse('mouseDown', point.x, point.y); await settleTimers(); // CHANGE
        return point; // NEW
    } // NEW
    async function clickThroughRefresh(key, mutation = refresh) { // NEW
        const { x, y } = await press(key); // NEW
        await run("window.nativeClicks=0;pressedControl.addEventListener('click',event=>{if(event.isTrusted)nativeClicks++;},{once:true});" + mutation + ';void 0'); await settleTimers(); // CHANGE
        const release = await run(`({connected:pressedControl.isConnected,hit:document.elementFromPoint(${x},${y})?.closest('button,select')===pressedControl})`); // NEW
        mouse('mouseUp', x, y); await settleTimers(); // CHANGE
        const clicks = await run('nativeClicks'); // NEW
        assert.deepEqual({ ...release, clicks }, { connected: true, hit: true, clicks: 1 }, key + ' must receive the original click through refresh'); // CHANGE
    } // NEW
    async function selectThroughRefresh(label) { // CHANGE
        console.log('Quickstart native dropdown: ' + label); // NEW
        const { x, y } = await press('select:' + label); // NEW
        mouse('mouseUp', x, y); await settleTimers(); // CHANGE
        assert.equal(await run("document.activeElement===pressedControl&&pressedControl.matches(':open')"), true, label + ' opens from native input'); // CHANGE
        await run("window.originalOption=pressedControl.options[1];window.selectionChanges=0;pressedControl.addEventListener('change',()=>selectionChanges++);" + refresh + ';void 0'); // NEW
        await settleTimers(); // CHANGE
        assert.equal(await run("pressedControl.isConnected&&document.activeElement===pressedControl&&pressedControl.options[1]===originalOption&&pressedControl.matches(':open')"), true, label + ' must keep its native popup open through refresh'); // CHANGE
        await input('Down'); await input('Enter'); // NEW
        assert.equal(await run("selectionChanges===1&&!pressedControl.matches(':open')"), true, label + ' commits one item from its open popup'); // CHANGE
        await input('Down', ['alt']); // CHANGE: open the native picker with the Windows keyboard shortcut.
        assert.equal(await run("pressedControl.matches(':open')"), true, label + ' opens from the keyboard'); // NEW
        await input('Escape'); // NEW
        assert.equal(await run("selectionChanges===1&&!pressedControl.matches(':open')"), true, label + ' Escape closes the popup without another change'); // CHANGE
    } // NEW
    async function collapseAndExpand() { // NEW
        for (const collapsed of [true, false]) { // NEW
            await clickThroughRefresh('button:Collapse'); // NEW: Expand uses the same header button.
            assert.equal(await run('graph.__trellisQuickstart.getState().preferences.collapsed'), collapsed); // NEW
        } // NEW
    } // NEW
    async function closeGuide() { // NEW
        await clickThroughRefresh('button:Close'); // NEW
        assert.equal(await run("document.querySelector('.trellis-quickstart-card')===null"), true); // NEW
    } // NEW

    const before = await run('snapshot()'); // NEW
    console.log('Quickstart native refresh: startup offer'); // NEW
    await collapseAndExpand(); // NEW
    await closeGuide(); // NEW
    await run("ui.editor.fireEvent(new mxEventObject('fileLoaded'))"); await settleTimers(); // NEW
    await clickThroughRefresh('button:Start / Resume'); // NEW
    assert.equal(await run('graph.__trellisQuickstart.getState().active'), true); // NEW
    await run("document.querySelector('[data-quickstart-disclosure=walkthrough-details]').open=true;void 0"); await settleTimers(); // NEW
    await selectThroughRefresh('Journey'); // CHANGE
    assert.equal(await run('graph.__trellisQuickstart.getState().preferences.journey'), 'invitee'); // NEW
    await input('Up'); // NEW
    assert.equal(await run('graph.__trellisQuickstart.getState().preferences.journey'), 'creator'); // NEW
    console.log('Quickstart native refresh: canvas actions'); // NEW
    await clickThroughRefresh('plan'); // NEW
    assert.equal(await run('graph.__trellisQuickstart.getState().progress.stage'), 'plan'); // NEW
    await collapseAndExpand(); // CHANGE
    await closeGuide(); // NEW
    await run('graph.__trellisQuickstart.show()'); await settleTimers(); // NEW
    await run("document.querySelector('[data-quickstart-disclosure=walkthrough-details]').open=true;void 0"); await settleTimers(); // NEW
    await clickThroughRefresh('plan'); // NEW: resuming returns to the first unfinished stage.
    await run(` // NEW
        window.planDialog=document.createElement('section');planDialog.dataset.quickstartSurface='plan'; // NEW
        planDialog.style.cssText='position:fixed;left:350px;top:70px;width:360px;height:450px;z-index:2000000000;background:white'; // NEW
        graph.__trellisQuickstart.getState().preferences.workflowPositions.plan={x:-334,y:16}; // NEW
        document.body.appendChild(planDialog);ui.dialog={container:planDialog};void 0; // NEW
    `); await settleTimers(); // CHANGE
    await selectThroughRefresh('Planning for'); // CHANGE
    assert.equal(await run('graph.__trellisQuickstart.getState().progress.demand'), 'sales'); // NEW
    await clickThroughRefresh('button:Next', "planDialog.dataset.quickstartCrop='new-crop'"); // NEW
    assert.equal(await run('graph.__trellisQuickstart.getState().progress.positions.planGroup'), 'growing'); // NEW
    await collapseAndExpand(); // CHANGE
    const after = await run('snapshot()'); // NEW
    assert.equal(after.xml, before.xml); assert.deepEqual(after.selection, before.selection); // NEW
    await closeGuide(); // CHANGE
    assert.deepEqual(await run('errors'), []); // NEW
} // NEW


/** Trusted input checks task navigation and focus in the real Chromium companion. */ // NEW
async function verifyFieldGroups(win, run, settle, mouse) { // NEW
    async function clickGuide(label) { // NEW
        await settle(); // CHANGE: measure after body reconciliation and placement.
        const point = await run("(() => { const node = [...document.querySelectorAll('.trellis-quickstart-card button')].find(node => node.textContent === " + JSON.stringify(label) + "); node.scrollIntoView({block:'nearest'}); const box = node.getBoundingClientRect(); return {x:Math.round(box.left+box.width/2),y:Math.round(box.top+box.height/2)}; })()"); // NEW
        mouse('mouseDown', point.x, point.y); mouse('mouseUp', point.x, point.y); await settle(); // NEW
    }
    const scenarios = [ // NEW
        { stage: 'irrigation', surface: 'irrigation', form: 'source-create', fields: ['source-label', 'source-connector', 'source-size', 'source-flow', 'source-pressure', 'source-commit'], first: 'source-label', second: 'source-flow' }, // NEW
        { stage: 'people', surface: 'share', form: 'share-invite', fields: ['share-create', 'share-role', 'share-coordination', 'share-areas', 'share-submit'], first: 'share-create', second: 'share-role' }, // NEW
        { stage: 'community', surface: 'projects', form: 'community-create', fields: ['community-name', 'community-description', 'community-garden', 'community-gardenDescription', 'community-submit'], first: 'community-name', second: 'community-garden' }, // NEW
        { stage: 'access', surface: 'projects', form: 'join-request', fields: ['join-details', 'join-name', 'join-sender', 'join-request'], first: 'join-name', second: 'join-sender' } // NEW
    ]; // NEW
    const before = await run('snapshot()'); // NEW
    for (const scenario of scenarios) { // NEW
        console.log('Native field groups: ' + scenario.form); // CHANGE
        await run('window.groupScenario = ' + JSON.stringify(scenario)); // NEW
        await run([
            '(() => {',
            'const api = graph.__trellisQuickstart; api.close(); api.getState().preferences.learning = {}; api.show();', // CHANGE: each viewport scenario starts a fresh lesson.
            "api.getState().preferences.journey = groupScenario.stage === 'access' ? 'invitee' : 'creator';",
            'api.getState().progress.stage = groupScenario.stage;',
            "delete api.getState().progress.positions[groupScenario.form + 'Group'];", // NEW
            "if (groupScenario.stage === 'access') api.beginProjectJoin('grouped-invite.drawio', 'native-group');",
            "window.groupHost = document.createElement('section'); groupHost.dataset.quickstartSurface = groupScenario.surface;",
            "groupHost.style.cssText = 'position:fixed;left:20px;top:20px;width:min(380px,calc(100vw - 40px));max-height:70vh;overflow:auto;z-index:2000000000;background:white;padding:12px';",
            "const form = document.createElement('form'); form.dataset.quickstartForm = groupScenario.form;",
            "if (groupScenario.stage === 'access') form.dataset.quickstartJoin = 'request';",
            'for (const key of groupScenario.fields) {',
            "const label = document.createElement('label'); label.style.display = 'block'; label.textContent = key;",
            "const input = document.createElement('input'); input.dataset.trellisQuickstart = key; input.setAttribute('aria-label',key);",
            "if (key === 'community-garden') input.value = api.capture().diagramId;",
            'label.append(input); form.append(label);',
            '}',
            'groupHost.append(form); document.body.append(groupHost); ui.dialog = {container:groupHost}; api.refresh();',
            '})()'
        ].join('\n')); // NEW
        await settle(); // NEW
        const first = JSON.stringify('[data-trellis-quickstart="' + scenario.first + '"]'); // NEW
        const second = JSON.stringify('[data-trellis-quickstart="' + scenario.second + '"]'); // NEW
        assert.equal(await run('document.querySelector(' + first + ').classList.contains("trellis-quickstart-target")'), true, scenario.form + ': ' + await run("document.querySelector('.trellis-quickstart-card').textContent")); // NEW
        await clickGuide('Next'); // NEW
        for (let attempt = 0; attempt < 20 && !await run('document.querySelector(' + second + ').classList.contains("trellis-quickstart-target")'); attempt++) await settle(); // CHANGE: wait for the coalesced native render before measuring highlights.
        if (!await run('document.querySelector(' + second + ').classList.contains("trellis-quickstart-target")')) { // CHANGE
            fs.writeFileSync(path.join(__dirname, '../../.test-artifacts/quickstart-narrow-failure.png'), (await win.webContents.capturePage()).toPNG()); // CHANGE
            console.log('Narrow guide state', await run("({text:document.querySelector('.trellis-quickstart-card').textContent,learning:graph.__trellisQuickstart.getState().preferences.learning})")); // CHANGE
        } // CHANGE
        assert.equal(await run('document.querySelector(' + second + ').classList.contains("trellis-quickstart-target")'), true); // NEW
        const point = await run("(() => {const node=document.querySelector(" + second + ");node.scrollIntoView({block:'nearest'});const box=node.getBoundingClientRect();return {x:Math.round(box.left+box.width/2),y:Math.round(box.top+box.height/2)};})()"); // NEW
        mouse('mouseDown', point.x, point.y); mouse('mouseUp', point.x, point.y); // NEW
        win.webContents.sendInputEvent({type:'keyDown',keyCode:'End'}); win.webContents.sendInputEvent({type:'keyUp',keyCode:'End'}); // NEW
        win.webContents.insertText(' kept'); await settle(); // NEW
        assert.equal(await run('document.activeElement.dataset.trellisQuickstart'), scenario.second); // NEW
        const retained = await run('document.activeElement.value'); // NEW
        await clickGuide('Back'); await clickGuide('Next'); // NEW
        assert.equal(await run('document.querySelector(' + second + ').value'), retained); // NEW
        await run('groupHost.remove();ui.dialog=null;graph.__trellisQuickstart.close()'); // NEW
    }
    await run('graph.__trellisQuickstart.show()'); await settle(); // NEW
    const after = await run('snapshot()'); assert.equal(after.xml, before.xml); assert.deepEqual(after.selection, before.selection); // NEW
    assert.deepEqual(await run('errors'), []); // NEW
} // NEW

/** Use trusted mouse input and let each real Quickstart recording finish before the next action. */ // NEW
async function verifyNarration(run, mouse, mediaDecisions) { // NEW
    await run(observeNarrationScript); // NEW
    async function click(key) { // NEW
        const point = await run(`(() => { // NEW
            const node = document.querySelector(${JSON.stringify('.trellis-quickstart-card [data-quickstart-focus="' + key + '"]')}); // NEW
            node.scrollIntoView({block:'nearest'}); // NEW
            const box = node.getBoundingClientRect(), x = Math.round(box.left + box.width / 2), y = Math.round(box.top + box.height / 2); // NEW
            return {x, y, hit: node.contains(document.elementFromPoint(x,y))}; // NEW
        })()`); // NEW
        assert.equal(point.hit, true, key + ' is reachable by native input'); // NEW
        mouse('mouseDown', point.x, point.y); mouse('mouseUp', point.x, point.y); // NEW
    } // NEW
    async function completed(index, key, count = 1) { // CHANGE: one guidance action may read several exact-text recordings in sequence.
        await click(key); // NEW
        const result = await run(`new Promise(resolve => { // NEW
            const deadline = performance.now() + 40000; // NEW
            const check = () => { // NEW
                if (narrationProbe.clips[${index + count - 1}]?.status === 'ended' || narrationProbe.spoken.length || performance.now() >= deadline) resolve(narrationProbe); // CHANGE
                else setTimeout(check, 50); // NEW
            }; // NEW
            check(); // NEW
        })`); // NEW
        console.log('Quickstart playback:', key, JSON.stringify(result)); // NEW
        assert.deepEqual(result.spoken, [], key + ' must use the recorded voice'); // NEW
        assert.equal(result.clips.length, index + count, key + ' plays only its authored recordings'); // CHANGE
        for (const clip of result.clips.slice(index)) { assert.equal(clip.status, 'ended', JSON.stringify(result)); assert.ok(clip.time > 0, JSON.stringify(result)); } // CHANGE
        return result.clips[index].src; // NEW
    } // NEW

    const firstFile = await run("TrellisNarrationRecordings.clips.find(clip=>clip.text===document.querySelector('.trellis-quickstart-card [aria-live=polite]').textContent)?.file"); // CHANGE
    assert.ok(firstFile, await run("document.querySelector('.trellis-quickstart-card [aria-live=polite]').textContent")); // NEW
    await run("document.querySelector('[data-quickstart-disclosure=more-options]').open=true;document.querySelector('[data-quickstart-disclosure=walkthrough-details]').open=true;void 0"); // NEW
    const first = await completed(0, 'read-aloud'); // NEW
    assert.ok(first.endsWith('/' + firstFile), first); // CHANGE
    assert.equal(await completed(1, 'button:Read again'), first); // NEW
    await run("(()=>{const control=document.createElement('button');control.dataset.trellisQuickstart='plan';document.body.appendChild(control)})()"); // NEW: expose the Plan action without a recovery sentence.
    const next = await completed(2, 'plan', 2); // CHANGE: the annual example follows the planning action.
    assert.equal(await run("narrationProbe.clips[3].src.endsWith('/'+TrellisNarrationRecordings.clips.find(clip=>clip.text===TrellisNarrationCatalog.text('annual-example')).file)"), true); // NEW
    assert.notEqual(next, first); // NEW
    assert.ok([first, next].every(url => mediaDecisions.some(entry => entry.url === url && !entry.cancel))); // NEW

    const expected = await run(`(() => { // NEW
        const text = document.querySelector('.trellis-quickstart-card [aria-live="polite"]').textContent; // NEW
        TrellisNarrationRecordings.clips.find(clip => clip.text === text).file = 'clip-999999999.mp3'; // NEW: the fixture intentionally references an absent clip.
        return text; // NEW
    })()`); // NEW
    await click('button:Read again'); // NEW
    const failure = await run(`new Promise(resolve => { // NEW
        const deadline = performance.now() + 25000; // CHANGE: a successful fallback resumes the annual-example recording.
        const check = () => { // NEW
            if (narrationProbe.spoken.length && narrationProbe.clips[5]?.status === 'ended' || performance.now() >= deadline) setTimeout(() => resolve(narrationProbe), 250); // CHANGE
            else setTimeout(check, 50); // NEW
        }; // NEW
        check(); // NEW
    })`); // NEW
    assert.deepEqual(failure.spoken, [expected], JSON.stringify(failure)); // NEW
    assert.equal(failure.clips.length, 6); // CHANGE
    assert.ok(failure.clips[4].mediaError || failure.clips[4].playError, JSON.stringify(failure)); // CHANGE
    assert.equal(failure.clips[5].status, 'ended'); assert.equal(failure.clips[5].src, (await run('narrationProbe.clips[3].src'))); // NEW: only the failed main instruction uses system speech.
    assert.ok(mediaDecisions.some(entry => entry.url.endsWith('/clip-999999999.mp3') && entry.cancel)); // NEW
    console.log('Native Quickstart narration policy checks passed:', JSON.stringify(failure)); // NEW
} // NEW

app.whenReady().then(async () => { // NEW
    const win = new BrowserWindow({ show: false, width: 1100, height: 850, webPreferences: { sandbox: false, backgroundThrottling: false, offscreen: !process.argv.includes('--refresh-input') && !narrationMode } }); // CHANGE: hidden drag/context fixtures need a live frame clock; native dropdown and media checks retain their window-backed behavior.
    win.webContents.on('console-message', event => { if (event.level === 'error') console.error('Quickstart renderer: ' + event.message); }); // NEW: expose failures in the real workspace plugins.
    const run = async expression => { // CHANGE: bounded contextual probes identify stalled native interactions.
        let timeout; // NEW
        try { return await Promise.race([win.webContents.executeJavaScript('try {\n' + expression + '\n} catch(error) { console.error(error.stack); throw error; }'), new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Native renderer did not settle: ' + expression.slice(0, 180))), process.argv.includes('--contextual-help') ? 20000 : 90000); })]); } // CHANGE
        finally { clearTimeout(timeout); } // NEW
    }; // CHANGE
    const settle = () => run('new Promise(resolve=>setTimeout(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve)),50))'); // NEW
    const mouse = (type, x, y) => win.webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 }); // NEW
    try { // NEW
        const mediaDecisions = []; // CHANGE
        const host = path.join(profile, 'host.html'); // NEW
        fs.writeFileSync(host, '<!doctype html><body style="margin:0"><div id="graph" style="position:absolute;inset:0;overflow:hidden"></div><button data-trellis-quickstart="add-bed" style="position:absolute;right:20px;top:20px">Add Garden Bed</button></body>'); // NEW
        if (narrationMode) await installDesktopRequestPolicy(session.defaultSession.webRequest, { app, codeDir: webapp, fixtureDocument: host, onDecision: (details, decision) => { // NEW
            if (details.resourceType === 'media') mediaDecisions.push({ url: details.url, cancel: !!decision.cancel }); // NEW
        } }); // NEW
        await win.loadURL(pathToFileURL(host).href); // CHANGE
        await run('window.mxLoadResources=false;window.mxLoadStylesheets=false;'); // NEW
        await run(fs.readFileSync(path.join(webapp, 'mxgraph/mxClient.js'), 'utf8')); // NEW
        await run('window.Editor={};' + fs.readFileSync(path.join(webapp, 'js/grapheditor/Editor.js'), 'utf8').match(/Editor\.moveImage = '[^']+';/)[0]); // NEW
        await run(`
            window.graph=new mxGraph(document.getElementById('graph'));
            const value=mxUtils.createXmlDocument().createElement('object');
            for(const [key,val] of Object.entries({garden_module:'1',garden_name:'Native garden',city_id:'1',unit_system:'metric',default_bed_width_cm:'80',default_bed_length_cm:'300'}))value.setAttribute(key,val);
            window.garden=graph.insertVertex(graph.getDefaultParent(),'garden',value,500,100,300,300);graph.setSelectionCell(garden);
            graph.__trellisUsers={getCurrentUser:()=>({id:'native',portableIdentityId:'native'}),isLoggedIn:()=>true,canEditCell:()=>true};
            window.ui=Object.assign(new mxEventSource(),{editor:Object.assign(new mxEventSource(),{graph}),getCurrentFile:()=>({getTitle:()=> 'Native test'}),actions:{addAction:()=>({})},menus:{get:()=>null}});
            window.Draw={loadPlugin:fn=>fn(ui)};window.errors=[];window.addEventListener('error',event=>errors.push(event.message));
            window.snapshot=()=>{const card=document.querySelector('.trellis-quickstart-card'),box=card.getBoundingClientRect(),handle=card.querySelector('[data-trellis-quickstart-drag-handle]').getBoundingClientRect();return {x:box.left,y:box.top,right:box.right,bottom:box.bottom,width:innerWidth,height:innerHeight,grip:{x:Math.round(handle.left+handle.width/2),y:Math.round(handle.top+handle.height/2)},xml:mxUtils.getXml(new mxCodec().encode(graph.model)),selection:graph.getSelectionCells().map(cell=>cell.id),saved:graph.__trellisQuickstart.getState().preferences.position}};
            void 0;
        `); // NEW
        await run('window.TrellisNarrationAssetBase=' + JSON.stringify(pathToFileURL(path.join(webapp, 'audio/narration/')).href)); // NEW
        for (const name of ['js/trellis-popup.js', 'js/trellis-personal-preferences.js', 'js/trellis-quickstart-catalog.js', 'js/trellis-narration-catalog.js', 'audio/narration/manifest.js', 'js/trellis-narration.js']) await run(fs.readFileSync(path.join(webapp, name), 'utf8')); // CHANGE: load the production popup dependency for hint checks.
        await run(require('./fixture-source.cjs').pluginRuntime());
        if (process.argv.includes('--contextual-help')) {
            // Exercise Chromium's real external script loader twice, with one installed graph controller.
            const url = pathToFileURL(path.join(webapp, 'plugins/garden_planner_plugins/Garden_Quickstart.js')).href;
            const loadGuide = () => run(`new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=${JSON.stringify(url)};s.onload=()=>resolve(graph.__trellisQuickstart?.scriptUrl);s.onerror=()=>reject(Error('Quickstart load failed'));document.head.append(s)})`);
            assert.equal(await loadGuide(), url);
            await run('window.originalGuide = graph.__trellisQuickstart; void 0');
            assert.equal(await loadGuide(), url);
            assert.equal(await run('originalGuide === graph.__trellisQuickstart'), true);
            for (const section of ['plan', 'settings', 'irrigation']) {
                await run(`window.probe=document.createElement('section'); probe.dataset.quickstartSurface='${section}';probe.dataset.quickstartGarden=garden.id;probe.innerHTML='<h2>${section}</h2>';document.body.append(probe);void 0`);
                await settle();
                assert.equal(await run('graph.__trellisQuickstart.getState().section'), section);
                assert.equal(await run("!!probe.querySelector('[data-trellis-quickstart-help],button[title^=\"Help with\"]')"), false);
                await run('probe.remove()'); await settle();
            }
        } else await run(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Garden_Quickstart.js'), 'utf8')); // NEW
        await run('window.__surfacePluginLoader=Draw.loadPlugin;Draw.loadPlugin=()=>{};' + fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8') + ';Draw.loadPlugin=window.__surfacePluginLoader;delete window.__surfacePluginLoader;void 0;'); // NEW: exercise shared surfaces during native interaction checks.
        // Present the Settings action so the first prompt is the instruction alone.
        // A missing action appends a separate recorded recovery sentence.
        if (narrationMode) await run("(()=>{const control=document.createElement('button');control.dataset.trellisQuickstart='settings';control.textContent='Garden Settings';document.body.appendChild(control)})()");
        if (!process.argv.includes('--refresh-input') && !process.argv.includes('--dismissal-hint')) await run('graph.__trellisQuickstart.show()'); // CHANGE: input and dismissal checks start on the actual automatic offer.
        await settle(); // CHANGE
        if (process.argv.includes('--dismissal-hint')) { // NEW
            await verifyDismissalHint(win, run, settle, mouse); // NEW
        } else if (process.argv.includes('--owner-lifecycle')) { // CHANGE
            await verifyOwnerLifecycle(win, run, settle, mouse); // NEW
        } else if (process.argv.includes('--contextual-help')) { // CHANGE
            await verifyContextualHelp(win, run, settle, mouse); console.log('Native contextual Quickstart checks passed');
        } else if (narrationMode) { // CHANGE
            try { await verifyNarration(run, mouse, mediaDecisions); } // NEW
            finally { // NEW
                const probe = await run('window.narrationProbe || null'); // NEW
                const output = path.resolve(__dirname, '../../.test-artifacts'); fs.mkdirSync(output, { recursive: true }); // NEW
                fs.writeFileSync(path.join(output, 'quickstart-speech-electron.json'), JSON.stringify({ probe, mediaDecisions }, null, 2)); // NEW
            } // NEW
        } else if (process.argv.includes('--workspace-layering')) { // CHANGE: isolate pointer layering from independent narration and workflow checks.
            await verifyWorkspaceHandleLayering(win, run, settle, mouse); // NEW
            console.log('Native workspace handle layering checks passed'); // NEW
        } else if (process.argv.includes('--field-groups')) { // NEW
            win.setSize(900, 760); await settle(); // NEW
            await verifyFieldGroups(win, run, settle, mouse); // NEW
            win.setSize(460, 760); await settle(); // NEW
            await verifyFieldGroups(win, run, settle, mouse); // NEW
            console.log('Native Quickstart field group checks passed'); // NEW
        } else if (process.argv.includes('--refresh-input')) { // NEW
            win.webContents.focus(); // Native select popups need focused web contents in a hidden window.
            await verifyRefreshInput(win, run, mouse); // CHANGE
            console.log('Native Quickstart refresh input checks passed'); // NEW
        } else { // NEW
        console.log('Quickstart native stage: canvas input'); // CHANGE
        const before = await run('snapshot()'); // NEW
        await run(` // CHANGE: prepend overlapping controls so hit-testing depends on layers rather than DOM order.
            window.layerProbe=document.createElement('button'); // CHANGE
            layerProbe.style.cssText='position:fixed;left:${before.x}px;top:${before.y}px;width:310px;height:80px;z-index:10030'; // CHANGE
            window.probeClicks=0;layerProbe.onclick=()=>probeClicks++;document.body.prepend(layerProbe); // CHANGE
        `); await settle(); // CHANGE
        assert.equal(await run(`document.elementFromPoint(${before.grip.x},${before.grip.y})===layerProbe`), true); // CHANGE
        mouse('mouseDown', before.grip.x, before.grip.y); mouse('mouseUp', before.grip.x, before.grip.y); await settle(); // CHANGE
        assert.equal(await run('probeClicks'), 1); // CHANGE
        await run("layerProbe.style.zIndex='2000000000'"); await settle(); // CHANGE: modal backdrops also cover the floating card.
        assert.equal(await run(`document.elementFromPoint(${before.grip.x},${before.grip.y})===layerProbe`), true); // CHANGE
        await run('layerProbe.remove()'); await settle(); // CHANGE
        mouse('mouseDown', before.grip.x, before.grip.y); await settle(); // NEW
        mouse('mouseMove', before.grip.x + 60, before.grip.y + 45); await run('graph.__trellisQuickstart.refresh()'); await settle(); // NEW
        mouse('mouseUp', before.grip.x + 60, before.grip.y + 45); await settle(); // NEW
        const after = await run('snapshot()'); // NEW
        assert.equal(after.x, before.x + 60); assert.equal(after.y, before.y + 45); // NEW
        assert.equal(after.xml, before.xml); assert.deepEqual(after.selection, before.selection); assert.deepEqual(after.saved, { x: after.x, y: after.y }); // NEW
        await run('graph.__trellisQuickstart.refresh()'); await settle(); assert.equal((await run('snapshot()')).x, after.x); // NEW

        mouse('mouseDown', after.grip.x, after.grip.y); mouse('mouseMove', after.grip.x + 40, after.grip.y + 30); await settle(); // NEW
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await settle(); // NEW
        mouse('mouseUp', after.grip.x + 40, after.grip.y + 30); await settle(); // NEW
        const cancelled = await run('snapshot()'); assert.equal(cancelled.x, after.x); assert.equal(cancelled.y, after.y); // NEW
        await run("document.querySelector('[data-trellis-quickstart-drag-handle]').focus()"); // NEW
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Right' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Right' }); await settle(); // NEW
        assert.equal((await run('snapshot()')).x, after.x + 16); // NEW
        console.log('Quickstart native stage: transformed dialog input'); // CHANGE

        await run(` // CHANGE: use a positioned workflow and a local overlay like Year Planner's pickers.
            window.modal=document.createElement('div');modal.dataset.quickstartSurface='plan'; // CHANGE
            modal.style.cssText='position:fixed;left:320px;top:320px;transform:translate(-50%,-50%);overflow:hidden;width:600px;height:600px;z-index:2000000000;background:white'; // CHANGE
            document.body.appendChild(modal);ui.dialog={container:modal};graph.__trellisQuickstart.refresh(); // CHANGE
        `); await settle(); // CHANGE
        assert.equal(await run("document.querySelector('[data-trellis-quickstart-drag-handle]').hidden"), false); // CHANGE
        const companion = await run('snapshot()'); // CHANGE
        assert.equal(await run("document.querySelector('.trellis-quickstart-card').getBoundingClientRect().width"), 310); assert.ok(Math.abs(companion.x - 16) < 1); assert.ok(Math.abs(companion.height - companion.bottom - 16) < 1); // CHANGE: Year Planner now defaults to viewport bottom left.
        mouse('mouseDown', companion.grip.x, companion.grip.y); mouse('mouseMove', companion.grip.x + 30, companion.grip.y - 35); mouse('mouseUp', companion.grip.x + 30, companion.grip.y - 35); await settle(); // CHANGE
        const movedCompanion = await run('snapshot()'); assert.equal(movedCompanion.x, companion.x + 30); assert.equal(movedCompanion.y, companion.y - 35); // CHANGE
        assert.deepEqual(movedCompanion.saved, companion.saved); // CHANGE
        await run("modal.style.left='340px'"); await settle(); assert.equal((await run('snapshot()')).x, movedCompanion.x + 20); // CHANGE
        console.log('Quickstart native stage: nested picker input'); // CHANGE
        await run(` // CHANGE: a local overlay does not clip or hide the body-level parent companion.
            window.pickerLayer=document.createElement('div');pickerLayer.style.cssText='position:absolute;inset:0;z-index:5;background:#fff'; // CHANGE
            modal.prepend(pickerLayer); // CHANGE
        `); await settle(); // CHANGE
        const covered = await run("(()=>{const box=document.querySelector('.trellis-quickstart-card header').getBoundingClientRect();return {x:Math.round(box.left+box.width/2),y:Math.round(box.top+box.height/2)}})()"); // CHANGE
        assert.equal(await run(`!!document.elementFromPoint(${covered.x},${covered.y}).closest('.trellis-quickstart-card')`), true); // CHANGE
        await run(` // CHANGE: the picker takes logical ownership while the companion stays outside clipped contents.
            window.picker=document.createElement('div');picker.dataset.quickstartSurface='crop-picker'; // CHANGE
            picker.style.cssText='position:relative;margin:20px;padding:12px;background:white';picker.setAttribute('role','dialog');pickerLayer.appendChild(picker); // CHANGE
            window.pickerDismissals=0;window.pickerEscape=event=>{if(event.key==='Escape'){pickerDismissals++;event.stopImmediatePropagation();}};window.addEventListener('keydown',pickerEscape,true); // CHANGE
        `); await settle(); // CHANGE
        assert.equal(await run("graph.__trellisQuickstart.getCompanion(picker)===document.querySelector('.trellis-quickstart-card')"), true); // CHANGE
        const pickerBefore = await run('snapshot()'); // CHANGE
        mouse('mouseDown', pickerBefore.grip.x, pickerBefore.grip.y); mouse('mouseMove', pickerBefore.grip.x + 40, pickerBefore.grip.y + 30); await settle(); // CHANGE
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await settle(); // CHANGE
        mouse('mouseUp', pickerBefore.grip.x + 40, pickerBefore.grip.y + 30); await settle(); // CHANGE
        assert.equal(await run('pickerDismissals'), 0); assert.equal((await run('snapshot()')).x, pickerBefore.x); // CHANGE
        await run("window.removeEventListener('keydown',pickerEscape,true)"); // CHANGE
        console.log('Quickstart native stage: collapse and scrolling'); // CHANGE
        const collapse = await run("(()=>{const button=[...document.querySelectorAll('.trellis-quickstart-card button')].find(node=>node.textContent==='Collapse'),box=button.getBoundingClientRect();return {x:Math.round(box.left+box.width/2),y:Math.round(box.top+box.height/2)}})()"); // CHANGE
        assert.equal(await run(`document.elementFromPoint(${collapse.x},${collapse.y}).textContent==='Collapse'`), true); // CHANGE
        mouse('mouseDown', collapse.x, collapse.y); mouse('mouseUp', collapse.x, collapse.y); await settle(); // CHANGE
        assert.equal(await run('graph.__trellisQuickstart.getState().preferences.collapsed'), true); // CHANGE
        assert.equal(await run("document.querySelector('[aria-controls=trellis-quickstart-body]').textContent==='Expand'&&document.querySelector('[aria-controls=trellis-quickstart-body]').getAttribute('aria-expanded')==='false'"), true); // NEW
        mouse('mouseDown', collapse.x, collapse.y); mouse('mouseUp', collapse.x, collapse.y); await settle(); // CHANGE
        assert.equal(await run('graph.__trellisQuickstart.getState().preferences.collapsed'), false); // CHANGE
        await run("document.querySelector('.trellis-quickstart-card').style.maxHeight='100px'"); await settle(); // CHANGE
        await run("document.querySelector('.trellis-quickstart-body').scrollTop=1000"); // CHANGE
        assert.equal(await run("(()=>{const handle=document.querySelector('[data-trellis-quickstart-drag-handle]'),box=handle.getBoundingClientRect();return document.querySelector('.trellis-quickstart-body').scrollTop>0&&document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)===handle;})()"), true); // CHANGE
        await run("document.querySelector('.trellis-quickstart-card').style.maxHeight=''"); await settle(); // CHANGE
        console.log('Quickstart native stage: canvas restoration'); // CHANGE
        await run('pickerLayer.remove()'); await settle(); assert.equal((await run('snapshot()')).x, movedCompanion.x + 20); // CHANGE
        assert.equal(await run("graph.__trellisQuickstart.getCompanion(modal)===document.querySelector('.trellis-quickstart-card')"), true); // CHANGE
        await run('modal.remove();ui.dialog=null;graph.__trellisQuickstart.refresh()'); await settle(); // CHANGE
        assert.equal(await run("document.querySelector('[data-trellis-quickstart-drag-handle]').hidden"), false); // NEW
        assert.equal(await run("getComputedStyle(document.querySelector('.trellis-quickstart-card')).zIndex"), '10020'); // CHANGE
        const saved = (await run('snapshot()')).saved; // NEW
        await run('graph.__trellisQuickstart.close();graph.__trellisQuickstart.show()'); await settle(); // NEW
        const restored = await run('snapshot()'); assert.equal(restored.x, saved.x); assert.equal(restored.y, saved.y); // NEW
        win.setSize(460, 720); await settle(); const narrow = await run('snapshot()'); // NEW
        assert.ok(narrow.x >= 8 && narrow.right <= narrow.width - 8 && narrow.y >= 8 && narrow.bottom <= narrow.height - 8, JSON.stringify(narrow)); // NEW
        assert.equal(narrow.xml, before.xml); assert.deepEqual(narrow.selection, before.selection); assert.deepEqual(await run('errors'), []); // NEW
        const output = path.resolve(__dirname, '../../.test-artifacts'); fs.mkdirSync(output, { recursive: true }); // NEW
        console.log('Quickstart native stage: screenshot'); // CHANGE
        fs.writeFileSync(path.join(output, 'quickstart-drag-electron.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
        console.log('Native Quickstart drag checks passed'); // NEW
        } // NEW
    } finally { win.destroy(); } // NEW
    if (process.argv.includes('--field-groups') || process.argv.includes('--owner-lifecycle') || process.argv.includes('--dismissal-hint')) app.exit(0); // CHANGE: these isolated fixtures own no background services after their window is destroyed.
    else app.quit(); // CHANGE
}).catch(error => { console.error(error.stack || error); app.exit(1); }); // NEW

// CHANGE: isolated renderers load the production preference dependency before shared surfaces.
