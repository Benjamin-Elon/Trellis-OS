/** Real mxGraph presentation replay must preserve independent cells, folds and authored history. */ // CHANGE
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'); // CHANGE
const { loadPlantTilerMxGraph } = require('./helpers/plant-tiler-mxgraph-harness.cjs'); // CHANGE
const webapp = path.resolve(__dirname, '../drawio/src/main/webapp'); // CHANGE
function fixture(t, withBoard = true, cardCount = 1) { // CHANGE
    const h = loadPlantTilerMxGraph(), { graph, window: w, ui } = h; t.after(() => h.close()); // CHANGE
    graph.getCompositeParent = cell => cell; ui.handleError = error => { throw error; }; // CHANGE
    const value = attrs => { const node=w.mxUtils.createXmlDocument().createElement('object');Object.entries(attrs).forEach(([key,text])=>node.setAttribute(key,String(text)));return node; }; // CHANGE
    const unrelated = graph.insertVertex(null,'unrelated',value({label:'Other',keep:'authored'}),2000,100,300,180,'collapsible=1;'); // CHANGE
    graph.insertVertex(unrelated,'other-child','Child',10,40,50,20); // CHANGE
    let board, lane, card; // CHANGE
    if (withBoard) { // CHANGE
        board=graph.insertVertex(null,'board',value({board_key:'KANBAN_BOARD',label:'Tasks'}),0,0,700,500,'swimlane;startSize=28;collapsible=1;'); // CHANGE
        lane=graph.insertVertex(board,'lane',value({lane_key:'TODO',status:'TODO',label:'TODO'}),20,40,200,420,'swimlane;startSize=40;'); // CHANGE
        card=graph.insertVertex(lane,'card',value({kanban_card:'1',title:'Water',label:'Water'}),20,60,160,80,'rounded=1;');
        for(let index=1;index<cardCount;index++)graph.insertVertex(lane,'card-'+index,value({kanban_card:'1',title:'Task '+index,label:'Task '+index}),20,60+index*90,160,80,'rounded=1;'); // CHANGE // CHANGE
    } // CHANGE
    const local=w.TrellisLocalView.install(ui),register=local.registerPresentation;let journal=[]; // CHANGE
    local.registerPresentation=function(name,adapter){const restore=adapter.restore;adapter.restore=function(){const edit=graph.model.currentEdit,start=edit.changes.length;const result=restore.apply(this,arguments);journal=edit.changes.slice(start);return result;};return register.call(this,name,adapter);}; // CHANGE: observe the real adapter's private journal without exposing production APIs.
    w.eval(fs.readFileSync(path.join(webapp,'plugins/garden_planner_plugins/Garden_Task_Manager.js'),'utf8')); // CHANGE
    ui.getFileData=()=>w.mxUtils.getXml(ui.getXmlFileData()); // CHANGE
    const refresh=()=>graph.__trellisLocalView.refresh(), turn=()=>new Promise(resolve=>w.setTimeout(resolve,10)); // CHANGE
    return {...h,value,unrelated,board,lane,card,refresh,turn,journal:()=>journal}; // CHANGE
} // CHANGE

test('a complete presentation reflow batches lane refreshes into the board refresh', async t => { // NEW
    const h = fixture(t, true, 12), { graph, board } = h;
    await h.turn();
    const counts = { boards: 0, lanes: 0, validations: 0 };
    const refresh = graph.refresh, validate = graph.view.validate;
    graph.refresh = function(cell) {
        if (cell === board) counts.boards++;
        if (cell?.parent === board) counts.lanes++;
        return refresh.apply(this, arguments);
    };
    graph.view.validate = function() {
        counts.validations++;
        return validate.apply(this, arguments);
    };
    try { h.refresh(); }
    finally { graph.refresh = refresh; graph.view.validate = validate; }
    t.diagnostic(JSON.stringify(counts));
    assert.equal(counts.boards, 1);
    assert.equal(counts.lanes, 0);
    assert.ok(counts.validations < 34); // NEW: unbatched fixture validated once per lane plus board passes.
});

test('task replay with no boards preserves independent folding, geometry and the registry object', async t => { // CHANGE
    const h=fixture(t,false), {graph,unrelated}=h, registry=graph.model.cells; await h.turn(); // CHANGE
    h.undoManager.clear(); const xml=h.ui.getFileData(); // CHANGE
    for(let repeat=0;repeat<4;repeat++) { // CHANGE
        const collapse=!graph.isCellCollapsed(unrelated); graph.foldCells(collapse,false,[unrelated]); const geometry=unrelated.geometry.clone(); // CHANGE
        h.refresh();await h.turn(); assert.equal(unrelated.collapsed,collapse);assert.ok(unrelated.geometry.equals(geometry)); // CHANGE
        assert.equal(graph.model.cells,registry);assert.equal(graph.model.getCell(unrelated.id),unrelated); // CHANGE
    } // CHANGE
    assert.equal(h.ui.getFileData(),xml);assert.equal(h.undoManager.history.length,0); // CHANGE
}); // CHANGE

