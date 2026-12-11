/** The same native pointer assertions run in reduced and full-production editors. */ // CHANGE
const assert = require('node:assert/strict'); // CHANGE
async function initialize(run) { // CHANGE
    await run(` // NEW
        window.failures=[];addEventListener('error',event=>failures.push(event.message)); // NEW
        window.frames=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))); // NEW
        window.turn=()=>new Promise(resolve=>setTimeout(resolve,0)); // NEW
        window.moduleCell=graph.__trellisModules.createModuleAtPoint({x:150,y:150},'regular'); // NEW
        window.sibling=graph.__trellisModules.createModuleAtPoint({x:600,y:150},'regular'); // NEW
        window.nested=graph.insertVertex(moduleCell,'nested','Nested',40,60,120,80,'collapsible=1;'); // NEW
        graph.insertVertex(nested,'nested-child','Content',10,30,40,20); // NEW
        window.ordinary=graph.insertVertex(null,'ordinary','Ordinary',100,500,80,40); // NEW
        window.foldCalls=[];const fold=graph.foldCells;graph.foldCells=function(collapse,recurse,cells){foldCalls.push({collapse,ids:cells?.map(cell=>cell.id)});return fold.apply(this,arguments)}; // NEW
        window.foldPoint=cell=>{ // NEW
            const control=graph.view.getState(cell).control,node=control.innerNode||control.node,image=node.querySelector('image')||node; // NEW
            window.foldImage=image;window.foldEvents=[];for(const type of ['pointerdown','pointerup','click'])node.addEventListener(type,event=>foldEvents.push(type),{once:true,capture:true});window.releaseImageConnected=null;node.addEventListener('pointerup',()=>{releaseImageConnected=image.isConnected},{once:true}); // NEW
            const rect=image.getBoundingClientRect(),x=rect.left+rect.width/2,y=rect.top+rect.height/2,hit=document.elementFromPoint(x,y);return {x,y,hit:hit?.outerHTML?.slice(0,350),controlHit:node.contains(hit)}; // NEW
        }; // NEW
        void 0; // NEW
    `); // NEW
} // CHANGE

/** Chromium emits the native click; the test never calls a fold click handler directly. */ // NEW
async function clickFold(win, run, cell, selection, expectedIds) { // NEW
    console.log('FOLD_STAGE:', cell, selection); // CHANGE
    await run(`graph.setSelectionCells(${selection});graph.scrollCellToVisible(${cell});frames()`); // NEW
    await run(`{const state=graph.view.getState(${cell}),node=state.control.innerNode||state.control.node,rect=node.getBoundingClientRect(),host=graph.container.getBoundingClientRect();graph.container.scrollLeft+=rect.left-host.left-300;graph.container.scrollTop+=rect.top-host.top-250}frames()`); // NEW: keep the external control inside the viewport at every tested zoom.
    const before = await run(`foldCalls.length=0;({collapsed:graph.isCellCollapsed(${cell}),point:foldPoint(${cell})})`); // NEW
    assert.equal(before.point.controlHit, true, 'fold control is obscured: ' + JSON.stringify(before.point)); // NEW
    const point = { x: before.point.x, y: before.point.y }; // NEW
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 }); // NEW
    await run('turn()'); // NEW: a held pointer must not permit a pending refresh to repaint the target.
    const pressed=await run(`({connected:foldImage.isConnected,hit:document.elementFromPoint(${point.x},${point.y})?.outerHTML?.slice(0,350),state:!!graph.view.getState(${cell}),collapsed:graph.isCellCollapsed(${cell})})`); // CHANGE
    assert.equal(pressed.connected,true,'a held pointer replaced the native image'); // CHANGE
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 }); // NEW
    const result = await run(`({connected:releaseImageConnected,collapsed:graph.isCellCollapsed(${cell}),calls:foldCalls.slice(),events:foldEvents})`); // NEW
    assert.equal(result.connected, true, 'fold image was replaced during pointerup before click: '+JSON.stringify({result,pressed})); // NEW
    assert.equal(result.collapsed, !before.collapsed, 'native click did not toggle folding: '+JSON.stringify({result,pressed})); // NEW
    assert.equal(result.calls.length, 1, 'one activation must issue exactly one fold command'); // NEW
    assert.deepEqual(result.calls[0].ids, await run(expectedIds)); // NEW
    await run('turn().then(frames)'); // NEW
    assert.equal(await run(`graph.isCellCollapsed(${cell})`),!before.collapsed,'queued presentation reversed a native fold'); // CHANGE
} // NEW

