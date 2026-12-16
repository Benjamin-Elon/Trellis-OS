import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,read} from './helpers/garden-structures-harness.cjs';

async function canvas(t) {
    const f=fixture(t), {w,graph:g,garden,ui,value}=f;
    for (const name of ['spatial','reference-core','project-location','location-editor','gestures','map-hierarchy','geographic'])
        w.eval(read('js/trellis-'+name+'.js'));
    w.ResizeObserver=class{observe(){}disconnect(){}};
    w.HTMLCanvasElement.prototype.getContext=()=>new Proxy({},{get:()=>()=>{}});
    w.HTMLElement.prototype.scrollIntoView=()=>{};
    w.HTMLElement.prototype.setPointerCapture=()=>{};
    const S=w.TrellisSpatial, box=g.container;
    for (const [key,n] of [['clientWidth',1000],['clientHeight',700]])
        Object.defineProperty(box,key,{value:n,configurable:true});
    const anchor=(cell,lng=0)=>cell.setAttribute(S.key,JSON.stringify({v:1,lng,lat:0,bearing:0}));
    anchor(garden);
    const other=g.insertVertex(null,'other',value({garden_module:1,label:'Other'}),5000,100,1000,700);
    anchor(other,.1);
    const team=g.insertVertex(null,'team',value({team_module:1,trellis_garden_module_id:garden.id}),1600,100,500,500);
    const cluster={modules:[garden,team],gardens:[garden]};
    g.__trellisModules={clusters:{getCluster:cell=>cell===garden?cluster:null,revealCell(){}}};
    g.__trellisUsers={isEnabled:()=>false,getDiagramKey:()=>'demo',canReadCell:c=>!c.denied};
    g.setSelectionCell(garden);
    const actions={zoomIn:{funct:()=>g.zoomIn()},zoomOut:{funct:()=>g.zoomOut()}};
    ui.actions.get=name=>actions[name];
    const events={};
    let z=1,center=[0,0],bearing=0;
    const map={
        on(k,fn){events[k]=fn;},getZoom:()=>z,getCenter:()=>({lng:center[0],lat:center[1]}),
        getBearing:()=>bearing,resize(){},
        jumpTo(o){z=o.zoom??z;center=o.center??center;bearing=o.bearing??bearing;events.move?.();},
        project:([lng,lat])=>({x:500+(lng-center[0])*11131949*S.scale(0,z),y:350-(lat-center[1])*11131949*S.scale(0,z)}),
        unproject:([x,y])=>[center[0]+(x-500)/11131949/S.scale(0,z),center[1]-(y-350)/11131949/S.scale(0,z)]
    };
    w.TrellisMap={create:async()=>({map,setMode(){},dispose(){}})};
    w.TrellisMapStorage={create:()=>({dispose(){},reconcile(){}})};
    const control=w.TrellisGeographic.install(ui),menu=w.document.createElement('div');
    control.mount(menu);
    const settle=()=>new Promise(done=>w.requestAnimationFrame(()=>w.requestAnimationFrame(done)));
    const button=(label,parent=w.document)=>[...parent.querySelectorAll('button')].find(b=>b.textContent===label);
    const choose=async label=>{button(label,menu).click();await settle();};
    const zoom=async inward=>{actions[inward?'zoomIn':'zoomOut'].funct();await settle();};
    await settle();
    return {...f,S,other,team,anchor,map,control,menu,choose,zoom,settle,button};
}

test('automatic zoom measures companions, preserves the garden position and leaves appearance alone',async t=>{
    const {graph:g,garden,S,w,ui,control,choose,menu,map,zoom,settle,team}=await canvas(t);
    const appearance=w.TrellisPreferences.install(ui).bucket('appearance',[],{global:true});
    await choose('Map');await choose('Diagram');
    g.setSelectionCell(garden);
    g.view.scaleAndTranslate(.3,100,50);
    g.zoomFactor=1.2;
    await zoom(false);
    assert.equal(control.active(),false,'exactly half of a 2000-unit workspace');
    await zoom(false);
    assert.equal(control.active(),true);
    assert.equal(menu.querySelector('[aria-pressed=true]').textContent,'Map');
    assert.equal(appearance.read('canvasView'),'Diagram');
    const p=map.project([0,0]);
    assert.ok(Math.abs(p.x-700*S.scale(0,map.getZoom()))<1);
    map.jumpTo({center:[0,0],zoom:S.zoom(0,.26)});
    await zoom(true);
    assert.equal(control.active(),true,'below 65%');
    await zoom(true);
    assert.equal(control.active(),false);
    assert.equal(g.getSelectionCell(),garden);
    assert.ok(Math.abs(g.view.getState(garden).getCenterX()-500)<1);
    g.view.setScale(.1);await settle();
    assert.equal(control.active(),false,'programmatic zoom');
    team.denied=true;
    g.view.setScale(.48);await zoom(false);
    assert.equal(control.active(),true,'inaccessible companions do not contribute');
    control.dispose();
});