test('populated task views preserve unrelated data and folded bounds across refresh and canonical encoding', async t => { // CHANGE
    const h=fixture(t), {graph,window:w,board,unrelated}=h;await h.turn();h.undoManager.clear(); // CHANGE
    const registry=graph.model.cells,xml=h.ui.getFileData();graph.foldCells(true,false,[unrelated]);const geometry=unrelated.geometry.clone(); // CHANGE
    for(const mode of ['WEEK','FULL','WEEK','FULL']) { // CHANGE
        graph.__trellisTaskManager.views.patch(board,{task_view_mode:mode});h.refresh();await h.turn(); // CHANGE
        assert.equal(unrelated.collapsed,true);assert.ok(unrelated.geometry.equals(geometry));assert.equal(unrelated.value.getAttribute('keep'),'authored');assert.equal(graph.model.cells,registry); // CHANGE
        const display=w.mxUtils.getXml(new w.mxCodec().encode(graph.model));h.ui.getFileData();assert.equal(w.mxUtils.getXml(new w.mxCodec().encode(graph.model)),display,'encoding changed the live view'); // CHANGE
    } // CHANGE
    assert.equal(h.ui.getFileData(),xml);assert.equal(h.undoManager.history.length,0); // CHANGE
    graph.foldCells(true,false,[board]);const folded=board.geometry.clone();h.refresh();await h.turn();assert.equal(board.collapsed,true);assert.ok(board.geometry.equals(folded)); // CHANGE
    graph.foldCells(false,false,[board]);h.refresh();await h.turn();assert.equal(board.collapsed,false); // CHANGE
}); // CHANGE

test('authored edits, deletion, Undo and Redo survive task view refresh as one native edit', async t => { // CHANGE
    const h=fixture(t),{graph,unrelated,window:w}=h;await h.turn();h.undoManager.clear();const before=h.ui.getFileData(); // CHANGE
    graph.model.beginUpdate();try{graph.model.setGeometry(unrelated,new w.mxGeometry(2100,150,320,190));graph.model.setValue(unrelated,h.value({label:'Edited',keep:'new'}));}finally{graph.model.endUpdate();} // CHANGE
    await h.turn();h.refresh();const after=h.ui.getFileData();assert.equal(h.undoManager.history.length,1);h.undoManager.undo();assert.equal(h.ui.getFileData(),before);h.undoManager.redo();assert.equal(h.ui.getFileData(),after); // CHANGE
    graph.removeCells([unrelated]);h.refresh();await h.turn();assert.equal(graph.model.getCell(unrelated.id),undefined);h.undoManager.undo();h.refresh();assert.equal(graph.model.getCell(unrelated.id),unrelated); // CHANGE
}); // CHANGE


test('task-owned records preserve independent values, visibility, geometry and newly registered cells', async t => { // CHANGE
    const h=fixture(t),{graph,unrelated,window:w}=h;await h.turn();const changes=h.journal().slice(),registry=graph.model.cells; // CHANGE
    const extra=new w.mxCell('Extra',new w.mxGeometry(30,30,40,20),'');extra.id='extra';extra.vertex=true;extra.parent=graph.getDefaultParent();extra.parent.children.push(extra);registry[extra.id]=extra; // CHANGE: another local renderer adds a cell after task capture.
    unrelated.value.setAttribute('independent','preserve');unrelated.visible=false;unrelated.geometry.x+=17;const geometry=unrelated.geometry.clone(); // CHANGE
    changes.slice().reverse().forEach(change=>change.execute());changes.forEach(change=>change.execute()); // CHANGE
    assert.equal(graph.model.cells,registry);assert.equal(registry.extra,extra);assert.ok(extra.parent.children.includes(extra));assert.equal(unrelated.value.getAttribute('independent'),'preserve');assert.equal(unrelated.visible,false);assert.ok(unrelated.geometry.equals(geometry)); // CHANGE
}); // CHANGE

