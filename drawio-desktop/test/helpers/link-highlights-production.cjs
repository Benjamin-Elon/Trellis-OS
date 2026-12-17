/** Native selection must retain link outlines through the production presentation and renderer chain. */ // CHANGE
const assert = require('node:assert/strict'); // CHANGE

/** Keep assertions outside renderer callbacks so a failure cannot open an editor error dialog over later input. */ // CHANGE
async function initialize(run) { // CHANGE
    await run(` // CHANGE
        (async()=>{ // CHANGE
            await Trellis.sharing.whenDocumentReady(); await Trellis.sharing.settleObjectEdits(); // CHANGE
            graph.__trellisQuickstart?.setPreferences({automatic:false,readAloud:false}); graph.__trellisQuickstart?.close(); // CHANGE
            while(smokeUi.dialog)smokeUi.hideDialog(); // CHANGE
            window.turn=()=>new Promise(resolve=>setTimeout(resolve,0)); // CHANGE
            graph.model.beginUpdate(); // CHANGE
            try { // CHANGE: create an ordinary fixture directly, without invoking the new-garden settings wizard.
                window.highlightGarden=graph.insertVertex(null,'highlight-garden',value({label:'Garden',garden_module:1,linkedTo:'highlight-team,highlight-task,highlight-roadmap'}),100,100,450,350,'swimlane;module=1;whiteSpace=wrap;html=1;'); // CHANGE
                if (!highlightGarden) throw Error('Diagram rejected the highlight garden');
                window.highlightMembers=[highlightGarden,...['team','task','roadmap'].map((kind,index)=>graph.insertVertex(null,'highlight-'+kind,value({label:kind,[kind+'_module']:1,trellis_garden_module_id:highlightGarden.id,linkedTo:highlightGarden.id}),650,100+index*220,180,150,'swimlane;module=1;whiteSpace=wrap;html=1;'))]; // CHANGE
            } finally { graph.model.endUpdate(); } // CHANGE
            if (highlightMembers.some(cell=>!cell || graph.model.getCell(cell.id)!==cell)) throw Error('Highlight fixture could not retain all four modules');
            window.outline=cell=>{const root=graph.view.getState(cell)?.shape?.node;return root?.querySelector('path, rect')||root;}; // CHANGE
            const probe=document.createElement('div');probe.style.stroke='#2563eb';window.highlightBlue=probe.style.stroke; // CHANGE
            window.expectedHighlights=()=>{const cells=graph.getSelectionCells();if(cells.length!==1||!highlightMembers.includes(cells[0]))return [];return cells[0]===highlightGarden?highlightMembers:[cells[0],highlightGarden];}; // CHANGE
            window.highlightSnapshot=()=>({selection:graph.getSelectionCells().map(cell=>cell.id),outlines:highlightMembers.map(cell=>({id:cell.id,stroke:outline(cell)?.style.stroke})),expected:expectedHighlights().map(cell=>cell.id),blue:highlightBlue,panel:document.querySelector('.trellis-garden-module-label-controls')?.parentElement.style.display}); // CHANGE
            window.paintViolations=[];window.highlightPaints=0;window.highlightSelectionReady=false; // CHANGE
            graph.container.addEventListener('pointerdown',()=>{highlightSelectionReady=false;},true); // CHANGE
            graph.getSelectionModel().addListener(mxEvent.CHANGE,()=>{highlightSelectionReady=true;}); // CHANGE
            const redraw=graph.cellRenderer.doRedrawShape; // CHANGE
            graph.cellRenderer.doRedrawShape=function(state){ // CHANGE
                const result=redraw.apply(this,arguments); // CHANGE
                if(highlightSelectionReady&&expectedHighlights().includes(state.cell)&&graph.view.getState(state.cell)===state){ // CHANGE
                    highlightPaints++;if(outline(state.cell)?.style.stroke!==highlightBlue)paintViolations.push({id:state.cell.id,stroke:outline(state.cell)?.style.stroke}); // CHANGE
                } // CHANGE
                return result; // CHANGE
            }; // CHANGE
            window.highlightHeader=cell=>{ // CHANGE
                const state=graph.view.getState(cell),root=state.shape.node,rect=root.getBoundingClientRect(),host=graph.container.getBoundingClientRect(); // CHANGE
                for(const fraction of [.25,.5,.75,.1,.9]){ // CHANGE
                    const x=Math.round(rect.left+rect.width*fraction),y=Math.round(rect.top+Math.min(8,rect.height/4)),hit=document.elementFromPoint(x,y); // CHANGE
                    if(x>host.left&&x<host.right&&y>host.top&&y<host.bottom&&(root.contains(hit)||state.text?.node?.contains(hit)))return {x,y}; // CHANGE
                } // CHANGE
                return {blocked:true,dialog:smokeUi.dialog?.container.textContent.slice(0,160)}; // CHANGE
            }; // CHANGE
            graph.clearSelection();await turn();await frames(); // CHANGE
        })() // CHANGE
    `); // CHANGE
} // CHANGE