test('pointer zoom opens the garden beneath it and prefers the active garden on overlap',async t=>{
    const {w,graph:g,other,garden,anchor,map,S,control,choose,settle,zoom}=await canvas(t);
    anchor(other,.0001);
    await choose('Aerial');
    const wheel=async x=>{
        g.container.dispatchEvent(new w.WheelEvent('wheel',{bubbles:true,cancelable:true,ctrlKey:true,clientX:x,clientY:350,deltaY:-100}));
        await settle();
    };
    map.jumpTo({center:[.00005,0],zoom:S.zoom(0,.5)});
    await wheel(780);
    assert.equal(control.active(),false);
    assert.equal(g.getSelectionCell(),other);
    anchor(other,0);
    await choose('Map');
    control.focusCell(garden);
    await wheel(500);
    assert.equal(g.getSelectionCell(),garden);
    assert.equal(control.active(),false);
    g.setSelectionCells([garden,other]);g.view.setScale(.2);await settle();
    await zoom(false);
    assert.equal(control.active(),false,'ambiguous selection');
    garden.value.removeAttribute(S.key);
    g.setSelectionCell(garden);
    await zoom(false);
    assert.equal(control.active(),false,'unlocated selection');
    control.dispose();
});

test('native wheel, viewport resizing, rapid reversal and guarded navigation',async t=>{
    const {w,graph:g,control,settle,ui}=await canvas(t);
    const wheel=direction=>g.container.dispatchEvent(new w.WheelEvent('wheel',{
        bubbles:true,cancelable:true,ctrlKey:true,deltaY:direction,clientX:100,clientY:150
    }));
    Object.defineProperty(g.container,'clientWidth',{value:800});
    g.view.setScale(.21);
    wheel(100);g.view.setScale(.2);await settle();
    assert.equal(control.active(),false,'50% at the smaller viewport');
    wheel(100);g.view.setScale(.19);
    wheel(-100);g.view.setScale(.22);
    await settle();
    assert.equal(control.active(),false,'reversal cancels the first frame');
    const previous=w.Trellis.interactionModes;
    w.Trellis.interactionModes={getActive:()=>true,closeActiveAsync:async()=>false};
    await ui.actions.get('zoomOut').funct();await settle();
    assert.equal(control.active(),false,'guard can refuse navigation');
    w.Trellis.interactionModes=previous;
    wheel(100);g.view.setScale(.15);await settle();
    assert.equal(control.active(),true);
    assert.equal(w.document.querySelector('.trellis-map-tools [aria-label="Zoom in"]')!=null,true);
    control.dispose();
});

test('zooming into another page of the open project selects its garden and restores its companion layout',async t=>{
    const {w,ui,graph:g,value,anchor,control,map,S,choose,zoom}=await canvas(t);
    const model=new w.mxGraphModel(), layer=model.getRoot().children[0];
    const garden=new w.mxCell(value({garden_module:1}),new w.mxGeometry(40,60,300,300));
    garden.setVertex(true);garden.setId('another');
    anchor(garden,1);
    model.add(layer,garden);
    const tasks=new w.mxCell(value({task_module:1,trellis_garden_module_id:'another'}),new w.mxGeometry(1040,60,1000,300));
    tasks.setVertex(true);model.add(layer,tasks);
    ui.pages=[{id:'one',root:g.model.getRoot()},{id:'two',root:model.getRoot()}];
    ui.currentPage=ui.pages[0];
    ui.selectPage=page=>{ui.currentPage=page;g.model.setRoot(page.root);};
    await choose('Map');
    map.jumpTo({center:[1,0],zoom:S.zoom(0,.3)});
    await zoom(true);
    assert.equal(control.active(),false);
    assert.equal(ui.currentPage.id,'two');
    assert.equal(g.getSelectionCell()?.id,'another');
    assert.ok(g.view.getState(tasks));
    assert.equal(tasks.geometry.x,1040);
    control.dispose();
});

