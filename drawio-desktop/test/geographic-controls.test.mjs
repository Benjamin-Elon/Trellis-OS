import assert from 'node:assert/strict';
import test from 'node:test';
import {fixture,read} from './helpers/garden-structures-harness.cjs';

// Use real mxGraph selection, plugins, map gestures and pin DOM. Only the map camera is simulated.
async function setup(t,mode) {
    const f=fixture(t,{plugins:['Garden_Scale.js','Modules_Standalone.js','Garden_Beds.js','Planting_Group.js']});
    const {w,graph,ui,garden,value,tick}=f;
    garden.setStyle('swimlane;module=1;');
    const second=graph.insertVertex(null,'second',value({garden_module:'1',label:'Other'}),1200,40,400,400);
    for (const [cell,lng] of [[garden,0],[second,.00003]])
        cell.setAttribute('trellis_geographic_anchor',JSON.stringify({v:1,lng,lat:0,bearing:0}));
    const bed=graph.insertVertex(garden,'bed',value({garden_bed:'1',label:'Bed'}),20,20,150,100);
    const crop=graph.insertVertex(bed,'crop',value({tiler_group:'1',label:'Crop'}),10,10,50,40);
    graph.setSelectionCell(garden);
    graph.__trellisUsers={isEnabled:()=>false,getDiagramKey:()=>'demo'};
    Object.defineProperties(graph.container,{clientWidth:{value:1000},clientHeight:{value:700}});
    w.ResizeObserver=class{observe(){}disconnect(){}};
    w.HTMLCanvasElement.prototype.getContext=()=>new Proxy({},{get:()=>()=>{}});
    for (const script of ['spatial','map-hierarchy','gestures','geographic-core','geographic-renderer','geographic']) w.eval(read('js/trellis-'+script+'.js'));
    let z=1,x=0;
    const events={},map={
        on(k,fn){events[k]=fn;},resize(){},getCenter:()=>({lng:x,lat:0}),getZoom:()=>z,getBearing:()=>0,
        project:([lng,lat])=>({x:500+(lng-x)*11131949,y:350-lat*11131949}),
        jumpTo(o){if (o.center) x=o.center[0]; z=o.zoom??z; events.move?.();}
    };
    w.TrellisMap={create:async()=>({map,dispose(){},setMode(){}})};
    w.TrellisMapStorage={create:()=>({dispose(){},reconcile(){}})};
    const driver=w.TrellisGeographic.install(ui),holder=w.document.createElement('div');
    driver.mount(holder);
    const pick=name=>[...holder.querySelectorAll('button')].find(b=>b.textContent===name).click();
    const settle=async()=>{await new Promise(resolve=>w.requestAnimationFrame(()=>w.requestAnimationFrame(resolve)));await tick();};
    await settle();
    pick(mode);
    await settle();
    assert.equal(driver.editing(),null);
    const query=selector=>w.document.querySelector(selector);
    const pin=query('.trellis-map-pin[data-kind=garden]:not([inert])');
    assert.ok(pin);
    function tap(pointerType='mouse') {
        for (const type of ['pointerdown','pointerup']) query('.trellis-map-host').dispatchEvent(
            Object.assign(new w.MouseEvent(type,{bubbles:true,cancelable:true,clientX:20,clientY:30}),{pointerType,pointerId:1}));
    }
    const escape=()=>w.document.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
    const visible=node=>!!node && w.getComputedStyle(node).display!=='none' && w.getComputedStyle(node).visibility!=='hidden';
    function expect(...names) {
        const shown={
            toolbar:visible(query('.trellis-garden-module-label-controls')?.parentNode),
            conditions:visible(query('.trellis-bed-conditions-overlay')),
            structure:visible(query('.trellis-structure-overlay')),
            creation:visible(query('.trellis-root-module-overlay')),
            pin:!query('.trellis-map-project').inert
        };
        assert.deepEqual(Object.keys(shown).filter(name=>shown[name]),names);
        assert.equal(query('.trellis-map-pin[aria-expanded=true]')!==null,names.includes('pin'));
    }
    return {...f,bed,crop,map,driver,pick,settle,pin,tap,escape,expect};
}

