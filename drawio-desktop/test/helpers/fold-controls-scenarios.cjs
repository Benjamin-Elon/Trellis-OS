/** The same native pointer assertions run in reduced and full-production editors. */ // CHANGE
const assert = require('node:assert/strict'); // CHANGE
async function initialize(run) { // CHANGE
    await run(`(async()=>{
        window.failures=[];addEventListener('error',event=>failures.push(event.message)); // NEW
        window.frames=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))); // NEW
        window.turn=()=>new Promise(resolve=>setTimeout(resolve,0)); // NEW
        // New production gardens open in Aerial, where diagram edits are intentionally rejected.
        const geo=graph.__trellisGeographic;
        if(geo?.active()){
            const picker=document.createElement('div'), dispose=geo.mount(picker);
            try { [...picker.querySelectorAll('button')].find(b=>b.textContent==='Diagram').click();await frames(); }
            finally { dispose(); }
            if(geo.active()) throw Error('Expected Diagram for native folding');
        }
        window.moduleCell=graph.__trellisModules.createModuleAtPoint({x:150,y:150},'regular'); // NEW
        window.sibling=graph.__trellisModules.createModuleAtPoint({x:600,y:150},'regular'); // NEW
        if(!moduleCell || !sibling)throw Error('Expected two modules for the folding fixture');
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
    })()`);
} // CHANGE

async function positionCell(run, cell, selection) {
    await run(`graph.setSelectionCells(${selection});graph.scrollCellToVisible(${cell});frames()`); // NEW
    await run(`{const state=graph.view.getState(${cell}),node=state.control.innerNode||state.control.node,rect=node.getBoundingClientRect(),host=graph.container.getBoundingClientRect();graph.container.scrollLeft+=rect.left-host.left-300;graph.container.scrollTop+=rect.top-host.top-250}frames()`); // NEW: keep the external control inside the viewport at every tested zoom.
    return run(`(() => {
        const state=graph.view.getState(${cell}), rect=state.shape.node.getBoundingClientRect();
        return {x:rect.left+Math.min(30,rect.width/2), y:rect.top+Math.min(6,rect.height/2)};
    })()`);
}

function movePointer(win, point) {
    return win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', {type:'mouseMoved', ...point});
}

async function verifyVisibility(win, run) {
    await run('graph.foldCells(false,false,[moduleCell,sibling]);graph.foldCells(false,false,[nested]);frames()');
    const position = await positionCell(run, 'nested', '[]');
    const read = () => run(`[moduleCell,nested,sibling].map(cell=>{
        const node=graph.view.getState(cell)?.control?.node;
        return node && Number(getComputedStyle(node).opacity);
    })`);
    const settle = () => run('new Promise(resolve=>setTimeout(resolve,380))');
    await movePointer(win, {x:position.x+240, y:position.y+190});
    await settle();
    assert.equal((await read())[1], 0, 'idle expanded control should be invisible');
    assert.equal(await run('foldPoint(nested).controlHit'), false, 'hidden SVG must not take clicks');
    await movePointer(win, position);
    await settle();
    assert.deepEqual(await read(), [0,1,0], 'hover reveals only the nested control');
    const gap = await run(`(()=>{const r=graph.view.getState(nested).control.node.getBoundingClientRect();
        return {x:r.left+r.width/2,y:r.bottom+2}})()`);
    await movePointer(win, gap);
    await settle();
    assert.deepEqual(await read(), [0,1,0], 'the parent must not steal hover in the gap');
    await movePointer(win, {x:gap.x, y:gap.y-10});
    await settle();
    assert.equal(await run('foldPoint(nested).controlHit'), true);
    await run('graph.setSelectionCells([moduleCell,sibling]);frames()');
    await movePointer(win, {x:position.x+240,y:position.y+190});
    await settle();
    assert.deepEqual(await read(), [1,0,1], 'all selected foldable cells stay visible');
    await run('graph.clearSelection();graph.foldCells(true,false,[nested]);graph.clearSelection();frames()');
    await settle();
    assert.equal((await read())[1], .44, 'idle collapsed control remains dimmed');
    assert.equal(await run('foldPoint(nested).controlHit'), true, 'dimmed plus must still take clicks');
    await run('graph.foldCells(false,false,[nested]);graph.clearSelection();frames()');

    // At overview zoom both buttons must remain reachable even when their anchors converge.
    await run('graph.view.setScale(0.125);frames()');
    await positionCell(run, 'nested', '[moduleCell,nested]');
    const buttons = await run(`[moduleCell,nested].map(cell=>{
        const r=graph.view.getState(cell).control.node.getBoundingClientRect();
        return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,hit:foldPoint(cell).controlHit};
    })`);
    const [a,b] = buttons;
    assert.ok(a.hit && b.hit && (a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top),
        'selected nested controls overlap or are obscured: '+JSON.stringify(buttons));
    await run('graph.clearSelection();graph.view.setScale(1);frames()');
}