test('unrelated or inaccessible map hits never switch into Diagram',async t=>{
    const {map,garden,S,control,choose,zoom}=await canvas(t);
    await choose('Map');
    garden.denied=true;
    map.jumpTo({center:[0,0],zoom:S.zoom(0,.9)});
    await zoom(true);
    assert.equal(control.active(),true);
    garden.denied=false;
    map.jumpTo({center:[30,0],zoom:S.zoom(0,.9)});
    await zoom(true);
    assert.equal(control.active(),true);
    await choose('Diagram');
    assert.equal(control.active(),false);
    control.dispose();
});

function dragPin(w,dx) {
    const pin=w.document.querySelector('button.trellis-location-pin');
    pin.onpointerdown({button:0,pointerId:1,clientX:500,clientY:350,stopPropagation(){}});
    pin.onpointermove({pointerId:1,clientX:500+dx,clientY:350});
    pin.onpointerup({pointerId:1});
}

test('a validated drop commits once and cached weather supports an immediate second save',async t=>{
    const {w,graph:g,garden,control,S,choose,button,settle,undo}=await canvas(t);
    await choose('Map');
    const table=(...names)=>({columns:names.map(name=>({name})),pk:['city_id'],foreignKeys:[]});
    g.__trellisReferences={read:()=>({schema:{
        Cities:table('city_id','city_name','latitude','longitude'),
        CityWeatherMonthly:table('city_id','weather_month')
    }})};
    let requests=0;
    w.trellisCityData={climate:async()=>{requests++;return {city:{latitude:0,longitude:0},monthly:[],provenance:{source:'nasa-power'}};}};
    button('Edit').click();
    const form=w.document.querySelector('.trellis-map-explore form');
    undo.clear();
    dragPin(w,25);await settle();
    assert.match(form.textContent,/Saved/);
    const first=garden.getAttribute(S.key);
    dragPin(w,25);
    assert.notEqual(garden.getAttribute(S.key),first);
    assert.equal(undo.history.length,2);
    assert.equal(requests,1);
    button('Done',form).click();
    assert.ok(!form.isConnected);
    control.dispose();
});

test('only the latest pin drop saves, with a reversible preview and repeated edits at the same camera',async t=>{
    const {w,graph:g,garden,control,S,map,choose,button,settle,undo,zoom,serialized}=await canvas(t);
    await choose('Aerial');
    const requests=[];
    w.trellisCityData={climate:()=>new Promise((resolve,reject)=>requests.push({resolve,reject}))};
    button('Edit').click();
    const form=w.document.querySelector('.trellis-map-explore form');
    const original=garden.getAttribute(S.key);
    const drop=dx=>dragPin(w,dx);
    const fallback=()=>button('Save pin only',form).click();
    undo.clear();
    drop(50);await settle();
    assert.match(form.textContent,/Saving…/);
    assert.equal(garden.getAttribute(S.key),original);
    assert.equal(requests.length,1);
    assert.ok(Math.abs(parseFloat(w.document.querySelector('[data-kind=garden]').style.left)-550)<1);
    drop(40);await settle();
    const camera=[map.getZoom(),map.getCenter().lng];
    requests[0].reject(Error('Offline'));await settle();
    assert.match(form.textContent,/Not saved/);
    assert.equal(garden.getAttribute(S.key),original);
    fallback();await settle();
    const saved=garden.getAttribute(S.key);
    assert.ok(Math.abs(map.project([JSON.parse(saved).lng,0]).x-590)<1);
    assert.match(form.textContent,/Saved/);
    assert.deepEqual([map.getZoom(),map.getCenter().lng],camera);
    drop(-30);await settle();fallback();await settle();
    assert.equal(undo.history.length,2);
    const latest=garden.getAttribute(S.key);
    assert.notEqual(latest,saved);
    map.jumpTo({center:[JSON.parse(latest).lng,0],zoom:S.zoom(0,1)});
    await zoom(true);
    assert.ok(control.active(),'placement blocks zoom navigation');
    drop(20);await settle();
    button('Cancel',form).click();
    requests.at(-1).reject(Error('late'));await settle();
    assert.equal(garden.getAttribute(S.key),latest);
    undo.undo();assert.equal(garden.getAttribute(S.key),saved);
    undo.redo();assert.equal(garden.getAttribute(S.key),latest);
    const reopened=new w.mxGraphModel();
    new w.mxCodec().decode(w.mxUtils.parseXml(serialized()).documentElement,reopened);
    assert.equal(reopened.getCell(garden.id).getAttribute(S.key),latest);
    assert.equal(garden.geometry.x,100);
    control.dispose();
});