/** Repeated, nested and batched activation must retain native selection and zoom behavior. */ // NEW
async function verifyFolding(win, run) { // NEW
    await clickFold(win, run, 'moduleCell', '[moduleCell]', '[moduleCell.id]'); // NEW
    await clickFold(win, run, 'moduleCell', '[ordinary]', '[moduleCell.id]'); // NEW
    await clickFold(win, run, 'nested', '[nested]', '[nested.id]'); // NEW
    await clickFold(win, run, 'nested', '[nested]', '[nested.id]'); // NEW
    for (const scale of [0.5, 1.5]) { // NEW
        await run(`graph.view.setScale(${scale});frames()`); // NEW
        await clickFold(win, run, 'moduleCell', '[moduleCell,sibling]', '[moduleCell.id,sibling.id]'); // NEW
        assert.equal(await run('moduleCell.collapsed===sibling.collapsed'), true); // NEW
    } // NEW
    await run('graph.view.setScale(1);graph.foldCells(false,false,[moduleCell,sibling]);frames()'); // NEW
    await run(` // CHANGE
        window.linkValue=(cell,attrs)=>{const node=cell.value?.cloneNode?cell.value.cloneNode(true):mxUtils.createXmlDocument().createElement('object');Object.entries(attrs).forEach(([key,value])=>node.setAttribute(key,value));graph.model.setValue(cell,node)}; // CHANGE
        linkValue(moduleCell,{linkedTo:ordinary.id,manualLinkPrimary:'1'}); // CHANGE
        window.team=graph.__trellisModules.createModuleAtPoint({x:150,y:900},'team'); // CHANGE
        window.teamSection=graph.__trellisModules.teamSectionsInModule(team).find(cell=>!graph.__trellisModules.isUnassignedTeamSection(cell)); // CHANGE
        window.role=graph.model.getChildVertices(teamSection).find(cell=>/(?:^|;)role_card=1(?:;|$)/.test(cell.style||'')); // CHANGE
        window.otherRole=graph.__trellisModules.createRoleCard(teamSection,250,50); // CHANGE
        linkValue(role,{linkedTo:ordinary.id});linkValue(otherRole,{linkedTo:ordinary.id,manualLinkPrimary:'1'});frames(); // CHANGE
    `); // CHANGE
    assert.equal(await run('graph.isCellFoldable(role)'), false, 'role cards are intentionally non-resizable and have no native fold image'); // CHANGE
    await verifyVisualPurity(run,'[[team],[teamSection],[role],[role,otherRole],[]]'); // CHANGE
    for (let repeat=0;repeat<2;repeat++) { // CHANGE
        await clickFold(win,run,'moduleCell','[ordinary]','[moduleCell.id]'); // CHANGE
        await clickFold(win,run,'team','[team]','[team.id]'); // CHANGE
    } // CHANGE
    await run('graph.foldCells(false,false,[team,teamSection]);frames()'); // CHANGE
    for (const cell of ['teamSection']) { // CHANGE
        await run('graph.foldCells(false,false,[teamSection]);frames()'); // CHANGE
        for (let repeat=0;repeat<2;repeat++) await clickFold(win,run,cell,'[role,otherRole]',`[${cell}.id]`); // CHANGE
    } // CHANGE
    await run(` // CHANGE
        window.taskModule=graph.__trellisModules.createModuleAtPoint({x:1800,y:900},'task'); // CHANGE
        window.taskBoard=graph.__trellisTaskManager.ensureMainBoardInTaskModule(taskModule).board;frames(); // CHANGE
    `); // CHANGE
    for (const cell of ['taskModule','taskBoard']) { // CHANGE
        await run('graph.foldCells(false,false,[taskModule]);frames()'); // CHANGE
        for(let repeat=0;repeat<2;repeat++) await clickFold(win,run,cell,`[${cell}]`,`[${cell}.id]`); // CHANGE
    } // CHANGE

} // NEW