test('Aerial allows only the exact Home invitation changes and rolls back a mixed transaction', async t => {
    const { graph, w, garden, bed, driver } = await setup(t, 'Aerial');
    const model = graph.getModel();
    function apply(mixed) {
        const role = new w.mxCellAttributeChange(garden, 'test_role', mixed ? 'changed' : 'created');
        graph.__trellisUsersInternalChange = true;
        graph.__trellisInvitationChanges = new Set([role]);
        try {
            model.beginUpdate();
            try {
                model.execute(role);
                if (mixed) model.execute(new w.mxCellAttributeChange(bed, 'label', 'unauthorized'));
            } finally { model.endUpdate(); }
        } finally {
            delete graph.__trellisInvitationChanges;
            delete graph.__trellisUsersInternalChange;
        }
    }
    try {
        apply(false);
        assert.equal(garden.getAttribute('test_role'), 'created');
        apply(true);
        assert.equal(garden.getAttribute('test_role'), 'created');
        assert.equal(bed.getAttribute('label'), 'Bed');
        assert.ok(driver.active());
    } finally { driver.dispose(); }
});

test('applying a live canvas preference waits for the active Diagram label to finish', async t => {
    const { w, ui, graph, driver, settle, pick } = await setup(t, 'Map');
    const file = { fileObject: { path: 'diagram.drawio' } };
    ui.getCurrentFile = () => file;
    pick('Diagram');
    await settle();
    assert.equal(driver.active(), false);
    let editing = true;
    graph.isEditing = () => editing;
    w.TrellisPreferences.install(ui).bucket('appearance', [], {global:true}).patch({canvasView:'Aerial'});
    await settle();
    assert.equal(driver.active(), false);
    editing = false;
    graph.fireEvent(new w.mxEventObject(w.mxEvent.EDITING_STOPPED));
    await settle();
    assert.ok(driver.active());
    driver.dispose();
});

for (const mode of ['Map','Aerial']) {
    test(mode+' shows every garden as a pin without revealing the live graph',async t=>{
        const {w,graph,garden,bed,crop,driver,settle,map,undo,expect,pick}=await setup(t,mode);
        try {
            const pins=()=>[...w.document.querySelectorAll('.trellis-map-pin[data-kind=garden]')].filter(p=>!p.inert);
            assert.equal(pins().length,2);
            assert.equal(w.document.querySelector('.trellis-map-explore [aria-current=true]'),null);
            const history=undo.history.length;
            for (const cell of [garden,bed,crop]) {
                assert.equal(graph.isCellSelectable(cell),false);
                assert.equal(graph.isCellEditable(cell),false);
                graph.setSelectionCell(cell);
                await settle();
                assert.equal(graph.getSelectionCount(),0);
                expect();
            }
            for (const x of [.001,0]) {
                map.jumpTo({center:[x,0],zoom:map.getZoom()+.05});
                await settle();
                assert.equal(driver.focused(),null);
                assert.equal(graph.getSelectionCount(),0);
            }
            for (const pin of pins()) {
                pin.click(); expect('pin');
                const buttons=[...w.document.querySelectorAll('.trellis-map-project button')].filter(b=>!b.hidden);
                assert.deepEqual(buttons.slice(1).map(b=>b.textContent),['Open garden','Adjust location']);
                pin.click(); expect();
            }
            assert.equal(undo.history.length,history);
            pick('Diagram');
            await settle();
            assert.ok(graph.getSelectionCell()===garden);
            assert.equal(graph.__trellisOverlayVisibility.geographic,null);
        } finally {driver.dispose();}
    });
    test(mode+' keeps creation, touch, pin and keyboard controls mutually exclusive',async t=>{
        const {driver,pin,tap,escape,expect}=await setup(t,mode);
        try {
            tap(); expect('creation');
            pin.click(); expect('pin');
            escape(); expect();
            tap('touch'); expect('creation');
            tap('touch'); expect();
        } finally {driver.dispose();}
    });

    test(mode+' protects active controls from delayed hover and accepts keyboard focus',async t=>{
        const {w,driver,pin,tap,escape,expect}=await setup(t,mode);
        const wait=()=>new Promise(resolve=>w.setTimeout(resolve,240));
        const hover=()=>pin.onpointerenter({pointerType:'mouse'});
        try {
            hover(); await wait(); expect('pin');
            escape(); expect();
            hover(); tap(); expect('creation');
            escape(); await wait(); expect();
            hover(); await wait(); expect('pin');
            pin.click(); pin.click(); expect();
            tap(); expect('creation');
            pin.focus(); expect('pin');
            escape(); expect();
        } finally { driver.dispose(); }
    });
}