test('stale task records do not resurrect deleted cells, overwrite reused IDs or cross root replacement', async t => { // CHANGE
    const h=fixture(t),{graph,window:w}=h;await h.turn();const changes=h.journal().slice(); // CHANGE
    graph.removeCells([h.card]);const replacement=graph.insertVertex(h.lane,h.card.id,h.value({kanban_card:'1',title:'Replacement'}),20,60,180,90); // CHANGE
    changes.slice().reverse().forEach(change=>change.execute());changes.forEach(change=>change.execute());assert.equal(graph.model.getCell(h.card.id),replacement);assert.equal(replacement.value.getAttribute('title'),'Replacement');assert.ok(!h.lane.children.includes(h.card)); // CHANGE
    const root=new w.mxCell();root.id='new-root';graph.model.setRoot(root);const before=w.mxUtils.getXml(new w.mxCodec().encode(graph.model));changes.slice().reverse().forEach(change=>change.execute());changes.forEach(change=>change.execute()); // CHANGE
    assert.equal(graph.model.getRoot(),root);assert.equal(w.mxUtils.getXml(new w.mxCodec().encode(graph.model)),before); // CHANGE
}); // CHANGE

test('failed task rendering rolls back its own changes and allows the next refresh', async t => { // CHANGE
    const h=fixture(t),{graph}=h;await h.turn();h.undoManager.clear();const before=h.ui.getFileData(),refresh=graph.refresh;let fail=true; // CHANGE
    graph.refresh=function(cell){if(fail&&cell===h.board){fail=false;throw new Error('Injected layout failure');}return refresh.apply(this,arguments);}; // CHANGE
    try{assert.throws(()=>h.refresh(),/Injected layout failure/);}finally{graph.refresh=refresh;} // CHANGE
    assert.ok(!graph.__trellisLocalViewChanging, 'a failed render must release the module listener guard'); // NEW
    h.refresh();await h.turn();assert.equal(h.ui.getFileData(),before);assert.equal(h.undoManager.history.length,0);assert.equal(graph.model.getCell(h.card.id),h.card); // CHANGE
}); // CHANGE


test('paging and generated lane replay preserve personal anchors and canonical task data', async t => { // CHANGE
    const h=fixture(t,true,18),{graph,window:w}=h;await h.turn();h.undoManager.clear();const before=h.ui.getFileData(); // CHANGE
    graph.__trellisTaskManager.views.patch(h.board,{task_full_lane_height:'300',task_visible_lane_keys_json:JSON.stringify({schemaVersion:1,FULL:['TODO']})});graph.setSelectionCell(h.board);await h.turn(); // CHANGE
    const pager=w.document.querySelector('.trellis-task-lane-pager[data-lane-id="lane"]'),selector=pager?.querySelector('select');assert.ok(selector&&selector.options.length>1,'fixture must exercise real pagination'); // CHANGE
    pager.querySelector('[aria-label="Next page"]').click();await h.turn();const anchor=graph.__trellisTaskManager.views.read(h.lane).task_page_anchor_card_id;assert.ok(anchor); // CHANGE
    const visible=()=>graph.model.getChildren(h.lane).filter(cell=>graph.model.isVisible(cell)).map(cell=>cell.id);const page=visible(); // CHANGE
    for(let repeat=0;repeat<3;repeat++){h.refresh();await h.turn();assert.equal(graph.__trellisTaskManager.views.read(h.lane).task_page_anchor_card_id,anchor);assert.deepEqual(visible(),page);assert.equal(h.ui.getFileData(),before);} // CHANGE
    assert.equal(h.undoManager.history.length,0); // CHANGE
}); // CHANGE

test('canonical layout failure restores owned peer changes and rendering guards', async t => { // CHANGE
    const h=fixture(t),{graph,window:w}=h;await h.turn(); // CHANGE
    graph.insertVertex(null,'task-module',h.value({task_module:'1',label:'Task module'}),1000,1000,300,300,'swimlane;module=1;');await h.turn();h.undoManager.clear();const before=h.ui.getFileData(),geometry=h.unrelated.geometry.clone(); // CHANGE
    let fail=true;graph.__trellisModules={applyModuleMargins(){if(fail){fail=false;const next=h.unrelated.geometry.clone();next.x+=44;graph.model.setGeometry(h.unrelated,next);throw new Error('Injected canonical failure');}}}; // CHANGE
    assert.throws(()=>h.ui.getFileData(),/Injected canonical failure/);assert.ok(h.unrelated.geometry.equals(geometry)); // CHANGE
    h.refresh();await h.turn();assert.equal(h.ui.getFileData(),before);assert.equal(h.undoManager.history.length,0);assert.equal(graph.model.getCell(h.unrelated.id),h.unrelated); // CHANGE
}); // CHANGE