/** Chromium emits the native click; the test never calls a fold click handler directly. */
async function clickFold(win, run, cell, selection, expectedIds) {
    console.log('FOLD_STAGE:', cell, selection);
    const position = await positionCell(run, cell, selection);
    await movePointer(win, position);
    const before = await run(`foldCalls.length=0;({collapsed:graph.isCellCollapsed(${cell}),point:foldPoint(${cell})})`); // NEW
    assert.equal(before.point.controlHit, true, 'fold control is obscured: ' + JSON.stringify(before.point)); // NEW
    const point = { x: before.point.x, y: before.point.y }; // NEW
    await movePointer(win, point);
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
    await verifyVisibility(win, run);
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
    await run('graph.__trellisQuickstart?.close();frames()');
    await run('graph.view.setTranslate(graph.view.translate.x+800,graph.view.translate.y+600);frames()'); // CHANGE: leave camera space to center targets clear of production toolbars.
    await run(` // NEW
        window.dragPosition=cell=>{
            // Moving a module can change only the user's layout, leaving authored geometry intact.
            const offset=graph.__trellisLocalView.moduleLayout.offset(cell);
            return {x:cell.geometry.x+offset.x,y:cell.geometry.y+offset.y,collapsed:cell.collapsed};
        };
        window.dragSnapshot=kind=>{
            const cell=kind==='ordinary'?ordinary:moduleCell,state=graph.view.getState(cell);
            const bounds=state.shape.node.getBoundingClientRect();let point={x:bounds.left+bounds.width/2,y:bounds.top+(kind==='ordinary'?bounds.height/2:10)}; // CHANGE: use rendered coordinates in the production CSS-transform view. // NEW
            if(kind==='handle'){ // NEW
                const rect=document.querySelector('[data-trellis-workspace-drag-handle="1"]').getBoundingClientRect(); // NEW
                point={x:rect.left+rect.width/2,y:rect.top+rect.height/2}; // NEW
            } // NEW
            return {...dragPosition(cell),point,hit:document.elementFromPoint(point.x,point.y)?.outerHTML?.slice(0,200),movable:graph.isCellMovable(cell)};
        };void 0; // NEW
    `); // NEW
    for (const kind of ['ordinary', 'header', 'handle']) { // NEW
        await run(`graph.setSelectionCell(${kind === 'ordinary' ? 'ordinary' : 'moduleCell'});graph.scrollCellToVisible(graph.getSelectionCell(),true);frames()`); // NEW
        if (kind === 'handle') await positionCell(run, 'moduleCell', '[moduleCell]');
        const before = await run(`dragSnapshot(${JSON.stringify(kind)})`); // NEW
        await movePointer(win, before.point);
        await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', ...before.point, button: 'left', clickCount: 1 }); // NEW
        await run('frames()');
        const end = {x:before.point.x + 60, y:before.point.y + 40};
        await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', ...end, button: 'left', buttons: 1 });
        await run('frames()');
        await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', ...end, button: 'left', clickCount: 1 });
        await run('turn().then(frames)'); // NEW
        const after = await run(`dragPosition(${kind === 'ordinary' ? 'ordinary' : 'moduleCell'})`);
        assert.ok(after.x !== before.x || after.y !== before.y, kind + ' drag did not move: '+JSON.stringify(before)); // NEW
        assert.equal(after.collapsed, before.collapsed, kind + ' drag changed folding'); // NEW
    } // NEW
} // NEW

/** Check visual-handler transactions and real file history; coordinator work and cluster reveal are independent. */ // CHANGE
async function verifyVisualPurity(run, selections = '[[moduleCell],[],[ordinary]]') { // CHANGE
    const result = await run(`(async()=>{ // CHANGE
        await turn();await frames(); // CHANGE
        const model=graph.model,file=ui.getCurrentFile(),undo=ui.editor.undoManager,history=window.Trellis?.history; // CHANGE
        const surface=document.createElement('button');graph.container.append(surface);surface.addEventListener('pointerdown',event=>event.stopPropagation()); // Keep the synthetic press out of blank-canvas pointer capture.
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