/** Check every member, including cleared outlines left behind by the previous selection. */ // CHANGE
function verifySnapshot(snapshot, expectedSelection) { // CHANGE
    assert.deepEqual(snapshot.selection, expectedSelection); // CHANGE
    for (const cell of snapshot.outlines) assert.equal(cell.stroke === snapshot.blue, snapshot.expected.includes(cell.id), 'Incorrect outline: ' + JSON.stringify(snapshot)); // CHANGE
} // CHANGE

/** Native input, the first two displayed frames, and immediate redraw checkpoints share the same assertions. */ // CHANGE
async function verifyClicks(run, win, target, garden) { // CHANGE
    await run(`graph.clearSelection();graph.scrollCellToVisible(${target});turn().then(frames)`); // CHANGE
    const expectedSelection = await run(`[${target}.id]`); // CHANGE
    for (let click = 0; click < 3; click++) { // CHANGE
        const point = await run(`highlightHeader(${target})`); assert.equal(point.blocked, undefined, JSON.stringify(point)); // CHANGE
        win.webContents.sendInputEvent({ type: 'mouseMove', ...point }); // CHANGE
        win.webContents.sendInputEvent({ type: 'mouseDown', ...point, button: 'left', clickCount: 1 }); // CHANGE
        await run('turn()'); // CHANGE: hold the pointer through a task to exercise the deferred presentation budget.
        win.webContents.sendInputEvent({ type: 'mouseUp', ...point, button: 'left', clickCount: 1 }); // CHANGE
        const snapshots = await run('(async()=>{const first=await new Promise(resolve=>requestAnimationFrame(()=>resolve(highlightSnapshot())));await frames();return [first,highlightSnapshot()];})()'); // CHANGE
        snapshots.forEach(snapshot => verifySnapshot(snapshot, expectedSelection)); // CHANGE
        if (garden) assert.equal(snapshots[1].panel, click % 2 ? 'none' : 'flex', 'One native click must toggle garden controls exactly once'); // CHANGE
        const checkpoints = await run(`(()=>{const snapshots=[];graph.__trellisLocalView.refresh();snapshots.push(highlightSnapshot());graph.view.revalidate();snapshots.push(highlightSnapshot());graph.refresh(${target});snapshots.push(highlightSnapshot());return snapshots;})()`); // CHANGE
        checkpoints.forEach(snapshot => verifySnapshot(snapshot, expectedSelection)); // CHANGE
    } // CHANGE
} // CHANGE

/** Run inside the existing licensed, private, full-application fixture and retire its disposable file before Quit. */ // CHANGE
module.exports = async function ({ run, win }) { // CHANGE
    await initialize(run); // CHANGE
    const results = []; // CHANGE
    for (const collapsed of [true, false]) { // CHANGE
        await run(`graph.foldCells(${collapsed},false,highlightMembers.slice(1));graph.clearSelection();turn().then(frames)`); // CHANGE
        const baseline = await run('({xml:smokeUi.getFileData(),undo:undo.history.length,index:undo.indexOfNextAdd})'); // CHANGE
        for (let member = 0; member < 4; member++) { // CHANGE
            const target = `highlightMembers[${member}]`; // CHANGE
            await run(`graph.scrollCellToVisible(${target});frames()`); // CHANGE
            await run(`{const rect=graph.view.getState(${target}).shape.node.getBoundingClientRect(),host=graph.container.getBoundingClientRect();graph.container.scrollLeft+=rect.left-host.left-200;graph.container.scrollTop+=rect.top-host.top-120;}frames()`); // CHANGE
            await verifyClicks(run, win, target, member === 0); // CHANGE
        } // CHANGE
        await run('graph.view.setScale(.8);frames()'); verifySnapshot(await run('highlightSnapshot()'), await run('[highlightMembers[3].id]')); // CHANGE
        await run('window.originalHighlightNight=Trellis.ui.dialogTheme.getNightMode();Trellis.ui.dialogTheme.setNightMode(!originalHighlightNight);frames()'); // CHANGE
        verifySnapshot(await run('highlightSnapshot()'), await run('[highlightMembers[3].id]')); // CHANGE
        await run('Trellis.ui.dialogTheme.setNightMode(originalHighlightNight);frames()'); // CHANGE
        verifySnapshot(await run('highlightSnapshot()'), await run('[highlightMembers[3].id]')); // CHANGE
        await run('graph.view.setScale(1);graph.clearSelection();turn().then(frames)'); verifySnapshot(await run('highlightSnapshot()'), []); // CHANGE
        assert.deepEqual(await run('({xml:smokeUi.getFileData(),undo:undo.history.length,index:undo.indexOfNextAdd})'), baseline, 'Highlighting changed authored data or Undo'); // CHANGE
        results.push({ collapsed, selections: 4, clicksPerSelection: 3 }); // CHANGE
    } // CHANGE
    const paint = await run('({count:highlightPaints,violations:paintViolations})'); // CHANGE
    assert.ok(paint.count > 0, 'The native regression must exercise actual shape paints'); assert.deepEqual(paint.violations, []); // CHANGE
    await run('Promise.resolve(smokeUi.fileLoaded(null,true))'); // CHANGE: release pending fixture edits through the existing file lifecycle, avoiding an unsaved-file dialog during Quit.
    console.log('Native link highlight redraw checks passed: ' + JSON.stringify({ results, paints: paint.count })); // CHANGE
}; // CHANGE