/** Body, header and explicit-handle drags retain their normal movement behavior. */ // NEW
async function verifyDragging(win, run) { // NEW
    await run('graph.view.setTranslate(graph.view.translate.x+800,graph.view.translate.y+600);frames()'); // CHANGE: leave camera space to center targets clear of production toolbars.
    await run(` // NEW
        window.dragSnapshot=kind=>{ // NEW
            const cell=kind==='ordinary'?ordinary:moduleCell,state=graph.view.getState(cell),host=graph.container.getBoundingClientRect(); // NEW
            const bounds=state.shape.node.getBoundingClientRect();let point={x:bounds.left+bounds.width/2,y:bounds.top+(kind==='ordinary'?bounds.height/2:10)}; // CHANGE: use rendered coordinates in the production CSS-transform view. // NEW
            if(kind==='handle'){ // NEW
                const rect=document.querySelector('[data-trellis-workspace-drag-handle="1"]').getBoundingClientRect(); // NEW
                point={x:rect.left+rect.width/2,y:rect.top+rect.height/2}; // NEW
            } // NEW
            return {x:cell.geometry.x,y:cell.geometry.y,collapsed:cell.collapsed,point,hit:document.elementFromPoint(point.x,point.y)?.outerHTML?.slice(0,200),movable:graph.isCellMovable(cell)}; // NEW
        };void 0; // NEW
    `); // NEW
    for (const kind of ['ordinary', 'header', 'handle']) { // NEW
        await run(`graph.setSelectionCell(${kind === 'ordinary' ? 'ordinary' : 'moduleCell'});graph.scrollCellToVisible(graph.getSelectionCell(),true);frames()`); // NEW
        const before = await run(`dragSnapshot(${JSON.stringify(kind)})`); // NEW
        await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', ...before.point, button: 'left', clickCount: 1 }); // NEW
        await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x: before.point.x + 60, y: before.point.y + 40, button: 'left', buttons: 1 }); // NEW
        await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', x: before.point.x + 60, y: before.point.y + 40, button: 'left', clickCount: 1 }); // NEW
        await run('turn().then(frames)'); // NEW
        const after = await run(`(()=>{const cell=${kind === 'ordinary' ? 'ordinary' : 'moduleCell'};return {x:cell.geometry.x,y:cell.geometry.y,collapsed:cell.collapsed}})()`); // NEW
        assert.ok(after.x !== before.x || after.y !== before.y, kind + ' drag did not move: '+JSON.stringify(before)); // NEW
        assert.equal(after.collapsed, before.collapsed, kind + ' drag changed folding'); // NEW
    } // NEW
} // NEW

/** Check visual-handler transactions and real file history; coordinator work and cluster reveal are independent. */ // CHANGE
async function verifyVisualPurity(run, selections = '[[moduleCell],[],[ordinary]]') { // CHANGE
    const result = await run(`(async()=>{ // CHANGE
        await turn();await frames(); // CHANGE
        const model=graph.model,file=ui.getCurrentFile(),undo=ui.editor.undoManager,history=window.Trellis?.history; // CHANGE
        const surface=document.createElement('div');graph.container.append(surface);surface.addEventListener('pointerdown',event=>event.stopPropagation()); // CHANGE
        surface.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerId:991,button:0})); // CHANGE
        const original={begin:model.beginUpdate,execute:model.execute,revalidate:graph.view.revalidate,history:history?.run,modified:file.isModified()},length=undo.history.length; // CHANGE
        let transactions=0,writes=0,revalidations=0,historyCalls=0;file.setModified(false); // CHANGE
        model.beginUpdate=function(){if(/highlightLinked|refreshCurrentHighlight|showOverlay|refreshSelectedOverlay/.test(new Error().stack))transactions++;return original.begin.apply(this,arguments)}; // CHANGE
        model.execute=function(){writes++;return original.execute.apply(this,arguments)}; // CHANGE
        graph.view.revalidate=function(){if(/highlightLinked|refreshCurrentHighlight/.test(new Error().stack))revalidations++;return original.revalidate.apply(this,arguments)}; // CHANGE
        if(history)history.run=function(){historyCalls++;return original.history.apply(this,arguments)}; // CHANGE
        try{ // CHANGE
            for(const cells of ${selections})graph.setSelectionCells(cells); // CHANGE
            graph.fireEvent(new mxEventObject('trellisSelectionVisualsRefresh'));graph.view.setScale(0.8);await turn();graph.view.setScale(1);await turn(); // CHANGE
            return {transactions,writes,revalidations,historyCalls,dirty:file.isModified(),undoEntries:undo.history.length-length}; // CHANGE
        }finally{ // CHANGE
            model.beginUpdate=original.begin;model.execute=original.execute;graph.view.revalidate=original.revalidate;if(history)history.run=original.history; // CHANGE
            window.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,pointerId:991,button:0}));surface.remove();file.setModified(original.modified); // CHANGE
        } // CHANGE
    })()`); // CHANGE
    assert.deepEqual(result,{transactions:0,writes:0,revalidations:0,historyCalls:0,dirty:false,undoEntries:0}); // CHANGE
} // CHANGE
module.exports = { initialize, verifyFolding, verifyDragging, verifyVisualPurity }; // CHANGE
